import React, { useMemo, useState } from 'react';
import { getDisplayLocale } from '../i18n/language';
import { accountCurrencySymbol, formatMoney } from '../utils/money';
import { ShieldCheck, ShieldAlert, Clock, Zap, Target, SlidersHorizontal } from 'lucide-react';
import type {
  DailyTargetUnit,
  GlobalDailyTargetConfig,
  Language,
  NewsEvent,
  ProtectionStatus,
} from '../types/trading';
import { t } from '../i18n/translations';
import { formatTimeUntilOpen } from '../utils/marketHours';
import { HelpTip } from './HelpTip';
import { HELP_TOPICS } from './helpContent';

interface NewsProtectionBarProps {
  protection: ProtectionStatus;
  newsEvents: NewsEvent[];
  simulatedNewsActive: boolean;
  onToggleSimNews: () => void;
  accountScopeLabel: string;
  accountIsReal: boolean;
  accountBalance: number;
  activeAccountBotCount: number;
  sumOfBotTargetsUsd: number;
  globalTarget: GlobalDailyTargetConfig;
  effectiveGlobalTargetUsd: number;
  accountDailyRealizedPnl: number;
  accountDailyBotPnl: number;
  maxLossHit: boolean;
  serverGuard?: any;
  onUpdateGlobalTarget: (next: GlobalDailyTargetConfig) => void;
  language: Language;
}

export const NewsProtectionBar: React.FC<NewsProtectionBarProps> = ({
  protection,
  newsEvents,
  simulatedNewsActive,
  onToggleSimNews,
  accountScopeLabel,
  accountIsReal,
  accountBalance,
  activeAccountBotCount,
  sumOfBotTargetsUsd,
  globalTarget,
  effectiveGlobalTargetUsd,
  accountDailyRealizedPnl,
  accountDailyBotPnl,
  maxLossHit,
  serverGuard,
  onUpdateGlobalTarget,
  language,
}) => {
  const [showAllEvents, setShowAllEvents] = useState(false);
  const [showCalendar, setShowCalendar] = useState(false);
  const [showTargetEditor, setShowTargetEditor] = useState(false);
  const now = Date.now();
  const targetHit =
    globalTarget.enabled &&
    effectiveGlobalTargetUsd > 0 &&
    accountDailyBotPnl >= effectiveGlobalTargetUsd;
  const isTargetLock = protection.reasonCode === 'DAILY_PROFIT_TARGET' || targetHit;
  const isMarketClosed = protection.reasonCode === 'MARKET_CLOSED';
  const reopenCountdown = isMarketClosed
    ? formatTimeUntilOpen(protection.unlockAt, now, language)
    : '';
  const pctProgress =
    effectiveGlobalTargetUsd > 0
      ? Math.max(0, Math.min(100, (accountDailyBotPnl / effectiveGlobalTargetUsd) * 100))
      : 0;

  const activeAndUpcomingEvents = useMemo(
    () =>
      newsEvents
        .filter((ev) => ev.timestamp >= now - 45 * 60_000)
        .slice()
        .sort((a, b) => a.timestamp - b.timestamp),
    [newsEvents, now]
  );

  const visibleEvents = showAllEvents
    ? activeAndUpcomingEvents.slice(0, 12)
    : activeAndUpcomingEvents.slice(0, 4);

  const formatDelta = (ts: number) => {
    const diffMin = Math.round((ts - now) / 60_000);
    if (diffMin === 0) return 'NOW';
    if (diffMin > 0) {
      if (diffMin >= 60) {
        const hrs = Math.floor(diffMin / 60);
        const mins = diffMin % 60;
        return mins > 0
          ? `${hrs}${language === 'id' ? 'j' : 'h'} ${mins}m`
          : `${hrs}${language === 'id' ? 'j' : 'h'}`;
      }
      return `${diffMin}m`;
    }
    const pastMin = Math.abs(diffMin);
    return `${pastMin}m ${language === 'id' ? 'lalu' : 'ago'}`;
  };

  const formatClockTime = (ts: number) => {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  };

  const handleToggleTarget = () => {
    onUpdateGlobalTarget({
      ...globalTarget,
      enabled: !globalTarget.enabled,
    });
  };

  const handleMatchBotSum = () => {
    if (sumOfBotTargetsUsd <= 0) return;
    onUpdateGlobalTarget({
      ...globalTarget,
      enabled: true,
      unit: 'USD',
      usd: Number(sumOfBotTargetsUsd.toFixed(2)),
    });
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 sm:px-4 py-3 space-y-2.5 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2.5 min-w-0">
        <div className="flex items-start sm:items-center gap-2 min-w-0 flex-1">
          {isTargetLock ? (
            <Target className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5 sm:mt-0" />
          ) : isMarketClosed ? (
            <Clock className="w-4 h-4 text-slate-400 dark:text-slate-400 shrink-0 mt-0.5 sm:mt-0" />
          ) : protection.isLocked ? (
            <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0 mt-0.5 sm:mt-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5 sm:mt-0" />
          )}
          <div className="text-xs leading-snug min-w-0">
            <span
              className={`font-semibold ${
                isTargetLock
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : isMarketClosed
                    ? 'text-slate-700 dark:text-slate-200'
                    : protection.isLocked
                      ? 'text-amber-600 dark:text-amber-400'
                      : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {maxLossHit
                ? language === 'id'
                  ? 'Maksimal Loss harian tercapai — bot berhenti, posisi bot ditutup'
                  : 'Daily Max Loss reached — bots stopped, bot positions closed'
                : isTargetLock
                ? t(language, 'globalDailyTargetReachedStatus')
                : isMarketClosed
                  ? t(language, 'marketClosedStatus')
                  : protection.isLocked
                    ? t(language, 'protectionLocked')
                    : t(language, 'protectionActive')}
            </span>
            {isTargetLock ? (
              <span className="text-slate-500 dark:text-slate-400 ml-1.5 font-mono-num">
                · {accountScopeLabel} ({formatMoney(effectiveGlobalTargetUsd)})
              </span>
            ) : (
              protection.activeEventTitle && (
                <span className="text-slate-500 dark:text-slate-400 ml-1.5">
                  · {protection.activeEventTitle}
                  {reopenCountdown ? ` (${reopenCountdown})` : ''}
                </span>
              )
            )}
          </div>
          <HelpTip topic={HELP_TOPICS.newsProtection} className="-ml-1" />
        </div>

        {/* Action controls — wraps cleanly on narrow mobile viewports without clipping */}
        <div className="flex flex-wrap items-center gap-1.5 sm:gap-2 w-full sm:w-auto min-w-0">
          <div className="inline-flex items-center rounded-lg border overflow-hidden max-w-full min-w-0 border-slate-200 dark:border-slate-700">
            <button
              type="button"
              onClick={handleToggleTarget}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 text-xs font-medium transition-colors cursor-pointer min-w-0 ${
                globalTarget.enabled
                  ? targetHit
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                    : 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              <Target className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                <span
                  className={`mr-1 px-1 py-0.5 rounded text-[10px] font-mono-num font-semibold ${
                    accountIsReal
                      ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {accountScopeLabel}
                </span>
                <strong className="font-mono-num">
                  {globalTarget.enabled
                    ? globalTarget.unit === 'PCT'
                      ? `${globalTarget.pct}% (${formatMoney(effectiveGlobalTargetUsd)})`
                      : formatMoney(effectiveGlobalTargetUsd)
                    : 'OFF'}
                </strong>
              </span>
              <span className="text-[11px] font-mono-num opacity-80 shrink-0">
                (
                {formatMoney(accountDailyBotPnl, { signed: true })}
                )
              </span>
            </button>
            <button
              type="button"
              onClick={() => setShowTargetEditor((v) => !v)}
              aria-label={t(language, 'globalDailyTargetTitle')}
              title={t(language, 'globalDailyTargetTitle')}
              className={`px-2 py-1.5 sm:py-1 border-l border-slate-200 dark:border-slate-700 transition-colors cursor-pointer shrink-0 ${
                showTargetEditor
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              <SlidersHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>

          <button
            type="button"
            onClick={onToggleSimNews}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 sm:py-1 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              simulatedNewsActive
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            <Zap className="w-3.5 h-3.5 shrink-0" />
            <span>
              {simulatedNewsActive ? t(language, 'clearSimNewsBtn') : t(language, 'simulateNewsBtn')}
            </span>
          </button>
        </div>
      </div>

      {/* Inline Global Account Daily Target Editor */}
      {showTargetEditor && (
        <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/[0.04] dark:bg-emerald-500/[0.06] p-3 space-y-2.5 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <Target className="w-3.5 h-3.5 text-emerald-500" />
                <span>
                  {language === 'id' ? 'Maksimal Profit + Maksimal Loss Harian' : 'Daily Max Profit + Max Loss'} ({accountScopeLabel})
                </span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                {language === 'id'
                  ? `Akun ${accountScopeLabel} · ${activeAccountBotCount} bot aktif`
                  : `${accountScopeLabel} account · ${activeAccountBotCount} active bots`}
              </p>
            </div>
            <button
              type="button"
              onClick={handleToggleTarget}
              className={`px-2.5 py-1 rounded-md text-[11px] font-mono-num font-semibold cursor-pointer ${
                globalTarget.enabled
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
              }`}
            >
              {globalTarget.enabled ? 'ON' : 'OFF'}
            </button>
          </div>

          <div className="flex flex-wrap items-end gap-2">
            <div>
              <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                {language === 'id' ? 'Satuan' : 'Unit'}
              </label>
              <div className="inline-flex rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] p-0.5">
                {(['USD', 'PCT'] as DailyTargetUnit[]).map((u) => (
                  <button
                    key={u}
                    type="button"
                    onClick={() => onUpdateGlobalTarget({ ...globalTarget, unit: u })}
                    className={`px-2.5 py-1 rounded text-[11px] font-mono-num font-semibold cursor-pointer ${
                      globalTarget.unit === u
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {u === 'USD' ? accountCurrencySymbol() : '%'}
                  </button>
                ))}
              </div>
            </div>

            <div className="w-28">
              <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                {globalTarget.unit === 'PCT'
                  ? language === 'id'
                    ? 'Target (%)'
                    : 'Target (%)'
                  : language === 'id'
                    ? `Target (${accountCurrencySymbol()})`
                    : `Target (${accountCurrencySymbol()})`}
              </label>
              <input
                type="number"
                min={globalTarget.unit === 'PCT' ? '0.1' : '1'}
                step={globalTarget.unit === 'PCT' ? '0.5' : '5'}
                value={globalTarget.unit === 'PCT' ? globalTarget.pct : globalTarget.usd}
                onChange={(e) => {
                  const val = Math.max(
                    globalTarget.unit === 'PCT' ? 0.1 : 1,
                    Number(e.target.value) || 0
                  );
                  onUpdateGlobalTarget(
                    globalTarget.unit === 'PCT'
                      ? { ...globalTarget, pct: val }
                      : { ...globalTarget, usd: val }
                  );
                }}
                className="w-full px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 text-xs font-mono-num"
              />
            </div>

            {sumOfBotTargetsUsd > 0 && (
              <button
                type="button"
                onClick={handleMatchBotSum}
                className="px-2.5 py-1.5 rounded-lg border border-emerald-500/40 bg-white dark:bg-[#0B0F17] hover:bg-emerald-500/10 text-[11px] font-medium text-emerald-700 dark:text-emerald-400 cursor-pointer whitespace-nowrap"
              >
                {t(language, 'followBotsSumBtn')} ({formatMoney(sumOfBotTargetsUsd)})
              </button>
            )}

            <div className="flex-1 min-w-[140px] text-right font-mono-num text-[11px] text-slate-600 dark:text-slate-300">
              {globalTarget.unit === 'PCT' && (
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {globalTarget.pct}% × {formatMoney(accountBalance)} = {formatMoney(effectiveGlobalTargetUsd)}
                </div>
              )}
              <div>
                {formatMoney(accountDailyBotPnl, { signed: true })}{' '}
                / {formatMoney(effectiveGlobalTargetUsd)}
              </div>
            </div>
          </div>

          {globalTarget.enabled && effectiveGlobalTargetUsd > 0 && (
            <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${pctProgress}%` }}
              />
            </div>
          )}

          {/* Maksimal Loss harian — satu panel dengan Target Harian */}
          <div className="border-t border-slate-200 dark:border-slate-700 pt-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="font-semibold text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                <ShieldAlert className="w-3.5 h-3.5 text-rose-500" />
                <span>
                  {language === 'id' ? 'Maksimal Loss Harian' : 'Daily Max Loss'} ({accountScopeLabel})
                </span>
              </div>
              <button
                type="button"
                onClick={() =>
                  onUpdateGlobalTarget({
                    ...globalTarget,
                    maxLossEnabled: !globalTarget.maxLossEnabled,
                  })
                }
                className={`px-2.5 py-1 rounded-md text-[11px] font-mono-num font-semibold cursor-pointer ${
                  globalTarget.maxLossEnabled
                    ? 'bg-rose-600 text-white'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                {globalTarget.maxLossEnabled ? 'ON' : 'OFF'}
              </button>
            </div>
            <div className="flex flex-wrap items-end gap-2">
              <div className="w-36">
                <label className="block text-[10px] text-slate-500 dark:text-slate-400 mb-1">
                  {language === 'id'
                    ? `Maksimal loss (${accountCurrencySymbol()})`
                    : `Max loss (${accountCurrencySymbol()})`}
                </label>
                <input
                  type="number"
                  min="0"
                  step="1000"
                  value={globalTarget.maxLoss ?? 0}
                  onChange={(e) =>
                    onUpdateGlobalTarget({
                      ...globalTarget,
                      maxLoss: Math.max(0, Number(e.target.value) || 0),
                    })
                  }
                  className="w-full px-2.5 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 text-xs font-mono-num"
                />
              </div>
              <div className="flex-1 min-w-[160px] text-right font-mono-num text-[11px] text-slate-600 dark:text-slate-300">
                {globalTarget.maxLossEnabled && (globalTarget.maxLoss ?? 0) > 0 ? (
                  <span className={maxLossHit ? 'text-rose-600 dark:text-rose-400 font-semibold' : ''}>
                    {formatMoney(accountDailyBotPnl, { signed: true })} / -
                    {formatMoney(globalTarget.maxLoss ?? 0)}
                    {maxLossHit
                      ? language === 'id'
                        ? ' · tercapai'
                        : ' · reached'
                      : ''}
                  </span>
                ) : (
                  <span>
                    {language === 'id'
                      ? 'Nonaktif (0 = mati)'
                      : 'Inactive (0 = off)'}
                  </span>
                )}
              </div>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              {language === 'id'
                ? 'Dihitung dari P&L tertutup bot hari ini (WIB) + floating posisi bot terbuka di akun ini. Bila mencapai batas, bot berhenti membuka posisi baru dan posisi bot ditutup. Posisi manual tanpa bot tidak dihitung dan tidak ditutup. Reset besok 00.00 WIB.'
                : 'Calculated from today (WIB) closed bot P&L + floating open bot positions on this account. When reached, bots stop opening new positions and bot positions are closed. Manual positions are not counted or closed. Resets tomorrow 00.00 WIB.'}
            </p>
            {accountIsReal && (
              <p className="text-[11px] font-mono-num text-slate-600 dark:text-slate-300">
                {language === 'id' ? 'Penjaga server: ' : 'Server guard: '}
                {serverGuard
                  ? serverGuard.locked
                    ? `${language === 'id' ? 'TERKUNCI hari ini' : 'LOCKED today'} · ${serverGuard.hit === 'LOSS' ? 'Maksimal Loss' : serverGuard.hit === 'PROFIT' ? 'Maksimal Profit' : ''}${serverGuard.lockLimit ? ` ${formatMoney(serverGuard.lockLimit)}` : ''}${serverGuard.lockPnl != null ? ` · P&L saat kunci ${formatMoney(serverGuard.lockPnl, { signed: true })}` : ''} · ${language === 'id' ? 'batas server sekarang' : 'server limits now'} profit ${formatMoney(serverGuard.profitLimit ?? 0)} / loss ${formatMoney(serverGuard.lossLimit ?? 0)} · P&L bot ${formatMoney(serverGuard.dailyPnl ?? 0, { signed: true })}`
                    : serverGuard.active
                      ? serverGuard.readable
                        ? `${language === 'id' ? 'aktif' : 'active'} · P&L ${formatMoney(serverGuard.dailyPnl ?? 0, { signed: true })} · ${language === 'id' ? 'cek terakhir' : 'last check'} ${serverGuard.lastCheckAt ? new Date(serverGuard.lastCheckAt).toLocaleTimeString(getDisplayLocale(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }) : '-'}`
                        : (language === 'id' ? 'aktif, belum bisa membaca data akun' : 'active, cannot read account data yet')
                      : (language === 'id' ? 'nonaktif' : 'inactive')
                  : (language === 'id' ? 'menyinkronkan…' : 'syncing…')}
              </p>
            )}
          </div>
        </div>
      )}

      <button type="button" onClick={() => setShowCalendar((v) => !v)} aria-expanded={showCalendar} className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer">
        {language === 'id' ? `Kalender ekonomi (Lanjutan) ${showCalendar ? '▲' : '▼'}` : `Economic calendar (Advanced) ${showCalendar ? '▲' : '▼'}`}
      </button>
      {showCalendar && (
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px]">
        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 font-medium">
          <Clock className="w-3 h-3 shrink-0" />
          {t(language, 'upcomingCalendar')}:
        </span>
        {visibleEvents.length === 0 ? (
          <span className="text-slate-500 dark:text-slate-400">
            {language === 'id'
              ? 'Tidak ada rilis berdampak dekat'
              : 'No major releases soon'}
          </span>
        ) : (
          visibleEvents.map((ev) => (
            <div key={ev.id} className="flex flex-wrap items-center gap-1.5 font-mono-num">
              <span
                className={
                  ev.impact === 'HIGH'
                    ? 'text-rose-600 dark:text-rose-400 font-semibold'
                    : ev.impact === 'MEDIUM'
                      ? 'text-amber-600 dark:text-amber-400 font-semibold'
                      : 'text-sky-600 dark:text-sky-400 font-semibold'
                }
              >
                {ev.currency && ev.currency !== 'ALL' ? `${ev.currency} ` : ''}
                {ev.impact === 'HIGH'
                  ? t(language, 'impactHigh')
                  : ev.impact === 'MEDIUM'
                    ? t(language, 'impactMed')
                    : t(language, 'impactWindow')}
              </span>
              <span className="text-slate-400">·</span>
              <span className="font-sans text-slate-700 dark:text-slate-200">{ev.title}</span>
              {ev.forecast && ev.forecast !== '-' && (
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  [{ev.forecast}]
                </span>
              )}
              <span className="text-slate-500 dark:text-slate-400">
                ({formatClockTime(ev.timestamp)} · {formatDelta(ev.timestamp)})
              </span>
            </div>
          ))
        )}
        {activeAndUpcomingEvents.length > 4 && (
          <button
            type="button"
            onClick={() => setShowAllEvents((v) => !v)}
            className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
          >
            {showAllEvents
              ? language === 'id'
                ? 'Ringkas'
                : 'Show less'
              : language === 'id'
                ? `Lihat semua (${Math.min(activeAndUpcomingEvents.length, 12)})`
                : `Show all (${Math.min(activeAndUpcomingEvents.length, 12)})`}
          </button>
        )}
      </div>
      )}
    </div>
  );
};
