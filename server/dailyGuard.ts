/**
 * Penjaga server Maksimal Profit + Maksimal Loss harian per akun real.
 *
 * Definisi P&L harian = P&L tertutup bot hari ini (WIB) + floating posisi
 * bot terbuka, dalam mata uang akun. Posisi/pending manual (komentar
 * broker bukan MiraTrade-BOT-xxx) tidak dihitung dan tidak disentuh.
 * Berlaku semua akun real terhubung yang mengaktifkan batasnya.
 */

export interface DailyGuardConfig {
  profitEnabled: boolean;
  profitUnit: 'USD' | 'PCT';
  /** Nominal target profit mata uang akun (field lama bernama usd). */
  profitAmount: number;
  profitPct: number;
  maxLossEnabled: boolean;
  maxLoss: number;
  currency: string;
  updatedAt: number;
}

export function wibDayStartMs(nowMs: number): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(nowMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  return Date.UTC(get('year'), get('month') - 1, get('day')) - 7 * 3_600_000;
}

export function wibDayKey(nowMs: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(nowMs));
}

function amount(raw: unknown): number {
  const v = Number(raw);
  if (!Number.isFinite(v) || v <= 0) return 0;
  return Number(Math.min(v, 1_000_000_000).toFixed(2));
}

export function normalizeDailyGuardConfig(raw: unknown, nowMs = Date.now()): DailyGuardConfig {
  const r = (raw || {}) as Record<string, unknown>;
  return {
    profitEnabled: Boolean(r.enabled ?? r.profitEnabled),
    profitUnit: r.unit === 'PCT' || r.profitUnit === 'PCT' ? 'PCT' : 'USD',
    profitAmount: amount(r.usd ?? r.profitAmount),
    profitPct: Math.min(1000, Math.max(0, Number(r.pct ?? r.profitPct) || 0)),
    maxLossEnabled: Boolean(r.maxLossEnabled),
    maxLoss: amount(r.maxLoss),
    currency: String(r.currency || 'USD').toUpperCase().slice(0, 8),
    updatedAt: nowMs,
  };
}

export interface DailyGuardLock {
  dayKey: string; hit: 'PROFIT' | 'LOSS'; at: number; notified: boolean;
  limit?: number; dailyPnl?: number;
}

/**
 * Kunci dibuka bila pengaturan panel diubah sesudah kunci dibuat dan
 * P&L bot hari ini belum mencapai batas yang berlaku sekarang
 * (mis. Maksimal Loss dinaikkan Rp50.000 -> Rp100.000 sedangkan
 * P&L -Rp51.510). Kunci lama tanpa field limit memakai updatedAt
 * panel sebagai bukti batas sekarang. Tanpa perubahan batas, kunci
 * tetap berlaku sampai reset 00.00 WIB.
 */
export function shouldUnlockDailyGuard(
  lock: DailyGuardLock, c: DailyGuardConfig, ev: DailyGuardEvaluation
): boolean {
  if (ev.hit) return false;
  const currentLimit = lock.hit === 'LOSS' ? ev.lossLimit : ev.profitLimit;
  if (typeof lock.limit === 'number' && lock.limit > 0) {
    return currentLimit === 0 || currentLimit > lock.limit;
  }
  return c.updatedAt > lock.at;
}

export function dailyGuardActive(c: DailyGuardConfig): boolean {
  return (c.profitEnabled && (c.profitAmount > 0 || c.profitPct > 0)) ||
    (c.maxLossEnabled && c.maxLoss > 0);
}

export interface DailyGuardEvaluation {
  hit: 'PROFIT' | 'LOSS' | null;
  dailyPnl: number;
  profitLimit: number;
  lossLimit: number;
}

export function evaluateDailyGuard(
  c: DailyGuardConfig, realized: number, floating: number, balance: number
): DailyGuardEvaluation {
  const dailyPnl = Number((Number(realized || 0) + Number(floating || 0)).toFixed(2));
  const profitLimit = c.profitEnabled
    ? c.profitUnit === 'PCT'
      ? Number(((Math.max(0, balance) * c.profitPct) / 100).toFixed(2))
      : c.profitAmount
    : 0;
  const lossLimit = c.maxLossEnabled ? c.maxLoss : 0;
  return {
    hit: lossLimit > 0 && dailyPnl <= -lossLimit ? 'LOSS'
      : profitLimit > 0 && dailyPnl >= profitLimit ? 'PROFIT' : null,
    dailyPnl, profitLimit, lossLimit,
  };
}

/** Komentar broker order bot MiraTrade. */
export function isBotComment(comment: unknown): boolean {
  return /^MiraTrade-BOT-\d{3,4}$/.test(String(comment || '').trim());
}

export interface GuardPosition { id: string; comment?: string; unrealizedProfit?: number }
export interface GuardTrade { pnl: number; closedAt: number; comment?: string }

export function botFloatingPnl(positions: GuardPosition[]): number {
  return Number(positions.filter((p) => isBotComment(p.comment))
    .reduce((s, p) => s + Number(p.unrealizedProfit || 0), 0).toFixed(2));
}

export function botRealizedToday(trades: GuardTrade[], nowMs: number): number {
  const start = wibDayStartMs(nowMs);
  return Number(trades.filter((t) => t.closedAt >= start && /BOT-\d{3,4}/i.test(t.comment || ''))
    .reduce((s, t) => s + Number(t.pnl || 0), 0).toFixed(2));
}

export function botPositionIds(positions: GuardPosition[]): string[] {
  return positions.filter((p) => isBotComment(p.comment)).map((p) => p.id).filter(Boolean);
}

export function botPendingIds(orders: Array<{ id: string; comment?: string }>): string[] {
  return orders.filter((o) => isBotComment(o.comment)).map((o) => o.id).filter(Boolean);
}
