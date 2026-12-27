/**
 * Ringkasan agregat read-only untuk SuperApps ERA5758 (Sprint 1).
 *
 * Kontrak bersama antar aplikasi:
 *   GET /api/internal/superapps-summary
 *   header x-superapps-secret dibandingkan konstan-waktu (hash)
 *   dengan env SUPERAPPS_SUMMARY_SECRET.
 *   Env kosong = 503 nonaktif aman; secret salah/hilang = 401.
 * Respons hanya angka agregat — tanpa nama/email/nomor/akun
 * trading/saldo, tanpa mutasi apa pun.
 *
 * Server MiraTrade selama ini membaca Firestore REST memakai
 * idToken pemanggil (rules hanya mengizinkan dokumen sendiri),
 * jadi agregat lintas pengguna butuh kredensial service account
 * server-side. Env yang diterima (salah satu):
 *   FIREBASE_SERVICE_ACCOUNT_JSON  (JSON service account utuh), atau
 *   FIREBASE_PROJECT_ID + FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY
 * Tanpa itu endpoint menjawab 503 jujur (bukan angka karangan).
 * Yang dibaca hanya field paket/masa berlaku profil `users`
 * lewat mask.fieldPaths — email/nama/saldo demo tidak pernah diminta.
 */

import { createHash, createSign, timingSafeEqual } from 'node:crypto';
import {
  evaluateSubscriptionExpiry,
  type SubscriptionProfileLike,
} from './subscriptionExpiry.ts';

export type SuperappsAuthResult = 'disabled' | 'unauthorized' | 'ok';

/**
 * Periksa secret header terhadap env secara konstan-waktu.
 * Kedua nilai di-hash SHA-256 dulu supaya panjang secret tidak bocor
 * lewat perbedaan panjang buffer pada timingSafeEqual.
 */
export function checkSuperappsSecret(
  given: string | null | undefined,
  expected: string | null | undefined,
): SuperappsAuthResult {
  const secret = typeof expected === 'string' ? expected : '';
  if (!secret) return 'disabled';
  const givenHash = createHash('sha256').update(String(given ?? ''), 'utf8').digest();
  const expectedHash = createHash('sha256').update(secret, 'utf8').digest();
  return timingSafeEqual(givenHash, expectedHash) ? 'ok' : 'unauthorized';
}

export interface SuperappsSummary {
  app: 'miratrade';
  generatedAt: string;
  counts: {
    users: number;
    activeSubscriptions: number;
    trials: number;
    expiringSoon: number;
  };
  extra: {
    byPlan: { basic: number; advanced: number; pro: number };
    expired: number;
    pendingLive: number;
    unknown: number;
  };
}

const EXPIRING_SOON_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Agregasi profil pengguna memakai aturan masa berlaku yang sama
 * dengan penegakan di server (evaluateSubscriptionExpiry), bukan
 * tebakan baru:
 * - activeSubscriptions = status ACTIVE
 * - trials = status PENDING_LIVE (masa berlaku belum berjalan;
 *   perlakuan yang sama seperti pemetaan trial MiraHub di
 *   waNotifications.miraHubPlanForSubscription)
 * - expiringSoon = ACTIVE yang berakhir <= 7 hari
 * - extra.byPlan = rincian paket dari langganan ACTIVE saja
 * Profil admin dihitung apa adanya dari field paketnya (tanpa
 * membaca email, jadi tidak ada perlakuan khusus pemilik di sini).
 */
export function summarizeMiratradeProfiles(
  profiles: SubscriptionProfileLike[],
  nowMs: number = Date.now(),
): SuperappsSummary {
  let activeSubscriptions = 0;
  let trials = 0;
  let expiringSoon = 0;
  let expired = 0;
  let unknown = 0;
  const byPlan = { basic: 0, advanced: 0, pro: 0 };

  for (const profile of profiles) {
    const info = evaluateSubscriptionExpiry(profile, nowMs, false);
    if (info.status === 'ACTIVE') {
      activeSubscriptions += 1;
      if (info.planId === 'PRO') byPlan.pro += 1;
      else if (info.planId === 'ADVANCED') byPlan.advanced += 1;
      else byPlan.basic += 1;
      if (
        info.expiresAtMs !== null &&
        info.expiresAtMs > nowMs &&
        info.expiresAtMs - nowMs <= EXPIRING_SOON_MS
      ) {
        expiringSoon += 1;
      }
    } else if (info.status === 'PENDING_LIVE') {
      trials += 1;
    } else if (info.status === 'EXPIRED') {
      expired += 1;
    } else {
      unknown += 1;
    }
  }

  return {
    app: 'miratrade',
    generatedAt: new Date(nowMs).toISOString(),
    counts: {
      users: profiles.length,
      activeSubscriptions,
      trials,
      expiringSoon,
    },
    extra: { byPlan, expired, pendingLive: trials, unknown },
  };
}

// ---------------------------------------------------------------------------
// Baca profil `users` via Firestore REST dengan service account.
// ---------------------------------------------------------------------------

/** Field profil yang diminta — hanya paket/masa berlaku, tanpa data pribadi. */
export const SUPERAPPS_PROFILE_FIELDS = [
  'planId',
  'plan',
  'planName',
  'subscriptionPlan',
  'currentPlan',
  'billingCycle',
  'subscriptionExpiresAtMs',
  'firstLiveConnectedAtMs',
  'basicPromoUsedAtMs',
  'basicRegularPaidAtMs',
] as const;

interface ServiceAccountConfig {
  projectId: string;
  clientEmail: string;
  privateKey: string;
}

export function readServiceAccountConfig(
  env: Record<string, string | undefined> = process.env,
): ServiceAccountConfig | null {
  const rawJson = (env.FIREBASE_SERVICE_ACCOUNT_JSON || '').trim();
  if (rawJson) {
    try {
      const parsed = JSON.parse(rawJson) as Record<string, unknown>;
      const projectId = String(parsed.project_id || '').trim();
      const clientEmail = String(parsed.client_email || '').trim();
      const privateKey = String(parsed.private_key || '').replace(/\\n/g, '\n');
      if (projectId && clientEmail && privateKey) {
        return { projectId, clientEmail, privateKey };
      }
    } catch {
      return null;
    }
    return null;
  }
  const projectId = (env.FIREBASE_PROJECT_ID || '').trim();
  const clientEmail = (env.FIREBASE_CLIENT_EMAIL || '').trim();
  const privateKey = (env.FIREBASE_PRIVATE_KEY || '').replace(/\\n/g, '\n');
  if (projectId && clientEmail && privateKey) {
    return { projectId, clientEmail, privateKey };
  }
  return null;
}

function base64Url(input: string): string {
  return Buffer.from(input, 'utf8').toString('base64url');
}

let cachedToken: { value: string; expiresAtMs: number } | null = null;

async function fetchServiceAccountToken(
  config: ServiceAccountConfig,
): Promise<string> {
  if (cachedToken && cachedToken.expiresAtMs > Date.now() + 60_000) {
    return cachedToken.value;
  }
  const nowSec = Math.floor(Date.now() / 1000);
  const header = base64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = base64Url(
    JSON.stringify({
      iss: config.clientEmail,
      sub: config.clientEmail,
      aud: 'https://oauth2.googleapis.com/token',
      scope: 'https://www.googleapis.com/auth/datastore',
      iat: nowSec,
      exp: nowSec + 3600,
    }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(`${header}.${claims}`);
  const signature = signer.sign(config.privateKey).toString('base64url');
  const assertion = `${header}.${claims}.${signature}`;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10_000);
  try {
    const res = await fetch('https://oauth2.googleapis.com/token', {
      method: 'POST',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
        assertion,
      }),
    });
    if (!res.ok) throw new Error(`token service account ditolak (${res.status})`);
    const json = (await res.json()) as {
      access_token?: string;
      expires_in?: number;
    };
    if (!json.access_token) throw new Error('token service account kosong');
    cachedToken = {
      value: json.access_token,
      expiresAtMs: Date.now() + Math.max(60, Number(json.expires_in) || 3600) * 1000,
    };
    return cachedToken.value;
  } finally {
    clearTimeout(timer);
  }
}

type FirestoreFieldValue = {
  stringValue?: string;
  integerValue?: string;
  doubleValue?: number;
};

/** Ubah fields REST Firestore menjadi profil agregat (field paket saja). */
export function profileFromFirestoreFields(
  fields: Record<string, FirestoreFieldValue> | undefined,
): SubscriptionProfileLike {
  const f = fields || {};
  const num = (v?: FirestoreFieldValue) =>
    v?.doubleValue ?? (v?.integerValue !== undefined ? Number(v.integerValue) : undefined);
  return {
    planId: f.planId?.stringValue,
    plan: f.plan?.stringValue,
    planName: f.planName?.stringValue,
    subscriptionPlan: f.subscriptionPlan?.stringValue,
    currentPlan: f.currentPlan?.stringValue,
    billingCycle: f.billingCycle?.stringValue,
    subscriptionExpiresAtMs: num(f.subscriptionExpiresAtMs),
    firstLiveConnectedAtMs: num(f.firstLiveConnectedAtMs),
    basicPromoUsedAtMs: num(f.basicPromoUsedAtMs),
    basicRegularPaidAtMs: num(f.basicRegularPaidAtMs),
  };
}

/**
 * Ambil semua profil `users` (field paket saja, berhalaman).
 * Mengembalikan null bila service account belum terpasang.
 */
export async function fetchMiratradeProfiles(options: {
  firestoreDatabaseId: string;
  fallbackProjectId?: string;
  env?: Record<string, string | undefined>;
}): Promise<SubscriptionProfileLike[] | null> {
  const config = readServiceAccountConfig(options.env);
  if (!config) return null;
  const projectId = config.projectId || options.fallbackProjectId || '';
  if (!projectId) return null;
  const token = await fetchServiceAccountToken(config);
  const databaseId = options.firestoreDatabaseId || '(default)';

  const profiles: SubscriptionProfileLike[] = [];
  let pageToken = '';
  // Batas halaman pengaman: 300 dokumen x 100 halaman = 30.000 pengguna.
  for (let page = 0; page < 100; page += 1) {
    const params = new URLSearchParams({ pageSize: '300' });
    for (const field of SUPERAPPS_PROFILE_FIELDS) {
      params.append('mask.fieldPaths', field);
    }
    if (pageToken) params.set('pageToken', pageToken);
    const url =
      `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}` +
      `/databases/${encodeURIComponent(databaseId)}/documents/users?${params.toString()}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15_000);
    let json: {
      documents?: Array<{ fields?: Record<string, FirestoreFieldValue> }>;
      nextPageToken?: string;
    };
    try {
      const res = await fetch(url, {
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${token}`,
          Accept: 'application/json',
        },
      });
      if (!res.ok) throw new Error(`Firestore menolak daftar users (${res.status})`);
      json = (await res.json()) as typeof json;
    } finally {
      clearTimeout(timer);
    }
    for (const doc of json.documents || []) {
      profiles.push(profileFromFirestoreFields(doc.fields));
    }
    pageToken = json.nextPageToken || '';
    if (!pageToken) break;
  }
  return profiles;
}
