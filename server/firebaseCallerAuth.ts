// Verifikasi pemanggil Firebase untuk endpoint server MiraTrade.
//
// Token ID Firebase yang sah membuktikan kepemilikan uid, apa pun metode
// masuknya: Google maupun email/password. Email akun email/password yang
// belum terverifikasi TIDAK boleh ditolak sebagai "belum login" — akun
// seperti itu sah dan harus bisa checkout/upgrade paket untuk uid-nya
// sendiri. Sebaliknya, hak admin berdasarkan email hanya diberikan bila
// email terbukti terverifikasi, supaya akun email/password yang mendaftar
// memakai alamat admin tanpa verifikasi tidak bisa menyamar jadi admin.

export interface FirebaseLookupUser {
  localId?: string;
  email?: string;
  displayName?: string;
  emailVerified?: boolean;
  disabled?: boolean;
}

export interface VerifiedFirebaseCaller {
  uid: string;
  email: string;
  displayName: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

export function callerFromFirebaseLookup(
  user: FirebaseLookupUser | null | undefined,
  adminEmail: string
): VerifiedFirebaseCaller | null {
  if (!user?.localId || !user.email || user.disabled === true) return null;
  const email = String(user.email);
  const emailVerified = user.emailVerified === true;
  return {
    uid: String(user.localId),
    email,
    displayName: String(user.displayName || email.split('@')[0] || 'MiraTrade User'),
    emailVerified,
    isAdmin: emailVerified && email.trim().toLowerCase() === adminEmail.trim().toLowerCase(),
  };
}

export const AUTH_REQUIRED_MESSAGE =
  'Sesi login tidak terbaca atau sudah kedaluwarsa. Masuk ulang ke akun MiraTrade (Google atau email/password), lalu coba lagi.';
