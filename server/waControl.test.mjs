// Tes mock kendali EA lewat WA tahap 1-2 + OTP nomor pemilik.
// Jalankan: node --experimental-strip-types server/waControl.test.mjs
import assert from 'node:assert/strict';
import {
  parseWaControlCommand,
  waControlConfirmState,
  waControlOtpCanSend,
  waControlOtpCheckState,
  formatWaMoney,
  WA_CONTROL_OTP_TTL_MS,
} from './waControl.ts';

// Chat biasa bukan perintah kendali EA; sapaan/menu adalah menu
// pemilik (webhook hanya menangani nomor pemilik terverifikasi,
// pelanggan biasa handled=false lalu AI CS bisnis menjawab).
assert.equal(parseWaControlCommand('status pesanan saya'), null);
assert.deepEqual(parseWaControlCommand('halo kak'), { kind: 'owner_menu' });
assert.deepEqual(parseWaControlCommand('Halo'), { kind: 'owner_menu' });
assert.deepEqual(parseWaControlCommand('menu'), { kind: 'owner_menu' });
assert.deepEqual(parseWaControlCommand('menu pemilik'), { kind: 'owner_menu' });
assert.equal(parseWaControlCommand('menu bisnis'), null);
assert.equal(parseWaControlCommand('halo, harga paket berapa?'), null);
assert.equal(parseWaControlCommand(''), null);

// Tahap 1 baca.
assert.deepEqual(parseWaControlCommand('EA status'), { kind: 'status' });
assert.deepEqual(parseWaControlCommand('ea saldo'), { kind: 'balance' });
assert.deepEqual(parseWaControlCommand('EA posisi'), { kind: 'positions' });
assert.deepEqual(parseWaControlCommand('EA scan'), { kind: 'scan', symbol: 'XAUUSD' });
assert.deepEqual(parseWaControlCommand('EA scan btcusd'), { kind: 'scan', symbol: 'BTCUSD' });
assert.deepEqual(parseWaControlCommand('EA scan XXXYYY'), { kind: 'scan', symbol: 'XAUUSD' });
assert.deepEqual(parseWaControlCommand('EA'), { kind: 'help' });

// Tahap 2 kendali aman.
assert.deepEqual(parseWaControlCommand('EA matikan Donchian'), { kind: 'stop_one', target: 'Donchian' });
assert.deepEqual(parseWaControlCommand('EA matikan BOT-015'), { kind: 'stop_one', target: 'BOT-015' });
assert.deepEqual(parseWaControlCommand('EA matikan semua'), { kind: 'stop_all_request' });
assert.deepEqual(parseWaControlCommand('EA hapus pending'), { kind: 'cancel_pending', target: '' });
assert.deepEqual(parseWaControlCommand('EA hapus pending BOT-015'), { kind: 'cancel_pending', target: 'BOT-015' });
assert.deepEqual(parseWaControlCommand('YA'), { kind: 'confirm_yes' });
assert.deepEqual(parseWaControlCommand('batal'), { kind: 'confirm_no' });

// Tahap 3 belum dibuka: aktifkan ditolak eksplisit, bukan unknown.
assert.deepEqual(parseWaControlCommand('EA aktifkan Donchian'), { kind: 'activate_refused' });
assert.deepEqual(parseWaControlCommand('EA nyalakan semua'), { kind: 'activate_refused' });
assert.deepEqual(parseWaControlCommand('EA blabla'), { kind: 'unknown' });

// Konfirmasi matikan semua kedaluwarsa 5 menit.
const now = 1_800_000_000_000;
assert.equal(waControlConfirmState(null, now), 'none');
assert.equal(waControlConfirmState({ action: 'stop_all', expiresAtMs: now + 1000 }, now), 'waiting');
assert.equal(waControlConfirmState({ action: 'stop_all', expiresAtMs: now - 1 }, now), 'expired');

// OTP: batas kirim 3/jam, kedaluwarsa, batas percobaan 5.
assert.equal(waControlOtpCanSend([], now), true);
assert.equal(waControlOtpCanSend([now - 1000, now - 2000, now - 3000], now), false);
assert.equal(waControlOtpCanSend([now - 61 * 60_000, now - 62 * 60_000, now - 63 * 60_000], now), true);
assert.deepEqual(
  waControlOtpCheckState({ hasPending: false, matches: true, now }),
  { ok: false, reason: 'none', attemptsLeft: 0 }
);
assert.equal(
  waControlOtpCheckState({ hasPending: true, expiresAtMs: now - 1, attempts: 0, matches: true, now }).reason,
  'expired'
);
assert.equal(
  waControlOtpCheckState({ hasPending: true, expiresAtMs: now + WA_CONTROL_OTP_TTL_MS, attempts: 5, matches: true, now }).reason,
  'too_many'
);
assert.deepEqual(
  waControlOtpCheckState({ hasPending: true, expiresAtMs: now + WA_CONTROL_OTP_TTL_MS, attempts: 1, matches: false, now }),
  { ok: false, reason: 'mismatch', attemptsLeft: 3 }
);
assert.deepEqual(
  waControlOtpCheckState({ hasPending: true, expiresAtMs: now + WA_CONTROL_OTP_TTL_MS, attempts: 0, matches: true, now }),
  { ok: true }
);

assert.equal(formatWaMoney(476699, 'IDR'), 'Rp476.699');
assert.equal(formatWaMoney(-1234.5, 'USD'), '-$1,234.50');

console.log('waControl.test.mjs: semua lulus');
