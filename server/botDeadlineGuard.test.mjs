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


// Stop manual/kill-switch/deadline: hanya pending seri bot itu
// dihapus, manual dan bot lain selamat, verifikasi baca ulang.
assert.equal(isSerialComment('miratrade-bot-015 [tp]', 'BOT-015'), true);
assert.equal(isSerialComment('MiraTrade-BOT-0150', 'BOT-015'), false);
assert.equal(isSerialComment('manual BOT-014', 'BOT-015'), false);
{
  let pending = [
    { id: 'p1', comment: 'MiraTrade-BOT-015' },
    { id: 'p2', comment: 'MiraTrade-BOT-014' },
    { id: 'p3', comment: '' },
    { id: 'p4', comment: 'miratrade-bot-015 [tp]' },
  ];
  const deleted = [];
  const r = await cancelSerialPendingVerified(pending, 'BOT-015',
    async (id) => { deleted.push(id); pending = pending.filter((o) => o.id !== id); return true; },
    async () => pending);
  assert.deepEqual(deleted, ['p1', 'p4']);
  assert.equal(r.attempted, 2);
  assert.equal(r.verified, true);
  assert.deepEqual(pending.map((o) => o.id), ['p2', 'p3']);
}
{
  // DELETE mengaku ok tetapi pending masih ada = belum selesai
  const pending = [{ id: 'p1', comment: 'MiraTrade-BOT-015' }];
  const r = await cancelSerialPendingVerified(pending, 'BOT-015',
    async () => true, async () => pending);
  assert.equal(r.verified, false);
  assert.deepEqual(r.remainingIds, ['p1']);
}
{
  // Bacaan ulang gagal = tidak diklaim selesai; tanpa pending = verified
  const r1 = await cancelSerialPendingVerified(
    [{ id: 'p1', comment: 'MiraTrade-BOT-015' }], 'BOT-015',
    async () => true, async () => null);
  assert.equal(r1.verified, false);
  const r2 = await cancelSerialPendingVerified([], 'BOT-015',
    async () => true, async () => []);
  assert.equal(r2.verified, true);
  assert.equal(r2.attempted, 0);
}

console.log('botDeadlineGuard.test.mjs OK');
