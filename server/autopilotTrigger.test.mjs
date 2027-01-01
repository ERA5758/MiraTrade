import assert from 'node:assert/strict';
import {
  autopilotTriggerText,
  buildAutopilotLevelsContext,
  decideAutoScanAction,
  isScanTriggerTouched,
  sanitizeScanTriggers,
  validateAutopilotDecision,
  validateNextScanTrigger,
} from './autopilot.ts';
import { answerFeatureQuestion, buildFeatureKnowledge } from './featureFacts.ts';

// Trigger scan harga/jam titipan Astra (usulan pengguna 2 Jan 2027):
// level wajib asli S/R/Fibonacci, jarak minimum, arah konsisten,
// kedaluwarsa maks 24 jam, sentuh sesuai arah, sidik jari sama =
// Astra tidak dipanggil.

const now = Date.UTC(2027, 0, 2, 0, 0, 0);
const summaries = [{
  symbol: 'BTCUSD',
  price: 44000,
  levels: [
    { price: 43568, kind: 'support', label: 'Support', timeframe: 'H1' },
    { price: 45200, kind: 'resistance', label: 'Resistance', timeframe: 'M15' },
    { price: 43950, kind: 'fibonacci', label: 'Fibonacci 0,618', timeframe: 'M5' },
  ],
}];

// Level asli support di bawah harga: lolos, di-snap, arah from_above.
const ok = validateNextScanTrigger(
  { kind: 'price', symbol: 'BTCUSD', level: 43570, direction: 'from_above', validHours: 12, reason: 'Support range, kemungkinan memantul.' },
  { presetSymbols: ['BTCUSD', 'ETHUSD'], summaries, nowMs: now }
);
assert.equal(ok.ok, true);
assert.equal(ok.trigger.level, 43568);
assert.equal(ok.trigger.levelLabel, 'Support H1');
assert.match(autopilotTriggerText({ ...ok.trigger, status: 'waiting', mode: 'real', id: 'x', createdAtMs: now, expiresAtMs: now + 1 }), /Menunggu harga 43568 · BTCUSDT/);

// Level karangan jauh dari level asli: ditolak.
assert.equal(validateNextScanTrigger(
  { kind: 'price', symbol: 'BTCUSD', level: 42000, direction: 'from_above', reason: 'Karangan.' },
  { presetSymbols: ['BTCUSD'], summaries, nowMs: now }
).ok, false);

// Terlalu dekat harga sekarang (<0,15%): ditolak anti beruntun.
assert.equal(validateNextScanTrigger(
  { kind: 'price', symbol: 'BTCUSD', level: 43950, direction: 'from_above', reason: 'Fib dekat.' },
  { presetSymbols: ['BTCUSD'], summaries, nowMs: now }
).ok, false);

// Arah tidak konsisten: ditolak.
assert.equal(validateNextScanTrigger(
  { kind: 'price', symbol: 'BTCUSD', level: 43568, direction: 'from_below', reason: 'Salah arah.' },
  { presetSymbols: ['BTCUSD'], summaries, nowMs: now }
).ok, false);

// Pair di luar centang preset: ditolak.
assert.equal(validateNextScanTrigger(
  { kind: 'price', symbol: 'ETHUSD', level: 3000, direction: 'from_above', reason: 'Di luar centang.' },
  { presetSymbols: ['BTCUSD'], summaries, nowMs: now }
).ok, false);

// Trigger jam: dalam 24 jam lolos, lewat 24 jam / terlalu dekat ditolak.
assert.equal(validateNextScanTrigger(
  { kind: 'time', symbol: 'BTCUSD', atMs: now + 3 * 3_600_000, reason: 'Scan lagi sesi London.' },
  { presetSymbols: ['BTCUSD'], summaries, nowMs: now }
).ok, true);
assert.equal(validateNextScanTrigger(
  { kind: 'time', symbol: 'BTCUSD', atMs: now + 25 * 3_600_000, reason: 'Terlalu jauh.' },
  { presetSymbols: ['BTCUSD'], summaries, nowMs: now }
).ok, false);

// Sentuh sesuai arah.
assert.equal(isScanTriggerTouched({ kind: 'price', level: 43568, direction: 'from_above' }, 43568, now), true);
assert.equal(isScanTriggerTouched({ kind: 'price', level: 43568, direction: 'from_above' }, 43600, now), false);
assert.equal(isScanTriggerTouched({ kind: 'price', level: 45200, direction: 'from_below' }, 45201, now), true);
assert.equal(isScanTriggerTouched({ kind: 'time', atMs: now + 1000 }, null, now), false);
assert.equal(isScanTriggerTouched({ kind: 'time', atMs: now + 1000 }, null, now + 1000), true);

// Schema keputusan Astra membawa titipan; titipan rusak = tidak valid.
const decision = validateAutopilotDecision({
  action: 'hold', symbol: 'BTCUSD', reason: 'Sideways, tunggu support.',
  nextScanTrigger: { kind: 'price', symbol: 'BTCUSD', level: 43568, direction: 'from_above', validHours: 24, reason: 'Support range.' },
}, now);
assert.equal(decision.nextScanTrigger.level, 43568);
assert.equal(validateAutopilotDecision({
  action: 'hold', symbol: 'BTCUSD', reason: 'x',
  nextScanTrigger: { kind: 'price', symbol: 'BTCUSD', level: -1, direction: 'from_above', reason: 'x' },
}, now), null);

// Konteks level untuk Astra memuat level asli + aturan titipan.
const ctx = buildAutopilotLevelsContext(summaries);
assert.match(ctx, /Support H1 43568/);
assert.match(ctx, /nextScanTrigger/);

// Sanitasi trigger tersimpan: rusak dibuang, status dipertahankan.
const stored = sanitizeScanTriggers([
  { id: 'a', kind: 'price', symbol: 'BTCUSDTm', level: 43568, direction: 'from_above', reason: 'Support.', mode: 'real', status: 'waiting', createdAtMs: now, expiresAtMs: now + 1000 },
  { id: 'b', kind: 'ngaco', symbol: 'BTCUSD', reason: 'x', createdAtMs: now },
]);
assert.equal(stored.length, 1);
assert.equal(stored[0].symbol, 'BTCUSD');

// Sesudah trigger terpicu, sidik jari sama = Astra tidak dipanggil.
const fp = { symbol: 'BTCUSD', regime: 'SIDEWAYS', regimeLabel: 'Sideways/Range', direction: 'NETRAL', suitableCategories: ['Sideways'], key: 'BTCUSD|SIDEWAYS|NETRAL|Sideways' };
assert.equal(decideAutoScanAction({
  prev: fp, next: fp, lastAstraAtMs: now - 3_600_000, nowMs: now,
  hasDecisions: true, eaRemoved: false, autopilotEaRunning: false,
}).action, 'skip_same');
assert.equal(decideAutoScanAction({
  prev: fp, next: { ...fp, regime: 'TRENDING_BULLISH', regimeLabel: 'Tren naik', key: 'BTCUSD|TRENDING_BULLISH|BULLISH|Breakout' },
  lastAstraAtMs: now - 3_600_000, nowMs: now,
  hasDecisions: true, eaRemoved: false, autopilotEaRunning: false,
}).action, 'call_astra');

// Pengetahuan chat tahu trigger dari konstanta fitur.
assert.match(buildFeatureKnowledge(), /TRIGGER SCAN harga\/jam/);
assert.match(answerFeatureQuestion('Bisa scan lagi ketika harga menyentuh support?'), /trigger scan/);

console.log('autopilotTrigger.test.mjs OK');
