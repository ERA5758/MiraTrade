// Pesan error Autopilot untuk pengguna: error jaringan mentah
// ("Failed to fetch") tidak ditampilkan apa adanya (screenshot
// 2 Jan 2027). Pesan server yang sudah jelas dipertahankan.

export function friendlyAutopilotError(
  err: unknown,
  language: 'id' | 'en' = 'id',
  fallback?: string,
): string {
  const id = language === 'id';
  const raw = err instanceof Error ? err.message : String(err || '');
  if (/failed to fetch|networkerror|load failed|network request failed/i.test(raw)) {
    return id
      ? 'Koneksi ke server terputus sesaat. Status terakhir tetap ditampilkan; coba lagi sebentar.'
      : 'The server connection dropped briefly. The last status is still shown; try again shortly.';
  }
  if (raw.trim()) return raw;
  return fallback || (id ? 'Autopilot gagal. Coba lagi.' : 'Autopilot failed. Try again.');
}
