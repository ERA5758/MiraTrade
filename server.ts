import express from 'express';
import fs from 'node:fs';
import { createServer } from 'node:http';
import path from 'path';
import { fileURLToPath } from 'url';
import {
  createHash,
  createHmac,
  createPrivateKey,
  createPublicKey,
  randomUUID,
  sign,
  timingSafeEqual,
  type KeyObject,
} from 'node:crypto';
import dotenv from 'dotenv';
import { GoogleGenAI } from '@google/genai';
import webpush from 'web-push';
import QRCode from 'qrcode';
import { DemoEngine } from './server/demoEngine.ts';
import { ForwardTestEngine } from './server/forwardTest.ts';
import { dayTradeSnapshotDataUrl, scannerSnapshotDataUrl } from './server/scannerSnapshotPng.ts';
import {
  dayTradeSetupLabel,
  executeDayTradeDemoPlan,
  formatDayTradeWaCaption,
  type DayTradeOrderOutcome,
} from './server/daytradeExecution.ts';
import {
  ScannerChannelStore,
  classifyOutcome,
  formatOutcomeCaption,
  publicPost,
  sanitizeSettings,
  type ScannerChannelSource,
} from './server/scannerChannel.ts';
import { createChannelGatewayClient } from './server/scannerChannelGateway.ts';
import {
  applyScalpingPreset,
  formatScannerCaption,
  normalizeScannerJournalEntry,
  scannerAllowedForPlan,
  scalpingPreset,
} from './src/engine/scalping.ts';
import { getDefaultPointsForSymbol } from './src/engine/gridEngine.ts';
import { DEFAULT_BOT_CONFIG, type PlanId, type ScannerJournalEntry } from './src/types/trading.ts';
import {
  applyMiraVoiceCharge,
  currentMiraVoiceUsage,
  decideMiraVoiceCharge,
  miraVoiceQuotaState,
  noteMiraVoiceSegment,
  type MiraVoiceUsageRecord,
} from './src/engine/miraVoiceQuota.ts';
import {
  DAYTRADE_SYMBOLS,
  dayTradeLimitEntriesToday,
  dayTradeSymbolSpec,
  isDayTradeSymbol,
  dayTradePremiumAllowedForPlan,
  demoConnectAllowedForPlan,
  dayTradePlanFingerprint,
  evaluateDayTradeRisk,
  isDayTradeSessionOpen,
  jakartaDayKey,
  openRiskFromPositions,
  runTimeMachine,
  summarizeDayTradeJournal,
  countsTowardDayTradeLimits,
  DAYTRADE_SESSION_WINDOWS,
  zonedDayAndMinutes,
  type DayTradePlanInput,
  type DayTradeSession,
  type DayTradeCandle,
  type DayTradeJournalEntry,
  type DayTradeSymbol,
} from './src/engine/daytrade.ts';
import { analyzeLiveDayTrade } from './src/engine/daytradeAnalysis.ts';
import { scanMarketMultiTimeframe } from './src/engine/marketScan.ts';
import {
  botDeadlinePassed, deadlineReminderDue, formatWibDateTime,
} from './src/engine/botDeadline.ts';
import {
  normalizeBotDeadlineRecord, serialPositionIds, cancelSerialPendingVerified,
  type BotDeadlineRecord,
} from './server/botDeadlineGuard.ts';
import {
  DayTradeCandleStore,
  DayTradeJournalStore,
  clampNumber,
  normalizeDayTradePlan,
} from './server/daytrade.ts';
import { rateLimit } from './server/rateLimit.ts';
import {
  authoritativePositionRows,
  buildLiveFeedPayload,
  checkLiveFeedToken,
  eaNameFromBotContextLabel,
  isDemoServerName,
  liveFeedCorsOrigin,
  resolveLiveFeedSource,
  resolveLiveFeedSymbol,
  sanitizeExnessAccount,
  sanitizeExnessDemo,
} from './server/liveFeed.ts';
import {
  checkSuperappsSecret,
  fetchMiratradeProfiles,
  summarizeMiratradeProfiles,
} from './server/superappsSummary.ts';
import { authProxy } from './server/authProxy.ts';
import { AUTH_REQUIRED_MESSAGE, callerFromFirebaseLookup } from './server/firebaseCallerAuth.ts';
import { buildBrokerJournal, type BrokerDeal } from './server/brokerJournal.ts';
import {
  normalizeDailyGuardConfig, dailyGuardActive, evaluateDailyGuard, shouldUnlockDailyGuard,
  botFloatingPnl, botRealizedToday, botPositionIds, botPendingIds, wibDayKey,
  type DailyGuardConfig,
} from './server/dailyGuard.ts';
import {
  QUOTA as CHALLENGE_QUOTA, DAYS as CHALLENGE_DAYS,
  DISCOUNT_PRICE_IDR as CHALLENGE_DISCOUNT_PRICE_IDR,
  minBalanceFor as challengeMinBalanceFor, dayNumber as challengeDayNumber,
  remainingDays as challengeRemainingDays, normalizeBalanceOperations,
  evaluateChallenge, quotaRemaining as challengeQuotaRemaining,
  orderAllowed as challengeOrderAllowed, createChallengeRecord,
  createPendingChallengeRecord, evaluatePendingDeposit,
  depositRemainingMs as challengeDepositRemainingMs,
  freeRightUsed as challengeFreeRightUsed,
  DEPOSIT_WINDOW_DAYS as CHALLENGE_DEPOSIT_WINDOW_DAYS,
  type ChallengeRecord,
} from './server/challenge.ts';
import {
  TICKERALL_BASE,
  getTickerAllApiKey,
  tickerAllFetchJson,
  tickerAllReadJson,
  describeTickerAllError,
  normalizeTickerAllAccount,
  normalizeTickerAllPositions,
  normalizeTickerAllOrders,
  normalizeTickerAllDeals,
  buildTickerAllOrderBody,
  assessCentAccount,
  balanceToUsd,
  isCentCurrency,
  TickerAllNetworkError,
  type TickerAllFetchResult,
} from './server/tickerall.ts';
import {
  cleanupExpiredBrokerSession,
  evaluateSubscriptionExpiry,
  SUBSCRIPTION_EXPIRED_MESSAGE,
  type ExpiryCleanupResult,
  type SubscriptionExpiryInfo,
} from './server/subscriptionExpiry.ts';
import {
  buildDynamicQris,
  pickUniqueAmount,
  readGopayQrisConfig,
  QrisInvoiceStore,
  GopayMerchantClient,
  newQrisTransactionId,
  QRIS_INVOICE_TTL_MS,
  type QrisInvoiceRecord,
} from './server/gopayQris.ts';
import {
  addressToTopic,
  isValidBep20Address,
  isValidTrc20Address,
  newUsdtTransactionId,
  parseEvmTransferLogs,
  parseRoutescanTransfers,
  parseTronGridTransfers,
  pickUsdtUniqueCode,
  TRANSFER_TOPIC,
  USDT_BEP20_CONTRACT,
  USDT_ERC20_CONTRACT,
  USDT_INVOICE_TTL_MS,
  USDT_MATCH_EARLY_MS,
  USDT_PLAN_PRICING_USD,
  USDT_TEST_BASE_USD,
  USDT_TRC20_CONTRACT,
  usdtAmountBaseUnits,
  usdtExplorerTxUrl,
  UsdtInvoiceStore,
  type UsdtInvoiceRecord,
  type UsdtNetwork,
  type UsdtTransfer,
} from './server/usdtPayment.ts';
import { PRIVACY_PAGE_HTML } from './server/privacyPage.ts';
import { MIRA_CHAT_BUTTON_ASSETS } from './server/miraChatButtonAssets.ts';
import {
  buildMiraSystemPrompt,
  emptyMiraUsage,
  miraAssistantMonthKey,
  miraAssistantQuotaForPlan,
  parseMiraChatResponse,
  sanitizeMiraChatHistory,
  MIRA_ASSISTANT_TOOLS,
  type MiraAssistantUsage,
  type MiraUserSummary,
} from './server/miraAssistant.ts';
import { answerFeatureQuestion } from './server/featureFacts.ts';
import {
  brokerCandleHoursAttempts,
  brokerCandleShortageText,
  brokerSymbolCandidates,
  buildBrokerSymbolAliasMap,
  mergeBrokerCandles,
  parseBrokerSymbolNames,
} from './server/brokerCandles.ts';
import {
  DISABLED_CRYPTO_REASON_ID,
  isDisabledCryptoSymbol,
  marketScanPairLabel,
  normalizeMarketScanSymbols,
  pickBestMarketScanPair,
} from './src/engine/marketScanPairs.ts';
import {
  AUTOPILOT_CRYPTO_SYMBOLS,
  AUTOPILOT_SPEC_CHECK_SYMBOLS,
  AUTOPILOT_SPEC_REQUIRED_SYMBOLS,
  AUTOPILOT_SYMBOLS,
  autopilotPresetSymbols,
  evaluateAutopilotSymbolSpec,
  normalizeAutopilotSymbol,
  AUTOPILOT_DECISION_TOOL,
  AUTOPILOT_QUOTA_PER_MONTH,
  AUTOPILOT_TRIAL_DAYS,
  AUTOPILOT_TRIAL_DECISIONS,
  AUTOPILOT_TRIAL_MAX_POSITIONS,
  AUTOPILOT_TRIAL_SLOTS_PER_MONTH,
  autopilotAccess,
  autopilotTrialEndReason,
  AUTOPILOT_TOPUP_PACKAGES,
  autopilotTopupPackage,
  chargeAutopilotQuota,
  creditAutopilotTopup,
  sanitizeAutopilotTrial,
  AUTOPILOT_ASTRA_COOLDOWN_MS,
  AUTOPILOT_SCAN_RETRY_MS,
  AUTOPILOT_SCAN_VALIDITY_MS,
  AUTOPILOT_SCHEDULER_INTERVAL_MS,
  AUTOPILOT_TRIGGER_CHECK_MS,
  AUTOPILOT_TRIGGER_MAX_VALID_MS,
  AUTOPILOT_TRIGGER_MAX_WAITING,
  AutopilotStore,
  autopilotTriggerText,
  buildAutopilotLevelsContext,
  isScanTriggerTouched,
  scanTriggerCandleTouch,
  sanitizeScanTriggers,
  validateNextScanTrigger,
  autopilotBotId,
  autopilotPresetConfigured,
  autopilotQuotaRemaining,
  autopilotScanFingerprint,
  autopilotSessionKey,
  decideAutoScanAction,
  computeActivationScore,
  autopilotQuotaPacing,
  autopilotQuotaUsedToday,
  autopilotPatternDef,
  autopilotEffectiveScoreThreshold,
  autopilotEffectiveMaxPositions,
  autopilotGridMaxLayers,
  evaluateAutopilotProfitTargets,
  AUTOPILOT_GRID_STRATEGY_ID,
  AUTOPILOT_DEFAULT_ACTIVATION_SCORE,
  diagnoseAutopilotRealSession,
  astraProviderErrorDetail,
  buildAstraResponsesPayload,
  buildAutopilotLiveView,
  buildAutopilotAllPairsContext,
  buildAutopilotPresetContext,
  buildAutopilotSystemPrompt,
  engineFallbackDecision,
  engineFallbackDecisionAllPairs,
  correctAutopilotHoldWhenCandidateQualifies,
  sanitizeAutopilotReason,
  estimateAstraCostUsd,
  evaluateAutopilotRiskGate,
  isAutopilotSymbol,
  newAutopilotDecisionId,
  parseAstraResponsesResponse,
  rollAutopilotQuota,
  sanitizeAutopilotPreset,
  validateAutopilotDailyGuard,
  validateAutopilotRealPreset,
  validateAutopilotDecision,
  withinPresetHours,
  type AutopilotDecisionInput,
  type AutopilotDecisionRecord,
  type AutopilotMode,
  type AutopilotPreset,
  type AutopilotAutoScanState,
  type AutopilotScanSummary,
  type AutopilotSource,
  type AutopilotTrigger,
  type AutopilotSymbolSpecCheck,
  type AutopilotUserRecord,
} from './server/autopilot.ts';
import {
  JOURNAL_EVAL_AFTER_MS,
  JOURNAL_UNREADABLE_AFTER_MS,
  backfillJournal,
  evaluateActivationNet,
  evaluateHoldMove,
  formatWeeklyReport,
  isWeeklyReportDue,
  journalEntryFromDecision,
  lessonsAstraContext,
  lessonsFromJournal,
  pickBestRadarPair,
  radarFingerprint,
  sanitizeJournal,
  scoreJournal,
  weeklyReportKey,
  type AutopilotRadarPair,
  type AutopilotRadarState,
} from './server/autopilotLearning.ts';
import {
  AUTOPILOT_THESIS_CHECK_MS,
  buildAutopilotThesis,
  buildThesisPanelView,
  evaluateAutopilotThesis,
  evaluateThesisBreakeven,
  sanitizeAutopilotTheses,
  type AutopilotThesis,
} from './server/autopilotThesis.ts';
import {
  WaMergeQueue,
  WaNotificationStore,
  dailySummaryDedupeKey,
  dailySummaryHasActivity,
  emptyWaRecord,
  formatDailySummaryMessage,
  shouldSendDailySummary,
  formatWaBotContextLines,
  formatWaMessage,
  parseWaRecord,
  publicWaSettings,
  sanitizeWaPrefs,
  serializeWaRecord,
  shouldNotifyWa,
  withWaBotContext,
  decryptWaSecret,
  encryptWaSecret,
  isValidWaGroupId,
  mapMiraHubSendStatus,
  miraHubExternalTenantId,
  miraHubPlanForSubscription,
  sanitizeWaGroups,
  shouldReprovisionMiraHub,
  miraHubReconnectCooldownRemainingMs,
  mapMiraHubReconnectOutcome,
  waIdempotencyKey,
  normalizeWaNumber,
  maskWaNumber,
  hashWaCode,
  waCodeMatches,
  type MiraHubDesired,
  type WaGroupOption,
  type WaUserRecord,
  type WaEventType,
} from './server/waNotifications.ts';
import {
  parseWaControlCommand,
  waControlHelpText,
  waControlOwnerMenuInteractive,
  waControlConfirmState,
  waControlOtpCanSend,
  waControlOtpCheckState,
  formatWaControlAuditLine,
  formatWaMoney,
  selectWaActiveBots,
  selectWaRosterAccount,
  waControlDedupeKey,
  WA_CONTROL_DEDUPE_TTL_MS,
  formatWaActiveBotLine,
  type WaActiveBotCandidate,
  WA_CONTROL_OTP_TTL_MS,
  WA_CONTROL_CONFIRM_TTL_MS,
} from './server/waControl.ts';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const FINTAR_API_BASE = 'https://api.fintar.id/v1';

interface FintarInvoiceRecord {
  transactionId: string;
  externalId: string;
  uid: string;
  uidTag: string;
  planId: 'BASIC' | 'ADVANCED' | 'PRO';
  billingCycle: '1M' | '12M';
  amountIdr: number;
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED';
  checkoutUrl: string;
  createdAtMs: number;
  paidAtMs?: number;
  activeUntilMs?: number;
}

const fintarInvoices = new Map<string, FintarInvoiceRecord>();
const fintarExternalIndex = new Map<string, string>();

const PLAN_BILLING_PRICING: Record<'BASIC' | 'ADVANCED' | 'PRO', Record<'1M' | '12M', number>> = {
  // Basic 1M harga reguler Rp309.000; promo pengguna baru Rp49.000 bulan
  // pertama diterapkan khusus di checkout QRIS bila belum pernah promo.
  BASIC: { '1M': 309000, '12M': 309000 * 10 },
  ADVANCED: { '1M': 590000, '12M': 590000 * 10 },
  PRO: { '1M': 990000, '12M': 990000 * 10 },
};

function getFintarApiKey(): string {
  return (process.env.FINTAR_API_KEY || '').trim();
}

function getFintarWebhookSecret(): string {
  return (process.env.FINTAR_WEBHOOK_SECRET || '').trim();
}

function computeUidTag(uid: string): string {
  return createHash('sha256').update(uid).digest('hex').slice(0, 8).toUpperCase();
}

function verifyFintarSignature(
  rawBody: Buffer,
  headerV1: string | undefined,
  headerLegacy: string | undefined,
  secret: string,
  toleranceSec = 300
): boolean {
  if (!secret || rawBody.length === 0) return false;

  const verifyTimestamped = (headerVal: string): boolean => {
    let timestampStr = '';
    const signatures: string[] = [];

    for (const part of headerVal.split(',')) {
      const eqIdx = part.indexOf('=');
      if (eqIdx <= 0) continue;
      const k = part.slice(0, eqIdx).trim();
      const v = part.slice(eqIdx + 1).trim();
      if (k === 't' && !timestampStr) {
        timestampStr = v;
      } else if (k === 'v1' && /^[a-fA-F0-9]{64}$/.test(v)) {
        signatures.push(v.toLowerCase());
      }
    }

    const timestampSec = Number(timestampStr);
    if (!Number.isFinite(timestampSec) || signatures.length === 0) return false;

    const nowSec = Math.floor(Date.now() / 1000);
    if (Math.abs(nowSec - timestampSec) > toleranceSec) return false;

    const expectedHex = createHmac('sha256', secret)
      .update(Buffer.concat([Buffer.from(`${timestampStr}.`, 'utf8'), rawBody]))
      .digest('hex');
    const expectedBuf = Buffer.from(expectedHex, 'hex');

    for (const sigHex of signatures) {
      const sigBuf = Buffer.from(sigHex, 'hex');
      if (sigBuf.length === expectedBuf.length && timingSafeEqual(expectedBuf, sigBuf)) {
        return true;
      }
    }
    return false;
  };

  if (headerV1 && verifyTimestamped(headerV1)) {
    return true;
  }

  if (headerLegacy) {
    const trimmed = headerLegacy.trim();
    if (trimmed.includes('t=') && trimmed.includes('v1=')) {
      return verifyTimestamped(trimmed);
    }
    const cleanHex = trimmed.replace(/^sha256=/i, '');
    if (/^[a-fA-F0-9]{64}$/.test(cleanHex)) {
      const expectedHex = createHmac('sha256', secret).update(rawBody).digest('hex');
      const expectedBuf = Buffer.from(expectedHex, 'hex');
      const sigBuf = Buffer.from(cleanHex.toLowerCase(), 'hex');
      if (sigBuf.length === expectedBuf.length && timingSafeEqual(expectedBuf, sigBuf)) {
        return true;
      }
    }
  }

  return false;
}

function computeActiveUntilMs(billingCycle: '1M' | '12M', fromMs = Date.now()): number {
  const days = billingCycle === '12M' ? 365 : 30;
  return fromMs + days * 86_400_000;
}

function mapFintarStatus(rawStatus: unknown): FintarInvoiceRecord['status'] {
  const s = String(rawStatus || '').trim().toLowerCase();
  if (s === 'paid' || s === 'succeeded' || s === 'settled' || s === 'completed') return 'PAID';
  if (s === 'expired') return 'EXPIRED';
  if (s === 'failed' || s === 'cancelled' || s === 'canceled') return 'FAILED';
  return 'PENDING';
}

const ADMIN_EMAIL = 'de.madjor.ryo@gmail.com';
const EXNESS_PARTNER_API_BASE = 'https://my.exnessaffiliates.com';

interface FirebaseAppletConfig {
  apiKey: string;
  projectId: string;
  firestoreDatabaseId: string;
}

function getFirebaseConfig(): FirebaseAppletConfig {
  try {
    const cfgPath = path.join(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) {
      return { apiKey: '', projectId: '', firestoreDatabaseId: '' };
    }
    const parsed = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as {
      apiKey?: string;
      projectId?: string;
      firestoreDatabaseId?: string;
    };
    return {
      apiKey: String(parsed.apiKey || '').trim(),
      projectId: String(parsed.projectId || '').trim(),
      firestoreDatabaseId: String(parsed.firestoreDatabaseId || '(default)').trim(),
    };
  } catch {
    return { apiKey: '', projectId: '', firestoreDatabaseId: '' };
  }
}

interface VerifiedFirebaseUser {
  uid: string;
  email: string;
  displayName: string;
  idToken: string;
  emailVerified: boolean;
  isAdmin: boolean;
}

async function verifyFirebaseCaller(req: express.Request): Promise<VerifiedFirebaseUser | null> {
  const authHeader = String(req.headers.authorization || '');
  if (!authHeader.startsWith('Bearer ')) return null;
  const idToken = authHeader.slice(7).trim();
  if (!idToken || idToken.length > 4096) return null;

  const { apiKey } = getFirebaseConfig();
  if (!apiKey) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        signal: controller.signal,
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken }),
      }
    );
    clearTimeout(timer);
    if (!res.ok) return null;
    const json = (await res.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        displayName?: string;
        emailVerified?: boolean;
        disabled?: boolean;
      }>;
    };
    // Token sah = pemilik uid, Google maupun email/password. Email belum
    // terverifikasi bukan alasan menolak checkout; hak admin tetap hanya
    // untuk email terverifikasi (lihat firebaseCallerAuth.ts).
    const caller = callerFromFirebaseLookup(json.users?.[0], ADMIN_EMAIL);
    if (!caller) return null;
    if (caller.isAdmin) rememberScannerChannelAdminUid(caller.uid);
    return { ...caller, idToken };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

interface FirestoreReferralDoc {
  status: 'PENDING_ADMIN' | 'APPROVED' | 'REJECTED';
  exnessEmail: string;
  accountLogin: string;
  serverName: string;
  verificationMethod: 'NONE' | 'ADMIN_MANUAL';
  partnershipMatched: boolean;
  ftdVerified: boolean;
  verifiedBalanceUsd: number;
  clientUid: string;
  partnerNote: string;
  reviewedByEmail: string;
  reviewedAtMs: number;
  requestedAtMs: number;
}

async function fetchCallerReferralVerificationDocById(
  caller: VerifiedFirebaseUser,
  docId: string
): Promise<FirestoreReferralDoc | null> {
  const { projectId, firestoreDatabaseId } = getFirebaseConfig();
  if (!projectId || !firestoreDatabaseId || !docId) return null;

  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/referralVerifications/${encodeURIComponent(docId)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${caller.idToken}`,
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);
    if (!res.ok) return null;
    const raw = (await res.json()) as {
      fields?: Record<
        string,
        { stringValue?: string; booleanValue?: boolean; integerValue?: string; doubleValue?: number }
      >;
    };
    const f = raw.fields;
    if (!f) return null;
    const statusRaw = String(f.status?.stringValue || 'PENDING_ADMIN');
    const status: FirestoreReferralDoc['status'] =
      statusRaw === 'APPROVED' || statusRaw === 'REJECTED' ? statusRaw : 'PENDING_ADMIN';
    return {
      status,
      exnessEmail: String(f.exnessEmail?.stringValue || ''),
      accountLogin: String(f.accountLogin?.stringValue || ''),
      serverName: String(f.serverName?.stringValue || ''),
      verificationMethod:
        f.verificationMethod?.stringValue === 'ADMIN_MANUAL' ? 'ADMIN_MANUAL' : 'NONE',
      partnershipMatched: Boolean(f.partnershipMatched?.booleanValue),
      ftdVerified: Boolean(f.ftdVerified?.booleanValue),
      verifiedBalanceUsd: Number(
        f.verifiedBalanceUsd?.doubleValue ?? f.verifiedBalanceUsd?.integerValue ?? 0
      ),
      clientUid: String(f.clientUid?.stringValue || ''),
      partnerNote: String(f.partnerNote?.stringValue || ''),
      reviewedByEmail: String(f.reviewedByEmail?.stringValue || ''),
      reviewedAtMs: Number(f.reviewedAtMs?.integerValue ?? 0),
      requestedAtMs: Number(f.requestedAtMs?.integerValue ?? 0),
    };
  } catch {
    clearTimeout(timer);
    return null;
  }
}

async function fetchCallerReferralVerificationDoc(
  caller: VerifiedFirebaseUser
): Promise<FirestoreReferralDoc | null> {
  return fetchCallerReferralVerificationDocById(caller, caller.uid);
}

interface PartnerJwtCache {
  token: string;
  obtainedAtMs: number;
}
let partnerJwtCache: PartnerJwtCache | null = null;

interface ReferralVerifiedCacheEntry {
  uid: string;
  accountLogin: string;
  exnessEmail: string;
  clientUid: string;
  method: 'PARTNERSHIP_API' | 'ADMIN_MANUAL';
  verifiedBalanceUsd: number;
  verifiedAtMs: number;
}
const referralVerifiedCache = new Map<string, ReferralVerifiedCacheEntry>();

function getReferralCacheKey(uid: string, accountLogin?: string): string {
  const cleanLogin = String(accountLogin || '').trim().replace(/^#/, '');
  return `${uid}:${cleanLogin || 'primary'}`;
}

async function resolveAccountVerificationPolicy(
  caller: VerifiedFirebaseUser,
  rawAccountId: string,
  requestedAdditional = false
): Promise<{
  cleanAccountId: string;
  isAdditionalAccount: boolean;
  primaryDoc: FirestoreReferralDoc | null;
  perAccountDoc: FirestoreReferralDoc | null;
  isManualApprovedAccount: boolean;
}> {
  const cleanAccountId = String(rawAccountId || '').trim().replace(/^#/, '');
  const hasValidLogin = /^[1-9][0-9]*$/.test(cleanAccountId);
  const perAccountDocId = hasValidLogin ? `${caller.uid}_acc_${cleanAccountId}` : '';

  const [primaryDoc, perAccountDoc] = await Promise.all([
    fetchCallerReferralVerificationDocById(caller, caller.uid),
    perAccountDocId
      ? fetchCallerReferralVerificationDocById(caller, perAccountDocId)
      : Promise.resolve(null),
  ]);

  const primaryKnownLogin =
    primaryDoc?.accountLogin && /^[1-9][0-9]*$/.test(primaryDoc.accountLogin)
      ? primaryDoc.accountLogin
      : '';

  let hasOtherActiveSession = false;
  const sessionKeys = exnessSessionKeysByUid.get(caller.uid);
  if (sessionKeys && sessionKeys.size > 0) {
    for (const k of sessionKeys) {
      const s = exnessSessions.get(k);
      if (!s) continue;
      const sLogin = getExnessSessionAccountId(s);
      if (sLogin && cleanAccountId && sLogin !== cleanAccountId) {
        hasOtherActiveSession = true;
        break;
      }
    }
  }

  const isAdditionalAccount =
    !caller.isAdmin &&
    Boolean(
      requestedAdditional ||
        perAccountDoc ||
        (primaryKnownLogin && hasValidLogin && primaryKnownLogin !== cleanAccountId) ||
        hasOtherActiveSession
    );

  const isManualApprovedAccount = isAdditionalAccount
    ? Boolean(
        hasValidLogin &&
          perAccountDoc?.status === 'APPROVED' &&
          perAccountDoc.verificationMethod === 'ADMIN_MANUAL' &&
          perAccountDoc.accountLogin === cleanAccountId
      )
    : Boolean(
        primaryDoc?.status === 'APPROVED' &&
          (!hasValidLogin || primaryDoc.accountLogin === cleanAccountId)
      );

  return {
    cleanAccountId,
    isAdditionalAccount,
    primaryDoc,
    perAccountDoc,
    isManualApprovedAccount,
  };
}

function isExnessPartnershipConfigured(): boolean {
  const staticToken = (process.env.EXNESS_PARTNER_TOKEN || '').trim();
  const login = (process.env.EXNESS_PARTNER_LOGIN || '').trim();
  const password = (process.env.EXNESS_PARTNER_PASSWORD || '').trim();
  return Boolean(staticToken || (login && password));
}

async function getExnessPartnerJwt(forceRefresh = false): Promise<string> {
  const login = (process.env.EXNESS_PARTNER_LOGIN || '').trim();
  const password = (process.env.EXNESS_PARTNER_PASSWORD || '').trim();
  const staticToken = (process.env.EXNESS_PARTNER_TOKEN || '').trim();

  if (login && password) {
    const now = Date.now();
    if (!forceRefresh && partnerJwtCache && now - partnerJwtCache.obtainedAtMs < 12 * 60_000) {
      return partnerJwtCache.token;
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${EXNESS_PARTNER_API_BASE}/api/v2/auth/`, {
        method: 'POST',
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'MiraTradeAI/1.0',
        },
        body: JSON.stringify({ login, password }),
      });
      clearTimeout(timer);
      if (res.ok) {
        const json = (await res.json().catch(() => null)) as { token?: string } | null;
        if (json?.token) {
          partnerJwtCache = { token: String(json.token), obtainedAtMs: Date.now() };
          return partnerJwtCache.token;
        }
      }
    } catch {
      clearTimeout(timer);
    }
  }

  return staticToken;
}

async function partnerApiFetch<T = Record<string, unknown>>(
  apiPath: string,
  options: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T | null }> {
  const exec = async (forceRefresh: boolean) => {
    const jwt = await getExnessPartnerJwt(forceRefresh);
    if (!jwt) return { ok: false, status: 503, data: null };
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const res = await fetch(`${EXNESS_PARTNER_API_BASE}${apiPath}`, {
        ...options,
        signal: controller.signal,
        headers: {
          Authorization: `JWT ${jwt}`,
          'Content-Type': 'application/json',
          Accept: 'application/json',
          'User-Agent': 'MiraTradeAI/1.0',
          ...(options.headers || {}),
        },
      });
      clearTimeout(timer);
      const data = (await res.json().catch(() => null)) as T | null;
      return { ok: res.ok, status: res.status, data };
    } catch {
      clearTimeout(timer);
      return { ok: false, status: 502, data: null };
    }
  };

  let result = await exec(false);
  if (result.status === 401 && process.env.EXNESS_PARTNER_LOGIN && process.env.EXNESS_PARTNER_PASSWORD) {
    result = await exec(true);
  }
  return result;
}

export interface PartnerVerificationResult {
  partnershipConfigured: boolean;
  partnershipMatched: boolean;
  ftdVerified: boolean;
  balanceVerified: boolean;
  autoVerified: boolean;
  verifiedBalanceUsd: number;
  clientUid: string;
  matchedAccounts: string[];
  partnerNote: string;
  requiresAdminApproval?: boolean;
}

async function verifyExnessPartnerReferral(params: {
  exnessEmail?: string;
  accountLogin?: string;
  liveBalanceUsd?: number;
}): Promise<PartnerVerificationResult> {
  const cleanEmail = String(params.exnessEmail || '').trim().toLowerCase();
  const cleanAccount = String(params.accountLogin || '').trim().replace(/^#/, '');
  const hasValidLogin = /^[1-9][0-9]*$/.test(cleanAccount);
  const liveBalance =
    typeof params.liveBalanceUsd === 'number' && Number.isFinite(params.liveBalanceUsd)
      ? params.liveBalanceUsd
      : undefined;

  if (!isExnessPartnershipConfigured()) {
    return {
      partnershipConfigured: false,
      partnershipMatched: false,
      ftdVerified: false,
      balanceVerified: liveBalance !== undefined ? liveBalance >= 100 : false,
      autoVerified: false,
      verifiedBalanceUsd: liveBalance ?? 0,
      clientUid: '',
      matchedAccounts: [],
      partnerNote:
        'API Partnership Exness belum dikonfigurasi di server. Pengajuan akan masuk antrean verifikasi Admin.',
    };
  }

  let partnershipMatched = false;
  let clientUid = '';
  const matchedAccounts = new Set<string>();

  // Step 1: Check trading account directly in partner client accounts report
  if (hasValidLogin) {
    const accReport = await partnerApiFetch<{
      data?: Array<{
        client_uid?: string;
        client_account?: string | number;
      }>;
    }>(`/api/reports/clients/accounts/?client_account=${encodeURIComponent(cleanAccount)}`, {
      method: 'GET',
    });

    if (accReport.ok && Array.isArray(accReport.data?.data)) {
      for (const row of accReport.data.data) {
        const rowAcc = String(row.client_account || '').trim();
        if (rowAcc) matchedAccounts.add(rowAcc);
        if (rowAcc === cleanAccount && row.client_uid) {
          partnershipMatched = true;
          clientUid = String(row.client_uid).trim();
          break;
        }
      }
    }
  }

  // Step 2: Check affiliation via Exness email
  if (cleanEmail && cleanEmail.includes('@')) {
    const affRes = await partnerApiFetch<{
      affiliation?: boolean;
      accounts?: Array<string | number>;
      client_uid?: string;
    }>('/api/partner/affiliation/', {
      method: 'POST',
      body: JSON.stringify({ email: cleanEmail }),
    });

    if (affRes.ok && affRes.data) {
      if (Array.isArray(affRes.data.accounts)) {
        for (const a of affRes.data.accounts) {
          const s = String(a || '').trim();
          if (s) matchedAccounts.add(s);
        }
      }
      if (affRes.data.affiliation === true) {
        partnershipMatched = true;
        if (!clientUid && affRes.data.client_uid) {
          clientUid = String(affRes.data.client_uid).trim();
        }
      }
    }
  }

  // Step 3: Check FTD & deposit bucket via v2/reports/clients
  let ftdReceived = false;
  let depositRangeId = 0;
  let ftdRangeId = 0;
  let balanceRangeId = 0;
  let clientStatus = '';

  if (clientUid) {
    const clientRes = await partnerApiFetch<{
      data?: Array<{
        client_uid?: string;
        ftd_received?: boolean;
        client_status?: string;
        client_balance?: number;
        deposit_amount?: number;
        ftd_amount?: number;
      }>;
    }>(`/api/v2/reports/clients/?client_uid=${encodeURIComponent(clientUid)}`, {
      method: 'GET',
    });

    if (clientRes.ok && Array.isArray(clientRes.data?.data) && clientRes.data.data.length > 0) {
      const row = clientRes.data.data[0];
      ftdReceived = Boolean(row.ftd_received);
      depositRangeId = Number(row.deposit_amount ?? 0);
      ftdRangeId = Number(row.ftd_amount ?? 0);
      balanceRangeId = Number(row.client_balance ?? 0);
      clientStatus = String(row.client_status || '');
    }
  }

  // Exness Partner V2 range IDs: 1=0, 2=<$50, 3=$50-$250, 4=$250-$1000, 5=$1000-$5000, 6=$5000+
  const guaranteed250Plus = depositRangeId >= 4 || ftdRangeId >= 4 || balanceRangeId >= 4;
  const ftdIn50To250Bucket = ftdReceived && (depositRangeId === 3 || ftdRangeId === 3 || balanceRangeId === 3);
  const ftdVerified = ftdReceived && (guaranteed250Plus || ftdIn50To250Bucket);

  const liveBalanceVerified = liveBalance !== undefined ? liveBalance >= 100 : false;
  const balanceVerified = liveBalance !== undefined ? liveBalanceVerified : guaranteed250Plus;
  const verifiedBalanceUsd =
    liveBalance !== undefined ? liveBalance : guaranteed250Plus ? 250 : ftdIn50To250Bucket ? 50 : 0;

  const autoVerified = partnershipMatched && ftdVerified && balanceVerified;

  let partnerNote = '';
  if (!partnershipMatched) {
    partnerNote =
      'Email atau ID Akun belum terdeteksi di daftar afiliasi Exness Partner. Jika baru daftar, sistem sinkronisasi Exness bisa membutuhkan beberapa menit atau ajukan verifikasi manual Admin.';
  } else if (!ftdVerified) {
    partnerNote = `Akun terdeteksi di referral Exness (${clientStatus || 'ACTIVE'}), namun FTD/deposit belum tercatat di laporan partner.`;
  } else if (!balanceVerified) {
    partnerNote =
      'Referral & FTD terdeteksi di rentang $50-$250. Hubungkan akun Live MT5/API dengan saldo >= $100 untuk aktivasi otomatis, atau tunggu konfirmasi manual Admin.';
  } else {
    partnerNote = `Terverifikasi otomatis via Exness Partnership API (UID: ${clientUid || 'partner'}).`;
  }

  return {
    partnershipConfigured: true,
    partnershipMatched,
    ftdVerified,
    balanceVerified,
    autoVerified,
    verifiedBalanceUsd,
    clientUid,
    matchedAccounts: Array.from(matchedAccounts).slice(0, 12),
    partnerNote,
  };
}

const app = express();

// Rate limit longgar per IP (lihat server/rateLimit.ts). Jalur non-/api
// termasuk /.well-known/assetlinks.json bebas limit agar verifikasi TWA
// tidak terblokir; webhook Fintar juga bebas (dilindungi HMAC).
app.use(rateLimit);

// Proxy helper login Firebase (lihat server/authProxy.ts): meneruskan
// /__/auth/* ke <project>.firebaseapp.com secara transparan supaya
// authDomain bisa memakai miratrade.biz.id. Harus sebelum express.json
// agar body POST helper diteruskan apa adanya. Selama authDomain masih
// domain lama, jalur ini tidak dipakai alur login berjalan.
app.use(authProxy);

// Raw-body route MUST precede express.json so Fintar-Signature(-V1) HMAC validates exact bytes
app.post(
  '/api/billing/fintar/webhook',
  express.raw({ type: '*/*', limit: '256kb' }),
  (req, res) => {
    const webhookSecret = getFintarWebhookSecret();
    if (!webhookSecret) {
      return res.status(503).json({ error: 'FINTAR_WEBHOOK_SECRET is not configured' });
    }

    const rawBuf = Buffer.isBuffer(req.body)
      ? req.body
      : Buffer.from(typeof req.body === 'string' ? req.body : '', 'utf8');
    const rawBody = rawBuf.toString('utf8');
    const sigV1 = req.header('Fintar-Signature-V1') || req.header('fintar-signature-v1');
    const sigLegacy = req.header('Fintar-Signature') || req.header('fintar-signature');

    if (!verifyFintarSignature(rawBuf, sigV1, sigLegacy, webhookSecret)) {
      return res.status(401).json({ error: 'Invalid webhook signature' });
    }

    let payload: {
      id?: unknown;
      type?: unknown;
      data?: Record<string, unknown>;
    } | null = null;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return res.status(400).json({ error: 'Malformed JSON body' });
    }

    const eventType = String(payload?.type || '').trim().toLowerCase();
    const data = payload?.data && typeof payload.data === 'object' ? payload.data : {};
    const txId = String(data.payment_request_id || data.id || '').trim();
    const extId = String(data.external_id || '').trim();
    const resolvedTxId = txId || (extId ? fintarExternalIndex.get(extId) || '' : '');

    if (resolvedTxId && fintarInvoices.has(resolvedTxId)) {
      const existing = fintarInvoices.get(resolvedTxId)!;
      if (eventType === 'payment.paid' || mapFintarStatus(data.status) === 'PAID') {
        const paidAmount = Number(data.amount ?? existing.amountIdr);
        if (Number.isFinite(paidAmount) && paidAmount >= existing.amountIdr) {
          const paidAtMs = Date.now();
          existing.status = 'PAID';
          existing.paidAtMs = paidAtMs;
          existing.activeUntilMs = computeActiveUntilMs(existing.billingCycle, paidAtMs);
          fintarInvoices.set(resolvedTxId, existing);
        }
      } else if (eventType === 'payment.expired' || mapFintarStatus(data.status) === 'EXPIRED') {
        if (existing.status !== 'PAID') {
          existing.status = 'EXPIRED';
          fintarInvoices.set(resolvedTxId, existing);
        }
      } else if (eventType === 'payment.failed' || mapFintarStatus(data.status) === 'FAILED') {
        if (existing.status !== 'PAID') {
          existing.status = 'FAILED';
          fintarInvoices.set(resolvedTxId, existing);
        }
      }
    }

    return res.json({ received: true });
  }
);

// Webhook payment.paid dari MiraPay. Body mentah diverifikasi HMAC
// PAYMENT_HUB_WEBHOOK_SECRET; pelunasan idempotent lewat klaim hub.
app.post(
  '/api/billing/payment-hub/webhook',
  express.raw({ type: 'application/json', limit: '64kb' }),
  async (req, res) => {
    const cfg = paymentHubConfig();
    if (!cfg || !cfg.webhookSecret) {
      return res.status(503).json({ error: 'Payment hub tidak terkonfigurasi.' });
    }
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const signature = String(req.headers['x-mirapay-signature'] || '');
    const expected = Buffer.from(
      `sha256=${createHmac('sha256', cfg.webhookSecret).update(rawBody).digest('hex')}`,
    );
    const given = Buffer.from(signature.trim());
    if (expected.length !== given.length || !timingSafeEqual(expected, given)) {
      return res.status(401).json({ error: 'Tanda tangan webhook tidak valid.' });
    }
    let payload: Record<string, unknown>;
    try {
      payload = JSON.parse(rawBody);
    } catch {
      return res.status(400).json({ error: 'Body webhook tidak valid.' });
    }
    if (payload.event !== 'payment.paid' || !payload.external_id || !payload.invoice_id) {
      return res.json({ ok: true, ignored: true });
    }
    const inv = qrisInvoiceStore
      .list(500)
      .find((i) => i.externalId === String(payload.external_id));
    if (!inv) return res.status(404).json({ error: 'Invoice tidak ditemukan.' });
    settleHubInvoice(inv, {
      invoice_id: String(payload.invoice_id),
      external_id: String(payload.external_id),
      status: 'paid',
      amount: Number(payload.amount) || 0,
      unique_code: 0,
      amount_payable: Number(payload.amount_payable) || 0,
      qris_payload: null,
      paid_at: (payload.paid_at as string) || null,
    });
    return res.json({ ok: true, status: qrisInvoiceStore.get(inv.transactionId)?.status || inv.status });
  },
);

// Webhook kendali EA lewat WA (tahap 1-2): MiraHub meneruskan chat
// pribadi ke nomor MiraHub pelanggan yang cocok pola perintah EA,
// bertanda tangan HMAC webhookSecret koneksi aplikasi tenant.
// Raw-body sebelum express.json agar HMAC atas byte persis.
app.post(
  '/api/wa-control/webhook',
  express.raw({ type: 'application/json', limit: '64kb' }),
  async (req, res) => {
    const rawBody = Buffer.isBuffer(req.body) ? req.body.toString('utf8') : '';
    const signature = String(req.headers['x-mirahub-signature'] || '');
    const result = await handleWaControlWebhook(rawBody, signature).catch((err) => {
      console.warn('[wa-control] webhook gagal', err instanceof Error ? err.message : err);
      return { status: 500, body: { ok: false, error: 'Kendali EA gagal diproses.' } };
    });
    return res.status(result.status).json(result.body);
  }
);

app.use(express.json({ limit: '1mb' }));

const PORT = Number(process.env.PORT) || 3000;

// Initialize Gemini SDK on server side only
const getGeminiClient = () => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) return null;
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
};

// In-memory dual-mode session store (private keys & MT5 passwords never leave server memory)
interface ExnessInstrumentCondition {
  pointDigits: number;
  execMode: 'instant' | 'market';
  volumeMin: number;
  volumeMax: number;
  volumeStep: number;
}

type ExnessSession =
  | {
      method: 'exness_api';
      uid?: string;
      isAdmin?: boolean;
      exnessEmail?: string;
      gatewayUrl: string;
      accessPoint: string;
      accountId: string;
      accountType: 'REAL' | 'TRIAL';
      accountName: string;
      apiKey: string;
      privateKey: KeyObject;
      connectedAt: number;
      lastEquity: number;
      lastBalance: number;
      instrumentConditions: Map<string, ExnessInstrumentCondition>;
    }
  | {
      method: 'tickerall';
      uid?: string;
      isAdmin?: boolean;
      exnessEmail?: string;
      bridgeEndpoint: string;
      tickerAllAccountId: string;
      accountLogin: string;
      serverName: string;
      accountType: 'REAL' | 'TRIAL';
      currency?: string;
      apiToken: string;
      connectedAt: number;
      lastEquity: number;
      lastBalance: number;
      subscriptionExpiresAtMs?: number | null;
      subscriptionExpiredCleanupAt?: number;
      resolvedSymbols?: Map<string, string>;
      symbolsLoaded?: boolean;
      brokerSpecCache?: Map<string, BrokerSymbolSpec>;
      brokerPriceCache?: Map<string, { quote: BrokerQuote; fetchedAt: number }>;
      brokerCandleCache?: Map<string, { candles: ServerCandle[]; fetchedAt: number }>;
    };

const exnessSessions = new Map<string, ExnessSession>();
const exnessSessionsByUid = new Map<string, string>();
const exnessSessionKeysByUid = new Map<string, Set<string>>();


// ---------------------------------------------------------------------------
// Notifikasi WhatsApp MiraTrade ke grup WhatsApp buatan pelanggan
// sendiri, dikirim lewat akun MiraHub pelanggan (keputusan pengguna
// 26 Des 2026: "Ubah ke akun MiraHub pelanggan" + "Notifikasi ke group
// aja yg dibuat pelanggan"). Pairing nomor + kuota WA ada di sisi
// pelanggan; tiap kiriman sukses memotong kuota WA-nya sekali.
// TIDAK ada fallback ke nomor sistem/nomor pribadi: belum pairing /
// belum pilih grup / kuota habis / koneksi otomatis belum tersedia =
// gagal jelas tercatat di panel, tidak dikirim ke mana pun.
// Default mati; pelanggan memilih grup dari device MiraHub-nya sendiri
// (bukti kepemilikan, tanpa kode verifikasi nomor) + jenis notifikasi.
// ---------------------------------------------------------------------------
const waDataDir =
  (process.env.DEMO_ENGINE_DATA_DIR || '').trim() ||
  (process.env.RAILWAY_VOLUME_MOUNT_PATH || '').trim() ||
  path.join(__dirname, 'data');
const waStore = new WaNotificationStore(waDataDir);
const waQueue = new WaMergeQueue();

// Panel admin AI Scanner -> saluran WhatsApp (Format B edukasi + hasil).
// Sumber hanya scan akun demo admin; kuota pelanggan tidak dipotong.
// Adapter kontrak asli gateway WhatsApp admin yang sudah live
// (docs/scanner-channel-gateway.md); env belum lengkap = panel
// menampilkan keadaan belum terhubung + langkahnya, tidak mengirim.
const scannerChannelStore = new ScannerChannelStore(waDataDir);
const channelGateway = createChannelGatewayClient();
function rememberScannerChannelAdminUid(uid: string): void {
  if (!uid || scannerChannelStore.state.adminUid === uid) return;
  scannerChannelStore.state.adminUid = uid;
  try {
    scannerChannelStore.save();
  } catch {
    // Identifikasi admin dicoba lagi pada panggilan admin berikutnya.
  }
}
function enqueueScannerChannelPost(
  uid: string,
  entry: ScannerJournalEntry,
  opts: { verifiedDemoAdmin?: boolean; source?: ScannerChannelSource } = {}
): { outcome: string; reason?: string } | null {
  // Hanya akun demo admin: uid harus cocok dengan admin teridentifikasi.
  if (!scannerChannelStore.state.adminUid || uid !== scannerChannelStore.state.adminUid) {
    return null;
  }
  try {
    const post = scannerChannelStore.enqueueScan(entry, Date.now(), opts);
    return { outcome: post.status, reason: post.error };
  } catch (err) {
    console.warn('[scanner-channel] gagal antre scan:', err instanceof Error ? err.message : err);
    return { outcome: 'skipped', reason: 'Gagal mencatat scan untuk saluran di server.' };
  }
}

const MIRAHUB_BASE_URL = (
  (process.env.MIRAHUB_BASE_URL || '').trim() || 'https://hub.era5758.biz.id'
).replace(/\/+$/, '');

/** Secret provisioning server-only; kosong = koneksi otomatis belum tersedia. */
function miraHubProvisioningSecret(): string {
  return (process.env.MIRAHUB_PROVISIONING_SECRET || '').trim();
}

/**
 * Kunci enkripsi kredensial MiraHub + data WA lama. Utamakan env
 * MIRATRADE_WA_NOTIF_SECRET, lalu secret provisioning MiraHub
 * (server-only). Fallback terakhir konstanta pengembangan — TIDAK
 * aman untuk produksi, pasang salah satu env di atas di Railway;
 * bila env baru dipasang sesudah kredensial terenkripsi konstanta,
 * dekripsi gagal dan provisioning ulang otomatis menggantinya.
 */
function waEncryptionSecret(): string {
  return (
    (process.env.MIRATRADE_WA_NOTIF_SECRET || '').trim() ||
    miraHubProvisioningSecret() ||
    'miratrade-wa-notif'
  );
}

/** Dekripsi mencoba kunci env sekarang + fallback pengembangan lama. */
function decryptWaValueAny(payload: string): string | null {
  const candidates = [
    waEncryptionSecret(),
    (process.env.MIRATRADE_WA_NOTIF_SECRET || '').trim(),
    miraHubProvisioningSecret(),
    'miratrade-wa-notif',
  ].filter(Boolean);
  for (const secret of Array.from(new Set(candidates))) {
    const value = decryptWaSecret(payload, secret);
    if (value) return value;
  }
  return null;
}

interface MiraHubCredentials {
  apiKey: string;
  webhookSecret: string;
}

function miraHubCredentialsOf(record: WaUserRecord | null): MiraHubCredentials | null {
  const enc = record?.mirahub?.credentialsEnc;
  if (!enc) return null;
  const plain = decryptWaValueAny(enc);
  if (!plain) return null;
  try {
    const parsed = JSON.parse(plain) as Partial<MiraHubCredentials>;
    if (!parsed.apiKey) return null;
    return { apiKey: String(parsed.apiKey), webhookSecret: String(parsed.webhookSecret || '') };
  } catch {
    return null;
  }
}

async function miraHubFetch(
  pathName: string,
  init: { method?: string; headers?: Record<string, string>; body?: unknown } = {}
): Promise<{ httpStatus: number; data: any }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    const res = await fetch(`${MIRAHUB_BASE_URL}${pathName}`, {
      method: init.method || 'GET',
      signal: controller.signal,
      headers: { Accept: 'application/json', ...(init.headers || {}) },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
    });
    const data = await res.json().catch(() => null);
    return { httpStatus: res.status, data };
  } finally {
    clearTimeout(timer);
  }
}

function recordWaSendOutcome(
  uid: string,
  record: WaUserRecord,
  status: string,
  message: string
): void {
  record.lastSendStatus = status;
  record.lastSendError = status === 'sent' ? undefined : message.slice(0, 300);
  record.lastSendAtMs = Date.now();
  if (record.mirahub) {
    record.mirahub.lastError = status === 'sent' ? undefined : message.slice(0, 300);
    record.mirahub.lastErrorAtMs = Date.now();
  }
  waStore.set(uid, record);
}

// Provisioning per pengguna diserialkan: kredensial MiraHub berotasi
// tiap panggilan sah, dua panggilan bersamaan bisa saling menimpa.
const waProvisionInFlight = new Map<string, Promise<boolean>>();

async function provisionMiraHubOnce(
  uid: string,
  record: WaUserRecord,
  desired: MiraHubDesired & { ownerEmail: string; tenantName: string }
): Promise<boolean> {
  const secret = miraHubProvisioningSecret();
  if (!secret) {
    record.mirahub = {
      ...(record.mirahub || {}),
      lastError: 'Koneksi otomatis MiraHub belum tersedia.',
      lastErrorAtMs: Date.now(),
    };
    waStore.set(uid, record);
    return false;
  }
  try {
    const { httpStatus, data } = await miraHubFetch('/api/provisioning/tenants', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-MiraHub-Provisioning-Secret': secret,
      },
      body: {
        product: 'miratrade',
        externalTenantId: miraHubExternalTenantId(uid),
        tenantName: desired.tenantName,
        ownerEmail: desired.ownerEmail,
        plan: desired.plan,
        quota: { whatsapp: desired.quotaWhatsapp, ai: 0 },
      },
    });
    const apiKey = data?.credentials?.apiKey;
    if (httpStatus < 200 || httpStatus >= 300 || !apiKey) {
      record.mirahub = {
        ...(record.mirahub || {}),
        lastError:
          httpStatus === 401 || httpStatus === 503
            ? 'Koneksi otomatis MiraHub belum tersedia.'
            : 'Koneksi otomatis MiraHub gagal. Coba buka panel ini lagi sebentar.',
        lastErrorAtMs: Date.now(),
      };
      waStore.set(uid, record);
      console.warn(`[wa-notif] provisioning MiraHub gagal http=${httpStatus} uid=${uid.slice(0, 6)}…`);
      return false;
    }
    // Simpan atomik: kredensial baru + plan/kuota/email dalam satu record.
    record.mirahub = {
      ...(record.mirahub || {}),
      credentialsEnc: encryptWaSecret(
        JSON.stringify({
          apiKey: String(apiKey),
          webhookSecret: String(data.credentials.webhookSecret || ''),
        }),
        waEncryptionSecret()
      ),
      plan: desired.plan,
      quotaWhatsapp: desired.quotaWhatsapp,
      ownerEmail: desired.ownerEmail,
      externalTenantId: miraHubExternalTenantId(uid),
      provisionedAtMs: Date.now(),
      unauthorized: undefined,
      lastError: undefined,
    };
    waStore.set(uid, record);
    return true;
  } catch {
    record.mirahub = {
      ...(record.mirahub || {}),
      lastError: 'Koneksi otomatis MiraHub belum tersedia (MiraHub tidak terjangkau).',
      lastErrorAtMs: Date.now(),
    };
    waStore.set(uid, record);
    return false;
  }
}

function provisionMiraHubSerialized(
  uid: string,
  record: WaUserRecord,
  desired: MiraHubDesired & { ownerEmail: string; tenantName: string }
): Promise<boolean> {
  const existing = waProvisionInFlight.get(uid);
  if (existing) return existing;
  const run = provisionMiraHubOnce(uid, record, desired).finally(() => {
    waProvisionInFlight.delete(uid);
  });
  waProvisionInFlight.set(uid, run);
  return run;
}

/**
 * Pastikan kredensial MiraHub ada sesuai paket/email sekarang.
 * Provisioning ulang hanya bila belum ada, plan/kuota/email berubah,
 * atau dipaksa sesudah 401. Langganan tidak terbaca (UNKNOWN) tidak
 * menurunkan kuota yang sudah ada dari tebakan.
 */
async function ensureMiraHubCredentials(
  caller: VerifiedFirebaseUser,
  record: WaUserRecord,
  forceAfter401 = false
): Promise<{ desired: MiraHubDesired; subscriptionStatus: string; provisioned: boolean | null }> {
  const sub = await fetchCallerSubscription(caller);
  const desired = miraHubPlanForSubscription(sub);
  const full = {
    ...desired,
    ownerEmail: caller.email,
    tenantName: (caller.displayName || caller.email.split('@')[0] || 'MiraTrade').slice(0, 80),
  };
  const hasUsable = Boolean(miraHubCredentialsOf(record));
  const needs =
    forceAfter401 ||
    !hasUsable ||
    shouldReprovisionMiraHub(record.mirahub, full);
  let provisioned: boolean | null = null;
  if (needs && !(desired.reason === 'unknown' && hasUsable && !forceAfter401)) {
    provisioned = await provisionMiraHubSerialized(caller.uid, record, full);
    if (provisioned) await saveWaRecord(caller, record);
  }
  return { desired, subscriptionStatus: sub.status, provisioned };
}

/** Provisioning ulang dari data tersimpan (pengiriman latar tanpa token). */
async function reprovisionMiraHubFromRecord(
  uid: string,
  record: WaUserRecord
): Promise<boolean> {
  const mh = record.mirahub;
  if (!mh?.ownerEmail || !mh.plan) return false;
  return provisionMiraHubSerialized(uid, record, {
    plan: mh.plan,
    quotaWhatsapp: mh.quotaWhatsapp ?? 0,
    active: (mh.quotaWhatsapp ?? 0) > 0,
    reason: 'active',
    ownerEmail: mh.ownerEmail,
    tenantName: mh.ownerEmail.split('@')[0] || 'MiraTrade',
  });
}

interface MiraHubStatusResult {
  ok: boolean;
  unauthorized: boolean;
  paired: boolean;
  senderNumberMasked: string;
  quota: { limit: number; used: number; remaining: number; periodKey: string } | null;
  tenantStatus: string;
  message: string;
}

async function fetchMiraHubStatus(record: WaUserRecord): Promise<MiraHubStatusResult> {
  const creds = miraHubCredentialsOf(record);
  if (!creds) {
    return {
      ok: false, unauthorized: false, paired: false, senderNumberMasked: '',
      quota: null, tenantStatus: '',
      message: miraHubProvisioningSecret()
        ? 'Akun MiraHub belum terhubung otomatis.'
        : 'Koneksi otomatis MiraHub belum tersedia.',
    };
  }
  try {
    const { httpStatus, data } = await miraHubFetch('/api/integrations/whatsapp-status', {
      headers: { Authorization: `Bearer ${creds.apiKey}` },
    });
    if (httpStatus === 401 || httpStatus === 403) {
      return {
        ok: false, unauthorized: true, paired: false, senderNumberMasked: '',
        quota: null, tenantStatus: '', message: 'Koneksi MiraHub ditolak.',
      };
    }
    if (httpStatus < 200 || httpStatus >= 300 || !data) {
      return {
        ok: false, unauthorized: false, paired: Boolean(record.mirahub?.paired),
        senderNumberMasked: record.mirahub?.senderNumberMasked || '',
        quota: record.mirahub?.quota || null,
        tenantStatus: record.mirahub?.tenantStatus || '',
        message: 'Status MiraHub tidak terbaca. Coba lagi sebentar.',
      };
    }
    const q = data.quota || {};
    return {
      ok: true,
      unauthorized: false,
      paired: Boolean(data.paired),
      senderNumberMasked: String(data.senderNumberMasked || ''),
      quota: {
        limit: Math.max(0, Math.round(Number(q.limit) || 0)),
        used: Math.max(0, Math.round(Number(q.used) || 0)),
        remaining: Math.max(0, Math.round(Number(q.remaining) || 0)),
        periodKey: String(q.periodKey || ''),
      },
      tenantStatus: String(data.tenantStatus || ''),
      message: '',
    };
  } catch {
    return {
      ok: false, unauthorized: false, paired: Boolean(record.mirahub?.paired),
      senderNumberMasked: record.mirahub?.senderNumberMasked || '',
      quota: record.mirahub?.quota || null,
      tenantStatus: record.mirahub?.tenantStatus || '',
      message: 'MiraHub tidak terjangkau. Coba lagi sebentar.',
    };
  }
}

function applyMiraHubStatus(record: WaUserRecord, status: MiraHubStatusResult): void {
  record.mirahub = {
    ...(record.mirahub || {}),
    paired: status.paired,
    senderNumberMasked: status.senderNumberMasked,
    quota: status.quota || record.mirahub?.quota,
    tenantStatus: status.tenantStatus,
    unauthorized: status.unauthorized || undefined,
    lastStatusAtMs: Date.now(),
    lastError: status.ok
      ? status.paired
        ? record.mirahub?.lastError
        : 'WhatsApp MiraHub Anda belum pairing.'
      : status.message,
    lastErrorAtMs: Date.now(),
  };
}

async function fetchMiraHubGroups(
  record: WaUserRecord
): Promise<{ ok: boolean; unauthorized: boolean; paired: boolean; groups: WaGroupOption[]; message: string }> {
  const creds = miraHubCredentialsOf(record);
  if (!creds) {
    return {
      ok: false, unauthorized: false, paired: false, groups: [],
      message: miraHubProvisioningSecret()
        ? 'Akun MiraHub belum terhubung otomatis.'
        : 'Koneksi otomatis MiraHub belum tersedia.',
    };
  }
  try {
    const { httpStatus, data } = await miraHubFetch('/api/integrations/whatsapp-groups', {
      headers: { Authorization: `Bearer ${creds.apiKey}` },
    });
    if (httpStatus === 401 || httpStatus === 403) {
      return { ok: false, unauthorized: true, paired: false, groups: [], message: 'Koneksi MiraHub ditolak.' };
    }
    if (httpStatus < 200 || httpStatus >= 300 || !data) {
      return {
        ok: false, unauthorized: false, paired: Boolean(record.mirahub?.paired), groups: [],
        message: 'Daftar grup WhatsApp tidak terbaca. Coba muat ulang sebentar.',
      };
    }
    return {
      ok: true,
      unauthorized: false,
      paired: Boolean(data.paired),
      groups: sanitizeWaGroups(data.groups),
      message: data.paired ? '' : 'WhatsApp MiraHub Anda belum pairing.',
    };
  } catch {
    return {
      ok: false, unauthorized: false, paired: Boolean(record.mirahub?.paired), groups: [],
      message: 'MiraHub tidak terjangkau. Coba muat ulang sebentar.',
    };
  }
}

/**
 * Kirim satu pesan ke grup terpilih lewat MiraHub pelanggan.
 * apiKey ditolak 401 -> provisioning ulang sekali lalu coba sekali lagi
 * dengan idempotencyKey yang sama (kuota tidak terpotong dobel).
 */
async function sendWaToGroup(
  uid: string,
  record: WaUserRecord,
  message: string,
  idempotencyKey: string,
  caller?: VerifiedFirebaseUser,
  image?: { imageDataUrl: string; kind?: string }
): Promise<{ ok: boolean; status: string; retryable: boolean; message: string }> {
  if (!isValidWaGroupId(record.groupId)) {
    const outcome = {
      ok: false, status: 'no_group', retryable: false,
      message: 'Grup WhatsApp tujuan belum dipilih. Pilih grup di Pengaturan dulu.',
    };
    recordWaSendOutcome(uid, record, outcome.status, outcome.message);
    return outcome;
  }
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const creds = miraHubCredentialsOf(record);
    if (!creds) {
      const outcome = mapMiraHubSendStatus('unavailable', 503);
      recordWaSendOutcome(uid, record, outcome.status, outcome.message);
      return outcome;
    }
    try {
      const { httpStatus, data } = await miraHubFetch('/api/integrations/send-whatsapp', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${creds.apiKey}`,
        },
        body: {
          groupId: record.groupId,
          message,
          idempotencyKey,
          kind: image?.kind || 'miratrade_notification',
          ...(image?.imageDataUrl ? { imageDataUrl: image.imageDataUrl } : {}),
        },
      });
      const rawStatus = data?.status || (data?.ok ? 'sent' : '');
      const outcome = mapMiraHubSendStatus(rawStatus, httpStatus, data?.message);
      if (outcome.status === 'unauthorized' && attempt === 0) {
        const reprovisioned = caller
          ? (await ensureMiraHubCredentials(caller, record, true), Boolean(miraHubCredentialsOf(record)))
          : await reprovisionMiraHubFromRecord(uid, record);
        if (reprovisioned) continue;
      }
      recordWaSendOutcome(uid, record, outcome.status, outcome.message);
      if (caller) await saveWaRecord(caller, record).catch(() => null);
      return outcome;
    } catch {
      const outcome = {
        ok: false, status: 'error', retryable: true,
        message: 'MiraHub tidak terjangkau. Notifikasi belum terkirim.',
      };
      recordWaSendOutcome(uid, record, outcome.status, outcome.message);
      return outcome;
    }
  }
  const outcome = mapMiraHubSendStatus('unauthorized', 401);
  recordWaSendOutcome(uid, record, outcome.status, outcome.message);
  return outcome;
}

// Record notifikasi WA disimpan persisten bersama di Firestore
// users/{uid}/waNotifications/settings (recordJson, token pemilik) dan
// dicerminkan ke store file lokal untuk pengiriman latar (order/bot)
// yang tidak membawa token pengguna. Sebelumnya record hanya di file
// volume lokal: restart/redeploy di antara "Kirim kode" dan "Verifikasi"
// menghapus hash kode sehingga verifikasi menjawab belum ada kode.
function waRecordDocUrl(caller: VerifiedFirebaseUser): string | null {
  const { projectId, firestoreDatabaseId } = getFirebaseConfig();
  if (!projectId || !firestoreDatabaseId) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/users/${encodeURIComponent(caller.uid)}/waNotifications/settings`;
}

async function loadWaRecord(caller: VerifiedFirebaseUser) {
  const url = waRecordDocUrl(caller);
  if (url) {
    try {
      const r = await fetch(url, {
        headers: { Authorization: `Bearer ${caller.idToken}`, Accept: 'application/json' },
      });
      if (r.ok) {
        const raw = (await r.json()) as { fields?: { recordJson?: { stringValue?: string } } };
        const parsed = parseWaRecord(raw.fields?.recordJson?.stringValue || '');
        if (parsed) {
          // Bacaan Firestore bisa basi sesudah OTP baru disimpan lokal:
          // jangan timpa OTP pending lokal yang lebih baru, kalau tidak
          // UI kehilangan state otpPending dan kolom kode tidak muncul.
          const local = waStore.get(caller.uid);
          if (
            local?.controlOtpHash &&
            Number(local.controlOtpExpiresAtMs || 0) > Number(parsed.controlOtpExpiresAtMs || 0)
          ) {
            parsed.controlOtpHash = local.controlOtpHash;
            parsed.controlOtpNumberEnc = local.controlOtpNumberEnc;
            parsed.controlOtpNumberMasked = local.controlOtpNumberMasked;
            parsed.controlOtpPurpose = local.controlOtpPurpose;
            parsed.controlOtpExpiresAtMs = local.controlOtpExpiresAtMs;
            parsed.controlOtpAttempts = local.controlOtpAttempts;
            parsed.controlOtpSentAtMs = local.controlOtpSentAtMs;
          }
          waStore.set(caller.uid, parsed);
          return parsed;
        }
      }
    } catch {
      // Firestore tidak terjangkau: pakai cermin lokal.
    }
  }
  return waStore.get(caller.uid);
}

async function saveWaRecord(
  caller: VerifiedFirebaseUser,
  record: ReturnType<typeof emptyWaRecord>
): Promise<{ local: boolean; remote: boolean }> {
  const local = waStore.set(caller.uid, record);
  const url = waRecordDocUrl(caller);
  if (!url) return { local, remote: false };
  const fields = {
    recordJson: { stringValue: serializeWaRecord(record) },
    updatedAtMs: { integerValue: String(Date.now()) },
  };
  const mask = Object.keys(fields)
    .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
    .join('&');
  const r = await fetch(`${url}?${mask}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${caller.idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  }).catch(() => null);
  if (!r?.ok) {
    console.warn(`[wa-notif] simpan Firestore gagal status=${r?.status ?? 'network'} uid=${caller.uid.slice(0, 6)}…`);
  }
  return { local, remote: Boolean(r?.ok) };
}

function enqueueWaNotification(
  uid: string,
  type: WaEventType,
  line: string,
  dedupeKey: string,
  dedupeWindowMs = 0
): boolean {
  const record = waStore.get(uid);
  if (!shouldNotifyWa(record, type, dedupeKey, dedupeWindowMs)) {
    // Gagal jelas tercatat bila pengguna mengaktifkan tetapi jalur
    // grup/MiraHub belum siap — tidak dikirim ke mana pun.
    if (record?.enabled && !isValidWaGroupId(record.groupId)) {
      recordWaSendOutcome(uid, record, 'no_group', 'Grup WhatsApp tujuan belum dipilih. Pilih grup di Pengaturan dulu.');
    } else if (record?.enabled && isValidWaGroupId(record.groupId) && !record.mirahub?.credentialsEnc) {
      recordWaSendOutcome(uid, record, 'unavailable', 'Koneksi otomatis MiraHub belum tersedia. Notifikasi tidak dikirim ke mana pun.');
    }
    return false;
  }
  record!.lastEventKeys = { ...(record!.lastEventKeys || {}), [dedupeKey]: Date.now() };
  waStore.set(uid, record!);
  waQueue.enqueue(uid, type, line, Date.now(), waIdempotencyKey(uid, type, dedupeKey));
  return true;
}

/**
 * Notifikasi Mira AI Scanner Pro ke grup pelanggan: SATU pesan gambar
 * snapshot B Lengkap + caption detail alasan, idempotency per kejadian
 * scanner, kuota WA terpotong sekali per kiriman sukses di MiraHub.
 * Gambar gagal dibuat/dikirim = status gagal jujur, tidak jatuh ke
 * teks saja.
 */
function enqueueScannerWaNotification(
  uid: string,
  entry: ScannerJournalEntry,
  onResult?: (result: { ok: boolean; status: string; message: string }) => void
): { status: ScannerJournalEntry['waStatus']; error?: string } {
  const record = waStore.get(uid);
  if (!record?.enabled || !sanitizeWaPrefs(record.prefs).scanner) {
    return { status: 'SKIPPED_PREF' };
  }
  if (!isValidWaGroupId(record.groupId) || !record.mirahub?.credentialsEnc) {
    recordWaSendOutcome(
      uid,
      record,
      'no_group',
      'Grup WhatsApp tujuan belum dipilih / MiraHub belum terhubung. Snapshot scanner tidak dikirim.'
    );
    return {
      status: 'SKIPPED_NO_GROUP',
      error: 'Grup WhatsApp belum dipilih atau MiraHub belum terhubung.',
    };
  }
  const dedupeKey = `scanner-${entry.id}`;
  if (!shouldNotifyWa(record, 'scanner', dedupeKey, 24 * 60 * 60_000)) {
    // Sudah pernah diantrekan (idempotent) atau batas jam tercapai.
    const already = Boolean(record.lastEventKeys?.[dedupeKey]);
    return already
      ? { status: 'QUEUED' }
      : { status: 'FAILED', error: 'Batas notifikasi WhatsApp per jam tercapai.' };
  }
  let imageDataUrl: string;
  try {
    imageDataUrl = scannerSnapshotDataUrl(entry);
  } catch (err) {
    const message = `Snapshot scanner gagal dibuat: ${err instanceof Error ? err.message : String(err)}`;
    recordWaSendOutcome(uid, record, 'scanner_snapshot_failed', message);
    onResult?.({ ok: false, status: 'scanner_snapshot_failed', message });
    return { status: 'FAILED', error: message };
  }
  record.lastEventKeys = { ...(record.lastEventKeys || {}), [dedupeKey]: Date.now() };
  waStore.set(uid, record);
  waQueue.enqueueImage({
    uid,
    type: 'scanner',
    lines: [],
    firstAtMs: Date.now(),
    attempts: 0,
    idempotencyKey: waIdempotencyKey(uid, 'scanner', dedupeKey),
    imageDataUrl,
    caption: formatScannerCaption(entry),
    scannerEntryId: entry.id,
    onScannerResult: onResult,
  });
  return { status: 'QUEUED' };
}

let waQueueRunning = false;
async function processWaQueue(): Promise<void> {
  if (waQueueRunning) return;
  waQueueRunning = true;
  try {
    for (const msg of waQueue.drainReady()) {
      const record = waStore.get(msg.uid);
      if (!record?.enabled || !isValidWaGroupId(record.groupId)) {
        msg.onScannerResult?.({
          ok: false,
          status: 'skipped_no_group',
          message: 'Notifikasi WhatsApp grup belum aktif atau grup belum dipilih.',
        });
        continue;
      }
      const outcome = await sendWaToGroup(
        msg.uid,
        record,
        msg.imageDataUrl ? msg.caption || '' : formatWaMessage(msg.type, msg.lines),
        msg.idempotencyKey,
        undefined,
        msg.imageDataUrl
          ? {
              imageDataUrl: msg.imageDataUrl,
              kind: msg.type === 'daytrade' ? 'miratrade_daytrade' : 'miratrade_scanner',
            }
          : undefined
      );
      if (outcome.ok) {
        record.sentAtMs = [...(record.sentAtMs || []).filter((t) => Date.now() - t < 60 * 60_000), Date.now()];
        waStore.set(msg.uid, record);
        console.log(`[wa-notif] terkirim ke grup uid=${msg.uid.slice(0, 6)}… grup=${record.groupName || '-'} jenis=${msg.type}`);
      } else if (outcome.retryable && msg.attempts < 2) {
        // Retry kunci idempotensi sama: kuota tidak terpotong dobel.
        msg.attempts += 1;
        msg.firstAtMs = Date.now();
        waQueue.requeue(msg);
      } else {
        // not_paired/quota_exceeded/dll: berhenti, status jelas di panel.
        console.warn(`[wa-notif] gagal uid=${msg.uid.slice(0, 6)}… jenis=${msg.type} status=${outcome.status}`);
        msg.onScannerResult?.(outcome);
      }
      if (outcome.ok) msg.onScannerResult?.(outcome);
    }
  } finally {
    waQueueRunning = false;
  }
}
const waQueueTimer = setInterval(() => { void processWaQueue(); }, 5_000);
waQueueTimer.unref?.();

// Registri konteks bot Real untuk notifikasi WA: klien mendaftarkan
// metadata terstruktur botnya (nama/strategi/indikator/parameter GRID)
// lewat heartbeat lease eksekutor + payload order. Server memformat +
// memvalidasinya (formatWaBotContextLines) dan menyimpannya persisten
// per pengguna+seri bot, supaya watcher posisi broker bisa mencocokkan
// komentar order MiraTrade-BOT-xxx dengan bot+indikator pemicunya walau
// aplikasi sedang tertutup. Tanpa registrasi, pesan hanya menyebut seri
// bot dari komentar broker — indikator tidak dikarang.
const waBotContextPath = path.join(waDataDir, 'wa-bot-contexts.json');
type WaBotContextRecord = {
  label: string;
  updatedAtMs: number;
  /** Nama strategi preset terdaftar klien (untuk pemetaan EA LIVE). */
  strategyName?: string;
  scalpingStrategyId?: string;
};
const waBotContexts: Record<string, Record<string, WaBotContextRecord>> = (() => {
  try {
    const parsed = JSON.parse(fs.readFileSync(waBotContextPath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
})();

function persistWaBotContexts(): void {
  try {
    fs.mkdirSync(waDataDir, { recursive: true });
    const tmp = `${waBotContextPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(waBotContexts), { mode: 0o600 });
    fs.renameSync(tmp, waBotContextPath);
  } catch {
    console.warn('[wa-notif] gagal menyimpan konteks bot');
  }
}

function registerWaBotContext(
  uid: string,
  botId: string,
  serial: string,
  rawContext: unknown
): void {
  if (!uid || !rawContext || typeof rawContext !== 'object') return;
  const label = formatWaBotContextLines({
    ...(rawContext as Record<string, unknown>),
    ...(serial ? { serial } : {}),
  }).join('\n');
  if (!label) return;
  if (!waBotContexts[uid]) waBotContexts[uid] = {};
  const raw = rawContext as Record<string, unknown>;
  const cleanField = (v: unknown, max: number) =>
    typeof v === 'string' && v.trim() ? v.trim().slice(0, max) : undefined;
  const record: WaBotContextRecord = {
    label: label.slice(0, 600),
    updatedAtMs: Date.now(),
    strategyName: cleanField(raw.strategyName, 120),
    scalpingStrategyId: cleanField(raw.scalpingStrategyId, 60),
  };
  if (serial) waBotContexts[uid][serial] = record;
  if (botId) waBotContexts[uid][botId] = record;
  // Batasi registri per pengguna (bot lama yang sudah tidak dipakai).
  const entries = Object.entries(waBotContexts[uid]).sort(
    (a, b) => b[1].updatedAtMs - a[1].updatedAtMs
  );
  waBotContexts[uid] = Object.fromEntries(entries.slice(0, 60));
  persistWaBotContexts();
}

function waBotContextForComment(uid: string, comment?: string): string {
  const serial = String(comment || '').match(/MiraTrade-(BOT-\d{3,4})/)?.[1] || '';
  if (serial && waBotContexts[uid]?.[serial]?.label) return waBotContexts[uid][serial].label;
  return serial ? `Bot: ${serial}` : '';
}

/**
 * Nama EA strip MiraLive untuk serial bot milik satu pengguna, dari
 * konteks bot terdaftar (strategyName terstruktur, cadangan label).
 * Serial adalah nomor instance, bukan preset, jadi tanpa konteks
 * terdaftar hasilnya null dan feed melabeli generik jujur.
 */
function liveFeedEaNameForSerial(uid: string, serial: string): string | null {
  const record = uid ? waBotContexts[uid]?.[serial] : undefined;
  if (!record) return null;
  return (
    eaNameFromBotContextLabel(record.strategyName) ||
    eaNameFromBotContextLabel(record.label)
  );
}

function waBotContextLabelsForUid(uid: string, max = 3): string[] {
  const seen = new Set<string>();
  const labels: string[] = [];
  const records = Object.values(waBotContexts[uid] || {}).sort(
    (a, b) => b.updatedAtMs - a.updatedAtMs
  );
  for (const record of records) {
    if (!record?.label || seen.has(record.label)) continue;
    seen.add(record.label);
    labels.push(record.label);
    if (labels.length >= max) break;
  }
  return labels;
}

// ---------------------------------------------------------------------------
// Web Push: order-close notifications that arrive even when the app is closed.
// Subscriptions live in server memory (same lifetime as the broker sessions
// below); the client re-registers on every app open while the notification
// toggle is on, so a server restart self-heals on next open.
// Requires env: VAPID_PUBLIC_KEY, VAPID_PRIVATE_KEY, VAPID_SUBJECT.
// ---------------------------------------------------------------------------

interface PushSubscriptionRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  recordedAtMs?: number;
}

const pushSubscriptionsByUid = new Map<string, Map<string, PushSubscriptionRecord>>();
// Endpoints explicitly expired/unsubscribed in this process, so the
// merge-on-save persistence does not resurrect them from disk.
const removedPushEndpoints = new Set<string>();

interface StoredVapidKeys {
  publicKey: string;
  privateKey: string;
  subject: string;
  createdAtMs: number;
}

let cachedAutoVapid: StoredVapidKeys | null = null;

function getVapidKeysFilePath(): string {
  const baseDir =
    (process.env.DEMO_ENGINE_DATA_DIR || '').trim() ||
    (process.env.RAILWAY_VOLUME_MOUNT_PATH || '').trim() ||
    path.join(__dirname, 'data');
  return path.join(baseDir, 'vapid-keys.json');
}

function resolveVapidSubject(): string {
  const explicit = (process.env.VAPID_SUBJECT || '').trim();
  if (explicit) return explicit;
  const appUrl = (process.env.APP_URL || '').trim();
  if (appUrl.startsWith('https://')) return appUrl;
  return 'https://miratrade.biz.id';
}

function getVapidConfig(): { publicKey: string; privateKey: string; subject: string; autoGenerated: boolean } | null {
  const envPub = (process.env.VAPID_PUBLIC_KEY || '').trim();
  const envPriv = (process.env.VAPID_PRIVATE_KEY || '').trim();
  const subject = resolveVapidSubject();
  if (envPub && envPriv) {
    return { publicKey: envPub, privateKey: envPriv, subject, autoGenerated: false };
  }

  if (cachedAutoVapid?.publicKey && cachedAutoVapid?.privateKey) {
    return { ...cachedAutoVapid, subject, autoGenerated: true };
  }

  const keyFile = getVapidKeysFilePath();
  try {
    if (fs.existsSync(keyFile)) {
      const parsed = JSON.parse(fs.readFileSync(keyFile, 'utf8')) as Partial<StoredVapidKeys>;
      if (parsed.publicKey && parsed.privateKey) {
        cachedAutoVapid = {
          publicKey: String(parsed.publicKey),
          privateKey: String(parsed.privateKey),
          subject: String(parsed.subject || subject),
          createdAtMs: Number(parsed.createdAtMs || Date.now()),
        };
        return { ...cachedAutoVapid, subject, autoGenerated: true };
      }
    }
  } catch (err) {
    console.warn('[push] Failed reading persisted VAPID keys, regenerating:', (err as Error)?.message);
  }

  try {
    const generated = webpush.generateVAPIDKeys();
    const record: StoredVapidKeys = {
      publicKey: generated.publicKey,
      privateKey: generated.privateKey,
      subject,
      createdAtMs: Date.now(),
    };
    fs.mkdirSync(path.dirname(keyFile), { recursive: true });
    const tmpPath = `${keyFile}.tmp`;
    fs.writeFileSync(tmpPath, JSON.stringify(record, null, 2), { mode: 0o600 });
    fs.renameSync(tmpPath, keyFile);
    cachedAutoVapid = record;
    console.log(
      `[push] Auto-generated VAPID keypair at ${keyFile}. Set VAPID_PUBLIC_KEY & VAPID_PRIVATE_KEY env vars for permanent keys across ephemeral redeploys.`
    );
    return { ...record, autoGenerated: true };
  } catch (err) {
    console.error('[push] Unable to generate VAPID keys:', (err as Error)?.message);
    return null;
  }
}

let vapidConfiguredFor = '';
function ensureVapidConfigured(): boolean {
  const cfg = getVapidConfig();
  if (!cfg) return false;
  const fingerprint = `${cfg.subject}|${cfg.publicKey}`;
  if (vapidConfiguredFor !== fingerprint) {
    webpush.setVapidDetails(cfg.subject, cfg.publicKey, cfg.privateKey);
    vapidConfiguredFor = fingerprint;
  }
  return true;
}

interface PushSendResult {
  configured: boolean;
  registered: number;
  sent: number;
  failed: number;
  expired: number;
  lastStatusCode?: number;
  lastError?: string;
}

async function sendPushToUser(
  uid: string,
  payload: { title: string; body: string; tag?: string; url?: string }
): Promise<PushSendResult> {
  const subs = pushSubscriptionsByUid.get(uid);
  const registered = subs?.size ?? 0;
  if (!ensureVapidConfigured()) {
    return { configured: false, registered, sent: 0, failed: 0, expired: 0 };
  }
  if (!subs || subs.size === 0) {
    return { configured: true, registered: 0, sent: 0, failed: 0, expired: 0 };
  }
  const body = JSON.stringify(payload);
  let sent = 0;
  let failed = 0;
  let expired = 0;
  let lastStatusCode: number | undefined;
  let lastError: string | undefined;
  await Promise.allSettled(
    Array.from(subs.values()).map(async (sub) => {
      try {
        await webpush.sendNotification(sub, body, { TTL: 3600 });
        sent += 1;
      } catch (err) {
        const typed = err as { statusCode?: number; body?: string; message?: string };
        const statusCode = typed?.statusCode;
        lastStatusCode = statusCode;
        if (statusCode === 404 || statusCode === 410 || statusCode === 401 || statusCode === 403) {
          // 404/410: subscription gone. 401/403: VAPID key mismatch —
          // this subscription can never receive from the current keys.
          subs.delete(sub.endpoint);
          removedPushEndpoints.add(sub.endpoint);
          expired += 1;
        } else {
          failed += 1;
          const rawReason = String(typed?.body || typed?.message || 'Push send failed')
            .replace(/\s+/g, ' ')
            .slice(0, 180);
          lastError = rawReason;
          console.warn(`[push] sendNotification failed (status=${statusCode ?? 'unknown'}): ${rawReason}`);
        }
      }
    })
  );
  if (subs.size === 0) pushSubscriptionsByUid.delete(uid);
  demoEngine.savePushSubscriptions(pushSubscriptionsByUid, removedPushEndpoints);
  return { configured: true, registered, sent, failed, expired, lastStatusCode, lastError };
}

interface WatchedPosition {
  positionId: string;
  symbol: string;
  side: 'BUY' | 'SELL';
  lot: number;
  unrealizedPnl: number;
  comment?: string;
}

// Positions only (no account info), for the close watcher. Returns null when
// the broker read fails so a transient error never looks like "all closed".
async function fetchSessionPositions(session: ExnessSession): Promise<WatchedPosition[] | null> {
  try {
    if (session.method === 'tickerall') {
      const posRes = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/positions`,
        session.apiToken,
        { method: 'GET' },
        7000
      ).catch(() => null);
      const rows =
        posRes && posRes.ok && posRes.data && !Array.isArray(posRes.data)
          ? (posRes.data as Record<string, unknown>).positions
          : null;
      if (!Array.isArray(rows)) return null;
      return normalizeTickerAllPositions(rows).map((pos) => ({
        positionId: pos.id,
        symbol: canonicalizeBrokerSymbol(pos.symbol) || pos.symbol,
        side: pos.type.includes('SELL') ? ('SELL' as const) : ('BUY' as const),
        lot: pos.volume,
        unrealizedPnl: pos.unrealizedProfit,
        comment: pos.comment || '',
      }));
    }

    const snapRes = await exnessSignedFetchJson<{
      account_state?: { balance?: string; equity?: string };
      positions?: Array<Record<string, unknown>>;
    }>(
      session.accessPoint,
      `/v1/trading/accounts/${session.accountId}/snapshot`,
      'GET',
      session.apiKey,
      session.privateKey
    );
    if (!snapRes.ok || !snapRes.data?.account_state) return null;
    const rawPositions = Array.isArray(snapRes.data.positions) ? snapRes.data.positions : [];
    return rawPositions
      .map((p) => {
        const rawSym = String(p.instrument || p.symbol || 'XAUUSD');
        return {
          positionId: String(p.position_id || p.id || ''),
          symbol: canonicalizeBrokerSymbol(rawSym) || rawSym,
          side: String(p.side || p.direction || '').toUpperCase() === 'SELL' ? ('SELL' as const) : ('BUY' as const),
          lot: Number(p.volume ?? 0.01),
          unrealizedPnl: Number(p.profit ?? p.unrealized_pnl ?? p.pnl ?? 0),
          comment: typeof p.comment === 'string' ? p.comment : '',
        };
      })
      .filter((p) => p.positionId);
  } catch {
    return null;
  }
}

// Last seen open positions per broker session key. First sighting is a
// baseline only; a position that disappears afterwards was closed
// (TP/SL/manual) and triggers a push to the session owner.
const watchedPositionsBySession = new Map<string, Map<string, WatchedPosition>>();
let pushWatcherRunning = false;

async function runOrderClosePushWatcher(): Promise<void> {
  if (pushWatcherRunning) return;
  const anyWaActive = waStore
    .entries()
    .some(([, r]) => r.enabled && isValidWaGroupId(r.groupId) && r.mirahub?.credentialsEnc);
  if (!getVapidConfig() && !anyWaActive) return;
  pushWatcherRunning = true;
  try {
    for (const [sessionKey, session] of Array.from(exnessSessions.entries())) {
      const uid = session.uid;
      if (!uid) continue;
      // Only poll broker sessions whose owner enabled push or WhatsApp.
      const waRecord = waStore.get(uid);
      const waActive = Boolean(waRecord?.enabled && isValidWaGroupId(waRecord?.groupId));
      if (!pushSubscriptionsByUid.get(uid)?.size && !waActive) {
        watchedPositionsBySession.delete(sessionKey);
        continue;
      }
      const positions = await fetchSessionPositions(session);
      if (!positions) continue;
      const current = new Map(positions.map((p) => [p.positionId, p]));
      const previous = watchedPositionsBySession.get(sessionKey);
      watchedPositionsBySession.set(sessionKey, current);
      if (!previous) continue; // baseline
      const opened = Array.from(current.values()).filter((p) => !previous.has(p.positionId));
      for (const p of opened.slice(0, 3)) {
        enqueueWaNotification(uid, 'order_open', withWaBotContext(`${p.symbol} ${p.side} ${p.lot} lot dibuka`, waBotContextForComment(uid, p.comment)), `open-${sessionKey}-${p.positionId}`, 24 * 60 * 60_000);
      }
      if (opened.length > 3) {
        enqueueWaNotification(uid, 'order_open', `+${opened.length - 3} order lain dibuka`, `open-more-${sessionKey}-${Date.now()}`, 0);
      }
      // Peringatan margin/drawdown (hanya pengguna WA yang memilihnya).
      if (waActive && session.method === 'tickerall' && sanitizeWaPrefs(waRecord!.prefs).margin_warning) {
        const detail = await fetchTickerAllAccountDetail(session.tickerAllAccountId, session.apiToken, 7000).catch(() => null);
        const info = detail?.info;
        if (info && info.margin > 0 && (info.marginLevel < 150 || (info.balance > 0 && info.equity < info.balance * 0.8))) {
          enqueueWaNotification(
            uid,
            'margin_warning',
            `Margin level ${Math.round(info.marginLevel)}%, equity $${info.equity.toFixed(2)} dari saldo $${info.balance.toFixed(2)}. Periksa posisi terbuka Anda.`,
            `margin-${sessionKey}`,
            6 * 60 * 60_000
          );
        }
      }
      const closed = Array.from(previous.values()).filter((p) => !current.has(p.positionId));
      if (closed.length === 0) continue;
      const netPnl = closed.reduce((acc, p) => acc + p.unrealizedPnl, 0);
      const lines = closed
        .slice(0, 3)
        .map((p) =>
          withWaBotContext(
            `${p.symbol} ${p.side} ${p.lot} lot ${p.unrealizedPnl >= 0 ? '+' : '-'}$${Math.abs(p.unrealizedPnl).toFixed(2)} tertutup`,
            waBotContextForComment(uid, p.comment)
          )
        );
      if (closed.length > 3) lines.push(`+${closed.length - 3} order lain`);
      for (const line of lines) {
        enqueueWaNotification(uid, 'order_close', line, `close-${sessionKey}-${line}`, 24 * 60 * 60_000);
      }
      await sendPushToUser(uid, {
        title:
          closed.length === 1
            ? 'Order tertutup'
            : `${closed.length} order tertutup (${netPnl >= 0 ? '+' : '-'}$${Math.abs(netPnl).toFixed(2)})`,
        body: lines.join('\n'),
        tag: `miratrade-order-close-${sessionKey}-${Date.now()}`,
        url: '/',
      });
    }
    // Forget watchers for sessions that no longer exist.
    for (const key of Array.from(watchedPositionsBySession.keys())) {
      if (!exnessSessions.has(key)) watchedPositionsBySession.delete(key);
    }
  } finally {
    pushWatcherRunning = false;
  }
}

const pushWatcherTimer = setInterval(() => {
  void runOrderClosePushWatcher();
}, 30_000);
pushWatcherTimer.unref?.();

// Ringkasan agregat read-only SuperApps ERA5758 (Sprint 1).
// Header x-superapps-secret vs env SUPERAPPS_SUMMARY_SECRET
// (konstan-waktu via hash). Env kosong = 503, secret salah = 401.
// Hanya angka agregat pengguna/langganan, tanpa data pribadi/akun
// trading/saldo, tanpa mutasi. Agregat lintas pengguna butuh env
// service account Firebase (lihat server/superappsSummary.ts);
// belum terpasang = 503 jujur, bukan angka karangan.
app.get('/api/internal/superapps-summary', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  const auth = checkSuperappsSecret(
    req.header('x-superapps-secret'),
    process.env.SUPERAPPS_SUMMARY_SECRET
  );
  if (auth === 'disabled') {
    return res.status(503).json({ error: 'Ringkasan SuperApps belum aktif di server ini.' });
  }
  if (auth !== 'ok') {
    return res.status(401).json({ error: 'Tidak berwenang.' });
  }
  try {
    const { projectId, firestoreDatabaseId } = getFirebaseConfig();
    const profiles = await fetchMiratradeProfiles({
      firestoreDatabaseId,
      fallbackProjectId: projectId,
    });
    if (!profiles) {
      return res.status(503).json({
        error: 'Sumber data ringkasan belum terkonfigurasi di server ini.',
        code: 'SUMMARY_DATA_NOT_CONFIGURED',
      });
    }
    return res.json(summarizeMiratradeProfiles(profiles));
  } catch (error) {
    console.error('Gagal membuat ringkasan SuperApps MiraTrade:', error);
    return res.status(500).json({ error: 'Gagal membuat ringkasan.' });
  }
});

app.get('/api/push/vapid-public-key', (_req, res) => {
  const cfg = getVapidConfig();
  return res.json({ configured: Boolean(cfg), publicKey: cfg?.publicKey || '' });
});

app.post('/api/push/subscribe', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ ok: false, error: AUTH_REQUIRED_MESSAGE });
  }
  const sub = req.body?.subscription as PushSubscriptionRecord | undefined;
  const endpoint = String(sub?.endpoint || '');
  const p256dh = String(sub?.keys?.p256dh || '');
  const auth = String(sub?.keys?.auth || '');
  if (!endpoint.startsWith('https://') || endpoint.length > 2048 || !p256dh || !auth) {
    return res.status(400).json({ ok: false, error: 'Subscription tidak valid.' });
  }
  let subs = pushSubscriptionsByUid.get(caller.uid);
  if (!subs) {
    subs = new Map();
    pushSubscriptionsByUid.set(caller.uid, subs);
  }
  removedPushEndpoints.delete(endpoint);
  subs.set(endpoint, { endpoint, keys: { p256dh, auth }, recordedAtMs: Date.now() });
  demoEngine.savePushSubscriptions(pushSubscriptionsByUid, removedPushEndpoints);
  return res.json({ ok: true, configured: Boolean(getVapidConfig()), registered: subs.size });
});

app.post('/api/push/test', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ ok: false, error: AUTH_REQUIRED_MESSAGE });
  }
  const result = await sendPushToUser(caller.uid, {
    title: 'MiraTrade',
    body: 'Notifikasi uji berhasil — push order akan masuk seperti ini.',
    tag: 'miratrade-push-test',
    url: '/',
  });
  if (!result.configured) {
    return res.json({
      ok: false,
      ...result,
      message: 'Push belum terkonfigurasi di server (VAPID belum terpasang).',
    });
  }
  if (result.registered === 0) {
    return res.json({
      ok: false,
      ...result,
      message:
        'Belum ada perangkat terdaftar. Nyalakan toggle notifikasi order di aplikasi ini dulu, lalu coba lagi.',
    });
  }
  return res.json({
    ok: result.sent > 0,
    ...result,
    message:
      result.sent > 0
        ? `Notifikasi uji terkirim ke ${result.sent} perangkat.`
        : 'Notifikasi uji gagal terkirim ke perangkat terdaftar.',
  });
});

app.post('/api/push/unsubscribe', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ ok: false, error: AUTH_REQUIRED_MESSAGE });
  }
  const endpoint = String(req.body?.endpoint || '');
  const subs = pushSubscriptionsByUid.get(caller.uid);
  if (endpoint) removedPushEndpoints.add(endpoint);
  if (subs && endpoint) {
    subs.delete(endpoint);
    if (subs.size === 0) pushSubscriptionsByUid.delete(caller.uid);
    demoEngine.savePushSubscriptions(pushSubscriptionsByUid, removedPushEndpoints);
  }
  return res.json({ ok: true });
});

/**
 * Panel dibuka / diaktifkan: provisioning MiraHub otomatis idempotent
 * (hanya bila perlu), lalu status pairing + kuota dibaca segar.
 * apiKey ditolak 401 -> provisioning ulang sekali, status dibaca lagi.
 */
async function waSettingsPayload(caller: VerifiedFirebaseUser) {
  const record = (await loadWaRecord(caller)) ?? emptyWaRecord();
  const { desired, subscriptionStatus } = await ensureMiraHubCredentials(caller, record);
  let status = await fetchMiraHubStatus(record);
  if (status.unauthorized) {
    await ensureMiraHubCredentials(caller, record, true);
    status = await fetchMiraHubStatus(record);
  }
  if (miraHubCredentialsOf(record)) {
    applyMiraHubStatus(record, status);
    await saveWaRecord(caller, record);
  } else {
    waStore.set(caller.uid, record);
  }
  return {
    record,
    payload: publicWaSettings(record, Boolean(miraHubProvisioningSecret()), Date.now(), {
      autoConnectAvailable: Boolean(miraHubProvisioningSecret()),
      subscriptionActive: desired.active,
      subscriptionStatus,
    }),
  };
}

app.get('/api/wa-notifications/settings', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const { payload } = await waSettingsPayload(caller);
  return res.json({ ok: true, ...payload });
});

// Tombol "Hubungkan ulang MiraHub": provisioning ulang idempotent untuk
// akun yang login itu sendiri (tanpa tempel API key; secret tetap
// server-side). Berbeda dari pairing nomor WhatsApp: provisioning
// menyambungkan koneksi MiraHub, pairing dilakukan pelanggan di
// hub.era5758.biz.id. Cooldown per pengguna mencegah spam rotasi
// kredensial dari tekan berulang.
const waReconnectLastAttemptAtMs = new Map<string, number>();

app.post('/api/wa-notifications/reconnect-mirahub', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const cooldownMs = miraHubReconnectCooldownRemainingMs(
    waReconnectLastAttemptAtMs.get(caller.uid)
  );
  if (cooldownMs > 0) {
    const { payload } = await waSettingsPayload(caller);
    return res.status(429).json({
      ok: false,
      code: 'MIRAHUB_RECONNECT_TOO_SOON',
      error: `Baru saja dicoba. Tunggu ${Math.ceil(cooldownMs / 1000)} detik lalu tekan Hubungkan ulang MiraHub lagi.`,
      ...payload,
    });
  }
  waReconnectLastAttemptAtMs.set(caller.uid, Date.now());
  const record = (await loadWaRecord(caller)) ?? emptyWaRecord();
  const { provisioned } = await ensureMiraHubCredentials(caller, record, true);
  const { payload } = await waSettingsPayload(caller);
  const outcome = mapMiraHubReconnectOutcome({
    provisioned: provisioned === true,
    disconnected: payload.mirahub?.status === 'disconnected',
    paired: Boolean(payload.mirahub?.paired),
    senderNumberMasked: payload.mirahub?.senderNumberMasked || '',
    lastError: record.mirahub?.lastError || payload.mirahub?.lastError || '',
  });
  return res.status(outcome.ok ? 200 : 502).json({
    ok: outcome.ok,
    code: outcome.code,
    reconnected: outcome.ok,
    ...payload,
    message: outcome.ok ? outcome.message : undefined,
    error: outcome.ok ? undefined : outcome.message,
  });
});

app.get('/api/wa-notifications/groups', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const record = (await loadWaRecord(caller)) ?? emptyWaRecord();
  await ensureMiraHubCredentials(caller, record);
  let result = await fetchMiraHubGroups(record);
  if (result.unauthorized) {
    await ensureMiraHubCredentials(caller, record, true);
    result = await fetchMiraHubGroups(record);
  }
  if (record.mirahub) {
    record.mirahub.paired = result.paired;
    if (!result.ok) record.mirahub.lastError = result.message;
    await saveWaRecord(caller, record);
  }
  return res.json({
    ok: result.ok,
    paired: result.paired,
    groups: result.groups,
    selectedGroupId: isValidWaGroupId(record.groupId) ? record.groupId : '',
    selectedGroupName: record.groupName || '',
    message: result.message,
  });
});

app.post('/api/wa-notifications/group', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const groupId = String(req.body?.groupId || '').trim();
  if (!isValidWaGroupId(groupId)) {
    return res.status(400).json({ ok: false, error: 'Grup WhatsApp tidak valid.' });
  }
  const record = (await loadWaRecord(caller)) ?? emptyWaRecord();
  await ensureMiraHubCredentials(caller, record);
  let result = await fetchMiraHubGroups(record);
  if (result.unauthorized) {
    await ensureMiraHubCredentials(caller, record, true);
    result = await fetchMiraHubGroups(record);
  }
  if (!result.paired) {
    const { payload } = await waSettingsPayload(caller);
    return res.status(409).json({
      ok: false,
      code: 'WA_NOT_PAIRED',
      error: 'WhatsApp MiraHub Anda belum pairing. Pairing dulu di hub.era5758.biz.id (login email yang sama).',
      ...payload,
    });
  }
  // Grup wajib ada di daftar device pelanggan sendiri (bukti kepemilikan).
  const chosen = result.groups.find((g) => g.groupId === groupId);
  if (!chosen) {
    const { payload } = await waSettingsPayload(caller);
    return res.status(400).json({
      ok: false,
      code: 'WA_GROUP_NOT_MEMBER',
      error: 'Grup itu tidak ditemukan di WhatsApp MiraHub Anda. Pastikan nomor MiraHub Anda ada di grup itu, lalu muat ulang daftar grup.',
      ...payload,
    });
  }
  record.groupId = chosen.groupId;
  record.groupName = chosen.name;
  record.enabled = true;
  record.lastSendError = undefined;
  if (record.mirahub) record.mirahub.lastError = undefined;
  await saveWaRecord(caller, record);
  const { payload } = await waSettingsPayload(caller);
  return res.json({
    ok: true,
    ...payload,
    message: `Grup "${chosen.name}" dipilih. Sekarang notifikasi dikirim ke grup pilihanmu.`,
  });
});

// Kode verifikasi nomor pribadi tidak lagi dipakai: tujuan sekarang
// grup WhatsApp pilihan pelanggan dari device MiraHub-nya sendiri.
app.post('/api/wa-notifications/request-code', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  return res.status(410).json({
    ok: false,
    code: 'WA_CODE_REPLACED_BY_GROUP',
    error: 'Verifikasi nomor tidak lagi dipakai. Pairing WhatsApp MiraHub Anda, lalu pilih grup WhatsApp tujuan di Pengaturan.',
  });
});

app.post('/api/wa-notifications/verify', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  return res.status(410).json({
    ok: false,
    code: 'WA_CODE_REPLACED_BY_GROUP',
    error: 'Verifikasi nomor tidak lagi dipakai. Pairing WhatsApp MiraHub Anda, lalu pilih grup WhatsApp tujuan di Pengaturan.',
  });
});

app.post('/api/wa-notifications/settings', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const record = (await loadWaRecord(caller)) ?? emptyWaRecord();
  if (typeof req.body?.enabled === 'boolean') {
    if (req.body.enabled && !isValidWaGroupId(record.groupId)) {
      const { payload } = await waSettingsPayload(caller);
      return res.status(400).json({
        ok: false,
        error: 'Pilih grup WhatsApp tujuan dulu sebelum mengaktifkan.',
        ...payload,
      });
    }
    record.enabled = req.body.enabled;
    if (req.body.enabled) await ensureMiraHubCredentials(caller, record);
  }
  if (req.body?.prefs) record.prefs = sanitizeWaPrefs(req.body.prefs);
  await saveWaRecord(caller, record);
  const { payload } = await waSettingsPayload(caller);
  return res.json({ ok: true, ...payload });
});

app.post('/api/wa-notifications/test', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const record = (await loadWaRecord(caller)) ?? emptyWaRecord();
  await ensureMiraHubCredentials(caller, record);
  if (!isValidWaGroupId(record.groupId)) {
    const { payload } = await waSettingsPayload(caller);
    return res.status(400).json({
      ok: false,
      code: 'WA_NO_GROUP',
      error: 'Pilih grup WhatsApp tujuan dulu, lalu kirim notifikasi uji ke grup itu.',
      ...payload,
    });
  }
  const outcome = await sendWaToGroup(
    caller.uid,
    record,
    formatWaMessage('order_close', [
      'Ini notifikasi uji MiraTrade. Notifikasi WhatsApp Anda sudah aktif di grup ini.',
    ]),
    waIdempotencyKey(caller.uid, 'test', `wa-test-${Date.now()}`),
    caller
  );
  const { payload } = await waSettingsPayload(caller);
  return res.json({
    ok: outcome.ok,
    status: outcome.status,
    ...payload,
    message: outcome.ok
      ? `Notifikasi uji terkirim ke grup "${record.groupName || 'WhatsApp pilihan Anda'}".`
      : outcome.message,
    error: outcome.ok ? undefined : outcome.message,
  });
});



function getExnessSessionAccountId(session: ExnessSession): string {
  return session.method === 'tickerall' ? session.accountLogin : session.accountId;
}

function registerExnessSession(
  key: string,
  session: ExnessSession,
  uid?: string
): void {
  exnessSessions.set(key, session);
  // Akun REAL IDR superadmin yang terhubung = sumber MiraLive
  // (keputusan pengguna 31 Des 2026). Pilihan akun disimpan server
  // (mode 600, tidak pernah ke log/respons) agar feed bertahan
  // sesudah restart backend tanpa membuka akun pengguna lain.
  if (
    session.method === 'tickerall' &&
    session.isAdmin &&
    session.accountType === 'REAL' &&
    String(session.currency || '').toUpperCase() === 'IDR'
  ) {
    try {
      fs.mkdirSync(demoDataDir, { recursive: true });
      fs.writeFileSync(
        path.join(demoDataDir, 'miralive-real-account.json'),
        JSON.stringify({
          tickerAllAccountId: session.tickerAllAccountId,
          accountLogin: session.accountLogin,
          serverName: session.serverName,
          currency: 'IDR',
          savedAt: Date.now(),
        }),
        { mode: 0o600 }
      );
    } catch {
      // Feed tetap memakai sesi di memori; simpan dicoba lagi nanti.
    }
  }
  const ownerUid = uid || session.uid;
  if (ownerUid) {
    exnessSessionsByUid.set(ownerUid, key);
    let set = exnessSessionKeysByUid.get(ownerUid);
    if (!set) {
      set = new Set<string>();
      exnessSessionKeysByUid.set(ownerUid, set);
    }
    set.add(key);
  }
}

function unregisterExnessSession(key?: string, uid?: string): void {
  if (!key) return;
  const existing = exnessSessions.get(key);
  exnessSessions.delete(key);
  const ownerUid = uid || existing?.uid;
  if (ownerUid) {
    const set = exnessSessionKeysByUid.get(ownerUid);
    if (set) {
      set.delete(key);
      if (set.size === 0) {
        exnessSessionKeysByUid.delete(ownerUid);
        exnessSessionsByUid.delete(ownerUid);
      } else if (exnessSessionsByUid.get(ownerUid) === key) {
        const nextKey = Array.from(set)[0];
        if (nextKey) exnessSessionsByUid.set(ownerUid, nextKey);
      }
    } else if (exnessSessionsByUid.get(ownerUid) === key) {
      exnessSessionsByUid.delete(ownerUid);
    }
  }
}

function findExnessSessionForCaller(
  uid: string,
  rawSessionKey: string,
  cleanAccountId: string
): { key: string; session: ExnessSession } | null {
  if (rawSessionKey) {
    const direct = exnessSessions.get(rawSessionKey);
    if (
      direct &&
      (!direct.uid || direct.uid === uid) &&
      (!cleanAccountId || getExnessSessionAccountId(direct) === cleanAccountId)
    ) {
      return { key: rawSessionKey, session: direct };
    }
  }
  const set = exnessSessionKeysByUid.get(uid);
  if (set && set.size > 0) {
    for (const k of set) {
      const s = exnessSessions.get(k);
      if (!s) continue;
      if (cleanAccountId) {
        if (getExnessSessionAccountId(s) === cleanAccountId) {
          return { key: k, session: s };
        }
      } else {
        return { key: k, session: s };
      }
    }
  }
  if (!cleanAccountId) {
    const fallbackKey = exnessSessionsByUid.get(uid);
    if (fallbackKey) {
      const s = exnessSessions.get(fallbackKey);
      if (s && (!s.uid || s.uid === uid)) {
        return { key: fallbackKey, session: s };
      }
    }
  }
  return null;
}

function canonicalizeBrokerSymbol(rawSym: string): string {
  return String(rawSym || '')
    .trim()
    .toUpperCase()
    .replace(/(M|C|Z|PRO|RAW|\.PRO|\.RAW)$/i, '')
    .replace(/[^A-Z0-9]/g, '');
}

async function resolveTickerAllBrokerSymbol(
  session: Extract<ExnessSession, { method: 'tickerall' }>,
  requestedSymbol: string
): Promise<string> {
  const cleanReq = String(requestedSymbol || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (!cleanReq) return cleanReq;
  if (!session.resolvedSymbols) {
    session.resolvedSymbols = new Map<string, string>();
  }
  const cached = session.resolvedSymbols.get(cleanReq);
  if (cached) return cached;

  if (!session.symbolsLoaded) {
    try {
      // Nama simbol TickerAll adalah nama asli broker (mis. XAUUSDm);
      // jangan mengasumsikan bentuk tanpa akhiran ada.
      const symRes = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/symbols`,
        session.apiToken,
        { method: 'GET' },
        8000
      );
      // Bentuk respons bisa array, {symbols:[string]}, atau baris
      // objek {symbol|name} (audit DOGE 2 Jan 2027: bentuk selain
      // {symbols:[string]} membuat peta alias kosong dan DOGEUSD
      // tidak pernah ter-resolve ke DOGEUSDTm).
      const names = symRes.ok ? parseBrokerSymbolNames(symRes.data) : [];
      if (names.length) {
        session.symbolsLoaded = true;
        // Semua crypto pakai simbol USDT broker (keputusan pengguna
        // 2 Jan 2027, termasuk BTCUSDT): varian USDT menang atas USD
        // untuk candle/spek/quote/eksekusi, USD hanya fallback bila
        // USDT tidak ada di daftar akun (brokerCandles.ts). Jangan
        // timpa dengan nama persis: BTCUSDm pun ter-resolve BTCUSDTm.
        for (const [alias, rawSym] of buildBrokerSymbolAliasMap(names)) {
          session.resolvedSymbols.set(alias, rawSym);
        }
      }
      // Daftar kosong/gagal: symbolsLoaded tetap false supaya
      // permintaan berikutnya mencoba lagi, bukan terkunci kosong.
    } catch {
      session.symbolsLoaded = false;
    }
  }

  return session.resolvedSymbols.get(cleanReq) || cleanReq;
}


// ---------------------------------------------------------------------------
// Harga broker (MT5) untuk mode Real: chart, anchor grid, sinyal, dan
// order akun terhubung memakai harga simbol broker itu sendiri (mis.
// XAUUSDm) dari TickerAll, bukan feed umum aplikasi yang
// bisa selisih belasan dolar dari harga Exness dan membuat order ditolak
// TRADE_RETCODE_INVALID_STOPS. Mode Demo simulasi tetap feed aplikasi.
// ---------------------------------------------------------------------------

interface BrokerSymbolSpec {
  symbol: string;
  digits: number;
  contractSize?: number | null;
  point: number;
  stopsLevel: number;
  freezeLevel: number;
  minStopDistancePrice: number;
  volumeMin?: number | null;
  volumeStep?: number | null;
  tickValue?: number | null;
  tickSize?: number | null;
}

interface BrokerQuote {
  symbol: string;
  brokerSymbol: string;
  bid: number;
  ask: number;
  mid: number;
  spreadPoints: number;
  timestamp: number;
  brokerTime?: string;
  source: 'broker_tickerall';
}

const BROKER_PRICE_FRESH_MS = 60_000;

function tickerAllTimeframe(timeframe: string): string {
  const tf = String(timeframe || 'M15').toUpperCase();
  return ['M1', 'M5', 'M15', 'M30', 'H1', 'H4', 'D1', 'W1', 'MN1'].includes(tf) ? tf : 'M15';
}

async function fetchTickerAllBrokerSpec(
  session: Extract<ExnessSession, { method: 'tickerall' }>,
  brokerSymbol: string
): Promise<BrokerSymbolSpec | null> {
  if (!session.brokerSpecCache) session.brokerSpecCache = new Map();
  const cached = session.brokerSpecCache.get(brokerSymbol);
  if (cached) return cached;
  const res = await tickerAllFetchJson(
    `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/symbols/${encodeURIComponent(brokerSymbol)}/spec`,
    session.apiToken,
    { method: 'GET' },
    7000
  ).catch(() => null);
  if (!res || !res.ok || !res.data || Array.isArray(res.data)) return null;
  const d = ((res.data as Record<string, unknown>).spec || {}) as Record<string, unknown>;
  const digits = Number(d.digits ?? 2);
  const point = Number(d.point ?? 10 ** -digits);
  const stopsLevel = Math.max(0, Number(d.stopLevel ?? 0));
  const freezeLevel = Math.max(0, Number(d.freezeLevel ?? 0));
  const safePoint = Number.isFinite(point) && point > 0 ? point : 0.01;
  const contractSizeRaw = Number(d.contractSize ?? d.tradeContractSize ?? d.trade_contract_size ?? NaN);
  const numOrNull = (...vals: unknown[]): number | null => {
    for (const v of vals) {
      const n = Number(v);
      if (Number.isFinite(n) && n > 0) return n;
    }
    return null;
  };
  const spec: BrokerSymbolSpec = {
    symbol: brokerSymbol,
    digits: Number.isFinite(digits) ? digits : 2,
    contractSize: Number.isFinite(contractSizeRaw) && contractSizeRaw > 0 ? contractSizeRaw : null,
    point: safePoint,
    stopsLevel: Number.isFinite(stopsLevel) ? stopsLevel : 0,
    freezeLevel: Number.isFinite(freezeLevel) ? freezeLevel : 0,
    minStopDistancePrice: (Number.isFinite(stopsLevel) ? stopsLevel : 0) * safePoint,
    volumeMin: numOrNull(d.volumeMin, d.volume_min, d.minVolume, d.tradeVolumeMin),
    volumeStep: numOrNull(d.volumeStep, d.volume_step, d.tradeVolumeStep),
    tickValue: numOrNull(d.tickValue, d.tick_value, d.tradeTickValue),
    tickSize: numOrNull(d.tickSize, d.tick_size, d.tradeTickSize),
  };
  session.brokerSpecCache.set(brokerSymbol, spec);
  return spec;
}

async function fetchTickerAllBrokerQuote(
  session: Extract<ExnessSession, { method: 'tickerall' }>,
  requestedSymbol: string,
  brokerSymbol: string,
  spec: BrokerSymbolSpec | null
): Promise<BrokerQuote | null> {
  void spec;
  if (!session.brokerPriceCache) session.brokerPriceCache = new Map();
  const cached = session.brokerPriceCache.get(brokerSymbol);
  if (cached && Date.now() - cached.fetchedAt < 2000) return cached.quote;
  const res = await tickerAllFetchJson(
    `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/symbols/${encodeURIComponent(brokerSymbol)}/quote`,
    session.apiToken,
    { method: 'GET' },
    9000
  ).catch(() => null);
  if (!res || !res.ok || !res.data || Array.isArray(res.data)) return cached?.quote ?? null;
  const d = res.data as Record<string, unknown>;
  const bid = Number(d.bid);
  const ask = Number(d.ask);
  if (!Number.isFinite(bid) || !Number.isFinite(ask) || bid <= 0 || ask <= 0) {
    return cached?.quote ?? null;
  }
  // Poin aplikasi (XAUUSD 0.01), BUKAN poin spesifikasi broker
  // (XAUUSDm 3 digit = 0.001): spread 0.20 harus terbaca 20 poin,
  // bukan 200, supaya penjaga spread sama dengan yang tampil.
  const point = getServerSymbolMeta(requestedSymbol).point;
  const quote: BrokerQuote = {
    symbol: requestedSymbol,
    brokerSymbol,
    bid,
    ask,
    mid: (bid + ask) / 2,
    spreadPoints: Math.max(0, Math.round((ask - bid) / point)),
    // Respons quote TickerAll tanpa timestamp tick: pakai waktu terima.
    timestamp: Date.now(),
    source: 'broker_tickerall',
  };
  session.brokerPriceCache.set(brokerSymbol, { quote, fetchedAt: Date.now() });
  return quote;
}

async function fetchTickerAllBrokerCandles(
  session: Extract<ExnessSession, { method: 'tickerall' }>,
  brokerSymbol: string,
  timeframe: string,
  limit: number
): Promise<ServerCandle[]> {
  const tf = tickerAllTimeframe(timeframe);
  if (!session.brokerCandleCache) session.brokerCandleCache = new Map();
  const cacheKey = `${brokerSymbol}|${tf}|${limit}`;
  const cachedCandles = session.brokerCandleCache.get(cacheKey);
  if (cachedCandles && Date.now() - cachedCandles.fetchedAt < 20_000) {
    return cachedCandles.candles;
  }
  const tfMinutes: Record<string, number> = {
    M1: 1, M5: 5, M15: 15, M30: 30, H1: 60, H4: 240, D1: 1440, W1: 10080, MN1: 43200,
  };
  // Backfill berlapis (2 Jan 2027 SOL 166/220, DOGE kosong): jendela
  // hours dilebarkan bertahap dan hasilnya digabung; cache persisten
  // di volume server mengisi kekurangan sesudah restart/deploy.
  let merged: ServerCandle[] = loadBrokerCandleFileCache(brokerSymbol, tf);
  for (const hours of brokerCandleHoursAttempts(tfMinutes[tf] || 15, limit)) {
    const res = await tickerAllFetchJson(
      `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/candles?symbol=${encodeURIComponent(brokerSymbol)}&timeframe=${tf}&hours=${hours}`,
      session.apiToken,
      { method: 'GET' },
      12000
    ).catch(() => null);
    const rows =
      res && res.ok && res.data && !Array.isArray(res.data)
        ? ((res.data as Record<string, unknown>).candles as unknown[])
        : null;
    if (!Array.isArray(rows)) continue;
    const candles = (rows as Array<Record<string, unknown>>)
      .map((c) => ({
        time: Number(c.timestamp ?? 0),
        open: Number(c.open),
        high: Number(c.high),
        low: Number(c.low),
        close: Number(c.close),
        volume: Number(c.tickVolume ?? c.volume ?? 0),
      }))
      .filter(
        (c) =>
          c.time > 0 &&
          [c.open, c.high, c.low, c.close].every((v) => Number.isFinite(v) && v > 0)
      );
    merged = mergeBrokerCandles(merged, candles);
    if (merged.length >= limit) break;
  }
  const sliced = merged.slice(-Math.max(limit, 1500));
  if (sliced.length > 0) {
    session.brokerCandleCache.set(cacheKey, { candles: sliced.slice(-limit), fetchedAt: Date.now() });
    saveBrokerCandleFileCache(brokerSymbol, tf, sliced);
  }
  return sliced.slice(-limit).length ? sliced.slice(-limit) : cachedCandles?.candles ?? [];
}

// Cache candle broker persisten per simbol+timeframe di volume server
// (candle pasar saja, bukan data akun): backfill SOL/DOGE tidak mulai
// dari nol sesudah restart deploy. Gagal baca/tulis = abaikan jujur.
function brokerCandleCacheDir(): string {
  return (
    (process.env.DEMO_ENGINE_DATA_DIR || '').trim() ||
    (process.env.RAILWAY_VOLUME_MOUNT_PATH || '').trim() ||
    path.join(__dirname, 'data')
  );
}
function brokerCandleCacheFile(brokerSymbol: string, tf: string): string {
  const safe = `${brokerSymbol}-${tf}`.replace(/[^A-Za-z0-9_-]/g, '');
  return path.join(brokerCandleCacheDir(), `broker-candles-${safe}.json`);
}
function loadBrokerCandleFileCache(brokerSymbol: string, tf: string): ServerCandle[] {
  try {
    const raw = JSON.parse(fs.readFileSync(brokerCandleCacheFile(brokerSymbol, tf), 'utf8'));
    if (!Array.isArray(raw)) return [];
    return raw.filter(
      (c: ServerCandle) => c && c.time > 0 && [c.open, c.high, c.low, c.close].every((v) => Number.isFinite(v) && v > 0)
    );
  } catch {
    return [];
  }
}
function saveBrokerCandleFileCache(brokerSymbol: string, tf: string, candles: ServerCandle[]): void {
  try {
    fs.mkdirSync(brokerCandleCacheDir(), { recursive: true });
    fs.writeFileSync(brokerCandleCacheFile(brokerSymbol, tf), JSON.stringify(candles.slice(-1500)));
  } catch {
    // Cache gagal ditulis tidak menggagalkan scan.
  }
}


// ---------------------------------------------------------------------------
// Candle broker wajib untuk analisis/keputusan (perintah pengguna 1 Jan
// 2027: hapus feed umum sepenuhnya). Scan Pasar, Autopilot, dan DayTrade hanya
// memakai candle broker Exness via TickerAll dari akun terhubung pengguna.
// Akun tidak terhubung / candle broker tidak cukup = status jujur dan
// keputusan ditahan; tidak ada fallback feed umum, tidak ada data karangan,
// dan Autopilot tidak memanggil Astra (kuota tidak terbakar) tanpa data
// broker.
// ---------------------------------------------------------------------------
const BROKER_CANDLE_UNAVAILABLE =
  'Candle broker belum tersedia, hubungkan akun Exness Anda dulu (Reconnect Broker), lalu coba lagi.';

type BrokerCandleSession = Extract<ExnessSession, { method: 'tickerall' }>;

function brokerSessionForUid(
  uid: string,
  prefer: 'demo' | 'any' = 'any'
): BrokerCandleSession | null {
  const mine = Array.from(exnessSessions.values()).filter(
    (x): x is BrokerCandleSession => x.method === 'tickerall' && x.uid === uid
  );
  if (!mine.length) return null;
  if (prefer === 'demo') {
    // Autopilot hanya demo: sesi demo/Trial didahulukan; sesi real hanya
    // dipakai membaca candle pasar, tidak pernah untuk eksekusi autopilot.
    return mine.find((x) => x.accountType !== 'REAL') || mine[0];
  }
  return [...mine].sort(
    (a, b) => (b.accountType === 'REAL' ? 1 : 0) - (a.accountType === 'REAL' ? 1 : 0)
  )[0];
}

async function fetchBrokerCandlesForSession(
  session: BrokerCandleSession,
  symbol: string,
  timeframe: string,
  limit: number
): Promise<ServerCandle[]> {
  const brokerSymbol = await resolveTickerAllBrokerSymbol(session, symbol);
  return fetchTickerAllBrokerCandles(session, brokerSymbol, timeframe, limit).catch(
    () => [] as ServerCandle[]
  );
}

// Lebarkan TP/SL yang terlalu dekat ke harga broker sampai jarak minimum
// stopsLevel broker (+1 point), supaya tidak INVALID_STOPS. Nilai 0 =
// nonaktif, tidak diubah.
export function adjustStopsToBrokerMinimum(args: {
  side: 'BUY' | 'SELL';
  bid: number;
  ask: number;
  takeProfit?: number;
  stopLoss?: number;
  minStopDistancePrice: number;
  point: number;
  digits: number;
}): { takeProfit?: number; stopLoss?: number; adjusted: boolean } {
  const minDist = Math.max(0, args.minStopDistancePrice) + Math.max(0, args.point);
  let { takeProfit, stopLoss } = args;
  let adjusted = false;
  const round = (v: number) => Number(v.toFixed(args.digits));
  if (args.side === 'BUY') {
    if (takeProfit && takeProfit > 0 && takeProfit < args.ask + minDist) {
      takeProfit = round(args.ask + minDist);
      adjusted = true;
    }
    if (stopLoss && stopLoss > 0 && stopLoss > args.bid - minDist) {
      stopLoss = round(args.bid - minDist);
      adjusted = true;
    }
  } else {
    if (takeProfit && takeProfit > 0 && takeProfit > args.bid - minDist) {
      takeProfit = round(args.bid - minDist);
      adjusted = true;
    }
    if (stopLoss && stopLoss > 0 && stopLoss < args.ask + minDist) {
      stopLoss = round(args.ask + minDist);
      adjusted = true;
    }
  }
  return { takeProfit, stopLoss, adjusted };
}

function formatBrokerOrderError(rawMsg: string, accountBalance = 0): string {
  const lower = rawMsg.toLowerCase();
  if (
    lower.includes('no money') ||
    lower.includes('not enough money') ||
    lower.includes('insufficient') ||
    lower.includes('retcode_no_money')
  ) {
    return `Saldo/margin Exness tidak mencukupi ($${accountBalance.toFixed(2)}) untuk membuka posisi ini.`;
  }
  if (lower.includes('market is closed') || lower.includes('market closed')) {
    return 'Market instrumen sedang tutup (Market Closed) di broker Exness.';
  }
  if (lower.includes('trade disabled') || lower.includes('auto trading disabled')) {
    return 'Eksekusi trading dinonaktifkan pada akun Exness ini.';
  }
  if (lower.includes('unknown symbol') || lower.includes('symbol not found')) {
    return `Instrumen tidak tersedia pada tipe akun Exness ini (${rawMsg}).`;
  }
  return rawMsg || 'Order ditolak oleh broker Exness.';
}

// Deterministic market price & candle generator fallback (seeded by time bucket so all clients agree)
type ServerSymbolMeta = {
  price: number;
  decimals: number;
  point: number;
  volPct: number;
  spreadPts: number;
  isCrypto: boolean;
};

const SYMBOL_BASE: Record<string, ServerSymbolMeta> = {
  // Metals & Commodities
  XAUUSD: { price: 3675.1, decimals: 2, point: 0.01, volPct: 0.0011, spreadPts: 18, isCrypto: false },
  XAGUSD: { price: 43.105, decimals: 3, point: 0.001, volPct: 0.0016, spreadPts: 24, isCrypto: false },
  USOIL: { price: 81.05, decimals: 2, point: 0.01, volPct: 0.0018, spreadPts: 3, isCrypto: false },
  UKOIL: { price: 88.23, decimals: 2, point: 0.01, volPct: 0.0018, spreadPts: 4, isCrypto: false },
  // Forex Majors & Crosses
  EURUSD: { price: 1.0671, decimals: 5, point: 0.00001, volPct: 0.00045, spreadPts: 8, isCrypto: false },
  GBPUSD: { price: 1.277, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 11, isCrypto: false },
  USDJPY: { price: 161.779, decimals: 3, point: 0.001, volPct: 0.0005, spreadPts: 12, isCrypto: false },
  AUDUSD: { price: 0.6462, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 10, isCrypto: false },
  USDCAD: { price: 1.4422, decimals: 5, point: 0.00001, volPct: 0.00048, spreadPts: 12, isCrypto: false },
  USDCHF: { price: 0.8693, decimals: 5, point: 0.00001, volPct: 0.00048, spreadPts: 12, isCrypto: false },
  NZDUSD: { price: 0.5349, decimals: 5, point: 0.00001, volPct: 0.0006, spreadPts: 14, isCrypto: false },
  EURJPY: { price: 172.574, decimals: 3, point: 0.001, volPct: 0.00065, spreadPts: 16, isCrypto: false },
  GBPJPY: { price: 206.629, decimals: 3, point: 0.001, volPct: 0.00075, spreadPts: 22, isCrypto: false },
  EURGBP: { price: 0.8352, decimals: 5, point: 0.00001, volPct: 0.00038, spreadPts: 11, isCrypto: false },
  AUDJPY: { price: 104.521, decimals: 3, point: 0.001, volPct: 0.0007, spreadPts: 16, isCrypto: false },
  EURAUD: { price: 1.6505, decimals: 5, point: 0.00001, volPct: 0.00055, spreadPts: 18, isCrypto: false },
  USDIDR: { price: 18355, decimals: 0, point: 1, volPct: 0.00035, spreadPts: 15, isCrypto: false },
  // Indices
  US30: { price: 49574.6, decimals: 1, point: 0.1, volPct: 0.0009, spreadPts: 25, isCrypto: false },
  NAS100: { price: 27826.8, decimals: 1, point: 0.1, volPct: 0.0013, spreadPts: 18, isCrypto: false },
  SPX500: { price: 7301.3, decimals: 1, point: 0.1, volPct: 0.0009, spreadPts: 6, isCrypto: false },
  GER40: { price: 25464.9, decimals: 1, point: 0.1, volPct: 0.001, spreadPts: 15, isCrypto: false },
  UK100: { price: 10684.8, decimals: 1, point: 0.1, volPct: 0.0008, spreadPts: 12, isCrypto: false },
  JP225: { price: 60482, decimals: 0, point: 1, volPct: 0.0011, spreadPts: 10, isCrypto: false },
  // Crypto (synced to live Binance prices). BTCUSD/ETHUSD adalah nama
  // broker/DayTrade untuk aset yang sama; tanpa entri ini BTCUSD jatuh
  // ke meta forex generik harga 1,1 (bug 1 Jan 2027: acuan 1,11
  // precision_sim, SL negatif). Harga live diambil dari Binance
  // BTCUSDT/ETHUSDT lewat binanceSymbolFor di bawah.
  BTCUSD: { price: 46981.12, decimals: 2, point: 0.01, volPct: 0.0022, spreadPts: 1400, isCrypto: true },
  ETHUSD: { price: 1557.5, decimals: 2, point: 0.01, volPct: 0.0026, spreadPts: 180, isCrypto: true },
  BTCUSDT: { price: 46981.12, decimals: 2, point: 0.01, volPct: 0.0022, spreadPts: 1400, isCrypto: true },
  ETHUSDT: { price: 1557.5, decimals: 2, point: 0.01, volPct: 0.0026, spreadPts: 180, isCrypto: true },
  SOLUSD: { price: 59.84, decimals: 2, point: 0.01, volPct: 0.0032, spreadPts: 18, isCrypto: true },
  XRPUSD: { price: 0.7925, decimals: 4, point: 0.0001, volPct: 0.0035, spreadPts: 12, isCrypto: true },
  LTCUSD: { price: 75.0, decimals: 2, point: 0.01, volPct: 0.003, spreadPts: 30, isCrypto: true },
  BNBUSD: { price: 452.75, decimals: 2, point: 0.01, volPct: 0.0024, spreadPts: 40, isCrypto: true },
  SOLUSDT: { price: 59.84, decimals: 2, point: 0.01, volPct: 0.0032, spreadPts: 18, isCrypto: true },
  BNBUSDT: { price: 452.75, decimals: 2, point: 0.01, volPct: 0.0024, spreadPts: 40, isCrypto: true },
  XRPUSDT: { price: 0.7925, decimals: 4, point: 0.0001, volPct: 0.0035, spreadPts: 12, isCrypto: true },
  DOGEUSDT: { price: 0.0495, decimals: 5, point: 0.00001, volPct: 0.004, spreadPts: 25, isCrypto: true },
  ADAUSDT: { price: 0.1346, decimals: 4, point: 0.0001, volPct: 0.0032, spreadPts: 10, isCrypto: true },
  AVAXUSDT: { price: 6.14, decimals: 2, point: 0.01, volPct: 0.0034, spreadPts: 8, isCrypto: true },
  LINKUSDT: { price: 7.978, decimals: 3, point: 0.001, volPct: 0.003, spreadPts: 15, isCrypto: true },
  SUIUSDT: { price: 0.6084, decimals: 4, point: 0.0001, volPct: 0.0038, spreadPts: 14, isCrypto: true },
  // US Stocks
  AAPL: { price: 337.76, decimals: 2, point: 0.01, volPct: 0.0012, spreadPts: 8, isCrypto: false },
  NVDA: { price: 141.22, decimals: 2, point: 0.01, volPct: 0.0022, spreadPts: 10, isCrypto: false },
  TSLA: { price: 393.33, decimals: 2, point: 0.01, volPct: 0.0028, spreadPts: 15, isCrypto: false },
  MSFT: { price: 452.15, decimals: 2, point: 0.01, volPct: 0.0011, spreadPts: 10, isCrypto: false },
  AMZN: { price: 264.38, decimals: 2, point: 0.01, volPct: 0.0015, spreadPts: 10, isCrypto: false },
};

/** Nama broker kripto USD -> simbol Binance USDT (BTCUSD -> BTCUSDT). */
const BINANCE_SYMBOL_ALIAS: Record<string, string> = {
  BTCUSD: 'BTCUSDT',
  ETHUSD: 'ETHUSDT',
  SOLUSD: 'SOLUSDT',
  XRPUSD: 'XRPUSDT',
  LTCUSD: 'LTCUSDT',
  BNBUSD: 'BNBUSDT',
};
function binanceSymbolFor(rawSymbol: string): string {
  const sym = rawSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  return BINANCE_SYMBOL_ALIAS[sym] || sym;
}

function getServerSymbolMeta(rawSymbol: string): ServerSymbolMeta {
  const sym = rawSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (SYMBOL_BASE[sym]) return SYMBOL_BASE[sym];
  if (sym.endsWith('USDT') || sym.endsWith('USDC') || sym.endsWith('BUSD')) {
    return { price: 10.0, decimals: 3, point: 0.001, volPct: 0.0028, spreadPts: 15, isCrypto: true };
  }
  if (/^[A-Z]{6}$/.test(sym)) {
    const isJpy = sym.endsWith('JPY');
    return {
      price: isJpy ? 150.0 : 1.1,
      decimals: isJpy ? 3 : 5,
      point: isJpy ? 0.001 : 0.00001,
      volPct: 0.00055,
      spreadPts: 14,
      isCrypto: false,
    };
  }
  return { price: 120.0, decimals: 2, point: 0.01, volPct: 0.0016, spreadPts: 12, isCrypto: false };
}

function deriveFxRate(symbol: string, rates: Record<string, number> | null): number | undefined {
  if (!rates || symbol.length !== 6) return undefined;
  const base = symbol.slice(0, 3);
  const quote = symbol.slice(3, 6);
  if (base === 'XAU' || base === 'XAG' || quote === 'XAU' || quote === 'XAG') return undefined;
  // Kripto bukan pasangan FX: jangan turunkan dari kurs mata uang.
  if (base === 'BTC' || base === 'ETH' || quote === 'BTC' || quote === 'ETH') return undefined;
  const baseRate = base === 'USD' ? 1 : rates[base];
  const quoteRate = quote === 'USD' ? 1 : rates[quote];
  if (baseRate && quoteRate && baseRate > 0) {
    return quoteRate / baseRate;
  }
  return undefined;
}

const TF_SECONDS: Record<string, number> = {
  M1: 60,
  M5: 300,
  M15: 900,
  M30: 1800,
  H1: 3600,
  H4: 14400,
};

type ServerAssetClass = 'CRYPTO' | 'FOREX' | 'METAL' | 'COMMODITY' | 'INDEX' | 'STOCK';
type ServerMarketReason = 'OPEN' | 'OPEN_24_7' | 'WEEKEND' | 'DAILY_BREAK' | 'AFTER_HOURS';

const serverNyFormatter = new Intl.DateTimeFormat('en-US', {
  timeZone: 'America/New_York',
  weekday: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const SERVER_WEEKDAY_IDX: Record<string, number> = {
  Sun: 0,
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
};

function getServerAssetClass(rawSymbol: string): ServerAssetClass {
  const sym = rawSymbol.trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (sym === 'XAUUSD' || sym === 'XAGUSD' || sym.startsWith('XAU') || sym.startsWith('XAG')) return 'METAL';
  if (sym === 'USOIL' || sym === 'UKOIL') return 'COMMODITY';
  if (['US30', 'NAS100', 'SPX500', 'GER40', 'UK100', 'JP225'].includes(sym)) return 'INDEX';
  if (['AAPL', 'NVDA', 'TSLA', 'MSFT', 'AMZN'].includes(sym)) return 'STOCK';
  if (getServerSymbolMeta(sym).isCrypto) return 'CRYPTO';
  if (/^[A-Z]{6}$/.test(sym)) return 'FOREX';
  return 'STOCK';
}

function getServerNyClock(ms: number): { day: number; hour: number; minute: number } {
  const parts = serverNyFormatter.formatToParts(new Date(ms));
  const wd = parts.find((p) => p.type === 'weekday')?.value || 'Mon';
  const rawHour = Number(parts.find((p) => p.type === 'hour')?.value || '0');
  return {
    day: SERVER_WEEKDAY_IDX[wd] ?? 1,
    hour: rawHour === 24 ? 0 : rawHour,
    minute: Number(parts.find((p) => p.type === 'minute')?.value || '0'),
  };
}

function isServerAssetOpenAt(
  assetClass: ServerAssetClass,
  ms: number
): { isOpen: boolean; reason: ServerMarketReason } {
  if (assetClass === 'CRYPTO') return { isOpen: true, reason: 'OPEN_24_7' };
  const { day, hour, minute } = getServerNyClock(ms);
  const minsOfDay = hour * 60 + minute;

  if (assetClass === 'STOCK') {
    if (day === 0 || day === 6) return { isOpen: false, reason: 'WEEKEND' };
    return minsOfDay >= 9 * 60 + 30 && minsOfDay < 16 * 60
      ? { isOpen: true, reason: 'OPEN' }
      : { isOpen: false, reason: 'AFTER_HOURS' };
  }
  if (assetClass === 'FOREX') {
    if (day === 6) return { isOpen: false, reason: 'WEEKEND' };
    if (day === 5 && minsOfDay >= 17 * 60) return { isOpen: false, reason: 'WEEKEND' };
    if (day === 0 && minsOfDay < 17 * 60) return { isOpen: false, reason: 'WEEKEND' };
    return { isOpen: true, reason: 'OPEN' };
  }
  // METAL, COMMODITY, INDEX
  if (day === 6) return { isOpen: false, reason: 'WEEKEND' };
  if (day === 5 && minsOfDay >= 17 * 60) return { isOpen: false, reason: 'WEEKEND' };
  if (day === 0 && minsOfDay < 18 * 60) return { isOpen: false, reason: 'WEEKEND' };
  if (day >= 1 && day <= 4 && hour === 17) return { isOpen: false, reason: 'DAILY_BREAK' };
  return { isOpen: true, reason: 'OPEN' };
}

function getServerMarketSessionStatus(rawSymbol: string, nowMs: number = Date.now()) {
  const assetClass = getServerAssetClass(rawSymbol);
  const state = isServerAssetOpenAt(assetClass, nowMs);
  if (state.isOpen) {
    return {
      isOpen: true,
      assetClass,
      reason: state.reason,
      labelId: state.reason === 'OPEN_24_7' ? 'Buka 24/7' : 'Pasar Buka',
      nextOpenAtMs: null as number | null,
      lastCloseAtMs: null as number | null,
    };
  }
  const startMin = Math.floor(nowMs / 60_000) * 60_000;
  let lastCloseAtMs: number | null = null;
  for (let offsetMin = 15; offsetMin <= 96 * 60; offsetMin += 15) {
    const candidate = startMin - offsetMin * 60_000;
    if (isServerAssetOpenAt(assetClass, candidate).isOpen) {
      let c = candidate + 60_000;
      while (c < startMin && isServerAssetOpenAt(assetClass, c).isOpen) c += 60_000;
      lastCloseAtMs = c - 60_000;
      break;
    }
  }
  let nextOpenAtMs: number | null = null;
  const ceilMin = Math.ceil(nowMs / 60_000) * 60_000;
  for (let offsetMin = 15; offsetMin <= 96 * 60; offsetMin += 15) {
    const candidate = ceilMin + offsetMin * 60_000;
    if (isServerAssetOpenAt(assetClass, candidate).isOpen) {
      let exact = candidate;
      while (exact - 60_000 >= ceilMin && isServerAssetOpenAt(assetClass, exact - 60_000).isOpen) {
        exact -= 60_000;
      }
      nextOpenAtMs = exact;
      break;
    }
  }
  const labelId =
    state.reason === 'WEEKEND'
      ? 'Pasar Tutup (Akhir Pekan)'
      : state.reason === 'DAILY_BREAK'
        ? 'Jeda Sesi Harian (Maintenance)'
        : 'Pasar Tutup (Di Luar Jam Bursa)';
  return { isOpen: false, assetClass, reason: state.reason, labelId, nextOpenAtMs, lastCloseAtMs };
}

function buildServerOpenBarTimestamps(
  assetClass: ServerAssetClass,
  nowSec: number,
  stepSec: number,
  count: number
): number[] {
  const safeStep = Math.max(60, stepSec);
  if (assetClass === 'CRYPTO') {
    const currentBucket = Math.floor(nowSec / safeStep) * safeStep;
    const out: number[] = [];
    for (let i = count - 1; i >= 0; i--) out.push(currentBucket - i * safeStep);
    return out;
  }
  let cursor = Math.floor(nowSec / safeStep) * safeStep;
  const rev: number[] = [];
  let steps = 0;
  const maxSteps = Math.max(count * 8, 2500);
  while (rev.length < count && steps < maxSteps) {
    if (isServerAssetOpenAt(assetClass, cursor * 1000).isOpen) {
      rev.push(cursor);
    }
    cursor -= safeStep;
    steps += 1;
  }
  if (rev.length === 0) {
    const end = Math.floor(nowSec / safeStep) * safeStep;
    for (let i = 0; i < count; i++) rev.push(end - i * safeStep);
  }
  return rev.reverse();
}

function seededRandom(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

// Cache live FX anchor rates briefly
let fxRatesCache: { rates: Record<string, number>; fetchedAt: number } | null = null;
async function getFxAnchorRates(): Promise<Record<string, number> | null> {
  if (fxRatesCache && Date.now() - fxRatesCache.fetchedAt < 120_000) {
    return fxRatesCache.rates;
  }
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const res = await fetch('https://open.er-api.com/v6/latest/USD', { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const data = (await res.json()) as { rates?: Record<string, number> };
    if (data?.rates) {
      fxRatesCache = { rates: data.rates, fetchedAt: Date.now() };
      return data.rates;
    }
  } catch {
    // fallback silently to base anchors
  }
  return null;
}

async function fetchBinanceKlines(symbol: string, timeframe: string, limit: number) {
  const intervalMap: Record<string, string> = { M1: '1m', M5: '5m', M15: '15m', M30: '30m', H1: '1h', H4: '4h' };
  const interval = intervalMap[timeframe] || '15m';
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 3000);
  try {
    const url = `https://api.binance.com/api/v3/klines?symbol=${encodeURIComponent(binanceSymbolFor(symbol))}&interval=${interval}&limit=${limit}`;
    const res = await fetch(url, { signal: controller.signal });
    clearTimeout(timer);
    if (!res.ok) return null;
    const raw = (await res.json()) as Array<[number, string, string, string, string, string]>;
    if (!Array.isArray(raw) || raw.length === 0) return null;
    return raw.map((k) => ({
      time: Math.floor(k[0] / 1000),
      open: Number(k[1]),
      high: Number(k[2]),
      low: Number(k[3]),
      close: Number(k[4]),
      volume: Number(k[5]),
    }));
  } catch {
    clearTimeout(timer);
    return null;
  }
}

function generateDeterministicCandles(
  symbol: string,
  timeframe: string,
  count: number,
  anchorEndPrice?: number
) {
  const meta = getServerSymbolMeta(symbol);
  const stepSec = TF_SECONDS[timeframe] || 900;
  const nowMs = Date.now();
  const marketStatus = getServerMarketSessionStatus(symbol, nowMs);
  const effectiveNowSec = Math.floor(
    (!marketStatus.isOpen && marketStatus.lastCloseAtMs ? marketStatus.lastCloseAtMs : nowMs) / 1000
  );
  const barTimestamps = buildServerOpenBarTimestamps(
    marketStatus.assetClass,
    effectiveNowSec,
    stepSec,
    count
  );

  const base = anchorEndPrice || meta.price;
  const candles: Array<{ time: number; open: number; high: number; low: number; close: number; volume: number }> = [];

  // Create mean-reverting + regime-switching series suitable for Grid & Backtesting
  let price = base * 0.992;
  const symSeedOffset = symbol.split('').reduce((acc, ch) => acc + ch.charCodeAt(0), 0);

  for (let i = 0; i < barTimestamps.length; i++) {
    const t = barTimestamps[i];
    const seed = t / stepSec + symSeedOffset * 17;
    const r1 = seededRandom(seed);
    const r2 = seededRandom(seed + 1.37);
    const r3 = seededRandom(seed + 2.91);

    // Sinusoidal oscillation + micro-shock waves (simulates gold / crypto ranges and news spikes)
    const cycle = Math.sin(i / 14) * 0.0022 + Math.cos(i / 5) * 0.0011;
    const shock = i % 75 === 0 ? (r1 - 0.5) * meta.volPct * 5.2 : 0;
    const drift = (base - price) * 0.025; // gentle pull toward anchor
    const deltaPct = (r1 - 0.5) * meta.volPct * 1.9 + cycle * 0.28 + shock;

    const open = price;
    const close = open * (1 + deltaPct) + drift;
    const wickUp = Math.abs(r2 - 0.2) * meta.volPct * open * 1.35;
    const wickDown = Math.abs(r3 - 0.2) * meta.volPct * open * 1.35;
    const high = Math.max(open, close) + wickUp;
    const low = Math.min(open, close) - wickDown;

    price = close;
    const round = (v: number) => Number(v.toFixed(meta.decimals));
    candles.push({
      time: t,
      open: round(open),
      high: round(high),
      low: round(low),
      close: round(close),
      volume: Math.round(120 + r2 * 980 + (shock !== 0 ? 1800 : 0)),
    });
  }

  return candles;
}

type ServerCandle = {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
};

function aggregateCandlesByBucket(bars: ServerCandle[], bucketSec: number): ServerCandle[] {
  const buckets = new Map<number, ServerCandle>();
  for (const bar of bars) {
    const key = Math.floor(bar.time / bucketSec) * bucketSec;
    const existing = buckets.get(key);
    if (!existing) {
      buckets.set(key, {
        time: key,
        open: bar.open,
        high: bar.high,
        low: bar.low,
        close: bar.close,
        volume: bar.volume,
      });
    } else {
      existing.high = Math.max(existing.high, bar.high);
      existing.low = Math.min(existing.low, bar.low);
      existing.close = bar.close;
      existing.volume += bar.volume;
    }
  }
  return Array.from(buckets.values()).sort((a, b) => a.time - b.time);
}

// Shared candle builder: used by the HTTP endpoint and the server demo engine.
// Candle analisis/keputusan TIDAK lewat jalur ini: Scan Pasar, Autopilot,
// dan DayTrade wajib candle broker Exness via TickerAll dari akun pengguna
// (lihat runMarketScanForUid + backfillDayTradeCandles). Jalur umum ini
// hanya feed demo/chart umum: kripto Binance, forex jangkar FX, sisanya
// simulasi berlabel precision_sim — bukan sumber keputusan.
async function buildServerCandles(
  symbol: string,
  timeframe: string,
  limit: number
): Promise<{ source: string; candles: ServerCandle[] }> {
  const meta = getServerSymbolMeta(symbol);
  if (meta.isCrypto) {
    const live = await fetchBinanceKlines(symbol, timeframe, limit);
    if (live && live.length > 0) {
      return { source: 'binance_live', candles: live };
    }
  }
  let anchor: number | undefined;
  if (!meta.isCrypto) {
    const fx = await getFxAnchorRates();
    anchor = deriveFxRate(symbol, fx);
  } else {
    const last = lastKnownBinanceQuotes[symbol];
    if (last) anchor = (last.bid + last.ask) / 2;
  }
  const candles = generateDeterministicCandles(symbol, timeframe, limit, anchor);
  return { source: anchor ? 'fx_live' : 'precision_sim', candles };
}

// Endpoint: Historical / Live Candles
app.get('/api/market/candles', async (req, res) => {
  const rawSym = String(req.query.symbol || 'XAUUSD').toUpperCase();
  const symbol = (rawSym.includes(':') ? rawSym.split(':').pop() || rawSym : rawSym).replace(/[^A-Z0-9]/g, '') || 'XAUUSD';
  const timeframe = String(req.query.timeframe || 'M15').toUpperCase();
  const limit = Math.min(Math.max(Number(req.query.limit || 220), 50), 500);
  const { source, candles } = await buildServerCandles(symbol, timeframe, limit);
  res.json({ symbol, timeframe, source, candles });
});

// Persistent in-memory last-known real live quotes so transient API timeouts never snap back to stale base prices
const lastKnownBinanceQuotes: Record<string, { bid: number; ask: number; ts: number }> = {};

type ServerQuote = {
  symbol: string;
  bid: number;
  ask: number;
  mid: number;
  spreadPoints: number;
  change24hPct: number;
  timestamp: number;
  source: 'binance_live' | 'fx_live' | 'precision_sim' | 'broker_tickerall';
  marketOpen: boolean;
  marketStatus: ServerMarketReason;
  nextOpenAtMs: number | null;
};

// Shared quote builder: used by the HTTP endpoint (full catalog + extras) and
// the server demo engine (only the symbols its bots/positions need, so the
// 3s engine tick does not fan out to every catalog symbol).
async function buildServerQuotes(
  requestedSymbols?: string[]
): Promise<{ quotes: ServerQuote[]; serverTime: number }> {
  const now = Date.now();
  const extraSyms = requestedSymbols
    ? Array.from(
        new Set(
          requestedSymbols
            .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
            .filter((s) => s.length >= 3 && s.length <= 16 && !SYMBOL_BASE[s])
        )
      ).slice(0, 20)
    : [];
  const allSymbols = requestedSymbols
    ? Array.from(
        new Set(
          requestedSymbols
            .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
            .filter((s) => s.length >= 3 && s.length <= 16)
        )
      )
    : [...Object.keys(SYMBOL_BASE)];
  const knownCryptoSymbols = Object.entries(SYMBOL_BASE)
    .filter(([sym, m]) => m.isCrypto && allSymbols.includes(sym))
    .map(([sym]) => sym);

  // Fetch Binance crypto tickers in parallel with FX anchor rates.
  // Harga non-kripto untuk keputusan/analisis wajib dari broker Exness
  // via TickerAll (jalur broker-market/scan), bukan feed umum ini.
  const cryptoMap: Record<string, { bid: number; ask: number }> = {};
  const [fx] = await Promise.all([
    getFxAnchorRates(),
    (async () => {
      try {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3500);
        const binanceSymbols = Array.from(new Set(knownCryptoSymbols.map(binanceSymbolFor)));
        const bRes = await fetch(
          `https://api.binance.com/api/v3/ticker/bookTicker?symbols=${encodeURIComponent(JSON.stringify(binanceSymbols))}`,
          { signal: controller.signal }
        );
        clearTimeout(timer);
        if (bRes.ok) {
          const arr = (await bRes.json()) as Array<{ symbol: string; bidPrice: string; askPrice: string }>;
          const byBinance = new Map(arr.map((item) => [item.symbol, item]));
          for (const sym of knownCryptoSymbols) {
            const item = byBinance.get(binanceSymbolFor(sym));
            if (!item) continue;
            const bid = Number(item.bidPrice);
            const ask = Number(item.askPrice);
            if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0) {
              cryptoMap[sym] = { bid, ask };
              lastKnownBinanceQuotes[sym] = { bid, ask, ts: now };
            }
          }
        }
      } catch {
        // reuse lastKnownBinanceQuotes cleanly below
      }
    })(),
  ]);

  // Fetch extra custom crypto tickers individually so an invalid symbol doesn't break the batch
  const extraCryptoSyms = extraSyms.filter((s) => getServerSymbolMeta(s).isCrypto);
  if (extraCryptoSyms.length > 0) {
    await Promise.all(
      extraCryptoSyms.map(async (sym) => {
        try {
          const controller = new AbortController();
          const timer = setTimeout(() => controller.abort(), 1500);
          const bRes = await fetch(
            `https://api.binance.com/api/v3/ticker/bookTicker?symbol=${encodeURIComponent(binanceSymbolFor(sym))}`,
            { signal: controller.signal }
          );
          clearTimeout(timer);
          if (bRes.ok) {
            const item = (await bRes.json()) as { symbol?: string; bidPrice?: string; askPrice?: string };
            const bid = Number(item.bidPrice);
            const ask = Number(item.askPrice);
            if (Number.isFinite(bid) && Number.isFinite(ask) && bid > 0 && ask > 0) {
              cryptoMap[sym] = { bid, ask };
              lastKnownBinanceQuotes[sym] = { bid, ask, ts: now };
            }
          }
        } catch {
          // reuse lastKnownBinanceQuotes cleanly below
        }
      })
    );
  }

  const quotes: ServerQuote[] = allSymbols.map((sym) => {
    const meta = getServerSymbolMeta(sym);
    const marketStatus = getServerMarketSessionStatus(sym, now);
    const secTick = Math.floor(now / 1000);
    const seedChar = sym.charCodeAt(0) + (sym.charCodeAt(1) || 0);

    const liveCrypto = cryptoMap[sym] || lastKnownBinanceQuotes[sym];
    if (meta.isCrypto && liveCrypto && liveCrypto.bid > 0 && liveCrypto.ask > 0) {
      const bid = liveCrypto.bid;
      const ask = liveCrypto.ask;
      const mid = (bid + ask) / 2;
      const dynDecimals = mid < 0.01 ? 6 : mid < 1 ? 4 : mid < 50 ? 3 : meta.decimals;
      const dynPoint = Number((10 ** -dynDecimals).toFixed(dynDecimals));
      const spreadPoints = Math.max(1, Math.round((ask - bid) / dynPoint));
      return {
        symbol: sym,
        bid: Number(bid.toFixed(dynDecimals)),
        ask: Number(ask.toFixed(dynDecimals)),
        mid: Number(mid.toFixed(dynDecimals)),
        spreadPoints,
        change24hPct: Number(((seededRandom(seedChar) - 0.42) * 4.5).toFixed(2)),
        timestamp: cryptoMap[sym] ? now : lastKnownBinanceQuotes[sym]?.ts || now,
        source: 'binance_live',
        marketOpen: true,
        marketStatus: 'OPEN_24_7',
        nextOpenAtMs: null,
      };
    }

    let baseAnchor = meta.price;
    let source: 'fx_live' | 'precision_sim' = 'precision_sim';
    const fxRate = deriveFxRate(sym, fx);
    if (fxRate) {
      baseAnchor = fxRate;
      source = 'fx_live';
    }

    const effectiveTickSec = marketStatus.isOpen
      ? secTick
      : Math.floor((marketStatus.lastCloseAtMs ?? now) / 1000);
    const wave = Math.sin(effectiveTickSec / 19 + seedChar) * meta.volPct * 0.85;
    const jitter = marketStatus.isOpen
      ? (seededRandom(secTick + seedChar) - 0.5) * meta.volPct * 0.45
      : 0;
    const mid = baseAnchor * (1 + wave + jitter);
    const halfSpread = (meta.spreadPts * meta.point) / 2;
    const bid = mid - halfSpread;
    const ask = mid + halfSpread;

    return {
      symbol: sym,
      bid: Number(bid.toFixed(meta.decimals)),
      ask: Number(ask.toFixed(meta.decimals)),
      mid: Number(mid.toFixed(meta.decimals)),
      spreadPoints: meta.spreadPts,
      change24hPct: Number((Math.sin(effectiveTickSec / 3600 + seedChar) * 1.45).toFixed(2)),
      timestamp: marketStatus.isOpen ? now : (marketStatus.lastCloseAtMs ?? now),
      source,
      marketOpen: marketStatus.isOpen,
      marketStatus: marketStatus.reason,
      nextOpenAtMs: marketStatus.nextOpenAtMs,
    };
  });

  return { quotes, serverTime: now };
}

// Endpoint: Live Bid/Ask Quotes for all catalog + optional extra custom symbols
app.get('/api/market/quotes', async (req, res) => {
  const extraRaw = String(req.query.symbols || '').trim();
  const extraSyms = extraRaw
    ? extraRaw
        .split(',')
        .map((s) => s.trim().toUpperCase().replace(/[^A-Z0-9]/g, ''))
        .filter((s) => s.length >= 3 && s.length <= 16 && !SYMBOL_BASE[s])
        .slice(0, 10)
    : [];
  const { quotes, serverTime } = await buildServerQuotes([
    ...Object.keys(SYMBOL_BASE),
    ...extraSyms,
  ]);
  res.json({ quotes, serverTime });
});

interface ServerCalendarEvent {
  id: string;
  title: string;
  currency: string;
  impact: 'HIGH' | 'MEDIUM' | 'NO_TRADE_WINDOW';
  timestamp: number;
  forecast?: string;
  previous?: string;
  source: 'faireconomy_live' | 'market_schedule';
}

const CALENDAR_CACHE_TTL_MS = 20 * 60_000;
const CALENDAR_RETRY_BACKOFF_MS = 10 * 60_000;
let liveCalendarCache: {
  events: ServerCalendarEvent[];
  fetchedAt: number;
  retryAfter: number;
  source: 'faireconomy_live' | 'market_schedule';
} = {
  events: [],
  fetchedAt: 0,
  retryAfter: 0,
  source: 'market_schedule',
};
let calendarFetchInFlight: Promise<ServerCalendarEvent[]> | null = null;

function getNyRolloverWindows(nowMs: number): ServerCalendarEvent[] {
  const results: ServerCalendarEvent[] = [];
  const nyPartsFmt = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    weekday: 'short',
    hour: '2-digit',
    hourCycle: 'h23',
  });

  const baseDay = new Date(nowMs);
  baseDay.setUTCHours(0, 0, 0, 0);

  for (let offset = -1; offset <= 2; offset++) {
    const dayStartMs = baseDay.getTime() + offset * 86_400_000;
    // NY 17:00 falls at either 21:00 UTC (EDT) or 22:00 UTC (EST)
    let rolloverTs: number | null = null;
    let nyWeekday = '';

    for (const utcHour of [21, 22]) {
      const candidate = dayStartMs + utcHour * 3_600_000;
      const parts = nyPartsFmt.formatToParts(new Date(candidate));
      const hourPart = parts.find((p) => p.type === 'hour')?.value;
      const weekdayPart = parts.find((p) => p.type === 'weekday')?.value || '';
      if (hourPart === '17') {
        rolloverTs = candidate;
        nyWeekday = weekdayPart;
        break;
      }
    }

    if (!rolloverTs || nyWeekday === 'Sat') continue;
    if (rolloverTs < nowMs - 60 * 60_000 || rolloverTs > nowMs + 48 * 60 * 60_000) continue;

    const title =
      nyWeekday === 'Fri'
        ? 'FX/Gold Weekly Market Close (NY 17:00 ET)'
        : nyWeekday === 'Sun'
          ? 'FX/Gold Weekly Market Open (NY 17:00 ET)'
          : 'Exness Daily Rollover & Spread Window (NY 17:00 ET)';

    results.push({
      id: `rollover-${rolloverTs}`,
      title,
      currency: 'ALL',
      impact: 'NO_TRADE_WINDOW',
      timestamp: rolloverTs,
      forecast: 'Spread Widening',
      previous: 'Normal',
      source: 'market_schedule',
    });
  }

  return results;
}

async function fetchLiveEconomicCalendar(): Promise<ServerCalendarEvent[]> {
  const now = Date.now();
  if (
    liveCalendarCache.events.length > 0 &&
    now - liveCalendarCache.fetchedAt < CALENDAR_CACHE_TTL_MS
  ) {
    return liveCalendarCache.events;
  }
  if (now < liveCalendarCache.retryAfter) {
    return liveCalendarCache.events;
  }
  if (calendarFetchInFlight) {
    return calendarFetchInFlight;
  }

  calendarFetchInFlight = (async () => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 6000);
    try {
      const res = await fetch('https://nfs.faireconomy.media/ff_calendar_thisweek.json', {
        signal: controller.signal,
        headers: {
          Accept: 'application/json',
          'User-Agent': 'MiraTradeAI/1.0',
        },
      });
      clearTimeout(timer);
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!res.ok || !ct.includes('application/json')) {
        liveCalendarCache.retryAfter = Date.now() + CALENDAR_RETRY_BACKOFF_MS;
        return liveCalendarCache.events;
      }

      const raw = (await res.json()) as Array<{
        title?: unknown;
        country?: unknown;
        date?: unknown;
        impact?: unknown;
        forecast?: unknown;
        previous?: unknown;
      }>;
      if (!Array.isArray(raw)) {
        liveCalendarCache.retryAfter = Date.now() + CALENDAR_RETRY_BACKOFF_MS;
        return liveCalendarCache.events;
      }

      const parsed: ServerCalendarEvent[] = [];
      for (const item of raw) {
        if (!item || typeof item !== 'object') continue;
        const rawImpact = String(item.impact || '').trim().toLowerCase();
        const impact: ServerCalendarEvent['impact'] | null =
          rawImpact === 'high'
            ? 'HIGH'
            : rawImpact === 'medium'
              ? 'MEDIUM'
              : rawImpact === 'holiday'
                ? 'NO_TRADE_WINDOW'
                : null;
        if (!impact) continue;

        const ts = Date.parse(String(item.date || ''));
        if (!Number.isFinite(ts)) continue;

        const title = String(item.title || '').trim().slice(0, 120);
        if (!title) continue;
        const currency =
          String(item.country || 'ALL')
            .trim()
            .toUpperCase()
            .replace(/[^A-Z0-9]/g, '')
            .slice(0, 10) || 'ALL';
        const forecast = String(item.forecast || '').trim().slice(0, 32);
        const previous = String(item.previous || '').trim().slice(0, 32);
        const slug = title
          .toLowerCase()
          .replace(/[^a-z0-9]+/g, '-')
          .replace(/(^-|-$)/g, '')
          .slice(0, 28);

        parsed.push({
          id: `ff-${currency.toLowerCase()}-${ts}-${slug || 'ev'}`,
          title,
          currency,
          impact,
          timestamp: ts,
          ...(forecast ? { forecast } : {}),
          ...(previous ? { previous } : {}),
          source: 'faireconomy_live',
        });
      }

      liveCalendarCache = {
        events: parsed,
        fetchedAt: Date.now(),
        retryAfter: 0,
        source: 'faireconomy_live',
      };
      return parsed;
    } catch {
      clearTimeout(timer);
      liveCalendarCache.retryAfter = Date.now() + CALENDAR_RETRY_BACKOFF_MS;
      return liveCalendarCache.events;
    } finally {
      calendarFetchInFlight = null;
    }
  })();

  return calendarFetchInFlight;
}

// Shared news builder: used by the HTTP endpoint and the server demo engine.
async function buildServerNewsEvents(now: number): Promise<ServerCalendarEvent[]> {
  const minWindow = now - 60 * 60_000;
  const maxWindow = now + 72 * 60 * 60_000;

  const liveEvents = await fetchLiveEconomicCalendar();
  const rolloverWindows = getNyRolloverWindows(now);

  const combined = [...liveEvents, ...rolloverWindows].filter(
    (ev) => ev.timestamp >= minWindow && ev.timestamp <= maxWindow
  );

  const dedupedMap = new Map<string, ServerCalendarEvent>();
  for (const ev of combined) {
    if (!dedupedMap.has(ev.id)) {
      dedupedMap.set(ev.id, ev);
    }
  }

  return Array.from(dedupedMap.values()).sort((a, b) => a.timestamp - b.timestamp);
}

// Endpoint: Live Upcoming Economic News Calendar & Real NY Rollover No-Trading Windows
app.get('/api/news/calendar', async (_req, res) => {
  const now = Date.now();
  const events = await buildServerNewsEvents(now);
  res.json({
    events,
    serverTime: now,
    source: liveCalendarCache.events.length > 0 ? 'faireconomy_live' : 'market_schedule',
    lastSyncedAt: liveCalendarCache.fetchedAt || now,
  });
});

// ---------------------------------------------------------------------------
// Server-side DEMO engine: demo bots run here 24/7 (see server/demoEngine.ts)
// instead of in the browser, so orders open/close and Web Push fires while
// the app is closed. State persists in a JSON file on the Railway Volume
// (RAILWAY_VOLUME_MOUNT_PATH) or DEMO_ENGINE_DATA_DIR; without a volume it
// falls back to ./data on ephemeral disk (lost on redeploy — attach a
// Volume and keep exactly 1 replica).
// ---------------------------------------------------------------------------

const demoDataDir =
  (process.env.DEMO_ENGINE_DATA_DIR || '').trim() ||
  (process.env.RAILWAY_VOLUME_MOUNT_PATH || '').trim() ||
  path.join(__dirname, 'data');
const demoPersistent = Boolean(
  (process.env.DEMO_ENGINE_DATA_DIR || '').trim() ||
    (process.env.RAILWAY_VOLUME_MOUNT_PATH || '').trim()
);

// ---------------------------------------------------------------------------
// Mira Challenge 30 Hari (keputusan pengguna 31 Des 2026): akun real saja,
// gratis Advanced 30 hari untuk 50 peserta pertama, WD sebelum hari ke-30
// menggugurkan dan mencabut gratis, selesai tanpa WD berhak diskon 80%
// Advanced bulan berikutnya (Rp118.000). Daftar dulu lalu deposit
// Rp500.000 sesudahnya diperbolehkan: pendaftaran menunggu deposit
// mengikat kuota maks 3 hari, lewat itu kedaluwarsa dan kuota lepas
// tanpa membakar hak gratis (terpakai hanya saat aktivasi). Catatan
// persisten di volume yang sama dengan daily-guard.
// ---------------------------------------------------------------------------
interface ChallengeStore { records: ChallengeRecord[] }
const challengePath = path.join(demoDataDir, 'challenge.json');
function loadChallengeStore(): ChallengeStore {
  try {
    const parsed = JSON.parse(fs.readFileSync(challengePath, 'utf8'));
    return { records: Array.isArray(parsed.records) ? parsed.records : [] };
  } catch { return { records: [] }; }
}
const challengeStore: ChallengeStore = loadChallengeStore();
function saveChallengeStore(): void {
  try {
    fs.mkdirSync(demoDataDir, { recursive: true });
    const tmp = `${challengePath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(challengeStore), { mode: 0o600 });
    fs.renameSync(tmp, challengePath);
  } catch (err) { console.warn('[challenge] simpan gagal', String(err).slice(0, 120)); }
}
function challengeForUid(uid: string): ChallengeRecord | null {
  return challengeStore.records.find((r) => r.uid === uid) || null;
}
function challengeFreeAdvancedActive(uid: string, nowMs = Date.now()): ChallengeRecord | null {
  const r = challengeForUid(uid);
  if (!r) return null;
  // Gratis Advanced hanya sesudah aktivasi (deposit terverifikasi);
  // menunggu deposit / kedaluwarsa / gugur tidak mendapat gratis.
  if (r.status === 'PENDING_DEPOSIT' || r.status === 'EXPIRED' ||
      r.status === 'DISQUALIFIED_WD') return null;
  return nowMs < r.freeAdvancedUntilMs ? r : null;
}
function challengeDiscountAvailable(uid: string): ChallengeRecord | null {
  const r = challengeForUid(uid);
  if (!r || r.status !== 'COMPLETED' || !r.discountEntitled) return null;
  return (r as ChallengeRecord & { discountUsedAtMs?: number }).discountUsedAtMs ? null : r;
}
function consumeChallengeDiscount(uid: string): void {
  const r = challengeDiscountAvailable(uid);
  if (!r) return;
  (r as ChallengeRecord & { discountUsedAtMs?: number }).discountUsedAtMs = Date.now();
  saveChallengeStore();
  console.log(`[challenge] diskon 80% Advanced dipakai uid=${uid.slice(0, 6)}…`);
}


const demoEngine = new DemoEngine({
  dataDir: demoDataDir,
  persistent: demoPersistent,
  tickMs: 3000,
  getQuotes: async (symbols) => (await buildServerQuotes(symbols)).quotes,
  getCandles: async (symbol, timeframe, limit) =>
    (await buildServerCandles(symbol, timeframe, limit)).candles,
  getNewsEvents: async () => buildServerNewsEvents(Date.now()),
  sendPush: async (uid, payload) => {
    // Hanya push order tertutup yang juga jadi notifikasi WA teks;
    // push scanner tidak boleh berubah jadi pesan order_close.
    if (String(payload.tag || '').startsWith('miratrade-demo-close-')) {
      enqueueWaNotification(uid, 'order_close', `${payload.title}\n${payload.body}`, `demo-${payload.tag || payload.body}`, 24 * 60 * 60_000);
    }
    await sendPushToUser(uid, payload);
  },
  notifyWaEvent: (uid, type, line, dedupeKey) => {
    enqueueWaNotification(uid, type, line, dedupeKey, 24 * 60 * 60_000);
  },
  notifyScannerEvent: (uid, entry, onResult) => {
    enqueueScannerChannelPost(uid, entry, { source: 'demo_internal' });
    return enqueueScannerWaNotification(uid, entry, onResult);
  },
});
demoEngine.start();

// Forward test demo sistem 13 EA scalping (dashboard performa per EA).
// Akun demo sistem lot tetap kecil, bukan akun pengguna; tick 60 detik
// mengikuti candle M5 supaya hemat resource Railway.
const forwardTest = new ForwardTestEngine({
  dataDir: demoDataDir,
  persistent: demoPersistent,
  tickMs: 60_000,
  getQuotes: async (symbols) => (await buildServerQuotes(symbols)).quotes,
  getCandles: async (symbol, timeframe, limit) =>
    (await buildServerCandles(symbol, timeframe, limit)).candles,
  getNewsEvents: async () => buildServerNewsEvents(Date.now()),
});
forwardTest.start();

// Ringkasan harian WhatsApp 05.30 WIB (sesudah sesi New York tutup):
// hanya pelanggan yang mengaktifkan master WA + preferensi ringkasan
// (default mati), ke grup MiraHub pelanggan sendiri, idempotency per
// pelanggan per hari, kuota terpotong sekali per kiriman sukses di
// MiraHub. Tanpa aktivitas demo/scanner pengguna 24 jam terakhir =
// tidak kirim pesan kosong (forward test saja tidak memicu kiriman).
let dailySummaryRunning = false;
async function processDailySummaries(nowMs = Date.now()): Promise<void> {
  if (dailySummaryRunning || !demoEngine.isLeader()) return;
  dailySummaryRunning = true;
  try {
    const windowStart = nowMs - 24 * 60 * 60_000;
    for (const [uid, record] of waStore.entries()) {
      const gate = shouldSendDailySummary(record, nowMs);
      if (!gate.allowed) continue;
      const state = demoEngine.getState(uid);
      const closed = (state?.closedTrades || []).filter(
        (tr) => tr.closedAt >= windowStart && tr.closedAt <= nowMs
      );
      const openedDemo =
        closed.filter((tr) => tr.openedAt >= windowStart).length +
        (state?.openPositions || []).filter((pos) => pos.openedAt >= windowStart).length;
      const scannerEntries = (state?.scannerJournal || []).filter(
        (e) => e.createdAt >= windowStart && e.createdAt <= nowMs
      );
      const forward = forwardTest.getDailySummaryData(windowStart, nowMs + 1);
      const bestEntry = [...scannerEntries]
        .filter((e) => e.candles.length >= 20)
        .sort((a, b) => b.score - a.score)[0];
      const input = {
        dateLabel: new Date(nowMs).toLocaleDateString('id-ID', {
          timeZone: 'Asia/Jakarta', weekday: 'long', day: 'numeric', month: 'long', year: 'numeric',
        }),
        runningBots: (state?.bots || []).filter((b) => b.running).map((b) => b.config.name),
        openedDemo,
        closedDemo: closed.length,
        demoPnlUsd: Number(closed.reduce((acc, tr) => acc + tr.pnl, 0).toFixed(2)),
        openDemoPositions: state?.openPositions.length || 0,
        scannerSignals: scannerEntries.length,
        forwardBest: forward.best,
        forwardWorst: forward.worst,
        forwardClosed: forward.closedToday,
        ...(bestEntry
          ? { bestSnapshotLabel: `${bestEntry.strategyName} ${bestEntry.symbol} ${bestEntry.side} skor kualitas sinyal ${bestEntry.score}/100` }
          : {}),
      };
      if (!dailySummaryHasActivity(input)) continue;
      const dedupeKey = dailySummaryDedupeKey(nowMs);
      // Tandai dulu supaya scheduler/restart tidak dobel; kunci
      // idempotensi MiraHub sama per hari sehingga kuota sekali.
      record.lastEventKeys = { ...(record.lastEventKeys || {}), [dedupeKey]: nowMs };
      waStore.set(uid, record);
      let image: { imageDataUrl: string; kind: string } | undefined;
      if (bestEntry) {
        try {
          image = { imageDataUrl: scannerSnapshotDataUrl(bestEntry), kind: 'miratrade_daily_summary' };
        } catch {
          image = undefined; // snapshot gagal: ringkasan teks tetap jalan
        }
      }
      const outcome = await sendWaToGroup(
        uid,
        record,
        formatDailySummaryMessage(input),
        waIdempotencyKey(uid, 'daily_summary', dedupeKey),
        undefined,
        image
      );
      if (outcome.ok) {
        record.sentAtMs = [...(record.sentAtMs || []).filter((t) => Date.now() - t < 60 * 60_000), Date.now()];
        waStore.set(uid, record);
        console.log(`[wa-notif] ringkasan harian terkirim uid=${uid.slice(0, 6)}… grup=${record.groupName || '-'}`);
      } else {
        // Gagal tercatat jujur di panel; kunci harian dilepas hanya
        // bila retryable supaya dicoba lagi dalam jendela 05.30–06.30.
        console.warn(`[wa-notif] ringkasan harian gagal uid=${uid.slice(0, 6)}… status=${outcome.status}`);
        if (outcome.retryable) {
          const keys = { ...(record.lastEventKeys || {}) };
          delete keys[dedupeKey];
          record.lastEventKeys = keys;
          waStore.set(uid, record);
        }
      }
    }
  } finally {
    dailySummaryRunning = false;
  }
}
const dailySummaryTimer = setInterval(() => { void processDailySummaries(); }, 5 * 60_000);
dailySummaryTimer.unref?.();

// Restore push subscriptions persisted with the demo state so order-close
// pushes work after a server restart even before the app is reopened.
for (const [uid, subs] of Object.entries(demoEngine.loadPushSubscriptions())) {
  if (!Array.isArray(subs) || subs.length === 0) continue;
  const map = new Map<string, PushSubscriptionRecord>();
  for (const sub of subs) {
    if (sub?.endpoint && sub?.keys?.p256dh && sub?.keys?.auth) map.set(sub.endpoint, sub);
  }
  if (map.size > 0) pushSubscriptionsByUid.set(uid, map);
}

function demoStateResponse(uid: string) {
  const state = demoEngine.getState(uid);
  return {
    ok: true,
    exists: Boolean(state),
    state,
    persistent: demoEngine.persistent,
    leader: demoEngine.isLeader(),
    serverTime: Date.now(),
  };
}

// ---------------------------------------------------------------------------
// MiraLive AI: feed read-only akun DEMO khusus LIVE (lihat server/liveFeed.ts).
// GET /api/live-feed?symbol=BTCUSD, header X-MiraLive-Token = env
// MIRALIVE_FEED_TOKEN, akun sumber env MIRALIVE_DEMO_UID. Env belum diisi =
// 503; token salah = 401. Respons tersanitasi (tanpa uid/akun broker/config),
// cache 3 detik per simbol, CORS hanya origin MiraLive + localhost dev.
// Rate limit global per IP (server/rateLimit.ts) sudah mencakup GET /api/*.
// ---------------------------------------------------------------------------

const liveFeedCache = new Map<string, { fetchedAt: number; payload: unknown }>();

function setLiveFeedCors(req: express.Request, res: express.Response) {
  const origin = liveFeedCorsOrigin(req.header('origin'));
  if (origin) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Vary', 'Origin');
  }
}

// ---------------------------------------------------------------------------
// Sesi LIVE khusus superadmin ke akun DEMO MT5 Exness via TickerAll
// (MIRALIVE_SOURCE=exness_demo). Terpisah total dari sesi pengguna
// (exnessSessions): tidak terdaftar di sana, tidak bisa dipakai order,
// hanya dibaca rute live-feed. Kredensial hanya dari env Railway dan
// tidak pernah ditulis ke log/respons. Pagar anti akun real berlapis:
// (1) nama server wajib mengandung "Demo" (resolveLiveFeedSource),
// (2) broker wajib mengklasifikasikan akun isDemo === true, selain itu
// sesi ditolak dan tidak dipakai. Login ulang otomatis dengan backoff
// eksponensial (30 dtk -> maks 10 menit) agar tidak spam login.
// ---------------------------------------------------------------------------

type MiraLiveExnessSession = Extract<ExnessSession, { method: 'tickerall' }>;

let miraLiveExnessSession: MiraLiveExnessSession | null = null;
let miraLiveExnessLoginPromise: Promise<MiraLiveExnessSession | null> | null = null;
let miraLiveExnessNextLoginAt = 0;
let miraLiveExnessFailures = 0;

function miraLiveExnessBackoff(reason: string) {
  miraLiveExnessFailures += 1;
  const waitMs = Math.min(600_000, 30_000 * 2 ** Math.min(5, miraLiveExnessFailures - 1));
  miraLiveExnessNextLoginAt = Date.now() + waitMs;
  // Log tanpa kredensial/nomor akun: hanya alasan umum + jeda.
  console.warn(
    `[live-feed] sesi demo MT5 belum tersedia (${reason}); coba lagi dalam ${Math.round(waitMs / 1000)} detik.`
  );
}

async function loginMiraLiveExnessDemo(): Promise<MiraLiveExnessSession | null> {
  const login = (process.env.MIRALIVE_EXNESS_LOGIN || '').trim();
  const password = process.env.MIRALIVE_EXNESS_PASSWORD || '';
  const serverName = (process.env.MIRALIVE_EXNESS_SERVER || '').trim();
  const apiKey = getTickerAllApiKey();
  if (!login || !password || !isDemoServerName(serverName) || !apiKey) {
    miraLiveExnessBackoff('konfigurasi env belum lengkap');
    return null;
  }
  try {
    let sessionRes: TickerAllFetchResult | null = null;
    for (let attempt = 0; attempt < 2; attempt++) {
      sessionRes = await tickerAllFetchJson(
        '/v1/sessions',
        apiKey,
        {
          method: 'POST',
          body: JSON.stringify({
            broker: 'mt5',
            server: serverName,
            account: Number(login),
            password,
          }),
        },
        60000
      );
      const details = ((sessionRes.data || {}) as Record<string, unknown>).details as
        | Record<string, unknown>
        | undefined;
      if (
        sessionRes.code === 'BROKER_AUTH_FAILED' &&
        String(details?.reason || '') === 'ACCOUNT_NOT_READY' &&
        attempt < 1
      ) {
        const waitSec = Math.min(15, Math.max(3, Number(details?.retryAfterSeconds ?? 5)));
        await new Promise((r) => setTimeout(r, waitSec * 1000));
        continue;
      }
      break;
    }
    if (!sessionRes || !sessionRes.ok || !sessionRes.data || Array.isArray(sessionRes.data)) {
      miraLiveExnessBackoff('login TickerAll ditolak/gagal');
      return null;
    }
    const sd = sessionRes.data as Record<string, unknown>;
    const tickerAllAccountId = String(sd.accountId || sd.id || '');
    if (!tickerAllAccountId) {
      miraLiveExnessBackoff('TickerAll tidak mengembalikan ID akun');
      return null;
    }
    // Pagar kedua: broker wajib menyatakan akun ini demo. isDemo false
    // ATAU tidak diketahui = tolak; akun real tidak pernah masuk feed.
    let isDemo = typeof sd.isDemo === 'boolean' ? sd.isDemo : null;
    const detail = await fetchTickerAllAccountDetail(tickerAllAccountId, apiKey, 20000).catch(
      () => null
    );
    if (detail && detail.isDemo !== null) isDemo = detail.isDemo;
    if (isDemo !== true) {
      miraLiveExnessBackoff('akun tidak terverifikasi demo oleh broker');
      return null;
    }
    const info = detail?.info?.online ? detail.info : null;
    miraLiveExnessFailures = 0;
    miraLiveExnessNextLoginAt = 0;
    console.log('[live-feed] sesi akun demo MT5 Exness terhubung untuk MiraLive.');
    return {
      method: 'tickerall',
      bridgeEndpoint: TICKERALL_BASE,
      tickerAllAccountId,
      accountLogin: login,
      serverName,
      accountType: 'TRIAL',
      currency: info?.currency || '',
      apiToken: apiKey,
      connectedAt: Date.now(),
      lastBalance: Number(info?.balance ?? 0),
      lastEquity: Number(info?.equity ?? 0),
    };
  } catch {
    miraLiveExnessBackoff('gangguan jaringan TickerAll');
    return null;
  }
}

async function ensureMiraLiveExnessSession(): Promise<MiraLiveExnessSession | null> {
  if (miraLiveExnessSession) return miraLiveExnessSession;
  if (Date.now() < miraLiveExnessNextLoginAt) return null;
  if (!miraLiveExnessLoginPromise) {
    miraLiveExnessLoginPromise = loginMiraLiveExnessDemo()
      .then((session) => {
        miraLiveExnessSession = session;
        return session;
      })
      .finally(() => {
        miraLiveExnessLoginPromise = null;
      });
  }
  return miraLiveExnessLoginPromise;
}

function dropMiraLiveExnessSession(reason: string) {
  miraLiveExnessSession = null;
  miraLiveExnessBackoff(reason);
}


// ---------------------------------------------------------------------------
// Sumber exness_real: akun REAL IDR superadmin yang sudah terhubung di
// MiraTrade (keputusan pengguna 31 Des 2026: "sudah real", kata demo
// dihilangkan). Identifikasi hanya dari server: sesi admin di memori,
// pilihan akun tersimpan saat admin menghubungkan akun IDR-nya, atau
// kunci pengaturan Maksimal Loss admin. Tidak ada parameter akun dari
// klien dan akun real pengguna lain tidak pernah dibuka. Akun tidak
// terhubung = 503 jujur, TIDAK kembali diam-diam ke demo.
// ---------------------------------------------------------------------------

let miraLiveRealSession: MiraLiveExnessSession | null = null;
let miraLiveRealNextResolveAt = 0;

function findAdminRealSession(): MiraLiveExnessSession | null {
  const candidates = Array.from(exnessSessions.values()).filter(
    (session): session is MiraLiveExnessSession =>
      session.method === 'tickerall' &&
      Boolean(session.isAdmin) &&
      session.accountType === 'REAL'
  );
  return (
    candidates.find(
      (session) => String(session.currency || '').toUpperCase() === 'IDR'
    ) ||
    candidates[0] ||
    null
  );
}

async function resolveMiraLiveRealSession(): Promise<MiraLiveExnessSession | null> {
  const inMemory = findAdminRealSession();
  if (inMemory) {
    miraLiveRealSession = inMemory;
    return inMemory;
  }
  if (miraLiveRealSession) return miraLiveRealSession;
  if (Date.now() < miraLiveRealNextResolveAt) return null;
  miraLiveRealNextResolveAt = Date.now() + 30_000;
  const apiKey = getTickerAllApiKey();
  if (!apiKey) return null;
  // Identitas akun tersimpan server (tanpa nilai ke log).
  let savedId = '';
  let savedLogin = '';
  let savedServer = '';
  try {
    const saved = JSON.parse(
      fs.readFileSync(path.join(demoDataDir, 'miralive-real-account.json'), 'utf8')
    ) as Record<string, unknown>;
    savedId = String(saved.tickerAllAccountId || '');
    savedLogin = String(saved.accountLogin || '');
    savedServer = String(saved.serverName || '');
  } catch {
    // Belum pernah tersimpan; coba kunci Maksimal Loss admin di bawah.
  }
  if (!savedLogin && scannerChannelStore.state.adminUid) {
    const prefix = `${scannerChannelStore.state.adminUid}|`;
    const key = Object.keys(dailyGuardStore.settings).find((k) =>
      k.startsWith(prefix)
    );
    if (key) savedLogin = key.slice(prefix.length);
  }
  if (!savedId && !savedLogin) return null;
  const roster = await listTickerAllAccounts(apiKey).catch(() => null);
  if (!roster) return null;
  const matched = savedId
    ? roster.find((a) => a.id === savedId && a.isDemo === false)
    : (() => {
        const last4 = savedLogin.slice(-4);
        const matches = roster.filter(
          (a) =>
            a.isDemo === false &&
            a.accountNumber.replace(/[^0-9]/g, '').endsWith(last4) &&
            (!savedServer ||
              a.server.toLowerCase() === savedServer.toLowerCase())
        );
        return matches.length === 1 ? matches[0] : undefined;
      })();
  if (!matched) return null;
  if (!matched.hot) {
    const reconnectRes = await tickerAllFetchJson(
      `/v1/accounts/${encodeURIComponent(matched.id)}/reconnect`,
      apiKey,
      { method: 'POST', body: JSON.stringify({}) },
      30000
    ).catch(() => null);
    if (!reconnectRes?.ok) return null;
  }
  const detail = await fetchTickerAllAccountDetail(matched.id, apiKey, 12000).catch(
    () => null
  );
  const info = detail?.info?.online ? detail.info : null;
  // Pagar: broker wajib menyatakan bukan demo dan mata uang IDR.
  if (!info || detail?.isDemo !== false || info.currency !== 'IDR') return null;
  miraLiveRealSession = {
    method: 'tickerall',
    bridgeEndpoint: TICKERALL_BASE,
    tickerAllAccountId: matched.id,
    accountLogin: savedLogin,
    serverName: savedServer || matched.server,
    accountType: 'REAL',
    currency: 'IDR',
    apiToken: apiKey,
    connectedAt: Date.now(),
    lastBalance: Number(info.balance ?? 0),
    lastEquity: Number(info.equity ?? 0),
    isAdmin: true,
  };
  console.log('[live-feed] sesi akun real IDR superadmin terhubung untuk MiraLive.');
  return miraLiveRealSession;
}

/**
 * Payload live-feed dari akun REAL IDR superadmin: quote + candle broker
 * persis MT5, saldo/floating/margin/free margin/profit hari ini/posisi
 * tersanitasi dalam Rp. Gagal = null; rute 503 jujur tanpa fallback demo.
 */
async function buildExnessRealLiveFeed(symbol: string) {
  const session = await resolveMiraLiveRealSession();
  if (!session) return null;
  const displaySymbol = symbol.endsWith('USDT') ? symbol.slice(0, -1) : symbol;
  const brokerSymbol = await resolveTickerAllBrokerSymbol(session, displaySymbol);
  const [detail, brokerQuote, candles, dealsRes, positionsRes] = await Promise.all([
    fetchTickerAllAccountDetail(session.tickerAllAccountId, session.apiToken, 12000).catch(
      () => null
    ),
    fetchTickerAllBrokerQuote(session, displaySymbol, brokerSymbol, null).catch(() => null),
    fetchTickerAllBrokerCandles(session, brokerSymbol, 'M5', 120).catch(() => []),
    tickerAllFetchJson(
      `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/deals-history?limit=200`,
      session.apiToken,
      { method: 'GET' },
      12000
    ).catch(() => null),
    // Daftar posisi otoritatif endpoint /positions (detail akun terbukti
    // kadang tidak membawa positions/orders, sama seperti pending di
    // penjaga deadline memakai /orders). Posisi semua symbol tampil apa
    // adanya walau symbol chart beda, tidak disaring symbol.
    tickerAllFetchJson(
      `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/positions`,
      session.apiToken,
      { method: 'GET' },
      12000
    ).catch(() => null),
  ]);
  if (
    !detail ||
    !detail.info?.online ||
    detail.isDemo !== false ||
    detail.info.currency !== 'IDR'
  ) {
    if (miraLiveRealSession === session && !findAdminRealSession()) {
      miraLiveRealSession = null;
    }
    return null;
  }
  session.currency = 'IDR';
  session.lastBalance = Number(detail.info.balance ?? session.lastBalance);
  session.lastEquity = Number(detail.info.equity ?? session.lastEquity);
  const marketClosed = !brokerQuote || candles.length === 0;
  const quote = brokerQuote || {
    bid: SYMBOL_BASE[symbol]?.price || 0,
    ask: SYMBOL_BASE[symbol]?.price || 0,
    mid: SYMBOL_BASE[symbol]?.price || 0,
    timestamp: Date.now(),
  };
  const dealRows =
    dealsRes && dealsRes.ok && dealsRes.data && !Array.isArray(dealsRes.data)
      ? ((dealsRes.data as Record<string, unknown>).deals as unknown[])
      : Array.isArray(dealsRes?.data)
        ? dealsRes.data
        : [];
  const firstOpen = candles[0]?.open || quote.mid;
  const serverTime = Date.now();
  // Array valid dari /positions (termasuk kosong) otoritatif; hanya
  // respons gagal/bentuk tak dikenal yang fallback detail.positions.
  const positionRows = authoritativePositionRows(positionsRes);
  const positions = positionRows
    ? normalizeTickerAllPositions(positionRows)
    : detail.positions;
  return buildLiveFeedPayload({
    symbol,
    quote: {
      bid: quote.bid,
      ask: quote.ask,
      mid: quote.mid,
      change24hPct:
        firstOpen > 0 ? ((quote.mid - firstOpen) / firstOpen) * 100 : 0,
      source: marketClosed ? 'exness_real_mt5_market_closed' : 'exness_real_mt5',
      timestamp: quote.timestamp,
    },
    candles,
    state: null,
    demo: sanitizeExnessAccount({
      account: detail.info,
      positions,
      deals: normalizeTickerAllDeals(dealRows),
      isDemo: false,
      currency: 'IDR',
      serverTime,
      // Serial bot -> EA dari konteks terdaftar superadmin (bukan
      // tebakan nomor serial: BOT-015 = Range Rejection, bukan EMA).
      botNameForSerial: (serial) =>
        liveFeedEaNameForSerial(
          scannerChannelStore.state.adminUid || '',
          serial
        ),
    }),
    feedSource: 'exness_real',
    serverTime,
  });
}

/**
 * Payload live-feed dari akun demo MT5: quote + candle broker (persis
 * MT5), saldo/equity/posisi/riwayat tersanitasi. Gagal di titik mana
 * pun = null; rute menjawab 503 jujur, TIDAK fallback diam-diam ke
 * demo engine (penonton tidak boleh mengira data MT5 padahal bukan).
 */
async function buildExnessDemoLiveFeed(symbol: string) {
  const session = await ensureMiraLiveExnessSession();
  if (!session) return null;
  const displaySymbol = symbol.endsWith('USDT') ? symbol.slice(0, -1) : symbol;
  const brokerSymbol = await resolveTickerAllBrokerSymbol(session, displaySymbol);
  const [detail, brokerQuote, candles, dealsRes] = await Promise.all([
    fetchTickerAllAccountDetail(session.tickerAllAccountId, session.apiToken, 12000).catch(
      () => null
    ),
    fetchTickerAllBrokerQuote(session, displaySymbol, brokerSymbol, null).catch(() => null),
    fetchTickerAllBrokerCandles(session, brokerSymbol, 'M5', 120).catch(() => []),
    tickerAllFetchJson(
      `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/deals-history?limit=200`,
      session.apiToken,
      { method: 'GET' },
      12000
    ).catch(() => null),
  ]);
  if (!detail || !detail.info?.online || detail.isDemo === false) {
    dropMiraLiveExnessSession('sesi demo MT5 terputus');
    return null;
  }
  const marketClosed = !brokerQuote || candles.length === 0;
  const quote = brokerQuote || {
    bid: SYMBOL_BASE[symbol]?.price || 0,
    ask: SYMBOL_BASE[symbol]?.price || 0,
    mid: SYMBOL_BASE[symbol]?.price || 0,
    timestamp: Date.now(),
  };
  const dealRows =
    dealsRes && dealsRes.ok && dealsRes.data && !Array.isArray(dealsRes.data)
      ? ((dealsRes.data as Record<string, unknown>).deals as unknown[])
      : Array.isArray(dealsRes?.data)
        ? dealsRes.data
        : [];
  const firstOpen = candles[0]?.open || quote.mid;
  return buildLiveFeedPayload({
    symbol,
    quote: {
      bid: quote.bid,
      ask: quote.ask,
      mid: quote.mid,
      change24hPct:
        firstOpen > 0 ? ((quote.mid - firstOpen) / firstOpen) * 100 : 0,
      source: marketClosed ? 'exness_demo_mt5_market_closed' : 'exness_demo_mt5',
      timestamp: quote.timestamp,
    },
    candles,
    state: null,
    demo: sanitizeExnessDemo({
      account: detail.info,
      positions: detail.positions,
      deals: normalizeTickerAllDeals(dealRows),
    }),
    feedSource: 'exness_demo',
    serverTime: Date.now(),
  });
}

app.options('/api/live-feed', (req, res) => {
  setLiveFeedCors(req, res);
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'X-MiraLive-Token, Content-Type');
  res.setHeader('Access-Control-Max-Age', '600');
  return res.status(204).end();
});

/**
 * Segmen Mira Autopilot di LIVE (disetujui pengguna 1 Jan 2027):
 * data autopilot akun superadmin saja, digabung ke payload live-feed
 * existing supaya show tidak menambah polling/request Cloudflare.
 * Tersanitasi buildAutopilotLiveView; gagal baca = null jujur.
 */
function autopilotLiveViewForFeed() {
  try {
    const uid =
      scannerChannelStore.state.adminUid ||
      (process.env.MIRALIVE_DEMO_UID || '').trim();
    if (!uid) return null;
    const record = autopilotStore.get(uid);
    const pub = autopilotPublicState(record);
    return buildAutopilotLiveView(record, pub.runningAutopilotBots);
  } catch {
    return null;
  }
}

app.get('/api/live-feed', async (req, res) => {
  setLiveFeedCors(req, res);
  res.setHeader('Cache-Control', 'no-store');
  const auth = checkLiveFeedToken(
    req.header('x-miralive-token'),
    process.env.MIRALIVE_FEED_TOKEN
  );
  const sourceConfig = resolveLiveFeedSource(process.env);
  if (auth === 'disabled' || !sourceConfig.configured) {
    if (auth !== 'disabled' && sourceConfig.reason) {
      console.warn(`[live-feed] belum terkonfigurasi: ${sourceConfig.reason}.`);
    }
    return res
      .status(503)
      .json({ ok: false, error: 'live feed belum dikonfigurasi' });
  }
  if (auth !== 'ok') {
    return res.status(401).json({ ok: false, error: 'Tidak berwenang.' });
  }
  const symbol = resolveLiveFeedSymbol(
    String(req.query.symbol || 'BTCUSD'),
    Object.keys(SYMBOL_BASE)
  );
  if (!symbol) {
    return res.status(400).json({ ok: false, error: 'Simbol tidak didukung.' });
  }
  const cacheKey = `${sourceConfig.source}:${symbol}`;
  const cached = liveFeedCache.get(cacheKey);
  if (cached && Date.now() - cached.fetchedAt < 3000) {
    return res.json(cached.payload);
  }
  try {
    // Keputusan pengguna 31 Des 2026: LIVE memakai akun REAL IDR
    // superadmin. Env lama exness_demo dialihkan ke sumber real ini;
    // akun real belum terhubung = 503 jujur, tidak kembali ke demo.
    if (
      sourceConfig.source === 'exness_real' ||
      sourceConfig.source === 'exness_demo'
    ) {
      const basePayload = await buildExnessRealLiveFeed(symbol);
      if (!basePayload) {
        return res
          .status(503)
          .json({ ok: false, error: 'akun real LIVE belum terhubung' });
      }
      const payload = { ...basePayload, autopilot: autopilotLiveViewForFeed() };
      liveFeedCache.set(cacheKey, { fetchedAt: Date.now(), payload });
      return res.json(payload);
    }
    const demoUid = (process.env.MIRALIVE_DEMO_UID || '').trim();
    const [{ quotes, serverTime }, { candles }] = await Promise.all([
      buildServerQuotes([symbol]),
      buildServerCandles(symbol, 'M5', 120),
    ]);
    const payload = {
      ...buildLiveFeedPayload({
        symbol,
        quote: quotes.find((quote) => quote.symbol === symbol) || quotes[0] || null,
        candles,
        state: demoEngine.getState(demoUid),
        feedSource: 'demo_engine',
        serverTime,
      }),
      autopilot: autopilotLiveViewForFeed(),
    };
    liveFeedCache.set(cacheKey, { fetchedAt: Date.now(), payload });
    return res.json(payload);
  } catch {
    return res
      .status(503)
      .json({ ok: false, error: 'live feed sementara tidak tersedia' });
  }
});

async function requireDemoCaller(
  req: express.Request,
  res: express.Response,
  mutation: boolean
): Promise<VerifiedFirebaseUser | null> {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({ ok: false, error: AUTH_REQUIRED_MESSAGE });
    return null;
  }
  if (mutation && !demoEngine.isLeader()) {
    res.status(503).json({
      ok: false,
      error: 'Engine demo sedang berjalan di instance server lain. Coba lagi sebentar.',
    });
    return null;
  }
  return caller;
}

async function verifiedPlanForCaller(caller: VerifiedFirebaseUser): Promise<PlanId> {
  const sub = await fetchCallerSubscription(caller);
  return sub.status === 'EXPIRED' ? 'BASIC' : sub.planId;
}

app.get('/api/demo/state', async (req, res) => {
  const caller = await requireDemoCaller(req, res, false);
  if (!caller) return;
  if (demoEngine.isLeader()) {
    demoEngine.setVerifiedPlan(caller.uid, await verifiedPlanForCaller(caller));
  }
  return res.json(demoStateResponse(caller.uid));
});

// One-time migration of legacy client-side demo state; no-op if the server
// already has state for this user.
app.post('/api/demo/migrate', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  try {
    demoEngine.setVerifiedPlan(caller.uid, await verifiedPlanForCaller(caller));
    const { migrated } = demoEngine.migrate(caller.uid, (req.body || {}) as Record<string, unknown>);
    return res.json({ ...demoStateResponse(caller.uid), migrated });
  } catch (err) {
    return res
      .status(400)
      .json({ ok: false, error: err instanceof Error ? err.message : 'Migrasi demo gagal.' });
  }
});

app.post('/api/demo/bots', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  try {
    demoEngine.setVerifiedPlan(caller.uid, await verifiedPlanForCaller(caller));
    demoEngine.upsertBot(caller.uid, req.body?.bot, req.body?.timeframe);
    return res.json(demoStateResponse(caller.uid));
  } catch (err) {
    return res
      .status(400)
      .json({ ok: false, error: err instanceof Error ? err.message : 'Gagal menyimpan bot demo.' });
  }
});

app.put('/api/demo/bots/:botId', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  try {
    demoEngine.setVerifiedPlan(caller.uid, await verifiedPlanForCaller(caller));
    demoEngine.updateBotConfig(caller.uid, String(req.params.botId), req.body?.config, req.body?.timeframe);
    return res.json(demoStateResponse(caller.uid));
  } catch (err) {
    return res
      .status(400)
      .json({ ok: false, error: err instanceof Error ? err.message : 'Gagal mengubah bot demo.' });
  }
});

app.delete('/api/demo/bots/:botId', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  demoEngine.removeBot(caller.uid, String(req.params.botId));
  return res.json(demoStateResponse(caller.uid));
});

app.put('/api/demo/global-target', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  demoEngine.setGlobalDailyTarget(caller.uid, req.body?.target);
  return res.json(demoStateResponse(caller.uid));
});

app.post('/api/demo/positions/:positionId/close', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  try {
    const { trade } = await demoEngine.closePosition(caller.uid, String(req.params.positionId));
    return res.json({ ...demoStateResponse(caller.uid), trade });
  } catch (err) {
    return res
      .status(400)
      .json({ ok: false, error: err instanceof Error ? err.message : 'Gagal menutup posisi demo.' });
  }
});

app.post('/api/demo/kill-switch', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  const { closed, heldClosedMarket } = await demoEngine.killSwitch(caller.uid);
  return res.json({ ...demoStateResponse(caller.uid), closed, heldClosedMarket });
});

app.post('/api/demo/reset-balance', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  demoEngine.resetBalance(caller.uid, req.body?.balance ?? 10000);
  return res.json(demoStateResponse(caller.uid));
});

app.post('/api/demo/scanner/:entryId/resolve', async (req, res) => {
  const caller = await requireDemoCaller(req, res, true);
  if (!caller) return;
  try {
    const planId = await verifiedPlanForCaller(caller);
    if (!scannerAllowedForPlan(planId)) {
      return res.status(403).json({ ok: false, error: 'Mira AI Scanner hanya untuk paket Pro.' });
    }
    await demoEngine.resolveScannerApproval(
      caller.uid,
      String(req.params.entryId),
      req.body?.approve === true,
      planId
    );
    return res.json(demoStateResponse(caller.uid));
  } catch (err) {
    return res
      .status(400)
      .json({ ok: false, error: err instanceof Error ? err.message : 'Keputusan scanner gagal diproses.' });
  }
});

// Dashboard performa per EA scalping dari forward test demo sistem.
// Semua paket boleh melihat (13 EA bebas paket); ini riwayat demo
// sistem lot tetap, bukan janji profit. Login tetap wajib.
app.get('/api/ea-performance', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const dashboard = forwardTest.getDashboard();
  return res.json({
    ok: true,
    source: 'forward_test_demo_sistem',
    disclaimer:
      'Riwayat demo sistem forward test 24 jam, lot tetap 0,01. Bukan janji profit atau winrate.',
    serverTime: Date.now(),
    ...dashboard,
  });
});

// ---------------------------------------------------------------------------
// Mira DayTrade Sprint 1 + 2 (30 Des 2026): kartu rencana XAUUSD, lot dari
// max loss, risk gate PASS/BLOCK, jurnal per pengguna, dan Time Machine
// Monte Carlo Advanced & Pro. Eksekusi ada di endpoint execute terpisah.
// Verdict risk gate dihitung ulang di server; angka klien hanya konteks
// (ekuitas demo, spread, risiko broker) dan selalu di-clamp.
// ---------------------------------------------------------------------------
const dayTradeJournalStore = new DayTradeJournalStore(waDataDir);
const dayTradeCandleStores = new Map<DayTradeSymbol, DayTradeCandleStore>(
  DAYTRADE_SYMBOLS.map((s) => [s.symbol, new DayTradeCandleStore(waDataDir, s.symbol)])
);
const dayTradeCandleStore = dayTradeCandleStores.get('XAUUSD')!;
function dayTradeStoreFor(symbol: DayTradeSymbol | undefined): DayTradeCandleStore {
  return dayTradeCandleStores.get(symbol || 'XAUUSD') || dayTradeCandleStore;
}
const dayTradeTimeMachineCache = new Map<string, { at: number; payload: unknown }>();
const dayTradeCandleBackfillAt = new Map<DayTradeSymbol, number>();

async function backfillDayTradeCandles(
  symbol: DayTradeSymbol = 'XAUUSD',
  session?: BrokerCandleSession | null
): Promise<boolean> {
  // Backfill candle M5 riwayat panjang dari broker Exness via TickerAll
  // akun terhubung pengguna, digabung ke penyimpanan broker server per
  // pair. Tanpa sesi broker tidak ada backfill dan tidak ada sumber lain.
  if (!session) return false;
  if (Date.now() - (dayTradeCandleBackfillAt.get(symbol) || 0) < 30 * 60_000) {
    return dayTradeStoreFor(symbol).all().length > 0;
  }
  dayTradeCandleBackfillAt.set(symbol, Date.now());
  const candles = await fetchBrokerCandlesForSession(session, symbol, 'M5', 12000);
  if (candles.length) {
    dayTradeStoreFor(symbol).merge(candles as DayTradeCandle[]);
    return true;
  }
  return false;
}

function dayTradeJournalResponse(uid: string) {
  const entries = dayTradeJournalStore.list(uid);
  return {
    ok: true,
    entries,
    summary: summarizeDayTradeJournal(entries),
    candleCoverage: dayTradeCandleStore.coverage(),
    candleCoverageBySymbol: Object.fromEntries(
      DAYTRADE_SYMBOLS.map((s) => [s.symbol, dayTradeStoreFor(s.symbol).coverage()])
    ),
    serverTime: Date.now(),
  };
}

app.get('/api/daytrade/journal', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  await refreshDayTradeExecutionOutcomes(caller.uid).catch(() => null);
  return res.json(dayTradeJournalResponse(caller.uid));
});

app.post('/api/daytrade/plans', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const plan = normalizeDayTradePlan(req.body?.plan);
  if (!plan) return res.status(400).json({ ok: false, error: 'Data rencana tidak valid.' });
  const clientId = String(req.body?.clientId || '').slice(0, 80);
  if (!clientId) return res.status(400).json({ ok: false, error: 'clientId wajib ada.' });

  const now = Date.now();
  const dayKey = jakartaDayKey(now);
  const entries = dayTradeJournalStore.list(caller.uid);
  // Hanya rencana PASS tersimpan/diambil yang memblokir duplikat + kuota
  // harian; rencana dilewati/tidak diambil dan BLOCK tidak terhitung.
  const passToday = dayTradeLimitEntriesToday(entries, dayKey);
  const equityUsd = clampNumber(req.body?.equityUsd, 10, 1_000_000, 10000);
  const riskPct = clampNumber(req.body?.riskPct, 0.01, 10, 0.5);

  // Risiko terbuka: posisi demo server (EA/GRID internal) dihitung server;
  // posisi broker dilaporkan klien dan di-clamp, labelnya jujur di respons.
  const demoState = demoEngine.getState(caller.uid);
  const demoRisk = openRiskFromPositions(demoState?.openPositions || []);
  const brokerOpenRiskUsd = clampNumber(req.body?.brokerOpenRiskUsd, 0, equityUsd, 0);
  const brokerWithoutSl = Math.floor(clampNumber(req.body?.brokerPositionsWithoutSl, 0, 200, 0));

  // Rugi harian: trade demo tertutup hari ini + hasil jurnal DayTrade hari ini.
  const demoDailyLoss = (demoState?.closedTrades || [])
    .filter((t) => jakartaDayKey(t.closedAt || t.openedAt || 0) === dayKey && t.pnl < 0)
    .reduce((s, t) => s + Math.abs(t.pnl), 0);
  const journalDailyLoss = entries
    .filter((e) => e.dayKey === dayKey && e.status === 'selesai' && (e.resultR ?? 0) < 0)
    .reduce((s, e) => s + Math.abs(e.resultR as number) * e.maxLossUsd, 0);

  let newsInMinutes: number | null = null;
  try {
    const events = await buildServerNewsEvents(now);
    const currencies = dayTradeSymbolSpec(plan.symbol).currencies;
    const high = events
      .filter((ev) => (ev.impact === 'HIGH' || ev.impact === 'NO_TRADE_WINDOW') && (!ev.currency || currencies.includes(String(ev.currency).toUpperCase())))
      .map((ev) => Math.round((ev.timestamp - now) / 60_000))
      .sort((a, b) => Math.abs(a) - Math.abs(b));
    newsInMinutes = high.length ? high[0] : null;
  } catch {
    newsInMinutes = null;
  }

  const verdict = evaluateDayTradeRisk(plan, {
    equityUsd,
    riskPct,
    plansToday: passToday.length,
    planSidesToday: passToday.filter((e) => (e.symbol || 'XAUUSD') === (plan.symbol || 'XAUUSD')).map((e) => e.side),
    dailyLossUsd: Math.round((demoDailyLoss + journalDailyLoss) * 100) / 100,
    dailyLossLimitUsd: clampNumber(req.body?.dailyLossLimitUsd, 1, equityUsd, equityUsd * 0.03),
    openRiskUsd: Math.round((demoRisk.openRiskUsd + brokerOpenRiskUsd) * 100) / 100,
    openPositionsWithoutSl: demoRisk.withoutSl + brokerWithoutSl,
    accountRiskLimitPct: clampNumber(req.body?.accountRiskLimitPct, 0.5, 10, 3),
    accountCurrency: String(req.body?.accountCurrency || 'USD').slice(0, 8).toUpperCase(),
    usdToAccountRate: clampNumber(req.body?.usdToAccountRate, 0, 1_000_000, 0),
    nowMs: now,
    sessionOpen: isDayTradeSessionOpen(plan.session, now),
    spreadPoints:
      req.body?.spreadPoints === null || req.body?.spreadPoints === undefined
        ? null
        : Math.floor(clampNumber(req.body.spreadPoints, 0, 100000, 0)),
    newsInMinutes,
  });

  const entry: DayTradeJournalEntry = {
    id: randomUUID(),
    clientId,
    createdAtMs: now,
    dayKey,
    symbol: plan.symbol || 'XAUUSD',
    side: plan.side,
    setup: plan.setup,
    session: plan.session,
    entry: plan.entry,
    stopLoss: plan.stopLoss,
    takeProfit: plan.takeProfit,
    flatByMs: plan.flatByMs,
    reason: plan.reason || '',
    equityUsd,
    accountKind: req.body?.accountKind === 'real' ? 'real' : req.body?.accountKind === 'demo' ? 'demo' : undefined,
    accountCurrency: String(req.body?.accountCurrency || 'USD').slice(0, 8).toUpperCase(),
    usdToAccountRate: clampNumber(req.body?.usdToAccountRate, 0, 1_000_000, 0),
    riskPct,
    lot: verdict.lot.lot,
    maxLossUsd: verdict.lot.maxLossUsd,
    rewardRisk: verdict.rewardRisk,
    verdict: verdict.verdict,
    blockReason: verdict.blockReason,
    status: 'rencana',
    timeMachineVerdict:
      typeof req.body?.timeMachineVerdict === 'string'
        ? req.body.timeMachineVerdict.slice(0, 200)
        : undefined,
    resultR: null,
    disciplineNote: '',
    updatedAtMs: now,
  };
  const saved = dayTradeJournalStore.add(caller.uid, entry);
  return res.json({
    ...dayTradeJournalResponse(caller.uid),
    ok: true,
    created: saved.created,
    entry: saved.entry,
    verdict: verdict.verdict,
    checks: verdict.checks,
    blockReason: verdict.blockReason,
  });
});

app.patch('/api/daytrade/plans/:id', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const status = String(req.body?.status || '');
  const updated = dayTradeJournalStore.update(caller.uid, String(req.params.id), {
    status:
      status === 'lewati' || status === 'selesai' || status === 'rencana'
        ? (status as DayTradeJournalEntry['status'])
        : undefined,
    resultR:
      req.body?.resultR === null
        ? null
        : req.body?.resultR === undefined
          ? undefined
          : clampNumber(req.body.resultR, -5, 10, 0),
    disciplineNote:
      req.body?.disciplineNote === undefined
        ? undefined
        : String(req.body.disciplineNote).slice(0, 280),
  });
  if (!updated) return res.status(404).json({ ok: false, error: 'Rencana tidak ditemukan.' });
  return res.json({ ...dayTradeJournalResponse(caller.uid), ok: true, entry: updated });
});

app.delete('/api/daytrade/plans/:id', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const removed = dayTradeJournalStore.remove(caller.uid, String(req.params.id));
  if (!removed.ok) {
    return removed.reason === 'not_found'
      ? res.status(404).json({ ok: false, error: 'Rencana tidak ditemukan.' })
      : res.status(403).json({
          ok: false,
          error:
            'Rencana PASS yang tersimpan/diambil dan rencana selesai tidak bisa dihapus, demi integritas jurnal. Hanya rencana dilewati atau BLOCK yang bisa dihapus.',
        });
  }
  return res.json({ ...dayTradeJournalResponse(caller.uid), ok: true, deleted: removed.entry });
});

// Time Machine Advanced & Pro: gating server-side (AI Scanner tetap Pro).
app.post('/api/daytrade/timemachine', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const planId = await verifiedPlanForCaller(caller);
  if (!dayTradePremiumAllowedForPlan(planId)) {
    return res
      .status(403)
      .json({ ok: false, error: 'Mira Time Machine untuk paket Advanced & Pro. Upgrade ke Advanced untuk membuka.' });
  }
  const plan = normalizeDayTradePlan(req.body?.plan);
  if (!plan) return res.status(400).json({ ok: false, error: 'Data rencana tidak valid.' });
  const seed = Math.floor(clampNumber(req.body?.seed, 1, 999999, 19));
  const spreadUsd = clampNumber(req.body?.spreadUsd, 0, 1000, dayTradeSymbolSpec(plan.symbol).point * 30);

  const brokerSession = brokerSessionForUid(caller.uid);
  if (!brokerSession) {
    return res.status(503).json({
      ok: false,
      code: 'broker_candle_unavailable',
      error: BROKER_CANDLE_UNAVAILABLE,
      candleCoverage: dayTradeStoreFor(plan.symbol).coverage(),
    });
  }
  await backfillDayTradeCandles(plan.symbol || 'XAUUSD', brokerSession);
  const coverage = dayTradeStoreFor(plan.symbol).coverage();
  const cacheKey = `${dayTradePlanFingerprint(plan, seed, Date.now())}|${coverage.candles}|${spreadUsd}`;
  const cached = dayTradeTimeMachineCache.get(cacheKey);
  if (cached && Date.now() - cached.at < 10 * 60_000) {
    return res.json(cached.payload);
  }
  const result = runTimeMachine({
    candles: dayTradeStoreFor(plan.symbol).all(),
    plan,
    seed,
    replays: 10000,
    spreadUsd,
    nowMs: Date.now(),
  });
  if ('error' in result) {
    return res.status(503).json({ ok: false, error: result.error, candleCoverage: coverage });
  }
  const payload = {
    ok: true,
    result,
    candleCoverage: coverage,
    sourceLabel:
      `Candle M5 ${plan.symbol || 'XAUUSD'} dari broker Exness via TickerAll, disimpan di server.`,
    disclaimer:
      'Simulasi dari data historis, bukan prediksi dan bukan saran investasi. Berita besar bisa mengubah segalanya.',
    serverTime: Date.now(),
  };
  dayTradeTimeMachineCache.set(cacheKey, { at: Date.now(), payload });
  return res.json(payload);
});

// Mira Analisis Live Sprint 3: rencana otomatis digambar bertahap.
// Semua paket; engine terukur di server dari candle broker Exness via
// TickerAll akun pengguna, TIDAK memakai fallback feed umum/simulasi.
// Tanpa order.
app.post('/api/daytrade/analyze', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const symbolRaw = String(req.body?.symbol || 'XAUUSD').toUpperCase();
  if (!isDayTradeSymbol(symbolRaw)) {
    return res.status(400).json({ ok: false, error: 'Pair tidak didukung DayTrade.' });
  }
  const symbol = symbolRaw;
  const session = dayTradeSymbolSpec(symbol).allDay
    ? 'ALL_DAY'
    : String(req.body?.session || '').toUpperCase();
  if (session !== 'LONDON' && session !== 'NEW_YORK' && session !== 'ALL_DAY') {
    return res.status(400).json({ ok: false, error: 'Sesi tidak valid.' });
  }
  const spreadPoints =
    req.body?.spreadPoints === null || req.body?.spreadPoints === undefined
      ? null
      : Math.floor(clampNumber(req.body.spreadPoints, 0, 100000, 0));

  // Candle segar langsung dari broker Exness akun pengguna via TickerAll,
  // digabung ke store broker pair. Tanpa akun terhubung: tahan jujur.
  const brokerSession = brokerSessionForUid(caller.uid);
  if (!brokerSession) {
    return res.status(503).json({
      ok: false,
      code: 'broker_candle_unavailable',
      error: BROKER_CANDLE_UNAVAILABLE,
      serverTime: Date.now(),
    });
  }
  const store = dayTradeStoreFor(symbol);
  const fresh = await fetchBrokerCandlesForSession(brokerSession, symbol, 'M5', 500);
  if (fresh.length) store.merge(fresh as DayTradeCandle[]);
  else await backfillDayTradeCandles(symbol, brokerSession);
  if (!store.all().length) {
    return res.status(503).json({
      ok: false,
      code: 'broker_candle_unavailable',
      error: BROKER_CANDLE_UNAVAILABLE,
      serverTime: Date.now(),
    });
  }

  const now = Date.now();
  const analysis = analyzeLiveDayTrade({
    candles: store.all(),
    session,
    symbol,
    nowMs: now,
    spreadPoints,
  });
  if (!analysis.ok) {
    return res.status(503).json({ ok: false, error: analysis.error, serverTime: now });
  }
  const closed = store
    .all()
    .filter((c) => (c.time + 300) * 1000 <= now)
    .slice(-240);
  return res.json({
    ok: true,
    analysis,
    candles: closed,
    sourceLabel:
      `Candle M5 ${symbol} dari broker Exness via TickerAll.`,
    disclaimer:
      'Analisis dari aturan terukur atas data historis, bukan prediksi dan bukan saran investasi. Skor pola adalah skor kualitas aturan, bukan peluang menang.',
    serverTime: now,
  });
});

// ---------------------------------------------------------------------------
// TTS Mira dashboard orbit (31 Des 2026): penjelasan dinamis dibacakan
// suara perempuan Muse eksplisit avocado_v2:MAI_01, bukan suara
// laki-laki default. Klien hanya mengirim teks + token login; secret
// upstream (MIRA_TTS_API_KEY) hanya di env server, tidak pernah ke
// klien. Upstream TTS yang kompatibel diatur operator lewat
// MIRA_TTS_ENDPOINT (https, POST {text, voice, language} -> audio).
// Bila belum dikonfigurasi, endpoint menjawab 503 jujur dan klien
// fallback ke speechSynthesis perangkat suara perempuan berlabel —
// tidak ada suara lain yang disamarkan sebagai MAI_01, dan kuota
// tidak dipotong untuk kegagalan.
//
// Kuota suara per paket (keputusan pengguna 31 Des 2026): Basic 20,
// Advanced 200, Pro 1.000 penjelasan suara per bulan WIB. Satu
// penjelasan = satu urutan bicara utuh (explanationId dari klien),
// bukan per segmen. Audio segmen yang sama di-cache server: cache hit
// tidak dibuat ulang dan tidak memotong kuota, termasuk saat kuota
// habis. Kuota habis -> 429 voice_quota_exhausted; klien tetap
// menggerakkan Mira + menampilkan teks dengan suara cadangan perangkat.
// ---------------------------------------------------------------------------
const miraTtsHits = new Map<string, number[]>();
const miraVoiceQuotaPath = path.join(demoDataDir, 'mira-voice-quota.json');
interface MiraVoiceQuotaStore { usageByUid: Record<string, MiraVoiceUsageRecord> }
function loadMiraVoiceQuotaStore(): MiraVoiceQuotaStore {
  try {
    const parsed = JSON.parse(fs.readFileSync(miraVoiceQuotaPath, 'utf8'));
    return { usageByUid: parsed.usageByUid && typeof parsed.usageByUid === 'object' ? parsed.usageByUid : {} };
  } catch { return { usageByUid: {} }; }
}
const miraVoiceQuotaStore: MiraVoiceQuotaStore = loadMiraVoiceQuotaStore();
function saveMiraVoiceQuotaStore(): void {
  try {
    fs.mkdirSync(demoDataDir, { recursive: true });
    const tmp = `${miraVoiceQuotaPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(miraVoiceQuotaStore), { mode: 0o600 });
    fs.renameSync(tmp, miraVoiceQuotaPath);
  } catch (err) { console.warn('[mira-voice] simpan kuota gagal', String(err).slice(0, 120)); }
}
// Cache audio per hash teks+voice+bahasa; terbatas supaya memori aman.
const miraTtsAudioCache = new Map<string, { audio: Buffer; contentType: string }>();
let miraTtsAudioCacheBytes = 0;
const MIRA_TTS_CACHE_MAX_BYTES = 64 * 1024 * 1024;
function miraTtsCacheKey(text: string, voice: string, language: string): string {
  return createHash('sha256').update(`${voice}\n${language}\n${text}`).digest('hex');
}
function miraTtsCachePut(key: string, audio: Buffer, contentType: string): void {
  if (audio.length > 4 * 1024 * 1024) return;
  const old = miraTtsAudioCache.get(key);
  if (old) miraTtsAudioCacheBytes -= old.audio.length;
  miraTtsAudioCache.set(key, { audio, contentType });
  miraTtsAudioCacheBytes += audio.length;
  while (miraTtsAudioCacheBytes > MIRA_TTS_CACHE_MAX_BYTES && miraTtsAudioCache.size > 1) {
    const firstKey = miraTtsAudioCache.keys().next().value as string;
    const first = miraTtsAudioCache.get(firstKey);
    if (first) miraTtsAudioCacheBytes -= first.audio.length;
    miraTtsAudioCache.delete(firstKey);
  }
}

app.get('/api/mira/voice-quota', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const planId = await verifiedPlanForCaller(caller);
  const state = miraVoiceQuotaState(planId, miraVoiceQuotaStore.usageByUid[caller.uid]);
  return res.json({
    ok: true,
    voice: 'avocado_v2:MAI_01',
    ttsConfigured: String(process.env.MIRA_TTS_ENDPOINT || '').trim().startsWith('https://'),
    ...state,
  });
});

app.post('/api/mira/tts', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const text = String(req.body?.text || '').trim().slice(0, 700);
  if (!text) return res.status(400).json({ ok: false, error: 'Teks kosong.' });
  // Voice dipaksa di server: klien tidak bisa mengganti ke suara lain.
  const voice = 'avocado_v2:MAI_01';
  const language = req.body?.language === 'en' ? 'en' : 'id';
  const explanationId =
    String(req.body?.explanationId || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64) ||
    `single-${createHash('sha256').update(`${caller.uid}:${Date.now()}:${text}`).digest('hex').slice(0, 24)}`;
  const now = Date.now();
  const hits = (miraTtsHits.get(caller.uid) || []).filter((t) => now - t < 60_000);
  if (hits.length >= 90) {
    return res.status(429).json({ ok: false, code: 'tts_rate_limited', error: 'Terlalu banyak permintaan suara. Tunggu sebentar.' });
  }
  hits.push(now);
  miraTtsHits.set(caller.uid, hits);

  const planId = await verifiedPlanForCaller(caller);
  const usage = currentMiraVoiceUsage(miraVoiceQuotaStore.usageByUid[caller.uid], now);
  miraVoiceQuotaStore.usageByUid[caller.uid] = usage;
  const quotaBefore = miraVoiceQuotaState(planId, usage, now);
  const sendAudio = (audio: Buffer, contentType: string, cacheHit: boolean, charged: boolean) => {
    const state = miraVoiceQuotaState(planId, miraVoiceQuotaStore.usageByUid[caller.uid]);
    res.setHeader('Content-Type', contentType);
    res.setHeader('Cache-Control', 'no-store');
    res.setHeader('X-Mira-Voice', voice);
    res.setHeader('X-Mira-Voice-Cache', cacheHit ? 'hit' : 'miss');
    res.setHeader('X-Mira-Voice-Quota-Charged', charged ? '1' : '0');
    res.setHeader('X-Mira-Voice-Quota-Remaining', String(state.remaining));
    res.setHeader('X-Mira-Voice-Quota-Total', String(state.quota));
    return res.send(audio);
  };

  // Cache penjelasan sama: tidak dibuat ulang, tidak potong kuota,
  // tetap dilayani walau kuota bulan ini sudah habis.
  const cacheKey = miraTtsCacheKey(text, voice, language);
  const cached = miraTtsAudioCache.get(cacheKey);
  if (cached) return sendAudio(cached.audio, cached.contentType, true, false);

  const decision = decideMiraVoiceCharge({
    planId,
    record: usage,
    explanationId,
    cacheHit: false,
    nowMs: now,
  });
  if (decision.action === 'exhausted') {
    return res.status(429).json({
      ok: false,
      code: 'voice_quota_exhausted',
      voice,
      error: `Kuota penjelasan suara Mira bulan ini habis (${quotaBefore.used}/${quotaBefore.quota}). Mira tetap bergerak dan teks tampil dengan suara cadangan perangkat.`,
      ...quotaBefore,
    });
  }

  const endpoint = String(process.env.MIRA_TTS_ENDPOINT || '').trim();
  if (!endpoint.startsWith('https://')) {
    return res.status(503).json({
      ok: false,
      code: 'tts_not_configured',
      voice,
      error: 'TTS Mira (avocado_v2:MAI_01) belum terhubung di server.',
      ...quotaBefore,
    });
  }
  try {
    const upstream = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.MIRA_TTS_API_KEY
          ? { Authorization: `Bearer ${process.env.MIRA_TTS_API_KEY}` }
          : {}),
      },
      body: JSON.stringify({ text, voice, language }),
      signal: AbortSignal.timeout(20_000),
    });
    const contentType = upstream.headers.get('content-type') || '';
    if (!upstream.ok || !contentType.startsWith('audio/')) {
      return res.status(502).json({ ok: false, code: 'tts_upstream_failed', voice, error: 'TTS Mira gagal.', ...quotaBefore });
    }
    const audio = Buffer.from(await upstream.arrayBuffer());
    miraTtsCachePut(cacheKey, audio, contentType);
    // Kuota dipotong hanya sesudah audio berhasil dibuat: penjelasan
    // baru potong 1, segmen lanjutan penjelasan sama tidak potong.
    if (decision.action === 'charge') {
      miraVoiceQuotaStore.usageByUid[caller.uid] = applyMiraVoiceCharge(usage, explanationId, now);
    } else {
      miraVoiceQuotaStore.usageByUid[caller.uid] = noteMiraVoiceSegment(usage, explanationId, now);
    }
    saveMiraVoiceQuotaStore();
    return sendAudio(audio, contentType, false, decision.action === 'charge');
  } catch {
    return res.status(502).json({ ok: false, code: 'tts_upstream_failed', voice, error: 'TTS Mira gagal.', ...quotaBefore });
  }
});

// ---------------------------------------------------------------------------
// Mira Scan Pasar (31 Des 2026): sebelum mulai trading, pengguna menekan
// scan dan Mira membaca rezim pasar dari candle M5 asli tertutup
// (ADX/EMA/Bollinger/RSI/ATR/efficiency ratio) lalu merekomendasikan
// kategori EA yang cocok/dihindari. Bukan sinyal buy/sell, bukan janji
// profit, tidak ada eksekusi order. Semua paket.
// ---------------------------------------------------------------------------
// Scan Pasar bersama: endpoint pengguna + Mira Autopilot memakai jalur
// yang sama persis (candle broker Exness akun pengguna didahulukan).
// Cache hasil Scan Pasar per pengguna+pair selama masa berlaku scan
// (1 jam): hasil scan manual pengguna bisa dipakai autopilot untuk
// pair yang sama (dan sebaliknya) tanpa scan ulang ke broker.
// Engine saja, tanpa Astra/kuota.
const marketScanResultCache = new Map<
  string,
  { scan: ReturnType<typeof scanMarketMultiTimeframe>; sourceLabel: string; brokerSymbol: string }
>();

async function runMarketScanForUid(
  uid: string,
  symbolRaw: string,
  prefer: 'demo' | 'any' = 'any',
  opts: { forceFresh?: boolean } = {}
): Promise<
  | { scan: ReturnType<typeof scanMarketMultiTimeframe>; sourceLabel: string; brokerSymbol: string }
  | { error: string }
> {
  const normalized = normalizeMarketScanSymbols(symbolRaw)[0];
  if (!normalized) {
    return {
      error: isDisabledCryptoSymbol(symbolRaw)
        ? `Pair ${symbolRaw} ${DISABLED_CRYPTO_REASON_ID}; Scan Pasar ditolak.`
        : 'Pair tidak didukung Scan Pasar.',
    };
  }
  symbolRaw = normalized;
  const cacheKey = `${uid}|${symbolRaw}`;
  const cachedScan = marketScanResultCache.get(cacheKey);
  if (
    !opts.forceFresh &&
    cachedScan && cachedScan.scan.ok &&
    (cachedScan.scan as { validUntilMs?: number }).validUntilMs &&
    Date.now() < ((cachedScan.scan as { validUntilMs?: number }).validUntilMs as number)
  ) {
    return cachedScan;
  }
  // Wajib candle broker Exness via TickerAll dari akun terhubung pengguna.
  // Tidak terhubung / candle tidak cukup = tahan jujur, tanpa fallback
  // feed umum dan tanpa data karangan. Autopilot memakai prefer 'demo'
  // dan tidak memanggil Astra bila scan ini gagal (kuota tidak terbakar).
  const brokerSession = brokerSessionForUid(uid, prefer);
  if (!brokerSession) {
    return { error: BROKER_CANDLE_UNAVAILABLE };
  }
  const fetchForBrokerSymbol = async (brokerSymbol: string) => {
    const [h1, m15, m5, bquote] = await Promise.all([
      fetchTickerAllBrokerCandles(brokerSession, brokerSymbol, 'H1', 300).catch(() => []),
      fetchTickerAllBrokerCandles(brokerSession, brokerSymbol, 'M15', 400).catch(() => []),
      fetchTickerAllBrokerCandles(brokerSession, brokerSymbol, 'M5', 500).catch(() => []),
      fetchTickerAllBrokerQuote(brokerSession, symbolRaw, brokerSymbol, null).catch(() => null),
    ]);
    let bm5 = m5;
    // Backfill M5 dari candle M1 broker asli yang sama bila M5 kurang
    // dari kebutuhan indikator 220 (SOLUSD 166/220, 2 Jan 2027).
    if (bm5.length < 220) {
      const m1 = await fetchTickerAllBrokerCandles(brokerSession, brokerSymbol, 'M1', 1500).catch(() => []);
      if (m1.length) bm5 = mergeBrokerCandles(bm5, aggregateCandlesByBucket(m1, 300));
    }
    return { bh1: h1, bm15: m15, bm5, bquote };
  };
  const derive = (raw: Awaited<ReturnType<typeof fetchForBrokerSymbol>>) => {
    const m5Candles = raw.bm5.length ? raw.bm5 : null;
    const m15Candles = raw.bm15.length >= 220 ? raw.bm15 : m5Candles ? aggregateCandlesByBucket(m5Candles, 900) : null;
    const h1Candles = raw.bh1.length >= 220 ? raw.bh1 : m5Candles ? aggregateCandlesByBucket(m5Candles, 3600) : m15Candles ? aggregateCandlesByBucket(m15Candles, 3600) : null;
    const enough = Boolean(
      h1Candles && m15Candles && m5Candles &&
      h1Candles.length >= 60 && m15Candles.length >= 60 && m5Candles.length >= 220
    );
    return { h1Candles, m15Candles, m5Candles, enough };
  };
  let brokerSymbol = '';
  let derived: ReturnType<typeof derive> | null = null;
  let brokerQuoteFresh = false;
  try {
    const resolved = await resolveTickerAllBrokerSymbol(brokerSession, symbolRaw);
    // Simbol ter-resolve dulu; bila candle-nya tidak cukup (DOGE masih
    // kurang sesudah resolver USDT, 2 Jan 2027), coba varian broker
    // berikutnya apa adanya (USDTm -> USDT -> USDm -> USD untuk
    // crypto) dan pakai yang pertama cukup, atau yang M5-nya terbanyak
    // untuk alasan kekurangan yang jujur. Tanpa candle karangan.
    const candidates = [...new Set([resolved, ...brokerSymbolCandidates(symbolRaw)])];
    let bestM5 = -1;
    for (const candidate of candidates) {
      const raw = await fetchForBrokerSymbol(candidate);
      const d = derive(raw);
      const lastBrokerM5 = raw.bm5[raw.bm5.length - 1];
      const fresh = Boolean(
        raw.bquote && lastBrokerM5 && Date.now() - (lastBrokerM5.time + 300) * 1000 <= 20 * 60_000
      );
      if (d.enough) {
        brokerSymbol = candidate;
        derived = d;
        brokerQuoteFresh = fresh;
        break;
      }
      if ((d.m5Candles?.length || 0) > bestM5) {
        bestM5 = d.m5Candles?.length || 0;
        brokerSymbol = candidate;
        derived = d;
        brokerQuoteFresh = fresh;
      }
      // Varian pertama sudah memberi candle sebagian: varian lain
      // simbol yang sama di broker yang sama, tidak perlu dicoba
      // semuanya kecuali candle benar-benar kosong/kurang jauh.
      if (bestM5 >= 220) break;
    }
  } catch {
    return { error: BROKER_CANDLE_UNAVAILABLE };
  }
  const { h1Candles, m15Candles, m5Candles, enough } = derived || {
    h1Candles: null, m15Candles: null, m5Candles: null, enough: false,
  };
  if (!enough || !h1Candles || !m15Candles || !m5Candles) {
    // Alasan jujur berangka per pair (bukan pesan generik), termasuk
    // simbol yang memang tidak ada di daftar broker akun ini.
    const known = brokerSession.resolvedSymbols?.has(
      String(symbolRaw).toUpperCase().replace(/[^A-Z0-9]/g, '')
    );
    if (brokerSession.symbolsLoaded && known === false) {
      return {
        error: `Simbol ${marketScanPairLabel(symbolRaw)} tidak tersedia di akun broker ini (tidak ada di daftar simbol Exness akun terhubung); pair ini dilewati.`,
      };
    }
    return {
      error:
        brokerCandleShortageText(marketScanPairLabel(symbolRaw), {
          h1: h1Candles?.length || 0,
          m15: m15Candles?.length || 0,
          m5: m5Candles?.length || 0,
        }) + (brokerSymbol ? ` Simbol broker yang dicoba terakhir: ${brokerSymbol}.` : ''),
    };
  }
  const now = Date.now();
  const scan = scanMarketMultiTimeframe(symbolRaw, { H1: h1Candles, M15: m15Candles, M5: m5Candles }, now, { dataSource: 'broker Exness via TickerAll', brokerQuoteFresh });
  if (!scan.ok) return { error: scan.error };
  const out = {
    scan,
    brokerSymbol,
    sourceLabel: `Candle H1/M15/M5 ${marketScanPairLabel(symbolRaw)} (${brokerSymbol}) dari broker Exness via TickerAll, candle tertutup terakhir saja.`,
  };
  marketScanResultCache.set(cacheKey, out);
  return out;
}

app.post('/api/market/scan', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const disclaimer =
    'Scan Pasar membaca kondisi pasar saat ini dari indikator terukur. Ini bukan sinyal buy/sell, bukan prediksi, dan bukan janji profit. Skor keyakinan adalah kesepakatan indikator, bukan peluang menang.';
  // Scan banyak (2 Jan 2027): symbols[] centang pengguna / Scan Semua
  // 11 pair. Engine saja, tanpa Astra/kuota. Hasil per pair jujur:
  // yang gagal candle/pasar tutup dilewati beralasan, bukan menggagalkan
  // semuanya. Bentuk lama {symbol} tetap didukung persis.
  if (Array.isArray(req.body?.symbols)) {
    const symbols = normalizeMarketScanSymbols(req.body.symbols);
    if (!symbols.length) {
      const disabled = (req.body.symbols as unknown[]).find((s) => isDisabledCryptoSymbol(s));
      return res.status(400).json({
        ok: false,
        error: disabled
          ? `Pair ${String(disabled)} ${DISABLED_CRYPTO_REASON_ID}; Scan Pasar ditolak.`
          : 'Pilih minimal satu pair Scan Pasar.',
      });
    }
    const results: Array<Record<string, unknown>> = [];
    // Concurrency terbatas supaya TickerAll tidak dihantam 11 pair sekaligus.
    let cursor = 0;
    const worker = async () => {
      while (cursor < symbols.length) {
        const symbol = symbols[cursor++];
        const result = await runMarketScanForUid(caller.uid, symbol);
        if ('error' in result) {
          results.push({ symbol, label: marketScanPairLabel(symbol), ok: false, error: result.error });
        } else {
          const scan = result.scan as typeof result.scan & {
            regime?: string; marketClosed?: boolean; validUntilMs?: number;
            confidenceScore?: number;
            suitableCategories?: Array<{ category: string }>;
          };
          results.push({
            symbol,
            label: marketScanPairLabel(symbol),
            ok: true,
            scan: result.scan,
            sourceLabel: result.sourceLabel,
            brokerSymbol: result.brokerSymbol,
            regime: scan.regime || null,
            marketClosed: Boolean(scan.marketClosed),
            confidenceScore: scan.confidenceScore ?? null,
            suitableCategories: scan.suitableCategories || [],
            validUntilMs: scan.validUntilMs || null,
          });
        }
      }
    };
    await Promise.all([worker(), worker(), worker()]);
    results.sort(
      (a, b) => symbols.indexOf(a.symbol as never) - symbols.indexOf(b.symbol as never)
    );
    const bestSymbol = pickBestMarketScanPair(
      results as unknown as Array<Parameters<typeof pickBestMarketScanPair>[0][number]>
    );
    for (const r of results) r.best = r.symbol === bestSymbol;
    const validUntilMs = results
      .map((r) => Number(r.validUntilMs || 0))
      .filter((n) => n > 0)
      .sort((a, b) => a - b)[0] || null;
    return res.json({
      ok: true,
      results,
      bestSymbol,
      validUntilMs,
      disclaimer,
      serverTime: Date.now(),
    });
  }
  const symbolRaw = normalizeMarketScanSymbols(req.body?.symbol || 'XAUUSD')[0];
  if (!symbolRaw) {
    return res.status(400).json({
      ok: false,
      error: isDisabledCryptoSymbol(req.body?.symbol)
        ? `Pair ${String(req.body.symbol)} ${DISABLED_CRYPTO_REASON_ID}; Scan Pasar ditolak.`
        : 'Pair tidak didukung Scan Pasar.',
    });
  }
  const result = await runMarketScanForUid(caller.uid, symbolRaw);
  if ('error' in result) {
    return res.status(503).json({ ok: false, error: result.error, serverTime: Date.now() });
  }
  return res.json({
    ok: true,
    scan: result.scan,
    sourceLabel: result.sourceLabel,
    brokerSymbol: result.brokerSymbol,
    disclaimer,
    serverTime: Date.now(),
  });
});

// ---------------------------------------------------------------------------
// Mira DayTrade Live (segmen LIVE trading MiraLive, 30 Des 2026): scan
// enam pair, tampilkan satu kandidat terbaik, simpan/lewati ke jurnal
// akun demo superadmin. Auth token sama dengan live-feed
// (X-MiraLive-Token = env MIRALIVE_FEED_TOKEN, uid env MIRALIVE_DEMO_UID),
// diproksi worker Cloudflare MiraLive supaya token tidak ada di halaman
// publik. TIDAK ada eksekusi order dari endpoint ini.
// ---------------------------------------------------------------------------
const miraliveDayTradeScanCache = new Map<string, { at: number; payload: unknown }>();

function miraliveSessionStartMs(session: 'LONDON' | 'NEW_YORK', nowMs: number): number {
  const w = DAYTRADE_SESSION_WINDOWS[session];
  const dateKey = zonedDayAndMinutes(w.timeZone, nowMs).dateKey;
  const [y, m, d] = dateKey.split('-').map(Number);
  const targetWallUtc = Date.UTC(y, m - 1, d, 0, w.startMinute);
  let guess = targetWallUtc;
  for (let i = 0; i < 3; i++) {
    const z = zonedDayAndMinutes(w.timeZone, guess);
    const [zy, zm, zd] = z.dateKey.split('-').map(Number);
    const diff = targetWallUtc - Date.UTC(zy, zm - 1, zd, 0, z.minutes);
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

function miraliveJournalState(uid: string, session: 'LONDON' | 'NEW_YORK', nowMs: number) {
  const entries = dayTradeJournalStore.list(uid);
  const dayKey = jakartaDayKey(nowMs);
  const sessionStart = miraliveSessionStartMs(session, nowMs);
  const sessionPlan =
    entries
      .filter(
        (e) =>
          e.dayKey === dayKey &&
          countsTowardDayTradeLimits(e) &&
          (e.session === session || (e.session === 'ALL_DAY' && e.createdAtMs >= sessionStart))
      )
      .sort((a, b) => b.createdAtMs - a.createdAtMs)[0] || null;
  const savedToday = entries.filter((e) => e.dayKey === dayKey && countsTowardDayTradeLimits(e));
  return {
    plansToday: dayTradeLimitEntriesToday(entries, dayKey).length,
    sessionPlan,
    savedPairs: [...new Set(savedToday.map((e) => e.symbol || 'XAUUSD'))],
    savedPlans: savedToday.map((e) => ({
      symbol: e.symbol || 'XAUUSD', side: e.side, setup: e.setup, session: e.session,
      entry: e.entry, stopLoss: e.stopLoss, takeProfit: e.takeProfit,
      status: e.status, createdAtMs: e.createdAtMs,
    })),
  };
}

async function miraliveRiskVerdict(uid: string, plan: DayTradePlanInput, nowMs: number) {
  const dayKey = jakartaDayKey(nowMs);
  const entries = dayTradeJournalStore.list(uid);
  const passToday = dayTradeLimitEntriesToday(entries, dayKey);
  const demoState = demoEngine.getState(uid);
  const equityUsd = clampNumber((demoState as any)?.equity ?? demoState?.balance, 10, 1_000_000, 10000);
  const riskPct = 0.5;
  const demoRisk = openRiskFromPositions(demoState?.openPositions || []);
  const demoDailyLoss = (demoState?.closedTrades || [])
    .filter((t) => jakartaDayKey(t.closedAt || t.openedAt || 0) === dayKey && t.pnl < 0)
    .reduce((sum, t) => sum + Math.abs(t.pnl), 0);
  const journalDailyLoss = entries
    .filter((e) => e.dayKey === dayKey && e.status === 'selesai' && (e.resultR ?? 0) < 0)
    .reduce((sum, e) => sum + Math.abs(e.resultR as number) * e.maxLossUsd, 0);
  let newsInMinutes: number | null = null;
  try {
    const events = await buildServerNewsEvents(nowMs);
    const currencies = dayTradeSymbolSpec(plan.symbol).currencies;
    const high = events
      .filter(
        (ev) =>
          (ev.impact === 'HIGH' || ev.impact === 'NO_TRADE_WINDOW') &&
          (!ev.currency || currencies.includes(String(ev.currency).toUpperCase()))
      )
      .map((ev) => Math.round((ev.timestamp - nowMs) / 60_000))
      .sort((a, b) => Math.abs(a) - Math.abs(b));
    newsInMinutes = high.length ? high[0] : null;
  } catch {
    newsInMinutes = null;
  }
  const verdict = evaluateDayTradeRisk(plan, {
    equityUsd,
    riskPct,
    plansToday: passToday.length,
    planSidesToday: passToday
      .filter((e) => (e.symbol || 'XAUUSD') === (plan.symbol || 'XAUUSD'))
      .map((e) => e.side),
    dailyLossUsd: Math.round((demoDailyLoss + journalDailyLoss) * 100) / 100,
    dailyLossLimitUsd: equityUsd * 0.03,
    openRiskUsd: demoRisk.openRiskUsd,
    openPositionsWithoutSl: demoRisk.withoutSl,
    accountRiskLimitPct: 3,
    nowMs,
    sessionOpen: isDayTradeSessionOpen(plan.session, nowMs),
    spreadPoints: null,
    newsInMinutes,
  });
  return { verdict, equityUsd, riskPct };
}

async function miraliveCreatePlan(
  uid: string,
  plan: DayTradePlanInput,
  clientId: string,
  timeMachineVerdict: string | undefined,
  skip: boolean
) {
  const now = Date.now();
  const { verdict, equityUsd, riskPct } = await miraliveRiskVerdict(uid, plan, now);
  const entry: DayTradeJournalEntry = {
    id: randomUUID(),
    clientId,
    createdAtMs: now,
    dayKey: jakartaDayKey(now),
    symbol: plan.symbol || 'XAUUSD',
    side: plan.side,
    setup: plan.setup,
    session: plan.session,
    entry: plan.entry,
    stopLoss: plan.stopLoss,
    takeProfit: plan.takeProfit,
    flatByMs: plan.flatByMs,
    reason: plan.reason || '',
    equityUsd,
    accountKind: 'demo',
    riskPct,
    lot: verdict.lot.lot,
    maxLossUsd: verdict.lot.maxLossUsd,
    rewardRisk: verdict.rewardRisk,
    verdict: verdict.verdict,
    blockReason: verdict.blockReason,
    status: 'rencana',
    timeMachineVerdict: timeMachineVerdict?.slice(0, 200),
    resultR: null,
    disciplineNote: 'Segmen Mira DayTrade Live (akun demo).',
    updatedAtMs: now,
  };
  const saved = dayTradeJournalStore.add(uid, entry);
  let finalEntry = saved.entry;
  if (skip && finalEntry.status !== 'lewati') {
    finalEntry = dayTradeJournalStore.update(uid, finalEntry.id, { status: 'lewati' }) || finalEntry;
  }
  return { saved, entry: finalEntry, verdict };
}

app.post('/api/miralive/daytrade', async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  // UID jurnal: env MIRALIVE_DEMO_UID, fallback UID superadmin yang sudah
  // teridentifikasi server dari login admin (scanner channel store).
  const uid =
    (process.env.MIRALIVE_DEMO_UID || '').trim() || scannerChannelStore.state.adminUid || '';
  const auth = checkLiveFeedToken(req.header('x-miralive-token'), process.env.MIRALIVE_FEED_TOKEN);
  if (auth === 'disabled' || !uid) {
    return res.status(503).json({ ok: false, error: 'daytrade live belum dikonfigurasi' });
  }
  if (auth !== 'ok') return res.status(401).json({ ok: false, error: 'Tidak berwenang.' });
  const action = String(req.body?.action || '');
  const sessionRaw = String(req.body?.session || 'LONDON').toUpperCase();
  if (sessionRaw !== 'LONDON' && sessionRaw !== 'NEW_YORK') {
    return res.status(400).json({ ok: false, error: 'Sesi tidak valid.' });
  }
  const session = sessionRaw as 'LONDON' | 'NEW_YORK';
  const now = Date.now();

  if (action === 'status') {
    const journal = miraliveJournalState(uid, session, now);
    let price: number | null = null;
    if (journal.sessionPlan) {
      const candles = dayTradeStoreFor(journal.sessionPlan.symbol).all();
      price = candles.length ? candles[candles.length - 1].close : null;
    }
    return res.json({ ok: true, serverTime: now, journal, price });
  }

  if (action === 'save' || action === 'skip') {
    const plan = normalizeDayTradePlan(req.body?.plan);
    if (!plan) return res.status(400).json({ ok: false, error: 'Data rencana tidak valid.' });
    const clientId = String(req.body?.clientId || '').slice(0, 80);
    if (!clientId) return res.status(400).json({ ok: false, error: 'clientId wajib ada.' });
    const { saved, entry, verdict } = await miraliveCreatePlan(
      uid,
      plan,
      clientId,
      typeof req.body?.timeMachineVerdict === 'string' ? req.body.timeMachineVerdict : undefined,
      action === 'skip'
    );
    return res.json({
      ok: true,
      created: saved.created,
      entry,
      verdict: verdict.verdict,
      checks: verdict.checks,
      blockReason: verdict.blockReason,
      journal: miraliveJournalState(uid, session, Date.now()),
      serverTime: Date.now(),
    });
  }

  if (action !== 'scan') return res.status(400).json({ ok: false, error: 'Action tidak dikenal.' });

  const preferredRaw = String(req.body?.symbol || 'XAUUSD').toUpperCase();
  const preferred: DayTradeSymbol = isDayTradeSymbol(preferredRaw) ? preferredRaw : 'XAUUSD';
  const cacheKey = `${session}:${preferred}`;
  const cached = miraliveDayTradeScanCache.get(cacheKey);
  if (cached && now - cached.at < 45_000) return res.json(cached.payload);

  const results = await Promise.all(
    DAYTRADE_SYMBOLS.filter((spec) => spec.symbol === preferred).map(async (spec) => {
      try {
        const store = dayTradeStoreFor(spec.symbol);
        const liveSession = (await resolveMiraLiveRealSession().catch(() => null)) || brokerSessionForUid(uid);
        if (!liveSession) {
          return { symbol: spec.symbol, ok: false as const, error: BROKER_CANDLE_UNAVAILABLE };
        }
        const fresh = await fetchBrokerCandlesForSession(liveSession, spec.symbol, 'M5', 500);
        if (fresh.length) store.merge(fresh as DayTradeCandle[]);
        else await backfillDayTradeCandles(spec.symbol, liveSession);
        const analysis = analyzeLiveDayTrade({
          candles: store.all(),
          session: (spec.allDay ? 'ALL_DAY' : session) as DayTradeSession,
          symbol: spec.symbol,
          nowMs: Date.now(),
          spreadPoints: null,
        });
        if (!analysis.ok) return { symbol: spec.symbol, ok: false as const, error: analysis.error };
        return { symbol: spec.symbol, ok: true as const, analysis };
      } catch (err) {
        return {
          symbol: spec.symbol,
          ok: false as const,
          error: err instanceof Error ? err.message : 'analisis gagal',
        };
      }
    })
  );
  const scan = results.map((r) =>
    r.ok
      ? {
          symbol: r.symbol,
          ok: true,
          side: r.analysis.sync.side,
          setup: r.analysis.sync.setup,
          score: r.analysis.pattern?.score ?? null,
          confluence: r.analysis.confluence.score,
          held: r.analysis.sync.held,
          hasPlan: Boolean(r.analysis.plan),
        }
      : { symbol: r.symbol, ok: false, error: r.error, side: null, setup: null, score: null, confluence: null, held: false, hasPlan: false }
  );
  const okResults = results.filter((r): r is Extract<typeof r, { ok: true }> => r.ok);
  if (!okResults.length) {
    return res.status(503).json({ ok: false, error: 'Data semua pair belum tersedia.', scan, serverTime: now });
  }
  const rank = (r: (typeof okResults)[number]) =>
    (r.analysis.pattern?.score ?? 0) + r.analysis.confluence.score;
  const withPlan = okResults.filter((r) => r.analysis.plan).sort((a, b) => rank(b) - rank(a));
  const chosen =
    withPlan[0] ||
    okResults.find((r) => r.symbol === preferred) ||
    [...okResults].sort((a, b) => rank(b) - rank(a))[0];
  const analysis = chosen.analysis;
  const plan = analysis.plan || analysis.sync.preview;
  let risk: unknown = null;
  let timeMachine: unknown = null;
  let timeMachineError: string | undefined;
  if (plan) {
    const { verdict, equityUsd, riskPct } = await miraliveRiskVerdict(uid, plan, Date.now());
    risk = {
      verdict: verdict.verdict,
      lot: verdict.lot.lot,
      maxLossUsd: verdict.lot.maxLossUsd,
      actualRiskUsd: verdict.lot.actualRiskUsd,
      rewardRisk: verdict.rewardRisk,
      checks: verdict.checks,
      blockReason: verdict.blockReason,
      equityUsd,
      riskPct,
    };
    if (analysis.plan && verdict.verdict === 'PASS') {
      try {
        await backfillDayTradeCandles(
          chosen.symbol,
          (await resolveMiraLiveRealSession().catch(() => null)) || brokerSessionForUid(uid)
        );
        const tm = runTimeMachine({
          candles: dayTradeStoreFor(chosen.symbol).all(),
          plan: analysis.plan,
          seed: 19,
          replays: 10000,
          spreadUsd: dayTradeSymbolSpec(chosen.symbol).point * 30,
          nowMs: Date.now(),
        });
        if ('error' in tm) timeMachineError = tm.error;
        else
          timeMachine = {
            result: tm,
            sourceLabel: `Candle M5 ${chosen.symbol} dari broker Exness via TickerAll, disimpan di server.`,
          };
      } catch (err) {
        timeMachineError = err instanceof Error ? err.message : 'Time Machine gagal';
      }
    }
  }
  const payload = {
    ok: true,
    serverTime: Date.now(),
    session,
    sessionOpen: isDayTradeSessionOpen(session, Date.now()),
    chosenSymbol: chosen.symbol,
    analysis,
    risk,
    timeMachine,
    timeMachineError,
    scan,
    journal: miraliveJournalState(uid, session, Date.now()),
    sourceLabel: `Candle M5 ${chosen.symbol} dari broker Exness via TickerAll.`,
    disclaimer:
      'Analisis dari aturan terukur atas data historis, bukan prediksi dan bukan saran investasi. Skor pola adalah skor kualitas aturan, bukan peluang menang.',
  };
  miraliveDayTradeScanCache.set(cacheKey, { at: Date.now(), payload });
  return res.json(payload);
});

// ---------------------------------------------------------------------------
// Mira DayTrade: eksekusi semi-otomatis demo/real Advanced & Pro +
// snapshot WA. Satu rencana satu approval manusia (dialog konfirmasi
// di UI, default Demo; Real berlabel merah + centang persetujuan
// risiko). Server memeriksa ulang semuanya: paket, rencana PASS milik
// pemanggil, risk gate, harga segar, akun tujuan sesuai pilihan dan
// terklasifikasi jelas broker. Kunci idempoten sebelum order.
// ---------------------------------------------------------------------------

type TickerAllSession = Extract<ExnessSession, { method: 'tickerall' }>;

function findDayTradeBrokerSession(
  uid: string,
  target: 'demo' | 'real' = 'demo'
): TickerAllSession | null {
  const mine = Array.from(exnessSessions.values()).filter(
    (s): s is TickerAllSession => s.method === 'tickerall' && s.uid === uid
  );
  const wanted = target === 'real' ? 'REAL' : 'TRIAL';
  // Sesi sesuai target didahulukan; bila hanya jenis lain yang
  // terhubung, sesi itu dikembalikan supaya pagar menolak jujur.
  return mine.find((s) => s.accountType === wanted) || mine[0] || null;
}

/**
 * Snapshot WhatsApp eksekusi demo DayTrade: SATU pesan gambar+caption ke
 * grup buatan pelanggan sendiri dari nomor MiraHub pelanggan sendiri,
 * idempoten per rencana, kuota pelanggan terpotong sekali per kiriman
 * sukses. Master WA mati / belum grup = status jujur, tidak dikirim ke
 * mana pun (tidak pernah dari nomor Mira Hub).
 */
function enqueueDayTradeWaNotification(
  uid: string,
  entry: DayTradeJournalEntry
): { status: 'QUEUED' | 'SKIPPED_PREF' | 'SKIPPED_NO_GROUP' | 'FAILED'; error?: string } {
  const record = waStore.get(uid);
  if (!record?.enabled || !sanitizeWaPrefs(record.prefs).daytrade) {
    return { status: 'SKIPPED_PREF' };
  }
  if (!isValidWaGroupId(record.groupId) || !record.mirahub?.credentialsEnc) {
    recordWaSendOutcome(
      uid,
      record,
      'no_group',
      'Grup WhatsApp tujuan belum dipilih / MiraHub belum terhubung. Snapshot DayTrade tidak dikirim.'
    );
    return {
      status: 'SKIPPED_NO_GROUP',
      error: 'Grup WhatsApp belum dipilih atau MiraHub belum terhubung.',
    };
  }
  const dedupeKey = `daytrade-${entry.id}`;
  if (!shouldNotifyWa(record, 'daytrade', dedupeKey, 24 * 60 * 60_000)) {
    const already = Boolean(record.lastEventKeys?.[dedupeKey]);
    return already
      ? { status: 'QUEUED' }
      : { status: 'FAILED', error: 'Batas notifikasi WhatsApp per jam tercapai.' };
  }
  let imageDataUrl: string;
  try {
    imageDataUrl = dayTradeSnapshotDataUrl({
      side: entry.side,
      setupLabel: dayTradeSetupLabel(entry),
      sessionLabel: entry.session === 'ALL_DAY' ? '24 jam' : entry.session === 'LONDON' ? 'London' : 'New York',
      symbol: entry.symbol || 'XAUUSD',
      entry: entry.entry,
      stopLoss: entry.stopLoss,
      takeProfit: entry.takeProfit,
      lot: entry.lot,
      maxLossUsd: entry.maxLossUsd,
      fillPrice: entry.execution?.fillPrice,
      accountKind: entry.execution?.accountKind || 'demo',
      candles: dayTradeStoreFor(entry.symbol).all().slice(-80),
    });
  } catch (err) {
    const message = `Snapshot DayTrade gagal dibuat: ${err instanceof Error ? err.message : String(err)}`;
    recordWaSendOutcome(uid, record, 'daytrade_snapshot_failed', message);
    return { status: 'FAILED', error: message };
  }
  record.lastEventKeys = { ...(record.lastEventKeys || {}), [dedupeKey]: Date.now() };
  waStore.set(uid, record);
  waQueue.enqueueImage({
    uid,
    type: 'daytrade',
    lines: [],
    firstAtMs: Date.now(),
    attempts: 0,
    idempotencyKey: waIdempotencyKey(uid, 'daytrade', dedupeKey),
    imageDataUrl,
    caption: formatDayTradeWaCaption(entry),
    imageKey: dedupeKey,
    onScannerResult: (result) => {
      dayTradeJournalStore.updateExecution(uid, entry.id, {
        waStatus: result.ok ? 'SENT' : 'FAILED',
        waError: result.ok ? undefined : result.message,
      });
    },
  });
  return { status: 'QUEUED' };
}

app.post('/api/daytrade/plans/:id/execute', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const planId = String(req.params.id);
  const entry = dayTradeJournalStore.get(caller.uid, planId);
  if (!entry) return res.status(404).json({ ok: false, error: 'Rencana tidak ditemukan.' });

  const now = Date.now();
  const planIdTier = await verifiedPlanForCaller(caller);
  const target: 'demo' | 'real' = req.body?.target === 'real' ? 'real' : 'demo';
  const riskConsent = req.body?.riskConsent === true;
  const session = findDayTradeBrokerSession(caller.uid, target);

  // Keadaan akun + harga broker segar dari sesi pengguna sendiri.
  let isDemo: boolean | null = null;
  let currentPrice: number | null = null;
  let spreadPoints: number | null = null;
  let brokerOpenRisk = { openRiskUsd: 0, withoutSl: 0 };
  const entrySymbol = entry.symbol || 'XAUUSD';
  let resolvedSymbol: string = entrySymbol;
  let brokerSpec: BrokerSymbolSpec | null = null;
  let brokerQuote: BrokerQuote | null = null;
  if (session) {
    const detail = await fetchTickerAllAccountDetail(
      session.tickerAllAccountId,
      session.apiToken,
      8000
    ).catch(() => null);
    isDemo = detail?.isDemo ?? null;
    if (detail) {
      brokerOpenRisk = openRiskFromPositions(
        detail.positions.map((pos) => ({
          symbol: pos.symbol,
          lot: pos.volume,
          entryPrice: pos.openPrice,
          stopLoss: pos.stopLoss,
        }))
      );
    }
    resolvedSymbol = await resolveTickerAllBrokerSymbol(session, entrySymbol);
    brokerSpec = await fetchTickerAllBrokerSpec(session, resolvedSymbol);
    brokerQuote = await fetchTickerAllBrokerQuote(session, entrySymbol, resolvedSymbol, brokerSpec);
    if (brokerQuote && now - brokerQuote.timestamp <= BROKER_PRICE_FRESH_MS) {
      currentPrice = brokerQuote.mid;
      spreadPoints = brokerQuote.spreadPoints;
    }
  }

  // Risk gate dihitung ulang saat eksekusi; rencana ini sendiri tidak
  // dihitung sebagai duplikat/kuota terhadap dirinya.
  const entries = dayTradeJournalStore.list(caller.uid);
  const dayKey = jakartaDayKey(now);
  const passToday = dayTradeLimitEntriesToday(entries, dayKey).filter((e) => e.id !== entry.id);
  const demoState = demoEngine.getState(caller.uid);
  const demoRisk = openRiskFromPositions(demoState?.openPositions || []);
  const demoDailyLoss = (demoState?.closedTrades || [])
    .filter((t) => jakartaDayKey(t.closedAt || t.openedAt || 0) === dayKey && t.pnl < 0)
    .reduce((s, t) => s + Math.abs(t.pnl), 0);
  const journalDailyLoss = entries
    .filter((e) => e.dayKey === dayKey && e.status === 'selesai' && (e.resultR ?? 0) < 0)
    .reduce((s, e) => s + Math.abs(e.resultR as number) * e.maxLossUsd, 0);
  let newsInMinutes: number | null = null;
  try {
    const events = await buildServerNewsEvents(now);
    const currencies = dayTradeSymbolSpec(entry.symbol).currencies;
    const high = events
      .filter((ev) => (ev.impact === 'HIGH' || ev.impact === 'NO_TRADE_WINDOW') && (!ev.currency || currencies.includes(String(ev.currency).toUpperCase())))
      .map((ev) => Math.round((ev.timestamp - now) / 60_000))
      .sort((a, b) => Math.abs(a) - Math.abs(b));
    newsInMinutes = high.length ? high[0] : null;
  } catch {
    newsInMinutes = null;
  }
  const verdict = evaluateDayTradeRisk(
    {
      symbol: entrySymbol,
      side: entry.side,
      setup: entry.setup,
      session: entry.session,
      entry: entry.entry,
      stopLoss: entry.stopLoss,
      takeProfit: entry.takeProfit,
      flatByMs: entry.flatByMs,
      reason: entry.reason,
    },
    {
      equityUsd: entry.equityUsd,
      riskPct: entry.riskPct,
      plansToday: passToday.length,
      planSidesToday: passToday.filter((e) => (e.symbol || 'XAUUSD') === entrySymbol).map((e) => e.side),
      dailyLossUsd: Math.round((demoDailyLoss + journalDailyLoss) * 100) / 100,
      dailyLossLimitUsd: entry.equityUsd * Math.max(3, entry.riskPct) / 100,
      openRiskUsd: Math.round((demoRisk.openRiskUsd + brokerOpenRisk.openRiskUsd) * 100) / 100,
      openPositionsWithoutSl: demoRisk.withoutSl + brokerOpenRisk.withoutSl,
      accountRiskLimitPct: Math.max(3, entry.riskPct),
      accountCurrency: entry.accountCurrency || 'USD',
      usdToAccountRate: entry.usdToAccountRate || 0,
      nowMs: now,
      sessionOpen: isDayTradeSessionOpen(entry.session, now),
      spreadPoints,
      newsInMinutes,
    }
  );

  const result = await executeDayTradeDemoPlan(entry, {
    canExecute: dayTradePremiumAllowedForPlan(planIdTier),
    target,
    riskConsent,
    accountSession: session
      ? { accountType: session.accountType, isDemo, isCent: isCentCurrency(session.currency) }
      : null,
    currentPrice,
    specVerified: Boolean(
      brokerSpec &&
        (entrySymbol === 'XAUUSD'
          ? brokerSpec.digits === 2 || brokerSpec.digits === 3
          : brokerSpec.digits === dayTradeSymbolSpec(entrySymbol).decimals) &&
        (brokerSpec.contractSize == null ||
          brokerSpec.contractSize === dayTradeSymbolSpec(entrySymbol).contractSize)
    ),
    riskVerdict: verdict.verdict,
    riskBlockReason: verdict.blockReason,
    claim: () => {
      const claimed = dayTradeJournalStore.claimExecution(caller.uid, planId, Date.now(), target);
      return claimed.ok
        ? { ok: true, entry: claimed.entry }
        : { ok: false, entry: claimed.entry };
    },
    record: (patch) => dayTradeJournalStore.updateExecution(caller.uid, planId, patch),
    placeOrder: async (plan): Promise<DayTradeOrderOutcome> => {
      if (!session || !brokerQuote) {
        return { kind: 'rejected', error: `Sesi akun ${target} tidak tersedia saat order dikirim.` };
      }
      const adjustedStops = adjustStopsToBrokerMinimum({
        side: plan.side,
        bid: brokerQuote.bid,
        ask: brokerQuote.ask,
        takeProfit: plan.takeProfit,
        stopLoss: plan.stopLoss,
        minStopDistancePrice: brokerSpec?.minStopDistancePrice ?? 0,
        point: brokerSpec?.point ?? 0.01,
        digits: brokerSpec?.digits ?? 2,
      });
      const tradeRes = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/orders`,
        session.apiToken,
        {
          method: 'POST',
          body: JSON.stringify(
            buildTickerAllOrderBody({
              kind: 'market',
              side: plan.side,
              symbol: resolvedSymbol,
              volume: plan.lot,
              takeProfit: adjustedStops.takeProfit,
              stopLoss: adjustedStops.stopLoss,
              comment: 'MiraTrade-DAYTRADE',
            })
          ),
        },
        15000
      );
      const tradeResult = parseTickerAllTradeResult(tradeRes);
      if (!tradeResult.success) {
        if (tradeResult.unconfirmed) {
          const detail = await fetchTickerAllAccountDetail(
            session.tickerAllAccountId,
            session.apiToken,
            8000
          ).catch(() => null);
          const found = detail?.positions.find(
            (pos) =>
              pos.symbol.toUpperCase() === resolvedSymbol.toUpperCase() &&
              pos.comment === 'MiraTrade-DAYTRADE' &&
              Math.abs(pos.volume - plan.lot) < 0.001
          );
          if (found) {
            return { kind: 'filled', fillPrice: found.openPrice, ticket: found.id };
          }
          return {
            kind: 'unknown',
            error: 'Order terkirim ke broker tetapi jawabannya tidak sampai dan belum terbukti di posisi.',
          };
        }
        const rawMsg = tradeResult.message || tradeResult.stringCode || `Order ${target} ditolak broker`;
        const freeTierBlocked =
          target === 'real' &&
          /FREE_TIER|free tier|tier/i.test(`${tradeResult.stringCode || ''} ${rawMsg}`);
        return {
          kind: 'rejected',
          error: freeTierBlocked
            ? 'Jalur real TickerAll masih terhalang paket Free (live butuh Trader/Pro), jadi order real tidak terkirim. Admin perlu menaikkan paket TickerAll dulu.'
            : `Order ${target} ditolak broker (${resolvedSymbol}): ${formatBrokerOrderError(rawMsg, session.lastBalance)}${tradeResult.stringCode ? ` [${tradeResult.stringCode}]` : ''}`,
        };
      }
      const ticket = tradeResult.positionId || tradeResult.orderId || '';
      const verified = await verifyTickerAllOrderExists(session, [ticket]);
      return {
        kind: 'filled',
        fillPrice: verified?.position?.openPrice,
        ticket: ticket || undefined,
      };
    },
    sendSnapshot: (executed) => enqueueDayTradeWaNotification(caller.uid, executed),
    nowMs: now,
  });

  return res.status(result.httpStatus).json({
    ...dayTradeJournalResponse(caller.uid),
    ok: result.ok,
    error: result.error,
    entry: result.entry,
    alreadyExecuted: result.alreadyExecuted || undefined,
    checks: verdict.checks,
  });
});

// Pemantauan hasil eksekusi saat jurnal dimuat: posisi ticket yang
// sudah tidak terbuka di akun tujuannya dicatat jujur; hasil R tidak dikarang
// (diisi manual trader atau tetap kosong). Tanpa sesi demo, tidak ada
// kesimpulan apa pun.
async function refreshDayTradeExecutionOutcomes(uid: string): Promise<void> {
  const entries = dayTradeJournalStore.list(uid);
  const open = entries.filter(
    (e) =>
      e.execution?.state === 'tereksekusi' &&
      e.execution.ticket &&
      !e.execution.outcomeNote &&
      Date.now() - (e.execution.executedAtMs || 0) > 120_000
  );
  if (!open.length) return;
  for (const kind of ['demo', 'real'] as const) {
    const mine = open.filter((e) => (e.execution?.accountKind || 'demo') === kind);
    if (!mine.length) continue;
    const session = findDayTradeBrokerSession(uid, kind);
    if (!session || session.accountType !== (kind === 'real' ? 'REAL' : 'TRIAL')) continue;
    const detail = await fetchTickerAllAccountDetail(
      session.tickerAllAccountId,
      session.apiToken,
      8000
    ).catch(() => null);
    if (!detail || !detail.info?.online) continue;
    const openTickets = new Set(detail.positions.map((p) => p.id));
    for (const e of mine) {
      if (!openTickets.has(e.execution!.ticket!)) {
        dayTradeJournalStore.updateExecution(uid, e.id, {
          outcomeNote: `Posisi sudah tidak terbuka di akun ${kind} (TP/SL/manual). Hasil R belum terbaca otomatis; isi manual di jurnal bila mau.`,
          outcomeCheckedAtMs: Date.now(),
        });
      }
    }
  }
}

// Verifikasi server bahwa scan jalur broker admin berasal dari akun
// DEMO Exness: sesi broker admin yang sedang terhubung di server
// harus cocok login/id akunnya dan berlabel TRIAL (demo), atau cocok
// sesi demo MT5 superadmin yang brokernya sudah memverifikasi isDemo.
// Klaim klien saja tidak cukup; akun real admin tidak pernah masuk
// saluran edukasi demo.
function verifyAdminDemoBrokerAccount(
  caller: VerifiedFirebaseUser,
  brokerAccountId: unknown,
  brokerAccountLogin: unknown
): { verified: boolean; reason: string } {
  const wanted = [brokerAccountId, brokerAccountLogin]
    .map((v) => String(v || '').trim())
    .filter(Boolean);
  if (!wanted.length) {
    return {
      verified: false,
      reason:
        'Klien belum mengirim identitas akun broker scan ini, jadi akun demo admin belum bisa diverifikasi di server.',
    };
  }
  const matches = (ids: string[]) =>
    wanted.some((w) => ids.some((id) => id === w || id === `exness-${w}` || `exness-${id}` === w));
  for (const session of exnessSessions.values()) {
    if (session.uid && session.uid !== caller.uid) continue;
    if (!session.uid && !session.isAdmin) continue;
    const ids =
      session.method === 'tickerall'
        ? [session.accountLogin, session.tickerAllAccountId]
        : [session.accountId];
    if (!matches(ids)) continue;
    return session.accountType === 'TRIAL'
      ? { verified: true, reason: '' }
      : {
          verified: false,
          reason:
            'Akun broker admin yang terhubung untuk scan ini bukan akun demo, jadi tidak diposting ke saluran edukasi demo.',
        };
  }
  if (
    miraLiveExnessSession &&
    matches([miraLiveExnessSession.accountLogin, miraLiveExnessSession.tickerAllAccountId])
  ) {
    return { verified: true, reason: '' };
  }
  return {
    verified: false,
    reason:
      'Sesi akun demo Exness admin tidak ditemukan di server untuk scan ini (akun belum terhubung ulang sesudah restart server?), jadi belum bisa diverifikasi demo.',
  };
}

// Kejadian scanner jalur broker dari klien: paket Pro diverifikasi
// server, snapshot PNG B Lengkap dibuat server, lalu satu pesan
// gambar+caption ke grup WA pelanggan (idempotent per id kejadian).
// Scan akun demo Exness ADMIN juga masuk antrean saluran WhatsApp di
// sini — sebelumnya hook saluran hanya terpasang di demo engine
// internal, sedangkan 13 EA admin jalan di akun demo Exness lewat
// jalur ini, jadi saluran tidak pernah menerima scan (grup tetap
// jalan). Kuota pelanggan tidak dipotong jalur saluran.
app.post('/api/wa-notifications/scanner-event', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const planId = await verifiedPlanForCaller(caller);
  if (!scannerAllowedForPlan(planId)) {
    return res.status(403).json({ ok: false, error: 'Mira AI Scanner hanya untuk paket Pro.' });
  }
  const entry = normalizeScannerJournalEntry(req.body?.entry);
  if (!entry || entry.candles.length < 5 || entry.entryPrice <= 0) {
    return res.status(400).json({ ok: false, error: 'Data kejadian scanner tidak valid.' });
  }
  let channel: { outcome: string; reason?: string } | null = null;
  if (caller.isAdmin) {
    rememberScannerChannelAdminUid(caller.uid);
    const demo = verifyAdminDemoBrokerAccount(
      caller,
      req.body?.brokerAccountId,
      req.body?.brokerAccountLogin
    );
    if (demo.verified) {
      channel = enqueueScannerChannelPost(caller.uid, entry, {
        verifiedDemoAdmin: true,
        source: 'exness_demo',
      });
    } else {
      scannerChannelStore.recordSkippedScan(entry, Date.now(), demo.reason, 'exness_bridge');
      channel = { outcome: 'skipped', reason: demo.reason };
    }
  }
  const record = (await loadWaRecord(caller)) ?? emptyWaRecord();
  waStore.set(caller.uid, record);
  const outcome = enqueueScannerWaNotification(caller.uid, entry);
  return res.json({
    ok: outcome.status === 'QUEUED',
    waStatus: outcome.status,
    error: outcome.error,
    channel,
  });
});

// ---------------------------------------------------------------------------
// Asisten Mira AI (pola Asisten Mira di MiraHub): chat di dalam aplikasi,
// hanya MENGUSULKAN perubahan pengaturan bot; diterapkan sesudah pengguna
// menekan Setujui. Kuota per paket ditegakkan server: Basic (termasuk
// promo) TIDAK dapat Asisten Mira, Advanced 500 balasan/bln, Pro 2.000.
// Tidak pernah mengeksekusi order / mengubah paket / menyentuh saldo.
// ---------------------------------------------------------------------------
const miraAssistantRateLimit = new Map<string, number[]>();

function miraAssistantRateLimited(uid: string): boolean {
  const now = Date.now();
  const hits = (miraAssistantRateLimit.get(uid) || []).filter((t) => now - t < 60_000);
  if (hits.length >= 10) return true;
  hits.push(now);
  miraAssistantRateLimit.set(uid, hits);
  return false;
}

function miraUsageDocUrl(caller: VerifiedFirebaseUser, month: string): string | null {
  const { projectId, firestoreDatabaseId } = getFirebaseConfig();
  if (!projectId || !firestoreDatabaseId) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/users/${encodeURIComponent(caller.uid)}/miraAssistantUsage/${encodeURIComponent(month)}`;
}

async function fetchMiraUsage(
  caller: VerifiedFirebaseUser,
  month: string
): Promise<MiraAssistantUsage> {
  const url = miraUsageDocUrl(caller, month);
  if (!url) return emptyMiraUsage(month);
  try {
    const res = await fetch(url, {
      headers: { Authorization: `Bearer ${caller.idToken}`, Accept: 'application/json' },
    });
    if (!res.ok) return emptyMiraUsage(month);
    const raw = (await res.json()) as {
      fields?: Record<string, { integerValue?: string; doubleValue?: number }>;
    };
    const f = raw.fields || {};
    const num = (v?: { integerValue?: string; doubleValue?: number }) =>
      Math.max(0, Math.round(v?.doubleValue ?? Number(v?.integerValue ?? 0)) || 0);
    return {
      month,
      repliesUsed: num(f.repliesUsed),
      promptTokens: num(f.promptTokens),
      completionTokens: num(f.completionTokens),
    };
  } catch {
    return emptyMiraUsage(month);
  }
}

async function saveMiraUsage(
  caller: VerifiedFirebaseUser,
  usage: MiraAssistantUsage
): Promise<void> {
  const url = miraUsageDocUrl(caller, usage.month);
  if (!url) return;
  const fields = {
    month: { stringValue: usage.month },
    repliesUsed: { integerValue: String(usage.repliesUsed) },
    promptTokens: { integerValue: String(usage.promptTokens) },
    completionTokens: { integerValue: String(usage.completionTokens) },
    updatedAtMs: { integerValue: String(Date.now()) },
  };
  const mask = Object.keys(fields)
    .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
    .join('&');
  await fetch(`${url}?${mask}`, {
    method: 'PATCH',
    headers: {
      Authorization: `Bearer ${caller.idToken}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ fields }),
  }).catch(() => null);
}

function miraUserSummary(
  caller: VerifiedFirebaseUser,
  sub: CallerSubscriptionState
): MiraUserSummary {
  let demoAccounts = 0;
  let realAccounts = 0;
  for (const session of exnessSessions.values()) {
    if (session.uid !== caller.uid) continue;
    const type = session.accountType;
    if (type === 'REAL') realAccounts += 1;
    else demoAccounts += 1;
  }
  return {
    planId: sub.planId,
    subscriptionStatus: sub.status,
    expiresAtMs: sub.expiresAtMs,
    connectedAccounts: demoAccounts + realAccounts,
    demoAccounts,
    realAccounts,
  };
}

async function miraAssistantStatus(caller: VerifiedFirebaseUser) {
  const sub = await fetchCallerSubscription(caller);
  const quota = miraAssistantQuotaForPlan(sub.planId);
  const month = miraAssistantMonthKey();
  const usage = quota > 0 ? await fetchMiraUsage(caller, month) : emptyMiraUsage(month);
  return {
    ok: true,
    configured: Boolean((process.env.OPENAI_API_KEY || '').trim()),
    planId: sub.planId,
    quota,
    used: usage.repliesUsed,
    remaining: Math.max(0, quota - usage.repliesUsed),
    month,
    locked: quota === 0,
  };
}

app.get('/api/mira-assistant/status', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  return res.json(await miraAssistantStatus(caller));
});

// Histori chat Asisten Mira persisten per pengguna:
// users/{uid}/miraAssistantChats/history (messagesJson). Klien juga
// menyimpan salinan localStorage sebagai fallback.
function miraHistoryDocUrl(caller: VerifiedFirebaseUser): string | null {
  const { projectId, firestoreDatabaseId } = getFirebaseConfig();
  if (!projectId || !firestoreDatabaseId) return null;
  return `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/users/${encodeURIComponent(caller.uid)}/miraAssistantChats/history`;
}

app.get('/api/mira-assistant/history', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const url = miraHistoryDocUrl(caller);
  if (!url) return res.json({ ok: true, messages: [] });
  try {
    const r = await fetch(url, {
      headers: { Authorization: `Bearer ${caller.idToken}`, Accept: 'application/json' },
    });
    if (!r.ok) return res.json({ ok: true, messages: [] });
    const raw = (await r.json()) as { fields?: { messagesJson?: { stringValue?: string } } };
    const parsed = JSON.parse(raw.fields?.messagesJson?.stringValue || '[]');
    return res.json({ ok: true, messages: sanitizeMiraChatHistory(parsed) });
  } catch {
    return res.json({ ok: true, messages: [] });
  }
});

app.put('/api/mira-assistant/history', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const messages = sanitizeMiraChatHistory(req.body?.messages);
  const url = miraHistoryDocUrl(caller);
  if (!url) return res.json({ ok: true, saved: false, messages });
  const fields = {
    messagesJson: { stringValue: JSON.stringify(messages) },
    updatedAtMs: { integerValue: String(Date.now()) },
  };
  const mask = Object.keys(fields)
    .map((k) => `updateMask.fieldPaths=${encodeURIComponent(k)}`)
    .join('&');
  const r = await fetch(`${url}?${mask}`, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${caller.idToken}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ fields }),
  }).catch(() => null);
  return res.json({ ok: true, saved: Boolean(r?.ok), messages });
});

app.delete('/api/mira-assistant/history', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const url = miraHistoryDocUrl(caller);
  if (url) {
    await fetch(url, {
      method: 'DELETE',
      headers: { Authorization: `Bearer ${caller.idToken}` },
    }).catch(() => null);
  }
  return res.json({ ok: true, messages: [] });
});


/**
 * Status Mira Autopilot pengguna ini sendiri (read-only) untuk chat
 * Asisten Mira: mode, pair, scan terakhir/berikutnya, sisa kuota
 * Astra. Hanya paket Pro yang punya record autopilot bermakna;
 * non-Pro null (pertanyaan fitur tetap dijawab pengetahuan).
 */
function miraAutopilotStatusText(uid: string, planId: string): string | null {
  const record = autopilotStore.get(uid);
  const access = autopilotAccess(record, planId as never, false);
  if (!access.active && !access.trialClaimed) return null;
  const preset = apPreset(record);
  const scan = apScanState(record);
  const wib = (ms?: number | null) =>
    ms ? `${autopilotWibClock(ms)} WIB` : 'belum ada';
  const modeLabel =
    record.mode === 'real' ? 'Autopilot AKUN REAL'
    : record.mode === 'demo' ? 'Autopilot Demo' : 'Co-pilot';
  const pairText = preset.pairMode === 'auto'
    ? `Otomatis dari centang ${preset.symbols.join('/')}`
    : `Manual ${preset.symbol}`;
  const last = record.decisions[record.decisions.length - 1];
  return [
    `Autopilot kamu ${record.enabled ? 'AKTIF' : 'mati'}, mode ${modeLabel}, pair ${pairText}, lot maks ${preset.maxLot}, maks ${preset.maxPositions} posisi.`,
    `Auto scan terakhir ${wib(scan.lastScanAtMs)}${scan.fingerprint ? ` (${scan.fingerprint.symbol} rezim ${scan.fingerprint.regimeLabel})` : ''}, scan berikutnya ${wib(scan.nextScanAtMs)}.`,
    access.kind === 'trial'
      ? `Trial Advanced Mira Autopilot: kuota Astra tersisa ${access.quotaRemaining}/${access.quotaTotal} keputusan, sisa ${access.trialDaysLeft} hari trial.`
      : `Kuota Astra tersisa ${autopilotQuotaRemaining(record)}/${AUTOPILOT_QUOTA_PER_MONTH} keputusan bulan ini.`,
    last
      ? `Keputusan terakhir: ${last.decision.action} ${last.decision.symbol}${last.decision.strategyId ? ` ${last.decision.strategyId}` : ''} — ${last.decision.reason}`
      : 'Belum ada keputusan Autopilot tercatat.',
    ...sanitizeScanTriggers(record.scanTriggers)
      .filter((t) => t.status === 'waiting' && t.mode === record.mode)
      .slice(0, 3)
      .map((t) => `Trigger menunggu: ${autopilotTriggerText(t)} — ${t.reason}`),
  ].join(' ');
}

app.post('/api/mira-assistant/chat', async (req, res) => {
  // Bahasa tampilan pilihan pengguna: jawaban Mira + pesan error
  // mengikuti bahasa ini (default Indonesia).
  const chatLang = req.body?.language === 'en' ? 'en' : 'id';
  const chatErr = (idText: string, enText: string) => (chatLang === 'en' ? enText : idText);
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: chatErr('Login diperlukan.', 'Sign-in required.') });
  const text = String(req.body?.text || '').trim().slice(0, 2000);
  if (!text) return res.status(400).json({ ok: false, error: chatErr('Pesan kosong.', 'Empty message.') });
  if (miraAssistantRateLimited(caller.uid)) {
    return res
      .status(429)
      .json({ ok: false, error: chatErr('Terlalu banyak pesan. Tunggu sebentar lalu coba lagi.', 'Too many messages. Please wait a moment and try again.') });
  }
  const sub = await fetchCallerSubscription(caller);
  // Pertanyaan fitur dijawab deterministik dari sumber kebenaran
  // tunggal (featureFacts.ts): akurat, tanpa model, tanpa memotong
  // kuota balasan — calon pelanggan bisa bertanya dulu sebelum Pro.
  // Perintah teks autopilot deterministik di frontend tidak berubah.
  if (!req.body?.scannerDepth) {
    const featureAnswer = answerFeatureQuestion(
      text,
      miraAutopilotStatusText(caller.uid, sub.planId)
    );
    if (featureAnswer) {
      const quotaNow = miraAssistantQuotaForPlan(sub.planId);
      const usageNow = quotaNow > 0 ? await fetchMiraUsage(caller, miraAssistantMonthKey()) : null;
      return res.json({
        ok: true,
        reply: featureAnswer,
        analysisMode: 'feature-knowledge',
        proposal: null,
        customDraft: null,
        planId: sub.planId,
        quota: quotaNow,
        used: usageNow?.repliesUsed ?? 0,
        remaining: Math.max(0, quotaNow - (usageNow?.repliesUsed ?? 0)),
        month: miraAssistantMonthKey(),
      });
    }
  }
  const quota = miraAssistantQuotaForPlan(sub.planId);
  if (quota === 0) {
    return res.status(403).json({
      ok: false,
      code: 'MIRA_ASSISTANT_LOCKED',
      error: chatErr(
        'Asisten Mira AI hanya untuk paket Advanced dan Pro. Paket Basic — termasuk masa promo — belum termasuk. Upgrade paket untuk membuka Asisten Mira.',
        'Mira AI Assistant is only for Advanced and Pro plans. The Basic plan — including the promo period — does not include it. Upgrade your plan to unlock Mira Assistant.'
      ),
      planId: sub.planId,
      quota: 0,
      used: 0,
      remaining: 0,
    });
  }
  const month = miraAssistantMonthKey();
  const usage = await fetchMiraUsage(caller, month);
  if (usage.repliesUsed >= quota) {
    return res.status(403).json({
      ok: false,
      code: 'MIRA_ASSISTANT_QUOTA_EXHAUSTED',
      error: chatErr(
        `Kuota Asisten Mira bulan ini habis (${quota} balasan). Kuota terisi lagi bulan depan, atau upgrade paket untuk kuota lebih besar.`,
        `This month's Mira Assistant quota is exhausted (${quota} replies). It refills next month, or upgrade your plan for a larger quota.`
      ),
      planId: sub.planId,
      quota,
      used: usage.repliesUsed,
      remaining: 0,
    });
  }
  const apiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) {
    return res.status(503).json({
      ok: false,
      code: 'AI_NOT_CONFIGURED',
      error: chatErr(
        'Asisten Mira belum aktif di server (env OPENAI_API_KEY belum diisi pengelola di Railway).',
        'Mira Assistant is not active on the server yet (the OPENAI_API_KEY env has not been set by the operator in Railway).'
      ),
    });
  }
  const historyRaw = Array.isArray(req.body?.history) ? req.body.history.slice(-8) : [];
  const history = historyRaw
    .filter(
      (m: any) =>
        m && (m.role === 'user' || m.role === 'assistant') && typeof m.text === 'string'
    )
    .map((m: any) => ({ role: m.role, content: String(m.text).slice(0, 8000) }));
  const model = (process.env.OPENAI_MODEL || 'gpt-6-luna').trim() || 'gpt-6-luna';
  // Analisis scanner bertingkat (gpt-6-luna yang sama, tanpa model/
  // provider/kunci baru): rutin = reasoning low teks terstruktur,
  // mendalam = reasoning medium + snapshot B + data terstruktur.
  // Keputusan/skor/pola tetap milik engine aturan; AI hanya
  // menjelaskan dan tidak boleh mengubahnya atau mengarang pola.
  const scannerDepth =
    req.body?.scannerDepth === 'deep' ? 'deep'
    : req.body?.scannerDepth === 'routine' ? 'routine' : null;
  let scannerEntry = null as ReturnType<typeof normalizeScannerJournalEntry>;
  if (scannerDepth) {
    if (sub.planId !== 'PRO' || sub.status === 'EXPIRED') {
      return res.status(403).json({
        ok: false,
        error: chatErr('Analisis Mira AI Scanner hanya untuk paket Pro.', 'Mira AI Scanner analysis is only for the Pro plan.'),
      });
    }
    scannerEntry = normalizeScannerJournalEntry(req.body?.scannerEntry);
    if (!scannerEntry || scannerEntry.candles.length < 5) {
      return res.status(400).json({ ok: false, error: chatErr('Data scanner tidak lengkap.', 'Scanner data is incomplete.') });
    }
  }
  const callModel = async (withImage: boolean, effort: string) => {
    const userContent: unknown = scannerEntry
      ? [
          {
            type: 'text',
            text: `${text}\n\nData terstruktur scanner (sumber kebenaran, jangan diubah):\n${formatScannerCaption(scannerEntry)}\nAlasan sinyal: ${scannerEntry.reasons.join('; ')}`,
          },
          ...(withImage
            ? [{ type: 'image_url', image_url: { url: scannerSnapshotDataUrl(scannerEntry) } }]
            : []),
        ]
      : text;
    return fetch('https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model,
        reasoning_effort: effort,
        max_completion_tokens: scannerDepth === 'deep' ? 3200 : 2400,
        prompt_cache_key: `miratrade-mira-${caller.uid.slice(0, 12)}`,
        messages: [
          {
            role: 'system',
            content: scannerEntry
              ? chatLang === 'en'
                ? 'You are Mira, the MiraTrade assistant. Explain the Mira AI Scanner Pro result in plain English. The pass/hold decision, signal quality score, patterns, trendlines, support/resistance, and Entry/SL/TP from the structured data are final from the rules engine: do not change them, do not call the score a win probability, do not invent patterns/lines outside the structured data, and do not promise profit. The snapshot image is only a visual aid for the same data. State the main risk and what to watch. This is education, not investment advice.'
                : 'Kamu Mira, asisten MiraTrade. Jelaskan hasil Mira AI Scanner Pro dengan bahasa Indonesia awam. Keputusan lolos/tahan, skor kualitas sinyal, pola, trendline, support/resistance, Entry/SL/TP dari data terstruktur adalah final dari engine aturan: jangan mengubahnya, jangan menyebut skor sebagai peluang menang, jangan mengarang pola/garis di luar data terstruktur, jangan janji profit. Gambar snapshot hanya bahan bantu membaca data yang sama. Sebut risiko utama dan hal yang perlu diperhatikan.'
              : buildMiraSystemPrompt(miraUserSummary(caller, sub), miraAutopilotStatusText(caller.uid, sub.planId), chatLang),
          },
          ...(scannerEntry ? [] : history),
          { role: 'user', content: userContent },
        ],
        ...(scannerEntry ? {} : { tools: [...MIRA_ASSISTANT_TOOLS], tool_choice: 'auto' }),
      }),
    });
  };
  try {
    let analysisMode = scannerDepth ? `${scannerDepth}-structured` : 'chat';
    let aiRes = scannerDepth === 'deep'
      ? await callModel(true, 'medium').catch(() => null)
      : scannerDepth === 'routine'
        ? await callModel(false, 'low').catch(() => null)
        : await callModel(false, 'none');
    if (scannerDepth === 'deep' && aiRes && aiRes.ok) analysisMode = 'deep-image-medium';
    if (scannerDepth && (!aiRes || !aiRes.ok)) {
      // Fallback jujur: jalur gambar/reasoning ditolak API -> data
      // terstruktur saja, reasoning low. Keputusan scanner tidak
      // berubah dan pop-up/notifikasi tidak ditahan model.
      console.error('Analisis scanner fallback terstruktur, status:', aiRes?.status);
      analysisMode = `${scannerDepth}-structured-fallback`;
      aiRes = await callModel(false, 'low');
    }
    if (!aiRes) {
      return res.status(502).json({ ok: false, error: chatErr('Asisten Mira sedang tidak bisa menjawab. Coba lagi sebentar.', 'Mira Assistant cannot answer right now. Please try again shortly.') });
    }
    if (!aiRes.ok) {
      console.error('Asisten Mira OpenAI error status:', aiRes.status);
      return res
        .status(502)
        .json({ ok: false, error: chatErr('Asisten Mira sedang tidak bisa menjawab. Coba lagi sebentar.', 'Mira Assistant cannot answer right now. Please try again shortly.') });
    }
    const parsed = parseMiraChatResponse(await aiRes.json(), sub.planId);
    if (!parsed.text) {
      return res
        .status(502)
        .json({ ok: false, error: chatErr('Asisten Mira tidak memberi jawaban. Coba lagi.', 'Mira Assistant gave no answer. Please try again.') });
    }
    usage.repliesUsed += 1;
    usage.promptTokens += parsed.promptTokens;
    usage.completionTokens += parsed.completionTokens;
    await saveMiraUsage(caller, usage);
    return res.json({
      ok: true,
      reply: parsed.text,
      analysisMode,
      proposal: parsed.proposal,
      customDraft: parsed.customDraft,
      planId: sub.planId,
      quota,
      used: usage.repliesUsed,
      remaining: Math.max(0, quota - usage.repliesUsed),
      month,
    });
  } catch (err) {
    console.error('Asisten Mira error:', err instanceof Error ? err.message : err);
    return res
      .status(502)
      .json({ ok: false, error: chatErr('Asisten Mira sedang tidak bisa menjawab. Coba lagi sebentar.', 'Mira Assistant cannot answer right now. Please try again shortly.') });
  }
});

// Endpoint: Gemini AI Real-Time Market & Grid Strategy Analysis
app.post('/api/ai/analyze', async (req, res) => {
  const ai = getGeminiClient();
  if (!ai) {
    return res.status(503).json({
      error: 'GEMINI_API_KEY is not configured in server secrets.',
    });
  }

  const {
    symbol = 'XAUUSD',
    timeframe = 'M15',
    language = 'id',
    currentPrice,
    spreadPoints,
    indicators,
    botConfig,
    upcomingNews,
  } = req.body || {};

  if (!currentPrice || !indicators) {
    return res.status(400).json({ error: 'Missing market metrics for AI analysis.' });
  }

  const langPrompt =
    language === 'id'
      ? 'Respond in crisp, professional Indonesian trading terminology (Bahasa Indonesia).'
      : 'Respond in crisp, professional English trading terminology.';

  const systemInstruction = `You are an institutional quantitative trading strategist specializing in Elirox-style Dynamic Grid Reversal bots on Forex (XAUUSD) and Crypto, with strict Smart Protection risk management. ${langPrompt} Analyze the provided live technical indicators, spread, grid settings, and economic news proximity. Recommend precise, safe adjustments.`;

  const prompt = `Analyze live market state for ${symbol} (${timeframe}):
- Current Mid Price: ${currentPrice}
- Spread (points): ${spreadPoints}
- Technicals: RSI(14)=${indicators.rsi}, ATR(14)=${indicators.atr}, EMA20=${indicators.ema20}, EMA50=${indicators.ema50}, BB Upper=${indicators.bbUpper}, BB Lower=${indicators.bbLower}
- Current Grid Config: Type=${botConfig?.botType || 'GRID'}, Direction=${botConfig?.direction || 'REVERSAL'}, BaseLot=${botConfig?.baseVolumeLot || 0.02}, DynamicGrid=${botConfig?.dynamicGridEnabled ?? true}, Levels=${botConfig?.gridLevels || 2}, OrderPerLevel=${botConfig?.orderPerLevelLot || 0.01}, GridStepPoints=${botConfig?.gridStepPoints || 250}, SmartProtection=${botConfig?.smartProtectionEnabled ?? true}
- Upcoming News: ${JSON.stringify(upcomingNews || [])}

Provide an exact assessment of market regime, confidence score (0-100), actionable grid step & TP in points, optimal direction, news caution level, and support/resistance levels.`;

  try {
    const interaction = await ai.interactions.create({
      model: 'gemini-4-hydrogen',
      input: prompt,
      system_instruction: systemInstruction,
      store: false,
      generation_config: { thinking_level: 'low' },
      response_format: {
        type: 'text',
        mime_type: 'application/json',
        schema: {
          type: 'object',
          properties: {
            regime: {
              type: 'string',
              enum: ['RANGING', 'TRENDING_UP', 'TRENDING_DOWN', 'HIGH_VOLATILITY'],
            },
            confidence: { type: 'number' },
            summary: { type: 'string' },
            riskAlert: { type: 'string' },
            recommendedGridStepPoints: { type: 'number' },
            recommendedTakeProfitPoints: { type: 'number' },
            recommendedDirection: {
              type: 'string',
              enum: ['REVERSAL', 'TREND', 'NEUTRAL'],
            },
            recommendedDynamicGrid: { type: 'boolean' },
            newsCautionLevel: {
              type: 'string',
              enum: ['SAFE', 'CAUTION', 'LOCKOUT'],
            },
            keyLevels: {
              type: 'object',
              properties: {
                support: { type: 'number' },
                resistance: { type: 'number' },
              },
              required: ['support', 'resistance'],
            },
          },
          required: [
            'regime',
            'confidence',
            'summary',
            'riskAlert',
            'recommendedGridStepPoints',
            'recommendedTakeProfitPoints',
            'recommendedDirection',
            'recommendedDynamicGrid',
            'newsCautionLevel',
            'keyLevels',
          ],
        },
      },
    });

    const rawText = interaction.output_text?.trim();
    if (!rawText) {
      return res.status(502).json({ error: 'Empty AI response received.' });
    }
    const parsed = JSON.parse(rawText);
    return res.json({
      symbol,
      timeframe,
      ...parsed,
      generatedAt: Date.now(),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : 'AI analysis failed';
    console.error('Gemini AI error:', message);
    return res.status(500).json({ error: message });
  }
});

function normalizeExnessBaseUrl(rawUrl: string): string {
  let trimmed = String(rawUrl || '').trim();
  if (trimmed && !/^https?:\/\//i.test(trimmed)) {
    trimmed = `https://${trimmed}`;
  }
  const url = new URL(trimmed);
  const host = url.hostname.toLowerCase();
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    !host ||
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '0.0.0.0' ||
    host === '::1' ||
    host.endsWith('.local')
  ) {
    throw new Error('Gateway URL harus berupa alamat HTTPS publik resmi dari Widget DNS Exness.');
  }
  return url.origin;
}

function loadExnessSigningKey(rawText: string): KeyObject {
  const input = String(rawText || '').trim();
  if (!input) {
    throw new Error('Private Signing Key Exness wajib diisi.');
  }

  let key: KeyObject;
  if (input.startsWith('-----BEGIN PRIVATE KEY-----')) {
    key = createPrivateKey(input);
  } else {
    if (!/^[0-9a-fA-F]{128}$/.test(input)) {
      throw new Error(
        'Format Private Key harus berupa 128 karakter hex dari Exness Key Management atau format PKCS#8 PEM.'
      );
    }
    const raw = Buffer.from(input, 'hex');
    key = createPrivateKey({
      key: Buffer.concat([
        Buffer.from('302e020100300506032b657004220420', 'hex'),
        raw.subarray(0, 32),
      ]),
      format: 'der',
      type: 'pkcs8',
    });
    const publicJwk = createPublicKey(key).export({ format: 'jwk' });
    if (!Buffer.from(publicJwk.x ?? '', 'base64url').equals(raw.subarray(32))) {
      throw new Error('Private Key Exness tidak valid (public key tidak cocok dengan seed).');
    }
  }

  if (key.asymmetricKeyType !== 'ed25519') {
    throw new Error('Private Key harus bertipe Ed25519.');
  }
  return key;
}

function buildExnessSignedHeaders(
  apiKey: string,
  privateKey: KeyObject,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  pathWithQuery: string,
  bodyText = '',
  idempotencyKey = ''
): Record<string, string> {
  const timestamp = Date.now();
  const bodyHash = createHash('sha256')
    .update(bodyText ? Buffer.from(bodyText, 'utf8') : Buffer.alloc(0))
    .digest('base64url');

  const payloadBuffer = Buffer.from(
    JSON.stringify({
      api_key: apiKey,
      idempotency_key: idempotencyKey,
      timestamp,
      sign_version: 1,
      method,
      path: pathWithQuery,
      body_hash: bodyHash,
    }),
    'utf8'
  );

  const headers: Record<string, string> = {
    'User-Agent': 'MiraTradeAI/1.0',
    Accept: 'application/json',
    'EXN-API-KEY': apiKey,
    'EXN-IDEMPOTENCY-KEY': idempotencyKey,
    'EXN-TIMESTAMP': String(timestamp),
    'EXN-SIGN-VERSION': '1',
    'EXN-DATA': payloadBuffer.toString('base64url'),
    'EXN-SIGN': sign(null, payloadBuffer, privateKey).toString('base64url'),
  };

  if (bodyText) {
    headers['Content-Type'] = 'application/json';
  }
  return headers;
}

async function exnessSignedFetchJson<T = Record<string, unknown>>(
  host: string,
  pathWithQuery: string,
  method: 'GET' | 'POST' | 'PATCH' | 'DELETE',
  apiKey: string,
  privateKey: KeyObject,
  bodyObj?: unknown,
  idempotencyKey = '',
  timeoutMs = 10000
): Promise<{ ok: boolean; status: number; data: T | null; errorText: string }> {
  const bodyText = bodyObj !== undefined ? JSON.stringify(bodyObj) : '';
  const headers = buildExnessSignedHeaders(
    apiKey,
    privateKey,
    method,
    pathWithQuery,
    bodyText,
    idempotencyKey
  );

  const res = await fetch(`${host}${pathWithQuery}`, {
    method,
    headers,
    body: bodyText || undefined,
    redirect: 'error',
    signal: AbortSignal.timeout(timeoutMs),
  });

  const text = await res.text().catch(() => '');
  let data: (T & { error_message?: string; description?: string; code?: string; cloudflare_error?: boolean; error_code?: number }) | null = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }

  let errorText = '';
  if (!res.ok) {
    if (data?.cloudflare_error && data?.error_code === 1010) {
      errorText = 'Akses ditolak Cloudflare (1010). Pastikan IP server diizinkan atau periksa Kunci API Exness Anda.';
    } else if (data?.error_message || data?.description) {
      errorText = [data.error_message, data.description].filter(Boolean).join(' — ');
    } else {
      errorText = text.slice(0, 200) || `Exness API HTTP ${res.status}`;
    }
  }

  return { ok: res.ok, status: res.status, data, errorText };
}

// ---------------------------------------------------------------------------
// TickerAll: detail akun (saldo+posisi+pending satu panggilan) dan
// pencarian akun terdaftar untuk Reconnect Broker satu klik.
// ---------------------------------------------------------------------------
interface TickerAllAccountDetail {
  info: ReturnType<typeof normalizeTickerAllAccount>;
  positions: ReturnType<typeof normalizeTickerAllPositions>;
  orders: ReturnType<typeof normalizeTickerAllOrders>;
  isDemo: boolean | null;
  status: number;
  code: string;
  message: string;
}

async function fetchTickerAllAccountDetail(
  tickerAllAccountId: string,
  apiKey: string,
  timeoutMs = 12000
): Promise<TickerAllAccountDetail> {
  const res = await tickerAllFetchJson(
    `/v1/accounts/${encodeURIComponent(tickerAllAccountId)}`,
    apiKey,
    { method: 'GET' },
    timeoutMs
  );
  const data =
    res.ok && res.data && !Array.isArray(res.data)
      ? (res.data as Record<string, unknown>)
      : null;
  return {
    info: data ? normalizeTickerAllAccount(data) : null,
    positions: data ? normalizeTickerAllPositions(data.positions) : [],
    orders: data ? normalizeTickerAllOrders(data.orders) : [],
    isDemo: data && typeof data.isDemo === 'boolean' ? data.isDemo : null,
    status: res.status,
    code: res.code,
    message: res.message,
  };
}

const CENT_REJECTED_MESSAGE =
  'Akun ini terdeteksi Standard Cent oleh broker dan tidak bisa dipakai. MiraTrade hanya menerima akun Standard biasa Exness (bukan Cent, bukan Trial); gunakan akun Standard biasa Anda.';
const CENT_UNVERIFIED_MESSAGE =
  'Jenis akun belum bisa diverifikasi dari data broker (mata uang/simbol akun belum terbaca), jadi koneksi belum diterima. MiraTrade hanya menerima akun Standard biasa (bukan Cent, bukan Trial). Coba hubungkan lagi sebentar lagi.';

/** Nama simbol broker akun ini dari TickerAll (bukti jenis akun:
 * Standard XAUUSDm, Cent XAUUSDc). Gagal baca = daftar kosong. */
async function fetchTickerAllSymbolNames(
  tickerAllAccountId: string,
  apiKey: string
): Promise<string[]> {
  const res = await tickerAllFetchJson(
    `/v1/accounts/${encodeURIComponent(tickerAllAccountId)}/symbols`,
    apiKey,
    { method: 'GET' },
    10000
  ).catch(() => null);
  if (!res || !res.ok) return [];
  return parseBrokerSymbolNames(res.data);
}

/** Nilai Cent dari detail akun + simbol posisi/pending + daftar simbol
 * broker. Daftar simbol hanya diambil bila mata uang belum memutuskan
 * atau untuk menguatkan bukti. */
async function assessTickerAllCent(
  tickerAllAccountId: string,
  apiKey: string,
  detail: TickerAllAccountDetail | null
) {
  const info = detail?.info?.online ? detail.info : null;
  const openSymbols = [
    ...(detail?.positions || []).map((x) => x.symbol),
    ...(detail?.orders || []).map((x) => x.symbol),
  ];
  let assessment = assessCentAccount({ currency: info?.currency, symbols: openSymbols });
  if (!assessment.isCent && !info?.currency) {
    const symbolNames = await fetchTickerAllSymbolNames(tickerAllAccountId, apiKey);
    assessment = assessCentAccount({
      currency: info?.currency,
      symbols: [...openSymbols, ...symbolNames],
    });
  }
  return assessment;
}

interface TickerAllRosterAccount {
  id: string;
  server: string;
  isDemo: boolean | null;
  hot: boolean;
  accountNumber: string;
}

async function listTickerAllAccounts(apiKey: string): Promise<TickerAllRosterAccount[] | null> {
  const res = await tickerAllReadJson('/v1/accounts', apiKey, {
    timeoutMs: 20000,
    attempts: 2,
  }).catch(() => null);
  if (!res || !res.ok) return null;
  const rows = Array.isArray(res.data)
    ? res.data
    : res.data && Array.isArray((res.data as Record<string, unknown>).accounts)
      ? ((res.data as Record<string, unknown>).accounts as Array<Record<string, unknown>>)
      : null;
  if (!rows) return null;
  return rows.map((a) => ({
    id: String(a.id || ''),
    server: String(a.server || ''),
    isDemo: typeof a.isDemo === 'boolean' ? a.isDemo : null,
    hot: Boolean(a.hot),
    accountNumber: String(a.accountNumber || ''),
  })).filter((a) => a.id);
}

/** Cari akun yang sudah terdaftar di TickerAll untuk login+server ini.
 * ID tersimpan di profil pengguna didahulukan; tanpa itu cocokkan
 * server + 4 digit terakhir login (nomor akun di daftar tersamar). */
function findTickerAllRosterAccount(
  roster: TickerAllRosterAccount[],
  login: string,
  serverName: string,
  knownId = ''
): TickerAllRosterAccount | undefined {
  if (knownId) {
    const byId = roster.find((a) => a.id === knownId);
    if (byId) return byId;
  }
  const last4 = login.slice(-4);
  const matches = roster.filter(
    (a) =>
      a.server.toLowerCase() === serverName.toLowerCase() &&
      a.accountNumber.replace(/[^0-9]/g, '').endsWith(last4)
  );
  return matches.length === 1 ? matches[0] : undefined;
}

// Cache posisi+pending broker per sesi, dipakai BERSAMA oleh snapshot UI
// dan pemeriksaan batas order. Bukti 21 Des 13.41: pending tampil terbaca
// di UI tetapi order ditahan "belum terbaca" karena pemeriksaan batas
// mengambil ulang ke TickerAll dan gagal sesaat. Satu sumber: snapshot yang
// berhasil mengisi cache; pemeriksaan batas memakai cache segar (<15 dtk)
// atau mengambil ulang dengan retry singkat ke endpoint TickerAll yang
// sama, lalu memperbarui cache.
type BrokerOpenCache = {
  posAt: number;
  posSymbols: string[];
  // Komentar order broker per posisi/pending, sejajar dengan simbolnya:
  // order bot membawa komentar MiraTrade-BOT-xxx sehingga batas order
  // bisa dihitung PER BOT saat banyak bot aktif di akun+simbol sama.
  posComments: string[];
  ordAt: number;
  ordSymbols: string[];
  ordComments: string[];
};
// Cache dikunci per akun TickerAll, BUKAN per objek sesi: reconnect /
// re-attach mengganti objek sesi di exnessSessions, dan snapshot UI
// serta order bisa datang lewat sessionKey berbeda untuk akun yang
// sama. Cache per objek sesi hilang tiap penggantian itu, sehingga
// pemeriksaan batas menganggap pending "belum terbaca" padahal
// snapshot UI baru saja menampilkan 12 pending terbaca (bukti 21 Des
// 15.00-15.01). Satu akun = satu cache bersama snapshot + batas order.
const brokerOpenCacheByAccount = new Map<string, BrokerOpenCache>();
function brokerOpenCacheKey(session: object): string {
  return String(
    (session as { tickerAllAccountId?: string }).tickerAllAccountId || ''
  );
}
function brokerOpenCache(session: object): BrokerOpenCache | undefined {
  const key = brokerOpenCacheKey(session);
  if (key) return brokerOpenCacheByAccount.get(key);
  return (session as { brokerOpenCache?: BrokerOpenCache }).brokerOpenCache;
}
function setBrokerOpenCache(session: object, positions: unknown, orders: unknown): void {
  const sym = (x: Record<string, unknown>) => String(x?.symbol || '').toUpperCase();
  const cmt = (x: Record<string, unknown>) => String(x?.comment || '');
  const prev = brokerOpenCache(session);
  const next: BrokerOpenCache = {
    posAt: prev?.posAt || 0,
    posSymbols: prev?.posSymbols || [],
    posComments: prev?.posComments || [],
    ordAt: prev?.ordAt || 0,
    ordSymbols: prev?.ordSymbols || [],
    ordComments: prev?.ordComments || [],
  };
  // Posisi dan pending dicache terpisah: snapshot yang hanya berhasil
  // membaca salah satunya tetap memperbarui bagian itu, bukan membuang
  // keduanya sehingga pemeriksaan batas menganggap belum terbaca.
  if (Array.isArray(positions)) {
    next.posAt = Date.now();
    const rows = positions.filter((x) => sym(x as Record<string, unknown>));
    next.posSymbols = rows.map((x) => sym(x as Record<string, unknown>));
    next.posComments = rows.map((x) => cmt(x as Record<string, unknown>));
  }
  if (Array.isArray(orders)) {
    next.ordAt = Date.now();
    const rows = orders.filter((x) => sym(x as Record<string, unknown>));
    next.ordSymbols = rows.map((x) => sym(x as Record<string, unknown>));
    next.ordComments = rows.map((x) => cmt(x as Record<string, unknown>));
  }
  const key = brokerOpenCacheKey(session);
  if (key) brokerOpenCacheByAccount.set(key, next);
  (session as { brokerOpenCache?: BrokerOpenCache }).brokerOpenCache = next;
}
function cachedBrokerOpenCount(
  session: object,
  resolvedSymbol: string,
  botSerial = ''
): {
  count: number;
  ageMs: number;
  posAgeMs: number;
  ordAgeMs: number;
  complete: boolean;
} | null {
  const cached = brokerOpenCache(session);
  // Satu sisi terbaca tetap berguna: pending 12 terbaca di UI tidak
  // boleh dianggap "belum terbaca" hanya karena sisi posisi gagal
  // dibaca sesaat (atau sebaliknya). Hitungan parsial yang sudah
  // mencapai batas per bot cukup untuk menahan dengan pesan batas;
  // hitungan parsial di bawah batas tidak pernah meloloskan order.
  if (!cached || (!cached.posAt && !cached.ordAt)) return null;
  const wanted = resolvedSymbol.toUpperCase();
  // Batas order per bot: hanya posisi/pending berkomentar seri bot ini
  // yang dihitung. Tanpa seri (klien lama) hitung semua simbol.
  const wantedComment = botSerial ? `MiraTrade-${botSerial}` : '';
  const match = (symbols: string[], comments: string[]) =>
    symbols.filter(
      (x, i) => x === wanted && (!wantedComment || (comments[i] || '') === wantedComment)
    ).length;
  const nowMs = Date.now();
  const posAgeMs = cached.posAt ? nowMs - cached.posAt : Number.POSITIVE_INFINITY;
  const ordAgeMs = cached.ordAt ? nowMs - cached.ordAt : Number.POSITIVE_INFINITY;
  return {
    count:
      match(cached.posSymbols, cached.posComments || []) +
      match(cached.ordSymbols, cached.ordComments || []),
    ageMs: Math.max(posAgeMs, ordAgeMs),
    posAgeMs,
    ordAgeMs,
    complete: Boolean(cached.posAt && cached.ordAt),
  };
}
async function fetchBrokerOpenCount(
  session: { tickerAllAccountId: string; apiToken: string },
  resolvedSymbol: string,
  maxOpenOrders = 0,
  botSerial = ''
): Promise<{ count: number; source: 'cache' | 'broker'; ageMs: number } | null> {
  const cached = cachedBrokerOpenCount(session, resolvedSymbol, botSerial);
  if (cached && cached.complete && cached.ageMs < 15_000) {
    return { ...cached, source: 'cache' };
  }
  // Cache yang sudah mencapai batas aman dipakai untuk MENAHAN order
  // walau umurnya lewat 60 detik; cache lama tidak pernah dipakai
  // untuk MELOLOSKAN order di bawah batas.
  const atLimitReadable = (
    c: ReturnType<typeof cachedBrokerOpenCount>
  ): boolean =>
    Boolean(
      c &&
        maxOpenOrders > 0 &&
        c.count >= maxOpenOrders &&
        Math.min(c.posAgeMs, c.ordAgeMs) < 600_000
    );
  if (atLimitReadable(cached)) {
    return { ...cached!, ageMs: Math.min(cached!.posAgeMs, cached!.ordAgeMs), source: 'cache' };
  }
  // Satu panggilan detail akun TickerAll membawa posisi + pending
  // sekaligus; keduanya memperbarui cache bersama snapshot UI.
  const detail = await fetchTickerAllAccountDetail(session.tickerAllAccountId, session.apiToken).catch(
    () => null
  );
  if (detail && detail.info?.online) {
    setBrokerOpenCache(session, detail.positions, detail.orders);
    const fresh = cachedBrokerOpenCount(session, resolvedSymbol, botSerial)!;
    return { count: fresh.count, source: 'broker', ageMs: 0 };
  }
  const after = cachedBrokerOpenCount(session, resolvedSymbol, botSerial);
  if (after && after.complete && after.ageMs < 60_000) {
    return { ...after, source: 'cache' };
  }
  if (atLimitReadable(after)) {
    return { ...after!, ageMs: Math.min(after!.posAgeMs, after!.ordAgeMs), source: 'cache' };
  }
  return null;
}

/** Pending broker milik satu seri bot (komentar MiraTrade-BOT-xxx),
 * untuk anti-dobel pemasangan pending antar tab/sesi. */
async function fetchBrokerPendingForSerial(
  session: { tickerAllAccountId: string; apiToken: string },
  resolvedSymbol: string,
  botSerial: string
): Promise<Array<{ side: 'BUY' | 'SELL'; openPrice: number }>> {
  const ordRes = await tickerAllFetchJson(
    `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/orders`,
    session.apiToken,
    { method: 'GET' },
    7000
  ).catch(() => null);
  const rows =
    ordRes && ordRes.ok && ordRes.data && !Array.isArray(ordRes.data)
      ? ((ordRes.data as Record<string, unknown>).orders as unknown[])
      : Array.isArray(ordRes?.data)
        ? ordRes.data
        : null;
  if (!Array.isArray(rows)) return [];
  const orders = normalizeTickerAllOrders(rows);
  setBrokerOpenCache(session, undefined, orders);
  const wantedComment = `MiraTrade-${botSerial}`;
  return orders
    .filter(
      (o) =>
        o.symbol.toUpperCase() === resolvedSymbol.toUpperCase() &&
        o.comment === wantedComment
    )
    .map((o) => ({
      side: o.type.includes('SELL') ? ('SELL' as const) : ('BUY' as const),
      openPrice: o.openPrice,
    }))
    .filter((o) => o.openPrice > 0);
}

// ---------------------------------------------------------------------------
// Masa berlaku langganan vs akun TickerAll.
//
// Sebelumnya kedaluwarsa hanya ditampilkan di UI: sesi TickerAll tetap
// panas (kena biaya pay as you go), bot tetap bisa order, pending bot
// tetap resting di broker. Sekarang server yang menegakkan: profil
// langganan dibaca dari Firestore dengan token pengguna sendiri, order
// dan koneksi baru ditolak saat habis, dan penyapu berkala membatalkan
// pending bot lalu memutus sesi TickerAll. Posisi terbuka tidak ditutup
// paksa; profil akun broker tetap tersimpan untuk Reconnect Broker
// setelah perpanjangan.
// ---------------------------------------------------------------------------
interface CallerSubscriptionState extends SubscriptionExpiryInfo {
  checkedAtMs: number;
}

const callerSubscriptionCache = new Map<
  string,
  { state: CallerSubscriptionState; fetchedAtMs: number }
>();
const SUBSCRIPTION_CACHE_TTL_MS = 15_000;

function applySubscriptionToSessions(uid: string, state: SubscriptionExpiryInfo): void {
  for (const session of exnessSessions.values()) {
    if (session.method !== 'tickerall' || session.uid !== uid) continue;
    session.subscriptionExpiresAtMs = state.expiresAtMs;
    if (state.status !== 'EXPIRED') delete session.subscriptionExpiredCleanupAt;
  }
}

async function fetchCallerSubscription(
  caller: VerifiedFirebaseUser,
  force = false
): Promise<CallerSubscriptionState> {
  // Admin tetap membaca profil aslinya: sebelumnya admin langsung
  // dikembalikan sebagai Basic tanpa baca profil, sehingga Asisten
  // Mira terkunci walau paket pengguna Pro (Pengaturan menampilkan
  // Pro Plan dari profil yang sama).
  const cached = callerSubscriptionCache.get(caller.uid);
  if (!force && cached && Date.now() - cached.fetchedAtMs < SUBSCRIPTION_CACHE_TTL_MS) {
    return cached.state;
  }
  const { projectId, firestoreDatabaseId } = getFirebaseConfig();
  let state: CallerSubscriptionState | null = null;
  if (projectId && firestoreDatabaseId) {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/users/${encodeURIComponent(caller.uid)}`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5000);
    try {
      const res = await fetch(url, {
        method: 'GET',
        signal: controller.signal,
        headers: {
          Authorization: `Bearer ${caller.idToken}`,
          Accept: 'application/json',
        },
      });
      clearTimeout(timer);
      if (res.ok) {
        const raw = (await res.json()) as {
          fields?: Record<
            string,
            { stringValue?: string; integerValue?: string; doubleValue?: number }
          >;
        };
        const f = raw.fields || {};
        const num = (v?: { integerValue?: string; doubleValue?: number }) =>
          v?.doubleValue ?? (v?.integerValue !== undefined ? Number(v.integerValue) : undefined);
        state = {
          ...evaluateSubscriptionExpiry(
            {
              planId: f.planId?.stringValue,
              plan: f.plan?.stringValue,
              planName: f.planName?.stringValue,
              subscriptionPlan: f.subscriptionPlan?.stringValue,
              currentPlan: f.currentPlan?.stringValue,
              billingCycle: f.billingCycle?.stringValue,
              subscriptionExpiresAtMs: num(f.subscriptionExpiresAtMs),
              firstLiveConnectedAtMs: num(f.firstLiveConnectedAtMs),
              basicPromoUsedAtMs: num(f.basicPromoUsedAtMs),
              basicRegularPaidAtMs: num(f.basicRegularPaidAtMs),
            },
            Date.now(),
            caller.isAdmin
          ),
          checkedAtMs: Date.now(),
        };
      }
    } catch {
      clearTimeout(timer);
    }
  }
  if (!state) {
    // Profil tidak terbaca: jangan putus sesi / blokir dari tebakan.
    // Keadaan terakhir yang diketahui tetap dipakai bila ada.
    state = cached?.state ?? {
      ...evaluateSubscriptionExpiry(null, Date.now(), caller.isAdmin),
      checkedAtMs: Date.now(),
    };
  }
  // Gratis Advanced Mira Challenge: peserta aktif naik minimal Advanced
  // sampai freeAdvancedUntilMs, walau profil Firestore masih Basic/habis.
  // Paket berbayar yang lebih tinggi (Pro) tidak diturunkan.
  const challengeGrant = challengeFreeAdvancedActive(caller.uid);
  if (challengeGrant) {
    const rank = { BASIC: 0, ADVANCED: 1, PRO: 2 } as const;
    state = {
      ...state,
      status: 'ACTIVE',
      planId: rank[state.planId] >= rank.ADVANCED && state.status !== 'EXPIRED'
        ? state.planId : 'ADVANCED',
      expiresAtMs: Math.max(state.expiresAtMs || 0, challengeGrant.freeAdvancedUntilMs),
      basicPromoDemoOnly: false,
    };
  }
  callerSubscriptionCache.set(caller.uid, { state, fetchedAtMs: Date.now() });
  applySubscriptionToSessions(caller.uid, state);
  return state;
}

const expiryCleanupInFlight = new Set<string>();

/**
 * Batalkan pending bot lalu putuskan satu akun TickerAll. Posisi terbuka
 * dibiarkan. Gagal baca/batal = sesi dipertahankan untuk dicoba lagi
 * penyapu berkala, bukan diputus meninggalkan pending resting.
 */
async function cleanupExpiredTickerAllAccount(
  tickerAllAccountId: string,
  apiToken: string
): Promise<ExpiryCleanupResult | null> {
  if (!tickerAllAccountId || expiryCleanupInFlight.has(tickerAllAccountId)) return null;
  expiryCleanupInFlight.add(tickerAllAccountId);
  try {
    let detail = await fetchTickerAllAccountDetail(tickerAllAccountId, apiToken, 12000).catch(
      () => null
    );
    if (!detail?.info?.online) {
      // Sesi dingin: pending tetap resting di broker. Hangatkan sekali
      // supaya pending bot bisa dibatalkan sebelum sesi diputus.
      const reconnectRes = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(tickerAllAccountId)}/reconnect`,
        apiToken,
        { method: 'POST', body: JSON.stringify({}) },
        30000
      ).catch(() => null);
      if (reconnectRes?.ok) {
        detail = await fetchTickerAllAccountDetail(tickerAllAccountId, apiToken, 12000).catch(
          () => null
        );
      }
    }
    const online = detail?.info?.online ? detail : null;
    return await cleanupExpiredBrokerSession({
      detail: online
        ? { orders: online.orders, openPositions: online.positions.length }
        : null,
      cancelPending: async (orderId) => {
        const res = await tickerAllFetchJson(
          `/v1/accounts/${encodeURIComponent(tickerAllAccountId)}/orders/${encodeURIComponent(orderId)}`,
          apiToken,
          { method: 'DELETE' },
          15000
        ).catch(() => null);
        return Boolean(res && (res.ok || res.status === 404));
      },
      disconnectSession: async () => {
        const res = await tickerAllFetchJson(
          `/v1/sessions/${encodeURIComponent(tickerAllAccountId)}`,
          apiToken,
          { method: 'DELETE' },
          10000
        ).catch(() => null);
        return Boolean(res && (res.ok || res.status === 404));
      },
    });
  } finally {
    expiryCleanupInFlight.delete(tickerAllAccountId);
  }
}

/** Bersihkan semua sesi TickerAll milik pengguna yang langganannya habis. */
async function cleanupExpiredSessionsForUid(uid: string): Promise<ExpiryCleanupResult[]> {
  const targets = new Map<
    string,
    { keys: string[]; session: Extract<ExnessSession, { method: 'tickerall' }> }
  >();
  for (const [key, session] of exnessSessions.entries()) {
    if (session.method !== 'tickerall' || session.uid !== uid || session.isAdmin) continue;
    const entry = targets.get(session.tickerAllAccountId);
    if (entry) entry.keys.push(key);
    else targets.set(session.tickerAllAccountId, { keys: [key], session });
  }
  const results: ExpiryCleanupResult[] = [];
  let disconnectedAccounts = 0;
  let cancelledPending = 0;
  let openPositionsLeft = 0;
  for (const { keys, session } of targets.values()) {
    // Jeda antarpercobaan pembersihan yang gagal: snapshot/order/lease
    // yang datang beruntun tidak mengulang reconnect TickerAll terus.
    if (
      session.subscriptionExpiredCleanupAt &&
      Date.now() - session.subscriptionExpiredCleanupAt < 60_000
    ) {
      continue;
    }
    const result = await cleanupExpiredTickerAllAccount(
      session.tickerAllAccountId,
      session.apiToken
    );
    if (!result) continue;
    results.push(result);
    cancelledPending += result.cancelledPending;
    openPositionsLeft += result.openPositionsLeft;
    if (result.disconnected) {
      disconnectedAccounts += 1;
      for (const key of keys) unregisterExnessSession(key, uid);
      brokerOpenCacheByAccount.delete(session.tickerAllAccountId);
    } else {
      session.subscriptionExpiredCleanupAt = Date.now();
    }
    console.log(
      `[subscription-expiry] uid=${uid.slice(0, 6)}… akun=#....${session.accountLogin.slice(-4)} pendingBotDibatalkan=${result.cancelledPending} pendingGagal=${result.failedPending} posisiDibiarkan=${result.openPositionsLeft} sesiDiputus=${result.disconnected} detailTidakTerbaca=${result.detailUnavailable}`
    );
  }
  if (disconnectedAccounts > 0) {
    clearBotExecLeasesForUid(uid);
    const expiredBotLabels = waBotContextLabelsForUid(uid);
    for (const bot of demoEngine.getState(uid)?.bots || []) {
      const label = formatWaBotContextLines({ ...bot.config, serial: bot.serial }).join('\n');
      if (label && !expiredBotLabels.includes(label) && expiredBotLabels.length < 3) {
        expiredBotLabels.push(label);
      }
    }
    enqueueWaNotification(uid, 'bot_error', `Bot berhenti karena masa berlaku habis. ${cancelledPending} pending order bot dibatalkan, koneksi broker diputus.${openPositionsLeft > 0 ? ` ${openPositionsLeft} posisi terbuka tidak ditutup paksa.` : ''}${expiredBotLabels.length > 0 ? `\nBot terdampak:\n${expiredBotLabels.join('\n—\n')}` : ''}`, `bot-stop-expired-${uid}`, 24 * 60 * 60_000);
    enqueueWaNotification(uid, 'subscription_expiring', 'Masa berlaku MiraTrade Anda sudah habis. Perpanjang paket lalu Reconnect Broker.', `sub-expired-${uid}`, 24 * 60 * 60_000);
    void sendPushToUser(uid, {
      title: 'Masa berlaku MiraTrade habis',
      body: `Bot berhenti, ${cancelledPending} pending order bot dibatalkan, koneksi Exness diputus. ${openPositionsLeft > 0 ? `${openPositionsLeft} posisi terbuka tidak ditutup paksa. ` : ''}Perpanjang paket lalu Reconnect Broker.`,
      tag: `miratrade-subscription-expired-${uid.slice(0, 6)}`,
      url: '/',
    }).catch(() => null);
  }
  return results;
}

/**
 * Baca langganan pengguna dan, bila habis, bersihkan sesi TickerAll-nya.
 * Mengembalikan keadaan langganan untuk keputusan endpoint pemanggil.
 */
async function enforceCallerSubscription(
  caller: VerifiedFirebaseUser
): Promise<CallerSubscriptionState> {
  const state = await fetchCallerSubscription(caller);
  if (state.status === 'EXPIRED' && !caller.isAdmin) {
    await cleanupExpiredSessionsForUid(caller.uid);
  }
  return state;
}

let subscriptionExpirySweepRunning = false;

/**
 * Penyapu berkala: sesi yang tanggal habisnya sudah diketahui server
 * dibersihkan walau aplikasi pengguna tertutup, supaya sesi TickerAll
 * tidak terus kena biaya pay as you go. Perpanjangan yang dilakukan di
 * aplikasi memperbarui tanggal di sesi lewat snapshot/order berikutnya.
 */
async function sweepExpiredSubscriptions(): Promise<void> {
  if (subscriptionExpirySweepRunning) return;
  subscriptionExpirySweepRunning = true;
  try {
    const now = Date.now();
    const uids = new Set<string>();
    for (const session of exnessSessions.values()) {
      if (
        session.method === 'tickerall' &&
        session.uid &&
        !session.isAdmin &&
        typeof session.subscriptionExpiresAtMs === 'number' &&
        session.subscriptionExpiresAtMs <= now
      ) {
        uids.add(session.uid);
      }
    }
    for (const session of exnessSessions.values()) {
      if (
        session.method === 'tickerall' && session.uid && !session.isAdmin &&
        typeof session.subscriptionExpiresAtMs === 'number' &&
        session.subscriptionExpiresAtMs > now &&
        session.subscriptionExpiresAtMs - now <= 3 * 24 * 60 * 60_000
      ) {
        const days = Math.max(1, Math.ceil((session.subscriptionExpiresAtMs - now) / (24 * 60 * 60_000)));
        enqueueWaNotification(session.uid, 'subscription_expiring', `Paket MiraTrade Anda berakhir dalam ${days} hari. Perpanjang supaya bot tetap jalan.`, `sub-soon-${session.uid}-${days}`, 24 * 60 * 60_000);
      }
    }
    for (const uid of uids) {
      await cleanupExpiredSessionsForUid(uid);
    }
  } finally {
    subscriptionExpirySweepRunning = false;
  }
}

const subscriptionExpirySweepTimer = setInterval(() => {
  void sweepExpiredSubscriptions();
}, 60_000);
subscriptionExpirySweepTimer.unref?.();

// ---------------------------------------------------------------------------
// Penjaga server Maksimal Profit + Maksimal Loss harian (semua akun real
// terhubung yang mengaktifkan batasnya, isolasi per pemilik+akun).
// Aplikasi HP hanya menyinkronkan pengaturan; penegakan di server ini
// jalan walau HP mati. Posisi manual tanpa komentar bot tidak disentuh.
// ---------------------------------------------------------------------------
interface DailyGuardStatus {
  active: boolean;
  locked: boolean;
  hit: 'PROFIT' | 'LOSS' | null;
  dailyPnl: number | null;
  profitLimit: number;
  lossLimit: number;
  currency: string;
  lastCheckAt: number | null;
  readable: boolean;
  dayKey: string;
  lockLimit?: number | null;
  lockPnl?: number | null;
  lockedAt?: number | null;
}
interface DailyGuardStore {
  settings: Record<string, DailyGuardConfig>;
  locks: Record<string, { dayKey: string; hit: 'PROFIT' | 'LOSS'; at: number; notified: boolean; limit?: number; dailyPnl?: number }> ;
  status: Record<string, DailyGuardStatus>;
}
const dailyGuardPath = path.join(demoDataDir, 'daily-guard.json');
function loadDailyGuardStore(): DailyGuardStore {
  try {
    const p = JSON.parse(fs.readFileSync(dailyGuardPath, 'utf8'));
    return { settings: p.settings || {}, locks: p.locks || {}, status: p.status || {} };
  } catch { return { settings: {}, locks: {}, status: {} }; }
}
const dailyGuardStore: DailyGuardStore = loadDailyGuardStore();
function saveDailyGuardStore(): void {
  try {
    fs.mkdirSync(demoDataDir, { recursive: true });
    const tmp = `${dailyGuardPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(dailyGuardStore), { mode: 0o600 });
    fs.renameSync(tmp, dailyGuardPath);
  } catch (err) { console.warn('[daily-guard] simpan gagal', String(err).slice(0, 120)); }
}
const dailyGuardKey = (uid: string, login: string) => `${uid}|${login}`;
function dailyGuardLockedToday(uid: string, login: string): boolean {
  const lock = dailyGuardStore.locks[dailyGuardKey(uid, login)];
  return Boolean(lock && lock.dayKey === wibDayKey(Date.now()));
}
const dailyGuardDealsCache = new Map<string, { at: number; realized: number }>();
const dailyGuardLastCheck = new Map<string, number>();
let dailyGuardRunning = false;

async function runDailyGuardCycle(): Promise<void> {
  if (dailyGuardRunning) return;
  dailyGuardRunning = true;
  try {
    const now = Date.now();
    const targets = new Map<string, Extract<ExnessSession, { method: 'tickerall' }>>();
    for (const session of exnessSessions.values()) {
      if (session.method !== 'tickerall' || !session.uid) continue;
      if (session.accountType !== 'REAL') continue;
      const key = dailyGuardKey(session.uid, session.accountLogin);
      const cfg = dailyGuardStore.settings[key];
      if (!cfg || !dailyGuardActive(cfg)) continue;
      if (!targets.has(key)) targets.set(key, session);
    }
    for (const [key, session] of targets) {
      const cfg = dailyGuardStore.settings[key];
      const uid = session.uid as string;
      // Tanpa posisi bot terbuka cukup cek 60 detik; dengan posisi, tiap siklus 20 detik.
      const last = dailyGuardLastCheck.get(key) || 0;
      const prev = dailyGuardStore.status[key];
      if (now - last < 55_000 && prev && !prev.locked && prev.dailyPnl !== null &&
          Math.abs(prev.dailyPnl) < Math.max(prev.profitLimit, prev.lossLimit) * 0.5) continue;
      dailyGuardLastCheck.set(key, now);
      const detail = await fetchTickerAllAccountDetail(
        session.tickerAllAccountId, session.apiToken, 12000).catch(() => null);
      if (!detail?.info?.online) {
        dailyGuardStore.status[key] = {
          active: true, locked: dailyGuardLockedToday(uid, session.accountLogin),
          hit: dailyGuardStore.locks[key]?.hit ?? null, dailyPnl: prev?.dailyPnl ?? null,
          profitLimit: prev?.profitLimit ?? 0, lossLimit: cfg.maxLossEnabled ? cfg.maxLoss : 0,
          currency: cfg.currency, lastCheckAt: now, readable: false, dayKey: wibDayKey(now),
        };
        continue;
      }
      if (detail.info.currency) session.currency = detail.info.currency;
      const floating = botFloatingPnl(detail.positions);
      let realized: number | null = null;
      const cached = dailyGuardDealsCache.get(key);
      if (cached && now - cached.at < 55_000) realized = cached.realized;
      else {
        const dealsRes = await tickerAllFetchJson(
          `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/deals-history?limit=1000`,
          session.apiToken, { method: 'GET' }, 20000).catch(() => null);
        const rows = dealsRes?.ok && dealsRes.data && !Array.isArray(dealsRes.data)
          ? ((dealsRes.data as Record<string, unknown>).deals as unknown[])
          : Array.isArray(dealsRes?.data) ? dealsRes.data : null;
        if (Array.isArray(rows)) {
          const trades = buildBrokerJournal(
            normalizeTickerAllDeals(rows) as BrokerDeal[],
            new Set(detail.positions.map((p) => p.id)), canonicalizeBrokerSymbol);
          realized = botRealizedToday(trades, now);
          dailyGuardDealsCache.set(key, { at: now, realized });
        }
      }
      if (realized === null) {
        dailyGuardStore.status[key] = {
          active: true, locked: dailyGuardLockedToday(uid, session.accountLogin),
          hit: dailyGuardStore.locks[key]?.hit ?? null, dailyPnl: null,
          profitLimit: 0, lossLimit: cfg.maxLossEnabled ? cfg.maxLoss : 0,
          currency: cfg.currency, lastCheckAt: now, readable: false, dayKey: wibDayKey(now),
        };
        continue;
      }
      const ev = evaluateDailyGuard(cfg, realized, floating, detail.info.balance);
      let alreadyLocked = dailyGuardLockedToday(uid, session.accountLogin);
      if (alreadyLocked && shouldUnlockDailyGuard(dailyGuardStore.locks[key], cfg, ev)) {
        // Panel adalah sumber pengaturan: batas diubah dan P&L belum
        // mencapai batas baru, kunci hari ini dibuka.
        delete dailyGuardStore.locks[key];
        alreadyLocked = false;
        saveDailyGuardStore();
        console.log(`[daily-guard] kunci dibuka uid=${uid.slice(0, 6)}… akun=#....${session.accountLogin.slice(-4)} pnl=${ev.dailyPnl} batasProfit=${ev.profitLimit} batasLoss=${ev.lossLimit} ${cfg.currency}`);
      }
      if (ev.hit || alreadyLocked) {
        const hit = ev.hit || dailyGuardStore.locks[key].hit;
        if (!alreadyLocked) {
          dailyGuardStore.locks[key] = { dayKey: wibDayKey(now), hit, at: now, notified: false, limit: hit === 'LOSS' ? ev.lossLimit : ev.profitLimit, dailyPnl: ev.dailyPnl };
          saveDailyGuardStore();
        }
        // Batalkan pending bot + tutup posisi bot (idempoten; manual selamat).
        for (const orderId of botPendingIds(detail.orders)) {
          await tickerAllFetchJson(
            `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/orders/${encodeURIComponent(orderId)}`,
            session.apiToken, { method: 'DELETE' }, 15000).catch(() => null);
        }
        let closedCount = 0;
        for (const posId of botPositionIds(detail.positions)) {
          const r = await tickerAllFetchJson(
            `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/positions/${encodeURIComponent(posId)}`,
            session.apiToken, { method: 'DELETE' }, 15000).catch(() => null);
          if (r?.ok || r?.status === 404) closedCount += 1;
        }
        const lock = dailyGuardStore.locks[key];
        if (!lock.notified) {
          lock.notified = true; saveDailyGuardStore();
          const label = hit === 'LOSS' ? 'Maksimal Loss' : 'Maksimal Profit';
          const limit = hit === 'LOSS' ? ev.lossLimit : ev.profitLimit;
          console.log(`[daily-guard] ${label} tercapai uid=${uid.slice(0, 6)}… akun=#....${session.accountLogin.slice(-4)} pnl=${ev.dailyPnl} batas=${limit} ${cfg.currency} posisiBotDitutup=${closedCount}`);
          enqueueWaNotification(uid, 'bot_error',
            `${label} harian tercapai di akun #....${session.accountLogin.slice(-4)} (P&L bot hari ini ${ev.dailyPnl} ${cfg.currency}). Penjaga server mengunci bot hari ini dan menutup posisi bot. Posisi manual tidak ditutup. Reset besok 00.00 WIB.`,
            `daily-guard-${key}-${lock.dayKey}`, 24 * 60 * 60_000);
          void sendPushToUser(uid, {
            title: `${label} harian tercapai`,
            body: `Penjaga server mengunci bot akun #....${session.accountLogin.slice(-4)} hari ini. Posisi bot ditutup, posisi manual tidak disentuh.`,
            tag: `miratrade-daily-guard-${lock.dayKey}`, url: '/',
          }).catch(() => null);
        }
      }
      dailyGuardStore.status[key] = {
        active: true, locked: dailyGuardLockedToday(uid, session.accountLogin),
        hit: dailyGuardStore.locks[key]?.dayKey === wibDayKey(now)
          ? dailyGuardStore.locks[key].hit : null,
        dailyPnl: ev.dailyPnl, profitLimit: ev.profitLimit, lossLimit: ev.lossLimit,
        currency: detail.info.currency || cfg.currency, lastCheckAt: now,
        readable: true, dayKey: wibDayKey(now),
        lockLimit: dailyGuardStore.locks[key]?.limit ?? null,
        lockPnl: dailyGuardStore.locks[key]?.dailyPnl ?? null,
        lockedAt: dailyGuardStore.locks[key]?.at ?? null,
      };
    }
    saveDailyGuardStore();
  } finally { dailyGuardRunning = false; }
}
const dailyGuardTimer = setInterval(() => { void runDailyGuardCycle(); }, 20_000);
dailyGuardTimer.unref?.();

// Sinkronisasi pengaturan + status penjaga server untuk akun pemanggil.
app.post('/api/daily-guard/sync', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const accountLogin = String(req.body?.accountLogin || '').replace(/[^0-9]/g, '').slice(0, 20);
  if (!accountLogin) return res.status(400).json({ ok: false, error: 'Akun tidak dikenal.' });
  const key = dailyGuardKey(caller.uid, accountLogin);
  if (req.body?.config) {
    dailyGuardStore.settings[key] = normalizeDailyGuardConfig(
      { ...req.body.config, currency: req.body.currency || req.body.config.currency });
    dailyGuardDealsCache.delete(key);
    dailyGuardLastCheck.delete(key);
    if (!dailyGuardActive(dailyGuardStore.settings[key])) {
      delete dailyGuardStore.locks[key];
    }
    saveDailyGuardStore();
    void runDailyGuardCycle();
  }
  const cfg = dailyGuardStore.settings[key];
  return res.json({
    ok: true,
    guard: dailyGuardStore.status[key] || {
      active: cfg ? dailyGuardActive(cfg) : false,
      locked: dailyGuardLockedToday(caller.uid, accountLogin),
      hit: dailyGuardStore.locks[key]?.hit ?? null, dailyPnl: null,
      profitLimit: cfg?.profitEnabled ? cfg.profitAmount : 0,
      lossLimit: cfg?.maxLossEnabled ? cfg.maxLoss : 0,
      lockLimit: dailyGuardStore.locks[key]?.limit ?? null,
      lockPnl: dailyGuardStore.locks[key]?.dailyPnl ?? null,
      lockedAt: dailyGuardStore.locks[key]?.at ?? null,
      currency: cfg?.currency || 'USD', lastCheckAt: null, readable: false,
      dayKey: wibDayKey(Date.now()),
    },
  });
});



// ---------------------------------------------------------------------------
// Batas aktif EA (deadline) bot real: registry per uid|botId dari client,
// penegakan server walau aplikasi tertutup. Lewat deadline order bot
// ditolak di /api/exness/order, pending bot itu dibatalkan, posisi hanya
// ditutup bila pengguna memilih closeOnDeadline (idempoten per deadline,
// status gagal jujur dan dicoba lagi siklus berikut). Pengingat push/WA
// 15 menit sebelum, sekali per deadline.
// ---------------------------------------------------------------------------
const botDeadlinePath = path.join(demoDataDir, 'bot-deadlines.json');
function loadBotDeadlineStore(): Record<string, BotDeadlineRecord> {
  try {
    const parsed = JSON.parse(fs.readFileSync(botDeadlinePath, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch { return {}; }
}
const botDeadlineStore: Record<string, BotDeadlineRecord> = loadBotDeadlineStore();
function saveBotDeadlineStore(): void {
  try {
    fs.mkdirSync(demoDataDir, { recursive: true });
    const tmp = `${botDeadlinePath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(botDeadlineStore), { mode: 0o600 });
    fs.renameSync(tmp, botDeadlinePath);
  } catch (err) { console.warn('[bot-deadline] simpan gagal', String(err).slice(0, 120)); }
}
const botDeadlineKey = (uid: string, botId: string) => `${uid}|${botId}`;
function botDeadlineRecordFor(uid: string, botId: string): BotDeadlineRecord | null {
  return botDeadlineStore[botDeadlineKey(uid, botId)] || null;
}

app.post('/api/bot-deadline/sync', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const rawBots = Array.isArray(req.body?.bots) ? req.body.bots.slice(0, 50) : [];
  const seen = new Set<string>();
  for (const raw of rawBots) {
    const rec = normalizeBotDeadlineRecord(raw);
    if (!rec) continue;
    const key = botDeadlineKey(caller.uid, rec.botId);
    seen.add(key);
    const prev = botDeadlineStore[key];
    // Pertahankan penanda idempoten hanya untuk deadline yang sama.
    botDeadlineStore[key] = {
      ...rec,
      remindedForMs: prev?.activeUntilMs === rec.activeUntilMs ? prev.remindedForMs : null,
      notifiedForMs: prev?.activeUntilMs === rec.activeUntilMs ? prev.notifiedForMs : null,
      pendingCancelledForMs: prev?.activeUntilMs === rec.activeUntilMs ? prev.pendingCancelledForMs : null,
      closeDoneForMs: prev?.activeUntilMs === rec.activeUntilMs && prev?.closeOnDeadline === rec.closeOnDeadline
        ? prev.closeDoneForMs : null,
      closeStatus: prev?.activeUntilMs === rec.activeUntilMs ? prev.closeStatus : null,
      pendingStatus: prev?.activeUntilMs === rec.activeUntilMs ? prev.pendingStatus : null,
      pendingRemaining: prev?.activeUntilMs === rec.activeUntilMs ? prev.pendingRemaining : null,
      pendingCheckedAt: prev?.activeUntilMs === rec.activeUntilMs ? prev.pendingCheckedAt : null,
    };
  }
  // Bot real yang tidak lagi dilaporkan client (dihapus/pindah demo)
  // dibersihkan supaya registry tidak mengunci bot yang sudah tiada.
  for (const key of Object.keys(botDeadlineStore)) {
    if (key.startsWith(`${caller.uid}|`) && !seen.has(key)) delete botDeadlineStore[key];
  }
  saveBotDeadlineStore();
  void runBotDeadlineCycle();
  return res.json({
    ok: true,
    deadlines: [...seen].map((key) => {
      const r = botDeadlineStore[key];
      return {
        botId: r.botId, activeUntilMs: r.activeUntilMs,
        closeOnDeadline: r.closeOnDeadline, closeStatus: r.closeStatus || null,
        pendingStatus: r.pendingStatus || null,
        pendingRemaining: r.pendingRemaining ?? null,
        passed: botDeadlinePassed(r),
      };
    }),
  });
});

// ---------------------------------------------------------------------------
// Batalkan pending broker saat bot dihentikan manual / kill-switch.
// Hanya pending berkomentar seri bot itu yang dihapus (pending manual
// dan bot lain tidak disentuh), lalu daftar pending dibaca ulang:
// hasil hanya "verified" bila pending seri itu benar hilang di broker.
// Posisi terbuka TIDAK ditutup di jalur ini (kill-switch menutup posisi
// lewat jalurnya sendiri; stop manual membiarkan posisi jalan).
// Sesi broker dicari milik uid pemanggil; bila sesi in-memory hilang,
// akun yang sama dicari di roster TickerAll (login + server, cocok
// tunggal) seperti penjaga deadline.
// ---------------------------------------------------------------------------
app.post('/api/bot-pending/cancel', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const rawBots = Array.isArray(req.body?.bots) ? req.body.bots.slice(0, 25) : [];
  const results: Array<Record<string, unknown>> = [];
  for (const raw of rawBots) {
    const rec = normalizeBotDeadlineRecord(raw);
    if (!rec || !rec.serial) {
      results.push({ botId: String((raw as Record<string, unknown>)?.botId || ''), verified: false, attempted: 0, remaining: null, status: 'seri bot tidak dikenal, pending belum dibatalkan' });
      continue;
    }
    let session = [...exnessSessions.values()].find(
      (x) => x.method === 'tickerall' && x.uid === caller.uid &&
        (!rec.accountLogin || x.accountLogin === rec.accountLogin)
    ) as Extract<ExnessSession, { method: 'tickerall' }> | undefined;
    let brokerAccountId = session?.tickerAllAccountId || '';
    let brokerToken = session?.apiToken || '';
    if (!brokerAccountId && rec.accountLogin) {
      const apiKey = getTickerAllApiKey();
      const roster = apiKey ? await listTickerAllAccounts(apiKey).catch(() => null) : null;
      const last4 = rec.accountLogin.slice(-4);
      const matches = (roster || []).filter((a) =>
        a.accountNumber.replace(/[^0-9]/g, '').endsWith(last4) &&
        (!rec.serverName || a.server.toLowerCase() === rec.serverName.toLowerCase()));
      if (matches.length === 1 && apiKey) {
        brokerAccountId = matches[0].id;
        brokerToken = apiKey;
      } else if (matches.length > 1) {
        results.push({ botId: rec.botId, serial: rec.serial, verified: false, attempted: 0, remaining: null, status: 'akun broker ambigu di TickerAll, pending belum dibatalkan' });
        continue;
      }
    }
    if (!brokerAccountId || !brokerToken) {
      results.push({ botId: rec.botId, serial: rec.serial, verified: false, attempted: 0, remaining: null, status: 'menunggu sesi broker terhubung, pending belum dibatalkan' });
      continue;
    }
    let detail = await fetchTickerAllAccountDetail(brokerAccountId, brokerToken, 12000).catch(() => null);
    if (!detail?.info?.online) {
      const reconnectRes = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(brokerAccountId)}/reconnect`,
        brokerToken, { method: 'POST', body: JSON.stringify({}) }, 30000
      ).catch(() => null);
      if (reconnectRes?.ok) {
        detail = await fetchTickerAllAccountDetail(brokerAccountId, brokerToken, 12000).catch(() => null);
      }
    }
    if (!detail?.info?.online) {
      results.push({ botId: rec.botId, serial: rec.serial, verified: false, attempted: 0, remaining: null, status: 'akun broker belum terbaca, pending belum dibatalkan' });
      continue;
    }
    const fetchPending = async () => {
      const ordRes = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(brokerAccountId)}/orders`,
        brokerToken, { method: 'GET' }, 12000).catch(() => null);
      const rows = ordRes?.ok && ordRes.data && !Array.isArray(ordRes.data)
        ? ((ordRes.data as Record<string, unknown>).orders as unknown[])
        : Array.isArray(ordRes?.data) ? ordRes.data : null;
      return Array.isArray(rows) ? normalizeTickerAllOrders(rows) : null;
    };
    const pendingBefore = await fetchPending();
    if (!pendingBefore) {
      results.push({ botId: rec.botId, serial: rec.serial, verified: false, attempted: 0, remaining: null, status: 'daftar pending broker belum terbaca, pending belum dibatalkan' });
      continue;
    }
    const cancelResult = await cancelSerialPendingVerified(
      pendingBefore, rec.serial,
      async (orderId) => {
        const r = await tickerAllFetchJson(
          `/v1/accounts/${encodeURIComponent(brokerAccountId)}/orders/${encodeURIComponent(orderId)}`,
          brokerToken, { method: 'DELETE' }, 15000).catch(() => null);
        return Boolean(r && (r.ok || r.status === 404));
      },
      fetchPending
    );
    results.push({
      botId: rec.botId, serial: rec.serial,
      verified: cancelResult.verified,
      attempted: cancelResult.attempted,
      remaining: cancelResult.remainingIds.length,
      status: cancelResult.verified
        ? (cancelResult.attempted > 0
          ? `${cancelResult.attempted} pending bot dibatalkan dan terverifikasi hilang di broker`
          : 'tidak ada pending bot di broker (terverifikasi)')
        : `${cancelResult.remainingIds.length} pending bot masih ada di broker, hapus manual di MT5 atau coba lagi`,
    });
    console.log(`[bot-pending] stop ${rec.serial} pendingDibatalkan=${cancelResult.attempted} sisa=${cancelResult.remainingIds.length} verified=${cancelResult.verified}`);
  }
  return res.json({ ok: true, results });
});


// ---------------------------------------------------------------------------
// Kendali EA lewat WhatsApp tahap 1-2 (1 Jan 2027, diskusi pengguna:
// tahap 1 baca status/saldo/posisi/scan, tahap 2 matikan EA/matikan
// semua konfirmasi YA/hapus pending; mengaktifkan EA lewat WA BELUM
// dibuka). Pengguna chat dari nomor pribadi terdaftar (terverifikasi
// OTP di Pengaturan) ke nomor MiraHub-nya sendiri; MiraHub meneruskan
// perintah bertanda tangan HMAC ke webhook di bawah; balasan dikirim
// dari nomor MiraHub pelanggan ke nomor pribadi itu (kuota WA
// pelanggan terpotong per balasan sukses, seperti notifikasi).
// Chat grup ditolak, nomor tak terdaftar ditolak, semua tercatat log
// audit tanpa nomor penuh. Posisi terbuka tidak pernah ditutup jalur
// ini; matikan EA = tombstone (entry baru ditolak server + klien
// berhenti di heartbeat lease berikut) + pending bot dibatalkan
// terverifikasi.
// ---------------------------------------------------------------------------

/** Kirim balasan kendali ke nomor pribadi pemilik lewat MiraHub-nya. */
async function sendWaToNumber(
  uid: string,
  record: WaUserRecord,
  to: string,
  message: string,
  idempotencyKey: string,
  interactive?: ReturnType<typeof waControlOwnerMenuInteractive>
): Promise<{ ok: boolean; status: string; message: string }> {
  const creds = miraHubCredentialsOf(record);
  if (!creds) {
    return { ok: false, status: 'unavailable', message: 'Koneksi MiraHub belum tersedia.' };
  }
  try {
    const { httpStatus, data } = await miraHubFetch('/api/integrations/send-whatsapp', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${creds.apiKey}`,
      },
      body: { to, message: message.slice(0, 3900), idempotencyKey, kind: 'miratrade_wa_control', ...(interactive ? { interactive } : {}) },
    });
    const rawStatus = data?.status || (data?.ok ? 'sent' : '');
    const outcome = mapMiraHubSendStatus(rawStatus, httpStatus, data?.message);
    return { ok: outcome.ok, status: outcome.status, message: outcome.message };
  } catch {
    return { ok: false, status: 'error', message: 'MiraHub tidak terjangkau.' };
  }
}

function waControlAudit(uid: string, sender: string, command: string, outcome: string, detail = ''): void {
  console.log(formatWaControlAuditLine({
    atMs: Date.now(), uid, senderMasked: maskWaNumber(sender), command, outcome, detail,
  }));
  try {
    fs.mkdirSync(waDataDir, { recursive: true });
    fs.appendFileSync(
      path.join(waDataDir, 'wa-control-audit.log'),
      `${new Date().toISOString()} uid=${uid} dari=${maskWaNumber(sender)} perintah=${command} hasil=${outcome}${detail ? ` ${detail.replace(/\s+/g, ' ').slice(0, 200)}` : ''}\n`,
      { mode: 0o600 }
    );
  } catch {
    // Log audit file gagal tidak menggagalkan perintah; console tetap ada.
  }
}

interface WaControlBot extends WaActiveBotCandidate {
  accountLogin: string;
}

function waControlAccountLabel(
  accountType: string,
  accountLogin: string
): string {
  const masked = accountLogin ? ` •••${accountLogin.slice(-4)}` : '';
  if (accountType === 'REAL') return `AKUN REAL${masked}`;
  if (accountType === 'TRIAL' || accountType === 'DEMO') return `Akun demo Exness${masked}`;
  return masked ? `Akun${masked}` : 'Akun broker';
}

/**
 * Bot aktif sumber yang sama dengan aplikasi: lease eksekutor
 * heartbeat masih hidup (bot broker real/demo Exness yang sedang
 * dieksekusi aplikasi) + bot demo server yang running. Registri
 * deadline dan konteks WA historis hanya metadata nama/seri/akun;
 * bot lama di sana TIDAK terhitung aktif (bug 1 Jan 2027: status
 * WA 2 aktif BOT-002/BOT-003 padahal aplikasi 0/25). Tombstone
 * dan deadline lewat tidak aktif.
 */
function waControlBots(uid: string): WaControlBot[] {
  const candidates: WaControlBot[] = [];
  const now = Date.now();
  for (const [key, lease] of Object.entries(botExecGuard.leases)) {
    if (lease.uid !== uid || lease.expiresAt <= now) continue;
    const keyParts = key.split('|');
    const leaseSymbol = (lease as { symbol?: string }).symbol || keyParts[keyParts.length - 1] || '';
    const sessionKey = (lease as { sessionKey?: string }).sessionKey
      || keyParts.slice(1, -1).join('|');
    const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
    const sessionLogin = session && session.method === 'tickerall' ? session.accountLogin : '';
    for (const botId of lease.botIds || []) {
      const rec = botDeadlineRecordFor(uid, botId);
      const ctx = waBotContexts[uid]?.[botId]
        || (rec?.serial ? waBotContexts[uid]?.[rec.serial] : undefined);
      const serial = rec?.serial
        || String(ctx?.label || '').match(/BOT-\d{3,4}/)?.[0]
        || '';
      const accountLogin = rec?.accountLogin || sessionLogin || '';
      candidates.push({
        botId,
        serial,
        name: ctx?.strategyName || rec?.name || ctx?.label.split('\n')[0] || serial || botId,
        symbol: leaseSymbol,
        accountLogin,
        accountLabel: waControlAccountLabel(session?.accountType || '', accountLogin),
        source: 'lease',
        leaseExpiresAtMs: lease.expiresAt,
        tombstoned: Boolean(botExecGuard.tombstones[uid]?.[botId]),
        deadlineMs: rec?.activeUntilMs || null,
      });
    }
  }
  const demoState = demoEngine.getState(uid);
  for (const bot of demoState?.bots || []) {
    candidates.push({
      botId: bot.id,
      serial: '',
      name: bot.config?.strategyName || bot.config?.name || bot.id,
      symbol: bot.config?.symbol || '',
      accountLogin: '',
      accountLabel: 'Akun demo MiraTrade',
      source: 'demo',
      running: bot.running === true,
      tombstoned: Boolean(botExecGuard.tombstones[uid]?.[bot.id]),
      deadlineMs: null,
    });
  }
  return selectWaActiveBots(candidates, now) as WaControlBot[];
}

/**
 * Bot dikenal untuk hapus pending: bot aktif + registri deadline
 * (pending bot yang baru dihentikan tetap bisa dibersihkan lewat
 * WA). Ini bukan daftar aktif dan tidak dipakai EA status.
 */
function waControlKnownBots(uid: string): WaControlBot[] {
  const byId = new Map<string, WaControlBot>();
  for (const bot of waControlBots(uid)) byId.set(bot.botId, bot);
  for (const [key, rec] of Object.entries(botDeadlineStore)) {
    if (!key.startsWith(`${uid}|`) || byId.has(rec.botId)) continue;
    byId.set(rec.botId, {
      botId: rec.botId,
      serial: rec.serial || '',
      name: rec.name || rec.serial || rec.botId,
      symbol: '',
      accountLogin: rec.accountLogin || '',
      accountLabel: waControlAccountLabel('', rec.accountLogin || ''),
      source: 'lease',
      leaseExpiresAtMs: null,
      tombstoned: Boolean(botExecGuard.tombstones[uid]?.[rec.botId]),
      deadlineMs: rec.activeUntilMs || null,
    });
  }
  return [...byId.values()];
}

function waControlTombstone(uid: string, bots: WaControlBot[]): void {
  for (const bot of bots) {
    if (bot.source === 'demo') {
      try { demoEngine.removeBot(uid, bot.botId); } catch { /* tombstone tetap */ }
    }
  }
  if (!botExecGuard.tombstones[uid]) botExecGuard.tombstones[uid] = {};
  for (const bot of bots) {
    if (bot.botId) botExecGuard.tombstones[uid][bot.botId] = Date.now();
  }
  for (const lease of Object.values(botExecGuard.leases)) {
    if (lease.uid === uid) {
      lease.botIds = lease.botIds.filter((id) => !bots.some((b) => b.botId === id));
    }
  }
  persistBotExecGuard();
}

/** Batalkan pending broker satu seri bot, terverifikasi hilang. */
async function waControlCancelPending(
  uid: string,
  bot: WaControlBot
): Promise<{ verified: boolean; attempted: number; status: string }> {
  if (bot.source === 'demo') {
    return { verified: true, attempted: 0, status: 'bot demo, tidak ada pending broker' };
  }
  if (!bot.serial) return { verified: false, attempted: 0, status: 'seri bot tidak dikenal' };
  const session = [...exnessSessions.values()].find(
    (x) => x.method === 'tickerall' && x.uid === uid &&
      (!bot.accountLogin || x.accountLogin === bot.accountLogin)
  ) as Extract<ExnessSession, { method: 'tickerall' }> | undefined;
  // Sesi hilang sesudah restart: akun tersimpan pemilik dicocokkan
  // tunggal ke roster (sama seperti EA saldo), bukan langsung gagal.
  let brokerAccountId = session?.tickerAllAccountId || '';
  let brokerToken = session?.apiToken || '';
  if (!brokerAccountId && bot.accountLogin) {
    const apiKey = getTickerAllApiKey();
    const roster = apiKey ? await listTickerAllAccounts(apiKey).catch(() => null) : null;
    const matched = roster ? selectWaRosterAccount(roster, bot.accountLogin) : null;
    if (matched && apiKey) {
      brokerAccountId = matched.id;
      brokerToken = apiKey;
    }
  }
  if (!brokerAccountId || !brokerToken) {
    return { verified: false, attempted: 0, status: 'sesi broker belum terhubung, pending belum dibatalkan' };
  }
  const fetchPending = async () => {
    const ordRes = await tickerAllFetchJson(
      `/v1/accounts/${encodeURIComponent(brokerAccountId)}/orders`,
      brokerToken, { method: 'GET' }, 12000
    ).catch(() => null);
    const rows = ordRes?.ok && ordRes.data && !Array.isArray(ordRes.data)
      ? ((ordRes.data as Record<string, unknown>).orders as unknown[])
      : Array.isArray(ordRes?.data) ? ordRes.data : null;
    return Array.isArray(rows) ? normalizeTickerAllOrders(rows) : null;
  };
  const before = await fetchPending();
  if (!before) return { verified: false, attempted: 0, status: 'daftar pending broker belum terbaca' };
  const result = await cancelSerialPendingVerified(
    before, bot.serial,
    async (orderId) => {
      const r = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(brokerAccountId)}/orders/${encodeURIComponent(orderId)}`,
        brokerToken, { method: 'DELETE' }, 15000
      ).catch(() => null);
      return Boolean(r && (r.ok || r.status === 404));
    },
    fetchPending
  );
  return {
    verified: result.verified,
    attempted: result.attempted,
    status: result.verified
      ? (result.attempted > 0 ? `${result.attempted} pending dibatalkan terverifikasi` : 'tidak ada pending (terverifikasi)')
      : `${result.remainingIds.length} pending masih ada di broker`,
  };
}

interface WaBrokerAccountRef {
  tickerAllAccountId: string;
  apiToken: string;
  accountLogin: string;
  accountType: 'REAL' | 'TRIAL';
  currency: string;
}

/**
 * Akun broker pemilik untuk EA saldo/posisi/status. Sesi in-memory
 * hilang sesudah restart server padahal aplikasi masih menampilkan
 * akun terhubung (bug 1 Jan 2027: EA saldo bilang belum terhubung
 * padahal saldo aplikasi Rp476.883). Pemulihan sama seperti feed
 * LIVE: identitas akun tersimpan server milik uid ini (registri
 * deadline bot + pengaturan Maksimal Loss; superadmin juga sesi
 * akun real LIVE) dicocokkan TUNGGAL ke roster TickerAll, lalu
 * reconnect bila dingin. Akun pengguna lain tidak pernah dibuka:
 * tanpa identitas tersimpan milik uid, tidak ada akun yang dibaca.
 */
async function waControlBrokerAccounts(uid: string): Promise<WaBrokerAccountRef[]> {
  const refs = new Map<string, WaBrokerAccountRef>();
  for (const session of exnessSessions.values()) {
    if (session.method !== 'tickerall' || session.uid !== uid) continue;
    refs.set(session.tickerAllAccountId, {
      tickerAllAccountId: session.tickerAllAccountId,
      apiToken: session.apiToken,
      accountLogin: session.accountLogin,
      accountType: session.accountType,
      currency: session.currency || '',
    });
  }
  if (refs.size > 0) return [...refs.values()].slice(0, 4);

  // Superadmin: sesi akun real LIVE (roster) adalah akunnya sendiri.
  if (scannerChannelStore.state.adminUid && uid === scannerChannelStore.state.adminUid) {
    const live = await resolveMiraLiveRealSession().catch(() => null);
    if (live) {
      refs.set(live.tickerAllAccountId, {
        tickerAllAccountId: live.tickerAllAccountId,
        apiToken: live.apiToken,
        accountLogin: live.accountLogin,
        accountType: 'REAL',
        currency: live.currency || 'IDR',
      });
    }
  }

  const known = new Map<string, { login: string; serverName: string }>();
  for (const [key, rec] of Object.entries(botDeadlineStore)) {
    if (!key.startsWith(`${uid}|`) || !rec.accountLogin) continue;
    known.set(rec.accountLogin, { login: rec.accountLogin, serverName: rec.serverName || '' });
  }
  const guardPrefix = `${uid}|`;
  for (const key of Object.keys(dailyGuardStore.settings)) {
    if (!key.startsWith(guardPrefix)) continue;
    const login = key.slice(guardPrefix.length);
    if (login && !known.has(login)) known.set(login, { login, serverName: '' });
  }
  if (known.size === 0) return [...refs.values()].slice(0, 4);

  const apiKey = getTickerAllApiKey();
  const roster = apiKey ? await listTickerAllAccounts(apiKey).catch(() => null) : null;
  if (!apiKey || !roster) return [...refs.values()].slice(0, 4);
  for (const { login, serverName } of known.values()) {
    const matched = selectWaRosterAccount(roster, login, serverName);
    if (!matched || refs.has(matched.id)) continue;
    refs.set(matched.id, {
      tickerAllAccountId: matched.id,
      apiToken: apiKey,
      accountLogin: login,
      accountType: matched.isDemo === false ? 'REAL' : 'TRIAL',
      currency: '',
    });
  }
  return [...refs.values()].slice(0, 4);
}

async function waControlAccountLines(uid: string, mode: 'balance' | 'positions'): Promise<string> {
  const accounts = await waControlBrokerAccounts(uid);
  if (accounts.length === 0) {
    return 'Akun broker belum terhubung di server. Buka aplikasi MiraTrade dan Reconnect Broker dulu.';
  }
  const lines: string[] = [];
  for (const account of accounts) {
    let detail = await fetchTickerAllAccountDetail(account.tickerAllAccountId, account.apiToken, 12000).catch(() => null);
    if (!detail?.info?.online) {
      const reconnectRes = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(account.tickerAllAccountId)}/reconnect`,
        account.apiToken, { method: 'POST', body: JSON.stringify({}) }, 30000
      ).catch(() => null);
      if (reconnectRes?.ok) {
        detail = await fetchTickerAllAccountDetail(account.tickerAllAccountId, account.apiToken, 12000).catch(() => null);
      }
    }
    const isReal = detail?.isDemo === false || account.accountType === 'REAL';
    const label = `${isReal ? 'AKUN REAL' : 'Akun demo'} •••${String(account.accountLogin || '').slice(-4)}`;
    if (!detail?.info?.online) {
      lines.push(`${label}: belum terbaca (koneksi dingin). Reconnect Broker di aplikasi.`);
      continue;
    }
    const cur = detail.info.currency || account.currency || 'USD';
    // Posisi otoritatif endpoint /positions (detail akun kadang tidak
    // membawa daftar posisi, sama seperti feed LIVE).
    let positions = detail.positions;
    const posRes = await tickerAllFetchJson(
      `/v1/accounts/${encodeURIComponent(account.tickerAllAccountId)}/positions`,
      account.apiToken, { method: 'GET' }, 12000
    ).catch(() => null);
    const posRows = posRes?.ok && posRes.data && !Array.isArray(posRes.data)
      ? ((posRes.data as Record<string, unknown>).positions as unknown[])
      : Array.isArray(posRes?.data) ? posRes.data : null;
    if (Array.isArray(posRows)) positions = normalizeTickerAllPositions(posRows);
    if (mode === 'balance') {
      lines.push(
        `${label}\nSaldo ${formatWaMoney(detail.info.balance, cur)} · Ekuitas ${formatWaMoney(detail.info.equity, cur)} · Margin ${formatWaMoney(detail.info.margin, cur)} · Posisi terbuka ${positions.length}`
      );
    } else if (positions.length === 0) {
      lines.push(`${label}: tidak ada posisi terbuka.`);
    } else {
      lines.push(`${label}: ${positions.length} posisi terbuka`);
      for (const pos of positions.slice(0, 10)) {
        const serial = String(pos.comment || '').match(/MiraTrade-(BOT-\d{3,4})/)?.[1] || '';
        const ea = serial ? liveFeedEaNameForSerial(uid, serial) : null;
        lines.push(
          `• ${canonicalizeBrokerSymbol(pos.symbol) || pos.symbol} ${pos.type.includes('SELL') ? 'SELL' : 'BUY'} ${pos.volume} lot @ ${pos.openPrice} · floating ${formatWaMoney(pos.unrealizedProfit, cur)}${ea ? ` · ${ea}` : serial ? ` · ${serial}` : ''}`
        );
      }
    }
  }
  return lines.join('\n');
}

async function waControlScanText(uid: string, symbolRaw: string): Promise<string> {
  const result = await runMarketScanForUid(uid, symbolRaw);
  if ('error' in result) return `Scan ${symbolRaw}: ${result.error}`;
  const scan = result.scan;
  if (!scan.ok) return `Scan ${symbolRaw}: ${scan.error}`;
  const suitable = scan.suitableCategories.map((c) => c.category).join(', ') || '-';
  const avoid = scan.avoidCategories.map((c) => c.category).join(', ') || '-';
  return [
    `🔎 Scan Pasar ${symbolRaw} (candle broker Exness via TickerAll)`,
    `Rezim: ${scan.regimeLabel} · arah ${scan.direction} · keyakinan ${scan.confidenceLabel} ${scan.confidenceScore}/100 (kesepakatan indikator, bukan peluang menang)`,
    scan.summary,
    `Kategori cocok: ${suitable}`,
    `Dihindari: ${avoid}`,
    'Bukan sinyal buy/sell, bukan janji profit. Uji demo dulu.',
  ].join('\n');
}

async function waControlExecute(
  uid: string,
  record: WaUserRecord,
  sender: string,
  text: string
): Promise<{ reply: string; command: string; outcome: string; interactive?: ReturnType<typeof waControlOwnerMenuInteractive> }> {
  const cmd = parseWaControlCommand(text);
  if (!cmd) return { reply: '', command: 'none', outcome: 'bukan_perintah' };
  const bots = waControlBots(uid);
  const alive = bots.filter((b) => !b.tombstoned);
  switch (cmd.kind) {
    case 'owner_menu':
      return { reply: waControlHelpText(), command: 'owner_menu', outcome: 'ok', interactive: waControlOwnerMenuInteractive() };
    case 'help':
      return { reply: waControlHelpText(), command: 'help', outcome: 'ok', interactive: waControlOwnerMenuInteractive() };
    case 'stop_menu': {
      if (alive.length === 0) {
        return { reply: '⏹ Matikan EA\nTidak ada EA aktif. Sama seperti di aplikasi: 0 EA berjalan.', command: 'stop_menu', outcome: 'kosong' };
      }
      return {
        reply: `⏹ Matikan EA\nEA aktif:\n${alive.map((b) => formatWaActiveBotLine(b)).join('\n')}\n\nBalas:\n• EA matikan <BOT-xxx> — matikan satu EA + hapus pending-nya\n• EA matikan semua — matikan semua (minta konfirmasi YA)\nPosisi terbuka tidak ditutup.`,
        command: 'stop_menu', outcome: 'ok',
      };
    }
    case 'unknown':
      return { reply: `Perintah tidak dikenal.\n\n${waControlHelpText()}`, command: 'unknown', outcome: 'ok' };
    case 'activate_refused':
      return {
        reply: 'Mengaktifkan EA lewat WA belum dibuka demi keamanan uang asli. Aktifkan dari aplikasi MiraTrade. Lewat WA bisa: EA status, EA saldo, EA posisi, EA scan, EA matikan, EA hapus pending.',
        command: 'activate', outcome: 'ditolak_tahap3',
      };
    case 'status': {
      const posText = await waControlAccountLines(uid, 'positions');
      const botLines = alive.length
        ? alive.map((b) => formatWaActiveBotLine(b, b.deadlineMs ? `aktif s.d. ${formatWibDateTime(b.deadlineMs)}` : ''))
        : ['Tidak ada EA aktif. Sama seperti di aplikasi: 0 EA berjalan.'];
      return {
        reply: `🤖 Status EA (${alive.length} aktif)\n${botLines.join('\n')}\n\n${posText}`,
        command: 'status', outcome: 'ok',
      };
    }
    case 'balance':
      return { reply: `💰 Saldo\n${await waControlAccountLines(uid, 'balance')}`, command: 'balance', outcome: 'ok' };
    case 'positions':
      return { reply: `📊 Posisi\n${await waControlAccountLines(uid, 'positions')}`, command: 'positions', outcome: 'ok' };
    case 'scan':
      return { reply: await waControlScanText(uid, cmd.symbol), command: `scan_${cmd.symbol}`, outcome: 'ok' };
    case 'stop_one': {
      const target = cmd.target.toLowerCase();
      const matches = alive.filter((b) =>
        b.serial.toLowerCase() === target || b.name.toLowerCase().includes(target));
      if (matches.length === 0) {
        return { reply: `EA "${cmd.target}" tidak ditemukan di EA aktif. Ketik EA status untuk daftarnya.`, command: 'stop_one', outcome: 'tidak_ditemukan' };
      }
      if (matches.length > 1) {
        return {
          reply: `Ada ${matches.length} EA cocok "${cmd.target}":\n${matches.map((b) => formatWaActiveBotLine(b)).join('\n')}\nSebut seri persisnya, mis. EA matikan ${matches[0].serial}.`,
          command: 'stop_one', outcome: 'ambigu',
        };
      }
      const bot = matches[0];
      waControlTombstone(uid, [bot]);
      const pending = await waControlCancelPending(uid, bot);
      return {
        reply: `⏹ EA dimatikan: ${bot.serial} ${bot.name} (${bot.accountLabel}). Entry baru ditolak server; aplikasi berhenti di heartbeat berikut.\nPending: ${pending.status}.\nPosisi terbuka tidak ditutup.`,
        command: 'stop_one', outcome: pending.verified ? 'ok' : 'pending_belum_terverifikasi',
      };
    }
    case 'stop_all_request': {
      if (alive.length === 0) {
        return { reply: 'Tidak ada EA aktif. Sama seperti di aplikasi: 0 EA berjalan.', command: 'stop_all', outcome: 'kosong' };
      }
      record.controlPendingConfirm = { action: 'stop_all', expiresAtMs: Date.now() + WA_CONTROL_CONFIRM_TTL_MS };
      waStore.set(uid, record);
      return {
        reply: `⚠️ Matikan SEMUA ${alive.length} EA aktif?\n${alive.map((b) => formatWaActiveBotLine(b)).join('\n')}\nPending bot dibatalkan, posisi terbuka TIDAK ditutup.\nBalas YA dalam 5 menit untuk lanjut, atau BATAL.`,
        command: 'stop_all_request', outcome: 'menunggu_konfirmasi',
      };
    }
    case 'confirm_yes': {
      const state = waControlConfirmState(record.controlPendingConfirm);
      record.controlPendingConfirm = null;
      waStore.set(uid, record);
      if (state !== 'waiting') {
        return { reply: 'Tidak ada permintaan matikan semua yang menunggu (atau sudah kedaluwarsa). Ketik EA matikan semua dulu.', command: 'confirm_yes', outcome: state };
      }
      waControlTombstone(uid, alive);
      const results: string[] = [];
      for (const bot of alive) {
        const pending = await waControlCancelPending(uid, bot);
        results.push(`• ${bot.serial || bot.name} (${bot.accountLabel}): ${pending.status}`);
      }
      return {
        reply: `⏹ Semua EA dimatikan (${alive.length}). Entry baru ditolak server.\n${results.join('\n')}\nPosisi terbuka tidak ditutup.`,
        command: 'stop_all', outcome: 'ok',
      };
    }
    case 'confirm_no': {
      const had = waControlConfirmState(record.controlPendingConfirm) === 'waiting';
      record.controlPendingConfirm = null;
      waStore.set(uid, record);
      return {
        reply: had ? 'Dibatalkan. EA tetap jalan seperti sebelumnya.' : 'Tidak ada permintaan yang menunggu.',
        command: 'confirm_no', outcome: had ? 'dibatalkan' : 'none',
      };
    }
    case 'cancel_pending': {
      const target = cmd.target.toLowerCase();
      const known = waControlKnownBots(uid);
      const targets = target
        ? known.filter((b) => b.serial.toLowerCase() === target || b.name.toLowerCase().includes(target))
        : known;
      if (targets.length === 0) {
        return { reply: 'Tidak ada bot yang dikenal server untuk pending-nya.', command: 'cancel_pending', outcome: 'kosong' };
      }
      const results: string[] = [];
      for (const bot of targets) {
        const pending = await waControlCancelPending(uid, bot);
        results.push(`• ${bot.serial || bot.name} (${bot.accountLabel}): ${pending.status}`);
      }
      return {
        reply: `🧹 Hapus pending bot\n${results.join('\n')}\nPending manual dan posisi terbuka tidak disentuh.`,
        command: 'cancel_pending', outcome: 'ok',
      };
    }
    default:
      return { reply: waControlHelpText(), command: 'help', outcome: 'ok' };
  }
}

/**
 * Webhook dari MiraHub: body {from, text, isGroup, messageId}.
 * Identitas tenant dari apiKey koneksi aplikasi yang cocok dengan
 * kredensial tersimpan; tanda tangan HMAC webhookSecret atas raw body
 * wajib cocok. Grup ditolak; pengirim wajib nomor pemilik terverifikasi
 * OTP dan kendali aktif. Balasan dikirim dari nomor MiraHub pelanggan.
 */
// Anti-dobel: pesan WA yang sama bisa sampai lewat dua jalur
// (device tenant MiraHub + nomor sistem AI CS) dengan messageId
// deterministik yang sama. Jalur pertama yang mengeksekusi; jalur
// kedua dijawab handled=true tanpa balasan kedua. Entri dihapus
// bila balasan pertama gagal terkirim agar jalur lain bisa mencoba.
const waControlSeenMessages = new Map<string, number>();

async function handleWaControlWebhook(
  rawBody: string,
  signature: string
): Promise<{ status: number; body: Record<string, unknown> }> {
  let payload: Record<string, unknown>;
  try { payload = JSON.parse(rawBody); } catch {
    return { status: 400, body: { ok: false, error: 'Body tidak valid.' } };
  }
  const from = normalizeWaNumber(payload.from) || '';
  const text = String(payload.text || '').slice(0, 500);
  const isGroup = payload.isGroup === true || String(payload.from || '').includes('@g.us');
  // Identitas tenant dibuktikan tanda tangan HMAC webhookSecret
  // koneksi aplikasi MiraTrade tenant itu: cari record yang secret-nya
  // memverifikasi raw body. MiraHub hanya menyimpan hash apiKey,
  // jadi apiKey plaintext tidak pernah dikirim ke sini.
  let foundUid = '';
  let foundRecord: WaUserRecord | null = null;
  const given = Buffer.from(signature || '');
  for (const [uid, record] of waStore.entries()) {
    const creds = miraHubCredentialsOf(record);
    if (!creds?.webhookSecret) continue;
    const expected = Buffer.from(
      `sha256=${createHmac('sha256', creds.webhookSecret).update(rawBody).digest('hex')}`
    );
    if (expected.length === given.length && timingSafeEqual(expected, given)) {
      foundUid = uid; foundRecord = record; break;
    }
  }
  if (!foundUid || !foundRecord) {
    return { status: 401, body: { ok: false, error: 'Tanda tangan tidak valid.' } };
  }
  if (isGroup) {
    waControlAudit(foundUid, from || '0', 'webhook', 'grup_ditolak');
    return { status: 200, body: { ok: true, handled: false, reason: 'grup_ditolak' } };
  }
  const cmd = parseWaControlCommand(text);
  if (!cmd) return { status: 200, body: { ok: true, handled: false, reason: 'bukan_perintah' } };
  const ownerNumber = foundRecord.controlNumberEnc
    ? decryptWaValueAny(foundRecord.controlNumberEnc)
    : null;
  if (!foundRecord.controlEnabled || !ownerNumber || !from || ownerNumber !== from) {
    waControlAudit(foundUid, from || '0', cmd.kind, 'nomor_tidak_terdaftar');
    return { status: 200, body: { ok: true, handled: false, reason: 'nomor_tidak_terdaftar' } };
  }
  // YA/BATAL hanya kendali EA bila ada matikan-semua menunggu;
  // selain itu bukan perintah (mis. konfirmasi invoice pemilik di
  // nomor sistem) dan AI CS yang menangani.
  if (
    (cmd.kind === 'confirm_yes' || cmd.kind === 'confirm_no')
    && waControlConfirmState(foundRecord.controlPendingConfirm) !== 'waiting'
  ) {
    return { status: 200, body: { ok: true, handled: false, reason: 'bukan_konfirmasi_ea' } };
  }
  const dedupeKey = waControlDedupeKey(foundUid, payload.messageId);
  if (dedupeKey) {
    const nowMs = Date.now();
    for (const [k, at] of waControlSeenMessages) {
      if (nowMs - at > WA_CONTROL_DEDUPE_TTL_MS) waControlSeenMessages.delete(k);
    }
    if (waControlSeenMessages.has(dedupeKey)) {
      waControlAudit(foundUid, from, cmd.kind, 'duplikat_ditahan');
      return { status: 200, body: { ok: true, handled: true, command: cmd.kind, outcome: 'duplikat', replied: false } };
    }
    waControlSeenMessages.set(dedupeKey, nowMs);
  }
  const { reply, command, outcome, interactive } = await waControlExecute(foundUid, foundRecord, from, text);
  foundRecord.controlLastCommandAtMs = Date.now();
  waStore.set(foundUid, foundRecord);
  let sent = false;
  if (reply) {
    const messageId = String(payload.messageId || Date.now()).replace(/[^A-Za-z0-9._:-]/g, '').slice(0, 60);
    let outcomeSend = await sendWaToNumber(
      foundUid, foundRecord, from, reply,
      waIdempotencyKey(foundUid, 'wa_control', `reply-${messageId}-${command}`),
      interactive
    );
    if (!outcomeSend.ok && interactive) {
      // Jalur tidak mendukung list interaktif: kirim ulang teks
      // bernomor saja sebagai cadangan, pemilik tetap bisa balas 1-6.
      outcomeSend = await sendWaToNumber(
        foundUid, foundRecord, from, reply,
        waIdempotencyKey(foundUid, 'wa_control', `reply-${messageId}-${command}-teks`)
      );
    }
    sent = outcomeSend.ok;
    if (!sent) {
      if (dedupeKey) waControlSeenMessages.delete(dedupeKey);
      waControlAudit(foundUid, from, command, 'balasan_gagal', outcomeSend.status);
    }
  }
  waControlAudit(foundUid, from, command, outcome);
  return { status: 200, body: { ok: true, handled: true, command, outcome, replied: sent } };
}

// --- Pengaturan nomor pemilik: OTP pertama kali, ganti, hapus. ---
app.post('/api/wa-control/otp/request', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const purpose = req.body?.purpose === 'remove' ? 'remove' : 'register';
  const record = (await loadWaRecord(caller)) ?? emptyWaRecord();
  await ensureMiraHubCredentials(caller, record);
  const existing = record.controlNumberEnc ? decryptWaValueAny(record.controlNumberEnc) : null;
  const number = purpose === 'remove' ? existing : normalizeWaNumber(req.body?.number);
  if (!number) {
    return res.status(400).json({
      ok: false,
      error: purpose === 'remove'
        ? 'Belum ada nomor pemilik terdaftar.'
        : 'Nomor WhatsApp tidak valid. Gunakan format 08xx.',
    });
  }
  if (!miraHubCredentialsOf(record)) {
    return res.status(503).json({ ok: false, error: 'Koneksi MiraHub belum tersedia. Pairing WhatsApp MiraHub dulu di hub.era5758.biz.id.' });
  }
  // Cegah kirim ganda (dobel-klik / dua perangkat): OTP pending yang
  // sama dan baru terkirim <60 detik tidak dibuatkan kode baru, kode
  // lama tetap sah dan UI menampilkan kolom verifikasi.
  const pendingNumber = record.controlOtpNumberEnc ? decryptWaValueAny(record.controlOtpNumberEnc) : null;
  const lastOtpSentAtMs = Math.max(0, ...(record.controlOtpSentAtMs || []));
  if (
    record.controlOtpHash && pendingNumber === number &&
    (record.controlOtpPurpose || 'register') === purpose &&
    Number(record.controlOtpExpiresAtMs || 0) > Date.now() &&
    Date.now() - lastOtpSentAtMs < 60_000
  ) {
    const { payload } = await waSettingsPayload(caller);
    return res.json({
      ok: true, ...payload, alreadySent: true,
      message: `Kode OTP sudah terkirim ke WhatsApp ${maskWaNumber(number)}. Masukkan kode itu di kolom verifikasi.`,
    });
  }
  if (!waControlOtpCanSend(record.controlOtpSentAtMs)) {
    return res.status(429).json({ ok: false, error: 'Kode OTP terlalu sering diminta. Tunggu sampai 1 jam dari kode pertama.' });
  }
  const code = String(Math.floor(100000 + Math.random() * 900000));
  record.controlOtpHash = hashWaCode(caller.uid, number, code);
  record.controlOtpNumberEnc = encryptWaSecret(number, waEncryptionSecret());
  record.controlOtpNumberMasked = maskWaNumber(number);
  record.controlOtpPurpose = purpose;
  record.controlOtpExpiresAtMs = Date.now() + WA_CONTROL_OTP_TTL_MS;
  record.controlOtpAttempts = 0;
  record.controlOtpSentAtMs = [...(record.controlOtpSentAtMs || []), Date.now()];
  await saveWaRecord(caller, record);
  const sent = await sendWaToNumber(
    caller.uid, record, number,
    `Kode verifikasi kendali EA MiraTrade: ${code}\nBerlaku 10 menit. Jangan berikan kode ini ke siapa pun. Bila bukan Anda yang meminta, abaikan.`,
    waIdempotencyKey(caller.uid, 'wa_control_otp', `otp-${Date.now()}`)
  );
  if (!sent.ok) {
    return res.status(502).json({ ok: false, error: `Kode OTP gagal terkirim (${sent.message}). Pastikan WhatsApp MiraHub sudah pairing.` });
  }
  waControlAudit(caller.uid, number, `otp_${purpose}`, 'terkirim');
  const { payload } = await waSettingsPayload(caller);
  return res.json({ ok: true, ...payload, message: `Kode OTP terkirim ke WhatsApp ${maskWaNumber(number)} dari nomor MiraHub Anda.` });
});

app.post('/api/wa-control/otp/verify', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const code = String(req.body?.code || '').replace(/\D/g, '').slice(0, 6);
  const record = (await loadWaRecord(caller)) ?? emptyWaRecord();
  const pendingNumber = record.controlOtpNumberEnc ? decryptWaValueAny(record.controlOtpNumberEnc) : null;
  const matches = Boolean(
    pendingNumber && code.length === 6 && record.controlOtpHash &&
    waCodeMatches(caller.uid, pendingNumber, code, record.controlOtpHash)
  );
  const check = waControlOtpCheckState({
    hasPending: Boolean(record.controlOtpHash && pendingNumber),
    expiresAtMs: record.controlOtpExpiresAtMs,
    attempts: record.controlOtpAttempts,
    matches,
  });
  if (!check.ok) {
    if (check.reason === 'mismatch') {
      record.controlOtpAttempts = (record.controlOtpAttempts || 0) + 1;
      await saveWaRecord(caller, record);
    }
    const message = check.reason === 'none'
      ? 'Belum ada kode OTP yang menunggu. Minta kode dulu.'
      : check.reason === 'expired'
        ? 'Kode OTP kedaluwarsa. Minta kode baru.'
        : check.reason === 'too_many'
          ? 'Percobaan OTP habis. Minta kode baru.'
          : `Kode OTP salah. Sisa percobaan ${check.attemptsLeft}.`;
    return res.status(400).json({ ok: false, error: message });
  }
  const purpose = record.controlOtpPurpose || 'register';
  record.controlOtpHash = undefined;
  record.controlOtpNumberEnc = undefined;
  record.controlOtpNumberMasked = undefined;
  record.controlOtpPurpose = undefined;
  record.controlOtpExpiresAtMs = undefined;
  record.controlOtpAttempts = undefined;
  if (purpose === 'remove') {
    record.controlEnabled = false;
    record.controlNumberEnc = undefined;
    record.controlNumberMasked = undefined;
    record.controlVerifiedAtMs = undefined;
    record.controlPendingConfirm = null;
  } else {
    record.controlNumberEnc = encryptWaSecret(pendingNumber as string, waEncryptionSecret());
    record.controlNumberMasked = maskWaNumber(pendingNumber as string);
    record.controlVerifiedAtMs = Date.now();
    record.controlEnabled = true;
    record.controlPendingConfirm = null;
  }
  await saveWaRecord(caller, record);
  waControlAudit(caller.uid, pendingNumber as string, `otp_${purpose}`, 'terverifikasi');
  const { payload } = await waSettingsPayload(caller);
  return res.json({
    ok: true, ...payload,
    message: purpose === 'remove'
      ? 'Nomor pemilik dihapus. Perintah WA tidak lagi dikenali.'
      : `Nomor ${maskWaNumber(pendingNumber as string)} terverifikasi. Chat perintah EA ke nomor MiraHub Anda dari nomor itu.`,
  });
});

app.post('/api/wa-control/settings', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const record = (await loadWaRecord(caller)) ?? emptyWaRecord();
  if (typeof req.body?.enabled === 'boolean') {
    if (req.body.enabled && !record.controlNumberEnc) {
      return res.status(400).json({ ok: false, error: 'Daftarkan dan verifikasi OTP nomor pemilik dulu.' });
    }
    record.controlEnabled = req.body.enabled;
    if (!req.body.enabled) record.controlPendingConfirm = null;
    await saveWaRecord(caller, record);
  }
  const { payload } = await waSettingsPayload(caller);
  return res.json({ ok: true, ...payload });
});

let botDeadlineRunning = false;
async function runBotDeadlineCycle(): Promise<void> {
  if (botDeadlineRunning) return;
  botDeadlineRunning = true;
  try {
    const now = Date.now();
    let dirty = false;
    for (const [key, rec] of Object.entries(botDeadlineStore)) {
      if (!rec.activeUntilMs) continue;
      const uid = key.slice(0, key.indexOf('|'));
      const label = `${rec.serial || rec.botId}${rec.name ? ` "${rec.name}"` : ''}`;
      if (deadlineReminderDue(rec, rec.remindedForMs, now)) {
        rec.remindedForMs = rec.activeUntilMs;
        dirty = true;
        const msg = `⏰ Bot ${label} berhenti entry baru 15 menit lagi (deadline ${formatWibDateTime(rec.activeUntilMs)}). Posisi terbuka ${rec.closeOnDeadline ? 'akan ditutup saat deadline sesuai pilihan Anda' : 'tidak ditutup paksa'}.`;
        enqueueWaNotification(uid, 'bot_error', msg,
          `bot-deadline-remind-${key}-${rec.activeUntilMs}`, 24 * 60 * 60_000);
        void sendPushToUser(uid, {
          title: 'Deadline EA 15 menit lagi', body: msg,
          tag: `miratrade-deadline-remind-${rec.botId}-${rec.activeUntilMs}`, url: '/',
        }).catch(() => null);
      }
      if (!botDeadlinePassed(rec, now)) continue;
      // Pending broker diperiksa SETIAP siklus selama deadline lewat,
      // bukan sekali pakai: pending yang belum terlihat di bacaan
      // pertama (detail akun basi/kosong, baru muncul di MT5, sesi
      // baru tersambung) tetap dibatalkan sebelum sempat terpicu.
      // Bug 1 Jan 2027: penanda pendingCancelledForMs sekali pakai
      // membuat pending resting lolos sampai masuk posisi 01.40 WIB.
      const needClose = rec.closeOnDeadline && rec.closeDoneForMs !== rec.activeUntilMs;
      // Cari sesi broker akun bot ini; bila aplikasi tertutup/server
      // restart sesi in-memory hilang, cari akun yang sama di roster
      // TickerAll (login 4 digit terakhir + server bila diketahui,
      // hanya bila cocok tunggal) supaya pending tetap dibatalkan.
      let session = [...exnessSessions.values()].find(
        (x) => x.method === 'tickerall' && x.uid === uid &&
          (!rec.accountLogin || x.accountLogin === rec.accountLogin)
      ) as Extract<ExnessSession, { method: 'tickerall' }> | undefined;
      let brokerAccountId = session?.tickerAllAccountId || '';
      let brokerToken = session?.apiToken || '';
      if (!brokerAccountId && rec.accountLogin) {
        const apiKey = getTickerAllApiKey();
        const roster = apiKey ? await listTickerAllAccounts(apiKey).catch(() => null) : null;
        const last4 = rec.accountLogin.slice(-4);
        const matches = (roster || []).filter((a) =>
          a.accountNumber.replace(/[^0-9]/g, '').endsWith(last4) &&
          (!rec.serverName || a.server.toLowerCase() === rec.serverName.toLowerCase()));
        if (matches.length === 1 && apiKey) {
          brokerAccountId = matches[0].id;
          brokerToken = apiKey;
        } else if (matches.length > 1) {
          if (rec.pendingStatus !== 'akun broker ambigu di TickerAll, pending belum dibatalkan') {
            rec.pendingStatus = 'akun broker ambigu di TickerAll, pending belum dibatalkan';
            dirty = true;
          }
          continue;
        }
      }
      if (!brokerAccountId || !brokerToken) {
        if (rec.pendingStatus !== 'menunggu sesi broker terhubung, pending belum dibatalkan') {
          rec.pendingStatus = 'menunggu sesi broker terhubung, pending belum dibatalkan';
          dirty = true;
        }
        continue;
      }
      let detail = await fetchTickerAllAccountDetail(
        brokerAccountId, brokerToken, 12000).catch(() => null);
      if (!detail?.info?.online) {
        // Sesi dingin: pending tetap resting di broker. Hangatkan
        // sekali per siklus supaya bisa dibaca dan dibatalkan.
        const reconnectRes = await tickerAllFetchJson(
          `/v1/accounts/${encodeURIComponent(brokerAccountId)}/reconnect`,
          brokerToken, { method: 'POST', body: JSON.stringify({}) }, 30000
        ).catch(() => null);
        if (reconnectRes?.ok) {
          detail = await fetchTickerAllAccountDetail(
            brokerAccountId, brokerToken, 12000).catch(() => null);
        }
      }
      if (!detail?.info?.online) {
        if (rec.pendingStatus !== 'akun broker belum terbaca, pending dicoba lagi otomatis') {
          rec.pendingStatus = 'akun broker belum terbaca, pending dicoba lagi otomatis';
          dirty = true;
        }
        continue;
      }
      // Daftar pending otoritatif dari endpoint /orders (detail akun
      // bisa tidak membawa orders); gagal baca = jujur belum selesai.
      const fetchPending = async () => {
        const ordRes = await tickerAllFetchJson(
          `/v1/accounts/${encodeURIComponent(brokerAccountId)}/orders`,
          brokerToken, { method: 'GET' }, 12000).catch(() => null);
        const rows = ordRes?.ok && ordRes.data && !Array.isArray(ordRes.data)
          ? ((ordRes.data as Record<string, unknown>).orders as unknown[])
          : Array.isArray(ordRes?.data) ? ordRes.data : null;
        return Array.isArray(rows) ? normalizeTickerAllOrders(rows) : null;
      };
      const pendingBefore = await fetchPending();
      if (!pendingBefore) {
        if (rec.pendingStatus !== 'daftar pending broker belum terbaca, dicoba lagi otomatis') {
          rec.pendingStatus = 'daftar pending broker belum terbaca, dicoba lagi otomatis';
          dirty = true;
        }
        continue;
      }
      const cancelResult = await cancelSerialPendingVerified(
        pendingBefore, rec.serial,
        async (orderId) => {
          const r = await tickerAllFetchJson(
            `/v1/accounts/${encodeURIComponent(brokerAccountId)}/orders/${encodeURIComponent(orderId)}`,
            brokerToken, { method: 'DELETE' }, 15000).catch(() => null);
          return Boolean(r && (r.ok || r.status === 404));
        },
        fetchPending
      );
      rec.pendingCheckedAt = now;
      rec.pendingRemaining = cancelResult.remainingIds.length;
      if (cancelResult.verified) {
        rec.pendingCancelledForMs = rec.activeUntilMs;
        rec.pendingStatus = cancelResult.attempted > 0
          ? `${cancelResult.attempted} pending bot dibatalkan dan terverifikasi hilang di broker`
          : 'tidak ada pending bot di broker (terverifikasi)';
      } else {
        rec.pendingStatus = `${cancelResult.remainingIds.length} pending bot masih ada di broker, pembatalan dicoba lagi otomatis`;
        console.warn(`[bot-deadline] ${label} pending broker masih ${cancelResult.remainingIds.length} sesudah DELETE, dicoba lagi siklus berikut`);
      }
      dirty = true;
      let closedCount = 0;
      let closeFailed = false;
      if (needClose) {
        for (const posId of serialPositionIds(detail.positions, rec.serial)) {
          const r = await tickerAllFetchJson(
            `/v1/accounts/${encodeURIComponent(brokerAccountId)}/positions/${encodeURIComponent(posId)}`,
            brokerToken, { method: 'DELETE' }, 15000).catch(() => null);
          if (r?.ok || r?.status === 404) closedCount += 1;
          else closeFailed = true;
        }
        if (!closeFailed) {
          rec.closeDoneForMs = rec.activeUntilMs;
          rec.closeStatus = closedCount > 0
            ? `${closedCount} posisi ditutup saat deadline`
            : 'tidak ada posisi bot saat deadline';
        } else {
          rec.closeStatus = 'penutupan posisi gagal sebagian, dicoba lagi otomatis';
        }
        dirty = true;
      }
      if (rec.notifiedForMs !== rec.activeUntilMs &&
          cancelResult.verified &&
          (!rec.closeOnDeadline || rec.closeDoneForMs === rec.activeUntilMs)) {
        rec.notifiedForMs = rec.activeUntilMs;
        dirty = true;
        const msg = `⏰ Deadline bot ${label} lewat (${formatWibDateTime(rec.activeUntilMs)}): tidak entry baru, pending bot dibatalkan dan terverifikasi hilang di broker. ${rec.closeOnDeadline ? `Posisi bot ditutup sesuai pilihan Anda (${rec.closeStatus || 'selesai'}).` : 'Posisi terbuka tidak ditutup paksa.'} Ubah jam di kartu bot untuk mengaktifkan lagi.`;
        enqueueWaNotification(uid, 'bot_error', msg,
          `bot-deadline-passed-${key}-${rec.activeUntilMs}`, 24 * 60 * 60_000);
        void sendPushToUser(uid, {
          title: 'Deadline EA lewat', body: msg,
          tag: `miratrade-deadline-passed-${rec.botId}-${rec.activeUntilMs}`, url: '/',
        }).catch(() => null);
        console.log(`[bot-deadline] ${label} lewat deadline close=${rec.closeOnDeadline} pendingDibatalkan=${cancelResult.attempted} ditutup=${closedCount} status=${rec.closeStatus || '-'}`);
      }
    }
    if (dirty) saveBotDeadlineStore();
  } finally { botDeadlineRunning = false; }
}
const botDeadlineTimer = setInterval(() => { void runBotDeadlineCycle(); }, 20_000);
botDeadlineTimer.unref?.();

// ---------------------------------------------------------------------------
// Mira Challenge 30 Hari: status, ikut, dan penyapu aktivasi deposit/
// kedaluwarsa pendaftaran/WD/ekuitas/selesai. Penyapu berkala (60 detik)
// dan pembacaan status memeriksa saldo pendaftar menunggu deposit:
// mencapai minimum -> aktif otomatis; lewat 3 hari -> kedaluwarsa.
// Deteksi WD dari GET /v1/accounts/:id/balance-operations TickerAll
// (type withdrawal terpisah dari deal trading; deposit ulang tidak
// menutup WD karena transaksinya tetap tercatat).
// ---------------------------------------------------------------------------
function challengePublicView(r: ChallengeRecord | null, nowMs = Date.now()) {
  if (!r) return null;
  const pending = r.status === 'PENDING_DEPOSIT';
  const notStarted = pending || r.status === 'EXPIRED';
  const equity = r.lastEquity ?? r.initialBalance;
  return {
    status: r.status,
    dayNumber: notStarted ? 0
      : Math.min(CHALLENGE_DAYS, Math.max(1, challengeDayNumber(r.startAtMs, nowMs))),
    remainingDays: notStarted ? CHALLENGE_DAYS
      : challengeRemainingDays(r.startAtMs, nowMs),
    currency: r.currency,
    initialBalance: r.initialBalance,
    equity,
    dailyPnl: r.lastDailyPnl ?? null,
    progressPct: !notStarted && r.initialBalance > 0
      ? Number((((equity - r.initialBalance) / r.initialBalance) * 100).toFixed(2)) : 0,
    freeAdvancedUntilMs: r.freeAdvancedUntilMs,
    startAtMs: r.startAtMs,
    endAtMs: r.endAtMs,
    registeredAtMs: r.registeredAtMs ?? null,
    depositDeadlineMs: r.depositDeadlineMs ?? null,
    depositWindowDays: CHALLENGE_DEPOSIT_WINDOW_DAYS,
    depositRemainingMs: challengeDepositRemainingMs(r, nowMs),
    minBalance: challengeMinBalanceFor(r.currency),
    currentBalance: r.lastBalance ?? r.initialBalance,
    // Kekurangan persis dari saldo terbaca (bukan ekuitas/floating):
    // aktivasi dinilai dari saldo, jadi angka inilah yang harus
    // didepositkan. 0 = sudah mencapai minimum.
    shortfall: (() => { const min = challengeMinBalanceFor(r.currency);
      const bal = r.lastBalance ?? r.initialBalance;
      return min === null ? null : Math.max(0, Math.round((min - bal) * 100) / 100); })(),
    currentEquity: r.lastEquity ?? null,
    floatingPnl: r.lastFloating ?? null,
    lastCheckedAtMs: r.lastCheckedAtMs ?? null,
    balanceUnreadable: Boolean(r.balanceUnreadable),
    activatedAtMs: r.activatedAtMs ?? null,
    discountEntitled: Boolean(r.discountEntitled) &&
      !(r as ChallengeRecord & { discountUsedAtMs?: number }).discountUsedAtMs,
    discountPriceIdr: CHALLENGE_DISCOUNT_PRICE_IDR,
    dailyLossLimit: r.dailyLossLimit,
    dailyProfitLimit: r.dailyProfitLimit,
    equityStopLevel: r.equityStopLevel,
    wdDetectedAtMs: r.wdDetectedAtMs ?? null,
    wdAmount: r.wdAmount ?? null,
    report: r.report ? {
      finalEquity: r.report.finalEquity,
      totalPnl: r.report.totalPnl,
      totalPnlPct: r.initialBalance > 0 && r.report.totalPnl !== null
        ? Number(((r.report.totalPnl / r.initialBalance) * 100).toFixed(2)) : 0,
      daysCompleted: r.report.daysElapsed,
      completedWithoutWd: r.status === 'COMPLETED',
      outcome: r.report.outcome,
    } : null,
  };
}
function challengeSessionFor(uid: string, accountLogin?: string) {
  for (const session of exnessSessions.values()) {
    if (session.method !== 'tickerall' || session.uid !== uid) continue;
    if (accountLogin && session.accountLogin !== accountLogin) continue;
    return session;
  }
  return null;
}
let challengeCycleRunning = false;
/** Penegak batas harian challenge: penjaga server Maksimal Loss/Profit. */
function applyChallengeDailyGuard(record: ChallengeRecord): void {
  dailyGuardStore.settings[dailyGuardKey(record.uid, record.accountLogin)] =
    normalizeDailyGuardConfig({
      enabled: true, unit: 'USD', usd: record.dailyProfitLimit,
      maxLossEnabled: true, maxLoss: record.dailyLossLimit,
      currency: record.currency,
    });
  saveDailyGuardStore();
}
/**
 * Pendaftar menunggu deposit: baca saldo akun real terhubung; mencapai
 * minimum -> aktivasi (gratis Advanced + penjaga harian mulai), lewat
 * batas 3 hari -> kedaluwarsa dan kuota lepas. Akun belum terhubung /
 * saldo belum terbaca sebelum batas = tetap menunggu, tidak ditebak.
 */
async function evaluatePendingChallengeRecord(r: ChallengeRecord): Promise<void> {
  if (r.status !== 'PENDING_DEPOSIT') return;
  const session = challengeSessionFor(r.uid, r.accountLogin);
  let balance: number | null = null;
  let equity: number | null = null;
  if (session && session.accountType === 'REAL') {
    const detail = await fetchTickerAllAccountDetail(
      session.tickerAllAccountId, session.apiToken, 12000).catch(() => null);
    if (detail?.info?.online && detail.isDemo !== true && detail.info.isDemo !== true &&
        (detail.info.currency || '').toUpperCase() === r.currency) {
      balance = detail.info.balance;
      equity = Number.isFinite(detail.info.equity) ? detail.info.equity : null;
    }
  }
  const ev = evaluatePendingDeposit(r, { nowMs: Date.now(), balance });
  ev.record.lastCheckedAtMs = Date.now();
  ev.record.balanceUnreadable = balance === null;
  if (equity !== null && balance !== null) {
    ev.record.lastEquity = equity;
    ev.record.lastFloating = Math.round((equity - balance) * 100) / 100;
  }
  const idx = challengeStore.records.findIndex((x) => x.uid === r.uid);
  if (idx >= 0) challengeStore.records[idx] = ev.record;
  saveChallengeStore();
  if (!ev.changed) return;
  callerSubscriptionCache.delete(r.uid);
  console.log(`[challenge] uid=${r.uid.slice(0, 6)}… status=${ev.status} alasan=${ev.reasonCode}`);
  if (ev.status === 'ACTIVE') {
    applyChallengeDailyGuard(ev.record);
    void runDailyGuardCycle();
  }
  const title = ev.status === 'ACTIVE'
    ? 'Challenge aktif: deposit terverifikasi'
    : 'Pendaftaran challenge kedaluwarsa';
  const body = ev.status === 'ACTIVE'
    ? 'Saldo mencapai modal minimum. Mira Challenge 30 hari dan gratis Advanced aktif mulai hari ini. Jangan WD sebelum hari ke-30 selesai.'
    : 'Batas deposit 3 hari lewat tanpa saldo minimum terverifikasi, pendaftaran kedaluwarsa dan kuota lepas. Hak gratis Anda tidak terbakar, boleh daftar lagi.';
  enqueueWaNotification(r.uid, 'bot_error', `${title}. ${body}`,
    `challenge-${r.uid}-${ev.status}`, 30 * 24 * 60 * 60_000);
  void sendPushToUser(r.uid, {
    title, body, tag: `miratrade-challenge-${ev.status}`, url: '/',
  }).catch(() => null);
}
async function evaluateChallengeRecord(r: ChallengeRecord): Promise<void> {
  if (r.status === 'PENDING_DEPOSIT') return evaluatePendingChallengeRecord(r);
  if (r.status !== 'ACTIVE') return;
  const session = challengeSessionFor(r.uid, r.accountLogin);
  if (!session) return; // akun belum terhubung: tidak menebak, coba siklus berikut
  const detail = await fetchTickerAllAccountDetail(
    session.tickerAllAccountId, session.apiToken, 12000).catch(() => null);
  if (!detail?.info?.online) return;
  const opsRes = await tickerAllFetchJson(
    `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/balance-operations?limit=200`,
    session.apiToken, { method: 'GET' }, 20000).catch(() => null);
  const ops = opsRes?.ok ? normalizeBalanceOperations(opsRes.data) : [];
  const guardStatus = dailyGuardStore.status[dailyGuardKey(r.uid, r.accountLogin)];
  const ev = evaluateChallenge(r, {
    nowMs: Date.now(),
    equity: detail.info.equity,
    dailyPnl: guardStatus?.dailyPnl ?? undefined,
    ops,
  });
  const idx = challengeStore.records.findIndex((x) => x.uid === r.uid);
  if (idx >= 0) challengeStore.records[idx] = ev.record;
  saveChallengeStore();
  if (ev.changed) {
    callerSubscriptionCache.delete(r.uid);
    console.log(`[challenge] uid=${r.uid.slice(0, 6)}… status=${ev.status} alasan=${ev.reasonCode}`);
    const title = ev.status === 'DISQUALIFIED_WD'
      ? 'Challenge gugur: WD terdeteksi'
      : ev.status === 'STOPPED_EQUITY'
        ? 'Challenge berhenti: ekuitas mencapai batas evaluasi'
        : 'Challenge 30 hari selesai';
    const body = ev.status === 'DISQUALIFIED_WD'
      ? 'Withdrawal terdeteksi sebelum hari ke-30. Challenge gugur dan gratis Advanced dicabut hari ini.'
      : ev.status === 'STOPPED_EQUITY'
        ? 'Ekuitas mencapai 50% modal awal. Challenge berhenti untuk evaluasi terbuka; hasil apa adanya tercatat di panel.'
        : 'Selamat, 30 hari selesai tanpa WD. Anda berhak diskon 80% Advanced bulan berikutnya (Rp118.000) di halaman Paket.';
    enqueueWaNotification(r.uid, 'bot_error', `${title}. ${body}`,
      `challenge-${r.uid}-${ev.status}`, 30 * 24 * 60 * 60_000);
    void sendPushToUser(r.uid, {
      title, body, tag: `miratrade-challenge-${ev.status}`, url: '/',
    }).catch(() => null);
  }
}
async function runChallengeCycle(): Promise<void> {
  if (challengeCycleRunning) return;
  challengeCycleRunning = true;
  try {
    for (const r of [...challengeStore.records]) {
      if (r.status === 'ACTIVE' || r.status === 'PENDING_DEPOSIT') {
        await evaluateChallengeRecord(r).catch(() => null);
      }
    }
  } finally { challengeCycleRunning = false; }
}
const challengeTimer = setInterval(() => { void runChallengeCycle(); }, 60_000);
challengeTimer.unref?.();


// ---------------------------------------------------------------------------
// Mira Autopilot Pro — Co-pilot + Autopilot Demo (1 Jan 2027).
//
// Khusus Pro ditegakkan server, kuota 120 keputusan Astra/bulan terkunci,
// GPT Astra 6 dipanggil backend tanpa MCP (env OPENAI_AUTOPILOT_MODEL,
// default gpt-6-astra; API key env OPENAI_API_KEY yang sudah ada).
// Mode Real tampil terkunci dan TIDAK ada jalur eksekusi real di sini:
// eksekusi hanya bot demo MiraTrade (demoEngine) sesudah risk gate lolos.
// Scheduler hemat: cek engine tiap 5 menit, Astra hanya awal jendela
// sesi / rezim berubah / permintaan pengguna, tetap dalam kuota.
// ---------------------------------------------------------------------------

const autopilotStore = new AutopilotStore(demoDataDir);
const autopilotInFlight = new Set<string>();

function autopilotAudit(record: AutopilotUserRecord, kind: string, detail: string): void {
  record.audit.push({ atMs: Date.now(), kind, detail: detail.slice(0, 500) });
}

/** Preset aktif mengikuti mode: Real memakai preset Real terpisah,
 *  preset Demo longgar tidak pernah terbawa ke akun real. */
function apPreset(record: AutopilotUserRecord): AutopilotPreset {
  return record.mode === 'real' ? record.realPreset : record.preset;
}
function apScanState(record: AutopilotUserRecord): AutopilotAutoScanState {
  return record.mode === 'real' ? record.realAutoScan : record.autoScan;
}
function apLabel(record: AutopilotUserRecord): string {
  return record.mode === 'real' ? 'AKUN REAL' : 'akun demo';
}

/** Akses Autopilot dari paket terakhir terverifikasi di record. */
function apAccess(record: AutopilotUserRecord, nowMs = Date.now()) {
  const planExpired = Boolean(record.planExpiresAtMs && nowMs > record.planExpiresAtMs);
  return autopilotAccess(record, record.planId, planExpired, nowMs);
}

function autopilotTrialView(record: AutopilotUserRecord, planId: string, planExpired: boolean) {
  const trial = sanitizeAutopilotTrial(record.trial);
  const access = autopilotAccess(record, planId as never, planExpired);
  const summary = trial ? {
    decisions: record.decisions.filter((d) => d.atMs >= trial.claimedAtMs && d.quotaCharged).length,
    activations: record.decisions.filter((d) => d.atMs >= trial.claimedAtMs && d.decision.action === 'activate' && (d.status === 'executed' || d.status === 'approved_executed')).length,
    holds: record.decisions.filter((d) => d.atMs >= trial.claimedAtMs && d.decision.action === 'hold').length,
    journalEvaluated: record.journal.filter((j) => j.atMs >= trial.claimedAtMs && j.verdict && j.verdict !== 'waiting').length,
  } : null;
  return {
    planId,
    eligible: planId === 'ADVANCED' && !planExpired && !trial,
    slotsPerMonth: AUTOPILOT_TRIAL_SLOTS_PER_MONTH,
    slotsRemaining: autopilotStore.trialSlotsRemaining(),
    slotsUsedThisMonth: autopilotStore.trialSlotsUsed(),
    trialDays: AUTOPILOT_TRIAL_DAYS,
    trialDecisions: AUTOPILOT_TRIAL_DECISIONS,
    trialMaxPositions: AUTOPILOT_TRIAL_MAX_POSITIONS,
    claimed: Boolean(trial),
    active: access.trialActive,
    ended: access.trialEnded,
    claimedAtMs: trial?.claimedAtMs || null,
    expiresAtMs: trial?.expiresAtMs || null,
    daysLeft: access.trialDaysLeft,
    quotaUsed: trial?.quotaUsed || 0,
    quotaRemaining: access.quotaRemaining,
    topupBalance: access.topupRemaining,
    endReason: trial?.endReason || null,
    summary,
  };
}

/** Hentikan EA autopilot (kill-switch/trial berakhir): desired dicabut,
 *  pending bot dibatalkan terverifikasi, posisi terbuka TIDAK ditutup
 *  paksa, bot manual tidak disentuh. */
async function stopAutopilotBots(record: AutopilotUserRecord, note: string): Promise<string[]> {
  record.enabled = false;
  cancelWaitingAutopilotTriggers(record, note);
  const demoState = demoEngine.getState(record.uid);
  const stopped: string[] = [];
  for (const botId of [...record.autopilotBotIds]) {
    if ((demoState?.bots || []).some((b) => b.id === botId)) {
      demoEngine.removeBot(record.uid, botId);
      stopped.push(botId);
    }
  }
  record.autopilotBotIds = [];
  record.autoScan.knownBotIds = [];
  record.autoScan.nextScanAtMs = 0;
  const realBots = [...record.realBots];
  record.realBots = [];
  record.realAutoScan.knownBotIds = [];
  record.realAutoScan.nextScanAtMs = 0;
  const realNote = realBots.length ? await cancelAutopilotRealPending(record, realBots) : '';
  for (const bot of realBots) stopped.push(bot.botId);
  for (const botId of stopped) finishAutopilotThesis(record, botId, `${note} Posisi terbuka tidak ditutup paksa.`);
  for (const entry of record.decisions) {
    if (entry.status === 'pending_approval') entry.status = 'expired';
  }
  if (realNote) autopilotAudit(record, 'pending_dibatalkan', `[AKUN REAL] ${realNote}`);
  return stopped;
}

/** Akhiri trial bila waktunya (7 hari/30 keputusan/paket berakhir):
 *  autopilot dimatikan server. Upgrade Pro: trial ditutup sebagai
 *  upgraded_pro TANPA mematikan autopilot (lanjut kuota Pro). */
async function endAutopilotTrialIfNeeded(
  record: AutopilotUserRecord,
  planId: string,
  planExpired: boolean,
  nowMs = Date.now()
): Promise<boolean> {
  const reason = autopilotTrialEndReason(record, planId as never, planExpired, nowMs);
  if (!reason || !record.trial) return false;
  record.trial.endedAtMs = nowMs;
  record.trial.endReason = reason;
  if (reason === 'upgraded_pro') {
    autopilotAudit(record, 'trial_upgrade_pro', 'Trial Advanced selesai karena upgrade ke Pro; Autopilot lanjut memakai kuota Pro 120/bulan, tidak dobel.');
    autopilotStore.save(record);
    return true;
  }
  const label = reason === 'expired' ? `masa trial ${AUTOPILOT_TRIAL_DAYS} hari habis`
    : reason === 'quota_exhausted' ? `kuota trial ${AUTOPILOT_TRIAL_DECISIONS} keputusan Astra habis`
    : 'paket Advanced berakhir/berubah';
  const stopped = await stopAutopilotBots(record, `Trial Advanced berakhir (${label}); trigger menunggu dibatalkan.`);
  autopilotAudit(record, 'trial_berakhir',
    `Trial Advanced Mira Autopilot berakhir: ${label}. Autopilot dimatikan server, ${stopped.length} EA autopilot dihentikan, pending bot dibatalkan terverifikasi, posisi terbuka tidak ditutup paksa, bot manual tidak disentuh. Lanjutkan di Pro (${AUTOPILOT_QUOTA_PER_MONTH} keputusan/bulan).`);
  autopilotStore.save(record);
  notifyAutopilotWa(record,
    `Trial Advanced Mira Autopilot berakhir (${label}). Autopilot dimatikan, pending bot dibatalkan, posisi terbuka tidak ditutup paksa. Ringkasan trial ada di chat Mira; lanjutkan di Pro untuk ${AUTOPILOT_QUOTA_PER_MONTH} keputusan/bulan.`,
    `autopilot-trial-ended-${record.trial.claimedAtMs}`);
  return true;
}

/** Tahap 4 Mira Belajar: jurnal keputusan dinilai sesudah 24 jam,
 *  skor + pelajaran deterministik, radar multi-pair (default mati),
 *  laporan WA mingguan. Tidak mengubah preset/posisi pengguna. */
function ensureAutopilotJournal(record: AutopilotUserRecord): void {
  record.journal = backfillJournal(record.decisions, sanitizeJournal(record.journal));
}

function autopilotLearningView(record: AutopilotUserRecord) {
  ensureAutopilotJournal(record);
  const now = Date.now();
  const access = apAccess(record, now);
  return {
    score: scoreJournal(
      record.journal, now,
      access.kind === 'trial' ? (record.trial?.quotaUsed || 0) : record.quotaUsed,
      access.quotaTotal
    ),
    journal: [...record.journal].reverse().slice(0, 10),
    lessons: lessonsFromJournal(record.journal),
    weeklyReportEnabled: record.weeklyReportEnabled !== false,
    radar: apScanState(record).radar || null,
    radarMode: apPreset(record).pairMode === 'auto',
    pairMode: apPreset(record).pairMode,
    symbols: autopilotPresetSymbols(apPreset(record)),
  };
}

function recordAutopilotJournal(
  record: AutopilotUserRecord,
  entry: AutopilotDecisionRecord,
  priceAtDecision?: number,
  regimeLabel?: string,
  pairAssessment?: { evaluatedSymbols: string[]; pairAssessmentSummary: string },
  scanTrigger?: NonNullable<Parameters<typeof journalEntryFromDecision>[1]>['scanTrigger']
): void {
  ensureAutopilotJournal(record);
  if (!record.journal.some((j) => j.id === entry.id)) {
    record.journal.push(
      journalEntryFromDecision(entry, {
        priceAtDecision,
        regimeLabel,
        evaluatedSymbols: pairAssessment?.evaluatedSymbols,
        pairAssessmentSummary: pairAssessment?.pairAssessmentSummary,
        scanTrigger,
      })
    );
  }
}

type AutopilotMarketScan =
  | {
      scan: AutopilotScanSummary & { price?: number; marketClosed?: boolean };
      /** Semua ringkasan pair tercentang (Manual: satu pair preset). */
      summaries: Array<AutopilotScanSummary & { price?: number; marketClosed?: boolean }>;
      validUntilMs: number;
      radar: AutopilotRadarState | null;
      fingerprint: ReturnType<typeof autopilotScanFingerprint>;
    }
  | { error: string; radar: AutopilotRadarState | null };


/**
 * Cek spesifikasi simbol pair baru dari akun broker terhubung
 * pengguna (TickerAll, suffix m dinormalisasi resolver existing).
 * Real memakai sesi akun real terverifikasi; Demo/Co-pilot sesi demo
 * (real hanya membaca). Batas rugi + mata uang dari penjaga existing.
 */
async function autopilotSymbolSpecCheck(
  record: AutopilotUserRecord,
  symbol: string,
  opts: { presetLot?: number; mode?: AutopilotMode } = {}
): Promise<AutopilotSymbolSpecCheck> {
  const preset = apPreset(record);
  const mode = opts.mode || record.mode;
  const session = mode === 'real'
    ? autopilotRealSession(record)
    : brokerSessionForUid(record.uid, 'demo');
  const guard = autopilotDailyGuardView(
    record,
    mode === 'real' ? record.realAccountLogin || '' : '',
    session?.currency || ''
  );
  if (!session) {
    return evaluateAutopilotSymbolSpec({
      symbol, spec: null, presetLot: opts.presetLot ?? preset.maxLot,
      lossLimit: guard.lossLimit, currency: guard.currency, mode,
    });
  }
  const brokerSymbol = await resolveTickerAllBrokerSymbol(session, symbol).catch(() => symbol);
  const [spec, quote] = await Promise.all([
    fetchTickerAllBrokerSpec(session, brokerSymbol).catch(() => null),
    fetchTickerAllBrokerQuote(session, symbol, brokerSymbol, null).catch(() => null),
  ]);
  return evaluateAutopilotSymbolSpec({
    symbol,
    spec: spec
      ? {
          brokerSymbol,
          digits: spec.digits,
          point: spec.point,
          contractSize: spec.contractSize ?? null,
          volumeMin: spec.volumeMin ?? null,
          volumeStep: spec.volumeStep ?? null,
          tickValue: spec.tickValue ?? null,
          tickSize: spec.tickSize ?? null,
          spreadPrice: quote ? Math.max(0, quote.ask - quote.bid) : null,
        }
      : null,
    presetLot: opts.presetLot ?? preset.maxLot,
    lossLimit: guard.lossLimit,
    currency: guard.currency || session.currency || 'USD',
    mode,
  });
}

/** Skor aktivasi deterministik per pair dari scan broker + spek asli;
 *  disimpan di state auto scan supaya risk gate/panel/live-feed
 *  membaca angka yang sama. */
function attachActivationScore(
  record: AutopilotUserRecord,
  scan: AutopilotScanSummary & { price?: number; marketClosed?: boolean },
  specCheck: AutopilotSymbolSpecCheck | null
): void {
  const preset = apPreset(record);
  const session = record.mode === 'real' ? autopilotRealSession(record) : null;
  const guard = autopilotDailyGuardView(
    record,
    record.mode === 'real' ? record.realAccountLogin || '' : '',
    session?.currency || (record.mode === 'real' ? 'IDR' : 'USD')
  );
  const scored = computeActivationScore({
    regime: scan.regime,
    direction: scan.direction,
    confidenceScore: scan.confidenceScore,
    suitableCategories: scan.suitableCategories.map((c) => c.category),
    allowedCategories: preset.categories,
    price: scan.price ?? null,
    levels: scan.levels,
    rangePositionPct: scan.rangePositionPct ?? null,
    timeframeDirections: scan.timeframeDirections,
    timeframeRegimes: scan.timeframeRegimes,
    adx: scan.adx ?? null,
    atrRatio: scan.atrRatio ?? null,
    specOk: specCheck ? specCheck.ok : null,
    riskAmount: specCheck?.riskAmount ?? null,
    lossLimit: guard.lossLimit || null,
    spreadPrice: specCheck?.spreadPrice ?? null,
  });
  scan.activationScore = scan.marketClosed ? 0 : scored.score;
  scan.activationScoreMissing = scan.marketClosed
    ? [/^(BTC|ETH|SOL|XRP|LTC|BNB)USD/.test(scan.symbol.toUpperCase())
        ? `candle broker tertinggal/belum terbaca${scan.dataAgeMinutes != null ? ` (candle terakhir ${Math.round(scan.dataAgeMinutes)} menit lalu)` : ''}, crypto 24/7 bukan pasar tutup, skor aktivasi 0`
        : 'pasar tutup/sepi, skor aktivasi 0']
    : scored.missing;
  scan.activationScoreParts = { ...scored.parts };
  const state = apScanState(record);
  state.activationScores = {
    ...(state.activationScores || {}),
    [scan.symbol.toUpperCase()]: {
      score: scan.activationScore,
      missing: scan.activationScoreMissing,
      atMs: Date.now(),
    },
  };
}

/**
 * Scan pasar autopilot: default satu pair preset (perilaku lama persis).
 * Radar multi-pair hanya bila pengguna menyalakannya di preset: keenam
 * pair di-scan candle broker, pair terbaik dipilih engine, sidik jari
 * gabungan. Pair sesi tutup/gagal ditandai jujur di radar.
 */
async function scanAutopilotMarket(
  record: AutopilotUserRecord,
  opts: { forceFresh?: boolean } = {}
): Promise<AutopilotMarketScan> {
  const preset = apPreset(record);
  const prefer = record.mode === 'real' ? 'any' : 'demo';
  const toSummary = (
    symbol: string,
    result: Awaited<ReturnType<typeof runMarketScanForUid>>
  ): (AutopilotScanSummary & { price?: number; marketClosed?: boolean; validUntilMs: number }) | null => {
    if ('error' in result || !result.scan.ok) return null;
    const raw = result.scan as typeof result.scan & {
      price?: number; marketClosed?: boolean; atrRatio?: number;
      indicators?: Array<{ key: string; value: string }>;
      timeframes?: Array<{ timeframe: string; regime?: string; direction?: string; mini?: {
        support: number | null; resistance: number | null;
        trendline: { y1: number; y2: number } | null;
        fibonacci: { levels: Array<{ ratio: number; price: number }> } | null;
        swings: Array<{ price: number; kind: string }>;
      } }>;
    };
    const indNum = (key: string) => {
      const v = (raw.indicators || []).find((x) => x.key === key)?.value || '';
      const n = Number(String(v).replace(/\./g, '').replace(',', '.').match(/-?[0-9]+(?:\.[0-9]+)?/)?.[0]);
      return Number.isFinite(n) ? n : null;
    };
    const atrInd = (raw.indicators || []).find((x) => x.key === 'atr')?.value || '';
    const atrRatioParsed = Number(String(atrInd).match(/\(([0-9]+(?:[.,][0-9]+)?)/)?.[1]?.replace(',', '.'));
    // Level asli analisis mini per timeframe: sumber sah trigger harga.
    const levels = (raw.timeframes || []).flatMap((tf) => {
      const mini = tf.mini;
      if (!mini) return [];
      const out: Array<{ price: number; kind: 'support' | 'resistance' | 'fibonacci' | 'trendline' | 'swing'; label: string; timeframe: string }> = [];
      if (mini.support) out.push({ price: mini.support, kind: 'support', label: 'Support', timeframe: tf.timeframe });
      if (mini.resistance) out.push({ price: mini.resistance, kind: 'resistance', label: 'Resistance', timeframe: tf.timeframe });
      for (const l of mini.fibonacci?.levels || []) {
        out.push({ price: l.price, kind: 'fibonacci', label: `Fibonacci ${String(l.ratio).replace('.', ',')}`, timeframe: tf.timeframe });
      }
      if (mini.trendline) {
        out.push({ price: mini.trendline.y2, kind: 'trendline', label: 'Trendline', timeframe: tf.timeframe });
      }
      for (const sw of mini.swings || []) {
        out.push({ price: sw.price, kind: 'swing', label: sw.kind === 'high' ? 'Swing high' : 'Swing low', timeframe: tf.timeframe });
      }
      return out.filter((l) => Number.isFinite(l.price) && l.price > 0);
    });
    return {
      symbol,
      regime: raw.regime,
      regimeLabel: raw.regimeLabel,
      direction: raw.direction,
      confidenceScore: raw.confidenceScore,
      summary: raw.summary,
      suitableCategories: raw.suitableCategories,
      avoidCategories: raw.avoidCategories,
      sourceLabel: result.sourceLabel,
      price: raw.price,
      levels,
      adx: indNum('adx'),
      atrRatio: Number.isFinite(atrRatioParsed) && atrRatioParsed > 0 ? atrRatioParsed : (raw.atrRatio ?? null),
      rangePositionPct: indNum('range'),
      timeframeDirections: (raw.timeframes || []).map((tf) => tf.direction || 'NETRAL'),
      timeframeRegimes: (raw.timeframes || []).map((tf) => tf.regime || ''),
      marketClosed: raw.marketClosed,
      dataAgeMinutes: (raw as { dataAgeMinutes?: number }).dataAgeMinutes,
      lastCandleTime: (raw as { lastCandleTime?: number }).lastCandleTime,
      closes: ((raw.timeframes || []).find((tf) => tf.timeframe === 'M5')?.mini as { closes?: number[] } | undefined)?.closes || [],
      validUntilMs: raw.validUntilMs || Date.now() + AUTOPILOT_SCAN_VALIDITY_MS,
    };
  };
  if (preset.pairMode !== 'auto') {
    const result = await runMarketScanForUid(record.uid, preset.symbol, prefer, opts);
    const scan = toSummary(preset.symbol, result);
    if (!scan) return { error: 'error' in result ? result.error : 'data scan tidak lengkap', radar: null };
    attachActivationScore(record, scan, await autopilotSymbolSpecCheck(record, preset.symbol).catch(() => null));
    return { scan, summaries: [scan], validUntilMs: scan.validUntilMs, radar: null, fingerprint: autopilotScanFingerprint(scan) };
  }
  // Otomatis: scan HANYA pair centang pengguna. Pair baru yang spek
  // brokernya belum lolos ditandai jujur dan dilewati dari pilihan.
  const checkedSymbols = autopilotPresetSymbols(preset);
  const specChecks = new Map<string, AutopilotSymbolSpecCheck>();
  // Spek + lot efektif + risiko dicek SEMUA pair centang (2 Jan 2027:
  // konteks Astra wajib memuat lot efektif/risiko tiap pair, bukan
  // hanya pair baru) — spec broker ter-cache per sesi.
  await Promise.all(
    checkedSymbols.map(async (sym) => {
      specChecks.set(sym, await autopilotSymbolSpecCheck(record, sym));
    })
  );
  const results = await Promise.all(
    checkedSymbols.map(async (symbol) => ({
      symbol,
      result: await runMarketScanForUid(record.uid, symbol, prefer, opts),
    }))
  );
  const summaries = results
    .map(({ symbol, result }) => toSummary(symbol, result))
    .filter((x): x is NonNullable<typeof x> => Boolean(x));
  for (const scan of summaries) {
    attachActivationScore(record, scan, specChecks.get(scan.symbol) || null);
  }
  const bestSymbol = pickBestRadarPair(
    summaries
      .filter((scan) => {
        const check = specChecks.get(scan.symbol);
        return !check || check.ok;
      })
      .map((scan) => ({ scan })),
    preset.categories
  );
  const pairs: AutopilotRadarPair[] = results.map(({ symbol, result }) => {
    const scan = summaries.find((x) => x.symbol === symbol);
    if (!scan) {
      return {
        symbol, regime: null, regimeLabel: null, direction: null,
        suitableCategories: [], confidenceScore: null, marketClosed: false,
        best: false, error: 'error' in result ? result.error : 'data scan tidak lengkap',
      };
    }
    const specCheck = specChecks.get(symbol);
    return {
      symbol,
      regime: scan.regime,
      regimeLabel: scan.regimeLabel,
      direction: scan.direction,
      suitableCategories: scan.suitableCategories.map((c) => c.category),
      avoidCategories: scan.avoidCategories.map((c) => c.category),
      confidenceScore: scan.confidenceScore,
      marketClosed: Boolean(scan.marketClosed),
      best: symbol === bestSymbol,
      error: specCheck && !specCheck.ok ? specCheck.reason : null,
      specOk: specCheck ? specCheck.ok : null,
      specReason: specCheck ? specCheck.reason : null,
      effectiveLot: specCheck?.effectiveLot ?? null,
      riskAmount: specCheck?.riskAmount ?? null,
      currency: specCheck?.currency ?? null,
      activationScore: scan.activationScore ?? null,
      activationScoreMissing: scan.activationScoreMissing || [],
      dataAgeMinutes: scan.dataAgeMinutes ?? null,
    };
  });
  const radar: AutopilotRadarState = {
    atMs: Date.now(),
    pairs,
    bestSymbol,
    note: bestSymbol
      ? `Otomatis ${checkedSymbols.length} pair centangmu: ${bestSymbol} terbaik saat ini.`
      : `Otomatis ${checkedSymbols.length} pair centangmu: belum ada pair layak (candle belum terbaca / tidak ada kategori cocok / spek belum lolos); Mira tahan.`,
  };
  apScanState(record).radar = radar;
  const best = summaries.find((x) => x.symbol === bestSymbol) || null;
  if (!best) {
    return {
      error: 'Mode Otomatis belum menemukan pair layak dari centangmu; keputusan ditahan, Astra tidak dipanggil.',
      radar,
    };
  }
  return {
    scan: best,
    summaries,
    validUntilMs: best.validUntilMs,
    radar,
    fingerprint: radarFingerprint(pairs, best),
  };
}

/**
 * Nilai jurnal yang sudah lewat 24 jam, apa adanya. Aktivasi demo dari
 * closedTrades bot itu; aktivasi Real dari deals broker berkomentar
 * bot/seri itu; Tahan dari candle broker H1. Hasil belum terbaca
 * ditunggu sampai 72 jam lalu jujur tidak terbaca.
 */
async function evaluateAutopilotJournal(record: AutopilotUserRecord): Promise<boolean> {
  ensureAutopilotJournal(record);
  const now = Date.now();
  let changed = false;
  for (const j of record.journal) {
    if (j.verdict !== 'waiting' || now - j.atMs < JOURNAL_EVAL_AFTER_MS) continue;
    const giveUp = now - j.atMs >= JOURNAL_UNREADABLE_AFTER_MS;
    const unreadable = (note: string) => {
      j.verdict = 'unreadable';
      j.evaluatedAtMs = now;
      j.note = note;
      changed = true;
    };
    if (j.action === 'hold') {
      if (!j.priceAtDecision) {
        unreadable('Harga saat keputusan lama tidak tercatat; hasil Tahan tidak terbaca, tidak dikarang.');
        continue;
      }
      const session = brokerSessionForUid(record.uid, j.mode === 'real' ? 'any' : 'demo');
      const candles = session
        ? await fetchBrokerCandlesForSession(session, j.symbol, 'H1', 200).catch(() => [])
        : [];
      const targetSec = (j.atMs + JOURNAL_EVAL_AFTER_MS) / 1000;
      const later = candles.filter((c) => c.time <= targetSec).pop() || candles[0];
      if (!later || Math.abs(later.time - targetSec) > 6 * 3600) {
        if (giveUp) unreadable('Candle broker 24 jam sesudah keputusan tidak terbaca; hasil Tahan tidak dinilai dari tebakan.');
        continue;
      }
      const verdict = evaluateHoldMove(j.priceAtDecision, later.close);
      j.verdict = verdict.verdict;
      j.priceMovePct = Math.round(verdict.movePct * 100) / 100;
      j.evaluatedAtMs = now;
      j.note = verdict.note;
      changed = true;
      continue;
    }
    if (j.action !== 'activate' || (j.status !== 'executed' && j.status !== 'approved_executed')) {
      unreadable('Tindakan aman/ditolak; tidak dinilai untung-rugi.');
      continue;
    }
    if (j.mode !== 'real') {
      const trades = (demoEngine.getState(record.uid)?.closedTrades || []).filter(
        (t) => t.botId === j.executedBotId && t.closedAt >= j.atMs && t.closedAt <= j.atMs + JOURNAL_EVAL_AFTER_MS
      );
      if (!trades.length) {
        if (giveUp) unreadable('Belum ada trade tertutup bot demo ini dalam 24 jam pertama; hasil tidak terbaca.');
        continue;
      }
      const net = Math.round(trades.reduce((sum, t) => sum + t.pnl, 0) * 100) / 100;
      const verdict = evaluateActivationNet(net, 'USD');
      j.verdict = verdict.verdict;
      j.netResult = net;
      j.netCurrency = 'USD';
      j.evaluatedAtMs = now;
      j.note = verdict.note;
      changed = true;
      continue;
    }
    // AKUN REAL: deals broker berkomentar seri/bot autopilot ini saja.
    const session = autopilotRealSession(record);
    const serial = record.realBots.find((b) => b.botId === j.executedBotId)?.serial || '';
    if (!session) {
      if (giveUp) unreadable('Sesi broker akun real putus; deals hasil EA tidak terbaca.');
      continue;
    }
    try {
      const dealsRes = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/deals-history?limit=1000`,
        session.apiToken, { method: 'GET' }, 20000
      );
      const rows = dealsRes.ok && dealsRes.data && !Array.isArray(dealsRes.data)
        ? ((dealsRes.data as Record<string, unknown>).deals as unknown[])
        : Array.isArray(dealsRes.data) ? dealsRes.data : null;
      if (!Array.isArray(rows)) throw new Error('deals tidak terbaca');
      const deals = normalizeTickerAllDeals(rows).filter((d) => {
        const t = d.time ? Date.parse(d.time) : NaN;
        const comment = String(d.comment || '');
        const mine = (serial && comment.includes(serial)) || (j.executedBotId && comment.includes(j.executedBotId));
        return mine && Number.isFinite(t) && t >= j.atMs && t <= j.atMs + JOURNAL_EVAL_AFTER_MS;
      });
      if (!deals.length) {
        if (giveUp) unreadable('Deals broker EA autopilot ini tidak terbaca/berkomentar seri bot; hasil tidak dikarang dari trade manual.');
        continue;
      }
      const net = Math.round(
        deals.reduce((sum, d) => sum + (d.profit || 0) + (d.commission || 0) + (d.swap || 0), 0) * 100
      ) / 100;
      const currency = session.currency || 'IDR';
      const verdict = evaluateActivationNet(net, currency);
      j.verdict = verdict.verdict;
      j.netResult = net;
      j.netCurrency = currency;
      j.evaluatedAtMs = now;
      j.note = verdict.note;
      changed = true;
    } catch {
      if (giveUp) unreadable('Riwayat deals broker gagal dibaca; hasil EA Real tidak terbaca.');
    }
  }
  if (changed) {
    autopilotAudit(record, 'jurnal_dinilai', 'Jurnal keputusan Mira Belajar dinilai sesudah 24 jam dari riwayat bot/deals/candle broker apa adanya.');
  }
  return changed;
}

/** Laporan WA mingguan Senin 08.00 WIB, idempoten per minggu. Master
 *  WA (default mati) + grup MiraHub pelanggan tetap gerbang kirimnya. */
function maybeSendAutopilotWeeklyReport(record: AutopilotUserRecord): boolean {
  const now = Date.now();
  if (record.weeklyReportEnabled === false) return false;
  if (!isWeeklyReportDue(now, record.lastWeeklyReportKey)) return false;
  ensureAutopilotJournal(record);
  const key = weeklyReportKey(now);
  const text = formatWeeklyReport({
    score: scoreJournal(record.journal, now, record.quotaUsed, AUTOPILOT_QUOTA_PER_MONTH),
    lessons: lessonsFromJournal(record.journal),
    mode: record.mode,
  });
  const queued = enqueueWaNotification(record.uid, 'autopilot', text, `autopilot-weekly-${key}`, 7 * 24 * 60 * 60_000);
  record.lastWeeklyReportKey = key;
  autopilotAudit(
    record, 'laporan_mingguan',
    queued
      ? 'Laporan mingguan Mira Belajar diantrekan ke grup WA pelanggan sendiri.'
      : 'Laporan mingguan Mira Belajar jatuh tempo, tetapi WA master/grup belum aktif; tidak dikirim ke mana pun.'
  );
  return true;
}

/** Sesi broker akun real Standard pengguna (bukan Trial/Cent).
 *  Login harus cocok dengan akun yang disetujui pengguna bila tercatat. */
type AutopilotRealBrokerSession = Extract<ExnessSession, { method: 'tickerall' }>;

function autopilotRealSessionCandidates(): AutopilotRealBrokerSession[] {
  return Array.from(exnessSessions.values()).filter(
    (x): x is AutopilotRealBrokerSession => x.method === 'tickerall'
  );
}

function autopilotRealSession(record: AutopilotUserRecord, wantedLogin?: string) {
  const diag = diagnoseAutopilotRealSession(
    autopilotRealSessionCandidates(),
    record.uid,
    wantedLogin || record.realAccountLogin || ''
  );
  if (!diag.ok || !diag.session) return null;
  if (diag.claimUid && !diag.session.uid) diag.session.uid = record.uid;
  return diag.session;
}

function autopilotRealSessionDiagnosis(record: AutopilotUserRecord, wantedLogin?: string) {
  return diagnoseAutopilotRealSession(
    autopilotRealSessionCandidates(),
    record.uid,
    wantedLogin || record.realAccountLogin || ''
  );
}

/**
 * Pasang lagi sesi akun real dari roster TickerAll sesudah restart/
 * deploy server menghapus sesi in-memory (bug 1 Jan 2027 21.42: UI
 * masih REAL terhubung dari cache, server menolak generik). Pola
 * otorisasi sama dengan /api/exness/restore: admin, akun disetujui
 * manual, atau kemitraan Exness cocok. Jalur scheduler tanpa caller
 * hanya untuk akun yang pernah terverifikasi + persetujuan tercatat
 * + ID TickerAll tersimpan persis. Trial/Cent tetap ditolak, koneksi
 * dingin gagal jujur meminta Reconnect Broker (password sekali).
 */
async function ensureAutopilotRealSession(
  record: AutopilotUserRecord,
  opts: {
    caller?: VerifiedFirebaseUser;
    login?: string;
    serverName?: string;
    tickerAllAccountId?: string;
  } = {}
): Promise<{ session: AutopilotRealBrokerSession | null; message: string }> {
  const login = String(opts.login || record.realAccountLogin || '').replace(/[^0-9]/g, '').slice(0, 20);
  const existing = autopilotRealSession(record, login);
  if (existing) return { session: existing, message: 'Akun real Standard terhubung.' };
  const diag = autopilotRealSessionDiagnosis(record, login);
  if (diag.code === 'trial' || diag.code === 'cent' || diag.code === 'login_mismatch') {
    return { session: null, message: diag.message };
  }
  const serverName = String(opts.serverName || record.realServerName || '').trim();
  const knownId = String(opts.tickerAllAccountId || record.realTickerAllAccountId || '').trim();
  const tickerAllKey = getTickerAllApiKey();
  if (!login || !tickerAllKey || (!knownId && !/exness/i.test(serverName))) {
    return { session: null, message: diag.message };
  }
  try {
    let authorized = false;
    if (opts.caller) {
      const policy = await resolveAccountVerificationPolicy(opts.caller, login, false);
      authorized = Boolean(opts.caller.isAdmin || policy.isManualApprovedAccount);
      if (!authorized && !policy.isAdditionalAccount) {
        const partnerCheck = await verifyExnessPartnerReferral({
          exnessEmail: opts.caller.email,
          accountLogin: login,
        });
        authorized =
          partnerCheck.partnershipMatched && partnerCheck.matchedAccounts.includes(login);
      }
    } else {
      authorized = Boolean(
        record.realConsentAtMs && record.realAccountLogin === login && knownId
      );
    }
    if (!authorized) {
      return {
        session: null,
        message:
          'Sesi broker akun real di server sedang putus dan belum bisa dipasang lagi otomatis untuk akun ini. Refresh aplikasi atau tap Reconnect Broker, lalu nyalakan Autopilot Real lagi.',
      };
    }
    const roster = await listTickerAllAccounts(tickerAllKey);
    const matched = roster
      ? findTickerAllRosterAccount(roster, login, serverName, knownId)
      : undefined;
    if (!matched) {
      return {
        session: null,
        message:
          'Akun real aktif tidak ditemukan di daftar koneksi broker server. Tap Reconnect Broker untuk menghubungkan akun real Standard itu, lalu nyalakan Autopilot Real lagi.',
      };
    }
    if (matched.isDemo === true || /trial/i.test(matched.server || serverName)) {
      return {
        session: null,
        message:
          'Akun yang terhubung masih Trial/demo. Autopilot Real hanya untuk akun real Standard Exness; hubungkan akun real dulu.',
      };
    }
    let hot = matched.hot;
    if (!hot) {
      const reconnectRes = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(matched.id)}/reconnect`,
        tickerAllKey,
        { method: 'POST', body: JSON.stringify({}) },
        30000
      ).catch(() => null);
      hot = Boolean(reconnectRes?.ok);
    }
    if (!hot) {
      return {
        session: null,
        message:
          'Koneksi akun real di broker sedang dingin/terputus. Tap Reconnect Broker (mungkin diminta password trading sekali), lalu nyalakan Autopilot Real lagi.',
      };
    }
    const detail = await fetchTickerAllAccountDetail(matched.id, tickerAllKey, 12000).catch(() => null);
    const info = detail?.info?.online ? detail.info : null;
    if (!info || detail?.isDemo === true) {
      return {
        session: null,
        message:
          'Akun real belum terbaca online di broker, jadi Autopilot Real ditahan. Tap Reconnect Broker, pastikan saldo akun real tampil, lalu nyalakan lagi.',
      };
    }
    const cent = await assessTickerAllCent(matched.id, tickerAllKey, detail);
    if (cent.isCent) return { session: null, message: CENT_REJECTED_MESSAGE };
    if (!cent.verified) return { session: null, message: CENT_UNVERIFIED_MESSAGE };
    const session: AutopilotRealBrokerSession = {
      method: 'tickerall',
      uid: record.uid,
      isAdmin: Boolean(opts.caller?.isAdmin),
      exnessEmail: opts.caller?.email || '',
      bridgeEndpoint: TICKERALL_BASE,
      tickerAllAccountId: matched.id,
      accountLogin: login,
      serverName: matched.server || serverName,
      accountType: 'REAL',
      currency: info.currency || '',
      apiToken: tickerAllKey,
      connectedAt: Date.now(),
      lastBalance: info.balance,
      lastEquity: info.equity,
    };
    registerExnessSession(`sess-${record.uid}-${login}`, session, record.uid);
    record.realAccountLogin = login;
    record.realServerName = session.serverName;
    record.realTickerAllAccountId = matched.id;
    autopilotAudit(record, 'real_session_reattach', '[AKUN REAL] Sesi broker akun real dipasang lagi dari roster TickerAll sesudah putus/restart.');
    return { session, message: 'Akun real Standard terhubung.' };
  } catch {
    return { session: null, message: diag.message };
  }
}

const autopilotRealVerifyCache = new Map<string, { atMs: number; verified: boolean; openPositions: number | null; login: string }>();

/** Verifikasi akun real ke broker: detail online, bukan demo, bukan
 *  Cent, dan posisi terbuka gabungan terbaca. Gagal = tidak verified
 *  / posisi null, risk gate menahan aktivasi (tidak eksekusi buta). */
async function autopilotRealAccountState(
  record: AutopilotUserRecord,
  force = false
): Promise<{ verified: boolean; openPositions: number | null; login: string; reason?: string }> {
  let session = autopilotRealSession(record);
  if (!session) {
    const ensured = await ensureAutopilotRealSession(record);
    session = ensured.session;
    if (!session) return { verified: false, openPositions: null, login: '', reason: ensured.message };
  }
  const cached = autopilotRealVerifyCache.get(record.uid);
  if (!force && cached && cached.login === session.accountLogin && Date.now() - cached.atMs < 60_000) {
    return cached;
  }
  let verified = false;
  let openPositions: number | null = null;
  try {
    const detail = await fetchTickerAllAccountDetail(session.tickerAllAccountId, session.apiToken, 12000);
    const cent = assessCentAccount({
      currency: detail.info?.currency || session.currency,
      symbols: [...detail.positions.map((x) => x.symbol), ...detail.orders.map((x) => x.symbol)],
    });
    verified = Boolean(detail.info?.online) && detail.isDemo !== true && !cent.isCent;
    if (verified) {
      const posRes = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/positions`,
        session.apiToken, { method: 'GET' }, 12000
      ).catch(() => null);
      const rows = posRes ? authoritativePositionRows(posRes) : null;
      openPositions = rows ? rows.length : detail.positions.length;
    }
  } catch {
    verified = false;
    openPositions = null;
  }
  const out = { atMs: Date.now(), verified, openPositions, login: session.accountLogin };
  autopilotRealVerifyCache.set(record.uid, out);
  return out;
}

/**
 * Batas rugi/keuntungan harian yang tampil di preset chat dibaca dari
 * penjaga Maksimal Loss/Profit yang sudah ada, bukan salinan autopilot:
 * akun real aktif -> daily-guard server per akun; akun demo -> target
 * harian demoEngine (penjaga yang menghentikan bot demo autopilot).
 */
function autopilotDailyGuardView(
  record: AutopilotUserRecord,
  accountLogin?: string,
  currency?: string
) {
  const login = String(accountLogin || '').replace(/[^0-9]/g, '').slice(0, 20);
  if (login) {
    const cfg = dailyGuardStore.settings[dailyGuardKey(record.uid, login)];
    return {
      currency: cfg?.currency || String(currency || 'USD').toUpperCase().slice(0, 8),
      lossLimit: cfg?.maxLossEnabled ? cfg.maxLoss : 0,
      profitLimit: cfg?.profitEnabled && cfg.profitUnit !== 'PCT' ? cfg.profitAmount : 0,
      source: 'daily-guard' as const,
    };
  }
  const gt = demoEngine.getState(record.uid)?.globalDailyTarget;
  return {
    currency: 'USD',
    lossLimit: gt?.maxLossEnabled ? Number(gt.maxLoss || 0) : 0,
    profitLimit: gt?.enabled && gt.unit !== 'PCT' ? Number(gt.usd || 0) : 0,
    source: 'demo-target' as const,
  };
}

/**
 * Tulis batas rugi/keuntungan preset ke penjaga existing (satu sumber):
 * daily-guard akun real aktif (nominal mata uang akun apa adanya) dan
 * target harian demoEngine (dikonversi ke USD demo bila akun IDR),
 * supaya bot demo autopilot dan bot real dijaga angka yang sama.
 */
function applyAutopilotDailyGuard(
  record: AutopilotUserRecord,
  guard: { lossLimit: number; profitLimit: number; currency: string },
  accountLogin?: string,
  usdIdrRate?: number
): void {
  const login = String(accountLogin || '').replace(/[^0-9]/g, '').slice(0, 20);
  if (login) {
    const key = dailyGuardKey(record.uid, login);
    dailyGuardStore.settings[key] = normalizeDailyGuardConfig({
      enabled: true,
      unit: 'USD',
      usd: guard.profitLimit,
      maxLossEnabled: true,
      maxLoss: guard.lossLimit,
      currency: guard.currency,
    });
    dailyGuardDealsCache.delete(key);
    dailyGuardLastCheck.delete(key);
    saveDailyGuardStore();
    void runDailyGuardCycle();
  }
  const rate = guard.currency === 'IDR'
    ? (Number(usdIdrRate) > 1000 ? Number(usdIdrRate) : 18355)
    : 1;
  const prev = demoEngine.getState(record.uid)?.globalDailyTarget;
  demoEngine.setGlobalDailyTarget(record.uid, {
    enabled: true,
    unit: 'USD',
    usd: Math.max(1, Number((guard.profitLimit / rate).toFixed(2))),
    pct: prev?.pct ?? 2,
    maxLossEnabled: true,
    maxLoss: Math.max(1, Number((guard.lossLimit / rate).toFixed(2))),
  });
}

function autopilotPublicState(
  record: AutopilotUserRecord,
  accountLogin?: string,
  currency?: string
) {
  rollAutopilotQuota(record);
  const demoState = demoEngine.getState(record.uid);
  const runningDemoBots = (demoState?.bots || [])
    .filter((b) => b.running && record.autopilotBotIds.includes(b.id))
    .map((b) => ({
      id: b.id,
      name: b.config.name,
      symbol: b.config.symbol,
      strategyId: b.config.scalpingStrategyId || null,
      activeUntilMs: b.config.activeUntilMs ?? null,
    }));
  const runningRealBots = record.realBots
    .filter((b) => b.deadlineMs > Date.now())
    .map((b) => ({
      id: b.botId,
      name: `Autopilot · ${scalpingPreset(b.strategyId as never).name}`,
      symbol: b.symbol,
      strategyId: b.strategyId,
      activeUntilMs: b.deadlineMs,
      serial: b.serial || null,
    }));
  const scanState = apScanState(record);
  return {
    ok: true,
    enabled: record.enabled,
    mode: record.mode,
    realLocked: false,
    preset: apPreset(record),
    demoPreset: apPreset(record),
    realPreset: record.realPreset,
    presetConfigured: autopilotPresetConfigured(record),
    realPresetConfigured: Boolean(record.realPresetConfiguredAtMs),
    realConsentAtMs: record.realConsentAtMs || null,
    realAccountLogin: record.realAccountLogin || null,
    realDesiredBots: record.realBots.filter((b) => b.deadlineMs > Date.now()),
    dailyGuard: autopilotDailyGuardView(record, accountLogin, currency),
    accessKind: apAccess(record).kind,
    trial: autopilotTrialView(record, record.planId, Boolean(record.planExpiresAtMs && Date.now() > record.planExpiresAtMs)),
    quota: apAccess(record).quotaTotal,
    quotaUsed: apAccess(record).kind === 'trial' ? (record.trial?.quotaUsed || 0) : record.quotaUsed,
    quotaRemaining: apAccess(record).quotaRemaining,
    includedQuotaRemaining: apAccess(record).includedRemaining,
    topupBalance: apAccess(record).topupRemaining,
    topupPackages: AUTOPILOT_TOPUP_PACKAGES,
    topupHistory: [...(record.topupHistory || [])].reverse().slice(0, 10),
    quotaMonth: record.quotaMonth,
    quotaPacing: autopilotQuotaPacing({
      quotaRemaining: apAccess(record).quotaRemaining,
      usedToday: autopilotQuotaUsedToday(record.decisions),
      pattern: apPreset(record).pattern,
      ...(apAccess(record).kind === 'trial'
        ? { trialDaysLeft: apAccess(record).trialDaysLeft, trialQuotaTotal: AUTOPILOT_TRIAL_DECISIONS }
        : {}),
    }),
    pattern: apPreset(record).pattern || 'optimal',
    patternLabel: autopilotPatternDef(apPreset(record)).label,
    allowGrid: Boolean(apPreset(record).allowGrid),
    profitTargetPerPosition: apPreset(record).profitTargetPerPosition || 0,
    activationThreshold: autopilotEffectiveScoreThreshold(apPreset(record)),
    activationScores: Object.entries(scanState.activationScores || {})
      .map(([symbol, v]) => ({ symbol, score: v.score, missing: v.missing, atMs: v.atMs }))
      .sort((a, b) => b.score - a.score),
    configured: Boolean((process.env.OPENAI_API_KEY || '').trim()),
    runningAutopilotBots: record.mode === 'real' ? runningRealBots : runningDemoBots,
    autoScan: {
      lastScanAtMs: scanState.lastScanAtMs || null,
      nextScanAtMs: scanState.nextScanAtMs || null,
      lastTrigger: scanState.lastTrigger || null,
      astraCalled: scanState.astraCalled,
      note: scanState.note || null,
      regime: scanState.fingerprint?.regime || null,
      regimeLabel: scanState.fingerprint?.regimeLabel || null,
      direction: scanState.fingerprint?.direction || null,
      suitableCategories: scanState.fingerprint?.suitableCategories || [],
      symbol: scanState.fingerprint?.symbol || null,
      sourceLabel: scanState.sourceLabel || null,
    },
    eaHidup: buildThesisPanelView(
      sanitizeAutopilotTheses(record.theses).filter((t) => t.mode === record.mode)
    ),
    scanTriggers: sanitizeScanTriggers(record.scanTriggers)
      .filter((t) => t.mode === record.mode)
      .slice(-10)
      .reverse()
      .map((t) => ({ ...t, text: autopilotTriggerText(t) })),
    learning: autopilotLearningView(record),
    lastDecision: record.decisions[record.decisions.length - 1] || null,
    lastDecisionAtMs: record.lastDecisionAtMs || null,
    decisions: [...record.decisions].reverse().slice(0, 20),
    audit: [...record.audit].reverse().slice(0, 30),
    disclaimer: apAccess(record).kind === 'trial'
      ? `Trial Advanced Mira Autopilot ${AUTOPILOT_TRIAL_DAYS} hari/${AUTOPILOT_TRIAL_DECISIONS} keputusan Astra termasuk Real: maks ${AUTOPILOT_TRIAL_MAX_POSITIONS} posisi terbuka bersamaan, preset + persetujuan AKUN REAL + batas rugi harian wajib. Bukan janji profit, uang asli bisa rugi.`
      : 'Mira Autopilot: Co-pilot dan Autopilot Demo di akun demo; Autopilot Real (lot pilihanmu 0,01-0,10, maks 1-10 posisi terbuka bersamaan, peringatan wajib di atas lot 0,01/2 posisi) di AKUN REAL sesudah preset + persetujuan risiko kamu. Bukan janji profit, uang asli bisa rugi.',
    serverTime: Date.now(),
  };
}

async function requireAutopilotProCaller(
  req: express.Request,
  res: express.Response,
  opts: { allowEndedTrialRead?: boolean } = {}
): Promise<{ caller: VerifiedFirebaseUser; record: AutopilotUserRecord } | null> {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    res.status(401).json({ ok: false, error: 'Login diperlukan.' });
    return null;
  }
  const sub = await fetchCallerSubscription(caller);
  const record = autopilotStore.get(caller.uid);
  record.planId = sub.planId;
  record.planExpiresAtMs = sub.expiresAtMs;
  await endAutopilotTrialIfNeeded(record, sub.planId, sub.status === 'EXPIRED');
  const access = autopilotAccess(record, sub.planId, sub.status === 'EXPIRED');
  if (access.active) return { caller, record };
  if (opts.allowEndedTrialRead && access.trialClaimed) return { caller, record };
  autopilotStore.save(record);
  const trial = autopilotTrialView(record, sub.planId, sub.status === 'EXPIRED');
  res.status(403).json({
    ok: false,
    code: trial.eligible ? 'AUTOPILOT_TRIAL_AVAILABLE' : 'AUTOPILOT_PRO_ONLY',
    error: trial.eligible
      ? `Paket Advanced kamu bisa klaim uji coba Mira Autopilot Pro termasuk Real: ${AUTOPILOT_TRIAL_DAYS} hari, ${AUTOPILOT_TRIAL_DECISIONS} keputusan Astra, slot bulan ini tersisa ${trial.slotsRemaining}/${AUTOPILOT_TRIAL_SLOTS_PER_MONTH}.`
      : access.trialClaimed
        ? 'Trial Advanced Mira Autopilot sudah selesai. Lanjutkan di Pro untuk 120 keputusan Astra/bulan.'
        : 'Mira Autopilot untuk paket Pro, atau uji coba terbatas slot untuk paket Advanced. Upgrade paket untuk membuka Co-pilot, Autopilot Demo, dan Autopilot Real.',
    planId: sub.planId,
    trial,
  });
  return null;
}

function autopilotGuardLocked(uid: string): boolean {
  const today = wibDayKey(Date.now());
  for (const [key, lock] of Object.entries(dailyGuardStore.locks)) {
    if (key.startsWith(`${uid}|`) && lock.dayKey === today) return true;
  }
  return false;
}

async function autopilotGateFor(
  record: AutopilotUserRecord,
  decision: AutopilotDecisionInput,
  nowMs = Date.now(),
  scoreOverride?: { score?: number; missing?: string[] }
) {
  const demoState = demoEngine.getState(record.uid);
  const botId = decision.strategyId ? autopilotBotId(decision.strategyId, decision.symbol) : '';
  const planExpired =
    record.planExpiresAtMs !== null && record.planExpiresAtMs !== undefined
      ? nowMs > record.planExpiresAtMs
      : false;
  const realState = record.mode === 'real'
    ? await autopilotRealAccountState(record)
    : { verified: false, openPositions: null as number | null, login: '' };
  const symbolSpecCheck =
    decision.action === 'activate' &&
    AUTOPILOT_SPEC_REQUIRED_SYMBOLS.includes(decision.symbol as never)
      ? await autopilotSymbolSpecCheck(record, decision.symbol)
      : null;
  const scanRegime =
    apScanState(record).radar?.pairs.find((x) => x.symbol === decision.symbol.toUpperCase())?.regime ||
    apScanState(record).fingerprint?.regime || null;
  const storedScore = apScanState(record).activationScores?.[decision.symbol.toUpperCase()];
  const freshScore = storedScore && nowMs - storedScore.atMs < 2 * 3_600_000 ? storedScore : null;
  const access = apAccess(record, nowMs);
  return evaluateAutopilotRiskGate({
    trialActive: access.trialActive,
    dailyLossLimit: autopilotDailyGuardView(record, record.realAccountLogin || '').lossLimit,
    activationScore: scoreOverride?.score ?? freshScore?.score ?? null,
    activationScoreMissing: scoreOverride?.missing ?? freshScore?.missing ?? [],
    scanRegime,
    symbolSpecCheck,
    planId: record.planId,
    planExpired,
    mode: record.mode,
    enabled: record.enabled,
    demoVerified: demoEngine.isLeader(),
    realVerified: realState.verified,
    realConsent: Boolean(record.realConsentAtMs),
    realPresetConfigured: Boolean(record.realPresetConfiguredAtMs),
    openRealPositions: realState.openPositions,
    preset: apPreset(record),
    decision,
    nowMs,
    openDemoPositions: demoState?.openPositions.length || 0,
    runningDemoBots: (demoState?.bots || []).filter((b) => b.running).length,
    guardLocked: autopilotGuardLocked(record.uid),
    alreadyRunningSameBot: Boolean(
      botId && (record.mode === 'real'
        ? record.realBots.some((b) => b.botId === botId && b.deadlineMs > nowMs)
        : (demoState?.bots || []).some((b) => b.id === botId && b.running))
    ),
  });
}

/** Batalkan pending broker bot Real autopilot + tombstone, terverifikasi. */
async function cancelAutopilotRealPending(
  record: AutopilotUserRecord,
  bots: Array<{ botId: string; serial?: string; symbol: string }>
): Promise<string> {
  if (!bots.length) return 'tidak ada EA Real autopilot';
  const notes: string[] = [];
  for (const bot of bots) {
    const serial = bot.serial || record.realBots.find((b) => b.botId === bot.botId)?.serial || '';
    const result = await waControlCancelPending(record.uid, {
      botId: bot.botId,
      serial,
      name: bot.botId,
      symbol: bot.symbol,
      accountLogin: record.realAccountLogin || '',
      accountLabel: 'AKUN REAL',
      source: 'lease',
      tombstoned: false,
    }).catch(() => ({ verified: false, attempted: 0, status: 'pembatalan pending gagal' }));
    notes.push(`${bot.botId}: ${result.status}`);
  }
  waControlTombstone(record.uid, bots.map((b) => ({
    botId: b.botId, serial: b.serial || '', name: b.botId, symbol: b.symbol,
    accountLogin: record.realAccountLogin || '', accountLabel: 'AKUN REAL',
    source: 'lease' as const, tombstoned: false,
  })));
  return notes.join('; ');
}

/** Tandai tesis bot selesai (dimatikan/dihapus/kill-switch). */
function finishAutopilotThesis(record: AutopilotUserRecord, botId: string, note: string): void {
  record.theses = sanitizeAutopilotTheses(record.theses);
  for (const t of record.theses) {
    if (t.botId === botId && (t.status === 'berlaku' || t.status === 'melemah')) {
      t.status = 'selesai';
      t.statusNote = note;
      t.closedAtMs = Date.now();
    }
  }
}

/** Catat tesis EA Hidup saat aktivasi (alasan masuk EA ini). */
function recordAutopilotThesis(
  record: AutopilotUserRecord,
  botId: string,
  decision: AutopilotDecisionInput,
  deadlineMs: number,
  scan?: (AutopilotScanSummary & { price?: number; lastCandleTime?: number; closes?: number[] }) | null,
  backfilled = false
): void {
  if (!decision.strategyId) return;
  const preset = apPreset(record);
  record.theses = sanitizeAutopilotTheses(record.theses).filter(
    (t) => !(t.botId === botId && (t.status === 'berlaku' || t.status === 'melemah'))
  );
  record.theses.push(buildAutopilotThesis({
    botId,
    mode: record.mode,
    strategyId: decision.strategyId,
    symbol: decision.symbol,
    preset,
    threshold: autopilotEffectiveScoreThreshold(preset),
    patternLabel: autopilotPatternDef(preset).label,
    scan: scan || null,
    deadlineMs,
    backfilled,
  }));
}

/** Jalankan keputusan yang sudah lolos gate. Demo ke demoEngine;
 *  Real menjadi desired bot yang dijalankan aplikasi pengguna di
 *  akun real terhubung (jalur bot existing), lot dikunci 0,01. */
async function executeAutopilotDecision(
  record: AutopilotUserRecord,
  decision: AutopilotDecisionInput,
  nowMs = Date.now(),
  scan?: (AutopilotScanSummary & { price?: number; lastCandleTime?: number; closes?: number[] }) | null
): Promise<{ executedBotId?: string; detail: string }> {
  const preset = apPreset(record);
  if (decision.action === 'hold') {
    return { detail: `Tahan (${apLabel(record)}): tidak ada EA yang diubah.` };
  }
  if (record.mode === 'real') {
    if (decision.action === 'delete_pending') {
      const note = await cancelAutopilotRealPending(record, [...record.realBots]);
      return { detail: `Pending EA Autopilot AKUN REAL dibatalkan (${note}). Posisi terbuka tidak ditutup paksa.` };
    }
    if (!decision.strategyId) return { detail: 'EA tujuan kosong; tidak dijalankan.' };
    const botId = autopilotBotId(decision.strategyId, decision.symbol);
    if (decision.action === 'deactivate') {
      const existing = record.realBots.filter((b) => b.botId === botId);
      if (!existing.length) return { detail: 'EA Autopilot AKUN REAL itu tidak sedang berjalan.' };
      record.realBots = record.realBots.filter((b) => b.botId !== botId);
      finishAutopilotThesis(record, botId, 'EA dimatikan keputusan Autopilot; tesis selesai, posisi terbuka tidak ditutup paksa.');
      const note = await cancelAutopilotRealPending(record, existing);
      return {
        executedBotId: botId,
        detail: `${scalpingPreset(decision.strategyId).name} dimatikan di AKUN REAL (${note}). Posisi terbuka tidak ditutup paksa, EA manual tidak disentuh.`,
      };
    }
    const deadlineMs = Math.min(
      decision.deadlineMs || nowMs + preset.deadlineHours * 3_600_000,
      nowMs + preset.deadlineHours * 3_600_000
    );
    const session = autopilotRealSession(record);
    // Lot efektif pair baru = maks(lot preset terkunci, volume minimum
    // broker) yang sudah lolos cek risiko spek di risk gate.
    // Semua crypto memakai simbol USDT broker (termasuk BTCUSDT):
    // spek dicek juga untuk BTC supaya audit menyebut nama broker
    // asli / fallback USD jujur; lot efektif BTC tetap terkunci 0,01.
    const specCheck = AUTOPILOT_CRYPTO_SYMBOLS.includes(decision.symbol as never)
      ? await autopilotSymbolSpecCheck(record, decision.symbol)
      : null;
    const effectiveLot =
      AUTOPILOT_SPEC_REQUIRED_SYMBOLS.includes(decision.symbol as never) &&
      specCheck?.ok && specCheck.effectiveLot
        ? specCheck.effectiveLot
        : Math.min(preset.maxLot, 0.01);
    const brokerLabel = specCheck?.brokerSymbol
      ? ` Simbol broker ${specCheck.brokerSymbol}${specCheck.usdtFallback ? ' (fallback USD, varian USDT tidak ada di akun)' : ''}.`
      : '';
    record.realBots = [
      ...record.realBots.filter((b) => b.botId !== botId),
      {
        botId,
        strategyId: decision.strategyId,
        symbol: decision.symbol,
        lot: effectiveLot,
        ...(decision.strategyId === AUTOPILOT_GRID_STRATEGY_ID
          ? { gridLevels: apAccess(record).trialActive ? Math.min(autopilotGridMaxLayers(preset), AUTOPILOT_TRIAL_MAX_POSITIONS) : autopilotGridMaxLayers(preset) }
          : {}),
        deadlineMs,
        accountLogin: session?.accountLogin || record.realAccountLogin || '',
        createdAtMs: nowMs,
      },
    ];
    recordAutopilotThesis(record, botId, decision, deadlineMs, scan);
    return {
      executedBotId: botId,
      detail: `${scalpingPreset(decision.strategyId).name} ${decision.symbol} diaktifkan di AKUN REAL, lot ${effectiveLot}, deadline ${new Date(deadlineMs).toISOString()}.${brokerLabel} Aplikasi menjalankan EA-nya di akun real terhubung.`,
    };
  }
  const demoState = demoEngine.getState(record.uid);
  if (decision.action === 'delete_pending') {
    return { detail: 'Bot demo tidak punya pending broker; tidak ada pending yang dihapus.' };
  }
  if (!decision.strategyId) return { detail: 'EA tujuan kosong; tidak dijalankan.' };
  const botId = autopilotBotId(decision.strategyId, decision.symbol);
  if (decision.action === 'deactivate') {
    const existing = (demoState?.bots || []).find((b) => b.id === botId);
    if (!existing) return { detail: 'EA autopilot itu tidak sedang berjalan.' };
    demoEngine.removeBot(record.uid, botId);
    finishAutopilotThesis(record, botId, 'EA dimatikan keputusan Autopilot; tesis selesai, posisi demo terbuka tidak ditutup paksa.');
    record.autopilotBotIds = record.autopilotBotIds.filter((id) => id !== botId);
    return {
      executedBotId: botId,
      detail: `${scalpingPreset(decision.strategyId).name} dimatikan. Posisi demo terbuka tidak ditutup paksa.`,
    };
  }
  const deadlineMs = Math.min(
    decision.deadlineMs || nowMs + preset.deadlineHours * 3_600_000,
    nowMs + preset.deadlineHours * 3_600_000
  );
  const base = applyScalpingPreset(
    { ...DEFAULT_BOT_CONFIG, id: `cfg-${botId}` },
    decision.strategyId
  );
  const demoSpecCheck = AUTOPILOT_SPEC_REQUIRED_SYMBOLS.includes(decision.symbol as never)
    ? await autopilotSymbolSpecCheck(record, decision.symbol)
    : null;
  const demoLot = demoSpecCheck?.ok && demoSpecCheck.effectiveLot
    ? demoSpecCheck.effectiveLot
    : preset.maxLot;
  const config = {
    ...base,
    id: `cfg-${botId}`,
    name: `Autopilot · ${scalpingPreset(decision.strategyId).name}`,
    symbol: decision.symbol,
    // Jarak grid/TP/SL/spread mengikuti skala pair ini, bukan poin XAU.
    ...getDefaultPointsForSymbol(decision.symbol),
    baseVolumeLot: demoLot,
    orderPerLevelLot: demoLot,
    ...(decision.strategyId === AUTOPILOT_GRID_STRATEGY_ID
      ? { gridLevels: apAccess(record).trialActive ? Math.min(autopilotGridMaxLayers(preset), AUTOPILOT_TRIAL_MAX_POSITIONS) : autopilotGridMaxLayers(preset) }
      : {}),
    scannerEnabled: true,
    activeUntilMs: deadlineMs,
    closeOnDeadline: false,
  };
  demoEngine.setVerifiedPlan(record.uid, 'PRO');
  demoEngine.upsertBot(
    record.uid,
    { id: botId, config, running: true, startedAt: nowMs, executionMode: 'demo' },
    config.timeframe
  );
  if (!record.autopilotBotIds.includes(botId)) record.autopilotBotIds.push(botId);
  recordAutopilotThesis(record, botId, decision, deadlineMs, scan);
  return {
    executedBotId: botId,
    detail: `${scalpingPreset(decision.strategyId).name} ${decision.symbol} aktif di akun demo MiraTrade, lot ${preset.maxLot}, deadline ${new Date(deadlineMs).toISOString()}.`,
  };
}

function notifyAutopilotWa(record: AutopilotUserRecord, line: string, dedupeKey: string): void {
  // Jalur notifikasi WA existing ke grup MiraHub pelanggan sendiri
  // (master WA default mati, kuota WA pelanggan). Bukan aktivasi WA
  // tahap 3 dan tidak pernah ke nomor sistem.
  enqueueWaNotification(record.uid, 'autopilot', line, dedupeKey, 24 * 60 * 60_000);
}

async function callAutopilotAstra(
  record: AutopilotUserRecord,
  scan: AutopilotScanSummary,
  demoSummary: string,
  summaries: AutopilotScanSummary[] = [scan]
): Promise<{
  decision: AutopilotDecisionInput | null;
  promptTokens: number;
  cachedTokens: number;
  completionTokens: number;
  error?: string;
}> {
  const apiKey = (process.env.OPENAI_API_KEY || '').trim();
  if (!apiKey) return { decision: null, promptTokens: 0, cachedTokens: 0, completionTokens: 0, error: 'OPENAI_API_KEY belum terkonfigurasi di server.' };
  const model = (process.env.OPENAI_AUTOPILOT_MODEL || 'gpt-6-astra').trim() || 'gpt-6-astra';
  const preset = apPreset(record);
  ensureAutopilotJournal(record);
  // Pelajaran disaring per mode aktif: jurnal demo tidak masuk
  // keputusan Real dan sebaliknya (konteks lintas mode dibuang).
  const lessons = lessonsAstraContext(record.journal, record.mode);
  const radar = preset.pairMode === 'auto' ? apScanState(record).radar : null;
  const allPairsContext =
    preset.pairMode === 'auto' && radar
      ? buildAutopilotAllPairsContext(radar.pairs)
      : '';
  // Preset LENGKAP termasuk batas rugi/keuntungan dari penjaga
  // existing (2 Jan 2027: Astra bilang batas belum tercantum padahal
  // preset pengguna Rp100.000/hari — angkanya belum masuk konteks).
  const guardSession = record.mode === 'real' ? autopilotRealSession(record) : null;
  const guard = autopilotDailyGuardView(
    record,
    record.mode === 'real' ? record.realAccountLogin || '' : '',
    guardSession?.currency || (record.mode === 'real' ? 'IDR' : 'USD')
  );
  const manualSpecContext =
    preset.pairMode !== 'auto'
      ? await autopilotSymbolSpecCheck(record, preset.symbol)
          .then(
            (check) =>
              `Spek ${preset.symbol}: ${check.ok ? 'LOLOS' : 'BELUM lolos'} — ${check.reason}` +
              (check.effectiveLot
                ? ` Lot efektif ${check.effectiveLot}, risiko SL ±${check.currency || guard.currency} ${Math.round(check.riskAmount || 0)} dari batas rugi ${guard.currency} ${Math.round(guard.lossLimit)}/hari.`
                : '')
          )
          .catch(() => '')
      : '';
  const userText = [
    buildAutopilotPresetContext(preset, guard),
    ...(preset.pairMode === 'auto'
      ? [
          `Mode Otomatis AKTIF (dipilih pengguna): nilai SEMUA pair dari centang pengguna: ${preset.symbols.join(', ')}. Kamu boleh memilih EA di pair centang mana pun yang speknya lolos, bukan hanya pair terbaik menurut engine (${scan.symbol}); hold hanya sesudah menilai semuanya. Alasan wajib menyebut pair terpilih dan kenapa pair lain dilewati secara ringkas.`,
        ]
      : []),
    ...(manualSpecContext ? [manualSpecContext] : []),
    ...(allPairsContext ? [allPairsContext] : []),
    ...([buildAutopilotLevelsContext(summaries)].filter(Boolean)),
    ...(lessons ? [lessons] : []),
    ...(preset.pairMode === 'auto'
      ? summaries.map(
          (x) =>
            `Detail ${x.symbol}: ${x.summary.replace(/\s*dan tetap uji demo dulu\.?/i, '').replace(/, demo dulu\.?/i, '.')} Cocok: ${x.suitableCategories.map((c) => `${c.category} (${c.reason})`).join('; ') || 'tidak ada'}. Hindari: ${x.avoidCategories.map((c) => c.category).join('/') || 'tidak ada'}.`
        )
      : [
          `Scan Pasar: rezim ${scan.regimeLabel} (${scan.regime}), arah ${scan.direction}, skor kesepakatan indikator ${scan.confidenceScore}/100. ${scan.summary}`,
          `Kategori cocok: ${scan.suitableCategories.map((c) => `${c.category} (${c.reason})`).join('; ') || 'tidak ada'}.`,
          `Kategori dihindari: ${scan.avoidCategories.map((c) => `${c.category} (${c.reason})`).join('; ') || 'tidak ada'}.`,
        ]),
    `Sumber data: ${scan.sourceLabel}`,
    `Status ${record.mode === 'real' ? 'AKUN REAL' : 'demo'}: ${demoSummary}`,
    'Panggil tool autopilot_decision satu kali dengan keputusanmu.',
  ].join('\n');
  // GPT Astra 6 mewajibkan Responses API untuk tool calling; jalur
  // Chat Completions + function tools ditolak HTTP 400 (terbukti
  // 1 Jan 2027 di HP pengguna). Bila provider tetap menolak 400,
  // catat detail errornya di log server (tanpa key) lalu coba sekali
  // payload parameter aman minimal.
  const callResponses = (minimal: boolean) =>
    fetch('https://api.openai.com/v1/responses', {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(
        buildAstraResponsesPayload({
          model,
          systemPrompt: buildAutopilotSystemPrompt(record.mode, preset.pairMode, record.uiLanguage === 'en' ? 'en' : 'id'),
          userText,
          minimal,
        })
      ),
    });
  try {
    let res = await callResponses(false);
    if (res.status === 400) {
      const detail = astraProviderErrorDetail(await res.json().catch(() => null));
      console.error('[autopilot] Astra 400, coba payload minimal. Detail provider:', detail || '(kosong)');
      res = await callResponses(true);
      if (!res.ok) {
        const detail2 = astraProviderErrorDetail(await res.json().catch(() => null));
        console.error('[autopilot] Astra error status:', res.status, 'Detail provider:', detail2 || '(kosong)');
        return {
          decision: null, promptTokens: 0, cachedTokens: 0, completionTokens: 0,
          error: `Astra menolak panggilan (status ${res.status}${detail2 ? `: ${detail2}` : ''}). Tahan dulu, kuota tidak dipotong.`,
        };
      }
    } else if (!res.ok) {
      const detail = astraProviderErrorDetail(await res.json().catch(() => null));
      console.error('[autopilot] Astra error status:', res.status, 'Detail provider:', detail || '(kosong)');
      return {
        decision: null, promptTokens: 0, cachedTokens: 0, completionTokens: 0,
        error: `Astra menolak panggilan (status ${res.status}${detail ? `: ${detail}` : ''}). Tahan dulu, kuota tidak dipotong.`,
      };
    }
    const parsed = parseAstraResponsesResponse(await res.json());
    return {
      decision: parsed.decision,
      promptTokens: parsed.promptTokens,
      cachedTokens: parsed.cachedTokens,
      completionTokens: parsed.completionTokens,
      ...(parsed.decision ? {} : { error: 'Output Astra tidak valid; diubah jadi tahan.' }),
    };
  } catch (err) {
    console.error('[autopilot] Astra error:', err instanceof Error ? err.message : err);
    return { decision: null, promptTokens: 0, cachedTokens: 0, completionTokens: 0, error: 'Astra tidak bisa dihubungi; diubah jadi tahan.' };
  }
}


function autopilotWibClock(ms: number): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(ms)).replace(':', '.');
}

/**
 * Bot autopilot yang benar-benar aktif di demoEngine: berjalan dan
 * belum lewat deadline. Bot yang dihapus manual, dimatikan, atau
 * deadline-nya habis tidak masuk daftar ini — selisihnya dengan
 * knownBotIds scan terakhir adalah pemicu auto scan EA hilang.
 */
function autopilotActiveBotIds(record: AutopilotUserRecord, nowMs = Date.now()): string[] {
  if (record.mode === 'real') {
    return record.realBots.filter((b) => b.deadlineMs > nowMs).map((b) => b.botId);
  }
  const demoState = demoEngine.getState(record.uid);
  return (demoState?.bots || [])
    .filter(
      (b) =>
        record.autopilotBotIds.includes(b.id) &&
        b.running &&
        !(b.config.activeUntilMs && b.config.activeUntilMs <= nowMs)
    )
    .map((b) => b.id);
}

/**
 * Auto scan Mira Autopilot (desain disetujui pengguna 1 Jan 2027
 * 21.10 WIB): scan engine candle broker gratis saat autopilot
 * dinyalakan, masa berlaku scan habis, atau EA autopilot hilang.
 * Sidik jari sama = Astra tidak dipanggil (kuota utuh); beda = Astra
 * memutuskan lewat risk gate existing. Scan gagal = tahan jujur,
 * Astra tidak dipanggil, coba lagi 15 menit. Idempoten: sidik jari +
 * knownBotIds + nextScanAtMs persisten, restart tidak mendobel.
 */
async function runAutopilotAutoScan(
  record: AutopilotUserRecord,
  trigger: 'enable' | 'expiry' | 'ea_removed' | 'price_trigger' | 'time_trigger'
): Promise<void> {
  const now = Date.now();
  rollAutopilotQuota(record, now);
  const activeBefore = autopilotActiveBotIds(record, now);
  const known = apScanState(record).knownBotIds.length
    ? apScanState(record).knownBotIds
    : record.mode === 'real'
      ? record.realBots.map((b) => b.botId)
      : [...record.autopilotBotIds];
  const removedBotIds = known.filter((id) => !activeBefore.includes(id));
  const eaRemoved = trigger === 'ea_removed' || removedBotIds.length > 0;

  const realState = record.mode === 'real' ? await autopilotRealAccountState(record) : null;
  const scanResult = record.mode === 'real' && !realState?.verified
    ? { error: `${realState?.reason || 'Akun real Standard belum terhubung/terverifikasi server.'} Auto scan AKUN REAL ditahan.`, radar: null }
    : await scanAutopilotMarket(record, {
        // Trigger harga/jam: scan segar, jangan hasil cache 1 jam.
        forceFresh: trigger === 'price_trigger' || trigger === 'time_trigger',
      });
  if ('error' in scanResult) {
    const detail = scanResult.error;
    apScanState(record).lastScanAtMs = now;
    apScanState(record).nextScanAtMs = now + AUTOPILOT_SCAN_RETRY_MS;
    apScanState(record).lastTrigger = trigger;
    apScanState(record).astraCalled = false;
    apScanState(record).note =
      `Scan ${autopilotWibClock(now)} WIB gagal (${detail}) Astra tidak dipanggil, kuota utuh. ` +
      `Coba lagi ${autopilotWibClock(apScanState(record).nextScanAtMs)} WIB.`;
    autopilotAudit(record, 'auto_scan_gagal', `${record.mode === 'real' ? '[AKUN REAL] ' : ''}${apScanState(record).note}`);
    autopilotStore.save(record);
    return;
  }
  const scan = scanResult.scan;
  const validUntilMs = scanResult.validUntilMs;
  const fingerprint = scanResult.fingerprint;
  const verdict = decideAutoScanAction({
    prev: apScanState(record).fingerprint,
    next: fingerprint,
    lastAstraAtMs: record.lastAstraAtMs || 0,
    nowMs: now,
    hasDecisions: record.decisions.some((d) => (record.mode === 'real' ? d.mode === 'real' : d.mode !== 'real')),
    eaRemoved,
    autopilotEaRunning: activeBefore.length > 0,
    pacing: autopilotQuotaPacing({
      quotaRemaining: apAccess(record, now).quotaRemaining,
      usedToday: autopilotQuotaUsedToday(record.decisions, now),
      nowMs: now,
      pattern: apPreset(record).pattern,
      ...(apAccess(record, now).kind === 'trial'
        ? { trialDaysLeft: apAccess(record, now).trialDaysLeft, trialQuotaTotal: AUTOPILOT_TRIAL_DECISIONS }
        : {}),
    }),
    triggerKind: trigger,
    cooldownMs: autopilotPatternDef(apPreset(record)).cooldownMs,
  });

  if (verdict.action === 'call_astra') {
    apScanState(record).lastTrigger = trigger;
    apScanState(record).astraCalled = true;
    apScanState(record).note =
      `Scan ${autopilotWibClock(now)} WIB · ${verdict.reason} ` +
      `Scan berikutnya ${autopilotWibClock(validUntilMs)} WIB.`;
    autopilotAudit(record, 'auto_scan', `${record.mode === 'real' ? '[AKUN REAL] ' : ''}${apScanState(record).note}`);
    // Keputusan memakai scan yang sama (tidak scan dua kali) dan
    // memperbarui sidik jari + nextScanAtMs + knownBotIds.
    await runAutopilotDecision(
      record,
      trigger === 'ea_removed'
        ? 'ea_removed'
        : trigger === 'price_trigger' || trigger === 'time_trigger'
          ? trigger
          : 'auto_scan',
      { scan, summaries: scanResult.summaries, validUntilMs, fingerprint }
    );
    return;
  }

  // Sama / baseline / jeda / pacing: Astra tidak dipanggil. Sidik jari
  // hanya diperbarui bila bukan skip_cooldown/skip_pacing — hasil beda
  // yang ditahan harus tetap terdeteksi beda pada scan berikutnya.
  if (verdict.action !== 'skip_cooldown' && verdict.action !== 'skip_pacing') {
    apScanState(record).fingerprint = fingerprint;
  }
  apScanState(record).lastScanAtMs = now;
  apScanState(record).nextScanAtMs =
    verdict.action === 'skip_cooldown'
      ? Math.min(validUntilMs, (record.lastAstraAtMs || now) + autopilotPatternDef(apPreset(record)).cooldownMs)
      : validUntilMs;
  apScanState(record).lastTrigger = trigger;
  apScanState(record).astraCalled = false;
  apScanState(record).sourceLabel = scan.sourceLabel;
  apScanState(record).knownBotIds = activeBefore;
  apScanState(record).note =
    `Scan ${autopilotWibClock(now)} WIB · ${verdict.reason} ` +
    `Scan berikutnya ${autopilotWibClock(apScanState(record).nextScanAtMs)} WIB.`;
  autopilotAudit(
    record,
    verdict.action === 'skip_pacing' ? 'auto_scan_hemat_kuota' : 'auto_scan',
    `${record.mode === 'real' ? '[AKUN REAL] ' : ''}${apScanState(record).note}`
  );
  autopilotStore.save(record);
}

/**
 * Satu siklus keputusan autopilot untuk satu pengguna.
 * Urutan hemat: scan -> pandangan Astra bersama (cache jendela sesi) ->
 * Astra (kuota) -> engine berlabel. Risk gate selalu terakhir sebelum
 * eksekusi; Co-pilot berhenti di pending_approval.
 */
async function runAutopilotDecision(
  record: AutopilotUserRecord,
  trigger: AutopilotTrigger,
  preScan?: {
    scan: AutopilotScanSummary & { price?: number };
    summaries?: Array<AutopilotScanSummary & { price?: number }>;
    validUntilMs: number;
    fingerprint?: ReturnType<typeof autopilotScanFingerprint>;
  }
): Promise<AutopilotDecisionRecord> {
  const now = Date.now();
  rollAutopilotQuota(record, now);
  const realState = record.mode === 'real' ? await autopilotRealAccountState(record) : null;
  const scanResult = record.mode === 'real' && !realState?.verified
    ? { error: `${realState?.reason || 'Akun real Standard belum terhubung/terverifikasi server.'} Keputusan AKUN REAL ditahan, Astra tidak dipanggil.`, radar: null }
    : preScan
      ? {
          scan: preScan.scan,
          summaries: preScan.summaries?.length ? preScan.summaries : [preScan.scan],
          validUntilMs: preScan.validUntilMs,
          radar: apScanState(record).radar,
          fingerprint: preScan.fingerprint || autopilotScanFingerprint(preScan.scan),
        }
      : await scanAutopilotMarket(record);
  if ('error' in scanResult) {
    const decision: AutopilotDecisionInput = {
      action: 'hold',
      symbol: apPreset(record).symbol,
      reason: `Scan Pasar belum bisa dibaca (${scanResult.error}). Tahan dulu, tidak ada EA yang diubah.`,
    };
    const gate = await autopilotGateFor(record, decision, now);
    const entry: AutopilotDecisionRecord = {
      id: newAutopilotDecisionId(), atMs: now, trigger, source: 'engine',
      mode: record.mode, decision, gatePass: gate.pass, gateReasons: gate.reasons,
      status: 'held', quotaCharged: false,
    };
    record.decisions.push(entry);
    recordAutopilotJournal(record, entry);
    record.lastDecisionAtMs = now;
    autopilotAudit(record, 'scan_gagal', decision.reason);
    autopilotStore.save(record);
    return entry;
  }
  const scan = scanResult.scan;
  const demoState = demoEngine.getState(record.uid);
  const runningBots = (demoState?.bots || []).filter((b) => b.running);
  const runningStrategyIds = runningBots
    .map((b) => String(b.config.scalpingStrategyId || ''))
    .filter(Boolean);
  const demoSummary = record.mode === 'real'
    ? `EA Autopilot AKUN REAL berjalan ${record.realBots.length} (${record.realBots.map((b) => b.strategyId).join(', ') || 'tidak ada'}), posisi terbuka gabungan akun real ${realState?.openPositions ?? 'belum terbaca'} (termasuk EA manual), batas preset maks ${apPreset(record).maxPositions} posisi lot 0,01.`
    : `bot demo berjalan ${runningBots.length} (${runningBots.map((b) => b.config.name).join(', ') || 'tidak ada'}), posisi demo terbuka ${demoState?.openPositions.length || 0}, saldo demo ${demoState?.balance ?? 10000}.`;

  let decision: AutopilotDecisionInput | null = null;
  let source: AutopilotSource = 'engine';
  let quotaCharged = false;
  const presetNow = apPreset(record);
  const sharedKey =
    presetNow.pairMode === 'auto'
      ? `${record.mode}|auto|${presetNow.symbols.join(',')}|${autopilotSessionKey(now)}|${scanResult.fingerprint.key}`
      : `${record.mode}|${scan.symbol}|${autopilotSessionKey(now)}|${scan.regime}`;
  const shared = trigger === 'manual' ? null : autopilotStore.getSharedView(sharedKey, 60 * 60_000, now);
  if (
    shared &&
    validateAutopilotDecision(shared.decision, now) &&
    autopilotPresetSymbols(presetNow).includes(shared.decision.symbol as never)
  ) {
    // Pandangan pasar Astra yang sama untuk pair+jendela+rezim yang sama:
    // hemat panggilan, label jujur, kuota pengguna ini tidak dipotong
    // karena tidak ada panggilan Astra baru untuknya.
    decision = shared.decision;
    source = 'astra_shared';
  } else if (apAccess(record, now).quotaRemaining > 0) {
    const astra = await callAutopilotAstra(record, scan, demoSummary, scanResult.summaries);
    if (astra.promptTokens > 0 || astra.completionTokens > 0 || astra.decision) {
      // Satu panggilan Astra yang menghasilkan rekomendasi/tindakan =
      // satu keputusan kuota. Panggilan gagal total tanpa token tidak
      // memotong kuota.
      // Kuota termasuk dulu, top-up sesudahnya (tidak kedaluwarsa).
      chargeAutopilotQuota(record, apAccess(record, now).kind, now);
      quotaCharged = true;
      record.lastAstraAtMs = now;
      record.promptTokens += astra.promptTokens;
      record.cachedTokens += astra.cachedTokens;
      record.completionTokens += astra.completionTokens;
      record.estimatedCostUsd += estimateAstraCostUsd(
        astra.promptTokens, astra.cachedTokens, astra.completionTokens
      );
    }
    if (astra.decision) {
      decision = astra.decision;
      source = 'astra';
      autopilotStore.setSharedView({
        key: sharedKey, atMs: now, decision: astra.decision,
        scanRegime: scan.regime, scanSourceLabel: scan.sourceLabel,
      });
    } else {
      autopilotAudit(record, 'astra_tidak_valid', astra.error || 'Output Astra tidak valid; jadi tahan.');
      decision = {
        action: 'hold',
        symbol: scan.symbol,
        reason: astra.error || 'Output Astra tidak valid. Tahan dulu, tidak ada EA yang diubah.',
      };
      source = 'astra';
    }
  } else if (record.mode === 'real') {
    decision = {
      action: 'hold', symbol: scan.symbol,
      reason: apAccess(record, now).kind === 'trial'
        ? `Kuota trial ${AUTOPILOT_TRIAL_DECISIONS} keputusan Astra habis. Di AKUN REAL engine tidak mengaktifkan EA sendiri; trial berakhir, lanjutkan di Pro.`
        : 'Kuota 120 keputusan Astra bulan ini habis. Di AKUN REAL engine tidak mengaktifkan EA sendiri; tahan dulu sampai kuota pulih atau top-up.',
    };
    source = 'engine';
    autopilotAudit(record, 'kuota_habis', '[AKUN REAL] Kuota Astra habis; tahan, engine tidak eksekusi real.');
  } else if (apAccess(record, now).kind === 'trial') {
    decision = {
      action: 'hold', symbol: scan.symbol,
      reason: `Kuota trial ${AUTOPILOT_TRIAL_DECISIONS} keputusan Astra habis; trial berakhir dan engine tidak mengaktifkan EA. Lanjutkan di Pro.`,
    };
    source = 'engine';
    autopilotAudit(record, 'kuota_habis', 'Kuota trial Astra habis; tahan, trial berakhir.');
  } else {
    decision =
      apPreset(record).pairMode === 'auto'
        ? engineFallbackDecisionAllPairs(scanResult.summaries, apPreset(record), runningStrategyIds)
        : engineFallbackDecision(scan, apPreset(record), runningStrategyIds);
    source = 'engine';
    autopilotAudit(record, 'kuota_habis', 'Kuota 120 keputusan Astra bulan ini habis; keputusan engine berlabel dipakai.');
  }

  // Koreksi aktivasi (pengguna 2 Jan 2027): skor lolos + kategori
  // cocok = EA aktif menunggu sinyal; hold karena harga belum di
  // tepi range dikoreksi deterministik, risk gate tetap sesudah ini.
  const correctedHold = correctAutopilotHoldWhenCandidateQualifies(
    decision,
    scanResult.summaries,
    presetNow,
    [...runningStrategyIds, ...record.realBots.map((b) => b.strategyId)]
  );
  if (correctedHold.corrected) {
    autopilotAudit(record, 'koreksi_aktivasi',
      `${record.mode === 'real' ? '[AKUN REAL] ' : ''}Hold dikoreksi server: ${correctedHold.decision.reason}`);
    decision = correctedHold.decision;
  }

  // Guard alasan: konteks lintas mode (mis. "uji demo" di keputusan
  // Real), feed umum lama, janji hasil, dan frasa basi kabur dibuang
  // sebelum disimpan/ditampilkan; aksi keputusan tidak berubah.
  decision = { ...decision, reason: sanitizeAutopilotReason(decision.reason, record.mode) };

  // Trigger scan harga/jam titipan Astra: divalidasi terhadap level
  // asli scan ini + preset pengguna. Tidak valid = titipan dibuang
  // beralasan audit, keputusan utamanya tidak berubah.
  let storedTrigger: ReturnType<typeof sanitizeScanTriggers>[number] | null = null;
  if (decision.nextScanTrigger) {
    const checked = validateNextScanTrigger(decision.nextScanTrigger, {
      presetSymbols: autopilotPresetSymbols(presetNow),
      summaries: scanResult.summaries,
      nowMs: now,
    });
    if (!checked.ok) {
      autopilotAudit(record, 'trigger_scan_ditolak', `${record.mode === 'real' ? '[AKUN REAL] ' : ''}${checked.error}`);
      decision = { ...decision, nextScanTrigger: undefined };
    } else {
      decision = { ...decision, nextScanTrigger: checked.trigger };
      record.scanTriggers = sanitizeScanTriggers(record.scanTriggers);
      // Maks 1 trigger harga menunggu per pair+mode: titipan baru
      // menggantikan yang lama di pair yang sama.
      for (const old of record.scanTriggers) {
        if (
          old.status === 'waiting' && old.mode === record.mode &&
          old.symbol === checked.trigger.symbol && old.kind === checked.trigger.kind
        ) {
          old.status = 'cancelled';
          old.outcomeNote = 'Digantikan titipan trigger baru dari keputusan berikutnya.';
        }
      }
      const waiting = record.scanTriggers.filter((t) => t.status === 'waiting' && t.mode === record.mode);
      if (waiting.length >= AUTOPILOT_TRIGGER_MAX_WAITING) {
        autopilotAudit(record, 'trigger_scan_ditolak', `Trigger scan ditolak: sudah ${waiting.length} trigger menunggu (maks ${AUTOPILOT_TRIGGER_MAX_WAITING}).`);
        decision = { ...decision, nextScanTrigger: undefined };
      } else {
        storedTrigger = {
          ...checked.trigger,
          id: newAutopilotDecisionId(),
          mode: record.mode,
          status: 'waiting',
          createdAtMs: now,
          expiresAtMs:
            checked.trigger.kind === 'time' && checked.trigger.atMs
              ? checked.trigger.atMs + 60 * 60_000
              : now + Math.min(AUTOPILOT_TRIGGER_MAX_VALID_MS, (checked.trigger.validHours || 24) * 3_600_000),
        };
        record.scanTriggers.push(storedTrigger);
        autopilotAudit(
          record,
          'trigger_scan_dipasang',
          `${record.mode === 'real' ? '[AKUN REAL] ' : ''}${autopilotTriggerText(storedTrigger)} — ${checked.trigger.reason} Server memantau quote broker tiap menit; terpicu = auto scan langsung.`
        );
      }
    }
  }

  // Tahan wajib menyebut skor tertinggi + kurangnya apa (angka asli).
  const scoredSummaries = scanResult.summaries.filter((x) => x.activationScore !== undefined);
  const topScored = [...scoredSummaries].sort((a, b) => (b.activationScore || 0) - (a.activationScore || 0))[0];
  const thresholdNow = autopilotEffectiveScoreThreshold(presetNow);
  if (decision.action === 'hold' && topScored && !/skor aktivasi/i.test(decision.reason)) {
    decision = {
      ...decision,
      reason: `${decision.reason} Skor aktivasi tertinggi ${topScored.symbol} ${Math.round(topScored.activationScore || 0)}/100 (ambang preset ${thresholdNow})${topScored.activationScoreMissing?.length ? `; kurang: ${topScored.activationScoreMissing.join('; ')}` : ''}.`,
    };
  }
  const chosenForScore =
    scanResult.summaries.find((x) => x.symbol === decision.symbol) || topScored || scan;
  const gate = await autopilotGateFor(record, decision, now, {
    score: chosenForScore.activationScore,
    missing: chosenForScore.activationScoreMissing,
  });
  // Pair keputusan bisa bukan pair terbaik (mode Otomatis menilai
  // semuanya): rezim/harga jurnal mengikuti pair yang dipilih Astra.
  const chosenScan =
    scanResult.summaries.find((x) => x.symbol === decision.symbol) || scan;
  const entry: AutopilotDecisionRecord = {
    id: newAutopilotDecisionId(), atMs: now, trigger, source,
    mode: record.mode, decision, gatePass: gate.pass, gateReasons: gate.reasons,
    status: 'held', quotaCharged,
    scanRegime: chosenScan.regime, scanSourceLabel: chosenScan.sourceLabel,
    activationScore: chosenForScore.activationScore,
    activationThreshold: thresholdNow,
    activationScoreMissing: chosenForScore.activationScoreMissing,
    pattern: presetNow.pattern,
    allowGrid: Boolean(presetNow.allowGrid),
    profitTargetPerPosition: presetNow.profitTargetPerPosition || 0,
  };
  if (!gate.pass) {
    entry.status = 'rejected';
    autopilotAudit(record, 'risk_gate_tolak', gate.reasons.join(' '));
  } else if (decision.action === 'hold') {
    entry.status = 'held';
  } else if (record.mode === 'copilot') {
    entry.status = 'pending_approval';
  } else {
    const outcome = await executeAutopilotDecision(record, decision, now, chosenScan);
    entry.status = 'executed';
    entry.executedBotId = outcome.executedBotId;
    autopilotAudit(record, record.mode === 'real' ? 'eksekusi_real' : 'eksekusi_demo',
      `${record.mode === 'real' ? '[AKUN REAL] ' : ''}${outcome.detail}`);
    notifyAutopilotWa(
      record,
      record.mode === 'real'
        ? `Mira Autopilot AKUN REAL: ${outcome.detail}\nAlasan: ${decision.reason}\nSumber keputusan: ${source === 'engine' ? 'engine (bukan Astra)' : source === 'astra_shared' ? 'pandangan Astra bersama' : 'GPT Astra 6'}. Uang asli bisa rugi, bukan janji profit.`
        : `Mira Autopilot Demo: ${outcome.detail}\nAlasan: ${decision.reason}\nSumber keputusan: ${source === 'engine' ? 'engine (bukan Astra)' : source === 'astra_shared' ? 'pandangan Astra bersama' : 'GPT Astra 6'}. Akun demo MiraTrade, bukan janji profit.`,
      `autopilot-${entry.id}`
    );
  }
  if (storedTrigger) storedTrigger.decisionId = entry.id;
  record.decisions.push(entry);
  recordAutopilotJournal(
    record,
    entry,
    chosenScan.price,
    chosenScan.regimeLabel,
    apPreset(record).pairMode === 'auto' && scanResult.radar
      ? {
          evaluatedSymbols: scanResult.radar.pairs.map((x) => x.symbol),
          pairAssessmentSummary: buildAutopilotAllPairsContext(scanResult.radar.pairs),
        }
      : undefined,
    storedTrigger
      ? {
          kind: storedTrigger.kind,
          symbol: storedTrigger.symbol,
          level: storedTrigger.level,
          atMs: storedTrigger.atMs,
          reason: storedTrigger.reason,
          levelLabel: storedTrigger.levelLabel,
          status: 'waiting',
        }
      : undefined
  );
  record.lastRegime = chosenScan.regime;
  record.lastSessionKey = autopilotSessionKey(now);
  record.lastDecisionAtMs = now;
  // Sidik jari auto scan mengikuti scan keputusan ini supaya scan
  // berikutnya yang hasilnya sama tidak memanggil Astra lagi.
  apScanState(record).fingerprint = scanResult.fingerprint;
  apScanState(record).lastScanAtMs = now;
  apScanState(record).nextScanAtMs = preScan?.validUntilMs || now + AUTOPILOT_SCAN_VALIDITY_MS;
  apScanState(record).sourceLabel = scan.sourceLabel;
  apScanState(record).knownBotIds = autopilotActiveBotIds(record, now);
  autopilotStore.save(record);
  // Keputusan ke-30 trial / lewat 7 hari: trial berakhir sekarang juga.
  await endAutopilotTrialIfNeeded(
    record, record.planId,
    Boolean(record.planExpiresAtMs && Date.now() > record.planExpiresAtMs)
  );
  return entry;
}

app.get('/api/autopilot/trial', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const sub = await fetchCallerSubscription(caller);
  const record = autopilotStore.get(caller.uid);
  record.planId = sub.planId;
  record.planExpiresAtMs = sub.expiresAtMs;
  await endAutopilotTrialIfNeeded(record, sub.planId, sub.status === 'EXPIRED');
  autopilotStore.save(record);
  return res.json({
    ok: true,
    trial: autopilotTrialView(record, sub.planId, sub.status === 'EXPIRED'),
    serverTime: Date.now(),
  });
});

app.post('/api/autopilot/trial/claim', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const sub = await fetchCallerSubscription(caller);
  const record = autopilotStore.get(caller.uid);
  record.planId = sub.planId;
  record.planExpiresAtMs = sub.expiresAtMs;
  if (sub.planId === 'PRO' && sub.status !== 'EXPIRED') {
    return res.status(409).json({ ok: false, code: 'AUTOPILOT_TRIAL_NOT_NEEDED', error: 'Paket Pro sudah termasuk Mira Autopilot 120 keputusan Astra/bulan; trial tidak perlu diklaim.' });
  }
  if (sub.planId !== 'ADVANCED' || sub.status === 'EXPIRED') {
    return res.status(403).json({ ok: false, code: 'AUTOPILOT_TRIAL_ADVANCED_ONLY', error: 'Uji coba Mira Autopilot hanya untuk paket Advanced aktif. Basic tidak bisa klaim; upgrade ke Advanced atau Pro.' });
  }
  const claimed = autopilotStore.claimTrial(caller.uid);
  if (!claimed.ok) {
    return res.status(409).json({
      ok: false,
      code: claimed.code === 'already_claimed' ? 'AUTOPILOT_TRIAL_ALREADY_CLAIMED' : 'AUTOPILOT_TRIAL_SLOTS_FULL',
      error: claimed.code === 'already_claimed'
        ? 'Trial Advanced Mira Autopilot hanya sekali per akun dan sudah pernah diklaim.'
        : `Slot uji coba bulan ini habis (${AUTOPILOT_TRIAL_SLOTS_PER_MONTH} slot). Coba lagi bulan berikutnya, atau lanjut langsung di Pro.`,
      trial: autopilotTrialView(claimed.record, sub.planId, false),
    });
  }
  claimed.record.planId = sub.planId;
  claimed.record.planExpiresAtMs = sub.expiresAtMs;
  autopilotAudit(claimed.record, 'trial_klaim',
    `Trial Advanced Mira Autopilot diklaim: ${AUTOPILOT_TRIAL_DAYS} hari, ${AUTOPILOT_TRIAL_DECISIONS} keputusan Astra, termasuk Real maks ${AUTOPILOT_TRIAL_MAX_POSITIONS} posisi bersamaan. Slot bulan ini tersisa ${autopilotStore.trialSlotsRemaining()}/${AUTOPILOT_TRIAL_SLOTS_PER_MONTH}.`);
  autopilotStore.save(claimed.record);
  return res.json({
    ...autopilotPublicState(claimed.record),
    trial: autopilotTrialView(claimed.record, sub.planId, false),
  });
});

app.get('/api/autopilot/status', async (req, res) => {
  const ctx = await requireAutopilotProCaller(req, res, { allowEndedTrialRead: true });
  if (!ctx) return;
  autopilotStore.save(ctx.record);
  return res.json(
    autopilotPublicState(ctx.record, String(req.query.accountLogin || ''), String(req.query.currency || ''))
  );
});

app.get('/api/autopilot/pair-specs', async (req, res) => {
  const ctx = await requireAutopilotProCaller(req, res);
  if (!ctx) return;
  const { record } = ctx;
  const modeRaw = String(req.query.mode || record.mode);
  const mode = (modeRaw === 'real' ? 'real' : 'demo') as AutopilotMode;
  const checks = await Promise.all(
    AUTOPILOT_SYMBOLS.map(async (symbol) => ({
      ...(await autopilotSymbolSpecCheck(record, symbol, { mode })),
      symbol,
      checkOnly: AUTOPILOT_SPEC_CHECK_SYMBOLS.includes(symbol),
    }))
  );
  return res.json({ ok: true, mode, pairSpecs: checks, serverTime: Date.now() });
});

app.post('/api/autopilot/settings', async (req, res) => {
  const ctx = await requireAutopilotProCaller(req, res);
  if (!ctx) return;
  const { record } = ctx;
  const modeRaw = String(req.body?.mode || record.mode);
  if (modeRaw !== 'copilot' && modeRaw !== 'demo' && modeRaw !== 'real') {
    return res.status(400).json({ ok: false, error: 'Mode autopilot tidak dikenal.' });
  }
  const targetMode = modeRaw as AutopilotMode;
  const wantsEnable = req.body?.enabled === true && (!record.enabled || record.mode !== targetMode);
  // Preset Demo wajib diatur dulu sebelum menyala pertama kali.
  if (targetMode !== 'real' && wantsEnable && !req.body?.preset && !autopilotPresetConfigured(record)) {
    return res.status(409).json({
      ok: false,
      code: 'AUTOPILOT_PRESET_REQUIRED',
      error: 'Atur preset autopilot dulu (batas rugi, batas keuntungan, maks posisi, lot, jam aktif), lalu Simpan & Nyalakan.',
    });
  }
  // Real: preset Real terpisah + persetujuan risiko wajib tercatat
  // sebelum boleh menyala. Tanpa itu server menolak, apa pun UI-nya.
  let realPresetChecked: AutopilotPreset | null = null;
  if (req.body?.realPreset !== undefined) {
    const checked = validateAutopilotRealPreset(req.body.realPreset);
    if (!checked.ok) return res.status(400).json({ ok: false, code: 'AUTOPILOT_REAL_PRESET_INVALID', error: checked.error });
    realPresetChecked = checked.preset;
  }
  if (targetMode === 'real' && req.body?.preset !== undefined && !realPresetChecked) {
    // Preset yang dikirim saat mode Real divalidasi pagar keras Real.
    const checked = validateAutopilotRealPreset(req.body.preset);
    if (!checked.ok) return res.status(400).json({ ok: false, code: 'AUTOPILOT_REAL_PRESET_INVALID', error: checked.error });
    realPresetChecked = checked.preset;
  }
  // Pair baru wajib cek spek hanya boleh dicentang/dipilih bila
  // spesifikasi akun broker terbaca dan risiko lot efektif masuk
  // batas rugi preset. ETH boleh dicentang saat
  // spek belum terbaca, tetapi pair yang risiko lot efektifnya
  // TERBUKTI melewati batas/pagar terkunci sebelum dicentang
  // (2 Jan 2027: jangan centang pair yang tidak akan pernah jalan).
  const presetToCheck = realPresetChecked ||
    (targetMode !== 'real' && req.body?.preset ? sanitizeAutopilotPreset(req.body.preset) : null);
  if (presetToCheck) {
    const wanted = autopilotPresetSymbols(presetToCheck).filter((sym) =>
      AUTOPILOT_SPEC_REQUIRED_SYMBOLS.includes(sym)
    );
    for (const sym of wanted) {
      const check = await autopilotSymbolSpecCheck(record, sym, {
        presetLot: presetToCheck.maxLot,
        mode: targetMode,
      });
      const hardLock = !check.ok &&
        (AUTOPILOT_SPEC_CHECK_SYMBOLS.includes(sym) || check.effectiveLot !== undefined);
      if (hardLock) {
        return res.status(409).json({
          ok: false,
          code: 'AUTOPILOT_PAIR_SPEC_NOT_READY',
          error: `${sym} belum bisa dipilih: ${check.reason}`,
        });
      }
    }
  }
  const consentGiven = req.body?.realConsent === true || Boolean(record.realConsentAtMs);
  if (targetMode === 'real' && wantsEnable) {
    if (!realPresetChecked && !record.realPresetConfiguredAtMs) {
      return res.status(409).json({
        ok: false,
        code: 'AUTOPILOT_REAL_PRESET_REQUIRED',
        error: 'Atur preset Autopilot Real dulu (pair, batas rugi/keuntungan, maks posisi terbuka bersamaan, lot pilihanmu, jam aktif), lalu Simpan & Nyalakan.',
      });
    }
    if (!consentGiven) {
      return res.status(409).json({
        ok: false,
        code: 'AUTOPILOT_REAL_CONSENT_REQUIRED',
        error: 'Centang persetujuan risiko AKUN REAL dulu sebelum Autopilot Real menyala.',
      });
    }
    if (apAccess(record).trialActive) {
      const guardLoss = req.body?.dailyGuard !== undefined
        ? Number((req.body.dailyGuard as { lossLimit?: unknown })?.lossLimit) || 0
        : autopilotDailyGuardView(record, String(req.body?.accountLogin || record.realAccountLogin || '')).lossLimit;
      if (!(guardLoss > 0)) {
        return res.status(409).json({
          ok: false,
          code: 'AUTOPILOT_TRIAL_LOSS_LIMIT_REQUIRED',
          error: 'Trial Advanced mode Real wajib batas rugi harian lebih dari 0. Isi batas rugi di preset, lalu Simpan & Nyalakan.',
        });
      }
    }
    const login = String(req.body?.accountLogin || '').replace(/[^0-9]/g, '').slice(0, 20);
    const ensured = await ensureAutopilotRealSession(record, {
      caller: ctx.caller,
      login,
      serverName: String(req.body?.accountServerName || ''),
      tickerAllAccountId: String(req.body?.tickerAllAccountId || ''),
    });
    if (!ensured.session) {
      return res.status(409).json({
        ok: false,
        code: 'AUTOPILOT_REAL_ACCOUNT_REQUIRED',
        error: ensured.message,
      });
    }
    record.realAccountLogin = ensured.session.accountLogin;
    record.realServerName = ensured.session.serverName;
    record.realTickerAllAccountId = ensured.session.tickerAllAccountId;
  }
  if (req.body?.dailyGuard !== undefined) {
    const checked = validateAutopilotDailyGuard(req.body.dailyGuard);
    if (!checked.ok) return res.status(400).json({ ok: false, error: checked.error });
    applyAutopilotDailyGuard(
      record,
      checked.guard,
      String(req.body?.accountLogin || record.realAccountLogin || ''),
      Number(req.body?.usdIdrRate) || undefined
    );
  }
  if (typeof req.body?.weeklyReportEnabled === 'boolean') {
    record.weeklyReportEnabled = req.body.weeklyReportEnabled;
  }
  // Bahasa tampilan saja: tidak menyentuh preset/mode/status nyala.
  if (req.body?.language === 'id' || req.body?.language === 'en') {
    record.uiLanguage = req.body.language;
  }
  const wasEnabled = record.enabled;
  const wasMode = record.mode;
  record.mode = targetMode;
  if (typeof req.body?.enabled === 'boolean') record.enabled = req.body.enabled;
  if (realPresetChecked) {
    record.realPreset = realPresetChecked;
    record.realPresetConfiguredAtMs = Date.now();
  } else if (targetMode !== 'real' && req.body?.preset) {
    record.preset = sanitizeAutopilotPreset(req.body.preset);
    record.presetConfiguredAtMs = Date.now();
  }
  if (req.body?.realConsent === true && !record.realConsentAtMs) {
    record.realConsentAtMs = Date.now();
    autopilotAudit(record, 'real_consent', '[AKUN REAL] Persetujuan risiko Autopilot Real dicentang pengguna.');
  }
  if (req.body?.realConsent === false) {
    record.realConsentAtMs = undefined;
    if (record.mode === 'real') record.enabled = false;
  }
  // Chip pair = pilihan Manual satu pair, preset mode aktif saja
  // (Real/Demo terpisah). Pair cek spek tetap wajib lolos spek dulu.
  if (req.body?.symbol !== undefined) {
    const symbol = normalizeAutopilotSymbol(req.body.symbol);
    if (!symbol) {
      return res.status(400).json({
        ok: false,
        error: isDisabledCryptoSymbol(req.body.symbol)
          ? `Pair ${String(req.body.symbol)} dinonaktifkan broker Exness, hanya BTC/ETH yang bisa.`
          : `Pair autopilot hanya ${AUTOPILOT_SYMBOLS.join(', ')}.`,
      });
    }
    if (AUTOPILOT_SPEC_CHECK_SYMBOLS.includes(symbol)) {
      const check = await autopilotSymbolSpecCheck(record, symbol);
      if (!check.ok) {
        return res.status(409).json({
          ok: false,
          code: 'AUTOPILOT_PAIR_SPEC_NOT_READY',
          error: `${symbol} belum bisa dipilih: ${check.reason}`,
        });
      }
    }
    const manual = { symbol, pairMode: 'manual' as const, symbols: [symbol], radarMode: false };
    if (record.mode === 'real') record.realPreset = { ...record.realPreset, ...manual };
    else record.preset = { ...record.preset, ...manual };
  }
  if (!record.enabled && wasEnabled) {
    cancelWaitingAutopilotTriggers(record, 'Autopilot dimatikan pengguna; trigger menunggu dibatalkan.');
  }
  autopilotAudit(
    record, 'settings',
    `${record.mode === 'real' ? '[AKUN REAL] ' : ''}Mode ${record.mode}, autopilot ${record.enabled ? 'nyala' : 'mati'}, preset ${apPreset(record).pairMode === 'auto' ? `Otomatis ${apPreset(record).symbols.join('/')}` : `Manual ${apPreset(record).symbol}`} lot maks ${apPreset(record).maxLot}, maks ${apPreset(record).maxPositions} posisi, pola ${autopilotPatternDef(apPreset(record)).label}, GRID ${apPreset(record).allowGrid ? 'diizinkan' : 'mati'}, target per posisi ${apPreset(record).profitTargetPerPosition || 0}.`
  );
  autopilotStore.save(record);
  const justStarted = record.enabled && (!wasEnabled || wasMode !== record.mode);
  if (justStarted && !autopilotInFlight.has(record.uid)) {
    autopilotInFlight.add(record.uid);
    try {
      await runAutopilotAutoScan(record, 'enable');
    } catch (err) {
      console.warn('[autopilot] auto scan nyala gagal', err instanceof Error ? err.message : err);
    } finally {
      autopilotInFlight.delete(record.uid);
    }
  }
  return res.json(
    autopilotPublicState(record, String(req.body?.accountLogin || ''), String(req.body?.currency || ''))
  );
});

/**
 * Sinkronisasi bot Real dari aplikasi pengguna: aplikasi menjalankan
 * desired bot server di akun real terhubung (jalur bot existing) dan
 * melaporkan bot yang benar-benar ada + serinya. Bot yang dihapus
 * manual pengguna dilaporkan removedBotIds -> desired dihapus server
 * dan auto scan EA hilang jalan (Astra hanya bila perlu pengganti).
 */
app.post('/api/autopilot/real-sync', async (req, res) => {
  const ctx = await requireAutopilotProCaller(req, res);
  if (!ctx) return;
  const { record } = ctx;
  const serials = (req.body?.serials && typeof req.body.serials === 'object')
    ? req.body.serials as Record<string, unknown>
    : {};
  for (const bot of record.realBots) {
    const serial = String(serials[bot.botId] || '');
    if (/^BOT-\d{3,4}$/.test(serial)) bot.serial = serial;
  }
  const removed = Array.isArray(req.body?.removedBotIds)
    ? req.body.removedBotIds.map((x: unknown) => String(x)).slice(0, 10)
    : [];
  const removedExisting = record.realBots.filter((b) => removed.includes(b.botId));
  if (removedExisting.length) {
    record.realBots = record.realBots.filter((b) => !removed.includes(b.botId));
    for (const b of removedExisting) finishAutopilotThesis(record, b.botId, 'EA dihapus manual pengguna; tesis selesai.');
    autopilotAudit(record, 'real_ea_removed',
      `[AKUN REAL] EA autopilot dihapus manual pengguna: ${removedExisting.map((b) => b.botId).join(', ')}.`);
  }
  autopilotStore.save(record);
  if (removedExisting.length && record.enabled && record.mode === 'real' && !autopilotInFlight.has(record.uid)) {
    autopilotInFlight.add(record.uid);
    try {
      await runAutopilotAutoScan(record, 'ea_removed');
    } catch (err) {
      console.warn('[autopilot] auto scan EA hilang Real gagal', err instanceof Error ? err.message : err);
    } finally {
      autopilotInFlight.delete(record.uid);
    }
  }
  return res.json(autopilotPublicState(record));
});

app.post('/api/autopilot/decide', async (req, res) => {
  const ctx = await requireAutopilotProCaller(req, res);
  if (!ctx) return;
  const { record } = ctx;
  if (!record.enabled) {
    return res.status(409).json({ ok: false, error: 'Autopilot masih mati. Nyalakan dulu di panel Mira Autopilot.' });
  }
  if (autopilotInFlight.has(record.uid)) {
    return res.status(409).json({ ok: false, error: 'Keputusan autopilot sedang diproses. Tunggu sebentar.' });
  }
  autopilotInFlight.add(record.uid);
  try {
    const entry = await runAutopilotDecision(record, 'manual');
    return res.json({ ...autopilotPublicState(record), decision: entry });
  } finally {
    autopilotInFlight.delete(record.uid);
  }
});

app.post('/api/autopilot/approve', async (req, res) => {
  const ctx = await requireAutopilotProCaller(req, res);
  if (!ctx) return;
  const { record } = ctx;
  const decisionId = String(req.body?.decisionId || '');
  const entry = record.decisions.find((d) => d.id === decisionId);
  if (!entry || entry.status !== 'pending_approval') {
    return res.status(404).json({ ok: false, error: 'Rekomendasi Co-pilot tidak ditemukan atau sudah diproses.' });
  }
  if (Date.now() - entry.atMs > 60 * 60_000) {
    entry.status = 'expired';
    autopilotStore.save(record);
    return res.status(410).json({ ok: false, error: 'Rekomendasi sudah kedaluwarsa (lebih dari 1 jam). Minta keputusan baru.' });
  }
  // Risk gate diperiksa ulang saat Setujui: preset/jam/posisi bisa berubah.
  const gate = await autopilotGateFor(record, entry.decision, Date.now(), { score: entry.activationScore, missing: entry.activationScoreMissing });
  entry.gatePass = gate.pass;
  entry.gateReasons = gate.reasons;
  if (!gate.pass) {
    entry.status = 'rejected';
    autopilotAudit(record, 'risk_gate_tolak_setujui', gate.reasons.join(' '));
    autopilotStore.save(record);
    return res.json({ ...autopilotPublicState(record), decision: entry });
  }
  const outcome = await executeAutopilotDecision(record, entry.decision);
  entry.status = 'approved_executed';
  entry.executedBotId = outcome.executedBotId;
  ensureAutopilotJournal(record);
  const journalEntry = record.journal.find((j) => j.id === entry.id);
  if (journalEntry) {
    journalEntry.status = entry.status;
    journalEntry.executedBotId = outcome.executedBotId;
  }
  autopilotAudit(record, 'co_pilot_setujui', outcome.detail);
  autopilotStore.save(record);
  notifyAutopilotWa(
    record,
    `Mira Autopilot Co-pilot disetujui: ${outcome.detail}\nAkun demo MiraTrade, bukan janji profit.`,
    `autopilot-approve-${entry.id}`
  );
  return res.json({ ...autopilotPublicState(record), decision: entry });
});

app.post('/api/autopilot/reject', async (req, res) => {
  const ctx = await requireAutopilotProCaller(req, res);
  if (!ctx) return;
  const { record } = ctx;
  const decisionId = String(req.body?.decisionId || '');
  const entry = record.decisions.find((d) => d.id === decisionId);
  if (!entry || entry.status !== 'pending_approval') {
    return res.status(404).json({ ok: false, error: 'Rekomendasi Co-pilot tidak ditemukan atau sudah diproses.' });
  }
  entry.status = 'dismissed_by_user';
  autopilotAudit(record, 'co_pilot_tolak', 'Rekomendasi Co-pilot ditolak pengguna; tidak ada perubahan EA.');
  autopilotStore.save(record);
  return res.json({ ...autopilotPublicState(record), decision: entry });
});

app.post('/api/autopilot/kill-switch', async (req, res) => {
  const ctx = await requireAutopilotProCaller(req, res, { allowEndedTrialRead: true });
  if (!ctx) return;
  const { record } = ctx;
  const wasReal = record.mode === 'real';
  const realCount = record.realBots.length;
  const stopped = await stopAutopilotBots(record, 'Autopilot dimatikan (kill-switch); trigger menunggu dibatalkan.');
  autopilotAudit(
    record, 'kill_switch',
    `${wasReal || realCount ? '[AKUN REAL] ' : ''}Autopilot dimatikan. ${stopped.length} EA autopilot dihentikan; pending bot dibatalkan terverifikasi, posisi terbuka tidak ditutup paksa, bot manual tidak disentuh.`
  );
  autopilotStore.save(record);
  notifyAutopilotWa(
    record,
    wasReal || realCount
      ? `Mira Autopilot AKUN REAL dimatikan (kill-switch). ${realCount} EA autopilot Real dihentikan, pending dibatalkan. Posisi terbuka tidak ditutup paksa.`
      : `Mira Autopilot dimatikan (kill-switch). ${stopped.length} EA autopilot dihentikan di akun demo. Posisi terbuka tidak ditutup paksa.`,
    `autopilot-kill-${Date.now()}`
  );
  return res.json({ ...autopilotPublicState(record), stoppedBotIds: stopped });
});

app.get('/api/admin/autopilot/usage', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  if (!caller.isAdmin) return res.status(403).json({ ok: false, error: 'Hanya superadmin.' });
  return res.json({
    ok: true,
    quotaPerMonth: AUTOPILOT_QUOTA_PER_MONTH,
    trial: autopilotStore.adminTrialSummary(),
    model: (process.env.OPENAI_AUTOPILOT_MODEL || 'gpt-6-astra').trim() || 'gpt-6-astra',
    ...autopilotStore.adminUsageSummary(),
  });
});

// Scheduler auto scan autopilot: cek tiap 5 menit hanya pengguna Pro
// yang menyalakan autopilot, di dalam jam preset (BTCUSD 24 jam).
// Auto scan jalan bila EA autopilot hilang (dihapus manual/dimatikan/
// deadline habis) atau masa berlaku scan habis (nextScanAtMs). Scan
// engine candle broker gratis; Astra hanya bila sidik jari berubah
// (jeda 30 menit, perubahan besar breakout/volatil boleh lewat).
// Idempoten: sidik jari + knownBotIds + nextScanAtMs persisten,
// restart server tidak mendobel keputusan untuk sidik jari sama.
let autopilotCycleRunning = false;
async function runAutopilotCycle(): Promise<void> {
  if (autopilotCycleRunning || !demoEngine.isLeader()) return;
  autopilotCycleRunning = true;
  try {
    const now = Date.now();
    // Mira Belajar: nilai jurnal lewat 24 jam + laporan WA mingguan
    // jalan walau autopilot mati (keputusan lama tetap dinilai).
    for (const record of autopilotStore.listAll()) {
      // Trial berakhir (7 hari/kuota/paket) dimatikan server walau
      // aplikasi tertutup; upgrade Pro menutup trial tanpa mematikan.
      if (record.trial && !record.trial.endedAtMs && !autopilotInFlight.has(record.uid)) {
        await endAutopilotTrialIfNeeded(
          record, record.planId,
          Boolean(record.planExpiresAtMs && now > record.planExpiresAtMs), now
        ).catch(() => false);
      }
      if (!apAccess(record, now).active && !apAccess(record, now).trialClaimed) continue;
      if (autopilotInFlight.has(record.uid)) continue;
      try {
        const changed = await evaluateAutopilotJournal(record);
        const reported = maybeSendAutopilotWeeklyReport(record);
        if (changed || reported) autopilotStore.save(record);
      } catch (err) {
        console.warn('[autopilot] penilaian jurnal gagal', err instanceof Error ? err.message : err);
      }
    }
    for (const record of autopilotStore.listEnabled()) {
      if (autopilotInFlight.has(record.uid)) continue;
      if (!apAccess(record, now).active) continue;
      if (apPreset(record).pairMode !== 'auto' && !withinPresetHours(apPreset(record), now)) continue;
      const activeBotIds = autopilotActiveBotIds(record, now);
      const known = apScanState(record).knownBotIds.length
        ? apScanState(record).knownBotIds
        : record.mode === 'real'
          ? record.realBots.map((b) => b.botId)
          : [...record.autopilotBotIds];
      const eaRemoved = known.some((id) => !activeBotIds.includes(id));
      const scanDue = !apScanState(record).nextScanAtMs || now >= apScanState(record).nextScanAtMs;
      if (!eaRemoved && !scanDue) continue;
      autopilotInFlight.add(record.uid);
      try {
        await runAutopilotAutoScan(record, eaRemoved ? 'ea_removed' : 'expiry');
      } catch (err) {
        console.warn('[autopilot] auto scan siklus gagal', err instanceof Error ? err.message : err);
      } finally {
        autopilotInFlight.delete(record.uid);
      }
    }
  } finally {
    autopilotCycleRunning = false;
  }
}
const autopilotTimer = setInterval(() => { void runAutopilotCycle(); }, AUTOPILOT_SCHEDULER_INTERVAL_MS);
autopilotTimer.unref?.();

/**
 * Pemantau target profit per open posisi (preset pengguna, mis.
 * Rp13.000): lapisan server di atas EA ATR. Tiap 20 detik floating
 * posisi bot AUTOPILOT saja dinilai; mencapai target = posisi bot
 * itu ditutup + pending bot itu dibatalkan (GRID satu keranjang
 * total). Posisi manual/bot lain tidak disentuh, aplikasi tertutup
 * tetap jalan. Penjaga harian Maksimal Loss/Profit tetap otoritas
 * kunci hari itu: bila sedang mengunci, pemantau ini diam (penjaga
 * yang menutup). Hasil tutup bisa tidak persis nominal target
 * karena spread/gerak harga — dicatat apa adanya di audit/WA.
 */
let autopilotTargetCycleRunning = false;
const autopilotTargetLastHit = new Map<string, number>();
async function runAutopilotProfitTargetCycle(): Promise<void> {
  if (autopilotTargetCycleRunning || !demoEngine.isLeader()) return;
  autopilotTargetCycleRunning = true;
  try {
    for (const record of autopilotStore.listEnabled()) {
      if (!apAccess(record).active) continue;
      const preset = apPreset(record);
      const target = Number(preset.profitTargetPerPosition) || 0;
      if (target <= 0) continue;
      try {
        if (record.mode === 'real') {
          if (autopilotGuardLocked(record.uid)) continue;
          const bots = record.realBots.filter((b) => b.deadlineMs > Date.now() && b.serial);
          if (!bots.length) continue;
          const session = autopilotRealSession(record);
          if (!session) continue;
          const detail = await fetchTickerAllAccountDetail(
            session.tickerAllAccountId, session.apiToken, 12000).catch(() => null);
          if (!detail?.info?.online) continue;
          const serialOf = (comment: unknown) =>
            String(comment || '').trim().replace(/^MiraTrade-/, '');
          const hits = evaluateAutopilotProfitTargets({
            target,
            autopilotBotKeys: bots.map((b) => b.serial as string),
            gridBotKeys: bots.filter((b) => b.strategyId === AUTOPILOT_GRID_STRATEGY_ID).map((b) => b.serial as string),
            positions: (detail.positions || []).map((pos: any) => ({
              id: String(pos.id), botKey: serialOf(pos.comment),
              symbol: pos.symbol, unrealizedProfit: Number(pos.unrealizedProfit || 0),
            })),
          });
          for (const hit of hits) {
            const bot = bots.find((b) => b.serial === hit.botKey);
            const dedupe = `${record.uid}|${hit.botKey}|${hit.positionIds.join(',')}`;
            if (Date.now() - (autopilotTargetLastHit.get(dedupe) || 0) < 60_000) continue;
            autopilotTargetLastHit.set(dedupe, Date.now());
            let closed = 0;
            for (const posId of hit.positionIds) {
              const r = await tickerAllFetchJson(
                `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/positions/${encodeURIComponent(posId)}`,
                session.apiToken, { method: 'DELETE' }, 15000).catch(() => null);
              if (r?.ok || r?.status === 404) closed += 1;
            }
            for (const order of detail.orders || []) {
              if (serialOf((order as any).comment) !== hit.botKey) continue;
              await tickerAllFetchJson(
                `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/orders/${encodeURIComponent(String((order as any).id))}`,
                session.apiToken, { method: 'DELETE' }, 15000).catch(() => null);
            }
            const currency = detail.info.currency || 'IDR';
            const line = `[AKUN REAL] Target profit per posisi tercapai: ${bot ? scalpingPreset(bot.strategyId as never).name : hit.botKey} ${bot?.symbol || ''}${hit.isGrid ? ' (keranjang GRID)' : ''} floating ${hit.floating} ${currency} mencapai target preset ${target} ${currency}; ${closed} posisi bot autopilot ditutup server dan pending bot itu dibatalkan. Hasil tutup bisa tidak persis nominal karena spread/gerak harga. Posisi manual tidak disentuh.`;
            autopilotAudit(record, 'target_profit_posisi', line);
            notifyAutopilotWa(record, `Mira Autopilot AKUN REAL: ${line}`, `autopilot-target-${dedupe}-${Math.floor(Date.now() / 60_000)}`);
            autopilotStore.save(record);
          }
        } else {
          const demoState = demoEngine.getState(record.uid);
          const positions = (demoState?.openPositions || [])
            .filter((pos) => pos.botId && record.autopilotBotIds.includes(pos.botId));
          if (!positions.length) continue;
          const hits = evaluateAutopilotProfitTargets({
            target,
            autopilotBotKeys: [...record.autopilotBotIds],
            gridBotKeys: positions
              .filter((pos) => pos.strategyId === AUTOPILOT_GRID_STRATEGY_ID)
              .map((pos) => pos.botId as string),
            positions: positions.map((pos) => ({
              id: pos.id, botKey: pos.botId as string,
              symbol: pos.symbol, unrealizedProfit: Number(pos.unrealizedPnl || 0),
            })),
          });
          for (const hit of hits) {
            const dedupe = `${record.uid}|${hit.botKey}|${hit.positionIds.join(',')}`;
            if (Date.now() - (autopilotTargetLastHit.get(dedupe) || 0) < 60_000) continue;
            autopilotTargetLastHit.set(dedupe, Date.now());
            let closed = 0;
            for (const posId of hit.positionIds) {
              const r = await demoEngine.closePosition(record.uid, posId).catch(() => null);
              if (r) closed += 1;
            }
            const line = `Target profit per posisi tercapai di demo${hit.isGrid ? ' (keranjang GRID)' : ''}: floating $${hit.floating} mencapai target preset $${target}; ${closed} posisi bot autopilot ditutup server. Hasil bisa tidak persis nominal karena spread/gerak harga. Posisi manual tidak disentuh.`;
            autopilotAudit(record, 'target_profit_posisi', line);
            notifyAutopilotWa(record, `Mira Autopilot Demo: ${line}`, `autopilot-target-${dedupe}-${Math.floor(Date.now() / 60_000)}`);
            autopilotStore.save(record);
          }
        }
      } catch (err) {
        console.warn('[autopilot] pemantau target profit gagal', err instanceof Error ? err.message : err);
      }
    }
  } finally {
    autopilotTargetCycleRunning = false;
  }
}
const autopilotTargetTimer = setInterval(() => { void runAutopilotProfitTargetCycle(); }, 20_000);
autopilotTargetTimer.unref?.();

/**
 * Penjaga tesis EA Hidup (ide pengguna 2 Jan 2027): engine server
 * gratis tanpa kuota Astra memeriksa tesis tiap bot autopilot saat
 * candle M5 tertutup baru, dari candle broker Exness H1/M15/M5.
 * Dua konfirmasi = tesis gugur: posisi bot itu ditutup sebelum TP/SL,
 * pending bot dibatalkan, bot dimatikan, lalu auto scan (Astra hanya
 * memilih pengganti sesuai pacing/pola/kuota/risk gate). Satu
 * konfirmasi/sumbu saja = melemah, tidak tutup (anti-noise). Posisi
 * manual/EA manual tidak pernah disentuh; bot lama tanpa tesis
 * dicatat tesisnya dari scan pertama, tidak ditutup buta.
 */
async function thesisScanForSymbol(
  record: AutopilotUserRecord,
  symbol: string
): Promise<
  | { summary: AutopilotScanSummary & { price?: number; lastCandleTime?: number; closes?: number[] }; m5Close: number | null; m5High: number | null; m5Low: number | null }
  | { error: string }
> {
  const prefer = record.mode === 'real' ? 'any' : 'demo';
  const result = await runMarketScanForUid(record.uid, symbol, prefer, { forceFresh: true });
  if ('error' in result || !result.scan.ok) {
    return { error: 'error' in result ? result.error : 'data scan tidak lengkap' };
  }
  const raw = result.scan as typeof result.scan & {
    price?: number; lastCandleTime?: number;
    indicators?: Array<{ key: string; value: string }>;
    timeframes?: Array<{ timeframe: string; regime?: string; direction?: string; mini?: {
      closes?: number[]; support: number | null; resistance: number | null;
      trendline: { y1: number; y2: number } | null;
      fibonacci: { levels: Array<{ ratio: number; price: number }> } | null;
      swings: Array<{ price: number; kind: string }>;
    } }>;
  };
  const levels = (raw.timeframes || []).flatMap((tf) => {
    const mini = tf.mini;
    if (!mini) return [];
    const out: Array<{ price: number; kind: 'support' | 'resistance' | 'fibonacci' | 'trendline' | 'swing'; label: string; timeframe: string }> = [];
    if (mini.support) out.push({ price: mini.support, kind: 'support', label: 'Support', timeframe: tf.timeframe });
    if (mini.resistance) out.push({ price: mini.resistance, kind: 'resistance', label: 'Resistance', timeframe: tf.timeframe });
    for (const l of mini.fibonacci?.levels || []) {
      out.push({ price: l.price, kind: 'fibonacci', label: `Fibonacci ${String(l.ratio).replace('.', ',')}`, timeframe: tf.timeframe });
    }
    if (mini.trendline) out.push({ price: mini.trendline.y2, kind: 'trendline', label: 'Trendline', timeframe: tf.timeframe });
    for (const sw of mini.swings || []) {
      out.push({ price: sw.price, kind: 'swing', label: sw.kind === 'high' ? 'Swing high' : 'Swing low', timeframe: tf.timeframe });
    }
    return out.filter((l) => Number.isFinite(l.price) && l.price > 0);
  });
  const m5Mini = (raw.timeframes || []).find((tf) => tf.timeframe === 'M5')?.mini;
  const closes = (m5Mini?.closes || []).filter((c) => Number.isFinite(c) && c > 0);
  const summary: AutopilotScanSummary & { price?: number; lastCandleTime?: number; closes?: number[] } = {
    symbol,
    regime: raw.regime,
    regimeLabel: raw.regimeLabel,
    direction: raw.direction,
    confidenceScore: raw.confidenceScore,
    summary: raw.summary,
    suitableCategories: raw.suitableCategories,
    avoidCategories: raw.avoidCategories,
    sourceLabel: result.sourceLabel,
    price: raw.price,
    levels,
    timeframeDirections: (raw.timeframes || []).map((tf) => tf.direction || 'NETRAL'),
    timeframeRegimes: (raw.timeframes || []).map((tf) => tf.regime || ''),
    lastCandleTime: raw.lastCandleTime,
    closes,
  };
  attachActivationScore(record, summary, null);
  // Candle M5 tertutup terakhir dari sesi broker yang sama untuk
  // membedakan tutup di luar range vs sumbu saja.
  let m5Close: number | null = closes.length ? closes[closes.length - 1] : null;
  let m5High: number | null = null;
  let m5Low: number | null = null;
  const session = brokerSessionForUid(record.uid, prefer);
  if (session) {
    const brokerSymbol = await resolveTickerAllBrokerSymbol(session, symbol).catch(() => result.brokerSymbol);
    const candles = await fetchTickerAllBrokerCandles(session, brokerSymbol, 'M5', 5).catch(() => []);
    const closed = candles.filter((c) => (c.time + 300) * 1000 <= Date.now());
    const last = closed[closed.length - 1];
    if (last) {
      m5Close = last.close;
      m5High = last.high;
      m5Low = last.low;
      summary.lastCandleTime = last.time;
    }
  }
  return { summary, m5Close, m5High, m5Low };
}

async function closeThesisBotPositions(
  record: AutopilotUserRecord,
  thesis: AutopilotThesis,
  opts: { stopBot: boolean }
): Promise<number> {
  let closed = 0;
  if (record.mode === 'real') {
    const bot = record.realBots.find((b) => b.botId === thesis.botId);
    const session = autopilotRealSession(record);
    if (bot?.serial && session) {
      const detail = await fetchTickerAllAccountDetail(
        session.tickerAllAccountId, session.apiToken, 12000).catch(() => null);
      const serialOf = (comment: unknown) => String(comment || '').trim().replace(/^MiraTrade-/, '');
      for (const pos of detail?.positions || []) {
        if (serialOf((pos as any).comment) !== bot.serial) continue;
        const r = await tickerAllFetchJson(
          `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/positions/${encodeURIComponent(String((pos as any).id))}`,
          session.apiToken, { method: 'DELETE' }, 15000).catch(() => null);
        if (r?.ok || r?.status === 404) closed += 1;
      }
      for (const order of detail?.orders || []) {
        if (serialOf((order as any).comment) !== bot.serial) continue;
        await tickerAllFetchJson(
          `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/orders/${encodeURIComponent(String((order as any).id))}`,
          session.apiToken, { method: 'DELETE' }, 15000).catch(() => null);
      }
    }
    if (opts.stopBot && bot) {
      record.realBots = record.realBots.filter((b) => b.botId !== thesis.botId);
      await cancelAutopilotRealPending(record, [bot]);
    }
    return closed;
  }
  const demoState = demoEngine.getState(record.uid);
  const positions = (demoState?.openPositions || []).filter((pos) => pos.botId === thesis.botId);
  for (const pos of positions) {
    const r = await demoEngine.closePosition(record.uid, pos.id).catch(() => null);
    if (r) closed += 1;
  }
  if (opts.stopBot) {
    demoEngine.removeBot(record.uid, thesis.botId);
    record.autopilotBotIds = record.autopilotBotIds.filter((id) => id !== thesis.botId);
  }
  return closed;
}

let autopilotThesisCycleRunning = false;
async function runAutopilotThesisCycle(): Promise<void> {
  if (autopilotThesisCycleRunning || !demoEngine.isLeader()) return;
  autopilotThesisCycleRunning = true;
  try {
    for (const record of autopilotStore.listEnabled()) {
      if (!apAccess(record).active) continue;
      if (autopilotInFlight.has(record.uid)) continue;
      try {
        const now = Date.now();
        record.theses = sanitizeAutopilotTheses(record.theses);
        const activeBotIds = autopilotActiveBotIds(record, now);
        let changed = false;
        // Tesis bot yang sudah tidak aktif = selesai, bukan ditutup.
        for (const t of record.theses) {
          if ((t.status === 'berlaku' || t.status === 'melemah') && t.mode === record.mode &&
              !activeBotIds.includes(t.botId)) {
            t.status = 'selesai';
            t.statusNote = 'Bot autopilot sudah tidak aktif (deadline/dihapus/dimatikan); tesis selesai.';
            t.closedAtMs = now;
            changed = true;
          }
        }
        if (!activeBotIds.length) {
          if (changed) autopilotStore.save(record);
          continue;
        }
        if (record.mode === 'real' && autopilotGuardLocked(record.uid)) continue;
        // Floating asli per bot (Real dari deals/posisi broker seri bot,
        // Demo dari demoEngine) untuk panel + kunci impas.
        const floatingByBot = new Map<string, { floating: number; count: number; currency: string }>();
        if (record.mode === 'real') {
          const session = autopilotRealSession(record);
          const detail = session
            ? await fetchTickerAllAccountDetail(session.tickerAllAccountId, session.apiToken, 12000).catch(() => null)
            : null;
          const serialOf = (comment: unknown) => String(comment || '').trim().replace(/^MiraTrade-/, '');
          for (const bot of record.realBots) {
            if (!bot.serial) continue;
            const mine = (detail?.positions || []).filter((pos: any) => serialOf(pos.comment) === bot.serial);
            floatingByBot.set(bot.botId, {
              floating: mine.reduce((sum: number, pos: any) => sum + Number(pos.unrealizedProfit || 0), 0),
              count: mine.length,
              currency: detail?.info?.currency || 'IDR',
            });
          }
        } else {
          const demoState = demoEngine.getState(record.uid);
          for (const botId of activeBotIds) {
            const mine = (demoState?.openPositions || []).filter((pos) => pos.botId === botId);
            floatingByBot.set(botId, {
              floating: mine.reduce((sum, pos) => sum + Number(pos.unrealizedPnl || 0), 0),
              count: mine.length,
              currency: 'USD',
            });
          }
        }
        const scanCache = new Map<string, Awaited<ReturnType<typeof thesisScanForSymbol>>>();
        let thesisGugur = false;
        // Floating + kunci impas dinilai tiap menit; scan candle hanya
        // saat candle M5 tertutup baru jatuh tempo (hemat TickerAll).
        const applyFloatingBreakeven = async (thesis: AutopilotThesis, botId: string): Promise<boolean> => {
          const fl = floatingByBot.get(botId);
          thesis.floating = fl ? Number(fl.floating.toFixed(2)) : null;
          thesis.currency = fl?.currency || thesis.currency;
          thesis.openPositions = fl?.count || 0;
          const breakeven = evaluateThesisBreakeven({
            thesis, floating: thesis.floating, openPositions: thesis.openPositions,
          });
          if (breakeven.arm) {
            thesis.breakevenArmedAtMs = now;
            thesis.statusNote = breakeven.reason;
            autopilotAudit(record, 'tesis_kunci_impas', `${record.mode === 'real' ? '[AKUN REAL] ' : ''}${breakeven.reason}`);
            return true;
          }
          if (breakeven.triggerClose) {
            const closed = await closeThesisBotPositions(record, thesis, { stopBot: false });
            thesis.breakevenArmedAtMs = undefined;
            thesis.statusNote = `${breakeven.reason} ${closed} posisi bot ditutup; EA tetap jalan mencari peluang berikutnya.`;
            autopilotAudit(record, 'tesis_kunci_impas', `${record.mode === 'real' ? '[AKUN REAL] ' : ''}${thesis.statusNote}`);
            notifyAutopilotWa(record,
              `Mira Autopilot ${record.mode === 'real' ? 'AKUN REAL' : 'Demo'}: ${thesis.statusNote}`,
              `autopilot-tesis-impas-${botId}-${Math.floor(now / 60_000)}`);
            return true;
          }
          return false;
        };
        for (const botId of activeBotIds) {
          let thesis = record.theses.find(
            (t) => t.botId === botId && t.mode === record.mode &&
              (t.status === 'berlaku' || t.status === 'melemah')
          );
          const botInfo = record.mode === 'real'
            ? record.realBots.find((b) => b.botId === botId)
            : (() => {
                const b = (demoEngine.getState(record.uid)?.bots || []).find((x) => x.id === botId);
                return b ? {
                  botId, strategyId: String(b.config.scalpingStrategyId || ''),
                  symbol: b.config.symbol, deadlineMs: b.config.activeUntilMs || now + 3_600_000,
                } : undefined;
              })();
          if (!botInfo?.strategyId) continue;
          const symbol = String(botInfo.symbol).toUpperCase();
          if (thesis?.lastM5CloseTime && now < (thesis.lastM5CloseTime + 300) * 1000) {
            if (await applyFloatingBreakeven(thesis, botId)) changed = true;
            continue; // candle M5 tertutup berikutnya belum jatuh tempo
          }
          if (!scanCache.has(symbol)) {
            scanCache.set(symbol, await thesisScanForSymbol(record, symbol));
          }
          const scanned = scanCache.get(symbol)!;
          if ('error' in scanned) {
            // Candle broker belum terbaca: tahan jujur, tidak tutup buta.
            if (thesis && !thesis.statusNote.includes('belum terbaca')) {
              thesis.statusNote = `Penjaga tesis belum bisa menilai: ${scanned.error} Posisi tidak ditutup buta.`;
              changed = true;
            }
            continue;
          }
          if (!thesis) {
            // Bot lama tanpa tesis: catat dari scan ini, nilai mulai
            // candle M5 berikutnya. Tidak ditutup dari scan pertama.
            recordAutopilotThesis(
              record, botId,
              { action: 'activate', strategyId: botInfo.strategyId as never, symbol, reason: 'tesis bot lama' },
              botInfo.deadlineMs, scanned.summary, true
            );
            thesis = record.theses.find((t) => t.botId === botId && t.status === 'berlaku');
            changed = true;
            if (!thesis) continue;
          }
          if (await applyFloatingBreakeven(thesis, botId)) changed = true;
          const lastM5 = Number(scanned.summary.lastCandleTime) || 0;
          if (lastM5 && thesis.lastM5CloseTime && lastM5 <= thesis.lastM5CloseTime) {
            if (changed) autopilotStore.save(record);
            continue; // belum ada candle M5 tertutup baru
          }
          const verdict = evaluateAutopilotThesis({
            thesis, scan: scanned.summary,
            m5Close: scanned.m5Close, m5High: scanned.m5High, m5Low: scanned.m5Low,
          });
          thesis.lastScore = verdict.score;
          thesis.lastRegime = scanned.summary.regime;
          thesis.lastRegimeLabel = scanned.summary.regimeLabel;
          thesis.lastPrice = scanned.summary.price ?? scanned.m5Close;
          thesis.lastCheckedAtMs = now;
          thesis.lastM5CloseTime = lastM5 || thesis.lastM5CloseTime;
          thesis.closes = (scanned.summary.closes || thesis.closes).slice(-40);
          if (verdict.status === 'gugur') {
            const closed = await closeThesisBotPositions(record, thesis, { stopBot: true });
            thesis.status = 'gugur';
            thesis.closedAtMs = now;
            thesis.closeReason = verdict.reason;
            thesis.statusNote = `${verdict.reason} ${closed} posisi bot ditutup server.`;
            autopilotAudit(record, 'tesis_gugur',
              `${record.mode === 'real' ? '[AKUN REAL] ' : ''}${thesis.statusNote}`);
            notifyAutopilotWa(record,
              `Mira Autopilot ${record.mode === 'real' ? 'AKUN REAL' : 'Demo'}: ${thesis.statusNote} Mira auto scan menilai pengganti; Astra hanya dipanggil sesuai pacing/pola/kuota.`,
              `autopilot-tesis-gugur-${botId}-${now}`);
            ensureAutopilotJournal(record);
            const journalEntry = [...record.journal].reverse().find((j) => j.executedBotId === botId);
            if (journalEntry && !journalEntry.note.includes('Tesis gugur')) {
              journalEntry.note = `${journalEntry.note} Tesis gugur: ${verdict.confirmations.join('; ')}. Posisi bot ditutup penjaga tesis sebelum TP/SL.`.slice(0, 600);
            }
            thesisGugur = true;
          } else {
            thesis.status = verdict.status;
            thesis.statusNote = verdict.reason;
          }
          changed = true;
        }
        if (changed) autopilotStore.save(record);
        if (thesisGugur && record.enabled && !autopilotInFlight.has(record.uid)) {
          autopilotInFlight.add(record.uid);
          try {
            await runAutopilotAutoScan(record, 'ea_removed');
          } finally {
            autopilotInFlight.delete(record.uid);
          }
        }
      } catch (err) {
        console.warn('[autopilot] penjaga tesis gagal', err instanceof Error ? err.message : err);
      }
    }
  } finally {
    autopilotThesisCycleRunning = false;
  }
}
const autopilotThesisTimer = setInterval(() => { void runAutopilotThesisCycle(); }, AUTOPILOT_THESIS_CHECK_MS);
autopilotThesisTimer.unref?.();
const autopilotThesisBootTimer = setTimeout(() => { void runAutopilotThesisCycle(); }, 15_000);
autopilotThesisBootTimer.unref?.();


/** Batalkan trigger menunggu (autopilot dimatikan/kill-switch). */
function cancelWaitingAutopilotTriggers(record: AutopilotUserRecord, note: string): void {
  record.scanTriggers = sanitizeScanTriggers(record.scanTriggers);
  for (const t of record.scanTriggers) {
    if (t.status !== 'waiting') continue;
    t.status = 'cancelled';
    t.outcomeNote = note;
    const j = record.journal.find((x) => x.id === t.decisionId);
    if (j?.scanTrigger) {
      j.scanTrigger.status = 'cancelled';
      j.scanTrigger.outcomeNote = note;
    }
  }
}

/**
 * Pemantau trigger scan harga/jam (usulan pengguna 2 Jan 2027):
 * tiap 1 menit cek quote broker Exness via TickerAll untuk trigger
 * menunggu saja — tanpa Astra, gratis, aplikasi boleh ditutup.
 * Harga menyentuh level asli / jam tiba = auto scan segar langsung;
 * sidik jari sama Astra tidak dipanggil, beda Astra memutuskan
 * (jeda 30 menit + pengecualian existing tetap berlaku di auto scan).
 * Kedaluwarsa tercatat audit + jurnal, tidak memicu scan.
 */
let autopilotTriggerCycleRunning = false;
async function runAutopilotTriggerCycle(): Promise<void> {
  if (autopilotTriggerCycleRunning || !demoEngine.isLeader()) return;
  autopilotTriggerCycleRunning = true;
  try {
    const now = Date.now();
    for (const record of autopilotStore.listEnabled()) {
      if (!apAccess(record, now).active) continue;
      if (autopilotInFlight.has(record.uid)) continue;
      record.scanTriggers = sanitizeScanTriggers(record.scanTriggers);
      const waiting = record.scanTriggers.filter(
        (t) => t.status === 'waiting' && t.mode === record.mode
      );
      if (!waiting.length) continue;
      let changed = false;
      const firedList: typeof waiting = [];
      const auditCheckFailure = (t: (typeof waiting)[number], message: string) => {
        // Gagal baca tidak lagi diam (bug 2 Jan 2027): audit pertama
        // kali dan paling sering tiap 15 menit per trigger.
        if (t.lastCheckError === message && now - (t.lastCheckErrorAtMs || 0) < 15 * 60_000) return;
        t.lastCheckError = message;
        t.lastCheckErrorAtMs = now;
        changed = true;
        autopilotAudit(record, 'trigger_scan_cek_gagal',
          `${record.mode === 'real' ? '[AKUN REAL] ' : ''}${autopilotTriggerText(t)} belum bisa dicek: ${message} Trigger tetap menunggu dan dicek lagi; sentuhan candle sejak trigger dibuat tetap di-catch-up.`);
      };
      for (const t of waiting) {
        if (t.kind === 'time') {
          if (isScanTriggerTouched(t, null, now)) firedList.push(t);
          else if (now > t.expiresAtMs) {
            t.status = 'expired';
            t.outcomeNote = 'Trigger kedaluwarsa tanpa tersentuh; auto scan jadwal 1 jam tetap jadi pengaman.';
            const j = record.journal.find((x) => x.id === t.decisionId);
            if (j?.scanTrigger) { j.scanTrigger.status = 'expired'; j.scanTrigger.outcomeNote = t.outcomeNote; }
            autopilotAudit(record, 'trigger_scan_kedaluwarsa',
              `${record.mode === 'real' ? '[AKUN REAL] ' : ''}${autopilotTriggerText(t)} kedaluwarsa tanpa tersentuh.`);
            changed = true;
          }
          continue;
        }
        // Catch-up candle (perbaikan 2 Jan 2027): quote mid sesaat
        // tiap 60 detik bisa melewatkan sentuhan antar sampling,
        // jadi high/low candle M1 broker sejak trigger dibuat
        // diperiksa juga (M5 cadangan bila M1 kosong). Sesi real
        // yang hilang sesudah restart dipasang lagi dari roster.
        let session = brokerSessionForUid(record.uid, record.mode === 'real' ? 'any' : 'demo');
        if (!session && record.mode === 'real') {
          session = (await ensureAutopilotRealSession(record).catch(() => ({ session: null }))).session;
        }
        if (!session) {
          auditCheckFailure(t, 'sesi broker akun terhubung tidak ada di server.');
          continue;
        }
        const brokerSymbol = await resolveTickerAllBrokerSymbol(session, t.symbol).catch(() => t.symbol);
        const ageMinutes = Math.max(1, Math.ceil((now - t.createdAtMs) / 60_000));
        const m1Limit = Math.min(1500, Math.max(60, Math.ceil((ageMinutes + 10) / 60) * 60));
        const [quote, m1] = await Promise.all([
          fetchTickerAllBrokerQuote(session, t.symbol, brokerSymbol, null).catch(() => null),
          fetchTickerAllBrokerCandles(session, brokerSymbol, 'M1', m1Limit).catch(() => [] as ServerCandle[]),
        ]);
        let candles = m1;
        let candleMs = 60_000;
        if (!candles.length) {
          candles = await fetchTickerAllBrokerCandles(session, brokerSymbol, 'M5', 320).catch(() => [] as ServerCandle[]);
          candleMs = 5 * 60_000;
        }
        t.lastCheckedAtMs = now;
        changed = true;
        if (!quote && !candles.length) {
          auditCheckFailure(t, `quote dan candle broker ${brokerSymbol} tidak terbaca dari TickerAll.`);
          continue;
        }
        if (t.lastCheckError) { t.lastCheckError = undefined; t.lastCheckErrorAtMs = undefined; }
        if (quote) t.lastPrice = quote.mid;
        const candleTouch = scanTriggerCandleTouch(t, candles, candleMs, now);
        const quoteTouched = quote ? isScanTriggerTouched(t, quote.mid, now) && now <= t.expiresAtMs : false;
        if (candleTouch.touched || quoteTouched) {
          t.touchedPrice = candleTouch.extreme ?? quote?.mid;
          t.touchedAtMs = candleTouch.candleStartMs ?? now;
          firedList.push(t);
          continue;
        }
        if (now > t.expiresAtMs) {
          t.status = 'expired';
          t.outcomeNote = 'Trigger kedaluwarsa tanpa tersentuh; auto scan jadwal 1 jam tetap jadi pengaman.';
          const j = record.journal.find((x) => x.id === t.decisionId);
          if (j?.scanTrigger) { j.scanTrigger.status = 'expired'; j.scanTrigger.outcomeNote = t.outcomeNote; }
          autopilotAudit(record, 'trigger_scan_kedaluwarsa',
            `${record.mode === 'real' ? '[AKUN REAL] ' : ''}${autopilotTriggerText(t)} kedaluwarsa tanpa tersentuh (high/low candle sejak dibuat sudah dicek).`);
          changed = true;
        }
      }
      if (!firedList.length) {
        if (changed) autopilotStore.save(record);
        continue;
      }
      // Semua trigger yang tersentuh ditandai sekali (idempoten,
      // tidak dobel picu siklus berikut), auto scan cukup sekali.
      for (const fired of firedList) {
        fired.status = 'triggered';
        fired.triggeredAtMs = now;
        fired.outcomeNote = 'Trigger terpicu; auto scan segar langsung jalan.';
        const journal = record.journal.find((x) => x.id === fired.decisionId);
        if (journal?.scanTrigger) {
          journal.scanTrigger.status = 'triggered';
          journal.scanTrigger.outcomeNote = fired.outcomeNote;
        }
        const label = record.mode === 'real' ? '[AKUN REAL] ' : '';
        autopilotAudit(record, 'trigger_scan_terpicu',
          `${label}${autopilotTriggerText(fired)} terpicu${fired.touchedPrice ? `, ekstrem candle broker ${fired.touchedPrice}` : ''}${fired.touchedAtMs && fired.touchedAtMs < now - 60_000 ? ' (catch-up sentuhan antar sampling)' : ''} — ${fired.reason} Auto scan segar langsung.`);
        notifyAutopilotWa(
          record,
          record.mode === 'real'
            ? `Mira Autopilot AKUN REAL: trigger scan terpicu — ${autopilotTriggerText(fired)}. ${fired.reason} Mira auto scan sekarang; Astra hanya dipanggil bila hasil scan berubah.`
            : `Mira Autopilot Demo: trigger scan terpicu — ${autopilotTriggerText(fired)}. ${fired.reason} Mira auto scan sekarang; Astra hanya dipanggil bila hasil scan berubah.`,
          `autopilot-trigger-${fired.id}`
        );
      }
      autopilotStore.save(record);
      autopilotInFlight.add(record.uid);
      try {
        await runAutopilotAutoScan(record, firedList[0].kind === 'time' ? 'time_trigger' : 'price_trigger');
        const note = apScanState(record).note || '';
        for (const fired of firedList) {
          fired.outcomeNote = `Trigger terpicu, auto scan jalan. ${note}`.slice(0, 300);
          const journal = record.journal.find((x) => x.id === fired.decisionId);
          if (journal?.scanTrigger) journal.scanTrigger.outcomeNote = fired.outcomeNote;
        }
        autopilotStore.save(record);
      } catch (err) {
        console.warn('[autopilot] auto scan trigger gagal', err instanceof Error ? err.message : err);
      } finally {
        autopilotInFlight.delete(record.uid);
      }
    }
  } finally {
    autopilotTriggerCycleRunning = false;
  }
}
const autopilotTriggerTimer = setInterval(
  () => { void runAutopilotTriggerCycle(); },
  AUTOPILOT_TRIGGER_CHECK_MS
);
autopilotTriggerTimer.unref?.();
// Catch-up sesudah deploy/restart: trigger yang levelnya sudah
// tersentuh candle sebelum server hidup terpicu pada cek pertama.
const autopilotTriggerBootTimer = setTimeout(() => { void runAutopilotTriggerCycle(); }, 5_000);
autopilotTriggerBootTimer.unref?.();

app.get('/api/challenge/status', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const mine = challengeForUid(caller.uid);
  // Membaca status ikut memeriksa deposit: aktivasi/kedaluwarsa langsung.
  if (mine?.status === 'ACTIVE' || mine?.status === 'PENDING_DEPOSIT') {
    await evaluateChallengeRecord(mine).catch(() => null);
  }
  const currency = String(req.query.currency || mine?.currency || 'IDR').toUpperCase();
  return res.json({
    ok: true,
    quotaTotal: CHALLENGE_QUOTA,
    quotaUsed: CHALLENGE_QUOTA - challengeQuotaRemaining(challengeStore.records),
    quotaRemaining: challengeQuotaRemaining(challengeStore.records),
    challenge: challengePublicView(challengeForUid(caller.uid)),
    minBalance: challengeMinBalanceFor(currency),
    minCurrencyNote: 'Modal minimum Rp500.000 untuk akun IDR, atau $32 untuk akun USD. Daftar dulu lalu deposit diperbolehkan: deposit maks 3 hari sesudah daftar, challenge dan gratis Advanced aktif sesudah saldo minimum terverifikasi.',
    discountPriceIdr: CHALLENGE_DISCOUNT_PRICE_IDR,
    isAdmin: caller.isAdmin,
  });
});

// Cek ulang eksplisit tombol "Sudah Deposit? Cek Saldo & Aktifkan":
// benar-benar membaca saldo broker sekarang (bukan cache panel),
// lalu aktivasi/kedaluwarsa dinilai dari bacaan itu.
app.post('/api/challenge/recheck', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const mine = challengeForUid(caller.uid);
  if (mine?.status === 'ACTIVE' || mine?.status === 'PENDING_DEPOSIT') {
    await evaluateChallengeRecord(mine).catch(() => null);
  }
  const after = challengeForUid(caller.uid);
  return res.json({
    ok: true,
    quotaTotal: CHALLENGE_QUOTA,
    quotaUsed: CHALLENGE_QUOTA - challengeQuotaRemaining(challengeStore.records),
    quotaRemaining: challengeQuotaRemaining(challengeStore.records),
    challenge: challengePublicView(after),
    isAdmin: caller.isAdmin,
    message: after?.status === 'ACTIVE'
      ? 'Saldo terverifikasi mencapai minimum. Mira Challenge 30 hari dan gratis Advanced aktif.'
      : after?.status === 'PENDING_DEPOSIT'
        ? (after.balanceUnreadable
          ? 'Saldo belum terbaca dari broker (akun belum terhubung/online). Hubungkan ulang akun real lalu cek lagi; pendaftaran tetap tercatat.'
          : 'Saldo terbaca belum mencapai minimum. Kekurangan persis tampil di panel; deposit kekurangannya lalu cek lagi.')
        : after?.status === 'EXPIRED'
          ? 'Pendaftaran kedaluwarsa dan kuota lepas. Hak gratis tidak terbakar, boleh daftar lagi.'
          : 'Tidak ada pendaftaran challenge yang menunggu deposit.',
  });
});

// Batalkan pendaftaran menunggu deposit: kuota lepas, hak gratis
// tidak terbakar. Untuk yang salah daftar (mis. superadmin yang
// Challenge LIVE-nya terpisah) supaya tidak terjebak status.
app.post('/api/challenge/cancel-pending', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const mine = challengeForUid(caller.uid);
  if (!mine || mine.status !== 'PENDING_DEPOSIT') {
    return res.status(409).json({ ok: false, error: 'Tidak ada pendaftaran menunggu deposit yang bisa dibatalkan.' });
  }
  mine.status = 'EXPIRED';
  mine.expiredAtMs = Date.now();
  mine.freeAdvancedUntilMs = 0;
  saveChallengeStore();
  callerSubscriptionCache.delete(caller.uid);
  console.log(`[challenge] pendaftaran menunggu deposit dibatalkan uid=${caller.uid.slice(0, 6)}… kuotaSisa=${challengeQuotaRemaining(challengeStore.records)}`);
  return res.json({
    ok: true,
    quotaTotal: CHALLENGE_QUOTA,
    quotaUsed: CHALLENGE_QUOTA - challengeQuotaRemaining(challengeStore.records),
    quotaRemaining: challengeQuotaRemaining(challengeStore.records),
    challenge: challengePublicView(mine),
    isAdmin: caller.isAdmin,
    message: 'Pendaftaran dibatalkan, kuota lepas, hak gratis tidak terbakar.',
  });
});

app.post('/api/challenge/join', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  if (req.body?.riskConsent !== true) {
    return res.status(400).json({ ok: false, error: 'Persetujuan risiko uang asli wajib dicentang.' });
  }
  const existing = challengeForUid(caller.uid);
  if (challengeFreeRightUsed(existing)) {
    return res.status(409).json({ ok: false, error: existing?.status === 'PENDING_DEPOSIT'
      ? 'Anda sudah terdaftar dan menunggu deposit. Deposit sampai modal minimum dalam batas 3 hari sejak daftar; challenge aktif otomatis sesudah saldo terverifikasi.'
      : 'Anda sudah pernah ikut Mira Challenge. Gratis Advanced hanya satu kali per orang.' });
  }
  // Pendaftaran EXPIRED tidak membakar hak gratis: boleh daftar lagi.
  if (challengeQuotaRemaining(challengeStore.records) <= 0) {
    // Kuota mungkin terikat pendaftaran yang baru lewat batas deposit:
    // sapu dulu (aktivasi/kedaluwarsa) sebelum menyatakan penuh.
    await runChallengeCycle().catch(() => null);
  }
  if (challengeQuotaRemaining(challengeStore.records) <= 0) {
    return res.status(409).json({ ok: false, error: 'Kuota 50 peserta pertama sudah penuh.' });
  }
  const accountLogin = String(req.body?.accountLogin || '').replace(/[^0-9]/g, '').slice(0, 20);
  const session = challengeSessionFor(caller.uid, accountLogin || undefined);
  if (!session || session.accountType !== 'REAL') {
    return res.status(400).json({ ok: false, error: 'Hubungkan dulu akun real Exness Standard Anda. Challenge tidak bisa memakai akun demo/Trial.' });
  }
  const detail = await fetchTickerAllAccountDetail(
    session.tickerAllAccountId, session.apiToken, 15000).catch(() => null);
  if (!detail?.info?.online || detail.isDemo === true || detail.info.isDemo === true) {
    return res.status(400).json({ ok: false, error: 'Akun real belum terbaca online dari broker. Coba hubungkan ulang lalu ikut lagi.' });
  }
  const currency = (detail.info.currency || session.currency || '').toUpperCase();
  if (isCentCurrency(currency)) {
    return res.status(403).json({ ok: false, error: CENT_REJECTED_MESSAGE });
  }
  const min = challengeMinBalanceFor(currency);
  if (min === null) {
    return res.status(400).json({ ok: false, error: `Challenge hanya untuk akun IDR (min Rp500.000) atau USD (min $32). Mata uang akun Anda ${currency || 'belum terbaca'}.` });
  }
  // Daftar dulu, deposit sesudahnya diperbolehkan: saldo belum minimum
  // tercatat menunggu deposit (kuota terikat, batas 3 hari); saldo
  // sudah minimum langsung aktif seperti sebelumnya.
  const nowMs = Date.now();
  let record: ChallengeRecord;
  try {
    record = detail.info.balance >= min
      ? createChallengeRecord({
          uid: caller.uid, accountLogin: session.accountLogin, currency,
          initialBalance: detail.info.balance, isReal: true, startAtMs: nowMs,
        })
      : createPendingChallengeRecord({
          uid: caller.uid, accountLogin: session.accountLogin, currency,
          balance: detail.info.balance, isReal: true, registeredAtMs: nowMs,
        });
  } catch (err) {
    return res.status(400).json({ ok: false, error: String((err as Error)?.message || err) });
  }
  // Cek kuota sekali lagi tepat sebelum simpan (anti balapan dua klik).
  if (challengeFreeRightUsed(challengeForUid(caller.uid)) ||
      challengeQuotaRemaining(challengeStore.records) <= 0) {
    return res.status(409).json({ ok: false, error: 'Kuota baru saja penuh atau Anda sudah tercatat.' });
  }
  const expiredIdx = challengeStore.records.findIndex(
    (r) => r.uid === caller.uid && r.status === 'EXPIRED');
  if (expiredIdx >= 0) challengeStore.records[expiredIdx] = record;
  else challengeStore.records.push(record);
  saveChallengeStore();
  if (record.status === 'ACTIVE') {
    applyChallengeDailyGuard(record);
    void runDailyGuardCycle();
  }
  callerSubscriptionCache.delete(caller.uid);
  console.log(`[challenge] peserta baru uid=${caller.uid.slice(0, 6)}… akun=#....${session.accountLogin.slice(-4)} ${currency} ${record.initialBalance} status=${record.status} kuotaSisa=${challengeQuotaRemaining(challengeStore.records)}`);
  return res.status(201).json({
    ok: true,
    quotaTotal: CHALLENGE_QUOTA,
    quotaRemaining: challengeQuotaRemaining(challengeStore.records),
    challenge: challengePublicView(record),
    message: record.status === 'PENDING_DEPOSIT'
      ? `Pendaftaran tercatat dan kuota terikat. Deposit sampai ${currency} ${min} maks 3 hari sejak daftar; challenge dan gratis Advanced aktif otomatis sesudah saldo terverifikasi. Lewat batas, pendaftaran kedaluwarsa dan kuota lepas.`
      : 'Mira Challenge 30 Hari aktif. Gratis Advanced 30 hari aktif. Jangan WD sebelum hari ke-30 selesai.',
  });
});


// Endpoint: status kunci TickerAll (login diperlukan, hanya baca).
// Memastikan TICKERALL_API_KEY terpasang dan diterima TickerAll.
// Hanya hitungan — tidak pernah key, login akun, atau saldo.
async function handleTickerAllStatus(req: express.Request, res: express.Response) {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ configured: false, error: 'Login diperlukan.' });
  }
  const apiKey = getTickerAllApiKey();
  if (!apiKey) {
    return res.json({
      configured: false,
      keyAccepted: false,
      accounts: 0,
      hot: 0,
      message: 'Admin perlu memasang env TICKERALL_API_KEY di server.',
    });
  }
  try {
    const roster = await listTickerAllAccounts(apiKey);
    if (!roster) {
      return res.json({ configured: true, keyAccepted: false, accounts: 0, hot: 0 });
    }
    return res.json({
      configured: true,
      keyAccepted: true,
      accounts: roster.length,
      hot: roster.filter((a) => a.hot).length,
      demoAccounts: roster.filter((a) => a.isDemo).length,
      liveAccounts: roster.filter((a) => a.isDemo === false).length,
    });
  } catch (err) {
    return res.json({
      configured: true,
      keyAccepted: false,
      accounts: 0,
      hot: 0,
      reason: err instanceof TickerAllNetworkError ? 'network' : 'unknown',
    });
  }
}
app.get('/api/exness/tickerall-status', handleTickerAllStatus);
// Alias lama supaya klien yang belum diperbarui tetap dapat status jujur.
app.get('/api/exness/metaapi-status', handleTickerAllStatus);

// Endpoint: Dual-Mode Exness Connect (Easy MT5 Cloud via TickerAll OR Official Exness Ed25519 API)
app.post('/api/exness/connect', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  const {
    sessionKey,
    connectionMethod,
    accountLogin,
    exnessEmail,
    mt5Password,
    serverName,
    accountType,
    apiKey,
    privateKey,
    gatewayUrl,
    isAdditionalAccount: reqIsAdditionalAccount,
    lastKnownBalance,
    lastKnownEquity,
  } = req.body || {};

  // Keputusan pengguna 21 Des 2026: Exness API Resmi dinonaktifkan,
  // satu-satunya jalur MT5 adalah TickerAll. Profil lama 'metaapi'
  // dinormalkan ke TickerAll; permintaan Exness API ditolak jujur.
  if (connectionMethod === 'exness_api' || (apiKey && privateKey)) {
    return res.status(400).json({
      connected: false,
      error:
        'Jalur Exness API Resmi sudah dinonaktifkan. Hubungkan akun Standard Exness lewat Login MT5 (TickerAll) dengan server, ID akun, dan password trading.',
    });
  }
  const resolvedMethod: 'tickerall' = 'tickerall';

  const cleanAccountId = String(accountLogin || '').trim().replace(/^#/, '');
  const cleanExnessEmail = String(exnessEmail || caller?.email || '').trim().toLowerCase();

  if (resolvedMethod === 'tickerall') {
    const tickerAllKey = getTickerAllApiKey();
    const cleanPassword = String(mt5Password || '').trim();
    const cleanServer = String(serverName || '').trim();
    const knownTickerAllId = String(req.body?.tickerAllAccountId || '').trim();

    if (!sessionKey || !cleanAccountId || !cleanServer) {
      return res.status(400).json({
        connected: false,
        error: 'Harap lengkapi ID Login MT5 dan Nama Server Exness.',
      });
    }
    if (!/^[1-9][0-9]*$/.test(cleanAccountId)) {
      return res.status(400).json({
        connected: false,
        error: 'ID Login MT5 harus berupa angka ID akun trading yang valid.',
      });
    }
    if (!cleanServer.toLowerCase().includes('exness')) {
      return res.status(400).json({
        connected: false,
        error: 'Platform ini khusus broker Exness. Gunakan server Standard resmi seperti Exness-MT5Real10.',
      });
    }
    // Akun demo Exness (Trial/isDemo): admin + pelanggan Advanced/Pro
    // dalam slot demo paketnya (keputusan 30 Des 2026, untuk eksekusi
    // demo DayTrade). Basic tetap Standard Real saja.
    const wantsDemoConnect =
      String(accountType || '').toUpperCase() === 'DEMO' ||
      String(accountType || '').toUpperCase() === 'TRIAL' ||
      cleanServer.toLowerCase().includes('trial');
    const callerPlanTier = caller ? await verifiedPlanForCaller(caller) : 'BASIC';
    const demoConnect =
      wantsDemoConnect && demoConnectAllowedForPlan(callerPlanTier, Boolean(caller?.isAdmin));
    if (wantsDemoConnect && !demoConnect) {
      return res.status(400).json({
        connected: false,
        error:
          'Koneksi akun demo Exness untuk paket Advanced & Pro (slot demo DayTrade). Paket Basic memakai akun Standard Real; upgrade ke Advanced untuk menghubungkan akun demo.',
      });
    }
    if (!caller) {
      return res.status(401).json({
        connected: false,
        error: 'Login diperlukan untuk menghubungkan akun Exness.',
      });
    }
    // ID akun terverifikasi pendaftaran ($100) terkunci: akun pertama
    // wajib memakai ID itu. ID lain hanya boleh sebagai akun tambahan
    // (jalur persetujuan Admin per akun), tidak menggantikan akun utama.
    if (!caller.isAdmin && !demoConnect) {
      const lockPolicy = await resolveAccountVerificationPolicy(
        caller,
        cleanAccountId,
        Boolean(reqIsAdditionalAccount)
      );
      const verifiedPrimaryLogin =
        lockPolicy.primaryDoc?.status === 'APPROVED' &&
        /^[1-9][0-9]*$/.test(lockPolicy.primaryDoc.accountLogin)
          ? lockPolicy.primaryDoc.accountLogin
          : '';
      if (
        verifiedPrimaryLogin &&
        cleanAccountId !== verifiedPrimaryLogin &&
        !reqIsAdditionalAccount
      ) {
        return res.status(403).json({
          connected: false,
          error:
            'ID akun terverifikasi pendaftaran terkunci dan tidak bisa diubah. Akun pertama wajib memakai ID terverifikasi itu; ID lain hanya bisa ditambah sebagai akun tambahan.',
        });
      }
    }
    if (!tickerAllKey) {
      return res.status(503).json({
        connected: false,
        error:
          'Koneksi MT5 Cloud belum aktif: admin perlu memasang env TICKERALL_API_KEY di server. Sementara itu gunakan Mode Demo simulasi aplikasi.',
      });
    }

    // Masa berlaku habis: jangan buat sesi TickerAll baru (kena biaya
    // pay as you go). Akun yang sudah terdaftar dibersihkan: pending
    // bot dibatalkan, sesi diputus, posisi terbuka dibiarkan.
    const subscriptionState = await enforceCallerSubscription(caller);
    if (subscriptionState.status === 'EXPIRED') {
      const roster = await listTickerAllAccounts(tickerAllKey).catch(() => null);
      const existing = roster
        ? findTickerAllRosterAccount(roster, cleanAccountId, cleanServer, knownTickerAllId)
        : undefined;
      if (existing) {
        await cleanupExpiredTickerAllAccount(existing.id, tickerAllKey);
      }
      return res.status(403).json({
        connected: false,
        reason: 'SUBSCRIPTION_EXPIRED',
        subscriptionExpiresAtMs: subscriptionState.expiresAtMs,
        error: SUBSCRIPTION_EXPIRED_MESSAGE,
      });
    }

    // NDJSON progress: tombol hubungkan menunjukkan tahap nyata.
    const wantProgress = req.headers['x-connect-progress'] === '1';
    let progressStarted = false;
    const sendStage = (stage: string) => {
      if (!wantProgress) return;
      if (!progressStarted) {
        progressStarted = true;
        res.writeHead(200, {
          'Content-Type': 'application/x-ndjson',
          'Cache-Control': 'no-cache',
          'X-Accel-Buffering': 'no',
        });
      }
      res.write(JSON.stringify({ type: 'stage', stage }) + '\n');
    };
    const respond = (status: number, payload: Record<string, unknown>) => {
      if (wantProgress) {
        if (!progressStarted) {
          progressStarted = true;
          res.writeHead(200, {
            'Content-Type': 'application/x-ndjson',
            'Cache-Control': 'no-cache',
            'X-Accel-Buffering': 'no',
          });
        }
        res.end(JSON.stringify({ type: 'result', status, data: payload }) + '\n');
        return res;
      }
      return res.status(status).json(payload);
    };

    try {
      sendStage('contacting');
      let tickerAllAccountId = '';
      let isDemo: boolean | null = null;

      if (cleanPassword) {
        // Hubungkan akun baru / hubungkan ulang dengan password trading.
        // TickerAll menyimpan password hanya di memori selama terhubung.
        sendStage('registering');
        let sessionRes: TickerAllFetchResult | null = null;
        for (let attempt = 0; attempt < 3; attempt++) {
          sessionRes = await tickerAllFetchJson(
            '/v1/sessions',
            tickerAllKey,
            {
              method: 'POST',
              body: JSON.stringify({
                broker: 'mt5',
                server: cleanServer,
                account: Number(cleanAccountId),
                password: cleanPassword,
              }),
            },
            60000
          );
          const details = ((sessionRes.data || {}) as Record<string, unknown>).details as
            | Record<string, unknown>
            | undefined;
          if (
            sessionRes.code === 'BROKER_AUTH_FAILED' &&
            String(details?.reason || '') === 'ACCOUNT_NOT_READY' &&
            attempt < 2
          ) {
            sendStage('retrying');
            const waitSec = Math.min(15, Math.max(3, Number(details?.retryAfterSeconds ?? 5)));
            await new Promise((r) => setTimeout(r, waitSec * 1000));
            continue;
          }
          break;
        }
        if (!sessionRes || !sessionRes.ok || !sessionRes.data || Array.isArray(sessionRes.data)) {
          return respond(
            sessionRes && (sessionRes.status === 401 || sessionRes.status === 403) && sessionRes.code !== 'BROKER_AUTH_FAILED'
              ? 503
              : sessionRes && sessionRes.status >= 400
                ? sessionRes.status
                : 502,
            {
              connected: false,
              error: sessionRes
                ? describeTickerAllError(sessionRes, 'Gagal menghubungkan akun MT5 ke TickerAll', cleanServer)
                : 'Gagal menghubungkan akun MT5 ke TickerAll.',
            }
          );
        }
        const sd = sessionRes.data as Record<string, unknown>;
        tickerAllAccountId = String(sd.accountId || sd.id || '');
        isDemo = typeof sd.isDemo === 'boolean' ? sd.isDemo : null;
      } else {
        // Reconnect Broker satu klik untuk akun yang sudah terdaftar:
        // tanpa password hanya bisa bila koneksi TickerAll masih panas
        // (password tidak disimpan TickerAll pada paket ini).
        const roster = await listTickerAllAccounts(tickerAllKey);
        const existing = roster
          ? findTickerAllRosterAccount(roster, cleanAccountId, cleanServer, knownTickerAllId)
          : undefined;
        if (!existing) {
          return respond(400, {
            connected: false,
            error:
              'Masukkan Password Trading MT5 Exness Anda untuk menghubungkan akun ini pertama kali lewat TickerAll.',
          });
        }
        tickerAllAccountId = existing.id;
        isDemo = existing.isDemo;
        if (!existing.hot) {
          sendStage('waiting');
          const reconnectRes = await tickerAllFetchJson(
            `/v1/accounts/${encodeURIComponent(tickerAllAccountId)}/reconnect`,
            tickerAllKey,
            { method: 'POST', body: JSON.stringify({}) },
            45000
          ).catch(() => null);
          if (!reconnectRes || !reconnectRes.ok) {
            return respond(409, {
              connected: false,
              error:
                'Koneksi akun MT5 di TickerAll sudah dingin dan password tidak disimpan di sana. Masukkan Password Trading sekali lagi untuk menghubungkan ulang; setelah itu Reconnect Broker satu klik selama koneksi masih aktif.',
            });
          }
        }
      }

      if (!tickerAllAccountId) {
        return respond(502, {
          connected: false,
          error: 'TickerAll tidak mengembalikan ID akun untuk akun MT5 Exness tersebut.',
        });
      }

      sendStage('balance');
      const detail = await fetchTickerAllAccountDetail(tickerAllAccountId, tickerAllKey, 20000).catch(
        () => null
      );
      if (detail && (detail.status === 401 || detail.status === 403)) {
        return respond(503, {
          connected: false,
          error: describeTickerAllError(detail, 'Gagal membaca akun TickerAll'),
        });
      }
      const info = detail?.info?.online ? detail.info : null;
      if (detail?.isDemo !== null && detail?.isDemo !== undefined) isDemo = detail.isDemo;
      const balanceSyncPending = !info;
      const knownBalance = Number(lastKnownBalance);
      const knownEquity = Number(lastKnownEquity);
      const fallbackBalance = Number.isFinite(knownBalance) && knownBalance > 0 ? knownBalance : 0;
      const fallbackEquity =
        Number.isFinite(knownEquity) && knownEquity > 0 ? knownEquity : fallbackBalance;

      // Broker mengklasifikasikan akun ini demo/Trial tetapi jalur ini
      // bukan koneksi demo yang diizinkan paket: tolak, jangan daftarkan sesi.
      if (isDemo === true && !demoConnect) {
        return respond(400, {
          connected: false,
          error:
            'Akun ini terdeteksi Trial/demo oleh broker. Koneksi demo hanya untuk paket Advanced & Pro lewat pilihan akun demo; selain itu gunakan akun Standard Real Exness.',
        });
      }
      if (demoConnect && isDemo !== true) {
        return respond(400, { connected: false, error: 'Jalur demo wajib akun demo Exness asli (server Trial); akun real ditolak di jalur ini.' });
      }
      // Akun Standard Cent ditolak (keputusan pengguna 21 Des 2026):
      // hanya Standard biasa. Deteksi dari mata uang akun (USC) dan
      // simbol broker berakhiran c, bukan tebakan nama server.
      const centAssessment = demoConnect ? { isCent: false, verified: true } : await assessTickerAllCent(tickerAllAccountId, tickerAllKey, detail);
      if (centAssessment.isCent) {
        return respond(400, {
          connected: false,
          reason: 'CENT_NOT_SUPPORTED',
          error: CENT_REJECTED_MESSAGE,
        });
      }
      if (!centAssessment.verified) {
        return respond(409, {
          connected: false,
          reason: 'ACCOUNT_TYPE_UNVERIFIED',
          error: CENT_UNVERIFIED_MESSAGE,
        });
      }
      const resolvedAccType: 'REAL' | 'TRIAL' = demoConnect ? 'TRIAL' : 'REAL';
      const accountCurrency = info?.currency || '';

      const balance = Number(info?.balance ?? fallbackBalance);
      const equity = Number(info?.equity ?? (info ? balance : fallbackEquity));
      const margin = Number(info?.margin ?? 0);
      const freeMargin = Number(info?.freeMargin ?? Math.max(0, equity - margin));
      const marginLevel = Number(info?.marginLevel ?? 1000);
      // Deposit $100 membaca mata uang akun: saldo USC tidak lolos
      // sebagai dolar, mata uang selain USD tidak diklaim dolar.
      const balanceUsd = balanceToUsd(Math.max(balance, equity), accountCurrency);

      const baseSessionKey = String(sessionKey || '').trim();
      const accountSessionKey = caller?.uid
        ? `sess-${caller.uid}-${cleanAccountId}`
        : baseSessionKey.endsWith(`-${cleanAccountId}`)
          ? baseSessionKey
          : `${baseSessionKey}-${cleanAccountId}`;

      registerExnessSession(
        accountSessionKey,
        {
          method: 'tickerall',
          uid: caller?.uid,
          isAdmin: Boolean(caller?.isAdmin),
          exnessEmail: cleanExnessEmail,
          bridgeEndpoint: TICKERALL_BASE,
          tickerAllAccountId,
          accountLogin: cleanAccountId,
          serverName: cleanServer,
          accountType: resolvedAccType,
          currency: accountCurrency,
          apiToken: tickerAllKey,
          connectedAt: Date.now(),
          lastBalance: balance,
          lastEquity: equity,
          subscriptionExpiresAtMs: subscriptionState.expiresAtMs,
        },
        caller?.uid
      );
      if (detail && detail.info?.online) {
        setBrokerOpenCache(
          { tickerAllAccountId } as object,
          detail.positions,
          detail.orders
        );
      }

      let partnerVerification: PartnerVerificationResult | null = null;
      if (resolvedAccType === 'REAL' && caller?.isAdmin) {
        partnerVerification = {
          partnershipConfigured: true,
          partnershipMatched: true,
          ftdVerified: true,
          balanceVerified: true,
          autoVerified: true,
          verifiedBalanceUsd: balanceUsd ?? 0,
          clientUid: caller.uid,
          matchedAccounts: [cleanAccountId],
          partnerNote: 'Akses Admin terverifikasi: koneksi Exness tanpa syarat deposit minimal $100.',
        };
        referralVerifiedCache.set(getReferralCacheKey(caller.uid, cleanAccountId), {
          uid: caller.uid,
          accountLogin: cleanAccountId,
          exnessEmail: cleanExnessEmail || caller.email,
          clientUid: caller.uid,
          method: 'ADMIN_MANUAL',
          verifiedBalanceUsd: balanceUsd ?? 0,
          verifiedAtMs: Date.now(),
        });
      } else if (resolvedAccType === 'REAL' && caller) {
        const policy = await resolveAccountVerificationPolicy(
          caller,
          cleanAccountId,
          Boolean(reqIsAdditionalAccount)
        );

        if (policy.isAdditionalAccount) {
          partnerVerification = {
            partnershipConfigured: isExnessPartnershipConfigured(),
            partnershipMatched: policy.isManualApprovedAccount,
            ftdVerified: policy.isManualApprovedAccount,
            balanceVerified:
              policy.isManualApprovedAccount || (balanceUsd !== null && balanceUsd >= 100),
            autoVerified: policy.isManualApprovedAccount,
            requiresAdminApproval: !policy.isManualApprovedAccount,
            verifiedBalanceUsd: balanceUsd ?? 0,
            clientUid: policy.perAccountDoc?.clientUid || '',
            matchedAccounts: policy.isManualApprovedAccount ? [cleanAccountId] : [],
            partnerNote: policy.isManualApprovedAccount
              ? `Akun tambahan #${cleanAccountId} telah diverifikasi & disetujui manual oleh Admin.`
              : 'Akun ke-2 dst wajib diverifikasi & disetujui manual oleh Admin sebelum dapat trading real.',
          };
          if (policy.isManualApprovedAccount) {
            referralVerifiedCache.set(getReferralCacheKey(caller.uid, cleanAccountId), {
              uid: caller.uid,
              accountLogin: cleanAccountId,
              exnessEmail: cleanExnessEmail,
              clientUid: policy.perAccountDoc?.clientUid || '',
              method: 'ADMIN_MANUAL',
              verifiedBalanceUsd: balanceUsd ?? 0,
              verifiedAtMs: Date.now(),
            });
          }
        } else {
          partnerVerification = await verifyExnessPartnerReferral({
            exnessEmail: cleanExnessEmail,
            accountLogin: cleanAccountId,
            liveBalanceUsd: balanceUsd ?? undefined,
          });
          if (policy.isManualApprovedAccount && !partnerVerification.autoVerified) {
            partnerVerification = {
              ...partnerVerification,
              partnershipMatched: true,
              ftdVerified: true,
              balanceVerified: true,
              autoVerified: true,
              verifiedBalanceUsd: balanceUsd ?? 0,
              matchedAccounts: [cleanAccountId],
              partnerNote: `Akun #${cleanAccountId} telah disetujui Admin.`,
            };
          }
          if (partnerVerification.autoVerified) {
            referralVerifiedCache.set(getReferralCacheKey(caller.uid, cleanAccountId), {
              uid: caller.uid,
              accountLogin: cleanAccountId,
              exnessEmail: cleanExnessEmail,
              clientUid: partnerVerification.clientUid,
              method: policy.isManualApprovedAccount ? 'ADMIN_MANUAL' : 'PARTNERSHIP_API',
              verifiedBalanceUsd: balanceUsd ?? 0,
              verifiedAtMs: Date.now(),
            });
          }
        }
      }

      return respond(200, {
        connected: true,
        sessionKey: accountSessionKey,
        connectionMethod: 'tickerall',
        accountLogin: cleanAccountId,
        tickerAllAccountId,
        bridgeEndpoint: TICKERALL_BASE,
        serverName: cleanServer,
        accountType: resolvedAccType,
        balance,
        equity,
        margin,
        freeMargin,
        marginLevel,
        leverage: info?.leverage ? `1:${info.leverage}` : '1:200',
        currency: info?.currency || 'USD',
        balanceSyncPending,
        partnerVerification,
      });
    } catch (err) {
      const message =
        err instanceof TickerAllNetworkError
          ? err.message
          : err instanceof Error
            ? err.message
            : 'Gagal menghubungi server TickerAll.';
      return respond(502, {
        connected: false,
        error: message,
      });
    }
  }

  return res.status(400).json({
    connected: false,
    error: 'Jalur koneksi tidak dikenal. Gunakan Login MT5 (TickerAll) untuk akun Standard Exness.',
  });
});

// Endpoint: lifecycle lama (deploy/undeploy container) — TickerAll
// tidak punya konsep itu; koneksi hidup selama sesi panas. No-op jujur
// supaya klien lama tidak error.
app.post('/api/exness/lifecycle', async (req, res) => {
  return res.json({ ok: true, skipped: true });
});

// Endpoint: Refresh live Exness account snapshot & open positions (Official Exness API & TickerAll MT5)
app.get('/api/exness/snapshot', async (req, res) => {
  const sessionKey = String(req.query.sessionKey || '');
  const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
  if (!session) {
    return res.status(401).json({ connected: false, error: 'Sesi Exness belum aktif.' });
  }
  // Masa berlaku: segarkan dari profil bila token pengguna ikut, dan
  // bersihkan sesi yang sudah habis (pending bot batal, sesi TickerAll
  // putus, posisi terbuka dibiarkan) alih-alih terus memanaskannya.
  if (session.method === 'tickerall' && !session.isAdmin) {
    const snapshotCaller = await verifyFirebaseCaller(req).catch(() => null);
    if (snapshotCaller && (!session.uid || session.uid === snapshotCaller.uid)) {
      if (!session.uid) session.uid = snapshotCaller.uid;
      const subState = await enforceCallerSubscription(snapshotCaller);
      if (subState.status === 'EXPIRED') {
        return res.status(403).json({
          connected: false,
          reason: 'SUBSCRIPTION_EXPIRED',
          subscriptionExpiresAtMs: subState.expiresAtMs,
          error: SUBSCRIPTION_EXPIRED_MESSAGE,
        });
      }
    } else if (
      session.uid &&
      typeof session.subscriptionExpiresAtMs === 'number' &&
      session.subscriptionExpiresAtMs <= Date.now()
    ) {
      await cleanupExpiredSessionsForUid(session.uid);
      return res.status(403).json({
        connected: false,
        reason: 'SUBSCRIPTION_EXPIRED',
        subscriptionExpiresAtMs: session.subscriptionExpiresAtMs,
        error: SUBSCRIPTION_EXPIRED_MESSAGE,
      });
    }
  }

  try {
    if (session.method === 'tickerall') {
      const detail = await fetchTickerAllAccountDetail(
        session.tickerAllAccountId,
        session.apiToken,
        12000
      ).catch(() => null);
      if (!detail || !detail.info?.online) {
        return res.status(502).json({
          connected: true,
          error:
            detail && (detail.status === 401 || detail.status === 403)
              ? describeTickerAllError(detail, 'Gagal membaca snapshot TickerAll')
              : 'Koneksi akun MT5 di TickerAll sedang dingin/terputus. Klik Reconnect Broker; bila diminta, masukkan password trading sekali lagi.',
        });
      }
      const info = detail.info;
      // Sesi lama Cent (sebelum aturan ini) diputus di snapshot:
      // bot tidak jalan di akun Cent.
      const snapshotCent = assessCentAccount({
        currency: info.currency,
        symbols: [
          ...detail.positions.map((x) => x.symbol),
          ...detail.orders.map((x) => x.symbol),
        ],
      });
      if (snapshotCent.isCent || isCentCurrency(session.currency)) {
        unregisterExnessSession(sessionKey, session.uid);
        return res.status(403).json({
          connected: false,
          reason: 'CENT_NOT_SUPPORTED',
          error: CENT_REJECTED_MESSAGE,
        });
      }
      if (info.currency) session.currency = info.currency;
      const balance = info.balance;
      const equity = info.equity;
      const margin = info.margin;
      const freeMargin = info.freeMargin;
      const marginLevel = info.marginLevel;
      session.lastBalance = balance;
      session.lastEquity = equity;
      setBrokerOpenCache(session, detail.positions, detail.orders);

      // Jurnal hasil real dari deals-history broker, cache 30 dtk.
      const journalCache = (session as { journalCache?: { at: number; trades: unknown[] } })
        .journalCache;
      let journalTrades: unknown[] | null =
        journalCache && Date.now() - journalCache.at < 30_000 ? journalCache.trades : null;
      let journalError: string | null = null;
      if (!journalTrades) {
        try {
          const dealsRes = await tickerAllFetchJson(
            `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/deals-history?limit=1000`,
            session.apiToken,
            { method: 'GET' },
            20000
          );
          const rows =
            dealsRes.ok && dealsRes.data && !Array.isArray(dealsRes.data)
              ? ((dealsRes.data as Record<string, unknown>).deals as unknown[])
              : Array.isArray(dealsRes.data)
                ? dealsRes.data
                : null;
          if (!Array.isArray(rows)) {
            throw new Error(`deals-history HTTP ${dealsRes.status}`);
          }
          const deals = normalizeTickerAllDeals(rows) as BrokerDeal[];
          const openIds = new Set(detail.positions.map((pos) => pos.id));
          journalTrades = buildBrokerJournal(deals, openIds, canonicalizeBrokerSymbol);
          (session as { journalCache?: { at: number; trades: unknown[] } }).journalCache = {
            at: Date.now(),
            trades: journalTrades,
          };
        } catch {
          journalError =
            'Riwayat broker (deals MT5) gagal diambil; jurnal real tidak ditampilkan dari tebakan client.';
          journalTrades = journalCache?.trades ?? null;
        }
      }

      const positions = detail.positions.map((pos) => ({
        positionId: pos.id,
        symbol: canonicalizeBrokerSymbol(pos.symbol) || pos.symbol,
        rawSymbol: pos.symbol,
        side: pos.type.includes('SELL') ? 'SELL' : 'BUY',
        lot: pos.volume,
        entryPrice: pos.openPrice,
        currentPrice: pos.currentPrice,
        takeProfit: pos.takeProfit,
        stopLoss: pos.stopLoss,
        unrealizedPnl: pos.unrealizedProfit,
        openedAt: pos.time ? Date.parse(pos.time) || Date.now() : Date.now(),
        comment: pos.comment,
      }));
      const pendingOrders = detail.orders.map((o) => ({
        orderId: o.id,
        symbol: canonicalizeBrokerSymbol(o.symbol) || o.symbol,
        rawSymbol: o.symbol,
        side: o.type.includes('SELL') ? 'SELL' : 'BUY',
        type: o.type,
        lot: o.volume,
        openPrice: o.openPrice,
        takeProfit: o.takeProfit,
        stopLoss: o.stopLoss,
        openedAt: o.time ? Date.parse(o.time) || Date.now() : Date.now(),
        comment: o.comment,
      }));

      return res.json({
        connected: true,
        balance,
        equity,
        margin,
        freeMargin,
        marginLevel,
        currency: info.currency || session.currency || 'USD',
        positionsCount: positions.length,
        positions,
        pendingOrdersCount: pendingOrders.length,
        pendingOrders,
        journalSource: 'broker',
        journalClosedTrades: journalTrades,
        journalError,
      });
    }

    const snapRes = await exnessSignedFetchJson<{
      account_state?: { balance?: string; equity?: string; used_margin?: string };
      positions?: Array<Record<string, unknown>>;
      orders?: Array<Record<string, unknown>>;
    }>(
      session.accessPoint,
      `/v1/trading/accounts/${session.accountId}/snapshot`,
      'GET',
      session.apiKey,
      session.privateKey
    );

    if (!snapRes.ok || !snapRes.data?.account_state) {
      return res.status(snapRes.status >= 400 ? snapRes.status : 502).json({
        connected: true,
        error: snapRes.errorText || 'Gagal membaca snapshot Exness API.',
      });
    }

    const balance = Number(snapRes.data.account_state.balance ?? session.lastBalance);
    const equity = Number(snapRes.data.account_state.equity ?? balance);
    const usedMargin = Number(snapRes.data.account_state.used_margin ?? 0);
    const freeMargin = Math.max(0, equity - usedMargin);
    const marginLevel = usedMargin > 0 ? (equity / usedMargin) * 100 : 1000;

    session.lastBalance = balance;
    session.lastEquity = equity;

    const rawPositions = Array.isArray(snapRes.data.positions) ? snapRes.data.positions : [];
    const positions = rawPositions.map((p) => {
      const rawSym = String(p.instrument || p.symbol || 'XAUUSD');
      const sideRaw = String(p.side || p.direction || '').toUpperCase();
      return {
        positionId: String(p.position_id || p.id || ''),
        symbol: canonicalizeBrokerSymbol(rawSym) || rawSym,
        rawSymbol: rawSym,
        side: sideRaw === 'SELL' ? 'SELL' : 'BUY',
        lot: Number(p.volume ?? 0.01),
        entryPrice: Number(p.open_price ?? p.price_open ?? p.price ?? 0),
        currentPrice: Number(p.current_price ?? p.price ?? p.open_price ?? 0),
        takeProfit: Number(p.take_profit_price ?? p.take_profit ?? 0),
        stopLoss: Number(p.stop_loss_price ?? p.stop_loss ?? 0),
        unrealizedPnl: Number(p.profit ?? p.unrealized_pnl ?? p.pnl ?? 0),
        openedAt: p.opened_at ? Date.parse(String(p.opened_at)) || Date.now() : Date.now(),
        comment: typeof p.comment === 'string' ? p.comment : '',
      };
    });

    return res.json({
      connected: true,
      balance,
      equity,
      margin: usedMargin,
      freeMargin,
      marginLevel,
      positionsCount: positions.length,
      ordersCount: Array.isArray(snapRes.data.orders) ? snapRes.data.orders.length : 0,
      positions,
    });
  } catch (err) {
    return res.status(502).json({
      connected: true,
      error: err instanceof Error ? err.message : 'Snapshot Exness gagal',
    });
  }
});



// Endpoint: harga + candle + spesifikasi simbol broker (MT5) untuk mode
// Real. Chart dan bot akun terhubung memakai harga ini, bukan feed umum.
app.get('/api/exness/broker-market', async (req, res) => {
  const sessionKey = String(req.query.sessionKey || '');
  const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
  if (!session) {
    return res.status(401).json({ connected: false, error: 'Sesi Exness belum aktif.' });
  }
  const symbol =
    String(req.query.symbol || 'XAUUSD')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9]/g, '') || 'XAUUSD';
  const timeframe = String(req.query.timeframe || 'M15').toUpperCase();
  const limit = Math.min(Math.max(Number(req.query.limit || 200), 50), 500);
  if (session.method !== 'tickerall') {
    return res.status(501).json({
      connected: true,
      symbol,
      error: 'Harga broker langsung hanya tersedia untuk koneksi MT5 Cloud (TickerAll).',
    });
  }
  if (
    !session.isAdmin &&
    session.uid &&
    typeof session.subscriptionExpiresAtMs === 'number' &&
    session.subscriptionExpiresAtMs <= Date.now()
  ) {
    await cleanupExpiredSessionsForUid(session.uid);
    return res.status(403).json({
      connected: false,
      symbol,
      reason: 'SUBSCRIPTION_EXPIRED',
      error: SUBSCRIPTION_EXPIRED_MESSAGE,
    });
  }
  try {
    const brokerSymbol = await resolveTickerAllBrokerSymbol(session, symbol);
    const spec = await fetchTickerAllBrokerSpec(session, brokerSymbol);
    const [quote, candles] = await Promise.all([
      fetchTickerAllBrokerQuote(session, symbol, brokerSymbol, spec),
      fetchTickerAllBrokerCandles(session, brokerSymbol, timeframe, limit),
    ]);
    const now = Date.now();
    return res.json({
      connected: true,
      symbol,
      brokerSymbol,
      timeframe,
      quote,
      specification: spec,
      candles,
      candleSource: candles.length > 0 ? 'broker_tickerall' : 'unavailable',
      fetchedAt: now,
      fresh: Boolean(quote && now - quote.timestamp <= BROKER_PRICE_FRESH_MS),
      error: quote
        ? undefined
        : 'Harga broker tidak terbaca dari TickerAll. Bot Real menahan order baru sampai harga broker segar.',
    });
  } catch (err) {
    return res.status(502).json({
      connected: true,
      symbol,
      error: err instanceof Error ? err.message : 'Harga broker gagal diambil.',
    });
  }
});

// TickerAll trade: sukses = HTTP 201 + ticket + status open/pending.
// Penolakan broker = HTTP 422 dengan code/message spesifik.
// 409 TRADE_UNCONFIRMED berarti order mungkin tereksekusi: buktikan
// dari posisi/pending sebelum memutuskan, jangan kirim ulang membabi buta.
function parseTickerAllTradeResult(res: TickerAllFetchResult): {
  success: boolean;
  unconfirmed: boolean;
  stringCode?: string;
  message?: string;
  orderId?: string;
  positionId?: string;
} {
  const obj = (res.data && !Array.isArray(res.data) ? res.data : {}) as Record<string, unknown>;
  const ticket = obj.ticket != null ? String(obj.ticket) : undefined;
  const status = String(obj.status || '').toLowerCase();
  return {
    success: Boolean(res.ok && ticket && (status === 'open' || status === 'pending' || status === '')),
    unconfirmed: res.code === 'TRADE_UNCONFIRMED',
    stringCode: res.code || undefined,
    message: res.message || undefined,
    orderId: ticket,
    positionId: ticket,
  };
}

// Setelah broker menyatakan sukses, buktikan order/posisi itu ada di
// terminal (posisi terbuka atau order pending). Tanpa bukti ini UI tidak
// boleh menampilkan toast sukses.
async function verifyTickerAllOrderExists(
  session: { tickerAllAccountId: string; apiToken: string },
  ids: Array<string | undefined>
): Promise<{
  kind: 'position' | 'pending';
  position?: { id: string; openPrice: number; takeProfit: number; stopLoss: number };
} | null> {
  const wanted = new Set(ids.filter(Boolean) as string[]);
  if (wanted.size === 0) return null;
  for (let attempt = 0; attempt < 3; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 1200));
    const detail = await fetchTickerAllAccountDetail(
      session.tickerAllAccountId,
      session.apiToken,
      8000
    ).catch(() => null);
    if (!detail || !detail.info?.online) continue;
    setBrokerOpenCache(session as object, detail.positions, detail.orders);
    const found = detail.positions.find((pos) => wanted.has(pos.id));
    if (found) {
      return {
        kind: 'position',
        position: {
          id: found.id,
          openPrice: found.openPrice,
          takeProfit: found.takeProfit,
          stopLoss: found.stopLoss,
        },
      };
    }
    if (detail.orders.some((o) => wanted.has(o.id))) {
      return { kind: 'pending' };
    }
  }
  return null;
}

// Endpoint: Exness Pre-Trade Risk Guard & Dual-Mode Order Proxy

// ---------------------------------------------------------------------------
// Penjaga eksekusi bot Real/Trial (bot hantu).
//
// Bukti 21 Des 12.17-12.19: di aplikasi hanya terdaftar 1 bot, tetapi
// posisi pola bot lama (L0 lot 0.02 TP $5.20 SL $8.80) bertambah sendiri.
// Akarnya: eksekusi berjalan di SETIAP tab/sesi client yang terbuka, dan
// daftar bot digabung union dari localStorage + cloud, jadi sesi lama/tab
// lain yang masih memegang bot yang sudah dihentikan/dihapus tetap membuka
// order. Server kini menjadi penentu:
// 1. Order wajib membawa botId + clientSessionId. Sesi lama (kode lama yang
//    tidak mengirim keduanya) ditolak — bot hantu dari tab lama mati.
// 2. Bot yang dihentikan/dihapus dicatat sebagai tombstone persisten per
//    pengguna; order dari botId itu ditolak selamanya dari sesi mana pun.
// 3. Lease eksekutor tunggal per pengguna+akun+simbol (TTL 45 detik,
//    diperbarui heartbeat client): dua tab/perangkat tidak bisa
//    mengeksekusi bersamaan dan menggandakan order/melewati batas.
// Setiap order yang lolos dicatat sumbernya (botId, seri, sesi) di log
// server dan dikembalikan ke client untuk log audit aplikasi.
// ---------------------------------------------------------------------------

interface BotExecGuardState {
  tombstones: Record<string, Record<string, number>>;
  leases: Record<
    string,
    { uid: string; clientSessionId: string; botIds: string[]; expiresAt: number; sessionKey?: string; symbol?: string }
  >;
}

const botExecGuardPath = path.join(demoDataDir, 'bot-execution-guard.json');
const BOT_EXEC_LEASE_TTL_MS = 90_000;

function loadBotExecGuard(): BotExecGuardState {
  try {
    const parsed = JSON.parse(fs.readFileSync(botExecGuardPath, 'utf8'));
    return {
      tombstones:
        parsed?.tombstones && typeof parsed.tombstones === 'object' ? parsed.tombstones : {},
      leases: parsed?.leases && typeof parsed.leases === 'object' ? parsed.leases : {},
    };
  } catch {
    return { tombstones: {}, leases: {} };
  }
}

const botExecGuard: BotExecGuardState = loadBotExecGuard();

function persistBotExecGuard(): void {
  try {
    fs.mkdirSync(demoDataDir, { recursive: true });
    const tmp = `${botExecGuardPath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(botExecGuard), { mode: 0o600 });
    fs.renameSync(tmp, botExecGuardPath);
  } catch {
    // Lease tetap berlaku di memori instance ini (replicas=1); tombstone
    // yang gagal persisten dicatat agar tidak hilang diam-diam.
    console.warn('[bot-exec-guard] gagal menyimpan state penjaga eksekusi');
  }
}

function clearBotExecLeasesForUid(uid: string): void {
  let changed = false;
  for (const [key, lease] of Object.entries(botExecGuard.leases)) {
    if (lease.uid === uid) {
      delete botExecGuard.leases[key];
      changed = true;
    }
  }
  if (changed) persistBotExecGuard();
}

function botExecLeaseKey(uid: string, sessionKey: string, symbol: string): string {
  return `${uid}|${sessionKey}|${symbol}`;
}

/** Klaim/perbarui lease. Mengembalikan false bila sesi lain yang memegang. */
function claimBotExecLease(
  uid: string,
  sessionKey: string,
  symbol: string,
  clientSessionId: string,
  botIds: string[],
  takeover = false
): boolean {
  const key = botExecLeaseKey(uid, sessionKey, symbol);
  const now = Date.now();
  const existing = botExecGuard.leases[key];
  // Tab yang menekan Reconnect Broker mengambil alih lease secara
  // eksplisit; sesi lama tidak mengunci eksekusi selamanya.
  if (
    !takeover &&
    existing &&
    existing.expiresAt > now &&
    existing.clientSessionId !== clientSessionId
  ) {
    return false;
  }
  botExecGuard.leases[key] = {
    uid,
    clientSessionId,
    botIds: botIds.slice(0, 20),
    expiresAt: now + BOT_EXEC_LEASE_TTL_MS,
    sessionKey,
    symbol,
  };
  persistBotExecGuard();
  return true;
}

app.post('/api/bots/executor-lease', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ ok: false, error: AUTH_REQUIRED_MESSAGE });
  }
  const { clientSessionId, sessionKey, symbol, botIds, bots, takeover } = req.body || {};
  const cleanSession = String(clientSessionId || '').trim().slice(0, 80);
  const cleanSymbol = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleanSession || !sessionKey || !cleanSymbol) {
    return res.status(400).json({ ok: false, error: 'Lease eksekutor tidak valid.' });
  }
  const leaseSubState = await enforceCallerSubscription(caller);
  if (leaseSubState.status === 'EXPIRED') {
    return res.status(403).json({
      ok: false,
      heldByOther: false,
      blockedBy: 'SUBSCRIPTION_EXPIRED',
      subscriptionExpiresAtMs: leaseSubState.expiresAtMs,
      error: SUBSCRIPTION_EXPIRED_MESSAGE,
    });
  }
  const cleanBotIds = (Array.isArray(botIds) ? botIds : [])
    .map((b: unknown) => String(b || '').slice(0, 80))
    .filter(Boolean);
  // Konteks bot untuk notifikasi WA (nama/strategi/indikator) dari
  // heartbeat lease; divalidasi server sebelum disimpan.
  if (Array.isArray(bots)) {
    for (const rawBot of bots.slice(0, 20)) {
      if (!rawBot || typeof rawBot !== 'object') continue;
      const bot = rawBot as Record<string, unknown>;
      const serial =
        typeof bot.serial === 'string' && /^BOT-\d{3,4}$/.test(bot.serial) ? bot.serial : '';
      registerWaBotContext(caller.uid, String(bot.id || '').slice(0, 80), serial, bot.context);
    }
  }
  const tombstoned = cleanBotIds.filter(
    (id: string) => botExecGuard.tombstones[caller.uid]?.[id]
  );
  const aliveBotIds = cleanBotIds.filter((id: string) => !tombstoned.includes(id));
  const claimed = claimBotExecLease(
    caller.uid,
    String(sessionKey),
    cleanSymbol,
    cleanSession,
    aliveBotIds,
    takeover === true
  );
  const leaseNow = botExecGuard.leases[botExecLeaseKey(caller.uid, String(sessionKey), cleanSymbol)];
  return res.json({
    ok: claimed,
    heldByOther: !claimed,
    executorSession: leaseNow ? leaseNow.clientSessionId.slice(0, 13) : undefined,
    leaseExpiresAt: leaseNow?.expiresAt,
    tombstonedBotIds: Object.keys(botExecGuard.tombstones[caller.uid] || {}),
    leaseTtlMs: BOT_EXEC_LEASE_TTL_MS,
    error: claimed
      ? undefined
      : 'Bot di akun+simbol ini sedang dieksekusi sesi/tab lain. Tutup sesi lain itu atau tunggu lease-nya kedaluwarsa (maks 90 detik setelah sesi itu berhenti).',
  });
});

app.get('/api/bots/tombstones', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ ok: false, error: AUTH_REQUIRED_MESSAGE });
  }
  return res.json({
    ok: true,
    tombstonedBotIds: Object.keys(botExecGuard.tombstones[caller.uid] || {}),
  });
});

app.post('/api/bots/tombstone', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ ok: false, error: AUTH_REQUIRED_MESSAGE });
  }
  const botIds = (Array.isArray(req.body?.botIds) ? req.body.botIds : [req.body?.botId])
    .map((b: unknown) => String(b || '').trim().slice(0, 80))
    .filter(Boolean);
  if (botIds.length === 0) {
    return res.status(400).json({ ok: false, error: 'botId tidak valid.' });
  }
  if (!botExecGuard.tombstones[caller.uid]) botExecGuard.tombstones[caller.uid] = {};
  for (const id of botIds) {
    botExecGuard.tombstones[caller.uid][id] = Date.now();
  }
  // Lepaskan bot terhapus dari lease mana pun milik pengguna ini.
  for (const lease of Object.values(botExecGuard.leases)) {
    if (lease.uid === caller.uid) {
      lease.botIds = lease.botIds.filter((id) => !botIds.includes(id));
    }
  }
  persistBotExecGuard();
  const meta = Array.isArray(req.body?.bots) ? req.body.bots : [];
  const metaLabel = meta
    .map((b: any) =>
      [b?.serial, b?.name ? `"${String(b.name).slice(0, 60)}"` : '', b?.timeframe, b?.symbol]
        .filter(Boolean)
        .join(' ')
    )
    .filter(Boolean)
    .join('; ');
  console.log(
    `[bot-exec-guard] tombstone uid=${caller.uid.slice(0, 6)}… bot=${botIds.join(',')}${metaLabel ? ` ${metaLabel}` : ''} sesi=${String(req.body?.clientSessionId || '').slice(0, 13)}`
  );
  return res.json({ ok: true, tombstonedBotIds: botIds });
});

app.post('/api/exness/order', async (req, res) => {
  const {
    sessionKey,
    symbol,
    side,
    volumeLot,
    price,
    takeProfit,
    stopLoss,
    riskState,
    botId,
    botSerial,
    botContext,
    clientSessionId,
    maxOpenOrders,
    orderKind,
    limitPrice,
  } = req.body || {};
  // Pending limit/stop sungguhan di broker: level grid dipasang sekali
  // pada harga masuk terkunci dan diam menunggu tersentuh, bukan
  // proyeksi client yang trailing mengikuti harga.
  const cleanOrderKind =
    orderKind === 'limit' || orderKind === 'stop' ? orderKind : 'market';
  const cleanLimitPrice =
    typeof limitPrice === 'number' && Number.isFinite(limitPrice) && limitPrice > 0
      ? limitPrice
      : 0;

  if (riskState?.isLocked) {
    return res.status(403).json({
      executed: false,
      blockedBy: riskState.reasonCode,
      error: `Blocked by Smart Protection (${riskState.reasonCode})`,
    });
  }

  if (typeof volumeLot !== 'number' || volumeLot <= 0 || volumeLot > 10) {
    return res.status(400).json({ executed: false, error: 'Order lot volume out of safe range (0.01 - 10.0).' });
  }

  const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
  if (!session) {
    return res.status(401).json({
      executed: false,
      error: 'Sesi Exness belum aktif di server. Hubungkan akun Exness Anda terlebih dahulu.',
    });
  }
  if (session.method === 'tickerall' && isCentCurrency(session.currency)) {
    return res.status(403).json({
      executed: false,
      blockedBy: 'CENT_NOT_SUPPORTED',
      error: CENT_REJECTED_MESSAGE,
    });
  }

  // Penjaga bot hantu: order hanya dari bot terdaftar aktif di sesi
  // eksekutor tunggal. Sesi/tab lama tanpa botId+clientSessionId, bot
  // yang sudah dihentikan/dihapus (tombstone), dan sesi kedua yang bukan
  // pemegang lease ditolak di sini, apa pun keadaan client-nya.
  const cleanBotId = String(botId || '').trim().slice(0, 80);
  const cleanClientSession = String(clientSessionId || '').trim().slice(0, 80);
  const cleanBotSerial =
    typeof botSerial === 'string' && /^BOT-\d{3,4}$/.test(botSerial) ? botSerial : '';
  if (!cleanBotId || !cleanClientSession) {
    return res.status(403).json({
      executed: false,
      blockedBy: 'BOT_EXECUTOR_UNIDENTIFIED',
      error:
        'Order ditolak: sesi aplikasi ini tidak teridentifikasi sebagai eksekutor bot (kemungkinan tab/sesi lama). Muat ulang aplikasi; bot yang sudah dihentikan tidak boleh membuka order baru.',
    });
  }
  const orderCaller = await verifyFirebaseCaller(req);
  if (!orderCaller) {
    return res.status(401).json({
      executed: false,
      blockedBy: 'BOT_EXECUTOR_UNAUTHENTICATED',
      error: `Order ditolak: ${AUTH_REQUIRED_MESSAGE}`,
    });
  }
  if (session.uid && session.uid !== orderCaller.uid && !orderCaller.isAdmin) {
    return res.status(403).json({
      executed: false,
      blockedBy: 'SESSION_OWNER_MISMATCH',
      error: 'Order ditolak: sesi broker ini bukan milik akun yang sedang masuk.',
    });
  }
  const orderSubState = await enforceCallerSubscription(orderCaller);
  if (orderSubState.status === 'EXPIRED') {
    return res.status(403).json({
      executed: false,
      blockedBy: 'SUBSCRIPTION_EXPIRED',
      subscriptionExpiresAtMs: orderSubState.expiresAtMs,
      error: SUBSCRIPTION_EXPIRED_MESSAGE,
    });
  }
  if (botExecGuard.tombstones[orderCaller.uid]?.[cleanBotId]) {
    console.log(
      `[bot-exec-guard] order DITOLAK bot terhapus ${cleanBotSerial || cleanBotId} sesi=${cleanClientSession.slice(0, 8)}`
    );
    return res.status(403).json({
      executed: false,
      blockedBy: 'BOT_TOMBSTONED',
      error: `Order ditolak: bot ${cleanBotSerial || cleanBotId} sudah dihentikan/dihapus dan tidak boleh membuka order baru.`,
    });
  }
  const deadlineRec = botDeadlineRecordFor(orderCaller.uid, cleanBotId);
  if (deadlineRec && botDeadlinePassed(deadlineRec)) {
    return res.status(403).json({
      executed: false,
      blockedBy: 'BOT_DEADLINE_PASSED',
      error: `Order ditolak: deadline bot ${cleanBotSerial || cleanBotId} sudah lewat (${deadlineRec.activeUntilMs ? formatWibDateTime(deadlineRec.activeUntilMs) : ''}). EA tidak entry baru; ubah jam batas aktif di kartu bot untuk mengaktifkan lagi.`,
    });
  }
  if (session.method === 'tickerall' && session.accountType === 'REAL' &&
      dailyGuardLockedToday(orderCaller.uid, session.accountLogin)) {
    return res.status(403).json({
      executed: false,
      blockedBy: 'DAILY_GUARD_LOCKED',
      error: 'Order ditolak: penjaga server Maksimal Profit/Loss mengunci bot akun ini hari ini. Reset besok 00.00 WIB.',
    });
  }
  // Aturan Mira Challenge: lot maks 0,01 dan maks 3 posisi bersamaan di
  // akun challenge. Posisi terbaca dari broker; tidak terbaca = order
  // ditahan jujur, bukan ditebak.
  if (session.method === 'tickerall' && session.accountType === 'REAL') {
    const challenge = challengeForUid(orderCaller.uid);
    if (challenge?.status === 'ACTIVE' && challenge.accountLogin === session.accountLogin) {
      const lotCheck = challengeOrderAllowed(challenge, volumeLot, 0);
      if (!lotCheck.ok) {
        return res.status(403).json({ executed: false, blockedBy: 'CHALLENGE_LOT_LIMIT', error: lotCheck.error });
      }
      const detail = await fetchTickerAllAccountDetail(
        session.tickerAllAccountId, session.apiToken, 12000).catch(() => null);
      if (!detail?.info?.online) {
        return res.status(503).json({ executed: false, blockedBy: 'CHALLENGE_UNREADABLE', error: 'Order ditahan: posisi akun challenge belum terbaca dari broker untuk memeriksa batas maks 3 posisi.' });
      }
      const posCheck = challengeOrderAllowed(challenge, volumeLot, detail.positions.length);
      if (!posCheck.ok) {
        return res.status(403).json({ executed: false, blockedBy: 'CHALLENGE_POSITION_LIMIT', error: posCheck.error });
      }
    }
  }
  const guardSymbol = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (
    !claimBotExecLease(orderCaller.uid, String(sessionKey), guardSymbol, cleanClientSession, [
      cleanBotId,
    ])
  ) {
    return res.status(409).json({
      executed: false,
      blockedBy: 'BOT_EXECUTOR_ELSEWHERE',
      error:
        'Order ditahan: bot di akun+simbol ini sedang dieksekusi sesi/tab lain. Tutup sesi lain itu supaya order tidak dobel.',
    });
  }
  registerWaBotContext(orderCaller.uid, cleanBotId, cleanBotSerial, botContext);
  const executionSource = {
    botId: cleanBotId,
    botSerial: cleanBotSerial || undefined,
    clientSessionId: cleanClientSession,
    engine: 'client',
  };
  console.log(
    `[bot-exec] order ${guardSymbol} ${side === 'SELL' ? 'SELL' : 'BUY'} ${volumeLot} lot oleh ${cleanBotSerial || cleanBotId} sesi=${cleanClientSession.slice(0, 8)}`
  );

  // Server-side enforcement for REAL accounts:
  // - Admin bypasses
  // - 1st account: Admin-approved OR Partnership API + $100+ balance
  // - 2nd+ additional account: strictly requires manual Admin approval for that specific accountLogin
  if (session.accountType === 'REAL') {
    const caller = await verifyFirebaseCaller(req);
    const uid = caller?.uid || session.uid || '';
    const sessionAccountLogin =
      session.method === 'tickerall' ? session.accountLogin : session.accountId;
    const cacheKey = uid ? getReferralCacheKey(uid, sessionAccountLogin) : '';
    // Syarat $100 membaca mata uang akun, bukan angka saja.
    const liveBalance =
      balanceToUsd(
        Math.max(session.lastBalance, session.lastEquity),
        session.method === 'tickerall' ? session.currency : 'USD'
      ) ?? 0;
    let realAuthorized = Boolean(caller?.isAdmin || session.isAdmin);
    let blockedAsAdditional = false;

    if (!realAuthorized && caller) {
      const policy = await resolveAccountVerificationPolicy(caller, sessionAccountLogin, false);
      if (policy.isAdditionalAccount) {
        if (policy.isManualApprovedAccount) {
          referralVerifiedCache.set(cacheKey, {
            uid: caller.uid,
            accountLogin: sessionAccountLogin,
            exnessEmail: session.exnessEmail || caller.email,
            clientUid: policy.perAccountDoc?.clientUid || '',
            method: 'ADMIN_MANUAL',
            verifiedBalanceUsd: Math.max(
              liveBalance,
              policy.perAccountDoc?.verifiedBalanceUsd ?? 0
            ),
            verifiedAtMs: Date.now(),
          });
          realAuthorized = true;
        } else {
          blockedAsAdditional = true;
        }
      } else {
        if (cacheKey && referralVerifiedCache.has(cacheKey)) {
          const cached = referralVerifiedCache.get(cacheKey)!;
          if (
            cached.accountLogin === sessionAccountLogin &&
            (cached.method === 'ADMIN_MANUAL' || liveBalance >= 100)
          ) {
            realAuthorized = true;
          }
        }

        if (!realAuthorized && policy.isManualApprovedAccount) {
          referralVerifiedCache.set(cacheKey, {
            uid: caller.uid,
            accountLogin: sessionAccountLogin,
            exnessEmail: session.exnessEmail || caller.email,
            clientUid: policy.primaryDoc?.clientUid || '',
            method: 'ADMIN_MANUAL',
            verifiedBalanceUsd: Math.max(
              liveBalance,
              policy.primaryDoc?.verifiedBalanceUsd ?? 0
            ),
            verifiedAtMs: Date.now(),
          });
          realAuthorized = true;
        }
      }
    } else if (!realAuthorized && cacheKey && referralVerifiedCache.has(cacheKey)) {
      const cached = referralVerifiedCache.get(cacheKey)!;
      if (
        cached.accountLogin === sessionAccountLogin &&
        (cached.method === 'ADMIN_MANUAL' || liveBalance >= 100)
      ) {
        realAuthorized = true;
      }
    }

    if (!realAuthorized && !blockedAsAdditional) {
      const partnerCheck = await verifyExnessPartnerReferral({
        exnessEmail: session.exnessEmail || caller?.email,
        accountLogin: sessionAccountLogin,
        liveBalanceUsd: liveBalance,
      });
      if (partnerCheck.autoVerified) {
        if (cacheKey) {
          referralVerifiedCache.set(cacheKey, {
            uid,
            accountLogin: sessionAccountLogin,
            exnessEmail: session.exnessEmail || caller?.email || '',
            clientUid: partnerCheck.clientUid,
            method: 'PARTNERSHIP_API',
            verifiedBalanceUsd: liveBalance,
            verifiedAtMs: Date.now(),
          });
        }
        realAuthorized = true;
      }
    }

    if (!realAuthorized) {
      return res.status(403).json({
        executed: false,
        blockedBy: blockedAsAdditional
          ? 'ADDITIONAL_ACCOUNT_ADMIN_APPROVAL_REQUIRED'
          : 'REFERRAL_VERIFICATION_REQUIRED',
        error: blockedAsAdditional
          ? 'Trade Real diblokir: Akun tambahan ke-2 dst wajib diverifikasi & disetujui manual oleh Admin.'
          : 'Trade Real diblokir: Akun Exness Anda belum terverifikasi referral & deposit minimal $100 (via API Partnership atau persetujuan Admin).',
      });
    }
  }

  const cleanInstrument = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!cleanInstrument) {
    return res.status(400).json({ executed: false, error: 'Instrumen order tidak valid.' });
  }

  // Hard server-side exchange hours guard: never submit real/trial orders while market is closed
  const marketCheck = getServerMarketSessionStatus(cleanInstrument, Date.now());
  if (!marketCheck.isOpen) {
    return res.status(403).json({
      executed: false,
      blockedBy: 'MARKET_CLOSED',
      error: `Order ditolak: Pasar ${cleanInstrument} sedang tutup (${marketCheck.labelId}). Hanya instrumen Crypto yang aktif 24/7.`,
    });
  }

  try {
    if (session.method === 'tickerall') {
      const resolvedSymbol = await resolveTickerAllBrokerSymbol(session, cleanInstrument);
      // Order Real hanya dari harga broker segar: harga aplikasi (feed
      // umum) bisa selisih belasan dolar dari MT5 dan membuat TP/SL
      // ditolak INVALID_STOPS. Bila harga broker basi/tidak terbaca,
      // tahan order; bila harga klien jauh dari broker, tolak dan minta
      // segarkan. TP/SL terlalu dekat dilebarkan ke stopsLevel broker.
      const brokerSpec = await fetchTickerAllBrokerSpec(session, resolvedSymbol);
      const brokerQuote = await fetchTickerAllBrokerQuote(
        session,
        cleanInstrument,
        resolvedSymbol,
        brokerSpec
      );
      if (!brokerQuote || Date.now() - brokerQuote.timestamp > BROKER_PRICE_FRESH_MS) {
        return res.status(503).json({
          executed: false,
          confirmed: false,
          blockedBy: 'BROKER_PRICE_STALE',
          resolvedSymbol,
          error:
            'Order ditahan: harga broker MT5 belum segar/terbaca. Bot Real tidak membuka order dari harga basi; coba lagi setelah harga broker tampil.',
        });
      }
      if (
        cleanOrderKind === 'market' &&
        typeof price === 'number' &&
        Number.isFinite(price) &&
        price > 0 &&
        Math.abs(price - brokerQuote.mid) / brokerQuote.mid > 0.0025
      ) {
        return res.status(409).json({
          executed: false,
          confirmed: false,
          blockedBy: 'BROKER_PRICE_MISMATCH',
          resolvedSymbol,
          brokerPrice: brokerQuote.mid,
          error: `Order ditahan: harga aplikasi (${price}) selisih jauh dari harga broker ${resolvedSymbol} (${brokerQuote.mid}). Segarkan chart mode Real lalu coba lagi.`,
        });
      }
      if (cleanOrderKind !== 'market') {
        const isBuySide = side !== 'SELL';
        const crossed =
          !cleanLimitPrice ||
          (cleanOrderKind === 'limit' &&
            ((isBuySide && cleanLimitPrice >= brokerQuote.ask) ||
              (!isBuySide && cleanLimitPrice <= brokerQuote.bid))) ||
          (cleanOrderKind === 'stop' &&
            ((isBuySide && cleanLimitPrice <= brokerQuote.ask) ||
              (!isBuySide && cleanLimitPrice >= brokerQuote.bid)));
        if (crossed) {
          return res.status(409).json({
            executed: false,
            confirmed: false,
            blockedBy: 'PENDING_PRICE_CROSSED',
            resolvedSymbol,
            brokerPrice: brokerQuote.mid,
            error:
              'Harga level pending sudah terlewati harga broker; eksekutor memasang ulang pada anchor terkunci atau masuk market, bukan memasang pending basi.',
          });
        }
        if (Math.abs(cleanLimitPrice - brokerQuote.mid) / brokerQuote.mid > 0.05) {
          return res.status(409).json({
            executed: false,
            confirmed: false,
            blockedBy: 'PENDING_PRICE_IMPLAUSIBLE',
            resolvedSymbol,
            brokerPrice: brokerQuote.mid,
            error: 'Harga pending selisih terlalu jauh dari harga broker; order ditahan.',
          });
        }
      }
      const stopsReference =
        cleanOrderKind !== 'market' && cleanLimitPrice > 0
          ? { bid: cleanLimitPrice, ask: cleanLimitPrice }
          : { bid: brokerQuote.bid, ask: brokerQuote.ask };
      const adjustedStops = adjustStopsToBrokerMinimum({
        side: side === 'SELL' ? 'SELL' : 'BUY',
        bid: stopsReference.bid,
        ask: stopsReference.ask,
        takeProfit: typeof takeProfit === 'number' ? takeProfit : undefined,
        stopLoss: typeof stopLoss === 'number' ? stopLoss : undefined,
        minStopDistancePrice: brokerSpec?.minStopDistancePrice ?? 0,
        point: brokerSpec?.point ?? getServerSymbolMeta(cleanInstrument).point,
        digits: brokerSpec?.digits ?? getServerSymbolMeta(cleanInstrument).decimals,
      });
      // Anti-dobel didahulukan sebelum batas order: percobaan pasang
      // ulang pending yang SUDAH terpasang di broker adalah sukses
      // duplikat, bukan order baru yang ditahan "belum terbaca" /
      // batas penuh. Alasan basi sesudah pending terpasang (bukti
      // 21 Des 15.00-15.01) tidak boleh menahan order yang sah.
      if (cleanOrderKind !== 'market' && cleanBotSerial) {
        // Anti-dobel antar tab: pending seri+sisi+harga yang sama sudah
        // terpasang di broker = jangan pasang lagi.
        const existing = await fetchBrokerPendingForSerial(session, resolvedSymbol, cleanBotSerial).catch(
          () => []
        );
        const point = brokerSpec?.point ?? getServerSymbolMeta(cleanInstrument).point;
        const dup = existing.some(
          (o) =>
            o.side === (side === 'SELL' ? 'SELL' : 'BUY') &&
            Math.abs(o.openPrice - cleanLimitPrice) <= Math.max(point * 2, cleanLimitPrice * 0.0002)
        );
        if (dup) {
          return res.json({
            executed: true,
            confirmed: true,
            confirmedAs: 'pending',
            duplicate: true,
            resolvedSymbol,
            brokerPrice: brokerQuote.mid,
            executionSource,
          });
        }
      }
      // Batas order bot ditegakkan SEBELUM order terkirim, dari keadaan
      // broker saat ini: posisi terbuka + pending BOT INI (komentar
      // MiraTrade-BOT-xxx). Banyak bot boleh aktif di akun+simbol sama,
      // jadi order bot lain tidak menahan bot ini. Hitungan client saja
      // dulu terlampaui (5-6 terbuka dari maksimum 4) karena snapshot
      // berkedip dan posisi tanpa atribusi tak terhitung.
      const cleanMaxOpen =
        typeof maxOpenOrders === 'number' && Number.isFinite(maxOpenOrders)
          ? Math.max(1, Math.min(100, Math.round(maxOpenOrders)))
          : 0;
      if (cleanMaxOpen > 0) {
        const openState = await fetchBrokerOpenCount(session, resolvedSymbol, cleanMaxOpen, cleanBotSerial);
        if (!openState) {
          return res.status(503).json({
            executed: false,
            confirmed: false,
            blockedBy: 'BOT_ORDER_LIMIT_UNVERIFIED',
            resolvedSymbol,
            error:
              'Order ditahan: jumlah posisi/pending broker belum terbaca, jadi batas order bot tidak bisa dipastikan. Coba lagi sebentar.',
          });
        }
        const brokerOpenCount = openState.count;
        if (brokerOpenCount >= cleanMaxOpen) {
          console.log(
            `[bot-exec-guard] order DITAHAN batas ${cleanBotSerial || cleanBotId}: ${brokerOpenCount} terbuka+pending dari maksimum ${cleanMaxOpen} (sumber ${openState.source}, umur ${openState.ageMs}ms)`
          );
          return res.status(409).json({
            executed: false,
            confirmed: false,
            blockedBy: 'BOT_ORDER_LIMIT',
            resolvedSymbol,
            error: `Order ditahan: batas order bot ${cleanBotSerial || cleanBotId} tercapai (${brokerOpenCount} terbuka+pending dari maksimum ${cleanMaxOpen}). Order baru jalan lagi setelah ada yang tertutup.`,
          });
        }
      }
      const tradeRes = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/orders`,
        session.apiToken,
        {
          method: 'POST',
          body: JSON.stringify(
            buildTickerAllOrderBody({
              kind: cleanOrderKind,
              side: side === 'SELL' ? 'SELL' : 'BUY',
              symbol: resolvedSymbol,
              volume: volumeLot,
              price: cleanOrderKind !== 'market' ? cleanLimitPrice : undefined,
              takeProfit: adjustedStops.takeProfit,
              stopLoss: adjustedStops.stopLoss,
              comment: cleanBotSerial ? `MiraTrade-${cleanBotSerial}` : 'MiraTrade-AI',
            })
          ),
        },
        15000
      );

      const tradeResult = parseTickerAllTradeResult(tradeRes);
      if (!tradeResult.success) {
        if (tradeResult.unconfirmed) {
          // Mungkin tereksekusi: cari posisi/pending berkomentar seri
          // bot ini pada simbol sama sebelum menyatakan gagal.
          const detail = await fetchTickerAllAccountDetail(
            session.tickerAllAccountId,
            session.apiToken,
            8000
          ).catch(() => null);
          const wantedComment = cleanBotSerial ? `MiraTrade-${cleanBotSerial}` : 'MiraTrade-AI';
          const foundPos = detail?.positions.find(
            (pos) => pos.symbol.toUpperCase() === resolvedSymbol.toUpperCase() && pos.comment === wantedComment
          );
          const foundOrd = detail?.orders.find(
            (o) => o.symbol.toUpperCase() === resolvedSymbol.toUpperCase() && o.comment === wantedComment
          );
          if (foundPos || foundOrd) {
            return res.json({
              executed: true,
              confirmed: true,
              confirmedAs: foundPos ? 'position' : 'pending',
              stopsAligned: false,
              fillPrice: foundPos?.openPrice,
              orderId: foundPos?.id || foundOrd?.id || '',
              positionId: foundPos?.id || foundOrd?.id || '',
              resolvedSymbol,
              brokerCode: tradeResult.stringCode,
              brokerPrice: brokerQuote.mid,
              stopsAdjusted: adjustedStops.adjusted,
              adjustedTakeProfit: adjustedStops.takeProfit,
              adjustedStopLoss: adjustedStops.stopLoss,
              executionSource,
            });
          }
          return res.status(409).json({
            executed: false,
            confirmed: false,
            blockedBy: 'TRADE_UNCONFIRMED',
            brokerCode: tradeResult.stringCode,
            resolvedSymbol,
            error:
              'Order terkirim ke broker tetapi jawabannya tidak sampai dan belum terbukti di posisi/pending. Periksa Posisi Aktif/Pending sebelum mencoba lagi supaya tidak dobel.',
          });
        }
        const rawMsg = tradeResult.message || tradeResult.stringCode || 'Order MT5 Exness ditolak';
        return res.status(tradeRes.status >= 400 ? tradeRes.status : 502).json({
          executed: false,
          confirmed: false,
          brokerCode: tradeResult.stringCode,
          resolvedSymbol,
          error: `Order ditolak broker (${resolvedSymbol}): ${formatBrokerOrderError(rawMsg, session.lastBalance)}${tradeResult.stringCode ? ` [${tradeResult.stringCode}]` : ''}`,
        });
      }

      const orderId = tradeResult.orderId || '';
      const positionId = tradeResult.positionId || orderId;
      const verified = await verifyTickerAllOrderExists(session, [positionId, orderId]);
      const confirmedAs = verified?.kind ?? null;
      // TP/SL klien dihitung dari harga quote sebelum order dikirim; harga
      // fill aktual broker bisa bergeser (latensi/slippage) sehingga jarak
      // TP dari entry berubah-ubah dan tidak sesuai pengaturan. Selaraskan
      // TP/SL ke entry fill aktual dengan jarak yang sama persis seperti
      // yang diminta klien (|TP - hargaKlien|), lalu jaga jarak minimum
      // stopsLevel broker. Kegagalan modify tidak membatalkan order yang
      // sudah terkonfirmasi; dilaporkan apa adanya lewat stopsAligned.
      let stopsAligned = false;
      let finalTakeProfit = adjustedStops.takeProfit;
      let finalStopLoss = adjustedStops.stopLoss;
      const fill = verified?.position;
      if (
        confirmedAs === 'position' &&
        fill &&
        fill.openPrice > 0 &&
        typeof price === 'number' &&
        price > 0
      ) {
        const digits = brokerSpec?.digits ?? getServerSymbolMeta(cleanInstrument).decimals;
        const point = brokerSpec?.point ?? getServerSymbolMeta(cleanInstrument).point;
        const minDist = (brokerSpec?.minStopDistancePrice ?? 0) + point;
        const intendedTpDist =
          typeof takeProfit === 'number' && takeProfit > 0
            ? Math.max(Math.abs(takeProfit - price), adjustedStops.adjusted ? minDist : 0)
            : 0;
        const intendedSlDist =
          typeof stopLoss === 'number' && stopLoss > 0
            ? Math.max(Math.abs(stopLoss - price), adjustedStops.adjusted ? minDist : 0)
            : 0;
        const isBuy = side !== 'SELL';
        const target = adjustStopsToBrokerMinimum({
          side: isBuy ? 'BUY' : 'SELL',
          bid: brokerQuote.bid,
          ask: brokerQuote.ask,
          takeProfit:
            intendedTpDist > 0
              ? fill.openPrice + (isBuy ? intendedTpDist : -intendedTpDist)
              : undefined,
          stopLoss:
            intendedSlDist > 0
              ? fill.openPrice + (isBuy ? -intendedSlDist : intendedSlDist)
              : undefined,
          minStopDistancePrice: brokerSpec?.minStopDistancePrice ?? 0,
          point,
          digits,
        });
        const differs =
          Math.abs((target.takeProfit ?? 0) - fill.takeProfit) > point / 2 ||
          Math.abs((target.stopLoss ?? 0) - fill.stopLoss) > point / 2;
        if (!differs) {
          stopsAligned = true;
          finalTakeProfit = fill.takeProfit || finalTakeProfit;
          finalStopLoss = fill.stopLoss || finalStopLoss;
        } else {
          const modRes = await tickerAllFetchJson(
            `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/positions/${encodeURIComponent(fill.id || positionId)}`,
            session.apiToken,
            {
              method: 'PATCH',
              body: JSON.stringify({
                ...(target.takeProfit !== undefined ? { takeProfit: target.takeProfit } : {}),
                ...(target.stopLoss !== undefined ? { stopLoss: target.stopLoss } : {}),
              }),
            },
            10000
          ).catch(() => ({ ok: false, status: 500, text: '', data: null, code: '', message: '' }) as TickerAllFetchResult);
          const modResult = { success: modRes.ok };
          stopsAligned = Boolean(modRes.ok && modResult.success);
          if (stopsAligned) {
            finalTakeProfit = target.takeProfit;
            finalStopLoss = target.stopLoss;
          }
        }
      }
      return res.json({
        executed: true,
        confirmed: confirmedAs !== null,
        confirmedAs,
        stopsAligned,
        fillPrice: fill?.openPrice,
        orderId,
        positionId,
        resolvedSymbol,
        brokerCode: tradeResult.stringCode,
        brokerPrice: brokerQuote.mid,
        stopsAdjusted: adjustedStops.adjusted,
        adjustedTakeProfit: finalTakeProfit,
        adjustedStopLoss: finalStopLoss,
        executionSource,
        payload: tradeRes.data,
      });
    }

    // Official Exness API route
    if (cleanOrderKind !== 'market') {
      return res.status(501).json({
        executed: false,
        confirmed: false,
        blockedBy: 'PENDING_UNSUPPORTED_ROUTE',
        error:
          'Pending limit/stop hanya didukung jalur TickerAll (MT5 Cloud); jalur Exness API resmi belum mendukungnya, order tidak dikirim sebagai market diam-diam.',
      });
    }
    let cond = session.instrumentConditions.get(cleanInstrument);
    if (!cond) {
      const condRes = await exnessSignedFetchJson<{
        point_digits?: number;
        exec_mode?: 'instant' | 'market';
        volume_min?: string;
        volume_max?: string;
        volume_step?: string;
      }>(
        session.accessPoint,
        `/v1/configuration/accounts/${session.accountId}/instruments/${encodeURIComponent(cleanInstrument)}/conditions`,
        'GET',
        session.apiKey,
        session.privateKey
      );
      if (condRes.ok && condRes.data) {
        cond = {
          pointDigits: Number.isFinite(Number(condRes.data.point_digits))
            ? Number(condRes.data.point_digits)
            : getServerSymbolMeta(cleanInstrument).decimals,
          execMode: condRes.data.exec_mode === 'instant' ? 'instant' : 'market',
          volumeMin: Number(condRes.data.volume_min ?? 0.01) || 0.01,
          volumeMax: Number(condRes.data.volume_max ?? 100) || 100,
          volumeStep: Number(condRes.data.volume_step ?? 0.01) || 0.01,
        };
        session.instrumentConditions.set(cleanInstrument, cond);
      } else {
        cond = {
          pointDigits: getServerSymbolMeta(cleanInstrument).decimals,
          execMode: 'market',
          volumeMin: 0.01,
          volumeMax: 100,
          volumeStep: 0.01,
        };
      }
    }

    const clampedVol = Math.min(cond.volumeMax, Math.max(cond.volumeMin, volumeLot));
    const steppedVol = Math.round(clampedVol / cond.volumeStep) * cond.volumeStep;
    const bodyPayload: Record<string, string> = {
      instrument: cleanInstrument,
      side: side === 'SELL' ? 'sell' : 'buy',
      volume: steppedVol.toFixed(2),
      comment: cleanBotSerial ? `MiraTrade-${cleanBotSerial}` : 'MiraTrade-AI',
    };

    if (cond.execMode === 'instant' && typeof price === 'number' && Number.isFinite(price)) {
      bodyPayload.price = price.toFixed(cond.pointDigits);
      bodyPayload.deviation = '30';
    }
    if (typeof takeProfit === 'number' && Number.isFinite(takeProfit) && takeProfit > 0) {
      bodyPayload.take_profit_price = takeProfit.toFixed(cond.pointDigits);
    }
    if (typeof stopLoss === 'number' && Number.isFinite(stopLoss) && stopLoss > 0) {
      bodyPayload.stop_loss_price = stopLoss.toFixed(cond.pointDigits);
    }

    const idempotencyKey = `mira-${randomUUID()}`;
    const tradeRes = await exnessSignedFetchJson<{
      operation_id?: string;
      client_request_id?: string;
      status?: string;
    }>(
      session.accessPoint,
      `/v1/trading/accounts/${session.accountId}/positions`,
      'POST',
      session.apiKey,
      session.privateKey,
      bodyPayload,
      idempotencyKey,
      9000
    );

    if (!tradeRes.ok) {
      return res.status(tradeRes.status >= 400 ? tradeRes.status : 502).json({
        executed: false,
        error: formatBrokerOrderError(tradeRes.errorText || 'Order ditolak oleh Exness API.', session.lastBalance),
      });
    }

    return res.json({
      executed: true,
      orderId: tradeRes.data?.operation_id || idempotencyKey,
      positionId: tradeRes.data?.operation_id || idempotencyKey,
      resolvedSymbol: cleanInstrument,
      clientRequestId: tradeRes.data?.client_request_id || idempotencyKey,
      executionSource,
      status: tradeRes.data?.status || 'accepted',
      payload: tradeRes.data,
    });
  } catch (err) {
    return res.status(502).json({
      executed: false,
      error: err instanceof Error ? err.message : 'Exness order request failed',
    });
  }
});

// Endpoint: Close Position (Official Exness API & TickerAll)
app.post('/api/exness/close', async (req, res) => {
  const { sessionKey, positionId, symbol } = req.body || {};
  const session = sessionKey ? exnessSessions.get(sessionKey) : undefined;
  const cleanPosId = String(positionId || '').trim();
  if (!session || !/^[a-zA-Z0-9_-]{1,80}$/.test(cleanPosId)) {
    return res.json({ closed: false, error: 'Sesi atau ID posisi Exness tidak valid.' });
  }
  const cleanSym = String(symbol || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
  if (cleanSym) {
    const marketCheck = getServerMarketSessionStatus(cleanSym, Date.now());
    if (!marketCheck.isOpen) {
      return res.status(403).json({
        closed: false,
        blockedBy: 'MARKET_CLOSED',
        error: `Posisi ${cleanSym} tidak dapat ditutup saat pasar sedang tutup (${marketCheck.labelId}).`,
      });
    }
  }

  try {
    if (session.method === 'tickerall') {
      const closeRes = await tickerAllFetchJson(
        `/v1/accounts/${encodeURIComponent(session.tickerAllAccountId)}/positions/${encodeURIComponent(cleanPosId)}`,
        session.apiToken,
        { method: 'DELETE' },
        15000
      );
      return res.json({
        closed: closeRes.ok,
        brokerCode: closeRes.code || undefined,
        error: closeRes.ok
          ? undefined
          : `Penutupan ditolak broker: ${describeTickerAllError(closeRes, 'penutupan gagal')}`,
        payload: closeRes.data,
      });
    }

    const closeRes = await exnessSignedFetchJson(
      session.accessPoint,
      `/v1/trading/accounts/${session.accountId}/positions/${cleanPosId}`,
      'DELETE',
      session.apiKey,
      session.privateKey,
      undefined,
      `close-${randomUUID()}`,
      8000
    );
    return res.json({ closed: closeRes.ok, payload: closeRes.data });
  } catch {
    return res.json({ closed: false });
  }
});

app.post('/api/exness/restore', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ connected: false, error: 'Authentication required' });
  }

  const rawSessionKey = String(req.body?.sessionKey || '').trim();
  const cleanAccountId = String(req.body?.accountLogin || '').trim().replace(/^#/, '');
  const cleanServer = String(req.body?.serverName || '').trim();
  const requestedMethod = String(req.body?.connectionMethod || '').trim();
  if (requestedMethod === 'exness_api' || cleanServer === 'Exness-Official-API') {
    return res.json({
      connected: false,
      reason: 'EXNESS_API_DISABLED',
      error:
        'Jalur Exness API Resmi sudah dinonaktifkan. Hubungkan ulang akun Standard lewat Login MT5 (TickerAll).',
    });
  }
  const restorePlanTier = await verifiedPlanForCaller(caller);
  const demoRestoreAllowed = demoConnectAllowedForPlan(
    restorePlanTier,
    Boolean(caller.isAdmin)
  );
  if (
    !demoRestoreAllowed && (
    String(req.body?.accountType || '').toUpperCase() === 'TRIAL' ||
    cleanServer.toLowerCase().includes('trial'))
  ) {
    return res.json({
      connected: false,
      reason: 'TRIAL_DISABLED',
      error:
        'Koneksi akun demo Exness untuk paket Advanced & Pro (slot demo DayTrade). Paket Basic memakai akun Standard Real.',
    });
  }

  // Masa berlaku habis: sesi lokal dibersihkan dan akun TickerAll yang
  // masih panas (mis. sisa sebelum restart server) ikut diputus setelah
  // pending bot dibatalkan. Posisi terbuka dibiarkan, profil tersimpan.
  const restoreSubState = await enforceCallerSubscription(caller);
  if (restoreSubState.status === 'EXPIRED') {
    const tickerAllKey = getTickerAllApiKey();
    if (tickerAllKey && /^[1-9][0-9]*$/.test(cleanAccountId)) {
      const roster = await listTickerAllAccounts(tickerAllKey).catch(() => null);
      const matched = roster
        ? findTickerAllRosterAccount(
            roster,
            cleanAccountId,
            cleanServer,
            String(req.body?.tickerAllAccountId || '').trim()
          )
        : undefined;
      if (matched) await cleanupExpiredTickerAllAccount(matched.id, tickerAllKey);
    }
    return res.json({
      connected: false,
      reason: 'SUBSCRIPTION_EXPIRED',
      subscriptionExpiresAtMs: restoreSubState.expiresAtMs,
      error: SUBSCRIPTION_EXPIRED_MESSAGE,
    });
  }

  // 1) Look up active in-memory session by sessionKey or (caller.uid, accountLogin)
  const found = findExnessSessionForCaller(caller.uid, rawSessionKey, cleanAccountId);
  const session = found?.session;

  if (session && found && (session.method === 'exness_api' || (session.accountType === 'TRIAL' && !demoRestoreAllowed))) {
    return res.json({
      connected: false,
      reason: session.method === 'exness_api' ? 'EXNESS_API_DISABLED' : 'TRIAL_DISABLED',
      error:
        session.method === 'exness_api'
          ? 'Jalur Exness API Resmi sudah dinonaktifkan. Hubungkan ulang akun Standard lewat Login MT5 (TickerAll).'
          : 'Koneksi akun demo Exness untuk paket Advanced & Pro. Paket Basic memakai akun Standard Real.',
    });
  }
  if (session && found && session.method === 'tickerall' && isCentCurrency(session.currency)) {
    unregisterExnessSession(found.key, caller.uid);
    return res.json({
      connected: false,
      reason: 'CENT_NOT_SUPPORTED',
      error: CENT_REJECTED_MESSAGE,
    });
  }
  if (session && found) {
    const activeKey = found.key;
    if (!session.uid) session.uid = caller.uid;
    registerExnessSession(activeKey, session, caller.uid);

    try {
      if (session.method === 'tickerall') {
        const detail = await fetchTickerAllAccountDetail(
          session.tickerAllAccountId,
          session.apiToken,
          8000
        ).catch(() => null);
        const info = detail?.info?.online ? detail.info : null;
        if (info) {
          const restoreCent = assessCentAccount({
            currency: info.currency,
            symbols: [
              ...(detail?.positions || []).map((x) => x.symbol),
              ...(detail?.orders || []).map((x) => x.symbol),
            ],
          });
          if (restoreCent.isCent) {
            unregisterExnessSession(activeKey, caller.uid);
            return res.json({
              connected: false,
              reason: 'CENT_NOT_SUPPORTED',
              error: CENT_REJECTED_MESSAGE,
            });
          }
          if (info.currency) session.currency = info.currency;
          session.lastBalance = info.balance;
          session.lastEquity = info.equity;
          setBrokerOpenCache(session, detail!.positions, detail!.orders);
        }
        return res.json({
          connected: true,
          restored: true,
          sessionKey: activeKey,
          connectionMethod: 'tickerall',
          accountLogin: session.accountLogin,
          tickerAllAccountId: session.tickerAllAccountId,
          bridgeEndpoint: TICKERALL_BASE,
          serverName: session.serverName,
          accountType: session.accountType,
          balance: session.lastBalance,
          equity: session.lastEquity,
          margin: info?.margin ?? 0,
          freeMargin: info?.freeMargin ?? session.lastEquity,
          marginLevel: info?.marginLevel ?? 1000,
          leverage: info?.leverage ? `1:${info.leverage}` : '1:200',
          currency: info?.currency || session.currency || 'USD',
          balanceSyncPending: !info,
          realTradeAllowed: Boolean(caller.isAdmin),
        });
      }

      // Official Exness API active session restore
      const snapRes = await exnessSignedFetchJson<{
        account_state?: { balance?: string; equity?: string; used_margin?: string };
      }>(
        session.accessPoint,
        `/v1/trading/accounts/${session.accountId}/snapshot`,
        'GET',
        session.apiKey,
        session.privateKey
      );
      if (snapRes.ok && snapRes.data?.account_state) {
        session.lastBalance = Number(snapRes.data.account_state.balance ?? session.lastBalance);
        session.lastEquity = Number(snapRes.data.account_state.equity ?? session.lastBalance);
      }
      const usedMargin = Number(snapRes.data?.account_state?.used_margin ?? 0);
      const freeMargin = Math.max(0, session.lastEquity - usedMargin);
      const marginLevel = usedMargin > 0 ? (session.lastEquity / usedMargin) * 100 : 1000;

      return res.json({
        connected: true,
        restored: true,
        sessionKey: activeKey,
        connectionMethod: 'exness_api',
        accountLogin: session.accountId,
        accountName: session.accountName,
        accountType: session.accountType,
        accessPoint: session.accessPoint,
        gatewayUrl: session.gatewayUrl,
        bridgeEndpoint: session.gatewayUrl,
        serverName: 'Exness-Official-API',
        balance: session.lastBalance,
        equity: session.lastEquity,
        margin: usedMargin,
        freeMargin,
        marginLevel,
        leverage: '1:200',
        currency: 'USD',
        realTradeAllowed: Boolean(caller.isAdmin),
      });
    } catch {
      return res.json({
        connected: true,
        restored: true,
        sessionKey: activeKey,
        connectionMethod: session.method,
        accountLogin: session.method === 'tickerall' ? session.accountLogin : session.accountId,
        serverName: session.method === 'tickerall' ? session.serverName : 'Exness-Official-API',
        accountType: session.accountType,
        balance: session.lastBalance,
        equity: session.lastEquity,
        margin: 0,
        freeMargin: session.lastEquity,
        marginLevel: 1000,
        leverage: '1:200',
        currency: 'USD',
        realTradeAllowed: Boolean(caller.isAdmin),
      });
    }
  }

  // 2) Re-attach TickerAll (bertahan setelah restart backend / ganti
  // perangkat): akun yang sudah terdaftar dan koneksinya masih panas
  // dipasang lagi tanpa password. Koneksi dingin butuh password sekali
  // lewat Reconnect Broker — restore tidak mengarang sesi.
  const tickerAllKey = getTickerAllApiKey();
  if (
    requestedMethod !== 'exness_api' &&
    /^[1-9][0-9]*$/.test(cleanAccountId) &&
    cleanServer.toLowerCase().includes('exness') &&
    tickerAllKey
  ) {
    try {
      const policy = await resolveAccountVerificationPolicy(caller, cleanAccountId, false);
      const isTrialServer = cleanServer.toLowerCase().includes('trial');
      let isAuthorizedReattach = Boolean(
        caller.isAdmin || policy.isManualApprovedAccount
      );
      if (!isAuthorizedReattach && !policy.isAdditionalAccount) {
        const partnerCheck = await verifyExnessPartnerReferral({
          exnessEmail: caller.email,
          accountLogin: cleanAccountId,
        });
        isAuthorizedReattach =
          partnerCheck.partnershipMatched &&
          partnerCheck.matchedAccounts.includes(cleanAccountId);
      }
      if (isAuthorizedReattach) {
        const roster = await listTickerAllAccounts(tickerAllKey);
        const knownId = String(req.body?.tickerAllAccountId || '').trim();
        const matched = roster
          ? findTickerAllRosterAccount(roster, cleanAccountId, cleanServer, knownId)
          : undefined;
        if (matched) {
          let hot = matched.hot;
          if (!hot) {
            const reconnectRes = await tickerAllFetchJson(
              `/v1/accounts/${encodeURIComponent(matched.id)}/reconnect`,
              tickerAllKey,
              { method: 'POST', body: JSON.stringify({}) },
              30000
            ).catch(() => null);
            hot = Boolean(reconnectRes?.ok);
          }
          if (hot) {
            const detail = await fetchTickerAllAccountDetail(matched.id, tickerAllKey, 12000).catch(
              () => null
            );
            const info = detail?.info?.online ? detail.info : null;
            if (matched.isDemo === true && !demoRestoreAllowed) {
              return res.json({
                connected: false,
                reason: 'TRIAL_DISABLED',
                error:
                  'Koneksi akun demo Exness untuk paket Advanced & Pro. Paket Basic memakai akun Standard Real.',
              });
            }
            const reattachCent = await assessTickerAllCent(matched.id, tickerAllKey, detail);
            if (reattachCent.isCent) {
              return res.json({
                connected: false,
                reason: 'CENT_NOT_SUPPORTED',
                error: CENT_REJECTED_MESSAGE,
              });
            }
            if (!reattachCent.verified) {
              return res.json({
                connected: false,
                reason: 'ACCOUNT_TYPE_UNVERIFIED',
                error: CENT_UNVERIFIED_MESSAGE,
              });
            }
            const resolvedAccType: 'REAL' | 'TRIAL' = matched.isDemo === true ? 'TRIAL' : 'REAL';
            const knownBalance = Number(req.body?.lastKnownBalance);
            const knownEquity = Number(req.body?.lastKnownEquity);
            const fallbackBalance =
              Number.isFinite(knownBalance) && knownBalance > 0 ? knownBalance : 0;
            const balance = Number(info?.balance ?? fallbackBalance);
            const equity = Number(
              info?.equity ??
                (Number.isFinite(knownEquity) && knownEquity > 0 ? knownEquity : balance)
            );
            const activeKey = `sess-${caller.uid}-${cleanAccountId}`;
            registerExnessSession(
              activeKey,
              {
                method: 'tickerall',
                uid: caller.uid,
                isAdmin: Boolean(caller.isAdmin),
                exnessEmail: caller.email,
                bridgeEndpoint: TICKERALL_BASE,
                tickerAllAccountId: matched.id,
                accountLogin: cleanAccountId,
                serverName: cleanServer,
                accountType: resolvedAccType,
                currency: info?.currency || '',
                apiToken: tickerAllKey,
                connectedAt: Date.now(),
                lastBalance: balance,
                lastEquity: equity,
                subscriptionExpiresAtMs: restoreSubState.expiresAtMs,
              },
              caller.uid
            );
            if (detail && info) {
              setBrokerOpenCache({ tickerAllAccountId: matched.id } as object, detail.positions, detail.orders);
            }
            return res.json({
              connected: true,
              restored: true,
              sessionKey: activeKey,
              connectionMethod: 'tickerall',
              accountLogin: cleanAccountId,
              tickerAllAccountId: matched.id,
              bridgeEndpoint: TICKERALL_BASE,
              serverName: cleanServer,
              accountType: resolvedAccType,
              balance,
              equity,
              margin: info?.margin ?? 0,
              freeMargin: info?.freeMargin ?? Math.max(0, equity - (info?.margin ?? 0)),
              marginLevel: info?.marginLevel ?? 1000,
              leverage: info?.leverage ? `1:${info.leverage}` : '1:200',
              currency: info?.currency || 'USD',
              balanceSyncPending: !info,
              realTradeAllowed: Boolean(
                caller.isAdmin || policy.isManualApprovedAccount
              ),
            });
          }
        }
      }
    } catch {
      // fall through cleanly to NO_ACTIVE_SESSION
    }
  }

  return res.json({
    connected: false,
    reason: requestedMethod === 'exness_api' ? 'SIGNING_KEY_REQUIRED' : 'NO_ACTIVE_SESSION',
  });
});

app.post('/api/exness/disconnect', async (req, res) => {
  const caller = await verifyFirebaseCaller(req).catch(() => null);
  const { sessionKey, accountLogin } = req.body || {};
  const cleanAccountId = String(accountLogin || '').trim().replace(/^#/, '');
  const found =
    caller?.uid
      ? findExnessSessionForCaller(
          caller.uid,
          typeof sessionKey === 'string' ? sessionKey.trim() : '',
          cleanAccountId
        )
      : null;
  const resolvedKey =
    found?.key ||
    (typeof sessionKey === 'string' && sessionKey.trim()) ||
    (caller?.uid ? exnessSessionsByUid.get(caller.uid) : '') ||
    '';
  const session = found?.session || (resolvedKey ? exnessSessions.get(resolvedKey) : undefined);
  if (session?.method === 'tickerall') {
    // Putuskan sesi TickerAll saja (posisi broker tidak ditutup, akun
    // tetap terdaftar untuk Reconnect Broker berikutnya).
    await tickerAllFetchJson(
      `/v1/sessions/${encodeURIComponent(session.tickerAllAccountId)}`,
      session.apiToken,
      { method: 'DELETE' },
      8000
    ).catch(() => null);
  }
  unregisterExnessSession(resolvedKey, caller?.uid || session?.uid);
  res.json({ disconnected: true });
});

function resolvePublicBaseUrl(req: express.Request): string {
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'https').split(',')[0].trim();
  const host = String(req.headers['x-forwarded-host'] || req.get('host') || '').split(',')[0].trim();
  const isLocalHost = !host || /^(localhost|127\.0\.0\.1|0\.0\.0\.0)(:\d+)?$/i.test(host);
  if (!isLocalHost) {
    return `${proto}://${host}`.replace(/\/$/, '');
  }
  const appUrl = process.env.APP_URL?.trim();
  if (appUrl) return appUrl.replace(/\/$/, '');
  return host ? `${proto}://${host}`.replace(/\/$/, '') : '';
}

// Endpoint: Fintar Payment Gateway Status (Non-secret configuration check)
app.get('/api/billing/fintar/config', (req, res) => {
  const apiKey = getFintarApiKey();
  const webhookSecret = getFintarWebhookSecret();
  const baseUrl = resolvePublicBaseUrl(req);

  res.json({
    configured: Boolean(apiKey),
    mode: apiKey ? 'live' : 'unconfigured',
    webhookConfigured: Boolean(webhookSecret),
    webhookUrl: baseUrl ? `${baseUrl}/api/billing/fintar/webhook` : '/api/billing/fintar/webhook',
  });
});

// Endpoint: Create Fintar Subscription Payment Request (Server-verified user & pricing)
app.post('/api/billing/fintar/checkout', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'AUTH_REQUIRED', message: AUTH_REQUIRED_MESSAGE });
  }

  const rawPlan = String(req.body?.planId || '').toUpperCase();
  const rawCycle = String(req.body?.billingCycle || '').toUpperCase();
  if (rawPlan !== 'BASIC' && rawPlan !== 'ADVANCED' && rawPlan !== 'PRO') {
    return res.status(400).json({ error: 'Invalid subscription plan' });
  }
  if (rawCycle !== '1M' && rawCycle !== '12M') {
    return res.status(400).json({ error: 'Invalid billing cycle' });
  }

  const planId = rawPlan as 'BASIC' | 'ADVANCED' | 'PRO';
  const billingCycle = rawCycle as '1M' | '12M';
  const amountIdr = PLAN_BILLING_PRICING[planId][billingCycle];

  if (amountIdr <= 0) {
    return res.status(400).json({ error: 'Selected plan does not require payment' });
  }

  const apiKey = getFintarApiKey();
  if (!apiKey) {
    return res.status(503).json({
      error: 'FINTAR_NOT_CONFIGURED',
      message: 'Layanan pembayaran sedang tidak tersedia sementara.',
    });
  }

  const uidTag = computeUidTag(caller.uid);
  const externalId = `MIRA-${uidTag}-${planId}-${billingCycle}-${Date.now().toString(36).toUpperCase()}`;

  // Build safe return_url matching current host or APP_URL
  const safeBase = resolvePublicBaseUrl(req);
  const returnUrl = safeBase ? `${safeBase}/?fintar_ext=${encodeURIComponent(externalId)}` : undefined;

  const planTitle =
    planId === 'PRO' ? 'Pro Plan' : planId === 'ADVANCED' ? 'Advanced Plan' : 'Basic Plan';
  const cycleTitle = billingCycle === '12M' ? '12 Bulan' : '1 Bulan';

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 10000);
  try {
    const fintarRes = await fetch(`${FINTAR_API_BASE}/transactions`, {
      method: 'POST',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Idempotency-Key': `miratrade-${externalId}`,
      },
      body: JSON.stringify({
        order_items: [
          {
            name: `MiraTrade AI ${planTitle} (${cycleTitle})`,
            price: amountIdr,
            quantity: 1,
          },
        ],
        description: `Langganan MiraTrade AI ${planTitle} - ${cycleTitle}`,
        external_id: externalId,
        ...(returnUrl ? { return_url: returnUrl } : {}),
        customer: {
          name: caller.displayName.slice(0, 80),
          email: caller.email.slice(0, 120),
        },
      }),
    });
    clearTimeout(timer);

    const payload = (await fintarRes.json().catch(() => null)) as {
      id?: string;
      status?: string;
      checkout_url?: string;
      amount?: number;
      message?: string;
      error?: string;
      data?: {
        id?: string;
        status?: string;
        checkout_url?: string;
        amount?: number;
      };
    } | null;

    if (!fintarRes.ok || !payload) {
      return res.status(502).json({
        error: 'FINTAR_UPSTREAM_ERROR',
        message: payload?.message || payload?.error || `Fintar API HTTP ${fintarRes.status}`,
      });
    }

    const txData = payload.data && typeof payload.data === 'object' ? payload.data : payload;
    const transactionId = String(txData.id || '').trim();
    const checkoutUrl = String(txData.checkout_url || '').trim();

    if (!transactionId || !checkoutUrl || !/^https:\/\//i.test(checkoutUrl)) {
      return res.status(502).json({
        error: 'FINTAR_INVALID_RESPONSE',
        message: 'Fintar tidak mengembalikan ID transaksi atau checkout_url yang valid.',
      });
    }

    const nowMs = Date.now();
    const record: FintarInvoiceRecord = {
      transactionId,
      externalId,
      uid: caller.uid,
      uidTag,
      planId,
      billingCycle,
      amountIdr,
      status: mapFintarStatus(txData.status),
      checkoutUrl,
      createdAtMs: nowMs,
    };
    fintarInvoices.set(transactionId, record);
    fintarExternalIndex.set(externalId, transactionId);

    return res.status(201).json({
      transactionId,
      externalId,
      planId,
      billingCycle,
      amountIdr,
      checkoutUrl,
      status: record.status,
      createdAtMs: nowMs,
    });
  } catch (err) {
    clearTimeout(timer);
    return res.status(502).json({
      error: 'FINTAR_NETWORK_ERROR',
      message: err instanceof Error ? err.message : 'Gagal menghubungi server Fintar.id.',
    });
  }
});

// Endpoint: Verify Fintar Payment Status (Webhook cache + live Fintar GET fallback)
app.get('/api/billing/fintar/status/:transactionId', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'Authentication required' });
  }

  const transactionId = String(req.params.transactionId || '').trim();
  if (!/^[a-zA-Z0-9_-]{4,128}$/.test(transactionId)) {
    return res.status(400).json({ error: 'Invalid transactionId' });
  }

  let record = fintarInvoices.get(transactionId);
  if (record && record.uid !== caller.uid) {
    return res.status(403).json({ error: 'Forbidden' });
  }

  const apiKey = getFintarApiKey();
  if ((!record || record.status === 'PENDING') && apiKey) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 8000);
    try {
      const fintarRes = await fetch(
        `${FINTAR_API_BASE}/transactions/${encodeURIComponent(transactionId)}`,
        {
          signal: controller.signal,
          headers: {
            Authorization: `Bearer ${apiKey}`,
            Accept: 'application/json',
          },
        }
      );
      clearTimeout(timer);

      if (fintarRes.ok) {
        const raw = (await fintarRes.json().catch(() => null)) as Record<string, unknown> | null;
        const tx =
          raw && raw.data && typeof raw.data === 'object'
            ? (raw.data as Record<string, unknown>)
            : raw || {};

        const extId = String(tx.external_id || record?.externalId || '').trim();
        const callerUidTag = computeUidTag(caller.uid);

        if (!record) {
          // Verify ownership across server restarts using external_id MIRA-<uidTag>-<plan>-<cycle>-...
          const parts = extId.split('-');
          if (parts.length < 5 || parts[0] !== 'MIRA' || parts[1] !== callerUidTag) {
            return res.status(403).json({ error: 'Transaction does not belong to current user' });
          }
          const parsedPlan = parts[2] as 'BASIC' | 'ADVANCED' | 'PRO';
          const parsedCycle = parts[3] as '1M' | '12M';
          if (!PLAN_BILLING_PRICING[parsedPlan] || (parsedCycle !== '1M' && parsedCycle !== '12M')) {
            return res.status(400).json({ error: 'Unrecognized external reference' });
          }
          record = {
            transactionId,
            externalId: extId,
            uid: caller.uid,
            uidTag: callerUidTag,
            planId: parsedPlan,
            billingCycle: parsedCycle,
            amountIdr: PLAN_BILLING_PRICING[parsedPlan][parsedCycle],
            status: 'PENDING',
            checkoutUrl: String(tx.checkout_url || ''),
            createdAtMs: Date.now(),
          };
          fintarInvoices.set(transactionId, record);
          if (extId) fintarExternalIndex.set(extId, transactionId);
        }

        const liveStatus = mapFintarStatus(tx.status);
        const txAmount = Number(tx.amount ?? record.amountIdr);
        if (liveStatus === 'PAID' && Number.isFinite(txAmount) && txAmount >= record.amountIdr) {
          const paidAtMs = Date.now();
          record.status = 'PAID';
          record.paidAtMs = record.paidAtMs || paidAtMs;
          record.activeUntilMs =
            record.activeUntilMs || computeActiveUntilMs(record.billingCycle, record.paidAtMs);
          fintarInvoices.set(transactionId, record);
        } else if (liveStatus !== 'PENDING' && record.status !== 'PAID') {
          record.status = liveStatus;
          fintarInvoices.set(transactionId, record);
        }
      }
    } catch {
      clearTimeout(timer);
    }
  }

  if (!record) {
    return res.status(404).json({ error: 'Transaction not found' });
  }

  return res.json({
    transactionId: record.transactionId,
    externalId: record.externalId,
    planId: record.planId,
    billingCycle: record.billingCycle,
    amountIdr: record.amountIdr,
    status: record.status,
    paid: record.status === 'PAID',
    checkoutUrl: record.checkoutUrl,
    paidAtMs: record.paidAtMs ?? null,
    activeUntilMs: record.activeUntilMs ?? null,
  });
});

// ---------------------------------------------------------------------------
// Pembayaran langganan QRIS GoPay Merchant (jalur tidak resmi, keputusan
// pengguna 21 Des 2026: pakai GoPay Merchant dulu). QRIS dinamis dibuat
// dari QRIS statis merchant, nominal unik per invoice, pembayaran
// dideteksi polling mutasi GoPay Merchant. Konfigurasi hanya env Railway:
// GOPAY_QRIS_STATIC, GOPAY_MERCHANT_ID, dan sesi GoPay Merchant (login OTP dari
// halaman admin atau env GOPAY_ACCESS_TOKEN/GOPAY_REFRESH_TOKEN).
// Tanpa konfigurasi, checkout menolak jujur tanpa QR palsu.
// ---------------------------------------------------------------------------

const qrisInvoiceStore = new QrisInvoiceStore(demoDataDir);
const gopayMerchantClient = new GopayMerchantClient(demoDataDir);
let qrisPollInFlight: Promise<void> | null = null;
let qrisLastPollStartedMs = 0;

/** Kredit Top Up Autopilot dari invoice lunas, tepat sekali per
 *  invoice (idempoten webhook/polling/admin/status). Invoice pending
 *  tidak menambah kuota apa pun. */
function applyAutopilotTopupInvoice(inv: QrisInvoiceRecord | null): boolean {
  if (!inv || inv.kind !== 'autopilot_topup' || inv.status !== 'PAID') return false;
  const record = autopilotStore.get(inv.uid);
  const credited = creditAutopilotTopup(record, {
    invoiceId: inv.transactionId,
    decisions: inv.topupDecisions || 0,
    amountIdr: inv.baseAmountIdr,
    paidAtMs: inv.paidAtMs || Date.now(),
  });
  if (credited) {
    autopilotAudit(record, 'topup_kuota',
      `Top Up Mira Autopilot lunas: +${inv.topupDecisions} keputusan Astra (saldo top-up ${record.topupBalance}). Kuota top-up tidak kedaluwarsa, dipakai sesudah kuota termasuk habis.`);
    autopilotStore.save(record);
    console.log(`[autopilot-topup] uid=${inv.uid.slice(0, 6)}… +${inv.topupDecisions} keputusan saldo=${record.topupBalance}`);
  }
  return credited;
}

async function qrisQrSvg(payload: string): Promise<string> {
  try {
    return await QRCode.toString(payload, { type: 'svg', margin: 1, width: 280 });
  } catch {
    return '';
  }
}

function qrisInvoiceResponse(inv: QrisInvoiceRecord, qrSvg = '') {
  return {
    transactionId: inv.transactionId,
    externalId: inv.externalId,
    planId: inv.planId,
    billingCycle: inv.billingCycle,
    baseAmountIdr: inv.baseAmountIdr,
    uniqueCode: inv.uniqueCode,
    amountIdr: inv.amountIdr,
    status: inv.status,
    paid: inv.status === 'PAID',
    qrisPayload: inv.qrisPayload,
    qrSvg,
    createdAtMs: inv.createdAtMs,
    expiresAtMs: inv.expiresAtMs,
    paidAtMs: inv.paidAtMs ?? null,
    activeUntilMs: inv.activeUntilMs ?? null,
    paidVia: inv.paidVia ?? null,
    promoApplied: inv.promoApplied ?? false,
    kind: inv.kind ?? 'subscription',
    topupDecisions: inv.topupDecisions ?? null,
  };
}

/**
 * Polling mutasi GoPay Merchant (jeda sopan: maks 1x per 15 detik, hanya saat ada
 * invoice menunggu). Mutasi cocok nominal unik + jendela waktu melunaskan
 * invoice sekali saja; mutasi yang sudah diklaim tidak bisa dipakai lagi.
 */
async function pollGopayMerchantMutations(force = false): Promise<void> {
  const now = Date.now();
  qrisInvoiceStore.expireStale(now);
  const pending = qrisInvoiceStore.pendingInvoices(now);
  if (pending.length === 0) return;
  const cfg = readGopayQrisConfig();
  if (!cfg.configured || !gopayMerchantClient.hasSession()) return;
  if (qrisPollInFlight) return qrisPollInFlight;
  if (!force && now - qrisLastPollStartedMs < 15_000) return;
  qrisLastPollStartedMs = now;
  qrisPollInFlight = (async () => {
    const sinceMs = Math.min(...pending.map((inv) => inv.createdAtMs)) - 5 * 60_000;
    const mutations = await gopayMerchantClient.fetchMutations(cfg.merchantId, sinceMs);
    for (const inv of qrisInvoiceStore.pendingInvoices()) {
      const match = mutations.find(
        (m) =>
          m.amountIdr === inv.amountIdr &&
          m.timeMs >= inv.createdAtMs - 2 * 60_000 &&
          m.timeMs <= inv.expiresAtMs + 10 * 60_000
      );
      if (!match) continue;
      const activeUntilMs = inv.kind === 'autopilot_topup' ? null
        : inv.activeUntilMs || computeActiveUntilMs(inv.billingCycle, match.timeMs);
      const paidInv = qrisInvoiceStore.markPaidByMutation(inv.transactionId, match, activeUntilMs);
      if (paidInv?.challengeDiscountApplied) consumeChallengeDiscount(paidInv.uid);
      applyAutopilotTopupInvoice(paidInv);
    }
  })().finally(() => {
    qrisPollInFlight = null;
  });
  return qrisPollInFlight;
}

const qrisPollTimer = setInterval(() => {
  void pollGopayMerchantMutations().catch(() => undefined);
  void pollHubInvoices().catch(() => undefined);
}, 20_000);
qrisPollTimer.unref?.();


// --- Payment hub MiraPay (migrasi terakhir setelah Chika retail/F&B) ---
// Bila PAYMENT_HUB_URL + PAYMENT_HUB_API_KEY terisi, checkout QRIS
// dibuat MiraPay (nominal unik global, satu sesi GoPay Merchant di
// hub) dan pelunasan datang lewat webhook payment.paid + polling
// status hub. Env kosong = jalur GoPay Merchant lokal persis lama.
interface PaymentHubConfig { url: string; apiKey: string; webhookSecret: string }
function paymentHubConfig(): PaymentHubConfig | null {
  const url = String(process.env.PAYMENT_HUB_URL || '').trim().replace(/\/+$/, '');
  const apiKey = String(process.env.PAYMENT_HUB_API_KEY || '').trim();
  if (!url || !apiKey) return null;
  return { url, apiKey, webhookSecret: String(process.env.PAYMENT_HUB_WEBHOOK_SECRET || '').trim() };
}
interface HubInvoiceResponse {
  invoice_id: string;
  external_id: string;
  status: 'pending' | 'paid' | 'expired' | 'cancelled';
  amount: number;
  unique_code: number;
  amount_payable: number;
  qris_payload: string | null;
  paid_at: string | null;
}
async function hubFetch(path: string, init: { method?: string; body?: unknown } = {}): Promise<HubInvoiceResponse> {
  const cfg = paymentHubConfig();
  if (!cfg) throw new Error('Payment hub tidak terkonfigurasi.');
  const res = await fetch(`${cfg.url}${path}`, {
    method: init.method || 'GET',
    signal: AbortSignal.timeout(15_000),
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${cfg.apiKey}` },
    ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
  });
  const data = (await res.json().catch(() => ({}))) as HubInvoiceResponse & { error?: string };
  if (!res.ok) throw new Error(data?.error || `Payment hub menjawab HTTP ${res.status}.`);
  return data;
}
function hubCallbackUrl(): string {
  const base = String(process.env.PUBLIC_BASE_URL || 'https://miratrade.biz.id').trim().replace(/\/+$/, '');
  return `${base}/api/billing/payment-hub/webhook`;
}
function settleHubInvoice(inv: QrisInvoiceRecord, hub: HubInvoiceResponse): QrisInvoiceRecord | null {
  if (hub.status !== 'paid') return null;
  if (hub.external_id !== inv.externalId || hub.amount_payable !== inv.amountIdr) return null;
  const paidAtMs = hub.paid_at ? Date.parse(hub.paid_at) || Date.now() : Date.now();
  const activeUntilMs = inv.kind === 'autopilot_topup' ? null
    : inv.activeUntilMs || computeActiveUntilMs(inv.billingCycle, paidAtMs);
  const paidInv = qrisInvoiceStore.markPaidByHub(inv.transactionId, hub.invoice_id, paidAtMs, activeUntilMs);
  if (paidInv?.challengeDiscountApplied) consumeChallengeDiscount(paidInv.uid);
  applyAutopilotTopupInvoice(paidInv);
  return paidInv;
}
async function pollHubInvoices(): Promise<void> {
  if (!paymentHubConfig()) return;
  qrisInvoiceStore.expireStale();
  const pending = qrisInvoiceStore.pendingInvoices().filter((inv) => inv.hubInvoiceId);
  for (const inv of pending) {
    try {
      const hub = await hubFetch(`/v1/invoices/${encodeURIComponent(inv.hubInvoiceId!)}`);
      settleHubInvoice(inv, hub);
    } catch { /* coba lagi poll berikutnya */ }
  }
}

const BASIC_PROMO_PRICE_IDR = 49000;

/**
 * Promo Basic Rp49.000 bulan pertama hanya pengguna baru: belum pernah
 * melunasi invoice Basic, profil belum menandai promo terpakai, dan
 * belum pernah aktivasi langganan (subscriptionExpiresAtMs kosong).
 * Profil tidak terbaca = promo tidak diberikan dari tebakan.
 */
async function isBasicPromoEligible(caller: VerifiedFirebaseUser): Promise<boolean> {
  if (qrisInvoiceStore.hasPaidBasicInvoice(caller.uid)) return false;
  const { projectId, firestoreDatabaseId } = getFirebaseConfig();
  if (!projectId || !firestoreDatabaseId) return false;
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/${encodeURIComponent(firestoreDatabaseId)}/documents/users/${encodeURIComponent(caller.uid)}`;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(url, {
      method: 'GET',
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${caller.idToken}`,
        Accept: 'application/json',
      },
    });
    clearTimeout(timer);
    if (res.status === 404) return true; // profil belum ada = pengguna baru
    if (!res.ok) return false;
    const raw = (await res.json()) as {
      fields?: Record<string, { integerValue?: string; doubleValue?: number }>;
    };
    const f = raw.fields || {};
    const num = (v?: { integerValue?: string; doubleValue?: number }) =>
      v?.doubleValue ?? (v?.integerValue !== undefined ? Number(v.integerValue) : undefined);
    if ((num(f.basicPromoUsedAtMs) ?? 0) > 0) return false;
    if ((num(f.subscriptionExpiresAtMs) ?? 0) > 0) return false;
    return true;
  } catch {
    clearTimeout(timer);
    return false;
  }
}

app.get('/api/billing/qris/config', (_req, res) => {
  const cfg = readGopayQrisConfig();
  const hub = Boolean(paymentHubConfig());
  res.json({
    configured: hub || (cfg.configured && gopayMerchantClient.hasSession()),
    qrisConfigured: hub || cfg.configured,
    gopayMerchantSession: gopayMerchantClient.hasSession(),
    missing: hub ? [] : cfg.missing,
    provider: hub ? 'mirapay-hub' : 'gopay-merchant-qris',
  });
});

app.post('/api/billing/qris/checkout', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'AUTH_REQUIRED', message: AUTH_REQUIRED_MESSAGE });
  }
  const rawPlan = String(req.body?.planId || '').toUpperCase();
  const rawCycle = String(req.body?.billingCycle || '').toUpperCase();
  if (rawPlan !== 'BASIC' && rawPlan !== 'ADVANCED' && rawPlan !== 'PRO') {
    return res.status(400).json({ error: 'Invalid subscription plan' });
  }
  if (rawCycle !== '1M' && rawCycle !== '12M') {
    return res.status(400).json({ error: 'Invalid billing cycle' });
  }
  const planId = rawPlan as QrisInvoiceRecord['planId'];
  const billingCycle = rawCycle as QrisInvoiceRecord['billingCycle'];
  const promoApplied =
    planId === 'BASIC' && billingCycle === '1M' && (await isBasicPromoEligible(caller));
  // Hak diskon 80% Mira Challenge: Advanced 1M jadi Rp118.000 sekali pakai,
  // dikonsumsi saat invoice lunas (bukan saat dibuat).
  const challengeDiscountApplied =
    planId === 'ADVANCED' && billingCycle === '1M' &&
    Boolean(challengeDiscountAvailable(caller.uid));
  const baseAmountIdr = promoApplied
    ? BASIC_PROMO_PRICE_IDR
    : challengeDiscountApplied
      ? CHALLENGE_DISCOUNT_PRICE_IDR
      : PLAN_BILLING_PRICING[planId][billingCycle];
  if (baseAmountIdr <= 0) {
    return res.status(400).json({ error: 'Selected plan does not require payment' });
  }

  // Jalur payment hub MiraPay.
  if (paymentHubConfig()) {
    qrisInvoiceStore.expireStale();
    const subStateHub = await fetchCallerSubscription(caller).catch(() => null);
    const plannedActiveUntilMsHub =
      subStateHub &&
      subStateHub.planId === planId &&
      subStateHub.status === 'ACTIVE' &&
      subStateHub.expiresAtMs &&
      subStateHub.expiresAtMs > Date.now()
        ? computeActiveUntilMs(billingCycle, subStateHub.expiresAtMs)
        : undefined;
    const nowMsHub = Date.now();
    const uidTagHub = computeUidTag(caller.uid);
    const externalIdHub = `MIRA-${uidTagHub}-${planId}-${billingCycle}-${nowMsHub.toString(36).toUpperCase()}`;
    let hubInvoice: HubInvoiceResponse;
    try {
      hubInvoice = await hubFetch('/v1/invoices', {
        method: 'POST',
        body: {
          external_id: externalIdHub,
          amount: baseAmountIdr,
          description: `Langganan MiraTrade ${planId} ${billingCycle}`,
          callback_url: hubCallbackUrl(),
          expires_in_minutes: Math.round(QRIS_INVOICE_TTL_MS / 60_000),
        },
      });
    } catch (hubError) {
      return res.status(502).json({
        error: 'PAYMENT_HUB_ERROR',
        message: `Payment hub tidak bisa membuat invoice QRIS: ${(hubError as Error).message}`,
      });
    }
    if (!hubInvoice.qris_payload) {
      return res.status(502).json({
        error: 'PAYMENT_HUB_ERROR',
        message: 'Payment hub tidak mengembalikan payload QRIS.',
      });
    }
    const hubRecord: QrisInvoiceRecord = {
      transactionId: newQrisTransactionId(),
      externalId: externalIdHub,
      uid: caller.uid,
      uidTag: uidTagHub,
      userEmail: caller.email,
      planId,
      billingCycle,
      baseAmountIdr,
      uniqueCode: hubInvoice.unique_code,
      amountIdr: hubInvoice.amount_payable,
      status: 'PENDING',
      qrisPayload: hubInvoice.qris_payload,
      hubInvoiceId: hubInvoice.invoice_id,
       ...(promoApplied ? { promoApplied: true } : {}),
      ...(challengeDiscountApplied ? { challengeDiscountApplied: true } : {}),
      createdAtMs: nowMsHub,
      expiresAtMs: nowMsHub + QRIS_INVOICE_TTL_MS,
      ...(plannedActiveUntilMsHub ? { activeUntilMs: plannedActiveUntilMsHub } : {}),
    };
    qrisInvoiceStore.create(hubRecord);
    return res.status(201).json(qrisInvoiceResponse(hubRecord, await qrisQrSvg(hubRecord.qrisPayload)));
  }

  const cfg = readGopayQrisConfig();
  if (!cfg.configured || !gopayMerchantClient.hasSession()) {
    return res.status(503).json({
      error: 'QRIS_NOT_CONFIGURED',
      message:
        'Pembayaran QRIS belum aktif. Admin perlu memasang env GOPAY_QRIS_STATIC dan GOPAY_MERCHANT_ID di Railway serta login sesi GoPay Merchant dari halaman admin.',
      missing: cfg.missing,
      gopayMerchantSession: gopayMerchantClient.hasSession(),
    });
  }

  qrisInvoiceStore.expireStale();
  const picked = pickUniqueAmount(baseAmountIdr, qrisInvoiceStore.activeAmounts());
  if (!picked) {
    return res.status(503).json({
      error: 'QRIS_AMOUNT_EXHAUSTED',
      message: 'Terlalu banyak invoice menunggu. Coba lagi beberapa menit.',
    });
  }
  const qrisPayload = buildDynamicQris(cfg.qrisStatic, picked.amountIdr);
  if (!qrisPayload) {
    return res.status(503).json({
      error: 'QRIS_STATIC_INVALID',
      message: 'QRIS statis merchant di server tidak valid. Admin perlu memeriksanya.',
    });
  }

  // Perpanjangan paket yang sama menumpuk dari tanggal habis berjalan.
  const subState = await fetchCallerSubscription(caller).catch(() => null);
  const plannedActiveUntilMs =
    subState &&
    subState.planId === planId &&
    subState.status === 'ACTIVE' &&
    subState.expiresAtMs &&
    subState.expiresAtMs > Date.now()
      ? computeActiveUntilMs(billingCycle, subState.expiresAtMs)
      : undefined;

  const nowMs = Date.now();
  const uidTag = computeUidTag(caller.uid);
  const invoice: QrisInvoiceRecord = {
    transactionId: newQrisTransactionId(),
    externalId: `MIRA-${uidTag}-${planId}-${billingCycle}-${nowMs.toString(36).toUpperCase()}`,
    uid: caller.uid,
    uidTag,
    userEmail: caller.email,
    planId,
    billingCycle,
    baseAmountIdr,
    uniqueCode: picked.uniqueCode,
    amountIdr: picked.amountIdr,
    status: 'PENDING',
    qrisPayload,
     ...(promoApplied ? { promoApplied: true } : {}),
      ...(challengeDiscountApplied ? { challengeDiscountApplied: true } : {}),
    createdAtMs: nowMs,
    expiresAtMs: nowMs + QRIS_INVOICE_TTL_MS,
    ...(plannedActiveUntilMs ? { activeUntilMs: plannedActiveUntilMs } : {}),
  };
  qrisInvoiceStore.create(invoice);
  return res.status(201).json(qrisInvoiceResponse(invoice, await qrisQrSvg(qrisPayload)));
});

app.get('/api/billing/qris/status/:transactionId', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ error: 'Authentication required' });
  const transactionId = String(req.params.transactionId || '').trim();
  let inv = qrisInvoiceStore.get(transactionId);
  if (!inv) return res.status(404).json({ error: 'Invoice tidak ditemukan' });
  if (inv.uid !== caller.uid && !caller.isAdmin) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (inv.status === 'PENDING') {
    if (inv.hubInvoiceId) {
      await pollHubInvoices().catch(() => undefined);
    } else {
      await pollGopayMerchantMutations().catch(() => undefined);
    }
    qrisInvoiceStore.expireStale();
    inv = qrisInvoiceStore.get(transactionId) || inv;
  }
  applyAutopilotTopupInvoice(inv);
  const qrSvg = inv.status === 'PENDING' ? await qrisQrSvg(inv.qrisPayload) : '';
  return res.json(qrisInvoiceResponse(inv, qrSvg));
});

app.post('/api/billing/qris/cancel/:transactionId', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ error: 'Authentication required' });
  const inv = qrisInvoiceStore.get(String(req.params.transactionId || '').trim());
  if (!inv) return res.status(404).json({ error: 'Invoice tidak ditemukan' });
  if (inv.uid !== caller.uid && !caller.isAdmin) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const updated = qrisInvoiceStore.markFailed(inv.transactionId) || inv;
  return res.json(qrisInvoiceResponse(updated));
});


// ---------------------------------------------------------------------------
// Pembayaran langganan USDT pasar luar negeri (keputusan pengguna
// 2 Jan 2027 malam: Basic $19, Advanced $39, Pro $69, tahunan bayar
// 10 bulan). Pola sama dengan QRIS: invoice nominal unik (harga +
// kode/100000 USDT), backend memantau blockchain (BEP20 via RPC publik
// BSC eth_getLogs >= 3 konfirmasi, TRC20 via TronGrid only_confirmed),
// status PAID mengaktifkan langganan lewat jalur yang sama dengan QRIS.
// USDT ERC20 yang nyasar ditandai review manual, tidak melunaskan.
// Alamat penerima wallet khusus MiraTrade; env USDT_BEP20_ADDRESS /
// USDT_TRC20_ADDRESS menang atas settings panel admin. Tanpa API key
// berbayar; TRONGRID_API_KEY opsional menaikkan rate limit TronGrid.
// ---------------------------------------------------------------------------

const usdtInvoiceStore = new UsdtInvoiceStore(demoDataDir);

/** Kredit Top Up Autopilot dari invoice USDT lunas, tepat sekali per
 *  invoice (idempoten polling/status/admin; tx hash juga anti-dobel di
 *  store USDT). Jalur kredit sama dengan top up QRIS. */
function applyAutopilotTopupUsdtInvoice(inv: UsdtInvoiceRecord | null): boolean {
  if (!inv || inv.kind !== 'autopilot_topup' || inv.status !== 'PAID') return false;
  const record = autopilotStore.get(inv.uid);
  const credited = creditAutopilotTopup(record, {
    invoiceId: inv.transactionId,
    decisions: inv.topupDecisions || 0,
    amountIdr: 0,
    amountUsd: inv.baseAmountUsd,
    paymentMethod: inv.paidVia === 'ADMIN_MANUAL' ? 'ADMIN_MANUAL'
      : inv.network === 'BEP20' ? 'USDT_BEP20' : 'USDT_TRC20',
    paidAtMs: inv.paidAtMs || Date.now(),
  });
  if (credited) {
    autopilotAudit(record, 'topup_kuota',
      `Top Up Mira Autopilot via USDT ${inv.network} lunas: +${inv.topupDecisions} keputusan Astra (saldo top-up ${record.topupBalance}). Kuota top-up tidak kedaluwarsa, dipakai sesudah kuota termasuk habis.`);
    autopilotStore.save(record);
    console.log(`[autopilot-topup-usdt] uid=${inv.uid.slice(0, 6)}… +${inv.topupDecisions} keputusan saldo=${record.topupBalance}`);
  }
  return credited;
}
let usdtPollInFlight: Promise<void> | null = null;
let usdtLastPollStartedMs = 0;
let usdtNextPollAfterMs = 0;
let usdtPollFailures = 0;
let usdtLastPollError = '';
let usdtLastPollAtMs = 0;

function usdtInvoiceResponse(inv: UsdtInvoiceRecord, qrSvg = '') {
  return {
    transactionId: inv.transactionId,
    externalId: inv.externalId,
    planId: inv.planId,
    billingCycle: inv.billingCycle,
    kind: inv.kind,
    topupDecisions: inv.topupDecisions ?? null,
    network: inv.network,
    baseAmountUsd: inv.baseAmountUsd,
    uniqueCode: inv.uniqueCode,
    amountUsdt: inv.amountUsdt,
    address: inv.address,
    status: inv.status,
    paid: inv.status === 'PAID',
    qrSvg,
    createdAtMs: inv.createdAtMs,
    expiresAtMs: inv.expiresAtMs,
    paidAtMs: inv.paidAtMs ?? null,
    activeUntilMs: inv.activeUntilMs ?? null,
    txHash: inv.txHash ?? null,
    explorerUrl: inv.txHash ? usdtExplorerTxUrl(inv.network, inv.txHash) : null,
    paidVia: inv.paidVia ?? null,
    reviewReason: inv.reviewReason ?? null,
  };
}

async function usdtQrSvg(address: string): Promise<string> {
  try {
    return await QRCode.toString(address, { type: 'svg', margin: 1, width: 280 });
  } catch {
    return '';
  }
}

function usdtActiveUntilFor(inv: UsdtInvoiceRecord, paidAtMs: number): number | null {
  if (inv.kind === 'test' || inv.kind === 'autopilot_topup') return null;
  return inv.activeUntilMs || computeActiveUntilMs(inv.billingCycle, paidAtMs);
}

const BSC_RPC_ENDPOINTS = (
  process.env.USDT_BSC_RPC_URLS ||
  'https://rpc-bsc.48.club,https://1rpc.io/bnb,https://bsc-dataseed.binance.org'
).split(',').map((s) => s.trim()).filter(Boolean);

async function evmRpcCall(
  endpoints: string[],
  method: string,
  params: unknown[]
): Promise<unknown> {
  let lastError: Error | null = null;
  for (const endpoint of endpoints) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        signal: AbortSignal.timeout(12_000),
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ jsonrpc: '2.0', id: 1, method, params }),
      });
      if (!res.ok) throw new Error(`RPC HTTP ${res.status}`);
      const data = (await res.json()) as { result?: unknown; error?: { message?: string } };
      if (data.error) throw new Error(data.error.message || 'RPC error');
      return data.result;
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }
  throw lastError || new Error('RPC tidak tersedia');
}

/**
 * Pindai Transfer USDT ke alamat penerima pada satu rantai EVM sejak
 * kursor terakhir, hanya blok >= 3 konfirmasi. Kursor maju sesudah
 * pindai berhasil; rentang dibatasi per poll agar RPC publik sopan.
 */
async function scanEvmUsdtTransfers(
  chain: 'BEP20' | 'ERC20',
  receiveAddress: string
): Promise<UsdtTransfer[]> {
  const endpoints = BSC_RPC_ENDPOINTS;
  const contract = chain === 'BEP20' ? USDT_BEP20_CONTRACT : USDT_ERC20_CONTRACT;
  const headHex = (await evmRpcCall(endpoints, 'eth_blockNumber', [])) as string;
  const head = Number(BigInt(headHex));
  const safeHead = head - 3;
  if (safeHead <= 0) return [];
  let cursor = usdtInvoiceStore.evmCursors[chain];
  // RPC publik BSC hanya melayani getLogs rentang kecil (48.club:
  // 250 blok terakhir). Polling 25 detik menjaga kursor tetap segar;
  // celah downtime panjang ditutup review/approve manual admin.
  const maxLookback = 200;
  if (!cursor || cursor < safeHead - maxLookback) cursor = safeHead - maxLookback;
  if (cursor >= safeHead) {
    usdtInvoiceStore.evmCursors[chain] = safeHead;
    return [];
  }
  const transfers: UsdtTransfer[] = [];
  const chunkSize = 200;
  let from = cursor + 1;
  let chunks = 0;
  while (from <= safeHead && chunks < 2) {
    const to = Math.min(safeHead, from + chunkSize - 1);
    const logs = await evmRpcCall(endpoints, 'eth_getLogs', [
      {
        address: contract,
        fromBlock: `0x${from.toString(16)}`,
        toBlock: `0x${to.toString(16)}`,
        topics: [TRANSFER_TOPIC, null, addressToTopic(receiveAddress)],
      },
    ]);
    // Waktu blok hanya diambil untuk log yang benar-benar cocok.
    const preliminary = parseEvmTransferLogs(logs, chain, contract, receiveAddress, () => 0);
    const blockTimes = new Map<number, number>();
    for (const transfer of preliminary) {
      const blockNumber = transfer.blockNumber || 0;
      if (!blockTimes.has(blockNumber)) {
        const block = (await evmRpcCall(endpoints, 'eth_getBlockByNumber', [
          `0x${blockNumber.toString(16)}`,
          false,
        ])) as { timestamp?: string } | null;
        blockTimes.set(
          blockNumber,
          block?.timestamp ? Number(BigInt(block.timestamp)) * 1000 : Date.now()
        );
      }
      transfer.timeMs = blockTimes.get(blockNumber) || Date.now();
      transfers.push(transfer);
    }
    usdtInvoiceStore.evmCursors[chain] = to;
    from = to + 1;
    chunks += 1;
  }
  usdtInvoiceStore.saveCursors();
  return transfers;
}

async function fetchTronUsdtTransfers(
  receiveAddress: string,
  sinceMs: number
): Promise<UsdtTransfer[]> {
  const params = new URLSearchParams({
    only_confirmed: 'true',
    only_to: 'true',
    contract_address: USDT_TRC20_CONTRACT,
    min_timestamp: String(Math.max(0, sinceMs)),
    limit: '100',
    order_by: 'block_timestamp,asc',
  });
  const apiKey = String(process.env.TRONGRID_API_KEY || '').trim();
  const res = await fetch(
    `https://api.trongrid.io/v1/accounts/${encodeURIComponent(receiveAddress)}/transactions/trc20?${params}`,
    {
      signal: AbortSignal.timeout(12_000),
      headers: {
        Accept: 'application/json',
        ...(apiKey ? { 'TRON-PRO-API-KEY': apiKey } : {}),
      },
    }
  );
  if (!res.ok) throw new Error(`TronGrid HTTP ${res.status}`);
  return parseTronGridTransfers(await res.json(), receiveAddress);
}

/**
 * Polling blockchain backend: jalan sendiri tiap 25 detik selama ada
 * invoice yang dipantau, tidak bergantung tab pengguna. Gagal RPC ->
 * backoff bertahap maks 5 menit, tidak spam endpoint publik.
 */
async function fetchErc20UsdtTransfers(receiveAddress: string): Promise<UsdtTransfer[]> {
  const params = new URLSearchParams({
    module: 'account',
    action: 'tokentx',
    contractaddress: USDT_ERC20_CONTRACT,
    address: receiveAddress,
    sort: 'desc',
  });
  const res = await fetch(
    `https://api.routescan.io/v2/network/mainnet/evm/1/etherscan/api?${params}`,
    { signal: AbortSignal.timeout(12_000), headers: { Accept: 'application/json' } }
  );
  if (!res.ok) throw new Error(`Routescan HTTP ${res.status}`);
  return parseRoutescanTransfers(await res.json(), receiveAddress);
}

async function pollUsdtPayments(force = false): Promise<void> {
  const now = Date.now();
  usdtInvoiceStore.expireStale(now);
  const watching = usdtInvoiceStore.watchInvoices(now);
  if (watching.length === 0) return;
  if (usdtPollInFlight) return usdtPollInFlight;
  if (!force && (now - usdtLastPollStartedMs < 20_000 || now < usdtNextPollAfterMs)) return;
  usdtLastPollStartedMs = now;
  usdtPollInFlight = (async () => {
    const addresses = usdtInvoiceStore.receiveAddresses();
    const sinceMs =
      Math.min(...watching.map((inv) => inv.createdAtMs)) - USDT_MATCH_EARLY_MS;
    const batches = await Promise.allSettled([
      scanEvmUsdtTransfers('BEP20', addresses.bep20),
      fetchTronUsdtTransfers(addresses.trc20, sinceMs),
      fetchErc20UsdtTransfers(addresses.bep20),
    ]);
    const errors: string[] = [];
    for (const batch of batches) {
      if (batch.status === 'rejected') {
        errors.push(batch.reason instanceof Error ? batch.reason.message : String(batch.reason));
        continue;
      }
      for (const transfer of batch.value) {
        const applied = usdtInvoiceStore.applyTransfer(transfer, usdtActiveUntilFor);
        if (applied) applyAutopilotTopupUsdtInvoice(applied);
      }
    }
    usdtLastPollAtMs = Date.now();
    if (errors.length === batches.length) {
      usdtPollFailures += 1;
      usdtLastPollError = errors.join('; ').slice(0, 300);
      usdtNextPollAfterMs =
        Date.now() + Math.min(300_000, 25_000 * 2 ** Math.min(usdtPollFailures, 4));
    } else {
      usdtPollFailures = 0;
      usdtLastPollError = errors.join('; ').slice(0, 300);
      usdtNextPollAfterMs = 0;
    }
    usdtInvoiceStore.expireStale();
  })().finally(() => {
    usdtPollInFlight = null;
  });
  return usdtPollInFlight;
}

const usdtPollTimer = setInterval(() => {
  void pollUsdtPayments().catch(() => undefined);
}, 25_000);
usdtPollTimer.unref?.();

app.get('/api/billing/usdt/config', (_req, res) => {
  const addresses = usdtInvoiceStore.receiveAddresses();
  res.json({
    configured: true,
    pricingUsd: USDT_PLAN_PRICING_USD,
    topupPackages: AUTOPILOT_TOPUP_PACKAGES,
    networks: [
      { id: 'BEP20', label: 'BNB Smart Chain (BEP20)', address: addresses.bep20 },
      { id: 'TRC20', label: 'Tron (TRC20)', address: addresses.trc20 },
    ],
    invoiceTtlMinutes: Math.round(USDT_INVOICE_TTL_MS / 60_000),
  });
});

app.post('/api/billing/usdt/checkout', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'AUTH_REQUIRED', message: AUTH_REQUIRED_MESSAGE });
  }
  const rawPlan = String(req.body?.planId || '').toUpperCase();
  const rawCycle = String(req.body?.billingCycle || '').toUpperCase();
  const rawNetwork = String(req.body?.network || '').toUpperCase();
  if (rawPlan !== 'BASIC' && rawPlan !== 'ADVANCED' && rawPlan !== 'PRO') {
    return res.status(400).json({ error: 'Invalid subscription plan' });
  }
  if (rawCycle !== '1M' && rawCycle !== '12M') {
    return res.status(400).json({ error: 'Invalid billing cycle' });
  }
  if (rawNetwork !== 'BEP20' && rawNetwork !== 'TRC20') {
    return res.status(400).json({ error: 'Invalid network. Choose BEP20 or TRC20.' });
  }
  const planId = rawPlan as UsdtInvoiceRecord['planId'];
  const billingCycle = rawCycle as UsdtInvoiceRecord['billingCycle'];
  const network = rawNetwork as UsdtNetwork;
  const baseAmountUsd = USDT_PLAN_PRICING_USD[planId][billingCycle];
  usdtInvoiceStore.expireStale();
  const picked = pickUsdtUniqueCode(
    baseAmountUsd,
    usdtInvoiceStore.activeAmountTexts(network)
  );
  if (!picked) {
    return res.status(503).json({
      error: 'USDT_AMOUNT_EXHAUSTED',
      message: 'Too many pending invoices. Please try again in a few minutes.',
    });
  }
  // Perpanjangan paket yang sama menumpuk dari tanggal habis berjalan,
  // sama seperti checkout QRIS.
  const subState = await fetchCallerSubscription(caller).catch(() => null);
  const plannedActiveUntilMs =
    subState &&
    subState.planId === planId &&
    subState.status === 'ACTIVE' &&
    subState.expiresAtMs &&
    subState.expiresAtMs > Date.now()
      ? computeActiveUntilMs(billingCycle, subState.expiresAtMs)
      : undefined;
  const addresses = usdtInvoiceStore.receiveAddresses();
  const nowMs = Date.now();
  const uidTag = computeUidTag(caller.uid);
  const invoice: UsdtInvoiceRecord = {
    transactionId: newUsdtTransactionId(),
    externalId: `MIRA-${uidTag}-${planId}-${billingCycle}-USDT-${nowMs.toString(36).toUpperCase()}`,
    uid: caller.uid,
    uidTag,
    userEmail: caller.email,
    planId,
    billingCycle,
    kind: 'subscription',
    network,
    baseAmountUsd,
    uniqueCode: picked.uniqueCode,
    amountUsdt: picked.amountUsdt,
    amountBaseUnits: usdtAmountBaseUnits(picked.amountUsdt, network).toString(),
    address: network === 'BEP20' ? addresses.bep20 : addresses.trc20,
    status: 'PENDING',
    createdAtMs: nowMs,
    expiresAtMs: nowMs + USDT_INVOICE_TTL_MS,
    ...(plannedActiveUntilMs ? { activeUntilMs: plannedActiveUntilMs } : {}),
  };
  usdtInvoiceStore.create(invoice);
  return res.status(201).json(usdtInvoiceResponse(invoice, await usdtQrSvg(invoice.address)));
});

app.get('/api/billing/usdt/invoices', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ error: 'Authentication required' });
  usdtInvoiceStore.expireStale();
  return res.json({
    invoices: usdtInvoiceStore.listForUid(caller.uid).map((inv) => usdtInvoiceResponse(inv)),
  });
});

app.get('/api/billing/usdt/status/:transactionId', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ error: 'Authentication required' });
  const transactionId = String(req.params.transactionId || '').trim();
  let inv = usdtInvoiceStore.get(transactionId);
  if (!inv) return res.status(404).json({ error: 'Invoice not found' });
  if (inv.uid !== caller.uid && !caller.isAdmin) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  if (inv.status === 'PENDING' || inv.status === 'EXPIRED') {
    await pollUsdtPayments().catch(() => undefined);
    usdtInvoiceStore.expireStale();
    inv = usdtInvoiceStore.get(transactionId) || inv;
  }
  applyAutopilotTopupUsdtInvoice(inv);
  const qrSvg = inv.status === 'PENDING' ? await usdtQrSvg(inv.address) : '';
  return res.json(usdtInvoiceResponse(inv, qrSvg));
});

app.post('/api/billing/usdt/cancel/:transactionId', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ error: 'Authentication required' });
  const inv = usdtInvoiceStore.get(String(req.params.transactionId || '').trim());
  if (!inv) return res.status(404).json({ error: 'Invoice not found' });
  if (inv.uid !== caller.uid && !caller.isAdmin) {
    return res.status(403).json({ error: 'Forbidden' });
  }
  const updated = usdtInvoiceStore.markFailed(inv.transactionId) || inv;
  return res.json(usdtInvoiceResponse(updated));
});

// --- Admin USDT: daftar invoice, review manual, invoice tes, alamat ---
app.get('/api/admin/billing/usdt/invoices', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  usdtInvoiceStore.expireStale();
  const addresses = usdtInvoiceStore.receiveAddresses();
  return res.json({
    addresses,
    pricingUsd: USDT_PLAN_PRICING_USD,
    lastPollAtMs: usdtLastPollAtMs || null,
    lastPollError: usdtLastPollError,
    invoices: usdtInvoiceStore.list(100).map((inv) => ({
      ...usdtInvoiceResponse(inv),
      userEmail: inv.userEmail,
      reviewTxHash: inv.reviewTxHash ?? null,
      reviewAmountUsdt: inv.reviewAmountUsdt ?? null,
      reviewNetwork: inv.reviewNetwork ?? null,
      reviewExplorerUrl: inv.reviewTxHash
        ? usdtExplorerTxUrl(
            (inv.reviewNetwork as UsdtNetwork | 'ERC20') || inv.network,
            inv.reviewTxHash
          )
        : null,
      adminNote: inv.adminNote ?? '',
      reviewedByEmail: inv.reviewedByEmail ?? '',
    })),
    reviewTransfers: usdtInvoiceStore.reviewTransferList(50).map((r) => ({
      ...r,
      explorerUrl: usdtExplorerTxUrl(r.network, r.txHash),
    })),
  });
});

app.post('/api/admin/billing/usdt/invoices/:transactionId/approve', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  const inv = usdtInvoiceStore.get(String(req.params.transactionId || '').trim());
  if (!inv) return res.status(404).json({ error: 'Invoice tidak ditemukan' });
  if (inv.status === 'PAID') {
    applyAutopilotTopupUsdtInvoice(inv);
    return res.json({ ...usdtInvoiceResponse(inv), alreadyPaid: true });
  }
  const note = String(req.body?.note || '').trim();
  if (!note) {
    return res.status(400).json({ error: 'Catatan wajib diisi untuk persetujuan manual.' });
  }
  const activeUntilMs = usdtActiveUntilFor(inv, Date.now());
  const updated = usdtInvoiceStore.approveByAdmin(
    inv.transactionId,
    caller.email,
    note,
    activeUntilMs
  );
  if (!updated) return res.status(409).json({ error: 'Invoice sudah tidak bisa disetujui.' });
  applyAutopilotTopupUsdtInvoice(updated);
  return res.json(usdtInvoiceResponse(updated));
});

app.post('/api/admin/billing/usdt/test-invoice', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  const rawNetwork = String(req.body?.network || '').toUpperCase();
  if (rawNetwork !== 'BEP20' && rawNetwork !== 'TRC20') {
    return res.status(400).json({ error: 'Jaringan harus BEP20 atau TRC20.' });
  }
  const network = rawNetwork as UsdtNetwork;
  usdtInvoiceStore.expireStale();
  const picked = pickUsdtUniqueCode(
    USDT_TEST_BASE_USD,
    usdtInvoiceStore.activeAmountTexts(network)
  );
  if (!picked) return res.status(503).json({ error: 'Nominal unik habis, coba lagi.' });
  const addresses = usdtInvoiceStore.receiveAddresses();
  const nowMs = Date.now();
  const invoice: UsdtInvoiceRecord = {
    transactionId: newUsdtTransactionId(),
    externalId: `MIRA-TEST-USDT-${network}-${nowMs.toString(36).toUpperCase()}`,
    uid: caller.uid,
    uidTag: computeUidTag(caller.uid),
    userEmail: caller.email,
    planId: 'ADVANCED',
    billingCycle: '1M',
    kind: 'test',
    network,
    baseAmountUsd: USDT_TEST_BASE_USD,
    uniqueCode: picked.uniqueCode,
    amountUsdt: picked.amountUsdt,
    amountBaseUnits: usdtAmountBaseUnits(picked.amountUsdt, network).toString(),
    address: network === 'BEP20' ? addresses.bep20 : addresses.trc20,
    status: 'PENDING',
    createdAtMs: nowMs,
    expiresAtMs: nowMs + USDT_INVOICE_TTL_MS,
  };
  usdtInvoiceStore.create(invoice);
  return res.status(201).json(usdtInvoiceResponse(invoice, await usdtQrSvg(invoice.address)));
});

app.post('/api/admin/billing/usdt/addresses', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  const bep20 = String(req.body?.bep20 || '').trim();
  const trc20 = String(req.body?.trc20 || '').trim();
  if (!isValidBep20Address(bep20)) {
    return res.status(400).json({ error: 'Alamat BEP20 tidak valid (harus 0x + 40 hex).' });
  }
  if (!isValidTrc20Address(trc20)) {
    return res.status(400).json({ error: 'Alamat TRC20 tidak valid (harus diawali T, 34 karakter).' });
  }
  const result = usdtInvoiceStore.setAddresses(bep20, trc20);
  if (!result.ok) return res.status(400).json({ error: result.error });
  return res.json({ ok: true, addresses: usdtInvoiceStore.receiveAddresses() });
});

// --- Top Up Mira Autopilot: paket keputusan Astra via QRIS GoPay
// existing (hub MiraPay atau GoPay Merchant lokal, jalur yang sama
// dengan langganan). Pro aktif dan Advanced trial berjalan (termasuk
// trial berakhir karena kuota habis tetapi masa 7 hari belum lewat)
// boleh top-up; Basic diarahkan Advanced/Pro. Kuota top-up terpisah,
// tidak kedaluwarsa akhir bulan, dikreditkan tepat sekali sesudah
// pembayaran terverifikasi (webhook payment.paid/polling mutasi).
async function autopilotTopupEligibility(caller: VerifiedFirebaseUser) {
  const sub = await fetchCallerSubscription(caller);
  const record = autopilotStore.get(caller.uid);
  record.planId = sub.planId;
  record.planExpiresAtMs = sub.expiresAtMs;
  const access = autopilotAccess(record, sub.planId, sub.status === 'EXPIRED');
  const trial = sanitizeAutopilotTrial(record.trial);
  const trialReviveable = Boolean(
    sub.planId === 'ADVANCED' && sub.status !== 'EXPIRED' && trial &&
    Date.now() < trial.expiresAtMs &&
    (!trial.endedAtMs || trial.endReason === 'quota_exhausted')
  );
  return { sub, record, access, eligible: access.kind === 'pro' || trialReviveable };
}

app.get('/api/autopilot/topup', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'Login diperlukan.' });
  const { sub, record, access, eligible } = await autopilotTopupEligibility(caller);
  // Invoice top-up lunas yang belum terkredit (mis. webhook masuk
  // saat server restart) dikreditkan idempoten di sini juga.
  for (const inv of qrisInvoiceStore.list(200)) {
    if (inv.uid === caller.uid) applyAutopilotTopupInvoice(inv);
  }
  for (const inv of usdtInvoiceStore.listForUid(caller.uid, 50)) {
    applyAutopilotTopupUsdtInvoice(inv);
  }
  const pendingUsdt = usdtInvoiceStore.listForUid(caller.uid, 50)
    .find((inv) => inv.kind === 'autopilot_topup' && inv.status === 'PENDING') || null;
  const pending = qrisInvoiceStore.pendingInvoices()
    .find((inv) => inv.uid === caller.uid && inv.kind === 'autopilot_topup') || null;
  return res.json({
    ok: true,
    eligible,
    planId: sub.planId,
    accessKind: access.kind,
    packages: AUTOPILOT_TOPUP_PACKAGES,
    topupBalance: Math.max(0, Math.floor(Number(record.topupBalance) || 0)),
    includedQuotaRemaining: access.includedRemaining,
    quotaRemaining: access.quotaRemaining,
    history: [...(record.topupHistory || [])].reverse().slice(0, 20),
    pendingInvoice: pending ? qrisInvoiceResponse(pending, await qrisQrSvg(pending.qrisPayload)) : null,
    pendingUsdtInvoice: pendingUsdt ? usdtInvoiceResponse(pendingUsdt, await usdtQrSvg(pendingUsdt.address)) : null,
    note: 'Kuota top-up tidak kedaluwarsa akhir bulan dan dipakai sesudah kuota termasuk habis. Hanya keputusan Astra berhasil yang memotong kuota.',
  });
});

app.post('/api/autopilot/topup/checkout', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'AUTH_REQUIRED', message: AUTH_REQUIRED_MESSAGE });
  const pack = autopilotTopupPackage(req.body?.decisions);
  if (!pack) {
    return res.status(400).json({ ok: false, error: 'Paket top-up tidak dikenal. Pilihan: 30 keputusan Rp79.000, 60 keputusan Rp149.000, 120 keputusan Rp249.000.' });
  }
  const { sub, eligible } = await autopilotTopupEligibility(caller);
  if (!eligible) {
    return res.status(403).json({
      ok: false, code: 'TOPUP_NOT_ELIGIBLE',
      error: sub.planId === 'ADVANCED'
        ? 'Top Up Mira Autopilot untuk paket Pro aktif atau trial Advanced yang sedang berjalan. Klaim dulu uji coba Advanced, atau lanjutkan ke Pro.'
        : 'Top Up Mira Autopilot untuk paket Pro aktif atau trial Advanced. Upgrade ke Advanced untuk klaim uji coba, atau langsung Pro.',
    });
  }
  const baseAmountIdr = pack.priceIdr;
  const planId = (sub.planId === 'PRO' ? 'PRO' : 'ADVANCED') as QrisInvoiceRecord['planId'];
  const nowMs = Date.now();
  const uidTag = computeUidTag(caller.uid);
  const externalId = `MIRA-${uidTag}-TOPUP${pack.decisions}-${nowMs.toString(36).toUpperCase()}`;
  qrisInvoiceStore.expireStale();
  if (paymentHubConfig()) {
    let hubInvoice: HubInvoiceResponse;
    try {
      hubInvoice = await hubFetch('/v1/invoices', {
        method: 'POST',
        body: {
          external_id: externalId,
          amount: baseAmountIdr,
          description: `Top Up Mira Autopilot ${pack.decisions} keputusan Astra`,
          callback_url: hubCallbackUrl(),
          expires_in_minutes: Math.round(QRIS_INVOICE_TTL_MS / 60_000),
        },
      });
    } catch (hubError) {
      return res.status(502).json({ ok: false, error: 'PAYMENT_HUB_ERROR', message: `Payment hub tidak bisa membuat invoice QRIS: ${(hubError as Error).message}` });
    }
    if (!hubInvoice.qris_payload) {
      return res.status(502).json({ ok: false, error: 'PAYMENT_HUB_ERROR', message: 'Payment hub tidak mengembalikan payload QRIS.' });
    }
    const hubRecord: QrisInvoiceRecord = {
      transactionId: newQrisTransactionId(), externalId, uid: caller.uid, uidTag,
      userEmail: caller.email, planId, billingCycle: '1M', baseAmountIdr,
      uniqueCode: hubInvoice.unique_code, amountIdr: hubInvoice.amount_payable,
      status: 'PENDING', qrisPayload: hubInvoice.qris_payload,
      hubInvoiceId: hubInvoice.invoice_id, kind: 'autopilot_topup',
      topupDecisions: pack.decisions,
      createdAtMs: nowMs, expiresAtMs: nowMs + QRIS_INVOICE_TTL_MS,
    };
    qrisInvoiceStore.create(hubRecord);
    return res.status(201).json({ ok: true, ...qrisInvoiceResponse(hubRecord, await qrisQrSvg(hubRecord.qrisPayload)) });
  }
  const cfg = readGopayQrisConfig();
  if (!cfg.configured || !gopayMerchantClient.hasSession()) {
    return res.status(503).json({
      ok: false, error: 'QRIS_NOT_CONFIGURED',
      message: 'Pembayaran QRIS belum aktif. Admin perlu memasang env GOPAY_QRIS_STATIC dan GOPAY_MERCHANT_ID di Railway serta login sesi GoPay Merchant dari halaman admin.',
      missing: cfg.missing, gopayMerchantSession: gopayMerchantClient.hasSession(),
    });
  }
  const picked = pickUniqueAmount(baseAmountIdr, qrisInvoiceStore.activeAmounts());
  if (!picked) {
    return res.status(503).json({ ok: false, error: 'QRIS_AMOUNT_EXHAUSTED', message: 'Terlalu banyak invoice menunggu. Coba lagi beberapa menit.' });
  }
  const qrisPayload = buildDynamicQris(cfg.qrisStatic, picked.amountIdr);
  if (!qrisPayload) {
    return res.status(503).json({ ok: false, error: 'QRIS_STATIC_INVALID', message: 'QRIS statis merchant di server tidak valid. Admin perlu memeriksanya.' });
  }
  const invoice: QrisInvoiceRecord = {
    transactionId: newQrisTransactionId(), externalId, uid: caller.uid, uidTag,
    userEmail: caller.email, planId, billingCycle: '1M', baseAmountIdr,
    uniqueCode: picked.uniqueCode, amountIdr: picked.amountIdr,
    status: 'PENDING', qrisPayload, kind: 'autopilot_topup',
    topupDecisions: pack.decisions,
    createdAtMs: nowMs, expiresAtMs: nowMs + QRIS_INVOICE_TTL_MS,
  };
  qrisInvoiceStore.create(invoice);
  return res.status(201).json({ ok: true, ...qrisInvoiceResponse(invoice, await qrisQrSvg(qrisPayload)) });
});


// Top Up Mira Autopilot via USDT (harga USD dikunci pengguna 2 Jan
// 2027: 30 keputusan $5, 60 $9, 120 $15). Kelayakan sama dengan top up
// QRIS: Pro aktif atau trial Advanced berjalan/kuota habis masa trial
// belum lewat. Invoice nominal unik BEP20/TRC20, deteksi server yang
// sama, lunas mengkreditkan kuota tepat sekali per invoice/tx hash.
app.post('/api/autopilot/topup/checkout-usdt', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) return res.status(401).json({ ok: false, error: 'AUTH_REQUIRED', message: AUTH_REQUIRED_MESSAGE });
  const pack = autopilotTopupPackage(req.body?.decisions);
  if (!pack) {
    return res.status(400).json({ ok: false, error: 'Unknown top-up package. Options: 30 decisions $5, 60 decisions $9, 120 decisions $15.' });
  }
  const rawNetwork = String(req.body?.network || '').toUpperCase();
  if (rawNetwork !== 'BEP20' && rawNetwork !== 'TRC20') {
    return res.status(400).json({ ok: false, error: 'Invalid network. Choose BEP20 or TRC20.' });
  }
  const network = rawNetwork as UsdtNetwork;
  const { sub, eligible } = await autopilotTopupEligibility(caller);
  if (!eligible) {
    return res.status(403).json({
      ok: false, code: 'TOPUP_NOT_ELIGIBLE',
      error: sub.planId === 'ADVANCED'
        ? 'Autopilot top-up is for an active Pro plan or a running Advanced trial. Claim the Advanced trial first, or continue to Pro.'
        : 'Autopilot top-up is for an active Pro plan or an Advanced trial. Upgrade to Advanced to claim the trial, or go straight to Pro.',
    });
  }
  usdtInvoiceStore.expireStale();
  const picked = pickUsdtUniqueCode(pack.priceUsd, usdtInvoiceStore.activeAmountTexts(network));
  if (!picked) {
    return res.status(503).json({ ok: false, error: 'USDT_AMOUNT_EXHAUSTED', message: 'Too many pending invoices. Please try again in a few minutes.' });
  }
  const addresses = usdtInvoiceStore.receiveAddresses();
  const nowMs = Date.now();
  const uidTag = computeUidTag(caller.uid);
  const invoice: UsdtInvoiceRecord = {
    transactionId: newUsdtTransactionId(),
    externalId: `MIRA-${uidTag}-TOPUP${pack.decisions}-USDT-${nowMs.toString(36).toUpperCase()}`,
    uid: caller.uid,
    uidTag,
    userEmail: caller.email,
    planId: sub.planId === 'PRO' ? 'PRO' : 'ADVANCED',
    billingCycle: '1M',
    kind: 'autopilot_topup',
    topupDecisions: pack.decisions,
    network,
    baseAmountUsd: pack.priceUsd,
    uniqueCode: picked.uniqueCode,
    amountUsdt: picked.amountUsdt,
    amountBaseUnits: usdtAmountBaseUnits(picked.amountUsdt, network).toString(),
    address: network === 'BEP20' ? addresses.bep20 : addresses.trc20,
    status: 'PENDING',
    createdAtMs: nowMs,
    expiresAtMs: nowMs + USDT_INVOICE_TTL_MS,
  };
  usdtInvoiceStore.create(invoice);
  return res.status(201).json({ ok: true, ...usdtInvoiceResponse(invoice, await usdtQrSvg(invoice.address)) });
});

// --- Panel admin AI Scanner -> saluran WhatsApp -------------------------
// Prosesor antrean: satu kiriman per jeda detik, gambar+caption satu
// pesan, idempoten per posting. Posting hasil dihitung dari candle
// sesudah scan (high/low sejak scan) lalu mengikuti mode yang sama:
// mode setujui dulu = admin menyetujui caption hasil di panel.
let scannerChannelRunning = false;
async function processScannerChannelQueue(): Promise<void> {
  if (scannerChannelRunning || !demoEngine.isLeader()) return;
  scannerChannelRunning = true;
  try {
    const now = Date.now();
    // 1) Hitung posting hasil yang waktunya tiba.
    for (const post of scannerChannelStore.dueOutcomes(now)) {
      try {
        const { candles } = await buildServerCandles(post.symbol, post.timeframe, 500);
        const since = candles.filter((c) => c.time * 1000 >= post.scanAtMs - 60_000);
        const usable = since.length >= 2 ? since : candles.slice(-2);
        if (!usable.length) throw new Error('Data candle untuk menghitung hasil belum tersedia.');
        const outcome = {
          ...classifyOutcome({
            direction: post.direction,
            support: post.support,
            resistance: post.resistance,
            currentPrice: usable[usable.length - 1].close,
            highSince: Math.max(...usable.map((c) => c.high)),
            lowSince: Math.min(...usable.map((c) => c.low)),
          }),
          checkedAtMs: now,
          currentPrice: usable[usable.length - 1].close,
          highSince: Math.max(...usable.map((c) => c.high)),
          lowSince: Math.min(...usable.map((c) => c.low)),
        };
        post.outcome = outcome;
        post.caption = formatOutcomeCaption(post, outcome);
        post.error = undefined;
        post.status =
          scannerChannelStore.state.settings.mode === 'approval' ? 'pending_approval' : 'queued';
        post.scheduledAtMs = now;
      } catch (err) {
        // Gagal hitung bukan hasil jelek yang disembunyikan: catat sebab,
        // coba lagi tick berikut; lewat 24 jam dari jadwal = gagal jujur.
        post.error = err instanceof Error ? err.message : String(err);
        if (now - post.scheduledAtMs > 24 * 3_600_000) post.status = 'failed';
      }
      scannerChannelStore.save();
    }

    // 2) Kirim satu posting antrean yang jatuh tempo (jeda dihormati).
    const post = scannerChannelStore.nextDue(Date.now());
    if (!post) return;
    if (!channelGateway.configured) {
      // Belum terhubung: posting tetap antre, sebab tampil di panel.
      if (!post.error) {
        post.error = `Gateway WhatsApp admin belum terhubung: env ${channelGateway.missingEnv.join(', ')} belum dipasang di server MiraTrade. Posting menunggu, tidak dikirim ke mana pun.`;
        scannerChannelStore.save();
      }
      return;
    }
    post.status = 'sending';
    post.attempts += 1;
    scannerChannelStore.save();
    let result;
    try {
      const imageDataUrl = scannerSnapshotDataUrl(post.entry, {
        bannerDirection: post.direction,
      });
      result = await channelGateway.sendChannelImage({
        channelId: scannerChannelStore.state.settings.channelId,
        imageDataUrl,
        caption: post.caption,
        idempotencyKey: `scanner-channel-${post.id}`,
        // retry:true ke gateway HANYA pada percobaan ulang sesudah
        // gagal sementara (attempts sudah dinaikkan di atas: 1 =
        // percobaan pertama). Kunci gagal di gateway tidak dikirim
        // ulang tanpa tanda eksplisit ini.
        retry: post.attempts > 1,
      });
    } catch (err) {
      result = {
        ok: false,
        status: 'snapshot_failed',
        error: `Snapshot saluran gagal dibuat: ${err instanceof Error ? err.message : String(err)}`,
        retryable: false,
      };
    }
    if (result.ok) {
      post.status = 'sent';
      post.sentAtMs = Date.now();
      post.messageId = result.messageId;
      post.channelId = scannerChannelStore.state.settings.channelId;
      post.error = undefined;
      scannerChannelStore.state.lastSentAtMs = post.sentAtMs;
      scannerChannelStore.save();
      if (post.kind === 'initial') {
        scannerChannelStore.scheduleOutcome(post, post.sentAtMs);
      }
      console.log(`[scanner-channel] terkirim ${post.kind} ${post.symbol} id=${post.id}`);
    } else if (result.retryable && post.attempts < 3) {
      post.status = 'queued';
      post.scheduledAtMs = Date.now() + 60_000;
      post.error = result.error || result.status;
      scannerChannelStore.save();
    } else {
      post.status = 'failed';
      post.error = result.error || result.status;
      scannerChannelStore.save();
      console.warn(`[scanner-channel] gagal id=${post.id} status=${result.status}`);
    }
  } finally {
    scannerChannelRunning = false;
  }
}
const scannerChannelTimer = setInterval(() => {
  void processScannerChannelQueue();
}, 15_000);
scannerChannelTimer.unref?.();

async function scannerChannelAdminState(extraChannel?: {
  id: string;
  name: string;
  kind: string;
  role: string | null;
  canPost: boolean | null;
}) {
  const gateway = await channelGateway.listChannels();
  // Hasil resolve langsung bisa dipilih walau daftar discovery gateway
  // belum memuatnya pada panggilan ini.
  const channels = extraChannel
    ? [extraChannel, ...gateway.channels.filter((c) => c.id !== extraChannel.id)]
    : gateway.channels;
  return {
    settings: scannerChannelStore.state.settings,
    adminDemoIdentified: Boolean(scannerChannelStore.state.adminUid),
    gatewayConfigured: gateway.configured,
    gatewayMissingEnv: gateway.missingEnv,
    gatewayError: gateway.error || '',
    channels,
    lastScan: scannerChannelStore.state.lastScan,
    posts: scannerChannelStore.state.posts.slice(0, 100).map(publicPost),
  };
}

app.get('/api/admin/scanner-channel', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  return res.json(await scannerChannelAdminState());
});

app.post('/api/admin/scanner-channel/settings', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  const prev = scannerChannelStore.state.settings;
  const next = sanitizeSettings(req.body || {}, prev);
  // Hanya saluran can_post yang bisa dipilih: bila gateway mengenal
  // saluran ini dan memastikan device admin tidak bisa posting di
  // sana, tolak simpan dengan sebab jujur (bukan gagal diam-diam
  // saat kirim). Saluran tersimpan lama yang tidak ada di daftar
  // discovery tidak diblokir di sini.
  if (next.channelId && next.channelId !== prev.channelId && channelGateway.configured) {
    const gateway = await channelGateway.listChannels();
    const found = gateway.channels.find((c) => c.id === next.channelId);
    if (found && found.canPost !== true) {
      return res.status(400).json({
        error: `Saluran "${found.name}" tidak bisa posting${found.role ? ` (peran device admin: ${found.role})` : ' (peran device admin belum diketahui)'}; pilih saluran yang peran admin/pemiliknya terkonfirmasi.`,
      });
    }
  }
  scannerChannelStore.state.settings = {
    ...next,
    updatedAtMs: Date.now(),
    updatedBy: caller.email,
  };
  scannerChannelStore.save();
  return res.json(await scannerChannelAdminState());
});

// Hubungkan saluran dari tautan invite: daftar gateway dibangun dari
// discovery pasif, jadi awalnya bisa kosong; resolve sekali mendaftarkan
// saluran + peran device admin, hasilnya langsung bisa dipilih di panel.
app.post('/api/admin/scanner-channel/channels/resolve', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  const invite = String(req.body?.invite || req.body?.invite_url || '').trim();
  const resolved = await channelGateway.resolveChannel(invite);
  if (!resolved.ok || !resolved.channel) {
    return res
      .status(resolved.configured ? 400 : 503)
      .json({ error: resolved.error || 'Saluran tidak bisa dihubungkan dari tautan itu.' });
  }
  const state = await scannerChannelAdminState(resolved.channel);
  return res.json({ ...state, resolvedChannel: resolved.channel });
});

app.post('/api/admin/scanner-channel/posts/:id/approve', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  const post = scannerChannelStore.approve(String(req.params.id || ''), Date.now());
  if (!post) return res.status(404).json({ error: 'Posting tidak ditemukan atau tidak menunggu persetujuan.' });
  return res.json(await scannerChannelAdminState());
});

app.post('/api/admin/scanner-channel/posts/:id/reject', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  const post = scannerChannelStore.reject(String(req.params.id || ''));
  if (!post) return res.status(404).json({ error: 'Posting tidak ditemukan atau sudah terkirim.' });
  return res.json(await scannerChannelAdminState());
});

app.post('/api/admin/scanner-channel/emergency-stop', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  scannerChannelStore.state.settings = {
    ...scannerChannelStore.state.settings,
    emergencyStop: Boolean(req.body?.on),
    updatedAtMs: Date.now(),
    updatedBy: caller.email,
  };
  scannerChannelStore.save();
  return res.json(await scannerChannelAdminState());
});

// --- Admin: daftar invoice, tanda manual, login OTP GoPay Merchant ---
app.get('/api/admin/billing/qris/invoices', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  qrisInvoiceStore.expireStale();
  const cfg = readGopayQrisConfig();
  return res.json({
    configured: cfg.configured,
    missing: cfg.missing,
    gopayMerchantSession: gopayMerchantClient.hasSession(),
    lastPollAtMs: gopayMerchantClient.lastPollAtMs || null,
    lastPollError: gopayMerchantClient.lastPollError || '',
    invoices: qrisInvoiceStore.list(100).map((inv) => ({
      ...qrisInvoiceResponse(inv),
      userEmail: inv.userEmail,
      mutationId: inv.mutationId ?? null,
      adminNote: inv.adminNote ?? '',
      reviewedByEmail: inv.reviewedByEmail ?? '',
    })),
  });
});

app.post('/api/admin/billing/qris/invoices/:transactionId/mark-paid', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  const inv = qrisInvoiceStore.get(String(req.params.transactionId || '').trim());
  if (!inv) return res.status(404).json({ error: 'Invoice tidak ditemukan' });
  if (inv.status === 'PAID') {
    return res.json({ ...qrisInvoiceResponse(inv), alreadyPaid: true });
  }
  const note = String(req.body?.note || '').trim();
  if (!note) {
    return res.status(400).json({ error: 'Catatan wajib diisi untuk tanda lunas manual.' });
  }
  const activeUntilMs = inv.kind === 'autopilot_topup' ? null
    : inv.activeUntilMs || computeActiveUntilMs(inv.billingCycle, Date.now());
  const updated = qrisInvoiceStore.markPaidByAdmin(
    inv.transactionId,
    caller.email,
    note,
    activeUntilMs
  );
  if (!updated) return res.status(409).json({ error: 'Invoice sudah tidak bisa ditandai lunas.' });
  if (updated.challengeDiscountApplied) consumeChallengeDiscount(updated.uid);
  applyAutopilotTopupInvoice(updated);
  return res.json(qrisInvoiceResponse(updated));
});

app.post('/api/admin/billing/gopay/otp/request', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  const result = await gopayMerchantClient.requestOtp(String(req.body?.phoneNumber || ''), req.body?.channel === 'sms' ? 'sms' : 'whatsapp');
  return res.status(result.ok ? 200 : 502).json(result);
});

app.post('/api/admin/billing/gopay/otp/verify', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  const result = await gopayMerchantClient.verifyOtp(String(req.body?.otp || ''));
  return res.status(result.ok ? 200 : 502).json(result);
});

// Jalur alternatif: admin menempel token sesi dari browser portal resmi.
// Token hanya diterima dari admin terautentikasi, tidak pernah dicatat.
app.post('/api/admin/billing/gopay/session', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller?.isAdmin) return res.status(403).json({ error: 'Admin only' });
  const result = gopayMerchantClient.savePastedSession(
    String(req.body?.accessToken || ''),
    String(req.body?.refreshToken || '')
  );
  if (!result.ok) return res.status(400).json(result);
  const cfg = readGopayQrisConfig();
  let verified = false;
  if (cfg.configured) {
    await gopayMerchantClient.fetchMutations(cfg.merchantId, Date.now() - 24 * 60 * 60 * 1000);
    verified = !gopayMerchantClient.lastPollError;
  }
  return res.json({
    ...result,
    verified,
    message: verified
      ? `${result.message} Mutasi terbaca, token valid.`
      : `${result.message} Token belum terbukti valid: ${gopayMerchantClient.lastPollError || 'konfigurasi QRIS belum lengkap.'}`,
  });
});

// Endpoint: Option 3 Hybrid Exness Referral + $100 Deposit Verification (Partnership API + Firestore Admin Queue)
app.post('/api/exness/verify-referral', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'AUTH_REQUIRED', message: AUTH_REQUIRED_MESSAGE });
  }

  const exnessEmail = String(req.body?.exnessEmail || caller.email || '').trim().toLowerCase();
  const accountLogin = String(req.body?.accountLogin || '').trim().replace(/^#/, '');
  const reqIsAdditional = Boolean(req.body?.isAdditionalAccount);
  const sessionKey = String(req.body?.sessionKey || '').trim();
  const activeSession = sessionKey ? exnessSessions.get(sessionKey) : undefined;

  // Deposit $100 membaca mata uang akun: saldo Cent (USC) dibagi 100,
  // mata uang selain USD tidak diklaim sebagai dolar.
  const liveBalanceUsd = activeSession
    ? (balanceToUsd(
        Math.max(activeSession.lastBalance, activeSession.lastEquity),
        activeSession.method === 'tickerall' ? activeSession.currency : 'USD'
      ) ?? undefined)
    : undefined;
  if (activeSession?.method === 'tickerall' && isCentCurrency(activeSession.currency)) {
    return res.json({
      status: 'REJECTED',
      verificationMethod: 'NONE',
      realTradeAllowed: false,
      isAdmin: caller.isAdmin,
      partnershipConfigured: isExnessPartnershipConfigured(),
      partnershipMatched: false,
      ftdVerified: false,
      balanceVerified: false,
      verifiedBalanceUsd: liveBalanceUsd ?? 0,
      clientUid: '',
      matchedAccounts: [],
      partnerNote: CENT_REJECTED_MESSAGE,
      checkedAtMs: Date.now(),
    });
  }

  if (caller.isAdmin) {
    referralVerifiedCache.set(getReferralCacheKey(caller.uid, accountLogin), {
      uid: caller.uid,
      accountLogin,
      exnessEmail: exnessEmail || caller.email,
      clientUid: caller.uid,
      method: 'ADMIN_MANUAL',
      verifiedBalanceUsd: liveBalanceUsd ?? 0,
      verifiedAtMs: Date.now(),
    });

    return res.json({
      status: 'APPROVED',
      verificationMethod: 'ADMIN_MANUAL',
      realTradeAllowed: true,
      isAdmin: true,
      partnershipConfigured: true,
      partnershipMatched: true,
      ftdVerified: true,
      balanceVerified: true,
      verifiedBalanceUsd: liveBalanceUsd ?? 0,
      clientUid: caller.uid,
      matchedAccounts: accountLogin ? [accountLogin] : [],
      partnerNote:
        'Akses Admin Eksklusif: koneksi MT5 Standard via TickerAll & Trade Real aktif tanpa syarat referral atau minimal deposit $100.',
      reviewedByEmail: caller.email,
      reviewedAtMs: Date.now(),
      checkedAtMs: Date.now(),
    });
  }

  const policy = await resolveAccountVerificationPolicy(caller, accountLogin, reqIsAdditional);

  if (policy.isAdditionalAccount) {
    const perDoc = policy.perAccountDoc;
    if (policy.isManualApprovedAccount && perDoc) {
      referralVerifiedCache.set(getReferralCacheKey(caller.uid, accountLogin), {
        uid: caller.uid,
        accountLogin,
        exnessEmail: exnessEmail || perDoc.exnessEmail,
        clientUid: perDoc.clientUid || '',
        method: 'ADMIN_MANUAL',
        verifiedBalanceUsd: Math.max(liveBalanceUsd ?? 0, perDoc.verifiedBalanceUsd),
        verifiedAtMs: Date.now(),
      });

      return res.json({
        status: 'APPROVED',
        verificationMethod: 'ADMIN_MANUAL',
        realTradeAllowed: true,
        requiresAdminApproval: false,
        isAdmin: false,
        partnershipConfigured: isExnessPartnershipConfigured(),
        partnershipMatched: true,
        ftdVerified: true,
        balanceVerified: true,
        verifiedBalanceUsd: Math.max(liveBalanceUsd ?? 0, perDoc.verifiedBalanceUsd),
        clientUid: perDoc.clientUid || '',
        matchedAccounts: accountLogin ? [accountLogin] : [],
        partnerNote:
          perDoc.partnerNote ||
          `Akun tambahan #${accountLogin} telah diverifikasi & disetujui manual oleh Admin.`,
        reviewedByEmail: perDoc.reviewedByEmail,
        reviewedAtMs: perDoc.reviewedAtMs,
        checkedAtMs: Date.now(),
      });
    }

    const effectiveStatus =
      perDoc?.status === 'REJECTED'
        ? 'REJECTED'
        : perDoc?.status === 'PENDING_ADMIN'
          ? 'PENDING_ADMIN'
          : 'UNVERIFIED';

    return res.json({
      status: effectiveStatus,
      verificationMethod: perDoc?.verificationMethod || 'NONE',
      realTradeAllowed: false,
      requiresAdminApproval: true,
      isAdmin: false,
      partnershipConfigured: isExnessPartnershipConfigured(),
      partnershipMatched: false,
      ftdVerified: false,
      balanceVerified: (liveBalanceUsd ?? 0) >= 100,
      verifiedBalanceUsd: liveBalanceUsd ?? perDoc?.verifiedBalanceUsd ?? 0,
      clientUid: perDoc?.clientUid || '',
      matchedAccounts: [],
      partnerNote:
        effectiveStatus === 'REJECTED' && perDoc?.partnerNote
          ? perDoc.partnerNote
          : 'Akun ke-2 dst wajib diverifikasi & disetujui manual oleh Admin sebelum dapat trading real.',
      reviewedByEmail: perDoc?.reviewedByEmail || '',
      reviewedAtMs: perDoc?.reviewedAtMs || 0,
      checkedAtMs: Date.now(),
    });
  }

  const partnerResult = await verifyExnessPartnerReferral({
    exnessEmail,
    accountLogin,
    liveBalanceUsd,
  });
  const firestoreDoc = policy.primaryDoc;

  if (partnerResult.autoVerified) {
    referralVerifiedCache.set(getReferralCacheKey(caller.uid, accountLogin), {
      uid: caller.uid,
      accountLogin,
      exnessEmail,
      clientUid: partnerResult.clientUid,
      method: 'PARTNERSHIP_API',
      verifiedBalanceUsd: partnerResult.verifiedBalanceUsd,
      verifiedAtMs: Date.now(),
    });

    return res.json({
      status: 'AUTO_VERIFIED',
      verificationMethod: 'PARTNERSHIP_API',
      realTradeAllowed: true,
      isAdmin: caller.isAdmin,
      ...partnerResult,
      checkedAtMs: Date.now(),
    });
  }

  if (firestoreDoc?.status === 'APPROVED') {
    const lockedLogin = /^[1-9][0-9]*$/.test(firestoreDoc.accountLogin)
      ? firestoreDoc.accountLogin
      : accountLogin;
    const rawNote = String(firestoreDoc.partnerNote || '').trim();
    const isStalePendingNote =
      !rawNote ||
      /belum terdeteksi|belum tercatat|menunggu verifikasi|menunggu konfirmasi/i.test(rawNote);
    const cleanApprovedNote = isStalePendingNote
      ? 'Disetujui Admin: Referral Exness & deposit min. $100 terverifikasi.'
      : rawNote;

    referralVerifiedCache.set(getReferralCacheKey(caller.uid, lockedLogin), {
      uid: caller.uid,
      accountLogin: lockedLogin,
      exnessEmail: exnessEmail || firestoreDoc.exnessEmail,
      clientUid: partnerResult.clientUid || firestoreDoc.clientUid,
      method: 'ADMIN_MANUAL',
      verifiedBalanceUsd: Math.max(
        liveBalanceUsd ?? 0,
        firestoreDoc.verifiedBalanceUsd,
        partnerResult.verifiedBalanceUsd
      ),
      verifiedAtMs: Date.now(),
    });

    return res.json({
      status: 'APPROVED',
      verificationMethod: 'ADMIN_MANUAL',
      realTradeAllowed: true,
      isAdmin: caller.isAdmin,
      partnershipConfigured: partnerResult.partnershipConfigured,
      partnershipMatched: partnerResult.partnershipMatched || firestoreDoc.partnershipMatched,
      ftdVerified: partnerResult.ftdVerified || firestoreDoc.ftdVerified,
      balanceVerified: true,
      verifiedBalanceUsd: Math.max(
        liveBalanceUsd ?? 0,
        firestoreDoc.verifiedBalanceUsd,
        partnerResult.verifiedBalanceUsd
      ),
      clientUid: partnerResult.clientUid || firestoreDoc.clientUid,
      matchedAccounts: lockedLogin ? [lockedLogin] : partnerResult.matchedAccounts,
      partnerNote: cleanApprovedNote,
      reviewedByEmail: firestoreDoc.reviewedByEmail,
      reviewedAtMs: firestoreDoc.reviewedAtMs,
      checkedAtMs: Date.now(),
    });
  }

  const effectiveStatus =
    firestoreDoc?.status === 'REJECTED'
      ? 'REJECTED'
      : firestoreDoc?.status === 'PENDING_ADMIN'
        ? 'PENDING_ADMIN'
        : 'UNVERIFIED';

  return res.json({
    status: effectiveStatus,
    verificationMethod: firestoreDoc?.verificationMethod || 'NONE',
    realTradeAllowed: false,
    isAdmin: caller.isAdmin,
    ...partnerResult,
    partnerNote:
      effectiveStatus === 'REJECTED' && firestoreDoc?.partnerNote
        ? firestoreDoc.partnerNote
        : partnerResult.partnerNote,
    reviewedByEmail: firestoreDoc?.reviewedByEmail || '',
    reviewedAtMs: firestoreDoc?.reviewedAtMs || 0,
    checkedAtMs: Date.now(),
  });
});

// Endpoint: Admin-only live Exness Partnership API re-check for queue applicants
app.post('/api/admin/partnership-check', async (req, res) => {
  const caller = await verifyFirebaseCaller(req);
  if (!caller) {
    return res.status(401).json({ error: 'Authentication required' });
  }
  if (!caller.isAdmin) {
    return res.status(403).json({ error: 'Forbidden: Admin access required' });
  }

  const exnessEmail = String(req.body?.exnessEmail || '').trim().toLowerCase();
  const accountLogin = String(req.body?.accountLogin || '').trim().replace(/^#/, '');

  const partnerResult = await verifyExnessPartnerReferral({
    exnessEmail,
    accountLogin,
  });

  return res.json({
    ...partnerResult,
    checkedBy: caller.email,
    checkedAtMs: Date.now(),
  });
});

async function startServer() {
  // Aset tombol floating Asisten Mira AI (video loop Mira + poster),
  // disajikan di URL publik akar seperti berkas public/.
  app.get(Object.keys(MIRA_CHAT_BUTTON_ASSETS), (req, res) => {
    const asset = MIRA_CHAT_BUTTON_ASSETS[req.path];
    if (!asset) return res.status(404).end();
    const body = Buffer.from(asset.base64, 'base64');
    res.setHeader('Content-Type', asset.contentType);
    res.setHeader('Content-Length', String(body.length));
    res.setHeader('Cache-Control', 'public, max-age=86400');
    return res.send(body);
  });

  // Halaman privasi publik (tanpa login) untuk verifikasi & pengguna.
  app.get(['/privacy', '/kebijakan-privasi'], (_req, res) => {
    res.setHeader('Content-Type', 'text/html; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    return res.send(PRIVACY_PAGE_HTML);
  });

  const httpServer = createServer(app);
  const distPath = path.join(__dirname, 'dist');
  const publicPath = path.join(__dirname, 'public');

  if (process.env.NODE_ENV !== 'production') {
    app.get('/sw.js', (_req, res, next) => {
      const publicSw = path.join(publicPath, 'sw.js');
      if (!fs.existsSync(publicSw)) return next();
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
      return res.sendFile(publicSw);
    });

    app.get(['/manifest.json', '/manifest.webmanifest'], (_req, res, next) => {
      const publicManifest = path.join(publicPath, 'manifest.json');
      if (!fs.existsSync(publicManifest)) return next();
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      return res.sendFile(publicManifest);
    });

    const { createServer: createViteServer } = await import('vite');
    const hmrDisabled = process.env.DISABLE_HMR === 'true';
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        allowedHosts: true,
        ws: { server: httpServer },
        hmr: hmrDisabled ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    app.get('/sw.js', (_req, res) => {
      res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Service-Worker-Allowed', '/');
      return res.sendFile(path.join(distPath, 'sw.js'));
    });

    app.get(['/manifest.json', '/manifest.webmanifest'], (_req, res) => {
      res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
      res.setHeader('Cache-Control', 'public, max-age=3600');
      return res.sendFile(path.join(distPath, 'manifest.json'));
    });

    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`MiraTrade AI server running at http://0.0.0.0:${PORT}`);
  });
}

startServer();
