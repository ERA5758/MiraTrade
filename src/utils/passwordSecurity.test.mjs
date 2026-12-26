import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MIN_PASSWORD_LENGTH,
  authErrorCode,
  authErrorMessage,
  getLoginMethods,
  isValidEmail,
  loginMethodsLabel,
  validateNewPassword,
} from './passwordSecurity.ts';

test('metode masuk dibaca jujur dari providerData', () => {
  assert.deepEqual(getLoginMethods(['google.com']), {
    hasGoogle: true,
    hasPassword: false,
    otherProviderIds: [],
  });
  assert.deepEqual(getLoginMethods(['password']), {
    hasGoogle: false,
    hasPassword: true,
    otherProviderIds: [],
  });
  const both = getLoginMethods(['google.com', 'password']);
  assert.equal(both.hasGoogle, true);
  assert.equal(both.hasPassword, true);
  assert.equal(loginMethodsLabel(both, true), 'Google + Email/password');
  assert.equal(loginMethodsLabel(getLoginMethods(['google.com']), true), 'Google');
  assert.equal(
    loginMethodsLabel(getLoginMethods(['password']), true),
    'Email + password'
  );
  assert.deepEqual(getLoginMethods([null, undefined, '']), {
    hasGoogle: false,
    hasPassword: false,
    otherProviderIds: [],
  });
  assert.deepEqual(getLoginMethods(['anonymous']).otherProviderIds, ['anonymous']);
});

test('validasi password baru: min 8, konfirmasi sama, beda dari lama', () => {
  assert.equal(MIN_PASSWORD_LENGTH, 8);
  assert.match(validateNewPassword('', '', true), /Isi password baru/);
  assert.match(validateNewPassword('pendek', 'pendek', true), /minimal 8/);
  assert.match(
    validateNewPassword('cukup-panjang', '', true),
    /konfirmasi/i
  );
  assert.match(
    validateNewPassword('cukup-panjang', 'beda-sekali', true),
    /tidak sama/
  );
  assert.match(
    validateNewPassword('password-lama', 'password-lama', true, 'password-lama'),
    /berbeda dari password lama/
  );
  assert.equal(validateNewPassword('cukup-panjang', 'cukup-panjang', true), null);
  assert.equal(
    validateNewPassword('baru-sekali', 'baru-sekali', true, 'password-lama'),
    null
  );
});

test('pesan galat bahasa manusia, tanpa kode mentah Firebase', () => {
  const codes = [
    'auth/wrong-password',
    'auth/invalid-credential',
    'auth/weak-password',
    'auth/requires-recent-login',
    'auth/popup-closed-by-user',
    'auth/popup-blocked',
    'auth/user-mismatch',
    'auth/credential-already-in-use',
    'auth/email-already-in-use',
    'auth/provider-already-linked',
    'auth/operation-not-allowed',
    'auth/network-request-failed',
    'auth/too-many-requests',
    'auth/tidak-dikenal',
    '',
  ];
  for (const code of codes) {
    const msg = authErrorMessage(code, true);
    assert.ok(msg.length > 10, code);
    assert.ok(!msg.includes('auth/'), `kode mentah bocor: ${code}`);
    assert.ok(!/Firebase/i.test(msg), `nama Firebase bocor: ${code}`);
  }
  assert.match(authErrorMessage('auth/popup-closed-by-user', true), /dibatalkan/);
  assert.match(authErrorMessage('auth/operation-not-allowed', true), /belum diaktifkan/);
});

test('authErrorCode + isValidEmail', () => {
  assert.equal(authErrorCode({ code: 'auth/weak-password' }), 'auth/weak-password');
  assert.equal(authErrorCode(new Error('x')), '');
  assert.equal(authErrorCode(null), '');
  assert.equal(isValidEmail('nama@email.com'), true);
  assert.equal(isValidEmail(' nama@email.co.id '), true);
  assert.equal(isValidEmail('bukan-email'), false);
  assert.equal(isValidEmail('a@b'), false);
  assert.equal(isValidEmail(''), false);
});
