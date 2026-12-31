import React from 'react';
import { auth } from '../firebase';
import type { ActiveBot, Language } from '../types/trading';
import { eaCategoryLabel } from '../engine/eaCategories';
import { formatWibDateTime } from '../engine/botDeadline';

// Mira Scan Pasar: tombol sebelum mulai trading. Mira membaca rezim pasar
// H1/M15/M5 dari candle asli (server), menampilkan indikator yang dipakai
// beserta nilainya, kategori EA yang cocok/dihindari, sesi, volatilitas,
// dan masa berlaku hasil 1 jam. Bukan sinyal buy/sell, bukan janji profit.

const PAIRS = ['XAUUSD', 'BTCUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD'];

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
  new Intl.DateTimeFormat('id-ID', {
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
  const setSymbol = (next: string) => {
    setInternalSymbol(next);
    onSymbolChange?.(next);
    setScan(null);
    setError(null);
    setApplied(false);
  };
  const [applied, setApplied] = React.useState(false);
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [scan, setScan] = React.useState<ScanResult | null>(null);
  const [sourceLabel, setSourceLabel] = React.useState('');
  const [disclaimer, setDisclaimer] = React.useState('');
  const [nowMs, setNowMs] = React.useState(Date.now());

  React.useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const expired = scan !== null && nowMs > scan.validUntilMs;

  const runScan = async () => {
    setLoading(true);
    setError(null);
    try {
      const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
      const res = await fetch('/api/market/scan', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ symbol }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.ok) throw new Error(data?.error || `Server error (${res.status})`);
      setScan(data.scan);
      onScanComplete?.(data.scan, symbol);
      setApplied(false);
      setSourceLabel(data.sourceLabel || '');
      setDisclaimer(data.disclaimer || '');
      setNowMs(Date.now());
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Scan gagal. Coba lagi.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="rounded-xl border border-amber-500/40 bg-amber-500/5 p-3 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div>
          <div className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
            🔍 {id ? 'Scan Pasar Mira' : 'Mira Market Scan'}
          </div>
          <div className="text-[10px] text-slate-500 dark:text-slate-400">
            {id
              ? 'Sebelum mulai: Mira baca H1 arah · M15 struktur · M5 timing, lalu rekomendasikan kategori EA.'
              : 'Before trading: Mira reads H1/M15/M5 and recommends EA categories.'}
          </div>
        </div>
        <button
          type="button"
          onClick={runScan}
          disabled={loading || !PAIRS.includes(symbol)}
          className="shrink-0 rounded-md bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-black transition-colors hover:bg-amber-400 disabled:opacity-50"
        >
          {loading ? (id ? 'Memindai…' : 'Scanning…') : expired ? (id ? 'Scan ulang' : 'Rescan') : id ? 'Scan Pasar' : 'Scan Market'}
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {(PAIRS.includes(symbol) ? PAIRS : [symbol, ...PAIRS]).map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => setSymbol(p)}
            className={`rounded-full px-2.5 py-1 text-[10px] font-semibold ${
              symbol === p
                ? 'bg-amber-500 text-black'
                : 'bg-slate-200 text-slate-700 dark:bg-slate-800 dark:text-slate-300'
            }`}
          >
            {p}
          </button>
        ))}
      </div>

      {!PAIRS.includes(symbol) && (
        <div className="rounded-md border border-amber-500/40 bg-amber-500/10 px-2.5 py-2 text-[11px] text-amber-700 dark:text-amber-300">
          {id
            ? `Chart sedang ${symbol}. Scan Pasar baru mendukung ${PAIRS.join(', ')} — ketuk salah satu pair di atas, chart utama ikut berganti ke pair itu.`
            : `Chart is ${symbol}. Market Scan supports ${PAIRS.join(', ')} — tap a pair above and the main chart follows it.`}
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
              {symbol} · {id ? 'keyakinan' : 'confidence'} {scan.confidenceLabel} ({scan.confidenceScore}/100)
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
