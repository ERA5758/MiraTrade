// Mira DayTrade: kartu rencana XAUUSD, lot dari max loss, risk gate
// PASS/BLOCK, jurnal, Time Machine Advanced & Pro, Analisis Live, dan
// eksekusi semi-otomatis demo/real Advanced & Pro (satu rencana satu
// approval; real berlabel merah + centang risiko). Bukan saran investasi.

import React from 'react';
import { getDisplayLocale } from '../i18n/language';
import { ChevronDown, Hourglass, Lock, Play, RefreshCw, Save, ShieldCheck, ShieldX, SkipForward, Trash2, X, Zap } from 'lucide-react';
import type { LiveAnalysis, TimeframeAnalysis } from '../engine/daytradeAnalysis';
import type { DayTradeCandle } from '../engine/daytrade';
import {
  DAYTRADE_SETUPS,
  DAYTRADE_SYMBOLS,
  dayTradePriceMovedTooFar,
  isPlausibleDayTradePrice,
  dayTradeSymbolSpec,
  isDayTradeSymbol,
  buildDayTradeChartScale,
  buildFanChartGeometry,
  buildThreadPaths,
  canDeleteDayTradeEntry,
  canExecuteDayTradeEntry,
  dayTradeLimitEntriesToday,
  defaultDayTradeExecuteKind,
  resolveDayTradeAccountContext,
  evaluateDayTradeRisk,
  isDayTradeSessionOpen,
  jakartaDayKey,
  openRiskFromPositions,
  shouldAutoRunTimeMachine,
  type DayTradeJournalEntry,
  type DayTradePlanInput,
  type DayTradeSession,
  type DayTradeSetup,
  type DayTradeSetupSummary,
  type DayTradeSide,
  type DayTradeSymbol,
  type RiskCheck,
  type TimeMachineResult,
} from '../engine/daytrade';
import type { Language, OpenPosition } from '../types/trading';
import { HelpTip } from './HelpTip';
import {
  accountCurrencySymbol,
  formatMoney,
  formatUsdInAccountMoney,
} from '../utils/money';
import { HELP_TOPICS } from './helpContent';

interface JournalResponse {
  ok: boolean;
  entries: DayTradeJournalEntry[];
  summary: DayTradeSetupSummary[];
  candleCoverage?: { candles: number; fromMs: number; toMs: number; source: string };
  entry?: DayTradeJournalEntry;
  verdict?: 'PASS' | 'BLOCK';
  checks?: RiskCheck[];
  blockReason?: string | null;
  error?: string;
}

interface AnalyzeResponse {
  ok: boolean;
  analysis?: LiveAnalysis;
  candles?: DayTradeCandle[];
  sourceLabel?: string;
  disclaimer?: string;
  error?: string;
}

type LiveMode = 'live' | 'cepat' | 'langsung';
const LIVE_MODE_KEY = 'miratrade-daytrade-live-mode';
const TM_AUTO_KEY = 'miratrade-daytrade-tm-auto';
const MANUAL_OPEN_KEY = 'miratrade-daytrade-manual-open';
const SYMBOL_KEY = 'miratrade-daytrade-symbol';
// Tiga chart digambar berurutan H1 -> M15 -> M5, seperti trader profesional
// menarik garis di depan mata: Live ±27 detik, Cepat ±10 detik.
const LIVE_STAGE_MS: Record<LiveMode, [number, number, number]> = {
  live: [9000, 9000, 9000],
  cepat: [3000, 3000, 4000],
  langsung: [0, 0, 0],
};
// Penyajian hasil Time Machine maksimal ±10 detik (permintaan pengguna
// 30 Des 2026): fan chart digambar, angka muncul bertahap, lalu verdict.
// Replay tetap 10.000 kali; yang dipangkas hanya animasi penyajiannya.
const TM_REVEAL_MS = 6000;

interface TimeMachineResponse {
  ok: boolean;
  result?: TimeMachineResult;
  sourceLabel?: string;
  disclaimer?: string;
  candleCoverage?: { candles: number; fromMs: number; toMs: number; source: string };
  error?: string;
}

const fmt = (v: number, decimals = 2) =>
  v.toLocaleString(getDisplayLocale(), { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
const fmtDate = (ms: number) =>
  ms
    ? new Date(ms).toLocaleDateString(getDisplayLocale(), {
        day: 'numeric',
        month: 'short',
        year: 'numeric',
        timeZone: 'Asia/Jakarta',
      })
    : '-';

/** Jam dinding Asia/Jakarta (HH:MM) hari ini -> epoch ms; lewat = besok. */
function jakartaTimeToMs(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(now);
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  // Jakarta = UTC+7 tetap (tanpa DST).
  let ms = Date.UTC(get('year'), get('month') - 1, get('day'), h - 7, m);
  if (ms <= now.getTime()) ms += 86400_000;
  return ms;
}


const clamp01 = (v: number) => Math.min(1, Math.max(0, v));

/** Label status jurnal yang jelas: belum ada eksekusi order (Sprint 4). */
const journalStatusLabel = (
  e: Pick<DayTradeJournalEntry, 'verdict' | 'status' | 'execution'>,
  id: boolean
): string => {
  const kind = e.execution?.accountKind === 'real' ? 'real' : 'demo';
  if (e.execution?.state === 'tereksekusi')
    return id ? `Dieksekusi · akun ${kind}` : `Executed · ${kind} account`;
  if (e.execution?.state === 'mengirim')
    return id ? `Eksekusi ${kind} berjalan...` : `${kind} execution in progress...`;
  if (e.execution?.state === 'perlu_cek_manual')
    return id ? 'Perlu cek manual · hasil order belum diketahui' : 'Check manually · order result unknown';
  if (e.execution?.state === 'gagal')
    return id ? `Eksekusi ${kind} gagal · belum dieksekusi` : `${kind} execution failed · not executed`;
  if (e.status === 'selesai') return id ? 'Selesai · hasil tercatat' : 'Finished · result recorded';
  if (e.status === 'lewati')
    return id ? 'Tidak diambil · tidak dieksekusi' : 'Skipped · not executed';
  if (e.verdict === 'BLOCK') return id ? 'BLOCK · tidak dieksekusi' : 'BLOCK · not executed';
  return id ? 'Rencana tersimpan · belum dieksekusi' : 'Plan saved · not executed yet';
};
const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
/** Fraksi tergambar elemen pada jendela progres [start,end], dengan easing. */
const drawFrac = (progress: number, start: number, end: number) =>
  easeInOut(clamp01((progress - start) / Math.max(0.001, end - start)));

/**
 * Satu chart timeframe yang digambar bertahap seperti trader menarik garis:
 * candle -> lingkaran swing -> trendline -> support/resistance -> Fibonacci
 * -> pola -> (M5) Entry/SL/TP, dengan ujung pena bercahaya mengikuti garis.
 * Label harga di lajur kanan dengan anti-tabrakan sederhana.
 */
const isM5PlanPrices = (plan: LiveAnalysis['plan']) =>
  plan ? [plan.entry, plan.stopLoss, plan.takeProfit] : [];

const TimeframeChart: React.FC<{
  symbol: DayTradeSymbol;
  tf: TimeframeAnalysis;
  progress: number;
  active: boolean;
  plan: LiveAnalysis['plan'];
  focused: boolean;
  onToggleFocus: () => void;
  id: boolean;
}> = ({ symbol, tf, progress, active, plan, focused, onToggleFocus, id }) => {
  const W = 380;
  const H = 190;
  const CHART_W = 296;
  const candles = tf.candles;
  const shownCount =
    progress >= 1 ? candles.length : Math.max(3, Math.floor(candles.length * clamp01(progress / 0.22)));
  const shown = candles.slice(0, shownCount);
  const dec = dayTradeSymbolSpec(symbol).decimals;
  const scale = buildDayTradeChartScale(
    candles,
    [
      tf.support,
      tf.resistance,
      ...(tf.fibonacci?.levels.map((l) => l.price) || []),
      ...(tf.pattern?.points.map((pt) => pt.y) || []),
      ...(tf.trendline ? [tf.trendline.y1, tf.trendline.y2] : []),
      ...(isM5PlanPrices(plan)),
    ],
    symbol
  );
  const min = scale.min;
  const max = scale.max;
  const y = (v: number) =>
    Math.min(H - 8, Math.max(8, H - 14 - ((v - min) / Math.max(1e-9, max - min)) * (H - 28)));
  const x = (idx: number) => 6 + (idx / Math.max(1, candles.length - 1)) * (CHART_W - 12);
  const candleW = Math.max(1.6, CHART_W / Math.max(1, candles.length) - 1.2);
  const isM5 = tf.tf === 'M5';
  const patternEnd = isM5 && plan ? 0.9 : 1;

  interface DrawOp {
    key: string;
    start: number;
    end: number;
    color: string;
    label?: string;
    labelPrice?: number;
    /** Titik-titik garis; digambar progresif sepanjang total panjangnya. */
    points: Array<[number, number]>;
    width?: number;
    dash?: string;
  }
  const ops: DrawOp[] = [];
  if (tf.trendline) {
    ops.push({
      key: 'trendline', start: 0.38, end: 0.52, color: '#e8b93e', width: 2.4,
      points: [[x(tf.trendline.x1), y(tf.trendline.y1)], [x(tf.trendline.x2), y(tf.trendline.y2)]],
    });
  }
  if (tf.support) {
    ops.push({
      key: 'support', start: 0.52, end: 0.6, color: '#38bdf8', dash: '5 4',
      label: id ? 'Support' : 'Support', labelPrice: tf.support,
      points: [[0, y(tf.support)], [CHART_W, y(tf.support)]],
    });
  }
  if (tf.resistance) {
    ops.push({
      key: 'resistance', start: 0.58, end: 0.66, color: '#c084fc', dash: '5 4',
      label: 'Resistance', labelPrice: tf.resistance,
      points: [[0, y(tf.resistance)], [CHART_W, y(tf.resistance)]],
    });
  }
  if (tf.fibonacci) {
    tf.fibonacci.levels.forEach((l, i) => {
      ops.push({
        key: `fib-${l.ratio}`, start: 0.66 + i * 0.045, end: 0.72 + i * 0.045,
        color: '#50c8ff', dash: '4 4',
        label: l.ratio >= 0.5 ? `Fib ${String(l.ratio).replace('.', ',')}` : undefined,
        labelPrice: l.ratio >= 0.5 ? l.price : undefined,
        points: [[0, y(l.price)], [CHART_W, y(l.price)]],
      });
    });
  }
  if (tf.pattern && tf.pattern.points.length >= 2) {
    ops.push({
      key: 'pattern', start: 0.8, end: patternEnd, color: '#f5efe0', dash: '3 3', width: 2,
      label: tf.pattern.name,
      points: tf.pattern.points.map((pt) => [x(pt.x), y(pt.y)] as [number, number]),
    });
  }
  if (isM5 && plan) {
    ops.push(
      { key: 'tp', start: 0.9, end: 0.94, color: '#35d07f', dash: '5 4', label: 'TP', labelPrice: plan.takeProfit, points: [[0, y(plan.takeProfit)], [CHART_W, y(plan.takeProfit)]] },
      { key: 'entry', start: 0.93, end: 0.97, color: '#e8b93e', dash: '5 4', label: 'Entry', labelPrice: plan.entry, points: [[0, y(plan.entry)], [CHART_W, y(plan.entry)]] },
      { key: 'sl', start: 0.96, end: 1, color: '#ff7a7a', dash: '5 4', label: 'SL', labelPrice: plan.stopLoss, points: [[0, y(plan.stopLoss)], [CHART_W, y(plan.stopLoss)]] },
    );
  }

  // Potong polyline sepanjang fraksi total panjangnya; kembalikan ujung pena.
  const partialPoints = (points: Array<[number, number]>, f: number) => {
    if (f >= 1) return { pts: points, tip: points[points.length - 1] };
    const lengths = points.slice(1).map((pt, i) => Math.hypot(pt[0] - points[i][0], pt[1] - points[i][1]));
    let remaining = lengths.reduce((a, b) => a + b, 0) * f;
    const out: Array<[number, number]> = [points[0]];
    for (let i = 1; i < points.length; i++) {
      if (remaining >= lengths[i - 1]) {
        out.push(points[i]);
        remaining -= lengths[i - 1];
      } else {
        const t = lengths[i - 1] > 0 ? remaining / lengths[i - 1] : 0;
        out.push([
          points[i - 1][0] + (points[i][0] - points[i - 1][0]) * t,
          points[i - 1][1] + (points[i][1] - points[i - 1][1]) * t,
        ]);
        break;
      }
    }
    return { pts: out, tip: out[out.length - 1] };
  };

  let pen: [number, number] | null = null;
  const renderedOps = ops.map((op) => {
    const f = drawFrac(progress, op.start, op.end);
    if (f <= 0) return null;
    const { pts, tip } = partialPoints(op.points, f);
    if (f < 1) pen = tip;
    return (
      <polyline
        key={op.key}
        points={pts.map((pt) => pt.join(',')).join(' ')}
        fill="none"
        stroke={op.color}
        strokeWidth={op.width || 1.5}
        strokeDasharray={op.dash}
        strokeLinecap="round"
      />
    );
  });

  // Label lajur kanan: muncul sesudah garisnya selesai, anti-bertumpuk.
  const labels = ops
    .filter((op) => op.label && drawFrac(progress, op.start, op.end) >= 1)
    .map((op) => ({
      key: op.key,
      color: op.color,
      text: op.labelPrice ? `${op.label} ${fmt(op.labelPrice, dec)}` : op.label!,
      desiredY: op.points[0][1],
    }))
    .sort((a, b) => a.desiredY - b.desiredY);
  let lastLabelY = -Infinity;
  const placedLabels = labels.map((l) => {
    const ly = Math.min(H - 6, Math.max(12, l.desiredY, lastLabelY + 13));
    lastLabelY = ly;
    return { ...l, ly };
  });

  const fibSweep = tf.fibonacci ? drawFrac(progress, 0.64, 0.8) : 0;
  const biasCls =
    tf.bias === 'BUY'
      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
      : tf.bias === 'SELL'
        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
        : 'bg-slate-500/15 text-slate-500 dark:text-slate-400';

  return (
    <div
      className={`rounded-xl border p-2 transition-shadow ${
        active ? 'border-amber-500/60 shadow-[0_0_0_1px_rgba(245,158,11,0.35)]' : 'border-slate-200 dark:border-slate-800'
      } ${progress <= 0 ? 'opacity-45' : ''}`}
    >
      <button
        type="button"
        onClick={onToggleFocus}
        aria-expanded={focused}
        aria-label={`${id ? 'Fokus chart' : 'Focus chart'} ${tf.tf}`}
        className="flex w-full items-center justify-between gap-2 px-1 py-1 text-left"
      >
        <span className="text-xs font-black text-slate-900 dark:text-white">
          {tf.tf} <span className="font-semibold text-slate-500 dark:text-slate-400">· {tf.role}</span>
        </span>
        <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${biasCls}`}>
          {tf.bias}
          {tf.setupScore !== null && tf.tf !== 'H1' ? ` · skor ${tf.setupScore}` : ''}
        </span>
      </button>
      <svg
        viewBox={`0 0 ${W} ${H}`}
        preserveAspectRatio="xMidYMid meet"
        className={`w-full rounded-lg bg-[#0B0F17] ${focused ? 'h-64' : 'h-40'}`}
        role="img"
        aria-label={`${id ? 'Chart analisis' : 'Analysis chart'} ${tf.tf}`}
      >
        {tf.fibonacci && fibSweep > 0 && (
          <rect
            x={0}
            width={CHART_W * fibSweep}
            y={y(tf.fibonacci.zone.top)}
            height={Math.max(2, y(tf.fibonacci.zone.bottom) - y(tf.fibonacci.zone.top))}
            fill="rgba(80,200,255,0.13)"
          />
        )}
        {shown.map((c, i) => {
          const up = c.close >= c.open;
          const color = up ? '#35d07f' : '#ff7a7a';
          const cx = x(i);
          return (
            <g key={c.time}>
              <line x1={cx} x2={cx} y1={y(c.high)} y2={y(c.low)} stroke={color} strokeWidth="1" />
              <rect
                x={cx - candleW / 2}
                width={candleW}
                y={y(Math.max(c.open, c.close))}
                height={Math.max(1.4, Math.abs(y(c.open) - y(c.close)))}
                fill={color}
              />
            </g>
          );
        })}
        {tf.swings.map((sw, i) => {
          const start = 0.22 + (i / Math.max(1, tf.swings.length)) * 0.14;
          const f = drawFrac(progress, start, start + 0.05);
          if (f <= 0) return null;
          const r = 4;
          const circ = 2 * Math.PI * r;
          if (f < 1) pen = [x(sw.index) + r * Math.sin(f * 2 * Math.PI), y(sw.price) - r * Math.cos(f * 2 * Math.PI)];
          return (
            <circle
              key={`${sw.index}-${sw.kind}`}
              cx={x(sw.index)}
              cy={y(sw.price)}
              r={r}
              fill="none"
              stroke="#e8b93e"
              strokeWidth="1.8"
              strokeDasharray={circ}
              strokeDashoffset={circ * (1 - f)}
              transform={`rotate(-90 ${x(sw.index)} ${y(sw.price)})`}
            />
          );
        })}
        {renderedOps}
        {placedLabels.map((l) => (
          <text key={l.key} x={CHART_W + 6} y={l.ly} fill={l.color} fontSize="10" fontWeight="bold">
            {l.text}
          </text>
        ))}
        {pen && progress < 1 && (
          <g>
            <circle cx={pen[0]} cy={pen[1]} r="7" fill="rgba(232,185,62,0.25)" />
            <circle cx={pen[0]} cy={pen[1]} r="3" fill="#ffe9a8" stroke="#e8b93e" strokeWidth="1.4" />
          </g>
        )}
      </svg>
      {progress >= 1 && (
        <p className="px-1 pb-1 pt-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          {tf.verdict}
        </p>
      )}
    </div>
  );
};

export const DayTradeView: React.FC<{
  language: Language;
  demoEquityUsd: number;
  activeAccount: {
    mode: 'demo' | 'real';
    brokerConnected: boolean;
    brokerKind: 'demo' | 'real' | null;
    brokerEquityUsd: number;
    brokerCurrency?: string;
    usdToAccountRate?: number;
  };
  canDayTradePremium: boolean;
  spreadPoints: number | null;
  openPositions: OpenPosition[];
  getIdToken: () => Promise<string>;
  onOpenPlans: () => void;
  showToast: (msg: string) => void;
}> = ({ language, demoEquityUsd, activeAccount, canDayTradePremium, spreadPoints, openPositions, getIdToken, onOpenPlans, showToast }) => {
  const id = language === 'id';
  const [tab, setTab] = React.useState<'rencana' | 'timemachine' | 'jurnal'>('rencana');
  const [symbol, setSymbol] = React.useState<DayTradeSymbol>(() => {
    try {
      const saved = window.localStorage.getItem(SYMBOL_KEY);
      return isDayTradeSymbol(saved) ? saved : 'XAUUSD';
    } catch {
      return 'XAUUSD';
    }
  });
  const spec = dayTradeSymbolSpec(symbol);
  const dec = spec.decimals;
  const pairSpreadPoints = symbol === 'XAUUSD' ? spreadPoints : null;
  const [side, setSide] = React.useState<DayTradeSide>('BUY');
  const [setup, setSetup] = React.useState<DayTradeSetup>('session_breakout');
  const [session, setSession] = React.useState<DayTradeSession>(() =>
    isDayTradeSessionOpen('LONDON', Date.now()) ? 'LONDON' : 'NEW_YORK'
  );
  const [entry, setEntry] = React.useState('');
  const [stopLoss, setStopLoss] = React.useState('');
  const [takeProfit, setTakeProfit] = React.useState('');
  const [flatBy, setFlatBy] = React.useState('22:30');
  const [reason, setReason] = React.useState('');
  const accountCtx = resolveDayTradeAccountContext({ ...activeAccount, demoEquityUsd });
  // Input ekuitas dalam mata uang akun (Rp untuk akun IDR).
  const ctxEquity = accountCtx.equityAccount > 0 ? accountCtx.equityAccount : 10000;
  const accountSymbol = accountCurrencySymbol(accountCtx.currency);
  const [equity, setEquity] = React.useState(() => String(Math.round(ctxEquity)));
  const [equityEdited, setEquityEdited] = React.useState(false);
  const ctxKey = `${accountCtx.kind || 'none'}:${Math.round(ctxEquity)}`;
  const lastCtxKey = React.useRef(ctxKey);
  React.useEffect(() => {
    // Akun aktif/ekuitas akun berubah: panel mengikuti, kecuali pengguna
    // sudah mengedit ekuitas manual (simulasi) — penandanya tampil.
    if (lastCtxKey.current !== ctxKey) {
      lastCtxKey.current = ctxKey;
      if (!equityEdited) setEquity(String(Math.round(ctxEquity)));
    }
  }, [ctxKey, ctxEquity, equityEdited]);
  const [riskPct, setRiskPct] = React.useState(0.5);
  const [priceNote, setPriceNote] = React.useState('');
  const [journal, setJournal] = React.useState<JournalResponse | null>(null);
  const [serverChecks, setServerChecks] = React.useState<RiskCheck[] | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [tmLoading, setTmLoading] = React.useState(false);
  const [tm, setTm] = React.useState<TimeMachineResponse | null>(null);
  const [tmReveal, setTmReveal] = React.useState(1);
  const tmRevealTimer = React.useRef<number | null>(null);
  const [deleteTarget, setDeleteTarget] = React.useState<DayTradeJournalEntry | null>(null);
  const [deleting, setDeleting] = React.useState(false);
  const [executeTarget, setExecuteTarget] = React.useState<DayTradeJournalEntry | null>(null);
  const [executing, setExecuting] = React.useState(false);
  const [executeKind, setExecuteKind] = React.useState<'demo' | 'real'>('demo');
  const [riskConsent, setRiskConsent] = React.useState(false);
  const [resultInputs, setResultInputs] = React.useState<Record<string, string>>({});
  const [liveMode, setLiveMode] = React.useState<LiveMode>(() => {
    try {
      const saved = window.localStorage.getItem(LIVE_MODE_KEY);
      return saved === 'cepat' || saved === 'langsung' ? saved : 'live';
    } catch {
      return 'live';
    }
  });
  const [livePhase, setLivePhase] = React.useState<'idle' | 'loading' | 'animating' | 'done' | 'error'>('idle');
  const [liveStage, setLiveStage] = React.useState(0);
  const [liveProgress, setLiveProgress] = React.useState(0);
  const [live, setLive] = React.useState<AnalyzeResponse | null>(null);
  const [liveError, setLiveError] = React.useState('');
  const [focusedTf, setFocusedTf] = React.useState<string | null>(null);
  const [tmAuto, setTmAuto] = React.useState<boolean>(() => {
    try {
      return window.localStorage.getItem(TM_AUTO_KEY) !== 'off';
    } catch {
      return true;
    }
  });
  // Formulir rencana manual terlipat secara default supaya tidak
  // membingungkan: setup ditentukan otomatis oleh Analisis Live.
  const [manualOpen, setManualOpen] = React.useState<boolean>(() => {
    try {
      return window.localStorage.getItem(MANUAL_OPEN_KEY) === 'open';
    } catch {
      return false;
    }
  });
  const setManualOpenPersist = React.useCallback((open: boolean) => {
    setManualOpen(open);
    try {
      window.localStorage.setItem(MANUAL_OPEN_KEY, open ? 'open' : 'closed');
    } catch {
      // Keadaan tetap berlaku sesi ini.
    }
  }, []);
  const [tmPopup, setTmPopup] = React.useState<
    | { status: 'loading' | 'done' | 'locked' | 'error'; error?: string }
    | null
  >(null);
  const [staleWarning, setStaleWarning] = React.useState<{ current: number } | null>(null);
  // Sinkronisasi kartu rencana dengan Analisis Live terakhir (pair ini).
  const [syncNote, setSyncNote] = React.useState<{
    symbol: DayTradeSymbol;
    label: string;
    held: boolean;
    manualEdited: boolean;
  } | null>(null);
  const sideRef = React.useRef(side);
  sideRef.current = side;
  const liveTimers = React.useRef<number[]>([]);

  const clearLiveTimers = React.useCallback(() => {
    liveTimers.current.forEach((t) => window.clearTimeout(t));
    liveTimers.current = [];
  }, []);
  React.useEffect(() => clearLiveTimers, [clearLiveTimers]);

  const startTmReveal = React.useCallback(() => {
    if (tmRevealTimer.current) window.clearInterval(tmRevealTimer.current);
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) { setTmReveal(1); return; }
    setTmReveal(0);
    const started = Date.now();
    tmRevealTimer.current = window.setInterval(() => {
      const p = Math.min(1, (Date.now() - started) / TM_REVEAL_MS);
      setTmReveal(p);
      if (p >= 1 && tmRevealTimer.current) window.clearInterval(tmRevealTimer.current);
    }, 50);
  }, []);
  const skipTmReveal = React.useCallback(() => {
    if (tmRevealTimer.current) window.clearInterval(tmRevealTimer.current);
    setTmReveal(1);
  }, []);
  React.useEffect(() => () => {
    if (tmRevealTimer.current) window.clearInterval(tmRevealTimer.current);
  }, []);

  const authedFetch = React.useCallback(
    async (path: string, init?: RequestInit) => {
      const token = await getIdToken();
      const res = await fetch(path, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
          ...(init?.headers || {}),
        },
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `Server error (${res.status})`);
      return data;
    },
    [getIdToken]
  );

  const loadJournal = React.useCallback(async () => {
    try {
      setJournal(await authedFetch('/api/daytrade/journal'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Jurnal DayTrade gagal dimuat.');
    }
  }, [authedFetch, showToast]);

  const loadPrice = React.useCallback(async () => {
    try {
      const res = await fetch(`/api/market/candles?symbol=${symbol}&timeframe=M5&limit=50`);
      const data = await res.json();
      const candles = Array.isArray(data?.candles) ? data.candles : [];
      const last = candles[candles.length - 1];
      const e = Number(last?.close);
      // Harga simulasi (precision_sim) atau salah skala per pair (mis.
      // BTCUSD 1,11) tidak boleh mengisi entry/SL/TP rencana.
      const usable =
        e > 0 &&
        data?.source !== 'precision_sim' &&
        isPlausibleDayTradePrice(symbol, e);
      if (usable) {
        const slDist = spec.priceMovedFloor * 5;
        setEntry(e.toFixed(dec));
        setStopLoss((sideRef.current === 'BUY' ? e - slDist : e + slDist).toFixed(dec));
        setTakeProfit((sideRef.current === 'BUY' ? e + slDist * 1.5 : e - slDist * 1.5).toFixed(dec));
        setPriceNote(
          id
            ? `Harga acuan ${symbol} ${fmt(e, dec)} (${data.source || 'pasar'}). Sesuaikan dengan rencana Anda.`
            : `${symbol} reference ${fmt(e, dec)} (${data.source || 'market'}). Adjust to your plan.`
        );
      } else {
        setEntry('');
        setStopLoss('');
        setTakeProfit('');
        setPriceNote(
          id
            ? `Harga acuan ${symbol} belum tersedia atau tidak masuk akal, jadi rencana tidak diisi otomatis. Analisis Live tetap memakai candle server, atau isi entry manual dari chart broker.`
            : `${symbol} reference unavailable or implausible, so the plan was not auto-filled. Use Live Analysis or enter manually from the broker chart.`
        );
      }
    } catch {
      setPriceNote(id ? 'Harga acuan gagal dimuat; isi entry manual.' : 'Reference price failed; enter manually.');
    }
  }, [id, symbol, dec, spec.priceMovedFloor]);

  React.useEffect(() => {
    void loadJournal();
    void loadPrice();
  }, [loadJournal, loadPrice]);

  const effectiveSession: DayTradeSession = spec.allDay ? 'ALL_DAY' : session === 'ALL_DAY' ? 'LONDON' : session;
  const plan: DayTradePlanInput = {
    symbol,
    side,
    setup,
    session: effectiveSession,
    entry: Number(entry) || 0,
    stopLoss: Number(stopLoss) || 0,
    takeProfit: Number(takeProfit) || 0,
    flatByMs: jakartaTimeToMs(flatBy),
    reason,
  };
  const equityAccountInput = Number(equity) || 0;
  // Perhitungan lot/risk berbasis USD (nilai poin XAUUSD): ekuitas akun
  // non-USD dikonversi kurs pasar; tanpa kurs = 0 (risk gate menahan).
  const equityUsd =
    accountCtx.currency === 'USD'
      ? equityAccountInput
      : activeAccount.usdToAccountRate && activeAccount.usdToAccountRate > 0
        ? equityAccountInput / activeAccount.usdToAccountRate
        : 0;
  const todayKey = jakartaDayKey(Date.now());
  // Hanya rencana PASS tersimpan/diambil yang memblokir duplikat + kuota
  // harian; rencana tidak diambil/BLOCK tidak terhitung (sama seperti server).
  const passToday = dayTradeLimitEntriesToday(journal?.entries || [], todayKey);
  const openRisk = openRiskFromPositions(openPositions);
  const preview = evaluateDayTradeRisk(plan, {
    equityUsd,
    riskPct,
    plansToday: passToday.length,
    planSidesToday: passToday.filter((e) => (e.symbol || 'XAUUSD') === symbol).map((e) => e.side),
    dailyLossUsd: 0,
    dailyLossLimitUsd: equityUsd * Math.max(3, riskPct) / 100,
    openRiskUsd: openRisk.openRiskUsd,
    openPositionsWithoutSl: openRisk.withoutSl,
    accountRiskLimitPct: Math.max(3, riskPct),
    accountCurrency: accountCtx.currency,
    usdToAccountRate: activeAccount.usdToAccountRate || 0,
    nowMs: Date.now(),
    sessionOpen: isDayTradeSessionOpen(effectiveSession, Date.now()),
    spreadPoints: pairSpreadPoints,
    newsInMinutes: null,
  });
  const checks = serverChecks || preview.checks;
  const verdict = serverChecks
    ? checks.some((c) => c.status === 'BLOCK')
      ? 'BLOCK'
      : 'PASS'
    : preview.verdict;

  const brokerRisk = openRiskFromPositions(
    openPositions.filter((p) => p.mode === 'exness_bridge')
  );

  const savePlan = async (): Promise<boolean> => {
    if (staleWarning) {
      showToast(
        id
          ? 'Harga sudah bergerak jauh sejak analisis. Sesuaikan entry atau tegaskan tetap pakai rencana dulu.'
          : 'Price moved since the analysis. Adjust the entry or confirm keeping the plan first.'
      );
      return false;
    }
    setSaving(true);
    try {
      const data: JournalResponse = await authedFetch('/api/daytrade/plans', {
        method: 'POST',
        body: JSON.stringify({
          clientId: crypto.randomUUID(),
          plan,
          equityUsd,
          accountKind: accountCtx.kind || undefined,
          accountCurrency: accountCtx.currency,
          usdToAccountRate: activeAccount.usdToAccountRate || 0,
          riskPct,
          dailyLossLimitUsd: equityUsd * Math.max(3, riskPct) / 100,
          accountRiskLimitPct: Math.max(3, riskPct),
          spreadPoints: pairSpreadPoints,
          brokerOpenRiskUsd: brokerRisk.openRiskUsd,
          brokerPositionsWithoutSl: brokerRisk.withoutSl,
          timeMachineVerdict: tm?.result?.verdict || undefined,
        }),
      });
      setJournal(data);
      setServerChecks(data.checks || null);
      if (data.verdict === 'BLOCK') setManualOpenPersist(true);
      showToast(
        data.verdict === 'PASS'
          ? id
            ? 'Rencana lolos risk gate dan tersimpan di jurnal.'
            : 'Plan passed the risk gate and was saved to the journal.'
          : id
            ? `Rencana ditahan risk gate: ${data.blockReason || ''}`
            : `Plan blocked by risk gate: ${data.blockReason || ''}`
      );
      return data.verdict === 'PASS';
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan rencana.');
      return false;
    } finally {
      setSaving(false);
    }
  };

  const runTimeMachine = async () => {
    setTmLoading(true);
    setTm(null);
    try {
      const data: TimeMachineResponse = await authedFetch('/api/daytrade/timemachine', {
        method: 'POST',
        body: JSON.stringify({
          plan,
          seed: 19,
          spreadUsd: pairSpreadPoints ? pairSpreadPoints * spec.point : spec.point * 30,
        }),
      });
      setTm(data);
      if (data.result) startTmReveal();
    } catch (err) {
      setTm({ ok: false, error: err instanceof Error ? err.message : 'Time Machine gagal.' });
    } finally {
      setTmLoading(false);
    }
  };

  const finishLive = (data: AnalyzeResponse) => {
      clearLiveTimers();
      setLiveStage(3);
      setLiveProgress(1);
      setLivePhase('done');
      const a = data.analysis;
      // Kartu rencana selalu mengikuti hasil analisis pair ini: arah +
      // setup kandidat (atau condong bias) disinkronkan walau rencana
      // ditahan sesi tutup/melawan H1. Pratinjau entry/SL/TP tampil, tetapi
      // simpan tetap diblokir risk gate sesi. Tanpa kandidat, entry
      // dikosongkan — tidak dikarang.
      if (a?.sync) {
        const sync = a.sync;
        if (sync.side) setSide(sync.side);
        if (sync.setup) setSetup(sync.setup);
        setSession(sync.preview?.session || a.session);
        if (sync.preview) {
          setEntry(sync.preview.entry.toFixed(dec));
          setStopLoss(sync.preview.stopLoss.toFixed(dec));
          setTakeProfit(sync.preview.takeProfit.toFixed(dec));
          setReason(sync.preview.reason || '');
          setFlatBy(
            new Intl.DateTimeFormat('en-GB', {
              timeZone: 'Asia/Jakarta',
              hour: '2-digit',
              minute: '2-digit',
              hour12: false,
            }).format(new Date(sync.preview.flatByMs))
          );
        } else {
          setEntry('');
          setStopLoss('');
          setTakeProfit('');
          setReason('');
        }
        setSyncNote({ symbol: a.symbol, label: sync.label, held: sync.held, manualEdited: false });
        setManualOpenPersist(true);
        setServerChecks(null);
      }
      if (a?.plan) {
        // Time Machine otomatis: analisis lolos + risk gate PASS -> pop-up
        // hasil; trader tinggal simpan ke jurnal atau tidak. Non-Pro
        // melihat pop-up terkunci jujur, tanpa angka karangan.
        const analysisPlan: DayTradePlanInput = {
          symbol: a.plan.symbol || symbol,
          side: a.plan.side,
          setup: a.plan.setup,
          session: a.plan.session,
          entry: a.plan.entry,
          stopLoss: a.plan.stopLoss,
          takeProfit: a.plan.takeProfit,
          flatByMs: a.plan.flatByMs,
          reason: a.plan.reason || '',
        };
        const analysisVerdict = evaluateDayTradeRisk(analysisPlan, {
          equityUsd,
          riskPct,
          plansToday: passToday.length,
          planSidesToday: passToday.filter((e) => (e.symbol || 'XAUUSD') === symbol).map((e) => e.side),
          dailyLossUsd: 0,
          dailyLossLimitUsd: equityUsd * Math.max(3, riskPct) / 100,
          openRiskUsd: openRisk.openRiskUsd,
          openPositionsWithoutSl: openRisk.withoutSl,
          accountRiskLimitPct: Math.max(3, riskPct),
          accountCurrency: accountCtx.currency,
          usdToAccountRate: activeAccount.usdToAccountRate || 0,
          nowMs: Date.now(),
          sessionOpen: isDayTradeSessionOpen(a.plan.session, Date.now()),
          spreadPoints: pairSpreadPoints,
          newsInMinutes: null,
        }).verdict;
        if (shouldAutoRunTimeMachine({ tmAuto, hasPlan: true, verdict: analysisVerdict })) {
          if (!canDayTradePremium) {
            setTmPopup({ status: 'locked' });
          } else {
            setTmPopup({ status: 'loading' });
            setTmLoading(true);
            void (async () => {
              try {
                const data: TimeMachineResponse = await authedFetch('/api/daytrade/timemachine', {
                  method: 'POST',
                  body: JSON.stringify({
                    plan: analysisPlan,
                    seed: 19,
                    spreadUsd: pairSpreadPoints ? pairSpreadPoints * spec.point : spec.point * 30,
                  }),
                });
                setTm(data);
                setTmPopup({ status: 'done' });
                if (data.result) startTmReveal();
              } catch (err) {
                const message = err instanceof Error ? err.message : 'Time Machine gagal.';
                setTm({ ok: false, error: message });
                setTmPopup({ status: 'error', error: message });
              } finally {
                setTmLoading(false);
              }
            })();
          }
        }
        // Validasi ulang harga: animasi butuh waktu, pasar bisa bergerak.
        void (async () => {
          try {
            const res = await fetch(`/api/market/candles?symbol=${symbol}&timeframe=M5&limit=50`);
            const json = await res.json();
            const candles = Array.isArray(json?.candles) ? json.candles : [];
            const current = Number(candles[candles.length - 1]?.close);
            const dist = Math.abs(a.plan!.entry - a.plan!.stopLoss);
            if (current > 0 && dayTradePriceMovedTooFar({ entry: a.plan!.entry, stopLoss: a.plan!.stopLoss, symbol }, current)) {
              setStaleWarning({ current });
              setManualOpenPersist(true);
            }
          } catch {
            // Gagal cek harga bukan alasan mengarang; jam data tetap tampil.
          }
        })();
      }
  };

  const runLiveAnalysis = async () => {
    clearLiveTimers();
    setLivePhase('loading');
    setLiveError('');
    setStaleWarning(null);
    setTmPopup(null);
    setLive(null);
    setLiveStage(0);
    setLiveProgress(0);
    try {
      const data: AnalyzeResponse = await authedFetch('/api/daytrade/analyze', {
        method: 'POST',
        body: JSON.stringify({ symbol, session: effectiveSession, spreadPoints: pairSpreadPoints }),
      });
      setLive(data);
      const durations = LIVE_STAGE_MS[liveMode];
      const reducedMotion =
        typeof window !== 'undefined' &&
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
      if (liveMode === 'langsung' || reducedMotion) {
        finishLive(data);
        return;
      }
      setLivePhase('animating');
      let elapsed = 0;
      durations.forEach((dur, idx) => {
        const stage = idx + 1;
        liveTimers.current.push(
          window.setTimeout(() => {
            setLiveStage(stage);
            setLiveProgress(0);
            const started = Date.now();
            const tick = () => {
              const p = Math.min(1, (Date.now() - started) / dur);
              setLiveProgress(p);
              if (p < 1) liveTimers.current.push(window.setTimeout(tick, 50));
            };
            tick();
          }, elapsed)
        );
        elapsed += dur;
      });
      liveTimers.current.push(window.setTimeout(() => finishLive(data), elapsed));
    } catch (err) {
      setLivePhase('error');
      setLiveError(err instanceof Error ? err.message : 'Analisis Live gagal.');
    }
  };

  const cancelLive = () => {
    clearLiveTimers();
    setLivePhase('idle');
    setLiveStage(0);
    setLiveProgress(0);
  };

  const updateEntry = async (entryId: string, status: string) => {
    try {
      const raw = resultInputs[entryId];
      const data: JournalResponse = await authedFetch(`/api/daytrade/plans/${entryId}`, {
        method: 'PATCH',
        body: JSON.stringify({
          status,
          resultR: status === 'selesai' && raw !== undefined && raw !== '' ? Number(raw) : undefined,
        }),
      });
      setJournal(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal memperbarui jurnal.');
    }
  };

  const deleteEntry = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      const data: JournalResponse = await authedFetch(`/api/daytrade/plans/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      setJournal(data);
      setDeleteTarget(null);
      showToast(id ? 'Rencana terhapus dari jurnal.' : 'Plan deleted from the journal.');
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menghapus rencana.');
    } finally {
      setDeleting(false);
    }
  };

  const executeEntry = async () => {
    if (!executeTarget || executing) return;
    setExecuting(true);
    try {
      const data: JournalResponse = await authedFetch(
        `/api/daytrade/plans/${executeTarget.id}/execute`,
        {
          method: 'POST',
          body: JSON.stringify({ confirmed: true, target: executeKind, riskConsent }),
        }
      );
      setJournal(data);
      setExecuteTarget(null);
      showToast(
        id
          ? `Rencana dieksekusi di akun ${executeKind} Exness. Snapshot WhatsApp mengikuti pengaturan grup Anda.`
          : `Plan executed on the Exness ${executeKind} account.`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Eksekusi gagal.');
      void loadJournal();
    } finally {
      setExecuting(false);
    }
  };

  const inputCls =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1521] px-3 py-2.5 text-sm font-mono-num text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/60';
  const labelCls = 'block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1';
  const cardCls =
    'rounded-2xl border border-amber-500/20 bg-white dark:bg-[#111827] p-4 shadow-sm';

  // Geometri fan chart dari engine (teruji): jangkar entry membuat fan
  // 1 langkah pun terbentang terlihat, bukan kotak hitam (bug 30 Des 2026).
  const fanGeo = buildFanChartGeometry(tm?.result?.fan, plan);
  const threadPaths = fanGeo ? buildThreadPaths(tm?.result?.threads, fanGeo) : null;
  // ID clip unik per instance: tab manual dan pop-up otomatis bisa sama-sama
  // terpasang, ID ganda membuat clip menunjuk SVG yang salah.
  const fanClipId = React.useId().replace(/[^a-zA-Z0-9_-]/g, '');

  const renderTmResult = () => {
    if (!tm?.result) return null;
    const result = tm.result;
    return (

        <div className="mt-4 space-y-4">
          {tmReveal < 1 && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {id ? 'Menggambar hasil replay 10.000 kali...' : 'Drawing the 10,000-replay result...'}
              </span>
              <button
                type="button"
                onClick={skipTmReveal}
                className="rounded-lg border border-slate-300 px-3 py-1.5 text-xs font-bold text-slate-600 dark:border-slate-700 dark:text-slate-300"
              >
                {id ? 'Lewati animasi' : 'Skip animation'}
              </button>
            </div>
          )}
          {fanGeo ? (
            <>
              <svg
                viewBox={`0 0 ${fanGeo.width} ${fanGeo.height}`}
                className="w-full rounded-xl bg-[#0B0F17]"
                role="img"
                aria-label="Visual benang Time Machine"
              >
                <defs>
                  <clipPath id={fanClipId}>
                    <rect
                      x="0"
                      y="0"
                      height={fanGeo.height}
                      width={fanGeo.plot.right * drawFrac(tmReveal, 0, 0.45)}
                    />
                  </clipPath>
                </defs>
                <g clipPath={`url(#${fanClipId})`} fill="none" strokeLinejoin="round" strokeLinecap="round">
                  {threadPaths?.neither && (
                    <path d={threadPaths.neither} stroke="rgba(245,197,66,0.35)" strokeWidth="0.7" />
                  )}
                  {threadPaths?.sl && (
                    <path d={threadPaths.sl} stroke="rgba(251,113,133,0.45)" strokeWidth="0.7" />
                  )}
                  {threadPaths?.tp && (
                    <path d={threadPaths.tp} stroke="rgba(52,211,153,0.5)" strokeWidth="0.7" />
                  )}
                  <polyline
                    points={fanGeo.median}
                    stroke="#f5c542"
                    strokeWidth="2.5"
                  />
                </g>
                {fanGeo.levels.map((lv) => {
                  const color =
                    lv.key === 'takeProfit' ? '#34d399' : lv.key === 'stopLoss' ? '#fb7185' : '#f5c542';
                  const label =
                    lv.key === 'takeProfit' ? 'TP' : lv.key === 'stopLoss' ? 'SL' : 'Entry';
                  return (
                    <g key={lv.key}>
                      <line
                        x1={fanGeo.plot.left}
                        x2={fanGeo.plot.right}
                        y1={lv.y}
                        y2={lv.y}
                        stroke={color}
                        strokeWidth="1"
                        strokeDasharray="5 4"
                        opacity="0.85"
                      />
                      <text x={fanGeo.plot.right + 5} y={lv.y + 3.5} fontSize="10" fontWeight="700" fill={color}>
                        {label} {fmt(lv.value, dec)}
                      </text>
                    </g>
                  );
                })}
                <circle
                  cx={fanGeo.medianPoints[0].x}
                  cy={fanGeo.medianPoints[0].y}
                  r="3.5"
                  fill="#f5c542"
                  stroke="#0B0F17"
                  strokeWidth="1.5"
                />
                <text x={fanGeo.plot.left} y={fanGeo.height - 8} fontSize="10" fill="#94a3b8">
                  Entry
                </text>
                <text
                  x={fanGeo.plot.right}
                  y={fanGeo.height - 8}
                  fontSize="10"
                  fill="#94a3b8"
                  textAnchor="end"
                >
                  {result.flatByAdjusted ? (id ? 'akhir sesi' : 'session end') : 'flat-by'} · {result.steps} {id ? 'langkah M5' : 'M5 steps'}
                </text>
              </svg>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500 dark:text-slate-400">
                <span><span className="mr-1 inline-block h-0.5 w-4 bg-emerald-400 align-middle" />{id ? 'kena TP dulu' : 'TP first'}</span>
                <span><span className="mr-1 inline-block h-0.5 w-4 bg-rose-400 align-middle" />{id ? 'kena SL dulu' : 'SL first'}</span>
                <span><span className="mr-1 inline-block h-0.5 w-4 bg-amber-400/60 align-middle" />{id ? 'belum kena' : 'neither'}</span>
                <span><span className="mr-1 inline-block h-0.5 w-4 bg-[#f5c542] align-middle" />Median</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {id
                  ? `Benang: ${result.threads?.length ?? 0} jalur sampel dari ${result.replays.toLocaleString(getDisplayLocale())} replay; peluang di bawah dari replay penuh.`
                  : `Threads: ${result.threads?.length ?? 0} sampled paths of ${result.replays.toLocaleString('en-US')} replays; odds below use the full replay.`}
              </p>
              {result.flatByAdjusted && (
                <p className="text-[11px] leading-relaxed text-amber-600 dark:text-amber-400">
                  {id
                    ? `Flat-by sudah lewat di zona sesi, jadi replay dihitung sampai akhir sesi ${result.sessionLabel} (${String(Math.floor(result.sessionEndMinute / 60)).padStart(2, '0')}.${String(result.sessionEndMinute % 60).padStart(2, '0')} waktu ${result.sessionLabel}).`
                    : `Flat-by had already passed in session time, so the replay runs to the ${result.sessionLabel} session end.`}
                </p>
              )}
              {result.steps <= 2 && !result.flatByAdjusted && (
                <p className="text-[11px] leading-relaxed text-amber-600 dark:text-amber-400">
                  {id
                    ? `Sisa sesi sampai flat-by sangat pendek (${result.steps} langkah M5), jadi fan-nya sempit dan peluang didominasi "belum kena". Geser flat-by lebih akhir untuk replay sisa sesi yang lebih panjang.`
                    : `Only ${result.steps} M5 step(s) remain until flat-by, so the fan is narrow and "neither" dominates. Move flat-by later for a longer replay.`}
                </p>
              )}
            </>
          ) : (
            <div className="rounded-xl bg-[#0B0F17] px-4 py-10 text-center text-xs font-semibold text-slate-400">
              {id
                ? 'Data fan chart tidak tersedia untuk hasil ini. Angka peluang di bawah tetap dari replay yang sama.'
                : 'Fan chart data is unavailable for this result. The probabilities below still come from the same replay.'}
            </div>
          )}
          <div className="space-y-2">
            {(
              [
                [id ? 'TP kena duluan' : 'TP first', result.tpFirstPct, 'bg-emerald-500'],
                [id ? 'SL kena duluan' : 'SL first', result.slFirstPct, 'bg-rose-500'],
                [id ? 'Belum kena sampai flat-by' : 'Neither by flat-by', result.neitherPct, 'bg-slate-400'],
              ] as const
            ).map(([label, pct, cls]) => (
              <div key={label}>
                <div className="flex justify-between text-xs">
                  <span className="text-slate-600 dark:text-slate-300">{label}</span>
                  <b className="text-slate-900 dark:text-white">
                    {String(Math.round(pct * drawFrac(tmReveal, 0.4, 0.75) * 10) / 10).replace('.', ',')}%
                  </b>
                </div>
                <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full ${cls}`}
                    style={{ width: `${pct * drawFrac(tmReveal, 0.4, 0.75)}%` }}
                  />
                </div>
              </div>
            ))}
          </div>
          <div
            className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-center"
            style={{ opacity: drawFrac(tmReveal, 0.7, 0.92) }}
          >
            <p className="text-sm font-black text-amber-600 dark:text-amber-400">{result.verdict}</p>
            <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
              {id ? 'Rata-rata' : 'Average'} {result.avgR >= 0 ? '+' : ''}
              {String(result.avgR).replace('.', ',')}R · seed {result.seed} ·{' '}
              {result.replays.toLocaleString(getDisplayLocale())} replay
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
              {id ? 'Historis setup sama' : 'Same-setup history'}: {result.history.fired}x{' '}
              {id ? 'muncul dari' : 'of'} {result.history.sessions} {id ? 'sesi' : 'sessions'} ·{' '}
              {result.history.tp} TP · {result.history.sl} SL · {result.history.neither}{' '}
              {id ? 'belum kena' : 'neither'}
              {result.history.avgR !== null &&
                ` · ${id ? 'rata-rata' : 'avg'} ${result.history.avgR >= 0 ? '+' : ''}${String(result.history.avgR).replace('.', ',')}R`}
            </p>
          </div>
          <p
            className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400"
            style={{ opacity: drawFrac(tmReveal, 0.88, 1) }}
          >
            {id ? 'Data' : 'Data'}: {tm.candleCoverage?.candles.toLocaleString(getDisplayLocale())} candle M5,{' '}
            {fmtDate(tm.candleCoverage?.fromMs || 0)} – {fmtDate(tm.candleCoverage?.toMs || 0)},{' '}
            {result.coverage.sessionsUsed} {id ? 'sesi lengkap terpakai' : 'complete sessions used'}.{' '}
            {tm.sourceLabel} {tm.disclaimer}
          </p>
        </div>
    );
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          Mira <span className="text-amber-500">DayTrade</span>
          <span className={`ml-2 rounded-full px-2 py-0.5 align-middle text-[10px] font-black ${accountCtx.kind === 'real' ? 'bg-rose-600 text-white' : accountCtx.kind === 'demo' ? 'bg-amber-500 text-black' : 'bg-slate-500/20 text-slate-600 dark:text-slate-300'}`}>
            {accountCtx.kind === 'real' ? 'AKUN REAL' : accountCtx.kind === 'demo' ? 'AKUN DEMO' : id ? 'AKUN BELUM TERHUBUNG' : 'NO ACCOUNT'}
          </span>
        </h2>
        <div className="flex items-center gap-1">
          <HelpTip topic={HELP_TOPICS.daytrade} />
          <button
            type="button"
            aria-label={id ? 'Muat ulang jurnal' : 'Reload journal'}
            onClick={() => void loadJournal()}
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg border border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-300"
          >
            <RefreshCw className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {accountCtx.trialMismatch && (
        <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-[11px] font-semibold text-amber-700 dark:text-amber-300">
          {id ? 'Mode Real dipilih, tetapi akun aktif masih Trial (uang virtual) — DayTrade mengikuti akun Trial ini sebagai demo.' : 'Real mode is selected, but the active account is still Trial (virtual money) — DayTrade follows it as demo.'}
        </p>
      )}
      {accountCtx.kind === null && (
        <p className="rounded-xl border border-slate-300 dark:border-slate-700 px-3 py-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
          {id ? 'Belum ada akun broker terhubung — ekuitas diisi manual untuk simulasi rencana.' : 'No broker account connected — equity is entered manually for plan simulation.'}
        </p>
      )}
      <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label={id ? 'Pilihan pair' : 'Pair selection'}>
        {DAYTRADE_SYMBOLS.map((s) => (
          <button
            key={s.symbol}
            type="button"
            role="radio"
            aria-checked={symbol === s.symbol}
            onClick={() => {
              setSymbol(s.symbol);
              // Sinkronisasi pair lama dibersihkan: arah/entry pair lain
              // tidak dibawa ke pair baru.
              setSyncNote(null);
              setSide('BUY');
              setSetup('session_breakout');
              setEntry('');
              setStopLoss('');
              setTakeProfit('');
              setReason('');
              setServerChecks(null);
              setLive(null);
              setLivePhase('idle');
              setTm(null);
              setStaleWarning(null);
              try { window.localStorage.setItem(SYMBOL_KEY, s.symbol); } catch { /* sesi ini saja */ }
            }}
            className={`rounded-full px-3 py-1.5 text-xs font-black ${symbol === s.symbol ? 'bg-amber-500 text-black' : 'border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}
          >
            {s.symbol}
          </button>
        ))}
        <span className="self-center text-[11px] text-slate-500 dark:text-slate-400">
          {spec.allDay ? (id ? '24 jam · flat-by pilihan Anda' : '24 hours · your flat-by') : (id ? 'Sesi London/New York' : 'London/New York sessions')}
        </span>
      </div>
      <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="DayTrade">
        {(
          [
            ['rencana', id ? 'Rencana' : 'Plan'],
            ['timemachine', 'Time Machine'],
            ['jurnal', id ? 'Jurnal' : 'Journal'],
          ] as const
        ).map(([key, label]) => (
          <button
            key={key}
            type="button"
            role="tab"
            aria-selected={tab === key}
            onClick={() => setTab(key)}
            className={`rounded-xl px-2 py-2.5 text-xs font-bold transition-colors ${
              tab === key
                ? 'bg-amber-500 text-black'
                : 'border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            {label}
            {key === 'timemachine' && <span className="ml-1 text-[9px] font-black">ADV+</span>}
          </button>
        ))}
      </div>

      {tab === 'rencana' && (
        <>
          <section className={cardCls} aria-label="Mira Analisis Live">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h3 className="text-sm font-bold text-slate-900 dark:text-white">
                Mira <span className="text-amber-500">Analisis Live</span>
              </h3>
              <HelpTip topic={HELP_TOPICS.analisislive} />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {id
                ? 'Mira menganalisis 3 chart terpisah seperti trader profesional: H1 arah besar, M15 struktur, M5 timing — digambar bertahap trendline/Fibonacci/pola dari aturan terukur, lalu rencana disusun otomatis. Tetap bisa diedit manual.'
                : 'Mira reads the chart, draws measured trendline/Fibonacci/pattern, then drafts the plan. Still editable.'}
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label={id ? 'Mode animasi' : 'Animation mode'}>
              {(
                [
                  ['live', 'Live ±27 dtk'],
                  ['cepat', 'Cepat ±10 dtk'],
                  ['langsung', id ? 'Langsung' : 'Instant'],
                ] as Array<[LiveMode, string]>
              ).map(([mode, label]) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={liveMode === mode}
                  onClick={() => {
                    setLiveMode(mode);
                    try {
                      window.localStorage.setItem(LIVE_MODE_KEY, mode);
                    } catch {
                      // Mode tetap berlaku sesi ini.
                    }
                  }}
                  className={`rounded-xl px-2 py-2 text-xs font-bold ${
                    liveMode === mode
                      ? 'bg-amber-500 text-black'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>
            {livePhase !== 'animating' && livePhase !== 'loading' ? (
              <button
                type="button"
                onClick={() => void runLiveAnalysis()}
                className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-3.5 text-sm font-black text-black transition-colors hover:bg-amber-400"
              >
                <Play className="h-4 w-4" aria-hidden="true" />
                {id ? 'Analisis Live sekarang' : 'Run Live Analysis'}
              </button>
            ) : (
              <div className="mt-3 grid grid-cols-2 gap-2">
                <button
                  type="button"
                  disabled={livePhase === 'loading'}
                  onClick={() => live && finishLive(live)}
                  className="flex items-center justify-center gap-2 rounded-xl bg-amber-500 py-3 text-sm font-black text-black disabled:opacity-50"
                >
                  <SkipForward className="h-4 w-4" aria-hidden="true" />
                  {id ? 'Lewati' : 'Skip'}
                </button>
                <button
                  type="button"
                  onClick={cancelLive}
                  className="flex items-center justify-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 py-3 text-sm font-bold text-slate-600 dark:text-slate-300"
                >
                  <X className="h-4 w-4" aria-hidden="true" />
                  {id ? 'Batal' : 'Cancel'}
                </button>
              </div>
            )}
            <div className="mt-3 flex items-center justify-between gap-3 rounded-xl border border-slate-200 px-3 py-2.5 dark:border-slate-800">
              <span className="text-left">
                <span className="block text-xs font-bold text-slate-800 dark:text-slate-100">
                  {id ? 'Time Machine otomatis' : 'Automatic Time Machine'}
                </span>
                <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                  {id
                    ? 'Analisis lolos risk gate langsung diuji 10.000 replay; Anda tinggal simpan atau tidak.'
                    : 'A passing analysis is replayed 10,000 times; you just save or skip.'}
                </span>
              </span>
              <button
                type="button"
                role="switch"
                aria-checked={tmAuto}
                aria-label={id ? 'Time Machine otomatis' : 'Automatic Time Machine'}
                onClick={() => {
                  const next = !tmAuto;
                  setTmAuto(next);
                  try {
                    window.localStorage.setItem(TM_AUTO_KEY, next ? 'on' : 'off');
                  } catch {
                    // Pilihan tetap berlaku sesi ini walau penyimpanan gagal.
                  }
                }}
                className={`relative h-7 w-12 shrink-0 rounded-full transition-colors ${tmAuto ? 'bg-amber-500' : 'bg-slate-300 dark:bg-slate-700'}`}
              >
                <span
                  className={`absolute top-0.5 h-6 w-6 rounded-full bg-white shadow transition-all ${tmAuto ? 'left-[22px]' : 'left-0.5'}`}
                />
              </button>
            </div>
            <p aria-live="polite" className="mt-2 min-h-4 text-center text-xs font-semibold text-slate-600 dark:text-slate-300">
              {livePhase === 'loading' && (id ? 'Mira mengambil candle M5 terbaru...' : 'Fetching latest M5 candles...')}
              {livePhase === 'animating' &&
                (liveStage <= 1
                  ? id ? 'Tahap 1/3 — H1: Mira menggambar arah tren besar...' : 'Stage 1/3 — H1 big-picture trend...'
                  : liveStage === 2
                    ? id ? 'Tahap 2/3 — M15: menggambar struktur & setup...' : 'Stage 2/3 — M15 structure...'
                    : id ? 'Tahap 3/3 — M5: timing entry & menyusun rencana...' : 'Stage 3/3 — M5 timing & plan...')}
              {livePhase === 'done' &&
                (live?.analysis?.plan
                  ? id ? 'Rencana hasil analisis terisi di kartu bawah. Periksa, edit bila perlu, lalu simpan.' : 'Draft plan filled below. Review, edit, then save.'
                  : id ? 'Analisis selesai: belum ada setup yang memenuhi aturan.' : 'Done: no qualifying setup.')}
            </p>
            {livePhase === 'error' && (
              <p className="mt-2 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs font-semibold text-rose-600 dark:text-rose-400">
                {liveError}
              </p>
            )}
            {live?.analysis && livePhase !== 'loading' && (() => {
              const a = live.analysis;
              const tfProgress = (idx: number) => {
                if (livePhase === 'done') return 1;
                if (liveStage > idx + 1) return 1;
                if (liveStage === idx + 1) return liveProgress;
                return 0;
              };
              return (
                <div className="mt-3 space-y-3">
                  {a.timeframes.map((tf, idx) => (
                    <TimeframeChart
                      key={tf.tf}
                      symbol={symbol}
                      tf={tf}
                      progress={tfProgress(idx)}
                      active={livePhase === 'animating' && liveStage === idx + 1}
                      plan={tf.tf === 'M5' ? a.plan : null}
                      focused={focusedTf === tf.tf}
                      onToggleFocus={() =>
                        setFocusedTf((prev) => (prev === tf.tf ? null : tf.tf))
                      }
                      id={id}
                    />
                  ))}
                  {(livePhase === 'done' || liveStage >= 3) && (
                    <div
                      className={`rounded-xl border p-3 ${
                        a.confluence.counterTrend
                          ? 'border-rose-500/40 bg-rose-500/10'
                          : a.confluence.aligned
                            ? 'border-emerald-500/40 bg-emerald-500/10'
                            : 'border-amber-500/40 bg-amber-500/10'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-black text-slate-900 dark:text-white">
                          {id ? 'Keselarasan H1 · M15 · M5' : 'H1 · M15 · M5 confluence'}
                        </span>
                        <span className="text-sm font-black text-amber-500">
                          {a.confluence.score}/100
                        </span>
                      </div>
                      <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                        <div
                          className={`h-full rounded-full ${
                            a.confluence.counterTrend
                              ? 'bg-rose-500'
                              : a.confluence.aligned
                                ? 'bg-emerald-500'
                                : 'bg-amber-500'
                          }`}
                          style={{ width: `${a.confluence.score}%` }}
                        />
                      </div>
                      <p className="mt-2 text-xs font-semibold text-slate-700 dark:text-slate-200">
                        {a.confluence.label}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                        {a.confluence.detail}
                      </p>
                    </div>
                  )}
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {id ? 'Data candle tertutup terakhir' : 'Last closed candle data'}{' '}
                    {new Date(a.dataTimeMs).toLocaleString(getDisplayLocale(), { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} WIB ·{' '}
                    {live.sourceLabel}
                  </p>
                  <ul className="divide-y divide-slate-200 dark:divide-slate-800">
                    {a.findings
                      .filter((f) => livePhase === 'done' || f.stage <= Math.max(1, liveStage))
                      .map((f) => (
                        <li key={`${f.stage}-${f.label}`} className="flex items-start justify-between gap-3 py-2 text-xs">
                          <span>
                            <span className="font-semibold text-slate-800 dark:text-slate-100">{f.label}</span>
                            <span className="block text-slate-500 dark:text-slate-400">{f.detail}</span>
                          </span>
                          <span className={`shrink-0 font-black ${f.status === 'PASS' ? 'text-emerald-500' : 'text-amber-500'}`}>{f.status}</span>
                        </li>
                      ))}
                  </ul>
                  {livePhase === 'done' && !a.plan && (
                    <p className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs font-semibold text-amber-700 dark:text-amber-300">
                      {a.noSetupReason}
                    </p>
                  )}
                  <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{live.disclaimer}</p>
                </div>
              );
            })()}
            {staleWarning && live?.analysis?.plan && (
              <div className="mt-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
                <p className="font-bold text-amber-700 dark:text-amber-300">
                  {id
                    ? `Harga sudah bergerak ke ${fmt(staleWarning.current, dec)} sejak analisis (entry rencana ${fmt(live.analysis.plan.entry, dec)}).`
                    : `Price moved to ${fmt(staleWarning.current, dec)} since the analysis.`}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className="rounded-lg bg-amber-500 px-3 py-2 font-black text-black"
                    onClick={() => {
                      const p = live.analysis!.plan!;
                      const shift = staleWarning.current - p.entry;
                      setEntry((p.entry + shift).toFixed(dec));
                      setStopLoss((p.stopLoss + shift).toFixed(dec));
                      setTakeProfit((p.takeProfit + shift).toFixed(dec));
                      setServerChecks(null);
                      setStaleWarning(null);
                    }}
                  >
                    {id ? 'Sesuaikan entry' : 'Adjust entry'}
                  </button>
                  <button
                    type="button"
                    className="rounded-lg border border-amber-500/50 px-3 py-2 font-bold text-amber-700 dark:text-amber-300"
                    onClick={() => setStaleWarning(null)}
                  >
                    {id ? 'Tetap pakai rencana' : 'Keep plan'}
                  </button>
                </div>
              </div>
            )}
          </section>

          <section className={cardCls} aria-label={id ? 'Rencana manual' : 'Manual plan'}>
            <button
              type="button"
              aria-expanded={manualOpen}
              aria-controls="dt-manual-form"
              onClick={() => setManualOpenPersist(!manualOpen)}
              className="flex w-full items-center justify-between gap-3 text-left"
            >
              <span className="min-w-0">
                <span className="block text-sm font-black text-slate-900 dark:text-white">
                  {id ? 'Rencana manual' : 'Manual plan'}
                </span>
                <span className="block truncate text-[11px] text-slate-500 dark:text-slate-400">
                  {plan.entry > 0
                    ? `${symbol} ${side} · ${DAYTRADE_SETUPS.find((x) => x.id === setup)?.label} · entry ${fmt(plan.entry, dec)} · SL ${fmt(plan.stopLoss, dec)} · TP ${fmt(plan.takeProfit, dec)}${syncNote?.held && syncNote.symbol === symbol ? (id ? ' · ditahan' : ' · held') : ''}`
                    : syncNote && syncNote.symbol === symbol
                      ? `${symbol} ${side} · ${syncNote.label}`
                      : id
                        ? 'Setup ditentukan otomatis oleh Analisis Live'
                        : 'Setup is chosen automatically by Live Analysis'}
                  {' — '}
                  {manualOpen
                    ? id ? 'ketuk untuk menutup' : 'tap to close'
                    : id ? 'ketuk untuk membuka' : 'tap to open'}
                </span>
              </span>
              <ChevronDown
                className={`h-5 w-5 shrink-0 text-amber-500 transition-transform duration-300 ${manualOpen ? 'rotate-180' : ''}`}
                aria-hidden="true"
              />
            </button>
            <div
              id="dt-manual-form"
              className={`grid transition-[grid-template-rows] duration-300 ease-in-out ${manualOpen ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]'}`}
            >
              <div className={`min-h-0 overflow-hidden ${manualOpen ? 'visible' : 'invisible'}`}>
            {syncNote && syncNote.symbol === symbol && (
              <p className={`mt-3 rounded-xl border px-3 py-2 text-[11px] font-semibold ${syncNote.held ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'}`}>
                {syncNote.label}
                {syncNote.manualEdited
                  ? id ? ' · diubah manual dari hasil analisis' : ' · manually changed from the analysis'
                  : ''}
              </p>
            )}
            <div className="mb-3 mt-3 flex items-center justify-between">
              <div>
                <div className="text-base font-black text-slate-900 dark:text-white">
                  {symbol}{' '}
                  <span className={side === 'BUY' ? 'text-emerald-500' : 'text-rose-500'}>{side}</span>
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{priceNote}</div>
              </div>
              <div className="text-right">
                <div className="text-base font-black text-amber-500">
                  {String(preview.rewardRisk).replace('.', ',')}R
                </div>
                <div className="text-[10px] text-slate-500">reward:risk</div>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              {(['BUY', 'SELL'] as DayTradeSide[]).map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    setSide(s);
                    if (syncNote && syncNote.symbol === symbol) {
                      setSyncNote({ ...syncNote, manualEdited: true });
                    }
                    setServerChecks(null);
                    const e = Number(entry) || 0;
                    if (e > 0) {
                      const d = spec.priceMovedFloor * 5;
                      setStopLoss((s === 'BUY' ? e - d : e + d).toFixed(dec));
                      setTakeProfit((s === 'BUY' ? e + d * 1.5 : e - d * 1.5).toFixed(dec));
                    }
                  }}
                  className={`rounded-xl py-2.5 text-sm font-black ${
                    side === s
                      ? s === 'BUY'
                        ? 'bg-emerald-500 text-white'
                        : 'bg-rose-500 text-white'
                      : 'border border-slate-300 dark:border-slate-700 text-slate-500'
                  }`}
                >
                  {s}
                </button>
              ))}
            </div>

            <div className="mt-3 grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls} htmlFor="dt-setup">Setup</label>
                <select id="dt-setup" className={inputCls} value={setup} onChange={(e) => { setSetup(e.target.value as DayTradeSetup); if (syncNote && syncNote.symbol === symbol) setSyncNote({ ...syncNote, manualEdited: true }); setServerChecks(null); }}>
                  {DAYTRADE_SETUPS.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls} htmlFor="dt-session">{id ? 'Sesi' : 'Session'}</label>
                {spec.allDay ? (
                  <div className={inputCls} aria-label={id ? 'Sesi 24 jam' : '24-hour session'}>{id ? '24 jam (BTCUSD)' : '24 hours (BTCUSD)'}</div>
                ) : (
                  <select id="dt-session" className={inputCls} value={effectiveSession} onChange={(e) => setSession(e.target.value as DayTradeSession)}>
                    <option value="LONDON">London</option>
                    <option value="NEW_YORK">New York</option>
                  </select>
                )}
              </div>
              <div>
                <label className={labelCls} htmlFor="dt-entry">Entry</label>
                <input id="dt-entry" className={inputCls} inputMode="decimal" value={entry} onChange={(e) => { setEntry(e.target.value); setServerChecks(null); }} />
              </div>
              <div>
                <label className={labelCls} htmlFor="dt-flatby">Flat-by (WIB)</label>
                <input id="dt-flatby" className={inputCls} type="time" value={flatBy} onChange={(e) => setFlatBy(e.target.value)} />
              </div>
              <div>
                <label className={labelCls} htmlFor="dt-sl">Stop loss</label>
                <input id="dt-sl" className={inputCls} inputMode="decimal" value={stopLoss} onChange={(e) => { setStopLoss(e.target.value); setServerChecks(null); }} />
              </div>
              <div>
                <label className={labelCls} htmlFor="dt-tp">Take profit</label>
                <input id="dt-tp" className={inputCls} inputMode="decimal" value={takeProfit} onChange={(e) => { setTakeProfit(e.target.value); setServerChecks(null); }} />
              </div>
            </div>
            <div className="mt-3">
              <label className={labelCls} htmlFor="dt-reason">{id ? 'Alasan singkat' : 'Short reason'}</label>
              <input
                id="dt-reason"
                className={inputCls}
                maxLength={280}
                placeholder={id ? 'Contoh: breakout range London, tren H1 naik' : 'e.g. London range breakout, H1 uptrend'}
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
            </div>
              </div>
            </div>
          </section>

          <section className={cardCls}>
            <h3 className="mb-2 text-sm font-bold text-slate-900 dark:text-white">
              {id ? 'Ukuran posisi dari max loss' : 'Position size from max loss'}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls} htmlFor="dt-equity">{accountCtx.kind === 'real' ? (id ? `Ekuitas real (${accountSymbol})` : `Real equity (${accountSymbol})`) : accountCtx.kind === 'demo' ? (id ? `Ekuitas demo (${accountSymbol})` : `Demo equity (${accountSymbol})`) : (id ? `Ekuitas (${accountSymbol})` : `Equity (${accountSymbol})`)}</label>
                <input id="dt-equity" className={inputCls} inputMode="decimal" value={equity} onChange={(e) => { setEquity(e.target.value); setEquityEdited(true); setServerChecks(null); }} />
                {equityEdited ? (
                  <button type="button" className="mt-1 text-[11px] font-bold text-amber-600 dark:text-amber-400" onClick={() => { setEquity(String(Math.round(ctxEquity))); setEquityEdited(false); }}>
                    {id ? 'Diubah manual · pakai ekuitas akun lagi' : 'Edited manually · use account equity again'}
                  </button>
                ) : (
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {accountCtx.source === 'broker' ? (id ? 'Dari akun aktif terhubung' : 'From the connected active account') : accountCtx.source === 'internal-demo' ? (id ? 'Dari akun demo aplikasi' : 'From the app demo account') : (id ? 'Manual — belum terhubung' : 'Manual — not connected')}
                  </p>
                )}
              </div>
              <div>
                <span className={labelCls}>
                  {id ? 'Risiko per trade' : 'Risk per trade'}: {String(riskPct).replace('.', ',')}% · max {formatUsdInAccountMoney(preview.lot.maxLossUsd)}
                </span>
                <input
                  type="range"
                  min={0.1}
                  max={10}
                  step={0.1}
                  value={riskPct}
                  aria-label={id ? 'Risiko per trade persen' : 'Risk per trade percent'}
                  onChange={(e) => { setRiskPct(Number(e.target.value)); setServerChecks(null); }}
                  className="w-full accent-amber-500"
                />
                <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                  {id ? '0,1–10% · aman umumnya 0,5–2% (default 0,5%)' : '0.1–10% · safer range is usually 0.5–2% (default 0.5%)'}
                </p>
                {riskPct > 2 ? (
                  <p className="mt-2 rounded-xl border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-[11px] font-bold leading-relaxed text-rose-600 dark:text-rose-300">
                    {id
                      ? `⚠️ Risiko tinggi: satu SL menghapus ${String(riskPct).replace('.', ',')}% ekuitas (${formatUsdInAccountMoney(preview.lot.maxLossUsd)}). Risk gate tetap memeriksa batas gabungan, rugi harian, dan lot minimum.`
                      : `⚠️ High risk: one SL wipes out ${riskPct}% of equity. The risk gate still checks combined risk, daily loss, and minimum lot.`}
                  </p>
                ) : null}
              </div>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              {[
                ['LOT', preview.lot.lot.toFixed(2).replace('.', ',')],
                [id ? 'RISIKO AKTUAL' : 'ACTUAL RISK', formatUsdInAccountMoney(preview.lot.actualRiskUsd)],
                ['TARGET', formatUsdInAccountMoney(preview.lot.actualRiskUsd * preview.rewardRisk)],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F1521] px-2 py-2.5">
                  <div className="text-[9px] font-bold tracking-wide text-slate-500">{label}</div>
                  <div className="text-sm font-black text-slate-900 dark:text-white">{value}</div>
                </div>
              ))}
            </div>
            {preview.lot.belowMinimum ? (
              <p className="mt-3 rounded-xl border border-amber-500/50 bg-amber-500/10 px-3 py-2 text-[11px] font-semibold leading-relaxed text-amber-700 dark:text-amber-300">
                {id
                  ? `Lot 0,00: max loss ${formatUsdInAccountMoney(preview.lot.maxLossUsd)} belum cukup untuk lot minimum 0,01 yang berisiko ${formatUsdInAccountMoney(preview.lot.minLotRiskUsd)} pada jarak SL ini${preview.lot.requiredRiskPct !== null ? ` (butuh risiko ±${preview.lot.requiredRiskPct.toFixed(1).replace('.', ',')}% ekuitas)` : ''}. ${preview.lot.requiredRiskPct !== null && preview.lot.requiredRiskPct > 10 ? 'Bahkan risiko 10% belum cukup; perkecil jarak SL atau tambah ekuitas.' : 'Perkecil jarak SL atau naikkan risiko per trade dengan sadar risikonya.'}`
                  : `Lot 0.00: max loss is below the minimum-lot risk at this SL distance. Tighten the SL, add equity, or consciously raise risk per trade.`}
              </p>
            ) : null}
          </section>

          <section className={cardCls} aria-label="Risk gate">
            <div
              className={`mb-3 flex items-center justify-center gap-2 rounded-xl px-3 py-3 text-sm font-black ${
                verdict === 'PASS'
                  ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/40'
                  : 'bg-rose-500/10 text-rose-600 dark:text-rose-400 border border-rose-500/40'
              }`}
            >
              {verdict === 'PASS' ? <ShieldCheck className="h-5 w-5" /> : <ShieldX className="h-5 w-5" />}
              {verdict === 'PASS'
                ? id ? 'PASS — rencana boleh disimpan' : 'PASS — plan can be saved'
                : id ? 'BLOCK — perbaiki dulu alasannya di bawah' : 'BLOCK — fix the reasons below'}
            </div>
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {checks.map((c) => (
                <li key={c.id} className="flex items-start justify-between gap-3 py-2 text-xs">
                  <span>
                    <span className="font-semibold text-slate-800 dark:text-slate-100">{c.label}</span>
                    <span className="block text-slate-500 dark:text-slate-400">{c.detail}</span>
                  </span>
                  <span
                    className={`shrink-0 font-black ${
                      c.status === 'PASS'
                        ? 'text-emerald-500'
                        : c.status === 'BLOCK'
                          ? 'text-rose-500'
                          : 'text-amber-500'
                    }`}
                  >
                    {c.status}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
              {serverChecks
                ? id ? 'Verdict resmi dari server.' : 'Official verdict from the server.'
                : id ? 'Pratinjau di HP; verdict resmi dihitung server saat disimpan (termasuk berita & rugi harian).' : 'Preview on phone; the server computes the official verdict on save.'}
            </p>
            <button
              type="button"
              disabled={saving}
              onClick={() => void savePlan()}
              className="mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-3.5 text-sm font-black text-black transition-colors hover:bg-amber-400 disabled:opacity-50"
            >
              <Save className="h-4 w-4" aria-hidden="true" />
              {saving
                ? id ? 'Menyimpan...' : 'Saving...'
                : id ? 'Simpan rencana ke jurnal' : 'Save plan to journal'}
            </button>
            <p className="mt-3 text-center text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
              {id
                ? 'Rencana tersimpan bisa dieksekusi di akun demo/real Exness dari tab Jurnal (Advanced & Pro, satu rencana satu approval; real wajib centang persetujuan risiko). Bukan saran investasi. Demo dulu, paham dulu, baru real.'
                : 'Saved plans can be executed on an Exness demo/real account from the Journal tab (Advanced & Pro, one approval per plan; real requires a risk-consent checkbox). Not investment advice.'}
            </p>
          </section>
        </>
      )}

      {tab === 'timemachine' && (
        <section className={cardCls}>
          <div className="mb-1 flex items-center gap-2">
            <Hourglass className="h-5 w-5 text-amber-500" aria-hidden="true" />
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">Mira Time Machine</h3>
            <HelpTip topic={HELP_TOPICS.timemachine} />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {id
              ? `Replay rencana ${symbol} ${side} ${fmt(plan.entry, dec)} (SL ${fmt(plan.stopLoss, dec)} · TP ${fmt(plan.takeProfit, dec)}) sebanyak 10.000 kali dari candle M5 ${spec.allDay ? '24 jam sampai flat-by' : `sesi ${effectiveSession === 'LONDON' ? 'London' : 'New York'}`}.`
              : `Replay the ${side} plan 10,000 times from M5 session candles.`}
          </p>
          {!canDayTradePremium ? (
            <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-center">
              <Lock className="mx-auto mb-2 h-6 w-6 text-amber-500" aria-hidden="true" />
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {id ? 'Paket Advanced & Pro' : 'Advanced & Pro plans'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {id
                  ? 'Upgrade ke Advanced untuk membuka Time Machine. Analisis Live, rencana, risk gate, dan jurnal tetap terbuka untuk semua paket.'
                  : 'Upgrade to Advanced to unlock Time Machine. Live analysis, plan, risk gate and journal stay open to all plans.'}
              </p>
              <button
                type="button"
                onClick={onOpenPlans}
                className="mt-3 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-black text-black"
              >
                {id ? 'Lihat paket' : 'See plans'}
              </button>
            </div>
          ) : (
            <>
              <button
                type="button"
                disabled={tmLoading}
                onClick={() => void runTimeMachine()}
                className="mt-4 w-full rounded-xl bg-amber-500 py-3.5 text-sm font-black text-black transition-colors hover:bg-amber-400 disabled:opacity-50"
              >
                {tmLoading
                  ? id ? 'Me-replay 10.000 kali...' : 'Replaying 10,000 times...'
                  : id ? 'Jalankan Time Machine' : 'Run Time Machine'}
              </button>
              {tm?.error && (
                <p className="mt-3 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs font-semibold text-rose-600 dark:text-rose-400">
                  {tm.error}
                </p>
              )}
              {tm?.result && renderTmResult()}
            </>
          )}
        </section>
      )}

      {tab === 'jurnal' && (
        <>
          <section className={cardCls}>
            <h3 className="mb-2 text-sm font-bold text-slate-900 dark:text-white">
              {id ? 'Ringkasan per setup' : 'Summary by setup'}
            </h3>
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {(journal?.summary || []).map((s) => (
                <li key={s.setup} className="flex items-center justify-between gap-3 py-2 text-xs">
                  <span className="font-semibold text-slate-800 dark:text-slate-100">{s.label}</span>
                  <span className="text-right text-slate-500 dark:text-slate-400">
                    {s.plans} {id ? 'rencana' : 'plans'} · {s.finished} {id ? 'selesai' : 'finished'}
                    {s.winratePct !== null && ` · WR ${String(s.winratePct).replace('.', ',')}%`}
                    {s.avgR !== null && ` · ${s.avgR >= 0 ? '+' : ''}${String(s.avgR).replace('.', ',')}R`}
                  </span>
                </li>
              ))}
            </ul>
            <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
              {id
                ? 'Angka selalu tampil dengan jumlah sampelnya. Sampel kecil bukan bukti keunggulan.'
                : 'Numbers always show their sample size. Small samples prove nothing.'}
            </p>
          </section>

          <section className={cardCls}>
            <h3 className="mb-2 text-sm font-bold text-slate-900 dark:text-white">
              {id ? 'Rencana tersimpan' : 'Saved plans'}
            </h3>
            {!journal?.entries.length && (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {id ? 'Belum ada rencana. Buat rencana pertama di tab Rencana.' : 'No plans yet.'}
              </p>
            )}
            <ul className="divide-y divide-slate-200 dark:divide-slate-800">
              {(journal?.entries || []).map((e) => (
                <li key={e.id} className="py-3 text-xs">
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-bold text-slate-900 dark:text-white">
                      <span className={e.side === 'BUY' ? 'text-emerald-500' : 'text-rose-500'}>{e.side}</span>{' '}
                      {e.symbol || 'XAUUSD'} {fmt(e.entry, dayTradeSymbolSpec(e.symbol).decimals)} · lot {e.lot.toFixed(2).replace('.', ',')}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                        e.status === 'lewati'
                          ? 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
                          : e.verdict === 'PASS'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {journalStatusLabel(e, id)}
                    </span>
                    {canDeleteDayTradeEntry(e) && (
                      <button
                        type="button"
                        aria-label={id ? `Hapus rencana ${e.side} ${fmt(e.entry, dayTradeSymbolSpec(e.symbol).decimals)}` : `Delete ${e.side} plan`}
                        title={id ? 'Hapus rencana dilewati/BLOCK' : 'Delete skipped/blocked plan'}
                        onClick={() => setDeleteTarget(e)}
                        className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-rose-500/40 text-rose-500"
                      >
                        <Trash2 className="h-4 w-4" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                  <div className="mt-1 text-slate-500 dark:text-slate-400">
                    {DAYTRADE_SETUPS.find((s) => s.id === e.setup)?.label} · SL {fmt(e.stopLoss, dayTradeSymbolSpec(e.symbol).decimals)} · TP{' '}
                    {fmt(e.takeProfit, dayTradeSymbolSpec(e.symbol).decimals)} · {String(e.rewardRisk).replace('.', ',')}R · max{' '}
                    {formatUsdInAccountMoney(e.maxLossUsd)} · {e.dayKey}
                    {e.resultR !== null && ` · hasil ${e.resultR >= 0 ? '+' : ''}${String(e.resultR).replace('.', ',')}R`}
                    {e.accountKind && ` · ${id ? 'konteks' : 'context'} ${e.accountKind} · ${id ? 'ekuitas' : 'equity'} ${formatUsdInAccountMoney(e.equityUsd)}`}
                  </div>
                  {e.blockReason && <div className="mt-1 text-rose-500">{e.blockReason}</div>}
                  {e.execution?.state === 'tereksekusi' && (
                    <div className="mt-1 text-emerald-600 dark:text-emerald-400">
                      {id
                        ? `Dieksekusi akun ${e.execution.accountKind === 'real' ? 'real' : 'demo'}`
                        : `Executed on ${e.execution.accountKind === 'real' ? 'real' : 'demo'} account`}
                      {e.execution.executedAtMs
                        ? ` · ${new Date(e.execution.executedAtMs).toLocaleString(getDisplayLocale(), { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} WIB`
                        : ''}
                      {e.execution.fillPrice ? ` · ${id ? 'terisi' : 'filled'} ${fmt(e.execution.fillPrice, dayTradeSymbolSpec(e.symbol).decimals)}` : ''}
                      {e.execution.ticket ? ` · ticket ${e.execution.ticket}` : ''}
                      {e.execution.waStatus
                        ? ` · WhatsApp: ${e.execution.waStatus === 'SENT' ? (id ? 'terkirim ke grup Anda' : 'sent to your group') : e.execution.waStatus === 'QUEUED' ? (id ? 'antre terkirim' : 'queued') : e.execution.waStatus === 'SKIPPED_NO_GROUP' ? (id ? 'belum terkirim (grup belum dipilih)' : 'not sent (no group chosen)') : e.execution.waStatus === 'SKIPPED_PREF' ? (id ? 'tidak dikirim (notifikasi mati)' : 'not sent (notifications off)') : (id ? 'gagal terkirim' : 'send failed')}`
                        : ''}
                      {e.execution.waError ? ` (${e.execution.waError})` : ''}
                    </div>
                  )}
                  {e.execution?.outcomeNote && (
                    <div className="mt-1 text-amber-600 dark:text-amber-400">{e.execution.outcomeNote}</div>
                  )}
                  {(e.execution?.state === 'gagal' || e.execution?.state === 'perlu_cek_manual') && e.execution.error && (
                    <div className="mt-1 text-rose-500">{e.execution.error}</div>
                  )}
                  {canExecuteDayTradeEntry(e) &&
                    (canDayTradePremium ? (
                      <button
                        type="button"
                        onClick={() => {
                          setExecuteKind(defaultDayTradeExecuteKind(e, accountCtx.kind));
                          setRiskConsent(false);
                          setExecuteTarget(e);
                        }}
                        className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl bg-amber-500 py-2.5 text-xs font-black text-black transition-colors hover:bg-amber-400"
                      >
                        <Zap className="h-4 w-4" aria-hidden="true" />
                        {e.execution?.state === 'gagal'
                          ? id ? 'Coba eksekusi lagi' : 'Retry execution'
                          : id ? 'Eksekusi demo/real' : 'Execute demo/real'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={onOpenPlans}
                        className="mt-2 flex w-full items-center justify-center gap-2 rounded-xl border border-amber-500/50 py-2.5 text-xs font-black text-amber-600 dark:text-amber-400"
                      >
                        <Lock className="h-4 w-4" aria-hidden="true" />
                        {id ? 'Eksekusi Advanced & Pro — Lihat paket' : 'Execution is Advanced & Pro — See plans'}
                      </button>
                    ))}
                  {e.status === 'rencana' && e.verdict === 'PASS' && (
                    <div className="mt-2 flex items-center gap-2">
                      <input
                        className="w-24 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1521] px-2 py-1.5 text-xs font-mono-num"
                        inputMode="decimal"
                        placeholder={id ? 'Hasil R' : 'Result R'}
                        aria-label={id ? 'Hasil dalam R' : 'Result in R'}
                        value={resultInputs[e.id] || ''}
                        onChange={(ev) =>
                          setResultInputs((prev) => ({ ...prev, [e.id]: ev.target.value }))
                        }
                      />
                      <button
                        type="button"
                        onClick={() => void updateEntry(e.id, 'selesai')}
                        className="rounded-lg bg-amber-500 px-3 py-1.5 text-xs font-black text-black"
                      >
                        {id ? 'Selesai' : 'Done'}
                      </button>
                      {(!e.execution || e.execution.state === 'gagal') && (
                      <button
                        type="button"
                        onClick={() => void updateEntry(e.id, 'lewati')}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-500"
                      >
                        {id ? 'Lewati' : 'Skip'}
                      </button>
                      )}
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}

      {executeTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={id ? 'Konfirmasi eksekusi DayTrade' : 'Confirm DayTrade execution'}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white p-4 shadow-2xl dark:bg-[#111827] sm:rounded-3xl">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                {id ? 'Eksekusi rencana ini?' : 'Execute this plan?'}
              </h3>
              <span
                className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                  executeKind === 'real'
                    ? 'bg-rose-600 text-white'
                    : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                }`}
              >
                {executeKind === 'real'
                  ? id ? 'AKUN REAL — uang asli' : 'REAL ACCOUNT — real money'
                  : 'AKUN DEMO'}
              </span>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2" role="radiogroup" aria-label={id ? 'Akun tujuan' : 'Target account'}>
              {(['demo', 'real'] as const).map((kind) => (
                <button
                  key={kind}
                  type="button"
                  role="radio"
                  aria-checked={executeKind === kind}
                  disabled={executing}
                  onClick={() => {
                    setExecuteKind(kind);
                    setRiskConsent(false);
                  }}
                  className={`rounded-xl border py-2.5 text-sm font-black disabled:opacity-50 ${
                    executeKind === kind
                      ? kind === 'real'
                        ? 'border-rose-600 bg-rose-600 text-white'
                        : 'border-amber-500 bg-amber-500 text-black'
                      : 'border-slate-300 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                  }`}
                >
                  {kind === 'demo' ? 'Demo' : 'Real'}
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <b className={executeTarget.side === 'BUY' ? 'text-emerald-500' : 'text-rose-500'}>
                {executeTarget.side} {executeTarget.symbol || 'XAUUSD'}
              </b>{' '}
              · {DAYTRADE_SETUPS.find((x) => x.id === executeTarget.setup)?.label} · sesi{' '}
              {executeTarget.session === 'ALL_DAY' ? '24 jam' : executeTarget.session === 'LONDON' ? 'London' : 'New York'}
              <br />
              Entry acuan {fmt(executeTarget.entry, dayTradeSymbolSpec(executeTarget.symbol).decimals)} · SL {fmt(executeTarget.stopLoss, dayTradeSymbolSpec(executeTarget.symbol).decimals)} · TP{' '}
              {fmt(executeTarget.takeProfit, dayTradeSymbolSpec(executeTarget.symbol).decimals)}
              <br />
              Lot {executeTarget.lot.toFixed(2).replace('.', ',')} · max rugi{' '}
              {formatUsdInAccountMoney(executeTarget.maxLossUsd)} (
              {String(executeTarget.riskPct).replace('.', ',')}%{' '}
              {id ? 'ekuitas rencana' : 'plan equity'}) · reward:risk{' '}
              {String(executeTarget.rewardRisk).replace('.', ',')}R
              {executeTarget.timeMachineVerdict && (
                <>
                  <br />
                  Time Machine: {executeTarget.timeMachineVerdict}
                </>
              )}
            </p>
            {executeKind === 'real' ? (
              <>
                <p className="mt-2 rounded-xl border border-rose-500/50 bg-rose-500/10 p-3 text-xs font-semibold leading-relaxed text-rose-700 dark:text-rose-300">
                  {id
                    ? 'Order market dikirim ke akun REAL Exness Anda yang terhubung — uang asli, bisa rugi sampai max loss di atas (slippage bisa lebih). Server memeriksa ulang risk gate, harga segar, dan klasifikasi akun Standard real; akun demo/Cent/tak terverifikasi ditolak. Satu rencana hanya dieksekusi sekali. Bila jalur real TickerAll masih terhalang paket Free, order tidak terkirim dan alasannya ditampilkan jujur. Bukan saran investasi dan bukan janji profit.'
                    : 'A market order is sent to your connected REAL Exness account — real money, you can lose up to the max loss above (slippage may exceed it). The server re-checks the risk gate, fresh price, and verified Standard real classification. Not investment advice.'}
                </p>
                <label className="mt-3 flex items-start gap-2 text-xs font-semibold leading-relaxed text-slate-700 dark:text-slate-200">
                  <input
                    type="checkbox"
                    checked={riskConsent}
                    disabled={executing}
                    onChange={(ev) => setRiskConsent(ev.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0 accent-rose-600"
                  />
                  <span>
                    {id
                      ? 'Saya paham ini uang asli dan bisa rugi sampai max loss'
                      : 'I understand this is real money and I can lose up to the max loss'}
                  </span>
                </label>
              </>
            ) : (
              <p className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs font-semibold leading-relaxed text-amber-700 dark:text-amber-300">
                {id
                  ? 'Order market dikirim ke akun demo Exness Anda yang terhubung, hanya sesudah ketukan konfirmasi ini. Server memeriksa ulang risk gate, harga, dan pagar akun demo. Satu rencana hanya dieksekusi sekali. Edukasi dan demo, bukan saran investasi.'
                  : 'A market order is sent to your connected Exness demo account only after this confirmation tap. The server re-checks the risk gate, price, and demo-account guard.'}
              </p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={executing || (executeKind === 'real' && !riskConsent)}
                onClick={() => void executeEntry()}
                className={`rounded-xl py-3 text-sm font-black disabled:opacity-50 ${
                  executeKind === 'real' ? 'bg-rose-600 text-white' : 'bg-amber-500 text-black'
                }`}
              >
                {executing
                  ? id ? `Mengirim ke akun ${executeKind}...` : `Sending to ${executeKind} account...`
                  : executeKind === 'real'
                    ? id ? 'Ya, eksekusi REAL' : 'Yes, execute REAL'
                    : id ? 'Ya, eksekusi demo' : 'Yes, execute demo'}
              </button>
              <button
                type="button"
                disabled={executing}
                onClick={() => setExecuteTarget(null)}
                className="rounded-xl border border-slate-300 py-3 text-sm font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200 disabled:opacity-50"
              >
                {id ? 'Batal' : 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={id ? 'Konfirmasi hapus rencana' : 'Confirm plan deletion'}
        >
          <div className="w-full max-w-md rounded-t-3xl bg-white p-4 shadow-2xl dark:bg-[#111827] sm:rounded-3xl">
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              {id ? 'Hapus rencana ini?' : 'Delete this plan?'}
            </h3>
            <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
              <b className={deleteTarget.side === 'BUY' ? 'text-emerald-500' : 'text-rose-500'}>
                {deleteTarget.side}
              </b>{' '}
              {deleteTarget.symbol || 'XAUUSD'} {fmt(deleteTarget.entry, dayTradeSymbolSpec(deleteTarget.symbol).decimals)} ·{' '}
              {DAYTRADE_SETUPS.find((x) => x.id === deleteTarget.setup)?.label} · SL{' '}
              {fmt(deleteTarget.stopLoss, dayTradeSymbolSpec(deleteTarget.symbol).decimals)} · TP {fmt(deleteTarget.takeProfit, dayTradeSymbolSpec(deleteTarget.symbol).decimals)} ·{' '}
              {journalStatusLabel(deleteTarget, id)} · {deleteTarget.dayKey}
            </p>
            <p className="mt-2 text-xs leading-relaxed text-slate-500 dark:text-slate-400">
              {id
                ? 'Rencana dilewati/BLOCK terhapus permanen dari jurnal dan ringkasan. Rencana PASS yang diambil dan yang selesai tidak bisa dihapus, demi integritas jurnal.'
                : 'Skipped/blocked plans are permanently removed from the journal and summary. Taken PASS and finished plans cannot be deleted.'}
            </p>
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={deleting}
                onClick={() => void deleteEntry()}
                className="rounded-xl bg-rose-500 py-3 text-sm font-black text-white disabled:opacity-50"
              >
                {deleting ? (id ? 'Menghapus...' : 'Deleting...') : id ? 'Ya, hapus' : 'Yes, delete'}
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
                className="rounded-xl border border-slate-300 py-3 text-sm font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200 disabled:opacity-50"
              >
                {id ? 'Batal' : 'Cancel'}
              </button>
            </div>
          </div>
        </div>
      )}

      {tmPopup && (
        <div
          className="fixed inset-0 z-50 flex items-end justify-center bg-black/60 p-0 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={id ? 'Hasil Time Machine otomatis' : 'Automatic Time Machine result'}
        >
          <div className="max-h-[92vh] w-full max-w-lg overflow-y-auto rounded-t-3xl bg-white p-4 shadow-2xl dark:bg-[#111827] sm:rounded-3xl">
            <div className="mb-1 flex items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-sm font-black text-slate-900 dark:text-white">
                <Hourglass className="h-5 w-5 text-amber-500" aria-hidden="true" />
                {id ? 'Analisis lolos — Time Machine' : 'Analysis passed — Time Machine'}
              </h3>
              <span className={`rounded-full px-2 py-0.5 text-[10px] font-black ${accountCtx.kind === 'real' ? 'bg-rose-600 text-white' : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'}`}>
                {accountCtx.kind === 'real' ? 'AKUN REAL' : 'AKUN DEMO'}
              </span>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              {side} {symbol} · Entry {fmt(plan.entry, dec)} · SL {fmt(plan.stopLoss, dec)} · TP {fmt(plan.takeProfit, dec)}
            </p>

            {tmPopup.status === 'loading' && (
              <p className="py-8 text-center text-sm font-semibold text-slate-600 dark:text-slate-300">
                {id ? 'Me-replay rencana 10.000 kali...' : 'Replaying the plan 10,000 times...'}
              </p>
            )}
            {tmPopup.status === 'locked' && (
              <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-center">
                <Lock className="mx-auto mb-2 h-6 w-6 text-amber-500" aria-hidden="true" />
                <p className="text-sm font-bold text-slate-900 dark:text-white">
                  {id ? 'Time Machine paket Advanced & Pro' : 'Time Machine is Advanced & Pro'}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {id
                    ? 'Analisis dan rencana Anda tetap lolos dan bisa disimpan. Upgrade ke Advanced untuk membuka replay 10.000 kali.'
                    : 'Your analysis and plan still passed and can be saved. Upgrade to Advanced to unlock the 10,000-replay test.'}
                </p>
                <button
                  type="button"
                  onClick={onOpenPlans}
                  className="mt-3 rounded-xl bg-amber-500 px-4 py-2.5 text-sm font-black text-black"
                >
                  {id ? 'Lihat paket Advanced' : 'See Advanced plan'}
                </button>
              </div>
            )}
            {tmPopup.status === 'error' && (
              <p className="mt-4 rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs font-semibold text-rose-600 dark:text-rose-400">
                {id ? 'Time Machine gagal: ' : 'Time Machine failed: '}
                {tmPopup.error}{' '}
                {id
                  ? 'Rencana tetap bisa disimpan ke jurnal.'
                  : 'You can still save the plan to the journal.'}
              </p>
            )}
            {tmPopup.status === 'done' && tm?.result && renderTmResult()}

            {staleWarning && (
              <p className="mt-3 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs font-semibold text-amber-700 dark:text-amber-300">
                {id
                  ? `Harga bergerak ke ${fmt(staleWarning.current, dec)} sejak analisis. Simpan ditahan sampai entry disesuaikan atau rencana ditegaskan di kartu.`
                  : `Price moved to ${fmt(staleWarning.current, dec)} since the analysis. Saving is held until you adjust or confirm in the plan card.`}
              </p>
            )}

            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={saving || tmPopup.status === 'loading'}
                onClick={async () => {
                  if (await savePlan()) setTmPopup(null);
                }}
                className="rounded-xl bg-amber-500 py-3.5 text-sm font-black text-black transition-colors hover:bg-amber-400 disabled:opacity-50"
              >
                {saving
                  ? id ? 'Menyimpan...' : 'Saving...'
                  : id ? 'Simpan rencana ke jurnal' : 'Save plan to journal'}
              </button>
              <button
                type="button"
                onClick={() => setTmPopup(null)}
                className="rounded-xl border border-slate-300 py-3.5 text-sm font-bold text-slate-700 dark:border-slate-700 dark:text-slate-200"
              >
                {id ? 'Tidak / Lewati' : 'No / Skip'}
              </button>
            </div>
            <p className="mt-2 text-center text-[11px] text-slate-500 dark:text-slate-400">
              {id
                ? 'Lewati tidak menghapus rencana; tetap bisa diedit dan disimpan manual dari kartu.'
                : 'Skipping keeps the plan editable and savable from the card.'}
            </p>
          </div>
        </div>
      )}
    </div>
  );
};
