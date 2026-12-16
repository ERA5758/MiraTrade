import React, { useState } from 'react';
import { Download, Smartphone, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';
import type { Language } from '../types/trading';

interface PWAInstallButtonProps {
  language: Language;
  variant?: 'compact' | 'card';
}

export const PWAInstallButton: React.FC<PWAInstallButtonProps> = ({
  language,
  variant = 'compact',
}) => {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled) {
    return null;
  }

  const labelInstall = language === 'id' ? 'Install App' : 'Install App';
  const labelIOS = language === 'id' ? 'Install iOS' : 'Install iOS';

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
              <div className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                {language === 'id' ? 'Aplikasi HP (PWA)' : 'Mobile App (PWA)'}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {language === 'id'
                  ? 'Buka menu browser (⋮) lalu pilih "Tambahkan ke layar utama / Install app".'
                  : 'Open browser menu (⋮) and tap "Add to Home screen / Install app".'}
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
              <div className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                {language === 'id' ? 'Pasang MiraTrade di HP' : 'Install MiraTrade App'}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {language === 'id'
                  ? 'Akses cepat layar penuh langsung dari beranda HP Anda.'
                  : 'Launch full-screen directly from your home screen.'}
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
