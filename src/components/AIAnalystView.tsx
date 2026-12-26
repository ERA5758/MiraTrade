import React from 'react';
import { Brain, CheckCircle2, AlertTriangle, RefreshCw } from 'lucide-react';
import {
  getSymbolMeta,
  type AIAnalysisResult,
  type BotConfig,
  type Candle,
  type Language,
  type NewsEvent,
  type Timeframe,
} from '../types/trading';
import { computeTechnicalSnapshot } from '../engine/indicators';
import { t } from '../i18n/translations';
import { HelpTip } from './HelpTip';
import { HELP_TOPICS } from './helpContent';

interface AIAnalystViewProps {
  config: BotConfig;
  timeframe: Timeframe;
  candles: Candle[];
  currentPrice: number;
  spreadPoints: number;
  newsEvents: NewsEvent[];
  analysis: AIAnalysisResult | null;
  loading: boolean;
  error: string | null;
  onRunAnalysis: () => void;
  onApplyRecommendation: (res: AIAnalysisResult) => void;
  aiAgentUsed: number;
  maxAiAgentUses: number;
  onOpenPlans: () => void;
  language: Language;
}

export const AIAnalystView: React.FC<AIAnalystViewProps> = ({
  config,
  timeframe,
  candles,
  currentPrice,
  spreadPoints,
  analysis,
  loading,
  error,
  onRunAnalysis,
  onApplyRecommendation,
  aiAgentUsed,
  maxAiAgentUses,
  onOpenPlans,
  language,
}) => {
  const meta = getSymbolMeta(config.symbol);
  const tech = computeTechnicalSnapshot(candles, meta.decimals);
  const quotaExhausted = aiAgentUsed >= maxAiAgentUses;

  return (
    <div className="space-y-5">
      {/* Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5">
        <div>
          <div className="flex items-center gap-1">
            <h1 className="font-display font-bold text-lg text-slate-900 dark:text-slate-100">
              {t(language, 'aiTitle')}
            </h1>
            <HelpTip topic={HELP_TOPICS.aiAnalyst} />
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            {language === 'id' ? 'Bahan pertimbangan · bukan janji hasil' : 'For consideration · not a result promise'} · {config.symbol} ({timeframe}) ·{' '}
            <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
              {t(language, 'aiAgentUsageLabel')}: {aiAgentUsed} / {maxAiAgentUses}
            </span>
          </p>
        </div>

        <div className="flex items-center gap-2">
          {quotaExhausted && (
            <button
              onClick={onOpenPlans}
              className="px-3 py-2 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium transition-colors whitespace-nowrap"
            >
              {t(language, 'upgradeNowBtn')}
            </button>
          )}
          <button
            onClick={onRunAnalysis}
            disabled={loading || candles.length === 0 || quotaExhausted}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium transition-colors whitespace-nowrap"
          >
            {loading ? <RefreshCw className="w-3.5 h-3.5 animate-spin" /> : <Brain className="w-3.5 h-3.5" />}
            <span>{loading ? t(language, 'analyzingMarket') : t(language, 'runAiAnalysis')}</span>
          </button>
        </div>
      </div>

      {quotaExhausted && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 text-xs text-amber-700 dark:text-amber-300 flex items-center justify-between gap-3">
          <span>{language === 'id' ? 'Kuota AI habis · tingkatkan paket' : 'AI quota used up · upgrade plan'}</span>
          <button
            onClick={onOpenPlans}
            className="px-3 py-1.5 rounded bg-amber-600 hover:bg-amber-500 text-white font-medium whitespace-nowrap shrink-0"
          >
            {t(language, 'upgradeNowBtn')}
          </button>
        </div>
      )}

      {/* Live Technical Matrix */}
      <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3">
        {[
          ['Price', currentPrice.toFixed(meta.decimals)],
          ['RSI (14)', tech.rsi.toFixed(2)],
          ['ATR (14)', tech.atr.toFixed(meta.decimals)],
          ['EMA 20', tech.ema20.toFixed(meta.decimals)],
          ['EMA 50', tech.ema50.toFixed(meta.decimals)],
          ['Spread', `${spreadPoints} ${t(language, 'points')}`],
        ].map(([label, val]) => (
          <div
            key={label}
            className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-3.5"
          >
            <div className="text-[11px] text-slate-500 dark:text-slate-400">{label}</div>
            <div className="font-mono-num font-semibold text-sm text-slate-900 dark:text-slate-100 mt-1">
              {val}
            </div>
          </div>
        ))}
      </div>

      {error && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-4 text-xs text-rose-600 dark:text-rose-400 flex items-start gap-2.5">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <div>{error}</div>
        </div>
      )}

      {loading && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-6 space-y-3 animate-pulse">
          <div className="h-4 w-48 bg-slate-200 dark:bg-slate-800 rounded" />
          <div className="h-3 w-full bg-slate-200 dark:bg-slate-800 rounded" />
          <div className="h-3 w-5/6 bg-slate-200 dark:bg-slate-800 rounded" />
        </div>
      )}

      {!loading && !analysis && !error && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-10 text-center space-y-3">
          <Brain className="w-8 h-8 text-emerald-500 mx-auto" />
          <p className="text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto">
            {language === 'id' ? 'Tekan Jalankan Analisis AI Sekarang' : 'Press Run AI Analysis Now'}
          </p>
        </div>
      )}

      {!loading && analysis && (
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-5">
          <div className="lg:col-span-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-3 text-xs">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'regimeLabel')}:</span>
                <span className="font-mono-num font-semibold text-emerald-600 dark:text-emerald-400">
                  {analysis.regime}
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'confidenceLabel')}:</span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  {analysis.confidence}%
                </span>
                <span className="text-slate-400">·</span>
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'newsCautionLabel')}:</span>
                <span
                  className={`font-mono-num font-semibold ${
                    analysis.newsCautionLevel === 'LOCKOUT'
                      ? 'text-rose-500'
                      : analysis.newsCautionLevel === 'CAUTION'
                        ? 'text-amber-500'
                        : 'text-emerald-500'
                  }`}
                >
                  {analysis.newsCautionLevel}
                </span>
              </div>
            </div>

            <div className="space-y-3 text-sm leading-relaxed text-slate-700 dark:text-slate-200">
              <p>{analysis.summary}</p>
              <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
                {analysis.riskAlert}
              </div>
            </div>

            <div className="pt-2 flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-slate-800">
              <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                {t(language, 'supportResistance')}:{' '}
                <span className="text-emerald-600 dark:text-emerald-400">
                  S {analysis.keyLevels.support.toFixed(meta.decimals)}
                </span>{' '}
                /{' '}
                <span className="text-rose-600 dark:text-rose-400">
                  R {analysis.keyLevels.resistance.toFixed(meta.decimals)}
                </span>
              </div>

              <button
                onClick={() => onApplyRecommendation(analysis)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors"
              >
                <CheckCircle2 className="w-3.5 h-3.5" />
                <span>{t(language, 'applyAiParams')}</span>
              </button>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
            <h3 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              AI Grid Optimization
            </h3>
            <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'directionLabel')}</span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  {analysis.recommendedDirection}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'dynamicGridLabel')}</span>
                <span className="font-mono-num font-semibold text-emerald-600 dark:text-emerald-400">
                  {analysis.recommendedDynamicGrid ? t(language, 'enabledLabel') : t(language, 'disabledLabel')}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'gridStepLabel')}</span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  {analysis.recommendedGridStepPoints} {t(language, 'points')}
                </span>
              </div>
              <div className="py-2.5 flex justify-between">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'takeProfitLabel')}</span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  {analysis.recommendedTakeProfitPoints} {t(language, 'points')}
                </span>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
