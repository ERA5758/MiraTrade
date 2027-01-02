// Mira Command Deck — logika murni overlay animasi saat Autopilot
// dimulai (persetujuan pengguna 1 Jan 2027, "Pakai yg ini aja" merujuk
// mockup revisi seperti video referensi: layar terkunci, aplikasi blur,
// Mira setengah badan mengoperasikan panel hologram).
//
// Fase overlay mengikuti proses asli, bukan durasi pura-pura:
// SCAN PASAR -> ASTRA BERPIKIR (selama request keputusan berjalan) ->
// RISK GATE -> hasil asli dari server. Modul ini hanya memetakan data
// keputusan server menjadi tampilan akhir yang jujur; tidak ada sukses
// palsu dan nama EA hanya muncul sesudah keputusan asli datang.

import { isDisabledCryptoSymbol } from '../engine/marketScanPairs';
import { formatPairPrice } from '../utils/priceFormat.ts';

export type CommandDeckPhase = 'scan' | 'astra' | 'gate' | 'done' | 'error' | 'timeout';

export type CommandDeckMode = 'copilot' | 'demo' | 'real' | 'scan';

export interface CommandDeckDecision {
  status: string;
  gatePass: boolean;
  gateReasons: string[];
  source?: string;
  decision: {
    action: string;
    strategyId?: string;
    symbol: string;
    reason: string;
    nextScanTrigger?: {
      kind: 'price' | 'time'; symbol: string; level?: number; atMs?: number;
      reason: string; levelLabel?: string;
    };
  };
}

export type CommandDeckOutcomeKind =
  | 'copilot_pending'
  | 'demo_active'
  | 'held'
  | 'deactivated'
  | 'already_active'
  | 'rejected'
  | 'error';

export interface CommandDeckOutcome {
  kind: CommandDeckOutcomeKind;
  /** 'done' = panel emas/cyan, 'error' = panel merah. */
  tone: 'done' | 'error';
  title: string;
  detail: string;
  eaName?: string;
  symbol?: string;
}

/** Batas aman overlay: lewat ini overlay tutup, proses server lanjut. */
export const COMMAND_DECK_TIMEOUT_MS = 30_000;

/**
 * Label mode overlay mengikuti mode server asli (bug 2 Jan 2027:
 * Command Deck AKUN REAL tertulis "Autopilot Demo · akun demo saja").
 * Real wajib terbaca uang asli, Co-pilot menunggu persetujuan.
 */
export function commandDeckModeDetail(
  mode: CommandDeckMode,
  language: 'id' | 'en' = 'id'
): string {
  if (language === 'en') {
    return mode === 'scan'
      ? 'Market Scan · free, no Astra quota · skip anytime'
      : mode === 'real'
      ? 'REAL Autopilot · real money · skip anytime'
      : mode === 'copilot'
        ? 'Co-pilot · waiting for your approval · skip anytime'
        : 'Demo Autopilot · demo account only · skip anytime';
  }
  return mode === 'scan'
    ? 'Scan Pasar · gratis, tanpa kuota Astra · kamu bisa lewati kapan saja'
    : mode === 'real'
    ? 'Autopilot AKUN REAL · uang asli · kamu bisa lewati kapan saja'
    : mode === 'copilot'
      ? 'Co-pilot · menunggu persetujuanmu · kamu bisa lewati kapan saja'
      : 'Autopilot Demo · akun demo saja · kamu bisa lewati kapan saja';
}

/**
 * Menyalakan switch / pindah ke Autopilot Demo hanya meminta keputusan
 * baru (memotong 1 kuota Astra) bila keputusan terakhir sudah lebih
 * lama dari ini. Toggle berulang dalam jendela ini tidak membakar
 * kuota; overlay menampilkan status aktif + keputusan terakhir.
 */
export const COMMAND_DECK_FRESH_DECISION_MS = 30 * 60_000;

export function shouldStartDecision(
  lastDecisionAtMs: number | null | undefined,
  nowMs: number = Date.now()
): boolean {
  if (!lastDecisionAtMs) return true;
  return nowMs - lastDecisionAtMs > COMMAND_DECK_FRESH_DECISION_MS;
}

// Nama tampilan EA katalog (sama persis src/engine/scalping.ts).
// Ichimoku sengaja tidak ada: EA itu dimatikan 31 Des 2026 dan risk
// gate menolaknya, jadi tidak boleh tampil sebagai EA terpilih.
export const COMMAND_DECK_EA_NAME: Record<string, string> = {
  EMA_PULLBACK: 'Mira EMA Pullback',
  SUPERTREND_MOMENTUM: 'Mira Supertrend Momentum',
  BOLLINGER_SQUEEZE: 'Mira Bollinger Squeeze Breakout',
  DONCHIAN_BREAKOUT: 'Mira Donchian Breakout',
  LONDON_BREAKOUT: 'Mira London Breakout',
  VWAP_REVERSION: 'Mira VWAP Reversion',
  RANGE_STOCHASTIC: 'Mira Range Stochastic',
  MACD_ZERO: 'Mira MACD Zero Momentum',
  KELTNER_PULLBACK: 'Mira Keltner Pullback',
  CCI_EXTREME: 'Mira CCI Extreme Reversal',
  NY_OPENING_RANGE: 'Mira New York Opening Range',
  GRID_MICRO: 'Mira GRID Micro Scalping',
  RANGE_REJECTION_SIDEWAYS: 'Mira Range Rejection Sideways',
};

export function eaDisplayName(strategyId: string | undefined | null): string | undefined {
  if (!strategyId) return undefined;
  return COMMAND_DECK_EA_NAME[strategyId] || strategyId;
}

const sourceNote = (source: string | undefined, id: boolean): string => {
  if (source === 'engine') {
    return id
      ? ' Keputusan engine berlabel (bukan Astra: kuota habis atau Astra belum terkonfigurasi).'
      : ' Labelled engine decision (not Astra).';
  }
  if (source === 'astra_shared') {
    return id ? ' Pandangan Astra bersama, kuota kamu tidak dipotong.' : ' Shared Astra view, your quota was not charged.';
  }
  return '';
};

/**
 * Petakan keputusan asli server menjadi hasil akhir overlay.
 * Co-pilot berhenti di rekomendasi pending (EA belum jalan);
 * Autopilot Demo yang lolos risk gate berarti EA benar-benar jalan
 * di akun demo; penolakan risk gate tampil merah dengan alasannya.
 */
export function commandDeckOutcome(
  decision: CommandDeckDecision | null | undefined,
  mode: CommandDeckMode,
  language: 'id' | 'en' = 'id'
): CommandDeckOutcome {
  const id = language === 'id';
  if (!decision) {
    return {
      kind: 'error',
      tone: 'error',
      title: id ? 'Keputusan belum terbaca' : 'Decision unavailable',
      detail: id
        ? 'Server belum mengembalikan keputusan. Cek status autopilot di panel/chat, jangan nyalakan ulang membabi buta.'
        : 'The server returned no decision. Check the autopilot status before retrying.',
    };
  }
  const eaName = eaDisplayName(decision.decision.strategyId);
  const symbol = decision.decision.symbol;
  const reason = decision.decision.reason || '';
  const trig = decision.decision.nextScanTrigger;
  const triggerNote = trig
    ? id
      ? ` Trigger scan berikutnya: ${trig.kind === 'time' ? `scan lagi pada jam yang dititipkan Mira (${trig.symbol})` : `menunggu harga ${formatPairPrice(trig.symbol, trig.level, 'id')} · ${trig.symbol}${trig.levelLabel ? ` (${trig.levelLabel})` : ''}`} — ${trig.reason}`
      : ` Next scan trigger: ${trig.kind === 'time' ? `rescan at Mira's set time (${trig.symbol})` : `waiting for price ${formatPairPrice(trig.symbol, trig.level, 'en')} · ${trig.symbol}`} — ${trig.reason}`
    : '';
  const note = sourceNote(decision.source, id) + triggerNote;

  if (!decision.gatePass || decision.status === 'rejected') {
    return {
      kind: 'rejected',
      tone: 'error',
      title: id ? 'Risk gate menolak' : 'Risk gate rejected it',
      detail:
        (decision.gateReasons.filter(Boolean).join(' ') || reason || (id ? 'Preset kamu tidak terpenuhi.' : 'Your preset was not met.')) +
        (id ? ' Tidak ada EA yang diubah.' : ' No EA was changed.'),
      eaName,
      symbol,
    };
  }

  if (decision.status === 'pending_approval') {
    return {
      kind: 'copilot_pending',
      tone: 'done',
      title: id ? 'Rekomendasi siap' : 'Recommendation ready',
      detail:
        (id
          ? `Menunggu persetujuanmu — ${eaName ? `${eaName} belum jalan` : 'EA belum jalan'} sampai kamu tap Setujui. `
          : `Waiting for your approval — nothing runs until you tap Approve. `) +
        reason +
        note,
      eaName,
      symbol,
    };
  }

  if (decision.status === 'executed' || decision.status === 'approved_executed') {
    if (decision.decision.action === 'deactivate' || decision.decision.action === 'delete_pending') {
      return {
        kind: 'deactivated',
        tone: 'done',
        title: id ? 'Mira mematikan EA' : 'Mira stopped an EA',
        detail: reason + note,
        eaName,
        symbol,
      };
    }
    return {
      kind: 'demo_active',
      tone: 'done',
      title: mode === 'real' ? 'AUTOPILOT AKUN REAL AKTIF' : 'AUTOPILOT AKTIF',
      detail:
        (id
          ? `${eaName || 'EA terpilih'} jalan di ${mode === 'real' ? 'AKUN REAL' : 'akun demo'} ${symbol}. `
          : `${eaName || 'Selected EA'} is running on the ${mode === 'real' ? 'REAL account' : 'demo account'} ${symbol}. `) +
        reason +
        note,
      eaName,
      symbol,
    };
  }

  if (decision.status === 'held' || decision.decision.action === 'hold') {
    return {
      kind: 'held',
      tone: 'done',
      title:
        mode === 'real'
          ? id
            ? 'AUTOPILOT AKUN REAL AKTIF — Mira menahan'
            : 'REAL AUTOPILOT ON — Mira is holding'
          : mode === 'demo'
          ? id
            ? 'AUTOPILOT AKTIF — Mira menahan'
            : 'AUTOPILOT ON — Mira is holding'
          : id
            ? 'Co-pilot aktif — Mira menahan'
            : 'Co-pilot on — Mira is holding',
      detail: reason + note,
      symbol,
    };
  }

  return {
    kind: 'error',
    tone: 'error',
    title: id ? 'Hasil belum jelas' : 'Unclear result',
    detail:
      (reason || (id ? `Status server: ${decision.status}.` : `Server status: ${decision.status}.`)) +
      (id ? ' Cek panel/chat sebelum mencoba lagi.' : ' Check the panel/chat before retrying.'),
    eaName,
    symbol,
  };
}

/** Hasil saat switch dinyalakan tetapi keputusan terakhir masih baru. */
export function commandDeckAlreadyActiveOutcome(
  mode: CommandDeckMode,
  lastDecision: CommandDeckDecision | null | undefined,
  language: 'id' | 'en' = 'id'
): CommandDeckOutcome {
  const id = language === 'id';
  const eaName = eaDisplayName(lastDecision?.decision.strategyId);
  return {
    kind: 'already_active',
    tone: 'done',
    title:
      mode === 'real'
        ? 'AUTOPILOT AKUN REAL AKTIF'
        : mode === 'demo'
        ? 'AUTOPILOT AKTIF'
        : id
          ? 'Co-pilot aktif'
          : 'Co-pilot on',
    detail: id
      ? `Keputusan terakhir masih baru${eaName ? ` (${eaName})` : ''}, jadi Mira tidak meminta keputusan baru dan kuota Astra tidak dipotong. Mira tetap memantau di server.`
      : 'The last decision is still fresh, so no new Astra decision was requested and no quota was charged. Mira keeps watching on the server.',
    eaName,
    symbol: lastDecision?.decision.symbol,
  };
}

export function commandDeckErrorOutcome(
  message: string,
  language: 'id' | 'en' = 'id'
): CommandDeckOutcome {
  const id = language === 'id';
  return {
    kind: 'error',
    tone: 'error',
    title: id ? 'Autopilot belum bisa dimulai' : 'Autopilot could not start',
    detail: message || (id ? 'Server menolak permintaan. Cek status autopilot.' : 'The server rejected the request.'),
  };
}

export function commandDeckTimeoutOutcome(language: 'id' | 'en' = 'id'): CommandDeckOutcome {
  const id = language === 'id';
  return {
    kind: 'already_active',
    tone: 'done',
    title: id ? 'Mira tetap bekerja di server' : 'Mira keeps working on the server',
    detail: id
      ? 'Keputusan belum selesai dalam 30 detik. Overlay ditutup supaya kamu tidak terkunci; hasilnya muncul di chat/panel autopilot.'
      : 'The decision is still running after 30 seconds. The overlay closes so you are not locked out; the result appears in the chat/panel.',
  };
}

// --- Animasi scan semua pair (persetujuan pengguna 2 Jan 2027,
// mockup widget-b48a7f5ee47a): mode Otomatis panel hologram tiap
// pair tercentang bergantian menyala emas lalu centang hijau.
// Daftar mengikuti centang preset asli, bukan hardcode. ---

const COMMAND_DECK_CRYPTO = new Set(['BTCUSD', 'ETHUSD']);

/** Label panel: crypto memakai simbol USDT broker, emas/forex tetap. */
export function commandDeckPairLabel(symbol: string): string {
  const s = String(symbol || '').toUpperCase();
  if (COMMAND_DECK_CRYPTO.has(s)) return `${s.slice(0, -3)}USDT`;
  if (s.endsWith('USDTM')) return s.slice(0, -1);
  return s;
}

export interface CommandDeckMiniTimeframe {
  timeframe: 'H1' | 'M15' | 'M5';
  closes: number[];
  support: number | null;
  resistance: number | null;
  trendline: { x1: number; y1: number; x2: number; y2: number } | null;
  fibonacci: { levels: Array<{ ratio: number; price: number }>; zone: { top: number; bottom: number } } | null;
  swings: Array<{ index: number; price: number; kind: 'high' | 'low' }>;
  patternName: string | null;
  verdict: string;
  decimals: number;
  candleCount: number;
}

export interface CommandDeckScanPair {
  symbol: string;
  label: string;
  /** Mini Analisis Live asli per timeframe (mode Scan Pasar). */
  mini?: CommandDeckMiniTimeframe[];
  /** Rezim asli hasil scan server; kosong = belum ada hasil. */
  regimeLabel?: string;
  /** Alasan ringkas pair dilewati (pasar tutup/candle kurang/dll). */
  skippedReason?: string;
  best?: boolean;
}

export interface CommandDeckRadarPair {
  symbol: string;
  mini?: CommandDeckMiniTimeframe[];
  regime?: string | null;
  regimeLabel?: string | null;
  marketClosed?: boolean;
  best?: boolean;
  error?: string | null;
}

/**
 * Daftar panel scan dari preset asli: Manual = satu pair, Otomatis =
 * semua centang berurutan apa adanya. Rezim/alasan dilewati hanya
 * diisi bila hasil scan server diberikan (radarPairs); sebelum hasil
 * datang panel menulis Scanning, rezim tidak dikarang.
 */
export function buildCommandDeckScanPairs(input: {
  pairMode?: 'manual' | 'auto' | null;
  symbols?: string[] | null;
  symbol?: string | null;
  radarPairs?: CommandDeckRadarPair[] | null;
  language?: 'id' | 'en';
}): CommandDeckScanPair[] {
  const id = (input.language || 'id') === 'id';
  const raw =
    input.pairMode === 'auto' && input.symbols && input.symbols.length
      ? input.symbols
      : [input.symbol || input.symbols?.[0] || 'XAUUSD'];
  const seen = new Set<string>();
  const symbols: string[] = [];
  for (const s of raw) {
    const sym = String(s || '').toUpperCase();
    if (sym && !seen.has(sym) && !isDisabledCryptoSymbol(sym)) {
      seen.add(sym);
      symbols.push(sym);
    }
  }
  const radar = new Map(
    (input.radarPairs || []).map((p) => [String(p.symbol || '').toUpperCase(), p])
  );
  return symbols.map((symbol) => {
    const r = radar.get(symbol);
    if (!r) return { symbol, label: commandDeckPairLabel(symbol) };
    if (r.error) {
      return {
        symbol,
        label: commandDeckPairLabel(symbol),
        skippedReason: r.error,
        best: Boolean(r.best),
        mini: r.mini,
      };
    }
    if (r.marketClosed) {
      return {
        symbol,
        label: commandDeckPairLabel(symbol),
        skippedReason: id ? 'dilewati · pasar tutup' : 'skipped · market closed',
        best: Boolean(r.best),
      };
    }
    return {
      symbol,
      label: commandDeckPairLabel(symbol),
      regimeLabel: r.regimeLabel || r.regime || undefined,
      best: Boolean(r.best),
      mini: r.mini,
    };
  });
}

/** Satu panel menyala per langkah; 11 pair tetap di bawah batas 30 dtk. */
export const COMMAND_DECK_SCAN_STEP_MS = 650;

export function commandDeckScanDurationMs(pairCount: number): number {
  if (pairCount <= 1) return 1100;
  return Math.max(1100, pairCount * COMMAND_DECK_SCAN_STEP_MS);
}

/** Indeks panel yang sedang dipindai; -1 = semua selesai. */
export function commandDeckActiveScanIndex(elapsedMs: number, pairCount: number): number {
  if (pairCount <= 0) return -1;
  const idx = Math.floor(Math.max(0, elapsedMs) / COMMAND_DECK_SCAN_STEP_MS);
  return idx >= pairCount ? -1 : idx;
}

/** Label fase: AUTO SCAN · <pair> lalu ASTRA BERPIKIR · n PAIR DINILAI. */
export function commandDeckScanPhaseLabel(
  phase: CommandDeckPhase,
  pairs: CommandDeckScanPair[],
  activeIndex: number,
  language: 'id' | 'en' = 'id'
): string | null {
  const id = language === 'id';
  if (phase === 'scan' && pairs.length > 1) {
    const current = pairs[Math.min(Math.max(activeIndex, 0), pairs.length - 1)];
    return `AUTO SCAN · ${current.label}`;
  }
  if (phase === 'astra' && pairs.length > 1) {
    return id
      ? `ASTRA BERPIKIR · ${pairs.length} PAIR DINILAI`
      : `ASTRA THINKING · ${pairs.length} PAIRS ASSESSED`;
  }
  return null;
}

/** Hasil akhir overlay Scan Pasar manual (bukan autopilot/Astra). */
export function commandDeckMarketScanOutcome(
  results: Array<{ symbol: string; ok: boolean; best?: boolean; error?: string; scan?: { regimeLabel?: string } }>,
  language: 'id' | 'en' = 'id'
): CommandDeckOutcome {
  const id = language === 'id';
  const best = results.find((r) => r.best && r.ok) || results.find((r) => r.ok);
  if (!best) {
    return {
      kind: 'error', tone: 'error',
      title: id ? 'Semua pair dilewati' : 'All pairs skipped',
      detail: id
        ? 'Alasannya ada di kartu tiap pair. Tidak ada hasil karangan.'
        : 'Reasons are on each pair card. No invented results.',
    };
  }
  const okCount = results.filter((r) => r.ok).length;
  return {
    kind: 'held', tone: 'done',
    title: id ? `SCAN SELESAI · ${commandDeckPairLabel(best.symbol)} TERBAIK` : `SCAN DONE · ${commandDeckPairLabel(best.symbol)} BEST`,
    detail: id
      ? `${okCount} dari ${results.length} pair terbaca dari candle broker${best.scan?.regimeLabel ? `, terbaik ${best.scan.regimeLabel}` : ''}. Hasil lengkap di kartu Scan Pasar. Gratis, tanpa kuota Astra.`
      : `${okCount} of ${results.length} pairs read from broker candles. Full results on the Market Scan cards. Free, no Astra quota.`,
    symbol: best.symbol,
  };
}

/** Animasi scan 3 timeframe tiap pair (detail pengguna 2 Jan 2027):
 *  H1 -> M15 -> M5 menyala berurutan di panel tiap pair, seluruh
 *  rangkaian 10 detik per pair (mockup v3).
 *  Hasil asli yang datang lebih dulu tetap langsung ditampilkan;
 *  request lebih lama dari 10 detik = status menunggu jujur. */
export const COMMAND_DECK_TF_LABELS = ['H1', 'M15', 'M5'] as const;
/** Mockup v3 disetujui pengguna: 10 detik PER pair. */
export const COMMAND_DECK_SCAN_PER_PAIR_MS = 10000;
export const COMMAND_DECK_SCAN_TOTAL_MS = COMMAND_DECK_SCAN_PER_PAIR_MS;

export function commandDeckTfStepMs(_pairCount?: number): number {
  return Math.round(COMMAND_DECK_SCAN_PER_PAIR_MS / COMMAND_DECK_TF_LABELS.length);
}

export function commandDeckMiniDurationMs(pairCount: number): number {
  return Math.max(1, pairCount) * COMMAND_DECK_SCAN_PER_PAIR_MS;
}

/** Pair yang sedang dipresentasikan pada elapsed tertentu. */
export function commandDeckMiniPairIndex(elapsedMs: number, pairCount: number): number {
  if (pairCount <= 0) return -1;
  const idx = Math.floor(Math.max(0, elapsedMs) / COMMAND_DECK_SCAN_PER_PAIR_MS);
  return idx >= pairCount ? -1 : idx;
}

/** Indeks TF aktif untuk pair ke-i pada elapsed tertentu; -1 belum
 *  mulai, 3 = tiga TF selesai. */
export function commandDeckTfIndex(elapsedMs: number, pairIndex: number, pairCount: number): number {
  const step = commandDeckTfStepMs(pairCount);
  const local = Math.floor(Math.max(0, elapsedMs) / step) - pairIndex * COMMAND_DECK_TF_LABELS.length;
  return Math.max(-1, Math.min(COMMAND_DECK_TF_LABELS.length, local));
}

export function commandDeckScanWaiting(
  elapsedMs: number,
  finished: boolean,
  pairCount = 1
): boolean {
  return !finished && elapsedMs > commandDeckMiniDurationMs(pairCount);
}
