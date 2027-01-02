// Tes EA Hidup / Penjaga Tesis (ide + mockup pengguna 2 Jan 2027).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  buildAutopilotThesis,
  buildThesisPanelView,
  evaluateAutopilotThesis,
  evaluateThesisBreakeven,
  sanitizeAutopilotTheses,
  thesisRangeFromLevels,
} from './autopilotThesis.ts';
import { buildAutopilotLiveView, emptyAutopilotRecord, sanitizeAutopilotPreset } from './autopilot.ts';
import { answerFeatureQuestion, buildFeatureKnowledge } from './featureFacts.ts';

const preset = sanitizeAutopilotPreset({
  symbol: 'BTCUSD', pairMode: 'auto', symbols: ['BTCUSD', 'ETHUSD'],
  pattern: 'agresif', patternChosen: true, activationScoreThreshold: 55,
  allowGrid: true, profitTargetPerPosition: 13000, maxPositions: 2,
});
const levels = [
  { price: 48970, kind: 'support', label: 'Support', timeframe: 'M5' },
  { price: 49074.91, kind: 'resistance', label: 'Resistance', timeframe: 'M5' },
  { price: 49074.91, kind: 'fibonacci', label: 'Fibonacci 0,5', timeframe: 'H1' },
];
assert.deepEqual(thesisRangeFromLevels(levels, 49000), { support: 48970, resistance: 49074.91 });

const scanSideways = {
  symbol: 'BTCUSD', regime: 'SIDEWAYS', regimeLabel: 'Sideways/Range', direction: 'NETRAL',
  confidenceScore: 60, summary: '', sourceLabel: 'broker',
  suitableCategories: [{ category: 'Sideways', eaNames: [], reason: '' }],
  avoidCategories: [], price: 49000, levels, activationScore: 76,
  lastCandleTime: 1000, closes: [48990, 49000, 49010],
};
const thesis = buildAutopilotThesis({
  botId: 'autopilot-range_stochastic-btcusd', mode: 'real',
  strategyId: 'RANGE_STOCHASTIC', symbol: 'BTCUSD', preset,
  threshold: 55, patternLabel: 'Agresif', scan: scanSideways,
  deadlineMs: Date.now() + 8 * 3600000,
});
assert.equal(thesis.category, 'SIDEWAYS');
assert.equal(thesis.support, 48970);
assert.equal(thesis.resistance, 49074.91);
assert.equal(thesis.score, 76);
assert.equal(thesis.profitTargetPerPosition, 13000);
assert.equal(thesis.status, 'berlaku');

// Tesis masih berlaku di dalam range.
let verdict = evaluateAutopilotThesis({
  thesis, scan: scanSideways, m5Close: 49010, m5High: 49040, m5Low: 48985,
});
assert.equal(verdict.status, 'berlaku');
assert.equal(verdict.shouldClose, false);

// Sumbu saja menembus resistance, tutup kembali di dalam: melemah,
// TIDAK tutup (anti-noise).
verdict = evaluateAutopilotThesis({
  thesis, scan: scanSideways, m5Close: 49050, m5High: 49120, m5Low: 49000,
});
assert.equal(verdict.status, 'melemah');
assert.equal(verdict.shouldClose, false);

// Contoh persis pengguna: sideways mau breakout, candle M5 tutup di
// luar range + rezim berubah = dua konfirmasi, tesis gugur.
verdict = evaluateAutopilotThesis({
  thesis,
  scan: {
    ...scanSideways, regime: 'TRENDING_BULLISH', regimeLabel: 'Tren Naik',
    direction: 'BULLISH', price: 49150, activationScore: 70,
    suitableCategories: [{ category: 'Breakout', eaNames: [], reason: '' }],
  },
  m5Close: 49150, m5High: 49180, m5Low: 49060,
});
assert.equal(verdict.status, 'gugur');
assert.equal(verdict.shouldClose, true);
assert.ok(verdict.confirmations.length >= 2);
assert.match(verdict.reason, /dua konfirmasi/);
assert.match(verdict.reason, /manual tidak disentuh/);

// Satu konfirmasi saja (tutup luar range, rezim masih sideways dan
// kategori masih cocok, skor tidak turun jauh): belum tutup.
verdict = evaluateAutopilotThesis({
  thesis, scan: { ...scanSideways, price: 49100, activationScore: 72 },
  m5Close: 49100, m5High: 49110, m5Low: 49020,
});
assert.equal(verdict.status, 'melemah');
assert.equal(verdict.shouldClose, false);

// GRID basket: kategori sideways, rezim volatil + tutup luar range.
const gridThesis = buildAutopilotThesis({
  botId: 'autopilot-grid_micro-btcusd', mode: 'real', strategyId: 'GRID_MICRO',
  symbol: 'BTCUSD', preset, threshold: 55, patternLabel: 'Agresif',
  scan: scanSideways, deadlineMs: Date.now() + 3600000,
});
verdict = evaluateAutopilotThesis({
  thesis: gridThesis,
  scan: {
    ...scanSideways, regime: 'VOLATIL', regimeLabel: 'Volatil', price: 48800,
    activationScore: 30, suitableCategories: [],
  },
  m5Close: 48800, m5High: 48950, m5Low: 48750,
});
assert.equal(verdict.status, 'gugur');

// Breakout momentum mati + arah berbalik.
const breakoutThesis = buildAutopilotThesis({
  botId: 'autopilot-donchian_breakout-btcusd', mode: 'demo',
  strategyId: 'DONCHIAN_BREAKOUT', symbol: 'BTCUSD', preset,
  threshold: 55, patternLabel: 'Agresif',
  scan: {
    ...scanSideways, regime: 'TRENDING_BULLISH', regimeLabel: 'Tren Naik',
    direction: 'BULLISH', activationScore: 80,
    suitableCategories: [{ category: 'Breakout', eaNames: [], reason: '' }],
  },
  deadlineMs: Date.now() + 3600000,
});
verdict = evaluateAutopilotThesis({
  thesis: breakoutThesis,
  scan: {
    ...scanSideways, regime: 'SIDEWAYS', direction: 'BEARISH', activationScore: 40,
    suitableCategories: [{ category: 'Sideways', eaNames: [], reason: '' }],
  },
  m5Close: 48990, m5High: 49020, m5Low: 48960,
});
assert.equal(verdict.status, 'gugur');

// Penerusan tren berbalik.
const trendThesis = buildAutopilotThesis({
  botId: 'autopilot-ema_pullback-btcusd', mode: 'demo', strategyId: 'EMA_PULLBACK',
  symbol: 'BTCUSD', preset, threshold: 55, patternLabel: 'Agresif',
  scan: {
    ...scanSideways, regime: 'TRENDING_BULLISH', regimeLabel: 'Tren Naik',
    direction: 'BULLISH', activationScore: 82,
    suitableCategories: [{ category: 'Penerusan Tren', eaNames: [], reason: '' }],
  },
  deadlineMs: Date.now() + 3600000,
});
verdict = evaluateAutopilotThesis({
  thesis: trendThesis,
  scan: {
    ...scanSideways, regime: 'TRENDING_BEARISH', regimeLabel: 'Tren Turun',
    direction: 'BEARISH', activationScore: 78,
    suitableCategories: [{ category: 'Penerusan Tren', eaNames: [], reason: '' }],
  },
  m5Close: 48850, m5High: 48900, m5Low: 48800,
});
// Arah berbalik satu konfirmasi; kategori masih cocok + skor tidak
// turun jauh = melemah dulu, bukan langsung tutup.
assert.equal(verdict.status, 'melemah');
verdict = evaluateAutopilotThesis({
  thesis: trendThesis,
  scan: {
    ...scanSideways, regime: 'TRENDING_BEARISH', regimeLabel: 'Tren Turun',
    direction: 'BEARISH', activationScore: 45,
    suitableCategories: [{ category: 'Breakout', eaNames: [], reason: '' }],
  },
  m5Close: 48850, m5High: 48900, m5Low: 48800,
});
assert.equal(verdict.status, 'gugur');

// Reversal gagal.
const reversalThesis = buildAutopilotThesis({
  botId: 'autopilot-cci_extreme-btcusd', mode: 'demo', strategyId: 'CCI_EXTREME',
  symbol: 'BTCUSD', preset, threshold: 55, patternLabel: 'Agresif',
  scan: {
    ...scanSideways, direction: 'BULLISH', activationScore: 74,
    suitableCategories: [{ category: 'Reversal', eaNames: [], reason: '' }],
  },
  deadlineMs: Date.now() + 3600000,
});
verdict = evaluateAutopilotThesis({
  thesis: reversalThesis,
  scan: {
    ...scanSideways, regime: 'TRENDING_BEARISH', regimeLabel: 'Tren Turun',
    direction: 'BEARISH', activationScore: 40, suitableCategories: [],
  },
  m5Close: 48800, m5High: 48860, m5Low: 48750,
});
assert.equal(verdict.status, 'gugur');

// Kunci impas: pasang di 50% target Rp13.000, picu saat jatuh ke 0.
let be = evaluateThesisBreakeven({ thesis, floating: 6000, openPositions: 1 });
assert.equal(be.arm, false);
be = evaluateThesisBreakeven({ thesis, floating: 7000, openPositions: 1 });
assert.equal(be.arm, true);
const armed = { ...thesis, breakevenArmedAtMs: Date.now() };
be = evaluateThesisBreakeven({ thesis: armed, floating: 3000, openPositions: 1 });
assert.equal(be.triggerClose, false);
be = evaluateThesisBreakeven({ thesis: armed, floating: -100, openPositions: 1 });
assert.equal(be.triggerClose, true);
// Target mati = kunci impas tidak dipasang (preset pengguna).
be = evaluateThesisBreakeven({
  thesis: { ...thesis, profitTargetPerPosition: 0 }, floating: 99999, openPositions: 1,
});
assert.equal(be.arm, false);

// Sanitasi + panel terkunci read-only + live view.
const clean = sanitizeAutopilotTheses([thesis, { botId: 'x' }, null, 'junk']);
assert.equal(clean.length, 1);
const panel = buildThesisPanelView(clean);
assert.equal(panel.locked, true);
assert.equal(panel.activeCount, 1);
assert.equal(panel.theses[0].accountLabel, 'AKUN REAL');
assert.equal(panel.theses[0].support, 48970);
const record = emptyAutopilotRecord('uid-test');
record.mode = 'real';
record.theses = [thesis];
const live = buildAutopilotLiveView(record, []);
assert.equal(live.eaHidup.locked, true);
assert.equal(live.eaHidup.theses[0].eaName, thesis.eaName);

// Panel frontend di bawah Orbit dan tanpa kontrol ubah/close.
const app = fs.readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const orbitAt = app.indexOf('<MiraOrbitDashboard');
const panelAt = app.indexOf('<EaHidupPanel');
const scanAt = app.indexOf('<MarketScanPanel', orbitAt);
assert.ok(orbitAt > 0 && panelAt > orbitAt && panelAt < scanAt, 'panel EA Hidup tepat di bawah Orbit');
const panelSrc = fs.readFileSync(new URL('../src/components/EaHidupPanel.tsx', import.meta.url), 'utf8');
assert.match(panelSrc, /TERKUNCI/);
assert.doesNotMatch(panelSrc, /<button|<input|onClick|kill-switch|autopilot\/settings/);

// Pengetahuan chat Mira ikut konstanta.
assert.match(buildFeatureKnowledge(), /EA HIDUP \/ PENJAGA TESIS/);
assert.match(answerFeatureQuestion('ea hidup penjaga tesis itu apa'), /dua konfirmasi/);
assert.match(answerFeatureQuestion('panel di bawah orbit'), /terkunci/);

console.log('autopilotThesis ok');
