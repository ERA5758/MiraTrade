import assert from 'node:assert/strict';
import { scanMarketRegime } from './marketScan.ts';

const NOW = 1_800_000_000_000;
function candles(closes, wick = 0.4) {
  return closes.map((close, i) => ({
    time: NOW / 1000 - (closes.length - i) * 300,
    open: i === 0 ? close : closes[i - 1],
    high: Math.max(close, i === 0 ? close : closes[i - 1]) + wick,
    low: Math.min(close, i === 0 ? close : closes[i - 1]) - wick,
    close,
  }));
}

// Sideways: osilasi sin kecil di sekitar 3500
const sideways = candles(Array.from({ length: 300 }, (_, i) => 3500 + Math.sin(i / 6) * 4));
const side = scanMarketRegime('XAUUSD', sideways, NOW);
assert.equal(side.ok, true);
assert.ok(['SIDEWAYS', 'SQUEEZE_BREAKOUT_WATCH'].includes(side.regime), side.regime);
assert.ok(side.suitableCategories.some((c) => c.category === 'Sideways' || c.category === 'Breakout'));
assert.ok(side.indicators.length >= 6);

// Trending bullish: naik konsisten
const up = candles(Array.from({ length: 300 }, (_, i) => 3200 + i * 1.6 + Math.sin(i / 5) * 1.5));
const bull = scanMarketRegime('XAUUSD', up, NOW);
assert.equal(bull.ok, true);
assert.equal(bull.regime, 'TRENDING_BULLISH', JSON.stringify(bull.indicators));
assert.ok(bull.suitableCategories.some((c) => c.category === 'Penerusan Tren'));
assert.ok(bull.avoidCategories.some((c) => c.category === 'Reversal'));

// Trending bearish
const down = candles(Array.from({ length: 300 }, (_, i) => 3800 - i * 1.6 + Math.sin(i / 5) * 1.5));
const bear = scanMarketRegime('XAUUSD', down, NOW);
assert.equal(bear.regime, 'TRENDING_BEARISH', JSON.stringify(bear.indicators));

// Candle belum cukup -> jujur gagal, tidak mengarang
const few = scanMarketRegime('XAUUSD', sideways.slice(0, 50), NOW);
assert.equal(few.ok, false);

// Candle berjalan (belum tertutup) tidak dipakai
const withRunning = [...sideways, { time: NOW / 1000 - 60, open: 9999, high: 9999, low: 9999, close: 9999 }];
const filtered = scanMarketRegime('XAUUSD', withRunning, NOW);
assert.equal(filtered.ok, true);
assert.ok(filtered.price < 3600);

console.log('marketScan.test.mjs OK', side.regime, bull.regime, bear.regime);

import { scanMarketMultiTimeframe, marketSessionInfo } from './marketScan.ts';
const multi = scanMarketMultiTimeframe('XAUUSD', { H1: up, M15: up, M5: up }, NOW);
assert.equal(multi.ok, true);
assert.equal(multi.timeframes.length, 3);
assert.equal(multi.validUntilMs - multi.scannedAtMs, 3600000);
assert.ok(multi.session.label.length > 0);
assert.ok(typeof multi.confluenceNote === 'string' && multi.confluenceNote.length > 0);
console.log('multi OK', multi.regime, multi.session.label);
// Mini Analisis Live per TF: level asli dari candle, fib 0,382/0,5/0,618
for (const tf of multi.timeframes) {
  assert.ok(tf.mini, `mini ${tf.timeframe} ada`);
  assert.ok(tf.mini.closes.length >= 2);
  assert.ok(tf.mini.support === null || tf.mini.support <= tf.mini.resistance);
  if (tf.mini.fibonacci) {
    assert.deepEqual(tf.mini.fibonacci.levels.map((l) => l.ratio), [0.382, 0.5, 0.618]);
    assert.ok(tf.mini.fibonacci.zone.top >= tf.mini.fibonacci.zone.bottom);
  }
}
console.log('mini S/R Fibonacci OK');

// Pasar tutup: candle terakhir lama tetap scan jujur berlabel tutup
const stale = scanMarketMultiTimeframe('XAUUSD', { H1: up, M15: up, M5: up }, NOW + 3 * 3600000);
assert.equal(stale.ok, true);
assert.equal(stale.marketClosed, true);
assert.ok(stale.dataNote.includes('Pasar tutup'));
console.log('stale OK', stale.dataAgeMinutes);

// Candle broker tertinggal tapi harga broker bergerak: BUKAN pasar tutup
const staleBrokerAlive = scanMarketMultiTimeframe('XAUUSD', { H1: up, M15: up, M5: up }, NOW + 3 * 3600000, { dataSource: 'broker Exness via TickerAll', brokerQuoteFresh: true });
assert.equal(staleBrokerAlive.marketClosed, false);
assert.equal(staleBrokerAlive.dataStale, true);
assert.ok(staleBrokerAlive.dataNote.includes('tertinggal'));
assert.ok(!staleBrokerAlive.dataNote.includes('Pasar tutup'));
console.log('stale broker alive OK');
