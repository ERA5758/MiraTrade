/**
 * Penjaga server batas aktif EA (deadline) bot real.
 * Registry per uid|botId disinkronkan client dari konfigurasi bot;
 * order server menolak bot yang deadline-nya lewat, siklus server
 * mengingatkan 15 menit sebelum, membatalkan pending bot itu saat
 * deadline lewat, dan hanya menutup posisi bot itu bila pengguna
 * memilih closeOnDeadline (idempoten per deadline).
 */
import { normalizeActiveUntilMs } from '../src/engine/botDeadline.ts';

export interface BotDeadlineRecord {
  botId: string;
  serial: string;
  name: string;
  accountLogin: string;
  activeUntilMs: number | null;
  closeOnDeadline: boolean;
  remindedForMs?: number | null;
  notifiedForMs?: number | null;
  pendingCancelledForMs?: number | null;
  closeDoneForMs?: number | null;
  closeStatus?: string | null;
  updatedAt: number;
}

export function normalizeBotDeadlineRecord(raw: unknown, nowMs = Date.now()): BotDeadlineRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const botId = String(r.botId || '').trim().slice(0, 80);
  if (!botId) return null;
  const serial = typeof r.serial === 'string' && /^BOT-\d{3,4}$/.test(r.serial) ? r.serial : '';
  return {
    botId,
    serial,
    name: String(r.name || '').slice(0, 120),
    accountLogin: String(r.accountLogin || '').replace(/[^0-9]/g, '').slice(0, 20),
    activeUntilMs: normalizeActiveUntilMs(r.activeUntilMs, nowMs),
    closeOnDeadline: Boolean(r.closeOnDeadline),
    updatedAt: nowMs,
  };
}

/** Komentar broker milik seri bot ini persis (bukan bot lain/manual). */
export function isSerialComment(comment: unknown, serial: string): boolean {
  return Boolean(serial) && String(comment || '').trim() === `MiraTrade-${serial}`;
}

export function serialPositionIds(
  positions: Array<{ id: string; comment?: string }>,
  serial: string
): string[] {
  return positions.filter((p) => isSerialComment(p.comment, serial)).map((p) => p.id).filter(Boolean);
}

export function serialPendingIds(
  orders: Array<{ id: string; comment?: string }>,
  serial: string
): string[] {
  return orders.filter((o) => isSerialComment(o.comment, serial)).map((o) => o.id).filter(Boolean);
}
