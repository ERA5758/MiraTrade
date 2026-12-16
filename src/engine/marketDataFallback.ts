import type { Candle, MarketQuote, NewsEvent, Timeframe } from '../types/trading';

interface FallbackSymbolMeta {
  price: number;
  decimals: number;
  point: number;
  volPct: number;
  spreadPts: number;
  isCrypto: boolean;
}

const SYMBOL_BASE: Record<string, FallbackSymbolMeta> = {
  // Metals & Commodities
  XAUUSD: { price: 3691.4, decimals: 2, point: 0.01, volPct: 0.0011, spreadPts: 18, isCrypto: false },
  XAGUSD: { price: 31.45, decimals: 3, point: 0.001, volPct: 0.0016, spreadPts: 24, isCrypto: false },
  USOIL: { price: 70.45, decimals: 2, point: 0.01, volPct: 0.0018, spreadPts: 3, isCrypto: false },
  UKOIL: { price: 74.12, decimals: 2, point: 0.01, volPct: 0.0018, spreadPts: 4, isCrypto: false },
  // Forex Majors & Crosses
  EURUSD: { price: 1.0524, decimals: 5, point: 0.00001, volPct: 0.00045, spreadPts: 8, isCrypto: false },
  GBPUSD: { price: 1.2648, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 11, isCrypto: false },
  USDJPY: { price: 153.42, decimals: 3, point: 0.001, volPct: 0.0005, spreadPts: 12, isCrypto: false },
  AUDUSD: { price: 0.6485, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 10, isCrypto: false },
  USDCAD: { price: 1.4025, decimals: 5, point: 0.00001, volPct: 0.00048, spreadPts: 12, isCrypto: false },
  USDCHF: { price: 0.8842, decimals: 5, point: 0.00001, volPct: 0.00048, spreadPts: 12, isCrypto: false },
  NZDUSD: { price: 0.5892, decimals: 5, point: 0.00001, volPct: 0.0006, spreadPts: 14, isCrypto: false },
  EURJPY: { price: 161.45, decimals: 3, point: 0.001, volPct: 0.00065, spreadPts: 16, isCrypto: false },
  GBPJPY: { price: 194.05, decimals: 3, point: 0.001, volPct: 0.00075, spreadPts: 22, isCrypto: false },
  EURGBP: { price: 0.8321, decimals: 5, point: 0.00001, volPct: 0.00038, spreadPts: 11, isCrypto: false },
  AUDJPY: { price: 99.48, decimals: 3, point: 0.001, volPct: 0.0007, spreadPts: 16, isCrypto: false },
  EURAUD: { price: 1.6228, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 18, isCrypto: false },
  USDIDR: { price: 15950, decimals: 0, point: 1, volPct: 0.00035, spreadPts: 15, isCrypto: false },
  // Indices
  US30: { price: 43850.0, decimals: 1, point: 0.1, volPct: 0.0009, spreadPts: 25, isCrypto: false },
  NAS100: { price: 21140.0, decimals: 1, point: 0.1, volPct: 0.0013, spreadPts: 18, isCrypto: false },
  SPX500: { price: 6045.0, decimals: 1, point: 0.1, volPct: 0.0009, spreadPts: 6, isCrypto: false },
  GER40: { price: 20320.0, decimals: 1, point: 0.1, volPct: 0.001, spreadPts: 15, isCrypto: false },
  UK100: { price: 8290.0, decimals: 1, point: 0.1, volPct: 0.0008, spreadPts: 12, isCrypto: false },
  JP225: { price: 39420, decimals: 0, point: 1, volPct: 0.0011, spreadPts: 10, isCrypto: false },
  // Crypto
  BTCUSDT: { price: 98450.0, decimals: 2, point: 0.01, volPct: 0.0022, spreadPts: 1400, isCrypto: true },
  ETHUSDT: { price: 3420.5, decimals: 2, point: 0.01, volPct: 0.0026, spreadPts: 180, isCrypto: true },
  SOLUSDT: { price: 214.8, decimals: 2, point: 0.01, volPct: 0.0032, spreadPts: 18, isCrypto: true },
  BNBUSDT: { price: 712.4, decimals: 2, point: 0.01, volPct: 0.0024, spreadPts: 40, isCrypto: true },
  XRPUSDT: { price: 2.385, decimals: 4, point: 0.0001, volPct: 0.0035, spreadPts: 12, isCrypto: true },
  DOGEUSDT: { price: 0.3945, decimals: 5, point: 0.00001, volPct: 0.004, spreadPts: 25, isCrypto: true },
  ADAUSDT: { price: 1.064, decimals: 4, point: 0.0001, volPct: 0.0032, spreadPts: 10, isCrypto: true },
  AVAXUSDT: { price: 44.2, decimals: 2, point: 0.01, volPct: 0.0034, spreadPts: 8, isCrypto: true },
  LINKUSDT: { price: 23.45, decimals: 3, point: 0.001, volPct: 0.003, spreadPts: 15, isCrypto: true },
  SUIUSDT: { price: 4.185, decimals: 4, point: 0.0001, volPct: 0.0038, spreadPts: 14, isCrypto: true },
  // US Stocks
  AAPL: { price: 248.2, decimals: 2, point: 0.01, volPct: 0.0012, spreadPts: 8, isCrypto: false },
  NVDA: { price: 136.4, decimals: 2, point: 0.01, volPct: 0.0022, spreadPts: 10, isCrypto: false },
  TSLA: { price: 418.6, decimals: 2, point: 0.01, volPct: 0.0028, spreadPts: 15, isCrypto: false },
  MSFT: { price: 448.1, decimals: 2, point: 0.01, volPct: 0.0011, spreadPts: 10, isCrypto: false },
  AMZN: { price: 227.5, decimals: 2, point: 0.01, volPct: 0.0015, spreadPts: 10, isCrypto: false },
};

export const TF_SECONDS: Record<Timeframe, number> = {
  M5: 300,
  M15: 900,
  H1: 3600,
  H4: 14400,
};

function normalizeSymbol(rawSymbol: string): string {
  const upper = rawSymbol.trim().toUpperCase();
  const stripped = upper.includes(':') ? upper.split(':').pop() || upper : upper;
  return stripped.replace(/[^A-Z0-9]/g, '') || 'XAUUSD';
}

function getFallbackSymbolMeta(rawSymbol: string): FallbackSymbolMeta {
  const sym = normalizeSymbol(rawSymbol);
  if (SYMBOL_BASE[sym]) return SYMBOL_BASE[sym];
  if (sym.endsWith('USDT') || sym.endsWith('USDC') || sym.endsWith('BUSD')) {
    return { price: 10.0, decimals: 3, point: 0.001, volPct: 0.0028, spreadPts: 15, isCrypto: true };
  }
  if (/^[A-Z]{6}$/.test(sym)) {
    const isJpy = sym.endsWith('JPY');
    return {
      price: isJpy ? 150.0 : 1.1,
      decimals: isJpy ? 3 : 5,
      point: isJpy ? 0.001 : 0.00001,
      volPct: 0.00055,
      spreadPts: 14,
      isCrypto: false,
    };
  }
  return { price: 120.0, decimals: 2, point: 0.01, volPct: 0.0016, spreadPts: 12, isCrypto: false };
}

function seededRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function deriveFxRate(symbol: string, rates: Record<string, number> | null): number | undefined {
  if (!rates || symbol.length !== 6) return undefined;
  const base = symbol.slice(0, 3);
  const quote = symbol.slice(3, 6);
  if (base === 'XAU' || base === 'XAG' || quote === 'XAU' || quote === 'XAG') return undefined;
  const baseRate = base === 'USD' ? 1 : rates[base];
  const quoteRate = quote === 'USD' ? 1 : rates[quote];
  if (baseRate && quoteRate && baseRate > 0) {
    return quoteRate / baseRate;
  }
  return undefined;
}

let fxRatesCache: { rates: Record<string, number>; fetchedAt: number } | null = null;
async function getFxAnchorRates(): Promise<Record<string, number> | null> {
  if (fxRatesCache && Date.now() - fxRatesCache.fetchedAt < 120_000) {
    return fxRatesCache.rates;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as { rates?: Record<string, number> };
    if (data?.rates) {
      fxRatesCache = { rates: data.rates, fetchedAt: Date.now() };
      return data.rates;
    }
  } catch {
    // fallback silently
  }
  return fxRatesCache?.rates ?? null;
}

async function fetchBinanceKlinesClient(symbol: string, timeframe: string, limit: number): Promise<Candle[] | null> {
  const intervalMap: Record<string, string> = { M5: '5m', M15: '15m', H1: '1h', H4: '4h' };
  const interval = intervalMap[timeframe] || '15m';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(symbol)}&interval=${interval}&limit=${limit}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const raw = (await res.json()) as Array<[number, string, string, string, string, string]>;
    if (!Array.isArray(raw) || raw.length === 0) return null;
    return raw.map((k) => ({
      time: Math.floor(k[0] / 1000),
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
    }));
  } catch {
    clearTimeout(timer);
    return null;
  }
}

export function generateDeterministicCandlesClient(
  rawSymbol: string,
  timeframe: Timeframe,
  count: number,
  anchorEndPrice?: number
): Candle[] {
  const symbol = normalizeSymbol(rawSymbol);
  const meta = getFallbackSymbolMeta(symbol);
  const stepSec = TF_SECONDS[timeframe] || 900;
  const nowSec = Math.floor(Date.now() / 1000);
  const currentBucket = Math.floor(nowSec / stepSec) * stepSec;
  const startBucket = currentBucket - (count - 1) * stepSec;

  const base = anchorEndPrice || meta.price;
  const candles: Candle[] = [];

  let price = base * 0.992;
  const symSeedOffset = symbol.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  for (let i = 0; i < count; i++) {
    const t = startBucket + i * stepSec;
    const seed = t / stepSec + symSeedOffset * 17;
    const r1 = seededRandom(seed);
    const r2 = seededRandom(seed + 1.37);
    const r3 = seededRandom(seed + 2.91);

    const cycle = Math.sin(i / 14) * 0.0022 + Math.cos(i / 5) * 0.0011;
    const shock = i % 75 === 0 ? (r1 - 0.5) * meta.volPct * 5.2 : 0;
    const drift = (base - price) * 0.025;
    const deltaPct = (r1 - 0.5) * meta.volPct * 1.9 + cycle * 0.28 + shock;

    const open = price;
    const close = open * (1 + deltaPct) + drift;
    const wickUp = Math.abs(r2 - 0.2) * meta.volPct * open * 1.35;
    const wickDown = Math.abs(r3 - 0.2) * meta.volPct * open * 1.35;
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDown;

    price = close;
    const round = (v: number) => Number(v.toFixed(meta.decimals));
    candles.push({
      time: t,
      open: round(open),
      high: round(high),
      low: round(low),
      close: round(close),
      volume: Math.round(120 + r2 * 980 + (shock !== 0 ? 1800 : 0)),
    });
  }

  return candles;
}

export async function safeParseJson<T>(res: Response): Promise<T | null> {
  const ct = (res.headers.get('content-type') || '').toLowerCase();
  if (!res.ok || !ct.includes('application/json')) return null;
  try {
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

// Track when the Express backend is unavailable (e.g., static Vercel SPA deployment)
// so we don't spam failing /api/market/* requests every 2.5 seconds.
let backendUnavailableUntil = 0;

function isBackendTemporarilySkipped(): boolean {
  return Date.now() < backendUnavailableUntil;
}

function markBackendUnavailable(): void {
  backendUnavailableUntil = Date.now() + 60_000;
}

export async function fetchMarketCandlesResilient(
  rawSymbol: string,
  timeframe: Timeframe,
  limit = 200
): Promise<{ candles: Candle[]; source: string }> {
  const symbol = normalizeSymbol(rawSymbol);
  const clampedLimit = Math.min(Math.max(limit, 50), 500);

  if (!isBackendTemporarilySkipped()) {
    try {
      const res = await fetch(
        `/api/market/candles?symbol=${encodeURIComponent(symbol)}&timeframe=${timeframe}&limit=${clampedLimit}`
      );
      const data = await safeParseJson<{ candles?: Candle[]; source?: string }>(res);
      if (data && Array.isArray(data.candles) && data.candles.length > 0) {
        return { candles: data.candles, source: data.source || 'server' };
      }
      if (res.status === 404 || !(res.headers.get('content-type') || '').includes('application/json')) {
        markBackendUnavailable();
      }
    } catch {
      markBackendUnavailable();
    }
  }

  // Client-side resilient fallback (works on Vercel static hosting & offline-resilient environments)
  const meta = getFallbackSymbolMeta(symbol);
  if (meta.isCrypto) {
    const live = await fetchBinanceKlinesClient(symbol, timeframe, clampedLimit);
    if (live && live.length > 0) {
      return { candles: live, source: 'binance_client_live' };
    }
  }

  let anchor: number | undefined;
  if (!meta.isCrypto) {
    const fx = await getFxAnchorRates();
    anchor = deriveFxRate(symbol, fx);
  }

  return {
    candles: generateDeterministicCandlesClient(symbol, timeframe, clampedLimit, anchor),
    source: anchor ? 'fx_client_live' : 'precision_client_sim',
  };
}

let binanceTickerCache: { map: Record<string, { bid: number; ask: number }>; fetchedAt: number } = {
  map: {},
  fetchedAt: 0,
};

export async function fetchMarketQuotesResilient(extraSymbols: string[] = []): Promise<MarketQuote[]> {
  const cleanExtra = Array.from(
    new Set(
      extraSymbols
        .map((s) => normalizeSymbol(s))
        .filter((s) => s.length >= 3 && s.length <= 16 && !SYMBOL_BASE[s])
    )
  ).slice(0, 10);

  if (!isBackendTemporarilySkipped()) {
    try {
      const qs = cleanExtra.length > 0 ? `?symbols=${encodeURIComponent(cleanExtra.join(','))}` : '';
      const res = await fetch(`/api/market/quotes${qs}`);
      const data = await safeParseJson<{ quotes?: MarketQuote[] }>(res);
      if (data && Array.isArray(data.quotes) && data.quotes.length > 0) {
        return data.quotes;
      }
      if (res.status === 404 || !(res.headers.get('content-type') || '').includes('application/json')) {
        markBackendUnavailable();
      }
    } catch {
      markBackendUnavailable();
    }
  }

  // Client-side fallback quotes
  const now = Date.now();
  const fx = await getFxAnchorRates();

  // Refresh Binance bookTickers every ~4s max in client fallback mode
  if (now - binanceTickerCache.fetchedAt >= 4000) {
    const knownCryptoSymbols = Object.entries(SYMBOL_BASE)
      .filter(([, m]) => m.isCrypto)
      .map(([sym]) => sym);
    const nextMap: Record<string, { bid: number; ask: number }> = { ...binanceTickerCache.map };
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 2200);
      const bRes = await fetch(
        `https://api.binance.com/api/v3/ticker/bookTicker?symbols=${encodeURIComponent(JSON.stringify(knownCryptoSymbols))}`,
        { signal: controller.signal }
      );
      clearTimeout(timer);
      if (bRes.ok) {
        const arr = (await bRes.json()) as Array<{ symbol: string; bidPrice: string; askPrice: string }>;
        for (const item of arr) {
          nextMap[item.symbol] = { bid: Number(item.bidPrice), ask: Number(item.askPrice) };
        }
      }
    } catch {
      // fallback smoothly
    }
    binanceTickerCache = { map: nextMap, fetchedAt: now };
  }

  const allSymbols = [...Object.keys(SYMBOL_BASE), ...cleanExtra];
  const secTick = Math.floor(now / 1000);

  return allSymbols.map((sym) => {
    const meta = getFallbackSymbolMeta(sym);
    const seedChar = sym.charCodeAt(0) + (sym.charCodeAt(1) || 0);
    const jitter = (seededRandom(secTick + seedChar) - 0.5) * meta.volPct * 0.45;

    if (meta.isCrypto && binanceTickerCache.map[sym]) {
      const { bid, ask } = binanceTickerCache.map[sym];
      const mid = (bid + ask) / 2;
      const dynDecimals = mid < 0.01 ? 6 : mid < 1 ? 4 : mid < 50 ? 3 : meta.decimals;
      const dynPoint = Number((10 ** -dynDecimals).toFixed(dynDecimals));
      const spreadPoints = Math.max(1, Math.round((ask - bid) / dynPoint));
      return {
        symbol: sym,
        bid: Number(bid.toFixed(dynDecimals)),
        ask: Number(ask.toFixed(dynDecimals)),
        mid: Number(mid.toFixed(dynDecimals)),
        spreadPoints,
        change24hPct: Number(((seededRandom(seedChar) - 0.42) * 4.5).toFixed(2)),
        timestamp: now,
        source: 'binance_live',
      };
    }

    let baseAnchor = meta.price;
    let source: 'fx_live' | 'precision_sim' = 'precision_sim';
    const fxRate = deriveFxRate(sym, fx);
    if (fxRate) {
      baseAnchor = fxRate;
      source = 'fx_live';
    }

    const wave = Math.sin(secTick / 19 + seedChar) * meta.volPct * 0.85;
    const mid = baseAnchor * (1 + wave + jitter);
    const halfSpread = (meta.spreadPts * meta.point) / 2;
    const bid = mid - halfSpread;
    const ask = mid + halfSpread;

    return {
      symbol: sym,
      bid: Number(bid.toFixed(meta.decimals)),
      ask: Number(ask.toFixed(meta.decimals)),
      mid: Number(mid.toFixed(meta.decimals)),
      spreadPoints: meta.spreadPts,
      change24hPct: Number((Math.sin(secTick / 3600 + seedChar) * 1.45).toFixed(2)),
      timestamp: now,
      source,
    };
  });
}

let cachedFallbackNewsAnchor = 0;
let cachedFallbackEvents: NewsEvent[] = [];

export async function fetchNewsCalendarResilient(): Promise<NewsEvent[]> {
  if (!isBackendTemporarilySkipped()) {
    try {
      const res = await fetch('/api/news/calendar');
      const data = await safeParseJson<{ events?: NewsEvent[] }>(res);
      if (data && Array.isArray(data.events)) {
        return data.events;
      }
      if (res.status === 404 || !(res.headers.get('content-type') || '').includes('application/json')) {
        markBackendUnavailable();
      }
    } catch {
      markBackendUnavailable();
    }
  }

  const now = Date.now();
  if (cachedFallbackEvents.length === 0 || now - cachedFallbackNewsAnchor > 30 * 60_000) {
    cachedFallbackNewsAnchor = now;
    const min = 60_000;
    cachedFallbackEvents = [
      {
        id: 'news-cpi',
        title: 'US Core CPI (m/m)',
        currency: 'USD',
        impact: 'HIGH',
        timestamp: now + 38 * min,
        forecast: '0.3%',
        previous: '0.3%',
      },
      {
        id: 'news-jobless',
        title: 'US Initial Jobless Claims',
        currency: 'USD',
        impact: 'MEDIUM',
        timestamp: now + 18 * min,
        forecast: '220K',
        previous: '224K',
      },
      {
        id: 'news-rollover',
        title: 'Exness Daily Rollover & Low Liquidity Window',
        currency: 'USD',
        impact: 'NO_TRADE_WINDOW',
        timestamp: now + 95 * min,
        forecast: 'Spread Widening',
        previous: 'Normal',
      },
      {
        id: 'news-fomc',
        title: 'FOMC Monetary Policy Statement',
        currency: 'USD',
        impact: 'HIGH',
        timestamp: now + 185 * min,
        forecast: '4.50%',
        previous: '4.50%',
      },
      {
        id: 'news-ecb',
        title: 'EUR Lagarde Monetary Remarks',
        currency: 'EUR',
        impact: 'MEDIUM',
        timestamp: now + 140 * min,
        forecast: '-',
        previous: '-',
      },
    ];
  }
  return cachedFallbackEvents;
}
