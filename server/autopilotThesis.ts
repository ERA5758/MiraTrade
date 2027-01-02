// ---------------------------------------------------------------------------
// EA Hidup / Penjaga Tesis Mira Autopilot (ide pengguna 2 Jan 2027:
// "EA sideways jalan dan memasang TP dan SL, tapi begitu ada momentum
// atau pola yang berubah mau breakout, EA itu memutuskan untuk close
// posisi meskipun belum TP atau SL").
//
// EA biasa buta: pasang TP/SL lalu menunggu. EA hidup tahu ALASAN dia
// masuk (tesis: kategori, rezim, range/S/R/Fibonacci, skor, arah,
// target, pola) dan penjaga tesis engine server memeriksa alasan itu
// tiap candle M5 tertutup dari candle broker Exness via TickerAll
// H1/M15/M5. Gratis, tanpa kuota Astra; Astra hanya dipanggil memilih
// EA pengganti sesudah tesis gugur, sesuai pacing/pola/kuota/risk gate.
//
// Anti-noise: tesis hanya GUGUR dengan DUA konfirmasi sekaligus
// (mis. sideways: candle M5 TUTUP di luar range + rezim/skor berubah).
// Sumbu candle yang menembus lalu kembali ke dalam range hanya
// membuat tesis MELEMAH, tidak menutup posisi. Bot lama tanpa tesis
// tercatat tidak pernah ditutup buta oleh modul ini.
// ---------------------------------------------------------------------------

import { EA_CATEGORY_BY_STRATEGY, type EaCategoryId } from '../src/engine/eaCategories.ts';
import { scalpingPreset } from '../src/engine/scalping.ts';
import type {
  AutopilotMode,
  AutopilotPattern,
  AutopilotPreset,
  AutopilotScanLevel,
  AutopilotScanSummary,
} from './autopilot.ts';
const AUTOPILOT_GRID_STRATEGY_ID = 'GRID_MICRO';

/** Interval pemeriksa penjaga tesis; penilaian hanya saat candle M5
 *  tertutup baru (lastCandleTime berubah), bukan tiap interval. */
export const AUTOPILOT_THESIS_CHECK_MS = 60_000;
/** Skor tesis turun sekian dari skor masuk = satu konfirmasi gugur. */
export const AUTOPILOT_THESIS_SCORE_DROP = 25;
/** Floating mencapai sekian persen target per posisi = kunci impas
 *  server dipasang (floating jatuh kembali ke <=0, posisi bot ditutup
 *  supaya untung tidak berubah jadi rugi besar; hasil bisa sedikit
 *  di bawah impas karena spread/gerak, dicatat apa adanya). */
export const AUTOPILOT_THESIS_BREAKEVEN_ARM_PCT = 50;

export type AutopilotThesisStatus = 'berlaku' | 'melemah' | 'gugur' | 'selesai';

export interface AutopilotThesis {
  botId: string;
  mode: AutopilotMode;
  strategyId: string;
  eaName: string;
  category: EaCategoryId;
  symbol: string;
  /** Bias arah saat aktivasi dari scan (BULLISH/BEARISH/NETRAL). */
  direction: string;
  regime: string;
  regimeLabel: string;
  /** Skor aktivasi saat masuk + ambang pola/preset saat itu. */
  score: number;
  threshold: number;
  pattern: AutopilotPattern;
  patternLabel: string;
  /** Target profit per open posisi preset saat aktivasi (0 = mati). */
  profitTargetPerPosition: number;
  priceAtActivation: number | null;
  support: number | null;
  resistance: number | null;
  levels: AutopilotScanLevel[];
  createdAtMs: number;
  deadlineMs: number;
  status: AutopilotThesisStatus;
  statusNote: string;
  /** Skor tesis terakhir dari scan broker (bukan peluang menang). */
  lastScore: number;
  lastRegime: string;
  lastRegimeLabel: string;
  lastPrice: number | null;
  lastCheckedAtMs: number;
  /** Epoch detik candle M5 tertutup terakhir yang sudah dinilai. */
  lastM5CloseTime: number;
  /** Close M5 terakhir untuk chart mini panel (data broker asli). */
  closes: number[];
  floating: number | null;
  currency: string | null;
  openPositions: number;
  breakevenArmedAtMs?: number;
  closedAtMs?: number;
  closeReason?: string;
  /** True bila tesis dicatat dari scan pertama sesudah fitur live
   *  (bot lama), bukan alasan masuk aslinya — label jujur di panel. */
  backfilled?: boolean;
}

const CATEGORY_LABEL: Record<EaCategoryId, string> = {
  BREAKOUT: 'Breakout',
  SIDEWAYS: 'Sideways',
  REVERSAL: 'Reversal',
  PENERUSAN: 'Penerusan Tren',
};

function num(v: unknown): number | null {
  const n = Number(v);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** Range tesis dari level asli scan: support terdekat di bawah harga
 *  dan resistance terdekat di atas harga (M5/M15 didahulukan). */
export function thesisRangeFromLevels(
  levels: AutopilotScanLevel[] | undefined,
  price: number | null
): { support: number | null; resistance: number | null } {
  const list = (levels || []).filter((l) => Number.isFinite(l.price) && l.price > 0);
  if (!list.length) return { support: null, resistance: null };
  const rank = (l: AutopilotScanLevel) =>
    (l.kind === 'support' || l.kind === 'resistance' ? 0 : l.kind === 'swing' ? 1 : 2) +
    (l.timeframe === 'M5' ? 0 : l.timeframe === 'M15' ? 0.1 : 0.2);
  const supports = list
    .filter((l) => l.kind === 'support' || l.kind === 'swing')
    .filter((l) => price === null || l.price < price)
    .sort((a, b) => rank(a) - rank(b) || b.price - a.price);
  const resistances = list
    .filter((l) => l.kind === 'resistance' || l.kind === 'swing')
    .filter((l) => price === null || l.price > price)
    .sort((a, b) => rank(a) - rank(b) || a.price - b.price);
  return {
    support: supports[0]?.price ?? null,
    resistance: resistances[0]?.price ?? null,
  };
}

/** Bangun tesis persisten saat EA autopilot diaktifkan. */
export function buildAutopilotThesis(input: {
  botId: string;
  mode: AutopilotMode;
  strategyId: string;
  symbol: string;
  preset: AutopilotPreset;
  /** Ambang + label pola efektif dari pemanggil (hindari impor melingkar). */
  threshold: number;
  patternLabel: string;
  scan?: (AutopilotScanSummary & { price?: number; lastCandleTime?: number; closes?: number[] }) | null;
  deadlineMs: number;
  nowMs?: number;
  backfilled?: boolean;
}): AutopilotThesis {
  const nowMs = input.nowMs ?? Date.now();
  const scan = input.scan || null;
  const category = EA_CATEGORY_BY_STRATEGY[input.strategyId as never] || 'SIDEWAYS';
  const price = num(scan?.price);
  const range = thesisRangeFromLevels(scan?.levels, price);
  const score = Math.round(scan?.activationScore ?? 0);
  return {
    botId: input.botId,
    mode: input.mode,
    strategyId: input.strategyId,
    eaName: scalpingPreset(input.strategyId as never).name,
    category,
    symbol: input.symbol.toUpperCase(),
    direction: scan?.direction || 'NETRAL',
    regime: scan?.regime || '',
    regimeLabel: scan?.regimeLabel || 'rezim belum terbaca',
    score,
    threshold: input.threshold,
    pattern: input.preset.pattern,
    patternLabel: input.patternLabel,
    profitTargetPerPosition: input.preset.profitTargetPerPosition || 0,
    priceAtActivation: price,
    support: range.support,
    resistance: range.resistance,
    levels: (scan?.levels || []).slice(0, 16),
    createdAtMs: nowMs,
    deadlineMs: input.deadlineMs,
    status: 'berlaku',
    statusNote: input.backfilled
      ? 'Tesis dicatat dari scan pertama sesudah EA Hidup live (bot lama); penjaga menilai perubahan sesudah ini.'
      : `Tesis masuk: ${CATEGORY_LABEL[category]} di rezim ${scan?.regimeLabel || 'belum terbaca'}, skor aktivasi ${score}/100.`,
    lastScore: score,
    lastRegime: scan?.regime || '',
    lastRegimeLabel: scan?.regimeLabel || 'rezim belum terbaca',
    lastPrice: price,
    lastCheckedAtMs: nowMs,
    lastM5CloseTime: Number(scan?.lastCandleTime) || 0,
    closes: (scan?.closes || []).filter((c) => Number.isFinite(c) && c > 0).slice(-40),
    floating: null,
    currency: null,
    openPositions: 0,
    ...(input.backfilled ? { backfilled: true } : {}),
  };
}

export function sanitizeAutopilotTheses(raw: unknown): AutopilotThesis[] {
  if (!Array.isArray(raw)) return [];
  const out: AutopilotThesis[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const t = item as Record<string, unknown>;
    if (!t.botId || !t.strategyId || !t.symbol) continue;
    const status = ['berlaku', 'melemah', 'gugur', 'selesai'].includes(String(t.status))
      ? (t.status as AutopilotThesisStatus)
      : 'berlaku';
    out.push({
      botId: String(t.botId),
      mode: t.mode === 'real' ? 'real' : t.mode === 'copilot' ? 'copilot' : 'demo',
      strategyId: String(t.strategyId),
      eaName: String(t.eaName || t.strategyId),
      category: (['BREAKOUT', 'SIDEWAYS', 'REVERSAL', 'PENERUSAN'].includes(String(t.category))
        ? t.category
        : EA_CATEGORY_BY_STRATEGY[t.strategyId as never] || 'SIDEWAYS') as EaCategoryId,
      symbol: String(t.symbol).toUpperCase(),
      direction: String(t.direction || 'NETRAL'),
      regime: String(t.regime || ''),
      regimeLabel: String(t.regimeLabel || ''),
      score: Number(t.score) || 0,
      threshold: Number(t.threshold) || 70,
      pattern: (['konservatif', 'optimal', 'agresif'].includes(String(t.pattern))
        ? t.pattern
        : 'optimal') as AutopilotPattern,
      patternLabel: String(t.patternLabel || 'Optimal'),
      profitTargetPerPosition: Number(t.profitTargetPerPosition) || 0,
      priceAtActivation: num(t.priceAtActivation),
      support: num(t.support),
      resistance: num(t.resistance),
      levels: Array.isArray(t.levels) ? (t.levels as AutopilotScanLevel[]).slice(0, 16) : [],
      createdAtMs: Number(t.createdAtMs) || Date.now(),
      deadlineMs: Number(t.deadlineMs) || 0,
      status,
      statusNote: String(t.statusNote || ''),
      lastScore: Number(t.lastScore) || 0,
      lastRegime: String(t.lastRegime || ''),
      lastRegimeLabel: String(t.lastRegimeLabel || ''),
      lastPrice: num(t.lastPrice),
      lastCheckedAtMs: Number(t.lastCheckedAtMs) || 0,
      lastM5CloseTime: Number(t.lastM5CloseTime) || 0,
      closes: Array.isArray(t.closes)
        ? (t.closes as number[]).filter((c) => Number.isFinite(c) && c > 0).slice(-40)
        : [],
      floating: t.floating === null || t.floating === undefined ? null : Number(t.floating),
      currency: t.currency ? String(t.currency) : null,
      openPositions: Number(t.openPositions) || 0,
      breakevenArmedAtMs: Number(t.breakevenArmedAtMs) || undefined,
      closedAtMs: Number(t.closedAtMs) || undefined,
      closeReason: t.closeReason ? String(t.closeReason) : undefined,
      backfilled: t.backfilled === true || undefined,
    });
  }
  return out.slice(-20);
}

export interface AutopilotThesisVerdict {
  status: 'berlaku' | 'melemah' | 'gugur';
  /** Skor tesis 0-100 dari scan terbaru (bukan peluang menang). */
  score: number;
  confirmations: string[];
  reason: string;
  shouldClose: boolean;
}

/**
 * Nilai tesis terhadap scan candle broker terbaru + candle M5
 * tertutup terakhir. Dua konfirmasi = gugur (tutup posisi bot);
 * satu konfirmasi = melemah (pantau, tidak tutup); nol = berlaku.
 */
export function evaluateAutopilotThesis(input: {
  thesis: AutopilotThesis;
  scan: AutopilotScanSummary & { price?: number };
  m5Close: number | null;
  m5High?: number | null;
  m5Low?: number | null;
}): AutopilotThesisVerdict {
  const { thesis, scan } = input;
  const categoryLabel = CATEGORY_LABEL[thesis.category];
  const suitable = scan.suitableCategories.map((c) => c.category);
  const categoryStillSuitable = suitable.includes(categoryLabel);
  const scanScore = Math.round(scan.activationScore ?? thesis.lastScore ?? 0);
  // Skor tesis: skor aktivasi scan, dikurangi bila kategori EA ini
  // sudah tidak cocok lagi dengan rezim terbaru.
  const score = Math.max(0, Math.min(100, categoryStillSuitable ? scanScore : scanScore - 25));
  const scoreDropped =
    thesis.score > 0 && score <= thesis.score - AUTOPILOT_THESIS_SCORE_DROP;
  const scoreBelowThreshold = score < thesis.threshold - 15;
  const close = num(input.m5Close) ?? num(scan.price);
  const confirmations: string[] = [];
  const weakening: string[] = [];

  const outsideRange =
    close !== null &&
    ((thesis.resistance !== null && close > thesis.resistance) ||
      (thesis.support !== null && close < thesis.support));
  const wickOutside =
    !outsideRange &&
    ((thesis.resistance !== null && (input.m5High ?? 0) > thesis.resistance) ||
      (thesis.support !== null && input.m5Low !== null && input.m5Low !== undefined &&
        input.m5Low > 0 && input.m5Low < thesis.support));
  const regimeChanged = Boolean(thesis.regime && scan.regime && scan.regime !== thesis.regime);
  const oppositeDirection =
    thesis.direction !== 'NETRAL' &&
    scan.direction !== 'NETRAL' &&
    scan.direction !== thesis.direction;

  if (thesis.category === 'SIDEWAYS' || thesis.strategyId === AUTOPILOT_GRID_STRATEGY_ID) {
    if (outsideRange) {
      confirmations.push(
        `candle M5 tutup ${close} di luar range tesis (support ${thesis.support ?? '-'}, resistance ${thesis.resistance ?? '-'})`
      );
    } else if (wickOutside) {
      weakening.push('sumbu candle M5 menembus tepi range tetapi tutup kembali di dalam range');
    }
    if (scan.regime !== 'SIDEWAYS') {
      confirmations.push(`rezim berubah dari sideways menjadi ${scan.regimeLabel}`);
    } else if (!categoryStillSuitable) {
      confirmations.push('kategori Sideways sudah tidak cocok menurut scan terbaru');
    } else if (scoreDropped || scoreBelowThreshold) {
      confirmations.push(`skor tesis turun ke ${score}/100 dari ${thesis.score}/100`);
    }
  } else if (thesis.category === 'BREAKOUT') {
    if (scan.regime === 'SIDEWAYS' || scan.regime === 'TRANSISI') {
      confirmations.push(`momentum breakout mati, rezim kembali ${scan.regimeLabel}`);
    }
    if (oppositeDirection) {
      confirmations.push(`arah pasar berbalik melawan tesis (${thesis.direction} → ${scan.direction})`);
    } else if (!categoryStillSuitable) {
      confirmations.push('kategori Breakout sudah tidak cocok menurut scan terbaru');
    } else if (scoreDropped || scoreBelowThreshold) {
      confirmations.push(`skor tesis turun ke ${score}/100 dari ${thesis.score}/100`);
    }
    if (outsideRange && oppositeDirection) {
      weakening.push('harga tutup kembali menembus level tesis berlawanan arah');
    }
  } else if (thesis.category === 'PENERUSAN') {
    const trendReversed =
      (thesis.regime === 'TRENDING_BULLISH' && scan.regime === 'TRENDING_BEARISH') ||
      (thesis.regime === 'TRENDING_BEARISH' && scan.regime === 'TRENDING_BULLISH') ||
      oppositeDirection;
    if (trendReversed) {
      confirmations.push(`tren berbalik melawan tesis (${thesis.regimeLabel} → ${scan.regimeLabel})`);
    } else if (scan.regime === 'SIDEWAYS' || scan.regime === 'TRANSISI') {
      weakening.push(`tren melemah menjadi ${scan.regimeLabel}`);
    }
    if (!categoryStillSuitable) {
      confirmations.push('kategori Penerusan Tren sudah tidak cocok menurut scan terbaru');
    } else if (scoreDropped || scoreBelowThreshold) {
      confirmations.push(`skor tesis turun ke ${score}/100 dari ${thesis.score}/100`);
    }
  } else {
    // REVERSAL: tesis = gerakan ekstrem kelelahan lalu berbalik ke
    // arah scan saat masuk. Gagal bila pasar justru tren kuat
    // berlawanan arah tesis dan kategori tidak cocok lagi.
    if (oppositeDirection && scan.regime.startsWith('TRENDING')) {
      confirmations.push(`reversal gagal, pasar tren ${scan.regimeLabel} berlawanan arah tesis`);
    } else if (oppositeDirection) {
      weakening.push(`arah pasar melawan tesis (${thesis.direction} → ${scan.direction})`);
    }
    if (!categoryStillSuitable) {
      confirmations.push('kategori Reversal sudah tidak cocok menurut scan terbaru');
    } else if (scoreDropped || scoreBelowThreshold) {
      confirmations.push(`skor tesis turun ke ${score}/100 dari ${thesis.score}/100`);
    }
    if (outsideRange) {
      weakening.push('candle M5 tutup menembus level tesis');
    }
  }

  if (scan.regime === 'VOLATIL' && !categoryStillSuitable) {
    if (!confirmations.some((c) => c.includes('volatil'))) {
      confirmations.push('rezim volatil dan kategori EA ini tidak cocok');
    }
  }

  const unique = [...new Set(confirmations)];
  if (unique.length >= 2) {
    return {
      status: 'gugur',
      score,
      confirmations: unique,
      shouldClose: true,
      reason:
        `Tesis ${thesis.eaName} ${thesis.symbol} gugur (dua konfirmasi): ${unique.join('; ')}. ` +
        'Posisi bot autopilot ditutup sebelum TP/SL dan pending bot itu dibatalkan; posisi manual tidak disentuh.',
    };
  }
  if (unique.length === 1 || weakening.length) {
    const notes = [...unique, ...weakening];
    return {
      status: 'melemah',
      score,
      confirmations: unique,
      shouldClose: false,
      reason:
        `Tesis ${thesis.eaName} ${thesis.symbol} melemah: ${notes.join('; ')}. ` +
        'Belum dua konfirmasi, posisi belum ditutup (anti-noise).',
    };
  }
  return {
    status: 'berlaku',
    score,
    confirmations: [],
    shouldClose: false,
    reason:
      `Tesis masih berlaku: rezim ${scan.regimeLabel}, kategori ${categoryLabel} cocok, ` +
      `skor tesis ${score}/100${regimeChanged ? ' (rezim bergeser tetapi kategori tetap cocok)' : ''}.`,
  };
}

/** Kunci impas: pasang saat floating mencapai sebagian target preset;
 *  picu tutup saat floating jatuh kembali ke <= 0 sesudah terpasang.
 *  Target mati (0) = kunci impas tidak dipasang (preset pengguna). */
export function evaluateThesisBreakeven(input: {
  thesis: AutopilotThesis;
  floating: number | null;
  openPositions: number;
}): { arm: boolean; triggerClose: boolean; reason: string } {
  const target = Number(input.thesis.profitTargetPerPosition) || 0;
  const floating = input.floating;
  if (target <= 0 || floating === null || !Number.isFinite(floating) || input.openPositions <= 0) {
    return { arm: false, triggerClose: false, reason: '' };
  }
  if (!input.thesis.breakevenArmedAtMs) {
    const armAt = (target * AUTOPILOT_THESIS_BREAKEVEN_ARM_PCT) / 100;
    return floating >= armAt
      ? {
          arm: true,
          triggerClose: false,
          reason: `Kunci impas dipasang: floating ${floating} sudah mencapai ${AUTOPILOT_THESIS_BREAKEVEN_ARM_PCT}% target per posisi ${target}; bila floating jatuh kembali ke 0, posisi bot ditutup server.`,
        }
      : { arm: false, triggerClose: false, reason: '' };
  }
  return floating <= 0
    ? {
        arm: false,
        triggerClose: true,
        reason:
          'Kunci impas terpicu: floating jatuh kembali ke 0 sesudah sempat mencapai sebagian target; posisi bot autopilot ditutup server supaya untung tidak berubah jadi rugi besar (hasil bisa sedikit di bawah impas karena spread/gerak).',
      }
    : { arm: false, triggerClose: false, reason: '' };
}

/** View panel EA HIDUP terkunci + segmen LIVE: data asli tersanitasi,
 *  tanpa kontrol apa pun. */
export function buildThesisPanelView(theses: AutopilotThesis[], nowMs = Date.now()) {
  const active = theses.filter((t) => t.status === 'berlaku' || t.status === 'melemah');
  const recent = [...theses]
    .sort((a, b) => b.createdAtMs - a.createdAtMs)
    .slice(0, 4);
  return {
    locked: true,
    checkIntervalMs: AUTOPILOT_THESIS_CHECK_MS,
    activeCount: active.length,
    theses: recent.map((t) => ({
      botId: t.botId,
      mode: t.mode,
      accountLabel: t.mode === 'real' ? 'AKUN REAL' : 'AKUN DEMO',
      strategyId: t.strategyId,
      eaName: t.eaName,
      category: t.category,
      symbol: t.symbol,
      direction: t.direction,
      regime: t.lastRegime || t.regime,
      regimeLabel: t.lastRegimeLabel || t.regimeLabel,
      entryRegimeLabel: t.regimeLabel,
      score: t.lastScore,
      entryScore: t.score,
      threshold: t.threshold,
      pattern: t.pattern,
      patternLabel: t.patternLabel,
      profitTargetPerPosition: t.profitTargetPerPosition,
      support: t.support,
      resistance: t.resistance,
      price: t.lastPrice,
      closes: t.closes.slice(-40),
      floating: t.floating,
      currency: t.currency,
      openPositions: t.openPositions,
      status: t.status,
      statusNote: t.statusNote.slice(0, 400),
      breakevenArmed: Boolean(t.breakevenArmedAtMs),
      backfilled: Boolean(t.backfilled),
      createdAtMs: t.createdAtMs,
      deadlineMs: t.deadlineMs,
      lastCheckedAtMs: t.lastCheckedAtMs || null,
      closedAtMs: t.closedAtMs || null,
      closeReason: t.closeReason ? t.closeReason.slice(0, 400) : null,
    })),
    serverTime: nowMs,
  };
}
