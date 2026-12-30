// Mira Analisis Live (Sprint 3) — engine murni, tanpa I/O.
// Semua garis/pola dihitung dari candle nyata dengan aturan terukur;
// tidak ada AI vision dan tidak ada garis acak untuk animasi. Animasi di
// klien hanya menyajikan hasil analisis ini bertahap.
// Edukasi + demo: modul ini TIDAK mengeksekusi order apa pun.

import {
  DAYTRADE_SESSION_WINDOWS,
  dayTradeSymbolSpec,
  formatDayTradePrice,
  isDayTradeSessionOpen,
  nextDayTradeSessionOpen,
  roundPrice,
  zonedDayAndMinutes,
  type DayTradeCandle,
  type DayTradePlanInput,
  type DayTradeSession,
  type DayTradeSetup,
  type DayTradeSide,
  type DayTradeSymbol,
} from './daytrade.ts';
import { buildChartAnnotation } from './scalping.ts';

const fp = (v: number, dec: number) => v.toFixed(dec).replace('.', ',');

export interface SwingPoint {
  index: number;
  time: number;
  price: number;
  kind: 'high' | 'low';
}

export interface FibonacciLevels {
  /** Swing awal gerak (harga). */
  fromPrice: number;
  /** Swing akhir gerak (harga). */
  toPrice: number;
  direction: 'UP' | 'DOWN';
  levels: Array<{ ratio: number; price: number }>;
  /** Zona 0,5–0,618. */
  zone: { top: number; bottom: number };
}

export type LivePatternName =
  | 'Bull flag'
  | 'Bear flag'
  | 'Segitiga menyempit'
  | 'Segitiga naik'
  | 'Segitiga turun'
  | 'Double top'
  | 'Double bottom'
  | 'Breakout-retest';

export interface LivePattern {
  name: LivePatternName;
  side: DayTradeSide;
  /** Skor kualitas aturan 0–100, BUKAN peluang menang. */
  score: number;
  points: Array<{ x: number; y: number }>;
  detail: string;
}

export interface LiveFinding {
  stage: 1 | 2 | 3;
  label: string;
  status: 'PASS' | 'WARN' | 'INFO';
  detail: string;
}

export type LiveTimeframe = 'H1' | 'M15' | 'M5';
export type LiveBias = DayTradeSide | 'NETRAL';

/** Analisis satu timeframe, digambar sebagai chart tersendiri di klien. */
export interface TimeframeAnalysis {
  tf: LiveTimeframe;
  role: string;
  candles: DayTradeCandle[];
  candleCount: number;
  trend: 'UP' | 'DOWN' | 'FLAT';
  bias: LiveBias;
  atr: number;
  swings: SwingPoint[];
  trendline: LiveAnalysis['trendline'];
  support: number | null;
  resistance: number | null;
  fibonacci: FibonacciLevels | null;
  pattern: LivePattern | null;
  setupScore: number | null;
  verdict: string;
}

export interface LiveConfluence {
  score: number;
  aligned: boolean;
  counterTrend: boolean;
  label: string;
  detail: string;
}

/**
 * Sinkronisasi kartu rencana dengan hasil analisis: arah + setup selalu
 * mengikuti kandidat/bias analisis, walau rencana ditahan (sesi tutup /
 * melawan H1). `preview` hanya pratinjau — simpan tetap lewat risk gate.
 */
export interface LiveAnalysisSync {
  /** Arah hasil analisis; null = semua timeframe netral, tidak dipaksa. */
  side: DayTradeSide | null;
  setup: DayTradeSetup | null;
  /** Rencana ditahan (sesi tutup / counter-trend / invalidasi jauh). */
  held: boolean;
  heldReason: string | null;
  /** Tanpa kandidat: arah hanya condong bias, entry tidak dikarang. */
  lean: boolean;
  preview: DayTradePlanInput | null;
  label: string;
}

export interface LiveAnalysis {
  ok: true;
  /** Jam candle tertutup terakhir yang dianalisis (epoch ms). */
  dataTimeMs: number;
  serverTimeMs: number;
  price: number;
  symbol: DayTradeSymbol;
  session: DayTradeSession;
  sessionOpen: boolean;
  trend: { m15: 'UP' | 'DOWN' | 'FLAT'; h1: 'UP' | 'DOWN' | 'FLAT' };
  atr: number;
  swings: SwingPoint[];
  trendline: { x1: number; y1: number; x2: number; y2: number; direction: 'UP' | 'DOWN' | 'FLAT' } | null;
  support: number | null;
  resistance: number | null;
  fibonacci: FibonacciLevels | null;
  pattern: LivePattern | null;
  findings: LiveFinding[];
  /** Rencana hasil analisis; null = belum ada setup, jangan dipaksa. */
  plan: DayTradePlanInput | null;
  noSetupReason: string | null;
  sync: LiveAnalysisSync;
  /** Indeks candle pertama dari jendela yang dikirim ke klien. */
  windowStartIndex: number;
  /** Tiga chart analisa terpisah: H1 arah, M15 struktur, M5 timing. */
  timeframes: TimeframeAnalysis[];
  confluence: LiveConfluence;
}

export const LIVE_ANALYSIS_MIN_CANDLES = 120;
export const LIVE_ANALYSIS_STALE_MS = 20 * 60_000;
export const LIVE_ANALYSIS_MIN_SCORE = 60;

const round2 = (v: number) => Math.round(v * 100) / 100;

/** Swing high/low: ekstrem terhadap `window` candle di kedua sisi. */
export function detectSwings(candles: DayTradeCandle[], window = 3): SwingPoint[] {
  const out: SwingPoint[] = [];
  for (let i = window; i < candles.length - window; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - window; j <= i + window; j++) {
      if (j === i) continue;
      // Seri mulus: candle sesudah puncak membuka di harga puncak sehingga
      // high-nya menyamai. Puncak pertama yang menang (>= sesudah, > sebelum).
      if (j < i ? candles[j].high >= candles[i].high : candles[j].high > candles[i].high) isHigh = false;
      if (j < i ? candles[j].low <= candles[i].low : candles[j].low < candles[i].low) isLow = false;
    }
    if (isHigh) out.push({ index: i, time: candles[i].time, price: candles[i].high, kind: 'high' });
    if (isLow) out.push({ index: i, time: candles[i].time, price: candles[i].low, kind: 'low' });
  }
  return out;
}

export function fibonacciLevels(
  fromPrice: number,
  toPrice: number,
  decimals = 2
): FibonacciLevels {
  const round = (v: number) => Math.round(v * 10 ** decimals) / 10 ** decimals;
  const direction = toPrice >= fromPrice ? 'UP' : 'DOWN';
  const range = toPrice - fromPrice;
  const levels = [0.382, 0.5, 0.618].map((ratio) => ({
    ratio,
    price: round(toPrice - range * ratio),
  }));
  const zonePrices = levels.filter((l) => l.ratio >= 0.5).map((l) => l.price);
  return {
    fromPrice: round(fromPrice),
    toPrice: round(toPrice),
    direction,
    levels,
    zone: { top: Math.max(...zonePrices), bottom: Math.min(...zonePrices) },
  };
}

export function atr14(candles: DayTradeCandle[]): number {
  if (candles.length < 15) return 0;
  let sum = 0;
  for (let i = candles.length - 14; i < candles.length; i++) {
    const c = candles[i];
    const prev = candles[i - 1].close;
    sum += Math.max(c.high - c.low, Math.abs(c.high - prev), Math.abs(c.low - prev));
  }
  return sum / 14;
}

function emaSeries(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values[0] || 0;
  values.forEach((v, i) => {
    prev = i === 0 ? v : v * k + prev * (1 - k);
    out.push(prev);
  });
  return out;
}

/** Gabungkan candle M5 menjadi timeframe lebih besar (kelipatan 5 menit). */
export function aggregateCandles(
  candles: DayTradeCandle[],
  minutes: number
): DayTradeCandle[] {
  const bucketSec = minutes * 60;
  const byBucket = new Map<number, DayTradeCandle>();
  for (const c of candles) {
    const key = Math.floor(c.time / bucketSec) * bucketSec;
    const existing = byBucket.get(key);
    if (!existing) {
      byBucket.set(key, { ...c, time: key });
    } else {
      existing.high = Math.max(existing.high, c.high);
      existing.low = Math.min(existing.low, c.low);
      existing.close = c.close;
      existing.volume += c.volume;
    }
  }
  return Array.from(byBucket.values()).sort((a, b) => a.time - b.time);
}

/**
 * Agregasi hanya bucket yang sudah tertutup penuh pada nowMs, supaya candle
 * M15/H1 yang masih berjalan tidak ikut dianalisis. Batas bucket UTC
 * (floor epoch), konsisten untuk semua timeframe.
 */
export function aggregateClosedCandles(
  candles: DayTradeCandle[],
  minutes: number,
  nowMs: number
): DayTradeCandle[] {
  return aggregateCandles(candles, minutes).filter(
    (c) => (c.time + minutes * 60) * 1000 <= nowMs
  );
}

function trendOf(candles: DayTradeCandle[]): 'UP' | 'DOWN' | 'FLAT' {
  if (candles.length < 55) return 'FLAT';
  const closes = candles.map((c) => c.close);
  const ema20 = emaSeries(closes, 20);
  const ema50 = emaSeries(closes, 50);
  const diff = ema20[ema20.length - 1] - ema50[ema50.length - 1];
  const atr = atr14(candles) || 1;
  if (diff > 0.15 * atr) return 'UP';
  if (diff < -0.15 * atr) return 'DOWN';
  return 'FLAT';
}

/** Epoch ms untuk jam dinding zona waktu tertentu pada tanggal tertentu. */
export function zonedTimeToEpochMs(
  timeZone: string,
  dateKey: string,
  minuteOfDay: number
): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d, Math.floor(minuteOfDay / 60), minuteOfDay % 60);
  // Koreksi offset zona pada tebakan itu (satu iterasi cukup, DST aman
  // kecuali tepat di jam transisi).
  const zoned = zonedDayAndMinutes(timeZone, guess);
  const [zy, zm, zd] = zoned.dateKey.split('-').map(Number);
  const zonedAsUtc = Date.UTC(
    zy,
    zm - 1,
    zd,
    Math.floor(zoned.minutes / 60),
    zoned.minutes % 60
  );
  return guess + (guess - zonedAsUtc);
}

function nextFlatByMs(session: DayTradeSession, nowMs: number): number {
  if (session === 'ALL_DAY') return nowMs + 4 * 3600_000;
  const w = DAYTRADE_SESSION_WINDOWS[session];
  const todayKey = zonedDayAndMinutes(w.timeZone, nowMs).dateKey;
  let flat = zonedTimeToEpochMs(w.timeZone, todayKey, w.endMinute - 30);
  if (flat <= nowMs + 15 * 60_000) {
    const tomorrow = new Date(nowMs + 86400_000);
    const key = zonedDayAndMinutes(w.timeZone, tomorrow.getTime()).dateKey;
    flat = zonedTimeToEpochMs(w.timeZone, key, w.endMinute - 30);
  }
  return flat;
}

interface Candidate {
  setup: DayTradeSetup;
  side: DayTradeSide;
  score: number;
  pattern: LivePattern | null;
  detail: string;
  invalidation: number;
}

function detectFlag(
  candles: DayTradeCandle[],
  atr: number,
  dec = 2
): Candidate | null {
  const n = candles.length;
  // Impuls: gerak >= 2,5 ATR dalam <= 12 candle, berakhir 5–16 candle lalu,
  // lalu konsolidasi menyempit yang menarik balik < 50% impuls.
  for (let end = n - 6; end >= Math.max(12, n - 18); end--) {
    for (let len = 4; len <= 12 && end - len >= 0; len++) {
      const start = end - len;
      const move = candles[end].close - candles[start].close;
      if (Math.abs(move) < 2.5 * atr) continue;
      const side: DayTradeSide = move > 0 ? 'BUY' : 'SELL';
      const consol = candles.slice(end + 1);
      if (consol.length < 5 || consol.length > 16) continue;
      const consolHi = Math.max(...consol.map((c) => c.high));
      const consolLo = Math.min(...consol.map((c) => c.low));
      const retrace =
        side === 'BUY'
          ? (candles[end].close - consolLo) / Math.abs(move)
          : (consolHi - candles[end].close) / Math.abs(move);
      if (retrace > 0.5) continue;
      if (consolHi - consolLo > 0.55 * Math.abs(move)) continue;
      const last = candles[n - 1].close;
      const stillInside = last >= consolLo - 0.2 * atr && last <= consolHi + 0.2 * atr;
      if (!stillInside) continue;
      const score = Math.min(
        92,
        Math.round(58 + Math.min(18, (Math.abs(move) / atr) * 4) + (0.5 - retrace) * 24)
      );
      return {
        setup: 'ema_pullback',
        side,
        score,
        pattern: {
          name: side === 'BUY' ? 'Bull flag' : 'Bear flag',
          side,
          score,
          points: [
            { x: start, y: candles[start].close },
            { x: end, y: candles[end].close },
            { x: n - 1, y: last },
          ],
          detail: `Impuls ${fp(Math.abs(move), dec)} lalu konsolidasi ${consol.length} candle, tarik balik ${(retrace * 100).toFixed(0)}% impuls.`,
        },
        detail: `${side === 'BUY' ? 'Bull' : 'Bear'} flag sesudah impuls, konsolidasi belum menembus balik 50%.`,
        invalidation: side === 'BUY' ? consolLo : consolHi,
      };
    }
  }
  return null;
}

function detectBreakoutRetest(
  candles: DayTradeCandle[],
  swings: SwingPoint[],
  atr: number,
  dec = 2
): Candidate | null {
  const n = candles.length;
  const highs = swings.filter((s) => s.kind === 'high' && s.index < n - 8);
  const lows = swings.filter((s) => s.kind === 'low' && s.index < n - 8);
  const tries: Array<{ side: DayTradeSide; level: number }> = [];
  if (highs.length) tries.push({ side: 'BUY', level: Math.max(...highs.slice(-4).map((s) => s.price)) });
  if (lows.length) tries.push({ side: 'SELL', level: Math.min(...lows.slice(-4).map((s) => s.price)) });

  for (const { side, level } of tries) {
    let brokeIdx = -1;
    for (let i = Math.max(0, n - 30); i < n - 2; i++) {
      const broke = side === 'BUY' ? candles[i].close > level + 0.1 * atr : candles[i].close < level - 0.1 * atr;
      if (broke) {
        brokeIdx = i;
        break;
      }
    }
    if (brokeIdx < 0) continue;
    // Retest sesudah breakout: sentuh level, close bertahan searah.
    for (let i = brokeIdx + 1; i < n; i++) {
      const bar = candles[i];
      const touched = side === 'BUY' ? bar.low <= level + 0.15 * atr : bar.high >= level - 0.15 * atr;
      const held = side === 'BUY' ? bar.close > level : bar.close < level;
      if (touched && held && i >= n - 6) {
        const last = candles[n - 1].close;
        if (Math.abs(last - level) > 1.2 * atr) continue;
        const score = 74;
        return {
          setup: 'breakout_retest',
          side,
          score,
          pattern: {
            name: 'Breakout-retest',
            side,
            score,
            points: [
              { x: brokeIdx, y: candles[brokeIdx].close },
              { x: i, y: level },
              { x: n - 1, y: last },
            ],
            detail: `Harga menembus ${fp(level, dec)}, kembali menyentuhnya, dan bertahan di sisi ${side === 'BUY' ? 'atas' : 'bawah'}.`,
          },
          detail: `Breakout-retest di level ${fp(level, dec)}.`,
          invalidation: side === 'BUY' ? level - 0.35 * atr : level + 0.35 * atr,
        };
      }
      if (!held && i > brokeIdx + 1) break;
    }
  }
  return null;
}

function detectSessionBreakout(
  candles: DayTradeCandle[],
  session: DayTradeSession,
  atr: number,
  nowMs: number,
  dec = 2
): Candidate | null {
  const w = DAYTRADE_SESSION_WINDOWS[session];
  const todayKey = zonedDayAndMinutes(w.timeZone, nowMs).dateKey;
  const today = candles.filter((c) => {
    const z = zonedDayAndMinutes(w.timeZone, c.time * 1000);
    return z.dateKey === todayKey && z.minutes >= w.startMinute && z.minutes < w.endMinute;
  });
  if (today.length < 12) return null;
  const range = today.slice(0, 6);
  const rangeHi = Math.max(...range.map((c) => c.high));
  const rangeLo = Math.min(...range.map((c) => c.low));
  const last = candles[candles.length - 1];
  const side: DayTradeSide | null =
    last.close > rangeHi + 0.1 * atr ? 'BUY' : last.close < rangeLo - 0.1 * atr ? 'SELL' : null;
  if (!side) return null;
  if (Math.abs(last.close - (side === 'BUY' ? rangeHi : rangeLo)) > 1.5 * atr) return null;
  const score = 68;
  return {
    setup: 'session_breakout',
    side,
    score,
    pattern: null,
    detail: `Close menembus range 30 menit pertama sesi ${w.label} (${fp(rangeLo, dec)}–${fp(rangeHi, dec)}).`,
    invalidation: side === 'BUY' ? rangeHi - 0.3 * atr : rangeLo + 0.3 * atr,
  };
}

function detectEmaPullback(
  candles: DayTradeCandle[],
  trend: 'UP' | 'DOWN' | 'FLAT',
  fib: FibonacciLevels | null,
  atr: number
): Candidate | null {
  if (trend === 'FLAT') return null;
  const closes = candles.map((c) => c.close);
  const ema20 = emaSeries(closes, 20);
  const n = candles.length;
  const last = candles[n - 1];
  const side: DayTradeSide = trend === 'UP' ? 'BUY' : 'SELL';
  const nearEma = Math.abs(last.close - ema20[n - 1]) <= 0.45 * atr;
  const touched = candles
    .slice(-4)
    .some((c) => (side === 'BUY' ? c.low <= ema20[n - 1] + 0.1 * atr : c.high >= ema20[n - 1] - 0.1 * atr));
  const backOnSide = side === 'BUY' ? last.close > ema20[n - 1] : last.close < ema20[n - 1];
  if (!nearEma || !touched || !backOnSide) return null;
  const inFibZone =
    fib !== null && last.close >= fib.zone.bottom - 0.2 * atr && last.close <= fib.zone.top + 0.2 * atr;
  const score = inFibZone ? 76 : 64;
  return {
    setup: 'ema_pullback',
    side,
    score,
    pattern: null,
    detail: `Pullback ke EMA20 searah tren${inFibZone ? ', bertepatan zona Fibonacci 0,5–0,618' : ''}, close kembali ke sisi tren.`,
    invalidation:
      side === 'BUY'
        ? Math.min(...candles.slice(-4).map((c) => c.low))
        : Math.max(...candles.slice(-4).map((c) => c.high)),
  };
}


/** Fibonacci dari swing terakhir yang membentuk gerak berarti (>= 2 ATR). */
export function fibonacciFromSwings(
  swings: SwingPoint[],
  atr: number,
  windowLength: number,
  decimals = 2
): FibonacciLevels | null {
  const recentSwings = swings.slice(-8);
  for (let i = recentSwings.length - 1; i >= 1; i--) {
    const a = recentSwings[i - 1];
    const b = recentSwings[i];
    if (a.kind !== b.kind && Math.abs(b.price - a.price) >= 2 * atr) {
      return fibonacciLevels(a.price, b.price, decimals);
    }
  }
  const tail = swings.filter((s) => s.index >= windowLength - 40);
  const lows = tail.filter((s) => s.kind === 'low');
  const highs = tail.filter((s) => s.kind === 'high');
  if (lows.length && highs.length) {
    const lo = lows.reduce((m, s) => (s.price < m.price ? s : m));
    const hi = highs.reduce((m, s) => (s.price > m.price ? s : m));
    if (hi.price - lo.price >= 2 * atr) {
      return lo.index < hi.index
        ? fibonacciLevels(lo.price, hi.price, decimals)
        : fibonacciLevels(hi.price, lo.price, decimals);
    }
  }
  return null;
}

const TF_ROLE: Record<LiveTimeframe, string> = {
  H1: 'Arah / tren besar',
  M15: 'Struktur / setup',
  M5: 'Timing entry',
};

function biasOfTrend(trend: 'UP' | 'DOWN' | 'FLAT'): LiveBias {
  return trend === 'UP' ? 'BUY' : trend === 'DOWN' ? 'SELL' : 'NETRAL';
}

function trendWord(trend: 'UP' | 'DOWN' | 'FLAT'): string {
  return trend === 'UP' ? 'naik' : trend === 'DOWN' ? 'turun' : 'datar';
}

/**
 * Analisis satu timeframe dari candle-nya sendiri: swing, trendline,
 * support/resistance, Fibonacci, pola/setup, dan verdict singkat.
 * Indeks swing/trendline/pola relatif ke jendela candle yang dikirim.
 */
export function analyzeTimeframe(args: {
  tf: LiveTimeframe;
  candles: DayTradeCandle[];
  decimals?: number;
  mainCandidate?: { side: DayTradeSide; score: number; pattern: LivePattern | null; detail: string } | null;
}): TimeframeAnalysis {
  const { tf, candles } = args;
  const atr = atr14(candles);
  const trend = trendOf(candles);
  const swings = detectSwings(candles, tf === 'H1' ? 2 : 3);
  const annotation = buildChartAnnotation('EMA_PULLBACK', candles);
  const fib = atr > 0 ? fibonacciFromSwings(swings, atr, candles.length, args.decimals ?? 2) : null;

  let candidate: Candidate | null = null;
  if (atr > 0 && tf !== 'H1') {
    candidate =
      [
        detectBreakoutRetest(candles, swings, atr, args.decimals ?? 2),
        detectFlag(candles, atr, args.decimals ?? 2),
        detectEmaPullback(candles, trend, fib, atr),
      ]
        .filter((c): c is Candidate => c !== null)
        .sort((a, b) => b.score - a.score)[0] ?? null;
  }

  let pattern: LivePattern | null = candidate?.pattern ?? null;
  if (!pattern && annotation.pattern) {
    const name = annotation.pattern.name as LivePatternName;
    pattern = {
      name,
      side: name === 'Double top' || name === 'Segitiga turun' ? 'SELL' : 'BUY',
      score: 62,
      points: annotation.pattern.points,
      detail: `Pola ${name.toLowerCase()} terdeteksi aturan swing di ${tf}; skor kualitas aturan, bukan peluang menang.`,
    };
  }
  if (tf === 'M5' && args.mainCandidate) {
    candidate = {
      setup: 'ema_pullback',
      side: args.mainCandidate.side,
      score: args.mainCandidate.score,
      pattern: args.mainCandidate.pattern,
      detail: args.mainCandidate.detail,
      invalidation: 0,
    };
    if (args.mainCandidate.pattern) pattern = args.mainCandidate.pattern;
  }

  const setupScore = candidate ? candidate.score : null;
  const bias: LiveBias =
    candidate && candidate.score >= LIVE_ANALYSIS_MIN_SCORE
      ? candidate.side
      : biasOfTrend(trend);

  let verdict: string;
  if (candles.length < 30) {
    verdict = `${tf} data baru ${candles.length} candle tertutup — verdict belum kuat.`;
  } else if (tf === 'H1') {
    verdict =
      trend === 'FLAT'
        ? 'H1 datar — belum ada bias arah besar, hati-hati memaksa rencana.'
        : `H1 ${trendWord(trend)} — bias ${bias}, rencana searah lebih sehat.`;
  } else if (candidate && candidate.score >= LIVE_ANALYSIS_MIN_SCORE) {
    verdict = `${tf} ${pattern ? pattern.name.toLowerCase() : 'setup'} skor ${candidate.score} — condong ${candidate.side}.`;
  } else if (pattern) {
    verdict = `${tf} ada ${pattern.name.toLowerCase()} (skor ${pattern.score}) tetapi setup belum memenuhi aturan entry.`;
  } else {
    verdict = `${tf} ${trendWord(trend)}, belum ada pola/setup jelas — menunggu.`;
  }

  return {
    tf,
    role: TF_ROLE[tf],
    candles,
    candleCount: candles.length,
    trend,
    bias,
    atr,
    swings: swings.slice(-14),
    trendline: annotation.trendline,
    support: annotation.support,
    resistance: annotation.resistance,
    fibonacci: fib,
    pattern,
    setupScore,
    verdict,
  };
}

/**
 * Sintesis keselarasan H1/M15/M5 terhadap arah kandidat rencana.
 * Melawan bias H1 (bukan datar) = counter-trend keras: rencana ditahan.
 */
export function buildConfluence(
  timeframes: TimeframeAnalysis[],
  side: DayTradeSide | null
): LiveConfluence {
  const byTf = Object.fromEntries(timeframes.map((t) => [t.tf, t])) as Record<
    LiveTimeframe,
    TimeframeAnalysis
  >;
  if (!side) {
    return {
      score: 0,
      aligned: false,
      counterTrend: false,
      label: 'Belum ada arah rencana',
      detail: `Bias H1 ${byTf.H1.bias} · M15 ${byTf.M15.bias} · M5 ${byTf.M5.bias}. Tanpa setup, keselarasan tidak dinilai.`,
    };
  }
  const weights: Array<[LiveTimeframe, number]> = [['H1', 40], ['M15', 35], ['M5', 25]];
  let score = 0;
  for (const [tf, w] of weights) {
    if (byTf[tf].bias === side) score += w;
    else if (byTf[tf].bias === 'NETRAL') score += w / 2;
  }
  score = Math.round(score);
  const counterTrend = byTf.H1.bias !== 'NETRAL' && byTf.H1.bias !== side;
  const aligned = !counterTrend && score >= 65;
  return {
    score,
    aligned,
    counterTrend,
    label: counterTrend
      ? 'Melawan bias H1 — rencana ditahan'
      : aligned
        ? 'Selaras H1 · M15 · M5'
        : 'Keselarasan sebagian',
    detail: `Arah rencana ${side}; bias H1 ${byTf.H1.bias} · M15 ${byTf.M15.bias} · M5 ${byTf.M5.bias}. Skor keselarasan ${score}/100, terpisah dari skor pola.`,
  };
}

export function analyzeLiveDayTrade(args: {
  candles: DayTradeCandle[];
  session: DayTradeSession;
  symbol?: DayTradeSymbol;
  nowMs: number;
  spreadPoints?: number | null;
}): LiveAnalysis | { ok: false; error: string } {
  const spec = dayTradeSymbolSpec(args.symbol);
  const dec = spec.decimals;
  const rp = (v: number) => roundPrice(v, spec.symbol);
  const closed = args.candles
    .filter((c) => (c.time + 300) * 1000 <= args.nowMs && [c.open, c.high, c.low, c.close].every((v) => v > 0))
    .sort((a, b) => a.time - b.time);
  if (closed.length < LIVE_ANALYSIS_MIN_CANDLES) {
    return {
      ok: false,
      error: `Candle M5 tertutup baru ${closed.length} (butuh minimal ${LIVE_ANALYSIS_MIN_CANDLES}). Analisis belum bisa jujur, coba lagi nanti.`,
    };
  }
  const windowCandles = closed.slice(-240);
  const last = windowCandles[windowCandles.length - 1];
  const dataTimeMs = (last.time + 300) * 1000;
  const sessionOpen = isDayTradeSessionOpen(args.session, args.nowMs);
  const ageMs = args.nowMs - dataTimeMs;
  if (sessionOpen && ageMs > LIVE_ANALYSIS_STALE_MS) {
    return {
      ok: false,
      error: `Data candle terakhir berumur ${Math.round(ageMs / 60000)} menit padahal sesi berjalan. Harga basi ditolak; coba muat ulang.`,
    };
  }

  const atr = atr14(windowCandles);
  if (!(atr > 0)) return { ok: false, error: 'ATR tidak bisa dihitung dari data ini.' };
  const swings = detectSwings(windowCandles);
  const annotation = buildChartAnnotation('EMA_PULLBACK', windowCandles);
  const trend = {
    m15: trendOf(aggregateCandles(closed, 15)),
    h1: trendOf(aggregateCandles(closed, 60)),
  };

  const fib = fibonacciFromSwings(swings, atr, windowCandles.length, dec);

  const findings: LiveFinding[] = [
    {
      stage: 1,
      label: 'Harga acuan live',
      status: sessionOpen ? 'PASS' : 'WARN',
      detail: `${spec.symbol} ${formatDayTradePrice(last.close, spec.symbol)} dari candle tertutup terakhir.`,
    },
    {
      stage: 1,
      label: 'Tren timeframe besar',
      status: trend.h1 === 'FLAT' ? 'WARN' : 'PASS',
      detail: `H1 ${trend.h1 === 'UP' ? 'naik' : trend.h1 === 'DOWN' ? 'turun' : 'datar'} · M15 ${trend.m15 === 'UP' ? 'naik' : trend.m15 === 'DOWN' ? 'turun' : 'datar'} (EMA20 vs EMA50).`,
    },
    {
      stage: 1,
      label: 'Spread & sesi',
      status:
        args.spreadPoints != null && args.spreadPoints > spec.spreadWarnPoints ? 'WARN' : sessionOpen ? 'PASS' : 'WARN',
      detail: `${sessionOpen ? `Sesi ${DAYTRADE_SESSION_WINDOWS[args.session].label} berjalan` : (() => { const nx = nextDayTradeSessionOpen(args.nowMs); return `Sesi ${DAYTRADE_SESSION_WINDOWS[args.session].label} tutup · sesi berikutnya ${nx.label} buka ${nx.jakartaLabel}`; })()}${args.spreadPoints != null ? ` · spread ${args.spreadPoints} poin` : ' · spread tidak diketahui'}.`,
    },
    {
      stage: 2,
      label: 'Swing & trendline',
      status: annotation.trendline ? 'PASS' : 'WARN',
      detail: annotation.trendline
        ? `Trendline ${annotation.trendline.direction === 'UP' ? 'naik' : 'turun'} dari dua swing nyata; support ${annotation.support != null ? formatDayTradePrice(annotation.support, spec.symbol) : '-'} · resistance ${annotation.resistance != null ? formatDayTradePrice(annotation.resistance, spec.symbol) : '-'}.`
        : 'Swing belum cukup untuk trendline yang jujur.',
    },
    {
      stage: 2,
      label: 'Fibonacci',
      status: fib ? 'PASS' : 'WARN',
      detail: fib
        ? `Dari swing ${formatDayTradePrice(fib.fromPrice, spec.symbol)} ke ${formatDayTradePrice(fib.toPrice, spec.symbol)}; zona 0,5–0,618 di ${formatDayTradePrice(fib.zone.bottom, spec.symbol)}–${formatDayTradePrice(fib.zone.top, spec.symbol)}.`
        : 'Belum ada gerak swing >= 2 ATR untuk Fibonacci yang berarti.',
    },
  ];

  const candidates = [
    detectBreakoutRetest(windowCandles, swings, atr, dec),
    detectFlag(windowCandles, atr, dec),
    detectSessionBreakout(windowCandles, args.session, atr, args.nowMs, dec),
    detectEmaPullback(windowCandles, trend.h1 !== 'FLAT' ? trend.h1 : trend.m15, fib, atr),
  ].filter((c): c is Candidate => c !== null);

  // Pola dasar scanner (double top/bottom, segitiga) hanya jadi pola tampil;
  // rencana tetap butuh kandidat setup yang memenuhi aturan di atas.
  let pattern: LivePattern | null =
    candidates.find((c) => c.pattern)?.pattern ?? null;
  if (!pattern && annotation.pattern) {
    const name = annotation.pattern.name as LivePatternName;
    pattern = {
      name,
      side: name === 'Double top' ? 'SELL' : 'BUY',
      score: 62,
      points: annotation.pattern.points,
      detail: `Pola ${name.toLowerCase()} terdeteksi aturan swing scanner; skor kualitas aturan, bukan peluang menang.`,
    };
  }
  findings.push({
    stage: 2,
    label: 'Pola chart',
    status: pattern ? 'PASS' : 'WARN',
    detail: pattern
      ? `${pattern.name} · skor kualitas ${pattern.score}/100. ${pattern.detail}`
      : 'Tidak ada pola jelas yang memenuhi aturan. Itu jawaban yang sah.',
  });

  const best = candidates.sort((a, b) => b.score - a.score)[0] ?? null;

  // Tiga chart analisa terpisah dari candle tertutup yang sama.
  const timeframes: TimeframeAnalysis[] = [
    analyzeTimeframe({
      tf: 'H1',
      candles: aggregateClosedCandles(closed, 60, args.nowMs).slice(-72), decimals: dec,
    }),
    analyzeTimeframe({
      tf: 'M15',
      candles: aggregateClosedCandles(closed, 15, args.nowMs).slice(-96), decimals: dec,
    }),
    analyzeTimeframe({
      tf: 'M5',
      candles: windowCandles.slice(-96), decimals: dec,
      mainCandidate: best
        ? {
            side: best.side,
            score: best.score,
            // Titik pola analisis utama relatif jendela 240; geser ke
            // jendela chart M5 (96 candle terakhir).
            pattern: best.pattern
              ? {
                  ...best.pattern,
                  points: best.pattern.points
                    .map((pt) => ({ x: pt.x - (windowCandles.length - 96), y: pt.y }))
                    .filter((pt) => pt.x >= 0),
                }
              : null,
            detail: best.detail,
          }
        : null,
    }),
  ];
  const confluence = buildConfluence(timeframes, best ? best.side : null);
  let plan: DayTradePlanInput | null = null;
  let noSetupReason: string | null = null;

  // Pratinjau kandidat terbaik disusun apa pun keputusannya, supaya kartu
  // rencana bisa disinkronkan arah+setup+entry/SL/TP-nya walau rencana
  // ditahan. Pratinjau memakai sesi yang diminta (yang sedang tutup), jadi
  // risk gate tetap BLOCK dan tidak bisa disimpan diam-diam.
  let preview: DayTradePlanInput | null = null;
  let invalidationTooFar = false;
  if (best && best.score >= LIVE_ANALYSIS_MIN_SCORE) {
    const dir = best.side === 'BUY' ? 1 : -1;
    const entry = rp(last.close);
    let sl = rp(best.invalidation - dir * 0.15 * atr);
    // Jarak SL dijaga masuk akal terhadap volatilitas: 0,8–3 ATR.
    const dist = Math.abs(entry - sl);
    if (dist < 0.8 * atr) sl = rp(entry - dir * 0.8 * atr);
    if (dist > 3 * atr) {
      invalidationTooFar = true;
      sl = 0;
    }
    if (sl > 0) {
      const riskDist = Math.abs(entry - sl);
      let tp = rp(entry + dir * 1.5 * riskDist);
      // TP tidak menembus support/resistance besar bila RR tetap >= 1,2.
      const barrier = best.side === 'BUY' ? annotation.resistance : annotation.support;
      if (barrier && dir * (barrier - entry) > 0 && dir * (barrier - tp) < 0) {
        const capped = rp(barrier - dir * 0.1 * atr);
        if (Math.abs(capped - entry) / riskDist >= 1.2) tp = capped;
      }
      preview = {
        symbol: spec.symbol,
        side: best.side,
        setup: best.setup,
        session: args.session,
        entry,
        stopLoss: sl,
        takeProfit: tp,
        flatByMs: nextFlatByMs(args.session, args.nowMs),
        reason: `Analisis Live: ${best.detail}`.slice(0, 280),
      };
    }
  }

  if (!sessionOpen) {
    const nx = nextDayTradeSessionOpen(args.nowMs);
    noSetupReason = `Sesi ${DAYTRADE_SESSION_WINDOWS[args.session].label} sedang tutup. Sesi berikutnya ${nx.label} buka ${nx.jakartaLabel} — coba lagi saat itu. Analisis digambar dari data terakhir, rencana tidak dibuat sampai sesi berjalan.`;
  } else if (best && best.score >= LIVE_ANALYSIS_MIN_SCORE && confluence.counterTrend) {
    noSetupReason = `Setup ${best.side} di M5/M15 melawan bias H1 ${timeframes[0].bias}. Rencana counter-trend ditahan; tunggu setup searah tren besar atau isi rencana manual dengan sadar risiko.`;
  } else if (!best || best.score < LIVE_ANALYSIS_MIN_SCORE) {
    noSetupReason =
      'Belum ada setup yang memenuhi aturan saat ini. Mira tidak memaksa rencana; tunggu harga membentuk setup atau isi rencana manual.';
  } else if (invalidationTooFar || !preview) {
    const dist = Math.abs(rp(last.close) - rp(best.invalidation - (best.side === 'BUY' ? 1 : -1) * 0.15 * atr));
    noSetupReason = `Invalidasi setup terlalu jauh (${fp(dist, dec)}, di atas 3 ATR). Risiko tidak sebanding; rencana dilewati.`;
  } else {
    plan = preview;
    findings.push({
      stage: 3,
      label: 'Rencana tersusun',
      status: 'PASS',
      detail: `${best.side} entry ${formatDayTradePrice(plan.entry, spec.symbol)} · SL ${formatDayTradePrice(plan.stopLoss, spec.symbol)} di balik invalidasi · TP ${formatDayTradePrice(plan.takeProfit, spec.symbol)}. Masih bisa diedit manual.`,
    });
  }

  // Sinkronisasi kartu: kandidat lolos skor selalu menentukan arah+setup;
  // tanpa kandidat, arah condong bias dominan H1/M15/M5 (bobot 40/35/25),
  // semua netral/imbang = tidak dipaksa.
  let sync: LiveAnalysisSync;
  if (best && best.score >= LIVE_ANALYSIS_MIN_SCORE) {
    const nx = nextDayTradeSessionOpen(args.nowMs);
    sync = {
      side: best.side,
      setup: best.setup,
      held: !plan,
      heldReason: plan ? null : noSetupReason,
      lean: false,
      preview,
      label: plan
        ? `Arah ${best.side} dari Analisis Live`
        : !sessionOpen
          ? `Arah ${best.side} dari Analisis Live · rencana ditahan: sesi tutup, coba lagi ${nx.label} ${nx.jakartaLabel}`
          : confluence.counterTrend
            ? `Arah ${best.side} dari Analisis Live · rencana ditahan: melawan bias H1`
            : `Arah ${best.side} dari Analisis Live · rencana ditahan: invalidasi terlalu jauh`,
    };
  } else {
    const weights: Array<[LiveTimeframe, number]> = [['H1', 40], ['M15', 35], ['M5', 25]];
    let buyScore = 0;
    let sellScore = 0;
    for (const [tf, w] of weights) {
      const bias = timeframes.find((t) => t.tf === tf)?.bias;
      if (bias === 'BUY') buyScore += w;
      else if (bias === 'SELL') sellScore += w;
    }
    const leanSide: DayTradeSide | null =
      buyScore > sellScore ? 'BUY' : sellScore > buyScore ? 'SELL' : null;
    sync = {
      side: leanSide,
      setup: null,
      held: true,
      heldReason: noSetupReason,
      lean: leanSide !== null,
      preview: null,
      label: leanSide
        ? `Condong ${leanSide} dari bias H1/M15/M5 · belum ada setup, entry belum disusun`
        : 'Netral — belum ada arah dari Analisis Live',
    };
  }
  if (!plan) {
    findings.push({
      stage: 3,
      label: 'Keputusan Mira',
      status: 'WARN',
      detail: noSetupReason || 'Belum ada setup, tunggu.',
    });
  }

  findings.push({
    stage: 3,
    label: 'Keselarasan H1 · M15 · M5',
    status: confluence.counterTrend ? 'WARN' : confluence.aligned ? 'PASS' : 'WARN',
    detail: `${confluence.label}. ${confluence.detail}`,
  });

  return {
    ok: true,
    dataTimeMs,
    serverTimeMs: args.nowMs,
    price: last.close,
    symbol: spec.symbol,
    session: args.session,
    sessionOpen,
    trend,
    atr: roundPrice(atr, spec.symbol),
    swings: swings.slice(-14),
    trendline: annotation.trendline,
    support: annotation.support,
    resistance: annotation.resistance,
    fibonacci: fib,
    pattern,
    findings,
    plan,
    noSetupReason,
    sync,
    windowStartIndex: closed.length - windowCandles.length,
    timeframes,
    confluence,
  };
}
