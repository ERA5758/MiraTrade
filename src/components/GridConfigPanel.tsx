import React from 'react';
import {
  Play,
  Square,
  Save,
  ShieldAlert,
  OctagonX,
  Plus,
  SlidersHorizontal,
  X,
  Activity,
} from 'lucide-react';
import {
  DEFAULT_CUSTOM_RULE,
  getSymbolMeta,
  PLAN_QUOTAS,
  SYMBOL_CATALOG,
  type ActiveBot,
  type BotConfig,
  type BotType,
  type Candle,
  type ClosedTrade,
  type CustomCrossDirection,
  type CustomIndicatorRule,
  type IndicatorKind,
  type Language,
  type OpenPosition,
  type PlanId,
  type ProtectionStatus,
  type StrategyMode,
  type SymbolCode,
  type TradeDirection,
} from '../types/trading';
import { analyzeMarketForEntry, getPresetOverrides } from '../engine/gridEngine';
import {
  formatCustomRuleSummary,
  formatIndicatorLabel,
  getLatestCustomIndicatorState,
} from '../engine/indicators';
import { t } from '../i18n/translations';

interface GridConfigPanelProps {
  draftConfig: BotConfig;
  onChangeDraft: (next: BotConfig) => void;
  activeBots: ActiveBot[];
  showCreator: boolean;
  onOpenCreator: () => void;
  onCloseCreator: () => void;
  expandedBotId: string | null;
  onExpandBot: (botId: string | null) => void;
  onLaunchDraftBot: () => void;
  onUpdateActiveBotConfig: (botId: string, next: BotConfig) => void;
  onStopBot: (botId: string) => void;
  onSaveToCloud: (cfg: BotConfig) => void;
  onKillSwitch: () => void;
  savingCloud: boolean;
  protection: ProtectionStatus;
  planId: PlanId;
  onOpenPlans: () => void;
  language: Language;
  openPositions: OpenPosition[];
  closedTrades: ClosedTrade[];
  candles: Candle[];
}

interface ConfigFieldsProps {
  config: BotConfig;
  onChange: (next: BotConfig) => void;
  language: Language;
  candles: Candle[];
}

const FAST_INDICATORS: Array<{ kind: IndicatorKind; label: string }> = [
  { kind: 'EMA', label: 'EMA' },
  { kind: 'SMA', label: 'SMA' },
  { kind: 'PRICE', label: 'Harga (Close)' },
  { kind: 'MACD_LINE', label: 'MACD Line (12,26)' },
  { kind: 'RSI', label: 'RSI' },
  { kind: 'BB_MIDDLE', label: 'Bollinger Mid' },
  { kind: 'BB_UPPER', label: 'Bollinger Upper' },
  { kind: 'BB_LOWER', label: 'Bollinger Lower' },
];

const SLOW_INDICATORS: Array<{ kind: IndicatorKind; label: string }> = [
  { kind: 'EMA', label: 'EMA' },
  { kind: 'SMA', label: 'SMA' },
  { kind: 'PRICE', label: 'Harga (Close)' },
  { kind: 'BB_MIDDLE', label: 'Bollinger Mid' },
  { kind: 'BB_UPPER', label: 'Bollinger Upper' },
  { kind: 'BB_LOWER', label: 'Bollinger Lower' },
];

const ConfigFields: React.FC<ConfigFieldsProps> = ({ config, onChange, language, candles }) => {
  const customRule: CustomIndicatorRule = config.customRule || DEFAULT_CUSTOM_RULE;

  const updateField = <K extends keyof BotConfig>(key: K, value: BotConfig[K]) => {
    onChange({
      ...config,
      [key]: value,
      strategyMode: key === 'strategyMode' ? (value as StrategyMode) : 'CUSTOM',
    });
  };

  const updateBotType = (nextType: BotType) => {
    if (nextType === 'CUSTOM') {
      const rule = config.customRule || DEFAULT_CUSTOM_RULE;
      onChange({
        ...config,
        botType: 'CUSTOM',
        strategyMode: 'CUSTOM',
        customRule: rule,
        name: `${config.symbol} ${formatCustomRuleSummary(rule)}`,
      });
    } else {
      onChange({
        ...config,
        botType: 'GRID',
        name: `${config.symbol} Grid`,
      });
    }
  };

  const updateCustomRule = (patch: Partial<CustomIndicatorRule>) => {
    const nextRule: CustomIndicatorRule = { ...customRule, ...patch };
    if (nextRule.fastIndicator === 'MACD_LINE') {
      nextRule.slowIndicator = 'MACD_SIGNAL';
      nextRule.slowPeriod = 9;
    } else if (nextRule.fastIndicator === 'RSI') {
      nextRule.slowIndicator = 'RSI';
    } else if (nextRule.slowIndicator === 'MACD_SIGNAL' || nextRule.slowIndicator === 'RSI') {
      nextRule.slowIndicator = 'EMA';
      nextRule.slowPeriod = 21;
    }
    onChange({
      ...config,
      botType: 'CUSTOM',
      strategyMode: 'CUSTOM',
      customRule: nextRule,
      name: `${config.symbol} ${formatCustomRuleSummary(nextRule)}`,
    });
  };

  const applyStrategyPreset = (mode: StrategyMode) => {
    if (mode === 'CUSTOM') {
      onChange({ ...config, strategyMode: 'CUSTOM' });
      return;
    }
    const overrides = getPresetOverrides(mode, config.symbol);
    onChange({ ...config, ...overrides, strategyMode: mode });
  };

  const handleSymbolChange = (sym: SymbolCode) => {
    const meta = getSymbolMeta(sym);
    const defaultStep = Math.max(20, Math.round((meta.basePrice * 0.00095) / meta.pointSize));
    onChange({
      ...config,
      symbol: sym,
      gridStepPoints: sym === 'XAUUSD' ? 250 : defaultStep,
      takeProfitPoints: sym === 'XAUUSD' ? 320 : Math.round(defaultStep * 1.3),
      stopLossPoints: sym === 'XAUUSD' ? 500 : Math.round(defaultStep * 2),
      maxSpreadPoints: Math.max(25, Math.round(meta.typicalSpreadPoints * 2.5)),
    });
  };

  const latestClose = candles[candles.length - 1]?.close;
  const activeMeta = getSymbolMeta(config.symbol, latestClose);
  const tpOffsetPrice = (config.takeProfitPoints * activeMeta.pointSize).toFixed(activeMeta.decimals);
  const slOffsetPrice = ((config.stopLossPoints || 0) * activeMeta.pointSize).toFixed(activeMeta.decimals);
  const liveSignal =
    config.botType === 'CUSTOM'
      ? getLatestCustomIndicatorState(candles, customRule, activeMeta.decimals)
      : null;
  const gridAnalysis =
    config.botType === 'GRID'
      ? analyzeMarketForEntry(config, candles, latestClose ?? activeMeta.basePrice)
      : null;

  const inputBase =
    'w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 text-xs font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-500/40';

  return (
    <div className="p-4 space-y-5 overflow-y-auto max-h-[calc(100vh-240px)]">
      {/* SECTION 1: PENGATURAN UTAMA */}
      <section className="space-y-3">
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              {t(language, 'typeLabel')}
            </label>
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              {(['GRID', 'CUSTOM'] as BotType[]).map((bt) => (
                <button
                  key={bt}
                  type="button"
                  onClick={() => updateBotType(bt)}
                  className={`py-1 px-2 rounded-md text-[11px] font-mono-num font-semibold transition-colors ${
                    config.botType === bt
                      ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {bt === 'GRID' ? t(language, 'botTypeGrid') : t(language, 'botTypeCustom')}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              {t(language, 'symbolLabel')}
            </label>
            <select
              value={config.symbol}
              onChange={(e) => handleSymbolChange(e.target.value as SymbolCode)}
              className={inputBase}
            >
              {Object.values(SYMBOL_CATALOG).map((m) => (
                <option key={m.symbol} value={m.symbol}>
                  {m.symbol} ({m.assetClass})
                </option>
              ))}
            </select>
          </div>
        </div>

        {config.botType === 'GRID' ? (
          <>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                {t(language, 'directionLabel')}
              </label>
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                {(
                  [
                    ['REVERSAL', t(language, 'dirReversal')],
                    ['TREND', t(language, 'dirTrend')],
                    ['NEUTRAL', t(language, 'dirNeutral')],
                  ] as Array<[TradeDirection, string]>
                ).map(([dir, label]) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => updateField('direction', dir)}
                    className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap truncate ${
                      config.direction === dir
                        ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'tradeVolumeLabel')} (lot)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="10"
                  value={config.baseVolumeLot}
                  onChange={(e) =>
                    updateField('baseVolumeLot', Math.max(0.01, Number(e.target.value) || 0.01))
                  }
                  className={inputBase}
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'strategyLabel')}
                </label>
                <select
                  value={config.strategyMode}
                  onChange={(e) => applyStrategyPreset(e.target.value as StrategyMode)}
                  className={inputBase}
                >
                  <option value="CUSTOM">{t(language, 'stratCustom')}</option>
                  <option value="CONSERVATIVE">{t(language, 'stratConservative')}</option>
                  <option value="OPTIMAL">{t(language, 'stratOptimal')}</option>
                  <option value="AGGRESSIVE">{t(language, 'stratAggressive')}</option>
                </select>
              </div>
            </div>

            {gridAnalysis && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                    <Activity className="w-3.5 h-3.5 text-emerald-500" />
                    <span>{t(language, 'botAnalysisTitle')}</span>
                  </span>
                  <span
                    className={`font-mono-num font-semibold ${
                      gridAnalysis.signal === 'BUY'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : gridAnalysis.signal === 'SELL'
                          ? 'text-rose-500'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {gridAnalysis.signal
                      ? `${t(language, 'botAnalysisReady')} (${gridAnalysis.signal})`
                      : t(language, 'botAnalysisScanning')}
                  </span>
                </div>
                <div className="flex items-center justify-between text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                  <span>
                    RSI {gridAnalysis.rsi.toFixed(1)} · {gridAnalysis.regime}
                  </span>
                  <span>
                    {t(language, 'botAnalysisScoreLabel')}: {gridAnalysis.score}/
                    {gridAnalysis.minRequiredScore}
                  </span>
                </div>
                <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                  {language === 'id' ? gridAnalysis.reasonId : gridAnalysis.reasonEn}
                </p>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-3">
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                {t(language, 'botNameLabel')}
              </label>
              <input
                type="text"
                value={config.name}
                maxLength={60}
                onChange={(e) => onChange({ ...config, name: e.target.value })}
                className={inputBase}
              />
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'tradeVolumeLabel')} (lot)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="10"
                  value={config.baseVolumeLot}
                  onChange={(e) =>
                    updateField('baseVolumeLot', Math.max(0.01, Number(e.target.value) || 0.01))
                  }
                  className={inputBase}
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'maxOpenPosLabel')}
                </label>
                <input
                  type="number"
                  min="1"
                  max="5"
                  step="1"
                  value={customRule.maxPositions}
                  onChange={(e) =>
                    updateCustomRule({
                      maxPositions: Math.max(1, Math.min(5, Math.round(Number(e.target.value) || 1))),
                    })
                  }
                  className={inputBase}
                />
              </div>
            </div>
          </div>
        )}
      </section>

      <hr className="border-slate-200 dark:border-slate-800" />

      {/* SECTION 2: PENGATURAN GRID ATAU CUSTOM INDIKATOR + TP/SL */}
      <section className="space-y-3">
        {config.botType === 'GRID' ? (
          <>
            <div className="flex items-center justify-between">
              <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
                {t(language, 'gridSettings')}
              </h3>
              <button
                type="button"
                onClick={() => updateField('dynamicGridEnabled', !config.dynamicGridEnabled)}
                className="flex items-center gap-2 text-xs font-medium"
              >
                <span className="text-slate-600 dark:text-slate-400">
                  {t(language, 'dynamicGridLabel')}
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                    config.dynamicGridEnabled
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {config.dynamicGridEnabled ? t(language, 'enabledLabel') : t(language, 'disabledLabel')}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'gridLevelsLabel')} ({t(language, 'levelsUnit')})
                </label>
                <input
                  type="number"
                  min="1"
                  max="15"
                  step="1"
                  value={config.gridLevels}
                  onChange={(e) =>
                    updateField('gridLevels', Math.max(1, Math.min(15, Math.round(Number(e.target.value) || 1))))
                  }
                  className={inputBase}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'orderPerLevelLabel')} (lot)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="10"
                  value={config.orderPerLevelLot}
                  onChange={(e) =>
                    updateField('orderPerLevelLot', Math.max(0.01, Number(e.target.value) || 0.01))
                  }
                  className={inputBase}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1 truncate">
                  {t(language, 'gridStepLabel')} ({t(language, 'points')})
                </label>
                <input
                  type="number"
                  min="5"
                  max="50000"
                  value={config.gridStepPoints}
                  onChange={(e) =>
                    updateField('gridStepPoints', Math.max(5, Number(e.target.value) || 50))
                  }
                  className={inputBase}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1 truncate">
                  {t(language, 'slEquityLabel')}
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="50"
                  value={config.stopLossPercent}
                  onChange={(e) =>
                    updateField('stopLossPercent', Math.max(1, Number(e.target.value) || 5))
                  }
                  className={inputBase}
                />
              </div>
            </div>
          </>
        ) : (
          <div className="space-y-3">
            <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
              {t(language, 'customRuleBuilderTitle')}
            </h3>

            {/* 1-Click Quick Indicator Crossover Templates */}
            <div className="space-y-1.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {t(language, 'customPresetsLabel')}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  {
                    label: 'EMA 9 × EMA 21',
                    patch: {
                      fastIndicator: 'EMA' as IndicatorKind,
                      fastPeriod: 9,
                      slowIndicator: 'EMA' as IndicatorKind,
                      slowPeriod: 21,
                    },
                  },
                  {
                    label: 'SMA 20 × SMA 50',
                    patch: {
                      fastIndicator: 'SMA' as IndicatorKind,
                      fastPeriod: 20,
                      slowIndicator: 'SMA' as IndicatorKind,
                      slowPeriod: 50,
                    },
                  },
                  {
                    label: 'Harga × EMA 50',
                    patch: {
                      fastIndicator: 'PRICE' as IndicatorKind,
                      fastPeriod: 1,
                      slowIndicator: 'EMA' as IndicatorKind,
                      slowPeriod: 50,
                    },
                  },
                  {
                    label: 'MACD × Signal',
                    patch: {
                      fastIndicator: 'MACD_LINE' as IndicatorKind,
                      fastPeriod: 12,
                      slowIndicator: 'MACD_SIGNAL' as IndicatorKind,
                      slowPeriod: 9,
                    },
                  },
                  {
                    label: 'RSI (30/70)',
                    patch: {
                      fastIndicator: 'RSI' as IndicatorKind,
                      fastPeriod: 14,
                      slowIndicator: 'RSI' as IndicatorKind,
                      slowPeriod: 14,
                      rsiOversold: 30,
                      rsiOverbought: 70,
                    },
                  },
                ].map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => updateCustomRule(tpl.patch)}
                    className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] hover:border-emerald-500/50 text-[11px] font-mono-num text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Indicator 1 */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/70 dark:bg-[#0B0F17]/70 space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <div className={customRule.fastIndicator === 'PRICE' || customRule.fastIndicator === 'MACD_LINE' ? 'col-span-3' : 'col-span-2'}>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    {t(language, 'fastIndicatorLabel')}
                  </label>
                  <select
                    value={customRule.fastIndicator}
                    onChange={(e) =>
                      updateCustomRule({ fastIndicator: e.target.value as IndicatorKind })
                    }
                    className={inputBase}
                  >
                    {FAST_INDICATORS.map((opt) => (
                      <option key={opt.kind} value={opt.kind}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                {customRule.fastIndicator !== 'PRICE' && customRule.fastIndicator !== 'MACD_LINE' && (
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      {t(language, 'periodLabel')}
                    </label>
                    <input
                      type="number"
                      min="2"
                      max="200"
                      value={customRule.fastPeriod}
                      onChange={(e) =>
                        updateCustomRule({
                          fastPeriod: Math.max(2, Math.min(200, Math.round(Number(e.target.value) || 9))),
                        })
                      }
                      className={inputBase}
                    />
                  </div>
                )}
              </div>

              {/* Indicator 2 or RSI Levels */}
              {customRule.fastIndicator === 'RSI' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-emerald-600 dark:text-emerald-400 mb-1">
                      {t(language, 'rsiOversoldLabel')}
                    </label>
                    <input
                      type="number"
                      min="5"
                      max="49"
                      value={customRule.rsiOversold}
                      onChange={(e) =>
                        updateCustomRule({
                          rsiOversold: Math.max(5, Math.min(49, Math.round(Number(e.target.value) || 30))),
                        })
                      }
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-rose-600 dark:text-rose-400 mb-1">
                      {t(language, 'rsiOverboughtLabel')}
                    </label>
                    <input
                      type="number"
                      min="51"
                      max="95"
                      value={customRule.rsiOverbought}
                      onChange={(e) =>
                        updateCustomRule({
                          rsiOverbought: Math.max(51, Math.min(95, Math.round(Number(e.target.value) || 70))),
                        })
                      }
                      className={inputBase}
                    />
                  </div>
                </div>
              ) : customRule.fastIndicator === 'MACD_LINE' ? (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t(language, 'macdAutoPairedHint')}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <div className={customRule.slowIndicator === 'PRICE' ? 'col-span-3' : 'col-span-2'}>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      {t(language, 'slowIndicatorLabel')}
                    </label>
                    <select
                      value={customRule.slowIndicator}
                      onChange={(e) =>
                        updateCustomRule({ slowIndicator: e.target.value as IndicatorKind })
                      }
                      className={inputBase}
                    >
                      {SLOW_INDICATORS.map((opt) => (
                        <option key={opt.kind} value={opt.kind}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {customRule.slowIndicator !== 'PRICE' && (
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        {t(language, 'periodLabel')}
                      </label>
                      <input
                        type="number"
                        min="2"
                        max="300"
                        value={customRule.slowPeriod}
                        onChange={(e) =>
                          updateCustomRule({
                            slowPeriod: Math.max(2, Math.min(300, Math.round(Number(e.target.value) || 21))),
                          })
                        }
                        className={inputBase}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Crossover Direction */}
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                {t(language, 'crossDirectionLabel')}
              </label>
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                {(
                  [
                    ['BOTH', t(language, 'crossBoth')],
                    ['BUY_ONLY', t(language, 'crossBuyOnly')],
                    ['SELL_ONLY', t(language, 'crossSellOnly')],
                  ] as Array<[CustomCrossDirection, string]>
                ).map(([cDir, label]) => (
                  <button
                    key={cDir}
                    type="button"
                    onClick={() => updateCustomRule({ crossDirection: cDir })}
                    className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap truncate ${
                      customRule.crossDirection === cDir
                        ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                {t(language, 'crossHintBoth')}
              </p>
            </div>

            {/* Live Signal Preview & Equity SL */}
            <div className="grid grid-cols-2 gap-2.5 items-end">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-2 space-y-0.5">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {t(language, 'liveSignalPreviewLabel')}
                </div>
                {liveSignal && (
                  <div className="font-mono-num text-[11px] text-slate-800 dark:text-slate-200">
                    {formatIndicatorLabel(customRule.fastIndicator, customRule.fastPeriod)}: {liveSignal.fastValue}
                    {customRule.fastIndicator !== 'RSI' && (
                      <> · {liveSignal.slowValue}</>
                    )}
                    <div
                      className={`font-semibold ${
                        liveSignal.bias === 'BULLISH'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : liveSignal.bias === 'BEARISH'
                            ? 'text-rose-500'
                            : 'text-slate-500'
                      }`}
                    >
                      {liveSignal.signal ? `SIGNAL: ${liveSignal.signal}` : liveSignal.bias}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1 truncate">
                  {t(language, 'slEquityLabel')}
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="50"
                  value={config.stopLossPercent}
                  onChange={(e) =>
                    updateField('stopLossPercent', Math.max(1, Number(e.target.value) || 5))
                  }
                  className={inputBase}
                />
              </div>
            </div>
          </div>
        )}

        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/70 dark:bg-[#0B0F17]/70 space-y-2">
          <div className="text-[11px] font-semibold text-slate-700 dark:text-slate-200">
            {t(language, 'tpSlSettings')}
          </div>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mb-1 truncate">
                {t(language, 'tpPointsLabel')} ({t(language, 'points')})
              </label>
              <input
                type="number"
                min="5"
                max="100000"
                value={config.takeProfitPoints}
                onChange={(e) =>
                  updateField('takeProfitPoints', Math.max(5, Number(e.target.value) || 50))
                }
                className={inputBase}
              />
              <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                +{tpOffsetPrice}
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-rose-600 dark:text-rose-400 font-medium mb-1 truncate">
                {t(language, 'slPointsLabel')} ({t(language, 'points')})
              </label>
              <input
                type="number"
                min="0"
                max="200000"
                value={config.stopLossPoints}
                onChange={(e) =>
                  updateField('stopLossPoints', Math.max(0, Number(e.target.value) || 0))
                }
                className={inputBase}
              />
              <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                {config.stopLossPoints > 0 ? `-${slOffsetPrice}` : t(language, 'slDisabledHint')}
              </div>
            </div>
          </div>
        </div>
      </section>

      <hr className="border-slate-200 dark:border-slate-800" />

      {/* SECTION 3: FILTER PERDAGANGAN & SISTEM PERLINDUNGAN CERDAS */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
            <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
              {t(language, 'tradeFilters')}
            </h3>
          </div>
          <button
            type="button"
            onClick={() => updateField('smartProtectionEnabled', !config.smartProtectionEnabled)}
            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
              config.smartProtectionEnabled
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
            }`}
          >
            {config.smartProtectionEnabled ? t(language, 'enabledLabel') : t(language, 'disabledLabel')}
          </button>
        </div>

        <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300">
          {t(language, 'smartProtectionLabel')}
        </p>

        <div className="space-y-2 rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/70 dark:bg-[#0B0F17]/70">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={config.highImpactEnabled}
                disabled={!config.smartProtectionEnabled}
                onChange={(e) => updateField('highImpactEnabled', e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <span>{t(language, 'highImpactNews')}</span>
            </label>
            <div className="flex items-center gap-1 font-mono-num text-[11px]">
              <input
                type="number"
                min="0"
                max="180"
                disabled={!config.smartProtectionEnabled || !config.highImpactEnabled}
                value={config.highImpactBeforeMin}
                onChange={(e) => updateField('highImpactBeforeMin', Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-slate-400">m /</span>
              <input
                type="number"
                min="0"
                max="180"
                disabled={!config.smartProtectionEnabled || !config.highImpactEnabled}
                value={config.highImpactAfterMin}
                onChange={(e) => updateField('highImpactAfterMin', Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-slate-400">m</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={config.medImpactEnabled}
                disabled={!config.smartProtectionEnabled}
                onChange={(e) => updateField('medImpactEnabled', e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <span>{t(language, 'medImpactNews')}</span>
            </label>
            <div className="flex items-center gap-1 font-mono-num text-[11px]">
              <input
                type="number"
                min="0"
                max="180"
                disabled={!config.smartProtectionEnabled || !config.medImpactEnabled}
                value={config.medImpactBeforeMin}
                onChange={(e) => updateField('medImpactBeforeMin', Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-slate-400">m /</span>
              <input
                type="number"
                min="0"
                max="180"
                disabled={!config.smartProtectionEnabled || !config.medImpactEnabled}
                value={config.medImpactAfterMin}
                onChange={(e) => updateField('medImpactAfterMin', Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-slate-400">m</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={config.noTradingWindowEnabled}
                disabled={!config.smartProtectionEnabled}
                onChange={(e) => updateField('noTradingWindowEnabled', e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <span>{t(language, 'noTradingWindow')}</span>
            </label>
            <div className="flex items-center gap-1 font-mono-num text-[11px]">
              <input
                type="number"
                min="0"
                max="180"
                disabled={!config.smartProtectionEnabled || !config.noTradingWindowEnabled}
                value={config.noTradingBeforeMin}
                onChange={(e) => updateField('noTradingBeforeMin', Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-slate-400">m /</span>
              <input
                type="number"
                min="0"
                max="180"
                disabled={!config.smartProtectionEnabled || !config.noTradingWindowEnabled}
                value={config.noTradingAfterMin}
                onChange={(e) => updateField('noTradingAfterMin', Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-slate-400">m</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              {t(language, 'maxDailyDdLabel')} (%)
            </label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max="50"
              value={config.maxDailyDrawdownPct}
              onChange={(e) =>
                updateField('maxDailyDrawdownPct', Math.max(0.5, Number(e.target.value) || 5))
              }
              className={inputBase}
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              {t(language, 'maxSpreadLabel')} ({t(language, 'points')})
            </label>
            <input
              type="number"
              min="5"
              max="5000"
              value={config.maxSpreadPoints}
              onChange={(e) =>
                updateField('maxSpreadPoints', Math.max(5, Number(e.target.value) || 45))
              }
              className={inputBase}
            />
          </div>
        </div>
      </section>
    </div>
  );
};

export const GridConfigPanel: React.FC<GridConfigPanelProps> = ({
  draftConfig,
  onChangeDraft,
  activeBots,
  showCreator,
  onOpenCreator,
  onCloseCreator,
  expandedBotId,
  onExpandBot,
  onLaunchDraftBot,
  onUpdateActiveBotConfig,
  onStopBot,
  onSaveToCloud,
  onKillSwitch,
  savingCloud,
  protection,
  planId,
  onOpenPlans,
  language,
  openPositions,
  closedTrades,
  candles,
}) => {
  const quota = PLAN_QUOTAS[planId];
  const runningBots = activeBots.filter((b) => b.running);
  const activeBotsUsed = runningBots.length;
  const botLimitReached = activeBotsUsed >= quota.maxActiveBots;

  const getDirectionLabel = (dir: TradeDirection) =>
    dir === 'REVERSAL'
      ? t(language, 'dirReversal')
      : dir === 'TREND'
        ? t(language, 'dirTrend')
        : t(language, 'dirNeutral');

  // If user is currently creating a new bot, display the Create Bot form
  if (showCreator) {
    return (
      <aside className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              {t(language, 'createBotTitle')}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {draftConfig.botType} · {draftConfig.symbol}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => onSaveToCloud(draftConfig)}
              disabled={savingCloud}
              title={t(language, 'saveConfigCloud')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingCloud ? '...' : t(language, 'saveConfigCloud')}</span>
            </button>
            <button
              type="button"
              onClick={onCloseCreator}
              title={t(language, 'cancelCreateBtn')}
              aria-label={t(language, 'cancelCreateBtn')}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <ConfigFields config={draftConfig} onChange={onChangeDraft} language={language} candles={candles} />

        <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D131F] space-y-2.5">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {quota.name} · {t(language, 'activeBotsLabel')}
            </span>
            <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
              {activeBotsUsed} / {quota.maxActiveBots}
            </span>
          </div>

          {botLimitReached && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-700 dark:text-amber-300 space-y-2">
              <p className="leading-snug">{t(language, 'limitReachedBots')}</p>
              <button
                type="button"
                onClick={onOpenPlans}
                className="w-full py-1.5 px-2.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium transition-colors"
              >
                {t(language, 'upgradeNowBtn')}
              </button>
            </div>
          )}

          <button
            onClick={onLaunchDraftBot}
            className={`w-full py-2.5 px-4 rounded-lg font-medium text-xs flex items-center justify-center gap-2 transition-colors ${
              botLimitReached
                ? 'bg-slate-300 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-400/70 dark:hover:bg-slate-700'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{t(language, 'startBot')}</span>
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="flex flex-col gap-3">
      {/* Top Action Card: Add Bot Button (+ Quota indicator) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              {activeBotsUsed === 0 ? t(language, 'noActiveBotTitle') : t(language, 'activeBotsLabel')}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {quota.name} ·{' '}
              <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
                {activeBotsUsed} / {quota.maxActiveBots}
              </span>
            </p>
          </div>

          <button
            type="button"
            onClick={onOpenCreator}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t(language, 'addBotBtn')}</span>
          </button>
        </div>

        {activeBotsUsed === 0 && (
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {t(language, 'noActiveBotDesc')}
          </p>
        )}

        {botLimitReached && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
            <span className="leading-snug">{t(language, 'limitReachedBots')}</span>
            <button
              type="button"
              onClick={onOpenPlans}
              className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-medium whitespace-nowrap shrink-0"
            >
              {t(language, 'upgradeNowBtn')}
            </button>
          </div>
        )}
      </div>

      {/* Active Bot Cards */}
      {runningBots.map((bot, idx) => {
        const isExpanded = expandedBotId === bot.id;
        const botOpenPositions = openPositions.filter(
          (p) => p.botId === bot.id || (!p.botId && p.symbol === bot.config.symbol)
        );
        const botOpenCount = botOpenPositions.length;
        const openWinCount = botOpenPositions.filter((p) => p.unrealizedPnl > 0).length;
        const openLossCount = botOpenPositions.filter((p) => p.unrealizedPnl < 0).length;
        const floatingBotPnl = botOpenPositions.reduce((s, p) => s + p.unrealizedPnl, 0);

        const botClosedTrades = closedTrades.filter(
          (c) => c.botId === bot.id || (!c.botId && c.symbol === bot.config.symbol)
        );
        const closedWinCount = botClosedTrades.filter((c) => c.pnl > 0).length;
        const closedLossCount = botClosedTrades.filter((c) => c.pnl < 0).length;
        const realizedBotPnl = botClosedTrades.reduce((s, c) => s + c.pnl, 0);
        const totalBotProfit = Number((realizedBotPnl + floatingBotPnl).toFixed(2));

        if (isExpanded) {
          return (
            <div
              key={bot.id}
              className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                    {t(language, 'botDetailsBtn')} #{idx + 1}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {bot.config.botType} · {bot.config.symbol} ·{' '}
                    <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                      {protection.isLocked ? t(language, 'botPaused') : t(language, 'botRunning')}
                    </span>
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => onSaveToCloud(bot.config)}
                    disabled={savingCloud}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingCloud ? '...' : t(language, 'saveConfigCloud')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onExpandBot(null)}
                    title={t(language, 'hideDetailsBtn')}
                    aria-label={t(language, 'hideDetailsBtn')}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <ConfigFields
                config={bot.config}
                onChange={(next) => onUpdateActiveBotConfig(bot.id, next)}
                language={language}
                candles={candles}
              />

              <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D131F]">
                <button
                  onClick={() => onStopBot(bot.id)}
                  className="w-full py-2.5 px-4 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium text-xs flex items-center justify-center gap-2 transition-colors"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{t(language, 'stopBot')}</span>
                </button>
              </div>
            </div>
          );
        }

        return (
          <div
            key={bot.id}
            className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div>
                <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                  {t(language, 'activeBotSummary')}
                </h2>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  {bot.config.botType} · {bot.config.symbol} ·{' '}
                  <span
                    className={
                      protection.isLocked
                        ? 'text-amber-600 dark:text-amber-400 font-medium'
                        : 'text-emerald-600 dark:text-emerald-400 font-medium'
                    }
                  >
                    {protection.isLocked ? t(language, 'botPaused') : t(language, 'botRunning')}
                  </span>
                </p>
              </div>
              <span className="font-mono-num text-[11px] font-semibold text-slate-600 dark:text-slate-300">
                #{idx + 1}
              </span>
            </div>

            <div className="p-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">
                  {bot.config.botType === 'CUSTOM'
                    ? t(language, 'customRuleSummaryLabel')
                    : t(language, 'directionLabel')}
                </span>
                <span className="font-medium font-mono-num text-slate-900 dark:text-slate-100 text-right truncate">
                  {bot.config.botType === 'CUSTOM'
                    ? formatCustomRuleSummary(bot.config.customRule || DEFAULT_CUSTOM_RULE)
                    : getDirectionLabel(bot.config.direction)}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'tradeVolumeLabel')}</span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  {bot.config.botType === 'CUSTOM'
                    ? `${bot.config.baseVolumeLot.toFixed(2)} lot (max ${bot.config.customRule?.maxPositions ?? 1})`
                    : `${bot.config.baseVolumeLot.toFixed(2)} lot (${bot.config.gridLevels} ${t(language, 'levelsUnit')})`}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">TP / SL</span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  +{bot.config.takeProfitPoints} / {bot.config.stopLossPoints > 0 ? `-${bot.config.stopLossPoints}` : 'OFF'}{' '}
                  {t(language, 'points')}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'openPositions')}</span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  {botOpenCount}
                  {botOpenCount > 0 && (
                    <span className="ml-1.5 text-[11px] font-normal">
                      (<span className="text-emerald-600 dark:text-emerald-400">{openWinCount}W</span>
                      {' / '}
                      <span className="text-rose-500">{openLossCount}L</span>)
                    </span>
                  )}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'winLossLabel')}</span>
                <span className="font-mono-num font-semibold text-xs">
                  <span className="text-emerald-600 dark:text-emerald-400">{closedWinCount} Win</span>
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span className="text-rose-500">{closedLossCount} Loss</span>
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'totalProfitLabel')}</span>
                <span
                  className={`font-mono-num font-semibold ${
                    totalBotProfit >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-500'
                  }`}
                >
                  {totalBotProfit >= 0 ? `+$${totalBotProfit.toFixed(2)}` : `-$${Math.abs(totalBotProfit).toFixed(2)}`}
                </span>
              </div>
              {bot.config.botType === 'GRID' &&
                candles.length >= 30 &&
                (() => {
                  const a = analyzeMarketForEntry(
                    bot.config,
                    candles,
                    candles[candles.length - 1]?.close ?? getSymbolMeta(bot.config.symbol).basePrice
                  );
                  return (
                    <div className="pt-2.5 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400">
                          {t(language, 'botAnalysisTitle')}
                        </span>
                        <span
                          className={`font-mono-num font-semibold ${
                            a.signal === 'BUY'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : a.signal === 'SELL'
                                ? 'text-rose-500'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {a.signal ? `${a.signal} (${a.score}%)` : `RSI ${a.rsi.toFixed(1)} · ${a.score}/${a.minRequiredScore}`}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                        {language === 'id' ? a.reasonId : a.reasonEn}
                      </p>
                    </div>
                  );
                })()}
            </div>

            <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D131F] grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => onExpandBot(bot.id)}
                className="py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
                <span>{t(language, 'botDetailsBtn')}</span>
              </button>

              <button
                onClick={() => onStopBot(bot.id)}
                className="py-2 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium text-xs flex items-center justify-center gap-1.5 transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{t(language, 'stopBot')}</span>
              </button>
            </div>
          </div>
        );
      })}

      {/* Global Emergency Kill-Switch if any open positions exist */}
      {openPositions.length > 0 && (
        <button
          onClick={onKillSwitch}
          className="w-full py-2.5 px-3 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
        >
          <OctagonX className="w-3.5 h-3.5" />
          <span>{t(language, 'killSwitch')}</span>
        </button>
      )}
    </aside>
  );
};
