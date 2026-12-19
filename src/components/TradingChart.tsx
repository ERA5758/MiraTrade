import React, { useEffect, useRef, useState } from 'react';
import { Search } from 'lucide-react';
import {
  getSymbolMeta,
  type BotConfig,
  type Candle,
  type GridLevelOrder,
  type Language,
  type OpenPosition,
  type ProtectionStatus,
  type ThemeMode,
  type Timeframe,
} from '../types/trading';
import { t } from '../i18n/translations';
import { TradingViewWidget } from './TradingViewWidget';

const QUICK_STUDIES: Array<{ id: string; label: string }> = [
  { id: 'STD;EMA', label: 'EMA' },
  { id: 'STD;RSI', label: 'RSI' },
  { id: 'STD;Bollinger_Bands', label: 'Bollinger' },
  { id: 'STD;MACD', label: 'MACD' },
  { id: 'STD;Average_True_Range', label: 'ATR' },
];

interface TradingChartProps {
  candles: Candle[];
  config: BotConfig;
  timeframe: Timeframe;
  onTimeframeChange: (tf: Timeframe) => void;
  gridProjection: {
    anchorPrice: number;
    upperBound: number;
    lowerBound: number;
    levels: GridLevelOrder[];
  };
  openPositions: OpenPosition[];
  protection: ProtectionStatus;
  theme: ThemeMode;
  language: Language;
  currentBid: number;
  currentAsk: number;
  onOpenSymbolPicker?: () => void;
}

export const TradingChart: React.FC<TradingChartProps> = ({
  candles,
  config,
  timeframe,
  onTimeframeChange,
  gridProjection,
  openPositions,
  protection,
  theme,
  language,
  currentBid,
  currentAsk,
  onOpenSymbolPicker,
}) => {
  const [chartMode, setChartMode] = useState<'tradingview' | 'grid'>('tradingview');
  const [activeStudies, setActiveStudies] = useState<string[]>(['STD;EMA', 'STD;RSI']);

  const containerRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [hoverIdx, setHoverIdx] = useState<number | null>(null);
  const [size, setSize] = useState({ width: 800, height: 480 });

  const meta = getSymbolMeta(config.symbol, (currentBid + currentAsk) / 2 || undefined);

  const toggleStudy = (studyId: string) => {
    setActiveStudies((prev) =>
      prev.includes(studyId) ? prev.filter((s) => s !== studyId) : [...prev, studyId]
    );
  };

  useEffect(() => {
    if (chartMode !== 'grid') return;
    const el = containerRef.current;
    if (!el) return;
    const measure = () => {
      const rect = el.getBoundingClientRect();
      const w = Math.max(320, Math.floor(rect.width || el.clientWidth || 360));
      const h = Math.max(380, Math.floor(rect.height || el.clientHeight || 480));
      setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
    };
    measure();
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(320, Math.floor(entry.contentRect.width));
        const h = Math.max(380, Math.floor(entry.contentRect.height));
        setSize((prev) => (prev.width === w && prev.height === h ? prev : { width: w, height: h }));
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [chartMode]);

  useEffect(() => {
    if (chartMode !== 'grid') return;
    const canvas = canvasRef.current;
    if (!canvas || candles.length === 0) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    canvas.width = size.width * dpr;
    canvas.height = size.height * dpr;
    ctx.scale(dpr, dpr);

    const isDark = theme === 'dark';
    const bg = isDark ? '#0F1521' : '#FFFFFF';
    const gridColor = isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.07)';
    const textColor = isDark ? '#94A3B8' : '#64748B';
    const bullColor = '#10B981';
    const bearColor = '#EF4444';

    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, size.width, size.height);

    const visibleCandles = candles.slice(-90);
    const padLeft = 14;
    const padRight = 84;
    const padTop = 28;
    const padBottom = 28;
    const chartW = size.width - padLeft - padRight;
    const chartH = size.height - padTop - padBottom;

    let minP = Math.min(...visibleCandles.map((c) => c.low), gridProjection.lowerBound);
    let maxP = Math.max(...visibleCandles.map((c) => c.high), gridProjection.upperBound);
    const padding = (maxP - minP) * 0.1 || meta.pointSize * 50;
    minP -= padding;
    maxP += padding;
    const priceRange = maxP - minP || 1;

    const yOf = (price: number) => padTop + ((maxP - price) / priceRange) * chartH;

    // Horizontal gridlines
    ctx.font = '11px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    const steps = 6;
    for (let i = 0; i <= steps; i++) {
      const p = minP + (priceRange * i) / steps;
      const y = Math.round(yOf(p)) + 0.5;
      ctx.strokeStyle = gridColor;
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + chartW, y);
      ctx.stroke();

      ctx.fillStyle = textColor;
      ctx.fillText(p.toFixed(meta.decimals), padLeft + chartW + 8, y + 3.5);
    }

    // Dynamic Grid Shading & Levels
    const yTop = yOf(gridProjection.upperBound);
    const yBot = yOf(gridProjection.lowerBound);
    ctx.fillStyle = isDark ? 'rgba(16, 185, 129, 0.045)' : 'rgba(16, 185, 129, 0.06)';
    ctx.fillRect(padLeft, yTop, chartW, Math.max(2, yBot - yTop));

    const yAnchor = Math.round(yOf(gridProjection.anchorPrice)) + 0.5;
    ctx.strokeStyle = isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.45)';
    ctx.setLineDash([4, 4]);
    ctx.beginPath();
    ctx.moveTo(padLeft, yAnchor);
    ctx.lineTo(padLeft + chartW, yAnchor);
    ctx.stroke();
    ctx.setLineDash([]);

    for (const lvl of gridProjection.levels) {
      const y = Math.round(yOf(lvl.price)) + 0.5;
      const isBuy = lvl.side === 'BUY';
      ctx.strokeStyle = isBuy
        ? lvl.status === 'FILLED'
          ? '#10B981'
          : 'rgba(16, 185, 129, 0.6)'
        : lvl.status === 'FILLED'
          ? '#EF4444'
          : 'rgba(239, 68, 68, 0.6)';
      ctx.lineWidth = lvl.status === 'FILLED' ? 1.5 : 1;
      ctx.setLineDash(lvl.status === 'FILLED' ? [] : [5, 4]);
      ctx.beginPath();
      ctx.moveTo(padLeft, y);
      ctx.lineTo(padLeft + chartW, y);
      ctx.stroke();
      ctx.setLineDash([]);

      const label = `${isBuy ? 'B' : 'S'}${lvl.level} · ${lvl.lot.toFixed(2)}L`;
      ctx.font = '10px "JetBrains Mono", monospace';
      const labelW = ctx.measureText(label).width + 10;
      ctx.fillStyle = isDark ? 'rgba(15, 21, 33, 0.9)' : 'rgba(255, 255, 255, 0.92)';
      ctx.fillRect(padLeft + 6, y - 9, labelW, 17);
      ctx.strokeStyle = isBuy ? 'rgba(16, 185, 129, 0.5)' : 'rgba(239, 68, 68, 0.5)';
      ctx.strokeRect(padLeft + 6, y - 9, labelW, 17);
      ctx.fillStyle = isBuy ? '#10B981' : '#EF4444';
      ctx.fillText(label, padLeft + 11, y + 3);
    }

    if (protection.isLocked) {
      const lockWidth = 54;
      ctx.fillStyle =
        protection.reasonCode === 'DAILY_PROFIT_TARGET'
          ? isDark
            ? 'rgba(16, 185, 129, 0.12)'
            : 'rgba(16, 185, 129, 0.16)'
          : protection.reasonCode === 'MARKET_CLOSED'
            ? isDark
              ? 'rgba(148, 163, 184, 0.10)'
              : 'rgba(100, 116, 139, 0.12)'
            : isDark
              ? 'rgba(245, 158, 11, 0.12)'
              : 'rgba(245, 158, 11, 0.16)';
      ctx.fillRect(padLeft + chartW - lockWidth, padTop, lockWidth, chartH);
      if (protection.reasonCode === 'MARKET_CLOSED') {
        ctx.font = 'bold 9px "JetBrains Mono", monospace';
        ctx.fillStyle = isDark ? '#94A3B8' : '#475569';
        ctx.textAlign = 'center';
        ctx.fillText('CLOSED', padLeft + chartW - lockWidth / 2, padTop + 14);
        ctx.textAlign = 'left';
      }
    }

    const candleSlot = chartW / visibleCandles.length;
    const bodyW = Math.max(2, Math.min(11, candleSlot * 0.65));

    visibleCandles.forEach((c, idx) => {
      const cx = padLeft + idx * candleSlot + candleSlot / 2;
      const isBull = c.close >= c.open;
      const color = isBull ? bullColor : bearColor;

      ctx.strokeStyle = color;
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.moveTo(Math.round(cx) + 0.5, yOf(c.high));
      ctx.lineTo(Math.round(cx) + 0.5, yOf(c.low));
      ctx.stroke();

      const top = Math.min(yOf(c.open), yOf(c.close));
      const h = Math.max(1.5, Math.abs(yOf(c.close) - yOf(c.open)));
      ctx.fillStyle = color;
      ctx.fillRect(cx - bodyW / 2, top, bodyW, h);
    });

    for (const pos of openPositions) {
      const yEntry = Math.round(yOf(pos.entryPrice)) + 0.5;
      ctx.strokeStyle = pos.side === 'BUY' ? '#34D399' : '#F87171';
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(padLeft, yEntry);
      ctx.lineTo(padLeft + chartW, yEntry);
      ctx.stroke();

      const yTp = Math.round(yOf(pos.takeProfit)) + 0.5;
      ctx.strokeStyle = '#38BDF8';
      ctx.setLineDash([2, 3]);
      ctx.beginPath();
      ctx.moveTo(padLeft, yTp);
      ctx.lineTo(padLeft + chartW, yTp);
      ctx.stroke();
      ctx.setLineDash([]);

      if (pos.stopLoss > 0) {
        const ySl = Math.round(yOf(pos.stopLoss)) + 0.5;
        ctx.strokeStyle = '#F43F5E';
        ctx.setLineDash([2, 3]);
        ctx.beginPath();
        ctx.moveTo(padLeft, ySl);
        ctx.lineTo(padLeft + chartW, ySl);
        ctx.stroke();
        ctx.setLineDash([]);
      }
    }

    const yBid = Math.round(yOf(currentBid)) + 0.5;
    ctx.strokeStyle = '#0EA5E9';
    ctx.lineWidth = 1;
    ctx.setLineDash([3, 3]);
    ctx.beginPath();
    ctx.moveTo(padLeft, yBid);
    ctx.lineTo(padLeft + chartW, yBid);
    ctx.stroke();
    ctx.setLineDash([]);

    ctx.fillStyle = '#0284C7';
    ctx.fillRect(padLeft + chartW + 4, yBid - 10, 74, 20);
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '600 11px "JetBrains Mono", monospace';
    ctx.fillText(currentBid.toFixed(meta.decimals), padLeft + chartW + 9, yBid + 4);

    if (hoverIdx !== null && visibleCandles[hoverIdx]) {
      const cx = padLeft + hoverIdx * candleSlot + candleSlot / 2;
      ctx.strokeStyle = isDark ? 'rgba(226, 232, 240, 0.25)' : 'rgba(15, 23, 42, 0.22)';
      ctx.setLineDash([3, 3]);
      ctx.beginPath();
      ctx.moveTo(cx, padTop);
      ctx.lineTo(cx, padTop + chartH);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    ctx.fillStyle = textColor;
    ctx.font = '10px "JetBrains Mono", monospace';
    const timeTicks = 5;
    for (let i = 0; i < timeTicks; i++) {
      const idx = Math.min(
        visibleCandles.length - 1,
        Math.floor((i / (timeTicks - 1)) * (visibleCandles.length - 1))
      );
      const c = visibleCandles[idx];
      if (!c) continue;
      const cx = padLeft + idx * candleSlot + candleSlot / 2;
      const d = new Date(c.time * 1000);
      const str = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
      ctx.fillText(str, Math.max(padLeft, cx - 14), size.height - 8);
    }
  }, [
    chartMode,
    candles,
    size,
    theme,
    gridProjection,
    openPositions,
    protection.isLocked,
    currentBid,
    hoverIdx,
    meta.decimals,
    meta.pointSize,
  ]);

  const visibleCandles = candles.slice(-90);
  const inspectedCandle =
    hoverIdx !== null && visibleCandles[hoverIdx]
      ? visibleCandles[hoverIdx]
      : visibleCandles[visibleCandles.length - 1];

  const handleMouseMove = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const padLeft = 14;
    const padRight = 84;
    const chartW = size.width - padLeft - padRight;
    if (x < padLeft || x > padLeft + chartW || visibleCandles.length === 0) {
      setHoverIdx(null);
      return;
    }
    const idx = Math.floor(((x - padLeft) / chartW) * visibleCandles.length);
    setHoverIdx(Math.max(0, Math.min(visibleCandles.length - 1, idx)));
  };

  return (
    <div className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1521] overflow-hidden">
      {/* Chart Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-4 min-w-0">
          {onOpenSymbolPicker ? (
            <button
              type="button"
              onClick={onOpenSymbolPicker}
              className="flex items-center gap-2 px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] hover:border-emerald-500/50 transition-colors min-w-0 text-left"
              title={t(language, 'tvChangeInstrument')}
            >
              <Search className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="font-display font-bold text-sm text-slate-900 dark:text-slate-100 whitespace-nowrap">
                {config.symbol}
              </span>
              <span className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 truncate hidden sm:inline">
                {meta.tvSymbol}
              </span>
            </button>
          ) : (
            <div className="flex items-baseline gap-2">
              <span className="font-display font-bold text-base text-slate-900 dark:text-slate-100">
                {config.symbol}
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                {meta.name}
              </span>
            </div>
          )}
          <div className="hidden sm:flex items-center gap-3 font-mono-num text-xs">
            <span className="text-slate-500 dark:text-slate-400">
              Bid <strong className="text-emerald-600 dark:text-emerald-400">{currentBid.toFixed(meta.decimals)}</strong>
            </span>
            <span className="text-slate-400 dark:text-slate-600">/</span>
            <span className="text-slate-500 dark:text-slate-400">
              Ask <strong className="text-rose-600 dark:text-rose-400">{currentAsk.toFixed(meta.decimals)}</strong>
            </span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {/* TradingView vs Grid Level Overlay Switch */}
          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              onClick={() => setChartMode('tradingview')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'tradingview'
                  ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              TradingView
            </button>
            <button
              onClick={() => setChartMode('grid')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'grid'
                  ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t(language, 'gridOverlayMode')}
            </button>
          </div>

          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            {(['M5', 'M15', 'H1', 'H4'] as Timeframe[]).map((tf) => (
              <button
                key={tf}
                onClick={() => onTimeframeChange(tf)}
                className={`px-2.5 py-1 text-xs font-mono-num font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  timeframe === tf
                    ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Sub-bar: Quick Indicators (for TradingView) + Live Grid Anchor/Range Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-[11px] border-b border-slate-100 dark:border-slate-800/60">
        {chartMode === 'tradingview' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400 mr-1">
              {t(language, 'quickIndicators')}:
            </span>
            {QUICK_STUDIES.map((st) => {
              const active = activeStudies.includes(st.id);
              return (
                <button
                  key={st.id}
                  onClick={() => toggleStudy(st.id)}
                  className={`px-2 py-0.5 rounded border font-mono-num transition-colors ${
                    active
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {st.label}
                </button>
              );
            })}
          </div>
        ) : inspectedCandle ? (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 font-mono-num text-slate-500 dark:text-slate-400">
            <span>
              O <span className="text-slate-800 dark:text-slate-200">{inspectedCandle.open.toFixed(meta.decimals)}</span>
            </span>
            <span>
              H <span className="text-emerald-600 dark:text-emerald-400">{inspectedCandle.high.toFixed(meta.decimals)}</span>
            </span>
            <span>
              L <span className="text-rose-600 dark:text-rose-400">{inspectedCandle.low.toFixed(meta.decimals)}</span>
            </span>
            <span>
              C <span className="text-slate-800 dark:text-slate-200">{inspectedCandle.close.toFixed(meta.decimals)}</span>
            </span>
          </div>
        ) : null}

        <div className="flex items-center gap-3 font-mono-num text-slate-500 dark:text-slate-400">
          <span>
            Anchor <span className="text-slate-800 dark:text-slate-200">{gridProjection.anchorPrice.toFixed(meta.decimals)}</span>
          </span>
          <span className="text-slate-400 dark:text-slate-600">·</span>
          <span>
            Grid <span className="text-slate-800 dark:text-slate-200">{gridProjection.lowerBound.toFixed(meta.decimals)} – {gridProjection.upperBound.toFixed(meta.decimals)}</span>
          </span>
        </div>
      </div>

      {/* Main Chart Viewport */}
      {chartMode === 'tradingview' ? (
        <TradingViewWidget
          symbol={config.symbol}
          timeframe={timeframe}
          theme={theme}
          language={language}
          studies={activeStudies}
        />
      ) : (
        <div ref={containerRef} className="relative w-full h-[500px] sm:h-[540px]">
          <canvas
            ref={canvasRef}
            onMouseMove={handleMouseMove}
            onMouseLeave={() => setHoverIdx(null)}
            className="w-full h-full block cursor-crosshair"
          />
          {candles.length === 0 && (
            <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400 pointer-events-none">
              <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
              <span>
                {language === 'id'
                  ? `Memuat chart Level Grid ${config.symbol}...`
                  : `Loading ${config.symbol} Level Grid chart...`}
              </span>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
