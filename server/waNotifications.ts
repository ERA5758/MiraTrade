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
