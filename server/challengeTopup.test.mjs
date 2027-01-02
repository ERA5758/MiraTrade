import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  AUTOPILOT_TOPUP_PACKAGES,
  autopilotAccess,
  autopilotTopupPackage,
  autopilotTrialEndReason,
  chargeAutopilotQuota,
  creditAutopilotTopup,
  emptyAutopilotRecord,
} from './autopilot.ts';
import {
  createPendingChallengeRecord,
  evaluatePendingDeposit,
  quotaRemaining,
} from './challenge.ts';
import { answerFeatureQuestion, buildFeatureKnowledge } from './featureFacts.ts';

// Perbaikan status Challenge + Top Up Autopilot (screenshot pengguna
// 2 Jan 2027 21.20 WIB: saldo Rp476.883, target Rp500.000).

const jan2 = Date.UTC(2027, 0, 2, 14, 18); // 21.18 WIB

// --- Challenge: kekurangan persis + aktivasi + kedaluwarsa ---
const pending = createPendingChallengeRecord({
  uid: 'u1', accountLogin: '123', currency: 'IDR',
  balance: 476883, isReal: true, registeredAtMs: jan2,
});
assert.equal(500000 - pending.lastBalance, 23117);
let ev = evaluatePendingDeposit(pending, { nowMs: jan2 + 60_000, balance: 476883 });
assert.equal(ev.status, 'PENDING_DEPOSIT');
assert.equal(ev.record.lastBalance, 476883);
ev = evaluatePendingDeposit(pending, { nowMs: jan2 + 120_000, balance: 500000 });
assert.equal(ev.status, 'ACTIVE');
assert.equal(ev.record.initialBalance, 500000);
assert.ok(ev.record.freeAdvancedUntilMs > jan2);
ev = evaluatePendingDeposit(pending, { nowMs: jan2 + 3 * 86_400_000 + 1, balance: 476883 });
assert.equal(ev.status, 'EXPIRED');
assert.equal(quotaRemaining([ev.record]), 50); // kuota lepas
assert.equal(quotaRemaining([pending]), 49); // terikat selama menunggu
// Saldo belum terbaca sebelum batas: tetap menunggu, tidak ditebak.
ev = evaluatePendingDeposit(pending, { nowMs: jan2 + 60_000, balance: null });
assert.equal(ev.status, 'PENDING_DEPOSIT');

// Panel/server memuat kekurangan, ekuitas/floating, cek terakhir,
// recheck + cancel, avatar tidak menimpa (padding), kartu tak terpotong.
const panel = fs.readFileSync(new URL('../src/components/ChallengePanel.tsx', import.meta.url), 'utf8');
for (const s of ['Kekurangan persis', 'Ekuitas terbaca', 'Floating P/L', 'Dicek terakhir',
  '/api/challenge/recheck', '/api/challenge/cancel-pending', 'pr-16', 'break-words',
  'Catatan superadmin']) {
  assert.ok(panel.includes(s), `panel challenge memuat ${s}`);
}
assert.ok(!panel.includes('truncate ${valueClass}'));
const server = fs.readFileSync(new URL('../server.ts', import.meta.url), 'utf8');
for (const s of ["app.post('/api/challenge/recheck'", "app.post('/api/challenge/cancel-pending'",
  'shortfall:', 'lastCheckedAtMs', 'balanceUnreadable']) {
  assert.ok(server.includes(s), `server memuat ${s}`);
}

// --- Top Up: paket + harga ---
assert.deepEqual(AUTOPILOT_TOPUP_PACKAGES.map((p) => [p.decisions, p.priceIdr]),
  [[30, 79000], [60, 149000], [120, 249000]]);
assert.deepEqual(AUTOPILOT_TOPUP_PACKAGES.map((p) => [p.decisions, p.priceUsd]),
  [[30, 5], [60, 9], [120, 15]], 'harga top up USD dikunci pengguna $5/$9/$15');
assert.equal(autopilotTopupPackage(60).priceIdr, 149000);
assert.equal(autopilotTopupPackage(45), null);

// Kredit idempoten: invoice sama dua kali = sekali.
const rec = emptyAutopilotRecord('pro1', jan2);
assert.equal(creditAutopilotTopup(rec, { invoiceId: 'inv-1', decisions: 60, amountIdr: 149000, paidAtMs: jan2 }), true);
assert.equal(rec.topupBalance, 60);
assert.equal(creditAutopilotTopup(rec, { invoiceId: 'inv-1', decisions: 60, amountIdr: 149000, paidAtMs: jan2 }), false);
assert.equal(rec.topupBalance, 60);
assert.equal(rec.topupHistory.length, 1);

// Kredit top up USDT: idempoten per invoice, riwayat mencatat USD.
const urec = emptyAutopilotRecord('pro-usdt', jan2);
assert.equal(creditAutopilotTopup(urec, { invoiceId: 'usdt-topup-1', decisions: 60, amountIdr: 0, amountUsd: 9, paymentMethod: 'USDT_BEP20', paidAtMs: jan2 }), true);
assert.equal(urec.topupBalance, 60);
assert.equal(creditAutopilotTopup(urec, { invoiceId: 'usdt-topup-1', decisions: 60, amountIdr: 0, amountUsd: 9, paymentMethod: 'USDT_BEP20', paidAtMs: jan2 }), false);
assert.equal(urec.topupBalance, 60);
assert.equal(urec.topupHistory[0].amountUsd, 9);
assert.equal(urec.topupHistory[0].paymentMethod, 'USDT_BEP20');

// Urutan potong Pro: termasuk 120 dulu, top-up sesudahnya.
rec.quotaUsed = 119;
let access = autopilotAccess(rec, 'PRO', false, jan2);
assert.equal(access.includedRemaining, 1);
assert.equal(access.topupRemaining, 60);
assert.equal(access.quotaRemaining, 61);
assert.equal(chargeAutopilotQuota(rec, 'pro', jan2), 'included');
assert.equal(rec.topupBalance, 60);
assert.equal(chargeAutopilotQuota(rec, 'pro', jan2), 'topup');
assert.equal(rec.topupBalance, 59);
// Bulan berganti: termasuk pulih, top-up tidak kedaluwarsa.
const feb = Date.UTC(2027, 1, 2, 1, 0);
access = autopilotAccess(rec, 'PRO', false, feb);
assert.equal(access.includedRemaining, 120);
assert.equal(access.topupRemaining, 59);

// Trial: kuota trial habis + top-up = trial jalan lagi dalam 7 hari.
const trec = emptyAutopilotRecord('adv1', jan2);
trec.trial = {
  claimedAtMs: jan2, expiresAtMs: jan2 + 7 * 86_400_000,
  slotMonth: '2027-01', quotaUsed: 30,
  endedAtMs: jan2 + 1000, endReason: 'quota_exhausted',
};
assert.equal(autopilotAccess(trec, 'ADVANCED', false, jan2 + 2000).active, false);
assert.equal(creditAutopilotTopup(trec, { invoiceId: 'inv-2', decisions: 30, amountIdr: 79000, paidAtMs: jan2 + 3000 }), true);
access = autopilotAccess(trec, 'ADVANCED', false, jan2 + 4000);
assert.equal(access.kind, 'trial');
assert.equal(access.active, true);
assert.equal(access.quotaRemaining, 30);
assert.equal(autopilotTrialEndReason(trec, 'ADVANCED', false, jan2 + 4000), null);
assert.equal(chargeAutopilotQuota(trec, 'trial', jan2 + 5000), 'topup');
assert.equal(trec.topupBalance, 29);
// Lewat 7 hari top-up tidak menghidupkan trial.
assert.equal(autopilotAccess(trec, 'ADVANCED', false, jan2 + 8 * 86_400_000).active, false);

// Checkout/credit hooks server + UI top-up.
for (const s of ["app.get('/api/autopilot/topup'", "app.post('/api/autopilot/topup/checkout'",
  'applyAutopilotTopupInvoice', "kind: 'autopilot_topup'", 'TOPUP_NOT_ELIGIBLE']) {
  assert.ok(server.includes(s), `server memuat ${s}`);
}
const chat = fs.readFileSync(new URL('../src/components/MiraAssistantView.tsx', import.meta.url), 'utf8');
for (const s of ['Top Up Mira Autopilot', 'buyAutopilotTopup', 'Kuota Astra Habis',
  'Riwayat top-up', 'tidak kedaluwarsa akhir bulan']) {
  assert.ok(chat.includes(s), `chat memuat ${s}`);
}
assert.ok(!chat.includes('jalur top-up menyusul'));

// Pengetahuan chat dari konstanta paket.
const knowledge = buildFeatureKnowledge();
assert.ok(knowledge.includes('TOP UP MIRA AUTOPILOT'));
assert.ok(knowledge.includes('30 keputusan Rp79.000'));
assert.ok(knowledge.includes('120 keputusan Rp249.000'));
const answer = answerFeatureQuestion('top up kuota autopilot berapa?');
assert.ok(answer && answer.includes('60 keputusan Astra Rp149.000'));

console.log('challengeTopup: ok');
