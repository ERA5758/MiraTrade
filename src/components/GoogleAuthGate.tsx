import React, { useState } from 'react';
import { AlertCircle, Loader2, ShieldAlert, X } from 'lucide-react';
import authBackdropImg from '../assets/images/auth_alpine_backdrop_1797439428541.jpg';
import type { Language } from '../types/trading';

interface GoogleAuthGateProps {
  language: Language;
  onToggleLanguage: () => void;
  onSignIn: () => Promise<void>;
  signingIn: boolean;
  authError: string | null;
}

type LegalDocKind = 'terms' | 'privacy' | 'disclaimer' | null;

export const GoogleAuthGate: React.FC<GoogleAuthGateProps> = ({
  language,
  onToggleLanguage,
  onSignIn,
  signingIn,
  authError,
}) => {
  const [activeDoc, setActiveDoc] = useState<LegalDocKind>(null);
  const isId = language === 'id';

  const legalContent: Record<
    Exclude<LegalDocKind, null>,
    { title: string; paragraphs: string[] }
  > = {
    terms: {
      title: isId ? 'Perjanjian Layanan MiraTrade' : 'MiraTrade Terms of Service',
      paragraphs: isId
        ? [
            'MiraTrade adalah platform otomasi strategi grid trading, indikator kustom, dan analisa pasar berbasis AI dengan simulasi demo serta opsi jembatan koneksi akun broker eksternal.',
            'Anda bertanggung jawab penuh atas setiap parameter strategi, ukuran lot, batas drawdown, serta keputusan untuk menghubungkan atau mengeksekusi order pada akun trading pribadi Anda.',
            'Layanan analitik AI dan data pasar disediakan sebagaimana adanya untuk membantu riset teknis dan tidak merupakan nasihat keuangan atau jaminan hasil transaksi.',
          ]
        : [
            'MiraTrade provides grid trading automation, custom indicator tooling, AI market analysis, and optional external broker execution bridges.',
            'You remain solely responsible for every strategy parameter, lot sizing rule, drawdown limit, and any decision to connect or execute orders on your personal trading accounts.',
            'AI analytics and market feeds are provided as-is for technical research and do not constitute financial advice or guaranteed trading performance.',
          ],
    },
    privacy: {
      title: isId ? 'Kebijakan Privasi' : 'Privacy Policy',
      paragraphs: isId
        ? [
            'MiraTrade menggunakan Firebase Authentication (Google Sign-In) untuk mengamankan identitas akun Anda. Kami hanya membaca nama tampilan, email, dan UID akun untuk mengisolasi data milik Anda di Cloud Firestore.',
            'Konfigurasi bot, bot aktif, posisi terbuka, riwayat trade, dan log proteksi risiko disimpan pada path terisolasi per pengguna dan hanya dapat diakses oleh akun Google Anda.',
            'Kredensial sensitif akun broker eksternal tidak disimpan secara permanen di database publik.',
          ]
        : [
            'MiraTrade uses Firebase Authentication (Google Sign-In) to verify your identity. Only your display name, email, and unique UID are used to isolate your private workspace in Cloud Firestore.',
            'Your bot configurations, active bots, open positions, closed trade history, and risk logs are stored per user and accessible only by your authenticated Google account.',
            'Sensitive external broker passwords or private keys are never persisted to public storage.',
          ],
    },
    disclaimer: {
      title: isId ? 'Pemberitahuan Disclaimer Risiko' : 'Trading Risk Disclaimer',
      paragraphs: isId
        ? [
            'Trading forex, komoditas (seperti XAUUSD), indeks, dan aset kripto dengan leverage memiliki tingkat risiko kerugian yang tinggi dan mungkin tidak sesuai untuk semua investor.',
            'Hasil simulasi mode Demo dan uji historis (Backtest) tidak menjamin kinerja atau keuntungan di masa depan pada akun Real.',
            'Prinsip utama kami: Demo dulu, pahami mekanisme grid & manajemen risiko Anda, baru pertimbangkan akun real dengan dana yang siap Anda kelola risikonya.',
          ]
        : [
            'Trading leveraged forex, commodities (such as XAUUSD), indices, and crypto carries a high level of risk and may not be suitable for all investors.',
            'Demo simulation and historical backtest results do not guarantee future performance or profits on a live account.',
            'Core principle: Practice on demo first, thoroughly understand grid behavior and drawdown controls, before risking real capital.',
          ],
    },
  };

  return (
    <div className="min-h-screen w-full bg-[#06080E] text-slate-100 flex flex-col lg:grid lg:grid-cols-12 relative overflow-hidden">
      {/* Top Language Toggle */}
      <div className="fixed top-4 right-4 z-30">
        <button
          type="button"
          onClick={onToggleLanguage}
          className="min-h-[40px] px-3.5 py-2 rounded-full bg-black/50 hover:bg-black/70 backdrop-blur-md border border-white/15 text-xs font-mono-num font-medium text-slate-200 transition-colors whitespace-nowrap"
        >
          {isId ? 'ID' : 'EN'}
        </button>
      </div>

      {/* Atmospheric Backdrop (Top half on mobile, full-height 7-col hero on desktop) */}
      <div className="relative h-[44vh] min-h-[270px] sm:h-[48vh] lg:h-auto lg:min-h-screen lg:col-span-7 overflow-hidden bg-gradient-to-b from-[#1a183b] via-[#101324] to-[#06080E]">
        <img
          src={authBackdropImg}
          alt="MiraTrade Alpine Dusk"
          referrerPolicy="no-referrer"
          className="w-full h-full object-cover object-center opacity-90 select-none"
        />
        {/* Smooth mobile bottom fade & desktop right fade into #06080E */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-[#06080E]/55 to-[#06080E] lg:bg-gradient-to-r lg:from-black/20 lg:via-[#06080E]/45 lg:to-[#06080E]" />
        <div className="hidden lg:flex absolute bottom-12 left-12 right-12 flex-col gap-3 max-w-lg">
          <div className="flex items-center gap-3">
            <img
              src="/assets/aistudio/Icon_MiraTrade_bf015709.png"
              alt="MiraTrade Icon"
              className="w-10 h-10 rounded-xl object-cover border border-amber-400/25 shadow-md"
            />
            <span className="font-display text-2xl font-bold tracking-tight">
              <span className="text-white">Mira</span>
              <span className="text-amber-400">Trade</span>
            </span>
          </div>
          <p className="text-sm text-slate-300/90 leading-relaxed">
            {isId
              ? 'Terminal AI Grid & Custom Indicator Autotrade dengan proteksi berita otomatis dan sinkronisasi cloud real-time.'
              : 'AI Grid & Custom Indicator Autotrade terminal with automatic news protection and real-time cloud synchronization.'}
          </p>
        </div>
      </div>

      {/* Sign-In Content Stack */}
      <div className="flex-1 lg:col-span-5 flex flex-col justify-between px-6 pb-8 pt-2 sm:px-10 lg:px-12 lg:py-12 relative z-10 -mt-10 lg:mt-0">
        <div className="flex-1 flex flex-col justify-center max-w-md w-full mx-auto">
          {/* Brand Lockup */}
          <div className="flex items-center justify-center lg:justify-start gap-3 mb-5">
            <img
              src="/assets/aistudio/Icon_MiraTrade_bf015709.png"
              alt="MiraTrade Icon"
              className="w-11 h-11 rounded-xl object-cover border border-amber-400/30 shadow-lg shadow-amber-500/10"
            />
            <span className="font-display text-3xl font-bold tracking-tight">
              <span className="text-white">Mira</span>
              <span className="text-amber-400">Trade</span>
            </span>
          </div>

          {/* Primary Display Headline */}
          <h1 className="font-display text-[1.85rem] sm:text-4xl font-bold tracking-tight text-white text-center lg:text-left leading-[1.18] [text-wrap:balance]">
            {isId ? 'Mulai perjalanan autotrading Anda' : 'Start your autotrading journey'}
          </h1>

          <p className="mt-3 text-sm text-slate-400 text-center lg:text-left leading-relaxed">
            {isId
              ? 'Demo dulu, paham dulu, baru real. Masuk dengan akun Google untuk menyimpan bot dan riwayat trading Anda.'
              : 'Demo first, master it, then go real. Sign in with Google to sync your bots and trading history.'}
          </p>

          {/* Primary Google Sign-In Button Only */}
          <div className="mt-8 space-y-3">
            <button
              type="button"
              onClick={() => {
                void onSignIn();
              }}
              disabled={signingIn}
              className="w-full min-h-[54px] px-5 py-3.5 rounded-2xl bg-white hover:bg-slate-100 active:scale-[0.99] text-[#0B0F17] font-display font-semibold text-base flex items-center justify-center gap-3 shadow-xl shadow-black/50 transition-all whitespace-nowrap disabled:opacity-70 disabled:cursor-wait cursor-pointer"
            >
              {signingIn ? (
                <Loader2 className="w-5 h-5 animate-spin text-slate-700 shrink-0" />
              ) : (
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"
                  />
                </svg>
              )}
              <span>
                {signingIn
                  ? isId
                    ? 'Menghubungkan Google...'
                    : 'Connecting Google...'
                  : isId
                    ? 'Lanjutkan dengan Google'
                    : 'Continue with Google'}
              </span>
            </button>

            {authError && (
              <div
                role="alert"
                className="rounded-xl border border-rose-500/35 bg-rose-500/10 px-3.5 py-3 flex items-start gap-2.5 text-xs text-rose-200 leading-relaxed"
              >
                <AlertCircle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
                <span>{authError}</span>
              </div>
            )}
          </div>
        </div>

        {/* Footer Legal & Risk Disclaimer Links */}
        <footer className="max-w-md w-full mx-auto pt-6 text-center lg:text-left">
          <p className="text-xs text-slate-400 leading-relaxed">
            {isId ? 'Dengan menggunakan MiraTrade, Anda setuju dengan ' : 'By using MiraTrade, you agree to our '}
            <button
              type="button"
              onClick={() => setActiveDoc('terms')}
              className="text-slate-200 underline underline-offset-2 hover:text-amber-400 transition-colors cursor-pointer"
            >
              {isId ? 'Perjanjian Layanan' : 'Terms of Service'}
            </button>
            {', '}
            <button
              type="button"
              onClick={() => setActiveDoc('privacy')}
              className="text-slate-200 underline underline-offset-2 hover:text-amber-400 transition-colors cursor-pointer"
            >
              {isId ? 'Kebijakan Privasi' : 'Privacy Policy'}
            </button>
            {isId ? ' dan ' : ' and '}
            <button
              type="button"
              onClick={() => setActiveDoc('disclaimer')}
              className="text-slate-200 underline underline-offset-2 hover:text-amber-400 transition-colors cursor-pointer"
            >
              {isId ? 'Pemberitahuan Disclaimer' : 'Risk Disclaimer'}
            </button>
            .
          </p>
        </footer>
      </div>

      {/* Legal & Disclaimer Modal Sheet */}
      {activeDoc && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="legal-doc-title"
          className="fixed inset-0 z-50 bg-black/75 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
          onClick={() => setActiveDoc(null)}
        >
          <div
            className="w-full max-w-lg rounded-t-3xl sm:rounded-2xl bg-[#0F1521] border border-slate-800 p-6 shadow-2xl space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="w-10 h-1 bg-slate-700 rounded-full mx-auto sm:hidden" />
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <ShieldAlert className="w-5 h-5 text-amber-400 shrink-0" />
                <h2 id="legal-doc-title" className="font-display text-base font-bold text-white">
                  {legalContent[activeDoc].title}
                </h2>
              </div>
              <button
                type="button"
                aria-label="Close"
                onClick={() => setActiveDoc(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs sm:text-sm text-slate-300 leading-relaxed max-h-[55vh] overflow-y-auto pr-1">
              {legalContent[activeDoc].paragraphs.map((p, idx) => (
                <p key={idx}>{p}</p>
              ))}
            </div>
            <button
              type="button"
              onClick={() => setActiveDoc(null)}
              className="w-full min-h-[44px] rounded-xl bg-amber-500 hover:bg-amber-400 text-[#0B0F17] font-display font-semibold text-sm transition-colors cursor-pointer"
            >
              {isId ? 'Mengerti' : 'Understood'}
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
