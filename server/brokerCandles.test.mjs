import assert from 'node:assert/strict';
import {
  brokerCandleHoursAttempts,
  brokerCandleShortageText,
  brokerSymbolAliases,
  buildBrokerSymbolAliasMap,
  mergeBrokerCandles,
  parseBrokerSymbolNames,
  brokerSymbolCandidates,
} from './brokerCandles.ts';

// Bug 2 Jan 2027: DOGEUSD kosong karena simbol broker DOGEUSDTm
// tidak pernah ter-resolve dari permintaan DOGEUSD.
assert.deepEqual(brokerSymbolAliases('DOGEUSDTm'), ['DOGEUSDTM', 'DOGEUSDT', 'DOGEUSD']);
assert.deepEqual(brokerSymbolAliases('BTCUSDm'), ['BTCUSDM', 'BTCUSD']);
// Keputusan pengguna 2 Jan 2027: semua crypto pakai USDT broker,
// termasuk BTCUSDT. Varian USDT menang atas USD untuk semua alias.
const map = buildBrokerSymbolAliasMap(['BTCUSDm', 'BTCUSDTm', 'ETHUSDm', 'ETHUSDTm', 'DOGEUSDTm', 'SOLUSDTm', 'XAUUSDm', 'EURUSDm']);
assert.equal(map.get('DOGEUSD'), 'DOGEUSDTm');
assert.equal(map.get('SOLUSD'), 'SOLUSDTm');
assert.equal(map.get('BTCUSD'), 'BTCUSDTm', 'USDT menang atas USDm');
assert.equal(map.get('BTCUSDT'), 'BTCUSDTm');
assert.equal(map.get('BTCUSDm'.toUpperCase()), 'BTCUSDTm', 'permintaan USDm pun ke USDT');
assert.equal(map.get('BTCUSDTM'), 'BTCUSDTm');
assert.equal(map.get('ETHUSD'), 'ETHUSDTm');
assert.equal(map.get('XAUUSD'), 'XAUUSDm', 'emas tidak berubah');
assert.equal(map.get('EURUSD'), 'EURUSDm', 'forex tidak berubah');
assert.equal(map.get('ADAUSD'), undefined, 'simbol tidak ada di broker = tidak tersedia jujur');
// Fallback USD hanya bila varian USDT tidak ada di daftar akun.
const fallback = buildBrokerSymbolAliasMap(['BTCUSDm', 'XRPUSDm']);
assert.equal(fallback.get('BTCUSD'), 'BTCUSDm', 'fallback USD bila USDT tidak ada');
assert.equal(fallback.get('BTCUSDT'), 'BTCUSDm');
assert.equal(fallback.get('XRPUSD'), 'XRPUSDm');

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

// Audit DOGE: daftar simbol TickerAll bisa array/objek, bukan hanya
// {symbols:[string]}; semua bentuk wajib terbaca supaya alias terbentuk.
assert.deepEqual(parseBrokerSymbolNames(['DOGEUSDTm']), ['DOGEUSDTm']);
assert.deepEqual(parseBrokerSymbolNames({ symbols: ['DOGEUSDTm'] }), ['DOGEUSDTm']);
assert.deepEqual(parseBrokerSymbolNames([{ symbol: 'DOGEUSDTm' }, { name: 'SOLUSDTm' }]), ['DOGEUSDTm', 'SOLUSDTm']);
assert.deepEqual(parseBrokerSymbolNames({ symbols: [{ symbol: 'DOGEUSDTm' }] }), ['DOGEUSDTm']);
assert.deepEqual(parseBrokerSymbolNames(null), []);
// Kandidat varian crypto USDT dulu, USD fallback; emas/forex tetap.
assert.deepEqual(brokerSymbolCandidates('DOGEUSD'), ['DOGEUSDTm', 'DOGEUSDT', 'DOGEUSDm', 'DOGEUSD']);
assert.deepEqual(brokerSymbolCandidates('BTCUSDT'), ['BTCUSDTm', 'BTCUSDT', 'BTCUSDm', 'BTCUSD']);
assert.deepEqual(brokerSymbolCandidates('XAUUSD'), ['XAUUSDm', 'XAUUSD']);

console.log('brokerCandles.test.mjs OK');
