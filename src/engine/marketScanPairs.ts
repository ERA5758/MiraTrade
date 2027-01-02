// Daftar pair Scan Pasar Mira. Koreksi pengguna 2 Jan 2027 21.28 WIB:
// crypto Exness tidak bisa semua, dinonaktifkan broker, hanya BTC dan
// ETH yang bisa. Satu sumber untuk panel frontend + endpoint server:
// 2 crypto 24/7 (label USDT, simbol broker USDT diprioritaskan server)
// + emas/forex sesi pasar = 7 pair.
// Nilai internal tetap bentuk USD (BTCUSD dst) supaya preset/jurnal
// autopilot tidak berubah nama; label tampilan crypto memakai USDT.

export const MARKET_SCAN_CRYPTO_SYMBOLS = ['BTCUSD', 'ETHUSD'] as const;
/** Crypto yang dinonaktifkan broker Exness (fakta pengguna 2 Jan 2027
 *  21.28 WIB): jangan ditawarkan/di-scan/dieksekusi, alasan jujur
 *  bukan pasar tutup/candle tertinggal. Bentuk internal USD. */
export const DISABLED_CRYPTO_SYMBOLS = [
  'SOLUSD', 'XRPUSD', 'LTCUSD', 'BNBUSD', 'DOGEUSD',
] as const;
export const DISABLED_CRYPTO_REASON_ID =
  'dinonaktifkan broker Exness, hanya BTC/ETH yang bisa';
export const DISABLED_CRYPTO_REASON_EN =
  'disabled by the Exness broker, only BTC/ETH are available';
/** Normalisasi nama pair apa pun (SOLUSDTm -> SOLUSD) untuk cek nonaktif. */
export function disabledCryptoSymbol(raw: unknown): string | null {
  let clean = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  clean = clean.replace(/(M|C|Z)$/, '');
  if (clean.endsWith('USDT')) clean = `${clean.slice(0, -4)}USD`;
  if ((DISABLED_CRYPTO_SYMBOLS as readonly string[]).includes(clean)) return clean;
  // Crypto katalog lain (ADA/AVAX/dst bentuk USDT) juga bukan BTC/ETH.
  if (String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(M|C|Z)$/, '').endsWith('USDT')
    && clean !== 'BTCUSD' && clean !== 'ETHUSD') return clean;
  return null;
}
export function isDisabledCryptoSymbol(raw: unknown): boolean {
  return disabledCryptoSymbol(raw) !== null;
}
export const MARKET_SCAN_FOREX_SYMBOLS = [
  'XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD',
] as const;
export const MARKET_SCAN_SYMBOLS = [
  ...MARKET_SCAN_CRYPTO_SYMBOLS,
  ...MARKET_SCAN_FOREX_SYMBOLS,
] as const;
export type MarketScanSymbol = (typeof MARKET_SCAN_SYMBOLS)[number];

export const MARKET_SCAN_GROUPS: Array<{
  id: 'crypto' | 'forex';
  labelId: string;
  labelEn: string;
  symbols: readonly MarketScanSymbol[];
}> = [
  { id: 'crypto', labelId: 'Crypto · 24/7', labelEn: 'Crypto · 24/7', symbols: MARKET_SCAN_CRYPTO_SYMBOLS },
  { id: 'forex', labelId: 'Emas + Forex · sesi pasar', labelEn: 'Gold + Forex · market sessions', symbols: MARKET_SCAN_FOREX_SYMBOLS },
];

export function isMarketScanCryptoSymbol(raw: unknown): boolean {
  return (MARKET_SCAN_CRYPTO_SYMBOLS as readonly string[]).includes(
    String(raw || '').toUpperCase()
  );
}

/** Label tampilan: crypto USDT (BTCUSDT), emas/forex apa adanya. */
export function marketScanPairLabel(raw: unknown): string {
  const clean = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (isMarketScanCryptoSymbol(clean)) return clean.replace(/USD$/, 'USDT');
  return clean;
}

/** Normalisasi permintaan scan: terima BTCUSDT/BTCUSDm -> BTCUSD,
 *  buang yang tidak didukung, dedupe, urutan mengikuti daftar resmi. */
export function normalizeMarketScanSymbols(raw: unknown): MarketScanSymbol[] {
  const list = Array.isArray(raw) ? raw : [raw];
  const wanted = new Set<string>();
  for (const item of list) {
    let clean = String(item || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
    clean = clean.replace(/(M|C|Z)$/, '');
    if (clean.endsWith('USDT')) clean = `${clean.slice(0, -4)}USD`;
    if ((MARKET_SCAN_SYMBOLS as readonly string[]).includes(clean)) wanted.add(clean);
  }
  return MARKET_SCAN_SYMBOLS.filter((s) => wanted.has(s));
}

export interface MarketScanBestCandidate {
  symbol: string;
  ok: boolean;
  marketClosed?: boolean;
  regime?: string | null;
  confidenceScore?: number | null;
  suitableCategories?: Array<{ category: string }> | string[];
}

/** Pair terbaik hasil scan banyak: pasar buka, ada kategori cocok,
 *  skor indikator tertinggi, rezim volatil dihukum. Null = belum ada
 *  yang layak (jujur, bukan dipaksakan). */
export function pickBestMarketScanPair(
  results: MarketScanBestCandidate[]
): string | null {
  let best: { symbol: string; score: number } | null = null;
  for (const r of results) {
    if (!r.ok || r.marketClosed) continue;
    const suitable = (r.suitableCategories || []).length;
    if (!suitable) continue;
    let score = (r.confidenceScore || 0) + suitable * 10;
    if (r.regime === 'VOLATIL') score -= 40;
    if (!best || score > best.score) best = { symbol: r.symbol.toUpperCase(), score };
  }
  return best?.symbol || null;
}
