import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import { normalizeConfirmations } from '../engine/indicators';
import { isScalpingStrategyId, normalizeScannerMode } from '../engine/scalping';
import {
  ADMIN_EMAIL,
  DEFAULT_CUSTOM_RULE,
  isTimeframe,
  resolveBotTimeframe,
  botSerialLabel,
  isCentBrokerProfile,
  isBotSerial,
  type ActiveBot,
  type BacktestResult,
  type BillingCycle,
  type BotConfig,
  type BrokerProfile,
  type ClosedTrade,
  type CustomIndicatorRule,
  type ExecutionMode,
  type Language,
  type OpenPosition,
  type PlanId,
  type SavedCustomStrategy,
  type ReferralVerificationRecord,
  type RiskLogEntry,
  type SubscriptionInvoice,
  type ThemeMode,
} from '../types/trading';

export interface CloudUserProfile {
  uid: string;
  displayName: string;
  theme: ThemeMode;
  language: Language;
  activeMode: ExecutionMode;
  demoBalance: number;
  planId: PlanId;
  billingCycle: BillingCycle;
  aiAgentUsedCount: number;
  aiUsageDate: string;
  subscriptionExpiresAtMs?: number;
  firstLiveConnectedAtMs?: number;
  /** Promo Basic pengguna baru sudah dipakai pada waktu ini. */
  basicPromoUsedAtMs?: number;
  /** Basic reguler Rp309.000 sudah dibayar: akun real terbuka. */
  basicRegularPaidAtMs?: number;
}

function getTodayDateStr(): string {
  return new Date().toISOString().slice(0, 10);
}

function sanitizeId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '-').slice(0, 120) || `id-${Date.now()}`;
}

export async function upsertUserProfile(profile: CloudUserProfile): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid || uid !== profile.uid) return;
  const path = `users/${uid}`;
  try {
    await setDoc(doc(db, 'users', uid), {
      uid,
      displayName: (profile.displayName || 'Trader').slice(0, 100),
      theme: profile.theme,
      language: profile.language,
      activeMode: profile.activeMode,
      demoBalance: Math.max(0, Math.min(100_000_000, Number(profile.demoBalance) || 10000)),
      planId: profile.planId || 'BASIC',
      billingCycle: profile.billingCycle === '12M' ? '12M' : '1M',
      aiAgentUsedCount: Math.max(0, Math.min(1000, Math.round(profile.aiAgentUsedCount || 0))),
      aiUsageDate: (profile.aiUsageDate || getTodayDateStr()).slice(0, 16),
      ...(typeof profile.subscriptionExpiresAtMs === 'number' &&
      Number.isFinite(profile.subscriptionExpiresAtMs) &&
      profile.subscriptionExpiresAtMs >= 0
        ? { subscriptionExpiresAtMs: Math.round(profile.subscriptionExpiresAtMs) }
        : {}),
      ...(typeof profile.firstLiveConnectedAtMs === 'number' &&
      Number.isFinite(profile.firstLiveConnectedAtMs) &&
      profile.firstLiveConnectedAtMs >= 0
        ? { firstLiveConnectedAtMs: Math.round(profile.firstLiveConnectedAtMs) }
        : {}),
      ...(typeof profile.basicPromoUsedAtMs === 'number' &&
      Number.isFinite(profile.basicPromoUsedAtMs) &&
      profile.basicPromoUsedAtMs >= 0
        ? { basicPromoUsedAtMs: Math.round(profile.basicPromoUsedAtMs) }
        : {}),
      ...(typeof profile.basicRegularPaidAtMs === 'number' &&
      Number.isFinite(profile.basicRegularPaidAtMs) &&
      profile.basicRegularPaidAtMs >= 0
        ? { basicRegularPaidAtMs: Math.round(profile.basicRegularPaidAtMs) }
        : {}),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchUserProfile(uid: string): Promise<CloudUserProfile | null> {
  const path = `users/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'users', uid));
    if (!snap.exists()) return null;
    const d = snap.data();
    const today = getTodayDateStr();
    const savedDate = String(d.aiUsageDate || today);
    const sameDay = savedDate === today;
    return {
      uid: String(d.uid || uid),
      displayName: String(d.displayName || 'Trader'),
      theme: d.theme === 'light' ? 'light' : 'dark',
      language: d.language === 'en' ? 'en' : 'id',
      activeMode: d.activeMode === 'exness_bridge' ? 'exness_bridge' : 'demo',
      demoBalance: Number(d.demoBalance ?? 10000),
      planId: d.planId === 'PRO' ? 'PRO' : d.planId === 'ADVANCED' ? 'ADVANCED' : 'BASIC',
      billingCycle: d.billingCycle === '12M' ? '12M' : '1M',
      aiAgentUsedCount: sameDay ? Number(d.aiAgentUsedCount ?? 0) : 0,
      aiUsageDate: today,
      ...(typeof d.subscriptionExpiresAtMs === 'number' && Number.isFinite(d.subscriptionExpiresAtMs)
        ? { subscriptionExpiresAtMs: Number(d.subscriptionExpiresAtMs) }
        : {}),
      ...(typeof d.firstLiveConnectedAtMs === 'number' && Number.isFinite(d.firstLiveConnectedAtMs)
        ? { firstLiveConnectedAtMs: Number(d.firstLiveConnectedAtMs) }
        : {}),
      ...(typeof d.basicPromoUsedAtMs === 'number' && Number.isFinite(d.basicPromoUsedAtMs)
        ? { basicPromoUsedAtMs: Number(d.basicPromoUsedAtMs) }
        : {}),
      ...(typeof d.basicRegularPaidAtMs === 'number' && Number.isFinite(d.basicRegularPaidAtMs)
        ? { basicRegularPaidAtMs: Number(d.basicRegularPaidAtMs) }
        : {}),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function saveBotConfigToCloud(config: BotConfig): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const configId = sanitizeId(config.id);
  const path = `users/${uid}/botConfigs/${configId}`;
  try {
    const existingSnap = await getDoc(doc(db, 'users', uid, 'botConfigs', configId));
    const existingCreatedAt = existingSnap.exists() ? existingSnap.data().createdAt : null;

    const safeBotType = config.botType === 'CUSTOM' || config.botType === 'SCALPING' ? config.botType : 'GRID';
    const customRuleJson =
      safeBotType === 'CUSTOM'
        ? JSON.stringify(config.customRule || DEFAULT_CUSTOM_RULE).slice(0, 2400)
        : '';

    const payload = {
      ownerId: uid,
      name: (config.name || `${config.symbol} ${safeBotType}`).slice(0, 80),
      botType: safeBotType,
      symbol: config.symbol,
      direction: config.direction,
      timeframe: resolveBotTimeframe(config),
      baseVolumeLot: Math.max(0.01, Math.min(100, Number(config.baseVolumeLot))),
      strategyMode: config.strategyMode,
      dynamicGridEnabled: Boolean(config.dynamicGridEnabled),
      gridLevels: Math.max(1, Math.min(25, Math.round(config.gridLevels))),
      orderPerLevelLot: Math.max(0.01, Math.min(50, Number(config.orderPerLevelLot))),
      gridStepPoints: Math.max(1, Math.min(100000, Number(config.gridStepPoints))),
      takeProfitPoints: Math.max(1, Math.min(200000, Number(config.takeProfitPoints))),
      stopLossPoints: Math.max(0, Math.min(200000, Number(config.stopLossPoints ?? 500))),
      stopLossPercent: Math.max(0.5, Math.min(100, Number(config.stopLossPercent))),
      smartProtectionEnabled: Boolean(config.smartProtectionEnabled),
      highImpactBeforeMin: Math.max(0, Math.min(240, Math.round(config.highImpactBeforeMin))),
      highImpactAfterMin: Math.max(0, Math.min(240, Math.round(config.highImpactAfterMin))),
      medImpactBeforeMin: Math.max(0, Math.min(240, Math.round(config.medImpactBeforeMin))),
      medImpactAfterMin: Math.max(0, Math.min(240, Math.round(config.medImpactAfterMin))),
      noTradingBeforeMin: Math.max(0, Math.min(240, Math.round(config.noTradingBeforeMin))),
      noTradingAfterMin: Math.max(0, Math.min(240, Math.round(config.noTradingAfterMin))),
      maxDailyDrawdownPct: Math.max(0.5, Math.min(100, Number(config.maxDailyDrawdownPct))),
      maxSpreadPoints: Math.max(1, Math.min(5000, Number(config.maxSpreadPoints))),
      dailyTargetEnabled: Boolean(config.dailyTargetEnabled),
      dailyTargetUnit: config.dailyTargetUnit === 'PCT' ? 'PCT' : 'USD',
      dailyTargetUsd: Math.max(1, Math.min(10_000_000, Number(config.dailyTargetUsd) || 50)),
      dailyTargetPct: Math.max(0.1, Math.min(1000, Number(config.dailyTargetPct) || 5)),
      customRuleJson,
      strategyId: String(config.strategyId || '').slice(0, 80),
      strategyName: String(config.strategyName || '').slice(0, 80),
      scalpingStrategyId: isScalpingStrategyId(config.scalpingStrategyId) ? config.scalpingStrategyId : '',
      scannerEnabled: config.scannerEnabled !== false,
      scannerMode: normalizeScannerMode(config.scannerMode),
      createdAt: existingCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'users', uid, 'botConfigs', configId), payload);
    } catch {
      // Rules lama belum mengenal timeframe/strategyId, atau membatasi
      // customRuleJson 800 karakter: simpan tanpa field baru dan tanpa
      // konfirmasi entry supaya config tetap tersimpan. Field lengkapnya
      // ikut tersimpan setelah firestore.rules baru dideploy.
      const {
        timeframe: _droppedTimeframe,
        strategyId: _droppedStrategyId,
        strategyName: _droppedStrategyName,
        scalpingStrategyId: _droppedScalpingStrategyId,
        scannerEnabled: _droppedScannerEnabled,
        scannerMode: _droppedScannerMode,
        ...legacyPayload
      } = payload;
      const legacyRule = { ...(config.customRule || DEFAULT_CUSTOM_RULE), confirmations: [] };
      await setDoc(doc(db, 'users', uid, 'botConfigs', configId), {
        ...legacyPayload,
        // Rules lama belum mengenal SCALPING: salinan cloud sementara
        // tidak boleh mengubah bot lokal/demo; field lengkap tersimpan
        // sesudah rules baru dipublish.
        botType: safeBotType === 'SCALPING' ? 'GRID' : safeBotType,
        customRuleJson:
          safeBotType === 'CUSTOM' ? JSON.stringify(legacyRule).slice(0, 800) : '',
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadBotConfigsFromCloud(uid: string): Promise<BotConfig[]> {
  const path = `users/${uid}/botConfigs`;
  try {
    const q = query(
      collection(db, 'users', uid, 'botConfigs'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      let parsedCustomRule: CustomIndicatorRule | undefined;
      if (typeof d.customRuleJson === 'string' && d.customRuleJson.trim()) {
        try {
          parsedCustomRule = { ...DEFAULT_CUSTOM_RULE, ...JSON.parse(d.customRuleJson) };
        } catch {
          parsedCustomRule = DEFAULT_CUSTOM_RULE;
        }
      }
      return {
        id: docSnap.id,
        name: String(d.name),
        botType: d.botType === 'CUSTOM' || d.botType === 'SCALPING' ? d.botType : 'GRID',
        symbol: d.symbol,
        direction: d.direction,
        timeframe: isTimeframe(d.timeframe) ? d.timeframe : 'M15',
        customRule: parsedCustomRule
          ? { ...parsedCustomRule, confirmations: normalizeConfirmations(parsedCustomRule.confirmations) }
          : DEFAULT_CUSTOM_RULE,
        strategyId: d.strategyId ? String(d.strategyId) : undefined,
        strategyName: d.strategyName ? String(d.strategyName) : undefined,
        scalpingStrategyId: isScalpingStrategyId(d.scalpingStrategyId) ? d.scalpingStrategyId : undefined,
        scannerEnabled: d.scannerEnabled !== false,
        scannerMode: normalizeScannerMode(d.scannerMode),
        baseVolumeLot: Number(d.baseVolumeLot),
        strategyMode: d.strategyMode,
        dynamicGridEnabled: Boolean(d.dynamicGridEnabled),
        gridLevels: Number(d.gridLevels),
        orderPerLevelLot: Number(d.orderPerLevelLot),
        gridStepPoints: Number(d.gridStepPoints),
        takeProfitPoints: Number(d.takeProfitPoints),
        stopLossPoints: Number(d.stopLossPoints ?? 500),
        stopLossPercent: Number(d.stopLossPercent),
        smartProtectionEnabled: Boolean(d.smartProtectionEnabled),
        highImpactEnabled: Number(d.highImpactBeforeMin) > 0 || Number(d.highImpactAfterMin) > 0,
        highImpactBeforeMin: Number(d.highImpactBeforeMin),
        highImpactAfterMin: Number(d.highImpactAfterMin),
        medImpactEnabled: Number(d.medImpactBeforeMin) > 0 || Number(d.medImpactAfterMin) > 0,
        medImpactBeforeMin: Number(d.medImpactBeforeMin),
        medImpactAfterMin: Number(d.medImpactAfterMin),
        noTradingWindowEnabled: Number(d.noTradingBeforeMin) > 0 || Number(d.noTradingAfterMin) > 0,
        noTradingBeforeMin: Number(d.noTradingBeforeMin),
        noTradingAfterMin: Number(d.noTradingAfterMin),
        maxDailyDrawdownPct: Number(d.maxDailyDrawdownPct),
        maxSpreadPoints: Number(d.maxSpreadPoints),
        dailyTargetEnabled: Boolean(d.dailyTargetEnabled),
        dailyTargetUnit: d.dailyTargetUnit === 'PCT' ? 'PCT' : 'USD',
        dailyTargetUsd: Number(d.dailyTargetUsd ?? 50),
        dailyTargetPct: Number(d.dailyTargetPct ?? 5),
      } as BotConfig;
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteBotConfigFromCloud(configId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(configId);
  const path = `users/${uid}/botConfigs/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'botConfigs', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveBacktestRunToCloud(run: BacktestResult): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const runId = sanitizeId(run.id);
  const path = `users/${uid}/backtestRuns/${runId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'backtestRuns', runId), {
      ownerId: uid,
      symbol: run.symbol,
      timeframe: run.timeframe,
      strategyMode: run.strategyMode,
      initialBalance: Number(run.initialBalance),
      finalBalance: Number(run.finalBalance),
      netProfit: Number(run.netProfit),
      winRate: Number(run.winRate),
      profitFactor: Number(run.profitFactor),
      maxDrawdownPct: Number(run.maxDrawdownPct),
      sharpeRatio: Number(run.sharpeRatio),
      totalTrades: Math.round(run.totalTrades),
      newsSpikesAvoided: Math.round(run.newsSpikesAvoided),
      smartProtectionEnabled: Boolean(run.smartProtectionEnabled),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadBacktestRunsFromCloud(uid: string): Promise<Partial<BacktestResult>[]> {
  const path = `users/${uid}/backtestRuns`;
  try {
    const q = query(
      collection(db, 'users', uid, 'backtestRuns'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(15)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        symbol: d.symbol,
        timeframe: d.timeframe,
        strategyMode: d.strategyMode,
        initialBalance: Number(d.initialBalance),
        finalBalance: Number(d.finalBalance),
        netProfit: Number(d.netProfit),
        winRate: Number(d.winRate),
        profitFactor: Number(d.profitFactor),
        maxDrawdownPct: Number(d.maxDrawdownPct),
        sharpeRatio: Number(d.sharpeRatio),
        totalTrades: Number(d.totalTrades),
        newsSpikesAvoided: Number(d.newsSpikesAvoided),
        smartProtectionEnabled: Boolean(d.smartProtectionEnabled),
        createdAt: d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveRiskLogToCloud(entry: RiskLogEntry): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const logId = sanitizeId(entry.id);
  const path = `users/${uid}/riskLogs/${logId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'riskLogs', logId), {
      ownerId: uid,
      symbol: entry.symbol,
      eventType: entry.eventType,
      severity: entry.severity,
      message: entry.message.slice(0, 280),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadRiskLogsFromCloud(uid: string): Promise<RiskLogEntry[]> {
  const path = `users/${uid}/riskLogs`;
  try {
    const q = query(
      collection(db, 'users', uid, 'riskLogs'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(30)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        symbol: d.symbol,
        eventType: d.eventType,
        severity: d.severity,
        message: String(d.message),
        createdAt: d.createdAt?.toMillis ? d.createdAt.toMillis() : Date.now(),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveBrokerProfileToCloud(profile: BrokerProfile): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  if (
    profile.accountType === 'TRIAL' ||
    /trial/i.test(profile.serverName || '') ||
    profile.serverName === 'Exness-Official-API' ||
    profile.connectionMethod === 'exness_api' ||
    isCentBrokerProfile(profile)
  ) {
    throw new Error(
      'Profil Trial/Cent/Exness API tidak disimpan: semua akun broker wajib Standard biasa Real via Login MT5 (TickerAll), bukan Cent dan bukan Trial.'
    );
  }
  const profileId = sanitizeId(profile.id);
  const path = `users/${uid}/brokerProfiles/${profileId}`;
  const safeEndpoint = (
    profile.bridgeEndpoint ||
    'tickerall'
  ).slice(0, 200);
  try {
    const existingSnap = await getDoc(doc(db, 'users', uid, 'brokerProfiles', profileId));
    const existingCreatedAt = existingSnap.exists() ? existingSnap.data().createdAt : null;

    await setDoc(doc(db, 'users', uid, 'brokerProfiles', profileId), {
      ownerId: uid,
      label: (profile.label || `Exness #${profile.accountLogin}`).slice(0, 60),
      serverName: (profile.serverName || 'Exness-MT5Real10').slice(0, 64),
      accountLogin: String(profile.accountLogin || '').slice(0, 32),
      accountType: profile.accountType,
      bridgeEndpoint: safeEndpoint,
      tickerAllAccountId: String(profile.tickerAllAccountId || '').slice(0, 64),
      currency: String(profile.currency || 'USD').trim().toUpperCase().slice(0, 8),
      createdAt: existingCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function deleteBrokerProfileFromCloud(profileId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(profileId);
  const path = `users/${uid}/brokerProfiles/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'brokerProfiles', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function loadBrokerProfilesFromCloud(uid: string): Promise<BrokerProfile[]> {
  const path = `users/${uid}/brokerProfiles`;
  try {
    const q = query(
      collection(db, 'users', uid, 'brokerProfiles'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(15)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const srv = String(d.serverName || 'Exness-MT5Real10');
      return {
        id: docSnap.id,
        brokerName: 'Exness',
        connectionMethod: srv === 'Exness-Official-API' ? 'exness_api' : 'tickerall',
        label: String(d.label),
        serverName: srv,
        accountLogin: String(d.accountLogin),
        accountType: d.accountType === 'TRIAL' ? 'TRIAL' : 'REAL',
        bridgeEndpoint: String(d.bridgeEndpoint || ''),
        tickerAllAccountId: String(d.tickerAllAccountId || '') || undefined,
        currency: String(d.currency || 'USD'),
        activated: true,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function sanitizeSymbolForRules(raw: string): string {
  const clean = String(raw || 'XAUUSD')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .slice(0, 16);
  return clean.length >= 3 ? clean : 'XAUUSD';
}

export async function saveActiveBotToCloud(bot: ActiveBot): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const botId = sanitizeId(bot.id);
  const path = `users/${uid}/activeBots/${botId}`;
  const cfg = bot.config;
  const rule = cfg.customRule || DEFAULT_CUSTOM_RULE;
  try {
    const existingSnap = await getDoc(doc(db, 'users', uid, 'activeBots', botId));
    const existingCreatedAt = existingSnap.exists() ? existingSnap.data().createdAt : null;

    const payload = {
      ownerId: uid,
      configId: sanitizeId(cfg.id || botId),
      running: Boolean(bot.running),
      startedAtMs: Math.max(0, Math.round(Number(bot.startedAt) || Date.now())),
      name: (cfg.name || `${cfg.symbol} ${cfg.botType}`).slice(0, 80),
      botSerial: botSerialLabel(bot.id, bot.serial),
      botType: cfg.botType === 'CUSTOM' || cfg.botType === 'SCALPING' ? cfg.botType : 'GRID',
      symbol: sanitizeSymbolForRules(cfg.symbol),
      timeframe: resolveBotTimeframe(cfg),
      direction:
        cfg.direction === 'TREND' || cfg.direction === 'NEUTRAL' ? cfg.direction : 'REVERSAL',
      strategyMode:
        cfg.strategyMode === 'CUSTOM' ||
        cfg.strategyMode === 'CONSERVATIVE' ||
        cfg.strategyMode === 'AGGRESSIVE'
          ? cfg.strategyMode
          : 'OPTIMAL',
      baseVolumeLot: Math.max(0.01, Math.min(100, Number(cfg.baseVolumeLot) || 0.01)),
      dynamicGridEnabled: Boolean(cfg.dynamicGridEnabled),
      gridLevels: Math.max(1, Math.min(25, Math.round(Number(cfg.gridLevels) || 2))),
      orderPerLevelLot: Math.max(0.01, Math.min(50, Number(cfg.orderPerLevelLot) || 0.01)),
      gridStepPoints: Math.max(1, Math.min(100000, Number(cfg.gridStepPoints) || 100)),
      takeProfitPoints: Math.max(1, Math.min(200000, Number(cfg.takeProfitPoints) || 150)),
      stopLossPoints: Math.max(0, Math.min(200000, Number(cfg.stopLossPoints ?? 500))),
      stopLossPercent: Math.max(0.5, Math.min(100, Number(cfg.stopLossPercent) || 10)),
      smartProtectionEnabled: Boolean(cfg.smartProtectionEnabled),
      highImpactBeforeMin: Math.max(0, Math.min(240, Math.round(Number(cfg.highImpactBeforeMin) || 0))),
      highImpactAfterMin: Math.max(0, Math.min(240, Math.round(Number(cfg.highImpactAfterMin) || 0))),
      medImpactBeforeMin: Math.max(0, Math.min(240, Math.round(Number(cfg.medImpactBeforeMin) || 0))),
      medImpactAfterMin: Math.max(0, Math.min(240, Math.round(Number(cfg.medImpactAfterMin) || 0))),
      noTradingBeforeMin: Math.max(0, Math.min(240, Math.round(Number(cfg.noTradingBeforeMin) || 0))),
      noTradingAfterMin: Math.max(0, Math.min(240, Math.round(Number(cfg.noTradingAfterMin) || 0))),
      maxDailyDrawdownPct: Math.max(0.5, Math.min(100, Number(cfg.maxDailyDrawdownPct) || 5)),
      maxSpreadPoints: Math.max(1, Math.min(5000, Number(cfg.maxSpreadPoints) || 50)),
      dailyTargetEnabled: Boolean(cfg.dailyTargetEnabled),
      dailyTargetUnit: cfg.dailyTargetUnit === 'PCT' ? 'PCT' : 'USD',
      dailyTargetUsd: Math.max(1, Math.min(10_000_000, Number(cfg.dailyTargetUsd) || 50)),
      dailyTargetPct: Math.max(0.1, Math.min(1000, Number(cfg.dailyTargetPct) || 5)),
      customFastIndicator: String(rule.fastIndicator || 'EMA').slice(0, 24),
      customFastPeriod: Math.max(1, Math.min(500, Math.round(Number(rule.fastPeriod) || 9))),
      customSlowIndicator: String(rule.slowIndicator || 'EMA').slice(0, 24),
      customSlowPeriod: Math.max(1, Math.min(500, Math.round(Number(rule.slowPeriod) || 21))),
      customCrossDirection:
        rule.crossDirection === 'BUY_ONLY' || rule.crossDirection === 'SELL_ONLY'
          ? rule.crossDirection
          : 'BOTH',
      customRsiOversold: Math.max(1, Math.min(99, Number(rule.rsiOversold) || 30)),
      customRsiOverbought: Math.max(1, Math.min(99, Number(rule.rsiOverbought) || 70)),
      customMaxPositions: Math.max(1, Math.min(25, Math.round(Number(rule.maxPositions) || 1))),
      customConfirmationsJson: JSON.stringify(normalizeConfirmations(rule.confirmations)).slice(0, 1600),
      strategyId: String(cfg.strategyId || '').slice(0, 80),
      strategyName: String(cfg.strategyName || '').slice(0, 80),
      scalpingStrategyId: isScalpingStrategyId(cfg.scalpingStrategyId) ? cfg.scalpingStrategyId : '',
      scannerEnabled: cfg.scannerEnabled !== false,
      scannerMode: normalizeScannerMode(cfg.scannerMode),
      executionMode: bot.executionMode === 'exness_bridge' ? 'exness_bridge' : 'demo',
      brokerAccountId: bot.brokerAccountId ? sanitizeId(bot.brokerAccountId).slice(0, 64) : '',
      createdAt: existingCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    try {
      await setDoc(doc(db, 'users', uid, 'activeBots', botId), payload);
    } catch {
      // Rules lama yang belum mengenal field timeframe/konfirmasi/strategyId
      // menolak dokumen ini. Simpan ulang tanpa field baru supaya bot tetap
      // tersimpan; field lengkapnya ikut setelah rules baru dideploy.
      const {
        timeframe: _droppedTimeframe,
        botSerial: _droppedBotSerial,
        customConfirmationsJson: _droppedConfirmations,
        strategyId: _droppedStrategyId,
        strategyName: _droppedStrategyName,
        scalpingStrategyId: _droppedScalpingStrategyId,
        scannerEnabled: _droppedScannerEnabled,
        scannerMode: _droppedScannerMode,
        ...legacyPayload
      } = payload;
      await setDoc(doc(db, 'users', uid, 'activeBots', botId), {
        ...legacyPayload,
        botType: cfg.botType === 'SCALPING' ? 'GRID' : legacyPayload.botType,
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadActiveBotsFromCloud(uid: string): Promise<ActiveBot[]> {
  const path = `users/${uid}/activeBots`;
  try {
    const q = query(
      collection(db, 'users', uid, 'activeBots'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(20)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        serial: isBotSerial(d.botSerial) ? d.botSerial : undefined,
        running: Boolean(d.running),
        startedAt: Number(d.startedAtMs ?? Date.now()),
        executionMode: d.executionMode === 'exness_bridge' ? 'exness_bridge' : 'demo',
        brokerAccountId: d.brokerAccountId ? String(d.brokerAccountId) : undefined,
        config: {
          id: String(d.configId || docSnap.id),
          name: String(d.name),
          botType: d.botType === 'CUSTOM' || d.botType === 'SCALPING' ? d.botType : 'GRID',
          symbol: String(d.symbol),
          direction: d.direction,
          timeframe: isTimeframe(d.timeframe) ? d.timeframe : 'M15',
          customRule: {
            fastIndicator: d.customFastIndicator || DEFAULT_CUSTOM_RULE.fastIndicator,
            fastPeriod: Number(d.customFastPeriod ?? DEFAULT_CUSTOM_RULE.fastPeriod),
            slowIndicator: d.customSlowIndicator || DEFAULT_CUSTOM_RULE.slowIndicator,
            slowPeriod: Number(d.customSlowPeriod ?? DEFAULT_CUSTOM_RULE.slowPeriod),
            crossDirection: d.customCrossDirection || 'BOTH',
            rsiOversold: Number(d.customRsiOversold ?? 30),
            rsiOverbought: Number(d.customRsiOverbought ?? 70),
            maxPositions: Number(d.customMaxPositions ?? 1),
            confirmations: (() => {
              try {
                return normalizeConfirmations(JSON.parse(String(d.customConfirmationsJson || '[]')));
              } catch {
                return [];
              }
            })(),
          },
          strategyId: d.strategyId ? String(d.strategyId) : undefined,
          strategyName: d.strategyName ? String(d.strategyName) : undefined,
          scalpingStrategyId: isScalpingStrategyId(d.scalpingStrategyId) ? d.scalpingStrategyId : undefined,
          scannerEnabled: d.scannerEnabled !== false,
          scannerMode: normalizeScannerMode(d.scannerMode),
          baseVolumeLot: Number(d.baseVolumeLot),
          strategyMode: d.strategyMode,
          dynamicGridEnabled: Boolean(d.dynamicGridEnabled),
          gridLevels: Number(d.gridLevels),
          orderPerLevelLot: Number(d.orderPerLevelLot),
          gridStepPoints: Number(d.gridStepPoints),
          takeProfitPoints: Number(d.takeProfitPoints),
          stopLossPoints: Number(d.stopLossPoints ?? 500),
          stopLossPercent: Number(d.stopLossPercent),
          smartProtectionEnabled: Boolean(d.smartProtectionEnabled),
          highImpactEnabled: Number(d.highImpactBeforeMin) > 0 || Number(d.highImpactAfterMin) > 0,
          highImpactBeforeMin: Number(d.highImpactBeforeMin),
          highImpactAfterMin: Number(d.highImpactAfterMin),
          medImpactEnabled: Number(d.medImpactBeforeMin) > 0 || Number(d.medImpactAfterMin) > 0,
          medImpactBeforeMin: Number(d.medImpactBeforeMin),
          medImpactAfterMin: Number(d.medImpactAfterMin),
          noTradingWindowEnabled: Number(d.noTradingBeforeMin) > 0 || Number(d.noTradingAfterMin) > 0,
          noTradingBeforeMin: Number(d.noTradingBeforeMin),
          noTradingAfterMin: Number(d.noTradingAfterMin),
          maxDailyDrawdownPct: Number(d.maxDailyDrawdownPct),
          maxSpreadPoints: Number(d.maxSpreadPoints),
          dailyTargetEnabled: Boolean(d.dailyTargetEnabled),
          dailyTargetUnit: d.dailyTargetUnit === 'PCT' ? 'PCT' : 'USD',
          dailyTargetUsd: Number(d.dailyTargetUsd ?? 50),
          dailyTargetPct: Number(d.dailyTargetPct ?? 5),
        },
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteActiveBotFromCloud(botId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(botId);
  const path = `users/${uid}/activeBots/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'activeBots', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveOpenPositionToCloud(pos: OpenPosition): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const posId = sanitizeId(pos.id);
  const path = `users/${uid}/openPositions/${posId}`;
  try {
    await setDoc(doc(db, 'users', uid, 'openPositions', posId), {
      ownerId: uid,
      symbol: sanitizeSymbolForRules(pos.symbol),
      side: pos.side === 'SELL' ? 'SELL' : 'BUY',
      lot: Math.max(0.01, Math.min(100, Number(pos.lot) || 0.01)),
      entryPrice: Math.max(0.000001, Math.min(100_000_000, Number(pos.entryPrice) || 1)),
      takeProfit: Math.max(0, Math.min(100_000_000, Number(pos.takeProfit) || 0)),
      stopLoss: Math.max(0, Math.min(100_000_000, Number(pos.stopLoss) || 0)),
      gridLevel: Math.max(1, Math.min(50, Math.round(Number(pos.gridLevel) || 1))),
      openedAtMs: Math.max(0, Math.round(Number(pos.openedAt) || Date.now())),
      mode: pos.mode === 'exness_bridge' ? 'exness_bridge' : 'demo',
      botId: String(pos.botId || '').slice(0, 128),
      strategyId: String(pos.strategyId || '').slice(0, 128),
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadOpenPositionsFromCloud(uid: string): Promise<OpenPosition[]> {
  const path = `users/${uid}/openPositions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'openPositions'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      const entry = Number(d.entryPrice);
      return {
        id: docSnap.id,
        symbol: String(d.symbol),
        side: d.side === 'SELL' ? 'SELL' : 'BUY',
        lot: Number(d.lot),
        entryPrice: entry,
        currentPrice: entry,
        takeProfit: Number(d.takeProfit),
        stopLoss: Number(d.stopLoss),
        gridLevel: Number(d.gridLevel),
        unrealizedPnl: 0,
        openedAt: Number(d.openedAtMs ?? Date.now()),
        mode: d.mode === 'exness_bridge' ? 'exness_bridge' : 'demo',
        botId: d.botId ? String(d.botId) : undefined,
        strategyId: d.strategyId ? String(d.strategyId) : undefined,
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteOpenPositionFromCloud(posId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const safeId = sanitizeId(posId);
  const path = `users/${uid}/openPositions/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'openPositions', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export async function saveClosedTradeToCloud(trade: ClosedTrade): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const tradeId = sanitizeId(trade.id);
  const path = `users/${uid}/tradeHistory/${tradeId}`;
  // MANUAL_CLOSE/UNKNOWN belum tentu diterima firestore.rules yang
  // sedang live, jadi salinan cloud memakai SMART_CLOSE. Alasan persis
  // tetap tercatat di state demo server (sumber jurnal demo).
  const validReason =
    trade.reason === 'TP_HIT' ||
    trade.reason === 'GRID_CYCLE' ||
    trade.reason === 'STOP_LOSS' ||
    trade.reason === 'KILL_SWITCH'
      ? trade.reason
      : 'SMART_CLOSE';
  try {
    await setDoc(doc(db, 'users', uid, 'tradeHistory', tradeId), {
      ownerId: uid,
      symbol: sanitizeSymbolForRules(trade.symbol),
      side: trade.side === 'SELL' ? 'SELL' : 'BUY',
      lot: Math.max(0.01, Math.min(100, Number(trade.lot) || 0.01)),
      entryPrice: Math.max(0.000001, Math.min(100_000_000, Number(trade.entryPrice) || 1)),
      exitPrice: Math.max(0.000001, Math.min(100_000_000, Number(trade.exitPrice) || 1)),
      pnl: Math.max(-100_000_000, Math.min(100_000_000, Number(trade.pnl) || 0)),
      gridLevel: Math.max(1, Math.min(50, Math.round(Number(trade.gridLevel) || 1))),
      openedAtMs: Math.max(0, Math.round(Number(trade.openedAt) || Date.now())),
      closedAtMs: Math.max(0, Math.round(Number(trade.closedAt) || Date.now())),
      reason: validReason,
      botId: String(trade.botId || '').slice(0, 128),
      strategyId: String(trade.strategyId || '').slice(0, 128),
      mode: trade.mode === 'exness_bridge' ? 'exness_bridge' : 'demo',
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function loadClosedTradesFromCloud(uid: string): Promise<ClosedTrade[]> {
  const path = `users/${uid}/tradeHistory`;
  try {
    const q = query(
      collection(db, 'users', uid, 'tradeHistory'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(100)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        symbol: String(d.symbol),
        side: d.side === 'SELL' ? 'SELL' : 'BUY',
        lot: Number(d.lot),
        entryPrice: Number(d.entryPrice),
        exitPrice: Number(d.exitPrice),
        pnl: Number(d.pnl),
        gridLevel: Number(d.gridLevel),
        openedAt: Number(d.openedAtMs ?? Date.now()),
        closedAt: Number(d.closedAtMs ?? Date.now()),
        reason:
          d.reason === 'TP_HIT' ||
          d.reason === 'GRID_CYCLE' ||
          d.reason === 'STOP_LOSS' ||
          d.reason === 'KILL_SWITCH' ||
          d.reason === 'SMART_CLOSE' ||
          d.reason === 'MANUAL_CLOSE'
            ? d.reason
            : 'UNKNOWN',
        botId: d.botId ? String(d.botId) : undefined,
        strategyId: d.strategyId ? String(d.strategyId) : undefined,
        mode: d.mode === 'exness_bridge' ? 'exness_bridge' : 'demo',
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function saveSubscriptionInvoiceToCloud(invoice: SubscriptionInvoice): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) return;
  const invoiceId = sanitizeId(invoice.transactionId);
  const path = `users/${uid}/subscriptions/${invoiceId}`;
  const ref = doc(db, 'users', uid, 'subscriptions', invoiceId);
  try {
    const snap = await getDoc(ref);
    const validPlan: PlanId =
      invoice.planId === 'PRO' ? 'PRO' : invoice.planId === 'ADVANCED' ? 'ADVANCED' : 'BASIC';
    const validCycle: BillingCycle = invoice.billingCycle === '12M' ? '12M' : '1M';
    const validStatus =
      invoice.status === 'PAID' || invoice.status === 'EXPIRED' || invoice.status === 'FAILED'
        ? invoice.status
        : 'PENDING';

    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        transactionId: invoiceId,
        externalId: String(invoice.externalId || invoiceId).slice(0, 128),
        planId: validPlan,
        billingCycle: validCycle,
        amountIdr: Math.max(0, Math.min(100_000_000, Math.round(Number(invoice.amountIdr) || 0))),
        status: validStatus,
        checkoutUrl: String(invoice.checkoutUrl || 'https://api.fintar.id').slice(0, 500),
        createdAtMs: Math.max(0, Math.round(Number(invoice.createdAtMs) || Date.now())),
        ...(typeof invoice.paidAtMs === 'number' && Number.isFinite(invoice.paidAtMs)
          ? { paidAtMs: Math.max(0, Math.round(invoice.paidAtMs)) }
          : {}),
        ...(typeof invoice.activeUntilMs === 'number' && Number.isFinite(invoice.activeUntilMs)
          ? { activeUntilMs: Math.max(0, Math.round(invoice.activeUntilMs)) }
          : {}),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data().status !== 'PAID') {
      await updateDoc(ref, {
        status: validStatus,
        ...(typeof invoice.paidAtMs === 'number' && Number.isFinite(invoice.paidAtMs)
          ? { paidAtMs: Math.max(0, Math.round(invoice.paidAtMs)) }
          : {}),
        ...(typeof invoice.activeUntilMs === 'number' && Number.isFinite(invoice.activeUntilMs)
          ? { activeUntilMs: Math.max(0, Math.round(invoice.activeUntilMs)) }
          : {}),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadSubscriptionInvoicesFromCloud(
  uid: string
): Promise<SubscriptionInvoice[]> {
  const path = `users/${uid}/subscriptions`;
  try {
    const q = query(
      collection(db, 'users', uid, 'subscriptions'),
      where('ownerId', '==', uid),
      orderBy('createdAt', 'desc'),
      limit(25)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        transactionId: String(d.transactionId || docSnap.id),
        externalId: String(d.externalId || docSnap.id),
        planId: d.planId === 'PRO' ? 'PRO' : d.planId === 'ADVANCED' ? 'ADVANCED' : 'BASIC',
        billingCycle: d.billingCycle === '12M' ? '12M' : '1M',
        amountIdr: Number(d.amountIdr ?? 0),
        status:
          d.status === 'PAID' || d.status === 'EXPIRED' || d.status === 'FAILED'
            ? d.status
            : 'PENDING',
        checkoutUrl: String(d.checkoutUrl || ''),
        createdAtMs: Number(d.createdAtMs ?? Date.now()),
        ...(typeof d.paidAtMs === 'number' ? { paidAtMs: Number(d.paidAtMs) } : {}),
        ...(typeof d.activeUntilMs === 'number' ? { activeUntilMs: Number(d.activeUntilMs) } : {}),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

function mapReferralDoc(
  docId: string,
  d: Record<string, unknown>
): ReferralVerificationRecord {
  const statusRaw = String(d.status || 'PENDING_ADMIN');
  const status: ReferralVerificationRecord['status'] =
    statusRaw === 'APPROVED' || statusRaw === 'REJECTED' ? statusRaw : 'PENDING_ADMIN';
  return {
    docId,
    ownerId: String(d.ownerId || docId),
    userDisplayName: String(d.userDisplayName || 'Trader'),
    userEmail: String(d.userEmail || ''),
    exnessEmail: String(d.exnessEmail || ''),
    accountLogin: String(d.accountLogin || '0'),
    serverName: String(d.serverName || 'Exness-MT5Real10'),
    status,
    verificationMethod:
      d.verificationMethod === 'ADMIN_MANUAL' ? 'ADMIN_MANUAL' : 'NONE',
    partnershipMatched: Boolean(d.partnershipMatched),
    ftdVerified: Boolean(d.ftdVerified),
    verifiedBalanceUsd: Number(d.verifiedBalanceUsd ?? 0),
    clientUid: String(d.clientUid || ''),
    partnerNote: String(d.partnerNote || ''),
    reviewedByEmail: String(d.reviewedByEmail || ''),
    reviewedAtMs: Number(d.reviewedAtMs ?? 0),
    requestedAtMs: Number(d.requestedAtMs ?? Date.now()),
  };
}

export function buildReferralDocId(
  uid: string,
  accountLogin?: string,
  isAdditionalAccount = false
): string {
  const cleanDigits = String(accountLogin || '').trim().replace(/\D/g, '').slice(0, 32);
  if (isAdditionalAccount && cleanDigits.length >= 1 && cleanDigits !== '0') {
    return `${sanitizeId(uid)}_acc_${cleanDigits}`.slice(0, 128);
  }
  return sanitizeId(uid);
}

export async function submitReferralVerificationRequest(input: {
  exnessEmail: string;
  accountLogin: string;
  serverName: string;
  partnerNote?: string;
  isAdditionalAccount?: boolean;
}): Promise<string | undefined> {
  const currentUser = auth.currentUser;
  if (!currentUser?.uid || !currentUser.emailVerified) return undefined;
  const uid = currentUser.uid;

  const cleanDigits = String(input.accountLogin || '')
    .trim()
    .replace(/\D/g, '')
    .slice(0, 32);
  const safeAccountLogin = cleanDigits.length >= 1 ? cleanDigits : '0';
  const docId = buildReferralDocId(uid, safeAccountLogin, Boolean(input.isAdditionalAccount));
  const path = `referralVerifications/${docId}`;
  const ref = doc(db, 'referralVerifications', docId);
  const cleanExnessEmail = String(input.exnessEmail || currentUser.email || '')
    .trim()
    .toLowerCase()
    .slice(0, 160);
  const safeExnessEmail = cleanExnessEmail.length >= 3 ? cleanExnessEmail : 'user@exness.com';
  const safeServer =
    String(input.serverName || 'Exness-MT5Real10').trim().slice(0, 64) || 'Exness-MT5Real10';
  const safeNote = String(input.partnerNote || '').trim().slice(0, 280);
  const safeUserEmail = String(currentUser.email || safeExnessEmail)
    .trim()
    .slice(0, 160);
  const safeDisplayName = String(currentUser.displayName || safeUserEmail.split('@')[0] || 'Trader')
    .trim()
    .slice(0, 100) || 'Trader';

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      await setDoc(ref, {
        ownerId: uid,
        userDisplayName: safeDisplayName,
        userEmail: safeUserEmail,
        exnessEmail: safeExnessEmail,
        accountLogin: safeAccountLogin,
        serverName: safeServer,
        status: 'PENDING_ADMIN',
        verificationMethod: 'NONE',
        partnershipMatched: false,
        ftdVerified: false,
        verifiedBalanceUsd: 0,
        clientUid: '',
        partnerNote: safeNote,
        reviewedByEmail: '',
        reviewedAtMs: 0,
        requestedAtMs: Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else if (snap.data().status !== 'APPROVED') {
      await updateDoc(ref, {
        exnessEmail: safeExnessEmail,
        accountLogin: safeAccountLogin,
        serverName: safeServer,
        status: 'PENDING_ADMIN',
        verificationMethod: 'NONE',
        partnershipMatched: false,
        ftdVerified: false,
        verifiedBalanceUsd: 0,
        clientUid: '',
        partnerNote: safeNote,
        reviewedByEmail: '',
        reviewedAtMs: 0,
        requestedAtMs: Date.now(),
        updatedAt: serverTimestamp(),
      });
    }
    return docId;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
    return undefined;
  }
}

export async function loadMyReferralVerification(
  uid: string
): Promise<ReferralVerificationRecord | null> {
  const path = `referralVerifications/${uid}`;
  try {
    const snap = await getDoc(doc(db, 'referralVerifications', uid));
    if (!snap.exists()) return null;
    return mapReferralDoc(snap.id, snap.data() as Record<string, unknown>);
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export function subscribeMyReferralVerification(
  uid: string,
  onData: (record: ReferralVerificationRecord | null) => void
): () => void {
  const path = `referralVerifications/${uid}`;
  return onSnapshot(
    doc(db, 'referralVerifications', uid),
    (snap) => {
      if (!snap.exists()) {
        onData(null);
        return;
      }
      onData(mapReferralDoc(snap.id, snap.data() as Record<string, unknown>));
    },
    (error) => {
      handleFirestoreError(error, OperationType.GET, path);
    }
  );
}

export function subscribeMyReferralVerifications(
  uid: string,
  onData: (records: ReferralVerificationRecord[]) => void
): () => void {
  const path = 'referralVerifications';
  const q = query(
    collection(db, 'referralVerifications'),
    where('ownerId', '==', uid),
    limit(20)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        mapReferralDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export function subscribeAllReferralVerifications(
  onData: (records: ReferralVerificationRecord[]) => void
): () => void {
  const path = 'referralVerifications';
  const q = query(
    collection(db, 'referralVerifications'),
    orderBy('updatedAt', 'desc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const list = snap.docs.map((d) =>
        mapReferralDoc(d.id, d.data() as Record<string, unknown>)
      );
      onData(list);
    },
    (error) => {
      handleFirestoreError(error, OperationType.LIST, path);
    }
  );
}

export async function reviewReferralVerificationAsAdmin(input: {
  docId?: string;
  targetUserId: string;
  decision: 'APPROVED' | 'REJECTED' | 'PENDING_ADMIN';
  partnershipMatched: boolean;
  ftdVerified: boolean;
  verifiedBalanceUsd: number;
  clientUid: string;
  partnerNote: string;
}): Promise<void> {
  const currentUser = auth.currentUser;
  if (
    !currentUser?.email ||
    !currentUser.emailVerified ||
    currentUser.email.trim().toLowerCase() !== ADMIN_EMAIL
  ) {
    throw new Error('Admin privileges required');
  }
  const safeDocId = sanitizeId(input.docId || input.targetUserId);
  const path = `referralVerifications/${safeDocId}`;
  try {
    await updateDoc(doc(db, 'referralVerifications', safeDocId), {
      status: input.decision,
      verificationMethod: 'ADMIN_MANUAL',
      partnershipMatched: Boolean(input.partnershipMatched),
      ftdVerified: Boolean(input.ftdVerified),
      verifiedBalanceUsd: Math.max(
        0,
        Math.min(100_000_000, Number(input.verifiedBalanceUsd) || 0)
      ),
      clientUid: String(input.clientUid || '').slice(0, 64),
      partnerNote: String(input.partnerNote || '').trim().slice(0, 280),
      reviewedByEmail: ADMIN_EMAIL,
      reviewedAtMs: Date.now(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}



// ---------------------------------------------------------------------------
// Perpustakaan strategi bot CUSTOM (Advanced/Pro)
// ---------------------------------------------------------------------------

export async function saveCustomStrategyToCloud(strategy: SavedCustomStrategy): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Belum masuk');
  const strategyId = sanitizeId(strategy.id);
  const path = `users/${uid}/customStrategies/${strategyId}`;
  try {
    const existingSnap = await getDoc(doc(db, 'users', uid, 'customStrategies', strategyId));
    const existingCreatedAt = existingSnap.exists() ? existingSnap.data().createdAt : null;
    await setDoc(doc(db, 'users', uid, 'customStrategies', strategyId), {
      ownerId: uid,
      name: (strategy.name || 'Strategi Kustom').slice(0, 80),
      symbol: sanitizeSymbolForRules(strategy.config.symbol),
      timeframe: resolveBotTimeframe(strategy.config),
      configJson: JSON.stringify(strategy.config).slice(0, 6000),
      botIdsJson: JSON.stringify(strategy.botIds.slice(0, 50)).slice(0, 2000),
      createdAtMs: Math.max(0, Math.round(strategy.createdAtMs || Date.now())),
      updatedAtMs: Math.max(0, Math.round(strategy.updatedAtMs || Date.now())),
      createdAt: existingCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadCustomStrategiesFromCloud(
  uid: string
): Promise<SavedCustomStrategy[]> {
  const path = `users/${uid}/customStrategies`;
  try {
    const q = query(
      collection(db, 'users', uid, 'customStrategies'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(50)
    );
    const snap = await getDocs(q);
    const out: SavedCustomStrategy[] = [];
    for (const docSnap of snap.docs) {
      const d = docSnap.data();
      try {
        const config = JSON.parse(String(d.configJson || '{}')) as BotConfig;
        if (!config || config.botType !== 'CUSTOM') continue;
        config.customRule = {
          ...DEFAULT_CUSTOM_RULE,
          ...(config.customRule || {}),
          confirmations: normalizeConfirmations(config.customRule?.confirmations),
        };
        let botIds: string[] = [];
        try {
          const parsed = JSON.parse(String(d.botIdsJson || '[]'));
          if (Array.isArray(parsed)) botIds = parsed.map(String).slice(0, 50);
        } catch {
          botIds = [];
        }
        out.push({
          id: docSnap.id,
          name: String(d.name || config.name || 'Strategi Kustom'),
          config,
          botIds,
          createdAtMs: Number(d.createdAtMs ?? Date.now()),
          updatedAtMs: Number(d.updatedAtMs ?? Date.now()),
        });
      } catch {
        // Dokumen rusak dilewati, bukan menggagalkan seluruh daftar.
      }
    }
    return out;
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}

export async function deleteCustomStrategyFromCloud(strategyId: string): Promise<void> {
  const uid = auth.currentUser?.uid;
  if (!uid) throw new Error('Belum masuk');
  const safeId = sanitizeId(strategyId);
  const path = `users/${uid}/customStrategies/${safeId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'customStrategies', safeId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
