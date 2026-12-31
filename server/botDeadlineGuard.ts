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
  const serial = typeof r.serial === 'string' && /^BOT-\d{3,4}$/.test(r.serial) ? r.serial : '';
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

/** Komentar broker milik seri bot ini persis (bukan bot lain/manual). */
export function isSerialComment(comment: unknown, serial: string): boolean {
  if (!serial) return false;
  // Broker dapat mengubah kapitalisasi/menambah sufiks komentar MT5.
  // Kenali seri persis sebagai token utuh: BOT-007 tidak cocok BOT-0071.
  const c = String(comment || '').toUpperCase();
  const wanted = `MIRATRADE-${serial.toUpperCase()}`;
  let i = c.indexOf(wanted);
  while (i >= 0) {
    const after = c[i + wanted.length] || '';
    if (!/[0-9]/.test(after)) return true;
    i = c.indexOf(wanted, i + 1);
  }
  return false;
}

export interface PendingCancelResult {
  attempted: number;
  remainingIds: string[];
  verified: boolean;
}

/**
 * Batalkan pending seri bot lalu BACA ULANG daftar pending broker.
 * verified hanya true bila bacaan ulang terbukti tidak menyisakan
 * pending seri itu; DELETE yang mengaku ok tidak cukup (bug 1 Jan
 * 2027: penanda sekali pakai membuat pending yang tidak terlihat di
 * bacaan pertama tidak pernah dicoba lagi sampai terpicu).
 */
export async function cancelSerialPendingVerified(
  orders: Array<{ id: string; comment?: string }>,
  serial: string,
  deleteOrder: (orderId: string) => Promise<boolean>,
  refetchOrders: () => Promise<Array<{ id: string; comment?: string }> | null>
): Promise<PendingCancelResult> {
  const ids = serialPendingIds(orders, serial);
  for (const id of ids) await deleteOrder(id).catch(() => false);
  const after = await refetchOrders().catch(() => null);
  if (!after) return { attempted: ids.length, remainingIds: ids, verified: false };
  const remainingIds = serialPendingIds(after, serial);
  return { attempted: ids.length, remainingIds, verified: remainingIds.length === 0 };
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
