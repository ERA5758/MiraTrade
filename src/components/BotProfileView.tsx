import React, { useMemo, useState } from 'react';
import { formatMoney } from '../utils/money';
import {
  ArrowLeft,
  BarChart2,
  CandlestickChart,
  HelpCircle,
  MoreHorizontal,
  Save,
  SlidersHorizontal,
  Square,
  Target,
  TrendingUp,
  XCircle,
} from 'lucide-react';
import {
  botSerialLabel,
  getSymbolMeta,
  type ActiveBot,
  type BotConfig,
  type BrokerProfile,
  type Candle,
  type ClosedTrade,
  type ExecutionMode,
  type GridLevelOrder,
  type Language,
  type OpenPosition,
  type PlanId,
  type ProtectionStatus,
  type ThemeMode,
  resolveBotTimeframe,
} from '../types/trading';
import { computeProjectedGridLevels, resolveDisplayBotName } from '../engine/gridEngine';
import { computeBotWinRate, formatBotWinRate } from '../utils/botWinRate';
import { t } from '../i18n/translations';
import { ConfigFields, ExecutionAccountPicker } from './GridConfigPanel';

type ProfileTab = 'overview' | 'details';
type ChartRange = '1h' | '7h' | '30h' | 'all';
type ChartStyle = 'line' | 'bar';
type TradesSubTab = 'open' | 'pending' | 'closed';

interface BotProfileViewProps {
  bot: ActiveBot;
  botIndex: number;
  initialTab?: ProfileTab;
  openPositions: OpenPosition[];
  closedTrades: ClosedTrade[];
  candles: Candle[];
  currentMid: number;
  baseBalance: number;
  demoBalance: number;
  brokerProfile: BrokerProfile;
  brokerAccounts: BrokerProfile[];
  realTradeUnlocked: boolean;
  dailyRealizedPnl: number;
  protection: ProtectionStatus;
  savingCloud: boolean;
  theme: ThemeMode;
  language: Language;
  planId?: PlanId;
  onOpenPlans?: () => void;
  onClose: () => void;
  onOpenChart: (symbol: string) => void;
  onOpenAccountSetup: (startAddingNew?: boolean) => void;
  onChangeBotExecutionMode: (
    botId: string,
    mode: ExecutionMode,
    brokerAccountId?: string
  ) => void;
  onUpdateConfig: (botId: string, next: BotConfig) => void;
  onSaveToCloud: (cfg: BotConfig) => void;
  onStopBot: (botId: string) => void;
  onClosePosition: (posId: string) => void;
}

interface ChartPoint {
  time: number;
  value: number;
  delta?: number;
  label?: string;
}

function formatShortDate(ms: number, lang: Language): string {
  const d = new Date(ms);
  const monthsId = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
  const monthsEn = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  const m = (lang === 'id' ? monthsId : monthsEn)[d.getMonth()];
  const day = String(d.getDate()).padStart(2, '0');
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${m} ${hh}:${mm}`;
}

function formatDuration(ms: number, lang: Language): string {
  const totalMin = Math.max(1, Math.floor(ms / 60_000));
  const days = Math.floor(totalMin / (60 * 24));
  const hours = Math.floor((totalMin % (60 * 24)) / 60);
  const mins = totalMin % 60;
  if (lang === 'id') {
    if (days > 0) return `${days}h ${hours}j`;
    if (hours > 0) return `${hours}j ${mins}m`;
    return `${mins}m`;
  }
  if (days > 0) return `${days}d ${hours}h`;
  if (hours > 0) return `${hours}h ${mins}m`;
  return `${mins}m`;
}

export const BotProfileView: React.FC<BotProfileViewProps> = ({
  bot,
  botIndex,
  initialTab = 'overview',
  openPositions,
  closedTrades,
  candles,
  currentMid,
  baseBalance,
  demoBalance,
  brokerProfile,
  brokerAccounts,
  realTradeUnlocked,
  dailyRealizedPnl,
  protection,
  savingCloud,
  theme,
  language,
  planId = 'BASIC',
  onOpenPlans,
  onClose,
  onOpenChart,
  onOpenAccountSetup,
  onChangeBotExecutionMode,
  onUpdateConfig,
  onSaveToCloud,
  onStopBot,
  onClosePosition,
}) => {
  const isId = language === 'id';
  const [activeTab, setActiveTab] = useState<ProfileTab>(initialTab);
  const [range, setRange] = useState<ChartRange>('all');
  const [chartStyle, setChartStyle] = useState<ChartStyle>('line');
  const [tradesTab, setTradesTab] = useState<TradesSubTab>('open');
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [showOptionsMenu, setShowOptionsMenu] = useState(false);
  const [showProfitHint, setShowProfitHint] = useState(false);

  const botMode: ExecutionMode = bot.executionMode === 'exness_bridge' ? 'exness_bridge' : 'demo';
  // Kata "Belajar" hanya untuk demo; bot Real/Trial tampil tanpa kata itu.
  const botDisplayName = resolveDisplayBotName(bot.config, { executionMode: botMode });
  const botTargetAccount =
    brokerAccounts.find((a) => a.id === bot.brokerAccountId) || brokerProfile;
  const botAccountBalance =
    botMode === 'exness_bridge'
      ? botTargetAccount.connected
        ? Number(botTargetAccount.balance ?? 0)
        : 0
      : demoBalance;
  const botAccountLabel =
    botMode === 'exness_bridge'
      ? botTargetAccount.accountLogin
        ? `Exness ${botTargetAccount.accountType === 'TRIAL' ? 'Trial' : 'Real'} #${botTargetAccount.accountLogin}${botTargetAccount.connected ? '' : ' (Offline)'}`
        : 'Exness (Disconnected)'
      : t(language, 'accountDemoOption');

  const botOpenPositions = useMemo(
    () =>
      openPositions.filter(
        (p) =>
          p.mode === botMode &&
          (p.botId === bot.id || (!p.botId && p.symbol === bot.config.symbol))
      ),
    [bot.config.symbol, bot.id, botMode, openPositions]
  );

  const botClosedTrades = useMemo(
    () =>
      closedTrades
        .filter(
          (c) =>
            (c.mode || 'demo') === botMode &&
            (c.botId === bot.id || (!c.botId && c.symbol === bot.config.symbol))
        )
        .slice()
        .sort((a, b) => a.closedAt - b.closedAt),
    [bot.config.symbol, bot.id, botMode, closedTrades]
  );

  const projectedLevels: GridLevelOrder[] = useMemo(() => {
    const anchor = botOpenPositions[0]?.entryPrice;
    return computeProjectedGridLevels(
      bot.config,
      currentMid,
      candles,
      botOpenPositions,
      anchor
    ).levels.filter((lvl) => lvl.status === 'PENDING');
  }, [bot.config, botOpenPositions, candles, currentMid]);

  const floatingBotPnl = useMemo(
    () => botOpenPositions.reduce((sum, p) => sum + p.unrealizedPnl, 0),
    [botOpenPositions]
  );

  const realizedBotPnl = useMemo(
    () => botClosedTrades.reduce((sum, tr) => sum + tr.pnl, 0),
    [botClosedTrades]
  );

  const totalBotPnl = Number((realizedBotPnl + floatingBotPnl).toFixed(2));

  // Winrate dari perdagangan ditutup bot ini saja (demo maupun broker).
  // Riwayat hasil, bukan janji hasil berikutnya.
  const winRateStats = useMemo(() => computeBotWinRate(botClosedTrades), [botClosedTrades]);
  const winRateText = formatBotWinRate(winRateStats, isId);

  // Estimate capital allocated/used by this bot for ROI% calculation
  const meta = getSymbolMeta(bot.config.symbol, currentMid);
  const marginUsed = useMemo(() => {
    const activeMargin = botOpenPositions.reduce((sum, p) => {
      const m = getSymbolMeta(p.symbol, p.currentPrice);
      return sum + (p.entryPrice * p.lot * m.contractSize) / 200;
    }, 0);
    if (activeMargin > 0) return Number(activeMargin.toFixed(2));
    const estLevelMargin =
      (currentMid * bot.config.baseVolumeLot * meta.contractSize) / 200;
    return Number(Math.max(25, Math.min(baseBalance, estLevelMargin)).toFixed(2));
  }, [baseBalance, bot.config.baseVolumeLot, botOpenPositions, currentMid, meta.contractSize]);

  const roiCapitalBase = Math.max(marginUsed, Math.min(baseBalance, 100));
  const roiPct = roiCapitalBase > 0 ? (totalBotPnl / roiCapitalBase) * 100 : 0;

  // Build cumulative performance points within selected timeframe
  const { points, windowClosedTrades } = useMemo(() => {
    const now = Date.now();
    const rangeMs: Record<ChartRange, number> = {
      '1h': 24 * 60 * 60 * 1000,
      '7h': 7 * 24 * 60 * 60 * 1000,
      '30h': 30 * 24 * 60 * 60 * 1000,
      all: Infinity,
    };
    const cutoff = range === 'all' ? 0 : now - rangeMs[range];
    const filtered = botClosedTrades.filter((tr) => tr.closedAt >= cutoff);

    const startTime =
      filtered.length > 0
        ? Math.min(bot.startedAt, filtered[0].openedAt || filtered[0].closedAt)
        : Math.max(bot.startedAt, cutoff || bot.startedAt);

    const pts: ChartPoint[] = [{ time: startTime, value: 0, delta: 0 }];
    let running = 0;
    for (const tr of filtered) {
      running = Number((running + tr.pnl).toFixed(2));
      pts.push({
        time: tr.closedAt,
        value: running,
        delta: tr.pnl,
        label: `${tr.side} ${tr.lot.toFixed(2)}L`,
      });
    }

    if (botOpenPositions.length > 0 || pts.length === 1) {
      const liveTotal = Number((running + floatingBotPnl).toFixed(2));
      pts.push({
        time: now,
        value: liveTotal,
        delta: floatingBotPnl,
        label: isId ? 'Ekuitas Saat Ini' : 'Live Equity',
      });
    }

    return { points: pts, windowClosedTrades: filtered };
  }, [bot.startedAt, botClosedTrades, botOpenPositions.length, floatingBotPnl, isId, range]);

  const windowPnl = points.length > 0 ? points[points.length - 1].value : 0;
  const windowRoi = roiCapitalBase > 0 ? (windowPnl / roiCapitalBase) * 100 : 0;

  // Chart SVG dimensions & ticks
  const svgW = 360;
  const svgH = 196;
  const padL = 8;
  const padR = 56;
  const padT = 14;
  const padB = 12;
  const plotW = svgW - padL - padR;
  const plotH = svgH - padT - padB;

  const { minVal, maxVal, ticks } = useMemo(() => {
    const vals = points.map((p) => p.value);
    const rawMin = Math.min(0, ...vals);
    const rawMax = Math.max(0, ...vals);
    const span = rawMax - rawMin;
    const effectiveSpan = span < 1 ? 40 : span * 1.12;
    const minV = rawMin < 0 ? rawMin * 1.08 : 0;
    const maxV = minV + effectiveSpan;

    const tickCount = 6;
    const step = (maxV - minV) / tickCount;
    const generatedTicks: number[] = [];
    for (let i = 0; i <= tickCount; i++) {
      generatedTicks.push(minV + step * i);
    }
    return { minVal: minV, maxVal: maxV, ticks: generatedTicks };
  }, [points]);

  const xOf = (idx: number) =>
    points.length <= 1 ? padL + plotW / 2 : padL + (idx / (points.length - 1)) * plotW;
  const yOf = (val: number) => {
    const r = maxVal - minVal || 1;
    return padT + ((maxVal - val) / r) * plotH;
  };

  const linePath = useMemo(() => {
    if (points.length === 0) return '';
    return points
      .map((pt, i) => `${i === 0 ? 'M' : 'L'} ${xOf(i).toFixed(2)} ${yOf(pt.value).toFixed(2)}`)
      .join(' ');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [points, minVal, maxVal]);

  const areaPath = useMemo(() => {
    if (points.length === 0) return '';
    const baseLineY = yOf(0);
    const lastX = xOf(points.length - 1).toFixed(2);
    const firstX = xOf(0).toFixed(2);
    return `${linePath} L ${lastX} ${baseLineY.toFixed(2)} L ${firstX} ${baseLineY.toFixed(2)} Z`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linePath, points.length, minVal, maxVal]);

  const activePoint = hoverIdx !== null && points[hoverIdx] ? points[hoverIdx] : null;
  const startLabel = formatShortDate(points[0]?.time ?? bot.startedAt, language);
  const endLabel = formatShortDate(points[points.length - 1]?.time ?? Date.now(), language);
  const totalTradesCount = botClosedTrades.length + botOpenPositions.length;
  const elapsedStr = formatDuration(Date.now() - bot.startedAt, language);

  const isDark = theme === 'dark';
  const strokeAccent = windowPnl >= 0 ? '#9381FF' : '#FB7185';

  const handleRangeChange = (next: ChartRange) => {
    setHoverIdx(null);
    setRange(next);
  };

  const handleScrub = (clientX: number, svgEl: SVGSVGElement | null) => {
    if (!svgEl || points.length === 0) return;
    const rect = svgEl.getBoundingClientRect();
    const relX = ((clientX - rect.left) / rect.width) * svgW;
    const clamped = Math.max(padL, Math.min(padL + plotW, relX));
    const ratio = (clamped - padL) / plotW;
    const idx = Math.round(ratio * Math.max(0, points.length - 1));
    setHoverIdx(Math.max(0, Math.min(points.length - 1, idx)));
  };

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={botDisplayName}
      className="fixed inset-0 z-50 flex justify-center bg-black/60 backdrop-blur-xs"
    >
      <div className="w-full max-w-md md:max-w-2xl lg:max-w-4xl h-full bg-slate-50 dark:bg-[#0B0C10] text-slate-900 dark:text-slate-100 flex flex-col border-x border-slate-200 dark:border-slate-800/80 shadow-2xl overflow-hidden">
        {/* Top Bar matching screenshot */}
        <header className="px-3 pt-3 pb-2 flex items-center gap-2.5 bg-white dark:bg-[#0B0C10] shrink-0">
          <button
            type="button"
            onClick={onClose}
            aria-label={isId ? 'Kembali' : 'Back'}
            className="min-h-[44px] min-w-[44px] -ml-1.5 rounded-xl flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="font-display font-bold text-base text-slate-900 dark:text-white truncate">
              {botDisplayName || `My Bot #${botIndex + 1}`}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 truncate">
              Bot {bot.config.botType} · {bot.config.symbol} · {resolveBotTimeframe(bot.config)}
            </p>
          </div>
          <span
            className={`text-[11px] font-medium px-2 py-1 rounded-md shrink-0 ${
              protection.isLocked
                ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
            }`}
          >
            {protection.isLocked ? t(language, 'botPaused') : t(language, 'botRunning')}
          </span>
        </header>

        {/* Top Tabs: Ikhtisar | Rincian bot */}
        <div className="px-4 border-b border-slate-200 dark:border-slate-800/90 bg-white dark:bg-[#0B0C10] flex items-center gap-6 shrink-0">
          <button
            type="button"
            onClick={() => setActiveTab('overview')}
            className={`relative py-3 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'overview'
                ? 'text-slate-900 dark:text-white'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            {isId ? 'Ikhtisar' : 'Overview'}
            {activeTab === 'overview' && (
              <span className="absolute bottom-0 inset-x-0 h-0.5 rounded-full bg-[#9381FF]" />
            )}
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('details')}
            className={`relative py-3 text-sm font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeTab === 'details'
                ? 'text-slate-900 dark:text-white'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-700 dark:hover:text-slate-200'
            }`}
          >
            {isId ? 'Rincian bot' : 'Bot details'}
            {activeTab === 'details' && (
              <span className="absolute bottom-0 inset-x-0 h-0.5 rounded-full bg-[#9381FF]" />
            )}
          </button>
        </div>

        {/* Scrollable Content */}
        {activeTab === 'overview' ? (
          <div className="flex-1 overflow-y-auto px-4 pt-4 pb-24 space-y-5">
            {/* Kinerja bot section */}
            <section className="space-y-3.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                  {isId ? 'Kinerja bot' : 'Bot performance'}
                </h2>
                <span
                  className={`text-xs font-mono-num font-semibold ${
                    botMode === 'exness_bridge'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {botAccountLabel}
                </span>
              </div>

              {/* Total P/L Summary Row */}
              <div className="rounded-xl bg-white dark:bg-[#171921] border border-slate-200 dark:border-slate-800/80 px-4 py-3 flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-sm text-slate-600 dark:text-slate-300">
                  <span>Total P/L</span>
                  <button
                    type="button"
                    onClick={() => setShowProfitHint((v) => !v)}
                    aria-label={isId ? 'Info Total P/L' : 'Total P/L info'}
                    className="text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 cursor-pointer"
                  >
                    <HelpCircle className="w-4 h-4" />
                  </button>
                </div>
                <div className="font-mono-num text-sm font-semibold">
                  <span className="text-slate-900 dark:text-white">
                    {totalBotPnl >= 0 ? `${formatMoney(totalBotPnl, { signed: true })}` : `${formatMoney(totalBotPnl, { signed: true })}`}
                  </span>
                  <span className="text-slate-400 mx-1.5">•</span>
                  <span className={roiPct >= 0 ? 'text-emerald-500' : 'text-rose-500'}>
                    {roiPct.toFixed(2)}%
                  </span>
                </div>
              </div>

              {/* Winrate Row */}
              <div className="rounded-xl bg-white dark:bg-[#171921] border border-slate-200 dark:border-slate-800/80 px-4 py-3 flex items-center justify-between gap-2">
                <div className="text-sm text-slate-600 dark:text-slate-300">
                  <span>Winrate</span>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {winRateStats.total > 0
                      ? isId
                        ? `Menang ${winRateStats.wins} · Kalah ${winRateStats.losses} · riwayat order ditutup, bukan janji hasil berikutnya`
                        : `${winRateStats.wins} wins · ${winRateStats.losses} losses · closed-trade history, not a promise of future results`
                      : isId
                        ? 'Belum ada order ditutup'
                        : 'No closed trades yet'}
                  </div>
                </div>
                <div className="font-mono-num text-sm font-semibold text-slate-900 dark:text-white shrink-0">
                  {winRateText}
                </div>
              </div>

              {showProfitHint && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 px-1 leading-relaxed">
                  {isId
                    ? `Menggabungkan profit/rugi terealisasi (${formatMoney(realizedBotPnl)}) dan mengambang (${formatMoney(floatingBotPnl)}) dibandingkan margin estimasi bot (${formatMoney(roiCapitalBase)}).`
                    : `Combines realized (${formatMoney(realizedBotPnl)}) and floating (${formatMoney(floatingBotPnl)}) P&L against estimated bot margin (${formatMoney(roiCapitalBase)}).`}
                </p>
              )}

              {/* Profit bot Hero Value */}
              <div className="space-y-1">
                <div className="flex items-center gap-1.5 text-sm text-slate-500 dark:text-slate-400">
                  <span>{isId ? 'Profit bot' : 'Bot profit'}</span>
                  {activePoint && (
                    <span className="text-xs font-mono-num text-[#9381FF]">
                      · {formatShortDate(activePoint.time, language)}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-2.5 flex-wrap">
                  <span className="font-mono-num font-bold text-2xl text-slate-900 dark:text-white">
                    {(() => {
                      const val = activePoint ? activePoint.value : windowPnl;
                      return val >= 0
                        ? `${formatMoney(val, { signed: true })}`
                        : `${formatMoney(val, { signed: true })}`;
                    })()}
                  </span>
                  <span
                    className={`font-mono-num text-xs font-semibold px-2 py-0.5 rounded-lg border ${
                      windowRoi >= 0
                        ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : 'border-rose-500/40 bg-rose-500/10 text-rose-500'
                    }`}
                  >
                    {windowRoi.toFixed(2)}%
                  </span>
                </div>
              </div>

              {/* 5-Button Timeframe & Chart Mode Selector matching screenshot */}
              <div className="grid grid-cols-5 gap-1 p-1 rounded-xl bg-slate-200/80 dark:bg-[#171921] border border-slate-200 dark:border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setChartStyle((s) => (s === 'line' ? 'bar' : 'line'))}
                  title={
                    chartStyle === 'line'
                      ? isId
                        ? 'Ubah ke grafik batang'
                        : 'Switch to bar chart'
                      : isId
                        ? 'Ubah ke grafik garis'
                        : 'Switch to line chart'
                  }
                  aria-label={isId ? 'Ganti tampilan grafik' : 'Toggle chart style'}
                  className={`py-2 rounded-lg flex items-center justify-center transition-colors cursor-pointer ${
                    chartStyle === 'bar'
                      ? 'bg-white dark:bg-[#262936] text-[#9381FF] shadow-xs'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-white/60 dark:hover:bg-[#262936]/60'
                  }`}
                >
                  {chartStyle === 'line' ? (
                    <BarChart2 className="w-4 h-4" />
                  ) : (
                    <TrendingUp className="w-4 h-4" />
                  )}
                </button>
                {(
                  [
                    ['1h', isId ? '1h' : '1D'],
                    ['7h', isId ? '7h' : '7D'],
                    ['30h', isId ? '30h' : '30D'],
                    ['all', isId ? 'Semua' : 'All'],
                  ] as Array<[ChartRange, string]>
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => handleRangeChange(key)}
                    className={`py-2 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                      range === key
                        ? 'bg-white dark:bg-[#2A2D39] text-slate-900 dark:text-white shadow-xs'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {/* Performance Curve / Bar Chart */}
              <div className="space-y-1.5 pt-1">
                <svg
                  viewBox={`0 0 ${svgW} ${svgH}`}
                  className="w-full h-48 select-none touch-none overflow-visible"
                  onMouseMove={(e) => handleScrub(e.clientX, e.currentTarget)}
                  onMouseLeave={() => setHoverIdx(null)}
                  onTouchMove={(e) => {
                    if (e.touches[0]) handleScrub(e.touches[0].clientX, e.currentTarget);
                  }}
                  onTouchEnd={() => setHoverIdx(null)}
                >
                  <defs>
                    <linearGradient id={`bot-area-${bot.id}`} x1="0" y1="0" x2="0" y2="1">
                      <stop offset="0%" stopColor={strokeAccent} stopOpacity="0.22" />
                      <stop offset="100%" stopColor={strokeAccent} stopOpacity="0.0" />
                    </linearGradient>
                  </defs>

                  {/* Horizontal dotted gridlines + Right-aligned Y-axis labels */}
                  {ticks.map((val, i) => {
                    const y = yOf(val);
                    return (
                      <g key={i}>
                        <line
                          x1={padL}
                          y1={y}
                          x2={padL + plotW}
                          y2={y}
                          stroke={isDark ? 'rgba(148,163,184,0.18)' : 'rgba(100,116,139,0.2)'}
                          strokeWidth="1"
                          strokeDasharray="1.5 3"
                        />
                        <text
                          x={svgW - 4}
                          y={y + 3.5}
                          textAnchor="end"
                          fill={isDark ? '#8E95A5' : '#64748B'}
                          fontSize="10"
                          fontFamily="JetBrains Mono, monospace"
                        >
                          {formatMoney(val)}
                        </text>
                      </g>
                    );
                  })}

                  {/* Chart Content */}
                  {chartStyle === 'line' ? (
                    <>
                      {areaPath && (
                        <path d={areaPath} fill={`url(#bot-area-${bot.id})`} />
                      )}
                      {linePath && (
                        <path
                          d={linePath}
                          fill="none"
                          stroke={strokeAccent}
                          strokeWidth="2.4"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                        />
                      )}
                    </>
                  ) : (
                    points.slice(1).map((pt, idx) => {
                      const delta = pt.delta ?? pt.value;
                      const barCount = Math.max(1, points.length - 1);
                      const barW = Math.max(4, Math.min(22, (plotW / barCount) * 0.65));
                      const cx = padL + ((idx + 0.5) / barCount) * plotW;
                      const yZero = yOf(0);
                      const yVal = yOf(pt.value);
                      const topY = Math.min(yZero, yVal);
                      const h = Math.max(3, Math.abs(yZero - yVal));
                      return (
                        <rect
                          key={`${pt.time}-${idx}`}
                          x={cx - barW / 2}
                          y={topY}
                          width={barW}
                          height={h}
                          rx="2"
                          fill={delta >= 0 ? '#9381FF' : '#FB7185'}
                          opacity={hoverIdx === idx + 1 ? 1 : 0.85}
                        />
                      );
                    })
                  )}

                  {/* Active hover crosshair dot */}
                  {activePoint && hoverIdx !== null && (
                    <g>
                      <line
                        x1={xOf(hoverIdx)}
                        y1={padT}
                        x2={xOf(hoverIdx)}
                        y2={padT + plotH}
                        stroke={strokeAccent}
                        strokeWidth="1"
                        strokeDasharray="3 3"
                        opacity="0.7"
                      />
                      <circle
                        cx={xOf(hoverIdx)}
                        cy={yOf(activePoint.value)}
                        r="4.5"
                        fill={strokeAccent}
                        stroke={isDark ? '#0B0C10' : '#FFFFFF'}
                        strokeWidth="2"
                      />
                    </g>
                  )}
                </svg>

                {/* X-Axis Timestamps */}
                <div className="flex items-center justify-between text-[11px] font-mono-num text-slate-500 dark:text-slate-400 pr-12">
                  <span>{startLabel}</span>
                  <span>{endLabel}</span>
                </div>

                {windowClosedTrades.length === 0 && (
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 pt-0.5">
                    {isId
                      ? 'Grafik akan otomatis bertambah seiring order Take Profit / tutup posisi tercatat.'
                      : 'Chart updates automatically as closed trades and Take Profit hits are recorded.'}
                  </p>
                )}
              </div>
            </section>

            {/* Perdagangan / Trades Section matching screenshot */}
            <section className="space-y-3 pt-1">
              <div>
                <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white flex items-baseline gap-2">
                  <span>{isId ? 'Perdagangan' : 'Trades'}</span>
                  <span className="font-mono-num text-base font-normal text-slate-500 dark:text-slate-400">
                    {totalTradesCount}
                  </span>
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {isId ? 'Waktu perdagangan' : 'Trading duration'}:{' '}
                  <span className="font-mono-num text-slate-700 dark:text-slate-300">
                    {elapsedStr}
                  </span>
                </p>
              </div>

              {/* Buka | Tertunda | Ditutup Sub-tabs */}
              <div className="flex items-center gap-6 border-b border-slate-200 dark:border-slate-800">
                {(
                  [
                    ['open', t(language, 'tabOpen'), botOpenPositions.length],
                    ['pending', t(language, 'tabPending'), projectedLevels.length],
                    ['closed', t(language, 'tabClosed'), botClosedTrades.length],
                  ] as Array<[TradesSubTab, string, number]>
                ).map(([key, label, count]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setTradesTab(key)}
                    className={`relative pb-2.5 text-sm font-medium flex items-center gap-1.5 transition-colors cursor-pointer ${
                      tradesTab === key
                        ? 'text-slate-900 dark:text-white font-semibold'
                        : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <span>{label}</span>
                    {count > 0 && (
                      <span className="px-1.5 py-0.2 rounded-full bg-slate-200 dark:bg-slate-800 text-[10px] font-mono-num text-slate-700 dark:text-slate-300">
                        {count}
                      </span>
                    )}
                    {tradesTab === key && (
                      <span className="absolute bottom-0 inset-x-0 h-0.5 rounded-full bg-[#9381FF]" />
                    )}
                  </button>
                ))}
              </div>

              {/* Margin Summary Row */}
              <div className="flex items-center justify-between text-xs py-1">
                <span className="text-slate-500 dark:text-slate-400">
                  {isId ? 'Margin yang digunakan' : 'Margin used'}
                </span>
                <span className="font-mono-num font-semibold text-slate-800 dark:text-slate-200">
                  {formatMoney(marginUsed)}
                </span>
              </div>

              {/* Sub-tab Lists */}
              {tradesTab === 'open' && (
                botOpenPositions.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#171921] p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                    {t(language, 'noOpenPositions')}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {botOpenPositions.map((pos) => (
                      <div
                        key={pos.id}
                        className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#171921] p-3 flex items-center justify-between gap-2 text-xs"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-2 font-mono-num">
                            <span
                              className={`font-bold ${
                                pos.side === 'BUY' ? 'text-emerald-500' : 'text-rose-500'
                              }`}
                            >
                              {pos.side}
                            </span>
                            <span className="font-semibold text-slate-900 dark:text-white">
                              {pos.symbol}
                            </span>
                            <span className="text-slate-500 dark:text-slate-400">
                              {pos.lot.toFixed(2)}L · L{pos.gridLevel}
                            </span>
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                            {pos.botId === bot.id
                              ? `${botSerialLabel(bot.id, bot.serial)} · ${botDisplayName}`
                              : isId
                                ? 'Tanpa bot (sumber lain)'
                                : 'No bot (other source)'}
                          </div>
                          <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 mt-0.5">
                            {pos.entryPrice.toFixed(meta.decimals)} → TP{' '}
                            {pos.takeProfit.toFixed(meta.decimals)}
                          </div>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`font-mono-num font-bold ${
                              pos.unrealizedPnl >= 0 ? 'text-emerald-500' : 'text-rose-500'
                            }`}
                          >
                            {pos.unrealizedPnl >= 0
                              ? `${formatMoney(pos.unrealizedPnl, { signed: true })}`
                              : `${formatMoney(pos.unrealizedPnl, { signed: true })}`}
                          </span>
                          <button
                            type="button"
                            onClick={() => onClosePosition(pos.id)}
                            className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-rose-500/10 hover:text-rose-500 text-[11px] font-medium cursor-pointer"
                          >
                            {t(language, 'closeBtn')}
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}

              {tradesTab === 'pending' && (
                projectedLevels.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#171921] p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                    {isId ? 'Tidak ada level tertunda.' : 'No pending grid levels.'}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {projectedLevels.map((lvl) => (
                      <div
                        key={`${lvl.side}-${lvl.level}`}
                        className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#171921] p-3 flex items-center justify-between text-xs font-mono-num"
                      >
                        <div>
                          <span
                            className={`font-bold mr-2 ${
                              lvl.side === 'BUY' ? 'text-emerald-500' : 'text-rose-500'
                            }`}
                          >
                            {lvl.side} LIMIT
                          </span>
                          <span className="text-slate-600 dark:text-slate-300">
                            L{lvl.level} · {lvl.lot.toFixed(2)}L
                          </span>
                          <div className="font-sans text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                            {botSerialLabel(bot.id, bot.serial)} · {botDisplayName}
                          </div>
                        </div>
                        <div className="text-right">
                          <div className="font-semibold text-slate-900 dark:text-white">
                            @{lvl.price.toFixed(meta.decimals)}
                          </div>
                          <div className="text-[10px] text-slate-500 dark:text-slate-400">
                            TP {lvl.takeProfitPrice.toFixed(meta.decimals)}
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )
              )}

              {tradesTab === 'closed' && (
                botClosedTrades.length === 0 ? (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#171921] p-4 text-xs text-slate-500 dark:text-slate-400 text-center">
                    {t(language, 'noTradeHistory')}
                  </div>
                ) : (
                  <div className="space-y-2">
                    {botClosedTrades
                      .slice()
                      .reverse()
                      .slice(0, 40)
                      .map((tr) => (
                        <div
                          key={tr.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#171921] p-3 flex items-center justify-between gap-2 text-xs"
                        >
                          <div className="min-w-0">
                            <div className="flex items-center gap-2 font-mono-num">
                              <span
                                className={`font-bold ${
                                  tr.side === 'BUY' ? 'text-emerald-500' : 'text-rose-500'
                                }`}
                              >
                                {tr.side}
                              </span>
                              <span className="font-semibold text-slate-900 dark:text-white">
                                {tr.symbol}
                              </span>
                              <span className="text-slate-500 dark:text-slate-400">
                                {tr.lot.toFixed(2)}L
                              </span>
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[240px]">
                              {tr.botId === bot.id
                                ? `${botSerialLabel(bot.id, bot.serial)} · ${botDisplayName}`
                                : isId
                                  ? 'Tanpa bot (sumber lain)'
                                  : 'No bot (other source)'}
                            </div>
                            <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                              {tr.entryPrice.toFixed(meta.decimals)} →{' '}
                              {tr.exitPrice.toFixed(meta.decimals)} ·{' '}
                              {formatShortDate(tr.closedAt, language)}
                            </div>
                          </div>
                          <div className="text-right shrink-0">
                            <div
                              className={`font-mono-num font-bold ${
                                tr.pnl >= 0 ? 'text-emerald-500' : 'text-rose-500'
                              }`}
                            >
                              {tr.pnl >= 0
                                ? `${formatMoney(tr.pnl, { signed: true })}`
                                : `${formatMoney(tr.pnl, { signed: true })}`}
                            </div>
                            <div className="text-[10px] text-slate-500 dark:text-slate-400">
                              {tr.reason}
                            </div>
                          </div>
                        </div>
                      ))}
                  </div>
                )
              )}
            </section>
          </div>
        ) : (
          /* Rincian bot Tab */
          <div className="flex-1 overflow-y-auto pb-24">
            <div className="px-4 pt-4">
              <div className="rounded-xl bg-white dark:bg-[#171921] border border-slate-200 dark:border-slate-800/80 px-4 py-3 flex items-center justify-between gap-2">
                <div className="text-sm text-slate-600 dark:text-slate-300">
                  <span>Winrate</span>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                    {winRateStats.total > 0
                      ? isId
                        ? `Menang ${winRateStats.wins} · Kalah ${winRateStats.losses} · riwayat order ditutup, bukan janji hasil berikutnya`
                        : `${winRateStats.wins} wins · ${winRateStats.losses} losses · closed-trade history, not a promise of future results`
                      : isId
                        ? 'Belum ada order ditutup'
                        : 'No closed trades yet'}
                  </div>
                </div>
                <div className="font-mono-num text-sm font-semibold text-slate-900 dark:text-white shrink-0">
                  {winRateText}
                </div>
              </div>
            </div>
            <div className="px-4 pt-4">
              <ExecutionAccountPicker
                hideBalances
                value={botMode}
                selectedBrokerAccountId={bot.brokerAccountId || brokerProfile.id}
                onChange={(nextMode, nextAccId) =>
                  onChangeBotExecutionMode(bot.id, nextMode, nextAccId)
                }
                brokerProfile={brokerProfile}
                brokerAccounts={brokerAccounts}
                realTradeUnlocked={realTradeUnlocked}
                demoBalance={demoBalance}
                onOpenAccountSetup={(startAddingNew) => {
                  onClose();
                  onOpenAccountSetup(startAddingNew);
                }}
                language={language}
                label={t(language, 'botExecutionAccountLabel')}
              />
            </div>
            <ConfigFields
              config={bot.config}
              onChange={(next) => onUpdateConfig(bot.id, next)}
              language={language}
              candles={candles}
              dailyRealizedPnl={dailyRealizedPnl}
              accountBalance={botAccountBalance}
              planId={planId}
              onOpenPlans={onOpenPlans}
              executionMode={botMode}
            />
            <div className="px-4 pb-4 space-y-2">
              <button
                type="button"
                onClick={() => onSaveToCloud(bot.config)}
                disabled={savingCloud}
                className="w-full py-2.5 px-4 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#171921] hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{savingCloud ? '...' : t(language, 'saveConfigCloud')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onStopBot(bot.id);
                  onClose();
                }}
                className="w-full py-2.5 px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{t(language, 'stopBot')}</span>
              </button>
            </div>
          </div>
        )}

        {/* Bottom Floating Options Menu */}
        {showOptionsMenu && activeTab === 'overview' && (
          <div className="px-4 pb-2 bg-white/95 dark:bg-[#0B0C10]/95 border-t border-slate-200 dark:border-slate-800 space-y-1.5 pt-2 shrink-0">
            <button
              type="button"
              onClick={() => {
                onUpdateConfig(bot.id, {
                  ...bot.config,
                  dailyTargetEnabled: !Boolean(bot.config.dailyTargetEnabled),
                });
                setShowOptionsMenu(false);
              }}
              className="w-full py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-[#171921] hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center justify-between cursor-pointer"
            >
              <span className="flex items-center gap-2">
                <Target className="w-4 h-4 text-emerald-500" />
                <span>{t(language, 'dailyTargetTitle')}</span>
              </span>
              <span className="font-mono-num font-bold text-emerald-500">
                {bot.config.dailyTargetEnabled ? 'ON' : 'OFF'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => {
                setShowOptionsMenu(false);
                setActiveTab('details');
              }}
              className="w-full py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-[#171921] hover:bg-slate-200 dark:hover:bg-slate-800 text-xs font-medium text-slate-800 dark:text-slate-100 flex items-center gap-2 cursor-pointer"
            >
              <SlidersHorizontal className="w-4 h-4 text-[#9381FF]" />
              <span>{isId ? 'Ubah Rincian & Parameter Bot' : 'Edit Bot Details & Settings'}</span>
            </button>

            {botOpenPositions.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  for (const pos of botOpenPositions) {
                    onClosePosition(pos.id);
                  }
                  setShowOptionsMenu(false);
                }}
                className="w-full py-2.5 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-xs font-medium text-rose-500 flex items-center gap-2 cursor-pointer"
              >
                <XCircle className="w-4 h-4" />
                <span>
                  {isId
                    ? `Tutup Semua Posisi Bot (${botOpenPositions.length})`
                    : `Close All Bot Positions (${botOpenPositions.length})`}
                </span>
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                setShowOptionsMenu(false);
                onStopBot(bot.id);
                onClose();
              }}
              className="w-full py-2.5 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 text-xs font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-2 cursor-pointer"
            >
              <Square className="w-4 h-4 fill-current" />
              <span>{t(language, 'stopBot')}</span>
            </button>
          </div>
        )}

        {/* Bottom 2-Button Action Bar matching screenshot: Carta | Pilihan */}
        <footer className="px-4 py-3 border-t border-slate-200 dark:border-slate-800/80 bg-white dark:bg-[#0B0C10] grid grid-cols-2 gap-3 shrink-0">
          <button
            type="button"
            onClick={() => {
              onOpenChart(bot.config.symbol);
              onClose();
            }}
            className="h-12 rounded-xl bg-[#9381FF] hover:bg-[#826DFB] text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <CandlestickChart className="w-4 h-4" />
            <span>{isId ? 'Carta' : 'Chart'}</span>
          </button>
          <button
            type="button"
            onClick={() => {
              if (activeTab === 'details') {
                setActiveTab('overview');
              } else {
                setShowOptionsMenu((v) => !v);
              }
            }}
            className="h-12 rounded-xl bg-slate-200 dark:bg-[#222530] hover:bg-slate-300 dark:hover:bg-[#2C303E] text-slate-900 dark:text-white font-semibold text-sm flex items-center justify-center gap-2 transition-colors cursor-pointer"
          >
            <MoreHorizontal className="w-4 h-4 text-[#9381FF]" />
            <span>
              {activeTab === 'details'
                ? isId
                  ? 'Ikhtisar'
                  : 'Overview'
                : isId
                  ? 'Pilihan'
                  : 'Options'}
            </span>
          </button>
        </footer>
      </div>
    </div>
  );
};
