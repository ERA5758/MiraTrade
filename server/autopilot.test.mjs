import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AUTOPILOT_QUOTA_PER_MONTH,
  AutopilotStore,
  autopilotBotId,
  autopilotQuotaRemaining,
  emptyAutopilotRecord,
  engineFallbackDecision,
  estimateAstraCostUsd,
  evaluateAutopilotRiskGate,
  parseAutopilotModelResponse,
  rollAutopilotQuota,
  sanitizeAutopilotPreset,
  validateAutopilotDecision,
  withinPresetHours,
} from './autopilot.ts';

// Kuota terkunci 120 keputusan Astra/bulan.
assert.equal(AUTOPILOT_QUOTA_PER_MONTH, 120);
const rec = emptyAutopilotRecord('uid-test', Date.UTC(2027, 0, 1, 7, 0));
rec.quotaUsed = 119;
assert.equal(autopilotQuotaRemaining(rec, Date.UTC(2027, 0, 15, 7, 0)), 1);
rec.quotaUsed = 120;
assert.equal(autopilotQuotaRemaining(rec, Date.UTC(2027, 0, 15, 7, 0)), 0);
// Bulan WIB berganti -> kuota reset.
assert.equal(rollAutopilotQuota(rec, Date.UTC(2027, 1, 1, 7, 0)), true);
assert.equal(rec.quotaUsed, 0);

// Preset: lot dibatasi keras, pair/kategori tak dikenal jatuh ke aman.
const preset = sanitizeAutopilotPreset({
  symbol: 'xauusd', maxLot: 5, maxPositions: 99, startHourWib: 14, endHourWib: 22,
  categories: ['BREAKOUT', 'NGACO'], deadlineHours: 99,
});
assert.equal(preset.symbol, 'XAUUSD');
assert.equal(preset.maxLot, 0.1);
assert.equal(preset.maxPositions, 10);
assert.deepEqual(preset.categories, ['BREAKOUT']);
assert.equal(preset.deadlineHours, 24);

// Jam preset WIB: 15.00 WIB = 08.00 UTC di dalam 14-22; 10.00 WIB di luar.
assert.equal(withinPresetHours(preset, Date.UTC(2027, 0, 1, 8, 0)), true);
assert.equal(withinPresetHours(preset, Date.UTC(2027, 0, 1, 3, 0)), false);

const now = Date.UTC(2027, 0, 1, 8, 0); // 15.00 WIB
const baseGate = {
  planId: 'PRO', planExpired: false, mode: 'demo', enabled: true,
  demoVerified: true, preset, nowMs: now,
  openDemoPositions: 0, runningDemoBots: 0, guardLocked: false,
  alreadyRunningSameBot: false,
};
const activate = { action: 'activate', strategyId: 'DONCHIAN_BREAKOUT', symbol: 'XAUUSD', reason: 'Breakout cocok.' };
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, decision: activate }).pass, true);
// Pro-only: Advanced/Basic ditolak.
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, planId: 'ADVANCED', decision: activate }).pass, false);
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, planId: 'BASIC', decision: activate }).pass, false);
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, planExpired: true, decision: activate }).pass, false);
// Real tidak dibuka: demo tidak terverifikasi = ditolak.
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, demoVerified: false, decision: activate }).pass, false);
// Di luar preset: pair lain, kategori tidak diizinkan, EA nonaktif.
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, decision: { ...activate, symbol: 'EURUSD' } }).pass, false);
assert.equal(
  evaluateAutopilotRiskGate({ ...baseGate, decision: { ...activate, strategyId: 'EMA_PULLBACK' } }).pass,
  false
);
assert.equal(
  evaluateAutopilotRiskGate({
    ...baseGate,
    preset: { ...preset, categories: ['BREAKOUT', 'PENERUSAN'] },
    decision: { ...activate, strategyId: 'ICHIMOKU_KUMO' },
  }).pass,
  false
);
// Posisi penuh, penjaga terkunci, dobel bot, di luar jam -> ditolak.
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, openDemoPositions: 10, decision: activate }).pass, false);
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, guardLocked: true, decision: activate }).pass, false);
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, alreadyRunningSameBot: true, decision: activate }).pass, false);
assert.equal(
  evaluateAutopilotRiskGate({ ...baseGate, nowMs: Date.UTC(2027, 0, 1, 3, 0), decision: activate }).pass,
  false
);
// Tindakan aman tetap boleh di luar jam / posisi penuh.
assert.equal(
  evaluateAutopilotRiskGate({
    ...baseGate, nowMs: Date.UTC(2027, 0, 1, 3, 0), openDemoPositions: 99,
    decision: { action: 'hold', symbol: 'XAUUSD', reason: 'Tahan.' },
  }).pass,
  true
);

// Output Astra tidak valid = null (jadi tahan), tidak ditebak.
assert.equal(validateAutopilotDecision({ action: 'buy_now', symbol: 'XAUUSD', reason: 'x' }, now), null);
assert.equal(validateAutopilotDecision({ action: 'activate', symbol: 'XAUUSD', reason: 'x' }, now), null);
assert.equal(
  validateAutopilotDecision({ action: 'activate', strategyId: 'EA_NGACO', symbol: 'XAUUSD', reason: 'x' }, now),
  null
);
assert.equal(validateAutopilotDecision({ action: 'hold', symbol: 'XAUUSD', reason: '' }, now), null);
assert.ok(validateAutopilotDecision(activate, now));

// Parse tool call + token usage.
const parsed = parseAutopilotModelResponse({
  choices: [{
    message: {
      tool_calls: [{
        function: { name: 'autopilot_decision', arguments: JSON.stringify(activate) },
      }],
    },
  }],
  usage: { prompt_tokens: 4000, completion_tokens: 1000, prompt_tokens_details: { cached_tokens: 2000 } },
}, now);
assert.equal(parsed.decision?.strategyId, 'DONCHIAN_BREAKOUT');
assert.equal(parsed.promptTokens, 4000);
assert.equal(parsed.cachedTokens, 2000);
// Biaya keputusan normal ±$0,072 (2rb cached + 2rb input + 1rb output).
assert.ok(Math.abs(estimateAstraCostUsd(4000, 2000, 1000) - 0.072) < 1e-9);
// Tool call rusak = keputusan null.
assert.equal(parseAutopilotModelResponse({
  choices: [{ message: { tool_calls: [{ function: { name: 'autopilot_decision', arguments: '{rusak' } }] } }],
}, now).decision, null);

// Engine fallback: kategori cocok -> EA aktif; Range Rejection tidak dipilih sendiri.
const scan = {
  symbol: 'XAUUSD', regime: 'SIDEWAYS', regimeLabel: 'Sideways', direction: 'NETRAL',
  confidenceScore: 60, summary: '', suitableCategories: [{ category: 'Sideways', eaNames: [], reason: '' }],
  avoidCategories: [], sourceLabel: 'Yahoo',
};
const engineDecision = engineFallbackDecision(
  scan, { ...preset, categories: ['SIDEWAYS'] }, ['VWAP_REVERSION', 'RANGE_STOCHASTIC', 'GRID_MICRO']
);
assert.equal(engineDecision.action, 'hold');
const engineActivate = engineFallbackDecision(scan, { ...preset, categories: ['SIDEWAYS'] }, []);
assert.equal(engineActivate.action, 'activate');
assert.notEqual(engineActivate.strategyId, 'RANGE_REJECTION_SIDEWAYS');

// Id bot deterministik (idempoten).
assert.equal(autopilotBotId('DONCHIAN_BREAKOUT', 'XAUUSD'), 'autopilot-donchian_breakout-xauusd');

// Store persisten: simpan, baca ulang, pandangan bersama kedaluwarsa.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'autopilot-test-'));
const store = new AutopilotStore(dir);
const r1 = store.get('uid-1');
r1.enabled = true;
r1.quotaUsed = 5;
store.save(r1);
store.setSharedView({
  key: 'XAUUSD|2027-01-01-3', atMs: now,
  decision: activate, scanRegime: 'TRENDING_BULLISH', scanSourceLabel: 'Yahoo',
});
const store2 = new AutopilotStore(dir);
assert.equal(store2.get('uid-1').quotaUsed, 5);
assert.equal(store2.listEnabled().length, 1);
assert.ok(store2.getSharedView('XAUUSD|2027-01-01-3', 60_000, now + 1000));
assert.equal(store2.getSharedView('XAUUSD|2027-01-01-3', 60_000, now + 120_000), null);
fs.rmSync(dir, { recursive: true, force: true });

console.log('autopilot.test.mjs OK');
