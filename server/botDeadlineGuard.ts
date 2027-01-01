/**
 * Penjaga server batas aktif EA (deadline) bot real + pembatalan
 * pending broker milik satu bot.
 * Registry per uid|botId disinkronkan client dari konfigurasi bot;
 * order server menolak bot yang deadline-nya lewat, siklus server
 * mengingatkan 15 menit sebelum, membatalkan pending bot itu saat
 * deadline lewat, dan hanya menutup posisi bot itu bila pengguna
 * memilih closeOnDeadline (idempoten per deadline).
 * Pembatalan pending yang sama dipakai saat bot dihentikan manual
 * dan kill-switch: hanya pending berkomentar seri bot itu yang
 * dihapus, lalu daftar pending dibaca ulang untuk verifikasi hilang.
 */
import { normalizeActiveUntilMs } from '../src/engine/botDeadline.ts';

export interface BotDeadlineRecord {
  botId: string;
  serial: string;
  name: string;
  accountLogin: string;
  serverName?: string;
  activeUntilMs: number | null;
  closeOnDeadline: boolean;
  remindedForMs?: number | null;
  notifiedForMs?: number | null;
  pendingCancelledForMs?: number | null;
  closeDoneForMs?: number | null;
  closeStatus?: string | null;
  pendingStatus?: string | null;
  pendingRemaining?: number | null;
  pendingCheckedAt?: number | null;
  updatedAt: number;
}

export function normalizeBotDeadlineRecord(raw: unknown, nowMs = Date.now()): BotDeadlineRecord | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const botId = String(r.botId || '').trim().slice(0, 80);
  if (!botId) return null;
  const serial = typeof r.serial === 'string' && /^BOT-\d{3,4}$/i.test(r.serial.trim())
    ? r.serial.trim().toUpperCase() : '';
  return {
    botId,
    serial,
    name: String(r.name || '').slice(0, 120),
    accountLogin: String(r.accountLogin || '').replace(/[^0-9]/g, '').slice(0, 20),
    serverName: String(r.serverName || '').trim().slice(0, 80),
    activeUntilMs: normalizeActiveUntilMs(r.activeUntilMs, nowMs),
    closeOnDeadline: Boolean(r.closeOnDeadline),
    updatedAt: nowMs,
  };
}

/**
 * Komentar broker milik seri bot ini sebagai token utuh, toleran
 * kapitalisasi dan sufiks broker (mis. "MiraTrade-BOT-015",
 * "miratrade-bot-015 [tp]"). Bot lain/manual tidak ikut: BOT-0150
 * bukan BOT-015, dan seri harus didahului pemisah/batas token.
 */
export function isSerialComment(comment: unknown, serial: string): boolean {
  if (!serial) return false;
  const text = String(comment || '');
  const escaped = serial.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`(^|[^A-Za-z0-9])${escaped}(?![0-9])`, 'i').test(text);
}

export function serialPositionIds(
  positions: Array<{ id: string; comment?: string }>,
  serial: string
): string[] {
  return (positions || []).filter((p) => isSerialComment(p.comment, serial)).map((p) => p.id).filter(Boolean);
}

export function serialPendingIds(
  orders: Array<{ id: string; comment?: string }>,
  serial: string
): string[] {
  return (orders || []).filter((o) => isSerialComment(o.comment, serial)).map((o) => o.id).filter(Boolean);
}

export interface CancelSerialPendingResult {
  attempted: number;
  remainingIds: string[];
  verified: boolean;
}

/**
 * Batalkan pending broker milik seri bot ini saja, lalu baca ulang
 * daftar pending: hanya terverifikasi bila pending seri itu benar
 * hilang. DELETE mengaku ok tetapi pending masih ada, atau bacaan
 * ulang gagal, berarti belum selesai (dicoba lagi pemanggil).
 */
export async function cancelSerialPendingVerified(
  pendingBefore: Array<{ id: string; comment?: string }>,
  serial: string,
  deleteOrder: (orderId: string) => Promise<boolean>,
  fetchPending: () => Promise<Array<{ id: string; comment?: string }> | null>
): Promise<CancelSerialPendingResult> {
  const ids = serialPendingIds(pendingBefore || [], serial);
  let attempted = 0;
  for (const id of ids) {
    attempted += 1;
    await deleteOrder(id).catch(() => false);
  }
  const after = await fetchPending().catch(() => null);
  if (!after) return { attempted, remainingIds: ids, verified: false };
  const remainingIds = serialPendingIds(after, serial);
  return { attempted, remainingIds, verified: remainingIds.length === 0 };
}
