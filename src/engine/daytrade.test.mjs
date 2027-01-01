import assert from 'node:assert/strict';
import {
  buildDayTradeChartScale,
  buildFanChartGeometry,
  formatDayTradePrice,
  isDayTradeSessionOpen,
  nextDayTradeSessionOpen,
  buildThreadPaths,
  calcDayTradeLot,
  canDeleteDayTradeEntry,
  countsTowardDayTradeLimits,
  dayTradePremiumAllowedForPlan,
  demoConnectAllowedForPlan,
  isDayTradeRealAccount,
  dayTradeLimitEntriesToday,
  dayTradePlanFingerprint,
  defaultDayTradeExecuteKind,
  resolveDayTradeAccountContext,
  evaluateDayTradeRisk,
  openRiskFromPositions,
  runTimeMachine,
  shouldAutoRunTimeMachine,
  summarizeDayTradeJournal,
  dayTradePriceMovedTooFar,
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

// Risiko sampai 10% boleh dipilih pengguna; di atas 2% WARN risiko tinggi.
v = evaluateDayTradeRisk(basePlan, { ...baseCtx, riskPct: 2 });
assert.equal(v.verdict, 'PASS');
v = evaluateDayTradeRisk(basePlan, {
  ...baseCtx, riskPct: 5, dailyLossLimitUsd: 50, accountRiskLimitPct: 5,
});
assert.equal(v.verdict, 'PASS');
assert.equal(v.checks.find((c) => c.id === 'risk_pct').status, 'WARN');
assert.match(v.checks.find((c) => c.id === 'risk_pct').detail, /PERINGATAN RISIKO TINGGI/);
v = evaluateDayTradeRisk(basePlan, {
  ...baseCtx, riskPct: 10, dailyLossLimitUsd: 100, accountRiskLimitPct: 10,
});
assert.equal(v.verdict, 'PASS');
assert.equal(v.lot.lot, 0.2);
v = evaluateDayTradeRisk(basePlan, {
  ...baseCtx, riskPct: 10.1, dailyLossLimitUsd: 101, accountRiskLimitPct: 10.1,
});
assert.equal(v.verdict, 'BLOCK');
assert.match(v.blockReason, /Risiko per trade maksimum 10%/);

// Kasus screenshot 31 Des 2026: ekuitas Rp371.413 (~$20,09), risiko 2%
// max Rp7.396, jarak SL $5 -> lot minimum berisiko $5, butuh ~24,9%.
lot = calcDayTradeLot({ equityUsd: 371413 / 18485, riskPct: 2, entry: 3603.2, stopLoss: 3598.2 });
assert.equal(lot.lot, 0);
assert.equal(lot.belowMinimum, true);
assert.equal(lot.minLotRiskUsd, 5);
assert.ok(lot.requiredRiskPct > 24 && lot.requiredRiskPct < 25.5);
// Bahkan 10% belum cukup untuk jarak SL itu; alasan jujur di risk gate.
v = evaluateDayTradeRisk(
  { ...basePlan, entry: 3603.2, stopLoss: 3598.2, takeProfit: 3610.7 },
  { ...baseCtx, equityUsd: 371413 / 18485, riskPct: 10, dailyLossLimitUsd: 3, accountRiskLimitPct: 10 }
);
assert.equal(v.verdict, 'BLOCK');
assert.match(v.checks.find((c) => c.id === 'lot_minimum').detail, /Bahkan batas maksimum 10% belum cukup/);
// Bila max loss cukup untuk lot minimum, lot tidak 0,00.
lot = calcDayTradeLot({ equityUsd: 371413 / 18485, riskPct: 10, entry: 3603.2, stopLoss: 3602.9 });
assert.equal(lot.belowMinimum, false);
assert.equal(lot.lot, 0.06);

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
// BTCUSDT (simbol USDT broker) kini terpetakan ke BTCUSD: risiko
// 0,1 lot x $1.000 = $100 ikut terhitung, total $105.
assert.equal(open.openRiskUsd, 105);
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

// --- Geometri fan chart (bug kotak hitam 30 Des 2026) -----------------------
// Kasus video pengguna: BUY 3.557 SL 3.552 TP 3.564,50, belum kena 93,6%
// karena sisa sesi sampai flat-by hanya 1 langkah M5 -> fan 1 kolom.
// Geometri lama menggambar polygon 2 titik di x=0 (luas nol) = hitam kosong.
const fanPlan = { entry: 3557, stopLoss: 3552, takeProfit: 3564.5 };
const geo1 = buildFanChartGeometry([[3554.1, 3556.2, 3557.3, 3558.4, 3560.9]], fanPlan);
assert.ok(geo1, 'fan 1 langkah harus tetap menghasilkan geometri');
assert.equal(geo1.columns, 2); // jangkar entry + 1 langkah
const allPts = [...geo1.bandOuterPoints, ...geo1.bandInnerPoints, ...geo1.medianPoints];
for (const p of allPts) {
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y), 'koordinat tidak boleh NaN');
  assert.ok(p.x >= 0 && p.x <= geo1.width && p.y >= 0 && p.y <= geo1.height, 'di dalam viewBox');
}
// Pita benar-benar terbentang selebar plot, bukan titik di tepi kiri
assert.ok(Math.max(...geo1.bandOuterPoints.map((p) => p.x)) >= geo1.plot.right - 1);
assert.ok(Math.min(...geo1.bandOuterPoints.map((p) => p.x)) <= geo1.plot.left + 1);
// Luas pita luar > 0 (terlihat), median 2 titik berbeda x
const shoelace = (pts) =>
  Math.abs(pts.reduce((s, p, i) => {
    const q = pts[(i + 1) % pts.length];
    return s + p.x * q.y - q.x * p.y;
  }, 0)) / 2;
assert.ok(shoelace(geo1.bandOuterPoints) > 500, 'pita luar harus punya luas terlihat');
assert.ok(shoelace(geo1.bandInnerPoints) > 100, 'pita dalam harus punya luas terlihat');
assert.ok(geo1.medianPoints[1].x > geo1.medianPoints[0].x);
// Skala mencakup Entry/SL/TP dan garis level di dalam plot
assert.ok(geo1.min < fanPlan.stopLoss && geo1.max > fanPlan.takeProfit);
for (const lv of geo1.levels) {
  assert.ok(lv.y >= geo1.plot.top && lv.y <= geo1.plot.bottom);
}
assert.ok(geo1.levels.find((l) => l.key === 'takeProfit').y < geo1.levels.find((l) => l.key === 'entry').y);
assert.ok(geo1.levels.find((l) => l.key === 'entry').y < geo1.levels.find((l) => l.key === 'stopLoss').y);

// Fan normal banyak langkah: semua titik dalam viewBox, pita terlihat
const fanMany = Array.from({ length: 40 }, (_, i) => {
  const drift = i * 0.08;
  const spread = 0.4 + i * 0.22;
  return [3557 + drift - spread, 3557 + drift - spread / 2, 3557 + drift, 3557 + drift + spread / 2, 3557 + drift + spread];
});
const geoMany = buildFanChartGeometry(fanMany, fanPlan);
assert.ok(geoMany && geoMany.columns === 41);
for (const p of [...geoMany.bandOuterPoints, ...geoMany.medianPoints]) {
  assert.ok(Number.isFinite(p.x) && Number.isFinite(p.y));
  assert.ok(p.x >= 0 && p.x <= geoMany.width && p.y >= 0 && p.y <= geoMany.height);
}
assert.ok(shoelace(geoMany.bandOuterPoints) > 1000);

// SELL: TP di bawah entry, urutan garis level terbalik tapi tetap di plot
const geoSell = buildFanChartGeometry([[3560, 3561, 3562, 3563, 3565]], {
  entry: 3563.6, stopLoss: 3566.04, takeProfit: 3559.94,
});
assert.ok(geoSell);
assert.ok(geoSell.levels.find((l) => l.key === 'stopLoss').y < geoSell.levels.find((l) => l.key === 'entry').y);
assert.ok(geoSell.levels.find((l) => l.key === 'entry').y < geoSell.levels.find((l) => l.key === 'takeProfit').y);

// Data fan tidak tersedia/invalid = null (UI tampilkan kosong jujur)
assert.equal(buildFanChartGeometry([], fanPlan), null);
assert.equal(buildFanChartGeometry(null, fanPlan), null);
assert.equal(buildFanChartGeometry([[NaN, 1, 2, 3, 4]], fanPlan), null);
assert.equal(buildFanChartGeometry([[1, 2, 3]], fanPlan), null);

console.log('daytrade.test.mjs: semua tes lolos');

// --- Flat-by lewat = akhir sesi (kasus video pengguna 30 Des 2026) ----------
// Sesi New York dijalankan 02.20 WIB (14.20 EST), flat-by 22.30 WIB
// (10.30 EST) sudah lewat di zona sesi: dulu replay menyusut 1 langkah.
function syntheticNyCandles() {
  const out = [];
  let price = 3500;
  let day = Date.UTC(2026, 10, 2); // Senin; EST = UTC-5, sesi 08.00-17.00 NY = 13.00-22.00 UTC
  let added = 0;
  while (added < 45) {
    const dow = new Date(day).getUTCDay();
    if (dow !== 0 && dow !== 6) {
      for (let i = 0; i < 108; i++) {
        const drift = Math.sin(i / 9) * 0.8 + 0.05;
        const open = price;
        const close = price + drift;
        out.push({
          time: Math.floor((day + (13 * 60 + i * 5) * 60_000) / 1000),
          open,
          high: Math.max(open, close) + 0.6,
          low: Math.min(open, close) - 0.6,
          close,
          volume: 100,
        });
        price = close;
      }
      added += 1;
    }
    day += 86400_000;
  }
  return out;
}
const nyCandles = syntheticNyCandles();
const nyNow = Date.UTC(2026, 11, 29, 19, 20); // 02.20 WIB 30 Des = 14.20 EST
const nyPlan = {
  side: 'BUY', setup: 'ema_pullback', session: 'NEW_YORK',
  entry: 3557, stopLoss: 3552, takeProfit: 3564.5,
  flatByMs: Date.UTC(2026, 11, 30, 15, 30), // 22.30 WIB = 10.30 EST, sudah lewat di zona sesi
  reason: 'kasus video',
};
const tmNy = runTimeMachine({ candles: nyCandles, plan: nyPlan, seed: 19, replays: 2000, nowMs: nyNow });
assert.ok(!tmNy.error, tmNy.error);
assert.equal(tmNy.flatByAdjusted, true);
assert.equal(tmNy.steps, 32); // 14.20 -> 17.00 EST = sisa sesi penuh, bukan 1 langkah
assert.equal(tmNy.fan.length, 32);
const geoNy = buildFanChartGeometry(tmNy.fan, nyPlan);
assert.ok(geoNy && Math.max(...geoNy.bandOuterPoints.map((p) => p.x)) >= geoNy.plot.right - 1);
// Seed sama = hasil sama
const tmNy2 = runTimeMachine({ candles: nyCandles, plan: nyPlan, seed: 19, replays: 2000, nowMs: nyNow });
assert.deepEqual(
  { tp: tmNy.tpFirstPct, sl: tmNy.slFirstPct, fan: tmNy.fan },
  { tp: tmNy2.tpFirstPct, sl: tmNy2.slFirstPct, fan: tmNy2.fan }
);
// Flat-by masa depan (16.30 EST): perilaku lama, tidak disesuaikan
const tmNyFuture = runTimeMachine({
  candles: nyCandles,
  plan: { ...nyPlan, flatByMs: Date.UTC(2026, 11, 29, 21, 30) },
  seed: 19, replays: 500, nowMs: nyNow,
});
assert.ok(!tmNyFuture.error, tmNyFuture.error);
assert.equal(tmNyFuture.flatByAdjusted, false);
assert.equal(tmNyFuture.steps, 26); // 14.20 -> 16.30 EST
// Sesi sudah tutup (18.00 EST): replay sesi penuh berikutnya, bukan kosong
const tmNyClosed = runTimeMachine({
  candles: nyCandles, plan: nyPlan, seed: 19, replays: 500,
  nowMs: Date.UTC(2026, 11, 29, 23, 0),
});
assert.ok(!tmNyClosed.error, tmNyClosed.error);
assert.ok(tmNyClosed.steps > 50);
// Fingerprint cache membedakan batas replay efektif
assert.notEqual(
  dayTradePlanFingerprint(nyPlan, 19, nyNow),
  dayTradePlanFingerprint(nyPlan, 19)
);
assert.ok(dayTradePlanFingerprint(nyPlan, 19, nyNow).includes('-adj'));

// --- Visual benang: sampel jalur replay sungguhan ---------------------------
assert.ok(tmNy.threads.length > 0 && tmNy.threads.length <= 250);
for (const t of tmNy.threads) {
  assert.equal(t.prices[0], nyPlan.entry);
  assert.ok(t.prices.length <= tmNy.steps + 1);
  if (t.outcome === 'tp') assert.equal(t.prices[t.prices.length - 1], nyPlan.takeProfit);
  if (t.outcome === 'sl') assert.equal(t.prices[t.prices.length - 1], nyPlan.stopLoss);
  if (t.outcome === 'neither') assert.equal(t.prices.length, tmNy.steps + 1);
}
// Deterministik + odds dari replay penuh tidak berubah oleh sampel
assert.deepEqual(tmNy.threads, tmNy2.threads);
assert.ok(Math.abs(tmNy.tpFirstPct + tmNy.slFirstPct + tmNy.neitherPct - 100) < 0.2);
// Path gabungan per warna terbentang, bukan kosong
const threadPaths = buildThreadPaths(tmNy.threads, geoNy);
assert.ok(threadPaths.tp.length + threadPaths.sl.length + threadPaths.neither.length > 1000);
assert.ok(threadPaths.tp === '' || threadPaths.tp.startsWith('M'));
assert.ok(threadPaths.sl === '' || threadPaths.sl.startsWith('M'));
// Payload terbatas
assert.ok(JSON.stringify(tmNy.threads).length < 300_000);


// Gerbang paket DayTrade: Basic terkunci, Advanced/Pro terbuka.
assert.equal(dayTradePremiumAllowedForPlan('BASIC'), false);
assert.equal(dayTradePremiumAllowedForPlan('ADVANCED'), true);
assert.equal(dayTradePremiumAllowedForPlan('PRO'), true);
assert.equal(dayTradePremiumAllowedForPlan('advanced'), true);
assert.equal(dayTradePremiumAllowedForPlan(null), false);
assert.equal(demoConnectAllowedForPlan('BASIC', false), false);
assert.equal(demoConnectAllowedForPlan('BASIC', true), true);
assert.equal(demoConnectAllowedForPlan('ADVANCED', false), true);
assert.equal(demoConnectAllowedForPlan('PRO', false), true);
// Pagar real: hanya Standard real terverifikasi, bukan demo/Cent/unknown.
assert.equal(isDayTradeRealAccount({ accountType: 'REAL', isDemo: false }), true);
assert.equal(isDayTradeRealAccount({ accountType: 'REAL', isDemo: false, isCent: true }), false);
assert.equal(isDayTradeRealAccount({ accountType: 'TRIAL', isDemo: true }), false);
assert.equal(isDayTradeRealAccount({ accountType: 'REAL', isDemo: null }), false);


// Konteks akun aktif mengikuti panel atas.
let ctx = resolveDayTradeAccountContext({ mode: 'demo', brokerConnected: true, brokerKind: 'real', brokerEquityUsd: 500, demoEquityUsd: 13944 });
assert.equal(ctx.kind, 'demo'); assert.equal(ctx.equityUsd, 13944); assert.equal(ctx.source, 'internal-demo');
ctx = resolveDayTradeAccountContext({ mode: 'real', brokerConnected: true, brokerKind: 'demo', brokerEquityUsd: 144.72, demoEquityUsd: 13944 });
assert.equal(ctx.kind, 'demo'); assert.equal(ctx.equityUsd, 144.72); assert.equal(ctx.trialMismatch, true);
ctx = resolveDayTradeAccountContext({ mode: 'real', brokerConnected: true, brokerKind: 'real', brokerEquityUsd: 250, demoEquityUsd: 13944 });
assert.equal(ctx.kind, 'real'); assert.equal(ctx.equityUsd, 250); assert.equal(ctx.trialMismatch, false);
ctx = resolveDayTradeAccountContext({ mode: 'real', brokerConnected: false, brokerKind: null, brokerEquityUsd: 0, demoEquityUsd: 13944 });
assert.equal(ctx.kind, null); assert.equal(ctx.source, 'none');
assert.equal(defaultDayTradeExecuteKind({ accountKind: 'real' }, 'demo'), 'real');
assert.equal(defaultDayTradeExecuteKind({}, 'real'), 'real');
assert.equal(defaultDayTradeExecuteKind({}, null), 'demo');

// --- Pair populer: lot dari max loss per spesifikasi -----------------------
// EURUSD 1 lot=100.000: SL 0,0050 = $500/lot, max $5 -> lot 0,01 risiko $5.
lot = calcDayTradeLot({ equityUsd: 1000, riskPct: 0.5, entry: 1.085, stopLoss: 1.08, symbol: 'EURUSD' });
assert.equal(lot.lot, 0.01); assert.equal(lot.actualRiskUsd, 5);
// GBPUSD/AUDUSD sama: SL 0,0050 -> $500/lot.
assert.equal(calcDayTradeLot({ equityUsd: 1000, riskPct: 0.5, entry: 1.27, stopLoss: 1.265, symbol: 'GBPUSD' }).lot, 0.01);
assert.equal(calcDayTradeLot({ equityUsd: 1000, riskPct: 0.5, entry: 0.65, stopLoss: 0.645, symbol: 'AUDUSD' }).lot, 0.01);
// BTCUSD 1 lot=1 BTC: SL $500 -> $500/lot, max $5 -> 0,01.
lot = calcDayTradeLot({ equityUsd: 1000, riskPct: 0.5, entry: 97000, stopLoss: 96500, symbol: 'BTCUSD' });
assert.equal(lot.lot, 0.01); assert.equal(lot.actualRiskUsd, 5);
// USDJPY: nilai gerak 1,0 = 100000/150 = $666,67/lot; SL 0,50 = $333,33/lot;
// max $5 -> raw 0,015 -> lot 0,01, risiko aktual $3,33 (di bawah batas).
lot = calcDayTradeLot({ equityUsd: 1000, riskPct: 0.5, entry: 150, stopLoss: 149.5, symbol: 'USDJPY' });
assert.equal(lot.lot, 0.01); assert.equal(lot.actualRiskUsd, 3.33);
// Ambang harga bergerak per pair (bukan $1 emas untuk EURUSD).
assert.equal(dayTradePriceMovedTooFar({ entry: 1.085, stopLoss: 1.08, symbol: 'EURUSD' }, 1.088), true);
assert.equal(dayTradePriceMovedTooFar({ entry: 1.085, stopLoss: 1.08, symbol: 'EURUSD' }, 1.0855), false);
// Duplikat per pair: BUY EURUSD tersimpan tidak memblokir BUY XAUUSD
// (planSidesToday difilter per pair di server/UI), sebaliknya se-pair memblokir.
const eurBuy = [{ dayKey: limitDay, symbol: 'EURUSD', side: 'BUY', verdict: 'PASS', status: 'rencana' }];
v = evaluateDayTradeRisk(basePlan, { ...baseCtx, plansToday: 1,
  planSidesToday: eurBuy.filter((e) => e.symbol === 'XAUUSD').map((e) => e.side) });
assert.equal(v.verdict, 'PASS');
v = evaluateDayTradeRisk({ ...basePlan, symbol: 'EURUSD', entry: 1.085, stopLoss: 1.08, takeProfit: 1.0925 },
  { ...baseCtx, plansToday: 1, spreadPoints: 10, planSidesToday: ['BUY'] });
assert.equal(v.verdict, 'BLOCK'); assert.match(v.blockReason, /EURUSD/);
// BTCUSD 24 jam: di luar London/NY tidak ditolak sesi.
v = evaluateDayTradeRisk(
  { symbol: 'BTCUSD', side: 'BUY', setup: 'ema_pullback', session: 'ALL_DAY',
    entry: 97000, stopLoss: 96500, takeProfit: 97750, flatByMs: now + 4 * 3600_000, reason: 'tes' },
  { ...baseCtx, sessionOpen: false, spreadPoints: null });
assert.equal(v.verdict, 'PASS', JSON.stringify(v.checks));
// Time Machine BTCUSD fixture 24 jam: replay sampai flat-by (2 jam = 24 langkah).
{
  const candles = [];
  let price = 90000;
  for (let d = 14; d >= 1; d--) {
    const dayStart = Date.UTC(2026, 11, 30 - d) / 1000;
    for (let i = 0; i < 288; i++) {
      const open = price; price = price * (1 + Math.sin(i / 17 + d) * 0.0004);
      candles.push({ time: dayStart + i * 300, open, high: Math.max(open, price) * 1.0003,
        low: Math.min(open, price) * 0.9997, close: price, volume: 10 });
    }
  }
  const tmBtc = runTimeMachine({ candles, seed: 19, replays: 1000, spreadUsd: 15, nowMs: now,
    plan: { symbol: 'BTCUSD', side: 'BUY', setup: 'ema_pullback', session: 'ALL_DAY',
      entry: 97000, stopLoss: 96500, takeProfit: 97750, flatByMs: now + 2 * 3600_000, reason: 'tes' } });
  assert.ok(!('error' in tmBtc), JSON.stringify(tmBtc));
  assert.equal(tmBtc.steps, 24);
  assert.equal(tmBtc.sessionLabel, '24 jam');
  assert.ok(tmBtc.threads.length > 0);
}

console.log('daytrade.test.mjs OK');

// --- Desimal harga per pair -------------------------------------------------
assert.equal(formatDayTradePrice(1.06315, 'EURUSD'), '1,06315');
assert.equal(formatDayTradePrice(1.27123, 'GBPUSD'), '1,27123');
assert.equal(formatDayTradePrice(0.65123, 'AUDUSD'), '0,65123');
assert.equal(formatDayTradePrice(150.123, 'USDJPY'), '150,123');
assert.equal(formatDayTradePrice(3563.8, 'XAUUSD'), '3.563,80');
assert.equal(formatDayTradePrice(97123.45, 'BTCUSD'), '97.123,45');

// --- Skala chart EURUSD tidak diratakan padding absolut ---------------------
{
  const candles = Array.from({ length: 40 }, (_, i) => {
    const c = 1.063 + Math.sin(i / 5) * 0.0015;
    return { high: c + 0.0003, low: c - 0.0003 };
  });
  const scale = buildDayTradeChartScale(candles, [1.2, 0.9], 'EURUSD');
  assert.ok(scale.max - scale.min < 0.01, `skala EURUSD sempit: ${scale.min}-${scale.max}`);
  assert.ok(scale.min < 1.0615 && scale.max > 1.0645, 'candle masuk skala');
  const near = buildDayTradeChartScale(candles, [1.066], 'EURUSD');
  assert.ok(near.max > 1.066, 'anotasi dekat ikut skala');
}

// --- Sesi berikutnya dalam WIB (DST + akhir pekan) --------------------------
{
  // Rabu 30 Des 2026 09.32 WIB = 02.32 UTC: London buka 08.00 GMT = 15.00 WIB.
  const nx = nextDayTradeSessionOpen(Date.UTC(2026, 11, 30, 2, 32));
  assert.equal(nx.session, 'LONDON');
  assert.equal(nx.jakartaLabel, '15.00 WIB');
  // Musim panas: London BST (UTC+1) -> buka 14.00 WIB.
  const summer = nextDayTradeSessionOpen(Date.UTC(2026, 6, 1, 0, 0));
  assert.equal(summer.jakartaLabel, '14.00 WIB');
  // Sabtu: sesi berikutnya Senin London.
  const weekend = nextDayTradeSessionOpen(Date.UTC(2027, 0, 2, 3, 0));
  assert.equal(weekend.session, 'LONDON');
  assert.match(weekend.jakartaLabel, /^Senin 15\.00 WIB$/);
  assert.equal(isDayTradeSessionOpen('LONDON', Date.UTC(2027, 0, 2, 10, 0)), false);
  assert.equal(isDayTradeSessionOpen('ALL_DAY', Date.UTC(2027, 0, 2, 10, 0)), true);
}

// Akun real IDR: ekuitas Rp tidak diperlakukan sebagai dolar.
ctx = resolveDayTradeAccountContext({ mode: 'real', brokerConnected: true, brokerKind: 'real', brokerEquityUsd: 500000, brokerCurrency: 'IDR', usdToAccountRate: 16000, demoEquityUsd: 13944 });
assert.equal(ctx.kind, 'real');
assert.equal(ctx.currency, 'IDR');
assert.equal(ctx.equityAccount, 500000);
assert.equal(ctx.equityUsd, 31.25);
// Tanpa kurs: equityUsd 0 (risk gate menahan), bukan $500.000.
ctx = resolveDayTradeAccountContext({ mode: 'real', brokerConnected: true, brokerKind: 'real', brokerEquityUsd: 500000, brokerCurrency: 'IDR', usdToAccountRate: 0, demoEquityUsd: 13944 });
assert.equal(ctx.equityUsd, 0);
assert.equal(ctx.equityAccount, 500000);
// Detail risk gate tampil Rp untuk akun IDR ber-kurs.
v = evaluateDayTradeRisk(basePlan, { ...baseCtx, equityUsd: 31.25, accountCurrency: 'IDR', usdToAccountRate: 16000 });
assert.ok(v.checks.find((c) => c.id === 'risk_pct').detail.includes('Rp'));

// --- Kewarasan harga per pair (bug 1 Jan 2027: BTCUSD acuan 1,11) -----------
{
  const { isPlausibleDayTradePrice } = await import('./daytrade.ts');
  assert.equal(isPlausibleDayTradePrice('BTCUSD', 1.11), false);
  assert.equal(isPlausibleDayTradePrice('BTCUSD', 49376.42), true);
  assert.equal(isPlausibleDayTradePrice('EURUSD', 1.11), true);
  assert.equal(isPlausibleDayTradePrice('XAUUSD', 1.11), false);
  const bad = evaluateDayTradeRisk(
    { symbol: 'BTCUSD', side: 'BUY', setup: 'ema_pullback', session: 'ALL_DAY', entry: 1.11, stopLoss: -498.89, takeProfit: 751.11, flatByMs: now + 4 * 3600_000 },
    { ...baseCtx, sessionOpen: true, spreadPoints: null }
  );
  assert.equal(bad.verdict, 'BLOCK');
  assert.equal(bad.checks.find((c) => c.id === 'price_sanity').status, 'BLOCK');
  const good = evaluateDayTradeRisk(
    { symbol: 'BTCUSD', side: 'BUY', setup: 'ema_pullback', session: 'ALL_DAY', entry: 49376.42, stopLoss: 48876.42, takeProfit: 50126.42, flatByMs: now + 4 * 3600_000 },
    { ...baseCtx, equityUsd: 100000, sessionOpen: true, spreadPoints: null }
  );
  assert.equal(good.checks.find((c) => c.id === 'price_sanity').status, 'PASS');
}
