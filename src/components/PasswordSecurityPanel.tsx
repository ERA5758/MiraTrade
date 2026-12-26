import React, { useEffect, useRef, useState } from 'react';
import {
  EmailAuthProvider,
  linkWithCredential,
  reauthenticateWithCredential,
  reauthenticateWithPopup,
  updatePassword,
  type User,
} from 'firebase/auth';
import { CheckCircle2, Eye, EyeOff, KeyRound, Loader2, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../firebase';
import type { Language } from '../types/trading';
import {
  MIN_PASSWORD_LENGTH,
  authErrorCode,
  authErrorMessage,
  getLoginMethods,
  loginMethodsLabel,
  validateNewPassword,
} from '../utils/passwordSecurity';

interface PasswordSecurityPanelProps {
  user: User | null;
  language: Language;
  onNotify?: (msg: string) => void;
}

type ReauthMethod = 'password' | 'google';

const inputClass =
  'w-full min-h-[44px] rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/70 px-3 pr-11 text-[16px] sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-emerald-500/60 disabled:opacity-60';
const labelClass =
  'block text-[11px] font-medium text-slate-600 dark:text-slate-300 mb-1';

/**
 * Bagian Keamanan di Pengaturan: tambah password untuk akun Google
 * (linkWithCredential ke akun yang sama) dan ubah password untuk akun
 * email. Password hanya diteruskan ke Firebase Auth — tidak dicatat,
 * tidak dikirim ke server MiraTrade.
 */
export const PasswordSecurityPanel: React.FC<PasswordSecurityPanelProps> = ({
  user,
  language,
  onNotify,
}) => {
  const isId = language === 'id';
  const [providerIds, setProviderIds] = useState<string[]>(() =>
    (user?.providerData ?? []).map((p) => p.providerId)
  );
  const [formOpen, setFormOpen] = useState(false);
  const [reauthMethod, setReauthMethod] = useState<ReauthMethod>('password');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showCurrent, setShowCurrent] = useState(false);
  const [showNew, setShowNew] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [busy, setBusy] = useState(false);
  const busyRef = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  // Sinkronkan metode masuk bila akun berganti; providerData lokal sesudah
  // link/update diperbarui manual dari reload() di bawah.
  useEffect(() => {
    setProviderIds((user?.providerData ?? []).map((p) => p.providerId));
    setFormOpen(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setError(null);
    setSuccess(null);
  }, [user?.uid]);

  if (!user) return null;

  const methods = getLoginMethods(providerIds);
  const email = user.email ?? '';
  const addingPassword = !methods.hasPassword;
  const canUseForm =
    Boolean(email) && (methods.hasPassword || methods.hasGoogle);
  // Ubah password: reauth password lama, atau Google bila akun punya Google.
  const effectiveReauth: ReauthMethod =
    addingPassword || !methods.hasPassword
      ? 'google'
      : methods.hasGoogle && reauthMethod === 'google'
        ? 'google'
        : 'password';

  const clearPasswords = () => {
    setCurrentPassword('');
    setNewPassword('');
    setConfirmPassword('');
    setShowCurrent(false);
    setShowNew(false);
    setShowConfirm(false);
  };

  const refreshProviderIds = async (fbUser: User) => {
    try {
      await fbUser.reload();
    } catch {
      // Reload gagal (jaringan) — keadaan lokal di bawah tetap diperbarui
      // dari operasi yang barusan berhasil.
    }
    const fresh = auth.currentUser;
    if (fresh && fresh.uid === fbUser.uid) {
      setProviderIds(fresh.providerData.map((p) => p.providerId));
    }
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (busyRef.current) return;
    setError(null);
    setSuccess(null);

    const fbUser = auth.currentUser;
    if (!fbUser || fbUser.uid !== user.uid) {
      setError(
        isId
          ? 'Sesi masuk sudah berubah. Muat ulang halaman lalu coba lagi.'
          : 'Your sign-in session changed. Reload the page, then try again.'
      );
      return;
    }
    if (!email) {
      setError(
        isId
          ? 'Akun ini tidak punya alamat email, jadi password tidak bisa ditambahkan di sini. Hubungi dukungan.'
          : 'This account has no email address, so a password cannot be added here. Contact support.'
      );
      return;
    }
    if (effectiveReauth === 'password' && !currentPassword) {
      setError(
        isId ? 'Isi password lama dulu.' : 'Enter your current password first.'
      );
      return;
    }
    const validationError = validateNewPassword(
      newPassword,
      confirmPassword,
      isId,
      effectiveReauth === 'password' ? currentPassword : undefined
    );
    if (validationError) {
      setError(validationError);
      return;
    }

    busyRef.current = true;
    setBusy(true);
    try {
      // 1) Reauth dulu dengan metode yang sah untuk akun ini.
      if (effectiveReauth === 'google') {
        await reauthenticateWithPopup(fbUser, googleProvider);
      } else {
        await reauthenticateWithCredential(
          fbUser,
          EmailAuthProvider.credential(email, currentPassword)
        );
      }
      // 2) Baru terapkan: link password ke akun sama, atau ganti password.
      //    Email tidak diganti; perangkat ini tidak dikeluarkan.
      if (addingPassword) {
        await linkWithCredential(
          fbUser,
          EmailAuthProvider.credential(email, newPassword)
        );
      } else {
        await updatePassword(fbUser, newPassword);
      }
      await refreshProviderIds(fbUser);
      if (addingPassword) {
        setProviderIds((prev) =>
          prev.includes('password') ? prev : [...prev, 'password']
        );
      }
      clearPasswords();
      setFormOpen(false);
      const msg = addingPassword
        ? isId
          ? 'Password berhasil ditambahkan. Sekarang Anda bisa masuk dengan email + password, atau tetap dengan Google.'
          : 'Password added. You can now sign in with email + password, or keep using Google.'
        : isId
          ? 'Password berhasil diubah. Perangkat ini tetap masuk; perangkat lain mungkin diminta masuk ulang.'
          : 'Password changed. This device stays signed in; other devices may need to sign in again.';
      setSuccess(msg);
      onNotify?.(msg);
    } catch (err) {
      // Pesan bahasa manusia saja; password tidak pernah dicatat/ditampilkan.
      setError(authErrorMessage(authErrorCode(err), isId));
    } finally {
      busyRef.current = false;
      setBusy(false);
    }
  };

  const passwordField = (
    id: string,
    label: string,
    value: string,
    onChange: (v: string) => void,
    show: boolean,
    onToggleShow: () => void,
    autoComplete: string,
    placeholder: string
  ) => (
    <div>
      <label htmlFor={id} className={labelClass}>
        {label}
      </label>
      <div className="relative">
        <input
          id={id}
          type={show ? 'text' : 'password'}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          autoComplete={autoComplete}
          placeholder={placeholder}
          disabled={busy}
          className={inputClass}
        />
        <button
          type="button"
          onClick={onToggleShow}
          disabled={busy}
          aria-label={
            show
              ? isId
                ? 'Sembunyikan password'
                : 'Hide password'
              : isId
                ? 'Tampilkan password'
                : 'Show password'
          }
          className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 cursor-pointer disabled:opacity-50"
        >
          {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
      </div>
    </div>
  );

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
      <div className="flex items-center gap-2.5">
        <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 shrink-0">
          <ShieldCheck className="w-4 h-4" />
        </div>
        <div className="min-w-0">
          <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
            {isId ? 'Keamanan & Password' : 'Security & Password'}
          </h2>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isId ? 'Metode masuk saat ini: ' : 'Current sign-in method: '}
            <span className="font-semibold text-slate-700 dark:text-slate-200">
              {loginMethodsLabel(methods, isId)}
            </span>
            {email ? ` · ${email}` : ''}
          </p>
        </div>
      </div>

      <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
        {addingPassword
          ? methods.hasGoogle
            ? isId
              ? 'Akun Anda masuk dengan Google dan belum punya password. Tambahkan password agar bisa masuk juga dengan email + password ke akun yang sama. Email tidak diganti.'
              : 'Your account signs in with Google and has no password yet. Add one to also sign in with email + password to the same account. Your email stays the same.'
            : isId
              ? 'Akun ini belum punya password dan tidak terhubung ke Google, jadi password belum bisa ditambahkan dari sini. Hubungi dukungan.'
              : 'This account has no password and is not linked to Google, so a password cannot be added here. Contact support.'
          : isId
            ? 'Ubah password akun email Anda. Demi keamanan Anda akan diminta konfirmasi identitas dulu; perangkat ini tetap masuk sesudahnya.'
            : 'Change your email account password. You will confirm your identity first; this device stays signed in afterwards.'}
      </p>

      {success && (
        <div
          role="status"
          className="rounded-lg border border-emerald-500/35 bg-emerald-500/10 px-3 py-2.5 flex items-start gap-2 text-[11px] text-emerald-700 dark:text-emerald-300 leading-relaxed"
        >
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-px" />
          <span>{success}</span>
        </div>
      )}
      {error && (
        <div
          role="alert"
          className="rounded-lg border border-rose-500/35 bg-rose-500/10 px-3 py-2.5 text-[11px] text-rose-700 dark:text-rose-300 leading-relaxed"
        >
          {error}
        </div>
      )}

      {canUseForm && !formOpen && (
        <button
          type="button"
          onClick={() => {
            setError(null);
            setSuccess(null);
            setFormOpen(true);
          }}
          className="w-full min-h-[44px] py-2.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
        >
          <KeyRound className="w-4 h-4" />
          <span>
            {addingPassword
              ? isId
                ? 'Tambah password'
                : 'Add a password'
              : isId
                ? 'Ubah password'
                : 'Change password'}
          </span>
        </button>
      )}

      {canUseForm && formOpen && (
        <form onSubmit={handleSubmit} className="space-y-3" noValidate>
          {!addingPassword && methods.hasGoogle && (
            <div className="space-y-1.5">
              <span className={labelClass}>
                {isId ? 'Konfirmasi identitas dengan' : 'Confirm identity with'}
              </span>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setReauthMethod('password')}
                  aria-pressed={effectiveReauth === 'password'}
                  className={`min-h-[40px] rounded-lg border px-2 text-[11px] font-medium cursor-pointer disabled:opacity-50 ${
                    effectiveReauth === 'password'
                      ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {isId ? 'Password lama' : 'Current password'}
                </button>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => setReauthMethod('google')}
                  aria-pressed={effectiveReauth === 'google'}
                  className={`min-h-[40px] rounded-lg border px-2 text-[11px] font-medium cursor-pointer disabled:opacity-50 ${
                    effectiveReauth === 'google'
                      ? 'border-emerald-500 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Google
                </button>
              </div>
            </div>
          )}

          {effectiveReauth === 'password' &&
            passwordField(
              'pw-current',
              isId ? 'Password lama' : 'Current password',
              currentPassword,
              setCurrentPassword,
              showCurrent,
              () => setShowCurrent((v) => !v),
              'current-password',
              isId ? 'Password yang dipakai sekarang' : 'Your current password'
            )}

          {passwordField(
            'pw-new',
            isId ? 'Password baru' : 'New password',
            newPassword,
            setNewPassword,
            showNew,
            () => setShowNew((v) => !v),
            'new-password',
            isId
              ? `Minimal ${MIN_PASSWORD_LENGTH} karakter`
              : `At least ${MIN_PASSWORD_LENGTH} characters`
          )}

          {passwordField(
            'pw-confirm',
            isId ? 'Konfirmasi password baru' : 'Confirm new password',
            confirmPassword,
            setConfirmPassword,
            showConfirm,
            () => setShowConfirm((v) => !v),
            'new-password',
            isId ? 'Ulangi password baru' : 'Repeat the new password'
          )}

          <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
            {effectiveReauth === 'google'
              ? isId
                ? 'Saat menyimpan, Anda akan diminta konfirmasi akun Google sekali lagi. Password hanya diproses layanan masuk yang aman, tidak disimpan di server MiraTrade.'
                : 'When you save, you will confirm your Google account once more. Your password is only processed by the secure sign-in service, never stored on MiraTrade servers.'
              : isId
                ? 'Password hanya diproses layanan masuk yang aman, tidak disimpan di server MiraTrade.'
                : 'Your password is only processed by the secure sign-in service, never stored on MiraTrade servers.'}
          </p>

          <div className="flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => {
                clearPasswords();
                setError(null);
                setFormOpen(false);
              }}
              className="min-h-[44px] px-4 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer disabled:opacity-50"
            >
              {isId ? 'Batal' : 'Cancel'}
            </button>
            <button
              type="submit"
              disabled={busy}
              className="flex-1 min-h-[44px] py-2.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-70 disabled:cursor-wait"
            >
              {busy && <Loader2 className="w-4 h-4 animate-spin shrink-0" />}
              <span>
                {busy
                  ? isId
                    ? 'Memproses…'
                    : 'Processing…'
                  : addingPassword
                    ? isId
                      ? 'Simpan password'
                      : 'Save password'
                    : isId
                      ? 'Simpan password baru'
                      : 'Save new password'}
              </span>
            </button>
          </div>
        </form>
      )}
    </div>
  );
};
