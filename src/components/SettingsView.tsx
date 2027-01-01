import React, { useEffect, useRef, useState } from 'react';
import { formatMoney, getActiveAccountCurrency, isIdrCurrency } from '../utils/money';
import {
  Sun,
  Moon,
  LogIn,
  LogOut,
  ShieldCheck,
  Globe,
  CreditCard,
  Bell,
  Volume2,
  Music2,
  Play,
  Upload,
  Trash2,
  Download,
  FileSpreadsheet,
  Compass,
  MessageCircle,
  RefreshCw,
} from 'lucide-react';
import {
  getSymbolMeta,
  type Language,
  type ThemeMode,
  type PlanId,
  type BillingCycle,
  type OrderSoundPreset,
  type ClosedTrade,
} from '../types/trading';
import { t } from '../i18n/translations';
import { PWAInstallButton } from './PWAInstallButton';
import { PasswordSecurityPanel } from './PasswordSecurityPanel';
import { SOUND_PRESET_OPTIONS } from './OrderNotifications';
import { evaluatePlanValidity } from '../utils/planValidity';
import { HelpTip } from './HelpTip';
import { HELP_TOPICS } from './helpContent';
import {
  isPushSupported,
  sendTestOrderPush,
  subscribeToOrderPushDetailed,
} from '../services/pushNotifications';

interface SettingsViewProps {
  theme: ThemeMode;
  onToggleTheme: () => void;
  language: Language;
  onToggleLanguage: () => void;
  user: any;
  onSignIn: () => void;
  onSignOut: () => void;
  planId: PlanId;
  billingCycle: BillingCycle;
  onSelectPlan: (plan: PlanId) => void;
  onChangeBillingCycle: (cycle: BillingCycle) => void;
  onOpenPlansModal: () => void;
  orderSoundEnabled: boolean;
  onToggleOrderSound: () => void;
  orderSoundPreset: OrderSoundPreset;
  onSelectOrderSoundPreset: (preset: OrderSoundPreset) => void;
  onPreviewOrderSound: (preset: OrderSoundPreset) => void;
  hasCustomTpAudio: boolean;
  customTpAudioName: string | null;
  onUploadCustomTpAudio: (dataUrl: string, fileName: string) => void;
  onClearCustomTpAudio: () => void;
  browserNotifEnabled: boolean;
  onToggleBrowserNotif: () => void;
  closedTrades: ClosedTrade[];
  subscriptionExpiresAtMs?: number | null;
  firstLiveConnectedAtMs?: number | null;
  onNotify?: (msg: string) => void;
  onReplayTour?: () => void;
  onShowOnboardingGuide?: () => void;
}

function escapeCsvCell(val: string | number | undefined): string {
  const str = val === undefined || val === null ? '' : String(val);
  if (str.includes(',') || str.includes('"') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  theme,
  onToggleTheme,
  language,
  onToggleLanguage,
  user,
  onSignIn,
  onSignOut,
  planId,
  billingCycle,
  onOpenPlansModal,
  orderSoundEnabled,
  onToggleOrderSound,
  orderSoundPreset,
  onSelectOrderSoundPreset,
  onPreviewOrderSound,
  hasCustomTpAudio,
  customTpAudioName,
  onUploadCustomTpAudio,
  onClearCustomTpAudio,
  browserNotifEnabled,
  onToggleBrowserNotif,
  closedTrades,
  subscriptionExpiresAtMs,
  firstLiveConnectedAtMs,
  onNotify,
  onReplayTour,
  onShowOnboardingGuide,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [exportSymbolFilter, setExportSymbolFilter] = useState<string>('ALL');
  const isId = language === 'id';
  const [pushTestBusy, setPushTestBusy] = useState(false);
  const [pushTestResult, setPushTestResult] = useState<string | null>(null);
  const [notifPermission, setNotifPermission] = useState<NotificationPermission | 'unsupported'>(
    () =>
      typeof window !== 'undefined' && 'Notification' in window
        ? Notification.permission
        : 'unsupported'
  );

  // Izin bisa berubah di pengaturan HP/browser atau setelah toggle dinyalakan;
  // baca ulang supaya keadaan toggle dan kunci tombol uji selalu jujur.
  useEffect(() => {
    const refresh = () =>
      setNotifPermission(
        typeof window !== 'undefined' && 'Notification' in window
          ? Notification.permission
          : 'unsupported'
      );
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [browserNotifEnabled]);

  const pushTestLockedReason = !browserNotifEnabled
    ? isId
      ? 'Nyalakan Notifikasi Browser / HP dulu.'
      : 'Turn on Device Push Notifications first.'
    : notifPermission !== 'granted' || !isPushSupported()
      ? isId
        ? 'Izinkan notifikasi di pengaturan HP/browser dulu.'
        : 'Allow notifications in device/browser settings first.'
      : !user?.getIdToken
        ? isId
          ? 'Masuk Google dulu untuk mendaftarkan perangkat.'
          : 'Sign in with Google to register this device.'
        : null;

  const handleSendPushTest = async () => {
    if (pushTestBusy) return;
    if (pushTestLockedReason) {
      setPushTestResult(pushTestLockedReason);
      return;
    }
    setPushTestBusy(true);
    setPushTestResult(null);
    try {
      const idToken = await user.getIdToken();
      // Re-register this device first so the test also proves fresh
      // registration, not only a stale subscription from an earlier open.
      const subResult = await subscribeToOrderPushDetailed(idToken);
      if (!subResult.ok) {
        setPushTestResult(
          subResult.error ||
            (isId
              ? 'Gagal mendaftarkan perangkat ke layanan push.'
              : 'Failed to register this device for push notifications.')
        );
        return;
      }
      const result = await sendTestOrderPush(idToken);
      const detail =
        typeof result.registered === 'number'
          ? isId
            ? ` Terdaftar: ${result.registered}, terkirim: ${result.sent ?? 0}, gagal: ${result.failed ?? 0}, kedaluwarsa: ${result.expired ?? 0}.`
            : ` Registered: ${result.registered}, sent: ${result.sent ?? 0}, failed: ${result.failed ?? 0}, expired: ${result.expired ?? 0}.`
          : '';
      const errDetail = result.lastError
        ? ` (${result.lastStatusCode ? `${result.lastStatusCode}: ` : ''}${result.lastError})`
        : '';
      setPushTestResult(
        `${result.message || result.error || (isId ? 'Tidak ada balasan dari server.' : 'No response from server.')}${detail}${errDetail}`
      );
    } catch {
      setPushTestResult(
        isId
          ? 'Gagal menghubungi server. Periksa koneksi lalu coba lagi.'
          : 'Could not reach the server. Check your connection and try again.'
      );
    } finally {
      setPushTestBusy(false);
    }
  };

  const [waSettings, setWaSettings] = useState<any>(null);
  const [waGroups, setWaGroups] = useState<any[]>([]);
  const [waGroupsLoading, setWaGroupsLoading] = useState(false);
  const [waGroupsMessage, setWaGroupsMessage] = useState<string | null>(null);
  const [waShowGroupPicker, setWaShowGroupPicker] = useState(false);
  const [waBusy, setWaBusy] = useState(false);
  const [waReconnecting, setWaReconnecting] = useState(false);
  const [waMessage, setWaMessage] = useState<string | null>(null);
  const [waControlNumber, setWaControlNumber] = useState('');
  const [waControlCode, setWaControlCode] = useState('');
  const [waMessageOk, setWaMessageOk] = useState(false);
  // State OTP pending lokal: kolom kode harus langsung muncul sesudah
  // Kirim OTP berhasil dan bertahan refresh, tidak menunggu server
  // melaporkan otpPending (bacaan pengaturan bisa basi). Hanya waktu
  // kedaluwarsa + tujuan + nomor tersamar yang disimpan, bukan kode.
  const WA_CONTROL_OTP_KEY = 'miratrade_wa_control_otp_pending';
  const [waControlOtpPending, setWaControlOtpPending] = useState<{
    expiresAtMs: number;
    purpose: string;
    numberMasked: string;
  } | null>(() => {
    try {
      const raw = window.localStorage.getItem(WA_CONTROL_OTP_KEY);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      if (parsed && Number(parsed.expiresAtMs) > Date.now()) return parsed;
      window.localStorage.removeItem(WA_CONTROL_OTP_KEY);
    } catch { /* abaikan */ }
    return null;
  });
  const [waControlNow, setWaControlNow] = useState(Date.now());
  const waActionRef = useRef(false);

  const persistWaControlOtpPending = (pending: typeof waControlOtpPending) => {
    setWaControlOtpPending(pending);
    try {
      if (pending) window.localStorage.setItem(WA_CONTROL_OTP_KEY, JSON.stringify(pending));
      else window.localStorage.removeItem(WA_CONTROL_OTP_KEY);
    } catch { /* abaikan */ }
  };

  useEffect(() => {
    if (!waControlOtpPending) return;
    const timer = window.setInterval(() => {
      setWaControlNow(Date.now());
      if (waControlOtpPending.expiresAtMs <= Date.now()) persistWaControlOtpPending(null);
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waControlOtpPending?.expiresAtMs]);

  // Server melaporkan OTP pending (mis. diminta dari perangkat lain):
  // adopsi ke state lokal supaya kolom kode tetap muncul sesudah refresh.
  useEffect(() => {
    const control = waSettings?.control;
    if (control?.otpPending && Number(control.otpExpiresAtMs) > Date.now()) {
      if (!waControlOtpPending || waControlOtpPending.expiresAtMs !== Number(control.otpExpiresAtMs)) {
        persistWaControlOtpPending({
          expiresAtMs: Number(control.otpExpiresAtMs),
          purpose: control.otpPurpose || 'register',
          numberMasked: control.otpNumberMasked || '',
        });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waSettings?.control?.otpPending, waSettings?.control?.otpExpiresAtMs]);

  const waApi = async (path: string, body?: any) => {
    const idToken = await user.getIdToken();
    const r = await fetch(path, {
      method: body ? 'POST' : 'GET',
      headers: { Authorization: `Bearer ${idToken}`, 'Content-Type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return r.json().catch(() => ({ ok: false, error: 'Balasan server tidak terbaca.' }));
  };

  useEffect(() => {
    if (!user?.getIdToken) return;
    let cancelled = false;
    waApi('/api/wa-notifications/settings')
      .then((data) => { if (!cancelled && data?.ok) setWaSettings(data); })
      .catch(() => undefined);
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user]);

  const waAction = async (fn: () => Promise<any>): Promise<any> => {
    // Guard ref (bukan hanya state) supaya dobel-klik cepat tidak
    // mengirim OTP dua kali sebelum render ulang.
    if (waBusy || waActionRef.current) return null;
    waActionRef.current = true;
    setWaBusy(true);
    setWaMessage(null);
    try {
      const data = await fn();
      // Respons server selalu membawa keadaan terbaru (termasuk
      // codePending) — pakai apa adanya, jangan tebak dari UI.
      if (data?.prefs) setWaSettings(data);
      setWaMessageOk(Boolean(data?.ok));
      setWaMessage(data?.message || data?.error || (data?.ok ? 'Tersimpan.' : 'Gagal. Coba lagi.'));
      const fresh = await waApi('/api/wa-notifications/settings').catch(() => null);
      if (fresh?.ok) setWaSettings(fresh);
      return data;
    } catch {
      setWaMessageOk(false);
      setWaMessage('Gagal menghubungi server. Periksa koneksi lalu coba lagi.');
      return null;
    } finally {
      waActionRef.current = false;
      setWaBusy(false);
    }
  };

  const maskWaControlNumber = (value: string) => {
    const digits = value.replace(/\D/g, '');
    if (digits.length < 6) return digits;
    return `${digits.slice(0, 4)}••••${digits.slice(-4)}`;
  };

  const requestWaControlOtp = async (purpose: 'register' | 'remove') => {
    // OTP yang masih berlaku tidak dikirim ulang: kode lama tetap sah,
    // kolom verifikasi sudah tampil.
    if (waControlOtpPending && waControlOtpPending.expiresAtMs > Date.now()) return;
    const data = await waAction(() =>
      waApi('/api/wa-control/otp/request', purpose === 'remove'
        ? { purpose: 'remove' }
        : { number: waControlNumber, purpose: 'register' })
    );
    if (data?.ok) {
      persistWaControlOtpPending({
        expiresAtMs: Number(data.control?.otpExpiresAtMs) > Date.now()
          ? Number(data.control.otpExpiresAtMs)
          : Date.now() + 10 * 60 * 1000,
        purpose,
        numberMasked: data.control?.otpNumberMasked || maskWaControlNumber(waControlNumber),
      });
      setWaControlCode('');
    }
  };

  // Tombol Hubungkan ulang MiraHub: provisioning ulang idempotent di
  // server untuk akun ini sendiri (tanpa tempel API key). Beda dari
  // pairing nomor WhatsApp yang dilakukan di hub.era5758.biz.id.
  const reconnectMiraHub = async () => {
    if (waBusy || waReconnecting) return;
    setWaBusy(true);
    setWaReconnecting(true);
    setWaMessage(null);
    try {
      const data = await waApi('/api/wa-notifications/reconnect-mirahub', {});
      if (data?.prefs) setWaSettings(data);
      setWaMessageOk(Boolean(data?.ok));
      setWaMessage(
        data?.message ||
          data?.error ||
          (data?.ok
            ? isId
              ? 'MiraHub terhubung ulang.'
              : 'MiraHub reconnected.'
            : isId
              ? 'Hubungkan ulang MiraHub gagal. Coba lagi sebentar.'
              : 'Reconnecting MiraHub failed. Try again shortly.')
      );
      const fresh = await waApi('/api/wa-notifications/settings').catch(() => null);
      if (fresh?.ok) setWaSettings(fresh);
    } catch {
      setWaMessageOk(false);
      setWaMessage(
        isId
          ? 'Gagal menghubungi server. Periksa koneksi lalu tekan Hubungkan ulang MiraHub lagi.'
          : 'Could not reach the server. Check your connection, then press Reconnect MiraHub again.'
      );
    } finally {
      setWaReconnecting(false);
      setWaBusy(false);
    }
  };

  const waMiraHub = waSettings?.mirahub || {};
  const waPaired = Boolean(waMiraHub.paired);
  const waHasGroup = Boolean(waSettings?.hasGroup);

  const loadWaGroups = async () => {
    if (!user?.getIdToken || waGroupsLoading) return;
    setWaGroupsLoading(true);
    setWaGroupsMessage(null);
    try {
      const data = await waApi('/api/wa-notifications/groups');
      if (Array.isArray(data?.groups)) setWaGroups(data.groups);
      if (!data?.ok && data?.message) setWaGroupsMessage(data.message);
      const fresh = await waApi('/api/wa-notifications/settings').catch(() => null);
      if (fresh?.ok) setWaSettings(fresh);
    } catch {
      setWaGroupsMessage(
        isId
          ? 'Gagal memuat daftar grup. Periksa koneksi lalu muat ulang.'
          : 'Could not load the group list. Check your connection and reload.'
      );
    } finally {
      setWaGroupsLoading(false);
    }
  };

  // Sesudah pairing, daftar grup dari WhatsApp MiraHub pelanggan
  // dimuat otomatis untuk dipilih.
  useEffect(() => {
    if (waPaired && waGroups.length === 0 && !waGroupsLoading) {
      void loadWaGroups();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waPaired]);

  const WA_PREF_LABELS: Array<[string, string]> = [
    ['order_open', isId ? 'Order dibuka' : 'Order opened'],
    ['order_close', isId ? 'Order ditutup / TP / SL' : 'Order closed / TP / SL'],
    ['bot_error', isId ? 'Bot berhenti / error' : 'Bot stopped / error'],
    ['margin_warning', isId ? 'Peringatan margin / drawdown' : 'Margin / drawdown warning'],
    ['subscription_expiring', isId ? 'Langganan mau habis' : 'Subscription expiring'],
    ['scanner', isId ? 'AI Scanner Pro (snapshot chart + alasan)' : 'AI Scanner Pro (chart snapshot + reasons)'],
    ['daily_summary', isId ? 'Ringkasan harian 05.30 WIB (sesudah sesi New York)' : 'Daily summary 05:30 WIB (after New York session)'],
    ['daytrade', isId ? 'DayTrade eksekusi demo (snapshot chart + rencana)' : 'DayTrade demo execution (chart snapshot + plan)'],
    ['autopilot', isId ? 'Mira Autopilot Demo (keputusan + kill-switch)' : 'Mira Autopilot Demo (decisions + kill-switch)'],
  ];

  const planValidity = evaluatePlanValidity({
    planId,
    billingCycle,
    firstLiveConnectedAtMs: firstLiveConnectedAtMs ?? null,
    subscriptionExpiresAtMs: subscriptionExpiresAtMs ?? null,
    language,
  });

  const uniqueClosedSymbols = Array.from(new Set(closedTrades.map((tr) => tr.symbol))).sort();
  const filteredClosedTrades =
    exportSymbolFilter === 'ALL'
      ? closedTrades
      : closedTrades.filter((tr) => tr.symbol === exportSymbolFilter);
  const exportTotalPnl = filteredClosedTrades.reduce((sum, tr) => sum + tr.pnl, 0);
  const exportWinCount = filteredClosedTrades.filter((tr) => tr.pnl > 0).length;
  const exportWinRate =
    filteredClosedTrades.length > 0
      ? (exportWinCount / filteredClosedTrades.length) * 100
      : 0;

  const handleExportClosedTradesCsv = () => {
    if (filteredClosedTrades.length === 0) return;

    const headers = [
      'ID',
      'Bot ID',
      'Symbol',
      'Side',
      'Lot',
      'Entry Price',
      'Exit Price',
      `Net PnL (${getActiveAccountCurrency()})`,
      'Grid Level',
      'Opened At',
      'Closed At',
      'Reason',
    ];

    const rows = filteredClosedTrades
      .slice()
      .sort((a, b) => b.closedAt - a.closedAt)
      .map((tr) => {
        const dec = getSymbolMeta(tr.symbol).decimals;
        return [
          tr.id,
          tr.botId || '',
          tr.symbol,
          tr.side,
          tr.lot.toFixed(2),
          tr.entryPrice.toFixed(dec),
          tr.exitPrice.toFixed(dec),
          isIdrCurrency() ? String(Math.round(tr.pnl)) : tr.pnl.toFixed(2),
          `L${tr.gridLevel}`,
          new Date(tr.openedAt).toISOString(),
          new Date(tr.closedAt).toISOString(),
          tr.reason,
        ]
          .map(escapeCsvCell)
          .join(',');
      });

    const csvContent = '\uFEFF' + [headers.join(','), ...rows].join('\n');
    const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    const symSlug = exportSymbolFilter === 'ALL' ? 'all' : exportSymbolFilter.toLowerCase();
    link.href = url;
    link.download = `miratrade-closed-trades-${symSlug}-${dateStamp}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    onNotify?.(
      isId
        ? `Berhasil mengekspor ${filteredClosedTrades.length} riwayat trading ke CSV.`
        : `Exported ${filteredClosedTrades.length} closed trades to CSV.`
    );
  };

  const handleAudioFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setUploadError(null);

    if (!file.type.startsWith('audio/')) {
      setUploadError(
        isId ? 'Pilih file audio yang valid (MP3, WAV, OGG, M4A).' : 'Please select a valid audio file.'
      );
      return;
    }
    if (file.size > 512 * 1024) {
      setUploadError(isId ? 'File maksimal 512 KB.' : 'Maximum file size is 512 KB.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        onUploadCustomTpAudio(reader.result, file.name);
      }
    };
    reader.readAsDataURL(file);
  };

  return (
    <div className="space-y-4 pb-20 lg:max-w-3xl lg:mx-auto w-full">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
        <div className="flex items-center gap-1">
          <h1 className="font-display font-bold text-base text-slate-900 dark:text-white">
            {isId ? 'Pengaturan' : 'Settings'}
          </h1>
          <HelpTip topic={HELP_TOPICS.settingsGeneral} />
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {isId ? 'Akun, tema, bahasa, notifikasi, paket.' : 'Account, theme, language, notifications, plan.'}
        </p>
      </div>

      {/* Kelompok lipat satu baris (mockup menu simple 31 Des 2026) */}
      <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <summary className="cursor-pointer px-4 py-3">
          <span className="block font-display text-sm font-bold text-slate-900 dark:text-white">{isId ? 'Akun' : 'Account'}</span>
          <span className="block text-[11px] text-slate-500 dark:text-slate-400">{isId ? 'Profil · paket · keamanan' : 'Profile · plan · security'} · {isId ? 'ketuk untuk buka' : 'tap to open'}</span>
        </summary>
        <div className="space-y-4 px-3 pb-3">
      {/* Account Profile Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 font-bold">
              {user?.email ? user.email.slice(0, 2).toUpperCase() : 'TR'}
            </div>
            <div>
              <div className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                {user?.displayName || user?.email || (isId ? 'Tamu (Lokal)' : 'Guest Mode')}
              </div>
              <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                {user
                  ? isId
                    ? 'Terhubung ke Cloud Firestore'
                    : 'Cloud Synced'
                  : isId
                    ? 'Penyimpanan lokal perangkat'
                    : 'Local device storage'}
              </div>
            </div>
          </div>
        </div>

        {user ? (
          <button
            type="button"
            onClick={onSignOut}
            className="w-full py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>{t(language, 'signOut')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="w-full py-2.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <LogIn className="w-4 h-4" />
            <span>{t(language, 'signInGoogle')}</span>
          </button>
        )}
      </div>

      {/* Keamanan & Password: tambah password (akun Google) / ubah password (akun email) */}
      {user?.getIdToken && (
        <PasswordSecurityPanel user={user} language={language} onNotify={onNotify} />
      )}

      {/* Plan & Subscription Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
        <div className="flex items-center gap-1">
          <h2 className="font-display font-semibold text-xs text-slate-400 uppercase tracking-wider">
            {isId ? 'Paket Langganan & Masa Berlaku' : 'Subscription Plan & Validity'}
          </h2>
          <HelpTip topic={HELP_TOPICS.settingsPlan} />
        </div>
        <div className="flex items-start justify-between gap-2">
          <div className="space-y-1 min-w-0">
            <div className="font-display font-bold text-sm text-slate-900 dark:text-white flex items-center gap-2">
              <span>{planValidity.planName} Plan</span>
              <span className="text-xs font-normal font-mono-num text-slate-500 dark:text-slate-400">
                · {billingCycle === '12M' ? (isId ? '12 Bulan' : '12 Months') : isId ? '1 Bulan' : '1 Month'}
              </span>
            </div>
            <div
              className={`text-xs font-mono-num font-semibold ${
                planValidity.status === 'ACTIVE'
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : planValidity.status === 'EXPIRED'
                    ? 'text-rose-500'
                    : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {planValidity.headline}
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {planValidity.status === 'EXPIRED'
                ? isId
                  ? 'Bot berhenti. Posisi terbuka tidak ditutup paksa.'
                  : 'Bots stop. Open positions are not force-closed.'
                : planValidity.status === 'PENDING_LIVE'
                  ? isId
                    ? 'Mulai saat akun live pertama tersambung.'
                    : 'Starts on first live account connection.'
                  : planValidity.startsAtMs
                    ? isId
                      ? `Sejak koneksi live pertama: ${new Date(planValidity.startsAtMs).toLocaleDateString('id-ID', { day: '2-digit', month: 'short', year: 'numeric' })}`
                      : `Since first live connection: ${new Date(planValidity.startsAtMs).toLocaleDateString('en-US', { day: '2-digit', month: 'short', year: 'numeric' })}`
                    : isId
                      ? `Paket aktif ${planValidity.durationDays} hari.`
                      : `${planValidity.durationDays}-day plan active.`}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenPlansModal}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1.5 transition-colors cursor-pointer shrink-0"
          >
            <CreditCard className="w-3.5 h-3.5" />
            <span>{t(language, 'upgradeNowBtn')}</span>
          </button>
        </div>
      </div>
        </div>
      </details>

      {/* Kelompok lipat satu baris (mockup menu simple 31 Des 2026) */}
      <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <summary className="cursor-pointer px-4 py-3">
          <span className="block font-display text-sm font-bold text-slate-900 dark:text-white">{isId ? 'Notifikasi WhatsApp' : 'WhatsApp Notifications'}</span>
          <span className="block text-[11px] text-slate-500 dark:text-slate-400">{isId ? 'Grup · kuota · snapshot' : 'Group · quota · snapshot'} · {isId ? 'ketuk untuk buka' : 'tap to open'}</span>
        </summary>
        <div className="space-y-4 px-3 pb-3">
      {/* Notifikasi WhatsApp ke grup pilihan pelanggan lewat MiraHub-nya sendiri */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 shrink-0">
              <MessageCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                  {isId ? 'Notifikasi WhatsApp' : 'WhatsApp Notifications'}
                </h2>
                <HelpTip topic={HELP_TOPICS.waNotifications} />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isId ? 'Ke grup Anda lewat MiraHub sendiri.' : 'To your group via your own MiraHub.'}
              </p>
            </div>
          </div>
          {waHasGroup && (
            <button
              type="button"
              role="switch"
              aria-checked={Boolean(waSettings.enabled)}
              aria-label={isId ? 'Notifikasi WhatsApp MiraTrade' : 'MiraTrade WhatsApp notifications'}
              disabled={waBusy}
              onClick={() => waAction(() => waApi('/api/wa-notifications/settings', { enabled: !waSettings.enabled }))}
              className="inline-flex items-center gap-2 cursor-pointer shrink-0 disabled:opacity-50"
            >
              <span className={`text-xs font-medium ${waSettings.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                {waSettings.enabled ? (isId ? 'Aktif' : 'On') : isId ? 'Mati' : 'Off'}
              </span>
              <span aria-hidden="true" className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${waSettings.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}>
                <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${waSettings.enabled ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
              </span>
            </button>
          )}
        </div>

        {!user?.getIdToken ? (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">
            {isId ? 'Masuk dengan Google dulu untuk mengaktifkan notifikasi WhatsApp.' : 'Sign in with Google first to enable WhatsApp notifications.'}
          </p>
        ) : !waSettings ? (
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isId ? 'Memuat status MiraHub…' : 'Loading MiraHub status…'}
          </p>
        ) : (
          <>
            {/* Status koneksi MiraHub pelanggan */}
            {waMiraHub.status === 'unavailable' ? (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                {isId
                  ? 'Koneksi otomatis MiraHub belum tersedia. Notifikasi tidak dikirim ke mana pun sampai koneksi ini tersedia.'
                  : 'Automatic MiraHub connection is not available yet. Notifications are not sent anywhere until it is.'}
              </p>
            ) : waMiraHub.status === 'not_connected' ? (
              <p className="text-[11px] text-amber-600 dark:text-amber-400">
                {isId
                  ? 'Akun MiraHub Anda belum terhubung. Tekan Hubungkan ulang MiraHub di bawah untuk menyambungkannya.'
                  : 'Your MiraHub account is not connected yet. Press Reconnect MiraHub below to connect it.'}
              </p>
            ) : waMiraHub.status === 'disconnected' ? (
              <p className="text-[11px] text-rose-500">
                {isId
                  ? 'Koneksi MiraHub terputus. Tekan Hubungkan ulang MiraHub di bawah untuk menyambungkan lagi.'
                  : 'Your MiraHub connection is disconnected. Press Reconnect MiraHub below to reconnect.'}
              </p>
            ) : !waPaired ? (
              <div className="space-y-2">
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  {isId
                    ? 'Koneksi MiraHub terhubung, WhatsApp Anda belum pairing. Pairing nomor WhatsApp Anda sendiri di hub.era5758.biz.id, login dengan email yang sama seperti akun MiraTrade ini, lalu kembali ke sini.'
                    : 'MiraHub is connected, your WhatsApp is not paired yet. Pair your own WhatsApp number at hub.era5758.biz.id, signing in with the same email as this MiraTrade account, then come back here.'}
                </p>
                <a
                  href="https://hub.era5758.biz.id"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-block px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer"
                >
                  {isId ? 'Buka MiraHub untuk pairing' : 'Open MiraHub to pair'}
                </a>
              </div>
            ) : (
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                {isId
                  ? `MiraHub terhubung${waMiraHub.senderNumberMasked ? `, nomor pengirim ${waMiraHub.senderNumberMasked}` : ''}.`
                  : `MiraHub connected${waMiraHub.senderNumberMasked ? `, sender number ${waMiraHub.senderNumberMasked}` : ''}.`}
              </p>
            )}

            {/* Hubungkan ulang MiraHub (provisioning ulang, bukan pairing) */}
            <div className="flex items-center gap-2">
              <button
                type="button"
                disabled={waBusy || waReconnecting}
                onClick={() => void reconnectMiraHub()}
                aria-busy={waReconnecting}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-xs font-medium text-emerald-700 dark:text-emerald-300 cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${waReconnecting ? 'animate-spin' : ''}`} />
                {waReconnecting
                  ? isId
                    ? 'Menghubungkan ulang…'
                    : 'Reconnecting…'
                  : isId
                    ? 'Hubungkan ulang MiraHub'
                    : 'Reconnect MiraHub'}
              </button>
              <HelpTip topic={HELP_TOPICS.waReconnectMiraHub} />
            </div>

            {/* Sisa kuota WA bulan ini */}
            {waMiraHub.quota ? (
              <p className={`text-[11px] ${waMiraHub.quota.remaining > 0 ? 'text-slate-500 dark:text-slate-400' : 'text-rose-500'}`}>
                {isId
                  ? `Sisa kuota WhatsApp bulan ini: ${waMiraHub.quota.remaining} dari ${waMiraHub.quota.limit}.${waMiraHub.quota.remaining <= 0 ? ' Kuota habis — notifikasi tidak dikirim.' : ''}`
                  : `WhatsApp quota left this month: ${waMiraHub.quota.remaining} of ${waMiraHub.quota.limit}.${waMiraHub.quota.remaining <= 0 ? ' Quota exhausted — notifications are not sent.' : ''}`}
              </p>
            ) : typeof waMiraHub.quotaCap === 'number' ? (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isId
                  ? waSettings.subscriptionActive === false
                    ? 'Langganan MiraTrade tidak aktif, kuota WhatsApp 0. Perpanjang paket supaya notifikasi bisa dikirim.'
                    : `Kuota WhatsApp paket Anda: ${waMiraHub.quotaCap} pesan/bulan.`
                  : waSettings.subscriptionActive === false
                    ? 'Your MiraTrade subscription is inactive, WhatsApp quota is 0. Renew to send notifications.'
                    : `Your plan WhatsApp quota: ${waMiraHub.quotaCap} messages/month.`}
              </p>
            ) : null}

            {waMiraHub.lastError && (waPaired || waMiraHub.status === 'disconnected') && (
              <p className="text-[11px] text-rose-500">{waMiraHub.lastError}</p>
            )}

            {/* Migrasi pengaturan lama */}
            {waSettings.numberMasked && !waHasGroup && (
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isId
                  ? `Pengaturan lama Anda dipertahankan (nomor lama ${waSettings.numberMasked} + pilihan jenis notifikasi), tetapi sekarang notifikasi dikirim ke grup pilihanmu, bukan ke nomor pribadi. Pilih grup di bawah untuk melanjutkan.`
                  : `Your previous settings are kept (old number ${waSettings.numberMasked} + notification choices), but notifications now go to your chosen group, not your personal number. Choose a group below to continue.`}
              </p>
            )}

            {/* Grup terpilih / pemilih grup */}
            {waPaired && (
              <div className="space-y-2">
                {waHasGroup && !waShowGroupPicker ? (
                  <div className="flex items-center justify-between gap-2">
                    <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      {isId
                        ? `Grup tujuan: ${waSettings.groupName || 'Grup WhatsApp'}`
                        : `Destination group: ${waSettings.groupName || 'WhatsApp group'}`}
                    </p>
                    <button
                      type="button"
                      disabled={waBusy}
                      onClick={() => { setWaShowGroupPicker(true); void loadWaGroups(); }}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer disabled:opacity-50 shrink-0"
                    >
                      {isId ? 'Ganti grup' : 'Change group'}
                    </button>
                  </div>
                ) : (
                  <>
                    <p className="text-[11px] font-medium text-slate-800 dark:text-slate-200">
                      {isId ? 'Pilih grup WhatsApp tujuan:' : 'Choose the destination WhatsApp group:'}
                    </p>
                    {waGroupsLoading ? (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isId ? 'Memuat daftar grup…' : 'Loading groups…'}
                      </p>
                    ) : waGroups.length > 0 ? (
                      <div className="space-y-1.5">
                        {waGroups.map((g: any) => (
                          <button
                            key={g.groupId}
                            type="button"
                            disabled={waBusy}
                            onClick={() =>
                              waAction(async () => {
                                const data = await waApi('/api/wa-notifications/group', { groupId: g.groupId });
                                if (data?.ok) setWaShowGroupPicker(false);
                                return data;
                              })
                            }
                            className={`w-full text-left px-3 py-2 rounded-lg border text-xs cursor-pointer disabled:opacity-50 ${
                              waSettings.groupId === g.groupId
                                ? 'border-emerald-500/50 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-800 dark:text-slate-200'
                            }`}
                          >
                            {g.name}
                            {g.participants ? (
                              <span className="text-slate-500 dark:text-slate-400">
                                {isId ? ` · ${g.participants} anggota` : ` · ${g.participants} members`}
                              </span>
                            ) : null}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        {isId
                          ? 'Belum ada grup yang terbaca. Buat grup WhatsApp (boleh dengan diri sendiri atau anggota lain), pastikan nomor MiraHub Anda ada di grup itu, lalu muat ulang daftar grup di sini.'
                          : 'No groups found yet. Create a WhatsApp group (with yourself or others), make sure your MiraHub number is in it, then reload the group list here.'}
                      </p>
                    )}
                    {waGroupsMessage && (
                      <p className="text-[11px] text-amber-600 dark:text-amber-400">{waGroupsMessage}</p>
                    )}
                    <button
                      type="button"
                      disabled={waGroupsLoading || waBusy}
                      onClick={() => void loadWaGroups()}
                      className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                    >
                      {isId ? 'Muat ulang daftar grup' : 'Reload group list'}
                    </button>
                  </>
                )}
              </div>
            )}

            {waHasGroup && (
              <div className="space-y-1.5 pt-1">
                {WA_PREF_LABELS.map(([key, label]) => (
                  <label key={key} className="flex items-center justify-between gap-2 text-xs text-slate-800 dark:text-slate-200">
                    <span>{label}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(waSettings.prefs?.[key])}
                      disabled={waBusy}
                      onChange={(e) =>
                        waAction(() =>
                          waApi('/api/wa-notifications/settings', {
                            prefs: { ...waSettings.prefs, [key]: e.target.checked },
                          })
                        )
                      }
                      className="h-4 w-4 accent-emerald-500 cursor-pointer"
                    />
                  </label>
                ))}
                <button
                  type="button"
                  disabled={waBusy || !waPaired}
                  onClick={() => waAction(() => waApi('/api/wa-notifications/test', {}))}
                  className="mt-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                >
                  {isId ? 'Kirim notifikasi uji ke grup ini' : 'Send test notification to this group'}
                </button>
              </div>
            )}
            {waMessage && (
              <p className={`text-[11px] ${waMessageOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                {waMessage}
              </p>
            )}
          </>
        )}
      </div>
      {/* Kendali EA lewat WA tahap 1-2: nomor pemilik terverifikasi OTP */}
      {user?.getIdToken && waSettings && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                {isId ? 'Kendali EA lewat WhatsApp' : 'EA control via WhatsApp'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isId
                  ? 'Chat perintah EA dari nomor pribadi Anda ke nomor MiraHub Anda. Mengaktifkan EA lewat WA belum dibuka.'
                  : 'Send EA commands from your personal number to your MiraHub number. Activating an EA via WhatsApp is not open yet.'}
              </p>
            </div>
            {waSettings.control?.numberMasked && (
              <button
                type="button"
                role="switch"
                aria-checked={Boolean(waSettings.control.enabled)}
                aria-label={isId ? 'Kendali EA lewat WhatsApp' : 'EA control via WhatsApp'}
                disabled={waBusy}
                onClick={() => waAction(() => waApi('/api/wa-control/settings', { enabled: !waSettings.control.enabled }))}
                className="inline-flex items-center gap-2 cursor-pointer shrink-0 disabled:opacity-50"
              >
                <span className={`text-xs font-medium ${waSettings.control.enabled ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500 dark:text-slate-400'}`}>
                  {waSettings.control.enabled ? (isId ? 'Aktif' : 'On') : isId ? 'Mati' : 'Off'}
                </span>
                <span aria-hidden="true" className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${waSettings.control.enabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'}`}>
                  <span className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${waSettings.control.enabled ? 'translate-x-[22px]' : 'translate-x-0.5'}`} />
                </span>
              </button>
            )}
          </div>
          {waSettings.control?.numberMasked ? (
            <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
              {isId
                ? `Nomor pemilik terverifikasi: ${waSettings.control.numberMasked}. Perintah hanya dikenali dari nomor ini, chat grup ditolak.`
                : `Verified owner number: ${waSettings.control.numberMasked}. Commands are only accepted from this number; group chats are rejected.`}
            </p>
          ) : (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              {isId
                ? 'Belum ada nomor pemilik. Tambahkan nomor WhatsApp pribadi Anda, kode OTP dikirim dari nomor MiraHub Anda ke nomor itu.'
                : 'No owner number yet. Add your personal WhatsApp number; an OTP is sent from your MiraHub number to it.'}
            </p>
          )}
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="tel"
              inputMode="tel"
              value={waControlNumber}
              onChange={(e) => setWaControlNumber(e.target.value)}
              placeholder={isId ? 'Nomor WA pemilik, mis. 08xxxxxxxxxx' : 'Owner WhatsApp number, e.g. 08xxxxxxxxxx'}
              className="min-w-[200px] flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs text-slate-900 dark:text-white"
            />
            <button
              type="button"
              disabled={waBusy || !waPaired || !waControlNumber.trim() || Boolean(waControlOtpPending && waControlOtpPending.expiresAtMs > waControlNow)}
              onClick={() => requestWaControlOtp('register')}
              className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              {waControlOtpPending && waControlOtpPending.expiresAtMs > waControlNow
                ? isId ? 'OTP terkirim' : 'OTP sent'
                : waSettings.control?.numberMasked
                  ? isId ? 'Ganti nomor, kirim OTP' : 'Change number, send OTP'
                  : isId ? 'Kirim OTP' : 'Send OTP'}
            </button>
            {waSettings.control?.numberMasked && (
              <button
                type="button"
                disabled={waBusy || !waPaired || Boolean(waControlOtpPending && waControlOtpPending.expiresAtMs > waControlNow)}
                onClick={() => requestWaControlOtp('remove')}
                className="px-3 py-2 rounded-lg border border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {isId ? 'Hapus nomor (OTP)' : 'Remove number (OTP)'}
              </button>
            )}
          </div>
          {waMessage && (
            <p className={`text-[11px] ${waMessageOk ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
              {waMessage}
            </p>
          )}
          {(waSettings.control?.otpPending || (waControlOtpPending && waControlOtpPending.expiresAtMs > waControlNow)) && (
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                autoFocus
                value={waControlCode}
                onChange={(e) => setWaControlCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder={isId ? 'Kode OTP 6 digit' : '6-digit OTP code'}
                className="w-36 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 px-3 py-2 text-xs tracking-widest text-slate-900 dark:text-white"
              />
              <button
                type="button"
                disabled={waBusy || waControlCode.length !== 6}
                onClick={() => waAction(async () => {
                  const data = await waApi('/api/wa-control/otp/verify', { code: waControlCode });
                  if (data?.ok) { setWaControlCode(''); setWaControlNumber(''); persistWaControlOtpPending(null); }
                  return data;
                })}
                className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                {isId ? 'Verifikasi' : 'Verify'}
              </button>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {isId
                  ? `Masukkan kode OTP ${(waSettings.control?.otpPurpose || waControlOtpPending?.purpose) === 'remove' ? 'hapus nomor' : 'daftar nomor'} ke ${waSettings.control?.otpNumberMasked || waControlOtpPending?.numberMasked || 'nomor Anda'}, berlaku 10 menit.`
                  : `Enter the OTP sent to ${waSettings.control?.otpNumberMasked || waControlOtpPending?.numberMasked || 'your number'}, valid 10 minutes.`}
              </span>
            </div>
          )}
          {!waPaired && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">
              {isId ? 'Pairing WhatsApp MiraHub dulu supaya OTP dan balasan perintah bisa terkirim.' : 'Pair your MiraHub WhatsApp first so OTP and command replies can be sent.'}
            </p>
          )}
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isId
              ? 'Perintah: EA status · EA saldo · EA posisi · EA scan XAUUSD · EA matikan <nama/BOT-xxx> · EA matikan semua (konfirmasi YA) · EA hapus pending. Posisi terbuka tidak ditutup lewat WA.'
              : 'Commands: EA status · EA saldo · EA posisi · EA scan XAUUSD · EA matikan <name/BOT-xxx> · EA matikan semua (YA confirmation) · EA hapus pending. Open positions are never closed via WhatsApp.'}
          </p>
        </div>
      )}

        </div>
      </details>

      {/* Kelompok lipat satu baris (mockup menu simple 31 Des 2026) */}
      <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <summary className="cursor-pointer px-4 py-3">
          <span className="block font-display text-sm font-bold text-slate-900 dark:text-white">{isId ? 'Bahasa' : 'Language'}</span>
          <span className="block text-[11px] text-slate-500 dark:text-slate-400">{isId ? 'Bahasa Indonesia · tema · notifikasi HP' : 'Language · theme · device notifications'} · {isId ? 'ketuk untuk buka' : 'tap to open'}</span>
        </summary>
        <div className="space-y-4 px-3 pb-3">
      {/* Preferences Section */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
        <div className="flex items-center gap-1">
          <h2 className="font-display font-semibold text-xs text-slate-400 uppercase tracking-wider">
            {isId ? 'Preferensi Tampilan' : 'Preferences'}
          </h2>
          <HelpTip topic={HELP_TOPICS.settingsPreferences} />
        </div>

        <div className="flex items-center justify-between py-1">
          <div className="flex items-center gap-2.5">
            {theme === 'dark' ? (
              <Moon className="w-4 h-4 text-emerald-400" />
            ) : (
              <Sun className="w-4 h-4 text-amber-500" />
            )}
            <span className="text-xs text-slate-800 dark:text-slate-200 font-medium">
              {isId ? 'Mode Gelap / Terang' : 'Dark / Light Theme'}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer"
          >
            {theme === 'dark' ? 'Dark' : 'Light'}
          </button>
        </div>

        <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Globe className="w-4 h-4 text-sky-500" />
            <span className="text-xs text-slate-800 dark:text-slate-200 font-medium">
              {isId ? 'Bahasa (Language)' : 'Language'}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleLanguage}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono-num font-semibold text-slate-800 dark:text-slate-200 cursor-pointer"
          >
            {isId ? 'Bahasa Indonesia (ID)' : 'English (EN)'}
          </button>
        </div>

        <div data-tour="notif-settings" className="space-y-1">
        <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Bell className="w-4 h-4 text-amber-500" />
            <div>
              <div className="text-xs text-slate-800 dark:text-slate-200 font-medium">
                {isId ? 'Notifikasi Browser / HP' : 'Device Push Notifications'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {isId ? 'Peringatan tutup order di latar.' : 'Order-close alert in background.'}
              </div>
            </div>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={browserNotifEnabled}
            aria-label={isId ? 'Notifikasi Browser / HP' : 'Device Push Notifications'}
            onClick={onToggleBrowserNotif}
            className="inline-flex items-center gap-2 cursor-pointer shrink-0"
          >
            <span
              className={`text-xs font-medium ${
                browserNotifEnabled
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {browserNotifEnabled ? (isId ? 'Aktif' : 'On') : isId ? 'Mati' : 'Off'}
            </span>
            <span
              aria-hidden="true"
              className={`relative inline-flex h-6 w-11 items-center rounded-full transition-colors ${
                browserNotifEnabled ? 'bg-emerald-500' : 'bg-slate-300 dark:bg-slate-700'
              }`}
            >
              <span
                className={`inline-block h-5 w-5 rounded-full bg-white shadow transition-transform ${
                  browserNotifEnabled ? 'translate-x-[22px]' : 'translate-x-0.5'
                }`}
              />
            </span>
          </button>
        </div>

        <div className="py-1 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">
              {isId ? 'Uji push di luar aplikasi.' : 'Test push outside the app.'}
            </div>
            <button
              type="button"
              onClick={handleSendPushTest}
              disabled={pushTestBusy || Boolean(pushTestLockedReason)}
              title={pushTestLockedReason ?? undefined}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed shrink-0"
            >
              {pushTestBusy
                ? isId
                  ? 'Mengirim…'
                  : 'Sending…'
                : isId
                  ? 'Kirim notifikasi uji'
                  : 'Send test notification'}
            </button>
          </div>
          {pushTestLockedReason && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">{pushTestLockedReason}</p>
          )}
          {pushTestResult && (
            <p className="text-[11px] text-slate-600 dark:text-slate-300">{pushTestResult}</p>
          )}
        </div>
        </div>

      </div>
        </div>
      </details>

      {/* Kelompok lipat satu baris (mockup menu simple 31 Des 2026) */}
      <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <summary className="cursor-pointer px-4 py-3">
          <span className="block font-display text-sm font-bold text-slate-900 dark:text-white">{isId ? 'Panduan' : 'Guide'}</span>
          <span className="block text-[11px] text-slate-500 dark:text-slate-400">{isId ? 'Panduan Cepat Pemula · tur panduan' : 'Beginner Quick Guide · guided tour'} · {isId ? 'ketuk untuk buka' : 'tap to open'}</span>
        </summary>
        <div className="space-y-4 px-3 pb-3">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
        {onShowOnboardingGuide && (
          <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <Compass className="w-4 h-4 text-emerald-500" />
              <div>
                <div className="text-xs text-slate-800 dark:text-slate-200 font-medium">
                  {isId ? 'Panduan Cepat Pemula' : 'Beginner Quick Guide'}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isId ? 'Tampilkan lagi panduan yang pernah ditutup.' : 'Show the guide you closed again.'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onShowOnboardingGuide}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer shrink-0"
            >
              {isId ? 'Tampilkan panduan' : 'Show guide'}
            </button>
          </div>
        )}
        {onReplayTour && (
          <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <Compass className="w-4 h-4 text-emerald-500" />
              <div>
                <div className="text-xs text-slate-800 dark:text-slate-200 font-medium">
                  {isId ? 'Tur Panduan' : 'Guided Tour'}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isId ? 'Pengenalan aplikasi untuk pemula.' : 'App introduction for beginners.'}
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={onReplayTour}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer shrink-0"
            >
              {isId ? 'Lihat tur panduan lagi' : 'Replay guided tour'}
            </button>
          </div>
        )}
      </div>
        </div>
      </details>

      {/* Kelompok lipat satu baris (mockup menu simple 31 Des 2026) */}
      <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
        <summary className="cursor-pointer px-4 py-3">
          <span className="block font-display text-sm font-bold text-slate-900 dark:text-white">{isId ? 'Bantuan' : 'Help'}</span>
          <span className="block text-[11px] text-slate-500 dark:text-slate-400">{isId ? 'Suara order · ekspor riwayat · pasang aplikasi · sistem' : 'Order sound · export history · install app · system'} · {isId ? 'ketuk untuk buka' : 'tap to open'}</span>
        </summary>
        <div className="space-y-4 px-3 pb-3">
      {/* Custom Take Profit Notification Sound Settings Panel */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 shrink-0">
              <Music2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                  {isId ? 'Suara Kustom Take Profit' : 'Custom Take Profit Sound'}
                </h2>
                <HelpTip topic={HELP_TOPICS.settingsSound} />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isId ? 'Suara saat Take Profit tercapai.' : 'Sound when Take Profit hits.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleOrderSound}
            className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors shrink-0 cursor-pointer ${
              orderSoundEnabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            <Volume2 className="w-3.5 h-3.5" />
            <span>{orderSoundEnabled ? (isId ? 'Aktif' : 'On') : isId ? 'Mati' : 'Off'}</span>
          </button>
        </div>

        {/* Pilihan suara: dropdown saja + tombol pratinjau */}
        <div className="space-y-1.5">
          <div className="flex gap-2">
            <select
              value={orderSoundPreset}
              onChange={(e) => onSelectOrderSoundPreset(e.target.value as OrderSoundPreset)}
              aria-label={isId ? 'Pilih suara Take Profit' : 'Choose Take Profit sound'}
              className="min-w-0 flex-1 px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/40 cursor-pointer"
            >
              {SOUND_PRESET_OPTIONS.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {isId ? opt.labelId : opt.labelEn}
                </option>
              ))}
              {hasCustomTpAudio && (
                <option value="custom_file">
                  {isId ? 'Audio Kustom' : 'Custom Audio'}: {customTpAudioName || 'custom-tp-sound'}
                </option>
              )}
            </select>
            <button
              type="button"
              onClick={() => onPreviewOrderSound(orderSoundPreset)}
              title={isId ? 'Putar contoh suara' : 'Preview sound'}
              aria-label={isId ? 'Putar contoh suara terpilih' : 'Play selected sound'}
              className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors shrink-0 cursor-pointer flex items-center gap-1.5 text-xs font-medium"
            >
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>{isId ? 'Putar' : 'Play'}</span>
            </button>
          </div>
          <p className="text-[10px] text-slate-500 dark:text-slate-400">
            {orderSoundPreset === 'custom_file'
              ? isId
                ? 'Audio unggahan Anda saat TP tercapai.'
                : 'Your uploaded audio when TP hits.'
              : (() => {
                  const opt = SOUND_PRESET_OPTIONS.find((o) => o.id === orderSoundPreset);
                  return opt ? (isId ? opt.descId : opt.descEn) : '';
                })()}
          </p>
        </div>

        {/* Optional Custom Audio File Upload */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 space-y-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="audio/*"
            onChange={handleAudioFileChange}
            className="hidden"
          />

          {hasCustomTpAudio ? (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                {isId ? 'Audio kustom tersimpan' : 'Custom audio saved'}: {customTpAudioName || 'custom-tp-sound'}
              </span>
              <button
                type="button"
                onClick={onClearCustomTpAudio}
                aria-label={isId ? 'Hapus audio kustom' : 'Remove custom audio'}
                className="px-2.5 py-1.5 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 transition-colors cursor-pointer flex items-center gap-1 text-[11px] font-medium shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{isId ? 'Hapus' : 'Remove'}</span>
              </button>
            </div>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full py-2 px-3 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500/50 bg-slate-50/70 dark:bg-[#0B0F17]/70 text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center justify-center gap-2 transition-colors cursor-pointer"
            >
              <Upload className="w-3.5 h-3.5 text-emerald-500" />
              <span>
                {isId
                  ? 'Unggah File Audio Sendiri (MP3 / WAV, maks 512 KB)'
                  : 'Upload Custom Audio File (MP3 / WAV, max 512 KB)'}
              </span>
            </button>
          )}

          {uploadError && (
            <p className="text-[11px] text-rose-500">{uploadError}</p>
          )}
        </div>
      </div>

      {/* Export Closed Trades CSV Panel */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3.5">
        <div className="flex items-start justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-500 shrink-0">
              <FileSpreadsheet className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                  {isId ? 'Ekspor Riwayat Trading (CSV)' : 'Export Closed Trades (CSV)'}
                </h2>
                <HelpTip topic={HELP_TOPICS.settingsExport} />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isId ? 'Riwayat posisi tertutup untuk Excel.' : 'Closed trades for Excel.'}
              </p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-3 gap-2">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-2.5">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">
              {isId ? 'Total Order' : 'Trades'}
            </div>
            <div className="font-mono-num font-bold text-sm text-slate-900 dark:text-white mt-0.5">
              {filteredClosedTrades.length}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-2.5">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">
              {isId ? 'Net P&L' : 'Net P&L'}
            </div>
            <div
              className={`font-mono-num font-bold text-sm mt-0.5 ${
                exportTotalPnl >= 0
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-rose-500'
              }`}
            >
              {exportTotalPnl >= 0
                ? `${formatMoney(exportTotalPnl, { signed: true })}`
                : `${formatMoney(exportTotalPnl, { signed: true })}`}
            </div>
          </div>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-2.5">
            <div className="text-[10px] text-slate-500 dark:text-slate-400">Win Rate</div>
            <div className="font-mono-num font-bold text-sm text-slate-900 dark:text-white mt-0.5">
              {exportWinRate.toFixed(0)}%
            </div>
          </div>
        </div>

        <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
          <select
            value={exportSymbolFilter}
            onChange={(e) => setExportSymbolFilter(e.target.value)}
            aria-label={isId ? 'Filter instrumen ekspor CSV' : 'CSV export instrument filter'}
            className="sm:w-44 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs font-mono-num font-medium text-slate-800 dark:text-slate-200 focus:outline-none focus:ring-2 focus:ring-emerald-500/40"
          >
            <option value="ALL">
              {isId ? 'Semua Instrumen' : 'All Instruments'} ({closedTrades.length})
            </option>
            {uniqueClosedSymbols.map((sym) => (
              <option key={sym} value={sym}>
                {sym} ({closedTrades.filter((tr) => tr.symbol === sym).length})
              </option>
            ))}
          </select>

          <button
            type="button"
            disabled={filteredClosedTrades.length === 0}
            onClick={handleExportClosedTradesCsv}
            className="flex-1 py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:cursor-not-allowed"
          >
            <Download className="w-4 h-4" />
            <span>
              {filteredClosedTrades.length === 0
                ? isId
                  ? 'Belum Ada Closed Trades'
                  : 'No Closed Trades Yet'
                : isId
                  ? `Ekspor CSV (${filteredClosedTrades.length} Order)`
                  : `Export CSV (${filteredClosedTrades.length} Trades)`}
            </span>
          </button>
        </div>
      </div>

      {/* Install Mobile PWA Card */}
      <PWAInstallButton language={language} variant="card" />

      {/* Security & System Info */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-2 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
          <ShieldCheck className="w-4 h-4 text-emerald-500" />
          <span>MiraTrade AI SaaS v2.5 (Exness MT5 Cloud)</span>
          <HelpTip topic={HELP_TOPICS.settingsSystem} />
        </div>
        <p>
          {isId
            ? 'Perlindungan cerdas + eksekusi MT5 Exness aktif.'
            : 'Smart protection + Exness MT5 execution active.'}
        </p>
      </div>
        </div>
      </details>

    </div>
  );
};
