export interface BotWinRateStats {
  wins: number;
  losses: number;
  total: number;
  /** null when the bot has no closed trades yet — never shown as 0%. */
  winRatePct: number | null;
}

/**
 * Win rate from this bot's closed trades only: wins (pnl > 0) divided by
 * total closed trades. Breakeven trades (pnl === 0) count in the total but
 * are neither wins nor losses. Historical result only, not a promise.
 */
export function computeBotWinRate(
  closedTrades: ReadonlyArray<{ pnl: number }>
): BotWinRateStats {
  const total = closedTrades.length;
  const wins = closedTrades.filter((tr) => tr.pnl > 0).length;
  const losses = closedTrades.filter((tr) => tr.pnl < 0).length;
  return {
    wins,
    losses,
    total,
    winRatePct: total > 0 ? (wins / total) * 100 : null,
  };
}

export function formatBotWinRate(stats: BotWinRateStats, isId: boolean): string {
  if (stats.winRatePct === null) {
    return isId ? 'Belum ada data' : 'No data yet';
  }
  const pct = Number.isInteger(stats.winRatePct)
    ? String(stats.winRatePct)
    : stats.winRatePct.toFixed(1);
  return isId
    ? `${pct}% dari ${stats.total} order`
    : `${pct}% of ${stats.total} orders`;
}
