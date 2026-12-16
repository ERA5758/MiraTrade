import React from 'react';
import { Sun, Moon, LogIn, LogOut, ShieldCheck, Globe, CreditCard, Bell, Volume2 } from 'lucide-react';
import { type Language, type ThemeMode, type PlanId, type BillingCycle } from '../types/trading';
import { t } from '../i18n/translations';
import { PWAInstallButton } from './PWAInstallButton';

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
  browserNotifEnabled: boolean;
  onToggleBrowserNotif: () => void;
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
  onOpenPlansModal,
  orderSoundEnabled,
  onToggleOrderSound,
  browserNotifEnabled,
  onToggleBrowserNotif,
}) => {
  return (
    <div className="space-y-4 pb-20">
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4">
        <h1 className="font-display font-bold text-base text-slate-900 dark:text-white">
          {language === 'id' ? 'Pengaturan' : 'Settings'}
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          {language === 'id' ? 'Sesuaikan akun, tema, bahasa, dan paket Anda' : 'Manage account, theme, language and plan'}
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
                {user?.displayName || user?.email || (language === 'id' ? 'Tamu (Lokal)' : 'Guest Mode')}
              </div>
              <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                {user ? (language === 'id' ? 'Terhubung ke Cloud Firestore' : 'Cloud Synced') : (language === 'id' ? 'Penyimpanan lokal perangkat' : 'Local device storage')}
              </div>
            </div>
          </div>
        </div>

        {user ? (
          <button
            type="button"
            onClick={onSignOut}
            className="w-full py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center justify-center gap-2 transition-colors"
          >
            <LogOut className="w-4 h-4" />
            <span>{t(language, 'signOut')}</span>
          </button>
        ) : (
          <button
            type="button"
            onClick={onSignIn}
            className="w-full py-2.5 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center justify-center gap-2 transition-colors"
          >
            <LogIn className="w-4 h-4" />
            <span>{t(language, 'signInGoogle')}</span>
          </button>
        )}
      </div>

      {/* Preferences Section */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
        <h2 className="font-display font-semibold text-xs text-slate-400 uppercase tracking-wider">
          {language === 'id' ? 'Preferensi Tampilan' : 'Preferences'}
        </h2>

        <div className="flex items-center justify-between py-1">
          <div className="flex items-center gap-2.5">
            {theme === 'dark' ? <Moon className="w-4 h-4 text-emerald-400" /> : <Sun className="w-4 h-4 text-amber-500" />}
            <span className="text-xs text-slate-800 dark:text-slate-200 font-medium">
              {language === 'id' ? 'Mode Gelap / Terang' : 'Dark / Light Theme'}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleTheme}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-200"
          >
            {theme === 'dark' ? 'Dark' : 'Light'}
          </button>
        </div>

        <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Globe className="w-4 h-4 text-sky-500" />
            <span className="text-xs text-slate-800 dark:text-slate-200 font-medium">
              {language === 'id' ? 'Bahasa (Language)' : 'Language'}
            </span>
          </div>
          <button
            type="button"
            onClick={onToggleLanguage}
            className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono-num font-semibold text-slate-800 dark:text-slate-200"
          >
            {language === 'id' ? 'Bahasa Indonesia (ID)' : 'English (EN)'}
          </button>
        </div>

        <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Volume2 className="w-4 h-4 text-emerald-500" />
            <div>
              <div className="text-xs text-slate-800 dark:text-slate-200 font-medium">
                {language === 'id' ? 'Suara Tutup Order' : 'Order Close Sound'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {language === 'id' ? 'Bunyi nada saat TP/SL atau close posisi' : 'Audio chime on TP/SL or manual close'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleOrderSound}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
              orderSoundEnabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            {orderSoundEnabled ? (language === 'id' ? 'Aktif' : 'On') : (language === 'id' ? 'Mati' : 'Off')}
          </button>
        </div>

        <div className="flex items-center justify-between py-1 border-t border-slate-100 dark:border-slate-800">
          <div className="flex items-center gap-2.5">
            <Bell className="w-4 h-4 text-amber-500" />
            <div>
              <div className="text-xs text-slate-800 dark:text-slate-200 font-medium">
                {language === 'id' ? 'Notifikasi Browser / HP' : 'Device Push Notifications'}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400">
                {language === 'id' ? 'Peringatan tutup order saat app diminimize' : 'System alert when order closes in background'}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onToggleBrowserNotif}
            className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
              browserNotifEnabled
                ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
            }`}
          >
            {browserNotifEnabled ? (language === 'id' ? 'Aktif' : 'On') : (language === 'id' ? 'Aktifkan' : 'Enable')}
          </button>
        </div>
      </div>

      {/* Plan & Subscription Card */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
        <h2 className="font-display font-semibold text-xs text-slate-400 uppercase tracking-wider">
          {language === 'id' ? 'Paket Langganan' : 'Subscription Plan'}
        </h2>
        <div className="flex items-center justify-between">
          <div>
            <div className="font-display font-bold text-sm text-slate-900 dark:text-white">
              {planId} Plan
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400">
              {language === 'id' ? 'Kelola kuota bot & akun' : 'Manage bots & accounts quota'}
            </div>
          </div>
          <button
            type="button"
            onClick={onOpenPlansModal}
            className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium flex items-center gap-1.5 transition-colors"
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
          {language === 'id'
            ? 'Sistem perlindungan cerdas, anti lonjakan berita, dan eksekusi MT5 Exness aktif.'
            : 'Smart protection system, news blackout filter, and Exness MT5 execution active.'}
        </p>
      </div>
    </div>
  );
};
