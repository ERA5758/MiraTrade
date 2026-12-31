import React from 'react';
import { auth } from '../firebase';
import type { Language } from '../types/trading';

// Mira Scan Pasar: tombol sebelum mulai trading. Mira membaca rezim pasar
// H1/M15/M5 dari candle asli (server), menampilkan indikator yang dipakai
// beserta nilainya, kategori EA yang cocok/dihindari, sesi, volatilitas,
// dan masa berlaku hasil 1 jam. Bukan sinyal buy/sell, bukan janji profit.

const PAIRS = ['XAUUSD', 'BTCUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD'];

interface ScanIndicator {
  key: string;
  label: string;
  value: string;
  reading: string;
}
interface ScanTimeframe {
  timeframe: string;
  role: string;
  regimeLabel: string;
  direction: string;
  confidenceScore: number;
  confidenceLabel: string;
  indicators: ScanIndicator[];
}
interface ScanResult {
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

export const MarketScanPanel: React.FC<{ language: Language }> = ({ language }) => {
  const id = language === 'id';
  const [symbol, setSymbol] = React.useState('XAUUSD');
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
          disabled={loading}
          className="shrink-0 rounded-md bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-black transition-colors hover:bg-amber-400 disabled:opacity-50"
        >
          {loading ? (id ? 'Memindai…' : 'Scanning…') : expired ? (id ? 'Scan ulang' : 'Rescan') : id ? 'Scan Pasar' : 'Scan Market'}
        </button>
      </div>

      <div className="flex flex-wrap gap-1.5">
        {PAIRS.map((p) => (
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

          <div className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
            {sourceLabel} {disclaimer}
          </div>
        </div>
      )}
    </div>
  );
};
