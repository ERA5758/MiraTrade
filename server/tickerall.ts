/**
 * Adapter TickerAll (https://tickerall.com/docs) — jalur koneksi broker
 * MT5 MiraTrade menggantikan MetaApi (keputusan 21 Des 2026: biaya
 * pendaftaran akun baru MetaApi terlalu mahal; TickerAll demo gratis,
 * live per akun tetap).
 *
 * API key hanya dibaca dari env TICKERALL_API_KEY di server dan tidak
 * pernah dikirim ke client/log. Semua bentuk data dinormalkan ke bentuk
 * internal aplikasi yang sudah teruji (posisi/pending/deal), supaya
 * aturan batas order per bot, atribusi seri, anchor terkunci, dan lease
 * eksekutor tidak berubah.
 */
import { randomUUID } from 'node:crypto';

export const TICKERALL_BASE = (
  process.env.TICKERALL_BASE_URL || 'https://api.tickerall.com'
).replace(/\/$/, '');

export function getTickerAllApiKey(): string {
  const key = (process.env.TICKERALL_API_KEY || '').trim();
  if (!key || key === 'MY_TICKERALL_API_KEY') return '';
  return key;
}

export class TickerAllNetworkError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = 'TickerAllNetworkError';
    this.code = code;
  }
}

export interface TickerAllFetchResult {
  ok: boolean;
  status: number;
  text: string;
  data: Record<string, unknown> | Array<Record<string, unknown>> | null;
  code: string;
  message: string;
}

function errorFields(data: unknown): { code: string; message: string } {
  const obj = (data || {}) as Record<string, unknown>;
  const err = (obj.error || {}) as Record<string, unknown>;
  return {
    code: String(obj.code || err.code || '').trim().toUpperCase(),
    message: String(obj.message || err.message || '').trim(),
  };
}

export async function tickerAllFetchJson(
  pathAndQuery: string,
  apiKey: string,
  options: RequestInit = {},
  timeoutMs = 15000
): Promise<TickerAllFetchResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const method = String(options.method || 'GET').toUpperCase();
  try {
    const res = await fetch(`${TICKERALL_BASE}${pathAndQuery}`, {
      ...options,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        // Tulis (order/tutup/modifikasi/batal) wajib Idempotency-Key:
        // pengiriman ulang kunci yang sama tidak menggandakan order.
        ...(method !== 'GET' && method !== 'HEAD'
          ? { 'Idempotency-Key': `miratrade-${randomUUID()}` }
          : {}),
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    const text = await res.text().catch(() => '');
    let data: TickerAllFetchResult['data'] = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    const { code, message } = errorFields(data);
    return { ok: res.ok, status: res.status, text, data, code, message };
  } catch (err) {
    const cause = (err as { cause?: { code?: string } })?.cause;
    const code = String(cause?.code || (err as Error)?.name || 'NETWORK');
    if ((err as Error)?.name === 'AbortError' || code === 'ABORT_ERR') {
      throw new TickerAllNetworkError(
        `TickerAll tidak merespons dalam ${Math.round(timeoutMs / 1000)} detik. Coba lagi sebentar lagi.`,
        'TIMEOUT'
      );
    }
    throw new TickerAllNetworkError(
      `Tidak dapat menjangkau server TickerAll (${code}). Ini gangguan jaringan, bukan password Anda. Coba lagi sebentar lagi.`,
      code
    );
  } finally {
    clearTimeout(timer);
  }
}

/** Baca aman diulang: retry jaringan/timeout/5xx, jawaban HTTP nyata
 * (401 key salah dll) dikembalikan langsung. */
export async function tickerAllReadJson(
  pathAndQuery: string,
  apiKey: string,
  options: { timeoutMs?: number; attempts?: number; onRetry?: () => void } = {}
): Promise<TickerAllFetchResult> {
  const timeoutMs = options.timeoutMs ?? 20000;
  const attempts = Math.max(1, options.attempts ?? 3);
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await tickerAllFetchJson(pathAndQuery, apiKey, {}, timeoutMs);
      if (res.status < 500 || attempt === attempts) return res;
      lastError = new TickerAllNetworkError(
        `Server TickerAll sedang bermasalah (HTTP ${res.status}). Coba lagi sebentar lagi.`,
        `HTTP_${res.status}`
      );
    } catch (err) {
      lastError = err;
      if (attempt === attempts) throw err;
    }
    options.onRetry?.();
    await new Promise((r) => setTimeout(r, 1500 * attempt));
  }
  throw lastError;
}

/** Pesan error jujur berbahasa pengguna; tidak pernah memuat key/password. */
export function describeTickerAllError(
  res: Pick<TickerAllFetchResult, 'status' | 'code' | 'message'>,
  fallback: string,
  serverName = ''
): string {
  const { status, code, message } = res;
  if (code === 'UNAUTHORIZED' || status === 401) {
    if (code === 'BROKER_AUTH_FAILED') {
      return 'Broker menolak kredensial MT5 (login/password/server tidak cocok). Periksa ID login, password trading (bukan password Personal Area), dan nama server persis seperti di aplikasi Exness, lalu coba lagi.';
    }
    return 'Kunci TickerAll ditolak (401). Admin perlu memeriksa env TICKERALL_API_KEY di server (key aktif, bukan read-only).';
  }
  if (status === 403) {
    if (code === 'FREE_TIER_LIVE_REJECTED') {
      return 'Akun Real belum bisa dihubungkan lewat API pada paket TickerAll saat ini (Free hanya demo + 1 live di Terminal). Admin perlu menaikkan paket TickerAll ke Trader/Pro.';
    }
    if (code === 'TIER_ACCOUNT_CAP_REACHED' || code === 'OVERAGE_CONFIRMATION_REQUIRED') {
      return 'Kapasitas akun TickerAll penuh. Admin perlu menaikkan kapasitas/paket TickerAll sebelum akun baru bisa dihubungkan.';
    }
    return `TickerAll menolak permintaan ini (403)${message ? `: ${message}` : ''}. Admin perlu memeriksa izin API key TickerAll (jangan read-only/investor-only).`;
  }
  if (code === 'BROKER_NOT_FOUND') {
    return `Nama server Exness${serverName ? ` ${serverName}` : ''} tidak dikenal TickerAll. Periksa nama server persis seperti di MT5 (mis. Exness-MT5Trial17), lalu coba lagi.`;
  }
  if (code === 'BROKER_ACCOUNT_ALREADY_LINKED') {
    return 'Akun MT5 ini sudah terhubung ke pelanggan TickerAll lain. Lepaskan dulu dari sana, atau hubungi admin.';
  }
  if (code === 'BROKER_ACCOUNT_HELD_BY_ANOTHER_KEY') {
    return 'Akun MT5 ini sudah terhubung di bawah API key TickerAll lain. Admin perlu memindahkannya ke key MiraTrade.';
  }
  if (code === 'BROKER_ACCOUNT_NOT_HOT') {
    return 'Koneksi akun MT5 di TickerAll sedang dingin/terputus. Klik Reconnect Broker; bila diminta, masukkan password trading sekali lagi.';
  }
  if (code === 'BROKER_READ_ONLY') {
    return 'Login MT5 ini read-only (password investor), order tidak bisa dikirim. Hubungkan ulang dengan password trading (master).';
  }
  if (code === 'TRADE_UNCONFIRMED') {
    return 'Order terkirim ke broker tetapi jawabannya tidak sampai; hasilnya belum pasti. Periksa posisi/pending sebelum mencoba lagi supaya tidak dobel.';
  }
  if (status >= 500) {
    return `Server TickerAll sedang bermasalah (HTTP ${status})${message ? `: ${message}` : ''}. Coba lagi sebentar lagi.`;
  }
  return message ? `${fallback}: ${message}` : `${fallback} (HTTP ${status}).`;
}

// ---------------------------------------------------------------------------
// Normalisasi bentuk data TickerAll -> bentuk internal aplikasi.
// ---------------------------------------------------------------------------

/** Mata uang akun Cent Exness: USC (saldo tampil 100x lipat dolar). */
export function isCentCurrency(currency: unknown): boolean {
  const c = String(currency || '').trim().toUpperCase();
  return c === 'USC' || c === 'USCENT' || c === 'CENT' || c.endsWith('CENT');
}

/** Simbol akun Cent Exness berakhiran c kecil (mis. XAUUSDc, EURUSDc);
 * akun Standard memakai akhiran m (XAUUSDm). Hanya pola pasangan mata
 * uang/logam yang jelas, supaya simbol lain tidak salah tuduh. */
export function isCentSymbol(symbol: unknown): boolean {
  const sym = String(symbol || '').trim();
  return /^[A-Z]{3}(USD|EUR|GBP|JPY|CHF|AUD|NZD|CAD)c$/.test(sym) ||
    /^(XAU|XAG)(USD|EUR)c$/.test(sym) ||
    /^(BTC|ETH|LTC|XRP)(USD|EUR)c$/.test(sym);
}

export interface CentAssessment {
  isCent: boolean;
  /** Bukti cukup untuk memutuskan (mata uang terbaca atau simbol broker ada). */
  verified: boolean;
  evidence: string;
}

/** Keputusan Cent dari data broker sebenarnya: mata uang akun dan/atau
 * simbol broker. Nama server tidak dipakai sebagai bukti. */
export function assessCentAccount(args: {
  currency?: unknown;
  symbols?: unknown[];
}): CentAssessment {
  const currency = String(args.currency || '').trim().toUpperCase();
  const symbols = (args.symbols || []).map((x) => String(x || '').trim()).filter(Boolean);
  if (isCentCurrency(currency)) {
    return { isCent: true, verified: true, evidence: `mata uang akun ${currency}` };
  }
  const centSymbol = symbols.find((sym) => isCentSymbol(sym));
  if (centSymbol) {
    return { isCent: true, verified: true, evidence: `simbol broker ${centSymbol}` };
  }
  if (currency) {
    return { isCent: false, verified: true, evidence: `mata uang akun ${currency}` };
  }
  if (symbols.length > 0) {
    return { isCent: false, verified: true, evidence: 'simbol broker bukan Cent' };
  }
  return { isCent: false, verified: false, evidence: '' };
}

/** Saldo dalam dolar AS membaca mata uang akun: USC dibagi 100, mata
 * uang lain tidak diklaim sebagai dolar (null). */
export function balanceToUsd(amount: number, currency: unknown): number | null {
  if (!Number.isFinite(amount)) return null;
  const c = String(currency || '').trim().toUpperCase();
  if (c === 'USD') return amount;
  if (isCentCurrency(c)) return amount / 100;
  return null;
}

export interface TickerAllAccountInfo {
  balance: number;
  equity: number;
  margin: number;
  freeMargin: number;
  marginLevel: number;
  currency: string;
  leverage: number;
  isDemo: boolean | null;
  online: boolean;
}

export function normalizeTickerAllAccount(
  data: Record<string, unknown> | null
): TickerAllAccountInfo | null {
  if (!data || Array.isArray(data)) return null;
  const account = (data.account || null) as Record<string, unknown> | null;
  const online = String(data.status || '').toLowerCase() === 'online' && Boolean(account);
  if (!account) {
    return {
      balance: 0, equity: 0, margin: 0, freeMargin: 0, marginLevel: 1000,
      currency: '', leverage: 0,
      isDemo: typeof data.isDemo === 'boolean' ? data.isDemo : null,
      online: false,
    };
  }
  const balance = Number(account.balance ?? 0);
  const equity = Number(account.equity ?? balance);
  const margin = Number(account.margin ?? 0);
  return {
    balance,
    equity,
    margin,
    freeMargin: Number(account.freeMargin ?? Math.max(0, equity - margin)),
    marginLevel: Number(account.marginLevel ?? 1000),
    currency: String(account.currency || '').trim().toUpperCase(),
    leverage: Number(account.leverage ?? 0),
    isDemo:
      typeof data.isDemo === 'boolean'
        ? data.isDemo
        : String(account.accountType || '').toLowerCase() === 'demo'
          ? true
          : null,
    online,
  };
}

export interface NormalizedPosition {
  id: string;
  symbol: string;
  type: string;
  volume: number;
  openPrice: number;
  currentPrice: number;
  takeProfit: number;
  stopLoss: number;
  unrealizedProfit: number;
  profit: number;
  time: string;
  comment: string;
}

export function normalizeTickerAllPositions(rows: unknown): NormalizedPosition[] {
  if (!Array.isArray(rows)) return [];
  return (rows as Array<Record<string, unknown>>)
    .map((p) => ({
      id: String(p.ticket ?? p.id ?? ''),
      symbol: String(p.symbol || ''),
      type:
        String(p.side || '').toUpperCase() === 'SELL'
          ? 'POSITION_TYPE_SELL'
          : 'POSITION_TYPE_BUY',
      volume: Number(p.volume ?? 0.01),
      openPrice: Number(p.entryPrice ?? p.openPrice ?? 0),
      currentPrice: Number(p.currentPrice ?? p.entryPrice ?? 0),
      takeProfit: Number(p.takeProfit ?? 0),
      stopLoss: Number(p.stopLoss ?? 0),
      unrealizedProfit: Number(p.profit ?? 0),
      profit: Number(p.profit ?? 0),
      time: String(p.openTime || ''),
      comment: typeof p.comment === 'string' ? p.comment : '',
    }))
    .filter((p) => p.id && p.symbol);
}

export interface NormalizedPendingOrder {
  id: string;
  symbol: string;
  type: string;
  volume: number;
  openPrice: number;
  takeProfit: number;
  stopLoss: number;
  time: string;
  comment: string;
}

export function normalizeTickerAllOrders(rows: unknown): NormalizedPendingOrder[] {
  if (!Array.isArray(rows)) return [];
  return (rows as Array<Record<string, unknown>>)
    .map((o) => {
      const side = String(o.side || '').toUpperCase() === 'SELL' ? 'SELL' : 'BUY';
      const kind = String(o.orderType || o.type || '').toUpperCase();
      const type = kind.includes('STOP_LIMIT')
        ? `ORDER_TYPE_${side}_STOP_LIMIT`
        : kind.includes('STOP')
          ? `ORDER_TYPE_${side}_STOP`
          : `ORDER_TYPE_${side}_LIMIT`;
      return {
        id: String(o.ticket ?? o.id ?? ''),
        symbol: String(o.symbol || ''),
        type,
        volume: Number(o.volume ?? 0.01),
        openPrice: Number(o.price ?? o.openPrice ?? 0),
        takeProfit: Number(o.takeProfit ?? 0),
        stopLoss: Number(o.stopLoss ?? 0),
        time: String(o.setTime || ''),
        comment: typeof o.comment === 'string' ? o.comment : '',
      };
    })
    .filter((o) => o.id && o.symbol);
}

export interface NormalizedDeal {
  id: string;
  type: string;
  entryType: string;
  symbol: string;
  volume: number;
  price: number;
  profit: number;
  commission: number;
  swap: number;
  time: string;
  positionId: string;
  comment: string;
}

/** Deal TickerAll (/deals-history) -> bentuk BrokerDeal jurnal aplikasi. */
export function normalizeTickerAllDeals(rows: unknown): NormalizedDeal[] {
  if (!Array.isArray(rows)) return [];
  return (rows as Array<Record<string, unknown>>).map((d) => ({
    id: String(d.ticket ?? d.id ?? ''),
    type:
      String(d.side || '').toUpperCase() === 'SELL' ? 'DEAL_TYPE_SELL' : 'DEAL_TYPE_BUY',
    entryType:
      String(d.entry || '').toUpperCase() === 'OUT'
        ? 'DEAL_ENTRY_OUT'
        : String(d.entry || '').toUpperCase() === 'INOUT'
          ? 'DEAL_ENTRY_INOUT'
          : 'DEAL_ENTRY_IN',
    symbol: String(d.symbol || ''),
    volume: Number(d.volume ?? 0),
    price: Number(d.price ?? 0),
    profit: Number(d.profit ?? 0),
    commission: Number(d.commission ?? 0),
    swap: Number(d.swap ?? 0),
    time: String(d.time || ''),
    positionId: String(d.positionId ?? ''),
    comment: typeof d.comment === 'string' ? d.comment : '',
  }));
}

/** Body order TickerAll dari maksud order aplikasi. */
export function buildTickerAllOrderBody(args: {
  kind: 'market' | 'limit' | 'stop';
  side: 'BUY' | 'SELL';
  symbol: string;
  volume: number;
  price?: number;
  takeProfit?: number;
  stopLoss?: number;
  comment: string;
}): Record<string, unknown> {
  return {
    type: args.kind,
    symbol: args.symbol,
    side: args.side,
    volume: args.volume,
    ...(args.kind !== 'market' && args.price && args.price > 0
      ? { price: args.price }
      : {}),
    ...(args.takeProfit && args.takeProfit > 0 ? { takeProfit: args.takeProfit } : {}),
    ...(args.stopLoss && args.stopLoss > 0 ? { stopLoss: args.stopLoss } : {}),
    comment: args.comment.slice(0, 31),
  };
}
