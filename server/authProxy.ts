import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { NextFunction, Request, Response } from 'express';

/**
 * Proxy transparan helper login Firebase di domain aplikasi sendiri.
 *
 * Tujuan: authDomain bisa diganti dari
 * gen-lang-client-0278029888.firebaseapp.com menjadi miratrade.biz.id,
 * sehingga layar login Google menampilkan domain MiraTrade.
 *
 * Sesuai dokumentasi resmi Firebase (Option 3: Proxy auth requests to
 * firebaseapp.com): GET/POST https://<domain aplikasi>/__/auth/ diteruskan
 * ke https://<project>.firebaseapp.com/__/auth/ secara transparan
 * (bukan redirect 302). Jalur /__/firebase/init.json ikut diteruskan
 * karena helper login membacanya.
 *
 * Aman dipasang sebelum authDomain diganti: selama authDomain masih
 * domain lama, jalur ini tidak dipakai alur login berjalan.
 *
 * Upstream diturunkan dari projectId di firebase-applet-config.json
 * (bukan dari authDomain, supaya tidak berputar setelah authDomain
 * diganti ke domain sendiri). Env FIREBASE_AUTH_UPSTREAM boleh
 * menimpa, tetapi hanya host *.firebaseapp.com yang diterima
 * (mencegah proxy disalahgunakan ke host lain).
 */

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PROXY_PREFIXES = ['/__/auth/', '/__/firebase/'];
const PROXY_EXACT = new Set(['/__/auth', '/__/firebase/init.json']);
const MAX_BODY_BYTES = 256 * 1024;
const UPSTREAM_TIMEOUT_MS = 15_000;

const STRIP_REQUEST_HEADERS = new Set([
  'host',
  'connection',
  'content-length',
  'transfer-encoding',
  'keep-alive',
  'proxy-authorization',
  'proxy-connection',
  'te',
  'trailer',
  'upgrade',
]);

const STRIP_RESPONSE_HEADERS = new Set([
  'connection',
  'content-encoding',
  'content-length',
  'transfer-encoding',
  'keep-alive',
  'set-cookie',
]);

function resolveUpstreamOrigin(): string | null {
  const override = (process.env.FIREBASE_AUTH_UPSTREAM || '').trim();
  if (override) {
    try {
      const url = new URL(override);
      if (
        url.protocol === 'https:' &&
        url.hostname.endsWith('.firebaseapp.com') &&
        !url.username &&
        !url.password
      ) {
        return url.origin;
      }
    } catch {
      // jatuh ke bawaan di bawah
    }
    console.warn(
      '[auth-proxy] FIREBASE_AUTH_UPSTREAM tidak valid (harus https://*.firebaseapp.com), memakai bawaan projectId'
    );
  }

  try {
    const cfgPath = path.join(__dirname, '..', 'firebase-applet-config.json');
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      projectId?: string;
    };
    const projectId = String(parsed.projectId || '').trim();
    if (/^[a-z0-9-]+$/.test(projectId)) {
      return `https://${projectId}.firebaseapp.com`;
    }
  } catch {
    // konfigurasi tidak terbaca
  }
  return null;
}

function isProxyPath(pathname: string): boolean {
  if (PROXY_EXACT.has(pathname)) return true;
  return PROXY_PREFIXES.some((prefix) => pathname.startsWith(prefix));
}

async function readBody(req: Request): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error('auth proxy body too large');
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

export async function authProxy(
  req: Request,
  res: Response,
  next: NextFunction
) {
  if (!isProxyPath(req.path)) return next();

  if (req.method !== 'GET' && req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST');
    return res.status(405).send('Method Not Allowed');
  }

  const upstreamOrigin = resolveUpstreamOrigin();
  if (!upstreamOrigin) {
    return res.status(502).send('Auth upstream tidak terkonfigurasi');
  }

  const target = new URL(req.originalUrl, upstreamOrigin);
  if (target.origin !== upstreamOrigin || !isProxyPath(target.pathname)) {
    return res.status(400).send('Bad Request');
  }

  const headers = new Headers();
  for (const [name, value] of Object.entries(req.headers)) {
    if (value === undefined) continue;
    if (STRIP_REQUEST_HEADERS.has(name.toLowerCase())) continue;
    headers.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  // Helper login memakai header ini untuk tahu domain aplikasi pemanggil.
  const forwardedHost = req.headers.host;
  if (forwardedHost) headers.set('x-forwarded-host', forwardedHost);
  headers.set('x-forwarded-proto', 'https');

  let body: Buffer | undefined;
  if (req.method === 'POST') {
    try {
      body = await readBody(req);
    } catch {
      return res.status(413).send('Payload Too Large');
    }
  }

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), UPSTREAM_TIMEOUT_MS);
  try {
    const upstream = await fetch(target, {
      method: req.method,
      headers,
      body: body && body.length > 0 ? new Uint8Array(body) : undefined,
      redirect: 'manual',
      signal: controller.signal,
    });

    res.status(upstream.status);
    upstream.headers.forEach((value, name) => {
      if (!STRIP_RESPONSE_HEADERS.has(name.toLowerCase())) {
        res.setHeader(name, value);
      }
    });
    const setCookies =
      typeof upstream.headers.getSetCookie === 'function'
        ? upstream.headers.getSetCookie()
        : [];
    if (setCookies.length > 0) res.setHeader('set-cookie', setCookies);

    const payload = Buffer.from(await upstream.arrayBuffer());
    return res.send(payload);
  } catch (error) {
    console.error('[auth-proxy] gagal meneruskan ke upstream:', error);
    if (!res.headersSent) {
      return res.status(502).send('Auth upstream tidak terjangkau');
    }
    return res.end();
  } finally {
    clearTimeout(timer);
  }
}
