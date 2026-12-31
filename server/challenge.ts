/**
 * Mira Challenge 30 Hari — modul murni (tanpa I/O, tanpa dependensi).
 *
 * Aturan terkunci:
 * - Hanya akun real, modal awal minimum Rp500.000 (IDR) atau setara
 *   USD $32. Mata uang lain tidak diterima (ditampilkan apa adanya,
 *   tidak dikonversi diam-diam).
 * - Gratis Advanced 30 hari untuk 50 peserta pertama, satu orang
 *   satu kali (kuota terpakai walau peserta gugur/berhenti).
 * - Lot maksimum 0,01, maksimum 3 posisi terbuka.
 * - Batas rugi harian 10% modal awal (Rp50.000 untuk modal Rp500.000),
 *   batas profit harian 20% modal awal (Rp100.000). Penegakan harian
 *   dilakukan penjaga harian (dailyGuard) memakai angka dari modul ini.
 * - Ekuitas <= 50% modal awal (Rp250.000) -> challenge berhenti dan
 *   dievaluasi terbuka, hasil apa adanya.
 * - Withdrawal sebelum hari ke-30 selesai -> gugur dan gratis Advanced
 *   dicabut. Yang menggugurkan HANYA operasi bertipe 'withdrawal' dari
 *   TickerAll GET /v1/accounts/:id/balance-operations; charge/commission
 *   broker dan deposit bertanda negatif bukan WD peserta.
 * - Selesai 30 hari tanpa WD -> diskon 80% Advanced bulan berikutnya,
 *   harga Rp118.000.
 *
 * Hari challenge dihitung per hari kalender WIB (Asia/Jakarta):
 * hari ke-1 adalah hari WIB saat challenge dimulai, dan challenge
 * selesai pada tengah malam WIB awal hari ke-31 (endAtMs eksklusif).
 */

export const QUOTA = 50;
export const DAYS = 30;
export const MIN_IDR = 500_000;
export const MIN_USD = 32;
export const DISCOUNT_PRICE_IDR = 118_000;
export const MAX_LOT = 0.01;
export const MAX_OPEN_POSITIONS = 3;
export const DAILY_LOSS_PCT = 10;
export const DAILY_PROFIT_PCT = 20;
export const EQUITY_STOP_PCT = 50;

export type ChallengeStatus =
  | 'ACTIVE'
  | 'DISQUALIFIED_WD'
  | 'STOPPED_EQUITY'
  | 'COMPLETED';

export interface ChallengeReport {
  generatedAtMs: number;
  outcome: ChallengeStatus;
  finalEquity: number | null;
  /** finalEquity - initialBalance, dalam mata uang akun. */
  totalPnl: number | null;
  daysElapsed: number;
}

export interface ChallengeRecord {
  uid: string;
  accountLogin: string;
  currency: string;
  initialBalance: number;
  startAtMs: number;
  /** Eksklusif: tengah malam WIB awal hari ke-31. */
  endAtMs: number;
  status: ChallengeStatus;
  freeAdvancedUntilMs: number;
  discountEntitled: boolean;
  discountPriceIdr: number;
  dailyLossLimit: number;
  dailyProfitLimit: number;
  equityStopLevel: number;
  wdDetectedAtMs?: number;
  /** Nominal WD bertanda dari broker (negatif). */
  wdAmount?: number;
  lastEquity?: number;
  lastDailyPnl?: number;
  report?: ChallengeReport;
}

export interface ChallengeLimits {
  dailyLossLimit: number;
  dailyProfitLimit: number;
  equityStopLevel: number;
}

export interface BalanceOperation {
  ticket: string;
  type: string;
  /** Bertanda: deposit positif, withdrawal negatif. */
  amount: number;
  timeMs: number;
}

const DAY_MS = 86_400_000;

function normalizeCurrency(currency: unknown): string {
  return String(currency ?? '').trim().toUpperCase();
}

function roundMoney(currency: string, value: number): number {
  if (!Number.isFinite(value)) return 0;
  return currency === 'IDR' ? Math.round(value) : Number(value.toFixed(2));
}

/** Modal minimum per mata uang; selain IDR/USD -> null (tidak diterima). */
export function minBalanceFor(currency: unknown): number | null {
  const c = normalizeCurrency(currency);
  if (c === 'IDR') return MIN_IDR;
  if (c === 'USD') return MIN_USD;
  return null;
}

/** Batas rugi/profit harian dan level berhenti dari modal awal. */
export function challengeLimits(currency: unknown, initialBalance: number): ChallengeLimits {
  const c = normalizeCurrency(currency);
  const initial = Number.isFinite(initialBalance) ? Math.max(0, initialBalance) : 0;
  return {
    dailyLossLimit: roundMoney(c, (initial * DAILY_LOSS_PCT) / 100),
    dailyProfitLimit: roundMoney(c, (initial * DAILY_PROFIT_PCT) / 100),
    equityStopLevel: roundMoney(c, (initial * EQUITY_STOP_PCT) / 100),
  };
}

/** Awal hari WIB (00.00 Asia/Jakarta) untuk sebuah timestamp, dalam ms epoch. */
export function wibDayStartMs(nowMs: number): number {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(nowMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  return Date.UTC(get('year'), get('month') - 1, get('day')) - 7 * 3_600_000;
}

/**
 * Nomor hari challenge berbasis hari kalender WIB.
 * 0 = belum mulai (hari WIB sebelum start), 1..30 = masa challenge,
 * >30 = sudah selesai.
 */
export function dayNumber(startAtMs: number, nowMs: number): number {
  const diffDays = Math.round((wibDayStartMs(nowMs) - wibDayStartMs(startAtMs)) / DAY_MS);
  return diffDays + 1;
}

/** Sisa hari termasuk hari ini; 0 bila sudah selesai. */
export function remainingDays(startAtMs: number, nowMs: number): number {
  const day = dayNumber(startAtMs, nowMs);
  if (day < 1) return DAYS;
  return Math.max(0, DAYS - day + 1);
}

/** Akhir challenge (eksklusif): tengah malam WIB awal hari ke-31. */
export function challengeEndAtMs(startAtMs: number): number {
  return wibDayStartMs(startAtMs) + DAYS * DAY_MS;
}

function parseTimeMs(raw: unknown): number | null {
  if (typeof raw === 'number' && Number.isFinite(raw) && raw > 0) {
    // Epoch detik (< 1e11) vs epoch milidetik.
    return raw < 1e11 ? Math.round(raw * 1000) : Math.round(raw);
  }
  if (typeof raw === 'string' && raw.trim()) {
    const asNumber = Number(raw);
    if (Number.isFinite(asNumber) && asNumber > 0) return parseTimeMs(asNumber);
    const parsed = Date.parse(raw);
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

/**
 * Normalisasi respons TickerAll balance-operations.
 * Menerima array langsung atau pembungkus {operations|balanceOperations|data}.
 * Baris tanpa nominal/waktu yang terbaca dibuang.
 */
export function normalizeBalanceOperations(rows: unknown): BalanceOperation[] {
  let list: unknown[] = [];
  if (Array.isArray(rows)) {
    list = rows;
  } else if (rows && typeof rows === 'object') {
    const r = rows as Record<string, unknown>;
    const inner = r.operations ?? r.balanceOperations ?? r.data;
    if (Array.isArray(inner)) list = inner;
  }
  const out: BalanceOperation[] = [];
  for (const row of list) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const amount = Number(r.amount);
    const timeMs = parseTimeMs(r.timeMs ?? r.time ?? r.timestamp ?? r.createdAt);
    if (!Number.isFinite(amount) || timeMs === null) continue;
    out.push({
      ticket: String(r.ticket ?? r.id ?? ''),
      type: String(r.type ?? '').trim().toLowerCase(),
      amount,
      timeMs,
    });
  }
  return out;
}

/**
 * WD peserta paling awal di dalam masa challenge [startAtMs, endAtMs).
 * Hanya type === 'withdrawal' yang menggugurkan; charge/commission
 * broker dan tipe lain (termasuk deposit bertanda negatif) diabaikan.
 */
export function findWithdrawalAfter(
  ops: unknown,
  startAtMs: number,
  endAtMs: number,
): BalanceOperation | null {
  const withdrawals = normalizeBalanceOperations(ops)
    .filter((op) => op.type === 'withdrawal' && op.timeMs >= startAtMs && op.timeMs < endAtMs)
    .sort((a, b) => a.timeMs - b.timeMs);
  return withdrawals[0] ?? null;
}

export type ChallengeReasonCode =
  | 'STILL_ACTIVE'
  | 'WD_DETECTED'
  | 'EQUITY_STOP'
  | 'COMPLETED_NO_WD'
  | 'ALREADY_FINAL';

export interface ChallengeEvaluation {
  status: ChallengeStatus;
  changed: boolean;
  reasonCode: ChallengeReasonCode;
  reason: string;
  /** Salinan record yang sudah diperbarui (record asal tidak diubah). */
  record: ChallengeRecord;
}

export interface ChallengeEvaluationInput {
  nowMs: number;
  equity?: number | null;
  dailyPnl?: number | null;
  /** Operasi saldo mentah atau ternormalisasi dari TickerAll. */
  ops?: unknown;
}

function makeReport(
  record: ChallengeRecord,
  outcome: ChallengeStatus,
  nowMs: number,
  equity: number | null,
): ChallengeReport {
  return {
    generatedAtMs: nowMs,
    outcome,
    finalEquity: equity,
    totalPnl: equity === null ? null : Number((equity - record.initialBalance).toFixed(2)),
    daysElapsed: Math.min(DAYS, Math.max(0, dayNumber(record.startAtMs, nowMs))),
  };
}

/**
 * Evaluasi status challenge. Urutan keputusan:
 * 1) WD di dalam masa challenge -> gugur + gratis Advanced dicabut.
 * 2) Ekuitas <= level berhenti (50% modal awal) -> berhenti + evaluasi.
 * 3) Masa 30 hari selesai tanpa WD -> selesai + berhak diskon Rp118.000.
 * P&L harian hanya dicatat; penegakan batas harian ada di dailyGuard.
 */
export function evaluateChallenge(
  record: ChallengeRecord,
  input: ChallengeEvaluationInput,
): ChallengeEvaluation {
  const nowMs = input.nowMs;
  const equity = typeof input.equity === 'number' && Number.isFinite(input.equity)
    ? input.equity
    : null;
  const next: ChallengeRecord = { ...record };
  if (equity !== null) next.lastEquity = equity;
  if (typeof input.dailyPnl === 'number' && Number.isFinite(input.dailyPnl)) {
    next.lastDailyPnl = input.dailyPnl;
  }

  if (record.status !== 'ACTIVE') {
    return {
      status: record.status,
      changed: false,
      reasonCode: 'ALREADY_FINAL',
      reason: 'Challenge sudah berakhir, status tidak diubah.',
      record: next,
    };
  }

  const endAtMs = Number.isFinite(record.endAtMs) && record.endAtMs > record.startAtMs
    ? record.endAtMs
    : challengeEndAtMs(record.startAtMs);

  const wd = findWithdrawalAfter(input.ops ?? [], record.startAtMs, endAtMs);
  if (wd) {
    next.status = 'DISQUALIFIED_WD';
    next.wdDetectedAtMs = wd.timeMs;
    next.wdAmount = wd.amount;
    next.discountEntitled = false;
    // Gratis Advanced dicabut sejak gugur.
    next.freeAdvancedUntilMs = Math.min(record.freeAdvancedUntilMs, nowMs);
    next.report = makeReport(next, next.status, nowMs, equity);
    return {
      status: next.status,
      changed: true,
      reasonCode: 'WD_DETECTED',
      reason: 'Withdrawal terdeteksi sebelum challenge selesai, peserta gugur dan gratis Advanced dicabut.',
      record: next,
    };
  }

  const stopLevel = Number.isFinite(record.equityStopLevel) && record.equityStopLevel > 0
    ? record.equityStopLevel
    : challengeLimits(record.currency, record.initialBalance).equityStopLevel;
  if (equity !== null && equity <= stopLevel) {
    next.status = 'STOPPED_EQUITY';
    next.discountEntitled = false;
    next.report = makeReport(next, next.status, nowMs, equity);
    return {
      status: next.status,
      changed: true,
      reasonCode: 'EQUITY_STOP',
      reason: 'Ekuitas menyentuh 50% modal awal, challenge berhenti untuk evaluasi terbuka.',
      record: next,
    };
  }

  if (nowMs >= endAtMs) {
    next.status = 'COMPLETED';
    next.discountEntitled = true;
    next.discountPriceIdr = DISCOUNT_PRICE_IDR;
    next.report = makeReport(next, next.status, nowMs, equity);
    return {
      status: next.status,
      changed: true,
      reasonCode: 'COMPLETED_NO_WD',
      reason: 'Challenge 30 hari selesai tanpa withdrawal, berhak diskon Advanced Rp118.000 bulan berikutnya.',
      record: next,
    };
  }

  return {
    status: 'ACTIVE',
    changed: false,
    reasonCode: 'STILL_ACTIVE',
    reason: 'Challenge masih berjalan.',
    record: next,
  };
}

/**
 * Sisa kuota peserta. Satu orang satu kali: uid yang sama dihitung
 * sekali, dan slot tetap terpakai walau peserta gugur/berhenti.
 */
export function quotaRemaining(records: Array<Pick<ChallengeRecord, 'uid'>>): number {
  const uids = new Set((records ?? []).map((r) => String(r?.uid ?? '')).filter(Boolean));
  return Math.max(0, QUOTA - uids.size);
}

export interface OrderCheck {
  ok: boolean;
  error?: string;
}

/** Aturan order selama challenge: lot maks 0,01 dan maks 3 posisi terbuka. */
export function orderAllowed(
  record: Pick<ChallengeRecord, 'status'>,
  volumeLot: number,
  openPositions: number,
): OrderCheck {
  if (record.status !== 'ACTIVE') {
    return { ok: false, error: 'Challenge tidak aktif, order bot tidak diizinkan.' };
  }
  if (!Number.isFinite(volumeLot) || volumeLot <= 0) {
    return { ok: false, error: 'Volume lot tidak valid.' };
  }
  if (volumeLot > MAX_LOT + 1e-9) {
    return { ok: false, error: 'Lot challenge maksimum 0,01.' };
  }
  const open = Array.isArray(openPositions) ? openPositions.length : Number(openPositions);
  if (!Number.isFinite(open) || open < 0) {
    return { ok: false, error: 'Jumlah posisi terbuka tidak valid.' };
  }
  if (open >= MAX_OPEN_POSITIONS) {
    return { ok: false, error: 'Maksimum 3 posisi terbuka selama challenge.' };
  }
  return { ok: true };
}

export interface ChallengeStartCheck {
  ok: boolean;
  error?: string;
}

/** Syarat mulai: akun real dan modal minimum sesuai mata uang akun. */
export function validateChallengeStart(input: {
  currency: unknown;
  balance: number;
  isReal: boolean;
}): ChallengeStartCheck {
  if (!input.isReal) {
    return { ok: false, error: 'Challenge hanya untuk akun real, bukan demo.' };
  }
  const min = minBalanceFor(input.currency);
  if (min === null) {
    return {
      ok: false,
      error: 'Mata uang akun challenge hanya IDR (min Rp500.000) atau USD (min $32).',
    };
  }
  if (!Number.isFinite(input.balance) || input.balance < min) {
    return {
      ok: false,
      error: normalizeCurrency(input.currency) === 'IDR'
        ? 'Modal awal challenge minimum Rp500.000.'
        : 'Modal awal challenge minimum $32.',
    };
  }
  return { ok: true };
}

/** Buat record challenge baru; melempar Error bila syarat mulai tidak terpenuhi. */
export function createChallengeRecord(input: {
  uid: string;
  accountLogin: string;
  currency: string;
  initialBalance: number;
  isReal: boolean;
  startAtMs: number;
}): ChallengeRecord {
  const check = validateChallengeStart({
    currency: input.currency,
    balance: input.initialBalance,
    isReal: input.isReal,
  });
  if (!check.ok) throw new Error(check.error);
  const currency = normalizeCurrency(input.currency);
  const endAtMs = challengeEndAtMs(input.startAtMs);
  return {
    uid: String(input.uid),
    accountLogin: String(input.accountLogin),
    currency,
    initialBalance: input.initialBalance,
    startAtMs: input.startAtMs,
    endAtMs,
    status: 'ACTIVE',
    freeAdvancedUntilMs: endAtMs,
    discountEntitled: false,
    discountPriceIdr: DISCOUNT_PRICE_IDR,
    ...challengeLimits(currency, input.initialBalance),
  };
}
