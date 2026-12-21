import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, RefreshCw } from 'lucide-react';
import { auth } from '../firebase';
import { ADMIN_EMAIL, PLAN_QUOTAS, type Language } from '../types/trading';
import { formatRupiah } from '../utils/money';

interface AdminQrisInvoice {
  transactionId: string;
  externalId: string;
  userEmail: string;
  planId: 'BASIC' | 'ADVANCED' | 'PRO';
  billingCycle: '1M' | '12M';
  amountIdr: number;
  uniqueCode: number;
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED';
  createdAtMs: number;
  expiresAtMs: number;
  paidAtMs: number | null;
  paidVia: string | null;
  adminNote: string;
}

interface AdminQrisData {
  configured: boolean;
  missing: string[];
  gopayMerchantSession: boolean;
  lastPollAtMs: number | null;
  lastPollError: string;
  invoices: AdminQrisInvoice[];
}

/**
 * Admin pembayaran QRIS GoPay Merchant: status konfigurasi, login OTP
 * GoPay Merchant (OTP dimasukkan di sini, tidak pernah lewat chat), daftar
 * invoice, dan tanda lunas manual dengan catatan bila polling gagal.
 */
export const AdminQrisView: React.FC<{ language: Language; onNotify?: (msg: string) => void }> = ({
  language,
  onNotify,
}) => {
  const isId = language === 'id';
  const [data, setData] = useState<AdminQrisData | null>(null);
  const [error, setError] = useState('');
  const [phone, setPhone] = useState('');
  const [otp, setOtp] = useState('');
  const [otpSent, setOtpSent] = useState(false);
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [accessToken, setAccessToken] = useState('');
  const [refreshToken, setRefreshToken] = useState('');
  const [busy, setBusy] = useState('');

  const isAdmin = Boolean(
    auth.currentUser?.emailVerified &&
      auth.currentUser.email?.trim().toLowerCase() === ADMIN_EMAIL
  );

  const call = useCallback(async (path: string, body?: unknown) => {
    const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
    const res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { ok: res.ok, json };
  }, []);

  const reload = useCallback(async () => {
    const { ok, json } = await call('/api/admin/billing/qris/invoices');
    if (ok && json) {
      setData(json as unknown as AdminQrisData);
      setError('');
    } else {
      setError(String(json?.error || 'Gagal membaca invoice QRIS.'));
    }
  }, [call]);

  useEffect(() => {
    if (isAdmin) void reload();
  }, [isAdmin, reload]);

  if (!isAdmin) return null;

  const requestOtp = async (channel: 'whatsapp' | 'sms' = 'whatsapp') => {
    setBusy(`otp-request-${channel}`);
    const { ok, json } = await call('/api/admin/billing/gopay/otp/request', { phoneNumber: phone, channel });
    setBusy('');
    if (ok) setOtpSent(true);
    onNotify?.(String(json?.message || (ok ? 'OTP terkirim.' : 'Gagal meminta OTP.')));
  };

  const verifyOtp = async () => {
    setBusy('otp-verify');
    const { ok, json } = await call('/api/admin/billing/gopay/otp/verify', { otp });
    setBusy('');
    if (ok) {
      setOtp('');
      setOtpSent(false);
      void reload();
    }
    onNotify?.(String(json?.message || (ok ? 'Sesi GoPay Merchant tersimpan.' : 'OTP ditolak.')));
  };

  const saveToken = async () => {
    setBusy('token-save');
    const { ok, json } = await call('/api/admin/billing/gopay/session', { accessToken, refreshToken });
    setBusy('');
    if (ok) {
      setAccessToken('');
      setRefreshToken('');
      void reload();
    }
    onNotify?.(String(json?.message || (ok ? 'Token sesi tersimpan.' : 'Token ditolak.')));
  };

  const markPaid = async (inv: AdminQrisInvoice) => {
    const note = (noteById[inv.transactionId] || '').trim();
    if (!note) {
      onNotify?.(isId ? 'Isi catatan dulu untuk tanda lunas manual.' : 'Add a note first.');
      return;
    }
    setBusy(inv.transactionId);
    const { ok, json } = await call(
      `/api/admin/billing/qris/invoices/${encodeURIComponent(inv.transactionId)}/mark-paid`,
      { note }
    );
    setBusy('');
    onNotify?.(
      ok
        ? isId
          ? 'Invoice ditandai lunas manual.'
          : 'Invoice marked paid manually.'
        : String(json?.error || 'Gagal menandai lunas.')
    );
    if (ok) void reload();
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
          {isId ? 'Admin Pembayaran QRIS GoPay Merchant' : 'GoPay Merchant QRIS Admin'}
        </h2>
        <button
          type="button"
          onClick={() => void reload()}
          className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs inline-flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" />
          {isId ? 'Muat ulang' : 'Reload'}
        </button>
      </div>

      {error && (
        <p className="text-xs text-rose-600 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4" /> {error}
        </p>
      )}

      {data && (
        <div className="text-xs space-y-1.5 text-slate-600 dark:text-slate-300">
          <p>
            {data.configured
              ? isId
                ? 'QRIS statis + Merchant ID terpasang.'
                : 'Static QRIS + Merchant ID configured.'
              : isId
                ? `Belum aktif. Env Railway yang belum terpasang/valid: ${data.missing.join(', ')}.`
                : `Not active. Missing Railway env: ${data.missing.join(', ')}.`}
          </p>
          <p>
            {data.gopayMerchantSession
              ? isId
                ? 'Sesi GoPay Merchant login. Polling mutasi berjalan saat ada invoice menunggu.'
                : 'GoPay Merchant session logged in. Mutation polling runs while invoices are pending.'
              : isId
                ? 'Sesi GoPay Merchant belum login. Login OTP di bawah ini.'
                : 'GoPay Merchant session not logged in. Use OTP login below.'}
          </p>
          {data.lastPollError && <p className="text-amber-600 dark:text-amber-400">{data.lastPollError}</p>}
        </div>
      )}

      <div className="flex flex-wrap items-end gap-2">
        <label className="text-xs space-y-1">
          <span className="block text-slate-500">{isId ? 'Nomor HP GoPay Merchant' : 'GoPay Merchant phone'}</span>
          <input
            value={phone}
            onChange={(e) => setPhone(e.target.value)}
            inputMode="tel"
            placeholder="08xxxxxxxxxx"
            className="min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
          />
        </label>
        <button
          type="button"
          disabled={busy.startsWith('otp-request') || !phone}
          onClick={() => void requestOtp('whatsapp')}
          className="min-h-[44px] px-4 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
        >
          {isId ? 'Kirim OTP via WhatsApp' : 'Send OTP via WhatsApp'}
        </button>
        <button
          type="button"
          disabled={busy.startsWith('otp-request') || !phone}
          onClick={() => void requestOtp('sms')}
          className="min-h-[44px] px-4 rounded-lg border border-slate-300 dark:border-slate-600 text-xs font-semibold disabled:opacity-50 cursor-pointer"
        >
          {isId ? 'Kirim OTP via SMS' : 'Send OTP via SMS'}
        </button>
        <p className="w-full text-[11px] text-slate-500">
          {isId
            ? 'WhatsApp dicoba dulu. API login portal GoPay Merchant tampaknya hanya mendukung OTP SMS, jadi bila WhatsApp ditolak, SMS hanya dikirim bila kamu menekan tombol SMS sendiri.'
            : 'WhatsApp is tried first. The GoPay Merchant portal login API appears to support SMS OTP only, so if WhatsApp is rejected, SMS is sent only when you press the SMS button yourself.'}
        </p>
        {otpSent && (
          <>
            <label className="text-xs space-y-1">
              <span className="block text-slate-500">OTP</span>
              <input
                value={otp}
                onChange={(e) => setOtp(e.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                className="min-h-[44px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent w-28"
              />
            </label>
            <button
              type="button"
              disabled={busy === 'otp-verify' || otp.length < 4}
              onClick={() => void verifyOtp()}
              className="min-h-[44px] px-4 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
            >
              {isId ? 'Verifikasi OTP' : 'Verify OTP'}
            </button>
          </>
        )}
      </div>

      <div className="rounded-lg border border-slate-100 dark:border-slate-800 p-3 space-y-2">
        <p className="text-xs font-semibold text-slate-800 dark:text-slate-100">
          {isId ? 'Alternatif: tempel token sesi portal resmi' : 'Alternative: paste official portal session token'}
        </p>
        <p className="text-[11px] text-slate-500">
          {isId
            ? 'Bila login OTP dari server tetap ditolak: buka portal.gofoodmerchant.co.id di browser, login OTP di sana, tekan F12 → tab Network → cari permintaan token → salin access_token dan refresh_token dari responsnya, tempel di sini. Token tidak pernah lewat chat dan hanya tersimpan di server.'
            : 'If server OTP login keeps failing: open portal.gofoodmerchant.co.id, log in there, press F12 → Network → find the token request → copy access_token and refresh_token from its response and paste here. Never send tokens via chat.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <input
            value={accessToken}
            onChange={(e) => setAccessToken(e.target.value)}
            type="password"
            autoComplete="off"
            placeholder="access_token"
            className="flex-1 min-w-[220px] min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
          />
          <input
            value={refreshToken}
            onChange={(e) => setRefreshToken(e.target.value)}
            type="password"
            autoComplete="off"
            placeholder="refresh_token (opsional)"
            className="flex-1 min-w-[220px] min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent text-xs"
          />
          <button
            type="button"
            disabled={busy === 'token-save' || accessToken.trim().length < 20}
            onClick={() => void saveToken()}
            className="min-h-[40px] px-3 rounded-lg bg-emerald-600 text-white text-xs font-semibold disabled:opacity-50 cursor-pointer"
          >
            {isId ? 'Simpan token sesi' : 'Save session token'}
          </button>
        </div>
      </div>

      <div className="space-y-2">
        {(data?.invoices || []).map((inv) => (
          <div
            key={inv.transactionId}
            className="rounded-lg border border-slate-100 dark:border-slate-800 p-3 text-xs space-y-2"
          >
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-semibold text-slate-800 dark:text-slate-100">
                {PLAN_QUOTAS[inv.planId].name} · {inv.billingCycle} · {formatRupiah(inv.amountIdr)}
              </span>
              <span
                className={
                  inv.status === 'PAID'
                    ? 'text-emerald-600 inline-flex items-center gap-1'
                    : inv.status === 'PENDING'
                      ? 'text-amber-600 inline-flex items-center gap-1'
                      : 'text-rose-500 inline-flex items-center gap-1'
                }
              >
                {inv.status === 'PAID' ? <CheckCircle2 className="w-3.5 h-3.5" /> : <Clock className="w-3.5 h-3.5" />}
                {inv.status}
                {inv.paidVia ? ` · ${inv.paidVia}` : ''}
              </span>
            </div>
            <p className="text-slate-500 break-all">
              {inv.userEmail} · {inv.externalId} · kode unik {inv.uniqueCode}
              {inv.adminNote ? ` · Catatan: ${inv.adminNote}` : ''}
            </p>
            {inv.status !== 'PAID' && (
              <div className="flex flex-wrap gap-2">
                <input
                  value={noteById[inv.transactionId] || ''}
                  onChange={(e) =>
                    setNoteById((prev) => ({ ...prev, [inv.transactionId]: e.target.value }))
                  }
                  placeholder={isId ? 'Catatan tanda lunas manual (wajib)' : 'Manual paid note (required)'}
                  className="flex-1 min-w-[220px] min-h-[40px] px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent"
                />
                <button
                  type="button"
                  disabled={busy === inv.transactionId}
                  onClick={() => void markPaid(inv)}
                  className="min-h-[40px] px-3 rounded-lg border border-emerald-500/50 text-emerald-700 dark:text-emerald-300 text-xs font-semibold disabled:opacity-50 cursor-pointer"
                >
                  {isId ? 'Tandai lunas manual' : 'Mark paid manually'}
                </button>
              </div>
            )}
          </div>
        ))}
        {data && data.invoices.length === 0 && (
          <p className="text-xs text-slate-500">{isId ? 'Belum ada invoice QRIS.' : 'No QRIS invoices yet.'}</p>
        )}
      </div>
    </div>
  );
};
