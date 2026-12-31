// Batas aktif EA per bot (31 Des 2026): bot hanya boleh entry baru
// sebelum jam deadline WIB yang dipilih pengguna. Tanpa deadline =
// perilaku lama (selalu boleh entry, gerbang lain tetap berlaku).
// Posisi terbuka TIDAK ditutup paksa secara bawaan; penutupan saat
// deadline hanya bila pengguna memilih closeOnDeadline.
//
// Modul murni dipakai client (real), demo engine server, dan penjaga
// order server supaya definisi "lewat deadline" sama di semua jalur.

export interface BotDeadlineConfig {
  activeUntilMs?: number | null;
  closeOnDeadline?: boolean;
}

export const DEADLINE_REMINDER_MS = 15 * 60_000;
/** Deadline terjauh yang diterima server (7 hari) — cegah nilai sampah. */
export const DEADLINE_MAX_AHEAD_MS = 7 * 24 * 3_600_000;

/** Normalisasi nilai deadline dari config/payload; null = tanpa deadline. */
export function normalizeActiveUntilMs(raw: unknown, nowMs = Date.now()): number | null {
  const v = Number(raw);
  if (!Number.isFinite(v) || v <= 0) return null;
  // Nilai yang sudah lewat jauh / terlalu jauh ke depan dianggap sampah,
  // kecuali deadline yang baru saja lewat (bot harus tetap terkunci
  // sampai pengguna mengubahnya, bukan tiba-tiba bebas entry lagi).
  if (v > nowMs + DEADLINE_MAX_AHEAD_MS) return null;
  return Math.round(v);
}

export function botDeadlinePassed(cfg: BotDeadlineConfig | null | undefined, nowMs = Date.now()): boolean {
  const until = normalizeActiveUntilMs(cfg?.activeUntilMs, nowMs);
  return until !== null && nowMs >= until;
}

/** Sisa ms sebelum deadline; null bila tanpa deadline, <=0 bila lewat. */
export function botDeadlineRemainingMs(
  cfg: BotDeadlineConfig | null | undefined,
  nowMs = Date.now()
): number | null {
  const until = normalizeActiveUntilMs(cfg?.activeUntilMs, nowMs);
  return until === null ? null : until - nowMs;
}

/**
 * Jam WIB "HH:MM" -> epoch ms kejadian berikutnya: hari ini WIB bila
 * jamnya belum lewat, besok WIB bila sudah lewat (termasuk lewat
 * tengah malam, mis. sekarang 23.30 WIB pilih 01.00 = besok 01.00).
 */
export function nextWibTimeMs(hhmm: string, nowMs = Date.now()): number | null {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(hhmm || '').trim());
  if (!m) return null;
  const targetMinutes = Number(m[1]) * 60 + Number(m[2]);
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false,
  }).formatToParts(new Date(nowMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  // Awal hari WIB (epoch) lalu tambah menit target.
  const dayStartWib = Date.UTC(get('year'), get('month') - 1, get('day')) - 7 * 3_600_000;
  let candidate = dayStartWib + targetMinutes * 60_000;
  if (candidate <= nowMs) candidate += 24 * 3_600_000;
  return candidate;
}

/** "HH:MM" WIB dari epoch ms, untuk isian jam dan label. */
export function wibHhMm(ms: number): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(ms));
}

export function formatWibDateTime(ms: number): string {
  return (
    new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date(ms)) + ' WIB'
  );
}

/** Label sisa waktu ringkas: "2 j 05 mnt lagi" / "14 mnt lagi" / "lewat". */
export function formatDeadlineRemaining(remainingMs: number, language: 'id' | 'en' = 'id'): string {
  if (remainingMs <= 0) return language === 'id' ? 'sudah lewat' : 'passed';
  const totalMin = Math.ceil(remainingMs / 60_000);
  const h = Math.floor(totalMin / 60);
  const min = totalMin % 60;
  if (language === 'en') return h > 0 ? `${h}h ${String(min).padStart(2, '0')}m left` : `${min}m left`;
  return h > 0 ? `${h} j ${String(min).padStart(2, '0')} mnt lagi` : `${min} mnt lagi`;
}

/** Pengingat 15 menit: jendela (deadline-15mnt, deadline), sekali per deadline. */
export function deadlineReminderDue(
  cfg: BotDeadlineConfig | null | undefined,
  remindedForMs: number | null | undefined,
  nowMs = Date.now()
): boolean {
  const until = normalizeActiveUntilMs(cfg?.activeUntilMs, nowMs);
  if (until === null) return false;
  if (remindedForMs === until) return false;
  return nowMs >= until - DEADLINE_REMINDER_MS && nowMs < until;
}
