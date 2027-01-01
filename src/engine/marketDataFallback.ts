import type { Candle, MarketQuote, NewsEvent, Timeframe } from '../types/trading';
import {
  buildOpenMarketBarTimestamps,
  getMarketSessionStatus,
} from '../utils/marketHours';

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
  XAUUSD: { price: 3675.1, decimals: 2, point: 0.01, volPct: 0.0011, spreadPts: 18, isCrypto: false },
  XAGUSD: { price: 43.105, decimals: 3, point: 0.001, volPct: 0.0016, spreadPts: 24, isCrypto: false },
  USOIL: { price: 81.05, decimals: 2, point: 0.01, volPct: 0.0018, spreadPts: 3, isCrypto: false },
  UKOIL: { price: 88.23, decimals: 2, point: 0.01, volPct: 0.0018, spreadPts: 4, isCrypto: false },
  // Forex Majors & Crosses
  EURUSD: { price: 1.0671, decimals: 5, point: 0.00001, volPct: 0.00045, spreadPts: 8, isCrypto: false },
  GBPUSD: { price: 1.277, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 11, isCrypto: false },
  USDJPY: { price: 161.779, decimals: 3, point: 0.001, volPct: 0.0005, spreadPts: 12, isCrypto: false },
  AUDUSD: { price: 0.6462, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 10, isCrypto: false },
  USDCAD: { price: 1.4422, decimals: 5, point: 0.00001, volPct: 0.00048, spreadPts: 12, isCrypto: false },
  USDCHF: { price: 0.8693, decimals: 5, point: 0.00001, volPct: 0.00048, spreadPts: 12, isCrypto: false },
  NZDUSD: { price: 0.5349, decimals: 5, point: 0.00001, volPct: 0.0006, spreadPts: 14, isCrypto: false },
  EURJPY: { price: 172.574, decimals: 3, point: 0.001, volPct: 0.00065, spreadPts: 16, isCrypto: false },
  GBPJPY: { price: 206.629, decimals: 3, point: 0.001, volPct: 0.00075, spreadPts: 22, isCrypto: false },
  EURGBP: { price: 0.8352, decimals: 5, point: 0.00001, volPct: 0.00038, spreadPts: 11, isCrypto: false },
  AUDJPY: { price: 104.521, decimals: 3, point: 0.001, volPct: 0.0007, spreadPts: 16, isCrypto: false },
  EURAUD: { price: 1.6505, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 18, isCrypto: false },
  USDIDR: { price: 18355, decimals: 0, point: 1, volPct: 0.00035, spreadPts: 15, isCrypto: false },
  // Indices
  US30: { price: 49574.6, decimals: 1, point: 0.1, volPct: 0.0009, spreadPts: 25, isCrypto: false },
  NAS100: { price: 27826.8, decimals: 1, point: 0.1, volPct: 0.0013, spreadPts: 18, isCrypto: false },
  SPX500: { price: 7301.3, decimals: 1, point: 0.1, volPct: 0.0009, spreadPts: 6, isCrypto: false },
  GER40: { price: 25464.9, decimals: 1, point: 0.1, volPct: 0.001, spreadPts: 15, isCrypto: false },
  UK100: { price: 10684.8, decimals: 1, point: 0.1, volPct: 0.0008, spreadPts: 12, isCrypto: false },
  JP225: { price: 60482, decimals: 0, point: 1, volPct: 0.0011, spreadPts: 10, isCrypto: false },
  // Crypto (synced to live Binance prices). BTCUSD/ETHUSD nama broker
  // aset sama; tanpa entri ini jatuh ke meta forex harga 1,1.
  BTCUSD: { price: 46981.12, decimals: 2, point: 0.01, volPct: 0.0022, spreadPts: 1400, isCrypto: true },
  ETHUSD: { price: 1557.5, decimals: 2, point: 0.01, volPct: 0.0026, spreadPts: 180, isCrypto: true },
  BTCUSDT: { price: 46981.12, decimals: 2, point: 0.01, volPct: 0.0022, spreadPts: 1400, isCrypto: true },
  ETHUSDT: { price: 1557.5, decimals: 2, point: 0.01, volPct: 0.0026, spreadPts: 180, isCrypto: true },
  SOLUSD: { price: 59.84, decimals: 2, point: 0.01, volPct: 0.0032, spreadPts: 18, isCrypto: true },
  XRPUSD: { price: 0.7925, decimals: 4, point: 0.0001, volPct: 0.0035, spreadPts: 12, isCrypto: true },
  LTCUSD: { price: 75.0, decimals: 2, point: 0.01, volPct: 0.003, spreadPts: 30, isCrypto: true },
  DOGEUSD: { price: 0.0495, decimals: 5, point: 0.00001, volPct: 0.004, spreadPts: 25, isCrypto: true },
  SOLUSDT: { price: 59.84, decimals: 2, point: 0.01, volPct: 0.0032, spreadPts: 18, isCrypto: true },
  BNBUSDT: { price: 452.75, decimals: 2, point: 0.01, volPct: 0.0024, spreadPts: 40, isCrypto: true },
  XRPUSDT: { price: 0.7925, decimals: 4, point: 0.0001, volPct: 0.0035, spreadPts: 12, isCrypto: true },
  DOGEUSDT: { price: 0.0495, decimals: 5, point: 0.00001, volPct: 0.004, spreadPts: 25, isCrypto: true },
  ADAUSDT: { price: 0.1346, decimals: 4, point: 0.0001, volPct: 0.0032, spreadPts: 10, isCrypto: true },
  AVAXUSDT: { price: 6.14, decimals: 2, point: 0.01, volPct: 0.0034, spreadPts: 8, isCrypto: true },
  LINKUSDT: { price: 7.978, decimals: 3, point: 0.001, volPct: 0.003, spreadPts: 15, isCrypto: true },
  SUIUSDT: { price: 0.6084, decimals: 4, point: 0.0001, volPct: 0.0038, spreadPts: 14, isCrypto: true },
  // US Stocks
  AAPL: { price: 337.76, decimals: 2, point: 0.01, volPct: 0.0012, spreadPts: 8, isCrypto: false },
  NVDA: { price: 141.22, decimals: 2, point: 0.01, volPct: 0.0022, spreadPts: 10, isCrypto: false },
  TSLA: { price: 393.33, decimals: 2, point: 0.01, volPct: 0.0028, spreadPts: 15, isCrypto: false },
  MSFT: { price: 452.15, decimals: 2, point: 0.01, volPct: 0.0011, spreadPts: 10, isCrypto: false },
  AMZN: { price: 264.38, decimals: 2, point: 0.01, volPct: 0.0015, spreadPts: 10, isCrypto: false },
};

export const TF_SECONDS: Record<Timeframe, number> = {
  M1: 60,
  M5: 300,
  M15: 900,
  M30: 1800,
  H1: 3600,
  H4: 14400,
};

function normalizeSymbol(rawSymbol: string): string {
  const upper = rawSymbol.trim().toUpperCase();
  const stripped = upper.includes(':') ? upper.split(':').pop() || upper : upper;
  return stripped.replace(/[^A-Z0-9]/g, '') || 'XAUUSD';
}

const BINANCE_SYMBOL_ALIAS: Record<string, string> = {
  BTCUSD: 'BTCUSDT',
  ETHUSD: 'ETHUSDT',
  SOLUSD: 'SOLUSDT',
  XRPUSD: 'XRPUSDT',
  LTCUSD: 'LTCUSDT',
  DOGEUSD: 'DOGEUSDT',
};
function binanceSymbolFor(rawSymbol: string): string {
  const sym = normalizeSymbol(rawSymbol);
  return BINANCE_SYMBOL_ALIAS[sym] || sym;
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
  if (base === 'BTC' || base === 'ETH' || quote === 'BTC' || quote === 'ETH') return undefined;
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
  const intervalMap: Record<string, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h' };
  const interval = intervalMap[timeframe] || '15m';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(binanceSymbolFor(symbol))}&interval=${interval}&limit=${limit}`;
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
  const nowMs = Date.now();
  const marketStatus = getMarketSessionStatus(symbol, nowMs);
  const effectiveNowSec = Math.floor(
    (!marketStatus.isOpen && marketStatus.lastCloseAtMs ? marketStatus.lastCloseAtMs : nowMs) / 1000
  );
  const barTimestamps = buildOpenMarketBarTimestamps(
    marketStatus.assetClass,
    effectiveNowSec,
    stepSec,
    count
  );

  const base = anchorEndPrice || meta.price;
  const candles: Candle[] = [];

  let price = base * 0.992;
  const symSeedOffset = symbol.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  for (let i = 0; i < barTimestamps.length; i++) {
    const t = barTimestamps[i];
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
  if (!ct.includes('application/json')) return null;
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
      const timer = setTimeout(() => controller.abort(), 3500);
      const binanceSymbols = Array.from(new Set(knownCryptoSymbols.map(binanceSymbolFor)));
      const bRes = await fetch(
        `https://api.binance.com/api/v3/ticker/bookTicker?symbols=${encodeURIComponent(JSON.stringify(binanceSymbols))}`,
        { signal: controller.signal }
      );
      clearTimeout(timer);
      if (bRes.ok) {
        const arr = (await bRes.json()) as Array<{ symbol: string; bidPrice: string; askPrice: string }>;
        const byBinance = new Map(arr.map((item) => [item.symbol, item]));
        for (const sym of knownCryptoSymbols) {
          const item = byBinance.get(binanceSymbolFor(sym));
          if (!item) continue;
          const bid = Number(item.bidPrice);
          const ask = Number(item.askPrice);
          if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0) {
            nextMap[sym] = { bid, ask };
          }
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
    const marketStatus = getMarketSessionStatus(sym, now);
    const seedChar = sym.charCodeAt(0) + (sym.charCodeAt(1) || 0);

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
        marketOpen: true,
        marketStatus: 'OPEN_24_7',
        nextOpenAtMs: null,
      };
    }

    let baseAnchor = meta.price;
    let source: 'fx_live' | 'precision_sim' = 'precision_sim';
    const fxRate = deriveFxRate(sym, fx);
    if (fxRate) {
      baseAnchor = fxRate;
      source = 'fx_live';
    }

    const effectiveTickSec = marketStatus.isOpen
      ? secTick
      : Math.floor((marketStatus.lastCloseAtMs ?? now) / 1000);
    const wave = Math.sin(effectiveTickSec / 19 + seedChar) * meta.volPct * 0.85;
    const jitter = marketStatus.isOpen
      ? (seededRandom(secTick + seedChar) - 0.5) * meta.volPct * 0.45
      : 0;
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
      change24hPct: Number((Math.sin(effectiveTickSec / 3600 + seedChar) * 1.45).toFixed(2)),
      timestamp: marketStatus.isOpen ? now : (marketStatus.lastCloseAtMs ?? now),
      source,
      marketOpen: marketStatus.isOpen,
      marketStatus: marketStatus.reason,
      nextOpenAtMs: marketStatus.nextOpenAtMs,
    };
  });
}

const CLIENT_CALENDAR_CACHE_MS = 60_000;
const DIRECT_FF_STORAGE_KEY = 'miratrade_ff_calendar_cache_v1';
const DIRECT_FF_TTL_MS = 30 * 60_000;

let lastClientCalendarFetch = 0;
let lastClientCalendarEvents: NewsEvent[] = [];

function getNyRolloverWindowsClient(nowMs: number): NewsEvent[] {
  const results: NewsEvent[] = [];
  const nyPartsFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: '2-digit',
    hourCycle: 'h23',
  });

  const baseDay = new Date(nowMs);
  baseDay.setUTCHours(0, 0, 0, 0);

  for (let offset = -1; offset <= 2; offset++) {
    const dayStartMs = baseDay.getTime() + offset * 86_400_000;
    let rolloverTs: number | null = null;
    let nyWeekday = '';

    for (const utcHour of [21, 22]) {
      const candidate = dayStartMs + utcHour * 3_600_000;
      const parts = nyPartsFmt.formatToParts(new Date(candidate));
      const hourPart = parts.find((p) => p.type === 'hour')?.value;
      const weekdayPart = parts.find((p) => p.type === 'weekday')?.value || '';
      if (hourPart === '17') {
        rolloverTs = candidate;
        nyWeekday = weekdayPart;
        break;
      }
    }

    if (!rolloverTs || nyWeekday === 'Sat') continue;
    if (rolloverTs < nowMs - 60 * 60_000 || rolloverTs > nowMs + 48 * 60 * 60_000) continue;

    const title =
      nyWeekday === 'Fri'
        ? 'FX/Gold Weekly Market Close (NY 17:00 ET)'
        : nyWeekday === 'Sun'
          ? 'FX/Gold Weekly Market Open (NY 17:00 ET)'
          : 'Exness Daily Rollover & Spread Window (NY 17:00 ET)';

    results.push({
      id: `rollover-${rolloverTs}`,
      title,
      currency: 'ALL',
      impact: 'NO_TRADE_WINDOW',
      timestamp: rolloverTs,
      forecast: 'Spread Widening',
      previous: 'Normal',
      source: 'market_schedule',
    });
  }

  return results;
}

function parseDirectForexFactoryFeed(
  raw: Array<{
    title?: unknown;
    country?: unknown;
    date?: unknown;
    impact?: unknown;
    forecast?: unknown;
    previous?: unknown;
  }>
): NewsEvent[] {
  const parsed: NewsEvent[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rawImpact = String(item.impact || '').trim().toLowerCase();
    const impact: NewsEvent['impact'] | null =
      rawImpact === 'high'
        ? 'HIGH'
        : rawImpact === 'medium'
          ? 'MEDIUM'
          : rawImpact === 'holiday'
            ? 'NO_TRADE_WINDOW'
            : null;
    if (!impact) continue;

    const ts = Date.parse(String(item.date || ''));
    if (!Number.isFinite(ts)) continue;
    const title = String(item.title || '').trim().slice(0, 120);
    if (!title) continue;
    const currency =
      String(item.country || 'ALL')
        .trim()
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 10) || 'ALL';
    const forecast = String(item.forecast || '').trim().slice(0, 32);
    const previous = String(item.previous || '').trim().slice(0, 32);
    const slug = title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)/g, '')
      .slice(0, 28);

    parsed.push({
      id: `ff-${currency.toLowerCase()}-${ts}-${slug || 'ev'}`,
      title,
      currency,
      impact,
      timestamp: ts,
      ...(forecast ? { forecast } : {}),
      ...(previous ? { previous } : {}),
      source: 'faireconomy_live',
    });
  }
  return parsed;
}

export async function fetchNewsCalendarResilient(): Promise<NewsEvent[]> {
  const now = Date.now();
  if (lastClientCalendarEvents.length > 0 && now - lastClientCalendarFetch < CLIENT_CALENDAR_CACHE_MS) {
    return lastClientCalendarEvents;
  }

  if (!isBackendTemporarilySkipped()) {
    try {
      const res = await fetch('/api/news/calendar');
      const data = await safeParseJson<{ events?: NewsEvent[] }>(res);
      if (data && Array.isArray(data.events)) {
        lastClientCalendarFetch = now;
        lastClientCalendarEvents = data.events;
        return data.events;
      }
      if (res.status === 404 || !(res.headers.get('content-type') || '').includes('application/json')) {
        markBackendUnavailable();
      }
    } catch {
      markBackendUnavailable();
    }
  }

  // Static-host fallback: check localStorage cache -> direct live feed -> real NY 17:00 rollover windows
  let liveEvents: NewsEvent[] = [];
  if (typeof window !== 'undefined') {
    try {
      const cachedRaw = localStorage.getItem(DIRECT_FF_STORAGE_KEY);
      if (cachedRaw) {
        const parsed = JSON.parse(cachedRaw) as { fetchedAt?: number; events?: NewsEvent[] };
        if (
          parsed &&
          typeof parsed.fetchedAt === 'number' &&
          now - parsed.fetchedAt < DIRECT_FF_TTL_MS &&
          Array.isArray(parsed.events)
        ) {
          liveEvents = parsed.events;
        }
      }
    } catch {
      // ignore corrupted cache
    }
  }

  if (liveEvents.length === 0) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 4500);
      const res = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
        signal: controller.signal,
      });
      clearTimeout(timer);
      if (res.ok) {
        const raw = await res.json();
        if (Array.isArray(raw)) {
          liveEvents = parseDirectForexFactoryFeed(raw);
          if (typeof window !== 'undefined' && liveEvents.length > 0) {
            localStorage.setItem(
              DIRECT_FF_STORAGE_KEY,
              JSON.stringify({ fetchedAt: now, events: liveEvents })
            );
          }
        }
      }
    } catch {
      // CORS/network fallback to rollover windows only (no fake news)
    }
  }

  const minWindow = now - 60 * 60_000;
  const maxWindow = now + 72 * 60 * 60_000;
  const combined = [...liveEvents, ...getNyRolloverWindowsClient(now)]
    .filter((ev) => ev.timestamp >= minWindow && ev.timestamp <= maxWindow)
    .sort((a, b) => a.timestamp - b.timestamp);

  lastClientCalendarFetch = now;
  lastClientCalendarEvents = combined;
  return combined;
}

