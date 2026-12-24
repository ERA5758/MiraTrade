import assert from 'node:assert/strict';
import {
  INDICATOR_KINDS,
  INDICATOR_OPTIONS,
  computeADXSeries,
  computeATRSeries,
  computeCCISeries,
  computeDonchianSeries,
  computeIchimokuSeries,
  computeIndicatorSeries,
  computeKeltnerSeries,
  computeParabolicSARSeries,
  computeStochasticSeries,
  computeSupertrendSeries,
  computeVWAPSeries,
  computeWilliamsRSeries,
  defaultIndicatorPeriod,
  evaluateConfirmationsAtBar,
  formatIndicatorLabel,
  getLatestCustomIndicatorState,
  normalizeConfirmations,
  prepareCustomSeries,
  evaluateCustomSignalAtBar,
} from './indicators.ts';

const approx = (actual, expected, eps = 1e-6, msg = '') =>
  assert.ok(Math.abs(actual - expected) <= eps, `${msg} ${actual} != ${expected}`);

// Candle linear naik: close 100+i, high close+1, low close-1, volume 10.
const linear = Array.from({ length: 160 }, (_, i) => {
  const close = 100 + i;
  return { time: i * 300, open: close, high: close + 1, low: close - 1, close, volume: 10 };
});
const last = (arr) => arr[arr.length - 1];

// --- Ichimoku asli 9/26/52 ---
const ichi = computeIchimokuSeries(linear, 26);
approx(ichi.tenkan[8], 104, 1e-9, 'Tenkan(9)');
approx(ichi.kijun[25], 112.5, 1e-9, 'Kijun(26)');
assert.ok(Number.isNaN(ichi.senkouA[50]), 'Senkou A pemanasan');
approx(ichi.senkouA[51], (ichi.tenkan[25] + ichi.kijun[25]) / 2, 1e-9, 'Senkou A geser 26');
assert.ok(Number.isFinite(ichi.senkouB[77]), 'Senkou B siap sesudah 52+26');
approx(ichi.chikou[100], linear[74].close, 1e-9, 'Chikou harga 26 lalu');
approx(last(computeIndicatorSeries(linear, 'ICHIMOKU_TENKAN', 9)), last(ichi.tenkan));
approx(last(computeIndicatorSeries(linear, 'ICHIMOKU_SENKOU_B', 52)), last(ichi.senkouB));

// --- VWAP bergulir: harga tipikal = close pada data linear ---
approx(last(computeVWAPSeries(linear, 10)), (250 + 259) / 2, 1e-9, 'VWAP(10)');
// Volume menimbang: candle volume besar menarik VWAP ke harga tipikalnya.
const vwapCandles = [
  { time: 0, open: 10, high: 12, low: 9, close: 11, volume: 100 },
  { time: 300, open: 20, high: 22, low: 19, close: 21, volume: 1 },
];
const vwap = computeVWAPSeries(vwapCandles, 2);
assert.ok(vwap[1] > 10.6 && vwap[1] < 11, `VWAP tertimbang volume ${vwap[1]}`);

// --- ATR Wilder + Supertrend ---
approx(last(computeATRSeries(linear, 14)), 2, 1e-9, 'ATR linear');
const st = computeSupertrendSeries(linear, 10, 3);
assert.ok(last(st) < last(linear).low, 'Supertrend uptrend di bawah harga');
const down = linear.map((c, i) => {
  const close = 300 - i;
  return { ...c, open: close, high: close + 1, low: close - 1, close };
});
assert.ok(last(computeSupertrendSeries(down, 10, 3)) > last(down).high, 'Supertrend downtrend di atas harga');

// --- Stochastic + Williams %R ---
const stoch = computeStochasticSeries(linear, 14);
// HH=close+1, LL=(close-13)-1, %K=100*14/15.
approx(last(stoch.k), (100 * 14) / 15, 1e-9, 'Stoch %K');
approx(last(stoch.d), last(stoch.k), 1e-9, 'Stoch %D');
approx(last(computeWilliamsRSeries(linear, 14)), -100 / 15, 1e-9, 'Williams %R');

// --- ADX Wilder: tren naik murni +DI dominan, ADX tinggi ---
const adx = computeADXSeries(linear, 14);
assert.ok(last(adx.plusDI) > 40 && last(adx.minusDI) === 0, '+DI dominan');
assert.ok(last(adx.adx) > 90, `ADX tren kuat ${last(adx.adx)}`);
const adxDown = computeADXSeries(down, 14);
assert.ok(last(adxDown.minusDI) > last(adxDown.plusDI), '-DI dominan saat turun');

// --- CCI: data linear di atas rata-rata ---
assert.ok(last(computeCCISeries(linear, 20)) > 100, 'CCI positif kuat');
assert.ok(last(computeCCISeries(down, 20)) < -100, 'CCI negatif kuat');

// --- Donchian kanal sebelumnya (breakout bisa terpicu) ---
const don = computeDonchianSeries(linear, 20);
approx(last(don.upper), linear[158].high, 1e-9, 'Donchian atas prev');
approx(last(don.lower), linear[139].low, 1e-9, 'Donchian bawah prev');
assert.ok(last(linear).close >= last(don.upper), 'close di Donchian atas');
const jump = [...linear, { time: 99999, open: 260, high: 266, low: 259, close: 265, volume: 10 }];
assert.ok(last(jump).close > last(computeDonchianSeries(jump, 20).upper), 'breakout Donchian');

// --- Keltner: EMA +/- 2xATR ---
const kelt = computeKeltnerSeries(linear, 20, 2);
approx(last(kelt.upper) - last(kelt.middle), 4, 1e-6, 'Keltner atas +2ATR');
approx(last(kelt.middle) - last(kelt.lower), 4, 1e-6, 'Keltner bawah -2ATR');

// --- Parabolic SAR ---
const sarUp = computeParabolicSARSeries(linear);
assert.ok(last(sarUp) < last(linear).low, 'SAR uptrend di bawah harga');
const sarDown = computeParabolicSARSeries(down);
assert.ok(last(sarDown) > last(down).high, 'SAR downtrend di atas harga');

// --- Semua seri terdaftar bisa dihitung dari candle bervariasi ---
const wavy = Array.from({ length: 220 }, (_, i) => {
  const close = 2000 + Math.sin(i / 7) * 18 + i * 0.35;
  return {
    time: i * 300, open: close - 1, high: close + 2.5, low: close - 2.5,
    close, volume: 100 + (i % 9) * 37,
  };
});
assert.equal(INDICATOR_KINDS.length, 31);
assert.equal(INDICATOR_OPTIONS.length, INDICATOR_KINDS.length);
for (const kind of INDICATOR_KINDS) {
  const series = computeIndicatorSeries(wavy, kind, defaultIndicatorPeriod(kind));
  assert.equal(series.length, wavy.length, kind);
  assert.ok(Number.isFinite(last(series)), `${kind} nilai terakhir finite`);
  assert.ok(formatIndicatorLabel(kind, defaultIndicatorPeriod(kind)).length > 2, kind);
}

// --- Sinyal Tenkan x Kijun + konfirmasi harga vs Kumo ---
const rule = {
  fastIndicator: 'ICHIMOKU_TENKAN', fastPeriod: 9,
  slowIndicator: 'ICHIMOKU_KIJUN', slowPeriod: 26,
  crossDirection: 'BOTH', rsiOversold: 30, rsiOverbought: 70, maxPositions: 1,
  confirmations: [{
    id: 'kumo', indicator: 'PRICE', period: 1, operator: 'ABOVE',
    compareKind: 'INDICATOR', value: 0,
    compareIndicator: 'ICHIMOKU_SENKOU_A', comparePeriod: 26, appliesTo: 'BUY',
  }],
};
const series = prepareCustomSeries(wavy, rule);
assert.ok(series.fast.some((v, i) => i > 60 && Number.isFinite(v) && Number.isFinite(series.slow[i])));
const states = evaluateConfirmationsAtBar(wavy, rule.confirmations, wavy.length - 2, 'BUY');
assert.equal(states.length, 1);
assert.ok(Number.isFinite(states[0].rightValue), 'Senkou A konfirmasi finite');
const state = getLatestCustomIndicatorState(wavy, rule, 2);
assert.ok(Number.isFinite(state.fastValue) && Number.isFinite(state.slowValue));

// Perpotongan buatan: fast naik menembus slow.
assert.equal(
  evaluateCustomSignalAtBar({ fast: [1, 1, 3], slow: [2, 2, 2] }, 2, rule),
  'BUY'
);

// Normalisasi konfirmasi: seri baru dipertahankan, tak dikenal jatuh ke RSI.
const norm = normalizeConfirmations([
  { indicator: 'SUPERTREND', period: 10, operator: 'BELOW', compareKind: 'INDICATOR', compareIndicator: 'ICHIMOKU_KIJUN', comparePeriod: 26, appliesTo: 'BUY' },
  { indicator: 'TIDAK_ADA', compareIndicator: 'JUGATIDAK', compareKind: 'INDICATOR' },
]);
assert.equal(norm[0].indicator, 'SUPERTREND');
assert.equal(norm[0].compareIndicator, 'ICHIMOKU_KIJUN');
assert.equal(norm[1].indicator, 'RSI');

console.log('indicators.test: semua lolos');
