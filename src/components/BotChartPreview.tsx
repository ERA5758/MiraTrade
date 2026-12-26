import React from 'react';
import {
  getSymbolMeta,
  resolveBotTimeframe,
  type BotConfig,
  type Candle,
  type CustomIndicatorRule,
  type IndicatorKind,
  type Language,
} from '../types/trading';
import { computeProjectedGridLevels } from '../engine/gridEngine';
import {
  buildChartAnnotation,
  latestScalpingSignal,
  prepareScalpingSeries,
  scalpingPreset,
} from '../engine/scalping';
import { ScannerAnnotatedChart } from './ScalpingScanner';
import {
  computeIndicatorSeries,
  evaluateConfirmationsAtBar,
  evaluateCustomEntryAtBar,
  formatConfirmationLabel,
  formatCustomRuleSummary,
  formatIndicatorLabel,
  normalizeConfirmations,
  prepareCustomSeries,
} from '../engine/indicators';

/**
 * Cuplikan chart di formulir bot: candle pair + timeframe bot yang sedang
 * dipilih, dari data candle yang sama dengan sinyal bot (bukan data
 * karangan). Bot GRID: garis level yang akan dipasang menurut
 * computeProjectedGridLevels (fungsi yang sama dengan proyeksi engine).
 * Bot CUSTOM: garis indikator aturan pengguna dari prepareCustomSeries
 * (perhitungan yang sama dengan sinyal), perpotongan terakhir ditandai;
 * osilator (RSI/MACD) digambar di panel kecil terpisah, bukan di skala
 * harga.
 */

const VISIBLE_CANDLES = 60;
const W = 640;
const PRICE_H = 210;
const OSC_H = 72;
const LABEL_GUTTER = 84;
const PAD_TOP = 10;
const PAD_BOTTOM = 8;

const COLOR_BUY = '#10b981';
const COLOR_SELL = '#f43f5e';
const COLOR_TP = '#22c55e';
const COLOR_SL = '#ef4444';
const COLOR_ANCHOR = '#94a3b8';
const COLOR_FAST = '#f59e0b';
const COLOR_SLOW = '#38bdf8';
const COLOR_CONF = ['#a78bfa', '#34d399', '#f472b6', '#facc15'];

function isOscillator(kind: IndicatorKind): boolean {
  return kind === 'RSI' || kind === 'MACD_LINE' || kind === 'MACD_SIGNAL';
}

interface PreviewLine {
  price: number;
  color: string;
  label: string;
  dashed?: boolean;
  width?: number;
}

export interface BotChartPreviewProps {
  config: BotConfig;
  candles: Candle[];
  language: Language;
  /** 'loading' = candle pair/TF ini belum termuat; 'error' = gagal dimuat. */
  loadState: 'loading' | 'ready' | 'error';
  onRetry: () => void;
}

export const BotChartPreview: React.FC<BotChartPreviewProps> = ({
  config,
  candles,
  language,
  loadState,
  onRetry,
}) => {
  const id = language === 'id';
  const botTimeframe = resolveBotTimeframe(config);
  const rule: CustomIndicatorRule | null =
    config.botType === 'CUSTOM' ? config.customRule ?? null : null;

  const model = React.useMemo(() => {
    const clean = candles.filter(
      (c) =>
        Number.isFinite(c.open) &&
        Number.isFinite(c.high) &&
        Number.isFinite(c.low) &&
        Number.isFinite(c.close) &&
        c.close > 0
    );
    if (clean.length < 5) return null;
    const visible = clean.slice(-VISIBLE_CANDLES);
    const offset = clean.length - visible.length;
    const lastClose = clean[clean.length - 1].close;
    const meta = getSymbolMeta(config.symbol, lastClose);

    const priceLines: PreviewLine[] = [];
    let gridNote: string | null = null;
    let fastSeries: number[] | null = null;
    let slowSeries: number[] | null = null;
    let fastOnPrice = false;
    let slowOnPrice = false;
    let cross: { index: number; side: 'BUY' | 'SELL'; value: number; onPrice: boolean } | null =
      null;
    // Garis indikator konfirmasi entry (Advanced/Pro) + keadaannya.
    const confLines: Array<{
      label: string;
      color: string;
      series: number[];
      onPrice: boolean;
      satisfied: boolean;
      appliesTo: string;
    }> = [];

    if (config.botType === 'GRID') {
      const valid =
        Number.isFinite(config.gridStepPoints) &&
        config.gridStepPoints > 0 &&
        Number.isFinite(config.gridLevels) &&
        config.gridLevels >= 1 &&
        Number.isFinite(config.takeProfitPoints) &&
        config.takeProfitPoints > 0;
      if (!valid) {
        gridNote = id
          ? 'Jarak grid/TP belum valid, jadi garis level tidak digambar.'
          : 'Grid/TP distance is not valid yet, so level lines are not drawn.';
      } else {
        const projection = computeProjectedGridLevels(config, lastClose, clean, []);
        priceLines.push({
          price: projection.anchorPrice,
          color: COLOR_ANCHOR,
          label: id ? 'Titik tengah' : 'Anchor',
          dashed: true,
        });
        for (const lvl of projection.levels) {
          priceLines.push({
            price: lvl.price,
            color: lvl.side === 'BUY' ? COLOR_BUY : COLOR_SELL,
            label: `${lvl.side === 'BUY' ? (id ? 'Beli' : 'Buy') : id ? 'Jual' : 'Sell'} ${lvl.level}`,
          });
        }
        // TP/SL digambar untuk level terdekat tiap sisi agar cuplikan
        // tetap terbaca; jaraknya sama untuk semua level.
        const nearestBuy = projection.levels.find((l) => l.side === 'BUY' && l.level === 1);
        const nearestSell = projection.levels.find((l) => l.side === 'SELL' && l.level === 1);
        if (nearestBuy) {
          priceLines.push({
            price: nearestBuy.takeProfitPrice,
            color: COLOR_TP,
            label: 'TP Beli 1',
            dashed: true,
          });
          if (nearestBuy.stopLossPrice > 0) {
            priceLines.push({
              price: nearestBuy.stopLossPrice,
              color: COLOR_SL,
              label: 'SL Beli 1',
              dashed: true,
            });
          }
        }
        if (nearestSell) {
          priceLines.push({
            price: nearestSell.takeProfitPrice,
            color: COLOR_TP,
            label: 'TP Jual 1',
            dashed: true,
          });
          if (nearestSell.stopLossPrice > 0) {
            priceLines.push({
              price: nearestSell.stopLossPrice,
              color: COLOR_SL,
              label: 'SL Jual 1',
              dashed: true,
            });
          }
        }
        const stepPoints = Math.round(projection.effectiveStepPrice / meta.pointSize);
        gridNote = id
          ? `Jarak antar level pada gambar: ${stepPoints.toLocaleString('id-ID')} poin. Titik tengah bisa bergeser sedikit mengikuti harga saat bot diaktifkan.`
          : `Level spacing in this preview: ${stepPoints.toLocaleString('en-US')} points. The anchor may shift slightly with price when the bot starts.`;
      }
    } else if (rule) {
      const closes = clean.map((c) => c.close);
      const series = prepareCustomSeries(closes, rule);
      fastSeries = series.fast.slice(offset);
      slowSeries = series.slow.slice(offset);
      fastOnPrice = !isOscillator(rule.fastIndicator);
      const slowKind: IndicatorKind =
        rule.fastIndicator === 'MACD_LINE' ? 'MACD_SIGNAL' : rule.slowIndicator;
      slowOnPrice = !isOscillator(slowKind);
      const confirmations = normalizeConfirmations(rule.confirmations);
      const confStates = evaluateConfirmationsAtBar(
        closes,
        confirmations,
        clean.length - 2
      );
      confirmations.forEach((conf, ci) => {
        const left = computeIndicatorSeries(closes, conf.indicator, conf.period);
        confLines.push({
          label: formatConfirmationLabel(conf),
          color: COLOR_CONF[ci % COLOR_CONF.length],
          series: left.slice(offset),
          onPrice: !isOscillator(conf.indicator),
          satisfied: confStates[ci]?.satisfied ?? false,
          appliesTo: conf.appliesTo,
        });
        if (conf.compareKind === 'INDICATOR') {
          const right = computeIndicatorSeries(
            closes,
            conf.compareIndicator,
            conf.comparePeriod
          );
          confLines.push({
            label: formatIndicatorLabel(conf.compareIndicator, conf.comparePeriod),
            color: COLOR_CONF[ci % COLOR_CONF.length],
            series: right.slice(offset),
            onPrice: !isOscillator(conf.compareIndicator),
            satisfied: confStates[ci]?.satisfied ?? false,
            appliesTo: conf.appliesTo,
          });
        }
      });
      // Perpotongan terakhir yang terlihat, dinilai dengan fungsi sinyal
      // yang sama (candle tertutup), bukan perkiraan gambar.
      for (let i = clean.length - 2; i >= Math.max(2, offset); i--) {
        const side = evaluateCustomEntryAtBar(closes, series, i, rule);
        if (side) {
          cross = {
            index: i - offset,
            side,
            value: series.fast[i],
            onPrice: fastOnPrice,
          };
          break;
        }
      }
    }

    // Skala harga mencakup candle terlihat + garis level + indikator harga.
    let min = Math.min(...visible.map((c) => c.low));
    let max = Math.max(...visible.map((c) => c.high));
    for (const line of priceLines) {
      min = Math.min(min, line.price);
      max = Math.max(max, line.price);
    }
    const includeSeries = (s: number[] | null, onPrice: boolean) => {
      if (!s || !onPrice) return;
      for (const v of s) {
        if (Number.isFinite(v) && v > 0) {
          min = Math.min(min, v);
          max = Math.max(max, v);
        }
      }
    };
    includeSeries(fastSeries, fastOnPrice);
    includeSeries(slowSeries, slowOnPrice);
    for (const cl of confLines) includeSeries(cl.series, cl.onPrice);
    if (!(max > min)) {
      max = min + Math.abs(min) * 0.001 + meta.pointSize;
    }
    const pad = (max - min) * 0.06;
    min -= pad;
    max += pad;

    const hasOscillator = Boolean(
      rule &&
        ((!fastOnPrice || !slowOnPrice) && (fastSeries || slowSeries) ||
          confLines.some((cl) => !cl.onPrice))
    );
    let oscMin = 0;
    let oscMax = 100;
    if (hasOscillator && rule) {
      const hasRsiOsc =
        rule.fastIndicator === 'RSI' ||
        confLines.some((cl) => !cl.onPrice && cl.label.startsWith('RSI'));
      if (hasRsiOsc) {
        oscMin = 0;
        oscMax = 100;
      } else {
        const vals = [
          ...(fastOnPrice ? [] : fastSeries ?? []),
          ...(slowOnPrice ? [] : slowSeries ?? []),
          ...confLines.filter((cl) => !cl.onPrice).flatMap((cl) => cl.series),
        ].filter((v) => Number.isFinite(v));
        oscMin = Math.min(0, ...vals);
        oscMax = Math.max(0, ...vals);
        if (!(oscMax > oscMin)) oscMax = oscMin + 1;
        const oPad = (oscMax - oscMin) * 0.1;
        oscMin -= oPad;
        oscMax += oPad;
      }
    }

    return {
      visible,
      lastClose,
      decimals: meta.decimals,
      priceLines,
      gridNote,
      fastSeries,
      slowSeries,
      fastOnPrice,
      slowOnPrice,
      cross,
      confLines,
      min,
      max,
      hasOscillator,
      oscMin,
      oscMax,
    };
    // config diringkas ke field yang memengaruhi gambar
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    candles,
    config.botType,
    config.symbol,
    config.direction,
    config.dynamicGridEnabled,
    config.gridLevels,
    config.gridStepPoints,
    config.takeProfitPoints,
    config.stopLossPoints,
    config.baseVolumeLot,
    config.orderPerLevelLot,
    rule?.fastIndicator,
    rule?.fastPeriod,
    rule?.slowIndicator,
    rule?.slowPeriod,
    rule?.crossDirection,
    rule?.rsiOversold,
    rule?.rsiOverbought,
    JSON.stringify(rule?.confirmations ?? []),
    id,
  ]);

  const title = id
    ? `Cuplikan chart ${config.symbol} · ${botTimeframe}`
    : `Chart preview ${config.symbol} · ${botTimeframe}`;

  if (config.botType === 'SCALPING') {
    const preset = scalpingPreset(config.scalpingStrategyId);
    const clean = candles.filter((c) => c && c.close > 0);
    if (clean.length < 40) {
      return (
        <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-[#0B0F17] p-3">
          <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">{title}</p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1">
            {loadState === 'error'
              ? id ? 'Data candle gagal dimuat.' : 'Failed to load candles.'
              : id ? 'Memuat candle untuk pratinjau EA…' : 'Loading candles for EA preview…'}
          </p>
          {loadState === 'error' && (
            <button type="button" onClick={onRetry} className="mt-2 rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] dark:border-slate-700">
              {id ? 'Muat ulang' : 'Reload'}
            </button>
          )}
        </div>
      );
    }
    const snapshot = clean.slice(-80);
    const snapshotStart = clean.length - snapshot.length;
    const fullAnnotation = buildChartAnnotation(preset.id, clean);
    const annotation = {
      ...fullAnnotation,
      trendline: fullAnnotation.trendline
        ? {
            ...fullAnnotation.trendline,
            x1: Math.max(0, fullAnnotation.trendline.x1 - snapshotStart),
            x2: Math.max(0, fullAnnotation.trendline.x2 - snapshotStart),
          }
        : null,
      pattern: fullAnnotation.pattern
        ? {
            ...fullAnnotation.pattern,
            points: fullAnnotation.pattern.points
              .map((pt) => ({ x: pt.x - snapshotStart, y: pt.y }))
              .filter((pt) => pt.x >= 0),
          }
        : null,
      indicatorSeries: fullAnnotation.indicatorSeries.map((series) => ({
        ...series,
        values: series.values.slice(snapshotStart),
      })),
    };
    if (annotation.pattern && annotation.pattern.points.length < 2) annotation.pattern = null;
    const signal = latestScalpingSignal(preset.id, clean);
    const prep = prepareScalpingSeries(clean);
    const atr = prep.atr[clean.length - 2] || Math.abs(clean[clean.length - 1].close) * 0.001;
    const side = signal?.side || 'BUY';
    const entry = clean[clean.length - 1].close;
    const slDistance = signal?.stopLossDistance || atr * preset.slAtrMult;
    const tpDistance = signal?.takeProfitDistance || slDistance * preset.tpR;
    return (
      <div className="overflow-hidden rounded-lg border border-amber-500/30 bg-[#0B0F17] p-2">
        <div className="flex items-center justify-between gap-2 px-1 pb-2">
          <p className="text-[11px] font-semibold text-amber-300">{title}</p>
          <p className="truncate text-[10px] text-slate-400">{preset.name} · {preset.indicatorLabel}</p>
        </div>
        <ScannerAnnotatedChart
          candles={snapshot}
          annotation={annotation}
          side={side}
          entryPrice={entry}
          stopLoss={side === 'BUY' ? entry - slDistance : entry + slDistance}
          takeProfit={side === 'BUY' ? entry + tpDistance : entry - tpDistance}
          symbol={config.symbol}
          timeframe={botTimeframe}
          executionMode="demo"
        />
        <p className="px-1 pt-2 text-[10px] leading-snug text-slate-400">
          {signal
            ? id
              ? `Sinyal ${signal.side} pada candle tertutup terakhir: ${signal.reason}`
              : `${signal.side} signal on the last closed candle: ${signal.reason}`
            : id
              ? 'Belum ada sinyal EA pada candle tertutup terakhir. Garis Entry/SL/TP di atas hanya pratinjau hipotetis dari harga terakhir dan ATR, bukan sinyal aktif.'
              : 'No EA signal on the last closed candle yet. Entry/SL/TP above are only a hypothetical preview from the last price and ATR, not an active signal.'}
        </p>
      </div>
    );
  }

  let body: React.ReactNode;
  if (!model) {
    body = (
      <div className="flex h-[150px] flex-col items-center justify-center gap-2 px-4 text-center">
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          {loadState === 'error'
            ? id
              ? `Data candle ${config.symbol} ${botTimeframe} gagal dimuat.`
              : `Failed to load ${config.symbol} ${botTimeframe} candles.`
            : id
              ? `Memuat candle ${config.symbol} ${botTimeframe}…`
              : `Loading ${config.symbol} ${botTimeframe} candles…`}
        </p>
        {loadState === 'error' && (
          <button
            type="button"
            onClick={onRetry}
            className="rounded-lg border border-slate-200 px-3 py-1.5 text-[11px] font-medium text-slate-700 transition-colors hover:bg-slate-100 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            {id ? 'Muat ulang' : 'Reload'}
          </button>
        )}
      </div>
    );
  } else {
    const plotW = W - LABEL_GUTTER;
    const n = model.visible.length;
    const stepX = plotW / n;
    const candleW = Math.max(2, Math.min(10, stepX * 0.62));
    const x = (i: number) => stepX * (i + 0.5);
    const yPrice = (p: number) =>
      PAD_TOP + ((model.max - p) / (model.max - model.min)) * (PRICE_H - PAD_TOP - PAD_BOTTOM);
    const oscTop = PRICE_H + 6;
    const yOsc = (v: number) =>
      oscTop + ((model.oscMax - v) / (model.oscMax - model.oscMin)) * (OSC_H - 14);
    const totalH = model.hasOscillator ? PRICE_H + OSC_H + 6 : PRICE_H;
    const fmt = (p: number) => p.toFixed(model.decimals);

    const seriesPath = (s: number[] | null, y: (v: number) => number) => {
      if (!s) return '';
      return s
        .map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)
        .join(' ');
    };

    body = (
      <svg
        viewBox={`0 0 ${W} ${totalH}`}
        className="block h-auto w-full"
        role="img"
        aria-label={title}
      >
        {/* candle */}
        {model.visible.map((c, i) => {
          const up = c.close >= c.open;
          const color = up ? '#10b981' : '#f43f5e';
          const top = yPrice(Math.max(c.open, c.close));
          const bottom = yPrice(Math.min(c.open, c.close));
          return (
            <g key={`${c.time}-${i}`}>
              <line
                x1={x(i)}
                x2={x(i)}
                y1={yPrice(c.high)}
                y2={yPrice(c.low)}
                stroke={color}
                strokeWidth={1}
              />
              <rect
                x={x(i) - candleW / 2}
                y={top}
                width={candleW}
                height={Math.max(1, bottom - top)}
                fill={color}
              />
            </g>
          );
        })}

        {/* garis level grid + TP/SL */}
        {model.priceLines.map((line, i) => (
          <g key={`${line.label}-${i}`}>
            <line
              x1={0}
              x2={plotW}
              y1={yPrice(line.price)}
              y2={yPrice(line.price)}
              stroke={line.color}
              strokeWidth={line.width ?? 1.2}
              strokeDasharray={line.dashed ? '5 4' : undefined}
              opacity={0.9}
            />
            <text
              x={plotW + 4}
              y={yPrice(line.price) + 3}
              fontSize={10}
              fill={line.color}
              fontFamily="monospace"
            >
              {line.label} {fmt(line.price)}
            </text>
          </g>
        ))}

        {/* indikator sebidang harga */}
        {model.fastOnPrice && model.fastSeries && (
          <path
            d={seriesPath(model.fastSeries, yPrice)}
            fill="none"
            stroke={COLOR_FAST}
            strokeWidth={1.8}
          />
        )}
        {model.slowOnPrice && model.slowSeries && (
          <path
            d={seriesPath(model.slowSeries, yPrice)}
            fill="none"
            stroke={COLOR_SLOW}
            strokeWidth={1.8}
          />
        )}

        {/* garis indikator konfirmasi entry */}
        {model.confLines
          .filter((cl) => cl.onPrice)
          .map((cl, i) => (
            <path
              key={`conf-price-${i}`}
              d={seriesPath(cl.series, yPrice)}
              fill="none"
              stroke={cl.color}
              strokeWidth={1.4}
              strokeDasharray="6 3"
              opacity={0.95}
            />
          ))}

        {/* panel osilator terpisah (RSI/MACD) */}
        {model.hasOscillator && rule && (
          <g>
            <line x1={0} x2={plotW} y1={oscTop} y2={oscTop} stroke="#64748b" strokeWidth={0.6} opacity={0.5} />
            {rule.fastIndicator === 'RSI' && (
              <>
                {[rule.rsiOverbought, rule.rsiOversold].map((v) => (
                  <g key={v}>
                    <line
                      x1={0}
                      x2={plotW}
                      y1={yOsc(v)}
                      y2={yOsc(v)}
                      stroke="#94a3b8"
                      strokeWidth={0.8}
                      strokeDasharray="4 4"
                    />
                    <text x={plotW + 4} y={yOsc(v) + 3} fontSize={10} fill="#94a3b8" fontFamily="monospace">
                      {v}
                    </text>
                  </g>
                ))}
              </>
            )}
            {rule.fastIndicator !== 'RSI' && (
              <line
                x1={0}
                x2={plotW}
                y1={yOsc(0)}
                y2={yOsc(0)}
                stroke="#94a3b8"
                strokeWidth={0.8}
                strokeDasharray="4 4"
              />
            )}
            {!model.fastOnPrice && model.fastSeries && (
              <path
                d={seriesPath(model.fastSeries, yOsc)}
                fill="none"
                stroke={COLOR_FAST}
                strokeWidth={1.8}
              />
            )}
            {!model.slowOnPrice && model.slowSeries && (
              <path
                d={seriesPath(model.slowSeries, yOsc)}
                fill="none"
                stroke={COLOR_SLOW}
                strokeWidth={1.8}
              />
            )}
            {model.confLines
              .filter((cl) => !cl.onPrice)
              .map((cl, i) => (
                <path
                  key={`conf-osc-${i}`}
                  d={seriesPath(cl.series, yOsc)}
                  fill="none"
                  stroke={cl.color}
                  strokeWidth={1.4}
                  strokeDasharray="6 3"
                  opacity={0.95}
                />
              ))}
            <text x={2} y={oscTop + 11} fontSize={10} fill="#94a3b8">
              {rule.fastIndicator === 'RSI' ? `RSI(${rule.fastPeriod})` : 'MACD'}
            </text>
          </g>
        )}

        {/* tanda perpotongan terakhir */}
        {model.cross && (
          <g>
            <circle
              cx={x(model.cross.index)}
              cy={model.cross.onPrice ? yPrice(model.cross.value) : yOsc(model.cross.value)}
              r={5}
              fill="none"
              stroke={model.cross.side === 'BUY' ? COLOR_BUY : COLOR_SELL}
              strokeWidth={2}
            />
            <text
              x={Math.min(x(model.cross.index) + 8, plotW - 86)}
              y={(model.cross.onPrice ? yPrice(model.cross.value) : yOsc(model.cross.value)) - 8}
              fontSize={10}
              fontWeight={700}
              fill={model.cross.side === 'BUY' ? COLOR_BUY : COLOR_SELL}
            >
              {model.cross.side === 'BUY'
                ? id
                  ? 'Perpotongan beli'
                  : 'Buy cross'
                : id
                  ? 'Perpotongan jual'
                  : 'Sell cross'}
            </text>
          </g>
        )}

        {/* harga terakhir */}
        <text
          x={plotW + 4}
          y={Math.max(10, Math.min(PRICE_H - 4, yPrice(model.lastClose) + 3))}
          fontSize={10}
          fontWeight={700}
          fill="#e2e8f0"
          fontFamily="monospace"
        >
          {fmt(model.lastClose)}
        </text>
      </svg>
    );
  }

  const explanation =
    config.botType === 'GRID'
      ? id
        ? 'Garis hijau = level beli, garis merah muda = level jual yang akan dipasang dari titik tengah. Garis putus-putus TP/SL menunjukkan target untung dan batas rugi level terdekat; jaraknya sama untuk semua level.'
        : 'Green lines are buy levels and pink lines are sell levels placed from the anchor. Dashed TP/SL lines show the nearest level profit target and loss limit; the distance is the same for every level.'
      : rule
        ? id
          ? `Garis oranye = ${formatIndicatorLabel(rule.fastIndicator, rule.fastPeriod)}, garis biru = ${
              rule.fastIndicator === 'MACD_LINE'
                ? 'Signal(9)'
                : formatIndicatorLabel(rule.slowIndicator, rule.slowPeriod)
            }. Lingkaran menandai perpotongan terakhir yang dibaca bot pada candle ${botTimeframe} tertutup.${
              model?.hasOscillator
                ? ' Indikator ini osilator, jadi digambar di panel kecil bawah, bukan di skala harga.'
                : ''
            }`
          : `Orange line = ${formatIndicatorLabel(rule.fastIndicator, rule.fastPeriod)}, blue line = ${
              rule.fastIndicator === 'MACD_LINE'
                ? 'Signal(9)'
                : formatIndicatorLabel(rule.slowIndicator, rule.slowPeriod)
            }. The circle marks the latest crossover the bot reads on a closed ${botTimeframe} candle.${
              model?.hasOscillator
                ? ' This indicator is an oscillator, so it is drawn in the small lower panel, not on the price scale.'
                : ''
            }`
        : '';
  const confExplanation =
    model && model.confLines.length > 0
      ? (() => {
          const seen = new Set<string>();
          const parts: string[] = [];
          for (const cl of model.confLines) {
            if (seen.has(cl.label)) continue;
            seen.add(cl.label);
            if (!cl.label.includes('>') && !cl.label.includes('<')) continue;
            parts.push(
              id
                ? `Konfirmasi ${cl.label}: ${cl.satisfied ? 'terpenuhi' : 'belum terpenuhi'} pada candle tertutup terakhir.`
                : `Confirmation ${cl.label}: ${cl.satisfied ? 'met' : 'not met'} on the last closed candle.`
            );
          }
          return parts.length
            ? ` ${id ? 'Garis putus-putus berwarna adalah indikator konfirmasi.' : 'Colored dashed lines are confirmation indicators.'} ${parts.join(' ')}`
            : '';
        })()
      : '';

  return (
    <div className="overflow-hidden rounded-lg border border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-[#0B0F17]">
      <div className="flex items-center justify-between gap-2 px-3 pt-2">
        <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">{title}</p>
        <p className="truncate text-[10px] text-slate-500 dark:text-slate-400">
          {config.botType === 'CUSTOM' && rule
            ? formatCustomRuleSummary(rule)
            : config.botType === 'GRID'
              ? id
                ? `Grid ${config.gridLevels} level`
                : `Grid ${config.gridLevels} levels`
              : ''}
        </p>
      </div>
      {body}
      <p className="px-3 pb-2.5 text-[10px] leading-snug text-slate-500 dark:text-slate-400">
        {explanation}
        {confExplanation}
        {model?.gridNote ? ` ${model.gridNote}` : ''}
      </p>
    </div>
  );
};
