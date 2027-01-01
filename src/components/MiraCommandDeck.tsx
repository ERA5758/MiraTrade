import React from 'react';
import { MIRA_COMMAND_DECK_IMG } from './miraCommandDeckAsset';
import {
  COMMAND_DECK_TIMEOUT_MS,
  commandDeckErrorOutcome,
  commandDeckTimeoutOutcome,
  type CommandDeckMode,
  type CommandDeckOutcome,
  type CommandDeckPhase,
} from './commandDeck';

// Mira Command Deck — overlay full-screen saat Autopilot dimulai
// (persetujuan pengguna 1 Jan 2027 "Pakai yg ini aja", referensi video
// pengguna: layar terkunci, aplikasi blur, Mira setengah badan
// mengoperasikan panel hologram seperti Iron Man).
//
// Fase mengikuti proses asli: SCAN PASAR -> ASTRA BERPIKIR selama
// request keputusan berjalan -> RISK GATE -> hasil asli server
// (commandDeck.ts). Tombol Lewati selalu ada dan proses server tetap
// jalan; batas aman 30 detik menutup overlay dengan pesan jujur.
// Animasi hanya transform/opacity; prefers-reduced-motion = tenang.

interface DeckState {
  phase: CommandDeckPhase;
  symbol: string;
  mode: CommandDeckMode;
  outcome: CommandDeckOutcome | null;
}

export interface CommandDeckRunOptions {
  symbol: string;
  mode: CommandDeckMode;
  /** Proses asli (settings/decide). Kembalikan hasil akhir overlay. */
  run: () => Promise<CommandDeckOutcome>;
}

export function useMiraCommandDeck(language: 'id' | 'en') {
  const [deck, setDeck] = React.useState<DeckState | null>(null);
  const runIdRef = React.useRef(0);
  const timersRef = React.useRef<number[]>([]);

  const clearTimers = React.useCallback(() => {
    timersRef.current.forEach((t) => window.clearTimeout(t));
    timersRef.current = [];
  }, []);

  const later = React.useCallback((fn: () => void, ms: number) => {
    timersRef.current.push(window.setTimeout(fn, ms));
  }, []);

  const close = React.useCallback(() => {
    runIdRef.current += 1;
    clearTimers();
    setDeck(null);
  }, [clearTimers]);

  const start = React.useCallback(
    async ({ symbol, mode, run }: CommandDeckRunOptions): Promise<void> => {
      const runId = ++runIdRef.current;
      clearTimers();
      const alive = () => runIdRef.current === runId;
      setDeck({ phase: 'scan', symbol, mode, outcome: null });
      // Scan pasar + Astra berjalan di dalam satu request server;
      // label fase bergeser ke ASTRA BERPIKIR dan bertahan di sana
      // sampai request benar-benar selesai.
      later(() => {
        if (alive()) setDeck((d) => (d && d.phase === 'scan' ? { ...d, phase: 'astra' } : d));
      }, 1100);
      // Batas aman: jangan kunci pengguna lebih dari prosesnya.
      later(() => {
        if (!alive()) return;
        setDeck((d) =>
          d && !d.outcome
            ? { ...d, phase: 'timeout', outcome: commandDeckTimeoutOutcome(language) }
            : d
        );
        later(() => {
          if (alive()) close();
        }, 3200);
      }, COMMAND_DECK_TIMEOUT_MS);

      try {
        const outcome = await run();
        if (!alive()) return; // dilewati pengguna; hasil tetap di chat/panel
        setDeck((d) => (d ? { ...d, phase: 'gate', outcome } : d));
        later(() => {
          if (!alive()) return;
          setDeck((d) => (d ? { ...d, phase: outcome.tone === 'error' ? 'error' : 'done' } : d));
          later(() => {
            if (alive()) close();
          }, outcome.tone === 'error' ? 4200 : 3000);
        }, 750);
      } catch (err) {
        if (!alive()) return;
        const outcome = commandDeckErrorOutcome(
          err instanceof Error ? err.message : '',
          language
        );
        setDeck((d) => (d ? { ...d, phase: 'error', outcome } : d));
        later(() => {
          if (alive()) close();
        }, 4200);
      }
    },
    [clearTimers, close, language, later]
  );

  React.useEffect(() => clearTimers, [clearTimers]);

  const overlay = deck ? (
    <MiraCommandDeckOverlay
      phase={deck.phase}
      symbol={deck.symbol}
      mode={deck.mode}
      outcome={deck.outcome}
      language={language}
      onSkip={close}
    />
  ) : null;

  return { start, close, overlay, isOpen: deck !== null };
}

const PHASE_TEXT: Record<
  CommandDeckPhase,
  { id: [string, string]; en: [string, string] }
> = {
  scan: {
    id: ['SCAN PASAR', 'Mira membaca pasar…'],
    en: ['MARKET SCAN', 'Mira is reading the market…'],
  },
  astra: {
    id: ['ASTRA BERPIKIR', 'Mira memilih EA untukmu…'],
    en: ['ASTRA THINKING', 'Mira is choosing an EA…'],
  },
  gate: {
    id: ['RISK GATE', 'Preset kamu diperiksa…'],
    en: ['RISK GATE', 'Checking your preset…'],
  },
  done: { id: ['SELESAI', ''], en: ['DONE', ''] },
  error: { id: ['BERHENTI', ''], en: ['STOPPED', ''] },
  timeout: { id: ['SERVER LANJUT', ''], en: ['SERVER CONTINUES', ''] },
};

// Candle hologram dekoratif (bukan data harga): tumbuh saat scan.
const CANDLES: Array<[number, number, boolean, number]> = [
  [4, 34, true, 0], [12, 24, false, 90], [20, 48, true, 180], [28, 36, true, 270],
  [36, 62, true, 360], [44, 42, false, 450], [52, 78, true, 540], [60, 56, true, 630],
  [68, 92, true, 720], [76, 66, false, 810], [84, 104, true, 900], [92, 84, true, 990],
];

const CATEGORY_CHIPS = ['Breakout', 'Sideways', 'Reversal', 'Penerusan Tren'];

export const MiraCommandDeckOverlay: React.FC<{
  phase: CommandDeckPhase;
  symbol: string;
  mode: CommandDeckMode;
  outcome: CommandDeckOutcome | null;
  language: 'id' | 'en';
  onSkip: () => void;
}> = ({ phase, symbol, mode, outcome, language, onSkip }) => {
  const id = language === 'id';
  const finished = phase === 'done' || phase === 'error' || phase === 'timeout';
  const isError = phase === 'error' || outcome?.tone === 'error';
  const [phaseLabel, phaseTitle] = PHASE_TEXT[phase][language];
  const title = finished && outcome ? outcome.title : phaseTitle;
  const detail =
    finished && outcome
      ? outcome.detail
      : phase === 'gate'
        ? id
          ? 'Lot, jam aktif, posisi, dan batas harian tidak bisa dilanggar Mira.'
          : 'Lot, hours, positions and daily limits cannot be overridden by Mira.'
        : id
          ? `${mode === 'copilot' ? 'Co-pilot' : 'Autopilot Demo'} · akun demo saja · kamu bisa lewati kapan saja`
          : `${mode === 'copilot' ? 'Co-pilot' : 'Demo Autopilot'} · demo account only · skip anytime`;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={id ? 'Mira Command Deck — autopilot dimulai' : 'Mira Command Deck — autopilot starting'}
      className="fixed inset-0 z-[90] overflow-hidden text-slate-100"
      style={{
        background:
          'radial-gradient(circle at 78% 16%, rgba(246,211,101,.20), transparent 46%), radial-gradient(circle at 12% 78%, rgba(64,224,255,.14), transparent 44%), rgba(4,7,13,.72)',
        backdropFilter: 'blur(9px) brightness(.62)',
        WebkitBackdropFilter: 'blur(9px) brightness(.62)',
      }}
    >
      <style>{MCD_CSS}</style>

      <div className="absolute left-3 top-3 z-20 flex items-center gap-1.5 rounded-full border border-cyan-300/50 bg-black/55 px-2.5 py-1 text-[10px] font-extrabold tracking-[0.18em] text-cyan-200">
        <span className="mcd-pulse inline-block h-1.5 w-1.5 rounded-full bg-cyan-300" />
        {id ? 'LAYAR TERKUNCI · MIRA BEKERJA' : 'SCREEN LOCKED · MIRA WORKING'}
      </div>
      <button
        type="button"
        onClick={onSkip}
        className="absolute right-3 top-3 z-20 cursor-pointer rounded-full border border-amber-400/50 bg-black/55 px-3.5 py-1.5 text-xs font-bold text-amber-200"
      >
        {id ? 'Lewati' : 'Skip'}
      </button>

      <div className="relative mx-auto h-full w-full max-w-md">
        {/* Mira setengah badan, identitas resmi */}
        <img
          src={MIRA_COMMAND_DECK_IMG}
          alt="Mira AI"
          draggable={false}
          className="mcd-mira pointer-events-none absolute bottom-[24%] left-0 z-10 w-[58%] max-w-[270px] select-none"
          style={{ filter: 'drop-shadow(0 0 26px rgba(246,211,101,.35))' }}
        />

        {/* Panel hologram kecil: pair preset + scanning */}
        <div className="mcd-panel absolute right-3 top-[11%] z-10 w-[44%] rounded-xl border border-amber-300/60 bg-black/45 px-3 py-2 shadow-[0_0_22px_rgba(246,211,101,.18)]" style={{ animationDelay: '.25s' }}>
          <div className="flex items-center justify-between text-sm font-extrabold tracking-wide text-white">
            {outcome?.symbol || symbol}
            <span className="text-emerald-300">✓</span>
          </div>
          <svg viewBox="0 0 100 22" className="mt-1 h-5 w-full" aria-hidden="true">
            <polyline points="0,16 12,10 24,14 36,7 48,12 60,5 72,10 84,4 100,8" fill="none" stroke="#f6d365" strokeWidth="1.6" />
          </svg>
        </div>
        <div className="mcd-panel absolute right-3 top-[24%] z-10 w-[44%] rounded-xl border border-amber-300/60 bg-black/45 px-3 py-2 shadow-[0_0_22px_rgba(246,211,101,.18)]" style={{ animationDelay: '.55s' }}>
          <div className="flex items-center justify-between text-sm font-extrabold tracking-wide text-white">
            {finished ? (isError ? (id ? 'Berhenti' : 'Stopped') : id ? 'Selesai' : 'Done') : 'Scanning…'}
            <span className={isError ? 'text-rose-300' : 'text-emerald-300'}>{isError ? '✕' : '✓'}</span>
          </div>
          <svg viewBox="0 0 100 22" className="mt-1 h-5 w-full" aria-hidden="true">
            <polyline points="0,14 14,8 28,13 42,6 56,11 70,5 84,9 100,6" fill="none" stroke="#40e0ff" strokeWidth="1.6" />
          </svg>
        </div>

        {/* Chip kategori EA generik sebelum keputusan; EA terpilih
            hanya tampil sesudah keputusan asli datang. */}
        <div className="absolute right-3 top-[37%] z-10 flex w-[44%] flex-col items-stretch gap-1.5">
          {finished && outcome?.eaName ? (
            <div
              className={`mcd-panel rounded-xl border px-3 py-2 text-[12px] font-extrabold ${
                isError
                  ? 'border-rose-400/70 bg-rose-500/15 text-rose-100'
                  : 'border-amber-300 bg-amber-400/20 text-amber-100 shadow-[0_0_26px_rgba(246,211,101,.45)]'
              }`}
            >
              {outcome.eaName}
              <span className="block text-[10px] font-semibold opacity-80">
                {outcome.kind === 'copilot_pending'
                  ? id
                    ? 'rekomendasi · belum jalan'
                    : 'recommendation · not running yet'
                  : outcome.kind === 'demo_active'
                    ? id
                      ? 'jalan di akun demo'
                      : 'running on demo'
                    : outcome.symbol || symbol}
              </span>
            </div>
          ) : (
            CATEGORY_CHIPS.map((chip, i) => (
              <div
                key={chip}
                className="mcd-panel rounded-lg border border-cyan-300/40 bg-cyan-400/10 px-2.5 py-1 text-[11px] font-bold text-cyan-100"
                style={{ animationDelay: `${0.85 + i * 0.16}s`, opacity: finished ? 0.35 : undefined }}
              >
                {chip}
              </div>
            ))
          )}
        </div>

        {/* Panel chart hologram besar yang disentuh tangan robot */}
        <div
          className={`mcd-chart absolute bottom-[19%] left-[7%] right-3 z-[5] h-[30%] rounded-2xl border bg-black/40 ${
            isError && finished
              ? 'border-rose-400/70 shadow-[0_0_34px_rgba(244,63,94,.35)]'
              : 'border-amber-300/70 shadow-[0_0_34px_rgba(246,211,101,.28)]'
          }`}
          aria-hidden="true"
        >
          {CANDLES.map(([left, height, up, delay], i) => (
            <span
              key={i}
              className="mcd-candle absolute bottom-[16%] w-[9px] rounded-[2px]"
              style={{
                left: `${left}%`,
                height: `${height}%`,
                maxHeight: '78%',
                background: up ? '#35d07f' : '#e05252',
                animationDelay: `${delay}ms`,
              }}
            />
          ))}
          <svg viewBox="0 0 100 40" preserveAspectRatio="none" className="absolute inset-x-2 bottom-[12%] h-[62%] w-[calc(100%-16px)]">
            <polyline
              points="0,34 16,28 32,30 48,20 64,22 80,12 100,6"
              fill="none"
              stroke="#f6d365"
              strokeWidth="1.4"
              className="mcd-trend"
            />
          </svg>
          {/* Partikel cahaya saat hasil berhasil */}
          {finished && !isError &&
            [0, 1, 2, 3, 4, 5].map((i) => (
              <span
                key={i}
                className="mcd-particle absolute h-1.5 w-1.5 rounded-full"
                style={{
                  left: `${52 + i * 7}%`,
                  bottom: `${30 + (i % 3) * 14}%`,
                  background: i % 2 ? '#40e0ff' : '#f6d365',
                  boxShadow: `0 0 12px ${i % 2 ? '#40e0ff' : '#f6d365'}`,
                  animationDelay: `${i * 0.14}s`,
                }}
              />
            ))}
        </div>

        {/* Tangan robot Mira menyentuh + menggeser panel */}
        <svg
          viewBox="0 0 180 110"
          aria-hidden="true"
          className="mcd-hand pointer-events-none absolute bottom-[38%] left-[30%] z-[15] w-[46%] max-w-[210px]"
          style={{ filter: 'drop-shadow(0 0 10px rgba(64,224,255,.45))' }}
        >
          <path d="M4 96 L74 58" stroke="#8d99a8" strokeWidth="17" strokeLinecap="round" fill="none" />
          <path d="M4 96 L74 58" stroke="#2b303a" strokeWidth="7" strokeLinecap="round" fill="none" />
          <circle cx="80" cy="54" r="13" fill="#c7d3de" />
          <circle cx="80" cy="54" r="6" fill="#40e0ff" opacity="0.85" />
          {[
            'M88 44 L128 26',
            'M92 54 L140 48',
            'M90 64 L132 72',
            'M84 72 L112 90',
          ].map((d, i) => (
            <g key={i}>
              <path d={d} stroke="#c7d3de" strokeWidth="8" strokeLinecap="round" fill="none" />
              <path d={d} stroke="#5d6b78" strokeWidth="3" strokeLinecap="round" fill="none" strokeDasharray="7 6" />
            </g>
          ))}
        </svg>
        <span
          aria-hidden="true"
          className="mcd-touch pointer-events-none absolute bottom-[41%] left-[63%] z-[16] h-5 w-5 rounded-full bg-amber-100"
          style={{ boxShadow: '0 0 26px 10px rgba(246,211,101,.75)' }}
        />

        {/* Fase + hasil */}
        <div className="absolute inset-x-4 bottom-[4%] z-20 text-center">
          <div
            className={`text-[11px] font-extrabold tracking-[0.32em] ${
              isError && finished ? 'text-rose-300' : 'text-cyan-300'
            }`}
            aria-live="polite"
          >
            {phaseLabel}
          </div>
          <div className="mt-1 text-[26px] font-black leading-tight text-white">{title}</div>
          <p className="mx-auto mt-1 max-w-[340px] text-[12.5px] leading-relaxed text-slate-300">
            {detail}
          </p>
          <div className="mx-auto mt-3 h-1 w-44 overflow-hidden rounded-full bg-white/15">
            <div
              className={`h-full rounded-full transition-all duration-700 ${
                isError && finished
                  ? 'bg-rose-400'
                  : 'bg-gradient-to-r from-cyan-300 to-amber-300'
              }`}
              style={{
                width:
                  phase === 'scan'
                    ? '28%'
                    : phase === 'astra'
                      ? '62%'
                      : phase === 'gate'
                        ? '86%'
                        : '100%',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );
};

const MCD_CSS = `
@keyframes mcd-float { 0%,100% { transform: translateY(0); } 50% { transform: translateY(-7px); } }
@keyframes mcd-panel-in { from { opacity: 0; transform: translateY(14px); } to { opacity: 1; transform: translateY(0); } }
@keyframes mcd-chart-in { from { opacity: 0; transform: perspective(650px) rotateX(12deg) translateY(20px); } to { opacity: 1; transform: perspective(650px) rotateX(6deg) translateY(0); } }
@keyframes mcd-rise { from { transform: scaleY(0); } to { transform: scaleY(1); } }
@keyframes mcd-hand-move {
  0% { transform: translate(-16px, 22px) rotate(5deg); }
  38% { transform: translate(0, 0) rotate(0deg); }
  66% { transform: translate(20px, -16px) rotate(-4deg); }
  100% { transform: translate(10px, -6px) rotate(-2deg); }
}
@keyframes mcd-touch-glow { from { transform: scale(.65); opacity: .5; } to { transform: scale(1.2); opacity: 1; } }
@keyframes mcd-particle-fly {
  0% { opacity: 0; transform: translate(0,0); }
  25% { opacity: 1; }
  100% { opacity: 0; transform: translate(46px,-64px); }
}
@keyframes mcd-pulse { 0%,100% { opacity: 1; } 50% { opacity: .3; } }
.mcd-mira { animation: mcd-float 3.4s ease-in-out infinite; }
.mcd-panel { opacity: 0; animation: mcd-panel-in .55s ease both; }
.mcd-chart { animation: mcd-chart-in .7s ease .35s both; transform-origin: bottom center; }
.mcd-candle { transform-origin: bottom; animation: mcd-rise .55s ease both; }
.mcd-hand { animation: mcd-hand-move 4.2s ease both; }
.mcd-touch { animation: mcd-touch-glow .9s ease-in-out infinite alternate; }
.mcd-particle { opacity: 0; animation: mcd-particle-fly 1.6s ease both; }
.mcd-pulse { animation: mcd-pulse 1.2s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .mcd-mira, .mcd-panel, .mcd-chart, .mcd-candle, .mcd-hand,
  .mcd-touch, .mcd-particle, .mcd-pulse {
    animation: none !important;
    opacity: 1 !important;
    transform: none !important;
  }
  .mcd-particle { opacity: 0 !important; }
}
`;
