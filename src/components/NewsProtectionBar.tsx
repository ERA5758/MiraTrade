import React, { useMemo, useState } from 'react';
import { ShieldCheck, ShieldAlert, Clock, Zap, Target } from 'lucide-react';
import type { DailyTargetUnit, Language, NewsEvent, ProtectionStatus } from '../types/trading';
import { t } from '../i18n/translations';
import { formatTimeUntilOpen } from '../utils/marketHours';

interface NewsProtectionBarProps {
  protection: ProtectionStatus;
  newsEvents: NewsEvent[];
  simulatedNewsActive: boolean;
  onToggleSimNews: () => void;
  dailyTargetEnabled: boolean;
  dailyTargetUnit: DailyTargetUnit;
  dailyTargetUsd: number;
  dailyTargetPct: number;
  effectiveDailyTargetUsd: number;
  dailyRealizedPnl: number;
  onToggleDailyTarget: () => void;
  language: Language;
}

export const NewsProtectionBar: React.FC<NewsProtectionBarProps> = ({
  protection,
  newsEvents,
  simulatedNewsActive,
  onToggleSimNews,
  dailyTargetEnabled,
  dailyTargetUnit,
  dailyTargetPct,
  effectiveDailyTargetUsd,
  dailyRealizedPnl,
  onToggleDailyTarget,
  language,
}) => {
  const [showAllEvents, setShowAllEvents] = useState(false);
  const now = Date.now();
  const targetHit =
    dailyTargetEnabled && effectiveDailyTargetUsd > 0 && dailyRealizedPnl >= effectiveDailyTargetUsd;
  const isTargetLock = protection.reasonCode === 'DAILY_PROFIT_TARGET' || targetHit;
  const isMarketClosed = protection.reasonCode === 'MARKET_CLOSED';
  const reopenCountdown = isMarketClosed
    ? formatTimeUntilOpen(protection.unlockAt, now, language)
    : '';
  const formattedTargetUsd = Number.isInteger(effectiveDailyTargetUsd)
    ? effectiveDailyTargetUsd.toFixed(0)
    : effectiveDailyTargetUsd.toFixed(2);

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
        return mins > 0 ? `${hrs}${language === 'id' ? 'j' : 'h'} ${mins}m` : `${hrs}${language === 'id' ? 'j' : 'h'}`;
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

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-4 py-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2.5 min-w-0">
          {isTargetLock ? (
            <Target className="w-4 h-4 text-emerald-500 shrink-0" />
          ) : isMarketClosed ? (
            <Clock className="w-4 h-4 text-slate-400 dark:text-slate-400 shrink-0" />
          ) : protection.isLocked ? (
            <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
          )}
          <div className="text-xs">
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
              {isTargetLock
                ? t(language, 'dailyTargetReachedStatus')
                : isMarketClosed
                  ? t(language, 'marketClosedStatus')
                  : protection.isLocked
                    ? t(language, 'protectionLocked')
                    : t(language, 'protectionActive')}
            </span>
            {protection.activeEventTitle && (
              <span className="text-slate-500 dark:text-slate-400 ml-2">
                · {protection.activeEventTitle}
                {reopenCountdown ? ` (${reopenCountdown})` : ''}
              </span>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onToggleDailyTarget}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              dailyTargetEnabled
                ? targetHit
                  ? 'border-emerald-500/50 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                  : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            <Target className="w-3.5 h-3.5" />
            <span>
              {t(language, 'dailyTargetTitle')}:{' '}
              <strong className="font-mono-num">
                {dailyTargetEnabled
                  ? dailyTargetUnit === 'PCT'
                    ? `ON (${dailyTargetPct}% / $${formattedTargetUsd})`
                    : `ON ($${formattedTargetUsd})`
                  : 'OFF'}
              </strong>
            </span>
            <span className="text-[11px] font-mono-num opacity-80">
              ({dailyRealizedPnl >= 0 ? `+$${dailyRealizedPnl.toFixed(2)}` : `-$${Math.abs(dailyRealizedPnl).toFixed(2)}`})
            </span>
          </button>

          <button
            onClick={onToggleSimNews}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
              simulatedNewsActive
                ? 'border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                : 'border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-300'
            }`}
          >
            <Zap className="w-3.5 h-3.5" />
            <span>
              {simulatedNewsActive ? t(language, 'clearSimNewsBtn') : t(language, 'simulateNewsBtn')}
            </span>
          </button>
        </div>
      </div>

      {/* Horizontal Upcoming Economic Events Strip (Live feed + NY 17:00 Rollover windows) */}
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px]">
        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 font-medium">
          <Clock className="w-3 h-3" />
          {t(language, 'upcomingCalendar')}:
        </span>
        {visibleEvents.length === 0 ? (
          <span className="text-slate-500 dark:text-slate-400">
            {language === 'id'
              ? 'Tidak ada rilis berdampak tinggi/menengah dalam waktu dekat.'
              : 'No high/medium impact releases in the immediate window.'}
          </span>
        ) : (
          visibleEvents.map((ev) => (
            <div key={ev.id} className="flex items-center gap-1.5 font-mono-num">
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
    </div>
  );
};
