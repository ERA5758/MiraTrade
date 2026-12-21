import type { NextFunction, Request, Response } from 'express';

/**
 * Rate limit longgar per IP — pagar dasar pengganti Railway Under Attack Mode
 * (yang tidak bisa permanen karena memblokir /.well-known/assetlinks.json
 * sehingga APK TWA jatuh ke mode tab browser).
 *
 * Prinsip: pengguna normal tidak boleh merasakannya. Aplikasi sendiri polling
 * harga tiap 2,5 detik (24/menit) dan state demo tiap 5 detik (12/menit),
 * jadi batas API baca dibuat jauh di atas itu dan menampung banyak pengguna
 * di satu IP bersama (WiFi kantor / NAT seluler).
 *
 * Kelompok (jendela tetap 60 detik, per IP):
 * - Bebas limit: semua jalur non-/api (halaman utama, aset statis, manifest,
 *   service worker, /.well-known/* untuk verifikasi TWA) dan webhook Fintar
 *   (dilindungi verifikasi tanda tangan HMAC; memblokirnya bisa menggagalkan
 *   konfirmasi pembayaran).
 * - API baca (GET /api/*): 1.800/menit.
 * - API ubah data (POST/PUT/DELETE /api/*): 180/menit.
 * - Endpoint sensitif (login broker, verifikasi, admin, checkout, analisis
 *   AI berbayar, notifikasi uji push): 30/menit.
 *
 * IP klien: Railway edge meneruskan X-Forwarded-For dan menambahkan IP asli
 * klien sebagai entri TERAKHIR. Entri awal bisa dipalsukan klien, jadi yang
 * dipakai entri terakhir; tanpa header itu, pakai alamat socket.
 *
 * State di memori proses (replicas=1). Entri kedaluwarsa dibersihkan berkala.
 * Matikan darurat: env RATE_LIMIT_DISABLED=1.
 */

const WINDOW_MS = 60_000;

const LIMITS = {
  read: 1800,
  write: 180,
  sensitive: 30,
  // Order bot sah dan heartbeat lease eksekutor TIDAK boleh kehabisan
  // kuota tulis umum (180/menit per IP dibagi semua tab/perangkat di
  // NAT yang sama): bukti 21 Des log "Terlalu banyak permintaan"
  // 14.34-14.45 bersamaan order tidak masuk. Bucket sendiri yang
  // longgar; penyalahgunaan tetap dibatasi penjaga bot di endpoint.
  order: 1200,
  lease: 1200,
} as const;

type BucketGroup = keyof typeof LIMITS;

const SENSITIVE_PATHS = [
  '/api/exness/connect',
  '/api/exness/verify-referral',
  '/api/admin/',
  '/api/billing/fintar/checkout',
  '/api/ai/analyze',
  '/api/push/test',
];

const EXEMPT_API_PATHS = ['/api/billing/fintar/webhook'];

interface Bucket {
  count: number;
  resetAtMs: number;
}

const buckets = new Map<string, Bucket>();

// Bersihkan bucket kedaluwarsa supaya memori tidak bocor.
const cleanupTimer = setInterval(() => {
  const now = Date.now();
  for (const [key, bucket] of buckets) {
    if (bucket.resetAtMs <= now) buckets.delete(key);
  }
}, WINDOW_MS);
cleanupTimer.unref?.();

function clientIp(req: Request): string {
  const forwarded = req.headers['x-forwarded-for'];
  const headerValue = Array.isArray(forwarded) ? forwarded.join(',') : forwarded;
  if (headerValue) {
    const entries = headerValue
      .split(',')
      .map((entry) => entry.trim())
      .filter(Boolean);
    if (entries.length > 0) return entries[entries.length - 1];
  }
  return req.socket?.remoteAddress || 'unknown';
}

function classify(req: Request): BucketGroup | null {
  const path = req.path;
  if (!path.startsWith('/api/')) return null;
  if (EXEMPT_API_PATHS.some((exempt) => path === exempt)) return null;
  if (path === '/api/exness/order') return 'order';
  if (path === '/api/bots/executor-lease') return 'lease';
  if (SENSITIVE_PATHS.some((sensitive) => path.startsWith(sensitive))) {
    return 'sensitive';
  }
  if (req.method === 'GET' || req.method === 'HEAD') return 'read';
  return 'write';
}

export function rateLimit(req: Request, res: Response, next: NextFunction) {
  if (process.env.RATE_LIMIT_DISABLED === '1') return next();

  const group = classify(req);
  if (!group) return next();

  const now = Date.now();
  const key = `${group}:${clientIp(req)}`;
  let bucket = buckets.get(key);
  if (!bucket || bucket.resetAtMs <= now) {
    bucket = { count: 0, resetAtMs: now + WINDOW_MS };
    buckets.set(key, bucket);
  }
  bucket.count += 1;

  if (bucket.count > LIMITS[group]) {
    const retryAfterSeconds = Math.max(
      1,
      Math.ceil((bucket.resetAtMs - now) / 1000)
    );
    res.setHeader('Retry-After', String(retryAfterSeconds));
    return res.status(429).json({
      error: `Terlalu banyak permintaan. Order/permintaan diantrekan; coba lagi dalam ${retryAfterSeconds} detik.`,
      retryAfterSeconds,
      blockedBy: 'RATE_LIMITED',
    });
  }

  return next();
}
