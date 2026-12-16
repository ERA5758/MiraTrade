import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../firebase';
import {
  DEFAULT_CUSTOM_RULE,
  type BacktestResult,
  type BillingCycle,
  type BotConfig,
  type BrokerProfile,
  type CustomIndicatorRule,
  type ExecutionMode,
  type Language,
  type PlanId,
  type RiskLogEntry,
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

    const safeBotType = config.botType === 'CUSTOM' ? 'CUSTOM' : 'GRID';
    const customRuleJson =
      safeBotType === 'CUSTOM'
        ? JSON.stringify(config.customRule || DEFAULT_CUSTOM_RULE).slice(0, 800)
        : '';

    await setDoc(doc(db, 'users', uid, 'botConfigs', configId), {
      ownerId: uid,
      name: (config.name || `${config.symbol} ${safeBotType}`).slice(0, 80),
      botType: safeBotType,
      symbol: config.symbol,
      direction: config.direction,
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
      customRuleJson,
      createdAt: existingCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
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
        botType: d.botType === 'CUSTOM' ? 'CUSTOM' : 'GRID',
        symbol: d.symbol,
        direction: d.direction,
        customRule: parsedCustomRule || DEFAULT_CUSTOM_RULE,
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
  const profileId = sanitizeId(profile.id);
  const path = `users/${uid}/brokerProfiles/${profileId}`;
  try {
    const existingSnap = await getDoc(doc(db, 'users', uid, 'brokerProfiles', profileId));
    const existingCreatedAt = existingSnap.exists() ? existingSnap.data().createdAt : null;

    await setDoc(doc(db, 'users', uid, 'brokerProfiles', profileId), {
      ownerId: uid,
      label: profile.label.slice(0, 60),
      serverName: profile.serverName.slice(0, 64),
      accountLogin: profile.accountLogin.slice(0, 32),
      accountType: profile.accountType,
      bridgeEndpoint: profile.bridgeEndpoint.slice(0, 200),
      createdAt: existingCreatedAt || serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function loadBrokerProfilesFromCloud(uid: string): Promise<BrokerProfile[]> {
  const path = `users/${uid}/brokerProfiles`;
  try {
    const q = query(
      collection(db, 'users', uid, 'brokerProfiles'),
      where('ownerId', '==', uid),
      orderBy('updatedAt', 'desc'),
      limit(10)
    );
    const snap = await getDocs(q);
    return snap.docs.map((docSnap) => {
      const d = docSnap.data();
      return {
        id: docSnap.id,
        label: String(d.label),
        serverName: String(d.serverName),
        accountLogin: String(d.accountLogin),
        accountType: d.accountType === 'REAL' ? 'REAL' : 'TRIAL',
        bridgeEndpoint: String(d.bridgeEndpoint),
      };
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, path);
  }
}
