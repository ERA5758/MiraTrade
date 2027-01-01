// Candle broker Exness via TickerAll (perbaikan 2 Jan 2027: SOLUSD
// candle kurang 166/220 dan DOGEUSD kosong di mode Otomatis).
// Sebab yang diaudit: resolver simbol broker hanya menelan suffix
// m/c/z, padahal simbol crypto Exness bisa berbentuk DOGEUSDTm /
// SOLUSDTm sehingga permintaan DOGEUSD tidak ketemu di daftar broker
// dan candle kosong; jendela hours candle juga hanya sekali coba
// sehingga respons TickerAll yang terpotong tidak pernah dilebarkan.

export interface BrokerCandleRow {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

/**
 * Alias permintaan -> nama broker untuk satu nama simbol broker asli.
 * Contoh: DOGEUSDTm -> [DOGEUSDTM, DOGEUSDT, DOGEUSD],
 * BTCUSDm -> [BTCUSDM, BTCUSD], XAUUSDm -> [XAUUSDM, XAUUSD].
 * Urutan: nama persis dulu, lalu tanpa suffix, lalu USDT->USD.
 */
export function brokerSymbolAliases(rawSym: string): string[] {
  const upper = String(rawSym || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!upper) return [];
  const out: string[] = [upper];
  const stripped = upper.replace(/(M|C|Z)$/, '');
  if (stripped && stripped !== upper) out.push(stripped);
  for (const base of [...out]) {
    if (base.endsWith('USDT')) out.push(`${base.slice(0, -4)}USD`);
  }
  return [...new Set(out)];
}

/**
 * Peta alias dari daftar simbol broker. Alias persis/tanpa-suffix
 * menang atas alias USDT->USD, jadi BTCUSDm tetap dipilih bila
 * BTCUSDm dan BTCUSDTm sama-sama ada di akun.
 */
export function buildBrokerSymbolAliasMap(names: string[]): Map<string, string> {
  const map = new Map<string, string>();
  // Pass 1: nama persis + tanpa suffix m/c/z.
  for (const raw of names) {
    const aliases = brokerSymbolAliases(raw);
    for (const alias of aliases.slice(0, 2)) {
      if (!map.has(alias)) map.set(alias, raw);
    }
  }
  // Pass 2: alias USDT->USD hanya bila belum ada pemenangnya.
  for (const raw of names) {
    for (const alias of brokerSymbolAliases(raw).slice(2)) {
      if (!map.has(alias)) map.set(alias, raw);
    }
  }
  // Nama persis selalu menunjuk dirinya sendiri.
  for (const raw of names) map.set(raw.toUpperCase(), raw);
  return map;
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
