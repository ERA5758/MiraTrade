import assert from 'node:assert/strict';
import {
  MARKET_SCAN_SYMBOLS,
  MARKET_SCAN_GROUPS,
  marketScanPairLabel,
  normalizeMarketScanSymbols,
  pickBestMarketScanPair,
} from './marketScanPairs.ts';

// Scan Pasar 2 Jan 2027: crypto ditambah, scan langsung banyak.
assert.equal(MARKET_SCAN_SYMBOLS.length, 11);
assert.deepEqual(MARKET_SCAN_GROUPS.map((g) => g.symbols.length), [6, 5]);
for (const sym of ['ETHUSD', 'SOLUSD', 'XRPUSD', 'LTCUSD', 'DOGEUSD']) {
  assert.ok(MARKET_SCAN_SYMBOLS.includes(sym), `${sym} ada di Scan Pasar`);
}
// Label crypto USDT, emas/forex apa adanya.
assert.equal(marketScanPairLabel('BTCUSD'), 'BTCUSDT');
assert.equal(marketScanPairLabel('DOGEUSD'), 'DOGEUSDT');
assert.equal(marketScanPairLabel('XAUUSD'), 'XAUUSD');
assert.equal(marketScanPairLabel('USDJPY'), 'USDJPY');
// Normalisasi permintaan multi: USDT/m diterima, asing dibuang, dedupe.
assert.deepEqual(
  normalizeMarketScanSymbols(['DOGEUSDT', 'BTCUSDm', 'BTCUSD', 'ADAUSD', 'XAUUSD']),
  ['BTCUSD', 'DOGEUSD', 'XAUUSD']
);
assert.deepEqual(normalizeMarketScanSymbols('ETHUSDT'), ['ETHUSD']);
assert.deepEqual(normalizeMarketScanSymbols([]), []);
// Pair terbaik: kategori cocok + skor, volatil dihukum, tutup/gagal dilewati.
assert.equal(
  pickBestMarketScanPair([
    { symbol: 'BTCUSD', ok: true, regime: 'SIDEWAYS', confidenceScore: 70, suitableCategories: [{ category: 'Sideways' }] },
    { symbol: 'ETHUSD', ok: true, regime: 'VOLATIL', confidenceScore: 95, suitableCategories: [{ category: 'Breakout' }] },
    { symbol: 'DOGEUSD', ok: false, regime: null, confidenceScore: null, suitableCategories: [] },
    { symbol: 'XAUUSD', ok: true, marketClosed: true, regime: 'SIDEWAYS', confidenceScore: 99, suitableCategories: [{ category: 'Sideways' }] },
  ]),
  'BTCUSD'
);
assert.equal(
  pickBestMarketScanPair([
    { symbol: 'BTCUSD', ok: true, regime: 'TRANSISI', confidenceScore: 40, suitableCategories: [] },
  ]),
  null,
  'tidak ada kategori cocok = belum ada pair layak, jujur'
);
console.log('marketScanPairs.test.mjs OK');
