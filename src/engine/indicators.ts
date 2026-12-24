import type {
  Candle,
  CustomEntryConfirmation,
  CustomIndicatorRule,
  IndicatorKind,
} from '../types/trading.ts';

export interface TechnicalSnapshot {
  rsi: number;
  ema20: number;
  ema50: number;
  atr: number;
  bbUpper: number;
  bbLower: number;
  bbMiddle: number;
}

export function computeSMA(values: number[], period: number): number[] {
  const safePeriod = Math.max(1, Math.round(period));
  const out: number[] = [];
  let running = 0;
  for (let i = 0; i < values.length; i++) {
    running += values[i];
    if (i >= safePeriod) {
      running -= values[i - safePeriod];
    }
    const denom = i < safePeriod ? i + 1 : safePeriod;
    out.push(running / denom);
  }
  return out;
}

export function computeEMA(values: number[], period: number): number[] {
  if (values.length === 0) return [];
  const safePeriod = Math.max(1, Math.round(period));
  const k = 2 / (safePeriod + 1);
  const ema: number[] = [values[0]];
  for (let i = 1; i < values.length; i++) {
    ema.push(values[i] * k + ema[i - 1] * (1 - k));
  }
  return ema;
}

export function computeRSISeries(closes: number[], period = 14): number[] {
  const safePeriod = Math.max(2, Math.round(period));
  const out: number[] = [];
  if (closes.length === 0) return out;
  out.push(50);

  let avgGain = 0;
  let avgLoss = 0;
  for (let i = 1; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    const gain = diff > 0 ? diff : 0;
    const loss = diff < 0 ? -diff : 0;

    if (i <= safePeriod) {
      avgGain += gain / safePeriod;
      avgLoss += loss / safePeriod;
    } else {
      avgGain = (avgGain * (safePeriod - 1) + gain) / safePeriod;
      avgLoss = (avgLoss * (safePeriod - 1) + loss) / safePeriod;
    }

    if (i < safePeriod) {
      out.push(50);
    } else if (avgLoss === 0) {
      out.push(100);
    } else {
      const rs = avgGain / avgLoss;
      out.push(Number((100 - 100 / (1 + rs)).toFixed(2)));
    }
  }
  return out;
}

export function computeMACDSeries(
  closes: number[],
  fast = 12,
  slow = 26,
  signalPeriod = 9
): { line: number[]; signal: number[] } {
  const emaFast = computeEMA(closes, fast);
  const emaSlow = computeEMA(closes, slow);
  const line = closes.map((_, i) => (emaFast[i] ?? 0) - (emaSlow[i] ?? 0));
  const signal = computeEMA(line, signalPeriod);
  return { line, signal };
}

export function computeBollingerSeries(
  closes: number[],
  period = 20,
  mult = 2
): { upper: number[]; middle: number[]; lower: number[] } {
  const safePeriod = Math.max(2, Math.round(period));
  const upper: number[] = [];
  const middle: number[] = [];
  const lower: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    const start = Math.max(0, i - safePeriod + 1);
    const slice = closes.slice(start, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / slice.length;
    const variance = slice.reduce((a, b) => a + (b - mean) ** 2, 0) / slice.length;
    const sd = Math.sqrt(variance);
    middle.push(mean);
    upper.push(mean + mult * sd);
    lower.push(mean - mult * sd);
  }
  return { upper, middle, lower };
}


// ---------------------------------------------------------------------------
// Indikator lengkap bot CUSTOM (24 Des 2026): Ichimoku, VWAP, Supertrend,
// ATR, Stochastic, ADX, CCI, Williams %R, Donchian, Keltner, Parabolic SAR.
// Semua dihitung dari candle broker (OHLCV). Periode per aturan:
// - Ichimoku: Tenkan(9) Kijun(26) Senkou A basis Kijun(26, geser 26)
//   Senkou B(52, geser 26) Chikou = harga 26 candle lalu (kausal, tanpa
//   lookahead: Harga x Chikou = harga menembus harga 26 candle lalu).
// - VWAP bergulir (rolling) periode candle, harga tipikal x volume tick.
// - Supertrend: ATR Wilder periode x 3. Keltner: EMA(p) +/- 2xATR(p).
// - Donchian: kanal p candle SEBELUMNYA (tanpa candle berjalan) supaya
//   breakout Harga x Upper/Lower benar-benar bisa terpicu.
// - Parabolic SAR standar AF 0,02 langkah 0,02 maks 0,20 (periode diabaikan).
// Nilai NaN selama masa pemanasan (data belum cukup) — sinyal tidak terpicu.
// ---------------------------------------------------------------------------

function toCandles(input: Candle[] | number[]): Candle[] {
  if (input.length === 0) return [];
  if (typeof input[0] === 'number') {
    return (input as number[]).map((close, i) => ({
      time: i * 60, open: close, high: close, low: close, close, volume: 0,
    }));
  }
  return input as Candle[];
}

function rollingHighest(values: number[], period: number): number[] {
  return values.map((_, i) => {
    if (i < period - 1) return NaN;
    let m = -Infinity;
    for (let j = i - period + 1; j <= i; j++) m = Math.max(m, values[j]);
    return m;
  });
}

function rollingLowest(values: number[], period: number): number[] {
  return values.map((_, i) => {
    if (i < period - 1) return NaN;
    let m = Infinity;
    for (let j = i - period + 1; j <= i; j++) m = Math.min(m, values[j]);
    return m;
  });
}

function midpointSeries(candles: Candle[], period: number): number[] {
  const hh = rollingHighest(candles.map((c) => c.high), period);
  const ll = rollingLowest(candles.map((c) => c.low), period);
  return hh.map((h, i) => (Number.isFinite(h) && Number.isFinite(ll[i]) ? (h + ll[i]) / 2 : NaN));
}

export interface IchimokuSeries {
  tenkan: number[];
  kijun: number[];
  senkouA: number[];
  senkouB: number[];
  chikou: number[];
}

/** Ichimoku standar 9/26/52 geser 26; basis = periode Kijun. */
export function computeIchimokuSeries(candles: Candle[], basis = 26): IchimokuSeries {
  const kijunPeriod = Math.max(2, Math.round(basis));
  const tenkanPeriod = Math.max(2, Math.round((kijunPeriod * 9) / 26));
  const senkouBPeriod = kijunPeriod * 2;
  const tenkan = midpointSeries(candles, tenkanPeriod);
  const kijun = midpointSeries(candles, kijunPeriod);
  const senkouBRaw = midpointSeries(candles, senkouBPeriod);
  const senkouA = candles.map((_, i) => {
    const j = i - kijunPeriod;
    return j >= 0 && Number.isFinite(tenkan[j]) && Number.isFinite(kijun[j])
      ? (tenkan[j] + kijun[j]) / 2
      : NaN;
  });
  const senkouB = candles.map((_, i) => {
    const j = i - kijunPeriod;
    return j >= 0 ? senkouBRaw[j] : NaN;
  });
  const chikou = candles.map((_, i) =>
    i - kijunPeriod >= 0 ? candles[i - kijunPeriod].close : NaN
  );
  return { tenkan, kijun, senkouA, senkouB, chikou };
}

export function computeVWAPSeries(candles: Candle[], period = 20): number[] {
  const p = Math.max(1, Math.round(period));
  return candles.map((_, i) => {
    const start = Math.max(0, i - p + 1);
    let pv = 0;
    let vol = 0;
    for (let j = start; j <= i; j++) {
      const c = candles[j];
      const typical = (c.high + c.low + c.close) / 3;
      const w = c.volume > 0 ? c.volume : 1;
      pv += typical * w;
      vol += w;
    }
    return vol > 0 ? pv / vol : NaN;
  });
}

function trueRanges(candles: Candle[]): number[] {
  return candles.map((c, i) => {
    if (i === 0) return c.high - c.low;
    const prevClose = candles[i - 1].close;
    return Math.max(c.high - c.low, Math.abs(c.high - prevClose), Math.abs(c.low - prevClose));
  });
}

/** ATR Wilder (RMA true range). */
export function computeATRSeries(candles: Candle[], period = 14): number[] {
  const p = Math.max(1, Math.round(period));
  const tr = trueRanges(candles);
  const out: number[] = [];
  let atr = NaN;
  for (let i = 0; i < candles.length; i++) {
    if (i < p - 1) {
      out.push(NaN);
    } else if (i === p - 1) {
      atr = tr.slice(0, p).reduce((a, b) => a + b, 0) / p;
      out.push(atr);
    } else {
      atr = (atr * (p - 1) + tr[i]) / p;
      out.push(atr);
    }
  }
  return out;
}

export function computeSupertrendSeries(
  candles: Candle[],
  period = 10,
  multiplier = 3
): number[] {
  const atr = computeATRSeries(candles, period);
  const out: number[] = [];
  let finalUpper = NaN;
  let finalLower = NaN;
  let trendUp = true;
  for (let i = 0; i < candles.length; i++) {
    const c = candles[i];
    if (!Number.isFinite(atr[i])) {
      out.push(NaN);
      continue;
    }
    const mid = (c.high + c.low) / 2;
    const basicUpper = mid + multiplier * atr[i];
    const basicLower = mid - multiplier * atr[i];
    if (!Number.isFinite(finalUpper)) {
      finalUpper = basicUpper;
      finalLower = basicLower;
      trendUp = c.close >= mid;
    } else {
      const prevClose = candles[i - 1].close;
      finalUpper =
        basicUpper < finalUpper || prevClose > finalUpper ? basicUpper : finalUpper;
      finalLower =
        basicLower > finalLower || prevClose < finalLower ? basicLower : finalLower;
      if (trendUp && c.close < finalLower) trendUp = false;
      else if (!trendUp && c.close > finalUpper) trendUp = true;
    }
    out.push(trendUp ? finalLower : finalUpper);
  }
  return out;
}

export function computeStochasticSeries(
  candles: Candle[],
  period = 14
): { k: number[]; d: number[] } {
  const p = Math.max(1, Math.round(period));
  const hh = rollingHighest(candles.map((c) => c.high), p);
  const ll = rollingLowest(candles.map((c) => c.low), p);
  const k = candles.map((c, i) => {
    if (!Number.isFinite(hh[i]) || !Number.isFinite(ll[i])) return NaN;
    const range = hh[i] - ll[i];
    return range === 0 ? 50 : (100 * (c.close - ll[i])) / range;
  });
  const d = k.map((_, i) => {
    if (i < 2 || !Number.isFinite(k[i]) || !Number.isFinite(k[i - 1]) || !Number.isFinite(k[i - 2])) {
      return NaN;
    }
    return (k[i] + k[i - 1] + k[i - 2]) / 3;
  });
  return { k, d };
}

export interface ADXSeries {
  adx: number[];
  plusDI: number[];
  minusDI: number[];
}

/** ADX Wilder beserta +DI/-DI. */
export function computeADXSeries(candles: Candle[], period = 14): ADXSeries {
  const p = Math.max(1, Math.round(period));
  const n = candles.length;
  const adx: number[] = new Array(n).fill(NaN);
  const plusDI: number[] = new Array(n).fill(NaN);
  const minusDI: number[] = new Array(n).fill(NaN);
  if (n < 2) return { adx, plusDI, minusDI };
  const tr = trueRanges(candles);
  let smoothTR = 0;
  let smoothPlus = 0;
  let smoothMinus = 0;
  let dxSum = 0;
  let dxCount = 0;
  let adxValue = NaN;
  for (let i = 1; i < n; i++) {
    const up = candles[i].high - candles[i - 1].high;
    const down = candles[i - 1].low - candles[i].low;
    const plusDM = up > down && up > 0 ? up : 0;
    const minusDM = down > up && down > 0 ? down : 0;
    if (i <= p) {
      smoothTR += tr[i];
      smoothPlus += plusDM;
      smoothMinus += minusDM;
      if (i < p) continue;
    } else {
      smoothTR = smoothTR - smoothTR / p + tr[i];
      smoothPlus = smoothPlus - smoothPlus / p + plusDM;
      smoothMinus = smoothMinus - smoothMinus / p + minusDM;
    }
    if (smoothTR === 0) continue;
    const pDI = (100 * smoothPlus) / smoothTR;
    const mDI = (100 * smoothMinus) / smoothTR;
    plusDI[i] = pDI;
    minusDI[i] = mDI;
    const denom = pDI + mDI;
    const dx = denom === 0 ? 0 : (100 * Math.abs(pDI - mDI)) / denom;
    if (!Number.isFinite(adxValue)) {
      dxSum += dx;
      dxCount += 1;
      if (dxCount === p) {
        adxValue = dxSum / p;
        adx[i] = adxValue;
      }
    } else {
      adxValue = (adxValue * (p - 1) + dx) / p;
      adx[i] = adxValue;
    }
  }
  return { adx, plusDI, minusDI };
}

export function computeCCISeries(candles: Candle[], period = 20): number[] {
  const p = Math.max(1, Math.round(period));
  const typical = candles.map((c) => (c.high + c.low + c.close) / 3);
  return typical.map((tp, i) => {
    if (i < p - 1) return NaN;
    const slice = typical.slice(i - p + 1, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / p;
    const meanDev = slice.reduce((a, b) => a + Math.abs(b - mean), 0) / p;
    return meanDev === 0 ? 0 : (tp - mean) / (0.015 * meanDev);
  });
}

export function computeWilliamsRSeries(candles: Candle[], period = 14): number[] {
  const p = Math.max(1, Math.round(period));
  const hh = rollingHighest(candles.map((c) => c.high), p);
  const ll = rollingLowest(candles.map((c) => c.low), p);
  return candles.map((c, i) => {
    if (!Number.isFinite(hh[i]) || !Number.isFinite(ll[i])) return NaN;
    const range = hh[i] - ll[i];
    return range === 0 ? -50 : (-100 * (hh[i] - c.close)) / range;
  });
}

export function computeDonchianSeries(
  candles: Candle[],
  period = 20
): { upper: number[]; middle: number[]; lower: number[] } {
  const p = Math.max(1, Math.round(period));
  const upper: number[] = [];
  const middle: number[] = [];
  const lower: number[] = [];
  for (let i = 0; i < candles.length; i++) {
    if (i < p) {
      upper.push(NaN); middle.push(NaN); lower.push(NaN);
      continue;
    }
    let hh = -Infinity;
    let ll = Infinity;
    for (let j = i - p; j < i; j++) {
      hh = Math.max(hh, candles[j].high);
      ll = Math.min(ll, candles[j].low);
    }
    upper.push(hh);
    lower.push(ll);
    middle.push((hh + ll) / 2);
  }
  return { upper, middle, lower };
}

export function computeKeltnerSeries(
  candles: Candle[],
  period = 20,
  multiplier = 2
): { upper: number[]; middle: number[]; lower: number[] } {
  const closes = candles.map((c) => c.close);
  const middle = computeEMA(closes, period);
  const atr = computeATRSeries(candles, period);
  const upper = middle.map((m, i) => (Number.isFinite(atr[i]) ? m + multiplier * atr[i] : NaN));
  const lower = middle.map((m, i) => (Number.isFinite(atr[i]) ? m - multiplier * atr[i] : NaN));
  return { upper, middle, lower };
}

/** Parabolic SAR standar (AF awal 0,02, langkah 0,02, maks 0,20). */
export function computeParabolicSARSeries(candles: Candle[]): number[] {
  const out: number[] = [];
  if (candles.length === 0) return out;
  let long = candles.length > 1 ? candles[1].close >= candles[0].close : true;
  let sar = long ? candles[0].low : candles[0].high;
  let extreme = long ? candles[0].high : candles[0].low;
  let af = 0.02;
  out.push(sar);
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    sar = sar + af * (extreme - sar);
    if (long) {
      sar = Math.min(sar, candles[i - 1].low, i >= 2 ? candles[i - 2].low : candles[i - 1].low);
      if (c.low < sar) {
        long = false;
        sar = extreme;
        extreme = c.low;
        af = 0.02;
      } else if (c.high > extreme) {
        extreme = c.high;
        af = Math.min(0.2, af + 0.02);
      }
    } else {
      sar = Math.max(sar, candles[i - 1].high, i >= 2 ? candles[i - 2].high : candles[i - 1].high);
      if (c.high > sar) {
        long = true;
        sar = extreme;
        extreme = c.high;
        af = 0.02;
      } else if (c.low < extreme) {
        extreme = c.low;
        af = Math.min(0.2, af + 0.02);
      }
    }
    out.push(sar);
  }
  return out;
}

/** Periode bawaan tiap indikator saat dipilih di UI/draf. */
export function defaultIndicatorPeriod(kind: IndicatorKind): number {
  switch (kind) {
    case 'PRICE': return 1;
    case 'EMA': return 21;
    case 'SMA': return 20;
    case 'MACD_LINE': return 12;
    case 'MACD_SIGNAL': return 9;
    case 'RSI': return 14;
    case 'BB_UPPER': case 'BB_MIDDLE': case 'BB_LOWER': return 20;
    case 'ICHIMOKU_TENKAN': return 9;
    case 'ICHIMOKU_KIJUN': return 26;
    case 'ICHIMOKU_SENKOU_A': return 26;
    case 'ICHIMOKU_SENKOU_B': return 52;
    case 'ICHIMOKU_CHIKOU': return 26;
    case 'VWAP': return 20;
    case 'SUPERTREND': return 10;
    case 'ATR': return 14;
    case 'STOCH_K': case 'STOCH_D': return 14;
    case 'ADX': case 'ADX_PLUS_DI': case 'ADX_MINUS_DI': return 14;
    case 'CCI': return 20;
    case 'WILLIAMS_R': return 14;
    case 'DONCHIAN_UPPER': case 'DONCHIAN_MIDDLE': case 'DONCHIAN_LOWER': return 20;
    case 'KELTNER_UPPER': case 'KELTNER_MIDDLE': case 'KELTNER_LOWER': return 20;
    case 'PARABOLIC_SAR': return 1;
    default: return 14;
  }
}


export function computeIndicatorSeries(
  input: Candle[] | number[],
  kind: IndicatorKind,
  period: number
): number[] {
  const candles = toCandles(input);
  const closes = candles.map((c) => c.close);
  switch (kind) {
    case 'PRICE':
      return closes;
    case 'EMA':
      return computeEMA(closes, period);
    case 'SMA':
      return computeSMA(closes, period);
    case 'RSI':
      return computeRSISeries(closes, period);
    case 'MACD_LINE':
      return computeMACDSeries(closes).line;
    case 'MACD_SIGNAL':
      return computeMACDSeries(closes).signal;
    case 'BB_UPPER':
      return computeBollingerSeries(closes, period).upper;
    case 'BB_MIDDLE':
      return computeBollingerSeries(closes, period).middle;
    case 'BB_LOWER':
      return computeBollingerSeries(closes, period).lower;
    case 'ICHIMOKU_TENKAN':
      return midpointSeries(candles, Math.max(1, Math.round(period)));
    case 'ICHIMOKU_KIJUN':
      return midpointSeries(candles, Math.max(1, Math.round(period)));
    case 'ICHIMOKU_SENKOU_A':
      return computeIchimokuSeries(candles, period).senkouA;
    case 'ICHIMOKU_SENKOU_B':
      return computeIchimokuSeries(candles, Math.max(2, Math.round(period / 2))).senkouB;
    case 'ICHIMOKU_CHIKOU': {
      const lag = Math.max(1, Math.round(period));
      return candles.map((_, i) => (i - lag >= 0 ? candles[i - lag].close : NaN));
    }
    case 'VWAP':
      return computeVWAPSeries(candles, period);
    case 'SUPERTREND':
      return computeSupertrendSeries(candles, period);
    case 'ATR':
      return computeATRSeries(candles, period);
    case 'STOCH_K':
      return computeStochasticSeries(candles, period).k;
    case 'STOCH_D':
      return computeStochasticSeries(candles, period).d;
    case 'ADX':
      return computeADXSeries(candles, period).adx;
    case 'ADX_PLUS_DI':
      return computeADXSeries(candles, period).plusDI;
    case 'ADX_MINUS_DI':
      return computeADXSeries(candles, period).minusDI;
    case 'CCI':
      return computeCCISeries(candles, period);
    case 'WILLIAMS_R':
      return computeWilliamsRSeries(candles, period);
    case 'DONCHIAN_UPPER':
      return computeDonchianSeries(candles, period).upper;
    case 'DONCHIAN_MIDDLE':
      return computeDonchianSeries(candles, period).middle;
    case 'DONCHIAN_LOWER':
      return computeDonchianSeries(candles, period).lower;
    case 'KELTNER_UPPER':
      return computeKeltnerSeries(candles, period).upper;
    case 'KELTNER_MIDDLE':
      return computeKeltnerSeries(candles, period).middle;
    case 'KELTNER_LOWER':
      return computeKeltnerSeries(candles, period).lower;
    case 'PARABOLIC_SAR':
      return computeParabolicSARSeries(candles);
    default:
      return closes;
  }
}

export interface PreparedCustomSeries {
  fast: number[];
  slow: number[];
}

export function prepareCustomSeries(
  input: Candle[] | number[],
  rule: CustomIndicatorRule
): PreparedCustomSeries {
  const fast = computeIndicatorSeries(input, rule.fastIndicator, rule.fastPeriod);
  const slowKind: IndicatorKind =
    rule.fastIndicator === 'MACD_LINE' ? 'MACD_SIGNAL' : rule.slowIndicator;
  const slow = computeIndicatorSeries(input, slowKind, rule.slowPeriod);
  return { fast, slow };
}

export function evaluateCustomSignalAtBar(
  series: PreparedCustomSeries,
  barIndex: number,
  rule: CustomIndicatorRule
): 'BUY' | 'SELL' | null {
  if (barIndex < 2 || barIndex >= series.fast.length) return null;

  const prevFast = series.fast[barIndex - 1];
  const currFast = series.fast[barIndex];

  if (rule.fastIndicator === 'RSI') {
    const buySignal = prevFast <= rule.rsiOversold && currFast > rule.rsiOversold;
    const sellSignal = prevFast >= rule.rsiOverbought && currFast < rule.rsiOverbought;
    if (buySignal && rule.crossDirection !== 'SELL_ONLY') return 'BUY';
    if (sellSignal && rule.crossDirection !== 'BUY_ONLY') return 'SELL';
    return null;
  }

  const prevSlow = series.slow[barIndex - 1];
  const currSlow = series.slow[barIndex];
  const crossedAbove = prevFast <= prevSlow && currFast > currSlow;
  const crossedBelow = prevFast >= prevSlow && currFast < currSlow;

  if (crossedAbove && rule.crossDirection !== 'SELL_ONLY') return 'BUY';
  if (crossedBelow && rule.crossDirection !== 'BUY_ONLY') return 'SELL';
  return null;
}


// ---------------------------------------------------------------------------
// Konfirmasi entry bot CUSTOM (Advanced/Pro)
// ---------------------------------------------------------------------------

export const INDICATOR_KINDS: IndicatorKind[] = [
  'PRICE', 'EMA', 'SMA', 'MACD_LINE', 'MACD_SIGNAL', 'RSI',
  'BB_UPPER', 'BB_MIDDLE', 'BB_LOWER',
  'ICHIMOKU_TENKAN', 'ICHIMOKU_KIJUN', 'ICHIMOKU_SENKOU_A',
  'ICHIMOKU_SENKOU_B', 'ICHIMOKU_CHIKOU',
  'VWAP', 'SUPERTREND', 'ATR', 'STOCH_K', 'STOCH_D',
  'ADX', 'ADX_PLUS_DI', 'ADX_MINUS_DI', 'CCI', 'WILLIAMS_R',
  'DONCHIAN_UPPER', 'DONCHIAN_MIDDLE', 'DONCHIAN_LOWER',
  'KELTNER_UPPER', 'KELTNER_MIDDLE', 'KELTNER_LOWER',
  'PARABOLIC_SAR',
];

function clampPeriod(raw: unknown, fallback: number): number {
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n)) return fallback;
  return Math.min(500, Math.max(1, n));
}

/** Bersihkan konfirmasi dari data tersimpan/API; maks 4 (batas Pro). */
export function normalizeConfirmations(raw: unknown): CustomEntryConfirmation[] {
  if (!Array.isArray(raw)) return [];
  const out: CustomEntryConfirmation[] = [];
  for (const item of raw.slice(0, 4)) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const indicator = INDICATOR_KINDS.includes(c.indicator as IndicatorKind)
      ? (c.indicator as IndicatorKind)
      : 'RSI';
    const compareIndicator = INDICATOR_KINDS.includes(c.compareIndicator as IndicatorKind)
      ? (c.compareIndicator as IndicatorKind)
      : 'EMA';
    const value = Number(c.value);
    out.push({
      id: String(c.id || `conf-${out.length + 1}`).slice(0, 64),
      indicator,
      period: clampPeriod(c.period, defaultIndicatorPeriod(indicator)),
      operator: c.operator === 'BELOW' ? 'BELOW' : 'ABOVE',
      compareKind: c.compareKind === 'INDICATOR' ? 'INDICATOR' : 'VALUE',
      value: Number.isFinite(value) ? Math.min(1e9, Math.max(-1e9, value)) : 50,
      compareIndicator,
      comparePeriod: clampPeriod(c.comparePeriod, defaultIndicatorPeriod(compareIndicator)),
      appliesTo: c.appliesTo === 'BUY' || c.appliesTo === 'SELL' ? c.appliesTo : 'BOTH',
    });
  }
  return out;
}

export interface ConfirmationState {
  confirmation: CustomEntryConfirmation;
  /** Berlaku untuk arah entry yang sedang dinilai. */
  applicable: boolean;
  satisfied: boolean;
  leftValue: number;
  rightValue: number;
}

/**
 * Nilai semua konfirmasi pada satu candle. `side` menentukan konfirmasi
 * mana yang berlaku (BUY/SELL/BOTH); tanpa side semua dianggap berlaku
 * untuk tampilan keadaan saat ini.
 */
export function evaluateConfirmationsAtBar(
  input: Candle[] | number[],
  confirmations: CustomEntryConfirmation[] | undefined,
  barIndex: number,
  side?: 'BUY' | 'SELL'
): ConfirmationState[] {
  const list = normalizeConfirmations(confirmations);
  return list.map((confirmation) => {
    const leftSeries = computeIndicatorSeries(input, confirmation.indicator, confirmation.period);
    const leftValue = leftSeries[barIndex] ?? NaN;
    const rightValue =
      confirmation.compareKind === 'INDICATOR'
        ? (computeIndicatorSeries(input, confirmation.compareIndicator, confirmation.comparePeriod)[
            barIndex
          ] ?? NaN)
        : confirmation.value;
    const applicable =
      !side || confirmation.appliesTo === 'BOTH' || confirmation.appliesTo === side;
    const satisfied =
      Number.isFinite(leftValue) &&
      Number.isFinite(rightValue) &&
      (confirmation.operator === 'ABOVE' ? leftValue > rightValue : leftValue < rightValue);
    return { confirmation, applicable, satisfied, leftValue, rightValue };
  });
}

/**
 * Sinyal entry lengkap: aturan utama terpicu DAN semua konfirmasi yang
 * berlaku terpenuhi pada candle tertutup yang sama. Bila konfirmasi belum
 * terpenuhi saat perpotongan terjadi, entry dilewati (tidak ditunda),
 * supaya perilaku bot mudah ditebak pengguna.
 */
export function evaluateCustomEntryAtBar(
  input: Candle[] | number[],
  series: PreparedCustomSeries,
  barIndex: number,
  rule: CustomIndicatorRule
): 'BUY' | 'SELL' | null {
  const main = evaluateCustomSignalAtBar(series, barIndex, rule);
  if (!main) return null;
  const states = evaluateConfirmationsAtBar(input, rule.confirmations, barIndex, main);
  return states.every((st) => !st.applicable || st.satisfied) ? main : null;
}

export function formatConfirmationLabel(c: CustomEntryConfirmation): string {
  const left = formatIndicatorLabel(c.indicator, c.period);
  const right =
    c.compareKind === 'INDICATOR'
      ? formatIndicatorLabel(c.compareIndicator, c.comparePeriod)
      : String(c.value);
  return `${left} ${c.operator === 'ABOVE' ? '>' : '<'} ${right}`;
}

export function getLatestCustomIndicatorState(
  candles: Candle[],
  rule: CustomIndicatorRule,
  decimals: number
): {
  fastValue: number;
  slowValue: number;
  signal: 'BUY' | 'SELL' | null;
  /** Sinyal aturan utama sebelum konfirmasi entry. */
  mainSignal: 'BUY' | 'SELL' | null;
  /** Keadaan konfirmasi pada candle tertutup terakhir. */
  confirmations: ConfirmationState[];
  confirmedBarTime: number;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
} {
  if (candles.length < 5) {
    return {
      fastValue: 0,
      slowValue: 0,
      signal: null,
      mainSignal: null,
      confirmations: [],
      confirmedBarTime: 0,
      bias: 'NEUTRAL',
    };
  }
  const closes = candles.map((c) => c.close);
  const series = prepareCustomSeries(candles, rule);
  const lastIdx = closes.length - 1;
  const confirmedIdx = lastIdx - 1;
  const fastRaw = series.fast[lastIdx] ?? 0;
  const slowRaw = series.slow[lastIdx] ?? 0;

  // Evaluate crossover strictly on the most recently CLOSED candle to avoid intra-bar tick noise.
  // Konfirmasi entry (Advanced/Pro) dinilai pada candle tertutup yang sama:
  // entry hanya lolos bila semua konfirmasi arah itu terpenuhi.
  const mainSignal = evaluateCustomSignalAtBar(series, confirmedIdx, rule);
  const confirmations = evaluateConfirmationsAtBar(
    candles,
    rule.confirmations,
    confirmedIdx,
    mainSignal ?? undefined
  );
  const signal =
    mainSignal && confirmations.every((st) => !st.applicable || st.satisfied)
      ? mainSignal
      : null;
  const confirmedBarTime = candles[confirmedIdx]?.time ?? 0;

  const oscillatorKinds: IndicatorKind[] = [
    'RSI', 'STOCH_K', 'STOCH_D', 'ADX', 'ADX_PLUS_DI', 'ADX_MINUS_DI', 'CCI', 'WILLIAMS_R',
  ];
  const indDecimals = oscillatorKinds.includes(rule.fastIndicator)
    ? 2
    : rule.fastIndicator === 'MACD_LINE'
      ? Math.min(5, decimals + 2)
      : decimals;

  let bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL' = 'NEUTRAL';
  if (rule.fastIndicator === 'RSI') {
    if (fastRaw <= rule.rsiOversold + 5) bias = 'BULLISH';
    else if (fastRaw >= rule.rsiOverbought - 5) bias = 'BEARISH';
  } else {
    if (fastRaw > slowRaw) bias = 'BULLISH';
    else if (fastRaw < slowRaw) bias = 'BEARISH';
  }

  return {
    fastValue: Number.isFinite(fastRaw) ? Number(fastRaw.toFixed(indDecimals)) : 0,
    slowValue: Number.isFinite(slowRaw) ? Number(slowRaw.toFixed(indDecimals)) : 0,
    signal,
    mainSignal,
    confirmations,
    confirmedBarTime,
    bias,
  };
}

export function formatIndicatorLabel(kind: IndicatorKind, period: number): string {
  switch (kind) {
    case 'PRICE': return 'Harga';
    case 'EMA': return `EMA(${period})`;
    case 'SMA': return `SMA(${period})`;
    case 'RSI': return `RSI(${period})`;
    case 'MACD_LINE': return 'MACD(12,26)';
    case 'MACD_SIGNAL': return 'Signal(9)';
    case 'BB_UPPER': return `Bollinger Atas(${period})`;
    case 'BB_MIDDLE': return `Bollinger Tengah(${period})`;
    case 'BB_LOWER': return `Bollinger Bawah(${period})`;
    case 'ICHIMOKU_TENKAN': return `Tenkan Ichimoku(${period})`;
    case 'ICHIMOKU_KIJUN': return `Kijun Ichimoku(${period})`;
    case 'ICHIMOKU_SENKOU_A': return `Senkou A / Kumo Atas(${period})`;
    case 'ICHIMOKU_SENKOU_B': return `Senkou B / Kumo Bawah(${period})`;
    case 'ICHIMOKU_CHIKOU': return `Chikou Ichimoku(${period})`;
    case 'VWAP': return `VWAP(${period})`;
    case 'SUPERTREND': return `Supertrend(${period})`;
    case 'ATR': return `ATR(${period})`;
    case 'STOCH_K': return `Stochastic %K(${period})`;
    case 'STOCH_D': return `Stochastic %D(${period})`;
    case 'ADX': return `ADX(${period})`;
    case 'ADX_PLUS_DI': return `+DI(${period})`;
    case 'ADX_MINUS_DI': return `-DI(${period})`;
    case 'CCI': return `CCI(${period})`;
    case 'WILLIAMS_R': return `Williams %R(${period})`;
    case 'DONCHIAN_UPPER': return `Donchian Atas(${period})`;
    case 'DONCHIAN_MIDDLE': return `Donchian Tengah(${period})`;
    case 'DONCHIAN_LOWER': return `Donchian Bawah(${period})`;
    case 'KELTNER_UPPER': return `Keltner Atas(${period})`;
    case 'KELTNER_MIDDLE': return `Keltner Tengah(${period})`;
    case 'KELTNER_LOWER': return `Keltner Bawah(${period})`;
    case 'PARABOLIC_SAR': return 'Parabolic SAR';
    default: return kind;
  }
}

export function formatCustomRuleSummary(rule: CustomIndicatorRule): string {
  let base: string;
  if (rule.fastIndicator === 'RSI') {
    base = `RSI(${rule.fastPeriod}) [${rule.rsiOversold}/${rule.rsiOverbought}]`;
  } else if (rule.fastIndicator === 'MACD_LINE') {
    base = 'MACD(12,26) × Signal(9)';
  } else {
    base = `${formatIndicatorLabel(rule.fastIndicator, rule.fastPeriod)} × ${formatIndicatorLabel(rule.slowIndicator, rule.slowPeriod)}`;
  }
  const confs = normalizeConfirmations(rule.confirmations);
  if (confs.length === 0) return base;
  return `${base} + ${confs.map(formatConfirmationLabel).join(' + ')}`;
}

export function computeRSI(closes: number[], period = 14): number {
  const series = computeRSISeries(closes, period);
  return series[series.length - 1] ?? 50;
}

export function computeATR(candles: Candle[], period = 14): number {
  if (candles.length < 2) return 0;
  const trs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const prevClose = candles[i - 1].close;
    const { high, low } = candles[i];
    const tr = Math.max(high - low, Math.abs(high - prevClose), Math.abs(low - prevClose));
    trs.push(tr);
  }
  const slice = trs.slice(-period);
  const avg = slice.reduce((a, b) => a + b, 0) / slice.length;
  return avg;
}

export function computeTechnicalSnapshot(candles: Candle[], decimals: number): TechnicalSnapshot {
  if (candles.length === 0) {
    return { rsi: 50, ema20: 0, ema50: 0, atr: 0, bbUpper: 0, bbLower: 0, bbMiddle: 0 };
  }
  const closes = candles.map((c) => c.close);
  const ema20Arr = computeEMA(closes, 20);
  const ema50Arr = computeEMA(closes, 50);
  const rsi = computeRSI(closes, 14);
  const atr = computeATR(candles, 14);

  const window20 = closes.slice(-20);
  const mean20 = window20.reduce((a, b) => a + b, 0) / window20.length;
  const variance = window20.reduce((a, b) => a + (b - mean20) ** 2, 0) / window20.length;
  const stdDev = Math.sqrt(variance);

  const round = (n: number) => Number(n.toFixed(decimals));
  return {
    rsi,
    ema20: round(ema20Arr[ema20Arr.length - 1]),
    ema50: round(ema50Arr[ema50Arr.length - 1]),
    atr: Number(atr.toFixed(decimals)),
    bbMiddle: round(mean20),
    bbUpper: round(mean20 + 2 * stdDev),
    bbLower: round(mean20 - 2 * stdDev),
  };
}

/** Pilihan indikator UI (Bahasa Indonesia) untuk form custom bot + konfirmasi. */
export const INDICATOR_OPTIONS: Array<{ kind: IndicatorKind; label: string }> = [
  { kind: 'PRICE', label: 'Harga (Close)' },
  { kind: 'EMA', label: 'EMA' },
  { kind: 'SMA', label: 'SMA' },
  { kind: 'MACD_LINE', label: 'MACD Line (12,26)' },
  { kind: 'MACD_SIGNAL', label: 'MACD Signal (9)' },
  { kind: 'RSI', label: 'RSI' },
  { kind: 'BB_UPPER', label: 'Bollinger Atas' },
  { kind: 'BB_MIDDLE', label: 'Bollinger Tengah' },
  { kind: 'BB_LOWER', label: 'Bollinger Bawah' },
  { kind: 'ICHIMOKU_TENKAN', label: 'Ichimoku Tenkan' },
  { kind: 'ICHIMOKU_KIJUN', label: 'Ichimoku Kijun' },
  { kind: 'ICHIMOKU_SENKOU_A', label: 'Ichimoku Senkou A (Kumo)' },
  { kind: 'ICHIMOKU_SENKOU_B', label: 'Ichimoku Senkou B (Kumo)' },
  { kind: 'ICHIMOKU_CHIKOU', label: 'Ichimoku Chikou' },
  { kind: 'VWAP', label: 'VWAP' },
  { kind: 'SUPERTREND', label: 'Supertrend' },
  { kind: 'ATR', label: 'ATR' },
  { kind: 'STOCH_K', label: 'Stochastic %K' },
  { kind: 'STOCH_D', label: 'Stochastic %D' },
  { kind: 'ADX', label: 'ADX' },
  { kind: 'ADX_PLUS_DI', label: 'ADX +DI' },
  { kind: 'ADX_MINUS_DI', label: 'ADX -DI' },
  { kind: 'CCI', label: 'CCI' },
  { kind: 'WILLIAMS_R', label: 'Williams %R' },
  { kind: 'DONCHIAN_UPPER', label: 'Donchian Atas' },
  { kind: 'DONCHIAN_MIDDLE', label: 'Donchian Tengah' },
  { kind: 'DONCHIAN_LOWER', label: 'Donchian Bawah' },
  { kind: 'KELTNER_UPPER', label: 'Keltner Atas' },
  { kind: 'KELTNER_MIDDLE', label: 'Keltner Tengah' },
  { kind: 'KELTNER_LOWER', label: 'Keltner Bawah' },
  { kind: 'PARABOLIC_SAR', label: 'Parabolic SAR' },
];
