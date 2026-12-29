import React from 'react';
import { formatRupiah } from '../utils/money';
import {
  Check,
  X,
  ShieldCheck,
  ExternalLink,
  CreditCard,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import {
  EXNESS_PARTNER_REGISTER_URL,
  PLAN_QUOTAS,
  planAccountLimitText,
  type BillingCycle,
  type Language,
  type PlanId,
  type SubscriptionInvoice,
} from '../types/trading';
import { t } from '../i18n/translations';
import { evaluatePlanValidity } from '../utils/planValidity';
import { HelpTip } from './HelpTip';
import { HELP_TOPICS } from './helpContent';

interface UsagePlanViewProps {
  planId: PlanId;
  billingCycle: BillingCycle;
  onChangeBillingCycle: (cycle: BillingCycle) => void;
  onSelectPlan: (id: PlanId) => void;
  traderAccountsUsed: number;
  activeBotsUsed: number;
  aiAgentUsed: number;
  language: Language;
  subscriptionExpiresAtMs?: number | null;
  firstLiveConnectedAtMs?: number | null;
  activeInvoice: SubscriptionInvoice | null;
  subscriptionInvoices: SubscriptionInvoice[];
  checkoutLoadingPlan: PlanId | null;
  verifyingTransactionId: string | null;
  paymentError: string | null;
  onVerifyInvoice: (transactionId: string) => void;
  /** Promo Basic Rp49.000 bulan pertama, hanya pengguna baru. */
  basicPromoEligible?: boolean;
  onClearActiveInvoice: () => void;
  onOpenLiveConnect?: () => void;
}

function formatIdr(amount: number): string {
  return formatRupiah(amount);
}

function formatDate(ms: number, lang: Language): string {
  return new Date(ms).toLocaleDateString(lang === 'id' ? 'id-ID' : 'en-US', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  });
}

function formatDateTime(ms: number, lang: Language): string {
  return new Date(ms).toLocaleString(lang === 'id' ? 'id-ID' : 'en-US', {
    day: '2-digit',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function getSafeCheckoutHref(url: string): string | null {
  try {
    const parsed = new URL(url);
    return parsed.protocol === 'https:' ? parsed.toString() : null;
  } catch {
    return null;
  }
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
  subscriptionExpiresAtMs,
  firstLiveConnectedAtMs,
  activeInvoice,
  subscriptionInvoices,
  checkoutLoadingPlan,
  verifyingTransactionId,
  paymentError,
  onVerifyInvoice,
  basicPromoEligible = true,
  onClearActiveInvoice,
  onOpenLiveConnect,
}) => {
  const isId = language === 'id';
  const activeQuota = PLAN_QUOTAS[planId];
  const planValidity = evaluatePlanValidity({
    planId,
    billingCycle,
    firstLiveConnectedAtMs: firstLiveConnectedAtMs ?? null,
    subscriptionExpiresAtMs: subscriptionExpiresAtMs ?? null,
    language,
  });

  const meters = [
    {
      label: `${t(language, 'traderAccountsLabel')} (${planAccountLimitText(activeQuota, language)})`,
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

  const hasActivePaidPeriod =
    typeof subscriptionExpiresAtMs === 'number' && subscriptionExpiresAtMs > Date.now();

  return (
    <div className="space-y-5">
      {/* Top Current Usage Meter Strip */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-1">
              <h1 className="font-display font-bold text-lg text-slate-900 dark:text-slate-100">
                {t(language, 'choosePlanTitle')}
              </h1>
              <HelpTip topic={HELP_TOPICS.usagePlan} />
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
              {isId ? 'Kuota akun, bot, Agen AI, GRID.' : 'Account, bot, AI Agent, GRID quotas.'}
            </p>
          </div>

          <div className="flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onChangeBillingCycle('1M')}
              className={`px-3.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                billingCycle === '1M'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t(language, 'month1')}
            </button>
            <button
              type="button"
              onClick={() => onChangeBillingCycle('12M')}
              className={`px-3.5 py-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap cursor-pointer ${
                billingCycle === '12M'
                  ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400'
              }`}
            >
              {t(language, 'months12')} (-20%)
            </button>
          </div>
        </div>

        {/* Live Quota Progress Bars & Plan Validity */}
        <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
          <div className="text-xs font-medium text-slate-700 dark:text-slate-300 flex flex-wrap items-center justify-between gap-2">
            <span>{t(language, 'currentUsageTitle')}</span>
            <div className="flex items-center gap-2 text-xs">
              <span className="font-mono-num text-emerald-600 dark:text-emerald-400 font-semibold">
                {activeQuota.name}
              </span>
              <span aria-hidden="true" className="text-slate-400">·</span>
              <span
                className={`font-mono-num ${
                  planValidity.status === 'ACTIVE'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : planValidity.status === 'EXPIRED'
                      ? 'text-rose-500'
                      : 'text-amber-600 dark:text-amber-400'
                }`}
              >
                {planValidity.headline}
              </span>
            </div>
          </div>

          {/* Dedicated Plan Validity Row */}
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="space-y-0.5 min-w-0">
              <div className="flex items-center gap-2 text-xs font-medium text-slate-900 dark:text-slate-100">
                <Clock
                  className={`w-3.5 h-3.5 shrink-0 ${
                    planValidity.status === 'ACTIVE'
                      ? 'text-emerald-500'
                      : planValidity.status === 'EXPIRED'
                        ? 'text-rose-500'
                        : 'text-amber-500'
                  }`}
                />
                <span>{isId ? 'Masa Berlaku Paket' : 'Plan Validity'}:</span>
                <span className="font-mono-num font-semibold">{planValidity.headline}</span>
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {planValidity.status === 'EXPIRED'
                  ? isId
                    ? 'Bot berhenti. Posisi terbuka tidak ditutup paksa.'
                    : 'Bots stop. Open positions are not force-closed.'
                  : planValidity.status === 'PENDING_LIVE'
                    ? isId
                      ? 'Mulai saat akun live pertama tersambung.'
                      : 'Starts on first live account connection.'
                    : planValidity.startsAtMs
                      ? isId
                        ? `Sejak koneksi live pertama: ${formatDate(planValidity.startsAtMs, language)}`
                        : `Since first live connection: ${formatDate(planValidity.startsAtMs, language)}`
                      : isId
                        ? `Paket aktif ${planValidity.durationDays} hari.`
                        : `${planValidity.durationDays}-day plan active.`}
              </p>
            </div>

            {planValidity.status === 'PENDING_LIVE' && onOpenLiveConnect && (
              <button
                type="button"
                onClick={onOpenLiveConnect}
                className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium whitespace-nowrap shrink-0 cursor-pointer transition-colors"
              >
                {isId ? 'Hubungkan Akun Live' : 'Connect Live Account'}
              </button>
            )}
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
          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            {isId ? 'Akun demo memakai 1 slot kuota.' : 'Demo uses 1 account quota slot.'}
          </p>
        </div>
      </div>

      {/* Payment Error Alert */}
      {paymentError && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-500/10 p-4 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
          <AlertCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
          <div className="space-y-1 min-w-0">
            <div className="font-semibold">
              {isId ? 'Pembayaran QRIS Memerlukan Perhatian' : 'QRIS Payment Notice'}
            </div>
            <p className="leading-relaxed">{paymentError}</p>
          </div>
        </div>
      )}

      {/* Panel checkout QRIS GoPay Merchant */}
      {activeInvoice && (
        <div className="rounded-xl border border-emerald-500/40 bg-white dark:bg-[#111827] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-semibold">
                <CreditCard className="w-4 h-4" />
                <span>
                  {isId ? 'Tagihan QRIS GoPay Merchant' : 'GoPay Merchant QRIS Invoice'}
                </span>
                <HelpTip topic={HELP_TOPICS.usagePlanPayment} />
              </div>
              <div className="font-display font-bold text-base text-slate-900 dark:text-white">
                {PLAN_QUOTAS[activeInvoice.planId].name} Plan ·{' '}
                {activeInvoice.billingCycle === '12M' ? t(language, 'months12') : t(language, 'month1')}
              </div>
              <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                ID: {activeInvoice.transactionId} · Ref: {activeInvoice.externalId}
              </div>
            </div>

            <div className="text-right space-y-1">
              <div className="font-mono-num font-bold text-lg text-slate-900 dark:text-white">
                {formatIdr(activeInvoice.amountIdr)}
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-medium">
                {activeInvoice.status === 'PAID' ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {isId ? 'Pembayaran Lunas' : 'Payment Paid'}
                    </span>
                  </>
                ) : activeInvoice.status === 'EXPIRED' || activeInvoice.status === 'FAILED' ? (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
                    <span className="text-rose-500">{activeInvoice.status}</span>
                  </>
                ) : (
                  <>
                    <Clock className="w-3.5 h-3.5 text-amber-500" />
                    <span className="text-amber-600 dark:text-amber-400">
                      {isId ? 'Menunggu Pembayaran' : 'Awaiting Payment'}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          {activeInvoice.status === 'PENDING' && activeInvoice.qrSvg && (
            <div className="flex flex-col items-center gap-2 py-2">
              <div
                className="bg-white p-3 rounded-xl [&>svg]:w-[240px] [&>svg]:h-[240px]"
                dangerouslySetInnerHTML={{ __html: activeInvoice.qrSvg }}
              />
              <p className="text-xs font-medium text-slate-600 dark:text-slate-300 text-center leading-relaxed">
                {isId
                  ? `Bayar persis ${formatIdr(activeInvoice.amountIdr)} (kode unik ${activeInvoice.uniqueCode ?? 0}).`
                  : `Pay exactly ${formatIdr(activeInvoice.amountIdr)} (unique code ${activeInvoice.uniqueCode ?? 0}).`}
              </p>
              {activeInvoice.expiresAtMs && (
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  {isId ? 'Berlaku sampai' : 'Valid until'} {formatDateTime(activeInvoice.expiresAtMs, language)}
                </p>
              )}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">

            <button
              type="button"
              onClick={() => onVerifyInvoice(activeInvoice.transactionId)}
              disabled={verifyingTransactionId === activeInvoice.transactionId}
              className="min-h-[44px] px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${
                  verifyingTransactionId === activeInvoice.transactionId ? 'animate-spin' : ''
                }`}
              />
              <span>
                {verifyingTransactionId === activeInvoice.transactionId
                  ? isId
                    ? 'Memeriksa...'
                    : 'Checking...'
                  : isId
                    ? 'Cek Status Pembayaran'
                    : 'Verify Payment Status'}
              </span>
            </button>

            <button
              type="button"
              onClick={onClearActiveInvoice}
              className="min-h-[44px] px-3 py-2 rounded-lg text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
            >
              {isId ? 'Tutup' : 'Dismiss'}
            </button>
          </div>
        </div>
      )}

      {/* 3 Plan Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        {(['BASIC', 'ADVANCED', 'PRO'] as PlanId[]).map((id) => {
          const plan = PLAN_QUOTAS[id];
          const isCurrent = planId === id;
          const isFreePromo = id === 'BASIC' && billingCycle === '1M' && basicPromoEligible;
          const monthlyRate =
            billingCycle === '12M'
              ? plan.price12MIdr
              : id === 'BASIC' && !basicPromoEligible
                ? plan.regularPrice1MIdr
                : plan.price1MIdr;
          const totalPayable =
            billingCycle === '12M' ? plan.regularPrice1MIdr * 10 : monthlyRate;
          const isBusy = checkoutLoadingPlan === id;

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
                      {isFreePromo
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
                      {formatIdr(monthlyRate)}
                      <span className="text-xs font-normal text-slate-500 ml-1">
                        {t(language, 'perMonth')}
                      </span>
                    </div>
                    {isFreePromo && (
                      <div className="text-[11px] font-mono-num text-slate-400 line-through">
                        {formatIdr(plan.regularPrice1MIdr)}
                      </div>
                    )}
                    {isFreePromo ? (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {t(language, 'firstMonthFree')}
                      </div>
                    ) : (
                      billingCycle === '12M' && (
                        <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                          {isId ? 'Total:' : 'Total:'} {formatIdr(totalPayable)}
                        </div>
                      )
                    )}
                  </div>
                </div>

                <p className="text-xs text-slate-500 dark:text-slate-400 pb-3 border-b border-slate-100 dark:border-slate-800">
                  {tagline}
                  {id === 'BASIC' && (
                    <span className="block mt-1 text-amber-600 dark:text-amber-400">
                      {isId ? (
                        <>
                          <span className="block">Promo baru: Rp49.000 bulan pertama (1 demo + 1 real).</span>
                          <span className="block">Lanjut Basic reguler Rp309.000/bulan, bisa diperpanjang.</span>
                        </>
                      ) : (
                        <>
                          <span className="block">New-user promo: Rp49,000 first month (1 demo + 1 real).</span>
                          <span className="block">Then regular Basic Rp309,000/month, renewable.</span>
                        </>
                      )}
                    </span>
                  )}
                </p>

                {/* Feature & Limit Rows */}
                <ul className="space-y-3 text-xs">
                  <li className="flex items-center gap-3">
                    <span className="w-6 font-mono-num font-bold text-slate-900 dark:text-white text-right">
                      {plan.maxTraderAccounts}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">
                      {t(language, 'traderAccountsLabel')} — {plan.maxDemoAccounts} demo + {plan.maxRealAccounts} real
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
                    <span className="w-6 font-mono-num font-bold text-slate-900 dark:text-white text-right">
                      {plan.maxEntryConfirmations}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">
                      {language === 'id'
                        ? 'konfirmasi entry bot kustom'
                        : 'custom bot entry confirmations'}
                    </span>
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="w-6 font-mono-num font-bold text-slate-900 dark:text-white text-right">
                      {plan.maxSavedStrategies}
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">
                      {language === 'id'
                        ? 'strategi kustom tersimpan + riwayat win rate'
                        : 'saved custom strategies + win-rate history'}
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
                      <Check className="w-4 h-4 text-emerald-500" />
                    </span>
                    <span className="text-slate-700 dark:text-slate-200">
                      {language === 'id'
                        ? 'Mira DayTrade: Analisis Live 3 chart + jurnal'
                        : 'Mira DayTrade: 3-chart Live Analysis + journal'}
                    </span>
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="w-6 flex justify-end">
                      {id !== 'BASIC' ? (
                        <Check className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <X className="w-4 h-4 text-slate-400" />
                      )}
                    </span>
                    <span
                      className={
                        id !== 'BASIC'
                          ? 'text-slate-700 dark:text-slate-200'
                          : 'text-slate-400 dark:text-slate-500'
                      }
                    >
                      {language === 'id'
                        ? 'Time Machine + eksekusi demo/real per approval + snapshot WA'
                        : 'Time Machine + demo/real execution per approval + WA snapshot'}
                    </span>
                  </li>
                  <li className="flex items-center gap-3">
                    <span className="w-6 flex justify-end">
                      {id === 'PRO' ? (
                        <Check className="w-4 h-4 text-emerald-500" />
                      ) : (
                        <X className="w-4 h-4 text-slate-400" />
                      )}
                    </span>
                    <span
                      className={
                        id === 'PRO'
                          ? 'text-slate-700 dark:text-slate-200'
                          : 'text-slate-400 dark:text-slate-500'
                      }
                    >
                      Mira AI Scanner Pro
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
                type="button"
                onClick={() => onSelectPlan(id)}
                disabled={checkoutLoadingPlan !== null}
                className={`mt-6 w-full min-h-[44px] py-2.5 px-4 rounded-lg text-xs font-medium transition-colors inline-flex items-center justify-center gap-2 ${
                  isCurrent
                      ? 'border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 cursor-pointer'
                      : 'bg-emerald-600 hover:bg-emerald-500 text-white cursor-pointer disabled:opacity-60'
                }`}
              >
                {isBusy && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                <span>
                  {isBusy
                    ? isId
                      ? 'Membuat Tagihan...'
                      : 'Creating Invoice...'
                    : isFreePromo && !isCurrent
                      ? t(language, 'getFreeBtn')
                      : isCurrent
                        ? isId
                          ? 'Perpanjang via QRIS'
                          : 'Renew via QRIS'
                        : isId
                          ? 'Bayar via QRIS GoPay'
                          : 'Pay via GoPay QRIS'}
                </span>
              </button>
            </div>
          );
        })}
      </div>

      {/* Riwayat tagihan langganan */}
      {subscriptionInvoices.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
          <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
            {isId ? 'Riwayat Tagihan Langganan (QRIS)' : 'Subscription Billing History (QRIS)'}
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {subscriptionInvoices.map((inv) => {
              const safeUrl = getSafeCheckoutHref(inv.checkoutUrl);
              return (
                <div
                  key={inv.transactionId}
                  className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                >
                  <div className="space-y-0.5 min-w-0">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {PLAN_QUOTAS[inv.planId].name} ·{' '}
                      {inv.billingCycle === '12M' ? t(language, 'months12') : t(language, 'month1')}
                    </div>
                    <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                      {formatDateTime(inv.createdAtMs, language)} · {inv.transactionId}
                    </div>
                  </div>

                  <div className="flex items-center gap-3 shrink-0">
                    <div className="text-right">
                      <div className="font-mono-num font-semibold text-slate-900 dark:text-white">
                        {formatIdr(inv.amountIdr)}
                      </div>
                      <div
                        className={`text-[11px] font-medium ${
                          inv.status === 'PAID'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : inv.status === 'PENDING'
                              ? 'text-amber-600 dark:text-amber-400'
                              : 'text-rose-500'
                        }`}
                      >
                        {inv.status === 'PAID'
                          ? isId
                            ? 'Lunas'
                            : 'Paid'
                          : inv.status === 'PENDING'
                            ? isId
                              ? 'Menunggu'
                              : 'Pending'
                            : inv.status}
                      </div>
                    </div>

                    {inv.status === 'PENDING' && (
                      <div className="flex items-center gap-1.5">
                        {safeUrl && (
                          <a
                            href={safeUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-medium"
                          >
                            {isId ? 'Bayar' : 'Pay'}
                          </a>
                        )}
                        <button
                          type="button"
                          onClick={() => onVerifyInvoice(inv.transactionId)}
                          disabled={verifyingTransactionId === inv.transactionId}
                          className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-[11px] font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                        >
                          {verifyingTransactionId === inv.transactionId
                            ? '...'
                            : isId
                              ? 'Cek'
                              : 'Check'}
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Verified Payment Notice */}
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <CreditCard className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        <span>
          {isId
            ? 'QRIS ke GoPay Merchant MiraTrade. Paket aktif otomatis.'
            : 'QRIS to MiraTrade GoPay Merchant. Plan activates automatically.'}
        </span>
        <HelpTip topic={HELP_TOPICS.usagePlanPayment} />
      </div>

      {import.meta.env.VITE_MIRAPAY_WA_NUMBER ? (
        <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
          <span>
            {isId
              ? 'Ada pertanyaan seputar transaksi MiraPay?'
              : 'Questions about a MiraPay transaction?'}
          </span>
          <a
            href={`https://wa.me/${import.meta.env.VITE_MIRAPAY_WA_NUMBER}?text=${encodeURIComponent('Halo Mira Hub, saya mau bertanya seputar transaksi MiraPay.')}`}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-medium text-emerald-600 dark:text-emerald-400 underline"
          >
            <span>{isId ? 'Chat Mira Hub di WhatsApp' : 'Chat Mira Hub on WhatsApp'}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      ) : null}

      <div className="flex items-center justify-center text-xs text-slate-500 dark:text-slate-400">
        <a href="/privacy" target="_blank" rel="noopener noreferrer" className="font-medium underline">
          {isId ? 'Kebijakan Privasi' : 'Privacy Policy'}
        </a>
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
