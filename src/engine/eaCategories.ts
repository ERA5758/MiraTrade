// ---------------------------------------------------------------------------
// Kategori EA scalping (31 Des 2026, permintaan pengguna: menu kategori
// breakout / sideways / reversal / penerusan).
//
// Satu EA = satu kategori utama sesuai cara entry-nya, bukan janji hasil:
// - BREAKOUT: entry mengikuti penembusan level/range.
// - SIDEWAYS: entry di dalam range saat pasar mendatar (termasuk reversion
//   ke nilai tengah dan grid micro), mati/berbahaya saat tren kuat.
// - REVERSAL: entry melawan gerakan yang sudah ekstrem, mencari kelelahan.
// - PENERUSAN: entry searah tren yang sudah terbentuk (pullback/momentum).
//
// Modul terpisah dari scalping.ts supaya katalog akhir tetap konsisten
// walau ada EA yang ditambah/dinonaktifkan: EA baru wajib diberi kategori
// di EA_CATEGORY_BY_STRATEGY, EA nonaktif tetap punya label untuk bot lama.
// ---------------------------------------------------------------------------

import type { ScalpingStrategyId } from '../types/trading.ts';

export type EaCategoryId = 'BREAKOUT' | 'SIDEWAYS' | 'REVERSAL' | 'PENERUSAN';

export interface EaCategory {
  id: EaCategoryId;
  label: string;
  labelEn: string;
  /** Kapan kategori ini cocok dipakai (apa adanya, bukan janji hasil). */
  suitableWhen: string;
  suitableWhenEn: string;
  /** Kelemahan utama kategori ini. */
  weakness: string;
  weaknessEn: string;
}

export const EA_CATEGORIES: EaCategory[] = [
  {
    id: 'BREAKOUT',
    label: 'Breakout',
    labelEn: 'Breakout',
    suitableWhen:
      'Cocok saat pasar tenang lalu mulai bergerak: entry mengikuti harga yang menembus level/range, terutama awal sesi London dan New York.',
    suitableWhenEn:
      'Fits when a quiet market starts moving: entries follow price breaking a level/range, mainly at the London and New York opens.',
    weakness: 'Breakout palsu cukup sering; harga menembus lalu berbalik.',
    weaknessEn: 'False breakouts are common; price breaks out then reverses.',
  },
  {
    id: 'SIDEWAYS',
    label: 'Sideways',
    labelEn: 'Sideways',
    suitableWhen:
      'Cocok saat harga mendatar di dalam range yang jelas, misalnya sesi Asia: beli dekat batas bawah, jual dekat batas atas, atau kembali ke nilai tengah.',
    suitableWhenEn:
      'Fits when price moves sideways inside a clear range, e.g. the Asia session: buy near the bottom, sell near the top, or revert to the middle.',
    weakness: 'Satu breakout/tren kuat bisa menghapus beberapa kemenangan kecil.',
    weaknessEn: 'One strong breakout/trend can erase several small wins.',
  },
  {
    id: 'REVERSAL',
    label: 'Reversal',
    labelEn: 'Reversal',
    suitableWhen:
      'Cocok saat harga bergerak terlalu cepat sampai ekstrem dan mulai kelelahan: entry pendek melawan arah gerakan terakhir.',
    suitableWhenEn:
      'Fits when price has moved too fast to an extreme and starts tiring: short entries against the latest move.',
    weakness: 'Paling agresif; melawan momentum bisa terus berlanjut.',
    weaknessEn: 'The most aggressive; momentum can keep going against the entry.',
  },
  {
    id: 'PENERUSAN',
    label: 'Penerusan Tren',
    labelEn: 'Trend Continuation',
    suitableWhen:
      'Cocok saat tren sudah terbentuk jelas di sesi London/New York: menunggu harga mundur sebentar (pullback) atau momentum berlanjut, lalu entry searah tren.',
    suitableWhenEn:
      'Fits when a clear trend is already formed in the London/New York sessions: wait for a pullback or continuing momentum, then enter with the trend.',
    weakness: 'Sering salah sinyal saat pasar sideways karena indikator tren bolak-balik.',
    weaknessEn: 'Frequent false signals in sideways markets as trend indicators whipsaw.',
  },
];

export const EA_CATEGORY_BY_STRATEGY: Record<ScalpingStrategyId, EaCategoryId> = {
  // Penerusan tren: pullback/momentum searah tren yang sudah terbentuk.
  EMA_PULLBACK: 'PENERUSAN',
  SUPERTREND_MOMENTUM: 'PENERUSAN',
  ICHIMOKU_KUMO: 'PENERUSAN',
  MACD_ZERO: 'PENERUSAN',
  KELTNER_PULLBACK: 'PENERUSAN',
  // Breakout: penembusan band/range/sesi.
  BOLLINGER_SQUEEZE: 'BREAKOUT',
  DONCHIAN_BREAKOUT: 'BREAKOUT',
  LONDON_BREAKOUT: 'BREAKOUT',
  NY_OPENING_RANGE: 'BREAKOUT',
  GOLD_BREAKOUT_SR: 'BREAKOUT',
  GOLD_SINGLE_SCALPER: 'BREAKOUT',
  // Sideways: reversion/range/grid saat pasar mendatar (ADX rendah).
  VWAP_REVERSION: 'SIDEWAYS',
  RANGE_STOCHASTIC: 'SIDEWAYS',
  GRID_MICRO: 'SIDEWAYS',
  RANGE_REJECTION_SIDEWAYS: 'SIDEWAYS',
  NIGHT_SCALPER: 'SIDEWAYS',
  // Reversal: melawan gerakan ekstrem yang kelelahan.
  CCI_EXTREME: 'REVERSAL',
};

export function eaCategoryOf(strategyId: unknown): EaCategory | null {
  if (typeof strategyId !== 'string') return null;
  const id = EA_CATEGORY_BY_STRATEGY[strategyId as ScalpingStrategyId];
  if (!id) return null;
  return EA_CATEGORIES.find((c) => c.id === id) || null;
}

export function eaCategoryLabel(strategyId: unknown, language: 'id' | 'en' = 'id'): string {
  const category = eaCategoryOf(strategyId);
  if (!category) return language === 'id' ? 'Tanpa kategori' : 'Uncategorized';
  return language === 'id' ? category.label : category.labelEn;
}

/** Jumlah EA per kategori dari daftar preset yang diberikan (mis. katalog aktif). */
export function countEaByCategory<T extends { id: ScalpingStrategyId }>(
  presets: readonly T[],
): Record<EaCategoryId, number> {
  const counts: Record<EaCategoryId, number> = {
    BREAKOUT: 0,
    SIDEWAYS: 0,
    REVERSAL: 0,
    PENERUSAN: 0,
  };
  for (const preset of presets) {
    const category = EA_CATEGORY_BY_STRATEGY[preset.id];
    if (category) counts[category] += 1;
  }
  return counts;
}

/** Saring preset menurut kategori; 'ALL' mengembalikan semua apa adanya. */
export function filterEaByCategory<T extends { id: ScalpingStrategyId }>(
  presets: readonly T[],
  category: EaCategoryId | 'ALL',
): T[] {
  if (category === 'ALL') return [...presets];
  return presets.filter((preset) => EA_CATEGORY_BY_STRATEGY[preset.id] === category);
}

/**
 * Label jenis bot untuk kartu bot: bot EA preset (scalpingStrategyId
 * dikenal) dilabeli kategori EA-nya (Sideways/Breakout/Reversal/
 * Penerusan Tren), bukan botType mentah. Kasus 1 Jan 2027: bot Range
 * Rejection ber-botType GRID tampil "GRID" padahal kategorinya
 * Sideways; bot VWAP tampil "SCALPING". Bot GRID/CUSTOM tanpa preset
 * tetap dilabeli botType apa adanya.
 */
export function eaBotTypeLabel(
  cfg: { botType?: string; scalpingStrategyId?: unknown },
  language: 'id' | 'en' = 'id',
): string {
  const category = eaCategoryOf(cfg?.scalpingStrategyId);
  if (category) return language === 'id' ? category.label : category.labelEn;
  return String(cfg?.botType || '');
}
