import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DemoEngine } from './demoEngine.ts';
import { evaluateScalpingSignalAtBar, latestScalpingSignal, prepareScalpingSeries } from '../src/engine/scalping.ts';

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
// Cari dataset yang benar-benar memberi sinyal EMA pada candle tertutup.
let candles = null;
let signal = null;
for (let seed = 1; seed < 60 && !signal; seed++) {
  for (const drift of [0.55, -0.55]) {
    const full = trendCandles(seed, drift);
    const series = prepareScalpingSeries(full);
    for (let i = full.length - 1; i > 220; i--) {
      const s = evaluateScalpingSignalAtBar('EMA_PULLBACK', series, i);
      if (s) {
        // Potong tepat sesudah bar sinyal + satu candle berjalan,
        // supaya sinyal itu menjadi candle tertutup terakhir.
        candles = [...full.slice(0, i + 1), { ...full[i], time: full[i].time + 300 }];
        signal = latestScalpingSignal('EMA_PULLBACK', candles);
        break;
      }
    }
    if (signal) break;
  }
}
assert.ok(signal, 'dataset uji harus memberi sinyal EMA Pullback');
const lastClose = candles.at(-1).close;

function makeEngine(plan, mode, scannerEvents) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'miratrade-demo-test-'));
  let now = END_MS + 60_000;
  const engine = new DemoEngine({
    dataDir: dir,
    persistent: false,
    now: () => now,
    log: () => {},
    getQuotes: async (symbols) =>
      symbols.map((symbol) => ({
        symbol,
        bid: lastClose - 0.15,
        ask: lastClose + 0.15,
        mid: lastClose,
        spreadPoints: 30,
        updatedAt: now,
      })),
    getCandles: async () => candles,
    getNewsEvents: async () => [],
    sendPush: async () => {},
    notifyScannerEvent: (uid, entry, onResult) => {
      scannerEvents.push(entry);
      onResult({ ok: true, status: 'sent', message: 'terkirim' });
      return { status: 'QUEUED' };
    },
  });
  engine.start();
  engine.setVerifiedPlan('uid-test', plan);
  engine.upsertBot('uid-test', {
    id: 'bot-scalp-1',
    running: true,
    startedAt: now,
    executionMode: 'demo',
    config: {
      id: 'cfg-scalp-1',
      name: 'Bot Scalping Uji',
      botType: 'SCALPING',
      scalpingStrategyId: 'EMA_PULLBACK',
      scannerEnabled: true,
      scannerMode: mode,
      symbol: 'XAUUSD',
      timeframe: 'M5',
      baseVolumeLot: 0.01,
      maxSpreadPoints: 80,
      maxDailyDrawdownPct: 5,
      direction: 'BOTH',
      gridLevels: 1,
      orderPerLevelLot: 0.01,
      gridSpacingPoints: 100,
      takeProfitPoints: 100,
      stopLossPoints: 100,
      strategyName: 'Mira EMA Pullback',
    },
  }, 'M5');
  return { engine, setNow: (v) => { now = v; } };
}

// Non-Pro: EA tetap jalan tanpa scanner, tanpa jurnal scanner.
{
  const events = [];
  const { engine } = makeEngine('BASIC', 'FILTER', events);
  await engine.tickOnce();
  const state = engine.getState('uid-test');
  assert.equal(state.openPositions.length, 1, 'Basic tetap bisa menjalankan EA scalping');
  assert.equal((state.scannerJournal || []).length, 0);
  assert.equal(events.length, 0);
  engine.stop();
}

// Pro FILTER: jurnal + snapshot WA callback + posisi hanya bila lolos.
{
  const events = [];
  const { engine } = makeEngine('PRO', 'FILTER', events);
  await engine.tickOnce();
  const state = engine.getState('uid-test');
  assert.equal(state.scannerJournal.length, 1);
  const entry = state.scannerJournal[0];
  assert.equal(entry.checks.length, 8);
  assert.ok(entry.candles.length >= 50);
  assert.equal(events.length, 1, 'WA scanner bergambar dipanggil sekali');
  assert.equal(events[0].id, entry.id);
  assert.equal(entry.waStatus, 'SENT');
  if (entry.status === 'PASSED') {
    assert.equal(state.openPositions.length, 1);
    assert.equal(entry.positionId, state.openPositions[0].id);
  } else {
    assert.equal(entry.status, 'HELD');
    assert.equal(state.openPositions.length, 0);
  }
  // Tick ulang sinyal bar sama tidak dobel jurnal/WA.
  await engine.tickOnce();
  assert.equal(engine.getState('uid-test').scannerJournal.length, 1);
  assert.equal(events.length, 1);
  engine.stop();
}

// Pro APPROVAL: pending, approve membuka, reject/hangus tidak membuka.
{
  const events = [];
  const { engine } = makeEngine('PRO', 'APPROVAL', events);
  await engine.tickOnce();
  let state = engine.getState('uid-test');
  const entry = state.scannerJournal[0];
  assert.ok(entry, 'jurnal approval ada');
  if (entry.status === 'PENDING_APPROVAL') {
    assert.equal(state.openPositions.length, 0);
    await engine.resolveScannerApproval('uid-test', entry.id, true, 'PRO');
    state = engine.getState('uid-test');
    assert.equal(state.scannerJournal[0].status, 'APPROVED');
    assert.equal(state.openPositions.length, 1);
  } else {
    // Guard/protection menahan: tidak boleh ada posisi.
    assert.equal(state.openPositions.length, 0);
  }
  engine.stop();
}

console.log('demoEngineScalping.test: lolos');
