// ---------------------------------------------------------------------------
// Mira Autopilot Pro — Co-pilot + Autopilot Demo + Autopilot Real
// preset kecil (dibuka atas persetujuan pengguna 1 Jan 2027 21.30 WIB).
//
// Keputusan pengguna: khusus Pro, GPT Astra 6 dipanggil backend tanpa MCP,
// kuota terkunci 120 keputusan Astra/bulan. Real hanya preset kecil dengan
// preset pengguna (lot 0,01-0,10 dan maks 1-10 posisi terbuka bersamaan pilihan pengguna dengan peringatan risiko di atas lot 0,01 / 2 posisi, preset terpisah dari
// Demo, persetujuan risiko AKUN REAL tercatat) dan hanya sesudah risk gate
// server deterministik lolos. Pengguna sendiri yang menyalakan dari HP.
//
// Pembagian kerja:
// - Astra hanya memilih tindakan terstruktur (aktifkan EA katalog /
//   matikan EA autopilot / tahan / hapus pending bot demo).
// - Risk gate di modul ini adalah otoritas akhir; preset pengguna tidak
//   bisa diubah AI, lot tidak bisa dinaikkan AI, penjaga tidak bisa
//   dimatikan AI.
// - Pemantauan rutin engine; Astra hanya awal sesi, rezim berubah, atau
//   permintaan pengguna. Kuota habis = keputusan engine berlabel jujur,
//   bukan diam-diam tetap Astra.
// ---------------------------------------------------------------------------

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  ACTIVE_SCALPING_PRESETS,
  isForwardTestOnlyStrategy,
  isScalpingStrategyDisabled,
  isScalpingStrategyId,
  scalpingPreset,
} from '../src/engine/scalping.ts';
import { EA_CATEGORY_BY_STRATEGY, type EaCategoryId } from '../src/engine/eaCategories.ts';
import { formatPairPrice } from '../src/utils/priceFormat.ts';
import {
  DISABLED_CRYPTO_REASON_ID,
  DISABLED_CRYPTO_SYMBOLS,
  isDisabledCryptoSymbol,
} from '../src/engine/marketScanPairs.ts';
export { DISABLED_CRYPTO_REASON_ID, DISABLED_CRYPTO_SYMBOLS, isDisabledCryptoSymbol };
import type { PlanId, ScalpingStrategyId } from '../src/types/trading.ts';
import type {
  AutopilotJournalEntry,
  AutopilotRadarState,
} from './autopilotLearning.ts';
import {
  buildThesisPanelView,
  sanitizeAutopilotTheses,
  type AutopilotThesis,
} from './autopilotThesis.ts';

export const AUTOPILOT_QUOTA_PER_MONTH = 120;
/** Trial Advanced Mira Autopilot (ide pengguna 2 Jan 2027, mockup
 *  animasi disetujui): Advanced boleh klaim uji coba Autopilot Pro
 *  termasuk Real, slot terbatas per bulan WIB siapa cepat, sekali
 *  per akun selamanya. Kuota trial TERPISAH dari kuota Pro 120. */
export const AUTOPILOT_TRIAL_SLOTS_PER_MONTH = 50;
export const AUTOPILOT_TRIAL_DAYS = 7;
export const AUTOPILOT_TRIAL_DECISIONS = 30;
export const AUTOPILOT_TRIAL_MAX_POSITIONS = 2;
/** Paket hemat kuota (persetujuan pengguna 2 Jan 2027): 120/bulan
 *  dipacing ~4 keputusan/hari; 1 cadangan harian hanya untuk momen
 *  penting (trigger berubah bermakna / rezim besar / EA hilang). */
export const AUTOPILOT_DAILY_QUOTA_TARGET = 4;
export const AUTOPILOT_DAILY_QUOTA_RESERVE = 1;
export const AUTOPILOT_DAILY_QUOTA_MAX = 6;
/** Skor aktivasi deterministik 0-100; EA hanya jalan bila skor pair
 *  mencapai ambang preset pengguna (default 70, AI tidak bisa ubah). */
export const AUTOPILOT_DEFAULT_ACTIVATION_SCORE = 70;
/** Tiga pola Autopilot (ide pengguna 2 Jan 2027, mockup disetujui):
 *  pola mengubah ambang skor, pacing Astra, maks posisi efektif, dan
 *  jeda antar keputusan otomatis. Pola TIDAK mengubah batas rugi/
 *  keuntungan harian, pair, lot, atau jam preset pengguna. Kuota
 *  termasuk tetap 120/bulan di semua pola; Agresif habis lebih cepat. */
export type AutopilotPattern = 'konservatif' | 'optimal' | 'agresif';
export interface AutopilotPatternDef {
  id: AutopilotPattern; label: string; scoreThreshold: number;
  decisionsPerDay: number; maxPositions: number; cooldownMs: number;
}
export const AUTOPILOT_PATTERNS: Record<AutopilotPattern, AutopilotPatternDef> = {
  konservatif: { id: 'konservatif', label: 'Konservatif', scoreThreshold: 80, decisionsPerDay: 2, maxPositions: 1, cooldownMs: 30 * 60_000 },
  optimal: { id: 'optimal', label: 'Optimal', scoreThreshold: 70, decisionsPerDay: 4, maxPositions: 2, cooldownMs: 30 * 60_000 },
  agresif: { id: 'agresif', label: 'Agresif', scoreThreshold: 55, decisionsPerDay: 8, maxPositions: 2, cooldownMs: 15 * 60_000 },
};
export const AUTOPILOT_DEFAULT_PATTERN: AutopilotPattern = 'optimal';
/** Top Up Mira Autopilot (perintah pengguna 2 Jan 2027): paket
 *  keputusan Astra dibayar QRIS GoPay existing (Indonesia) atau USDT BEP20/TRC20 harga USD dikunci pengguna 2 Jan 2027 ($5/$9/$15). Kuota top-up
 *  TERPISAH, tidak kedaluwarsa akhir bulan, dipakai sesudah kuota
 *  termasuk (Pro 120/bulan / trial 30) habis. */
export const AUTOPILOT_TOPUP_PACKAGES = [
  { decisions: 30, priceIdr: 79_000, priceUsd: 5 },
  { decisions: 60, priceIdr: 149_000, priceUsd: 9 },
  { decisions: 120, priceIdr: 249_000, priceUsd: 15 },
] as const;
export const AUTOPILOT_TOPUP_DECISIONS = 60;
export const AUTOPILOT_TOPUP_PRICE_IDR = 149_000;
export function autopilotTopupPackage(decisions: unknown) {
  return AUTOPILOT_TOPUP_PACKAGES.find((p) => p.decisions === Number(decisions)) || null;
}
export interface AutopilotTopupHistoryEntry {
  invoiceId: string; decisions: number; amountIdr: number; paidAtMs: number;
  /** Top up via USDT: nominal USD dasar (amountIdr 0). */
  amountUsd?: number;
  paymentMethod?: 'QRIS' | 'USDT_BEP20' | 'USDT_TRC20' | 'ADMIN_MANUAL';
}
export function sanitizeAutopilotTopups(raw: unknown): AutopilotTopupHistoryEntry[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter((e) => e && typeof e === 'object').map((e) => {
    const r = e as Partial<AutopilotTopupHistoryEntry>;
    return {
      invoiceId: String(r.invoiceId || ''),
      decisions: Math.max(0, Math.floor(Number(r.decisions) || 0)),
      amountIdr: Math.max(0, Math.floor(Number(r.amountIdr) || 0)),
      ...(Number(r.amountUsd) > 0 ? { amountUsd: Number(r.amountUsd) } : {}),
      ...(r.paymentMethod ? { paymentMethod: r.paymentMethod } : {}),
      paidAtMs: Number(r.paidAtMs) || 0,
    };
  }).filter((e) => e.invoiceId && e.decisions > 0).slice(-50);
}
/** EA GRID existing yang boleh dipilih Mira bila centang GRID nyala. */
export const AUTOPILOT_GRID_STRATEGY_ID = 'GRID_MICRO';
export const AUTOPILOT_MIN_ACTIVATION_SCORE = 50;
export const AUTOPILOT_MAX_ACTIVATION_SCORE = 90;
/** Masa berlaku hasil auto scan: scan berikutnya saat ini habis. */
export const AUTOPILOT_SCAN_VALIDITY_MS = 60 * 60_000;
/** Scheduler server memeriksa auto scan jatuh tempo tiap interval ini. */
export const AUTOPILOT_SCHEDULER_INTERVAL_MS = 5 * 60_000;
/** Scan gagal (candle broker belum tersedia) dicoba lagi sesudah ini. */
export const AUTOPILOT_SCAN_RETRY_MS = 15 * 60_000;
/** Trigger scan harga/jam titipan Astra (usulan pengguna 2 Jan 2027):
 *  server memantau quote broker tiap menit tanpa memanggil Astra;
 *  harga menyentuh level asli / jam tiba = auto scan langsung. */
export const AUTOPILOT_TRIGGER_CHECK_MS = 60_000;
export const AUTOPILOT_TRIGGER_MAX_VALID_MS = 24 * 3_600_000;
export const AUTOPILOT_TRIGGER_MIN_DISTANCE_PCT = 0.15;
export const AUTOPILOT_TRIGGER_LEVEL_TOLERANCE_PCT = 0.1;
export const AUTOPILOT_TRIGGER_MAX_WAITING = 6;
// Koreksi pengguna 2 Jan 2027 21.28 WIB: crypto Exness hanya BTC/ETH,
// SOL/XRP/LTC/BNB/DOGE dinonaktifkan broker (DISABLED_CRYPTO_SYMBOLS).
export const AUTOPILOT_SYMBOLS = [
  'BTCUSD', 'ETHUSD',
  'XAUUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD',
] as const;
export type AutopilotSymbol = (typeof AUTOPILOT_SYMBOLS)[number];
/** Pair lama radar Tahap 4 (migrasi radar nyala -> Otomatis centang ini). */
export const AUTOPILOT_LEGACY_RADAR_SYMBOLS: AutopilotSymbol[] = [
  'XAUUSD', 'BTCUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD',
];
/** Crypto jalan 24/7: jam preset tidak menahan, EA range sesi ditahan. */
export const AUTOPILOT_CRYPTO_SYMBOLS: AutopilotSymbol[] = ['BTCUSD', 'ETHUSD'];
/** Pair baru: aktivasi EA wajib cek spesifikasi simbol akun broker dulu. */
export const AUTOPILOT_SPEC_REQUIRED_SYMBOLS: AutopilotSymbol[] = ['ETHUSD'];
/** Pair "cek spek": hanya boleh dicentang bila spek terbaca + risiko
 *  lot minimum masuk batas rugi harian preset. */
export const AUTOPILOT_SPEC_CHECK_SYMBOLS: AutopilotSymbol[] = [];
export type AutopilotPairMode = 'manual' | 'auto';

export function isAutopilotCryptoSymbol(raw: unknown): boolean {
  return AUTOPILOT_CRYPTO_SYMBOLS.includes(
    String(raw || '').toUpperCase() as AutopilotSymbol
  );
}

/**
 * Simbol broker -> pair autopilot (label pengguna tetap BTCUSD dst),
 * null bila bukan. Semua crypto memakai simbol USDT broker
 * (keputusan pengguna 2 Jan 2027, termasuk BTCUSDT), jadi posisi/
 * deals BTCUSDTm, ETHUSDTm, dst wajib terpetakan ke BTCUSD/ETHUSD;
 * varian USD lama (BTCUSDm) tetap dikenali untuk posisi lama.
 */
/** Pair crypto nonaktif tidak dimigrasi ke pair lain: normalize
 *  mengembalikan null sehingga centang lama dibuang dari preset. */
export function migrateLegacyAutopilotSymbol(raw: unknown): unknown {
  return raw;
}

export function normalizeAutopilotSymbol(raw: unknown): AutopilotSymbol | null {
  let clean = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '');
  clean = clean.replace(/(M|C|Z)$/, '');
  if (clean.endsWith('USDT')) clean = `${clean.slice(0, -4)}USD`;
  if ((AUTOPILOT_SYMBOLS as readonly string[]).includes(clean)) return clean as AutopilotSymbol;
  return null;
}

/** True bila nama broker varian USDT (BTCUSDTm/BTCUSDT). */
export function isUsdtBrokerSymbolName(raw: unknown): boolean {
  const clean = String(raw || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(M|C|Z)$/, '');
  return clean.endsWith('USDT');
}
export type AutopilotMode = 'copilot' | 'demo' | 'real';
export type AutopilotAction = 'activate' | 'deactivate' | 'hold' | 'delete_pending';
export type AutopilotSource = 'astra' | 'astra_shared' | 'engine';
export type AutopilotTrigger =
  | 'manual' | 'session' | 'regime' | 'approve' | 'kill_switch' | 'settings'
  | 'auto_scan' | 'ea_removed' | 'price_trigger' | 'time_trigger';

/** Level asli hasil analisis mini/scan (S/R, Fibonacci, trendline,
 *  swing) — satu-satunya sumber level trigger harga yang sah. */
export interface AutopilotScanLevel {
  price: number;
  kind: 'support' | 'resistance' | 'fibonacci' | 'trendline' | 'swing';
  label: string;
  timeframe: string;
}

/** Perintah scan berikutnya titipan Astra dalam keputusannya. */
export interface AutopilotNextScanTriggerInput {
  kind: 'price' | 'time';
  symbol: string;
  /** Trigger harga: level yang harus disentuh harga broker. */
  level?: number;
  /** from_above = harga turun menyentuh level di bawahnya (mis.
   *  support); from_below = harga naik menyentuh level di atasnya. */
  direction?: 'from_above' | 'from_below';
  /** Trigger jam: epoch ms scan berikutnya (WIB ditampilkan UI). */
  atMs?: number;
  /** Masa berlaku trigger harga, jam (maks 24). */
  validHours?: number;
  reason: string;
  /** Label level asli yang cocok (diisi server sesudah validasi). */
  levelLabel?: string;
}

export interface AutopilotScanTrigger extends AutopilotNextScanTriggerInput {
  id: string;
  mode: AutopilotMode;
  status: 'waiting' | 'triggered' | 'expired' | 'cancelled';
  createdAtMs: number;
  expiresAtMs: number;
  decisionId?: string;
  lastPrice?: number;
  triggeredAtMs?: number;
  outcomeNote?: string;
  /** Pemeriksaan trigger terakhir (quote/candle broker). */
  lastCheckedAtMs?: number;
  /** Kegagalan baca quote/candle terakhir, diaudit tidak diam. */
  lastCheckError?: string;
  lastCheckErrorAtMs?: number;
  /** Ekstrem candle broker yang menyentuh level (catch-up). */
  touchedPrice?: number;
  touchedAtMs?: number;
}

export interface AutopilotPreset {
  symbol: AutopilotSymbol;
  /** Lot maksimal per bot autopilot; AI tidak bisa menaikkan. */
  maxLot: number;
  /** Posisi demo terbuka maksimal dari bot autopilot + bot demo lain. */
  maxPositions: number;
  /** Jam aktif WIB (0-23), endHour eksklusif; boleh melewati tengah malam. */
  startHourWib: number;
  endHourWib: number;
  categories: EaCategoryId[];
  /** Deadline bot autopilot maksimal sekian jam dari aktivasi. */
  deadlineHours: number;
  /** Pilihan pair pengguna (mockup 1 Jan 2027 22.59 WIB): Manual =
   *  satu pair `symbol`; Otomatis = Mira memilih dari `symbols`
   *  (centang pengguna saja, tidak boleh keluar daftar). */
  pairMode: AutopilotPairMode;
  /** Daftar centang mode Otomatis, minimal 1, divalidasi server. */
  symbols: AutopilotSymbol[];
  /** Turunan pairMode==='auto', dipertahankan untuk catatan lama/UI lama. */
  radarMode: boolean;
  /** Ambang skor aktivasi 0-100 pilihan pengguna (50-90, default 70). */
  activationScoreThreshold: number;
  /** Pola Konservatif/Optimal/Agresif pilihan pengguna. Migrasi
   *  preset lama = Optimal persis perilaku sebelumnya. */
  pattern: AutopilotPattern;
  /** True hanya bila pengguna sendiri memilih pola lewat formulir;
   *  preset migrasi belum memilih, jadi ambang/maks posisi lamanya
   *  tidak berubah diam-diam. */
  patternChosen: boolean;
  /** Centang "Izinkan Mira memilih GRID" (default mati). */
  allowGrid: boolean;
  /** Target profit per open posisi, nominal mata uang akun.
   *  0 = mati (migrasi). Server menutup posisi bot autopilot saat
   *  floating mencapai target; GRID dihitung satu keranjang. */
  profitTargetPerPosition: number;
  /** Konfirmasi peringatan risiko lot>0,01 / posisi>2 tercatat. */
  riskWarningConfirmedAtMs?: number;
}

export const DEFAULT_AUTOPILOT_PRESET: AutopilotPreset = {
  symbol: 'XAUUSD',
  maxLot: 0.01,
  maxPositions: 3,
  startHourWib: 14,
  endHourWib: 22,
  categories: ['BREAKOUT', 'SIDEWAYS', 'REVERSAL', 'PENERUSAN'],
  deadlineHours: 8,
  pairMode: 'manual',
  symbols: ['XAUUSD'],
  radarMode: false,
  activationScoreThreshold: AUTOPILOT_DEFAULT_ACTIVATION_SCORE,
  pattern: AUTOPILOT_DEFAULT_PATTERN,
  patternChosen: false,
  allowGrid: false,
  profitTargetPerPosition: 0,
};

const CATEGORY_IDS: EaCategoryId[] = ['BREAKOUT', 'SIDEWAYS', 'REVERSAL', 'PENERUSAN'];

function clamp(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function sanitizeAutopilotPreset(raw: unknown): AutopilotPreset {
  const p = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  // Migrasi 2 Jan 2027 21.28 WIB: crypto hanya BTC/ETH, pair nonaktif
  // (SOL/XRP/LTC/BNB/DOGE) dibuang dari centang; Manual nonaktif jatuh
  // ke BTCUSD. Lot/batas/target/GRID/pola/jam/deadline tidak berubah.
  // Jurnal lama tetap menampilkan pair lama apa adanya (historis).
  const symbol = normalizeAutopilotSymbol(migrateLegacyAutopilotSymbol(p.symbol))
    || (isDisabledCryptoSymbol(p.symbol) ? 'BTCUSD' : DEFAULT_AUTOPILOT_PRESET.symbol);
  const catsRaw = Array.isArray(p.categories) ? p.categories : DEFAULT_AUTOPILOT_PRESET.categories;
  const categories = CATEGORY_IDS.filter((c) => catsRaw.includes(c));
  // Migrasi aman model lama radarMode: radar mati -> Manual pair preset
  // persis (pengguna Real BTCUSD yang sedang jalan tidak berubah);
  // radar nyala -> Otomatis dengan centang 6 pair lama.
  let pairMode: AutopilotPairMode;
  let symbols: AutopilotSymbol[];
  if (p.pairMode === 'manual' || p.pairMode === 'auto') {
    pairMode = p.pairMode;
    const rawList = Array.isArray(p.symbols) ? p.symbols : [];
    symbols = [...new Set(
      rawList.map((x) => normalizeAutopilotSymbol(migrateLegacyAutopilotSymbol(x))).filter((x): x is AutopilotSymbol => Boolean(x))
    )];
    if (!symbols.length) symbols = [symbol];
  } else if (p.radarMode === true) {
    pairMode = 'auto';
    symbols = [...AUTOPILOT_LEGACY_RADAR_SYMBOLS];
  } else {
    pairMode = 'manual';
    symbols = [symbol];
  }
  return {
    // Manual: symbol adalah pair pilihan; Otomatis: symbol = centang
    // pertama (acuan tampilan), daftar lengkapnya di symbols.
    symbol: pairMode === 'auto' ? symbols[0] : symbol,
    // Lot preset dibatasi keras 0,01-0,10 untuk tahap demo ini.
    maxLot: Math.round(clamp(p.maxLot, 0.01, 0.1, DEFAULT_AUTOPILOT_PRESET.maxLot) * 100) / 100,
    maxPositions: Math.round(clamp(p.maxPositions, 1, 10, DEFAULT_AUTOPILOT_PRESET.maxPositions)),
    startHourWib: Math.round(clamp(p.startHourWib, 0, 23, DEFAULT_AUTOPILOT_PRESET.startHourWib)),
    endHourWib: Math.round(clamp(p.endHourWib, 0, 23, DEFAULT_AUTOPILOT_PRESET.endHourWib)),
    categories: categories.length ? categories : [...DEFAULT_AUTOPILOT_PRESET.categories],
    deadlineHours: Math.round(clamp(p.deadlineHours, 1, 24, DEFAULT_AUTOPILOT_PRESET.deadlineHours)),
    pairMode,
    symbols,
    radarMode: pairMode === 'auto',
    activationScoreThreshold: Math.round(clamp(
      p.activationScoreThreshold,
      AUTOPILOT_MIN_ACTIVATION_SCORE,
      AUTOPILOT_MAX_ACTIVATION_SCORE,
      AUTOPILOT_DEFAULT_ACTIVATION_SCORE
    )),
    pattern: (['konservatif', 'optimal', 'agresif'] as const).includes(p.pattern as AutopilotPattern)
      ? (p.pattern as AutopilotPattern)
      : AUTOPILOT_DEFAULT_PATTERN,
    patternChosen: p.patternChosen === true,
    allowGrid: p.allowGrid === true,
    profitTargetPerPosition: (() => {
      const v = Number(p.profitTargetPerPosition);
      return Number.isFinite(v) && v > 0 ? Math.min(1_000_000_000, Math.round(v * 100) / 100) : 0;
    })(),
    riskWarningConfirmedAtMs: Number(p.riskWarningConfirmedAtMs) > 0 ? Number(p.riskWarningConfirmedAtMs) : undefined,
  };
}

/** Definisi pola preset (migrasi tanpa pola = Optimal). */
export function autopilotPatternDef(preset: AutopilotPreset): AutopilotPatternDef {
  return AUTOPILOT_PATTERNS[preset.pattern] || AUTOPILOT_PATTERNS.optimal;
}
/** Ambang skor efektif: pola pilihan pengguna menang; preset migrasi
 *  memakai ambang lamanya persis. */
export function autopilotEffectiveScoreThreshold(preset: AutopilotPreset): number {
  return preset.patternChosen
    ? autopilotPatternDef(preset).scoreThreshold
    : preset.activationScoreThreshold ?? AUTOPILOT_DEFAULT_ACTIVATION_SCORE;
}
/** Maks posisi efektif: pola pilihan pengguna membatasi preset;
 *  preset migrasi memakai maks posisi lamanya persis. */
export function autopilotEffectiveMaxPositions(preset: AutopilotPreset): number {
  // Pola hanya rekomendasi default (pengguna 2 Jan 2027): angka preset
  // pengguna menang, tidak dikunci pola. Posisi = terbuka BERSAMAAN,
  // bukan per hari; gabungan manual+bot tetap dihitung risk gate.
  return Math.max(1, Math.min(10, Math.round(preset.maxPositions) || 1));
}
/** Lapisan GRID maks = maks posisi efektif pola/preset. */
export function autopilotGridMaxLayers(preset: AutopilotPreset): number {
  return Math.max(1, autopilotEffectiveMaxPositions(preset));
}

/** Pair yang boleh di-scan/dipilih Mira menurut preset pengguna. */
export function autopilotPresetSymbols(preset: AutopilotPreset): AutopilotSymbol[] {
  return preset.pairMode === 'auto' && preset.symbols.length
    ? preset.symbols
    : [preset.symbol];
}

/** Pagar keras Autopilot Real preset kecil (persetujuan pengguna
 *  1 Jan 2027): lot tidak pernah di atas 0,01 dan posisi terbuka
 *  tidak pernah di atas 2, apa pun isi formulir/AI. */
export const AUTOPILOT_REAL_MIN_LOT = 0.01;
export const AUTOPILOT_REAL_MAX_LOT = 0.1;
export const AUTOPILOT_REAL_DEFAULT_LOT = 0.01;
export const AUTOPILOT_REAL_MIN_POSITIONS = 1;
export const AUTOPILOT_REAL_MAX_POSITIONS = 10;
export const AUTOPILOT_REAL_DEFAULT_POSITIONS = 2;
/** Di atas ambang ini peringatan + konfirmasi eksplisit wajib. */
export const AUTOPILOT_RISK_WARNING_LOT = 0.01;
export const AUTOPILOT_RISK_WARNING_POSITIONS = 2;
export function autopilotNeedsRiskWarning(maxLot: number, maxPositions: number): boolean {
  return maxLot > AUTOPILOT_RISK_WARNING_LOT || maxPositions > AUTOPILOT_RISK_WARNING_POSITIONS;
}
export const DEFAULT_AUTOPILOT_REAL_PRESET: AutopilotPreset = {
  symbol: 'BTCUSD',
  maxLot: AUTOPILOT_REAL_DEFAULT_LOT,
  maxPositions: AUTOPILOT_REAL_DEFAULT_POSITIONS,
  startHourWib: 0,
  endHourWib: 23,
  categories: ['BREAKOUT', 'SIDEWAYS', 'REVERSAL', 'PENERUSAN'],
  deadlineHours: 24,
  pairMode: 'manual',
  symbols: ['BTCUSD'],
  radarMode: false,
  activationScoreThreshold: AUTOPILOT_DEFAULT_ACTIVATION_SCORE,
  pattern: AUTOPILOT_DEFAULT_PATTERN,
  patternChosen: false,
  allowGrid: false,
  profitTargetPerPosition: 0,
};

/** Validasi preset Real: melanggar pagar keras = DITOLAK (bukan
 *  diam-diam dipotong), supaya pengguna tahu persis yang tersimpan. */
export function validateAutopilotRealPreset(
  raw: unknown
): { ok: true; preset: AutopilotPreset } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const maxLot = Number(r.maxLot);
  if (!Number.isFinite(maxLot) || maxLot < AUTOPILOT_REAL_MIN_LOT || maxLot > AUTOPILOT_REAL_MAX_LOT) {
    return { ok: false, error: 'Lot Autopilot Real pilihan pengguna 0,01-0,10.' };
  }
  const maxPositions = Number(r.maxPositions);
  if (!Number.isFinite(maxPositions) || maxPositions < AUTOPILOT_REAL_MIN_POSITIONS || maxPositions > AUTOPILOT_REAL_MAX_POSITIONS) {
    return { ok: false, error: 'Maksimal posisi terbuka bersamaan Autopilot Real pilihan pengguna 1-10 (bukan per hari).' };
  }
  if (autopilotNeedsRiskWarning(maxLot, Math.round(maxPositions)) &&
      r.riskWarningConfirmed !== true && !(Number(r.riskWarningConfirmedAtMs) > 0)) {
    return { ok: false, error: 'Lot di atas 0,01 atau posisi bersamaan di atas 2 butuh konfirmasi peringatan risiko: centang "Saya paham risikonya" dulu sebelum Simpan.' };
  }
  if (r.activationScoreThreshold !== undefined) {
    const th = Number(r.activationScoreThreshold);
    if (!Number.isFinite(th) || th < AUTOPILOT_MIN_ACTIVATION_SCORE || th > AUTOPILOT_MAX_ACTIVATION_SCORE) {
      return { ok: false, error: `Ambang skor aktivasi harus ${AUTOPILOT_MIN_ACTIVATION_SCORE}-${AUTOPILOT_MAX_ACTIVATION_SCORE} (default ${AUTOPILOT_DEFAULT_ACTIVATION_SCORE}).` };
    }
  }
  if (r.pattern !== undefined && !['konservatif', 'optimal', 'agresif'].includes(String(r.pattern))) {
    return { ok: false, error: 'Pola Autopilot hanya Konservatif, Optimal, atau Agresif.' };
  }
  if (r.profitTargetPerPosition !== undefined) {
    const t = Number(r.profitTargetPerPosition);
    if (!Number.isFinite(t) || t < 0) {
      return { ok: false, error: 'Target profit per open posisi harus 0 (mati) atau nominal positif mata uang akun.' };
    }
  }
  const deadlineHours = Number(r.deadlineHours);
  if (!Number.isFinite(deadlineHours) || deadlineHours < 1 || deadlineHours > 24) {
    return { ok: false, error: 'Deadline EA Autopilot Real maksimal 24 jam.' };
  }
  const preset = sanitizeAutopilotPreset({
    ...r,
    maxLot: Math.round(maxLot * 100) / 100,
    maxPositions: Math.round(maxPositions),
  });
  preset.maxLot = Math.round(maxLot * 100) / 100;
  preset.maxPositions = Math.round(maxPositions);
  if (autopilotNeedsRiskWarning(preset.maxLot, preset.maxPositions)) {
    preset.riskWarningConfirmedAtMs = Number(r.riskWarningConfirmedAtMs) > 0
      ? Number(r.riskWarningConfirmedAtMs) : Date.now();
  }
  preset.deadlineHours = Math.min(24, preset.deadlineHours);
  return { ok: true, preset };
}

export function sanitizeAutopilotRealPreset(raw: unknown): AutopilotPreset {
  const checked = validateAutopilotRealPreset(raw);
  if (checked.ok) return checked.preset;
  const p = sanitizeAutopilotPreset(raw);
  // Migrasi: preset tersimpan apa adanya dalam rentang wajar, tidak diubah.
  return {
    ...p,
    maxLot: Math.min(AUTOPILOT_REAL_MAX_LOT, Math.max(AUTOPILOT_REAL_MIN_LOT, p.maxLot)),
    maxPositions: Math.min(AUTOPILOT_REAL_MAX_POSITIONS, Math.max(AUTOPILOT_REAL_MIN_POSITIONS, p.maxPositions)),
    deadlineHours: Math.min(24, p.deadlineHours),
  };
}

export interface AutopilotRealSessionLike {
  uid?: string;
  accountLogin: string;
  accountType: string;
  serverName?: string;
  currency?: string;
}

export type AutopilotRealSessionDiagnosisCode =
  | 'ok'
  | 'no_session'
  | 'login_mismatch'
  | 'trial'
  | 'cent';

export interface AutopilotRealSessionDiagnosis<T extends AutopilotRealSessionLike> {
  ok: boolean;
  code: AutopilotRealSessionDiagnosisCode;
  /** Pesan spesifik untuk pengguna, bukan generik "belum terhubung". */
  message: string;
  session?: T;
  /** Sesi lama belum ber-uid: caller terverifikasi + login cocok boleh mengklaimnya (pola restore/snapshot existing). */
  claimUid?: boolean;
}

function isCentCurrencyLike(currency: unknown): boolean {
  const c = String(currency || '').trim().toUpperCase();
  return c === 'USC' || c === 'USCENT' || c === 'CENT' || c.endsWith('CENT');
}

function realSessionRejection(s: AutopilotRealSessionLike): 'trial' | 'cent' | null {
  if (s.accountType !== 'REAL' || /trial/i.test(s.serverName || '')) return 'trial';
  if (isCentCurrencyLike(s.currency)) return 'cent';
  return null;
}

/**
 * Diagnosis sesi akun real untuk Autopilot Real (bug 1 Jan 2027 21.42:
 * header aplikasi REAL saldo IDR terhubung, tetapi server menolak
 * generik "akun real Standard belum terhubung"). Sesi broker hidup di
 * memori server: restart/deploy menghapusnya sementara UI masih
 * menampilkan profil terhubung dari cache, dan restore hanya jalan
 * saat aplikasi dimuat. Diagnosis ini membedakan sebab persisnya
 * supaya pesan jujur dan jalur reattach tahu harus berbuat apa.
 * Pagar tidak dilonggarkan: Trial/Cent tetap ditolak.
 */
export function diagnoseAutopilotRealSession<T extends AutopilotRealSessionLike>(
  sessions: T[],
  uid: string,
  wantedLogin?: string
): AutopilotRealSessionDiagnosis<T> {
  const wanted = String(wantedLogin || '').replace(/[^0-9]/g, '');
  const mine = sessions.filter((s) => s.uid === uid);
  const unclaimed = sessions.filter((s) => !s.uid);
  const pick = (pool: T[]): T | undefined =>
    wanted ? pool.find((s) => s.accountLogin === wanted) : pool[0];

  const exact = pick(mine);
  if (exact) {
    const rej = realSessionRejection(exact);
    if (!rej) return { ok: true, code: 'ok', message: 'Akun real Standard terhubung.', session: exact };
    return {
      ok: false,
      code: rej,
      message: rej === 'trial'
        ? 'Akun yang terhubung masih Trial/demo. Autopilot Real hanya untuk akun real Standard Exness; hubungkan akun real dulu.'
        : 'Akun yang terhubung terdeteksi Cent. Autopilot Real hanya untuk akun Standard biasa (bukan Cent).',
    };
  }

  // Sesi lama tanpa uid dengan login persis yang dikirim aplikasi
  // pengguna terverifikasi: boleh diklaim, sama seperti restore.
  if (wanted) {
    const legacy = unclaimed.find((s) => s.accountLogin === wanted);
    if (legacy && !realSessionRejection(legacy)) {
      return { ok: true, code: 'ok', message: 'Akun real Standard terhubung.', session: legacy, claimUid: true };
    }
  }

  const eligibleMine = mine.filter((s) => !realSessionRejection(s));
  if (wanted && eligibleMine.length > 0) {
    return {
      ok: false,
      code: 'login_mismatch',
      message: `Akun real yang terhubung di server berbeda dari akun aktif di aplikasi (#${wanted.slice(-4)}). Pindah ke akun real itu di aplikasi, atau Reconnect Broker akun aktifnya, lalu nyalakan lagi.`,
    };
  }
  if (mine.length > 0 && mine.every((s) => realSessionRejection(s) === 'trial')) {
    return {
      ok: false,
      code: 'trial',
      message: 'Akun yang terhubung masih Trial/demo. Autopilot Real hanya untuk akun real Standard Exness; hubungkan akun real dulu.',
    };
  }
  if (mine.length > 0 && mine.every((s) => realSessionRejection(s) === 'cent')) {
    return {
      ok: false,
      code: 'cent',
      message: 'Akun yang terhubung terdeteksi Cent. Autopilot Real hanya untuk akun Standard biasa (bukan Cent).',
    };
  }
  return {
    ok: false,
    code: 'no_session',
    message: 'Sesi broker akun real di server sedang putus (misalnya sesudah server restart/deploy), walau aplikasi masih menampilkan akun terhubung. Refresh aplikasi atau tap Reconnect Broker, lalu nyalakan Autopilot Real lagi.',
  };
}

/** Preset dianggap sudah diatur pengguna bila pernah disimpan lewat
 *  formulir, atau catatan lama sudah pernah aktif/berkeputusan
 *  (pengguna existing tidak dipaksa mengisi ulang). */
export function autopilotPresetConfigured(
  record: Pick<AutopilotUserRecord, 'presetConfiguredAtMs' | 'enabled' | 'decisions'>
): boolean {
  return Boolean(record.presetConfiguredAtMs) || record.enabled || record.decisions.length > 0;
}

export interface AutopilotDailyGuardInput {
  /** Batas rugi harian, nominal mata uang akun aktif, harus > 0. */
  lossLimit: number;
  /** Batas keuntungan harian, nominal mata uang akun aktif, harus > 0. */
  profitLimit: number;
  currency: string;
}

/** Validasi batas rugi/keuntungan preset. Angka ini BUKAN salinan
 *  autopilot: server menuliskannya ke penjaga Maksimal Loss/Profit
 *  yang sudah ada (target harian demoEngine + daily-guard akun
 *  real), satu sumber yang sama dengan panel Target Harian. */
export function validateAutopilotDailyGuard(
  raw: unknown
): { ok: true; guard: AutopilotDailyGuardInput } | { ok: false; error: string } {
  const r = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const lossLimit = Number(r.lossLimit);
  const profitLimit = Number(r.profitLimit);
  if (!Number.isFinite(lossLimit) || lossLimit <= 0) {
    return { ok: false, error: 'Batas rugi harian harus lebih dari 0.' };
  }
  if (!Number.isFinite(profitLimit) || profitLimit <= 0) {
    return { ok: false, error: 'Batas keuntungan harian harus lebih dari 0.' };
  }
  const cap = 1_000_000_000;
  return {
    ok: true,
    guard: {
      lossLimit: Number(Math.min(lossLimit, cap).toFixed(2)),
      profitLimit: Number(Math.min(profitLimit, cap).toFixed(2)),
      currency: String(r.currency || 'USD').toUpperCase().slice(0, 8),
    },
  };
}

export function autopilotMonthKey(nowMs = Date.now()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit',
  }).formatToParts(new Date(nowMs));
  const y = parts.find((p) => p.type === 'year')?.value || '1970';
  const m = parts.find((p) => p.type === 'month')?.value || '01';
  return `${y}-${m}`;
}

export function wibHour(nowMs = Date.now()): number {
  const h = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta', hour: '2-digit', hourCycle: 'h23',
  }).format(new Date(nowMs));
  return Number(h) % 24;
}

export function isAutopilotSymbol(raw: unknown): raw is AutopilotSymbol {
  return normalizeAutopilotSymbol(raw) !== null;
}

/**
 * EA range sesi (London/NY opening range) dibangun untuk pair sesi
 * forex/emas; crypto jalan 24/7 tanpa pembukaan sesi, jadi EA itu
 * ditahan risk gate untuk crypto, bukan dipaksa. EA indikator lain
 * generik untuk semua pair preset.
 */
export function autopilotEaSupportsSymbol(strategyId: string, symbol: string): boolean {
  if (isAutopilotCryptoSymbol(symbol)) {
    return strategyId !== 'LONDON_BREAKOUT' && strategyId !== 'NY_OPENING_RANGE';
  }
  return true;
}

export function withinPresetHours(
  preset: AutopilotPreset,
  nowMs = Date.now(),
  symbolOverride?: string
): boolean {
  // Crypto buka 24 jam: jam preset tidak menahan pair ini.
  if (isAutopilotCryptoSymbol(symbolOverride || preset.symbol)) return true;
  const h = wibHour(nowMs);
  const { startHourWib: s, endHourWib: e } = preset;
  if (s === e) return true; // 24 jam
  return s < e ? h >= s && h < e : h >= s || h < e;
}

/** Kunci jendela sesi untuk pemicu awal sesi + cache pandangan bersama. */
export function autopilotSessionKey(nowMs = Date.now()): string {
  const h = wibHour(nowMs);
  const day = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(nowMs));
  // Jendela 4 jam WIB: Asia pagi, pra-London, London, pra-NY, NY, malam.
  return `${day}-${Math.floor(h / 4)}`;
}

export interface AutopilotDecisionInput {
  action: AutopilotAction;
  strategyId?: ScalpingStrategyId;
  symbol: string;
  deadlineMs?: number;
  reason: string;
  /** Opsional: titipan scan berikutnya saat harga menyentuh level
   *  asli / jam tertentu. Divalidasi server terhadap level scan. */
  nextScanTrigger?: AutopilotNextScanTriggerInput;
}

/**
 * Validasi schema output Astra. Output tidak valid = null (pemanggil
 * mengubahnya jadi tahan + audit log), tidak pernah ditebak.
 */
export function validateAutopilotDecision(raw: unknown, nowMs = Date.now()): AutopilotDecisionInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const d = raw as Record<string, unknown>;
  const action = d.action;
  if (action !== 'activate' && action !== 'deactivate' && action !== 'hold' && action !== 'delete_pending') {
    return null;
  }
  const symbol = normalizeAutopilotSymbol(d.symbol);
  if (!symbol) return null;
  const reason = String(d.reason || '').trim().slice(0, 900);
  if (!reason) return null;
  let strategyId: ScalpingStrategyId | undefined;
  if (action === 'activate' || action === 'deactivate') {
    if (!isScalpingStrategyId(d.strategyId)) return null;
    strategyId = d.strategyId;
  } else if (d.strategyId !== undefined && d.strategyId !== null && d.strategyId !== '') {
    if (!isScalpingStrategyId(d.strategyId)) return null;
    strategyId = d.strategyId;
  }
  let deadlineMs: number | undefined;
  if (d.deadlineMs !== undefined && d.deadlineMs !== null) {
    const n = Number(d.deadlineMs);
    if (!Number.isFinite(n) || n <= nowMs || n > nowMs + 48 * 3_600_000) return null;
    deadlineMs = Math.round(n);
  }
  let nextScanTrigger: AutopilotNextScanTriggerInput | undefined;
  if (d.nextScanTrigger !== undefined && d.nextScanTrigger !== null) {
    const t = d.nextScanTrigger as Record<string, unknown>;
    const tSymbol = normalizeAutopilotSymbol(t.symbol);
    const tReason = String(t.reason || '').trim().slice(0, 240);
    if (!tSymbol || !tReason || (t.kind !== 'price' && t.kind !== 'time')) return null;
    if (t.kind === 'price') {
      const level = Number(t.level);
      if (!Number.isFinite(level) || level <= 0) return null;
      if (t.direction !== 'from_above' && t.direction !== 'from_below') return null;
      const validHours = t.validHours === undefined ? 24 : Number(t.validHours);
      if (!Number.isFinite(validHours) || validHours < 1 || validHours > 24) return null;
      nextScanTrigger = { kind: 'price', symbol: tSymbol, level, direction: t.direction, validHours, reason: tReason };
    } else {
      const atMs = Number(t.atMs);
      if (!Number.isFinite(atMs) || atMs <= nowMs || atMs > nowMs + AUTOPILOT_TRIGGER_MAX_VALID_MS) return null;
      nextScanTrigger = { kind: 'time', symbol: tSymbol, atMs: Math.round(atMs), reason: tReason };
    }
  }
  return {
    action,
    ...(strategyId ? { strategyId } : {}),
    symbol,
    ...(deadlineMs ? { deadlineMs } : {}),
    reason,
    ...(nextScanTrigger ? { nextScanTrigger } : {}),
  };
}

/**
 * Validasi trigger titipan Astra terhadap keadaan asli: pair harus
 * di dalam preset pengguna, level harga wajib dekat level asli hasil
 * analisis (S/R/Fibonacci/trendline/swing) dalam toleransi dan
 * di-snap ke level asli itu (angka karangan ditolak), jarak minimum
 * dari harga sekarang supaya tidak memicu beruntun, arah sentuh
 * konsisten, masa berlaku maks 24 jam.
 */
export function validateNextScanTrigger(
  trigger: AutopilotNextScanTriggerInput,
  input: {
    presetSymbols: string[];
    summaries: Array<{ symbol: string; price?: number; levels?: AutopilotScanLevel[] }>;
    nowMs?: number;
  }
): { ok: true; trigger: AutopilotNextScanTriggerInput } | { ok: false; error: string } {
  const nowMs = input.nowMs ?? Date.now();
  const symbol = normalizeAutopilotSymbol(trigger.symbol);
  if (!symbol || !input.presetSymbols.includes(symbol)) {
    return { ok: false, error: `Trigger scan ditolak: pair ${trigger.symbol} di luar preset pengguna.` };
  }
  if (trigger.kind === 'time') {
    const atMs = Number(trigger.atMs);
    if (!Number.isFinite(atMs) || atMs <= nowMs + 5 * 60_000 || atMs > nowMs + AUTOPILOT_TRIGGER_MAX_VALID_MS) {
      return { ok: false, error: 'Trigger jam ditolak: jam scan harus 5 menit sampai 24 jam dari sekarang.' };
    }
    return { ok: true, trigger: { ...trigger, symbol, atMs: Math.round(atMs) } };
  }
  const summary = input.summaries.find((x) => x.symbol.toUpperCase() === symbol);
  const price = Number(summary?.price);
  const level = Number(trigger.level);
  if (!summary || !Number.isFinite(price) || price <= 0 || !Number.isFinite(level) || level <= 0) {
    return { ok: false, error: `Trigger harga ${symbol} ditolak: harga/level scan asli belum terbaca.` };
  }
  const levels = (summary.levels || []).filter((l) => Number.isFinite(l.price) && l.price > 0);
  const matched = levels
    .map((l) => ({ l, diffPct: Math.abs(level - l.price) / l.price * 100 }))
    .sort((a, b) => a.diffPct - b.diffPct)[0];
  if (!matched || matched.diffPct > AUTOPILOT_TRIGGER_LEVEL_TOLERANCE_PCT) {
    return {
      ok: false,
      error: `Trigger harga ${symbol} ${level} ditolak: tidak dekat level asli S/R/Fibonacci/trendline hasil analisis (level karangan tidak dipakai).`,
    };
  }
  const snapped = matched.l.price;
  const distancePct = Math.abs(price - snapped) / price * 100;
  if (distancePct < AUTOPILOT_TRIGGER_MIN_DISTANCE_PCT) {
    return {
      ok: false,
      error: `Trigger harga ${symbol} ditolak: level ${snapped} terlalu dekat harga sekarang ${price} (${distancePct.toFixed(3)}% < ${AUTOPILOT_TRIGGER_MIN_DISTANCE_PCT}%), rawan memicu beruntun.`,
    };
  }
  const direction = snapped < price ? 'from_above' : 'from_below';
  if (trigger.direction && trigger.direction !== direction) {
    return {
      ok: false,
      error: `Trigger harga ${symbol} ditolak: arah sentuh tidak konsisten (level ${snapped} ${snapped < price ? 'di bawah' : 'di atas'} harga ${price}).`,
    };
  }
  const validHours = Math.min(24, Math.max(1, Number(trigger.validHours) || 24));
  return {
    ok: true,
    trigger: {
      ...trigger,
      symbol,
      level: snapped,
      direction,
      validHours,
      levelLabel: `${matched.l.label} ${matched.l.timeframe}`,
    },
  };
}

/** Harga broker menyentuh level trigger sesuai arahnya. */
export function isScanTriggerTouched(
  trigger: Pick<AutopilotScanTrigger, 'kind' | 'level' | 'direction' | 'atMs'>,
  price: number | null,
  nowMs = Date.now()
): boolean {
  if (trigger.kind === 'time') return Boolean(trigger.atMs && nowMs >= trigger.atMs);
  if (!price || !Number.isFinite(price) || price <= 0 || !trigger.level) return false;
  return trigger.direction === 'from_below' ? price >= trigger.level : price <= trigger.level;
}

export interface ScanTriggerCandle {
  /** Waktu mulai candle, detik epoch (format candle broker server). */
  time: number;
  high: number;
  low: number;
}

/**
 * Catch-up sentuhan antar sampling (bug 2 Jan 2027 01.25 WIB: trigger
 * BTCUSDT 49074,91 from_below, high M5 49077,41 lalu 49078,44, tetapi
 * pemeriksa quote mid sesaat tiap 60 detik melewatkannya). Candle
 * broker sejak trigger dibuat diperiksa high/low-nya: from_below
 * high >= level, from_above low <= level. Candle yang tumpang tindih
 * jendela trigger [createdAtMs, min(now, expiresAtMs)] ikut dinilai,
 * jadi sentuhan sebelum kedaluwarsa tetap terpicu sesudah deploy/
 * restart. Idempoten: pemanggil hanya menilai status waiting dan
 * mengubahnya sekali menjadi triggered.
 */
export function scanTriggerCandleTouch(
  trigger: Pick<AutopilotScanTrigger, 'kind' | 'level' | 'direction' | 'createdAtMs' | 'expiresAtMs'>,
  candles: ScanTriggerCandle[],
  candleMs: number,
  nowMs = Date.now()
): { touched: boolean; extreme?: number; candleStartMs?: number } {
  if (trigger.kind !== 'price' || !trigger.level || !(candleMs > 0)) return { touched: false };
  const windowEnd = Math.min(nowMs, trigger.expiresAtMs || nowMs);
  const sorted = [...(candles || [])]
    .filter((c) => c && Number.isFinite(c.time) && c.time > 0 &&
      Number.isFinite(c.high) && c.high > 0 && Number.isFinite(c.low) && c.low > 0)
    .sort((a, b) => a.time - b.time);
  for (const c of sorted) {
    const startMs = c.time < 10_000_000_000 ? c.time * 1000 : c.time;
    if (startMs >= windowEnd) continue;
    if (startMs + candleMs <= trigger.createdAtMs) continue;
    if (trigger.direction === 'from_below' && c.high >= trigger.level) {
      return { touched: true, extreme: c.high, candleStartMs: startMs };
    }
    if (trigger.direction !== 'from_below' && c.low <= trigger.level) {
      return { touched: true, extreme: c.low, candleStartMs: startMs };
    }
  }
  return { touched: false };
}

export function sanitizeScanTriggers(raw: unknown): AutopilotScanTrigger[] {
  if (!Array.isArray(raw)) return [];
  const out: AutopilotScanTrigger[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const t = r as Record<string, unknown>;
    const symbol = normalizeAutopilotSymbol(t.symbol);
    if (t.kind !== 'price' && t.kind !== 'time') continue;
    // Trigger menunggu pair crypto nonaktif dibatalkan beralasan broker
    // (2 Jan 2027 21.28 WIB), tidak memicu scan sia-sia; riwayat
    // terpicu/kedaluwarsa lama tetap apa adanya.
    if (!symbol && !isDisabledCryptoSymbol(t.symbol)) continue;
    const disabled = !symbol;
    const symbolName = symbol || String(t.symbol).toUpperCase().replace(/USDTM?$/, 'USD');
    if (typeof t.id !== 'string' || !Number.isFinite(Number(t.createdAtMs))) continue;
    out.push({
      id: t.id,
      kind: t.kind,
      symbol: symbolName,
      level: Number(t.level) > 0 ? Number(t.level) : undefined,
      direction: t.direction === 'from_below' ? 'from_below' : t.direction === 'from_above' ? 'from_above' : undefined,
      atMs: Number(t.atMs) > 0 ? Number(t.atMs) : undefined,
      validHours: Number(t.validHours) > 0 ? Number(t.validHours) : undefined,
      reason: String(t.reason || '').slice(0, 240),
      levelLabel: typeof t.levelLabel === 'string' ? t.levelLabel.slice(0, 80) : undefined,
      mode: (['copilot', 'demo', 'real'].includes(String(t.mode)) ? t.mode : 'demo') as AutopilotMode,
      status: (disabled && (t.status === 'waiting' || !t.status)
        ? 'cancelled'
        : ['waiting', 'triggered', 'expired', 'cancelled'].includes(String(t.status))
          ? t.status
          : 'waiting') as AutopilotScanTrigger['status'],
      createdAtMs: Number(t.createdAtMs),
      expiresAtMs: Number(t.expiresAtMs) || Number(t.createdAtMs) + AUTOPILOT_TRIGGER_MAX_VALID_MS,
      decisionId: typeof t.decisionId === 'string' ? t.decisionId : undefined,
      lastPrice: Number(t.lastPrice) > 0 ? Number(t.lastPrice) : undefined,
      triggeredAtMs: Number(t.triggeredAtMs) > 0 ? Number(t.triggeredAtMs) : undefined,
      outcomeNote: disabled && (t.status === 'waiting' || !t.status)
        ? `Dibatalkan: pair ${DISABLED_CRYPTO_REASON_ID}.`
        : typeof t.outcomeNote === 'string' ? t.outcomeNote.slice(0, 300) : undefined,
      lastCheckedAtMs: Number(t.lastCheckedAtMs) > 0 ? Number(t.lastCheckedAtMs) : undefined,
      lastCheckError: typeof t.lastCheckError === 'string' ? t.lastCheckError.slice(0, 240) : undefined,
      lastCheckErrorAtMs: Number(t.lastCheckErrorAtMs) > 0 ? Number(t.lastCheckErrorAtMs) : undefined,
      touchedPrice: Number(t.touchedPrice) > 0 ? Number(t.touchedPrice) : undefined,
      touchedAtMs: Number(t.touchedAtMs) > 0 ? Number(t.touchedAtMs) : undefined,
    });
  }
  return out.slice(-30);
}

/** Teks trigger untuk panel/WA/LIVE, label pair crypto USDT. */
export function autopilotTriggerText(
  trigger: Pick<AutopilotScanTrigger, 'kind' | 'symbol' | 'level' | 'atMs' | 'levelLabel'>
): string {
  const label = isAutopilotCryptoSymbol(trigger.symbol)
    ? trigger.symbol.replace(/USD$/, 'USDT')
    : trigger.symbol;
  if (trigger.kind === 'time' && trigger.atMs) {
    const clock = new Intl.DateTimeFormat('id-ID', {
      timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
    }).format(new Date(trigger.atMs));
    return `Scan lagi ${clock} WIB · ${label}`;
  }
  return `Menunggu harga ${formatPairPrice(trigger.symbol, trigger.level, 'id')} · ${label}${trigger.levelLabel ? ` (${trigger.levelLabel})` : ''}`;
}

/**
 * Guard pasca-proses alasan Astra (bug 1 Jan 2027 23.44 WIB: keputusan
 * AKUN REAL beralasan "Uji demo juga belum dikonfirmasi" — konteks
 * lintas mode membingungkan customer). Alasan harus murni pasar +
 * pagar preset mode aktif: segmen kalimat yang menyinggung mode lain,
 * feed umum lama, janji hasil, atau frasa basi kabur dibuang tanpa
 * mengubah aksi keputusan. Data basi sungguhan yang menyebut umur
 * candle (angka menit/jam) tetap dipertahankan apa adanya.
 */
export function sanitizeAutopilotReason(
  reason: string,
  mode: AutopilotMode
): string {
  const crossMode =
    mode === 'real'
      ? /\bdemo\b|\btrial\b|akun uji|uji coba/i
      : /akun real|uang asli|\breal\b/i;
  const alwaysBad =
    /yah\w{2}|feed umum|pasti (untung|profit)|dijamin|jaminan (profit|untung)|winrate\s*\d/i;
  const vagueStale =
    /waktu pembaruan data belum jelas|pembaruan data[^.;]*belum jelas|kesegaran data belum jelas/i;
  // Batas preset kini selalu tercantum di konteks Astra; segmen yang
  // menyatakan batas belum tercantum adalah karangan lama, buang.
  const falseMissingLimit =
    /batas (rugi|keuntungan|profit)[^.;]*belum tercantum|belum tercantum[^.;]*batas (rugi|keuntungan)/i;
  const cleaned = String(reason || '')
    // Crypto jalan 24/7: candle tertinggal bukan pasar tutup (bug
    // SOL/BNB disebut pasar tutup 2 Jan 2027).
    .replace(/\b(BTC|ETH)USD(T)?\b([^.;]*?)\bpasar tutup\b/gi, '$1USD$3candle broker tertinggal')
    .replace(/\bpasar tutup\b([^.;]*?)\b(BTC|ETH)USD(T)?\b/gi, 'candle broker tertinggal$1$2USD')
    // Pair crypto nonaktif bukan pasar tutup/candle tertinggal.
    .replace(/\b(SOL|XRP|LTC|BNB|DOGE)USD(T)?\b([^.;]*?)\b(pasar tutup|candle[^.;]*?tertinggal|belum terbaca)\b/gi,
      '$1USD$3dinonaktifkan broker Exness')
    .replace(/\s*(dan|serta)?\s*waktu pembaruan data belum jelas/gi, '')
    .replace(/\s*(dan|serta)?\s*pembaruan data belum jelas/gi, '');
  const segments = cleaned
    .split(/(?<=[.;])\s+/)
    .flatMap((s) => s.split(/;\s*/))
    .map((s) => s.trim().replace(/[.;]+$/, '').trim())
    .filter(Boolean)
    .filter((s) => !crossMode.test(s) && !alwaysBad.test(s) && !falseMissingLimit.test(s))
    .filter((s) => !vagueStale.test(s) || /\d+\s*(menit|jam)/i.test(s));
  if (segments.length) return segments.join('. ').slice(0, 900) + '.';
  return mode === 'real'
    ? 'Keputusan mengikuti rezim pasar dan pagar preset AKUN REAL. Risiko tetap ada, tidak ada janji hasil.'
    : 'Keputusan mengikuti rezim pasar dan pagar preset akun demo. Risiko tetap ada, tidak ada janji hasil.';
}

/** Parse respons chat completions: tool call autopilot_decision atau JSON teks. */
export function parseAutopilotModelResponse(json: unknown, nowMs = Date.now()): {
  decision: AutopilotDecisionInput | null;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
} {
  const root = (json && typeof json === 'object' ? json : {}) as Record<string, any>;
  const usage = root.usage || {};
  const promptTokens = Math.max(0, Math.round(Number(usage.prompt_tokens || 0)) || 0);
  const completionTokens = Math.max(0, Math.round(Number(usage.completion_tokens || 0)) || 0);
  const cachedTokens = Math.max(
    0,
    Math.round(Number(usage.prompt_tokens_details?.cached_tokens || 0)) || 0
  );
  const message = root.choices?.[0]?.message || {};
  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  for (const call of toolCalls) {
    if (call?.function?.name !== 'autopilot_decision') continue;
    try {
      const args = JSON.parse(String(call.function.arguments || '{}'));
      return { decision: validateAutopilotDecision(args, nowMs), promptTokens, completionTokens, cachedTokens };
    } catch {
      return { decision: null, promptTokens, completionTokens, cachedTokens };
    }
  }
  const content = typeof message.content === 'string' ? message.content.trim() : '';
  if (content) {
    const jsonText = content.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
    try {
      return {
        decision: validateAutopilotDecision(JSON.parse(jsonText), nowMs),
        promptTokens, completionTokens, cachedTokens,
      };
    } catch {
      return { decision: null, promptTokens, completionTokens, cachedTokens };
    }
  }
  return { decision: null, promptTokens, completionTokens, cachedTokens };
}

/**
 * Payload Responses API untuk GPT Astra 6. Astra mewajibkan Responses
 * API untuk tool calling; Chat Completions + function tools ditolak
 * HTTP 400 (terbukti di HP pengguna 1 Jan 2027, kuota tidak terpotong).
 * tool_choice bernama juga tidak didukung Astra, jadi pakai 'required'
 * (hanya satu tool yang didefinisikan). max_output_tokens >= 2048
 * mengikuti batas minimum model ini.
 */
export function buildAstraResponsesPayload(opts: {
  model: string;
  systemPrompt: string;
  userText: string;
  /** Fallback parameter aman sekali bila provider menolak 400. */
  minimal?: boolean;
}): Record<string, unknown> {
  return {
    model: opts.model,
    instructions: opts.systemPrompt,
    input: opts.userText,
    reasoning: { effort: 'low' },
    max_output_tokens: 2400,
    ...(opts.minimal ? {} : { prompt_cache_key: 'miratrade-autopilot' }),
    tools: [
      {
        type: 'function',
        name: AUTOPILOT_DECISION_TOOL.function.name,
        description: AUTOPILOT_DECISION_TOOL.function.description,
        parameters: AUTOPILOT_DECISION_TOOL.function.parameters,
        strict: false,
      },
    ],
    tool_choice: opts.minimal ? 'auto' : 'required',
    parallel_tool_calls: false,
  };
}

/** Parse respons Responses API: item function_call atau teks JSON. */
export function parseAstraResponsesResponse(json: unknown, nowMs = Date.now()): {
  decision: AutopilotDecisionInput | null;
  promptTokens: number;
  completionTokens: number;
  cachedTokens: number;
} {
  const root = (json && typeof json === 'object' ? json : {}) as Record<string, any>;
  const usage = root.usage || {};
  const promptTokens = Math.max(0, Math.round(Number(usage.input_tokens ?? usage.prompt_tokens ?? 0)) || 0);
  const completionTokens = Math.max(0, Math.round(Number(usage.output_tokens ?? usage.completion_tokens ?? 0)) || 0);
  const cachedTokens = Math.max(
    0,
    Math.round(Number(usage.input_tokens_details?.cached_tokens ?? usage.prompt_tokens_details?.cached_tokens ?? 0)) || 0
  );
  const output = Array.isArray(root.output) ? root.output : [];
  for (const item of output) {
    if (item?.type !== 'function_call' || item?.name !== 'autopilot_decision') continue;
    try {
      const args = typeof item.arguments === 'string' ? JSON.parse(item.arguments) : item.arguments;
      return { decision: validateAutopilotDecision(args, nowMs), promptTokens, completionTokens, cachedTokens };
    } catch {
      return { decision: null, promptTokens, completionTokens, cachedTokens };
    }
  }
  const text =
    typeof root.output_text === 'string'
      ? root.output_text.trim()
      : output
          .flatMap((item: any) => (Array.isArray(item?.content) ? item.content : []))
          .filter((c: any) => c?.type === 'output_text' && typeof c.text === 'string')
          .map((c: any) => c.text)
          .join('')
          .trim();
  if (text) {
    try {
      const jsonText = text.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
      return { decision: validateAutopilotDecision(JSON.parse(jsonText), nowMs), promptTokens, completionTokens, cachedTokens };
    } catch {
      return { decision: null, promptTokens, completionTokens, cachedTokens };
    }
  }
  return { decision: null, promptTokens, completionTokens, cachedTokens };
}

/**
 * Detail error provider untuk log server + alasan jujur ke pengguna.
 * Hanya code/message/param; tidak pernah memuat API key (disaring).
 */
export function astraProviderErrorDetail(json: unknown): string {
  const root = (json && typeof json === 'object' ? json : {}) as Record<string, any>;
  const err = root.error && typeof root.error === 'object' ? root.error : root;
  const parts = [err.code, err.param ? `param=${err.param}` : '', err.message]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  return parts
    .join(' · ')
    .replace(/sk-[A-Za-z0-9_-]+/g, '[key disembunyikan]')
    .slice(0, 300);
}

/** Estimasi biaya Astra internal: $10 input / $1 cached / $50 output per 1jt token. */
export function estimateAstraCostUsd(promptTokens: number, cachedTokens: number, completionTokens: number): number {
  const uncached = Math.max(0, promptTokens - cachedTokens);
  return (uncached * 10 + cachedTokens * 1 + completionTokens * 50) / 1_000_000;
}

/** Spesifikasi simbol asli dari akun broker terhubung (TickerAll). */
export interface AutopilotBrokerSymbolSpec {
  brokerSymbol: string;
  digits: number;
  point: number;
  contractSize: number | null;
  volumeMin: number | null;
  volumeStep: number | null;
  tickValue: number | null;
  tickSize: number | null;
  spreadPrice: number | null;
}

export interface AutopilotSymbolSpecCheck {
  ok: boolean;
  symbol: string;
  brokerSymbol?: string;
  /** Crypto memakai simbol USDT broker; true = varian USDT tidak
   *  ada di daftar simbol akun sehingga fallback USD dipakai. */
  usdtFallback?: boolean;
  /** Lot yang benar-benar dipakai: maks(lot preset, volume minimum
   *  broker) dibulatkan naik ke volume step broker. */
  effectiveLot?: number;
  volumeMin?: number | null;
  volumeStep?: number | null;
  /** Pagar keras lot efektif Real per pair (berbasis risiko). */
  maxEffectiveLot?: number;
  /** Risiko nominal mata uang akun bila SL EA kena pada lot efektif. */
  riskAmount?: number;
  /** Spread harga broker saat cek (ask-bid), untuk skor aktivasi. */
  spreadPrice?: number | null;
  currency?: string;
  reason: string;
}

/**
 * Jarak SL acuan per pair (satuan harga), mengikuti skala pair dari
 * default poin instrumen aplikasi (gridEngine), BUKAN poin XAU untuk
 * semua. Dipakai menghitung risiko lot minimum sebelum pair baru
 * boleh diaktifkan; SL EA asli berbasis ATR tetap dijaga penjaga
 * Maksimal Loss harian server.
 */
export const AUTOPILOT_SL_DISTANCE_PRICE: Record<AutopilotSymbol, number> = {
  BTCUSD: 190, ETHUSD: 13.5, XAUUSD: 6, EURUSD: 0.0035, GBPUSD: 0.0042,
  USDJPY: 0.42, AUDUSD: 0.003,
};

/**
 * Pagar keras lot efektif AKUN REAL per pair (perbaikan 2 Jan 2027:
 * ETH/XRP/LTC ditolak Astra hanya karena lot efektif > 0,01 padahal
 * volume minimum broker memang di atas itu dan risikonya masuk batas
 * rugi preset). Lot preset Real pilihan pengguna 0,01-0,10 dengan
 * peringatan di atas 0,01; lot efektif mengikuti lot preset/volume
 * minimum broker, dan hanya bila
 * risiko rupiahnya masuk batas rugi harian preset DAN lot efektif
 * tidak melewati pagar per pair ini (pagar naik mengikuti lot preset pengguna).
 */
export const AUTOPILOT_REAL_MAX_EFFECTIVE_LOT: Record<AutopilotSymbol, number> = {
  BTCUSD: 0.01, ETHUSD: 0.5, XAUUSD: 0.01, EURUSD: 0.01, GBPUSD: 0.01,
  USDJPY: 0.01, AUDUSD: 0.01,
};

/** Lot efektif satu aturan: maks(lot preset, volume min) naik ke step. */
export function autopilotEffectiveLot(presetLot: number, volumeMin: number, volumeStep?: number | null): number {
  const base = Math.max(presetLot, volumeMin);
  const step = volumeStep && volumeStep > 0 ? volumeStep : 0;
  const rounded = step ? Math.ceil(base / step - 1e-9) * step : base;
  return Math.round(rounded * 1e8) / 1e8;
}

/**
 * Cek spesifikasi + risiko minimum pair baru. Spek tidak lengkap
 * (contract size / volume minimum tidak terbaca) = ditahan jujur.
 * Risiko = jarak SL x contract size x lot efektif, dikonversi ke
 * mata uang akun (quote semua pair ini USD; IDR memakai kurs server).
 * tickValue broker bila terbaca dipakai sebagai pembanding: nilai per
 * gerak harga 1,0 per lot = tickValue/tickSize, diambil yang lebih
 * besar (konservatif).
 */
export function evaluateAutopilotSymbolSpec(input: {
  symbol: string;
  spec: AutopilotBrokerSymbolSpec | null;
  presetLot: number;
  /** Batas rugi harian preset, mata uang akun. 0 = belum diatur. */
  lossLimit: number;
  currency: string;
  usdIdrRate?: number;
  /** Mode aktif: pagar lot efektif per pair hanya untuk Real. */
  mode?: AutopilotMode;
}): AutopilotSymbolSpecCheck {
  const symbol = normalizeAutopilotSymbol(input.symbol) || String(input.symbol || '').toUpperCase();
  const currency = String(input.currency || 'USD').toUpperCase();
  if (isDisabledCryptoSymbol(input.symbol)) {
    return {
      ok: false, symbol, currency,
      reason: `Pair ${symbol} ${DISABLED_CRYPTO_REASON_ID}; aktivasi ditolak.`,
    };
  }
  const fmt = (n: number) =>
    currency === 'IDR' ? `Rp${Math.round(n).toLocaleString('id-ID')}` : `$${n.toFixed(2)}`;
  if (!input.spec) {
    return {
      ok: false, symbol, currency,
      reason: `Spesifikasi simbol ${symbol} di akun broker belum terbaca (akun belum terhubung atau simbol tidak ada di broker); aktivasi ditahan.`,
    };
  }
  const spec = input.spec;
  const usdtFallback =
    isAutopilotCryptoSymbol(symbol) && !isUsdtBrokerSymbolName(spec.brokerSymbol);
  const fallbackNote = usdtFallback
    ? ` Fallback USD: varian USDT ${symbol.replace(/USD$/, 'USDT')} tidak ada di daftar simbol akun, jadi ${spec.brokerSymbol} yang dipakai.`
    : '';
  if (!spec.contractSize || spec.contractSize <= 0 || !spec.volumeMin || spec.volumeMin <= 0) {
    return {
      ok: false, symbol, brokerSymbol: spec.brokerSymbol, usdtFallback, currency,
      reason: `Spesifikasi ${spec.brokerSymbol} belum lengkap dari broker (contract size/volume minimum tidak terbaca); aktivasi ${symbol} ditahan, tidak ada eksekusi buta.` + fallbackNote,
    };
  }
  const effectiveLot = autopilotEffectiveLot(input.presetLot, spec.volumeMin, spec.volumeStep);
  const slDistance = AUTOPILOT_SL_DISTANCE_PRICE[symbol as AutopilotSymbol] || 0;
  if (!slDistance) {
    return {
      ok: false, symbol, brokerSymbol: spec.brokerSymbol, usdtFallback, currency,
      reason: `Jarak SL acuan ${symbol} belum dikenal; aktivasi ditahan.` + fallbackNote,
    };
  }
  let usdPerPriceUnitPerLot = spec.contractSize;
  if (spec.tickValue && spec.tickValue > 0 && spec.tickSize && spec.tickSize > 0) {
    usdPerPriceUnitPerLot = Math.max(usdPerPriceUnitPerLot, spec.tickValue / spec.tickSize);
  }
  const riskUsd = slDistance * usdPerPriceUnitPerLot * effectiveLot;
  const rate = currency === 'IDR' ? (Number(input.usdIdrRate) > 1000 ? Number(input.usdIdrRate) : 18355) : 1;
  const riskAmount = riskUsd * rate;
  const baseMaxEffectiveLot = AUTOPILOT_REAL_MAX_EFFECTIVE_LOT[symbol as AutopilotSymbol];
  const maxEffectiveLot = baseMaxEffectiveLot ? Math.max(baseMaxEffectiveLot, input.presetLot) : baseMaxEffectiveLot;
  if (input.mode === 'real' && maxEffectiveLot && effectiveLot > maxEffectiveLot) {
    return {
      ok: false, symbol, brokerSymbol: spec.brokerSymbol, usdtFallback, effectiveLot, riskAmount, currency,
      volumeMin: spec.volumeMin, volumeStep: spec.volumeStep, maxEffectiveLot, spreadPrice: spec.spreadPrice ?? null,
      reason: `Lot efektif minimum ${symbol} ${effectiveLot} lot melewati pagar keras Real per pair ${maxEffectiveLot} lot; pair ini terkunci untuk Autopilot Real.` + fallbackNote,
    };
  }
  if (input.lossLimit > 0 && riskAmount > input.lossLimit) {
    return {
      ok: false, symbol, brokerSymbol: spec.brokerSymbol, usdtFallback, effectiveLot, riskAmount, currency,
      volumeMin: spec.volumeMin, volumeStep: spec.volumeStep, maxEffectiveLot, spreadPrice: spec.spreadPrice ?? null,
      reason: `Risiko lot minimum ${symbol} (${effectiveLot} lot, SL acuan) sekitar ${fmt(riskAmount)}, melewati batas rugi harian presetmu ${fmt(input.lossLimit)}; pair ini ditolak risk gate. Naikkan batas rugi preset bila memang mau memakai pair ini.` + fallbackNote,
    };
  }
  return {
    ok: true, symbol, brokerSymbol: spec.brokerSymbol, usdtFallback, effectiveLot, riskAmount, currency,
    volumeMin: spec.volumeMin, volumeStep: spec.volumeStep, maxEffectiveLot, spreadPrice: spec.spreadPrice ?? null,
    reason:
      `Spek ${spec.brokerSymbol} terbaca: lot efektif ${effectiveLot}` +
      (effectiveLot > input.presetLot
        ? ` (volume minimum broker, di atas lot preset ${input.presetLot}) LOLOS karena risiko SL acuan sekitar ${fmt(riskAmount)} masuk batas rugi preset${input.lossLimit > 0 ? ` ${fmt(input.lossLimit)}/hari` : ''}; jangan ditolak hanya karena lot efektif di atas ${input.presetLot}.`
        : `, risiko SL acuan sekitar ${fmt(riskAmount)}${input.lossLimit > 0 ? ` dari batas rugi ${fmt(input.lossLimit)}/hari` : ''}.`) + fallbackNote,
  };
}

export interface AutopilotGateInput {
  planId: PlanId;
  planExpired: boolean;
  mode: AutopilotMode;
  enabled: boolean;
  /** Eksekusi demo hanya akun demo MiraTrade terverifikasi server. */
  demoVerified: boolean;
  /** Mode Real: akun real Standard terhubung + terverifikasi server
   *  (bukan Trial/Cent, sesi broker hidup). Sesi putus = ditahan. */
  realVerified?: boolean;
  /** Mode Real: persetujuan risiko AKUN REAL tercatat pengguna. */
  realConsent?: boolean;
  /** Mode Real: preset Real tersimpan pengguna (terpisah dari Demo). */
  realPresetConfigured?: boolean;
  /** Mode Real: posisi terbuka gabungan akun real (termasuk EA
   *  manual pengguna di akun yang sama). Null = belum terbaca. */
  openRealPositions?: number | null;
  preset: AutopilotPreset;
  decision: AutopilotDecisionInput;
  nowMs: number;
  /** Posisi demo terbuka saat ini (semua bot demo pengguna). */
  openDemoPositions: number;
  /** Bot demo berjalan saat ini. */
  runningDemoBots: number;
  /** Penjaga Maksimal Loss/Profit sedang mengunci hari ini. */
  guardLocked: boolean;
  /** Bot autopilot yang sudah berjalan untuk strategi+pair ini. */
  alreadyRunningSameBot: boolean;
  /** Cek spesifikasi simbol akun broker untuk pair baru (ETH/SOL/
   *  XRP/LTC/BNB): wajib lolos sebelum aktivasi. Null = belum dicek. */
  symbolSpecCheck?: AutopilotSymbolSpecCheck | null;
  /** Skor aktivasi deterministik pair tujuan dari scan broker terakhir.
   *  Null/tidak diisi = jalur lama tanpa skor (tes); server produksi
   *  selalu mengisinya dari scan terakhir. */
  activationScore?: number | null;
  activationScoreMissing?: string[];
  /** Trial Advanced aktif: gerbang paket lolos walau bukan Pro,
   *  maks posisi bersamaan dikunci ${AUTOPILOT_TRIAL_MAX_POSITIONS}. */
  trialActive?: boolean;
  /** Batas rugi harian penjaga existing; Real trial wajib > 0. */
  dailyLossLimit?: number | null;
  /** Rezim scan pair tujuan (untuk pagar GRID sideways saja). */
  scanRegime?: string | null;
}

export interface AutopilotGateResult {
  pass: boolean;
  reasons: string[];
}

/**
 * Risk gate deterministik — otoritas akhir. Astra boleh mengusulkan apa
 * pun; yang melanggar preset/paket/mode/jam/penjaga ditolak di sini.
 * Tindakan aman (tahan/matikan/hapus pending) tidak diblokir jam/posisi.
 */
export function evaluateAutopilotRiskGate(input: AutopilotGateInput): AutopilotGateResult {
  const reasons: string[] = [];
  const { decision, preset } = input;
  if (input.planExpired || (input.planId !== 'PRO' && !input.trialActive)) {
    reasons.push('Mira Autopilot hanya untuk paket Pro aktif atau trial Advanced yang sedang berjalan.');
  }
  const maxPositionsCap = input.trialActive
    ? Math.min(autopilotEffectiveMaxPositions(preset), AUTOPILOT_TRIAL_MAX_POSITIONS)
    : autopilotEffectiveMaxPositions(preset);
  if (!input.enabled) reasons.push('Autopilot sedang mati.');
  if (isDisabledCryptoSymbol(decision.symbol)) {
    reasons.push(`Pair ${decision.symbol} ${DISABLED_CRYPTO_REASON_ID}; aktivasi ditolak.`);
  }
  if (input.mode === 'real') {
    if (!input.realPresetConfigured) {
      reasons.push('Preset Autopilot Real belum diatur; atur preset Real dulu lalu Simpan & Nyalakan.');
    }
    if (!input.realConsent) {
      reasons.push('Persetujuan risiko AKUN REAL belum dicentang; Autopilot Real tidak boleh menyala.');
    }
    if (!input.realVerified) {
      reasons.push('Akun real Standard belum terhubung/terverifikasi server (bukan Trial/Cent); keputusan ditahan, tidak ada eksekusi buta.');
    }
    if (preset.maxLot < AUTOPILOT_REAL_MIN_LOT || preset.maxLot > AUTOPILOT_REAL_MAX_LOT) {
      reasons.push('Lot preset Real di luar rentang pilihan pengguna 0,01-0,10.');
    }
    if (preset.maxPositions < AUTOPILOT_REAL_MIN_POSITIONS || preset.maxPositions > AUTOPILOT_REAL_MAX_POSITIONS) {
      reasons.push('Maksimal posisi terbuka bersamaan preset Real di luar rentang 1-10.');
    }
    if (input.trialActive && !(Number(input.dailyLossLimit) > 0)) {
      reasons.push('Trial Advanced mode Real wajib batas rugi harian lebih dari 0 di preset; atur batas rugi dulu lalu Simpan & Nyalakan.');
    }
  } else if (!input.demoVerified) {
    reasons.push('Akun demo belum terverifikasi server.');
  }
  if (preset.pairMode === 'auto') {
    // Otomatis: Mira hanya boleh memilih dari centang pengguna.
    if (!preset.symbols.includes(decision.symbol as AutopilotSymbol)) {
      reasons.push(`Pair ${decision.symbol} tidak ada di centang Otomatis kamu (${preset.symbols.join(', ')}).`);
    }
  } else if (decision.symbol !== preset.symbol) {
    reasons.push(`Pair ${decision.symbol} di luar preset Manual ${preset.symbol}.`);
  }
  if (
    decision.action === 'activate' &&
    AUTOPILOT_SPEC_REQUIRED_SYMBOLS.includes(decision.symbol as AutopilotSymbol)
  ) {
    const check = input.symbolSpecCheck;
    if (!check || !check.ok) {
      reasons.push(
        check?.reason ||
          `Spesifikasi simbol ${decision.symbol} di akun broker belum terbaca; aktivasi ditahan, tidak ada eksekusi buta.`
      );
    }
  }
  if (decision.action === 'activate') {
    if (!decision.strategyId) {
      reasons.push('EA tujuan tidak disebut.');
    } else {
      if (isScalpingStrategyDisabled(decision.strategyId)) {
        reasons.push(`${scalpingPreset(decision.strategyId).name} sedang dinonaktifkan di katalog.`);
      }
      if (isForwardTestOnlyStrategy(decision.strategyId)) {
        reasons.push(`${scalpingPreset(decision.strategyId).name} EA baru tahap forward test demo; Autopilot tidak boleh mengaktifkannya sampai bukti forward cukup.`);
      }
      if (!autopilotEaSupportsSymbol(decision.strategyId, decision.symbol)) {
        reasons.push(
          `${scalpingPreset(decision.strategyId).name} adalah EA range sesi forex/emas dan tidak mendukung ${decision.symbol} yang jalan 24 jam.`
        );
      }
      const category = EA_CATEGORY_BY_STRATEGY[decision.strategyId];
      if (!preset.categories.includes(category)) {
        reasons.push(`Kategori EA ${category} tidak diizinkan preset kamu.`);
      }
      if (decision.strategyId === AUTOPILOT_GRID_STRATEGY_ID) {
        if (!preset.allowGrid) {
          reasons.push('GRID belum diizinkan: centang "Izinkan Mira memilih GRID" di preset dulu (default mati).');
        } else if (input.scanRegime && input.scanRegime !== 'SIDEWAYS') {
          reasons.push(`GRID hanya boleh di rezim sideways/range; rezim scan ${decision.symbol} sekarang ${input.scanRegime}, GRID ditolak risk gate.`);
        }
      }
    }
    const threshold = autopilotEffectiveScoreThreshold(preset);
    if (
      input.activationScore !== null && input.activationScore !== undefined &&
      Number.isFinite(input.activationScore) && input.activationScore < threshold
    ) {
      reasons.push(
        `Skor aktivasi ${decision.symbol} ${Math.round(input.activationScore)}/100 di bawah ambang presetmu ${threshold}; EA tidak diaktifkan.` +
        (input.activationScoreMissing?.length ? ` Kurang: ${input.activationScoreMissing.join('; ')}.` : '')
      );
    }
    if (!withinPresetHours(preset, input.nowMs, decision.symbol)) {
      reasons.push(
        `Di luar jam aktif preset ${String(preset.startHourWib).padStart(2, '0')}.00–${String(preset.endHourWib).padStart(2, '0')}.00 WIB.`
      );
    }
    if (input.mode === 'real') {
      if (input.openRealPositions === null || input.openRealPositions === undefined) {
        reasons.push('Posisi terbuka akun real belum terbaca; aktivasi ditahan sampai terbaca.');
      } else if (input.openRealPositions >= maxPositionsCap) {
        reasons.push(
          `Posisi terbuka gabungan akun real sudah ${input.openRealPositions} (termasuk EA manual), mencapai batas ${input.trialActive ? `trial Advanced maks ${AUTOPILOT_TRIAL_MAX_POSITIONS}` : `preset Real ${maxPositionsCap}`} posisi terbuka bersamaan.`
        );
      }
    } else if (input.openDemoPositions >= maxPositionsCap) {
      reasons.push(`Posisi demo terbuka sudah ${input.openDemoPositions}, mencapai batas ${input.trialActive ? `trial Advanced maks ${AUTOPILOT_TRIAL_MAX_POSITIONS}` : `preset ${maxPositionsCap}`} posisi terbuka bersamaan.`);
    }
    if (input.guardLocked) {
      reasons.push('Penjaga Maksimal Loss/Profit sedang mengunci hari ini.');
    }
    if (decision.deadlineMs && decision.deadlineMs > input.nowMs + preset.deadlineHours * 3_600_000) {
      reasons.push(`Deadline melebihi batas preset ${preset.deadlineHours} jam.`);
    }
    if (input.alreadyRunningSameBot) {
      reasons.push('EA yang sama sudah berjalan dari autopilot (idempoten, tidak didobel).');
    }
  }
  return { pass: reasons.length === 0, reasons };
}

export interface AutopilotScanSummary {
  symbol: string;
  regime: string;
  regimeLabel: string;
  direction: string;
  confidenceScore: number;
  summary: string;
  suitableCategories: { category: string; eaNames: string[]; reason: string }[];
  avoidCategories: { category: string; reason: string }[];
  sourceLabel: string;
  /** Level asli S/R/Fibonacci/trendline/swing per timeframe. */
  levels?: AutopilotScanLevel[];
  price?: number;
  adx?: number | null;
  atrRatio?: number | null;
  rangePositionPct?: number | null;
  timeframeDirections?: string[];
  timeframeRegimes?: string[];
  /** Skor aktivasi deterministik 0-100 + komponen yang kurang. */
  activationScore?: number;
  activationScoreMissing?: string[];
  activationScoreParts?: Record<string, number>;
  /** Epoch detik candle M5 tertutup terakhir (penjaga tesis EA Hidup). */
  lastCandleTime?: number;
  marketClosed?: boolean;
  dataAgeMinutes?: number;
  /** Close M5 terakhir untuk chart mini panel EA Hidup. */
  closes?: number[];
}

export interface AutopilotActivationScore {
  score: number;
  parts: { regimeFit: number; position: number; m5Confirm: number; adxVol: number; specRisk: number };
  missing: string[];
}

/**
 * Skor aktivasi deterministik 0-100 dari data scan candle broker asli
 * (paket hemat kuota + skor aktivasi, persetujuan pengguna 2 Jan 2027).
 * Bukan peluang menang: hanya kelayakan aktivasi menurut rezim,
 * posisi harga, konfirmasi timeframe, ADX/volatilitas, spek/spread/
 * risiko lot efektif. Komponen: rezim-kategori 30, posisi thd tepi
 * range/S/R/Fibonacci 25, konfirmasi M5/timeframe 20, ADX/vol 15,
 * spek/spread/risiko 10.
 */
export function computeActivationScore(input: {
  regime: string;
  direction?: string;
  confidenceScore?: number;
  suitableCategories: string[];
  allowedCategories?: string[];
  price?: number | null;
  levels?: AutopilotScanLevel[];
  rangePositionPct?: number | null;
  timeframeDirections?: string[];
  timeframeRegimes?: string[];
  adx?: number | null;
  atrRatio?: number | null;
  specOk?: boolean | null;
  riskAmount?: number | null;
  lossLimit?: number | null;
  spreadPrice?: number | null;
}): AutopilotActivationScore {
  const labelToId: Record<string, string> = {
    Breakout: 'BREAKOUT', Sideways: 'SIDEWAYS', Reversal: 'REVERSAL', 'Penerusan Tren': 'PENERUSAN',
  };
  const allowed = input.allowedCategories?.length ? input.allowedCategories : null;
  const suitableAllowed = input.suitableCategories.filter(
    (c) => !allowed || allowed.includes(labelToId[c] || c)
  );
  let regimeFit = 0;
  if (suitableAllowed.length) {
    regimeFit =
      input.regime === 'SIDEWAYS' || input.regime.startsWith('TRENDING') ? 30
      : input.regime === 'SQUEEZE_BREAKOUT_WATCH' ? 22
      : input.regime === 'TRANSISI' ? 12 : 0;
    if (suitableAllowed.length >= 2 && regimeFit > 0) regimeFit = Math.min(30, regimeFit + 2);
  }
  // Posisi harga terhadap level asli terdekat / tepi range.
  let position = 4;
  const price = Number(input.price) || 0;
  const dists = price > 0
    ? (input.levels || []).map((l) => Math.abs(l.price - price) / price * 100).filter(Number.isFinite)
    : [];
  if (dists.length) {
    const d = Math.min(...dists);
    position = d <= 0.15 ? 25 : d <= 0.35 ? 20 : d <= 0.7 ? 14 : d <= 1.2 ? 8 : 3;
  }
  const rp = input.rangePositionPct;
  if (rp !== null && rp !== undefined && Number.isFinite(rp)) {
    const edge = rp <= 15 || rp >= 85 ? 21 : rp <= 25 || rp >= 75 ? 15 : rp <= 35 || rp >= 65 ? 9 : 4;
    // Tren/breakout: posisi searah tepi bukan syarat; ambil yang lebih baik.
    position = Math.max(position, input.regime.startsWith('TRENDING') ? Math.min(edge + 4, 22) : edge);
  }
  // Konfirmasi M5 + kesepakatan timeframe.
  const dirs = input.timeframeDirections || [];
  const tfRegimes = input.timeframeRegimes || [];
  let m5Confirm = 6;
  if (input.regime === 'SIDEWAYS' || input.regime === 'SQUEEZE_BREAKOUT_WATCH') {
    const sameRegime = tfRegimes.filter((r) => r === input.regime).length;
    m5Confirm = tfRegimes.length ? (sameRegime >= 3 ? 20 : sameRegime === 2 ? 15 : sameRegime === 1 ? 9 : 5) : 10;
  } else if (dirs.length) {
    const dir = input.direction || 'NETRAL';
    const agree = dirs.filter((d) => d === dir && d !== 'NETRAL').length;
    const oppose = dirs.filter((d) => d !== 'NETRAL' && d !== dir).length;
    m5Confirm = Math.max(0, (agree >= 3 ? 20 : agree === 2 ? 15 : agree === 1 ? 8 : 3) - oppose * 5);
  } else if (input.confidenceScore !== undefined) {
    m5Confirm = Math.round(Math.min(20, Math.max(0, input.confidenceScore) / 5));
  }
  // ADX/volatilitas sesuai rezim.
  const adx = input.adx;
  let adxVol = 7;
  if (adx !== null && adx !== undefined && Number.isFinite(adx)) {
    if (input.regime === 'SIDEWAYS' || input.regime === 'SQUEEZE_BREAKOUT_WATCH') {
      adxVol = adx < 20 ? 15 : adx < 25 ? 9 : 4;
    } else if (input.regime.startsWith('TRENDING')) {
      adxVol = adx >= 25 ? 15 : adx >= 20 ? 10 : 5;
    } else if (input.regime === 'VOLATIL') adxVol = 0;
    else adxVol = adx >= 20 && adx < 30 ? 9 : 6;
  }
  const atr = input.atrRatio;
  if (atr !== null && atr !== undefined && Number.isFinite(atr)) {
    if (atr >= 1.8) adxVol = 0;
    else if (atr >= 1.3) adxVol = Math.floor(adxVol / 2);
  }
  // Spek/spread/risiko lot efektif.
  let specRisk = input.specOk === false ? 0 : input.specOk === true ? 10 : 6;
  if (input.riskAmount != null && input.lossLimit != null && input.lossLimit > 0) {
    const ratio = input.riskAmount / input.lossLimit;
    if (ratio > 1) specRisk = 0;
    else if (ratio > 0.75) specRisk = Math.min(specRisk, 5);
    else if (ratio > 0.5) specRisk = Math.min(specRisk, 7);
  }
  if (price > 0 && input.spreadPrice != null && Number.isFinite(input.spreadPrice)) {
    const spreadPct = input.spreadPrice / price * 100;
    if (spreadPct > 0.2) specRisk = Math.min(specRisk, 2);
    else if (spreadPct > 0.1) specRisk = Math.min(specRisk, 5);
    else if (spreadPct > 0.05) specRisk = Math.min(specRisk, 8);
  }
  const parts = { regimeFit, position, m5Confirm, adxVol, specRisk };
  const score = Math.max(0, Math.min(100, regimeFit + position + m5Confirm + adxVol + specRisk));
  const missing: string[] = [];
  if (regimeFit < 20) missing.push(`rezim-kategori belum cocok kuat (${regimeFit}/30)`);
  if (position < 14) missing.push(`posisi harga belum di tepi range/level asli (${position}/25)`);
  if (m5Confirm < 12) missing.push(`konfirmasi M5/timeframe belum sepakat (${m5Confirm}/20)`);
  if (adxVol < 9) missing.push(`ADX/volatilitas belum mendukung (${adxVol}/15)`);
  if (specRisk < 7) missing.push(`spek/spread/risiko lot efektif belum aman (${specRisk}/10)`);
  return { score, parts, missing };
}

const CATEGORY_LABEL_TO_ID: Record<string, EaCategoryId> = {
  Breakout: 'BREAKOUT',
  Sideways: 'SIDEWAYS',
  Reversal: 'REVERSAL',
  'Penerusan Tren': 'PENERUSAN',
};

/**
 * Keputusan engine cadangan (kuota Astra habis / Astra tidak terkonfigurasi):
 * pilih EA aktif pertama dari kategori cocok yang diizinkan preset dan
 * belum berjalan; selain itu tahan. Selalu berlabel engine, bukan Astra.
 */
export function engineFallbackDecision(
  scan: AutopilotScanSummary,
  preset: AutopilotPreset,
  runningStrategyIds: string[]
): AutopilotDecisionInput {
  const threshold = autopilotEffectiveScoreThreshold(preset);
  if (scan.activationScore !== undefined && scan.activationScore < threshold) {
    return {
      action: 'hold',
      symbol: scan.symbol.toUpperCase(),
      reason: `Engine: skor aktivasi ${scan.symbol.toUpperCase()} ${Math.round(scan.activationScore)}/100 di bawah ambang preset ${threshold}; tahan. Kurang: ${(scan.activationScoreMissing || []).join('; ') || 'kelayakan belum cukup'}. Ini keputusan engine, bukan Astra.`,
    };
  }
  for (const suitable of scan.suitableCategories) {
    const catId = CATEGORY_LABEL_TO_ID[suitable.category];
    if (!catId || !preset.categories.includes(catId)) continue;
    const candidate = ACTIVE_SCALPING_PRESETS.find(
      (p) =>
        EA_CATEGORY_BY_STRATEGY[p.id] === catId &&
        autopilotEaSupportsSymbol(p.id, scan.symbol) &&
        !runningStrategyIds.includes(p.id) &&
        // Range Rejection backtest awal negatif: engine tidak memilihnya
        // sendiri; hanya Astra/pengguna yang boleh mengusulkannya.
        p.id !== 'RANGE_REJECTION_SIDEWAYS' &&
        // GRID hanya bila pengguna mencentang izinkan GRID dan
        // rezim scan sideways/range; tren/volatil tidak pernah.
        (p.id !== AUTOPILOT_GRID_STRATEGY_ID || (preset.allowGrid && scan.regime === 'SIDEWAYS')) &&
        // EA baru forward-test saja (2 Jan 2027): Autopilot tidak boleh
        // mengaktifkannya, termasuk Real yang sedang menyala.
        !p.forwardTestOnly
    );
    if (candidate) {
      return {
        action: 'activate',
        strategyId: candidate.id,
        symbol: scan.symbol.toUpperCase(),
        reason: `Engine: rezim ${scan.regimeLabel}, kategori ${suitable.category} cocok. ${candidate.name} dipilih dari katalog aktif. Ini keputusan engine (kuota Astra habis/tidak dipakai), bukan Astra.`,
      };
    }
  }
  return {
    action: 'hold',
    symbol: scan.symbol.toUpperCase(),
    reason: `Engine: rezim ${scan.regimeLabel} belum memberi kategori EA yang cocok dengan preset. Tahan dulu. Ini keputusan engine, bukan Astra.`,
  };
}

/**
 * Konteks preset LENGKAP untuk Astra (perbaikan 2 Jan 2027: Astra
 * bilang "batas rugi preset belum tercantum" padahal preset pengguna
 * Rp100.000/hari — angka penjaga memang belum pernah masuk konteks).
 * Batas rugi/keuntungan dibaca pemanggil dari penjaga Maksimal
 * Loss/Profit existing (satu sumber), nominal mata uang akun apa
 * adanya. Lot efektif + risiko tiap pair ada di ringkasan semua pair;
 * di sini pagar presetnya yang dinyatakan eksplisit supaya Astra
 * tidak mengarang keraguan soal batas yang sebenarnya sudah ada.
 */
export function buildAutopilotPresetContext(
  preset: AutopilotPreset,
  guard: { lossLimit: number; profitLimit: number; currency: string },
  nowMs = Date.now()
): string {
  const currency = String(guard.currency || 'USD').toUpperCase();
  const fmt = (n: number) =>
    currency === 'IDR'
      ? `Rp${Math.round(n).toLocaleString('id-ID')}`
      : `$${Number(n).toFixed(2)}`;
  const pairText =
    preset.pairMode === 'auto'
      ? `Mode Otomatis, centang pengguna: ${preset.symbols.join(', ')}`
      : `Mode Manual, pair preset: ${preset.symbol}`;
  const loss =
    guard.lossLimit > 0
      ? `batas rugi harian preset ${fmt(guard.lossLimit)}/hari (penjaga Maksimal Loss server, tercapai = bot dikunci hari itu)`
      : 'batas rugi harian preset belum diatur pengguna (0)';
  const profit =
    guard.profitLimit > 0
      ? `batas keuntungan harian preset ${fmt(guard.profitLimit)}/hari (penjaga Maksimal Profit server)`
      : 'batas keuntungan harian preset belum diatur pengguna (0)';
  return (
    `Preset terkunci pengguna (kamu tidak bisa mengubahnya): ${pairText}. ` +
    `${loss}; ${profit}; mata uang akun ${currency}. ` +
    `Lot preset maksimal ${preset.maxLot} (lot efektif crypto boleh di atas itu mengikuti volume minimum broker HANYA bila ringkasan pair menyatakan spek LOLOS dan risiko SL-nya masuk batas rugi di atas). ` +
    `Pola ${autopilotPatternDef(preset).label} (skor >=${autopilotEffectiveScoreThreshold(preset)}, Astra ~${autopilotPatternDef(preset).decisionsPerDay} keputusan/hari). ` +
    `Maksimal ${autopilotEffectiveMaxPositions(preset)} posisi terbuka BERSAMAAN (bukan per hari, gabungan manual+bot). Jam aktif ${preset.startHourWib}.00-${preset.endHourWib}.00 WIB (crypto 24 jam). ` +
    `Kategori EA diizinkan: ${preset.categories.join(', ')}. ` +
    `Deadline EA maksimal ${preset.deadlineHours} jam dari sekarang (epoch ms sekarang ${nowMs}). ` +
    `Ambang skor aktivasi preset ${autopilotEffectiveScoreThreshold(preset)}/100: JANGAN aktifkan EA di pair berskor di bawah ambang itu (risk gate server menolaknya); bila semua di bawah ambang, hold dan sebut skor tertinggi + kurangnya apa. AKTIVASI EA BUKAN OPEN POSISI: skor mencapai ambang + kategori cocok rezim = aktifkan EA-nya, EA menunggu sinyal entry/pending sendiri di tepi range; harga di tengah range atau belum konfirmasi entry BUKAN alasan hold. Hold hanya bila semua skor di bawah ambang, kategori tidak cocok, spek/risiko melewati preset, jam/sesi, posisi maks tercapai, atau candle tidak terbaca. ` +
    (preset.allowGrid
      ? `GRID diizinkan pengguna: kamu BOLEH memilih Mira GRID Micro Scalping HANYA saat rezim sideways/range dan skor pair mencapai ambang; tren/volatil GRID ditolak risk gate. Lapisan grid maksimal ${autopilotGridMaxLayers(preset)} posisi terbuka bersamaan satu arah bias, lot tetap pagar preset. `
      : 'GRID TIDAK diizinkan pengguna (centang GRID mati): jangan memilih Mira GRID Micro Scalping. ') +
    (preset.profitTargetPerPosition > 0
      ? `Target profit per open posisi preset ${fmt(preset.profitTargetPerPosition)}: server menutup posisi bot autopilot saat floating mencapai target itu (GRID satu keranjang total), di atas setting ATR EA; hasil tutup bisa tidak persis nominal karena spread/gerak harga. Target harian di atas tetap otoritas kunci hari itu. `
      : 'Target profit per open posisi mati (0). ') +
    'Angka batas di atas SUDAH tercantum dan berlaku; jangan menyatakan batas rugi/keuntungan belum tercantum.'
  );
}

/** Jeda minimal antar panggilan Astra otomatis (manual tetap boleh). */
/**
 * Ringkasan padat SEMUA pair centang untuk satu keputusan Astra mode
 * Otomatis (perbaikan 2 Jan 2027: pengguna bertanya kenapa dari 6 pair
 * hanya BTCUSD yang dicek — radar memang scan semuanya, tetapi Astra
 * hanya diberi detail pair terbaik lalu berhenti saat pair itu tahan).
 * Sekarang Astra menilai tiap pair tercentang dalam satu panggilan
 * (tetap 1 kuota): rezim, bias, skor, kategori cocok/hindari, dan
 * status spek/risiko lot minimum; pair gagal/tutup/dilewati beralasan.
 */
export function buildAutopilotAllPairsContext(
  pairs: Array<{
    symbol: string;
    regimeLabel?: string | null;
    regime?: string | null;
    direction?: string | null;
    suitableCategories?: string[];
    avoidCategories?: string[];
    confidenceScore?: number | null;
    marketClosed?: boolean;
    best?: boolean;
    error?: string | null;
    specOk?: boolean | null;
    specReason?: string | null;
    effectiveLot?: number | null;
    riskAmount?: number | null;
    currency?: string | null;
    activationScore?: number | null;
    activationScoreMissing?: string[];
    dataAgeMinutes?: number | null;
  }>
): string {
  const lines = pairs.map((x) => {
    if (x.error && !x.regime) return `- ${x.symbol}: DILEWATI (${x.error})`;
    if (isDisabledCryptoSymbol(x.symbol)) return `- ${x.symbol}: ${DISABLED_CRYPTO_REASON_ID}, dilewati`;
    if (x.marketClosed) return isAutopilotCryptoSymbol(x.symbol)
      ? `- ${x.symbol}: candle broker tertinggal/belum terbaca${x.dataAgeMinutes != null ? ` (candle terakhir ${Math.round(x.dataAgeMinutes)} menit lalu)` : ''}, crypto 24/7 bukan pasar tutup, dilewati`
      : `- ${x.symbol}: pasar tutup, dilewati`;
    const spec =
      x.specOk === true
        ? `spek LOLOS${x.effectiveLot ? ` lot efektif ${x.effectiveLot}${x.effectiveLot > 0.01 ? ' (boleh dipakai walau di atas lot preset 0,01 selama risiko ini masuk batas rugi preset; jangan tolak hanya karena lot>0,01)' : ''}` : ''}${
            x.riskAmount != null ? ` risiko SL ±${x.currency || ''} ${Math.round(x.riskAmount)}` : ''
          }`
        : x.specOk === false
          ? `spek BELUM lolos (${x.specReason || x.error || 'tidak terbaca'}), jangan aktifkan`
          : 'spek tidak wajib dicek';
    return (
      `- ${x.symbol}${x.best ? ' (terbaik menurut engine, bukan wajib dipilih)' : ''}: ` +
      `${x.regimeLabel || x.regime || 'rezim tidak terbaca'}, bias ${x.direction || 'NETRAL'}, ` +
      `skor indikator ${x.confidenceScore ?? '-'}/100, cocok ${(x.suitableCategories || []).join('/') || 'tidak ada'}, ` +
      `hindari ${(x.avoidCategories || []).join('/') || 'tidak ada'}, ${spec}` +
      (x.activationScore !== null && x.activationScore !== undefined
        ? `, SKOR AKTIVASI ${Math.round(x.activationScore)}/100${x.activationScoreMissing?.length ? ` (kurang: ${x.activationScoreMissing.join('; ')})` : ''}`
        : '')
    );
  });
  return (
    `Penilaian SEMUA pair centangmu (${pairs.length} pair, satu keputusan):\n` +
    lines.join('\n')
  );
}

/** Level asli tiap pair untuk titipan trigger Astra. */
export function buildAutopilotLevelsContext(
  summaries: Array<{ symbol: string; price?: number; levels?: AutopilotScanLevel[] }>
): string {
  const lines = summaries
    .filter((x) => x.levels?.length)
    .map((x) => {
      const levels = [...(x.levels || [])]
        .sort((a, b) => Math.abs(a.price - (x.price || a.price)) - Math.abs(b.price - (x.price || b.price)))
        .slice(0, 8)
        .map((l) => `${l.label} ${l.timeframe} ${l.price}`)
        .join('; ');
      return `- ${x.symbol} harga sekarang ${x.price ?? '-'}; level asli: ${levels}`;
    });
  if (!lines.length) return '';
  return (
    'Level asli hasil analisis mini (support/resistance/Fibonacci/trendline/swing):\n' +
    lines.join('\n') +
    '\nKamu BOLEH menitipkan nextScanTrigger: scan lagi saat harga menyentuh salah satu level asli di atas (level wajib persis dari daftar ini, jarak minimal 0,15% dari harga sekarang, arah from_above bila level di bawah harga / from_below bila di atas, validHours maks 24, alasan singkat mis. support range kemungkinan memantul) ATAU trigger jam atMs epoch ms dalam 24 jam. Titipkan hanya bila memang ada level/jam yang layak ditunggu; tanpa titipan, auto scan jadwal 1 jam tetap jalan.'
  );
}

/**
 * Engine cadangan mode Otomatis (kuota Astra habis, hanya Demo):
 * nilai semua pair tercentang, bukan berhenti di pair terbaik.
 */
export function engineFallbackDecisionAllPairs(
  scans: AutopilotScanSummary[],
  preset: AutopilotPreset,
  runningStrategyIds: string[]
): AutopilotDecisionInput {
  const ordered = [...scans].sort((a, b) => b.confidenceScore - a.confidenceScore);
  for (const scan of ordered) {
    const decision = engineFallbackDecision(scan, preset, runningStrategyIds);
    if (decision.action === 'activate') {
      return {
        ...decision,
        reason:
          `${decision.reason} Pair lain yang dinilai: ` +
          `${ordered.filter((x) => x.symbol !== scan.symbol).map((x) => x.symbol).join(', ') || 'tidak ada'}.`,
      };
    }
  }
  const first = ordered[0];
  const top = [...ordered].sort((a, b) => (b.activationScore ?? -1) - (a.activationScore ?? -1))[0];
  const threshold = autopilotEffectiveScoreThreshold(preset);
  return {
    action: 'hold',
    symbol: (first?.symbol || preset.symbol).toUpperCase(),
    reason:
      `Engine menilai semua pair centang (${ordered.map((x) => x.symbol).join(', ') || preset.symbol}) ` +
      (top?.activationScore !== undefined
        ? `dan skor aktivasi tertinggi ${top.symbol.toUpperCase()} ${Math.round(top.activationScore)}/100 (ambang preset ${threshold}); kurang: ${(top.activationScoreMissing || []).join('; ') || 'kelayakan belum cukup'}. Tahan dulu. `
        : 'dan belum ada kategori EA yang cocok dengan preset. Tahan dulu. ') +
      'Ini keputusan engine, bukan Astra.',
  };
}


/**
 * Koreksi deterministik aktivasi (perintah pengguna 2 Jan 2027):
 * aktivasi EA != open posisi. Skor >= ambang + kategori cocok rezim =
 * EA wajib aktif menunggu sinyal entry-nya sendiri di tepi range;
 * harga di tengah range / belum konfirmasi entry BUKAN alasan hold.
 * Bila Astra/engine tetap hold padahal kandidat lolos, server
 * mengoreksi ke aktivasi EA kategori cocok skor tertinggi yang
 * spek/risikonya tidak nol; risk gate tetap otoritas akhir sesudahnya
 * (posisi maks, jam, batas harian, spek). Co-pilot: hasil koreksi
 * menjadi rekomendasi pending persetujuan, sama seperti aktivasi lain.
 */
export function correctAutopilotHoldWhenCandidateQualifies(
  decision: AutopilotDecisionInput,
  scans: AutopilotScanSummary[],
  preset: AutopilotPreset,
  runningStrategyIds: string[]
): { decision: AutopilotDecisionInput; corrected: boolean } {
  if (decision.action !== 'hold') return { decision, corrected: false };
  const threshold = autopilotEffectiveScoreThreshold(preset);
  const qualified = scans
    .filter((x) => !x.marketClosed && (x.activationScore ?? -1) >= threshold)
    .filter((x) => (x.activationScoreParts?.specRisk ?? 1) > 0)
    .sort((a, b) => (b.activationScore || 0) - (a.activationScore || 0));
  for (const scan of qualified) {
    const engine = engineFallbackDecision(scan, preset, runningStrategyIds);
    if (engine.action !== 'activate' || !engine.strategyId) continue;
    const ea = ACTIVE_SCALPING_PRESETS.find((x) => x.id === engine.strategyId);
    return {
      corrected: true,
      decision: {
        action: 'activate',
        strategyId: engine.strategyId,
        symbol: scan.symbol.toUpperCase(),
        nextScanTrigger: decision.nextScanTrigger,
        reason:
          `${scan.symbol.toUpperCase()} skor aktivasi ${Math.round(scan.activationScore || 0)}/100 melewati ambang ${threshold} dan kategori ${EA_CATEGORY_BY_STRATEGY[engine.strategyId]} cocok rezim ${scan.regimeLabel}; ` +
          `${ea?.name || engine.strategyId} diaktifkan menunggu sinyal entry-nya sendiri (aktivasi EA bukan open posisi, harga belum di tepi range bukan alasan menahan EA). ` +
          'Penjaga tesis mengawasi; risk gate dan batas preset tetap berlaku.',
      },
    };
  }
  return { decision, corrected: false };
}

export const AUTOPILOT_ASTRA_COOLDOWN_MS = 30 * 60_000;

/**
 * Sidik jari pasar dari satu Scan Pasar: pair + rezim + kategori EA
 * cocok + arah bias. Auto scan membandingkan sidik jari baru dengan
 * sebelumnya; sama = Astra tidak dipanggil (kuota utuh), beda = Astra
 * memutuskan ulang. Skor/keyakinan tidak masuk sidik jari supaya
 * perubahan kecil indikator tidak membakar kuota.
 */
export interface AutopilotScanFingerprint {
  symbol: string;
  regime: string;
  regimeLabel: string;
  direction: string;
  suitableCategories: string[];
  key: string;
}

export function autopilotScanFingerprint(scan: AutopilotScanSummary): AutopilotScanFingerprint {
  const suitableCategories = [...new Set(scan.suitableCategories.map((c) => c.category))].sort();
  const symbol = scan.symbol.toUpperCase();
  return {
    symbol,
    regime: scan.regime,
    regimeLabel: scan.regimeLabel,
    direction: scan.direction,
    suitableCategories,
    key: [symbol, scan.regime, scan.direction, suitableCategories.join('+') || '-'].join('|'),
  };
}

/**
 * Perubahan besar yang boleh melewati jeda 30 menit: masuk rezim
 * volatil, squeeze menembus jadi tren (breakout), atau arah tren
 * berbalik penuh bullish<->bearish.
 */
export function isMajorRegimeChange(
  prev: AutopilotScanFingerprint,
  next: AutopilotScanFingerprint
): boolean {
  if (next.regime === 'VOLATIL' && prev.regime !== 'VOLATIL') return true;
  if (
    prev.regime === 'SQUEEZE_BREAKOUT_WATCH' &&
    (next.regime === 'TRENDING_BULLISH' || next.regime === 'TRENDING_BEARISH')
  ) {
    return true;
  }
  if (
    (prev.regime === 'TRENDING_BULLISH' && next.regime === 'TRENDING_BEARISH') ||
    (prev.regime === 'TRENDING_BEARISH' && next.regime === 'TRENDING_BULLISH')
  ) {
    return true;
  }
  return false;
}

export interface AutopilotQuotaPacing {
  quotaRemaining: number;
  usedToday: number;
  /** Anggaran keputusan Astra hari ini (WIB), turunan sisa/sisa hari. */
  dailyBudget: number;
  /** Cadangan momen penting di dalam anggaran harian. */
  reserve: number;
  daysLeftInMonth: number;
  allowancePerDay: number;
  /** Sisa jatah rutin hari ini (di luar cadangan). */
  routineLeftToday: number;
  /** Kuota longgar: sisa melebihi target pola/hari untuk sisa bulan. */
  loose: boolean;
  note: string;
  pattern: AutopilotPattern;
  patternLabel: string;
  targetPerDay: number;
  /** Perkiraan sisa kuota habis dalam sekian hari pada laju pola. */
  estimatedDaysLeft: number;
  topUpDecisions: number;
  topUpPriceIdr: number;
}

/**
 * Pacing kuota Astra: 120/bulan dipacing ~4/hari. Anggaran hari ini =
 * ceil(sisa kuota / sisa hari bulan WIB) dibatasi 1-6, dengan 1
 * cadangan momen penting. Rutin (scan berkala/sidik jari beda kecil)
 * hanya boleh memakai anggaran di luar cadangan; momen penting
 * (trigger berubah bermakna, rezim besar, EA hilang tanpa pengganti)
 * boleh memakai cadangan. Kuota longgar (sisa > 4 x sisa hari)
 * rutin tetap boleh. Manual Minta Keputusan tidak dipacing.
 */
export function autopilotQuotaPacing(input: {
  quotaRemaining: number;
  usedToday: number;
  nowMs?: number;
  pattern?: AutopilotPattern;
  /** Trial Advanced: sisa hari trial (bukan sisa hari bulan) dan
   *  total kuota trial, pacing menyesuaikan 30 keputusan/7 hari. */
  trialDaysLeft?: number;
  trialQuotaTotal?: number;
}): AutopilotQuotaPacing {
  const patternDef = AUTOPILOT_PATTERNS[input.pattern || 'optimal'] || AUTOPILOT_PATTERNS.optimal;
  const nowMs = input.nowMs ?? Date.now();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).formatToParts(new Date(nowMs));
  const get = (t: string) => Number(parts.find((x) => x.type === t)?.value || 0);
  const year = get('year'); const month = get('month'); const day = get('day');
  const daysInMonth = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const daysLeftInMonth = input.trialDaysLeft !== undefined
    ? Math.max(1, Math.ceil(input.trialDaysLeft))
    : Math.max(1, daysInMonth - day + 1);
  const remaining = Math.max(0, Math.floor(input.quotaRemaining));
  const allowancePerDay = remaining / daysLeftInMonth;
  const dailyBudget = remaining === 0 ? 0
    : patternDef.id === 'agresif'
      ? Math.min(patternDef.decisionsPerDay, remaining)
      : patternDef.id === 'konservatif'
        ? Math.max(1, Math.min(patternDef.decisionsPerDay, Math.ceil(allowancePerDay)))
        : Math.max(1, Math.min(AUTOPILOT_DAILY_QUOTA_MAX, Math.ceil(allowancePerDay)));
  const reserve = dailyBudget > 0 ? AUTOPILOT_DAILY_QUOTA_RESERVE : 0;
  const usedToday = Math.max(0, Math.floor(input.usedToday));
  const routineLeftToday = Math.max(0, dailyBudget - reserve - usedToday);
  const loose = remaining > patternDef.decisionsPerDay * daysLeftInMonth;
  return {
    quotaRemaining: remaining, usedToday, dailyBudget, reserve,
    daysLeftInMonth, allowancePerDay: Math.round(allowancePerDay * 100) / 100,
    routineLeftToday, loose,
    pattern: patternDef.id, patternLabel: patternDef.label,
    targetPerDay: patternDef.decisionsPerDay,
    estimatedDaysLeft: remaining === 0 ? 0 : Math.ceil(remaining / patternDef.decisionsPerDay),
    topUpDecisions: AUTOPILOT_TOPUP_DECISIONS, topUpPriceIdr: AUTOPILOT_TOPUP_PRICE_IDR,
    note: input.trialQuotaTotal !== undefined
      ? `Anggaran Astra trial hari ini ${usedToday}/${dailyBudget} terpakai (trial ${input.trialQuotaTotal} keputusan/${AUTOPILOT_TRIAL_DAYS} hari, sisa ${remaining} untuk ${daysLeftInMonth} hari trial, cadangan ${reserve} momen penting; Minta Keputusan manual tetap boleh).`
      : `Anggaran Astra hari ini ${usedToday}/${dailyBudget} terpakai (pola ${patternDef.label} target ~${patternDef.decisionsPerDay}/hari dari ${AUTOPILOT_QUOTA_PER_MONTH}/bulan, sisa ${remaining} untuk ${daysLeftInMonth} hari, perkiraan habis ~${remaining === 0 ? 0 : Math.ceil(remaining / patternDef.decisionsPerDay)} hari pada laju pola ini, cadangan ${reserve} momen penting).`,
  };
}

/** Keputusan Astra terpakai hari ini (WIB) dari catatan keputusan. */
export function autopilotQuotaUsedToday(
  decisions: Array<{ atMs: number; quotaCharged?: boolean }>,
  nowMs = Date.now()
): number {
  const dayKey = (ms: number) => new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date(ms));
  const today = dayKey(nowMs);
  return decisions.filter((d) => d.quotaCharged && dayKey(d.atMs) === today).length;
}

export type AutopilotAutoScanAction = 'call_astra' | 'skip_same' | 'skip_cooldown' | 'skip_pacing' | 'baseline';

export interface AutopilotAutoScanVerdict {
  action: AutopilotAutoScanAction;
  major: boolean;
  reason: string;
  /** Momen penting yang boleh memakai cadangan anggaran harian. */
  important?: boolean;
  pacing?: AutopilotQuotaPacing;
}

/**
 * Putusan auto scan (desain disetujui pengguna 1 Jan 2027 21.10 WIB):
 * scan engine gratis sering, Astra hanya bila sidik jari berubah.
 * - Belum ada sidik jari + belum pernah berkeputusan: panggil Astra
 *   (keputusan pertama saat autopilot dinyalakan).
 * - Belum ada sidik jari tetapi sudah pernah berkeputusan (migrasi
 *   fitur ini): catat sidik jari awal saja, jangan bakar kuota.
 * - Sidik jari sama: Astra tidak dipanggil, EA berjalan dibiarkan.
 *   Pengecualian: EA autopilot hilang dan tidak ada EA autopilot lain
 *   yang berjalan — keadaan berubah, Astra menilai pengganti.
 * - Sidik jari beda tetapi jeda 30 menit belum lewat dan bukan
 *   perubahan besar: tahan panggilan; sidik jari lama dipertahankan
 *   pemanggil supaya scan berikutnya tetap terdeteksi beda.
 */
export function decideAutoScanAction(input: {
  prev: AutopilotScanFingerprint | null;
  next: AutopilotScanFingerprint;
  lastAstraAtMs: number;
  nowMs: number;
  hasDecisions: boolean;
  eaRemoved: boolean;
  autopilotEaRunning: boolean;
  /** Pacing kuota harian; tanpa ini perilaku lama (tanpa pacing). */
  pacing?: AutopilotQuotaPacing;
  /** Pemicu scan: trigger harga/jam yang terpicu = momen penting
   *  hanya bila hasil scan berubah bermakna. */
  triggerKind?: string;
  /** Jeda antar Astra otomatis menurut pola (Agresif 15 menit). */
  cooldownMs?: number;
}): AutopilotAutoScanVerdict {
  const { prev, next } = input;
  if (!prev) {
    return input.hasDecisions
      ? {
          action: 'baseline',
          major: false,
          reason: 'Sidik jari pasar awal dicatat; Astra tidak dipanggil supaya kuota tidak terbakar untuk migrasi.',
        }
      : {
          action: 'call_astra',
          major: false,
          reason: 'Auto scan pertama: Astra dipanggil untuk keputusan awal.',
        };
  }
  const same = prev.key === next.key;
  if (same && !(input.eaRemoved && !input.autopilotEaRunning)) {
    return {
      action: 'skip_same',
      major: false,
      reason: `Hasil sama (${next.regimeLabel}${next.suitableCategories.length ? `, kategori cocok ${next.suitableCategories.join(', ')}` : ', belum ada kategori cocok'}), Astra tidak dipanggil.`,
    };
  }
  const major = isMajorRegimeChange(prev, next);
  const sinceAstra = input.nowMs - input.lastAstraAtMs;
  if (
    input.lastAstraAtMs > 0 &&
    sinceAstra < (input.cooldownMs ?? AUTOPILOT_ASTRA_COOLDOWN_MS) &&
    !major &&
    !input.eaRemoved
  ) {
    return {
      action: 'skip_cooldown',
      major,
      reason: `Hasil berubah (${prev.regimeLabel} → ${next.regimeLabel}) tetapi jeda Astra ${Math.round((input.cooldownMs ?? AUTOPILOT_ASTRA_COOLDOWN_MS) / 60_000)} menit belum lewat; panggilan ditahan, scan berikutnya menilai lagi.`,
    };
  }
  // Pacing hemat kuota: rutin tidak boleh menghabiskan cadangan
  // momen penting. Penting = perubahan rezim besar, EA hilang tanpa
  // pengganti, atau trigger harga/jam terpicu + berubah bermakna
  // (rezim/kategori/arah berubah, bukan beda kecil sidik jari).
  const meaningful =
    major ||
    prev.regime !== next.regime ||
    prev.direction !== next.direction ||
    prev.suitableCategories.join('+') !== next.suitableCategories.join('+');
  const important =
    major ||
    (input.eaRemoved && !input.autopilotEaRunning) ||
    ((input.triggerKind === 'price_trigger' || input.triggerKind === 'time_trigger') && meaningful && !same);
  if (input.pacing && !important && !input.pacing.loose && input.pacing.routineLeftToday <= 0) {
    return {
      action: 'skip_pacing',
      major,
      important,
      pacing: input.pacing,
      reason: `Hasil berubah (${prev.regimeLabel} → ${next.regimeLabel}) tetapi anggaran Astra rutin hari ini habis (${input.pacing.usedToday}/${input.pacing.dailyBudget}, cadangan ${input.pacing.reserve} disimpan untuk momen penting; sisa kuota ${input.pacing.quotaRemaining} untuk ${input.pacing.daysLeftInMonth} hari). Astra tidak dipanggil, kuota hemat; scan berikutnya menilai lagi dan momen penting tetap boleh memakai cadangan.`,
    };
  }
  return {
    action: 'call_astra',
    major,
    important,
    pacing: input.pacing,
    reason: input.eaRemoved && same
      ? 'EA autopilot hilang dan tidak ada EA autopilot berjalan; Astra dipanggil menilai pengganti.'
      : major
        ? `Perubahan besar (${prev.regimeLabel} → ${next.regimeLabel}); Astra dipanggil melewati jeda.`
        : `Hasil berubah (${prev.regimeLabel} → ${next.regimeLabel}); Astra dipanggil.`,
  };
}

/** Status auto scan tersimpan per pengguna (persisten, idempoten restart). */
export interface AutopilotAutoScanState {
  fingerprint: AutopilotScanFingerprint | null;
  lastScanAtMs: number;
  /** Kapan auto scan berikutnya (masa berlaku scan / coba lagi gagal). */
  nextScanAtMs: number;
  lastTrigger: string;
  /** Apakah scan terakhir memanggil Astra. */
  astraCalled: boolean;
  note: string;
  sourceLabel: string;
  /** Bot autopilot aktif yang diketahui scan terakhir (deteksi EA hilang). */
  knownBotIds: string[];
  /** Radar multi-pair terakhir (Tahap 4), null bila mode satu pair. */
  radar: AutopilotRadarState | null;
  /** Skor aktivasi terakhir per pair dari scan broker. */
  activationScores?: Record<string, { score: number; missing: string[]; atMs: number }>;
}

export function emptyAutoScanState(): AutopilotAutoScanState {
  return {
    fingerprint: null,
    lastScanAtMs: 0,
    nextScanAtMs: 0,
    lastTrigger: '',
    astraCalled: false,
    note: '',
    sourceLabel: '',
    knownBotIds: [],
    radar: null,
    activationScores: {},
  };
}

export interface AutopilotDecisionRecord {
  id: string;
  atMs: number;
  trigger: AutopilotTrigger;
  source: AutopilotSource;
  mode: AutopilotMode;
  decision: AutopilotDecisionInput;
  gatePass: boolean;
  gateReasons: string[];
  status: 'pending_approval' | 'executed' | 'rejected' | 'dismissed_by_user' | 'held' | 'approved_executed' | 'expired';
  executedBotId?: string;
  scanRegime?: string;
  scanSourceLabel?: string;
  quotaCharged: boolean;
  /** Skor aktivasi pair keputusan + ambang preset saat itu. */
  activationScore?: number;
  activationThreshold?: number;
  activationScoreMissing?: string[];
  pattern?: AutopilotPattern;
  allowGrid?: boolean;
  profitTargetPerPosition?: number;
}

export interface AutopilotAuditEntry {
  atMs: number;
  kind: string;
  detail: string;
}

export interface AutopilotRealBot {
  botId: string;
  strategyId: string;
  symbol: string;
  lot: number;
  deadlineMs: number;
  accountLogin: string;
  createdAtMs: number;
  /** Seri broker yang dilaporkan aplikasi (untuk hapus pending). */
  serial?: string;
  /** Lapisan GRID maks menurut pola/preset (GRID saja). */
  gridLevels?: number;
}

export interface AutopilotUserRecord {
  uid: string;
  enabled: boolean;
  mode: AutopilotMode;
  preset: AutopilotPreset;
  /** Kapan pengguna menyimpan preset sendiri lewat formulir chat.
   *  Belum ada = autopilot belum boleh dinyalakan; formulir preset
   *  (pair, lot, maks posisi, jam, kategori, deadline, batas
   *  rugi/keuntungan harian) dibuka dulu sebelum aktif. */
  presetConfiguredAtMs?: number;
  /** Preset Real TERPISAH dari preset Demo: preset demo longgar
   *  pengguna tidak pernah terbawa ke akun real. */
  realPreset: AutopilotPreset;
  realPresetConfiguredAtMs?: number;
  /** Timestamp persetujuan risiko AKUN REAL dicentang pengguna. */
  realConsentAtMs?: number;
  /** Login akun real yang disetujui pengguna untuk autopilot. */
  realAccountLogin?: string;
  /** Identitas sesi real terverifikasi terakhir (server + ID TickerAll)
   *  supaya sesi bisa di-reattach dari roster sesudah restart server
   *  tanpa password, pola yang sama dengan restore/MiraLive. */
  realServerName?: string;
  realTickerAllAccountId?: string;
  /** Bot Real yang diinginkan server (desired state): aplikasi
   *  pengguna menjalankan EA-nya di akun real terhubung. */
  realBots: AutopilotRealBot[];
  /** Auto scan Real terpisah dari Demo (sidik jari sendiri). */
  realAutoScan: AutopilotAutoScanState;
  /** Paket terakhir terverifikasi server (untuk scheduler tanpa token). */
  planId: PlanId;
  planExpiresAtMs: number | null;
  quotaMonth: string;
  quotaUsed: number;
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
  estimatedCostUsd: number;
  decisions: AutopilotDecisionRecord[];
  audit: AutopilotAuditEntry[];
  autopilotBotIds: string[];
  lastRegime: string;
  lastSessionKey: string;
  lastDecisionAtMs: number;
  /** Panggilan Astra terakhir yang memotong kuota (jeda auto scan). */
  lastAstraAtMs: number;
  autoScan: AutopilotAutoScanState;
  /** Trigger scan harga/jam titipan Astra (menunggu/terpicu/kedaluwarsa). */
  scanTriggers: AutopilotScanTrigger[];
  /** Jurnal keputusan Mira Belajar (Tahap 4), dinilai sesudah 24 jam. */
  journal: AutopilotJournalEntry[];
  /** Tesis EA Hidup per bot autopilot (penjaga tesis, 2 Jan 2027). */
  theses: AutopilotThesis[];
  /** Laporan WA mingguan Senin 08.00 WIB; master WA tetap gerbangnya. */
  weeklyReportEnabled: boolean;
  /** Bahasa tampilan pilihan pengguna; alasan Astra mengikuti ini. */
  uiLanguage?: 'id' | 'en';
  /** Trial Advanced sekali seumur akun (klaim slot bulanan). */
  trial?: AutopilotTrialState;
  /** Saldo kuota top-up keputusan Astra (tidak kedaluwarsa). */
  topupBalance?: number;
  topupHistory?: AutopilotTopupHistoryEntry[];
  /** Kunci Senin terakhir laporan mingguan diproses (idempoten). */
  lastWeeklyReportKey?: string;
  updatedAtMs: number;
}

export interface AutopilotTrialState {
  claimedAtMs: number;
  expiresAtMs: number;
  /** Bulan WIB slot yang dipakai klaim ini (YYYY-MM). */
  slotMonth: string;
  quotaUsed: number;
  endedAtMs?: number;
  endReason?: 'expired' | 'quota_exhausted' | 'plan_ended' | 'upgraded_pro';
}

export function sanitizeAutopilotTrial(raw: unknown): AutopilotTrialState | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const t = raw as Partial<AutopilotTrialState>;
  const claimedAtMs = Number(t.claimedAtMs) || 0;
  if (!claimedAtMs) return undefined;
  return {
    claimedAtMs,
    expiresAtMs: Number(t.expiresAtMs) || claimedAtMs + AUTOPILOT_TRIAL_DAYS * 24 * 3_600_000,
    slotMonth: typeof t.slotMonth === 'string' && t.slotMonth ? t.slotMonth : autopilotMonthKey(claimedAtMs),
    quotaUsed: Math.max(0, Math.min(AUTOPILOT_TRIAL_DECISIONS, Math.floor(Number(t.quotaUsed) || 0))),
    ...(Number(t.endedAtMs) ? { endedAtMs: Number(t.endedAtMs) } : {}),
    ...(t.endReason ? { endReason: t.endReason } : {}),
  };
}

export type AutopilotAccessKind = 'pro' | 'trial' | 'none';
export interface AutopilotAccess {
  kind: AutopilotAccessKind;
  /** Boleh memakai Autopilot sekarang (Pro aktif / trial berjalan). */
  active: boolean;
  trialActive: boolean;
  trialClaimed: boolean;
  trialEnded: boolean;
  quotaTotal: number;
  /** Kuota termasuk + top-up yang bisa dipakai sekarang. */
  quotaRemaining: number;
  includedRemaining: number;
  topupRemaining: number;
  trialDaysLeft: number;
}

/** Akses Autopilot: Pro aktif menang; selain itu trial Advanced yang
 *  masih berjalan (belum 7 hari, kuota trial belum habis, paket
 *  Advanced belum berakhir). Upgrade Pro di tengah trial beralih ke
 *  kuota Pro tanpa dobel (trial tidak lagi dihitung). */
export function autopilotAccess(
  record: AutopilotUserRecord,
  planId: PlanId,
  planExpired: boolean,
  nowMs = Date.now()
): AutopilotAccess {
  const trial = sanitizeAutopilotTrial(record.trial);
  const trialClaimed = Boolean(trial);
  const topupRemaining = Math.max(0, Math.floor(Number(record.topupBalance) || 0));
  if (planId === 'PRO' && !planExpired) {
    const includedRemaining = autopilotQuotaRemaining(record, nowMs);
    return {
      kind: 'pro', active: true, trialActive: false, trialClaimed,
      trialEnded: Boolean(trial?.endedAtMs),
      quotaTotal: AUTOPILOT_QUOTA_PER_MONTH,
      quotaRemaining: includedRemaining + topupRemaining,
      includedRemaining, topupRemaining,
      trialDaysLeft: 0,
    };
  }
  const trialIncluded = trial ? Math.max(0, AUTOPILOT_TRIAL_DECISIONS - trial.quotaUsed) : 0;
  // Trial yang berakhir karena kuota habis hidup lagi bila top-up
  // masuk dan masa 7 hari belum lewat; berakhir karena waktu/paket
  // tidak dihidupkan top-up (saldo tetap tersimpan untuk Pro nanti).
  const trialActive = Boolean(
    trial && planId === 'ADVANCED' && !planExpired &&
    nowMs < trial.expiresAtMs &&
    (!trial.endedAtMs || trial.endReason === 'quota_exhausted') &&
    trialIncluded + topupRemaining > 0
  );
  return {
    kind: trialActive ? 'trial' : 'none',
    active: trialActive,
    trialActive,
    trialClaimed,
    trialEnded: Boolean(trial && !trialActive),
    quotaTotal: AUTOPILOT_TRIAL_DECISIONS,
    quotaRemaining: trialIncluded + topupRemaining,
    includedRemaining: trialIncluded, topupRemaining,
    trialDaysLeft: trial ? Math.max(0, Math.ceil((trial.expiresAtMs - nowMs) / (24 * 3_600_000))) : 0,
  };
}

/** Alasan trial harus berakhir sekarang, atau null bila masih jalan.
 *  Paket berakhir hanya dinilai bila planId/expired diketahui segar. */
export function autopilotTrialEndReason(
  record: AutopilotUserRecord,
  planId: PlanId,
  planExpired: boolean,
  nowMs = Date.now()
): AutopilotTrialState['endReason'] | null {
  const trial = sanitizeAutopilotTrial(record.trial);
  if (!trial || trial.endedAtMs) return null;
  if (planId === 'PRO' && !planExpired) return 'upgraded_pro';
  if (nowMs >= trial.expiresAtMs) return 'expired';
  if (trial.quotaUsed >= AUTOPILOT_TRIAL_DECISIONS &&
      Math.max(0, Math.floor(Number(record.topupBalance) || 0)) <= 0) return 'quota_exhausted';
  if (planId !== 'ADVANCED' || planExpired) return 'plan_ended';
  return null;
}

export function emptyAutopilotRecord(uid: string, nowMs = Date.now()): AutopilotUserRecord {
  return {
    uid,
    enabled: false,
    mode: 'copilot',
    preset: { ...DEFAULT_AUTOPILOT_PRESET, categories: [...DEFAULT_AUTOPILOT_PRESET.categories], symbols: [...DEFAULT_AUTOPILOT_PRESET.symbols] },
    realPreset: { ...DEFAULT_AUTOPILOT_REAL_PRESET, categories: [...DEFAULT_AUTOPILOT_REAL_PRESET.categories], symbols: [...DEFAULT_AUTOPILOT_REAL_PRESET.symbols] },
    realBots: [],
    realAutoScan: emptyAutoScanState(),
    planId: 'BASIC',
    planExpiresAtMs: null,
    quotaMonth: autopilotMonthKey(nowMs),
    quotaUsed: 0,
    promptTokens: 0,
    cachedTokens: 0,
    completionTokens: 0,
    estimatedCostUsd: 0,
    decisions: [],
    audit: [],
    autopilotBotIds: [],
    lastRegime: '',
    lastSessionKey: '',
    lastDecisionAtMs: 0,
    lastAstraAtMs: 0,
    autoScan: emptyAutoScanState(),
    scanTriggers: [],
    journal: [],
    theses: [],
    weeklyReportEnabled: true,
    uiLanguage: 'id',
    updatedAtMs: nowMs,
  };
}

/** Reset kuota saat bulan WIB berganti. Mengembalikan true bila direset. */
export function rollAutopilotQuota(record: AutopilotUserRecord, nowMs = Date.now()): boolean {
  const month = autopilotMonthKey(nowMs);
  if (record.quotaMonth === month) return false;
  record.quotaMonth = month;
  record.quotaUsed = 0;
  record.promptTokens = 0;
  record.cachedTokens = 0;
  record.completionTokens = 0;
  record.estimatedCostUsd = 0;
  return true;
}

export function autopilotQuotaRemaining(record: AutopilotUserRecord, nowMs = Date.now()): number {
  if (record.quotaMonth !== autopilotMonthKey(nowMs)) return AUTOPILOT_QUOTA_PER_MONTH;
  return Math.max(0, AUTOPILOT_QUOTA_PER_MONTH - record.quotaUsed);
}

/** Potong satu keputusan berhasil: kuota termasuk dulu, top-up
 *  sesudahnya. Mengembalikan sumber potongan atau null bila habis. */
export function chargeAutopilotQuota(
  record: AutopilotUserRecord, kind: AutopilotAccessKind, nowMs = Date.now()
): 'included' | 'topup' | null {
  rollAutopilotQuota(record, nowMs);
  if (kind === 'trial' && record.trial) {
    if (record.trial.quotaUsed < AUTOPILOT_TRIAL_DECISIONS) {
      record.trial.quotaUsed += 1; return 'included';
    }
  } else if (record.quotaUsed < AUTOPILOT_QUOTA_PER_MONTH) {
    record.quotaUsed += 1; return 'included';
  }
  const bal = Math.max(0, Math.floor(Number(record.topupBalance) || 0));
  if (bal > 0) { record.topupBalance = bal - 1; return 'topup'; }
  return null;
}

/** Kredit top-up dari invoice lunas, idempoten per invoiceId:
 *  webhook/polling/admin yang mengulang tidak menambah dua kali. */
export function creditAutopilotTopup(
  record: AutopilotUserRecord,
  entry: AutopilotTopupHistoryEntry
): boolean {
  record.topupHistory = sanitizeAutopilotTopups(record.topupHistory);
  if (!entry.invoiceId || entry.decisions <= 0) return false;
  if (record.topupHistory.some((e) => e.invoiceId === entry.invoiceId)) return false;
  record.topupHistory.push({ ...entry });
  record.topupBalance = Math.max(0, Math.floor(Number(record.topupBalance) || 0)) + entry.decisions;
  // Trial berakhir karena kuota habis + masa 7 hari masih jalan:
  // top-up menghidupkannya lagi.
  if (record.trial?.endedAtMs && record.trial.endReason === 'quota_exhausted' &&
      entry.paidAtMs < record.trial.expiresAtMs) {
    delete record.trial.endedAtMs;
    delete record.trial.endReason;
  }
  return true;
}

/** Bot id deterministik: aktivasi ulang EA+pair yang sama tidak mendobel. */
export function autopilotBotId(strategyId: string, symbol: string): string {
  return `autopilot-${strategyId.toLowerCase()}-${symbol.toLowerCase()}`;
}

export interface SharedAstraView {
  key: string;
  atMs: number;
  decision: AutopilotDecisionInput;
  scanRegime: string;
  scanSourceLabel: string;
}

interface AutopilotStoreFile {
  schema: 1;
  users: Record<string, AutopilotUserRecord>;
  sharedViews: Record<string, SharedAstraView>;
}

/** Penyimpanan persisten di volume server yang sama dengan demoEngine. */
export class AutopilotStore {
  private filePath: string;
  private data: AutopilotStoreFile = { schema: 1, users: {}, sharedViews: {} };

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'autopilot.json');
    try {
      if (fs.existsSync(this.filePath)) {
        const parsed = JSON.parse(fs.readFileSync(this.filePath, 'utf8')) as AutopilotStoreFile;
        if (parsed && typeof parsed === 'object') {
          this.data = {
            schema: 1,
            users: parsed.users && typeof parsed.users === 'object' ? parsed.users : {},
            sharedViews:
              parsed.sharedViews && typeof parsed.sharedViews === 'object' ? parsed.sharedViews : {},
          };
        }
      }
    } catch {
      this.data = { schema: 1, users: {}, sharedViews: {} };
    }
  }

  private persist(): void {
    try {
      fs.mkdirSync(path.dirname(this.filePath), { recursive: true });
      const tmp = `${this.filePath}.tmp-${process.pid}`;
      fs.writeFileSync(tmp, JSON.stringify(this.data), { mode: 0o600 });
      fs.renameSync(tmp, this.filePath);
    } catch (err) {
      console.warn('[autopilot] simpan gagal', String(err).slice(0, 120));
    }
  }

  get(uid: string): AutopilotUserRecord {
    let record = this.data.users[uid];
    if (!record) {
      record = emptyAutopilotRecord(uid);
      this.data.users[uid] = record;
    }
    // Normalisasi catatan lama/parsial supaya tidak crash sesudah restart.
    record.preset = sanitizeAutopilotPreset(record.preset);
    record.realPreset = sanitizeAutopilotRealPreset(record.realPreset);
    record.realBots = Array.isArray(record.realBots) ? record.realBots : [];
    const ras = (record.realAutoScan && typeof record.realAutoScan === 'object'
      ? record.realAutoScan
      : {}) as Partial<AutopilotAutoScanState>;
    record.realAutoScan = {
      ...emptyAutoScanState(),
      ...ras,
      fingerprint:
        ras.fingerprint && typeof ras.fingerprint === 'object' && typeof ras.fingerprint.key === 'string'
          ? ras.fingerprint
          : null,
      knownBotIds: Array.isArray(ras.knownBotIds) ? ras.knownBotIds : [],
      radar: ras.radar && typeof ras.radar === 'object' ? ras.radar : null,
    };
    record.decisions = Array.isArray(record.decisions) ? record.decisions : [];
    record.audit = Array.isArray(record.audit) ? record.audit : [];
    record.autopilotBotIds = Array.isArray(record.autopilotBotIds) ? record.autopilotBotIds : [];
    record.lastAstraAtMs = Number(record.lastAstraAtMs) || 0;
    const as = (record.autoScan && typeof record.autoScan === 'object'
      ? record.autoScan
      : {}) as Partial<AutopilotAutoScanState>;
    record.autoScan = {
      ...emptyAutoScanState(),
      ...as,
      fingerprint:
        as.fingerprint && typeof as.fingerprint === 'object' && typeof as.fingerprint.key === 'string'
          ? as.fingerprint
          : null,
      knownBotIds: Array.isArray(as.knownBotIds) ? as.knownBotIds : [],
      radar: as.radar && typeof as.radar === 'object' ? as.radar : null,
    };
    record.scanTriggers = sanitizeScanTriggers(record.scanTriggers);
    record.journal = Array.isArray(record.journal) ? record.journal : [];
    record.theses = sanitizeAutopilotTheses(record.theses);
    record.weeklyReportEnabled = record.weeklyReportEnabled !== false;
    record.uiLanguage = record.uiLanguage === 'en' ? 'en' : 'id';
    record.trial = sanitizeAutopilotTrial(record.trial);
    record.topupBalance = Math.max(0, Math.floor(Number(record.topupBalance) || 0));
    record.topupHistory = sanitizeAutopilotTopups(record.topupHistory);
    return record;
  }

  save(record: AutopilotUserRecord): void {
    record.updatedAtMs = Date.now();
    record.decisions = record.decisions.slice(-100);
    record.audit = record.audit.slice(-200);
    record.scanTriggers = sanitizeScanTriggers(record.scanTriggers);
    record.journal = (record.journal || []).slice(-200);
    record.theses = sanitizeAutopilotTheses(record.theses);
    this.data.users[record.uid] = record;
    this.persist();
  }

  listEnabled(): AutopilotUserRecord[] {
    return Object.values(this.data.users).filter((r) => r && r.enabled);
  }

  /** Semua record (penilaian jurnal + laporan mingguan jalan walau
   *  autopilot sedang mati; keputusan lama tetap dinilai). */
  listAll(): AutopilotUserRecord[] {
    return Object.keys(this.data.users).map((uid) => this.get(uid));
  }

  getSharedView(key: string, maxAgeMs: number, nowMs = Date.now()): SharedAstraView | null {
    const view = this.data.sharedViews[key];
    if (!view || nowMs - view.atMs > maxAgeMs) return null;
    return view;
  }

  setSharedView(view: SharedAstraView): void {
    this.data.sharedViews[view.key] = view;
    // Jaga file tetap kecil: simpan 50 pandangan terakhir.
    const entries = Object.values(this.data.sharedViews).sort((a, b) => b.atMs - a.atMs).slice(0, 50);
    this.data.sharedViews = Object.fromEntries(entries.map((v) => [v.key, v]));
    this.persist();
  }

  /** Slot trial terpakai bulan WIB ini (klaim tercatat). */
  trialSlotsUsed(monthKey = autopilotMonthKey()): number {
    return Object.values(this.data.users).filter(
      (r) => sanitizeAutopilotTrial(r.trial)?.slotMonth === monthKey
    ).length;
  }

  trialSlotsRemaining(nowMs = Date.now()): number {
    return Math.max(0, AUTOPILOT_TRIAL_SLOTS_PER_MONTH - this.trialSlotsUsed(autopilotMonthKey(nowMs)));
  }

  /** Klaim trial atomik: cek sekali-seumur-akun + slot bulan ini +
   *  tulis + persist dalam satu langkah sinkron (proses server satu,
   *  tidak ada await di antaranya) sehingga dua klaim bersamaan tidak
   *  bisa sama-sama lolos melewati slot terakhir. Klaim gagal tidak
   *  mengurangi slot. */
  claimTrial(uid: string, nowMs = Date.now()):
    | { ok: true; record: AutopilotUserRecord }
    | { ok: false; code: 'already_claimed' | 'slots_full'; record: AutopilotUserRecord } {
    const record = this.get(uid);
    if (sanitizeAutopilotTrial(record.trial)) {
      return { ok: false, code: 'already_claimed', record };
    }
    if (this.trialSlotsUsed(autopilotMonthKey(nowMs)) >= AUTOPILOT_TRIAL_SLOTS_PER_MONTH) {
      return { ok: false, code: 'slots_full', record };
    }
    record.trial = {
      claimedAtMs: nowMs,
      expiresAtMs: nowMs + AUTOPILOT_TRIAL_DAYS * 24 * 3_600_000,
      slotMonth: autopilotMonthKey(nowMs),
      quotaUsed: 0,
    };
    this.save(record);
    return { ok: true, record };
  }

  /** Ringkasan trial untuk superadmin (tanpa token/biaya pelanggan). */
  adminTrialSummary(nowMs = Date.now()): {
    slotsPerMonth: number; slotsUsedThisMonth: number; slotsRemaining: number;
    trialActive: number; trialClaimedTotal: number;
  } {
    const records = Object.values(this.data.users);
    return {
      slotsPerMonth: AUTOPILOT_TRIAL_SLOTS_PER_MONTH,
      slotsUsedThisMonth: this.trialSlotsUsed(autopilotMonthKey(nowMs)),
      slotsRemaining: this.trialSlotsRemaining(nowMs),
      trialActive: records.filter((r) => {
        const t = sanitizeAutopilotTrial(r.trial);
        return Boolean(t && !t.endedAtMs && nowMs < t.expiresAtMs && t.quotaUsed < AUTOPILOT_TRIAL_DECISIONS);
      }).length,
      trialClaimedTotal: records.filter((r) => sanitizeAutopilotTrial(r.trial)).length,
    };
  }

  /** Ringkasan biaya internal, hanya untuk superadmin. */
  adminUsageSummary(): {
    users: number;
    quotaUsedThisMonth: number;
    promptTokens: number;
    cachedTokens: number;
    completionTokens: number;
    estimatedCostUsd: number;
  } {
    const month = autopilotMonthKey();
    let quotaUsedThisMonth = 0;
    let promptTokens = 0;
    let cachedTokens = 0;
    let completionTokens = 0;
    let estimatedCostUsd = 0;
    for (const r of Object.values(this.data.users)) {
      if (r.quotaMonth !== month) continue;
      quotaUsedThisMonth += r.quotaUsed || 0;
      promptTokens += r.promptTokens || 0;
      cachedTokens += r.cachedTokens || 0;
      completionTokens += r.completionTokens || 0;
      estimatedCostUsd += r.estimatedCostUsd || 0;
    }
    return {
      users: Object.keys(this.data.users).length,
      quotaUsedThisMonth,
      promptTokens,
      cachedTokens,
      completionTokens,
      estimatedCostUsd: Math.round(estimatedCostUsd * 10000) / 10000,
    };
  }
}

export function newAutopilotDecisionId(): string {
  return randomUUID();
}

/** Tool schema Astra: satu-satunya jalan Astra menyampaikan keputusan. */
export const AUTOPILOT_DECISION_TOOL = {
  type: 'function',
  function: {
    name: 'autopilot_decision',
    description:
      'Keputusan Mira Autopilot MiraTrade. Pilih satu tindakan saja. Preset pengguna terkunci dan risk gate server adalah otoritas akhir.',
    parameters: {
      type: 'object',
      additionalProperties: false,
      required: ['action', 'symbol', 'reason'],
      properties: {
        action: { type: 'string', enum: ['activate', 'deactivate', 'hold', 'delete_pending'] },
        strategyId: {
          type: 'string',
          enum: ACTIVE_SCALPING_PRESETS.filter((p) => !p.forwardTestOnly).map((p) => p.id),
          description: 'Wajib untuk activate/deactivate. Hanya EA katalog aktif.',
        },
        symbol: { type: 'string', enum: [...AUTOPILOT_SYMBOLS] },
        deadlineMs: {
          type: 'number',
          description: 'Epoch ms deadline bot, opsional, tidak melebihi batas preset.',
        },
        reason: {
          type: 'string',
          description:
            'Alasan bahasa Indonesia awam 1-3 kalimat: rezim, posisi harga/indikator, kategori EA, risiko/pagar preset mode aktif saja. Mode Otomatis wajib menyebut pair terpilih dan kenapa pair centang lain dilewati secara ringkas. Tanpa janji profit, tanpa menyinggung mode akun lain, tanpa feed umum lama, tanpa frasa basi kabur.',
        },
        nextScanTrigger: {
          type: 'object',
          additionalProperties: false,
          required: ['kind', 'symbol', 'reason'],
          description:
            'Opsional: titipan scan berikutnya. kind price = scan lagi saat harga menyentuh level asli S/R/Fibonacci/trendline dari daftar level di pesan (level persis, jarak >=0,15% dari harga sekarang); kind time = scan lagi pada atMs. Server memantau quote broker tiap menit tanpa memanggilmu; terpicu = auto scan langsung.',
          properties: {
            kind: { type: 'string', enum: ['price', 'time'] },
            symbol: { type: 'string', enum: [...AUTOPILOT_SYMBOLS] },
            level: { type: 'number', description: 'Level asli untuk kind price.' },
            direction: { type: 'string', enum: ['from_above', 'from_below'] },
            atMs: { type: 'number', description: 'Epoch ms untuk kind time, dalam 24 jam.' },
            validHours: { type: 'number', description: 'Masa berlaku trigger harga, 1-24 jam.' },
            reason: { type: 'string', description: 'Alasan singkat menunggu level/jam itu.' },
          },
        },
      },
    },
  },
} as const;

export function buildAutopilotSystemPrompt(
  mode: AutopilotMode = 'demo',
  pairMode: AutopilotPairMode = 'manual',
  language: 'id' | 'en' = 'id'
): string {
  const eaList = ACTIVE_SCALPING_PRESETS.filter((p) => !p.forwardTestOnly).map(
    (p) => `${p.id} (${p.name}, kategori ${EA_CATEGORY_BY_STRATEGY[p.id]}, risiko ${p.riskLabel})`
  ).join('; ');
  return [
    mode === 'real'
      ? 'Kamu Mira, autopilot MiraTrade khusus paket Pro, mode Autopilot Real preset kecil di AKUN REAL pengguna.'
      : 'Kamu Mira, autopilot MiraTrade khusus paket Pro, tahap Co-pilot + Autopilot Demo.',
    mode === 'real'
      ? 'Kamu HANYA memilih satu tindakan untuk AKUN REAL lewat tool autopilot_decision. Lot preset pilihan pengguna (0,01-0,10) dan maksimal posisi terbuka bersamaan sesuai preset gabungan manual+bot; lot efektif pair crypto boleh di atas 0,01 mengikuti volume minimum broker HANYA bila konteks menyatakan spek LOLOS dan risiko rupiahnya masuk batas rugi preset — jangan menolak pair hanya karena lot efektif > 0,01. Uang asli bisa rugi; pagar preset + risk gate yang menjaga, bukan menahan aktivasi yang sudah lolos skor.'
      : 'Kamu HANYA memilih satu tindakan untuk akun DEMO MiraTrade lewat tool autopilot_decision.',
    'Preset pengguna terkunci: kamu tidak bisa mengubah pair, lot, jam, kategori, atau deadline melebihi preset, tidak bisa withdraw, dan tidak bisa mematikan penjaga Maksimal Loss/Profit.',
    'Batas rugi dan batas keuntungan harian preset tercantum eksplisit di pesan pengguna (nominal mata uang akun); pakai angka itu apa adanya dan JANGAN menyatakan batas belum tercantum bila angkanya ada.',
    'Risk gate server deterministik adalah otoritas akhir; usulan yang melanggar preset akan ditolak.',
    'Pilih EA hanya dari katalog aktif ini: ' + eaList + '.',
    'Range Rejection Sideways backtest awalnya negatif; jangan jadikan pilihan utama.',
    'Mira GRID Micro Scalping hanya boleh dipilih bila konteks preset menyatakan GRID diizinkan pengguna DAN rezim pair sideways/range; selain itu jangan memilihnya.',
    'AKTIVASI EA BUKAN OPEN POSISI: EA yang diaktifkan menunggu sinyal entry/pending-nya sendiri. Skor pair mencapai ambang + kategori cocok rezim = WAJIB aktifkan EA kategori itu di pair tersebut; harga di tengah range, belum di tepi, atau belum konfirmasi entry BUKAN alasan hold.',
    'Hold HANYA bila semua pair skor di bawah ambang, kategori cocok kosong/tidak cocok rezim, spek/risiko melewati preset, jam/sesi tidak jalan, posisi maks tercapai, atau candle tidak terbaca. Crypto jalan 24/7: candle tertinggal sebut candle broker tertinggal berumur menit, JANGAN sebut pasar tutup.',
    'Skor aktivasi deterministik tiap pair (0-100) dan ambang preset tercantum di konteks: jangan aktifkan EA di pair berskor di bawah ambang; bila semua di bawah ambang pilih hold dan sebut skor tertinggi + kurangnya apa dengan angka.',
    'Kamu boleh menitipkan nextScanTrigger (scan lagi saat harga menyentuh level asli S/R/Fibonacci/trendline dari daftar level, atau pada jam tertentu dalam 24 jam) supaya Mira menunggu momen yang tepat seperti trader, bukan hanya jadwal 1 jam. Level karangan di luar daftar akan ditolak server.',
    ...(pairMode === 'auto'
      ? [
          'Mode Otomatis: nilai SEMUA pair tercentang pengguna yang diringkas di pesan, bukan hanya pair terbaik menurut engine. Kamu boleh memilih EA di pair centang mana pun yang speknya lolos, dan hanya boleh hold sesudah menilai semuanya. Alasan wajib menyebut pair terpilih dan kenapa pair lain dilewati secara ringkas.',
        ]
      : []),
    language === 'en'
      ? 'Write the reason in plain English, honestly, with no profit/winrate promise, and never call the scan score a win probability. This overrides any Indonesian wording in the tool description.'
      : 'Alasan bahasa Indonesia awam, jujur, tanpa janji profit/winrate, tanpa menyebut skor scan sebagai peluang menang.',
    'Alasan 1-3 kalimat ringkas dan HANYA soal pasar + pagar preset mode ini: sebut rezim, posisi harga/indikator, kategori EA yang cocok atau tidak cocok, dan risikonya.',
    mode === 'real'
      ? 'Mode ini AKUN REAL: JANGAN menyebut demo, uji demo, akun demo, trial, atau konfirmasi uji apa pun di alasan — itu bukan bagian keputusan ini.'
      : 'Mode ini akun DEMO: JANGAN menyebut akun real atau uang asli di alasan — itu bukan bagian keputusan ini.',
    'Jangan menyebut feed umum di luar broker; data keputusan adalah candle broker Exness via TickerAll.',
    'Jangan menulis frasa kabur seperti "waktu pembaruan data belum jelas". Candle broker segar tidak perlu disinggung; bila data memang basi, sebut umur candle apa adanya (mis. candle terakhir 35 menit lalu).',
  ].join('\n');
}

/** Posisi terbuka untuk pemantau target profit per posisi. */
export interface AutopilotTargetPosition {
  id: string;
  /** Kunci bot pemilik posisi (botId demo / seri broker Real). */
  botKey: string;
  symbol?: string;
  unrealizedProfit: number;
}
export interface AutopilotProfitTargetHit {
  botKey: string;
  positionIds: string[];
  floating: number;
  isGrid: boolean;
}
/**
 * Target profit per open posisi (preset pengguna, mis. Rp13.000):
 * posisi EA biasa dinilai satu per satu; posisi GRID satu bot
 * dihitung satu keranjang total. Hanya botKey autopilot yang
 * dinilai — posisi manual/bot lain tidak pernah masuk daftar ini
 * karena pemanggil hanya mengirim posisi bot autopilot, dan helper
 * ini menolak botKey di luar daftar autopilotBotKeys.
 */
export function evaluateAutopilotProfitTargets(input: {
  positions: AutopilotTargetPosition[];
  target: number;
  autopilotBotKeys: string[];
  gridBotKeys?: string[];
}): AutopilotProfitTargetHit[] {
  const target = Number(input.target) || 0;
  if (target <= 0) return [];
  const allowed = new Set(input.autopilotBotKeys);
  const grid = new Set(input.gridBotKeys || []);
  const hits: AutopilotProfitTargetHit[] = [];
  const byBot = new Map<string, AutopilotTargetPosition[]>();
  for (const pos of input.positions) {
    if (!allowed.has(pos.botKey)) continue;
    if (grid.has(pos.botKey)) {
      byBot.set(pos.botKey, [...(byBot.get(pos.botKey) || []), pos]);
    } else if (Number(pos.unrealizedProfit) >= target) {
      hits.push({ botKey: pos.botKey, positionIds: [pos.id], floating: Number(pos.unrealizedProfit), isGrid: false });
    }
  }
  for (const [botKey, list] of byBot) {
    const floating = list.reduce((sum, x) => sum + Number(x.unrealizedProfit || 0), 0);
    if (floating >= target) {
      hits.push({ botKey, positionIds: list.map((x) => x.id), floating: Number(floating.toFixed(2)), isGrid: true });
    }
  }
  return hits;
}

/**
 * View Mira Autopilot untuk segmen LIVE @miratrading.id (disetujui
 * pengguna 1 Jan 2027 21.35 WIB). Hanya data akun superadmin yang
 * dipanggil pemanggil (live-feed token), tersanitasi: tanpa uid, login
 * akun, preset rinci, token/biaya, atau data keuangan baru. Label
 * Demo/Real jujur mengikuti mode aktif.
 */
export interface AutopilotLiveRunningBot {
  name: string;
  symbol: string;
  strategyId: string | null;
  activeUntilMs: number | null;
}

export function buildAutopilotLiveView(
  record: AutopilotUserRecord,
  runningBots: AutopilotLiveRunningBot[],
  nowMs = Date.now()
) {
  const preset = sanitizeAutopilotPreset(record.mode === 'real' ? record.realPreset : record.preset);
  const scan = record.mode === 'real' ? record.realAutoScan : record.autoScan;
  const note = String(scan.note || '');
  const fingerprintVerdict = scan.astraCalled
    ? 'beda'
    : /hasil sama/i.test(note)
      ? 'sama'
      : /hasil berubah/i.test(note)
        ? 'beda_jeda'
        : /awal dicatat/i.test(note)
          ? 'baseline'
          : /gagal/i.test(note)
            ? 'gagal'
            : null;
  const last = record.decisions.length
    ? record.decisions[record.decisions.length - 1]
    : null;
  return {
    methodName: 'Mira Insting Hidup',
    methodTagline: 'Mira memilih, EA menunggu, tesis menjaga.',
    enabled: Boolean(record.enabled),
    mode: record.mode,
    accountLabel: record.mode === 'real' ? 'AKUN REAL' : 'AKUN DEMO',
    symbol: preset.symbol,
    pairMode: preset.pairMode,
    symbols: autopilotPresetSymbols(preset),
    quotaRemaining: autopilotQuotaRemaining(record, nowMs),
    quotaTotal: AUTOPILOT_QUOTA_PER_MONTH,
    quotaPacing: autopilotQuotaPacing({
      quotaRemaining: autopilotQuotaRemaining(record, nowMs),
      usedToday: autopilotQuotaUsedToday(record.decisions, nowMs),
      nowMs,
      pattern: preset.pattern,
    }),
    pattern: preset.pattern || 'optimal',
    patternLabel: autopilotPatternDef(preset).label,
    allowGrid: Boolean(preset.allowGrid),
    profitTargetPerPosition: preset.profitTargetPerPosition || 0,
    maxLot: preset.maxLot,
    maxPositions: preset.maxPositions, // posisi terbuka bersamaan, bukan per hari
    activationThreshold: autopilotEffectiveScoreThreshold(preset),
    activationScores: Object.entries(scan.activationScores || {})
      .filter(([symbol]) => !isDisabledCryptoSymbol(symbol))
      .map(([symbol, v]) => ({ symbol, score: v.score, missing: v.missing, atMs: v.atMs }))
      .sort((a, b) => b.score - a.score)
      .slice(0, 11),
    autoScan: {
      lastScanAtMs: scan.lastScanAtMs || null,
      nextScanAtMs: scan.nextScanAtMs || null,
      lastTrigger: scan.lastTrigger || null,
      astraCalled: Boolean(scan.astraCalled),
      fingerprintVerdict,
      note: note ? note.slice(0, 400) : null,
      regime: scan.fingerprint?.regime || null,
      regimeLabel: scan.fingerprint?.regimeLabel || null,
      direction: scan.fingerprint?.direction || null,
      suitableCategories: scan.fingerprint?.suitableCategories || [],
      symbol: scan.fingerprint?.symbol || null,
      sourceLabel: scan.sourceLabel || null,
    },
    scanTriggers: sanitizeScanTriggers(record.scanTriggers)
      .filter((t) => t.mode === record.mode && (t.status === 'waiting' || t.status === 'triggered'))
      .slice(-4)
      .map((t) => ({
        kind: t.kind,
        symbol: t.symbol,
        level: t.level ?? null,
        direction: t.direction ?? null,
        atMs: t.atMs ?? null,
        status: t.status,
        reason: t.reason.slice(0, 200),
        levelLabel: t.levelLabel ?? null,
        expiresAtMs: t.expiresAtMs,
        triggeredAtMs: t.triggeredAtMs ?? null,
        text: autopilotTriggerText(t),
      })),
    runningBots: runningBots.slice(0, 4).map((b) => ({
      name: String(b.name || '').slice(0, 80),
      symbol: String(b.symbol || '').toUpperCase().slice(0, 12),
      strategyId: b.strategyId || null,
      activeUntilMs: b.activeUntilMs || null,
    })),
    eaHidup: buildThesisPanelView(
      sanitizeAutopilotTheses(record.theses).filter((t) => t.mode === record.mode),
      nowMs
    ),
    lastDecision: last
      ? {
          atMs: last.atMs,
          mode: last.mode,
          source: last.source,
          action: last.decision.action,
          strategyId: last.decision.strategyId || null,
          symbol: last.decision.symbol,
          reason: String(last.decision.reason || '').slice(0, 400),
          gatePass: Boolean(last.gatePass),
          gateReasons: (last.gateReasons || []).slice(0, 4).map((r) => String(r).slice(0, 200)),
          status: last.status,
          scanRegime: last.scanRegime || null,
          activationScore: last.activationScore ?? null,
          activationThreshold: last.activationThreshold ?? null,
          pattern: last.pattern ?? null,
          allowGrid: last.allowGrid ?? null,
          profitTargetPerPosition: last.profitTargetPerPosition ?? null,
        }
      : null,
    serverTime: nowMs,
  };
}
