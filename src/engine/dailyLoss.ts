// Maksimal Loss harian per akun: definisi tunggal yang dipakai panel,
// loop bot akun real (App.tsx), dan demo engine server.
//
// Definisi P&L harian akun = P&L tertutup hari ini (WIB) dari order bot
// akun itu + floating P&L posisi bot yang masih terbuka di akun itu.
// Posisi manual pengguna (tanpa botId) tidak dihitung dan tidak ditutup.
// Hari dihitung waktu WIB (Asia/Jakarta) apa pun zona waktu perangkat.

export interface DailyLossConfig {
  maxLossEnabled?: boolean;
  /** Nominal maksimal loss dalam mata uang akun (Rp untuk IDR, $ untuk USD). 0 = nonaktif. */
  maxLoss?: number;
}

/** Awal hari WIB (00.00 Asia/Jakarta) untuk timestamp ms. */
export function wibDayStartMs(nowMs: number): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(nowMs));
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  // WIB = UTC+7 tetap (tanpa DST).
  return Date.UTC(get('year'), get('month') - 1, get('day')) - 7 * 3_600_000;
}

/** Kunci hari WIB, mis. "2026-12-31", untuk idempotensi per akun per hari. */
export function wibDayKey(nowMs: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(nowMs));
}

export function normalizeMaxLoss(raw: unknown): number {
  const value = Number(raw);
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Number(Math.min(value, 1_000_000_000).toFixed(2));
}

export interface DailyLossEvaluation {
  /** true bila batas aktif dan P&L harian sudah mencapai -maksimal loss. */
  hit: boolean;
  /** Batas efektif dalam mata uang akun; 0 = nonaktif. */
  limit: number;
  /** P&L harian akun (tertutup + floating bot) dalam mata uang akun. */
  dailyPnl: number;
}

export function evaluateDailyMaxLoss(
  config: DailyLossConfig,
  realizedToday: number,
  floatingBotPnl: number
): DailyLossEvaluation {
  const limit = config.maxLossEnabled ? normalizeMaxLoss(config.maxLoss) : 0;
  const dailyPnl = Number((Number(realizedToday || 0) + Number(floatingBotPnl || 0)).toFixed(2));
  return {
    hit: limit > 0 && dailyPnl <= -limit,
    limit,
    dailyPnl,
  };
}
