// Kuota suara Mira per paket (keputusan pengguna 31 Des 2026):
// Basic 20, Advanced 200, Pro 1.000 penjelasan suara per bulan.
// Satu penjelasan = satu urutan bicara utuh (dashboard orbit /
// penjelasan Scan Pasar), bukan per segmen kalimat. Penjelasan yang
// sama dari cache tidak dibuat ulang dan tidak memotong kuota.
// Modul murni dipakai server untuk menegakkan kuota; klien hanya
// menampilkan sisa dari server, tidak menentukan sendiri.

export type MiraVoicePlanId = 'BASIC' | 'ADVANCED' | 'PRO';

export const MIRA_VOICE_QUOTA_BY_PLAN: Record<MiraVoicePlanId, number> = {
  BASIC: 20,
  ADVANCED: 200,
  PRO: 1000,
};

/** Segmen maksimum satu penjelasan sebelum dihitung penjelasan baru. */
export const MIRA_VOICE_MAX_SEGMENTS_PER_EXPLANATION = 48;

export function miraVoiceQuotaForPlan(planId: unknown): number {
  const key = String(planId || '').toUpperCase() as MiraVoicePlanId;
  return MIRA_VOICE_QUOTA_BY_PLAN[key] ?? MIRA_VOICE_QUOTA_BY_PLAN.BASIC;
}

export function normalizeMiraVoicePlan(planId: unknown): MiraVoicePlanId {
  const key = String(planId || '').toUpperCase();
  return key === 'ADVANCED' || key === 'PRO' ? key : 'BASIC';
}

/** Kunci bulan kuota mengikuti WIB, mis. "2026-12". */
export function miraVoiceMonthKey(nowMs = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(new Date(nowMs));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  return `${get('year')}-${get('month')}`;
}

export interface MiraVoiceUsageRecord {
  month: string;
  used: number;
  /** explanationId -> {startedAtMs, segments} penjelasan yang sudah terpotong. */
  explanations: Record<string, { startedAtMs: number; segments: number }>;
}

export interface MiraVoiceQuotaState {
  planId: MiraVoicePlanId;
  quota: number;
  used: number;
  remaining: number;
  month: string;
  exhausted: boolean;
}

export function emptyMiraVoiceUsage(month: string): MiraVoiceUsageRecord {
  return { month, used: 0, explanations: {} };
}

/** Catatan bulan berjalan; bulan berganti = kuota mulai dari nol. */
export function currentMiraVoiceUsage(
  record: MiraVoiceUsageRecord | null | undefined,
  nowMs = Date.now(),
): MiraVoiceUsageRecord {
  const month = miraVoiceMonthKey(nowMs);
  if (!record || record.month !== month) return emptyMiraVoiceUsage(month);
  // Penjelasan lama (>2 jam) tidak lagi menahan id yang sama.
  const explanations: MiraVoiceUsageRecord['explanations'] = {};
  for (const [id, info] of Object.entries(record.explanations || {})) {
    if (info && nowMs - info.startedAtMs < 2 * 60 * 60_000) explanations[id] = info;
  }
  return {
    month,
    used: Math.max(0, Math.floor(Number(record.used) || 0)),
    explanations,
  };
}

export function miraVoiceQuotaState(
  planId: unknown,
  record: MiraVoiceUsageRecord | null | undefined,
  nowMs = Date.now(),
): MiraVoiceQuotaState {
  const plan = normalizeMiraVoicePlan(planId);
  const quota = MIRA_VOICE_QUOTA_BY_PLAN[plan];
  const usage = currentMiraVoiceUsage(record, nowMs);
  const remaining = Math.max(0, quota - usage.used);
  return {
    planId: plan,
    quota,
    used: usage.used,
    remaining,
    month: usage.month,
    exhausted: remaining <= 0,
  };
}

export type MiraVoiceChargeDecision =
  | { action: 'cache'; charged: false }
  | { action: 'already-counted'; charged: false }
  | { action: 'charge'; charged: true }
  | { action: 'exhausted'; charged: false };

/**
 * Keputusan potong kuota untuk satu segmen:
 * - segmen dari cache: tidak dibuat ulang, tidak potong (walau kuota habis);
 * - segmen lanjutan penjelasan yang sudah terpotong: tidak potong lagi;
 * - penjelasan baru: potong 1 bila sisa ada, selain itu habis.
 */
export function decideMiraVoiceCharge(input: {
  planId: unknown;
  record: MiraVoiceUsageRecord | null | undefined;
  explanationId?: string | null;
  cacheHit: boolean;
  nowMs?: number;
}): MiraVoiceChargeDecision {
  if (input.cacheHit) return { action: 'cache', charged: false };
  const usage = currentMiraVoiceUsage(input.record, input.nowMs);
  const existing = input.explanationId ? usage.explanations[input.explanationId] : undefined;
  if (existing && existing.segments < MIRA_VOICE_MAX_SEGMENTS_PER_EXPLANATION) {
    return { action: 'already-counted', charged: false };
  }
  const state = miraVoiceQuotaState(input.planId, usage, input.nowMs);
  if (state.exhausted) return { action: 'exhausted', charged: false };
  return { action: 'charge', charged: true };
}

/** Terapkan pemotongan 1 penjelasan; panggil hanya sesudah audio berhasil dibuat. */
export function applyMiraVoiceCharge(
  record: MiraVoiceUsageRecord,
  explanationId: string,
  nowMs = Date.now(),
): MiraVoiceUsageRecord {
  const usage = currentMiraVoiceUsage(record, nowMs);
  usage.used += 1;
  usage.explanations[explanationId] = { startedAtMs: nowMs, segments: 1 };
  return usage;
}

/** Catat segmen lanjutan penjelasan yang sudah terpotong. */
export function noteMiraVoiceSegment(
  record: MiraVoiceUsageRecord,
  explanationId: string,
  nowMs = Date.now(),
): MiraVoiceUsageRecord {
  const usage = currentMiraVoiceUsage(record, nowMs);
  const existing = usage.explanations[explanationId];
  if (existing) existing.segments += 1;
  return usage;
}
