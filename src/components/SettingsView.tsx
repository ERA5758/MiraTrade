import React, { useEffect, useRef, useState } from 'react';
import { formatMoney } from '../utils/money';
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
  Check,
  Download,
  FileSpreadsheet,
  Compass,
  MessageCircle,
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
import { SOUND_PRESET_OPTIONS } from './OrderNotifications';
import { evaluatePlanValidity } from '../utils/planValidity';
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
      ? 'Nyalakan toggle Notifikasi Browser / HP di atas dulu.'
      : 'Turn on the Device Push Notifications toggle above first.'
    : notifPermission !== 'granted' || !isPushSupported()
      ? isId
        ? 'Izin notifikasi belum aktif. Izinkan notifikasi MiraTrade di pengaturan HP/browser dulu.'
        : 'Notification permission is not active yet. Allow MiraTrade notifications in device/browser settings first.'
      : !user?.getIdToken
        ? isId
          ? 'Masuk dengan Google dulu supaya perangkat ini terdaftar ke akun Anda.'
          : 'Sign in with Google first so this device is registered to your account.'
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
  const [waNumber, setWaNumber] = useState('');
  const [waCode, setWaCode] = useState('');
  const [waBusy, setWaBusy] = useState(false);
  const [waMessage, setWaMessage] = useState<string | null>(null);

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

  const waAction = async (fn: () => Promise<any>) => {
    if (waBusy) return;
    setWaBusy(true);
    setWaMessage(null);
    try {
      const data = await fn();
      if (data?.ok && data?.prefs) setWaSettings(data);
      setWaMessage(data?.message || data?.error || (data?.ok ? 'Tersimpan.' : 'Gagal. Coba lagi.'));
      if (data?.ok) {
        const fresh = await waApi('/api/wa-notifications/settings').catch(() => null);
        if (fresh?.ok) setWaSettings(fresh);
      }
    } catch {
      setWaMessage('Gagal menghubungi server. Periksa koneksi lalu coba lagi.');
    } finally {
      setWaBusy(false);
    }
  };

  const WA_PREF_LABELS: Array<[string, string]> = [
    ['order_open', isId ? 'Order dibuka' : 'Order opened'],
    ['order_close', isId ? 'Order ditutup / TP / SL' : 'Order closed / TP / SL'],
    ['bot_error', isId ? 'Bot berhenti / error' : 'Bot stopped / error'],
    ['margin_warning', isId ? 'Peringatan margin / drawdown' : 'Margin / drawdown warning'],
    ['subscription_expiring', isId ? 'Langganan mau habis' : 'Subscription expiring'],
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
      'Net PnL (USD)',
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
          tr.pnl.toFixed(2),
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
      setUploadError(
        isId
          ? 'Ukuran file maksimal 512 KB agar tersimpan ringan di perangkat.'
          : 'Maximum audio file size is 512 KB.'
      );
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
        <h1 className="font-display font-bold text-base text-slate-900 dark:text-white">
          {isId ? 'Pengaturan' : 'Settings'}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {isId
            ? 'Sesuaikan akun, tema, bahasa, suara notifikasi, dan paket Anda'
            : 'Manage account, theme, language, notification audio, and plan'}
        </p>
      </div>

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

      {/* Preferences Section */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
        <h2 className="font-display font-semibold text-xs text-slate-400 uppercase tracking-wider">
          {isId ? 'Preferensi Tampilan' : 'Preferences'}
        </h2>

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
                {isId
                  ? 'Peringatan tutup order saat app diminimize'
                  : 'System alert when order closes in background'}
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
              {isId
                ? 'Buktikan push masuk di luar aplikasi tanpa menunggu order tertutup.'
                : 'Prove push arrives outside the app without waiting for an order to close.'}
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

        {onReplayTour && (
          <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <Compass className="w-4 h-4 text-emerald-500" />
              <div>
                <div className="text-xs text-slate-800 dark:text-slate-200 font-medium">
                  {isId ? 'Tur Panduan' : 'Guided Tour'}
                </div>
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {isId
                    ? 'Pengenalan aplikasi langkah demi langkah untuk pemula'
                    : 'Step-by-step introduction to the app for beginners'}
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


      {/* Notifikasi WhatsApp MiraTrade dari nomor sistem */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 shrink-0">
              <MessageCircle className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                {isId ? 'Notifikasi WhatsApp MiraTrade' : 'MiraTrade WhatsApp Notifications'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isId
                  ? 'Dikirim otomatis dari nomor sistem MiraTrade ke WhatsApp Anda. Default mati sampai nomor terverifikasi.'
                  : 'Sent automatically from the MiraTrade system number to your WhatsApp. Off until your number is verified.'}
              </p>
            </div>
          </div>
          {waSettings?.verified && (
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
        ) : waSettings && waSettings.configured === false ? (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">
            {isId ? 'Notifikasi WhatsApp belum terkonfigurasi di server.' : 'WhatsApp notifications are not configured on the server yet.'}
          </p>
        ) : (
          <>
            {waSettings?.verified && (
              <p className="text-[11px] text-emerald-600 dark:text-emerald-400">
                {isId ? `Nomor terverifikasi: ${waSettings.numberMasked}` : `Verified number: ${waSettings.numberMasked}`}
              </p>
            )}
            <div className="flex gap-2">
              <input
                type="tel"
                inputMode="tel"
                value={waNumber}
                onChange={(e) => setWaNumber(e.target.value)}
                placeholder="08xxxxxxxxxx"
                aria-label={isId ? 'Nomor WhatsApp Anda' : 'Your WhatsApp number'}
                className="min-w-0 flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200"
              />
              <button
                type="button"
                disabled={waBusy || waNumber.trim().length < 9}
                onClick={() => waAction(() => waApi('/api/wa-notifications/request-code', { number: waNumber }))}
                className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isId ? 'Kirim kode' : 'Send code'}
              </button>
            </div>
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="numeric"
                value={waCode}
                onChange={(e) => setWaCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                placeholder={isId ? 'Kode 6 digit dari WhatsApp' : '6-digit code from WhatsApp'}
                aria-label={isId ? 'Kode verifikasi WhatsApp' : 'WhatsApp verification code'}
                className="min-w-0 flex-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs text-slate-800 dark:text-slate-200"
              />
              <button
                type="button"
                disabled={waBusy || waCode.length !== 6}
                onClick={() => waAction(() => waApi('/api/wa-notifications/verify', { code: waCode }))}
                className="px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer disabled:opacity-50 shrink-0"
              >
                {isId ? 'Verifikasi' : 'Verify'}
              </button>
            </div>
            {waSettings?.verified && (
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
                  disabled={waBusy || !waSettings.enabled}
                  onClick={() => waAction(() => waApi('/api/wa-notifications/test', {}))}
                  className="mt-1 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200 cursor-pointer disabled:opacity-50"
                >
                  {isId ? 'Kirim notifikasi uji' : 'Send test notification'}
                </button>
              </div>
            )}
            {waMessage && <p className="text-[11px] text-slate-600 dark:text-slate-300">{waMessage}</p>}
          </>
        )}
      </div>

      {/* Custom Take Profit Notification Sound Settings Panel */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-lg bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-500 shrink-0">
              <Music2 className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                {isId ? 'Suara Kustom Take Profit' : 'Custom Take Profit Sound'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isId
                  ? 'Pilih jenis audio notifikasi saat posisi Take Profit (TP) tercapai'
                  : 'Choose the notification audio chime played when Take Profit hits'}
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

        {/* Built-in Audio Presets Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          {SOUND_PRESET_OPTIONS.map((opt) => {
            const selected = orderSoundPreset === opt.id;
            return (
              <div
                key={opt.id}
                role="button"
                tabIndex={0}
                onClick={() => onSelectOrderSoundPreset(opt.id)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onSelectOrderSoundPreset(opt.id);
                  }
                }}
                className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                  selected
                    ? 'border-emerald-500/50 bg-emerald-500/10'
                    : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/70 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    {selected && <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />}
                    <span
                      className={`text-xs font-semibold truncate ${
                        selected
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : 'text-slate-800 dark:text-slate-100'
                      }`}
                    >
                      {isId ? opt.labelId : opt.labelEn}
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                    {isId ? opt.descId : opt.descEn}
                  </p>
                </div>

                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPreviewOrderSound(opt.id);
                  }}
                  title={isId ? 'Putar contoh suara' : 'Preview sound'}
                  aria-label={`${isId ? 'Putar' : 'Play'} ${isId ? opt.labelId : opt.labelEn}`}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors shrink-0 cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                </button>
              </div>
            );
          })}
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
            <div
              role="button"
              tabIndex={0}
              onClick={() => onSelectOrderSoundPreset('custom_file')}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  onSelectOrderSoundPreset('custom_file');
                }
              }}
              className={`rounded-xl border px-3 py-2.5 flex items-center justify-between gap-2 transition-colors cursor-pointer ${
                orderSoundPreset === 'custom_file'
                  ? 'border-emerald-500/50 bg-emerald-500/10'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]/70'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  {orderSoundPreset === 'custom_file' && (
                    <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  )}
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {isId ? 'Audio Kustom' : 'Custom Audio'}: {customTpAudioName || 'custom-tp-sound'}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {isId ? 'Diputar otomatis saat Take Profit tercapai' : 'Played automatically when TP is hit'}
                </p>
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onPreviewOrderSound('custom_file');
                  }}
                  aria-label={isId ? 'Putar audio kustom' : 'Preview custom audio'}
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors cursor-pointer"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                </button>
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    onClearCustomTpAudio();
                  }}
                  aria-label={isId ? 'Hapus audio kustom' : 'Remove custom audio'}
                  className="p-2 rounded-lg border border-rose-500/30 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 transition-colors cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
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
              <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                {isId ? 'Ekspor Riwayat Trading (CSV)' : 'Export Closed Trades (CSV)'}
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {isId
                  ? 'Unduh seluruh riwayat posisi tertutup (Closed Trades) untuk audit & Excel'
                  : 'Download closed trade history as an Excel-ready CSV file'}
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

      {/* Plan & Subscription Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
        <h2 className="font-display font-semibold text-xs text-slate-400 uppercase tracking-wider">
          {isId ? 'Paket Langganan & Masa Berlaku' : 'Subscription Plan & Validity'}
        </h2>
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
              {planValidity.subline}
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

      {/* Install Mobile PWA Card */}
      <PWAInstallButton language={language} variant="card" />

      {/* Security & System Info */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-2 text-[11px] text-slate-500 dark:text-slate-400">
        <div className="flex items-center gap-2 font-medium text-slate-700 dark:text-slate-300">
          <ShieldCheck className="w-4 h-4 text-emerald-500" />
          <span>MiraTrade AI SaaS v2.5 (Exness MT5 Cloud)</span>
        </div>
        <p>
          {isId
            ? 'Sistem perlindungan cerdas, anti lonjakan berita, dan eksekusi MT5 Exness aktif.'
            : 'Smart protection system, news blackout filter, and Exness MT5 execution active.'}
        </p>
      </div>
    </div>
  );
};
