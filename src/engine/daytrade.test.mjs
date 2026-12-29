import assert from 'node:assert/strict';
import {
  calcDayTradeLot,
  canDeleteDayTradeEntry,
  countsTowardDayTradeLimits,
  dayTradeLimitEntriesToday,
  dayTradePlanFingerprint,
  evaluateDayTradeRisk,
  openRiskFromPositions,
  runTimeMachine,
  shouldAutoRunTimeMachine,
  summarizeDayTradeJournal,
} from './daytrade.ts';

// --- Lot dari max loss (contoh wajib spesifikasi) ---------------------------
let lot = calcDayTradeLot({ equityUsd: 1000, riskPct: 0.5, entry: 4330, stopLoss: 4325 });
assert.equal(lot.maxLossUsd, 5);
assert.equal(lot.lot, 0.01);
assert.equal(lot.actualRiskUsd, 5);

lot = calcDayTradeLot({ equityUsd: 1000, riskPct: 0.5, entry: 4330, stopLoss: 4328 });
assert.equal(lot.lot, 0.02);
assert.equal(lot.actualRiskUsd, 4); // tidak melebihi batas $5

lot = calcDayTradeLot({ equityUsd: 100, riskPct: 0.5, entry: 4330, stopLoss: 4320 });
assert.equal(lot.belowMinimum, true); // max $0,50 < risiko lot 0,01 ($10)

// --- Risk gate ---------------------------------------------------------------
const now = Date.UTC(2026, 11, 30, 10, 0); // Rabu 10.00 UTC, sesi London jalan
const basePlan = {
  side: 'BUY',
  setup: 'session_breakout',
  session: 'LONDON',
  entry: 4330,
  stopLoss: 4325,
  takeProfit: 4337.5,
  flatByMs: now + 4 * 3600_000,
  reason: 'tes',
};
const baseCtx = {
  equityUsd: 1000,
  riskPct: 0.5,
  plansToday: 0,
  planSidesToday: [],
  dailyLossUsd: 0,
  dailyLossLimitUsd: 30,
  openRiskUsd: 0,
  openPositionsWithoutSl: 0,
  accountRiskLimitPct: 3,
  nowMs: now,
  sessionOpen: true,
  spreadPoints: 25,
  newsInMinutes: 180,
};

let v = evaluateDayTradeRisk(basePlan, baseCtx);
assert.equal(v.verdict, 'PASS');
assert.equal(v.rewardRisk, 1.5);
assert.equal(v.lot.lot, 0.01);

v = evaluateDayTradeRisk(basePlan, { ...baseCtx, riskPct: 2 });
assert.equal(v.verdict, 'BLOCK');
assert.match(v.blockReason, /Risiko per trade/);

v = evaluateDayTradeRisk({ ...basePlan, takeProfit: 4334 }, baseCtx); // RR 0,8
assert.equal(v.verdict, 'BLOCK');
assert.match(v.blockReason, /Reward:risk/);

v = evaluateDayTradeRisk(basePlan, { ...baseCtx, plansToday: 3 });
assert.equal(v.verdict, 'BLOCK');
assert.match(v.blockReason, /Maksimum 3 rencana/);

v = evaluateDayTradeRisk(basePlan, { ...baseCtx, plansToday: 1, planSidesToday: ['BUY'] });
assert.equal(v.verdict, 'BLOCK');
assert.match(v.blockReason, /duplikat/i);
assert.match(v.blockReason, /tersimpan/); // yang memblokir rencana tersimpan, bukan jurnal umum

// Rencana dilewati/tidak diambil TIDAK memblokir duplikat dan TIDAK memakan
// kuota harian; BLOCK juga tidak. Hanya PASS tersimpan/diambil yang terhitung.
const limitDay = '2026-12-30';
const journalMix = [
  { dayKey: limitDay, side: 'BUY', verdict: 'PASS', status: 'lewati' },
  { dayKey: limitDay, side: 'BUY', verdict: 'BLOCK', status: 'rencana' },
  { dayKey: limitDay, side: 'SELL', verdict: 'PASS', status: 'rencana' },
  { dayKey: '2026-12-29', side: 'BUY', verdict: 'PASS', status: 'selesai' },
];
assert.equal(countsTowardDayTradeLimits(journalMix[0]), false);
assert.equal(countsTowardDayTradeLimits(journalMix[1]), false);
assert.equal(countsTowardDayTradeLimits(journalMix[2]), true);
const limitToday = dayTradeLimitEntriesToday(journalMix, limitDay);
assert.equal(limitToday.length, 1);
assert.equal(limitToday[0].side, 'SELL');
v = evaluateDayTradeRisk(basePlan, {
  ...baseCtx,
  plansToday: limitToday.length,
  planSidesToday: limitToday.map((e) => e.side),
});
assert.equal(v.verdict, 'PASS'); // BUY baru tidak diblokir BUY yang dilewati

// Tiga rencana dilewati tidak menghabiskan batas harian
const threeSkipped = [0, 1, 2].map(() => ({
  dayKey: limitDay,
  side: 'BUY',
  verdict: 'PASS',
  status: 'lewati',
}));
assert.equal(dayTradeLimitEntriesToday(threeSkipped, limitDay).length, 0);
v = evaluateDayTradeRisk(basePlan, {
  ...baseCtx,
  plansToday: dayTradeLimitEntriesToday(threeSkipped, limitDay).length,
  planSidesToday: [],
});
assert.equal(v.verdict, 'PASS');

// PASS tersimpan searah tetap memblokir; selesai juga terhitung
const savedBuy = [{ dayKey: limitDay, side: 'BUY', verdict: 'PASS', status: 'rencana' }];
v = evaluateDayTradeRisk(basePlan, {
  ...baseCtx,
  plansToday: dayTradeLimitEntriesToday(savedBuy, limitDay).length,
  planSidesToday: dayTradeLimitEntriesToday(savedBuy, limitDay).map((e) => e.side),
});
assert.equal(v.verdict, 'BLOCK');
assert.equal(
  dayTradeLimitEntriesToday(
    [{ dayKey: limitDay, side: 'BUY', verdict: 'PASS', status: 'selesai' }],
    limitDay
  ).length,
  1
);

// Fitur hapus tetap seperti live: dilewati + BLOCK boleh, tersimpan/selesai tidak
assert.equal(canDeleteDayTradeEntry({ verdict: 'PASS', status: 'lewati' }), true);
assert.equal(canDeleteDayTradeEntry({ verdict: 'BLOCK', status: 'rencana' }), true);
assert.equal(canDeleteDayTradeEntry({ verdict: 'PASS', status: 'rencana' }), false);
assert.equal(canDeleteDayTradeEntry({ verdict: 'PASS', status: 'selesai' }), false);

v = evaluateDayTradeRisk({ ...basePlan, stopLoss: 4335 }, baseCtx); // SL di sisi salah
assert.equal(v.verdict, 'BLOCK');

v = evaluateDayTradeRisk(basePlan, { ...baseCtx, dailyLossUsd: 30 });
assert.equal(v.verdict, 'BLOCK');
assert.match(v.blockReason, /rugi harian/i);

// Risiko gabungan EA+GRID+DayTrade melewati batas akun 3% ($30)
v = evaluateDayTradeRisk(basePlan, { ...baseCtx, openRiskUsd: 28 });
assert.equal(v.verdict, 'BLOCK');
assert.match(v.blockReason, /Total risiko/);

// Posisi tanpa SL = peringatan, bukan diam-diam dianggap nol
v = evaluateDayTradeRisk(basePlan, { ...baseCtx, openPositionsWithoutSl: 2 });
assert.equal(v.verdict, 'PASS');
assert.ok(v.checks.some((c) => c.id === 'positions_without_sl' && c.status === 'WARN'));

v = evaluateDayTradeRisk(basePlan, { ...baseCtx, spreadPoints: 80 });
assert.equal(v.verdict, 'BLOCK');
v = evaluateDayTradeRisk(basePlan, { ...baseCtx, newsInMinutes: 10 });
assert.equal(v.verdict, 'BLOCK');
v = evaluateDayTradeRisk(basePlan, { ...baseCtx, sessionOpen: false });
assert.equal(v.verdict, 'BLOCK');

// Risiko terbuka dari posisi
const open = openRiskFromPositions([
  { symbol: 'XAUUSD', lot: 0.01, entryPrice: 4330, stopLoss: 4325 },
  { symbol: 'XAUUSDm', lot: 0.02, entryPrice: 4330, stopLoss: 0 },
  { symbol: 'BTCUSDT', lot: 0.1, entryPrice: 90000, stopLoss: 89000 },
]);
assert.equal(open.openRiskUsd, 5);
assert.equal(open.withoutSl, 1);

// --- Ringkasan jurnal ---------------------------------------------------------
const summary = summarizeDayTradeJournal([
  { setup: 'session_breakout', verdict: 'PASS', status: 'selesai', resultR: 1.5 },
  { setup: 'session_breakout', verdict: 'PASS', status: 'selesai', resultR: -1 },
  { setup: 'session_breakout', verdict: 'BLOCK', status: 'rencana', resultR: null },
  { setup: 'ema_pullback', verdict: 'PASS', status: 'rencana', resultR: null },
]);
assert.equal(summary[0].plans, 2);
assert.equal(summary[0].finished, 2);
assert.equal(summary[0].winratePct, 50);
assert.equal(summary[0].avgR, 0.25);
assert.equal(summary[1].avgR, null);

// --- Time Machine -------------------------------------------------------------
// Candle sintetis: 40 hari kerja sesi London 08.00-17.00 UTC (musim dingin,
// London = UTC), harga naik perlahan tiap sesi supaya breakout sering TP.
function syntheticCandles() {
  const candles = [];
  let day = Date.UTC(2026, 9, 19); // Senin 19 Okt 2026
  let added = 0;
  while (added < 40) {
    const d = new Date(day);
    const dow = d.getUTCDay();
    if (dow !== 0 && dow !== 6) {
      let price = 4300 + added * 2;
      for (let i = 0; i < 108; i++) {
        const open = price;
        const drift = i < 6 ? (i % 2 ? 0.4 : -0.3) : 0.55; // range awal lalu naik
        const close = open + drift;
        candles.push({
          time: Math.floor((day + (8 * 60 + i * 5) * 60_000) / 1000),
          open,
          high: Math.max(open, close) + 0.5,
          low: Math.min(open, close) - 0.5,
          close,
          volume: 100,
        });
        price = close;
      }
      added += 1;
    }
    day += 86400_000;
  }
  return candles;
}

const candles = syntheticCandles();
const tmNow = Date.UTC(2026, 11, 30, 10, 0);
const tmPlan = { ...basePlan, flatByMs: Date.UTC(2026, 11, 30, 16, 30) };
const tm1 = runTimeMachine({ candles, plan: tmPlan, seed: 19, replays: 2000, nowMs: tmNow });
assert.ok(!tm1.error, tm1.error);
assert.equal(tm1.replays, 2000);
assert.ok(Math.abs(tm1.tpFirstPct + tm1.slFirstPct + tm1.neitherPct - 100) < 0.2);
assert.ok(tm1.coverage.sessionsUsed >= 35);
assert.ok(tm1.history.fired > 0, 'historis breakout harus muncul di data sintetis naik');
assert.ok(tm1.fan.length === tm1.steps);
assert.ok(tm1.verdict.length > 10);

// Seed sama + data sama = hasil sama persis
const tm2 = runTimeMachine({ candles, plan: tmPlan, seed: 19, replays: 2000, nowMs: tmNow });
assert.deepEqual(
  { tp: tm1.tpFirstPct, sl: tm1.slFirstPct, avgR: tm1.avgR, fan: tm1.fan },
  { tp: tm2.tpFirstPct, sl: tm2.slFirstPct, avgR: tm2.avgR, fan: tm2.fan }
);

// Di luar jam sesi (19.00 UTC, London sudah tutup): replay sesi penuh, bukan kosong
const tmOutside = runTimeMachine({
  candles,
  plan: { ...tmPlan, flatByMs: Date.UTC(2026, 11, 31, 16, 30) },
  seed: 19,
  replays: 500,
  nowMs: Date.UTC(2026, 11, 30, 19, 0),
});
assert.ok(!tmOutside.error, tmOutside.error);
assert.ok(tmOutside.steps > 50);
assert.ok(tmOutside.fan.length === tmOutside.steps);

// Data terlalu sedikit = error jujur, bukan angka karangan
const tmShort = runTimeMachine({ candles: candles.slice(0, 300), plan: tmPlan, nowMs: tmNow });
assert.ok(tmShort.error);

// Sidik rencana berubah bila rencana berubah
assert.notEqual(
  dayTradePlanFingerprint(tmPlan, 19),
  dayTradePlanFingerprint({ ...tmPlan, takeProfit: 4340 }, 19)
);


// Time Machine otomatis: hanya analisis lolos + PASS + saklar menyala
assert.equal(shouldAutoRunTimeMachine({ tmAuto: true, hasPlan: true, verdict: 'PASS' }), true);
assert.equal(shouldAutoRunTimeMachine({ tmAuto: true, hasPlan: true, verdict: 'BLOCK' }), false);
assert.equal(shouldAutoRunTimeMachine({ tmAuto: true, hasPlan: false, verdict: null }), false);
assert.equal(shouldAutoRunTimeMachine({ tmAuto: false, hasPlan: true, verdict: 'PASS' }), false);

console.log('daytrade.test.mjs: semua tes lolos');
