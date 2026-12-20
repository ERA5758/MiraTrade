import type { Candle, CustomIndicatorRule, IndicatorKind } from '../types/trading.ts';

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

export function computeIndicatorSeries(
  closes: number[],
  kind: IndicatorKind,
  period: number
): number[] {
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
    default:
      return closes;
  }
}

export interface PreparedCustomSeries {
  fast: number[];
  slow: number[];
}

export function prepareCustomSeries(
  closes: number[],
  rule: CustomIndicatorRule
): PreparedCustomSeries {
  const fast = computeIndicatorSeries(closes, rule.fastIndicator, rule.fastPeriod);
  const slowKind: IndicatorKind =
    rule.fastIndicator === 'MACD_LINE' ? 'MACD_SIGNAL' : rule.slowIndicator;
  const slow = computeIndicatorSeries(closes, slowKind, rule.slowPeriod);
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

export function getLatestCustomIndicatorState(
  candles: Candle[],
  rule: CustomIndicatorRule,
  decimals: number
): {
  fastValue: number;
  slowValue: number;
  signal: 'BUY' | 'SELL' | null;
  confirmedBarTime: number;
  bias: 'BULLISH' | 'BEARISH' | 'NEUTRAL';
} {
  if (candles.length < 5) {
    return { fastValue: 0, slowValue: 0, signal: null, confirmedBarTime: 0, bias: 'NEUTRAL' };
  }
  const closes = candles.map((c) => c.close);
  const series = prepareCustomSeries(closes, rule);
  const lastIdx = closes.length - 1;
  const confirmedIdx = lastIdx - 1;
  const fastRaw = series.fast[lastIdx] ?? 0;
  const slowRaw = series.slow[lastIdx] ?? 0;

  // Evaluate crossover strictly on the most recently CLOSED candle to avoid intra-bar tick noise
  const signal = evaluateCustomSignalAtBar(series, confirmedIdx, rule);
  const confirmedBarTime = candles[confirmedIdx]?.time ?? 0;

  const indDecimals =
    rule.fastIndicator === 'RSI'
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
    fastValue: Number(fastRaw.toFixed(indDecimals)),
    slowValue: Number(slowRaw.toFixed(indDecimals)),
    signal,
    confirmedBarTime,
    bias,
  };
}

export function formatIndicatorLabel(kind: IndicatorKind, period: number): string {
  switch (kind) {
    case 'PRICE':
      return 'Harga';
    case 'EMA':
      return `EMA(${period})`;
    case 'SMA':
      return `SMA(${period})`;
    case 'RSI':
      return `RSI(${period})`;
    case 'MACD_LINE':
      return 'MACD(12,26)';
    case 'MACD_SIGNAL':
      return 'Signal(9)';
    case 'BB_UPPER':
      return `BB Upper(${period})`;
    case 'BB_MIDDLE':
      return `BB Mid(${period})`;
    case 'BB_LOWER':
      return `BB Lower(${period})`;
    default:
      return kind;
  }
}

export function formatCustomRuleSummary(rule: CustomIndicatorRule): string {
  if (rule.fastIndicator === 'RSI') {
    return `RSI(${rule.fastPeriod}) [${rule.rsiOversold}/${rule.rsiOverbought}]`;
  }
  if (rule.fastIndicator === 'MACD_LINE') {
    return 'MACD(12,26) × Signal(9)';
  }
  return `${formatIndicatorLabel(rule.fastIndicator, rule.fastPeriod)} × ${formatIndicatorLabel(rule.slowIndicator, rule.slowPeriod)}`;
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
