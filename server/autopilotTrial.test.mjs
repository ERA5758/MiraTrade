import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AUTOPILOT_TRIAL_DECISIONS,
  AUTOPILOT_TRIAL_SLOTS_PER_MONTH,
  AutopilotStore,
  autopilotAccess,
  autopilotQuotaPacing,
  autopilotTrialEndReason,
  emptyAutopilotRecord,
  evaluateAutopilotRiskGate,
  sanitizeAutopilotRealPreset,
} from './autopilot.ts';
import { answerFeatureQuestion, buildFeatureKnowledge, FEATURE_FACTS } from './featureFacts.ts';

// Trial Advanced Mira Autopilot termasuk Real (mockup animasi
// disetujui pengguna 2 Jan 2027): 50 slot/bulan, 7 hari, 30 keputusan.

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ap-trial-'));
const store = new AutopilotStore(dir);
const jan2 = Date.UTC(2027, 0, 2, 13, 0); // 20.00 WIB

// Klaim pertama lolos, slot berkurang, sekali per akun selamanya.
const first = store.claimTrial('user-a', jan2);
assert.equal(first.ok, true);
assert.equal(first.record.trial.quotaUsed, 0);
assert.equal(first.record.trial.expiresAtMs - jan2, 7 * 24 * 3_600_000);
assert.equal(store.trialSlotsRemaining(jan2), AUTOPILOT_TRIAL_SLOTS_PER_MONTH - 1);
const again = store.claimTrial('user-a', jan2 + 1000);
assert.equal(again.ok, false);
assert.equal(again.code, 'already_claimed');
assert.equal(store.trialSlotsRemaining(jan2), AUTOPILOT_TRIAL_SLOTS_PER_MONTH - 1);

// Race slot terakhir: isi sampai 49, dua klaim "bersamaan" (sinkron
// berurutan dalam satu proses) hanya satu yang lolos slot ke-50.
for (let i = 0; i < 48; i += 1) assert.equal(store.claimTrial(`user-${i}`, jan2).ok, true);
assert.equal(store.trialSlotsRemaining(jan2), 1);
const race1 = store.claimTrial('race-1', jan2);
const race2 = store.claimTrial('race-2', jan2);
assert.equal(race1.ok, true);
assert.equal(race2.ok, false);
assert.equal(race2.code, 'slots_full');
assert.equal(store.trialSlotsUsed('2027-01'), 50);
// Klaim gagal tidak mengurangi slot bulan berikutnya.
const feb = Date.UTC(2027, 1, 1, 1, 0);
assert.equal(store.trialSlotsRemaining(feb), 50);
assert.equal(store.claimTrial('race-2', feb).ok, true);
// Tetapi yang sudah pernah klaim tetap tidak bisa klaim lagi.
assert.equal(store.claimTrial('user-a', feb).code, 'already_claimed');

// Akses: Advanced trial aktif, Basic tidak, Pro menang kuota 120.
const rec = emptyAutopilotRecord('x', jan2);
rec.trial = { claimedAtMs: jan2, expiresAtMs: jan2 + 7 * 24 * 3_600_000, slotMonth: '2027-01', quotaUsed: 5 };
let access = autopilotAccess(rec, 'ADVANCED', false, jan2 + 1000);
assert.equal(access.kind, 'trial');
assert.equal(access.quotaTotal, AUTOPILOT_TRIAL_DECISIONS);
assert.equal(access.quotaRemaining, 25);
assert.equal(access.trialDaysLeft, 7);
assert.equal(autopilotAccess(rec, 'BASIC', false, jan2).active, false);
assert.equal(autopilotAccess(rec, 'ADVANCED', true, jan2).active, false);
access = autopilotAccess(rec, 'PRO', false, jan2 + 1000);
assert.equal(access.kind, 'pro');
assert.equal(access.quotaTotal, 120);
assert.equal(access.trialActive, false);

// Alasan berakhir: upgrade, kedaluwarsa, kuota habis, paket berakhir.
assert.equal(autopilotTrialEndReason(rec, 'PRO', false, jan2), 'upgraded_pro');
assert.equal(autopilotTrialEndReason(rec, 'ADVANCED', false, jan2 + 7 * 24 * 3_600_000), 'expired');
rec.trial.quotaUsed = AUTOPILOT_TRIAL_DECISIONS;
assert.equal(autopilotTrialEndReason(rec, 'ADVANCED', false, jan2), 'quota_exhausted');
rec.trial.quotaUsed = 0;
assert.equal(autopilotTrialEndReason(rec, 'ADVANCED', true, jan2), 'plan_ended');
assert.equal(autopilotTrialEndReason(rec, 'BASIC', false, jan2), 'plan_ended');
assert.equal(autopilotTrialEndReason(rec, 'ADVANCED', false, jan2), null);

// Pacing trial: 30/7 hari, anggaran harian dari sisa/sisa hari trial.
const pacing = autopilotQuotaPacing({
  quotaRemaining: 30, usedToday: 0, nowMs: jan2, trialDaysLeft: 7, trialQuotaTotal: 30,
});
assert.equal(pacing.dailyBudget, 5);
assert.equal(pacing.daysLeftInMonth, 7);
assert.match(pacing.note, /trial 30 keputusan\/7 hari/);

// Risk gate trial Real: cap 2 posisi apa pun preset + batas rugi wajib.
const preset = sanitizeAutopilotRealPreset({
  symbol: 'BTCUSD', pairMode: 'manual', symbols: ['BTCUSD'],
  maxLot: 0.01, maxPositions: 10, categories: ['SIDEWAYS'],
  pattern: 'optimal', patternChosen: true,
});
const gateBase = {
  planId: 'ADVANCED', planExpired: false, mode: 'real', enabled: true,
  demoVerified: true, realVerified: true, realConsent: true,
  realPresetConfigured: true, preset, nowMs: jan2,
  openDemoPositions: 0, runningDemoBots: 0, guardLocked: false,
  alreadyRunningSameBot: false, activationScore: 90, scanRegime: 'SIDEWAYS',
  decision: { action: 'activate', strategyId: 'RANGE_STOCHASTIC', symbol: 'BTCUSD', reason: 'uji' },
  trialActive: true, dailyLossLimit: 50000, openRealPositions: 1,
};
assert.equal(evaluateAutopilotRiskGate(gateBase).pass, true);
const capped = evaluateAutopilotRiskGate({ ...gateBase, openRealPositions: 2 });
assert.equal(capped.pass, false);
assert.match(capped.reasons.join(' '), /trial Advanced maks 2/);
const noLoss = evaluateAutopilotRiskGate({ ...gateBase, dailyLossLimit: 0 });
assert.equal(noLoss.pass, false);
assert.match(noLoss.reasons.join(' '), /batas rugi harian/);
// Tanpa trial, Advanced tetap ditolak gerbang paket.
const noTrial = evaluateAutopilotRiskGate({ ...gateBase, trialActive: false });
assert.equal(noTrial.pass, false);
assert.match(noTrial.reasons.join(' '), /paket Pro aktif atau trial Advanced/);

// Pengetahuan chat dari konstanta trial.
assert.equal(FEATURE_FACTS.trialSlotsPerMonth, 50);
assert.match(buildFeatureKnowledge(), /TRIAL ADVANCED Mira Autopilot/);
assert.match(answerFeatureQuestion('advanced bisa autopilot?') || '', /50 slot/);
assert.match(answerFeatureQuestion('klaim uji coba autopilot gimana') || '', /30 keputusan/);

const admin = store.adminTrialSummary(jan2);
assert.equal(admin.slotsUsedThisMonth, 50);
assert.equal(admin.slotsRemaining, 0);
assert.ok(admin.trialActive >= 50);
fs.rmSync(dir, { recursive: true, force: true });
console.log('autopilotTrial ok');
