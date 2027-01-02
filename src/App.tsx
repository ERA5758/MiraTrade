import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  formatMoney,
  formatUsdInAccountMoney,
  maskAccountLogin,
  setActiveAccountCurrency,
  setMoneyDisplayLanguage,
  setUsdToActiveAccountRate,
} from './utils/money';
import {
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { authErrorCode, authErrorMessage } from './utils/passwordSecurity';
import {
  Activity,
  Brain,
  CreditCard,
  LineChart,
  Link2,
  Sun,
  Moon,
  LogIn,
  LogOut,
  Menu,
  X,
  CheckCircle2,
  ChevronRight,
  Clock,
  UserCheck,
  Target,
  LayoutGrid,
} from 'lucide-react';
import {
  computeSubscriptionExpiryMs,
  evaluatePlanValidity,
  formatValidityDate,
  getPlanDurationDays,
} from './utils/planValidity';
import { formatTimeUntilOpen, getMarketSessionStatus } from './utils/marketHours';
import { auth, googleProvider } from './firebase';
import {
  subscribeToOrderPushDetailed,
  unsubscribeFromOrderPush,
} from './services/pushNotifications';
import {
  closeDemoPosition,
  deleteDemoBot,
  demoKillSwitch,
  fetchDemoState,
  migrateDemoState,
  resetDemoBalance,
  resolveDemoScannerApproval,
  setDemoGlobalTarget,
  updateDemoBotConfig,
  upsertDemoBot,
  type DemoServerState,
} from './services/demoEngineClient';
import {
  deleteActiveBotFromCloud,
  deleteBotConfigFromCloud,
  deleteBrokerProfileFromCloud,
  fetchUserProfile,
  loadActiveBotsFromCloud,
  loadBacktestRunsFromCloud,
  loadBotConfigsFromCloud,
  loadBrokerProfilesFromCloud,
  loadClosedTradesFromCloud,
  loadCustomStrategiesFromCloud,
  loadOpenPositionsFromCloud,
  loadRiskLogsFromCloud,
  loadSubscriptionInvoicesFromCloud,
  saveActiveBotToCloud,
  saveBacktestRunToCloud,
  saveBotConfigToCloud,
  saveBrokerProfileToCloud,
  saveClosedTradeToCloud,
  saveCustomStrategyToCloud,
  saveRiskLogToCloud,
  saveSubscriptionInvoiceToCloud,
  submitReferralVerificationRequest,
  subscribeAllReferralVerifications,
  subscribeMyReferralVerifications,
  upsertUserProfile,
} from './services/firestoreService';
import {
  ADMIN_EMAIL,
  DEFAULT_BOT_CONFIG,
  DEFAULT_CUSTOM_RULE,
  getSymbolMeta,
  PLAN_QUOTAS,
  brokerAccountKind,
  isCentBrokerProfile,
  isCentCurrency,
  checkAccountQuota,
  SYMBOL_CATALOG,
  type ActiveBot,
  type AIAnalysisResult,
  type BacktestResult,
  type BillingCycle,
  type BotConfig,
  type BrokerProfile,
  type Candle,
  type ClosedTrade,
  type ExecutionMode,
  type ExnessConnectCredentials,
  type GlobalDailyTargetConfig,
  type Language,
  type MarketQuote,
  type NewsEvent,
  type OpenPosition,
  type OrderSoundPreset,
  type PlanId,
  type ProtectionStatus,
  type ReferralVerificationRecord,
  type ReferralVerificationStatus,
  type RiskLogEntry,
  type ScannerJournalEntry,
  type ServerReferralCheckResponse,
  type SubscriptionInvoice,
  type UsdtInvoice,
  type UsdtNetwork,
  type ThemeMode,
  type Timeframe,
  resolveBotTimeframe,
  botSerialLabel,
  isBotSerial,
  normalizeBrokerSymbol,
  isTimeframe,
} from './types/trading';
import {
  analyzeMarketForEntry,
  buildDefaultBotName,
  calculatePositionPnl,
  computeOrderStops,
  computeProjectedGridLevels,
  gridOrderLimitReached,
  planGridPendingPlacements,
  rateLimitRetryDelayMs,
  shouldTakeoverExecutorLease,
  shouldRecenterGridAnchor,
  maxGridOpenOrders,
  evaluateSmartProtection,
  getDefaultPointsForSymbol,
  pointsToAccountMoney,
  isStaleOrAutoBotName,
  resolveDailyTargetUsd,
  resolveDisplayBotName,
  stripBelajarFromBotName,
} from './engine/gridEngine';
import {
  evaluateDailyMaxLoss,
  normalizeMaxLoss,
  wibDayKey,
  wibDayStartMs,
} from './engine/dailyLoss';
import {
  computeTechnicalSnapshot,
  formatCustomRuleSummary,
  getLatestCustomIndicatorState,
} from './engine/indicators';
import {
  fetchMarketCandlesResilient,
  fetchMarketQuotesResilient,
  fetchNewsCalendarResilient,
  safeParseJson,
  TF_SECONDS,
} from './engine/marketDataFallback';
import { dedupeClosedTrades } from './engine/tradeJournal';
import {
  buildChartAnnotation,
  evaluateScalpingGuardrails,
  evaluateScanner,
  formatScannerCaption,
  GRID_MICRO_SL_ATR_MULT,
  GRID_MICRO_STEP_ATR_MULT,
  latestScalpingSignal,
  shouldAddGridMicroLevel,
  normalizeScannerJournalEntry,
  normalizeScannerMode,
  scannerAllowedForPlan,
  scalpingPreset,
  applyScalpingPreset,
} from './engine/scalping';
import { ScannerJournal, ScannerPopup } from './components/ScalpingScanner';
import { DayTradeView } from './components/DayTradeView';
import { dayTradePremiumAllowedForPlan, demoConnectAllowedForPlan } from './engine/daytrade';
import { t } from './i18n/translations';
import { TradingChart } from './components/TradingChart';
import { TradingViewSymbolPicker } from './components/TradingViewSymbolPicker';
import { GridConfigPanel } from './components/GridConfigPanel';
import { EaCatalogView } from './components/EaCatalogView';
import { MiraOrbitDashboard } from './components/MiraOrbitDashboard';
import { EaHidupPanel } from './components/EaHidupPanel';
import { MarketScanPanel, type ScanResult } from './components/MarketScanPanel';
import { botDeadlinePassed, deadlineReminderDue, formatWibDateTime } from './engine/botDeadline';
import { PositionsLedger } from './components/PositionsLedger';
import { NewsProtectionBar } from './components/NewsProtectionBar';
import { AIAnalystView } from './components/AIAnalystView';
import { BacktestView } from './components/BacktestView';
import { ExnessRiskView } from './components/ExnessRiskView';
import { UsagePlanView } from './components/UsagePlanView';
import { ChallengePanel } from './components/ChallengePanel';
import { MiraAssistantView, type MiraCustomBotDraft, type MiraProposal } from './components/MiraAssistantView';
import { MiraChatButton } from './components/MiraChatButton';
import { SettingsView } from './components/SettingsView';
import { BotProfileView } from './components/BotProfileView';
import { AdminReferralView } from './components/AdminReferralView';
import { AdminQrisView } from './components/AdminQrisView';
import { AdminUsdtView } from './components/AdminUsdtView';
import { AdminScannerChannelView } from './components/AdminScannerChannelView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SplashScreen } from './components/SplashScreen';
import { GuidedTour, type TourTab } from './components/GuidedTour';
import { GoogleAuthGate } from './components/GoogleAuthGate';
import { HelpTip } from './components/HelpTip';
import {
  hasManualLanguage,
  initialLanguage,
  saveManualLanguage,
  setDisplayLocale,
} from './i18n/language';
import { installEnglishDomTranslator } from './i18n/domTranslator';
import { HELP_TOPICS } from './components/helpContent';
import {
  dispatchSystemOrderNotification,
  OrderNotifications,
  playOrderCloseChime,
  type OrderNotificationItem,
} from './components/OrderNotifications';

type NavTab = 'exness' | 'terminal' | 'ea-catalog' | 'daytrade' | 'settings' | 'ai' | 'backtest' | 'plans' | 'admin' | 'mira';

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

const EMPTY_BROKER_PROFILE: BrokerProfile = {
  id: 'exness-primary',
  brokerName: 'Exness',
  connectionMethod: 'tickerall',
  label: 'Exness',
  serverName: 'Exness-MT5Real10',
  accountLogin: '',
  accountType: 'REAL',
  bridgeEndpoint: '',
  connected: false,
  activated: false,
  partnerRegistered: false,
  firstDeposit100Confirmed: false,
  leverage: '1:1',
};

// Metadata terstruktur bot untuk notifikasi WhatsApp server: nama bot,
// strategi, indikator CUSTOM/parameter GRID dari konfigurasi bot itu.
// Server memvalidasi + memformatnya; klien tidak mengirim teks bebas.
function waBotContextPayload(bot: ActiveBot) {
  const cfg = bot.config;
  return {
    name: resolveDisplayBotName(cfg, { executionMode: bot.executionMode }),
    serial: botSerialLabel(bot.id, bot.serial),
    // Nama preset selalu dikirim bila bot membawa scalpingStrategyId,
    // walau botType-nya GRID (kasus Range Rejection 1 Jan 2027):
    // server memetakan serial bot ke EA LIVE dari nama ini, bukan
    // dari nomor serial.
    strategyName: cfg.scalpingStrategyId
      ? scalpingPreset(cfg.scalpingStrategyId).name
      : cfg.strategyName || '',
    scalpingStrategyId: cfg.scalpingStrategyId || '',
    scalpingIndicatorLabel: cfg.scalpingStrategyId
      ? scalpingPreset(cfg.scalpingStrategyId).indicatorLabel
      : '',
    botType: cfg.botType,
    symbol: cfg.symbol,
    timeframe: resolveBotTimeframe(cfg),
    direction: cfg.direction,
    customRule: cfg.customRule,
    gridLevels: cfg.gridLevels,
    gridStepPoints: cfg.gridStepPoints,
    orderPerLevelLot: cfg.orderPerLevelLot,
    baseVolumeLot: cfg.baseVolumeLot,
    dynamicGridEnabled: cfg.dynamicGridEnabled,
  };
}

export default function App() {
  // Preferences: Dark/Light + ID/EN
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('aurum_theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  // Bahasa: pilihan manual tersimpan menang; pertama dibuka mengikuti
  // bahasa browser/HP (id -> Indonesia, selain itu Inggris).
  const [language, setLanguage] = useState<Language>(() => initialLanguage());
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    return localStorage.getItem('aurum_first_bot') === '1' ? 'terminal' : 'exness';
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  // Hasil Scan Pasar terakhir: tombol Play penjelasan Mira di Dashboard
  // Orbit membacakan hasil ini sambil menunjuk EA yang disebut.
  const [lastMarketScan, setLastMarketScan] = useState<{ scan: ScanResult; symbol: string } | null>(null);

  // Setiap ganti tab utama mulai dari atas; posisi gulir tab sebelumnya
  // tidak terbawa (Pengaturan dulu bisa terbuka di bagian bawah).
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'auto' });
  }, [activeTab]);
  const [tourOpen, setTourOpen] = useState(false);
  const [onboardingDismissed, setOnboardingDismissed] = useState(false);
  const tourCheckedUidRef = useRef<string | null>(null);

  // Auth & Cloud State
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [savingCloud, setSavingCloud] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Trading & Execution State
  const [activeMode, setActiveMode] = useState<ExecutionMode>('demo');
  const [pendingRealSwitch, setPendingRealSwitch] = useState<{
    brokerAccountId?: string;
    botId?: string;
  } | null>(null);
  const [draftExecutionMode, setDraftExecutionMode] = useState<ExecutionMode>('demo');
  const [draftBrokerAccountId, setDraftBrokerAccountId] = useState<string>('');
  const [startAddNewAccountTrigger, setStartAddNewAccountTrigger] = useState<number>(0);
  const [demoBalance, setDemoBalance] = useState<number>(() => {
    const raw = Number(localStorage.getItem('miratrade_demo_balance'));
    return Number.isFinite(raw) && raw >= 0 ? raw : 10000;
  });
  const [serverDailyGuard, setServerDailyGuard] = useState<any>(null);
  const [globalDailyTargets, setGlobalDailyTargets] = useState<Record<string, GlobalDailyTargetConfig>>(() => {
    try {
      const raw = localStorage.getItem('miratrade_global_daily_targets');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  });
  const [config, setConfig] = useState<BotConfig>(DEFAULT_BOT_CONFIG);
  const [timeframe, setTimeframe] = useState<Timeframe>('M15');
  const [activeBots, setActiveBots] = useState<ActiveBot[]>(() => {
    try {
      const tombRaw = localStorage.getItem('miratrade_bot_tombstones_v1');
      const tombParsed = tombRaw ? JSON.parse(tombRaw) : [];
      const tombstones = new Set(
        Array.isArray(tombParsed) ? tombParsed.map(String) : []
      );
      const raw = localStorage.getItem('miratrade_active_bots');
      const parsed = raw ? JSON.parse(raw) : [];
      if (!Array.isArray(parsed)) return [];
      // Tombstone menang sejak render pertama: bot terhapus tidak
      // tampil aktif sesaat pun dari salinan localStorage lama.
      return parsed
        .filter((b) => b && b.id && !tombstones.has(String(b.id)))
        .map((b) => ({
          ...b,
          serial: isBotSerial(b.serial) ? b.serial : botSerialLabel(b.id, b.serial),
        }));
    } catch {
      return [];
    }
  });
  const [showBotCreator, setShowBotCreator] = useState<boolean>(false);
  const [expandedBotId, setExpandedBotId] = useState<string | null>(null);
  const [profileBotId, setProfileBotId] = useState<string | null>(null);
  const [profileInitialTab, setProfileInitialTab] = useState<'overview' | 'details'>('overview');
  const [showSymbolPicker, setShowSymbolPicker] = useState<boolean>(false);

  // Live Market Data
  const [quotes, setQuotes] = useState<Record<string, MarketQuote>>({});
  const [candles, setCandles] = useState<Candle[]>([]);
  const [candlesSymbol, setCandlesSymbol] = useState<string>(DEFAULT_BOT_CONFIG.symbol);
  const [candlesSource, setCandlesSource] = useState<string>('');
  const [candlesFetchedAt, setCandlesFetchedAt] = useState<number>(0);
  const [chartReloadNonce, setChartReloadNonce] = useState(0);
  // Harga broker MT5 per akun|simbol|timeframe (mode Real). Chart, anchor,
  // sinyal, dan order akun terhubung memakai harga ini, bukan feed umum.
  const [brokerMarket, setBrokerMarket] = useState<
    Record<
      string,
      {
        quote: MarketQuote | null;
        candles: Candle[];
        candleSource: string;
        fetchedAt: number;
        error?: string;
        brokerSymbol?: string;
      }
    >
  >({});
  const [newsEvents, setNewsEvents] = useState<NewsEvent[]>([]);
  const [simulatedNewsActive, setSimulatedNewsActive] = useState(false);

  // Active Positions, History, Logs (Demo local positions vs Live Exness broker positions)
  const [openPositions, setOpenPositions] = useState<OpenPosition[]>(() => {
    try {
      const raw = localStorage.getItem('miratrade_open_positions');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed.filter((p: OpenPosition) => p && p.mode !== 'exness_bridge')
        : [];
    } catch {
      return [];
    }
  });
  const [brokerPositions, setBrokerPositions] = useState<OpenPosition[]>([]);
  const [brokerPendingOrders, setBrokerPendingOrders] = useState<
    Array<{
      orderId: string;
      brokerAccountId: string;
      botId?: string;
      symbol: string;
      side: 'BUY' | 'SELL';
      type: string;
      lot: number;
      openPrice: number;
      takeProfit: number;
      stopLoss: number;
      comment?: string;
    }>
  >([]);
  const [closedTrades, setClosedTrades] = useState<ClosedTrade[]>(() => {
    try {
      const raw = localStorage.getItem('miratrade_closed_trades');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
    } catch {
      return [];
    }
  });
  const [riskLogs, setRiskLogs] = useState<RiskLogEntry[]>([]);
  // Jurnal Mira AI Scanner Pro: demo dari server, Real persisten lokal.
  const [demoScannerJournal, setDemoScannerJournal] = useState<ScannerJournalEntry[]>([]);
  const [realScannerJournal, setRealScannerJournal] = useState<ScannerJournalEntry[]>(() => {
    try {
      const raw = localStorage.getItem('miratrade_scanner_journal_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed)
        ? parsed
            .map((e) => normalizeScannerJournalEntry(e))
            .filter((e): e is ScannerJournalEntry => Boolean(e))
            .slice(0, 100)
        : [];
    } catch {
      return [];
    }
  });
  const [scannerPopupEntry, setScannerPopupEntry] = useState<ScannerJournalEntry | null>(null);
  const [scannerAiText, setScannerAiText] = useState<string>('');
  const [scannerAiLoading, setScannerAiLoading] = useState(false);
  const seenScannerIdsRef = useRef<Set<string> | null>(null);
  const lastScalpingSignalBarRef = useRef<Record<string, number>>({});
  const maxLossNotifiedRef = useRef<Set<string>>(new Set());
  const maxLossClosingRef = useRef<Set<string>>(new Set());
  const pendingRealScannerRef = useRef<
    Record<string, { approve: () => void; expiresAt: number }>
  >({});
  const [savedConfigs, setSavedConfigs] = useState<BotConfig[]>([]);
  const [cloudBacktests, setCloudBacktests] = useState<Partial<BacktestResult>[]>([]);

  // AI Analyst State
  const [aiAnalysis, setAiAnalysis] = useState<AIAnalysisResult | null>(null);
  const [aiLoading, setAiLoading] = useState(false);
  const [aiError, setAiError] = useState<string | null>(null);

  // Usage Limits & Plan State
  const [planId, setPlanId] = useState<PlanId>(() => {
    const saved = localStorage.getItem('aurum_plan');
    return saved === 'PRO' || saved === 'ADVANCED' ? saved : 'BASIC';
  });
  const [billingCycle, setBillingCycle] = useState<BillingCycle>(() => {
    return localStorage.getItem('aurum_billing') === '12M' ? '12M' : '1M';
  });
  const [subscriptionExpiresAtMs, setSubscriptionExpiresAtMs] = useState<number | null>(() => {
    const raw = Number(localStorage.getItem('miratrade_sub_expires') || 0);
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  });
  const [firstLiveConnectedAtMs, setFirstLiveConnectedAtMs] = useState<number | null>(() => {
    const raw = Number(localStorage.getItem('miratrade_first_live_at') || 0);
    return Number.isFinite(raw) && raw > 0 ? raw : null;
  });
  const [basicPromoUsedAtMs, setBasicPromoUsedAtMs] = useState<number | null>(null);
  const [basicRegularPaidAtMs, setBasicRegularPaidAtMs] = useState<number | null>(null);
  const [subscriptionInvoices, setSubscriptionInvoices] = useState<SubscriptionInvoice[]>([]);
  const [activeInvoice, setActiveInvoice] = useState<SubscriptionInvoice | null>(null);
  const [activeUsdtInvoice, setActiveUsdtInvoice] = useState<UsdtInvoice | null>(null);
  const [usdtInvoices, setUsdtInvoices] = useState<UsdtInvoice[]>([]);
  const [usdtCheckoutLoadingPlan, setUsdtCheckoutLoadingPlan] = useState<PlanId | null>(null);
  const [checkoutLoadingPlan, setCheckoutLoadingPlan] = useState<PlanId | null>(null);
  const [topupCheckoutLoading, setTopupCheckoutLoading] = useState<number | null>(null);
  const [verifyingTransactionId, setVerifyingTransactionId] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [hasStartedFirstBot, setHasStartedFirstBot] = useState<boolean>(
    () => localStorage.getItem('aurum_first_bot') === '1'
  );
  const [hasSelectedPlan, setHasSelectedPlan] = useState<boolean>(
    () => localStorage.getItem('aurum_selected_plan') === '1'
  );
  const [referralRecords, setReferralRecords] = useState<ReferralVerificationRecord[]>([]);
  const referralRecord = useMemo(() => {
    if (!user) return null;
    return (
      referralRecords.find((r) => r.docId === user.uid) ||
      referralRecords.find((r) => !String(r.docId || '').includes('_acc_')) ||
      null
    );
  }, [referralRecords, user]);
  const [serverReferralCheck, setServerReferralCheck] =
    useState<ServerReferralCheckResponse | null>(null);
  const [referralChecking, setReferralChecking] = useState(false);
  const [referralHydrated, setReferralHydrated] = useState(false);
  const [aiUsageDate, setAiUsageDate] = useState<string>(() => {
    const savedDate = localStorage.getItem('aurum_ai_date');
    const today = getTodayIsoDate();
    return savedDate === today ? savedDate : today;
  });
  const [aiAgentUsedCount, setAiAgentUsedCount] = useState<number>(() => {
    const savedDate = localStorage.getItem('aurum_ai_date');
    const today = getTodayIsoDate();
    if (savedDate !== today) return 0;
    const raw = Number(localStorage.getItem('aurum_ai_used') || 0);
    return Number.isFinite(raw) && raw >= 0 ? raw : 0;
  });

  // Multi-Account Exness SaaS State (MT5 Standard via TickerAll saja)
  const [brokerAccounts, setBrokerAccounts] = useState<BrokerProfile[]>([]);
  const [activeBrokerId, setActiveBrokerId] = useState<string>('');
  const [exnessConnecting, setExnessConnecting] = useState(false);
  const [exnessConnectStage, setExnessConnectStage] = useState<string>('contacting');
  const [exnessError, setExnessError] = useState<string | null>(null);

  const brokerProfile = useMemo<BrokerProfile>(
    () =>
      brokerAccounts.find((a) => a.id === activeBrokerId) ||
      brokerAccounts.find((a) => a.connected) ||
      brokerAccounts[0] ||
      EMPTY_BROKER_PROFILE,
    [activeBrokerId, brokerAccounts]
  );

  const resolveBrokerAccount = useCallback(
    (brokerAccountId?: string): BrokerProfile | undefined => {
      if (brokerAccountId) {
        const found = brokerAccounts.find(
          (a) => a.id === brokerAccountId || a.accountLogin === brokerAccountId
        );
        if (found) return found;
      }
      return (
        brokerAccounts.find((a) => a.id === activeBrokerId) ||
        brokerAccounts.find((a) => a.connected) ||
        brokerAccounts[0]
      );
    },
    [activeBrokerId, brokerAccounts]
  );

  const getPersistentSessionKey = (): string => {
    try {
      const existing = localStorage.getItem('miratrade_exness_session_key');
      if (existing && existing.trim()) return existing.trim();
      const created = `sess-${crypto.randomUUID().replace(/-/g, '').slice(0, 14)}`;
      localStorage.setItem('miratrade_exness_session_key', created);
      return created;
    } catch {
      return `sess-${Math.random().toString(36).slice(2, 12)}`;
    }
  };

  const sessionKeyRef = useRef<string>(getPersistentSessionKey());
  const resolveAccountSessionKey = useCallback((acc?: BrokerProfile | null): string => {
    if (acc?.sessionKey && acc.sessionKey.trim()) return acc.sessionKey.trim();
    return sessionKeyRef.current;
  }, []);
  const firebaseTokenRef = useRef<string>('');
  const candlesBySymbolRef = useRef<Record<string, Candle[]>>({});
  const lastCustomSignalBarRef = useRef<Record<string, number>>({});
  // Anchor siklus grid per bot: ditetapkan SEKALI saat bot aktif/siklus
  // baru, disimpan persisten, dan tidak bergerak mengikuti harga.
  const cycleAnchorByBotRef = useRef<
    Record<string, { anchor: number; step?: number; resetAt?: number }>
  >((() => {
    try {
      const raw = localStorage.getItem('miratrade_cycle_anchors_v1');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  })());
  // Anchor disimpan di ref; tick ini membuat proyeksi/chart membaca
  // ulang anchor terkunci begitu terpasang. Tanpa ini proyeksi jatuh
  // ke harga berjalan (anchor = mid tiap render) sehingga level
  // pending terlihat trailing mengejar harga dan tidak pernah tersentuh.
  const [cycleAnchorsTick, setCycleAnchorsTick] = useState(0);
  const persistCycleAnchors = () => {
    setCycleAnchorsTick((v) => v + 1);
    try {
      localStorage.setItem(
        'miratrade_cycle_anchors_v1',
        JSON.stringify(cycleAnchorByBotRef.current)
      );
    } catch {
      /* penyimpanan lokal tidak tersedia */
    }
  };
  const lastOrderTimeByBotRef = useRef<Record<string, number>>({});
  const lastCycleCloseTimeByBotRef = useRef<Record<string, number>>({});
  const hadOpenPosByBotRef = useRef<Record<string, boolean>>({});
  const emptyPositionsSinceByBotRef = useRef<Record<string, number>>({});
  const inFlightBrokerOrderRef = useRef<Record<string, boolean>>({});
  // Identitas sesi/tab ini sebagai eksekutor bot. Server hanya menerima
  // order dari satu sesi pemegang lease per akun+simbol; tab/sesi lama
  // tanpa identitas ini ditolak (bot hantu).
  const clientSessionIdRef = useRef<string>((() => {
    try {
      const existing = sessionStorage.getItem('miratrade_client_session_id');
      if (existing) return existing;
      const fresh = `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
      sessionStorage.setItem('miratrade_client_session_id', fresh);
      return fresh;
    } catch {
      return `sess-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    }
  })());
  const executorTakeoverRef = useRef(false);
  // Sejak kapan lease scope dipegang sesi lain (untuk takeover tab
  // yang sedang terlihat) dan percobaan pemasangan pending per level
  // (anti-dobel/anti-burst; pending broker sungguhan yang sudah
  // terpasang tidak dipasang ulang).
  const executorHeldSinceRef = useRef<Record<string, number>>({});
  const pendingPlacementAttemptRef = useRef<Record<string, number>>({});
  const [executorIsThisTab, setExecutorIsThisTab] = useState<boolean | null>(null);
  // Bot yang sudah dihentikan/dihapus di perangkat ini: tidak boleh hidup
  // lagi dari gabungan localStorage+cloud dan tidak boleh membuka order.
  const botTombstonesRef = useRef<Set<string>>((() => {
    try {
      const raw = localStorage.getItem('miratrade_bot_tombstones_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
    } catch {
      return new Set<string>();
    }
  })());
  const persistBotTombstones = () => {
    try {
      localStorage.setItem(
        'miratrade_bot_tombstones_v1',
        JSON.stringify([...botTombstonesRef.current].slice(-200))
      );
    } catch {
      /* penyimpanan lokal tidak tersedia */
    }
  };
  // Registry nama+seri+timeframe bot yang pernah terlihat di perangkat
  // ini, supaya posisi/pending/jurnal bot yang sudah dihapus tetap bisa
  // dilabeli pemiliknya dan TF bot tidak berubah jadi M15 saat salinan
  // cloud kehilangan field timeframe (rules lama belum ter-deploy).
  const botRegistryRef = useRef<
    Record<string, { name: string; serial: string; timeframe?: Timeframe; executionMode?: ExecutionMode }>
  >((() => {
    try {
      const raw = localStorage.getItem('miratrade_bot_registry_v1');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  })());
  const persistBotRegistry = () => {
    try {
      localStorage.setItem('miratrade_bot_registry_v1', JSON.stringify(botRegistryRef.current));
    } catch {
      /* penyimpanan lokal tidak tersedia */
    }
  };
  // Scope akun+simbol yang lease eksekutornya dipegang sesi lain: bot di
  // scope itu tidak dieksekusi dari tab ini.
  const [executorBlockedScopes, setExecutorBlockedScopes] = useState<Set<string>>(new Set());
  const executorBlockedScopesRef = useRef<Set<string>>(new Set());
  // Jumlah order bot yang sedang terkirim (in-flight) ikut dihitung ke
  // batas order, bukan hanya yang sudah tampil sebagai posisi.
  const inFlightOrderCountRef = useRef<Record<string, number>>({});
  // Server-side demo engine sync (demo bots run on the server 24/7 now)
  const demoServerSyncedRef = useRef<boolean>(false);
  const demoHydrationDoneRef = useRef<boolean>(false);
  const demoSeenClosedIdsRef = useRef<Set<string> | null>(null);
  const demoLocalRef = useRef<{
    activeBots: ActiveBot[];
    openPositions: OpenPosition[];
    closedTrades: ClosedTrade[];
    demoBalance: number;
    globalDailyTargets: Record<string, GlobalDailyTargetConfig>;
    timeframe: Timeframe;
  } | null>(null);
  const brokerOrderErrorCooldownRef = useRef<Record<string, number>>({});
  // Peta posisi broker -> bot pemiliknya, persisten supaya atribusi
  // selamat dari reload. Tanpa ini posisi bot sendiri tampak tanpa
  // pemilik dan diklaim bot lain / statistik tercampur.
  const brokerPosBotMapRef = useRef<Record<string, string>>((() => {
    try {
      const raw = localStorage.getItem('miratrade_broker_pos_bot_v1');
      const parsed = raw ? JSON.parse(raw) : {};
      return parsed && typeof parsed === 'object' ? parsed : {};
    } catch {
      return {};
    }
  })());
  const persistBrokerPosBotMap = () => {
    try {
      localStorage.setItem(
        'miratrade_broker_pos_bot_v1',
        JSON.stringify(brokerPosBotMapRef.current)
      );
    } catch {
      /* penyimpanan lokal tidak tersedia */
    }
  };
  const prevBrokerPosMapRef = useRef<Record<string, OpenPosition>>({});
  // Niat atribusi: order bot yang terkirim tanpa positionId terbaca
  // (pending/fill belakangan) diklaim posisi tak berpemilik berikutnya
  // yang simbol+arah+lotnya sama dalam 5 menit, supaya order bot
  // sendiri terhitung statistik bot itu, bukan hilang.
  const pendingAttributionRef = useRef<
    Array<{ accountId: string; symbol: string; side: string; lot: number; botId: string; gridLevel: number; at: number }>
  >([]);
  const seenBrokerJournalIdsRef = useRef<Set<string> | null>(null);
  // Kunci log batas order bot agar peringatan tidak spam tiap tick.
  const gridLimitLoggedRef = useRef<Record<string, string>>({});
  // Akun yang snapshot pertamanya sudah terbaca sesudah muat ulang.
  // Bot tidak menembak order sebelum snapshot pertama: hitungan
  // posisi/pending client masih kosong saat itu, sehingga order
  // terkirim lalu ditahan server "belum terbaca" padahal UI sesaat
  // kemudian menampilkan pending yang sama.
  const snapshotReadyAccountsRef = useRef<Set<string>>(new Set());
  // Waktu snapshot broker terakhir terbaca per akun: recentering
  // anchor hanya boleh dari snapshot segar, bukan daftar pending
  // basi/kosong sesudah snapshot gagal.
  const lastBrokerSnapshotAtRef = useRef<Record<string, number>>({});
  const [brokerJournalError, setBrokerJournalError] = useState<string | null>(null);

  const [orderNotifications, setOrderNotifications] = useState<OrderNotificationItem[]>([]);
  const [orderSoundEnabled, setOrderSoundEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('miratrade_order_sound');
    return saved !== '0';
  });
  const [orderSoundPreset, setOrderSoundPreset] = useState<OrderSoundPreset>(() => {
    const saved = localStorage.getItem('miratrade_order_sound_preset');
    if (
      saved === 'cash_register' ||
      saved === 'crystal_bell' ||
      saved === 'victory_fanfare' ||
      saved === 'digital_ping' ||
      saved === 'soft_harp' ||
      saved === 'custom_file'
    ) {
      return saved;
    }
    return 'chime';
  });
  const [customTpAudioData, setCustomTpAudioData] = useState<string | null>(() => {
    return localStorage.getItem('miratrade_custom_tp_audio');
  });
  const [customTpAudioName, setCustomTpAudioName] = useState<string | null>(() => {
    return localStorage.getItem('miratrade_custom_tp_audio_name');
  });
  const [browserNotifEnabled, setBrowserNotifEnabled] = useState<boolean>(() => {
    const saved = localStorage.getItem('miratrade_browser_notif');
    if (typeof window !== 'undefined' && 'Notification' in window) {
      return saved === '1' && Notification.permission === 'granted';
    }
    return false;
  });

  // Keep Web Push registered while the toggle is on: subscriptions live in
  // server memory, so re-registering on app open / sign-in self-heals after
  // a server restart and is what lets order-close pushes arrive while the
  // app is closed.
  useEffect(() => {
    if (!browserNotifEnabled || !user) return;
    let cancelled = false;
    let lastAttemptMs = 0;
    const register = async () => {
      const now = Date.now();
      if (now - lastAttemptMs < 30_000) return;
      lastAttemptMs = now;
      const idToken = await user.getIdToken().catch(() => '');
      if (!cancelled && idToken) {
        const result = await subscribeToOrderPushDetailed(idToken);
        if (!result.ok && !cancelled) {
          // One retry: right after a deploy the service worker may still
          // be updating, which is exactly when registration used to fail
          // silently while the toggle kept showing Aktif.
          lastAttemptMs = 0;
          setTimeout(() => {
            if (!cancelled) void register();
          }, 10_000);
        }
      }
    };
    void register();
    const onVisible = () => {
      if (document.visibilityState === 'visible') void register();
    };
    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onVisible);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onVisible);
    };
  }, [browserNotifEnabled, user]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
    setTimeout(() => setToastMsg(null), 3200);
  }, []);

  const dismissOrderNotification = useCallback((id: string) => {
    setOrderNotifications((prev) => prev.filter((item) => item.id !== id));
  }, []);

  const notifyClosedOrders = useCallback(
    (trades: ClosedTrade[]) => {
      if (trades.length === 0) return;
      const now = Date.now();
      const created: OrderNotificationItem[] = trades.slice(0, 3).map((trade) => ({
        id: `notif-${trade.id}-${Math.random().toString(36).slice(2, 6)}`,
        trade,
        createdAt: now,
      }));
      setOrderNotifications((prev) => [...created, ...prev].slice(0, 3));
      for (const item of created) {
        setTimeout(() => {
          setOrderNotifications((prev) => prev.filter((n) => n.id !== item.id));
        }, 5500);
      }

      const hasTakeProfit = trades.some((tr) => tr.reason === 'TP_HIT');
      const netPnl = trades.reduce((acc, tr) => acc + tr.pnl, 0);
      if (orderSoundEnabled) {
        playOrderCloseChime(
          hasTakeProfit || netPnl >= 0,
          orderSoundPreset,
          customTpAudioData
        );
      }
      if (browserNotifEnabled) {
        void dispatchSystemOrderNotification(trades, language);
      }
    },
    [browserNotifEnabled, customTpAudioData, language, orderSoundEnabled, orderSoundPreset]
  );

  useEffect(() => {
    try {
      localStorage.setItem(
        'miratrade_scanner_journal_v1',
        JSON.stringify(realScannerJournal.slice(0, 100))
      );
    } catch {
      /* penyimpanan lokal tidak tersedia */
    }
  }, [realScannerJournal]);

  // Hasil akhir posisi Real dihubungkan ke jurnal scanner bila
  // positionId broker cocok, atau bot+simbol+arah sama dan waktu buka
  // dekat dengan keputusan scanner.
  useEffect(() => {
    setRealScannerJournal((prev) => {
      let changed = false;
      const next = prev.map((entry) => {
        if (entry.outcomePnl !== undefined || !entry.positionId) return entry;
        const trade = closedTrades.find(
          (tr) =>
            tr.mode === 'exness_bridge' &&
            (tr.brokerPositionId === entry.positionId || tr.id === entry.positionId)
        );
        if (!trade) return entry;
        changed = true;
        return { ...entry, outcomePnl: trade.pnl, outcomeReason: trade.reason };
      });
      return changed ? next : prev;
    });
  }, [closedTrades]);

  // Pending persetujuan Real yang lewat 45 detik hangus.
  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now();
      setRealScannerJournal((prev) => {
        let changed = false;
        const next = prev.map((entry) => {
          if (entry.status === 'PENDING_APPROVAL' && entry.expiresAt && now > entry.expiresAt) {
            changed = true;
            delete pendingRealScannerRef.current[entry.id];
            return { ...entry, status: 'EXPIRED' as const, decidedAt: now };
          }
          return entry;
        });
        return changed ? next : prev;
      });
      setScannerPopupEntry((prev) =>
        prev?.status === 'PENDING_APPROVAL' && prev.expiresAt && now > prev.expiresAt
          ? { ...prev, status: 'EXPIRED', decidedAt: now }
          : prev
      );
    }, 1000);
    return () => clearInterval(id);
  }, []);

  const scannerJournal = useMemo(() => {
    const byId = new Map<string, ScannerJournalEntry>();
    for (const entry of [...realScannerJournal, ...demoScannerJournal]) {
      if (!byId.has(entry.id)) byId.set(entry.id, entry);
    }
    return Array.from(byId.values())
      .sort((a, b) => b.createdAt - a.createdAt)
      .slice(0, 100);
  }, [demoScannerJournal, realScannerJournal]);

  // --- Server-side demo engine sync -------------------------------------
  // Demo bots/positions/balance/history are owned by the server now; this
  // only mirrors server state into the UI and notifies on newly closed
  // demo orders detected between polls.
  const applyDemoServerState = useCallback(
    (state: DemoServerState, notifyNewCloses: boolean) => {
      demoServerSyncedRef.current = true;
      setDemoBalance(state.balance);
      setActiveBots((prev) =>
        [
          ...prev.filter(
            (b) =>
              b.executionMode === 'exness_bridge' &&
              !botTombstonesRef.current.has(b.id)
          ),
          ...state.bots
            .filter((b) => b && b.id && !botTombstonesRef.current.has(b.id))
            .map((b) => ({
              ...b,
              executionMode: 'demo' as const,
              serial: isBotSerial(b.serial)
                ? b.serial
                : botSerialLabel(b.id, b.serial),
            })),
        ].slice(0, 20)
      );
      setOpenPositions(state.openPositions);
      setClosedTrades((prev) => {
        const exness = prev.filter((tr) => tr.mode === 'exness_bridge');
        return dedupeClosedTrades([...state.closedTrades, ...exness])
          .sort((a, b) => b.closedAt - a.closedAt)
          .slice(0, 300);
      });
      setGlobalDailyTargets((prev) => ({ ...prev, demo: state.globalDailyTarget }));
      const journal = (state.scannerJournal || [])
        .map((e) => normalizeScannerJournalEntry(e))
        .filter((e): e is ScannerJournalEntry => Boolean(e));
      setDemoScannerJournal(journal);
      if (seenScannerIdsRef.current === null) {
        seenScannerIdsRef.current = new Set(journal.map((e) => e.id));
        const pending = journal.find(
          (e) => e.status === 'PENDING_APPROVAL' && (!e.expiresAt || e.expiresAt > Date.now())
        );
        if (pending) setScannerPopupEntry((prev) => prev || pending);
      } else {
        const fresh = journal.filter((e) => !seenScannerIdsRef.current?.has(e.id));
        for (const e of journal) seenScannerIdsRef.current.add(e.id);
        const toShow =
          fresh.find((e) => e.status === 'PENDING_APPROVAL') || fresh[0];
        if (toShow) {
          setScannerAiText('');
          setScannerPopupEntry((prev) => prev || toShow);
        } else {
          // Perbarui pop-up demo yang sedang terbuka (status WA/hasil).
          setScannerPopupEntry((prev) => {
            if (!prev || prev.executionMode !== 'demo') return prev;
            return journal.find((e) => e.id === prev.id) || prev;
          });
        }
      }
      for (const [botId, runtime] of Object.entries(state.botRuntime || {})) {
        if (runtime?.cycleAnchor)
          cycleAnchorByBotRef.current[botId] = {
            anchor: runtime.cycleAnchor,
            step: runtime.cycleStep,
          };
      }
      if (demoSeenClosedIdsRef.current === null) {
        demoSeenClosedIdsRef.current = new Set(state.closedTrades.map((tr) => tr.id));
      } else {
        const fresh = state.closedTrades.filter(
          (tr) => !demoSeenClosedIdsRef.current?.has(tr.id)
        );
        for (const tr of state.closedTrades) demoSeenClosedIdsRef.current.add(tr.id);
        if (notifyNewCloses && fresh.length > 0) {
          notifyClosedOrders(fresh.slice(0, 3));
        }
      }
    },
    [notifyClosedOrders]
  );

  useEffect(() => {
    demoLocalRef.current = {
      activeBots,
      openPositions,
      closedTrades,
      demoBalance,
      globalDailyTargets,
      timeframe,
    };
  });

  const syncDemoFromServer = useCallback(
    async (idToken: string): Promise<boolean> => {
      const res = await fetchDemoState(idToken);
      if (res.exists && res.state) {
        applyDemoServerState(res.state, true);
        return true;
      }
      // No server state yet: one-time migration of the legacy local demo
      // state (only after cloud hydration, so cloud copies are included).
      if (!demoHydrationDoneRef.current) return false;
      const local = demoLocalRef.current;
      if (!local) return false;
      const migrated = await migrateDemoState(idToken, {
        balance: local.demoBalance,
        bots: local.activeBots.filter((b) => b.executionMode !== 'exness_bridge'),
        openPositions: local.openPositions.filter((pos) => pos.mode !== 'exness_bridge'),
        closedTrades: local.closedTrades.filter((tr) => (tr.mode || 'demo') === 'demo'),
        globalDailyTarget: local.globalDailyTargets['demo'] || {
          enabled: false,
          unit: 'USD',
          usd: 100,
          pct: 2,
        },
        timeframe: local.timeframe,
      });
      if (migrated.state) applyDemoServerState(migrated.state, false);
      return Boolean(migrated.state);
    },
    [applyDemoServerState]
  );

  // Poll server demo state so positions/balance/history stay live while the
  // app is open (the bot itself runs on the server even when it is closed).
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const poll = async () => {
      if (!demoHydrationDoneRef.current) return;
      try {
        const token = await user.getIdToken().catch(() => '');
        if (!token || cancelled) return;
        firebaseTokenRef.current = token;
        if (demoServerSyncedRef.current) {
          const res = await fetchDemoState(token);
          if (!cancelled && res.exists && res.state) {
            applyDemoServerState(res.state, true);
          }
        } else {
          await syncDemoFromServer(token);
        }
      } catch {
        // transient failure: retry on next poll, keep last known state
      }
    };
    const id = setInterval(() => void poll(), 5000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [user, applyDemoServerState, syncDemoFromServer]);

  const demoCommand = useCallback(
    async (fn: (idToken: string) => Promise<{ state: DemoServerState | null }>) => {
      const token =
        firebaseTokenRef.current ||
        (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '');
      if (!token) throw new Error('Sesi login tidak terbaca. Masuk ulang ke akun MiraTrade (Google atau email/password), lalu coba lagi.');
      const res = await fn(token);
      if (res.state) applyDemoServerState(res.state, true);
      return res;
    },
    [applyDemoServerState]
  );


  const handleScannerApprove = useCallback(
    async (entry: ScannerJournalEntry) => {
      if (entry.executionMode === 'demo') {
        try {
          await demoCommand((token) => resolveDemoScannerApproval(token, entry.id, true));
          setScannerPopupEntry(null);
          showToast('Sinyal scanner disetujui, posisi demo dibuka.');
        } catch (err) {
          showToast(err instanceof Error ? err.message : 'Persetujuan scanner gagal.');
        }
        return;
      }
      const pending = pendingRealScannerRef.current[entry.id];
      if (!pending || Date.now() > pending.expiresAt) {
        setRealScannerJournal((prev) =>
          prev.map((e) =>
            e.id === entry.id ? { ...e, status: 'EXPIRED' as const, decidedAt: Date.now() } : e
          )
        );
        setScannerPopupEntry((prev) =>
          prev?.id === entry.id ? { ...prev, status: 'EXPIRED', decidedAt: Date.now() } : prev
        );
        showToast('Sinyal scanner sudah hangus, posisi tidak dibuka.');
        return;
      }
      delete pendingRealScannerRef.current[entry.id];
      setRealScannerJournal((prev) =>
        prev.map((e) =>
          e.id === entry.id ? { ...e, status: 'APPROVED' as const, decidedAt: Date.now() } : e
        )
      );
      setScannerPopupEntry(null);
      pending.approve();
    },
    [demoCommand, showToast]
  );

  const handleScannerReject = useCallback(
    async (entry: ScannerJournalEntry) => {
      if (entry.executionMode === 'demo') {
        try {
          await demoCommand((token) => resolveDemoScannerApproval(token, entry.id, false));
        } catch {
          // Status akhir tetap terbaca dari polling state demo.
        }
        setScannerPopupEntry(null);
        return;
      }
      delete pendingRealScannerRef.current[entry.id];
      setRealScannerJournal((prev) =>
        prev.map((e) =>
          e.id === entry.id ? { ...e, status: 'REJECTED' as const, decidedAt: Date.now() } : e
        )
      );
      setScannerPopupEntry(null);
    },
    [demoCommand]
  );

  const handleScannerAnalyzeAi = useCallback(
    async (entry: ScannerJournalEntry) => {
      setScannerAiLoading(true);
      setScannerAiText('');
      try {
        const token =
          firebaseTokenRef.current ||
          (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '');
        if (!token) throw new Error('Sesi login tidak terbaca. Masuk ulang ke akun MiraTrade (Google atau email/password), lalu coba lagi.');
        const res = await fetch('/api/mira-assistant/chat', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            text: 'Analisis mendalam hasil Mira AI Scanner Pro ini: jelaskan dengan bahasa awam kenapa engine memberi keputusan dan skor itu, risiko utamanya, dan apa yang perlu diperhatikan sebelum entry. Jangan mengubah keputusan/skor dan jangan mengarang pola di luar data terstruktur.',
            history: [],
            language: document.documentElement.lang === 'en' ? 'en' : 'id',
            scannerDepth: 'deep',
            scannerEntry: entry,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok || !data?.ok) {
          throw new Error(data?.error || 'Analisis Mira AI gagal.');
        }
        setScannerAiText(String(data.reply || ''));
      } catch (err) {
        setScannerAiText(
          err instanceof Error ? err.message : 'Analisis Mira AI gagal.'
        );
      } finally {
        setScannerAiLoading(false);
      }
    },
    []
  );

  // Apply Dark/Light, Language & Usage State to <html> / localStorage
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('aurum_theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
    setDisplayLocale(language);
    setMoneyDisplayLanguage(language);
    // Pilihan manual saja yang disimpan (di handleToggleLanguage);
    // hasil deteksi tidak ditulis agar tidak mengunci bahasa.
    if (language !== 'en') return;
    return installEnglishDomTranslator();
  }, [language]);

  useEffect(() => {
    localStorage.setItem('aurum_plan', planId);
  }, [planId]);

  useEffect(() => {
    localStorage.setItem('aurum_billing', billingCycle);
  }, [billingCycle]);

  useEffect(() => {
    localStorage.setItem('aurum_ai_used', String(aiAgentUsedCount));
    localStorage.setItem('aurum_ai_date', aiUsageDate);
  }, [aiAgentUsedCount, aiUsageDate]);

  useEffect(() => {
    localStorage.setItem('miratrade_demo_balance', String(demoBalance));
  }, [demoBalance]);

  useEffect(() => {
    try {
      localStorage.setItem('miratrade_active_bots', JSON.stringify(activeBots.slice(0, 20)));
    } catch {
      // ignore storage quota errors
    }
  }, [activeBots]);

  // Catat nama+seri+TF tiap bot yang terlihat ke registry persisten.
  useEffect(() => {
    let changed = false;
    for (const bot of activeBots) {
      const entry = {
        // Nama registry mengikuti aturan mode: "Belajar" hanya demo.
        name: resolveDisplayBotName(bot.config, { executionMode: bot.executionMode }),
        serial: botSerialLabel(bot.id, bot.serial),
        timeframe: resolveBotTimeframe(bot.config),
        executionMode: bot.executionMode,
      };
      const prev = botRegistryRef.current[bot.id];
      // Config tanpa timeframe (salinan cloud lama) terbaca default
      // M15; jangan timpa TF asli registry (bot M1 tampil M15).
      if (!bot.config.timeframe && prev?.timeframe) {
        entry.timeframe = prev.timeframe;
      }
      if (
        !prev ||
        prev.name !== entry.name ||
        prev.serial !== entry.serial ||
        prev.timeframe !== entry.timeframe ||
        prev.executionMode !== entry.executionMode
      ) {
        botRegistryRef.current[bot.id] = entry;
        changed = true;
      }
    }
    if (changed) persistBotRegistry();
  }, [activeBots]);

  // Label pemilik order untuk posisi/pending/jurnal: nama + nomor seri
  // bot, dari bot aktif atau registry bot yang sudah dihapus. Tanpa
  // botId dikenal = tanpa bot, tidak diklaim bot aktif.
  const botLabels = useMemo(() => {
    const labels: Record<string, { name: string; serial: string }> = {};
    for (const [botId, entry] of Object.entries(botRegistryRef.current)) {
      labels[botId] = {
        name:
          entry.executionMode === 'exness_bridge'
            ? stripBelajarFromBotName(entry.name) || entry.name
            : entry.name,
        serial: entry.serial,
      };
    }
    for (const bot of activeBots) {
      labels[bot.id] = {
        name: resolveDisplayBotName(bot.config, { executionMode: bot.executionMode }),
        serial: botSerialLabel(bot.id, bot.serial),
      };
    }
    return labels;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBots, brokerPositions, closedTrades]);

  // Bot dari cloud/localStorage tidak boleh menghidupkan bot yang sudah
  // dihentikan/dihapus (tombstone), dan TF/seri bot dipulihkan dari
  // registry perangkat ini bila salinan cloud kehilangan field itu
  // (bot M1 dulu tampil M15 setelah reload).
  const reviveBotsSafely = useCallback((bots: ActiveBot[]): ActiveBot[] => {
    return bots
      .filter((b) => b && b.id && !botTombstonesRef.current.has(b.id))
      .map((b) => {
        const reg = botRegistryRef.current[b.id];
        const cloudTf = b.config?.timeframe;
        return {
          ...b,
          serial: isBotSerial(b.serial) ? b.serial : reg?.serial || botSerialLabel(b.id, b.serial),
          config: {
            ...b.config,
            timeframe: isTimeframe(cloudTf) && cloudTf !== 'M15'
              ? cloudTf
              : reg?.timeframe || (isTimeframe(cloudTf) ? cloudTf : undefined),
          },
        };
      });
  }, []);

  useEffect(() => {
    try {
      localStorage.setItem('miratrade_open_positions', JSON.stringify(openPositions.slice(0, 100)));
    } catch {
      // ignore storage quota errors
    }
  }, [openPositions]);

  useEffect(() => {
    try {
      localStorage.setItem('miratrade_closed_trades', JSON.stringify(closedTrades.slice(0, 150)));
    } catch {
      // ignore storage quota errors
    }
  }, [closedTrades]);

  const sanitizeBrokerForCache = useCallback((profile: BrokerProfile): BrokerProfile => ({
    id: profile.id || (profile.accountLogin ? `exness-${profile.accountLogin}` : 'exness-primary'),
    brokerName: profile.brokerName || 'Exness',
    // Profil lama 'metaapi' dinormalkan ke TickerAll. Profil lama
    // Exness API/Trial dipertahankan apa adanya sebagai label, tetapi
    // tidak dianggap terhubung (jalurnya sudah dinonaktifkan).
    connectionMethod: profile.connectionMethod === 'exness_api' ? 'exness_api' : 'tickerall',
    label: profile.label || (profile.accountLogin ? `Exness #${maskAccountLogin(profile.accountLogin)}` : 'Exness'),
    serverName: profile.serverName || 'Exness-MT5Real10',
    accountLogin: profile.accountLogin || '',
    accountType: profile.accountType || 'REAL',
    bridgeEndpoint: profile.bridgeEndpoint || '',
    exnessEmail: profile.exnessEmail,
    tickerAllAccountId: profile.tickerAllAccountId,
    accessPoint: profile.accessPoint,
    accountName: profile.accountName,
    tradeMode: profile.tradeMode,
    sessionKey: profile.sessionKey,
    connected:
      Boolean(profile.connected) &&
      profile.connectionMethod !== 'exness_api' &&
      profile.accountType !== 'TRIAL' &&
      !/trial/i.test(profile.serverName || '') &&
      !isCentBrokerProfile(profile),
    activated: Boolean(profile.activated),
    partnerRegistered: Boolean(profile.partnerRegistered),
    firstDeposit100Confirmed: Boolean(profile.firstDeposit100Confirmed),
    balance: profile.balance,
    equity: profile.equity,
    margin: profile.margin,
    freeMargin: profile.freeMargin,
    marginLevel: profile.marginLevel,
    leverage: profile.leverage || '1:200',
    currency: profile.currency || 'USD',
  }), []);

  const saveNonSecretBrokerAccountsCache = useCallback(
    (uid: string, accounts: BrokerProfile[], nextActiveId?: string) => {
      try {
        const safeList = accounts.slice(0, 15).map(sanitizeBrokerForCache);
        localStorage.setItem(`miratrade_broker_accounts_${uid}`, JSON.stringify(safeList));
        if (nextActiveId !== undefined) {
          localStorage.setItem(`miratrade_active_broker_${uid}`, nextActiveId);
        }
      } catch {
        // ignore storage errors
      }
    },
    [sanitizeBrokerForCache]
  );

  const readNonSecretBrokerAccountsCache = (
    uid: string
  ): { accounts: BrokerProfile[]; activeId: string } => {
    try {
      const activeId = localStorage.getItem(`miratrade_active_broker_${uid}`) || '';
      const rawList = localStorage.getItem(`miratrade_broker_accounts_${uid}`);
      if (rawList) {
        const parsed = JSON.parse(rawList);
        if (Array.isArray(parsed)) {
          return {
            accounts: parsed.filter((x) => x && typeof x === 'object'),
            activeId,
          };
        }
      }
      // Migrate legacy single-account cache if present
      const legacyRaw = localStorage.getItem(`miratrade_broker_cache_${uid}`);
      if (legacyRaw) {
        const parsed = JSON.parse(legacyRaw);
        if (parsed && typeof parsed === 'object' && (parsed.accountLogin || parsed.id)) {
          return {
            accounts: [sanitizeBrokerForCache(parsed as BrokerProfile)],
            activeId: String(parsed.id || ''),
          };
        }
      }
      return { accounts: [], activeId };
    } catch {
      return { accounts: [], activeId: '' };
    }
  };

  // Tur panduan: tampil sekali saat pertama kali masuk (per akun).
  // Tanda selesai/dilewati disimpan di localStorage per uid; bisa diulang
  // kapan saja dari Pengaturan.
  useEffect(() => {
    if (!authReady || !user) return;
    if (tourCheckedUidRef.current === user.uid) return;
    tourCheckedUidRef.current = user.uid;
    let seen = false;
    try {
      seen = Boolean(localStorage.getItem(`miratrade_tour_done_${user.uid}`));
    } catch {
      seen = false;
    }
    if (seen) return;
    // Tunggu splash selesai dan UI utama ter-render
    const timer = window.setTimeout(() => {
      setActiveMode('demo');
      setDraftExecutionMode('demo');
      setTourOpen(true);
    }, 1900);
    return () => window.clearTimeout(timer);
  }, [authReady, user]);

  const handleTourClose = useCallback(
    (result: 'completed' | 'skipped') => {
      setTourOpen(false);
      if (user) {
        try {
          localStorage.setItem(
            `miratrade_tour_done_${user.uid}`,
            JSON.stringify({ result, at: new Date().toISOString() })
          );
        } catch {
          // abaikan error penyimpanan
        }
      }
    },
    [user]
  );

  // Panduan Cepat Pemula bisa ditutup pengguna; pilihan tersimpan per
  // akun di perangkat ini dan bisa dibuka lagi dari Pengaturan.
  useEffect(() => {
    if (!user) { setOnboardingDismissed(false); return; }
    try {
      setOnboardingDismissed(Boolean(localStorage.getItem(`miratrade_onboarding_dismissed_${user.uid}`)));
    } catch { setOnboardingDismissed(false); }
  }, [user]);
  const handleDismissOnboarding = useCallback(() => {
    setOnboardingDismissed(true);
    if (user) {
      try { localStorage.setItem(`miratrade_onboarding_dismissed_${user.uid}`, new Date().toISOString()); } catch {}
    }
  }, [user]);
  const handleShowOnboarding = useCallback(() => {
    setOnboardingDismissed(false);
    if (user) {
      try { localStorage.removeItem(`miratrade_onboarding_dismissed_${user.uid}`); } catch {}
    }
    setActiveTab('terminal');
  }, [user]);

  const handleTourNavigate = useCallback((tab: TourTab) => {
    setActiveTab(tab);
  }, []);

  // Firebase Auth Listener & Cloud Hydration
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      setUser(fbUser);
      setAuthReady(true);

      if (fbUser) {
        setAuthError(null);
        setReferralHydrated(false);
        const idToken = await fbUser.getIdToken().catch(() => '');
        firebaseTokenRef.current = idToken;
        const cachedData = readNonSecretBrokerAccountsCache(fbUser.uid);
        const savedLocalMode = localStorage.getItem(`miratrade_active_mode_${fbUser.uid}`);

        if (cachedData.accounts.length > 0) {
          setBrokerAccounts(cachedData.accounts);
          setActiveBrokerId(
            cachedData.activeId ||
              cachedData.accounts.find((a) => a.connected)?.id ||
              cachedData.accounts[0]?.id ||
              ''
          );
        }

        // Tombstone server menang atas salinan cloud/local sesi lama:
        // ambil dulu sebelum bot cloud/local digabung.
        if (idToken) {
          try {
            const tombRes = await fetch('/api/bots/tombstones', {
              headers: { Authorization: `Bearer ${idToken}` },
            });
            const tombData = await safeParseJson<{ tombstonedBotIds?: string[] }>(tombRes);
            if (Array.isArray(tombData?.tombstonedBotIds)) {
              for (const id of tombData.tombstonedBotIds) botTombstonesRef.current.add(id);
              persistBotTombstones();
              setActiveBots((prev) =>
                prev.filter((b) => !botTombstonesRef.current.has(b.id))
              );
            }
          } catch {
            // tombstone lokal tetap berlaku
          }
        }

        let demoServerState: DemoServerState | null = null;
        let demoServerReachable = false;
        if (idToken) {
          try {
            const demoRes = await fetchDemoState(idToken);
            demoServerReachable = true;
            if (demoRes.exists && demoRes.state) demoServerState = demoRes.state;
          } catch {
            // server unreachable: poll effect retries sync/migration later
          }
        }

        try {
          const profile = await fetchUserProfile(fbUser.uid);
          if (profile) {
            setTheme(profile.theme);
            if (!hasManualLanguage()) setLanguage(profile.language);
            setDemoBalance(profile.demoBalance);
            setPlanId(profile.planId);
            setBillingCycle(profile.billingCycle);
            const cloudFirstLive =
              typeof profile.firstLiveConnectedAtMs === 'number' && profile.firstLiveConnectedAtMs > 0
                ? profile.firstLiveConnectedAtMs
                : null;
            if (cloudFirstLive !== null) {
              setFirstLiveConnectedAtMs(cloudFirstLive);
              localStorage.setItem('miratrade_first_live_at', String(cloudFirstLive));
            }
            if (typeof profile.subscriptionExpiresAtMs === 'number' && profile.subscriptionExpiresAtMs > 0) {
              setSubscriptionExpiresAtMs(profile.subscriptionExpiresAtMs);
              localStorage.setItem('miratrade_sub_expires', String(profile.subscriptionExpiresAtMs));
            } else if (cloudFirstLive !== null) {
              const derivedExpiry = computeSubscriptionExpiryMs(cloudFirstLive, profile.billingCycle);
              setSubscriptionExpiresAtMs(derivedExpiry);
              localStorage.setItem('miratrade_sub_expires', String(derivedExpiry));
            }
            if (typeof profile.basicPromoUsedAtMs === 'number' && profile.basicPromoUsedAtMs > 0) {
              setBasicPromoUsedAtMs(profile.basicPromoUsedAtMs);
            }
            if (typeof profile.basicRegularPaidAtMs === 'number' && profile.basicRegularPaidAtMs > 0) {
              setBasicRegularPaidAtMs(profile.basicRegularPaidAtMs);
            }
            setAiAgentUsedCount(profile.aiAgentUsedCount);
            setAiUsageDate(profile.aiUsageDate);
          } else {
            await upsertUserProfile({
              uid: fbUser.uid,
              displayName: fbUser.displayName || 'Trader',
              theme,
              language,
              activeMode,
              demoBalance,
              planId,
              billingCycle,
              aiAgentUsedCount,
              aiUsageDate,
              ...(subscriptionExpiresAtMs !== null ? { subscriptionExpiresAtMs } : {}),
              ...(firstLiveConnectedAtMs !== null ? { firstLiveConnectedAtMs } : {}),
            });
          }

          const [cfgs, bts, logs, brokers, cloudBots, cloudOpenPos, cloudHistory, cloudInvoices] = await Promise.all([
            loadBotConfigsFromCloud(fbUser.uid),
            loadBacktestRunsFromCloud(fbUser.uid),
            loadRiskLogsFromCloud(fbUser.uid),
            loadBrokerProfilesFromCloud(fbUser.uid),
            loadActiveBotsFromCloud(fbUser.uid),
            loadOpenPositionsFromCloud(fbUser.uid),
            loadClosedTradesFromCloud(fbUser.uid),
            loadSubscriptionInvoicesFromCloud(fbUser.uid),
          ]);
          if (cfgs.length > 0) setSavedConfigs(cfgs);
          if (bts.length > 0) setCloudBacktests(bts);
          if (logs.length > 0) setRiskLogs(logs);
          if (cloudInvoices.length > 0) {
            setSubscriptionInvoices(cloudInvoices);
            const params = new URLSearchParams(window.location.search);
            const returnExt = params.get('fintar_ext');
            if (returnExt) {
              const matched = cloudInvoices.find((inv) => inv.externalId === returnExt);
              if (matched) {
                setActiveInvoice(matched);
                setActiveTab('plans');
              }
              params.delete('fintar_ext');
              const cleanQs = params.toString();
              window.history.replaceState({}, '', `${window.location.pathname}${cleanQs ? `?${cleanQs}` : ''}`);
            }
          }
          const isDemoBot = (b: ActiveBot) => b.executionMode !== 'exness_bridge';
          if (demoServerState) {
            // Server owns demo state: cloud/local demo copies are stale.
            const exnessCloudBots = cloudBots.filter((b) => !isDemoBot(b));
            if (exnessCloudBots.length > 0) {
              // Cloud adalah sumber kebenaran bot Real: bot lokal yang
              // tidak ada di cloud sudah dihapus di sesi/perangkat lain,
              // jangan dihidupkan lagi lewat union.
              setActiveBots((prev) => {
                const map = new Map<string, ActiveBot>();
                for (const b of reviveBotsSafely(exnessCloudBots)) map.set(b.id, b);
                for (const b of reviveBotsSafely(prev)) {
                  if (b.executionMode !== 'exness_bridge' && !map.has(b.id)) map.set(b.id, b);
                }
                return Array.from(map.values()).slice(0, 20);
              });
            }
            const exnessHistory = cloudHistory.filter((tr) => tr.mode === 'exness_bridge');
            if (exnessHistory.length > 0) {
              setClosedTrades((prev) => {
                const map = new Map<string, ClosedTrade>();
                for (const tr of exnessHistory) map.set(tr.id, tr);
                for (const tr of prev) {
                  if (tr.mode === 'exness_bridge' && !map.has(tr.id)) map.set(tr.id, tr);
                }
                return Array.from(map.values())
                  .sort((a, b) => b.closedAt - a.closedAt)
                  .slice(0, 150);
              });
            }
            applyDemoServerState(demoServerState, false);
          } else {
            if (cloudBots.length > 0) {
              // Cloud sumber kebenaran: salinan lokal bot yang sudah
              // tidak ada di cloud tidak dihidupkan lagi (tombstone
              // penghapusan menang atas union sesi lama).
              setActiveBots(() => reviveBotsSafely(cloudBots).slice(0, 20));
            } else if (activeBots.length > 0) {
              // Cloud kosong bisa berarti semua bot sudah dihapus di
              // sesi lain; jangan simpan ulang salinan lokal ke cloud.
              setActiveBots((prev) =>
                reviveBotsSafely(prev).filter(
                  (b) => b.executionMode !== 'exness_bridge'
                )
              );
            }
            if (cloudOpenPos.length > 0) {
              setOpenPositions((prev) => {
                const map = new Map<string, OpenPosition>();
                for (const p of cloudOpenPos) map.set(p.id, p);
                for (const p of prev) {
                  if (!map.has(p.id)) map.set(p.id, p);
                }
                return Array.from(map.values()).slice(0, 100);
              });
            }
            if (cloudHistory.length > 0) {
              setClosedTrades((prev) => {
                const map = new Map<string, ClosedTrade>();
                for (const tr of cloudHistory) map.set(tr.id, tr);
                for (const tr of prev) {
                  if (!map.has(tr.id)) map.set(tr.id, tr);
                }
                return Array.from(map.values())
                  .sort((a, b) => b.closedAt - a.closedAt)
                  .slice(0, 150);
              });
            } else if (closedTrades.length > 0) {
              for (const tr of closedTrades.slice(0, 30)) {
                if (tr.mode === 'exness_bridge') void saveClosedTradeToCloud(tr);
              }
            }

            // One-time migration of legacy demo state (local + cloud merged)
            // to the server engine, preserving balance/bots/positions/history.
            if (demoServerReachable && idToken) {
              const mergeById = <T extends { id: string }>(cloud: T[], local: T[]): T[] => {
                const map = new Map<string, T>();
                for (const item of cloud) map.set(item.id, item);
                for (const item of local) {
                  if (!map.has(item.id)) map.set(item.id, item);
                }
                return Array.from(map.values());
              };
              const localGlobalTarget = (() => {
                try {
                  const raw = localStorage.getItem(
                    `miratrade_global_daily_targets_${fbUser.uid}`
                  );
                  const parsed = raw ? JSON.parse(raw) : null;
                  return parsed?.demo || globalDailyTargets['demo'];
                } catch {
                  return globalDailyTargets['demo'];
                }
              })();
              try {
                const migrated = await migrateDemoState(idToken, {
                  balance: profile ? profile.demoBalance : demoBalance,
                  bots: mergeById(cloudBots, activeBots).filter(isDemoBot).slice(0, 20),
                  openPositions: mergeById(cloudOpenPos, openPositions)
                    .filter((pos) => pos.mode !== 'exness_bridge')
                    .slice(0, 100),
                  closedTrades: mergeById(cloudHistory, closedTrades)
                    .filter((tr) => (tr.mode || 'demo') === 'demo')
                    .sort((a, b) => b.closedAt - a.closedAt)
                    .slice(0, 500),
                  globalDailyTarget: localGlobalTarget || {
                    enabled: false,
                    unit: 'USD',
                    usd: 100,
                    pct: 2,
                  },
                  timeframe,
                });
                if (migrated.state) applyDemoServerState(migrated.state, false);
              } catch {
                // migration retried by the poll effect
              }
            }
          }
          demoHydrationDoneRef.current = true;

          // Merge cloud brokers & local cached accounts deduplicated by accountLogin
          const mergedMap = new Map<string, BrokerProfile>();
          for (const cb of brokers) {
            const key = cb.accountLogin?.trim() || cb.id;
            if (!key) continue;
            mergedMap.set(key, sanitizeBrokerForCache(cb));
          }
          for (const lc of cachedData.accounts) {
            const key = lc.accountLogin?.trim() || lc.id;
            if (!key) continue;
            const prevAcc = mergedMap.get(key);
            if (prevAcc) {
              mergedMap.set(
                key,
                sanitizeBrokerForCache({
                  ...prevAcc,
                  ...lc,
                  id: prevAcc.id || lc.id,
                  connected: Boolean(lc.connected),
                })
              );
            } else {
              mergedMap.set(key, sanitizeBrokerForCache(lc));
            }
          }
          const mergedAccounts = Array.from(mergedMap.values());
          if (mergedAccounts.length > 0) {
            setBrokerAccounts(mergedAccounts);
          }

          if (idToken) {
            try {
              const accountsToRestore =
                mergedAccounts.length > 0
                  ? mergedAccounts
                  : [
                      {
                        ...EMPTY_BROKER_PROFILE,
                        id: 'exness-restore-probe',
                        sessionKey: sessionKeyRef.current,
                      },
                    ];

              const restoreResults = await Promise.allSettled(
                accountsToRestore.map(async (acc) => {
                  const accMethod: 'tickerall' = 'tickerall';
                  const restoreRes = await fetch('/api/exness/restore', {
                    method: 'POST',
                    headers: {
                      'Content-Type': 'application/json',
                      Authorization: `Bearer ${idToken}`,
                    },
                    body: JSON.stringify({
                      sessionKey: acc.sessionKey || sessionKeyRef.current,
                      accountLogin: acc.accountLogin || '',
                      serverName: acc.serverName || 'Exness-MT5Real10',
                      connectionMethod: accMethod,
                      accountType: acc.accountType || 'REAL',
                      tickerAllAccountId: acc.tickerAllAccountId || '',
                      lastKnownBalance: acc.balance ?? 0,
                      lastKnownEquity: acc.equity ?? acc.balance ?? 0,
                    }),
                  });
                  const restoreData = await safeParseJson<Record<string, any>>(restoreRes);
                  return { acc, ok: restoreRes.ok, data: restoreData };
                })
              );

              const finalAccountsMap = new Map<string, BrokerProfile>();
              for (const acc of mergedAccounts) {
                const key = acc.accountLogin?.trim() || acc.id;
                finalAccountsMap.set(key, { ...acc, connected: false });
              }

              let anyRestored = false;
              for (const item of restoreResults) {
                if (item.status !== 'fulfilled') continue;
                const { acc, ok, data: restoreData } = item.value;
                if (!ok || !restoreData?.connected) continue;
                anyRestored = true;
                const restoredLogin = String(restoreData.accountLogin || acc.accountLogin || '').trim();
                const restoredMethod: 'tickerall' | 'exness_api' =
                  restoreData.connectionMethod === 'exness_api' ? 'exness_api' : 'tickerall';
                const restoredType: 'REAL' | 'TRIAL' =
                  restoreData.accountType === 'TRIAL' ? 'TRIAL' : 'REAL';
                const restoredId =
                  acc.id && acc.id !== 'exness-restore-probe'
                    ? acc.id
                    : restoredLogin
                      ? `exness-${restoredLogin}`
                      : 'exness-primary';
                const restoredProfile: BrokerProfile = {
                  id: restoredId,
                  brokerName: 'Exness',
                  connectionMethod: restoredMethod,
                  label: `Exness #${restoredLogin}`,
                  serverName:
                    restoreData.serverName ||
                    (restoredMethod === 'exness_api'
                      ? 'Exness-Official-API'
                      : acc.serverName || 'Exness-MT5Real10'),
                  accountLogin: restoredLogin,
                  accountType: restoredType,
                  bridgeEndpoint:
                    restoreData.bridgeEndpoint ||
                    restoreData.gatewayUrl ||
                    acc.bridgeEndpoint ||
                    '',
                  exnessEmail:
                    acc.exnessEmail || fbUser.email?.trim().toLowerCase() || '',
                  tickerAllAccountId: restoreData.tickerAllAccountId || acc.tickerAllAccountId,
                  accessPoint: restoreData.accessPoint || acc.accessPoint,
                  accountName: restoreData.accountName || acc.accountName,
                  sessionKey:
                    typeof restoreData.sessionKey === 'string' && restoreData.sessionKey
                      ? restoreData.sessionKey
                      : acc.sessionKey || sessionKeyRef.current,
                  connected: true,
                  activated: true,
                  partnerRegistered: Boolean(
                    restoreData.realTradeAllowed || acc.partnerRegistered
                  ),
                  firstDeposit100Confirmed:
                    Number(restoreData.balance ?? 0) >= 100 ||
                    Boolean(acc.firstDeposit100Confirmed),
                  balance: Number(restoreData.balance ?? 0),
                  equity: Number(restoreData.equity ?? restoreData.balance ?? 0),
                  margin: Number(restoreData.margin ?? 0),
                  freeMargin: Number(restoreData.freeMargin ?? restoreData.equity ?? 0),
                  marginLevel: Number(restoreData.marginLevel ?? 1000),
                  leverage: String(restoreData.leverage || acc.leverage || '1:200'),
                  currency: String(restoreData.currency || acc.currency || 'USD'),
                };
                if (restoredLogin) {
                  finalAccountsMap.set(restoredLogin, restoredProfile);
                } else {
                  finalAccountsMap.set(restoredId, restoredProfile);
                }
              }

              const finalAccounts = Array.from(finalAccountsMap.values());
              const chosenActive =
                finalAccounts.find((a) => a.id === cachedData.activeId && a.connected)?.id ||
                finalAccounts.find((a) => a.connected)?.id ||
                finalAccounts.find((a) => a.id === cachedData.activeId)?.id ||
                finalAccounts[0]?.id ||
                '';
              setBrokerAccounts(finalAccounts);
              setActiveBrokerId(chosenActive);
              saveNonSecretBrokerAccountsCache(fbUser.uid, finalAccounts, chosenActive);

              // Mode terakhir dipertahankan setelah muat ulang: bila
              // pengguna terakhir di Real/Trial dan akun broker dikenal,
              // kembali ke mode itu (sesi di-re-attach di atas), bukan
              // jatuh ke Demo. Akun Trial konsisten mode Real/Trial.
              const restoredMode: ExecutionMode =
                (savedLocalMode === 'exness_bridge' || profile?.activeMode === 'exness_bridge') &&
                finalAccounts.length > 0
                  ? 'exness_bridge'
                  : 'demo';
              if (anyRestored) setExnessError(null);
              setActiveMode(restoredMode);
              setDraftExecutionMode(restoredMode);
            } catch {
              // ignore transient restore failure; preserve local non-secret fields
            }
          }
        } catch (err) {
          console.error('Cloud hydration error:', err);
          demoHydrationDoneRef.current = true;
        }
      } else {
        firebaseTokenRef.current = '';
        demoServerSyncedRef.current = false;
        demoHydrationDoneRef.current = false;
        demoSeenClosedIdsRef.current = null;
      seenScannerIdsRef.current = null;
        setReferralRecords([]);
        setServerReferralCheck(null);
        setReferralHydrated(false);
        setBrokerPositions([]);
        prevBrokerPosMapRef.current = {};
        setBrokerAccounts([]);
        setActiveBrokerId('');
        setActiveMode('demo');
      }
    });
    return unsub;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Subscribe to Firestore referral verification status + silently query Partnership API on login
  useEffect(() => {
    if (!authReady || !user) return;
    let cancelled = false;
    const unsub = subscribeMyReferralVerifications(user.uid, (records) => {
      if (!cancelled) {
        setReferralRecords(records);
        setReferralHydrated(true);
      }
    });

    const syncTokenAndInitialCheck = async () => {
      try {
        const idToken = await user.getIdToken();
        if (cancelled) return;
        firebaseTokenRef.current = idToken;
        if (!user.email) return;
        const res = await fetch('/api/exness/verify-referral', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            exnessEmail: user.email,
            accountLogin: brokerProfile.accountLogin || '',
            sessionKey: sessionKeyRef.current,
          }),
        });
        const data = await safeParseJson<ServerReferralCheckResponse>(res);
        if (!cancelled && res.ok && data) {
          setServerReferralCheck(data);
        }
      } catch {
        // silent initial referral check failure
      } finally {
        if (!cancelled) {
          setReferralHydrated(true);
        }
      }
    };

    void syncTokenAndInitialCheck();
    return () => {
      cancelled = true;
      unsub();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid]);

  const lastRiskLogRef = useRef<Map<string, number>>(new Map());
  const appendRiskLog = useCallback(
    async (
      eventType: RiskLogEntry['eventType'],
      severity: RiskLogEntry['severity'],
      message: string
    ) => {
      // Tick loops can emit the identical event every second; the audit
      // trail records it once per minute instead of dozens of repeats.
      const dedupeKey = `${eventType}|${severity}|${message}`;
      const lastAt = lastRiskLogRef.current.get(dedupeKey) || 0;
      const dedupeWindowMs =
        message.includes('tidak teridentifikasi sebagai eksekutor') ||
        message.includes('dieksekusi sesi/tab lain')
          ? 600_000
          : 60_000;
      if (Date.now() - lastAt < dedupeWindowMs) return;
      lastRiskLogRef.current.set(dedupeKey, Date.now());
      const entry: RiskLogEntry = {
        id: `log-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        symbol: config.symbol,
        eventType,
        severity,
        message,
        createdAt: Date.now(),
      };
      setRiskLogs((prev) => [entry, ...prev].slice(0, 50));
      if (authReady && user) {
        try {
          await saveRiskLogToCloud(entry);
        } catch {
          // handled silently if offline
        }
      }
    },
    [authReady, config.symbol, user]
  );

  // Identitas bot untuk log audit: nama, seri, timeframe, pair, sesi.
  const botAuditLabel = useCallback(
    (bot: ActiveBot) =>
      `${botSerialLabel(bot.id, bot.serial)} "${resolveDisplayBotName(bot.config, { executionMode: bot.executionMode })}" · ${resolveBotTimeframe(bot.config)} · ${bot.config.symbol} · sesi ${clientSessionIdRef.current.slice(0, 13)}`,
    []
  );

  // Keep list of secondary bot symbols available to quote poller without recreating interval
  const allBotSymbolsRef = useRef<string[]>([]);
  useEffect(() => {
    allBotSymbolsRef.current = activeBots.filter((b) => b.running).map((b) => b.config.symbol);
  }, [activeBots]);

  // Fetch initial candles on symbol or timeframe change (Express backend -> client-side fallback)
  useEffect(() => {
    let cancelled = false;
    const loadCandles = async () => {
      for (let attempt = 0; attempt < 3 && !cancelled; attempt++) {
        try {
          const data = await fetchMarketCandlesResilient(config.symbol, timeframe, 200);
          if (!cancelled && data.candles.length > 0) {
            candlesBySymbolRef.current[`${config.symbol}|${timeframe}`] = data.candles;
            setCandles(data.candles);
            setCandlesSymbol(config.symbol);
            setCandlesSource(data.source || '');
            setCandlesFetchedAt(Date.now());
            return;
          }
        } catch (err) {
          console.error('Failed to fetch candles:', err);
        }
        if (!cancelled && attempt < 2) {
          await new Promise((resolve) => setTimeout(resolve, 3000));
        }
      }
    };
    void loadCandles();
    // Candle Demo disegarkan berkala, bukan hanya sekali saat ganti
    // pair/TF: tanpa ini chart berhenti pada candle historis sementara
    // panel Bid/Ask terus bergerak (bukti 21 Des 13.55, selisih ~$72).
    const refreshId = setInterval(() => void loadCandles(), 20_000);
    return () => {
      cancelled = true;
      clearInterval(refreshId);
    };
  }, [config.symbol, timeframe, chartReloadNonce]);

  // Poll live quotes & news calendar (Express backend -> client-side live fallback)
  useEffect(() => {
    let cancelled = false;
    const fetchQuotesAndNews = async () => {
      try {
        const [qList, nList] = await Promise.all([
          fetchMarketQuotesResilient(allBotSymbolsRef.current),
          fetchNewsCalendarResilient(),
        ]);
        if (cancelled) return;
        if (qList.length > 0) {
          setQuotes((prev) => {
            const next: Record<string, MarketQuote> = { ...prev };
            for (const q of qList) {
              const old = prev[q.symbol];
              const isIncomingLive = q.source === 'binance_live' || q.source === 'broker_tickerall';
              const isOldLive = old && (old.source === 'binance_live' || old.source === 'broker_tickerall');
              // Never downgrade a known live quote to precision_sim on a transient hiccup
              if (isOldLive && !isIncomingLive && q.source === 'precision_sim') {
                continue;
              }
              // Reject impossible single-poll teleport jumps (>20% within 60s)
              if (old && old.mid > 0 && q.mid > 0) {
                const jumpRatio = Math.abs(q.mid - old.mid) / old.mid;
                const elapsedMs = Math.max(0, q.timestamp - old.timestamp);
                if (jumpRatio > 0.2 && elapsedMs < 60_000) {
                  continue;
                }
              }
              next[q.symbol] = q;
            }
            return next;
          });
        }
        if (nList.length > 0) {
          setNewsEvents(nList);
        }
      } catch {
        // retry on next interval
      }
    };

    void fetchQuotesAndNews();
    const id = setInterval(fetchQuotesAndNews, 2500);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, []);


  // Poll harga broker MT5 untuk mode Real (chart + bot real yang jalan).
  const brokerMarketTargetsKey = useMemo(() => {
    const targets = new Set<string>();
    if (activeMode === 'exness_bridge' && brokerProfile.connected) {
      targets.add(`${brokerProfile.id}|${config.symbol}|${timeframe}`);
      targets.add(`${brokerProfile.id}|${config.symbol}|${resolveBotTimeframe(config)}`);
    }
    for (const bot of activeBots) {
      if (!bot.running || bot.executionMode !== 'exness_bridge') continue;
      const acc = resolveBrokerAccount(bot.brokerAccountId);
      if (acc?.connected) {
        targets.add(`${acc.id}|${bot.config.symbol}|${resolveBotTimeframe(bot.config)}`);
      }
    }
    return Array.from(targets).sort().join(',');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode, brokerProfile.id, brokerProfile.connected, config.symbol, timeframe, activeBots, brokerAccounts]);

  useEffect(() => {
    if (!brokerMarketTargetsKey) return;
    let cancelled = false;
    const fetchBrokerMarket = async () => {
      const targets = brokerMarketTargetsKey.split(',').filter(Boolean);
      await Promise.all(
        targets.map(async (key) => {
          const [accountId, symbol, tf] = key.split('|');
          const acc = resolveBrokerAccount(accountId);
          if (!acc?.connected) return;
          try {
            const params = new URLSearchParams({
              sessionKey: resolveAccountSessionKey(acc),
              symbol,
              timeframe: tf,
              limit: '200',
            });
            const controller = new AbortController();
            const timeoutId = setTimeout(() => controller.abort(), 8000);
            const res = await fetch(`/api/exness/broker-market?${params.toString()}`, {
              signal: controller.signal,
            }).finally(() => clearTimeout(timeoutId));
            const data = await safeParseJson<{
              quote?: {
                bid: number;
                ask: number;
                mid: number;
                spreadPoints: number;
                timestamp: number;
                brokerSymbol: string;
              } | null;
              candles?: Candle[];
              candleSource?: string;
              brokerSymbol?: string;
              journalSource?: string;
              journalClosedTrades?: Array<Omit<ClosedTrade, 'gridLevel' | 'mode'>>;
              journalError?: string | null;
              error?: string;
            }>(res);
            if (cancelled) return;
            setBrokerMarket((prev) => {
              const old = prev[key];
              const quote: MarketQuote | null = data?.quote
                ? {
                    symbol: symbol as MarketQuote['symbol'],
                    bid: data.quote.bid,
                    ask: data.quote.ask,
                    mid: data.quote.mid,
                    spreadPoints: data.quote.spreadPoints,
                    change24hPct: 0,
                    timestamp: data.quote.timestamp,
                    source: 'broker_tickerall',
                    brokerSymbol: data.quote.brokerSymbol,
                    marketOpen: getMarketSessionStatus(symbol).isOpen,
                  }
                : old?.quote ?? null;
              return {
                ...prev,
                [key]: {
                  quote,
                  candles:
                    data?.candles && data.candles.length > 0
                      ? data.candles
                      : old?.candles ?? [],
                  candleSource: data?.candleSource || old?.candleSource || 'unavailable',
                  fetchedAt: data?.quote ? Date.now() : old?.fetchedAt ?? 0,
                  error: data?.error,
                  brokerSymbol: data?.brokerSymbol || old?.brokerSymbol,
                },
              };
            });
          } catch {
            // Keadaan lama dipertahankan; kesegaran dinilai dari fetchedAt.
          }
        })
      );
    };
    void fetchBrokerMarket();
    const id = setInterval(fetchBrokerMarket, 2500);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brokerMarketTargetsKey, chartReloadNonce]);

  // Merge live quote into the latest candle smoothly & roll into new timeframe bucket when needed
  const isRealModeEarly = activeMode === 'exness_bridge';
  const brokerChartEntry = isRealModeEarly
    ? brokerMarket[`${brokerProfile.id}|${config.symbol}|${timeframe}`]
    : undefined;
  const brokerChartQuote = brokerChartEntry?.quote ?? undefined;
  const brokerPriceStale = Boolean(
    isRealModeEarly &&
      brokerProfile.connected &&
      (!brokerChartQuote ||
        Date.now() - (brokerChartEntry?.fetchedAt ?? 0) > 60_000 ||
        Date.now() - brokerChartQuote.timestamp > 120_000)
  );
  // Mode Real: harga chart dari broker MT5. Demo: feed aplikasi.
  const activeQuote = isRealModeEarly ? brokerChartQuote : quotes[config.symbol];
  // Candle chart Real: candle broker bila tersedia; bila riwayat broker
  // tidak tersedia, bentuk candle umum digeser ke level harga broker
  // (offset) supaya levelnya sama dengan MT5, bukan harga feed umum.
  const displayedCandles = useMemo<Candle[]>(() => {
    if (!isRealModeEarly) {
      // Panel dan chart Demo harus satu level harga: bila candle feed
      // umum dan quote panel berasal dari sumber berbeda (mis. candle
      // feed umum vs quote panel), geser candle ke level quote
      // panel supaya candle terakhir sinkron dengan Bid/Ask tampil.
      const q = quotes[config.symbol];
      if (q && candles.length > 0) {
        const lastClose = candles[candles.length - 1].close;
        if (lastClose > 0 && Math.abs(q.mid - lastClose) / lastClose > 0.0025) {
          const offset = q.mid - lastClose;
          return candles.map((c) => ({
            ...c,
            open: c.open + offset,
            high: c.high + offset,
            low: c.low + offset,
            close: c.close + offset,
          }));
        }
      }
      return candles;
    }
    if (brokerChartEntry && brokerChartEntry.candles.length >= 30) {
      const brokerCandles = brokerChartEntry.candles;
      if (brokerChartQuote) {
        const last = brokerCandles[brokerCandles.length - 1];
        return [
          ...brokerCandles.slice(0, -1),
          {
            ...last,
            close: brokerChartQuote.mid,
            high: Math.max(last.high, brokerChartQuote.mid),
            low: Math.min(last.low, brokerChartQuote.mid),
          },
        ];
      }
      return brokerCandles;
    }
    if (brokerChartQuote && candles.length > 0) {
      const offset = brokerChartQuote.mid - candles[candles.length - 1].close;
      return candles.map((c) => ({
        ...c,
        open: c.open + offset,
        high: c.high + offset,
        low: c.low + offset,
        close: c.close + offset,
      }));
    }
    // Harga/candle broker belum datang: tampilkan candle feed umum sebagai
    // fallback jujur (label harga broker belum segar tetap tampil dan order
    // Real tetap ditahan), jangan chart kosong muter tanpa akhir.
    if (brokerChartEntry && brokerChartEntry.candles.length > 0) {
      return brokerChartEntry.candles;
    }
    return candles;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isRealModeEarly, brokerChartEntry, brokerChartQuote?.mid, candles, quotes, config.symbol]);
  const meta = getSymbolMeta(config.symbol, activeQuote?.mid);
  const currentMid =
    activeQuote?.mid ??
    (isRealModeEarly
      ? displayedCandles[displayedCandles.length - 1]?.close ?? candles[candles.length - 1]?.close ?? meta.basePrice
      : candles[candles.length - 1]?.close ?? meta.basePrice);
  const currentBid = activeQuote?.bid ?? Number((currentMid - (meta.typicalSpreadPoints * meta.pointSize) / 2).toFixed(meta.decimals));
  const currentAsk = activeQuote?.ask ?? Number((currentMid + (meta.typicalSpreadPoints * meta.pointSize) / 2).toFixed(meta.decimals));
  // Spread penjaga = spread tampil: hitung dari bid/ask broker dengan
  // poin aplikasi, bukan poin spesifikasi broker (0.001 vs 0.01).
  const currentSpread =
    activeQuote && activeQuote.ask > activeQuote.bid
      ? Math.round((activeQuote.ask - activeQuote.bid) / meta.pointSize)
      : activeQuote?.spreadPoints ?? meta.typicalSpreadPoints;

  const feedQuoteAt = activeQuote?.timestamp ?? 0;
  const lastCandleAt = displayedCandles[displayedCandles.length - 1]?.time
    ? displayedCandles[displayedCandles.length - 1].time * 1000
    : 0;
  const candleGapStale = (() => {
    if (displayedCandles.length < 3) return false;
    const last = displayedCandles[displayedCandles.length - 1];
    const prev = displayedCandles[displayedCandles.length - 2];
    const stepSec = TF_SECONDS[timeframe] || 900;
    return last.time - prev.time > stepSec * 6 && Date.now() - last.time * 1000 > stepSec * 2000;
  })();
  const feedStale =
    !isRealModeEarly &&
    (!feedQuoteAt ||
      Date.now() - feedQuoteAt > 30_000 ||
      candleGapStale ||
      (lastCandleAt > 0 && Date.now() - lastCandleAt > (TF_SECONDS[timeframe] || 900) * 2000 + 60_000) ||
      (candlesFetchedAt > 0 && Date.now() - candlesFetchedAt > 90_000));

  useEffect(() => {
    // Mode Real tidak menggabungkan harga broker ke candle feed umum;
    // displayedCandles yang menyelaraskan levelnya ke broker.
    if (isRealModeEarly) return;
    if (!activeQuote || candles.length === 0 || candlesSymbol !== config.symbol) return;
    // Never draw fake live candles when the symbol's market is closed
    if (
      activeQuote.marketOpen === false ||
      !getMarketSessionStatus(config.symbol, activeQuote.timestamp).isOpen
    ) {
      return;
    }
    setCandles((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      const nextClose = activeQuote.mid;
      const stepSec = TF_SECONDS[timeframe] || 900;
      const quoteBucket = Math.floor(Math.floor(activeQuote.timestamp / 1000) / stepSec) * stepSec;

      if (quoteBucket < last.time) {
        // Quote lebih tua dari candle terakhir (candle historis basi/
        // masa depan): jangan mutasi candle terakhir jadi wick raksasa;
        // penyegaran candle berkala yang memperbaikinya.
        return prev;
      }
      if (quoteBucket > last.time) {
        const newBar: Candle = {
          time: quoteBucket,
          open: last.close,
          high: Math.max(last.close, nextClose),
          low: Math.min(last.close, nextClose),
          close: nextClose,
          volume: 140,
        };
        return [...prev.slice(-219), newBar];
      }

      const updatedLast: Candle = {
        ...last,
        close: nextClose,
        high: Math.max(last.high, nextClose),
        low: Math.min(last.low, nextClose),
      };
      return [...prev.slice(0, -1), updatedLast];
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQuote?.timestamp, timeframe]);

  // Combine real calendar events + optional simulated NFP test event
  const effectiveNewsEvents = useMemo(() => {
    if (!simulatedNewsActive) return newsEvents;
    return [
      {
        id: 'sim-nfp',
        title: 'USD Non-Farm Payrolls (Simulated Test)',
        currency: 'USD',
        impact: 'HIGH' as const,
        timestamp: Date.now() + 3 * 60_000, // 3 mins away -> triggers 10m/40m lock
        source: 'manual_test' as const,
      },
      ...newsEvents,
    ];
  }, [newsEvents, simulatedNewsActive]);

  // Separate Demo simulated positions vs Live Exness broker positions cleanly
  const demoOpenPositions = useMemo(
    () => openPositions.filter((p) => p.mode !== 'exness_bridge'),
    [openPositions]
  );

  const allOpenPositions = useMemo(
    () => [...demoOpenPositions, ...brokerPositions],
    [brokerPositions, demoOpenPositions]
  );

  const displayedOpenPositions = useMemo(
    () => (activeMode === 'exness_bridge' ? brokerPositions : demoOpenPositions),
    [activeMode, brokerPositions, demoOpenPositions]
  );

  const displayedClosedTrades = useMemo(
    () =>
      dedupeClosedTrades(
        closedTrades.filter(
          (tr) =>
            (tr.mode || 'demo') === activeMode &&
            // Jurnal real hanya dari riwayat broker; baris deteksi
            // client lama (sumber ganda) tidak ditampilkan/dihitung.
            (activeMode !== 'exness_bridge' || tr.source === 'broker')
        )
      ),
    [activeMode, closedTrades]
  );

  const getQuoteToUsdRate = useCallback(
    (symbol: string): number | undefined => {
      const clean = symbol.trim().toUpperCase().replace(/^.*:/, '').replace(/[^A-Z0-9]/g, '');
      if (clean.endsWith('JPY') || clean === 'JP225') {
        const usdJpy = quotes['USDJPY']?.mid;
        if (usdJpy && usdJpy > 0) return 1 / usdJpy;
      }
      if (clean === 'EURGBP') {
        const gbpUsd = quotes['GBPUSD']?.mid;
        if (gbpUsd && gbpUsd > 0) return gbpUsd;
      }
      if (clean === 'EURAUD') {
        const audUsd = quotes['AUDUSD']?.mid;
        if (audUsd && audUsd > 0) return audUsd;
      }
      return undefined;
    },
    [quotes]
  );

  // Account Equity, Floating PnL & Daily Drawdown (strictly isolated by activeMode)
  const demoFloatingPnl = useMemo(() => {
    return demoOpenPositions.reduce((sum, pos) => {
      const q = quotes[pos.symbol];
      const mark = q ? (pos.side === 'BUY' ? q.bid : q.ask) : pos.currentPrice;
      return (
        sum +
        calculatePositionPnl(pos.symbol, pos.side, pos.lot, pos.entryPrice, mark, getQuoteToUsdRate(pos.symbol))
      );
    }, 0);
  }, [demoOpenPositions, getQuoteToUsdRate, quotes]);

  const brokerConnected = Boolean(brokerProfile.connected);
  const brokerBalance = Number(brokerProfile.balance ?? 0);
  const brokerEquity = Number(brokerProfile.equity ?? brokerBalance);
  const brokerFloatingPnl = useMemo(() => {
    if (!brokerConnected) return 0;
    const eqDelta = Number((brokerEquity - brokerBalance).toFixed(2));
    if (eqDelta !== 0 || brokerPositions.length === 0) return eqDelta;
    return Number(
      brokerPositions.reduce((sum, pos) => sum + Number(pos.unrealizedPnl || 0), 0).toFixed(2)
    );
  }, [brokerBalance, brokerConnected, brokerEquity, brokerPositions]);

  const isRealMode = activeMode === 'exness_bridge';
  const isExnessActiveView = isRealMode && brokerConnected;
  // Angka header mengikuti mode secara tegas: Real offline = $0, tidak
  // pernah jatuh ke saldo demo; Demo tidak pernah menampilkan saldo real.
  const floatingPnl = isRealMode ? brokerFloatingPnl : demoFloatingPnl;
  // Offline sesaat setelah muat ulang: tampilkan saldo terakhir yang
  // diketahui dengan penanda sinkronisasi di banner, bukan $0.00,
  // selama akun broker dikenal. Tidak pernah jatuh ke saldo demo.
  const baseBalance = isRealMode ? brokerBalance : demoBalance;
  const totalEquity = isRealMode
    ? Number(brokerEquity.toFixed(2))
    : Number((demoBalance + demoFloatingPnl).toFixed(2));
  // Semua nominal mengikuti mata uang akun aktif: Demo = USD,
  // Real = currency broker (mis. IDR -> Rp500.000).
  const activeAccountCurrency = isRealMode ? brokerProfile.currency || 'USD' : 'USD';
  setActiveAccountCurrency(activeAccountCurrency);
  const [usdIdrRate, setUsdIdrRate] = useState(0);
  useEffect(() => {
    if (activeAccountCurrency !== 'IDR') {
      setUsdToActiveAccountRate(0);
      setUsdIdrRate(0);
      return;
    }
    let cancelled = false;
    const loadRate = async () => {
      try {
        const res = await fetch('/api/market/candles?symbol=USDIDR&timeframe=M5&limit=2');
        const data = await res.json();
        const candles = Array.isArray(data?.candles) ? data.candles : [];
        const close = Number(candles[candles.length - 1]?.close);
        if (!cancelled && close > 1000) {
          setUsdToActiveAccountRate(close);
          setUsdIdrRate(close);
        }
      } catch {
        // Kurs belum diketahui: konversi USD->Rp ditahan jujur.
      }
    };
    void loadRate();
    const id = setInterval(() => void loadRate(), 60_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [activeAccountCurrency]);
  const dailyDrawdownPct =
    floatingPnl < 0 && baseBalance > 0
      ? Number(((Math.abs(floatingPnl) / baseBalance) * 100).toFixed(2))
      : 0;

  const dailyRealizedPnl = useMemo(() => {
    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const todayStartMs = startOfDay.getTime();
    const sum = displayedClosedTrades.reduce(
      (acc, tr) => (tr.closedAt >= todayStartMs ? acc + tr.pnl : acc),
      0
    );
    return Number(sum.toFixed(2));
  }, [displayedClosedTrades]);

  const activeAccountScopeKey = isRealMode
    ? brokerProfile.id || 'exness-offline'
    : 'demo';
  const activeAccountScopeLabel = isRealMode
    ? `${brokerProfile.accountType === 'TRIAL' ? 'TRIAL' : 'REAL'}${
        brokerProfile.accountLogin ? ` #${brokerProfile.accountLogin.slice(-4)}` : ''
      }${brokerConnected ? '' : ' · Offline'}`
    : 'DEMO';

  const getGlobalTargetForScope = (scopeKey: string): GlobalDailyTargetConfig => {
    const saved = globalDailyTargets[scopeKey];
    if (saved && typeof saved === 'object') {
      return {
        enabled: Boolean(saved.enabled),
        unit: saved.unit === 'PCT' ? 'PCT' : 'USD',
        usd: Math.max(1, Number(saved.usd) || 100),
        pct: Math.max(0.1, Number(saved.pct) || 2),
        maxLossEnabled: Boolean(saved.maxLossEnabled),
        maxLoss: normalizeMaxLoss(saved.maxLoss),
      };
    }
    // Default target mengikuti mata uang akun scope ini:
    // IDR Rp50.000/hari, USD $100/hari. Nilai tersimpan adalah nominal
    // mata uang akun (field lama bernama usd), dibandingkan dengan P&L
    // terealisasi akun yang sama.
    const scopeCurrency =
      scopeKey === 'demo'
        ? 'USD'
        : brokerAccounts.find((a) => a.id === scopeKey)?.currency || 'USD';
    return {
      enabled: false,
      unit: 'USD',
      usd: scopeCurrency === 'IDR' ? 50000 : 100,
      pct: 2,
      maxLossEnabled: false,
      maxLoss: scopeCurrency === 'IDR' ? 50000 : 50,
    };
  };

  const resolveGlobalTargetUsd = (gt: GlobalDailyTargetConfig, bal: number): number => {
    if (gt.unit === 'PCT') {
      return Number(((Math.max(1, bal) * Math.max(0.1, gt.pct)) / 100).toFixed(2));
    }
    return Number(Math.max(1, gt.usd).toFixed(2));
  };

  const activeGlobalTarget = getGlobalTargetForScope(activeAccountScopeKey);
  const effectiveGlobalTargetUsd = resolveGlobalTargetUsd(activeGlobalTarget, baseBalance);

  // Maksimal Loss harian akun aktif: P&L tertutup bot hari ini (WIB) +
  // floating posisi bot terbuka. Posisi manual tanpa botId tidak dihitung.
  const activeDailyMaxLoss = useMemo(() => {
    const startMs = wibDayStartMs(Date.now());
    const realized = displayedClosedTrades.reduce(
      (acc, tr) => (tr.botId && tr.closedAt >= startMs ? acc + tr.pnl : acc),
      0
    );
    const floating = displayedOpenPositions.reduce(
      (acc, pos) => (pos.botId ? acc + Number(pos.unrealizedPnl || 0) : acc),
      0
    );
    return evaluateDailyMaxLoss(activeGlobalTarget, realized, floating);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGlobalTarget.maxLoss, activeGlobalTarget.maxLossEnabled, displayedClosedTrades, displayedOpenPositions]);

  const handleUpdateGlobalTarget = (next: GlobalDailyTargetConfig) => {
    const normalized: GlobalDailyTargetConfig = {
      enabled: Boolean(next.enabled),
      unit: next.unit === 'PCT' ? 'PCT' : 'USD',
      usd: Math.max(1, Number(next.usd) || 100),
      pct: Math.max(0.1, Number(next.pct) || 2),
      maxLossEnabled: Boolean(next.maxLossEnabled),
      maxLoss: normalizeMaxLoss(next.maxLoss),
    };
    if (activeAccountScopeKey === 'demo' && user) {
      void demoCommand((token) => setDemoGlobalTarget(token, normalized)).catch((err) =>
        showToast(err instanceof Error ? err.message : 'Gagal menyimpan target harian demo.')
      );
    }
    setGlobalDailyTargets((prev) => {
      const updated = { ...prev, [activeAccountScopeKey]: normalized };
      try {
        const storageKey = user
          ? `miratrade_global_daily_targets_${user.uid}`
          : 'miratrade_global_daily_targets';
        localStorage.setItem(storageKey, JSON.stringify(updated));
        localStorage.setItem('miratrade_global_daily_targets', JSON.stringify(updated));
      } catch {
        // ignore storage quota errors
      }
      return updated;
    });
  };

  // Sinkronkan Maksimal Profit/Loss akun real ke penjaga server +
  // ambil statusnya berkala. Penegakan di server jalan walau HP mati.
  useEffect(() => {
    if (!user || !isRealMode || !brokerProfile.accountLogin) return;
    let cancelled = false;
    const sync = async () => {
      try {
        const token = firebaseTokenRef.current ||
          (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '');
        if (!token) return;
        const res = await fetch('/api/daily-guard/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            accountLogin: brokerProfile.accountLogin,
            currency: activeAccountCurrency,
            config: activeGlobalTarget,
          }),
        });
        const data = await res.json().catch(() => null);
        if (!cancelled && data?.guard) setServerDailyGuard(data.guard);
      } catch { /* status lama dipertahankan */ }
    };
    void sync();
    const id = setInterval(() => void sync(), 30_000);
    return () => { cancelled = true; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, isRealMode, brokerProfile.accountLogin, activeAccountCurrency,
      activeGlobalTarget.enabled, activeGlobalTarget.unit, activeGlobalTarget.usd,
      activeGlobalTarget.pct, activeGlobalTarget.maxLossEnabled, activeGlobalTarget.maxLoss]);

  useEffect(() => {
    if (!user?.uid) return;
    try {
      const raw = localStorage.getItem(`miratrade_global_daily_targets_${user.uid}`);
      if (!raw) return;
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object') {
        setGlobalDailyTargets(parsed);
      }
    } catch {
      // ignore corrupted storage
    }
  }, [user?.uid]);

  const activeAccountBots = useMemo(
    () =>
      activeBots.filter((b) => {
        const m: ExecutionMode = b.executionMode === 'exness_bridge' ? 'exness_bridge' : 'demo';
        if (activeAccountScopeKey === 'demo') return m === 'demo';
        const accId = b.brokerAccountId || brokerProfile.id;
        return m === 'exness_bridge' && accId === activeAccountScopeKey;
      }),
    [activeAccountScopeKey, activeBots, brokerProfile.id]
  );

  const sumOfBotTargetsUsd = useMemo(
    () =>
      Number(
        activeAccountBots
          .filter((b) => Boolean(b.config.dailyTargetEnabled))
          .reduce((sum, b) => sum + resolveDailyTargetUsd(b.config, baseBalance), 0)
          .toFixed(2)
      ),
    [activeAccountBots, baseBalance]
  );

  // Refresh market-session evaluation every 15s even when closed-market quotes are frozen
  const [marketClockMinute, setMarketClockMinute] = useState<number>(() =>
    Math.floor(Date.now() / 15_000)
  );
  useEffect(() => {
    const id = setInterval(() => {
      setMarketClockMinute(Math.floor(Date.now() / 15_000));
    }, 15_000);
    return () => clearInterval(id);
  }, []);

  // Smart Protection Evaluation for Main Terminal Bar (uses per-account GLOBAL Daily Target, not single draft bot!)
  const protection = useMemo(
    () =>
      evaluateSmartProtection(
        {
          ...config,
          dailyTargetEnabled: activeGlobalTarget.enabled,
          dailyTargetUnit: activeGlobalTarget.unit,
          dailyTargetUsd: activeGlobalTarget.usd,
          dailyTargetPct: activeGlobalTarget.pct,
        },
        Date.now(),
        currentSpread,
        dailyDrawdownPct,
        effectiveNewsEvents,
        dailyRealizedPnl,
        baseBalance
      ),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [
      activeGlobalTarget.enabled,
      activeGlobalTarget.pct,
      activeGlobalTarget.unit,
      activeGlobalTarget.usd,
      baseBalance,
      config,
      currentSpread,
      dailyDrawdownPct,
      dailyRealizedPnl,
      effectiveNewsEvents,
      marketClockMinute,
    ]
  );

  const runningBots = useMemo(
    () => activeBots.filter((b) => b.running && !botTombstonesRef.current.has(b.id)),
    [activeBots]
  );

  // Autopilot AKUN REAL: server menyimpan desired bot (keputusan Astra
  // + risk gate), aplikasi menjalankan EA-nya di akun real terhubung
  // lewat jalur bot existing. Poll status Pro tiap 20 detik; bot yang
  // dihapus manual pengguna dilaporkan ke server (tidak dibuat ulang),
  // desired yang dicabut server (kill-switch/deactivate/deadline)
  // menghapus bot lokal. Posisi terbuka tidak ditutup paksa.
  const autopilotRealKnownRef = useRef<Set<string>>(new Set());
  const activeBotsRef = useRef(activeBots);
  activeBotsRef.current = activeBots;
  const brokerAccountsRef = useRef(brokerAccounts);
  brokerAccountsRef.current = brokerAccounts;
  useEffect(() => {
    // Pro + Advanced (trial aktif menjalankan desired Real yang sama;
    // tanpa trial status 403 dan tidak ada bot dibuat).
    if (!user || (planId !== 'PRO' && planId !== 'ADVANCED')) return;
    let alive = true;
    const sync = async () => {
      try {
        const token = await auth.currentUser?.getIdToken().catch(() => '');
        if (!token || !alive) return;
        const res = await fetch('/api/autopilot/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => null);
        if (!alive || !res.ok || !data?.ok) return;
        const desired: Array<{
          botId: string; strategyId: string; symbol: string; lot: number;
          deadlineMs: number; accountLogin: string; gridLevels?: number;
        }> = Array.isArray(data.realDesiredBots) ? data.realDesiredBots : [];
        const desiredIds = new Set(desired.map((b) => b.botId));
        const local = activeBotsRef.current;
        const localIds = new Set(local.map((b) => b.id));
        // Dihapus manual: sebelumnya dikenal + ada lokal, sekarang
        // hilang lokal tetapi server masih menginginkan.
        const removedBotIds = [...autopilotRealKnownRef.current].filter(
          (id) => desiredIds.has(id) && !localIds.has(id)
        );
        const serials: Record<string, string> = {};
        for (const b of local) {
          if (desiredIds.has(b.id) && b.serial) serials[b.id] = b.serial;
        }
        if (removedBotIds.length || Object.keys(serials).length) {
          await fetch('/api/autopilot/real-sync', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
            body: JSON.stringify({ removedBotIds, serials }),
          }).catch(() => null);
          for (const id of removedBotIds) autopilotRealKnownRef.current.delete(id);
          if (removedBotIds.length) return; // server menilai ulang (auto scan)
        }
        setActiveBots((prev) => {
          let next = prev.filter(
            (b) => !b.id.startsWith('autopilot-') || b.executionMode !== 'exness_bridge' || desiredIds.has(b.id)
          );
          for (const want of desired) {
            if (want.deadlineMs <= Date.now()) continue;
            if (next.some((b) => b.id === want.botId)) {
              autopilotRealKnownRef.current.add(want.botId);
              continue;
            }
            const acc = brokerAccountsRef.current.find(
              (a) => a.connected && a.accountType === 'REAL' &&
                (!want.accountLogin || a.accountLogin === want.accountLogin)
            );
            if (!acc) continue; // akun real belum terhubung: jangan buat bot buta
            let serial: string | undefined;
            try {
              const used = new Set(next.map((b) => b.serial).filter(Boolean));
              let n = Number(localStorage.getItem('miratrade_bot_serial_counter') || 0);
              do { n += 1; } while (used.has(`BOT-${String(n).padStart(3, '0')}`));
              localStorage.setItem('miratrade_bot_serial_counter', String(n));
              serial = `BOT-${String(n).padStart(3, '0')}`;
            } catch { serial = undefined; }
            const base = applyScalpingPreset(
              { ...DEFAULT_BOT_CONFIG, id: `cfg-${want.botId}` },
              want.strategyId as never
            );
            const bot: ActiveBot = {
              id: want.botId,
              serial,
              config: {
                ...base,
                id: `cfg-${want.botId}`,
                name: `Autopilot · ${scalpingPreset(want.strategyId as never).name}`,
                symbol: want.symbol as BotConfig['symbol'],
                // Jarak grid/TP/SL/spread skala pair ini, bukan poin XAU.
                ...getDefaultPointsForSymbol(want.symbol),
                baseVolumeLot: want.lot || 0.01,
                orderPerLevelLot: want.lot || 0.01,
                ...(want.gridLevels ? { gridLevels: want.gridLevels } : {}),
                scannerEnabled: true,
                activeUntilMs: want.deadlineMs,
                closeOnDeadline: false,
              },
              running: true,
              startedAt: Date.now(),
              executionMode: 'exness_bridge',
              brokerAccountId: acc.id,
            };
            next = [...next, bot];
            autopilotRealKnownRef.current.add(want.botId);
            void saveActiveBotToCloud(bot);
            showToast(language === 'id'
              ? `Autopilot AKUN REAL: ${bot.config.name} ${want.symbol} aktif lot ${want.lot || 0.01}.`
              : `REAL Autopilot: ${bot.config.name} ${want.symbol} active, lot 0.01.`);
          }
          return next;
        });
      } catch {
        // status belum terbaca: coba lagi siklus berikut
      }
    };
    void sync();
    const t = setInterval(() => { void sync(); }, 20_000);
    return () => { alive = false; clearInterval(t); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, planId]);
  const anyBotRunning = runningBots.length > 0;

  // Projected Dynamic Grid Levels (anchored to active cycle entry if positions are open in active view)
  const gridProjection = useMemo(() => {
    const activeSymPositions = displayedOpenPositions.filter((p) => p.symbol === config.symbol);
    const activeBot = runningBots.find(
      (b) =>
        b.config.symbol === config.symbol &&
        (b.executionMode || 'demo') === activeMode
    );
    const storedCycle = activeBot ? cycleAnchorByBotRef.current[activeBot.id] : undefined;
    const lockedAnchor =
      storedCycle?.anchor ||
      (activeSymPositions.length > 0 ? activeSymPositions[0].entryPrice : undefined);
    const botTfCandles = isRealModeEarly
      ? brokerMarket[`${brokerProfile.id}|${config.symbol}|${resolveBotTimeframe(config)}`]
          ?.candles?.length
        ? brokerMarket[`${brokerProfile.id}|${config.symbol}|${resolveBotTimeframe(config)}`].candles
        : displayedCandles
      : candlesBySymbolRef.current[`${config.symbol}|${resolveBotTimeframe(config)}`] ||
        (resolveBotTimeframe(config) === timeframe ? candles : []);
    // Proyeksi pending/chart memakai konfigurasi BOT AKTIF, bukan
    // formulir: formulir bawaan (TP 350/SL 600, grid dinamis) dulu
    // tampil sebagai pending bot uji TP $1/SL $3 setelah recentre.
    return computeProjectedGridLevels(
      activeBot?.config ?? config,
      currentMid,
      botTfCandles,
      displayedOpenPositions,
      lockedAnchor,
      storedCycle?.step
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeMode, config, currentMid, candles, displayedCandles, brokerMarket, displayedOpenPositions, runningBots, timeframe, cycleAnchorsTick]);

  // Anchor terkunci dipasang untuk SETIAP bot GRID broker yang aktif
  // begitu harga dikenal, sebelum gerbang eksekusi apa pun (lease,
  // proteksi, candle, batas order). Dulu anchor hanya terpasang di
  // dalam loop eksekusi setelah beberapa `continue`, jadi bot yang
  // terhalang gerbang tidak punya anchor dan proyeksi pending-nya
  // trailing mengikuti harga berjalan. Anchor yang sudah ada tidak
  // pernah digeser di sini.
  useEffect(() => {
    let changed = false;
    for (const bot of runningBots) {
      if (bot.config.botType !== 'GRID') continue;
      if (bot.executionMode !== 'exness_bridge') continue;
      if (cycleAnchorByBotRef.current[bot.id]?.anchor) continue;
      const acc = resolveBrokerAccount(bot.brokerAccountId);
      const entry = acc
        ? brokerMarket[`${acc.id}|${bot.config.symbol}|${resolveBotTimeframe(bot.config)}`]
        : undefined;
      // Hanya harga broker: anchor yang terkunci di level feed umum
      // bisa selisih belasan dolar dari MT5. Bila quote broker belum
      // datang, tunggu tick berikutnya daripada mengunci level salah.
      const price = entry?.quote?.mid ?? 0;
      if (!(price > 0)) continue;
      const meta = getSymbolMeta(bot.config.symbol, price);
      cycleAnchorByBotRef.current[bot.id] = {
        anchor: price,
        step: bot.config.gridStepPoints * meta.pointSize,
      };
      changed = true;
    }
    if (changed) persistCycleAnchors();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runningBots, brokerMarket, quotes, currentMid, config.symbol]);

  // Proyeksi level pending SEMUA bot aktif di mode+simbol tampil, bukan
  // hanya bot pertama: 3 bot GRID 2 tingkat = sampai 12 level pending
  // berlabel seri masing-masing (bukti 21 Des 14.44: 3 bot aktif tetapi
  // pending tampil cuma 4 milik satu bot). Level tiap bot dihitung dari
  // anchor terkunci bot itu sendiri.
  const projectedLevelsAllBots = useMemo(() => {
    const bots = runningBots.filter(
      (b) =>
        b.config.botType === 'GRID' &&
        b.config.symbol === config.symbol &&
        (b.executionMode || 'demo') === activeMode
    );
    if (bots.length === 0) return gridProjection.levels;
    const levels = bots.flatMap((bot) => {
      const stored = cycleAnchorByBotRef.current[bot.id];
      const botPositions = displayedOpenPositions.filter((pos) => pos.botId === bot.id);
      const proj = computeProjectedGridLevels(
        bot.config,
        currentMid,
        candles,
        botPositions,
        stored?.anchor,
        stored?.step
      );
      return proj.levels.map((lvl) => ({ ...lvl, botId: bot.id }));
    });
    return levels;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runningBots, activeMode, config.symbol, currentMid, candles, displayedOpenPositions, gridProjection.levels, cycleAnchorsTick]);

  // Cache candle per simbol+timeframe bot. Sinyal masuk bot membaca
  // candle TF bot itu sendiri; TF chart bebas diganti tanpa mengubah bot.
  useEffect(() => {
    if (candles.length > 0) {
      candlesBySymbolRef.current[`${config.symbol}|${timeframe}`] = candles;
    }
  }, [candles, config.symbol, timeframe]);

  const extraBotCandleKeys = useMemo(() => {
    const keys = new Set<string>();
    for (const bot of runningBots) {
      keys.add(`${bot.config.symbol}|${resolveBotTimeframe(bot.config)}`);
    }
    keys.add(`${config.symbol}|${resolveBotTimeframe(config)}`);
    keys.delete(`${config.symbol}|${timeframe}`);
    return Array.from(keys).sort().join(',');
  }, [config, runningBots, timeframe]);

  useEffect(() => {
    if (!extraBotCandleKeys) return;
    let cancelled = false;
    const keysToFetch = extraBotCandleKeys.split(',').filter(Boolean);

    const fetchAll = async () => {
      await Promise.all(
        keysToFetch.map(async (key) => {
          const [sym, tf] = key.split('|');
          try {
            const data = await fetchMarketCandlesResilient(sym, tf as Timeframe, 200);
            if (!cancelled && data.candles.length > 0) {
              candlesBySymbolRef.current[key] = data.candles;
            }
          } catch {
            // retry on next interval
          }
        })
      );
    };

    void fetchAll();
    const id = setInterval(fetchAll, 30_000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [extraBotCandleKeys]);
  const isAdminUser = Boolean(
    user?.emailVerified && user.email?.trim().toLowerCase() === ADMIN_EMAIL
  );

  const [adminVerifications, setAdminVerifications] = useState<ReferralVerificationRecord[]>([]);
  const prevAdminPendingCountRef = useRef<number>(0);

  useEffect(() => {
    if (!isAdminUser) {
      setAdminVerifications([]);
      return;
    }
    const unsubscribe = subscribeAllReferralVerifications((list) => {
      setAdminVerifications(list);
    });
    return unsubscribe;
  }, [isAdminUser]);

  const pendingAdminVerificationCount = useMemo(() => {
    return adminVerifications.filter((r) => r.status === 'PENDING_ADMIN').length;
  }, [adminVerifications]);

  useEffect(() => {
    if (isAdminUser && pendingAdminVerificationCount > 0) {
      if (
        pendingAdminVerificationCount > prevAdminPendingCountRef.current &&
        prevAdminPendingCountRef.current >= 0
      ) {
        showToast(
          language === 'id'
            ? `[Admin] Terdapat ${pendingAdminVerificationCount} Antrean Verifikasi Referral Exness baru!`
            : `[Admin] ${pendingAdminVerificationCount} new Exness Referral Verification request(s) pending!`
        );
      }
    }
    prevAdminPendingCountRef.current = pendingAdminVerificationCount;
  }, [isAdminUser, pendingAdminVerificationCount, language, showToast]);

  const referralStatus: ReferralVerificationStatus = useMemo(() => {
    if (isAdminUser) return 'APPROVED';
    if (serverReferralCheck?.status === 'AUTO_VERIFIED') return 'AUTO_VERIFIED';
    if (referralRecord?.status === 'APPROVED' || serverReferralCheck?.status === 'APPROVED') {
      return 'APPROVED';
    }
    if (referralRecord?.status === 'REJECTED' || serverReferralCheck?.status === 'REJECTED') {
      return 'REJECTED';
    }
    if (
      referralRecord?.status === 'PENDING_ADMIN' ||
      serverReferralCheck?.status === 'PENDING_ADMIN'
    ) {
      return 'PENDING_ADMIN';
    }
    return 'UNVERIFIED';
  }, [isAdminUser, referralRecord, serverReferralCheck]);

  const isReferralVerified =
    isAdminUser || referralStatus === 'AUTO_VERIFIED' || referralStatus === 'APPROVED';

  const getAccountVerificationRecord = useCallback(
    (accountLogin?: string | null): ReferralVerificationRecord | null => {
      if (!user) return null;
      const cleanLogin = String(accountLogin || '').trim().replace(/^#/, '');
      if (cleanLogin) {
        const perAccDocId = `${user.uid}_acc_${cleanLogin}`;
        const perAcc = referralRecords.find((r) => r.docId === perAccDocId);
        if (perAcc) return perAcc;
      }
      return referralRecord;
    },
    [referralRecord, referralRecords, user]
  );

  const isAdditionalBrokerAccount = useCallback(
    (accOrLogin?: BrokerProfile | string | null): boolean => {
      if (!user || isAdminUser) return false;
      const cleanLogin = String(
        typeof accOrLogin === 'string' ? accOrLogin : accOrLogin?.accountLogin || ''
      )
        .trim()
        .replace(/^#/, '');
      if (!cleanLogin) return false;

      if (referralRecords.some((r) => r.docId === `${user.uid}_acc_${cleanLogin}`)) {
        return true;
      }

      const primaryLogin =
        referralRecord?.accountLogin && /^[1-9][0-9]*$/.test(referralRecord.accountLogin)
          ? referralRecord.accountLogin.trim().replace(/^#/, '')
          : '';
      if (primaryLogin && primaryLogin !== cleanLogin) {
        return true;
      }

      if (
        !primaryLogin &&
        brokerAccounts.length > 0 &&
        brokerAccounts[0]?.accountLogin &&
        brokerAccounts[0].accountLogin !== cleanLogin
      ) {
        return true;
      }

      return false;
    },
    [brokerAccounts, isAdminUser, referralRecord, referralRecords, user]
  );

  const isAccountUnlockedForReal = useCallback(
    (acc?: BrokerProfile | null): boolean => {
      if (!user) return false;
      if (isAdminUser) return true;
      if (acc?.accountType === 'TRIAL') return false;

      const cleanLogin = String(acc?.accountLogin || '').trim().replace(/^#/, '');
      if (isAdditionalBrokerAccount(acc)) {
        if (!cleanLogin) return false;
        const perAcc = referralRecords.find((r) => r.docId === `${user.uid}_acc_${cleanLogin}`);
        return Boolean(
          perAcc?.status === 'APPROVED' &&
            perAcc.verificationMethod === 'ADMIN_MANUAL' &&
            perAcc.accountLogin === cleanLogin
        );
      }

      if (acc?.partnerRegistered) return true;
      if (referralStatus === 'APPROVED') return true;
      if (referralStatus === 'AUTO_VERIFIED') {
        return !acc?.connected || Number(acc?.balance ?? 0) >= 100;
      }
      return false;
    },
    [isAdditionalBrokerAccount, isAdminUser, referralRecords, referralStatus, user]
  );

  const realTradeUnlocked = useMemo(
    () =>
      brokerAccounts.some((a) => isAccountUnlockedForReal(a)) ||
      isAccountUnlockedForReal(brokerProfile),
    [brokerAccounts, brokerProfile, isAccountUnlockedForReal]
  );

  // Mode Real boleh dilihat walau akun belum terhubung/terbuka agar
  // keadaannya tampil apa adanya ($0/offline). Ini tidak melonggarkan
  // eksekusi: launch bot dan pindah bot ke real tetap memeriksa
  // connected + unlocked di handler masing-masing.
  void referralHydrated;

  // Live Bot Tick Loop: Updates open PnL, checks TP/SL, and opens Grid levels when unlocked
  const prevLockRef = useRef<boolean>(false);
  useEffect(() => {
    if (protection.isLocked && !prevLockRef.current && anyBotRunning) {
      if (protection.reasonCode === 'DAILY_PROFIT_TARGET') {
        showToast(t(language, 'dailyTargetReachedStatus'));
      }
      void appendRiskLog(
        protection.reasonCode === 'DAILY_PROFIT_TARGET'
          ? 'DAILY_TARGET_REACHED'
          : protection.reasonCode === 'DAILY_DRAWDOWN_LIMIT'
            ? 'DRAWDOWN_GUARD'
            : protection.reasonCode === 'SPREAD_SPIKE'
              ? 'SPREAD_GUARD'
              : protection.reasonCode === 'NO_TRADING_WINDOW' ||
                  protection.reasonCode === 'MARKET_CLOSED'
                ? 'NO_TRADE_WINDOW'
                : 'NEWS_PAUSE',
        protection.reasonCode === 'DAILY_PROFIT_TARGET' ? 'INFO' : 'WARNING',
        protection.reasonCode === 'DAILY_PROFIT_TARGET'
          ? `${t(language, 'dailyTargetReachedStatus')} (${formatMoney(dailyRealizedPnl, { signed: true })})`
          : protection.reasonCode === 'MARKET_CLOSED'
            ? `${config.symbol}: ${protection.activeEventTitle || t(language, 'marketClosedStatus')}`
            : `${t(language, 'protectionLocked')} (${protection.reasonCode}${protection.activeEventTitle ? `: ${protection.activeEventTitle}` : ''})`
      );
    }
    prevLockRef.current = protection.isLocked;
  }, [anyBotRunning, appendRiskLog, config.symbol, dailyRealizedPnl, language, protection, showToast]);

  // Visual mark-to-market for DEMO positions only. TP/SL execution moved to
  // the server demo engine (24/7); the client must never close demo orders
  // itself or they would double-execute. Server state polls in every 5s.
  useEffect(() => {
    if (demoOpenPositions.length === 0) return;
    let changed = false;
    const markNow = Date.now();
    const nextDemoOpen = demoOpenPositions.map((pos) => {
      if (!getMarketSessionStatus(pos.symbol, markNow).isOpen) return pos;
      const q = quotes[pos.symbol];
      if (q?.marketOpen === false) return pos;
      const mark = q ? (pos.side === 'BUY' ? q.bid : q.ask) : pos.currentPrice;
      const pnl = calculatePositionPnl(
        pos.symbol,
        pos.side,
        pos.lot,
        pos.entryPrice,
        mark,
        getQuoteToUsdRate(pos.symbol)
      );
      if (mark !== pos.currentPrice || pnl !== pos.unrealizedPnl) changed = true;
      return { ...pos, currentPrice: mark, unrealizedPnl: pnl };
    });
    if (changed) setOpenPositions(nextDemoOpen);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQuote?.timestamp]);

  // Heartbeat lease eksekutor tunggal: tab ini mengklaim hak mengeksekusi
  // bot Real/Trial per akun+simbol. Bila sesi/tab lain memegang lease,
  // bot scope itu tidak dieksekusi dari sini (order tidak dobel dan bot
  // lama di sesi lain tidak jalan bersamaan). Server juga menolak order
  // dari sesi bukan pemegang lease dan bot yang sudah di-tombstone.
  useEffect(() => {
    const exnessRunning = runningBots.filter((b) => b.executionMode === 'exness_bridge');
    if (!user || exnessRunning.length === 0) return;
    let cancelled = false;
    const claim = async () => {
      // Tab tersembunyi tidak mengklaim lease: eksekutor adalah tab
      // yang sedang terlihat pengguna. Dulu tab HP di latar memegang
      // lease tetapi loop eksekusinya tertahan browser, sementara tab
      // depan ditolak "bukan eksekutor" — tidak ada order yang masuk.
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
      const token =
        firebaseTokenRef.current ||
        (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '');
      if (!token || cancelled) return;
      const scopes = new Map<string, { acc: BrokerProfile; symbol: string; botIds: string[]; bots: ActiveBot[] }>();
      for (const bot of exnessRunning) {
        const acc = resolveBrokerAccount(bot.brokerAccountId);
        if (!acc) continue;
        const key = `${acc.id}|${bot.config.symbol}`;
        const entry = scopes.get(key) || { acc, symbol: bot.config.symbol, botIds: [], bots: [] };
        entry.botIds.push(bot.id);
        entry.bots.push(bot);
        scopes.set(key, entry);
      }
      const blocked = new Set<string>(executorBlockedScopesRef.current);
      let claimAnswered = false;
      for (const [key, scope] of scopes) {
        try {
          const res = await fetch('/api/bots/executor-lease', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              clientSessionId: clientSessionIdRef.current,
              sessionKey: resolveAccountSessionKey(scope.acc),
              symbol: scope.symbol,
              botIds: scope.botIds,
              bots: scope.bots.map((bot) => ({
                id: bot.id,
                serial: botSerialLabel(bot.id, bot.serial),
                context: waBotContextPayload(bot),
              })),
              takeover:
                executorTakeoverRef.current ||
                shouldTakeoverExecutorLease({
                  documentVisible:
                    typeof document === 'undefined' || document.visibilityState === 'visible',
                  heldByOtherMs: executorHeldSinceRef.current[key]
                    ? Date.now() - executorHeldSinceRef.current[key]
                    : 0,
                }),
            }),
          });
          const data = await safeParseJson<{
            ok?: boolean;
            heldByOther?: boolean;
            tombstonedBotIds?: string[];
            blockedBy?: string;
            error?: string;
          }>(res);
          if (data?.blockedBy === 'SUBSCRIPTION_EXPIRED') {
            blocked.add(key);
            if (data.error) setExnessError(data.error);
          }
          if (data) claimAnswered = true;
          if (data?.heldByOther) {
            blocked.add(key);
            if (!executorHeldSinceRef.current[key]) {
              executorHeldSinceRef.current[key] = Date.now();
            }
          } else if (data?.ok) {
            blocked.delete(key);
            delete executorHeldSinceRef.current[key];
          }
          if (Array.isArray(data?.tombstonedBotIds) && data.tombstonedBotIds.length > 0) {
            for (const id of data.tombstonedBotIds) botTombstonesRef.current.add(id);
            persistBotTombstones();
            setActiveBots((prev) =>
              prev.filter((b) => !data.tombstonedBotIds!.includes(b.id))
            );
          }
        } catch {
          // Server tidak terjangkau: order tetap dijaga server saat kirim.
        }
      }
      if (!cancelled && claimAnswered) {
        executorTakeoverRef.current = false;
        executorBlockedScopesRef.current = blocked;
        setExecutorBlockedScopes(blocked);
        setExecutorIsThisTab(blocked.size === 0);
      }
    };
    void claim();
    const id = setInterval(() => void claim(), 15_000);
    const onFocus = () => void claim();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      cancelled = true;
      clearInterval(id);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, runningBots, brokerAccounts]);

  // Multi-Bot Intelligent Market Analysis & Strict Per-Bot Execution Engine
  // (Exness Real only — demo bots execute on the server demo engine)
  useEffect(() => {
    if (runningBots.length === 0) return;

    const now = Date.now();
    const CYCLE_COOLDOWN_MS = 60_000;
    const GRID_LEVEL_COOLDOWN_MS = 45_000;
    const CUSTOM_COOLDOWN_MS = 30_000;
    const ERROR_COOLDOWN_MS = 60_000;

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const todayStartMs = startOfDay.getTime();
    const demoDailyRealized = closedTrades.reduce(
      (acc, tr) => ((tr.mode || 'demo') === 'demo' && tr.closedAt >= todayStartMs ? acc + tr.pnl : acc),
      0
    );
    const demoDrawdownPct =
      demoFloatingPnl < 0 && demoBalance > 0
        ? Number(((Math.abs(demoFloatingPnl) / demoBalance) * 100).toFixed(2))
        : 0;
    const brokerDrawdownPct =
      brokerFloatingPnl < 0 && brokerBalance > 0
        ? Number(((Math.abs(brokerFloatingPnl) / brokerBalance) * 100).toFixed(2))
        : 0;

    const submitBrokerOrder = async (
      bot: ActiveBot,
      targetAccount: BrokerProfile,
      params: {
        symbol: string;
        side: 'BUY' | 'SELL';
        lot: number;
        price: number;
        takeProfit: number;
        stopLoss: number;
        gridLevel: number;
        riskState: ProtectionStatus;
        logMessage?: string;
        orderKind?: 'market' | 'limit' | 'stop';
        limitPrice?: number;
        attempt?: number;
        onExecuted?: (positionId: string) => void;
      }
    ) => {
      // In-flight per bot+level+sisi: memasang 4 pending satu bot tidak
      // saling memblokir, tetapi level yang sama tidak terkirim dobel.
      const flightKey = `${bot.id}|${params.gridLevel}|${params.side}|${params.orderKind || 'market'}`;
      if (inFlightBrokerOrderRef.current[flightKey]) return;
      if (botTombstonesRef.current.has(bot.id)) return;
      // Deadline lewat: tidak ada order baru, termasuk antrean retry.
      if (botDeadlinePassed(bot.config)) return;
      const lastErrAt = brokerOrderErrorCooldownRef.current[bot.id] || 0;
      if (Date.now() - lastErrAt < ERROR_COOLDOWN_MS) return;

      inFlightBrokerOrderRef.current[flightKey] = true;
      inFlightOrderCountRef.current[bot.id] =
        (inFlightOrderCountRef.current[bot.id] || 0) + 1;
      try {
        const res = await fetch('/api/exness/order', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(firebaseTokenRef.current
              ? { Authorization: `Bearer ${firebaseTokenRef.current}` }
              : {}),
          },
          body: JSON.stringify({
            sessionKey: resolveAccountSessionKey(targetAccount),
            symbol: params.symbol,
            side: params.side,
            volumeLot: params.lot,
            price: params.price,
            takeProfit: params.takeProfit,
            stopLoss: params.stopLoss > 0 ? params.stopLoss : undefined,
            riskState: params.riskState,
            botId: bot.id,
            maxOpenOrders:
              bot.config.botType === 'GRID'
                ? maxGridOpenOrders(bot.config)
                : bot.config.botType === 'SCALPING'
                  ? 1
                  : bot.config.customRule?.maxPositions ?? 1,
            botSerial: botSerialLabel(bot.id, bot.serial),
            botContext: waBotContextPayload(bot),
            clientSessionId: clientSessionIdRef.current,
            orderKind: params.orderKind || 'market',
            limitPrice: params.limitPrice,
          }),
        });
        const data = await safeParseJson<{
          executed?: boolean;
          confirmed?: boolean;
          confirmedAs?: 'position' | 'pending' | null;
          orderId?: string;
          positionId?: string;
          resolvedSymbol?: string;
          stopsAdjusted?: boolean;
          blockedBy?: string;
          error?: string;
          retryAfterSeconds?: number;
          duplicate?: boolean;
        }>(res);

        if (res.status === 429 || data?.blockedBy === 'RATE_LIMITED') {
          // Rate limit tidak membuang order sah: antrekan ulang setelah
          // Retry-After server, dengan pesan menunggu yang jujur.
          const attempt = params.attempt || 0;
          const delayMs = rateLimitRetryDelayMs(
            Number(data?.retryAfterSeconds || res.headers.get('Retry-After') || 5),
            attempt
          );
          void appendRiskLog(
            'BOT_START',
            'WARNING',
            `${botSerialLabel(bot.id, bot.serial)} ${params.symbol} ${params.side}: rate limit, order diantrekan dan dicoba lagi dalam ${Math.ceil(delayMs / 1000)} detik.`
          );
          if (attempt < 5) {
            setTimeout(() => {
              void submitBrokerOrder(bot, targetAccount, { ...params, attempt: attempt + 1 });
            }, delayMs);
          }
          return;
        }
        if (!res.ok || !data?.executed) {
          // Penolakan eksekutor (tab lama/bukan pemegang lease) tidak
          // dicoba ulang tiap menit: jeda 10 menit supaya log audit
          // tidak dipenuhi penolakan berulang yang sama.
          brokerOrderErrorCooldownRef.current[bot.id] =
            data?.blockedBy?.startsWith('BOT_EXECUTOR')
              ? Date.now() + ERROR_COOLDOWN_MS * 9
              : Date.now();
          const errText =
            data?.error ||
            (language === 'id'
              ? 'Order Exness ditolak oleh broker.'
              : 'Exness order rejected by broker.');
          showToast(errText);
          void appendRiskLog('BOT_START', 'WARNING', `${params.symbol} (Exness #${maskAccountLogin(targetAccount.accountLogin)}): ${errText}`);
          return;
        }

        const brokerPosId = String(data.positionId || data.orderId || '');
        if (brokerPosId) params.onExecuted?.(brokerPosId);
        pendingAttributionRef.current.push({
          accountId: targetAccount.id,
          symbol: params.symbol,
          side: params.side,
          lot: params.lot,
          botId: bot.id,
          gridLevel: params.gridLevel,
          at: Date.now(),
        });
        if (brokerPosId) {
          // Simpan tingkat grid asli bersama botId ("botId|level"):
          // tanpa ini posisi broker diberi gridLevel nomor urut daftar
          // sehingga penanda FILLED tingkat grid tidak pernah cocok dan
          // level yang sama membuka order berulang.
          const ownerValue = `${bot.id}|${params.gridLevel}`;
          brokerPosBotMapRef.current[`${targetAccount.id}:${brokerPosId}`] = ownerValue;
          brokerPosBotMapRef.current[brokerPosId] = ownerValue;
          persistBrokerPosBotMap();
        }
        const resolvedLabel = data.resolvedSymbol || params.symbol;
        const sourceLabel = `${botSerialLabel(bot.id, bot.serial)} "${resolveDisplayBotName(bot.config, { executionMode: bot.executionMode })}" · sesi ${clientSessionIdRef.current.slice(0, 13)}`;
        const msg = `${params.logMessage || `${resolvedLabel} ${params.side} ${params.lot} lot eksekusi ke Exness #${maskAccountLogin(targetAccount.accountLogin)}`} [sumber: ${sourceLabel}]`;
        void appendRiskLog('BOT_START', 'INFO', msg);
        if (data?.confirmed) {
          if (data.stopsAdjusted) {
            void appendRiskLog(
              'BOT_START',
              'INFO',
              language === 'id'
                ? 'TP/SL dilebarkan ke jarak minimum broker (stops level) agar tidak ditolak.'
                : 'TP/SL widened to the broker minimum stop distance to avoid rejection.'
            );
          }
          showToast(
            language === 'id'
              ? data.confirmedAs === 'pending'
                ? `Order pending terkonfirmasi di Exness #${maskAccountLogin(targetAccount.accountLogin)} (${resolvedLabel} ${params.side})`
                : `Order terkonfirmasi terbuka di Exness #${maskAccountLogin(targetAccount.accountLogin)} (${resolvedLabel} ${params.side})`
              : data.confirmedAs === 'pending'
                ? `Pending order confirmed on Exness #${maskAccountLogin(targetAccount.accountLogin)} (${resolvedLabel} ${params.side})`
                : `Order confirmed open on Exness #${maskAccountLogin(targetAccount.accountLogin)} (${resolvedLabel} ${params.side})`
          );
        } else {
          brokerOrderErrorCooldownRef.current[bot.id] = Date.now();
          showToast(
            language === 'id'
              ? `Broker menerima permintaan ${resolvedLabel} ${params.side}, tetapi posisi/order belum terbaca di MT5. Periksa MT5 sebelum order berikutnya.`
              : `Broker accepted the ${resolvedLabel} ${params.side} request, but no position/order is readable in MT5 yet. Check MT5 before the next order.`
          );
        }
        void syncExnessSnapshot(false, targetAccount.id);
      } catch (err) {
        brokerOrderErrorCooldownRef.current[bot.id] = Date.now();
        const errMsg = err instanceof Error ? err.message : 'Network error';
        showToast(errMsg);
      } finally {
        inFlightBrokerOrderRef.current[flightKey] = false;
        inFlightOrderCountRef.current[bot.id] = Math.max(
          0,
          (inFlightOrderCountRef.current[bot.id] || 1) - 1
        );
      }
    };

    // Banyak bot boleh aktif di akun+simbol yang sama (keputusan
    // pengguna 21 Des 2026): tab pemegang lease menjalankan SEMUA bot
    // aktif di scope itu, bukan hanya bot terbaru/tertua. Atribusi,
    // anchor, dan batas order tetap per botId+seri.
    for (const bot of [...runningBots].sort((a, b) => (b.startedAt || 0) - (a.startedAt || 0))) {
      if (botTombstonesRef.current.has(bot.id)) continue;
      const botMode: ExecutionMode = bot.executionMode === 'exness_bridge' ? 'exness_bridge' : 'demo';
      if (botMode === 'exness_bridge') {
        // Lease eksekutor dipegang sesi/tab lain: jangan eksekusi dari sini.
        const leaseAcc = resolveBrokerAccount(bot.brokerAccountId);
        if (
          leaseAcc &&
          executorBlockedScopesRef.current.has(`${leaseAcc.id}|${bot.config.symbol}`)
        ) {
          continue;
        }
      }
      // Demo bots run on the server engine 24/7 — never execute them here.
      if (botMode === 'demo') continue;
      // Batas aktif EA lewat: bot tidak entry baru (posisi terbuka
      // tidak ditutup paksa kecuali pilihan tutup saat deadline,
      // yang dieksekusi penjaga server).
      if (botDeadlinePassed(bot.config, now)) continue;
      const targetAccount =
        botMode === 'exness_bridge' ? resolveBrokerAccount(bot.brokerAccountId) : undefined;
      if (botMode === 'exness_bridge') {
        const canRunBroker =
          Boolean(targetAccount?.connected) &&
          isAccountUnlockedForReal(targetAccount) &&
          snapshotReadyAccountsRef.current.has(targetAccount?.id || '');
        if (!canRunBroker || !targetAccount) continue;
      }

      const botCfg = bot.config;
      if (!getMarketSessionStatus(botCfg.symbol, now).isOpen) continue;
      const botTfEarly = resolveBotTimeframe(botCfg);
      const brokerEntry =
        botMode === 'exness_bridge' && targetAccount
          ? brokerMarket[`${targetAccount.id}|${botCfg.symbol}|${botTfEarly}`]
          : undefined;
      const q = botMode === 'exness_bridge' ? brokerEntry?.quote ?? undefined : quotes[botCfg.symbol];
      if (q?.marketOpen === false) continue;
      // Bot Real hanya membuka order dari harga broker segar. Harga basi
      // atau tidak terbaca = tahan order baru (status tampil di panel).
      if (
        botMode === 'exness_bridge' &&
        (!q || now - (brokerEntry?.fetchedAt ?? 0) > 60_000 || now - q.timestamp > 120_000)
      ) {
        continue;
      }
      const botMeta = getSymbolMeta(botCfg.symbol, q?.mid);
      const symMid =
        q?.mid ??
        (botCfg.symbol === config.symbol ? currentMid : botMeta.basePrice);
      const symSpread =
        q && q.ask > q.bid
          ? Math.round((q.ask - q.bid) / botMeta.pointSize)
          : q?.spreadPoints ?? botMeta.typicalSpreadPoints;
      const symBid =
        q?.bid ??
        Number((symMid - (symSpread * botMeta.pointSize) / 2).toFixed(botMeta.decimals));
      const symAsk =
        q?.ask ??
        Number((symMid + (symSpread * botMeta.pointSize) / 2).toFixed(botMeta.decimals));

      const modePool =
        botMode === 'exness_bridge' && targetAccount
          ? brokerPositions.filter(
              (p) => !p.brokerAccountId || p.brokerAccountId === targetAccount.id
            )
          : demoOpenPositions;
      // Atribusi ketat: bot hanya mengelola posisinya sendiri. Posisi
      // akun tanpa botId bukan milik bot mana pun; fallback simbol dulu
      // membuat semua bot mengklaim posisi yang sama dan membuka order
      // bertumpuk di akun yang sama.
      const botPositions = modePool.filter((p) => p.botId === bot.id);
      // Batas order dihitung PER BOT: posisi bot lain di akun+simbol
      // yang sama tidak menahan bot ini, dan posisi tanpa atribusi
      // bukan milik bot mana pun.
      const scopePositions = botPositions;

      // Anchor siklus: ditetapkan sekali, terkunci, persisten. Tidak
      // dihapus/digeser tiap tick saat belum ada posisi — level limit
      // harus diam supaya harga bisa menyentuhnya.
      // Pending milik bot ini dikenali dari botId ATAU komentar seri
      // broker MiraTrade-BOT-xxx. Atribusi botId saja bisa kosong
      // sesudah muat ulang/registry belum sinkron; pending yang sudah
      // terpasang lalu dianggap tidak ada, anchor siklus dipindah
      // (recentering) dan order pemasangan ulang ditahan server
      // "belum terbaca" padahal pending tampil terbaca (bukti 21 Des
      // 15.00-15.01, pending 12 = 4 per bot).
      const botSerialNow = botSerialLabel(bot.id, bot.serial);
      const botPendingOrders =
        botMode === 'exness_bridge' && targetAccount
          ? brokerPendingOrders.filter(
              (o) =>
                (o.botId === bot.id ||
                  String(o.comment || '').toUpperCase().includes(botSerialNow)) &&
                o.symbol === botCfg.symbol &&
                (!o.brokerAccountId || o.brokerAccountId === targetAccount.id)
            )
          : [];
      // Recentering HANYA bila harga keluar melewati batas luar grid
      // satu langkah lagi dan bot tanpa posisi maupun pending broker.
      // Di dalam rentang itu anchor diam terkunci: level pending
      // menunggu disentuh harga, tidak trailing. Pending broker lama
      // yang sudah terpasang tidak diubah harganya diam-diam; siklus
      // berikutnya memakai anchor terkunci ini.
      const anchorNow = cycleAnchorByBotRef.current[bot.id];
      const snapshotFreshForRecenter =
        botMode !== 'exness_bridge' ||
        (targetAccount != null &&
          now - (lastBrokerSnapshotAtRef.current[targetAccount.id] || 0) < 30_000);
      if (
        botCfg.botType === 'GRID' &&
        anchorNow?.anchor &&
        snapshotFreshForRecenter &&
        shouldRecenterGridAnchor({
          anchorPrice: anchorNow.anchor,
          midPrice: symMid,
          effectiveStepPrice:
            anchorNow.step || botCfg.gridStepPoints * botMeta.pointSize,
          gridLevels: botCfg.gridLevels,
          openCount: botPositions.length,
          pendingCount: botPendingOrders.length,
        })
      ) {
        cycleAnchorByBotRef.current[bot.id] = {
          anchor: symMid,
          step: botCfg.gridStepPoints * botMeta.pointSize,
          resetAt: now,
        };
        persistCycleAnchors();
        void appendRiskLog(
          'BOT_START',
          'INFO',
          `${botSerialLabel(bot.id, bot.serial)} ${botCfg.symbol}: harga keluar batas luar grid tanpa posisi/pending; anchor siklus dipindah sekali ke ${symMid} dan terkunci di sana.`
        );
      }
      // Batas order bot ditegakkan di eksekusi: posisi terbuka +
      // pending bot ini tidak boleh melebihi 2 sisi x tingkat grid
      // (konfigurasi uji 2 tingkat = 4 order, risiko maks ~$12).
      // Hanya pending bot ini yang ikut dihitung. Order baru jalan lagi
      // otomatis setelah ada yang tertutup.
      const inFlightCount = inFlightOrderCountRef.current[bot.id] || 0;
      if (
        botCfg.botType === 'GRID' &&
        gridOrderLimitReached(
          botCfg,
          scopePositions.length + inFlightCount,
          botPendingOrders.length
        )
      ) {
        const limitLogKey = `${bot.id}|${botPositions.length}|${botPendingOrders.length}`;
        if (gridLimitLoggedRef.current[bot.id] !== limitLogKey) {
          gridLimitLoggedRef.current[bot.id] = limitLogKey;
          void appendRiskLog(
            'BOT_START',
            'WARNING',
            `${botSerialLabel(bot.id, bot.serial)} ${botCfg.symbol}: batas order bot tercapai (${scopePositions.length} terbuka + ${botPendingOrders.length} pending + ${inFlightCount} terkirim dari maksimum ${maxGridOpenOrders(botCfg)}); order baru ditahan sampai ada yang tertutup.`
          );
        }
        continue;
      }
      if (botPositions.length === 0 && botPendingOrders.length === 0 && hadOpenPosByBotRef.current[bot.id]) {
        // Siklus selesai hanya bila posisi bot ini benar-benar kosong
        // terus-menerus >= 20 detik. Snapshot broker yang berkedip
        // 4<->0 dulu mereset anchor tiap kedipan sehingga anchor
        // "terkunci" tetap bergerak mengikuti harga.
        const emptySince = emptyPositionsSinceByBotRef.current[bot.id] || now;
        emptyPositionsSinceByBotRef.current[bot.id] = emptySince;
        if (now - emptySince >= 20_000) {
          hadOpenPosByBotRef.current[bot.id] = false;
          delete emptyPositionsSinceByBotRef.current[bot.id];
          lastCycleCloseTimeByBotRef.current[bot.id] = now;
          cycleAnchorByBotRef.current[bot.id] = {
            anchor: symMid,
            step: botCfg.gridStepPoints * botMeta.pointSize,
            resetAt: now,
          };
          persistCycleAnchors();
        }
      } else if (botPositions.length > 0) {
        delete emptyPositionsSinceByBotRef.current[bot.id];
        hadOpenPosByBotRef.current[bot.id] = true;
        if (!cycleAnchorByBotRef.current[bot.id]) {
          cycleAnchorByBotRef.current[bot.id] = { anchor: botPositions[0].entryPrice };
          persistCycleAnchors();
        }
      }
      // Anchor rusak (offset relatif, mis. 1.00 pada XAUUSD 3665):
      // hitung ulang sekali dari harga berjalan dan catat.
      const storedAnchor = cycleAnchorByBotRef.current[bot.id];
      if (
        storedAnchor &&
        symMid > 0 &&
        Math.abs(storedAnchor.anchor - symMid) / symMid > 0.2
      ) {
        void appendRiskLog(
          'BOT_START',
          'WARNING',
          `${botCfg.symbol}: anchor tersimpan ${storedAnchor.anchor} tidak masuk akal terhadap harga ${symMid}; dihitung ulang dari harga berjalan.`
        );
        delete cycleAnchorByBotRef.current[bot.id];
        persistCycleAnchors();
      }
      if (botCfg.botType === 'GRID' && !cycleAnchorByBotRef.current[bot.id] && symMid > 0) {
        // Langkah siklus = jarak grid konfigurasi bot persis, dibekukan
        // selama siklus. Langkah dinamis ATR dulu membuat lebar grid
        // berubah (5.60 lalu 16.00) dan pending recentre memakai
        // jarak bawaan, bukan jarak formulir.
        cycleAnchorByBotRef.current[bot.id] = {
          anchor: symMid,
          step: botCfg.gridStepPoints * botMeta.pointSize,
        };
        persistCycleAnchors();
      }
      // Anchor TIDAK direset hanya karena harga keluar rentang grid:
      // reset tengah siklus itu membuat anchor mengejar harga. Anchor
      // baru hanya saat siklus benar-benar selesai (di atas) atau saat
      // entry pertama siklus baru benar-benar terjadi dan anchor lama
      // sudah di luar rentang (di jalur entry pertama).

      const targetBal =
        botMode === 'exness_bridge' && targetAccount
          ? Number(targetAccount.balance ?? 0)
          : demoBalance;
      const targetFloating =
        botMode === 'exness_bridge' && targetAccount
          ? Number((targetAccount.equity ?? targetBal) - targetBal)
          : demoFloatingPnl;
      const targetDdPct =
        targetFloating < 0 && targetBal > 0
          ? Number(((Math.abs(targetFloating) / targetBal) * 100).toFixed(2))
          : 0;

      // 0) Maksimal Loss harian per akun: P&L tertutup bot hari ini (WIB)
      // + floating posisi bot akun ini mencapai -batas -> bot berhenti
      // membuka posisi baru dan posisi bot terbuka ditutup. Posisi manual
      // tanpa botId tidak dihitung dan tidak ditutup. Idempoten per posisi;
      // notifikasi sekali per akun per hari WIB.
      {
        const mlScopeKey =
          botMode === 'exness_bridge' && targetAccount ? targetAccount.id : 'demo';
        const mlConfig = getGlobalTargetForScope(mlScopeKey);
        if (mlConfig.maxLossEnabled && normalizeMaxLoss(mlConfig.maxLoss) > 0) {
          const mlStartMs = wibDayStartMs(now);
          const mlRealized = closedTrades.reduce(
            (acc, tr) =>
              tr.botId &&
              tr.closedAt >= mlStartMs &&
              (tr.mode || 'demo') === botMode &&
              (botMode !== 'exness_bridge' ||
                !targetAccount ||
                !tr.brokerAccountId ||
                tr.brokerAccountId === targetAccount.id)
                ? acc + tr.pnl
                : acc,
            0
          );
          const mlBotPositions =
            botMode === 'exness_bridge' && targetAccount
              ? brokerPositions.filter(
                  (pos) =>
                    pos.botId &&
                    (!pos.brokerAccountId || pos.brokerAccountId === targetAccount.id)
                )
              : [];
          const mlFloating = mlBotPositions.reduce(
            (acc, pos) => acc + Number(pos.unrealizedPnl || 0),
            0
          );
          const mlEval = evaluateDailyMaxLoss(mlConfig, mlRealized, mlFloating);
          if (mlEval.hit) {
            const notifyKey = `${mlScopeKey}|${wibDayKey(now)}`;
            if (!maxLossNotifiedRef.current.has(notifyKey)) {
              maxLossNotifiedRef.current.add(notifyKey);
              const msg = `Maksimal Loss harian tercapai (${formatMoney(mlEval.dailyPnl, { signed: true })} dari batas -${formatMoney(mlEval.limit)}). Bot berhenti membuka posisi baru dan posisi bot ditutup. Posisi manual tidak ditutup. Reset besok 00.00 WIB.`;
              showToast(msg);
              void appendRiskLog('BOT_STOP', 'WARNING', msg);
            }
            for (const pos of mlBotPositions) {
              if (maxLossClosingRef.current.has(pos.id)) continue;
              if (!getMarketSessionStatus(pos.symbol, now).isOpen) continue;
              maxLossClosingRef.current.add(pos.id);
              const targetAcc = resolveBrokerAccount(pos.brokerAccountId || pos.accountLogin);
              void fetch('/api/exness/close', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                  sessionKey: resolveAccountSessionKey(targetAcc),
                  positionId: pos.brokerPositionId || pos.id.replace(/^broker-/, ''),
                  symbol: pos.symbol,
                }),
              }).catch(() => {
                maxLossClosingRef.current.delete(pos.id);
              });
            }
            continue;
          }
        }
      }

      // 1) Check PER-ACCOUNT GLOBAL Daily Target strictly for THIS bot's trading account
      const botScopeKey =
        botMode === 'exness_bridge' && targetAccount ? targetAccount.id : 'demo';
      const botAccountGlobalTarget = getGlobalTargetForScope(botScopeKey);
      const accountDailyRealizedForBot =
        botMode === 'exness_bridge' && targetAccount
          ? closedTrades.reduce(
              (acc, tr) =>
                tr.mode === 'exness_bridge' &&
                tr.source === 'broker' &&
                tr.closedAt >= todayStartMs &&
                (!tr.brokerAccountId || tr.brokerAccountId === targetAccount.id)
                  ? acc + tr.pnl
                  : acc,
              0
            )
          : demoDailyRealized;
      const globalTargetUsdForBot = resolveGlobalTargetUsd(botAccountGlobalTarget, targetBal);
      if (
        botAccountGlobalTarget.enabled &&
        globalTargetUsdForBot > 0 &&
        accountDailyRealizedForBot >= globalTargetUsdForBot
      ) {
        continue;
      }

      // 2) Check PER-BOT Individual Daily Target strictly against THIS bot's own realized P&L today
      const botDailyRealized = closedTrades.reduce((acc, tr) => {
        if (tr.closedAt < todayStartMs) return acc;
        if ((tr.mode || 'demo') !== botMode) return acc;
        if (
          botMode === 'exness_bridge' &&
          targetAccount &&
          tr.brokerAccountId &&
          tr.brokerAccountId !== targetAccount.id
        ) {
          return acc;
        }
        const sameBot = tr.botId === bot.id && tr.closedAt >= (bot.startedAt || 0);
        return sameBot ? acc + tr.pnl : acc;
      }, 0);

      const botProtection = evaluateSmartProtection(
        botCfg,
        now,
        symSpread,
        botMode === 'exness_bridge' ? Math.max(targetDdPct, brokerDrawdownPct) : demoDrawdownPct,
        effectiveNewsEvents,
        botDailyRealized,
        targetBal
      );
      const scannerActive =
        botCfg.botType === 'SCALPING' &&
        botCfg.scannerEnabled !== false &&
        scannerAllowedForPlan(planId);
      if (botProtection.isLocked && !scannerActive) continue;

      // GRID broker: pasang pending limit/stop SUNGGUHAN di MT5 untuk
      // tiap level anchor terkunci yang belum terpasang. Dulu level
      // hanya proyeksi client dan order market menunggu skor sinyal /
      // sentuhan yang terhalang gerbang diam (lease, candle, cooldown,
      // rate limit) — harga melewati level pun tidak ada order masuk
      // (bukti 21 Des 14.53-14.55, grid pendek 125-150 poin). Pending
      // broker diam pada harga masuknya sampai tersentuh/dibatalkan;
      // level yang sudah terlewati harga masuk market sekali.
      if (botCfg.botType === 'GRID' && botMode === 'exness_bridge' && targetAccount) {
        const cycle = cycleAnchorByBotRef.current[bot.id];
        if (cycle?.anchor) {
          const proj = computeProjectedGridLevels(
            botCfg,
            symMid,
            [],
            botPositions,
            cycle.anchor,
            cycle.step
          );
          const plan = planGridPendingPlacements({
            levels: proj.levels,
            existingPending: botPendingOrders.map((o) => ({
              side: o.side,
              openPrice: o.openPrice,
            })),
            openPositions: botPositions.map((pos) => ({
              side: pos.side,
              gridLevel: pos.gridLevel,
            })),
            maxOrders: maxGridOpenOrders(botCfg),
            bid: symBid,
            ask: symAsk,
            priceTolerance: Math.max(botMeta.pointSize * 2, symMid * 0.0002),
            direction: botCfg.direction,
          });
          for (const item of plan) {
            const lvl = proj.levels.find(
              (l) => l.level === item.level && l.side === item.side
            );
            const attemptKey = `${bot.id}|${cycle.anchor}|${item.side}|${item.level}|${item.price}`;
            const lastAttempt = pendingPlacementAttemptRef.current[attemptKey] || 0;
            if (now - lastAttempt < 30_000) continue;
            pendingPlacementAttemptRef.current[attemptKey] = now;
            if (item.kind === 'market') {
              const entry = item.side === 'BUY' ? symAsk : symBid;
              const stops = computeOrderStops(botCfg, item.side, entry, item.lot);
              void submitBrokerOrder(bot, targetAccount, {
                symbol: botCfg.symbol,
                side: item.side,
                lot: item.lot,
                price: entry,
                takeProfit: stops.takeProfit,
                stopLoss: stops.stopLoss,
                gridLevel: item.level,
                riskState: botProtection,
                logMessage: `${botSerialLabel(bot.id, bot.serial)} ${botCfg.symbol} ${item.side} level ${item.level}: harga melewati level terkunci ${item.price}, masuk market.`,
              });
            } else {
              void submitBrokerOrder(bot, targetAccount, {
                symbol: botCfg.symbol,
                side: item.side,
                lot: item.lot,
                price: item.price,
                takeProfit: lvl?.takeProfitPrice || 0,
                stopLoss: lvl?.stopLossPrice || 0,
                gridLevel: item.level,
                riskState: botProtection,
                orderKind: item.kind,
                limitPrice: item.price,
                logMessage: `${botSerialLabel(bot.id, bot.serial)} ${botCfg.symbol} pending ${item.side} ${item.kind.toUpperCase()} level ${item.level} dipasang di ${item.price} (anchor terkunci ${cycle.anchor}).`,
              });
            }
          }
          // Pending broker yang menangani sentuhan level; jalur market
          // berbasis sinyal di bawah tidak jalan untuk GRID broker
          // supaya tidak dobel dengan pending yang terpasang.
          continue;
        }
      }

      const botTf = resolveBotTimeframe(botCfg);
      const generalBotCandles =
        candlesBySymbolRef.current[`${botCfg.symbol}|${botTf}`] ||
        (botCfg.symbol === config.symbol && botTf === timeframe ? candles : []);
      const baseSymCandles =
        botMode === 'exness_bridge'
          ? brokerEntry && brokerEntry.candles.length >= 30
            ? brokerEntry.candles
            : generalBotCandles.length > 0 && q
              ? generalBotCandles.map((c) => {
                  const offset = q.mid - generalBotCandles[generalBotCandles.length - 1].close;
                  return {
                    ...c,
                    open: c.open + offset,
                    high: c.high + offset,
                    low: c.low + offset,
                    close: c.close + offset,
                  };
                })
              : []
          : generalBotCandles;
      if (baseSymCandles.length < 30) continue;

      const lastC = baseSymCandles[baseSymCandles.length - 1];
      const liveCandles: Candle[] = [
        ...baseSymCandles.slice(0, -1),
        {
          ...lastC,
          close: symMid,
          high: Math.max(lastC.high, symMid),
          low: Math.min(lastC.low, symMid),
        },
      ];


      if (botCfg.botType === 'SCALPING' && targetAccount) {
        const preset = scalpingPreset(botCfg.scalpingStrategyId);
        // GRID Micro Real level lanjutan: lot sama, SL/TP basket sama
        // dengan level awal, batas 4 level/eksposur, jeda + time-stop.
        // Scanner hanya menilai entry awal siklus.
        if (preset.id === 'GRID_MICRO' && botPositions.length > 0) {
          const own = [...botPositions].sort((a, b) => a.openedAt - b.openedAt);
          const first = own[0];
          const last = own[own.length - 1];
          const mark = first.side === 'BUY' ? symAsk : symBid;
          const stepDistance =
            (Math.abs(first.entryPrice - first.stopLoss) * GRID_MICRO_STEP_ATR_MULT) /
            GRID_MICRO_SL_ATR_MULT;
          const add = shouldAddGridMicroLevel({
            side: first.side,
            openLevels: own.length + botPendingOrders.length,
            lastEntryPrice: last.entryPrice,
            currentPrice: mark,
            stepDistance,
            lastOrderAtMs: lastOrderTimeByBotRef.current[bot.id] || last.openedAt,
            cycleOpenedAtMs: first.openedAt,
            nowMs: now,
          });
          const guardLevel = evaluateScalpingGuardrails({
            strategyId: preset.id,
            nowMs: now,
            openPositionsForBot: own.length + botPendingOrders.length,
            tradesTodayForBot: 0,
            dailyPnlUsd: botDailyRealized,
            balanceUsd: targetBal,
            maxDailyDrawdownPct: botCfg.maxDailyDrawdownPct,
            spreadPoints: symSpread,
            maxSpreadPoints: botCfg.maxSpreadPoints,
          });
          if (add.allowed && guardLevel.allowed && !botProtection.isLocked) {
            lastOrderTimeByBotRef.current[bot.id] = Date.now();
            void submitBrokerOrder(bot, targetAccount, {
              symbol: botCfg.symbol,
              side: first.side,
              lot: botCfg.baseVolumeLot,
              price: mark,
              takeProfit: first.takeProfit,
              stopLoss: first.stopLoss,
              gridLevel: own.length + 1,
              riskState: botProtection,
              logMessage: `${preset.name} ${botCfg.symbol} ${first.side} level ${own.length + 1}/4 lot sama (tanpa martingale), SL/TP basket sama.`,
            });
          }
          continue;
        }
        const signal = latestScalpingSignal(preset.id, liveCandles, botCfg.entryFilter);
        if (!signal) continue;
        if (lastScalpingSignalBarRef.current[bot.id] === signal.barTime) continue;
        const botClosed = closedTrades
          .filter((tr) => tr.botId === bot.id && tr.mode === 'exness_bridge')
          .sort((a, b) => b.closedAt - a.closedAt);
        const closedToday = botClosed.filter((tr) => tr.closedAt >= todayStartMs);
        let consecutiveLosses = 0;
        for (const tr of botClosed) {
          if (tr.pnl < 0) consecutiveLosses += 1;
          else break;
        }
        const lastLoss = botClosed.find((tr) => tr.pnl < 0);
        const guard = evaluateScalpingGuardrails({
          strategyId: preset.id,
          nowMs: now,
          openPositionsForBot: botPositions.length + botPendingOrders.length,
          tradesTodayForBot:
            closedToday.length + botPositions.length + botPendingOrders.length,
          dailyPnlUsd: botDailyRealized,
          balanceUsd: targetBal,
          maxDailyDrawdownPct: botCfg.maxDailyDrawdownPct,
          lastLossAtMs: lastLoss?.closedAt,
          consecutiveLosses,
          spreadPoints: symSpread,
          maxSpreadPoints: botCfg.maxSpreadPoints,
          entryFilter: botCfg.entryFilter,
        });
        const softGuardOnly = guard.reasons.every(
          (r) =>
            r.startsWith('Spread') ||
            r.startsWith('Di luar sesi') ||
            r.startsWith('Batas rugi harian')
        );
        lastScalpingSignalBarRef.current[bot.id] = signal.barTime;
        if (!guard.allowed && (!scannerActive || !softGuardOnly)) continue;
        const entryPrice = signal.side === 'BUY' ? symAsk : symBid;
        const stopLoss =
          signal.side === 'BUY'
            ? entryPrice - signal.stopLossDistance
            : entryPrice + signal.stopLossDistance;
        const takeProfit =
          signal.side === 'BUY'
            ? entryPrice + signal.takeProfitDistance
            : entryPrice - signal.takeProfitDistance;
        const lot = botCfg.baseVolumeLot;
        const riskUsd = pointsToAccountMoney(
          botCfg.symbol,
          signal.stopLossDistance / botMeta.pointSize,
          lot
        );
        const submitScalping = (scannerEntryId?: string) => {
          lastOrderTimeByBotRef.current[bot.id] = Date.now();
          void submitBrokerOrder(bot, targetAccount, {
            symbol: botCfg.symbol,
            side: signal.side,
            lot,
            price: entryPrice,
            takeProfit,
            stopLoss,
            gridLevel: 1,
            riskState: botProtection,
            logMessage: `${preset.name} ${botCfg.symbol} ${signal.side}: ${signal.reason}`,
            onExecuted: (positionId) => {
              if (!scannerEntryId) return;
              setRealScannerJournal((prev) =>
                prev.map((e) => (e.id === scannerEntryId ? { ...e, positionId } : e))
              );
            },
          });
        };
        if (!scannerActive) {
          if (!botProtection.isLocked && guard.allowed) submitScalping();
          continue;
        }

        const snapshot = liveCandles.slice(-80);
        const snapshotStart = liveCandles.length - snapshot.length;
        const fullAnnotation = buildChartAnnotation(preset.id, liveCandles);
        const annotation: ScannerJournalEntry['annotation'] = {
          ...fullAnnotation,
          trendline: fullAnnotation.trendline
            ? {
                ...fullAnnotation.trendline,
                x1: Math.max(0, fullAnnotation.trendline.x1 - snapshotStart),
                x2: Math.max(0, fullAnnotation.trendline.x2 - snapshotStart),
              }
            : null,
          pattern: fullAnnotation.pattern
            ? {
                ...fullAnnotation.pattern,
                points: fullAnnotation.pattern.points
                  .map((pt) => ({ x: pt.x - snapshotStart, y: pt.y }))
                  .filter((pt) => pt.x >= 0),
              }
            : null,
          indicatorSeries: fullAnnotation.indicatorSeries.map((series) => ({
            ...series,
            values: series.values.slice(snapshotStart),
          })),
        };
        if (annotation.pattern && annotation.pattern.points.length < 2) {
          annotation.pattern = null;
        }
        const mode = normalizeScannerMode(botCfg.scannerMode);
        let entry: ScannerJournalEntry;
        try {
          const higherTf: Timeframe =
            botTf === 'M1' || botTf === 'M5' ? 'M15' : botTf === 'M15' ? 'H1' : 'H4';
          const higherCandles =
            candlesBySymbolRef.current[`${botCfg.symbol}|${higherTf}`] || [];
          const result = evaluateScanner({
            strategyId: preset.id,
            symbol: botCfg.symbol,
            side: signal.side,
            candles: liveCandles,
            higherCandles: higherCandles.length >= 55 ? higherCandles : undefined,
            spreadPoints: symSpread,
            maxSpreadPoints: botCfg.maxSpreadPoints,
            newsEvents: effectiveNewsEvents,
            nowMs: now,
            otherPositions: brokerPositions
              .filter((pos) => pos.botId !== bot.id)
              .map((pos) => ({ symbol: pos.symbol, side: pos.side })),
            dailyPnlUsd: botDailyRealized,
            balanceUsd: targetBal,
            maxDailyDrawdownPct: botCfg.maxDailyDrawdownPct,
            riskUsd,
          });
          const status: ScannerJournalEntry['status'] =
            mode === 'APPROVAL' && !botProtection.isLocked && guard.allowed
              ? 'PENDING_APPROVAL'
              : result.passed && !botProtection.isLocked && guard.allowed
                ? 'PASSED'
                : 'HELD';
          entry = {
            id: `scan-${now}-${bot.id}-${signal.barTime}`,
            botId: bot.id,
            botName: resolveDisplayBotName(botCfg, { executionMode: bot.executionMode }),
            strategyId: preset.id,
            strategyName: preset.name,
            symbol: botCfg.symbol,
            timeframe: botTf,
            side: signal.side,
            mode,
            status,
            score: result.score,
            checks: result.checks,
            reasons: [
              signal.reason,
              ...result.reasons,
              ...guard.reasons,
              ...(botProtection.isLocked
                ? [`Pengaman bot aktif (${botProtection.reasonCode}${botProtection.activeEventTitle ? `: ${botProtection.activeEventTitle}` : ''}), sinyal ditahan.`]
                : []),
            ],
            entryPrice,
            stopLoss,
            takeProfit,
            lot,
            riskUsd: Number(riskUsd.toFixed(2)),
            executionMode: 'exness_bridge',
            signalBarTime: signal.barTime,
            createdAt: now,
            ...(status === 'PENDING_APPROVAL' ? { expiresAt: now + 45_000 } : {}),
            candles: snapshot,
            annotation,
          };
        } catch (err) {
          entry = {
            id: `scan-${now}-${bot.id}-${signal.barTime}`,
            botId: bot.id,
            botName: resolveDisplayBotName(botCfg, { executionMode: bot.executionMode }),
            strategyId: preset.id,
            strategyName: preset.name,
            symbol: botCfg.symbol,
            timeframe: botTf,
            side: signal.side,
            mode,
            status: 'ERROR',
            score: 0,
            checks: [
              {
                key: 'RISK_LIMIT',
                label: 'Scanner',
                status: 'FAIL',
                detail: 'Scanner gagal menilai sinyal, posisi tidak dibuka (fail-safe).',
                points: 0,
                maxPoints: 100,
              },
            ],
            reasons: [
              signal.reason,
              `Scanner error: ${err instanceof Error ? err.message : String(err)}`,
            ],
            entryPrice,
            stopLoss,
            takeProfit,
            lot,
            riskUsd: Number(riskUsd.toFixed(2)),
            executionMode: 'exness_bridge',
            signalBarTime: signal.barTime,
            createdAt: now,
            candles: snapshot,
            annotation,
          };
        }
        setRealScannerJournal((prev) =>
          [entry, ...prev.filter((e) => e.id !== entry.id)].slice(0, 100)
        );
        setScannerAiText('');
        setScannerPopupEntry(entry);
        // Snapshot + alasan ke grup WA pelanggan lewat server
        // (paket Pro diverifikasi ulang server, satu pesan gambar).
        void (async () => {
          try {
            const token =
              firebaseTokenRef.current ||
              (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '');
            if (!token) throw new Error('Login diperlukan untuk notifikasi scanner.');
            const res = await fetch('/api/wa-notifications/scanner-event', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              // Identitas akun broker ikut dikirim agar server bisa
              // memverifikasi scan akun demo Exness admin untuk
              // saluran WhatsApp (klaim klien saja tidak cukup).
              body: JSON.stringify({
                entry,
                brokerAccountId: targetAccount.id,
                brokerAccountLogin: targetAccount.accountLogin,
              }),
            });
            const data = await res.json().catch(() => ({}));
            const waStatus = (data?.waStatus || 'FAILED') as ScannerJournalEntry['waStatus'];
            setRealScannerJournal((prev) =>
              prev.map((e) =>
                e.id === entry.id ? { ...e, waStatus, waError: data?.error } : e
              )
            );
            setScannerPopupEntry((prev) =>
              prev?.id === entry.id ? { ...prev, waStatus, waError: data?.error } : prev
            );
          } catch (err) {
            const message = err instanceof Error ? err.message : 'Notifikasi scanner gagal.';
            setRealScannerJournal((prev) =>
              prev.map((e) =>
                e.id === entry.id ? { ...e, waStatus: 'FAILED' as const, waError: message } : e
              )
            );
          }
        })();
        if (entry.status === 'PENDING_APPROVAL') {
          pendingRealScannerRef.current[entry.id] = {
            expiresAt: entry.expiresAt || now + 45_000,
            approve: () => submitScalping(entry.id),
          };
        } else if (
          entry.status === 'PASSED' ||
          (mode === 'INFO' && entry.status !== 'ERROR' && !botProtection.isLocked && guard.allowed)
        ) {
          submitScalping(entry.id);
        }
        continue;
      }

      if (botCfg.botType === 'CUSTOM') {
        const rule = botCfg.customRule || DEFAULT_CUSTOM_RULE;
        const customState = getLatestCustomIndicatorState(liveCandles, rule, botMeta.decimals);
        const maxPos = Math.max(1, Math.min(5, rule.maxPositions || 1));
        const lastOrderAt = lastOrderTimeByBotRef.current[bot.id] || 0;

        if (
          customState.signal &&
          customState.confirmedBarTime > 0 &&
          botPositions.length < maxPos &&
          lastCustomSignalBarRef.current[bot.id] !== customState.confirmedBarTime &&
          now - lastOrderAt >= CUSTOM_COOLDOWN_MS
        ) {
          lastCustomSignalBarRef.current[bot.id] = customState.confirmedBarTime;
          lastOrderTimeByBotRef.current[bot.id] = now;
          const entry = customState.signal === 'BUY' ? symAsk : symBid;
          const nextLevel = botPositions.length + 1;
          const { takeProfit, stopLoss } = computeOrderStops(
            botCfg,
            customState.signal,
            entry,
            botCfg.baseVolumeLot
          );

          if (botMode === 'exness_bridge' && targetAccount) {
            void submitBrokerOrder(bot, targetAccount, {
              symbol: botCfg.symbol,
              side: customState.signal,
              lot: botCfg.baseVolumeLot,
              price: entry,
              takeProfit,
              stopLoss,
              gridLevel: nextLevel,
              riskState: botProtection,
            });
          }
        }
        continue;
      }

      // GRID BOT: Wait for genuine multi-factor market setup before starting any new cycle.
      // Entry pertama siklus bot ini hanya bila posisi+pending BOT INI
      // kosong; bot lain di simbol sama tidak menghalangi.
      if (scopePositions.length === 0 && botPendingOrders.length === 0) {
        const lastCloseAt = lastCycleCloseTimeByBotRef.current[bot.id] || 0;
        if (now - lastCloseAt < CYCLE_COOLDOWN_MS) {
          continue;
        }

        const analysis = analyzeMarketForEntry(botCfg, liveCandles, symMid);
        // Entry pertama juga terpicu saat harga menyentuh level grid
        // terkunci — grid tidak boleh menunggu skor sinyal selamanya
        // sementara levelnya diam di depan harga.
        const cycle = cycleAnchorByBotRef.current[bot.id];
        const firstProjection = computeProjectedGridLevels(
          botCfg,
          symMid,
          liveCandles,
          [],
          cycle?.anchor,
          cycle?.step
        );
        const touchedLevel = firstProjection.levels
          .filter((lvl) => lvl.level === 1)
          .find(
            (lvl) =>
              (lvl.side === 'BUY' && symAsk <= lvl.price) ||
              (lvl.side === 'SELL' && symBid >= lvl.price)
          );
        const entrySignal = analysis.signal || touchedLevel?.side || null;
        if (!entrySignal) {
          continue;
        }

        const entry = entrySignal === 'BUY' ? symAsk : symBid;
        // Anchor tidak digeser di entry pertama: recentering hanya
        // lewat aturan batas luar + 1 langkah tanpa posisi/pending
        // di atas, supaya level pending tidak trailing.
        lastOrderTimeByBotRef.current[bot.id] = now;
        const { takeProfit, stopLoss } = computeOrderStops(
          botCfg,
          entrySignal,
          entry,
          botCfg.orderPerLevelLot
        );
        const entryReason = `${botCfg.symbol} ${entrySignal} (${analysis.score}%) — ${
          language === 'id' ? analysis.reasonId : analysis.reasonEn
        }`;

        if (botMode === 'exness_bridge' && targetAccount) {
          void submitBrokerOrder(bot, targetAccount, {
            symbol: botCfg.symbol,
            side: entrySignal,
            lot: botCfg.orderPerLevelLot,
            price: entry,
            takeProfit,
            stopLoss,
            gridLevel: 1,
            riskState: botProtection,
            logMessage: entryReason,
          });
        }
        continue;
      }

      if (scopePositions.length === 0) continue;
      // Subsequent Grid levels: enforce cooldown, volatility check, locked cycle anchor, and minimum price spacing
      const lastOrderAt = lastOrderTimeByBotRef.current[bot.id] || 0;
      if (now - lastOrderAt < GRID_LEVEL_COOLDOWN_MS) {
        continue;
      }

      const cycleAnalysis = analyzeMarketForEntry(botCfg, liveCandles, symMid);
      if (cycleAnalysis.regime === 'HIGH_VOLATILITY') {
        continue;
      }

      const botProjection = computeProjectedGridLevels(
        botCfg,
        symMid,
        liveCandles,
        botPositions,
        cycleAnchorByBotRef.current[bot.id]?.anchor,
        cycleAnchorByBotRef.current[bot.id]?.step
      );

      for (const lvl of botProjection.levels) {
        if (lvl.status === 'FILLED') continue;
        const triggered =
          (lvl.side === 'BUY' && symAsk <= lvl.price) ||
          (lvl.side === 'SELL' && symBid >= lvl.price);
        if (!triggered) continue;

        const entry = lvl.side === 'BUY' ? symAsk : symBid;
        const tooCloseToExisting = botPositions.some(
          (p) =>
            p.side === lvl.side &&
            Math.abs(p.entryPrice - entry) < botProjection.effectiveStepPrice * 0.8
        );
        if (tooCloseToExisting) continue;

        lastOrderTimeByBotRef.current[bot.id] = now;
        const { takeProfit, stopLoss } = computeOrderStops(botCfg, lvl.side, entry, lvl.lot);

        if (botMode === 'exness_bridge' && targetAccount) {
          void submitBrokerOrder(bot, targetAccount, {
            symbol: botCfg.symbol,
            side: lvl.side,
            lot: lvl.lot,
            price: entry,
            takeProfit,
            stopLoss,
            gridLevel: lvl.level,
            riskState: botProtection,
          });
        }
        break;
      }
    }

  }, [
    brokerBalance,
    brokerFloatingPnl,
    brokerPositions,
    brokerPendingOrders,
    candles,
    closedTrades,
    config.symbol,
    currentMid,
    demoBalance,
    demoFloatingPnl,
    demoOpenPositions,
    effectiveNewsEvents,
    isAccountUnlockedForReal,
    language,
    planId,
    quotes,
    brokerMarket,
    resolveAccountSessionKey,
    resolveBrokerAccount,
    runningBots,
    showToast,
    executorBlockedScopes,
  ]);

  const activeQuota = PLAN_QUOTAS[planId];
  // Batas akun per paket: Basic 2 (1 demo + 1 real), Advanced 3
  // (1 demo + 2 real), Pro 4 (1 demo + 3 real). Trial dihitung demo.
  const traderAccountsUsed = brokerAccounts.length;
  const activeBotsUsed = runningBots.length;

  const handleVerifyReferral = useCallback(
    async (exnessEmailInput: string, accountLoginInput: string, serverNameInput: string) => {
      if (!auth.currentUser) {
        showToast(t(language, 'loginPromptBody'));
        return;
      }
      setReferralChecking(true);
      setExnessError(null);
      try {
        const idToken = await auth.currentUser.getIdToken();
        firebaseTokenRef.current = idToken;
        const cleanEmail = exnessEmailInput.trim().toLowerCase();
        const cleanLogin = accountLoginInput.trim().replace(/^#/, '');
        const isAdditionalTarget = isAdditionalBrokerAccount(cleanLogin);

        const res = await fetch('/api/exness/verify-referral', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            exnessEmail: cleanEmail,
            accountLogin: cleanLogin,
            isAdditionalAccount: isAdditionalTarget,
            sessionKey: sessionKeyRef.current,
          }),
        });

        const data = await safeParseJson<ServerReferralCheckResponse & { error?: string }>(res);
        if (data && res.ok && !isAdditionalTarget) {
          setServerReferralCheck(data);
        }

        if (
          data?.status === 'APPROVED' ||
          (!isAdditionalTarget && data?.status === 'AUTO_VERIFIED')
        ) {
          setBrokerAccounts((prev) => {
            if (prev.length === 0) return prev;
            const next = prev.map((acc) =>
              (!cleanLogin || acc.accountLogin === cleanLogin || acc.id === activeBrokerId)
                ? {
                    ...acc,
                    exnessEmail: cleanEmail,
                    accountLogin: cleanLogin || acc.accountLogin,
                    partnerRegistered: true,
                    firstDeposit100Confirmed: true,
                  }
                : acc
            );
            if (user) {
              saveNonSecretBrokerAccountsCache(user.uid, next);
            }
            return next;
          });
          showToast(
            data.status === 'AUTO_VERIFIED'
              ? t(language, 'referralStatusAuto')
              : t(language, 'referralStatusApproved')
          );
          return;
        }

        await submitReferralVerificationRequest({
          exnessEmail: cleanEmail,
          accountLogin: cleanLogin,
          serverName: serverNameInput || brokerProfile.serverName || 'Exness-MT5Real10',
          isAdditionalAccount: isAdditionalTarget,
          partnerNote: data?.partnerNote || '',
        });

        setBrokerAccounts((prev) => {
          if (prev.length === 0) return prev;
          const next = prev.map((acc) =>
            (!cleanLogin || acc.accountLogin === cleanLogin || acc.id === activeBrokerId)
              ? {
                  ...acc,
                  exnessEmail: cleanEmail,
                  accountLogin: cleanLogin || acc.accountLogin,
                }
              : acc
          );
          if (user) {
            saveNonSecretBrokerAccountsCache(user.uid, next);
          }
          return next;
        });

        showToast(
          isAdditionalTarget
            ? t(language, 'additionalAccountAdminNote')
            : data?.partnerNote
              ? `${t(language, 'referralStatusPending')} — ${data.partnerNote}`
              : t(language, 'referralStatusPending')
        );
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Verification error';
        setExnessError(msg);
        showToast(msg);
      } finally {
        setReferralChecking(false);
      }
    },
    [
      activeBrokerId,
      brokerProfile.serverName,
      isAdditionalBrokerAccount,
      language,
      saveNonSecretBrokerAccountsCache,
      showToast,
      user,
    ]
  );

  const syncUserProfile = useCallback(
    (overrides?: {
      theme?: ThemeMode;
      language?: Language;
      activeMode?: ExecutionMode;
      planId?: PlanId;
      billingCycle?: BillingCycle;
      aiAgentUsedCount?: number;
      aiUsageDate?: string;
      demoBalance?: number;
      subscriptionExpiresAtMs?: number;
      firstLiveConnectedAtMs?: number;
      basicPromoUsedAtMs?: number;
      basicRegularPaidAtMs?: number;
    }) => {
      if (!user) return;
      const nextExpiresAt = overrides?.subscriptionExpiresAtMs ?? subscriptionExpiresAtMs;
      const nextFirstLive = overrides?.firstLiveConnectedAtMs ?? firstLiveConnectedAtMs;
      const nextBasicPromoUsed = overrides?.basicPromoUsedAtMs ?? basicPromoUsedAtMs;
      const nextBasicRegularPaid = overrides?.basicRegularPaidAtMs ?? basicRegularPaidAtMs;
      const nextMode = overrides?.activeMode ?? activeMode;
      void upsertUserProfile({
        uid: user.uid,
        displayName: user.displayName || 'Trader',
        theme: overrides?.theme ?? theme,
        language: overrides?.language ?? language,
        activeMode: nextMode,
        demoBalance: overrides?.demoBalance ?? demoBalance,
        planId: overrides?.planId ?? planId,
        billingCycle: overrides?.billingCycle ?? billingCycle,
        aiAgentUsedCount: overrides?.aiAgentUsedCount ?? aiAgentUsedCount,
        aiUsageDate: overrides?.aiUsageDate ?? aiUsageDate,
        ...(typeof nextExpiresAt === 'number' && nextExpiresAt > 0
          ? { subscriptionExpiresAtMs: nextExpiresAt }
          : {}),
        ...(typeof nextFirstLive === 'number' && nextFirstLive > 0
          ? { firstLiveConnectedAtMs: nextFirstLive }
          : {}),
        ...(typeof nextBasicPromoUsed === 'number' && nextBasicPromoUsed > 0
          ? { basicPromoUsedAtMs: nextBasicPromoUsed }
          : {}),
        ...(typeof nextBasicRegularPaid === 'number' && nextBasicRegularPaid > 0
          ? { basicRegularPaidAtMs: nextBasicRegularPaid }
          : {}),
      });
    },
    [
      activeMode,
      aiAgentUsedCount,
      aiUsageDate,
      basicPromoUsedAtMs,
      basicRegularPaidAtMs,
      billingCycle,
      demoBalance,
      firstLiveConnectedAtMs,
      language,
      planId,
      subscriptionExpiresAtMs,
      theme,
      user,
    ]
  );

  const handleSelectActiveBrokerAccount = useCallback(
    (accountId: string) => {
      setActiveBrokerId(accountId);
      if (user) {
        saveNonSecretBrokerAccountsCache(user.uid, brokerAccounts, accountId);
      }
    },
    [brokerAccounts, saveNonSecretBrokerAccountsCache, user]
  );

  const applyExecutionMode = useCallback(
    (mode: ExecutionMode, brokerAccountId?: string) => {
      if (mode === 'exness_bridge') {
        const targetAcc = resolveBrokerAccount(brokerAccountId);
        if (targetAcc) {
          setActiveBrokerId(targetAcc.id);
          if (user) {
            localStorage.setItem(`miratrade_active_broker_${user.uid}`, targetAcc.id);
          }
        }
      }
      setActiveMode(mode);
      setDraftExecutionMode(mode);
      if (user) {
        // Mode terakhir dipertahankan setelah muat ulang (keputusan
        // 21 Des 2026): switch Real/Trial tidak jatuh lagi ke Demo.
        localStorage.setItem(`miratrade_active_mode_${user.uid}`, mode);
        syncUserProfile({ activeMode: mode });
      }
    },
    [resolveBrokerAccount, syncUserProfile, user]
  );

  // Switch Demo | Real: ke Demo langsung, ke Real selalu konfirmasi
  // peringatan uang asli dulu (kecuali sudah di Real, mis. ganti akun).
  const handleSelectExecutionMode = useCallback(
    (mode: ExecutionMode, brokerAccountId?: string) => {
      if (mode === 'exness_bridge' && activeMode !== 'exness_bridge') {
        setPendingRealSwitch({ brokerAccountId });
        return;
      }
      applyExecutionMode(mode, brokerAccountId);
    },
    [activeMode, applyExecutionMode]
  );

  const planValidity = useMemo(
    () =>
      evaluatePlanValidity({
        planId,
        billingCycle,
        firstLiveConnectedAtMs,
        subscriptionExpiresAtMs,
        language,
      }),
    [billingCycle, firstLiveConnectedAtMs, language, planId, subscriptionExpiresAtMs]
  );

  // Handlers
  const handleOpenBotCreator = () => {
    if (activeBotsUsed >= activeQuota.maxActiveBots) {
      showToast(t(language, 'limitReachedBots'));
      setActiveTab('plans');
      return;
    }
    const defaultTargetAcc =
      brokerAccounts.find((a) => a.id === activeBrokerId && a.connected && isAccountUnlockedForReal(a)) ||
      brokerAccounts.find((a) => a.connected && isAccountUnlockedForReal(a)) ||
      // Akun sedang dipulihkan/offline sesaat setelah muat ulang:
      // konteks formulir tetap mengikuti switch Real/Trial dan akun
      // terpilih, bukan jatuh ke Demo.
      brokerAccounts.find((a) => a.id === activeBrokerId) ||
      brokerAccounts[0];
    const canDefaultExness = activeMode === 'exness_bridge' && Boolean(defaultTargetAcc);
    setDraftExecutionMode(canDefaultExness ? 'exness_bridge' : 'demo');
    setDraftBrokerAccountId(defaultTargetAcc?.id || activeBrokerId || brokerAccounts[0]?.id || '');
    setExpandedBotId(null);
    setShowBotCreator(true);
  };

  const launchBot = (cfg: BotConfig, requestedMode: ExecutionMode) => {
    // Konteks mode mengikuti switch Demo|Real aktif dan jenis akun
    // terpilih: akun broker (Trial/Real) yang terpilih di formulir
    // saat switch Real aktif selalu mode exness_bridge, walau draft
    // sempat tertinggal Demo sesudah muat ulang.
    const draftAcc = resolveBrokerAccount(draftBrokerAccountId);
    const mode: ExecutionMode =
      requestedMode === 'exness_bridge' ||
      (activeMode === 'exness_bridge' && draftAcc)
        ? 'exness_bridge'
        : 'demo';
    const targetAcc =
      mode === 'exness_bridge' ? draftAcc : undefined;
    if (
      mode === 'exness_bridge' &&
      (!targetAcc || !targetAcc.connected || !isAccountUnlockedForReal(targetAcc))
    ) {
      showToast(t(language, 'mustVerifyReferralError'));
      setActiveTab('exness');
      return;
    }
    if (!activeQuota.canCreateGridBot) {
      showToast(t(language, 'limitReachedGrid'));
      setActiveTab('plans');
      return;
    }
    if (activeBotsUsed >= activeQuota.maxActiveBots) {
      showToast(t(language, 'limitReachedBots'));
      setActiveTab('plans');
      return;
    }
    // Keputusan pengguna 21 Des 2026: boleh banyak bot aktif di akun+
    // simbol yang sama, masing-masing seri sendiri, atribusi dan batas
    // order per bot. Aktivasi bot tambahan tidak diblokir, tetapi
    // peringatan risiko gabungan ditampilkan jujur: total lot terbesar
    // dan perkiraan kerugian maksimum semua bot di simbol itu.
    if (mode === 'exness_bridge' && targetAcc) {
      const sameScope = activeBots.filter(
        (b) =>
          b.running &&
          b.executionMode === 'exness_bridge' &&
          (b.brokerAccountId || targetAcc.id) === targetAcc.id &&
          b.config.symbol === cfg.symbol
      );
      if (sameScope.length > 0) {
        const botRisk = (c: BotConfig) => {
          const perOrderLot = c.botType === 'GRID' ? c.orderPerLevelLot : c.baseVolumeLot;
          const orders = c.botType === 'GRID' ? 2 * Math.max(1, c.gridLevels || 1) : c.botType === 'SCALPING' ? 1 : c.customRule?.maxPositions ?? 1;
          return {
            maxLot: perOrderLot * orders,
            maxLoss: c.stopLossPoints > 0
              ? pointsToAccountMoney(c.symbol, c.stopLossPoints, perOrderLot) * orders
              : null,
          };
        };
        const risks = [...sameScope.map((b) => botRisk(b.config)), botRisk(cfg)];
        const totalLot = risks.reduce((sum, r) => sum + r.maxLot, 0);
        const totalLoss = risks.some((r) => r.maxLoss === null)
          ? null
          : risks.reduce((sum, r) => sum + (r.maxLoss || 0), 0);
        const names = sameScope.map((b) => `"${resolveDisplayBotName(b.config, { executionMode: b.executionMode })}"`).join(', ');
        showToast(
          language === 'id'
            ? `Peringatan risiko: ${sameScope.length} bot lain (${names}) sudah jalan di akun dan simbol yang sama (${cfg.symbol}). Bot baru tetap diaktifkan dengan seri sendiri. Gabungan ${sameScope.length + 1} bot: lot terbesar yang bisa terbuka ${Number(totalLot.toFixed(2))} lot${totalLoss !== null ? `, perkiraan kerugian maksimum sekitar ${formatUsdInAccountMoney(totalLoss)} bila semua kena batas rugi` : ', ada bot tanpa batas rugi per order jadi kerugian maksimum tidak terbatas oleh SL order'}.`
            : `Risk warning: ${sameScope.length} other bot(s) (${names}) already run on the same account and symbol (${cfg.symbol}). The new bot still activates with its own serial. Combined ${sameScope.length + 1} bots: maximum open lot ${Number(totalLot.toFixed(2))}${totalLoss !== null ? `, estimated maximum loss about ${formatUsdInAccountMoney(totalLoss)} if all hit their loss limits` : ', at least one bot has no per-order loss limit so maximum loss is not capped by order SL'}.`
        );
        void appendRiskLog(
          'BOT_START',
          'WARNING',
          `${cfg.symbol}: bot tambahan diaktifkan di akun+simbol yang sama dengan ${sameScope.length} bot lain (${names}); gabungan lot maks ${Number(totalLot.toFixed(2))}${totalLoss !== null ? `, perkiraan rugi maks ${formatUsdInAccountMoney(totalLoss)}` : ', rugi maks tidak terbatas SL order'}.`
        );
      }
    }
    // Tidak ada penolakan konteks mode: aktivasi menyelaraskan switch
    // ke mode bot (setActiveMode di bawah), jadi bot kedua di akun+
    // simbol sama lolos dengan peringatan risiko gabungan di atas.
    const nextSerial = (() => {
      try {
        const used = new Set(
          Object.values(botRegistryRef.current).map((e) => e.serial)
        );
        let n = Number(localStorage.getItem('miratrade_bot_serial_counter') || 0);
        do {
          n += 1;
        } while (used.has(`BOT-${String(n).padStart(3, '0')}`));
        localStorage.setItem('miratrade_bot_serial_counter', String(n));
        return `BOT-${String(n).padStart(3, '0')}`;
      } catch {
        return undefined;
      }
    })();
    const newBot: ActiveBot = {
      id: `bot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      serial: nextSerial,
      config: {
        ...cfg,
        name: resolveDisplayBotName(cfg, { executionMode: mode }),
        id:
          cfg.id === 'default-xauusd-grid'
            ? `cfg-${cfg.symbol}-${Date.now()}`
            : cfg.id,
      },
      running: true,
      startedAt: Date.now(),
      executionMode: mode,
      ...(mode === 'exness_bridge' && targetAcc
        ? { brokerAccountId: targetAcc.id }
        : {}),
    };
    setActiveBots((prev) => [...prev, newBot]);
    // Bot dari perpustakaan strategi: catat botId ini ke strategi supaya
    // riwayat win rate-nya berlanjut dari jurnal order bot ini.
    if (cfg.strategyId && user) {
      const strategyId = cfg.strategyId;
      void (async () => {
        try {
          const key = `miratrade_custom_strategies_${user.uid}`;
          const localRaw = localStorage.getItem(key);
          const localList = localRaw ? JSON.parse(localRaw) : [];
          let list = Array.isArray(localList) ? localList : [];
          let strategy = list.find((x: { id?: string }) => x.id === strategyId);
          if (!strategy) {
            const cloud = await loadCustomStrategiesFromCloud(user.uid).catch(() => []);
            strategy = cloud.find((x) => x.id === strategyId);
            if (strategy) list = [strategy, ...list];
          }
          if (strategy && !strategy.botIds?.includes(newBot.id)) {
            const updated = {
              ...strategy,
              botIds: [...(strategy.botIds || []), newBot.id].slice(-50),
              updatedAtMs: Date.now(),
            };
            localStorage.setItem(
              key,
              JSON.stringify(list.map((x: { id?: string }) => (x.id === strategyId ? updated : x)))
            );
            await saveCustomStrategyToCloud(updated).catch(() => undefined);
          }
        } catch {
          // riwayat tetap terhitung dari strategyId pada order demo
        }
      })();
    }
    setActiveMode(mode);
    if (mode === 'exness_bridge' && targetAcc) {
      setActiveBrokerId(targetAcc.id);
    }
    if (user) {
      localStorage.setItem(`miratrade_active_mode_${user.uid}`, mode);
      if (mode === 'exness_bridge' && targetAcc) {
        localStorage.setItem(`miratrade_active_broker_${user.uid}`, targetAcc.id);
      }
      syncUserProfile({ activeMode: mode });
      if (mode === 'demo') {
        void demoCommand((token) => upsertDemoBot(token, newBot, resolveBotTimeframe(newBot.config))).catch((err) =>
          showToast(err instanceof Error ? err.message : 'Gagal memulai bot demo di server.')
        );
      } else {
        void saveActiveBotToCloud(newBot);
      }
    }
    setHasStartedFirstBot(true);
    localStorage.setItem('aurum_first_bot', '1');
    setShowBotCreator(false);
    if (activeTab === 'ea-catalog') {
      // EA sudah aktif: barulah pindah ke Robot Saya tempat bot aktif
      // tampil (setup-nya sendiri tetap di Katalog EA).
      setActiveTab('terminal');
      showToast(language === 'id' ? 'EA aktif — bot tampil di Robot Saya.' : 'EA active — the bot is in My Bots.');
    }
    setExpandedBotId(null);
    if (
      mode === 'exness_bridge' &&
      targetAcc?.connected &&
      targetAcc.connectionMethod !== 'exness_api'
    ) {
      void fetch('/api/exness/lifecycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionKey: resolveAccountSessionKey(targetAcc),
          action: 'deploy',
        }),
      });
    }
    const accLabel =
      mode === 'exness_bridge' && targetAcc
        ? `Exness #${maskAccountLogin(targetAcc.accountLogin)}`
        : 'Demo';
    const mktStatus = getMarketSessionStatus(cfg.symbol, Date.now());
    if (!mktStatus.isOpen) {
      const reopen = formatTimeUntilOpen(mktStatus.nextOpenAtMs, Date.now(), language);
      showToast(
        language === 'id'
          ? `Bot ${cfg.symbol} standby: ${mktStatus.labelId}${reopen ? ` (${reopen})` : ''}. Bot otomatis berjalan saat pasar buka.`
          : `${cfg.symbol} bot on standby: ${mktStatus.labelEn}${reopen ? ` (${reopen})` : ''}. Auto-resumes when market opens.`
      );
    }
    void appendRiskLog(
      'BOT_START',
      'INFO',
      `Bot diaktifkan: ${botAuditLabel(newBot)} [${accLabel}] (${cfg.botType === 'CUSTOM' ? formatCustomRuleSummary(cfg.customRule || DEFAULT_CUSTOM_RULE) : cfg.botType === 'SCALPING' ? `${scalpingPreset(cfg.scalpingStrategyId).name}${cfg.scannerEnabled !== false && scannerAllowedForPlan(planId) ? ' + Mira AI Scanner Pro' : ''}` : cfg.direction}, ${cfg.baseVolumeLot} lot${cfg.botType === 'GRID' ? ` / ${cfg.gridLevels} levels` : cfg.botType === 'SCALPING' ? (cfg.scalpingStrategyId === 'GRID_MICRO' ? ' / maks 4 level lot sama' : ' / maks 1 posisi') : ''})${!mktStatus.isOpen ? ' — Standby (Market Closed)' : ''}`
    );
  };

  const handleLaunchDraftBot = () => launchBot(config, draftExecutionMode);

  // Mode Pemula 1 ketuk: konfigurasi aman dari panel, selalu demo,
  // jalur aktivasi sama persis dengan bot draft biasa.
  const handleLaunchBeginnerDemo = (cfg: BotConfig) => {
    setConfig(cfg);
    setDraftExecutionMode('demo');
    launchBot(cfg, 'demo');
  };

  const applyChangeBotExecutionMode = (
    botId: string,
    nextMode: ExecutionMode,
    brokerAccountId?: string
  ) => {
    const targetAcc =
      nextMode === 'exness_bridge' ? resolveBrokerAccount(brokerAccountId) : undefined;
    if (
      nextMode === 'exness_bridge' &&
      (!targetAcc || !targetAcc.connected || !isAccountUnlockedForReal(targetAcc))
    ) {
      showToast(t(language, 'mustVerifyReferralError'));
      setActiveTab('exness');
      return;
    }
    const existingBot = activeBots.find((b) => b.id === botId);
    // Pindah ke akun Real/Trial: kata "Belajar" (khusus demo) dilepas
    // dari nama bot; seri dan atribusi tidak berubah.
    const renamedBot = existingBot
      ? {
          ...existingBot,
          config: {
            ...existingBot.config,
            name: resolveDisplayBotName(existingBot.config, { executionMode: nextMode }),
          },
        }
      : undefined;
    setActiveBots((prev) =>
      prev.map((b) => {
        if (b.id !== botId) return b;
        return {
          ...b,
          config: {
            ...b.config,
            name: resolveDisplayBotName(b.config, { executionMode: nextMode }),
          },
          executionMode: nextMode,
          ...(nextMode === 'exness_bridge' && targetAcc
            ? { brokerAccountId: targetAcc.id }
            : { brokerAccountId: undefined }),
        };
      })
    );
    if (user && existingBot) {
      if (nextMode === 'demo') {
        void demoCommand((token) =>
          upsertDemoBot(
            token,
            { ...(renamedBot || existingBot), executionMode: 'demo', brokerAccountId: undefined },
            resolveBotTimeframe(existingBot.config)
          )
        ).catch((err) =>
          showToast(err instanceof Error ? err.message : 'Gagal memindahkan bot ke demo server.')
        );
      } else {
        void demoCommand((token) => deleteDemoBot(token, botId)).catch(() => undefined);
        void saveActiveBotToCloud({
          ...(renamedBot || existingBot),
          executionMode: nextMode,
          ...(targetAcc ? { brokerAccountId: targetAcc.id } : {}),
        });
      }
    }
    applyExecutionMode(nextMode, targetAcc?.id);
    showToast(
      nextMode === 'exness_bridge' && targetAcc
        ? `${t(language, 'tradingOnLabel')}: Exness #${maskAccountLogin(targetAcc.accountLogin)}`
        : `${t(language, 'tradingOnLabel')}: ${t(language, 'accountDemoOption')}`
    );
  };

  const handleChangeBotExecutionMode = (
    botId: string,
    nextMode: ExecutionMode,
    brokerAccountId?: string
  ) => {
    if (nextMode === 'exness_bridge' && activeMode !== 'exness_bridge') {
      setPendingRealSwitch({ brokerAccountId, botId });
      return;
    }
    applyChangeBotExecutionMode(botId, nextMode, brokerAccountId);
  };

  // Hentikan = tombstone: bot tidak boleh hidup lagi dari sesi/tab lain
  // atau gabungan localStorage+cloud, dan server menolak ordernya.
  const tombstoneBots = (botIds: string[], botsMeta: ActiveBot[] = []) => {
    for (const id of botIds) botTombstonesRef.current.add(id);
    persistBotTombstones();
    void (async () => {
      try {
        const token =
          firebaseTokenRef.current ||
          (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '');
        if (!token) return;
        await fetch('/api/bots/tombstone', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            botIds,
            clientSessionId: clientSessionIdRef.current,
            bots: botsMeta.map((b) => ({
              id: b.id,
              serial: botSerialLabel(b.id, b.serial),
              name: resolveDisplayBotName(b.config, { executionMode: b.executionMode }),
              timeframe: resolveBotTimeframe(b.config),
              symbol: b.config.symbol,
            })),
          }),
        });
      } catch {
        // Tombstone lokal tetap berlaku; server dicoba lagi saat lease
        // berikutnya melaporkan bot ini masih terdaftar.
      }
    })();
  };

  // Batalkan pending broker bot yang dihentikan (manual/kill-switch):
  // server hanya menghapus pending berkomentar seri bot itu dan
  // memverifikasi hilang di broker; posisi terbuka tidak ditutup di
  // jalur ini. Hasil jujur ditampilkan apa adanya.
  const cancelBrokerPendingForBots = (bots: ActiveBot[]) => {
    const targets = bots.filter((b) => b.executionMode === 'exness_bridge');
    if (!user || targets.length === 0) return;
    void (async () => {
      try {
        const token = firebaseTokenRef.current ||
          (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '');
        if (!token) return;
        const resp = await fetch('/api/bot-pending/cancel', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({
            bots: targets.map((b) => ({
              botId: b.id,
              serial: botSerialLabel(b.id, b.serial),
              name: resolveDisplayBotName(b.config, { executionMode: b.executionMode }),
              accountLogin: resolveBrokerAccount(b.brokerAccountId)?.accountLogin || '',
              serverName: resolveBrokerAccount(b.brokerAccountId)?.serverName || '',
            })),
          }),
        });
        const data = await resp.json().catch(() => null) as
          { results?: Array<{ serial?: string; verified?: boolean; attempted?: number; status?: string }> } | null;
        const results = data?.results || [];
        const cancelled = results.reduce((n, r) => n + (r.verified ? (r.attempted || 0) : 0), 0);
        const failed = results.filter((r) => !r.verified);
        if (failed.length > 0) {
          showToast(language === 'id'
            ? `Pending belum terverifikasi hilang: ${failed.map((r) => `${r.serial || 'bot'} (${r.status || 'gagal'})`).join('; ')}`
            : `Pending not verified gone: ${failed.map((r) => `${r.serial || 'bot'} (${r.status || 'failed'})`).join('; ')}`);
        } else if (cancelled > 0) {
          showToast(language === 'id'
            ? `${cancelled} pending broker bot dibatalkan dan terverifikasi hilang.`
            : `${cancelled} bot broker pending order(s) cancelled and verified gone.`);
        }
      } catch {
        showToast(language === 'id'
          ? 'Pembatalan pending broker gagal terkirim, cek pending di MT5.'
          : 'Broker pending cancellation failed to send, check pending orders in MT5.');
      }
    })();
  };

  const handleStopBot = (botId: string) => {
    const target = activeBots.find((b) => b.id === botId);
    if (target) cancelBrokerPendingForBots([target]);
    tombstoneBots([botId], target ? [target] : []);
    const remaining = activeBots.filter((b) => b.id !== botId);
    setActiveBots(remaining);
    if (user) {
      if (target && target.executionMode !== 'exness_bridge') {
        void demoCommand((token) => deleteDemoBot(token, botId)).catch((err) =>
          showToast(err instanceof Error ? err.message : 'Gagal menghentikan bot demo di server.')
        );
      } else {
        void deleteActiveBotFromCloud(botId);
      }
    }
    if (expandedBotId === botId) setExpandedBotId(null);
    if (target?.executionMode === 'exness_bridge') {
      const targetAcc = resolveBrokerAccount(target.brokerAccountId);
      if (targetAcc && targetAcc.connected && targetAcc.connectionMethod !== 'exness_api') {
        const stillUsingAcc = remaining.some(
          (b) =>
            b.running &&
            b.executionMode === 'exness_bridge' &&
            (b.brokerAccountId ? b.brokerAccountId === targetAcc.id : targetAcc.id === activeBrokerId)
        );
        if (!stillUsingAcc) {
          void fetch('/api/exness/lifecycle', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionKey: resolveAccountSessionKey(targetAcc),
              action: 'undeploy',
            }),
          });
        }
      }
    }
    if (target) {
      void appendRiskLog(
        'BOT_STOP',
        'INFO',
        `Bot dihentikan/dihapus: ${botAuditLabel(target)}`
      );
    }
  };

  const handleUpdateActiveBotConfig = (botId: string, nextCfg: BotConfig) => {
    const targetBot = activeBots.find((b) => b.id === botId);
    const normalizedCfg: BotConfig = {
      ...nextCfg,
      name: resolveDisplayBotName(nextCfg, {
        executionMode: targetBot?.executionMode ?? activeMode,
      }),
    };
    setActiveBots((prev) =>
      prev.map((b) => (b.id === botId ? { ...b, config: normalizedCfg } : b))
    );
    if (user && targetBot) {
      if (targetBot.executionMode !== 'exness_bridge') {
        void demoCommand((token) =>
          updateDemoBotConfig(token, botId, normalizedCfg, resolveBotTimeframe(normalizedCfg))
        ).catch((err) =>
          showToast(err instanceof Error ? err.message : 'Gagal mengubah bot demo di server.')
        );
      } else {
        void saveActiveBotToCloud({ ...targetBot, config: normalizedCfg });
      }
    }
    setConfig(normalizedCfg);
  };

  // Satu simbol untuk chart utama + Scan Pasar (sinkron dua arah):
  // ketuk pair scan mengganti chart, cari simbol di chart mengganti
  // pair scan. Simbol di luar 6 pair scan tampil apa adanya di panel
  // scan dengan catatan jujur.
  const handleSelectChartSymbol = (sym: string) => {
    if (sym === config.symbol) return;
    const defaults = getDefaultPointsForSymbol(sym, quotes[sym]?.mid);
    setConfig((prev) => {
      const nextCfg: BotConfig = {
        ...prev,
        symbol: sym as BotConfig['symbol'],
        gridStepPoints: defaults.gridStepPoints,
        takeProfitPoints: defaults.takeProfitPoints,
        stopLossPoints: defaults.stopLossPoints,
        maxSpreadPoints: defaults.maxSpreadPoints,
      };
      if (isStaleOrAutoBotName(prev.name, prev, { executionMode: activeMode })) {
        nextCfg.name = buildDefaultBotName(nextCfg, { executionMode: activeMode });
      }
      return nextCfg;
    });
    const toastLot = config.botType === 'GRID' ? config.orderPerLevelLot : config.baseVolumeLot;
    const tpMoney = formatUsdInAccountMoney(
      pointsToAccountMoney(sym, defaults.takeProfitPoints, toastLot), { signed: true });
    const slMoney = formatUsdInAccountMoney(
      -pointsToAccountMoney(sym, defaults.stopLossPoints, toastLot), { signed: true });
    showToast(
      language === 'id'
        ? `Chart & Scan Pasar beralih ke ${sym} · TP ${tpMoney} (${defaults.takeProfitPoints} poin) / SL ${slMoney} (${defaults.stopLossPoints} poin)`
        : `Chart & Market Scan switched to ${sym} · TP ${tpMoney} (${defaults.takeProfitPoints} pts) / SL ${slMoney} (${defaults.stopLossPoints} pts)`
    );
  };

  // Terapkan rekomendasi deadline Scan Pasar ke bot kategori cocok
  // (satu ketuk). Tetap bisa diubah manual di kartu/formulir bot.
  const handleApplyScanDeadline = (botIds: string[], activeUntilMs: number) => {
    const targets = activeBots.filter((b) => botIds.includes(b.id));
    if (targets.length === 0) return;
    setActiveBots((prev) =>
      prev.map((b) => (botIds.includes(b.id) ? { ...b, config: { ...b.config, activeUntilMs } } : b))
    );
    if (user) {
      for (const bot of targets) {
        const nextCfg = { ...bot.config, activeUntilMs };
        if (bot.executionMode !== 'exness_bridge') {
          void demoCommand((token) =>
            updateDemoBotConfig(token, bot.id, nextCfg, resolveBotTimeframe(nextCfg))
          ).catch((err) =>
            showToast(err instanceof Error ? err.message : 'Gagal menyimpan deadline bot demo di server.')
          );
        } else {
          void saveActiveBotToCloud({ ...bot, config: nextCfg });
        }
      }
    }
    showToast(
      language === 'id'
        ? `⏰ Batas aktif ${formatWibDateTime(activeUntilMs)} diterapkan ke ${targets.length} bot. Lewat jam itu tidak entry baru; posisi terbuka tidak ditutup paksa kecuali pilihan tutup saat deadline di kartu bot.`
        : `⏰ Active-until ${formatWibDateTime(activeUntilMs)} applied to ${targets.length} bots. No new entries after that; open positions are not force-closed unless chosen on the bot card.`
    );
  };

  // Pengingat deadline 15 menit sebelum + pemberitahuan lewat deadline,
  // sekali per deadline per bot (tidak spam). Server juga mengirim
  // push/WA untuk bot real walau aplikasi tertutup.
  useEffect(() => {
    const check = () => {
      const now = Date.now();
      for (const bot of activeBots) {
        if (!bot.running || !bot.config.activeUntilMs) continue;
        const until = bot.config.activeUntilMs;
        try {
          const remindKey = `miratrade_deadline_reminded_${bot.id}_${until}`;
          if (deadlineReminderDue(bot.config, localStorage.getItem(remindKey) ? until : null, now)) {
            localStorage.setItem(remindKey, '1');
            showToast(
              language === 'id'
                ? `⏰ ${botSerialLabel(bot.id, bot.serial)} berhenti entry baru 15 menit lagi (${formatWibDateTime(until)}). Posisi terbuka ${bot.config.closeOnDeadline ? 'akan ditutup saat deadline' : 'dibiarkan, tidak ditutup paksa'}.`
                : `⏰ ${botSerialLabel(bot.id, bot.serial)} stops new entries in 15 minutes (${formatWibDateTime(until)}).`
            );
          }
          const passedKey = `miratrade_deadline_passed_${bot.id}_${until}`;
          if (botDeadlinePassed(bot.config, now) && !localStorage.getItem(passedKey)) {
            localStorage.setItem(passedKey, '1');
            showToast(
              language === 'id'
                ? `⏰ Deadline ${botSerialLabel(bot.id, bot.serial)} lewat (${formatWibDateTime(until)}): tidak entry baru. ${bot.config.closeOnDeadline ? 'Posisi bot ditutup sesuai pilihan Anda.' : 'Posisi terbuka tidak ditutup paksa.'} Ubah jam di kartu bot untuk mengaktifkan lagi.`
                : `⏰ ${botSerialLabel(bot.id, bot.serial)} deadline passed (${formatWibDateTime(until)}): no new entries.`
            );
          }
        } catch { /* storage penuh: pengingat server tetap jalan */ }
      }
    };
    check();
    const id = setInterval(check, 30_000);
    return () => clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBots, language]);

  // Sinkronkan deadline bot real ke penjaga server: order ditolak
  // server sesudah deadline, pending dibatalkan, dan pilihan tutup
  // posisi dieksekusi server walau aplikasi tertutup.
  const realBotDeadlinesKey = activeBots
    .filter((b) => b.executionMode === 'exness_bridge')
    .map((b) => `${b.id}|${b.config.activeUntilMs || 0}|${b.config.closeOnDeadline ? 1 : 0}|${resolveBrokerAccount(b.brokerAccountId)?.accountLogin || ''}|${resolveBrokerAccount(b.brokerAccountId)?.serverName || ''}`)
    .join(';');
  useEffect(() => {
    if (!user) return;
    let cancelled = false;
    const sync = async () => {
      try {
        const token = firebaseTokenRef.current ||
          (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '');
        if (!token || cancelled) return;
        const bots = activeBots
          .filter((b) => b.executionMode === 'exness_bridge')
          .map((b) => ({
            botId: b.id,
            serial: botSerialLabel(b.id, b.serial),
            name: resolveDisplayBotName(b.config, { executionMode: b.executionMode }),
            accountLogin: resolveBrokerAccount(b.brokerAccountId)?.accountLogin || '',
            serverName: resolveBrokerAccount(b.brokerAccountId)?.serverName || '',
            activeUntilMs: b.config.activeUntilMs || null,
            closeOnDeadline: Boolean(b.config.closeOnDeadline),
          }));
        await fetch('/api/bot-deadline/sync', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
          body: JSON.stringify({ bots }),
        });
      } catch { /* dicoba lagi siklus berikut */ }
    };
    void sync();
    const id = setInterval(() => void sync(), 60_000);
    return () => { cancelled = true; clearInterval(id); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user?.uid, realBotDeadlinesKey]);

  const handleClosePosition = async (posId: string) => {
    const demoTarget = demoOpenPositions.find((p) => p.id === posId);
    if (demoTarget) {
      const mktStatus = getMarketSessionStatus(demoTarget.symbol, Date.now());
      if (!mktStatus.isOpen) {
        const reopen = formatTimeUntilOpen(mktStatus.nextOpenAtMs, Date.now(), language);
        showToast(
          language === 'id'
            ? `Pasar ${demoTarget.symbol} sedang tutup (${mktStatus.labelId}${reopen ? ` · ${reopen}` : ''}). Posisi tidak dapat ditutup hingga pasar buka.`
            : `${demoTarget.symbol} market is closed (${mktStatus.labelEn}${reopen ? ` · ${reopen}` : ''}). Position cannot be closed until market reopens.`
        );
        return;
      }
      try {
        // Server closes at its live quote and returns the new demo state;
        // applyDemoServerState notifies the closed order.
        await demoCommand((token) => closeDemoPosition(token, posId));
      } catch (err) {
        showToast(
          err instanceof Error
            ? err.message
            : language === 'id'
              ? 'Gagal menutup posisi demo di server.'
              : 'Failed to close demo position on server.'
        );
      }
      return;
    }

    const brokerTarget = brokerPositions.find((p) => p.id === posId);
    if (!brokerTarget) return;
    const brokerPosId = brokerTarget.brokerPositionId || posId.replace(/^broker-/, '');
    const targetAccount = resolveBrokerAccount(
      brokerTarget.brokerAccountId || brokerTarget.accountLogin
    );
    try {
      const res = await fetch('/api/exness/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionKey: resolveAccountSessionKey(targetAccount),
          positionId: brokerPosId,
          symbol: brokerTarget.symbol,
        }),
      });
      const data = await safeParseJson<{ closed?: boolean; error?: string }>(res);
      if (!res.ok || !data?.closed) {
        showToast(
          data?.error ||
            (language === 'id'
              ? 'Gagal menutup posisi di Exness.'
              : 'Failed to close position on Exness.')
        );
        return;
      }

      const closedItem: ClosedTrade = {
        id: `broker-close-${brokerPosId}-${Date.now()}`,
        symbol: brokerTarget.symbol,
        side: brokerTarget.side,
        lot: brokerTarget.lot,
        entryPrice: brokerTarget.entryPrice,
        exitPrice: brokerTarget.currentPrice,
        pnl: Number(brokerTarget.unrealizedPnl ?? 0),
        gridLevel: brokerTarget.gridLevel,
        openedAt: brokerTarget.openedAt,
        closedAt: Date.now(),
        reason: 'MANUAL_CLOSE',
        botId: brokerTarget.botId,
        mode: 'exness_bridge',
        brokerAccountId: brokerTarget.brokerAccountId,
        accountLogin: brokerTarget.accountLogin,
      };
      const mapKey = targetAccount
        ? `${targetAccount.id}:${brokerPosId}`
        : brokerPosId;
      delete prevBrokerPosMapRef.current[mapKey];
      delete prevBrokerPosMapRef.current[brokerPosId];
      setBrokerPositions((prev) => prev.filter((p) => p.id !== posId));
      setClosedTrades((c) => [closedItem, ...c]);
      notifyClosedOrders([closedItem]);
      if (user) {
        void saveClosedTradeToCloud(closedItem);
      }
      void syncExnessSnapshot(false, targetAccount?.id);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Close position error');
    }
  };

  const handleKillSwitch = () => {
    const botsToDelete = [...activeBots];
    cancelBrokerPendingForBots(botsToDelete);
    tombstoneBots(botsToDelete.map((b) => b.id), botsToDelete);
    const demoToClose = [...demoOpenPositions];
    const brokerToClose = [...brokerPositions];
    setActiveBots([]);
    setExpandedBotId(null);
    setShowBotCreator(false);
    if (user) {
      for (const b of botsToDelete) {
        if (b.executionMode === 'exness_bridge') void deleteActiveBotFromCloud(b.id);
      }
    }
    const killNow = Date.now();
    const demoHeldClosed = demoToClose.filter(
      (pos) => !getMarketSessionStatus(pos.symbol, killNow).isOpen
    );
    // Server stops all demo bots and closes closable demo positions.
    void demoCommand((token) => demoKillSwitch(token)).catch((err) =>
      showToast(
        err instanceof Error ? err.message : 'Kill-switch demo gagal di server.'
      )
    );
    const brokerClosable = brokerToClose.filter((pos) => getMarketSessionStatus(pos.symbol, killNow).isOpen);
    const brokerHeldClosedCount = brokerToClose.length - brokerClosable.length;
    if (brokerClosable.length > 0) {
      void Promise.all(
        brokerClosable.map((pos) => {
          const targetAcc = resolveBrokerAccount(pos.brokerAccountId || pos.accountLogin);
          return fetch('/api/exness/close', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionKey: resolveAccountSessionKey(targetAcc),
              positionId: pos.brokerPositionId || pos.id.replace(/^broker-/, ''),
              symbol: pos.symbol,
            }),
          }).catch(() => null);
        })
      ).then(() => {
        void syncExnessSnapshot(false);
      });
    }
    for (const acc of brokerAccounts) {
      if (acc.connected && acc.connectionMethod !== 'exness_api') {
        void fetch('/api/exness/lifecycle', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            sessionKey: resolveAccountSessionKey(acc),
            action: 'undeploy',
          }),
        });
      }
    }
    const totalHeldClosed = demoHeldClosed.length + brokerHeldClosedCount;
    if (totalHeldClosed > 0) {
      void appendRiskLog(
        'BOT_STOP',
        'CRITICAL',
        `Kill-Switch: semua bot dihentikan/dihapus (${botsToDelete.map((b) => botAuditLabel(b)).join('; ') || 'tidak ada bot'}); ${totalHeldClosed} position(s) remain open because their market is closed.`
      );
      showToast(
        language === 'id'
          ? `Kill-Switch aktif: semua bot berhenti. ${totalHeldClosed} posisi tetap terbuka karena pasar sedang tutup.`
          : `Kill-Switch executed: all bots stopped. ${totalHeldClosed} position(s) kept open while market is closed.`
      );
    } else {
      void appendRiskLog('BOT_STOP', 'CRITICAL', `Emergency Kill-Switch: semua bot dihentikan/dihapus (${botsToDelete.map((b) => botAuditLabel(b)).join('; ') || 'tidak ada bot'}); all positions flattened.`);
      showToast('Kill-Switch executed');
    }
  };

  const handleSignIn = async () => {
    if (signingIn) return;
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleProvider);
      showToast(t(language, 'cloudSynced'));
    } catch (err) {
      const code = (err as { code?: string })?.code || '';
      const rawMsg = err instanceof Error ? err.message : '';
      if (code === 'auth/unauthorized-domain' || rawMsg.includes('unauthorized-domain')) {
        const host = typeof window !== 'undefined' ? window.location.hostname : 'domain-ini';
        const msg =
          language === 'id'
            ? `Domain "${host}" belum diizinkan di Firebase Console → Authentication → Authorized domains.`
            : `Domain "${host}" is not authorized in Firebase Console → Authentication → Authorized domains.`;
        setAuthError(msg);
        showToast(msg);
        return;
      }
      if (code === 'auth/popup-blocked' || rawMsg.includes('popup-blocked')) {
        const msg =
          language === 'id'
            ? 'Popup login diblokir browser. Izinkan popup untuk situs ini lalu coba lagi.'
            : 'Login popup was blocked by your browser. Allow popups for this site and try again.';
        setAuthError(msg);
        showToast(msg);
        return;
      }
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
        const msg =
          language === 'id'
            ? 'Login Google dibatalkan. Ketuk "Lanjutkan dengan Google" untuk masuk.'
            : 'Google sign-in was cancelled. Tap "Continue with Google" to sign in.';
        setAuthError(msg);
        return;
      }
      void rawMsg;
      const fallbackMsg = authErrorMessage(code, language === 'id');
      setAuthError(fallbackMsg);
      showToast(fallbackMsg);
    } finally {
      setSigningIn(false);
    }
  };

  // Masuk email + password: untuk akun yang password-nya ditambahkan di
  // Pengaturan (akun Google) atau akun email. Password hanya diteruskan ke
  // Firebase Auth, tidak dicatat dan tidak dikirim ke server MiraTrade.
  const handleEmailSignIn = async (email: string, password: string) => {
    if (signingIn) return;
    setSigningIn(true);
    setAuthError(null);
    try {
      await signInWithEmailAndPassword(auth, email, password);
      showToast(t(language, 'cloudSynced'));
    } catch (err) {
      const msg = authErrorMessage(authErrorCode(err), language === 'id');
      setAuthError(msg);
      showToast(msg);
    } finally {
      setSigningIn(false);
    }
  };

  const handlePasswordReset = async (email: string) => {
    if (signingIn) return;
    setSigningIn(true);
    setAuthError(null);
    const genericMsg =
      language === 'id'
        ? 'Jika email itu terdaftar dan punya password, tautan reset password sudah dikirim ke email tersebut. Periksa juga folder spam.'
        : 'If that email is registered with a password, a password reset link has been sent to it. Check your spam folder too.';
    try {
      await sendPasswordResetEmail(auth, email);
      showToast(genericMsg);
    } catch (err) {
      const code = authErrorCode(err);
      // Jangan bocorkan apakah email terdaftar: jawaban sama untuk
      // email tidak dikenal maupun kredensial tidak cocok.
      if (code === 'auth/user-not-found' || code === 'auth/invalid-credential') {
        showToast(genericMsg);
      } else {
        const msg = authErrorMessage(code, language === 'id');
        setAuthError(msg);
        showToast(msg);
      }
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    const token = firebaseTokenRef.current || (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '');
    try {
      const toDisconnect =
        brokerAccounts.length > 0
          ? brokerAccounts.map((acc) => ({
              sessionKey: resolveAccountSessionKey(acc),
              accountLogin: acc.accountLogin,
            }))
          : [{ sessionKey: sessionKeyRef.current, accountLogin: '' }];
      await Promise.allSettled(
        toDisconnect.map((item) =>
          fetch('/api/exness/disconnect', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify(item),
          })
        )
      );
    } catch {
      // ignore disconnect network errors during sign-out
    }
    const nextSessionKey = `sess-${crypto.randomUUID().slice(0, 12)}`;
    sessionKeyRef.current = nextSessionKey;
    try {
      localStorage.setItem('miratrade_exness_session_key', nextSessionKey);
    } catch {
      // ignore storage errors
    }
    setExnessError(null);
    await signOut(auth);
    showToast(t(language, 'signOut'));
  };

  const handleToggleTheme = () => {
    const next: ThemeMode = theme === 'dark' ? 'light' : 'dark';
    setTheme(next);
    syncUserProfile({ theme: next });
  };

  const handleToggleLanguage = () => {
    const next: Language = language === 'id' ? 'en' : 'id';
    setLanguage(next);
    saveManualLanguage(next);
    syncUserProfile({ language: next });
    // Penjelasan Autopilot/Astra mengikuti bahasa pilihan. Hanya
    // field language yang dikirim; preset & status nyala tidak diubah.
    void (async () => {
      try {
        const token =
          firebaseTokenRef.current ||
          (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '');
        if (!token) return;
        await fetch('/api/autopilot/settings', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ language: next }),
        });
      } catch {
        // Non-Pro / offline: bahasa UI tetap berlaku, server menyusul
        // pada pilihan berikutnya.
      }
    })();
  };

  const handleToggleOrderSound = () => {
    const next = !orderSoundEnabled;
    setOrderSoundEnabled(next);
    localStorage.setItem('miratrade_order_sound', next ? '1' : '0');
    if (next) {
      playOrderCloseChime(true, orderSoundPreset, customTpAudioData);
    }
  };

  const handleSelectOrderSoundPreset = (preset: OrderSoundPreset) => {
    setOrderSoundPreset(preset);
    localStorage.setItem('miratrade_order_sound_preset', preset);
    if (!orderSoundEnabled) {
      setOrderSoundEnabled(true);
      localStorage.setItem('miratrade_order_sound', '1');
    }
    playOrderCloseChime(true, preset, customTpAudioData);
  };

  const handlePreviewOrderSound = (preset: OrderSoundPreset) => {
    playOrderCloseChime(true, preset, customTpAudioData);
  };

  const handleUploadCustomTpAudio = (dataUrl: string, fileName: string) => {
    try {
      localStorage.setItem('miratrade_custom_tp_audio', dataUrl);
      localStorage.setItem('miratrade_custom_tp_audio_name', fileName);
      localStorage.setItem('miratrade_order_sound_preset', 'custom_file');
      setCustomTpAudioData(dataUrl);
      setCustomTpAudioName(fileName);
      setOrderSoundPreset('custom_file');
      if (!orderSoundEnabled) {
        setOrderSoundEnabled(true);
        localStorage.setItem('miratrade_order_sound', '1');
      }
      playOrderCloseChime(true, 'custom_file', dataUrl);
      showToast(
        language === 'id'
          ? `Audio TP kustom aktif: ${fileName}`
          : `Custom TP audio active: ${fileName}`
      );
    } catch {
      showToast(
        language === 'id'
          ? 'Gagal menyimpan file audio (penyimpanan penuh).'
          : 'Failed to save audio file (storage full).'
      );
    }
  };

  const handleClearCustomTpAudio = () => {
    localStorage.removeItem('miratrade_custom_tp_audio');
    localStorage.removeItem('miratrade_custom_tp_audio_name');
    setCustomTpAudioData(null);
    setCustomTpAudioName(null);
    if (orderSoundPreset === 'custom_file') {
      setOrderSoundPreset('chime');
      localStorage.setItem('miratrade_order_sound_preset', 'chime');
    }
  };

  const handleToggleBrowserNotif = async () => {
    if (browserNotifEnabled) {
      setBrowserNotifEnabled(false);
      localStorage.setItem('miratrade_browser_notif', '0');
      const idToken = auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => '')
        : '';
      void unsubscribeFromOrderPush(idToken);
      return;
    }
    if (typeof window === 'undefined' || !('Notification' in window)) {
      showToast(
        language === 'id'
          ? 'Browser ini belum mendukung notifikasi perangkat.'
          : 'Device notifications are not supported in this browser.'
      );
      return;
    }
    if (Notification.permission === 'granted') {
      const idToken = auth.currentUser
        ? await auth.currentUser.getIdToken().catch(() => '')
        : '';
      const result = idToken
        ? await subscribeToOrderPushDetailed(idToken)
        : { ok: false, error: language === 'id' ? 'Masuk ke akun MiraTrade dulu (Google atau email/password).' : 'Sign in to your MiraTrade account first (Google or email/password).' };
      if (!result.ok) {
        setBrowserNotifEnabled(false);
        localStorage.setItem('miratrade_browser_notif', '0');
        showToast(result.error || (language === 'id' ? 'Gagal mendaftarkan notifikasi.' : 'Failed to register notifications.'));
        return;
      }
      setBrowserNotifEnabled(true);
      localStorage.setItem('miratrade_browser_notif', '1');
      showToast(
        language === 'id' ? 'Notifikasi tutup order diaktifkan.' : 'Order close notifications enabled.'
      );
      return;
    }
    if (Notification.permission === 'denied') {
      showToast(
        language === 'id'
          ? 'Izin notifikasi diblokir di pengaturan browser Anda.'
          : 'Notification permission is blocked in browser settings.'
      );
      return;
    }
    const perm = await Notification.requestPermission();
    if (perm !== 'granted') {
      setBrowserNotifEnabled(false);
      localStorage.setItem('miratrade_browser_notif', '0');
      showToast(
        language === 'id'
          ? 'Izin notifikasi tidak diberikan.'
          : 'Notification permission not granted.'
      );
      return;
    }
    const idToken = auth.currentUser
      ? await auth.currentUser.getIdToken().catch(() => '')
      : '';
    const result = idToken
      ? await subscribeToOrderPushDetailed(idToken)
      : { ok: false, error: language === 'id' ? 'Masuk ke akun MiraTrade dulu (Google atau email/password).' : 'Sign in to your MiraTrade account first (Google or email/password).' };
    if (!result.ok) {
      setBrowserNotifEnabled(false);
      localStorage.setItem('miratrade_browser_notif', '0');
      showToast(result.error || (language === 'id' ? 'Gagal mendaftarkan notifikasi.' : 'Failed to register notifications.'));
      return;
    }
    setBrowserNotifEnabled(true);
    localStorage.setItem('miratrade_browser_notif', '1');
    showToast(
      language === 'id' ? 'Notifikasi tutup order diaktifkan.' : 'Order close notifications enabled.'
    );
  };

  const handleVerifyInvoice = useCallback(
    async (transactionId: string, silent = false) => {
      if (!auth.currentUser) {
        if (!silent) {
          showToast(
            language === 'id'
              ? 'Masuk ke akun MiraTrade dulu (Google atau email/password) untuk memeriksa status pembayaran.'
              : 'Sign in to your MiraTrade account first (Google or email/password) to check payment status.'
          );
        }
        return;
      }
      setVerifyingTransactionId(transactionId);
      if (!silent) setPaymentError(null);
      try {
        const idToken = await auth.currentUser.getIdToken();
        const res = await fetch(
          `/api/billing/qris/status/${encodeURIComponent(transactionId)}`,
          {
            headers: {
              Authorization: `Bearer ${idToken}`,
            },
          }
        );
        const data = (await res.json().catch(() => null)) as {
          transactionId?: string;
          externalId?: string;
          planId?: PlanId;
          billingCycle?: BillingCycle;
          amountIdr?: number;
          status?: SubscriptionInvoice['status'];
          paid?: boolean;
          checkoutUrl?: string;
          baseAmountIdr?: number;
          uniqueCode?: number;
          expiresAtMs?: number;
          qrSvg?: string;
          paidAtMs?: number | null;
          activeUntilMs?: number | null;
          promoApplied?: boolean;
          kind?: 'subscription' | 'autopilot_topup';
          topupDecisions?: number | null;
          error?: string;
          message?: string;
        } | null;

        if (!res.ok || !data || !data.transactionId) {
          if (!silent) {
            setPaymentError(
              data?.message ||
                data?.error ||
                (language === 'id'
                  ? 'Gagal memeriksa status pembayaran QRIS.'
                  : 'Failed to verify QRIS payment status.')
            );
          }
          return;
        }

        const updatedInvoice: SubscriptionInvoice = {
          transactionId: data.transactionId,
          externalId: data.externalId || data.transactionId,
          planId: data.planId || 'ADVANCED',
          billingCycle: data.billingCycle || billingCycle,
          amountIdr: Number(data.amountIdr ?? 0),
          status: data.status || 'PENDING',
          checkoutUrl: data.checkoutUrl || activeInvoice?.checkoutUrl || '',
          createdAtMs: activeInvoice?.createdAtMs || Date.now(),
          baseAmountIdr: data.baseAmountIdr ?? activeInvoice?.baseAmountIdr,
          uniqueCode: data.uniqueCode ?? activeInvoice?.uniqueCode,
          expiresAtMs: data.expiresAtMs ?? activeInvoice?.expiresAtMs,
          qrSvg: data.qrSvg || activeInvoice?.qrSvg,
          ...(typeof data.paidAtMs === 'number' ? { paidAtMs: data.paidAtMs } : {}),
          ...(typeof data.activeUntilMs === 'number' ? { activeUntilMs: data.activeUntilMs } : {}),
          ...(data.promoApplied ? { promoApplied: true } : {}),
          ...(data.kind ? { kind: data.kind } : {}),
          ...(typeof data.topupDecisions === 'number' ? { topupDecisions: data.topupDecisions } : {}),
        };

        setActiveInvoice((prev) =>
          prev && prev.transactionId === updatedInvoice.transactionId ? updatedInvoice : prev
        );
        setSubscriptionInvoices((prev) => {
          const exists = prev.some((inv) => inv.transactionId === updatedInvoice.transactionId);
          if (!exists) return [updatedInvoice, ...prev].slice(0, 25);
          return prev.map((inv) =>
            inv.transactionId === updatedInvoice.transactionId
              ? { ...inv, ...updatedInvoice }
              : inv
          );
        });
        void saveSubscriptionInvoiceToCloud(updatedInvoice);

        const alreadyApplied =
          activeInvoice?.transactionId === updatedInvoice.transactionId &&
          activeInvoice?.status === 'PAID';
        if (data.paid && data.kind === 'autopilot_topup' && !alreadyApplied) {
          // Top up lunas hanya menambah kuota keputusan Astra di server,
          // paket langganan tidak berubah.
          showToast(
            language === 'id'
              ? `Top Up lunas! +${data.topupDecisions ?? ''} keputusan Astra masuk saldo top-up, tidak hangus akhir bulan.`
              : `Top-up paid! +${data.topupDecisions ?? ''} Astra decisions credited, they do not expire at month end.`
          );
        } else if (data.paid && data.planId && !alreadyApplied) {
          const nextPlan = data.planId;
          const promoUsedAtMs =
            data.promoApplied && nextPlan === 'BASIC' ? Date.now() : undefined;
          if (promoUsedAtMs) setBasicPromoUsedAtMs(promoUsedAtMs);
          // Basic reguler (bukan promo) lunas: akun real terbuka.
          const regularPaidAtMs =
            !data.promoApplied && nextPlan === 'BASIC' ? Date.now() : undefined;
          if (regularPaidAtMs) setBasicRegularPaidAtMs(regularPaidAtMs);
          const nextCycle = data.billingCycle || billingCycle;
          const durationDays = getPlanDurationDays(nextCycle);

          setPlanId(nextPlan);
          setBillingCycle(nextCycle);
          setHasSelectedPlan(true);
          localStorage.setItem('aurum_selected_plan', '1');

          if (firstLiveConnectedAtMs !== null && firstLiveConnectedAtMs > 0) {
            const baseStartMs =
              subscriptionExpiresAtMs &&
              subscriptionExpiresAtMs > Date.now() &&
              planId === nextPlan
                ? subscriptionExpiresAtMs
                : Date.now();
            const expiresAt =
              typeof data.activeUntilMs === 'number' && data.activeUntilMs > Date.now()
                ? data.activeUntilMs
                : computeSubscriptionExpiryMs(baseStartMs, nextCycle);

            setSubscriptionExpiresAtMs(expiresAt);
            localStorage.setItem('miratrade_sub_expires', String(expiresAt));
            syncUserProfile({
              planId: nextPlan,
              billingCycle: nextCycle,
              subscriptionExpiresAtMs: expiresAt,
              firstLiveConnectedAtMs,
              ...(promoUsedAtMs ? { basicPromoUsedAtMs: promoUsedAtMs } : {}),
              ...(regularPaidAtMs ? { basicRegularPaidAtMs: regularPaidAtMs } : {}),
            });
            showToast(
              language === 'id'
                ? `Pembayaran QRIS Lunas! ${PLAN_QUOTAS[nextPlan].name} aktif s.d. ${formatValidityDate(expiresAt, language)}.`
                : `QRIS Payment Verified! ${PLAN_QUOTAS[nextPlan].name} active until ${formatValidityDate(expiresAt, language)}.`
            );
          } else {
            setSubscriptionExpiresAtMs(null);
            localStorage.removeItem('miratrade_sub_expires');
            syncUserProfile({
              planId: nextPlan,
              billingCycle: nextCycle,
              ...(promoUsedAtMs ? { basicPromoUsedAtMs: promoUsedAtMs } : {}),
              ...(regularPaidAtMs ? { basicRegularPaidAtMs: regularPaidAtMs } : {}),
            });
            showToast(
              language === 'id'
                ? `Pembayaran Lunas! Masa berlaku ${PLAN_QUOTAS[nextPlan].name} (${durationDays} hari) mulai dihitung saat tersambung ke akun live pertama kali.`
                : `Payment Verified! ${PLAN_QUOTAS[nextPlan].name} (${durationDays} days) starts when your first live account connects.`
            );
          }
        } else if (!silent) {
          showToast(
            language === 'id'
              ? `Status transaksi: ${updatedInvoice.status}`
              : `Transaction status: ${updatedInvoice.status}`
          );
        }
      } catch {
        if (!silent) {
          setPaymentError(
            language === 'id'
              ? 'Tidak dapat terhubung ke server verifikasi QRIS.'
              : 'Unable to reach QRIS verification server.'
          );
        }
      } finally {
        setVerifyingTransactionId(null);
      }
    },
    [
      activeInvoice?.checkoutUrl,
      activeInvoice?.createdAtMs,
      activeInvoice?.status,
      activeInvoice?.transactionId,
      activeInvoice?.baseAmountIdr,
      activeInvoice?.uniqueCode,
      activeInvoice?.expiresAtMs,
      activeInvoice?.qrSvg,
      billingCycle,
      firstLiveConnectedAtMs,
      language,
      planId,
      showToast,
      subscriptionExpiresAtMs,
      syncUserProfile,
    ]
  );

  // Auto-poll invoice QRIS menunggu every 6 seconds while user views the Plans tab
  useEffect(() => {
    if (activeTab !== 'plans' || !activeInvoice || activeInvoice.status !== 'PENDING') return;
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (attempts > 30) {
        clearInterval(timer);
        return;
      }
      void handleVerifyInvoice(activeInvoice.transactionId, true);
    }, 6000);
    return () => clearInterval(timer);
  }, [activeInvoice, activeTab, handleVerifyInvoice]);

  const handleSelectPlan = async (nextPlan: PlanId) => {
    setPaymentError(null);
    // Basic bulan pertama promo pengguna baru Rp49.000 (reguler Rp309.000),
    // tetap lewat checkout QRIS seperti paket lain. Server menentukan
    // kelayakan promo; yang sudah pernah promo membayar harga reguler.

    if (!auth.currentUser) {
      showToast(
        language === 'id'
          ? 'Masuk ke akun MiraTrade dulu (Google atau email/password) untuk melakukan pembayaran langganan.'
          : 'Sign in to your MiraTrade account first (Google or email/password) to subscribe.'
      );
      return;
    }

    setCheckoutLoadingPlan(nextPlan);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/billing/qris/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({
          planId: nextPlan,
          billingCycle,
        }),
      });
      const data = (await res.json().catch(() => null)) as {
        transactionId?: string;
        externalId?: string;
        planId?: PlanId;
        billingCycle?: BillingCycle;
        amountIdr?: number;
        checkoutUrl?: string;
        status?: SubscriptionInvoice['status'];
        createdAtMs?: number;
        baseAmountIdr?: number;
        uniqueCode?: number;
        expiresAtMs?: number;
        qrSvg?: string;
        promoApplied?: boolean;
        error?: string;
        message?: string;
      } | null;

      if (!res.ok || !data?.transactionId || !data?.qrSvg) {
        const msg =
          data?.error === 'QRIS_NOT_CONFIGURED'
            ? language === 'id'
              ? 'Pembayaran QRIS belum aktif. Admin perlu memasang konfigurasi GoPay Merchant di server.'
              : 'QRIS payment is not active yet. The admin needs to configure GoPay Merchant on the server.'
            : data?.message ||
              data?.error ||
              (language === 'id'
                ? 'Gagal membuat tagihan QRIS.'
                : 'Failed to create QRIS invoice.');
        setPaymentError(msg);
        showToast(msg);
        return;
      }

      const invoice: SubscriptionInvoice = {
        transactionId: data.transactionId,
        externalId: data.externalId || data.transactionId,
        planId: data.planId || nextPlan,
        billingCycle: data.billingCycle || billingCycle,
        amountIdr: Number(data.amountIdr ?? 0),
        status: data.status || 'PENDING',
        checkoutUrl: data.checkoutUrl || '',
        createdAtMs: Number(data.createdAtMs ?? Date.now()),
        baseAmountIdr: Number(data.baseAmountIdr ?? data.amountIdr ?? 0),
        uniqueCode: Number(data.uniqueCode ?? 0),
        expiresAtMs: Number(data.expiresAtMs ?? 0) || undefined,
        qrSvg: data.qrSvg,
        ...(data.promoApplied ? { promoApplied: true } : {}),
      };

      setActiveInvoice(invoice);
      setSubscriptionInvoices((prev) => [invoice, ...prev].slice(0, 25));
      void saveSubscriptionInvoiceToCloud(invoice);
      showToast(
        language === 'id'
          ? 'Tagihan QRIS dibuat — scan kode QR dan bayar nominal persisnya.'
          : 'QRIS invoice ready — scan the QR code and pay the exact amount.'
      );
    } catch {
      const msg =
        language === 'id'
          ? 'Gagal menghubungi server pembayaran QRIS.'
          : 'Unable to contact QRIS billing server.';
      setPaymentError(msg);
      showToast(msg);
    } finally {
      setCheckoutLoadingPlan(null);
    }
  };


  // --- Checkout USDT pasar luar negeri (BEP20/TRC20) ---
  // Deteksi pembayaran di backend; status PAID mengaktifkan paket lewat
  // jalur yang sama dengan QRIS (profil langganan diperbarui di sini).
  const applyPaidUsdtInvoice = useCallback(
    (inv: UsdtInvoice) => {
      if (inv.status !== 'PAID') return;
      if (inv.kind === 'autopilot_topup') {
        // Kuota dikreditkan server tepat sekali; paket tidak berubah.
        showToast(
          `USDT top-up confirmed! +${inv.topupDecisions ?? ''} Astra decisions credited, they do not expire at month end.`
        );
        return;
      }
      if (inv.kind === 'test') return;
      const nextPlan = inv.planId;
      const nextCycle = inv.billingCycle;
      const regularPaidAtMs = nextPlan === 'BASIC' ? Date.now() : undefined;
      if (regularPaidAtMs) setBasicRegularPaidAtMs(regularPaidAtMs);
      setPlanId(nextPlan);
      setBillingCycle(nextCycle);
      setHasSelectedPlan(true);
      localStorage.setItem('aurum_selected_plan', '1');
      if (firstLiveConnectedAtMs !== null && firstLiveConnectedAtMs > 0) {
        const baseStartMs =
          subscriptionExpiresAtMs &&
          subscriptionExpiresAtMs > Date.now() &&
          planId === nextPlan
            ? subscriptionExpiresAtMs
            : Date.now();
        const expiresAt =
          typeof inv.activeUntilMs === 'number' && inv.activeUntilMs > Date.now()
            ? inv.activeUntilMs
            : computeSubscriptionExpiryMs(baseStartMs, nextCycle);
        setSubscriptionExpiresAtMs(expiresAt);
        localStorage.setItem('miratrade_sub_expires', String(expiresAt));
        syncUserProfile({
          planId: nextPlan,
          billingCycle: nextCycle,
          subscriptionExpiresAtMs: expiresAt,
          firstLiveConnectedAtMs,
          ...(regularPaidAtMs ? { basicRegularPaidAtMs: regularPaidAtMs } : {}),
        });
        showToast(
          `USDT payment confirmed! ${PLAN_QUOTAS[nextPlan].name} active until ${formatValidityDate(expiresAt, language)}.`
        );
      } else {
        setSubscriptionExpiresAtMs(null);
        localStorage.removeItem('miratrade_sub_expires');
        syncUserProfile({
          planId: nextPlan,
          billingCycle: nextCycle,
          ...(regularPaidAtMs ? { basicRegularPaidAtMs: regularPaidAtMs } : {}),
        });
        showToast(
          `USDT payment confirmed! ${PLAN_QUOTAS[nextPlan].name} (${getPlanDurationDays(nextCycle)} days) starts when your first live account connects.`
        );
      }
    },
    [
      firstLiveConnectedAtMs,
      language,
      planId,
      showToast,
      subscriptionExpiresAtMs,
      syncUserProfile,
    ]
  );

  const handleVerifyUsdtInvoice = useCallback(
    async (transactionId: string, silent = false) => {
      if (!auth.currentUser) return;
      setVerifyingTransactionId(transactionId);
      try {
        const idToken = await auth.currentUser.getIdToken();
        const res = await fetch(
          `/api/billing/usdt/status/${encodeURIComponent(transactionId)}`,
          { headers: { Authorization: `Bearer ${idToken}` } }
        );
        const data = (await res.json().catch(() => null)) as UsdtInvoice | null;
        if (!res.ok || !data?.transactionId) {
          if (!silent) showToast('Failed to check USDT payment status.');
          return;
        }
        const wasPaid =
          activeUsdtInvoice?.transactionId === data.transactionId &&
          activeUsdtInvoice?.status === 'PAID';
        setActiveUsdtInvoice((prev) =>
          prev && prev.transactionId === data.transactionId ? data : prev
        );
        setUsdtInvoices((prev) => {
          const exists = prev.some((inv) => inv.transactionId === data.transactionId);
          if (!exists) return [data, ...prev].slice(0, 25);
          return prev.map((inv) =>
            inv.transactionId === data.transactionId ? { ...inv, ...data } : inv
          );
        });
        if (data.status === 'PAID' && !wasPaid) {
          applyPaidUsdtInvoice(data);
        } else if (!silent) {
          showToast(`Transaction status: ${data.status}`);
        }
      } catch {
        if (!silent) showToast('Unable to reach USDT payment server.');
      } finally {
        setVerifyingTransactionId(null);
      }
    },
    [activeUsdtInvoice, applyPaidUsdtInvoice, showToast]
  );

  useEffect(() => {
    if (activeTab !== 'plans' || !activeUsdtInvoice || activeUsdtInvoice.status !== 'PENDING') return;
    let attempts = 0;
    const timer = setInterval(() => {
      attempts += 1;
      if (attempts > 100) {
        clearInterval(timer);
        return;
      }
      void handleVerifyUsdtInvoice(activeUsdtInvoice.transactionId, true);
    }, 8000);
    return () => clearInterval(timer);
  }, [activeTab, activeUsdtInvoice, handleVerifyUsdtInvoice]);

  const handleSelectPlanUsdt = async (nextPlan: PlanId, network: UsdtNetwork) => {
    setPaymentError(null);
    if (!auth.currentUser) {
      showToast('Sign in to your MiraTrade account first (Google or email/password) to subscribe.');
      return;
    }
    setUsdtCheckoutLoadingPlan(nextPlan);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/billing/usdt/checkout', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${idToken}`,
        },
        body: JSON.stringify({ planId: nextPlan, billingCycle, network }),
      });
      const data = (await res.json().catch(() => null)) as
        | (UsdtInvoice & { error?: string; message?: string })
        | null;
      if (!res.ok || !data?.transactionId) {
        const msg = data?.message || data?.error || 'Failed to create USDT invoice.';
        setPaymentError(msg);
        showToast(msg);
        return;
      }
      setActiveUsdtInvoice(data);
      setUsdtInvoices((prev) => [data, ...prev].slice(0, 25));
      showToast(
        `USDT invoice ready — send exactly ${data.amountUsdt} USDT on ${network === 'BEP20' ? 'BNB Smart Chain (BEP20)' : 'Tron (TRC20)'}.`
      );
    } catch {
      const msg = 'Unable to contact USDT billing server.';
      setPaymentError(msg);
      showToast(msg);
    } finally {
      setUsdtCheckoutLoadingPlan(null);
    }
  };

  // Top Up Mira Autopilot dari panel Paket: ID via QRIS rupiah,
  // EN via USDT USD. Kelayakan (Pro/trial Advanced) ditegakkan server.
  const handleTopupQris = async (decisions: number) => {
    setPaymentError(null);
    if (!auth.currentUser) {
      showToast(language === 'id' ? 'Masuk dulu ke akun MiraTrade untuk top up.' : 'Sign in to your MiraTrade account first to top up.');
      return;
    }
    setTopupCheckoutLoading(decisions);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/autopilot/topup/checkout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ decisions }),
      });
      const data = (await res.json().catch(() => null)) as
        | (SubscriptionInvoice & { ok?: boolean; error?: string; message?: string })
        | null;
      if (!res.ok || !data?.transactionId) {
        const msg = data?.error || data?.message || 'Gagal membuat tagihan top up QRIS.';
        setPaymentError(msg);
        showToast(msg);
        return;
      }
      setActiveInvoice(data);
      showToast(language === 'id'
        ? 'Tagihan top up QRIS dibuat — scan dan bayar nominal persisnya.'
        : 'Top-up QRIS invoice ready — scan and pay the exact amount.');
    } catch {
      const msg = language === 'id' ? 'Gagal menghubungi server top up.' : 'Unable to contact top-up server.';
      setPaymentError(msg);
      showToast(msg);
    } finally {
      setTopupCheckoutLoading(null);
    }
  };

  const handleTopupUsdt = async (decisions: number, network: UsdtNetwork) => {
    setPaymentError(null);
    if (!auth.currentUser) {
      showToast('Sign in to your MiraTrade account first to top up.');
      return;
    }
    setTopupCheckoutLoading(decisions);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/autopilot/topup/checkout-usdt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${idToken}` },
        body: JSON.stringify({ decisions, network }),
      });
      const data = (await res.json().catch(() => null)) as
        | (UsdtInvoice & { ok?: boolean; error?: string; message?: string })
        | null;
      if (!res.ok || !data?.transactionId) {
        const msg = data?.error || data?.message || 'Failed to create USDT top-up invoice.';
        setPaymentError(msg);
        showToast(msg);
        return;
      }
      setActiveUsdtInvoice(data);
      setUsdtInvoices((prev) => [data, ...prev].slice(0, 25));
      showToast(`USDT top-up invoice ready — send exactly ${data.amountUsdt} USDT on ${network === 'BEP20' ? 'BNB Smart Chain (BEP20)' : 'Tron (TRC20)'}.`);
    } catch {
      const msg = 'Unable to contact USDT top-up server.';
      setPaymentError(msg);
      showToast(msg);
    } finally {
      setTopupCheckoutLoading(null);
    }
  };

  // Riwayat invoice USDT pengguna (termasuk yang lunas saat tab tertutup).
  useEffect(() => {
    if (activeTab !== 'plans' || !auth.currentUser) return;
    let cancelled = false;
    void (async () => {
      try {
        const idToken = await auth.currentUser!.getIdToken();
        const res = await fetch('/api/billing/usdt/invoices', {
          headers: { Authorization: `Bearer ${idToken}` },
        });
        const data = (await res.json().catch(() => null)) as {
          invoices?: UsdtInvoice[];
        } | null;
        if (!cancelled && res.ok && Array.isArray(data?.invoices)) {
          setUsdtInvoices(data.invoices);
          const pending = data.invoices.find((inv) => inv.status === 'PENDING');
          if (pending) {
            setActiveUsdtInvoice((prev) => prev || pending);
          }
        }
      } catch {
        // Riwayat gagal dimuat tidak menghalangi checkout baru.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeTab, user]);

  const handleChangeBillingCycle = (cycle: BillingCycle) => {
    setBillingCycle(cycle);
    syncUserProfile({ billingCycle: cycle });
  };

  const handleSaveConfigToCloud = async (targetConfig: BotConfig = config) => {
    if (!user) {
      showToast(t(language, 'loginPromptBody'));
      return;
    }
    setSavingCloud(true);
    try {
      const cfgToSave = {
        ...targetConfig,
        id:
          targetConfig.id === 'default-xauusd-grid'
            ? `cfg-${targetConfig.symbol}-${Date.now()}`
            : targetConfig.id,
        name: resolveDisplayBotName(targetConfig, { executionMode: activeMode }),
      };
      await saveBotConfigToCloud(cfgToSave);
      const updated = await loadBotConfigsFromCloud(user.uid);
      setSavedConfigs(updated);
      showToast(t(language, 'cloudSynced'));
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setSavingCloud(false);
    }
  };

  const handleRunAiAnalysis = async () => {
    const today = getTodayIsoDate();
    const currentUsed = aiUsageDate === today ? aiAgentUsedCount : 0;
    if (aiUsageDate !== today) {
      setAiUsageDate(today);
      setAiAgentUsedCount(0);
    }
    if (currentUsed >= activeQuota.maxAiAgentUses) {
      setAiError(t(language, 'limitReachedAi'));
      showToast(t(language, 'limitReachedAi'));
      return;
    }

    setAiLoading(true);
    setAiError(null);
    try {
      const tech = computeTechnicalSnapshot(candles, meta.decimals);
      const res = await fetch('/api/ai/analyze', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          symbol: config.symbol,
          timeframe,
          language,
          currentPrice: currentMid,
          spreadPoints: currentSpread,
          indicators: tech,
          botConfig: config,
          upcomingNews: effectiveNewsEvents.slice(0, 4).map((ev) => ({
            title: ev.title,
            impact: ev.impact,
            minutesAway: Math.round((ev.timestamp - Date.now()) / 60_000),
          })),
        }),
      });
      const data = await safeParseJson<AIAnalysisResult & { error?: string }>(res);
      if (!data) {
        setAiError(
          language === 'id'
            ? 'Server AI (/api/ai/analyze) belum aktif di hosting static ini. Gunakan server Node.js/backend untuk analisis Gemini.'
            : 'AI backend (/api/ai/analyze) is unavailable on static hosting. Deploy with Node.js backend for Gemini analysis.'
        );
      } else if (!res.ok) {
        setAiError(data.error || 'AI analysis failed');
      } else {
        setAiAnalysis(data);
        const nextCount = currentUsed + 1;
        setAiAgentUsedCount(nextCount);
        setAiUsageDate(today);
        syncUserProfile({ aiAgentUsedCount: nextCount, aiUsageDate: today });
      }
    } catch (err) {
      setAiError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setAiLoading(false);
    }
  };

  const handleApplyAiRecommendation = (res: AIAnalysisResult) => {
    setConfig((prev) => ({
      ...prev,
      direction: res.recommendedDirection,
      dynamicGridEnabled: res.recommendedDynamicGrid,
      gridStepPoints: Math.max(10, Math.round(res.recommendedGridStepPoints)),
      takeProfitPoints: Math.max(10, Math.round(res.recommendedTakeProfitPoints)),
      strategyMode: 'CUSTOM',
    }));
    setActiveTab('terminal');
    setShowBotCreator(true);
    setExpandedBotId(null);
    showToast(`${t(language, 'applyAiParams')} (${res.symbol})`);
  };

  const handleConnectExness = async (
    profile: BrokerProfile,
    credentials: ExnessConnectCredentials
  ): Promise<boolean> => {
    if (credentials.method === 'exness_api') {
      const msg =
        language === 'id'
          ? 'Jalur Exness API Resmi sudah dinonaktifkan. Hubungkan akun Standard lewat Login MT5 (TickerAll).'
          : 'The Official Exness API path is disabled. Connect a Standard account via MT5 Login (TickerAll).';
      setExnessError(msg);
      showToast(msg);
      return false;
    }
    if (!profile.serverName.toLowerCase().includes('exness')) {
      const msg = 'Gunakan server Standard resmi Exness (contoh: Exness-MT5Real10).';
      setExnessError(msg);
      showToast(msg);
      return false;
    }
    if (
      !demoConnectAllowedForPlan(planId, isAdminUser) &&
      (profile.accountType === 'TRIAL' || /trial/i.test(profile.serverName))
    ) {
      const msg =
        language === 'id'
          ? 'Koneksi akun demo Exness untuk paket Advanced & Pro (slot demo DayTrade). Paket Basic memakai akun Standard biasa Real (bukan Cent); upgrade ke Advanced untuk menghubungkan akun demo.'
          : 'Exness demo account connection is for Advanced & Pro plans (DayTrade demo slot). Basic uses a regular Standard Real account; upgrade to Advanced to connect a demo account.';
      setExnessError(msg);
      showToast(msg);
      return false;
    }
    if (isCentBrokerProfile(profile)) {
      const msg =
        language === 'id'
          ? 'Profil ini akun Standard Cent dan tidak bisa dipakai. MiraTrade hanya menerima akun Standard biasa Exness (bukan Cent, bukan Trial).'
          : 'This profile is a Standard Cent account and cannot be used. MiraTrade only accepts regular Exness Standard accounts (not Cent, not Trial).';
      setExnessError(msg);
      showToast(msg);
      return false;
    }

    const cleanLogin = String(profile.accountLogin || '').trim().replace(/^#/, '');
    const existingMatch = brokerAccounts.find(
      (a) => (cleanLogin && a.accountLogin === cleanLogin) || (profile.id && a.id === profile.id)
    );
    const isNewAccount = !existingMatch;
    // Reconnect akun yang sudah terdaftar di TickerAll bukan akun baru.
    const quotaCheck = checkAccountQuota(
      activeQuota,
      brokerAccounts,
      brokerAccountKind(profile),
      !isNewAccount,
      language
    );
    if (!quotaCheck.allowed) {
      setExnessError(quotaCheck.message);
      showToast(quotaCheck.message);
      return false;
    }

    if (!isNewAccount) executorTakeoverRef.current = true;
    setExnessConnecting(true);
    setExnessConnectStage('contacting');
    setExnessError(null);
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      if (idToken) firebaseTokenRef.current = idToken;
      const exnessEmailToVerify = (profile.exnessEmail || user?.email || '').trim().toLowerCase();
      const targetSessionKey =
        existingMatch?.sessionKey ||
        (cleanLogin ? `sess-${user?.uid || 'local'}-${cleanLogin}` : sessionKeyRef.current);

      const isAdditionalConnect = isAdditionalBrokerAccount(cleanLogin);
      const payload = {
        sessionKey: targetSessionKey,
        connectionMethod: 'tickerall',
        accountLogin: cleanLogin,
        exnessEmail: exnessEmailToVerify,
        mt5Password: credentials.method === 'tickerall' ? credentials.mt5Password : '',
        serverName: profile.serverName,
        accountType: 'REAL',
        tickerAllAccountId: existingMatch?.tickerAllAccountId || profile.tickerAllAccountId || '',
        isAdditionalAccount: isAdditionalConnect,
        lastKnownBalance: existingMatch?.balance ?? profile.balance ?? 0,
        lastKnownEquity: existingMatch?.equity ?? profile.equity ?? 0,
      };

      const res = await fetch('/api/exness/connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Connect-Progress': '1',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      // TickerAll connect streams NDJSON stage lines, then one result line,
      // so the button shows the real step instead of looking stuck.
      let data: Record<string, any> | null = null;
      if ((res.headers.get('content-type') || '').includes('ndjson') && res.body) {
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const lines = buffer.split('\n');
          buffer = lines.pop() || '';
          for (const line of lines) {
            if (!line.trim()) continue;
            try {
              const msg = JSON.parse(line) as { type?: string; stage?: string; data?: Record<string, any> };
              if (msg.type === 'stage' && msg.stage) setExnessConnectStage(msg.stage);
              if (msg.type === 'result' && msg.data) data = msg.data;
            } catch {
              /* ignore partial line */
            }
          }
        }
        if (buffer.trim()) {
          try {
            const msg = JSON.parse(buffer) as { type?: string; data?: Record<string, any> };
            if (msg.type === 'result' && msg.data) data = msg.data;
          } catch {
            /* ignore */
          }
        }
      } else {
        data = await safeParseJson<Record<string, any>>(res);
      }
      if (!data) {
        setExnessError(
          language === 'id'
            ? `Server backend Exness tidak merespons JSON (HTTP ${res.status}). Pastikan aplikasi diakses melalui server Node.js aktif (bukan static hosting).`
            : `Exness backend returned a non-JSON response (HTTP ${res.status}). Make sure the app is served via the active Node.js backend.`
        );
        return false;
      }
      if (!res.ok || !data.connected) {
        setExnessError(data.error || 'Koneksi Exness gagal.');
        return false;
      }

      const nextBalance = Number(data.balance ?? 0);
      const partnerVerification = data.partnerVerification as
        | {
            partnershipMatched?: boolean;
            ftdVerified?: boolean;
            autoVerified?: boolean;
            verifiedBalanceUsd?: number;
            clientUid?: string;
            partnerNote?: string;
          }
        | undefined;

      if (!isAdditionalConnect && partnerVerification?.autoVerified) {
        setServerReferralCheck({
          status: 'AUTO_VERIFIED',
          verificationMethod: 'PARTNERSHIP_API',
          partnershipConfigured: true,
          partnershipMatched: true,
          ftdVerified: true,
          balanceVerified: true,
          autoVerified: true,
          realTradeAllowed: true,
          verifiedBalanceUsd: Number(partnerVerification.verifiedBalanceUsd ?? nextBalance),
          clientUid: partnerVerification.clientUid || '',
          partnerNote: partnerVerification.partnerNote || '',
          checkedAtMs: Date.now(),
        });
      }

      if (
        data.connectionMethod === 'exness_api' ||
        (data.accountType === 'TRIAL' && !demoConnectAllowedForPlan(planId, isAdminUser)) ||
        isCentCurrency(data.currency)
      ) {
        const msg =
          language === 'id'
            ? 'Koneksi ditolak: jalur Exness API dan akun Standard Cent tidak didukung; akun demo Exness hanya untuk paket Advanced & Pro. Gunakan akun Standard biasa Real via Login MT5.'
            : 'Connection rejected: the Exness API path and Standard Cent accounts are not supported; Exness demo accounts are Advanced & Pro only. Use a regular Standard Real account via MT5 Login.';
        setExnessError(msg);
        showToast(msg);
        return false;
      }
      const resolvedMethod: 'tickerall' = 'tickerall';
      const resolvedAccountType: 'REAL' | 'TRIAL' =
        data.accountType === 'TRIAL' ? 'TRIAL' : 'REAL';
      const targetVerificationDoc = getAccountVerificationRecord(cleanLogin);
      const isPerAccountManualApproved = Boolean(
        isAdditionalConnect &&
          targetVerificationDoc?.docId === `${user?.uid}_acc_${cleanLogin}` &&
          targetVerificationDoc.status === 'APPROVED' &&
          targetVerificationDoc.verificationMethod === 'ADMIN_MANUAL'
      );
      const canActivateRealNow =
        resolvedAccountType === 'TRIAL'
          ? true // slot demo Advanced/Pro: tidak membuka Trade Real
          : isAdditionalConnect
        ? isAdminUser ||
          isPerAccountManualApproved ||
          Boolean(partnerVerification?.autoVerified)
        : isAdminUser ||
          referralRecord?.status === 'APPROVED' ||
          Boolean(partnerVerification?.autoVerified);

      const resolvedAccountId =
        existingMatch?.id ||
        (cleanLogin ? `exness-${cleanLogin}` : profile.id || 'exness-primary');
      const resolvedSessionKey =
        typeof data.sessionKey === 'string' && data.sessionKey.trim()
          ? data.sessionKey.trim()
          : targetSessionKey;

      const nextProfile: BrokerProfile = {
        ...profile,
        id: resolvedAccountId,
        brokerName: 'Exness',
        connectionMethod: resolvedMethod,
        label: `Exness #${cleanLogin}`,
        accountLogin: cleanLogin,
        tickerAllAccountId: data.tickerAllAccountId,
        accessPoint: data.accessPoint,
        accountName: data.accountName,
        tradeMode: data.tradeMode,
        sessionKey: resolvedSessionKey,
        exnessEmail: exnessEmailToVerify,
        bridgeEndpoint:
          data.bridgeEndpoint ||
          data.gatewayUrl ||
          profile.bridgeEndpoint,
        serverName: data.serverName || profile.serverName,
        accountType: resolvedAccountType,
        connected: true,
        activated: true,
        partnerRegistered: canActivateRealNow,
        firstDeposit100Confirmed: canActivateRealNow && nextBalance >= 100,
        balance: data.balance,
        equity: data.equity,
        margin: data.margin ?? 0,
        freeMargin: data.freeMargin ?? data.equity,
        marginLevel: data.marginLevel,
        leverage: data.leverage || '1:200',
        currency: data.currency || 'USD',
      };

      const nextAccounts = (() => {
        const filtered = brokerAccounts.filter(
          (a) => a.id !== nextProfile.id && a.accountLogin !== nextProfile.accountLogin
        );
        return [...filtered, nextProfile];
      })();

      setBrokerAccounts(nextAccounts);
      setActiveBrokerId(nextProfile.id);

      if (user) {
        saveNonSecretBrokerAccountsCache(user.uid, nextAccounts, nextProfile.id);
        try {
          await saveBrokerProfileToCloud(nextProfile);
        } catch (cloudErr) {
          // Koneksi broker sebenarnya berhasil; hanya simpan profil ke
          // cloud yang gagal. Profil sudah tersimpan lokal, jadi keadaan
          // ini bisa dipulihkan: deploy firestore.rules terbaru lalu
          // hubungkan ulang, profil akan tersimpan ke cloud.
          const warning =
            language === 'id'
              ? `Akun terhubung, tetapi profilnya belum tersimpan ke cloud: ${
                  cloudErr instanceof Error ? cloudErr.message : 'penyimpanan cloud gagal.'
                } Profil tersimpan di perangkat ini; setelah rules diperbarui, klik Reconnect Broker untuk menyimpannya ke cloud.`
              : `Account connected, but its profile was not saved to the cloud yet: ${
                  cloudErr instanceof Error ? cloudErr.message : 'cloud save failed.'
                } The profile is saved on this device; after the rules are updated, click Reconnect Broker to save it to the cloud.`;
          setExnessError(warning);
          showToast(warning);
        }
      }

      if (!canActivateRealNow) {
        if (!brokerAccounts.some((a) => a.connected && isAccountUnlockedForReal(a))) {
          setActiveMode('demo');
          if (user) {
            localStorage.setItem(`miratrade_active_mode_${user.uid}`, 'demo');
          }
        }
        if (targetVerificationDoc?.status !== 'REJECTED' && exnessEmailToVerify) {
          await submitReferralVerificationRequest({
            exnessEmail: exnessEmailToVerify,
            accountLogin: cleanLogin,
            serverName: nextProfile.serverName,
            isAdditionalAccount: isAdditionalConnect,
            partnerNote:
              partnerVerification?.partnerNote ||
              (isAdditionalConnect
                ? `Pengajuan akun tambahan #${cleanLogin} (saldo ${formatMoney(nextBalance, { currency: data.currency || 'USD' })}). Wajib verifikasi & persetujuan manual Admin.`
                : nextBalance >= 100
                  ? `Saldo akun terdeteksi ${formatMoney(nextBalance, { currency: data.currency || 'USD' })}. Menunggu verifikasi referral Admin.`
                  : `Saldo terdeteksi ${formatMoney(nextBalance, { currency: data.currency || 'USD' })} (min. $100) — menunggu konfirmasi referral & deposit.`),
          });
        }
        const gateMsg = isAdditionalConnect
          ? t(language, 'additionalAccountAdminNote')
          : nextBalance < 100
            ? t(language, 'mustDeposit100Error')
            : t(language, 'mustVerifyReferralError');
        setExnessError(gateMsg);
        showToast(gateMsg);
        return true;
      }

      // Menghubungkan akun tidak otomatis pindah mode dan tidak
      // menimpa mode terakhir yang disimpan untuk muat ulang.

      let activatedValidityMsg = '';
      if (nextProfile.accountType === 'REAL' && !firstLiveConnectedAtMs) {
        const connectedAt = Date.now();
        const computedExpiry =
          subscriptionExpiresAtMs && subscriptionExpiresAtMs > connectedAt
            ? subscriptionExpiresAtMs
            : computeSubscriptionExpiryMs(connectedAt, billingCycle);
        setFirstLiveConnectedAtMs(connectedAt);
        setSubscriptionExpiresAtMs(computedExpiry);
        localStorage.setItem('miratrade_first_live_at', String(connectedAt));
        localStorage.setItem('miratrade_sub_expires', String(computedExpiry));
        syncUserProfile({
          firstLiveConnectedAtMs: connectedAt,
          subscriptionExpiresAtMs: computedExpiry,
        });
        activatedValidityMsg =
          language === 'id'
            ? ` · Masa berlaku ${PLAN_QUOTAS[planId].name} aktif s.d. ${formatValidityDate(computedExpiry, language)}`
            : ` · ${PLAN_QUOTAS[planId].name} valid until ${formatValidityDate(computedExpiry, language)}`;
      }

      showToast(
        data.balanceSyncPending
          ? language === 'id'
            ? `Exness #${cleanLogin} terhubung — saldo broker sedang disinkronkan, menampilkan saldo terakhir yang diketahui.`
            : `Exness #${cleanLogin} connected — broker balance is syncing, showing last known balance.`
          : `Exness #${cleanLogin} ${t(language, 'activeAccountStatus')}${activatedValidityMsg}`
      );
      return true;
    } catch (err) {
      setExnessError(err instanceof Error ? err.message : 'Connection error');
      return false;
    } finally {
      setExnessConnecting(false);
    }
  };

  const syncExnessSnapshot = useCallback(
    async (notifyOnSuccess = false, targetAccountId?: string) => {
      const connectedAccounts = brokerAccounts.filter((a) => a.connected);
      if (connectedAccounts.length === 0) return;

      const toPoll = targetAccountId
        ? connectedAccounts.filter((a) => a.id === targetAccountId)
        : connectedAccounts;
      if (toPoll.length === 0) return;

      try {
        const results = await Promise.allSettled(
          toPoll.map(async (acc) => {
            const res = await fetch(
              `/api/exness/snapshot?sessionKey=${encodeURIComponent(
                resolveAccountSessionKey(acc)
              )}`,
              {
                headers: firebaseTokenRef.current
                  ? { Authorization: `Bearer ${firebaseTokenRef.current}` }
                  : undefined,
              }
            );
            const data = await safeParseJson<{
              connected?: boolean;
              balance?: number;
              equity?: number;
              margin?: number;
              freeMargin?: number;
              marginLevel?: number;
              pendingOrders?: Array<{
                orderId: string;
                symbol: string;
                side: 'BUY' | 'SELL';
                type: string;
                lot: number;
                openPrice: number;
                takeProfit: number;
                stopLoss: number;
                comment?: string;
              }>;
              positions?: Array<{
                positionId: string;
                symbol: string;
                side: 'BUY' | 'SELL';
                lot: number;
                entryPrice: number;
                currentPrice: number;
                takeProfit: number;
                stopLoss: number;
                unrealizedPnl: number;
                openedAt: number;
                comment?: string;
              }>;
              error?: string;
              journalClosedTrades?: Array<Omit<ClosedTrade, 'gridLevel' | 'mode'>>;
              journalError?: string | null;
              reason?: string;
            }>(res);
            return { acc, ok: res.ok, data };
          })
        );

        // Atribusi dari komentar order broker "MiraTrade-BOT-673":
        // seri di komentar menunjuk bot pemilik walau peta lokal hilang
        // (muat ulang/perangkat lain), supaya label seri+nama tampil.
        const botIdFromBrokerComment = (comment?: string): string | undefined => {
          const m = String(comment || '').match(/BOT-\d{3,4}/i);
          if (!m) return undefined;
          const serial = m[0].toUpperCase();
          for (const [botId, entry] of Object.entries(botRegistryRef.current)) {
            if (entry.serial === serial) return botId;
          }
          const bot = runningBots.find(
            (b) => botSerialLabel(b.id, b.serial) === serial
          );
          return bot?.id;
        };
        const updatesByAccId = new Map<
          string,
          { balance: number; equity: number; margin: number; freeMargin: number; marginLevel: number }
        >();
        const polledIds = new Set<string>();
        const nextMappedForPolled: OpenPosition[] = [];
        const brokerJournalByAcc = new Map<string, ClosedTrade[]>();
        let nextJournalError: string | null = null;

        for (const resItem of results) {
          if (resItem.status !== 'fulfilled') continue;
          const { acc, ok, data } = resItem.value;
          if (data?.reason === 'SUBSCRIPTION_EXPIRED') {
            // Langganan habis: server sudah membatalkan pending bot dan
            // memutus sesi TickerAll. Tandai terputus (profil tetap
            // tersimpan untuk Reconnect Broker setelah perpanjangan).
            setBrokerAccounts((prev) =>
              prev.map((a) => (a.id === acc.id ? { ...a, connected: false } : a))
            );
            if (data.error) setExnessError(data.error);
            continue;
          }
          if (!ok || !data?.connected || data.error) continue;

          polledIds.add(acc.id);
          snapshotReadyAccountsRef.current.add(acc.id);
          lastBrokerSnapshotAtRef.current[acc.id] = Date.now();
          updatesByAccId.set(acc.id, {
            balance: Number(data.balance ?? acc.balance ?? 0),
            equity: Number(data.equity ?? acc.equity ?? data.balance ?? 0),
            margin: Number(data.margin ?? acc.margin ?? 0),
            freeMargin: Number(data.freeMargin ?? acc.freeMargin ?? data.equity ?? 0),
            marginLevel: Number(data.marginLevel ?? acc.marginLevel ?? 1000),
          });

          if (Array.isArray(data.positions)) {
            const accNextMap: Record<string, OpenPosition> = {};
            const accMapped: OpenPosition[] = data.positions
              .filter((p) => p && p.positionId)
              .map((p, i) => {
                const keyWithAcc = `${acc.id}:${p.positionId}`;
                // Tanpa fallback "bot pertama simbol sama": posisi tanpa
                // catatan pemilik adalah posisi akun, bukan milik bot
                // mana pun, dan tidak masuk statistik bot.
                const ownerRaw =
                  brokerPosBotMapRef.current[keyWithAcc] ||
                  brokerPosBotMapRef.current[p.positionId] ||
                  '';
                // Nilai peta "botId|gridLevel" (format lama: botId saja).
                let matchedBotId =
                  ownerRaw.split('|')[0] || botIdFromBrokerComment(p.comment);
                let matchedGridLevel = Number(ownerRaw.split('|')[1]) || 0;
                if (!matchedBotId) {
                  const nowMs = Date.now();
                  pendingAttributionRef.current = pendingAttributionRef.current.filter(
                    (x) => nowMs - x.at < 5 * 60_000
                  );
                  const idx = pendingAttributionRef.current.findIndex(
                    (x) =>
                      x.accountId === acc.id &&
                      normalizeBrokerSymbol(x.symbol) === normalizeBrokerSymbol(p.symbol || 'XAUUSD') &&
                      x.side === p.side &&
                      Math.abs(x.lot - Number(p.lot || 0)) < 0.0001
                  );
                  if (idx >= 0) {
                    matchedBotId = pendingAttributionRef.current[idx].botId;
                    matchedGridLevel = pendingAttributionRef.current[idx].gridLevel || 0;
                    pendingAttributionRef.current.splice(idx, 1);
                    const ownerValue = `${matchedBotId}|${matchedGridLevel}`;
                    brokerPosBotMapRef.current[keyWithAcc] = ownerValue;
                    brokerPosBotMapRef.current[p.positionId] = ownerValue;
                    persistBrokerPosBotMap();
                  }
                }
                const mapped: OpenPosition = {
                  id: `broker-${acc.accountLogin || acc.id}-${p.positionId}`,
                  brokerPositionId: p.positionId,
                  brokerAccountId: acc.id,
                  accountLogin: acc.accountLogin,
                  symbol: normalizeBrokerSymbol(p.symbol || 'XAUUSD'),
                  side: p.side === 'SELL' ? 'SELL' : 'BUY',
                  lot: Number(p.lot || 0.01),
                  entryPrice: Number(p.entryPrice || 0),
                  currentPrice: Number(p.currentPrice || p.entryPrice || 0),
                  takeProfit: Number(p.takeProfit || 0),
                  stopLoss: Number(p.stopLoss || 0),
                  // Tingkat grid asli bot; 0 = tidak diketahui (bukan
                  // nomor urut daftar, yang dulu membuat penanda FILLED
                  // tingkat grid tidak pernah cocok).
                  gridLevel: matchedGridLevel,
                  unrealizedPnl: Number(p.unrealizedPnl || 0),
                  openedAt: Number(p.openedAt || Date.now()),
                  mode: 'exness_bridge',
                  botId: matchedBotId,
                };
                accNextMap[keyWithAcc] = mapped;
                return mapped;
              });

            for (const [k, v] of Object.entries(accNextMap)) {
              prevBrokerPosMapRef.current[k] = v;
            }
            nextMappedForPolled.push(...accMapped);
          }
        }

        for (const resItem of results) {
          if (resItem.status !== 'fulfilled') continue;
          const { acc, ok, data } = resItem.value;
          if (!ok || !data?.connected || data.error) continue;
          if (data.journalError) nextJournalError = data.journalError;
          if (Array.isArray(data.journalClosedTrades)) {
            brokerJournalByAcc.set(
              acc.id,
              data.journalClosedTrades.map((tr) => ({
                ...tr,
                gridLevel: 0,
                mode: 'exness_bridge' as const,
                brokerAccountId: acc.id,
                accountLogin: acc.accountLogin,
                botId:
                  (
                    brokerPosBotMapRef.current[`${acc.id}:${tr.brokerPositionId}`] ||
                    (tr.brokerPositionId
                      ? brokerPosBotMapRef.current[tr.brokerPositionId]
                      : undefined) ||
                    ''
                  ).split('|')[0] ||
                  botIdFromBrokerComment(
                    (tr as { comment?: string }).comment
                  ),
              }))
            );
          }
        }

        if (updatesByAccId.size > 0) {
          setBrokerAccounts((prev) => {
            const nextList = prev.map((acc) => {
              const upd = updatesByAccId.get(acc.id);
              return upd ? { ...acc, ...upd } : acc;
            });
            if (user) {
              saveNonSecretBrokerAccountsCache(user.uid, nextList);
            }
            return nextList;
          });
        }

        if (polledIds.size > 0) {
          setBrokerPositions((prev) => [
            ...prev.filter((p) => !p.brokerAccountId || !polledIds.has(p.brokerAccountId)),
            ...nextMappedForPolled,
          ]);
          const nextPending = results.flatMap((resItem) =>
            resItem.status === 'fulfilled' && resItem.value.ok && resItem.value.data?.connected
              ? (resItem.value.data.pendingOrders || [])
                  .filter((o) => o && o.orderId)
                  .map((o) => ({
                    ...o,
                    brokerAccountId: resItem.value.acc.id,
                    botId:
                      (
                        brokerPosBotMapRef.current[
                          `${resItem.value.acc.id}:${o.orderId}`
                        ] ||
                        brokerPosBotMapRef.current[o.orderId] ||
                        ''
                      ).split('|')[0] || botIdFromBrokerComment(o.comment),
                  }))
              : []
          );
          setBrokerPendingOrders((prev) => [
            ...prev.filter((o) => !polledIds.has(o.brokerAccountId)),
            ...nextPending,
          ]);
        }

        setBrokerJournalError(nextJournalError);
        if (brokerJournalByAcc.size > 0) {
          // Jurnal real diganti utuh dari riwayat broker per akun;
          // baris deteksi client lama tidak lagi ditampilkan/dihitung.
          const allBroker = [...brokerJournalByAcc.values()].flat();
          if (seenBrokerJournalIdsRef.current === null) {
            seenBrokerJournalIdsRef.current = new Set(allBroker.map((tr) => tr.id));
          } else {
            const fresh = allBroker.filter(
              (tr) => !seenBrokerJournalIdsRef.current!.has(tr.id)
            );
            for (const tr of allBroker) seenBrokerJournalIdsRef.current.add(tr.id);
            if (fresh.length > 0) notifyClosedOrders(fresh.slice(0, 3));
          }
          setClosedTrades((c) =>
            dedupeClosedTrades([
              ...allBroker,
              ...c.filter(
                (tr) =>
                  (tr.mode || 'demo') !== 'exness_bridge' ||
                  // Baris real lama tanpa akun (deteksi client) dibuang
                  // dari tampilan bila jurnal broker sudah ada: baris itu
                  // yang menggandakan jurnal broker secara persis.
                  (Boolean(tr.brokerAccountId) &&
                    !brokerJournalByAcc.has(tr.brokerAccountId || ''))
              ),
            ])
          );
        }

        if (notifyOnSuccess) {
          const focusAcc = toPoll.find((a) => a.id === activeBrokerId) || toPoll[0];
          const upd = focusAcc ? updatesByAccId.get(focusAcc.id) : undefined;
          if (focusAcc && upd) {
            showToast(`Exness #${maskAccountLogin(focusAcc.accountLogin)}: ${formatMoney(upd.equity, { currency: focusAcc.currency || 'USD' })}`);
          }
        }
      } catch {
        // silent refresh error
      }
    },
    [
      activeBrokerId,
      brokerAccounts,
      notifyClosedOrders,
      resolveAccountSessionKey,
      runningBots,
      saveNonSecretBrokerAccountsCache,
      showToast,
      user,
    ]
  );

  // Automatic 8s live Exness snapshot & positions sync whenever at least one Exness account is connected
  const anyExnessConnected = brokerAccounts.some((a) => a.connected);
  useEffect(() => {
    if (!anyExnessConnected) return;
    void syncExnessSnapshot(false);
    const id = setInterval(() => {
      void syncExnessSnapshot(false);
    }, 8_000);
    return () => clearInterval(id);
  }, [anyExnessConnected, syncExnessSnapshot]);

  // Re-attach otomatis berkala: akun broker dikenal tetapi offline
  // (mis. restore pertama sesudah muat ulang gagal sesaat) dicoba
  // dipulihkan lagi tanpa pengguna menekan Hubungkan/Reconnect.
  useEffect(() => {
    if (!user || !authReady) return;
    const offlineKnown = brokerAccounts.filter(
      (a) => !a.connected && a.accountLogin && a.connectionMethod !== 'exness_api'
    );
    if (offlineKnown.length === 0) return;
    let cancelled = false;
    const attempt = async () => {
      if (cancelled) return;
      const token = await user.getIdToken().catch(() => '');
      if (!token || cancelled) return;
      for (const acc of offlineKnown) {
        try {
          const res = await fetch('/api/exness/restore', {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify({
              sessionKey: acc.sessionKey || sessionKeyRef.current,
              accountLogin: acc.accountLogin || '',
              serverName: acc.serverName || 'Exness-MT5Real10',
              connectionMethod: 'tickerall',
              accountType: acc.accountType || 'REAL',
              tickerAllAccountId: acc.tickerAllAccountId || '',
              lastKnownBalance: acc.balance ?? 0,
              lastKnownEquity: acc.equity ?? acc.balance ?? 0,
            }),
          });
          const data = await safeParseJson<Record<string, any>>(res);
          if (data?.reason === 'SUBSCRIPTION_EXPIRED') {
            // Jangan coba restore berulang: perpanjang dulu, baru
            // Reconnect Broker. Profil akun tetap tersimpan.
            cancelled = true;
            if (data.error) setExnessError(String(data.error));
            return;
          }
          if (!cancelled && res.ok && data?.connected) {
            setBrokerAccounts((prev) =>
              prev.map((a) =>
                a.id === acc.id
                  ? {
                      ...a,
                      connected: true,
                      activated: true,
                      accountType: data.accountType === 'TRIAL' ? 'TRIAL' : a.accountType,
                      serverName: data.serverName || a.serverName,
                      sessionKey: data.sessionKey || a.sessionKey,
                      tickerAllAccountId: data.tickerAllAccountId || a.tickerAllAccountId,
                      bridgeEndpoint: data.bridgeEndpoint || a.bridgeEndpoint,
                      balance: Number(data.balance ?? a.balance ?? 0),
                      equity: Number(data.equity ?? a.equity ?? data.balance ?? 0),
                      margin: Number(data.margin ?? a.margin ?? 0),
                      freeMargin: Number(data.freeMargin ?? a.freeMargin ?? data.equity ?? 0),
                    }
                  : a
              )
            );
            setExnessError(null);
          }
        } catch {
          // coba lagi pada interval berikutnya
        }
      }
    };
    const first = window.setTimeout(() => void attempt(), 4000);
    const timer = window.setInterval(() => void attempt(), 30000);
    return () => {
      cancelled = true;
      window.clearTimeout(first);
      window.clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, authReady, brokerAccounts.map((a) => `${a.id}:${a.connected}`).join(',')]);

  const handleRefreshExnessSnapshot = async (accountId?: string) => {
    await syncExnessSnapshot(true, accountId);
  };

  const handleDisconnectExness = async (accountId?: string) => {
    const target = resolveBrokerAccount(accountId);
    if (!target) return;
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
      await fetch('/api/exness/disconnect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({
          sessionKey: resolveAccountSessionKey(target),
          accountLogin: target.accountLogin,
        }),
      });
    } catch {
      // static host safe ignore
    }
    setBrokerPositions((prev) => prev.filter((p) => p.brokerAccountId !== target.id));
    for (const key of Object.keys(prevBrokerPosMapRef.current)) {
      if (key.startsWith(`${target.id}:`)) {
        delete prevBrokerPosMapRef.current[key];
      }
    }

    const nextAccounts = brokerAccounts.map((acc) =>
      acc.id === target.id ? { ...acc, connected: false } : acc
    );
    const remainingConnected = nextAccounts.find((a) => a.connected);
    const nextActiveId =
      remainingConnected?.id ||
      (activeBrokerId === target.id ? target.id : activeBrokerId);

    setBrokerAccounts(nextAccounts);
    setActiveBrokerId(nextActiveId);
    if (user) {
      saveNonSecretBrokerAccountsCache(user.uid, nextAccounts, nextActiveId);
    }

    if (!remainingConnected) {
      // Tetap di mode aktif: Real offline tampil $0/tidak terhubung,
      // bukan diam-diam kembali menampilkan angka demo.
      showToast(
        language === 'id'
          ? `Exness #${maskAccountLogin(target.accountLogin)} terputus`
          : `Exness #${maskAccountLogin(target.accountLogin)} disconnected`
      );
    } else {
      showToast(`Exness #${maskAccountLogin(target.accountLogin)} disconnected`);
    }
  };

  const handleRemoveBrokerAccount = async (accountId: string) => {
    const target = brokerAccounts.find((a) => a.id === accountId);
    if (!target) return;
    if (target.connected) {
      try {
        const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
        await fetch('/api/exness/disconnect', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
          },
          body: JSON.stringify({
            sessionKey: resolveAccountSessionKey(target),
            accountLogin: target.accountLogin,
          }),
        });
      } catch {
        // ignore network errors
      }
    }
    setBrokerPositions((prev) => prev.filter((p) => p.brokerAccountId !== accountId));
    for (const key of Object.keys(prevBrokerPosMapRef.current)) {
      if (key.startsWith(`${accountId}:`)) {
        delete prevBrokerPosMapRef.current[key];
      }
    }

    const remainingAccounts = brokerAccounts.filter((a) => a.id !== accountId);
    const nextActive =
      remainingAccounts.find((a) => a.id === activeBrokerId && a.id !== accountId)?.id ||
      remainingAccounts.find((a) => a.connected)?.id ||
      remainingAccounts[0]?.id ||
      '';

    setBrokerAccounts(remainingAccounts);
    setActiveBrokerId(nextActive);
    const convertedBots = activeBots
      .filter((b) => b.brokerAccountId === accountId)
      .map((b) => ({ ...b, executionMode: 'demo' as const, brokerAccountId: undefined }));
    setActiveBots((prev) =>
      prev.map((b) => {
        if (b.brokerAccountId !== accountId) return b;
        return { ...b, executionMode: 'demo' as const, brokerAccountId: undefined };
      })
    );
    if (user) {
      for (const bot of convertedBots) {
        void demoCommand((token) => upsertDemoBot(token, bot, resolveBotTimeframe(bot.config))).catch(() => undefined);
      }
    }

    if (user) {
      saveNonSecretBrokerAccountsCache(user.uid, remainingAccounts, nextActive);
      void deleteBrokerProfileFromCloud(accountId);
    }
    // Mode aktif tidak diubah diam-diam saat akun dihapus; Real tanpa
    // akun terhubung tampil apa adanya sampai pengguna pindah ke Demo.
    showToast(`Exness #${maskAccountLogin(target.accountLogin)} ${t(language, 'removeAccountBtn')}`);
  };

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Activity }> = [
    { id: 'exness', label: t(language, 'navAccount'), icon: Activity },
    { id: 'terminal', label: t(language, 'navMyBots'), icon: Brain },
    { id: 'ea-catalog', label: language === 'id' ? 'Katalog EA' : 'EA Catalog', icon: LayoutGrid },
    { id: 'daytrade', label: 'Mira DayTrade', icon: Target },
    { id: 'settings', label: t(language, 'navSettings'), icon: CreditCard },
    ...(isAdminUser ? [{ id: 'admin' as const, label: t(language, 'navAdmin'), icon: UserCheck }] : []),
  ];

  const onboardingStepsCompleted =
    (user ? 1 : 0) +
    (hasStartedFirstBot ? 1 : 0) +
    (isReferralVerified ? 1 : 0) +
    (hasSelectedPlan ? 1 : 0);


  // Panel bot dipakai dua tempat sesuai urutan halaman Robot Saya:
  // bot aktif ringkas (4) dan Tambah Bot (6), props sama persis.
  const renderGridPanel = (section: 'bots' | 'add' | 'setup') => (
    <GridConfigPanel
      section={section}
      draftConfig={config}
      onChangeDraft={setConfig}
      draftExecutionMode={draftExecutionMode}
      draftBrokerAccountId={draftBrokerAccountId}
      onChangeDraftExecutionMode={(mode, brokerAccId) => {
        setDraftExecutionMode(mode);
        if (brokerAccId !== undefined) setDraftBrokerAccountId(brokerAccId);
      }}
      selectedExecutionMode={activeMode}
      onChangeExecutionMode={handleSelectExecutionMode}
      onChangeBotExecutionMode={handleChangeBotExecutionMode}
      brokerProfile={brokerProfile}
      brokerAccounts={brokerAccounts}
      realTradeUnlocked={realTradeUnlocked}
      demoBalance={demoBalance}
      onOpenAccountSetup={(startAddingNew) => {
        setActiveTab('exness');
        if (startAddingNew) setStartAddNewAccountTrigger((n) => n + 1);
      }}
      activeBots={activeBots.filter((b) => (b.executionMode === 'exness_bridge' ? 'exness_bridge' : 'demo') === activeMode)}
      totalActiveBotsUsed={activeBotsUsed}
      showCreator={showBotCreator}
      onOpenCreator={handleOpenBotCreator}
      onCloseCreator={() => setShowBotCreator(false)}
      expandedBotId={expandedBotId}
      onExpandBot={setExpandedBotId}
      onOpenBotProfile={(botId, tab = 'overview') => {
        setProfileBotId(botId);
        setProfileInitialTab(tab);
      }}
      onLaunchDraftBot={handleLaunchDraftBot}
      onLaunchBeginnerDemo={handleLaunchBeginnerDemo}
      onUpdateActiveBotConfig={handleUpdateActiveBotConfig}
      onStopBot={handleStopBot}
      onSaveToCloud={handleSaveConfigToCloud}
      onKillSwitch={handleKillSwitch}
      savingCloud={savingCloud}
      protection={protection}
      planId={planId}
      onOpenPlans={() => setActiveTab('plans')}
      onOpenEaCatalog={() => setActiveTab('ea-catalog')}
      language={language}
      openPositions={displayedOpenPositions}
      closedTrades={displayedClosedTrades}
      candles={displayedCandles}
      brokerPriceStale={brokerPriceStale}
      chartTimeframe={timeframe}
      dailyRealizedPnl={dailyRealizedPnl}
      accountBalance={baseBalance}
    />
  );

  return (
    <>
      {!authReady ? (
        <div className="min-h-screen w-full bg-[#06080E] text-slate-200 flex flex-col items-center justify-center gap-4 px-6">
          <img
            src="/assets/aistudio/Icon_MiraTrade_bf015709.png"
            alt="MiraTrade"
            className="w-14 h-14 rounded-2xl object-cover border border-amber-400/25 shadow-lg"
          />
          <p className="text-xs font-medium text-slate-400">
            {language === 'id' ? 'Memeriksa sesi masuk...' : 'Checking sign-in session...'}
          </p>
        </div>
      ) : !user ? (
        <GoogleAuthGate
          language={language}
          onToggleLanguage={handleToggleLanguage}
          onSignIn={handleSignIn}
          onEmailSignIn={handleEmailSignIn}
          onPasswordReset={handlePasswordReset}
          signingIn={signingIn}
          authError={authError}
        />
      ) : (
        <div className={`${activeTab === 'mira' ? 'h-[100dvh] overflow-hidden' : 'min-h-screen'} flex bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100`}>
      {/* Mobile Bottom Dock Menu */}
      <nav aria-label="Main Navigation" className="fixed bottom-0 inset-x-0 z-40 max-w-md md:max-w-2xl mx-auto h-16 bg-white/95 dark:bg-[#0F1521]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 flex items-center justify-around px-4">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          const badgeCount = item.id === 'admin' ? pendingAdminVerificationCount : 0;
          return (
            <button
              key={item.id}
              type="button"
              data-tour={`nav-${item.id}`}
              aria-label={item.label}
              title={item.label}
              aria-current={active ? 'page' : undefined}
              onClick={() => setActiveTab(item.id)}
              className={`relative flex h-12 w-14 flex-col items-center justify-center rounded-xl transition-colors ${
                active
                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <div className="relative">
                <Icon className="w-6 h-6" aria-hidden="true" />
                {badgeCount > 0 && (
                  <span className="absolute -top-1.5 -right-2.5 px-1.5 py-0.2 rounded-full bg-rose-500 text-white text-[9px] font-bold font-mono-num shadow">
                    {badgeCount}
                  </span>
                )}
              </div>
              {/* Dock ikon saja (mockup menu simple 31 Des 2026); nama menu
                  tetap di aria-label/title untuk aksesibilitas. */}
              <span
                aria-hidden="true"
                className={`mt-1 h-1 w-1 rounded-full ${active ? 'bg-amber-500' : 'bg-transparent'}`}
              />
            </button>
          );
        })}
      </nav>

      {/* Main Content Shell */}
      <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {/* Clean Top Header Bar (Single Row) */}
        <header className="min-h-14 px-2.5 sm:px-4 py-1.5 sm:py-0 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1521] flex flex-wrap items-center justify-between gap-x-1.5 gap-y-1 sm:gap-2">
          <div className="flex items-center gap-1.5 sm:gap-2 min-w-0 flex-1 basis-56">
            {/* Account Mode Indicator + Metrics Strip */}
            <div data-tour="account-metrics" className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 sm:gap-2 text-xs font-mono-num min-w-0">
              <button
                type="button"
                onClick={() => setActiveTab('exness')}
                className={`px-1.5 py-0.5 rounded border text-[9px] sm:text-[10px] font-semibold tracking-tight whitespace-nowrap shrink-0 cursor-pointer ${
                  isRealMode
                    ? 'border-rose-500/50 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                    : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {isRealMode
                  ? brokerProfile.accountType === 'TRIAL'
                    ? 'TRIAL'
                    : language === 'id'
                      ? 'REAL · UANG ASLI'
                      : 'REAL · REAL MONEY'
                  : 'DEMO'}
              </button>
              <div className="flex flex-col leading-tight whitespace-nowrap">
                <span className="text-[9px] sm:text-[10px] text-slate-500 dark:text-slate-400">
                  {t(language, 'balance')}
                </span>
                <span className="font-semibold text-[10px] sm:text-[11px] text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatMoney(baseBalance)}
                </span>
              </div>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">·</span>
              <div className="flex flex-col leading-tight whitespace-nowrap">
                <span className="text-[9px] sm:text-[10px] text-slate-500 dark:text-slate-400">
                  {t(language, 'equity')}
                </span>
                <span className="font-semibold text-[10px] sm:text-[11px] text-slate-900 dark:text-slate-100 tabular-nums">
                  {formatMoney(totalEquity)}
                </span>
              </div>
              <span className="hidden sm:inline text-slate-300 dark:text-slate-700">·</span>
              <div className="flex flex-col leading-tight whitespace-nowrap">
                <span className="text-[9px] sm:text-[10px] text-slate-500 dark:text-slate-400">
                  P&L
                </span>
                <span className={`font-semibold text-[10px] sm:text-[11px] tabular-nums ${floatingPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                  {formatMoney(floatingPnl, { signed: true })}
                </span>
              </div>
            </div>
          </div>

          {/* Right Controls: PWA Install, Admin Queue Alert, Language & Theme Switcher */}
          <div className="flex items-center gap-1.5 shrink-0">
            {isAdminUser && pendingAdminVerificationCount > 0 && (
              <button
                type="button"
                onClick={() => setActiveTab('admin')}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-500/15 border border-rose-500/40 text-rose-600 dark:text-rose-400 text-xs font-semibold animate-pulse cursor-pointer whitespace-nowrap"
                title={language === 'id' ? 'Klik untuk review antrean verifikasi referral' : 'Click to review referral verification queue'}
              >
                <span>🔔</span>
                <span>{language === 'id' ? `${pendingAdminVerificationCount} Pending` : `${pendingAdminVerificationCount} Pending`}</span>
              </button>
            )}

            <PWAInstallButton language={language} variant="compact" />

            <button
              type="button"
              onClick={handleToggleLanguage}
              aria-label={language === 'id' ? 'Bahasa: Indonesia. Ketuk untuk English' : 'Language: English. Tap for Indonesia'}
              title={language === 'id' ? 'Bahasa / Language' : 'Language / Bahasa'}
              className="inline-flex items-center rounded-lg border border-slate-200 dark:border-slate-700 overflow-hidden text-xs font-mono-num font-semibold whitespace-nowrap"
            >
              <span className={language === 'id' ? 'px-2 py-1.5 bg-amber-500/90 text-slate-950' : 'px-2 py-1.5 text-slate-500 dark:text-slate-400'}>ID</span>
              <span className={language === 'en' ? 'px-2 py-1.5 bg-amber-500/90 text-slate-950' : 'px-2 py-1.5 text-slate-500 dark:text-slate-400'}>EN</span>
            </button>

            <button
              onClick={handleToggleTheme}
              aria-label="Toggle theme"
              className="p-1.5 sm:p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </header>

        {/* Switch Demo | Real: selalu terlihat kecuali tab Mira AI full layar */}
        {activeTab !== 'mira' && (<>
        <div
          data-tour="mode-switch"
          className={`px-3 sm:px-4 py-2 border-b flex flex-wrap items-center gap-2 sm:gap-3 ${
            isRealMode
              ? 'bg-rose-500/10 border-rose-500/30'
              : 'bg-emerald-500/[0.06] border-slate-200 dark:border-slate-800'
          }`}
        >
          <div
            role="tablist"
            aria-label={language === 'id' ? 'Pilih mode Demo atau Real' : 'Choose Demo or Real mode'}
            className="inline-flex rounded-full border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B0F17] p-1"
          >
            <button
              type="button"
              role="tab"
              aria-selected={!isRealMode}
              onClick={() => handleSelectExecutionMode('demo')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                !isRealMode
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              Demo
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={isRealMode}
              onClick={() => handleSelectExecutionMode('exness_bridge')}
              className={`px-4 py-1.5 rounded-full text-xs font-bold transition-colors cursor-pointer ${
                isRealMode
                  ? 'bg-rose-600 text-white shadow-sm'
                  : 'text-rose-600 dark:text-rose-400 hover:bg-rose-500/10'
              }`}
            >
              Real
            </button>
          </div>
          <p className={`text-[11px] font-semibold leading-snug ${isRealMode ? 'text-rose-700 dark:text-rose-300' : 'text-emerald-700 dark:text-emerald-300'}`}>
            {isRealMode
              ? brokerProfile.accountType === 'TRIAL'
                ? language === 'id'
                  ? `Trial · uang virtual${brokerProfile.accountLogin ? ` · #${maskAccountLogin(brokerProfile.accountLogin)}` : ''}${brokerConnected ? '' : ' · offline'}`
                  : `Trial · virtual money${brokerProfile.accountLogin ? ` · #${maskAccountLogin(brokerProfile.accountLogin)}` : ''}${brokerConnected ? '' : ' · offline'}`
                : brokerConnected
                ? language === 'id'
                  ? `⚠ Real · uang asli${brokerProfile.accountLogin ? ` · #${maskAccountLogin(brokerProfile.accountLogin)}` : ''}`
                  : `⚠ Real · real money${brokerProfile.accountLogin ? ` · #${maskAccountLogin(brokerProfile.accountLogin)}` : ''}`
                : language === 'id'
                  ? '⚠ Real · belum terhubung'
                  : '⚠ Real · not connected'
              : language === 'id'
                ? 'Demo · uang virtual'
                : 'Demo · virtual money'}
          </p>
          <HelpTip topic={HELP_TOPICS.modeRisk} />
        </div>

        {/* Peringatan risiko statis, terbaca penuh */}
        <div role="note" aria-label={language === 'id' ? 'Peringatan risiko trading' : 'Trading risk warning'} className="bg-amber-500/10 dark:bg-amber-500/[0.08] border-b border-amber-500/20 px-3 sm:px-4 py-2">
          <p className="text-[11px] leading-relaxed font-medium text-amber-800 dark:text-amber-300/90">
            {language === 'id'
              ? '⚠ Berisiko tinggi · bukan janji profit'
              : '⚠ High risk · no profit guarantee'}
          </p>
        </div>

        </>)}

        {/* Main Viewport */}
        <main className={activeTab === 'mira' ? 'flex min-h-0 w-full flex-1 pb-16' : 'flex-1 p-3 sm:p-4 pb-24 w-full mx-auto'}>
          {activeTab === 'ea-catalog' && (
            <EaCatalogView
              config={config}
              language={language}
              planId={planId}
              scannerEntries={scannerJournal}
              getIdToken={() =>
                auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve('')
              }
              onOpenPlans={() => setActiveTab('plans')}
              scanSymbol={config.symbol}
              onScanSymbolChange={handleSelectChartSymbol}
              activeBots={activeBots}
              onApplyDeadline={handleApplyScanDeadline}
              onScanComplete={(scan, symbol) => setLastMarketScan({ scan, symbol })}
              setupPanel={showBotCreator ? renderGridPanel('setup') : null}
              onSelectEa={(next) => {
                // Setup EA tetap di halaman Katalog EA (pengguna
                // 31 Des 2026 bingung halaman berubah); panel setup
                // muncul di katalog, sesudah EA aktif baru pindah
                // ke Robot Saya (di launchBot).
                setConfig(next);
                handleOpenBotCreator();
              }}
            />
          )}
          {activeTab === 'terminal' && (
            <div className="space-y-4">
              {/* Urutan halaman Robot Saya (persetujuan pengguna 31 Des 2026):
                  1 Dashboard Orbit Mira · 2 Scan Pasar Mira · 3 SATU chart
                  mengikuti pair scan · 4 bot aktif ringkas + sisa deadline ·
                  5 Maksimal Profit/Loss penjaga server · 6 Tambah Bot.
                  Jurnal Scanner Pro + kalender ekonomi dilipat, panduan
                  pemula + paket satu baris kecil di bawah. */}
              <MiraOrbitDashboard
                language={language}
                balance={baseBalance}
                equity={totalEquity}
                profitTodayRealized={dailyRealizedPnl}
                floatingPnl={floatingPnl}
                positions={displayedOpenPositions}
                activeBots={activeBots}
                isReal={isRealMode}
                planId={planId}
                onOpenEaCatalog={() => setActiveTab('ea-catalog')}
                scanExplain={lastMarketScan}
                onOpenPlans={() => setActiveTab('plans')}
              />

              {/* Panel EA HIDUP terkunci tepat di bawah Orbit
                  (mockup disetujui pengguna 2 Jan 2027): hanya
                  membaca status penjaga tesis asli, tanpa switch/
                  tombol ubah/close. Ubah preset tetap di chat Mira. */}
              <EaHidupPanel
                language={language}
                planId={planId}
                positions={displayedOpenPositions}
              />

              <MarketScanPanel
                language={language}
                symbol={config.symbol}
                onSymbolChange={handleSelectChartSymbol}
                activeBots={activeBots}
                onApplyDeadline={handleApplyScanDeadline}
                onScanComplete={(scan, symbol) => setLastMarketScan({ scan, symbol })}
                orbitExplainHint
              />

              {/* Panel Mira Autopilot dipindahkan ke chat Mira
                  (1 Jan 2027): di Robot Saya hanya satu baris tautan,
                  tanpa kontrol duplikat. */}
              <button
                type="button"
                onClick={() => setActiveTab('mira')}
                className="flex w-full items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-[#0B0F17] px-3 py-2.5 text-left cursor-pointer"
              >
                <span className="text-xs text-slate-200">
                  <span className="font-display font-semibold text-amber-300">🤖 Mira Autopilot</span>{' '}
                  {language === 'id'
                    ? 'ada di chat Mira — preset, keputusan, dan audit log di sana.'
                    : 'lives in Mira chat — preset, decisions, and audit log are there.'}
                </span>
                <span className="flex-none text-xs font-bold text-amber-300">
                  {language === 'id' ? 'Buka Chat ›' : 'Open Chat ›'}
                </span>
              </button>

                <div data-tour="chart">
              <TradingChart
                candles={candlesSymbol === config.symbol ? displayedCandles : []}
                config={config}
                timeframe={timeframe}
                onTimeframeChange={setTimeframe}
                gridProjection={gridProjection}
                openPositions={displayedOpenPositions.filter((p) => p.symbol === config.symbol)}
                protection={protection}
                theme={theme}
                language={language}
                currentBid={currentBid}
                currentAsk={currentAsk}
                onOpenSymbolPicker={() => setShowSymbolPicker(true)}
                onReloadChart={() => setChartReloadNonce((n) => n + 1)}
                feedStale={isRealMode ? brokerPriceStale : feedStale}
                feedUpdatedAt={feedQuoteAt || lastCandleAt}
                chartModeKey={activeMode}
                dataSource={
                  isRealMode
                    ? brokerPriceStale
                      ? `broker:${language === 'id' ? 'Harga broker MT5 belum segar — order Real ditahan' : 'MT5 broker price not fresh — Real orders held'}`
                      : `broker:${language === 'id' ? 'Harga broker Exness' : 'Exness broker price'} · ${brokerChartQuote?.brokerSymbol || config.symbol} · ${brokerChartQuote ? new Date(brokerChartQuote.timestamp).toLocaleTimeString(language === 'id' ? 'id-ID' : 'en-US') : ''}`
                    : activeQuote?.source || candlesSource
                }
              />
                <TradingViewSymbolPicker
                  isOpen={showSymbolPicker}
                  onClose={() => setShowSymbolPicker(false)}
                  currentSymbol={config.symbol}
                  onSelectSymbol={handleSelectChartSymbol}
                  quotes={quotes}
                  language={language}
                />
                </div>

              <div data-tour="bot-panel" className="space-y-3">
              {activeMode === 'exness_bridge' && executorIsThisTab !== null && (
                <div className={`mb-3 rounded-lg border px-3 py-2.5 text-xs leading-relaxed ${executorIsThisTab ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200' : 'border-amber-500/40 bg-amber-500/10 text-amber-800 dark:text-amber-200'}`}>
                  <span className="inline-flex items-center gap-1">
                    {executorIsThisTab
                      ? language === 'id' ? 'Tab ini eksekutor bot' : 'This tab executes bots'
                      : language === 'id' ? '⚠ Eksekutor di tab lain' : '⚠ Executor in another tab'}
                    <HelpTip topic={HELP_TOPICS.executorRisk} />
                  </span>
                </div>
              )}
              {(() => {
                const modeRunning = runningBots.filter(
                  (b) => (b.executionMode === 'exness_bridge' ? 'exness_bridge' : 'demo') === activeMode
                );
                if (modeRunning.length < 2) return null;
                let totalLot = 0;
                let totalLoss: number | null = 0;
                for (const b of modeRunning) {
                  const c = b.config;
                  const perOrderLot = c.botType === 'GRID' ? c.orderPerLevelLot : c.baseVolumeLot;
                  const orders = c.botType === 'GRID' ? 2 * Math.max(1, c.gridLevels || 1) : c.botType === 'SCALPING' ? 1 : c.customRule?.maxPositions ?? 1;
                  totalLot += perOrderLot * orders;
                  if (totalLoss !== null) {
                    totalLoss = c.stopLossPoints > 0
                      ? totalLoss + pointsToAccountMoney(c.symbol, c.stopLossPoints, perOrderLot) * orders
                      : null;
                  }
                }
                return (
                  <div className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
                    <strong>{language === 'id' ? `Total risiko ${modeRunning.length} bot aktif: ` : `Total risk of ${modeRunning.length} active bots: `}</strong>
                    {language === 'id'
                      ? `${Number(totalLot.toFixed(2))} lot${totalLoss !== null ? ` · rugi maks ±${formatUsdInAccountMoney(totalLoss)}` : ' · ⚠ ada bot tanpa batas rugi'}`
                      : `${Number(totalLot.toFixed(2))} lot${totalLoss !== null ? ` · max loss ±${formatUsdInAccountMoney(totalLoss)}` : ' · ⚠ a bot has no loss limit'}`}
                    <HelpTip topic={HELP_TOPICS.executorRisk} />
                  </div>
                );
              })()}
                {renderGridPanel('bots')}
              </div>

              <NewsProtectionBar
                protection={protection}
                newsEvents={effectiveNewsEvents}
                simulatedNewsActive={simulatedNewsActive}
                onToggleSimNews={() => setSimulatedNewsActive((v) => !v)}
                accountScopeLabel={activeAccountScopeLabel}
                accountIsReal={isRealMode}
                accountBalance={baseBalance}
                activeAccountBotCount={activeAccountBots.length}
                sumOfBotTargetsUsd={sumOfBotTargetsUsd}
                globalTarget={activeGlobalTarget}
                effectiveGlobalTargetUsd={effectiveGlobalTargetUsd}
                accountDailyRealizedPnl={dailyRealizedPnl}
                accountDailyBotPnl={activeDailyMaxLoss.dailyPnl}
                maxLossHit={activeDailyMaxLoss.hit}
                serverGuard={serverDailyGuard}
                onUpdateGlobalTarget={handleUpdateGlobalTarget}
                language={language}
              />

              <div>{renderGridPanel('add')}</div>

              <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
                <summary className="px-4 py-3 cursor-pointer text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {language === 'id' ? 'Jurnal Scanner Pro (Lanjutan)' : 'Scanner Pro Journal (Advanced)'}
                </summary>
                <div className="px-3 pb-3">
                  <ScannerJournal
                    entries={scannerJournal}
                    language={language}
                    onOpenEntry={(entry) => {
                      setScannerAiText('');
                      setScannerPopupEntry(entry);
                    }}
                  />
                </div>
              </details>

              <div data-tour="positions-ledger">
              <details className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827]">
                <summary className="px-4 py-3 cursor-pointer text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {language === 'id' ? `Posisi & Jurnal Hasil (Lanjutan) · ${displayedOpenPositions.length} terbuka` : `Positions & Results Journal (Advanced) · ${displayedOpenPositions.length} open`}
                </summary>
              <PositionsLedger
                symbol={config.symbol}
                openPositions={displayedOpenPositions}
                closedTrades={displayedClosedTrades}
                projectedLevels={projectedLevelsAllBots}
                pendingOrders={activeMode === 'exness_bridge' ? brokerPendingOrders : []}
                botLabels={botLabels}
                onClosePosition={handleClosePosition}
                language={language}
                isDemo={activeMode !== 'exness_bridge'}
                journalError={activeMode === 'exness_bridge' ? brokerJournalError : null}
              />
              </details>
              </div>

              {/* Panduan pemula + paket: satu baris kecil */}
              <div className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                <span className="font-semibold text-slate-900 dark:text-white">
                  {language === 'id' ? 'Paket' : 'Plan'} {planValidity.planName}
                </span>
                <span aria-hidden="true" className="text-slate-400">·</span>
                <span className={`font-mono-num font-medium ${
                  planValidity.status === 'ACTIVE'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : planValidity.status === 'EXPIRED'
                      ? 'text-rose-500'
                      : 'text-amber-600 dark:text-amber-400'
                }`}>
                  {planValidity.headline}
                </span>
                {onboardingStepsCompleted < 4 && !onboardingDismissed && (
                  <>
                    <span aria-hidden="true" className="text-slate-400">·</span>
                    <span>{t(language, 'onboardingBannerTitle')} {onboardingStepsCompleted}/4</span>
                    <HelpTip topic={HELP_TOPICS.onboarding} />
                    <button
                      type="button"
                      onClick={() => setActiveTab('exness')}
                      className="font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                    >
                      {t(language, 'goToAccountGuideBtn')}
                    </button>
                    <button
                      type="button"
                      onClick={handleDismissOnboarding}
                      className="font-medium text-slate-500 dark:text-slate-400 hover:underline cursor-pointer"
                    >
                      {language === 'id' ? 'Tutup panduan' : 'Close guide'}
                    </button>
                  </>
                )}
                {planValidity.status === 'PENDING_LIVE' && (
                  <button
                    type="button"
                    onClick={() => setActiveTab('exness')}
                    className="font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer"
                  >
                    {language === 'id' ? 'Hubungkan Live' : 'Connect Live'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTab('plans')}
                  className="ml-auto font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 cursor-pointer"
                >
                  {t(language, 'upgradeNowBtn')}
                </button>
              </div>
            </div>
          )}

          {activeTab === 'mira' && (
            <MiraAssistantView
              language={language}
              planId={planId}
              accountCurrency={activeAccountCurrency}
              accountLogin={isRealMode ? brokerProfile.accountLogin || '' : ''}
              accountServerName={isRealMode ? brokerProfile.serverName || '' : ''}
              accountTickerAllId={isRealMode ? brokerProfile.tickerAllAccountId || '' : ''}
              usdIdrRate={usdIdrRate}
              getIdToken={() =>
                auth.currentUser ? auth.currentUser.getIdToken() : Promise.resolve('')
              }
              onApplyProposal={(proposal: MiraProposal) => {
                // Hanya draf konfigurasi bot; bot berjalan & order tidak disentuh.
                setConfig((prev) => ({ ...prev, [proposal.field]: proposal.value }));
                showToast(
                  language === 'id'
                    ? `Usulan Mira diterapkan ke draf: ${proposal.label}`
                    : `Mira suggestion applied to draft: ${proposal.label}`
                );
              }}
              onApplyCustomDraft={(draft: MiraCustomBotDraft) => {
                // Setujui = benar-benar menerapkan: bot draf CUSTOM
                // disimpan ke daftar bot pengguna (Robot Saya) + cloud,
                // status draf/Belajar demo, TIDAK dijalankan dan tidak
                // ada order dieksekusi. Lalu pindah ke Robot Saya
                // menampilkan bot baru itu.
                const cfg: BotConfig = {
                  ...config,
                  id: `cfg-mira-${draft.symbol}-${Date.now()}`,
                  name: draft.name,
                  botType: 'CUSTOM' as const,
                  symbol: draft.symbol as BotConfig['symbol'],
                  timeframe: draft.timeframe as BotConfig['timeframe'],
                  strategyName: 'Baru dari Asisten Mira',
                  customRule: {
                    fastIndicator: draft.fastIndicator as NonNullable<BotConfig['customRule']>['fastIndicator'],
                    fastPeriod: draft.fastPeriod,
                    slowIndicator: draft.slowIndicator as NonNullable<BotConfig['customRule']>['slowIndicator'],
                    slowPeriod: draft.slowPeriod,
                    crossDirection: draft.crossDirection as NonNullable<BotConfig['customRule']>['crossDirection'],
                    rsiOversold: draft.rsiOversold,
                    rsiOverbought: draft.rsiOverbought,
                    maxPositions: draft.maxPositions,
                    confirmations: (draft.confirmations || []) as NonNullable<BotConfig['customRule']>['confirmations'],
                  },
                  takeProfitPoints: draft.takeProfitPoints,
                  stopLossPoints: draft.stopLossPoints,
                  maxDailyDrawdownPct: draft.maxDailyDrawdownPct,
                  maxSpreadPoints: draft.maxSpreadPoints,
                };
                setConfig(cfg);
                setSavedConfigs((prev) => [cfg, ...prev.filter((c) => c.id !== cfg.id)]);
                setActiveTab('terminal');
                setShowBotCreator(true);
                setExpandedBotId(cfg.id);
                showToast(
                  language === 'id'
                    ? `Bot draf "${draft.name}" tersimpan di Robot Saya (Baru dari Asisten Mira). Periksa, lalu aktifkan mode Belajar/demo dulu.`
                    : `Draft bot "${draft.name}" saved in My Robots (New from Mira Assistant). Review it, then start in demo first.`
                );
                if (user) {
                  void saveBotConfigToCloud(cfg)
                    .then(() => loadBotConfigsFromCloud(user.uid))
                    .then((updated) => {
                      if (updated.length) setSavedConfigs(updated);
                    })
                    .catch(() => null);
                }
              }}
              onOpenPlans={() => setActiveTab('plans')}
            />
          )}

          {activeTab === 'daytrade' && (
            <DayTradeView
              language={language}
              demoEquityUsd={Number((demoBalance + demoFloatingPnl).toFixed(2))}
              activeAccount={{
                mode: isRealMode ? 'real' : 'demo',
                brokerConnected,
                brokerKind: brokerConnected ? brokerAccountKind(brokerProfile) : null,
                brokerEquityUsd: brokerEquity,
                brokerCurrency: brokerProfile.currency || 'USD',
                usdToAccountRate: usdIdrRate,
              }}
              canDayTradePremium={dayTradePremiumAllowedForPlan(planId)}
              spreadPoints={config.symbol === 'XAUUSD' ? currentSpread : null}
              openPositions={displayedOpenPositions}
              getIdToken={async () =>
                auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : ''
              }
              onOpenPlans={() => setActiveTab('plans')}
              showToast={showToast}
            />
          )}

          {activeTab === 'ai' && (
            <AIAnalystView
              config={config}
              timeframe={timeframe}
              candles={candles}
              currentPrice={currentMid}
              spreadPoints={currentSpread}
              newsEvents={effectiveNewsEvents}
              analysis={aiAnalysis}
              loading={aiLoading}
              error={aiError}
              onRunAnalysis={handleRunAiAnalysis}
              onApplyRecommendation={handleApplyAiRecommendation}
              aiAgentUsed={aiAgentUsedCount}
              maxAiAgentUses={activeQuota.maxAiAgentUses}
              onOpenPlans={() => setActiveTab('plans')}
              language={language}
            />
          )}

          {activeTab === 'backtest' && (
            <BacktestView
              config={config}
              savedConfigs={savedConfigs}
              onLoadConfig={(cfg) => {
                setConfig(cfg);
                setActiveTab('terminal');
                setShowBotCreator(true);
                setExpandedBotId(null);
                showToast(`Loaded ${resolveDisplayBotName(cfg, { executionMode: activeMode })}`);
              }}
              onDeleteConfig={async (id) => {
                await deleteBotConfigFromCloud(id);
                setSavedConfigs((prev) => prev.filter((c) => c.id !== id));
              }}
              cloudHistory={cloudBacktests}
              onSaveBacktestResult={async (res) => {
                if (user) {
                  await saveBacktestRunToCloud(res);
                  const updated = await loadBacktestRunsFromCloud(user.uid);
                  setCloudBacktests(updated);
                }
              }}
              theme={theme}
              language={language}
            />
          )}

          {activeTab === 'exness' && (
            <ExnessRiskView
              activeMode={activeMode}
              onSelectMode={handleSelectExecutionMode}
              demoBalance={demoBalance}
              demoEquity={Number((demoBalance + demoFloatingPnl).toFixed(2))}
              floatingPnl={floatingPnl}
              modeBalance={baseBalance}
              onResetDemoBalance={() => {
                void demoCommand((token) => resetDemoBalance(token, 10000))
                  .then(() => showToast('Demo balance reset to $10,000'))
                  .catch((err) =>
                    showToast(
                      err instanceof Error ? err.message : 'Gagal reset saldo demo di server.'
                    )
                  );
              }}
              brokerProfile={brokerProfile}
              brokerAccounts={brokerAccounts}
              activeBrokerId={brokerProfile.id}
              onSelectActiveBrokerAccount={handleSelectActiveBrokerAccount}
              onConnectExness={handleConnectExness}
              onRefreshExnessSnapshot={handleRefreshExnessSnapshot}
              onDisconnectExness={handleDisconnectExness}
              onRemoveBrokerAccount={handleRemoveBrokerAccount}
              startAddNewAccountTrigger={startAddNewAccountTrigger}
              exnessConnecting={exnessConnecting}
              exnessConnectStage={exnessConnectStage}
              exnessError={exnessError}
              riskLogs={riskLogs}
              planId={planId}
              billingCycle={billingCycle}
              firstLiveConnectedAtMs={firstLiveConnectedAtMs}
              subscriptionExpiresAtMs={subscriptionExpiresAtMs}
              traderAccountsUsed={traderAccountsUsed}
              onOpenPlans={() => setActiveTab('plans')}
              language={language}
              userSignedIn={Boolean(user)}
              userEmail={user?.email || ''}
              onSignIn={handleSignIn}
              hasStartedFirstBot={hasStartedFirstBot}
              onStartFirstBot={() => {
                setActiveTab('terminal');
                handleOpenBotCreator();
              }}
              hasSelectedPlan={hasSelectedPlan}
              referralStatus={referralStatus}
              referralRecord={referralRecord}
              referralRecords={referralRecords}
              referralCheckResult={serverReferralCheck}
              referralChecking={referralChecking}
              onVerifyReferral={handleVerifyReferral}
              isAdminUser={isAdminUser}
              onOpenAdminQueue={() => setActiveTab('admin')}
              realTradeUnlocked={realTradeUnlocked}
              isAccountUnlockedForReal={isAccountUnlockedForReal}
              openPositions={displayedOpenPositions}
              closedTrades={displayedClosedTrades}
              projectedLevels={projectedLevelsAllBots}
              symbol={config.symbol}
              botLabels={botLabels}
              projectedBotId={
                runningBots.find(
                  (b) =>
                    b.config.symbol === config.symbol &&
                    (b.executionMode || 'demo') === activeMode
                )?.id
              }
            />
          )}

          {activeTab === 'admin' && isAdminUser && (
            <div className="space-y-5">
              {/* Admin (mockup menu simple): ringkasan angka penting di
                  atas, daftar/tabel di bawah. Angka dari data yang memang
                  ada di aplikasi; kuota challenge 50 sesuai aturan event. */}
              <div>
                <h2 className="font-display text-lg font-bold text-amber-500">
                  Admin
                </h2>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  {[
                    {
                      label: language === 'id' ? 'Antrean verifikasi' : 'Verification queue',
                      value: String(pendingAdminVerificationCount),
                    },
                    {
                      label: language === 'id' ? 'Challenge' : 'Challenge',
                      value: language === 'id' ? 'Kuota 50' : 'Quota 50',
                    },
                    {
                      label: language === 'id' ? 'Bot aktif' : 'Active bots',
                      value: String(activeBots.length),
                    },
                    {
                      label: language === 'id' ? 'EA aktif' : 'Active EAs',
                      value: '13',
                    },
                  ].map((card) => (
                    <div
                      key={card.label}
                      className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#111827]"
                    >
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">{card.label}</div>
                      <div className="mt-0.5 font-display text-base font-bold text-slate-900 dark:text-white">
                        {card.value}
                      </div>
                    </div>
                  ))}
                </div>
                <p className="mt-2 text-[11px] text-slate-500 dark:text-slate-400">
                  {language === 'id'
                    ? 'Daftar pengguna, challenge, QRIS, dan saluran scanner di bawah ringkasan ini.'
                    : 'User, challenge, QRIS, and scanner-channel lists are below this summary.'}
                </p>
              </div>
              <AdminReferralView language={language} onNotify={showToast} />
              <AdminQrisView language={language} onNotify={showToast} />
              <AdminUsdtView language={language} onNotify={showToast} />
              <AdminScannerChannelView language={language} onNotify={showToast} />
            </div>
          )}

          {activeTab === 'plans' && (
            <div className="space-y-4">
            <ChallengePanel
              getToken={async () => (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '')}
              accountLogin={brokerProfile.accountLogin || ''}
              accountType={brokerProfile.accountType || ''}
              connected={Boolean(brokerProfile.connected)}
              currency={brokerProfile.currency || 'USD'}
              balance={brokerBalance}
              equity={brokerEquity}
              onNotify={showToast}
              onOpenLiveConnect={() => setActiveTab('exness')}
            />
            <UsagePlanView
              planId={planId}
              billingCycle={billingCycle}
              onChangeBillingCycle={handleChangeBillingCycle}
              onSelectPlan={(id) => {
                void handleSelectPlan(id);
              }}
              traderAccountsUsed={traderAccountsUsed}
              activeBotsUsed={activeBotsUsed}
              aiAgentUsed={aiAgentUsedCount}
              language={language}
              subscriptionExpiresAtMs={subscriptionExpiresAtMs}
              firstLiveConnectedAtMs={firstLiveConnectedAtMs}
              activeInvoice={activeInvoice}
              subscriptionInvoices={subscriptionInvoices}
              checkoutLoadingPlan={checkoutLoadingPlan}
              verifyingTransactionId={verifyingTransactionId}
              paymentError={paymentError}
              onVerifyInvoice={(txId) => {
                void handleVerifyInvoice(txId);
              }}
              onClearActiveInvoice={() => setActiveInvoice(null)}
              activeUsdtInvoice={activeUsdtInvoice}
              usdtInvoices={usdtInvoices}
              usdtCheckoutLoadingPlan={usdtCheckoutLoadingPlan}
              onSelectPlanUsdt={(id, network) => {
                void handleSelectPlanUsdt(id, network);
              }}
              onVerifyUsdtInvoice={(txId) => {
                void handleVerifyUsdtInvoice(txId);
              }}
              onClearUsdtInvoice={() => setActiveUsdtInvoice(null)}
              topupCheckoutLoading={topupCheckoutLoading}
              onTopupQris={(decisions) => { void handleTopupQris(decisions); }}
              onTopupUsdt={(decisions, network) => { void handleTopupUsdt(decisions, network); }}
              basicPromoEligible={
                !basicPromoUsedAtMs &&
                !subscriptionExpiresAtMs &&
                !subscriptionInvoices.some(
                  (inv) => inv.planId === 'BASIC' && inv.status === 'PAID'
                )
              }
              onOpenLiveConnect={() => setActiveTab('exness')}
            />
            </div>
          )}

          {activeTab === 'settings' && (
            <SettingsView
              theme={theme}
              onToggleTheme={handleToggleTheme}
              language={language}
              onToggleLanguage={handleToggleLanguage}
              user={user}
              onSignIn={handleSignIn}
              onSignOut={handleSignOut}
              planId={planId}
              billingCycle={billingCycle}
              onSelectPlan={(id) => {
                void handleSelectPlan(id);
              }}
              onChangeBillingCycle={handleChangeBillingCycle}
              onOpenPlansModal={() => setActiveTab('plans')}
              orderSoundEnabled={orderSoundEnabled}
              onToggleOrderSound={handleToggleOrderSound}
              orderSoundPreset={orderSoundPreset}
              onSelectOrderSoundPreset={handleSelectOrderSoundPreset}
              onPreviewOrderSound={handlePreviewOrderSound}
              hasCustomTpAudio={Boolean(customTpAudioData)}
              customTpAudioName={customTpAudioName}
              onUploadCustomTpAudio={handleUploadCustomTpAudio}
              onClearCustomTpAudio={handleClearCustomTpAudio}
              browserNotifEnabled={browserNotifEnabled}
              onToggleBrowserNotif={() => {
                void handleToggleBrowserNotif();
              }}
              closedTrades={displayedClosedTrades}
              subscriptionExpiresAtMs={subscriptionExpiresAtMs}
              firstLiveConnectedAtMs={firstLiveConnectedAtMs}
              onNotify={showToast}
              onShowOnboardingGuide={handleShowOnboarding}
              onReplayTour={() => {
                setActiveMode('demo');
                setDraftExecutionMode('demo');
                setTourOpen(true);
              }}
            />
          )}
        </main>
      </div>

      {/* Bot Profile Performance & Details Modal */}
      {(() => {
        const idx = profileBotId ? runningBots.findIndex((b) => b.id === profileBotId) : -1;
        const targetBot = idx >= 0 ? runningBots[idx] : null;
        if (!targetBot) return null;
        const symCandles =
          candlesBySymbolRef.current[
            `${targetBot.config.symbol}|${resolveBotTimeframe(targetBot.config)}`
          ] || candles;
        const botQuoteMid =
          quotes[targetBot.config.symbol]?.mid ??
          symCandles[symCandles.length - 1]?.close ??
          getSymbolMeta(targetBot.config.symbol).basePrice;
        return (
          <BotProfileView
            bot={targetBot}
            botIndex={idx}
            initialTab={profileInitialTab}
            openPositions={allOpenPositions.filter((pos) => (pos.mode === 'exness_bridge' ? 'exness_bridge' : 'demo') === (targetBot.executionMode === 'exness_bridge' ? 'exness_bridge' : 'demo'))}
            closedTrades={closedTrades.filter((tr) => (tr.mode || 'demo') === (targetBot.executionMode === 'exness_bridge' ? 'exness_bridge' : 'demo'))}
            candles={symCandles}
            planId={planId}
            onOpenPlans={() => setActiveTab('plans')}
            currentMid={botQuoteMid}
            baseBalance={baseBalance}
            demoBalance={demoBalance}
            brokerProfile={brokerProfile}
            brokerAccounts={brokerAccounts}
            realTradeUnlocked={realTradeUnlocked}
            dailyRealizedPnl={dailyRealizedPnl}
            protection={protection}
            savingCloud={savingCloud}
            theme={theme}
            language={language}
            onClose={() => setProfileBotId(null)}
            onOpenChart={(sym) => {
              const targetBot = activeBots.find((b) => b.id === profileBotId);
              if (targetBot) {
                setConfig(targetBot.config);
              } else {
                const defaults = getDefaultPointsForSymbol(sym, quotes[sym]?.mid);
                setConfig((prev) => ({
                  ...prev,
                  symbol: sym,
                  gridStepPoints: defaults.gridStepPoints,
                  takeProfitPoints: defaults.takeProfitPoints,
                  stopLossPoints: defaults.stopLossPoints,
                  maxSpreadPoints: defaults.maxSpreadPoints,
                }));
              }
              setActiveTab('terminal');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenAccountSetup={(startAddingNew) => {
              setProfileBotId(null);
              setActiveTab('exness');
              if (startAddingNew) {
                setStartAddNewAccountTrigger((n) => n + 1);
              }
            }}
            onChangeBotExecutionMode={handleChangeBotExecutionMode}
            onUpdateConfig={handleUpdateActiveBotConfig}
            onSaveToCloud={handleSaveConfigToCloud}
            onStopBot={handleStopBot}
            onClosePosition={handleClosePosition}
          />
        );
      })()}

      {/* Real-time Order Close Notifications Stack */}
      {scannerPopupEntry && (
        <ScannerPopup
          entry={scannerPopupEntry}
          onClose={() => setScannerPopupEntry(null)}
          onApprove={(entry) => void handleScannerApprove(entry)}
          onReject={(entry) => void handleScannerReject(entry)}
          onAnalyzeAi={(entry) => void handleScannerAnalyzeAi(entry)}
          aiText={scannerAiText}
          aiLoading={scannerAiLoading}
        />
      )}

      <OrderNotifications
        items={orderNotifications}
        onDismiss={dismissOrderNotification}
        language={language}
      />
        </div>
      )}

      {/* Konfirmasi pindah ke Real: peringatan uang asli */}
      {pendingRealSwitch && (
        <div className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-sm flex items-end sm:items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby="real-switch-title">
          <div className="w-full max-w-md rounded-2xl border border-rose-500/40 bg-white dark:bg-[#111827] p-5 space-y-4 shadow-2xl">
            <div className="space-y-1.5">
              <h2 id="real-switch-title" className="font-display font-bold text-base text-rose-600 dark:text-rose-400">
                {brokerConnected && brokerProfile.accountType === 'TRIAL'
                  ? language === 'id'
                    ? 'Pindah ke Akun Trial — UANG VIRTUAL'
                    : 'Switch to Trial Account — VIRTUAL MONEY'
                  : language === 'id'
                    ? 'Pindah ke Mode Real — UANG ASLI'
                    : 'Switch to Real Mode — REAL MONEY'}
              </h2>
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
                {brokerConnected && brokerProfile.accountType === 'TRIAL'
                  ? language === 'id'
                    ? 'Akun Exness yang terhubung adalah akun Trial dengan uang virtual, bukan uang asli. Saldo, bot, posisi, dan jurnal yang tampil adalah akun Trial itu. Hasil Trial bukan jaminan hasil real.'
                    : 'The connected Exness account is a Trial account with virtual money, not real money. The balance, bots, positions, and journal shown are that Trial account. Trial results do not guarantee real results.'
                  : language === 'id'
                    ? 'Di mode Real, saldo, bot, posisi, dan jurnal yang tampil adalah akun Exness Anda dengan uang asli. Order yang dibuat bisa menghasilkan untung atau rugi sungguhan, termasuk kehilangan sebagian atau seluruh deposit. Hasil demo bukan jaminan hasil real.'
                    : 'In Real mode, the balance, bots, positions, and journal shown are your Exness account with real money. Orders can make or lose real money, including part or all of your deposit. Demo results do not guarantee real results.'}
              </p>
              {!brokerConnected && (
                <p className="text-xs leading-relaxed font-medium text-amber-700 dark:text-amber-300">
                  {language === 'id'
                    ? `Akun real saat ini belum terhubung/offline, jadi saldo akan tampil ${formatMoney(0)} sampai Anda menghubungkannya di Akun → Akun Real & API (Lanjutan).`
                    : `Your real account is currently not connected/offline, so the balance will show ${formatMoney(0)} until you connect it in Account → Real Account & API (Advanced).`}
                </p>
              )}
            </div>
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPendingRealSwitch(null)}
                className="py-2.5 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                {language === 'id' ? 'Tetap di Demo' : 'Stay in Demo'}
              </button>
              <button
                type="button"
                onClick={() => {
                  const pending = pendingRealSwitch;
                  setPendingRealSwitch(null);
                  if (pending.botId) {
                    applyChangeBotExecutionMode(pending.botId, 'exness_bridge', pending.brokerAccountId);
                  } else {
                    applyExecutionMode('exness_bridge', pending.brokerAccountId);
                  }
                }}
                className="py-2.5 px-3 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-bold cursor-pointer"
              >
                {brokerConnected && brokerProfile.accountType === 'TRIAL'
                  ? language === 'id'
                    ? 'Ya, Pindah ke Trial'
                    : 'Yes, Switch to Trial'
                  : language === 'id'
                    ? 'Ya, Pindah ke Real'
                    : 'Yes, Switch to Real'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Tombol floating Asisten Mira AI: video Mira, bisa digeser.
          Sembunyi saat panel Mira AI full-screen terbuka; klik membuka
          tab Mira AI (gerbang paket Basic/Advanced/Pro tetap di panel). */}
      {user && activeTab !== 'mira' && (
        <MiraChatButton
          language={language}
          locked={planId === 'BASIC'}
          onOpen={() => setActiveTab('mira')}
        />
      )}

      {/* Tur panduan pertama kali masuk / diulang dari Pengaturan */}
      {user && (
        <GuidedTour
          open={tourOpen}
          language={language}
          onNavigate={handleTourNavigate}
          onClose={handleTourClose}
        />
      )}

      {/* Branded PWA Splash Screen on Session Launch */}
      <SplashScreen />

      {/* Offline Connectivity Indicator */}
      <OfflineIndicator language={language} />

      {/* Transient Confirmation Toast */}
      {toastMsg && (
        <div className="fixed bottom-20 inset-x-4 max-w-md mx-auto z-50 px-4 py-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg text-xs font-medium text-slate-900 dark:text-slate-100">
          {toastMsg}
        </div>
      )}
    </>
  );
}
