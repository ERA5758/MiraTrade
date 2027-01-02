// Mira Scan Pasar — membaca rezim pasar dari candle asli yang sudah tertutup.
// Bukan sinyal buy/sell, bukan janji profit: hasil hanya kondisi pasar saat
// ini + kategori EA yang cocok/dihindari, dari indikator terukur.

import { analyzeTimeframe } from './daytradeAnalysis.ts';

export interface MarketScanCandle {
  time: number; // epoch detik (awal candle)
  open: number;
  high: number;
  low: number;
  close: number;
}

export type MarketRegime =
  | 'SIDEWAYS'
  | 'TRENDING_BULLISH'
  | 'TRENDING_BEARISH'
  | 'SQUEEZE_BREAKOUT_WATCH'
  | 'VOLATIL'
  | 'TRANSISI';

export interface MarketScanIndicator {
  key: string;
  label: string;
  value: string;
  reading: string;
}

export interface MarketScanResult {
  ok: true;
  symbol: string;
  regime: MarketRegime;
  regimeLabel: string;
  direction: 'BULLISH' | 'BEARISH' | 'NETRAL';
  confidenceScore: number; // 0-100 kesepakatan indikator, BUKAN peluang profit
  confidenceLabel: 'Rendah' | 'Sedang' | 'Tinggi';
  summary: string;
  indicators: MarketScanIndicator[];
  suitableCategories: { category: string; eaNames: string[]; reason: string }[];
  avoidCategories: { category: string; reason: string }[];
  price: number;
  candleCount: number;
  lastCandleTime: number; // epoch detik candle tertutup terakhir
  higherTimeframe: { m15: string; h1: string };
  atrRatio: number;
}

const EA_BY_CATEGORY: Record<string, string[]> = {
  Breakout: [
    'Mira Bollinger Squeeze Breakout',
    'Mira Donchian Breakout',
    'Mira London Breakout',
    'Mira New York Opening Range',
  ],
  Sideways: [
    'Mira VWAP Reversion',
    'Mira Range Stochastic',
    'Mira Range Rejection Sideways (backtest awal negatif, demo dulu)',
    'Mira GRID Micro Scalping (risiko tinggi)',
  ],
  Reversal: ['Mira CCI Extreme Reversal'],
  'Penerusan Tren': [
    'Mira EMA Pullback',
    'Mira Supertrend Momentum',
    'Mira MACD Zero Momentum',
    'Mira Keltner Pullback',
  ],
};

function emaSeries(values: number[], period: number): number[] {
  const k = 2 / (period + 1);
  const out: number[] = [];
  let prev = values[0];
  for (let i = 0; i < values.length; i++) {
    prev = i === 0 ? values[0] : values[i] * k + prev * (1 - k);
    out.push(prev);
  }
  return out;
}

function rsi(closes: number[], period = 14): number {
  let gain = 0;
  let loss = 0;
  for (let i = closes.length - period; i < closes.length; i++) {
    const diff = closes[i] - closes[i - 1];
    if (diff > 0) gain += diff;
    else loss -= diff;
  }
  if (loss === 0) return 100;
  const rs = gain / period / (loss / period);
  return 100 - 100 / (1 + rs);
}

function atrSeries(candles: MarketScanCandle[], period = 14): number[] {
  const trs: number[] = [candles[0].high - candles[0].low];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const pc = candles[i - 1].close;
    trs.push(Math.max(c.high - c.low, Math.abs(c.high - pc), Math.abs(c.low - pc)));
  }
  const out: number[] = [];
  let prev = trs[0];
  for (let i = 0; i < trs.length; i++) {
    prev = i === 0 ? trs[0] : (prev * (period - 1) + trs[i]) / period;
    out.push(prev);
  }
  return out;
}

function adx(candles: MarketScanCandle[], period = 14): { adx: number; plusDi: number; minusDi: number } {
  let trSum = 0;
  let plusSum = 0;
  let minusSum = 0;
  const dxs: number[] = [];
  for (let i = 1; i < candles.length; i++) {
    const c = candles[i];
    const p = candles[i - 1];
    const up = c.high - p.high;
    const down = p.low - c.low;
    const plusDm = up > down && up > 0 ? up : 0;
    const minusDm = down > up && down > 0 ? down : 0;
    const tr = Math.max(c.high - c.low, Math.abs(c.high - p.close), Math.abs(c.low - p.close));
    if (i <= period) {
      trSum += tr;
      plusSum += plusDm;
      minusSum += minusDm;
    } else {
      trSum = trSum - trSum / period + tr;
      plusSum = plusSum - plusSum / period + plusDm;
      minusSum = minusSum - minusSum / period + minusDm;
    }
    if (i >= period && trSum > 0) {
      const plusDi = (plusSum / trSum) * 100;
      const minusDi = (minusSum / trSum) * 100;
      const denom = plusDi + minusDi;
      dxs.push(denom > 0 ? (Math.abs(plusDi - minusDi) / denom) * 100 : 0);
    }
  }
  const tail = dxs.slice(-period);
  const adxValue = tail.length ? tail.reduce((a, b) => a + b, 0) / tail.length : 0;
  const plusDi = trSum > 0 ? (plusSum / trSum) * 100 : 0;
  const minusDi = trSum > 0 ? (minusSum / trSum) * 100 : 0;
  return { adx: adxValue, plusDi, minusDi };
}

function bollingerWidthPct(closes: number[], period = 20): number[] {
  const out: number[] = [];
  for (let i = 0; i < closes.length; i++) {
    if (i < period - 1) {
      out.push(NaN);
      continue;
    }
    const slice = closes.slice(i - period + 1, i + 1);
    const mean = slice.reduce((a, b) => a + b, 0) / period;
    const sd = Math.sqrt(slice.reduce((a, b) => a + (b - mean) ** 2, 0) / period);
    out.push(mean > 0 ? ((4 * sd) / mean) * 100 : NaN);
  }
  return out;
}

function percentileRank(values: number[], current: number): number {
  const valid = values.filter((v) => Number.isFinite(v));
  if (!valid.length) return 50;
  const below = valid.filter((v) => v <= current).length;
  return (below / valid.length) * 100;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

function aggregate(candles: MarketScanCandle[], factor: number): MarketScanCandle[] {
  const out: MarketScanCandle[] = [];
  for (let i = 0; i + factor <= candles.length; i += factor) {
    const slice = candles.slice(i, i + factor);
    out.push({
      time: slice[0].time,
      open: slice[0].open,
      high: Math.max(...slice.map((c) => c.high)),
      low: Math.min(...slice.map((c) => c.low)),
      close: slice[slice.length - 1].close,
    });
  }
  return out;
}

function timeframeBias(candles: MarketScanCandle[]): string {
  if (candles.length < 55) return 'data kurang';
  const closes = candles.map((c) => c.close);
  const ema20 = emaSeries(closes, 20);
  const ema50 = emaSeries(closes, 50);
  const last = closes.length - 1;
  const price = closes[last];
  if (ema20[last] > ema50[last] && price > ema50[last]) return 'bullish';
  if (ema20[last] < ema50[last] && price < ema50[last]) return 'bearish';
  return 'netral/sideways';
}

const fmt = (n: number, digits = 1) =>
  n.toLocaleString('id-ID', { minimumFractionDigits: digits, maximumFractionDigits: digits });

export function scanMarketRegime(
  symbol: string,
  rawCandles: MarketScanCandle[],
  nowMs: number,
  candleSeconds = 300
): MarketScanResult | { ok: false; error: string } {
  const candles = rawCandles
    .filter(
      (c) =>
        Number.isFinite(c.time) &&
        [c.open, c.high, c.low, c.close].every((v) => Number.isFinite(v) && v > 0) &&
        (c.time + candleSeconds) * 1000 <= nowMs
    )
    .sort((a, b) => a.time - b.time);
  if (candles.length < 220) {
    return { ok: false, error: `Candle tertutup belum cukup untuk scan (${candles.length}/220). Coba lagi nanti.` };
  }

  const closes = candles.map((c) => c.close);
  const price = closes[closes.length - 1];
  const ema20 = emaSeries(closes, 20);
  const ema50 = emaSeries(closes, 50);
  const ema200 = emaSeries(closes, 200);
  const last = closes.length - 1;
  const { adx: adxValue, plusDi, minusDi } = adx(candles);
  const rsiValue = rsi(closes);
  const atrs = atrSeries(candles);
  const atrNow = atrs[last];
  const atrMedian = median(atrs.slice(-100));
  const atrRatio = atrMedian > 0 ? atrNow / atrMedian : 1;
  const widths = bollingerWidthPct(closes);
  const widthNow = widths[last];
  const widthPercentile = percentileRank(widths.slice(-100), widthNow);
  const range48 = candles.slice(-48);
  const rangeHigh = Math.max(...range48.map((c) => c.high));
  const rangeLow = Math.min(...range48.map((c) => c.low));
  const rangePosition = rangeHigh > rangeLow ? ((price - rangeLow) / (rangeHigh - rangeLow)) * 100 : 50;
  const emaSlopeAtr = atrNow > 0 ? (ema50[last] - ema50[last - 12]) / atrNow : 0;
  // Efficiency ratio 48 candle: gerakan bersih vs total bolak-balik.
  // Osilasi sideways bisa membuat ADX tampak tinggi; ER membedakannya.
  let pathLength = 0;
  for (let i = last - 47; i <= last; i++) pathLength += Math.abs(closes[i] - closes[i - 1]);
  const efficiencyRatio = pathLength > 0 ? Math.abs(price - closes[last - 48]) / pathLength : 0;

  const bullishVotes =
    (ema20[last] > ema50[last] ? 1 : 0) +
    (price > ema200[last] ? 1 : 0) +
    (plusDi > minusDi ? 1 : 0) +
    (rsiValue > 55 ? 1 : 0) +
    (emaSlopeAtr > 0.3 ? 1 : 0);
  const bearishVotes =
    (ema20[last] < ema50[last] ? 1 : 0) +
    (price < ema200[last] ? 1 : 0) +
    (minusDi > plusDi ? 1 : 0) +
    (rsiValue < 45 ? 1 : 0) +
    (emaSlopeAtr < -0.3 ? 1 : 0);

  let regime: MarketRegime;
  let direction: MarketScanResult['direction'] = 'NETRAL';
  if (atrRatio >= 1.8) {
    regime = 'VOLATIL';
    direction = bullishVotes > bearishVotes ? 'BULLISH' : bearishVotes > bullishVotes ? 'BEARISH' : 'NETRAL';
  } else if (adxValue >= 25 && efficiencyRatio >= 0.3 && bullishVotes >= 4) {
    regime = 'TRENDING_BULLISH';
    direction = 'BULLISH';
  } else if (adxValue >= 25 && efficiencyRatio >= 0.3 && bearishVotes >= 4) {
    regime = 'TRENDING_BEARISH';
    direction = 'BEARISH';
  } else if (efficiencyRatio < 0.2 && widthPercentile <= 25) {
    regime = 'SQUEEZE_BREAKOUT_WATCH';
  } else if (adxValue < 20 || efficiencyRatio < 0.2) {
    regime = 'SIDEWAYS';
  } else {
    regime = 'TRANSISI';
    direction = bullishVotes > bearishVotes ? 'BULLISH' : bearishVotes > bullishVotes ? 'BEARISH' : 'NETRAL';
  }

  const agreement =
    regime === 'SIDEWAYS' || regime === 'SQUEEZE_BREAKOUT_WATCH'
      ? Math.round(100 - adxValue * 2)
      : Math.round((Math.max(bullishVotes, bearishVotes) / 5) * 70 + Math.min(adxValue, 40) * 0.75);
  const confidenceScore = Math.max(5, Math.min(95, agreement));
  const confidenceLabel = confidenceScore >= 70 ? 'Tinggi' : confidenceScore >= 45 ? 'Sedang' : 'Rendah';

  const labels: Record<MarketRegime, string> = {
    SIDEWAYS: 'Sideways / Range',
    TRENDING_BULLISH: 'Trending Bullish',
    TRENDING_BEARISH: 'Trending Bearish',
    SQUEEZE_BREAKOUT_WATCH: 'Squeeze — Waspada Breakout',
    VOLATIL: 'Volatil / Gerakan Liar',
    TRANSISI: 'Transisi — Arah Belum Jelas',
  };

  const suitable: MarketScanResult['suitableCategories'] = [];
  const avoid: MarketScanResult['avoidCategories'] = [];
  const addSuitable = (category: string, reason: string) =>
    suitable.push({ category, eaNames: EA_BY_CATEGORY[category] || [], reason });
  const addAvoid = (category: string, reason: string) => avoid.push({ category, reason });

  if (regime === 'SIDEWAYS') {
    addSuitable('Sideways', 'ADX rendah: harga bolak-balik dalam range, entry di tepi range lebih masuk akal daripada mengejar tembusan.');
    addSuitable('Reversal', 'Di tepi range, reversal pendek sejalan dengan karakter pasar saat ini.');
    addAvoid('Breakout', 'Belum ada kekuatan tren; tembusan di pasar sideways sering palsu.');
    addAvoid('Penerusan Tren', 'Tidak ada tren yang bisa diteruskan; EMA bolak-balik memberi sinyal palsu.');
  } else if (regime === 'TRENDING_BULLISH' || regime === 'TRENDING_BEARISH') {
    const arah = regime === 'TRENDING_BULLISH' ? 'naik' : 'turun';
    addSuitable('Penerusan Tren', `Tren ${arah} kuat (ADX ${fmt(adxValue)}): ikut tren saat pullback, jangan melawan.`);
    addSuitable('Breakout', `Tembusan searah tren ${arah} punya dukungan momentum; pakai filter entry (FVG/rejection) agar tidak mengejar harga.`);
    addAvoid('Sideways', 'Range mudah jebol searah tren; entry tepi range melawan tren berisiko.');
    addAvoid('Reversal', 'Melawan tren kuat adalah penyebab loss beruntun paling umum.');
  } else if (regime === 'SQUEEZE_BREAKOUT_WATCH') {
    addSuitable('Breakout', 'Bollinger menyempit: pasar mengumpulkan tenaga. Tunggu tembusan candle tertutup + filter FVG/rejection, jangan entry sebelum tembus.');
    addAvoid('Sideways', 'Range yang menyempit bisa jebol kapan saja; grid/range di tengah squeeze berisiko.');
    addAvoid('Reversal', 'Arah tembusan belum diketahui, reversal menebak arah.');
  } else if (regime === 'VOLATIL') {
    addAvoid('Sideways', 'ATR jauh di atas normal: range dan grid mudah tersapu gerakan liar.');
    addAvoid('Reversal', 'Gerakan liar membuat SL tipis mudah kena noise.');
    addAvoid('Breakout', 'Tembusan saat volatil sering berbalik cepat; spread juga biasanya melebar.');
  } else {
    addAvoid('Breakout', 'Kekuatan tren di tengah (ADX 20–25) dan indikator belum sepakat; tembusan belum terkonfirmasi.');
    addAvoid('Reversal', 'Arah belum jelas, reversal sama dengan menebak.');
  }

  const summary =
    regime === 'VOLATIL'
      ? `Pasar sedang volatil: ATR ${fmt(atrRatio, 2)}× normalnya. Rekomendasi Mira: tunggu gerakan mereda, atau lot paling kecil dengan batas rugi harian aktif.`
      : regime === 'TRANSISI'
        ? `Indikator belum sepakat (bullish ${bullishVotes}/5, bearish ${bearishVotes}/5, ADX ${fmt(adxValue)}). Rekomendasi Mira: tunggu scan berikutnya atau pakai kategori yang cocok dengan sesi, demo dulu.`
        : `Rezim ${labels[regime]} dari candle M5 tertutup terakhir. Pakai kategori EA yang cocok di bawah, hindari yang ditandai, dan tetap uji demo dulu.`;

  return {
    ok: true,
    symbol,
    regime,
    regimeLabel: labels[regime],
    direction,
    confidenceScore,
    confidenceLabel,
    summary,
    indicators: [
      {
        key: 'adx',
        label: 'ADX(14) kekuatan tren',
        value: fmt(adxValue),
        reading: adxValue >= 25 ? 'tren kuat' : adxValue >= 20 ? 'tren mulai terbentuk' : 'lemah — sideways',
      },
      {
        key: 'di',
        label: '+DI / −DI arah tekanan',
        value: `${fmt(plusDi)} / ${fmt(minusDi)}`,
        reading: plusDi > minusDi ? 'tekanan beli lebih besar' : 'tekanan jual lebih besar',
      },
      {
        key: 'ema',
        label: 'EMA 20/50/200 arah',
        value: `${fmt(ema20[last], 2)} / ${fmt(ema50[last], 2)} / ${fmt(ema200[last], 2)}`,
        reading:
          ema20[last] > ema50[last] && price > ema200[last]
            ? 'susunan bullish'
            : ema20[last] < ema50[last] && price < ema200[last]
              ? 'susunan bearish'
              : 'campuran — belum sepakat',
      },
      {
        key: 'rsi',
        label: 'RSI(14) momentum',
        value: fmt(rsiValue),
        reading: rsiValue >= 70 ? 'jenuh beli' : rsiValue <= 30 ? 'jenuh jual' : rsiValue > 55 ? 'momentum naik' : rsiValue < 45 ? 'momentum turun' : 'netral',
      },
      {
        key: 'bollinger',
        label: 'Lebar Bollinger(20,2)',
        value: `${fmt(widthNow, 2)}% (persentil ${fmt(widthPercentile, 0)} dari 100 candle)`,
        reading: widthPercentile <= 25 ? 'menyempit — squeeze' : widthPercentile >= 75 ? 'melebar — gerakan besar sedang jalan' : 'normal',
      },
      {
        key: 'atr',
        label: 'ATR(14) volatilitas',
        value: `${fmt(atrNow, 2)} (${fmt(atrRatio, 2)}× median 100 candle)`,
        reading: atrRatio >= 1.8 ? 'jauh di atas normal — liar' : atrRatio >= 1.3 ? 'di atas normal' : atrRatio <= 0.7 ? 'tenang' : 'normal',
      },
      {
        key: 'efficiency',
        label: 'Efficiency ratio 48 candle',
        value: fmt(efficiencyRatio, 2),
        reading: efficiencyRatio >= 0.3 ? 'gerakan bersih searah — tren nyata' : efficiencyRatio < 0.2 ? 'bolak-balik — sideways' : 'campuran',
      },
      {
        key: 'range',
        label: 'Posisi harga di range 48 candle',
        value: `${fmt(rangePosition, 0)}% (${fmt(rangeLow, 2)} – ${fmt(rangeHigh, 2)})`,
        reading: rangePosition >= 85 ? 'dekat tepi atas range' : rangePosition <= 15 ? 'dekat tepi bawah range' : 'di tengah range',
      },
    ],
    suitableCategories: suitable,
    avoidCategories: avoid,
    price,
    candleCount: candles.length,
    lastCandleTime: candles[last].time,
    higherTimeframe: {
      m15: timeframeBias(aggregate(candles, 3)),
      h1: timeframeBias(aggregate(candles, 12)),
    },
    atrRatio,
  };
}

// --- Scan tiga timeframe + sesi + masa berlaku (31 Des 2026) --------------

export interface MarketScanMiniTimeframe {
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

export interface MarketScanTimeframe {
  timeframe: 'H1' | 'M15' | 'M5';
  role: string;
  regime: MarketRegime;
  regimeLabel: string;
  direction: 'BULLISH' | 'BEARISH' | 'NETRAL';
  confidenceScore: number;
  confidenceLabel: string;
  indicators: MarketScanIndicator[];
  lastCandleTime: number;
  mini?: MarketScanMiniTimeframe;
}

export interface MarketScanDeadlineRecommendation {
  /** Epoch ms deadline yang disarankan (jam WIB ditampilkan UI). */
  activeUntilMs: number;
  reason: string;
  /** Label kategori EA yang cocok menerima deadline ini. */
  categories: string[];
}

export interface MarketScanMultiResult extends MarketScanResult {
  deadlineRecommendation: MarketScanDeadlineRecommendation;
  timeframes: MarketScanTimeframe[];
  confluenceNote: string;
  session: { label: string; isOpen: boolean; note: string };
  volatilityWarning: string | null;
  scannedAtMs: number;
  validUntilMs: number;
  lastCandleTime: number;
  dataAgeMinutes: number;
  marketClosed: boolean;
  dataStale: boolean;
  dataSource: string;
  dataNote: string;
}

function zonedMinutes(timeZone: string, nowMs: number): number {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    weekday: 'short',
  }).formatToParts(new Date(nowMs));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const weekday = get('weekday');
  if (weekday === 'Sat' || weekday === 'Sun') return -1;
  return Number(get('hour')) * 60 + Number(get('minute'));
}


/** Epoch ms berikutnya untuk jam dinding zona waktu tertentu (DST sadar). */
function nextZonedTimeMs(timeZone: string, hour: number, minute: number, nowMs: number): number {
  const targetMinutes = hour * 60 + minute;
  const partsOf = (ms: number) => {
    const parts = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
    }).formatToParts(new Date(ms));
    const get = (t: string) => Number(parts.find((x) => x.type === t)?.value || 0);
    return { y: get('year'), mo: get('month'), d: get('day'), minutes: get('hour') * 60 + get('minute') };
  };
  // Tebak dari dinding UTC lalu koreksi selisih zona sampai stabil.
  let guess = nowMs + 60_000;
  for (let i = 0; i < 4; i++) {
    const z = partsOf(guess);
    const wallAsUtc = Date.UTC(z.y, z.mo - 1, z.d, 0, z.minutes);
    const diff = guess - wallAsUtc; // offset zona saat itu
    let candidate = Date.UTC(z.y, z.mo - 1, z.d, 0, targetMinutes) + diff;
    if (candidate <= nowMs) candidate += 24 * 3_600_000;
    if (Math.abs(candidate - guess) < 60_000) { guess = candidate; break; }
    guess = candidate;
  }
  return guess;
}

/**
 * Rekomendasi deadline aktif EA dari rezim + sesi (31 Des 2026).
 * Bukan sinyal: hanya batas waktu supaya EA kategori cocok tidak jalan
 * melewati perubahan karakter sesi. Hasil scan sendiri berlaku 1 jam;
 * rezim volatil/transisi tidak disarankan lebih lama dari itu.
 */
export function recommendScanDeadline(
  regime: MarketRegime,
  suitableCategories: string[],
  nowMs: number
): MarketScanDeadlineRecommendation {
  const validUntilMs = nowMs + 60 * 60_000;
  const londonOpen = nextZonedTimeMs('Europe/London', 8, 0, nowMs);
  const newYorkOpen = nextZonedTimeMs('America/New_York', 9, 30, nowMs);
  const newYorkClose = nextZonedTimeMs('America/New_York', 16, 0, nowMs);
  const minAhead = 15 * 60_000;
  const pick = (candidate: number, reason: string): MarketScanDeadlineRecommendation => ({
    activeUntilMs: candidate - nowMs >= minAhead ? candidate : validUntilMs,
    reason: candidate - nowMs >= minAhead
      ? reason
      : 'Batas sesi berikutnya terlalu dekat; pakai masa berlaku hasil scan (1 jam) lalu scan ulang.',
    categories: suitableCategories,
  });
  if (regime === 'VOLATIL' || regime === 'TRANSISI') {
    return {
      activeUntilMs: validUntilMs,
      reason: 'Rezim belum stabil: batasi EA hanya selama hasil scan berlaku (1 jam), lalu scan ulang sebelum lanjut.',
      categories: suitableCategories,
    };
  }
  if (regime === 'SIDEWAYS') {
    if (londonOpen < newYorkOpen) {
      return pick(londonOpen, 'Sideways sesi Asia biasanya berubah saat London buka; EA sideways/reversal dibatasi sampai London buka.');
    }
    return pick(newYorkOpen, 'Sideways sebelum New York buka; EA sideways/reversal dibatasi sampai New York buka karena karakter pasar bisa berubah.');
  }
  if (regime === 'SQUEEZE_BREAKOUT_WATCH') {
    return pick(newYorkOpen, 'Squeeze menunggu tembusan; EA breakout dibatasi sampai New York buka, sesudah itu scan ulang untuk melihat arah tembusan.');
  }
  // Trending: penerusan/breakout London dibatasi sampai New York buka;
  // bila New York sudah buka (batas berikutnya tutup NY), sampai tutup NY.
  if (newYorkOpen - nowMs <= 6 * 3_600_000 && londonOpen > newYorkOpen) {
    return pick(newYorkOpen, 'Tren sesi London: EA penerusan/breakout dibatasi sampai New York buka, lalu scan ulang karena overlap bisa mengubah arah.');
  }
  return pick(newYorkClose, 'Tren sedang jalan di sesi New York: EA penerusan/breakout dibatasi sampai New York tutup.');
}

export function marketSessionInfo(nowMs: number): { label: string; isOpen: boolean; note: string } {
  const tokyo = zonedMinutes('Asia/Tokyo', nowMs);
  const london = zonedMinutes('Europe/London', nowMs);
  const newYork = zonedMinutes('America/New_York', nowMs);
  const asia = tokyo >= 9 * 60 && tokyo < 15 * 60;
  const lon = london >= 8 * 60 && london < 16 * 60 + 30;
  const ny = newYork >= 9 * 60 + 30 && newYork < 16 * 60;
  const active = [asia ? 'Asia' : null, lon ? 'London' : null, ny ? 'New York' : null].filter(Boolean);
  if (!active.length) {
    return {
      label: 'Di luar sesi utama',
      isOpen: false,
      note: 'Pasar sepi/tutup: spread bisa melebar dan sinyal EA kurang bisa dipercaya. Tunggu sesi Asia/London/New York.',
    };
  }
  const overlap = lon && ny;
  return {
    label: `Sesi ${active.join(' + ')}${overlap ? ' (overlap — paling aktif)' : ''}`,
    isOpen: true,
    note: overlap
      ? 'Overlap London–New York: volume dan volatilitas biasanya paling tinggi.'
      : asia && !lon && !ny
        ? 'Sesi Asia biasanya lebih tenang dan cenderung sideways.'
        : 'Sesi aktif: EA breakout/penerusan biasanya lebih hidup di sesi ini.',
  };
}

/** Data mini Analisis Live per timeframe dari candle broker asli:
 *  swing, S/R, trendline, Fibonacci, pola aturan (analyzeTimeframe
 *  DayTrade existing). Level tidak dikarang; fib null bila swing
 *  belum berarti. */
export function buildMiniTimeframe(
  timeframe: 'H1' | 'M15' | 'M5',
  candles: MarketScanCandle[]
): MarketScanMiniTimeframe {
  const last = candles[candles.length - 1];
  const decimals = !last ? 2 : Math.abs(last.close) < 1 ? 4 : Math.abs(last.close) < 10 ? 3 : 2;
  const window = candles.slice(-60);
  const a = analyzeTimeframe({ tf: timeframe, candles: window.map((c) => ({ ...c, volume: 0 })), decimals });
  return {
    timeframe,
    closes: window.slice(-40).map((c) => c.close),
    support: a.support,
    resistance: a.resistance,
    trendline: a.trendline
      ? { x1: a.trendline.x1, y1: a.trendline.y1, x2: a.trendline.x2, y2: a.trendline.y2 }
      : null,
    fibonacci: a.fibonacci
      ? { levels: a.fibonacci.levels, zone: a.fibonacci.zone }
      : null,
    swings: a.swings.slice(-8).map((s) => ({ index: s.index, price: s.price, kind: s.kind })),
    patternName: a.pattern?.name || null,
    verdict: a.verdict,
    decimals,
    candleCount: window.length,
  };
}

export function scanMarketMultiTimeframe(
  symbol: string,
  candlesByTf: { H1: MarketScanCandle[]; M15: MarketScanCandle[]; M5: MarketScanCandle[] },
  nowMs: number,
  opts?: { dataSource?: string; brokerQuoteFresh?: boolean }
): MarketScanMultiResult | { ok: false; error: string } {
  const specs = [
    { timeframe: 'H1' as const, role: 'arah besar', seconds: 3600 },
    { timeframe: 'M15' as const, role: 'struktur', seconds: 900 },
    { timeframe: 'M5' as const, role: 'timing entry', seconds: 300 },
  ];
  const results = specs.map((spec) => ({
    spec,
    result: scanMarketRegime(symbol, candlesByTf[spec.timeframe], nowMs, spec.seconds),
  }));
  const failed = results.find((r) => !r.result.ok);
  if (failed && !failed.result.ok) {
    return { ok: false, error: `Scan ${failed.spec.timeframe}: ${failed.result.error}` };
  }
  const ok = results.map((r) => ({ spec: r.spec, result: r.result as MarketScanResult }));
  const [h1, m15, m5] = ok.map((r) => r.result);

  // Rezim utama mengikuti M5 (timing), tetapi keyakinan disesuaikan
  // kesepakatan tiga timeframe: searah menaikkan, berlawanan menurunkan.
  const directions = ok.map((r) => r.result.direction);
  const agree = directions.filter((d) => d === m5.direction && d !== 'NETRAL').length;
  const oppose = directions.filter((d) => d !== 'NETRAL' && d !== m5.direction).length;
  const adjusted = Math.max(
    5,
    Math.min(95, m5.confidenceScore + (agree - 1) * 8 - oppose * 15)
  );
  const confluenceNote =
    m5.direction === 'NETRAL'
      ? `H1 ${h1.regimeLabel}, M15 ${m15.regimeLabel}, M5 ${m5.regimeLabel}. Arah besar dan timing belum sepakat — hati-hati, ukuran kecil atau tunggu.`
      : oppose > 0
        ? `H1 ${h1.regimeLabel}, M15 ${m15.regimeLabel}, M5 ${m5.regimeLabel}. Ada timeframe melawan arah M5 — keyakinan diturunkan, jangan agresif.`
        : agree === 3
          ? `Tiga timeframe sepakat ${m5.direction.toLowerCase()}: H1 arah, M15 struktur, M5 timing sejalan.`
          : `H1 ${h1.regimeLabel}, M15 ${m15.regimeLabel}, M5 ${m5.regimeLabel}. Sebagian timeframe netral.`;

  const session = marketSessionInfo(nowMs);
  const maxAtrRatio = Math.max(h1.atrRatio, m15.atrRatio, m5.atrRatio);
  const volatilityWarning =
    maxAtrRatio >= 1.3
      ? `Volatilitas tinggi: ATR sampai ${maxAtrRatio.toLocaleString('id-ID', { maximumFractionDigits: 2 })}× normal. Pakai lot 0,01 dan satu posisi saja, batas rugi harian wajib aktif.`
      : null;

  const lastCloseMs = (m5.lastCandleTime + 300) * 1000;
  const dataAgeMinutes = Math.max(0, Math.round((nowMs - lastCloseMs) / 60000));
  const dataStale = dataAgeMinutes > 20;
  // Candle broker tertinggal BUKAN bukti pasar tutup bila quote broker
  // masih segar (harga bergerak): pasar tidak dinyatakan tutup.
  const isCrypto24 = /^(BTC|ETH|SOL|XRP|LTC|BNB|DOGE)USD/.test(symbol.toUpperCase());
  // Crypto 24/7 tidak pernah dinyatakan pasar tutup hanya karena
  // candle tertinggal (SOL/BNB 2 Jan 2027): labelnya candle tertinggal.
  const marketClosed = !isCrypto24 && dataStale && !opts?.brokerQuoteFresh;
  const dataSource = opts?.dataSource || 'broker Exness via TickerAll';
  const lastWib = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(m5.lastCandleTime * 1000));
  const dataNote = marketClosed
    ? `Pasar tutup/sepi: ini kondisi terakhir dari candle tertutup ${lastWib} WIB (${dataAgeMinutes} menit lalu), bukan harga berjalan. Scan ulang saat pasar buka sebelum trading.`
    : dataStale
      ? `Candle broker tertinggal${isCrypto24 ? ' (crypto 24/7, bukan pasar tutup)' : ''}: data candle ${dataSource} tertinggal: candle tertutup terakhir ${lastWib} WIB (${dataAgeMinutes} menit lalu), tetapi harga broker Exness masih bergerak — pasar tidak dinyatakan tutup. Hasil scan dari candle terakhir itu, hati-hati sebelum trading.`
      : `Candle tertutup terakhir ${lastWib} WIB (${dataSource}).`;

  return {
    ...m5,
    lastCandleTime: m5.lastCandleTime,
    dataAgeMinutes,
    marketClosed,
    dataStale,
    dataSource,
    dataNote,
    confidenceScore: adjusted,
    confidenceLabel: adjusted >= 70 ? 'Tinggi' : adjusted >= 45 ? 'Sedang' : 'Rendah',
    timeframes: ok.map(({ spec, result }) => ({
      mini: buildMiniTimeframe(spec.timeframe, candlesByTf[spec.timeframe]),
      timeframe: spec.timeframe,
      role: spec.role,
      regime: result.regime,
      regimeLabel: result.regimeLabel,
      direction: result.direction,
      confidenceScore: result.confidenceScore,
      confidenceLabel: result.confidenceLabel,
      indicators: result.indicators,
      lastCandleTime: result.lastCandleTime,
    })),
    confluenceNote,
    session,
    volatilityWarning,
    scannedAtMs: nowMs,
    validUntilMs: nowMs + 60 * 60 * 1000,
    deadlineRecommendation: recommendScanDeadline(
      m5.regime,
      m5.suitableCategories.map((c) => c.category),
      nowMs
    ),
  };
}
