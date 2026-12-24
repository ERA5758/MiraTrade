import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Notifikasi WhatsApp MiraTrade dari nomor sistem.
// Default MATI: pengguna harus mengisi nomor, memverifikasinya dengan
// kode yang dikirim ke nomor itu, lalu mengaktifkan + memilih jenisnya.
// Nomor tujuan disimpan terenkripsi di volume server dan tidak pernah
// ditampilkan penuh di UI/log (hanya tersamar).

export const WA_EVENT_TYPES = [
  'order_open',
  'order_close',
  'bot_error',
  'margin_warning',
  'subscription_expiring',
] as const;
export type WaEventType = (typeof WA_EVENT_TYPES)[number];
export type WaPrefs = Record<WaEventType, boolean>;

export const WA_CODE_TTL_MS = 10 * 60_000;
export const WA_CODE_MAX_ATTEMPTS = 5;
export const WA_CODE_MAX_PER_HOUR = 3;
export const WA_MAX_PER_HOUR = 20;
export const WA_MERGE_WINDOW_MS = 20_000;

export function defaultWaPrefs(): WaPrefs {
  return {
    order_open: true,
    order_close: true,
    bot_error: true,
    margin_warning: true,
    subscription_expiring: true,
  };
}

export function sanitizeWaPrefs(raw: unknown): WaPrefs {
  const base = defaultWaPrefs();
  if (!raw || typeof raw !== 'object') return base;
  const obj = raw as Record<string, unknown>;
  for (const key of WA_EVENT_TYPES) {
    if (typeof obj[key] === 'boolean') base[key] = obj[key] as boolean;
  }
  return base;
}

/** Normalisasi nomor Indonesia ke format 62xxxxxxxxxx, null bila tidak valid. */
export function normalizeWaNumber(raw: unknown): string | null {
  let digits = String(raw ?? '').replace(/\D/g, '');
  if (digits.startsWith('0')) digits = `62${digits.slice(1)}`;
  else if (digits.startsWith('8')) digits = `62${digits}`;
  if (!/^62[0-9]{8,13}$/.test(digits)) return null;
  return digits;
}

export function maskWaNumber(number: string): string {
  if (number.length < 8) return '••••';
  return `${number.slice(0, 4)}••••••${number.slice(-3)}`;
}

function encryptionKey(secret: string): Buffer {
  return createHash('sha256').update(`miratrade-wa-notif:${secret}`).digest();
}

export function encryptWaNumber(number: string, secret: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey(secret), iv);
  const enc = Buffer.concat([cipher.update(number, 'utf8'), cipher.final()]);
  return [iv.toString('base64'), cipher.getAuthTag().toString('base64'), enc.toString('base64')].join('.');
}

export function decryptWaNumber(payload: string, secret: string): string | null {
  try {
    const [ivB64, tagB64, dataB64] = String(payload || '').split('.');
    if (!ivB64 || !tagB64 || !dataB64) return null;
    const decipher = createDecipheriv('aes-256-gcm', encryptionKey(secret), Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    return Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]).toString('utf8');
  } catch {
    return null;
  }
}

export function hashWaCode(uid: string, number: string, code: string): string {
  return createHash('sha256').update(`${uid}:${number}:${code}`).digest('hex');
}

export function waCodeMatches(uid: string, number: string, code: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashWaCode(uid, number, code), 'hex');
  const expected = Buffer.from(String(expectedHash || ''), 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export interface WaUserRecord {
  enabled: boolean;
  verified: boolean;
  numberEnc: string;
  numberMasked: string;
  prefs: WaPrefs;
  pendingCodeHash?: string;
  pendingNumberEnc?: string;
  pendingNumberMasked?: string;
  pendingExpiresAtMs?: number;
  pendingAttempts?: number;
  codeSentAtMs: number[];
  sentAtMs: number[];
  lastEventKeys: Record<string, number>;
  updatedAtMs: number;
}

export interface WaQueuedMessage {
  uid: string;
  type: WaEventType;
  lines: string[];
  firstAtMs: number;
  attempts: number;
}

export function emptyWaRecord(now = Date.now()): WaUserRecord {
  return {
    enabled: false,
    verified: false,
    numberEnc: '',
    numberMasked: '',
    prefs: defaultWaPrefs(),
    codeSentAtMs: [],
    sentAtMs: [],
    lastEventKeys: {},
    updatedAtMs: now,
  };
}

export type WaCodeState = 'none' | 'pending' | 'expired' | 'locked';

/** Keadaan kode verifikasi yang sedang menunggu, untuk status UI + error spesifik. */
export function pendingWaCodeState(record: WaUserRecord | null, now = Date.now()): WaCodeState {
  if (!record?.pendingCodeHash || !record.pendingNumberEnc) return 'none';
  if (!record.pendingExpiresAtMs || now > record.pendingExpiresAtMs) return 'expired';
  if ((record.pendingAttempts || 0) >= WA_CODE_MAX_ATTEMPTS) return 'locked';
  return 'pending';
}

export function publicWaSettings(record: WaUserRecord | null, configured: boolean, now = Date.now()) {
  const rec = record ?? emptyWaRecord();
  const codeState = pendingWaCodeState(rec, now);
  return {
    configured,
    enabled: Boolean(rec.enabled && rec.verified),
    verified: Boolean(rec.verified),
    numberMasked: rec.numberMasked || '',
    pendingNumberMasked: rec.pendingNumberMasked || '',
    codePending: codeState === 'pending',
    codeState,
    codeExpiresAtMs: codeState === 'pending' ? rec.pendingExpiresAtMs || 0 : 0,
    prefs: sanitizeWaPrefs(rec.prefs),
  };
}

/**
 * Serialisasi record untuk penyimpanan persisten bersama (Firestore
 * users/{uid}/waNotifications/settings, field recordJson). Hash kode +
 * nomor terenkripsi ikut tersimpan agar verifikasi tetap jalan sesudah
 * proses server restart/redeploy atau pindah instance — sebelumnya
 * record hanya di file volume lokal yang bisa hilang saat redeploy.
 */
export function serializeWaRecord(record: WaUserRecord): string {
  return JSON.stringify(record);
}

export function parseWaRecord(raw: unknown): WaUserRecord | null {
  try {
    const obj = typeof raw === 'string' ? JSON.parse(raw) : raw;
    if (!obj || typeof obj !== 'object') return null;
    const rec = obj as Partial<WaUserRecord>;
    return {
      ...emptyWaRecord(),
      ...rec,
      enabled: Boolean(rec.enabled),
      verified: Boolean(rec.verified),
      numberEnc: String(rec.numberEnc || ''),
      numberMasked: String(rec.numberMasked || ''),
      prefs: sanitizeWaPrefs(rec.prefs),
      codeSentAtMs: Array.isArray(rec.codeSentAtMs) ? rec.codeSentAtMs.filter((t) => Number.isFinite(t)) : [],
      sentAtMs: Array.isArray(rec.sentAtMs) ? rec.sentAtMs.filter((t) => Number.isFinite(t)) : [],
      lastEventKeys:
        rec.lastEventKeys && typeof rec.lastEventKeys === 'object' ? rec.lastEventKeys : {},
    };
  } catch {
    return null;
  }
}

/** Boleh kirim kode verifikasi baru? Rate limit per pengguna. */
export function canSendWaCode(record: WaUserRecord, now = Date.now()): boolean {
  const recent = (record.codeSentAtMs || []).filter((t) => now - t < 60 * 60_000);
  return recent.length < WA_CODE_MAX_PER_HOUR;
}

/** Batas anti-spam notifikasi per jam per pengguna. */
export function waHourlyRemaining(record: WaUserRecord, now = Date.now()): number {
  const recent = (record.sentAtMs || []).filter((t) => now - t < 60 * 60_000);
  return Math.max(0, WA_MAX_PER_HOUR - recent.length);
}

export function shouldNotifyWa(
  record: WaUserRecord | null,
  type: WaEventType,
  dedupeKey: string,
  dedupeWindowMs: number,
  now = Date.now()
): boolean {
  if (!record || !record.enabled || !record.verified || !record.numberEnc) return false;
  if (!sanitizeWaPrefs(record.prefs)[type]) return false;
  if (waHourlyRemaining(record, now) <= 0) return false;
  const last = record.lastEventKeys?.[dedupeKey] || 0;
  if (dedupeWindowMs > 0 && now - last < dedupeWindowMs) return false;
  return true;
}

/**
 * Antrean gabung: notifikasi beruntun pengguna+jenis yang sama dalam
 * jendela gabung disatukan jadi satu pesan WA.
 */
export class WaMergeQueue {
  private queue = new Map<string, WaQueuedMessage>();

  enqueue(uid: string, type: WaEventType, line: string, now = Date.now()): WaQueuedMessage {
    const key = `${uid}:${type}`;
    const existing = this.queue.get(key);
    if (existing && now - existing.firstAtMs < WA_MERGE_WINDOW_MS) {
      if (existing.lines.length < 8) existing.lines.push(line);
      else if (!existing.lines[existing.lines.length - 1].startsWith('+')) {
        existing.lines.push('+ notifikasi lain');
      }
      return existing;
    }
    const msg: WaQueuedMessage = { uid, type, lines: [line], firstAtMs: now, attempts: 0 };
    this.queue.set(key, msg);
    return msg;
  }

  /** Ambil pesan yang jendela gabungnya sudah lewat (atau semua bila force). */
  drainReady(now = Date.now(), force = false): WaQueuedMessage[] {
    const ready: WaQueuedMessage[] = [];
    for (const [key, msg] of Array.from(this.queue.entries())) {
      if (force || now - msg.firstAtMs >= WA_MERGE_WINDOW_MS) {
        ready.push(msg);
        this.queue.delete(key);
      }
    }
    return ready;
  }

  requeue(msg: WaQueuedMessage): void {
    this.queue.set(`${msg.uid}:${msg.type}`, msg);
  }

  get size(): number {
    return this.queue.size;
  }
}

const WA_TITLES: Record<WaEventType, string> = {
  order_open: 'Order dibuka',
  order_close: 'Order tertutup',
  bot_error: 'Bot berhenti / error',
  margin_warning: 'Peringatan margin / drawdown',
  subscription_expiring: 'Langganan MiraTrade mau habis',
};

export function formatWaMessage(type: WaEventType, lines: string[]): string {
  const body = lines.map((l) => String(l).trim()).filter(Boolean).slice(0, 9).join('\n');
  return `*MiraTrade — ${WA_TITLES[type]}*\n${body}\n\nBuka aplikasi MiraTrade untuk detailnya. Matikan notifikasi ini di Pengaturan bila tidak diperlukan.`;
}

export function formatWaCodeMessage(code: string): string {
  return `*MiraTrade*\nKode verifikasi notifikasi WhatsApp Anda: *${code}*\nKode berlaku 10 menit. Jangan berikan kode ini ke siapa pun. Bila Anda tidak meminta kode ini, abaikan pesan ini.`;
}

/** Penyimpanan persisten per pengguna di volume server (JSON, mode 600). */
export class WaNotificationStore {
  private records = new Map<string, WaUserRecord>();
  private filePath: string;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'wa-notifications.json');
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Record<string, WaUserRecord>;
        for (const [uid, rec] of Object.entries(parsed || {})) {
          this.records.set(uid, { ...emptyWaRecord(), ...rec, prefs: sanitizeWaPrefs(rec?.prefs) });
        }
      }
    } catch {
      this.records.clear();
    }
  }

  get(uid: string): WaUserRecord | null {
    return this.records.get(uid) ?? null;
  }

  /** Simpan + tulis file; false bila file gagal ditulis (jangan diam). */
  set(uid: string, record: WaUserRecord): boolean {
    record.updatedAtMs = Date.now();
    this.records.set(uid, record);
    return this.persist();
  }

  entries(): Array<[string, WaUserRecord]> {
    return Array.from(this.records.entries());
  }

  private persist(): boolean {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp`;
      fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(this.records)), { mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
      return true;
    } catch (err) {
      console.warn('[wa-notif] gagal menyimpan pengaturan:', (err as Error)?.message);
      return false;
    }
  }
}
