// Candle broker Exness via TickerAll (perbaikan 2 Jan 2027: SOLUSD
// candle kurang 166/220 dan DOGEUSD kosong di mode Otomatis).
// Sebab yang diaudit: resolver simbol broker hanya menelan suffix
// m/c/z, padahal simbol crypto Exness bisa berbentuk DOGEUSDTm /
// SOLUSDTm sehingga permintaan DOGEUSD tidak ketemu di daftar broker
// dan candle kosong; jendela hours candle juga hanya sekali coba
// sehingga respons TickerAll yang terpotong tidak pernah dilebarkan.
//
// Keputusan pengguna 2 Jan 2027 00.20 WIB: "Semua pakai itu aja
// khusus crypto. Termasuk BTCUSDT" — semua crypto memakai simbol
// USDT broker (BTCUSDTm, ETHUSDTm, dst) untuk candle, spek, quote,
// dan eksekusi/desired bot. Varian USD (BTCUSDm) hanya fallback
// bila varian USDT benar-benar tidak ada di daftar simbol akun,
// dan fallback itu dilabeli jujur (lihat autopilot.ts). Label
// tampilan pengguna tetap BTCUSD dst; nama broker asli tampil di
// spek/formulir/audit. Emas/forex tidak berubah.

export interface BrokerCandleRow {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

function cleanSymbol(rawSym: string): string {
  return String(rawSym || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
}

function stripBrokerSuffix(upper: string): string {
  return upper.replace(/(M|C|Z)$/, '');
}

/** True bila nama broker adalah varian USDT (BTCUSDTm/BTCUSDT). */
export function isUsdtBrokerSymbol(rawSym: string): boolean {
  return stripBrokerSuffix(cleanSymbol(rawSym)).endsWith('USDT');
}

/**
 * Alias permintaan -> nama broker untuk satu nama simbol broker asli.
 * Contoh: DOGEUSDTm -> [DOGEUSDTM, DOGEUSDT, DOGEUSD],
 * BTCUSDm -> [BTCUSDM, BTCUSD], XAUUSDm -> [XAUUSDM, XAUUSD].
 * Urutan: nama persis dulu, lalu tanpa suffix, lalu USDT->USD.
 */
export function brokerSymbolAliases(rawSym: string): string[] {
  const upper = cleanSymbol(rawSym);
  if (!upper) return [];
  const out: string[] = [upper];
  const stripped = stripBrokerSuffix(upper);
  if (stripped && stripped !== upper) out.push(stripped);
  for (const base of [...out]) {
    if (base.endsWith('USDT')) out.push(`${base.slice(0, -4)}USD`);
  }
  return [...new Set(out)];
}

/**
 * Peta alias dari daftar simbol broker. Khusus crypto: varian USDT
 * MENANG atas varian USD, jadi permintaan BTCUSD/BTCUSDT/BTCUSDm
 * semuanya ter-resolve ke BTCUSDTm bila simbol itu ada di akun.
 * Varian USD hanya fallback bila USDT tidak ada. Simbol non-crypto
 * (emas/forex, tanpa varian USDT) persis seperti sebelumnya.
 * Cache candle/spek/quote terpisah per nama broker asli, jadi
 * candle USD lama tidak pernah dicampur diam-diam dengan USDT.
 */
export function buildBrokerSymbolAliasMap(names: string[]): Map<string, string> {
  const map = new Map<string, string>();
  // Kelompokkan per basis USD: BTCUSDm + BTCUSDTm satu kelompok.
  const groups = new Map<string, string[]>();
  for (const raw of names) {
    const stripped = stripBrokerSuffix(cleanSymbol(raw));
    if (!stripped) continue;
    const base = stripped.endsWith('USDT') ? `${stripped.slice(0, -4)}USD` : stripped;
    const group = groups.get(base) || [];
    group.push(raw);
    groups.set(base, group);
  }
  for (const [base, group] of groups) {
    // Pemenang: varian USDT dulu (suffix m/c/z broker didahulukan
    // dari nama polos), selain itu nama pertama apa adanya.
    const usdt = group.filter((raw) => isUsdtBrokerSymbol(raw));
    const winner =
      usdt.find((raw) => /(M|C|Z)$/i.test(cleanSymbol(raw))) ||
      usdt[0] ||
      group[0];
    // Semua alias kelompok menunjuk pemenang: basis USD, bentuk
    // USDT, dan nama persis tiap varian (termasuk BTCUSDm -> BTCUSDTm,
    // sesuai keputusan semua crypto pakai USDT).
    const aliases = new Set<string>([base]);
    if (base.endsWith('USD')) aliases.add(`${base.slice(0, -3)}USDT`);
    for (const raw of group) {
      for (const alias of brokerSymbolAliases(raw)) aliases.add(alias);
    }
    for (const alias of aliases) {
      if (!map.has(alias)) map.set(alias, winner);
    }
  }
  return map;
}

/**
 * Nama simbol dari respons TickerAll /symbols, apa pun bentuknya:
 * array string, {symbols:[string]}, atau baris objek {symbol|name}.
 * Audit DOGE 2 Jan 2027: resolver lama hanya membaca {symbols:[string]}
 * sedangkan jalur lain (cek Cent) menerima array/objek — bila bentuk
 * responsnya array/objek, peta alias kosong dan permintaan DOGEUSD
 * tidak pernah ter-resolve ke DOGEUSDTm, candle kosong terus.
 */
export function parseBrokerSymbolNames(data: unknown): string[] {
  const rows = Array.isArray(data)
    ? data
    : data && Array.isArray((data as Record<string, unknown>).symbols)
      ? ((data as Record<string, unknown>).symbols as unknown[])
      : [];
  return rows
    .map((row) =>
      typeof row === 'string'
        ? row
        : String(
            (row as Record<string, unknown>)?.symbol ||
              (row as Record<string, unknown>)?.name ||
              ''
          )
    )
    .map((name) => name.trim())
    .filter(Boolean);
}

/**
 * Kandidat nama broker untuk satu pair, urutan prioritas: crypto
 * USDTm -> USDT -> USDm -> USD (semua crypto pakai USDT, USD hanya
 * fallback); emas/forex USDm -> USD. Dipakai bila simbol ter-resolve
 * dari daftar akun ternyata tidak mengembalikan candle cukup
 * (DOGE masih kurang sesudah resolver USDT): coba varian berikutnya
 * apa adanya, jangan karang candle.
 */
export function brokerSymbolCandidates(rawSymbol: string): string[] {
  const clean = cleanSymbol(rawSymbol).replace(/(M|C|Z)$/, '');
  const base = clean.endsWith('USDT') ? `${clean.slice(0, -4)}USD` : clean;
  const crypto = ['BTC', 'ETH', 'SOL', 'XRP', 'LTC', 'BNB', 'DOGE'].some(
    (c) => base === `${c}USD`
  );
  if (crypto) {
    const usdt = `${base.slice(0, -3)}USDT`;
    return [`${usdt}m`, usdt, `${base}m`, base];
  }
  return [`${base}m`, base];
}

/** Gabung candle dari beberapa percobaan jendela, dedupe per waktu. */
export function mergeBrokerCandles<T extends BrokerCandleRow>(...lists: T[][]): T[] {
  const byTime = new Map<number, T>();
  for (const list of lists) {
    for (const c of list || []) {
      if (c && c.time > 0) byTime.set(c.time, c);
    }
  }
  return [...byTime.values()].sort((a, b) => a.time - b.time);
}

/**
 * Jendela hours yang dicoba berurutan sampai candle cukup: awal
 * mengikuti kebutuhan limit, lalu dilebarkan 4x dan 16x (dibatasi
 * 60 hari) karena TickerAll bisa memotong respons jendela sempit.
 */
export function brokerCandleHoursAttempts(timeframeMinutes: number, limit: number): number[] {
  const base = Math.max(1, Math.ceil((timeframeMinutes * limit * 2) / 60));
  const cap = 24 * 60;
  return [...new Set([base, Math.min(cap, base * 4), Math.min(cap, base * 16)])];
}

/** Kebutuhan candle scan H1/M15/M5 (M5 wajib 220 untuk indikator). */
export const BROKER_SCAN_CANDLE_NEED = { H1: 60, M15: 60, M5: 220 } as const;

export function brokerCandleShortageText(
  symbol: string,
  counts: { h1: number; m15: number; m5: number }
): string {
  return (
    `Candle broker ${symbol} belum cukup untuk scan ` +
    `(H1 ${counts.h1}/${BROKER_SCAN_CANDLE_NEED.H1}, M15 ${counts.m15}/${BROKER_SCAN_CANDLE_NEED.M15}, ` +
    `M5 ${counts.m5}/${BROKER_SCAN_CANDLE_NEED.M5}); pair ini dilewati, tidak ada candle karangan. ` +
    'Coba lagi sesudah Reconnect Broker bila terus kosong.'
  );
}
