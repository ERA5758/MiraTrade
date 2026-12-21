import type { BillingCycle, Language, PlanId } from '../types/trading';
import { PLAN_QUOTAS } from '../types/trading';

export type PlanValidityStatus = 'PENDING_LIVE' | 'ACTIVE' | 'EXPIRED';

export interface PlanValidityInfo {
  status: PlanValidityStatus;
  planName: string;
  durationDays: number;
  remainingDays: number;
  remainingHours: number;
  startsAtMs: number | null;
  expiresAtMs: number | null;
  headline: string;
  subline: string;
}

export function getPlanDurationDays(billingCycle: BillingCycle): number {
  return billingCycle === '12M' ? 365 : 30;
}

export function computeSubscriptionExpiryMs(
  startMs: number,
  billingCycle: BillingCycle
): number {
  return Math.round(startMs + getPlanDurationDays(billingCycle) * 86_400_000);
}

export function formatValidityDate(ms: number, language: Language): string {
  return new Date(ms).toLocaleDateString(language === 'id' ? 'id-ID' : 'en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

export function evaluatePlanValidity(params: {
  planId: PlanId;
  billingCycle: BillingCycle;
  firstLiveConnectedAtMs: number | null;
  subscriptionExpiresAtMs: number | null;
  language: Language;
  nowMs?: number;
}): PlanValidityInfo {
  const {
    planId,
    billingCycle,
    firstLiveConnectedAtMs,
    subscriptionExpiresAtMs,
    language,
    nowMs = Date.now(),
  } = params;
  const isId = language === 'id';
  const planName = PLAN_QUOTAS[planId].name;
  const durationDays = getPlanDurationDays(billingCycle);
  const startsAtMs =
    typeof firstLiveConnectedAtMs === 'number' && firstLiveConnectedAtMs > 0
      ? firstLiveConnectedAtMs
      : null;

  const explicitExpiry =
    typeof subscriptionExpiresAtMs === 'number' && subscriptionExpiresAtMs > 0
      ? subscriptionExpiresAtMs
      : null;

  const effectiveExpiry =
    explicitExpiry ??
    (startsAtMs !== null ? computeSubscriptionExpiryMs(startsAtMs, billingCycle) : null);

  if (effectiveExpiry === null) {
    return {
      status: 'PENDING_LIVE',
      planName,
      durationDays,
      remainingDays: durationDays,
      remainingHours: durationDays * 24,
      startsAtMs: null,
      expiresAtMs: null,
      headline: isId
        ? `Belum berjalan · Siap ${durationDays} hari`
        : `Not started · ${durationDays} days ready`,
      subline: isId
        ? 'Masa berlaku mulai dihitung saat tersambung ke akun live pertama kali'
        : 'Validity countdown starts on your first live account connection',
    };
  }

  const remainingMs = effectiveExpiry - nowMs;
  if (remainingMs <= 0) {
    const expiredStr = formatValidityDate(effectiveExpiry, language);
    return {
      status: 'EXPIRED',
      planName,
      durationDays,
      remainingDays: 0,
      remainingHours: 0,
      startsAtMs,
      expiresAtMs: effectiveExpiry,
      headline: isId ? `Masa berlaku habis (${expiredStr})` : `Expired on ${expiredStr}`,
      subline: isId
        ? 'Bot berhenti, pending order bot dibatalkan, dan koneksi Exness di TickerAll diputus. Posisi terbuka tidak ditutup paksa. Perpanjang paket lalu Reconnect Broker; profil akun tetap tersimpan.'
        : 'Bots stop, bot pending orders are cancelled, and the Exness connection on TickerAll is disconnected. Open positions are not force-closed. Renew, then Reconnect Broker; your account profile stays saved.',
    };
  }

  const remainingDays = Math.max(0, Math.floor(remainingMs / 86_400_000));
  const remainingHours = Math.max(1, Math.ceil(remainingMs / 3_600_000));
  const expiresStr = formatValidityDate(effectiveExpiry, language);
  const remainingLabel =
    remainingDays >= 1
      ? isId
        ? `Sisa ${remainingDays} hari`
        : `${remainingDays} days left`
      : isId
        ? `Sisa ${remainingHours} jam`
        : `${remainingHours}h left`;

  return {
    status: 'ACTIVE',
    planName,
    durationDays,
    remainingDays,
    remainingHours,
    startsAtMs,
    expiresAtMs: effectiveExpiry,
    headline: isId
      ? `${remainingLabel} · Berlaku s.d. ${expiresStr}`
      : `${remainingLabel} · Valid until ${expiresStr}`,
    subline: startsAtMs
      ? isId
        ? `Dihitung sejak koneksi akun live pertama: ${formatValidityDate(startsAtMs, language)}`
        : `Started on first live account connection: ${formatValidityDate(startsAtMs, language)}`
      : isId
        ? `Paket ${planName} aktif (${durationDays} hari)`
        : `${planName} plan active (${durationDays}-day term)`,
  };
}
