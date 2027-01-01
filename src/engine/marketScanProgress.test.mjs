import assert from 'node:assert/strict';
import {
  initMarketScanProgress,
  markMarketScanScanning,
  markMarketScanResult,
  markMarketScanBest,
  marketScanPhaseLabel,
} from './marketScanProgress.ts';

// Animasi scan mengikuti progres request asli, bukan timer palsu.
let entries = initMarketScanProgress(['BTCUSD', 'BNBUSD', 'XAUUSD']);
assert.deepEqual(entries.map((e) => e.state), ['pending', 'pending', 'pending']);
entries = markMarketScanScanning(entries, 'BTCUSD');
assert.equal(marketScanPhaseLabel(entries), 'AUTO SCAN · BTCUSD');
entries = markMarketScanResult(entries, {
  symbol: 'BTCUSD', ok: true, scan: { regimeLabel: 'Sideways / Range' },
});
assert.equal(entries[0].state, 'done');
assert.equal(entries[0].regimeLabel, 'Sideways / Range');
entries = markMarketScanScanning(entries, 'BNBUSD');
entries = markMarketScanResult(entries, {
  symbol: 'BNBUSD', ok: false, error: 'candle broker belum cukup',
});
assert.equal(entries[1].state, 'skipped');
assert.equal(entries[1].error, 'candle broker belum cukup');
// Hasil tidak bisa ditandai selesai sebelum request berjalan pun tetap
// jujur mengikuti hasil server; selesai hanya bila semua beres.
assert.notEqual(marketScanPhaseLabel(entries), 'SCAN SELESAI');
entries = markMarketScanResult(entries, {
  symbol: 'XAUUSD', ok: true, scan: { regimeLabel: 'Tren Naik' },
});
entries = markMarketScanBest(entries, 'BTCUSD');
assert.equal(marketScanPhaseLabel(entries), 'SCAN SELESAI');
assert.equal(entries[0].best, true);
assert.equal(entries[2].best, false);
console.log('marketScanProgress.test.mjs OK');
