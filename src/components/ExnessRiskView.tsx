import React, { useEffect, useRef, useState } from 'react';
import { formatMoney, maskAccountLogin, maskEmail } from '../utils/money';
import { dedupeClosedTrades } from '../engine/tradeJournal';
import {
  Link2,
  Shield,
  RotateCcw,
  Unplug,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Flag,
  Lock,
  ExternalLink,
  Gamepad2,
  Download,
  Check,
  Plus,
  ArrowLeftRight,
  ShieldCheck,
  Coins,
  Eye,
  EyeOff,
  UserCheck,
  XCircle,
  Clock,
  RefreshCw,
} from 'lucide-react';
import type {
  BillingCycle,
  BrokerProfile,
  ClosedTrade,
  ExecutionMode,
  ExnessConnectCredentials,
  GridLevelOrder,
  Language,
  OpenPosition,
  PlanId,
  ReferralVerificationRecord,
  ReferralVerificationStatus,
  RiskLogEntry,
  ServerReferralCheckResponse,
  SymbolCode,
} from '../types/trading';
import { brokerAccountKind, checkAccountQuota, isCentBrokerProfile, EXNESS_PARTNER_REGISTER_URL, getSymbolMeta, planAccountLimitText, PLAN_QUOTAS } from '../types/trading';
import { t } from '../i18n/translations';
import { evaluatePlanValidity } from '../utils/planValidity';
import { HelpTip } from './HelpTip';
import { HELP_TOPICS } from './helpContent';

interface ExnessRiskViewProps {
  activeMode: ExecutionMode;
  onSelectMode: (mode: ExecutionMode) => void;
  demoBalance: number;
  demoEquity: number;
  floatingPnl: number;
  modeBalance?: number;
  onResetDemoBalance: () => void;
  brokerProfile: BrokerProfile;
  brokerAccounts: BrokerProfile[];
  activeBrokerId: string;
  onSelectActiveBrokerAccount: (accountId: string) => void;
  onConnectExness: (
    profile: BrokerProfile,
    credentials: ExnessConnectCredentials
  ) => Promise<boolean | void>;
  onRefreshExnessSnapshot: (accountId?: string) => Promise<void>;
  onDisconnectExness: (accountId?: string) => Promise<void>;
  onRemoveBrokerAccount: (accountId: string) => Promise<void>;
  startAddNewAccountTrigger?: number;
  exnessConnecting: boolean;
  exnessConnectStage?: string;
  exnessError: string | null;
  riskLogs: RiskLogEntry[];
  planId: PlanId;
  billingCycle: BillingCycle;
  firstLiveConnectedAtMs?: number | null;
  subscriptionExpiresAtMs?: number | null;
  traderAccountsUsed: number;
  onOpenPlans: () => void;
  language: Language;
  // Onboarding checklist & position tabs props
  userSignedIn: boolean;
  userEmail: string;
  onSignIn: () => void;
  hasStartedFirstBot: boolean;
  onStartFirstBot: () => void;
  hasSelectedPlan: boolean;
  referralStatus: ReferralVerificationStatus;
  referralRecord: ReferralVerificationRecord | null;
  referralRecords?: ReferralVerificationRecord[];
  referralCheckResult: ServerReferralCheckResponse | null;
  referralChecking: boolean;
  onVerifyReferral: (
    exnessEmail: string,
    accountLogin: string,
    serverName: string
  ) => Promise<void>;
  isAdminUser: boolean;
  onOpenAdminQueue?: () => void;
  realTradeUnlocked: boolean;
  isAccountUnlockedForReal?: (acc?: BrokerProfile | null) => boolean;
  openPositions: OpenPosition[];
  closedTrades: ClosedTrade[];
  projectedLevels: GridLevelOrder[];
  symbol: SymbolCode;
  /** Nama + nomor seri bot per botId, termasuk bot yang sudah dihapus. */
  botLabels?: Record<string, { name: string; serial: string }>;
  /** Bot pemilik proyeksi level pending yang ditampilkan. */
  projectedBotId?: string;
}

function formatUsdAmount(val: number, currency?: string | null): string {
  return formatMoney(val, { currency: currency || 'USD' });
}

export const ExnessRiskView: React.FC<ExnessRiskViewProps> = ({
  activeMode,
  onSelectMode,
  demoBalance,
  demoEquity,
  floatingPnl,
  modeBalance,
  onResetDemoBalance,
  brokerProfile,
  brokerAccounts,
  activeBrokerId,
  onSelectActiveBrokerAccount,
  onConnectExness,
  onRefreshExnessSnapshot,
  onDisconnectExness,
  onRemoveBrokerAccount,
  startAddNewAccountTrigger = 0,
  exnessConnecting,
  exnessConnectStage = 'contacting',
  exnessError,
  riskLogs,
  planId,
  billingCycle,
  firstLiveConnectedAtMs,
  subscriptionExpiresAtMs,
  traderAccountsUsed,
  onOpenPlans,
  language,
  userSignedIn,
  userEmail,
  onSignIn,
  hasStartedFirstBot,
  onStartFirstBot,
  hasSelectedPlan,
  referralStatus,
  referralRecord,
  referralRecords = [],
  referralCheckResult,
  referralChecking,
  onVerifyReferral,
  isAdminUser,
  onOpenAdminQueue,
  realTradeUnlocked,
  isAccountUnlockedForReal,
  openPositions,
  closedTrades,
  projectedLevels,
  symbol,
  botLabels = {},
  projectedBotId,
}) => {
  // Label pemilik order per baris: "BOT-001 · Nama Bot". Tanpa botId
  // dikenal dilabeli apa adanya, tidak diklaim milik bot aktif.
  const ownerLabel = (botId?: string | null): string => {
    if (botId && botLabels[botId]) {
      return `${botLabels[botId].serial} · ${botLabels[botId].name}`;
    }
    if (botId) {
      return language === 'id' ? 'Bot sudah dihapus' : 'Deleted bot';
    }
    return language === 'id' ? 'Tanpa bot (sumber lain)' : 'No bot (other source)';
  };
  const [connectElapsedSec, setConnectElapsedSec] = useState(0);
  useEffect(() => {
    if (!exnessConnecting) {
      setConnectElapsedSec(0);
      return;
    }
    const started = Date.now();
    const timer = setInterval(
      () => setConnectElapsedSec(Math.floor((Date.now() - started) / 1000)),
      500
    );
    return () => clearInterval(timer);
  }, [exnessConnecting]);

  const [accountSlide, setAccountSlide] = useState<'DEMO' | 'NEW' | string>(
    activeMode === 'exness_bridge' && brokerProfile.id ? brokerProfile.id : 'DEMO'
  );
  const [isAddingNewAccount, setIsAddingNewAccount] = useState(
    brokerAccounts.length === 0
  );
  const [checklistOpen, setChecklistOpen] = useState(true);
  const [realSectionOpen, setRealSectionOpen] = useState(false);
  const [ordersTab, setOrdersTab] = useState<'OPEN' | 'PENDING' | 'CLOSED'>('OPEN');

  // Exness API Resmi dinonaktifkan (21 Des 2026): satu jalur MT5 TickerAll.
  const connectionMethod = 'tickerall' as const;
  const [serverName, setServerName] = useState(
    brokerProfile.serverName && brokerProfile.serverName !== 'Exness-Official-API'
      ? brokerProfile.serverName
      : 'Exness-MT5Real10'
  );
  // Akun Trial dan Standard Cent dihapus: wajib Standard biasa Real.
  const [accountType, setAccountType] = useState<'REAL' | 'DEMO'>('REAL');
  const [mt5Password, setMt5Password] = useState('');
  const [showMt5Password, setShowMt5Password] = useState(false);

  const [accountLogin, setAccountLogin] = useState(
    brokerProfile.accountLogin ||
      (referralRecord?.accountLogin && referralRecord.accountLogin !== '0'
        ? referralRecord.accountLogin
        : '')
  );
  const [exnessEmail, setExnessEmail] = useState(
    referralRecord?.exnessEmail || brokerProfile.exnessEmail || userEmail || ''
  );
  const [regWarning, setRegWarning] = useState<string | null>(null);

  const brokerSetupRef = useRef<HTMLDivElement | null>(null);
  const mt5FormRef = useRef<HTMLFormElement | null>(null);

  const scrollToBrokerSetup = () => {
    setRealSectionOpen(true);
    setTimeout(() => brokerSetupRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const scrollToMt5Form = () => {
    setRealSectionOpen(true);
    setTimeout(() => mt5FormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 60);
  };

  const quota = PLAN_QUOTAS[planId];
  const planValidity = evaluatePlanValidity({
    planId,
    billingCycle,
    firstLiveConnectedAtMs: firstLiveConnectedAtMs ?? null,
    subscriptionExpiresAtMs: subscriptionExpiresAtMs ?? null,
    language,
  });
  const demoAccountsUsed = brokerAccounts.filter((a) => brokerAccountKind(a) === 'demo').length;
  const realAccountsUsed = brokerAccounts.filter((a) => brokerAccountKind(a) === 'real').length;
  const canAddMoreAccounts =
    demoAccountsUsed < quota.maxDemoAccounts || realAccountsUsed < quota.maxRealAccounts;
  const candidateKind = brokerAccountKind({ accountType, serverName });
  const accountQuotaCheck = checkAccountQuota(
    quota,
    brokerAccounts,
    candidateKind,
    brokerAccounts.some(
      (a) => a.accountLogin && a.accountLogin === accountLogin.trim().replace(/^#/, '')
    ),
    language
  );
  const accountQuotaFull = isAddingNewAccount && !accountQuotaCheck.allowed;

  const startAddingNewAccountFlow = () => {
    if (!canAddMoreAccounts) {
      setRegWarning(
        language === 'id'
          ? `Batas akun ${planAccountLimitText(quota, language)} tercapai. Akun yang sudah terhubung tetap berjalan; naik paket bila ingin menambah akun.`
          : `${planAccountLimitText(quota, language)} limit reached. Connected accounts keep running; upgrade if you want another account.`
      );
      onOpenPlans();
      return;
    }
    setIsAddingNewAccount(true);
    setAccountSlide('NEW');
    // Akun pertama memakai ID terverifikasi yang terkunci; akun
    // tambahan (akun utama sudah ada) mulai kosong dengan ID sendiri.
    setAccountLogin(
      verifiedPrimaryLogin &&
        !brokerAccounts.some((a) => a.accountLogin === verifiedPrimaryLogin)
        ? verifiedPrimaryLogin
        : ''
    );
    setMt5Password('');
    setRegWarning(null);
    setRealSectionOpen(true);
    setTimeout(() => {
      mt5FormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }, 60);
  };

  const selectExistingAccountForForm = (acc: BrokerProfile) => {
    setIsAddingNewAccount(false);
    setAccountSlide(acc.id);
    onSelectActiveBrokerAccount(acc.id);
    if (acc.serverName && acc.serverName !== 'Exness-Official-API') {
      setServerName(acc.serverName);
    }
    setAccountLogin(acc.accountLogin || '');
    setRegWarning(null);
  };

  // Akun yang sudah terdaftar di TickerAll cukup satu klik Reconnect
  // Broker, tanpa mengisi password lagi.
  const handleReconnectBroker = async (acc: BrokerProfile) => {
    if (exnessConnecting) return;
    setRegWarning(null);
    onSelectActiveBrokerAccount(acc.id);
    const ok = await onConnectExness(
      {
        ...acc,
        connectionMethod: 'tickerall',
        label: `Exness #${acc.accountLogin}`,
      },
      { method: 'tickerall', mt5Password: '' }
    );
    if (ok !== false) {
      onSelectMode('exness_bridge');
    }
  };

  const isRealMode = activeMode === 'exness_bridge';
  useEffect(() => {
    if (isRealMode) {
      setRealSectionOpen(true);
      setAccountSlide((prev) => (prev === 'DEMO' ? brokerProfile.id || 'NEW' : prev));
    } else {
      setAccountSlide((prev) => (prev === 'NEW' ? prev : 'DEMO'));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRealMode]);

  useEffect(() => {
    if (startAddNewAccountTrigger > 0) {
      startAddingNewAccountFlow();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [startAddNewAccountTrigger]);

  const estimatedDemoUsedMargin = openPositions
    .filter((p) => p.mode === 'demo')
    .reduce((sum, p) => sum + p.lot * 1850, 0);
  const demoFreeMargin = Math.max(0, demoEquity - estimatedDemoUsedMargin);

  const isReferralVerified =
    referralStatus === 'AUTO_VERIFIED' || referralStatus === 'APPROVED';

  const extractValidLogin = (raw?: string): string => {
    const clean = String(raw || '').trim().replace(/^#/, '');
    return /^[1-9][0-9]*$/.test(clean) ? clean : '';
  };

  const verifiedPrimaryLogin =
    isReferralVerified && !isAdminUser
      ? extractValidLogin(referralRecord?.accountLogin) ||
        extractValidLogin(referralCheckResult?.matchedAccounts?.[0])
      : '';
  const primaryAccountAlreadyAdded = Boolean(
    verifiedPrimaryLogin &&
      brokerAccounts.some((a) => a.accountLogin === verifiedPrimaryLogin)
  );
  // Formulir akun tambahan hanya bila akun utama terverifikasi sudah
  // terdaftar (atau belum ada verifikasi tetapi sudah ada akun lain):
  // ID-nya sendiri. Selain itu formulir adalah akun pertama dan ID
  // terverifikasi terkunci, termasuk saat statusnya "tambah akun baru"
  // karena belum ada akun broker sama sekali.
  const isAdditionalAccountForm =
    isAddingNewAccount &&
    (primaryAccountAlreadyAdded ||
      (!verifiedPrimaryLogin && brokerAccounts.length > 0));
  const lockedAccountLogin = isAdditionalAccountForm
    ? ''
    : verifiedPrimaryLogin ||
      (!isAddingNewAccount ? extractValidLogin(brokerProfile.accountLogin) : '');
  const isAccountLoginLocked = Boolean(lockedAccountLogin);

  useEffect(() => {
    if (lockedAccountLogin) {
      setAccountLogin(lockedAccountLogin);
      return;
    }
    if (isAddingNewAccount) return;
    const hydratedLogin =
      extractValidLogin(brokerProfile.accountLogin) ||
      extractValidLogin(referralRecord?.accountLogin);
    if (hydratedLogin) {
      setAccountLogin((prev) => prev || hydratedLogin);
    }
  }, [isAddingNewAccount, lockedAccountLogin, brokerProfile.accountLogin, referralRecord?.accountLogin]);

  useEffect(() => {
    const hydratedEmail =
      referralRecord?.exnessEmail || brokerProfile.exnessEmail || userEmail || '';
    if (hydratedEmail) {
      setExnessEmail((prev) => prev || hydratedEmail);
    }
  }, [referralRecord?.exnessEmail, brokerProfile.exnessEmail, userEmail]);

  const checklistSteps = [
    {
      id: 'account',
      label: t(language, 'step1CreateAccount'),
      done: userSignedIn,
      onClick: () => {
        if (!userSignedIn) onSignIn();
      },
    },
    {
      id: 'first-bot',
      label: t(language, 'step2StartBot'),
      done: hasStartedFirstBot || closedTrades.length > 0 || openPositions.length > 0,
      onClick: onStartFirstBot,
    },
    {
      id: 'exness',
      label: t(language, 'step3RegisterExness'),
      done: isReferralVerified,
      onClick: () => {
        setAccountSlide(brokerProfile.id || 'NEW');
        scrollToBrokerSetup();
      },
    },
    {
      id: 'plan',
      label: t(language, 'step4ChoosePlan'),
      done: hasSelectedPlan || planId !== 'BASIC' || Boolean(subscriptionExpiresAtMs),
      onClick: onOpenPlans,
    },
  ];
  const completedStepsCount = checklistSteps.filter((s) => s.done).length;
  const pendingLevels = projectedLevels.filter((lvl) => lvl.status === 'PENDING');

  const handleRunReferralVerification = async () => {
    const cleanEmail = (exnessEmail || userEmail || '').trim().toLowerCase();
    if (!cleanEmail || !cleanEmail.includes('@')) {
      setRegWarning(
        language === 'id'
          ? 'Masukkan alamat email Exness Anda terlebih dahulu.'
          : 'Please enter your registered Exness email first.'
      );
      return;
    }
    setRegWarning(null);
    await onVerifyReferral(
      cleanEmail,
      (lockedAccountLogin || accountLogin).trim().replace(/^#/, ''),
      serverName
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanLogin = (lockedAccountLogin || accountLogin).trim().replace(/^#/, '');
    const targetId = `exness-${cleanLogin}`;
    const alreadyExists = brokerAccounts.some(
      (a) => a.accountLogin === cleanLogin || a.id === targetId
    );
    const submitQuotaCheck = checkAccountQuota(
      quota,
      brokerAccounts,
      brokerAccountKind({ accountType, serverName }),
      alreadyExists,
      language
    );
    if (!submitQuotaCheck.allowed) {
      setRegWarning(submitQuotaCheck.message);
      return;
    }
    if (!/^[1-9][0-9]*$/.test(cleanLogin)) {
      setRegWarning('ID Akun Trading Exness harus berupa angka yang valid.');
      return;
    }
    if (lockedAccountLogin && accountLogin.trim().replace(/^#/, '') !== lockedAccountLogin) {
      setAccountLogin(lockedAccountLogin);
    }
    const cleanExnessEmail = (exnessEmail || userEmail || '').trim().toLowerCase();
    const existingTarget = brokerAccounts.find(
      (a) => a.id === targetId || a.accountLogin === cleanLogin
    );

    {
      const cleanServer = serverName.trim();
      if (!cleanServer.toLowerCase().includes('exness')) {
        setRegWarning('Gunakan nama server resmi Exness.');
        return;
      }
      if (cleanServer.toLowerCase().includes('trial') && !(isAdminUser && accountType === 'DEMO')) {
        setRegWarning(
          language === 'id'
            ? 'Akun Trial Exness tidak lagi didukung. Semua akun broker wajib Standard biasa Real (bukan Cent, bukan Trial); latihan lewat Mode Demo simulasi aplikasi.'
            : 'Exness Trial accounts are no longer supported. All broker accounts must be regular Standard Real (not Cent, not Trial); practice in the app Demo simulation.'
        );
        return;
      }
      if (!mt5Password.trim() && !existingTarget) {
        setRegWarning('Masukkan Password Trading MT5 Exness Anda.');
        return;
      }
      const isTargetPreApproved = isAdminUser
        ? true
        : existingTarget
          ? Boolean(
              isAccountUnlockedForReal
                ? isAccountUnlockedForReal(existingTarget)
                : existingTarget.partnerRegistered
            )
          : brokerAccounts.length === 0 &&
            referralRecords.length === 0 &&
            isReferralVerified;
      setRegWarning(null);
      const ok = await onConnectExness(
        {
          id: targetId,
          brokerName: 'Exness',
          connectionMethod: 'tickerall',
          label: `Exness #${cleanLogin}`,
          bridgeEndpoint: existingTarget?.bridgeEndpoint || '',
          serverName: cleanServer,
          accountLogin: cleanLogin,
          exnessEmail: cleanExnessEmail,
          accountType,
          partnerRegistered: isTargetPreApproved,
          firstDeposit100Confirmed: isTargetPreApproved,
        },
        {
          method: 'tickerall',
          mt5Password: mt5Password.trim(),
        }
      );
      if (ok !== false) {
        setIsAddingNewAccount(false);
        setAccountSlide(targetId);
        setMt5Password('');
      }
      return;
    }

  };

  const inputClass =
    'w-full px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 text-xs font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-500/40';

  const isExnessActive = brokerProfile.connected || brokerProfile.activated;
  // "Rincian Akun Exness" is the REAL account ledger: it must never fall
  // back to the demo balance. Offline/unconnected real account = $0 and
  // "not connected", however large the demo balance is.
  const displayedBalance = brokerProfile.connected ? brokerProfile.balance ?? 0 : 0;
  const displayedEquity = brokerProfile.connected ? brokerProfile.equity ?? 0 : 0;
  const displayedPnl = brokerProfile.connected ? floatingPnl : 0;
  const displayedMargin = brokerProfile.connected ? brokerProfile.margin ?? 0 : 0;
  const displayedFreeMargin = brokerProfile.connected
    ? brokerProfile.freeMargin ?? displayedEquity
    : 0;
  const displayedMarginLevel = brokerProfile.connected
    ? `${(brokerProfile.marginLevel ?? 1000).toFixed(0)}%`
    : '0%';
  const displayedLeverage = brokerProfile.connected
    ? brokerProfile.leverage || '1:200'
    : '—';

  return (
    <div className="space-y-5">
      <section aria-label={isRealMode ? (language === 'id' ? 'Akun Real uang asli' : 'Real account, real money') : language === 'id' ? 'Demo dan Belajar' : 'Demo and Learning'} className="space-y-1">
        <div className="flex items-center gap-1">
        <h2 className={`font-display font-bold text-lg ${isRealMode && brokerProfile.accountType !== 'TRIAL' ? 'text-rose-600 dark:text-rose-400' : 'text-slate-900 dark:text-white'}`}>
          {isRealMode
            ? brokerProfile.accountType === 'TRIAL'
              ? language === 'id'
                ? 'Akun Trial — UANG VIRTUAL'
                : 'Trial Account — VIRTUAL MONEY'
              : isCentBrokerProfile(brokerProfile)
                ? language === 'id'
                  ? 'Akun Standard Cent — TIDAK DIDUKUNG'
                  : 'Standard Cent Account — NOT SUPPORTED'
                : language === 'id'
                  ? 'Akun Real — UANG ASLI'
                  : 'Real Account — REAL MONEY'
            : language === 'id'
              ? 'Demo & Belajar'
              : 'Demo & Learning'}
        </h2>
        <HelpTip topic={HELP_TOPICS.brokerAccount} />
        </div>
        <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
          {isRealMode
            ? brokerProfile.accountType === 'TRIAL'
              ? language === 'id'
                ? 'Trial tidak didukung · latihan lewat Demo'
                : 'Trial not supported · practice in Demo'
              : isCentBrokerProfile(brokerProfile)
                ? language === 'id'
                  ? 'Cent tidak didukung · bot tidak jalan'
                  : 'Cent not supported · bots do not run'
              : language === 'id'
                ? 'Hanya akun real · demo terpisah'
                : 'Real account only · demo separate'
            : language === 'id'
              ? 'Uang virtual · Real di bagian lanjutan'
              : 'Virtual money · Real in advanced section'}
        </p>
      </section>
      {/* Top Account Hub (Matches Screenshot Sequence: Carousel + Checklist + Positions Tabs) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-start">
        {/* Left Column: Account Title, Multi-Account Carousel & 4-Step Checklist */}
        <div className="lg:col-span-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h1 className="font-display font-bold text-2xl text-slate-900 dark:text-white tracking-tight">
                {t(language, 'accountPageTitle')}
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {language === 'id' ? 'Demo = 1 slot kuota' : 'Demo = 1 quota slot'}
              </p>
            </div>
            <div className="flex items-center gap-2">
              <span className="text-[11px] font-mono-num text-slate-600 dark:text-slate-300 font-semibold">
                {t(language, 'traderAccountsLabel')}: {traderAccountsUsed}/{quota.maxTraderAccounts} · {planAccountLimitText(quota, language)} · demo {demoAccountsUsed}/{quota.maxDemoAccounts} · real {realAccountsUsed}/{quota.maxRealAccounts}
              </span>
              {canAddMoreAccounts && (
                <button
                  type="button"
                  onClick={startAddingNewAccountFlow}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{t(language, 'addAnotherExnessAccountBtn')}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  if (accountSlide === 'DEMO') {
                    setAccountSlide(brokerProfile.id || 'NEW');
                  } else {
                    setAccountSlide('DEMO');
                  }
                }}
                title={accountSlide === 'DEMO' ? t(language, 'addNewAccountTitle') : t(language, 'demoAccountTitle')}
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
              >
                <ArrowLeftRight className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Multi-Account Carousel (Demo + Connected Exness Accounts + Add New Slot) */}
          <div className="space-y-2.5">
            {(() => {
              const selectedSlideAcc =
                brokerAccounts.find((a) => a.id === accountSlide) ||
                (accountSlide !== 'DEMO' && accountSlide !== 'NEW' ? brokerProfile : null);

              if (accountSlide === 'DEMO') {
                return (
                  <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2.5">
                        <Gamepad2 className="w-5 h-5 text-slate-700 dark:text-slate-200" />
                        <span className="font-display font-semibold text-base text-slate-900 dark:text-white">
                          {t(language, 'demoAccountTitle')}
                        </span>
                        {activeMode === 'demo' && (
                          <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                            · {t(language, 'activeAccountStatus')}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (window.confirm(language === 'id' ? 'Reset saldo demo ke $10,000.00? Riwayat demo yang sedang berjalan bisa berubah. Tindakan ini hanya untuk uang virtual.' : 'Reset demo balance to $10,000.00? Current demo history may change. Virtual money only.')) onResetDemoBalance();
                        }}
                        title={t(language, 'resetDemoBalance')}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-[11px] text-slate-600 dark:text-slate-300"
                      >
                        <RotateCcw className="w-3 h-3" />
                        <span>Reset</span>
                      </button>
                    </div>

                    <div>
                      <div className="font-mono-num font-bold text-3xl text-slate-900 dark:text-white tracking-tight">
                        {formatUsdAmount(demoEquity, 'USD')}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono-num">
                        {t(language, 'freeMarginShort')}: {formatUsdAmount(demoFreeMargin, 'USD')}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={onStartFirstBot}
                        className="flex-1 py-2.5 px-4 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold flex items-center justify-center gap-2 transition-colors whitespace-nowrap"
                      >
                        <span>{t(language, 'goToTerminalBtn')}</span>
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={startAddingNewAccountFlow}
                        className="py-2.5 px-3 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-slate-100 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5 text-emerald-500" />
                        <span>{t(language, 'addAnotherExnessAccountBtn')}</span>
                      </button>
                      {activeMode !== 'demo' && (
                        <button
                          type="button"
                          onClick={() => onSelectMode('demo')}
                          className="px-3 py-2.5 rounded-lg border border-emerald-500/40 text-emerald-600 dark:text-emerald-400 text-xs font-medium"
                        >
                          {t(language, 'modeDemo')}
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              if (selectedSlideAcc && selectedSlideAcc.accountLogin && accountSlide !== 'NEW') {
                const isActiveHeaderAcc =
                  activeMode === 'exness_bridge' && selectedSlideAcc.id === activeBrokerId;
                const accTypeTag =
                  selectedSlideAcc.accountType === 'TRIAL'
                    ? 'Trial'
                    : isCentBrokerProfile(selectedSlideAcc)
                      ? 'Cent — tidak didukung'
                      : 'Real';
                return (
                  <div className="rounded-xl border border-emerald-500/40 bg-white dark:bg-[#111827] p-5 space-y-4">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <span className="font-mono-num font-bold text-sm text-amber-500">ex</span>
                        <span className="font-display font-semibold text-base text-slate-900 dark:text-white">
                          Exness {accTypeTag}
                        </span>
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-medium font-mono-num">
                          · #{maskAccountLogin(selectedSlideAcc.accountLogin)}
                        </span>
                      </div>
                      <span
                        className={`text-[11px] font-medium ${
                          selectedSlideAcc.connected
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-amber-500'
                        }`}
                      >
                        {selectedSlideAcc.connected
                          ? isActiveHeaderAcc
                            ? t(language, 'activeAccountStatus')
                            : 'Connected'
                          : 'Offline'}
                      </span>
                    </div>

                    <div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        {language === 'id' ? 'Saldo' : 'Balance'}
                      </div>
                      <div className="font-mono-num font-bold text-3xl text-slate-900 dark:text-white tracking-tight">
                        {formatUsdAmount(selectedSlideAcc.connected ? selectedSlideAcc.balance ?? selectedSlideAcc.equity ?? 0 : 0, selectedSlideAcc.currency)}
                      </div>
                      <div className={`text-xs mt-1 font-mono-num font-semibold ${floatingPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                        {language === 'id' ? 'Ekuitas' : 'Equity'}{' '}
                        {formatUsdAmount(selectedSlideAcc.connected ? selectedSlideAcc.equity ?? selectedSlideAcc.balance ?? 0 : 0, selectedSlideAcc.currency)}
                        {isActiveHeaderAcc
                          ? ` · Floating ${formatMoney(floatingPnl, { signed: true, currency: selectedSlideAcc.currency })}`
                          : ''}
                      </div>
                      <div className="text-xs text-slate-500 dark:text-slate-400 mt-1 font-mono-num">
                        {selectedSlideAcc.serverName} · {t(language, 'freeMarginShort')}:{' '}
                        {formatUsdAmount(selectedSlideAcc.connected ? selectedSlideAcc.freeMargin ?? selectedSlideAcc.equity ?? 0 : 0, selectedSlideAcc.currency)}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          if (!selectedSlideAcc.connected) {
                            void handleReconnectBroker(selectedSlideAcc);
                            return;
                          }
                          onSelectActiveBrokerAccount(selectedSlideAcc.id);
                          onSelectMode('exness_bridge');
                        }}
                        disabled={isActiveHeaderAcc || exnessConnecting}
                        className={`flex-1 py-2.5 px-4 rounded-lg text-xs font-medium transition-colors ${
                          isActiveHeaderAcc
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                            : 'bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white'
                        }`}
                      >
                        {isActiveHeaderAcc
                          ? t(language, 'modeExness')
                          : selectedSlideAcc.connected
                            ? t(language, 'makeActiveAccountBtn')
                            : exnessConnecting
                              ? language === 'id'
                                ? 'Menghubungkan…'
                                : 'Reconnecting…'
                              : 'Reconnect Broker'}
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleReconnectBroker(selectedSlideAcc)}
                        disabled={exnessConnecting}
                        className="px-3 py-2.5 rounded-lg border border-emerald-500/40 text-xs font-medium text-emerald-600 dark:text-emerald-400 disabled:opacity-50"
                      >
                        {exnessConnecting
                          ? language === 'id'
                            ? 'Menghubungkan…'
                            : 'Reconnecting…'
                          : 'Reconnect Broker'}
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          selectExistingAccountForForm(selectedSlideAcc);
                          scrollToMt5Form();
                        }}
                        className="px-3 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200"
                      >
                        {t(language, 'botDetailsBtn')}
                      </button>
                      {canAddMoreAccounts && (
                        <button
                          type="button"
                          onClick={startAddingNewAccountFlow}
                          className="px-3 py-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-semibold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1"
                        >
                          <Plus className="w-3.5 h-3.5" />
                          <span>{language === 'id' ? 'Tambah' : 'Add'}</span>
                        </button>
                      )}
                    </div>
                  </div>
                );
              }

              return (
                <div className="rounded-xl border border-dashed border-slate-300 dark:border-slate-700 bg-white dark:bg-[#111827]/70 p-5 space-y-4">
                  <div className="space-y-1">
                    <div className="font-display font-semibold text-base text-slate-900 dark:text-white flex items-center justify-between gap-2">
                      <span>{t(language, 'addNewAccountTitle')}</span>
                      <span className="text-[11px] font-mono-num text-emerald-600 dark:text-emerald-400">
                        {Math.max(0, quota.maxTraderAccounts - traderAccountsUsed)} {t(language, 'slotRemainingLabel')}
                      </span>
                    </div>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {language === 'id'
                        ? 'Server Standard · ID · password trading'
                        : 'Standard server · ID · trading password'}
                    </p>
                  </div>

                  {!realTradeUnlocked && !isAdminUser && (
                    <div className="rounded-lg border border-amber-500/30 bg-amber-500/10 p-2.5 text-[11px] text-amber-700 dark:text-amber-300 flex items-start gap-2">
                      <Lock className="w-3.5 h-3.5 mt-0.5 shrink-0" />
                      <span>{language === 'id' ? 'Real terkunci · daftar mitra + deposit $100' : 'Real locked · partner signup + $100 deposit'}</span>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={startAddingNewAccountFlow}
                    className="w-full py-2.5 px-4 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-emerald-600 dark:text-emerald-400 text-xs font-semibold transition-colors"
                  >
                    {t(language, 'chooseBrokerBtn')}
                  </button>
                </div>
              );
            })()}

            {/* Carousel Dots: Demo • Each Exness Account • + Add New */}
            <div className="flex items-center justify-center gap-2 pt-0.5">
              {!isRealMode && (
              <button
                type="button"
                onClick={() => setAccountSlide('DEMO')}
                aria-label={t(language, 'demoAccountTitle')}
                className={`w-2 h-2 rounded-full transition-colors ${
                  accountSlide === 'DEMO' ? 'bg-slate-900 dark:bg-white' : 'bg-slate-300 dark:bg-slate-700'
                }`}
              />
              )}
              {brokerAccounts.map((acc) => (
                <button
                  key={acc.id}
                  type="button"
                  onClick={() => selectExistingAccountForForm(acc)}
                  aria-label={acc.label}
                  className={`w-2 h-2 rounded-full transition-colors ${
                    accountSlide === acc.id
                      ? 'bg-emerald-500'
                      : acc.connected
                        ? 'bg-emerald-500/40 hover:bg-emerald-500/70'
                        : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                />
              ))}
              {canAddMoreAccounts && (
                <button
                  type="button"
                  onClick={startAddingNewAccountFlow}
                  aria-label={t(language, 'addAnotherExnessAccountBtn')}
                  className={`p-0.5 rounded transition-colors ${
                    accountSlide === 'NEW'
                      ? 'text-slate-900 dark:text-white'
                      : 'text-slate-400 dark:text-slate-600 hover:text-slate-700 dark:hover:text-slate-300'
                  }`}
                >
                  <Plus className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>

          {/* Connected Exness Accounts Switcher List */}
          {brokerAccounts.length > 0 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
                  {t(language, 'connectedExnessAccountsTitle')} ({traderAccountsUsed}/{quota.maxTraderAccounts})
                </h2>
                {canAddMoreAccounts ? (
                  <button
                    type="button"
                    onClick={startAddingNewAccountFlow}
                    className="inline-flex items-center gap-1 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{t(language, 'addAnotherExnessAccountBtn')}</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={onOpenPlans}
                    className="text-[11px] font-medium text-amber-600 dark:text-amber-400 hover:underline cursor-pointer"
                  >
                    {t(language, 'upgradeNowBtn')}
                  </button>
                )}
              </div>

              <div className="space-y-2">
                {brokerAccounts.map((acc) => {
                  const isActiveAcc = acc.id === activeBrokerId;
                  return (
                    <div
                      key={acc.id}
                      className={`rounded-lg border p-2.5 flex items-center justify-between gap-2 text-xs ${
                        isActiveAcc
                          ? 'border-emerald-500/50 bg-emerald-500/5'
                          : 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0B0F17]'
                      }`}
                    >
                      <button
                        type="button"
                        onClick={() => selectExistingAccountForForm(acc)}
                        className="min-w-0 text-left flex-1 cursor-pointer"
                      >
                        <div className="font-semibold text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-1.5">
                          <span className="font-mono-num">#{maskAccountLogin(acc.accountLogin)}</span>
                          <span className="text-[10px] font-mono-num px-1.5 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                            {acc.accountType}
                          </span>
                          <span
                            className={`text-[10px] font-medium ${
                              acc.connected ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-500'
                            }`}
                          >
                            {acc.connected ? 'ONLINE' : 'OFFLINE'}
                          </span>
                          {acc.accountType === 'REAL' &&
                            !isAdminUser &&
                            !(isAccountUnlockedForReal
                              ? isAccountUnlockedForReal(acc)
                              : acc.partnerRegistered) && (
                              <span className="text-[10px] font-semibold px-1.5 py-0.5 rounded border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300">
                                {t(language, 'awaitingAdminBadge')}
                              </span>
                            )}
                        </div>
                        <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {acc.serverName} · {formatMoney(Number(acc.balance ?? 0), { currency: acc.currency })}
                        </div>
                      </button>

                      <div className="flex items-center gap-1.5 shrink-0">
                        {!isActiveAcc && (
                          <button
                            type="button"
                            onClick={() => {
                              selectExistingAccountForForm(acc);
                              if (acc.connected) onSelectMode('exness_bridge');
                            }}
                            className="px-2 py-1 rounded border border-emerald-500/40 text-emerald-600 dark:text-emerald-400 text-[11px] font-medium hover:bg-emerald-500/10 cursor-pointer"
                          >
                            {t(language, 'makeActiveAccountBtn')}
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            if (window.confirm(language === 'id' ? `Hapus akun Exness #${maskAccountLogin(acc.accountLogin)} dari MiraTrade? Bot pada akun ini akan berhenti terhubung.` : `Remove Exness account #${maskAccountLogin(acc.accountLogin)} from MiraTrade? Bots on this account will disconnect.`)) void onRemoveBrokerAccount(acc.id);
                          }}
                          title={t(language, 'removeAccountBtn')}
                          className="px-2 py-1 rounded border border-rose-500/30 text-rose-500 text-[11px] font-medium hover:bg-rose-500/10 cursor-pointer"
                        >
                          {t(language, 'removeAccountBtn')}
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* 4-Step Collapsible Onboarding Checklist (auto-hides once all 4 steps are completed) */}
          {completedStepsCount < 4 && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
              <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setChecklistOpen((v) => !v)}
                className="flex-1 flex items-center justify-between text-left cursor-pointer"
              >
                <div>
                  <h2 className="font-display font-semibold text-base text-slate-900 dark:text-white">
                    {t(language, 'checklistTitle')}
                  </h2>
                  <p className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400 mt-0.5">
                    {completedStepsCount} / 4
                  </p>
                </div>
                <span className="p-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {checklistOpen ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                </span>
              </button>
              <HelpTip topic={HELP_TOPICS.brokerAccount} />
              </div>

              {/* 4-segment progress bar */}
              <div className="grid grid-cols-4 gap-1.5">
                {checklistSteps.map((step, idx) => (
                  <div
                    key={step.id}
                    className={`h-1.5 rounded-full transition-colors ${
                      idx < completedStepsCount
                        ? 'bg-emerald-500'
                        : 'bg-slate-200 dark:bg-slate-800'
                    }`}
                  />
                ))}
              </div>

              {checklistOpen && (
                <div className="space-y-2.5 pt-1">
                  {checklistSteps.map((step, idx) => (
                    <button
                      key={step.id}
                      type="button"
                      onClick={step.onClick}
                      className="w-full flex items-center justify-between gap-3 py-1.5 text-left group"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={`w-5 h-5 rounded-md flex items-center justify-center shrink-0 transition-colors ${
                            step.done
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-200 dark:bg-slate-800 border border-slate-300 dark:border-slate-700 text-transparent'
                          }`}
                        >
                          <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                        </span>
                        <span
                          className={`text-xs truncate transition-colors ${
                            step.done
                              ? 'text-slate-500 dark:text-slate-400'
                              : 'text-slate-900 dark:text-slate-100 font-medium group-hover:text-emerald-600 dark:group-hover:text-emerald-400'
                          }`}
                        >
                          {idx + 1}. {step.label}
                        </span>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 group-hover:translate-x-0.5 transition-transform" />
                    </button>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>

        {/* Right Column: Buka / Tertunda / Ditutup Preview + Real Trade Lock Status */}
        <div className="lg:col-span-6 space-y-4">
          {/* Mandatory Real Trading $100 Deposit Lock Card */}
          <div
            className={`rounded-xl border p-4 space-y-2.5 ${
              realTradeUnlocked
                ? 'border-emerald-500/40 bg-emerald-500/5'
                : 'border-amber-500/40 bg-amber-500/5'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {realTradeUnlocked ? (
                  <ShieldCheck className="w-4 h-4 text-emerald-500 shrink-0" />
                ) : (
                  <Lock className="w-4 h-4 text-amber-500 shrink-0" />
                )}
                <span className="font-display font-semibold text-xs text-slate-900 dark:text-white">
                  {isAdminUser
                    ? language === 'id'
                      ? 'Akses Admin Aktif'
                      : 'Admin Access Active'
                    : realTradeUnlocked
                      ? t(language, 'realTradeUnlockedBadge')
                      : t(language, 'realTradeLockedTitle')}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => onSelectMode('demo')}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium border ${
                    activeMode === 'demo'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Demo
                </button>
                <button
                  type="button"
                  onClick={() => onSelectMode('exness_bridge')}
                  className={`px-2.5 py-1 rounded text-[11px] font-medium border flex items-center gap-1 ${
                    activeMode === 'exness_bridge'
                      ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : realTradeUnlocked
                        ? 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                        : 'border-amber-500/30 text-amber-700 dark:text-amber-300 opacity-80'
                  }`}
                >
                  {!realTradeUnlocked && <Lock className="w-3 h-3" />}
                  <span>Real</span>
                </button>
              </div>
            </div>
            {!realTradeUnlocked && (
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {language === 'id' ? 'Real terkunci · daftar mitra + deposit $100' : 'Real locked · partner signup + $100 deposit'}
              </p>
            )}
          </div>

          {/* Paket satu baris kecil (mockup menu simple); rincian masa
              berlaku tetap di Pengaturan > Akun. */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-4 py-2.5 flex flex-wrap items-center justify-between gap-2.5">
            <div className="flex min-w-0 items-center gap-2 text-xs">
              <Clock
                className={`w-3.5 h-3.5 shrink-0 ${
                  planValidity.status === 'ACTIVE'
                    ? 'text-emerald-500'
                    : planValidity.status === 'EXPIRED'
                      ? 'text-rose-500'
                      : 'text-amber-500'
                }`}
              />
              <span className="font-medium text-slate-900 dark:text-white">
                {language === 'id' ? 'Paket' : 'Plan'} {planValidity.planName}
              </span>
              <span
                className={`truncate font-mono-num font-semibold ${
                  planValidity.status === 'ACTIVE'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : planValidity.status === 'EXPIRED'
                      ? 'text-rose-500'
                      : 'text-amber-600 dark:text-amber-400'
                }`}
                title={planValidity.subline}
              >
                · {planValidity.headline}
              </span>
            </div>
            <button
              type="button"
              onClick={onOpenPlans}
              className="px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {t(language, 'upgradeNowBtn')}
            </button>
          </div>

          {/* Riwayat Buka/Tertunda/Ditutup dilipat (mockup menu simple);
              jumlahnya tetap terlihat di baris lipatan. */}
          <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
            <summary className="cursor-pointer px-4 py-3 text-xs font-semibold text-slate-900 dark:text-slate-100">
              {language === 'id'
                ? `Riwayat & pengaturan akun — ${openPositions.length} terbuka · ${pendingLevels.length} tertunda · ${dedupeClosedTrades(closedTrades).length} ditutup · ketuk untuk buka`
                : `History & account settings — ${openPositions.length} open · ${pendingLevels.length} pending · ${dedupeClosedTrades(closedTrades).length} closed · tap to open`}
            </summary>
          <div className="overflow-hidden border-t border-slate-200 dark:border-slate-800">
            <div className="px-4 border-b border-slate-200 dark:border-slate-800 flex items-center gap-6">
              {(
                [
                  ['OPEN', t(language, 'tabOpen'), openPositions.length],
                  ['PENDING', t(language, 'tabPending'), pendingLevels.length],
                  ['CLOSED', t(language, 'tabClosed'), dedupeClosedTrades(closedTrades).length],
                ] as const
              ).map(([tabKey, tabLabel, count]) => {
                const active = ordersTab === tabKey;
                return (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setOrdersTab(tabKey)}
                    className={`py-3 text-xs font-medium flex items-center gap-1.5 border-b-2 transition-colors ${
                      active
                        ? 'border-emerald-500 text-slate-900 dark:text-white'
                        : 'border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200'
                    }`}
                  >
                    <span>{tabLabel}</span>
                    <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-[10px] font-mono-num">
                      {count}
                    </span>
                  </button>
                );
              })}
            </div>

            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-[340px] overflow-y-auto">
              {ordersTab === 'OPEN' &&
                (openPositions.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    {language === 'id' ? 'Belum ada posisi terbuka' : 'No open positions yet'}
                  </p>
                ) : (
                  openPositions.map((pos) => {
                    const decimals = getSymbolMeta(pos.symbol).decimals;
                    const pctBase = modeBalance ?? demoBalance;
                    const pct = pctBase > 0 ? (pos.unrealizedPnl / pctBase) * 100 : 0;
                    return (
                      <div key={pos.id} className="p-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-amber-500/15 border border-amber-500/30 flex items-center justify-center shrink-0">
                            <Coins className="w-4 h-4 text-amber-500" />
                          </div>
                          <div className="min-w-0">
                            <div className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                              {pos.symbol}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 truncate">
                              <span
                                className={
                                  pos.side === 'BUY'
                                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                    : 'text-rose-600 dark:text-rose-400 font-medium'
                                }
                              >
                                {pos.side}
                              </span>{' '}
                              <span className="font-mono-num">
                                {pos.lot.toFixed(2)} lot @ {pos.entryPrice.toFixed(decimals)}
                              </span>
                            </div>
                            <div className="flex items-center gap-1.5 mt-1 text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                                {ownerLabel(pos.botId)} · {language === 'id' ? 'Tingkat' : 'Level'} {pos.gridLevel}
                              </span>
                              <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                                TP
                              </span>
                              {pos.stopLoss > 0 && (
                                <span className="px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                                  SL
                                </span>
                              )}
                            </div>
                          </div>
                        </div>
                        <div className="text-right font-mono-num shrink-0">
                          <div
                            className={`text-sm font-semibold ${
                              pos.unrealizedPnl >= 0 ? 'text-emerald-500' : 'text-rose-500'
                            }`}
                          >
                            {pos.unrealizedPnl >= 0
                              ? `${formatMoney(pos.unrealizedPnl, { signed: true, currency: brokerProfile.currency })}`
                              : `${formatMoney(pos.unrealizedPnl, { currency: brokerProfile.currency })}`}
                          </div>
                          <div className="text-[11px] text-slate-400">
                            {pct >= 0 ? `+${pct.toFixed(2)}%` : `${pct.toFixed(2)}%`}
                          </div>
                        </div>
                      </div>
                    );
                  })
                ))}

              {ordersTab === 'PENDING' &&
                (pendingLevels.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    {language === 'id' ? 'Belum ada level tertunda' : 'No pending levels yet'}
                  </p>
                ) : (
                  pendingLevels.map((lvl) => {
                    const decimals = getSymbolMeta(symbol).decimals;
                    return (
                      <div key={`${lvl.botId || projectedBotId || 'bot'}-${lvl.side}-${lvl.level}`} className="p-4 flex items-center justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0">
                            <Coins className="w-4 h-4 text-slate-500" />
                          </div>
                          <div>
                            <div className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                              {symbol} · Grid {language === 'id' ? 'tingkat' : 'level'} {lvl.level}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                              <span
                                className={
                                  lvl.side === 'BUY'
                                    ? 'text-emerald-600 dark:text-emerald-400 font-medium'
                                    : 'text-rose-600 dark:text-rose-400 font-medium'
                                }
                              >
                                {lvl.side} LIMIT
                              </span>{' '}
                              {lvl.lot.toFixed(2)} lot @ {lvl.price.toFixed(decimals)}
                            </div>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[220px]">
                              {ownerLabel(lvl.botId ?? projectedBotId)}
                            </div>
                          </div>
                        </div>
                        <div className="text-right text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                          <div>TP {lvl.takeProfitPrice.toFixed(decimals)}</div>
                          <div>
                            {lvl.stopLossPrice > 0 ? `SL ${lvl.stopLossPrice.toFixed(decimals)}` : 'SL OFF'}
                          </div>
                        </div>
                      </div>
                    );
                  })
                ))}

              {ordersTab === 'CLOSED' &&
                (closedTrades.length === 0 ? (
                  <p className="p-6 text-center text-xs text-slate-500 dark:text-slate-400">
                    {language === 'id' ? 'Belum ada riwayat tertutup' : 'No closed history yet'}
                  </p>
                ) : (
                  closedTrades.slice(0, 20).map((tr) => {
                    const decimals = getSymbolMeta(tr.symbol).decimals;
                    return (
                      <div key={tr.id} className="p-4 flex items-center justify-between gap-3">
                        <div className="min-w-0">
                          <div className="font-display font-semibold text-sm text-slate-900 dark:text-white">
                            {tr.symbol}
                          </div>
                          <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-num">
                            {tr.side} {tr.lot.toFixed(2)} lot @ {tr.entryPrice.toFixed(decimals)} →{' '}
                            {tr.exitPrice.toFixed(decimals)}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate max-w-[260px]">
                            {ownerLabel(tr.botId)}
                          </div>
                        </div>
                        <div
                          className={`font-mono-num text-sm font-semibold shrink-0 ${
                            tr.pnl >= 0 ? 'text-emerald-500' : 'text-rose-500'
                          }`}
                        >
                          {tr.pnl >= 0 ? `${formatMoney(tr.pnl, { signed: true, currency: brokerProfile.currency })}` : `${formatMoney(tr.pnl, { currency: brokerProfile.currency })}`}
                        </div>
                      </div>
                    );
                  })
                ))}
            </div>
          </div>
          </details>
        </div>
      </div>

      {/* Akun Real & API: bagian lanjutan terlipat untuk pemula */}
      <section className="rounded-xl border border-amber-500/30 bg-amber-500/[0.04] dark:bg-amber-500/[0.06] p-4 space-y-3">
        <div className="flex items-center gap-1">
        <button type="button" onClick={() => setRealSectionOpen((v) => !v)} aria-expanded={realSectionOpen} className="flex-1 flex items-center justify-between gap-3 text-left cursor-pointer">
          <span>
            <span className="block font-display font-bold text-base text-slate-900 dark:text-white">
              {language === 'id' ? 'Akun Real & API (Lanjutan)' : 'Real Account & API (Advanced)'}
            </span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {language === 'id' ? 'Deposit · verifikasi · API · audit' : 'Deposit · verification · API · audit'}
            </span>
          </span>
          {realSectionOpen ? <ChevronUp className="w-5 h-5 shrink-0" /> : <ChevronDown className="w-5 h-5 shrink-0" />}
        </button>
        <HelpTip topic={HELP_TOPICS.realAccountRisk} />
        </div>
        <div role="note" className="rounded-lg border border-amber-500/40 bg-white/70 dark:bg-[#0B0F17]/70 p-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
          {language === 'id'
            ? 'RISIKO: Real = uang asli, bisa rugi seluruh deposit. Demo bukan jaminan hasil.'
            : 'RISK: Real = real money, can lose your whole deposit. Demo is not a result guarantee.'}
        </div>
        {realSectionOpen && (
        <div className="space-y-5">
      {/* Row 2: Exness Mandatory Referral Registration & $100 Deposit + Account Details */}
      <div ref={brokerSetupRef} className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        {/* Choose Broker Panel */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
          <div className="flex items-center gap-1">
            <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              {isReferralVerified && !isAdminUser
                ? language === 'id'
                  ? 'Langkah 3: Referral & Akun Exness Terverifikasi'
                  : 'Step 3: Exness Referral & Account Verified'
                : t(language, 'chooseBrokerTitle')}
            </h2>
            <HelpTip topic={HELP_TOPICS.realAccountRisk} />
          </div>

          {/* Free Basic Promo & Mandatory Exness Registration + $100 Deposit Verification */}
          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-4 space-y-3">
            {(!isReferralVerified || isAdminUser) && (
              <>
                <div className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
                  {t(language, 'freeBasicBannerTitle')}
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  {language === 'id'
                    ? '2 langkah wajib · Basic Rp49.000'
                    : '2 required steps · Basic Rp49,000'}
                </p>
                <div className="space-y-2.5 text-xs pt-1">
                  <div className="flex items-start gap-2 text-slate-800 dark:text-slate-100 font-medium">
                    <span className="w-4 h-4 rounded-full bg-emerald-600 text-white text-[10px] font-mono-num flex items-center justify-center shrink-0 mt-0.5">
                      1
                    </span>
                    <div className="flex-1 space-y-1.5 min-w-0">
                      <div>{t(language, 'freeBasicStep1')}</div>
                      <a
                        href={EXNESS_PARTNER_REGISTER_URL}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors"
                      >
                        <span>{t(language, 'registerExnessBtn')}</span>
                        <ExternalLink className="w-3.5 h-3.5" />
                      </a>
                      <div className="text-[11px] font-mono-num text-emerald-700 dark:text-emerald-400 break-all">
                        {EXNESS_PARTNER_REGISTER_URL}
                      </div>
                    </div>
                  </div>
                  <div className="flex items-start gap-2 text-slate-700 dark:text-slate-200 font-medium">
                    <span className="w-4 h-4 rounded-full border border-emerald-500 text-[10px] font-mono-num flex items-center justify-center text-emerald-500 shrink-0 mt-0.5">
                      2
                    </span>
                    <span>{t(language, 'freeBasicStep2')}</span>
                  </div>
                </div>
              </>
            )}

            {/* Option 3 Hybrid Verification: Partnership API + Admin Approval Queue */}
            <div
              className={`${
                !isReferralVerified || isAdminUser
                  ? 'pt-3 border-t border-emerald-500/20'
                  : ''
              } space-y-2.5 text-xs`}
            >
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label
                    htmlFor="exness-referral-email"
                    className="block text-[11px] text-slate-600 dark:text-slate-300 mb-1"
                  >
                    {t(language, 'exnessEmailLabel')}
                  </label>
                  <input
                    id="exness-referral-email"
                    type="email"
                    value={exnessEmail}
                    readOnly={isReferralVerified && !isAdminUser}
                    onChange={(e) => {
                      if (!(isReferralVerified && !isAdminUser)) {
                        setExnessEmail(e.target.value);
                      }
                    }}
                    aria-label={t(language, 'exnessEmailLabel')}
                    className={`${inputClass} ${
                      isReferralVerified && !isAdminUser ? 'opacity-80 cursor-not-allowed' : ''
                    }`}
                  />
                </div>
                <div>
                  <label
                    htmlFor="exness-referral-login"
                    className="flex items-center justify-between gap-1 text-[11px] text-slate-600 dark:text-slate-300 mb-1"
                  >
                    <span>{t(language, 'accountLoginLabel')}</span>
                    {isAccountLoginLocked && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                        <Lock className="w-3 h-3" />
                        <span>{language === 'id' ? 'Terkunci' : 'Locked'}</span>
                      </span>
                    )}
                  </label>
                  <input
                    id="exness-referral-login"
                    type="text"
                    inputMode="numeric"
                    value={accountLogin}
                    readOnly={isAccountLoginLocked}
                    onChange={(e) => {
                      if (!isAccountLoginLocked) {
                        setAccountLogin(e.target.value);
                      }
                    }}
                    aria-label={t(language, 'accountLoginLabel')}
                    className={`${inputClass} ${
                      isAccountLoginLocked
                        ? 'opacity-80 cursor-not-allowed border-emerald-500/40'
                        : ''
                    }`}
                  />
                </div>
              </div>

              {/* Current Verification Status Card */}
              <div
                className={`rounded-lg border p-3 space-y-1.5 text-[11px] ${
                  isReferralVerified
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                    : referralStatus === 'PENDING_ADMIN'
                      ? 'border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      : referralStatus === 'REJECTED'
                        ? 'border-rose-500/40 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                        : 'border-slate-200 dark:border-slate-700 bg-white/70 dark:bg-[#0B0F17]/70 text-slate-600 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center gap-1.5 font-semibold">
                  {isReferralVerified ? (
                    <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                  ) : referralStatus === 'PENDING_ADMIN' ? (
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                  ) : referralStatus === 'REJECTED' ? (
                    <XCircle className="w-3.5 h-3.5 shrink-0" />
                  ) : (
                    <Lock className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <span>
                    {isAdminUser
                      ? language === 'id'
                        ? 'Akses Admin · tanpa deposit $100'
                        : 'Admin Access · no $100 deposit'
                      : referralStatus === 'AUTO_VERIFIED'
                        ? t(language, 'referralStatusAuto')
                        : referralStatus === 'APPROVED'
                          ? t(language, 'referralStatusApproved')
                          : referralStatus === 'PENDING_ADMIN'
                            ? t(language, 'referralStatusPending')
                            : referralStatus === 'REJECTED'
                              ? t(language, 'referralStatusRejected')
                              : t(language, 'referralStatusUnverified')}
                  </span>
                </div>
                {!isAdminUser && isReferralVerified && (
                  <p className="leading-relaxed opacity-90">
                    {language === 'id'
                      ? `Terverifikasi${accountLogin ? ` #${maskAccountLogin(accountLogin)}` : ''} · deposit $100 · ID terkunci`
                      : `Verified${accountLogin ? ` #${maskAccountLogin(accountLogin)}` : ''} · $100 deposit · ID locked`}
                  </p>
                )}
                {!isAdminUser &&
                  !isReferralVerified &&
                  (referralCheckResult?.partnerNote || referralRecord?.partnerNote) && (
                    <p className="leading-relaxed opacity-90">
                      {referralStatus === 'REJECTED'
                        ? referralRecord?.partnerNote || referralCheckResult?.partnerNote
                        : referralCheckResult?.partnerNote || referralRecord?.partnerNote}
                    </p>
                  )}
              </div>

              {(!isReferralVerified || isAdminUser) && (
                <div className="flex flex-wrap items-center gap-2">
                  {!isReferralVerified && (
                    <button
                      type="button"
                      disabled={referralChecking || !userSignedIn}
                      onClick={() => {
                        void handleRunReferralVerification();
                      }}
                      className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium transition-colors cursor-pointer"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${referralChecking ? 'animate-spin' : ''}`} />
                      <span>
                        {referralChecking
                          ? t(language, 'verifyingReferralBtn')
                          : t(language, 'verifyReferralBtn')}
                      </span>
                    </button>
                  )}

                  {isAdminUser && onOpenAdminQueue && (
                    <button
                      type="button"
                      onClick={onOpenAdminQueue}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-medium transition-colors cursor-pointer"
                    >
                      <UserCheck className="w-3.5 h-3.5" />
                      <span>
                        {language === 'id' ? 'Buka Antrean Admin' : 'Open Admin Queue'}
                      </span>
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Exclusive Official Broker: Exness */}
          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-slate-700 dark:text-slate-200">
                {t(language, 'partnerBrokersTitle')}
              </span>
              <span className="text-emerald-600 dark:text-emerald-400 font-medium">
                {t(language, 'trustedLabel')}
              </span>
            </div>

            <button
              type="button"
              onClick={scrollToMt5Form}
              className="w-full flex items-center justify-between p-3 rounded-lg border border-emerald-500/50 bg-slate-50 dark:bg-[#0B0F17] text-left transition-colors"
            >
              <div className="flex items-center gap-3">
                <span className="font-mono-num font-bold text-sm text-amber-500">ex</span>
                <div>
                  <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                    Exness (Partner Resmi / MT5 Standard)
                  </div>
                  <div className="text-[11px] text-amber-600 dark:text-amber-400">
                    {isExnessActive && realTradeUnlocked
                      ? t(language, 'activeAccountStatus')
                      : t(language, 'waitingActivation')}
                  </div>
                </div>
              </div>
              <div className="flex items-center gap-2 text-xs font-mono-num text-emerald-500">
                <ChevronRight className="w-4 h-4" />
              </div>
            </button>
          </div>
        </div>

        {/* Rincian Akun (Account Details 7-Row Ledger) */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <span className="font-mono-num font-bold text-sm text-amber-500">ex</span>
              <div>
                <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                  {t(language, 'accountDetailsTitle')}
                </h2>
                <div className="text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                  Exness · {serverName}{' '}
                  {accountLogin ? `· #${maskAccountLogin(accountLogin)}` : ''}
                </div>
              </div>
            </div>
            <span
              className={`text-xs font-medium ${
                isExnessActive && realTradeUnlocked
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {isExnessActive && realTradeUnlocked
                ? t(language, 'activeAccountStatus')
                : t(language, 'waitingActivation')}
            </span>
          </div>

          {(!isExnessActive || !realTradeUnlocked) && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3.5 space-y-3">
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-2.5">
                  <Flag className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
                  <div className="text-xs space-y-0.5">
                    <div className="font-medium text-slate-900 dark:text-slate-100">
                      {isAdminUser
                        ? language === 'id'
                          ? 'Siap Dihubungkan (Mode Admin)'
                          : 'Ready to Connect (Admin Mode)'
                        : t(language, 'waitingActivation')}
                    </div>
                    <div className="text-slate-500 dark:text-slate-400">
                      {isAdminUser
                        ? language === 'id'
                          ? 'Admin: hubungkan di bawah, tanpa deposit $100'
                          : 'Admin: connect below, no $100 deposit'
                        : language === 'id'
                          ? `Deposit min. $100${accountLogin ? ` · #${maskAccountLogin(accountLogin)}` : ''}`
                          : `Min. $100 deposit${accountLogin ? ` · #${maskAccountLogin(accountLogin)}` : ''}`}
                    </div>
                  </div>
                </div>
                {isAdminUser ? (
                  <button
                    type="button"
                    onClick={scrollToMt5Form}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {t(language, 'chooseBrokerBtn')}
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={referralChecking}
                    onClick={() => {
                      void handleRunReferralVerification();
                    }}
                    className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    {referralChecking ? '...' : t(language, 'activateAccountBtn')}
                  </button>
                )}
              </div>

              {regWarning && (
                <div className="text-[11px] text-amber-600 dark:text-amber-400 font-medium">
                  {regWarning}
                </div>
              )}
            </div>
          )}

          {/* Exact 7-row Account Ledger */}
          <div className="divide-y divide-slate-100 dark:divide-slate-800 text-xs">
            {[
              [t(language, 'balance'), formatMoney(displayedBalance, { currency: brokerProfile.currency })],
              [t(language, 'equity'), formatMoney(displayedEquity, { currency: brokerProfile.currency })],
              [t(language, 'unrealizedPnlLabel'), formatMoney(displayedPnl, { signed: true, currency: brokerProfile.currency })],
              [t(language, 'marginLabel'), formatMoney(displayedMargin, { currency: brokerProfile.currency })],
              [t(language, 'freeMarginLabel'), formatMoney(displayedFreeMargin, { currency: brokerProfile.currency })],
              [t(language, 'marginLevelLabel'), displayedMarginLevel],
              [t(language, 'leverageLabel'), displayedLeverage],
            ].map(([rowLabel, rowVal]) => (
              <div key={rowLabel} className="py-2.5 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">{rowLabel}</span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  {rowVal}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Row 3: MT5 Standard (TickerAll) Connect Form + Risk Audit Trail */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <form
          ref={mt5FormRef}
          onSubmit={handleSubmit}
          className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 flex items-center gap-2">
                <Link2 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>
                  {isAddingNewAccount
                    ? language === 'id'
                      ? `Tambah Akun Exness Baru (${Math.min(quota.maxTraderAccounts, traderAccountsUsed + 1)}/${quota.maxTraderAccounts})`
                      : `Add New Exness Account (${Math.min(quota.maxTraderAccounts, traderAccountsUsed + 1)}/${quota.maxTraderAccounts})`
                    : t(language, 'mt5ConnectTitle')}
                </span>
                <HelpTip topic={HELP_TOPICS.mt5Connect} />
              </h2>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-1 leading-relaxed">
                {language === 'id'
                  ? 'Login MT5 Standard via TickerAll'
                  : 'Standard MT5 login via TickerAll'}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {isAddingNewAccount && brokerAccounts.length > 0 && (
                <button
                  type="button"
                  onClick={() => selectExistingAccountForForm(brokerProfile)}
                  className="text-[11px] font-medium text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                >
                  {language === 'id' ? 'Batal' : 'Cancel'}
                </button>
              )}
              <span className="text-xs font-mono-num text-emerald-600 dark:text-emerald-400 whitespace-nowrap">
                {!isAddingNewAccount && brokerProfile.connected ? 'CONNECTED' : `Slot ${traderAccountsUsed}/${quota.maxTraderAccounts}`}
              </span>
            </div>
          </div>

          {accountQuotaFull && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300 flex items-center justify-between gap-3">
              <span>{accountQuotaCheck.message || t(language, 'limitReachedAccounts')}</span>
              <button
                type="button"
                onClick={onOpenPlans}
                className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium whitespace-nowrap shrink-0"
              >
                {t(language, 'upgradeNowBtn')}
              </button>
            </div>
          )}

          {isAddingNewAccount && brokerAccounts.length > 0 && !isAdminUser && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300 flex items-start gap-2">
              <Clock className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{language === 'id' ? 'Akun ke-2 dst: persetujuan Admin wajib' : '2nd+ account: Admin approval required'}</span>
            </div>
          )}

          <div className="rounded-lg border border-emerald-500/30 bg-emerald-500/5 p-3 text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
            {language === 'id'
              ? 'Standard biasa saja · bukan Cent/Trial'
              : 'Regular Standard only · not Cent/Trial'}
          </div>

              {/* Quick Server Presets */}
              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t(language, 'mt5ServerPresetLabel')}
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {(isAdminUser ? ['Exness-MT5Trial17', 'Exness-MT5Real10', 'Exness-MT5Real', 'Exness-MT5Real8'] : ['Exness-MT5Real10', 'Exness-MT5Real', 'Exness-MT5Real8']).map(
                    (preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => {
                          setServerName(preset);
                        }}
                        className={`px-2.5 py-1 rounded-md text-[11px] font-mono-num border transition-colors ${
                          serverName === preset
                            ? 'border-emerald-500 bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-semibold'
                            : 'border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {preset}
                      </button>
                    )
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    {t(language, 'mt5ServerInputLabel')}
                  </label>
                  <input
                    type="text"
                    value={serverName}
                    onChange={(e) => setServerName(e.target.value)}
                    aria-label={t(language, 'mt5ServerInputLabel')}
                    required
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    {t(language, 'accountTypeLabel')}
                  </label>
                  {isAdminUser ? (
                    <select value={accountType} onChange={(e) => setAccountType(e.target.value as 'REAL' | 'DEMO')} aria-label={t(language, 'accountTypeLabel')} className={inputClass}>
                      <option value="REAL">REAL — Standard biasa (bukan Cent)</option>
                      <option value="DEMO">DEMO — Exness MT5 Trial (khusus admin/LIVE)</option>
                    </select>
                  ) : (
                    <input type="text" value="REAL — Standard biasa (bukan Cent)" readOnly aria-label={t(language, 'accountTypeLabel')} className={`${inputClass} opacity-80 cursor-not-allowed`} />
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="flex items-center justify-between gap-1 text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    <span>{t(language, 'accountLoginLabel')}</span>
                    {isAccountLoginLocked && (
                      <span className="inline-flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                        <Lock className="w-3 h-3" />
                        <span>{language === 'id' ? 'Terkunci' : 'Locked'}</span>
                      </span>
                    )}
                  </label>
                  <input
                    type="text"
                    inputMode="numeric"
                    value={accountLogin}
                    readOnly={isAccountLoginLocked}
                    onChange={(e) => {
                      if (!isAccountLoginLocked) {
                        setAccountLogin(e.target.value);
                      }
                    }}
                    aria-label={t(language, 'accountLoginLabel')}
                    required
                    className={`${inputClass} ${
                      isAccountLoginLocked
                        ? 'opacity-80 cursor-not-allowed border-emerald-500/40'
                        : ''
                    }`}
                  />
                  {isAccountLoginLocked && (
                    <p className="text-[10px] text-emerald-600 dark:text-emerald-400 mt-1 leading-tight">
                      {language === 'id'
                        ? 'ID terkunci · sama dengan akun terverifikasi'
                        : 'ID locked · matches verified account'}
                    </p>
                  )}
                </div>
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    {t(language, 'mt5TradePasswordLabel')}
                  </label>
                  <div className="relative">
                    <input
                      type={showMt5Password ? 'text' : 'password'}
                      value={mt5Password}
                      onChange={(e) => setMt5Password(e.target.value)}
                      aria-label={t(language, 'mt5TradePasswordLabel')}
                      required={isAddingNewAccount || !brokerProfile.connected}
                      autoComplete="off"
                      className={`${inputClass} pr-9`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowMt5Password((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 dark:hover:text-slate-200"
                      aria-label="Toggle MT5 Password Visibility"
                    >
                      {showMt5Password ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                  </div>
                </div>
              </div>

              <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                {language === 'id'
                  ? 'Password tidak disimpan di database'
                  : 'Password never stored in database'}
              </p>
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-3 space-y-1.5 text-[11px]">
            <div className="text-slate-600 dark:text-slate-400">
              {language === 'id' ? 'Tautan mitra resmi:' : 'Official partner link:'}{' '}
              <a
                href={EXNESS_PARTNER_REGISTER_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="font-mono-num text-emerald-600 dark:text-emerald-400 underline break-all"
              >
                {EXNESS_PARTNER_REGISTER_URL}
              </a>
            </div>
            <div className="text-slate-500 dark:text-slate-400">
              {language === 'id'
                ? 'Trial/Cent ditolak · latihan lewat Demo'
                : 'Trial/Cent rejected · practice in Demo'}
            </div>
          </div>

          {(exnessError || regWarning) && (
            <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-600 dark:text-rose-400 break-words overflow-hidden">
              {exnessError || regWarning}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={exnessConnecting || accountQuotaFull}
              className="px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-50 text-white text-xs font-medium transition-colors"
            >
              {exnessConnecting ? (
                <span className="inline-flex items-center gap-2">
                  <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                  <span>
                    {t(
                      language,
                      exnessConnectStage === 'registering'
                        ? 'connectStageRegistering'
                        : exnessConnectStage === 'deploying'
                          ? 'connectStageDeploying'
                          : exnessConnectStage === 'waiting'
                            ? 'connectStageWaiting'
                            : exnessConnectStage === 'balance'
                              ? 'connectStageBalance'
                              : exnessConnectStage === 'retrying'
                                ? 'connectStageRetrying'
                                : 'connectStageContacting'
                    )}{' '}
                    ({connectElapsedSec}s)
                  </span>
                </span>
              ) : (
                t(language, 'connectExnessBtn')
              )}
            </button>
            {exnessConnecting && (
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {language === 'id' ? 'Jangan tutup halaman ini' : 'Do not close this page'}
              </span>
            )}
            {!isAddingNewAccount && brokerProfile.connected && (
              <>
                <button
                  type="button"
                  onClick={() => void onRefreshExnessSnapshot(brokerProfile.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-medium"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>{t(language, 'refreshSnapshotBtn')}</span>
                </button>
                <button
                  type="button"
                  onClick={() => void onDisconnectExness(brokerProfile.id)}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-rose-500/40 text-rose-600 dark:text-rose-400 text-xs font-medium"
                >
                  <Unplug className="w-3.5 h-3.5" />
                  <span>{t(language, 'disconnectExnessBtn')}</span>
                </button>
              </>
            )}
          </div>
        </form>

        {/* Risk Audit Trail */}
        <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-3">
          <div className="flex items-center gap-2">
            <Shield className="w-4 h-4 text-amber-500" />
            <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              {t(language, 'riskAuditTitle')}
            </h2>
            <HelpTip topic={HELP_TOPICS.realAccountRisk} />
          </div>

          {riskLogs.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400 py-8 text-center">
              {language === 'id' ? 'Belum ada peristiwa risiko' : 'No risk events yet'}
            </p>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-slate-800 max-h-80 overflow-y-auto">
              {riskLogs
                .filter(
                  (log, idx, arr) =>
                    idx ===
                    arr.findIndex(
                      (l) =>
                        l.eventType === log.eventType &&
                        l.symbol === log.symbol &&
                        l.message === log.message &&
                        Math.abs(l.createdAt - log.createdAt) < 60_000
                    )
                )
                .map((log) => (
                <div key={log.id} className="py-2.5 text-xs space-y-1">
                  <div className="flex items-center justify-between font-mono-num">
                    <span
                      className={
                        log.severity === 'CRITICAL'
                          ? 'text-rose-600 dark:text-rose-400 font-semibold'
                          : log.severity === 'WARNING'
                            ? 'text-amber-600 dark:text-amber-400 font-semibold'
                            : 'text-emerald-600 dark:text-emerald-400 font-semibold'
                      }
                    >
                      {log.eventType} · {log.symbol}
                    </span>
                    <span className="text-slate-400">
                      {new Date(log.createdAt).toLocaleTimeString()}
                    </span>
                  </div>
                  <p className="text-slate-600 dark:text-slate-300 break-words whitespace-pre-wrap">{log.message}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
        </div>
        )}
      </section>
    </div>
  );
};
