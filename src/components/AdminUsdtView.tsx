import React, { useCallback, useEffect, useState } from 'react';
import { AlertCircle, CheckCircle2, Clock, Copy, ExternalLink, RefreshCw } from 'lucide-react';
import { auth } from '../firebase';
import {
  ADMIN_EMAIL,
  PLAN_QUOTAS,
  type Language,
  type UsdtInvoice,
  type UsdtNetwork,
} from '../types/trading';

interface AdminUsdtInvoice extends UsdtInvoice {
  userEmail: string;
  reviewTxHash: string | null;
  reviewAmountUsdt: string | null;
  reviewNetwork: string | null;
  reviewExplorerUrl: string | null;
  adminNote: string;
  reviewedByEmail: string;
}

interface AdminUsdtReviewTransfer {
  id: string;
  network: string;
  txHash: string;
  fromAddress: string;
  amountUsdt: string;
  timeMs: number;
  reason: string;
  explorerUrl: string;
}

interface AdminUsdtData {
  addresses: {
    bep20: string;
    trc20: string;
    bep20Source: 'env' | 'settings';
    trc20Source: 'env' | 'settings';
  };
  lastPollAtMs: number | null;
  lastPollError: string;
  invoices: AdminUsdtInvoice[];
  reviewTransfers: AdminUsdtReviewTransfer[];
}

/**
 * Admin pembayaran USDT pasar luar negeri: alamat penerima wallet
 * khusus MiraTrade, invoice tes 1 USDT untuk uji ujung-ke-ujung,
 * daftar invoice, transfer review manual, dan persetujuan manual
 * dengan catatan. Deteksi pembayaran jalan di backend.
 */
export const AdminUsdtView: React.FC<{
  language: Language;
  onNotify?: (msg: string) => void;
}> = ({ language, onNotify }) => {
  const isId = language === 'id';
  const [data, setData] = useState<AdminUsdtData | null>(null);
  const [error, setError] = useState('');
  const [noteById, setNoteById] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState('');
  const [testInvoice, setTestInvoice] = useState<UsdtInvoice | null>(null);
  const [bep20Input, setBep20Input] = useState('');
  const [trc20Input, setTrc20Input] = useState('');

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
    const { ok, json } = await call('/api/admin/billing/usdt/invoices');
    if (ok && json) {
      const next = json as unknown as AdminUsdtData;
      setData(next);
      setBep20Input(next.addresses.bep20);
      setTrc20Input(next.addresses.trc20);
      setError('');
    } else {
      setError(String(json?.error || 'Gagal membaca invoice USDT.'));
    }
  }, [call]);

  useEffect(() => {
    if (isAdmin) void reload();
  }, [isAdmin, reload]);

  if (!isAdmin) return null;

  const createTestInvoice = async (network: UsdtNetwork) => {
    setBusy(`test-${network}`);
    const { ok, json } = await call('/api/admin/billing/usdt/test-invoice', { network });
    setBusy('');
    if (ok && json) {
      setTestInvoice(json as unknown as UsdtInvoice);
      onNotify?.(
        isId
          ? `Invoice tes ${network} dibuat. Kirim nominal persisnya dari Binance.`
          : `Test invoice ${network} created. Send the exact amount from Binance.`
      );
      void reload();
    } else {
      onNotify?.(String(json?.error || 'Gagal membuat invoice tes.'));
    }
  };

  const checkTestInvoice = async () => {
    if (!testInvoice) return;
    setBusy('test-check');
    const { ok, json } = await call(
      `/api/billing/usdt/status/${encodeURIComponent(testInvoice.transactionId)}`
    );
    setBusy('');
    if (ok && json) {
      const next = json as unknown as UsdtInvoice;
      setTestInvoice(next);
      onNotify?.(
        next.status === 'PAID'
          ? isId
            ? 'Invoice tes LUNAS terdeteksi blockchain. Jalur USDT terbukti jalan.'
            : 'Test invoice PAID detected on-chain. USDT path proven.'
          : `Status invoice tes: ${next.status}`
      );
      void reload();
    }
  };

  const approve = async (inv: AdminUsdtInvoice) => {
    const note = (noteById[inv.transactionId] || '').trim();
    if (!note) {
      onNotify?.(isId ? 'Isi catatan dulu untuk persetujuan manual.' : 'Add a note first.');
      return;
    }
    setBusy(inv.transactionId);
    const { ok, json } = await call(
      `/api/admin/billing/usdt/invoices/${encodeURIComponent(inv.transactionId)}/approve`,
      { note }
    );
    setBusy('');
    onNotify?.(
      ok
        ? isId
          ? 'Invoice USDT disetujui manual.'
          : 'USDT invoice approved manually.'
        : String(json?.error || 'Gagal menyetujui invoice.')
    );
    if (ok) void reload();
  };

  const saveAddresses = async () => {
    setBusy('addresses');
    const { ok, json } = await call('/api/admin/billing/usdt/addresses', {
      bep20: bep20Input.trim(),
      trc20: trc20Input.trim(),
    });
    setBusy('');
    onNotify?.(
      ok
        ? isId
          ? 'Alamat penerima USDT tersimpan.'
          : 'USDT receiving addresses saved.'
        : String(json?.error || 'Gagal menyimpan alamat.')
    );
    if (ok) void reload();
  };

  const copyText = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotify?.(isId ? 'Tersalin.' : 'Copied.');
    } catch {
      onNotify?.(text);
    }
  };

  const statusIcon = (status: string) =>
    status === 'PAID' ? (
      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
    ) : status === 'PENDING' || status === 'REVIEW' ? (
      <Clock className="w-3.5 h-3.5 text-amber-500" />
    ) : (
      <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
    );

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
            {isId ? 'Pembayaran USDT (Luar Negeri)' : 'USDT Payments (International)'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Basic $19 · Advanced $39 · Pro $69 ·{' '}
            {isId ? 'tahunan bayar 10 bulan' : 'yearly = pay 10 months'} · BEP20 + TRC20
          </p>
        </div>
        <button
          type="button"
          onClick={() => void reload()}
          className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> {isId ? 'Muat ulang' : 'Reload'}
        </button>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 p-3 text-xs text-rose-700 dark:text-rose-300">
          {error}
        </div>
      )}

      {data && (
        <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <div className="font-medium text-slate-700 dark:text-slate-200">
                BEP20 (BNB Smart Chain) · {data.addresses.bep20Source}
              </div>
              <div className="font-mono-num break-all text-slate-900 dark:text-white">
                {data.addresses.bep20}
              </div>
            </div>
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <div className="font-medium text-slate-700 dark:text-slate-200">
                TRC20 (Tron) · {data.addresses.trc20Source}
              </div>
              <div className="font-mono-num break-all text-slate-900 dark:text-white">
                {data.addresses.trc20}
              </div>
            </div>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isId ? 'Polling blockchain terakhir' : 'Last blockchain poll'}:{' '}
            {data.lastPollAtMs
              ? new Date(data.lastPollAtMs).toLocaleString(isId ? 'id-ID' : 'en-US')
              : isId
                ? 'belum ada invoice dipantau'
                : 'no invoice being watched'}
            {data.lastPollError ? ` · ${data.lastPollError}` : ''}
          </p>

          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-3">
            <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
              {isId
                ? 'Invoice tes superadmin (1 USDT + kode unik, tidak mengaktifkan paket)'
                : 'Superadmin test invoice (1 USDT + unique code, no plan activation)'}
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                disabled={busy !== ''}
                onClick={() => void createTestInvoice('BEP20')}
                className="min-h-[44px] px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-900 text-xs font-medium cursor-pointer disabled:opacity-60"
              >
                {isId ? 'Buat tes BEP20' : 'Create BEP20 test'}
              </button>
              <button
                type="button"
                disabled={busy !== ''}
                onClick={() => void createTestInvoice('TRC20')}
                className="min-h-[44px] px-3 py-2 rounded-lg bg-amber-500 hover:bg-amber-400 text-slate-900 text-xs font-medium cursor-pointer disabled:opacity-60"
              >
                {isId ? 'Buat tes TRC20' : 'Create TRC20 test'}
              </button>
              {testInvoice && (
                <button
                  type="button"
                  disabled={busy !== ''}
                  onClick={() => void checkTestInvoice()}
                  className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium cursor-pointer disabled:opacity-60"
                >
                  {isId ? 'Cek status tes' : 'Check test status'}
                </button>
              )}
            </div>
            {testInvoice && (
              <div className="text-xs space-y-1.5">
                <div className="flex items-center gap-2">
                  {statusIcon(testInvoice.status)}
                  <span className="font-mono-num font-bold text-slate-900 dark:text-white">
                    {testInvoice.amountUsdt} USDT · {testInvoice.network} · {testInvoice.status}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <span className="font-mono-num break-all text-slate-700 dark:text-slate-200">
                    {testInvoice.address}
                  </span>
                  <button
                    type="button"
                    onClick={() => void copyText(testInvoice.address)}
                    className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 cursor-pointer shrink-0"
                    aria-label="Copy address"
                  >
                    <Copy className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => void copyText(testInvoice.amountUsdt)}
                    className="px-2 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium cursor-pointer shrink-0"
                  >
                    {isId ? 'Salin nominal' : 'Copy amount'}
                  </button>
                </div>
                <p className="text-[11px] text-rose-600 dark:text-rose-400 font-medium">
                  {isId
                    ? `Kirim persis ${testInvoice.amountUsdt} USDT jaringan ${testInvoice.network} dari Binance sebelum ${new Date(testInvoice.expiresAtMs).toLocaleString('id-ID')}. Jaringan salah dana bisa hilang.`
                    : `Send exactly ${testInvoice.amountUsdt} USDT on ${testInvoice.network} from Binance before ${new Date(testInvoice.expiresAtMs).toLocaleString('en-US')}.`}
                </p>
                {testInvoice.explorerUrl && (
                  <a
                    href={testInvoice.explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400 underline"
                  >
                    Explorer <ExternalLink className="w-3.5 h-3.5" />
                  </a>
                )}
              </div>
            )}
          </div>

          <details className="text-xs">
            <summary className="cursor-pointer font-medium text-slate-700 dark:text-slate-200">
              {isId ? 'Ubah alamat penerima (superadmin)' : 'Change receiving addresses (superadmin)'}
            </summary>
            <div className="mt-3 space-y-2">
              <input
                value={bep20Input}
                onChange={(e) => setBep20Input(e.target.value)}
                placeholder="BEP20 0x..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 font-mono-num text-xs"
              />
              <input
                value={trc20Input}
                onChange={(e) => setTrc20Input(e.target.value)}
                placeholder="TRC20 T..."
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2.5 font-mono-num text-xs"
              />
              <button
                type="button"
                disabled={busy !== ''}
                onClick={() => void saveAddresses()}
                className="min-h-[44px] px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium cursor-pointer disabled:opacity-60"
              >
                {isId ? 'Simpan alamat' : 'Save addresses'}
              </button>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isId
                  ? 'Env Railway USDT_BEP20_ADDRESS / USDT_TRC20_ADDRESS menang atas settings ini. Invoice lama tetap memakai alamat saat dibuat.'
                  : 'Railway env USDT_BEP20_ADDRESS / USDT_TRC20_ADDRESS overrides these settings. Existing invoices keep their original address.'}
              </p>
            </div>
          </details>

          {data.reviewTransfers.length > 0 && (
            <div className="space-y-2">
              <h3 className="text-xs font-semibold text-amber-600 dark:text-amber-400">
                {isId ? 'Transfer perlu review manual' : 'Transfers needing manual review'}
              </h3>
              {data.reviewTransfers.map((r) => (
                <div
                  key={r.id}
                  className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-xs space-y-1"
                >
                  <div className="font-mono-num font-semibold text-slate-900 dark:text-white">
                    {r.amountUsdt} USDT · {r.network}
                  </div>
                  <div className="text-slate-600 dark:text-slate-300">{r.reason}</div>
                  <a
                    href={r.explorerUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1 font-mono-num break-all text-emerald-600 dark:text-emerald-400 underline"
                  >
                    {r.txHash} <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                  </a>
                </div>
              ))}
            </div>
          )}

          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {data.invoices.length === 0 && (
              <p className="py-3 text-xs text-slate-500 dark:text-slate-400">
                {isId ? 'Belum ada invoice USDT.' : 'No USDT invoices yet.'}
              </p>
            )}
            {data.invoices.map((inv) => (
              <div key={inv.transactionId} className="py-3 space-y-2 text-xs">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                      {statusIcon(inv.status)}
                      {inv.kind === 'autopilot_topup'
                        ? `Top Up Autopilot · ${inv.topupDecisions ?? ''} keputusan`
                        : inv.kind === 'test'
                        ? isId
                          ? 'Invoice tes'
                          : 'Test invoice'
                        : `${PLAN_QUOTAS[inv.planId].name} · ${inv.billingCycle}`}{' '}
                      · USDT {inv.network} · {inv.status}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 break-all">
                      {inv.userEmail} · {new Date(inv.createdAtMs).toLocaleString(isId ? 'id-ID' : 'en-US')}
                    </div>
                    {inv.reviewReason && (
                      <div className="text-[11px] text-amber-600 dark:text-amber-400">
                        {inv.reviewReason}
                      </div>
                    )}
                    {(inv.explorerUrl || inv.reviewExplorerUrl) && (
                      <a
                        href={inv.explorerUrl || inv.reviewExplorerUrl || '#'}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 font-mono-num break-all text-emerald-600 dark:text-emerald-400 underline"
                      >
                        {inv.txHash || inv.reviewTxHash}
                        <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                      </a>
                    )}
                    {inv.adminNote && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {inv.reviewedByEmail}: {inv.adminNote}
                      </div>
                    )}
                  </div>
                  <div className="font-mono-num font-semibold text-slate-900 dark:text-white shrink-0">
                    {inv.amountUsdt} USDT
                  </div>
                </div>
                {inv.status !== 'PAID' && (
                  <div className="flex flex-wrap gap-2">
                    <input
                      value={noteById[inv.transactionId] || ''}
                      onChange={(e) =>
                        setNoteById((prev) => ({ ...prev, [inv.transactionId]: e.target.value }))
                      }
                      placeholder={
                        isId
                          ? 'Catatan persetujuan manual (wajib)'
                          : 'Manual approval note (required)'
                      }
                      className="min-w-[220px] flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={busy !== ''}
                      onClick={() => void approve(inv)}
                      className="min-h-[44px] px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer disabled:opacity-60"
                    >
                      {isId ? 'Setujui manual' : 'Approve manually'}
                    </button>
                  </div>
                )}
              </div>
            ))}
          </div>
        </>
      )}
    </div>
  );
};
