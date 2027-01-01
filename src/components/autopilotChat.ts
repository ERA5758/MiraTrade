// Perintah teks Autopilot di chat Mira — deterministik, tanpa model.
// Pesan yang cocok pola jelas dijalankan lewat endpoint autopilot
// existing dan TIDAK memotong kuota chat Asisten Mira; pesan lain
// tetap diteruskan ke Asisten Mira seperti biasa.

export type AutopilotChatCommand =
  | { kind: 'on'; mode?: 'copilot' | 'demo' | 'real' }
  | { kind: 'off' }
  | { kind: 'status' }
  | { kind: 'decide' }
  | { kind: 'kill' };

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function parseAutopilotChatCommand(raw: string): AutopilotChatCommand | null {
  const t = normalize(raw);
  if (!t) return null;
  const mentionsAutopilot = /\b(auto\s?pilot|copilot|co-pilot)\b/.test(t);
  // "matikan semua" saja (tanpa kata autopilot) tetap perintah kill,
  // sama seperti chip Matikan Semua di chat.
  if (/\bmatikan semua\b/.test(t) && (mentionsAutopilot || t.split(' ').length <= 4)) {
    return { kind: 'kill' };
  }
  if (!mentionsAutopilot) return null;
  if (/\b(status|cek|lihat|bagaimana|gimana)\b/.test(t) && !/\b(nyalakan|hidupkan|matikan|keputusan)\b/.test(t)) {
    return { kind: 'status' };
  }
  if (/\b(minta|buat|ambil|kasih|beri)?\s*keputusan\b/.test(t) || /\bdecide\b/.test(t)) {
    return { kind: 'decide' };
  }
  if (/\b(matikan|nonaktifkan|off|berhenti|stop)\b/.test(t)) {
    return { kind: 'off' };
  }
  if (/\b(nyalakan|hidupkan|aktifkan|on|jalan|mulai)\b/.test(t)) {
    // Real hanya bila disebut eksplisit "real"; perintah umum tidak
    // pernah menyalakan akun real.
    if (/\b(real)\b/.test(t)) return { kind: 'on', mode: 'real' };
    if (/\b(demo)\b/.test(t)) return { kind: 'on', mode: 'demo' };
    if (/\b(co-?pilot)\b/.test(t)) return { kind: 'on', mode: 'copilot' };
    return { kind: 'on' };
  }
  if (/\bstatus\b/.test(t)) return { kind: 'status' };
  return null;
}

export const AUTOPILOT_ACTION_LABEL: Record<string, string> = {
  activate: 'Aktifkan EA',
  deactivate: 'Matikan EA',
  hold: 'Tahan',
  delete_pending: 'Hapus pending',
};

export const AUTOPILOT_STATUS_LABEL: Record<string, string> = {
  pending_approval: 'Menunggu Setujui kamu',
  executed: 'Dijalankan',
  approved_executed: 'Disetujui + dijalankan',
  rejected: 'Ditolak risk gate',
  dismissed_by_user: 'Ditolak kamu',
  held: 'Tahan, tidak ada perubahan',
  expired: 'Kedaluwarsa',
};
