import assert from 'node:assert/strict';
import { callerFromFirebaseLookup, AUTH_REQUIRED_MESSAGE } from './firebaseCallerAuth.ts';

const ADMIN = 'de.madjor.ryo@gmail.com';

// Akun email/password belum terverifikasi: sah, bisa checkout upgrade Pro
// untuk uid-nya sendiri (kasus laporan pengguna 27 Des 2026).
const passwordUser = callerFromFirebaseLookup(
  { localId: 'uid-password', email: 'pelanggan@example.com', emailVerified: false },
  ADMIN
);
assert.equal(passwordUser.uid, 'uid-password');
assert.equal(passwordUser.emailVerified, false);
assert.equal(passwordUser.isAdmin, false);

// Akun Google terverifikasi tetap diterima.
const googleUser = callerFromFirebaseLookup(
  { localId: 'uid-google', email: 'pelanggan@gmail.com', emailVerified: true, displayName: 'Pelanggan' },
  ADMIN
);
assert.equal(googleUser.uid, 'uid-google');
assert.equal(googleUser.displayName, 'Pelanggan');

// Admin hanya bila email terverifikasi.
assert.equal(
  callerFromFirebaseLookup({ localId: 'uid-admin', email: ADMIN, emailVerified: true }, ADMIN).isAdmin,
  true
);
assert.equal(
  callerFromFirebaseLookup({ localId: 'uid-penyamar', email: ADMIN, emailVerified: false }, ADMIN).isAdmin,
  false,
  'email admin tanpa verifikasi tidak boleh jadi admin'
);

// Tanpa pengguna / token tidak sah / akun nonaktif tetap ditolak.
assert.equal(callerFromFirebaseLookup(null, ADMIN), null);
assert.equal(callerFromFirebaseLookup(undefined, ADMIN), null);
assert.equal(callerFromFirebaseLookup({ email: 'a@b.c', emailVerified: true }, ADMIN), null);
assert.equal(callerFromFirebaseLookup({ localId: 'uid-x', emailVerified: true }, ADMIN), null);
assert.equal(
  callerFromFirebaseLookup({ localId: 'uid-x', email: 'a@b.c', emailVerified: true, disabled: true }, ADMIN),
  null
);

// Pesan error Bahasa Indonesia, menyebut kedua metode masuk.
assert.match(AUTH_REQUIRED_MESSAGE, /Google atau email\/password/);
assert.doesNotMatch(AUTH_REQUIRED_MESSAGE, /Authentication required/);

console.log('firebaseCallerAuth: semua tes lolos');
