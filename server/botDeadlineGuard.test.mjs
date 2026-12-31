import assert from 'node:assert/strict';
import {
  isSerialComment,
  normalizeBotDeadlineRecord,
  serialPendingIds,
  serialPositionIds,
  cancelSerialPendingVerified,
} from './botDeadlineGuard.ts';

const NOW = Date.UTC(2026, 11, 31, 14, 2);
const rec = normalizeBotDeadlineRecord(
  { botId: 'b1', serial: 'BOT-007', name: 'EA', accountLogin: '12345', activeUntilMs: NOW + 3600_000, closeOnDeadline: true },
  NOW
);
assert.equal(rec.activeUntilMs, NOW + 3600_000);
assert.equal(rec.closeOnDeadline, true);
// Tanpa deadline = perilaku lama; serial sampah dikosongkan
assert.equal(normalizeBotDeadlineRecord({ botId: 'b1', serial: 'jahat' }, NOW).activeUntilMs, null);
assert.equal(normalizeBotDeadlineRecord({ botId: 'b1', serial: 'jahat' }, NOW).serial, '');
assert.equal(normalizeBotDeadlineRecord({}, NOW), null);

// Tutup posisi hanya milik seri bot itu; manual/bot lain selamat
const positions = [
  { id: '1', comment: 'MiraTrade-BOT-007' },
  { id: '2', comment: 'MiraTrade-BOT-008' },
  { id: '3', comment: '' },
  { id: '4' },
];
assert.deepEqual(serialPositionIds(positions, 'BOT-007'), ['1']);
assert.deepEqual(serialPendingIds(positions, 'BOT-008'), ['2']);
assert.equal(isSerialComment('MiraTrade-BOT-007', ''), false);

console.log('botDeadlineGuard.test.mjs OK');

// Komentar broker berubah kapitalisasi/sufiks tetap dikenali, seri lain tidak
assert.equal(isSerialComment('miratrade-bot-007 [tp]', 'BOT-007'), true);
assert.equal(isSerialComment('MiraTrade-BOT-0071', 'BOT-007'), false);

// Verifikasi bacaan ulang: DELETE ok tetapi pending masih ada = belum selesai
let refetchRows = [{ id: '9', comment: 'MiraTrade-BOT-007' }];
let r = await cancelSerialPendingVerified(refetchRows, 'BOT-007', async () => true, async () => refetchRows);
assert.equal(r.verified, false); assert.deepEqual(r.remainingIds, ['9']);
// Siklus berikut pending benar hilang = terverifikasi; idempoten tanpa pending
r = await cancelSerialPendingVerified(refetchRows, 'BOT-007', async () => true, async () => []);
assert.equal(r.verified, true);
r = await cancelSerialPendingVerified([], 'BOT-007', async () => true, async () => [{ id: '2', comment: 'MiraTrade-BOT-008' }]);
assert.equal(r.verified, true); assert.equal(r.attempted, 0);
// Bacaan ulang gagal = tidak diklaim selesai
r = await cancelSerialPendingVerified(refetchRows, 'BOT-007', async () => true, async () => null);
assert.equal(r.verified, false);
console.log('pending verified cancel OK');
