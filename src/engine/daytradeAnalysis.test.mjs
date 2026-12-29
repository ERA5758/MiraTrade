import assert from 'node:assert/strict';
import {
  analyzeLiveDayTrade,
  detectSwings,
  fibonacciLevels,
} from './daytradeAnalysis.ts';
import { evaluateDayTradeRisk, mulberry32 } from './daytrade.ts';

// Rabu 30 Des 2026 10.00 UTC = sesi London berjalan.
const NOW = Date.UTC(2026, 11, 30, 10, 0);
const END_SEC = Math.floor(NOW / 1000) - 300; // candle tertutup terakhir

function candlesFromCloses(closes, wick = 0.6) {
  return closes.map((close, i) => {
    const open = i === 0 ? close : closes[i - 1];
    return {
      time: END_SEC - (closes.length - 1 - i) * 300,
      open,
      high: Math.max(open, close) + wick,
      low: Math.min(open, close) - wick,
      close,
      volume: 100,
    };
  });
}

// --- Fibonacci dari swing fixture -------------------------------------------
const fib = fibonacciLevels(4300, 4350);
assert.equal(fib.direction, 'UP');
assert.deepEqual(
  fib.levels.map((l) => l.price),
  [4330.9, 4325, 4319.1]
);
assert.equal(fib.zone.top, 4325);
assert.equal(fib.zone.bottom, 4319.1);
const fibDown = fibonacciLevels(4350, 4300);
assert.equal(fibDown.levels[1].price, 4325);

// --- Deteksi swing ------------------------------------------------------------
const swingCloses = Array.from({ length: 60 }, (_, i) => {
  const phase = i % 20;
  return 4292 + (phase <= 10 ? phase * 1.6 : (20 - phase) * 1.6);
});
const swings = detectSwings(
  swingCloses.map((close, i) => ({
    time: END_SEC - (swingCloses.length - 1 - i) * 300,
    open: close,
    high: close + 0.2,
    low: close - 0.2,
    close,
    volume: 100,
  }))
);
assert.ok(swings.some((s) => s.kind === 'high'), 'swing high terdeteksi');
assert.ok(swings.some((s) => s.kind === 'low'), 'swing low terdeteksi');
for (const s of swings) assert.ok(s.price > 4280 && s.price < 4320);

// --- Bull flag -> rencana ------------------------------------------------------
const flagCloses = [];
for (let i = 0; i < 200; i++) flagCloses.push(4300 + Math.sin(i / 9) * 2 + i * 0.02);
// Impuls naik kuat 8 candle
for (let i = 1; i <= 8; i++) flagCloses.push(4304 + i * 3);
// Konsolidasi menyempit 8 candle, tarik balik kecil
for (let i = 0; i < 8; i++) flagCloses.push(4327 - i * 0.35 + (i % 2) * 0.5);
const flagCandles = candlesFromCloses(flagCloses, 0.5);
const flagResult = analyzeLiveDayTrade({ candles: flagCandles, session: 'LONDON', nowMs: NOW, spreadPoints: 20 });
assert.equal(flagResult.ok, true, JSON.stringify(flagResult));
assert.ok(flagResult.plan, `flag harus menghasilkan rencana: ${flagResult.noSetupReason}`);
assert.equal(flagResult.plan.side, 'BUY');
assert.ok(flagResult.plan.stopLoss < flagResult.plan.entry);
assert.ok(flagResult.plan.takeProfit > flagResult.plan.entry);
assert.ok(flagResult.fibonacci, 'Fibonacci dari swing impuls tersedia');

// Rencana hasil analisis lolos jalur risk gate Sprint 1.
const verdict = evaluateDayTradeRisk(flagResult.plan, {
  equityUsd: 10000,
  riskPct: 0.5,
  plansToday: 0,
  planSidesToday: [],
  dailyLossUsd: 0,
  dailyLossLimitUsd: 300,
  openRiskUsd: 0,
  openPositionsWithoutSl: 0,
  accountRiskLimitPct: 3,
  nowMs: NOW,
  sessionOpen: true,
  spreadPoints: 20,
  newsInMinutes: 300,
});
assert.equal(verdict.verdict, 'PASS', JSON.stringify(verdict.checks));

// Edit manual sesudah analisis tetap bekerja: SL digeser, verdict dihitung ulang.
const edited = { ...flagResult.plan, stopLoss: flagResult.plan.entry - 1 };
const editedVerdict = evaluateDayTradeRisk(edited, {
  equityUsd: 10000, riskPct: 0.5, plansToday: 0, planSidesToday: [],
  dailyLossUsd: 0, dailyLossLimitUsd: 300, openRiskUsd: 0,
  openPositionsWithoutSl: 0, accountRiskLimitPct: 3, nowMs: NOW,
  sessionOpen: true, spreadPoints: 20, newsInMinutes: 300,
});
assert.ok(editedVerdict.lot.lot >= verdict.lot.lot, 'SL lebih dekat = lot tidak lebih kecil');

// --- Data acak tanpa pola -> jujur belum ada setup, tanpa rencana --------------
const rand = mulberry32(42);
const randomCloses = [];
let p = 4300;
for (let i = 0; i < 240; i++) {
  p += (rand() - 0.5) * 1.6;
  randomCloses.push(p);
}
const randomResult = analyzeLiveDayTrade({
  candles: candlesFromCloses(randomCloses, 0.4),
  session: 'LONDON',
  nowMs: NOW,
  spreadPoints: 20,
});
assert.equal(randomResult.ok, true, JSON.stringify(randomResult));
assert.equal(randomResult.plan, null, 'data acak tidak boleh mengarang rencana');
assert.match(randomResult.noSetupReason, /Belum ada setup/);

// --- Harga basi ditolak saat sesi berjalan --------------------------------------
const stale = analyzeLiveDayTrade({
  candles: flagCandles,
  session: 'LONDON',
  nowMs: NOW + 45 * 60_000,
  spreadPoints: 20,
});
assert.equal(stale.ok, false);
assert.match(stale.error, /basi/);

// --- Data kurang ditolak jujur ---------------------------------------------------
const short = analyzeLiveDayTrade({
  candles: flagCandles.slice(-40),
  session: 'LONDON',
  nowMs: NOW,
});
assert.equal(short.ok, false);
assert.match(short.error, /minimal/);

console.log('daytradeAnalysis.test.mjs: semua lolos');
