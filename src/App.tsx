import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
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
} from 'lucide-react';
import {
  computeSubscriptionExpiryMs,
  evaluatePlanValidity,
  formatValidityDate,
  getPlanDurationDays,
} from './utils/planValidity';
import { auth, googleProvider } from './firebase';
import {
  deleteActiveBotFromCloud,
  deleteBotConfigFromCloud,
  deleteOpenPositionFromCloud,
  fetchUserProfile,
  loadActiveBotsFromCloud,
  loadBacktestRunsFromCloud,
  loadBotConfigsFromCloud,
  loadBrokerProfilesFromCloud,
  loadClosedTradesFromCloud,
  loadOpenPositionsFromCloud,
  loadRiskLogsFromCloud,
  loadSubscriptionInvoicesFromCloud,
  saveActiveBotToCloud,
  saveBacktestRunToCloud,
  saveBotConfigToCloud,
  saveBrokerProfileToCloud,
  saveClosedTradeToCloud,
  saveOpenPositionToCloud,
  saveRiskLogToCloud,
  saveSubscriptionInvoiceToCloud,
  submitReferralVerificationRequest,
  subscribeMyReferralVerification,
  upsertUserProfile,
} from './services/firestoreService';
import {
  ADMIN_EMAIL,
  DEFAULT_BOT_CONFIG,
  DEFAULT_CUSTOM_RULE,
  getSymbolMeta,
  PLAN_QUOTAS,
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
  type ServerReferralCheckResponse,
  type SubscriptionInvoice,
  type ThemeMode,
  type Timeframe,
} from './types/trading';
import {
  analyzeMarketForEntry,
  calculatePositionPnl,
  computeProjectedGridLevels,
  evaluateSmartProtection,
  resolveDailyTargetUsd,
} from './engine/gridEngine';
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
import { t } from './i18n/translations';
import { TradingChart } from './components/TradingChart';
import { TradingViewSymbolPicker } from './components/TradingViewSymbolPicker';
import { GridConfigPanel } from './components/GridConfigPanel';
import { PositionsLedger } from './components/PositionsLedger';
import { NewsProtectionBar } from './components/NewsProtectionBar';
import { AIAnalystView } from './components/AIAnalystView';
import { BacktestView } from './components/BacktestView';
import { ExnessRiskView } from './components/ExnessRiskView';
import { UsagePlanView } from './components/UsagePlanView';
import { SettingsView } from './components/SettingsView';
import { BotProfileView } from './components/BotProfileView';
import { AdminReferralView } from './components/AdminReferralView';
import { PWAInstallButton } from './components/PWAInstallButton';
import { OfflineIndicator } from './components/OfflineIndicator';
import { SplashScreen } from './components/SplashScreen';
import { GoogleAuthGate } from './components/GoogleAuthGate';
import {
  dispatchSystemOrderNotification,
  OrderNotifications,
  playOrderCloseChime,
  type OrderNotificationItem,
} from './components/OrderNotifications';

type NavTab = 'exness' | 'terminal' | 'settings' | 'ai' | 'backtest' | 'plans' | 'admin';

function getTodayIsoDate(): string {
  return new Date().toISOString().slice(0, 10);
}

export default function App() {
  // Preferences: Dark/Light + ID/EN
  const [theme, setTheme] = useState<ThemeMode>(() => {
    const saved = localStorage.getItem('aurum_theme');
    return saved === 'light' ? 'light' : 'dark';
  });
  const [language, setLanguage] = useState<Language>(() => {
    const saved = localStorage.getItem('aurum_lang');
    return saved === 'en' ? 'en' : 'id';
  });
  const [activeTab, setActiveTab] = useState<NavTab>(() => {
    return localStorage.getItem('aurum_first_bot') === '1' ? 'terminal' : 'exness';
  });
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // Auth & Cloud State
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [savingCloud, setSavingCloud] = useState(false);
  const [toastMsg, setToastMsg] = useState<string | null>(null);

  // Trading & Execution State
  const [activeMode, setActiveMode] = useState<ExecutionMode>('demo');
  const [draftExecutionMode, setDraftExecutionMode] = useState<ExecutionMode>('demo');
  const [demoBalance, setDemoBalance] = useState<number>(() => {
    const raw = Number(localStorage.getItem('miratrade_demo_balance'));
    return Number.isFinite(raw) && raw >= 0 ? raw : 10000;
  });
  const [config, setConfig] = useState<BotConfig>(DEFAULT_BOT_CONFIG);
  const [timeframe, setTimeframe] = useState<Timeframe>('M15');
  const [activeBots, setActiveBots] = useState<ActiveBot[]>(() => {
    try {
      const raw = localStorage.getItem('miratrade_active_bots');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed : [];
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
  const [subscriptionInvoices, setSubscriptionInvoices] = useState<SubscriptionInvoice[]>([]);
  const [activeInvoice, setActiveInvoice] = useState<SubscriptionInvoice | null>(null);
  const [checkoutLoadingPlan, setCheckoutLoadingPlan] = useState<PlanId | null>(null);
  const [verifyingTransactionId, setVerifyingTransactionId] = useState<string | null>(null);
  const [paymentError, setPaymentError] = useState<string | null>(null);
  const [hasStartedFirstBot, setHasStartedFirstBot] = useState<boolean>(
    () => localStorage.getItem('aurum_first_bot') === '1'
  );
  const [hasSelectedPlan, setHasSelectedPlan] = useState<boolean>(
    () => localStorage.getItem('aurum_selected_plan') === '1'
  );
  const [referralRecord, setReferralRecord] = useState<ReferralVerificationRecord | null>(null);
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

  // Dual-Mode Exness SaaS State (Easy MT5 Cloud + Official Exness API)
  const [brokerProfile, setBrokerProfile] = useState<BrokerProfile>({
    id: 'exness-primary',
    brokerName: 'Exness',
    connectionMethod: 'metaapi',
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
  });
  const [exnessConnecting, setExnessConnecting] = useState(false);
  const [exnessError, setExnessError] = useState<string | null>(null);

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
  const firebaseTokenRef = useRef<string>('');
  const candlesBySymbolRef = useRef<Record<string, Candle[]>>({});
  const lastCustomSignalBarRef = useRef<Record<string, number>>({});
  const cycleAnchorByBotRef = useRef<Record<string, number>>({});
  const lastOrderTimeByBotRef = useRef<Record<string, number>>({});
  const lastCycleCloseTimeByBotRef = useRef<Record<string, number>>({});
  const hadOpenPosByBotRef = useRef<Record<string, boolean>>({});
  const inFlightBrokerOrderRef = useRef<Record<string, boolean>>({});
  const brokerOrderErrorCooldownRef = useRef<Record<string, number>>({});
  const brokerPosBotMapRef = useRef<Record<string, string>>({});
  const prevBrokerPosMapRef = useRef<Record<string, OpenPosition>>({});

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

  // Apply Dark/Light, Language & Usage State to <html> / localStorage
  useEffect(() => {
    document.documentElement.classList.toggle('dark', theme === 'dark');
    localStorage.setItem('aurum_theme', theme);
  }, [theme]);

  useEffect(() => {
    document.documentElement.lang = language;
    localStorage.setItem('aurum_lang', language);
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

  const saveNonSecretBrokerCache = useCallback((uid: string, profile: BrokerProfile) => {
    try {
      const safeSnapshot: Partial<BrokerProfile> = {
        id: profile.id,
        brokerName: profile.brokerName,
        connectionMethod: profile.connectionMethod,
        label: profile.label,
        serverName: profile.serverName,
        accountLogin: profile.accountLogin,
        accountType: profile.accountType,
        bridgeEndpoint: profile.bridgeEndpoint,
        exnessEmail: profile.exnessEmail,
        metaApiAccountId: profile.metaApiAccountId,
        region: profile.region,
        accessPoint: profile.accessPoint,
        accountName: profile.accountName,
        tradeMode: profile.tradeMode,
        connected: Boolean(profile.connected),
        activated: Boolean(profile.activated),
        partnerRegistered: Boolean(profile.partnerRegistered),
        firstDeposit100Confirmed: Boolean(profile.firstDeposit100Confirmed),
        balance: profile.balance,
        equity: profile.equity,
        margin: profile.margin,
        freeMargin: profile.freeMargin,
        marginLevel: profile.marginLevel,
        leverage: profile.leverage,
        currency: profile.currency,
      };
      localStorage.setItem(`miratrade_broker_cache_${uid}`, JSON.stringify(safeSnapshot));
    } catch {
      // ignore storage errors
    }
  }, []);

  const readNonSecretBrokerCache = (uid: string): Partial<BrokerProfile> | null => {
    try {
      const raw = localStorage.getItem(`miratrade_broker_cache_${uid}`);
      if (!raw) return null;
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === 'object' ? parsed : null;
    } catch {
      return null;
    }
  };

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
        const cachedBroker = readNonSecretBrokerCache(fbUser.uid);
        const savedLocalMode = localStorage.getItem(`miratrade_active_mode_${fbUser.uid}`);

        if (cachedBroker) {
          setBrokerProfile((prev) => ({
            ...prev,
            ...cachedBroker,
          }));
        }

        try {
          const profile = await fetchUserProfile(fbUser.uid);
          if (profile) {
            setTheme(profile.theme);
            setLanguage(profile.language);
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
          if (cloudBots.length > 0) {
            setActiveBots((prev) => {
              const map = new Map<string, ActiveBot>();
              for (const b of cloudBots) map.set(b.id, b);
              for (const b of prev) {
                if (!map.has(b.id)) map.set(b.id, b);
              }
              return Array.from(map.values()).slice(0, 20);
            });
          } else if (activeBots.length > 0) {
            for (const b of activeBots) {
              void saveActiveBotToCloud(b);
            }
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
          } else if (openPositions.length > 0) {
            for (const p of openPositions) {
              void saveOpenPositionToCloud(p);
            }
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
              void saveClosedTradeToCloud(tr);
            }
          }

          const loadedBroker = brokers.length > 0 ? brokers[0] : null;
          const baseHydratedMethod: 'metaapi' | 'exness_api' =
            loadedBroker?.serverName === 'Exness-Official-API' ||
            cachedBroker?.connectionMethod === 'exness_api'
              ? 'exness_api'
              : 'metaapi';
          const baseHydratedLogin =
            loadedBroker?.accountLogin || cachedBroker?.accountLogin || '';
          const baseHydratedServer =
            loadedBroker?.serverName || cachedBroker?.serverName || 'Exness-MT5Real10';
          const baseHydratedType =
            loadedBroker?.accountType || cachedBroker?.accountType || 'REAL';

          if (loadedBroker || cachedBroker) {
            setBrokerProfile((prev) => ({
              ...prev,
              ...(cachedBroker || {}),
              ...(loadedBroker || {}),
              connectionMethod: baseHydratedMethod,
              connected: Boolean(cachedBroker?.connected),
            }));
          }

          if (idToken) {
            try {
              const restoreRes = await fetch('/api/exness/restore', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  Authorization: `Bearer ${idToken}`,
                },
                body: JSON.stringify({
                  sessionKey: sessionKeyRef.current,
                  accountLogin: baseHydratedLogin,
                  serverName: baseHydratedServer,
                  connectionMethod: baseHydratedMethod,
                  accountType: baseHydratedType,
                }),
              });
              const restoreData = await safeParseJson<Record<string, any>>(restoreRes);
              if (restoreRes.ok && restoreData?.connected) {
                if (typeof restoreData.sessionKey === 'string' && restoreData.sessionKey) {
                  sessionKeyRef.current = restoreData.sessionKey;
                  localStorage.setItem('miratrade_exness_session_key', restoreData.sessionKey);
                }
                const restoredMethod: 'metaapi' | 'exness_api' =
                  restoreData.connectionMethod === 'exness_api' ? 'exness_api' : 'metaapi';
                const restoredType: 'REAL' | 'TRIAL' =
                  restoreData.accountType === 'TRIAL' ? 'TRIAL' : 'REAL';
                const restoredProfile: BrokerProfile = {
                  id: loadedBroker?.id || cachedBroker?.id || 'exness-primary',
                  brokerName: 'Exness',
                  connectionMethod: restoredMethod,
                  label: `Exness #${restoreData.accountLogin || baseHydratedLogin}`,
                  serverName:
                    restoreData.serverName ||
                    (restoredMethod === 'exness_api' ? 'Exness-Official-API' : baseHydratedServer),
                  accountLogin: String(restoreData.accountLogin || baseHydratedLogin),
                  accountType: restoredType,
                  bridgeEndpoint:
                    restoreData.bridgeEndpoint ||
                    restoreData.gatewayUrl ||
                    loadedBroker?.bridgeEndpoint ||
                    cachedBroker?.bridgeEndpoint ||
                    '',
                  exnessEmail:
                    cachedBroker?.exnessEmail || fbUser.email?.trim().toLowerCase() || '',
                  metaApiAccountId: restoreData.metaApiAccountId,
                  region: restoreData.region,
                  accessPoint: restoreData.accessPoint,
                  accountName: restoreData.accountName,
                  connected: true,
                  activated: true,
                  partnerRegistered: Boolean(
                    restoreData.realTradeAllowed || cachedBroker?.partnerRegistered
                  ),
                  firstDeposit100Confirmed:
                    Number(restoreData.balance ?? 0) >= 100 ||
                    Boolean(cachedBroker?.firstDeposit100Confirmed),
                  balance: Number(restoreData.balance ?? 0),
                  equity: Number(restoreData.equity ?? restoreData.balance ?? 0),
                  margin: Number(restoreData.margin ?? 0),
                  freeMargin: Number(restoreData.freeMargin ?? restoreData.equity ?? 0),
                  marginLevel: Number(restoreData.marginLevel ?? 1000),
                  leverage: String(restoreData.leverage || '1:200'),
                  currency: String(restoreData.currency || 'USD'),
                };
                setBrokerProfile(restoredProfile);
                setExnessError(null);
                saveNonSecretBrokerCache(fbUser.uid, restoredProfile);
                const wantsExness =
                  savedLocalMode === 'exness_bridge' ||
                  profile?.activeMode === 'exness_bridge' ||
                  Boolean(cachedBroker?.connected);
                setActiveMode(wantsExness ? 'exness_bridge' : 'demo');
              } else {
                setBrokerProfile((prev) => {
                  const disconnected: BrokerProfile = { ...prev, connected: false };
                  saveNonSecretBrokerCache(fbUser.uid, disconnected);
                  return disconnected;
                });
                setActiveMode('demo');
              }
            } catch {
              // ignore transient restore failure; preserve local non-secret fields
            }
          }
        } catch (err) {
          console.error('Cloud hydration error:', err);
        }
      } else {
        firebaseTokenRef.current = '';
        setReferralRecord(null);
        setServerReferralCheck(null);
        setReferralHydrated(false);
        setBrokerPositions([]);
        prevBrokerPosMapRef.current = {};
        setBrokerProfile((prev) => ({ ...prev, connected: false }));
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
    const unsub = subscribeMyReferralVerification(user.uid, (record) => {
      if (!cancelled) {
        setReferralRecord(record);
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

  const appendRiskLog = useCallback(
    async (
      eventType: RiskLogEntry['eventType'],
      severity: RiskLogEntry['severity'],
      message: string
    ) => {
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

  // Keep list of secondary bot symbols available to quote poller without recreating interval
  const allBotSymbolsRef = useRef<string[]>([]);
  useEffect(() => {
    allBotSymbolsRef.current = activeBots.filter((b) => b.running).map((b) => b.config.symbol);
  }, [activeBots]);

  // Fetch initial candles on symbol or timeframe change (Express backend -> client-side fallback)
  useEffect(() => {
    let cancelled = false;
    const loadCandles = async () => {
      try {
        const data = await fetchMarketCandlesResilient(config.symbol, timeframe, 200);
        if (!cancelled && data.candles.length > 0) {
          candlesBySymbolRef.current[config.symbol] = data.candles;
          setCandles(data.candles);
        }
      } catch (err) {
        console.error('Failed to fetch candles:', err);
      }
    };
    void loadCandles();
    return () => {
      cancelled = true;
    };
  }, [config.symbol, timeframe]);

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
          const map: Record<string, MarketQuote> = {};
          for (const q of qList) map[q.symbol] = q;
          setQuotes(map);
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

  // Merge live quote into the latest candle smoothly & roll into new timeframe bucket when needed
  const activeQuote = quotes[config.symbol];
  const meta = getSymbolMeta(config.symbol, activeQuote?.mid);
  const currentMid = activeQuote?.mid ?? candles[candles.length - 1]?.close ?? meta.basePrice;
  const currentBid = activeQuote?.bid ?? Number((currentMid - (meta.typicalSpreadPoints * meta.pointSize) / 2).toFixed(meta.decimals));
  const currentAsk = activeQuote?.ask ?? Number((currentMid + (meta.typicalSpreadPoints * meta.pointSize) / 2).toFixed(meta.decimals));
  const currentSpread = activeQuote?.spreadPoints ?? meta.typicalSpreadPoints;

  useEffect(() => {
    if (!activeQuote || candles.length === 0) return;
    setCandles((prev) => {
      if (prev.length === 0) return prev;
      const last = prev[prev.length - 1];
      const nextClose = activeQuote.mid;
      const stepSec = TF_SECONDS[timeframe] || 900;
      const quoteBucket = Math.floor(Math.floor(activeQuote.timestamp / 1000) / stepSec) * stepSec;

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
    () => closedTrades.filter((tr) => (tr.mode || 'demo') === activeMode),
    [activeMode, closedTrades]
  );

  // Account Equity, Floating PnL & Daily Drawdown (strictly isolated by activeMode)
  const demoFloatingPnl = useMemo(() => {
    return demoOpenPositions.reduce((sum, pos) => {
      const q = quotes[pos.symbol];
      const mark = q ? (pos.side === 'BUY' ? q.bid : q.ask) : pos.currentPrice;
      return sum + calculatePositionPnl(pos.symbol, pos.side, pos.lot, pos.entryPrice, mark);
    }, 0);
  }, [demoOpenPositions, quotes]);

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

  const isExnessActiveView = activeMode === 'exness_bridge' && brokerConnected;
  const floatingPnl = isExnessActiveView ? brokerFloatingPnl : demoFloatingPnl;
  const baseBalance = isExnessActiveView ? brokerBalance : demoBalance;
  const totalEquity = isExnessActiveView
    ? Number(brokerEquity.toFixed(2))
    : Number((demoBalance + demoFloatingPnl).toFixed(2));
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

  const effectiveDailyTargetUsd = useMemo(
    () => resolveDailyTargetUsd(config, baseBalance),
    [baseBalance, config]
  );

  // Smart Protection Evaluation
  const protection = useMemo(
    () =>
      evaluateSmartProtection(
        config,
        Date.now(),
        currentSpread,
        dailyDrawdownPct,
        effectiveNewsEvents,
        dailyRealizedPnl,
        baseBalance
      ),
    [baseBalance, config, currentSpread, dailyDrawdownPct, dailyRealizedPnl, effectiveNewsEvents]
  );

  const runningBots = useMemo(() => activeBots.filter((b) => b.running), [activeBots]);
  const anyBotRunning = runningBots.length > 0;

  // Projected Dynamic Grid Levels (anchored to active cycle entry if positions are open in active view)
  const gridProjection = useMemo(() => {
    const activeSymPositions = displayedOpenPositions.filter((p) => p.symbol === config.symbol);
    const activeBot = runningBots.find(
      (b) =>
        b.config.symbol === config.symbol &&
        (b.executionMode || 'demo') === activeMode
    );
    const lockedAnchor =
      activeSymPositions.length > 0
        ? (activeBot ? cycleAnchorByBotRef.current[activeBot.id] : undefined) ||
          activeSymPositions[0].entryPrice
        : undefined;
    return computeProjectedGridLevels(config, currentMid, candles, displayedOpenPositions, lockedAnchor);
  }, [activeMode, config, currentMid, candles, displayedOpenPositions, runningBots]);

  // Keep candles cache updated for active symbol & fetch candles for all symbols used by running bots
  useEffect(() => {
    if (candles.length > 0) {
      candlesBySymbolRef.current[config.symbol] = candles;
    }
  }, [candles, config.symbol]);

  const extraBotSymbolsKey = useMemo(() => {
    const syms = new Set<string>();
    for (const bot of runningBots) {
      if (bot.config.symbol !== config.symbol) {
        syms.add(bot.config.symbol);
      }
    }
    return Array.from(syms).sort().join(',');
  }, [config.symbol, runningBots]);

  useEffect(() => {
    if (!extraBotSymbolsKey) return;
    let cancelled = false;
    const symbolsToFetch = extraBotSymbolsKey.split(',').filter(Boolean);

    const fetchAll = async () => {
      await Promise.all(
        symbolsToFetch.map(async (sym) => {
          try {
            const data = await fetchMarketCandlesResilient(sym, timeframe, 200);
            if (!cancelled && data.candles.length > 0) {
              candlesBySymbolRef.current[sym] = data.candles;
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
  }, [extraBotSymbolsKey, timeframe]);
  const isAdminUser = Boolean(
    user?.emailVerified && user.email?.trim().toLowerCase() === ADMIN_EMAIL
  );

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

  const realTradeUnlocked =
    Boolean(user) &&
    (isAdminUser ||
      referralStatus === 'APPROVED' ||
      (referralStatus === 'AUTO_VERIFIED' &&
        (!brokerProfile.connected ||
          brokerProfile.accountType === 'TRIAL' ||
          Number(brokerProfile.balance ?? 0) >= 100)));

  useEffect(() => {
    if (
      (referralHydrated || isAdminUser) &&
      activeMode === 'exness_bridge' &&
      brokerProfile.accountType !== 'TRIAL' &&
      !realTradeUnlocked
    ) {
      setActiveMode('demo');
    }
  }, [activeMode, brokerProfile.accountType, isAdminUser, realTradeUnlocked, referralHydrated]);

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
              : protection.reasonCode === 'NO_TRADING_WINDOW'
                ? 'NO_TRADE_WINDOW'
                : 'NEWS_PAUSE',
        protection.reasonCode === 'DAILY_PROFIT_TARGET' ? 'INFO' : 'WARNING',
        protection.reasonCode === 'DAILY_PROFIT_TARGET'
          ? `${t(language, 'dailyTargetReachedStatus')} (+$${dailyRealizedPnl.toFixed(2)})`
          : `${t(language, 'protectionLocked')} (${protection.reasonCode}${protection.activeEventTitle ? `: ${protection.activeEventTitle}` : ''})`
      );
    }
    prevLockRef.current = protection.isLocked;
  }, [anyBotRunning, appendRiskLog, dailyRealizedPnl, language, protection, showToast]);

  // Mark-to-market update & TP hit evaluation strictly for DEMO simulated positions only
  // (Exness Real/Trial positions are reconciled directly from Exness server snapshots)
  useEffect(() => {
    if (demoOpenPositions.length === 0) return;

    const nextDemoOpen: OpenPosition[] = [];
    const newlyClosed: ClosedTrade[] = [];
    const closedPosIds: string[] = [];
    let balanceDelta = 0;
    let changed = false;

    for (const pos of demoOpenPositions) {
      const q = quotes[pos.symbol];
      const mark = q ? (pos.side === 'BUY' ? q.bid : q.ask) : pos.currentPrice;
      const pnl = calculatePositionPnl(pos.symbol, pos.side, pos.lot, pos.entryPrice, mark);
      const hitSl =
        pos.stopLoss > 0 &&
        ((pos.side === 'BUY' && mark <= pos.stopLoss) ||
          (pos.side === 'SELL' && mark >= pos.stopLoss));
      const hitTp =
        (pos.side === 'BUY' && mark >= pos.takeProfit) ||
        (pos.side === 'SELL' && mark <= pos.takeProfit);

      if (hitSl || hitTp) {
        changed = true;
        balanceDelta += pnl;
        closedPosIds.push(pos.id);
        newlyClosed.push({
          id: `${pos.id}-close-${crypto.randomUUID().slice(0, 6)}`,
          symbol: pos.symbol,
          side: pos.side,
          lot: pos.lot,
          entryPrice: pos.entryPrice,
          exitPrice: mark,
          pnl,
          gridLevel: pos.gridLevel,
          openedAt: pos.openedAt,
          closedAt: Date.now(),
          reason: hitSl ? 'STOP_LOSS' : 'TP_HIT',
          botId: pos.botId,
          mode: 'demo',
        });
      } else {
        if (mark !== pos.currentPrice || pnl !== pos.unrealizedPnl) {
          changed = true;
        }
        nextDemoOpen.push({ ...pos, currentPrice: mark, unrealizedPnl: pnl });
      }
    }

    if (changed) {
      setOpenPositions(nextDemoOpen);
    }
    if (newlyClosed.length > 0) {
      const nextBalance = Number((demoBalance + balanceDelta).toFixed(2));
      setClosedTrades((c) => [...newlyClosed, ...c]);
      setDemoBalance(nextBalance);
      notifyClosedOrders(newlyClosed);
      if (user) {
        for (const posId of closedPosIds) {
          void deleteOpenPositionFromCloud(posId);
        }
        for (const tr of newlyClosed) {
          void saveClosedTradeToCloud(tr);
        }
        syncUserProfile({ demoBalance: nextBalance });
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeQuote?.timestamp]);

  // Multi-Bot Intelligent Market Analysis & Strict Per-Bot Execution Engine (Demo vs Real Exness)
  useEffect(() => {
    if (runningBots.length === 0) return;

    const now = Date.now();
    const CYCLE_COOLDOWN_MS = 60_000;
    const GRID_LEVEL_COOLDOWN_MS = 45_000;
    const CUSTOM_COOLDOWN_MS = 30_000;
    const ERROR_COOLDOWN_MS = 60_000;
    const newDemoEntries: OpenPosition[] = [];

    const startOfDay = new Date();
    startOfDay.setHours(0, 0, 0, 0);
    const todayStartMs = startOfDay.getTime();
    const demoDailyRealized = closedTrades.reduce(
      (acc, tr) => ((tr.mode || 'demo') === 'demo' && tr.closedAt >= todayStartMs ? acc + tr.pnl : acc),
      0
    );
    const brokerDailyRealized = closedTrades.reduce(
      (acc, tr) => (tr.mode === 'exness_bridge' && tr.closedAt >= todayStartMs ? acc + tr.pnl : acc),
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
      }
    ) => {
      if (inFlightBrokerOrderRef.current[bot.id]) return;
      const lastErrAt = brokerOrderErrorCooldownRef.current[bot.id] || 0;
      if (Date.now() - lastErrAt < ERROR_COOLDOWN_MS) return;

      inFlightBrokerOrderRef.current[bot.id] = true;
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
            sessionKey: sessionKeyRef.current,
            symbol: params.symbol,
            side: params.side,
            volumeLot: params.lot,
            price: params.price,
            takeProfit: params.takeProfit,
            stopLoss: params.stopLoss > 0 ? params.stopLoss : undefined,
            riskState: params.riskState,
          }),
        });
        const data = await safeParseJson<{
          executed?: boolean;
          orderId?: string;
          positionId?: string;
          resolvedSymbol?: string;
          error?: string;
        }>(res);

        if (!res.ok || !data?.executed) {
          brokerOrderErrorCooldownRef.current[bot.id] = Date.now();
          const errText =
            data?.error ||
            (language === 'id'
              ? 'Order Exness ditolak oleh broker.'
              : 'Exness order rejected by broker.');
          showToast(errText);
          void appendRiskLog('BOT_START', 'WARNING', `${params.symbol} (Exness Real): ${errText}`);
          return;
        }

        const brokerPosId = String(data.positionId || data.orderId || '');
        if (brokerPosId) {
          brokerPosBotMapRef.current[brokerPosId] = bot.id;
        }
        const resolvedLabel = data.resolvedSymbol || params.symbol;
        const msg =
          params.logMessage ||
          `${resolvedLabel} ${params.side} ${params.lot} lot eksekusi ke Exness #${brokerProfile.accountLogin}`;
        void appendRiskLog('BOT_START', 'INFO', msg);
        showToast(
          language === 'id'
            ? `Order Real terkirim ke Exness #${brokerProfile.accountLogin} (${resolvedLabel} ${params.side})`
            : `Real order executed on Exness #${brokerProfile.accountLogin} (${resolvedLabel} ${params.side})`
        );
        void syncExnessSnapshot();
      } catch (err) {
        brokerOrderErrorCooldownRef.current[bot.id] = Date.now();
        const errMsg = err instanceof Error ? err.message : 'Network error';
        showToast(errMsg);
      } finally {
        inFlightBrokerOrderRef.current[bot.id] = false;
      }
    };

    for (const bot of runningBots) {
      const botMode: ExecutionMode = bot.executionMode === 'exness_bridge' ? 'exness_bridge' : 'demo';
      if (botMode === 'exness_bridge') {
        const canRunBroker =
          brokerProfile.connected &&
          (brokerProfile.accountType === 'TRIAL' || realTradeUnlocked);
        if (!canRunBroker) continue;
        if (inFlightBrokerOrderRef.current[bot.id]) continue;
      }

      const botCfg = bot.config;
      const q = quotes[botCfg.symbol];
      const botMeta = getSymbolMeta(botCfg.symbol, q?.mid);
      const symMid =
        q?.mid ??
        (botCfg.symbol === config.symbol ? currentMid : botMeta.basePrice);
      const symSpread = q?.spreadPoints ?? botMeta.typicalSpreadPoints;
      const symBid =
        q?.bid ??
        Number((symMid - (symSpread * botMeta.pointSize) / 2).toFixed(botMeta.decimals));
      const symAsk =
        q?.ask ??
        Number((symMid + (symSpread * botMeta.pointSize) / 2).toFixed(botMeta.decimals));

      const modePool = botMode === 'exness_bridge' ? brokerPositions : demoOpenPositions;
      const botPositions = modePool.filter(
        (p) => p.botId === bot.id || (!p.botId && p.symbol === botCfg.symbol)
      );

      // Track cycle completion -> reset anchor and start post-close cooldown
      if (botPositions.length === 0) {
        if (hadOpenPosByBotRef.current[bot.id]) {
          hadOpenPosByBotRef.current[bot.id] = false;
          delete cycleAnchorByBotRef.current[bot.id];
          lastCycleCloseTimeByBotRef.current[bot.id] = now;
        }
      } else {
        hadOpenPosByBotRef.current[bot.id] = true;
        if (!cycleAnchorByBotRef.current[bot.id]) {
          cycleAnchorByBotRef.current[bot.id] = botPositions[0].entryPrice;
        }
      }

      const botProtection = evaluateSmartProtection(
        botCfg,
        now,
        symSpread,
        botMode === 'exness_bridge' ? brokerDrawdownPct : demoDrawdownPct,
        effectiveNewsEvents,
        botMode === 'exness_bridge' ? brokerDailyRealized : demoDailyRealized,
        botMode === 'exness_bridge' ? brokerBalance : demoBalance
      );
      if (botProtection.isLocked) continue;

      const baseSymCandles =
        botCfg.symbol === config.symbol ? candles : candlesBySymbolRef.current[botCfg.symbol] || [];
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

      const tpDist = botCfg.takeProfitPoints * botMeta.pointSize;
      const slDist = (botCfg.stopLossPoints || 0) * botMeta.pointSize;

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
          const takeProfit = Number(
            (customState.signal === 'BUY' ? entry + tpDist : entry - tpDist).toFixed(botMeta.decimals)
          );
          const stopLoss =
            slDist > 0
              ? Number(
                  (customState.signal === 'BUY' ? entry - slDist : entry + slDist).toFixed(botMeta.decimals)
                )
              : 0;

          if (botMode === 'exness_bridge') {
            void submitBrokerOrder(bot, {
              symbol: botCfg.symbol,
              side: customState.signal,
              lot: botCfg.baseVolumeLot,
              price: entry,
              takeProfit,
              stopLoss,
              gridLevel: nextLevel,
              riskState: botProtection,
            });
          } else {
            const uid = crypto.randomUUID().slice(0, 8);
            newDemoEntries.push({
              id: `pos-${now}-${customState.signal}${nextLevel}-${uid}`,
              botId: bot.id,
              symbol: botCfg.symbol,
              side: customState.signal,
              lot: botCfg.baseVolumeLot,
              entryPrice: entry,
              currentPrice: entry,
              takeProfit,
              stopLoss,
              gridLevel: nextLevel,
              unrealizedPnl: 0,
              openedAt: now,
              mode: 'demo',
            });
          }
        }
        continue;
      }

      // GRID BOT: Wait for genuine multi-factor market setup before starting any new cycle
      if (botPositions.length === 0) {
        const lastCloseAt = lastCycleCloseTimeByBotRef.current[bot.id] || 0;
        if (now - lastCloseAt < CYCLE_COOLDOWN_MS) {
          continue;
        }

        const analysis = analyzeMarketForEntry(botCfg, liveCandles, symMid);
        if (!analysis.signal) {
          continue;
        }

        const entry = analysis.signal === 'BUY' ? symAsk : symBid;
        lastOrderTimeByBotRef.current[bot.id] = now;
        const takeProfit = Number(
          (analysis.signal === 'BUY' ? entry + tpDist : entry - tpDist).toFixed(botMeta.decimals)
        );
        const stopLoss =
          slDist > 0
            ? Number(
                (analysis.signal === 'BUY' ? entry - slDist : entry + slDist).toFixed(botMeta.decimals)
              )
            : 0;
        const entryReason = `${botCfg.symbol} ${analysis.signal} (${analysis.score}%) — ${
          language === 'id' ? analysis.reasonId : analysis.reasonEn
        }`;

        if (botMode === 'exness_bridge') {
          void submitBrokerOrder(bot, {
            symbol: botCfg.symbol,
            side: analysis.signal,
            lot: botCfg.baseVolumeLot,
            price: entry,
            takeProfit,
            stopLoss,
            gridLevel: 1,
            riskState: botProtection,
            logMessage: entryReason,
          });
        } else {
          const uid = crypto.randomUUID().slice(0, 8);
          cycleAnchorByBotRef.current[bot.id] = entry;
          hadOpenPosByBotRef.current[bot.id] = true;
          void appendRiskLog('BOT_START', 'INFO', entryReason);
          newDemoEntries.push({
            id: `pos-${now}-${analysis.signal}1-${uid}`,
            botId: bot.id,
            symbol: botCfg.symbol,
            side: analysis.signal,
            lot: botCfg.baseVolumeLot,
            entryPrice: entry,
            currentPrice: entry,
            takeProfit,
            stopLoss,
            gridLevel: 1,
            unrealizedPnl: 0,
            openedAt: now,
            mode: 'demo',
          });
        }
        continue;
      }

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
        cycleAnchorByBotRef.current[bot.id]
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
        const takeProfit = Number(
          (lvl.side === 'BUY' ? entry + tpDist : entry - tpDist).toFixed(botMeta.decimals)
        );
        const stopLoss =
          slDist > 0
            ? Number((lvl.side === 'BUY' ? entry - slDist : entry + slDist).toFixed(botMeta.decimals))
            : 0;

        if (botMode === 'exness_bridge') {
          void submitBrokerOrder(bot, {
            symbol: botCfg.symbol,
            side: lvl.side,
            lot: lvl.lot,
            price: entry,
            takeProfit,
            stopLoss,
            gridLevel: lvl.level,
            riskState: botProtection,
          });
        } else {
          const uid = crypto.randomUUID().slice(0, 8);
          newDemoEntries.push({
            id: `pos-${now}-${lvl.side}${lvl.level}-${uid}`,
            botId: bot.id,
            symbol: botCfg.symbol,
            side: lvl.side,
            lot: lvl.lot,
            entryPrice: entry,
            currentPrice: entry,
            takeProfit,
            stopLoss,
            gridLevel: lvl.level,
            unrealizedPnl: 0,
            openedAt: now,
            mode: 'demo',
          });
        }
        break;
      }
    }

    if (newDemoEntries.length > 0) {
      const uniqueEntries = newDemoEntries.filter(
        (entry) =>
          !demoOpenPositions.some(
            (p) =>
              p.botId === entry.botId &&
              p.symbol === entry.symbol &&
              p.side === entry.side &&
              p.gridLevel === entry.gridLevel
          )
      );
      if (uniqueEntries.length > 0) {
        setOpenPositions((prev) => [...prev, ...uniqueEntries]);
        if (user) {
          for (const entry of uniqueEntries) {
            void saveOpenPositionToCloud(entry);
          }
        }
      }
    }
  }, [
    brokerBalance,
    brokerFloatingPnl,
    brokerPositions,
    brokerProfile.accountLogin,
    brokerProfile.accountType,
    brokerProfile.connected,
    candles,
    closedTrades,
    config.symbol,
    currentMid,
    demoBalance,
    demoFloatingPnl,
    demoOpenPositions,
    effectiveNewsEvents,
    language,
    quotes,
    realTradeUnlocked,
    runningBots,
    showToast,
  ]);

  const activeQuota = PLAN_QUOTAS[planId];
  const traderAccountsUsed = 1 + (brokerProfile.connected || brokerProfile.activated ? 1 : 0);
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

        const res = await fetch('/api/exness/verify-referral', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${idToken}`,
          },
          body: JSON.stringify({
            exnessEmail: cleanEmail,
            accountLogin: cleanLogin,
            sessionKey: sessionKeyRef.current,
          }),
        });

        const data = await safeParseJson<ServerReferralCheckResponse & { error?: string }>(res);
        if (data && res.ok) {
          setServerReferralCheck(data);
        }

        if (data?.status === 'AUTO_VERIFIED' || data?.status === 'APPROVED') {
          setBrokerProfile((prev) => ({
            ...prev,
            exnessEmail: cleanEmail,
            accountLogin: cleanLogin || prev.accountLogin,
            partnerRegistered: true,
            firstDeposit100Confirmed: true,
          }));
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
          partnerNote: data?.partnerNote || '',
        });

        setBrokerProfile((prev) => ({
          ...prev,
          exnessEmail: cleanEmail,
          accountLogin: cleanLogin || prev.accountLogin,
        }));

        showToast(
          data?.partnerNote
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
    [brokerProfile.serverName, language, showToast]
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
    }) => {
      if (!user) return;
      const nextExpiresAt = overrides?.subscriptionExpiresAtMs ?? subscriptionExpiresAtMs;
      const nextFirstLive = overrides?.firstLiveConnectedAtMs ?? firstLiveConnectedAtMs;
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
      });
    },
    [
      activeMode,
      aiAgentUsedCount,
      aiUsageDate,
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

  const handleSelectExecutionMode = useCallback(
    (mode: ExecutionMode) => {
      if (mode === 'exness_bridge' && brokerProfile.accountType !== 'TRIAL' && !realTradeUnlocked) {
        showToast(t(language, 'mustVerifyReferralError'));
        setActiveTab('exness');
        return;
      }
      setActiveMode(mode);
      if (user) {
        localStorage.setItem(`miratrade_active_mode_${user.uid}`, mode);
        syncUserProfile({ activeMode: mode });
      }
    },
    [brokerProfile.accountType, language, realTradeUnlocked, showToast, syncUserProfile, user]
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
    const canDefaultExness =
      activeMode === 'exness_bridge' &&
      brokerProfile.connected &&
      (brokerProfile.accountType === 'TRIAL' || realTradeUnlocked);
    setDraftExecutionMode(canDefaultExness ? 'exness_bridge' : 'demo');
    setExpandedBotId(null);
    setShowBotCreator(true);
  };

  const handleLaunchDraftBot = () => {
    if (
      draftExecutionMode === 'exness_bridge' &&
      (!brokerProfile.connected ||
        (brokerProfile.accountType !== 'TRIAL' && !realTradeUnlocked))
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
    const newBot: ActiveBot = {
      id: `bot-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      config: {
        ...config,
        id:
          config.id === 'default-xauusd-grid'
            ? `cfg-${config.symbol}-${Date.now()}`
            : config.id,
      },
      running: true,
      startedAt: Date.now(),
      executionMode: draftExecutionMode,
    };
    setActiveBots((prev) => [...prev, newBot]);
    setActiveMode(draftExecutionMode);
    if (user) {
      localStorage.setItem(`miratrade_active_mode_${user.uid}`, draftExecutionMode);
      syncUserProfile({ activeMode: draftExecutionMode });
      void saveActiveBotToCloud(newBot);
    }
    setHasStartedFirstBot(true);
    localStorage.setItem('aurum_first_bot', '1');
    setShowBotCreator(false);
    setExpandedBotId(null);
    if (
      draftExecutionMode === 'exness_bridge' &&
      brokerProfile.connected &&
      brokerProfile.connectionMethod !== 'exness_api'
    ) {
      void fetch('/api/exness/lifecycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionKey: sessionKeyRef.current, action: 'deploy' }),
      });
    }
    const accLabel =
      draftExecutionMode === 'exness_bridge'
        ? `Exness #${brokerProfile.accountLogin}`
        : 'Demo';
    void appendRiskLog(
      'BOT_START',
      'INFO',
      config.botType === 'CUSTOM'
        ? `Custom Bot [${accLabel}] started on ${config.symbol} (${formatCustomRuleSummary(config.customRule || DEFAULT_CUSTOM_RULE)}, ${config.baseVolumeLot} lot)`
        : `Grid Bot [${accLabel}] started on ${config.symbol} (${config.direction}, ${config.baseVolumeLot} lot / ${config.gridLevels} levels)`
    );
  };

  const handleChangeBotExecutionMode = (botId: string, nextMode: ExecutionMode) => {
    if (
      nextMode === 'exness_bridge' &&
      (!brokerProfile.connected ||
        (brokerProfile.accountType !== 'TRIAL' && !realTradeUnlocked))
    ) {
      showToast(t(language, 'mustVerifyReferralError'));
      setActiveTab('exness');
      return;
    }
    setActiveBots((prev) =>
      prev.map((b) => {
        if (b.id !== botId) return b;
        const updated: ActiveBot = { ...b, executionMode: nextMode };
        if (user) void saveActiveBotToCloud(updated);
        return updated;
      })
    );
    handleSelectExecutionMode(nextMode);
    showToast(
      nextMode === 'exness_bridge'
        ? `${t(language, 'tradingOnLabel')}: Exness #${brokerProfile.accountLogin}`
        : `${t(language, 'tradingOnLabel')}: ${t(language, 'accountDemoOption')}`
    );
  };

  const handleStopBot = (botId: string) => {
    const target = activeBots.find((b) => b.id === botId);
    const remaining = activeBots.filter((b) => b.id !== botId);
    setActiveBots(remaining);
    if (user) {
      void deleteActiveBotFromCloud(botId);
    }
    if (expandedBotId === botId) setExpandedBotId(null);
    const remainingBrokerBots = remaining.filter(
      (b) => b.running && b.executionMode === 'exness_bridge'
    );
    if (
      remainingBrokerBots.length === 0 &&
      brokerProfile.connected &&
      brokerProfile.connectionMethod !== 'exness_api'
    ) {
      void fetch('/api/exness/lifecycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionKey: sessionKeyRef.current, action: 'undeploy' }),
      });
    }
    if (target) {
      void appendRiskLog(
        'BOT_STOP',
        'INFO',
        `${target.config.botType === 'CUSTOM' ? 'Custom Bot' : 'Grid Bot'} stopped on ${target.config.symbol}`
      );
    }
  };

  const handleUpdateActiveBotConfig = (botId: string, nextCfg: BotConfig) => {
    setActiveBots((prev) =>
      prev.map((b) => {
        if (b.id !== botId) return b;
        const updated = { ...b, config: nextCfg };
        if (user) void saveActiveBotToCloud(updated);
        return updated;
      })
    );
    setConfig(nextCfg);
  };

  const handleToggleDailyTarget = () => {
    const nextEnabled = !Boolean(config.dailyTargetEnabled);
    const targetUnit = config.dailyTargetUnit === 'PCT' ? 'PCT' : 'USD';
    const targetAmt = Number(config.dailyTargetUsd ?? 50);
    const targetPct = Number(config.dailyTargetPct ?? 5);
    const resolvedUsd = resolveDailyTargetUsd(config, baseBalance);
    setConfig((prev) => ({ ...prev, dailyTargetEnabled: nextEnabled }));
    setActiveBots((prev) =>
      prev.map((b) => {
        const updated: ActiveBot = {
          ...b,
          config: {
            ...b.config,
            dailyTargetEnabled: nextEnabled,
            dailyTargetUnit: b.config.dailyTargetUnit ?? targetUnit,
            dailyTargetUsd: b.config.dailyTargetUsd ?? targetAmt,
            dailyTargetPct: b.config.dailyTargetPct ?? targetPct,
          },
        };
        if (user) void saveActiveBotToCloud(updated);
        return updated;
      })
    );
    showToast(
      `${t(language, 'dailyTargetTitle')}: ${
        nextEnabled
          ? targetUnit === 'PCT'
            ? `ON (${targetPct}% / $${resolvedUsd.toFixed(0)})`
            : `ON ($${resolvedUsd.toFixed(0)})`
          : 'OFF'
      }`
    );
  };

  const handleClosePosition = async (posId: string) => {
    const demoTarget = demoOpenPositions.find((p) => p.id === posId);
    if (demoTarget) {
      const q = quotes[demoTarget.symbol];
      const mark = q ? (demoTarget.side === 'BUY' ? q.bid : q.ask) : demoTarget.currentPrice;
      const pnl = calculatePositionPnl(
        demoTarget.symbol,
        demoTarget.side,
        demoTarget.lot,
        demoTarget.entryPrice,
        mark
      );

      const closedItem: ClosedTrade = {
        id: `${demoTarget.id}-manual-${crypto.randomUUID().slice(0, 6)}`,
        symbol: demoTarget.symbol,
        side: demoTarget.side,
        lot: demoTarget.lot,
        entryPrice: demoTarget.entryPrice,
        exitPrice: mark,
        pnl,
        gridLevel: demoTarget.gridLevel,
        openedAt: demoTarget.openedAt,
        closedAt: Date.now(),
        reason: 'SMART_CLOSE',
        botId: demoTarget.botId,
        mode: 'demo',
      };
      const nextBalance = Number((demoBalance + pnl).toFixed(2));
      setOpenPositions((prev) => prev.filter((p) => p.id !== posId));
      setClosedTrades((c) => [closedItem, ...c]);
      setDemoBalance(nextBalance);
      notifyClosedOrders([closedItem]);
      if (user) {
        void deleteOpenPositionFromCloud(posId);
        void saveClosedTradeToCloud(closedItem);
        syncUserProfile({ demoBalance: nextBalance });
      }
      return;
    }

    const brokerTarget = brokerPositions.find((p) => p.id === posId);
    if (!brokerTarget) return;
    const brokerPosId = brokerTarget.brokerPositionId || posId.replace(/^broker-/, '');
    try {
      const res = await fetch('/api/exness/close', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionKey: sessionKeyRef.current,
          positionId: brokerPosId,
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
        reason: 'SMART_CLOSE',
        botId: brokerTarget.botId,
        mode: 'exness_bridge',
      };
      delete prevBrokerPosMapRef.current[brokerPosId];
      setBrokerPositions((prev) => prev.filter((p) => p.id !== posId));
      setClosedTrades((c) => [closedItem, ...c]);
      notifyClosedOrders([closedItem]);
      if (user) {
        void saveClosedTradeToCloud(closedItem);
      }
      void syncExnessSnapshot();
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Close position error');
    }
  };

  const handleKillSwitch = () => {
    const botsToDelete = [...activeBots];
    const demoToClose = [...demoOpenPositions];
    const brokerToClose = [...brokerPositions];
    setActiveBots([]);
    setExpandedBotId(null);
    setShowBotCreator(false);
    if (user) {
      for (const b of botsToDelete) {
        void deleteActiveBotFromCloud(b.id);
      }
    }
    if (demoToClose.length > 0) {
      let totalPnl = 0;
      const closed: ClosedTrade[] = demoToClose.map((pos) => {
        const q = quotes[pos.symbol];
        const mark = q ? (pos.side === 'BUY' ? q.bid : q.ask) : pos.currentPrice;
        const pnl = calculatePositionPnl(pos.symbol, pos.side, pos.lot, pos.entryPrice, mark);
        totalPnl += pnl;
        return {
          id: `${pos.id}-kill-${crypto.randomUUID().slice(0, 6)}`,
          symbol: pos.symbol,
          side: pos.side,
          lot: pos.lot,
          entryPrice: pos.entryPrice,
          exitPrice: mark,
          pnl,
          gridLevel: pos.gridLevel,
          openedAt: pos.openedAt,
          closedAt: Date.now(),
          reason: 'KILL_SWITCH',
          botId: pos.botId,
          mode: 'demo',
        };
      });
      const nextBalance = Number((demoBalance + totalPnl).toFixed(2));
      setOpenPositions([]);
      setClosedTrades((c) => [...closed, ...c]);
      setDemoBalance(nextBalance);
      notifyClosedOrders(closed);
      if (user) {
        for (const pos of demoToClose) {
          void deleteOpenPositionFromCloud(pos.id);
        }
        for (const tr of closed) {
          void saveClosedTradeToCloud(tr);
        }
        syncUserProfile({ demoBalance: nextBalance });
      }
    }
    if (brokerToClose.length > 0) {
      void Promise.all(
        brokerToClose.map((pos) =>
          fetch('/api/exness/close', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              sessionKey: sessionKeyRef.current,
              positionId: pos.brokerPositionId || pos.id.replace(/^broker-/, ''),
            }),
          }).catch(() => null)
        )
      ).then(() => {
        void syncExnessSnapshot();
      });
    }
    if (
      brokerProfile.connected &&
      brokerProfile.connectionMethod !== 'exness_api'
    ) {
      void fetch('/api/exness/lifecycle', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionKey: sessionKeyRef.current, action: 'undeploy' }),
      });
    }
    void appendRiskLog('BOT_STOP', 'CRITICAL', 'Emergency Kill-Switch activated: all positions flattened.');
    showToast('Kill-Switch executed');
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
      const fallbackMsg = rawMsg || (language === 'id' ? 'Gagal masuk dengan Google.' : 'Google sign-in failed.');
      setAuthError(fallbackMsg);
      showToast(fallbackMsg);
    } finally {
      setSigningIn(false);
    }
  };

  const handleSignOut = async () => {
    const token = firebaseTokenRef.current || (auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '');
    try {
      await fetch('/api/exness/disconnect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ sessionKey: sessionKeyRef.current }),
      });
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
    syncUserProfile({ language: next });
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
    const granted = perm === 'granted';
    setBrowserNotifEnabled(granted);
    localStorage.setItem('miratrade_browser_notif', granted ? '1' : '0');
    showToast(
      granted
        ? language === 'id'
          ? 'Notifikasi tutup order diaktifkan.'
          : 'Order close notifications enabled.'
        : language === 'id'
          ? 'Izin notifikasi tidak diberikan.'
          : 'Notification permission not granted.'
    );
  };

  const handleVerifyInvoice = useCallback(
    async (transactionId: string, silent = false) => {
      if (!auth.currentUser) {
        if (!silent) {
          showToast(
            language === 'id'
              ? 'Masuk dengan Google terlebih dahulu untuk memeriksa status pembayaran.'
              : 'Please sign in with Google first to check payment status.'
          );
        }
        return;
      }
      setVerifyingTransactionId(transactionId);
      if (!silent) setPaymentError(null);
      try {
        const idToken = await auth.currentUser.getIdToken();
        const res = await fetch(
          `/api/billing/fintar/status/${encodeURIComponent(transactionId)}`,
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
          paidAtMs?: number | null;
          activeUntilMs?: number | null;
          error?: string;
          message?: string;
        } | null;

        if (!res.ok || !data || !data.transactionId) {
          if (!silent) {
            setPaymentError(
              data?.message ||
                data?.error ||
                (language === 'id'
                  ? 'Gagal memeriksa status transaksi Fintar.'
                  : 'Failed to verify Fintar transaction status.')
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
          checkoutUrl: data.checkoutUrl || activeInvoice?.checkoutUrl || 'https://api.fintar.id',
          createdAtMs: activeInvoice?.createdAtMs || Date.now(),
          ...(typeof data.paidAtMs === 'number' ? { paidAtMs: data.paidAtMs } : {}),
          ...(typeof data.activeUntilMs === 'number' ? { activeUntilMs: data.activeUntilMs } : {}),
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

        if (data.paid && data.planId) {
          const nextPlan = data.planId;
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
            const expiresAt = computeSubscriptionExpiryMs(baseStartMs, nextCycle);

            setSubscriptionExpiresAtMs(expiresAt);
            localStorage.setItem('miratrade_sub_expires', String(expiresAt));
            syncUserProfile({
              planId: nextPlan,
              billingCycle: nextCycle,
              subscriptionExpiresAtMs: expiresAt,
              firstLiveConnectedAtMs,
            });
            showToast(
              language === 'id'
                ? `Pembayaran Fintar Lunas! ${PLAN_QUOTAS[nextPlan].name} aktif s.d. ${formatValidityDate(expiresAt, language)}.`
                : `Fintar Payment Verified! ${PLAN_QUOTAS[nextPlan].name} active until ${formatValidityDate(expiresAt, language)}.`
            );
          } else {
            setSubscriptionExpiresAtMs(null);
            localStorage.removeItem('miratrade_sub_expires');
            syncUserProfile({
              planId: nextPlan,
              billingCycle: nextCycle,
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
              ? 'Tidak dapat terhubung ke server verifikasi Fintar.'
              : 'Unable to reach Fintar verification server.'
          );
        }
      } finally {
        setVerifyingTransactionId(null);
      }
    },
    [
      activeInvoice?.checkoutUrl,
      activeInvoice?.createdAtMs,
      billingCycle,
      firstLiveConnectedAtMs,
      language,
      planId,
      showToast,
      subscriptionExpiresAtMs,
      syncUserProfile,
    ]
  );

  // Auto-poll pending Fintar invoice every 6 seconds while user views the Plans tab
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
    const isFreeBasic = nextPlan === 'BASIC' && billingCycle === '1M';

    if (isFreeBasic) {
      setPlanId(nextPlan);
      setHasSelectedPlan(true);
      localStorage.setItem('aurum_selected_plan', '1');

      if (firstLiveConnectedAtMs !== null && firstLiveConnectedAtMs > 0) {
        const nextExpiry =
          subscriptionExpiresAtMs && subscriptionExpiresAtMs > 0
            ? subscriptionExpiresAtMs
            : computeSubscriptionExpiryMs(firstLiveConnectedAtMs, '1M');
        setSubscriptionExpiresAtMs(nextExpiry);
        localStorage.setItem('miratrade_sub_expires', String(nextExpiry));
        syncUserProfile({
          planId: nextPlan,
          subscriptionExpiresAtMs: nextExpiry,
          firstLiveConnectedAtMs,
        });
      } else {
        syncUserProfile({ planId: nextPlan });
      }

      const nextQuota = PLAN_QUOTAS[nextPlan];
      if (!nextQuota.canCreateGridBot) {
        setActiveBots([]);
      } else if (runningBots.length > nextQuota.maxActiveBots) {
        setActiveBots((prev) => prev.slice(0, nextQuota.maxActiveBots));
      }
      showToast(
        firstLiveConnectedAtMs
          ? `${nextQuota.name} ${t(language, 'activePlanBtn')}`
          : language === 'id'
            ? `${nextQuota.name} aktif · Masa berlaku 30 hari dihitung saat tersambung ke akun live pertama kali`
            : `${nextQuota.name} selected · 30-day validity starts on first live connection`
      );
      return;
    }

    if (!auth.currentUser) {
      showToast(
        language === 'id'
          ? 'Masuk dengan Google terlebih dahulu untuk melakukan pembayaran langganan.'
          : 'Please sign in with Google first to subscribe.'
      );
      return;
    }

    setCheckoutLoadingPlan(nextPlan);
    try {
      const idToken = await auth.currentUser.getIdToken();
      const res = await fetch('/api/billing/fintar/checkout', {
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
        error?: string;
        message?: string;
      } | null;

      if (!res.ok || !data?.transactionId || !data?.checkoutUrl) {
        const msg =
          data?.error === 'FINTAR_NOT_CONFIGURED'
            ? language === 'id'
              ? 'Layanan pembayaran sedang tidak tersedia sementara. Silakan coba beberapa saat lagi.'
              : 'Payment service is temporarily unavailable. Please try again later.'
            : data?.message ||
              data?.error ||
              (language === 'id'
                ? 'Gagal membuat transaksi pembayaran Fintar.'
                : 'Failed to create Fintar payment transaction.');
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
        checkoutUrl: data.checkoutUrl,
        createdAtMs: Number(data.createdAtMs ?? Date.now()),
      };

      setActiveInvoice(invoice);
      setSubscriptionInvoices((prev) => [invoice, ...prev].slice(0, 25));
      void saveSubscriptionInvoiceToCloud(invoice);
      showToast(
        language === 'id'
          ? 'Tagihan Fintar dibuat — ketuk "Bayar Sekarang di Fintar" untuk lanjut.'
          : 'Fintar invoice ready — tap "Pay Now via Fintar" to complete payment.'
      );
    } catch {
      const msg =
        language === 'id'
          ? 'Gagal menghubungi server billing Fintar.'
          : 'Unable to contact Fintar billing server.';
      setPaymentError(msg);
      showToast(msg);
    } finally {
      setCheckoutLoadingPlan(null);
    }
  };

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
        name:
          targetConfig.botType === 'CUSTOM'
            ? targetConfig.name?.trim() ||
              `${targetConfig.symbol} Custom (${formatCustomRuleSummary(targetConfig.customRule || DEFAULT_CUSTOM_RULE)})`
            : `${targetConfig.symbol} ${targetConfig.direction} (${targetConfig.gridLevels}L)`,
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
  ) => {
    if (credentials.method === 'metaapi' && !profile.serverName.toLowerCase().includes('exness')) {
      const msg = 'Gunakan server resmi Exness (contoh: Exness-MT5Real10 atau Exness-MT5Trial).';
      setExnessError(msg);
      showToast(msg);
      return;
    }
    if (credentials.method === 'exness_api' && !credentials.gatewayUrl.startsWith('https://')) {
      const msg = t(language, 'limitReachedBroker');
      setExnessError(msg);
      showToast(msg);
      return;
    }
    const approvedLogin =
      !isAdminUser &&
      referralRecord?.status === 'APPROVED' &&
      /^[1-9][0-9]*$/.test(String(referralRecord.accountLogin || '').trim())
        ? String(referralRecord.accountLogin).trim()
        : '';
    const connectedLogin =
      brokerProfile.connected && /^[1-9][0-9]*$/.test(String(brokerProfile.accountLogin || '').trim())
        ? String(brokerProfile.accountLogin).trim()
        : '';
    const enforcedLogin = connectedLogin || approvedLogin;
    if (enforcedLogin && profile.accountType !== 'TRIAL' && profile.accountLogin !== enforcedLogin) {
      const msg =
        language === 'id'
          ? `ID Akun Trading Exness terkunci ke #${enforcedLogin} agar sesuai dengan akun yang login/disetujui.`
          : `Exness Trading Account ID is locked to #${enforcedLogin} to match your logged-in/approved account.`;
      setExnessError(msg);
      showToast(msg);
      return;
    }

    if (
      traderAccountsUsed >= activeQuota.maxTraderAccounts &&
      !brokerProfile.connected &&
      !brokerProfile.activated
    ) {
      const msg = t(language, 'limitReachedAccounts');
      setExnessError(msg);
      showToast(msg);
      return;
    }

    setExnessConnecting(true);
    setExnessError(null);
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
      if (idToken) firebaseTokenRef.current = idToken;
      const exnessEmailToVerify = (profile.exnessEmail || user?.email || '').trim().toLowerCase();

      const payload =
        credentials.method === 'metaapi'
          ? {
              sessionKey: sessionKeyRef.current,
              connectionMethod: 'metaapi',
              accountLogin: profile.accountLogin,
              exnessEmail: exnessEmailToVerify,
              mt5Password: credentials.mt5Password,
              serverName: profile.serverName,
              accountType: profile.accountType,
            }
          : {
              sessionKey: sessionKeyRef.current,
              connectionMethod: 'exness_api',
              accountLogin: profile.accountLogin,
              exnessEmail: exnessEmailToVerify,
              apiKey: credentials.apiKey,
              privateKey: credentials.privateKey,
              gatewayUrl: credentials.gatewayUrl,
            };

      const res = await fetch('/api/exness/connect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify(payload),
      });
      const data = await safeParseJson<Record<string, any>>(res);
      if (!data) {
        setExnessError(
          language === 'id'
            ? `Server backend Exness tidak merespons JSON (HTTP ${res.status}). Pastikan aplikasi diakses melalui server Node.js aktif (bukan static hosting).`
            : `Exness backend returned a non-JSON response (HTTP ${res.status}). Make sure the app is served via the active Node.js backend.`
        );
        return;
      }
      if (!res.ok || !data.connected) {
        setExnessError(data.error || 'Koneksi Exness gagal.');
        return;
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

      if (partnerVerification?.autoVerified) {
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

      const resolvedMethod: 'metaapi' | 'exness_api' =
        data.connectionMethod === 'exness_api' ? 'exness_api' : 'metaapi';
      const resolvedAccountType: 'REAL' | 'TRIAL' =
        data.accountType === 'TRIAL' ? 'TRIAL' : 'REAL';
      const canActivateRealNow =
        isAdminUser ||
        resolvedAccountType === 'TRIAL' ||
        referralRecord?.status === 'APPROVED' ||
        Boolean(partnerVerification?.autoVerified);

      const nextProfile: BrokerProfile = {
        ...profile,
        brokerName: 'Exness',
        connectionMethod: resolvedMethod,
        metaApiAccountId: data.metaApiAccountId,
        region: data.region,
        accessPoint: data.accessPoint,
        accountName: data.accountName,
        tradeMode: data.tradeMode,
        exnessEmail: exnessEmailToVerify,
        bridgeEndpoint:
          data.bridgeEndpoint ||
          data.gatewayUrl ||
          (credentials.method === 'exness_api' ? credentials.gatewayUrl : profile.bridgeEndpoint),
        serverName:
          data.serverName ||
          (resolvedMethod === 'exness_api' ? 'Exness-Official-API' : profile.serverName),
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
      setBrokerProfile(nextProfile);

      if (user) {
        saveNonSecretBrokerCache(user.uid, nextProfile);
        await saveBrokerProfileToCloud(nextProfile);
      }

      if (!canActivateRealNow) {
        setActiveMode('demo');
        if (user) {
          localStorage.setItem(`miratrade_active_mode_${user.uid}`, 'demo');
        }
        if (referralRecord?.status !== 'REJECTED' && exnessEmailToVerify) {
          await submitReferralVerificationRequest({
            exnessEmail: exnessEmailToVerify,
            accountLogin: profile.accountLogin,
            serverName: nextProfile.serverName,
            partnerNote:
              partnerVerification?.partnerNote ||
              (nextBalance >= 100
                ? `Saldo akun terdeteksi $${nextBalance.toFixed(2)}. Menunggu verifikasi referral Admin.`
                : `Saldo terdeteksi $${nextBalance.toFixed(2)} (min. $100) — menunggu konfirmasi referral & deposit.`),
          });
        }
        const gateMsg =
          nextBalance < 100
            ? t(language, 'mustDeposit100Error')
            : t(language, 'mustVerifyReferralError');
        setExnessError(gateMsg);
        showToast(gateMsg);
        return;
      }

      setActiveMode('exness_bridge');
      if (user) {
        localStorage.setItem(`miratrade_active_mode_${user.uid}`, 'exness_bridge');
      }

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
          activeMode: 'exness_bridge',
          firstLiveConnectedAtMs: connectedAt,
          subscriptionExpiresAtMs: computedExpiry,
        });
        activatedValidityMsg =
          language === 'id'
            ? ` · Masa berlaku ${PLAN_QUOTAS[planId].name} aktif s.d. ${formatValidityDate(computedExpiry, language)}`
            : ` · ${PLAN_QUOTAS[planId].name} valid until ${formatValidityDate(computedExpiry, language)}`;
      } else if (user) {
        syncUserProfile({ activeMode: 'exness_bridge' });
      }

      showToast(`Exness #${profile.accountLogin} ${t(language, 'activeAccountStatus')}${activatedValidityMsg}`);
    } catch (err) {
      setExnessError(err instanceof Error ? err.message : 'Connection error');
    } finally {
      setExnessConnecting(false);
    }
  };

  const syncExnessSnapshot = useCallback(
    async (notifyOnSuccess = false) => {
      if (!brokerProfile.connected) return;
      try {
        const res = await fetch(
          `/api/exness/snapshot?sessionKey=${encodeURIComponent(sessionKeyRef.current)}`
        );
        const data = await safeParseJson<{
          connected?: boolean;
          balance?: number;
          equity?: number;
          margin?: number;
          freeMargin?: number;
          marginLevel?: number;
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
          }>;
          error?: string;
        }>(res);
        if (!res.ok || !data?.connected || data.error) return;

        setBrokerProfile((prev) => {
          const updated: BrokerProfile = {
            ...prev,
            balance: Number(data.balance ?? prev.balance ?? 0),
            equity: Number(data.equity ?? prev.equity ?? data.balance ?? 0),
            margin: Number(data.margin ?? prev.margin ?? 0),
            freeMargin: Number(data.freeMargin ?? prev.freeMargin ?? data.equity ?? 0),
            marginLevel: Number(data.marginLevel ?? prev.marginLevel ?? 1000),
          };
          if (user) {
            saveNonSecretBrokerCache(user.uid, updated);
          }
          return updated;
        });

        if (Array.isArray(data.positions)) {
          const nextMap: Record<string, OpenPosition> = {};
          const nextBrokerPositions: OpenPosition[] = data.positions
            .filter((p) => p && p.positionId)
            .map((p, i) => {
              const matchedBotId =
                brokerPosBotMapRef.current[p.positionId] ||
                runningBots.find(
                  (b) =>
                    (b.executionMode || 'demo') === 'exness_bridge' &&
                    b.config.symbol === p.symbol
                )?.id;
              const mapped: OpenPosition = {
                id: `broker-${p.positionId}`,
                brokerPositionId: p.positionId,
                symbol: p.symbol || 'XAUUSD',
                side: p.side === 'SELL' ? 'SELL' : 'BUY',
                lot: Number(p.lot || 0.01),
                entryPrice: Number(p.entryPrice || 0),
                currentPrice: Number(p.currentPrice || p.entryPrice || 0),
                takeProfit: Number(p.takeProfit || 0),
                stopLoss: Number(p.stopLoss || 0),
                gridLevel: i + 1,
                unrealizedPnl: Number(p.unrealizedPnl || 0),
                openedAt: Number(p.openedAt || Date.now()),
                mode: 'exness_bridge',
                botId: matchedBotId,
              };
              nextMap[p.positionId] = mapped;
              return mapped;
            });

          // Detect broker positions closed externally on Exness (TP/SL hit on server)
          const newlyClosedBroker: ClosedTrade[] = [];
          for (const [prevId, prevPos] of Object.entries(prevBrokerPosMapRef.current)) {
            if (!nextMap[prevId]) {
              newlyClosedBroker.push({
                id: `broker-closed-${prevId}-${Date.now()}`,
                symbol: prevPos.symbol,
                side: prevPos.side,
                lot: prevPos.lot,
                entryPrice: prevPos.entryPrice,
                exitPrice: prevPos.currentPrice,
                pnl: Number(prevPos.unrealizedPnl ?? 0),
                gridLevel: prevPos.gridLevel,
                openedAt: prevPos.openedAt,
                closedAt: Date.now(),
                reason: Number(prevPos.unrealizedPnl ?? 0) >= 0 ? 'TP_HIT' : 'STOP_LOSS',
                botId: prevPos.botId,
                mode: 'exness_bridge',
              });
            }
          }
          prevBrokerPosMapRef.current = nextMap;
          setBrokerPositions(nextBrokerPositions);
          if (newlyClosedBroker.length > 0) {
            setClosedTrades((c) => [...newlyClosedBroker, ...c]);
            notifyClosedOrders(newlyClosedBroker);
            if (user) {
              for (const tr of newlyClosedBroker) {
                void saveClosedTradeToCloud(tr);
              }
            }
          }
        }

        if (notifyOnSuccess) {
          showToast(`Exness #${brokerProfile.accountLogin}: $${Number(data.equity ?? 0).toFixed(2)}`);
        }
      } catch {
        // silent refresh error
      }
    },
    [
      brokerProfile.accountLogin,
      brokerProfile.connected,
      notifyClosedOrders,
      runningBots,
      saveNonSecretBrokerCache,
      showToast,
      user,
    ]
  );

  // Automatic 8s live Exness snapshot & positions sync whenever Exness is connected
  useEffect(() => {
    if (!brokerProfile.connected) return;
    void syncExnessSnapshot(false);
    const id = setInterval(() => {
      void syncExnessSnapshot(false);
    }, 8_000);
    return () => clearInterval(id);
  }, [brokerProfile.connected, syncExnessSnapshot]);

  const handleRefreshExnessSnapshot = async () => {
    await syncExnessSnapshot(true);
  };

  const handleDisconnectExness = async () => {
    try {
      const idToken = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
      await fetch('/api/exness/disconnect', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(idToken ? { Authorization: `Bearer ${idToken}` } : {}),
        },
        body: JSON.stringify({ sessionKey: sessionKeyRef.current }),
      });
    } catch {
      // static host safe ignore
    }
    setBrokerPositions([]);
    prevBrokerPosMapRef.current = {};
    setBrokerProfile((p) => {
      const next: BrokerProfile = { ...p, connected: false };
      if (user) {
        saveNonSecretBrokerCache(user.uid, next);
      }
      return next;
    });
    setActiveMode('demo');
    if (user) {
      localStorage.setItem(`miratrade_active_mode_${user.uid}`, 'demo');
      syncUserProfile({ activeMode: 'demo' });
    }
    showToast(t(language, 'modeDemo'));
  };

  const navItems: Array<{ id: NavTab; label: string; icon: typeof Activity }> = [
    { id: 'exness', label: t(language, 'navAccount'), icon: Activity },
    { id: 'terminal', label: t(language, 'navMyBots'), icon: Brain },
    { id: 'settings', label: t(language, 'navSettings'), icon: CreditCard },
    ...(isAdminUser ? [{ id: 'admin' as const, label: t(language, 'navAdmin'), icon: UserCheck }] : []),
  ];

  const onboardingStepsCompleted =
    (user ? 1 : 0) +
    (hasStartedFirstBot ? 1 : 0) +
    (isReferralVerified ? 1 : 0) +
    (hasSelectedPlan ? 1 : 0);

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
            {language === 'id' ? 'Memeriksa sesi Google...' : 'Checking Google session...'}
          </p>
        </div>
      ) : !user ? (
        <GoogleAuthGate
          language={language}
          onToggleLanguage={handleToggleLanguage}
          onSignIn={handleSignIn}
          signingIn={signingIn}
          authError={authError}
        />
      ) : (
        <div className="min-h-screen flex bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100">
      {/* Mobile Bottom Dock Menu */}
      <nav aria-label="Main Navigation" className="fixed bottom-0 inset-x-0 z-40 max-w-md mx-auto h-16 bg-white/95 dark:bg-[#0F1521]/95 backdrop-blur-md border-t border-slate-200 dark:border-slate-800 flex items-center justify-around px-4">
        {navItems.map((item) => {
          const Icon = item.icon;
          const active = activeTab === item.id;
          return (
            <button
              key={item.id}
              onClick={() => setActiveTab(item.id)}
              className={`flex flex-col items-center justify-center gap-1 py-1 px-4 rounded-xl transition-colors ${
                active
                  ? 'text-emerald-600 dark:text-emerald-400 font-semibold'
                  : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] tracking-tight">{item.label}</span>
            </button>
          );
        })}
      </nav>

      {/* Main Content Shell */}
      <div className="flex-1 flex flex-col min-w-0">
        {/* Clean Top Header Bar (Single Row) */}
        <header className="h-14 px-3 sm:px-4 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0F1521] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 overflow-hidden">
            {/* Account Mode Indicator + Metrics Strip */}
            <div className="flex items-center gap-2 text-xs font-mono-num min-w-0">
              <button
                type="button"
                onClick={() => setActiveTab('exness')}
                className={`px-1.5 py-0.5 rounded border text-[10px] font-semibold tracking-tight whitespace-nowrap shrink-0 cursor-pointer ${
                  isExnessActiveView
                    ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                    : 'border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                }`}
              >
                {isExnessActiveView
                  ? `${brokerProfile.accountType === 'TRIAL' ? 'TRIAL' : 'REAL'}`
                  : 'DEMO'}
              </button>
              <div className="flex flex-col leading-tight whitespace-nowrap">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {t(language, 'balance')}
                </span>
                <span className="font-semibold text-[11px] text-slate-900 dark:text-slate-100">
                  ${baseBalance.toFixed(2)}
                </span>
              </div>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <div className="flex flex-col leading-tight whitespace-nowrap">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  {t(language, 'equity')}
                </span>
                <span className="font-semibold text-[11px] text-slate-900 dark:text-slate-100">
                  ${totalEquity.toFixed(2)}
                </span>
              </div>
              <span className="text-slate-300 dark:text-slate-700">·</span>
              <div className="flex flex-col leading-tight whitespace-nowrap">
                <span className="text-[10px] text-slate-500 dark:text-slate-400">
                  P&L
                </span>
                <span className={`font-semibold text-[11px] ${floatingPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'}`}>
                  {floatingPnl >= 0 ? `+${floatingPnl.toFixed(2)}` : floatingPnl.toFixed(2)}
                </span>
              </div>
            </div>
          </div>

          {/* Right Controls: PWA Install, Language & Theme Switcher */}
          <div className="flex items-center gap-1.5 shrink-0">
            <PWAInstallButton language={language} variant="compact" />

            <button
              onClick={handleToggleLanguage}
              className="px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-mono-num font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              {language === 'id' ? 'ID' : 'EN'}
            </button>

            <button
              onClick={handleToggleTheme}
              aria-label="Toggle theme"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200 transition-colors"
            >
              {theme === 'dark' ? <Sun className="w-3.5 h-3.5" /> : <Moon className="w-3.5 h-3.5" />}
            </button>
          </div>
        </header>

        {/* Scrolling Trading Risk Disclaimer Ticker */}
        <div
          role="note"
          aria-label={language === 'id' ? 'Disclaimer risiko trading' : 'Trading risk disclaimer'}
          className="h-7 bg-amber-500/10 dark:bg-amber-500/[0.08] border-b border-amber-500/20 overflow-hidden flex items-center"
        >
          <div className="animate-marquee text-[11px] font-medium text-amber-800 dark:text-amber-300/90 whitespace-nowrap">
            <span className="pr-12">
              {language === 'id'
                ? 'PERINGATAN RISIKO: Trading forex, komoditas (XAUUSD), indeks, dan kripto dengan leverage memiliki risiko tinggi dan tidak menjamin profit. Hasil backtest maupun simulasi demo bukan jaminan kinerja akun real. Demo dulu, pahami strategi & manajemen risiko Anda sebelum menggunakan dana real.'
                : 'RISK DISCLAIMER: Trading leveraged forex, commodities (XAUUSD), indices, and crypto carries high risk and does not guarantee profits. Backtest and demo results do not guarantee real account performance. Practice on demo first and manage your risk carefully before trading real funds.'}
            </span>
            <span aria-hidden="true" className="pr-12">
              {language === 'id'
                ? 'PERINGATAN RISIKO: Trading forex, komoditas (XAUUSD), indeks, dan kripto dengan leverage memiliki risiko tinggi dan tidak menjamin profit. Hasil backtest maupun simulasi demo bukan jaminan kinerja akun real. Demo dulu, pahami strategi & manajemen risiko Anda sebelum menggunakan dana real.'
                : 'RISK DISCLAIMER: Trading leveraged forex, commodities (XAUUSD), indices, and crypto carries high risk and does not guarantee profits. Backtest and demo results do not guarantee real account performance. Practice on demo first and manage your risk carefully before trading real funds.'}
            </span>
          </div>
        </div>

        {/* Main Viewport */}
        <main className="flex-1 p-3 sm:p-4 pb-24 w-full mx-auto">
          {activeTab === 'terminal' && (
            <div className="space-y-4">
              {/* Compact Plan Validity Strip */}
              <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-2 min-w-0">
                  <Clock
                    className={`w-3.5 h-3.5 shrink-0 ${
                      planValidity.status === 'ACTIVE'
                        ? 'text-emerald-500'
                        : planValidity.status === 'EXPIRED'
                          ? 'text-rose-500'
                          : 'text-amber-500'
                    }`}
                  />
                  <span className="font-semibold text-slate-900 dark:text-white">
                    {language === 'id' ? 'Paket' : 'Plan'} {planValidity.planName}
                  </span>
                  <span aria-hidden="true" className="text-slate-400">·</span>
                  <span
                    className={`font-mono-num font-medium ${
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

                <div className="flex items-center gap-3 shrink-0">
                  {planValidity.status === 'PENDING_LIVE' && (
                    <button
                      type="button"
                      onClick={() => setActiveTab('exness')}
                      className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline whitespace-nowrap cursor-pointer"
                    >
                      {language === 'id' ? 'Hubungkan Live' : 'Connect Live'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActiveTab('plans')}
                    className="text-[11px] font-medium text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 whitespace-nowrap cursor-pointer"
                  >
                    {t(language, 'upgradeNowBtn')}
                  </button>
                </div>
              </div>

              {onboardingStepsCompleted < 4 && (
                <div className="rounded-xl border border-emerald-500/30 bg-white dark:bg-[#111827] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-start gap-2.5 min-w-0">
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 mt-0.5 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-display font-semibold text-slate-900 dark:text-white flex items-center gap-2">
                        <span>{t(language, 'onboardingBannerTitle')}</span>
                        <span className="font-mono-num text-[11px] text-emerald-600 dark:text-emerald-400">
                          {onboardingStepsCompleted}/4
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                        {t(language, 'quickGuideDesc')}
                      </p>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setActiveTab('exness')}
                    className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium whitespace-nowrap shrink-0 transition-colors"
                  >
                    <span>{t(language, 'goToAccountGuideBtn')}</span>
                    <ChevronRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
              {/* Left 8/9 Columns: Protection Bar + Live Candlestick Chart + Ledger */}
              <div className="xl:col-span-8 2xl:col-span-9 space-y-4 min-w-0">
                <NewsProtectionBar
                  protection={protection}
                  newsEvents={effectiveNewsEvents}
                  simulatedNewsActive={simulatedNewsActive}
                  onToggleSimNews={() => setSimulatedNewsActive((v) => !v)}
                  dailyTargetEnabled={Boolean(config.dailyTargetEnabled)}
                  dailyTargetUnit={config.dailyTargetUnit === 'PCT' ? 'PCT' : 'USD'}
                  dailyTargetUsd={Number(config.dailyTargetUsd ?? 50)}
                  dailyTargetPct={Number(config.dailyTargetPct ?? 5)}
                  effectiveDailyTargetUsd={effectiveDailyTargetUsd}
                  dailyRealizedPnl={dailyRealizedPnl}
                  onToggleDailyTarget={handleToggleDailyTarget}
                  language={language}
                />

                <TradingChart
                  candles={candles}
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
                />

                <TradingViewSymbolPicker
                  isOpen={showSymbolPicker}
                  onClose={() => setShowSymbolPicker(false)}
                  currentSymbol={config.symbol}
                  onSelectSymbol={(sym) => {
                    setConfig((prev) => ({ ...prev, symbol: sym }));
                    showToast(`Instrument switched to ${sym}`);
                  }}
                  quotes={quotes}
                  language={language}
                />

                <PositionsLedger
                  symbol={config.symbol}
                  openPositions={displayedOpenPositions}
                  closedTrades={displayedClosedTrades}
                  projectedLevels={gridProjection.levels}
                  onClosePosition={handleClosePosition}
                  language={language}
                />
              </div>

              {/* Right 4/3 Columns: Multi-Bot Add / Active Bot Summary / Rincian Bot Panel */}
              <div className="xl:col-span-4 2xl:col-span-3">
                <GridConfigPanel
                  draftConfig={config}
                  onChangeDraft={setConfig}
                  draftExecutionMode={draftExecutionMode}
                  onChangeDraftExecutionMode={setDraftExecutionMode}
                  selectedExecutionMode={activeMode}
                  onChangeExecutionMode={handleSelectExecutionMode}
                  onChangeBotExecutionMode={handleChangeBotExecutionMode}
                  brokerProfile={brokerProfile}
                  realTradeUnlocked={realTradeUnlocked}
                  demoBalance={demoBalance}
                  onOpenAccountSetup={() => setActiveTab('exness')}
                  activeBots={activeBots}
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
                  onUpdateActiveBotConfig={handleUpdateActiveBotConfig}
                  onStopBot={handleStopBot}
                  onSaveToCloud={handleSaveConfigToCloud}
                  onKillSwitch={handleKillSwitch}
                  savingCloud={savingCloud}
                  protection={protection}
                  planId={planId}
                  onOpenPlans={() => setActiveTab('plans')}
                  language={language}
                  openPositions={allOpenPositions}
                  closedTrades={closedTrades}
                  candles={candles}
                  dailyRealizedPnl={dailyRealizedPnl}
                  accountBalance={baseBalance}
                />
              </div>
              </div>
            </div>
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
                showToast(`Loaded ${cfg.name}`);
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
              floatingPnl={demoFloatingPnl}
              onResetDemoBalance={() => {
                if (user) {
                  for (const pos of openPositions) {
                    void deleteOpenPositionFromCloud(pos.id);
                  }
                  syncUserProfile({ demoBalance: 10000 });
                }
                setOpenPositions([]);
                setDemoBalance(10000);
                showToast('Demo balance reset to $10,000');
              }}
              brokerProfile={brokerProfile}
              onConnectExness={handleConnectExness}
              onRefreshExnessSnapshot={handleRefreshExnessSnapshot}
              onDisconnectExness={handleDisconnectExness}
              exnessConnecting={exnessConnecting}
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
              referralCheckResult={serverReferralCheck}
              referralChecking={referralChecking}
              onVerifyReferral={handleVerifyReferral}
              isAdminUser={isAdminUser}
              onOpenAdminQueue={() => setActiveTab('admin')}
              realTradeUnlocked={realTradeUnlocked}
              openPositions={displayedOpenPositions}
              closedTrades={displayedClosedTrades}
              projectedLevels={gridProjection.levels}
              symbol={config.symbol}
            />
          )}

          {activeTab === 'admin' && isAdminUser && (
            <AdminReferralView language={language} onNotify={showToast} />
          )}

          {activeTab === 'plans' && (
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
              onOpenLiveConnect={() => setActiveTab('exness')}
            />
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
              closedTrades={closedTrades}
              subscriptionExpiresAtMs={subscriptionExpiresAtMs}
              firstLiveConnectedAtMs={firstLiveConnectedAtMs}
              onNotify={showToast}
            />
          )}
        </main>
      </div>

      {/* Bot Profile Performance & Details Modal */}
      {(() => {
        const idx = profileBotId ? runningBots.findIndex((b) => b.id === profileBotId) : -1;
        const targetBot = idx >= 0 ? runningBots[idx] : null;
        if (!targetBot) return null;
        const symCandles = candlesBySymbolRef.current[targetBot.config.symbol] || candles;
        const botQuoteMid =
          quotes[targetBot.config.symbol]?.mid ??
          symCandles[symCandles.length - 1]?.close ??
          getSymbolMeta(targetBot.config.symbol).basePrice;
        return (
          <BotProfileView
            bot={targetBot}
            botIndex={idx}
            initialTab={profileInitialTab}
            openPositions={allOpenPositions}
            closedTrades={closedTrades}
            candles={symCandles}
            currentMid={botQuoteMid}
            baseBalance={baseBalance}
            demoBalance={demoBalance}
            brokerProfile={brokerProfile}
            realTradeUnlocked={realTradeUnlocked}
            dailyRealizedPnl={dailyRealizedPnl}
            protection={protection}
            savingCloud={savingCloud}
            theme={theme}
            language={language}
            onClose={() => setProfileBotId(null)}
            onOpenChart={(sym) => {
              setConfig((prev) => ({ ...prev, symbol: sym }));
              setActiveTab('terminal');
              window.scrollTo({ top: 0, behavior: 'smooth' });
            }}
            onOpenAccountSetup={() => setActiveTab('exness')}
            onChangeBotExecutionMode={handleChangeBotExecutionMode}
            onUpdateConfig={handleUpdateActiveBotConfig}
            onSaveToCloud={handleSaveConfigToCloud}
            onStopBot={handleStopBot}
            onClosePosition={handleClosePosition}
          />
        );
      })()}

      {/* Real-time Order Close Notifications Stack */}
      <OrderNotifications
        items={orderNotifications}
        onDismiss={dismissOrderNotification}
        language={language}
      />
        </div>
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
