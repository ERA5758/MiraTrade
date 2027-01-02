import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { ForwardTestEngine } from './forwardTest.ts';
import {
  evaluateScalpingSignalAtBar,
  latestScalpingSignal,
  prepareScalpingSeries,
} from '../src/engine/scalping.ts';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}
const END_MS = Date.UTC(2026, 11, 28, 15, 0); // Senin, London+NY buka
function trendCandles(seed, drift) {
  const rand = rng(seed);
  const closes = [];
  let price = 2000;
  for (let i = 0; i < 320; i++) {
    const pullback = i % 18 >= 15 ? -drift * 2.2 : 0;
    price += drift + pullback + (rand() - 0.5) * 1.6;
    closes.push(price);
  }
  return closes.map((close, i) => {
    const open = i === 0 ? close : closes[i - 1];
    return {
      time: Math.floor((END_MS - (closes.length - 1 - i) * 5 * 60_000) / 1000),
      open,
      high: Math.max(open, close) + 0.35,
      low: Math.min(open, close) - 0.35,
      close,
      volume: 100,
    };
  });
}
let candles = null;
let signal = null;
for (let seed = 1; seed < 60 && !signal; seed++) {
  for (const drift of [0.55, -0.55]) {
    const full = trendCandles(seed, drift);
    const series = prepareScalpingSeries(full);
    for (let i = full.length - 1; i > 220; i--) {
      const s = evaluateScalpingSignalAtBar('EMA_PULLBACK', series, i);
      if (s) {
        candles = [...full.slice(0, i + 1), { ...full[i], time: full[i].time + 300 }];
        signal = latestScalpingSignal('EMA_PULLBACK', candles);
        break;
      }
    }
    if (signal) break;
  }
}
assert.ok(signal, 'dataset uji harus memberi sinyal EMA_PULLBACK');
const lastClose = candles[candles.length - 1].close;

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'miratrade-forward-'));
let nowMs = END_MS;
let quotePrice = lastClose;
const makeEngine = () =>
  new ForwardTestEngine({
    dataDir: dir,
    persistent: true,
    tickMs: 60_000,
    now: () => nowMs,
    log: () => {},
    getQuotes: async (symbols) =>
      symbols.map((symbol) => ({
        symbol,
        bid: quotePrice - 0.15,
        ask: quotePrice + 0.15,
        mid: quotePrice,
        spreadPoints: 30,
        change24hPct: 0,
        timestamp: nowMs,
        source: 'precision_sim',
        marketOpen: true,
      })),
    getCandles: async () => candles,
    getNewsEvents: async () => [],
  });

const engine = makeEngine();
engine.start();
// start() memicu tick pertama async; tunggu selesai lalu tick eksplisit.
await new Promise((r) => setTimeout(r, 50));
await engine.tickOnce();
let dash = engine.getDashboard(nowMs);
assert.equal(dash.performance.length, 14); // 13 katalog + 1 shadow Gold Breakout
assert.equal(dash.status.activeEaCount, 13); // katalog tetap 13, shadow bukan EA ke-14
assert.equal(dash.status.shadowEaCount, 1);
assert.equal(dash.status.forwardEaCount, 14);
const shadowRow = dash.performance.find((r) => r.strategyId === 'GOLD_BREAKOUT_SR');
assert.ok(shadowRow, 'shadow ikut forward test demo');
assert.equal(shadowRow.shadow, true);
assert.equal(shadowRow.closedOrders, 0, 'shadow mulai dari nol');
assert.equal(shadowRow.shadowStartedAt, END_MS, 'hitungan shadow mulai tick pertama');
assert.ok(shadowRow.lastEvaluatedAt, 'server benar-benar mengevaluasi shadow');
assert.equal(dash.status.shadow.strategyId, 'GOLD_BREAKOUT_SR');
assert.equal(dash.status.shadow.startedAt, END_MS);
assert.ok(dash.status.shadow.lastTickAt, 'tick shadow tercatat');
assert.equal(dash.status.shadow.evaluation.due, false, 'belum due evaluasi');
assert.ok(!dash.performance.some((r) => r.strategyId === 'NIGHT_SCALPER'), 'Night Scalper tetap mati');
assert.ok(!dash.performance.some((r) => r.strategyId === 'GOLD_SINGLE_SCALPER'), 'Gold Single tetap mati');
assert.equal(dash.status.running, true);
assert.ok(dash.status.lastEvaluatedAt, 'status kesehatan evaluasi terbaca');
const emaRow = dash.performance.find((r) => r.strategyId === 'EMA_PULLBACK');
assert.ok(emaRow.openPosition, 'forward test membuka posisi demo dari sinyal');
assert.equal(emaRow.openPosition.side, signal.side);
const openCount1 = dash.status.openPositionCount;

// Anti-dobel: tick lagi pada candle sinyal yang sama tidak membuka kedua.
await engine.tickOnce();
dash = engine.getDashboard(nowMs);
assert.equal(dash.status.openPositionCount, openCount1, 'satu posisi per EA, tidak dobel');

// Persistensi/restart: instance baru membaca state yang sama dari disk.
engine.stop();
const engine2 = makeEngine();
engine2.start();
await new Promise((r) => setTimeout(r, 50));
dash = engine2.getDashboard(nowMs);
assert.equal(
  dash.performance.find((r) => r.strategyId === 'EMA_PULLBACK').openPosition?.id,
  emaRow.openPosition.id,
  'posisi terbuka persisten melewati restart'
);

// TP/SL: gerakkan harga melewati TP (BUY) atau SL, posisi tertutup tercatat.
const pos = dash.performance.find((r) => r.strategyId === 'EMA_PULLBACK').openPosition;
quotePrice = pos.side === 'BUY' ? pos.takeProfit + 1 : pos.stopLoss - 1;
nowMs += 60_000;
await engine2.tickOnce();
dash = engine2.getDashboard(nowMs);
const emaAfter = dash.performance.find((r) => r.strategyId === 'EMA_PULLBACK');
assert.equal(emaAfter.openPosition, null, 'posisi tertutup saat TP/SL tersentuh');
assert.ok(emaAfter.closedOrders >= 1, 'order tertutup tercatat untuk dashboard');
assert.ok(dash.recentTrades.length >= 1);
assert.ok(fs.existsSync(path.join(dir, 'forward-test-state.json')), 'state persisten di disk');
engine2.stop();

console.log('forwardTest.test ok');
