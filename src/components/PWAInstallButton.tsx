import React, { useEffect, useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { Language } from '../types/trading';
import { HelpTip } from './HelpTip';
import { HELP_TOPICS } from './helpContent';

interface PWAInstallButtonProps {
  language: Language;
  variant?: 'compact' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  language,
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, wantsInstall, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);
  const [autoDismissed, setAutoDismissed] = useState(false);
  // Chrome fires beforeinstallprompt a moment after load; give it a few
  // seconds before falling back to manual menu instructions.
  const [promptWaited, setPromptWaited] = useState(false);
  useEffect(() => {
    if (!wantsInstall) return;
    const t = window.setTimeout(() => setPromptWaited(true), 4000);
    return () => window.clearTimeout(t);
  }, [wantsInstall]);

  if (isInstalled) {
    return null;
  }

  const labelInstall = language === 'id' ? 'Install App' : 'Install App';
  const labelIOS = language === 'id' ? 'Install iOS' : 'Install iOS';

  // Arrived from a download button (/?install=1): open the install sheet
  // right away. The native prompt still needs this one tap, browsers do
  // not allow install prompts without a user gesture on this origin.
  if (variant === 'compact' && wantsInstall && !autoDismissed) {
    const closeAuto = () => {
      setAutoDismissed(true);
      const url = new URL(window.location.href);
      url.searchParams.delete('install');
      window.history.replaceState({}, '', url.toString());
    };
    return (
      <div className="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/70 p-4">
        <div className="w-full max-w-sm rounded-2xl border border-amber-500/30 bg-[#0B0F17] p-5 shadow-2xl space-y-4 text-center">
          <div className="flex justify-end">
            <button
              type="button"
              onClick={closeAuto}
              aria-label={language === 'id' ? 'Tutup' : 'Close'}
              className="p-1 text-slate-400 hover:text-white"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <img
            src="/pwa-192x192.png"
            alt="MiraTrade"
            className="w-16 h-16 rounded-2xl border border-amber-500/40 object-cover mx-auto"
          />
          <div className="space-y-1">
            <div className="font-display font-semibold text-base text-white">
              {language === 'id' ? 'Pasang MiraTrade di HP Anda' : 'Install MiraTrade on your phone'}
            </div>
            <p className="text-xs text-slate-400 leading-relaxed">
              {isIOS
                ? language === 'id'
                  ? 'Ketuk tombol Bagikan (Share) di Safari, lalu pilih "Tambah ke Layar Utama".'
                  : 'Tap Share in Safari, then choose "Add to Home Screen".'
                : isInstallable
                  ? language === 'id'
                    ? 'Satu ketukan lagi, MiraTrade terpasang di layar utama dan terbuka layar penuh.'
                    : 'One more tap and MiraTrade installs to your home screen, full-screen.'
                  : !promptWaited
                    ? language === 'id'
                      ? 'Menyiapkan install dari Chrome, tunggu sebentar…'
                      : 'Preparing the Chrome install prompt, one moment…'
                    : language === 'id'
                      ? 'Buka menu browser (⋮) lalu pilih "Tambahkan ke layar utama / Install app".'
                      : 'Open the browser menu (⋮) and choose "Add to Home screen / Install app".'}
            </p>
          </div>
          {isInstallable && (
            <button
              type="button"
              onClick={async () => {
                const ok = await install();
                if (ok) closeAuto();
              }}
              className="w-full rounded-xl bg-emerald-600 hover:bg-emerald-500 py-3 text-sm font-semibold text-white inline-flex items-center justify-center gap-2"
            >
              <Download className="w-4 h-4" />
              <span>{language === 'id' ? 'Install Sekarang' : 'Install Now'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={closeAuto}
            className="w-full rounded-xl border border-slate-700 py-2.5 text-xs font-medium text-slate-300 hover:text-white"
          >
            {language === 'id' ? 'Nanti saja, buka aplikasinya' : 'Later, open the app'}
          </button>
        </div>
      </div>
    );
  }

  if (variant === 'card') {
    if (!isInstallable && !isIOS) {
      return (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-2">
          <div className="flex items-center gap-3">
            <img
              src="/pwa-192x192.png"
              alt="MiraTrade Icon"
              className="w-10 h-10 rounded-xl border border-amber-500/30 object-cover shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <div className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                  {language === 'id' ? 'Aplikasi HP (PWA)' : 'Mobile App (PWA)'}
                </div>
                <HelpTip topic={HELP_TOPICS.pwaInstall} />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {language === 'id' ? 'Pasang lewat menu browser (⋮).' : 'Install via the browser menu (⋮).'}
              </p>
            </div>
          </div>
        </div>
      );
    }

    return (
      <>
        <div className="rounded-xl border border-emerald-500/30 bg-white dark:bg-[#111827] p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <img
              src="/pwa-192x192.png"
              alt="MiraTrade Icon"
              className="w-10 h-10 rounded-xl border border-amber-500/30 object-cover shrink-0"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1">
                <div className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                  {language === 'id' ? 'Pasang MiraTrade di HP' : 'Install MiraTrade App'}
                </div>
                <HelpTip topic={HELP_TOPICS.pwaInstall} />
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {language === 'id' ? 'Layar penuh dari beranda HP.' : 'Full-screen from your home screen.'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={isInstallable ? install : () => setShowIOSGuide(true)}
            className="px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <Download className="w-3.5 h-3.5" />
            <span>{isInstallable ? labelInstall : labelIOS}</span>
          </button>
        </div>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] p-5 shadow-xl space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-emerald-500" />
                  <span>
                    {language === 'id' ? 'Install di iPhone / iPad' : 'Install on iPhone / iPad'}
                  </span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {language === 'id' ? (
                  <>
                    1. Ketuk tombol <strong>Bagikan (Share)</strong> di bilah Safari.<br />
                    2. Gulir ke bawah lalu pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.
                  </>
                ) : (
                  <>
                    1. Tap the <strong>Share</strong> button in Safari toolbar.<br />
                    2. Scroll down and tap <strong>Add to Home Screen</strong>.
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 py-2 text-xs font-medium text-white"
              >
                {language === 'id' ? 'Mengerti' : 'Got it'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  if (isInstallable) {
    return (
      <button
        type="button"
        onClick={install}
        title={labelInstall}
        className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium transition-colors whitespace-nowrap"
      >
        <Download className="w-3.5 h-3.5" />
        <span>{labelInstall}</span>
      </button>
    );
  }

  if (isIOS) {
    return (
      <>
        <button
          type="button"
          onClick={() => setShowIOSGuide(true)}
          className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[11px] font-medium transition-colors whitespace-nowrap"
        >
          <Download className="w-3.5 h-3.5" />
          <span>{labelIOS}</span>
        </button>

        {showIOSGuide && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
            <div className="w-full max-w-sm rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] p-5 shadow-xl space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-white flex items-center gap-2">
                  <Smartphone className="w-4 h-4 text-emerald-500" />
                  <span>
                    {language === 'id' ? 'Install di iPhone / iPad' : 'Install on iPhone / iPad'}
                  </span>
                </h3>
                <button
                  type="button"
                  onClick={() => setShowIOSGuide(false)}
                  className="p-1 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {language === 'id' ? (
                  <>
                    1. Ketuk tombol <strong>Bagikan (Share)</strong> di bilah Safari.<br />
                    2. Gulir ke bawah lalu pilih <strong>Tambah ke Layar Utama (Add to Home Screen)</strong>.
                  </>
                ) : (
                  <>
                    1. Tap the <strong>Share</strong> button in Safari toolbar.<br />
                    2. Scroll down and tap <strong>Add to Home Screen</strong>.
                  </>
                )}
              </p>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                className="w-full rounded-lg bg-emerald-600 hover:bg-emerald-500 py-2 text-xs font-medium text-white"
              >
                {language === 'id' ? 'Mengerti' : 'Got it'}
              </button>
            </div>
          </div>
        )}
      </>
    );
  }

  return null;
};
