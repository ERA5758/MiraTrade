import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  type IChartApi,
  type IPriceLine,
  type ISeriesApi,
  type Time,
  type UTCTimestamp,
} from 'lightweight-charts';
import {
  getSymbolMeta,
  type Candle,
  type GridLevelOrder,
  type Language,
  type OpenPosition,
  type ProtectionStatus,
  type ThemeMode,
  type Timeframe,
} from '../types/trading';
import { t } from '../i18n/translations';

export interface LightweightOverlayState {
  ema20: boolean;
  ema50: boolean;
  bb: boolean;
  volume: boolean;
  grid: boolean;
  /** Support/resistance dari candle asli yang ditampilkan. */
  sr?: boolean;
}

interface LightweightGridChartProps {
  symbol: string;
  timeframe: Timeframe;
  candles: Candle[];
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
  overlays: LightweightOverlayState;
  dataSource?: string;
  onReloadChart?: () => void;
  feedStale?: boolean;
  feedUpdatedAt?: number;
  chartModeKey?: string;
}

function sanitizeCandles(candles: Candle[]): Candle[] {
  if (!Array.isArray(candles) || candles.length === 0) return [];
  const byTime = new Map<number, Candle>();
  for (const c of candles) {
    if (
      !c ||
      !Number.isFinite(c.time) ||
      !Number.isFinite(c.open) ||
      !Number.isFinite(c.high) ||
      !Number.isFinite(c.low) ||
      !Number.isFinite(c.close)
    ) {
      continue;
    }
    const ts = Math.floor(c.time);
    byTime.set(ts, {
      time: ts,
      open: c.open,
      high: Math.max(c.high, c.open, c.close),
      low: Math.min(c.low, c.open, c.close),
      close: c.close,
      volume: Number.isFinite(c.volume) && c.volume >= 0 ? c.volume : 0,
    });
  }
  const sorted = Array.from(byTime.values()).sort((a, b) => a.time - b.time);
  if (sorted.length < 12) return sorted;
  // Candle historis lama yang terpisah celah waktu besar dari segmen
  // terbaru membuat chart bercelah dan candle terbaru tertekan di
  // bawah skala lama. Ambil segmen berurutan terakhir saja.
  const steps: number[] = [];
  for (let i = 1; i < sorted.length; i++) steps.push(sorted[i].time - sorted[i - 1].time);
  const medianStep = [...steps].sort((a, b) => a - b)[Math.floor(steps.length / 2)] || 900;
  let segmentStart = 0;
  for (let i = 1; i < sorted.length; i++) {
    if (sorted[i].time - sorted[i - 1].time > Math.max(medianStep * 6, 3600)) {
      segmentStart = i;
    }
  }
  const segment = sorted.slice(segmentStart);
  return segment.length >= 10 ? segment.slice(-160) : sorted.slice(-160);
}

function calcEMA(bars: Candle[], period: number): Array<{ time: UTCTimestamp; value: number }> {
  if (bars.length < period) return [];
  const k = 2 / (period + 1);
  let ema = 0;
  for (let i = 0; i < period; i++) ema += bars[i].close;
  ema /= period;
  const out: Array<{ time: UTCTimestamp; value: number }> = [
    { time: bars[period - 1].time as UTCTimestamp, value: ema },
  ];
  for (let i = period; i < bars.length; i++) {
    ema = bars[i].close * k + ema * (1 - k);
    out.push({ time: bars[i].time as UTCTimestamp, value: ema });
  }
  return out;
}

function calcBollinger(
  bars: Candle[],
  period = 20,
  mult = 2
): {
  upper: Array<{ time: UTCTimestamp; value: number }>;
  lower: Array<{ time: UTCTimestamp; value: number }>;
} {
  if (bars.length < period) return { upper: [], lower: [] };
  const upper: Array<{ time: UTCTimestamp; value: number }> = [];
  const lower: Array<{ time: UTCTimestamp; value: number }> = [];
  for (let i = period - 1; i < bars.length; i++) {
    let sum = 0;
    for (let j = i - period + 1; j <= i; j++) sum += bars[j].close;
    const mean = sum / period;
    let variance = 0;
    for (let j = i - period + 1; j <= i; j++) {
      const d = bars[j].close - mean;
      variance += d * d;
    }
    const std = Math.sqrt(variance / period);
    const ts = bars[i].time as UTCTimestamp;
    upper.push({ time: ts, value: mean + mult * std });
    lower.push({ time: ts, value: mean - mult * std });
  }
  return { upper, lower };
}

function timeToUnixSec(time: Time | undefined): number | null {
  if (typeof time === 'number') return Math.floor(time);
  return null;
}

export const LightweightGridChart: React.FC<LightweightGridChartProps> = ({
  symbol,
  timeframe,
  candles,
  gridProjection,
  openPositions,
  protection,
  theme,
  language,
  currentBid,
  currentAsk,
  overlays,
  dataSource,
  onReloadChart,
  feedStale,
  feedUpdatedAt,
  chartModeKey,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<'Candlestick'> | null>(null);
  const volumeSeriesRef = useRef<ISeriesApi<'Histogram'> | null>(null);
  const ema20SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const ema50SeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbUpperSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const bbLowerSeriesRef = useRef<ISeriesApi<'Line'> | null>(null);
  const priceLinesRef = useRef<IPriceLine[]>([]);
  const lastFitKeyRef = useRef<string>('');
  const candlesMapRef = useRef<Map<number, Candle>>(new Map());

  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);
  const [loadTimedOut, setLoadTimedOut] = useState(false);

  // Jangan muter tanpa akhir: candle kosong >8 detik = keadaan gagal
  // yang jujur dengan tombol muat ulang.
  useEffect(() => {
    if (candles.length > 0) {
      setLoadTimedOut(false);
      return;
    }
    setLoadTimedOut(false);
    const id = setTimeout(() => setLoadTimedOut(true), 8000);
    return () => clearTimeout(id);
  }, [candles.length, symbol, timeframe]);

  const cleanCandles = useMemo(() => sanitizeCandles(candles), [candles]);
  const meta = getSymbolMeta(symbol, (currentBid + currentAsk) / 2 || cleanCandles[cleanCandles.length - 1]?.close || undefined);

  useEffect(() => {
    const map = new Map<number, Candle>();
    for (const c of cleanCandles) map.set(c.time, c);
    candlesMapRef.current = map;
  }, [cleanCandles]);

  // Create chart instance once
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const isDark = theme === 'dark';
    const chart = createChart(el, {
      width: Math.max(320, el.clientWidth || 640),
      height: Math.max(380, el.clientHeight || 500),
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#0F1521' : '#FFFFFF' },
        textColor: isDark ? '#94A3B8' : '#64748B',
        fontFamily: '"JetBrains Mono", ui-monospace, SFMono-Regular, monospace',
        fontSize: 11,
        attributionLogo: true,
      },
      grid: {
        vertLines: {
          color: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.06)',
        },
        horzLines: {
          color: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.06)',
        },
      },
      crosshair: {
        mode: CrosshairMode.Normal,
        vertLine: {
          color: isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.45)',
          labelBackgroundColor: isDark ? '#1E293B' : '#334155',
        },
        horzLine: {
          color: isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.45)',
          labelBackgroundColor: isDark ? '#1E293B' : '#334155',
        },
      },
      rightPriceScale: {
        borderColor: isDark ? '#1E293B' : '#E2E8F0',
        scaleMargins: {
          top: 0.1,
          bottom: 0.2,
        },
      },
      timeScale: {
        borderColor: isDark ? '#1E293B' : '#E2E8F0',
        timeVisible: true,
        secondsVisible: false,
        rightOffset: 6,
        barSpacing: 7,
      },
      handleScroll: {
        mouseWheel: true,
        pressedMouseMove: true,
        horzTouchDrag: true,
        vertTouchDrag: false,
      },
      handleScale: {
        axisPressedMouseMove: true,
        mouseWheel: true,
        pinch: true,
      },
    });

    const candleSeries = chart.addSeries(CandlestickSeries, {
      upColor: '#10B981',
      downColor: '#EF4444',
      borderVisible: false,
      wickUpColor: '#10B981',
      wickDownColor: '#EF4444',
      priceFormat: {
        type: 'price',
        precision: meta.decimals,
        minMove: meta.pointSize,
      },
    });

    const volumeSeries = chart.addSeries(HistogramSeries, {
      priceFormat: { type: 'volume' },
      priceScaleId: '',
      lastValueVisible: false,
      priceLineVisible: false,
    });
    volumeSeries.priceScale().applyOptions({
      scaleMargins: {
        top: 0.82,
        bottom: 0,
      },
    });

    const ema20Series = chart.addSeries(LineSeries, {
      color: '#F59E0B',
      lineWidth: 2,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    });

    const ema50Series = chart.addSeries(LineSeries, {
      color: '#38BDF8',
      lineWidth: 2,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    });

    const bbUpperSeries = chart.addSeries(LineSeries, {
      color: isDark ? 'rgba(129, 140, 248, 0.7)' : 'rgba(79, 70, 229, 0.55)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    });

    const bbLowerSeries = chart.addSeries(LineSeries, {
      color: isDark ? 'rgba(129, 140, 248, 0.7)' : 'rgba(79, 70, 229, 0.55)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      lastValueVisible: false,
      priceLineVisible: false,
      crosshairMarkerVisible: false,
    });

    const handleCrosshairMove = (param: { time?: Time }) => {
      const sec = timeToUnixSec(param.time);
      if (sec !== null) {
        setHoveredCandle(candlesMapRef.current.get(sec) || null);
      } else {
        setHoveredCandle(null);
      }
    };
    chart.subscribeCrosshairMove(handleCrosshairMove);

    chartRef.current = chart;
    candleSeriesRef.current = candleSeries;
    volumeSeriesRef.current = volumeSeries;
    ema20SeriesRef.current = ema20Series;
    ema50SeriesRef.current = ema50Series;
    bbUpperSeriesRef.current = bbUpperSeries;
    bbLowerSeriesRef.current = bbLowerSeries;
    lastFitKeyRef.current = '';

    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = Math.max(300, Math.floor(entry.contentRect.width));
        const h = Math.max(360, Math.floor(entry.contentRect.height));
        chart.applyOptions({ width: w, height: h });
      }
    });
    ro.observe(el);

    return () => {
      ro.disconnect();
      chart.unsubscribeCrosshairMove(handleCrosshairMove);
      priceLinesRef.current = [];
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      volumeSeriesRef.current = null;
      ema20SeriesRef.current = null;
      ema50SeriesRef.current = null;
      bbUpperSeriesRef.current = null;
      bbLowerSeriesRef.current = null;
    };
    // Recreate chart only when mounting/unmounting; theme & priceFormat are applied cleanly below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Apply theme changes live without destroying zoom/pan
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart) return;
    const isDark = theme === 'dark';
    chart.applyOptions({
      layout: {
        background: { type: ColorType.Solid, color: isDark ? '#0F1521' : '#FFFFFF' },
        textColor: isDark ? '#94A3B8' : '#64748B',
      },
      grid: {
        vertLines: {
          color: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.06)',
        },
        horzLines: {
          color: isDark ? 'rgba(148, 163, 184, 0.08)' : 'rgba(15, 23, 42, 0.06)',
        },
      },
      crosshair: {
        vertLine: {
          color: isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.45)',
          labelBackgroundColor: isDark ? '#1E293B' : '#334155',
        },
        horzLine: {
          color: isDark ? 'rgba(148, 163, 184, 0.45)' : 'rgba(71, 85, 105, 0.45)',
          labelBackgroundColor: isDark ? '#1E293B' : '#334155',
        },
      },
      rightPriceScale: {
        borderColor: isDark ? '#1E293B' : '#E2E8F0',
      },
      timeScale: {
        borderColor: isDark ? '#1E293B' : '#E2E8F0',
      },
    });
    bbUpperSeriesRef.current?.applyOptions({
      color: isDark ? 'rgba(129, 140, 248, 0.7)' : 'rgba(79, 70, 229, 0.55)',
    });
    bbLowerSeriesRef.current?.applyOptions({
      color: isDark ? 'rgba(129, 140, 248, 0.7)' : 'rgba(79, 70, 229, 0.55)',
    });
  }, [theme]);

  // Apply precision when symbol changes
  useEffect(() => {
    candleSeriesRef.current?.applyOptions({
      priceFormat: {
        type: 'price',
        precision: meta.decimals,
        minMove: meta.pointSize,
      },
    });
  }, [meta.decimals, meta.pointSize]);

  // Push candle, volume, and indicator data synced directly with bot candles
  useEffect(() => {
    const chart = chartRef.current;
    const candleSeries = candleSeriesRef.current;
    const volumeSeries = volumeSeriesRef.current;
    const ema20Series = ema20SeriesRef.current;
    const ema50Series = ema50SeriesRef.current;
    const bbUpperSeries = bbUpperSeriesRef.current;
    const bbLowerSeries = bbLowerSeriesRef.current;
    if (!chart || !candleSeries || !volumeSeries || !ema20Series || !ema50Series || !bbUpperSeries || !bbLowerSeries) {
      return;
    }

    if (cleanCandles.length === 0) {
      candleSeries.setData([]);
      volumeSeries.setData([]);
      ema20Series.setData([]);
      ema50Series.setData([]);
      bbUpperSeries.setData([]);
      bbLowerSeries.setData([]);
      return;
    }

    const fitKey = `${symbol}|${timeframe}|${chartModeKey || ''}`;
    candleSeries.setData(
      cleanCandles.map((c) => ({
        time: c.time as UTCTimestamp,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      }))
    );

    if (overlays.volume) {
      volumeSeries.setData(
        cleanCandles.map((c) => ({
          time: c.time as UTCTimestamp,
          value: c.volume,
          color: c.close >= c.open ? 'rgba(16, 185, 129, 0.25)' : 'rgba(239, 68, 68, 0.25)',
        }))
      );
    } else {
      volumeSeries.setData([]);
    }

    ema20Series.setData(overlays.ema20 ? calcEMA(cleanCandles, 20) : []);
    ema50Series.setData(overlays.ema50 ? calcEMA(cleanCandles, 50) : []);

    if (overlays.bb) {
      const bb = calcBollinger(cleanCandles, 20, 2);
      bbUpperSeries.setData(bb.upper);
      bbLowerSeries.setData(bb.lower);
    } else {
      bbUpperSeries.setData([]);
      bbLowerSeries.setData([]);
    }

    const lastClose = cleanCandles[cleanCandles.length - 1]?.close || 0;
    const prevFitLevel = Number(lastFitKeyRef.current.split('|').pop()) || 0;
    const levelJumped =
      prevFitLevel > 0 && lastClose > 0 && Math.abs(lastClose - prevFitLevel) / prevFitLevel > 0.02;
    if (!lastFitKeyRef.current.startsWith(fitKey) || levelJumped) {
      lastFitKeyRef.current = `${fitKey}|${lastClose}`;
      const visibleBars = Math.min(cleanCandles.length, 80);
      chart.priceScale('right').applyOptions({ autoScale: true });
      chart.timeScale().setVisibleLogicalRange({
        from: Math.max(0, cleanCandles.length - visibleBars),
        to: cleanCandles.length + 6,
      });
    }
  }, [cleanCandles, symbol, timeframe, overlays, chartModeKey]);

  // Draw Grid levels, Anchor & Open Positions (Entry/TP/SL) directly onto the chart
  useEffect(() => {
    const series = candleSeriesRef.current;
    if (!series) return;

    // Clear previous price lines cleanly
    for (const line of priceLinesRef.current) {
      try {
        series.removePriceLine(line);
      } catch {
        // ignore if already detached
      }
    }
    priceLinesRef.current = [];

    if (cleanCandles.length === 0) return;

    const addLine = (
      price: number,
      options: {
        color: string;
        lineWidth?: 1 | 2 | 3 | 4;
        lineStyle?: LineStyle;
        title?: string;
        axisLabelVisible?: boolean;
      }
    ) => {
      if (!Number.isFinite(price) || price <= 0) return;
      const line = series.createPriceLine({
        price,
        color: options.color,
        lineWidth: options.lineWidth ?? 1,
        lineStyle: options.lineStyle ?? LineStyle.Solid,
        axisLabelVisible: options.axisLabelVisible ?? true,
        title: options.title ?? '',
      });
      priceLinesRef.current.push(line);
    };

    // Support/resistance: tertinggi/terendah 60 candle asli terakhir
    // pair yang sedang ditampilkan (mengikuti pair scan/simbol chart).
    if (overlays.sr !== false) {
      const tail = cleanCandles.slice(-60);
      const resistance = Math.max(...tail.map((c) => c.high));
      const support = Math.min(...tail.map((c) => c.low));
      addLine(resistance, { color: '#FB7185', lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'R', axisLabelVisible: true });
      addLine(support, { color: '#34D399', lineWidth: 1, lineStyle: LineStyle.Dashed, title: 'S', axisLabelVisible: true });
    }
    if (!overlays.grid) return;

    // Anchor line
    addLine(gridProjection.anchorPrice, {
      color: theme === 'dark' ? 'rgba(148, 163, 184, 0.65)' : 'rgba(71, 85, 105, 0.65)',
      lineWidth: 1,
      lineStyle: LineStyle.Dashed,
      title: 'ANCHOR',
      axisLabelVisible: false,
    });

    // Projected Grid levels
    for (const lvl of gridProjection.levels) {
      const isBuy = lvl.side === 'BUY';
      addLine(lvl.price, {
        color: isBuy
          ? lvl.status === 'FILLED'
            ? '#10B981'
            : 'rgba(16, 185, 129, 0.55)'
          : lvl.status === 'FILLED'
            ? '#EF4444'
            : 'rgba(239, 68, 68, 0.55)',
        lineWidth: lvl.status === 'FILLED' ? 2 : 1,
        lineStyle: lvl.status === 'FILLED' ? LineStyle.Solid : LineStyle.Dotted,
        title: `${isBuy ? 'B' : 'S'}${lvl.level} ${lvl.lot.toFixed(2)}L`,
        axisLabelVisible: lvl.status === 'FILLED',
      });
    }

    // Active Open Positions (Entry, TP, SL)
    for (const pos of openPositions) {
      const isBuy = pos.side === 'BUY';
      addLine(pos.entryPrice, {
        color: isBuy ? '#059669' : '#DC2626',
        lineWidth: 2,
        lineStyle: LineStyle.Solid,
        title: `${pos.side} ${pos.lot.toFixed(2)}L`,
        axisLabelVisible: true,
      });
      if (pos.takeProfit > 0) {
        addLine(pos.takeProfit, {
          color: '#0EA5E9',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          title: `TP ${pos.side}`,
          axisLabelVisible: false,
        });
      }
      if (pos.stopLoss > 0) {
        addLine(pos.stopLoss, {
          color: '#F43F5E',
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          title: `SL ${pos.side}`,
          axisLabelVisible: false,
        });
      }
    }
  }, [cleanCandles, gridProjection, openPositions, overlays.grid, overlays.sr, theme]);

  const activeCandle = hoveredCandle || cleanCandles[cleanCandles.length - 1] || null;
  const isBull = activeCandle ? activeCandle.close >= activeCandle.open : true;

  const sourceBadge = dataSource?.startsWith('broker:')
    ? language === 'id'
      ? 'Harga broker Exness'
      : 'Exness broker price'
    : dataSource === 'binance_live'
      ? language === 'id'
        ? 'Binance Live'
        : 'Binance Live'
      : dataSource === 'yahoo_live'
        ? language === 'id'
          ? 'Market Feed Live'
          : 'Market Feed Live'
        : dataSource === 'fx_live'
          ? 'FX Feed'
          : language === 'id'
            ? 'Feed umum — bukan harga broker'
            : 'General feed — not broker price';

  return (
    <div className="relative w-full h-[500px] sm:h-[540px] bg-white dark:bg-[#0F1521]">
      <div ref={containerRef} className="w-full h-full" />

      {/* Top-Left Live OHLC & Sync Overlay */}
      {activeCandle && (
        <div className="pointer-events-none absolute top-2.5 left-3 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-mono-num bg-white/80 dark:bg-[#0F1521]/80 backdrop-blur-xs px-2.5 py-1 rounded-md border border-slate-200/70 dark:border-slate-800/80">
          <span className="font-semibold text-slate-900 dark:text-slate-100">
            {symbol} · {timeframe}
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            O <span className={isBull ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{activeCandle.open.toFixed(meta.decimals)}</span>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            H <span className={isBull ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{activeCandle.high.toFixed(meta.decimals)}</span>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            L <span className={isBull ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{activeCandle.low.toFixed(meta.decimals)}</span>
          </span>
          <span className="text-slate-500 dark:text-slate-400">
            C <span className={isBull ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}>{activeCandle.close.toFixed(meta.decimals)}</span>
          </span>
          {activeCandle.open === activeCandle.high &&
            activeCandle.high === activeCandle.low &&
            activeCandle.low === activeCandle.close && (
              <span className="text-amber-600 dark:text-amber-400">
                {language === 'id' ? 'harga tengah, candle belum lengkap' : 'mid price, candle incomplete'}
              </span>
            )}
          {overlays.ema20 && (
            <span className="text-amber-500 font-medium hidden sm:inline">EMA20</span>
          )}
          {overlays.ema50 && (
            <span className="text-sky-500 font-medium hidden sm:inline">EMA50</span>
          )}
          {overlays.bb && (
            <span className="text-indigo-500 font-medium hidden sm:inline">BB(20,2)</span>
          )}
        </div>
      )}

      {/* Top-Right Compact Source / Closed Indicator */}
      <div className="pointer-events-none absolute top-2.5 right-16 z-10 flex items-center gap-1.5">
        {protection.reasonCode === 'MARKET_CLOSED' && (
          <span className="px-2 py-0.5 text-[10px] font-mono-num font-semibold rounded bg-slate-200/90 dark:bg-slate-800/90 text-slate-700 dark:text-slate-300 border border-slate-300 dark:border-slate-700">
            {t(language, 'marketClosedShort')}
          </span>
        )}
        {feedStale && (
          <button
            type="button"
            onClick={() => onReloadChart?.()}
            className="pointer-events-auto px-2 py-0.5 text-[10px] font-mono-num font-semibold rounded bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-400"
          >
            {language === 'id' ? 'Basi — sambung ulang feed' : 'Stale — reconnect feed'}
            {feedUpdatedAt
              ? ` · ${new Date(feedUpdatedAt).toLocaleTimeString(language === 'id' ? 'id-ID' : 'en-US')}`
              : ''}
          </button>
        )}
        <span
          className={`hidden sm:inline-flex items-center gap-1 px-2 py-0.5 text-[10px] font-mono-num rounded border ${
            dataSource === 'binance_live' || dataSource === 'yahoo_live'
              ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-400'
              : 'bg-slate-100/90 dark:bg-slate-800/80 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
          }`}
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              protection.reasonCode === 'MARKET_CLOSED'
                ? 'bg-slate-400'
                : dataSource === 'binance_live' || dataSource === 'yahoo_live'
                  ? 'bg-emerald-500'
                  : 'bg-amber-500'
            }`}
          />
          {feedStale
            ? language === 'id'
              ? 'Basi/Terputus'
              : 'Stale/Disconnected'
            : sourceBadge}
          {feedUpdatedAt
            ? ` · ${new Date(feedUpdatedAt).toLocaleTimeString(language === 'id' ? 'id-ID' : 'en-US')}`
            : ''}
        </span>
      </div>

      {cleanCandles.length === 0 && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400 bg-white/85 dark:bg-[#0F1521]/85 z-20">
          {loadTimedOut ? (
            <>
              <span className="px-4 text-center">
                {language === 'id'
                  ? `Candle ${symbol} belum tersedia. Harga broker/feed belum menjawab.`
                  : `${symbol} candles are not available yet. The broker/feed has not responded.`}
              </span>
              <button
                type="button"
                onClick={() => {
                  setLoadTimedOut(false);
                  onReloadChart?.();
                }}
                className="px-3 py-1.5 rounded-lg border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400 font-medium"
              >
                {language === 'id' ? 'Muat ulang chart' : 'Reload chart'}
              </button>
            </>
          ) : (
            <>
              <div className="w-5 h-5 border-2 border-emerald-500 border-t-transparent rounded-full animate-spin" />
              <span>
                {language === 'id'
                  ? `Memuat chart live ${symbol}...`
                  : `Loading live ${symbol} chart...`}
              </span>
            </>
          )}
        </div>
      )}
    </div>
  );
};
