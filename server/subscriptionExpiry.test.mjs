import assert from 'node:assert/strict';
import {
  evaluateSubscriptionExpiry,
  highestPlanId,
  normalizePlanId,
} from './subscriptionExpiry.ts';

// Pemetaan varian nama plan.
assert.equal(normalizePlanId('PRO'), 'PRO');
assert.equal(normalizePlanId('Pro Plan'), 'PRO');
assert.equal(normalizePlanId('PRO_PLAN'), 'PRO');
assert.equal(normalizePlanId('Advanced Plan'), 'ADVANCED');
assert.equal(normalizePlanId('BasicPlan'), 'BASIC');
assert.equal(normalizePlanId('PROMO'), null);
assert.equal(normalizePlanId(null), null);
assert.equal(highestPlanId(['BASIC', 'Pro Plan']), 'PRO');
assert.equal(highestPlanId(['ADVANCED', 'BASIC']), 'ADVANCED');
assert.equal(highestPlanId([null, undefined]), null);

const now = Date.UTC(2026, 11, 24);
const future = now + 23 * 86_400_000;

// Regresi bug 24 Des 2026: admin dengan profil Pro tidak boleh terbaca Basic.
assert.equal(
  evaluateSubscriptionExpiry({ planId: 'PRO', subscriptionExpiresAtMs: future }, now, true).planId,
  'PRO'
);
// Admin tanpa profil terbaca Pro (pemilik), bukan Basic.
assert.equal(evaluateSubscriptionExpiry(null, now, true).planId, 'PRO');
// Paket tertinggi dari field varian menang atas planId lama.
assert.equal(
  evaluateSubscriptionExpiry(
    { planId: 'BASIC', planName: 'Pro Plan', subscriptionExpiresAtMs: future },
    now,
    false
  ).planId,
  'PRO'
);
// Basic sungguhan tetap Basic, Advanced tetap Advanced.
assert.equal(
  evaluateSubscriptionExpiry({ planId: 'BasicPlan', subscriptionExpiresAtMs: future }, now, false)
    .planId,
  'BASIC'
);
assert.equal(
  evaluateSubscriptionExpiry({ planId: 'Advanced Plan', subscriptionExpiresAtMs: future }, now, false)
    .planId,
  'ADVANCED'
);
// Tanpa data bukan admin: Basic (terkunci), status UNKNOWN.
const unknown = evaluateSubscriptionExpiry(null, now, false);
assert.equal(unknown.planId, 'BASIC');
assert.equal(unknown.status, 'UNKNOWN');

console.log('subscriptionExpiry.test: semua lolos');
