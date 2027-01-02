import React from 'react';
import { getDisplayLocale } from '../i18n/language';
import { auth } from '../firebase';
import type { ActiveBot, Language } from '../types/trading';
import { eaCategoryLabel } from '../engine/eaCategories';
import { formatWibDateTime } from '../engine/botDeadline';
import { useMiraCommandDeck } from './MiraCommandDeck';
import {
  buildCommandDeckScanPairs,
  commandDeckMarketScanOutcome,
  type CommandDeckScanPair,
} from './commandDeck';
import {
  initMarketScanProgress,
  markMarketScanBest,
  markMarketScanResult,
  markMarketScanScanning,
} from '../engine/marketScanProgress';
import {
  MARKET_SCAN_GROUPS,
  MARKET_SCAN_SYMBOLS,
  marketScanPairLabel,
  normalizeMarketScanSymbols,
} from '../engine/marketScanPairs';

// Mira Scan Pasar: tombol sebelum mulai trading. Mira membaca rezim pasar
// H1/M15/M5 dari candle asli (server), menampilkan indikator yang dipakai
// beserta nilainya, kategori EA yang cocok/dihindari, sesi, volatilitas,
// dan masa berlaku hasil 1 jam. Bukan sinyal buy/sell, bukan janji profit.

// 7 pair: crypto BTC/ETH saja (pair crypto lain dinonaktifkan broker
// Exness, 2 Jan 2027 21.28 WIB) label USDT + emas/forex.
const PAIRS: readonly string[] = MARKET_SCAN_SYMBOLS;

export interface ScanPairResult {
  symbol: string;
  label: string;
  ok: boolean;
  best?: boolean;
  error?: string;
  scan?: ScanResult;
  sourceLabel?: string;
  brokerSymbol?: string;
}

export interface ScanIndicator {
  key: string;
  label: string;
  value: string;
  reading: string;
}
export interface ScanTimeframe {
  timeframe: string;
  role: string;
  regimeLabel: string;
  direction: string;
  confidenceScore: number;
  confidenceLabel: string;
  indicators: ScanIndicator[];
  mini?: import('./commandDeck').CommandDeckMiniTimeframe;
}
export interface ScanResult {
  regimeLabel: string;
  direction: string;
  confidenceScore: number;
  confidenceLabel: string;
  summary: string;
  confluenceNote: string;
  session: { label: string; isOpen: boolean; note: string };
  volatilityWarning: string | null;
  timeframes: ScanTimeframe[];
  suitableCategories: { category: string; eaNames: string[]; reason: string }[];
  avoidCategories: { category: string; reason: string }[];
  price: number;
  deadlineRecommendation?: { activeUntilMs: number; reason: string; categories: string[] };
  scannedAtMs: number;
  validUntilMs: number;
  dataNote?: string;
  marketClosed?: boolean;
  dataStale?: boolean;
}

const wibTime = (ms: number) =>
  new Intl.DateTimeFormat(getDisplayLocale(), {
    timeZone: 'Asia/Jakarta',
    hour: '2-digit',
    minute: '2-digit',
  }).format(new Date(ms)) + ' WIB';

export interface MarketScanPanelProps {
  language: Language;
  /** Pair scan terkontrol dari App supaya sinkron dua arah dengan simbol chart utama. */
  symbol?: string;
  onSymbolChange?: (symbol: string) => void;
  /** Bot aktif pengguna; tombol terapkan deadline hanya untuk kategori cocok. */
  activeBots?: ActiveBot[];
  onApplyDeadline?: (botIds: string[], activeUntilMs: number) => void;
  /**
   * Hasil scan selesai diteruskan ke App supaya tombol Play penjelasan
   * Mira di Dashboard Orbit (di atas panel ini) bisa membacakan rezim,
   * indikator, kategori cocok, dan deadline rekomendasi sambil
   * menyalakan benang ke EA yang disebut.
   */
  onScanComplete?: (scan: ScanResult, symbol: string) => void;
  /** Tampilkan petunjuk tombol Play penjelasan di dashboard orbit. */
  orbitExplainHint?: boolean;
}

export const MarketScanPanel: React.FC<MarketScanPanelProps> = ({
  language,
  symbol: controlledSymbol,
  onSymbolChange,
  activeBots = [],
  onApplyDeadline,
  onScanComplete,
  orbitExplainHint = false,
}) => {
  const id = language === 'id';
  const [internalSymbol, setInternalSymbol] = React.useState('XAUUSD');
  const symbol = controlledSymbol || internalSymbol;
  const [applied, setApplied] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [results, setResults] = React.useState<ScanPairResult[]>([]);
  const [detailSymbol, setDetailSymbol] = React.useState<string>('');
  const [checked, setChecked] = React.useState<string[]>(() =>
    normalizeMarketScanSymbols(controlledSymbol || 'XAUUSD')
  );
  const [disclaimer, setDisclaimer] = React.useState('');
  const [nowMs, setNowMs] = React.useState(Date.now());
  const deck = useMiraCommandDeck(id ? 'id' : 'en');

  React.useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const detail = results.find((r) => r.symbol === detailSymbol && r.ok) ||
    results.find((r) => r.best && r.ok) ||
    results.find((r) => r.ok) || null;
  const scan = detail?.scan || null;
  const sourceLabel = detail?.sourceLabel || '';
  const expired = scan !== null && nowMs > scan.validUntilMs;

  const togglePair = (pair: string) => {
    setChecked((prev) =>
      prev.includes(pair) ? prev.filter((x) => x !== pair) : [...prev, pair]
    );
    // Chart utama ikut pair terakhir yang diketuk.
    setInternalSymbol(pair);
    onSymbolChange?.(pair);
  };

  const runScan = async (symbols: string[]) => {
    const wanted = normalizeMarketScanSymbols(symbols);
    if (!wanted.length) {
      setError(id ? 'Centang minimal satu pair dulu.' : 'Check at least one pair first.');
      return;
    }
    setLoading(true);
    setError(null);
    setResults([]);
    // Overlay Command Deck yang sama seperti autopilot (koreksi
    // pengguna 2 Jan 2027: animasi yang sebelumnya), progres dari
    // request asli per pair. Lewati menutup overlay, scan lanjut dan
    // hasil tetap tampil di kartu.
    let progress = initMarketScanProgress(wanted);
    const collected = new Map<string, ScanPairResult>();
    const toDeckPairs = (): CommandDeckScanPair[] =>
      buildCommandDeckScanPairs({
        pairMode: 'auto',
        symbols: wanted,
        language: id ? 'id' : 'en',
        radarPairs: progress
          .filter((e) => e.state === 'done' || e.state === 'skipped')
          .map((e) => ({
            symbol: e.symbol,
            regimeLabel: e.regimeLabel,
            error: e.state === 'skipped' ? e.error || (id ? 'dilewati' : 'skipped') : null,
            best: e.best,
            mini: e.mini,
          })),
      });
    const scanOne = async (sym: string, token: string): Promise<ScanPairResult> => {
      const res = await fetch('/api/market/scan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ symbols: [sym] }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `Server error (${res.status})`);
      setDisclaimer(data.disclaimer || '');
      const row = (Array.isArray(data.results) ? data.results : [])[0] as ScanPairResult | undefined;
      return row || { symbol: sym, label: marketScanPairLabel(sym), ok: false, error: id ? 'hasil kosong dari server' : 'empty server result' };
    };
    try {
      await deck.start({
        symbol: wanted[0],
        mode: 'scan',
        progressive: true,
        scanPairs: toDeckPairs(),
        run: async (report) => {
          const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
          let cursor = 0;
          const worker = async () => {
            while (cursor < wanted.length) {
              const sym = wanted[cursor++];
              progress = markMarketScanScanning(progress, sym);
              report?.(toDeckPairs(), sym);
              try {
                const row = await scanOne(sym, token);
                collected.set(sym, row);
                progress = markMarketScanResult(progress, row);
              } catch (err) {
                const row: ScanPairResult = {
                  symbol: sym, label: marketScanPairLabel(sym), ok: false,
                  error: err instanceof Error ? err.message : (id ? 'scan gagal' : 'scan failed'),
                };
                collected.set(sym, row);
                progress = markMarketScanResult(progress, row);
              }
              const partial = wanted.filter((s) => collected.has(s)).map((s) => collected.get(s)!);
              setResults(partial);
              report?.(toDeckPairs(), null);
            }
          };
          await Promise.all([worker(), worker(), worker()]);
          const list = wanted.map((s) => collected.get(s)!).filter(Boolean);
          // Bintang TERBAIK dari skor asli hasil scan.
          const bestRow = list.filter((r) => r.ok && r.scan).sort(
            (a, b) => (b.scan!.confidenceScore || 0) - (a.scan!.confidenceScore || 0)
          )[0];
          const finalList = list.map((r) => ({ ...r, best: Boolean(bestRow) && r.symbol === bestRow.symbol }));
          progress = markMarketScanBest(progress, bestRow?.symbol || null);
          setResults(finalList);
          const best = finalList.find((r) => r.best && r.ok) || finalList.find((r) => r.ok);
          setDetailSymbol(best?.symbol || '');
          if (best?.scan) onScanComplete?.(best.scan, best.symbol);
          setApplied(false);
          setNowMs(Date.now());
          if (finalList.length && !finalList.some((r) => r.ok)) {
            setError(id
              ? 'Semua pair yang dipilih dilewati; alasannya ada di kartu tiap pair di bawah.'
              : 'Every selected pair was skipped; reasons are on each pair card below.');
          }
          return {
            outcome: commandDeckMarketScanOutcome(finalList, id ? 'id' : 'en'),
            scanPairs: toDeckPairs(),
          };
        },
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan gagal. Coba lagi.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 space-y-3">
      {deck.overlay}
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
            🔍 {id ? 'Scan Pasar Mira' : 'Mira Market Scan'}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            {id
              ? 'Centang pair, Mira baca H1 arah · M15 struktur · M5 timing dari candle broker, lalu rekomendasikan kategori EA per pair.'
              : 'Check pairs; Mira reads H1/M15/M5 broker candles and recommends EA categories per pair.'}
          </div>
        </div>
      </div>

      {MARKET_SCAN_GROUPS.map((group) => (
        <div key={group.id} className="space-y-1">
          <div className="text-[9px] font-bold tracking-wider text-slate-500 dark:text-slate-400">
            {id ? group.labelId : group.labelEn}
          </div>
          <div className="flex flex-wrap gap-1.5">
            {group.symbols.map((p) => {
              const on = checked.includes(p);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => togglePair(p)}
                  className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
                    on
                      ? 'bg-amber-500 text-black'
                      : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
                  }`}
                >
                  {on ? '✓ ' : ''}{marketScanPairLabel(p)}
                </button>
              );
            })}
          </div>
        </div>
      ))}

      <div className="flex gap-2">
        <button
          type="button"
          onClick={() => void runScan(checked)}
          disabled={loading || checked.length === 0}
          className="flex-1 rounded-md bg-amber-500 px-3 py-2 text-[11px] font-bold text-black transition-colors hover:bg-amber-400 disabled:opacity-50"
        >
          {loading
            ? id ? 'Memindai…' : 'Scanning…'
            : id
              ? `Scan Terpilih (${checked.length} pair)`
              : `Scan Selected (${checked.length} pairs)`}
        </button>
        <button
          type="button"
          onClick={() => {
            setChecked([...PAIRS]);
            void runScan([...PAIRS]);
          }}
          disabled={loading}
          className="flex-1 rounded-md border border-amber-500/60 px-3 py-2 text-[11px] font-bold text-amber-600 transition-colors hover:bg-amber-500/10 disabled:opacity-50 dark:text-amber-300"
        >
          {id ? `Scan Semua (${MARKET_SCAN_SYMBOLS.length} pair)` : `Scan All (${MARKET_SCAN_SYMBOLS.length} pairs)`}
        </button>
      </div>

      {results.length > 0 && (
        <div className="grid grid-cols-1 gap-1.5 min-[420px]:grid-cols-2">
          {results.map((r) => (
            <button
              key={r.symbol}
              type="button"
              onClick={() => {
                if (r.ok) {
                  setDetailSymbol(r.symbol);
                  setInternalSymbol(r.symbol);
                  onSymbolChange?.(r.symbol);
                }
              }}
              className={`rounded-lg border px-2.5 py-2 text-left ${
                detail?.symbol === r.symbol && r.ok
                  ? 'border-amber-500 bg-amber-500/10'
                  : 'border-slate-300 bg-white/60 dark:border-slate-700 dark:bg-slate-900/60'
              }`}
            >
              <div className="flex items-center justify-between gap-1">
                <span className="text-[11px] font-bold text-slate-900 dark:text-slate-50">
                  {r.label}{r.best ? ' ★' : ''}
                </span>
                {r.best && (
                  <span className="rounded-full bg-amber-500 px-1.5 py-0.5 text-[8px] font-bold text-black">
                    {id ? 'TERBAIK' : 'BEST'}
                  </span>
                )}
              </div>
              {r.ok && r.scan ? (
                <div className="mt-0.5 text-[10px] leading-snug text-slate-600 dark:text-slate-300">
                  {r.scan.regimeLabel} · {r.scan.direction} · {r.scan.confidenceScore}/100
                  <br />
                  {id ? 'Cocok' : 'Fits'}:{' '}
                  {r.scan.suitableCategories.map((c) => c.category).join(', ') || (id ? 'tidak ada' : 'none')}
                  {' · '}
                  {id ? 'Hindari' : 'Avoid'}:{' '}
                  {r.scan.avoidCategories.map((c) => c.category).join(', ') || '-'}
                  <br />
                  {r.scan.marketClosed
                    ? id ? '🌙 Pasar tutup / data lama' : '🌙 Market closed / stale'
                    : `${id ? 'Berlaku sampai' : 'Valid until'} ${wibTime(r.scan.validUntilMs)}`}
                </div>
              ) : (
                <div className="mt-0.5 text-[10px] leading-snug text-red-600 dark:text-red-300">
                  {id ? 'Dilewati: ' : 'Skipped: '}{r.error}
                </div>
              )}
            </button>
          ))}
        </div>
      )}

      {error && (
        <div className="rounded-md border border-red-500/40 bg-red-500/10 px-2.5 py-2 text-[11px] text-red-600 dark:text-red-300">
          {error}
        </div>
      )}

      {scan && (
        <div className={`space-y-3 ${expired ? 'opacity-60' : ''}`}>
          <div className="flex flex-wrap items-baseline gap-x-2">
            <span className="text-base font-bold text-slate-900 dark:text-slate-50">{scan.regimeLabel}</span>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              {detail ? detail.label : symbol} · {id ? 'keyakinan' : 'confidence'} {scan.confidenceLabel} ({scan.confidenceScore}/100)
            </span>
          </div>
          <div className="text-[11px] text-slate-600 dark:text-slate-300">
            {id ? 'Discan' : 'Scanned'} {wibTime(scan.scannedAtMs)} · {id ? 'berlaku sampai' : 'valid until'}{' '}
            {wibTime(scan.validUntilMs)}
            {expired && (
              <span className="ml-1 font-semibold text-red-500">
                — {id ? 'sudah kedaluwarsa, scan ulang dulu sebelum trading.' : 'expired, rescan before trading.'}
              </span>
            )}
          </div>
          {orbitExplainHint && !expired && (
            <div className="rounded-md border border-cyan-500/40 bg-cyan-500/10 px-2.5 py-2 text-[11px] font-semibold text-cyan-700 dark:text-cyan-300">
              {id
                ? '▶ Penjelasan Mira siap: tekan tombol Play penjelasan Mira di Dashboard Orbit di atas — Mira menunjuk EA yang disebut sambil menjelaskan rezim, indikator, kategori cocok, dan deadline.'
                : '▶ Mira explanation ready: press the Play Mira explanation button on the Orbit Dashboard above — Mira points at each EA she names.'}
            </div>
          )}
          {scan.dataNote && (
            <div className={`rounded-md px-2.5 py-2 text-[11px] ${scan.marketClosed || scan.dataStale ? 'border border-amber-500/50 bg-amber-500/10 font-semibold text-amber-700 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'}`}>
              {scan.marketClosed ? '🌙 ' : scan.dataStale ? '⚠️ ' : ''}{scan.dataNote}
            </div>
          )}
          <p className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-200">{scan.summary}</p>
          <p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">{scan.confluenceNote}</p>

          <div className="rounded-md bg-slate-100 dark:bg-slate-900 px-2.5 py-2 text-[11px] text-slate-700 dark:text-slate-200">
            <span className="font-semibold">{scan.session.label}.</span> {scan.session.note}
          </div>
          {scan.volatilityWarning && (
            <div className="rounded-md border border-red-500/50 bg-red-500/10 px-2.5 py-2 text-[11px] font-semibold text-red-600 dark:text-red-300">
              ⚠️ {scan.volatilityWarning}
            </div>
          )}

          <div className="space-y-2">
            {scan.timeframes.map((tf) => (
              <details key={tf.timeframe} className="rounded-md border border-slate-300/60 dark:border-slate-700 px-2.5 py-2">
                <summary className="cursor-pointer text-[11px] font-semibold text-slate-800 dark:text-slate-100">
                  {tf.timeframe} {tf.role}: {tf.regimeLabel} · {tf.confidenceLabel} ({tf.confidenceScore}/100)
                </summary>
                <div className="mt-2 space-y-1">
                  {tf.indicators.map((ind) => (
                    <div key={ind.key} className="flex flex-wrap justify-between gap-x-2 text-[10px]">
                      <span className="text-slate-500 dark:text-slate-400">{ind.label}</span>
                      <span className="font-mono-num text-slate-800 dark:text-slate-100">
                        {ind.value} — {ind.reading}
                      </span>
                    </div>
                  ))}
                </div>
              </details>
            ))}
          </div>

          {scan.suitableCategories.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                ✅ {id ? 'Kategori EA yang cocok sekarang' : 'Suitable EA categories now'}
              </div>
              {scan.suitableCategories.map((c) => (
                <div key={c.category} className="rounded-md bg-emerald-500/10 px-2.5 py-2 text-[11px] text-slate-700 dark:text-slate-200">
                  <span className="font-semibold">{c.category}</span> — {c.reason}
                  {c.eaNames.length > 0 && (
                    <div className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">{c.eaNames.join(' · ')}</div>
                  )}
                </div>
              ))}
            </div>
          )}
          {scan.avoidCategories.length > 0 && (
            <div className="space-y-1.5">
              <div className="text-[11px] font-bold text-red-500">
                🚫 {id ? 'Sebaiknya dihindari sekarang' : 'Better avoided now'}
              </div>
              {scan.avoidCategories.map((c) => (
                <div key={c.category} className="rounded-md bg-red-500/10 px-2.5 py-2 text-[11px] text-slate-700 dark:text-slate-200">
                  <span className="font-semibold">{c.category}</span> — {c.reason}
                </div>
              ))}
            </div>
          )}

          {scan.deadlineRecommendation && !expired && (() => {
            const rec = scan.deadlineRecommendation;
            const matching = activeBots.filter(
              (b) =>
                b.running &&
                b.config.botType === 'SCALPING' &&
                rec.categories.includes(eaCategoryLabel(b.config.scalpingStrategyId, 'id'))
            );
            return (
              <div className="rounded-md border border-amber-500/50 bg-amber-500/10 px-2.5 py-2 space-y-1.5">
                <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300">
                  ⏰ {id ? 'Rekomendasi batas aktif EA' : 'Recommended EA active-until'}:{' '}
                  {formatWibDateTime(rec.activeUntilMs)}
                </div>
                <p className="text-[11px] leading-relaxed text-slate-700 dark:text-slate-200">{rec.reason}</p>
                <p className="text-[11px] font-semibold leading-relaxed text-red-600 dark:text-red-300">
                  {id
                    ? 'Lewat jam itu EA berhenti entry baru. Posisi terbuka tidak ditutup paksa kecuali Anda memilih "tutup posisi saat deadline" di kartu bot. Ini batas waktu, bukan janji profit.'
                    : 'After that time the EA stops new entries. Open positions are not force-closed unless you chose "close positions at deadline" on the bot card. This is a time limit, not a profit promise.'}
                </p>
                {onApplyDeadline && matching.length > 0 && (
                  <button
                    type="button"
                    disabled={applied}
                    onClick={() => {
                      onApplyDeadline(matching.map((b) => b.id), rec.activeUntilMs);
                      setApplied(true);
                    }}
                    className="w-full rounded-md bg-amber-500 px-3 py-2 text-[11px] font-bold text-black hover:bg-amber-400 disabled:opacity-60"
                  >
                    {applied
                      ? id ? `✓ Deadline diterapkan ke ${matching.length} bot kategori cocok` : `✓ Deadline applied to ${matching.length} matching bots`
                      : id
                        ? `Terapkan ke ${matching.length} bot kategori cocok (${rec.categories.join(', ')})`
                        : `Apply to ${matching.length} matching-category bots (${rec.categories.join(', ')})`}
                  </button>
                )}
                {onApplyDeadline && matching.length === 0 && (
                  <p className="text-[10px] text-slate-500 dark:text-slate-400">
                    {id
                      ? 'Belum ada bot EA aktif kategori cocok; deadline tetap bisa diatur manual di kartu bot / formulir bot.'
                      : 'No active EA bot in a matching category yet; set the deadline manually on the bot card/form.'}
                  </p>
                )}
              </div>
            );
          })()}

          <div className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
            {sourceLabel} {disclaimer}
          </div>
        </div>
      )}
    </div>
  );
};
