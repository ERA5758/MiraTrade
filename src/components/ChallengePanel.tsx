import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getDisplayLocale } from '../i18n/language';
import {
  AlertTriangle,
  CheckCircle2,
  Gift,
  RefreshCw,
  ShieldAlert,
  Trophy,
  X,
  XCircle,
} from 'lucide-react';
import { formatMoney, maskAccountLogin } from '../utils/money';

export interface ChallengePanelProps {
  getToken: () => Promise<string>;
  accountLogin: string;
  accountType: string;
  connected: boolean;
  currency: string;
  balance: number;
  equity: number;
  onNotify?: (msg: string) => void;
  onOpenLiveConnect?: () => void;
}

interface ChallengeReport {
  finalEquity?: number;
  totalPnl?: number;
  totalPnlPct?: number;
  daysCompleted?: number;
  completedWithoutWd?: boolean;
}

interface ChallengeInfo {
  status?: string;
  dayNumber?: number;
  remainingDays?: number;
  currency?: string;
  initialBalance?: number;
  equity?: number;
  dailyPnl?: number;
  progressPct?: number;
  freeAdvancedUntilMs?: number;
  endAtMs?: number;
  discountEntitled?: boolean;
  discountPriceIdr?: number;
  dailyLossLimit?: number;
  dailyProfitLimit?: number;
  equityStopLevel?: number;
  registeredAtMs?: number | null;
  depositDeadlineMs?: number | null;
  depositWindowDays?: number;
  depositRemainingMs?: number;
  minBalance?: number | null;
  currentBalance?: number;
  shortfall?: number | null;
  currentEquity?: number | null;
  floatingPnl?: number | null;
  lastCheckedAtMs?: number | null;
  balanceUnreadable?: boolean;
  activatedAtMs?: number | null;
  report?: ChallengeReport | null;
}

interface ChallengeStatusResponse {
  ok?: boolean;
  quotaTotal?: number;
  quotaUsed?: number;
  quotaRemaining?: number;
  challenge?: ChallengeInfo | null;
  minBalance?: number;
  minCurrencyNote?: string;
  isAdmin?: boolean;
  error?: string;
  message?: string;
}

const TERMINAL_STATUSES = new Set([
  'DISQUALIFIED',
  'DISQUALIFIED_WD',
  'GUGUR',
  'COMPLETED',
  'FINISHED',
  'SELESAI',
  'STOPPED',
  'STOPPED_EQUITY',
  'FAILED',
  // EXPIRED (pendaftaran lewat batas deposit) bukan akhir: hak gratis
  // tidak terbakar, formulir daftar tampil lagi.
]);

function normalizeStatus(status?: string): string {
  return String(status || '').trim().toUpperCase();
}

function statusLabelId(status?: string): string {
  switch (normalizeStatus(status)) {
    case 'ACTIVE':
    case 'RUNNING':
    case 'ONGOING':
    case 'AKTIF':
      return 'Aktif';
    case 'DISQUALIFIED':
    case 'GUGUR':
      return 'Gugur';
    case 'COMPLETED':
    case 'FINISHED':
    case 'SELESAI':
      return 'Selesai';
    case 'STOPPED':
      return 'Dihentikan';
    case 'FAILED':
      return 'Berhenti';
    case 'EXPIRED':
      return 'Berakhir';
    case 'PENDING':
    case 'PENDING_DEPOSIT':
      return 'Menunggu deposit';
    case 'EXPIRED':
      return 'Pendaftaran kedaluwarsa';
    case 'DISQUALIFIED_WD':
      return 'Gugur';
    case 'STOPPED_EQUITY':
      return 'Berhenti (evaluasi)';
    default:
      return status ? String(status) : 'Aktif';
  }
}

function formatDateId(ms?: number): string | null {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return null;
  return new Date(ms).toLocaleDateString(getDisplayLocale(), {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  });
}

function formatDateTimeId(ms?: number | null): string | null {
  if (!ms || !Number.isFinite(ms) || ms <= 0) return null;
  return new Date(ms).toLocaleString(getDisplayLocale(), {
    day: 'numeric', month: 'long', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
}

function formatRemainingId(ms?: number): string {
  const total = Math.max(0, Math.floor((ms ?? 0) / 1000));
  const days = Math.floor(total / 86_400);
  const hours = Math.floor((total % 86_400) / 3_600);
  const minutes = Math.floor((total % 3_600) / 60);
  if (days > 0) return `${days} hari ${hours} jam`;
  if (hours > 0) return `${hours} jam ${minutes} menit`;
  return `${minutes} menit`;
}

function formatPct(value?: number, signed = false): string {
  const v = Number.isFinite(value) ? (value as number) : 0;
  const sign = v < 0 ? '-' : signed ? '+' : '';
  const num = Math.abs(v).toLocaleString(getDisplayLocale(), { maximumFractionDigits: 1 });
  return `${sign}${num}%`;
}

/**
 * Saldo minimum ikut respons server, dengan penjaga kewajaran mata uang:
 * IDR minimum Rp500.000, USD minimum $32. Bila minBalance dari server
 * tidak masuk akal untuk mata uang akun (mis. angka rupiah untuk akun USD),
 * pakai minimum baku mata uang tersebut agar tombol tidak terkunci keliru;
 * server tetap penentu akhir saat join.
 */
function effectiveMinBalance(currency: string, serverMin?: number): number {
  const c = String(currency || '').trim().toUpperCase();
  const fallback = c === 'IDR' ? 500_000 : c === 'USD' ? 32 : 0;
  if (!serverMin || !Number.isFinite(serverMin) || serverMin <= 0) return fallback;
  if (c === 'IDR' && serverMin < 10_000) return fallback;
  if (c === 'USD' && serverMin >= 10_000) return fallback;
  return serverMin;
}

export const ChallengePanel: React.FC<ChallengePanelProps> = ({
  getToken,
  accountLogin,
  accountType,
  connected,
  currency,
  balance,
  equity,
  onNotify,
  onOpenLiveConnect,
}) => {
  const [data, setData] = useState<ChallengeStatusResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [joining, setJoining] = useState(false);
  const [joinError, setJoinError] = useState<string | null>(null);
  const [riskConsent, setRiskConsent] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);

  const getTokenRef = useRef(getToken);
  getTokenRef.current = getToken;
  const onNotifyRef = useRef(onNotify);
  onNotifyRef.current = onNotify;
  const currencyRef = useRef(currency);
  currencyRef.current = currency;

  const loadStatus = useCallback(async (): Promise<boolean> => {
    setLoading(true);
    setLoadError(null);
    try {
      const token = await getTokenRef.current().catch(() => '');
      const cur = String(currencyRef.current || '').trim().toUpperCase();
      const res = await fetch(
        `/api/challenge/status${cur ? `?currency=${encodeURIComponent(cur)}` : ''}`,
        { headers: { Authorization: `Bearer ${token}` } },
      );
      const json = (await res.json().catch(() => null)) as ChallengeStatusResponse | null;
      if (!res.ok || !json || json.ok === false) {
        throw new Error(
          json?.error || json?.message || `Gagal memuat status challenge (${res.status}).`,
        );
      }
      setData(json);
      return true;
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Gagal memuat status challenge.');
      return false;
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  useEffect(() => {
    if (!helpOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setHelpOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [helpOpen]);

  const challenge = data?.challenge ?? null;
  const challengeStatus = normalizeStatus(challenge?.status);
  const isPendingDeposit = challengeStatus === 'PENDING_DEPOSIT';
  const isExpiredRegistration = challengeStatus === 'EXPIRED';
  const isTerminal = !!challenge && TERMINAL_STATUSES.has(challengeStatus);
  const isActive = !!challenge && !isTerminal && !isPendingDeposit && !isExpiredRegistration;

  const quotaTotal = data?.quotaTotal ?? 50;
  const quotaUsed = data?.quotaUsed ?? 0;
  const quotaRemaining =
    data?.quotaRemaining ?? Math.max(0, quotaTotal - quotaUsed);
  const quotaFull = !!data && quotaRemaining <= 0;

  const accountCurrency = String(currency || '').trim().toUpperCase() || 'USD';
  const challengeCurrency =
    String(challenge?.currency || '').trim().toUpperCase() || accountCurrency;
  const minBalance = effectiveMinBalance(accountCurrency, data?.minBalance);

  const isRealAccount = ['REAL', 'LIVE'].includes(
    String(accountType || '').trim().toUpperCase(),
  );
  const accountReady = connected && !!String(accountLogin || '').trim() && isRealAccount;
  // Daftar dulu, deposit sesudahnya diperbolehkan: saldo belum minimum
  // tidak menghalangi pendaftaran (maks deposit 3 hari sesudah daftar).
  const balanceReady = minBalance <= 0 || balance >= minBalance;

  const blockers: string[] = [];
  if (quotaFull) blockers.push('Kuota peserta sudah penuh.');
  if (!connected || !String(accountLogin || '').trim()) {
    blockers.push('Akun real belum terhubung.');
  } else if (!isRealAccount) {
    blockers.push('Akun yang terhubung masih demo/trial. Challenge hanya untuk akun real.');
  }
  if (!riskConsent) blockers.push('Centang persetujuan risiko untuk melanjutkan.');

  const canJoin =
    !!data && !loading && !joining &&
    (!challenge || isExpiredRegistration) && blockers.length === 0;

  const handleJoin = async () => {
    if (!canJoin) return;
    setJoining(true);
    setJoinError(null);
    try {
      const token = await getTokenRef.current().catch(() => '');
      const res = await fetch('/api/challenge/join', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ accountLogin, riskConsent: true }),
      });
      const json = (await res.json().catch(() => null)) as ChallengeStatusResponse | null;
      if (!res.ok || !json || json.ok === false) {
        throw new Error(
          json?.error || json?.message || `Gagal ikut challenge (${res.status}).`,
        );
      }
      if (json.challenge || typeof json.quotaRemaining === 'number') {
        setData((prev) => ({ ...(prev ?? {}), ...json }));
      } else {
        await loadStatus();
      }
      onNotifyRef.current?.(
        json.message ||
          'Berhasil ikut Mira Challenge 30 Hari. Gratis Advanced 30 hari aktif. Jangan WD sebelum hari ke-30.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal ikut challenge.';
      setJoinError(msg);
      onNotifyRef.current?.(msg);
    } finally {
      setJoining(false);
    }
  };

  const handleRecheck = async () => {
    setLoading(true);
    setJoinError(null);
    try {
      const token = await getTokenRef.current().catch(() => '');
      const res = await fetch('/api/challenge/recheck', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      const json = (await res.json().catch(() => null)) as ChallengeStatusResponse | null;
      if (!res.ok || !json || json.ok === false) {
        throw new Error(json?.error || json?.message || `Gagal cek saldo (${res.status}).`);
      }
      setData((prev) => ({ ...(prev ?? {}), ...json }));
      if (json.message) onNotifyRef.current?.(json.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal cek saldo.';
      setJoinError(msg);
      onNotifyRef.current?.(msg);
    } finally {
      setLoading(false);
    }
  };

  const handleCancelPending = async () => {
    setLoading(true);
    setJoinError(null);
    try {
      const token = await getTokenRef.current().catch(() => '');
      const res = await fetch('/api/challenge/cancel-pending', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({}),
      });
      const json = (await res.json().catch(() => null)) as ChallengeStatusResponse | null;
      if (!res.ok || !json || json.ok === false) {
        throw new Error(json?.error || json?.message || `Gagal membatalkan (${res.status}).`);
      }
      setData((prev) => ({ ...(prev ?? {}), ...json }));
      if (json.message) onNotifyRef.current?.(json.message);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal membatalkan pendaftaran.';
      setJoinError(msg);
      onNotifyRef.current?.(msg);
    } finally {
      setLoading(false);
    }
  };

  const discountPriceIdr = challenge?.discountPriceIdr ?? 118_000;
  const freeAdvancedUntil = formatDateId(challenge?.freeAdvancedUntilMs);
  const challengeEndDate = formatDateId(challenge?.endAtMs);
  const progressPct = Math.min(
    100,
    Math.max(0, Number.isFinite(challenge?.progressPct) ? (challenge?.progressPct as number) : 0),
  );
  const report = challenge?.report ?? null;

  const statBox = (label: string, value: React.ReactNode, valueClass = 'text-zinc-50') => (
    <div className="rounded-lg border border-amber-500/20 bg-black/40 px-3 py-2.5 min-w-0">
      <div className="text-[11px] text-zinc-400">{label}</div>
      <div className={`font-mono-num font-semibold text-sm mt-0.5 break-words ${valueClass}`}>
        {value}
      </div>
    </div>
  );

  return (
    <section className="rounded-xl border border-amber-500/40 bg-gradient-to-b from-[#17130a] to-[#0b0b0f] p-5 space-y-4 text-zinc-100 shadow-[0_0_24px_rgba(245,197,66,0.08)]">
      {/* Header */}
      <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3 min-w-0">
          <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-amber-300 to-yellow-600 flex items-center justify-center shrink-0">
            <Trophy className="w-5 h-5 text-black" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display font-bold text-lg leading-tight text-amber-100">
              Mira Challenge 30 Hari
            </h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Akun real · 30 hari · gratis Advanced selama challenge
            </p>
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void loadStatus()}
            disabled={loading}
            aria-label="Muat ulang status challenge"
            className="w-8 h-8 rounded-full border border-zinc-700 text-zinc-400 hover:text-amber-200 hover:border-amber-500/50 inline-flex items-center justify-center cursor-pointer transition-colors disabled:opacity-50"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => setHelpOpen(true)}
            aria-label="Penjelasan Mira Challenge 30 Hari"
            className="w-8 h-8 rounded-full border border-amber-500/60 text-amber-300 font-bold text-sm inline-flex items-center justify-center cursor-pointer hover:bg-amber-500/10 transition-colors"
          >
            ?
          </button>
        </div>
      </div>

      {/* Kuota + gratis Advanced */}
      <div className="rounded-lg border border-amber-500/25 bg-black/40 px-3.5 py-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className="inline-flex items-center gap-1.5 font-medium text-amber-200">
            <Gift className="w-4 h-4 text-amber-400" />
            Gratis Advanced 30 hari
          </span>
          <span className="font-mono-num text-zinc-300">
            {loading && !data
              ? 'Memuat kuota…'
              : data
                ? `Kuota tersisa ${quotaRemaining} dari ${quotaTotal} peserta`
                : 'Kuota belum terbaca'}
          </span>
        </div>
        {data && (
          <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
            <div
              className="h-full bg-gradient-to-r from-amber-400 to-yellow-600 transition-all"
              style={{
                width: `${Math.min(100, Math.max(0, (quotaUsed / Math.max(1, quotaTotal)) * 100))}%`,
              }}
            />
          </div>
        )}
      </div>

      {loadError && data && (
        <p className="text-[11px] leading-relaxed text-rose-300">
          Gagal memuat ulang status: {loadError} Data terakhir tetap ditampilkan.
        </p>
      )}

      {loading && !data ? (
        <p className="text-xs text-zinc-400 py-2">Memuat status challenge…</p>
      ) : loadError && !data ? (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-3 space-y-2.5">
          <p className="text-xs leading-relaxed text-rose-200">{loadError}</p>
          <button
            type="button"
            onClick={() => void loadStatus()}
            className="min-h-[40px] px-4 py-2 rounded-lg border border-rose-400/50 text-rose-100 text-xs font-medium cursor-pointer hover:bg-rose-500/10 transition-colors"
          >
            Coba Lagi
          </button>
        </div>
      ) : isPendingDeposit && challenge ? (
        /* ===== Terdaftar, menunggu deposit ===== */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-400/10 px-2.5 py-1 text-[11px] font-semibold text-amber-200">
              <RefreshCw className="w-3.5 h-3.5" />
              Status: Menunggu deposit
            </span>
            <span className="font-mono-num text-xs text-zinc-300">
              Sisa waktu deposit {formatRemainingId(challenge.depositRemainingMs)}
            </span>
          </div>

          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 pr-16 space-y-1.5">
            <p className="text-sm leading-relaxed font-semibold text-amber-100">
              Pendaftaran tercatat dan kuota Anda terikat. Deposit sampai{' '}
              {formatMoney(challenge.minBalance ?? minBalance, { currency: challengeCurrency })}{' '}
              maks 3 hari sejak daftar
              {formatDateTimeId(challenge.depositDeadlineMs)
                ? ` (batas ${formatDateTimeId(challenge.depositDeadlineMs)} WIB)`
                : ''}
              .
            </p>
            {(challenge.shortfall ?? 0) > 0 && !challenge.balanceUnreadable && (
              <p className="text-sm leading-relaxed font-bold text-amber-200">
                Kekurangan persis:{' '}
                {formatMoney(challenge.shortfall ?? 0, { currency: challengeCurrency })}{' '}
                lagi dari saldo terbaca. Deposit sebesar itu (atau lebih), lalu cek saldo.
              </p>
            )}
            {challenge.balanceUnreadable && (
              <p className="text-xs leading-relaxed font-semibold text-rose-200">
                Saldo belum terbaca dari broker pada cek terakhir (akun belum
                terhubung/online). Angka saldo di bawah adalah bacaan terakhir,
                bukan keadaan sekarang. Hubungkan ulang akun real lalu cek lagi.
              </p>
            )}
            {data?.isAdmin && (
              <p className="text-xs leading-relaxed text-cyan-100/90">
                Catatan superadmin: ini pendaftaran Challenge pelanggan. Challenge
                LIVE Modal Rp500 Ribu yang sedang berjalan itu terpisah dan tidak
                berubah oleh status ini. Bila pendaftaran ini tidak sengaja, batalkan
                di bawah supaya kuota peserta lepas.
              </p>
            )}
            <p className="text-xs leading-relaxed text-amber-100/90">
              Challenge 30 hari dan gratis Advanced aktif otomatis sesudah saldo minimum
              terverifikasi. Lewat batas 3 hari tanpa deposit terverifikasi, pendaftaran
              kedaluwarsa dan kuota lepas — hak gratis tidak terbakar, boleh daftar lagi.
            </p>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            {statBox(
              'Saldo terbaca',
              formatMoney(challenge.currentBalance ?? balance, { currency: challengeCurrency }),
            )}
            {statBox(
              'Target deposit',
              formatMoney(challenge.minBalance ?? minBalance, { currency: challengeCurrency }),
            )}
            {statBox(
              'Kekurangan',
              (challenge.shortfall ?? 0) > 0
                ? formatMoney(challenge.shortfall ?? 0, { currency: challengeCurrency })
                : 'Sudah cukup',
              (challenge.shortfall ?? 0) > 0 ? 'text-amber-300' : 'text-emerald-400',
            )}
            {statBox('Kuota', 'Terikat untuk Anda')}
            {statBox(
              'Ekuitas terbaca',
              challenge.currentEquity != null
                ? formatMoney(challenge.currentEquity, { currency: challengeCurrency })
                : '-',
            )}
            {statBox(
              'Floating P/L',
              challenge.floatingPnl != null
                ? formatMoney(challenge.floatingPnl, { currency: challengeCurrency, signed: true })
                : '-',
              (challenge.floatingPnl ?? 0) < 0 ? 'text-rose-400' : 'text-emerald-400',
            )}
            {statBox('Sisa waktu', formatRemainingId(challenge.depositRemainingMs))}
            {statBox(
              'Dicek terakhir',
              challenge.lastCheckedAtMs
                ? `${formatDateTimeId(challenge.lastCheckedAtMs)} WIB`
                : 'Belum dicek',
            )}
          </div>
          <p className="text-[11px] leading-relaxed text-zinc-500">
            Aktivasi dinilai dari SALDO (bukan ekuitas/floating): saldo harus
            mencapai target. Floating negatif tidak mengurangi saldo, tetapi
            posisi yang ditutup rugi akan mengurangi saldo.
          </p>

          <button
            type="button"
            onClick={() => void handleRecheck()}
            disabled={loading}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-gradient-to-r from-amber-400 to-yellow-600 text-black text-sm font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-40"
          >
            {loading && <RefreshCw className="w-4 h-4 animate-spin" />}
            <span>Sudah Deposit? Cek Saldo &amp; Aktifkan</span>
          </button>
          {joinError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-200">
              {joinError}
            </div>
          )}
          <button
            type="button"
            onClick={() => void handleCancelPending()}
            disabled={loading}
            className="w-full min-h-[40px] py-2 px-4 rounded-lg border border-zinc-600 text-zinc-200 text-xs font-semibold cursor-pointer disabled:opacity-40"
          >
            Batalkan Pendaftaran (kuota lepas, hak gratis tidak terbakar)
          </button>
          <p className="text-[11px] leading-relaxed text-zinc-500">
            Server juga memeriksa saldo berkala, jadi aktivasi berjalan otomatis tanpa
            menekan tombol ini. Aturan challenge (lot 0,01, maks 3 posisi, jangan WD)
            berlaku sejak aktivasi.
          </p>
        </div>
      ) : isActive && challenge ? (
        /* ===== Challenge aktif ===== */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-400/40 bg-emerald-400/10 px-2.5 py-1 text-[11px] font-semibold text-emerald-300">
              <CheckCircle2 className="w-3.5 h-3.5" />
              Status: {statusLabelId(challenge.status)}
            </span>
            <span className="font-mono-num text-xs text-zinc-300">
              Hari ke-{challenge.dayNumber ?? '-'} dari 30 · sisa {challenge.remainingDays ?? '-'} hari
            </span>
          </div>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-[11px] text-zinc-400">
              <span>Progress challenge</span>
              <span className="font-mono-num font-semibold text-amber-200">
                {formatPct(progressPct)}
              </span>
            </div>
            <div className="h-2 rounded-full bg-zinc-800 overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-amber-400 to-yellow-600 transition-all"
                style={{ width: `${progressPct}%` }}
              />
            </div>
          </div>

          <div className="grid grid-cols-2 md:grid-cols-4 gap-2.5">
            {statBox(
              'Modal awal',
              formatMoney(challenge.initialBalance ?? 0, { currency: challengeCurrency }),
            )}
            {statBox(
              'Ekuitas sekarang',
              formatMoney(challenge.equity ?? equity, { currency: challengeCurrency }),
            )}
            {statBox(
              'P/L hari ini',
              formatMoney(challenge.dailyPnl ?? 0, {
                currency: challengeCurrency,
                signed: true,
              }),
              (challenge.dailyPnl ?? 0) < 0 ? 'text-rose-400' : 'text-emerald-400',
            )}
            {statBox('Sisa hari', `${challenge.remainingDays ?? '-'} hari`)}
          </div>

          <ul className="text-xs leading-relaxed text-zinc-300 space-y-1">
            <li>
              Aturan: lot 0,01 · maks 3 posisi bersamaan
              {challenge.dailyLossLimit != null &&
                ` · batas rugi harian ${formatMoney(challenge.dailyLossLimit, { currency: challengeCurrency })}`}
              {challenge.dailyProfitLimit != null &&
                ` · batas profit harian ${formatMoney(challenge.dailyProfitLimit, { currency: challengeCurrency })}`}
              {challenge.equityStopLevel != null &&
                ` · berhenti di ekuitas ${formatMoney(challenge.equityStopLevel, { currency: challengeCurrency })} (50% modal awal)`}
              .
            </li>
            {freeAdvancedUntil && (
              <li>
                Gratis Advanced aktif sampai{' '}
                <span className="font-semibold text-amber-200">{freeAdvancedUntil}</span>.
              </li>
            )}
            {challengeEndDate && <li>Challenge selesai pada {challengeEndDate}.</li>}
            <li>
              Selesai 30 hari tanpa WD: diskon 80% Advanced bulan berikutnya, jadi{' '}
              {formatMoney(discountPriceIdr, { currency: 'IDR' })}.
            </li>
          </ul>

          <div className="rounded-lg border-2 border-rose-500/70 bg-rose-500/15 px-4 py-3 flex items-start gap-2.5">
            <ShieldAlert className="w-5 h-5 text-rose-400 shrink-0 mt-0.5" />
            <p className="text-sm leading-relaxed font-semibold text-rose-100">
              JANGAN WD sebelum hari ke-30 selesai. Penarikan dana (WD) sebelum challenge
              selesai membuat challenge GUGUR dan gratis Advanced dicabut.
            </p>
          </div>
        </div>
      ) : isTerminal && challenge ? (
        /* ===== Challenge gugur / selesai ===== */
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span
              className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ${
                challengeStatus === 'COMPLETED' ||
                challengeStatus === 'FINISHED' ||
                challengeStatus === 'SELESAI'
                  ? 'border-amber-400/50 bg-amber-400/10 text-amber-200'
                  : 'border-rose-400/50 bg-rose-400/10 text-rose-300'
              }`}
            >
              {challengeStatus === 'COMPLETED' ||
              challengeStatus === 'FINISHED' ||
              challengeStatus === 'SELESAI' ? (
                <CheckCircle2 className="w-3.5 h-3.5" />
              ) : (
                <XCircle className="w-3.5 h-3.5" />
              )}
              Status: {statusLabelId(challenge.status)}
            </span>
            <span className="font-mono-num text-xs text-zinc-300">
              Hari ke-{challenge.dayNumber ?? '-'} dari 30
            </span>
          </div>

          {challengeStatus === 'DISQUALIFIED' || challengeStatus === 'GUGUR' ? (
            <p className="text-xs leading-relaxed text-zinc-300">
              Challenge dinyatakan gugur. Gratis Advanced dari challenge ini dicabut.
            </p>
          ) : (
            <p className="text-xs leading-relaxed text-zinc-300">
              Challenge sudah berakhir. Berikut rapor akhirnya.
            </p>
          )}

          {report && (
            <div className="space-y-2.5">
              <div className="text-xs font-semibold text-amber-200">Rapor Akhir</div>
              <div className="grid grid-cols-2 md:grid-cols-3 gap-2.5">
                {statBox(
                  'Modal awal',
                  formatMoney(challenge.initialBalance ?? 0, { currency: challengeCurrency }),
                )}
                {statBox(
                  'Ekuitas akhir',
                  formatMoney(report.finalEquity ?? challenge.equity ?? 0, {
                    currency: challengeCurrency,
                  }),
                )}
                {statBox(
                  'Total P/L',
                  `${formatMoney(report.totalPnl ?? 0, { currency: challengeCurrency, signed: true })} (${formatPct(report.totalPnlPct, true)})`,
                  (report.totalPnl ?? 0) < 0 ? 'text-rose-400' : 'text-emerald-400',
                )}
                {statBox('Hari diselesaikan', `${report.daysCompleted ?? '-'} dari 30 hari`)}
                {statBox(
                  'Selesai tanpa WD',
                  report.completedWithoutWd ? 'Ya' : 'Tidak',
                  report.completedWithoutWd ? 'text-emerald-400' : 'text-rose-400',
                )}
                {statBox('Progress', formatPct(progressPct))}
              </div>
            </div>
          )}

          {challenge.discountEntitled && (
            <div className="rounded-lg border border-amber-400/50 bg-amber-400/10 px-4 py-3 flex items-start gap-2.5">
              <Gift className="w-5 h-5 text-amber-300 shrink-0 mt-0.5" />
              <p className="text-xs leading-relaxed text-amber-100">
                Selamat, kamu berhak atas diskon 80% Advanced bulan berikutnya: cukup bayar{' '}
                <span className="font-mono-num font-bold">
                  {formatMoney(discountPriceIdr, { currency: 'IDR' })}
                </span>
                .
              </p>
            </div>
          )}
          {freeAdvancedUntil && (
            <p className="text-xs text-zinc-400">
              Gratis Advanced dari challenge berlaku sampai {freeAdvancedUntil}.
            </p>
          )}
        </div>
      ) : (
        /* ===== Belum ikut: aturan, peringatan, persetujuan, tombol ===== */
        <div className="space-y-4">
          {isExpiredRegistration && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs leading-relaxed text-amber-100">
              Pendaftaran sebelumnya kedaluwarsa karena batas deposit 3 hari lewat.
              Kuota sudah lepas dan hak gratis Anda tidak terbakar — silakan daftar lagi.
            </div>
          )}
          <div className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs leading-relaxed text-emerald-100">
            <strong>Daftar dulu, deposit sesudahnya diperbolehkan.</strong> Pendaftaran
            tercatat dan kuota terikat walau saldo belum{' '}
            {minBalance > 0
              ? formatMoney(minBalance, { currency: accountCurrency })
              : 'mencapai minimum'}
            ; deposit maks 3 hari sejak daftar. Challenge dan gratis Advanced aktif
            sesudah saldo minimum terverifikasi. Lewat 3 hari pendaftaran kedaluwarsa
            dan kuota lepas.
          </div>
          <ul className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-1.5 text-xs leading-relaxed text-zinc-200">
            <li>• Lot 0,01, maks 3 posisi bersamaan</li>
            <li>• Ada batas rugi harian &amp; batas profit harian</li>
            <li>• Berhenti bila ekuitas turun ke 50% modal awal</li>
            <li>
              • Deposit sampai saldo minimum{' '}
              {minBalance > 0
                ? formatMoney(minBalance, { currency: accountCurrency })
                : 'sesuai ketentuan'}{' '}
              maks 3 hari sesudah daftar
            </li>
          </ul>
          {data?.minCurrencyNote && (
            <p className="-mt-2 text-[11px] leading-relaxed text-zinc-500">
              {data.minCurrencyNote}
            </p>
          )}

          {/* Peringatan uang — tampil penuh, tidak disembunyikan */}
          <div className="rounded-lg border border-rose-500/50 bg-rose-500/10 px-4 py-3 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-bold text-rose-200">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              Peringatan Risiko — Baca Sebelum Ikut
            </div>
            <ul className="text-xs leading-relaxed text-rose-100/90 space-y-1 list-disc pl-4">
              <li>
                Challenge memakai <strong>akun real dengan uang asli</strong>. Saldo kamu
                bisa berkurang dan kamu bisa rugi.
              </li>
              <li>
                Ini <strong>bukan janji profit</strong>. Hasil trading tidak dijamin, bisa
                profit bisa rugi.
              </li>
              <li>
                <strong>WD (penarikan dana) sebelum hari ke-30 selesai = challenge gugur</strong>{' '}
                dan gratis Advanced dicabut.
              </li>
              <li>
                Selesai 30 hari tanpa WD berhak diskon 80% Advanced bulan berikutnya, jadi{' '}
                {formatMoney(118_000, { currency: 'IDR' })}.
              </li>
            </ul>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-zinc-400">
            <span className="font-mono-num">
              {accountReady
                ? `Akun real ${maskAccountLogin(accountLogin)} · Saldo ${formatMoney(balance, { currency: accountCurrency })} · Ekuitas ${formatMoney(equity, { currency: accountCurrency })}`
                : 'Akun real belum siap untuk challenge.'}
            </span>
            {!accountReady && onOpenLiveConnect && (
              <button
                type="button"
                onClick={onOpenLiveConnect}
                className="min-h-[36px] px-3 py-1.5 rounded-lg border border-amber-500/50 text-amber-200 text-[11px] font-medium cursor-pointer hover:bg-amber-500/10 transition-colors"
              >
                Hubungkan Akun Real
              </button>
            )}
          </div>

          <label className="flex items-start gap-2.5 rounded-lg border border-zinc-700 bg-black/40 px-3.5 py-3 cursor-pointer">
            <input
              type="checkbox"
              checked={riskConsent}
              onChange={(e) => setRiskConsent(e.target.checked)}
              className="mt-0.5 w-4 h-4 shrink-0 accent-amber-500 cursor-pointer"
            />
            <span className="text-xs leading-relaxed text-zinc-200">
              Saya paham dan setuju: ini akun real dengan uang asli yang bisa rugi, bukan
              janji profit, dan WD sebelum hari ke-30 membuat challenge gugur serta gratis
              Advanced dicabut.
            </span>
          </label>

          {joinError && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-3.5 py-2.5 text-xs leading-relaxed text-rose-200">
              {joinError}
            </div>
          )}

          <button
            type="button"
            onClick={() => void handleJoin()}
            disabled={!canJoin}
            className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-gradient-to-r from-amber-400 to-yellow-600 text-black text-sm font-bold inline-flex items-center justify-center gap-2 transition-opacity cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {joining && <RefreshCw className="w-4 h-4 animate-spin" />}
            <span>
              {joining
                ? 'Mendaftarkan…'
                : quotaFull
                  ? 'Kuota Penuh'
                  : balanceReady
                    ? 'Ikut Mira Challenge 30 Hari'
                    : 'Daftar Dulu, Deposit Maks 3 Hari'}
            </span>
          </button>

          {blockers.length > 0 && (
            <ul className="text-[11px] leading-relaxed text-zinc-500 space-y-0.5">
              {blockers.map((b) => (
                <li key={b}>• {b}</li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* Popup penjelasan panjang */}
      {helpOpen && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/70 p-3"
          onClick={() => setHelpOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Penjelasan Mira Challenge 30 Hari"
            className="w-full max-w-lg max-h-[85dvh] overflow-y-auto rounded-2xl border border-amber-500/40 bg-[#101014] p-5 space-y-4 text-zinc-100"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="font-display font-bold text-base text-amber-100">
                Mira Challenge 30 Hari
              </h3>
              <button
                type="button"
                onClick={() => setHelpOpen(false)}
                aria-label="Tutup penjelasan"
                className="w-8 h-8 rounded-full border border-zinc-700 text-zinc-300 inline-flex items-center justify-center cursor-pointer hover:border-amber-500/50 hover:text-amber-200 transition-colors shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3 text-xs leading-relaxed text-zinc-300">
              <p>
                Mira Challenge 30 Hari adalah tantangan disiplin trading selama 30 hari di
                akun real kamu sendiri. Selama challenge berjalan, kamu mendapat{' '}
                <strong className="text-amber-200">gratis paket Advanced 30 hari</strong>.
                Kuota peserta terbatas — sisa kuota asli tampil di panel ini dan tombol Ikut
                mati bila kuota sudah penuh.
              </p>
              <div>
                <div className="font-semibold text-zinc-100 mb-1">Syarat ikut</div>
                <ul className="list-disc pl-4 space-y-1">
                  <li>Akun real (bukan demo/trial) sudah terhubung di MiraTrade.</li>
                  <li>
                    Daftar dulu, deposit sesudahnya diperbolehkan: saldo minimum{' '}
                    {minBalance > 0
                      ? formatMoney(minBalance, { currency: accountCurrency })
                      : 'sesuai ketentuan server'}{' '}
                    harus terverifikasi maks 3 hari sesudah daftar. Kuota terikat sejak
                    pendaftaran; lewat batas, pendaftaran kedaluwarsa, kuota lepas, dan
                    hak gratis tidak terbakar sehingga boleh daftar lagi. Challenge dan
                    gratis Advanced aktif sesudah deposit terverifikasi.
                    {data?.minCurrencyNote ? ` (${data.minCurrencyNote})` : ''}.
                  </li>
                  <li>Mencentang persetujuan risiko sebelum menekan tombol Ikut.</li>
                </ul>
              </div>
              <div>
                <div className="font-semibold text-zinc-100 mb-1">Aturan trading</div>
                <ul className="list-disc pl-4 space-y-1">
                  <li>Lot 0,01 dengan maks 3 posisi bersamaan.</li>
                  <li>
                    Ada batas rugi harian dan batas profit harian. Bila salah satu batas
                    tercapai, trading hari itu dihentikan sesuai aturan challenge. Nominal
                    batas tampil di panel setelah challenge aktif.
                  </li>
                  <li>
                    Bila ekuitas turun sampai 50% dari modal awal, challenge berhenti untuk
                    melindungi sisa modal kamu.
                  </li>
                  <li>
                    Progress, hari ke berapa, ekuitas, dan P/L hari ini bisa dipantau
                    langsung di panel ini.
                  </li>
                </ul>
              </div>
              <div>
                <div className="font-semibold text-zinc-100 mb-1">WD dan hadiah selesai</div>
                <ul className="list-disc pl-4 space-y-1">
                  <li>
                    <strong className="text-rose-300">
                      WD (penarikan dana) sebelum hari ke-30 selesai membuat challenge gugur
                    </strong>{' '}
                    dan gratis Advanced dicabut, berapa pun nominal WD-nya.
                  </li>
                  <li>
                    Selesai penuh 30 hari tanpa WD berhak atas diskon 80% paket Advanced
                    bulan berikutnya, jadi {formatMoney(118_000, { currency: 'IDR' })}.
                  </li>
                  <li>
                    Setelah challenge selesai atau gugur, rapor akhir tampil di panel ini:
                    ekuitas akhir, total P/L, hari yang diselesaikan, dan status tanpa WD.
                  </li>
                </ul>
              </div>
              <div className="rounded-lg border border-rose-500/50 bg-rose-500/10 px-3.5 py-3">
                <div className="font-semibold text-rose-200 mb-1">Risiko uang asli</div>
                <p className="text-rose-100/90">
                  Challenge ini memakai akun real dengan uang asli. Kamu bisa rugi dan saldo
                  bisa berkurang. Challenge, gratis Advanced, dan diskon bukan janji profit
                  dan tidak menjamin hasil trading apa pun. Ikut hanya dengan dana yang siap
                  menanggung risiko, dan keputusan ikut sepenuhnya di tangan kamu.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setHelpOpen(false)}
              className="w-full min-h-[44px] py-2.5 px-4 rounded-lg bg-gradient-to-r from-amber-400 to-yellow-600 text-black text-sm font-bold cursor-pointer"
            >
              Paham, Tutup
            </button>
          </div>
        </div>
      )}
    </section>
  );
};

export default ChallengePanel;
