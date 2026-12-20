import type { ClosedTrade, Language } from '../types/trading';

/**
 * Jurnal hasil: ringkasan order tertutup + label alasan tutup
 * bahasa manusia. Alasan yang tidak tercatat tampil "—",
 * tidak pernah ditebak dari untung/ruginya.
 */

export interface JournalPeriodSummary {
  total: number;
  wins: number;
  losses: number;
  breakeven: number;
  netPnl: number;
}

export interface TradeJournalSummary {
  last7Days: JournalPeriodSummary;
  allTime: JournalPeriodSummary;
}

const DAY_MS = 24 * 60 * 60 * 1000;

function summarizePeriod(trades: ClosedTrade[]): JournalPeriodSummary {
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let netPnl = 0;
  for (const tr of trades) {
    if (tr.pnl > 0) wins += 1;
    else if (tr.pnl < 0) losses += 1;
    else breakeven += 1;
    netPnl += tr.pnl;
  }
  return {
    total: trades.length,
    wins,
    losses,
    breakeven,
    netPnl: Number(netPnl.toFixed(2)),
  };
}

export function summarizeTradeJournal(
  trades: ClosedTrade[],
  now: number = Date.now()
): TradeJournalSummary {
  const since = now - 7 * DAY_MS;
  return {
    last7Days: summarizePeriod(trades.filter((tr) => tr.closedAt >= since)),
    allTime: summarizePeriod(trades),
  };
}

export function formatCloseReasonHuman(
  reason: ClosedTrade['reason'] | string | undefined,
  language: Language
): string {
  switch (reason) {
    case 'TP_HIT':
      return language === 'id' ? 'Kena target untung (TP)' : 'Hit profit target (TP)';
    case 'STOP_LOSS':
      return language === 'id' ? 'Kena batas rugi (SL)' : 'Hit loss limit (SL)';
    case 'MANUAL_CLOSE':
      return language === 'id' ? 'Ditutup manual' : 'Closed manually';
    case 'KILL_SWITCH':
      return language === 'id' ? 'Ditutup tombol darurat' : 'Closed by emergency button';
    case 'GRID_CYCLE':
      return language === 'id' ? 'Siklus grid selesai' : 'Grid cycle completed';
    case 'SMART_CLOSE':
      // Data lama: jalur tutup persisnya tidak tercatat, jadi netral saja.
      return language === 'id' ? 'Order ditutup' : 'Order closed';
    default:
      return '—';
  }
}

export function formatSignedMoney(value: number): string {
  const sign = value >= 0 ? '+' : '-';
  return `${sign}$${Math.abs(value).toFixed(2)}`;
}
