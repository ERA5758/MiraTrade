import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

// Notifikasi WhatsApp MiraTrade ke grup WhatsApp buatan pelanggan
// sendiri, dikirim lewat akun MiraHub pelanggan (pairing nomornya
// sendiri, kuota WA pelanggan terpotong per kiriman sukses).
// Default MATI: pelanggan pairing di MiraHub, memilih satu grup dari
// device-nya sendiri (bukti kepemilikan, tanpa kode verifikasi nomor),
// lalu mengaktifkan + memilih jenisnya. Tidak ada fallback ke nomor
// sistem/nomor pribadi. Kredensial MiraHub + nomor lama (migrasi)
// disimpan terenkripsi server-side dan tidak pernah ke klien/log.

export const WA_EVENT_TYPES = [
  'order_open',
  'order_close',
  'bot_error',
  'margin_warning',
  'subscription_expiring',
  'scanner',
  'daily_summary',
  'daytrade',
  'autopilot',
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
    // Master WA tetap default mati; bila pengguna mengaktifkan grup,
    // snapshot scanner ikut terkirim kecuali dimatikan di Pengaturan.
    scanner: true,
    // Ringkasan harian default MATI: pelanggan menyalakan sendiri di
    // Pengaturan (master WA juga default mati).
    daily_summary: false,
    // Snapshot eksekusi demo DayTrade: master WA tetap default mati;
    // bila grup aktif, snapshot ikut kecuali dimatikan di Pengaturan.
    daytrade: true,
    // Laporan Mira Autopilot Demo: master WA tetap default mati; bila
    // grup aktif, laporan ikut kecuali dimatikan di Pengaturan.
    autopilot: true,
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

/** Enkripsi AES-GCM generik untuk kredensial MiraHub (server-only). */
export const encryptWaSecret = encryptWaNumber;
export const decryptWaSecret = decryptWaNumber;

export function hashWaCode(uid: string, number: string, code: string): string {
  return createHash('sha256').update(`${uid}:${number}:${code}`).digest('hex');
}

export function waCodeMatches(uid: string, number: string, code: string, expectedHash: string): boolean {
  const actual = Buffer.from(hashWaCode(uid, number, code), 'hex');
  const expected = Buffer.from(String(expectedHash || ''), 'hex');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export interface WaMiraHubState {
  /** JSON {apiKey, webhookSecret} terenkripsi AES-GCM, tidak pernah ke klien. */
  credentialsEnc?: string;
  plan?: MiraHubPlan;
  quotaWhatsapp?: number;
  ownerEmail?: string;
  externalTenantId?: string;
  provisionedAtMs?: number;
  paired?: boolean;
  senderNumberMasked?: string;
  quota?: { limit: number; used: number; remaining: number; periodKey: string };
  tenantStatus?: string;
  /** Kredensial ditolak MiraHub (401/403) pada cek status terakhir. */
  unauthorized?: boolean;
  lastError?: string;
  lastErrorAtMs?: number;
  lastStatusAtMs?: number;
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
  /** Grup WhatsApp tujuan terpilih (pengganti nomor pribadi). */
  groupId?: string;
  groupName?: string;
  mirahub?: WaMiraHubState;
  lastSendStatus?: string;
  lastSendError?: string;
  lastSendAtMs?: number;
  /** Kendali EA lewat WA: nomor pemilik terverifikasi OTP (terenkripsi). */
  controlEnabled?: boolean;
  controlNumberEnc?: string;
  controlNumberMasked?: string;
  controlVerifiedAtMs?: number;
  /** OTP pendaftaran/ganti/hapus nomor pemilik yang sedang menunggu. */
  controlOtpHash?: string;
  controlOtpNumberEnc?: string;
  controlOtpNumberMasked?: string;
  controlOtpPurpose?: 'register' | 'remove';
  controlOtpExpiresAtMs?: number;
  controlOtpAttempts?: number;
  controlOtpSentAtMs?: number[];
  /** Konfirmasi YA matikan-semua yang menunggu (kedaluwarsa 5 menit). */
  controlPendingConfirm?: { action: 'stop_all'; expiresAtMs: number } | null;
  controlLastCommandAtMs?: number;
}

export interface WaQueuedMessage {
  uid: string;
  type: WaEventType;
  lines: string[];
  firstAtMs: number;
  attempts: number;
  /** Stabil per kejadian: retry tidak memotong kuota WA dua kali. */
  idempotencyKey: string;
  /** Pesan gambar+caption (scanner): tidak pernah digabung teks lain. */
  imageDataUrl?: string;
  caption?: string;
  scannerEntryId?: string;
  /** Kunci idempoten pesan gambar non-scanner (mis. daytrade-<planId>). */
  imageKey?: string;
  onScannerResult?: (result: { ok: boolean; status: string; message: string }) => void;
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

export interface WaPublicExtra {
  /** Env provisioning MiraHub terpasang di server (koneksi otomatis bisa jalan). */
  autoConnectAvailable?: boolean;
  subscriptionActive?: boolean;
  subscriptionStatus?: string;
}

export function publicWaSettings(
  record: WaUserRecord | null,
  configured: boolean,
  now = Date.now(),
  extra: WaPublicExtra = {}
) {
  const rec = record ?? emptyWaRecord();
  const codeState = pendingWaCodeState(rec, now);
  const mh = rec.mirahub || {};
  const hasCredentials = Boolean(mh.credentialsEnc);
  const hasGroup = isValidWaGroupId(rec.groupId);
  const autoConnectAvailable = Boolean(extra.autoConnectAvailable);
  const mirahubStatus = !hasCredentials
    ? autoConnectAvailable
      ? 'not_connected'
      : 'unavailable'
    : mh.unauthorized
      ? 'disconnected'
      : mh.paired
        ? 'paired'
        : 'not_paired';
  return {
    // configured = jalur MiraHub pelanggan bisa dipakai (sudah ada
    // kredensial, atau koneksi otomatis tersedia untuk provisioning).
    configured: Boolean(configured || hasCredentials || autoConnectAvailable),
    autoConnectAvailable,
    enabled: Boolean(rec.enabled && hasGroup),
    // Legacy: status verifikasi nomor lama dipertahankan untuk migrasi,
    // tetapi bukan lagi gerbang kirim (tujuan sekarang grup terpilih).
    verified: Boolean(rec.verified),
    numberMasked: rec.numberMasked || '',
    pendingNumberMasked: rec.pendingNumberMasked || '',
    codePending: codeState === 'pending',
    codeState,
    codeExpiresAtMs: codeState === 'pending' ? rec.pendingExpiresAtMs || 0 : 0,
    prefs: sanitizeWaPrefs(rec.prefs),
    hasGroup,
    groupId: hasGroup ? rec.groupId : '',
    groupName: hasGroup ? rec.groupName || '' : '',
    needsGroup: !hasGroup,
    subscriptionActive: extra.subscriptionActive,
    subscriptionStatus: extra.subscriptionStatus || '',
    control: {
      enabled: Boolean(rec.controlEnabled && rec.controlNumberEnc),
      numberMasked: rec.controlNumberMasked || '',
      verifiedAtMs: rec.controlVerifiedAtMs || 0,
      otpPending: Boolean(
        rec.controlOtpHash && rec.controlOtpExpiresAtMs && rec.controlOtpExpiresAtMs > now
      ),
      otpPurpose: rec.controlOtpPurpose || '',
      otpNumberMasked: rec.controlOtpNumberMasked || '',
      otpExpiresAtMs: rec.controlOtpExpiresAtMs || 0,
    },
    mirahub: {
      status: mirahubStatus,
      connected: hasCredentials && !mh.unauthorized,
      provisionedAtMs: mh.provisionedAtMs || 0,
      paired: Boolean(mh.paired),
      senderNumberMasked: mh.senderNumberMasked || '',
      plan: mh.plan || '',
      quotaCap: typeof mh.quotaWhatsapp === 'number' ? mh.quotaWhatsapp : null,
      quota: mh.quota || null,
      tenantStatus: mh.tenantStatus || '',
      lastError: mh.lastError || rec.lastSendError || '',
      lastSendStatus: rec.lastSendStatus || '',
      lastSendAtMs: rec.lastSendAtMs || 0,
      hubUrl: 'https://hub.era5758.biz.id',
    },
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
      groupId: isValidWaGroupId(rec.groupId) ? String(rec.groupId) : undefined,
      groupName: rec.groupName ? String(rec.groupName).slice(0, 120) : undefined,
      mirahub:
        rec.mirahub && typeof rec.mirahub === 'object' ? (rec.mirahub as WaMiraHubState) : undefined,
      lastSendStatus: rec.lastSendStatus ? String(rec.lastSendStatus) : undefined,
      lastSendError: rec.lastSendError ? String(rec.lastSendError).slice(0, 300) : undefined,
      lastSendAtMs: Number.isFinite(rec.lastSendAtMs) ? rec.lastSendAtMs : undefined,
      controlEnabled: Boolean(rec.controlEnabled),
      controlNumberEnc: rec.controlNumberEnc ? String(rec.controlNumberEnc) : undefined,
      controlNumberMasked: rec.controlNumberMasked ? String(rec.controlNumberMasked).slice(0, 32) : undefined,
      controlVerifiedAtMs: Number.isFinite(rec.controlVerifiedAtMs) ? rec.controlVerifiedAtMs : undefined,
      controlOtpHash: rec.controlOtpHash ? String(rec.controlOtpHash) : undefined,
      controlOtpNumberEnc: rec.controlOtpNumberEnc ? String(rec.controlOtpNumberEnc) : undefined,
      controlOtpNumberMasked: rec.controlOtpNumberMasked ? String(rec.controlOtpNumberMasked).slice(0, 32) : undefined,
      controlOtpPurpose: rec.controlOtpPurpose === 'remove' ? 'remove' : rec.controlOtpPurpose === 'register' ? 'register' : undefined,
      controlOtpExpiresAtMs: Number.isFinite(rec.controlOtpExpiresAtMs) ? rec.controlOtpExpiresAtMs : undefined,
      controlOtpAttempts: Number.isFinite(rec.controlOtpAttempts) ? Math.max(0, Math.floor(rec.controlOtpAttempts as number)) : undefined,
      controlOtpSentAtMs: Array.isArray(rec.controlOtpSentAtMs) ? rec.controlOtpSentAtMs.filter((t) => Number.isFinite(t)) : undefined,
      controlPendingConfirm:
        rec.controlPendingConfirm && rec.controlPendingConfirm.action === 'stop_all' && Number.isFinite(rec.controlPendingConfirm.expiresAtMs)
          ? { action: 'stop_all' as const, expiresAtMs: rec.controlPendingConfirm.expiresAtMs }
          : null,
      controlLastCommandAtMs: Number.isFinite(rec.controlLastCommandAtMs) ? rec.controlLastCommandAtMs : undefined,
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
  // Tujuan wajib grup terpilih + kredensial MiraHub pelanggan.
  // Nomor pribadi lama yang terverifikasi TIDAK lagi jadi tujuan.
  if (!record || !record.enabled || !isValidWaGroupId(record.groupId)) return false;
  if (!record.mirahub?.credentialsEnc) return false;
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

  enqueue(
    uid: string,
    type: WaEventType,
    line: string,
    now = Date.now(),
    idempotencyKey?: string
  ): WaQueuedMessage {
    const key = `${uid}:${type}`;
    const existing = this.queue.get(key);
    if (existing && now - existing.firstAtMs < WA_MERGE_WINDOW_MS) {
      if (existing.lines.length < 8) existing.lines.push(line);
      else if (!existing.lines[existing.lines.length - 1].startsWith('+')) {
        existing.lines.push('+ notifikasi lain');
      }
      return existing;
    }
    const msg: WaQueuedMessage = {
      uid,
      type,
      lines: [line],
      firstAtMs: now,
      attempts: 0,
      idempotencyKey: idempotencyKey || waIdempotencyKey(uid, type, `${now}`),
    };
    this.queue.set(key, msg);
    return msg;
  }

  /** Ambil pesan yang jendela gabungnya sudah lewat (atau semua bila force). */
  drainReady(now = Date.now(), force = false): WaQueuedMessage[] {
    const ready: WaQueuedMessage[] = [];
    for (const [key, msg] of Array.from(this.queue.entries())) {
      if (force || msg.imageDataUrl || now - msg.firstAtMs >= WA_MERGE_WINDOW_MS) {
        ready.push(msg);
        this.queue.delete(key);
      }
    }
    return ready;
  }

  enqueueImage(msg: WaQueuedMessage): WaQueuedMessage {
    const key = `${msg.uid}:image:${msg.imageKey || msg.scannerEntryId || msg.idempotencyKey}`;
    const existing = this.queue.get(key);
    if (existing) return existing;
    this.queue.set(key, msg);
    return msg;
  }

  requeue(msg: WaQueuedMessage): void {
    const key = msg.imageDataUrl
      ? `${msg.uid}:image:${msg.imageKey || msg.scannerEntryId || msg.idempotencyKey}`
      : `${msg.uid}:${msg.type}`;
    this.queue.set(key, msg);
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
  scanner: 'Mira AI Scanner Pro',
  daily_summary: 'Ringkasan Harian',
  daytrade: 'Mira DayTrade (akun demo)',
  autopilot: 'Mira Autopilot',
};

/**
 * Judul WA autopilot mengikuti mode PERISTIWA itu sendiri, dibaca dari
 * isi pesan yang diantrekan saat peristiwa terjadi (bukan mode aktif
 * saat pesan akhirnya terkirim). Event AKUN REAL tidak boleh berjudul
 * demo, dan sebaliknya. Tanpa penanda mode yang jelas judul netral.
 */
export function autopilotWaTitle(lines: string[]): string {
  const body = lines.join('\n');
  if (/AKUN REAL/.test(body)) return 'Mira Autopilot (AKUN REAL)';
  if (/akun demo|Autopilot Demo/i.test(body)) return 'Mira Autopilot (akun demo)';
  return 'Mira Autopilot';
}

export function formatWaMessage(type: WaEventType, lines: string[]): string {
  const body = lines.map((l) => String(l).trim()).filter(Boolean).slice(0, 9).join('\n');
  const title = type === 'autopilot' ? autopilotWaTitle(lines) : WA_TITLES[type];
  return `*MiraTrade — ${title}*\n${body}\n\nBuka aplikasi MiraTrade untuk detailnya. Matikan notifikasi ini di Pengaturan bila tidak diperlukan.`;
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


// ---------------------------------------------------------------------------
// MiraHub pelanggan: pemetaan paket -> kuota WA, keputusan provisioning
// ulang, grup tujuan, dan pemetaan status kirim. Murni (tanpa HTTP)
// supaya bisa dites; panggilan HTTP ada di server.ts.
// ---------------------------------------------------------------------------

export type MiraHubPlan = 'trial' | 'basic' | 'advanced' | 'pro';

export const MIRAHUB_WA_QUOTA_CAPS: Record<MiraHubPlan, number> = {
  trial: 500,
  basic: 500,
  advanced: 2000,
  pro: 10000,
};

export interface MiraHubDesired {
  plan: MiraHubPlan;
  quotaWhatsapp: number;
  active: boolean;
  reason: 'active' | 'trial' | 'expired' | 'unknown';
}

/**
 * Paket langganan MiraTrade -> plan+cap kuota WA MiraHub.
 * ACTIVE memakai paketnya; PENDING_LIVE (masa berlaku belum berjalan)
 * diperlakukan trial; kedaluwarsa/tidak terbaca kuota 0 — tidak ada
 * kuota gratis diam-diam.
 */
export function miraHubPlanForSubscription(sub: {
  status?: string;
  planId?: string;
}): MiraHubDesired {
  const planId = String(sub?.planId || '').toUpperCase();
  const plan: MiraHubPlan =
    planId === 'PRO' ? 'pro' : planId === 'ADVANCED' ? 'advanced' : 'basic';
  if (sub?.status === 'ACTIVE') {
    return { plan, quotaWhatsapp: MIRAHUB_WA_QUOTA_CAPS[plan], active: true, reason: 'active' };
  }
  if (sub?.status === 'PENDING_LIVE') {
    return { plan: 'trial', quotaWhatsapp: MIRAHUB_WA_QUOTA_CAPS.trial, active: true, reason: 'trial' };
  }
  if (sub?.status === 'EXPIRED') {
    return { plan, quotaWhatsapp: 0, active: false, reason: 'expired' };
  }
  return { plan, quotaWhatsapp: 0, active: false, reason: 'unknown' };
}

/** externalTenantId stabil per user, charset [A-Za-z0-9._-]. */
export function miraHubExternalTenantId(uid: string): string {
  const clean = String(uid || '').replace(/[^A-Za-z0-9._-]/g, '-').slice(0, 80);
  return `user-${clean || 'unknown'}`;
}

/**
 * Provisioning ulang HANYA bila belum ada kredensial, plan/kuota/email
 * berubah, atau dipaksa sesudah apiKey ditolak 401 sekali. Kredensial
 * MiraHub berotasi tiap panggilan sah, jadi jangan provisioning tiap
 * panel dibuka.
 */
export function shouldReprovisionMiraHub(
  state: WaMiraHubState | undefined,
  desired: MiraHubDesired & { ownerEmail: string },
  forceAfter401 = false
): boolean {
  if (forceAfter401) return true;
  if (!state?.credentialsEnc) return true;
  if (state.plan !== desired.plan) return true;
  if (state.quotaWhatsapp !== desired.quotaWhatsapp) return true;
  if ((state.ownerEmail || '').toLowerCase() !== desired.ownerEmail.toLowerCase()) return true;
  return false;
}

/** Jeda minimum antar tekan tombol Hubungkan ulang (anti spam rotasi kredensial). */
export const MIRAHUB_RECONNECT_COOLDOWN_MS = 15000;

export function miraHubReconnectCooldownRemainingMs(
  lastAttemptAtMs: number | undefined,
  now = Date.now()
): number {
  if (!lastAttemptAtMs) return 0;
  return Math.max(0, MIRAHUB_RECONNECT_COOLDOWN_MS - (now - lastAttemptAtMs));
}

export interface MiraHubReconnectOutcome {
  ok: boolean;
  code: 'RECONNECTED_PAIRED' | 'RECONNECTED_NOT_PAIRED' | 'RECONNECT_FAILED';
  message: string;
}

/**
 * Hasil tombol Hubungkan ulang dari keadaan nyata sesudah provisioning:
 * provisioning gagal = gagal jelas; provisioning sukses tapi WhatsApp
 * belum pairing = koneksi MiraHub beres, langkah berikutnya pairing
 * (bukan provisioning lagi); sukses + pairing = terhubung penuh.
 */
export function mapMiraHubReconnectOutcome(input: {
  provisioned: boolean;
  /** Status sesudah provisioning tetap terputus (kredensial ditolak lagi). */
  disconnected?: boolean;
  paired?: boolean;
  senderNumberMasked?: string;
  lastError?: string;
}): MiraHubReconnectOutcome {
  if (!input.provisioned || input.disconnected) {
    return {
      ok: false,
      code: 'RECONNECT_FAILED',
      message:
        input.lastError ||
        'Hubungkan ulang MiraHub gagal. Periksa koneksi internet lalu coba lagi sebentar.',
    };
  }
  if (!input.paired) {
    return {
      ok: true,
      code: 'RECONNECTED_NOT_PAIRED',
      message:
        'MiraHub terhubung ulang. WhatsApp Anda belum pairing — pairing nomor WhatsApp Anda sendiri di hub.era5758.biz.id (login email yang sama), lalu kembali ke sini.',
    };
  }
  return {
    ok: true,
    code: 'RECONNECTED_PAIRED',
    message: `MiraHub terhubung ulang${input.senderNumberMasked ? `, nomor pengirim ${input.senderNumberMasked}` : ''}. Notifikasi siap dikirim ke grup pilihan Anda.`,
  };
}

export function isValidWaGroupId(raw: unknown): boolean {
  return /^[0-9]{5,30}(-[0-9]{5,30})?@g\.us$/.test(String(raw || '').trim());
}

export interface WaGroupOption {
  groupId: string;
  name: string;
  participants: number;
}

export function sanitizeWaGroups(raw: unknown): WaGroupOption[] {
  if (!Array.isArray(raw)) return [];
  const out: WaGroupOption[] = [];
  const seen = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const g = item as Record<string, unknown>;
    const groupId = String(g.groupId || '').trim();
    if (!isValidWaGroupId(groupId) || seen.has(groupId)) continue;
    seen.add(groupId);
    out.push({
      groupId,
      name: String(g.name || 'Grup WhatsApp').replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, 120) || 'Grup WhatsApp',
      participants: Math.max(0, Math.round(Number(g.participants) || 0)),
    });
    if (out.length >= 100) break;
  }
  return out;
}

/** Kunci idempotensi stabil per kejadian (retry = kunci sama). */
export function waIdempotencyKey(uid: string, type: string, dedupeKey: string): string {
  const hash = createHash('sha256').update(`${uid}:${type}:${dedupeKey}`).digest('hex');
  return `miratrade-${hash.slice(0, 40)}`;
}

export type MiraHubSendStatus =
  | 'sent'
  | 'not_paired'
  | 'quota_exceeded'
  | 'invalid_number'
  | 'group_not_member'
  | 'unauthorized'
  | 'unavailable'
  | 'error';

export interface MiraHubSendOutcome {
  ok: boolean;
  status: MiraHubSendStatus;
  /** Boleh dicoba lagi (gangguan sesaat), bukan penolakan pasti. */
  retryable: boolean;
  message: string;
}

/**
 * Petakan status kirim MiraHub ke hasil jujur untuk panel/log.
 * not_paired/quota_exceeded/group_not_member TIDAK retry dan TIDAK
 * jatuh ke nomor sistem/nomor pribadi — gagal jelas tercatat.
 */
export function mapMiraHubSendStatus(
  rawStatus: unknown,
  httpStatus = 200,
  rawMessage?: unknown
): MiraHubSendOutcome {
  const status = String(rawStatus || '').toLowerCase();
  const detail = String(rawMessage || '').slice(0, 200);
  if (status === 'sent' || status === 'ok' || status === 'duplicate') {
    return { ok: true, status: 'sent', retryable: false, message: 'Terkirim ke grup WhatsApp pilihan Anda.' };
  }
  if (status === 'not_paired') {
    return {
      ok: false, status: 'not_paired', retryable: false,
      message: 'WhatsApp MiraHub Anda belum pairing. Pairing nomor WhatsApp Anda sendiri di hub.era5758.biz.id (login email yang sama), lalu coba lagi.',
    };
  }
  if (status === 'quota_exceeded') {
    return {
      ok: false, status: 'quota_exceeded', retryable: false,
      message: 'Kuota WhatsApp MiraHub bulan ini habis. Notifikasi tidak dikirim.',
    };
  }
  if (status === 'group_not_member' || status === 'not_a_member' || status === 'invalid_group') {
    return {
      ok: false, status: 'group_not_member', retryable: false,
      message: 'Nomor MiraHub Anda tidak ada di grup terpilih. Pastikan nomor itu anggota grup, lalu pilih ulang grupnya di Pengaturan.',
    };
  }
  if (status === 'invalid_number' || status === 'invalid_recipient') {
    return {
      ok: false, status: 'invalid_number', retryable: false,
      message: 'Grup tujuan tidak valid. Pilih ulang grup WhatsApp di Pengaturan.',
    };
  }
  if (status === 'unauthorized' || httpStatus === 401 || httpStatus === 403) {
    return {
      ok: false, status: 'unauthorized', retryable: false,
      message: 'Koneksi MiraHub ditolak. Buka panel notifikasi WhatsApp untuk menghubungkan ulang otomatis.',
    };
  }
  if (httpStatus === 503 || status === 'unavailable' || status === 'not_configured') {
    return {
      ok: false, status: 'unavailable', retryable: false,
      message: 'Koneksi otomatis MiraHub belum tersedia. Notifikasi tidak dikirim ke mana pun.',
    };
  }
  return {
    ok: false, status: 'error', retryable: true,
    message: detail ? `Pengiriman ke grup gagal: ${detail}` : 'Pengiriman ke grup WhatsApp gagal. Coba lagi sebentar.',
  };
}

// ---------------------------------------------------------------------------
// Konteks bot untuk pesan kejadian (order dibuka/tertutup, bot error).
// Data berasal dari konfigurasi bot kejadian itu (demo: config server;
// real: metadata terstruktur yang didaftarkan klien lewat lease/order),
// divalidasi + dibersihkan di sini supaya nama indikator tidak dikarang
// dan teks bebas klien tidak bisa menyuntikkan baris pesan palsu.
// ---------------------------------------------------------------------------

const WA_INDICATOR_LABELS: Record<string, string> = {
  PRICE: 'Harga',
  EMA: 'EMA',
  SMA: 'SMA',
  MACD_LINE: 'MACD',
  MACD_SIGNAL: 'Signal MACD',
  RSI: 'RSI',
  BB_UPPER: 'Bollinger Atas',
  BB_MIDDLE: 'Bollinger Tengah',
  BB_LOWER: 'Bollinger Bawah',
  ICHIMOKU_TENKAN: 'Ichimoku Tenkan',
  ICHIMOKU_KIJUN: 'Ichimoku Kijun',
  ICHIMOKU_SENKOU_A: 'Ichimoku Senkou A (Kumo)',
  ICHIMOKU_SENKOU_B: 'Ichimoku Senkou B (Kumo)',
  ICHIMOKU_CHIKOU: 'Ichimoku Chikou',
  VWAP: 'VWAP',
  SUPERTREND: 'Supertrend',
  ATR: 'ATR',
  STOCH_K: 'Stochastic %K',
  STOCH_D: 'Stochastic %D',
  ADX: 'ADX',
  ADX_PLUS_DI: 'ADX +DI',
  ADX_MINUS_DI: 'ADX -DI',
  CCI: 'CCI',
  WILLIAMS_R: 'Williams %R',
  DONCHIAN_UPPER: 'Donchian Atas',
  DONCHIAN_MIDDLE: 'Donchian Tengah',
  DONCHIAN_LOWER: 'Donchian Bawah',
  KELTNER_UPPER: 'Keltner Atas',
  KELTNER_MIDDLE: 'Keltner Tengah',
  KELTNER_LOWER: 'Keltner Bawah',
  PARABOLIC_SAR: 'Parabolic SAR',
};

const WA_INDICATOR_DEFAULT_PERIOD: Record<string, number> = {
  PRICE: 1, EMA: 21, SMA: 20, MACD_LINE: 12, MACD_SIGNAL: 9, RSI: 14,
  BB_UPPER: 20, BB_MIDDLE: 20, BB_LOWER: 20,
  ICHIMOKU_TENKAN: 9, ICHIMOKU_KIJUN: 26, ICHIMOKU_SENKOU_A: 26,
  ICHIMOKU_SENKOU_B: 52, ICHIMOKU_CHIKOU: 26,
  VWAP: 20, SUPERTREND: 10, ATR: 14, STOCH_K: 14, STOCH_D: 14,
  ADX: 14, ADX_PLUS_DI: 14, ADX_MINUS_DI: 14, CCI: 20, WILLIAMS_R: 14,
  DONCHIAN_UPPER: 20, DONCHIAN_MIDDLE: 20, DONCHIAN_LOWER: 20,
  KELTNER_UPPER: 20, KELTNER_MIDDLE: 20, KELTNER_LOWER: 20,
  PARABOLIC_SAR: 1,
};

function cleanWaBotText(raw: unknown, max = 80): string {
  return String(raw ?? '')
    .replace(/[\u0000-\u001f\u007f*`_~]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, max);
}

function waPeriod(raw: unknown, kind: string): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < 1) return WA_INDICATOR_DEFAULT_PERIOD[kind] || 14;
  return Math.min(500, n);
}

export function formatWaIndicatorLabel(kind: unknown, period?: unknown): string | null {
  const key = String(kind || '').toUpperCase();
  const label = WA_INDICATOR_LABELS[key];
  if (!label) return null;
  if (key === 'PRICE' || key === 'PARABOLIC_SAR') return label;
  if (key === 'MACD_LINE') return 'MACD(12,26)';
  if (key === 'MACD_SIGNAL') return 'Signal MACD(9)';
  return `${label}(${waPeriod(period, key)})`;
}

function formatWaConfirmation(raw: unknown): string | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const left = formatWaIndicatorLabel(c.indicator, c.period);
  if (!left) return null;
  const operator = c.operator === 'BELOW' ? '<' : '>';
  let right: string | null;
  if (c.compareKind === 'INDICATOR') {
    right = formatWaIndicatorLabel(c.compareIndicator, c.comparePeriod);
    if (!right) return null;
  } else {
    const value = Number(c.value);
    if (!Number.isFinite(value)) return null;
    right = String(Math.round(value * 100) / 100);
  }
  const applies = c.appliesTo === 'BUY' || c.appliesTo === 'SELL' ? ` untuk ${c.appliesTo}` : '';
  return `${left} ${operator} ${right}${applies}`;
}

function formatWaCustomIndicator(rawRule: unknown): string | null {
  if (!rawRule || typeof rawRule !== 'object') return null;
  const rule = rawRule as Record<string, unknown>;
  const fastKind = String(rule.fastIndicator || '').toUpperCase();
  const fast = formatWaIndicatorLabel(fastKind, rule.fastPeriod);
  if (!fast) return null;
  let base: string;
  if (fastKind === 'RSI') {
    const oversold = Number.isFinite(Number(rule.rsiOversold)) ? Number(rule.rsiOversold) : 30;
    const overbought = Number.isFinite(Number(rule.rsiOverbought)) ? Number(rule.rsiOverbought) : 70;
    base = `${fast} keluar oversold ${oversold} / overbought ${overbought}`;
  } else if (fastKind === 'MACD_LINE') {
    base = 'MACD(12,26) × Signal MACD(9)';
  } else {
    const slow = formatWaIndicatorLabel(rule.slowIndicator, rule.slowPeriod);
    if (!slow) return null;
    base = `${fast} × ${slow}`;
  }
  const confirmations = Array.isArray(rule.confirmations)
    ? rule.confirmations.slice(0, 4).map(formatWaConfirmation).filter(Boolean)
    : [];
  return confirmations.length > 0
    ? `${base}; konfirmasi ${confirmations.join('; ')}`
    : base;
}

function waGridNumber(raw: unknown, fallback: number, max: number): number {
  const n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.min(max, n);
}

/**
 * Baris konteks bot dari konfigurasi kejadian: nama bot, nama strategi
 * (preset/perpustakaan), lalu indikator pemicu CUSTOM atau parameter
 * ringkas GRID. Indikator yang tidak dikenal/tidak ada tidak dikarang —
 * cukup nama bot + strategi yang tampil.
 */
export function formatWaBotContextLines(raw: unknown): string[] {
  if (!raw || typeof raw !== 'object') return [];
  const cfg = raw as Record<string, unknown>;
  const lines: string[] = [];
  const botName = cleanWaBotText(cfg.botName || cfg.name);
  const serial = cleanWaBotText(cfg.serial, 16);
  const strategyName = cleanWaBotText(cfg.strategyName);
  if (botName) lines.push(`Bot: ${serial && !botName.includes(serial) ? `${serial} ` : ''}${botName}`);
  else if (serial) lines.push(`Bot: ${serial}`);
  if (strategyName && strategyName !== botName) lines.push(`Strategi: ${strategyName}`);

  const botType = String(cfg.botType || '').toUpperCase();
  if (botType === 'CUSTOM') {
    const indicator = formatWaCustomIndicator(cfg.customRule);
    if (indicator) lines.push(`Indikator: ${indicator}`);
  } else if (botType === 'SCALPING') {
    const indicator = cleanWaBotText(cfg.scalpingIndicatorLabel, 120);
    const strategy = cleanWaBotText(cfg.strategyName);
    if (indicator) lines.push(`Indikator: ${indicator}`);
    else if (strategy) lines.push(`Indikator: ${strategy}`);
  } else if (botType === 'GRID') {
    const direction =
      cfg.direction === 'TREND' ? 'Trend' : cfg.direction === 'NEUTRAL' ? 'Netral' : 'Reversal';
    const levels = Math.round(waGridNumber(cfg.gridLevels, 2, 10));
    const step = Math.round(waGridNumber(cfg.gridStepPoints, 250, 1_000_000));
    const lot = waGridNumber(cfg.orderPerLevelLot ?? cfg.baseVolumeLot, 0.01, 10);
    const dynamic = cfg.dynamicGridEnabled === false ? 'statis' : 'dinamis';
    lines.push(
      `Indikator: GRID ${direction}, ${levels} tingkat, langkah ${step} poin, lot/tingkat ${lot}, grid ${dynamic}`
    );
  }
  const symbol = cleanWaBotText(cfg.symbol, 20).toUpperCase();
  const timeframe = cleanWaBotText(cfg.timeframe, 8).toUpperCase();
  if (symbol || timeframe) {
    lines.push(`Pasar: ${[symbol, timeframe].filter(Boolean).join(' ')}`);
  }
  return lines;
}

/** Gabungkan baris kejadian dengan konteks botnya (bila diketahui). */
export function withWaBotContext(baseLine: string, rawContext: unknown): string {
  const context =
    typeof rawContext === 'string'
      ? rawContext.split('\n').map((l) => cleanWaBotText(l, 240)).filter(Boolean).slice(0, 4)
      : formatWaBotContextLines(rawContext);
  return context.length > 0 ? `${baseLine}\n${context.join('\n')}` : baseLine;
}

// --- Ringkasan harian WhatsApp ----------------------------------------------

/** Dikirim 05.30 WIB, sesudah sesi New York tutup (±05.00 WIB). */
export const DAILY_SUMMARY_HOUR_WIB = 5;
export const DAILY_SUMMARY_MINUTE_WIB = 30;
/** Jendela kirim 05.30–06.30 WIB (toleransi restart/redeploy). */
export const DAILY_SUMMARY_WINDOW_MS = 60 * 60_000;

export function jakartaDateKey(nowMs: number): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(nowMs));
}

export function dailySummaryDedupeKey(nowMs: number): string {
  return `daily-summary-${jakartaDateKey(nowMs)}`;
}

function jakartaMinutes(nowMs: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false,
  }).formatToParts(new Date(nowMs));
  const get = (t: string) => Number(parts.find((p) => p.type === t)?.value || 0);
  return (get('hour') % 24) * 60 + get('minute');
}

/**
 * Boleh kirim ringkasan harian sekarang? Syarat: master aktif, grup +
 * kredensial MiraHub pelanggan ada, preferensi ringkasan menyala,
 * jam 05.30–06.30 WIB, dan belum terkirim hari ini (idempotency per
 * pelanggan per hari, tahan restart/redeploy).
 */
export function shouldSendDailySummary(
  record: WaUserRecord | null,
  nowMs: number
): { allowed: boolean; reason: string } {
  if (!record || !record.enabled) return { allowed: false, reason: 'Notifikasi WhatsApp belum aktif.' };
  if (!isValidWaGroupId(record.groupId) || !record.mirahub?.credentialsEnc) {
    return { allowed: false, reason: 'Grup WhatsApp belum dipilih / MiraHub belum terhubung.' };
  }
  if (!sanitizeWaPrefs(record.prefs).daily_summary) {
    return { allowed: false, reason: 'Preferensi ringkasan harian mati.' };
  }
  const start = DAILY_SUMMARY_HOUR_WIB * 60 + DAILY_SUMMARY_MINUTE_WIB;
  const mins = jakartaMinutes(nowMs);
  if (mins < start || mins >= start + DAILY_SUMMARY_WINDOW_MS / 60_000) {
    return { allowed: false, reason: 'Di luar jendela kirim 05.30–06.30 WIB.' };
  }
  if (record.lastEventKeys?.[dailySummaryDedupeKey(nowMs)]) {
    return { allowed: false, reason: 'Ringkasan hari ini sudah terkirim/diantrekan.' };
  }
  if (waHourlyRemaining(record, nowMs) <= 0) {
    return { allowed: false, reason: 'Batas notifikasi WhatsApp per jam tercapai.' };
  }
  return { allowed: true, reason: 'Siap kirim ringkasan harian.' };
}

export interface DailySummaryInput {
  dateLabel: string;
  runningBots: string[];
  openedDemo: number;
  closedDemo: number;
  demoPnlUsd: number;
  openDemoPositions: number;
  scannerSignals: number;
  forwardBest: { name: string; orders: number; netPnl: number } | null;
  forwardWorst: { name: string; orders: number; netPnl: number } | null;
  forwardClosed: number;
  bestSnapshotLabel?: string;
}

/** Ada aktivitas pengguna yang layak diringkas? (anti pesan kosong) */
export function dailySummaryHasActivity(input: DailySummaryInput): boolean {
  return (
    input.openedDemo > 0 ||
    input.closedDemo > 0 ||
    input.scannerSignals > 0 ||
    input.openDemoPositions > 0
  );
}

function fmtUsd(v: number): string {
  return `${v < 0 ? '-' : '+'}$${Math.abs(v).toFixed(2)}`;
}

/**
 * Isi ringkasan harian: aktivitas demo pelanggan 24 jam terakhir
 * (mencakup sesi London + New York penuh) + EA forward test demo
 * sistem terbaik/terburuk hari itu. Tanpa nomor akun/saldo; hasil
 * Real tidak dicantumkan karena server tidak memegang jurnal Real
 * pelanggan — tidak dikarang.
 */
export function formatDailySummaryMessage(input: DailySummaryInput): string {
  const lines = [
    `*MiraTrade — Ringkasan Harian*`,
    `${input.dateLabel} · 24 jam terakhir s.d. 05.30 WIB (sesudah sesi New York)`,
    '',
    input.runningBots.length
      ? `Bot demo berjalan: ${input.runningBots.slice(0, 6).join(', ')}${input.runningBots.length > 6 ? ` (+${input.runningBots.length - 6} lain)` : ''}`
      : 'Bot demo berjalan: tidak ada',
    `Order demo dibuka: ${input.openedDemo} · tertutup: ${input.closedDemo} · masih terbuka: ${input.openDemoPositions}`,
    `Hasil demo terealisasi: ${fmtUsd(input.demoPnlUsd)} (riwayat demo, bukan janji profit)`,
  ];
  if (input.scannerSignals > 0) {
    lines.push(`Sinyal Mira AI Scanner Pro diperiksa: ${input.scannerSignals}`);
  }
  if (input.forwardClosed > 0 && input.forwardBest) {
    lines.push(
      '',
      `Forward test demo sistem (${input.forwardClosed} order tertutup):`,
      `Terbaik: ${input.forwardBest.name} ${fmtUsd(input.forwardBest.netPnl)} dari ${input.forwardBest.orders} order`,
    );
    if (input.forwardWorst) {
      lines.push(
        `Terburuk: ${input.forwardWorst.name} ${fmtUsd(input.forwardWorst.netPnl)} dari ${input.forwardWorst.orders} order`
      );
    }
    lines.push('Riwayat demo sistem dengan jumlah order, bukan janji profit.');
  }
  if (input.bestSnapshotLabel) {
    lines.push('', `Snapshot chart terbaik terlampir: ${input.bestSnapshotLabel}`);
  }
  lines.push('', 'Matikan ringkasan ini di Pengaturan bila tidak diperlukan. — MiraTrade');
  return lines.join('\n').slice(0, 4096);
}
