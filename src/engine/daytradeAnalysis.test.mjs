import assert from 'node:assert/strict';
import {
  aggregateClosedCandles,
  analyzeLiveDayTrade,
  buildConfluence,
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
const fibEur = fibonacciLevels(1.06, 1.066, 5);
assert.ok(fibEur.levels.every((l) => l.price > 1.06 && l.price < 1.066), 'fib EURUSD tidak dibulatkan ke 1,06');
assert.notEqual(fibEur.levels[1].price, fibEur.levels[2].price);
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


// --- Agregasi M5 -> M15/H1: OHLC + batas bucket + bucket berjalan dibuang ----
const aggBase = Math.floor(END_SEC / 3600) * 3600 - 3600; // awal jam lalu
const aggCandles = Array.from({ length: 15 }, (_, i) => ({
  time: aggBase + i * 300,
  open: 4300 + i,
  high: 4302 + i,
  low: 4299 + i,
  close: 4301 + i,
  volume: 10,
}));
const aggNow = (aggBase + 3600) * 1000; // tepat sesudah 12 candle pertama
const m15 = aggregateClosedCandles(aggCandles, 15, aggNow);
assert.equal(m15.length, 4, 'bucket M15 berjalan (ke-5) dibuang');
assert.equal(m15[0].time, aggBase);
assert.equal(m15[0].open, 4300);
assert.equal(m15[0].close, 4303);
assert.equal(m15[0].high, 4304);
assert.equal(m15[0].low, 4299);
assert.equal(m15[0].volume, 30);
const h1 = aggregateClosedCandles(aggCandles, 60, aggNow);
assert.equal(h1.length, 1, 'satu H1 tertutup, bucket jam berjalan dibuang');
assert.equal(h1[0].open, 4300);
assert.equal(h1[0].close, 4312);

// --- Tiga timeframe terpisah + verdict masing-masing ---------------------------
assert.deepEqual(flagResult.timeframes.map((t) => t.tf), ['H1', 'M15', 'M5']);
for (const t of flagResult.timeframes) {
  assert.ok(t.candles.length > 0, `${t.tf} punya candle sendiri`);
  assert.ok(t.verdict.includes(t.tf), `verdict ${t.tf}: ${t.verdict}`);
  assert.ok(['BUY', 'SELL', 'NETRAL'].includes(t.bias));
}
assert.equal(flagResult.confluence.counterTrend, false);
assert.ok(flagResult.confluence.score >= 50, `keselarasan flag: ${flagResult.confluence.score}`);

// --- Melawan bias H1: rencana ditahan -------------------------------------------
// Tren besar turun panjang (H1 turun), lalu bull flag kecil di ujung.
const counterCloses = [];
for (let i = 0; i < 900; i++) counterCloses.push(4450 - i * 0.16 + Math.sin(i / 11) * 1.5);
const counterBase = counterCloses[counterCloses.length - 1];
for (let i = 1; i <= 8; i++) counterCloses.push(counterBase + i * 3);
for (let i = 0; i < 8; i++) counterCloses.push(counterBase + 23 - i * 0.35 + (i % 2) * 0.5);
const counterResult = analyzeLiveDayTrade({
  candles: candlesFromCloses(counterCloses, 0.5),
  session: 'LONDON',
  nowMs: NOW,
  spreadPoints: 20,
});
assert.equal(counterResult.ok, true, JSON.stringify(counterResult));
assert.equal(counterResult.timeframes[0].bias, 'SELL', counterResult.timeframes[0].verdict);
assert.equal(counterResult.confluence.counterTrend, true, counterResult.confluence.detail);
assert.equal(counterResult.plan, null, 'counter-trend H1 tidak boleh jadi rencana');
assert.match(counterResult.noSetupReason, /melawan bias H1/);

// --- Selaras: tren besar naik + bull flag -> rencana + skor tinggi --------------
const alignedCloses = [];
for (let i = 0; i < 900; i++) alignedCloses.push(4200 + i * 0.14 + Math.sin(i / 11) * 1.5);
const alignedBase = alignedCloses[alignedCloses.length - 1];
for (let i = 1; i <= 8; i++) alignedCloses.push(alignedBase + i * 3);
for (let i = 0; i < 8; i++) alignedCloses.push(alignedBase + 23 - i * 0.35 + (i % 2) * 0.5);
const alignedResult = analyzeLiveDayTrade({
  candles: candlesFromCloses(alignedCloses, 0.5),
  session: 'LONDON',
  nowMs: NOW,
  spreadPoints: 20,
});
assert.equal(alignedResult.ok, true, JSON.stringify(alignedResult));
assert.equal(alignedResult.timeframes[0].bias, 'BUY', alignedResult.timeframes[0].verdict);
assert.ok(alignedResult.plan, `selaras harus jadi rencana: ${alignedResult.noSetupReason}`);
assert.equal(alignedResult.confluence.aligned, true, alignedResult.confluence.detail);
assert.ok(alignedResult.confluence.score >= 65);

// buildConfluence tanpa arah tidak mengarang skor.
assert.equal(buildConfluence(alignedResult.timeframes, null).score, 0);

// --- Pair populer: analisis EURUSD + BTCUSD 24 jam --------------------------
{
  const closes = [];
  for (let i = 0; i < 900; i++) closes.push(1.05 + i * 0.00003 + Math.sin(i / 11) * 0.0004);
  const r = analyzeLiveDayTrade({ candles: candlesFromCloses(closes, 0.0002),
    session: 'LONDON', symbol: 'EURUSD', nowMs: NOW, spreadPoints: 10 });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.symbol, 'EURUSD');
  if (r.plan) {
    assert.equal(r.plan.symbol, 'EURUSD');
    assert.ok(r.plan.entry < 2, 'entry EURUSD bukan skala emas');
  }
  const btcCloses = closes.map((c) => c * 90000);
  const rb = analyzeLiveDayTrade({ candles: candlesFromCloses(btcCloses, 20),
    session: 'ALL_DAY', symbol: 'BTCUSD', nowMs: Date.UTC(2026, 11, 30, 3, 0), spreadPoints: null });
  // Data fixture berakhir 09.55 UTC, analisis 03.00 -> candle masa depan
  // tersaring; yang penting tidak ada penolakan "sesi tutup" untuk BTCUSD.
  if (rb.ok) assert.equal(rb.sessionOpen, true);
  else assert.doesNotMatch(rb.error, /sesi/i);
}

// --- EURUSD sesi tutup: desimal 5 + sesi berikutnya disebut -----------------
{
  const closedNow = Date.UTC(2026, 11, 30, 2, 32); // 09.32 WIB, NY+London tutup
  const endSec = Math.floor(closedNow / 1000) - 300;
  const closes = [];
  for (let i = 0; i < 900; i++) closes.push(1.06 + i * 0.000003 + Math.sin(i / 11) * 0.0004);
  const candles = closes.map((close, i) => ({
    time: endSec - (closes.length - 1 - i) * 300,
    open: i === 0 ? close : closes[i - 1],
    high: Math.max(close, i === 0 ? close : closes[i - 1]) + 0.0002,
    low: Math.min(close, i === 0 ? close : closes[i - 1]) - 0.0002,
    close,
    volume: 100,
  }));
  const r = analyzeLiveDayTrade({ candles, session: 'NEW_YORK', symbol: 'EURUSD', nowMs: closedNow, spreadPoints: null });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.plan, null);
  assert.match(r.noSetupReason, /London buka 15\.00 WIB/);
  const text = r.findings.map((f) => f.detail).join(' ');
  assert.doesNotMatch(text, /support 1,0[67] |resistance 1,0[67] |zona 0,5-0,618 di 1,0[67]/);
  assert.match(text, /1,0\d{4}/, 'harga EURUSD tampil 5 desimal di checklist');
}

// --- Sinkronisasi kartu: arah+setup mengikuti analisis ----------------------
// BUY sesi berjalan: sync = rencana.
assert.equal(flagResult.sync.side, 'BUY');
assert.equal(flagResult.sync.setup, flagResult.plan.setup);
assert.equal(flagResult.sync.held, false);
assert.deepEqual(flagResult.sync.preview, flagResult.plan);

// Counter-trend ditahan: arah+setup kandidat tetap disinkronkan + pratinjau.
assert.equal(counterResult.sync.side, 'BUY');
assert.ok(counterResult.sync.setup);
assert.equal(counterResult.sync.held, true);
assert.match(counterResult.sync.label, /melawan bias H1/);
assert.ok(counterResult.sync.preview, 'pratinjau kandidat counter-trend tampil');
assert.equal(counterResult.sync.preview.side, 'BUY');

// SELL sesi tutup (kasus EURUSD pengguna): kartu SELL, label ditahan,
// pratinjau ada tetapi risk gate BLOCK sesi — tidak bisa disimpan diam-diam.
{
  const closedNow = Date.UTC(2026, 11, 30, 2, 32); // 09.32 WIB
  const endSec = Math.floor(closedNow / 1000) - 300;
  const closes = [];
  for (let i = 0; i < 200; i++) closes.push(1.07 + Math.sin(i / 9) * 0.0004 - i * 0.000004);
  for (let i = 1; i <= 8; i++) closes.push(1.0692 - i * 0.0006);
  for (let i = 0; i < 8; i++) closes.push(1.0644 + i * 0.00007 + (i % 2) * 0.0001);
  const candles = closes.map((close, i) => ({
    time: endSec - (closes.length - 1 - i) * 300,
    open: i === 0 ? close : closes[i - 1],
    high: Math.max(close, i === 0 ? close : closes[i - 1]) + 0.0001,
    low: Math.min(close, i === 0 ? close : closes[i - 1]) - 0.0001,
    close,
    volume: 100,
  }));
  const r = analyzeLiveDayTrade({ candles, session: 'NEW_YORK', symbol: 'EURUSD', nowMs: closedNow, spreadPoints: null });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.plan, null, 'sesi tutup rencana tidak dibuat');
  assert.equal(r.sync.side, 'SELL', r.sync.label);
  assert.ok(r.sync.setup, 'setup kandidat SELL disinkronkan');
  assert.equal(r.sync.held, true);
  assert.match(r.sync.label, /Arah SELL dari Analisis Live · rencana ditahan: sesi tutup, coba lagi London 15\.00 WIB/);
  assert.ok(r.sync.preview, 'entry/SL/TP pratinjau tampil');
  assert.ok(r.sync.preview.stopLoss > r.sync.preview.entry, 'SL SELL di atas entry');
  assert.ok(r.sync.preview.takeProfit < r.sync.preview.entry, 'TP SELL di bawah entry');
  const blocked = evaluateDayTradeRisk(r.sync.preview, {
    equityUsd: 10000, riskPct: 0.5, plansToday: 0, planSidesToday: [],
    dailyLossUsd: 0, dailyLossLimitUsd: 300, openRiskUsd: 0,
    openPositionsWithoutSl: 0, accountRiskLimitPct: 3, nowMs: closedNow,
    sessionOpen: false, spreadPoints: null, newsInMinutes: null,
  });
  assert.equal(blocked.verdict, 'BLOCK', 'pratinjau sesi tutup tetap terblokir simpan');
  assert.ok(blocked.checks.some((c) => c.status === 'BLOCK' && /tutup/.test(c.detail)));
}

// Tanpa kandidat: condong bias dominan, tanpa entry karangan.
assert.equal(randomResult.sync.lean, true, randomResult.sync.label);
assert.ok(['BUY', 'SELL'].includes(randomResult.sync.side));
assert.equal(randomResult.sync.setup, null);
assert.equal(randomResult.sync.preview, null, 'tanpa setup entry tidak dikarang');
assert.match(randomResult.sync.label, /belum ada setup/);

// Semua netral: arah tidak dipaksa.
{
  const flatCloses = Array.from({ length: 300 }, (_, i) => 4300 + Math.sin(i / 3) * 0.05);
  const r = analyzeLiveDayTrade({
    candles: candlesFromCloses(flatCloses, 0.6),
    session: 'LONDON', nowMs: NOW, spreadPoints: 20,
  });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.sync.side, null, r.sync.label);
  assert.equal(r.sync.preview, null);
  assert.match(r.sync.label, /Netral — belum ada arah/);
}

console.log('daytradeAnalysis.test.mjs: semua lolos');
