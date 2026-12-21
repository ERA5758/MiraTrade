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
import webpush from 'web-push';
import { DemoEngine } from './server/demoEngine.ts';
import { rateLimit } from './server/rateLimit.ts';
import { authProxy } from './server/authProxy.ts';
import { buildBrokerJournal, type BrokerDeal } from './server/brokerJournal.ts';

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

const ADMIN_EMAIL = 'de.madjor.ryo@gmail.com';
const EXNESS_PARTNER_API_BASE = 'https://my.exnessaffiliates.com';

interface FirebaseAppletConfig {
  apiKey: string;
  projectId: string;
  firestoreDatabaseId: string;
}

function getFirebaseConfig(): FirebaseAppletConfig {
  try {
    const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) {
      return { apiKey: '', projectId: '', firestoreDatabaseId: '' };
    }
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      apiKey?: string;
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    return {
      apiKey: String(parsed.apiKey || '').trim(),
      projectId: String(parsed.projectId || '').trim(),
      firestoreDatabaseId: String(parsed.firestoreDatabaseId || '(default)').trim(),
    };
  } catch {
    return { apiKey: '', projectId: '', firestoreDatabaseId: '' };
  }
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  displayName: string;
  idToken: string;
  isAdmin: boolean;
}

async function verifyFirebaseCaller(req: express.Request): Promise<VerifiedFirebaseUser | null> {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;

  const { apiKey } = getFirebaseConfig();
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
    const email = String(user.email);
    return {
      uid: String(user.localId),
      email,
      displayName: String(user.displayName || email.split('@')[0] || 'MiraTrade User'),
      idToken,
      isAdmin: email.trim().toLowerCase() === ADMIN_EMAIL,
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

interface FirestoreReferralDoc {
  status: 'PENDING_ADMIN' | 'APPROVED' | 'REJECTED';
  exnessEmail: string;
  accountLogin: string;
  serverName: string;
  verificationMethod: 'NONE' | 'ADMIN_MANUAL';
  partnershipMatched: boolean;
  ftdVerified: boolean;
  verifiedBalanceUsd: number;
  clientUid: string;
  partnerNote: string;
  reviewedByEmail: string;
  reviewedAtMs: number;
  requestedAtMs: number;
}

async function fetchCallerReferralVerificationDocById(
  caller: VerifiedFirebaseUser,
  docId: string
): Promise<FirestoreReferralDoc | null> {
  const { projectId, firestoreDatabaseId } = getFirebaseConfig();
  if (!projectId || !firestoreDatabaseId || !docId) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/referralVerifications/${encodeURIComponent(docId)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${caller.idToken}`,
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const raw = (await res.json()) as {
      fields?: Record<
        string,
        { stringValue?: string; booleanValue?: boolean; integerValue?: string; doubleValue?: number }
      >;
    };
    const f = raw.fields;
    if (!f) return null;
    const statusRaw = String(f.status?.stringValue || 'PENDING_ADMIN');
    const status: FirestoreReferralDoc['status'] =
      statusRaw === 'APPROVED' || statusRaw === 'REJECTED' ? statusRaw : 'PENDING_ADMIN';
    return {
      status,
      exnessEmail: String(f.exnessEmail?.stringValue || ''),
      accountLogin: String(f.accountLogin?.stringValue || ''),
      serverName: String(f.serverName?.stringValue || ''),
      verificationMethod:
        f.verificationMethod?.stringValue === 'ADMIN_MANUAL' ? 'ADMIN_MANUAL' : 'NONE',
      partnershipMatched: Boolean(f.partnershipMatched?.booleanValue),
      ftdVerified: Boolean(f.ftdVerified?.booleanValue),
      verifiedBalanceUsd: Number(
        f.verifiedBalanceUsd?.doubleValue ?? f.verifiedBalanceUsd?.integerValue ?? 0
      ),
      clientUid: String(f.clientUid?.stringValue || ''),
      partnerNote: String(f.partnerNote?.stringValue || ''),
      reviewedByEmail: String(f.reviewedByEmail?.stringValue || ''),
      reviewedAtMs: Number(f.reviewedAtMs?.integerValue ?? 0),
      requestedAtMs: Number(f.requestedAtMs?.integerValue ?? 0),
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function fetchCallerReferralVerificationDoc(
  caller: VerifiedFirebaseUser
): Promise<FirestoreReferralDoc | null> {
  return fetchCallerReferralVerificationDocById(caller, caller.uid);
}

interface PartnerJwtCache {
  token: string;
  obtainedAtMs: number;
}
let partnerJwtCache: PartnerJwtCache | null = null;

interface ReferralVerifiedCacheEntry {
  uid: string;
  accountLogin: string;
  exnessEmail: string;
  clientUid: string;
  method: 'PARTNERSHIP_API' | 'ADMIN_MANUAL';
  verifiedBalanceUsd: number;
  verifiedAtMs: number;
}
const referralVerifiedCache = new Map<string, ReferralVerifiedCacheEntry>();

function getReferralCacheKey(uid: string, accountLogin?: string): string {
  const cleanLogin = String(accountLogin || '').trim().replace(/^#/, '');
  return `${uid}:${cleanLogin || 'primary'}`;
}

async function resolveAccountVerificationPolicy(
  caller: VerifiedFirebaseUser,
  rawAccountId: string,
  requestedAdditional = false
): Promise<{
  cleanAccountId: string;
  isAdditionalAccount: boolean;
  primaryDoc: FirestoreReferralDoc | null;
  perAccountDoc: FirestoreReferralDoc | null;
  isManualApprovedAccount: boolean;
}> {
  const cleanAccountId = String(rawAccountId || '').trim().replace(/^#/, '');
  const hasValidLogin = /^[1-9][0-9]*$/.test(cleanAccountId);
  const perAccountDocId = hasValidLogin ? `${caller.uid}_acc_${cleanAccountId}` : '';

  const [primaryDoc, perAccountDoc] = await Promise.all([
    fetchCallerReferralVerificationDocById(caller, caller.uid),
    perAccountDocId
      ? fetchCallerReferralVerificationDocById(caller, perAccountDocId)
      : Promise.resolve(null),
  ]);

  const primaryKnownLogin =
    primaryDoc?.accountLogin && /^[1-9][0-9]*$/.test(primaryDoc.accountLogin)
      ? primaryDoc.accountLogin
      : '';

  let hasOtherActiveSession = false;
  const sessionKeys = exnessSessionKeysByUid.get(caller.uid);
  if (sessionKeys && sessionKeys.size > 0) {
    for (const k of sessionKeys) {
      const s = exnessSessions.get(k);
      if (!s) continue;
      const sLogin = getExnessSessionAccountId(s);
      if (sLogin && cleanAccountId && sLogin !== cleanAccountId) {
        hasOtherActiveSession = true;
        break;
      }
    }
  }

  const isAdditionalAccount =
    !caller.isAdmin &&
    Boolean(
      requestedAdditional ||
        perAccountDoc ||
        (primaryKnownLogin && hasValidLogin && primaryKnownLogin !== cleanAccountId) ||
        hasOtherActiveSession
    );

  const isManualApprovedAccount = isAdditionalAccount
    ? Boolean(
        hasValidLogin &&
          perAccountDoc?.status === 'APPROVED' &&
          perAccountDoc.verificationMethod === 'ADMIN_MANUAL' &&
          perAccountDoc.accountLogin === cleanAccountId
      )
    : Boolean(
        primaryDoc?.status === 'APPROVED' &&
          (!hasValidLogin || primaryDoc.accountLogin === cleanAccountId)
      );

  return {
    cleanAccountId,
    isAdditionalAccount,
    primaryDoc,
    perAccountDoc,
    isManualApprovedAccount,
  };
}

function isExnessPartnershipConfigured(): boolean {
  const staticToken = (process.env.EXNESS_PARTNER_TOKEN || '').trim();
  const login = (process.env.EXNESS_PARTNER_LOGIN || '').trim();
  const password = (process.env.EXNESS_PARTNER_PASSWORD || '').trim();
  return Boolean(staticToken || (login && password));
}

async function getExnessPartnerJwt(forceRefresh = false): Promise<string> {
  const login = (process.env.EXNESS_PARTNER_LOGIN || '').trim();
  const password = (process.env.EXNESS_PARTNER_PASSWORD || '').trim();
  const staticToken = (process.env.EXNESS_PARTNER_TOKEN || '').trim();

  if (login && password) {
    const now = Date.now();
    if (!forceRefresh && partnerJwtCache && now - partnerJwtCache.obtainedAtMs < 12 * 60_000) {
      return partnerJwtCache.token;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${EXNESS_PARTNER_API_BASE}/api/v2/auth/`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'MiraTradeAI/1.0',
        },
        body: JSON.stringify({ login, password }),
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as { token?: string } | null;
        if (json?.token) {
          partnerJwtCache = { token: String(json.token), obtainedAtMs: Date.now() };
          return partnerJwtCache.token;
        }
      }
    } catch {
      clearTimeout(timer);
    }
  }

  return staticToken;
}

async function partnerApiFetch<T = Record<string, unknown>>(
  apiPath: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const exec = async (forceRefresh: boolean) => {
    const jwt = await getExnessPartnerJwt(forceRefresh);
    if (!jwt) return { ok: false, status: 503, data: null };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${EXNESS_PARTNER_API_BASE}${apiPath}`, {
        ...options,
        signal: controller.signal,
        headers: {
          Authorization: `JWT ${jwt}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'MiraTradeAI/1.0',
          ...(options.headers || {}),
        },
      });
      clearTimeout(timer);
      const data = (await res.json().catch(() => null)) as T | null;
      return { ok: res.ok, status: res.status, data };
    } catch {
      clearTimeout(timer);
      return { ok: false, status: 502, data: null };
    }
  };

  let result = await exec(false);
  if (result.status === 401 && process.env.EXNESS_PARTNER_LOGIN && process.env.EXNESS_PARTNER_PASSWORD) {
    result = await exec(true);
  }
  return result;
}

export interface PartnerVerificationResult {
  partnershipConfigured: boolean;
  partnershipMatched: boolean;
  ftdVerified: boolean;
  balanceVerified: boolean;
  autoVerified: boolean;
  verifiedBalanceUsd: number;
  clientUid: string;
  matchedAccounts: string[];
  partnerNote: string;
  requiresAdminApproval?: boolean;
}

async function verifyExnessPartnerReferral(params: {
  exnessEmail?: string;
  accountLogin?: string;
  liveBalanceUsd?: number;
}): Promise<PartnerVerificationResult> {
  const cleanEmail = String(params.exnessEmail || '').trim().toLowerCase();
  const cleanAccount = String(params.accountLogin || '').trim().replace(/^#/, '');
  const hasValidLogin = /^[1-9][0-9]*$/.test(cleanAccount);
  const liveBalance =
    typeof params.liveBalanceUsd === 'number' && Number.isFinite(params.liveBalanceUsd)
      ? params.liveBalanceUsd
      : undefined;

  if (!isExnessPartnershipConfigured()) {
    return {
      partnershipConfigured: false,
      partnershipMatched: false,
      ftdVerified: false,
      balanceVerified: liveBalance !== undefined ? liveBalance >= 100 : false,
      autoVerified: false,
      verifiedBalanceUsd: liveBalance ?? 0,
      clientUid: '',
      matchedAccounts: [],
      partnerNote:
        'API Partnership Exness belum dikonfigurasi di server. Pengajuan akan masuk antrean verifikasi Admin.',
    };
  }

  let partnershipMatched = false;
  let clientUid = '';
  const matchedAccounts = new Set<string>();

  // Step 1: Check trading account directly in partner client accounts report
  if (hasValidLogin) {
    const accReport = await partnerApiFetch<{
      data?: Array<{
        client_uid?: string;
        client_account?: string | number;
      }>;
    }>(`/api/reports/clients/accounts/?client_account=${encodeURIComponent(cleanAccount)}`, {
      method: 'GET',
    });

    if (accReport.ok && Array.isArray(accReport.data?.data)) {
      for (const row of accReport.data.data) {
        const rowAcc = String(row.client_account || '').trim();
        if (rowAcc) matchedAccounts.add(rowAcc);
        if (rowAcc === cleanAccount && row.client_uid) {
          partnershipMatched = true;
          clientUid = String(row.client_uid).trim();
          break;
        }
      }
    }
  }

  // Step 2: Check affiliation via Exness email
  if (cleanEmail && cleanEmail.includes('@')) {
    const affRes = await partnerApiFetch<{
      affiliation?: boolean;
      accounts?: Array<string | number>;
      client_uid?: string;
    }>('/api/partner/affiliation/', {
      method: 'POST',
      body: JSON.stringify({ email: cleanEmail }),
    });

    if (affRes.ok && affRes.data) {
      if (Array.isArray(affRes.data.accounts)) {
        for (const a of affRes.data.accounts) {
          const s = String(a || '').trim();
          if (s) matchedAccounts.add(s);
        }
      }
      if (affRes.data.affiliation === true) {
        partnershipMatched = true;
        if (!clientUid && affRes.data.client_uid) {
          clientUid = String(affRes.data.client_uid).trim();
        }
      }
    }
  }

  // Step 3: Check FTD & deposit bucket via v2/reports/clients
  let ftdReceived = false;
  let depositRangeId = 0;
  let ftdRangeId = 0;
  let balanceRangeId = 0;
  let clientStatus = '';

  if (clientUid) {
    const clientRes = await partnerApiFetch<{
      data?: Array<{
        client_uid?: string;
        ftd_received?: boolean;
        client_status?: string;
        client_balance?: number;
        deposit_amount?: number;
        ftd_amount?: number;
      }>;
    }>(`/api/v2/reports/clients/?client_uid=${encodeURIComponent(clientUid)}`, {
      method: 'GET',
    });

    if (clientRes.ok && Array.isArray(clientRes.data?.data) && clientRes.data.data.length > 0) {
      const row = clientRes.data.data[0];
      ftdReceived = Boolean(row.ftd_received);
      depositRangeId = Number(row.deposit_amount ?? 0);
      ftdRangeId = Number(row.ftd_amount ?? 0);
      balanceRangeId = Number(row.client_balance ?? 0);
      clientStatus = String(row.client_status || '');
    }
  }

  // Exness Partner V2 range IDs: 1=0, 2=<$50, 3=$50-$250, 4=$250-$1000, 5=$1000-$5000, 6=$5000+
  const guaranteed250Plus = depositRangeId >= 4 || ftdRangeId >= 4 || balanceRangeId >= 4;
  const ftdIn50To250Bucket = ftdReceived && (depositRangeId === 3 || ftdRangeId === 3 || balanceRangeId === 3);
  const ftdVerified = ftdReceived && (guaranteed250Plus || ftdIn50To250Bucket);

  const liveBalanceVerified = liveBalance !== undefined ? liveBalance >= 100 : false;
  const balanceVerified = liveBalance !== undefined ? liveBalanceVerified : guaranteed250Plus;
  const verifiedBalanceUsd =
    liveBalance !== undefined ? liveBalance : guaranteed250Plus ? 250 : ftdIn50To250Bucket ? 50 : 0;

  const autoVerified = partnershipMatched && ftdVerified && balanceVerified;

  let partnerNote = '';
  if (!partnershipMatched) {
    partnerNote =
      'Email atau ID Akun belum terdeteksi di daftar afiliasi Exness Partner. Jika baru daftar, sistem sinkronisasi Exness bisa membutuhkan beberapa menit atau ajukan verifikasi manual Admin.';
  } else if (!ftdVerified) {
    partnerNote = `Akun terdeteksi di referral Exness (${clientStatus || 'ACTIVE'}), namun FTD/deposit belum tercatat di laporan partner.`;
  } else if (!balanceVerified) {
    partnerNote =
      'Referral & FTD terdeteksi di rentang $50-$250. Hubungkan akun Live MT5/API dengan saldo >= $100 untuk aktivasi otomatis, atau tunggu konfirmasi manual Admin.';
  } else {
    partnerNote = `Terverifikasi otomatis via Exness Partnership API (UID: ${clientUid || 'partner'}).`;
  }

  return {
    partnershipConfigured: true,
    partnershipMatched,
    ftdVerified,
    balanceVerified,
    autoVerified,
    verifiedBalanceUsd,
    clientUid,
    matchedAccounts: Array.from(matchedAccounts).slice(0, 12),
    partnerNote,
  };
}

const app = express();

// Rate limit longgar per IP (lihat server/rateLimit.ts). Jalur non-/api
// termasuk /.well-known/assetlinks.json bebas limit agar verifikasi TWA
// tidak terblokir; webhook Fintar juga bebas (dilindungi HMAC).
app.use(rateLimit);

// Proxy helper login Firebase (lihat server/authProxy.ts): meneruskan
// /__/auth/* ke <project>.firebaseapp.com secara transparan supaya
// authDomain bisa memakai miratrade.biz.id. Harus sebelum express.json
// agar body POST helper diteruskan apa adanya. Selama authDomain masih
// domain lama, jalur ini tidak dipakai alur login berjalan.
app.use(authProxy);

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

const PORT = Number(process.env.PORT) || 3000;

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
      uid?: string;
      isAdmin?: boolean;
      exnessEmail?: string;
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
      uid?: string;
      isAdmin?: boolean;
      exnessEmail?: string;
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
      resolvedSymbols?: Map<string, string>;
      symbolsLoaded?: boolean;
      brokerSpecCache?: Map<string, BrokerSymbolSpec>;
      brokerPriceCache?: Map<string, { quote: BrokerQuote; fetchedAt: number }>;
      brokerCandleCache?: Map<string, { candles: ServerCandle[]; fetchedAt: number }>;
    };

const exnessSessions = new Map<string, ExnessSession>();
const exnessSessionsByUid = new Map<string, string>();
const exnessSessionKeysByUid = new Map<string, Set<string>>();

// ---------------------------------------------------------------------------
// Web Push: order-close notifications that arrive even when the app is closed.
// Subscriptions live in server memory (same lifetime as the broker sessions
// below); the client re-registers on every app open while the notification
// toggle is on, so a server restart self-heals on next open.
// Requires env: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
// ---------------------------------------------------------------------------

interface PushSubscriptionRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  recordedAtMs?: number;
}

const pushSubscriptionsByUid = new Map<string, Map<string, PushSubscriptionRecord>>();
// Endpoints explicitly expired/unsubscribed in this process, so the
// merge-on-save persistence does not resurrect them from disk.
const removedPushEndpoints = new Set<string>();

interface StoredVapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
  createdAtMs: number;
}

let cachedAutoVapid: StoredVapidKeys | null = null;

function getVapidKeysFilePath(): string {
  const baseDir =
    (process.env.DEMO_ENGINE_DATA_DIR || '').trim() ||
    (process.env.RAILWAY_VOLUME_MOUNT_PATH || '').trim() ||
    path.join(__dirname, 'data');
  return path.join(baseDir, 'vapid-keys.json');
}

function resolveVapidSubject(): string {
  const explicit = (process.env.VAPID_SUBJECT || '').trim();
  if (explicit) return explicit;
  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl.startsWith('https://')) return appUrl;
  return 'https://miratrade.biz.id';
}

function getVapidConfig(): { publicKey: string; privateKey: string; subject: string; autoGenerated: boolean } | null {
  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = resolveVapidSubject();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv, subject, autoGenerated: false };
  }

  if (cachedAutoVapid?.publicKey && cachedAutoVapid?.privateKey) {
    return { ...cachedAutoVapid, subject, autoGenerated: true };
  }

  const keyFile = getVapidKeysFilePath();
  try {
    if (fs.existsSync(keyFile)) {
      const parsed = JSON.parse(fs.readFileSync(keyFile, 'utf8')) as Partial<StoredVapidKeys>;
      if (parsed.publicKey && parsed.privateKey) {
        cachedAutoVapid = {
          publicKey: String(parsed.publicKey),
          privateKey: String(parsed.privateKey),
          subject: String(parsed.subject || subject),
          createdAtMs: Number(parsed.createdAtMs || Date.now()),
        };
        return { ...cachedAutoVapid, subject, autoGenerated: true };
      }
    }
  } catch (err) {
    console.warn('[push] Failed reading persisted VAPID keys, regenerating:', (err as Error)?.message);
  }

  try {
    const generated = webpush.generateVAPIDKeys();
    const record: StoredVapidKeys = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject,
      createdAtMs: Date.now(),
    };
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    const tmpPath = `${keyFile}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, keyFile);
    cachedAutoVapid = record;
    console.log(
      `[push] Auto-generated VAPID keypair at ${keyFile}. Set VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY env vars for permanent keys across ephemeral redeploys.`
    );
    return { ...record, autoGenerated: true };
  } catch (err) {
    console.error('[push] Unable to generate VAPID keys:', (err as Error)?.message);
    return null;
  }
}

let vapidConfiguredFor = '';
function ensureVapidConfigured(): boolean {
  const cfg = getVapidConfig();
  if (!cfg) return false;
  const fingerprint = `${cfg.subject}|${cfg.publicKey}`;
  if (vapidConfiguredFor !== fingerprint) {
    webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
    vapidConfiguredFor = fingerprint;
  }
  return true;
}

interface PushSendResult {
  configured: boolean;
  registered: number;
  sent: number;
  failed: number;
  expired: number;
  lastStatusCode?: number;
  lastError?: string;
}

async function sendPushToUser(
  uid: string,
  payload: { title: string; body: string; tag?: string; url?: string }
): Promise<PushSendResult> {
  const subs = pushSubscriptionsByUid.get(uid);
  const registered = subs?.size ?? 0;
  if (!ensureVapidConfigured()) {
    return { configured: false, registered, sent: 0, failed: 0, expired: 0 };
  }
  if (!subs || subs.size === 0) {
    return { configured: true, registered: 0, sent: 0, failed: 0, expired: 0 };
  }
  const body = JSON.stringify(payload);
  let sent = 0;
  let failed = 0;
  let expired = 0;
  let lastStatusCode: number | undefined;
  let lastError: string | undefined;
  await Promise.allSettled(
    Array.from(subs.values()).map(async (sub) => {
      try {
        await webpush.sendNotification(sub, body, { TTL: 3600 });
        sent += 1;
      } catch (err) {
        const typed = err as { statusCode?: number; body?: string; message?: string };
        const statusCode = typed?.statusCode;
        lastStatusCode = statusCode;
        if (statusCode === 404 || statusCode === 410 || statusCode === 401 || statusCode === 403) {
          // 404/410: subscription gone. 401/403: VAPID key mismatch —
          // this subscription can never receive from the current keys.
          subs.delete(sub.endpoint);
          removedPushEndpoints.add(sub.endpoint);
          expired += 1;
        } else {
          failed += 1;
          const rawReason = String(typed?.body || typed?.message || 'Push send failed')
            .replace(/\s+/g, ' ')
            .slice(0, 180);
          lastError = rawReason;
          console.warn(`[push] sendNotification failed (status=${statusCode ?? 'unknown'}): ${rawReason}`);
        }
      }
    })
  );
  if (subs.size === 0) pushSubscriptionsByUid.delete(uid);
  demoEngine.savePushSubscriptions(pushSubscriptionsByUid, removedPushEndpoints);
  return { configured: true, registered, sent, failed, expired, lastStatusCode, lastError };
}

interface WatchedPosition {
  positionId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  lot: number;
  unrealizedPnl: number;
}

// Positions only (no account info), for the close watcher. Returns null when
// the broker read fails so a transient error never looks like "all closed".
async function fetchSessionPositions(session: ExnessSession): Promise<WatchedPosition[] | null> {
  try {
    if (session.method === 'metaapi') {
      const posRes = await metaApiFetchJson(
        `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/positions`,
        session.apiToken,
        { method: 'GET' },
        7000
      ).catch(() => null);
      if (!posRes || !posRes.ok || !Array.isArray(posRes.data)) return null;
      return (posRes.data as Array<Record<string, unknown>>)
        .map((p) => {
          const rawSym = String(p.symbol || 'XAUUSD');
          return {
            positionId: String(p.id || p.positionId || ''),
            symbol: canonicalizeBrokerSymbol(rawSym) || rawSym,
            side: String(p.type || '').toUpperCase().includes('SELL') ? ('SELL' as const) : ('BUY' as const),
            lot: Number(p.volume ?? 0.01),
            unrealizedPnl: Number(p.unrealizedProfit ?? p.profit ?? 0),
          };
        })
        .filter((p) => p.positionId);
    }

    const snapRes = await exnessSignedFetchJson<{
      account_state?: { balance?: string; equity?: string };
      positions?: Array<Record<string, unknown>>;
    }>(
      session.accessPoint,
      `/v1/trading/accounts/${session.accountId}/snapshot`,
      'GET',
      session.apiKey,
      session.privateKey
    );
    if (!snapRes.ok || !snapRes.data?.account_state) return null;
    const rawPositions = Array.isArray(snapRes.data.positions) ? snapRes.data.positions : [];
    return rawPositions
      .map((p) => {
        const rawSym = String(p.instrument || p.symbol || 'XAUUSD');
        return {
          positionId: String(p.position_id || p.id || ''),
          symbol: canonicalizeBrokerSymbol(rawSym) || rawSym,
          side: String(p.side || p.direction || '').toUpperCase() === 'SELL' ? ('SELL' as const) : ('BUY' as const),
          lot: Number(p.volume ?? 0.01),
          unrealizedPnl: Number(p.profit ?? p.unrealized_pnl ?? p.pnl ?? 0),
        };
      })
      .filter((p) => p.positionId);
  } catch {
    return null;
  }
}

// Last seen open positions per broker session key. First sighting is a
// baseline only; a position that disappears afterwards was closed
// (TP/SL/manual) and triggers a push to the session owner.
const watchedPositionsBySession = new Map<string, Map<string, WatchedPosition>>();
let pushWatcherRunning = false;

async function runOrderClosePushWatcher(): Promise<void> {
  if (pushWatcherRunning) return;
  if (!getVapidConfig()) return;
  pushWatcherRunning = true;
  try {
    for (const [sessionKey, session] of Array.from(exnessSessions.entries())) {
      const uid = session.uid;
      if (!uid) continue;
      // Only poll broker sessions whose owner actually enabled push.
      if (!pushSubscriptionsByUid.get(uid)?.size) {
        watchedPositionsBySession.delete(sessionKey);
        continue;
      }
      const positions = await fetchSessionPositions(session);
      if (!positions) continue;
      const current = new Map(positions.map((p) => [p.positionId, p]));
      const previous = watchedPositionsBySession.get(sessionKey);
      watchedPositionsBySession.set(sessionKey, current);
      if (!previous) continue; // baseline
      const closed = Array.from(previous.values()).filter((p) => !current.has(p.positionId));
      if (closed.length === 0) continue;
      const netPnl = closed.reduce((acc, p) => acc + p.unrealizedPnl, 0);
      const lines = closed
        .slice(0, 3)
        .map(
          (p) =>
            `${p.symbol} ${p.side} ${p.lot} lot ${p.unrealizedPnl >= 0 ? '+' : '-'}$${Math.abs(p.unrealizedPnl).toFixed(2)}`
        );
      if (closed.length > 3) lines.push(`+${closed.length - 3} order lain`);
      await sendPushToUser(uid, {
        title:
          closed.length === 1
            ? 'Order tertutup'
            : `${closed.length} order tertutup (${netPnl >= 0 ? '+' : '-'}$${Math.abs(netPnl).toFixed(2)})`,
        body: lines.join('\n'),
        tag: `miratrade-order-close-${sessionKey}-${Date.now()}`,
        url: '/',
      });
    }
    // Forget watchers for sessions that no longer exist.
    for (const key of Array.from(watchedPositionsBySession.keys())) {
      if (!exnessSessions.has(key)) watchedPositionsBySession.delete(key);
    }
  } finally {
    pushWatcherRunning = false;
  }
}

const pushWatcherTimer = setInterval(() => {
  void runOrderClosePushWatcher();
}, 30_000);
pushWatcherTimer.unref?.();

app.get('/api/push/vapid-public-key', (_req, res) => {
  const cfg = getVapidConfig();
  return res.json({ configured: Boolean(cfg), publicKey: cfg?.publicKey || '' });
});

app.post('/api/push/subscribe', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ ok: false, error: 'Masuk dengan Google terlebih dahulu.' });
  }
  const sub = req.body?.subscription as PushSubscriptionRecord | undefined;
  const endpoint = String(sub?.endpoint || '');
  const p256dh = String(sub?.keys?.p256dh || '');
  const auth = String(sub?.keys?.auth || '');
  if (!endpoint.startsWith('https://') || endpoint.length > 2048 || !p256dh || !auth) {
    return res.status(400).json({ ok: false, error: 'Subscription tidak valid.' });
  }
  let subs = pushSubscriptionsByUid.get(caller.uid);
  if (!subs) {
    subs = new Map();
    pushSubscriptionsByUid.set(caller.uid, subs);
  }
  removedPushEndpoints.delete(endpoint);
  subs.set(endpoint, { endpoint, keys: { p256dh, auth }, recordedAtMs: Date.now() });
  demoEngine.savePushSubscriptions(pushSubscriptionsByUid, removedPushEndpoints);
  return res.json({ ok: true, configured: Boolean(getVapidConfig()), registered: subs.size });
});

app.post('/api/push/test', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ ok: false, error: 'Masuk dengan Google terlebih dahulu.' });
  }
  const result = await sendPushToUser(caller.uid, {
    title: 'MiraTrade',
    body: 'Notifikasi uji berhasil — push order akan masuk seperti ini.',
    tag: 'miratrade-push-test',
    url: '/',
  });
  if (!result.configured) {
    return res.json({
      ok: false,
      ...result,
      message: 'Push belum terkonfigurasi di server (VAPID belum terpasang).',
    });
  }
  if (result.registered === 0) {
    return res.json({
      ok: false,
      ...result,
      message:
        'Belum ada perangkat terdaftar. Nyalakan toggle notifikasi order di aplikasi ini dulu, lalu coba lagi.',
    });
  }
  return res.json({
    ok: result.sent > 0,
    ...result,
    message:
      result.sent > 0
        ? `Notifikasi uji terkirim ke ${result.sent} perangkat.`
        : 'Notifikasi uji gagal terkirim ke perangkat terdaftar.',
  });
});

app.post('/api/push/unsubscribe', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ ok: false, error: 'Masuk dengan Google terlebih dahulu.' });
  }
  const endpoint = String(req.body?.endpoint || '');
  const subs = pushSubscriptionsByUid.get(caller.uid);
  if (endpoint) removedPushEndpoints.add(endpoint);
  if (subs && endpoint) {
    subs.delete(endpoint);
    if (subs.size === 0) pushSubscriptionsByUid.delete(caller.uid);
    demoEngine.savePushSubscriptions(pushSubscriptionsByUid, removedPushEndpoints);
  }
  return res.json({ ok: true });
});


function getExnessSessionAccountId(session: ExnessSession): string {
  return session.method === 'metaapi' ? session.accountLogin : session.accountId;
}

function registerExnessSession(
  key: string,
  session: ExnessSession,
  uid?: string
): void {
  exnessSessions.set(key, session);
  const ownerUid = uid || session.uid;
  if (ownerUid) {
    exnessSessionsByUid.set(ownerUid, key);
    let set = exnessSessionKeysByUid.get(ownerUid);
    if (!set) {
      set = new Set<string>();
      exnessSessionKeysByUid.set(ownerUid, set);
    }
    set.add(key);
  }
}

function unregisterExnessSession(key?: string, uid?: string): void {
  if (!key) return;
  const existing = exnessSessions.get(key);
  exnessSessions.delete(key);
  const ownerUid = uid || existing?.uid;
  if (ownerUid) {
    const set = exnessSessionKeysByUid.get(ownerUid);
    if (set) {
      set.delete(key);
      if (set.size === 0) {
        exnessSessionKeysByUid.delete(ownerUid);
        exnessSessionsByUid.delete(ownerUid);
      } else if (exnessSessionsByUid.get(ownerUid) === key) {
        const nextKey = Array.from(set)[0];
        if (nextKey) exnessSessionsByUid.set(ownerUid, nextKey);
      }
    } else if (exnessSessionsByUid.get(ownerUid) === key) {
      exnessSessionsByUid.delete(ownerUid);
    }
  }
}

function findExnessSessionForCaller(
  uid: string,
  rawSessionKey: string,
  cleanAccountId: string
): { key: string; session: ExnessSession } | null {
  if (rawSessionKey) {
    const direct = exnessSessions.get(rawSessionKey);
    if (
      direct &&
      (!direct.uid || direct.uid === uid) &&
      (!cleanAccountId || getExnessSessionAccountId(direct) === cleanAccountId)
    ) {
      return { key: rawSessionKey, session: direct };
    }
  }
  const set = exnessSessionKeysByUid.get(uid);
  if (set && set.size > 0) {
    for (const k of set) {
      const s = exnessSessions.get(k);
      if (!s) continue;
      if (cleanAccountId) {
        if (getExnessSessionAccountId(s) === cleanAccountId) {
          return { key: k, session: s };
        }
      } else {
        return { key: k, session: s };
      }
    }
  }
  if (!cleanAccountId) {
    const fallbackKey = exnessSessionsByUid.get(uid);
    if (fallbackKey) {
      const s = exnessSessions.get(fallbackKey);
      if (s && (!s.uid || s.uid === uid)) {
        return { key: fallbackKey, session: s };
      }
    }
  }
  return null;
}

function canonicalizeBrokerSymbol(rawSym: string): string {
  return String(rawSym || '')
    .trim()
    .toUpperCase()
    .replace(/(M|C|Z|PRO|RAW|\.PRO|\.RAW)$/i, '')
    .replace(/[^A-Z0-9]/g, '');
}

async function resolveMetaApiBrokerSymbol(
  session: Extract<ExnessSession, { method: 'metaapi' }>,
  requestedSymbol: string
): Promise<string> {
  const cleanReq = String(requestedSymbol || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleanReq) return cleanReq;
  if (!session.resolvedSymbols) {
    session.resolvedSymbols = new Map<string, string>();
  }
  const cached = session.resolvedSymbols.get(cleanReq);
  if (cached) return cached;

  if (!session.symbolsLoaded) {
    session.symbolsLoaded = true;
    try {
      const symRes = await metaApiFetchJson(
        `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/symbols`,
        session.apiToken,
        { method: 'GET' },
        6000
      );
      if (symRes.ok && Array.isArray(symRes.data)) {
        const rawList = (symRes.data as unknown[]).filter(
          (item): item is string => typeof item === 'string'
        );
        for (const rawSym of rawList) {
          const upper = rawSym.toUpperCase();
          if (!session.resolvedSymbols.has(upper)) {
            session.resolvedSymbols.set(upper, rawSym);
          }
          const stripped = upper.replace(/(M|C|Z)$/i, '');
          if (stripped && !session.resolvedSymbols.has(stripped)) {
            session.resolvedSymbols.set(stripped, rawSym);
          }
        }
        // Prefer exact match if broker supports un-suffixed symbol
        for (const rawSym of rawList) {
          session.resolvedSymbols.set(rawSym.toUpperCase(), rawSym);
        }
      }
    } catch {
      // ignore symbol lookup failure; fall back to cleanReq
    }
  }

  return session.resolvedSymbols.get(cleanReq) || cleanReq;
}


// ---------------------------------------------------------------------------
// Harga broker (MT5) untuk mode Real: chart, anchor grid, sinyal, dan
// order akun terhubung memakai harga simbol broker itu sendiri (mis.
// XAUUSDm) dari MetaApi, bukan feed umum aplikasi (Yahoo/Binance) yang
// bisa selisih belasan dolar dari harga Exness dan membuat order ditolak
// TRADE_RETCODE_INVALID_STOPS. Mode Demo simulasi tetap feed aplikasi.
// ---------------------------------------------------------------------------

interface BrokerSymbolSpec {
  symbol: string;
  digits: number;
  point: number;
  stopsLevel: number;
  freezeLevel: number;
  minStopDistancePrice: number;
}

interface BrokerQuote {
  symbol: string;
  brokerSymbol: string;
  bid: number;
  ask: number;
  mid: number;
  spreadPoints: number;
  timestamp: number;
  brokerTime?: string;
  source: 'broker_metaapi';
}

const BROKER_PRICE_FRESH_MS = 60_000;

function metaApiTimeframe(timeframe: string): string {
  const map: Record<string, string> = {
    M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1d',
  };
  return map[String(timeframe || 'M15').toUpperCase()] || '15m';
}

async function fetchMetaApiBrokerSpec(
  session: Extract<ExnessSession, { method: 'metaapi' }>,
  brokerSymbol: string
): Promise<BrokerSymbolSpec | null> {
  if (!session.brokerSpecCache) session.brokerSpecCache = new Map();
  const cached = session.brokerSpecCache.get(brokerSymbol);
  if (cached) return cached;
  const res = await metaApiFetchJson(
    `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/symbols/${encodeURIComponent(brokerSymbol)}/specification`,
    session.apiToken,
    { method: 'GET' },
    7000
  ).catch(() => null);
  if (!res || !res.ok || !res.data || Array.isArray(res.data)) return null;
  const d = res.data as Record<string, unknown>;
  const digits = Number(d.digits ?? 2);
  const point = Number(d.point ?? 10 ** -digits);
  const stopsLevel = Math.max(0, Number(d.stopsLevel ?? 0));
  const freezeLevel = Math.max(0, Number(d.freezeLevel ?? 0));
  const spec: BrokerSymbolSpec = {
    symbol: brokerSymbol,
    digits: Number.isFinite(digits) ? digits : 2,
    point: Number.isFinite(point) && point > 0 ? point : 0.01,
    stopsLevel: Number.isFinite(stopsLevel) ? stopsLevel : 0,
    freezeLevel: Number.isFinite(freezeLevel) ? freezeLevel : 0,
    minStopDistancePrice: (Number.isFinite(stopsLevel) ? stopsLevel : 0) * (Number.isFinite(point) && point > 0 ? point : 0.01),
  };
  session.brokerSpecCache.set(brokerSymbol, spec);
  return spec;
}

async function fetchMetaApiBrokerQuote(
  session: Extract<ExnessSession, { method: 'metaapi' }>,
  requestedSymbol: string,
  brokerSymbol: string,
  spec: BrokerSymbolSpec | null
): Promise<BrokerQuote | null> {
  if (!session.brokerPriceCache) session.brokerPriceCache = new Map();
  const cached = session.brokerPriceCache.get(brokerSymbol);
  if (cached && Date.now() - cached.fetchedAt < 2000) return cached.quote;
  const res = await metaApiFetchJson(
    `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/symbols/${encodeURIComponent(brokerSymbol)}/current-price?keepSubscription=true`,
    session.apiToken,
    { method: 'GET' },
    7000
  ).catch(() => null);
  if (!res || !res.ok || !res.data || Array.isArray(res.data)) return cached?.quote ?? null;
  const d = res.data as Record<string, unknown>;
  const bid = Number(d.bid);
  const ask = Number(d.ask);
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) {
    return cached?.quote ?? null;
  }
  // Poin aplikasi (XAUUSD 0.01), BUKAN poin spesifikasi broker
  // (XAUUSDm 3 digit = 0.001): spread 0.20 harus terbaca 20 poin,
  // bukan 200, supaya penjaga spread sama dengan yang tampil.
  const point = getServerSymbolMeta(requestedSymbol).point;
  const timeMs = d.time ? Date.parse(String(d.time)) : NaN;
  const quote: BrokerQuote = {
    symbol: requestedSymbol,
    brokerSymbol,
    bid,
    ask,
    mid: (bid + ask) / 2,
    spreadPoints: Math.max(0, Math.round((ask - bid) / point)),
    timestamp: Number.isFinite(timeMs) ? timeMs : Date.now(),
    brokerTime: typeof d.brokerTime === 'string' ? d.brokerTime : undefined,
    source: 'broker_metaapi',
  };
  session.brokerPriceCache.set(brokerSymbol, { quote, fetchedAt: Date.now() });
  return quote;
}

async function fetchMetaApiBrokerCandles(
  session: Extract<ExnessSession, { method: 'metaapi' }>,
  brokerSymbol: string,
  timeframe: string,
  limit: number
): Promise<ServerCandle[]> {
  const tf = metaApiTimeframe(timeframe);
  if (!session.brokerCandleCache) session.brokerCandleCache = new Map();
  const cacheKey = `${brokerSymbol}|${tf}|${limit}`;
  const cachedCandles = session.brokerCandleCache.get(cacheKey);
  if (cachedCandles && Date.now() - cachedCandles.fetchedAt < 20_000) {
    return cachedCandles.candles;
  }
  const res = await metaApiFetchJson(
    `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/historical-market-data/symbols/${encodeURIComponent(brokerSymbol)}/timeframes/${tf}/candles?limit=${limit}`,
    session.apiToken,
    { method: 'GET' },
    9000
  ).catch(() => null);
  if (!res || !res.ok || !Array.isArray(res.data)) return cachedCandles?.candles ?? [];
  const candles = (res.data as Array<Record<string, unknown>>)
    .map((c) => {
      const timeMs = c.time ? Date.parse(String(c.time)) : NaN;
      return {
        time: Number.isFinite(timeMs) ? Math.floor(timeMs / 1000) : 0,
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
        volume: Number(c.tickVolume ?? c.volume ?? 0),
      };
    })
    .filter(
      (c) =>
        c.time > 0 &&
        [c.open, c.high, c.low, c.close].every((v) => Number.isFinite(v) && v > 0)
    )
    .sort((a, b) => a.time - b.time);
  const sliced = candles.slice(-limit);
  if (sliced.length > 0) {
    session.brokerCandleCache.set(cacheKey, { candles: sliced, fetchedAt: Date.now() });
  }
  return sliced;
}

// Lebarkan TP/SL yang terlalu dekat ke harga broker sampai jarak minimum
// stopsLevel broker (+1 point), supaya tidak INVALID_STOPS. Nilai 0 =
// nonaktif, tidak diubah.
export function adjustStopsToBrokerMinimum(args: {
  side: 'BUY' | 'SELL';
  bid: number;
  ask: number;
  takeProfit?: number;
  stopLoss?: number;
  minStopDistancePrice: number;
  point: number;
  digits: number;
}): { takeProfit?: number; stopLoss?: number; adjusted: boolean } {
  const minDist = Math.max(0, args.minStopDistancePrice) + Math.max(0, args.point);
  let { takeProfit, stopLoss } = args;
  let adjusted = false;
  const round = (v: number) => Number(v.toFixed(args.digits));
  if (args.side === 'BUY') {
    if (takeProfit && takeProfit > 0 && takeProfit < args.ask + minDist) {
      takeProfit = round(args.ask + minDist);
      adjusted = true;
    }
    if (stopLoss && stopLoss > 0 && stopLoss > args.bid - minDist) {
      stopLoss = round(args.bid - minDist);
      adjusted = true;
    }
  } else {
    if (takeProfit && takeProfit > 0 && takeProfit > args.bid - minDist) {
      takeProfit = round(args.bid - minDist);
      adjusted = true;
    }
    if (stopLoss && stopLoss > 0 && stopLoss < args.ask + minDist) {
      stopLoss = round(args.ask + minDist);
      adjusted = true;
    }
  }
  return { takeProfit, stopLoss, adjusted };
}

function formatBrokerOrderError(rawMsg: string, accountBalance = 0): string {
  const lower = rawMsg.toLowerCase();
  if (
    lower.includes('no money') ||
    lower.includes('not enough money') ||
    lower.includes('insufficient') ||
    lower.includes('retcode_no_money')
  ) {
    return `Saldo/margin Exness tidak mencukupi ($${accountBalance.toFixed(2)}) untuk membuka posisi ini.`;
  }
  if (lower.includes('market is closed') || lower.includes('market closed')) {
    return 'Market instrumen sedang tutup (Market Closed) di broker Exness.';
  }
  if (lower.includes('trade disabled') || lower.includes('auto trading disabled')) {
    return 'Eksekusi trading dinonaktifkan pada akun Exness ini.';
  }
  if (lower.includes('unknown symbol') || lower.includes('symbol not found')) {
    return `Instrumen tidak tersedia pada tipe akun Exness ini (${rawMsg}).`;
  }
  return rawMsg || 'Order ditolak oleh broker Exness.';
}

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
  XAUUSD: { price: 3675.1, decimals: 2, point: 0.01, volPct: 0.0011, spreadPts: 18, isCrypto: false },
  XAGUSD: { price: 43.105, decimals: 3, point: 0.001, volPct: 0.0016, spreadPts: 24, isCrypto: false },
  USOIL: { price: 81.05, decimals: 2, point: 0.01, volPct: 0.0018, spreadPts: 3, isCrypto: false },
  UKOIL: { price: 88.23, decimals: 2, point: 0.01, volPct: 0.0018, spreadPts: 4, isCrypto: false },
  // Forex Majors & Crosses
  EURUSD: { price: 1.0671, decimals: 5, point: 0.00001, volPct: 0.00045, spreadPts: 8, isCrypto: false },
  GBPUSD: { price: 1.277, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 11, isCrypto: false },
  USDJPY: { price: 161.779, decimals: 3, point: 0.001, volPct: 0.0005, spreadPts: 12, isCrypto: false },
  AUDUSD: { price: 0.6462, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 10, isCrypto: false },
  USDCAD: { price: 1.4422, decimals: 5, point: 0.00001, volPct: 0.00048, spreadPts: 12, isCrypto: false },
  USDCHF: { price: 0.8693, decimals: 5, point: 0.00001, volPct: 0.00048, spreadPts: 12, isCrypto: false },
  NZDUSD: { price: 0.5349, decimals: 5, point: 0.00001, volPct: 0.0006, spreadPts: 14, isCrypto: false },
  EURJPY: { price: 172.574, decimals: 3, point: 0.001, volPct: 0.00065, spreadPts: 16, isCrypto: false },
  GBPJPY: { price: 206.629, decimals: 3, point: 0.001, volPct: 0.00075, spreadPts: 22, isCrypto: false },
  EURGBP: { price: 0.8352, decimals: 5, point: 0.00001, volPct: 0.00038, spreadPts: 11, isCrypto: false },
  AUDJPY: { price: 104.521, decimals: 3, point: 0.001, volPct: 0.0007, spreadPts: 16, isCrypto: false },
  EURAUD: { price: 1.6505, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 18, isCrypto: false },
  USDIDR: { price: 18355, decimals: 0, point: 1, volPct: 0.00035, spreadPts: 15, isCrypto: false },
  // Indices
  US30: { price: 49574.6, decimals: 1, point: 0.1, volPct: 0.0009, spreadPts: 25, isCrypto: false },
  NAS100: { price: 27826.8, decimals: 1, point: 0.1, volPct: 0.0013, spreadPts: 18, isCrypto: false },
  SPX500: { price: 7301.3, decimals: 1, point: 0.1, volPct: 0.0009, spreadPts: 6, isCrypto: false },
  GER40: { price: 25464.9, decimals: 1, point: 0.1, volPct: 0.001, spreadPts: 15, isCrypto: false },
  UK100: { price: 10684.8, decimals: 1, point: 0.1, volPct: 0.0008, spreadPts: 12, isCrypto: false },
  JP225: { price: 60482, decimals: 0, point: 1, volPct: 0.0011, spreadPts: 10, isCrypto: false },
  // Crypto (synced to live Binance prices)
  BTCUSDT: { price: 46981.12, decimals: 2, point: 0.01, volPct: 0.0022, spreadPts: 1400, isCrypto: true },
  ETHUSDT: { price: 1557.5, decimals: 2, point: 0.01, volPct: 0.0026, spreadPts: 180, isCrypto: true },
  SOLUSDT: { price: 59.84, decimals: 2, point: 0.01, volPct: 0.0032, spreadPts: 18, isCrypto: true },
  BNBUSDT: { price: 452.75, decimals: 2, point: 0.01, volPct: 0.0024, spreadPts: 40, isCrypto: true },
  XRPUSDT: { price: 0.7925, decimals: 4, point: 0.0001, volPct: 0.0035, spreadPts: 12, isCrypto: true },
  DOGEUSDT: { price: 0.0495, decimals: 5, point: 0.00001, volPct: 0.004, spreadPts: 25, isCrypto: true },
  ADAUSDT: { price: 0.1346, decimals: 4, point: 0.0001, volPct: 0.0032, spreadPts: 10, isCrypto: true },
  AVAXUSDT: { price: 6.14, decimals: 2, point: 0.01, volPct: 0.0034, spreadPts: 8, isCrypto: true },
  LINKUSDT: { price: 7.978, decimals: 3, point: 0.001, volPct: 0.003, spreadPts: 15, isCrypto: true },
  SUIUSDT: { price: 0.6084, decimals: 4, point: 0.0001, volPct: 0.0038, spreadPts: 14, isCrypto: true },
  // US Stocks
  AAPL: { price: 337.76, decimals: 2, point: 0.01, volPct: 0.0012, spreadPts: 8, isCrypto: false },
  NVDA: { price: 141.22, decimals: 2, point: 0.01, volPct: 0.0022, spreadPts: 10, isCrypto: false },
  TSLA: { price: 393.33, decimals: 2, point: 0.01, volPct: 0.0028, spreadPts: 15, isCrypto: false },
  MSFT: { price: 452.15, decimals: 2, point: 0.01, volPct: 0.0011, spreadPts: 10, isCrypto: false },
  AMZN: { price: 264.38, decimals: 2, point: 0.01, volPct: 0.0015, spreadPts: 10, isCrypto: false },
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
  M1: 60,
  M5: 300,
  M15: 900,
  M30: 1800,
  H1: 3600,
  H4: 14400,
};

type ServerAssetClass = 'CRYPTO' | 'FOREX' | 'METAL' | 'COMMODITY' | 'INDEX' | 'STOCK';
type ServerMarketReason = 'OPEN' | 'OPEN_24_7' | 'WEEKEND' | 'DAILY_BREAK' | 'AFTER_HOURS';

const serverNyFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const SERVER_WEEKDAY_IDX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getServerAssetClass(rawSymbol: string): ServerAssetClass {
  const sym = rawSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (sym === 'XAUUSD' || sym === 'XAGUSD' || sym.startsWith('XAU') || sym.startsWith('XAG')) return 'METAL';
  if (sym === 'USOIL' || sym === 'UKOIL') return 'COMMODITY';
  if (['US30', 'NAS100', 'SPX500', 'GER40', 'UK100', 'JP225'].includes(sym)) return 'INDEX';
  if (['AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN'].includes(sym)) return 'STOCK';
  if (getServerSymbolMeta(sym).isCrypto) return 'CRYPTO';
  if (/^[A-Z]{6}$/.test(sym)) return 'FOREX';
  return 'STOCK';
}

function getServerNyClock(ms: number): { day: number; hour: number; minute: number } {
  const parts = serverNyFormatter.formatToParts(new Date(ms));
  const wd = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value || '0');
  return {
    day: SERVER_WEEKDAY_IDX[wd] ?? 1,
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(parts.find((p) => p.type === 'minute')?.value || '0'),
  };
}

function isServerAssetOpenAt(
  assetClass: ServerAssetClass,
  ms: number
): { isOpen: boolean; reason: ServerMarketReason } {
  if (assetClass === 'CRYPTO') return { isOpen: true, reason: 'OPEN_24_7' };
  const { day, hour, minute } = getServerNyClock(ms);
  const minsOfDay = hour * 60 + minute;

  if (assetClass === 'STOCK') {
    if (day === 0 || day === 6) return { isOpen: false, reason: 'WEEKEND' };
    return minsOfDay >= 9 * 60 + 30 && minsOfDay < 16 * 60
      ? { isOpen: true, reason: 'OPEN' }
      : { isOpen: false, reason: 'AFTER_HOURS' };
  }
  if (assetClass === 'FOREX') {
    if (day === 6) return { isOpen: false, reason: 'WEEKEND' };
    if (day === 5 && minsOfDay >= 17 * 60) return { isOpen: false, reason: 'WEEKEND' };
    if (day === 0 && minsOfDay < 17 * 60) return { isOpen: false, reason: 'WEEKEND' };
    return { isOpen: true, reason: 'OPEN' };
  }
  // METAL, COMMODITY, INDEX
  if (day === 6) return { isOpen: false, reason: 'WEEKEND' };
  if (day === 5 && minsOfDay >= 17 * 60) return { isOpen: false, reason: 'WEEKEND' };
  if (day === 0 && minsOfDay < 18 * 60) return { isOpen: false, reason: 'WEEKEND' };
  if (day >= 1 && day <= 4 && hour === 17) return { isOpen: false, reason: 'DAILY_BREAK' };
  return { isOpen: true, reason: 'OPEN' };
}

function getServerMarketSessionStatus(rawSymbol: string, nowMs: number = Date.now()) {
  const assetClass = getServerAssetClass(rawSymbol);
  const state = isServerAssetOpenAt(assetClass, nowMs);
  if (state.isOpen) {
    return {
      isOpen: true,
      assetClass,
      reason: state.reason,
      labelId: state.reason === 'OPEN_24_7' ? 'Buka 24/7' : 'Pasar Buka',
      nextOpenAtMs: null as number | null,
      lastCloseAtMs: null as number | null,
    };
  }
  const startMin = Math.floor(nowMs / 60_000) * 60_000;
  let lastCloseAtMs: number | null = null;
  for (let offsetMin = 15; offsetMin <= 96 * 60; offsetMin += 15) {
    const candidate = startMin - offsetMin * 60_000;
    if (isServerAssetOpenAt(assetClass, candidate).isOpen) {
      let c = candidate + 60_000;
      while (c < startMin && isServerAssetOpenAt(assetClass, c).isOpen) c += 60_000;
      lastCloseAtMs = c - 60_000;
      break;
    }
  }
  let nextOpenAtMs: number | null = null;
  const ceilMin = Math.ceil(nowMs / 60_000) * 60_000;
  for (let offsetMin = 15; offsetMin <= 96 * 60; offsetMin += 15) {
    const candidate = ceilMin + offsetMin * 60_000;
    if (isServerAssetOpenAt(assetClass, candidate).isOpen) {
      let exact = candidate;
      while (exact - 60_000 >= ceilMin && isServerAssetOpenAt(assetClass, exact - 60_000).isOpen) {
        exact -= 60_000;
      }
      nextOpenAtMs = exact;
      break;
    }
  }
  const labelId =
    state.reason === 'WEEKEND'
      ? 'Pasar Tutup (Akhir Pekan)'
      : state.reason === 'DAILY_BREAK'
        ? 'Jeda Sesi Harian (Maintenance)'
        : 'Pasar Tutup (Di Luar Jam Bursa)';
  return { isOpen: false, assetClass, reason: state.reason, labelId, nextOpenAtMs, lastCloseAtMs };
}

function buildServerOpenBarTimestamps(
  assetClass: ServerAssetClass,
  nowSec: number,
  stepSec: number,
  count: number
): number[] {
  const safeStep = Math.max(60, stepSec);
  if (assetClass === 'CRYPTO') {
    const currentBucket = Math.floor(nowSec / safeStep) * safeStep;
    const out: number[] = [];
    for (let i = count - 1; i >= 0; i--) out.push(currentBucket - i * safeStep);
    return out;
  }
  let cursor = Math.floor(nowSec / safeStep) * safeStep;
  const rev: number[] = [];
  let steps = 0;
  const maxSteps = Math.max(count * 8, 2500);
  while (rev.length < count && steps < maxSteps) {
    if (isServerAssetOpenAt(assetClass, cursor * 1000).isOpen) {
      rev.push(cursor);
    }
    cursor -= safeStep;
    steps += 1;
  }
  if (rev.length === 0) {
    const end = Math.floor(nowSec / safeStep) * safeStep;
    for (let i = 0; i < count; i++) rev.push(end - i * safeStep);
  }
  return rev.reverse();
}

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
  const intervalMap: Record<string, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h' };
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
  const nowMs = Date.now();
  const marketStatus = getServerMarketSessionStatus(symbol, nowMs);
  const effectiveNowSec = Math.floor(
    (!marketStatus.isOpen && marketStatus.lastCloseAtMs ? marketStatus.lastCloseAtMs : nowMs) / 1000
  );
  const barTimestamps = buildServerOpenBarTimestamps(
    marketStatus.assetClass,
    effectiveNowSec,
    stepSec,
    count
  );

  const base = anchorEndPrice || meta.price;
  const candles: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }> = [];

  // Create mean-reverting + regime-switching series suitable for Grid & Backtesting
  let price = base * 0.992;
  const symSeedOffset = symbol.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  for (let i = 0; i < barTimestamps.length; i++) {
    const t = barTimestamps[i];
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

type ServerCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

const YAHOO_SYMBOL_MAP: Record<string, string> = {
  XAUUSD: 'GC=F',
  XAGUSD: 'SI=F',
  USOIL: 'CL=F',
  UKOIL: 'BZ=F',
  EURUSD: 'EURUSD=X',
  GBPUSD: 'GBPUSD=X',
  USDJPY: 'JPY=X',
  AUDUSD: 'AUDUSD=X',
  USDCAD: 'CAD=X',
  USDCHF: 'CHF=X',
  NZDUSD: 'NZDUSD=X',
  EURJPY: 'EURJPY=X',
  GBPJPY: 'GBPJPY=X',
  EURGBP: 'EURGBP=X',
  AUDJPY: 'AUDJPY=X',
  EURAUD: 'EURAUD=X',
  USDIDR: 'IDR=X',
  US30: '^DJI',
  NAS100: '^NDX',
  SPX500: '^GSPC',
  GER40: '^GDAXI',
  UK100: '^FTSE',
  JP225: '^N225',
  AAPL: 'AAPL',
  NVDA: 'NVDA',
  TSLA: 'TSLA',
  MSFT: 'MSFT',
  AMZN: 'AMZN',
};

function resolveYahooSymbol(rawSymbol: string): string | null {
  const sym = rawSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!sym || getServerSymbolMeta(sym).isCrypto) return null;
  if (YAHOO_SYMBOL_MAP[sym]) return YAHOO_SYMBOL_MAP[sym];
  if (/^[A-Z]{6}$/.test(sym)) {
    if (sym.startsWith('USD')) return `${sym.slice(3)}=X`;
    return `${sym}=X`;
  }
  if (/^[A-Z]{1,6}$/.test(sym)) return sym;
  return null;
}

type YahooQuoteEntry = {
  price: number;
  prevClose: number;
  marketTimeMs: number;
  fetchedAt: number;
  change24hPct: number;
};

const yahooQuoteCache = new Map<string, YahooQuoteEntry>();
const yahooCandlesCache = new Map<string, { candles: ServerCandle[]; fetchedAt: number }>();

function aggregateCandlesByBucket(bars: ServerCandle[], bucketSec: number): ServerCandle[] {
  const buckets = new Map<number, ServerCandle>();
  for (const bar of bars) {
    const key = Math.floor(bar.time / bucketSec) * bucketSec;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        time: key,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
      });
    } else {
      existing.high = Math.max(existing.high, bar.high);
      existing.low = Math.min(existing.low, bar.low);
      existing.close = bar.close;
      existing.volume += bar.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

async function fetchYahooChartRaw(yahooSymbol: string, interval: string, range: string) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3800);
  try {
    const url = `https://query1.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(
      yahooSymbol
    )}?interval=${encodeURIComponent(interval)}&range=${encodeURIComponent(range)}&includePrePost=false`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'User-Agent': 'Mozilla/5.0 (compatible; MiraTradeData/1.0)',
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as {
      chart?: {
        result?: Array<{
          meta?: {
            regularMarketPrice?: number;
            regularMarketTime?: number;
            chartPreviousClose?: number;
            previousClose?: number;
          };
          timestamp?: number[];
          indicators?: {
            quote?: Array<{
              open?: Array<number | null>;
              high?: Array<number | null>;
              low?: Array<number | null>;
              close?: Array<number | null>;
              volume?: Array<number | null>;
            }>;
          };
        }>;
      };
    };
    return data?.chart?.result?.[0] || null;
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function fetchYahooCandles(symbol: string, timeframe: string, limit: number): Promise<ServerCandle[] | null> {
  const yahooSym = resolveYahooSymbol(symbol);
  if (!yahooSym) return null;

  const marketStatus = getServerMarketSessionStatus(symbol, Date.now());
  const ttlMs = marketStatus.isOpen ? 15_000 : 5 * 60_000;
  const cacheKey = `${symbol}|${timeframe}`;
  const cached = yahooCandlesCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < ttlMs && cached.candles.length > 0) {
    return cached.candles.slice(-limit);
  }

  const tfCfg: Record<string, { interval: string; range: string; aggregateSec?: number }> = {
    M1: { interval: '1m', range: '5d' },
    M5: { interval: '5m', range: '5d' },
    M15: { interval: '15m', range: '10d' },
    M30: { interval: '30m', range: '15d' },
    H1: { interval: '1h', range: '30d' },
    H4: { interval: '1h', range: '60d', aggregateSec: 14400 },
  };
  const cfg = tfCfg[timeframe] || tfCfg.M15;
  const result = await fetchYahooChartRaw(yahooSym, cfg.interval, cfg.range);
  const timestamps = result?.timestamp;
  const quote = result?.indicators?.quote?.[0];
  if (!result || !Array.isArray(timestamps) || !quote) return null;

  const meta = getServerSymbolMeta(symbol);
  const round = (v: number) => Number(v.toFixed(meta.decimals));
  const rawBars: ServerCandle[] = [];
  const seenTimes = new Set<number>();

  for (let i = 0; i < timestamps.length; i++) {
    const t = timestamps[i];
    const o = quote.open?.[i];
    const h = quote.high?.[i];
    const l = quote.low?.[i];
    const c = quote.close?.[i];
    const v = quote.volume?.[i];
    if (
      typeof t !== 'number' ||
      !Number.isFinite(t) ||
      typeof o !== 'number' ||
      typeof h !== 'number' ||
      typeof l !== 'number' ||
      typeof c !== 'number' ||
      !Number.isFinite(o) ||
      !Number.isFinite(h) ||
      !Number.isFinite(l) ||
      !Number.isFinite(c) ||
      o <= 0 ||
      c <= 0
    ) {
      continue;
    }
    const barTime = Math.floor(t);
    if (seenTimes.has(barTime)) continue;
    seenTimes.add(barTime);
    rawBars.push({
      time: barTime,
      open: round(o),
      high: round(Math.max(h, o, c)),
      low: round(Math.min(l, o, c)),
      close: round(c),
      volume: typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : 0,
    });
  }

  rawBars.sort((a, b) => a.time - b.time);
  const finalBars = cfg.aggregateSec
    ? aggregateCandlesByBucket(rawBars, cfg.aggregateSec)
    : rawBars;
  if (finalBars.length === 0) return null;

  // Also seed quote cache from the same response so chart & quote stay 100% locked
  const qPrice = result.meta?.regularMarketPrice;
  if (typeof qPrice === 'number' && Number.isFinite(qPrice) && qPrice > 0) {
    const prev =
      (typeof result.meta?.previousClose === 'number' && result.meta.previousClose > 0
        ? result.meta.previousClose
        : typeof result.meta?.chartPreviousClose === 'number' && result.meta.chartPreviousClose > 0
          ? result.meta.chartPreviousClose
          : finalBars[0].open) || qPrice;
    const marketTimeMs =
      typeof result.meta?.regularMarketTime === 'number' && result.meta.regularMarketTime > 0
        ? result.meta.regularMarketTime * 1000
        : finalBars[finalBars.length - 1].time * 1000;
    const chg = prev > 0 ? ((qPrice - prev) / prev) * 100 : 0;
    yahooQuoteCache.set(symbol, {
      price: qPrice,
      prevClose: prev,
      marketTimeMs,
      fetchedAt: Date.now(),
      change24hPct: Number(chg.toFixed(2)),
    });
  }

  yahooCandlesCache.set(cacheKey, { candles: finalBars, fetchedAt: Date.now() });
  return finalBars.slice(-limit);
}

async function fetchYahooQuote(symbol: string): Promise<YahooQuoteEntry | null> {
  const yahooSym = resolveYahooSymbol(symbol);
  if (!yahooSym) return null;

  const marketStatus = getServerMarketSessionStatus(symbol, Date.now());
  const ttlMs = marketStatus.isOpen ? 15_000 : 5 * 60_000;
  const cached = yahooQuoteCache.get(symbol);
  if (cached && Date.now() - cached.fetchedAt < ttlMs) {
    return cached;
  }

  const result = await fetchYahooChartRaw(yahooSym, '15m', '2d');
  const qPrice = result?.meta?.regularMarketPrice;
  if (!result || typeof qPrice !== 'number' || !Number.isFinite(qPrice) || qPrice <= 0) {
    return cached ?? null;
  }
  const prev =
    (typeof result.meta?.previousClose === 'number' && result.meta.previousClose > 0
      ? result.meta.previousClose
      : typeof result.meta?.chartPreviousClose === 'number' && result.meta.chartPreviousClose > 0
        ? result.meta.chartPreviousClose
        : qPrice) || qPrice;
  const marketTimeMs =
    typeof result.meta?.regularMarketTime === 'number' && result.meta.regularMarketTime > 0
      ? result.meta.regularMarketTime * 1000
      : Date.now();
  const chg = prev > 0 ? ((qPrice - prev) / prev) * 100 : 0;
  const entry: YahooQuoteEntry = {
    price: qPrice,
    prevClose: prev,
    marketTimeMs,
    fetchedAt: Date.now(),
    change24hPct: Number(chg.toFixed(2)),
  };
  yahooQuoteCache.set(symbol, entry);
  return entry;
}

async function fetchYahooQuotesBatch(symbols: string[]): Promise<Record<string, YahooQuoteEntry>> {
  const out: Record<string, YahooQuoteEntry> = {};
  const unique = Array.from(new Set(symbols));
  const concurrency = 6;
  for (let i = 0; i < unique.length; i += concurrency) {
    const chunk = unique.slice(i, i + concurrency);
    const results = await Promise.all(
      chunk.map(async (sym) => {
        const q = await fetchYahooQuote(sym);
        return [sym, q] as const;
      })
    );
    for (const [sym, q] of results) {
      if (q) out[sym] = q;
    }
  }
  return out;
}

// Shared candle builder: used by the HTTP endpoint and the server demo engine.
async function buildServerCandles(
  symbol: string,
  timeframe: string,
  limit: number
): Promise<{ source: string; candles: ServerCandle[] }> {
  const meta = getServerSymbolMeta(symbol);

  if (meta.isCrypto) {
    const live = await fetchBinanceKlines(symbol, timeframe, limit);
    if (live) {
      return { source: 'binance_live', candles: live };
    }
  } else {
    const live = await fetchYahooCandles(symbol, timeframe, limit);
    if (live && live.length > 0) {
      return { source: 'yahoo_live', candles: live };
    }
  }

  let anchor: number | undefined;
  if (!meta.isCrypto) {
    // Anchor simulated candles to the same live quote the form/engine use,
    // never to the stale catalog base price (that split XAUUSD form 4338
    // vs chart 3675 when Yahoo candles failed but the quote succeeded).
    const yq = await fetchYahooQuote(symbol).catch(() => null);
    anchor = yq?.price || lastKnownYahooQuotes[symbol]?.price;
    if (!anchor) {
      const fx = await getFxAnchorRates();
      anchor = deriveFxRate(symbol, fx);
    }
  } else {
    const last = lastKnownBinanceQuotes[symbol];
    if (last) anchor = (last.bid + last.ask) / 2;
  }

  const candles = generateDeterministicCandles(symbol, timeframe, limit, anchor);
  return { source: anchor ? 'fx_live' : 'precision_sim', candles };
}

// Endpoint: Historical / Live Candles
app.get('/api/market/candles', async (req, res) => {
  const rawSym = String(req.query.symbol || 'XAUUSD').toUpperCase();
  const symbol = (rawSym.includes(':') ? rawSym.split(':').pop() || rawSym : rawSym).replace(/[^A-Z0-9]/g, '') || 'XAUUSD';
  const timeframe = String(req.query.timeframe || 'M15').toUpperCase();
  const limit = Math.min(Math.max(Number(req.query.limit || 220), 50), 500);
  const { source, candles } = await buildServerCandles(symbol, timeframe, limit);
  res.json({ symbol, timeframe, source, candles });
});

// Persistent in-memory last-known real live quotes so transient API timeouts never snap back to stale base prices
const lastKnownBinanceQuotes: Record<string, { bid: number; ask: number; ts: number }> = {};
const lastKnownYahooQuotes: Record<string, YahooQuoteEntry & { ts: number }> = {};

type ServerQuote = {
  symbol: string;
  bid: number;
  ask: number;
  mid: number;
  spreadPoints: number;
  change24hPct: number;
  timestamp: number;
  source: 'binance_live' | 'yahoo_live' | 'fx_live' | 'precision_sim';
  marketOpen: boolean;
  marketStatus: ServerMarketReason;
  nextOpenAtMs: number | null;
};

// Shared quote builder: used by the HTTP endpoint (full catalog + extras) and
// the server demo engine (only the symbols its bots/positions need, so the
// 3s engine tick does not fan out to every Yahoo symbol).
async function buildServerQuotes(
  requestedSymbols?: string[]
): Promise<{ quotes: ServerQuote[]; serverTime: number }> {
  const now = Date.now();
  const extraSyms = requestedSymbols
    ? Array.from(
        new Set(
          requestedSymbols
            .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
            .filter((s) => s.length >= 3 && s.length <= 16 && !SYMBOL_BASE[s])
        )
      ).slice(0, 20)
    : [];
  const allSymbols = requestedSymbols
    ? Array.from(
        new Set(
          requestedSymbols
            .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
            .filter((s) => s.length >= 3 && s.length <= 16)
        )
      )
    : [...Object.keys(SYMBOL_BASE)];
  const knownCryptoSymbols = Object.entries(SYMBOL_BASE)
    .filter(([sym, m]) => m.isCrypto && allSymbols.includes(sym))
    .map(([sym]) => sym);
  const nonCryptoSymbols = allSymbols.filter((s) => !getServerSymbolMeta(s).isCrypto);

  // Fetch Binance crypto tickers & Yahoo non-crypto live quotes in parallel
  const cryptoMap: Record<string, { bid: number; ask: number }> = {};
  const [yahooMap, fx] = await Promise.all([
    fetchYahooQuotesBatch(nonCryptoSymbols),
    getFxAnchorRates(),
    (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const bRes = await fetch(
          `https://api.binance.com/api/v3/ticker/bookTicker?symbols=${encodeURIComponent(JSON.stringify(knownCryptoSymbols))}`,
          { signal: controller.signal }
        );
        clearTimeout(timer);
        if (bRes.ok) {
          const arr = (await bRes.json()) as Array<{ symbol: string; bidPrice: string; askPrice: string }>;
          for (const item of arr) {
            const bid = Number(item.bidPrice);
            const ask = Number(item.askPrice);
            if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0) {
              cryptoMap[item.symbol] = { bid, ask };
              lastKnownBinanceQuotes[item.symbol] = { bid, ask, ts: now };
            }
          }
        }
      } catch {
        // reuse lastKnownBinanceQuotes cleanly below
      }
    })(),
  ]);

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
            const bid = Number(item.bidPrice);
            const ask = Number(item.askPrice);
            if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0) {
              cryptoMap[sym] = { bid, ask };
              lastKnownBinanceQuotes[sym] = { bid, ask, ts: now };
            }
          }
        } catch {
          // reuse lastKnownBinanceQuotes cleanly below
        }
      })
    );
  }

  const quotes: ServerQuote[] = allSymbols.map((sym) => {
    const meta = getServerSymbolMeta(sym);
    const marketStatus = getServerMarketSessionStatus(sym, now);
    const secTick = Math.floor(now / 1000);
    const seedChar = sym.charCodeAt(0) + (sym.charCodeAt(1) || 0);

    const liveCrypto = cryptoMap[sym] || lastKnownBinanceQuotes[sym];
    if (meta.isCrypto && liveCrypto && liveCrypto.bid > 0 && liveCrypto.ask > 0) {
      const bid = liveCrypto.bid;
      const ask = liveCrypto.ask;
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
        timestamp: cryptoMap[sym] ? now : lastKnownBinanceQuotes[sym]?.ts || now,
        source: 'binance_live',
        marketOpen: true,
        marketStatus: 'OPEN_24_7',
        nextOpenAtMs: null,
      };
    }

    // Real live Yahoo Finance price — zero fake sine-wave drift!
    const freshYq = yahooMap[sym];
    if (freshYq && Number.isFinite(freshYq.price) && freshYq.price > 0) {
      lastKnownYahooQuotes[sym] = { ...freshYq, ts: now };
    }
    const yq = freshYq || lastKnownYahooQuotes[sym];
    if (yq && yq.price > 0) {
      const mid = yq.price;
      const halfSpread = (meta.spreadPts * meta.point) / 2;
      const bid = mid - halfSpread;
      const ask = mid + halfSpread;
      return {
        symbol: sym,
        bid: Number(bid.toFixed(meta.decimals)),
        ask: Number(ask.toFixed(meta.decimals)),
        mid: Number(mid.toFixed(meta.decimals)),
        spreadPoints: meta.spreadPts,
        change24hPct: yq.change24hPct,
        timestamp: marketStatus.isOpen ? (freshYq ? now : lastKnownYahooQuotes[sym]?.ts || now) : yq.marketTimeMs || marketStatus.lastCloseAtMs || now,
        source: 'yahoo_live',
        marketOpen: marketStatus.isOpen,
        marketStatus: marketStatus.reason,
        nextOpenAtMs: marketStatus.nextOpenAtMs,
      };
    }

    let baseAnchor = meta.price;
    let source: 'fx_live' | 'precision_sim' = 'precision_sim';
    const fxRate = deriveFxRate(sym, fx);
    if (fxRate) {
      baseAnchor = fxRate;
      source = 'fx_live';
    }

    const effectiveTickSec = marketStatus.isOpen
      ? secTick
      : Math.floor((marketStatus.lastCloseAtMs ?? now) / 1000);
    const wave = Math.sin(effectiveTickSec / 19 + seedChar) * meta.volPct * 0.85;
    const jitter = marketStatus.isOpen
      ? (seededRandom(secTick + seedChar) - 0.5) * meta.volPct * 0.45
      : 0;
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
      change24hPct: Number((Math.sin(effectiveTickSec / 3600 + seedChar) * 1.45).toFixed(2)),
      timestamp: marketStatus.isOpen ? now : (marketStatus.lastCloseAtMs ?? now),
      source,
      marketOpen: marketStatus.isOpen,
      marketStatus: marketStatus.reason,
      nextOpenAtMs: marketStatus.nextOpenAtMs,
    };
  });

  return { quotes, serverTime: now };
}

// Endpoint: Live Bid/Ask Quotes for all catalog + optional extra custom symbols
app.get('/api/market/quotes', async (req, res) => {
  const extraRaw = String(req.query.symbols || '').trim();
  const extraSyms = extraRaw
    ? extraRaw
        .split(',')
        .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
        .filter((s) => s.length >= 3 && s.length <= 16 && !SYMBOL_BASE[s])
        .slice(0, 10)
    : [];
  const { quotes, serverTime } = await buildServerQuotes([
    ...Object.keys(SYMBOL_BASE),
    ...extraSyms,
  ]);
  res.json({ quotes, serverTime });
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

// Shared news builder: used by the HTTP endpoint and the server demo engine.
async function buildServerNewsEvents(now: number): Promise<ServerCalendarEvent[]> {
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

  return Array.from(dedupedMap.values()).sort((a, b) => a.timestamp - b.timestamp);
}

// Endpoint: Live Upcoming Economic News Calendar & Real NY Rollover No-Trading Windows
app.get('/api/news/calendar', async (_req, res) => {
  const now = Date.now();
  const events = await buildServerNewsEvents(now);
  res.json({
    events,
    serverTime: now,
    source: liveCalendarCache.events.length > 0 ? 'faireconomy_live' : 'market_schedule',
    lastSyncedAt: liveCalendarCache.fetchedAt || now,
  });
});

// ---------------------------------------------------------------------------
// Server-side DEMO engine: demo bots run here 24/7 (see server/demoEngine.ts)
// instead of in the browser, so orders open/close and Web Push fires while
// the app is closed. State persists in a JSON file on the Railway Volume
// (RAILWAY_VOLUME_MOUNT_PATH) or DEMO_ENGINE_DATA_DIR; without a volume it
// falls back to ./data on ephemeral disk (lost on redeploy — attach a
// Volume and keep exactly 1 replica).
// ---------------------------------------------------------------------------

const demoDataDir =
  (process.env.DEMO_ENGINE_DATA_DIR || '').trim() ||
  (process.env.RAILWAY_VOLUME_MOUNT_PATH || '').trim() ||
  path.join(__dirname, 'data');
const demoPersistent = Boolean(
  (process.env.DEMO_ENGINE_DATA_DIR || '').trim() ||
    (process.env.RAILWAY_VOLUME_MOUNT_PATH || '').trim()
);

const demoEngine = new DemoEngine({
  dataDir: demoDataDir,
  persistent: demoPersistent,
  tickMs: 3000,
  getQuotes: async (symbols) => (await buildServerQuotes(symbols)).quotes,
  getCandles: async (symbol, timeframe, limit) =>
    (await buildServerCandles(symbol, timeframe, limit)).candles,
  getNewsEvents: async () => buildServerNewsEvents(Date.now()),
  sendPush: async (uid, payload) => {
    await sendPushToUser(uid, payload);
  },
});
demoEngine.start();

// Restore push subscriptions persisted with the demo state so order-close
// pushes work after a server restart even before the app is reopened.
for (const [uid, subs] of Object.entries(demoEngine.loadPushSubscriptions())) {
  if (!Array.isArray(subs) || subs.length === 0) continue;
  const map = new Map<string, PushSubscriptionRecord>();
  for (const sub of subs) {
    if (sub?.endpoint && sub?.keys?.p256dh && sub?.keys?.auth) map.set(sub.endpoint, sub);
  }
  if (map.size > 0) pushSubscriptionsByUid.set(uid, map);
}

function demoStateResponse(uid: string) {
  const state = demoEngine.getState(uid);
  return {
    ok: true,
    exists: Boolean(state),
    state,
    persistent: demoEngine.persistent,
    leader: demoEngine.isLeader(),
    serverTime: Date.now(),
  };
}

async function requireDemoCaller(
  req: express.Request,
  res: express.Response,
  mutation: boolean
): Promise<VerifiedFirebaseUser | null> {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({ ok: false, error: 'Masuk dengan Google terlebih dahulu.' });
    return null;
  }
  if (mutation && !demoEngine.isLeader()) {
    res.status(503).json({
      ok: false,
      error: 'Engine demo sedang berjalan di instance server lain. Coba lagi sebentar.',
    });
    return null;
  }
  return caller;
}

app.get('/api/demo/state', async (req, res) => {
  const caller = await requireDemoCaller(req, res, false);
  if (!caller) return;
  return res.json(demoStateResponse(caller.uid));
});

// One-time migration of legacy client-side demo state; no-op if the server
// already has state for this user.
app.post('/api/demo/migrate', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  try {
    const { migrated } = demoEngine.migrate(caller.uid, (req.body || {}) as Record<string, unknown>);
    return res.json({ ...demoStateResponse(caller.uid), migrated });
  } catch (err) {
    return res
      .status(400)
      .json({ ok: false, error: err instanceof Error ? err.message : 'Migrasi demo gagal.' });
  }
});

app.post('/api/demo/bots', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  try {
    demoEngine.upsertBot(caller.uid, req.body?.bot, req.body?.timeframe);
    return res.json(demoStateResponse(caller.uid));
  } catch (err) {
    return res
      .status(400)
      .json({ ok: false, error: err instanceof Error ? err.message : 'Gagal menyimpan bot demo.' });
  }
});

app.put('/api/demo/bots/:botId', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  try {
    demoEngine.updateBotConfig(caller.uid, String(req.params.botId), req.body?.config, req.body?.timeframe);
    return res.json(demoStateResponse(caller.uid));
  } catch (err) {
    return res
      .status(400)
      .json({ ok: false, error: err instanceof Error ? err.message : 'Gagal mengubah bot demo.' });
  }
});

app.delete('/api/demo/bots/:botId', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  demoEngine.removeBot(caller.uid, String(req.params.botId));
  return res.json(demoStateResponse(caller.uid));
});

app.put('/api/demo/global-target', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  demoEngine.setGlobalDailyTarget(caller.uid, req.body?.target);
  return res.json(demoStateResponse(caller.uid));
});

app.post('/api/demo/positions/:positionId/close', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  try {
    const { trade } = await demoEngine.closePosition(caller.uid, String(req.params.positionId));
    return res.json({ ...demoStateResponse(caller.uid), trade });
  } catch (err) {
    return res
      .status(400)
      .json({ ok: false, error: err instanceof Error ? err.message : 'Gagal menutup posisi demo.' });
  }
});

app.post('/api/demo/kill-switch', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  const { closed, heldClosedMarket } = await demoEngine.killSwitch(caller.uid);
  return res.json({ ...demoStateResponse(caller.uid), closed, heldClosedMarket });
});

app.post('/api/demo/reset-balance', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  demoEngine.resetBalance(caller.uid, req.body?.balance ?? 10000);
  return res.json(demoStateResponse(caller.uid));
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
  let trimmed = String(rawUrl || '').trim();
  if (trimmed && !/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  const url = new URL(trimmed);
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local')
  ) {
    throw new Error('Gateway URL harus berupa alamat HTTPS publik resmi dari Widget DNS Exness.');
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

// MetaApi provisioning host has a doubled agiliumtrade subdomain
// (mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai). The single-domain
// variant resolves but drops the connection, which surfaced to users as
// Node's bare "fetch failed". Client API hosts are single-domain per region:
// mt-client-api-v1.<region>.agiliumtrade.ai. Env overrides exist for tests.
const METAAPI_PROVISIONING_BASE = (
  process.env.METAAPI_PROVISIONING_BASE_URL ||
  'https://mt-provisioning-api-v1.agiliumtrade.agiliumtrade.ai'
).replace(/\/$/, '');

function metaApiClientBase(region: string): string {
  const override = process.env.METAAPI_CLIENT_BASE_URL?.trim();
  if (override) return override.replace(/\/$/, '');
  return `https://mt-client-api-v1.${region || 'london'}.agiliumtrade.ai`;
}

type MetaApiAccountInfo = {
  balance?: number;
  equity?: number;
  margin?: number;
  freeMargin?: number;
  marginLevel?: number;
  currency?: string;
  leverage?: number;
};

// Terminal MetaApi bisa pindah region setelah redeploy/full redundancy.
// Membaca account-information dari satu region saja membuat akun yang
// sebenarnya CONNECTED/DEPLOYED terlihat belum sinkron dan sesi server
// tidak pernah didaftarkan. Coba region detail akun dulu, lalu region
// umum lain; region yang berhasil menjadi bridgeEndpoint sesi.
const METAAPI_FALLBACK_REGIONS = ['london', 'new-york', 'singapore'];

async function fetchMetaApiAccountInfoCrossRegion(
  metaApiAccountId: string,
  masterToken: string,
  preferredRegion: string,
  options: { rounds?: number; timeoutMs?: number; onRetry?: () => void } = {}
): Promise<{
  info: MetaApiAccountInfo | null;
  region: string;
  clientBase: string;
  status: number;
  data: unknown;
}> {
  const override = process.env.METAAPI_CLIENT_BASE_URL?.trim();
  const regions = override
    ? [preferredRegion || 'london']
    : Array.from(
        new Set(
          [preferredRegion, ...METAAPI_FALLBACK_REGIONS]
            .map((r) => String(r || '').trim().toLowerCase())
            .filter(Boolean)
        )
      );
  const rounds = Math.max(1, options.rounds ?? 1);
  let lastStatus = 0;
  let lastData: unknown = null;
  for (let round = 0; round < rounds; round++) {
    for (const region of regions) {
      const clientBase = metaApiClientBase(region);
      const res = await metaApiFetchJson(
        `${clientBase}/users/current/accounts/${encodeURIComponent(metaApiAccountId)}/account-information`,
        masterToken,
        { method: 'GET' },
        options.timeoutMs ?? 10000
      ).catch(() => {
        options.onRetry?.();
        return { ok: false, status: 0, text: '', data: null } as MetaApiFetchResult;
      });
      lastStatus = res.status;
      lastData = res.data;
      if (res.ok && res.data && !Array.isArray(res.data)) {
        return {
          info: res.data as MetaApiAccountInfo,
          region,
          clientBase,
          status: res.status,
          data: res.data,
        };
      }
      // Token ditolak: region lain akan menolak juga, berhenti.
      if (res.status === 401 || res.status === 403) {
        return { info: null, region, clientBase, status: res.status, data: res.data };
      }
    }
    if (round + 1 < rounds) {
      options.onRetry?.();
      await new Promise((r) => setTimeout(r, 2000));
    }
  }
  const region = regions[0] || 'london';
  return {
    info: null,
    region,
    clientBase: metaApiClientBase(region),
    status: lastStatus,
    data: lastData,
  };
}

class MetaApiNetworkError extends Error {
  code: string;
  constructor(message: string, code: string) {
    super(message);
    this.name = 'MetaApiNetworkError';
    this.code = code;
  }
}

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
  } catch (err) {
    // Translate Node's opaque "fetch failed" into an honest, specific cause.
    // Never include the token, password, or full URL query in the message.
    const cause = (err as { cause?: { code?: string } })?.cause;
    const code = String(cause?.code || (err as Error)?.name || 'NETWORK');
    let host = 'MetaApi';
    try {
      host = new URL(url).host;
    } catch {
      /* keep generic */
    }
    if ((err as Error)?.name === 'AbortError' || code === 'ABORT_ERR') {
      throw new MetaApiNetworkError(
        `MetaApi tidak merespons dalam ${Math.round(timeoutMs / 1000)} detik (${host}). Coba lagi sebentar lagi.`,
        'TIMEOUT'
      );
    }
    throw new MetaApiNetworkError(
      `Tidak dapat menjangkau server MetaApi (${host}, ${code}). Ini gangguan jaringan, bukan password Anda. Coba lagi sebentar lagi.`,
      code
    );
  } finally {
    clearTimeout(timer);
  }
}

type MetaApiFetchResult = Awaited<ReturnType<typeof metaApiFetchJson>>;

// Cache posisi+pending broker per sesi, dipakai BERSAMA oleh snapshot UI
// dan pemeriksaan batas order. Bukti 21 Des 13.41: pending tampil terbaca
// di UI tetapi order ditahan "belum terbaca" karena pemeriksaan batas
// mengambil ulang ke MetaApi dan gagal sesaat. Satu sumber: snapshot yang
// berhasil mengisi cache; pemeriksaan batas memakai cache segar (<15 dtk)
// atau mengambil ulang dengan retry singkat ke endpoint region sesi yang
// sama, lalu memperbarui cache.
type BrokerOpenCache = {
  posAt: number;
  posSymbols: string[];
  // Komentar order broker per posisi/pending, sejajar dengan simbolnya:
  // order bot membawa komentar MiraTrade-BOT-xxx sehingga batas order
  // bisa dihitung PER BOT saat banyak bot aktif di akun+simbol sama.
  posComments: string[];
  ordAt: number;
  ordSymbols: string[];
  ordComments: string[];
};
// Cache dikunci per akun MetaApi, BUKAN per objek sesi: reconnect /
// re-attach mengganti objek sesi di exnessSessions, dan snapshot UI
// serta order bisa datang lewat sessionKey berbeda untuk akun yang
// sama. Cache per objek sesi hilang tiap penggantian itu, sehingga
// pemeriksaan batas menganggap pending "belum terbaca" padahal
// snapshot UI baru saja menampilkan 12 pending terbaca (bukti 21 Des
// 15.00-15.01). Satu akun = satu cache bersama snapshot + batas order.
const brokerOpenCacheByAccount = new Map<string, BrokerOpenCache>();
function brokerOpenCacheKey(session: object): string {
  return String(
    (session as { metaApiAccountId?: string }).metaApiAccountId || ''
  );
}
function brokerOpenCache(session: object): BrokerOpenCache | undefined {
  const key = brokerOpenCacheKey(session);
  if (key) return brokerOpenCacheByAccount.get(key);
  return (session as { brokerOpenCache?: BrokerOpenCache }).brokerOpenCache;
}
function setBrokerOpenCache(session: object, positions: unknown, orders: unknown): void {
  const sym = (x: Record<string, unknown>) => String(x?.symbol || '').toUpperCase();
  const cmt = (x: Record<string, unknown>) => String(x?.comment || '');
  const prev = brokerOpenCache(session);
  const next: BrokerOpenCache = {
    posAt: prev?.posAt || 0,
    posSymbols: prev?.posSymbols || [],
    posComments: prev?.posComments || [],
    ordAt: prev?.ordAt || 0,
    ordSymbols: prev?.ordSymbols || [],
    ordComments: prev?.ordComments || [],
  };
  // Posisi dan pending dicache terpisah: snapshot yang hanya berhasil
  // membaca salah satunya tetap memperbarui bagian itu, bukan membuang
  // keduanya sehingga pemeriksaan batas menganggap belum terbaca.
  if (Array.isArray(positions)) {
    next.posAt = Date.now();
    const rows = positions.filter((x) => sym(x as Record<string, unknown>));
    next.posSymbols = rows.map((x) => sym(x as Record<string, unknown>));
    next.posComments = rows.map((x) => cmt(x as Record<string, unknown>));
  }
  if (Array.isArray(orders)) {
    next.ordAt = Date.now();
    const rows = orders.filter((x) => sym(x as Record<string, unknown>));
    next.ordSymbols = rows.map((x) => sym(x as Record<string, unknown>));
    next.ordComments = rows.map((x) => cmt(x as Record<string, unknown>));
  }
  const key = brokerOpenCacheKey(session);
  if (key) brokerOpenCacheByAccount.set(key, next);
  (session as { brokerOpenCache?: BrokerOpenCache }).brokerOpenCache = next;
}
function cachedBrokerOpenCount(
  session: object,
  resolvedSymbol: string,
  botSerial = ''
): {
  count: number;
  ageMs: number;
  posAgeMs: number;
  ordAgeMs: number;
  complete: boolean;
} | null {
  const cached = brokerOpenCache(session);
  // Satu sisi terbaca tetap berguna: pending 12 terbaca di UI tidak
  // boleh dianggap "belum terbaca" hanya karena sisi posisi gagal
  // dibaca sesaat (atau sebaliknya). Hitungan parsial yang sudah
  // mencapai batas per bot cukup untuk menahan dengan pesan batas;
  // hitungan parsial di bawah batas tidak pernah meloloskan order.
  if (!cached || (!cached.posAt && !cached.ordAt)) return null;
  const wanted = resolvedSymbol.toUpperCase();
  // Batas order per bot: hanya posisi/pending berkomentar seri bot ini
  // yang dihitung. Tanpa seri (klien lama) hitung semua simbol.
  const wantedComment = botSerial ? `MiraTrade-${botSerial}` : '';
  const match = (symbols: string[], comments: string[]) =>
    symbols.filter(
      (x, i) => x === wanted && (!wantedComment || (comments[i] || '') === wantedComment)
    ).length;
  const nowMs = Date.now();
  const posAgeMs = cached.posAt ? nowMs - cached.posAt : Number.POSITIVE_INFINITY;
  const ordAgeMs = cached.ordAt ? nowMs - cached.ordAt : Number.POSITIVE_INFINITY;
  return {
    count:
      match(cached.posSymbols, cached.posComments || []) +
      match(cached.ordSymbols, cached.ordComments || []),
    ageMs: Math.max(posAgeMs, ordAgeMs),
    posAgeMs,
    ordAgeMs,
    complete: Boolean(cached.posAt && cached.ordAt),
  };
}
async function fetchBrokerOpenCount(
  session: {
    bridgeEndpoint: string;
    metaApiAccountId: string;
    apiToken: string;
    region?: string;
  },
  resolvedSymbol: string,
  maxOpenOrders = 0,
  botSerial = ''
): Promise<{ count: number; source: 'cache' | 'broker'; ageMs: number } | null> {
  const cached = cachedBrokerOpenCount(session, resolvedSymbol, botSerial);
  if (cached && cached.complete && cached.ageMs < 15_000) {
    return { ...cached, source: 'cache' };
  }
  // Cache yang sudah mencapai batas aman dipakai untuk MENAHAN order
  // walau umurnya lewat 60 detik: pending 4 dari maksimum 4 harus
  // dilaporkan sebagai batas tercapai, bukan "belum terbaca". Cache
  // lama tidak pernah dipakai untuk MELOLOSKAN order di bawah batas.
  // Sisi yang segar saja cukup: pending bot ini terbaca 4/4 di
  // snapshot UI walau sisi posisi gagal dibaca sesaat.
  const atLimitReadable = (
    c: ReturnType<typeof cachedBrokerOpenCount>
  ): boolean =>
    Boolean(
      c &&
        maxOpenOrders > 0 &&
        c.count >= maxOpenOrders &&
        Math.min(c.posAgeMs, c.ordAgeMs) < 600_000
    );
  if (atLimitReadable(cached)) {
    return { ...cached!, ageMs: Math.min(cached!.posAgeMs, cached!.ordAgeMs), source: 'cache' };
  }
  // Ambil ulang lintas region seperti account-information: terminal
  // bisa pindah region, dan endpoint region lama gagal membaca
  // posisi/pending padahal snapshot UI baru saja menampilkannya.
  const bases = Array.from(
    new Set(
      [
        session.bridgeEndpoint,
        ...METAAPI_FALLBACK_REGIONS.map((r) => metaApiClientBase(r)),
      ].filter(Boolean)
    )
  );
  for (const base of bases) {
    const accountBase = `${base}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}`;
    const [posRes, ordRes] = await Promise.all([
      metaApiFetchJson(`${accountBase}/positions`, session.apiToken, { method: 'GET' }, 7000).catch(() => null),
      metaApiFetchJson(`${accountBase}/orders`, session.apiToken, { method: 'GET' }, 7000).catch(() => null),
    ]);
    if (posRes?.ok && Array.isArray(posRes.data)) {
      setBrokerOpenCache(session, posRes.data, undefined);
    }
    if (ordRes?.ok && Array.isArray(ordRes.data)) {
      setBrokerOpenCache(session, undefined, ordRes.data);
    }
    if (posRes?.ok && ordRes?.ok && Array.isArray(posRes.data) && Array.isArray(ordRes.data)) {
      session.bridgeEndpoint = base;
      const fresh = cachedBrokerOpenCount(session, resolvedSymbol, botSerial)!;
      return { count: fresh.count, source: 'broker', ageMs: 0 };
    }
    // Keberhasilan parsial di region ini digabung dengan cache sisi
    // lain dari snapshot UI: pending terbaca 12 (4 per bot) berarti
    // batas bot ini penuh, bukan "belum terbaca", walau endpoint
    // posisi region ini gagal. Region berikutnya tetap dicoba untuk
    // melengkapi sisi yang hilang sebelum menyerah.
    const partial = cachedBrokerOpenCount(session, resolvedSymbol, botSerial);
    if (partial && partial.complete && partial.ageMs < 60_000) {
      return { ...partial, source: 'broker' };
    }
    if (atLimitReadable(partial)) {
      return { ...partial!, ageMs: Math.min(partial!.posAgeMs, partial!.ordAgeMs), source: 'broker' };
    }
    if (posRes?.status === 401 || posRes?.status === 403 || ordRes?.status === 401 || ordRes?.status === 403) {
      break;
    }
  }
  const after = cachedBrokerOpenCount(session, resolvedSymbol, botSerial);
  if (after && after.complete && after.ageMs < 60_000) {
    return { ...after, source: 'cache' };
  }
  if (atLimitReadable(after)) {
    return { ...after!, ageMs: Math.min(after!.posAgeMs, after!.ordAgeMs), source: 'cache' };
  }
  return null;
}


/** Pending broker milik satu seri bot (komentar MiraTrade-BOT-xxx),
 * untuk anti-dobel pemasangan pending antar tab/sesi. */
async function fetchBrokerPendingForSerial(
  session: { bridgeEndpoint: string; metaApiAccountId: string; apiToken: string },
  resolvedSymbol: string,
  botSerial: string
): Promise<Array<{ side: 'BUY' | 'SELL'; openPrice: number }>> {
  const base = `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}`;
  const ordRes = await metaApiFetchJson(`${base}/orders`, session.apiToken, { method: 'GET' }, 7000).catch(
    () => null
  );
  if (!ordRes?.ok || !Array.isArray(ordRes.data)) return [];
  setBrokerOpenCache(session, undefined, ordRes.data);
  const wantedComment = `MiraTrade-${botSerial}`;
  return (ordRes.data as Array<Record<string, unknown>>)
    .filter(
      (o) =>
        String(o.symbol || '').toUpperCase() === resolvedSymbol.toUpperCase() &&
        String(o.comment || '') === wantedComment
    )
    .map((o) => ({
      side: String(o.type || '').toUpperCase().includes('SELL') ? ('SELL' as const) : ('BUY' as const),
      openPrice: Number(o.openPrice ?? o.price ?? 0),
    }))
    .filter((o) => o.openPrice > 0);
}


// Read-only MetaApi calls (account list, profile list, account detail) are
// safe to repeat, and MetaApi's provisioning API can be slow to answer them
// (the account-list check alone timed out at 30s in production, aborting the
// connect before registration even started). Retry network/timeout/5xx with
// a short backoff; HTTP answers like 401 are returned immediately so real
// errors (bad token) are never masked. Writes never go through here.
async function metaApiReadJson(
  url: string,
  masterToken: string,
  options: {
    timeoutMs?: number;
    attempts?: number;
    onRetry?: () => void;
  } = {}
): Promise<MetaApiFetchResult> {
  const timeoutMs = options.timeoutMs ?? 45000;
  const attempts = Math.max(1, options.attempts ?? 3);
  let lastError: unknown = null;
  for (let attempt = 1; attempt <= attempts; attempt++) {
    try {
      const res = await metaApiFetchJson(url, masterToken, {}, timeoutMs);
      if (res.status < 500 || attempt === attempts) return res;
      lastError = new MetaApiNetworkError(
        `Server MetaApi sedang bermasalah (HTTP ${res.status}). Coba lagi sebentar lagi.`,
        `HTTP_${res.status}`
      );
    } catch (err) {
      lastError = err;
      if (attempt === attempts) throw err;
    }
    options.onRetry?.();
    await new Promise((r) => setTimeout(r, 2000 * attempt));
  }
  throw lastError;
}

function metaApiErrorCode(data: unknown): string {
  const details = (data as { details?: unknown } | null)?.details;
  if (typeof details === 'string') return details.trim().toUpperCase();
  if (details && typeof details === 'object') {
    return String((details as { code?: string }).code || '').trim().toUpperCase();
  }
  return '';
}

// Automatic broker-settings detection can fail for a broker server MetaApi
// has no server file for yet (e.g. a newer Exness Trial/Real server), even
// when login, password and server name are exactly right. MetaApi documents
// the remedy: retry creating the account with a provisioning profile whose
// servers.dat (from the MT5 terminal config folder) contains that server.
// This is NOT a credentials problem, so it must not be reported as one.
function isMetaApiServerProfileError(status: number, data: unknown): boolean {
  const code = metaApiErrorCode(data);
  if (code === 'E_SRV_NOT_FOUND' || code === 'E_SERVER_TIMEZONE') return true;
  const message = String((data as { message?: string } | null)?.message || '');
  return (
    status === 400 &&
    (/servers\.dat/i.test(message) ||
      /provisioning profile/i.test(message) ||
      /\.dat file for server/i.test(message) ||
      /server file/i.test(message) ||
      /retrieve server settings/i.test(message))
  );
}

function describeMetaApiHttpError(
  status: number,
  data: unknown,
  fallback: string,
  serverName = ''
): string {
  const message = String(
    (data as { message?: string } | null)?.message || ''
  ).trim();
  const code = metaApiErrorCode(data);
  if (status === 401 || status === 403) {
    return 'Token MetaApi production ditolak (401/403). Admin perlu memeriksa METAAPI_MASTER_TOKEN dan izin Trading account management read-write.';
  }
  if (code === 'E_AUTH' || /failed to authenticate|invalid account|account disabled/i.test(message)) {
    return 'Broker menolak kredensial MT5 (login/password/server tidak cocok). Periksa ID login, password trading (bukan password Personal Area), dan nama server persis seperti di aplikasi Exness, lalu coba lagi.';
  }
  if (isMetaApiServerProfileError(status, data)) {
    const serverLabel = serverName ? ` ${serverName}` : '';
    return `Server Exness${serverLabel} belum dikenal MetaApi (file server/provisioning profile belum memuat server ini) — ini bukan salah password Anda. Admin perlu mengunggah servers.dat terbaru dari folder config terminal MT5 ke provisioning profile MetaApi (app.metaapi.cloud/provisioning-profiles) atau memasang env METAAPI_SERVERS_DAT_BASE64 / METAAPI_PROVISIONING_PROFILE_ID di server, lalu Anda cukup klik Hubungkan lagi.`;
  }
  if (status === 404) {
    return message || 'Akun/server tidak ditemukan di MetaApi. Periksa nama server Exness persis seperti di MT5.';
  }
  if (status >= 500) {
    return `Server MetaApi sedang bermasalah (HTTP ${status})${message ? `: ${message}` : ''}. Coba lagi sebentar lagi.`;
  }
  return message ? `${fallback}: ${message}` : `${fallback} (HTTP ${status}).`;
}

// Provisioning-profile fallback for Exness servers automatic detection does
// not know yet. Resolution order:
// 1. METAAPI_PROVISIONING_PROFILE_ID env (admin-configured profile).
// 2. An existing active MT5 profile in the MetaApi account (prefer one named
//    for Exness/MiraTrade; the profile that already hosts a connected Exness
//    account is found this way, so one manual servers.dat upload in the
//    MetaApi UI makes every later account automatic).
// 3. METAAPI_SERVERS_DAT_BASE64 env: base64 of a genuine servers.dat taken
//    from an MT5 terminal config folder. The server creates/reuses the
//    "MiraTrade Exness MT5" profile and uploads the file itself.
// Returns '' when no profile is available; the caller then reports the exact
// one-time admin step instead of blaming the user's credentials.
let cachedExnessProfileId = '';
async function ensureExnessProvisioningProfile(
  masterToken: string,
  onRetry?: () => void
): Promise<string> {
  const envProfileId = process.env.METAAPI_PROVISIONING_PROFILE_ID?.trim();
  if (envProfileId) return envProfileId;
  if (cachedExnessProfileId) return cachedExnessProfileId;

  type MetaApiProfile = {
    _id?: string;
    id?: string;
    name?: string;
    version?: number;
    status?: string;
  };
  const listProfiles = async (): Promise<MetaApiProfile[]> => {
    const res = await metaApiReadJson(
      `${METAAPI_PROVISIONING_BASE}/users/current/provisioning-profiles`,
      masterToken,
      { timeoutMs: 45000, attempts: 2, onRetry }
    ).catch(() => null);
    return res && res.ok && Array.isArray(res.data) ? (res.data as MetaApiProfile[]) : [];
  };

  const profiles = await listProfiles();
  const activeMt5 = profiles.filter(
    (pr) => Number(pr.version) === 5 && String(pr.status || '').toLowerCase() === 'active'
  );
  const named = activeMt5.find((pr) => /exness|miratrade/i.test(String(pr.name || '')));
  const existing = named || activeMt5[0];
  if (existing) {
    cachedExnessProfileId = String(existing._id || existing.id || '');
    if (cachedExnessProfileId) return cachedExnessProfileId;
  }

  const serversDatB64 = process.env.METAAPI_SERVERS_DAT_BASE64?.trim();
  if (!serversDatB64) return '';

  let profileId = String(
    profiles.find((pr) => /miratrade exness/i.test(String(pr.name || '')))?._id || ''
  );
  if (!profileId) {
    const createProfileRes = await metaApiFetchJson(
      `${METAAPI_PROVISIONING_BASE}/users/current/provisioning-profiles`,
      masterToken,
      {
        method: 'POST',
        body: JSON.stringify({
          name: 'MiraTrade Exness MT5',
          version: 5,
          brokerTimezone: 'EET',
          brokerDSTSwitchTimezone: 'EET',
        }),
      },
      30000
    ).catch(() => null);
    if (createProfileRes && createProfileRes.ok && createProfileRes.data && !Array.isArray(createProfileRes.data)) {
      profileId = String(
        (createProfileRes.data as MetaApiProfile)._id ||
          (createProfileRes.data as MetaApiProfile).id ||
          ''
      );
    }
  }
  if (!profileId) return '';

  const uploadRes = await metaApiFetchJson(
    `${METAAPI_PROVISIONING_BASE}/users/current/provisioning-profiles/${encodeURIComponent(profileId)}/servers.dat`,
    masterToken,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/octet-stream' },
      body: Buffer.from(serversDatB64, 'base64'),
    },
    60000
  ).catch(() => null);
  if (!uploadRes || !uploadRes.ok) return '';
  cachedExnessProfileId = profileId;
  return profileId;
}

// Endpoint: MetaApi production token status (authenticated, read-only).
// Verifies METAAPI_MASTER_TOKEN is configured and accepted by MetaApi by
// listing provisioned accounts. Returns counts only — never the token,
// account logins, or balances — and never places or closes orders.
app.get('/api/exness/metaapi-status', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ configured: false, error: 'Login diperlukan.' });
  }
  const masterToken = process.env.METAAPI_MASTER_TOKEN?.trim();
  if (!masterToken || masterToken === 'MY_METAAPI_MASTER_TOKEN') {
    return res.json({ configured: false, tokenAccepted: false, accounts: 0, deployed: 0, connected: 0 });
  }
  try {
    const listRes = await metaApiReadJson(
      `${METAAPI_PROVISIONING_BASE}/users/current/accounts`,
      masterToken,
      { timeoutMs: 20000, attempts: 2 }
    );
    if (!listRes.ok || !Array.isArray(listRes.data)) {
      return res.json({
        configured: true,
        tokenAccepted: false,
        accounts: 0,
        deployed: 0,
        connected: 0,
        upstreamStatus: listRes.status,
      });
    }
    const accounts = listRes.data as Array<{ state?: string; connectionStatus?: string }>;
    const profilesRes = await metaApiFetchJson(
      `${METAAPI_PROVISIONING_BASE}/users/current/provisioning-profiles`,
      masterToken,
      {},
      15000
    ).catch(() => null);
    const profiles =
      profilesRes && profilesRes.ok && Array.isArray(profilesRes.data)
        ? (profilesRes.data as Array<{ version?: number; status?: string }>)
        : [];
    return res.json({
      configured: true,
      tokenAccepted: true,
      provisioningProfiles: profiles.length,
      activeMt5Profiles: profiles.filter(
        (pr) => Number(pr.version) === 5 && String(pr.status || '').toLowerCase() === 'active'
      ).length,
      profileFallbackConfigured: Boolean(
        process.env.METAAPI_PROVISIONING_PROFILE_ID?.trim() ||
          process.env.METAAPI_SERVERS_DAT_BASE64?.trim()
      ),
      accounts: accounts.length,
      deployed: accounts.filter((a) => String(a.state || '').toUpperCase() === 'DEPLOYED').length,
      connected: accounts.filter(
        (a) => String(a.connectionStatus || '').toUpperCase() === 'CONNECTED'
      ).length,
    });
  } catch (err) {
    return res.json({
      configured: true,
      tokenAccepted: false,
      accounts: 0,
      deployed: 0,
      connected: 0,
      reason: err instanceof MetaApiNetworkError ? 'network' : 'unknown',
    });
  }
});

// Endpoint: Dual-Mode Exness Connect (Easy MT5 Cloud SaaS via MetaApi OR Official Exness Ed25519 API)
app.post('/api/exness/connect', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  const {
    sessionKey,
    connectionMethod,
    accountLogin,
    exnessEmail,
    mt5Password,
    serverName,
    accountType,
    apiKey,
    privateKey,
    gatewayUrl,
    isAdditionalAccount: reqIsAdditionalAccount,
    lastKnownBalance,
    lastKnownEquity,
  } = req.body || {};

  const resolvedMethod: 'metaapi' | 'exness_api' =
    connectionMethod === 'exness_api' || (apiKey && privateKey) ? 'exness_api' : 'metaapi';

  const cleanAccountId = String(accountLogin || '').trim().replace(/^#/, '');
  const cleanExnessEmail = String(exnessEmail || caller?.email || '').trim().toLowerCase();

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

    // Optional NDJSON progress stream: the client asks for it so the connect
    // button can show the real step (contacting/registering/deploying/
    // waiting/balance) with a running timer instead of looking stuck.
    // Account creation on MetaApi can take well over 20s, so each step gets
    // its own generous timeout below and the whole flow may run ~3 minutes.
    const wantProgress = req.headers['x-connect-progress'] === '1';
    let progressStarted = false;
    const sendStage = (stage: string) => {
      if (!wantProgress) return;
      if (!progressStarted) {
        progressStarted = true;
        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson',
          'Cache-Control': 'no-cache',
          'X-Accel-Buffering': 'no',
        });
      }
      res.write(JSON.stringify({ type: 'stage', stage }) + '\n');
    };
    const respond = (status: number, payload: Record<string, unknown>) => {
      if (wantProgress) {
        if (!progressStarted) {
          progressStarted = true;
          res.writeHead(200, {
            'Content-Type': 'application/x-ndjson',
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no',
          });
        }
        res.end(JSON.stringify({ type: 'result', status, data: payload }) + '\n');
        return res;
      }
      return res.status(status).json(payload);
    };

    try {
      sendStage('contacting');
      // The account-list check is only an optimization (adopt an existing
      // account instead of re-registering). MetaApi can take >30s to answer
      // it, so give it 45s and one retry, and if it still fails on the
      // network/5xx side, do NOT abort the connect: fall through to
      // registration with a transaction-id and let the anti-duplicate
      // re-check after create adopt any account that already exists.
      // A real HTTP answer (401 bad token etc.) still stops here.
      const listRes = await metaApiReadJson(
        `${METAAPI_PROVISIONING_BASE}/users/current/accounts`,
        masterToken,
        { timeoutMs: 45000, attempts: 2, onRetry: () => sendStage('retrying') }
      ).catch(() => null);

      if (listRes && !listRes.ok && listRes.status < 500) {
        return respond(listRes.status === 401 || listRes.status === 403 ? 503 : 502, {
          connected: false,
          error: describeMetaApiHttpError(
            listRes.status,
            listRes.data,
            'Gagal memeriksa daftar akun cloud'
          ),
        });
      }
      const accountListChecked = Boolean(listRes && listRes.ok && Array.isArray(listRes.data));
      if (!accountListChecked) sendStage('retrying');

      type MetaApiAcc = {
        _id?: string;
        id?: string;
        login?: string | number;
        server?: string;
        state?: string;
        connectionStatus?: string;
        region?: string;
      };

      const existing = (accountListChecked ? (listRes!.data as MetaApiAcc[]) : []).find(
        (a) =>
          String(a.login || '').trim() === cleanAccountId &&
          String(a.server || '').trim().toLowerCase() === cleanServer.toLowerCase()
      );

      let metaApiAccountId = existing ? String(existing._id || existing.id || '') : '';
      let region = existing?.region || 'london';
      let accState = existing?.state || 'CREATED';

      if (!metaApiAccountId) {
        if (!cleanPassword) {
          return respond(400, {
            connected: false,
            error: 'Masukkan Password Trading MT5 Exness Anda untuk menghubungkan akun pertama kali.',
          });
        }

        // First attempt: automatic broker-settings detection (no
        // provisioningProfileId, per MetaApi docs), with the exact broker
        // company name as search keyword so newer Exness servers resolve.
        // If MetaApi has no server file for this server yet, retry ONCE
        // with a provisioning profile (existing profile, env profile id, or
        // a profile the server builds from METAAPI_SERVERS_DAT_BASE64).
        // Credentials errors (E_AUTH) are never retried.
        const attemptCreate = async (provisioningProfileId: string) => {
          const txId = randomUUID().replace(/-/g, '');
          const createBody = JSON.stringify({
            login: cleanAccountId,
            password: cleanPassword,
            server: cleanServer,
            platform: 'mt5',
            name: `MiraTrade-Exness-${cleanAccountId}`,
            type: 'cloud-g2',
            magic: 882026,
            keywords: ['Exness Technologies Ltd', 'Exness'],
            ...(provisioningProfileId ? { provisioningProfileId } : {}),
          });
          let res: Awaited<ReturnType<typeof metaApiFetchJson>> | null = null;
          try {
            res = await metaApiFetchJson(
              `${METAAPI_PROVISIONING_BASE}/users/current/accounts`,
              masterToken,
              {
                method: 'POST',
                headers: { 'transaction-id': txId },
                body: createBody,
              },
              90000
            );
          } catch (createErr) {
            // A slow create may still have registered the account before our
            // timeout. Re-list and adopt that account instead of failing or
            // creating a duplicate on the next attempt.
            if (createErr instanceof MetaApiNetworkError && createErr.code === 'TIMEOUT') {
              const relist = await metaApiReadJson(
                `${METAAPI_PROVISIONING_BASE}/users/current/accounts`,
                masterToken,
                { timeoutMs: 45000, attempts: 2, onRetry: () => sendStage('retrying') }
              ).catch(() => null);
              const adopted =
                relist && relist.ok && Array.isArray(relist.data)
                  ? (relist.data as MetaApiAcc[]).find(
                      (a) =>
                        String(a.login || '').trim() === cleanAccountId &&
                        String(a.server || '').trim().toLowerCase() === cleanServer.toLowerCase()
                    )
                  : undefined;
              if (adopted) {
                metaApiAccountId = String(adopted._id || adopted.id || '');
                region = adopted.region || region;
                accState = adopted.state || 'DEPLOYING';
                return null;
              }
            }
            throw createErr;
          }
          // MetaApi may answer 202 while provisioning; poll with the SAME
          // transaction-id until the create settles (per MetaApi docs).
          for (let poll = 0; res && res.status === 202 && poll < 40; poll++) {
            await new Promise((r) => setTimeout(r, 3000));
            // Same transaction-id makes this poll idempotent, so a network
            // hiccup mid-poll just retries instead of failing the connect.
            res = await metaApiFetchJson(
              `${METAAPI_PROVISIONING_BASE}/users/current/accounts`,
              masterToken,
              {
                method: 'POST',
                headers: { 'transaction-id': txId },
                body: createBody,
              },
              45000
            ).catch(() => {
              sendStage('retrying');
              return res;
            });
          }
          return res;
        };

        sendStage('registering');
        let createRes = await attemptCreate('');
        if (
          !metaApiAccountId &&
          createRes &&
          !createRes.ok &&
          isMetaApiServerProfileError(createRes.status, createRes.data)
        ) {
          const profileId = await ensureExnessProvisioningProfile(masterToken, () =>
            sendStage('retrying')
          );
          if (profileId) {
            sendStage('registering');
            createRes = await attemptCreate(profileId);
          }
        }

        if (!metaApiAccountId && createRes && !createRes.ok && !accountListChecked) {
          // We registered blind because the account list never answered; if
          // this login+server was already provisioned, adopt it now instead
          // of reporting the create error.
          const relist = await metaApiReadJson(
            `${METAAPI_PROVISIONING_BASE}/users/current/accounts`,
            masterToken,
            { timeoutMs: 45000, attempts: 2, onRetry: () => sendStage('retrying') }
          ).catch(() => null);
          const adopted =
            relist && relist.ok && Array.isArray(relist.data)
              ? (relist.data as MetaApiAcc[]).find(
                  (a) =>
                    String(a.login || '').trim() === cleanAccountId &&
                    String(a.server || '').trim().toLowerCase() === cleanServer.toLowerCase()
                )
              : undefined;
          if (adopted) {
            metaApiAccountId = String(adopted._id || adopted.id || '');
            region = adopted.region || region;
            accState = adopted.state || 'DEPLOYING';
          }
        }

        if (!metaApiAccountId && createRes && !createRes.ok) {
          return respond(createRes.status >= 400 ? createRes.status : 502, {
            connected: false,
            error: describeMetaApiHttpError(
              createRes.status,
              createRes.data,
              'Gagal mendaftarkan akun MT5 ke cloud',
              cleanServer
            ),
          });
        }

        if (!metaApiAccountId && createRes) {
          const created = (createRes.data || {}) as { id?: string; _id?: string; state?: string };
          metaApiAccountId = String(created.id || created._id || '');
          accState = String(created.state || 'DEPLOYING');
        }
      }

      if (!metaApiAccountId) {
        return respond(502, {
          connected: false,
          error: 'Cloud tidak mengembalikan ID akun untuk akun MT5 Exness tersebut.',
        });
      }

      if (accState !== 'DEPLOYED') {
        sendStage('deploying');
        const deployRes = await metaApiFetchJson(
          `${METAAPI_PROVISIONING_BASE}/users/current/accounts/${encodeURIComponent(metaApiAccountId)}/deploy`,
          masterToken,
          { method: 'POST' },
          60000
        ).catch(() => null);
        // A network failure here does not prove deploy failed; the waiting
        // loop below reads the real state and decides.
        if (!deployRes) sendStage('retrying');
        if (deployRes && !deployRes.ok && deployRes.status !== 409) {
          return respond(502, {
            connected: false,
            error: describeMetaApiHttpError(
              deployRes.status,
              deployRes.data,
              'Gagal mengaktifkan terminal cloud akun MT5'
            ),
          });
        }
      }

      // New cloud terminals can take tens of seconds to connect to the
      // broker. Wait with a clear deadline instead of failing after ~7s.
      // Detail akun selalu disegarkan minimal sekali, termasuk bila akun
      // sudah CONNECTED sejak awal: region/state bisa berubah setelah
      // redeploy/full redundancy di MetaApi.
      let connectionStatus = existing?.connectionStatus || 'DISCONNECTED';
      sendStage('waiting');
      const connectDeadline = Date.now() + 120000;
      let detailChecked = false;
      while (!detailChecked || (connectionStatus !== 'CONNECTED' && Date.now() < connectDeadline)) {
        detailChecked = true;
        const detailRes = await metaApiFetchJson(
          `${METAAPI_PROVISIONING_BASE}/users/current/accounts/${encodeURIComponent(metaApiAccountId)}`,
          masterToken,
          {},
          15000
        ).catch(() => null);
        if (!detailRes) {
          sendStage('retrying');
          if (connectionStatus === 'CONNECTED') break;
          await new Promise((r) => setTimeout(r, 2000));
          continue;
        }
        sendStage('waiting');
        if (detailRes.ok && detailRes.data && !Array.isArray(detailRes.data)) {
          const d = detailRes.data as MetaApiAcc;
          if (d.region) region = d.region;
          if (d.state) accState = d.state;
          if (d.connectionStatus) connectionStatus = d.connectionStatus;
          if (connectionStatus === 'CONNECTED') break;
        }
        if (Date.now() >= connectDeadline) break;
        await new Promise((r) => setTimeout(r, 2000));
      }

      sendStage('balance');
      // Baca saldo lintas region: terminal bisa pindah region, satu
      // region yang gagal bukan bukti akun belum sinkron.
      const infoAttempt = await fetchMetaApiAccountInfoCrossRegion(
        metaApiAccountId,
        masterToken,
        region,
        { rounds: 3, timeoutMs: 10000, onRetry: () => sendStage('retrying') }
      );
      region = infoAttempt.region;
      const clientBase = infoAttempt.clientBase;
      const info = infoAttempt.info;
      const balanceSyncPending = !info;
      if (!info && (infoAttempt.status === 401 || infoAttempt.status === 403)) {
        return respond(503, {
          connected: false,
          error: describeMetaApiHttpError(infoAttempt.status, infoAttempt.data, 'Gagal membaca akun'),
        });
      }
      if (!info && !(accState === 'DEPLOYED' && connectionStatus === 'CONNECTED')) {
        return respond(502, {
          connected: false,
          error: `Akun MT5 #${cleanAccountId} terdaftar di cloud tetapi belum selesai sinkronisasi ke broker Exness (status ${connectionStatus}). Tunggu sekitar 1 menit lalu klik Reconnect Broker — password tidak perlu diganti.`,
        });
      }
      // DEPLOYED + CONNECTED tetapi saldo belum terbaca dari region mana
      // pun: sesi tetap didaftarkan dengan saldo terakhir yang diketahui
      // dan penanda sinkronisasi tertunda, bukan ditolak sebagai offline.
      const knownBalance = Number(lastKnownBalance);
      const knownEquity = Number(lastKnownEquity);
      const fallbackBalance = Number.isFinite(knownBalance) && knownBalance > 0 ? knownBalance : 0;
      const fallbackEquity =
        Number.isFinite(knownEquity) && knownEquity > 0 ? knownEquity : fallbackBalance;

      const resolvedAccType: 'REAL' | 'TRIAL' =
        accountType === 'TRIAL' || cleanServer.toLowerCase().includes('trial') ? 'TRIAL' : 'REAL';

      const balance = Number(info?.balance ?? fallbackBalance);
      const equity = Number(info?.equity ?? (info ? balance : fallbackEquity));
      const margin = Number(info?.margin ?? 0);
      const freeMargin = Number(info?.freeMargin ?? Math.max(0, equity - margin));
      const marginLevel = Number(info?.marginLevel ?? 1000);

      const baseSessionKey = String(sessionKey || '').trim();
      const accountSessionKey = caller?.uid
        ? `sess-${caller.uid}-${cleanAccountId}`
        : baseSessionKey.endsWith(`-${cleanAccountId}`)
          ? baseSessionKey
          : `${baseSessionKey}-${cleanAccountId}`;

      registerExnessSession(
        accountSessionKey,
        {
          method: 'metaapi',
          uid: caller?.uid,
          isAdmin: Boolean(caller?.isAdmin),
          exnessEmail: cleanExnessEmail,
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
        },
        caller?.uid
      );

      let partnerVerification: PartnerVerificationResult | null = null;
      if (resolvedAccType === 'REAL' && caller?.isAdmin) {
        partnerVerification = {
          partnershipConfigured: true,
          partnershipMatched: true,
          ftdVerified: true,
          balanceVerified: true,
          autoVerified: true,
          verifiedBalanceUsd: Math.max(balance, equity),
          clientUid: caller.uid,
          matchedAccounts: [cleanAccountId],
          partnerNote: 'Akses Admin terverifikasi: koneksi Exness tanpa syarat deposit minimal $100.',
        };
        referralVerifiedCache.set(getReferralCacheKey(caller.uid, cleanAccountId), {
          uid: caller.uid,
          accountLogin: cleanAccountId,
          exnessEmail: cleanExnessEmail || caller.email,
          clientUid: caller.uid,
          method: 'ADMIN_MANUAL',
          verifiedBalanceUsd: Math.max(balance, equity),
          verifiedAtMs: Date.now(),
        });
      } else if (resolvedAccType === 'REAL' && caller) {
        const policy = await resolveAccountVerificationPolicy(
          caller,
          cleanAccountId,
          Boolean(reqIsAdditionalAccount)
        );

        if (policy.isAdditionalAccount) {
          partnerVerification = {
            partnershipConfigured: isExnessPartnershipConfigured(),
            partnershipMatched: policy.isManualApprovedAccount,
            ftdVerified: policy.isManualApprovedAccount,
            balanceVerified: policy.isManualApprovedAccount || Math.max(balance, equity) >= 100,
            autoVerified: policy.isManualApprovedAccount,
            requiresAdminApproval: !policy.isManualApprovedAccount,
            verifiedBalanceUsd: Math.max(balance, equity),
            clientUid: policy.perAccountDoc?.clientUid || '',
            matchedAccounts: policy.isManualApprovedAccount ? [cleanAccountId] : [],
            partnerNote: policy.isManualApprovedAccount
              ? `Akun tambahan #${cleanAccountId} telah diverifikasi & disetujui manual oleh Admin.`
              : 'Akun ke-2 dst wajib diverifikasi & disetujui manual oleh Admin sebelum dapat trading real.',
          };
          if (policy.isManualApprovedAccount) {
            referralVerifiedCache.set(getReferralCacheKey(caller.uid, cleanAccountId), {
              uid: caller.uid,
              accountLogin: cleanAccountId,
              exnessEmail: cleanExnessEmail,
              clientUid: policy.perAccountDoc?.clientUid || '',
              method: 'ADMIN_MANUAL',
              verifiedBalanceUsd: Math.max(balance, equity),
              verifiedAtMs: Date.now(),
            });
          }
        } else {
          partnerVerification = await verifyExnessPartnerReferral({
            exnessEmail: cleanExnessEmail,
            accountLogin: cleanAccountId,
            liveBalanceUsd: Math.max(balance, equity),
          });
          if (policy.isManualApprovedAccount && !partnerVerification.autoVerified) {
            partnerVerification = {
              ...partnerVerification,
              partnershipMatched: true,
              ftdVerified: true,
              balanceVerified: true,
              autoVerified: true,
              verifiedBalanceUsd: Math.max(balance, equity),
              matchedAccounts: [cleanAccountId],
              partnerNote: `Akun #${cleanAccountId} telah disetujui Admin.`,
            };
          }
          if (partnerVerification.autoVerified) {
            referralVerifiedCache.set(getReferralCacheKey(caller.uid, cleanAccountId), {
              uid: caller.uid,
              accountLogin: cleanAccountId,
              exnessEmail: cleanExnessEmail,
              clientUid: partnerVerification.clientUid,
              method: policy.isManualApprovedAccount ? 'ADMIN_MANUAL' : 'PARTNERSHIP_API',
              verifiedBalanceUsd: Math.max(balance, equity),
              verifiedAtMs: Date.now(),
            });
          }
        }
      }

      return respond(200, {
        connected: true,
        sessionKey: accountSessionKey,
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
        leverage: info?.leverage ? `1:${info.leverage}` : '1:200',
        currency: info?.currency || 'USD',
        balanceSyncPending,
        partnerVerification,
      });
    } catch (err) {
      const message =
        err instanceof MetaApiNetworkError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gagal menghubungi server MT5 Cloud.';
      return respond(502, {
        connected: false,
        error: message,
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
    let discoveryRes: { ok: boolean; status: number; data: { access_point?: string; account_id?: string } | null; errorText: string };
    try {
      discoveryRes = await exnessSignedFetchJson<{ access_point?: string; account_id?: string }>(
        normalizedGateway,
        `/v1/trading/access-point?account_id=${cleanAccountId}`,
        'GET',
        cleanApiKey,
        signingKey
      );
    } catch (primaryErr) {
      if (normalizedGateway === 'https://api.exness.com') {
        discoveryRes = await exnessSignedFetchJson<{ access_point?: string; account_id?: string }>(
          'https://api.exness-api.com',
          `/v1/trading/access-point?account_id=${cleanAccountId}`,
          'GET',
          cleanApiKey,
          signingKey
        );
      } else {
        throw primaryErr;
      }
    }

    if (!discoveryRes.ok || !discoveryRes.data?.access_point) {
      const rawErr = discoveryRes.errorText || 'access_point tidak ditemukan.';
      const isInvalidApiKey =
        rawErr.includes('AUTH_INVALID_API_KEY') ||
        (discoveryRes.data as { code?: string } | null)?.code === 'AUTH_INVALID_API_KEY';

      const friendlyErr = isInvalidApiKey
        ? `Gateway URL (${normalizedGateway}) sudah benar dan merespons, tetapi Exness menolak Kunci API (AUTH_INVALID_API_KEY). Pastikan Kunci API dibuat di Wilayah Pribadi Trader (my.exness.com → Manajemen API), bukan portal Affiliate/Partners, dengan izin Trading untuk akun #${cleanAccountId}, tanpa blokir IP whitelist — atau gunakan tab "Login MT5 Mudah" untuk akun MT5 standar.`
        : `Host Discovery Exness gagal: ${rawErr}`;

      return res.status(discoveryRes.status >= 400 ? discoveryRes.status : 502).json({
        connected: false,
        error: friendlyErr,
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

    const baseSessionKey = String(sessionKey || '').trim();
    const accountSessionKey = caller?.uid
      ? `sess-${caller.uid}-${cleanAccountId}`
      : baseSessionKey.endsWith(`-${cleanAccountId}`)
        ? baseSessionKey
        : `${baseSessionKey}-${cleanAccountId}`;

    registerExnessSession(
      accountSessionKey,
      {
        method: 'exness_api',
        uid: caller?.uid,
        isAdmin: Boolean(caller?.isAdmin),
        exnessEmail: cleanExnessEmail,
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
      },
      caller?.uid
    );

    let partnerVerification: PartnerVerificationResult | null = null;
    if (resolvedAccountType === 'REAL' && caller?.isAdmin) {
      partnerVerification = {
        partnershipConfigured: true,
        partnershipMatched: true,
        ftdVerified: true,
        balanceVerified: true,
        autoVerified: true,
        verifiedBalanceUsd: Math.max(balance, equity),
        clientUid: caller.uid,
        matchedAccounts: [cleanAccountId],
        partnerNote: 'Akses Admin terverifikasi: koneksi Exness API tanpa syarat deposit minimal $100.',
      };
      referralVerifiedCache.set(getReferralCacheKey(caller.uid, cleanAccountId), {
        uid: caller.uid,
        accountLogin: cleanAccountId,
        exnessEmail: cleanExnessEmail || caller.email,
        clientUid: caller.uid,
        method: 'ADMIN_MANUAL',
        verifiedBalanceUsd: Math.max(balance, equity),
        verifiedAtMs: Date.now(),
      });
    } else if (resolvedAccountType === 'REAL' && caller) {
      const policy = await resolveAccountVerificationPolicy(
        caller,
        cleanAccountId,
        Boolean(reqIsAdditionalAccount)
      );

      if (policy.isAdditionalAccount) {
        partnerVerification = {
          partnershipConfigured: isExnessPartnershipConfigured(),
          partnershipMatched: policy.isManualApprovedAccount,
          ftdVerified: policy.isManualApprovedAccount,
          balanceVerified: policy.isManualApprovedAccount || Math.max(balance, equity) >= 100,
          autoVerified: policy.isManualApprovedAccount,
          requiresAdminApproval: !policy.isManualApprovedAccount,
          verifiedBalanceUsd: Math.max(balance, equity),
          clientUid: policy.perAccountDoc?.clientUid || '',
          matchedAccounts: policy.isManualApprovedAccount ? [cleanAccountId] : [],
          partnerNote: policy.isManualApprovedAccount
            ? `Akun tambahan #${cleanAccountId} telah diverifikasi & disetujui manual oleh Admin.`
            : 'Akun ke-2 dst wajib diverifikasi & disetujui manual oleh Admin sebelum dapat trading real.',
        };
        if (policy.isManualApprovedAccount) {
          referralVerifiedCache.set(getReferralCacheKey(caller.uid, cleanAccountId), {
            uid: caller.uid,
            accountLogin: cleanAccountId,
            exnessEmail: cleanExnessEmail,
            clientUid: policy.perAccountDoc?.clientUid || '',
            method: 'ADMIN_MANUAL',
            verifiedBalanceUsd: Math.max(balance, equity),
            verifiedAtMs: Date.now(),
          });
        }
      } else {
        partnerVerification = await verifyExnessPartnerReferral({
          exnessEmail: cleanExnessEmail,
          accountLogin: cleanAccountId,
          liveBalanceUsd: Math.max(balance, equity),
        });
        if (policy.isManualApprovedAccount && !partnerVerification.autoVerified) {
          partnerVerification = {
            ...partnerVerification,
            partnershipMatched: true,
            ftdVerified: true,
            balanceVerified: true,
            autoVerified: true,
            verifiedBalanceUsd: Math.max(balance, equity),
            matchedAccounts: [cleanAccountId],
            partnerNote: `Akun #${cleanAccountId} telah disetujui Admin.`,
          };
        }
        if (partnerVerification.autoVerified) {
          referralVerifiedCache.set(getReferralCacheKey(caller.uid, cleanAccountId), {
            uid: caller.uid,
            accountLogin: cleanAccountId,
            exnessEmail: cleanExnessEmail,
            clientUid: partnerVerification.clientUid,
            method: policy.isManualApprovedAccount ? 'ADMIN_MANUAL' : 'PARTNERSHIP_API',
            verifiedBalanceUsd: Math.max(balance, equity),
            verifiedAtMs: Date.now(),
          });
        }
      }
    }

    return res.json({
      connected: true,
      sessionKey: accountSessionKey,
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
      partnerVerification,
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

// Endpoint: Refresh live Exness account snapshot & open positions (works for BOTH Official Exness API & MetaApi MT5)
app.get('/api/exness/snapshot', async (req, res) => {
  const sessionKey = String(req.query.sessionKey || '');
  const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
  if (!session) {
    return res.status(401).json({ connected: false, error: 'Sesi Exness belum aktif.' });
  }

  try {
    if (session.method === 'metaapi') {
      const [infoRes, posRes, ordRes] = await Promise.all([
        metaApiFetchJson(
          `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/account-information`,
          session.apiToken,
          { method: 'GET' },
          7000
        ),
        metaApiFetchJson(
          `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/positions`,
          session.apiToken,
          { method: 'GET' },
          7000
        ).catch(() => ({ ok: false, status: 500, data: null })),
        metaApiFetchJson(
          `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/orders`,
          session.apiToken,
          { method: 'GET' },
          7000
        ).catch(() => ({ ok: false, status: 500, data: null })),
      ]);
      // Jurnal hasil real dari history deals broker (riwayat MT5), cache 30 dtk.
      const journalCache = (session as { journalCache?: { at: number; trades: unknown[] } })
        .journalCache;
      let journalTrades: unknown[] | null =
        journalCache && Date.now() - journalCache.at < 30_000 ? journalCache.trades : null;
      let journalError: string | null = null;
      if (!journalTrades) {
        try {
          const end = new Date(Date.now() + 24 * 3600_000).toISOString();
          const start = new Date(Date.now() - 180 * 24 * 3600_000).toISOString();
          const deals: BrokerDeal[] = [];
          for (let page = 0; page < 5; page++) {
            const dealsRes = await metaApiFetchJson(
              `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/history-deals/time/${start}/${end}?offset=${page * 1000}&limit=1000`,
              session.apiToken,
              { method: 'GET' },
              15000
            );
            if (!dealsRes.ok || !Array.isArray(dealsRes.data)) {
              throw new Error(`history-deals HTTP ${dealsRes.status}`);
            }
            deals.push(...(dealsRes.data as BrokerDeal[]));
            if (dealsRes.data.length < 1000) break;
          }
          const openIds = new Set(
            (Array.isArray(posRes.data) ? posRes.data : []).map((p: Record<string, unknown>) =>
              String(p.id || p.positionId || '')
            )
          );
          journalTrades = buildBrokerJournal(deals, openIds, canonicalizeBrokerSymbol);
          (session as { journalCache?: { at: number; trades: unknown[] } }).journalCache = {
            at: Date.now(),
            trades: journalTrades,
          };
        } catch {
          journalError =
            'Riwayat broker (history deals MT5) gagal diambil; jurnal real tidak ditampilkan dari tebakan client.';
          journalTrades = journalCache?.trades ?? null;
        }
      }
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

      setBrokerOpenCache(session, posRes.ok ? posRes.data : undefined, ordRes.ok ? ordRes.data : undefined);
      const rawPositions = Array.isArray(posRes.data) ? posRes.data : [];
      const positions = rawPositions.map((p: Record<string, unknown>) => {
        const rawSym = String(p.symbol || 'XAUUSD');
        const sideRaw = String(p.type || '').toUpperCase();
        return {
          positionId: String(p.id || p.positionId || ''),
          symbol: canonicalizeBrokerSymbol(rawSym) || rawSym,
          rawSymbol: rawSym,
          side: sideRaw.includes('SELL') ? 'SELL' : 'BUY',
          lot: Number(p.volume ?? 0.01),
          entryPrice: Number(p.openPrice ?? 0),
          currentPrice: Number(p.currentPrice ?? p.openPrice ?? 0),
          takeProfit: Number(p.takeProfit ?? 0),
          stopLoss: Number(p.stopLoss ?? 0),
          unrealizedPnl: Number(p.unrealizedProfit ?? p.profit ?? 0),
          openedAt: p.time ? Date.parse(String(p.time)) || Date.now() : Date.now(),
          comment: typeof p.comment === 'string' ? p.comment : '',
        };
      });

      const rawOrders = Array.isArray(ordRes.data) ? ordRes.data : [];
      const pendingOrders = rawOrders.map((o: Record<string, unknown>) => {
        const rawSym = String(o.symbol || 'XAUUSD');
        const typeRaw = String(o.type || '').toUpperCase();
        return {
          orderId: String(o.id || o.orderId || ''),
          symbol: canonicalizeBrokerSymbol(rawSym) || rawSym,
          rawSymbol: rawSym,
          side: typeRaw.includes('SELL') ? 'SELL' : 'BUY',
          type: typeRaw,
          lot: Number(o.volume ?? 0.01),
          openPrice: Number(o.openPrice ?? o.price ?? 0),
          takeProfit: Number(o.takeProfit ?? 0),
          stopLoss: Number(o.stopLoss ?? 0),
          openedAt: o.time ? Date.parse(String(o.time)) || Date.now() : Date.now(),
          comment: typeof o.comment === 'string' ? o.comment : '',
        };
      });

      return res.json({
        connected: true,
        balance,
        equity,
        margin,
        freeMargin,
        marginLevel,
        positionsCount: positions.length,
        positions,
        pendingOrdersCount: pendingOrders.length,
        pendingOrders,
        journalSource: 'broker',
        journalClosedTrades: journalTrades,
        journalError,
      });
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

    const rawPositions = Array.isArray(snapRes.data.positions) ? snapRes.data.positions : [];
    const positions = rawPositions.map((p) => {
      const rawSym = String(p.instrument || p.symbol || 'XAUUSD');
      const sideRaw = String(p.side || p.direction || '').toUpperCase();
      return {
        positionId: String(p.position_id || p.id || ''),
        symbol: canonicalizeBrokerSymbol(rawSym) || rawSym,
        rawSymbol: rawSym,
        side: sideRaw === 'SELL' ? 'SELL' : 'BUY',
        lot: Number(p.volume ?? 0.01),
        entryPrice: Number(p.open_price ?? p.price_open ?? p.price ?? 0),
        currentPrice: Number(p.current_price ?? p.price ?? p.open_price ?? 0),
        takeProfit: Number(p.take_profit_price ?? p.take_profit ?? 0),
        stopLoss: Number(p.stop_loss_price ?? p.stop_loss ?? 0),
        unrealizedPnl: Number(p.profit ?? p.unrealized_pnl ?? p.pnl ?? 0),
        openedAt: p.opened_at ? Date.parse(String(p.opened_at)) || Date.now() : Date.now(),
        comment: typeof p.comment === 'string' ? p.comment : '',
      };
    });

    return res.json({
      connected: true,
      balance,
      equity,
      margin: usedMargin,
      freeMargin,
      marginLevel,
      positionsCount: positions.length,
      ordersCount: Array.isArray(snapRes.data.orders) ? snapRes.data.orders.length : 0,
      positions,
    });
  } catch (err) {
    return res.status(502).json({
      connected: true,
      error: err instanceof Error ? err.message : 'Snapshot Exness gagal',
    });
  }
});



// Endpoint: harga + candle + spesifikasi simbol broker (MT5) untuk mode
// Real. Chart dan bot akun terhubung memakai harga ini, bukan feed umum.
app.get('/api/exness/broker-market', async (req, res) => {
  const sessionKey = String(req.query.sessionKey || '');
  const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
  if (!session) {
    return res.status(401).json({ connected: false, error: 'Sesi Exness belum aktif.' });
  }
  const symbol =
    String(req.query.symbol || 'XAUUSD')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '') || 'XAUUSD';
  const timeframe = String(req.query.timeframe || 'M15').toUpperCase();
  const limit = Math.min(Math.max(Number(req.query.limit || 200), 50), 500);
  if (session.method !== 'metaapi') {
    return res.status(501).json({
      connected: true,
      symbol,
      error: 'Harga broker langsung hanya tersedia untuk koneksi MT5 Cloud (MetaApi).',
    });
  }
  try {
    const brokerSymbol = await resolveMetaApiBrokerSymbol(session, symbol);
    const spec = await fetchMetaApiBrokerSpec(session, brokerSymbol);
    const [quote, candles] = await Promise.all([
      fetchMetaApiBrokerQuote(session, symbol, brokerSymbol, spec),
      fetchMetaApiBrokerCandles(session, brokerSymbol, timeframe, limit),
    ]);
    const now = Date.now();
    return res.json({
      connected: true,
      symbol,
      brokerSymbol,
      timeframe,
      quote,
      specification: spec,
      candles,
      candleSource: candles.length > 0 ? 'broker_metaapi' : 'unavailable',
      fetchedAt: now,
      fresh: Boolean(quote && now - quote.timestamp <= BROKER_PRICE_FRESH_MS),
      error: quote
        ? undefined
        : 'Harga broker tidak terbaca dari MetaApi. Bot Real menahan order baru sampai harga broker segar.',
    });
  } catch (err) {
    return res.status(502).json({
      connected: true,
      symbol,
      error: err instanceof Error ? err.message : 'Harga broker gagal diambil.',
    });
  }
});

// MetaApi trade: HTTP 200 BUKAN berarti order diterima broker. Respons
// membawa numericCode/stringCode retcode MT5; hanya kode sukses yang
// berarti order/posisi benar-benar dibuat. Kode lain = penolakan broker
// (simbol, harga, volume, margin, dll) dan harus diteruskan apa adanya.
const METAAPI_TRADE_SUCCESS_CODES = new Set([
  'ERR_NO_ERROR',
  'TRADE_RETCODE_PLACED',
  'TRADE_RETCODE_DONE',
  'TRADE_RETCODE_DONE_PARTIAL',
  'TRADE_RETCODE_NO_CHANGES',
]);
function parseMetaApiTradeResult(data: unknown): {
  success: boolean;
  numericCode?: number;
  stringCode?: string;
  message?: string;
  orderId?: string;
  positionId?: string;
} {
  const obj = (data || {}) as Record<string, unknown>;
  const numericCode = typeof obj.numericCode === 'number' ? obj.numericCode : undefined;
  const stringCode = typeof obj.stringCode === 'string' ? obj.stringCode : undefined;
  const success =
    (stringCode ? METAAPI_TRADE_SUCCESS_CODES.has(stringCode) : false) ||
    (numericCode !== undefined && [0, 10008, 10009, 10010, 10025].includes(numericCode));
  return {
    success,
    numericCode,
    stringCode,
    message: typeof obj.message === 'string' ? obj.message : undefined,
    orderId: obj.orderId != null ? String(obj.orderId) : undefined,
    positionId: obj.positionId != null ? String(obj.positionId) : undefined,
  };
}

// Setelah broker menyatakan sukses, buktikan order/posisi itu ada di
// terminal (posisi terbuka atau order pending). Tanpa bukti ini UI tidak
// boleh menampilkan toast sukses.
async function verifyMetaApiOrderExists(
  session: { bridgeEndpoint: string; metaApiAccountId?: string; apiToken: string },
  ids: Array<string | undefined>
): Promise<{
  kind: 'position' | 'pending';
  position?: { id: string; openPrice: number; takeProfit: number; stopLoss: number };
} | null> {
  const wanted = new Set(ids.filter(Boolean) as string[]);
  if (wanted.size === 0) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1200));
    const base = `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId || '')}`;
    const [posRes, ordRes] = await Promise.all([
      metaApiFetchJson(`${base}/positions`, session.apiToken, { method: 'GET' }, 7000).catch(
        () => ({ ok: false, status: 500, data: null })
      ),
      metaApiFetchJson(`${base}/orders`, session.apiToken, { method: 'GET' }, 7000).catch(
        () => ({ ok: false, status: 500, data: null })
      ),
    ]);
    const positions = Array.isArray(posRes.data) ? posRes.data : [];
    const found = positions.find((x: Record<string, unknown>) =>
      wanted.has(String(x.id ?? x.positionId ?? ''))
    ) as Record<string, unknown> | undefined;
    if (found) {
      return {
        kind: 'position',
        position: {
          id: String(found.id ?? found.positionId ?? ''),
          openPrice: Number(found.openPrice ?? 0),
          takeProfit: Number(found.takeProfit ?? 0),
          stopLoss: Number(found.stopLoss ?? 0),
        },
      };
    }
    const orders = Array.isArray(ordRes.data) ? ordRes.data : [];
    if (
      orders.some((x: Record<string, unknown>) => wanted.has(String(x.id ?? x.orderId ?? '')))
    ) {
      return { kind: 'pending' };
    }
  }
  return null;
}

// Endpoint: Exness Pre-Trade Risk Guard & Dual-Mode Order Proxy

// ---------------------------------------------------------------------------
// Penjaga eksekusi bot Real/Trial (bot hantu).
//
// Bukti 21 Des 12.17-12.19: di aplikasi hanya terdaftar 1 bot, tetapi
// posisi pola bot lama (L0 lot 0.02 TP $5.20 SL $8.80) bertambah sendiri.
// Akarnya: eksekusi berjalan di SETIAP tab/sesi client yang terbuka, dan
// daftar bot digabung union dari localStorage + cloud, jadi sesi lama/tab
// lain yang masih memegang bot yang sudah dihentikan/dihapus tetap membuka
// order. Server kini menjadi penentu:
// 1. Order wajib membawa botId + clientSessionId. Sesi lama (kode lama yang
//    tidak mengirim keduanya) ditolak — bot hantu dari tab lama mati.
// 2. Bot yang dihentikan/dihapus dicatat sebagai tombstone persisten per
//    pengguna; order dari botId itu ditolak selamanya dari sesi mana pun.
// 3. Lease eksekutor tunggal per pengguna+akun+simbol (TTL 45 detik,
//    diperbarui heartbeat client): dua tab/perangkat tidak bisa
//    mengeksekusi bersamaan dan menggandakan order/melewati batas.
// Setiap order yang lolos dicatat sumbernya (botId, seri, sesi) di log
// server dan dikembalikan ke client untuk log audit aplikasi.
// ---------------------------------------------------------------------------

interface BotExecGuardState {
  tombstones: Record<string, Record<string, number>>;
  leases: Record<
    string,
    { uid: string; clientSessionId: string; botIds: string[]; expiresAt: number }
  >;
}

const botExecGuardPath = path.join(demoDataDir, 'bot-execution-guard.json');
const BOT_EXEC_LEASE_TTL_MS = 90_000;

function loadBotExecGuard(): BotExecGuardState {
  try {
    const parsed = JSON.parse(fs.readFileSync(botExecGuardPath, 'utf8'));
    return {
      tombstones:
        parsed?.tombstones && typeof parsed.tombstones === 'object' ? parsed.tombstones : {},
      leases: parsed?.leases && typeof parsed.leases === 'object' ? parsed.leases : {},
    };
  } catch {
    return { tombstones: {}, leases: {} };
  }
}

const botExecGuard: BotExecGuardState = loadBotExecGuard();

function persistBotExecGuard(): void {
  try {
    fs.mkdirSync(demoDataDir, { recursive: true });
    const tmp = `${botExecGuardPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(botExecGuard), { mode: 0o600 });
    fs.renameSync(tmp, botExecGuardPath);
  } catch {
    // Lease tetap berlaku di memori instance ini (replicas=1); tombstone
    // yang gagal persisten dicatat agar tidak hilang diam-diam.
    console.warn('[bot-exec-guard] gagal menyimpan state penjaga eksekusi');
  }
}

function botExecLeaseKey(uid: string, sessionKey: string, symbol: string): string {
  return `${uid}|${sessionKey}|${symbol}`;
}

/** Klaim/perbarui lease. Mengembalikan false bila sesi lain yang memegang. */
function claimBotExecLease(
  uid: string,
  sessionKey: string,
  symbol: string,
  clientSessionId: string,
  botIds: string[],
  takeover = false
): boolean {
  const key = botExecLeaseKey(uid, sessionKey, symbol);
  const now = Date.now();
  const existing = botExecGuard.leases[key];
  // Tab yang menekan Reconnect Broker mengambil alih lease secara
  // eksplisit; sesi lama tidak mengunci eksekusi selamanya.
  if (
    !takeover &&
    existing &&
    existing.expiresAt > now &&
    existing.clientSessionId !== clientSessionId
  ) {
    return false;
  }
  botExecGuard.leases[key] = {
    uid,
    clientSessionId,
    botIds: botIds.slice(0, 20),
    expiresAt: now + BOT_EXEC_LEASE_TTL_MS,
  };
  persistBotExecGuard();
  return true;
}

app.post('/api/bots/executor-lease', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ ok: false, error: 'Masuk dengan Google terlebih dahulu.' });
  }
  const { clientSessionId, sessionKey, symbol, botIds, takeover } = req.body || {};
  const cleanSession = String(clientSessionId || '').trim().slice(0, 80);
  const cleanSymbol = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleanSession || !sessionKey || !cleanSymbol) {
    return res.status(400).json({ ok: false, error: 'Lease eksekutor tidak valid.' });
  }
  const cleanBotIds = (Array.isArray(botIds) ? botIds : [])
    .map((b: unknown) => String(b || '').slice(0, 80))
    .filter(Boolean);
  const tombstoned = cleanBotIds.filter(
    (id: string) => botExecGuard.tombstones[caller.uid]?.[id]
  );
  const aliveBotIds = cleanBotIds.filter((id: string) => !tombstoned.includes(id));
  const claimed = claimBotExecLease(
    caller.uid,
    String(sessionKey),
    cleanSymbol,
    cleanSession,
    aliveBotIds,
    takeover === true
  );
  const leaseNow = botExecGuard.leases[botExecLeaseKey(caller.uid, String(sessionKey), cleanSymbol)];
  return res.json({
    ok: claimed,
    heldByOther: !claimed,
    executorSession: leaseNow ? leaseNow.clientSessionId.slice(0, 13) : undefined,
    leaseExpiresAt: leaseNow?.expiresAt,
    tombstonedBotIds: Object.keys(botExecGuard.tombstones[caller.uid] || {}),
    leaseTtlMs: BOT_EXEC_LEASE_TTL_MS,
    error: claimed
      ? undefined
      : 'Bot di akun+simbol ini sedang dieksekusi sesi/tab lain. Tutup sesi lain itu atau tunggu lease-nya kedaluwarsa (maks 90 detik setelah sesi itu berhenti).',
  });
});

app.get('/api/bots/tombstones', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ ok: false, error: 'Masuk dengan Google terlebih dahulu.' });
  }
  return res.json({
    ok: true,
    tombstonedBotIds: Object.keys(botExecGuard.tombstones[caller.uid] || {}),
  });
});

app.post('/api/bots/tombstone', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ ok: false, error: 'Masuk dengan Google terlebih dahulu.' });
  }
  const botIds = (Array.isArray(req.body?.botIds) ? req.body.botIds : [req.body?.botId])
    .map((b: unknown) => String(b || '').trim().slice(0, 80))
    .filter(Boolean);
  if (botIds.length === 0) {
    return res.status(400).json({ ok: false, error: 'botId tidak valid.' });
  }
  if (!botExecGuard.tombstones[caller.uid]) botExecGuard.tombstones[caller.uid] = {};
  for (const id of botIds) {
    botExecGuard.tombstones[caller.uid][id] = Date.now();
  }
  // Lepaskan bot terhapus dari lease mana pun milik pengguna ini.
  for (const lease of Object.values(botExecGuard.leases)) {
    if (lease.uid === caller.uid) {
      lease.botIds = lease.botIds.filter((id) => !botIds.includes(id));
    }
  }
  persistBotExecGuard();
  const meta = Array.isArray(req.body?.bots) ? req.body.bots : [];
  const metaLabel = meta
    .map((b: any) =>
      [b?.serial, b?.name ? `"${String(b.name).slice(0, 60)}"` : '', b?.timeframe, b?.symbol]
        .filter(Boolean)
        .join(' ')
    )
    .filter(Boolean)
    .join('; ');
  console.log(
    `[bot-exec-guard] tombstone uid=${caller.uid.slice(0, 6)}… bot=${botIds.join(',')}${metaLabel ? ` ${metaLabel}` : ''} sesi=${String(req.body?.clientSessionId || '').slice(0, 13)}`
  );
  return res.json({ ok: true, tombstonedBotIds: botIds });
});

app.post('/api/exness/order', async (req, res) => {
  const {
    sessionKey,
    symbol,
    side,
    volumeLot,
    price,
    takeProfit,
    stopLoss,
    riskState,
    botId,
    botSerial,
    clientSessionId,
    maxOpenOrders,
    orderKind,
    limitPrice,
  } = req.body || {};
  // Pending limit/stop sungguhan di broker: level grid dipasang sekali
  // pada harga masuk terkunci dan diam menunggu tersentuh, bukan
  // proyeksi client yang trailing mengikuti harga.
  const cleanOrderKind =
    orderKind === 'limit' || orderKind === 'stop' ? orderKind : 'market';
  const cleanLimitPrice =
    typeof limitPrice === 'number' && Number.isFinite(limitPrice) && limitPrice > 0
      ? limitPrice
      : 0;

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

  // Penjaga bot hantu: order hanya dari bot terdaftar aktif di sesi
  // eksekutor tunggal. Sesi/tab lama tanpa botId+clientSessionId, bot
  // yang sudah dihentikan/dihapus (tombstone), dan sesi kedua yang bukan
  // pemegang lease ditolak di sini, apa pun keadaan client-nya.
  const cleanBotId = String(botId || '').trim().slice(0, 80);
  const cleanClientSession = String(clientSessionId || '').trim().slice(0, 80);
  const cleanBotSerial =
    typeof botSerial === 'string' && /^BOT-\d{3,4}$/.test(botSerial) ? botSerial : '';
  if (!cleanBotId || !cleanClientSession) {
    return res.status(403).json({
      executed: false,
      blockedBy: 'BOT_EXECUTOR_UNIDENTIFIED',
      error:
        'Order ditolak: sesi aplikasi ini tidak teridentifikasi sebagai eksekutor bot (kemungkinan tab/sesi lama). Muat ulang aplikasi; bot yang sudah dihentikan tidak boleh membuka order baru.',
    });
  }
  const orderCaller = await verifyFirebaseCaller(req);
  if (!orderCaller) {
    return res.status(401).json({
      executed: false,
      blockedBy: 'BOT_EXECUTOR_UNAUTHENTICATED',
      error: 'Order ditolak: masuk dengan Google terlebih dahulu.',
    });
  }
  if (botExecGuard.tombstones[orderCaller.uid]?.[cleanBotId]) {
    console.log(
      `[bot-exec-guard] order DITOLAK bot terhapus ${cleanBotSerial || cleanBotId} sesi=${cleanClientSession.slice(0, 8)}`
    );
    return res.status(403).json({
      executed: false,
      blockedBy: 'BOT_TOMBSTONED',
      error: `Order ditolak: bot ${cleanBotSerial || cleanBotId} sudah dihentikan/dihapus dan tidak boleh membuka order baru.`,
    });
  }
  const guardSymbol = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (
    !claimBotExecLease(orderCaller.uid, String(sessionKey), guardSymbol, cleanClientSession, [
      cleanBotId,
    ])
  ) {
    return res.status(409).json({
      executed: false,
      blockedBy: 'BOT_EXECUTOR_ELSEWHERE',
      error:
        'Order ditahan: bot di akun+simbol ini sedang dieksekusi sesi/tab lain. Tutup sesi lain itu supaya order tidak dobel.',
    });
  }
  const executionSource = {
    botId: cleanBotId,
    botSerial: cleanBotSerial || undefined,
    clientSessionId: cleanClientSession,
    engine: 'client',
  };
  console.log(
    `[bot-exec] order ${guardSymbol} ${side === 'SELL' ? 'SELL' : 'BUY'} ${volumeLot} lot oleh ${cleanBotSerial || cleanBotId} sesi=${cleanClientSession.slice(0, 8)}`
  );

  // Server-side enforcement for REAL accounts:
  // - Admin bypasses
  // - 1st account: Admin-approved OR Partnership API + $100+ balance
  // - 2nd+ additional account: strictly requires manual Admin approval for that specific accountLogin
  if (session.accountType === 'REAL') {
    const caller = await verifyFirebaseCaller(req);
    const uid = caller?.uid || session.uid || '';
    const sessionAccountLogin =
      session.method === 'metaapi' ? session.accountLogin : session.accountId;
    const cacheKey = uid ? getReferralCacheKey(uid, sessionAccountLogin) : '';
    const liveBalance = Math.max(session.lastBalance, session.lastEquity);
    let realAuthorized = Boolean(caller?.isAdmin || session.isAdmin);
    let blockedAsAdditional = false;

    if (!realAuthorized && caller) {
      const policy = await resolveAccountVerificationPolicy(caller, sessionAccountLogin, false);
      if (policy.isAdditionalAccount) {
        if (policy.isManualApprovedAccount) {
          referralVerifiedCache.set(cacheKey, {
            uid: caller.uid,
            accountLogin: sessionAccountLogin,
            exnessEmail: session.exnessEmail || caller.email,
            clientUid: policy.perAccountDoc?.clientUid || '',
            method: 'ADMIN_MANUAL',
            verifiedBalanceUsd: Math.max(
              liveBalance,
              policy.perAccountDoc?.verifiedBalanceUsd ?? 0
            ),
            verifiedAtMs: Date.now(),
          });
          realAuthorized = true;
        } else {
          blockedAsAdditional = true;
        }
      } else {
        if (cacheKey && referralVerifiedCache.has(cacheKey)) {
          const cached = referralVerifiedCache.get(cacheKey)!;
          if (
            cached.accountLogin === sessionAccountLogin &&
            (cached.method === 'ADMIN_MANUAL' || liveBalance >= 100)
          ) {
            realAuthorized = true;
          }
        }

        if (!realAuthorized && policy.isManualApprovedAccount) {
          referralVerifiedCache.set(cacheKey, {
            uid: caller.uid,
            accountLogin: sessionAccountLogin,
            exnessEmail: session.exnessEmail || caller.email,
            clientUid: policy.primaryDoc?.clientUid || '',
            method: 'ADMIN_MANUAL',
            verifiedBalanceUsd: Math.max(
              liveBalance,
              policy.primaryDoc?.verifiedBalanceUsd ?? 0
            ),
            verifiedAtMs: Date.now(),
          });
          realAuthorized = true;
        }
      }
    } else if (!realAuthorized && cacheKey && referralVerifiedCache.has(cacheKey)) {
      const cached = referralVerifiedCache.get(cacheKey)!;
      if (
        cached.accountLogin === sessionAccountLogin &&
        (cached.method === 'ADMIN_MANUAL' || liveBalance >= 100)
      ) {
        realAuthorized = true;
      }
    }

    if (!realAuthorized && !blockedAsAdditional) {
      const partnerCheck = await verifyExnessPartnerReferral({
        exnessEmail: session.exnessEmail || caller?.email,
        accountLogin: sessionAccountLogin,
        liveBalanceUsd: liveBalance,
      });
      if (partnerCheck.autoVerified) {
        if (cacheKey) {
          referralVerifiedCache.set(cacheKey, {
            uid,
            accountLogin: sessionAccountLogin,
            exnessEmail: session.exnessEmail || caller?.email || '',
            clientUid: partnerCheck.clientUid,
            method: 'PARTNERSHIP_API',
            verifiedBalanceUsd: liveBalance,
            verifiedAtMs: Date.now(),
          });
        }
        realAuthorized = true;
      }
    }

    if (!realAuthorized) {
      return res.status(403).json({
        executed: false,
        blockedBy: blockedAsAdditional
          ? 'ADDITIONAL_ACCOUNT_ADMIN_APPROVAL_REQUIRED'
          : 'REFERRAL_VERIFICATION_REQUIRED',
        error: blockedAsAdditional
          ? 'Trade Real diblokir: Akun tambahan ke-2 dst wajib diverifikasi & disetujui manual oleh Admin.'
          : 'Trade Real diblokir: Akun Exness Anda belum terverifikasi referral & deposit minimal $100 (via API Partnership atau persetujuan Admin).',
      });
    }
  }

  const cleanInstrument = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleanInstrument) {
    return res.status(400).json({ executed: false, error: 'Instrumen order tidak valid.' });
  }

  // Hard server-side exchange hours guard: never submit real/trial orders while market is closed
  const marketCheck = getServerMarketSessionStatus(cleanInstrument, Date.now());
  if (!marketCheck.isOpen) {
    return res.status(403).json({
      executed: false,
      blockedBy: 'MARKET_CLOSED',
      error: `Order ditolak: Pasar ${cleanInstrument} sedang tutup (${marketCheck.labelId}). Hanya instrumen Crypto yang aktif 24/7.`,
    });
  }

  try {
    if (session.method === 'metaapi') {
      const resolvedSymbol = await resolveMetaApiBrokerSymbol(session, cleanInstrument);
      // Order Real hanya dari harga broker segar: harga aplikasi (feed
      // umum) bisa selisih belasan dolar dari MT5 dan membuat TP/SL
      // ditolak INVALID_STOPS. Bila harga broker basi/tidak terbaca,
      // tahan order; bila harga klien jauh dari broker, tolak dan minta
      // segarkan. TP/SL terlalu dekat dilebarkan ke stopsLevel broker.
      const brokerSpec = await fetchMetaApiBrokerSpec(session, resolvedSymbol);
      const brokerQuote = await fetchMetaApiBrokerQuote(
        session,
        cleanInstrument,
        resolvedSymbol,
        brokerSpec
      );
      if (!brokerQuote || Date.now() - brokerQuote.timestamp > BROKER_PRICE_FRESH_MS) {
        return res.status(503).json({
          executed: false,
          confirmed: false,
          blockedBy: 'BROKER_PRICE_STALE',
          resolvedSymbol,
          error:
            'Order ditahan: harga broker MT5 belum segar/terbaca. Bot Real tidak membuka order dari harga basi; coba lagi setelah harga broker tampil.',
        });
      }
      if (
        cleanOrderKind === 'market' &&
        typeof price === 'number' &&
        Number.isFinite(price) &&
        price > 0 &&
        Math.abs(price - brokerQuote.mid) / brokerQuote.mid > 0.0025
      ) {
        return res.status(409).json({
          executed: false,
          confirmed: false,
          blockedBy: 'BROKER_PRICE_MISMATCH',
          resolvedSymbol,
          brokerPrice: brokerQuote.mid,
          error: `Order ditahan: harga aplikasi (${price}) selisih jauh dari harga broker ${resolvedSymbol} (${brokerQuote.mid}). Segarkan chart mode Real lalu coba lagi.`,
        });
      }
      if (cleanOrderKind !== 'market') {
        const isBuySide = side !== 'SELL';
        const crossed =
          !cleanLimitPrice ||
          (cleanOrderKind === 'limit' &&
            ((isBuySide && cleanLimitPrice >= brokerQuote.ask) ||
              (!isBuySide && cleanLimitPrice <= brokerQuote.bid))) ||
          (cleanOrderKind === 'stop' &&
            ((isBuySide && cleanLimitPrice <= brokerQuote.ask) ||
              (!isBuySide && cleanLimitPrice >= brokerQuote.bid)));
        if (crossed) {
          return res.status(409).json({
            executed: false,
            confirmed: false,
            blockedBy: 'PENDING_PRICE_CROSSED',
            resolvedSymbol,
            brokerPrice: brokerQuote.mid,
            error:
              'Harga level pending sudah terlewati harga broker; eksekutor memasang ulang pada anchor terkunci atau masuk market, bukan memasang pending basi.',
          });
        }
        if (Math.abs(cleanLimitPrice - brokerQuote.mid) / brokerQuote.mid > 0.05) {
          return res.status(409).json({
            executed: false,
            confirmed: false,
            blockedBy: 'PENDING_PRICE_IMPLAUSIBLE',
            resolvedSymbol,
            brokerPrice: brokerQuote.mid,
            error: 'Harga pending selisih terlalu jauh dari harga broker; order ditahan.',
          });
        }
      }
      const stopsReference =
        cleanOrderKind !== 'market' && cleanLimitPrice > 0
          ? { bid: cleanLimitPrice, ask: cleanLimitPrice }
          : { bid: brokerQuote.bid, ask: brokerQuote.ask };
      const adjustedStops = adjustStopsToBrokerMinimum({
        side: side === 'SELL' ? 'SELL' : 'BUY',
        bid: stopsReference.bid,
        ask: stopsReference.ask,
        takeProfit: typeof takeProfit === 'number' ? takeProfit : undefined,
        stopLoss: typeof stopLoss === 'number' ? stopLoss : undefined,
        minStopDistancePrice: brokerSpec?.minStopDistancePrice ?? 0,
        point: brokerSpec?.point ?? getServerSymbolMeta(cleanInstrument).point,
        digits: brokerSpec?.digits ?? getServerSymbolMeta(cleanInstrument).decimals,
      });
      // Anti-dobel didahulukan sebelum batas order: percobaan pasang
      // ulang pending yang SUDAH terpasang di broker adalah sukses
      // duplikat, bukan order baru yang ditahan "belum terbaca" /
      // batas penuh. Alasan basi sesudah pending terpasang (bukti
      // 21 Des 15.00-15.01) tidak boleh menahan order yang sah.
      if (cleanOrderKind !== 'market' && cleanBotSerial) {
        // Anti-dobel antar tab: pending seri+sisi+harga yang sama sudah
        // terpasang di broker = jangan pasang lagi.
        const existing = await fetchBrokerPendingForSerial(session, resolvedSymbol, cleanBotSerial).catch(
          () => []
        );
        const point = brokerSpec?.point ?? getServerSymbolMeta(cleanInstrument).point;
        const dup = existing.some(
          (o) =>
            o.side === (side === 'SELL' ? 'SELL' : 'BUY') &&
            Math.abs(o.openPrice - cleanLimitPrice) <= Math.max(point * 2, cleanLimitPrice * 0.0002)
        );
        if (dup) {
          return res.json({
            executed: true,
            confirmed: true,
            confirmedAs: 'pending',
            duplicate: true,
            resolvedSymbol,
            brokerPrice: brokerQuote.mid,
            executionSource,
          });
        }
      }
      // Batas order bot ditegakkan SEBELUM order terkirim, dari keadaan
      // broker saat ini: posisi terbuka + pending BOT INI (komentar
      // MiraTrade-BOT-xxx). Banyak bot boleh aktif di akun+simbol sama,
      // jadi order bot lain tidak menahan bot ini. Hitungan client saja
      // dulu terlampaui (5-6 terbuka dari maksimum 4) karena snapshot
      // berkedip dan posisi tanpa atribusi tak terhitung.
      const cleanMaxOpen =
        typeof maxOpenOrders === 'number' && Number.isFinite(maxOpenOrders)
          ? Math.max(1, Math.min(100, Math.round(maxOpenOrders)))
          : 0;
      if (cleanMaxOpen > 0) {
        const openState = await fetchBrokerOpenCount(session, resolvedSymbol, cleanMaxOpen, cleanBotSerial);
        if (!openState) {
          return res.status(503).json({
            executed: false,
            confirmed: false,
            blockedBy: 'BOT_ORDER_LIMIT_UNVERIFIED',
            resolvedSymbol,
            error:
              'Order ditahan: jumlah posisi/pending broker belum terbaca, jadi batas order bot tidak bisa dipastikan. Coba lagi sebentar.',
          });
        }
        const brokerOpenCount = openState.count;
        if (brokerOpenCount >= cleanMaxOpen) {
          console.log(
            `[bot-exec-guard] order DITAHAN batas ${cleanBotSerial || cleanBotId}: ${brokerOpenCount} terbuka+pending dari maksimum ${cleanMaxOpen} (sumber ${openState.source}, umur ${openState.ageMs}ms)`
          );
          return res.status(409).json({
            executed: false,
            confirmed: false,
            blockedBy: 'BOT_ORDER_LIMIT',
            resolvedSymbol,
            error: `Order ditahan: batas order bot ${cleanBotSerial || cleanBotId} tercapai (${brokerOpenCount} terbuka+pending dari maksimum ${cleanMaxOpen}). Order baru jalan lagi setelah ada yang tertutup.`,
          });
        }
      }
      const targetUrl = `${session.bridgeEndpoint}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/trade`;
      const tradeRes = await metaApiFetchJson(
        targetUrl,
        session.apiToken,
        {
          method: 'POST',
          body: JSON.stringify({
            actionType:
              cleanOrderKind === 'limit'
                ? side === 'SELL'
                  ? 'ORDER_TYPE_SELL_LIMIT'
                  : 'ORDER_TYPE_BUY_LIMIT'
                : cleanOrderKind === 'stop'
                  ? side === 'SELL'
                    ? 'ORDER_TYPE_SELL_STOP'
                    : 'ORDER_TYPE_BUY_STOP'
                  : side === 'SELL'
                    ? 'ORDER_TYPE_SELL'
                    : 'ORDER_TYPE_BUY',
            symbol: resolvedSymbol,
            volume: volumeLot,
            ...(cleanOrderKind !== 'market' && cleanLimitPrice > 0
              ? { openPrice: cleanLimitPrice }
              : {}),
            takeProfit: adjustedStops.takeProfit,
            stopLoss: adjustedStops.stopLoss,
            comment: cleanBotSerial ? `MiraTrade-${cleanBotSerial}` : 'MiraTrade-AI',
          }),
        },
        7000
      );

      const tradeResult = parseMetaApiTradeResult(tradeRes.data);
      if (!tradeRes.ok || !tradeResult.success) {
        const rawMsg =
          tradeResult.message ||
          tradeResult.stringCode ||
          'Order MT5 Exness ditolak';
        return res.status(tradeRes.ok ? 422 : tradeRes.status >= 400 ? tradeRes.status : 502).json({
          executed: false,
          confirmed: false,
          brokerCode: tradeResult.stringCode,
          brokerNumericCode: tradeResult.numericCode,
          resolvedSymbol,
          error: `Order ditolak broker (${resolvedSymbol}): ${formatBrokerOrderError(rawMsg, session.lastBalance)}${tradeResult.stringCode ? ` [${tradeResult.stringCode}]` : ''}`,
        });
      }

      const orderId = tradeResult.orderId || '';
      const positionId = tradeResult.positionId || orderId;
      const verified = await verifyMetaApiOrderExists(session, [positionId, orderId]);
      const confirmedAs = verified?.kind ?? null;
      // TP/SL klien dihitung dari harga quote sebelum order dikirim; harga
      // fill aktual broker bisa bergeser (latensi/slippage) sehingga jarak
      // TP dari entry berubah-ubah dan tidak sesuai pengaturan. Selaraskan
      // TP/SL ke entry fill aktual dengan jarak yang sama persis seperti
      // yang diminta klien (|TP - hargaKlien|), lalu jaga jarak minimum
      // stopsLevel broker. Kegagalan modify tidak membatalkan order yang
      // sudah terkonfirmasi; dilaporkan apa adanya lewat stopsAligned.
      let stopsAligned = false;
      let finalTakeProfit = adjustedStops.takeProfit;
      let finalStopLoss = adjustedStops.stopLoss;
      const fill = verified?.position;
      if (
        confirmedAs === 'position' &&
        fill &&
        fill.openPrice > 0 &&
        typeof price === 'number' &&
        price > 0
      ) {
        const digits = brokerSpec?.digits ?? getServerSymbolMeta(cleanInstrument).decimals;
        const point = brokerSpec?.point ?? getServerSymbolMeta(cleanInstrument).point;
        const minDist = (brokerSpec?.minStopDistancePrice ?? 0) + point;
        const intendedTpDist =
          typeof takeProfit === 'number' && takeProfit > 0
            ? Math.max(Math.abs(takeProfit - price), adjustedStops.adjusted ? minDist : 0)
            : 0;
        const intendedSlDist =
          typeof stopLoss === 'number' && stopLoss > 0
            ? Math.max(Math.abs(stopLoss - price), adjustedStops.adjusted ? minDist : 0)
            : 0;
        const isBuy = side !== 'SELL';
        const target = adjustStopsToBrokerMinimum({
          side: isBuy ? 'BUY' : 'SELL',
          bid: brokerQuote.bid,
          ask: brokerQuote.ask,
          takeProfit:
            intendedTpDist > 0
              ? fill.openPrice + (isBuy ? intendedTpDist : -intendedTpDist)
              : undefined,
          stopLoss:
            intendedSlDist > 0
              ? fill.openPrice + (isBuy ? -intendedSlDist : intendedSlDist)
              : undefined,
          minStopDistancePrice: brokerSpec?.minStopDistancePrice ?? 0,
          point,
          digits,
        });
        const differs =
          Math.abs((target.takeProfit ?? 0) - fill.takeProfit) > point / 2 ||
          Math.abs((target.stopLoss ?? 0) - fill.stopLoss) > point / 2;
        if (!differs) {
          stopsAligned = true;
          finalTakeProfit = fill.takeProfit || finalTakeProfit;
          finalStopLoss = fill.stopLoss || finalStopLoss;
        } else {
          const modRes = await metaApiFetchJson(
            targetUrl,
            session.apiToken,
            {
              method: 'POST',
              body: JSON.stringify({
                actionType: 'POSITION_MODIFY',
                positionId: fill.id || positionId,
                takeProfit: target.takeProfit,
                stopLoss: target.stopLoss,
              }),
            },
            7000
          ).catch(() => ({ ok: false, status: 500, data: null }));
          const modResult = parseMetaApiTradeResult(modRes.data);
          stopsAligned = Boolean(modRes.ok && modResult.success);
          if (stopsAligned) {
            finalTakeProfit = target.takeProfit;
            finalStopLoss = target.stopLoss;
          }
        }
      }
      return res.json({
        executed: true,
        confirmed: confirmedAs !== null,
        confirmedAs,
        stopsAligned,
        fillPrice: fill?.openPrice,
        orderId,
        positionId,
        resolvedSymbol,
        brokerCode: tradeResult.stringCode,
        brokerPrice: brokerQuote.mid,
        stopsAdjusted: adjustedStops.adjusted,
        adjustedTakeProfit: finalTakeProfit,
        adjustedStopLoss: finalStopLoss,
        executionSource,
        payload: tradeRes.data,
      });
    }

    // Official Exness API route
    if (cleanOrderKind !== 'market') {
      return res.status(501).json({
        executed: false,
        confirmed: false,
        blockedBy: 'PENDING_UNSUPPORTED_ROUTE',
        error:
          'Pending limit/stop hanya didukung jalur MetaApi; jalur Exness API resmi belum mendukungnya, order tidak dikirim sebagai market diam-diam.',
      });
    }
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
      comment: cleanBotSerial ? `MiraTrade-${cleanBotSerial}` : 'MiraTrade-AI',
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
        error: formatBrokerOrderError(tradeRes.errorText || 'Order ditolak oleh Exness API.', session.lastBalance),
      });
    }

    return res.json({
      executed: true,
      orderId: tradeRes.data?.operation_id || idempotencyKey,
      positionId: tradeRes.data?.operation_id || idempotencyKey,
      resolvedSymbol: cleanInstrument,
      clientRequestId: tradeRes.data?.client_request_id || idempotencyKey,
      executionSource,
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
  const { sessionKey, positionId, symbol } = req.body || {};
  const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
  const cleanPosId = String(positionId || '').trim();
  if (!session || !/^[a-zA-Z0-9_-]{1,80}$/.test(cleanPosId)) {
    return res.json({ closed: false, error: 'Sesi atau ID posisi Exness tidak valid.' });
  }
  const cleanSym = String(symbol || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleanSym) {
    const marketCheck = getServerMarketSessionStatus(cleanSym, Date.now());
    if (!marketCheck.isOpen) {
      return res.status(403).json({
        closed: false,
        blockedBy: 'MARKET_CLOSED',
        error: `Posisi ${cleanSym} tidak dapat ditutup saat pasar sedang tutup (${marketCheck.labelId}).`,
      });
    }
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
      const closeResult = parseMetaApiTradeResult(closeRes.data);
      return res.json({
        closed: closeRes.ok && closeResult.success,
        brokerCode: closeResult.stringCode,
        error:
          closeRes.ok && closeResult.success
            ? undefined
            : `Penutupan ditolak broker: ${closeResult.message || closeResult.stringCode || 'tidak diketahui'}`,
        payload: closeRes.data,
      });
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

app.post('/api/exness/restore', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ connected: false, error: 'Authentication required' });
  }

  const rawSessionKey = String(req.body?.sessionKey || '').trim();
  const cleanAccountId = String(req.body?.accountLogin || '').trim().replace(/^#/, '');
  const cleanServer = String(req.body?.serverName || '').trim();
  const requestedMethod = String(req.body?.connectionMethod || '').trim();

  // 1) Look up active in-memory session by sessionKey or (caller.uid, accountLogin)
  const found = findExnessSessionForCaller(caller.uid, rawSessionKey, cleanAccountId);
  const session = found?.session;

  if (session && found) {
    const activeKey = found.key;
    if (!session.uid) session.uid = caller.uid;
    registerExnessSession(activeKey, session, caller.uid);

    try {
      if (session.method === 'metaapi') {
        const infoAttempt = await fetchMetaApiAccountInfoCrossRegion(
          session.metaApiAccountId,
          session.apiToken,
          session.region || 'london',
          { rounds: 1, timeoutMs: 7000 }
        );
        if (infoAttempt.info) {
          const info = infoAttempt.info;
          session.region = infoAttempt.region;
          session.bridgeEndpoint = infoAttempt.clientBase;
          session.lastBalance = Number(info.balance ?? session.lastBalance);
          session.lastEquity = Number(info.equity ?? session.lastBalance);
          const margin = Number(info.margin ?? 0);
          const freeMargin = Number(info.freeMargin ?? Math.max(0, session.lastEquity - margin));
          const marginLevel = Number(info.marginLevel ?? 1000);
          return res.json({
            connected: true,
            restored: true,
            sessionKey: activeKey,
            connectionMethod: 'metaapi',
            accountLogin: session.accountLogin,
            metaApiAccountId: session.metaApiAccountId,
            region: session.region,
            bridgeEndpoint: session.bridgeEndpoint,
            serverName: session.serverName,
            accountType: session.accountType,
            balance: session.lastBalance,
            equity: session.lastEquity,
            margin,
            freeMargin,
            marginLevel,
            leverage: info.leverage ? `1:${info.leverage}` : '1:200',
            currency: info.currency || 'USD',
            balanceSyncPending: false,
            realTradeAllowed: Boolean(caller.isAdmin || session.accountType === 'TRIAL'),
          });
        }
        return res.json({
          connected: true,
          restored: true,
          sessionKey: activeKey,
          connectionMethod: 'metaapi',
          accountLogin: session.accountLogin,
          metaApiAccountId: session.metaApiAccountId,
          region: session.region,
          bridgeEndpoint: session.bridgeEndpoint,
          serverName: session.serverName,
          accountType: session.accountType,
          balance: session.lastBalance,
          equity: session.lastEquity,
          margin: 0,
          freeMargin: session.lastEquity,
          marginLevel: 1000,
          leverage: '1:200',
          currency: 'USD',
          balanceSyncPending: true,
          realTradeAllowed: Boolean(caller.isAdmin || session.accountType === 'TRIAL'),
        });
      }

      // Official Exness API active session restore
      const snapRes = await exnessSignedFetchJson<{
        account_state?: { balance?: string; equity?: string; used_margin?: string };
      }>(
        session.accessPoint,
        `/v1/trading/accounts/${session.accountId}/snapshot`,
        'GET',
        session.apiKey,
        session.privateKey
      );
      if (snapRes.ok && snapRes.data?.account_state) {
        session.lastBalance = Number(snapRes.data.account_state.balance ?? session.lastBalance);
        session.lastEquity = Number(snapRes.data.account_state.equity ?? session.lastBalance);
      }
      const usedMargin = Number(snapRes.data?.account_state?.used_margin ?? 0);
      const freeMargin = Math.max(0, session.lastEquity - usedMargin);
      const marginLevel = usedMargin > 0 ? (session.lastEquity / usedMargin) * 100 : 1000;

      return res.json({
        connected: true,
        restored: true,
        sessionKey: activeKey,
        connectionMethod: 'exness_api',
        accountLogin: session.accountId,
        accountName: session.accountName,
        accountType: session.accountType,
        accessPoint: session.accessPoint,
        gatewayUrl: session.gatewayUrl,
        bridgeEndpoint: session.gatewayUrl,
        serverName: 'Exness-Official-API',
        balance: session.lastBalance,
        equity: session.lastEquity,
        margin: usedMargin,
        freeMargin,
        marginLevel,
        leverage: '1:200',
        currency: 'USD',
        realTradeAllowed: Boolean(caller.isAdmin || session.accountType === 'TRIAL'),
      });
    } catch {
      return res.json({
        connected: true,
        restored: true,
        sessionKey: activeKey,
        connectionMethod: session.method,
        accountLogin: session.method === 'metaapi' ? session.accountLogin : session.accountId,
        serverName: session.method === 'metaapi' ? session.serverName : 'Exness-Official-API',
        accountType: session.accountType,
        balance: session.lastBalance,
        equity: session.lastEquity,
        margin: 0,
        freeMargin: session.lastEquity,
        marginLevel: 1000,
        leverage: '1:200',
        currency: 'USD',
        realTradeAllowed: Boolean(caller.isAdmin || session.accountType === 'TRIAL'),
      });
    }
  }

  // 2) Secure MetaApi cloud re-attach (survives backend restart & cross-device open)
  const masterToken = process.env.METAAPI_MASTER_TOKEN?.trim();
  if (
    requestedMethod !== 'exness_api' &&
    /^[1-9][0-9]*$/.test(cleanAccountId) &&
    cleanServer.toLowerCase().includes('exness') &&
    masterToken &&
    masterToken !== 'MY_METAAPI_MASTER_TOKEN'
  ) {
    try {
      const policy = await resolveAccountVerificationPolicy(caller, cleanAccountId, false);
      // Akun Trial (uang virtual) boleh re-attach otomatis setelah
      // muat ulang/restart tanpa cek partner: server Trial adalah
      // buktinya, dan sesi hanya didaftarkan bila akun benar-benar
      // terdaftar DEPLOYED+CONNECTED di MetaApi di bawah.
      const isTrialServer = cleanServer.toLowerCase().includes('trial');
      let isAuthorizedReattach = Boolean(
        caller.isAdmin || policy.isManualApprovedAccount || isTrialServer
      );

      if (!isAuthorizedReattach && !policy.isAdditionalAccount) {
        const partnerCheck = await verifyExnessPartnerReferral({
          exnessEmail: caller.email,
          accountLogin: cleanAccountId,
        });
        isAuthorizedReattach =
          partnerCheck.partnershipMatched &&
          partnerCheck.matchedAccounts.includes(cleanAccountId);
      }

      if (isAuthorizedReattach) {
        const listRes = await metaApiFetchJson(
          `${METAAPI_PROVISIONING_BASE}/users/current/accounts`,
          masterToken
        );
        if (listRes.ok && Array.isArray(listRes.data)) {
          type MetaApiAcc = {
            _id?: string;
            id?: string;
            login?: string | number;
            server?: string;
            state?: string;
            connectionStatus?: string;
            region?: string;
          };
          const matched = (listRes.data as MetaApiAcc[]).find(
            (a) =>
              String(a.login || '').trim() === cleanAccountId &&
              String(a.server || '').trim().toLowerCase() === cleanServer.toLowerCase()
          );
          const metaApiAccountId = matched ? String(matched._id || matched.id || '') : '';
          if (metaApiAccountId) {
            let accState = matched?.state || 'CREATED';
            let connectionStatus = matched?.connectionStatus || 'DISCONNECTED';
            let region = matched?.region || 'london';
            if (accState !== 'DEPLOYED') {
              await metaApiFetchJson(
                `${METAAPI_PROVISIONING_BASE}/users/current/accounts/${encodeURIComponent(metaApiAccountId)}/deploy`,
                masterToken,
                { method: 'POST' },
                7000
              ).catch(() => null);
            }
            // Segarkan detail meski sudah CONNECTED: region/state bisa
            // berubah setelah redeploy/full redundancy.
            const detailRes = await metaApiFetchJson(
              `${METAAPI_PROVISIONING_BASE}/users/current/accounts/${encodeURIComponent(metaApiAccountId)}`,
              masterToken,
              {},
              15000
            ).catch(() => null);
            if (detailRes?.ok && detailRes.data && !Array.isArray(detailRes.data)) {
              const d = detailRes.data as {
                state?: string;
                connectionStatus?: string;
                region?: string;
              };
              if (d.state) accState = d.state;
              if (d.connectionStatus) connectionStatus = d.connectionStatus;
              if (d.region) region = d.region;
            }
            const infoAttempt = await fetchMetaApiAccountInfoCrossRegion(
              metaApiAccountId,
              masterToken,
              region,
              { rounds: 2, timeoutMs: 7000 }
            );
            region = infoAttempt.region;
            const clientBase = infoAttempt.clientBase;
            const info = infoAttempt.info;
            const balanceSyncPending = !info;
            if (info || (accState === 'DEPLOYED' && connectionStatus === 'CONNECTED')) {
              const resolvedAccType: 'REAL' | 'TRIAL' =
                cleanServer.toLowerCase().includes('trial') ? 'TRIAL' : 'REAL';
              const knownBalance = Number(req.body?.lastKnownBalance);
              const knownEquity = Number(req.body?.lastKnownEquity);
              const fallbackBalance =
                Number.isFinite(knownBalance) && knownBalance > 0 ? knownBalance : 0;
              const balance = Number(info?.balance ?? fallbackBalance);
              const equity = Number(
                info?.equity ??
                  (Number.isFinite(knownEquity) && knownEquity > 0 ? knownEquity : balance)
              );
              const margin = Number(info?.margin ?? 0);
              const freeMargin = Number(info?.freeMargin ?? Math.max(0, equity - margin));
              const marginLevel = Number(info?.marginLevel ?? 1000);
              const activeKey = `sess-${caller.uid}-${cleanAccountId}`;

              registerExnessSession(
                activeKey,
                {
                  method: 'metaapi',
                  uid: caller.uid,
                  isAdmin: Boolean(caller.isAdmin),
                  exnessEmail: caller.email,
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
                },
                caller.uid
              );

              return res.json({
                connected: true,
                restored: true,
                sessionKey: activeKey,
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
                leverage: info?.leverage ? `1:${info.leverage}` : '1:200',
                currency: info?.currency || 'USD',
                balanceSyncPending,
                realTradeAllowed: Boolean(
                  caller.isAdmin || policy.isManualApprovedAccount || resolvedAccType === 'TRIAL'
                ),
              });
            }
          }
        }
      }
    } catch {
      // fall through cleanly to NO_ACTIVE_SESSION
    }
  }

  return res.json({
    connected: false,
    reason: requestedMethod === 'exness_api' ? 'SIGNING_KEY_REQUIRED' : 'NO_ACTIVE_SESSION',
  });
});

app.post('/api/exness/disconnect', async (req, res) => {
  const caller = await verifyFirebaseCaller(req).catch(() => null);
  const { sessionKey, accountLogin } = req.body || {};
  const cleanAccountId = String(accountLogin || '').trim().replace(/^#/, '');
  const found =
    caller?.uid
      ? findExnessSessionForCaller(
          caller.uid,
          typeof sessionKey === 'string' ? sessionKey.trim() : '',
          cleanAccountId
        )
      : null;
  const resolvedKey =
    found?.key ||
    (typeof sessionKey === 'string' && sessionKey.trim()) ||
    (caller?.uid ? exnessSessionsByUid.get(caller.uid) : '') ||
    '';
  const session = found?.session || (resolvedKey ? exnessSessions.get(resolvedKey) : undefined);
  if (session?.method === 'metaapi') {
    await metaApiFetchJson(
      `${METAAPI_PROVISIONING_BASE}/users/current/accounts/${encodeURIComponent(session.metaApiAccountId)}/undeploy`,
      session.apiToken,
      { method: 'POST' },
      5000
    ).catch(() => null);
  }
  unregisterExnessSession(resolvedKey, caller?.uid || session?.uid);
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

// Endpoint: Option 3 Hybrid Exness Referral + $100 Deposit Verification (Partnership API + Firestore Admin Queue)
app.post('/api/exness/verify-referral', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'Authentication required. Please sign in with Google first.' });
  }

  const exnessEmail = String(req.body?.exnessEmail || caller.email || '').trim().toLowerCase();
  const accountLogin = String(req.body?.accountLogin || '').trim().replace(/^#/, '');
  const reqIsAdditional = Boolean(req.body?.isAdditionalAccount);
  const sessionKey = String(req.body?.sessionKey || '').trim();
  const activeSession = sessionKey ? exnessSessions.get(sessionKey) : undefined;

  const liveBalanceUsd = activeSession
    ? Math.max(activeSession.lastBalance, activeSession.lastEquity)
    : undefined;

  if (caller.isAdmin) {
    referralVerifiedCache.set(getReferralCacheKey(caller.uid, accountLogin), {
      uid: caller.uid,
      accountLogin,
      exnessEmail: exnessEmail || caller.email,
      clientUid: caller.uid,
      method: 'ADMIN_MANUAL',
      verifiedBalanceUsd: liveBalanceUsd ?? 0,
      verifiedAtMs: Date.now(),
    });

    return res.json({
      status: 'APPROVED',
      verificationMethod: 'ADMIN_MANUAL',
      realTradeAllowed: true,
      isAdmin: true,
      partnershipConfigured: true,
      partnershipMatched: true,
      ftdVerified: true,
      balanceVerified: true,
      verifiedBalanceUsd: liveBalanceUsd ?? 0,
      clientUid: caller.uid,
      matchedAccounts: accountLogin ? [accountLogin] : [],
      partnerNote:
        'Akses Admin Eksklusif (de.madjor.ryo@gmail.com): Koneksi Exness API & Trade Real aktif tanpa syarat referral atau minimal deposit $100.',
      reviewedByEmail: caller.email,
      reviewedAtMs: Date.now(),
      checkedAtMs: Date.now(),
    });
  }

  const policy = await resolveAccountVerificationPolicy(caller, accountLogin, reqIsAdditional);

  if (policy.isAdditionalAccount) {
    const perDoc = policy.perAccountDoc;
    if (policy.isManualApprovedAccount && perDoc) {
      referralVerifiedCache.set(getReferralCacheKey(caller.uid, accountLogin), {
        uid: caller.uid,
        accountLogin,
        exnessEmail: exnessEmail || perDoc.exnessEmail,
        clientUid: perDoc.clientUid || '',
        method: 'ADMIN_MANUAL',
        verifiedBalanceUsd: Math.max(liveBalanceUsd ?? 0, perDoc.verifiedBalanceUsd),
        verifiedAtMs: Date.now(),
      });

      return res.json({
        status: 'APPROVED',
        verificationMethod: 'ADMIN_MANUAL',
        realTradeAllowed: true,
        requiresAdminApproval: false,
        isAdmin: false,
        partnershipConfigured: isExnessPartnershipConfigured(),
        partnershipMatched: true,
        ftdVerified: true,
        balanceVerified: true,
        verifiedBalanceUsd: Math.max(liveBalanceUsd ?? 0, perDoc.verifiedBalanceUsd),
        clientUid: perDoc.clientUid || '',
        matchedAccounts: accountLogin ? [accountLogin] : [],
        partnerNote:
          perDoc.partnerNote ||
          `Akun tambahan #${accountLogin} telah diverifikasi & disetujui manual oleh Admin.`,
        reviewedByEmail: perDoc.reviewedByEmail,
        reviewedAtMs: perDoc.reviewedAtMs,
        checkedAtMs: Date.now(),
      });
    }

    const effectiveStatus =
      perDoc?.status === 'REJECTED'
        ? 'REJECTED'
        : perDoc?.status === 'PENDING_ADMIN'
          ? 'PENDING_ADMIN'
          : 'UNVERIFIED';

    return res.json({
      status: effectiveStatus,
      verificationMethod: perDoc?.verificationMethod || 'NONE',
      realTradeAllowed: false,
      requiresAdminApproval: true,
      isAdmin: false,
      partnershipConfigured: isExnessPartnershipConfigured(),
      partnershipMatched: false,
      ftdVerified: false,
      balanceVerified: (liveBalanceUsd ?? 0) >= 100,
      verifiedBalanceUsd: liveBalanceUsd ?? perDoc?.verifiedBalanceUsd ?? 0,
      clientUid: perDoc?.clientUid || '',
      matchedAccounts: [],
      partnerNote:
        effectiveStatus === 'REJECTED' && perDoc?.partnerNote
          ? perDoc.partnerNote
          : 'Akun ke-2 dst wajib diverifikasi & disetujui manual oleh Admin sebelum dapat trading real.',
      reviewedByEmail: perDoc?.reviewedByEmail || '',
      reviewedAtMs: perDoc?.reviewedAtMs || 0,
      checkedAtMs: Date.now(),
    });
  }

  const partnerResult = await verifyExnessPartnerReferral({
    exnessEmail,
    accountLogin,
    liveBalanceUsd,
  });
  const firestoreDoc = policy.primaryDoc;

  if (partnerResult.autoVerified) {
    referralVerifiedCache.set(getReferralCacheKey(caller.uid, accountLogin), {
      uid: caller.uid,
      accountLogin,
      exnessEmail,
      clientUid: partnerResult.clientUid,
      method: 'PARTNERSHIP_API',
      verifiedBalanceUsd: partnerResult.verifiedBalanceUsd,
      verifiedAtMs: Date.now(),
    });

    return res.json({
      status: 'AUTO_VERIFIED',
      verificationMethod: 'PARTNERSHIP_API',
      realTradeAllowed: true,
      isAdmin: caller.isAdmin,
      ...partnerResult,
      checkedAtMs: Date.now(),
    });
  }

  if (firestoreDoc?.status === 'APPROVED') {
    const lockedLogin = /^[1-9][0-9]*$/.test(firestoreDoc.accountLogin)
      ? firestoreDoc.accountLogin
      : accountLogin;
    const rawNote = String(firestoreDoc.partnerNote || '').trim();
    const isStalePendingNote =
      !rawNote ||
      /belum terdeteksi|belum tercatat|menunggu verifikasi|menunggu konfirmasi/i.test(rawNote);
    const cleanApprovedNote = isStalePendingNote
      ? 'Disetujui Admin: Referral Exness & deposit min. $100 terverifikasi.'
      : rawNote;

    referralVerifiedCache.set(getReferralCacheKey(caller.uid, lockedLogin), {
      uid: caller.uid,
      accountLogin: lockedLogin,
      exnessEmail: exnessEmail || firestoreDoc.exnessEmail,
      clientUid: partnerResult.clientUid || firestoreDoc.clientUid,
      method: 'ADMIN_MANUAL',
      verifiedBalanceUsd: Math.max(
        liveBalanceUsd ?? 0,
        firestoreDoc.verifiedBalanceUsd,
        partnerResult.verifiedBalanceUsd
      ),
      verifiedAtMs: Date.now(),
    });

    return res.json({
      status: 'APPROVED',
      verificationMethod: 'ADMIN_MANUAL',
      realTradeAllowed: true,
      isAdmin: caller.isAdmin,
      partnershipConfigured: partnerResult.partnershipConfigured,
      partnershipMatched: partnerResult.partnershipMatched || firestoreDoc.partnershipMatched,
      ftdVerified: partnerResult.ftdVerified || firestoreDoc.ftdVerified,
      balanceVerified: true,
      verifiedBalanceUsd: Math.max(
        liveBalanceUsd ?? 0,
        firestoreDoc.verifiedBalanceUsd,
        partnerResult.verifiedBalanceUsd
      ),
      clientUid: partnerResult.clientUid || firestoreDoc.clientUid,
      matchedAccounts: lockedLogin ? [lockedLogin] : partnerResult.matchedAccounts,
      partnerNote: cleanApprovedNote,
      reviewedByEmail: firestoreDoc.reviewedByEmail,
      reviewedAtMs: firestoreDoc.reviewedAtMs,
      checkedAtMs: Date.now(),
    });
  }

  const effectiveStatus =
    firestoreDoc?.status === 'REJECTED'
      ? 'REJECTED'
      : firestoreDoc?.status === 'PENDING_ADMIN'
        ? 'PENDING_ADMIN'
        : 'UNVERIFIED';

  return res.json({
    status: effectiveStatus,
    verificationMethod: firestoreDoc?.verificationMethod || 'NONE',
    realTradeAllowed: false,
    isAdmin: caller.isAdmin,
    ...partnerResult,
    partnerNote:
      effectiveStatus === 'REJECTED' && firestoreDoc?.partnerNote
        ? firestoreDoc.partnerNote
        : partnerResult.partnerNote,
    reviewedByEmail: firestoreDoc?.reviewedByEmail || '',
    reviewedAtMs: firestoreDoc?.reviewedAtMs || 0,
    checkedAtMs: Date.now(),
  });
});

// Endpoint: Admin-only live Exness Partnership API re-check for queue applicants
app.post('/api/admin/partnership-check', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!caller.isAdmin) {
    return res.status(403).json({ error: 'Forbidden: Admin access required' });
  }

  const exnessEmail = String(req.body?.exnessEmail || '').trim().toLowerCase();
  const accountLogin = String(req.body?.accountLogin || '').trim().replace(/^#/, '');

  const partnerResult = await verifyExnessPartnerReferral({
    exnessEmail,
    accountLogin,
  });

  return res.json({
    ...partnerResult,
    checkedBy: caller.email,
    checkedAtMs: Date.now(),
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
