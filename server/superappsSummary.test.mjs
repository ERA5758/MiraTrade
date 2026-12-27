// Uji unit ringkasan SuperApps MiraTrade (tanpa data asli/Firebase).
// Jalankan: node --experimental-strip-types server/superappsSummary.test.mjs
import assert from 'node:assert/strict';
import {
  checkSuperappsSecret,
  profileFromFirestoreFields,
  readServiceAccountConfig,
  summarizeMiratradeProfiles,
} from './superappsSummary.ts';

// --- Auth: env kosong = disabled (503), salah/hilang = unauthorized
// (401), benar = ok. Panjang berbeda tidak boleh lolos.
assert.equal(checkSuperappsSecret('apa pun', ''), 'disabled');
assert.equal(checkSuperappsSecret('apa pun', undefined), 'disabled');
assert.equal(checkSuperappsSecret(null, 'rahasia-uji'), 'unauthorized');
assert.equal(checkSuperappsSecret('', 'rahasia-uji'), 'unauthorized');
assert.equal(checkSuperappsSecret('salah', 'rahasia-uji'), 'unauthorized');
assert.equal(checkSuperappsSecret('rahasia-uji-lebih-panjang', 'rahasia-uji'), 'unauthorized');
assert.equal(checkSuperappsSecret('rahasia-uji', 'rahasia-uji'), 'ok');

// --- Konfigurasi service account: dua bentuk env diterima, yang
// tidak lengkap ditolak (endpoint lalu 503 jujur).
assert.equal(readServiceAccountConfig({}), null);
assert.equal(readServiceAccountConfig({ FIREBASE_PROJECT_ID: 'x' }), null);
assert.deepEqual(
  readServiceAccountConfig({
    FIREBASE_PROJECT_ID: 'proj',
    FIREBASE_CLIENT_EMAIL: 'sa@proj.iam.gserviceaccount.com',
    FIREBASE_PRIVATE_KEY: 'baris1\\nbaris2',
  }),
  {
    projectId: 'proj',
    clientEmail: 'sa@proj.iam.gserviceaccount.com',
    privateKey: 'baris1\nbaris2',
  },
);
assert.equal(
  readServiceAccountConfig({ FIREBASE_SERVICE_ACCOUNT_JSON: '{bukan json' }),
  null,
);

// --- Parsing fields REST: hanya field paket/masa berlaku.
const parsed = profileFromFirestoreFields({
  planId: { stringValue: 'ADVANCED' },
  subscriptionExpiresAtMs: { integerValue: '1798761600000' },
  email: { stringValue: 'tidak-boleh-ikut@contoh.id' },
  demoBalance: { doubleValue: 10000 },
});
assert.equal(parsed.planId, 'ADVANCED');
assert.equal(parsed.subscriptionExpiresAtMs, 1798761600000);
assert.equal('email' in parsed, false);
assert.equal('demoBalance' in parsed, false);

// --- Agregasi memakai aturan evaluateSubscriptionExpiry yang sama.
const now = Date.UTC(2026, 11, 27, 8, 0, 0);
const inDays = (d) => now + d * 86400000;
const profiles = [
  { planId: 'PRO', subscriptionExpiresAtMs: inDays(20) },
  { planId: 'ADVANCED', subscriptionExpiresAtMs: inDays(3) }, // expiringSoon
  { planId: 'BASIC', basicPromoUsedAtMs: inDays(-1), subscriptionExpiresAtMs: inDays(29) },
  { planId: 'BASIC' }, // belum pernah live -> PENDING_LIVE = trial
  { planId: 'PRO', subscriptionExpiresAtMs: inDays(-2) }, // kedaluwarsa
];
const summary = summarizeMiratradeProfiles(profiles, now);
assert.equal(summary.app, 'miratrade');
assert.equal(summary.generatedAt, new Date(now).toISOString());
assert.deepEqual(summary.counts, {
  users: 5,
  activeSubscriptions: 3,
  trials: 1,
  expiringSoon: 1,
});
assert.deepEqual(summary.extra, {
  byPlan: { basic: 1, advanced: 1, pro: 1 },
  expired: 1,
  pendingLive: 1,
  unknown: 0,
});

// Kosong = semua nol, bukan mengarang angka.
assert.deepEqual(summarizeMiratradeProfiles([], now).counts, {
  users: 0, activeSubscriptions: 0, trials: 0, expiringSoon: 0,
});

console.log('superappsSummary.test miratrade: lulus');
