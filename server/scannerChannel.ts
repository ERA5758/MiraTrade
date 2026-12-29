// Panel admin AI Scanner -> saluran WhatsApp (Format B edukasi +
// posting hasil), keputusan pengguna 29 Des 2026.
//
// Sumber: hasil scan Mira AI Scanner Pro dari akun DEMO admin saja.
// Jumlah scanner tidak dibatasi; antrean hanya diberi jeda detik antar
// kiriman. Idempoten: satu scan = satu posting awal, posting hasil
// terhubung ke posting awalnya. Kuota WhatsApp pelanggan tidak dipotong
// (jalur ini tidak melewati MiraHub pelanggan).
//
// Bahasa publik terkunci: tanda arah bacaan NAIK/TURUN, bukan ajakan
// buy/sell, tanpa janji profit/winrate, footer persis CHANNEL_FOOTER.

import fs from 'node:fs';
import path from 'node:path';
import type { ScannerJournalEntry } from '../src/types/trading.ts';

export const CHANNEL_FOOTER = [
  'Ini cara MiraTrade membaca pasar di akun demo.',
  'Edukasi, bukan saran investasi. Demo dulu, paham dulu, baru real.',
  'miratrade.web.id daftar gratis',
].join('\n');

export const DIRECTION_DISCLAIMER =
  'Ini arah bacaan scanner, bukan ajakan buy/sell.';

export type ChannelDirection = 'up' | 'down';
export type ChannelMode = 'approval' | 'auto';
export type ChannelPostStatus =
  | 'pending_approval'
  | 'queued'
  | 'scheduled'
  | 'sending'
  | 'sent'
  | 'failed'
  | 'rejected'
  | 'skipped';

export interface ScannerChannelSettings {
  /** Sakelar utama. Default mati: tidak ada posting sebelum admin menyalakan. */
  enabled: boolean;
  /** approval = setujui dulu di panel; auto = langsung antre kirim. */
  mode: ChannelMode;
  channelId: string;
  channelName: string;
  /** Sakelar darurat: menghentikan semua pengiriman, antrean tetap utuh. */
  emergencyStop: boolean;
  /** Jeda minimum antar kiriman (detik). Satu-satunya pembatas jumlah. */
  gapSeconds: number;
  /** Posting hasil dibuat sekian jam sesudah posting awal terkirim. */
  outcomeDelayHours: number;
  updatedAtMs: number;
  updatedBy: string;
}

export interface ChannelOutcome {
  kind:
    | 'touched_resistance'
    | 'held_support'
    | 'broke_support'
    | 'touched_support'
    | 'held_resistance'
    | 'broke_resistance'
    | 'still_between';
  label: string;
  checkedAtMs: number;
  currentPrice: number;
  highSince: number;
  lowSince: number;
}

export interface ScannerChannelPost {
  /** Posting awal: id scan. Posting hasil: `${entryId}:outcome`. */
  id: string;
  kind: 'initial' | 'outcome';
  entryId: string;
  parentPostId?: string;
  status: ChannelPostStatus;
  direction: ChannelDirection;
  symbol: string;
  timeframe: string;
  strategyName: string;
  scannerStatus: string;
  score: number;
  scanPrice: number;
  support: number | null;
  resistance: number | null;
  reasons: string[];
  scanAtMs: number;
  createdAtMs: number;
  scheduledAtMs: number;
  sentAtMs?: number;
  messageId?: string;
  channelId?: string;
  attempts: number;
  error?: string;
  caption: string;
  outcome?: ChannelOutcome;
  /** Entri scanner utuh (candles+anotasi) untuk render snapshot saat kirim. */
  entry: ScannerJournalEntry;
}

export type ScannerChannelSource = 'demo_internal' | 'exness_demo' | 'exness_bridge';

/** Scan terakhir yang terdeteksi server, apa pun hasilnya (panel jujur). */
export interface ScannerChannelLastScan {
  atMs: number;
  entryId: string;
  symbol: string;
  timeframe: string;
  strategyName: string;
  scannerStatus: string;
  source: ScannerChannelSource;
  outcome: 'queued' | 'pending_approval' | 'skipped' | 'duplicate';
  reason?: string;
}

export interface ScannerChannelState {
  settings: ScannerChannelSettings;
  /** UID Firebase admin yang teridentifikasi (akun demo sumber scan). */
  adminUid: string;
  lastSentAtMs: number;
  posts: ScannerChannelPost[];
  lastScan: ScannerChannelLastScan | null;
}

export const DEFAULT_SETTINGS: ScannerChannelSettings = {
  enabled: false,
  mode: 'approval',
  channelId: '',
  channelName: '',
  emergencyStop: false,
  gapSeconds: 20,
  outcomeDelayHours: 4,
  updatedAtMs: 0,
  updatedBy: '',
};

const MAX_POSTS = 300;

export function directionOfEntry(entry: ScannerJournalEntry): ChannelDirection {
  return entry.side === 'SELL' ? 'down' : 'up';
}

export function directionLabel(direction: ChannelDirection): string {
  return direction === 'up' ? '📈 Arah bacaan: NAIK' : '📉 Arah bacaan: TURUN';
}

function fmtPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) return '-';
  const abs = Math.abs(v);
  return abs >= 100 ? v.toFixed(2) : abs >= 10 ? v.toFixed(3) : v.toFixed(5);
}

export function formatWib(ms: number): string {
  return (
    new Date(ms).toLocaleString('id-ID', {
      timeZone: 'Asia/Jakarta',
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    }) + ' WIB'
  );
}

function scannerStatusText(status: string): string {
  switch (status) {
    case 'PASSED':
      return 'sinyal lolos pemeriksaan scanner';
    case 'HELD':
      return 'sinyal ditahan scanner (tidak dibuka)';
    case 'PENDING_APPROVAL':
      return 'sinyal menunggu persetujuan di aplikasi';
    case 'APPROVED':
      return 'sinyal disetujui di aplikasi';
    case 'REJECTED':
      return 'sinyal dilewati di aplikasi';
    case 'EXPIRED':
      return 'sinyal hangus sebelum dibuka';
    default:
      return 'hasil pemeriksaan scanner';
  }
}

/** Caption posting awal: format edukasi terkunci, footer persis. */
export function formatChannelCaption(post: {
  direction: ChannelDirection;
  symbol: string;
  timeframe: string;
  strategyName: string;
  scannerStatus: string;
  score: number;
  scanPrice: number;
  support: number | null;
  resistance: number | null;
  reasons: string[];
  scanAtMs: number;
}): string {
  const reasons = post.reasons.filter(Boolean).slice(0, 3);
  const lines = [
    `*Mira AI Scanner — ${post.symbol} ${post.timeframe}*`,
    directionLabel(post.direction),
    DIRECTION_DISCLAIMER,
    '',
    `Harga saat scan: ${fmtPrice(post.scanPrice)} · ${formatWib(post.scanAtMs)}`,
    `Support: ${fmtPrice(post.support)}`,
    `Resistance: ${fmtPrice(post.resistance)}`,
    '',
    `Strategi yang membaca: ${post.strategyName} (${scannerStatusText(post.scannerStatus)}).`,
    `Skor kualitas sinyal: ${post.score}/100 (bukan peluang menang).`,
    ...(reasons.length ? ['', 'Alasan bacaan:', ...reasons.map((r) => `• ${r}`)] : []),
    '',
    'Beberapa jam lagi kami posting hasilnya di saluran ini: apakah harga menyentuh resistance, bertahan di support, atau menembusnya. Hasil jelek pun tetap diposting.',
    '',
    CHANNEL_FOOTER,
  ];
  return lines.join('\n').slice(0, 4096);
}

/**
 * Klasifikasi hasil beberapa jam sesudah scan, dari high/low sejak scan.
 * Hasil yang melawan arah bacaan tetap dilabeli apa adanya.
 */
export function classifyOutcome(input: {
  direction: ChannelDirection;
  support: number | null;
  resistance: number | null;
  currentPrice: number;
  highSince: number;
  lowSince: number;
}): { kind: ChannelOutcome['kind']; label: string } {
  const { direction, support, resistance, currentPrice, highSince, lowSince } = input;
  const hasS = support !== null && Number.isFinite(support) && support > 0;
  const hasR = resistance !== null && Number.isFinite(resistance) && resistance > 0;
  if (direction === 'up') {
    if (hasS && currentPrice < (support as number)) {
      return { kind: 'broke_support', label: 'Harga menembus support — arah bacaan naik tidak terbukti pada jendela ini.' };
    }
    if (hasR && highSince >= (resistance as number)) {
      return { kind: 'touched_resistance', label: 'Harga menyentuh resistance yang disebut saat scan.' };
    }
    if (hasS && lowSince <= (support as number)) {
      return { kind: 'held_support', label: 'Harga sempat menyentuh support lalu bertahan di atasnya.' };
    }
    return { kind: 'still_between', label: 'Harga masih bergerak di antara support dan resistance; belum ada yang tersentuh.' };
  }
  if (hasR && currentPrice > (resistance as number)) {
    return { kind: 'broke_resistance', label: 'Harga menembus resistance — arah bacaan turun tidak terbukti pada jendela ini.' };
  }
  if (hasS && lowSince <= (support as number)) {
    return { kind: 'touched_support', label: 'Harga menyentuh support yang disebut saat scan.' };
  }
  if (hasR && highSince >= (resistance as number)) {
    return { kind: 'held_resistance', label: 'Harga sempat menyentuh resistance lalu bertahan di bawahnya.' };
  }
  return { kind: 'still_between', label: 'Harga masih bergerak di antara support dan resistance; belum ada yang tersentuh.' };
}

/** Caption posting hasil: terhubung ke posting awal, footer sama persis. */
export function formatOutcomeCaption(post: ScannerChannelPost, outcome: ChannelOutcome): string {
  const lines = [
    `*Hasil bacaan scanner — ${post.symbol} ${post.timeframe}*`,
    directionLabel(post.direction),
    DIRECTION_DISCLAIMER,
    '',
    `Scan awal: ${formatWib(post.scanAtMs)} · harga ${fmtPrice(post.scanPrice)}`,
    `Support: ${fmtPrice(post.support)} · Resistance: ${fmtPrice(post.resistance)}`,
    `Dicek: ${formatWib(outcome.checkedAtMs)} · harga sekarang ${fmtPrice(outcome.currentPrice)}`,
    `Rentang sejak scan: terendah ${fmtPrice(outcome.lowSince)} · tertinggi ${fmtPrice(outcome.highSince)}`,
    '',
    outcome.label,
    '',
    'Hasil ini dicatat apa adanya, termasuk bila arah bacaan tidak terbukti. Satu hasil bukan bukti strategi selalu benar.',
    '',
    CHANNEL_FOOTER,
  ];
  return lines.join('\n').slice(0, 4096);
}

export function sanitizeSettings(raw: unknown, prev: ScannerChannelSettings): ScannerChannelSettings {
  const r = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const gap = Number(r.gapSeconds);
  const delay = Number(r.outcomeDelayHours);
  return {
    enabled: typeof r.enabled === 'boolean' ? r.enabled : prev.enabled,
    mode: r.mode === 'auto' || r.mode === 'approval' ? r.mode : prev.mode,
    channelId:
      typeof r.channelId === 'string' ? r.channelId.trim().slice(0, 200) : prev.channelId,
    channelName:
      typeof r.channelName === 'string' ? r.channelName.trim().slice(0, 200) : prev.channelName,
    emergencyStop:
      typeof r.emergencyStop === 'boolean' ? r.emergencyStop : prev.emergencyStop,
    gapSeconds: Number.isFinite(gap) ? Math.max(0, Math.min(3600, Math.round(gap))) : prev.gapSeconds,
    outcomeDelayHours: Number.isFinite(delay)
      ? Math.max(0.25, Math.min(72, delay))
      : prev.outcomeDelayHours,
    updatedAtMs: prev.updatedAtMs,
    updatedBy: prev.updatedBy,
  };
}

function emptyState(): ScannerChannelState {
  return {
    settings: { ...DEFAULT_SETTINGS },
    adminUid: '',
    lastSentAtMs: 0,
    posts: [],
    lastScan: null,
  };
}

function sanitizeLastScan(raw: unknown): ScannerChannelLastScan | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const atMs = Number(r.atMs) || 0;
  if (!atMs || !String(r.entryId || '')) return null;
  const outcome = ['queued', 'pending_approval', 'skipped', 'duplicate'].includes(
    String(r.outcome)
  )
    ? (String(r.outcome) as ScannerChannelLastScan['outcome'])
    : 'skipped';
  const source = ['demo_internal', 'exness_demo', 'exness_bridge'].includes(String(r.source))
    ? (String(r.source) as ScannerChannelSource)
    : 'exness_bridge';
  return {
    atMs,
    entryId: String(r.entryId).slice(0, 200),
    symbol: String(r.symbol || '').slice(0, 30),
    timeframe: String(r.timeframe || '').slice(0, 10),
    strategyName: String(r.strategyName || '').slice(0, 120),
    scannerStatus: String(r.scannerStatus || '').slice(0, 40),
    source,
    outcome,
    ...(r.reason ? { reason: String(r.reason).slice(0, 300) } : {}),
  };
}

/** Penyimpanan file JSON atomik di volume server (pola demoEngine/waStore). */
export class ScannerChannelStore {
  private filePath: string;
  state: ScannerChannelState;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'scanner-channel.json');
    this.state = emptyState();
    try {
      const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as Partial<ScannerChannelState>;
      this.state = {
        settings: sanitizeSettings(parsed.settings, { ...DEFAULT_SETTINGS }),
        adminUid: String(parsed.adminUid || ''),
        lastSentAtMs: Number(parsed.lastSentAtMs) || 0,
        posts: Array.isArray(parsed.posts) ? (parsed.posts as ScannerChannelPost[]) : [],
        lastScan: sanitizeLastScan(parsed.lastScan),
      };
      // Kiriman yang terputus restart tidak boleh dianggap terkirim:
      // kembalikan ke antrean; idempotencyKey yang sama menjaga dobel.
      for (const post of this.state.posts) {
        if (post.status === 'sending') post.status = 'queued';
      }
    } catch {
      this.state = emptyState();
    }
  }

  save(): void {
    this.state.posts = this.state.posts.slice(0, MAX_POSTS);
    fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
    const tmp = `${this.filePath}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(this.state));
    fs.renameSync(tmp, this.filePath);
  }

  findPost(id: string): ScannerChannelPost | undefined {
    return this.state.posts.find((p) => p.id === id);
  }

  private noteLastScan(
    entry: ScannerJournalEntry,
    nowMs: number,
    source: ScannerChannelSource,
    outcome: ScannerChannelLastScan['outcome'],
    reason?: string
  ): void {
    this.state.lastScan = {
      atMs: nowMs,
      entryId: entry.id,
      symbol: entry.symbol,
      timeframe: entry.timeframe,
      strategyName: entry.strategyName,
      scannerStatus: entry.status,
      source,
      outcome,
      ...(reason ? { reason: reason.slice(0, 300) } : {}),
    };
  }

  /**
   * Scan admin yang tidak masuk antrean (mis. akun broker belum
   * terverifikasi demo di server) tetap dicatat sebagai scan terakhir
   * beserta alasannya, supaya panel tidak diam 0 riwayat.
   */
  recordSkippedScan(
    entry: ScannerJournalEntry,
    nowMs: number,
    reason: string,
    source: ScannerChannelSource = 'exness_bridge'
  ): void {
    this.noteLastScan(entry, nowMs, source, 'skipped', reason);
    this.save();
  }

  /**
   * Hasil scan akun demo admin masuk antrean sesuai mode.
   * Idempoten per id scan: panggilan ulang mengembalikan posting yang sama.
   *
   * Akun demo Exness admin berjalan lewat jalur exness_bridge (bot
   * klien -> /api/wa-notifications/scanner-event), jadi executionMode
   * entri itu 'exness_bridge' walau akunnya demo. Jalur itu hanya
   * boleh masuk bila server sudah memverifikasi akun broker admin
   * adalah demo (verifiedDemoAdmin) — tanpa bukti itu tetap dilewati.
   */
  enqueueScan(
    entry: ScannerJournalEntry,
    nowMs: number,
    opts: { verifiedDemoAdmin?: boolean; source?: ScannerChannelSource } = {}
  ): ScannerChannelPost {
    const source: ScannerChannelSource =
      opts.source || (entry.executionMode === 'demo' ? 'demo_internal' : 'exness_bridge');
    const existing = this.findPost(entry.id);
    if (existing) {
      this.noteLastScan(
        entry,
        nowMs,
        source,
        'duplicate',
        'Scan yang sama sudah tercatat untuk saluran (idempoten, tidak diposting dobel).'
      );
      this.save();
      return existing;
    }
    const settings = this.state.settings;
    const direction = directionOfEntry(entry);
    const base: ScannerChannelPost = {
      id: entry.id,
      kind: 'initial',
      entryId: entry.id,
      status: 'queued',
      direction,
      symbol: entry.symbol,
      timeframe: entry.timeframe,
      strategyName: entry.strategyName,
      scannerStatus: entry.status,
      score: entry.score,
      scanPrice: entry.entryPrice,
      support: entry.annotation?.support ?? null,
      resistance: entry.annotation?.resistance ?? null,
      reasons: (entry.reasons || []).slice(0, 8),
      scanAtMs: entry.createdAt || nowMs,
      createdAtMs: nowMs,
      scheduledAtMs: nowMs,
      attempts: 0,
      caption: '',
      entry,
    };
    base.caption = formatChannelCaption(base);
    if (entry.executionMode !== 'demo' && !opts.verifiedDemoAdmin) {
      base.status = 'skipped';
      base.error =
        'Akun broker admin belum terverifikasi demo di server: saluran hanya memakai scan akun demo admin.';
    } else if (entry.status === 'ERROR') {
      base.status = 'skipped';
      base.error = 'Scanner gagal menilai sinyal ini, tidak ada arah bacaan yang jujur untuk diposting.';
    } else if (!settings.enabled) {
      base.status = 'skipped';
      base.error = 'Sakelar saluran mati saat scan ini terjadi.';
    } else if (settings.mode === 'approval') {
      base.status = 'pending_approval';
    } else {
      base.status = 'queued';
    }
    this.state.posts.unshift(base);
    this.noteLastScan(
      entry,
      nowMs,
      source,
      base.status === 'pending_approval'
        ? 'pending_approval'
        : base.status === 'queued'
          ? 'queued'
          : 'skipped',
      base.error
    );
    this.save();
    return base;
  }

  approve(id: string, nowMs: number): ScannerChannelPost | null {
    const post = this.findPost(id);
    if (!post || post.status !== 'pending_approval') return null;
    post.status = 'queued';
    post.scheduledAtMs = nowMs;
    post.error = undefined;
    this.save();
    return post;
  }

  reject(id: string): ScannerChannelPost | null {
    const post = this.findPost(id);
    if (!post || (post.status !== 'pending_approval' && post.status !== 'queued')) return null;
    post.status = 'rejected';
    this.save();
    return post;
  }

  /** Posting hasil terhubung posting awal; dibuat sekali saat awal terkirim. */
  scheduleOutcome(initial: ScannerChannelPost, nowMs: number): ScannerChannelPost {
    const outcomeId = `${initial.entryId}:outcome`;
    const existing = this.findPost(outcomeId);
    if (existing) return existing;
    const outcome: ScannerChannelPost = {
      ...initial,
      id: outcomeId,
      kind: 'outcome',
      parentPostId: initial.id,
      status: 'scheduled',
      createdAtMs: nowMs,
      scheduledAtMs: nowMs + this.state.settings.outcomeDelayHours * 3_600_000,
      sentAtMs: undefined,
      messageId: undefined,
      attempts: 0,
      error: undefined,
      caption: '',
      outcome: undefined,
    };
    this.state.posts.unshift(outcome);
    this.save();
    return outcome;
  }

  /** Posting berikutnya yang boleh dikirim sekarang (jeda detik dihormati). */
  nextDue(nowMs: number): ScannerChannelPost | null {
    const { settings, lastSentAtMs } = this.state;
    if (!settings.enabled || settings.emergencyStop || !settings.channelId) return null;
    if (nowMs - lastSentAtMs < settings.gapSeconds * 1000) return null;
    const due = this.state.posts
      .filter((p) => p.status === 'queued' && p.scheduledAtMs <= nowMs)
      .sort((a, b) => a.scheduledAtMs - b.scheduledAtMs || a.createdAtMs - b.createdAtMs);
    return due[0] || null;
  }

  /** Posting hasil yang waktunya tiba dan perlu dihitung hasilnya. */
  dueOutcomes(nowMs: number): ScannerChannelPost[] {
    if (!this.state.settings.enabled || this.state.settings.emergencyStop) return [];
    return this.state.posts.filter((p) => p.status === 'scheduled' && p.scheduledAtMs <= nowMs);
  }
}

/** Ringkasan aman untuk panel admin (tanpa candles mentah). */
export function publicPost(post: ScannerChannelPost): Record<string, unknown> {
  const { entry: _entry, ...rest } = post;
  return rest;
}
