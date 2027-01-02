import React, { useCallback, useEffect, useRef, useState } from 'react';
import { getDisplayLocale } from '../i18n/language';
import { Bot, Check, Copy, Lock, Send, Sparkles, Trash2, X } from 'lucide-react';
import { MIRA_VIDEOS } from './miraVideos';
import type { Language, PlanId } from '../types/trading';
import { HelpTip } from './HelpTip';
import { HELP_TOPICS } from './helpContent';
import { useMiraCommandDeck } from './MiraCommandDeck';
import { useMiraAutopilotSplash } from './MiraAutopilotSplash';
import {
  buildCommandDeckScanPairs,
  commandDeckAlreadyActiveOutcome,
  commandDeckOutcome,
  shouldStartDecision,
  type CommandDeckMode,
  type CommandDeckOutcome,
} from './commandDeck';
import {
  AUTOPILOT_ACTION_LABEL,
  AUTOPILOT_STATUS_LABEL,
  parseAutopilotChatCommand,
  type AutopilotChatCommand,
} from './autopilotChat';
import { friendlyAutopilotError } from './autopilotError';

/**
 * Asisten Mira AI — chat di dalam aplikasi (pola Asisten Mira di
 * MiraHub). Hanya paket Advanced (500 balasan/bln) dan Pro
 * (2.000/bln); Basic — termasuk promo — terkunci + ajakan upgrade.
 * Kuota ditegakkan server; UI ini hanya menampilkan statusnya.
 * Usulan perubahan pengaturan bot hanya diterapkan sesudah pengguna
 * menekan Setujui, ke draf konfigurasi (bukan bot yang sedang jalan,
 * bukan eksekusi order).
 */

export interface MiraProposal {
  field: string;
  value: number | boolean;
  label: string;
}

/** Draf bot CUSTOM usulan Mira (indikator engine MiraTrade saja). */
export interface MiraCustomBotDraft {
  name: string;
  symbol: string;
  timeframe: string;
  fastIndicator: string;
  fastPeriod: number;
  slowIndicator: string;
  slowPeriod: number;
  crossDirection: string;
  rsiOversold: number;
  rsiOverbought: number;
  maxPositions: number;
  confirmations: Array<{
    id: string; indicator: string; period: number; operator: string;
    compareKind: string; value: number; compareIndicator: string;
    comparePeriod: number; appliesTo: string;
  }>;
  takeProfitPoints: number;
  stopLossPoints: number;
  maxDailyDrawdownPct: number;
  maxSpreadPoints: number;
  note: string;
}

interface ChatMessage {
  id: string;
  ts: number;
  role: 'user' | 'assistant';
  text: string;
  proposal?: (MiraProposal & { status: 'menunggu' | 'diterapkan' | 'ditolak' }) | null;
  customDraft?: (MiraCustomBotDraft & { status: 'menunggu' | 'diterapkan' | 'ditolak' }) | null;
}

interface AutopilotDecisionView {
  id: string;
  atMs: number;
  source: string;
  mode?: string;
  decision: { action: string; strategyId?: string; symbol: string; reason: string };
  gatePass: boolean;
  gateReasons: string[];
  status: string;
  activationScore?: number;
  activationThreshold?: number;
  activationScoreMissing?: string[];
}

// Crypto Exness hanya BTC/ETH (2 Jan 2027 21.28 WIB); SOL/XRP/LTC/
// BNB/DOGE dinonaktifkan broker, tidak ditawarkan sebagai pilihan.
const AUTOPILOT_PAIRS = [
  'BTCUSD', 'ETHUSD',
  'XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD',
];
const AUTOPILOT_PAIR_GROUPS: Array<[string, string[]]> = [
  ['CRYPTO · 24/7 · BTC/ETH SAJA', ['BTCUSD', 'ETHUSD']],
  ['EMAS + FOREX · SESI PASAR', ['XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD']],
];
const AUTOPILOT_PAIR_LABEL: Record<string, string> = {
  BTCUSD: 'Bitcoin', ETHUSD: 'Ethereum',
  XAUUSD: 'Emas', EURUSD: 'Euro', GBPUSD: 'Pound', USDJPY: 'Yen', AUDUSD: 'Aussie',
};
const AUTOPILOT_SPEC_CHECK_PAIRS: string[] = [];
const AUTOPILOT_CATEGORIES: Array<[string, string]> = [
  ['BREAKOUT', 'Breakout'],
  ['SIDEWAYS', 'Sideways'],
  ['REVERSAL', 'Reversal'],
  ['PENERUSAN', 'Penerusan Tren'],
];
const AUTOPILOT_SOURCE_LABEL: Record<string, string> = {
  astra: 'GPT Astra 6',
  astra_shared: 'Pandangan Astra bersama',
  engine: 'Engine (bukan Astra)',
};

interface AutopilotPresetView {
  radarMode?: boolean;
  pairMode?: 'manual' | 'auto';
  symbols?: string[];
  symbol: string;
  maxLot: number;
  maxPositions: number;
  startHourWib: number;
  endHourWib: number;
  categories: string[];
  deadlineHours: number;
  activationScoreThreshold?: number;
  pattern?: 'konservatif' | 'optimal' | 'agresif';
  patternChosen?: boolean;
  allowGrid?: boolean;
  profitTargetPerPosition?: number;
  riskWarningConfirmedAtMs?: number;
}

// Status lengkap dari server (autopilotPublicState): panel Autopilot
// sekarang tinggal di chat Mira (dipindahkan dari Robot Saya,
// 1 Jan 2027), satu sumber kebenaran yang sama untuk switch header,
// pill mode, chip pair, dan kartu panel di bawahnya.
interface AutopilotTrialView {
  planId: string; eligible: boolean;
  slotsPerMonth: number; slotsRemaining: number; slotsUsedThisMonth: number;
  trialDays: number; trialDecisions: number; trialMaxPositions: number;
  claimed: boolean; active: boolean; ended: boolean;
  claimedAtMs: number | null; expiresAtMs: number | null; daysLeft: number;
  quotaUsed: number; quotaRemaining: number; topupBalance?: number; endReason: string | null;
  summary: { decisions: number; activations: number; holds: number; journalEvaluated: number } | null;
}

interface AutopilotChatState {
  enabled: boolean;
  accessKind?: 'pro' | 'trial' | 'none';
  trial?: AutopilotTrialView;
  mode: 'copilot' | 'demo' | 'real';
  preset?: AutopilotPresetView;
  realPreset?: AutopilotPresetView;
  realPresetConfigured?: boolean;
  realConsentAtMs?: number | null;
  lastDecisionAtMs?: number;
  quota: number;
  quotaUsed?: number;
  quotaRemaining: number;
  includedQuotaRemaining?: number;
  topupBalance?: number;
  topupPackages?: Array<{ decisions: number; priceIdr: number; priceUsd?: number }>;
  topupHistory?: Array<{ invoiceId: string; decisions: number; amountIdr: number; amountUsd?: number; paidAtMs: number }>;
  quotaPacing?: {
    usedToday: number; dailyBudget: number; reserve: number;
    daysLeftInMonth: number; routineLeftToday: number; loose: boolean; note: string;
    pattern?: string; patternLabel?: string; targetPerDay?: number;
    estimatedDaysLeft?: number; topUpDecisions?: number; topUpPriceIdr?: number;
  };
  pattern?: string; patternLabel?: string;
  allowGrid?: boolean; profitTargetPerPosition?: number;
  activationThreshold?: number;
  activationScores?: Array<{ symbol: string; score: number; missing: string[]; atMs: number }>;
  configured: boolean;
  presetConfigured?: boolean;
  dailyGuard?: { currency: string; lossLimit: number; profitLimit: number; source: string };
  runningAutopilotBots?: Array<{ id: string; name: string; symbol: string }>;
  autoScan?: {
    lastScanAtMs: number | null;
    nextScanAtMs: number | null;
    lastTrigger: string | null;
    astraCalled: boolean;
    note: string | null;
    regimeLabel: string | null;
    direction: string | null;
    suitableCategories: string[];
    symbol: string | null;
  } | null;
  scanTriggers?: Array<{
    id: string; kind: 'price' | 'time'; symbol: string; level?: number; atMs?: number;
    status: string; reason: string; levelLabel?: string; expiresAtMs: number;
    triggeredAtMs?: number; outcomeNote?: string; text: string;
  }>;
  learning?: {
    score: {
      evaluated: number; correct: number; wrong: number; holdCorrect: number;
      waiting: number; unreadable: number; netByCurrency: Record<string, number>;
      quotaUsed: number; quotaTotal: number; note: string;
    };
    journal: Array<{
      id: string; atMs: number; mode: string; action: string; strategyId?: string;
      symbol: string; verdict: string; netResult?: number; netCurrency?: string; note: string;
      activationScore?: number; activationThreshold?: number;
    }>;
    lessons: Array<{ key: string; text: string; wins: number; losses: number }>;
    weeklyReportEnabled: boolean;
    radarMode: boolean;
    pairMode?: 'manual' | 'auto';
    symbols?: string[];
    radar: {
      atMs: number; bestSymbol: string | null; note: string;
      pairs: Array<{
        symbol: string; regime: string | null; regimeLabel: string | null;
        suitableCategories: string[]; marketClosed: boolean; best: boolean; error: string | null;
        activationScore?: number | null; activationScoreMissing?: string[];
      }>;
    } | null;
  } | null;
  lastDecision: AutopilotDecisionView | null;
  decisions?: AutopilotDecisionView[];
  audit?: Array<{ atMs: number; kind: string; detail: string }>;
  disclaimer?: string;
}

const wibDateTime = (ms: number) =>
  new Intl.DateTimeFormat(getDisplayLocale(), {
    timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short',
    hour: '2-digit', minute: '2-digit',
  }).format(new Date(ms)) + ' WIB';

const AP_TRIAL_CSS = `
@keyframes ap-trial-spin { to { transform: rotate(360deg); } }
@keyframes ap-trial-pulse { 0%,100% { transform: scale(1); } 50% { transform: scale(1.1); } }
@keyframes ap-trial-draw { to { stroke-dashoffset: 0; } }
@keyframes ap-trial-shimmer { to { background-position: 200% 0; } }
.ap-trial-orbit { position: relative; }
.ap-trial-ring { position:absolute; inset:0; border:2px dashed rgba(103,232,249,.65); border-radius:50%; animation: ap-trial-spin 9s linear infinite; }
.ap-trial-ring2 { position:absolute; inset:10px; border:2px solid rgba(245,179,1,.55); border-top-color:#f5b301; border-radius:50%; animation: ap-trial-spin 4s linear infinite reverse; }
.ap-trial-core { position:relative; display:flex; align-items:center; justify-content:center; width:42px; height:42px; border-radius:50%; border:2px solid #67e8f9; background:radial-gradient(circle,#164e63,#0b0b10 72%); color:#f5b301; font-weight:900; font-size:20px; animation: ap-trial-pulse 2s ease-in-out infinite; }
.ap-trial-line { stroke-dasharray: 500; stroke-dashoffset: 500; animation: ap-trial-draw 2.4s ease forwards; }
.ap-trial-claim { background: linear-gradient(110deg,#b45309,#facc15,#fff7cc,#f59e0b); background-size:200% 100%; animation: ap-trial-shimmer 2.2s linear infinite; }
@media (prefers-reduced-motion: reduce) {
  .ap-trial-ring,.ap-trial-ring2,.ap-trial-core,.ap-trial-line,.ap-trial-claim { animation: none !important; }
  .ap-trial-line { stroke-dashoffset: 0 !important; }
}
`;

interface MiraStatus {
  configured: boolean;
  planId: PlanId;
  quota: number;
  used: number;
  remaining: number;
  locked: boolean;
}

interface MiraAssistantViewProps {
  language: Language;
  planId: PlanId;
  /** Mata uang + login akun aktif: nominal batas rugi/keuntungan
   *  preset mengikuti akun ini (IDR Rp / USD $). */
  accountCurrency?: string;
  accountLogin?: string;
  /** Identitas sesi broker akun aktif untuk reattach server sesudah restart. */
  accountServerName?: string;
  accountTickerAllId?: string;
  usdIdrRate?: number;
  getIdToken: () => Promise<string>;
  onApplyProposal: (proposal: MiraProposal) => void;
  onApplyCustomDraft?: (draft: MiraCustomBotDraft) => void;
  onOpenPlans: () => void;
}

function CodeBlock({ code, language }: { code: string; language: Language }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="my-2 overflow-hidden rounded-xl border border-slate-700 bg-black/70">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-1.5">
        <span className="text-[10px] font-bold uppercase tracking-wider text-amber-300">Pine Script</span>
        <button
          type="button"
          onClick={() => void copy()}
          className="flex items-center gap-1 rounded-full bg-amber-400 px-2.5 py-1 text-[11px] font-bold text-black hover:bg-amber-300"
        >
          <Copy className="h-3 w-3" />
          {copied ? (language === 'id' ? 'Tersalin' : 'Copied') : language === 'id' ? 'Salin kode' : 'Copy code'}
        </button>
      </div>
      <pre className="max-h-80 overflow-auto whitespace-pre px-3 py-2.5 font-mono text-[11px] leading-relaxed text-emerald-100">
        {code}
      </pre>
    </div>
  );
}

function renderMessageText(text: string, language: Language) {
  const parts = text.split(/```(?:pine|pinescript)?\n?([\s\S]*?)```/g);
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <CodeBlock key={i} code={part.replace(/\n$/, '')} language={language} />
    ) : (
      <span key={i} className="whitespace-pre-wrap">{part}</span>
    )
  );
}

const HISTORY_LOCAL_KEY = 'miratrade-mira-history-v1';

function newMessageId(): string {
  return `m-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

function loadLocalHistory(): ChatMessage[] {
  try {
    const raw = localStorage.getItem(HISTORY_LOCAL_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((m) => m && m.text) : [];
  } catch {
    return [];
  }
}

export function MiraAssistantView({
  language,
  planId,
  accountCurrency = 'USD',
  accountLogin = '',
  accountServerName = '',
  accountTickerAllId = '',
  usdIdrRate = 0,
  getIdToken,
  onApplyProposal,
  onApplyCustomDraft,
  onOpenPlans,
}: MiraAssistantViewProps) {
  const id = language === 'id';
  const [status, setStatus] = useState<MiraStatus | null>(null);
  const greeting: ChatMessage = {
    id: 'greeting',
    ts: 0,
    role: 'assistant',
    text: id
      ? 'Halo, saya Mira, AI quant kamu. Demo dulu ya.'
      : 'Hello, I am Mira, your AI quant. Demo first.',
  };
  const [messages, setMessages] = useState<ChatMessage[]>(() => {
    const local = loadLocalHistory();
    return local.length ? local : [greeting];
  });
  const historyLoadedRef = useRef(false);
  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Tanya fitur sebelum upgrade (Basic): jawaban pengetahuan
  // deterministik server, tanpa membuka Asisten Mira Basic.
  const [faqAnswer, setFaqAnswer] = useState<string | null>(null);
  const [faqBusy, setFaqBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement | null>(null);
  // Mira Autopilot tinggal di chat: switch header + pill mode +
  // chip pair + kartu panel, satu sumber kebenaran di server.
  const [apState, setApState] = useState<AutopilotChatState | null>(null);
  const [apLocked, setApLocked] = useState(planId === 'BASIC');
  const [apTrial, setApTrial] = useState<AutopilotTrialView | null>(null);
  const [apTrialDismissed, setApTrialDismissed] = useState(() => {
    try { return sessionStorage.getItem('miratrade-trial-welcome-dismissed') === '1'; } catch { return false; }
  });
  const [apBusy, setApBusy] = useState(false);
  const [topupOpen, setTopupOpen] = useState(false);
  const [topupBusy, setTopupBusy] = useState(false);
  const [topupInvoice, setTopupInvoice] = useState<{ transactionId: string; amountIdr: number; baseAmountIdr: number; uniqueCode: number; status: string; qrSvg?: string; topupDecisions?: number; expiresAtMs?: number } | null>(null);
  const [topupMsg, setTopupMsg] = useState<string | null>(null);
  const [apError, setApError] = useState<string | null>(null);
  const [apDecidedId, setApDecidedId] = useState<string | null>(null);
  // Kartu panel Autopilot di chat (pindahan dari Robot Saya):
  // bisa dilipat supaya tidak menenggelamkan percakapan.
  const [apPanelOpen, setApPanelOpen] = useState(true);
  const [apPresetDraft, setApPresetDraft] = useState<AutopilotPresetView | null>(null);
  const [apPresetFormOpen, setApPresetFormOpen] = useState(false);
  const [apGuardDraft, setApGuardDraft] = useState<{ loss: string; profit: string }>({ loss: '', profit: '' });
  const [apRealConsent, setApRealConsent] = useState(false);
  const [apRiskWarning, setApRiskWarning] = useState(false);
  const [apPairSpecs, setApPairSpecs] = useState<Record<string, { ok: boolean; reason: string; brokerSymbol?: string; usdtFallback?: boolean; effectiveLot?: number; riskAmount?: number; currency?: string }>>({});
  const apCurrency = (accountCurrency || 'USD').toUpperCase();
  const apMoney = apCurrency === 'IDR' ? 'Rp' : apCurrency === 'USD' ? '$' : `${apCurrency} `;
  // Overlay Mira Command Deck saat autopilot dimulai (1 Jan 2027).
  const deck = useMiraCommandDeck(id ? 'id' : 'en');
  // Animasi pembuka chat "MIRA AUTOPILOT — POWERED BY GPT ASTRA 6":
  // sekali per sesi aplikasi, khusus Pro, status asli server,
  // tidak memotong kuota / tidak memicu keputusan (1 Jan 2027).
  const autopilotSplash = useMiraAutopilotSplash(
    planId === 'PRO' || apTrial?.active ? 'PRO' : planId,
    id ? 'id' : 'en',
    apState,
    Boolean(apError) && !apState,
    apLocked
  );

  const authFetch = useCallback(
    async (path: string, init?: RequestInit) => {
      const token = await getIdToken().catch(() => '');
      return fetch(path, {
        ...init,
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
          ...(init?.headers || {}),
        },
      });
    },
    [getIdToken]
  );

  const apCall = useCallback(
    async (path: string, body?: unknown): Promise<AutopilotChatState | null> => {
      const url =
        body === undefined && accountLogin
          ? `${path}?accountLogin=${encodeURIComponent(accountLogin)}&currency=${encodeURIComponent(apCurrency)}`
          : path;
      const payload =
        body && typeof body === 'object'
          ? { ...(body as Record<string, unknown>), accountLogin, accountServerName, tickerAllAccountId: accountTickerAllId, currency: apCurrency, usdIdrRate }
          : body;
      const res = await authFetch(url, {
        method: body === undefined ? 'GET' : 'POST',
        ...(body === undefined ? {} : { body: JSON.stringify(payload) }),
      });
      const data = await res.json().catch(() => null);
      if (res.status === 403 && (data?.code === 'AUTOPILOT_PRO_ONLY' || data?.code === 'AUTOPILOT_TRIAL_AVAILABLE')) {
        setApLocked(true);
        setApState(null);
        if (data?.trial) setApTrial(data.trial as AutopilotTrialView);
        return null;
      }
      if (!res.ok || !data?.ok) {
        throw new Error(data?.error || `Server error (${res.status})`);
      }
      setApLocked(false);
      setApError(null);
      if ((data as AutopilotChatState).trial) setApTrial((data as AutopilotChatState).trial as AutopilotTrialView);
      setApState(data as AutopilotChatState);
      return data as AutopilotChatState;
    },
    [authFetch, accountLogin, accountServerName, accountTickerAllId, apCurrency, usdIdrRate]
  );

  // Draf batas rugi/keuntungan mengikuti penjaga server akun aktif;
  // belum pernah diatur -> usulan awal mengikuti mata uang akun.
  const apGuardJson = apState?.dailyGuard ? JSON.stringify(apState.dailyGuard) : '';
  useEffect(() => {
    const g = apGuardJson ? (JSON.parse(apGuardJson) as { lossLimit: number; profitLimit: number }) : null;
    const realMode = apState?.mode === 'real';
    setApGuardDraft({
      loss: String(g && g.lossLimit > 0 ? g.lossLimit : apCurrency === 'IDR' ? (realMode ? 25000 : 50000) : realMode ? 2 : 50),
      profit: String(g && g.profitLimit > 0 ? g.profitLimit : apCurrency === 'IDR' ? (realMode ? 50000 : 50000) : realMode ? 4 : 100),
    });
  }, [apGuardJson, apCurrency, apState?.mode]);

  // Draf preset mengikuti preset server (mis. sesudah ganti pair
  // lewat chip); suntingan lokal baru terkirim saat Simpan Preset.
  const apPresetJson = apState?.preset ? JSON.stringify(apState.preset) : '';
  useEffect(() => {
    if (apPresetJson) setApPresetDraft(JSON.parse(apPresetJson) as AutopilotPresetView);
  }, [apPresetJson]);

  // Spek pair baru dari akun broker terkunci di formulir
  // sampai spek terbaca + risiko lot minimum masuk batas preset.
  useEffect(() => {
    if (!apPresetFormOpen || apLocked) return;
    let alive = true;
    authFetch(`/api/autopilot/pair-specs?mode=${apState?.mode === 'real' ? 'real' : 'demo'}`)
      .then((r) => r.json().catch(() => null))
      .then((data) => {
        if (!alive || !data?.ok || !Array.isArray(data.pairSpecs)) return;
        const map: Record<string, { ok: boolean; reason: string; brokerSymbol?: string; usdtFallback?: boolean; effectiveLot?: number; riskAmount?: number; currency?: string }> = {};
        for (const c of data.pairSpecs) map[c.symbol] = { ok: Boolean(c.ok), reason: String(c.reason || ''), brokerSymbol: c.brokerSymbol, usdtFallback: Boolean(c.usdtFallback), effectiveLot: c.effectiveLot, riskAmount: c.riskAmount, currency: c.currency };
        setApPairSpecs(map);
      })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [apPresetFormOpen, apLocked, apState?.mode, authFetch]);

  // Refresh status autopilot tiap chat dibuka / paket berubah.
  useEffect(() => {
    let alive = true;
    apCall('/api/autopilot/status').catch((err) => {
      if (alive) setApError(friendlyAutopilotError(err, id ? 'id' : 'en', id ? 'Status autopilot belum bisa dibaca.' : 'Autopilot status could not be read.'));
    });
    return () => {
      alive = false;
    };
  }, [apCall, planId]);

  // Sambutan trial Advanced: sisa slot asli dari server.
  useEffect(() => {
    if (planId !== 'ADVANCED') return;
    let alive = true;
    authFetch('/api/autopilot/trial')
      .then((r) => r.json().catch(() => null))
      .then((data) => { if (alive && data?.ok && data.trial) setApTrial(data.trial as AutopilotTrialView); })
      .catch(() => undefined);
    return () => { alive = false; };
  }, [authFetch, planId]);

  const claimAutopilotTrial = useCallback(async () => {
    if (apBusy) return;
    setApBusy(true);
    setApError(null);
    try {
      const res = await authFetch('/api/autopilot/trial/claim', { method: 'POST', body: JSON.stringify({}) });
      const data = await res.json().catch(() => null);
      if (data?.trial) setApTrial(data.trial as AutopilotTrialView);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `Server error (${res.status})`);
      setApLocked(false);
      setApState(data as AutopilotChatState);
      setApPanelOpen(true);
      setMessages((prev) => [...prev, { id: newMessageId(), ts: Date.now(), role: 'assistant' as const, text: id
        ? 'Trial Advanced Mira Autopilot aktif: 7 hari, 30 keputusan Astra, termasuk Real maks 2 posisi bersamaan. Atur preset dulu, lalu nyalakan switch Autopilot.'
        : 'Advanced Autopilot trial is active: 7 days, 30 Astra decisions, REAL included (max 2 simultaneous positions). Set your preset, then turn Autopilot on.' }]);
    } catch (err) {
      setApError(friendlyAutopilotError(err, id ? 'id' : 'en'));
    } finally {
      setApBusy(false);
    }
  }, [apBusy, authFetch, id]);

  const buyAutopilotTopup = useCallback(async (decisions: number) => {
    if (topupBusy) return;
    setTopupBusy(true); setTopupMsg(null);
    try {
      const res = await authFetch('/api/autopilot/topup/checkout', { method: 'POST', body: JSON.stringify({ decisions }) });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || data?.message || `Server error (${res.status})`);
      setTopupInvoice(data);
      setTopupMsg(id ? 'Scan QRIS di bawah dengan nominal persis. Kuota masuk tepat sekali sesudah pembayaran terverifikasi.' : 'Scan the QRIS below with the exact amount. Quota is credited once after payment is verified.');
    } catch (err) {
      setTopupMsg(err instanceof Error ? err.message : 'Top-up gagal dibuat.');
    } finally { setTopupBusy(false); }
  }, [authFetch, id, topupBusy]);

  const checkTopupInvoice = useCallback(async () => {
    if (!topupInvoice || topupBusy) return;
    setTopupBusy(true);
    try {
      const res = await authFetch(`/api/billing/qris/status/${encodeURIComponent(topupInvoice.transactionId)}`);
      const data = await res.json().catch(() => null);
      if (data) setTopupInvoice((prev) => prev ? { ...prev, ...data } : prev);
      if (data?.paid) {
        setTopupMsg(id ? `Pembayaran terverifikasi. +${data.topupDecisions ?? topupInvoice.topupDecisions ?? ''} keputusan Astra masuk saldo top-up.` : 'Payment verified. Top-up quota credited.');
        await apCall('/api/autopilot/status').catch(() => null);
      } else {
        setTopupMsg(id ? 'Belum terdeteksi lunas. Bila sudah bayar, tunggu sebentar lalu cek lagi.' : 'Not detected as paid yet. Wait a moment and check again.');
      }
    } catch {
      setTopupMsg(id ? 'Gagal cek pembayaran, coba lagi.' : 'Payment check failed, try again.');
    } finally { setTopupBusy(false); }
  }, [apCall, authFetch, id, topupBusy, topupInvoice]);

  const apAct = useCallback(
    async (fn: () => Promise<AutopilotChatState | null>): Promise<AutopilotChatState | null> => {
      if (apBusy) return null;
      setApBusy(true);
      setApError(null);
      try {
        return await fn();
      } catch (err) {
        setApError(friendlyAutopilotError(err, id ? 'id' : 'en'));
        return null;
      } finally {
        setApBusy(false);
      }
    },
    [apBusy]
  );

  // Panel scan Command Deck dari preset asli: Otomatis = semua
  // centang, Manual = satu pair. Rezim hanya dari hasil scan server
  // (radar) sesudah proses selesai; sebelum itu panel Scanning.
  const deckScanPairs = useCallback(
    (state: AutopilotChatState | null, withRegime: boolean) =>
      buildCommandDeckScanPairs({
        pairMode: state?.preset?.pairMode,
        symbols: state?.preset?.symbols,
        symbol: state?.preset?.symbol,
        radarPairs: withRegime ? state?.learning?.radar?.pairs : undefined,
        language: id ? 'id' : 'en',
      }),
    [id]
  );

  // Proses asli di balik overlay Command Deck: settings lalu keputusan
  // baru hanya bila keputusan terakhir sudah lama (toggle berulang
  // tidak membakar kuota Astra). Kembalikan state terakhir server.
  const apStartWithDeck = useCallback(
    async (
      settingsBody: Record<string, unknown>,
      mode: CommandDeckMode,
      symbolOverride?: string
    ): Promise<AutopilotChatState | null> => {
      if (apBusy) return null;
      setApBusy(true);
      setApError(null);
      let latest: AutopilotChatState | null = null;
      const lastAtMs = apState?.lastDecision?.atMs;
      try {
        await deck.start({
          symbol: symbolOverride || apState?.preset?.symbol || 'XAUUSD',
          mode,
          scanPairs: symbolOverride
            ? buildCommandDeckScanPairs({ symbol: symbolOverride, language: id ? 'id' : 'en' })
            : deckScanPairs(apState, false),
          run: async () => {
            try {
              latest = await apCall('/api/autopilot/settings', settingsBody);
              if (!latest) throw new Error(id ? 'Autopilot belum terbuka untuk paketmu.' : 'Autopilot is not open for your plan yet.');
              // Server menjalankan auto scan saat autopilot dinyalakan /
              // pindah ke Demo: bila scan baru saja jalan, keputusan
              // (atau tahan tanpa Astra) sudah dari sana, jangan dobel.
              const autoScanned =
                latest.autoScan?.lastScanAtMs &&
                Date.now() - latest.autoScan.lastScanAtMs < 2 * 60_000;
              if (autoScanned) {
                return {
                  outcome:
                    latest.lastDecision && latest.lastDecision.atMs !== lastAtMs
                      ? commandDeckOutcome(latest.lastDecision, latest.mode, id ? 'id' : 'en')
                      : commandDeckAlreadyActiveOutcome(latest.mode, latest.lastDecision, id ? 'id' : 'en'),
                  scanPairs: deckScanPairs(latest, true),
                };
              }
              if (shouldStartDecision(lastAtMs)) {
                latest = await apCall('/api/autopilot/decide', {});
                if (!latest) throw new Error(id ? 'Autopilot belum terbuka untuk paketmu.' : 'Autopilot is not open for your plan yet.');
                return {
                  outcome: commandDeckOutcome(latest.lastDecision, latest.mode, id ? 'id' : 'en'),
                  scanPairs: deckScanPairs(latest, true),
                };
              }
              return {
                outcome: commandDeckAlreadyActiveOutcome(latest.mode, latest.lastDecision, id ? 'id' : 'en'),
                scanPairs: deckScanPairs(latest, true),
              };
            } catch (err) {
              setApError(friendlyAutopilotError(err, id ? 'id' : 'en'));
              throw err;
            }
          },
        });
        return latest;
      } catch (err) {
        setApError(friendlyAutopilotError(err, id ? 'id' : 'en'));
        return latest;
      } finally {
        setApBusy(false);
      }
    },
    [apBusy, apCall, apState, deck, deckScanPairs, id]
  );

  const apDecideWithDeck = useCallback(async (): Promise<AutopilotChatState | null> => {
    if (apBusy || !apState) return null;
    setApBusy(true);
    setApError(null);
    let latest: AutopilotChatState | null = null;
    try {
      await deck.start({
        symbol: apState.preset?.symbol || 'XAUUSD',
        mode: apState.mode,
        scanPairs: deckScanPairs(apState, false),
        run: async () => {
          try {
            latest = await apCall('/api/autopilot/decide', {});
            if (!latest) throw new Error(id ? 'Autopilot belum terbuka untuk paketmu.' : 'Autopilot is not open for your plan yet.');
            return {
              outcome: commandDeckOutcome(latest.lastDecision, latest.mode, id ? 'id' : 'en'),
              scanPairs: deckScanPairs(latest, true),
            };
          } catch (err) {
            setApError(friendlyAutopilotError(err, id ? 'id' : 'en'));
            throw err;
          }
        },
      });
      return latest;
    } catch (err) {
      setApError(friendlyAutopilotError(err, id ? 'id' : 'en'));
      return latest;
    } finally {
      setApBusy(false);
    }
  }, [apBusy, apCall, apState, deck, deckScanPairs, id]);

  const pushMiraMessage = useCallback((text: string) => {
    setMessages((prev) => [...prev, { id: newMessageId(), ts: Date.now(), role: 'assistant' as const, text }]);
  }, []);

  // Preset wajib diatur dulu sebelum autopilot menyala pertama kali:
  // switch/perintah nyala membuka formulir preset di kartu panel,
  // autopilot belum aktif sampai pengguna tap Simpan & Nyalakan.
  const apIsReal = apState?.mode === 'real';
  const apNeedsPresetFirst = Boolean(
    apState && !apState.enabled &&
    (apIsReal ? !apState.realPresetConfigured || !apState.realConsentAtMs : !apState.presetConfigured)
  );
  const openPresetFormFirst = useCallback(() => {
    setApPanelOpen(true);
    setApPresetFormOpen(true);
    pushMiraMessage(
      id
        ? apIsReal
          ? 'Atur preset Autopilot AKUN REAL dulu: pair, batas rugi harian (awal Rp25.000), batas keuntungan (awal Rp50.000), maksimal posisi terbuka bersamaan (bukan per hari) dan lot pilihanmu (peringatan wajib di atas lot 0,01 / 2 posisi), jam aktif, kategori EA, lalu centang persetujuan risiko AKUN REAL dan tap Simpan & Nyalakan. Preset Real terpisah dari Demo.'
          : 'Atur preset dulu sebelum autopilot menyala: batas rugi harian, batas keuntungan harian, maksimal open posisi, lot maks, jam aktif, pair, dan kategori EA. Isi di kartu panel di atas, lalu tap Simpan & Nyalakan. Batas rugi/keuntungan tersambung ke penjaga Maksimal Loss/Profit server yang sama dengan panel Target Harian.'
        : 'Set your preset first (daily loss limit, daily profit limit, max open positions, max lot, active hours, pair, EA categories), then tap Save & Turn On.'
    );
  }, [id, pushMiraMessage, apIsReal]);

  const saveAutopilotPreset = useCallback(
    async (enableAfter: boolean) => {
      if (!apPresetDraft) return;
      const lossLimit = Number(apGuardDraft.loss);
      const profitLimit = Number(apGuardDraft.profit);
      if (!Number.isFinite(lossLimit) || lossLimit <= 0 || !Number.isFinite(profitLimit) || profitLimit <= 0) {
        setApError(
          id
            ? 'Batas rugi dan batas keuntungan harian harus lebih dari 0.'
            : 'Daily loss and profit limits must be above 0.'
        );
        return;
      }
      if (apIsReal && (apPresetDraft.maxLot > 0.01 || apPresetDraft.maxPositions > 2) && !apRiskWarning && !apPresetDraft.riskWarningConfirmedAtMs) {
        setApError(id ? 'Centang "Saya paham risikonya" pada peringatan lot/posisi dulu sebelum Simpan.' : 'Tick "I understand the risk" on the lot/position warning first.');
        return;
      }
      if (apIsReal && !apRealConsent && !apState?.realConsentAtMs) {
        setApError(id ? 'Centang persetujuan risiko AKUN REAL dulu.' : 'Tick the REAL account risk consent first.');
        return;
      }
      const saved = await apAct(() =>
        apCall('/api/autopilot/settings', apIsReal
          ? {
              realPreset: { ...apPresetDraft, riskWarningConfirmed: apRiskWarning || Boolean(apPresetDraft.riskWarningConfirmedAtMs) },
              realConsent: apRealConsent || Boolean(apState?.realConsentAtMs),
              dailyGuard: { lossLimit, profitLimit, currency: apCurrency },
            }
          : {
              preset: apPresetDraft,
              dailyGuard: { lossLimit, profitLimit, currency: apCurrency },
            })
      );
      if (!saved) return;
      setApPresetFormOpen(false);
      if (enableAfter && !saved.enabled) {
        const started = await apStartWithDeck({ enabled: true }, saved.mode, apPresetDraft.symbol);
        if (started) {
          pushMiraMessage(
            id
              ? `Preset tersimpan dan autopilot menyala (${started.mode === 'copilot' ? 'Co-pilot' : started.mode === 'real' ? 'Autopilot AKUN REAL' : 'Autopilot Demo'}, ${apPresetDraft.symbol}, batas rugi ${apMoney}${lossLimit.toLocaleString(getDisplayLocale())}/hari, batas keuntungan ${apMoney}${profitLimit.toLocaleString(getDisplayLocale())}/hari).`
              : 'Preset saved and autopilot is on.'
          );
        }
      } else {
        pushMiraMessage(
          id
            ? `Preset tersimpan: ${apPresetDraft.symbol}, lot maks ${apPresetDraft.maxLot}, maks ${apPresetDraft.maxPositions} posisi, batas rugi ${apMoney}${lossLimit.toLocaleString(getDisplayLocale())}/hari, batas keuntungan ${apMoney}${profitLimit.toLocaleString(getDisplayLocale())}/hari. Berlaku untuk keputusan berikutnya.`
            : 'Preset saved. It applies to the next decision.'
        );
      }
    },
    [apAct, apCall, apCurrency, apGuardDraft, apMoney, apPresetDraft, apStartWithDeck, id, pushMiraMessage, apIsReal, apRealConsent, apRiskWarning, apState?.realConsentAtMs]
  );

  const apStatusText = useCallback(
    (s: AutopilotChatState | null) => {
      if (!s) return id ? 'Status autopilot belum terbaca dari server.' : 'Autopilot status unavailable.';
      const mode = s.mode === 'copilot' ? 'Co-pilot' : s.mode === 'real' ? 'Autopilot AKUN REAL' : 'Autopilot Demo';
      return s.enabled
        ? id
          ? `${mode} aktif${s.mode === 'real' ? ` — uang asli, lot maks ${(s.realPreset?.maxLot ?? 0.01).toFixed(2)} maks ${s.realPreset?.maxPositions ?? 2} posisi terbuka bersamaan` : ' di akun demo'}. Kuota Astra tersisa ${s.quotaRemaining}/${s.quota} keputusan bulan ini.`
          : `${mode} is on. Astra quota left: ${s.quotaRemaining}/${s.quota}.`
        : id
          ? `Autopilot mati (mode ${mode}). Kuota Astra tersisa ${s.quotaRemaining}/${s.quota} keputusan bulan ini.`
          : `Autopilot is off (${mode}). Astra quota left: ${s.quotaRemaining}/${s.quota}.`;
    },
    [id]
  );

  const runAutopilotCommand = useCallback(
    async (cmd: AutopilotChatCommand) => {
      if (apLocked) {
        pushMiraMessage(
          id
            ? planId === 'ADVANCED' ? 'Klaim dulu uji coba Mira Autopilot di kartu sambutan Advanced (7 hari, 30 keputusan Astra, termasuk Real maks 2 posisi), lalu nyalakan switch-nya.' : 'Mira Autopilot paket Pro (120 keputusan Astra/bulan) atau trial terbatas Advanced. Upgrade paket untuk menyalakannya.'
            : 'Mira Autopilot is Pro-only. Upgrade to Pro to turn it on.'
        );
        return;
      }
      if (cmd.kind === 'status') {
        const s = await apAct(() => apCall('/api/autopilot/status'));
        pushMiraMessage(apStatusText(s || apState));
        return;
      }
      if (cmd.kind === 'on') {
        if (cmd.mode === 'real' && apState?.mode !== 'real') {
          const switched = await apAct(() => apCall('/api/autopilot/settings', { mode: 'real' }));
          if (switched && (!switched.realPresetConfigured || !switched.realConsentAtMs)) {
            setApPanelOpen(true);
            setApPresetFormOpen(true);
            pushMiraMessage(id
              ? 'Mode Autopilot AKUN REAL dipilih. Atur preset Real + centang persetujuan risiko di kartu panel, lalu Simpan & Nyalakan. Belum menyala.'
              : 'REAL mode selected. Set the Real preset and tick risk consent, then Save & Turn On.');
            return;
          }
        }
        if (apNeedsPresetFirst) {
          openPresetFormFirst();
          return;
        }
        const s = await apStartWithDeck(
          { enabled: true, ...(cmd.mode ? { mode: cmd.mode } : {}) },
          cmd.mode || apState?.mode || 'copilot'
        );
        if (s) pushMiraMessage(apStatusText(s));
        return;
      }
      if (cmd.kind === 'off') {
        const s = await apAct(() => apCall('/api/autopilot/settings', { enabled: false }));
        if (s) pushMiraMessage(id ? 'Autopilot dimatikan. EA yang sudah jalan tidak saya hentikan; pakai Matikan Semua untuk menghentikannya.' : 'Autopilot off.');
        return;
      }
      if (cmd.kind === 'kill') {
        const s = await apAct(() => apCall('/api/autopilot/kill-switch', {}));
        if (s) pushMiraMessage(id ? 'Semua EA autopilot dimatikan dan autopilot berhenti. Posisi terbuka tidak ditutup paksa, bot manual tidak disentuh.' : 'All autopilot EAs stopped.');
        return;
      }
      // decide
      if (!apState?.enabled) {
        pushMiraMessage(id ? 'Autopilot masih mati. Nyalakan switch di header dulu, lalu minta keputusan lagi.' : 'Autopilot is off. Turn on the header switch first.');
        return;
      }
      const s = await apDecideWithDeck();
      if (s?.lastDecision) {
        const d = s.lastDecision;
        pushMiraMessage(
          `${AUTOPILOT_ACTION_LABEL[d.decision.action] || d.decision.action}${d.decision.strategyId ? ` · ${d.decision.strategyId}` : ''} · ${d.decision.symbol}\n${d.decision.reason}\nRisk gate: ${d.gatePass ? 'LOLOS' : `DITOLAK — ${d.gateReasons.join(' ')}`}\n${AUTOPILOT_STATUS_LABEL[d.status] || d.status}. Kuota Astra tersisa ${s.quotaRemaining}/${s.quota}.`
        );
      }
    },
    [apAct, apCall, apDecideWithDeck, apLocked, apNeedsPresetFirst, apStartWithDeck, apState, apStatusText, id, openPresetFormFirst, pushMiraMessage]
  );

  useEffect(() => {
    let alive = true;
    authFetch('/api/mira-assistant/status')
      .then((r) => r.json())
      .then((data) => {
        if (alive && data?.ok) setStatus(data as MiraStatus);
      })
      .catch(() => null);
    return () => {
      alive = false;
    };
  }, [authFetch, planId]);

  // Histori persisten: muat dari server (Firestore per pengguna);
  // localStorage jadi fallback agar tidak hilang saat pindah tab/refresh.
  useEffect(() => {
    let alive = true;
    authFetch('/api/mira-assistant/history')
      .then((r) => r.json())
      .then((data) => {
        if (!alive) return;
        if (data?.ok && Array.isArray(data.messages) && data.messages.length) {
          setMessages(data.messages);
        }
        historyLoadedRef.current = true;
      })
      .catch(() => {
        historyLoadedRef.current = true;
      });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!historyLoadedRef.current) return;
    const real = messages.filter((m) => m.id !== 'greeting');
    try {
      localStorage.setItem(HISTORY_LOCAL_KEY, JSON.stringify(real.slice(-100)));
    } catch {
      // abaikan kuota localStorage
    }
    const t = setTimeout(() => {
      void authFetch('/api/mira-assistant/history', {
        method: 'PUT',
        body: JSON.stringify({ messages: real.slice(-100) }),
      }).catch(() => null);
    }, 600);
    return () => clearTimeout(t);
  }, [messages, authFetch]);

  const clearHistory = async () => {
    setMessages([greeting]);
    try {
      localStorage.removeItem(HISTORY_LOCAL_KEY);
    } catch {
      // abaikan
    }
    await authFetch('/api/mira-assistant/history', { method: 'DELETE' }).catch(() => null);
  };

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, sending]);

  const locked = status ? status.locked : planId === 'BASIC';

  const askFeatureFaq = async (question: string) => {
    if (faqBusy) return;
    setFaqBusy(true);
    try {
      const res = await authFetch('/api/mira-assistant/chat', {
        method: 'POST',
        body: JSON.stringify({ text: question, history: [], language }),
      });
      const data = await res.json().catch(() => ({}));
      setFaqAnswer(data?.ok ? String(data.reply || '') : (data?.error || 'Mira belum bisa menjawab.'));
    } catch {
      setFaqAnswer(id ? 'Koneksi gagal, coba lagi.' : 'Connection failed, try again.');
    } finally {
      setFaqBusy(false);
    }
  };

  const send = async () => {
    const text = input.trim();
    if (!text || sending || locked) return;
    setInput('');
    setError(null);
    setMessages((prev) => [...prev, { id: newMessageId(), ts: Date.now(), role: 'user', text }]);
    // Perintah autopilot deterministik: tanpa model, tanpa potong kuota chat.
    const apCommand = parseAutopilotChatCommand(text);
    if (apCommand) {
      await runAutopilotCommand(apCommand);
      return;
    }
    const history = messages.slice(-8).map((m) => ({ role: m.role, text: m.text }));
    setSending(true);
    try {
      const res = await authFetch('/api/mira-assistant/chat', {
        method: 'POST',
        body: JSON.stringify({ text, history, language }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data?.ok) {
        setError(
          data?.error ||
            (id ? 'Asisten Mira sedang tidak bisa menjawab.' : 'Mira is unavailable right now.')
        );
        if (typeof data?.quota === 'number') {
          setStatus((prev) =>
            prev
              ? { ...prev, quota: data.quota, used: data.used ?? prev.used, remaining: data.remaining ?? 0, locked: data.quota === 0 }
              : prev
          );
        }
        return;
      }
      setMessages((prev) => [
        ...prev,
        {
          id: newMessageId(),
          ts: Date.now(),
          role: 'assistant',
          text: String(data.reply || ''),
          proposal: data.proposal ? { ...data.proposal, status: 'menunggu' as const } : null,
          customDraft: data.customDraft ? { ...data.customDraft, status: 'menunggu' as const } : null,
        },
      ]);
      setStatus((prev) =>
        prev
          ? { ...prev, quota: data.quota, used: data.used, remaining: data.remaining }
          : prev
      );
    } catch {
      setError(id ? 'Koneksi ke Asisten Mira gagal.' : 'Connection to Mira failed.');
    } finally {
      setSending(false);
    }
  };

  const decideProposal = (index: number, approve: boolean) => {
    const m = messages[index];
    if (!m?.proposal || m.proposal.status !== 'menunggu') return;
    if (approve) onApplyProposal(m.proposal);
    setMessages((prev) =>
      prev.map((x, i) =>
        i === index && x.proposal
          ? { ...x, proposal: { ...x.proposal, status: approve ? ('diterapkan' as const) : ('ditolak' as const) } }
          : x
      )
    );
  };

  const decideDraft = (index: number, approve: boolean) => {
    const m = messages[index];
    if (!m?.customDraft || m.customDraft.status !== 'menunggu') return;
    if (approve) onApplyCustomDraft?.(m.customDraft);
    setMessages((prev) =>
      prev.map((x, i) =>
        i === index && x.customDraft
          ? { ...x, customDraft: { ...x.customDraft, status: approve ? ('diterapkan' as const) : ('ditolak' as const) } }
          : x
      )
    );
  };

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden border-x border-amber-400/25 bg-[#0B0F17] text-slate-100">
        <div className="flex items-center gap-3 border-b border-amber-400/15 bg-gradient-to-r from-amber-500/15 via-transparent to-transparent px-3 py-2">
          {MIRA_VIDEOS[sending ? 'kerja' : 'sapa'] ? (
            <video
              className="h-9 w-9 flex-none rounded-xl border border-amber-400/40 object-cover"
              src={MIRA_VIDEOS[sending ? 'kerja' : 'sapa'].video}
              poster={MIRA_VIDEOS[sending ? 'kerja' : 'sapa'].poster}
              autoPlay
              muted
              loop
              playsInline
              aria-label="Animasi Mira"
            />
          ) : (
            <div className="flex h-9 w-9 flex-none items-center justify-center rounded-xl border border-amber-400/40 bg-black/60 text-amber-300">
              <Bot className="h-6 w-6" />
            </div>
          )}
          <div className="min-w-0 flex-1">
            <p className="flex items-center gap-1.5 text-sm font-bold tracking-wide text-amber-200">
              Mira AI <Sparkles className="h-3.5 w-3.5" />
              <span className="rounded-full bg-amber-500 px-1.5 py-px text-[9px] font-bold text-black">PRO</span>
              <HelpTip topic={HELP_TOPICS.autopilotPro} />
            </p>
            <p className="truncate text-[11px] text-slate-400">
              {apLocked ? (
                <>
                  <Lock className="mr-1 inline h-3 w-3 text-amber-300" />
                  {planId === 'ADVANCED' && apTrial?.eligible ? (id ? 'Klaim uji coba Autopilot' : 'Claim Autopilot trial') : apTrial?.ended ? (id ? 'Trial selesai · lanjut Pro' : 'Trial ended · go Pro') : id ? 'Autopilot Pro / trial Advanced' : 'Autopilot Pro / Advanced trial'}
                </>
              ) : apState ? (
                <>
                  <span className={apState.enabled ? 'text-emerald-400' : 'text-rose-400'}>● </span>
                  {apState.enabled
                    ? apState.mode === 'real'
                      ? <span className="font-bold text-rose-300">Autopilot AKUN REAL {id ? 'aktif' : 'on'}</span>
                      : `${apState.mode === 'copilot' ? 'Co-pilot' : 'Autopilot Demo'} ${id ? 'aktif · akun demo' : 'on · demo'}`
                    : apState.mode === 'real'
                      ? <span className="font-bold text-rose-300">Autopilot AKUN REAL {id ? 'mati' : 'off'}</span>
                      : id
                        ? 'Autopilot mati'
                        : 'Autopilot off'}
                </>
              ) : id ? (
                'Memeriksa autopilot…'
              ) : (
                'Checking autopilot…'
              )}
            </p>
          </div>
          {!locked && messages.length > 1 && (
            <button
              type="button"
              onClick={() => void clearHistory()}
              title={id ? 'Hapus histori chat' : 'Clear chat history'}
              aria-label={id ? 'Hapus histori chat' : 'Clear chat history'}
              className="flex h-8 w-8 flex-none items-center justify-center rounded-full border border-slate-700 text-slate-400 hover:bg-slate-800 hover:text-rose-300"
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
          <div className="flex flex-none flex-col items-end gap-0.5">
            <span className="text-[9px] font-bold tracking-widest text-amber-300">AUTOPILOT</span>
            <button
              type="button"
              disabled={apBusy}
              onClick={() => {
                if (apLocked) {
                  onOpenPlans();
                  return;
                }
                if (!apState) return;
                if (apState.enabled) {
                  void apAct(() => apCall('/api/autopilot/settings', { enabled: false }));
                } else if (apNeedsPresetFirst) {
                  openPresetFormFirst();
                } else {
                  void apStartWithDeck({ enabled: true }, apState.mode);
                }
              }}
              aria-label={id ? 'Switch Mira Autopilot' : 'Mira Autopilot switch'}
              title={apLocked ? (id ? 'Khusus Pro — lihat paket' : 'Pro only') : 'Mira Autopilot'}
              className={`relative h-7 w-12 rounded-full transition disabled:opacity-50 ${
                apState?.enabled && !apLocked ? 'bg-amber-500' : 'bg-slate-600'
              }`}
            >
              <span
                className={`absolute top-0.5 flex h-6 w-6 items-center justify-center rounded-full bg-white text-slate-500 transition-all ${
                  apState?.enabled && !apLocked ? 'left-[22px]' : 'left-0.5'
                }`}
              >
                {apLocked ? <Lock className="h-3 w-3" /> : null}
              </span>
            </button>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-1.5 border-b border-amber-400/10 px-3 py-1.5">
          {(
            [
              ['copilot', 'Co-pilot'],
              ['demo', 'Autopilot Demo'],
              ['real', 'Real'],
            ] as const
          ).map(([mode, label]) => (
            <button
              key={mode}
              type="button"
              disabled={apBusy || apLocked || !apState}
              onClick={() => {
                if (mode === 'real' && apState?.mode !== 'real') {
                  void apAct(async () => {
                    const switched = await apCall('/api/autopilot/settings', { mode: 'real' });
                    if (switched && (!switched.realPresetConfigured || !switched.realConsentAtMs)) {
                      setApPanelOpen(true);
                      setApPresetFormOpen(true);
                      pushMiraMessage(id
                        ? 'Mode Autopilot AKUN REAL dipilih, belum menyala. Atur preset Real (lot pilihanmu 0,01-0,10, maks 1-10 posisi terbuka bersamaan) + centang persetujuan risiko, lalu Simpan & Nyalakan.'
                        : 'REAL mode selected, not on yet. Set the Real preset and tick risk consent, then Save & Turn On.');
                    }
                    return switched;
                  });
                  return;
                }
                if ((mode === 'demo' || mode === 'real') && apState?.enabled && apState.mode !== mode) {
                  void apStartWithDeck({ mode }, mode);
                  return;
                }
                void apAct(() => apCall('/api/autopilot/settings', { mode }));
              }}
              className={`rounded-full px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                apState?.mode === mode && !apLocked
                  ? mode === 'real'
                    ? 'bg-rose-600 text-white'
                    : 'bg-amber-500 text-black'
                  : mode === 'real'
                    ? 'border border-rose-500/60 text-rose-200'
                    : 'border border-slate-700 text-slate-300'
              }`}
            >
              {mode === 'real' ? (id ? 'AKUN REAL' : 'REAL') : label}
            </button>
          ))}
          <span className="ml-auto text-[11px] text-slate-400">
            {apLocked
              ? planId === 'ADVANCED' && apTrial
                ? id
                  ? `Trial ${apTrial.trialDays} hari · ${apTrial.trialDecisions} keputusan`
                  : `Trial ${apTrial.trialDays} days · ${apTrial.trialDecisions} decisions`
                : id
                  ? '120 keputusan/bulan di Pro'
                  : '120 decisions/mo on Pro'
              : apState
                ? `Astra ${apState.quotaRemaining}/${apState.quota}`
                : 'Astra …'}
          </span>
        </div>
        {/* Pilihan pair autopilot: tersimpan di preset server yang
            satu status server dengan kartu panel di bawah, ganti pair tidak membakar
            kuota, keputusan berikutnya memakai pair baru. */}
        <div className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-amber-400/10 px-3 py-1.5 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
          <span className="flex-none text-[10px] font-bold tracking-widest text-slate-400">
            {apState?.preset?.pairMode === 'auto' ? (id ? 'OTOMATIS' : 'AUTO') : 'PAIR'}
          </span>
          {AUTOPILOT_PAIRS.map((pair) => (
            <button
              key={pair}
              type="button"
              disabled={apBusy || apLocked || !apState}
              onClick={() => {
                if (!apState || (apState.preset?.pairMode !== 'auto' && apState.preset?.symbol === pair)) return;
                void apAct(async () => {
                  const next = await apCall('/api/autopilot/settings', { symbol: pair });
                  if (next) {
                    pushMiraMessage(
                      id
                        ? `Pair Manual autopilot diganti ke ${pair}${['BTCUSD','ETHUSD'].includes(pair) ? ' (crypto buka 24 jam)' : ''}. Keputusan berikutnya memakai pair ini; ganti pair tidak memotong kuota Astra.`
                        : `Autopilot pair set to ${pair}. The next decision will use it; changing pair uses no Astra quota.`
                    );
                  }
                  return next;
                });
              }}
              className={`flex-none rounded-full px-2.5 py-1 text-[11px] font-semibold transition disabled:opacity-50 ${
                !apLocked && (apState?.preset?.pairMode === 'auto'
                  ? (apState.preset.symbols || []).includes(pair)
                  : apState?.preset?.symbol === pair)
                  ? 'bg-amber-500 text-black'
                  : 'border border-slate-700 text-slate-300'
              }`}
            >
              {pair}
            </button>
          ))}
        </div>
        {apError && (
          <p className="mx-3 mt-2 shrink-0 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
            {apError}
          </p>
        )}

        {(planId === 'PRO' || apTrial?.active || apTrial?.ended) && topupOpen && (
          <div className="mx-3 mt-2 shrink-0 rounded-2xl border border-cyan-400/35 bg-[#0B0F17] px-3 py-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-[13px] font-black text-slate-50">{id ? 'Top Up Mira Autopilot' : 'Top Up Mira Autopilot'}</p>
              <button type="button" onClick={() => setTopupOpen(false)} className="rounded-full border border-slate-700 px-2 py-0.5 text-[11px] text-slate-300">{id ? 'Tutup' : 'Close'}</button>
            </div>
            <p className="mt-1 text-[11px] leading-relaxed text-slate-300">
              {id
                ? `Saldo top-up: ${apState?.topupBalance ?? apTrial?.topupBalance ?? 0} keputusan · kuota termasuk tersisa ${apState?.includedQuotaRemaining ?? apState?.quotaRemaining ?? '-'} · total bisa dipakai ${apState?.quotaRemaining ?? '-'}. Kuota top-up tidak kedaluwarsa akhir bulan, dipakai sesudah kuota termasuk habis, hanya keputusan Astra berhasil yang memotong.`
                : `Top-up balance: ${apState?.topupBalance ?? 0} decisions. Top-up quota never expires at month end and is used after included quota.`}
            </p>
            <div className="mt-2 grid grid-cols-3 gap-1.5">
              {(apState?.topupPackages || [{ decisions: 30, priceIdr: 79000, priceUsd: 5 }, { decisions: 60, priceIdr: 149000, priceUsd: 9 }, { decisions: 120, priceIdr: 249000, priceUsd: 15 }]).map((pack) => (
                <button key={pack.decisions} type="button" disabled={topupBusy} onClick={() => void buyAutopilotTopup(pack.decisions)} className="rounded-xl border border-amber-400/45 bg-amber-500/10 px-1.5 py-2 text-center disabled:opacity-50">
                  <b className="block text-[13px] text-amber-100">{pack.decisions} {id ? 'keputusan' : 'decisions'}</b>
                  <span className="block text-[11px] text-slate-300">Rp{pack.priceIdr.toLocaleString(getDisplayLocale())}</span>
                </button>
              ))}
            </div>
            {topupInvoice && (
              <div className="mt-2 rounded-xl border border-slate-700 bg-slate-900/60 px-3 py-2.5 text-center">
                <p className="text-[12px] font-bold text-slate-100">{id ? 'Bayar persis' : 'Pay exactly'} Rp{topupInvoice.amountIdr.toLocaleString(getDisplayLocale())} <span className="font-normal text-slate-400">(termasuk kode unik {topupInvoice.uniqueCode})</span></p>
                {topupInvoice.qrSvg && topupInvoice.status !== 'PAID' && (
                  <div className="mx-auto mt-2 w-[220px] max-w-full rounded-lg bg-white p-2" dangerouslySetInnerHTML={{ __html: topupInvoice.qrSvg }} />
                )}
                <p className="mt-1 text-[11px] text-slate-400">{id ? 'Status' : 'Status'}: {topupInvoice.status === 'PAID' ? (id ? 'Lunas, kuota masuk' : 'Paid, quota credited') : (id ? 'Menunggu pembayaran' : 'Waiting for payment')}</p>
                {topupInvoice.status !== 'PAID' && (
                  <button type="button" disabled={topupBusy} onClick={() => void checkTopupInvoice()} className="mt-2 w-full rounded-xl bg-amber-500 px-3 py-2 text-[12px] font-black text-black disabled:opacity-50">
                    {id ? 'Sudah Bayar? Cek Pembayaran' : 'Paid? Check Payment'}
                  </button>
                )}
              </div>
            )}
            {topupMsg && <p className="mt-2 text-[11px] leading-relaxed text-cyan-200">{topupMsg}</p>}
            {(apState?.topupHistory?.length || 0) > 0 && (
              <div className="mt-2 text-[11px] text-slate-400">
                <p className="font-semibold text-slate-300">{id ? 'Riwayat top-up' : 'Top-up history'}</p>
                {apState!.topupHistory!.slice(0, 5).map((h) => (
                  <p key={h.invoiceId}>+{h.decisions} {id ? 'keputusan' : 'decisions'} · {h.amountUsd ? `$${h.amountUsd} USDT` : `Rp${h.amountIdr.toLocaleString(getDisplayLocale())}`} · {wibDateTime(h.paidAtMs)}</p>
                ))}
              </div>
            )}
          </div>
        )}
        {planId === 'ADVANCED' && apTrial && (apTrial.eligible && !apTrialDismissed || apTrial.active || apTrial.ended) && (
          <div className="mx-3 mt-2 shrink-0 overflow-hidden rounded-2xl border border-amber-400/45 bg-[#0B0F17]">
            <style>{AP_TRIAL_CSS}</style>
            <div className="relative px-3 py-3" style={{ background: 'radial-gradient(circle at 50% 0, rgba(245,179,1,.18), transparent 58%)' }}>
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-[10px] font-extrabold tracking-[0.14em] text-amber-300">MIRATRADE · PAKET ADVANCED</p>
                  <p className="mt-0.5 text-[15px] font-black text-slate-50">
                    {apTrial.active
                      ? id ? `Uji coba aktif · hari tersisa ${apTrial.daysLeft}` : `Trial active · ${apTrial.daysLeft} days left`
                      : apTrial.ended
                        ? id ? 'Uji coba selesai' : 'Trial finished'
                        : id ? 'Selamat datang di Advanced' : 'Welcome to Advanced'}
                  </p>
                </div>
                <span className="rounded-full border border-rose-500/70 bg-rose-950/60 px-2 py-0.5 text-[10px] font-extrabold text-rose-200">AKUN REAL</span>
              </div>
              <div className="ap-trial-orbit mx-auto my-1 flex h-[76px] w-[76px] items-center justify-center">
                <span className="ap-trial-ring" aria-hidden="true" />
                <span className="ap-trial-ring2" aria-hidden="true" />
                <span className="ap-trial-core">M</span>
              </div>
              <p className="text-center text-[13px] font-extrabold text-cyan-300">MIRA INSTING HIDUP</p>
              <p className="text-center text-[11px] text-slate-300">{id ? 'Mira memilih · EA menunggu · tesis menjaga' : 'Mira chooses · EA waits · thesis guards'}</p>
              <svg viewBox="0 0 320 56" className="mt-1 h-10 w-full" aria-hidden="true">
                <path d="M0 44 H320 M0 28 H320 M0 12 H320" stroke="#334155" strokeDasharray="4 5" />
                <path className="ap-trial-line" d="M4 46 L42 38 L72 42 L104 26 L136 33 L168 17 L202 24 L236 11 L270 19 L316 6" fill="none" stroke="#22d3ee" strokeWidth="3" strokeLinecap="round" />
                <circle cx="236" cy="11" r="5" fill="#f5b301" />
              </svg>
              {apTrial.eligible && !apTrial.claimed && (
                <>
                  <div className="flex items-center justify-between text-[11px] text-slate-300">
                    <span>{id ? 'Slot uji coba bulan ini' : 'Trial slots this month'}</span>
                    <b className="text-amber-200">{apTrial.slotsRemaining}/{apTrial.slotsPerMonth} {id ? 'tersisa' : 'left'}</b>
                  </div>
                  <div className="mt-1 h-2 overflow-hidden rounded-full bg-slate-800">
                    <div className="h-full rounded-full bg-gradient-to-r from-cyan-400 to-amber-400 transition-all duration-700" style={{ width: `${Math.max(0, Math.min(100, (apTrial.slotsRemaining / apTrial.slotsPerMonth) * 100))}%` }} />
                  </div>
                  <p className="mt-2 text-center text-[11px] leading-relaxed text-slate-300">
                    {apTrial.slotsRemaining > 0
                      ? id
                        ? `${apTrial.trialDays} hari · ${apTrial.trialDecisions} keputusan Astra · Co-pilot, Demo, dan Real (maks ${apTrial.trialMaxPositions} posisi bersamaan). Sekali klaim per akun; preset + persetujuan AKUN REAL wajib.`
                        : `${apTrial.trialDays} days · ${apTrial.trialDecisions} Astra decisions · Co-pilot, Demo, and REAL (max ${apTrial.trialMaxPositions} simultaneous positions). One claim per account.`
                      : id
                        ? 'Slot uji coba bulan ini habis. Coba lagi bulan berikutnya, atau lanjut langsung di Pro.'
                        : 'This month’s trial slots are full. Try next month, or go straight to Pro.'}
                  </p>
                  {apTrial.slotsRemaining > 0 ? (
                    <button type="button" disabled={apBusy} onClick={() => void claimAutopilotTrial()} className="ap-trial-claim mt-2.5 w-full rounded-xl px-3 py-2.5 text-[13px] font-black text-black disabled:opacity-50">
                      {id ? 'Klaim Uji Coba Autopilot Pro' : 'Claim Autopilot Pro Trial'}
                    </button>
                  ) : (
                    <button type="button" onClick={onOpenPlans} className="mt-2.5 w-full rounded-xl bg-amber-500 px-3 py-2.5 text-[13px] font-black text-black">
                      {id ? 'Lihat Paket Pro' : 'See Pro Plan'}
                    </button>
                  )}
                  <button type="button" onClick={() => { setApTrialDismissed(true); try { sessionStorage.setItem('miratrade-trial-welcome-dismissed', '1'); } catch { /* abaikan */ } }} className="mt-1.5 w-full rounded-xl border border-slate-700 px-3 py-2 text-[12px] font-semibold text-slate-300">
                    {id ? 'Nanti saja' : 'Later'}
                  </button>
                </>
              )}
              {apTrial.active && (
                <p className="mt-1 text-center text-[11px] leading-relaxed text-slate-300">
                  {id
                    ? `Keputusan Astra trial tersisa ${apTrial.quotaRemaining}/${apTrial.trialDecisions} · maks ${apTrial.trialMaxPositions} posisi bersamaan · berakhir ${apTrial.expiresAtMs ? wibDateTime(apTrial.expiresAtMs) : ''}.`
                    : `Trial Astra decisions left ${apTrial.quotaRemaining}/${apTrial.trialDecisions} · max ${apTrial.trialMaxPositions} simultaneous positions.`}
                </p>
              )}
              {apTrial.ended && (
                <>
                  <p className="mt-1 text-center text-[11px] leading-relaxed text-slate-300">
                    {id
                      ? `Ringkasan trial dari jurnal asli: ${apTrial.summary?.decisions ?? 0} keputusan Astra, ${apTrial.summary?.activations ?? 0} EA diaktifkan, ${apTrial.summary?.holds ?? 0} tahan, ${apTrial.summary?.journalEvaluated ?? 0} jurnal dinilai. EA autopilot dimatikan dan pending dibatalkan; posisi terbuka tidak ditutup paksa.`
                      : `Trial summary: ${apTrial.summary?.decisions ?? 0} Astra decisions, ${apTrial.summary?.activations ?? 0} EA activations.`}
                  </p>
                  <button type="button" onClick={onOpenPlans} className="ap-trial-claim mt-2.5 w-full rounded-xl px-3 py-2.5 text-[13px] font-black text-black">
                    {id ? 'Lanjutkan di Pro · 120 keputusan/bulan' : 'Continue on Pro · 120 decisions/month'}
                  </button>
                  <button type="button" onClick={() => setTopupOpen(true)} className="mt-1.5 w-full rounded-xl border border-cyan-400/50 px-3 py-2 text-[12px] font-bold text-cyan-200">
                    {id ? 'Top Up Keputusan Astra' : 'Top Up Astra Decisions'}
                  </button>
                </>
              )}
              <p className="mt-2 text-center text-[10px] text-slate-500">{id ? 'Uang asli bisa rugi, bukan janji profit.' : 'Real money can lose; not a profit promise.'}</p>
            </div>
          </div>
        )}
        {/* Kartu panel Mira Autopilot: dipindahkan dari Robot Saya
            ke chat (1 Jan 2027). Header switch + pill mode + chip
            PAIR di atas tetap; kartu ini berisi status + kuota,
            preset (diatur sebelum menyala pertama kali), EA yang
            berjalan, keputusan terakhir, audit log, dan tombol
            Minta Keputusan / Matikan Semua. Bisa dilipat. */}
        {!apLocked && (
          <div className="mx-3 mt-2 shrink-0 rounded-2xl border border-amber-400/35 bg-[#0B0F17]">
            <button
              type="button"
              onClick={() => setApPanelOpen((v) => !v)}
              aria-expanded={apPanelOpen}
              className="flex w-full items-center gap-2 px-3 py-2 text-left"
            >
              <span className="text-xs font-bold text-amber-200">🤖 Mira Autopilot · <span className="text-cyan-300">Insting Hidup</span></span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-slate-400">
                {apState
                  ? apState.enabled
                    ? `${apState.mode === 'copilot' ? 'Co-pilot' : apState.mode === 'real' ? 'Autopilot AKUN REAL' : 'Autopilot Demo'} ${id ? 'aktif' : 'on'} · ${apState.preset?.pairMode === 'auto' ? `Otomatis ${(apState.preset.symbols || []).join('/')}` : apState.preset?.symbol || ''} · Astra ${apState.quotaRemaining}/${apState.quota}`
                    : apNeedsPresetFirst
                      ? id
                        ? 'Atur preset dulu sebelum menyala'
                        : 'Set preset before turning on'
                      : `${id ? 'Mati' : 'Off'} · Astra ${apState.quotaRemaining}/${apState.quota}`
                  : id
                    ? 'Memuat status…'
                    : 'Loading…'}
              </span>
              <span className="text-[11px] text-amber-300">{apPanelOpen ? '▾' : '▸'}</span>
            </button>
            {apPanelOpen && apState && apPresetDraft && (
              <div className="max-h-[44dvh] space-y-2.5 overflow-y-auto overscroll-contain border-t border-amber-400/10 px-3 py-2.5">
                <div className="text-[11px] leading-relaxed text-slate-300">
                  <span className={apState.enabled ? 'text-emerald-400' : 'text-rose-400'}>● </span>
                  {apState.enabled
                    ? apState.mode === 'copilot'
                      ? id
                        ? 'Co-pilot aktif — Mira memberi rekomendasi, kamu yang Setujui'
                        : 'Co-pilot on'
                      : apState.mode === 'real'
                        ? id
                          ? `Autopilot AKUN REAL aktif — Mira jalan sendiri di uang asli, lot maks ${(apState.realPreset?.maxLot ?? 0.01).toFixed(2)} maks ${apState.realPreset?.maxPositions ?? 2} posisi terbuka bersamaan`
                          : `REAL Autopilot on — real money, max lot ${(apState.realPreset?.maxLot ?? 0.01).toFixed(2)}, max ${apState.realPreset?.maxPositions ?? 2} simultaneous open positions`
                        : id
                          ? 'Autopilot Demo aktif — Mira jalan sendiri di akun demo'
                          : 'Demo Autopilot on'
                    : id
                      ? 'Autopilot mati'
                      : 'Autopilot off'}
                  <div className="text-[10px] text-slate-400">
                    {id ? 'Kuota Astra bulan ini' : 'Astra quota'}: {apState.quotaRemaining}/{apState.quota}{' '}
                    {id ? 'keputusan tersisa' : 'decisions left'}
                    {apState.quotaPacing && (
                      <span className="block">
                        {id
                          ? `Pola ${apState.quotaPacing.patternLabel || 'Optimal'} · Anggaran Astra hari ini ${apState.quotaPacing.usedToday}/${apState.quotaPacing.dailyBudget} terpakai (target ~${apState.quotaPacing.targetPerDay ?? 4}/hari, cadangan ${apState.quotaPacing.reserve} momen penting; rutin tersisa ${apState.quotaPacing.routineLeftToday}). Kuota termasuk tetap ${apState.quota}/bulan, perkiraan habis ~${apState.quotaPacing.estimatedDaysLeft ?? '-'} hari pada laju pola ini. Saldo top-up ${apState.topupBalance ?? 0} keputusan (tidak kedaluwarsa).`
                          : `Pattern ${apState.quotaPacing.patternLabel || 'Optimal'} · Today's Astra budget ${apState.quotaPacing.usedToday}/${apState.quotaPacing.dailyBudget} used (~${apState.quotaPacing.targetPerDay ?? 4}/day, ${apState.quotaPacing.reserve} reserved for key moments). Included quota stays ${apState.quota}/month, estimated ~${apState.quotaPacing.estimatedDaysLeft ?? '-'} days left at this pattern's pace.`}
                      </span>
                    )}
                    {!apState.configured &&
                      (id
                        ? ' · Astra belum terkonfigurasi di server, engine berlabel dipakai'
                        : ' · Astra not configured, labelled engine used')}
                  </div>
                  <button type="button" onClick={() => setTopupOpen(true)} className={`mt-1.5 w-full rounded-xl px-3 py-2 text-[12px] font-black ${apState.quotaRemaining <= 0 ? 'bg-rose-500 text-white' : 'border border-cyan-400/50 text-cyan-200'}`}>
                    {apState.quotaRemaining <= 0
                      ? (id ? 'Kuota Astra Habis · Top Up Sekarang' : 'Astra Quota Empty · Top Up Now')
                      : (id ? `Top Up Keputusan Astra · saldo ${apState.topupBalance ?? 0}` : `Top Up Astra Decisions · balance ${apState.topupBalance ?? 0}`)}
                  </button>
                  <div className="text-[10px] text-slate-400">
                    {id ? 'Batas rugi' : 'Loss limit'} {apMoney}
                    {(apState.dailyGuard?.lossLimit || 0).toLocaleString(getDisplayLocale())}
                    {id ? '/hari · batas keuntungan ' : '/day · profit limit '}
                    {apMoney}
                    {(apState.dailyGuard?.profitLimit || 0).toLocaleString(getDisplayLocale())}
                    {id ? '/hari (penjaga server)' : '/day (server guard)'}
                  </div>
                </div>

                <div className="rounded-xl border border-slate-700 bg-slate-900/60 px-2.5 py-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold text-slate-200">
                      {id ? 'Preset kamu (terkunci, AI tidak bisa mengubah)' : 'Your locked preset'}
                    </span>
                    <button
                      type="button"
                      onClick={() => setApPresetFormOpen((v) => !v)}
                      className="flex-none rounded-full border border-amber-400/40 px-2.5 py-1 text-[11px] font-semibold text-amber-200"
                    >
                      {apPresetFormOpen ? (id ? 'Tutup' : 'Close') : id ? 'Atur Preset' : 'Edit Preset'}
                    </button>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-400">
                    {apPresetDraft.pairMode === 'auto'
                      ? `${id ? 'Otomatis' : 'Auto'} ${(apPresetDraft.symbols || []).join(' · ')}`
                      : `${id ? 'Manual' : 'Manual'} ${apPresetDraft.symbol}`} · lot maks {apPresetDraft.maxLot} · maks {apPresetDraft.maxPositions}{' '}
                    {id ? 'posisi' : 'positions'} · {String(apPresetDraft.startHourWib).padStart(2, '0')}.00–
                    {String(apPresetDraft.endHourWib).padStart(2, '0')}.00 WIB · deadline {apPresetDraft.deadlineHours} jam · {id ? 'pola' : 'pattern'} {apPresetDraft.pattern === 'konservatif' ? 'Konservatif' : apPresetDraft.pattern === 'agresif' ? 'Agresif' : 'Optimal'} · {id ? 'ambang skor aktivasi' : 'activation score threshold'} {apPresetDraft.activationScoreThreshold ?? 70}/100 · GRID {apPresetDraft.allowGrid ? (id ? 'diizinkan' : 'allowed') : (id ? 'mati' : 'off')} · {id ? 'target per posisi' : 'target per position'} {(apPresetDraft.profitTargetPerPosition || 0) > 0 ? `${apMoney}${(apPresetDraft.profitTargetPerPosition || 0).toLocaleString(getDisplayLocale())}` : (id ? 'mati' : 'off')}
                  </div>
                  {apPresetFormOpen && (
                    <div className="mt-2 space-y-2 text-[11px] text-slate-300">
                      <div>
                        <div className="mb-1 font-semibold text-slate-200">{id ? 'Pilih pola Mira' : 'Pick Mira pattern'}</div>
                        <div className="grid grid-cols-3 gap-1.5">
                          {([
                            ['konservatif', id ? 'Konservatif' : 'Conservative', 80, 2, 1],
                            ['optimal', 'Optimal ★', 70, 4, 2],
                            ['agresif', id ? 'Agresif' : 'Aggressive', 55, 8, 2],
                          ] as const).map(([pat, label, score, perDay, maxPos]) => {
                            const on = (apPresetDraft.pattern || 'optimal') === pat;
                            return (
                              <button
                                key={pat}
                                type="button"
                                onClick={() => setApPresetDraft({
                                  ...apPresetDraft, pattern: pat, patternChosen: true,
                                  activationScoreThreshold: score,
                                  maxPositions: maxPos,
                                })}
                                className={`rounded-xl border px-1.5 py-2 text-center ${on ? 'border-amber-400 bg-amber-500/15 text-amber-100' : 'border-slate-700 text-slate-300'}`}
                              >
                                <b className="block text-[11px]">{label}</b>
                                <span className="block text-[9px] text-slate-400">{id ? 'Skor' : 'Score'} ≥{score}</span>
                                <span className="block text-[9px] text-slate-400">Astra ~{perDay}/{id ? 'hari' : 'day'}</span>
                                <span className="block text-[9px] text-slate-400">{id ? 'rekomendasi maks' : 'recommended max'} {maxPos} {id ? 'posisi bersamaan' : 'simultaneous'}</span>
                              </button>
                            );
                          })}
                        </div>
                        <p className="mt-1 text-[10px] leading-relaxed text-slate-500">
                          {id
                            ? 'Optimal ★ rekomendasi: seimbang peluang dan risiko, kuota 120/bulan pas. Konservatif jarang jalan, peluang paling bersih. Agresif lebih sering jalan, kuota habis lebih cepat (Top Up 30/60/120 keputusan tersedia di panel ini). Pola tidak mengubah batas rugi/keuntungan harian, pair, lot, atau jam kamu. Pola hanya rekomendasi posisi, kamu boleh menimpa di bawah. Pagar tetap: batas presetmu dan risk gate server.'
                            : 'Optimal ★ recommended. Pattern never changes your daily loss/profit limits, pairs, lot, or hours. Included quota stays 120/month; Aggressive uses it faster.'}
                        </p>
                      </div>
                      <div>
                        <div className="flex rounded-xl bg-slate-800/80 p-1">
                          {(['manual', 'auto'] as const).map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() =>
                                setApPresetDraft({
                                  ...apPresetDraft,
                                  pairMode: m,
                                  symbols:
                                    m === 'manual'
                                      ? [apPresetDraft.symbol]
                                      : (apPresetDraft.symbols?.length
                                          ? apPresetDraft.symbols
                                          : [apPresetDraft.symbol]),
                                })
                              }
                              className={`flex-1 rounded-lg px-2 py-1.5 font-semibold ${
                                (apPresetDraft.pairMode || 'manual') === m
                                  ? 'bg-amber-500 text-black'
                                  : 'text-slate-300'
                              }`}
                            >
                              {m === 'manual'
                                ? id ? 'Manual' : 'Manual'
                                : id ? 'Otomatis' : 'Automatic'}
                              <span className="block text-[9px] font-normal opacity-80">
                                {m === 'manual'
                                  ? id ? 'satu pair pilihanmu' : 'one pair you pick'
                                  : id ? 'Mira memilih dari centangmu' : 'Mira picks from your ticks'}
                              </span>
                            </button>
                          ))}
                        </div>
                        {AUTOPILOT_PAIR_GROUPS.map(([groupLabel, pairs]) => (
                          <div key={groupLabel} className="mt-2">
                            <div className="text-[10px] font-bold tracking-widest text-slate-400">{groupLabel}</div>
                            <div className="mt-1 grid grid-cols-2 gap-1.5">
                              {pairs.map((pair) => {
                                const auto = apPresetDraft.pairMode === 'auto';
                                const on = auto
                                  ? (apPresetDraft.symbols || []).includes(pair)
                                  : apPresetDraft.symbol === pair;
                                const specInfo = apPairSpecs[pair];
                                // Terkunci sebelum dicentang bila spek terbukti
                                // tidak lolos risiko/pagar (lot efektif terbaca),
                                // atau pair cek-spek belum lolos sama sekali.
                                const specLocked =
                                  specInfo !== undefined &&
                                  !specInfo.ok &&
                                  !on &&
                                  (AUTOPILOT_SPEC_CHECK_PAIRS.includes(pair) ||
                                    specInfo.effectiveLot !== undefined);
                                const specLabel = specInfo?.effectiveLot !== undefined
                                  ? `${specInfo.brokerSymbol ? `${specInfo.brokerSymbol}${specInfo.usdtFallback ? (id ? ' · fallback USD' : ' · USD fallback') : ''} · ` : ''}${id ? 'lot efektif' : 'effective lot'} ${specInfo.effectiveLot}` +
                                    (specInfo.riskAmount !== undefined
                                      ? ` · ${id ? 'risiko' : 'risk'} ±${specInfo.currency === 'IDR' ? `Rp${Math.round(specInfo.riskAmount).toLocaleString(getDisplayLocale())}` : `$${specInfo.riskAmount.toFixed(2)}`}`
                                      : '')
                                  : null;
                                return (
                                  <button
                                    key={pair}
                                    type="button"
                                    disabled={specLocked}
                                    title={specInfo ? specInfo.reason : undefined}
                                    onClick={() => {
                                      if (!auto) {
                                        setApPresetDraft({ ...apPresetDraft, symbol: pair, symbols: [pair] });
                                        return;
                                      }
                                      const cur = apPresetDraft.symbols || [];
                                      const next = on ? cur.filter((x) => x !== pair) : [...cur, pair];
                                      if (!next.length) return;
                                      setApPresetDraft({ ...apPresetDraft, symbols: next, symbol: next[0] });
                                    }}
                                    className={`flex items-center justify-between gap-1 rounded-lg border px-2 py-1.5 text-left ${
                                      on
                                        ? 'border-amber-400 bg-amber-500/15 text-amber-100'
                                        : 'border-slate-700 text-slate-300'
                                    } ${specLocked ? 'opacity-50' : ''}`}
                                  >
                                    <span>
                                      <b>{pair}</b>
                                      <span className="block text-[9px] text-slate-400">
                                        {specLocked
                                          ? id ? 'terkunci · risiko lot efektif melewati batas' : 'locked · effective-lot risk over limit'
                                          : specLabel || AUTOPILOT_PAIR_LABEL[pair]}
                                      </span>
                                    </span>
                                    <span className={`grid h-4 w-4 flex-none place-items-center rounded text-[10px] font-black ${on ? 'bg-amber-500 text-black' : 'border border-slate-600'}`}>
                                      {on ? '✓' : ''}
                                    </span>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        ))}
                        <p className="mt-1.5 text-[10px] leading-relaxed text-slate-500">
                          {id
                            ? 'Semua crypto memakai simbol USDT broker (mis. BTCUSDTm); label pair tetap BTCUSD dst, nama broker asli tampil di tiap pair. Fallback USD hanya bila varian USDT tidak ada di akunmu. Lot efektif tiap pair = lot preset atau volume minimum broker (yang lebih besar), ditampilkan beserta estimasi risiko rupiahnya dari spek akun aslimu. Pair yang risiko lot efektifnya melewati batas rugi preset terkunci sebelum dicentang. Mira tidak boleh keluar dari centangmu.'
                            : 'New pairs activate only after broker symbol specs are read and minimum-lot risk fits your loss limit. Mira cannot leave your ticks.'}
                        </p>
                      </div>
                      <label className="flex items-center justify-between gap-2">
                        {id ? `Batas rugi harian (${apMoney})` : `Daily loss limit (${apMoney})`}
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          value={apGuardDraft.loss}
                          onChange={(e) => setApGuardDraft({ ...apGuardDraft, loss: e.target.value })}
                          className="w-32 rounded bg-slate-800 px-2 py-1 text-right"
                        />
                      </label>
                      <label className="flex items-center justify-between gap-2">
                        {id ? `Batas keuntungan harian (${apMoney})` : `Daily profit limit (${apMoney})`}
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          value={apGuardDraft.profit}
                          onChange={(e) => setApGuardDraft({ ...apGuardDraft, profit: e.target.value })}
                          className="w-32 rounded bg-slate-800 px-2 py-1 text-right"
                        />
                      </label>
                      <p className="text-[10px] leading-relaxed text-slate-500">
                        {id
                          ? 'Batas ini tersambung ke penjaga Maksimal Loss/Profit server yang sama dengan panel Target Harian, nominal mengikuti mata uang akun aktif. Tercapai = bot dikunci hari itu, reset 00.00 WIB.'
                          : 'These limits write to the same server Maksimal Loss/Profit guard as the Daily Target panel, in your active account currency.'}
                      </p>
                      <label className="flex items-center justify-between gap-2">
                        {id ? 'Maksimal posisi terbuka bersamaan (bukan per hari)' : 'Max simultaneous open positions (not per day)'}
                        <select
                          value={apPresetDraft.maxPositions}
                          onChange={(e) => setApPresetDraft({ ...apPresetDraft, maxPositions: Number(e.target.value) })}
                          className="rounded bg-slate-800 px-2 py-1"
                        >
                          {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((v) => (
                            <option key={v} value={v}>{v}</option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-center justify-between gap-2">
                        {id ? 'Lot maksimal' : 'Max lot'}
                        <select
                          value={apPresetDraft.maxLot}
                          onChange={(e) => setApPresetDraft({ ...apPresetDraft, maxLot: Number(e.target.value) })}
                          className="rounded bg-slate-800 px-2 py-1"
                        >
                          {[0.01, 0.02, 0.03, 0.05, 0.1].map((v) => (
                            <option key={v} value={v}>{v.toFixed(2)}</option>
                          ))}
                        </select>
                      </label>
                      {apIsReal && (apPresetDraft.maxLot > 0.01 || apPresetDraft.maxPositions > 2) && (
                        <label className="flex items-start gap-2 rounded-lg border border-amber-400/60 bg-amber-500/10 px-2.5 py-2 text-amber-100">
                          <input type="checkbox" checked={apRiskWarning || Boolean(apPresetDraft.riskWarningConfirmedAtMs)} onChange={(e) => setApRiskWarning(e.target.checked)} className="mt-0.5" />
                          <span>
                            <b>{id ? 'Peringatan risiko lot/posisi' : 'Lot/position risk warning'}</b>
                            <span className="block text-[10px] leading-relaxed">
                              {id
                                ? `Lot ${apPresetDraft.maxLot.toFixed(2)} = ${(apPresetDraft.maxLot / 0.01).toFixed(0)}x risiko lot 0,01 per posisi, dan ${apPresetDraft.maxPositions} posisi terbuka bersamaan (bukan per hari, termasuk posisi manual) bisa rugi bersamaan. Estimasi risiko SL per pair tampil di daftar pair di atas. Batas rugi harian presetmu ${apMoney}${Number(apGuardDraft.loss || 0).toLocaleString(getDisplayLocale())} tetap otoritas yang mengunci bot hari itu; risk gate menolak aktivasi yang risiko lot efektifnya melewati batas itu.`
                                : `Lot ${apPresetDraft.maxLot.toFixed(2)} multiplies per-position risk, and ${apPresetDraft.maxPositions} simultaneous positions can lose together. Your daily loss limit stays the hard guard.`}
                            </span>
                            <b className="block text-[11px]">{id ? 'Saya paham risikonya' : 'I understand the risk'}</b>
                          </span>
                        </label>
                      )}
                      <div className="flex items-center justify-between gap-2">
                        <span>{id ? 'Jam aktif WIB' : 'Active hours WIB'}</span>
                        <span className="flex items-center gap-1">
                          <select
                            value={apPresetDraft.startHourWib}
                            onChange={(e) => setApPresetDraft({ ...apPresetDraft, startHourWib: Number(e.target.value) })}
                            className="rounded bg-slate-800 px-1 py-1"
                          >
                            {Array.from({ length: 24 }, (_, h) => (
                              <option key={h} value={h}>{String(h).padStart(2, '0')}.00</option>
                            ))}
                          </select>
                          –
                          <select
                            value={apPresetDraft.endHourWib}
                            onChange={(e) => setApPresetDraft({ ...apPresetDraft, endHourWib: Number(e.target.value) })}
                            className="rounded bg-slate-800 px-1 py-1"
                          >
                            {Array.from({ length: 24 }, (_, h) => (
                              <option key={h} value={h}>{String(h).padStart(2, '0')}.00</option>
                            ))}
                          </select>
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {AUTOPILOT_CATEGORIES.map(([catId, label]) => {
                          const on = apPresetDraft.categories.includes(catId);
                          return (
                            <button
                              key={catId}
                              type="button"
                              onClick={() =>
                                setApPresetDraft({
                                  ...apPresetDraft,
                                  categories: on
                                    ? apPresetDraft.categories.filter((c) => c !== catId)
                                    : [...apPresetDraft.categories, catId],
                                })
                              }
                              className={`rounded-full px-2 py-1 ${on ? 'border border-amber-400 text-amber-200' : 'bg-slate-800 text-slate-500'}`}
                            >
                              {label}
                            </button>
                          );
                        })}
                      </div>
                      <label className="flex items-center justify-between gap-2">
                        {id ? 'Deadline EA maksimal (jam)' : 'Max EA deadline (hours)'}
                        <select
                          value={apPresetDraft.deadlineHours}
                          onChange={(e) => setApPresetDraft({ ...apPresetDraft, deadlineHours: Number(e.target.value) })}
                          className="rounded bg-slate-800 px-2 py-1"
                        >
                          {[2, 4, 8, 12, 24].map((v) => (
                            <option key={v} value={v}>{v}</option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-center justify-between gap-2">
                        <span>
                          {id ? 'Ambang skor aktivasi EA' : 'EA activation score threshold'}
                          <span className="block text-[10px] text-slate-500">
                            {id
                              ? 'EA hanya jalan bila skor pair (rezim, posisi harga, konfirmasi M5, ADX, spek/risiko) mencapai ambang ini. Default 70; lebih tinggi = lebih selektif.'
                              : 'EAs only run when the pair score reaches this threshold. Default 70.'}
                          </span>
                        </span>
                        <select
                          value={apPresetDraft.activationScoreThreshold ?? 70}
                          onChange={(e) => setApPresetDraft({ ...apPresetDraft, activationScoreThreshold: Number(e.target.value) })}
                          className="rounded bg-slate-800 px-2 py-1"
                        >
                          {[50, 55, 60, 65, 70, 75, 80, 85, 90].map((v) => (
                            <option key={v} value={v}>{v}/100</option>
                          ))}
                        </select>
                      </label>
                      <label className="flex items-start gap-2 rounded-lg border border-slate-700 bg-slate-900/60 px-2.5 py-2">
                        <input
                          type="checkbox"
                          checked={Boolean(apPresetDraft.allowGrid)}
                          onChange={(e) => setApPresetDraft({ ...apPresetDraft, allowGrid: e.target.checked })}
                          className="mt-0.5"
                        />
                        <span>
                          <b>{id ? 'Izinkan Mira memilih GRID' : 'Allow Mira to pick GRID'}</b>
                          <span className="block text-[10px] text-slate-500">
                            {id
                              ? 'Default mati. Bila nyala, Mira hanya boleh memilih GRID Micro saat rezim sideways/range dan skor mencapai ambang pola; tren/volatil ditolak risk gate. Lapisan grid maksimal maks posisi presetmu, satu arah bias, lot mengikuti presetmu.'
                              : 'Off by default. GRID Micro only in sideways/range regimes at/above the pattern score; trend/volatile is rejected by the risk gate.'}
                          </span>
                        </span>
                      </label>
                      <label className="flex items-center justify-between gap-2">
                        <span>
                          {id ? `Target profit per open posisi (${apMoney})` : `Profit target per open position (${apMoney})`}
                          <span className="block text-[10px] text-slate-500">
                            {id
                              ? '0 = mati. Contoh 13000: posisi bot autopilot menyentuh floating +Rp13.000, server menutupnya (GRID satu keranjang total), di atas setting ATR EA. Hasil bisa tidak persis nominal karena spread/gerak harga. Target/loss harian tetap mengunci hari itu.'
                              : '0 = off. Server closes the autopilot bot position at this floating profit (GRID as one basket), above the EA ATR settings. Fill may differ slightly due to spread/price moves.'}
                          </span>
                        </span>
                        <input
                          type="number"
                          inputMode="decimal"
                          min="0"
                          value={apPresetDraft.profitTargetPerPosition ?? 0}
                          onChange={(e) => setApPresetDraft({ ...apPresetDraft, profitTargetPerPosition: Number(e.target.value) })}
                          className="w-32 rounded bg-slate-800 px-2 py-1 text-right"
                        />
                      </label>
                      {apIsReal && (
                        <label className="flex items-start gap-2 rounded-lg border border-rose-500/50 bg-rose-500/10 px-2.5 py-2 text-rose-100">
                          <input
                            type="checkbox"
                            checked={apRealConsent || Boolean(apState.realConsentAtMs)}
                            onChange={(e) => setApRealConsent(e.target.checked)}
                            className="mt-0.5"
                          />
                          <span>
                            {id
                              ? 'Saya paham ini AKUN REAL: Mira akan mengaktifkan/mematikan EA di uang asli saya (lot dan maks posisi terbuka bersamaan sesuai preset pilihan saya). Trading bisa rugi, bukan janji profit. Posisi manual saya tidak disentuh, posisi terbuka tidak ditutup paksa oleh kill-switch.'
                              : 'I understand this is a REAL account: Mira will start/stop EAs with my real money (lot and simultaneous position limit as in my preset). Trading can lose money; no profit promise.'}
                          </span>
                        </label>
                      )}
                      <button
                        type="button"
                        disabled={apBusy}
                        onClick={() => void saveAutopilotPreset(apNeedsPresetFirst)}
                        className="w-full rounded-lg bg-amber-500 px-3 py-2 font-bold text-black disabled:opacity-50"
                      >
                        {apBusy
                          ? '…'
                          : apNeedsPresetFirst
                            ? id
                              ? 'Simpan & Nyalakan'
                              : 'Save & Turn On'
                            : id
                              ? 'Simpan Preset'
                              : 'Save Preset'}
                      </button>
                    </div>
                  )}
                </div>


                {/* Tahap 4 Mira Belajar: skor + jurnal + pelajaran + radar */}
                {apState.learning && (
                  <div className="rounded-xl border border-amber-400/25 bg-black/40 px-2.5 py-2 text-[11px] leading-relaxed text-slate-200">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-bold tracking-wide text-amber-200">
                        {id ? 'MIRA BELAJAR' : 'MIRA LEARNS'}
                        <span className="ml-1.5 text-[9px] font-semibold tracking-widest text-cyan-300">
                          {id ? 'TAHAP 4 · POWERED BY GPT ASTRA 6' : 'STAGE 4 · POWERED BY GPT ASTRA 6'}
                        </span>
                      </span>
                      <span
                        className="flex-none cursor-help rounded-full border border-slate-600 px-1.5 text-[10px] text-slate-400"
                        title={id
                          ? 'Tiap keputusan Mira dinilai sesudah 24 jam apa adanya: aktivasi EA dari hasil bersih riwayat bot/deals broker, keputusan Tahan dari pergerakan harga candle broker. Belum 24 jam = menunggu penilaian, hasil tidak terbaca ditulis jujur. Pelajaran dari jurnal dibaca Astra sebelum keputusan berikutnya; preset dan pagar kamu tidak berubah.'
                          : 'Every Mira decision is graded after 24 hours as-is: EA activations from bot/broker deal results, Hold decisions from broker candle price moves.'}
                      >?</span>
                    </div>
                    <div className="mt-1 text-slate-300">
                      {id ? 'Skor keputusan 7 hari: ' : '7-day decision score: '}
                      {apState.learning.score.evaluated > 0 ? (
                        <b className="text-amber-200">
                          {apState.learning.score.correct} {id ? 'dari' : 'of'} {apState.learning.score.evaluated} {id ? 'tepat' : 'correct'}
                        </b>
                      ) : (
                        <span>{apState.learning.score.note}</span>
                      )}
                      {apState.learning.score.evaluated > 0 && (
                        <span className="text-slate-400">
                          {' '}· {id ? 'Tahan benar' : 'correct holds'} {apState.learning.score.holdCorrect}x
                          {' '}· {id ? 'menunggu penilaian' : 'awaiting grading'} {apState.learning.score.waiting}
                          {' '}· {id ? 'kuota Astra terpakai' : 'Astra quota used'} {apState.learning.score.quotaUsed}/{apState.learning.score.quotaTotal}
                        </span>
                      )}
                    </div>
                    {Object.entries(apState.learning.score.netByCurrency).map(([cur, net]) => (
                      <div key={cur} className={net >= 0 ? 'text-emerald-300' : 'text-rose-300'}>
                        {id ? 'Hasil bersih EA pilihan Mira (7 hari): ' : 'Net result of Mira-chosen EAs (7 days): '}
                        {net >= 0 ? '+' : '-'}{cur === 'IDR' ? 'Rp' : cur === 'USD' ? '$' : `${cur} `}
                        {Math.abs(net).toLocaleString(getDisplayLocale())}
                      </div>
                    ))}
                    {apState.learning.journal.length > 0 && (
                      <div className="mt-1.5 space-y-1 border-t border-slate-700/60 pt-1.5">
                        <div className="text-[10px] font-bold tracking-widest text-slate-400">
                          {id ? 'JURNAL KEPUTUSAN' : 'DECISION JOURNAL'}
                        </div>
                        {apState.learning.journal.slice(0, 5).map((j) => (
                          <div key={j.id} className="flex items-start justify-between gap-2">
                            <span className="text-slate-300">
                              {wibDateTime(j.atMs)} ·{' '}
                              {AUTOPILOT_ACTION_LABEL[j.action] || j.action}
                              {j.strategyId ? ` ${j.strategyId}` : ''} {j.symbol}
                              {j.mode === 'real' ? ' · AKUN REAL' : ''}
                              {typeof j.activationScore === 'number' && (
                                <span className="block text-[10px] text-cyan-300">
                                  {id ? 'Skor aktivasi' : 'Activation score'} {Math.round(j.activationScore)}/100
                                  {j.activationThreshold ? ` (${id ? 'ambang' : 'threshold'} ${j.activationThreshold})` : ''}
                                </span>
                              )}
                              <span className="block text-[10px] text-slate-500">{j.note}</span>
                            </span>
                            <span className={`flex-none font-semibold ${
                              j.verdict === 'correct' ? 'text-emerald-300'
                                : j.verdict === 'wrong' ? 'text-rose-300'
                                  : 'text-slate-400'
                            }`}>
                              {j.verdict === 'correct' ? (id ? '✓ tepat' : '✓ correct')
                                : j.verdict === 'wrong' ? (id ? '✗ salah' : '✗ wrong')
                                  : j.verdict === 'unreadable' ? (id ? 'tidak terbaca' : 'unreadable')
                                    : (id ? 'menunggu 24 jam' : 'waiting 24h')}
                              {typeof j.netResult === 'number' && (
                                <span className="block text-right">
                                  {j.netResult >= 0 ? '+' : '-'}{j.netCurrency === 'IDR' ? 'Rp' : j.netCurrency === 'USD' ? '$' : `${j.netCurrency || ''} `}
                                  {Math.abs(j.netResult).toLocaleString(getDisplayLocale())}
                                </span>
                              )}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                    {apState.learning.lessons.length > 0 && (
                      <div className="mt-1.5 border-t border-slate-700/60 pt-1.5">
                        <div className="text-[10px] font-bold tracking-widest text-slate-400">
                          {id ? 'PELAJARAN MIRA' : "MIRA'S LESSONS"}
                        </div>
                        {apState.learning.lessons.map((l) => (
                          <div key={l.key} className="text-slate-300">“{l.text}”</div>
                        ))}
                      </div>
                    )}
                    <div className="mt-1.5 border-t border-slate-700/60 pt-1.5">
                      <div className="text-[10px] font-bold tracking-widest text-slate-400">
                        {id ? 'PAIR OTOMATIS' : 'AUTOMATIC PAIRS'}
                        {apState.learning.radarMode
                          ? (id ? ` · AKTIF, Mira memilih dari ${(apState.learning.symbols || []).join(' · ')}` : ' · ON, Mira picks from your ticks')
                          : (id ? ` · Manual ${apState.preset?.symbol || ''}` : ' · Manual single pair')}
                      </div>
                      {apState.learning.radarMode && apState.learning.radar ? (
                        <>
                          <div className="mt-1 flex flex-wrap gap-1.5">
                            {apState.learning.radar.pairs.map((p) => (
                              <span
                                key={p.symbol}
                                className={`rounded-full px-2 py-0.5 text-[10px] font-semibold ${
                                  p.best
                                    ? 'bg-amber-500 text-black'
                                    : 'border border-slate-700 text-slate-300'
                                }`}
                              >
                                {p.symbol}{' '}
                                {p.error ? (id ? 'dilewati' : 'skipped')
                                  : p.marketClosed ? (id ? 'pasar tutup' : 'market closed')
                                    : p.regimeLabel || p.regime || ''}
                                {typeof p.activationScore === 'number' ? ` · skor ${Math.round(p.activationScore)}` : ''}
                                {p.best ? ' ★' : ''}
                              </span>
                            ))}
                          </div>
                          <div className="mt-0.5 text-slate-400">{apState.learning.radar.note}</div>
                        </>
                      ) : (
                        <div className="text-slate-400">
                          {id
                            ? 'Pilih Otomatis di Atur Preset dan centang pair-nya (crypto BTC/ETH saja, pair crypto lain dinonaktifkan broker Exness) bila mau Mira memilih pair terbaik. Pagar lot/posisi/batas tetap sama.'
                            : 'Choose Automatic in Edit Preset and tick pairs (BTC/ETH crypto only, other crypto pairs are disabled by the Exness broker) to let Mira pick the best. Guards stay the same.'}
                        </div>
                      )}
                    </div>
                    <label className="mt-1.5 flex items-center justify-between gap-2 border-t border-slate-700/60 pt-1.5">
                      <span>
                        {id ? 'Laporan WA mingguan (Senin 08.00 WIB ke grupmu)' : 'Weekly WhatsApp report (Mon 08.00 WIB to your group)'}
                        <span className="block text-[10px] text-slate-500">
                          {id ? 'Ikut saklar master WA di Pengaturan; mati = tidak dikirim.' : 'Follows the master WhatsApp switch in Settings.'}
                        </span>
                      </span>
                      <input
                        type="checkbox"
                        checked={apState.learning.weeklyReportEnabled}
                        disabled={apBusy}
                        onChange={(e) => void apAct(() => apCall('/api/autopilot/settings', { weeklyReportEnabled: e.target.checked }))}
                        className="h-4 w-4 flex-none accent-amber-500"
                      />
                    </label>
                  </div>
                )}

                {(apState.runningAutopilotBots?.length || 0) > 0 && (
                  <div className="text-[11px] text-slate-300">
                    {apIsReal ? (id ? 'EA autopilot berjalan di AKUN REAL: ' : 'Autopilot EAs running on REAL account: ') : id ? 'EA autopilot berjalan di demo: ' : 'Autopilot EAs running on demo: '}
                    {apState.runningAutopilotBots!.map((b) => `${b.name} (${b.symbol})`).join(', ')}
                  </div>
                )}

                {apState.autoScan?.lastScanAtMs && (
                  <div className="rounded-xl border border-cyan-400/25 bg-cyan-400/5 px-2.5 py-2 text-[11px] leading-relaxed text-slate-200">
                    <div className="font-semibold text-cyan-200">
                      {id ? 'Auto scan' : 'Auto scan'} · {wibDateTime(apState.autoScan.lastScanAtMs)}
                      {apState.autoScan.regimeLabel
                        ? ` · ${apState.autoScan.symbol || ''} ${apState.autoScan.regimeLabel}`
                        : ''}
                      {apState.autoScan.suitableCategories.length
                        ? ` · ${id ? 'kategori cocok' : 'suitable'} ${apState.autoScan.suitableCategories.join(', ')}`
                        : ''}
                    </div>
                    {apState.autoScan.note && <div className="text-slate-300">{apState.autoScan.note}</div>}
                    {(apState.activationScores?.length || 0) > 0 && (
                      <div className="text-cyan-200">
                        {id ? 'Skor aktivasi' : 'Activation scores'} ({id ? 'ambang' : 'threshold'} {apState.activationThreshold ?? 70}):{' '}
                        {apState.activationScores!.map((x) => `${x.symbol} ${Math.round(x.score)}`).join(' · ')}
                      </div>
                    )}
                    <div className="text-slate-400">
                      {apState.autoScan.astraCalled
                        ? id
                          ? 'Astra dipanggil pada scan ini.'
                          : 'Astra was called on this scan.'
                        : id
                          ? 'Astra tidak dipanggil — kuota utuh.'
                          : 'Astra not called — quota untouched.'}
                      {apState.autoScan.nextScanAtMs
                        ? ` ${id ? 'Scan berikutnya' : 'Next scan'} ${wibDateTime(apState.autoScan.nextScanAtMs)}.`
                        : ''}
                    </div>
                  </div>
                )}

                {(apState.scanTriggers || []).filter((t) => t.status === 'waiting' || t.status === 'triggered').slice(0, 3).map((t) => (
                  <div key={t.id} className="rounded-xl border border-fuchsia-400/25 bg-fuchsia-400/5 px-2.5 py-2 text-[11px] leading-relaxed text-slate-200">
                    <div className="font-semibold text-fuchsia-200">
                      {t.status === 'triggered'
                        ? id ? 'Trigger scan terpicu' : 'Scan trigger fired'
                        : id ? 'Trigger scan menunggu' : 'Scan trigger waiting'} · {t.text}
                    </div>
                    <div className="text-slate-300">{t.reason}</div>
                    <div className="text-slate-400">
                      {t.status === 'triggered'
                        ? t.outcomeNote || (id ? 'Auto scan segar langsung jalan.' : 'A fresh auto-scan ran immediately.')
                        : id
                          ? `Server memantau harga broker tiap 1 menit, gratis tanpa kuota Astra. Berlaku sampai ${wibDateTime(t.expiresAtMs)}; jadwal scan 1 jam tetap pengaman.`
                          : `Server watches the broker price every minute, free. Valid until ${wibDateTime(t.expiresAtMs)}.`}
                    </div>
                  </div>
                ))}

                {apState.lastDecision && (
                  <div className="rounded-xl border border-amber-500/30 bg-amber-500/5 px-2.5 py-2 text-[11px] leading-relaxed text-slate-200">
                    <div className="font-semibold text-amber-200">
                      {id ? 'Keputusan terakhir' : 'Last decision'} · {wibDateTime(apState.lastDecision.atMs)} ·{' '}
                      {AUTOPILOT_SOURCE_LABEL[apState.lastDecision.source] || apState.lastDecision.source}
                    </div>
                    <div>
                      {AUTOPILOT_ACTION_LABEL[apState.lastDecision.decision.action] ||
                        apState.lastDecision.decision.action}
                      {apState.lastDecision.decision.strategyId
                        ? ` · ${apState.lastDecision.decision.strategyId}`
                        : ''}{' '}
                      · {apState.lastDecision.decision.symbol}
                    </div>
                    {typeof apState.lastDecision.activationScore === 'number' && (
                      <div className="text-cyan-200">
                        {id ? 'Skor aktivasi' : 'Activation score'} {apState.lastDecision.decision.symbol}{' '}
                        {Math.round(apState.lastDecision.activationScore)}/100
                        {apState.lastDecision.activationThreshold
                          ? ` (${id ? 'ambang preset' : 'preset threshold'} ${apState.lastDecision.activationThreshold})`
                          : ''}
                        {apState.lastDecision.activationScoreMissing?.length
                          ? ` · ${id ? 'kurang' : 'missing'}: ${apState.lastDecision.activationScoreMissing.join('; ')}`
                          : ''}
                      </div>
                    )}
                    <div className="text-slate-300">{apState.lastDecision.decision.reason}</div>
                    <div className={apState.lastDecision.gatePass ? 'text-emerald-300' : 'text-rose-300'}>
                      Risk gate:{' '}
                      {apState.lastDecision.gatePass
                        ? 'LOLOS'
                        : `DITOLAK — ${apState.lastDecision.gateReasons.join(' ')}`}
                    </div>
                    <div className="text-slate-400">
                      {AUTOPILOT_STATUS_LABEL[apState.lastDecision.status] || apState.lastDecision.status}
                      {apState.lastDecision.status === 'pending_approval' &&
                        (id ? ' — Setujui/Tolak di kartu rekomendasi chat di bawah.' : ' — approve/reject in the chat card below.')}
                    </div>
                  </div>
                )}

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    disabled={apBusy || !apState.enabled}
                    onClick={() => void runAutopilotCommand({ kind: 'decide' })}
                    className="rounded-lg bg-amber-500 px-3 py-2 text-[11px] font-bold text-black disabled:opacity-40"
                  >
                    {apBusy ? '…' : id ? 'Minta Keputusan' : 'Request Decision'}
                  </button>
                  <button
                    type="button"
                    disabled={apBusy}
                    onClick={() => void runAutopilotCommand({ kind: 'kill' })}
                    className="rounded-lg border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-[11px] font-bold text-rose-200 disabled:opacity-50"
                  >
                    {id ? 'Matikan Semua' : 'Kill Switch'}
                  </button>
                </div>

                {(apState.audit?.length || 0) > 0 && (
                  <details className="rounded-xl border border-slate-700 bg-slate-900/60 px-2.5 py-2">
                    <summary className="cursor-pointer text-[11px] font-semibold text-slate-200">
                      {id ? 'Audit log autopilot' : 'Autopilot audit log'}
                    </summary>
                    <div className="mt-1.5 space-y-1 text-[10px] leading-relaxed text-slate-400">
                      {apState.audit!.slice(0, 10).map((a, i) => (
                        <div key={i}>{wibDateTime(a.atMs)} · {a.detail}</div>
                      ))}
                    </div>
                  </details>
                )}
                {apState.disclaimer && (
                  <div className="text-[10px] leading-relaxed text-slate-500">{apState.disclaimer}</div>
                )}
              </div>
            )}
          </div>
        )}


        {locked ? (
          <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-3 overflow-y-auto px-6 py-8 text-center">
            <div className="flex h-14 w-14 items-center justify-center rounded-full border border-amber-400/40 bg-amber-500/10 text-amber-300">
              <Lock className="h-7 w-7" />
            </div>
            <p className="text-base font-bold text-amber-100">
              {id ? 'Asisten Mira terkunci di paket Basic' : 'Mira Assistant is locked on Basic'}
            </p>
            <div className="max-w-sm space-y-1 text-sm leading-relaxed text-slate-400">
              <p>{id ? 'Advanced: 500 balasan/bulan. Pro: 2.000/bulan.' : 'Advanced: 500 replies/month. Pro: 2,000/month.'}</p>
              <p>{id ? 'Basic (termasuk promo) belum termasuk.' : 'Basic (including promo) is not included.'}</p>
            </div>
            <div className="w-full max-w-sm">
              <p className="mb-2 text-xs font-semibold text-slate-300">
                {id ? 'Tanya fitur dulu sebelum upgrade (gratis, tanpa kuota):' : 'Ask about features first (free):'}
              </p>
              <div className="flex flex-wrap justify-center gap-1.5">
                {[
                  id ? 'Auto scan Autopilot berapa menit sekali?' : 'How often does Autopilot auto-scan?',
                  id ? 'Kuota Astra berapa?' : 'Astra quota?',
                  id ? 'Pair crypto apa saja?' : 'Which crypto pairs?',
                  id ? 'Autopilot Real aman?' : 'Is Autopilot Real safe?',
                  id ? 'Harga paket Pro berapa?' : 'Pro price?',
                ].map((q) => (
                  <button key={q} type="button" disabled={faqBusy} onClick={() => void askFeatureFaq(q)}
                    className="rounded-full border border-amber-400/40 bg-amber-500/10 px-3 py-1.5 text-xs font-semibold text-amber-200 disabled:opacity-50">
                    {q}
                  </button>
                ))}
              </div>
              {faqAnswer && (
                <p className="mt-3 rounded-2xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-left text-sm leading-relaxed text-slate-100">{faqAnswer}</p>
              )}
            </div>
            <button
              type="button"
              onClick={onOpenPlans}
              className="mt-1 rounded-full bg-amber-400 px-5 py-2.5 text-sm font-bold text-black transition hover:bg-amber-300"
            >
              {id ? 'Upgrade ke Advanced / Pro' : 'Upgrade to Advanced / Pro'}
            </button>
          </div>
        ) : (
          <>
            <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto overscroll-contain px-3 py-3">
              {messages.map((m, i) => (
                <div
                  key={i}
                  {...(m.role === 'user' ? { 'data-no-translate': true } : {})}
                  className={`max-w-[88%] whitespace-pre-wrap [overflow-wrap:anywhere] rounded-2xl px-3.5 py-2.5 text-sm leading-relaxed ${
                    m.role === 'user'
                      ? 'self-end bg-amber-400 font-medium text-black'
                      : 'self-start border border-slate-700/70 bg-slate-900 text-slate-100'
                  }`}
                >
                  {renderMessageText(m.text, language)}
                  {m.customDraft && (
                    <div className="mt-2.5 rounded-xl border border-amber-400/30 bg-black/50 px-3 py-2.5">
                      <p className="text-xs font-bold text-amber-200">
                        {id ? 'Draf bot CUSTOM (Belajar/demo dulu)' : 'CUSTOM bot draft (demo first)'}
                      </p>
                      <p className="mt-0.5 text-sm text-slate-100">
                        {m.customDraft.name}: {m.customDraft.symbol} {m.customDraft.timeframe},{' '}
                        {m.customDraft.fastIndicator}({m.customDraft.fastPeriod}) x{' '}
                        {m.customDraft.slowIndicator}({m.customDraft.slowPeriod})
                        {m.customDraft.confirmations?.length ? ` + ${m.customDraft.confirmations.length} konfirmasi` : ''}
                        , TP {m.customDraft.takeProfitPoints} poin, SL {m.customDraft.stopLossPoints} poin
                      </p>
                      {m.customDraft.note ? (
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-400">{m.customDraft.note}</p>
                      ) : null}
                      {m.customDraft.status === 'menunggu' ? (
                        <div className="mt-2 flex gap-2">
                          <button type="button" onClick={() => decideDraft(i, true)} className="flex items-center gap-1 rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-black hover:bg-amber-300">
                            <Check className="h-3.5 w-3.5" /> {id ? 'Setujui' : 'Approve'}
                          </button>
                          <button type="button" onClick={() => decideDraft(i, false)} className="flex items-center gap-1 rounded-full border border-slate-600 px-3.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800">
                            <X className="h-3.5 w-3.5" /> {id ? 'Abaikan' : 'Dismiss'}
                          </button>
                        </div>
                      ) : (
                        <p className="mt-1.5 text-[11px] font-semibold text-slate-400">
                          {m.customDraft.status === 'diterapkan'
                            ? id ? '✓ Diterapkan — tersimpan di Robot Saya (demo dulu).' : '✓ Applied — saved in My Robots (demo first).'
                            : id ? 'Diabaikan' : 'Dismissed'}
                        </p>
                      )}
                    </div>
                  )}
                  {m.proposal && (
                    <div className="mt-2.5 rounded-xl border border-amber-400/30 bg-black/50 px-3 py-2.5">
                      <p className="text-xs font-bold text-amber-200">
                        {id ? 'Usulan pengaturan bot' : 'Bot setting suggestion'}
                      </p>
                      <p className="mt-0.5 text-sm text-slate-100">{m.proposal.label}</p>
                      {m.proposal.status === 'menunggu' ? (
                        <div className="mt-2 flex gap-2">
                          <button
                            type="button"
                            onClick={() => decideProposal(i, true)}
                            className="flex items-center gap-1 rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-black hover:bg-amber-300"
                          >
                            <Check className="h-3.5 w-3.5" /> {id ? 'Setujui' : 'Approve'}
                          </button>
                          <button
                            type="button"
                            onClick={() => decideProposal(i, false)}
                            className="flex items-center gap-1 rounded-full border border-slate-600 px-3.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800"
                          >
                            <X className="h-3.5 w-3.5" /> {id ? 'Abaikan' : 'Dismiss'}
                          </button>
                        </div>
                      ) : (
                        <p className="mt-1.5 text-[11px] font-semibold text-slate-400">
                          {m.proposal.status === 'diterapkan'
                            ? id
                              ? '✓ Diterapkan ke draf konfigurasi bot'
                              : '✓ Applied to bot config draft'
                            : id
                              ? 'Diabaikan'
                              : 'Dismissed'}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ))}
              {sending && (
                <div className="flex items-center gap-3 self-start rounded-2xl border border-amber-400/25 bg-slate-900 px-3 py-2.5">
                  {MIRA_VIDEOS.kerja ? (
                    <video
                      className="h-14 w-14 flex-none rounded-xl object-cover"
                      src={MIRA_VIDEOS.kerja.video}
                      poster={MIRA_VIDEOS.kerja.poster}
                      autoPlay
                      muted
                      loop
                      playsInline
                      aria-label="Mira sedang bekerja"
                    />
                  ) : null}
                  <div>
                    <p className="text-sm font-semibold text-amber-200">
                      {id ? 'Mira sedang berpikir…' : 'Mira is thinking…'}
                    </p>
                    <p className="text-[11px] text-slate-400">
                      {id ? 'Membuat jawaban / draf bot…' : 'Preparing answer / bot draft…'}
                    </p>
                  </div>
                </div>
              )}
              {apState?.lastDecision &&
                (apState.lastDecision.status === 'pending_approval' ||
                  apDecidedId === apState.lastDecision.id) && (
                  <div className="w-[92%] self-start rounded-2xl border border-amber-400/40 bg-slate-900 px-3.5 py-3 text-sm leading-relaxed text-slate-100">
                    <p className="text-[11px] font-bold tracking-wider text-amber-300">
                      {id ? 'REKOMENDASI AUTOPILOT' : 'AUTOPILOT RECOMMENDATION'}
                    </p>
                    <p className="mt-1">
                      {AUTOPILOT_ACTION_LABEL[apState.lastDecision.decision.action] ||
                        apState.lastDecision.decision.action}
                      {apState.lastDecision.decision.strategyId
                        ? ` · ${apState.lastDecision.decision.strategyId}`
                        : ''}{' '}
                      · {apState.lastDecision.decision.symbol}
                    </p>
                    <p className="mt-0.5 text-[13px] text-slate-300">{apState.lastDecision.decision.reason}</p>
                    <p className={`mt-1 text-xs ${apState.lastDecision.gatePass ? 'text-emerald-300' : 'text-rose-300'}`}>
                      Risk gate: {apState.lastDecision.gatePass ? 'LOLOS' : `DITOLAK — ${apState.lastDecision.gateReasons.join(' ')}`}
                    </p>
                    {apState.lastDecision.status === 'pending_approval' ? (
                      <div className="mt-2 flex gap-2">
                        <button
                          type="button"
                          disabled={apBusy}
                          onClick={() => {
                            const decisionId = apState.lastDecision!.id;
                            void apAct(async () => {
                              const s = await apCall('/api/autopilot/approve', { decisionId });
                              if (s) setApDecidedId(decisionId);
                              return s;
                            });
                          }}
                          className="flex items-center gap-1 rounded-full bg-amber-400 px-3.5 py-1.5 text-xs font-bold text-black hover:bg-amber-300 disabled:opacity-50"
                        >
                          <Check className="h-3.5 w-3.5" /> {id ? 'Setujui' : 'Approve'}
                        </button>
                        <button
                          type="button"
                          disabled={apBusy}
                          onClick={() => {
                            const decisionId = apState.lastDecision!.id;
                            void apAct(async () => {
                              const s = await apCall('/api/autopilot/reject', { decisionId });
                              if (s) setApDecidedId(decisionId);
                              return s;
                            });
                          }}
                          className="flex items-center gap-1 rounded-full border border-slate-600 px-3.5 py-1.5 text-xs font-semibold text-slate-300 hover:bg-slate-800 disabled:opacity-50"
                        >
                          <X className="h-3.5 w-3.5" /> {id ? 'Tolak' : 'Reject'}
                        </button>
                      </div>
                    ) : (
                      <p className="mt-1.5 text-[11px] font-semibold text-slate-400">
                        {AUTOPILOT_STATUS_LABEL[apState.lastDecision.status] || apState.lastDecision.status}
                      </p>
                    )}
                  </div>
                )}
              <div ref={bottomRef} />
            </div>
            {status && !status.configured && (
              <p className="mx-3 mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {id
                  ? 'Asisten Mira belum aktif di server.'
                  : 'Mira Assistant is not active on the server yet.'}
              </p>
            )}
            {error && (
              <p className="mx-3 mb-2 rounded-xl border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-xs text-rose-200">
                {error}
              </p>
            )}
            <div className="flex shrink-0 items-end gap-2 border-t border-amber-400/15 px-3 py-2.5">
              <textarea
                value={input}
                onChange={(e) => setInput(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void send();
                  }
                }}
                rows={1}
                maxLength={2000}
                placeholder={id ? 'Tanya Mira…' : 'Ask Mira…'}
                className="max-h-28 min-h-[42px] min-w-0 flex-1 resize-none rounded-2xl border border-slate-700 bg-slate-900 px-3.5 py-2.5 text-sm text-slate-100 outline-none placeholder:text-slate-500 focus:border-amber-400/60"
              />
              <button
                type="button"
                onClick={() => void send()}
                disabled={sending || !input.trim()}
                aria-label={id ? 'Kirim' : 'Send'}
                className="flex h-[42px] w-[42px] items-center justify-center rounded-full bg-amber-400 text-black transition hover:bg-amber-300 disabled:opacity-40"
              >
                <Send className="h-4.5 w-4.5" />
              </button>
            </div>
            <p className="shrink-0 px-4 pb-2 text-center text-[10px] leading-relaxed text-slate-500">
              {status
                ? id
                  ? `Kuota chat ${status.remaining}/${status.quota} · perintah autopilot tidak memotong kuota chat · edukasi saja, bukan janji profit.`
                  : `Chat quota ${status.remaining}/${status.quota} · autopilot commands don't use chat quota · education only.`
                : id
                  ? 'Edukasi saja. Bukan saran investasi / janji profit.'
                  : 'Education only. Not investment advice / profit promise.'}
            </p>
          </>
        )}
      </div>
      {autopilotSplash}
      {deck.overlay}
    </div>
  );
}
