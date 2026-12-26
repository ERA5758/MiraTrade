import assert from 'node:assert/strict';
import {
  SCALPING_PRESETS,
  buildChartAnnotation,
  evaluateScalpingGuardrails,
  evaluateScalpingSignalAtBar,
  evaluateScanner,
  formatScannerCaption,
  isScalpingSessionOpen,
  normalizeScannerJournalEntry,
  prepareScalpingSeries,
  scannerAllowedForPlan,
} from './scalping.ts';

// PRNG deterministik supaya tes stabil.
function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

// Candle M5 berakhir Senin 28 Des 2026 15:00 UTC (London 15.00, NY 10.00).
const END_MS = Date.UTC(2026, 11, 28, 15, 0);
function makeCandles(closes, endMs = END_MS, spread = 0.35) {
  return closes.map((close, i) => {
    const open = i === 0 ? close : closes[i - 1];
    return {
      time: Math.floor((endMs - (closes.length - 1 - i) * 5 * 60_000) / 1000),
      open,
      high: Math.max(open, close) + spread,
      low: Math.min(open, close) - spread,
      close,
      volume: 100 + (i % 7) * 10,
    };
  });
}

function trendSeries(seed, drift, vol, n = 320, pullbackEvery = 18) {
  const rand = rng(seed);
  const closes = [];
  let price = 2000;
  for (let i = 0; i < n; i++) {
    const pullback = i % pullbackEvery >= pullbackEvery - 3 ? -drift * 2.2 : 0;
    price += drift + pullback + (rand() - 0.5) * vol;
    closes.push(price);
  }
  return makeCandles(closes);
}

function rangeSeries(seed, amp = 6, period = 28, n = 320) {
  const rand = rng(seed);
  const closes = [];
  for (let i = 0; i < n; i++) {
    closes.push(2000 + Math.sin((i / period) * Math.PI * 2) * amp + (rand() - 0.5) * 0.8);
  }
  return makeCandles(closes, END_MS, 0.25);
}

function squeezeSeries(seed) {
  const rand = rng(seed);
  const closes = [];
  let price = 2000;
  for (let i = 0; i < 260; i++) {
    price += (rand() - 0.5) * 2.4;
    closes.push(price);
  }
  // Squeeze: harga diam, lalu breakout naik bertahap.
  for (let i = 0; i < 45; i++) closes.push(price + (rand() - 0.5) * 0.25);
  for (let i = 0; i < 15; i++) {
    price += 1.6 + rand() * 0.8;
    closes.push(price);
  }
  return makeCandles(closes, END_MS, 0.3);
}

function londonSeries() {
  // Berakhir 28 Des 2026 08:10 UTC = 08.10 London, 15.10 WIB.
  const endMs = Date.UTC(2026, 11, 28, 8, 10);
  const rand = rng(42);
  const closes = [];
  let price = 1.27;
  for (let i = 0; i < 300; i++) {
    const t = endMs - (299 - i) * 5 * 60_000;
    const jakartaHour = new Date(t + 7 * 3_600_000).getUTCHours();
    if (jakartaHour >= 6 && jakartaHour < 14) {
      price = 1.27 + Math.sin(i / 5) * 0.0006;
    } else if (i >= 296) {
      price += 0.0016;
    } else {
      price += (rand() - 0.5) * 0.0012;
    }
    closes.push(price);
  }
  return makeCandles(closes, endMs, 0.0004);
}

function nyOrbSeries() {
  // Berakhir 28 Des 2026 15:10 UTC = 10.10 New York (EST).
  const endMs = Date.UTC(2026, 11, 28, 15, 10);
  const rand = rng(77);
  const closes = [];
  let price = 2000;
  for (let i = 0; i < 320; i++) {
    const t = endMs - (319 - i) * 5 * 60_000;
    const nyMinutes = ((new Date(t).getUTCHours() - 5 + 24) % 24) * 60 + new Date(t).getUTCMinutes();
    if (nyMinutes >= 570 && nyMinutes < 600) {
      price = 2000 + Math.sin(i / 3) * 0.7;
    } else if (i >= 317) {
      price += 2.4;
    } else {
      price += (rand() - 0.5) * 2.2;
    }
    closes.push(price);
  }
  return makeCandles(closes, endMs, 0.35);
}

function choppySeries(seed) {
  const rand = rng(seed);
  const closes = [];
  let price = 2000;
  for (let i = 0; i < 320; i++) {
    price += (2000 - price) * 0.07 + (rand() - 0.5) * 5.2;
    closes.push(price);
  }
  return makeCandles(closes, END_MS, 0.3);
}

const datasets = [
  choppySeries(21),
  choppySeries(22),
  choppySeries(23),
  trendSeries(1, 0.55, 1.6),
  trendSeries(2, -0.55, 1.6),
  trendSeries(3, 0.35, 2.4, 320, 12),
  trendSeries(4, -0.35, 2.4, 320, 12),
  rangeSeries(5),
  rangeSeries(6, 9, 22),
  rangeSeries(7, 4, 36),
  squeezeSeries(8),
  squeezeSeries(9),
  londonSeries(),
  nyOrbSeries(),
];

const found = new Map();
for (const preset of SCALPING_PRESETS) {
  for (const candles of datasets) {
    const prep = prepareScalpingSeries(candles);
    for (let i = 40; i < candles.length; i++) {
      const signal = evaluateScalpingSignalAtBar(preset.id, prep, i);
      if (signal) {
        if (!found.has(preset.id)) found.set(preset.id, new Set());
        found.get(preset.id).add(signal.side);
        assert.ok(signal.stopLossDistance > 0, `${preset.id} SL > 0`);
        assert.ok(signal.takeProfitDistance > 0, `${preset.id} TP > 0`);
        assert.ok(signal.reason.length > 10, `${preset.id} alasan ada`);
      }
    }
  }
}
for (const preset of SCALPING_PRESETS) {
  assert.ok(found.has(preset.id), `${preset.id} harus menghasilkan sinyal pada data uji`);
}
console.log(
  'sinyal per EA:',
  SCALPING_PRESETS.map((p) => `${p.id}=${[...(found.get(p.id) || [])].join('/')}`).join(' ')
);

// Sesi + DST: London musim panas buka 07.00 UTC, musim dingin 08.00 UTC.
assert.equal(isScalpingSessionOpen('LONDON', Date.UTC(2026, 6, 1, 7, 30)), true);
assert.equal(isScalpingSessionOpen('LONDON', Date.UTC(2026, 11, 28, 7, 30)), false);
assert.equal(isScalpingSessionOpen('NY_OPEN', Date.UTC(2026, 6, 1, 13, 45)), true); // 09.45 EDT
assert.equal(isScalpingSessionOpen('NY_OPEN', Date.UTC(2026, 11, 28, 14, 45)), true); // 09.45 EST

// Guardrail: satu posisi, batas harian, cooldown, spread, sesi.
const guardBase = {
  strategyId: 'EMA_PULLBACK', nowMs: END_MS, openPositionsForBot: 0,
  tradesTodayForBot: 0, dailyPnlUsd: 0, balanceUsd: 10000,
  maxDailyDrawdownPct: 5, spreadPoints: 20, maxSpreadPoints: 60,
};
assert.equal(evaluateScalpingGuardrails(guardBase).allowed, true);
assert.equal(evaluateScalpingGuardrails({ ...guardBase, openPositionsForBot: 1 }).allowed, false);
assert.equal(evaluateScalpingGuardrails({ ...guardBase, tradesTodayForBot: 6 }).allowed, false);
assert.equal(evaluateScalpingGuardrails({ ...guardBase, dailyPnlUsd: -500 }).allowed, false);
assert.equal(evaluateScalpingGuardrails({ ...guardBase, lastLossAtMs: END_MS - 60_000 }).allowed, false);
assert.equal(evaluateScalpingGuardrails({ ...guardBase, spreadPoints: 90 }).allowed, false);

// Scanner: Pro saja, skor kualitas, berita besar menahan.
assert.equal(scannerAllowedForPlan('PRO'), true);
assert.equal(scannerAllowedForPlan('ADVANCED'), false);
assert.equal(scannerAllowedForPlan('BASIC'), false);
const scanCandles = trendSeries(11, 0.6, 1.4);
const scanOk = evaluateScanner({
  strategyId: 'EMA_PULLBACK', symbol: 'XAUUSD', side: 'BUY',
  candles: scanCandles, higherCandles: scanCandles,
  spreadPoints: 20, maxSpreadPoints: 60, newsEvents: [], nowMs: END_MS,
  otherPositions: [], dailyPnlUsd: 0, balanceUsd: 10000, maxDailyDrawdownPct: 5,
});
assert.equal(scanOk.checks.length, 8);
assert.ok(scanOk.score >= 0 && scanOk.score <= 100);
const scanNews = evaluateScanner({
  strategyId: 'EMA_PULLBACK', symbol: 'XAUUSD', side: 'BUY',
  candles: scanCandles, spreadPoints: 20, maxSpreadPoints: 60,
  newsEvents: [{ id: 'n1', title: 'CPI Amerika', currency: 'USD', impact: 'HIGH', timestamp: END_MS + 10 * 60_000, source: 'faireconomy_live' }],
  nowMs: END_MS, otherPositions: [{ symbol: 'XAGUSD', side: 'BUY' }],
  dailyPnlUsd: 0, balanceUsd: 10000, maxDailyDrawdownPct: 5,
});
assert.equal(scanNews.passed, false, 'berita besar menahan sinyal');
assert.ok(scanNews.checks.find((c) => c.key === 'CORRELATION').status === 'WARN');

// Anotasi B: trendline/S/R/indikator ada; pola boleh null (jujur).
const annotation = buildChartAnnotation('EMA_PULLBACK', scanCandles.slice(-80));
assert.ok(annotation.indicatorSeries.length >= 3);
assert.ok(annotation.support === null || annotation.resistance === null || annotation.support < annotation.resistance);

// Caption WA scanner: detail lengkap, tanpa nomor akun/saldo.
const entry = normalizeScannerJournalEntry({
  id: 'scan-test-1', botId: 'bot-1', botName: 'XAUUSD Mira EMA Pullback',
  strategyId: 'EMA_PULLBACK', strategyName: 'Mira EMA Pullback',
  symbol: 'XAUUSD', timeframe: 'M5', side: 'BUY', mode: 'FILTER',
  status: 'PASSED', score: scanOk.score, checks: scanOk.checks, reasons: scanOk.reasons,
  entryPrice: 2650.5, stopLoss: 2645.5, takeProfit: 2656.5, lot: 0.01, riskUsd: 5,
  executionMode: 'demo', signalBarTime: Math.floor(END_MS / 1000), createdAt: END_MS,
  candles: scanCandles.slice(-80), annotation,
});
assert.ok(entry);
const caption = formatScannerCaption(entry);
for (const needle of ['Mira AI Scanner Pro', 'Skor kualitas sinyal', 'Alasan pemeriksaan', 'Entry', 'SL', 'TP', 'Demo', 'WIB', 'bukan janji profit']) {
  assert.ok(caption.includes(needle), `caption memuat ${needle}`);
}
assert.ok(!/saldo|nomor akun/i.test(caption));

console.log('scalping.test: semua lolos');
