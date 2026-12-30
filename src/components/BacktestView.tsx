import React, { useEffect, useRef, useState } from 'react';
import { formatMoney } from '../utils/money';
import { Play, Download, Trash2 } from 'lucide-react';
import {
  DEFAULT_CUSTOM_RULE,
  getSymbolMeta,
  type BacktestResult,
  type BotConfig,
  type Language,
  type ThemeMode,
  type Timeframe,
} from '../types/trading';
import { runDeepBacktest } from '../engine/backtestEngine';
import { formatCustomRuleSummary } from '../engine/indicators';
import { scalpingConfigSummary } from '../engine/scalping';
import { fetchMarketCandlesResilient } from '../engine/marketDataFallback';
import { t } from '../i18n/translations';
import { HelpTip } from './HelpTip';
import { HELP_TOPICS } from './helpContent';

interface BacktestViewProps {
  config: BotConfig;
  savedConfigs: BotConfig[];
  onLoadConfig: (cfg: BotConfig) => void;
  onDeleteConfig: (id: string) => void;
  cloudHistory: Partial<BacktestResult>[];
  onSaveBacktestResult: (res: BacktestResult) => void;
  theme: ThemeMode;
  language: Language;
}

export const BacktestView: React.FC<BacktestViewProps> = ({
  config,
  savedConfigs,
  onLoadConfig,
  onDeleteConfig,
  cloudHistory,
  onSaveBacktestResult,
  theme,
  language,
}) => {
  const [timeframe, setTimeframe] = useState<Timeframe>('M15');
  const [barsCount, setBarsCount] = useState<number>(360);
  const [initialCapital, setInitialCapital] = useState<number>(10000);
  const [running, setRunning] = useState(false);
  const [result, setResult] = useState<BacktestResult | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);

  const handleRunBacktest = async () => {
    setRunning(true);
    try {
      const { candles } = await fetchMarketCandlesResilient(config.symbol, timeframe, barsCount);
      if (candles.length > 10) {
        const bt = runDeepBacktest(candles, config, timeframe, initialCapital);
        setResult(bt);
        onSaveBacktestResult(bt);
      }
    } finally {
      setRunning(false);
    }
  };

  useEffect(() => {
    if (!result) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const width = canvas.parentElement?.clientWidth || 760;
    const height = 260;
    const dpr = window.devicePixelRatio || 1;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const isDark = theme === 'dark';
    ctx.fillStyle = isDark ? '#0F1521' : '#FFFFFF';
    ctx.fillRect(0, 0, width, height);

    const pts = result.equityCurve;
    if (pts.length < 2) return;

    const allVals = pts.flatMap((p) => [p.equity, p.baselineEquity]);
    const minEq = Math.min(...allVals) * 0.998;
    const maxEq = Math.max(...allVals) * 1.002;
    const range = maxEq - minEq || 1;

    const padL = 68;
    const padR = 16;
    const padT = 18;
    const padB = 26;
    const w = width - padL - padR;
    const h = height - padT - padB;

    const xOf = (i: number) => padL + (i / (pts.length - 1)) * w;
    const yOf = (eq: number) => padT + ((maxEq - eq) / range) * h;

    // Gridlines
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'right';
    for (let i = 0; i <= 4; i++) {
      const val = minEq + (range * i) / 4;
      const y = Math.round(yOf(val)) + 0.5;
      ctx.strokeStyle = isDark ? 'rgba(148,163,184,0.1)' : 'rgba(15,23,42,0.08)';
      ctx.beginPath();
      ctx.moveTo(padL, y);
      ctx.lineTo(padL + w, y);
      ctx.stroke();
      ctx.fillStyle = isDark ? '#94A3B8' : '#64748B';
      ctx.fillText(formatMoney(val, { currency: 'USD' }), padL - 8, y + 4);
    }

    // Baseline (Unfiltered) dashed curve
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.55)' : 'rgba(100, 116, 139, 0.6)';
    ctx.lineWidth = 1.5;
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const x = xOf(idx);
      const y = yOf(p.baselineEquity);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);

    // Primary Smart Protection Equity Curve
    ctx.strokeStyle = '#10B981';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    pts.forEach((p, idx) => {
      const x = xOf(idx);
      const y = yOf(p.equity);
      if (idx === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
  }, [result, theme]);

  const exportCsv = () => {
    if (!result) return;
    const headers = 'id,symbol,side,lot,entryPrice,exitPrice,pnlUsd,gridLevel,reason\n';
    const rows = result.trades
      .map(
        (tr) =>
          `${tr.id},${tr.symbol},${tr.side},${tr.lot},${tr.entryPrice},${tr.exitPrice},${tr.pnl},${tr.gridLevel},${tr.reason}`
      )
      .join('\n');
    const blob = new Blob([headers + rows], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `backtest-${result.symbol}-${result.timeframe}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-5">
      {/* Control Header */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 flex flex-wrap items-end justify-between gap-4">
        <div>
          <div className="flex items-center gap-1">
            <h1 className="font-display font-bold text-lg text-slate-900 dark:text-slate-100">
              {t(language, 'backtestTitle')}
            </h1>
            <HelpTip topic={HELP_TOPICS.backtest} />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {language === 'id' ? 'Simulasi riwayat · bukan janji hasil' : 'History simulation · not a result promise'} · {config.symbol} ·{' '}
            {config.botType === 'CUSTOM'
              ? `CUSTOM (${formatCustomRuleSummary(config.customRule || DEFAULT_CUSTOM_RULE)}) · ${config.baseVolumeLot} lot`
              : config.botType === 'SCALPING'
                ? `${scalpingConfigSummary(config)} · ${config.baseVolumeLot} lot · maks 1 posisi`
                : `${config.direction} · ${config.gridLevels} ${t(language, 'levelsUnit')} (${config.baseVolumeLot} / ${config.orderPerLevelLot} lot)`}
          </p>
          {config.botType === 'SCALPING' && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400 mt-1 max-w-xl">
              {language === 'id'
                ? 'EA scalping · Scanner Pro tidak dinilai ulang'
                : 'Scalping EA · Scanner Pro not re-evaluated'}
            </p>
          )}
        </div>

        <div className="flex flex-wrap items-end gap-3">
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              {t(language, 'initialCapital')}
            </label>
            <input
              type="number"
              min="100"
              step="500"
              value={initialCapital}
              onChange={(e) => setInitialCapital(Math.max(100, Number(e.target.value) || 10000))}
              className="w-28 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs font-mono-num"
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              {t(language, 'timeframeLabel')}
            </label>
            <select
              value={timeframe}
              onChange={(e) => setTimeframe(e.target.value as Timeframe)}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs font-mono-num"
            >
              <option value="M1">M1</option>
              <option value="M5">M5</option>
              <option value="M15">M15</option>
              <option value="M30">M30</option>
              <option value="H1">H1</option>
              <option value="H4">H4</option>
            </select>
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              {t(language, 'barsLabel')}
            </label>
            <select
              value={barsCount}
              onChange={(e) => setBarsCount(Number(e.target.value))}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-xs font-mono-num"
            >
              <option value={220}>220</option>
              <option value={360}>360</option>
              <option value={500}>500</option>
            </select>
          </div>
          <button
            onClick={handleRunBacktest}
            disabled={running}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium transition-colors whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{running ? '...' : t(language, 'runBacktest')}</span>
          </button>
        </div>
      </div>

      {result && (
        <>
          {/* KPI Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
            {[
              [
                t(language, 'netProfit'),
                `${formatMoney(result.netProfit, { signed: true, currency: 'USD' })} (${result.netProfitPct}%)`,
                result.netProfit >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500',
              ],
              [t(language, 'winRate'), `${result.winRate}%`, 'text-slate-900 dark:text-slate-100'],
              [t(language, 'profitFactor'), `${result.profitFactor}`, 'text-slate-900 dark:text-slate-100'],
              [
                t(language, 'maxDrawdown'),
                `${result.maxDrawdownPct}% (vs ${result.baselineMaxDrawdownPct}%)`,
                'text-amber-600 dark:text-amber-400',
              ],
              [t(language, 'sharpeRatio'), `${result.sharpeRatio}`, 'text-slate-900 dark:text-slate-100'],
              [t(language, 'totalTrades'), `${result.totalTrades}`, 'text-slate-900 dark:text-slate-100'],
              [t(language, 'newsSpikesAvoided'), `${result.newsSpikesAvoided}`, 'text-emerald-600 dark:text-emerald-400'],
            ].map(([label, val, color]) => (
              <div
                key={label}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5"
              >
                <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">{label}</div>
                <div className={`font-mono-num font-semibold text-sm mt-1 ${color}`}>{val}</div>
              </div>
            ))}
          </div>

          {/* Equity Curve Chart */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1521] p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                {t(language, 'equityCurveTitle')}
              </h2>
              <div className="flex items-center gap-4 text-[11px]">
                <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                  — {t(language, 'withProtection')}
                </span>
                <span className="text-slate-500 dark:text-slate-400 font-medium">
                  -- {t(language, 'withoutProtection')}
                </span>
                <button
                  onClick={exportCsv}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200"
                >
                  <Download className="w-3 h-3" />
                  <span>{t(language, 'exportCsv')}</span>
                </button>
              </div>
            </div>
            <div className="w-full overflow-hidden">
              <canvas ref={canvasRef} className="w-full h-[260px] block" />
            </div>
          </div>

          {/* Backtest Trade Ledger */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              {t(language, 'closedHistory')} ({result.trades.length})
            </div>
            <div className="overflow-x-auto max-h-72 overflow-y-auto">
              <table className="w-full text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="text-left px-4 py-2 font-medium">{t(language, 'side')}</th>
                    <th className="text-right px-3 py-2 font-medium">{t(language, 'level')}</th>
                    <th className="text-right px-3 py-2 font-medium">{t(language, 'volume')}</th>
                    <th className="text-right px-3 py-2 font-medium">{t(language, 'entry')}</th>
                    <th className="text-right px-3 py-2 font-medium">Exit</th>
                    <th className="text-right px-3 py-2 font-medium">{t(language, 'pnl')}</th>
                    <th className="text-right px-4 py-2 font-medium">Reason</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono-num">
                  {result.trades.slice(0, 60).map((tr) => (
                    <tr key={tr.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                      <td className={`px-4 py-2 font-semibold ${tr.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {tr.side}
                      </td>
                      <td className="px-3 py-2 text-right">L{tr.gridLevel}</td>
                      <td className="px-3 py-2 text-right">{tr.lot.toFixed(2)}</td>
                      <td className="px-3 py-2 text-right">{tr.entryPrice.toFixed(getSymbolMeta(tr.symbol).decimals)}</td>
                      <td className="px-3 py-2 text-right">{tr.exitPrice.toFixed(getSymbolMeta(tr.symbol).decimals)}</td>
                      <td className={`px-3 py-2 text-right font-semibold ${tr.pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {tr.pnl >= 0 ? `${formatMoney(tr.pnl, { signed: true, currency: 'USD' })}` : tr.pnl.toFixed(2)}
                      </td>
                      <td className="px-4 py-2 text-right text-slate-500">{tr.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {/* Saved Cloud Presets & History */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
          <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
            {t(language, 'savedConfigsTitle')}
          </h3>
          {savedConfigs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">—</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {savedConfigs.map((cfg) => (
                <div key={cfg.id} className="py-2.5 flex items-center justify-between gap-3 text-xs">
                  <div>
                    <div className="font-medium text-slate-900 dark:text-slate-100">{cfg.name}</div>
                    <div className="text-slate-500 dark:text-slate-400 font-mono-num">
                      {cfg.symbol} ·{' '}
                      {cfg.botType === 'CUSTOM'
                        ? formatCustomRuleSummary(cfg.customRule || DEFAULT_CUSTOM_RULE)
                        : cfg.botType === 'SCALPING'
                          ? scalpingConfigSummary(cfg)
                          : `${cfg.direction} · ${cfg.gridLevels}L`}{' '}
                      · {cfg.baseVolumeLot}L
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      onClick={() => onLoadConfig(cfg)}
                      className="px-2.5 py-1 rounded border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                    >
                      Load
                    </button>
                    <button
                      onClick={() => onDeleteConfig(cfg.id)}
                      className="p-1.5 text-slate-400 hover:text-rose-500"
                      aria-label="Delete"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
          <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
            {t(language, 'backtestHistoryTitle')}
          </h3>
          {cloudHistory.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">—</p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 font-mono-num text-xs">
              {cloudHistory.map((item) => (
                <div key={item.id} className="py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-slate-100">{item.symbol}</span>{' '}
                    <span className="text-slate-500">{item.timeframe} · {item.strategyMode}</span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className={(item.netProfit || 0) >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}>
                      {formatMoney(Number(item.netProfit || 0), { signed: true, currency: 'USD' })}
                    </span>
                    <span className="text-slate-500">DD {item.maxDrawdownPct}%</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
