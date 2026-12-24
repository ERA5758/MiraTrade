import assert from 'node:assert/strict';
import {
  normalizeWaNumber,
  maskWaNumber,
  encryptWaNumber,
  decryptWaNumber,
  hashWaCode,
  waCodeMatches,
  defaultWaPrefs,
  sanitizeWaPrefs,
  emptyWaRecord,
  publicWaSettings,
  canSendWaCode,
  waHourlyRemaining,
  shouldNotifyWa,
  WaMergeQueue,
  formatWaMessage,
  WA_MAX_PER_HOUR,
} from './waNotifications.ts';

// Normalisasi + penyamaran nomor.
assert.equal(normalizeWaNumber('0812-3456-7890'), '6281234567890');
assert.equal(normalizeWaNumber('+62 812 3456 7890'), '6281234567890');
assert.equal(normalizeWaNumber('81234567890'), '6281234567890');
assert.equal(normalizeWaNumber('12345'), null);
assert.equal(normalizeWaNumber(''), null);
assert.equal(maskWaNumber('6281234567890'), '6281••••••890');
assert.ok(!maskWaNumber('6281234567890').includes('345678'));

// Enkripsi nomor tujuan: bolak-balik benar, secret salah gagal, teks asli tidak tampil.
const enc = encryptWaNumber('6281234567890', 'secret-uji');
assert.equal(decryptWaNumber(enc, 'secret-uji'), '6281234567890');
assert.equal(decryptWaNumber(enc, 'secret-lain'), null);
assert.ok(!enc.includes('6281234567890'));

// Kode verifikasi: hash cocok hanya untuk kode+nomor+pengguna yang benar.
const hash = hashWaCode('uid1', '6281234567890', '123456');
assert.ok(waCodeMatches('uid1', '6281234567890', '123456', hash));
assert.ok(!waCodeMatches('uid1', '6281234567890', '654321', hash));
assert.ok(!waCodeMatches('uid2', '6281234567890', '123456', hash));

// Default mati + semua jenis menyala sebagai pilihan awal.
const rec = emptyWaRecord();
assert.equal(rec.enabled, false);
assert.equal(rec.verified, false);
assert.deepEqual(defaultWaPrefs(), {
  order_open: true,
  order_close: true,
  bot_error: true,
  margin_warning: true,
  subscription_expiring: true,
});
assert.equal(sanitizeWaPrefs({ order_open: false, asing: true }).order_open, false);
assert.equal(sanitizeWaPrefs(null).order_close, true);
assert.equal(publicWaSettings(null, true).enabled, false);

// Rate limit kode verifikasi 3/jam.
const now = Date.now();
rec.codeSentAtMs = [now - 1000, now - 2000, now - 3000];
assert.equal(canSendWaCode(rec, now), false);
rec.codeSentAtMs = [now - 61 * 60_000];
assert.equal(canSendWaCode(rec, now), true);

// Gerbang kirim: harus aktif+terverifikasi+jenis dipilih, anti-spam per jam, dedupe.
const active = {
  ...emptyWaRecord(),
  enabled: true,
  verified: true,
  numberEnc: enc,
  prefs: { ...defaultWaPrefs(), order_open: false },
};
assert.equal(shouldNotifyWa(active, 'order_close', 'k1', 60_000, now), true);
assert.equal(shouldNotifyWa(active, 'order_open', 'k2', 60_000, now), false);
assert.equal(shouldNotifyWa({ ...active, enabled: false }, 'order_close', 'k3', 0, now), false);
assert.equal(shouldNotifyWa({ ...active, verified: false }, 'order_close', 'k4', 0, now), false);
assert.equal(shouldNotifyWa(null, 'order_close', 'k5', 0, now), false);
const deduped = { ...active, lastEventKeys: { sama: now - 1000 } };
assert.equal(shouldNotifyWa(deduped, 'margin_warning', 'sama', 60_000, now), false);
assert.equal(shouldNotifyWa(deduped, 'margin_warning', 'sama', 500, now), true);
const flooded = { ...active, sentAtMs: Array.from({ length: WA_MAX_PER_HOUR }, () => now - 1000) };
assert.equal(waHourlyRemaining(flooded, now), 0);
assert.equal(shouldNotifyWa(flooded, 'order_close', 'k6', 0, now), false);

// Antrean gabung: beruntun jadi satu pesan, lewat jendela baru siap kirim.
const queue = new WaMergeQueue();
queue.enqueue('uid1', 'order_close', 'XAUUSD BUY +$1.00', now);
queue.enqueue('uid1', 'order_close', 'XAUUSD SELL -$0.50', now + 5000);
queue.enqueue('uid1', 'order_open', 'XAUUSD BUY dibuka', now + 5000);
assert.equal(queue.size, 2);
assert.equal(queue.drainReady(now + 10_000).length, 0);
const ready = queue.drainReady(now + 30_000);
assert.equal(ready.length, 2);
const closed = ready.find((m) => m.type === 'order_close');
assert.deepEqual(closed.lines, ['XAUUSD BUY +$1.00', 'XAUUSD SELL -$0.50']);
assert.ok(formatWaMessage('order_close', closed.lines).includes('Order tertutup'));

console.log('waNotifications.test.mjs: semua tes lolos');
