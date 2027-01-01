// Animasi pembuka chat Mira Autopilot (persetujuan pengguna
// 1 Jan 2027 "Gasa" untuk mockup splash): saat pengguna Pro pertama
// kali membuka chat Mira dalam satu sesi aplikasi, tampil splash
// ~2,2 detik "MIRA AUTOPILOT — POWERED BY GPT ASTRA 6" + status asli
// server. Sekali per sesi (sessionStorage), bisa dilewati tap,
// tidak memotong kuota dan tidak memicu keputusan Astra.
// Logika murni di sini supaya bisa dites tanpa DOM.

export const AUTOPILOT_SPLASH_SESSION_KEY = 'miratrade-autopilot-splash-v1';
export const AUTOPILOT_SPLASH_MS = 2200;
export const AUTOPILOT_SPLASH_REDUCED_MS = 900;

export interface AutopilotSplashState {
  enabled: boolean;
  mode: 'copilot' | 'demo' | 'real';
  preset?: { symbol: string; pairMode?: string; symbols?: string[] };
  scanTriggers?: Array<{ status: string; text: string }>;
  quota: number;
  quotaRemaining: number;
}

/** Splash hanya untuk Pro dan hanya sekali per sesi aplikasi. */
export function shouldShowAutopilotSplash(
  planId: string,
  alreadySeenThisSession: boolean
): boolean {
  return planId === 'PRO' && !alreadySeenThisSession;
}

export function autopilotSplashDurationMs(reducedMotion: boolean): number {
  return reducedMotion ? AUTOPILOT_SPLASH_REDUCED_MS : AUTOPILOT_SPLASH_MS;
}

/**
 * Teks status splash dari status asli server. Belum termuat =
 * "Memuat status…" (tidak mengarang aktif); gagal dibaca = jujur
 * "Status belum terbaca".
 */
export function autopilotSplashStatusText(
  state: AutopilotSplashState | null,
  statusFailed: boolean,
  language: 'id' | 'en'
): string {
  const id = language === 'id';
  if (!state) {
    if (statusFailed) return id ? 'Status belum terbaca' : 'Status unavailable';
    return id ? 'Memuat status…' : 'Loading status…';
  }
  const pair =
    state.preset?.pairMode === 'auto' && state.preset.symbols?.length
      ? `Otomatis ${state.preset.symbols.join('/')}`
      : state.preset?.symbol || 'XAUUSD';
  const quota = `Astra ${state.quotaRemaining}/${state.quota}`;
  if (!state.enabled) {
    return id
      ? `Autopilot mati · ${pair} · ${quota}`
      : `Autopilot off · ${pair} · ${quota}`;
  }
  const mode = state.mode === 'copilot' ? 'Co-pilot' : state.mode === 'real' ? 'Autopilot AKUN REAL' : 'Autopilot Demo';
  const waiting = (state.scanTriggers || []).find((t) => t.status === 'waiting');
  const trigger = waiting ? ` · ${waiting.text}` : '';
  return id
    ? `${mode} aktif · ${pair} · ${quota}${trigger}`
    : `${mode} on · ${pair} · ${quota}${trigger}`;
}
