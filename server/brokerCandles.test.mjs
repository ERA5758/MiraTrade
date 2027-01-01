import assert from 'node:assert/strict';
import {
  brokerCandleHoursAttempts,
  brokerCandleShortageText,
  brokerSymbolAliases,
  buildBrokerSymbolAliasMap,
  mergeBrokerCandles,
} from './brokerCandles.ts';

// Bug 2 Jan 2027: DOGEUSD kosong karena simbol broker DOGEUSDTm
// tidak pernah ter-resolve dari permintaan DOGEUSD.
assert.deepEqual(brokerSymbolAliases('DOGEUSDTm'), ['DOGEUSDTM', 'DOGEUSDT', 'DOGEUSD']);
assert.deepEqual(brokerSymbolAliases('BTCUSDm'), ['BTCUSDM', 'BTCUSD']);
const map = buildBrokerSymbolAliasMap(['BTCUSDm', 'BTCUSDTm', 'DOGEUSDTm', 'SOLUSDTm', 'XAUUSDm']);
assert.equal(map.get('DOGEUSD'), 'DOGEUSDTm');
assert.equal(map.get('SOLUSD'), 'SOLUSDTm');
assert.equal(map.get('BTCUSD'), 'BTCUSDm', 'USDm menang atas USDTm');
assert.equal(map.get('XAUUSD'), 'XAUUSDm');
assert.equal(map.get('ADAUSD'), undefined, 'simbol tidak ada di broker = tidak tersedia jujur');

// Backfill: jendela hours dilebarkan sampai candle cukup.
const attempts = brokerCandleHoursAttempts(5, 500);
assert.ok(attempts.length >= 2 && attempts[1] > attempts[0]);
assert.ok(attempts.every((h) => h <= 24 * 60));

// Gabung hasil percobaan: dedupe waktu, urut naik.
const merged = mergeBrokerCandles(
  [{ time: 300, open: 1, high: 1, low: 1, close: 1, volume: 1 }],
  [
    { time: 100, open: 1, high: 1, low: 1, close: 1, volume: 1 },
    { time: 300, open: 2, high: 2, low: 2, close: 2, volume: 2 },
  ]
);
assert.deepEqual(merged.map((c) => c.time), [100, 300]);
assert.equal(merged[1].close, 2);

// Alasan kekurangan candle jujur berangka (SOL 166/220).
assert.match(brokerCandleShortageText('SOLUSD', { h1: 80, m15: 90, m5: 166 }), /M5 166\/220/);

console.log('brokerCandles.test.mjs OK');
