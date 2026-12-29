// Mira DayTrade Sprint 1 + 2: kartu rencana XAUUSD, lot dari max loss,
// risk gate PASS/BLOCK, jurnal, dan Time Machine khusus Pro.
// Edukasi + demo: layar ini tidak mengeksekusi order apa pun.

import React from 'react';
import { Hourglass, Lock, Play, RefreshCw, Save, ShieldCheck, ShieldX, SkipForward, X } from 'lucide-react';
import type { LiveAnalysis } from '../engine/daytradeAnalysis';
import type { DayTradeCandle } from '../engine/daytrade';
import {
  DAYTRADE_SETUPS,
  evaluateDayTradeRisk,
  isDayTradeSessionOpen,
  jakartaDayKey,
  openRiskFromPositions,
  type DayTradeJournalEntry,
  type DayTradePlanInput,
  type DayTradeSession,
  type DayTradeSetup,
  type DayTradeSetupSummary,
  type DayTradeSide,
  type RiskCheck,
  type TimeMachineResult,
} from '../engine/daytrade';
import type { Language, OpenPosition } from '../types/trading';
import { HelpTip } from './HelpTip';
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
const LIVE_STAGE_MS: Record<LiveMode, [number, number, number]> = {
  live: [3500, 3500, 3000],
  cepat: [1000, 1000, 1000],
  langsung: [0, 0, 0],
};

interface TimeMachineResponse {
  ok: boolean;
  result?: TimeMachineResult;
  sourceLabel?: string;
  disclaimer?: string;
  candleCoverage?: { candles: number; fromMs: number; toMs: number; source: string };
  error?: string;
}

const fmt = (v: number) =>
  v.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtDate = (ms: number) =>
  ms
    ? new Date(ms).toLocaleDateString('id-ID', {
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

export const DayTradeView: React.FC<{
  language: Language;
  demoEquityUsd: number;
  isPro: boolean;
  spreadPoints: number | null;
  openPositions: OpenPosition[];
  getIdToken: () => Promise<string>;
  onOpenPlans: () => void;
  showToast: (msg: string) => void;
}> = ({ language, demoEquityUsd, isPro, spreadPoints, openPositions, getIdToken, onOpenPlans, showToast }) => {
  const id = language === 'id';
  const [tab, setTab] = React.useState<'rencana' | 'timemachine' | 'jurnal'>('rencana');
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
  const [equity, setEquity] = React.useState(() => String(Math.round(demoEquityUsd) || 10000));
  const [riskPct, setRiskPct] = React.useState(0.5);
  const [priceNote, setPriceNote] = React.useState('');
  const [journal, setJournal] = React.useState<JournalResponse | null>(null);
  const [serverChecks, setServerChecks] = React.useState<RiskCheck[] | null>(null);
  const [saving, setSaving] = React.useState(false);
  const [tmLoading, setTmLoading] = React.useState(false);
  const [tm, setTm] = React.useState<TimeMachineResponse | null>(null);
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
  const [staleWarning, setStaleWarning] = React.useState<{ current: number } | null>(null);
  const liveTimers = React.useRef<number[]>([]);

  const clearLiveTimers = React.useCallback(() => {
    liveTimers.current.forEach((t) => window.clearTimeout(t));
    liveTimers.current = [];
  }, []);
  React.useEffect(() => clearLiveTimers, [clearLiveTimers]);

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
      const res = await fetch('/api/market/candles?symbol=XAUUSD&timeframe=M5&limit=50');
      const data = await res.json();
      const candles = Array.isArray(data?.candles) ? data.candles : [];
      const last = candles[candles.length - 1];
      if (last?.close > 0) {
        const e = Number(last.close);
        setEntry((prev) => prev || e.toFixed(2));
        setStopLoss((prev) => prev || (e - 5).toFixed(2));
        setTakeProfit((prev) => prev || (e + 7.5).toFixed(2));
        setPriceNote(
          id
            ? `Harga acuan XAUUSD ${fmt(e)} (${data.source || 'pasar'}). Sesuaikan dengan rencana Anda.`
            : `XAUUSD reference ${fmt(e)} (${data.source || 'market'}). Adjust to your plan.`
        );
      }
    } catch {
      setPriceNote(id ? 'Harga acuan gagal dimuat; isi entry manual.' : 'Reference price failed; enter manually.');
    }
  }, [id]);

  React.useEffect(() => {
    void loadJournal();
    void loadPrice();
  }, [loadJournal, loadPrice]);

  const plan: DayTradePlanInput = {
    side,
    setup,
    session,
    entry: Number(entry) || 0,
    stopLoss: Number(stopLoss) || 0,
    takeProfit: Number(takeProfit) || 0,
    flatByMs: jakartaTimeToMs(flatBy),
    reason,
  };
  const equityUsd = Number(equity) || 0;
  const todayKey = jakartaDayKey(Date.now());
  const passToday = (journal?.entries || []).filter(
    (e) => e.dayKey === todayKey && e.verdict === 'PASS'
  );
  const openRisk = openRiskFromPositions(openPositions);
  const preview = evaluateDayTradeRisk(plan, {
    equityUsd,
    riskPct,
    plansToday: passToday.length,
    planSidesToday: passToday.map((e) => e.side),
    dailyLossUsd: 0,
    dailyLossLimitUsd: equityUsd * 0.03,
    openRiskUsd: openRisk.openRiskUsd,
    openPositionsWithoutSl: openRisk.withoutSl,
    accountRiskLimitPct: 3,
    nowMs: Date.now(),
    sessionOpen: isDayTradeSessionOpen(session, Date.now()),
    spreadPoints,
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

  const savePlan = async () => {
    if (staleWarning) {
      showToast(
        id
          ? 'Harga sudah bergerak jauh sejak analisis. Sesuaikan entry atau tegaskan tetap pakai rencana dulu.'
          : 'Price moved since the analysis. Adjust the entry or confirm keeping the plan first.'
      );
      return;
    }
    setSaving(true);
    try {
      const data: JournalResponse = await authedFetch('/api/daytrade/plans', {
        method: 'POST',
        body: JSON.stringify({
          clientId: crypto.randomUUID(),
          plan,
          equityUsd,
          riskPct,
          dailyLossLimitUsd: equityUsd * 0.03,
          accountRiskLimitPct: 3,
          spreadPoints,
          brokerOpenRiskUsd: brokerRisk.openRiskUsd,
          brokerPositionsWithoutSl: brokerRisk.withoutSl,
        }),
      });
      setJournal(data);
      setServerChecks(data.checks || null);
      showToast(
        data.verdict === 'PASS'
          ? id
            ? 'Rencana lolos risk gate dan tersimpan di jurnal demo.'
            : 'Plan passed the risk gate and was saved to the demo journal.'
          : id
            ? `Rencana ditahan risk gate: ${data.blockReason || ''}`
            : `Plan blocked by risk gate: ${data.blockReason || ''}`
      );
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Gagal menyimpan rencana.');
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
          spreadUsd: spreadPoints ? spreadPoints * 0.01 : 0.3,
        }),
      });
      setTm(data);
    } catch (err) {
      setTm({ ok: false, error: err instanceof Error ? err.message : 'Time Machine gagal.' });
    } finally {
      setTmLoading(false);
    }
  };

  const finishLive = React.useCallback(
    (data: AnalyzeResponse) => {
      clearLiveTimers();
      setLiveStage(3);
      setLiveProgress(1);
      setLivePhase('done');
      const a = data.analysis;
      if (a?.plan) {
        setSide(a.plan.side);
        setSetup(a.plan.setup);
        setSession(a.plan.session);
        setEntry(a.plan.entry.toFixed(2));
        setStopLoss(a.plan.stopLoss.toFixed(2));
        setTakeProfit(a.plan.takeProfit.toFixed(2));
        setReason(a.plan.reason || '');
        setFlatBy(
          new Intl.DateTimeFormat('en-GB', {
            timeZone: 'Asia/Jakarta',
            hour: '2-digit',
            minute: '2-digit',
            hour12: false,
          }).format(new Date(a.plan.flatByMs))
        );
        setServerChecks(null);
        // Validasi ulang harga: animasi butuh waktu, pasar bisa bergerak.
        void (async () => {
          try {
            const res = await fetch('/api/market/candles?symbol=XAUUSD&timeframe=M5&limit=50');
            const json = await res.json();
            const candles = Array.isArray(json?.candles) ? json.candles : [];
            const current = Number(candles[candles.length - 1]?.close);
            const dist = Math.abs(a.plan!.entry - a.plan!.stopLoss);
            if (current > 0 && Math.abs(current - a.plan!.entry) > Math.max(1, dist * 0.5)) {
              setStaleWarning({ current });
            }
          } catch {
            // Gagal cek harga bukan alasan mengarang; jam data tetap tampil.
          }
        })();
      }
    },
    [clearLiveTimers]
  );

  const runLiveAnalysis = async () => {
    clearLiveTimers();
    setLivePhase('loading');
    setLiveError('');
    setStaleWarning(null);
    setLive(null);
    setLiveStage(0);
    setLiveProgress(0);
    try {
      const data: AnalyzeResponse = await authedFetch('/api/daytrade/analyze', {
        method: 'POST',
        body: JSON.stringify({ session, spreadPoints }),
      });
      setLive(data);
      const durations = LIVE_STAGE_MS[liveMode];
      if (liveMode === 'langsung') {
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
              if (p < 1) liveTimers.current.push(window.setTimeout(tick, 90));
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

  const inputCls =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0F1521] px-3 py-2.5 text-sm font-mono-num text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-amber-500/60';
  const labelCls = 'block text-[11px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400 mb-1';
  const cardCls =
    'rounded-2xl border border-amber-500/20 bg-white dark:bg-[#111827] p-4 shadow-sm';

  const fan = tm?.result?.fan || [];
  const fanPath = (idx: number) => {
    if (!fan.length) return '';
    const all = fan.flat();
    const min = Math.min(...all, plan.stopLoss);
    const max = Math.max(...all, plan.takeProfit);
    const y = (v: number) => 150 - ((v - min) / Math.max(1, max - min)) * 140;
    return fan.map((f, i) => `${(i / Math.max(1, fan.length - 1)) * 340},${y(f[idx])}`).join(' ');
  };
  const fanBand = (lo: number, hi: number) => {
    if (!fan.length) return '';
    const all = fan.flat();
    const min = Math.min(...all, plan.stopLoss);
    const max = Math.max(...all, plan.takeProfit);
    const y = (v: number) => 150 - ((v - min) / Math.max(1, max - min)) * 140;
    const top = fan.map((f, i) => `${(i / Math.max(1, fan.length - 1)) * 340},${y(f[hi])}`);
    const bot = fan
      .map((f, i) => `${(i / Math.max(1, fan.length - 1)) * 340},${y(f[lo])}`)
      .reverse();
    return [...top, ...bot].join(' ');
  };

  return (
    <div className="mx-auto w-full max-w-2xl space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-lg font-bold text-slate-900 dark:text-white">
          Mira <span className="text-amber-500">DayTrade</span>
          <span className="ml-2 rounded-full bg-amber-500 px-2 py-0.5 align-middle text-[10px] font-black text-black">
            AKUN DEMO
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
            {key === 'timemachine' && <span className="ml-1 text-[9px] font-black">PRO</span>}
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
                ? 'Mira membaca chart, menggambar trendline/Fibonacci/pola dari aturan terukur, lalu menyusun rencana otomatis. Tetap bisa diedit manual.'
                : 'Mira reads the chart, draws measured trendline/Fibonacci/pattern, then drafts the plan. Still editable.'}
            </p>
            <div className="mt-3 grid grid-cols-3 gap-2" role="group" aria-label={id ? 'Mode animasi' : 'Animation mode'}>
              {(
                [
                  ['live', 'Live ±10 dtk'],
                  ['cepat', 'Cepat ±3 dtk'],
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
            <p aria-live="polite" className="mt-2 min-h-4 text-center text-xs font-semibold text-slate-600 dark:text-slate-300">
              {livePhase === 'loading' && (id ? 'Mira mengambil candle M5 terbaru...' : 'Fetching latest M5 candles...')}
              {livePhase === 'animating' &&
                (liveStage <= 1
                  ? id ? 'Tahap 1/3 — Mira membaca chart...' : 'Stage 1/3 — reading the chart...'
                  : liveStage === 2
                    ? id ? 'Tahap 2/3 — menggambar trendline, Fibonacci, pola...' : 'Stage 2/3 — drawing analysis...'
                    : id ? 'Tahap 3/3 — menyusun rencana...' : 'Stage 3/3 — drafting the plan...')}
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
              const all = live.candles || [];
              const view = all.slice(-72);
              const offset = all.length - view.length;
              const visibleCount =
                liveStage <= 1 && livePhase === 'animating'
                  ? Math.max(4, Math.floor(view.length * liveProgress))
                  : view.length;
              const shown = view.slice(0, visibleCount);
              const levels = [
                ...shown.flatMap((c) => [c.high, c.low]),
                ...(liveStage >= 2 && a.support ? [a.support] : []),
                ...(liveStage >= 2 && a.resistance ? [a.resistance] : []),
                ...(liveStage >= 3 && a.plan ? [a.plan.entry, a.plan.stopLoss, a.plan.takeProfit] : []),
              ];
              const min = Math.min(...levels);
              const max = Math.max(...levels);
              const y = (v: number) => 178 - ((v - min) / Math.max(0.01, max - min)) * 166;
              const x = (idx: number) => ((idx - offset) / Math.max(1, view.length - 1)) * 332 + 4;
              const candleW = Math.max(1.6, 332 / view.length - 1.2);
              const hline = (v: number, color: string, label: string) => (
                <g key={label}>
                  <line x1={0} x2={340} y1={y(v)} y2={y(v)} stroke={color} strokeDasharray="5 4" strokeWidth="1.4" />
                  <text x={4} y={y(v) - 3} fill={color} fontSize="9" fontWeight="bold">{label}</text>
                </g>
              );
              return (
                <div className="mt-3">
                  <svg viewBox="0 0 340 190" className="w-full rounded-xl bg-[#0B0F17]" role="img" aria-label={id ? 'Chart Analisis Live' : 'Live Analysis chart'}>
                    {liveStage >= 2 && a.fibonacci && (
                      <rect x={0} width={340} y={y(a.fibonacci.zone.top)} height={Math.max(2, y(a.fibonacci.zone.bottom) - y(a.fibonacci.zone.top))} fill="rgba(80,200,255,0.13)" />
                    )}
                    {shown.map((c, i) => {
                      const up = c.close >= c.open;
                      const color = up ? '#35d07f' : '#ff7a7a';
                      const cx = x(offset + i);
                      return (
                        <g key={c.time}>
                          <line x1={cx} x2={cx} y1={y(c.high)} y2={y(c.low)} stroke={color} strokeWidth="1" />
                          <rect x={cx - candleW / 2} width={candleW} y={y(Math.max(c.open, c.close))} height={Math.max(1.4, Math.abs(y(c.open) - y(c.close)))} fill={color} />
                        </g>
                      );
                    })}
                    {liveStage >= 2 && a.swings.map((s) => (
                      <circle key={`${s.index}-${s.kind}`} cx={x(s.index)} cy={y(s.price)} r="3" fill="none" stroke="#e8b93e" strokeWidth="1.6" />
                    ))}
                    {liveStage >= 2 && a.trendline && (
                      <line x1={x(a.trendline.x1)} y1={y(a.trendline.y1)} x2={x(a.trendline.x2)} y2={y(a.trendline.y2)} stroke="#e8b93e" strokeWidth="2.2" />
                    )}
                    {liveStage >= 2 && a.support ? hline(a.support, '#38bdf8', 'Support') : null}
                    {liveStage >= 2 && a.resistance ? hline(a.resistance, '#c084fc', 'Resistance') : null}
                    {liveStage >= 2 && a.fibonacci?.levels.map((l) => hline(l.price, '#50c8ff', `Fib ${String(l.ratio).replace('.', ',')}`))}
                    {liveStage >= 2 && a.pattern && (
                      <polyline points={a.pattern.points.map((pt) => `${x(pt.x)},${y(pt.y)}`).join(' ')} fill="none" stroke="#f5efe0" strokeWidth="1.8" strokeDasharray="3 3" />
                    )}
                    {liveStage >= 3 && a.plan && hline(a.plan.takeProfit, '#35d07f', 'TP')}
                    {liveStage >= 3 && a.plan && hline(a.plan.entry, '#e8b93e', 'Entry')}
                    {liveStage >= 3 && a.plan && hline(a.plan.stopLoss, '#ff7a7a', 'SL')}
                  </svg>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    {id ? 'Data candle tertutup terakhir' : 'Last closed candle data'}{' '}
                    {new Date(a.dataTimeMs).toLocaleString('id-ID', { timeZone: 'Asia/Jakarta', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} WIB ·{' '}
                    {live.sourceLabel}
                  </p>
                  <ul className="mt-2 divide-y divide-slate-200 dark:divide-slate-800">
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
                    <p className="mt-2 rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs font-semibold text-amber-700 dark:text-amber-300">
                      {a.noSetupReason}
                    </p>
                  )}
                  <p className="mt-2 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{live.disclaimer}</p>
                </div>
              );
            })()}
            {staleWarning && live?.analysis?.plan && (
              <div className="mt-3 rounded-xl border border-amber-500/50 bg-amber-500/10 p-3 text-xs">
                <p className="font-bold text-amber-700 dark:text-amber-300">
                  {id
                    ? `Harga sudah bergerak ke ${fmt(staleWarning.current)} sejak analisis (entry rencana ${fmt(live.analysis.plan.entry)}).`
                    : `Price moved to ${fmt(staleWarning.current)} since the analysis.`}
                </p>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    className="rounded-lg bg-amber-500 px-3 py-2 font-black text-black"
                    onClick={() => {
                      const p = live.analysis!.plan!;
                      const shift = staleWarning.current - p.entry;
                      setEntry((p.entry + shift).toFixed(2));
                      setStopLoss((p.stopLoss + shift).toFixed(2));
                      setTakeProfit((p.takeProfit + shift).toFixed(2));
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

          <section className={cardCls}>
            <div className="mb-3 flex items-center justify-between">
              <div>
                <div className="text-base font-black text-slate-900 dark:text-white">
                  XAUUSD{' '}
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
                    setServerChecks(null);
                    const e = Number(entry) || 0;
                    if (e > 0) {
                      setStopLoss((s === 'BUY' ? e - 5 : e + 5).toFixed(2));
                      setTakeProfit((s === 'BUY' ? e + 7.5 : e - 7.5).toFixed(2));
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
                <select id="dt-setup" className={inputCls} value={setup} onChange={(e) => setSetup(e.target.value as DayTradeSetup)}>
                  {DAYTRADE_SETUPS.map((s) => (
                    <option key={s.id} value={s.id}>{s.label}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className={labelCls} htmlFor="dt-session">{id ? 'Sesi' : 'Session'}</label>
                <select id="dt-session" className={inputCls} value={session} onChange={(e) => setSession(e.target.value as DayTradeSession)}>
                  <option value="LONDON">London</option>
                  <option value="NEW_YORK">New York</option>
                </select>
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
          </section>

          <section className={cardCls}>
            <h3 className="mb-2 text-sm font-bold text-slate-900 dark:text-white">
              {id ? 'Ukuran posisi dari max loss' : 'Position size from max loss'}
            </h3>
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className={labelCls} htmlFor="dt-equity">{id ? 'Ekuitas demo ($)' : 'Demo equity ($)'}</label>
                <input id="dt-equity" className={inputCls} inputMode="decimal" value={equity} onChange={(e) => setEquity(e.target.value)} />
              </div>
              <div>
                <span className={labelCls}>
                  {id ? 'Risiko per trade' : 'Risk per trade'}: {String(riskPct).replace('.', ',')}% · max ${fmt(preview.lot.maxLossUsd)}
                </span>
                <input
                  type="range"
                  min={0.1}
                  max={2}
                  step={0.1}
                  value={riskPct}
                  aria-label={id ? 'Risiko per trade persen' : 'Risk per trade percent'}
                  onChange={(e) => { setRiskPct(Number(e.target.value)); setServerChecks(null); }}
                  className="w-full accent-amber-500"
                />
              </div>
            </div>
            <div className="mt-3 grid grid-cols-3 gap-2 text-center">
              {[
                ['LOT', preview.lot.lot.toFixed(2).replace('.', ',')],
                [id ? 'RISIKO AKTUAL' : 'ACTUAL RISK', `$${fmt(preview.lot.actualRiskUsd)}`],
                ['TARGET', `$${fmt(preview.lot.actualRiskUsd * preview.rewardRisk)}`],
              ].map(([label, value]) => (
                <div key={label} className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0F1521] px-2 py-2.5">
                  <div className="text-[9px] font-bold tracking-wide text-slate-500">{label}</div>
                  <div className="text-sm font-black text-slate-900 dark:text-white">{value}</div>
                </div>
              ))}
            </div>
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
                ? 'Sprint ini hanya rencana + jurnal demo, belum ada eksekusi order. Edukasi, bukan saran investasi. Demo dulu, paham dulu, baru real.'
                : 'This sprint is plan + demo journal only, no order execution. Education, not investment advice.'}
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
              ? `Replay rencana ${side} ${fmt(plan.entry)} (SL ${fmt(plan.stopLoss)} · TP ${fmt(plan.takeProfit)}) sebanyak 10.000 kali dari candle M5 sesi ${session === 'LONDON' ? 'London' : 'New York'}.`
              : `Replay the ${side} plan 10,000 times from M5 session candles.`}
          </p>
          {!isPro ? (
            <div className="mt-4 rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-center">
              <Lock className="mx-auto mb-2 h-6 w-6 text-amber-500" aria-hidden="true" />
              <p className="text-sm font-bold text-slate-900 dark:text-white">
                {id ? 'Khusus paket Pro' : 'Pro plan only'}
              </p>
              <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                {id
                  ? 'Sejajar Mira AI Scanner Pro. Rencana, risk gate, dan jurnal tetap terbuka untuk semua paket.'
                  : 'Same tier as Mira AI Scanner Pro. Plan, risk gate and journal stay open to all plans.'}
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
              {tm?.result && (
                <div className="mt-4 space-y-4">
                  <svg viewBox="0 0 340 160" className="w-full rounded-xl bg-[#0B0F17]" role="img" aria-label="Fan chart Time Machine">
                    <polygon points={fanBand(0, 4)} fill="rgba(232,185,62,0.14)" />
                    <polygon points={fanBand(1, 3)} fill="rgba(232,185,62,0.28)" />
                    <polyline points={fanPath(2)} fill="none" stroke="#e8b93e" strokeWidth="2.5" />
                  </svg>
                  <div className="space-y-2">
                    {(
                      [
                        [id ? 'TP kena duluan' : 'TP first', tm.result.tpFirstPct, 'bg-emerald-500'],
                        [id ? 'SL kena duluan' : 'SL first', tm.result.slFirstPct, 'bg-rose-500'],
                        [id ? 'Belum kena sampai flat-by' : 'Neither by flat-by', tm.result.neitherPct, 'bg-slate-400'],
                      ] as const
                    ).map(([label, pct, cls]) => (
                      <div key={label}>
                        <div className="flex justify-between text-xs">
                          <span className="text-slate-600 dark:text-slate-300">{label}</span>
                          <b className="text-slate-900 dark:text-white">{String(pct).replace('.', ',')}%</b>
                        </div>
                        <div className="mt-1 h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div className={`h-full rounded-full ${cls}`} style={{ width: `${pct}%` }} />
                        </div>
                      </div>
                    ))}
                  </div>
                  <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-center">
                    <p className="text-sm font-black text-amber-600 dark:text-amber-400">{tm.result.verdict}</p>
                    <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                      {id ? 'Rata-rata' : 'Average'} {tm.result.avgR >= 0 ? '+' : ''}
                      {String(tm.result.avgR).replace('.', ',')}R · seed {tm.result.seed} ·{' '}
                      {tm.result.replays.toLocaleString('id-ID')} replay
                    </p>
                    <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                      {id ? 'Historis setup sama' : 'Same-setup history'}: {tm.result.history.fired}x{' '}
                      {id ? 'muncul dari' : 'of'} {tm.result.history.sessions} {id ? 'sesi' : 'sessions'} ·{' '}
                      {tm.result.history.tp} TP · {tm.result.history.sl} SL · {tm.result.history.neither}{' '}
                      {id ? 'belum kena' : 'neither'}
                      {tm.result.history.avgR !== null &&
                        ` · ${id ? 'rata-rata' : 'avg'} ${tm.result.history.avgR >= 0 ? '+' : ''}${String(tm.result.history.avgR).replace('.', ',')}R`}
                    </p>
                  </div>
                  <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
                    {id ? 'Data' : 'Data'}: {tm.candleCoverage?.candles.toLocaleString('id-ID')} candle M5,{' '}
                    {fmtDate(tm.candleCoverage?.fromMs || 0)} – {fmtDate(tm.candleCoverage?.toMs || 0)},{' '}
                    {tm.result.coverage.sessionsUsed} {id ? 'sesi lengkap terpakai' : 'complete sessions used'}.{' '}
                    {tm.sourceLabel} {tm.disclaimer}
                  </p>
                </div>
              )}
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
                      {fmt(e.entry)} · lot {e.lot.toFixed(2).replace('.', ',')}
                    </span>
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-black ${
                        e.verdict === 'PASS'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {e.verdict} · {e.status}
                    </span>
                  </div>
                  <div className="mt-1 text-slate-500 dark:text-slate-400">
                    {DAYTRADE_SETUPS.find((s) => s.id === e.setup)?.label} · SL {fmt(e.stopLoss)} · TP{' '}
                    {fmt(e.takeProfit)} · {String(e.rewardRisk).replace('.', ',')}R · max $
                    {fmt(e.maxLossUsd)} · {e.dayKey}
                    {e.resultR !== null && ` · hasil ${e.resultR >= 0 ? '+' : ''}${String(e.resultR).replace('.', ',')}R`}
                  </div>
                  {e.blockReason && <div className="mt-1 text-rose-500">{e.blockReason}</div>}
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
                      <button
                        type="button"
                        onClick={() => void updateEntry(e.id, 'lewati')}
                        className="rounded-lg border border-slate-300 dark:border-slate-700 px-3 py-1.5 text-xs font-bold text-slate-500"
                      >
                        {id ? 'Lewati' : 'Skip'}
                      </button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
    </div>
  );
};
