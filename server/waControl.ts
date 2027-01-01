// Kendali EA MiraTrade lewat WhatsApp tahap 1-2 (1 Jan 2027).
// Tahap 1 baca: status EA, saldo, posisi, scan pasar.
// Tahap 2 kendali aman: matikan EA, matikan semua (konfirmasi YA),
// hapus pending bot. TIDAK ada perintah mengaktifkan EA (tahap 3
// belum dibuka): menyalakan mesin uang asli tidak lewat WA dulu.
// Modul ini murni (tanpa jaringan/Firestore) agar bisa dites mock;
// eksekusi ada di server.ts. Nomor pengirim wajib nomor pemilik yang
// terverifikasi OTP di Pengaturan; chat grup selalu ditolak.

export const WA_CONTROL_OTP_TTL_MS = 10 * 60_000;
export const WA_CONTROL_OTP_MAX_ATTEMPTS = 5;
export const WA_CONTROL_OTP_MAX_PER_HOUR = 3;
export const WA_CONTROL_CONFIRM_TTL_MS = 5 * 60_000;

export type WaControlCommand =
  | { kind: 'owner_menu' }
  | { kind: 'help' }
  | { kind: 'status' }
  | { kind: 'balance' }
  | { kind: 'positions' }
  | { kind: 'scan'; symbol: string }
  | { kind: 'stop_menu' }
  | { kind: 'stop_one'; target: string }
  | { kind: 'stop_all_request' }
  | { kind: 'cancel_pending'; target: string }
  | { kind: 'confirm_yes' }
  | { kind: 'confirm_no' }
  | { kind: 'activate_refused' }
  | { kind: 'unknown' };

const SCAN_SYMBOLS = ['XAUUSD', 'BTCUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD'];

/**
 * Kenali perintah EA dari teks chat pribadi. Awalan "ea" wajib supaya
 * chat pelanggan biasa ke nomor MiraHub tenant tidak tertangkap
 * kendali (mis. "status pesanan saya" bukan perintah). Konfirmasi
 * YA/BATAL hanya bermakna bila ada permintaan matikan-semua yang
 * menunggu; di luar itu pemanggil memperlakukannya sebagai bukan
 * perintah.
 */
export function parseWaControlCommand(raw: unknown): WaControlCommand | null {
  const text = String(raw || '').trim().replace(/\s+/g, ' ');
  if (!text) return null;
  const lower = text.toLowerCase();
  if (lower === 'ya' || lower === 'ya matikan semua') return { kind: 'confirm_yes' };
  if (lower === 'batal') return { kind: 'confirm_no' };
  // Sapaan/menu tanpa awalan EA: menu khusus pemilik. Webhook hanya
  // menangani ini bila pengirim nomor pemilik terverifikasi OTP;
  // pelanggan biasa handled=false dan AI CS bisnis yang menjawab.
  // "Menu bisnis" bukan perintah kendali: pilihan pemilik masuk
  // menu pelanggan/AI CS.
  if (/^(?:menu bisnis|bisnis|menu pelanggan)[!.]*$/.test(lower)) return null;
  if (
    /^(?:halo|hai|hei|hello|assalamualaikum|assalamu alaikum|selamat (?:pagi|siang|sore|malam)|pagi|siang|sore|malam)(?:\s+(?:kak|admin|pak|bu|mas|mbak|selamat (?:pagi|siang|sore|malam))){0,2}[!.]*$/.test(lower)
    || /^(?:tolong |minta |lihat |tampilkan |buka |pilihan )?menu(?:\s+(?:kak|admin|pak|bu|mas|mbak|dong|ya|tolong)){0,2}[!.]*$/.test(lower)
    || /^(?:bantuan|help|menu pemilik|pemilik|owner)[!.]*$/.test(lower)
  ) return { kind: 'owner_menu' };
  // Cadangan angka menu pemilik (list interaktif tidak tampil di
  // semua WA): 1 Status, 2 Saldo, 3 Posisi, 4 Scan, 5 Matikan EA,
  // 6 Menu Bisnis. Webhook hanya menangani nomor pemilik; angka
  // pelanggan biasa handled=false dan menu bisnis yang menjawab.
  const numeric = /^([1-6])[.)]?$/.exec(lower);
  if (numeric) {
    // Angka 6 = Menu Bisnis: bukan perintah kendali, AI CS bisnis
    // yang menjawab (sama seperti ketik MENU BISNIS).
    if (numeric[1] === '6') return null;
    return [
      { kind: 'status' }, { kind: 'balance' }, { kind: 'positions' },
      { kind: 'scan', symbol: 'XAUUSD' }, { kind: 'stop_menu' },
    ][Number(numeric[1]) - 1] as WaControlCommand;
  }
  const m = /^ea(?:\s+(.*))?$/i.exec(text);
  if (!m) return null;
  const rest = String(m[1] || '').trim();
  const r = rest.toLowerCase();
  if (!rest || r === 'bantuan' || r === 'help' || r === 'menu') return { kind: 'help' };
  if (r === 'status') return { kind: 'status' };
  if (r === 'saldo') return { kind: 'balance' };
  if (r === 'posisi') return { kind: 'positions' };
  const scan = /^scan(?:\s+([a-z]{6}))?$/.exec(r);
  if (scan) {
    const symbol = (scan[1] || 'xauusd').toUpperCase();
    return { kind: 'scan', symbol: SCAN_SYMBOLS.includes(symbol) ? symbol : 'XAUUSD' };
  }
  if (r === 'matikan' || r === 'stop' || r === 'hentikan') return { kind: 'stop_menu' };
  if (r === 'matikan semua' || r === 'stop semua' || r === 'hentikan semua') {
    return { kind: 'stop_all_request' };
  }
  const stop = /^(?:matikan|stop|hentikan)\s+(.+)$/.exec(rest);
  if (stop) return { kind: 'stop_one', target: stop[1].trim().slice(0, 80) };
  const pending = /^(?:hapus pending|batalkan pending|cancel pending)(?:\s+(.+))?$/.exec(rest);
  if (pending) return { kind: 'cancel_pending', target: String(pending[1] || '').trim().slice(0, 80) };
  if (/^(?:aktifkan|nyalakan|hidupkan|start|jalankan)\b/.test(r)) {
    return { kind: 'activate_refused' };
  }
  return { kind: 'unknown' };
}

export function waControlHelpText(): string {
  return [
    '🤖 Menu Pemilik — Kendali EA MiraTrade',
    'Nomor Anda dikenali sebagai pemilik akun ini.',
    'Ketuk tombol "Lihat Menu" di bawah, atau balas angka:',
    '1. Status EA',
    '2. Saldo',
    '3. Posisi',
    '4. Scan Pasar',
    '5. Matikan EA',
    '6. Menu Bisnis',
    '',
    'Perintah teks juga bisa: EA status, EA saldo, EA posisi,',
    'EA scan XAUUSD, EA matikan <nama/BOT-xxx>, EA hapus pending.',
    'Mengaktifkan EA lewat WA belum dibuka; aktifkan dari aplikasi.',
  ].join('\n');
}

/**
 * Menu pemilik interaktif seperti WA bisnis: list 6 pilihan.
 * Bila jalur/worker tidak mendukung, teks bernomor di atas tetap
 * terkirim sebagai cadangan (balas 1-6).
 */
export function waControlOwnerMenuInteractive() {
  return {
    kind: 'list' as const,
    buttonText: 'Lihat Menu',
    title: 'Menu Pemilik EA',
    rows: [
      { id: 'ea:status', title: 'Status EA', description: 'EA aktif & posisi ringkas' },
      { id: 'ea:saldo', title: 'Saldo', description: 'Saldo & ekuitas akun terhubung' },
      { id: 'ea:posisi', title: 'Posisi', description: 'Posisi terbuka saat ini' },
      { id: 'ea:scan', title: 'Scan Pasar', description: 'Scan XAUUSD (pair lain: EA scan BTCUSD)' },
      { id: 'ea:matikan', title: 'Matikan EA', description: 'Pilih EA yang dimatikan' },
      { id: 'ea:bisnis', title: 'Menu Bisnis', description: 'Menu pelanggan / AI CS bisnis' },
    ],
  };
}

export interface WaControlPendingConfirm {
  action: 'stop_all';
  expiresAtMs: number;
}

export function waControlConfirmState(
  pending: WaControlPendingConfirm | null | undefined,
  now = Date.now()
): 'none' | 'waiting' | 'expired' {
  if (!pending || pending.action !== 'stop_all') return 'none';
  return pending.expiresAtMs > now ? 'waiting' : 'expired';
}

/** Batas kirim OTP: maks 3 kode per jam per pengguna. */
export function waControlOtpCanSend(sentAtMs: number[] | undefined, now = Date.now()): boolean {
  const recent = (sentAtMs || []).filter((t) => now - t < 60 * 60_000);
  return recent.length < WA_CONTROL_OTP_MAX_PER_HOUR;
}

export type WaControlOtpCheck =
  | { ok: true }
  | { ok: false; reason: 'none' | 'expired' | 'too_many' | 'mismatch'; attemptsLeft: number };

export function waControlOtpCheckState(args: {
  hasPending: boolean;
  expiresAtMs?: number;
  attempts?: number;
  matches: boolean;
  now?: number;
}): WaControlOtpCheck {
  const now = args.now ?? Date.now();
  const attempts = Math.max(0, Math.floor(args.attempts || 0));
  if (!args.hasPending) return { ok: false, reason: 'none', attemptsLeft: 0 };
  if (!args.expiresAtMs || args.expiresAtMs <= now) {
    return { ok: false, reason: 'expired', attemptsLeft: 0 };
  }
  if (attempts >= WA_CONTROL_OTP_MAX_ATTEMPTS) {
    return { ok: false, reason: 'too_many', attemptsLeft: 0 };
  }
  if (!args.matches) {
    return {
      ok: false,
      reason: 'mismatch',
      attemptsLeft: Math.max(0, WA_CONTROL_OTP_MAX_ATTEMPTS - attempts - 1),
    };
  }
  return { ok: true };
}

export interface WaControlAuditEntry {
  atMs: number;
  uid: string;
  senderMasked: string;
  command: string;
  outcome: string;
  detail?: string;
}

/** Baris log audit tanpa nomor penuh / isi rahasia. */
export function formatWaControlAuditLine(entry: WaControlAuditEntry): string {
  const detail = entry.detail ? ` ${entry.detail.replace(/\s+/g, ' ').slice(0, 160)}` : '';
  return `[wa-control] uid=${entry.uid.slice(0, 6)}… dari=${entry.senderMasked} perintah=${entry.command} hasil=${entry.outcome}${detail}`;
}

export function formatWaMoney(amount: number, currency: string): string {
  const cur = String(currency || 'USD').toUpperCase();
  const sign = amount < 0 ? '-' : '';
  const abs = Math.abs(amount);
  if (cur === 'IDR') return `${sign}Rp${Math.round(abs).toLocaleString('id-ID')}`;
  return `${sign}$${abs.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export interface WaActiveBotCandidate {
  botId: string;
  serial: string;
  name: string;
  symbol: string;
  /** Label akun tersamar, mis. "AKUN REAL •••7940" / "Akun demo MiraTrade". */
  accountLabel: string;
  source: 'lease' | 'demo';
  /** Lease eksekutor heartbeat aplikasi; kedaluwarsa = tidak aktif. */
  leaseExpiresAtMs?: number | null;
  running?: boolean;
  tombstoned: boolean;
  deadlineMs?: number | null;
}

/**
 * Bot aktif = sumber yang sama dengan aplikasi: bot broker yang
 * heartbeat lease eksekutornya masih hidup, atau bot demo server
 * yang running. Konteks/registri historis (waBotContexts, deadline)
 * hanya metadata, TIDAK membuat bot terhitung aktif — bug 1 Jan
 * 2027 status WA bilang 2 aktif padahal aplikasi 0/25 karena bot
 * lama dari konteks historis ikut dihitung. Tombstone dan deadline
 * lewat selalu tidak aktif.
 */
export function selectWaActiveBots(
  candidates: WaActiveBotCandidate[],
  now = Date.now()
): WaActiveBotCandidate[] {
  const byId = new Map<string, WaActiveBotCandidate>();
  for (const bot of candidates || []) {
    if (!bot?.botId || bot.tombstoned) continue;
    if (bot.deadlineMs && bot.deadlineMs <= now) continue;
    if (bot.source === 'lease' && (!bot.leaseExpiresAtMs || bot.leaseExpiresAtMs <= now)) continue;
    if (bot.source === 'demo' && bot.running !== true) continue;
    if (!byId.has(bot.botId)) byId.set(bot.botId, bot);
  }
  return [...byId.values()].sort((a, b) =>
    (a.serial || a.name).localeCompare(b.serial || b.name));
}

export function formatWaActiveBotLine(bot: WaActiveBotCandidate, deadlineText = ''): string {
  const head = [bot.serial, bot.name].filter(Boolean).join(' ');
  const parts = [head, bot.symbol, bot.accountLabel, deadlineText].filter(Boolean);
  return `• ${parts.join(' · ')}`;
}

export interface WaRosterAccount {
  id: string;
  server: string;
  isDemo: boolean | null;
  hot: boolean;
  accountNumber: string;
}

/**
 * Cocokkan akun tersimpan pemilik (login + server bila dikenal) ke
 * roster broker sesudah sesi in-memory hilang (restart server).
 * Nomor akun roster tersamar, jadi cocok 4 digit terakhir + server;
 * hanya cocok TUNGGAL yang dipakai — ambigu = null, akun orang lain
 * tidak pernah dibuka.
 */
export function selectWaRosterAccount(
  roster: WaRosterAccount[],
  login: string,
  serverName = ''
): WaRosterAccount | null {
  const digits = String(login || '').replace(/[^0-9]/g, '');
  if (digits.length < 4) return null;
  const last4 = digits.slice(-4);
  const matches = (roster || []).filter((a) =>
    a.id
    && a.accountNumber.replace(/[^0-9]/g, '').endsWith(last4)
    && (!serverName || a.server.toLowerCase() === serverName.toLowerCase()));
  return matches.length === 1 ? matches[0] : null;
}

/**
 * Kunci anti-dobel webhook kendali: pesan WA yang sama bisa sampai
 * lewat dua jalur (device tenant + nomor sistem) dengan timestamp
 * pesan yang sama. Kunci dari messageId deterministik pengirim;
 * tanpa messageId tidak ada dedupe (perintah sah tidak ditahan).
 */
export function waControlDedupeKey(uid: string, messageId: unknown): string {
  const id = String(messageId || '').trim().slice(0, 120);
  return id ? `${uid}|${id}` : '';
}

export const WA_CONTROL_DEDUPE_TTL_MS = 10 * 60_000;
