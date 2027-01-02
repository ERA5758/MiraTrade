import React, { useState } from 'react';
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
  Copy,
} from 'lucide-react';
import {
  AUTOPILOT_TOPUP_PACKAGES,
  EXNESS_PARTNER_REGISTER_URL,
  PLAN_QUOTAS,
  USDT_PLAN_PRICING_USD,
  planAccountLimitText,
  type BillingCycle,
  type Language,
  type PlanId,
  type SubscriptionInvoice,
  type UsdtInvoice,
  type UsdtNetwork,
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
  /** Checkout USDT pasar luar negeri (tampil saat bahasa Inggris). */
  activeUsdtInvoice: UsdtInvoice | null;
  usdtInvoices: UsdtInvoice[];
  usdtCheckoutLoadingPlan: PlanId | null;
  onSelectPlanUsdt: (id: PlanId, network: UsdtNetwork) => void;
  onVerifyUsdtInvoice: (transactionId: string) => void;
  onClearUsdtInvoice: () => void;
  /** Top Up Mira Autopilot dari panel Paket (ID QRIS / EN USDT). */
  topupCheckoutLoading: number | null;
  onTopupQris: (decisions: number) => void;
  onTopupUsdt: (decisions: number, network: UsdtNetwork) => void;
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
  activeUsdtInvoice,
  usdtInvoices,
  usdtCheckoutLoadingPlan,
  onSelectPlanUsdt,
  onVerifyUsdtInvoice,
  onClearUsdtInvoice,
  topupCheckoutLoading,
  onTopupQris,
  onTopupUsdt,
  onOpenLiveConnect,
}) => {
  const [usdtNetworkPlan, setUsdtNetworkPlan] = useState<PlanId | null>(null);
  const [topupNetworkDecisions, setTopupNetworkDecisions] = useState<number | null>(null);
  const [copiedLabel, setCopiedLabel] = useState<string | null>(null);
  const copyText = async (label: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedLabel(label);
      window.setTimeout(() => setCopiedLabel(null), 2000);
    } catch {
      setCopiedLabel(null);
    }
  };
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
                {activeInvoice.kind === 'autopilot_topup'
                  ? isId
                    ? `Top Up Mira Autopilot · ${activeInvoice.topupDecisions ?? ''} keputusan Astra`
                    : `Mira Autopilot Top-Up · ${activeInvoice.topupDecisions ?? ''} Astra decisions`
                  : `${PLAN_QUOTAS[activeInvoice.planId].name} Plan · ${activeInvoice.billingCycle === '12M' ? t(language, 'months12') : t(language, 'month1')}`}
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

      {/* Panel checkout USDT (pasar luar negeri) */}
      {activeUsdtInvoice && (
        <div className="rounded-xl border border-amber-500/40 bg-white dark:bg-[#111827] p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="space-y-1">
              <div className="flex items-center gap-2 text-xs text-amber-600 dark:text-amber-400 font-semibold">
                <CreditCard className="w-4 h-4" />
                <span>USDT Invoice · {activeUsdtInvoice.network === 'BEP20' ? 'BNB Smart Chain (BEP20)' : 'Tron (TRC20)'}</span>
              </div>
              <div className="font-display font-bold text-base text-slate-900 dark:text-white">
                {activeUsdtInvoice.kind === 'test'
                  ? 'Test invoice (no plan activation)'
                  : activeUsdtInvoice.kind === 'autopilot_topup'
                    ? `Mira Autopilot Top-Up · ${activeUsdtInvoice.topupDecisions ?? ''} Astra decisions`
                    : `${PLAN_QUOTAS[activeUsdtInvoice.planId].name} Plan · ${activeUsdtInvoice.billingCycle === '12M' ? '12 months' : '1 month'}`}
              </div>
              <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                ID: {activeUsdtInvoice.transactionId}
              </div>
            </div>
            <div className="text-right space-y-1">
              <div className="font-mono-num font-bold text-lg text-slate-900 dark:text-white">
                {activeUsdtInvoice.amountUsdt} USDT
              </div>
              <div className="inline-flex items-center gap-1.5 text-xs font-medium">
                {activeUsdtInvoice.status === 'PAID' ? (
                  <>
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500" />
                    <span className="text-emerald-600 dark:text-emerald-400">Payment confirmed</span>
                  </>
                ) : activeUsdtInvoice.status === 'REVIEW' ? (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 text-amber-500" />
                    <span className="text-amber-600 dark:text-amber-400">Under manual review</span>
                  </>
                ) : activeUsdtInvoice.status === 'EXPIRED' || activeUsdtInvoice.status === 'FAILED' ? (
                  <>
                    <AlertCircle className="w-3.5 h-3.5 text-rose-500" />
                    <span className="text-rose-500">{activeUsdtInvoice.status}</span>
                  </>
                ) : (
                  <>
                    <Clock className="w-3.5 h-3.5 text-amber-500" />
                    <span className="text-amber-600 dark:text-amber-400">Awaiting payment confirmation</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {activeUsdtInvoice.status === 'REVIEW' && activeUsdtInvoice.reviewReason && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">
              {activeUsdtInvoice.reviewReason} Our admin will review this payment manually.
            </div>
          )}

          {activeUsdtInvoice.status === 'PENDING' && (
            <>
              <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs font-medium text-rose-700 dark:text-rose-300 leading-relaxed">
                Send USDT only on the {activeUsdtInvoice.network === 'BEP20' ? 'BNB Smart Chain (BEP20)' : 'Tron (TRC20)'} network
                to the address below. Sending on the wrong network can permanently lose your funds.
                Pay the exact amount including the unique code, otherwise your plan cannot activate automatically.
              </div>
              <div className="flex flex-col items-center gap-3 py-1">
                {activeUsdtInvoice.qrSvg && (
                  <div
                    className="bg-white p-3 rounded-xl [&>svg]:w-[220px] [&>svg]:h-[220px]"
                    dangerouslySetInnerHTML={{ __html: activeUsdtInvoice.qrSvg }}
                  />
                )}
                <div className="w-full space-y-2 text-xs">
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-slate-500 dark:text-slate-400">Receiving address ({activeUsdtInvoice.network})</div>
                      <div className="font-mono-num break-all text-slate-900 dark:text-white">{activeUsdtInvoice.address}</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyText('address', activeUsdtInvoice.address)}
                      className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedLabel === 'address' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                  <div className="flex items-center gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-slate-500 dark:text-slate-400">Exact amount</div>
                      <div className="font-mono-num font-bold text-slate-900 dark:text-white">{activeUsdtInvoice.amountUsdt} USDT</div>
                    </div>
                    <button
                      type="button"
                      onClick={() => void copyText('amount', activeUsdtInvoice.amountUsdt)}
                      className="min-h-[44px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                    >
                      <Copy className="w-3.5 h-3.5" />
                      {copiedLabel === 'amount' ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
                <p className="text-[11px] text-amber-600 dark:text-amber-400">
                  Valid until {formatDateTime(activeUsdtInvoice.expiresAtMs, language)}. Your plan activates
                  automatically after the network confirms the payment.
                </p>
              </div>
            </>
          )}

          {activeUsdtInvoice.status === 'PAID' && activeUsdtInvoice.explorerUrl && (
            <a
              href={activeUsdtInvoice.explorerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 text-xs font-medium text-emerald-600 dark:text-emerald-400 underline"
            >
              View transaction on explorer <ExternalLink className="w-3.5 h-3.5" />
            </a>
          )}

          <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => onVerifyUsdtInvoice(activeUsdtInvoice.transactionId)}
              disabled={verifyingTransactionId === activeUsdtInvoice.transactionId}
              className="min-h-[44px] px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-medium inline-flex items-center justify-center gap-2 transition-colors cursor-pointer disabled:opacity-60"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${verifyingTransactionId === activeUsdtInvoice.transactionId ? 'animate-spin' : ''}`} />
              <span>{verifyingTransactionId === activeUsdtInvoice.transactionId ? 'Checking...' : 'Check payment status'}</span>
            </button>
            <button
              type="button"
              onClick={onClearUsdtInvoice}
              className="min-h-[44px] px-3 py-2 rounded-lg text-xs text-slate-500 hover:text-slate-700 dark:text-slate-400 dark:hover:text-slate-200 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
            Crypto payments are final and non-refundable. This is a subscription for education and
            simulation software, not a trading deposit, and it does not promise profit.
          </p>
        </div>
      )}

      {/* 3 Plan Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-5 items-stretch">
        {(['BASIC', 'ADVANCED', 'PRO'] as PlanId[]).map((id) => {
          const plan = PLAN_QUOTAS[id];
          const isCurrent = planId === id;
          const isFreePromo = isId && id === 'BASIC' && billingCycle === '1M' && basicPromoEligible;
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
                      {isId ? (
                        <>
                          {formatIdr(monthlyRate)}
                          <span className="text-xs font-normal text-slate-500 ml-1">
                            {t(language, 'perMonth')}
                          </span>
                        </>
                      ) : billingCycle === '12M' ? (
                        <>
                          ${USDT_PLAN_PRICING_USD[id]['12M']}
                          <span className="text-xs font-normal text-slate-500 ml-1">/12 months</span>
                        </>
                      ) : (
                        <>
                          ${USDT_PLAN_PRICING_USD[id]['1M']}
                          <span className="text-xs font-normal text-slate-500 ml-1">/month</span>
                        </>
                      )}
                    </div>
                    {!isId && billingCycle === '12M' && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        Pay 10 months, get 12
                      </div>
                    )}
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
                          <span className="block">International price: $19/month (1 demo + 1 real account).</span>
                          <span className="block">Pay with USDT on BEP20 or TRC20.</span>
                        </>
                      )}
                    </span>
                  )}
                </p>

                {/* Fitur terbaru per paket (cocok batas kode/featureFacts) */}
                {(() => {
                  const voiceQuota = id === 'BASIC' ? 20 : id === 'ADVANCED' ? 200 : 1000;
                  const waQuota = id === 'BASIC' ? '500' : id === 'ADVANCED' ? '2.000' : '10.000';
                  const waQuotaEn = id === 'BASIC' ? '500' : id === 'ADVANCED' ? '2,000' : '10,000';
                  type Row = { ok: boolean; badge?: boolean; text: string };
                  const rows: Row[] = [
                    { ok: true, text: isId
                      ? `${plan.maxTraderAccounts} akun trader — ${plan.maxDemoAccounts} demo + ${plan.maxRealAccounts} real (Exness Standard)`
                      : `${plan.maxTraderAccounts} trader accounts — ${plan.maxDemoAccounts} demo + ${plan.maxRealAccounts} real (Exness Standard)` },
                    { ok: true, text: isId
                      ? `${plan.maxActiveBots} bot aktif · 13 EA scalping bebas dipilih (termasuk GRID Micro)`
                      : `${plan.maxActiveBots} active bots · all 13 scalping EAs included (incl. GRID Micro)` },
                    id === 'PRO'
                      ? { ok: true, badge: true, text: isId
                          ? 'Mira Autopilot — Powered by GPT Astra 6: 120 keputusan/bulan, pola Konservatif/Optimal/Agresif, GRID opsional, target profit per posisi, trigger scan harga/jam, Mira Belajar'
                          : 'Mira Autopilot — Powered by GPT Astra 6: 120 decisions/month, Conservative/Optimal/Aggressive patterns, optional GRID, per-position profit target, price/time scan triggers, Mira Belajar' }
                      : id === 'ADVANCED'
                        ? { ok: true, badge: true, text: isId
                            ? 'Trial Mira Autopilot Powered by GPT Astra 6: klaim 7 hari + 30 keputusan termasuk Real maks 2 posisi (50 slot/bulan, sekali per akun)'
                            : 'Mira Autopilot trial Powered by GPT Astra 6: claim 7 days + 30 decisions incl. REAL max 2 positions (50 slots/month, once per account)' }
                        : { ok: false, badge: true, text: isId
                            ? 'Mira Autopilot Powered by GPT Astra 6 — mulai Advanced (trial) / Pro'
                            : 'Mira Autopilot Powered by GPT Astra 6 — from Advanced (trial) / Pro' },
                    id === 'BASIC'
                      ? { ok: false, badge: true, text: isId
                          ? 'Mira Insting Hidup (penjaga tesis + skor aktivasi 0–100) — Advanced trial / Pro'
                          : 'Mira Insting Hidup (thesis guard + 0–100 activation score) — Advanced trial / Pro' }
                      : { ok: true, badge: true, text: isId
                          ? 'Mira Insting Hidup: penjaga tesis menutup posisi saat rezim berubah sebelum TP/SL, skor aktivasi 0–100 per pair'
                          : 'Mira Insting Hidup: thesis guard closes positions when the regime flips before TP/SL, 0–100 activation score per pair' },
                    id === 'BASIC'
                      ? { ok: false, text: isId
                          ? 'Top Up keputusan Autopilot — untuk Pro & trial Advanced'
                          : 'Autopilot decision top-up — for Pro & Advanced trial' }
                      : { ok: true, badge: true, text: isId
                          ? 'Top Up keputusan Autopilot 30/60/120 (Rp79rb/Rp149rb/Rp249rb), tidak hangus akhir bulan'
                          : 'Autopilot decision top-up 30/60/120 ($5/$9/$15 USDT), never expires at month end' },
                    { ok: id === 'PRO', text: isId
                      ? 'Mira AI Scanner khusus Pro: posting edukasi + hasil ke saluran WA publik'
                      : 'Pro-only Mira AI Scanner: education + outcome posts to the public WA channel' },
                    { ok: true, text: id === 'BASIC'
                      ? (isId
                          ? 'Mira DayTrade: rencana 1–3/sesi, Analisis Live H1/M15/M5, approve manusia per rencana (demo)'
                          : 'Mira DayTrade: 1–3 plans/session, H1/M15/M5 Live Analysis, human approval per plan (demo)')
                      : (isId
                          ? 'Mira DayTrade lengkap: rencana 1–3/sesi, Time Machine replay, eksekusi real per approval (label AKUN REAL)'
                          : 'Full Mira DayTrade: 1–3 plans/session, Time Machine replay, real execution per approval (REAL ACCOUNT label)') },
                    { ok: true, text: isId
                      ? 'Scan Pasar 7 pair (BTC/ETH 24/7, emas, forex): rezim H1/M15/M5, rekomendasi kategori 1 jam, bukan sinyal buy/sell'
                      : 'Market Scan 7 pairs (BTC/ETH 24/7, gold, forex): H1/M15/M5 regime, 1-hour category guidance, not buy/sell signals' },
                    id === 'BASIC'
                      ? { ok: false, text: isId
                          ? 'Asisten Mira AI terkunci di Basic (chip tanya fitur tetap bisa)'
                          : 'Mira AI Assistant locked on Basic (feature question chips still work)' }
                      : { ok: true, text: isId
                          ? `Asisten Mira AI ${plan.miraAssistantMonthlyQuota.toLocaleString('id-ID')} balasan/bulan`
                          : `Mira AI Assistant ${plan.miraAssistantMonthlyQuota.toLocaleString('en-US')} replies/month` },
                    { ok: true, text: isId
                      ? `Suara Mira ${voiceQuota.toLocaleString('id-ID')} penjelasan/bulan`
                      : `Mira voice ${voiceQuota.toLocaleString('en-US')} explanations/month` },
                    { ok: true, text: isId
                      ? `Notifikasi + kendali EA WhatsApp dari nomor sendiri (status/saldo/posisi/scan, matikan EA, hapus pending) · kuota WA ${waQuota}/bulan`
                      : `WhatsApp EA notifications + control from your own number (status/balance/positions/scan, stop EA, delete pending) · WA quota ${waQuotaEn}/month` },
                    id === 'BASIC'
                      ? { ok: false, text: isId
                          ? 'Bot CUSTOM + perpustakaan strategi — mulai Advanced'
                          : 'CUSTOM bot + strategy library — from Advanced' }
                      : { ok: true, text: isId
                          ? `Bot CUSTOM + perpustakaan strategi (${plan.maxEntryConfirmations} konfirmasi entry, ${plan.maxSavedStrategies} strategi tersimpan)`
                          : `CUSTOM bot + strategy library (${plan.maxEntryConfirmations} entry confirmations, ${plan.maxSavedStrategies} saved strategies)` },
                    { ok: true, text: isId
                      ? 'Penjaga server Maksimal Loss + Profit harian akun real, jalan tanpa aplikasi terbuka; kedaluwarsa EA membatalkan pending broker terverifikasi'
                      : 'Server daily Max Loss + Profit guard for real accounts, runs with the app closed; EA expiry cancels broker pendings, verified gone' },
                    { ok: true, text: isId
                      ? 'Dashboard Orbit · bot GRID semua kategori (Breakout/Sideways/Reversal/Penerusan Tren) · bahasa Indonesia + Inggris'
                      : 'Orbit Dashboard · GRID bot, all categories (Breakout/Sideways/Reversal/Trend) · Indonesian + English' },
                  ];
                  return (
                    <>
                      <div className={`rounded-lg border px-3 py-2 text-xs font-semibold leading-relaxed ${
                        id === 'PRO'
                          ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                          : 'border-emerald-500/30 bg-emerald-500/5 text-emerald-700 dark:text-emerald-300'
                      }`}>
                        {id === 'PRO'
                          ? (isId ? 'Terbaru: Mira Autopilot Powered by GPT Astra 6 + Mira Insting Hidup' : 'New: Mira Autopilot Powered by GPT Astra 6 + Mira Insting Hidup')
                          : id === 'ADVANCED'
                            ? (isId ? 'Terbaru: trial Autopilot GPT Astra 6 termasuk Real + DayTrade real' : 'New: GPT Astra 6 Autopilot trial incl. REAL + real DayTrade')
                            : (isId ? '13 EA + GRID + demo dulu, paham dulu, baru real' : '13 EAs + GRID + demo first, understand first, then real')}
                      </div>
                      <ul className="space-y-2.5 text-xs">
                        {rows.map((row) => (
                          <li key={row.text} className="flex items-start gap-2.5">
                            <span className="w-5 shrink-0 flex justify-end pt-0.5">
                              {row.ok
                                ? <Check className="w-4 h-4 text-emerald-500" />
                                : <X className="w-4 h-4 text-slate-400" />}
                            </span>
                            <span className={row.ok ? 'text-slate-700 dark:text-slate-200 leading-relaxed' : 'text-slate-400 dark:text-slate-500 leading-relaxed'}>
                              {row.badge && (
                                <span className="mr-1.5 inline-block rounded bg-amber-500/15 border border-amber-500/40 px-1 py-px text-[9px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400 align-middle">
                                  {isId ? 'Terbaru' : 'New'}
                                </span>
                              )}
                              {row.text}
                            </span>
                          </li>
                        ))}
                      </ul>
                    </>
                  );
                })()}
              </div>

              {!isId ? (
                <div className="mt-6 space-y-2">
                  <button
                    type="button"
                    onClick={() => setUsdtNetworkPlan(usdtNetworkPlan === id ? null : id)}
                    disabled={usdtCheckoutLoadingPlan !== null}
                    className="w-full min-h-[44px] py-2.5 px-4 rounded-lg text-xs font-medium transition-colors inline-flex items-center justify-center gap-2 bg-amber-500 hover:bg-amber-400 text-slate-900 cursor-pointer disabled:opacity-60"
                  >
                    {usdtCheckoutLoadingPlan === id && (
                      <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                    )}
                    <span>
                      {usdtCheckoutLoadingPlan === id
                        ? 'Creating USDT invoice...'
                        : isCurrent
                          ? 'Renew with USDT'
                          : 'Pay with USDT'}
                    </span>
                  </button>
                  {usdtNetworkPlan === id && (
                    <div className="space-y-2 rounded-lg border border-amber-500/30 bg-amber-500/5 p-3">
                      <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                        Choose the network you will send from. It must match exactly.
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={usdtCheckoutLoadingPlan !== null}
                          onClick={() => onSelectPlanUsdt(id, 'BEP20')}
                          className="min-h-[44px] px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium cursor-pointer disabled:opacity-60"
                        >
                          BNB Smart Chain (BEP20)
                        </button>
                        <button
                          type="button"
                          disabled={usdtCheckoutLoadingPlan !== null}
                          onClick={() => onSelectPlanUsdt(id, 'TRC20')}
                          className="min-h-[44px] px-3 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-xs font-medium cursor-pointer disabled:opacity-60"
                        >
                          Tron (TRC20)
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        ${USDT_PLAN_PRICING_USD[id][billingCycle]} for{' '}
                        {billingCycle === '12M' ? '12 months (pay 10)' : '1 month'} plus a small
                        unique code. Crypto payments are final and non-refundable.
                      </p>
                    </div>
                  )}
                  <button
                    type="button"
                    onClick={() => onSelectPlan(id)}
                    disabled={checkoutLoadingPlan !== null}
                    className="w-full min-h-[44px] py-2 px-4 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer disabled:opacity-60"
                  >
                    {isCurrent ? 'Renew via QRIS (Indonesia)' : 'Pay via GoPay QRIS (Indonesia)'}
                  </button>
                </div>
              ) : (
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
              )}
            </div>
          );
        })}
      </div>


      {/* Top Up Mira Autopilot — tampil jelas di panel Paket */}
      <div className="rounded-xl border border-amber-500/40 bg-white dark:bg-[#111827] p-5 space-y-4">
        <div className="space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-display font-bold text-base text-slate-900 dark:text-white">
              {isId ? 'Top Up Mira Autopilot' : 'Mira Autopilot Top-Up'}
            </h2>
            <span className="rounded bg-amber-500/15 border border-amber-500/40 px-1.5 py-px text-[9px] font-bold uppercase tracking-wide text-amber-600 dark:text-amber-400">
              {isId ? 'Terbaru' : 'New'}
            </span>
            <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
              Powered by GPT Astra 6
            </span>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {isId
              ? 'Paket keputusan Astra tambahan untuk paket Pro dan pengguna trial Advanced yang kuotanya habis. Kuota top up tidak hangus akhir bulan, dipakai sesudah kuota termasuk habis, hanya keputusan berhasil yang memotong. Bayar QRIS, kuota masuk otomatis sesudah terverifikasi.'
              : 'Extra Astra decision packs for Pro and Advanced trial users who run out of quota. Top-up quota never expires at month end, is used after your included quota, and only successful decisions count. Pay with USDT (BEP20/TRC20), credited automatically after network confirmation.'}
          </p>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          {AUTOPILOT_TOPUP_PACKAGES.map((pack) => (
            <div key={pack.decisions} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17] p-4 space-y-3">
              <div>
                <div className="font-display font-bold text-lg text-slate-900 dark:text-white">
                  {pack.decisions} {isId ? 'keputusan' : 'decisions'}
                </div>
                <div className="font-mono-num font-semibold text-sm text-amber-600 dark:text-amber-400">
                  {isId ? formatIdr(pack.priceIdr) : `$${pack.priceUsd} USDT`}
                </div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {isId ? 'Tidak hangus akhir bulan' : 'Never expires at month end'}
                </div>
              </div>
              {isId ? (
                <button
                  type="button"
                  disabled={topupCheckoutLoading !== null}
                  onClick={() => onTopupQris(pack.decisions)}
                  className="w-full min-h-[44px] py-2.5 px-3 rounded-lg text-xs font-medium bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  {topupCheckoutLoading === pack.decisions && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                  {topupCheckoutLoading === pack.decisions ? 'Membuat Tagihan...' : 'Bayar via QRIS GoPay'}
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    disabled={topupCheckoutLoading !== null}
                    onClick={() => setTopupNetworkDecisions(topupNetworkDecisions === pack.decisions ? null : pack.decisions)}
                    className="w-full min-h-[44px] py-2.5 px-3 rounded-lg text-xs font-medium bg-amber-500 hover:bg-amber-400 text-slate-900 inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                  >
                    {topupCheckoutLoading === pack.decisions && <RefreshCw className="w-3.5 h-3.5 animate-spin" />}
                    {topupCheckoutLoading === pack.decisions ? 'Creating invoice...' : 'Pay with USDT'}
                  </button>
                  {topupNetworkDecisions === pack.decisions && (
                    <div className="space-y-2">
                      <p className="text-[11px] font-medium text-slate-700 dark:text-slate-200">
                        Choose the network you will send from. It must match exactly.
                      </p>
                      <div className="grid grid-cols-2 gap-2">
                        <button
                          type="button"
                          disabled={topupCheckoutLoading !== null}
                          onClick={() => onTopupUsdt(pack.decisions, 'BEP20')}
                          className="min-h-[44px] px-2 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-medium cursor-pointer disabled:opacity-60"
                        >
                          BNB Smart Chain (BEP20)
                        </button>
                        <button
                          type="button"
                          disabled={topupCheckoutLoading !== null}
                          onClick={() => onTopupUsdt(pack.decisions, 'TRC20')}
                          className="min-h-[44px] px-2 py-2 rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 text-[11px] font-medium cursor-pointer disabled:opacity-60"
                        >
                          Tron (TRC20)
                        </button>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        ${pack.priceUsd} plus a small unique code. Crypto payments are final and non-refundable.
                      </p>
                    </div>
                  )}
                </>
              )}
            </div>
          ))}
        </div>
        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
          {isId
            ? 'Basic belum bisa top up: upgrade ke Advanced untuk klaim trial Autopilot, atau langsung Pro. Bukan janji profit.'
            : 'Basic cannot top up yet: upgrade to Advanced to claim the Autopilot trial, or go straight to Pro. Not a profit promise.'}
        </p>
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

      {/* Riwayat tagihan USDT */}
      {usdtInvoices.length > 0 && (
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
          <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white">
            USDT Billing History
          </h2>
          <div className="divide-y divide-slate-100 dark:divide-slate-800">
            {usdtInvoices.map((inv) => (
              <div key={inv.transactionId} className="py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div className="space-y-0.5 min-w-0">
                  <div className="font-medium text-slate-900 dark:text-slate-100">
                    {inv.kind === 'test' ? 'Test invoice' : inv.kind === 'autopilot_topup' ? `Autopilot Top-Up · ${inv.topupDecisions ?? ''} decisions` : `${PLAN_QUOTAS[inv.planId].name} · ${inv.billingCycle === '12M' ? '12 months' : '1 month'}`}{' '}
                    · USDT {inv.network}
                  </div>
                  <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 break-all">
                    {formatDateTime(inv.createdAtMs, language)}
                    {inv.txHash ? ` · tx ${inv.txHash}` : ''}
                  </div>
                </div>
                <div className="flex items-center gap-3 shrink-0">
                  <div className="text-right">
                    <div className="font-mono-num font-semibold text-slate-900 dark:text-white">
                      {inv.amountUsdt} USDT
                    </div>
                    <div className={`text-[11px] font-medium ${inv.status === 'PAID' ? 'text-emerald-600 dark:text-emerald-400' : inv.status === 'PENDING' || inv.status === 'REVIEW' ? 'text-amber-600 dark:text-amber-400' : 'text-rose-500'}`}>
                      {inv.status === 'PAID' ? 'Paid' : inv.status === 'PENDING' ? 'Pending' : inv.status === 'REVIEW' ? 'Manual review' : inv.status}
                    </div>
                  </div>
                  {inv.explorerUrl && (
                    <a href={inv.explorerUrl} target="_blank" rel="noopener noreferrer" className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 underline">
                      Explorer
                    </a>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Verified Payment Notice */}
      <div className="flex flex-wrap items-center justify-center gap-2 text-xs text-slate-500 dark:text-slate-400">
        <CreditCard className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        <span>
          {isId
            ? 'QRIS ke GoPay Merchant MiraTrade. Paket aktif otomatis.'
            : 'Pay with USDT (BEP20/TRC20) or QRIS for Indonesia. Your plan activates automatically after confirmation.'}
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
