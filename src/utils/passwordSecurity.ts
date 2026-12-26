// Helper murni untuk fitur tambah/ubah password (Firebase Auth).
// Tidak mengimpor Firebase dan tidak pernah menerima/mencatat password ke
// log atau server sendiri — password hanya diteruskan pemanggil ke SDK
// Firebase Auth. File ini diuji di passwordSecurity.test.mjs.

export const MIN_PASSWORD_LENGTH = 8;

export interface LoginMethods {
  hasGoogle: boolean;
  hasPassword: boolean;
  /** providerId lain yang tidak dikenal UI ini (mis. anonim/custom). */
  otherProviderIds: string[];
}

/** Baca metode masuk sejujurnya dari providerData akun Firebase. */
export function getLoginMethods(
  providerIds: readonly (string | null | undefined)[]
): LoginMethods {
  const ids = providerIds.filter(
    (id): id is string => typeof id === 'string' && id.length > 0
  );
  return {
    hasGoogle: ids.includes('google.com'),
    hasPassword: ids.includes('password'),
    otherProviderIds: ids.filter((id) => id !== 'google.com' && id !== 'password'),
  };
}

export function loginMethodsLabel(methods: LoginMethods, isId: boolean): string {
  if (methods.hasGoogle && methods.hasPassword) {
    return isId ? 'Google + Email/password' : 'Google + Email/password';
  }
  if (methods.hasGoogle) return 'Google';
  if (methods.hasPassword) return isId ? 'Email + password' : 'Email + password';
  return isId ? 'Metode lain' : 'Another method';
}

export function isValidEmail(email: string): boolean {
  const trimmed = email.trim();
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed);
}

/**
 * Validasi password baru di sisi klien sebelum menyentuh Firebase.
 * Mengembalikan pesan galat bahasa manusia, atau null bila sah.
 */
export function validateNewPassword(
  newPassword: string,
  confirmPassword: string,
  isId: boolean,
  currentPassword?: string
): string | null {
  if (!newPassword) {
    return isId ? 'Isi password baru dulu.' : 'Enter a new password first.';
  }
  if (newPassword.length < MIN_PASSWORD_LENGTH) {
    return isId
      ? `Password baru minimal ${MIN_PASSWORD_LENGTH} karakter.`
      : `New password must be at least ${MIN_PASSWORD_LENGTH} characters.`;
  }
  if (!confirmPassword) {
    return isId
      ? 'Isi konfirmasi password baru dulu.'
      : 'Confirm the new password first.';
  }
  if (newPassword !== confirmPassword) {
    return isId
      ? 'Konfirmasi password tidak sama dengan password baru. Periksa lagi.'
      : 'Password confirmation does not match the new password. Check again.';
  }
  if (currentPassword && newPassword === currentPassword) {
    return isId
      ? 'Password baru harus berbeda dari password lama.'
      : 'The new password must differ from the current password.';
  }
  return null;
}

/**
 * Petakan kode galat Firebase Auth ke pesan bahasa manusia.
 * Tidak pernah menyertakan password/email mentah dari galat aslinya.
 */
export function authErrorMessage(code: string, isId: boolean): string {
  switch (code) {
    case 'auth/wrong-password':
    case 'auth/invalid-credential':
    case 'auth/invalid-login-credentials':
      return isId
        ? 'Email atau password tidak cocok. Periksa lagi, atau pakai "Lupa password" bila lupa.'
        : 'Email or password does not match. Check again, or use "Forgot password".';
    case 'auth/user-not-found':
      return isId
        ? 'Email atau password tidak cocok. Periksa lagi, atau pakai "Lupa password" bila lupa.'
        : 'Email or password does not match. Check again, or use "Forgot password".';
    case 'auth/invalid-email':
      return isId
        ? 'Format email belum benar. Contoh: nama@email.com.'
        : 'That email format is not valid. Example: name@email.com.';
    case 'auth/weak-password':
      return isId
        ? `Password terlalu lemah. Pakai minimal ${MIN_PASSWORD_LENGTH} karakter, campur huruf dan angka.`
        : `Password is too weak. Use at least ${MIN_PASSWORD_LENGTH} characters, mixing letters and numbers.`;
    case 'auth/requires-recent-login':
      return isId
        ? 'Demi keamanan, konfirmasi identitas Anda sekali lagi lalu ulangi.'
        : 'For security, confirm your identity once more, then try again.';
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
    case 'auth/user-cancelled':
      return isId
        ? 'Konfirmasi Google dibatalkan. Tidak ada perubahan pada akun Anda.'
        : 'Google confirmation was cancelled. Nothing changed on your account.';
    case 'auth/popup-blocked':
      return isId
        ? 'Popup konfirmasi Google diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.'
        : 'The Google confirmation popup was blocked. Allow popups for this site, then try again.';
    case 'auth/user-mismatch':
      return isId
        ? 'Akun Google yang dipilih berbeda dari akun yang sedang masuk. Pilih akun Google yang sama dengan email akun ini.'
        : 'The Google account you picked differs from the signed-in account. Pick the Google account matching this account email.';
    case 'auth/credential-already-in-use':
    case 'auth/email-already-in-use':
    case 'auth/account-exists-with-different-credential':
      return isId
        ? 'Email ini sudah terhubung ke akun lain, jadi password tidak bisa ditambahkan ke akun ini. Masuk dengan metode yang sudah ada, atau hubungi dukungan.'
        : 'This email is already linked to another account, so a password cannot be added here. Sign in with the existing method, or contact support.';
    case 'auth/provider-already-linked':
      return isId
        ? 'Akun ini sebenarnya sudah punya password. Muat ulang halaman, lalu pakai "Ubah password".'
        : 'This account already has a password. Reload the page, then use "Change password".';
    case 'auth/operation-not-allowed':
      return isId
        ? 'Masuk dengan email + password belum diaktifkan untuk aplikasi ini. Hubungi dukungan agar diaktifkan, sementara tetap masuk dengan Google.'
        : 'Email + password sign-in is not enabled for this app yet. Contact support to enable it; keep using Google meanwhile.';
    case 'auth/network-request-failed':
      return isId
        ? 'Koneksi bermasalah. Periksa internet Anda lalu coba lagi.'
        : 'Connection problem. Check your internet, then try again.';
    case 'auth/too-many-requests':
      return isId
        ? 'Terlalu banyak percobaan. Tunggu beberapa menit lalu coba lagi.'
        : 'Too many attempts. Wait a few minutes, then try again.';
    case 'auth/unauthorized-domain':
      return isId
        ? 'Domain ini belum diizinkan untuk masuk. Hubungi dukungan.'
        : 'This domain is not authorized for sign-in. Contact support.';
    case 'auth/user-disabled':
      return isId
        ? 'Akun ini sedang dinonaktifkan. Hubungi dukungan.'
        : 'This account is disabled. Contact support.';
    default:
      return isId
        ? 'Gagal memproses. Tidak ada perubahan yang tersimpan — coba lagi sebentar lagi.'
        : 'Something failed. No change was saved — try again in a moment.';
  }
}

/** Ambil kode galat Firebase dari unknown tanpa membocorkan isi galat. */
export function authErrorCode(error: unknown): string {
  if (error && typeof error === 'object' && 'code' in error) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string') return code;
  }
  return '';
}
