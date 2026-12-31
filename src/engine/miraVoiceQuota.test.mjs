import assert from 'node:assert/strict';
import {
  applyMiraVoiceCharge,
  currentMiraVoiceUsage,
  decideMiraVoiceCharge,
  miraVoiceMonthKey,
  miraVoiceQuotaForPlan,
  miraVoiceQuotaState,
  noteMiraVoiceSegment,
} from './miraVoiceQuota.ts';

// Kuota per paket keputusan pengguna.
assert.equal(miraVoiceQuotaForPlan('BASIC'), 20);
assert.equal(miraVoiceQuotaForPlan('ADVANCED'), 200);
assert.equal(miraVoiceQuotaForPlan('PRO'), 1000);
assert.equal(miraVoiceQuotaForPlan('tidak-dikenal'), 20);

// Bulan kuota mengikuti WIB: 31 Des 2026 17.30 UTC = 1 Jan 2027 00.30 WIB.
assert.equal(miraVoiceMonthKey(Date.UTC(2026, 11, 31, 17, 30)), '2027-01');
assert.equal(miraVoiceMonthKey(Date.UTC(2026, 11, 31, 16, 30)), '2026-12');

const now = Date.UTC(2026, 11, 15, 5, 0); // 15 Des 12.00 WIB
let usage = currentMiraVoiceUsage(null, now);
assert.deepEqual(
  (({ quota, used, remaining, exhausted }) => ({ quota, used, remaining, exhausted }))(
    miraVoiceQuotaState('BASIC', usage, now),
  ),
  { quota: 20, used: 0, remaining: 20, exhausted: false },
);

// Penjelasan baru memotong 1; segmen lanjutannya tidak memotong lagi.
assert.equal(
  decideMiraVoiceCharge({ planId: 'BASIC', record: usage, explanationId: 'exp-1', cacheHit: false, nowMs: now }).action,
  'charge',
);
usage = applyMiraVoiceCharge(usage, 'exp-1', now);
assert.equal(miraVoiceQuotaState('BASIC', usage, now).remaining, 19);
assert.equal(
  decideMiraVoiceCharge({ planId: 'BASIC', record: usage, explanationId: 'exp-1', cacheHit: false, nowMs: now }).action,
  'already-counted',
);
usage = noteMiraVoiceSegment(usage, 'exp-1', now);
assert.equal(usage.used, 1);

// Cache penjelasan sama: tidak dibuat ulang, tidak potong, walau kuota habis.
const exhaustedUsage = { month: usage.month, used: 20, explanations: {} };
assert.equal(miraVoiceQuotaState('BASIC', exhaustedUsage, now).exhausted, true);
assert.equal(
  decideMiraVoiceCharge({ planId: 'BASIC', record: exhaustedUsage, explanationId: 'exp-2', cacheHit: true, nowMs: now }).action,
  'cache',
);
assert.equal(
  decideMiraVoiceCharge({ planId: 'BASIC', record: exhaustedUsage, explanationId: 'exp-2', cacheHit: false, nowMs: now }).action,
  'exhausted',
);
// Paket lebih tinggi pada pemakaian sama masih punya sisa.
assert.equal(miraVoiceQuotaState('ADVANCED', exhaustedUsage, now).remaining, 180);
assert.equal(miraVoiceQuotaState('PRO', exhaustedUsage, now).remaining, 980);

// Ganti bulan WIB: pemakaian mulai nol lagi.
const nextMonth = Date.UTC(2026, 11, 31, 17, 30);
assert.equal(currentMiraVoiceUsage(exhaustedUsage, nextMonth).used, 0);
assert.equal(miraVoiceQuotaState('BASIC', exhaustedUsage, nextMonth).remaining, 20);

console.log('miraVoiceQuota.test.mjs OK');
