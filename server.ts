import express from 'express';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  randomUUID,
  sign,
  timingSafeEqual,
  type KeyObject,
} from 'node:crypto';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FINTAR_API_BASE = 'https://api.fintar.id/v1';

interface FintarInvoiceRecord {
  transactionId: string;
  externalId: string;
  uid: string;
  uidTag: string;
  planId: 'BASIC' | 'ADVANCED' | 'PRO';
  billingCycle: '1M' | '12M';
  amountIdr: number;
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED';
  checkoutUrl: string;
  createdAtMs: number;
  paidAtMs?: number;
  activeUntilMs?: number;
}

const fintarInvoices = new Map<string, FintarInvoiceRecord>();
const fintarExternalIndex = new Map<string, string>();

const PLAN_BILLING_PRICING: Record<'BASIC' | 'ADVANCED' | 'PRO', Record<'1M' | '12M', number>> = {
  BASIC: { '1M': 0, '12M': 249000 * 12 },
  ADVANCED: { '1M': 590000, '12M': 472000 * 12 },
  PRO: { '1M': 1590000, '12M': 1272000 * 12 },
};

function getFintarApiKey(): string {
  return (process.env.FINTAR_API_KEY || '').trim();
}

function getFintarWebhookSecret(): string {
  return (process.env.FINTAR_WEBHOOK_SECRET || '').trim();
}

function computeUidTag(uid: string): string {
  return createHash('sha256').update(uid).digest('hex').slice(0, 8).toUpperCase();
}

function verifyFintarSignature(
  rawBody: Buffer,
  headerV1: string | undefined,
  headerLegacy: string | undefined,
  secret: string,
  toleranceSec = 300
): boolean {
  if (!secret || rawBody.length === 0) return false;

  const verifyTimestamped = (headerVal: string): boolean => {
    let timestampStr = '';
    const signatures: string[] = [];

    for (const part of headerVal.split(',')) {
      const eqIdx = part.indexOf('=');
      if (eqIdx <= 0) continue;
      const k = part.slice(0, eqIdx).trim();
      const v = part.slice(eqIdx + 1).trim();
      if (k === 't' && !timestampStr) {
        timestampStr = v;
      } else if (k === 'v1' && /^[a-fA-F0-9]{64}$/.test(v)) {
        signatures.push(v.toLowerCase());
      }
    }

    const timestampSec = Number(timestampStr);
    if (!Number.isFinite(timestampSec) || signatures.length === 0) return false;

    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - timestampSec) > toleranceSec) return false;

    const expectedHex = createHmac('sha256', secret)
      .update(Buffer.concat([Buffer.from(`${timestampStr}.`, 'utf8'), rawBody]))
      .digest('hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');

    for (const sigHex of signatures) {
      const sigBuf = Buffer.from(sigHex, 'hex');
      if (sigBuf.length === expectedBuf.length && timingSafeEqual(expectedBuf, sigBuf)) {
        return true;
      }
    }
    return false;
  };

  if (headerV1 && verifyTimestamped(headerV1)) {
    return true;
  }

  if (headerLegacy) {
    const trimmed = headerLegacy.trim();
    if (trimmed.includes('t=') && trimmed.includes('v1=')) {
      return verifyTimestamped(trimmed);
    }
    const cleanHex = trimmed.replace(/^sha256=/i, '');
    if (/^[a-fA-F0-9]{64}$/.test(cleanHex)) {
      const expectedHex = createHmac('sha256', secret).update(rawBody).digest('hex');
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      const sigBuf = Buffer.from(cleanHex.toLowerCase(), 'hex');
      if (sigBuf.length === expectedBuf.length && timingSafeEqual(expectedBuf, sigBuf)) {
        return true;
      }
    }
  }

  return false;
}

function computeActiveUntilMs(billingCycle: '1M' | '12M', fromMs = Date.now()): number {
  const days = billingCycle === '12M' ? 365 : 30;
  return fromMs + days * 86_400_000;
}

function mapFintarStatus(rawStatus: unknown): FintarInvoiceRecord['status'] {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'paid' || s === 'succeeded' || s === 'settled' || s === 'completed') return 'PAID';
  if (s === 'expired') return 'EXPIRED';
  if (s === 'failed' || s === 'cancelled' || s === 'canceled') return 'FAILED';
  return 'PENDING';
}

function getFirebaseWebApiKey(): string {
  try {
    const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return '';
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { apiKey?: string };
    return String(parsed.apiKey || '').trim();
  } catch {
    return '';
  }
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  displayName: string;
}

async function verifyFirebaseCaller(req: express.Request): Promise<VerifiedFirebaseUser | null> {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;

  const apiKey = getFirebaseWebApiKey();
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        displayName?: string;
        emailVerified?: boolean;
      }>;
    };
    const user = json.users?.[0];
    if (!user?.localId || !user.email || user.emailVerified !== true) {
      return null;
    }
    return {
      uid: String(user.localId),
      email: String(user.email),
      displayName: String(user.displayName || user.email.split('@')[0] || 'MiraTrade User'),
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

const app = express();

// Raw-body route MUST precede express.json so Fintar-Signature(-V1) HMAC validates exact bytes
app.post(
  '/api/billing/fintar/webhook',
  express.raw({ type: '*/*', limit: '256kb' }),
  (req, res) => {
    const webhookSecret = getFintarWebhookSecret();
    if (!webhookSecret) {
      return res.status(503).json({ error: 'FINTAR_WEBHOOK_SECRET is not configured' });
    }

    const rawBuf = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(typeof req.body === 'string' ? req.body : '', 'utf8');
    const rawBody = rawBuf.toString('utf8');
    const sigV1 = req.header('Fintar-Signature-V1') || req.header('fintar-signature-v1');
    const sigLegacy = req.header('Fintar-Signature') || req.header('fintar-signature');

    if (!verifyFintarSignature(rawBuf, sigV1, sigLegacy, webhookSecret)) {
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }

    let payload: {
      id?: unknown;
      type?: unknown;
      data?: Record<string, unknown>;
    } | null = null;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return res.status(400).json({ error: 'Malformed JSON body' });
    }

    const eventType = String(payload?.type || '').trim().toLowerCase();
    const data = payload?.data && typeof payload.data === 'object' ? payload.data : {};
    const txId = String(data.payment_request_id || data.id || '').trim();
    const extId = String(data.external_id || '').trim();
    const resolvedTxId = txId || (extId ? fintarExternalIndex.get(extId) || '' : '');

    if (resolvedTxId && fintarInvoices.has(resolvedTxId)) {
      const existing = fintarInvoices.get(resolvedTxId)!;
      if (eventType === 'payment.paid' || mapFintarStatus(data.status) === 'PAID') {
        const paidAmount = Number(data.amount ?? existing.amountIdr);
        if (Number.isFinite(paidAmount) && paidAmount >= existing.amountIdr) {
          const paidAtMs = Date.now();
          existing.status = 'PAID';
          existing.paidAtMs = paidAtMs;
          existing.activeUntilMs = computeActiveUntilMs(existing.billingCycle, paidAtMs);
          fintarInvoices.set(resolvedTxId, existing);
        }
      } else if (eventType === 'payment.expired' || mapFintarStatus(data.status) === 'EXPIRED') {
        if (existing.status !== 'PAID') {
          existing.status = 'EXPIRED';
          fintarInvoices.set(resolvedTxId, existing);
        }
      } else if (eventType === 'payment.failed' || mapFintarStatus(data.status) === 'FAILED') {
        if (existing.status !== 'PAID') {
          existing.status = 'FAILED';
          fintarInvoices.set(resolvedTxId, existing);
        }
      }
    }

    return res.json({ received: true });
  }
);

app.use(express.json({ limit: '1mb' }));

const PORT = 3000;

// Initialize Gemini SDK on server side only
const getGeminiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
};

// In-memory dual-mode session store (private keys & MT5 passwords never leave server memory)
interface ExnessInstrumentCondition {
  pointDigits: number;
  execMode: 'instant' | 'market';
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
}

type ExnessSession =
  | {
      method: 'exness_api';
      gatewayUrl: string;
      accessPoint: string;
      accountId: string;
      accountType: 'REAL' | 'TRIAL';
      accountName: string;
      apiKey: string;
      privateKey: KeyObject;
      connectedAt: number;
      lastEquity: number;
      lastBalance: number;
      instrumentConditions: Map<string, ExnessInstrumentCondition>;
    }
  | {
      method: 'metaapi';
      bridgeEndpoint: string;
      metaApiAccountId: string;
      region: string;
      accountLogin: string;
      serverName: string;
      accountType: 'REAL' | 'TRIAL';
      apiToken: string;
      connectedAt: number;
      lastEquity: number;
      lastBalance: number;
    };

const exnessSessions = new Map<string, ExnessSession>();

// Deterministic market price & candle generator fallback (seeded by time bucket so all clients agree)
type ServerSymbolMeta = {
  price: number;
  decimals: number;
  point: number;
  volPct: number;
  spreadPts: number;
  isCrypto: boolean;
};

const SYMBOL_BASE: Record<string, ServerSymbolMeta> = {
  // Metals & Commodities
  XAUUSD: { price: 3691.4, decimals: 2, point: 0.01, volPct: 0.0011, spreadPts: 18, isCrypto: false },
  XAGUSD: { price: 31.45, decimals: 3, point: 0.001, volPct: 0.0016, spreadPts: 24, isCrypto: false },
  USOIL: { price: 70.45, decimals: 2, point: 0.01, volPct: 0.0018, spreadPts: 3, isCrypto: false },
  UKOIL: { price: 74.12, decimals: 2, point: 0.01, volPct: 0.0018, spreadPts: 4, isCrypto: false },
  // Forex Majors & Crosses
  EURUSD: { price: 1.0524, decimals: 5, point: 0.00001, volPct: 0.00045, spreadPts: 8, isCrypto: false },
  GBPUSD: { price: 1.2648, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 11, isCrypto: false },
  USDJPY: { price: 153.42, decimals: 3, point: 0.001, volPct: 0.0005, spreadPts: 12, isCrypto: false },
  AUDUSD: { price: 0.6485, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 10, isCrypto: false },
  USDCAD: { price: 1.4025, decimals: 5, point: 0.00001, volPct: 0.00048, spreadPts: 12, isCrypto: false },
  USDCHF: { price: 0.8842, decimals: 5, point: 0.00001, volPct: 0.00048, spreadPts: 12, isCrypto: false },
  NZDUSD: { price: 0.5892, decimals: 5, point: 0.00001, volPct: 0.0006, spreadPts: 14, isCrypto: false },
  EURJPY: { price: 161.45, decimals: 3, point: 0.001, volPct: 0.00065, spreadPts: 16, isCrypto: false },
  GBPJPY: { price: 194.05, decimals: 3, point: 0.001, volPct: 0.00075, spreadPts: 22, isCrypto: false },
  EURGBP: { price: 0.8321, decimals: 5, point: 0.00001, volPct: 0.00038, spreadPts: 11, isCrypto: false },
  AUDJPY: { price: 99.48, decimals: 3, point: 0.001, volPct: 0.0007, spreadPts: 16, isCrypto: false },
  EURAUD: { price: 1.6228, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 18, isCrypto: false },
  USDIDR: { price: 15950, decimals: 0, point: 1, volPct: 0.00035, spreadPts: 15, isCrypto: false },
  // Indices
  US30: { price: 43850.0, decimals: 1, point: 0.1, volPct: 0.0009, spreadPts: 25, isCrypto: false },
  NAS100: { price: 21140.0, decimals: 1, point: 0.1, volPct: 0.0013, spreadPts: 18, isCrypto: false },
  SPX500: { price: 6045.0, decimals: 1, point: 0.1, volPct: 0.0009, spreadPts: 6, isCrypto: false },
  GER40: { price: 20320.0, decimals: 1, point: 0.1, volPct: 0.001, spreadPts: 15, isCrypto: false },
  UK100: { price: 8290.0, decimals: 1, point: 0.1, volPct: 0.0008, spreadPts: 12, isCrypto: false },
  JP225: { price: 39420, decimals: 0, point: 1, volPct: 0.0011, spreadPts: 10, isCrypto: false },
  // Crypto
  BTCUSDT: { price: 98450.0, decimals: 2, point: 0.01, volPct: 0.0022, spreadPts: 1400, isCrypto: true },
  ETHUSDT: { price: 3420.5, decimals: 2, point: 0.01, volPct: 0.0026, spreadPts: 180, isCrypto: true },
  SOLUSDT: { price: 214.8, decimals: 2, point: 0.01, volPct: 0.0032, spreadPts: 18, isCrypto: true },
  BNBUSDT: { price: 712.4, decimals: 2, point: 0.01, volPct: 0.0024, spreadPts: 40, isCrypto: true },
  XRPUSDT: { price: 2.385, decimals: 4, point: 0.0001, volPct: 0.0035, spreadPts: 12, isCrypto: true },
  DOGEUSDT: { price: 0.3945, decimals: 5, point: 0.00001, volPct: 0.004, spreadPts: 25, isCrypto: true },
  ADAUSDT: { price: 1.064, decimals: 4, point: 0.0001, volPct: 0.0032, spreadPts: 10, isCrypto: true },
  AVAXUSDT: { price: 44.2, decimals: 2, point: 0.01, volPct: 0.0034, spreadPts: 8, isCrypto: true },
  LINKUSDT: { price: 23.45, decimals: 3, point: 0.001, volPct: 0.003, spreadPts: 15, isCrypto: true },
  SUIUSDT: { price: 4.185, decimals: 4, point: 0.0001, volPct: 0.0038, spreadPts: 14, isCrypto: true },
  // US Stocks
  AAPL: { price: 248.2, decimals: 2, point: 0.01, volPct: 0.0012, spreadPts: 8, isCrypto: false },
  NVDA: { price: 136.4, decimals: 2, point: 0.01, volPct: 0.0022, spreadPts: 10, isCrypto: false },
  TSLA: { price: 418.6, decimals: 2, point: 0.01, volPct: 0.0028, spreadPts: 15, isCrypto: false },
  MSFT: { price: 448.1, decimals: 2, point: 0.01, volPct: 0.0011, spreadPts: 10, isCrypto: false },
  AMZN: { price: 227.5, decimals: 2, point: 0.01, volPct: 0.0015, spreadPts: 10, isCrypto: false },
};

function getServerSymbolMeta(rawSymbol: string): ServerSymbolMeta {
  const sym = rawSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (SYMBOL_BASE[sym]) return SYMBOL_BASE[sym];
  if (sym.endsWith('USDT') || sym.endsWith('USDC') || sym.endsWith('BUSD')) {
    return { price: 10.0, decimals: 3, point: 0.001, volPct: 0.0028, spreadPts: 15, isCrypto: true };
  }
  if (/^[A-Z]{6}$/.test(sym)) {
    const isJpy = sym.endsWith('JPY');
    return {
      price: isJpy ? 150.0 : 1.1,
      decimals: isJpy ? 3 : 5,
      point: isJpy ? 0.001 : 0.00001,
      volPct: 0.00055,
      spreadPts: 14,
      isCrypto: false,
    };
  }
  return { price: 120.0, decimals: 2, point: 0.01, volPct: 0.0016, spreadPts: 12, isCrypto: false };
}

function deriveFxRate(symbol: string, rates: Record<string, number> | null): number | undefined {
  if (!rates || symbol.length !== 6) return undefined;
  const base = symbol.slice(0, 3);
  const quote = symbol.slice(3, 6);
  if (base === 'XAU' || base === 'XAG' || quote === 'XAU' || quote === 'XAG') return undefined;
  const baseRate = base === 'USD' ? 1 : rates[base];
  const quoteRate = quote === 'USD' ? 1 : rates[quote];
  if (baseRate && quoteRate && baseRate > 0) {
    return quoteRate / baseRate;
  }
  return undefined;
}

const TF_SECONDS: Record<string, number> = {
  M5: 300,
  M15: 900,
  H1: 3600,
  H4: 14400,
};

function seededRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

// Cache live FX anchor rates briefly
let fxRatesCache: { rates: Record<string, number>; fetchedAt: number } | null = null;
async function getFxAnchorRates(): Promise<Record<string, number> | null> {
  if (fxRatesCache && Date.now() - fxRatesCache.fetchedAt < 120_000) {
    return fxRatesCache.rates;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as { rates?: Record<string, number> };
    if (data?.rates) {
      fxRatesCache = { rates: data.rates, fetchedAt: Date.now() };
      return data.rates;
    }
  } catch {
    // fallback silently to base anchors
  }
  return null;
}

async function fetchBinanceKlines(symbol: string, timeframe: string, limit: number) {
  const intervalMap: Record<string, string> = { M5: '5m', M15: '15m', H1: '1h', H4: '4h' };
  const interval = intervalMap[timeframe] || '15m';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const raw = (await res.json()) as Array<[number, string, string, string, string, string]>;
    if (!Array.isArray(raw) || raw.length === 0) return null;
    return raw.map((k) => ({
      time: Math.floor(k[0] / 1000),
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
    }));
  } catch {
    clearTimeout(timer);
    return null;
  }
}

function generateDeterministicCandles(
  symbol: string,
  timeframe: string,
  count: number,
  anchorEndPrice?: number
) {
  const meta = getServerSymbolMeta(symbol);
  const stepSec = TF_SECONDS[timeframe] || 900;
  const nowSec = Math.floor(Date.now() / 1000);
  const currentBucket = Math.floor(nowSec / stepSec) * stepSec;
  const startBucket = currentBucket - (count - 1) * stepSec;

  const base = anchorEndPrice || meta.price;
  const candles: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }> = [];

  // Create mean-reverting + regime-switching series suitable for Grid & Backtesting
  let price = base * 0.992;
  const symSeedOffset = symbol.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  for (let i = 0; i < count; i++) {
    const t = startBucket + i * stepSec;
    const seed = t / stepSec + symSeedOffset * 17;
    const r1 = seededRandom(seed);
    const r2 = seededRandom(seed + 1.37);
    const r3 = seededRandom(seed + 2.91);

    // Sinusoidal oscillation + micro-shock waves (simulates gold / crypto ranges and news spikes)
    const cycle = Math.sin(i / 14) * 0.0022 + Math.cos(i / 5) * 0.0011;
    const shock = i % 75 === 0 ? (r1 - 0.5) * meta.volPct * 5.2 : 0;
    const drift = (base - price) * 0.025; // gentle pull toward anchor
    const deltaPct = (r1 - 0.5) * meta.volPct * 1.9 + cycle * 0.28 + shock;

    const open = price;
    const close = open * (1 + deltaPct) + drift;
    const wickUp = Math.abs(r2 - 0.2) * meta.volPct * open * 1.35;
    const wickDown = Math.abs(r3 - 0.2) * meta.volPct * open * 1.35;
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDown;

    price = close;
    const round = (v: number) => Number(v.toFixed(meta.decimals));
    candles.push({
      time: t,
      open: round(open),
      high: round(high),
      low: round(low),
      close: round(close),
      volume: Math.round(120 + r2 * 980 + (shock !== 0 ? 1800 : 0)),
    });
  }

  return candles;
}

// Endpoint: Historical / Live Candles
app.get('/api/market/candles', async (req, res) => {
  const rawSym = String(req.query.symbol || 'XAUUSD').toUpperCase();
  const symbol = (rawSym.includes(':') ? rawSym.split(':').pop() || rawSym : rawSym).replace(/[^A-Z0-9]/g, '') || 'XAUUSD';
  const timeframe = String(req.query.timeframe || 'M15').toUpperCase();
  const limit = Math.min(Math.max(Number(req.query.limit || 220), 50), 500);
  const meta = getServerSymbolMeta(symbol);

  if (meta.isCrypto) {
    const live = await fetchBinanceKlines(symbol, timeframe, limit);
    if (live) {
      return res.json({ symbol, timeframe, source: 'binance_live', candles: live });
    }
  }

  let anchor: number | undefined;
  if (!meta.isCrypto) {
    const fx = await getFxAnchorRates();
    anchor = deriveFxRate(symbol, fx);
  }

  const candles = generateDeterministicCandles(symbol, timeframe, limit, anchor);
  res.json({
    symbol,
    timeframe,
    source: anchor ? 'fx_live' : 'precision_sim',
    candles,
  });
});

// Endpoint: Live Bid/Ask Quotes for all catalog + optional extra custom symbols
app.get('/api/market/quotes', async (req, res) => {
  const now = Date.now();
  const fx = await getFxAnchorRates();
  const extraRaw = String(req.query.symbols || '').trim();
  const extraSyms = extraRaw
    ? extraRaw
        .split(',')
        .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
        .filter((s) => s.length >= 3 && s.length <= 16 && !SYMBOL_BASE[s])
        .slice(0, 10)
    : [];

  const knownCryptoSymbols = Object.entries(SYMBOL_BASE)
    .filter(([, m]) => m.isCrypto)
    .map(([sym]) => sym);

  // Try fetching Binance live bookTicker for catalog crypto
  const cryptoMap: Record<string, { bid: number; ask: number }> = {};
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2200);
    const bRes = await fetch(
      `https://api.binance.com/api/v3/ticker/bookTicker?symbols=${encodeURIComponent(JSON.stringify(knownCryptoSymbols))}`,
      { signal: controller.signal }
    );
    clearTimeout(timer);
    if (bRes.ok) {
      const arr = (await bRes.json()) as Array<{ symbol: string; bidPrice: string; askPrice: string }>;
      for (const item of arr) {
        cryptoMap[item.symbol] = { bid: Number(item.bidPrice), ask: Number(item.askPrice) };
      }
    }
  } catch {
    // fallback cleanly
  }

  // Fetch extra custom crypto tickers individually so an invalid symbol doesn't break the batch
  const extraCryptoSyms = extraSyms.filter((s) => getServerSymbolMeta(s).isCrypto);
  if (extraCryptoSyms.length > 0) {
    await Promise.all(
      extraCryptoSyms.map(async (sym) => {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 1500);
          const bRes = await fetch(
            `https://api.binance.com/api/v3/ticker/bookTicker?symbol=${encodeURIComponent(sym)}`,
            { signal: controller.signal }
          );
          clearTimeout(timer);
          if (bRes.ok) {
            const item = (await bRes.json()) as { symbol?: string; bidPrice?: string; askPrice?: string };
            if (item.bidPrice && item.askPrice) {
              cryptoMap[sym] = { bid: Number(item.bidPrice), ask: Number(item.askPrice) };
            }
          }
        } catch {
          // fallback silently
        }
      })
    );
  }

  const allSymbols = [...Object.keys(SYMBOL_BASE), ...extraSyms];
  const quotes = allSymbols.map((sym) => {
    const meta = getServerSymbolMeta(sym);
    const secTick = Math.floor(now / 1000);
    const seedChar = sym.charCodeAt(0) + (sym.charCodeAt(1) || 0);
    const jitter = (seededRandom(secTick + seedChar) - 0.5) * meta.volPct * 0.45;

    if (meta.isCrypto && cryptoMap[sym]) {
      const bid = cryptoMap[sym].bid;
      const ask = cryptoMap[sym].ask;
      const mid = (bid + ask) / 2;
      const dynDecimals = mid < 0.01 ? 6 : mid < 1 ? 4 : mid < 50 ? 3 : meta.decimals;
      const dynPoint = Number((10 ** -dynDecimals).toFixed(dynDecimals));
      const spreadPoints = Math.max(1, Math.round((ask - bid) / dynPoint));
      return {
        symbol: sym,
        bid: Number(bid.toFixed(dynDecimals)),
        ask: Number(ask.toFixed(dynDecimals)),
        mid: Number(mid.toFixed(dynDecimals)),
        spreadPoints,
        change24hPct: Number(((seededRandom(seedChar) - 0.42) * 4.5).toFixed(2)),
        timestamp: now,
        source: 'binance_live',
      };
    }

    let baseAnchor = meta.price;
    let source: 'fx_live' | 'precision_sim' = 'precision_sim';
    const fxRate = deriveFxRate(sym, fx);
    if (fxRate) {
      baseAnchor = fxRate;
      source = 'fx_live';
    }

    const wave = Math.sin(secTick / 19 + seedChar) * meta.volPct * 0.85;
    const mid = baseAnchor * (1 + wave + jitter);
    const halfSpread = (meta.spreadPts * meta.point) / 2;
    const bid = mid - halfSpread;
    const ask = mid + halfSpread;

    return {
      symbol: sym,
      bid: Number(bid.toFixed(meta.decimals)),
      ask: Number(ask.toFixed(meta.decimals)),
      mid: Number(mid.toFixed(meta.decimals)),
      spreadPoints: meta.spreadPts,
      change24hPct: Number((Math.sin(secTick / 3600 + seedChar) * 1.45).toFixed(2)),
      timestamp: now,
      source,
    };
  });

  res.json({ quotes, serverTime: now });
});

interface ServerCalendarEvent {
  id: string;
  title: string;
  currency: string;
  impact: 'HIGH' | 'MEDIUM' | 'NO_TRADE_WINDOW';
  timestamp: number;
  forecast?: string;
  previous?: string;
  source: 'faireconomy_live' | 'market_schedule';
}

const CALENDAR_CACHE_TTL_MS = 20 * 60_000;
const CALENDAR_RETRY_BACKOFF_MS = 10 * 60_000;
let liveCalendarCache: {
  events: ServerCalendarEvent[];
  fetchedAt: number;
  retryAfter: number;
  source: 'faireconomy_live' | 'market_schedule';
} = {
  events: [],
  fetchedAt: 0,
  retryAfter: 0,
  source: 'market_schedule',
};
let calendarFetchInFlight: Promise<ServerCalendarEvent[]> | null = null;

function getNyRolloverWindows(nowMs: number): ServerCalendarEvent[] {
  const results: ServerCalendarEvent[] = [];
  const nyPartsFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: '2-digit',
    hourCycle: 'h23',
  });

  const baseDay = new Date(nowMs);
  baseDay.setUTCHours(0, 0, 0, 0);

  for (let offset = -1; offset <= 2; offset++) {
    const dayStartMs = baseDay.getTime() + offset * 86_400_000;
    // NY 17:00 falls at either 21:00 UTC (EDT) or 22:00 UTC (EST)
    let rolloverTs: number | null = null;
    let nyWeekday = '';

    for (const utcHour of [21, 22]) {
      const candidate = dayStartMs + utcHour * 3_600_000;
      const parts = nyPartsFmt.formatToParts(new Date(candidate));
      const hourPart = parts.find((p) => p.type === 'hour')?.value;
      const weekdayPart = parts.find((p) => p.type === 'weekday')?.value || '';
      if (hourPart === '17') {
        rolloverTs = candidate;
        nyWeekday = weekdayPart;
        break;
      }
    }

    if (!rolloverTs || nyWeekday === 'Sat') continue;
    if (rolloverTs < nowMs - 60 * 60_000 || rolloverTs > nowMs + 48 * 60 * 60_000) continue;

    const title =
      nyWeekday === 'Fri'
        ? 'FX/Gold Weekly Market Close (NY 17:00 ET)'
        : nyWeekday === 'Sun'
          ? 'FX/Gold Weekly Market Open (NY 17:00 ET)'
          : 'Exness Daily Rollover & Spread Window (NY 17:00 ET)';

    results.push({
      id: `rollover-${rolloverTs}`,
      title,
      currency: 'ALL',
      impact: 'NO_TRADE_WINDOW',
      timestamp: rolloverTs,
      forecast: 'Spread Widening',
      previous: 'Normal',
      source: 'market_schedule',
    });
  }

  return results;
}

async function fetchLiveEconomicCalendar(): Promise<ServerCalendarEvent[]> {
  const now = Date.now();
  if (
    liveCalendarCache.events.length > 0 &&
    now - liveCalendarCache.fetchedAt < CALENDAR_CACHE_TTL_MS
  ) {
    return liveCalendarCache.events;
  }
  if (now < liveCalendarCache.retryAfter) {
    return liveCalendarCache.events;
  }
  if (calendarFetchInFlight) {
    return calendarFetchInFlight;
  }

  calendarFetchInFlight = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'MiraTradeAI/1.0',
        },
      });
      clearTimeout(timer);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('application/json')) {
        liveCalendarCache.retryAfter = Date.now() + CALENDAR_RETRY_BACKOFF_MS;
        return liveCalendarCache.events;
      }

      const raw = (await res.json()) as Array<{
        title?: unknown;
        country?: unknown;
        date?: unknown;
        impact?: unknown;
        forecast?: unknown;
        previous?: unknown;
      }>;
      if (!Array.isArray(raw)) {
        liveCalendarCache.retryAfter = Date.now() + CALENDAR_RETRY_BACKOFF_MS;
        return liveCalendarCache.events;
      }

      const parsed: ServerCalendarEvent[] = [];
      for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const rawImpact = String(item.impact || '').trim().toLowerCase();
        const impact: ServerCalendarEvent['impact'] | null =
          rawImpact === 'high'
            ? 'HIGH'
            : rawImpact === 'medium'
              ? 'MEDIUM'
              : rawImpact === 'holiday'
                ? 'NO_TRADE_WINDOW'
                : null;
        if (!impact) continue;

        const ts = Date.parse(String(item.date || ''));
        if (!Number.isFinite(ts)) continue;

        const title = String(item.title || '').trim().slice(0, 120);
        if (!title) continue;
        const currency =
          String(item.country || 'ALL')
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
            .slice(0, 10) || 'ALL';
        const forecast = String(item.forecast || '').trim().slice(0, 32);
        const previous = String(item.previous || '').trim().slice(0, 32);
        const slug = title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '')
          .slice(0, 28);

        parsed.push({
          id: `ff-${currency.toLowerCase()}-${ts}-${slug || 'ev'}`,
          title,
          currency,
          impact,
          timestamp: ts,
          ...(forecast ? { forecast } : {}),
          ...(previous ? { previous } : {}),
          source: 'faireconomy_live',
        });
      }

      liveCalendarCache = {
        events: parsed,
        fetchedAt: Date.now(),
        retryAfter: 0,
        source: 'faireconomy_live',
      };
      return parsed;
    } catch {
      clearTimeout(timer);
      liveCalendarCache.retryAfter = Date.now() + CALENDAR_RETRY_BACKOFF_MS;
      return liveCalendarCache.events;
    } finally {
      calendarFetchInFlight = null;
    }
  })();

  return calendarFetchInFlight;
}

// Endpoint: Live Upcoming Economic News Calendar & Real NY Rollover No-Trading Windows
app.get('/api/news/calendar', async (_req, res) => {
  const now = Date.now();
  const minWindow = now - 60 * 60_000;
  const maxWindow = now + 72 * 60 * 60_000;

  const liveEvents = await fetchLiveEconomicCalendar();
  const rolloverWindows = getNyRolloverWindows(now);

  const combined = [...liveEvents, ...rolloverWindows].filter(
    (ev) => ev.timestamp >= minWindow && ev.timestamp <= maxWindow
  );

  const dedupedMap = new Map<string, ServerCalendarEvent>();
  for (const ev of combined) {
    if (!dedupedMap.has(ev.id)) {
      dedupedMap.set(ev.id, ev);
    }
  }

  const events = Array.from(dedupedMap.values()).sort((a, b) => a.timestamp - b.timestamp);

  res.json({
    events,
    serverTime: now,
    source: liveCalendarCache.events.length > 0 ? 'faireconomy_live' : 'market_schedule',
    lastSyncedAt: liveCalendarCache.fetchedAt || now,
  });
});

// Endpoint: Gemini AI Real-Time Market & Grid Strategy Analysis
app.post('/api/ai/analyze', async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'GEMINI_API_KEY is not configured in server secrets.',
    });
  }

  const {
    symbol = 'XAUUSD',
    timeframe = 'M15',
    language = 'id',
    currentPrice,
    spreadPoints,
    indicators,
    botConfig,
    upcomingNews,
  } = req.body || {};

  if (!currentPrice || !indicators) {
    return res.status(400).json({ error: 'Missing market metrics for AI analysis.' });
  }

  const langPrompt =
    language === 'id'
      ? 'Respond in crisp, professional Indonesian trading terminology (Bahasa Indonesia).'
      : 'Respond in crisp, professional English trading terminology.';

  const systemInstruction = `You are an institutional quantitative trading strategist specializing in Elirox-style Dynamic Grid Reversal bots on Forex (XAUUSD) and Crypto, with strict Smart Protection risk management. ${langPrompt} Analyze the provided live technical indicators, spread, grid settings, and economic news proximity. Recommend precise, safe adjustments.`;

  const prompt = `Analyze live market state for ${symbol} (${timeframe}):
- Current Mid Price: ${currentPrice}
- Spread (points): ${spreadPoints}
- Technicals: RSI(14)=${indicators.rsi}, ATR(14)=${indicators.atr}, EMA20=${indicators.ema20}, EMA50=${indicators.ema50}, BB Upper=${indicators.bbUpper}, BB Lower=${indicators.bbLower}
- Current Grid Config: Type=${botConfig?.botType || 'GRID'}, Direction=${botConfig?.direction || 'REVERSAL'}, BaseLot=${botConfig?.baseVolumeLot || 0.02}, DynamicGrid=${botConfig?.dynamicGridEnabled ?? true}, Levels=${botConfig?.gridLevels || 2}, OrderPerLevel=${botConfig?.orderPerLevelLot || 0.01}, GridStepPoints=${botConfig?.gridStepPoints || 250}, SmartProtection=${botConfig?.smartProtectionEnabled ?? true}
- Upcoming News: ${JSON.stringify(upcomingNews || [])}

Provide an exact assessment of market regime, confidence score (0-100), actionable grid step & TP in points, optimal direction, news caution level, and support/resistance levels.`;

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: prompt,
      system_instruction: systemInstruction,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            regime: {
              type: 'string',
              enum: ['RANGING', 'TRENDING_UP', 'TRENDING_DOWN', 'HIGH_VOLATILITY'],
            },
            confidence: { type: 'number' },
            summary: { type: 'string' },
            riskAlert: { type: 'string' },
            recommendedGridStepPoints: { type: 'number' },
            recommendedTakeProfitPoints: { type: 'number' },
            recommendedDirection: {
              type: 'string',
              enum: ['REVERSAL', 'TREND', 'NEUTRAL'],
            },
            recommendedDynamicGrid: { type: 'boolean' },
            newsCautionLevel: {
              type: 'string',
              enum: ['SAFE', 'CAUTION', 'LOCKOUT'],
            },
            keyLevels: {
              type: 'object',
              properties: {
                support: { type: 'number' },
                resistance: { type: 'number' },
              },
              required: ['support', 'resistance'],
            },
          },
          required: [
            'regime',
            'confidence',
            'summary',
            'riskAlert',
            'recommendedGridStepPoints',
            'recommendedTakeProfitPoints',
            'recommendedDirection',
            'recommendedDynamicGrid',
            'newsCautionLevel',
            'keyLevels',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      return res.status(502).json({ error: 'Empty AI response received.' });
    }
    const parsed = JSON.parse(rawText);
    return res.json({
      symbol,
      timeframe,
      ...parsed,
      generatedAt: Date.now(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI analysis failed';
    console.error('Gemini AI error:', message);
    return res.status(500).json({ error: message });
  }
});

function normalizeExnessBaseUrl(rawUrl: string): string {
  const trimmed = String(rawUrl || '').trim().replace(/\/+$/, '');
  const url = new URL(trimmed);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash
  ) {
    throw new Error('Gateway URL harus berupa alamat HTTPS utama yang valid tanpa path atau query.');
  }
  return url.origin;
}

function loadExnessSigningKey(rawText: string): KeyObject {
  const input = String(rawText || '').trim();
  if (!input) {
    throw new Error('Private Signing Key Exness wajib diisi.');
  }

  let key: KeyObject;
  if (input.startsWith('-----BEGIN PRIVATE KEY-----')) {
    key = createPrivateKey(input);
  } else {
    if (!/^[0-9a-fA-F]{128}$/.test(input)) {
      throw new Error(
        'Format Private Key harus berupa 128 karakter hex dari Exness Key Management atau format PKCS#8 PEM.'
      );
    }
    const raw = Buffer.from(input, 'hex');
    key = createPrivateKey({
      key: Buffer.concat([
        Buffer.from('302e020100300506032b657004220420', 'hex'),
        raw.subarray(0, 32),
      ]),
      format: 'der',
      type: 'pkcs8',
    });
    const publicJwk = createPublicKey(key).export({ format: 'jwk' });
    if (!Buffer.from(publicJwk.x ?? '', 'base64url').equals(raw.subarray(32))) {
      throw new Error('Private Key Exness tidak valid (public key tidak cocok dengan seed).');
    }
  }

  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error('Private Key harus bertipe Ed25519.');
  }
  return key;
}

function buildExnessSignedHeaders(
  apiKey: string,
  privateKey: KeyObject,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  pathWithQuery: string,
  bodyText = '',
  idempotencyKey = ''
): Record<string, string> {
  const timestamp = Date.now();
  const bodyHash = createHash('sha256')
    .update(bodyText ? Buffer.from(bodyText, 'utf8') : Buffer.alloc(0))
    .digest('base64url');

  const payloadBuffer = Buffer.from(
    JSON.stringify({
      api_key: apiKey,
      idempotency_key: idempotencyKey,
      timestamp,
      sign_version: 1,
      method,
      path: pathWithQuery,
      body_hash: bodyHash,
    }),
    'utf8'
  );

  const headers: Record<string, string> = {
    'User-Agent': 'MiraTradeAI/1.0',
    Accept: 'application/json',
    'EXN-API-KEY': apiKey,
    'EXN-IDEMPOTENCY-KEY': idempotencyKey,
    'EXN-TIMESTAMP': String(timestamp),
    'EXN-SIGN-VERSION': '1',
    'EXN-DATA': payloadBuffer.toString('base64url'),
    'EXN-SIGN': sign(null, payloadBuffer, privateKey).toString('base64url'),
  };

  if (bodyText) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

async function exnessSignedFetchJson<T = Record<string, unknown>>(
  host: string,
  pathWithQuery: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  apiKey: string,
  privateKey: KeyObject,
  bodyObj?: unknown,
  idempotencyKey = '',
  timeoutMs = 10000
): Promise<{ ok: boolean; status: number; data: T | null; errorText: string }> {
  const bodyText = bodyObj !== undefined ? JSON.stringify(bodyObj) : '';
  const headers = buildExnessSignedHeaders(
    apiKey,
    privateKey,
    method,
    pathWithQuery,
    bodyText,
    idempotencyKey
  );

  const res = await fetch(`${host}${pathWithQuery}`, {
    method,
    headers,
    body: bodyText || undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });

  const text = await res.text().catch(() => '');
  let data: (T & { error_message?: string; description?: string; code?: string; cloudflare_error?: boolean; error_code?: number }) | null = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  let errorText = '';
  if (!res.ok) {
    if (data?.cloudflare_error && data?.error_code === 1010) {
      errorText = 'Akses ditolak Cloudflare (1010). Pastikan IP server diizinkan atau periksa Kunci API Exness Anda.';
    } else if (data?.error_message || data?.description) {
      errorText = [data.error_message, data.description].filter(Boolean).join(' — ');
    } else {
      errorText = text.slice(0, 200) || `Exness API HTTP ${res.status}`;
    }
  }

  return { ok: res.ok, status: res.status, data, errorText };
}

const METAAPI_PROVISIONING_BASE = 'https://mt-provisioning-api-v1.agiliumtrade.ai';

async function metaApiFetchJson(
  url: string,
  masterToken: string,
  options: RequestInit = {},
  timeoutMs = 8000
) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...options,
      headers: {
        'auth-token': masterToken,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(options.headers || {}),
      },
      signal: controller.signal,
    });
    const text = await res.text().catch(() => '');
    let data: Record<string, unknown> | Array<Record<string, unknown>> | null = null;
    try {
      data = text ? JSON.parse(text) : null;
    } catch {
      data = null;
    }
    return { ok: res.ok, status: res.status, text, data };
  } finally {
    clearTimeout(timer);
  }
}

// Endpoint: Dual-Mode Exness Connect (Easy MT5 Cloud SaaS via MetaApi OR Official Exness Ed25519 API)
app.post('/api/exness/connect', async (req, res) => {
  const {
    sessionKey,
    connectionMethod,
    accountLogin,
    mt5Password,
    serverName,
    accountType,
    apiKey,
    privateKey,
    gatewayUrl,
  } = req.body || {};

  const resolvedMethod: 'metaapi' | 'exness_api' =
    connectionMethod === 'exness_api' || (apiKey && privateKey) ? 'exness_api' : 'metaapi';

  const cleanAccountId = String(accountLogin || '').trim().replace(/^#/, '');

  if (resolvedMethod === 'metaapi') {
    const masterToken = process.env.METAAPI_MASTER_TOKEN?.trim();
    const cleanPassword = String(mt5Password || '').trim();
    const cleanServer = String(serverName || '').trim();

    if (!sessionKey || !cleanAccountId || !cleanServer) {
      return res.status(400).json({
        connected: false,
        error: 'Harap lengkapi ID Login MT5 dan Nama Server Exness.',
      });
    }

    if (!cleanServer.toLowerCase().includes('exness')) {
      return res.status(400).json({
        connected: false,
        error: 'Platform ini khusus broker Exness. Gunakan server resmi seperti Exness-MT5Real10 atau Exness-MT5Trial.',
      });
    }

    if (!masterToken || masterToken === 'MY_METAAPI_MASTER_TOKEN') {
      return res.status(503).json({
        connected: false,
        error:
          'Layanan Login MT5 Mudah sedang tidak tersedia. Silakan gunakan tab "Exness API Resmi ($0)" atau Mode Demo.',
      });
    }

    try {
      const listRes = await metaApiFetchJson(
        `${METAAPI_PROVISIONING_BASE}/users/current/accounts`,
        masterToken
      );

      if (listRes.status === 401) {
        return res.status(503).json({
          connected: false,
          error: 'Koneksi layanan MT5 cloud sedang mengalami kendala. Silakan coba lagi atau gunakan Exness API Resmi.',
        });
      }

      if (!listRes.ok || !Array.isArray(listRes.data)) {
        return res.status(502).json({
          connected: false,
          error: `Gagal memeriksa daftar akun cloud (${listRes.status}).`,
        });
      }

      type MetaApiAcc = {
        _id?: string;
        id?: string;
        login?: string | number;
        server?: string;
        state?: string;
        connectionStatus?: string;
        region?: string;
      };

      const existing = (listRes.data as MetaApiAcc[]).find(
        (a) =>
          String(a.login || '').trim() === cleanAccountId &&
          String(a.server || '').trim().toLowerCase() === cleanServer.toLowerCase()
      );

      let metaApiAccountId = existing ? String(existing._id || existing.id || '') : '';
      let region = existing?.region || 'london';
      let accState = existing?.state || 'CREATED';

      if (!metaApiAccountId) {
        if (!cleanPassword) {
          return res.status(400).json({
            connected: false,
            error: 'Masukkan Password Trading MT5 Exness Anda untuk menghubungkan akun pertama kali.',
          });
        }

        const txId = randomUUID().replace(/-/g, '');
        const createRes = await metaApiFetchJson(
          `${METAAPI_PROVISIONING_BASE}/users/current/accounts`,
          masterToken,
          {
            method: 'POST',
            headers: { 'transaction-id': txId },
            body: JSON.stringify({
              login: cleanAccountId,
              password: cleanPassword,
              server: cleanServer,
              platform: 'mt5',
              name: `MiraTrade-Exness-${cleanAccountId}`,
              type: 'cloud-g2',
              magic: 882026,
            }),
          },
          12000
        );

        if (!createRes.ok) {
          const errMsg =
            (createRes.data as { message?: string } | null)?.message ||
            createRes.text.slice(0, 160) ||
            'Gagal mendaftarkan akun MT5 Exness ke Cloud.';
          return res.status(createRes.status >= 400 ? createRes.status : 502).json({
            connected: false,
            error: `Gagal menghubungkan akun MT5 #${cleanAccountId}: ${errMsg}`,
          });
        }

        const created = (createRes.data || {}) as { id?: string; _id?: string; state?: string };
        metaApiAccountId = String(created.id || created._id || '');
        accState = String(created.state || 'DEPLOYING');
      }

      if (!metaApiAccountId) {
        return res.status(502).json({
          connected: false,
          error: 'Cloud tidak mengembalikan ID akun untuk akun MT5 Exness tersebut.',
        });
      }

      if (accState !== 'DEPLOYED') {
        await metaApiFetchJson(
          `${METAAPI_PROVISIONING_BASE}/users/current/accounts/${encodeURIComponent(metaApiAccountId)}/deploy`,
          masterToken,
          { method: 'POST' },
          8000
        );
      }

      let connectionStatus = existing?.connectionStatus || 'DISCONNECTED';
      for (let attempt = 0; attempt < 6; attempt++) {
        const detailRes = await metaApiFetchJson(
          `${METAAPI_PROVISIONING_BASE}/users/current/accounts/${encodeURIComponent(metaApiAccountId)}`,
          masterToken
        );
        if (detailRes.ok && detailRes.data && !Array.isArray(detailRes.data)) {
          const d = detailRes.data as MetaApiAcc;
          if (d.region) region = d.region;
          if (d.state) accState = d.state;
          if (d.connectionStatus) connectionStatus = d.connectionStatus;
          if (connectionStatus === 'CONNECTED') break;
        }
        await new Promise((r) => setTimeout(r, 1200));
      }

      const clientBase = `https://mt-client-api-v1.${region}.agiliumtrade.ai`;
      const infoRes = await metaApiFetchJson(
        `${clientBase}/users/current/accounts/${encodeURIComponent(metaApiAccountId)}/account-information`,
        masterToken,
        { method: 'GET' },
        7000
      );

      if (!infoRes.ok || !infoRes.data || Array.isArray(infoRes.data)) {
        const msg =
          (infoRes.data as { message?: string } | null)?.message ||
          `Akun MT5 #${cleanAccountId} sedang sinkronisasi broker Exness (${connectionStatus}). Coba klik Hubungkan lagi dalam 10 detik.`;
        return res.status(infoRes.status === 401 ? 401 : 502).json({
          connected: false,
          error: msg,
        });
      }

      const info = infoRes.data as {
        balance?: number;
        equity?: number;
        margin?: number;
        freeMargin?: number;
        marginLevel?: number;
        currency?: string;
        leverage?: number;
      };

      const resolvedAccType: 'REAL' | 'TRIAL' =
        accountType === 'TRIAL' || cleanServer.toLowerCase().includes('trial') ? 'TRIAL' : 'REAL';
      const balance = Number(info.balance ?? 0);
      const equity = Number(info.equity ?? balance);
      const margin = Number(info.margin ?? 0);
      const freeMargin = Number(info.freeMargin ?? Math.max(0, equity - margin));
      const marginLevel = Number(info.marginLevel ?? 1000);

      exnessSessions.set(sessionKey, {
        method: 'metaapi',
        bridgeEndpoint: clientBase,
        metaApiAccountId,
        region,
        accountLogin: cleanAccountId,
        serverName: cleanServer,
        accountType: resolvedAccType,
        apiToken: masterToken,
        connectedAt: Date.now(),
        lastBalance: balance,
        lastEquity: equity,
      });

      return res.json({
        connected: true,
        connectionMethod: 'metaapi',
        accountLogin: cleanAccountId,
        metaApiAccountId,
        region,
        bridgeEndpoint: clientBase,
        serverName: cleanServer,
        accountType: resolvedAccType,
        balance,
        equity,
        margin,
        freeMargin,
        marginLevel,
        leverage: info.leverage ? `1:${info.leverage}` : '1:200',
        currency: info.currency || 'USD',
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Gagal menghubungi server MT5 Cloud.';
      return res.status(502).json({
        connected: false,
        error: `Koneksi MT5 Cloud Exness gagal: ${message}`,
      });
    }
  }

  // Method 2: Official Exness Public Trading API (Ed25519 Signed + Host Discovery)
  const cleanApiKey = String(apiKey || '').trim();
  const cleanPrivateKey = String(privateKey || '').trim();
  const rawGateway = String(gatewayUrl || process.env.EXNESS_DISCOVERY_BASE_URL || '').trim();

  if (!sessionKey || !cleanAccountId || !cleanApiKey || !cleanPrivateKey || !rawGateway) {
    return res.status(400).json({
      connected: false,
      error: 'Harap lengkapi ID Akun Exness, API Key, Private Signing Key, dan Gateway URL dari Exness Key Management.',
    });
  }

  if (!/^[1-9][0-9]*$/.test(cleanAccountId)) {
    return res.status(400).json({
      connected: false,
      error: 'ID Akun Exness harus berupa angka ID akun trading yang valid.',
    });
  }

  let normalizedGateway: string;
  let signingKey: KeyObject;
  try {
    normalizedGateway = normalizeExnessBaseUrl(rawGateway);
    signingKey = loadExnessSigningKey(cleanPrivateKey);
  } catch (err) {
    return res.status(400).json({
      connected: false,
      error: err instanceof Error ? err.message : 'Format kredensial Exness API tidak valid.',
    });
  }

  try {
    const discoveryRes = await exnessSignedFetchJson<{ access_point?: string; account_id?: string }>(
      normalizedGateway,
      `/v1/trading/access-point?account_id=${cleanAccountId}`,
      'GET',
      cleanApiKey,
      signingKey
    );

    if (!discoveryRes.ok || !discoveryRes.data?.access_point) {
      return res.status(discoveryRes.status >= 400 ? discoveryRes.status : 502).json({
        connected: false,
        error: `Host Discovery Exness gagal: ${discoveryRes.errorText || 'access_point tidak ditemukan.'}`,
      });
    }

    const accessPoint = normalizeExnessBaseUrl(discoveryRes.data.access_point);

    const accountRes = await exnessSignedFetchJson<{
      account_id?: string;
      account_name?: string;
      account_type?: string;
      is_demo?: boolean;
      settings?: {
        currency?: string;
        leverage?: string;
        trade_mode?: string;
        account_status?: string;
        execution_mode?: string;
      };
    }>(
      accessPoint,
      `/v1/configuration/accounts/${cleanAccountId}/account`,
      'GET',
      cleanApiKey,
      signingKey
    );

    if (!accountRes.ok || !accountRes.data) {
      return res.status(accountRes.status >= 400 ? accountRes.status : 502).json({
        connected: false,
        error: `Gagal membaca detail akun Exness #${cleanAccountId}: ${accountRes.errorText}`,
      });
    }

    const acc = accountRes.data;
    const settings = acc.settings || {};
    const resolvedAccountType: 'REAL' | 'TRIAL' = acc.is_demo ? 'TRIAL' : 'REAL';

    let balance = 0;
    let equity = 0;
    let usedMargin = 0;
    if (settings.trade_mode !== 'trading_disabled') {
      const snapRes = await exnessSignedFetchJson<{
        account_state?: {
          balance?: string;
          equity?: string;
          used_margin?: string;
        };
      }>(
        accessPoint,
        `/v1/trading/accounts/${cleanAccountId}/snapshot`,
        'GET',
        cleanApiKey,
        signingKey
      );
      if (snapRes.ok && snapRes.data?.account_state) {
        balance = Number(snapRes.data.account_state.balance ?? 0);
        equity = Number(snapRes.data.account_state.equity ?? balance);
        usedMargin = Number(snapRes.data.account_state.used_margin ?? 0);
      }
    }

    const freeMargin = Math.max(0, equity - usedMargin);
    const marginLevel = usedMargin > 0 ? (equity / usedMargin) * 100 : 1000;

    exnessSessions.set(sessionKey, {
      method: 'exness_api',
      gatewayUrl: normalizedGateway,
      accessPoint,
      accountId: cleanAccountId,
      accountType: resolvedAccountType,
      accountName: acc.account_name || `Exness #${cleanAccountId}`,
      apiKey: cleanApiKey,
      privateKey: signingKey,
      connectedAt: Date.now(),
      lastBalance: balance,
      lastEquity: equity,
      instrumentConditions: new Map(),
    });

    return res.json({
      connected: true,
      connectionMethod: 'exness_api',
      accountLogin: cleanAccountId,
      accountName: acc.account_name || `Exness ${acc.account_type || ''}`.trim(),
      accountType: resolvedAccountType,
      accessPoint,
      gatewayUrl: normalizedGateway,
      bridgeEndpoint: normalizedGateway,
      serverName: 'Exness-Official-API',
      balance,
      equity,
      margin: usedMargin,
      freeMargin,
      marginLevel,
      leverage: settings.leverage || '1:200',
      currency: settings.currency || 'USD',
      tradeMode: settings.trade_mode || 'enabled',
      executionMode: settings.execution_mode || 'market',
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Gagal terhubung ke Official Exness API.';
    return res.status(502).json({
      connected: false,
      error: `Koneksi Exness API gagal: ${message}`,
    });
  }
});

// Endpoint: Auto-Deploy / Undeploy lifecycle for MetaApi MT5 containers (skipped for direct Exness API)
app.post('/api/exness/lifecycle', async (req, res) => {
  const { sessionKey, action } = req.body || {};
  const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
  if (!session || !['deploy', 'undeploy'].includes(action)) {
    return res.json({ ok: false });
  }
  if (session.method !== 'metaapi') {
    return res.json({ ok: true, skipped: true });
  }

  const lifecycleRes = await metaApiFetchJson(
    `${METAAPI_PROVISIONING_BASE}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/${action}`,
    session.apiToken,
    { method: 'POST' },
    6000
  ).catch(() => null);

  return res.json({ ok: Boolean(lifecycleRes?.ok), action });
});

// Endpoint: Refresh live Exness account snapshot (works for BOTH Official Exness API & MetaApi MT5)
app.get('/api/exness/snapshot', async (req, res) => {
  const sessionKey = String(req.query.sessionKey || '');
  const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
  if (!session) {
    return res.status(401).json({ connected: false, error: 'Sesi Exness belum aktif.' });
  }

  try {
    if (session.method === 'metaapi') {
      const infoRes = await metaApiFetchJson(
        `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/account-information`,
        session.apiToken,
        { method: 'GET' },
        7000
      );
      if (!infoRes.ok || !infoRes.data || Array.isArray(infoRes.data)) {
        return res.status(502).json({ connected: true, error: 'Gagal membaca snapshot MT5 Cloud.' });
      }
      const info = infoRes.data as {
        balance?: number;
        equity?: number;
        margin?: number;
        freeMargin?: number;
        marginLevel?: number;
      };
      const balance = Number(info.balance ?? session.lastBalance);
      const equity = Number(info.equity ?? balance);
      const margin = Number(info.margin ?? 0);
      const freeMargin = Number(info.freeMargin ?? Math.max(0, equity - margin));
      const marginLevel = Number(info.marginLevel ?? 1000);
      session.lastBalance = balance;
      session.lastEquity = equity;
      return res.json({ connected: true, balance, equity, margin, freeMargin, marginLevel });
    }

    const snapRes = await exnessSignedFetchJson<{
      account_state?: { balance?: string; equity?: string; used_margin?: string };
      positions?: Array<Record<string, unknown>>;
      orders?: Array<Record<string, unknown>>;
    }>(
      session.accessPoint,
      `/v1/trading/accounts/${session.accountId}/snapshot`,
      'GET',
      session.apiKey,
      session.privateKey
    );

    if (!snapRes.ok || !snapRes.data?.account_state) {
      return res.status(snapRes.status >= 400 ? snapRes.status : 502).json({
        connected: true,
        error: snapRes.errorText || 'Gagal membaca snapshot Exness API.',
      });
    }

    const balance = Number(snapRes.data.account_state.balance ?? session.lastBalance);
    const equity = Number(snapRes.data.account_state.equity ?? balance);
    const usedMargin = Number(snapRes.data.account_state.used_margin ?? 0);
    const freeMargin = Math.max(0, equity - usedMargin);
    const marginLevel = usedMargin > 0 ? (equity / usedMargin) * 100 : 1000;

    session.lastBalance = balance;
    session.lastEquity = equity;

    return res.json({
      connected: true,
      balance,
      equity,
      margin: usedMargin,
      freeMargin,
      marginLevel,
      positionsCount: Array.isArray(snapRes.data.positions) ? snapRes.data.positions.length : 0,
      ordersCount: Array.isArray(snapRes.data.orders) ? snapRes.data.orders.length : 0,
    });
  } catch (err) {
    return res.status(502).json({
      connected: true,
      error: err instanceof Error ? err.message : 'Snapshot Exness gagal',
    });
  }
});

// Endpoint: Exness Pre-Trade Risk Guard & Dual-Mode Order Proxy
app.post('/api/exness/order', async (req, res) => {
  const { sessionKey, symbol, side, volumeLot, price, takeProfit, stopLoss, riskState } = req.body || {};

  if (riskState?.isLocked) {
    return res.status(403).json({
      executed: false,
      blockedBy: riskState.reasonCode,
      error: `Blocked by Smart Protection (${riskState.reasonCode})`,
    });
  }

  if (typeof volumeLot !== 'number' || volumeLot <= 0 || volumeLot > 10) {
    return res.status(400).json({ executed: false, error: 'Order lot volume out of safe range (0.01 - 10.0).' });
  }

  const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
  if (!session) {
    return res.status(401).json({
      executed: false,
      error: 'Sesi Exness belum aktif di server. Hubungkan akun Exness Anda terlebih dahulu.',
    });
  }

  const cleanInstrument = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleanInstrument) {
    return res.status(400).json({ executed: false, error: 'Instrumen order tidak valid.' });
  }

  try {
    if (session.method === 'metaapi') {
      const targetUrl = `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/trade`;
      const tradeRes = await metaApiFetchJson(
        targetUrl,
        session.apiToken,
        {
          method: 'POST',
          body: JSON.stringify({
            actionType: side === 'SELL' ? 'ORDER_TYPE_SELL' : 'ORDER_TYPE_BUY',
            symbol: cleanInstrument,
            volume: volumeLot,
            takeProfit,
            stopLoss,
            comment: 'MiraTrade-AI',
          }),
        },
        7000
      );

      if (!tradeRes.ok) {
        const msg =
          (tradeRes.data as { message?: string } | null)?.message || 'Order MT5 Exness ditolak';
        return res.status(tradeRes.status >= 400 ? tradeRes.status : 502).json({
          executed: false,
          error: msg,
        });
      }

      const orderId =
        (tradeRes.data as { orderId?: string } | null)?.orderId || `EX-${Date.now()}`;
      return res.json({ executed: true, orderId, payload: tradeRes.data });
    }

    // Official Exness API route
    let cond = session.instrumentConditions.get(cleanInstrument);
    if (!cond) {
      const condRes = await exnessSignedFetchJson<{
        point_digits?: number;
        exec_mode?: 'instant' | 'market';
        volume_min?: string;
        volume_max?: string;
        volume_step?: string;
      }>(
        session.accessPoint,
        `/v1/configuration/accounts/${session.accountId}/instruments/${encodeURIComponent(cleanInstrument)}/conditions`,
        'GET',
        session.apiKey,
        session.privateKey
      );
      if (condRes.ok && condRes.data) {
        cond = {
          pointDigits: Number.isFinite(Number(condRes.data.point_digits))
            ? Number(condRes.data.point_digits)
            : getServerSymbolMeta(cleanInstrument).decimals,
          execMode: condRes.data.exec_mode === 'instant' ? 'instant' : 'market',
          volumeMin: Number(condRes.data.volume_min ?? 0.01) || 0.01,
          volumeMax: Number(condRes.data.volume_max ?? 100) || 100,
          volumeStep: Number(condRes.data.volume_step ?? 0.01) || 0.01,
        };
        session.instrumentConditions.set(cleanInstrument, cond);
      } else {
        cond = {
          pointDigits: getServerSymbolMeta(cleanInstrument).decimals,
          execMode: 'market',
          volumeMin: 0.01,
          volumeMax: 100,
          volumeStep: 0.01,
        };
      }
    }

    const clampedVol = Math.min(cond.volumeMax, Math.max(cond.volumeMin, volumeLot));
    const steppedVol = Math.round(clampedVol / cond.volumeStep) * cond.volumeStep;
    const bodyPayload: Record<string, string> = {
      instrument: cleanInstrument,
      side: side === 'SELL' ? 'sell' : 'buy',
      volume: steppedVol.toFixed(2),
      comment: 'MiraTrade-AI',
    };

    if (cond.execMode === 'instant' && typeof price === 'number' && Number.isFinite(price)) {
      bodyPayload.price = price.toFixed(cond.pointDigits);
      bodyPayload.deviation = '30';
    }
    if (typeof takeProfit === 'number' && Number.isFinite(takeProfit) && takeProfit > 0) {
      bodyPayload.take_profit_price = takeProfit.toFixed(cond.pointDigits);
    }
    if (typeof stopLoss === 'number' && Number.isFinite(stopLoss) && stopLoss > 0) {
      bodyPayload.stop_loss_price = stopLoss.toFixed(cond.pointDigits);
    }

    const idempotencyKey = `mira-${randomUUID()}`;
    const tradeRes = await exnessSignedFetchJson<{
      operation_id?: string;
      client_request_id?: string;
      status?: string;
    }>(
      session.accessPoint,
      `/v1/trading/accounts/${session.accountId}/positions`,
      'POST',
      session.apiKey,
      session.privateKey,
      bodyPayload,
      idempotencyKey,
      9000
    );

    if (!tradeRes.ok) {
      return res.status(tradeRes.status >= 400 ? tradeRes.status : 502).json({
        executed: false,
        error: tradeRes.errorText || 'Order ditolak oleh Exness API.',
      });
    }

    return res.json({
      executed: true,
      orderId: tradeRes.data?.operation_id || idempotencyKey,
      clientRequestId: tradeRes.data?.client_request_id || idempotencyKey,
      status: tradeRes.data?.status || 'accepted',
      payload: tradeRes.data,
    });
  } catch (err) {
    return res.status(502).json({
      executed: false,
      error: err instanceof Error ? err.message : 'Exness order request failed',
    });
  }
});

// Endpoint: Close Position (Official Exness API & MetaApi)
app.post('/api/exness/close', async (req, res) => {
  const { sessionKey, positionId } = req.body || {};
  const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
  const cleanPosId = String(positionId || '').trim();
  if (!session || !/^[1-9][0-9]*$/.test(cleanPosId)) {
    return res.json({ closed: false });
  }

  try {
    if (session.method === 'metaapi') {
      const closeRes = await metaApiFetchJson(
        `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/trade`,
        session.apiToken,
        {
          method: 'POST',
          body: JSON.stringify({
            actionType: 'POSITION_CLOSE_ID',
            positionId: cleanPosId,
          }),
        },
        7000
      );
      return res.json({ closed: closeRes.ok, payload: closeRes.data });
    }

    const closeRes = await exnessSignedFetchJson(
      session.accessPoint,
      `/v1/trading/accounts/${session.accountId}/positions/${cleanPosId}`,
      'DELETE',
      session.apiKey,
      session.privateKey,
      undefined,
      `close-${randomUUID()}`,
      8000
    );
    return res.json({ closed: closeRes.ok, payload: closeRes.data });
  } catch {
    return res.json({ closed: false });
  }
});

app.post('/api/exness/disconnect', async (req, res) => {
  const { sessionKey } = req.body || {};
  const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
  if (session?.method === 'metaapi') {
    await metaApiFetchJson(
      `${METAAPI_PROVISIONING_BASE}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/undeploy`,
      session.apiToken,
      { method: 'POST' },
      5000
    ).catch(() => null);
  }
  if (sessionKey) exnessSessions.delete(sessionKey);
  res.json({ disconnected: true });
});

function resolvePublicBaseUrl(req: express.Request): string {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const isLocalHost = !host || /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(host);
  if (!isLocalHost) {
    return `${proto}://${host}`.replace(/\/$/, '');
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) return appUrl.replace(/\/$/, '');
  return host ? `${proto}://${host}`.replace(/\/$/, '') : '';
}

// Endpoint: Fintar Payment Gateway Status (Non-secret configuration check)
app.get('/api/billing/fintar/config', (req, res) => {
  const apiKey = getFintarApiKey();
  const webhookSecret = getFintarWebhookSecret();
  const baseUrl = resolvePublicBaseUrl(req);

  res.json({
    configured: Boolean(apiKey),
    mode: apiKey ? 'live' : 'unconfigured',
    webhookConfigured: Boolean(webhookSecret),
    webhookUrl: baseUrl ? `${baseUrl}/api/billing/fintar/webhook` : '/api/billing/fintar/webhook',
  });
});

// Endpoint: Create Fintar Subscription Payment Request (Server-verified user & pricing)
app.post('/api/billing/fintar/checkout', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'Authentication required. Please sign in with Google first.' });
  }

  const rawPlan = String(req.body?.planId || '').toUpperCase();
  const rawCycle = String(req.body?.billingCycle || '').toUpperCase();
  if (rawPlan !== 'BASIC' && rawPlan !== 'ADVANCED' && rawPlan !== 'PRO') {
    return res.status(400).json({ error: 'Invalid subscription plan' });
  }
  if (rawCycle !== '1M' && rawCycle !== '12M') {
    return res.status(400).json({ error: 'Invalid billing cycle' });
  }

  const planId = rawPlan as 'BASIC' | 'ADVANCED' | 'PRO';
  const billingCycle = rawCycle as '1M' | '12M';
  const amountIdr = PLAN_BILLING_PRICING[planId][billingCycle];

  if (amountIdr <= 0) {
    return res.status(400).json({ error: 'Selected plan does not require payment' });
  }

  const apiKey = getFintarApiKey();
  if (!apiKey) {
    return res.status(503).json({
      error: 'FINTAR_NOT_CONFIGURED',
      message: 'Layanan pembayaran sedang tidak tersedia sementara.',
    });
  }

  const uidTag = computeUidTag(caller.uid);
  const externalId = `MIRA-${uidTag}-${planId}-${billingCycle}-${Date.now().toString(36).toUpperCase()}`;

  // Build safe return_url matching current host or APP_URL
  const safeBase = resolvePublicBaseUrl(req);
  const returnUrl = safeBase ? `${safeBase}/?fintar_ext=${encodeURIComponent(externalId)}` : undefined;

  const planTitle =
    planId === 'PRO' ? 'Pro Plan' : planId === 'ADVANCED' ? 'Advanced Plan' : 'Basic Plan';
  const cycleTitle = billingCycle === '12M' ? '12 Bulan' : '1 Bulan';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const fintarRes = await fetch(`${FINTAR_API_BASE}/transactions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Idempotency-Key': `miratrade-${externalId}`,
      },
      body: JSON.stringify({
        order_items: [
          {
            name: `MiraTrade AI ${planTitle} (${cycleTitle})`,
            price: amountIdr,
            quantity: 1,
          },
        ],
        description: `Langganan MiraTrade AI ${planTitle} - ${cycleTitle}`,
        external_id: externalId,
        ...(returnUrl ? { return_url: returnUrl } : {}),
        customer: {
          name: caller.displayName.slice(0, 80),
          email: caller.email.slice(0, 120),
        },
      }),
    });
    clearTimeout(timer);

    const payload = (await fintarRes.json().catch(() => null)) as {
      id?: string;
      status?: string;
      checkout_url?: string;
      amount?: number;
      message?: string;
      error?: string;
      data?: {
        id?: string;
        status?: string;
        checkout_url?: string;
        amount?: number;
      };
    } | null;

    if (!fintarRes.ok || !payload) {
      return res.status(502).json({
        error: 'FINTAR_UPSTREAM_ERROR',
        message: payload?.message || payload?.error || `Fintar API HTTP ${fintarRes.status}`,
      });
    }

    const txData = payload.data && typeof payload.data === 'object' ? payload.data : payload;
    const transactionId = String(txData.id || '').trim();
    const checkoutUrl = String(txData.checkout_url || '').trim();

    if (!transactionId || !checkoutUrl || !/^https:\/\//i.test(checkoutUrl)) {
      return res.status(502).json({
        error: 'FINTAR_INVALID_RESPONSE',
        message: 'Fintar tidak mengembalikan ID transaksi atau checkout_url yang valid.',
      });
    }

    const nowMs = Date.now();
    const record: FintarInvoiceRecord = {
      transactionId,
      externalId,
      uid: caller.uid,
      uidTag,
      planId,
      billingCycle,
      amountIdr,
      status: mapFintarStatus(txData.status),
      checkoutUrl,
      createdAtMs: nowMs,
    };
    fintarInvoices.set(transactionId, record);
    fintarExternalIndex.set(externalId, transactionId);

    return res.status(201).json({
      transactionId,
      externalId,
      planId,
      billingCycle,
      amountIdr,
      checkoutUrl,
      status: record.status,
      createdAtMs: nowMs,
    });
  } catch (err) {
    clearTimeout(timer);
    return res.status(502).json({
      error: 'FINTAR_NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Gagal menghubungi server Fintar.id.',
    });
  }
});

// Endpoint: Verify Fintar Payment Status (Webhook cache + live Fintar GET fallback)
app.get('/api/billing/fintar/status/:transactionId', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const transactionId = String(req.params.transactionId || '').trim();
  if (!/^[a-zA-Z0-9_-]{4,128}$/.test(transactionId)) {
    return res.status(400).json({ error: 'Invalid transactionId' });
  }

  let record = fintarInvoices.get(transactionId);
  if (record && record.uid !== caller.uid) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const apiKey = getFintarApiKey();
  if ((!record || record.status === 'PENDING') && apiKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const fintarRes = await fetch(
        `${FINTAR_API_BASE}/transactions/${encodeURIComponent(transactionId)}`,
        {
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json',
          },
        }
      );
      clearTimeout(timer);

      if (fintarRes.ok) {
        const raw = (await fintarRes.json().catch(() => null)) as Record<string, unknown> | null;
        const tx =
          raw && raw.data && typeof raw.data === 'object'
            ? (raw.data as Record<string, unknown>)
            : raw || {};

        const extId = String(tx.external_id || record?.externalId || '').trim();
        const callerUidTag = computeUidTag(caller.uid);

        if (!record) {
          // Verify ownership across server restarts using external_id MIRA-<uidTag>-<plan>-<cycle>-...
          const parts = extId.split('-');
          if (parts.length < 5 || parts[0] !== 'MIRA' || parts[1] !== callerUidTag) {
            return res.status(403).json({ error: 'Transaction does not belong to current user' });
          }
          const parsedPlan = parts[2] as 'BASIC' | 'ADVANCED' | 'PRO';
          const parsedCycle = parts[3] as '1M' | '12M';
          if (!PLAN_BILLING_PRICING[parsedPlan] || (parsedCycle !== '1M' && parsedCycle !== '12M')) {
            return res.status(400).json({ error: 'Unrecognized external reference' });
          }
          record = {
            transactionId,
            externalId: extId,
            uid: caller.uid,
            uidTag: callerUidTag,
            planId: parsedPlan,
            billingCycle: parsedCycle,
            amountIdr: PLAN_BILLING_PRICING[parsedPlan][parsedCycle],
            status: 'PENDING',
            checkoutUrl: String(tx.checkout_url || ''),
            createdAtMs: Date.now(),
          };
          fintarInvoices.set(transactionId, record);
          if (extId) fintarExternalIndex.set(extId, transactionId);
        }

        const liveStatus = mapFintarStatus(tx.status);
        const txAmount = Number(tx.amount ?? record.amountIdr);
        if (liveStatus === 'PAID' && Number.isFinite(txAmount) && txAmount >= record.amountIdr) {
          const paidAtMs = Date.now();
          record.status = 'PAID';
          record.paidAtMs = record.paidAtMs || paidAtMs;
          record.activeUntilMs =
            record.activeUntilMs || computeActiveUntilMs(record.billingCycle, record.paidAtMs);
          fintarInvoices.set(transactionId, record);
        } else if (liveStatus !== 'PENDING' && record.status !== 'PAID') {
          record.status = liveStatus;
          fintarInvoices.set(transactionId, record);
        }
      }
    } catch {
      clearTimeout(timer);
    }
  }

  if (!record) {
    return res.status(404).json({ error: 'Transaction not found' });
  }

  return res.json({
    transactionId: record.transactionId,
    externalId: record.externalId,
    planId: record.planId,
    billingCycle: record.billingCycle,
    amountIdr: record.amountIdr,
    status: record.status,
    paid: record.status === 'PAID',
    checkoutUrl: record.checkoutUrl,
    paidAtMs: record.paidAtMs ?? null,
    activeUntilMs: record.activeUntilMs ?? null,
  });
});

async function startServer() {
  const httpServer = createServer(app);
  const distPath = path.join(__dirname, 'dist');
  const publicPath = path.join(__dirname, 'public');

  if (process.env.NODE_ENV !== 'production') {
    app.get('/sw.js', (_req, res, next) => {
      const publicSw = path.join(publicPath, 'sw.js');
      if (!fs.existsSync(publicSw)) return next();
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
      return res.sendFile(publicSw);
    });

    app.get(['/manifest.json', '/manifest.webmanifest'], (_req, res, next) => {
      const publicManifest = path.join(publicPath, 'manifest.json');
      if (!fs.existsSync(publicManifest)) return next();
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      return res.sendFile(publicManifest);
    });

    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.get('/sw.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
      return res.sendFile(path.join(distPath, 'sw.js'));
    });

    app.get(['/manifest.json', '/manifest.webmanifest'], (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.sendFile(path.join(distPath, 'manifest.json'));
    });

    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MiraTrade AI server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
