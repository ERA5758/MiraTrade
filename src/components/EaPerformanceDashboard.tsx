// Dashboard performa per EA scalping + analitik jurnal Scanner Pro.
//
// Data performa berasal dari forward test demo SISTEM di server
// (lot tetap 0,01, 24 jam), bukan akun pengguna. Semua angka adalah
// riwayat demo dengan jumlah order, bukan janji profit/winrate.
// EA dengan sampel < 20 order ditandai "data belum cukup".
// Analitik scanner khusus paket Pro; hasil sinyal ditahan berasal
// dari shadow outcome simulasi harga sesudah sinyal.

import React, { useEffect, useMemo, useState } from 'react';
import { getDisplayLocale } from '../i18n/language';
import type { Language, PlanId, ScannerJournalEntry } from '../types/trading';
import { formatMoney } from '../utils/money';
import {
  EA_MIN_SAMPLE,
  sortEaPerformance,
  summarizeScannerJournal,
  type EaPerformance,
  type EaSortKey,
  type ForwardTradeRecord,
} from '../engine/eaAnalytics';
import { scannerAllowedForPlan } from '../engine/scalping';
import { HelpTip } from './HelpTip';
import { HELP_TOPICS } from './helpContent';

interface ForwardStatus {
  running: boolean;
  persistent: boolean;
  startedAt: number;
  lastTickAt: number | null;
  lastEvaluatedAt: number | null;
  activeEaCount: number;
  shadowEaCount?: number;
  openPositionCount: number;
  closedTradeCount: number;
  tickMs: number;
  lot: number;
}

type PerformanceRow = EaPerformance & {
  openPosition: { side: 'BUY' | 'SELL'; symbol: string; entryPrice: number } | null;
  lastEvaluatedAt: number | null;
  shadowStartedAt?: number | null;
  evaluation?: {
    due: boolean;
    closedTrades: number;
    daysRunning: number;
    passesCatalogGate: boolean | null;
  } | null;
};

interface DashboardResponse {
  ok: boolean;
  status: ForwardStatus;
  performance: PerformanceRow[];
  recentTrades: ForwardTradeRecord[];
  disclaimer?: string;
  error?: string;
}

const fmtUsd = (v: number) => formatMoney(v, { signed: true, currency: 'USD' });
const fmtWhen = (ms: number | null) =>
  ms
    ? new Date(ms).toLocaleString(getDisplayLocale(), {
        timeZone: 'Asia/Jakarta',
        day: '2-digit',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      }) + ' WIB'
    : '—';

export const EaPerformanceDashboard: React.FC<{
  language: Language;
  planId: PlanId;
  scannerEntries: ScannerJournalEntry[];
  getIdToken: () => Promise<string>;
  onOpenPlans: () => void;
}> = ({ language, planId, scannerEntries, getIdToken, onOpenPlans }) => {
  const id = language === 'id';
  const [data, setData] = useState<DashboardResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(true);
  const [sortKey, setSortKey] = useState<EaSortKey>('netR');
  const [scannerDays, setScannerDays] = useState<7 | 30>(30);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const token = await getIdToken();
        const res = await fetch('/api/ea-performance', {
          headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        const json = (await res.json().catch(() => null)) as DashboardResponse | null;
        if (cancelled) return;
        if (!res.ok || !json?.ok) {
          setError(json?.error || `Server error (${res.status})`);
        } else {
          setData(json);
          setError('');
        }
      } catch {
        if (!cancelled) setError(id ? 'Gagal memuat dashboard performa.' : 'Failed to load performance dashboard.');
      } finally {
        if (!cancelled) setLoading(false);
      }
    };
    void load();
    const timer = setInterval(() => void load(), 120_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const rows = useMemo(
    () =>
      data
        ? (sortEaPerformance(data.performance, sortKey) as PerformanceRow[])
        : [],
    [data, sortKey]
  );
  const scanner = useMemo(
    () => summarizeScannerJournal(scannerEntries, scannerDays, Date.now()),
    [scannerEntries, scannerDays]
  );
  const scannerAllowed = scannerAllowedForPlan(planId);

  return (
    <div className="rounded-xl border border-amber-500/30 bg-[#0B0F17] text-slate-100 p-4 space-y-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <div className="flex items-center gap-1">
            <div className="text-sm font-bold text-amber-300">
              {id ? 'Dashboard Performa EA' : 'EA Performance Dashboard'}
            </div>
            <HelpTip topic={HELP_TOPICS.eaDashboard} />
          </div>
          <p className="text-[11px] text-slate-400">
            {id ? 'Riwayat demo sistem · bukan janji profit' : 'System demo history · not a profit promise'}
          </p>
        </div>
        <label className="text-[11px] text-slate-400">
          {id ? 'Urutkan' : 'Sort'}{' '}
          <select
            value={sortKey}
            onChange={(e) => setSortKey(e.target.value as EaSortKey)}
            className="rounded-md bg-slate-900 border border-slate-700 px-2 py-1 text-slate-100"
          >
            <option value="netR">Net R</option>
            <option value="winrate">Winrate</option>
            <option value="profitFactor">Profit factor</option>
            <option value="orders">{id ? 'Jumlah order' : 'Orders'}</option>
            <option value="recent">{id ? 'Terakhir transaksi' : 'Most recent'}</option>
          </select>
        </label>
      </div>

      {loading && <p className="text-[12px] text-slate-400">{id ? 'Memuat…' : 'Loading…'}</p>}
      {error && <p className="text-[12px] text-rose-300">{error}</p>}

      {data && (
        <>
          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-400">
            <span>
              Forward test:{' '}
              <strong className={data.status.running ? 'text-emerald-300' : 'text-amber-300'}>
                {data.status.running
                  ? id ? 'berjalan' : 'running'
                  : id ? 'menunggu instance leader' : 'waiting for leader instance'}
              </strong>
            </span>
            <span>
              {data.status.activeEaCount} EA
              {data.status.shadowEaCount
                ? ` + ${data.status.shadowEaCount} shadow`
                : ''}
            </span>
            <span>
              {id ? 'Posisi demo' : 'Demo positions'}: {data.status.openPositionCount}
            </span>
            <span>
              {id ? 'Order tercatat' : 'Orders'}: {data.status.closedTradeCount}
            </span>
            <span>
              {id ? 'Evaluasi terakhir' : 'Last evaluated'}: {fmtWhen(data.status.lastEvaluatedAt)}
            </span>
            <span>
              {id ? 'Mulai' : 'Started'}: {fmtWhen(data.status.startedAt)}
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-[11px] min-w-[640px]">
              <thead>
                <tr className="text-left text-slate-400 border-b border-slate-800">
                  <th className="py-1.5 pr-2">EA</th>
                  <th className="py-1.5 pr-2">{id ? 'Order' : 'Orders'}</th>
                  <th className="py-1.5 pr-2">Winrate</th>
                  <th className="py-1.5 pr-2">PF</th>
                  <th className="py-1.5 pr-2">Net demo</th>
                  <th className="py-1.5 pr-2">Net R</th>
                  <th className="py-1.5 pr-2">Max DD</th>
                  <th className="py-1.5 pr-2">7 hari</th>
                  <th className="py-1.5 pr-2">30 hari</th>
                  <th className="py-1.5">{id ? 'Terakhir' : 'Last'}</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.strategyId} className="border-b border-slate-900 align-top">
                    <td className="py-1.5 pr-2">
                      <div className="font-semibold text-slate-100">{r.name}</div>
                      <div className="text-slate-500">
                        {r.symbol} {r.timeframe} · {r.sessionLabel}
                        {r.openPosition
                          ? ` · ${id ? 'posisi demo' : 'demo position'} ${r.openPosition.side} @ ${r.openPosition.entryPrice}`
                          : ''}
                      </div>
                      {r.shadow && (
                        <span className="inline-block mt-0.5 mr-1 rounded bg-sky-500/15 text-sky-300 px-1.5 py-0.5">
                          {id
                            ? 'Shadow — belum lolos katalog'
                            : 'Shadow — not in catalog yet'}
                        </span>
                      )}
                      {!r.enoughData && (
                        <span className="inline-block mt-0.5 rounded bg-amber-500/15 text-amber-300 px-1.5 py-0.5">
                          {id
                            ? `data belum cukup (<${EA_MIN_SAMPLE} order)`
                            : `not enough data (<${EA_MIN_SAMPLE} orders)`}
                        </span>
                      )}
                      {r.shadow && (
                        <div className="text-slate-500 mt-0.5">
                          {id
                            ? `Shadow demo sistem sejak ${fmtWhen(r.shadowStartedAt ?? null)} · dinilai ulang sesudah 30 trade tertutup atau 60 hari · lolos katalog hanya bila PF >1,15, avgR positif, DD <25R`
                            : `System demo shadow since ${fmtWhen(r.shadowStartedAt ?? null)} · re-evaluated after 30 closed trades or 60 days · catalog only if PF >1.15, avgR positive, DD <25R`}
                          {r.evaluation
                            ? id
                              ? ` · berjalan ${r.evaluation.daysRunning} hari, ${r.evaluation.closedTrades} trade tertutup`
                              : ` · running ${r.evaluation.daysRunning} days, ${r.evaluation.closedTrades} closed trades`
                            : ''}
                        </div>
                      )}
                    </td>
                    <td className="py-1.5 pr-2">{r.closedOrders}</td>
                    <td className="py-1.5 pr-2">
                      {r.winratePct === null ? '—' : `${r.winratePct.toFixed(0)}% (${r.wins}/${r.closedOrders})`}
                    </td>
                    <td className="py-1.5 pr-2">{r.profitFactor === null ? '—' : r.profitFactor.toFixed(2)}</td>
                    <td className={`py-1.5 pr-2 ${r.netPnlUsd >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                      {fmtUsd(r.netPnlUsd)}
                    </td>
                    <td className="py-1.5 pr-2">
                      {r.netR >= 0 ? '+' : ''}{r.netR.toFixed(2)}R
                      {r.avgR !== null && r.avgR !== undefined
                        ? ` (avg ${r.avgR >= 0 ? '+' : ''}${r.avgR.toFixed(3)}R)`
                        : ''}
                    </td>
                    <td className="py-1.5 pr-2">
                      {formatMoney(r.maxDrawdownUsd, { currency: 'USD' })}
                      {r.maxDrawdownR !== undefined
                        ? ` (${r.maxDrawdownR.toFixed(2)}R)`
                        : ''}
                    </td>
                    <td className="py-1.5 pr-2">{fmtUsd(r.pnl7dUsd)} ({r.orders7d})</td>
                    <td className="py-1.5 pr-2">{fmtUsd(r.pnl30dUsd)} ({r.orders30d})</td>
                    <td className="py-1.5">{fmtWhen(r.lastTradeAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {data.recentTrades.length > 0 && (
            <div className="text-[11px] text-slate-400 space-y-0.5">
              <div className="font-semibold text-slate-300">
                {id ? 'Order demo terakhir forward test' : 'Latest forward-test demo orders'}
              </div>
              {data.recentTrades.slice(0, 5).map((t) => (
                <div key={t.id}>
                  {fmtWhen(t.closedAt)} · {t.strategyId} {t.symbol} {t.side} {fmtUsd(t.pnl)} (
                  {t.rMultiple >= 0 ? '+' : ''}{t.rMultiple.toFixed(2)}R, {t.reason})
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* Analitik jurnal Scanner Pro (khusus Pro) */}
      <div className="border-t border-slate-800 pt-3 space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1">
            <div className="text-sm font-bold text-amber-300">
              {id ? 'Analitik Scanner Pro' : 'Scanner Pro Analytics'}
            </div>
            <HelpTip topic={HELP_TOPICS.scannerAnalytics} />
          </div>
          {scannerAllowed && (
            <div className="flex gap-1 text-[11px]">
              {[7, 30].map((d) => (
                <button
                  key={d}
                  type="button"
                  onClick={() => setScannerDays(d as 7 | 30)}
                  className={`rounded-md px-2 py-1 border ${
                    scannerDays === d
                      ? 'border-amber-500 text-amber-300'
                      : 'border-slate-700 text-slate-400'
                  }`}
                >
                  {d} {id ? 'hari' : 'days'}
                </button>
              ))}
            </div>
          )}
        </div>
        {!scannerAllowed ? (
          <div className="text-[12px] text-slate-400 space-y-2">
            <p>{id ? 'Khusus paket Pro.' : 'Pro plan only.'}</p>
            <button
              type="button"
              onClick={onOpenPlans}
              className="rounded-md bg-amber-500 text-black font-semibold px-3 py-1.5"
            >
              {id ? 'Lihat paket Pro' : 'See Pro plan'}
            </button>
          </div>
        ) : scanner.totalSignals === 0 ? (
          <p className="text-[12px] text-slate-400">
            {id ? 'Belum ada sinyal tercatat.' : 'No signals recorded yet.'}
          </p>
        ) : (
          <div className="space-y-2 text-[12px]">
            {!scanner.enoughData && (
              <span className="inline-block rounded bg-amber-500/15 text-amber-300 px-1.5 py-0.5 text-[11px]">
                {id
                  ? `data belum cukup (<${EA_MIN_SAMPLE} sinyal)`
                  : `not enough data (<${EA_MIN_SAMPLE} signals)`}
              </span>
            )}
            <div className="flex flex-wrap gap-x-4 gap-y-1 text-slate-300">
              <span>{id ? 'Sinyal diperiksa' : 'Signals checked'}: {scanner.totalSignals}</span>
              <span>{id ? 'Lolos' : 'Passed'}: {scanner.passed}</span>
              <span>{id ? 'Ditahan' : 'Held'}: {scanner.held}</span>
              <span>Info Saja: {scanner.infoMode}</span>
              <span>
                {id ? 'Skor rata-rata lolos/ditahan' : 'Avg score passed/held'}:{' '}
                {scanner.avgScorePassed ?? '—'} / {scanner.avgScoreHeld ?? '—'}
              </span>
            </div>
            <div className="grid gap-2 sm:grid-cols-2">
              <div className="rounded-lg border border-slate-800 p-2.5">
                <div className="font-semibold text-emerald-300">
                  {id ? 'Lolos · posisi dibuka' : 'Passed · opened'}
                </div>
                <div className="text-slate-400">
                  {scanner.openedOutcome.resolved}/{scanner.openedOutcome.signals}{' '}
                  {id ? 'selesai' : 'resolved'} · winrate{' '}
                  {scanner.openedOutcome.winratePct === null
                    ? '—'
                    : `${scanner.openedOutcome.winratePct.toFixed(0)}% (${scanner.openedOutcome.wins}/${scanner.openedOutcome.resolved})`}{' '}
                  · net {fmtUsd(scanner.openedOutcome.netPnlUsd)} (
                  {scanner.openedOutcome.netR >= 0 ? '+' : ''}
                  {scanner.openedOutcome.netR.toFixed(2)}R)
                </div>
              </div>
              <div className="rounded-lg border border-slate-800 p-2.5">
                <div className="font-semibold text-amber-300">
                  {id ? 'Ditahan · shadow outcome' : 'Held · shadow outcome'}
                </div>
                <div className="text-slate-400">
                  {scanner.heldShadowOutcome.resolved > 0 ? (
                    <>
                      {scanner.heldShadowOutcome.resolved}/{scanner.heldShadowOutcome.signals}{' '}
                      {id ? 'terhitung dari harga sesudah sinyal' : 'simulated from post-signal prices'} ·
                      winrate{' '}
                      {scanner.heldShadowOutcome.winratePct === null
                        ? '—'
                        : `${scanner.heldShadowOutcome.winratePct.toFixed(0)}% (${scanner.heldShadowOutcome.wins}/${scanner.heldShadowOutcome.resolved})`}{' '}
                      · net {fmtUsd(scanner.heldShadowOutcome.netPnlUsd)} (
                      {scanner.heldShadowOutcome.netR >= 0 ? '+' : ''}
                      {scanner.heldShadowOutcome.netR.toFixed(2)}R)
                    </>
                  ) : (
                    id
                      ? 'Hasil sinyal ditahan belum dapat dihitung — menunggu data harga sesudah sinyal.'
                      : 'Held-signal outcome cannot be calculated yet — waiting for post-signal price data.'
                  )}
                  {scanner.heldShadowUnresolved > 0 &&
                    ` · ${scanner.heldShadowUnresolved} ${id ? 'belum terhitung' : 'unresolved'}`}
                </div>
              </div>
            </div>
            {scanner.topHoldReasons.length > 0 && (
              <div className="text-slate-400">
                {id ? 'Alasan penahanan terbanyak' : 'Top hold reasons'}:{' '}
                {scanner.topHoldReasons.map((r) => `${r.label} (${r.count})`).join(' · ')}
              </div>
            )}
            {scanner.perEa.length > 0 && (
              <div className="text-slate-400">
                {id ? 'Per EA' : 'Per EA'}:{' '}
                {scanner.perEa
                  .map((r) => `${r.name}: ${r.passed} lolos/${r.held} ditahan dari ${r.signals}`)
                  .join(' · ')}
              </div>
            )}
            <p className="text-[11px] text-slate-500">
              {id ? 'Skor kualitas sinyal, bukan peluang menang.' : 'Signal quality score, not win probability.'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
};
