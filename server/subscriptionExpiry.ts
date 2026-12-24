/**
 * Masa berlaku langganan MiraTrade terhadap akun broker TickerAll.
 *
 * Keputusan perilaku (21 Des 2026): saat masa berlaku habis, bot berhenti
 * memasang order baru, pending order milik bot dibatalkan, posisi terbuka
 * TIDAK ditutup paksa, sesi TickerAll diputus supaya tidak kena biaya
 * pay as you go, dan profil akun tetap tersimpan supaya setelah
 * perpanjangan pengguna tinggal Reconnect Broker.
 */

export type SubscriptionExpiryStatus = 'PENDING_LIVE' | 'ACTIVE' | 'EXPIRED' | 'UNKNOWN';

export interface SubscriptionProfileLike {
  planId?: unknown;
  /** Varian field lama/alternatif nama paket di profil. */
  plan?: unknown;
  planName?: unknown;
  subscriptionPlan?: unknown;
  currentPlan?: unknown;
  billingCycle?: unknown;
  subscriptionExpiresAtMs?: unknown;
  firstLiveConnectedAtMs?: unknown;
  basicPromoUsedAtMs?: unknown;
  basicRegularPaidAtMs?: unknown;
}

export interface SubscriptionExpiryInfo {
  status: SubscriptionExpiryStatus;
  planId: 'BASIC' | 'ADVANCED' | 'PRO';
  billingCycle: '1M' | '12M';
  expiresAtMs: number | null;
  /** Promo Basic: demo saja, akun real terbuka sesudah bayar reguler. */
  basicPromoDemoOnly: boolean;
}

export type SubscriptionPlanId = 'BASIC' | 'ADVANCED' | 'PRO';

const PLAN_RANK: Record<SubscriptionPlanId, number> = { BASIC: 0, ADVANCED: 1, PRO: 2 };

/**
 * Normalisasi nama paket dari profil: terima varian lama seperti
 * "Pro Plan", "PRO_PLAN", "BasicPlan", "advanced-plan". Nilai tak
 * dikenal/null -> null (bukan diam-diam Basic) supaya pemanggil bisa
 * membedakan "tidak ada data" dari paket Basic sungguhan.
 */
export function normalizePlanId(value: unknown): SubscriptionPlanId | null {
  const key = String(value ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  if (key === 'PRO' || key === 'PROPLAN' || key === 'PLANPRO') return 'PRO';
  if (key === 'ADVANCED' || key === 'ADVANCEDPLAN' || key === 'PLANADVANCED') return 'ADVANCED';
  if (key === 'BASIC' || key === 'BASICPLAN' || key === 'PLANBASIC') return 'BASIC';
  return null;
}

/** Paket tertinggi dari beberapa field profil (planId + varian lama). */
export function highestPlanId(values: unknown[]): SubscriptionPlanId | null {
  let best: SubscriptionPlanId | null = null;
  for (const v of values) {
    const plan = normalizePlanId(v);
    if (plan && (best === null || PLAN_RANK[plan] > PLAN_RANK[best])) best = plan;
  }
  return best;
}

function positiveMs(value: unknown): number | null {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n) : null;
}

/**
 * Nilai masa berlaku dari profil cloud pengguna. Sama dengan aturan UI
 * (src/utils/planValidity.ts): tanggal habis eksplisit didahulukan; tanpa
 * itu dihitung dari koneksi live pertama + siklus paket. Belum pernah
 * terhubung live = masa berlaku belum berjalan (PENDING_LIVE), bukan habis.
 */
export function evaluateSubscriptionExpiry(
  profile: SubscriptionProfileLike | null | undefined,
  nowMs = Date.now(),
  isAdmin = false
): SubscriptionExpiryInfo {
  // Paket aktif tertinggi dari semua field profil yang dikenal; admin
  // (pemilik) tanpa data profil dianggap Pro, bukan Basic — sebelumnya
  // admin selalu terbaca Basic sehingga Asisten Mira terkunci walau
  // Pengaturan menampilkan Pro Plan.
  const planId =
    highestPlanId([
      profile?.planId,
      profile?.plan,
      profile?.planName,
      profile?.subscriptionPlan,
      profile?.currentPlan,
    ]) ?? (isAdmin ? 'PRO' : 'BASIC');
  const billingCycle = profile?.billingCycle === '12M' ? '12M' : '1M';
  if (isAdmin) {
    return { status: 'ACTIVE', planId, billingCycle, expiresAtMs: null, basicPromoDemoOnly: false };
  }
  if (!profile) {
    return { status: 'UNKNOWN', planId, billingCycle, expiresAtMs: null, basicPromoDemoOnly: false };
  }
  const basicPromoDemoOnly =
    planId === 'BASIC' &&
    positiveMs(profile.basicPromoUsedAtMs) !== null &&
    positiveMs(profile.basicRegularPaidAtMs) === null;
  const explicitExpiry = positiveMs(profile.subscriptionExpiresAtMs);
  const firstLive = positiveMs(profile.firstLiveConnectedAtMs);
  const durationMs = (billingCycle === '12M' ? 365 : 30) * 86_400_000;
  const expiresAtMs = explicitExpiry ?? (firstLive ? firstLive + durationMs : null);
  if (expiresAtMs === null) {
    return { status: 'PENDING_LIVE', planId, billingCycle, expiresAtMs: null, basicPromoDemoOnly };
  }
  return {
    status: expiresAtMs <= nowMs ? 'EXPIRED' : 'ACTIVE',
    planId,
    billingCycle,
    expiresAtMs,
    basicPromoDemoOnly,
  };
}

export const SUBSCRIPTION_EXPIRED_MESSAGE =
  'Masa berlaku paket MiraTrade sudah habis. Bot berhenti memasang order baru, pending order bot dibatalkan, dan koneksi akun Exness di TickerAll diputus supaya tidak kena biaya. Posisi yang sudah terbuka tidak ditutup paksa — kelola dari aplikasi Exness/MT5 atau perpanjang paket lalu Reconnect Broker; profil akun tetap tersimpan.';

/** Pending milik bot MiraTrade: komentar order broker MiraTrade-BOT-xxx. */
export function isBotPendingComment(comment: unknown): boolean {
  return /^MiraTrade-BOT-\d{3,4}$/.test(String(comment || '').trim());
}

export interface ExpiryCleanupOrder {
  id: string;
  comment?: string;
}

export interface ExpiryCleanupResult {
  /** Pending bot yang berhasil dibatalkan. */
  cancelledPending: number;
  /** Pending bot yang gagal dibatalkan (perlu dicoba lagi). */
  failedPending: number;
  /** Posisi terbuka yang dibiarkan apa adanya (tidak ditutup paksa). */
  openPositionsLeft: number;
  /** Sesi TickerAll berhasil diputus. */
  disconnected: boolean;
  /** Detail akun tidak terbaca: pending belum bisa dipastikan. */
  detailUnavailable: boolean;
}

/**
 * Orkestrasi pembersihan saat langganan habis. Sengaja tidak menerima
 * callback penutup posisi: posisi terbuka tidak pernah ditutup dari sini.
 * Sesi hanya diputus setelah pending bot terbukti batal semua, supaya
 * pending yang tertinggal tidak terisi diam-diam sesudah sesi putus;
 * kegagalan menyisakan sesi untuk dicoba lagi oleh penyapu berkala.
 */
export async function cleanupExpiredBrokerSession(args: {
  /** null = detail akun tidak terbaca saat ini. */
  detail: { orders: ExpiryCleanupOrder[]; openPositions: number } | null;
  cancelPending: (orderId: string) => Promise<boolean>;
  disconnectSession: () => Promise<boolean>;
}): Promise<ExpiryCleanupResult> {
  if (!args.detail) {
    return {
      cancelledPending: 0,
      failedPending: 0,
      openPositionsLeft: 0,
      disconnected: false,
      detailUnavailable: true,
    };
  }
  const botPending = args.detail.orders.filter(
    (o) => o.id && isBotPendingComment(o.comment)
  );
  let cancelledPending = 0;
  let failedPending = 0;
  for (const order of botPending) {
    const ok = await args.cancelPending(order.id).catch(() => false);
    if (ok) cancelledPending += 1;
    else failedPending += 1;
  }
  if (failedPending > 0) {
    return {
      cancelledPending,
      failedPending,
      openPositionsLeft: args.detail.openPositions,
      disconnected: false,
      detailUnavailable: false,
    };
  }
  const disconnected = await args.disconnectSession().catch(() => false);
  return {
    cancelledPending,
    failedPending: 0,
    openPositionsLeft: args.detail.openPositions,
    disconnected,
    detailUnavailable: false,
  };
}
