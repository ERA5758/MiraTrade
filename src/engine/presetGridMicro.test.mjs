import assert from 'node:assert/strict';
import {
  BOT_READY_PRESETS,
  GRID_MICRO_MAX_LEVELS,
  SCALPING_PRESETS,
  applyBotReadyPreset,
  evaluateScalpingGuardrails,
  evaluateScalpingSignalAtBar,
  gridMicroPlan,
  maxOpenPositionsForStrategy,
  prepareScalpingSeries,
  scalpingPreset,
  shouldAddGridMicroLevel,
} from './scalping.ts';

// 17 preset (13 aktif; Ichimoku + 3 EA pola publik nonaktif), GRID Micro ke-13, Range Rejection Sideways ke-14 bebas paket.
assert.equal(SCALPING_PRESETS.length, 17);
assert.equal(SCALPING_PRESETS[12].id, 'GRID_MICRO');
assert.equal(SCALPING_PRESETS[13].id, 'RANGE_REJECTION_SIDEWAYS');
assert.equal(maxOpenPositionsForStrategy('GRID_MICRO'), 4);
assert.equal(maxOpenPositionsForStrategy('EMA_PULLBACK'), 1);
assert.match(scalpingPreset('GRID_MICRO').weakness, /tren kuat satu arah/);

// Preset siap pakai mengisi formulir benar; scanner hanya Pro.
const baseConfig = {
  id: 'x', name: 'Bot', botType: 'GRID', symbol: 'BTCUSD', timeframe: 'M15',
  baseVolumeLot: 0.05, orderPerLevelLot: 0.05, gridLevels: 5,
  maxDailyDrawdownPct: 8, maxSpreadPoints: 100, scannerEnabled: true, scannerMode: 'FILTER',
};
const names = BOT_READY_PRESETS.map((p) => p.name);
for (const n of ['XAUUSD London', 'XAUUSD New York', 'EURUSD Sideways Asia']) {
  assert.ok(names.includes(n), `preset ${n} ada`);
}
for (const ready of BOT_READY_PRESETS) {
  assert.ok(ready.sessionWibLabel.includes('WIB'));
  assert.ok(ready.marketCharacter.length > 10);
  assert.ok(ready.turnOffWhen.length > 10);
  const basic = applyBotReadyPreset(baseConfig, ready.id, 'BASIC');
  assert.equal(basic.botType, 'SCALPING');
  assert.equal(basic.scalpingStrategyId, ready.strategyId);
  assert.equal(basic.symbol, ready.symbol);
  assert.equal(basic.timeframe, ready.timeframe);
  assert.equal(basic.baseVolumeLot, ready.baseVolumeLot);
  assert.equal(basic.maxDailyDrawdownPct, ready.maxDailyDrawdownPct);
  assert.equal(basic.scannerEnabled, false, 'non-Pro scanner mati, preset tetap bisa dipakai');
  const pro = applyBotReadyPreset(baseConfig, ready.id, 'PRO');
  assert.equal(pro.scannerEnabled, true, 'Pro scanner menyala dari preset');
}
const gridPreset = applyBotReadyPreset(baseConfig, 'xauusd-grid-micro-sideways', 'BASIC');
assert.equal(gridPreset.gridLevels, GRID_MICRO_MAX_LEVELS);
assert.equal(gridPreset.orderPerLevelLot, gridPreset.baseVolumeLot);

// Rencana GRID Micro: lot sama tiap level (anti-martingale), eksposur cap.
const plan = gridMicroPlan(2, 0.01);
assert.equal(plan.maxLevels, 4);
assert.equal(plan.lotPerLevel, 0.01);
assert.equal(plan.maxExposureLot, 0.04);
assert.ok(Math.abs(plan.stepDistance - 0.7) < 1e-9);
assert.ok(Math.abs(plan.stopLossDistance - 4.4) < 1e-9);
assert.ok(Math.abs(plan.takeProfitDistance - 1.1) < 1e-9);

// Level lanjutan: step melawan, batas level, jeda, time-stop.
const t0 = Date.UTC(2026, 11, 28, 15, 0);
const addBase = {
  side: 'BUY', openLevels: 1, lastEntryPrice: 2000, currentPrice: 1999,
  stepDistance: 0.7, lastOrderAtMs: t0, cycleOpenedAtMs: t0, nowMs: t0 + 10 * 60_000,
};
assert.equal(shouldAddGridMicroLevel(addBase).allowed, true);
assert.equal(shouldAddGridMicroLevel({ ...addBase, currentPrice: 1999.6 }).allowed, false, 'belum satu step');
assert.equal(shouldAddGridMicroLevel({ ...addBase, openLevels: 4 }).allowed, false, 'batas eksposur 4 level');
assert.equal(shouldAddGridMicroLevel({ ...addBase, nowMs: t0 + 60_000 }).allowed, false, 'jeda antar level');
assert.equal(
  shouldAddGridMicroLevel({ ...addBase, nowMs: t0 + 12 * 60 * 60_000 }).allowed,
  false,
  'time-stop siklus'
);
assert.equal(
  shouldAddGridMicroLevel({ ...addBase, side: 'SELL', currentPrice: 2001 }).allowed,
  true,
  'SELL level saat harga naik melawan'
);

// Guardrail: GRID Micro boleh 4 posisi, EA lain tetap 1; cooldown + rugi harian.
const guardBase = {
  nowMs: t0, tradesTodayForBot: 0, dailyPnlUsd: 0, balanceUsd: 10000,
  maxDailyDrawdownPct: 3, spreadPoints: 10, maxSpreadPoints: 60,
};
assert.equal(evaluateScalpingGuardrails({ ...guardBase, strategyId: 'GRID_MICRO', openPositionsForBot: 3 }).allowed, true);
assert.equal(evaluateScalpingGuardrails({ ...guardBase, strategyId: 'GRID_MICRO', openPositionsForBot: 4 }).allowed, false);
assert.equal(evaluateScalpingGuardrails({ ...guardBase, strategyId: 'EMA_PULLBACK', openPositionsForBot: 1 }).allowed, false);
assert.equal(
  evaluateScalpingGuardrails({ ...guardBase, strategyId: 'GRID_MICRO', openPositionsForBot: 0, lastLossAtMs: t0 - 60_000 }).allowed,
  false,
  'cooldown sesudah loss'
);
assert.equal(
  evaluateScalpingGuardrails({ ...guardBase, strategyId: 'GRID_MICRO', openPositionsForBot: 0, dailyPnlUsd: -400 }).allowed,
  false,
  'batas rugi harian'
);

// Sinyal entry awal GRID Micro pada range sideways: cari bar sinyal
// dari seri range deterministik, SL keseluruhan 2,2 ATR, TP 0,55 ATR.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const END_MS = Date.UTC(2026, 11, 28, 15, 0); // London + NY buka
let found = null;
for (const seed of [21, 22, 23, 24, 25]) {
  if (found) break;
  const rand = rng(seed);
  const closes = [];
  let price = 2000;
  for (let i = 0; i < 320; i++) {
    price += (2000 - price) * 0.07 + (rand() - 0.5) * 5.2;
    closes.push(price);
  }
  const candles = closes.map((close, i) => {
    const open = i === 0 ? close : closes[i - 1];
    return {
      time: Math.floor((END_MS - (closes.length - 1 - i) * 5 * 60_000) / 1000),
      open, high: Math.max(open, close) + 0.25, low: Math.min(open, close) - 0.25,
      close, volume: 100,
    };
  });
  const prep = prepareScalpingSeries(candles);
  for (let i = 60; i < candles.length - 1 && !found; i++) {
    const sig = evaluateScalpingSignalAtBar('GRID_MICRO', prep, i);
    if (sig) found = sig;
  }
}
assert.ok(found, 'sinyal GRID Micro ditemukan pada range sideways');
assert.ok(Math.abs(found.stopLossDistance - 2.2 * found.atr) < 1e-9, 'SL keseluruhan 2,2 ATR');
assert.ok(Math.abs(found.takeProfitDistance - 0.55 * found.atr) < 1e-9, 'TP basket 0,55 ATR');
assert.match(found.reason, /GRID Micro/);

console.log('presetGridMicro: lolos');
