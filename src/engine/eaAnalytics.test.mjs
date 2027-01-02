import assert from 'node:assert/strict';
import {
  EA_MIN_SAMPLE,
  aggregateEaPerformance,
  evaluateShadowForward,
  simulateShadowOutcome,
  sortEaPerformance,
  summarizeScannerJournal,
} from './eaAnalytics.ts';

const NOW = Date.UTC(2026, 11, 27, 12, 0);
const DAY = 24 * 60 * 60_000;
let seq = 0;
const trade = (strategyId, pnl, closedAt, rMultiple = pnl / 10) => ({
  id: `t-${seq++}`,
  strategyId,
  symbol: 'XAUUSD',
  timeframe: 'M5',
  side: 'BUY',
  lot: 0.01,
  entryPrice: 2000,
  exitPrice: 2000 + pnl,
  pnl,
  rMultiple,
  openedAt: closedAt - 60_000,
  closedAt,
  reason: pnl >= 0 ? 'TP_HIT' : 'STOP_LOSS',
});

// Agregasi: winrate, profit factor, drawdown, jendela 7/30 hari.
const trades = [
  trade('EMA_PULLBACK', 20, NOW - 40 * DAY),
  trade('EMA_PULLBACK', -10, NOW - 20 * DAY),
  trade('EMA_PULLBACK', -10, NOW - 6 * DAY),
  trade('EMA_PULLBACK', 30, NOW - 1 * DAY),
  trade('CCI_EXTREME', 100, NOW - 1 * DAY),
];
const rows = aggregateEaPerformance(trades, NOW);
assert.equal(rows.length, 14, '13 EA katalog + 1 shadow tampil; prototipe nonaktif lain tidak tampil');
const shadowRow = rows.find((r) => r.strategyId === 'GOLD_BREAKOUT_SR');
assert.ok(shadowRow, 'shadow tampil walau belum ada order');
assert.equal(shadowRow.shadow, true, 'berlabel shadow');
assert.equal(shadowRow.closedOrders, 0);
assert.equal(shadowRow.avgR, null);
assert.ok(!rows.some((r) => r.strategyId === 'NIGHT_SCALPER'), 'Night Scalper tidak tampil');
assert.ok(!rows.some((r) => r.strategyId === 'GOLD_SINGLE_SCALPER'), 'Gold Single tidak tampil');
assert.equal(rows.filter((r) => !r.shadow).length, 13, 'katalog tetap 13');
const ema = rows.find((r) => r.strategyId === 'EMA_PULLBACK');
assert.equal(ema.closedOrders, 4);
assert.equal(ema.wins, 2);
assert.equal(ema.winratePct, 50);
assert.equal(ema.profitFactor, 2.5);
assert.equal(ema.netPnlUsd, 30);
assert.equal(ema.maxDrawdownUsd, 20, 'DD dari puncak 20 ke 0');
assert.equal(ema.orders7d, 2);
assert.equal(ema.pnl7dUsd, 20);
assert.equal(ema.orders30d, 3);
assert.equal(ema.pnl30dUsd, 10);
assert.equal(ema.enoughData, false, 'sampel kecil ditandai belum cukup');
const empty = rows.find((r) => r.strategyId === 'DONCHIAN_BREAKOUT');
assert.equal(empty.closedOrders, 0);
assert.equal(empty.winratePct, null);
assert.equal(empty.profitFactor, null);

// Sampel cukup (>=20) dan urutan: data belum cukup tidak jadi unggulan.
const many = Array.from({ length: EA_MIN_SAMPLE }, (_, i) =>
  trade('MACD_ZERO', i % 2 ? -5 : 8, NOW - (EA_MIN_SAMPLE - i) * 60_000)
);
const rows2 = aggregateEaPerformance([...trades, ...many], NOW);
const macd = rows2.find((r) => r.strategyId === 'MACD_ZERO');
assert.equal(macd.enoughData, true);
const sorted = sortEaPerformance(rows2, 'netR');
assert.equal(sorted[0].strategyId, 'MACD_ZERO', 'EA data cukup di atas sampel kecil walau netR kecil');
assert.equal(sorted[sorted.length - 1].strategyId, 'GOLD_BREAKOUT_SR', 'shadow selalu paling bawah, bukan unggulan');
assert.ok(sorted.findIndex((r) => r.strategyId === 'CCI_EXTREME') > 0);

// Analitik scanner: lolos vs ditahan, outcome terhubung, shadow, per EA, alasan.
const entry = (over) => ({
  id: `scan-${seq++}`,
  botId: 'bot-1',
  botName: 'Bot',
  strategyId: 'EMA_PULLBACK',
  strategyName: 'Mira EMA Pullback',
  symbol: 'XAUUSD',
  timeframe: 'M5',
  side: 'BUY',
  mode: 'FILTER',
  status: 'PASSED',
  score: 80,
  checks: [],
  reasons: [],
  entryPrice: 2000,
  stopLoss: 1990,
  takeProfit: 2012,
  lot: 0.01,
  riskUsd: 10,
  executionMode: 'demo',
  signalBarTime: Math.floor(NOW / 1000) - 3600,
  createdAt: NOW - DAY,
  candles: [],
  annotation: { trendline: null, support: null, resistance: null, pattern: null, indicatorSeries: [], sessionRange: null },
  ...over,
});
const journal = [
  entry({ status: 'PASSED', score: 90, outcomePnl: 12 }),
  entry({ status: 'PASSED', score: 70, outcomePnl: -10 }),
  entry({ status: 'APPROVED', mode: 'APPROVAL', score: 80 }),
  entry({
    status: 'HELD', score: 40, shadowOutcomePnl: -10, shadowOutcomeR: -1,
    checks: [{ key: 'NEWS', label: 'Berita berdampak tinggi', status: 'FAIL', detail: 'x', points: 0, maxPoints: 15 }],
  }),
  entry({
    status: 'HELD', score: 50,
    checks: [{ key: 'NEWS', label: 'Berita berdampak tinggi', status: 'WARN', detail: 'x', points: 5, maxPoints: 15 }],
  }),
  entry({ status: 'HELD', mode: 'INFO', score: 45, positionId: 'pos-1', outcomePnl: 6 }),
  entry({ status: 'PENDING_APPROVAL', mode: 'APPROVAL', score: 75 }),
  entry({ status: 'ERROR', score: 0 }),
  entry({ status: 'PASSED', score: 99, createdAt: NOW - 40 * DAY, outcomePnl: 50 }),
];
const a = summarizeScannerJournal(journal, 30, NOW);
assert.equal(a.totalSignals, 8, 'di luar periode tidak dihitung');
assert.equal(a.passed, 3);
assert.equal(a.held, 3);
assert.equal(a.pendingApproval, 1);
assert.equal(a.infoMode, 1);
assert.equal(a.errors, 1);
assert.equal(a.avgScorePassed, 80);
assert.equal(a.openedOutcome.signals, 4, 'lolos + info yang dibuka');
assert.equal(a.openedOutcome.resolved, 3);
assert.equal(a.openedOutcome.netPnlUsd, 8);
assert.equal(a.heldShadowOutcome.signals, 2, 'info yang dibuka bukan shadow');
assert.equal(a.heldShadowOutcome.resolved, 1);
assert.equal(a.heldShadowOutcome.netR, -1);
assert.equal(a.heldShadowUnresolved, 1, 'shadow belum terhitung dilaporkan apa adanya');
assert.equal(a.topHoldReasons[0].label, 'Berita berdampak tinggi');
assert.equal(a.topHoldReasons[0].count, 2);
assert.equal(a.perEa[0].signals, 8);
assert.equal(a.enoughData, false);

// Shadow outcome: TP, SL konservatif satu candle, time stop, data kurang.
const base = { side: 'BUY', entryPrice: 2000, stopLoss: 1990, takeProfit: 2012, riskUsd: 10, signalBarTime: 1000 };
const bar = (time, high, low, close = 2000) => ({ time, high, low, close });
assert.deepEqual(simulateShadowOutcome(base, [bar(1300, 2013, 1995)]), {
  pnl: 12, rMultiple: 1.2, reason: 'TP_HIT',
});
assert.equal(simulateShadowOutcome(base, [bar(1300, 2013, 1989)]).reason, 'STOP_LOSS');
assert.equal(simulateShadowOutcome(base, [bar(1300, 2005, 1995)]), null, 'masih berjalan = belum ada hasil');
assert.equal(simulateShadowOutcome(base, []), null);
assert.equal(
  simulateShadowOutcome(base, [bar(1000 + 25 * 3600, 2013, 1995)]),
  null,
  'celah data terlalu besar tidak disimulasikan'
);
const flat = Array.from({ length: 96 }, (_, i) => bar(1300 + i * 300, 2005, 1995, 2005));
const ts = simulateShadowOutcome(base, flat);
assert.equal(ts.reason, 'TIME_STOP');
assert.equal(ts.rMultiple, 0.5);

// Kriteria evaluasi shadow: due 30 trade / 60 hari, gerbang PF/avgR/DD.
{
  const start = NOW;
  const early = evaluateShadowForward({
    closedTrades: 29, startedAt: start, nowMs: start + 59 * DAY,
    profitFactor: 2, avgR: 0.2, maxDrawdownR: 3,
  });
  assert.equal(early.due, false, 'belum due sebelum 30 trade/60 hari');
  assert.equal(early.passesCatalogGate, null, 'belum ada vonis sebelum due');
  const byTrades = evaluateShadowForward({
    closedTrades: 30, startedAt: start, nowMs: start + 10 * DAY,
    profitFactor: 1.2, avgR: 0.05, maxDrawdownR: 10,
  });
  assert.equal(byTrades.due, true);
  assert.equal(byTrades.dueReason, 'trades');
  assert.equal(byTrades.passesCatalogGate, true);
  const byDaysFail = evaluateShadowForward({
    closedTrades: 5, startedAt: start, nowMs: start + 60 * DAY,
    profitFactor: 1.1, avgR: 0.05, maxDrawdownR: 10,
  });
  assert.equal(byDaysFail.due, true);
  assert.equal(byDaysFail.dueReason, 'days');
  assert.equal(byDaysFail.passesCatalogGate, false, 'PF di bawah 1,15 gagal');
  const ddFail = evaluateShadowForward({
    closedTrades: 40, startedAt: start, nowMs: start + 10 * DAY,
    profitFactor: 1.5, avgR: 0.1, maxDrawdownR: 25,
  });
  assert.equal(ddFail.passesCatalogGate, false, 'DD 25R tidak < 25R');
}

console.log('eaAnalytics.test ok');
