import assert from 'node:assert/strict';
import {
  ACTIVE_SCALPING_PRESETS,
  ENTRY_FILTER_OPTIONS,
  SCALPING_PRESETS,
  isScalpingStrategyDisabled,
  applyScalpingPreset,
  buildChartAnnotation,
  entryFilterLabel,
  evaluateScalpingGuardrails,
  evaluateScalpingSignalAtBar,
  evaluateScanner,
  formatScannerCaption,
  isBreakoutStrategyId,
  isScalpingSessionOpen,
  normalizeEntryFilter,
  maxOpenPositionsForStrategy,
  normalizeScannerJournalEntry,
  prepareScalpingSeries,
  scannerAllowedForPlan,
  scalpingPreset,
  scalpingConfigSummary,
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

// Seri sideways cepat (ADX<20) + candle rejection tepi bawah untuk EA14.
function rangeRejectionSeries() {
  const n = 180; const candles = [];
  for (let i = 0; i < n; i++) {
    const close = 2000 + Math.sin(i / 2) * 6;
    const open = i === 0 ? close : 2000 + Math.sin((i - 1) / 2) * 6;
    candles.push({ time: Math.floor((END_MS - (n - i) * 5 * 60_000) / 1000),
      open, high: Math.max(open, close) + 1, low: Math.min(open, close) - 1, close, volume: 100 });
  }
  const support = Math.min(...candles.slice(-48).map((c) => c.low));
  candles.push({ time: Math.floor(END_MS / 1000), open: support + 1.5,
    high: support + 2.3, low: support - 1, close: support + 2, volume: 100 });
  return candles;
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
  rangeRejectionSeries(),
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
for (const preset of ACTIVE_SCALPING_PRESETS) {
  assert.ok(found.has(preset.id), `${preset.id} harus menghasilkan sinyal pada data uji`);
}
assert.ok(!found.has('ICHIMOKU_KUMO'), 'EA nonaktif tidak boleh bersinyal');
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


// --- Filter entry EA breakout (pilihan pengguna, bawaan 'none') -------------
assert.deepEqual(
  ENTRY_FILTER_OPTIONS.map((o) => o.id),
  ['none', 'rejection', 'fvg', 'momentum']
);
assert.equal(normalizeEntryFilter('fvg'), 'fvg');
assert.equal(normalizeEntryFilter('ngawur'), 'none');
assert.equal(normalizeEntryFilter(undefined), 'none');
assert.equal(entryFilterLabel('rejection'), 'Retest + Rejection');
for (const id of ['BOLLINGER_SQUEEZE', 'DONCHIAN_BREAKOUT', 'LONDON_BREAKOUT', 'NY_OPENING_RANGE']) {
  assert.equal(isBreakoutStrategyId(id), true, `${id} EA breakout`);
}
assert.equal(isBreakoutStrategyId('EMA_PULLBACK'), false);

// Pindah antar EA breakout mempertahankan filter; ke EA lain direset.
const cfgFvg = { entryFilter: 'fvg', baseVolumeLot: 0.01, scannerEnabled: true };
assert.equal(applyScalpingPreset(cfgFvg, 'DONCHIAN_BREAKOUT').entryFilter, 'fvg');
assert.equal(applyScalpingPreset(cfgFvg, 'EMA_PULLBACK').entryFilter, 'none');
assert.ok(
  scalpingConfigSummary({ scalpingStrategyId: 'DONCHIAN_BREAKOUT', entryFilter: 'fvg' }).includes(
    'filter FVG searah'
  )
);
assert.ok(
  !scalpingConfigSummary({ scalpingStrategyId: 'DONCHIAN_BREAKOUT', entryFilter: 'none' }).includes(
    'filter'
  )
);

// 'none' = perilaku lama persis; EA non-breakout mengabaikan filter.
for (const preset of SCALPING_PRESETS) {
  for (const candles of datasets) {
    const prep = prepareScalpingSeries(candles);
    for (let i = 40; i < candles.length; i++) {
      assert.deepEqual(
        evaluateScalpingSignalAtBar(preset.id, prep, i, 'none'),
        evaluateScalpingSignalAtBar(preset.id, prep, i)
      );
      if (!isBreakoutStrategyId(preset.id)) {
        assert.deepEqual(
          evaluateScalpingSignalAtBar(preset.id, prep, i, 'rejection'),
          evaluateScalpingSignalAtBar(preset.id, prep, i)
        );
      }
    }
  }
}

// Skenario Donchian terkendali: tren naik, plateau 25 candle di 2030,
// lalu candle breakout + ekor candle sesuai skenario filter.
function donchianScenario(tail) {
  const bars = [];
  let price = 2000;
  for (let i = 0; i < 275; i++) {
    const open = price;
    price += 0.1;
    bars.push({ open, high: price + 0.05, low: open - 0.05, close: price, volume: 100 });
  }
  for (let i = 0; i < 25; i++) {
    bars.push({ open: 2030, high: 2030.1, low: 2029.9, close: 2030, volume: 100 });
  }
  for (const [open, high, low, close] of tail) {
    bars.push({ open, high, low, close, volume: 100 });
  }
  return bars.map((b, i) => ({
    ...b,
    time: Math.floor((END_MS - (bars.length - 1 - i) * 5 * 60_000) / 1000),
  }));
}

// Momentum: breakout body kuat + RSI searah lolos; body lemah ditahan.
{
  const strong = donchianScenario([[2030, 2032.1, 2029.95, 2032]]);
  const prep = prepareScalpingSeries(strong);
  const at = strong.length - 1;
  assert.equal(evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prep, at)?.side, 'BUY');
  const mom = evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prep, at, 'momentum');
  assert.equal(mom?.side, 'BUY', 'momentum body kuat lolos');
  assert.equal(mom?.entryFilter, 'momentum');
  // Filter tertunda tidak entry di candle breakout itu sendiri.
  assert.equal(evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prep, at, 'rejection'), null);
  assert.equal(evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prep, at, 'fvg'), null);

  const weak = donchianScenario([[2030, 2031.5, 2029.9, 2030.3]]);
  const prepWeak = prepareScalpingSeries(weak);
  const atWeak = weak.length - 1;
  assert.equal(evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prepWeak, atWeak)?.side, 'BUY');
  assert.equal(
    evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prepWeak, atWeak, 'momentum'),
    null,
    'momentum body lemah ditahan'
  );
}

// Rejection: breakout, retest level, candle penolakan searah -> entry
// di candle penolakan pertama saja, tidak berulang.
{
  const candles = donchianScenario([
    [2030, 2032.1, 2029.95, 2032], // breakout, level 2030.1
    [2031.8, 2031.9, 2030.0, 2031.6], // retest menyentuh level
    [2030.6, 2031.4, 2030.0, 2031.3], // candle rejection BUY
    [2030.6, 2031.4, 2030.0, 2031.3], // rejection lagi: tidak berulang
  ]);
  const prep = prepareScalpingSeries(candles);
  const b = candles.length - 4;
  assert.equal(evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prep, b, 'rejection'), null);
  assert.equal(evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prep, b + 1, 'rejection'), null);
  const sig = evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prep, b + 2, 'rejection');
  assert.equal(sig?.side, 'BUY', 'rejection sesudah retest entry');
  assert.equal(sig?.entryFilter, 'rejection');
  assert.equal(sig?.barIndex, b + 2);
  assert.equal(
    evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prep, b + 3, 'rejection'),
    null,
    'satu breakout satu sinyal rejection'
  );
  // Tanpa retest (harga lari terus) tidak ada entry rejection.
  const runaway = donchianScenario([
    [2030, 2032.1, 2029.95, 2032],
    [2032, 2033.2, 2031.9, 2033],
    [2033, 2034.2, 2032.9, 2034],
  ]);
  const prepRun = prepareScalpingSeries(runaway);
  for (let i = runaway.length - 3; i < runaway.length; i++) {
    assert.equal(evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prepRun, i, 'rejection'), null);
  }
}

// FVG: breakout meninggalkan FVG searah, harga masuk lagi ke zona ->
// entry di candle retest pertama saja.
{
  const candles = donchianScenario([
    [2030.5, 2032.6, 2030.4, 2032.5], // breakout + FVG zona 2030.1-2030.4
    [2032, 2032.1, 2031.5, 2031.8], // belum retest
    [2030.9, 2031.0, 2030.25, 2030.8], // masuk zona FVG, close di atas dasar zona
    [2030.9, 2031.0, 2030.25, 2030.8], // masuk lagi: tidak berulang
  ]);
  const prep = prepareScalpingSeries(candles);
  const b = candles.length - 4;
  assert.equal(evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prep, b, 'fvg'), null);
  assert.equal(evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prep, b + 1, 'fvg'), null);
  const sig = evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prep, b + 2, 'fvg');
  assert.equal(sig?.side, 'BUY', 'retest FVG searah entry');
  assert.equal(sig?.entryFilter, 'fvg');
  assert.equal(
    evaluateScalpingSignalAtBar('DONCHIAN_BREAKOUT', prep, b + 3, 'fvg'),
    null,
    'satu breakout satu sinyal FVG'
  );
}

// Guardrail sesi: pemicu rejection/FVG yang jatuh sesudah sesi utama
// berakhir tetap boleh (sesi dinilai saat breakout); 'none' tetap ditahan.
{
  const afterNyOpen = Date.UTC(2026, 11, 28, 18, 0); // 13.00 EST, NY_OPEN tutup
  const base = { ...guardBase, strategyId: 'NY_OPENING_RANGE', nowMs: afterNyOpen };
  assert.equal(evaluateScalpingGuardrails(base).allowed, false);
  assert.equal(evaluateScalpingGuardrails({ ...base, entryFilter: 'rejection' }).allowed, true);
  assert.equal(evaluateScalpingGuardrails({ ...base, entryFilter: 'momentum' }).allowed, false);
}

console.log('scalping.test: semua lolos');


// Ichimoku dinonaktifkan 31 Des 2026 (backtest negatif): hilang dari
// katalog aktif, sinyal selalu null, guardrail menolak entry baru.
assert.equal(isScalpingStrategyDisabled('ICHIMOKU_KUMO'), true);
assert.equal(ACTIVE_SCALPING_PRESETS.length, SCALPING_PRESETS.length - 4);
assert.ok(!ACTIVE_SCALPING_PRESETS.some((p) => p.id === 'ICHIMOKU_KUMO'));
{
  const candles = trendSeries(42, 0.8, 1.2);
  const prep = prepareScalpingSeries(candles);
  for (let i = 60; i < candles.length - 1; i++) {
    assert.equal(evaluateScalpingSignalAtBar('ICHIMOKU_KUMO', prep, i), null);
  }
  const guard = evaluateScalpingGuardrails({
    strategyId: 'ICHIMOKU_KUMO', nowMs: Date.UTC(2026, 11, 31, 10, 0),
    openPositionsForBot: 0, tradesTodayForBot: 0, dailyPnlUsd: 0,
    balanceUsd: 1000, maxDailyDrawdownPct: 5,
  });
  assert.equal(guard.allowed, false);
  assert.ok(guard.reasons.some((r) => r.includes('dinonaktifkan')));
}
console.log('ichimoku disabled ok');

// EA ke-14 Range Rejection Sideways: skenario terkendali range 48
// candle (seri sinus cepat ADX<20), rejection tepi, TP tengah range.
// Backtest awal EA ini negatif; tes ini hanya membuktikan logika sinyal.
{
  const preset = scalpingPreset('RANGE_REJECTION_SIDEWAYS');
  assert.equal(preset.name, 'Mira Range Rejection Sideways');
  assert.equal(preset.category, 'Sideways');
  assert.equal(preset.regime, 'REVERSION');
  assert.equal(preset.defaultSymbol, 'XAUUSD');
  assert.equal(preset.defaultTimeframe, 'M5');
  assert.deepEqual(preset.sessions, ['ASIA', 'LONDON', 'NEW_YORK']);
  assert.equal(preset.maxTradesPerDay, 3);
  assert.equal(preset.cooldownAfterLossMs, 30 * 60_000);
  assert.equal(preset.riskLevel, 2);
  assert.match(preset.weakness, /Backtest awal negatif/);
  assert.match(preset.weakness, /avgR −0,256/);
  assert.match(preset.description, /bukan janji profit/);
  assert.equal(maxOpenPositionsForStrategy('RANGE_REJECTION_SIDEWAYS'), 1, 'maks 1 posisi');
  assert.equal(isBreakoutStrategyId('RANGE_REJECTION_SIDEWAYS'), false, 'bukan EA breakout');
  assert.ok(ACTIVE_SCALPING_PRESETS.some((p) => p.id === 'RANGE_REJECTION_SIDEWAYS'), 'EA14 aktif di katalog');
  assert.equal(ACTIVE_SCALPING_PRESETS.length, 13, '13 EA aktif (Ichimoku nonaktif)');

  const scenario = (makeBar) => {
    const candles = rangeRejectionSeries().slice(0, -1);
    const prior = candles.slice(-48);
    const support = Math.min(...prior.map((c) => c.low));
    const resistance = Math.max(...prior.map((c) => c.high));
    candles.push({ time: Math.floor(END_MS / 1000), volume: 100,
      ...makeBar(support, resistance, (support + resistance) / 2) });
    const prep = prepareScalpingSeries(candles);
    return { candles, prep, i: candles.length - 1, support, resistance };
  };

  const buy = scenario((s) => ({ open: s + 1.5, high: s + 2.3, low: s - 1, close: s + 2 }));
  assert.ok(buy.prep.adx[buy.i] < 20, `ADX sideways (${buy.prep.adx[buy.i]})`);
  const buySig = evaluateScalpingSignalAtBar('RANGE_REJECTION_SIDEWAYS', buy.prep, buy.i);
  assert.equal(buySig?.side, 'BUY', 'rejection tepi bawah entry BUY');
  assert.match(buySig.reason, /Range sideways 48 candle/);
  assert.match(buySig.reason, /rejection/);
  assert.match(buySig.reason, /ADX/);
  assert.ok(Math.abs(buySig.stopLossDistance - (buySig.referencePrice - (buy.support - 0.3 * buySig.atr))) < 1e-9, 'SL 0,3 ATR di luar support');
  assert.ok(Math.abs(buySig.takeProfitDistance - ((buy.support + buy.resistance) / 2 - buySig.referencePrice)) < 1e-9, 'TP tengah range');
  assert.ok(buySig.takeProfitDistance / buySig.stopLossDistance >= 0.5, 'RR >= 0,5');

  const sell = scenario((s, r) => ({ open: r - 1.5, high: r + 1, low: r - 2.3, close: r - 2 }));
  const sellSig = evaluateScalpingSignalAtBar('RANGE_REJECTION_SIDEWAYS', sell.prep, sell.i);
  assert.equal(sellSig?.side, 'SELL', 'rejection tepi atas entry SELL');
  assert.ok(Math.abs(sellSig.stopLossDistance - (sell.resistance + 0.3 * sellSig.atr - sellSig.referencePrice)) < 1e-9, 'SL 0,3 ATR di luar resistance');
  assert.ok(Math.abs(sellSig.takeProfitDistance - (sellSig.referencePrice - (sell.support + sell.resistance) / 2)) < 1e-9, 'TP tengah range SELL');

  const breakout = scenario((s) => ({ open: s + 1, high: s + 1.2, low: s - 3.2, close: s - 3 }));
  assert.equal(evaluateScalpingSignalAtBar('RANGE_REJECTION_SIDEWAYS', breakout.prep, breakout.i), null, 'close di luar range = breakout, tidak entry');

  const mid = scenario((s, r, m) => ({ open: m, high: m + 0.3, low: m - 3, close: m + 0.2 }));
  assert.equal(evaluateScalpingSignalAtBar('RANGE_REJECTION_SIDEWAYS', mid.prep, mid.i), null, 'tengah range tidak entry');

  const adxHigh = scenario((s) => ({ open: s + 1.5, high: s + 2.3, low: s - 1, close: s + 2 }));
  adxHigh.prep.adx[adxHigh.i] = 35;
  assert.equal(evaluateScalpingSignalAtBar('RANGE_REJECTION_SIDEWAYS', adxHigh.prep, adxHigh.i), null, 'ADX tinggi tidak entry');

  const ann = buildChartAnnotation('RANGE_REJECTION_SIDEWAYS', buy.candles);
  assert.ok(ann.indicatorSeries.some((s) => /Donchian/.test(s.label)), 'anotasi Donchian EA14');
}
console.log('range rejection sideways ok');

// 3 EA pola publik versi Mira (2 Jan 2027): dibangun + backtest setahun,
// TIDAK ada yang lolos gerbang katalog (PF>1,15, avgR>0, DD<25%, n>=100),
// jadi ketiganya nonaktif, katalog tetap 13, sinyal selalu null, dan
// Autopilot tidak boleh mengaktifkannya (forwardTestOnly).
{
  const { isForwardTestOnlyStrategy } = await import('./scalping.ts');
  const expected = {
    GOLD_BREAKOUT_SR: /PF 1,107/,
    NIGHT_SCALPER: /hanya 1 trade/,
    GOLD_SINGLE_SCALPER: /PF 0,79/,
  };
  for (const [id, labelRe] of Object.entries(expected)) {
    const preset = scalpingPreset(id);
    assert.equal(preset.disabled, true, `${id} nonaktif sesudah gagal gerbang`);
    assert.equal(isScalpingStrategyDisabled(id), true);
    assert.equal(isForwardTestOnlyStrategy(id), true, `${id} forward-test-only`);
    assert.ok(!ACTIVE_SCALPING_PRESETS.some((p) => p.id === id), `${id} tidak di katalog`);
    assert.match(preset.backtestLabel, labelRe, `${id} label backtest jujur`);
    assert.match(preset.disabledReason, /Tidak masuk katalog 2 Jan 2027/);
    assert.equal(maxOpenPositionsForStrategy(id), 1, `${id} maks 1 posisi`);
    const guard = evaluateScalpingGuardrails({
      strategyId: id, nowMs: Date.UTC(2026, 11, 28, 15, 0),
      openPositionsForBot: 0, tradesTodayForBot: 0, dailyPnlUsd: 0,
      balanceUsd: 1000, maxDailyDrawdownPct: 5,
    });
    assert.equal(guard.allowed, false, `${id} guardrail menolak entry`);
  }
  assert.equal(ACTIVE_SCALPING_PRESETS.length, 13, 'katalog tetap 13 EA aktif');
  // Shadow forward demo (2 Jan 2027): hanya Gold Breakout, tetap
  // disabled untuk pengguna/Autopilot; guardrail hanya lolos bila
  // dipanggil eksplisit jalur shadow demo sistem.
  const { SHADOW_FORWARD_PRESETS, FORWARD_TEST_PRESETS, SHADOW_EVALUATION_CRITERIA } =
    await import('./scalping.ts');
  assert.deepEqual(SHADOW_FORWARD_PRESETS.map((p) => p.id), ['GOLD_BREAKOUT_SR']);
  assert.equal(FORWARD_TEST_PRESETS.length, 14, 'forward demo = 13 katalog + 1 shadow');
  assert.equal(SHADOW_EVALUATION_CRITERIA.minClosedTrades, 30);
  assert.equal(SHADOW_EVALUATION_CRITERIA.maxDays, 60);
  assert.equal(SHADOW_EVALUATION_CRITERIA.minProfitFactor, 1.15);
  assert.equal(SHADOW_EVALUATION_CRITERIA.maxDrawdownR, 25);
  const shadowGuard = evaluateScalpingGuardrails({
    strategyId: 'GOLD_BREAKOUT_SR', nowMs: Date.UTC(2026, 11, 28, 15, 0),
    openPositionsForBot: 0, tradesTodayForBot: 0, dailyPnlUsd: 0,
    balanceUsd: 10000, maxDailyDrawdownPct: 3, spreadPoints: 30, maxSpreadPoints: 60,
    shadowForwardDemo: true,
  });
  assert.equal(shadowGuard.allowed, true, 'jalur shadow demo sistem boleh entry');
  for (const id of ['NIGHT_SCALPER', 'GOLD_SINGLE_SCALPER']) {
    const g = evaluateScalpingGuardrails({
      strategyId: id, nowMs: Date.UTC(2026, 11, 28, 15, 0),
      openPositionsForBot: 0, tradesTodayForBot: 0, dailyPnlUsd: 0,
      balanceUsd: 10000, maxDailyDrawdownPct: 3, shadowForwardDemo: true,
    });
    assert.equal(g.allowed, false, `${id} tetap mati walau flag shadow`);
    assert.equal(scalpingPreset(id).shadowForward, undefined, `${id} bukan shadow`);
  }
  assert.equal(scalpingPreset('GOLD_BREAKOUT_SR').defaultTimeframe, 'H1');
  assert.equal(scalpingPreset('NIGHT_SCALPER').defaultSymbol, 'EURUSD');
  assert.deepEqual(scalpingPreset('NIGHT_SCALPER').sessions, ['NIGHT']);
  assert.equal(scalpingPreset('NIGHT_SCALPER').maxSpreadPointsCap, 15, 'cap spread malam ketat');
  // Sesi malam: 17.00-20.00 New York. 28 Des 2026 22.30 UTC = 17.30 EST.
  assert.equal(isScalpingSessionOpen('NIGHT', Date.UTC(2026, 11, 28, 22, 30)), true);
  assert.equal(isScalpingSessionOpen('NIGHT', Date.UTC(2026, 11, 28, 15, 0)), false);
  // Cap spread preset mengalahkan batas bot yang longgar.
  const spreadGuard = evaluateScalpingGuardrails({
    strategyId: 'RANGE_STOCHASTIC', nowMs: Date.UTC(2026, 11, 28, 15, 0),
    openPositionsForBot: 0, tradesTodayForBot: 0, dailyPnlUsd: 0,
    balanceUsd: 1000, maxDailyDrawdownPct: 5, spreadPoints: 20, maxSpreadPoints: 60,
  });
  assert.equal(spreadGuard.allowed, true, 'EA tanpa cap tetap batas bot');
}
console.log('ea3 pola publik gate ok');
