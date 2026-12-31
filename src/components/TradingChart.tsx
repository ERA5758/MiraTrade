import React, { useState } from 'react';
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
import { LightweightGridChart, type LightweightOverlayState } from './LightweightGridChart';

const QUICK_STUDIES: Array<{ id: string; label: string }> = [
  { id: 'STD;EMA', label: 'EMA' },
  { id: 'STD;RSI', label: 'RSI' },
  { id: 'STD;Bollinger_Bands', label: 'Bollinger' },
  { id: 'STD;MACD', label: 'MACD' },
  { id: 'STD;Average_True_Range', label: 'ATR' },
];

const LIGHTWEIGHT_TOGGLES: Array<{ key: keyof LightweightOverlayState; label: string }> = [
  { key: 'grid', label: 'Grid' },
  { key: 'ema20', label: 'EMA 20' },
  { key: 'ema50', label: 'EMA 50' },
  { key: 'bb', label: 'Bollinger' },
  { key: 'volume', label: 'Vol' },
  { key: 'sr', label: 'S/R' },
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
  dataSource?: string;
  onReloadChart?: () => void;
  feedStale?: boolean;
  feedUpdatedAt?: number;
  chartModeKey?: string;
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
  dataSource,
  onReloadChart,
  feedStale,
  feedUpdatedAt,
  chartModeKey,
}) => {
  // Default to Lightweight Charts — single source of truth 100% synced with the bot engine
  const [chartMode, setChartMode] = useState<'lightweight' | 'tradingview'>('lightweight');
  const [activeStudies, setActiveStudies] = useState<string[]>(['STD;EMA', 'STD;RSI']);
  const [overlays, setOverlays] = useState<LightweightOverlayState>({
    grid: true,
    ema20: true,
    ema50: false,
    bb: false,
    volume: true,
    sr: true,
  });

  const meta = getSymbolMeta(config.symbol, (currentBid + currentAsk) / 2 || undefined);

  const toggleStudy = (studyId: string) => {
    setActiveStudies((prev) =>
      prev.includes(studyId) ? prev.filter((s) => s !== studyId) : [...prev, studyId]
    );
  };

  const toggleOverlay = (key: keyof LightweightOverlayState) => {
    setOverlays((prev) => ({ ...prev, [key]: !prev[key] }));
  };

  const sourceLabel = dataSource?.startsWith('broker:')
    ? dataSource.slice('broker:'.length)
    : dataSource === 'binance_live'
      ? language === 'id' ? 'Feed umum Binance — bukan harga broker' : 'Binance general feed — not broker price'
      : dataSource === 'yahoo_live'
        ? language === 'id' ? 'Feed umum — bukan harga broker' : 'General feed — not broker price'
        : dataSource === 'fx_live'
          ? language === 'id' ? 'Feed umum FX — bukan harga broker' : 'FX general feed — not broker price'
          : language === 'id' ? 'Feed umum — bukan harga broker' : 'General feed — not broker price';
  const feedTime = feedUpdatedAt
    ? new Date(feedUpdatedAt).toLocaleTimeString(language === 'id' ? 'id-ID' : 'en-US')
    : '';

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
          {/* Lightweight Live Chart (Synced with Bot) vs TradingView Analysis Embed */}
          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setChartMode('lightweight')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'lightweight'
                  ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t(language, 'liveChartMode')}
            </button>
            <button
              type="button"
              onClick={() => setChartMode('tradingview')}
              className={`px-2.5 py-1 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                chartMode === 'tradingview'
                  ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              {t(language, 'tvAnalysisMode')}
            </button>
          </div>

          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            {(['M1', 'M5', 'M15', 'M30', 'H1', 'H4'] as Timeframe[]).map((tf) => (
              <button
                type="button"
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

      {/* Baris ringkas HP: sumber harga + Bid/Ask + jam, tanpa gulir.
          Di desktop keterangan ini sudah tampil di toolbar/sub-bar. */}
      <div className="sm:hidden flex flex-wrap items-center gap-x-2 gap-y-1 px-4 py-1.5 text-[11px] font-mono-num border-b border-slate-100 dark:border-slate-800/60">
        <span className={`inline-flex items-center gap-1 font-semibold ${feedStale ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
          <span className={`w-1.5 h-1.5 rounded-full ${feedStale ? 'bg-amber-500' : 'bg-emerald-500'}`} />
          {feedStale
            ? language === 'id' ? 'Basi/Terputus' : 'Stale/Disconnected'
            : 'Live'}
        </span>
        <span className="text-slate-700 dark:text-slate-200">{sourceLabel}</span>
        <span className="text-slate-500 dark:text-slate-400">
          Bid <strong className="text-emerald-600 dark:text-emerald-400">{currentBid.toFixed(meta.decimals)}</strong>
          {' / Ask '}
          <strong className="text-rose-600 dark:text-rose-400">{currentAsk.toFixed(meta.decimals)}</strong>
        </span>
        {feedTime && <span className="text-slate-500 dark:text-slate-400">· {feedTime}</span>}
        {feedStale && (
          <button
            type="button"
            onClick={() => onReloadChart?.()}
            className="px-2 py-0.5 rounded bg-amber-500/15 border border-amber-500/40 text-amber-700 dark:text-amber-400 font-semibold"
          >
            {language === 'id' ? 'Sambung ulang feed' : 'Reconnect feed'}
          </button>
        )}
      </div>

      {/* Sub-bar: Indicator Toggles + Live Grid Anchor/Range Summary */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-1.5 text-[11px] border-b border-slate-100 dark:border-slate-800/60">
        {chartMode === 'lightweight' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400 mr-1">
              {t(language, 'quickIndicators')}:
            </span>
            {LIGHTWEIGHT_TOGGLES.map((item) => {
              const active = overlays[item.key];
              return (
                <button
                  type="button"
                  key={item.key}
                  onClick={() => toggleOverlay(item.key)}
                  className={`px-2 py-0.5 rounded border font-mono-num transition-colors ${
                    active
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-400'
                      : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-slate-500 dark:text-slate-400 mr-1">
              {t(language, 'quickIndicators')}:
            </span>
            {QUICK_STUDIES.map((st) => {
              const active = activeStudies.includes(st.id);
              return (
                <button
                  type="button"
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
        )}

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono-num text-slate-500 dark:text-slate-400">
          {chartMode === 'lightweight' && (
            <span className={`hidden md:inline font-medium ${dataSource?.includes('live') || dataSource?.startsWith('broker:') ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
              {dataSource?.startsWith('broker:')
                ? dataSource.slice('broker:'.length)
                : dataSource?.includes('live')
                  ? t(language, 'botSyncedNote')
                  : language === 'id'
                    ? 'Data simulasi — harga perkiraan'
                    : 'Simulated data — estimated prices'}
            </span>
          )}
          <span>
            Anchor terkunci <span className="text-slate-800 dark:text-slate-200">{gridProjection.anchorPrice.toFixed(meta.decimals)}</span>
          </span>
          {(() => {
            const mid = (currentBid + currentAsk) / 2;
            const nearest = gridProjection.levels
              .filter((lvl) => lvl.status !== 'FILLED')
              .sort((a, b) => Math.abs(a.price - mid) - Math.abs(b.price - mid))[0];
            return nearest ? (
              <>
                <span className="text-slate-400 dark:text-slate-600">·</span>
                <span>
                  Level terdekat {nearest.side} {nearest.price.toFixed(meta.decimals)} (jarak $
                  {Math.abs(nearest.price - mid).toFixed(2)} ·{' '}
                  {Math.round(Math.abs(nearest.price - mid) / meta.pointSize).toLocaleString(
                    language === 'id' ? 'id-ID' : 'en-US'
                  )}{' '}
                  {language === 'id' ? 'poin' : 'points'})
                </span>
              </>
            ) : null;
          })()}
          <span className="text-slate-400 dark:text-slate-600">·</span>
          <span>
            Grid <span className="text-slate-800 dark:text-slate-200">{gridProjection.lowerBound.toFixed(meta.decimals)} – {gridProjection.upperBound.toFixed(meta.decimals)}</span>
          </span>
        </div>
      </div>

      {chartMode === 'lightweight' && candles.length >= 6 && (() => {
        const tail = candles.filter((c) => Number.isFinite(c.close)).slice(-60);
        if (tail.length < 6) return null;
        const resistance = Math.max(...tail.map((c) => c.high));
        const support = Math.min(...tail.map((c) => c.low));
        const last = tail[tail.length - 1];
        const lastWib = new Intl.DateTimeFormat(language === 'id' ? 'id-ID' : 'en-US', {
          timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short',
          hour: '2-digit', minute: '2-digit', hour12: false,
        }).format(new Date(last.time * 1000));
        return (
          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-4 py-1 text-[11px] font-mono-num border-b border-slate-100 dark:border-slate-800/60">
            <strong className="text-slate-800 dark:text-slate-100">{config.symbol} {timeframe}</strong>
            <span className="text-amber-600 dark:text-amber-400">{last.close.toFixed(meta.decimals)}</span>
            <span className="text-rose-500">R {resistance.toFixed(meta.decimals)}</span>
            <span className="text-emerald-600 dark:text-emerald-400">S {support.toFixed(meta.decimals)}</span>
            <span className="text-slate-500 dark:text-slate-400">
              {language === 'id'
                ? `candle terakhir ${lastWib} WIB · S/R dari ${tail.length} candle asli pair ini · ${sourceLabel} · bukan saran investasi`
                : `last candle ${lastWib} WIB · S/R from ${tail.length} real candles of this pair · ${sourceLabel} · not investment advice`}
            </span>
          </div>
        );
      })()}

      {/* Main Chart Viewport */}
      {chartMode === 'lightweight' ? (
        <LightweightGridChart
          symbol={config.symbol}
          timeframe={timeframe}
          candles={candles}
          gridProjection={gridProjection}
          openPositions={openPositions}
          protection={protection}
          theme={theme}
          language={language}
          currentBid={currentBid}
          currentAsk={currentAsk}
          overlays={overlays}
          dataSource={dataSource}
          onReloadChart={onReloadChart}
          feedStale={feedStale}
          feedUpdatedAt={feedUpdatedAt}
          chartModeKey={chartModeKey}
        />
      ) : (
        <TradingViewWidget
          symbol={config.symbol}
          timeframe={timeframe}
          theme={theme}
          language={language}
          studies={activeStudies}
        />
      )}
    </div>
  );
};
