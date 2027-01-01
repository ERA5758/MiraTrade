// Daftar pair Scan Pasar Mira (perbaikan 2 Jan 2027: pengguna meminta
// crypto ditambah dan scan langsung banyak). Satu sumber untuk panel
// frontend + endpoint server: 6 crypto 24/7 (label USDT, simbol broker
// USDT diprioritaskan server) + emas/forex sesi pasar = 11 pair.
// Nilai internal tetap bentuk USD (BTCUSD dst) supaya preset/jurnal
// autopilot tidak berubah nama; label tampilan crypto memakai USDT.

export const MARKET_SCAN_CRYPTO_SYMBOLS = [
  'BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSD', 'LTCUSD', 'DOGEUSD',
] as const;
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
