import React from 'react';
import { Check, X, ShieldCheck, ExternalLink } from 'lucide-react';
import {
  EXNESS_PARTNER_REGISTER_URL,
  PLAN_QUOTAS,
  type BillingCycle,
  type Language,
  type PlanId,
} from '../types/trading';
import { t } from '../i18n/translations';

interface UsagePlanViewProps {
  planId: PlanId;
  billingCycle: BillingCycle;
  onChangeBillingCycle: (cycle: BillingCycle) => void;
  onSelectPlan: (id: PlanId) => void;
  traderAccountsUsed: number;
  activeBotsUsed: number;
  aiAgentUsed: number;
  language: Language;
}

function formatIdr(amount: number): string {
  return `Rp ${amount.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export const UsagePlanView: React.FC<UsagePlanViewProps> = ({
  planId,
  billingCycle,
  onChangeBillingCycle,
  onSelectPlan,
  traderAccountsUsed,
  activeBotsUsed,
  aiAgentUsed,
  language,
}) => {
  const activeQuota = PLAN_QUOTAS[planId];

  const meters = [
    {
      label: t(language, 'traderAccountsLabel'),
      used: traderAccountsUsed,
      max: activeQuota.maxTraderAccounts,
      unit: '',
    },
    {
      label: t(language, 'activeBotsLabel'),
      used: activeBotsUsed,
      max: activeQuota.maxActiveBots,
      unit: '',
    },
    {
      label: t(language, 'aiAgentUsageLabel'),
      used: aiAgentUsed,
      max: activeQuota.maxAiAgentUses,
      unit: 'x',
    },
  ];

  return (
    <div className="space-y-5">
      {/* Top Current Usage Meter Strip */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="font-display font-bold text-lg text-slate-900 dark:text-slate-100">
              {t(language, 'choosePlanTitle')}
            </h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {t(language, 'choosePlanSubtitle')}
            </p>
          </div>

          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            <button
              onClick={() => onChangeBillingCycle('1M')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                billingCycle === '1M'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t(language, 'month1')}
            </button>
            <button
              onClick={() => onChangeBillingCycle('12M')}
              className={`px-3.5 py-1.5 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
                billingCycle === '12M'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t(language, 'months12')} (-20%)
            </button>
          </div>
        </div>

        {/* Live Quota Progress Bars */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
          <div className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center justify-between">
            <span>{t(language, 'currentUsageTitle')}</span>
            <span className="font-mono-num text-emerald-600 dark:text-emerald-400 font-semibold">
              {activeQuota.name}
            </span>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            {meters.map((m) => {
              const pct = Math.min(100, Math.round((m.used / Math.max(1, m.max)) * 100));
              const full = m.used >= m.max;
              return (
                <div key={m.label} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-slate-500 dark:text-slate-400">{m.label}</span>
                    <span
                      className={`font-mono-num font-semibold ${
                        full ? 'text-amber-500' : 'text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {m.used}{m.unit} / {m.max}{m.unit}
                    </span>
                  </div>
                  <div className="h-1.5 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                    <div
                      className={`h-full transition-all ${
                        full ? 'bg-amber-500' : 'bg-emerald-500'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>

      {/* 3 Plan Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        {(['BASIC', 'ADVANCED', 'PRO'] as PlanId[]).map((id) => {
          const plan = PLAN_QUOTAS[id];
          const isCurrent = planId === id;
          const displayPrice =
            billingCycle === '12M' ? plan.price12MIdr : plan.price1MIdr;
          const tagline =
            id === 'BASIC'
              ? t(language, 'basicTagline')
              : id === 'ADVANCED'
                ? t(language, 'advancedTagline')
                : t(language, 'proTagline');

          return (
            <div
              key={id}
              className={`rounded-xl border p-5 flex flex-col justify-between bg-white dark:bg-[#111827] transition-colors ${
                isCurrent
                  ? 'border-emerald-500'
                  : plan.popular
                    ? 'border-slate-300 dark:border-slate-700'
                    : 'border-slate-200 dark:border-slate-800'
              }`}
            >
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="text-xs font-medium text-emerald-600 dark:text-emerald-400 h-4">
                      {id === 'BASIC' && billingCycle === '1M'
                        ? t(language, 'freeLabel')
                        : plan.popular
                          ? t(language, 'popularLabel')
                          : ''}
                    </div>
                    <h2 className="font-display font-bold text-xl text-slate-900 dark:text-white mt-0.5">
                      {plan.name}
                    </h2>
                  </div>

                  <div className="text-right">
                    <div className="font-mono-num font-bold text-base text-slate-900 dark:text-white">
                      {formatIdr(displayPrice)}
                      <span className="text-xs font-normal text-slate-500 ml-1">
                        {t(language, 'perMonth')}
                      </span>
                    </div>
                    {id === 'BASIC' && billingCycle === '1M' && (
                      <div className="text-[11px] font-mono-num text-slate-400 line-through">
                        {formatIdr(plan.regularPrice1MIdr)}
                      </div>
                    )}
                    {id === 'BASIC' && billingCycle === '1M' && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t(language, 'firstMonthFree')}
                      </div>
                    )}
                  </div>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 pb-3 border-b border-slate-100 dark:border-slate-800">
                  {tagline}
                </p>

                {/* Feature & Limit Rows */}
                <ul className="space-y-3 text-xs">
                  <li className="flex items-center gap-3">
                    <span className="w-6 font-mono-num font-bold text-slate-900 dark:text-white text-right">
                      {plan.maxTraderAccounts}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">
                      {t(language, 'traderAccountsLabel')}
                    </span>
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="w-6 font-mono-num font-bold text-slate-900 dark:text-white text-right">
                      {plan.maxActiveBots}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">
                      {t(language, 'activeBotsLabel')}
                    </span>
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="w-6 flex justify-end">
                      <Check className="w-4 h-4 text-emerald-500" />
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">
                      <strong className="font-mono-num">{plan.maxAiAgentUses}x</strong>{' '}
                      {t(language, 'aiAgentUsageLabel')}
                    </span>
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="w-6 flex justify-end">
                      {plan.canCreateGridBot ? (
                        <Check className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <X className="w-4 h-4 text-slate-400" />
                      )}
                    </span>
                    <span
                      className={
                        plan.canCreateGridBot
                          ? 'text-slate-700 dark:text-slate-200'
                          : 'text-slate-400 dark:text-slate-500'
                      }
                    >
                      {t(language, 'createGridBotLabel')}
                    </span>
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="w-6 flex justify-end">
                      {plan.canConnectAnyBroker ? (
                        <Check className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <X className="w-4 h-4 text-slate-400" />
                      )}
                    </span>
                    <span
                      className={
                        plan.canConnectAnyBroker
                          ? 'text-slate-700 dark:text-slate-200'
                          : 'text-slate-400 dark:text-slate-500'
                      }
                    >
                      {t(language, 'connectAnyBrokerLabel')}
                    </span>
                  </li>
                </ul>
              </div>

              <button
                onClick={() => onSelectPlan(id)}
                disabled={isCurrent}
                className={`mt-6 w-full py-2.5 px-4 rounded-lg text-xs font-medium transition-colors ${
                  isCurrent
                    ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30 cursor-default'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                {isCurrent
                  ? t(language, 'activePlanBtn')
                  : id === 'BASIC' && billingCycle === '1M'
                    ? t(language, 'getFreeBtn')
                    : t(language, 'selectPlanBtn')}
              </button>
            </div>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-600 dark:text-slate-300">
        <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
        <span>
          {t(language, 'mandatoryPartnerNotice')}
        </span>
        <a
          href={EXNESS_PARTNER_REGISTER_URL}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400 underline"
        >
          <span>{t(language, 'registerExnessBtn')}</span>
          <ExternalLink className="w-3.5 h-3.5" />
        </a>
      </div>
    </div>
  );
};
