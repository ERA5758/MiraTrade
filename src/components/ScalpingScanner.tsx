import React from 'react';
import { getDisplayLocale } from '../i18n/language';
import { formatMoney } from '../utils/money';
import { Lock, ShieldCheck, Sparkles, X } from 'lucide-react';
import type {
  BotConfig,
  Candle,
  ChartAnnotation,
  Language,
  PlanId,
  EntryFilter,
  ScannerJournalEntry,
  ScannerMode,
} from '../types/trading';
import {
  BOT_READY_PRESETS,
  ENTRY_FILTER_OPTIONS,
  ACTIVE_SCALPING_PRESETS,
  isBreakoutStrategyId,
  normalizeEntryFilter,
  applyBotReadyPreset,
  applyScalpingPreset,
  maxOpenPositionsForStrategy,
  scannerAllowedForPlan,
  scannerModeLabel,
  scannerStatusLabel,
  scalpingPreset,
} from '../engine/scalping';
import {
  EA_CATEGORIES,
  countEaByCategory,
  eaCategoryLabel,
  filterEaByCategory,
  type EaCategoryId,
} from '../engine/eaCategories';
import { HelpTip } from './HelpTip';
import { HELP_TOPICS, eaHelpTopic, presetHelpTopic } from './helpContent';

const cardClass =
  'rounded-xl border border-amber-500/30 bg-[#0B0F17] text-slate-100 shadow-xl';
const mutedClass = 'text-slate-400';

function fmtPrice(v: number | null | undefined): string {
  if (v === null || v === undefined || !Number.isFinite(v)) return '-';
  const abs = Math.abs(v);
  return abs >= 100 ? v.toFixed(2) : abs >= 10 ? v.toFixed(3) : v.toFixed(5);
}

// --- Katalog EA aktif (terbuka semua paket) + menu kategori + preset --------
// Kategori: Breakout / Sideways / Reversal / Penerusan Tren (eaCategories.ts).
// Hitungan kategori dari EA aktif saja; EA nonaktif (mis. Ichimoku) tidak
// tampil di katalog, label kategorinya tetap ada untuk bot lama.

export const ScalpingCatalog: React.FC<{
  config: BotConfig;
  onChange: (next: BotConfig) => void;
  language: Language;
  planId?: PlanId;
}> = ({ config, onChange, language, planId = 'BASIC' }) => {
  const selected = scalpingPreset(config.scalpingStrategyId);
  const [categoryFilter, setCategoryFilter] = React.useState<EaCategoryId | 'ALL'>('ALL');
  const categoryCounts = countEaByCategory(ACTIVE_SCALPING_PRESETS);
  const visiblePresets = filterEaByCategory(ACTIVE_SCALPING_PRESETS, categoryFilter);
  const activeCategory = EA_CATEGORIES.find((c) => c.id === categoryFilter);
  return (
    <div className="space-y-3">
      <div className="flex items-center gap-1">
        <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
          {language === 'id' ? `Katalog ${ACTIVE_SCALPING_PRESETS.length} EA Scalping` : `${ACTIVE_SCALPING_PRESETS.length} Scalping EA Catalog`}
        </h3>
        <HelpTip topic={HELP_TOPICS.eaCatalog} />
        <span className="text-[10px] text-slate-500 dark:text-slate-400">
          {language === 'id' ? 'Semua paket · uji demo dulu' : 'All plans · demo first'}
        </span>
      </div>
      <div className="space-y-2">
        <div className="flex items-center gap-1">
          <div className="text-[11px] font-semibold text-slate-800 dark:text-slate-100">
            {language === 'id' ? 'Preset Siap Pakai → geser' : 'Ready Presets → swipe'}
          </div>
          <HelpTip topic={HELP_TOPICS.readyPresets} />
        </div>
        <div className="flex snap-x gap-2 overflow-x-auto pb-1">
          {BOT_READY_PRESETS.map((ready) => (
            <div
              key={ready.id}
              className="relative min-w-[220px] max-w-[240px] shrink-0 snap-start rounded-lg border border-amber-500/30 bg-amber-500/5 p-2.5"
            >
              <div className="absolute right-1 top-1">
                <HelpTip
                  topic={presetHelpTopic({
                    name: ready.name,
                    eaName: scalpingPreset(ready.strategyId).name,
                    symbol: ready.symbol,
                    timeframe: ready.timeframe,
                    sessionWibLabel: ready.sessionWibLabel,
                    marketCharacter: ready.marketCharacter,
                    turnOffWhen: ready.turnOffWhen,
                    baseVolumeLot: ready.baseVolumeLot,
                    maxDailyDrawdownPct: ready.maxDailyDrawdownPct,
                    maxSpreadPoints: ready.maxSpreadPoints,
                  })}
                />
              </div>
              <div className="pr-8 text-[11px] font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                {ready.name}
              </div>
              <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                {scalpingPreset(ready.strategyId).name} · {ready.symbol} {ready.timeframe} · {ready.sessionWibLabel}
              </div>
              <button
                type="button"
                onClick={() => onChange(applyBotReadyPreset(config, ready.id, planId))}
                className="mt-2 rounded-md bg-amber-500 px-2.5 py-1 text-[11px] font-bold text-black transition-colors hover:bg-amber-400"
              >
                {language === 'id' ? 'Pakai preset' : 'Use preset'}
              </button>
            </div>
          ))}
        </div>
      </div>
      <div className="space-y-1.5">
        <div className="flex flex-wrap gap-1" role="tablist" aria-label={language === 'id' ? 'Kategori EA' : 'EA category'}>
          <button
            type="button"
            role="tab"
            aria-selected={categoryFilter === 'ALL'}
            onClick={() => setCategoryFilter('ALL')}
            className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
              categoryFilter === 'ALL'
                ? 'bg-amber-500 text-black border-amber-500'
                : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
            }`}
          >
            {language === 'id' ? 'Semua' : 'All'} ({ACTIVE_SCALPING_PRESETS.length})
          </button>
          {EA_CATEGORIES.map((category) => (
            <button
              key={category.id}
              type="button"
              role="tab"
              aria-selected={categoryFilter === category.id}
              onClick={() => setCategoryFilter(category.id)}
              className={`px-2.5 py-1 rounded-full text-[11px] font-semibold border transition-colors ${
                categoryFilter === category.id
                  ? 'bg-amber-500 text-black border-amber-500'
                  : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              {language === 'id' ? category.label : category.labelEn} ({categoryCounts[category.id]})
            </button>
          ))}
        </div>
        {activeCategory && (
          <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300">
            {language === 'id' ? activeCategory.suitableWhen : activeCategory.suitableWhenEn}{' '}
            <span className="text-slate-500 dark:text-slate-400">
              {language === 'id' ? activeCategory.weakness : activeCategory.weaknessEn}
            </span>
          </p>
        )}
      </div>
      <div className="grid grid-cols-2 gap-2">
        {visiblePresets.map((preset) => {
          const active = preset.id === selected.id;
          return (
            <div
              key={preset.id}
              className={`relative rounded-lg border p-2.5 transition-colors ${
                active
                  ? 'border-amber-400 bg-amber-500/10'
                  : 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]'
              }`}
            >
              <div className="absolute right-1 top-1">
                <HelpTip
                  topic={eaHelpTopic({
                    name: preset.name,
                    sessionLabel: preset.sessionLabel,
                    description: preset.description,
                    howItWorks: preset.howItWorks,
                    weakness: preset.weakness,
                    indicatorLabel: preset.indicatorLabel,
                    slAtrMult: preset.slAtrMult,
                    tpR: preset.tpR,
                    maxTradesPerDay: preset.maxTradesPerDay,
                    maxPositions: maxOpenPositionsForStrategy(preset.id),
                    isGridMicro: preset.id === 'GRID_MICRO',
                  })}
                />
              </div>
              <button
                type="button"
                onClick={() => onChange(applyScalpingPreset(config, preset.id))}
                className="block w-full text-left"
                aria-pressed={active}
              >
                <div className="pr-8 text-[11px] font-semibold text-slate-800 dark:text-slate-100 leading-snug">
                  {preset.name}
                </div>
                <span className="inline-block mt-1 px-1.5 py-0.5 rounded bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[9px] font-bold uppercase tracking-wide">
                  {eaCategoryLabel(preset.id, language)}
                </span>
                <div className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                  {preset.defaultSymbol} {preset.defaultTimeframe} · {preset.sessionLabel}
                </div>
                {preset.backtestLabel ? (
                  <div className="text-[9px] text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                    {preset.backtestLabel}
                  </div>
                ) : null}
                <div
                  className={`text-[10px] font-medium mt-1 ${
                    preset.riskLevel === 3
                      ? 'text-rose-500'
                      : preset.riskLevel === 2
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {language === 'id' ? 'Risiko' : 'Risk'} {preset.riskLabel}
                  {active ? (language === 'id' ? ' · dipilih' : ' · selected') : ''}
                </div>
              </button>
            </div>
          );
        })}
      </div>
      <div className="flex items-center gap-1 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2">
        <div className="min-w-0 flex-1">
          <div className="truncate text-xs font-semibold text-slate-800 dark:text-slate-100">
            {selected.name} · {eaCategoryLabel(selected.id, language)} · {selected.sessionLabel}
          </div>
          <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
            SL {selected.slAtrMult}×ATR · TP {selected.tpR}R · maks {selected.maxTradesPerDay}{' '}
            {selected.id === 'GRID_MICRO' ? 'siklus' : 'trade'}/hari
            {selected.id === 'GRID_MICRO' ? ' · ⚠ tren kuat = risiko utama · data demo belum cukup' : ''}
            {selected.disabled ? (language === 'id' ? ' · ⛔ EA ini dinonaktifkan, tidak bisa entry baru. Pilih EA aktif lain.' : ' · ⛔ This EA is disabled and cannot enter new trades. Pick another active EA.') : ''}
          </div>
        </div>
        <HelpTip
          topic={eaHelpTopic({
            name: selected.name,
            sessionLabel: selected.sessionLabel,
            description: selected.description,
            howItWorks: selected.howItWorks,
            weakness: selected.weakness,
            indicatorLabel: selected.indicatorLabel,
            slAtrMult: selected.slAtrMult,
            tpR: selected.tpR,
            maxTradesPerDay: selected.maxTradesPerDay,
            maxPositions: maxOpenPositionsForStrategy(selected.id),
            isGridMicro: selected.id === 'GRID_MICRO',
          })}
        />
      </div>
    </div>
  );
};

// --- Pengaturan Mira AI Scanner Pro ------------------------------------------

export const ScannerSettings: React.FC<{
  config: BotConfig;
  onChange: (next: BotConfig) => void;
  planId: PlanId;
  onOpenPlans?: () => void;
  language: Language;
}> = ({ config, onChange, planId, onOpenPlans, language }) => {
  const isPro = scannerAllowedForPlan(planId);
  const mode: ScannerMode = config.scannerMode || 'FILTER';
  const enabled = config.scannerEnabled !== false;
  if (!isPro) {
    return (
      <div className="rounded-lg border border-amber-500/40 bg-[#0B0F17] p-3 space-y-2">
        <div className="flex items-center gap-1 text-xs font-semibold text-amber-300">
          <Lock className="w-4 h-4" /> Mira AI Scanner Pro
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-300">PRO</span>
          <HelpTip topic={HELP_TOPICS.scannerPro} />
        </div>
        <p className="text-[11px] text-slate-400">
          {language === 'id' ? 'Pemeriksa sinyal sebelum EA entry.' : 'Signal check before the EA enters.'}
        </p>
        {onOpenPlans && (
          <button
            type="button"
            onClick={onOpenPlans}
            className="px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black text-[11px] font-bold"
          >
            {language === 'id' ? 'Lihat Paket Pro' : 'View Pro Plan'}
          </button>
        )}
      </div>
    );
  }
  return (
    <div className="rounded-lg border border-amber-500/40 bg-[#0B0F17] p-3 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1 text-xs font-semibold text-amber-300">
          <ShieldCheck className="w-4 h-4" /> Mira AI Scanner Pro
          <HelpTip topic={HELP_TOPICS.scannerPro} />
        </div>
        <button
          type="button"
          onClick={() => onChange({ ...config, scannerEnabled: !enabled })}
          className={`px-2 py-0.5 rounded text-[11px] font-medium ${
            enabled ? 'bg-emerald-500/15 text-emerald-400' : 'bg-slate-800 text-slate-400'
          }`}
        >
          {enabled ? 'Aktif' : 'Nonaktif'}
        </button>
      </div>
      <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-900 border border-slate-800">
        {(['FILTER', 'INFO', 'APPROVAL'] as ScannerMode[]).map((m) => (
          <button
            key={m}
            type="button"
            disabled={!enabled}
            onClick={() => onChange({ ...config, scannerMode: m, scannerEnabled: true })}
            className={`py-1.5 px-1 rounded-md text-[11px] font-semibold disabled:opacity-40 ${
              mode === m && enabled ? 'bg-amber-500 text-black' : 'text-slate-400'
            }`}
          >
            {scannerModeLabel(m)}
          </button>
        ))}
      </div>
      <p className="text-[10px] text-slate-400">
        {mode === 'FILTER'
          ? 'Scanner meloloskan/menahan sinyal otomatis.'
          : mode === 'INFO'
            ? 'Skor saja, EA tetap entry.'
            : 'Menunggu keputusan Anda ±45 detik.'}
      </p>
    </div>
  );
};

// --- Filter entry EA breakout (pilihan pengguna, bawaan tanpa filter) ---------

/**
 * Pilihan filter entry khusus 4 EA breakout. Hanya tampil bila EA
 * terpilih adalah EA breakout; EA lain tidak terpengaruh. Tanpa klaim
 * hasil — penjelasan apa adanya, keputusan di pengguna.
 */
export const EntryFilterSettings: React.FC<{
  config: BotConfig;
  onChange: (next: BotConfig) => void;
  language: Language;
}> = ({ config, onChange, language }) => {
  if (!isBreakoutStrategyId(config.scalpingStrategyId)) return null;
  const selected: EntryFilter = normalizeEntryFilter(config.entryFilter);
  const active = ENTRY_FILTER_OPTIONS.find((o) => o.id === selected) || ENTRY_FILTER_OPTIONS[0];
  return (
    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-2.5">
      <div className="text-xs font-semibold text-slate-800 dark:text-slate-100">
        {language === 'id' ? 'Filter Entry Breakout' : 'Breakout Entry Filter'}
        <span className="ml-1.5 text-[10px] font-normal text-slate-500 dark:text-slate-400">
          {language === 'id' ? 'pilihan Anda · bawaan Tanpa filter' : 'your choice · default No filter'}
        </span>
      </div>
      <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
        {ENTRY_FILTER_OPTIONS.map((option) => (
          <button
            key={option.id}
            type="button"
            aria-pressed={selected === option.id}
            onClick={() => onChange({ ...config, entryFilter: option.id })}
            className={`py-1.5 px-1 rounded-md text-[11px] font-semibold ${
              selected === option.id
                ? 'bg-amber-500 text-black'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {language === 'id' ? option.label : option.labelEn}
          </button>
        ))}
      </div>
      <p className="text-[11px] leading-snug text-slate-600 dark:text-slate-300">
        {language === 'id' ? active.description : active.descriptionEn}
      </p>
      <p className="text-[10px] leading-snug text-slate-500 dark:text-slate-400">
        {language === 'id'
          ? 'Filter menyaring/menunda entry, bukan jaminan hasil lebih baik. Uji dulu di demo.'
          : 'A filter delays/filters entries; it does not guarantee better results. Test on demo first.'}
      </p>
    </div>
  );
};

// --- Chart anotasi B Lengkap ---------------------------------------------------

export const ScannerAnnotatedChart: React.FC<{
  candles: Candle[];
  annotation: ChartAnnotation;
  side: 'BUY' | 'SELL';
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  symbol: string;
  timeframe: string;
  executionMode: 'demo' | 'exness_bridge';
}> = ({ candles, annotation, side, entryPrice, stopLoss, takeProfit, symbol, timeframe, executionMode }) => {
  const W = 460;
  const H = 260;
  const padR = 58;
  const plotW = W - padR - 8;
  const plotH = H - 34;
  const n = Math.max(2, candles.length);
  const prices: number[] = [];
  for (const c of candles) prices.push(c.high, c.low);
  for (const v of [entryPrice, stopLoss, takeProfit, annotation.support, annotation.resistance,
    annotation.sessionRange?.high, annotation.sessionRange?.low]) {
    if (v !== null && v !== undefined && Number.isFinite(v) && v > 0) prices.push(v);
  }
  for (const s of annotation.indicatorSeries) {
    for (const v of s.values) if (v !== null && Number.isFinite(v)) prices.push(v);
  }
  const minP = Math.min(...prices);
  const maxP = Math.max(...prices);
  const range = maxP - minP || 1;
  const y = (p: number) => 22 + ((maxP - p) / range) * plotH;
  const x = (i: number) => 8 + (i / (n - 1)) * plotW;
  const candleW = Math.max(2, Math.min(7, plotW / n - 1.5));
  const hLine = (p: number | null | undefined, color: string, label: string, dash = '5 4') =>
    p !== null && p !== undefined && Number.isFinite(p) && p > 0 ? (
      <g key={label}>
        <line x1={8} x2={8 + plotW} y1={y(p)} y2={y(p)} stroke={color} strokeWidth={1.4} strokeDasharray={dash} />
        <text x={12 + plotW} y={y(p) + 3} fill={color} fontSize={10} fontWeight={700}>{label}</text>
        <text x={12 + plotW} y={y(p) + 14} fill="#94a3b8" fontSize={9}>{fmtPrice(p)}</text>
      </g>
    ) : null;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="w-full h-auto block rounded-xl" style={{ background: '#0b0b10' }}
      role="img" aria-label={`Chart ${symbol} ${timeframe} dengan trendline, support resistance, entry, stop loss dan take profit`}>
      {[0.25, 0.5, 0.75].map((f) => (
        <line key={f} x1={8} x2={8 + plotW} y1={22 + plotH * f} y2={22 + plotH * f} stroke="#262633" />
      ))}
      {annotation.sessionRange && (
        <g>
          <rect x={8} y={y(annotation.sessionRange.high)} width={plotW}
            height={Math.max(2, y(annotation.sessionRange.low) - y(annotation.sessionRange.high))}
            fill="#f5c542" opacity={0.1} />
          <text x={12} y={y(annotation.sessionRange.high) - 3} fill="#f5c542" fontSize={10}>
            {annotation.sessionRange.label}
          </text>
        </g>
      )}
      {hLine(annotation.resistance, '#f5c542', 'Resistance')}
      {hLine(annotation.support, '#38bdf8', 'Support')}
      {annotation.indicatorSeries.map((s) => {
        const pts = s.values
          .map((v, i) => (v !== null && Number.isFinite(v) ? `${x(i)},${y(v)}` : null))
          .filter(Boolean)
          .join(' ');
        return pts ? (
          <polyline key={s.label} points={pts} fill="none" stroke={s.color} strokeWidth={1.4} opacity={0.9} />
        ) : null;
      })}
      {annotation.trendline && (
        <g>
          <line x1={x(annotation.trendline.x1)} y1={y(annotation.trendline.y1)}
            x2={x(Math.min(annotation.trendline.x2, n - 1))} y2={y(annotation.trendline.y2)}
            stroke="#f5c542" strokeWidth={2.2} />
          <text x={12} y={H - 8} fill="#f5c542" fontSize={10}>
            Trendline {annotation.trendline.direction === 'UP' ? 'naik' : annotation.trendline.direction === 'DOWN' ? 'turun' : 'datar'}
          </text>
        </g>
      )}
      {annotation.pattern && (
        <g>
          <polyline
            points={annotation.pattern.points.map((p) => `${x(p.x)},${y(p.y)}`).join(' ')}
            fill="none" stroke="#c084fc" strokeWidth={2} />
          <text x={Math.max(12, plotW - 150)} y={H - 8} fill="#c084fc" fontSize={10} fontWeight={700}>
            Pola: {annotation.pattern.name}
          </text>
        </g>
      )}
      {candles.map((c, i) => {
        const up = c.close >= c.open;
        const color = up ? '#22c55e' : '#ef4444';
        return (
          <g key={i} stroke={color}>
            <line x1={x(i)} x2={x(i)} y1={y(c.high)} y2={y(c.low)} strokeWidth={1.2} />
            <rect x={x(i) - candleW / 2} y={y(Math.max(c.open, c.close))}
              width={candleW} height={Math.max(1.5, Math.abs(y(c.open) - y(c.close)))}
              fill={color} stroke="none" />
          </g>
        );
      })}
      {hLine(takeProfit, '#22c55e', 'TP', '')}
      {hLine(entryPrice, '#ffffff', 'Entry', '')}
      {hLine(stopLoss, '#ef4444', 'SL', '')}
      <circle cx={x(n - 2)} cy={y(entryPrice)} r={6} fill="none" stroke="#fff" strokeWidth={2} />
      <text x={12} y={15} fill="#e5e7eb" fontSize={11} fontWeight={700}>
        {symbol} · {timeframe} · {side} · {executionMode === 'demo' ? 'Demo' : 'Real'}
      </text>
      <text x={W - padR - 62} y={15} fill="#f5c542" fontSize={10} fontWeight={700}>MiraTrade</text>
      <text x={12} y={H - 20} fill="#94a3b8" fontSize={9}>
        {annotation.indicatorSeries.map((s) => s.label).join(' · ')}
        {annotation.pattern ? '' : ' · Tidak ada pola jelas'}
      </text>
    </svg>
  );
};

// --- Pop-up scanner B Lengkap --------------------------------------------------

export const ScannerPopup: React.FC<{
  entry: ScannerJournalEntry;
  onClose: () => void;
  onApprove?: (entry: ScannerJournalEntry) => void;
  onReject?: (entry: ScannerJournalEntry) => void;
  onAnalyzeAi?: (entry: ScannerJournalEntry) => void;
  aiText?: string;
  aiLoading?: boolean;
}> = ({ entry, onClose, onApprove, onReject, onAnalyzeAi, aiText, aiLoading }) => {
  const [now, setNow] = React.useState(Date.now());
  React.useEffect(() => {
    if (entry.status !== 'PENDING_APPROVAL') return;
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, [entry.status]);
  const secondsLeft = entry.expiresAt
    ? Math.max(0, Math.ceil((entry.expiresAt - now) / 1000))
    : 0;
  const passed = entry.status === 'PASSED' || entry.status === 'APPROVED';
  return (
    <div className="fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/70 p-3"
      role="dialog" aria-modal="true" aria-label="Mira AI Scanner Pro">
      <div className={`${cardClass} w-full max-w-lg max-h-[92vh] overflow-y-auto p-4 space-y-3`}>
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="text-sm font-bold text-amber-300">
              Mira AI Scanner Pro — {scannerStatusLabel(entry.status)}
            </div>
            <div className={`text-[11px] ${mutedClass}`}>
              {entry.strategyName} · {entry.symbol} {entry.timeframe} · {entry.side} ·{' '}
              {entry.executionMode === 'demo' ? 'Demo' : 'Real'} · mode {scannerModeLabel(entry.mode)}
            </div>
          </div>
          <div className="text-right shrink-0">
            <div className={`text-2xl font-extrabold ${passed ? 'text-emerald-400' : entry.status === 'PENDING_APPROVAL' ? 'text-amber-300' : 'text-rose-400'}`}>
              {entry.score}<span className="text-xs text-slate-400">/100</span>
            </div>
            <div className={`text-[10px] ${mutedClass}`}>Skor kualitas sinyal</div>
          </div>
          <button type="button" onClick={onClose} aria-label="Tutup"
            className="p-1 rounded-lg border border-slate-700 text-slate-300">
            <X className="w-4 h-4" />
          </button>
        </div>

        <ScannerAnnotatedChart
          candles={entry.candles}
          annotation={entry.annotation}
          side={entry.side}
          entryPrice={entry.entryPrice}
          stopLoss={entry.stopLoss}
          takeProfit={entry.takeProfit}
          symbol={entry.symbol}
          timeframe={entry.timeframe}
          executionMode={entry.executionMode}
        />

        <div className="space-y-1">
          {entry.checks.map((c) => (
            <div key={c.key} className="flex gap-2 text-[12px] leading-snug">
              <span className={`mt-0.5 w-4 h-4 rounded-full text-[10px] flex items-center justify-center shrink-0 text-white ${
                c.status === 'PASS' ? 'bg-emerald-600' : c.status === 'WARN' ? 'bg-amber-600' : 'bg-rose-600'
              }`}>
                {c.status === 'PASS' ? '✓' : c.status === 'WARN' ? '!' : '×'}
              </span>
              <span><strong>{c.label}:</strong> <span className="text-slate-300">{c.detail}</span></span>
            </div>
          ))}
        </div>

        <div className="flex justify-between text-[12px] border-t border-slate-800 pt-2">
          <span className={mutedClass}>Entry {fmtPrice(entry.entryPrice)} · SL {fmtPrice(entry.stopLoss)} · TP {fmtPrice(entry.takeProfit)}</span>
          <strong>Risiko ${entry.riskUsd.toFixed(2)}</strong>
        </div>
        {entry.waStatus && (
          <p className="text-[11px] text-slate-400">
            WhatsApp grup: {entry.waStatus === 'SENT' ? 'snapshot + alasan terkirim'
              : entry.waStatus === 'QUEUED' ? 'snapshot + alasan dalam antrean kirim'
              : entry.waStatus === 'FAILED' ? `snapshot gagal terkirim${entry.waError ? ` — ${entry.waError}` : ''}`
              : entry.waStatus === 'SKIPPED_PREF' ? 'tidak dikirim (notifikasi scanner mati di Pengaturan)'
              : 'tidak dikirim (grup WhatsApp belum dipilih)'}
          </p>
        )}
        {aiText && (
          <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 text-[12px] leading-relaxed whitespace-pre-wrap">
            {aiText}
          </div>
        )}

        <div className="flex gap-2">
          {entry.status === 'PENDING_APPROVAL' ? (
            <>
              <button type="button" onClick={() => onReject?.(entry)}
                className="flex-1 py-2.5 rounded-lg border border-slate-700 font-semibold text-sm">
                Lewati
              </button>
              <button type="button" disabled={secondsLeft <= 0} onClick={() => onApprove?.(entry)}
                className="flex-[2] py-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white font-bold text-sm">
                Buka Posisi · {secondsLeft} dtk
              </button>
            </>
          ) : (
            <button type="button" onClick={onClose}
              className="flex-1 py-2.5 rounded-lg bg-amber-500 hover:bg-amber-400 text-black font-bold text-sm">
              Tutup
            </button>
          )}
          {onAnalyzeAi && (
            <button type="button" disabled={aiLoading} onClick={() => onAnalyzeAi(entry)}
              className="flex-1 py-2.5 rounded-lg border border-amber-500/50 text-amber-300 font-semibold text-sm disabled:opacity-40 inline-flex items-center justify-center gap-1.5">
              <Sparkles className="w-4 h-4" /> {aiLoading ? 'Menganalisis…' : 'Analisis Mira AI'}
            </button>
          )}
        </div>
        <p className="text-[10px] text-slate-500 text-center">
          Skor kualitas sinyal, bukan peluang menang dan bukan janji profit.
        </p>
      </div>
    </div>
  );
};

// --- Jurnal scanner --------------------------------------------------------------

export const ScannerJournal: React.FC<{
  entries: ScannerJournalEntry[];
  onOpenEntry: (entry: ScannerJournalEntry) => void;
  language: Language;
}> = ({ entries, onOpenEntry, language }) => {
  if (entries.length === 0) return null;
  return (
    <div className="rounded-xl border border-amber-500/30 bg-[#0B0F17] text-slate-100 p-4 space-y-2">
      <div className="flex items-center gap-1">
        <div className="text-sm font-bold text-amber-300">
          {language === 'id' ? 'Jurnal Scanner Pro' : 'Scanner Pro Journal'}
        </div>
        <HelpTip topic={HELP_TOPICS.scannerJournal} />
      </div>
      <div className="space-y-1.5 max-h-72 overflow-y-auto">
        {entries.slice(0, 30).map((e) => (
          <button key={e.id} type="button" onClick={() => onOpenEntry(e)}
            className="w-full text-left rounded-lg border border-slate-800 hover:border-amber-500/50 px-3 py-2">
            <div className="flex justify-between gap-2 text-[12px]">
              <span className="font-semibold">
                {scannerStatusLabel(e.status)} · {e.symbol} {e.timeframe} {e.side}
              </span>
              <span className="font-mono-num text-amber-300">{e.score}/100</span>
            </div>
            <div className="text-[11px] text-slate-400">
              {e.strategyName} · {e.executionMode === 'demo' ? 'Demo' : 'Real'} ·{' '}
              {new Date(e.createdAt).toLocaleString(getDisplayLocale(), { timeZone: 'Asia/Jakarta' })} WIB
              {e.outcomePnl !== undefined
                ? ` · hasil ${formatMoney(e.outcomePnl, { signed: true, currency: 'USD' })}`
                : ''}
              {e.waStatus === 'FAILED' ? ' · WA snapshot gagal' : e.waStatus === 'SENT' ? ' · WA snapshot terkirim' : ''}
            </div>
          </button>
        ))}
      </div>
    </div>
  );
};
