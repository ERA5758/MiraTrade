import React from 'react';
import { ShieldCheck, ShieldAlert, Clock, Zap } from 'lucide-react';
import type { Language, NewsEvent, ProtectionStatus } from '../types/trading';
import { t } from '../i18n/translations';

interface NewsProtectionBarProps {
  protection: ProtectionStatus;
  newsEvents: NewsEvent[];
  simulatedNewsActive: boolean;
  onToggleSimNews: () => void;
  language: Language;
}

export const NewsProtectionBar: React.FC<NewsProtectionBarProps> = ({
  protection,
  newsEvents,
  simulatedNewsActive,
  onToggleSimNews,
  language,
}) => {
  const now = Date.now();

  const formatDelta = (ts: number) => {
    const diffMin = Math.round((ts - now) / 60_000);
    if (diffMin > 0) return `${diffMin}m`;
    if (diffMin === 0) return 'NOW';
    return `${Math.abs(diffMin)}m ago`;
  };

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-4 py-3 space-y-2.5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5 min-w-0">
          {protection.isLocked ? (
            <ShieldAlert className="w-4 h-4 text-amber-500 shrink-0" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
          )}
          <div className="text-xs">
            <span
              className={`font-semibold ${
                protection.isLocked
                  ? 'text-amber-600 dark:text-amber-400'
                  : 'text-emerald-600 dark:text-emerald-400'
              }`}
            >
              {protection.isLocked
                ? t(language, 'protectionLocked')
                : t(language, 'protectionActive')}
            </span>
            {protection.activeEventTitle && (
              <span className="text-slate-500 dark:text-slate-400 ml-2">
                · {protection.activeEventTitle}
              </span>
            )}
          </div>
        </div>

        <button
          onClick={onToggleSimNews}
          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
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

      {/* Horizontal Upcoming Economic Events Strip (unboxed text with typographic separators) */}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80 text-[11px]">
        <span className="inline-flex items-center gap-1 text-slate-500 dark:text-slate-400 font-medium">
          <Clock className="w-3 h-3" />
          {t(language, 'upcomingCalendar')}:
        </span>
        {newsEvents.slice(0, 4).map((ev) => (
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
              {ev.impact === 'HIGH'
                ? t(language, 'impactHigh')
                : ev.impact === 'MEDIUM'
                  ? t(language, 'impactMed')
                  : t(language, 'impactWindow')}
            </span>
            <span className="text-slate-400">·</span>
            <span className="font-sans text-slate-700 dark:text-slate-200">{ev.title}</span>
            <span className="text-slate-500 dark:text-slate-400">({formatDelta(ev.timestamp)})</span>
          </div>
        ))}
      </div>
    </div>
  );
};
