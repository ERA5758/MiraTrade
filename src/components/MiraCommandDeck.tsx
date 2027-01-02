import React from 'react';
import { getDisplayLocale } from '../i18n/language';
import { MIRA_COMMAND_DECK_IMG } from './miraCommandDeckAsset';
import {
  COMMAND_DECK_TIMEOUT_MS,
  buildCommandDeckScanPairs,
  commandDeckActiveScanIndex,
  commandDeckErrorOutcome,
  commandDeckModeDetail,
  commandDeckPairLabel,
  commandDeckScanDurationMs,
  commandDeckScanPhaseLabel,
  commandDeckTfIndex,
  commandDeckMiniDurationMs,
  commandDeckMiniPairIndex,
  type CommandDeckMiniTimeframe,
  commandDeckScanWaiting,
  COMMAND_DECK_TF_LABELS,
  commandDeckTimeoutOutcome,
  type CommandDeckMode,
  type CommandDeckOutcome,
  type CommandDeckPhase,
  type CommandDeckScanPair,
} from './commandDeck';

// Mira Command Deck — overlay full-screen saat Autopilot dimulai
// (persetujuan pengguna 1 Jan 2027 "Pakai yg ini aja", referensi video
// pengguna: layar terkunci, aplikasi blur, Mira setengah badan di
// depan panel hologram seperti Iron Man; tangan robot dihilangkan
// atas permintaan pengguna 1 Jan 2027, panel bercahaya sendiri).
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
  scanPairs: CommandDeckScanPair[];
  activeScanIndex: number;
}

export interface CommandDeckRunResult {
  outcome: CommandDeckOutcome;
  /** Hasil scan server asli (rezim/alasan dilewati) untuk panel. */
  scanPairs?: CommandDeckScanPair[];
}

export interface CommandDeckRunOptions {
  symbol: string;
  mode: CommandDeckMode;
  /** Panel pair yang dipindai: centang preset asli (Otomatis) / satu pair (Manual). */
  scanPairs?: CommandDeckScanPair[];
  /** Proses asli (settings/decide). Kembalikan hasil akhir overlay.
   *  Mode progresif (Scan Pasar manual): run menerima report untuk
   *  memperbarui panel pair dari progres request asli per pair;
   *  fase tetap scan sampai run selesai, bukan timer palsu. */
  run: (
    report?: (pairs: CommandDeckScanPair[], activeSymbol: string | null) => void
  ) => Promise<CommandDeckOutcome | CommandDeckRunResult>;
  progressive?: boolean;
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
    async ({ symbol, mode, scanPairs, run, progressive }: CommandDeckRunOptions): Promise<void> => {
      const runId = ++runIdRef.current;
      clearTimers();
      const alive = () => runIdRef.current === runId;
      const pairs =
        scanPairs && scanPairs.length
          ? scanPairs
          : buildCommandDeckScanPairs({ symbol, language });
      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      setDeck({
        phase: 'scan',
        symbol,
        mode,
        outcome: null,
        scanPairs: pairs,
        activeScanIndex: reducedMotion ? -1 : 0,
      });
      // Panel tiap pair tercentang menyala bergantian (AUTO SCAN ·
      // <pair>), lalu fase bergeser ke ASTRA BERPIKIR · n PAIR
      // DINILAI dan bertahan sampai request benar-benar selesai.
      // Reduced-motion: tenang, semua panel langsung tercentang.
      const miniScan = mode === 'scan' && progressive;
      if (miniScan && !reducedMotion) {
        const startedAt = Date.now();
        const tick = () => {
          if (!alive()) return;
          const idx = commandDeckMiniPairIndex(Date.now() - startedAt, pairs.length);
          setDeck((d) =>
            d && d.phase === 'scan' && d.activeScanIndex !== idx
              ? { ...d, activeScanIndex: idx }
              : d
          );
          if (idx >= 0) later(tick, 150);
        };
        later(tick, 150);
      }
      if (!progressive && !reducedMotion && pairs.length > 1) {
        const startedAt = Date.now();
        const tick = () => {
          if (!alive()) return;
          const idx = commandDeckActiveScanIndex(Date.now() - startedAt, pairs.length);
          setDeck((d) =>
            d && d.phase === 'scan' && d.activeScanIndex !== idx
              ? { ...d, activeScanIndex: idx }
              : d
          );
          if (idx >= 0) later(tick, 120);
        };
        later(tick, 120);
      }
      if (!progressive) {
        later(() => {
          if (alive())
            setDeck((d) =>
              d && d.phase === 'scan' ? { ...d, phase: 'astra', activeScanIndex: -1 } : d
            );
        }, reducedMotion ? 1100 : commandDeckScanDurationMs(pairs.length));
      }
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
      }, mode === 'scan' ? commandDeckMiniDurationMs(pairs.length) + 20000 : COMMAND_DECK_TIMEOUT_MS);

      try {
        const report = (nextPairs: CommandDeckScanPair[], activeSymbol: string | null) => {
          if (!alive()) return;
          setDeck((d) =>
            d
              ? {
                  ...d,
                  scanPairs: nextPairs,
                  activeScanIndex:
                    mode === 'scan'
                      ? d.activeScanIndex
                      : activeSymbol
                        ? nextPairs.findIndex((x) => x.symbol === activeSymbol)
                        : -1,
                }
              : d
          );
        };
        const presentation =
          mode === 'scan' && progressive && !reducedMotion
            ? new Promise<void>((resolve) =>
                later(resolve, commandDeckMiniDurationMs(pairs.length))
              )
            : Promise.resolve();
        const [result] = await Promise.all([run(report), presentation]);
        if (!alive()) return; // dilewati pengguna; hasil tetap di chat/panel
        const outcome: CommandDeckOutcome =
          'outcome' in result ? result.outcome : result;
        const freshPairs =
          'outcome' in result && result.scanPairs?.length ? result.scanPairs : null;
        setDeck((d) =>
          d
            ? {
                ...d,
                phase: 'gate',
                outcome,
                activeScanIndex: -1,
                scanPairs: freshPairs || d.scanPairs,
              }
            : d
        );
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
      scanPairs={deck.scanPairs}
      activeScanIndex={deck.activeScanIndex}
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


const fmtPrice = (v: number, dec: number) =>
  v.toLocaleString(getDisplayLocale(), { minimumFractionDigits: dec, maximumFractionDigits: dec });

/** Mini chart Analisis Live: garis harga broker asli digambar
 *  progresif, S/R berlabel, trendline, Fibonacci zona disorot.
 *  stage 0=H1 1=M15 2=M5; progress 0..1 di dalam timeframe itu. */
const MiniChart: React.FC<{
  mini?: CommandDeckMiniTimeframe;
  stage: number;
  progress: number;
  done: boolean;
  id: boolean;
}> = ({ mini, stage, progress, done, id }) => {
  if (!mini || mini.closes.length < 2) {
    return (
      <div className="flex h-[52px] items-center justify-center text-[9px] font-semibold text-slate-400">
        {id ? 'menunggu data broker…' : 'waiting for broker data…'}
      </div>
    );
  }
  const W = 100, H = 44;
  const levels = [
    mini.support, mini.resistance,
    ...(mini.fibonacci?.levels.map((l) => l.price) || []),
  ].filter((v): v is number => typeof v === 'number');
  const all = [...mini.closes, ...levels];
  const min = Math.min(...all), max = Math.max(...all);
  const span = max - min || Math.abs(max) * 0.001 || 1;
  const y = (v: number) => 3 + (1 - (v - min) / span) * (H - 6);
  const x = (i: number) => 2 + (i / (mini.closes.length - 1)) * (W - 24);
  const pts = mini.closes.map((c, i) => `${x(i)},${y(c)}`).join(' ');
  const shown = done ? 1 : Math.max(0.02, Math.min(1, progress));
  const penIdx = Math.min(mini.closes.length - 1, Math.floor(shown * mini.closes.length));
  const showSr = done || stage >= 0;
  const showTrend = done || stage >= 1;
  const showFib = done || stage >= 2;
  const dec = mini.decimals;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[52px] w-full" aria-hidden="true">
      {showFib && mini.fibonacci && (
        <rect x="2" y={y(mini.fibonacci.zone.top)} width={W - 24}
          height={Math.max(1, y(mini.fibonacci.zone.bottom) - y(mini.fibonacci.zone.top))}
          fill="#f6d365" opacity="0.20" />
      )}
      {showSr && mini.resistance != null && (
        <g><line x1="2" x2={W - 22} y1={y(mini.resistance)} y2={y(mini.resistance)} stroke="#fb7185" strokeDasharray="3 2" strokeWidth="0.7" />
        <text x={W - 21} y={y(mini.resistance) + 2} fill="#fda4af" fontSize="5">R {fmtPrice(mini.resistance, dec)}</text></g>
      )}
      {showSr && mini.support != null && (
        <g><line x1="2" x2={W - 22} y1={y(mini.support)} y2={y(mini.support)} stroke="#22d3ee" strokeDasharray="3 2" strokeWidth="0.7" />
        <text x={W - 21} y={y(mini.support) + 2} fill="#67e8f9" fontSize="5">S {fmtPrice(mini.support, dec)}</text></g>
      )}
      {showFib && mini.fibonacci?.levels.map((l) => (
        <g key={l.ratio}>
          <line x1="2" x2={W - 22} y1={y(l.price)} y2={y(l.price)} stroke="#f6d365" strokeWidth="0.6" opacity="0.85" />
          <text x={W - 21} y={y(l.price) + 2} fill="#fde68a" fontSize="5">{String(l.ratio).replace('.', ',')}</text>
        </g>
      ))}
      {showTrend && mini.trendline && (
        <line
          x1={2 + (mini.trendline.x1 / Math.max(1, mini.candleCount - 1)) * (W - 24)}
          x2={2 + (mini.trendline.x2 / Math.max(1, mini.candleCount - 1)) * (W - 24)}
          y1={y(mini.trendline.y1)} y2={y(mini.trendline.y2)}
          stroke="#c084fc" strokeDasharray="3 2" strokeWidth="0.9" />
      )}
      <polyline points={pts} fill="none" stroke="#35d07f" strokeWidth="1.6" strokeLinecap="round"
        pathLength={100} strokeDasharray={100} strokeDashoffset={100 * (1 - shown)} />
      {!done && <circle cx={x(penIdx)} cy={y(mini.closes[penIdx])} r="2.2" fill="#fff7cc" />}
    </svg>
  );
};

const CATEGORY_CHIPS = ['Breakout', 'Sideways', 'Reversal', 'Penerusan Tren'];

export const MiraCommandDeckOverlay: React.FC<{
  phase: CommandDeckPhase;
  symbol: string;
  mode: CommandDeckMode;
  outcome: CommandDeckOutcome | null;
  scanPairs?: CommandDeckScanPair[];
  activeScanIndex?: number;
  language: 'id' | 'en';
  onSkip: () => void;
}> = ({ phase, symbol, mode, outcome, scanPairs, activeScanIndex = -1, language, onSkip }) => {
  const id = language === 'id';
  const [elapsedMs, setElapsedMs] = React.useState(0);
  React.useEffect(() => {
    const started = Date.now();
    const timer = window.setInterval(() => setElapsedMs(Date.now() - started), 120);
    return () => window.clearInterval(timer);
  }, []);
  const finished = phase === 'done' || phase === 'error' || phase === 'timeout';
  const waiting = commandDeckScanWaiting(elapsedMs, finished);
  const isError = phase === 'error' || outcome?.tone === 'error';
  const pairs =
    scanPairs && scanPairs.length
      ? scanPairs
      : buildCommandDeckScanPairs({ symbol, language });
  const multi = pairs.length > 1;
  const [basePhaseLabel, phaseTitle] = PHASE_TEXT[phase][language];
  const phaseLabel =
    commandDeckScanPhaseLabel(phase, pairs, activeScanIndex, language) || basePhaseLabel;
  const title =
    finished && outcome
      ? outcome.title
      : multi && phase === 'scan'
        ? id
          ? `Mira memindai ${pairs.length} pair untukmu…`
          : `Mira is scanning ${pairs.length} pairs…`
        : phaseTitle;
  const detail =
    finished && outcome
      ? outcome.detail
      : phase === 'gate'
        ? id
          ? 'Lot, jam aktif, posisi, dan batas harian tidak bisa dilanggar Mira.'
          : 'Lot, hours, positions and daily limits cannot be overridden by Mira.'
        : waiting
          ? id
            ? 'Menunggu hasil server… scan tetap berjalan, kamu bisa lewati.'
            : 'Waiting for the server… scanning continues, you can skip.'
          : commandDeckModeDetail(mode, language);

  if (mode === 'scan') {
    const activeIdx = finished ? -1 : activeScanIndex;
    const withinMs = elapsedMs % 10000;
    const stage = Math.min(2, Math.floor(withinMs / (10000 / 3)));
    const stageProgress = (withinMs % (10000 / 3)) / (10000 / 3);
    const stageNote = [
      id ? 'H1 · swing + support/resistance' : 'H1 · swing + support/resistance',
      id ? 'M15 · trendline + struktur' : 'M15 · trendline + structure',
      id ? 'M5 · Fibonacci + pola + verdict' : 'M5 · Fibonacci + pattern + verdict',
    ][stage];
    const current = activeIdx >= 0 ? pairs[activeIdx] : null;
    return (
      <div role="dialog" aria-modal="true"
        aria-label={id ? 'Mira Command Deck — Scan Pasar' : 'Mira Command Deck — Market Scan'}
        className="fixed inset-0 z-[90] overflow-hidden text-slate-100"
        style={{ background: 'radial-gradient(circle at 78% 10%, rgba(246,211,101,.20), transparent 46%), rgba(4,7,13,.78)', backdropFilter: 'blur(9px) brightness(.62)', WebkitBackdropFilter: 'blur(9px) brightness(.62)' }}>
        <style>{MCD_CSS}</style>
        <div className="mx-auto flex h-full w-full max-w-md flex-col px-3 pb-3 pt-3">
          <div className="flex items-center justify-between">
            <span className="flex items-center gap-1.5 rounded-full border border-cyan-300/50 bg-black/55 px-2.5 py-1 text-[10px] font-extrabold tracking-[0.16em] text-cyan-200">
              <span className="mcd-pulse inline-block h-1.5 w-1.5 rounded-full bg-cyan-300" />
              {id ? 'LAYAR TERKUNCI · MIRA BEKERJA' : 'SCREEN LOCKED · MIRA WORKING'}
            </span>
            <button type="button" onClick={onSkip} className="cursor-pointer rounded-full border border-amber-400/50 bg-black/55 px-3.5 py-1.5 text-xs font-bold text-amber-200">
              {id ? 'Lewati' : 'Skip'}
            </button>
          </div>
          <div className="mt-2 flex items-center gap-3">
            <img src={MIRA_COMMAND_DECK_IMG} alt="Mira AI" draggable={false}
              className="mcd-mira pointer-events-none h-[74px] w-[62px] select-none object-cover object-top"
              style={{ filter: 'drop-shadow(0 0 18px rgba(246,211,101,.35))' }} />
            <div className="min-w-0">
              <div className="text-[10px] font-extrabold tracking-[0.28em] text-cyan-300" aria-live="polite">
                {finished && outcome ? outcome.title : current ? `ANALISIS MINI · ${current.label}` : id ? 'MENUNGGU HASIL SERVER…' : 'WAITING FOR SERVER…'}
              </div>
              <div className="truncate text-[15px] font-black text-white">
                {finished && outcome ? outcome.detail : current ? `${id ? 'Mira menggambar' : 'Mira is drawing'} ${stageNote}…` : detail}
              </div>
              <div className="text-[11px] font-semibold text-slate-300">
                {id ? `pair ${Math.min(pairs.length, Math.max(1, activeIdx + 1))}/${pairs.length} · 10 detik per pair · gratis, tanpa kuota Astra` : `pair ${Math.min(pairs.length, Math.max(1, activeIdx + 1))}/${pairs.length} · 10s per pair · free, no Astra quota`}
              </div>
            </div>
          </div>
          <div className={`mt-2 grid flex-1 content-start gap-1.5 ${pairs.length > 6 ? 'grid-cols-3' : 'grid-cols-2'}`}>
            {pairs.map((pair, i) => {
              const active = i === activeIdx && !finished;
              const done = finished || (activeIdx >= 0 && i < activeIdx) || activeIdx === -1 && Boolean(pair.mini?.length || pair.skippedReason);
              const miniTf = pair.mini?.[active ? stage : 2] || pair.mini?.[pair.mini.length - 1];
              const best = finished && pair.best && !pair.skippedReason;
              return (
                <div key={pair.symbol}
                  className={`rounded-xl border px-2 py-1 backdrop-blur-sm ${best ? 'border-amber-300 bg-amber-400/25 shadow-[0_0_24px_rgba(246,211,101,.55)]' : active ? 'border-amber-300 bg-amber-400/15 shadow-[0_0_20px_rgba(246,211,101,.45)]' : done ? 'border-cyan-300/50 bg-black/45' : 'border-slate-500/40 bg-black/35 opacity-50'}`}>
                  <div className="flex items-center justify-between text-[11px] font-extrabold text-white">
                    <span className="truncate">{pair.label}{best ? ' ★' : ''}</span>
                    <span className={pair.skippedReason ? 'text-amber-300' : 'text-emerald-300'}>{done && !active ? (pair.skippedReason ? '–' : '✓') : active ? COMMAND_DECK_TF_LABELS[stage] : ''}</span>
                  </div>
                  {pair.skippedReason && done ? (
                    <div className="flex h-[52px] items-center text-[9px] font-semibold leading-tight text-amber-200">{pair.skippedReason}</div>
                  ) : (
                    <MiniChart mini={miniTf} stage={active ? stage : 2} progress={active ? stageProgress : 1} done={done && !active} id={id} />
                  )}
                  <div className="truncate text-[9px] font-semibold text-slate-300">
                    {done && !active
                      ? pair.skippedReason || `${pair.regimeLabel || ''}${miniTf?.patternName ? ` · ${miniTf.patternName}` : ''}`
                      : active ? stageNote : id ? 'menunggu giliran…' : 'waiting…'}
                  </div>
                </div>
              );
            })}
          </div>
          <div className="mt-2 h-1 overflow-hidden rounded-full bg-white/15">
            <div className="h-full rounded-full bg-gradient-to-r from-cyan-300 to-amber-300 transition-all duration-300"
              style={{ width: `${finished ? 100 : Math.min(100, (elapsedMs / (pairs.length * 10000)) * 100)}%` }} />
          </div>
          <p className="mt-1.5 text-center text-[11px] font-semibold text-slate-300">{commandDeckModeDetail(mode, language)}</p>
        </div>
      </div>
    );
  }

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
          className={`mcd-mira pointer-events-none absolute bottom-[24%] left-0 z-10 select-none ${pairs.length > 6 ? 'w-[38%] max-w-[170px]' : multi ? 'w-[46%] max-w-[210px]' : 'w-[58%] max-w-[270px]'}`}
          style={{ filter: 'drop-shadow(0 0 26px rgba(246,211,101,.35))' }}
        />

        {/* Panel hologram pair: Otomatis = grid semua pair tercentang
            bergantian menyala emas lalu centang hijau; Manual = satu
            pair seperti lama. Label crypto memakai simbol USDT. */}
        {multi ? (
          <div
            className={`absolute inset-x-3 top-[7%] z-10 grid ${pairs.length > 6 ? 'grid-cols-3 gap-1' : 'grid-cols-2 gap-1.5'}`}
            aria-label={id ? `Memindai ${pairs.length} pair` : `Scanning ${pairs.length} pairs`}
          >
            {pairs.map((pair, i) => {
              const active = phase === 'scan' && i === activeScanIndex;
              const scanned = phase !== 'scan' || activeScanIndex === -1 || i < activeScanIndex;
              const selected =
                finished && !isError && outcome?.symbol === pair.symbol;
              return (
                <div
                  key={pair.symbol}
                  className={`mcd-pair rounded-xl border backdrop-blur-sm transition-all duration-300 ${pairs.length > 6 ? 'px-2 py-1' : 'px-2.5 py-1.5'} ${
                    selected
                      ? 'border-amber-300 bg-amber-400/25 shadow-[0_0_26px_rgba(246,211,101,.55)]'
                      : active
                        ? 'border-amber-300 bg-amber-400/15 shadow-[0_0_22px_rgba(246,211,101,.45)]'
                        : scanned
                          ? 'border-cyan-300/50 bg-black/45'
                          : 'border-slate-500/40 bg-black/35 opacity-45'
                  }`}
                  style={{ animationDelay: `${0.15 + i * 0.08}s` }}
                >
                  <div className="flex items-center justify-between gap-1 text-[12px] font-extrabold tracking-wide text-white">
                    <span className="truncate">{pair.label}</span>
                    <span className={pair.skippedReason ? 'text-amber-300' : 'text-emerald-300'}>
                      {scanned && !active ? (pair.skippedReason ? '–' : '✓') : ''}
                    </span>
                  </div>
                  <div className="truncate text-[10px] font-semibold text-slate-300">
                    {pair.skippedReason ||
                      pair.regimeLabel ||
                      (active || !scanned ? 'Scanning…' : id ? 'terpindai' : 'scanned')}
                    {pair.best && !pair.skippedReason ? ' ★' : ''}
                  </div>
                  <div className="mt-1 flex gap-1" aria-label="H1 M15 M5">
                    {COMMAND_DECK_TF_LABELS.map((tf, tfIdx) => {
                      const tfState = finished || scanned && !active
                        ? 3
                        : commandDeckTfIndex(elapsedMs, i, pairs.length);
                      const on = tfIdx === tfState;
                      const doneTf = tfIdx < tfState;
                      return (
                        <span
                          key={tf}
                          className={`rounded px-1 py-px text-[8px] font-extrabold tracking-wider ${
                            on
                              ? 'bg-amber-400 text-black shadow-[0_0_10px_rgba(246,211,101,.8)]'
                              : doneTf
                                ? 'bg-emerald-400/25 text-emerald-200'
                                : 'bg-white/10 text-slate-400'
                          }`}
                        >
                          {tf}
                        </span>
                      );
                    })}
                  </div>
                </div>
              );
            })}
          </div>
        ) : (
          <>
            <div className="mcd-panel absolute right-3 top-[11%] z-10 w-[44%] rounded-xl border border-amber-300/60 bg-black/45 px-3 py-2 shadow-[0_0_22px_rgba(246,211,101,.18)]" style={{ animationDelay: '.25s' }}>
              <div className="flex items-center justify-between text-sm font-extrabold tracking-wide text-white">
                {commandDeckPairLabel(outcome?.symbol || symbol)}
                <span className="text-emerald-300">✓</span>
              </div>
              <svg viewBox="0 0 100 22" className="mt-1 h-5 w-full" aria-hidden="true">
                <polyline points="0,16 12,10 24,14 36,7 48,12 60,5 72,10 84,4 100,8" fill="none" stroke="#f6d365" strokeWidth="1.6" />
              </svg>
            </div>
            <div className="mcd-panel absolute right-3 top-[24%] z-10 w-[44%] rounded-xl border border-amber-300/60 bg-black/45 px-3 py-2 shadow-[0_0_22px_rgba(246,211,101,.18)]" style={{ animationDelay: '.55s' }}>
              <div className="flex items-center justify-between text-sm font-extrabold tracking-wide text-white">
                {finished ? (isError ? (id ? 'Berhenti' : 'Stopped') : id ? 'Selesai' : 'Done') : pairs[0]?.regimeLabel || 'Scanning…'}
                <span className={isError ? 'text-rose-300' : 'text-emerald-300'}>{isError ? '✕' : '✓'}</span>
              </div>
              <svg viewBox="0 0 100 22" className="mt-1 h-5 w-full" aria-hidden="true">
                <polyline points="0,14 14,8 28,13 42,6 56,11 70,5 84,9 100,6" fill="none" stroke="#40e0ff" strokeWidth="1.6" />
              </svg>
            </div>
          </>
        )}

        {/* Chip kategori EA generik sebelum keputusan; EA terpilih
            hanya tampil sesudah keputusan asli datang. */}
        <div className={`absolute right-3 z-10 flex w-[44%] flex-col items-stretch gap-1.5 ${pairs.length > 6 && !(finished && outcome?.eaName) ? 'hidden' : ''} ${multi ? (pairs.length > 6 ? 'top-[40%]' : 'top-[34%]') : 'top-[37%]'}`}>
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
                    ? mode === 'real'
                      ? id
                        ? 'jalan di AKUN REAL'
                        : 'running on REAL account'
                      : id
                        ? 'jalan di akun demo'
                        : 'running on demo'
                    : commandDeckPairLabel(outcome.symbol || symbol)}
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

        {/* Panel chart hologram besar */}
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

        {/* Titik cahaya hologram bergerak sendiri di atas panel
            (tangan robot dihilangkan atas permintaan pengguna). */}
        <span
          aria-hidden="true"
          className="mcd-touch pointer-events-none absolute bottom-[41%] left-[63%] z-[16] h-5 w-5 rounded-full bg-amber-100"
          style={{ boxShadow: '0 0 26px 10px rgba(246,211,101,.75)' }}
        />

        {/* Fase + hasil */}
        <div key={phase} className="mcd-phase absolute inset-x-4 bottom-[4%] z-20 text-center">
          <div
            className={`text-[11px] font-extrabold tracking-[0.32em] ${
              isError && finished ? 'text-rose-300' : 'text-cyan-300'
            }`}
            aria-live="polite"
          >
            {phaseLabel}
          </div>
          <div className="mt-1 text-[26px] font-black leading-tight text-white">{title}</div>
          <p className={`mx-auto mt-1 max-w-[340px] text-[12.5px] leading-relaxed ${mode === 'real' && !finished ? 'font-bold text-rose-300' : 'text-slate-300'}`}>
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
                    ? multi
                      ? `${Math.round(((Math.max(activeScanIndex, 0) + 1) / pairs.length) * 45)}%`
                      : '28%'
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
@keyframes mcd-touch-glow {
  0% { transform: translate(-90px, 26px) scale(.65); opacity: .5; }
  45% { transform: translate(0, 0) scale(1.2); opacity: 1; }
  75% { transform: translate(34px, -30px) scale(.9); opacity: .85; }
  100% { transform: translate(14px, -10px) scale(1.1); opacity: 1; }
}
@keyframes mcd-phase-in { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }
@keyframes mcd-particle-fly {
  0% { opacity: 0; transform: translate(0,0); }
  25% { opacity: 1; }
  100% { opacity: 0; transform: translate(46px,-64px); }
}
@keyframes mcd-pulse { 0%,100% { opacity: 1; } 50% { opacity: .3; } }
.mcd-mira { animation: mcd-float 3.4s ease-in-out infinite; }
.mcd-panel { opacity: 0; animation: mcd-panel-in .55s ease both; }
.mcd-pair { opacity: 0; animation: mcd-panel-in .45s ease both; }
.mcd-chart { animation: mcd-chart-in .7s ease .35s both; transform-origin: bottom center; }
.mcd-candle { transform-origin: bottom; animation: mcd-rise .55s ease both; }
.mcd-touch { animation: mcd-touch-glow 4.2s ease both; }
.mcd-phase { animation: mcd-phase-in .35s ease both; }
.mcd-particle { opacity: 0; animation: mcd-particle-fly 1.6s ease both; }
.mcd-pulse { animation: mcd-pulse 1.2s ease-in-out infinite; }
@media (prefers-reduced-motion: reduce) {
  .mcd-mira, .mcd-panel, .mcd-pair, .mcd-chart, .mcd-candle,
  .mcd-touch, .mcd-particle, .mcd-pulse, .mcd-phase {
    animation: none !important;
    opacity: 1 !important;
    transform: none !important;
  }
  .mcd-particle { opacity: 0 !important; }
}
`;
