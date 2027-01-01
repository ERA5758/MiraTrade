// Progres animasi Scan Pasar manual (permintaan pengguna 2 Jan 2027:
// "animasinya scan kok gak ada ya?"). Animasi mengikuti progres
// request asli per pair, bukan timer palsu: pair menyala emas saat
// request-nya berjalan, centang hijau saat hasil aslinya datang,
// dilewati beralasan bila server melewatinya.

export type MarketScanPairState = 'pending' | 'scanning' | 'done' | 'skipped';

import type { CommandDeckMiniTimeframe } from '../components/commandDeck';

export interface MarketScanProgressEntry {
  mini?: CommandDeckMiniTimeframe[];
  symbol: string;
  state: MarketScanPairState;
  regimeLabel?: string;
  error?: string;
  best?: boolean;
}

export function initMarketScanProgress(symbols: string[]): MarketScanProgressEntry[] {
  return symbols.map((symbol) => ({ symbol, state: 'pending' as const }));
}

export function markMarketScanScanning(
  entries: MarketScanProgressEntry[],
  symbol: string
): MarketScanProgressEntry[] {
  return entries.map((e) =>
    e.symbol === symbol && e.state === 'pending' ? { ...e, state: 'scanning' as const } : e
  );
}

export function markMarketScanResult(
  entries: MarketScanProgressEntry[],
  result: { symbol: string; ok: boolean; error?: string; scan?: { regimeLabel?: string; timeframes?: Array<{ mini?: CommandDeckMiniTimeframe }> } }
): MarketScanProgressEntry[] {
  return entries.map((e) =>
    e.symbol === result.symbol
      ? {
          ...e,
          state: result.ok ? ('done' as const) : ('skipped' as const),
          regimeLabel: result.ok ? result.scan?.regimeLabel : undefined,
          mini: result.ok
            ? (result.scan?.timeframes || []).map((t) => t.mini).filter(Boolean) as CommandDeckMiniTimeframe[]
            : undefined,
          error: result.ok ? undefined : result.error,
        }
      : e
  );
}

export function markMarketScanBest(
  entries: MarketScanProgressEntry[],
  bestSymbol: string | null
): MarketScanProgressEntry[] {
  return entries.map((e) => ({ ...e, best: Boolean(bestSymbol) && e.symbol === bestSymbol }));
}

/** Label fase jujur: pair yang request-nya sedang berjalan. */
export function marketScanPhaseLabel(entries: MarketScanProgressEntry[]): string {
  const active = entries.filter((e) => e.state === 'scanning').map((e) => e.symbol);
  if (active.length) return `AUTO SCAN · ${active.join(' · ')}`;
  const done = entries.filter((e) => e.state === 'done' || e.state === 'skipped').length;
  if (entries.length && done === entries.length) return 'SCAN SELESAI';
  return 'AUTO SCAN';
}
