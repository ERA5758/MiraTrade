// ---------------------------------------------------------------------------
// Analitik EA scalping + Mira AI Scanner Pro (27 Des 2026).
//
// Modul murni bersama server & klien:
// - Agregasi performa per EA dari riwayat order demo forward test sistem.
// - Ringkasan jurnal scanner (lolos vs ditahan + hasil akhir terhubung).
//
// Kejujuran data:
// - Semua angka adalah RIWAYAT DEMO, bukan janji profit/winrate.
// - Sampel < MIN_SAMPLE order/sinyal diberi label data belum cukup dan
//   tidak boleh dipamerkan sebagai unggulan.
// - Hasil sinyal ditahan hanya dihitung dari shadow outcome yang benar-
//   benar disimulasikan dari data harga sesudah sinyal; bila belum ada,
//   dilaporkan belum dapat dihitung, tidak dikarang.
// ---------------------------------------------------------------------------

import type {
  ScannerJournalEntry,
  ScalpingStrategyId,
} from '../types/trading.ts';
import { SCALPING_PRESETS, SHADOW_EVALUATION_CRITERIA } from './scalping.ts';

/** Di bawah jumlah ini, statistik dianggap data belum cukup. */
export const EA_MIN_SAMPLE = 20;

/** Satu order demo tertutup dari forward test sistem (bukan akun pengguna). */
export interface ForwardTradeRecord {
  id: string;
  strategyId: ScalpingStrategyId;
  symbol: string;
  timeframe: string;
  side: 'BUY' | 'SELL';
  lot: number;
  entryPrice: number;
  exitPrice: number;
  /** PnL demo USD pada lot forward test tetap. */
  pnl: number;
  /** Hasil dalam kelipatan risiko awal (R). */
  rMultiple: number;
  openedAt: number;
  closedAt: number;
  reason: 'TP_HIT' | 'STOP_LOSS' | 'TIME_STOP';
}

export interface EaPerformance {
  strategyId: ScalpingStrategyId;
  name: string;
  symbol: string;
  timeframe: string;
  sessionLabel: string;
  closedOrders: number;
  wins: number;
  losses: number;
  /** Persen 0-100; null bila belum ada order tertutup. */
  winratePct: number | null;
  /** Gross profit / gross loss; null bila belum ada loss atau order. */
  profitFactor: number | null;
  netPnlUsd: number;
  netR: number;
  /** Rata-rata R per order tertutup; null bila belum ada order. */
  avgR: number | null;
  /** Shadow forward demo: belum lolos katalog, bukan EA yang dijual. */
  shadow: boolean;
  /** Drawdown terbesar kurva ekuitas demo (USD, positif = besarnya turun). */
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  /** Drawdown terbesar kurva R (peak-to-trough); 25R = 25% pada risiko 1%/trade. */
  maxDrawdownR: number;
  pnl7dUsd: number;
  orders7d: number;
  pnl30dUsd: number;
  orders30d: number;
  lastTradeAt: number | null;
  /** true bila sampel >= EA_MIN_SAMPLE. */
  enoughData: boolean;
}

const DAY_MS = 24 * 60 * 60_000;
const round2 = (v: number) => Number(v.toFixed(2));

function summarizeTrades(trades: ForwardTradeRecord[]): {
  wins: number;
  losses: number;
  grossProfit: number;
  grossLoss: number;
  netPnl: number;
  netR: number;
  maxDrawdownUsd: number;
  maxDrawdownPct: number;
  maxDrawdownR: number;
} {
  const sorted = [...trades].sort((a, b) => a.closedAt - b.closedAt);
  let wins = 0;
  let losses = 0;
  let grossProfit = 0;
  let grossLoss = 0;
  let equity = 0;
  let peak = 0;
  let maxDd = 0;
  let maxDdPct = 0;
  let equityR = 0;
  let peakR = 0;
  let maxDdR = 0;
  for (const t of sorted) {
    if (t.pnl > 0) {
      wins += 1;
      grossProfit += t.pnl;
    } else if (t.pnl < 0) {
      losses += 1;
      grossLoss += -t.pnl;
    }
    equity += t.pnl;
    equityR += Number.isFinite(t.rMultiple) ? t.rMultiple : 0;
    if (equityR > peakR) peakR = equityR;
    if (peakR - equityR > maxDdR) maxDdR = peakR - equityR;
    if (equity > peak) peak = equity;
    const dd = peak - equity;
    if (dd > maxDd) {
      maxDd = dd;
      // Persen terhadap saldo demo awal forward test per EA ($10.000).
      maxDdPct = (dd / 10_000) * 100;
    }
  }
  return {
    wins,
    losses,
    grossProfit,
    grossLoss,
    netPnl: equity,
    netR: sorted.reduce((acc, t) => acc + (Number.isFinite(t.rMultiple) ? t.rMultiple : 0), 0),
    maxDrawdownUsd: maxDd,
    maxDrawdownPct: maxDdPct,
    maxDrawdownR: maxDdR,
  };
}

/**
 * Performa EA katalog aktif dari riwayat forward test; EA aktif tanpa
 * order tetap tampil. EA shadow forward demo tampil berlabel shadow
 * walau belum ada order. EA nonaktif lain hanya tampil bila punya
 * riwayat trade (mis. Ichimoku); prototipe gagal gerbang selain
 * shadow tidak tampil seolah katalog.
 */
export function aggregateEaPerformance(
  trades: ForwardTradeRecord[],
  nowMs: number
): EaPerformance[] {
  return SCALPING_PRESETS.filter(
    (preset) =>
      !preset.disabled ||
      preset.shadowForward ||
      trades.some((t) => t.strategyId === preset.id)
  ).map((preset) => {
    const own = trades.filter((t) => t.strategyId === preset.id);
    const s = summarizeTrades(own);
    const inWindow = (days: number) =>
      own.filter((t) => t.closedAt >= nowMs - days * DAY_MS);
    const w7 = inWindow(7);
    const w30 = inWindow(30);
    const lastTradeAt = own.length
      ? Math.max(...own.map((t) => t.closedAt))
      : null;
    return {
      strategyId: preset.id,
      name: preset.name,
      symbol: preset.defaultSymbol,
      timeframe: preset.defaultTimeframe,
      sessionLabel: preset.sessionLabel,
      closedOrders: own.length,
      wins: s.wins,
      losses: s.losses,
      winratePct: own.length ? round2((s.wins / own.length) * 100) : null,
      profitFactor:
        own.length && s.grossLoss > 0 ? round2(s.grossProfit / s.grossLoss) : null,
      netPnlUsd: round2(s.netPnl),
      netR: round2(s.netR),
      avgR: own.length ? Number((s.netR / own.length).toFixed(3)) : null,
      shadow: Boolean(preset.shadowForward),
      maxDrawdownUsd: round2(s.maxDrawdownUsd),
      maxDrawdownPct: round2(s.maxDrawdownPct),
      maxDrawdownR: round2(s.maxDrawdownR),
      pnl7dUsd: round2(w7.reduce((acc, t) => acc + t.pnl, 0)),
      orders7d: w7.length,
      pnl30dUsd: round2(w30.reduce((acc, t) => acc + t.pnl, 0)),
      orders30d: w30.length,
      lastTradeAt,
      enoughData: own.length >= EA_MIN_SAMPLE,
    };
  });
}

export type EaSortKey = 'netR' | 'winrate' | 'profitFactor' | 'orders' | 'recent';

/**
 * Urutkan dashboard. EA data belum cukup selalu di bawah EA yang
 * datanya cukup, supaya sampel kecil tidak tampil sebagai unggulan.
 */
export function sortEaPerformance(
  rows: EaPerformance[],
  key: EaSortKey
): EaPerformance[] {
  const value = (r: EaPerformance): number => {
    switch (key) {
      case 'winrate': return r.winratePct ?? -1;
      case 'profitFactor': return r.profitFactor ?? -1;
      case 'orders': return r.closedOrders;
      case 'recent': return r.lastTradeAt ?? 0;
      default: return r.netR;
    }
  };
  return [...rows].sort((a, b) => {
    // Shadow belum lolos katalog: selalu di bawah EA katalog, tidak
    // pernah tampil sebagai unggulan walau angkanya sedang bagus.
    if (a.shadow !== b.shadow) return a.shadow ? 1 : -1;
    if (a.enoughData !== b.enoughData) return a.enoughData ? -1 : 1;
    return value(b) - value(a);
  });
}

export interface ShadowEvaluation {
  /** Kriteria penilaian ulang sudah tercapai (30 trade atau 60 hari). */
  due: boolean;
  dueReason: 'trades' | 'days' | null;
  closedTrades: number;
  daysRunning: number;
  /** Hanya bermakna bila due; null sebelum due. */
  passesCatalogGate: boolean | null;
  criteria: typeof SHADOW_EVALUATION_CRITERIA;
}

/**
 * Nilai shadow terhadap kriteria yang dinyatakan di muka. Sebelum due
 * tidak ada vonis lolos/gagal dan tidak ada promosi katalog.
 */
export function evaluateShadowForward(input: {
  closedTrades: number;
  startedAt: number | null;
  nowMs: number;
  profitFactor: number | null;
  avgR: number | null;
  maxDrawdownR: number;
}): ShadowEvaluation {
  const c = SHADOW_EVALUATION_CRITERIA;
  const daysRunning = input.startedAt
    ? Math.max(0, Math.floor((input.nowMs - input.startedAt) / DAY_MS))
    : 0;
  const dueByTrades = input.closedTrades >= c.minClosedTrades;
  const dueByDays = Boolean(input.startedAt) && daysRunning >= c.maxDays;
  const due = dueByTrades || dueByDays;
  return {
    due,
    dueReason: dueByTrades ? 'trades' : dueByDays ? 'days' : null,
    closedTrades: input.closedTrades,
    daysRunning,
    passesCatalogGate: due
      ? input.profitFactor !== null &&
        input.profitFactor > c.minProfitFactor &&
        input.avgR !== null &&
        input.avgR > 0 &&
        input.maxDrawdownR < c.maxDrawdownR
      : null,
    criteria: c,
  };
}

// --- Analitik jurnal Scanner Pro ---------------------------------------------

export interface ScannerOutcomeGroup {
  /** Sinyal dalam kelompok ini. */
  signals: number;
  /** Sinyal yang hasil akhirnya sudah diketahui. */
  resolved: number;
  wins: number;
  losses: number;
  winratePct: number | null;
  netPnlUsd: number;
  netR: number;
  avgScore: number | null;
  enoughData: boolean;
}

export interface ScannerAnalytics {
  days: number;
  totalSignals: number;
  passed: number;
  held: number;
  pendingApproval: number;
  infoMode: number;
  errors: number;
  avgScorePassed: number | null;
  avgScoreHeld: number | null;
  /** Hasil posisi yang benar-benar dibuka sesudah sinyal lolos/disetujui/info. */
  openedOutcome: ScannerOutcomeGroup;
  /** Shadow outcome sinyal ditahan (simulasi harga sesudah sinyal). */
  heldShadowOutcome: ScannerOutcomeGroup;
  /** Sinyal ditahan yang shadow outcome-nya belum dapat dihitung. */
  heldShadowUnresolved: number;
  perEa: Array<{
    strategyId: ScalpingStrategyId;
    name: string;
    signals: number;
    passed: number;
    held: number;
    avgScore: number | null;
  }>;
  topHoldReasons: Array<{ label: string; count: number }>;
  enoughData: boolean;
}

function outcomeGroup(
  entries: ScannerJournalEntry[],
  pnlOf: (e: ScannerJournalEntry) => number | undefined,
  rOf: (e: ScannerJournalEntry) => number | undefined
): ScannerOutcomeGroup {
  const resolvedEntries = entries.filter((e) => pnlOf(e) !== undefined);
  const wins = resolvedEntries.filter((e) => (pnlOf(e) || 0) > 0).length;
  const losses = resolvedEntries.filter((e) => (pnlOf(e) || 0) < 0).length;
  return {
    signals: entries.length,
    resolved: resolvedEntries.length,
    wins,
    losses,
    winratePct: resolvedEntries.length
      ? round2((wins / resolvedEntries.length) * 100)
      : null,
    netPnlUsd: round2(resolvedEntries.reduce((acc, e) => acc + (pnlOf(e) || 0), 0)),
    netR: round2(resolvedEntries.reduce((acc, e) => acc + (rOf(e) || 0), 0)),
    avgScore: entries.length
      ? round2(entries.reduce((acc, e) => acc + e.score, 0) / entries.length)
      : null,
    enoughData: resolvedEntries.length >= EA_MIN_SAMPLE,
  };
}

const isPassed = (e: ScannerJournalEntry) =>
  e.status === 'PASSED' || e.status === 'APPROVED';
const isHeld = (e: ScannerJournalEntry) =>
  e.status === 'HELD' || e.status === 'REJECTED' || e.status === 'EXPIRED';

/**
 * Ringkasan jurnal scanner satu periode. Hasil sinyal lolos dari
 * outcomePnl posisi yang terhubung; hasil sinyal ditahan dari
 * shadowOutcomePnl yang disimulasikan server dari harga sesudah
 * sinyal. Keduanya tidak pernah dikarang bila datanya belum ada.
 */
export function summarizeScannerJournal(
  entries: ScannerJournalEntry[],
  days: number,
  nowMs: number
): ScannerAnalytics {
  const inPeriod = entries.filter((e) => e.createdAt >= nowMs - days * DAY_MS);
  const passedEntries = inPeriod.filter(isPassed);
  const heldEntries = inPeriod.filter(isHeld);
  // Mode Info Saja: posisi tetap dibuka walau status HELD, hasilnya
  // masuk kelompok posisi dibuka, bukan shadow sinyal ditahan.
  const openedEntries = inPeriod.filter(
    (e) => isPassed(e) || (e.mode === 'INFO' && e.positionId)
  );
  const heldShadowEntries = heldEntries.filter(
    (e) => !(e.mode === 'INFO' && e.positionId)
  );
  const avgScore = (list: ScannerJournalEntry[]) =>
    list.length ? round2(list.reduce((acc, e) => acc + e.score, 0) / list.length) : null;

  const perEaMap = new Map<ScalpingStrategyId, ScannerJournalEntry[]>();
  for (const e of inPeriod) {
    const list = perEaMap.get(e.strategyId) || [];
    list.push(e);
    perEaMap.set(e.strategyId, list);
  }
  const perEa = [...perEaMap.entries()]
    .map(([strategyId, list]) => ({
      strategyId,
      name: list[0]?.strategyName || strategyId,
      signals: list.length,
      passed: list.filter(isPassed).length,
      held: list.filter(isHeld).length,
      avgScore: avgScore(list),
    }))
    .sort((a, b) => b.signals - a.signals);

  const reasonCounts = new Map<string, number>();
  for (const e of heldEntries) {
    for (const check of e.checks || []) {
      if (check.status === 'FAIL' || check.status === 'WARN') {
        reasonCounts.set(check.label, (reasonCounts.get(check.label) || 0) + 1);
      }
    }
  }
  const topHoldReasons = [...reasonCounts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => b.count - a.count)
    .slice(0, 5);

  const heldShadowOutcome = outcomeGroup(
    heldShadowEntries,
    (e) => e.shadowOutcomePnl,
    (e) => e.shadowOutcomeR
  );

  return {
    days,
    totalSignals: inPeriod.length,
    passed: passedEntries.length,
    held: heldEntries.length,
    pendingApproval: inPeriod.filter((e) => e.status === 'PENDING_APPROVAL').length,
    infoMode: inPeriod.filter((e) => e.mode === 'INFO').length,
    errors: inPeriod.filter((e) => e.status === 'ERROR').length,
    avgScorePassed: avgScore(passedEntries),
    avgScoreHeld: avgScore(heldEntries),
    openedOutcome: outcomeGroup(
      openedEntries,
      (e) => e.outcomePnl,
      (e) =>
        e.outcomePnl !== undefined && e.riskUsd > 0
          ? e.outcomePnl / e.riskUsd
          : undefined
    ),
    heldShadowOutcome,
    heldShadowUnresolved: heldShadowEntries.length - heldShadowOutcome.resolved,
    perEa,
    topHoldReasons,
    enoughData: inPeriod.length >= EA_MIN_SAMPLE,
  };
}

/**
 * Shadow outcome sinyal scanner yang ditahan: simulasikan entry/SL/TP
 * yang sama pada candle sesudah candle sinyal. TP/SL mana tersentuh
 * duluan menentukan hasil; bila keduanya tersentuh dalam satu candle,
 * diasumsikan SL duluan (konservatif). Sesudah maxBars candle tanpa
 * sentuhan, ditutup TIME_STOP pada close candle terakhir.
 * Mengembalikan null bila data harga sesudah sinyal belum cukup —
 * hasil tidak dikarang.
 */
export function simulateShadowOutcome(
  entry: Pick<
    ScannerJournalEntry,
    'side' | 'entryPrice' | 'stopLoss' | 'takeProfit' | 'riskUsd' | 'signalBarTime'
  >,
  candlesAfterSignal: Array<{ time: number; high: number; low: number; close: number }>,
  maxBars = 96
): { pnl: number; rMultiple: number; reason: 'TP_HIT' | 'STOP_LOSS' | 'TIME_STOP' } | null {
  const slDist = Math.abs(entry.entryPrice - entry.stopLoss);
  const tpDist = Math.abs(entry.takeProfit - entry.entryPrice);
  if (!(slDist > 0) || !(tpDist > 0) || !(entry.riskUsd > 0)) return null;
  const bars = candlesAfterSignal
    .filter((c) => c.time > entry.signalBarTime)
    .sort((a, b) => a.time - b.time)
    .slice(0, maxBars);
  if (bars.length === 0) return null;
  // Candle pertama harus benar-benar candle berikutnya; celah besar
  // berarti data sesudah sinyal tidak lengkap, jangan disimulasikan.
  const firstGapSec = bars[0].time - entry.signalBarTime;
  if (firstGapSec > 24 * 60 * 60) return null;
  for (const bar of bars) {
    const hitSl =
      entry.side === 'BUY' ? bar.low <= entry.stopLoss : bar.high >= entry.stopLoss;
    const hitTp =
      entry.side === 'BUY' ? bar.high >= entry.takeProfit : bar.low <= entry.takeProfit;
    if (hitSl) {
      return { pnl: round2(-entry.riskUsd), rMultiple: -1, reason: 'STOP_LOSS' };
    }
    if (hitTp) {
      const r = tpDist / slDist;
      return { pnl: round2(entry.riskUsd * r), rMultiple: round2(r), reason: 'TP_HIT' };
    }
  }
  if (bars.length < maxBars) return null; // masih berjalan, belum ada hasil
  const last = bars[bars.length - 1];
  const move =
    entry.side === 'BUY' ? last.close - entry.entryPrice : entry.entryPrice - last.close;
  const r = move / slDist;
  return { pnl: round2(entry.riskUsd * r), rMultiple: round2(r), reason: 'TIME_STOP' };
}
