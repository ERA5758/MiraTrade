import { getSymbolMeta, type AssetClass, type Language } from '../types/trading.ts';
import { isDisabledCryptoSymbol } from '../engine/marketScanPairs.ts';

export type MarketSessionReason =
  | 'OPEN'
  | 'OPEN_24_7'
  | 'WEEKEND'
  | 'DAILY_BREAK'
  | 'AFTER_HOURS'
  | 'BROKER_DISABLED';

export interface MarketSessionStatus {
  isOpen: boolean;
  assetClass: AssetClass;
  reason: MarketSessionReason;
  labelId: string;
  labelEn: string;
  nextOpenAtMs: number | null;
  lastCloseAtMs: number | null;
}

const nyPartsFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const WEEKDAY_INDEX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getNyClock(ms: number): { day: number; hour: number; minute: number } {
  const parts = nyPartsFormatter.formatToParts(new Date(ms));
  const wd = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
  const hourStr = parts.find((p) => p.type === 'hour')?.value || '0';
  const minStr = parts.find((p) => p.type === 'minute')?.value || '0';
  const rawHour = Number(hourStr);
  return {
    day: WEEKDAY_INDEX[wd] ?? 1,
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(minStr),
  };
}

/**
 * Checks whether an asset class is open at a given epoch timestamp (ms),
 * using DST-aware America/New_York broker/exchange hours (matching Exness):
 * - CRYPTO: 24/7
 * - FOREX: Closed Fri 17:00 ET -> Sun 17:00 ET
 * - METAL / COMMODITY / INDEX: Closed Fri 17:00 ET -> Sun 18:00 ET, daily break Mon-Thu 17:00-18:00 ET
 * - STOCK: Open Mon-Fri 09:30-16:00 ET
 */
export function evaluateAssetClassOpenAt(
  assetClass: AssetClass,
  ms: number
): { isOpen: boolean; reason: MarketSessionReason } {
  if (assetClass === 'CRYPTO') {
    return { isOpen: true, reason: 'OPEN_24_7' };
  }

  const { day, hour, minute } = getNyClock(ms);
  const minsOfDay = hour * 60 + minute;

  if (assetClass === 'STOCK') {
    if (day === 0 || day === 6) {
      return { isOpen: false, reason: 'WEEKEND' };
    }
    if (minsOfDay >= 9 * 60 + 30 && minsOfDay < 16 * 60) {
      return { isOpen: true, reason: 'OPEN' };
    }
    return { isOpen: false, reason: 'AFTER_HOURS' };
  }

  if (assetClass === 'FOREX') {
    if (day === 6) return { isOpen: false, reason: 'WEEKEND' };
    if (day === 5 && minsOfDay >= 17 * 60) return { isOpen: false, reason: 'WEEKEND' };
    if (day === 0 && minsOfDay < 17 * 60) return { isOpen: false, reason: 'WEEKEND' };
    return { isOpen: true, reason: 'OPEN' };
  }

  // METAL, COMMODITY, INDEX (Exness standard NY 17:00-18:00 daily break, Sun 18:00 ET open)
  if (day === 6) return { isOpen: false, reason: 'WEEKEND' };
  if (day === 5 && minsOfDay >= 17 * 60) return { isOpen: false, reason: 'WEEKEND' };
  if (day === 0 && minsOfDay < 18 * 60) return { isOpen: false, reason: 'WEEKEND' };
  if (day >= 1 && day <= 4 && hour === 17) return { isOpen: false, reason: 'DAILY_BREAK' };
  return { isOpen: true, reason: 'OPEN' };
}

function findNextOpenMs(assetClass: AssetClass, fromMs: number): number | null {
  if (assetClass === 'CRYPTO') return null;
  const startMin = Math.ceil(fromMs / 60_000) * 60_000;
  // Scan forward in 15-min steps (max 96h covers full weekend)
  for (let offsetMin = 15; offsetMin <= 96 * 60; offsetMin += 15) {
    const candidate = startMin + offsetMin * 60_000;
    if (evaluateAssetClassOpenAt(assetClass, candidate).isOpen) {
      // Refine backward to exact minute
      let exact = candidate;
      while (
        exact - 60_000 >= startMin &&
        evaluateAssetClassOpenAt(assetClass, exact - 60_000).isOpen
      ) {
        exact -= 60_000;
      }
      return exact;
    }
  }
  return null;
}

function findLastCloseMs(assetClass: AssetClass, fromMs: number): number | null {
  if (assetClass === 'CRYPTO') return null;
  const startMin = Math.floor(fromMs / 60_000) * 60_000;
  // Scan backward in 15-min steps (max 96h covers full weekend)
  for (let offsetMin = 15; offsetMin <= 96 * 60; offsetMin += 15) {
    const candidate = startMin - offsetMin * 60_000;
    if (evaluateAssetClassOpenAt(assetClass, candidate).isOpen) {
      // Advance to the exact minute it closed
      let closeMs = candidate + 60_000;
      while (
        closeMs < startMin &&
        evaluateAssetClassOpenAt(assetClass, closeMs).isOpen
      ) {
        closeMs += 60_000;
      }
      return closeMs - 60_000;
    }
  }
  return null;
}

export function getAssetClassMarketStatus(
  assetClass: AssetClass,
  nowMs: number = Date.now()
): MarketSessionStatus {
  const res = evaluateAssetClassOpenAt(assetClass, nowMs);
  if (res.isOpen) {
    return {
      isOpen: true,
      assetClass,
      reason: res.reason,
      labelId: res.reason === 'OPEN_24_7' ? 'Buka 24/7' : 'Pasar Buka',
      labelEn: res.reason === 'OPEN_24_7' ? 'Open 24/7' : 'Market Open',
      nextOpenAtMs: null,
      lastCloseAtMs: null,
    };
  }

  const labelId =
    res.reason === 'WEEKEND'
      ? 'Pasar Tutup (Akhir Pekan)'
      : res.reason === 'DAILY_BREAK'
        ? 'Jeda Sesi Harian (Maintenance)'
        : 'Pasar Tutup (Di Luar Jam Bursa)';
  const labelEn =
    res.reason === 'WEEKEND'
      ? 'Market Closed (Weekend)'
      : res.reason === 'DAILY_BREAK'
        ? 'Daily Maintenance Break'
        : 'Market Closed (After Hours)';

  return {
    isOpen: false,
    assetClass,
    reason: res.reason,
    labelId,
    labelEn,
    nextOpenAtMs: findNextOpenMs(assetClass, nowMs),
    lastCloseAtMs: findLastCloseMs(assetClass, nowMs),
  };
}

export function getMarketSessionStatus(
  symbol: string,
  nowMs: number = Date.now()
): MarketSessionStatus {
  // Crypto selain BTC/ETH dinonaktifkan broker Exness (2 Jan 2027
  // 21.28 WIB): bukan tutup akhir pekan, bot existing dijeda berlabel
  // jujur dan setup baru ditolak.
  if (isDisabledCryptoSymbol(symbol)) {
    return {
      isOpen: false,
      assetClass: 'CRYPTO',
      reason: 'BROKER_DISABLED',
      labelId: 'Dinonaktifkan broker Exness · hanya BTC/ETH',
      labelEn: 'Disabled by Exness broker · BTC/ETH only',
      nextOpenAtMs: null,
      lastCloseAtMs: null,
    };
  }
  // BTC/ETH bentuk USD katalog bot juga crypto 24/7.
  const clean = String(symbol || '').toUpperCase().replace(/[^A-Z0-9]/g, '').replace(/(M|C|Z)$/, '');
  if (clean === 'BTCUSD' || clean === 'ETHUSD' || clean === 'BTCUSDT' || clean === 'ETHUSDT') {
    return getAssetClassMarketStatus('CRYPTO', nowMs);
  }
  const meta = getSymbolMeta(symbol);
  return getAssetClassMarketStatus(meta.assetClass, nowMs);
}

export function formatTimeUntilOpen(
  nextOpenAtMs: number | null | undefined,
  nowMs: number,
  language: Language
): string {
  if (!nextOpenAtMs || nextOpenAtMs <= nowMs) return '';
  const totalMin = Math.max(1, Math.ceil((nextOpenAtMs - nowMs) / 60_000));
  const hrs = Math.floor(totalMin / 60);
  const mins = totalMin % 60;
  if (hrs <= 0) {
    return language === 'id' ? `Buka ${mins}m lagi` : `Opens in ${mins}m`;
  }
  if (mins === 0) {
    return language === 'id' ? `Buka ${hrs}j lagi` : `Opens in ${hrs}h`;
  }
  return language === 'id' ? `Buka ${hrs}j ${mins}m lagi` : `Opens in ${hrs}h ${mins}m`;
}

/**
 * Generates `count` ascending bar timestamps (unix seconds) that fall exclusively
 * within open market hours for the given asset class.
 */
export function buildOpenMarketBarTimestamps(
  assetClass: AssetClass,
  nowSec: number,
  stepSec: number,
  count: number
): number[] {
  const safeStep = Math.max(60, stepSec);
  if (assetClass === 'CRYPTO') {
    const currentBucket = Math.floor(nowSec / safeStep) * safeStep;
    const out: number[] = [];
    for (let i = count - 1; i >= 0; i--) {
      out.push(currentBucket - i * safeStep);
    }
    return out;
  }

  let cursor = Math.floor(nowSec / safeStep) * safeStep;
  const rev: number[] = [];
  const maxSteps = Math.max(count * 8, 2500);
  let steps = 0;

  while (rev.length < count && steps < maxSteps) {
    if (evaluateAssetClassOpenAt(assetClass, cursor * 1000).isOpen) {
      rev.push(cursor);
    }
    cursor -= safeStep;
    steps += 1;
  }

  // Safety fallback if somehow exhausted
  if (rev.length === 0) {
    const fallbackEnd = Math.floor(nowSec / safeStep) * safeStep;
    for (let i = 0; i < count; i++) rev.push(fallbackEnd - i * safeStep);
  }
  return rev.reverse();
}
