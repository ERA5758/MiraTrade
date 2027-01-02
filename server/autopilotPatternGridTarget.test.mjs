// Tes 3 pola + GRID opsional + target profit per posisi (2 Jan 2027).
import assert from 'node:assert/strict';
import {
  AUTOPILOT_PATTERNS,
  autopilotEffectiveMaxPositions,
  autopilotEffectiveScoreThreshold,
  autopilotGridMaxLayers,
  autopilotQuotaPacing,
  decideAutoScanAction,
  engineFallbackDecision,
  evaluateAutopilotProfitTargets,
  evaluateAutopilotRiskGate,
  sanitizeAutopilotPreset,
  validateAutopilotRealPreset,
} from './autopilot.ts';
import { answerFeatureQuestion, buildFeatureKnowledge } from './featureFacts.ts';

// Definisi pola persis mockup yang disetujui.
assert.equal(AUTOPILOT_PATTERNS.konservatif.scoreThreshold, 80);
assert.equal(AUTOPILOT_PATTERNS.konservatif.decisionsPerDay, 2);
assert.equal(AUTOPILOT_PATTERNS.konservatif.maxPositions, 1);
assert.equal(AUTOPILOT_PATTERNS.optimal.scoreThreshold, 70);
assert.equal(AUTOPILOT_PATTERNS.optimal.decisionsPerDay, 4);
assert.equal(AUTOPILOT_PATTERNS.agresif.scoreThreshold, 55);
assert.equal(AUTOPILOT_PATTERNS.agresif.decisionsPerDay, 8);
assert.ok(AUTOPILOT_PATTERNS.agresif.cooldownMs < AUTOPILOT_PATTERNS.optimal.cooldownMs);

// Migrasi preset lama: Optimal, GRID mati, target mati, ambang/maks
// lama persis (demo longgar maks 10 tidak dipotong diam-diam).
const migrated = sanitizeAutopilotPreset({
  symbol: 'BTCUSD', pairMode: 'auto', symbols: ['BTCUSD', 'ETHUSD'],
  maxLot: 0.1, maxPositions: 10, activationScoreThreshold: 70,
});
assert.equal(migrated.pattern, 'optimal');
assert.equal(migrated.patternChosen, false);
assert.equal(migrated.allowGrid, false);
assert.equal(migrated.profitTargetPerPosition, 0);
assert.equal(autopilotEffectiveMaxPositions(migrated), 10);
assert.equal(autopilotEffectiveScoreThreshold(migrated), 70);

// Pola pilihan pengguna membatasi skor + maks posisi efektif.
const konservatif = sanitizeAutopilotPreset({
  symbol: 'BTCUSD', maxPositions: 2, pattern: 'konservatif', patternChosen: true,
  activationScoreThreshold: 80, allowGrid: true, profitTargetPerPosition: 13000,
});
assert.equal(autopilotEffectiveScoreThreshold(konservatif), 80);
assert.equal(autopilotEffectiveMaxPositions(konservatif), 2); // pola rekomendasi, preset pengguna menang
assert.equal(autopilotGridMaxLayers(konservatif), 2);
assert.equal(konservatif.profitTargetPerPosition, 13000);
const agresif = sanitizeAutopilotPreset({
  symbol: 'BTCUSD', maxPositions: 10, pattern: 'agresif', patternChosen: true,
  activationScoreThreshold: 55,
});
assert.equal(autopilotEffectiveScoreThreshold(agresif), 55);
assert.equal(autopilotEffectiveMaxPositions(agresif), 10);
assert.equal(autopilotGridMaxLayers(agresif), 10);

// Pacing per pola + perkiraan habis; kuota termasuk tetap 120.
const nowMs = Date.UTC(2027, 0, 2, 3, 0); // 2 Jan 10.00 WIB
const paceK = autopilotQuotaPacing({ quotaRemaining: 120, usedToday: 0, nowMs, pattern: 'konservatif' });
assert.equal(paceK.dailyBudget, 2);
assert.equal(paceK.estimatedDaysLeft, 60);
const paceO = autopilotQuotaPacing({ quotaRemaining: 120, usedToday: 0, nowMs, pattern: 'optimal' });
assert.equal(paceO.dailyBudget, 4);
assert.equal(paceO.estimatedDaysLeft, 30);
const paceA = autopilotQuotaPacing({ quotaRemaining: 120, usedToday: 0, nowMs, pattern: 'agresif' });
assert.equal(paceA.dailyBudget, 8);
assert.equal(paceA.estimatedDaysLeft, 15);
assert.equal(paceA.topUpDecisions, 60);
assert.equal(paceA.topUpPriceIdr, 149000);

// Jeda Agresif lebih pendek: 20 menit sesudah Astra, optimal tahan,
// agresif boleh.
const fp = (regime) => ({
  symbol: 'BTCUSD', regime, regimeLabel: regime, direction: 'NETRAL',
  suitableCategories: ['Sideways'], key: `BTCUSD|${regime}|NETRAL|Sideways`,
});
const baseVerdict = {
  prev: fp('SIDEWAYS'), next: fp('TRANSISI'), lastAstraAtMs: nowMs - 20 * 60_000,
  nowMs, hasDecisions: true, eaRemoved: false, autopilotEaRunning: true,
};
assert.equal(decideAutoScanAction({ ...baseVerdict, cooldownMs: 30 * 60_000 }).action, 'skip_cooldown');
assert.equal(decideAutoScanAction({ ...baseVerdict, cooldownMs: 15 * 60_000 }).action, 'call_astra');

// Risk gate GRID: tanpa centang ditolak, tren ditolak, sideways lolos.
const gateBase = {
  planId: 'PRO', planExpired: false, mode: 'real', enabled: true,
  demoVerified: true, realVerified: true, realConsent: true,
  realPresetConfigured: true, openRealPositions: 0, nowMs,
  openDemoPositions: 0, runningDemoBots: 0, guardLocked: false,
  alreadyRunningSameBot: false, activationScore: 90,
  decision: { action: 'activate', strategyId: 'GRID_MICRO', symbol: 'BTCUSD', reason: 'sideways' },
};
const realPreset = (extra) => validateAutopilotRealPreset({
  symbol: 'BTCUSD', maxLot: 0.01, maxPositions: 2, deadlineHours: 8,
  categories: ['SIDEWAYS'], ...extra,
}).preset;
let gate = evaluateAutopilotRiskGate({ ...gateBase, preset: realPreset({}), scanRegime: 'SIDEWAYS' });
assert.equal(gate.pass, false);
assert.match(gate.reasons.join(' '), /GRID belum diizinkan/);
gate = evaluateAutopilotRiskGate({
  ...gateBase, preset: realPreset({ allowGrid: true }), scanRegime: 'TRENDING_BULLISH',
});
assert.equal(gate.pass, false);
assert.match(gate.reasons.join(' '), /GRID hanya boleh di rezim sideways/);
gate = evaluateAutopilotRiskGate({
  ...gateBase, preset: realPreset({ allowGrid: true }), scanRegime: 'VOLATIL',
});
assert.equal(gate.pass, false);
gate = evaluateAutopilotRiskGate({
  ...gateBase, preset: realPreset({ allowGrid: true }), scanRegime: 'SIDEWAYS',
});
assert.equal(gate.pass, true, gate.reasons.join(' '));
// Skor di bawah ambang pola Agresif 55 tetap ditolak; 60 lolos skor.
gate = evaluateAutopilotRiskGate({
  ...gateBase, activationScore: 50, scanRegime: 'SIDEWAYS',
  preset: realPreset({ allowGrid: true, pattern: 'agresif', patternChosen: true, activationScoreThreshold: 55 }),
});
assert.equal(gate.pass, false);
assert.match(gate.reasons.join(' '), /di bawah ambang presetmu 55/);
// Preset pengguna maks 1: posisi terbuka 1 sudah menolak aktivasi.
gate = evaluateAutopilotRiskGate({
  ...gateBase, openRealPositions: 1, scanRegime: 'SIDEWAYS',
  preset: realPreset({ maxPositions: 1, pattern: 'konservatif', patternChosen: true, activationScoreThreshold: 80 }),
});
assert.equal(gate.pass, false);
assert.match(gate.reasons.join(' '), /bersamaan/);

// Engine cadangan tidak memilih GRID tanpa centang / di tren.
const scanSideways = {
  symbol: 'BTCUSD', regime: 'SIDEWAYS', regimeLabel: 'Sideways/Range',
  direction: 'NETRAL', confidenceScore: 60, summary: '', sourceLabel: 'broker',
  suitableCategories: [{ category: 'Sideways', eaNames: [], reason: '' }],
  avoidCategories: [], activationScore: 90, activationScoreMissing: [],
};
const noGrid = engineFallbackDecision(scanSideways, sanitizeAutopilotPreset({ symbol: 'BTCUSD' }), []);
assert.notEqual(noGrid.strategyId, 'GRID_MICRO');

// Target per posisi: EA biasa satu-satu, GRID keranjang, manual aman.
let hits = evaluateAutopilotProfitTargets({
  target: 13000,
  autopilotBotKeys: ['BOT-001', 'BOT-002'],
  gridBotKeys: ['BOT-002'],
  positions: [
    { id: 'p1', botKey: 'BOT-001', unrealizedProfit: 13500 },
    { id: 'p2', botKey: 'BOT-001', unrealizedProfit: 2000 },
    { id: 'g1', botKey: 'BOT-002', unrealizedProfit: 8000 },
    { id: 'g2', botKey: 'BOT-002', unrealizedProfit: 5500 },
    { id: 'manual', botKey: 'BOT-099', unrealizedProfit: 999999 },
    { id: 'manual2', botKey: '', unrealizedProfit: 999999 },
  ],
});
assert.equal(hits.length, 2);
assert.deepEqual(hits.find((h) => h.botKey === 'BOT-001').positionIds, ['p1']);
assert.deepEqual(hits.find((h) => h.botKey === 'BOT-002').positionIds, ['g1', 'g2']);
assert.equal(hits.find((h) => h.botKey === 'BOT-002').floating, 13500);
// Target mati / belum tercapai = tidak ada tutup.
assert.equal(evaluateAutopilotProfitTargets({
  target: 0, autopilotBotKeys: ['BOT-001'],
  positions: [{ id: 'p1', botKey: 'BOT-001', unrealizedProfit: 999999 }],
}).length, 0);
assert.equal(evaluateAutopilotProfitTargets({
  target: 13000, autopilotBotKeys: ['BOT-002'], gridBotKeys: ['BOT-002'],
  positions: [
    { id: 'g1', botKey: 'BOT-002', unrealizedProfit: 8000 },
    { id: 'g2', botKey: 'BOT-002', unrealizedProfit: -1000 },
  ],
}).length, 0);

// Pengetahuan chat dari konstanta.
assert.match(buildFeatureKnowledge(), /TIGA POLA/);
assert.match(buildFeatureKnowledge(), /GRID Autopilot opsional/);
assert.match(buildFeatureKnowledge(), /TARGET PROFIT PER OPEN POSISI/);
assert.match(answerFeatureQuestion('pola agresif autopilot gimana'), /Agresif/);
assert.match(answerFeatureQuestion('target profit per trade 13rb bisa'), /Rp13\.000/);
assert.match(answerFeatureQuestion('grid autopilot boleh'), /default mati/);

console.log('autopilotPatternGridTarget ok');
