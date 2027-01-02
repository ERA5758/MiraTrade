import React from 'react';
import { MIRA_COMMAND_DECK_IMG } from './miraCommandDeckAsset';
import {
  AUTOPILOT_SPLASH_SESSION_KEY,
  autopilotSplashDurationMs,
  autopilotSplashStatusText,
  shouldShowAutopilotSplash,
  type AutopilotSplashState,
} from './autopilotSplash';

// Animasi pembuka chat Mira Autopilot (persetujuan pengguna
// 1 Jan 2027 "Gasa" untuk mockup splash): pengguna Pro membuka chat
// Mira pertama kali dalam satu sesi aplikasi -> splash ~2,2 detik di
// atas chat yang blur: Mira setengah badan identitas resmi (aset
// cutout Command Deck, tanpa tangan robot), cincin orbit emas-cyan
// berputar, "MIRA AUTOPILOT / POWERED BY GPT ASTRA 6", status asli
// server (mode, pair, sisa kuota Astra). Tap di mana saja / Lewati
// langsung menutup. Tidak memotong kuota, tidak memicu keputusan.
// prefers-reduced-motion: tampil tenang dan lebih singkat.

export function useMiraAutopilotSplash(
  planId: string,
  language: 'id' | 'en',
  state: AutopilotSplashState | null,
  statusFailed: boolean,
  serverLocked: boolean
) {
  const [visible, setVisible] = React.useState(false);
  const [leaving, setLeaving] = React.useState(false);
  const [reducedMotion, setReducedMotion] = React.useState(false);
  const timersRef = React.useRef<number[]>([]);

  const close = React.useCallback(() => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
    setLeaving(true);
    timersRef.current.push(window.setTimeout(() => setVisible(false), 320));
  }, []);

  React.useEffect(() => {
    let seen = true;
    try {
      seen = sessionStorage.getItem(AUTOPILOT_SPLASH_SESSION_KEY) === '1';
    } catch {
      seen = true; // sessionStorage tidak tersedia: jangan ganggu
    }
    if (!shouldShowAutopilotSplash(planId, seen)) return;
    try {
      sessionStorage.setItem(AUTOPILOT_SPLASH_SESSION_KEY, '1');
    } catch {
      // abaikan; splash tetap tampil sekali ini
    }
    const reduced =
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    setReducedMotion(reduced);
    setVisible(true);
    timersRef.current.push(
      window.setTimeout(close, autopilotSplashDurationMs(reduced))
    );
    return () => {
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current = [];
    };
    // Hanya keputusan tampil/tidak saat chat pertama dibuka sesi ini.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Server menyatakan bukan Pro: splash langsung hilang.
  React.useEffect(() => {
    if (serverLocked && visible) {
      timersRef.current.forEach((t) => window.clearTimeout(t));
      timersRef.current = [];
      setVisible(false);
    }
  }, [serverLocked, visible]);

  if (!visible) return null;

  const id = language === 'id';
  const statusText = autopilotSplashStatusText(state, statusFailed, language);

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={
        id
          ? 'Mira Autopilot, powered by GPT Astra 6'
          : 'Mira Autopilot, powered by GPT Astra 6'
      }
      onClick={close}
      className="fixed inset-0 z-[80] flex cursor-pointer flex-col items-center justify-center overflow-hidden px-6 text-center text-slate-100 transition-opacity duration-300"
      style={{
        opacity: leaving ? 0 : 1,
        background:
          'radial-gradient(circle at 50% 32%, rgba(246,211,101,.20), transparent 46%), radial-gradient(circle at 80% 76%, rgba(64,224,255,.14), transparent 44%), rgba(5,7,12,.78)',
        backdropFilter: 'blur(7px) brightness(.66)',
        WebkitBackdropFilter: 'blur(7px) brightness(.66)',
      }}
    >
      <style>{MAS_CSS}</style>
      <button
        type="button"
        onClick={(e) => {
          e.stopPropagation();
          close();
        }}
        className="absolute right-3 top-3 z-20 cursor-pointer rounded-full border border-amber-400/50 bg-black/55 px-3.5 py-1.5 text-xs font-bold text-amber-200"
      >
        {id ? 'Lewati' : 'Skip'}
      </button>

      {/* Mira setengah badan di dalam cincin orbit emas-cyan */}
      <div className="relative h-[248px] w-[248px] flex-none">
        <span aria-hidden="true" className="mas-ring absolute inset-0 rounded-full border-2 border-dashed border-amber-300/80" />
        <span aria-hidden="true" className="mas-ring-rev absolute inset-[22px] rounded-full border border-cyan-300/60" />
        <span
          aria-hidden="true"
          className="mas-orbit-dot absolute left-1/2 top-[-5px] h-2.5 w-2.5 -translate-x-1/2 rounded-full bg-cyan-300"
          style={{ boxShadow: '0 0 16px #40e0ff' }}
        />
        <img
          src={MIRA_COMMAND_DECK_IMG}
          alt="Mira AI"
          draggable={false}
          className="mas-mira pointer-events-none absolute bottom-0 left-1/2 h-[232px] -translate-x-1/2 select-none"
          style={{ filter: 'drop-shadow(0 0 30px rgba(246,211,101,.45))' }}
        />
      </div>

      <div className="mas-fadeup mt-5 text-[32px] font-black leading-tight tracking-[0.14em] text-white" style={{ animationDelay: '.4s' }}>
        MIRA <span className="text-amber-300">AUTOPILOT</span>
      </div>
      <div className="mas-fadeup mt-2 text-[12px] font-extrabold tracking-[0.34em] text-cyan-300" style={{ animationDelay: '.75s' }}>
        POWERED BY GPT ASTRA 6
      </div>
      <div className="mas-fadeup mt-2 text-[13px] font-bold tracking-wide text-amber-200" style={{ animationDelay: '.9s' }}>
        Mira Insting Hidup
      </div>
      <div className="mas-fadeup mt-1 text-[11.5px] text-slate-300" style={{ animationDelay: '.95s' }}>
        Mira memilih, EA menunggu, tesis menjaga.
      </div>
      <div
        aria-live="polite"
        className="mas-fadeup mt-5 rounded-full border border-amber-300/50 bg-amber-400/10 px-4 py-1.5 text-[12.5px] font-bold text-amber-100"
        style={{ animationDelay: '1.05s' }}
      >
        {statusText}
      </div>
      <div className="mt-5 h-1 w-48 overflow-hidden rounded-full bg-white/15">
        <div
          className="mas-progress h-full rounded-full bg-gradient-to-r from-cyan-300 to-amber-300"
          style={{ animationDuration: `${autopilotSplashDurationMs(reducedMotion)}ms` }}
        />
      </div>
    </div>
  );
}

const MAS_CSS = `
@keyframes mas-spin { to { transform: rotate(360deg); } }
@keyframes mas-spin-rev { to { transform: rotate(-360deg); } }
@keyframes mas-mira-in {
  from { opacity: 0; transform: translateX(-50%) translateY(16px) scale(.94); }
  to { opacity: 1; transform: translateX(-50%) translateY(0) scale(1); }
}
@keyframes mas-fadeup {
  from { opacity: 0; transform: translateY(14px); }
  to { opacity: 1; transform: translateY(0); }
}
@keyframes mas-progress { from { width: 0; } to { width: 100%; } }
.mas-ring { animation: mas-spin 7s linear infinite; }
.mas-ring-rev { animation: mas-spin-rev 5s linear infinite; }
.mas-mira { animation: mas-mira-in .8s ease both; }
.mas-fadeup { opacity: 0; animation: mas-fadeup .7s ease both; }
.mas-progress { animation: mas-progress linear both; }
@media (prefers-reduced-motion: reduce) {
  .mas-ring, .mas-ring-rev, .mas-mira, .mas-fadeup, .mas-progress {
    animation: none !important;
    opacity: 1 !important;
  }
  .mas-progress { width: 100% !important; }
}
`;
