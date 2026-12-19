import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  RefreshCw,
  Search,
  ShieldAlert,
  ShieldCheck,
  UserCheck,
  XCircle,
} from 'lucide-react';
import { auth } from '../firebase';
import {
  reviewReferralVerificationAsAdmin,
  subscribeAllReferralVerifications,
} from '../services/firestoreService';
import {
  ADMIN_EMAIL,
  type Language,
  type ReferralVerificationRecord,
} from '../types/trading';

interface AdminPartnerDiagnostic {
  partnershipConfigured: boolean;
  partnershipMatched: boolean;
  ftdVerified: boolean;
  balanceVerified: boolean;
  autoVerified: boolean;
  verifiedBalanceUsd: number;
  clientUid: string;
  matchedAccounts: string[];
  partnerNote: string;
  checkedAtMs: number;
}

interface AdminReferralViewProps {
  language: Language;
  onNotify?: (msg: string) => void;
}

export const AdminReferralView: React.FC<AdminReferralViewProps> = ({
  language,
  onNotify,
}) => {
  const isId = language === 'id';
  const [records, setRecords] = useState<ReferralVerificationRecord[]>([]);
  const [filterStatus, setFilterStatus] = useState<
    'ALL' | 'PENDING_ADMIN' | 'APPROVED' | 'REJECTED'
  >('PENDING_ADMIN');
  const [searchTerm, setSearchTerm] = useState('');
  const [noteByUid, setNoteByUid] = useState<Record<string, string>>({});
  const [diagnosticByUid, setDiagnosticByUid] = useState<
    Record<string, AdminPartnerDiagnostic>
  >({});
  const [checkingUid, setCheckingUid] = useState<string | null>(null);
  const [savingUid, setSavingUid] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const currentUser = auth.currentUser;
  const isVerifiedAdmin = Boolean(
    currentUser?.emailVerified &&
      currentUser.email?.trim().toLowerCase() === ADMIN_EMAIL
  );

  useEffect(() => {
    if (!isVerifiedAdmin) return;
    const unsubscribe = subscribeAllReferralVerifications((list) => {
      setRecords(list);
    });
    return unsubscribe;
  }, [isVerifiedAdmin]);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const r of records) {
      if (r.status === 'PENDING_ADMIN') pending += 1;
      else if (r.status === 'APPROVED') approved += 1;
      else if (r.status === 'REJECTED') rejected += 1;
    }
    return { pending, approved, rejected, total: records.length };
  }, [records]);

  const filteredRecords = useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return records.filter((item) => {
      if (filterStatus !== 'ALL' && item.status !== filterStatus) return false;
      if (!q) return true;
      return (
        item.exnessEmail.toLowerCase().includes(q) ||
        item.userEmail.toLowerCase().includes(q) ||
        item.accountLogin.toLowerCase().includes(q) ||
        item.userDisplayName.toLowerCase().includes(q)
      );
    });
  }, [filterStatus, records, searchTerm]);

  const handleRunPartnerCheck = async (item: ReferralVerificationRecord) => {
    if (!auth.currentUser) return;
    const recordKey = item.docId || item.ownerId;
    setCheckingUid(recordKey);
    setErrorMsg(null);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/admin/partnership-check', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          exnessEmail: item.exnessEmail,
          accountLogin: item.accountLogin,
        }),
      });
      const data = (await res.json().catch(() => null)) as
        | (AdminPartnerDiagnostic & { error?: string })
        | null;

      if (!res.ok || !data) {
        setErrorMsg(
          data?.error ||
            (isId
              ? 'Gagal memeriksa API Partnership Exness.'
              : 'Failed to check Exness Partnership API.')
        );
        return;
      }

      setDiagnosticByUid((prev) => ({ ...prev, [recordKey]: data }));
      if (!noteByUid[recordKey] && data.partnerNote) {
        setNoteByUid((prev) => ({ ...prev, [recordKey]: data.partnerNote }));
      }
      onNotify?.(
        data.partnershipMatched
          ? isId
            ? `Terdeteksi di Partnership Exness (${item.exnessEmail}).`
            : `Matched in Exness Partnership (${item.exnessEmail}).`
          : isId
            ? `Belum terdeteksi di API Partnership (${item.exnessEmail}).`
            : `Not yet matched in Partnership API (${item.exnessEmail}).`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Network error');
    } finally {
      setCheckingUid(null);
    }
  };

  const handleReviewDecision = async (
    item: ReferralVerificationRecord,
    decision: 'APPROVED' | 'REJECTED'
  ) => {
    const recordKey = item.docId || item.ownerId;
    setSavingUid(recordKey);
    setErrorMsg(null);
    try {
      const diag = diagnosticByUid[recordKey];
      const customNote = (noteByUid[recordKey] ?? '').trim();
      const fallbackNote =
        decision === 'APPROVED'
          ? isId
            ? 'Disetujui Admin: Referral Exness & deposit min. $100 terverifikasi.'
            : 'Approved by Admin: Exness referral & min. $100 deposit verified.'
          : isId
            ? 'Ditolak Admin: Pastikan akun terdaftar lewat tautan referral resmi & deposit min. $100.'
            : 'Rejected by Admin: Register via official referral link & complete min. $100 deposit.';

      await reviewReferralVerificationAsAdmin({
        docId: recordKey,
        targetUserId: item.ownerId,
        decision,
        partnershipMatched:
          decision === 'APPROVED'
            ? true
            : Boolean(diag?.partnershipMatched ?? item.partnershipMatched),
        ftdVerified:
          decision === 'APPROVED'
            ? true
            : Boolean(diag?.ftdVerified ?? item.ftdVerified),
        verifiedBalanceUsd:
          decision === 'APPROVED'
            ? Math.max(100, diag?.verifiedBalanceUsd ?? item.verifiedBalanceUsd ?? 100)
            : Number(diag?.verifiedBalanceUsd ?? item.verifiedBalanceUsd ?? 0),
        clientUid: diag?.clientUid || item.clientUid || '',
        partnerNote: customNote || fallbackNote,
      });

      onNotify?.(
        decision === 'APPROVED'
          ? isId
            ? `Akun ${item.exnessEmail} disetujui untuk Trade Real.`
            : `Approved ${item.exnessEmail} for Real Trading.`
          : isId
            ? `Pengajuan ${item.exnessEmail} ditolak.`
            : `Rejected request for ${item.exnessEmail}.`
      );
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to update decision');
    } finally {
      setSavingUid(null);
    }
  };

  if (!isVerifiedAdmin) {
    return (
      <div className="rounded-xl border border-rose-500/30 bg-white dark:bg-[#111827] p-6 text-center space-y-2">
        <ShieldAlert className="w-8 h-8 text-rose-500 mx-auto" />
        <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
          {isId ? 'Akses Terbatas Admin' : 'Admin Access Only'}
        </h2>
        <p className="text-xs text-slate-500 dark:text-slate-400">
          {isId
            ? 'Halaman ini hanya dapat diakses oleh akun Admin terverifikasi.'
            : 'This section is restricted to the verified platform Admin.'}
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-4 pb-20">
      {/* Header Banner */}
      <div className="rounded-xl border border-emerald-500/30 bg-white dark:bg-[#111827] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 shrink-0">
            <UserCheck className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h1 className="font-display font-bold text-base text-slate-900 dark:text-white">
              {isId
                ? 'Antrean Verifikasi Referral Exness (Admin)'
                : 'Admin Exness Referral Verification Queue'}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Admin: <span className="font-mono-num text-emerald-600 dark:text-emerald-400">{ADMIN_EMAIL}</span>
            </p>
          </div>
        </div>
        <span className="text-[11px] font-mono-num px-2.5 py-1 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400">
          Opsi 3 Hybrid · API + Manual
        </span>
      </div>

      {/* KPI Summary Cards */}
      <div className="grid grid-cols-3 gap-2.5">
        <div className="rounded-xl border border-amber-500/30 bg-white dark:bg-[#111827] p-3.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {isId ? 'Menunggu Review' : 'Pending'}
          </div>
          <div className="font-mono-num font-bold text-xl text-amber-600 dark:text-amber-400 mt-0.5">
            {counts.pending}
          </div>
        </div>
        <div className="rounded-xl border border-emerald-500/30 bg-white dark:bg-[#111827] p-3.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {isId ? 'Disetujui' : 'Approved'}
          </div>
          <div className="font-mono-num font-bold text-xl text-emerald-600 dark:text-emerald-400 mt-0.5">
            {counts.approved}
          </div>
        </div>
        <div className="rounded-xl border border-rose-500/30 bg-white dark:bg-[#111827] p-3.5">
          <div className="text-[11px] text-slate-500 dark:text-slate-400">
            {isId ? 'Ditolak' : 'Rejected'}
          </div>
          <div className="font-mono-num font-bold text-xl text-rose-500 mt-0.5">
            {counts.rejected}
          </div>
        </div>
      </div>

      {/* Filter & Search Bar */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5 space-y-3">
        <div className="flex flex-wrap items-center gap-1.5">
          {(
            [
              ['PENDING_ADMIN', isId ? `Menunggu (${counts.pending})` : `Pending (${counts.pending})`],
              ['APPROVED', isId ? `Disetujui (${counts.approved})` : `Approved (${counts.approved})`],
              ['REJECTED', isId ? `Ditolak (${counts.rejected})` : `Rejected (${counts.rejected})`],
              ['ALL', isId ? `Semua (${counts.total})` : `All (${counts.total})`],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setFilterStatus(key)}
              className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                filterStatus === key
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        <div>
          <label
            htmlFor="admin-referral-search"
            className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
          >
            {isId
              ? 'Cari berdasarkan Email Exness, Email Google, Nama, atau ID Akun MT5'
              : 'Filter by Exness Email, Google Email, Name, or MT5 Account ID'}
          </label>
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              id="admin-referral-search"
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              aria-label={isId ? 'Cari pengajuan verifikasi' : 'Search verification requests'}
              className="w-full pl-8 pr-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
            />
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400">
          {errorMsg}
        </div>
      )}

      {/* Verification Queue List */}
      {filteredRecords.length === 0 ? (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-8 text-center text-xs text-slate-500 dark:text-slate-400">
          {isId
            ? 'Belum ada pengajuan verifikasi pada filter ini.'
            : 'No verification requests in this filter.'}
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRecords.map((item) => {
            const recordKey = item.docId || item.ownerId;
            const isAdditionalAccount = Boolean(item.docId?.includes('_acc_'));
            const diag = diagnosticByUid[recordKey];
            const isChecking = checkingUid === recordKey;
            const isSaving = savingUid === recordKey;
            const noteVal = noteByUid[recordKey] ?? item.partnerNote ?? '';
            const statusColor =
              item.status === 'APPROVED'
                ? 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400 bg-emerald-500/10'
                : item.status === 'REJECTED'
                  ? 'border-rose-500/40 text-rose-600 dark:text-rose-400 bg-rose-500/10'
                  : 'border-amber-500/40 text-amber-600 dark:text-amber-400 bg-amber-500/10';

            return (
              <div
                key={recordKey}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3"
              >
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                        {item.userDisplayName}
                      </span>
                      {isAdditionalAccount && (
                        <span className="px-2 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-semibold">
                          {isId ? 'Akun Tambahan · Wajib Admin' : 'Additional Account · Admin Required'}
                        </span>
                      )}
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 break-all">
                      Google: <span className="font-mono-num">{item.userEmail}</span>
                    </div>
                    <div className="text-xs text-slate-700 dark:text-slate-200 break-all">
                      Exness: <span className="font-mono-num font-semibold">{item.exnessEmail}</span>
                      {item.accountLogin && item.accountLogin !== '0' && (
                        <>
                          {' '}
                          · ID <span className="font-mono-num font-semibold">#{item.accountLogin}</span>
                        </>
                      )}{' '}
                      · <span className="font-mono-num text-[11px] text-slate-500">{item.serverName}</span>
                    </div>
                  </div>

                  <span className={`px-2.5 py-1 rounded-md border text-[11px] font-mono-num font-semibold ${statusColor}`}>
                    {item.status === 'APPROVED'
                      ? isId
                        ? 'DISETUJUI'
                        : 'APPROVED'
                      : item.status === 'REJECTED'
                        ? isId
                          ? 'DITOLAK'
                          : 'REJECTED'
                        : isId
                          ? 'MENUNGGU'
                          : 'PENDING'}
                  </span>
                </div>

                {/* Live Partnership Diagnostic Box */}
                {diag && (
                  <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] p-3 text-[11px] space-y-1.5">
                    <div className="flex flex-wrap items-center gap-3 font-mono-num">
                      <span
                        className={
                          diag.partnershipMatched
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-rose-500 font-semibold'
                        }
                      >
                        Partner Match: {diag.partnershipMatched ? 'YA' : 'TIDAK'}
                      </span>
                      <span
                        className={
                          diag.ftdVerified
                            ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'text-amber-500 font-semibold'
                        }
                      >
                        FTD: {diag.ftdVerified ? 'YA' : 'BELUM'}
                      </span>
                      <span className="text-slate-600 dark:text-slate-300">
                        Client UID: {diag.clientUid || '-'}
                      </span>
                    </div>
                    {diag.matchedAccounts.length > 0 && (
                      <div className="font-mono-num text-slate-600 dark:text-slate-300">
                        {isId ? 'Akun Exness Terkait' : 'Linked Exness Accounts'}:{' '}
                        {diag.matchedAccounts.join(', ')}
                      </div>
                    )}
                    <p className="text-slate-600 dark:text-slate-400">{diag.partnerNote}</p>
                  </div>
                )}

                <div className="text-[11px] text-slate-500 dark:text-slate-400 flex flex-wrap items-center gap-3 font-mono-num">
                  <span className="inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {new Date(item.requestedAtMs || Date.now()).toLocaleString()}
                  </span>
                  {item.reviewedAtMs > 0 && (
                    <span>
                      {isId ? 'Direview' : 'Reviewed'}: {new Date(item.reviewedAtMs).toLocaleString()}
                    </span>
                  )}
                </div>

                {/* Admin Note Input (No placeholder attribute) */}
                <div>
                  <label
                    htmlFor={`note-${recordKey}`}
                    className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1"
                  >
                    {isId ? 'Catatan Verifikasi Admin' : 'Admin Verification Note'}
                  </label>
                  <input
                    id={`note-${recordKey}`}
                    type="text"
                    maxLength={280}
                    value={noteVal}
                    onChange={(e) =>
                      setNoteByUid((prev) => ({ ...prev, [recordKey]: e.target.value }))
                    }
                    aria-label={isId ? 'Catatan Verifikasi Admin' : 'Admin Verification Note'}
                    className="w-full px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
                  />
                </div>

                {/* Action Row */}
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    disabled={isChecking || isSaving}
                    onClick={() => {
                      void handleRunPartnerCheck(item);
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
                    <span>{isId ? 'Cek API Partner' : 'Check Partner API'}</span>
                  </button>

                  <button
                    type="button"
                    disabled={isSaving || item.status === 'APPROVED'}
                    onClick={() => {
                      void handleReviewDecision(item, 'APPROVED');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium cursor-pointer"
                  >
                    {item.status === 'APPROVED' ? (
                      <ShieldCheck className="w-3.5 h-3.5" />
                    ) : (
                      <CheckCircle2 className="w-3.5 h-3.5" />
                    )}
                    <span>
                      {item.status === 'APPROVED'
                        ? isId
                          ? 'Sudah Disetujui'
                          : 'Approved'
                        : isId
                          ? 'Setujui Trade Real'
                          : 'Approve Real Trade'}
                    </span>
                  </button>

                  <button
                    type="button"
                    disabled={isSaving || item.status === 'REJECTED'}
                    onClick={() => {
                      void handleReviewDecision(item, 'REJECTED');
                    }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 disabled:opacity-50 text-rose-600 dark:text-rose-400 text-xs font-medium cursor-pointer"
                  >
                    <XCircle className="w-3.5 h-3.5" />
                    <span>{isId ? 'Tolak' : 'Reject'}</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
