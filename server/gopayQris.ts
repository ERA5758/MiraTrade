/**
 * Pembayaran langganan MiraTrade via QRIS GoPay Merchant (jalur tidak resmi).
 *
 * GoPay Merchant tidak menyediakan API pembayaran publik. Cara kerja jalur
 * ini, sama seperti proyek-proyek gateway mandiri di GitHub:
 * 1. QRIS dinamis dibuat lokal dari QRIS statis merchant (payload EMVCo:
 *    tag 01 diubah statis->dinamis, tag 54 nominal disuntikkan, CRC16
 *    dihitung ulang).
 * 2. Setiap invoice memakai nominal unik (harga paket + kode 1-999) supaya
 *    pembayaran bisa dicocokkan tanpa ambigu.
 * 3. Pembayaran dideteksi dengan polling mutasi GoPay Merchant (merchant-analytics)
 *    memakai sesi login merchant milik admin sendiri. Status lunas HANYA
 *    dari mutasi yang nominal + waktunya cocok, atau tanda manual admin
 *    dengan catatan. Klaim dari pengguna tidak pernah melunaskan invoice.
 *
 * Kredensial hanya dari env Railway / file sesi di volume server:
 * - GOPAY_QRIS_STATIC   payload QRIS statis merchant (string EMVCo)
 * - GOPAY_MERCHANT_ID   ID merchant GoPay Merchant (format G...)
 * - GOPAY_ACCESS_TOKEN / GOPAY_REFRESH_TOKEN  sesi GoPay Merchant awal (opsional;
 *   bisa juga login OTP dari halaman admin, sesi disimpan di volume)
 * Nilai-nilai itu tidak pernah dikirim ke client atau ditulis ke log.
 */

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';

export type QrisPlanId = 'BASIC' | 'ADVANCED' | 'PRO';
export type QrisBillingCycle = '1M' | '12M';
export type QrisInvoiceStatus = 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED';

export interface QrisInvoiceRecord {
  transactionId: string;
  externalId: string;
  uid: string;
  uidTag: string;
  userEmail: string;
  planId: QrisPlanId;
  billingCycle: QrisBillingCycle;
  /** Harga paket sebelum kode unik. */
  baseAmountIdr: number;
  uniqueCode: number;
  /** Nominal persis yang harus dibayar (base + kode unik). */
  amountIdr: number;
  status: QrisInvoiceStatus;
  /** Payload QRIS dinamis untuk invoice ini. */
  qrisPayload: string;
  createdAtMs: number;
  expiresAtMs: number;
  paidAtMs?: number;
  activeUntilMs?: number;
  /** Invoice Basic 1M memakai promo pengguna baru Rp49.000. */
  promoApplied?: boolean;
  /** Invoice Advanced 1M memakai diskon 80% Mira Challenge (Rp118.000). */
  challengeDiscountApplied?: boolean;
  /** Jenis invoice: langganan (default lama) atau Top Up Autopilot. */
  kind?: 'subscription' | 'autopilot_topup';
  /** Keputusan Astra yang dikreditkan sesudah lunas (top-up saja). */
  topupDecisions?: number;
  /** ID mutasi GoPay Merchant yang melunaskan invoice (anti klaim dobel). */
  mutationId?: string;
  paidVia?: 'GOPAY_MERCHANT_MUTATION' | 'GOBIZ_MUTATION' | 'ADMIN_MANUAL' | 'MIRAPAY_HUB';
  /** ID invoice payment hub MiraPay bila checkout lewat hub. */
  hubInvoiceId?: string;
  adminNote?: string;
  reviewedByEmail?: string;
}

/** Invoice kedaluwarsa 30 menit setelah dibuat. */
export const QRIS_INVOICE_TTL_MS = 30 * 60_000;
/** Mutasi yang terjadi sesaat sebelum invoice dibuat tetap diterima. */
export const QRIS_MATCH_EARLY_MS = 2 * 60_000;
/** Pembayaran tepat sebelum kedaluwarsa boleh terdeteksi sesudahnya. */
export const QRIS_MATCH_LATE_MS = 10 * 60_000;

// ---------------------------------------------------------------------------
// EMVCo / QRIS dinamis
// ---------------------------------------------------------------------------

export interface EmvField {
  tag: string;
  value: string;
}

export function parseEmvPayload(payload: string): EmvField[] | null {
  const text = String(payload || '').trim();
  if (text.length < 20) return null;
  const fields: EmvField[] = [];
  let i = 0;
  while (i < text.length) {
    if (i + 4 > text.length) return null;
    const tag = text.slice(i, i + 2);
    const lenText = text.slice(i + 2, i + 4);
    if (!/^\d{2}$/.test(tag) || !/^\d{2}$/.test(lenText)) return null;
    const len = Number(lenText);
    const value = text.slice(i + 4, i + 4 + len);
    if (value.length !== len) return null;
    fields.push({ tag, value });
    i += 4 + len;
  }
  return fields.length > 0 ? fields : null;
}

export function crc16Ccitt(input: string): string {
  let crc = 0xffff;
  for (let i = 0; i < input.length; i += 1) {
    crc ^= input.charCodeAt(i) << 8;
    for (let bit = 0; bit < 8; bit += 1) {
      crc = crc & 0x8000 ? ((crc << 1) ^ 0x1021) & 0xffff : (crc << 1) & 0xffff;
    }
  }
  return crc.toString(16).toUpperCase().padStart(4, '0');
}

export function isValidQrisStatic(payload: string): boolean {
  const fields = parseEmvPayload(payload);
  if (!fields) return false;
  const byTag = new Map(fields.map((f) => [f.tag, f.value]));
  if (byTag.get('00') !== '01') return false;
  // Tag 26-51: merchant account information; QRIS Indonesia memuat
  // COM.GO-JEK.WWW / ID.CO.QRIS.WWW dan sejenisnya di salah satunya.
  const hasMerchantAccount = fields.some(
    (f) => Number(f.tag) >= 26 && Number(f.tag) <= 51 && f.value.length >= 10
  );
  if (!hasMerchantAccount) return false;
  const crcField = fields[fields.length - 1];
  if (crcField.tag !== '63' || crcField.value.length !== 4) return false;
  const body = String(payload).trim().slice(0, -4);
  return crc16Ccitt(body) === crcField.value.toUpperCase();
}

/**
 * Buat QRIS dinamis dari QRIS statis: tag 01 "11" (statis) -> "12"
 * (dinamis), tag 54 nominal disisipkan sebelum tag 58/59/60/61/62/63,
 * CRC16 dihitung ulang. Mengembalikan null bila payload tidak valid.
 */
export function buildDynamicQris(staticPayload: string, amountIdr: number): string | null {
  const amount = Math.round(Number(amountIdr));
  if (!Number.isFinite(amount) || amount <= 0) return null;
  if (!isValidQrisStatic(staticPayload)) return null;
  const fields = parseEmvPayload(staticPayload);
  if (!fields) return null;

  const amountText = String(amount);
  const out: EmvField[] = [];
  let amountInserted = false;
  for (const field of fields) {
    if (field.tag === '63') continue; // CRC lama dibuang
    if (field.tag === '54') continue; // nominal lama diganti
    if (!amountInserted && Number(field.tag) > 54) {
      out.push({ tag: '54', value: amountText });
      amountInserted = true;
    }
    if (field.tag === '01') {
      out.push({ tag: '01', value: '12' });
    } else {
      out.push(field);
    }
  }
  if (!amountInserted) out.push({ tag: '54', value: amountText });

  const body =
    out
      .map((f) => `${f.tag}${String(f.value.length).padStart(2, '0')}${f.value}`)
      .join('') + '6304';
  return body + crc16Ccitt(body);
}

/** Nominal unik: harga + kode 1..999 yang belum dipakai invoice aktif. */
export function pickUniqueAmount(
  baseAmountIdr: number,
  usedAmounts: ReadonlySet<number>,
  random: () => number = Math.random
): { amountIdr: number; uniqueCode: number } | null {
  const base = Math.round(Number(baseAmountIdr));
  if (!Number.isFinite(base) || base <= 0) return null;
  const start = 1 + Math.floor(random() * 999);
  for (let step = 0; step < 999; step += 1) {
    const code = ((start - 1 + step) % 999) + 1;
    if (!usedAmounts.has(base + code)) {
      return { amountIdr: base + code, uniqueCode: code };
    }
  }
  return null;
}

// ---------------------------------------------------------------------------
// Mutasi GoPay Merchant
// ---------------------------------------------------------------------------

export interface GopayMerchantMutation {
  id: string;
  amountIdr: number;
  timeMs: number;
  status: string;
  paymentType: string;
}

/**
 * Normalisasi satu baris merchant-analytics GoPay Merchant. gross_amount dalam
 * satuan minor (sen): 59012300 = Rp590.123. Hanya status settlement /
 * capture yang dianggap uang masuk.
 */
export function normalizeGopayMerchantMutation(raw: unknown): GopayMerchantMutation | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const status = String(r.transaction_status || r.status || '').trim().toUpperCase();
  if (status !== 'SETTLEMENT' && status !== 'CAPTURE') return null;
  // gross_amount selalu satuan minor (sen), termasuk nominal kecil promo
  // Basic Rp1.000+kode unik (mis. 100100 = Rp1.001). Field amount
  // cadangan sudah dalam rupiah.
  const hasGross = r.gross_amount !== undefined && r.gross_amount !== null;
  const gross = Number(hasGross ? r.gross_amount : (r.amount ?? NaN));
  if (!Number.isFinite(gross) || gross <= 0) return null;
  const amountIdr = hasGross ? Math.round(gross / 100) : Math.round(gross);
  const timeRaw = String(r.transaction_time || r.settlement_time || r.time || '');
  const timeMs = Date.parse(timeRaw);
  if (!Number.isFinite(timeMs)) return null;
  const id = String(r.id || r.order_id || r.wallstreet_transaction_id || '').trim();
  if (!id) return null;
  return {
    id,
    amountIdr,
    timeMs,
    status,
    paymentType: String(r.payment_type || '').trim().toUpperCase(),
  };
}

export function mutationMatchesInvoice(
  mutation: GopayMerchantMutation,
  invoice: Pick<QrisInvoiceRecord, 'amountIdr' | 'createdAtMs' | 'expiresAtMs'>
): boolean {
  if (mutation.amountIdr !== invoice.amountIdr) return false;
  if (mutation.timeMs < invoice.createdAtMs - QRIS_MATCH_EARLY_MS) return false;
  if (mutation.timeMs > invoice.expiresAtMs + QRIS_MATCH_LATE_MS) return false;
  return true;
}

// ---------------------------------------------------------------------------
// Penyimpanan invoice persisten (volume Railway, mode 600)
// ---------------------------------------------------------------------------

interface QrisStoreFile {
  schema: 1;
  invoices: QrisInvoiceRecord[];
  claimedMutationIds: string[];
}

export class QrisInvoiceStore {
  private invoices = new Map<string, QrisInvoiceRecord>();
  private claimedMutationIds = new Set<string>();
  private readonly filePath: string;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'gopay-qris-invoices.json');
    this.load();
  }

  private load(): void {
    try {
      if (!fs.existsSync(this.filePath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as QrisStoreFile;
      for (const inv of parsed.invoices || []) {
        if (inv && inv.transactionId) this.invoices.set(inv.transactionId, inv);
      }
      for (const id of parsed.claimedMutationIds || []) this.claimedMutationIds.add(String(id));
    } catch {
      // File rusak tidak boleh menjatuhkan server; invoice lama hilang
      // dinyatakan apa adanya lewat daftar admin yang kosong.
    }
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp-${process.pid}`;
      const data: QrisStoreFile = {
        schema: 1,
        invoices: [...this.invoices.values()].slice(-500),
        claimedMutationIds: [...this.claimedMutationIds].slice(-2000),
      };
      fs.writeFileSync(tmp, JSON.stringify(data), { mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
    } catch {
      // Kegagalan simpan tidak membatalkan pembayaran yang sudah cocok;
      // keadaan di memori tetap berlaku selama proses hidup.
    }
  }

  create(invoice: QrisInvoiceRecord): QrisInvoiceRecord {
    this.invoices.set(invoice.transactionId, invoice);
    this.persist();
    return invoice;
  }

  get(transactionId: string): QrisInvoiceRecord | null {
    return this.invoices.get(transactionId) || null;
  }

  list(limit = 100): QrisInvoiceRecord[] {
    return [...this.invoices.values()]
      .sort((a, b) => b.createdAtMs - a.createdAtMs)
      .slice(0, limit);
  }

  /** Nominal invoice PENDING yang belum kedaluwarsa (untuk kode unik). */
  activeAmounts(nowMs = Date.now()): Set<number> {
    const used = new Set<number>();
    for (const inv of this.invoices.values()) {
      if (inv.status === 'PENDING' && inv.expiresAtMs + QRIS_MATCH_LATE_MS > nowMs) {
        used.add(inv.amountIdr);
      }
    }
    return used;
  }

  /** Pengguna sudah pernah melunasi invoice Basic (promo tidak berlaku lagi). */
  hasPaidBasicInvoice(uid: string): boolean {
    return [...this.invoices.values()].some(
      (inv) => inv.uid === uid && inv.planId === 'BASIC' && inv.status === 'PAID' && inv.kind !== 'autopilot_topup'
    );
  }

  pendingInvoices(nowMs = Date.now()): QrisInvoiceRecord[] {
    return [...this.invoices.values()].filter(
      (inv) => inv.status === 'PENDING' && inv.expiresAtMs + QRIS_MATCH_LATE_MS > nowMs
    );
  }

  /** Tandai invoice PENDING yang lewat masa berlaku + tenggang deteksi. */
  expireStale(nowMs = Date.now()): number {
    let changed = 0;
    for (const inv of this.invoices.values()) {
      if (inv.status === 'PENDING' && inv.expiresAtMs + QRIS_MATCH_LATE_MS <= nowMs) {
        inv.status = 'EXPIRED';
        changed += 1;
      }
    }
    if (changed > 0) this.persist();
    return changed;
  }

  /**
   * Lunaskan invoice dari mutasi GoPay Merchant. Sekali saja: invoice yang sudah
   * PAID dan mutasi yang sudah diklaim invoice lain ditolak.
   */
  markPaidByMutation(
    transactionId: string,
    mutation: GopayMerchantMutation,
    activeUntilMs: number | null
  ): QrisInvoiceRecord | null {
    const inv = this.invoices.get(transactionId);
    if (!inv || inv.status === 'PAID') return null;
    if (this.claimedMutationIds.has(mutation.id)) return null;
    if (!mutationMatchesInvoice(mutation, inv)) return null;
    inv.status = 'PAID';
    inv.paidAtMs = mutation.timeMs;
    inv.mutationId = mutation.id;
    inv.paidVia = 'GOPAY_MERCHANT_MUTATION';
    if (activeUntilMs) inv.activeUntilMs = activeUntilMs;
    this.claimedMutationIds.add(mutation.id);
    this.persist();
    return inv;
  }

  /** Lunaskan dari webhook/polling payment hub MiraPay (klaim anti dobel). */
  markPaidByHub(
    transactionId: string,
    hubInvoiceId: string,
    paidAtMs: number,
    activeUntilMs: number | null
  ): QrisInvoiceRecord | null {
    const inv = this.invoices.get(transactionId);
    if (!inv || inv.status === 'PAID') return null;
    const claimId = `hub:${hubInvoiceId}`;
    if (this.claimedMutationIds.has(claimId)) return null;
    inv.status = 'PAID';
    inv.paidAtMs = paidAtMs;
    inv.mutationId = claimId;
    inv.paidVia = 'MIRAPAY_HUB';
    if (activeUntilMs) inv.activeUntilMs = activeUntilMs;
    this.claimedMutationIds.add(claimId);
    this.persist();
    return inv;
  }

  /** Lunaskan manual oleh admin dengan catatan (polling gagal dll). */
  markPaidByAdmin(
    transactionId: string,
    adminEmail: string,
    note: string,
    activeUntilMs: number | null,
    nowMs = Date.now()
  ): QrisInvoiceRecord | null {
    const inv = this.invoices.get(transactionId);
    if (!inv || inv.status === 'PAID') return null;
    inv.status = 'PAID';
    inv.paidAtMs = nowMs;
    inv.paidVia = 'ADMIN_MANUAL';
    inv.adminNote = String(note || '').slice(0, 300);
    inv.reviewedByEmail = adminEmail;
    if (activeUntilMs) inv.activeUntilMs = activeUntilMs;
    this.persist();
    return inv;
  }

  markFailed(transactionId: string): QrisInvoiceRecord | null {
    const inv = this.invoices.get(transactionId);
    if (!inv || inv.status !== 'PENDING') return null;
    inv.status = 'FAILED';
    this.persist();
    return inv;
  }
}

export function newQrisTransactionId(): string {
  return `qris-${randomUUID()}`;
}

// ---------------------------------------------------------------------------
// Klien GoPay Merchant (sesi merchant admin, polling mutasi sopan)
// ---------------------------------------------------------------------------

// Bukti live 21 Des 2026: POST /goid/login/request ke host portal
// ditolak HTTP 404 (endpoint tidak ada di sana), sedangkan ke
// api.gobiz.co.id ditolak HTTP 401 (endpoint ada, permintaan ditolak).
// Katalog API proyek gopay-merchant-qris-gateway juga menunjuk
// api.gobiz.co.id untuk GoID auth. Jadi auth base = api.gobiz.co.id;
// Origin/Referer tetap portal. Penolakan 401 sebelumnya diduga karena
// header Authorization: Bearer kosong ikut terkirim pada panggilan auth
// dan login_type otp_whatsapp yang tidak dikenal portal.
const GOPAY_MERCHANT_AUTH_BASE = 'https://api.gobiz.co.id';
const GOPAY_MERCHANT_PORTAL_ORIGIN = 'https://portal.gofoodmerchant.co.id';
const GOPAY_MERCHANT_ANALYTICS_BASE = 'https://api.gojekapi.com';
const GOPAY_MERCHANT_CLIENT_ID = 'go-biz-web-new';
const GOPAY_MERCHANT_APP_VERSION_FALLBACK = 'platform-v3.133.0-d6701fe1';

export interface GopayQrisConfig {
  qrisStatic: string;
  merchantId: string;
  /** Nama env yang belum terpasang (untuk pesan jujur, tanpa nilai). */
  missing: string[];
  configured: boolean;
}

export function readGopayQrisConfig(env: NodeJS.ProcessEnv = process.env): GopayQrisConfig {
  const qrisStatic = String(env.GOPAY_QRIS_STATIC || '').trim();
  const merchantId = String(env.GOPAY_MERCHANT_ID || '').trim();
  const missing: string[] = [];
  if (!qrisStatic || !isValidQrisStatic(qrisStatic)) missing.push('GOPAY_QRIS_STATIC');
  if (!merchantId) missing.push('GOPAY_MERCHANT_ID');
  return { qrisStatic, merchantId, missing, configured: missing.length === 0 };
}

interface GopayMerchantSession {
  accessToken: string;
  refreshToken: string;
  updatedAtMs: number;
}

export class GopayMerchantClient {
  private session: GopayMerchantSession | null = null;
  private readonly sessionPath: string;
  private pendingOtpToken = '';
  private deviceId = randomUUID();
  private appVersion = GOPAY_MERCHANT_APP_VERSION_FALLBACK;
  private appVersionFetchedAtMs = 0;
  lastPollAtMs = 0;
  lastPollError = '';
  lastMutationCount = 0;

  constructor(dataDir: string, env: NodeJS.ProcessEnv = process.env) {
    const v = String(env.GOPAY_APP_VERSION || '').trim();
    if (v) { this.appVersion = v; this.appVersionFetchedAtMs = Date.now(); }
    this.sessionPath = path.join(dataDir, 'gopay-gobiz-session.json');
    this.loadSession();
    if (!this.session) {
      const accessToken = String(env.GOPAY_ACCESS_TOKEN || '').trim();
      const refreshToken = String(env.GOPAY_REFRESH_TOKEN || '').trim();
      if (accessToken) {
        this.session = { accessToken, refreshToken, updatedAtMs: Date.now() };
        this.persistSession();
      }
    }
  }

  hasSession(): boolean {
    return Boolean(this.session?.accessToken);
  }

  /**
   * Jalur alternatif jujur bila login OTP dari server ditolak: admin
   * login sendiri di portal resmi lewat browser, lalu menempel access
   * token (+ refresh token bila ada) di panel admin. Token tidak pernah
   * lewat chat, tersimpan mode 600, dan polling mutasi memakainya.
   */
  savePastedSession(accessToken: string, refreshToken: string): { ok: boolean; message: string } {
    const access = String(accessToken || '').trim();
    const refresh = String(refreshToken || '').trim();
    if (access.length < 20 || /\s/.test(access)) {
      return { ok: false, message: 'Access token tidak valid. Salin access_token utuh dari sesi portal resmi.' };
    }
    if (refresh && /\s/.test(refresh)) {
      return { ok: false, message: 'Refresh token tidak valid (mengandung spasi).' };
    }
    this.session = { accessToken: access, refreshToken: refresh, updatedAtMs: Date.now() };
    this.persistSession();
    return {
      ok: true,
      message: refresh
        ? 'Token sesi tersimpan di server. Polling mutasi memakai token ini dan refresh otomatis.'
        : 'Access token tersimpan di server. Tanpa refresh token, sesi berhenti saat token kedaluwarsa dan perlu ditempel ulang.',
    };
  }

  private loadSession(): void {
    try {
      if (!fs.existsSync(this.sessionPath)) return;
      const parsed = JSON.parse(fs.readFileSync(this.sessionPath, 'utf8')) as GopayMerchantSession;
      if (parsed?.accessToken) this.session = parsed;
    } catch {
      this.session = null;
    }
  }

  private persistSession(): void {
    if (!this.session) return;
    try {
      fs.mkdirSync(path.dirname(this.sessionPath), { recursive: true });
      const tmp = `${this.sessionPath}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(this.session), { mode: 0o600 });
      fs.renameSync(tmp, this.sessionPath);
    } catch {
      // Sesi tetap di memori; restart berikutnya perlu login OTP lagi.
    }
  }

  private headers(authCall: boolean): Record<string, string> {
    const base: Record<string, string> = {
      Accept: 'application/json, text/plain, */*',
      'Accept-Language': 'en-US,en;q=0.9',
      'Authentication-Type': 'go-id',
      'Content-Type': 'application/json',
      Origin: GOPAY_MERCHANT_PORTAL_ORIGIN,
      Referer: `${GOPAY_MERCHANT_PORTAL_ORIGIN}/`,
      'User-Agent':
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/148.0.0.0 Safari/537.36',
    };
    if (!authCall && this.session?.accessToken) {
      base.Authorization = `Bearer ${this.session.accessToken}`;
    }
    if (authCall) {
      Object.assign(base, {
        'Accept-Language': 'id',
        'Gojek-Country-Code': 'ID',
        'Gojek-Timezone': 'Asia/Jakarta',
        'X-AppVersion': this.appVersion,
        'X-PhoneMake': 'Windows 10 64-bit',
        'X-PhoneModel': 'Chrome 148.0.0.0 on Windows 10 64-bit',
        'X-Platform': 'Web',
        'X-User-Locale': 'en-GB',
        'X-User-Type': 'merchant',
        'x-DeviceOS': 'Web',
        'x-appId': 'go-biz-web-dashboard',
        'x-uniqueid': this.deviceId,
      });
    }
    return base;
  }

  private async requestJson(
    url: string,
    init: { method?: string; body?: unknown; authCall?: boolean },
    timeoutMs = 12000
  ): Promise<{ ok: boolean; status: number; data: Record<string, unknown> | null }> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetch(url, {
        method: init.method || 'GET',
        signal: controller.signal,
        headers: this.headers(Boolean(init.authCall)),
        ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
      });
      clearTimeout(timer);
      const data = (await res.json().catch(() => null)) as Record<string, unknown> | null;
      return { ok: res.ok, status: res.status, data };
    } catch {
      clearTimeout(timer);
      return { ok: false, status: 0, data: null };
    }
  }

  /** Ambil versi build portal terbaru (header X-AppVersion); gagal = fallback. */
  private async refreshAppVersion(): Promise<void> {
    if (Date.now() - this.appVersionFetchedAtMs < 6 * 60 * 60 * 1000) return;
    this.appVersionFetchedAtMs = Date.now();
    try {
      const res = await fetch(`${GOPAY_MERCHANT_PORTAL_ORIGIN}/`, { signal: AbortSignal.timeout(8000) });
      const html = await res.text();
      const m = html.match(/platform-v[0-9.]+-[a-z0-9]+/);
      if (m) this.appVersion = m[0];
    } catch { /* fallback tetap dipakai */ }
  }

  private otpErrorMessage(
    status: number,
    data: Record<string, unknown> | null,
    action: string,
    channel: 'whatsapp' | 'sms' = 'whatsapp'
  ): string {
    const raw = JSON.stringify(data || {}).toLowerCase();
    // Kode error hulu (tanpa nilai sensitif) membantu membedakan sebab penolakan.
    const upstream = String(
      (data as any)?.error_code || (data as any)?.code || (data as any)?.error || ''
    ).slice(0, 60);
    const suffix = upstream ? ` Kode hulu: ${upstream}.` : '';
    if (status === 404) return `Endpoint login GoPay Merchant berubah (HTTP 404) saat ${action}. Perlu pembaruan MiraTrade, bukan salah nomor.${suffix}`;
    if (status === 429) return `Terlalu banyak permintaan OTP (HTTP 429). Tunggu beberapa menit lalu coba lagi.${suffix}`;
    if (/not (found|registered)|tidak terdaftar|unregistered|no account|user_not_found/.test(raw)) return 'Nomor HP ini tidak terdaftar sebagai GoPay Merchant. Pakai nomor yang terdaftar di aplikasi GoPay Merchant.';
    if (/invalid_client|client.*(invalid|unauthorized|not found)|unauthorized_client/.test(raw)) {
      return `Kredensial aplikasi portal GoPay Merchant ditolak (HTTP ${status}) saat ${action}. Perlu pembaruan MiraTrade, bukan salah nomor.${suffix}`;
    }
    if (channel === 'whatsapp' && (status === 400 || status === 401 || status === 403 || /whatsapp|wa_|channel|login_type/.test(raw))) {
      return `GoPay Merchant menolak OTP via WhatsApp (HTTP ${status}). Kanal WhatsApp tampaknya tidak didukung API login portal ini (portal resmi tidak mengirim login_type; OTP bawaannya SMS). MiraTrade tidak beralih ke SMS diam-diam — pakai tombol "Kirim OTP via SMS" hanya bila kamu setuju.${suffix}`;
    }
    if (status === 401 || status === 403) return `GoPay Merchant menolak ${action} (HTTP ${status}): kredensial aplikasi/sesi tidak diterima. Perlu pembaruan MiraTrade, bukan salah nomor.${suffix}`;
    if (status === 0) return 'Server tidak bisa menghubungi GoPay Merchant. Coba lagi sebentar.';
    return `GoPay Merchant menolak ${action} (HTTP ${status}).${suffix}`;
  }

  /**
   * Minta OTP ke nomor HP GoPay Merchant admin.
   * Kanal WhatsApp dicoba eksplisit dengan login_type otp_whatsapp; portal
   * resmi sendiri tidak mengirim login_type dan OTP bawaannya SMS, jadi
   * penolakan WhatsApp dilaporkan apa adanya. SMS hanya bila admin memilih
   * kanal sms secara eksplisit — tidak pernah fallback diam-diam.
   */
  async requestOtp(
    phoneNumber: string,
    channel: 'whatsapp' | 'sms' = 'whatsapp'
  ): Promise<{ ok: boolean; message: string; channel: 'whatsapp' | 'sms' }> {
    let phone = String(phoneNumber || '').replace(/[\s.\-()]/g, '').replace(/^\+/, '');
    if (phone.startsWith('62') && phone.length > 11) phone = phone.slice(2);
    phone = phone.replace(/^0/, '');
    if (!/^\d{7,15}$/.test(phone)) {
      return { ok: false, channel, message: 'Nomor HP GoPay Merchant tidak valid.' };
    }
    await this.refreshAppVersion();
    this.deviceId = randomUUID();
    const body: Record<string, unknown> = {
      client_id: GOPAY_MERCHANT_CLIENT_ID,
      phone_number: phone,
      country_code: '62',
    };
    if (channel === 'whatsapp') body.login_type = 'otp_whatsapp';
    const res = await this.requestJson(`${GOPAY_MERCHANT_AUTH_BASE}/goid/login/request`, {
      method: 'POST',
      authCall: true,
      body,
    });
    const data = (res.data?.data || {}) as Record<string, unknown>;
    const otpToken = String(data.otp_token || '');
    if (!res.ok || !otpToken) {
      return {
        ok: false,
        channel,
        message: this.otpErrorMessage(res.status, res.data, `permintaan OTP via ${channel === 'whatsapp' ? 'WhatsApp' : 'SMS'}`, channel),
      };
    }
    this.pendingOtpToken = otpToken;
    return {
      ok: true,
      channel,
      message: channel === 'whatsapp'
        ? 'OTP dikirim via WhatsApp ke nomor HP GoPay Merchant. Masukkan kodenya di halaman admin.'
        : 'OTP dikirim via SMS ke nomor HP GoPay Merchant. Masukkan kodenya di halaman admin.',
    };
  }

  async verifyOtp(otp: string): Promise<{ ok: boolean; message: string }> {
    const code = String(otp || '').trim();
    if (!/^\d{4,6}$/.test(code) || !this.pendingOtpToken) {
      return { ok: false, message: 'Minta OTP dulu, lalu masukkan kodenya.' };
    }
    const res = await this.requestJson(`${GOPAY_MERCHANT_AUTH_BASE}/goid/token`, {
      method: 'POST',
      authCall: true,
      body: {
        client_id: GOPAY_MERCHANT_CLIENT_ID,
        grant_type: 'otp',
        data: { otp: code, otp_token: this.pendingOtpToken },
      },
    });
    const tokenData = (res.data?.data || res.data || {}) as Record<string, unknown>;
    const accessToken = String(tokenData.access_token || '');
    if (!res.ok || !accessToken) {
      return { ok: false, message: this.otpErrorMessage(res.status, res.data, 'verifikasi OTP') };
    }
    this.session = {
      accessToken,
      refreshToken: String(tokenData.refresh_token || ''),
      updatedAtMs: Date.now(),
    };
    this.pendingOtpToken = '';
    this.persistSession();
    return { ok: true, message: 'Sesi GoPay Merchant tersimpan di server. Polling mutasi aktif.' };
  }

  private async refreshSession(): Promise<boolean> {
    if (!this.session?.refreshToken) return false;
    const res = await this.requestJson(`${GOPAY_MERCHANT_AUTH_BASE}/goid/token`, {
      method: 'POST',
      authCall: true,
      body: {
        client_id: GOPAY_MERCHANT_CLIENT_ID,
        grant_type: 'refresh_token',
        data: { refresh_token: this.session.refreshToken },
      },
    });
    const tokenData = (res.data?.data || res.data || {}) as Record<string, unknown>;
    const accessToken = String(tokenData.access_token || '');
    if (!res.ok || !accessToken) return false;
    this.session = {
      accessToken,
      refreshToken: String(tokenData.refresh_token || this.session.refreshToken),
      updatedAtMs: Date.now(),
    };
    this.persistSession();
    return true;
  }

  /**
   * Ambil mutasi merchant-analytics sejak `sinceMs`. Token kedaluwarsa
   * di-refresh sekali. Kegagalan dicatat jujur di lastPollError tanpa
   * membocorkan token.
   */
  async fetchMutations(merchantId: string, sinceMs: number): Promise<GopayMerchantMutation[]> {
    this.lastPollAtMs = Date.now();
    if (!this.hasSession()) {
      this.lastPollError = 'Sesi GoPay Merchant belum login (OTP admin atau env token).';
      return [];
    }
    const params = new URLSearchParams({
      from: '0',
      size: '50',
      statuses: 'SETTLEMENT,CAPTURE',
      payment_types: 'QRIS,GOPAY',
      start_time: new Date(sinceMs).toISOString().replace(/\.\d{3}Z$/, '.000Z'),
      end_time: new Date(Date.now() + 60_000).toISOString().replace(/\.\d{3}Z$/, '.000Z'),
      merchant_ids: merchantId,
    });
    const url = `${GOPAY_MERCHANT_ANALYTICS_BASE}/merchant-analytics/v2/merchants/transactions?${params}`;
    let res = await this.requestJson(url, { method: 'GET' });
    if ((res.status === 401 || res.status === 403) && (await this.refreshSession())) {
      res = await this.requestJson(url, { method: 'GET' });
    }
    if (!res.ok || !res.data) {
      this.lastPollError = `Mutasi GoPay Merchant tidak terbaca (HTTP ${res.status}). Sesi mungkin kedaluwarsa; login OTP lagi dari halaman admin.`;
      return [];
    }
    const rows = Array.isArray(res.data.transactions) ? res.data.transactions : [];
    const mutations = rows
      .map((row) => normalizeGopayMerchantMutation(row))
      .filter((m): m is GopayMerchantMutation => Boolean(m));
    this.lastPollError = '';
    this.lastMutationCount = mutations.length;
    return mutations;
  }
}
