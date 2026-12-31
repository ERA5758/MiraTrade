// ---------------------------------------------------------------------------
// Server-side DEMO trading engine.
//
// The demo bot used to run entirely in the browser (App.tsx tick effects):
// closing the app stopped the bot and TP/SL only filled on the next open,
// after the price had already jumped. This module runs the exact same demo
// rules on the server, 24/7, so demo orders open/close while the app is
// closed and a Web Push is sent when a demo order closes.
//
// Strategy parity: entry analysis, grid projection, smart protection and
// PnL math are imported from the same pure modules the client uses
// (src/engine/gridEngine.ts, src/engine/indicators.ts,
// src/utils/marketHours.ts). Cooldowns and trigger rules below are a 1:1
// port of the former client tick effects in App.tsx. Do not "improve"
// parameters here without changing the client rules too.
//
// Persistence: one JSON file in `dataDir` (atomic tmp+rename writes).
// On Railway, attach a Volume and the server resolves dataDir from
// RAILWAY_VOLUME_MOUNT_PATH (or DEMO_ENGINE_DATA_DIR). Without a volume the
// state lives on the ephemeral container filesystem and is lost on redeploy.
//
// Single instance: a heartbeat lock file in dataDir elects one leader; only
// the leader ticks the engine and accepts mutations. Railway must still run
// exactly 1 replica (volumes are not shared across replicas).
// ---------------------------------------------------------------------------

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import {
  analyzeMarketForEntry,
  calculatePositionPnl,
  computeOrderStops,
  computeProjectedGridLevels,
  gridAnchorResetNeeded,
  gridOrderLimitReached,
  evaluateSmartProtection,
} from '../src/engine/gridEngine.ts';
import {
  INDICATOR_KINDS,
  getLatestCustomIndicatorState,
  normalizeConfirmations,
} from '../src/engine/indicators.ts';
import { getMarketSessionStatus } from '../src/utils/marketHours.ts';
import { evaluateDailyMaxLoss, normalizeMaxLoss, wibDayKey } from '../src/engine/dailyLoss.ts';
import {
  botDeadlinePassed,
  deadlineReminderDue,
  formatWibDateTime,
  normalizeActiveUntilMs,
} from '../src/engine/botDeadline.ts';
import {
  GRID_MICRO_SL_ATR_MULT,
  GRID_MICRO_STEP_ATR_MULT,
  buildChartAnnotation,
  evaluateScalpingGuardrails,
  evaluateScanner,
  isScalpingStrategyId,
  latestScalpingSignal,
  normalizeEntryFilter,
  normalizeScannerJournalEntry,
  normalizeScannerMode,
  scannerAllowedForPlan,
  scalpingPreset,
  shouldAddGridMicroLevel,
} from '../src/engine/scalping.ts';
import { simulateShadowOutcome } from '../src/engine/eaAnalytics.ts';
import { formatWaBotContextLines, withWaBotContext } from './waNotifications.ts';
import {
  DEFAULT_CUSTOM_RULE,
  getSymbolMeta,
  isTimeframe,
  normalizeSymbolCode,
  resolveBotTimeframe,
  type ActiveBot,
  type BotConfig,
  type Candle,
  type ClosedTrade,
  type GlobalDailyTargetConfig,
  type MarketQuote,
  type NewsEvent,
  type OpenPosition,
  type PlanId,
  type ScannerJournalEntry,
  type Timeframe,
} from '../src/types/trading.ts';

export interface DemoBotRuntime {
  cycleAnchor?: number;
  cycleStep?: number;
  cycleAnchorResetAt?: number;
  lastOrderAt?: number;
  lastCycleCloseAt?: number;
  hadOpenPos?: boolean;
  lastCustomSignalBar?: number;
  timeframe?: Timeframe;
  lastScalpingSignalBar?: number;
  scalpingTradesDayKey?: string;
  scalpingTradesToday?: number;
  lastLossAtMs?: number;
  consecutiveLosses?: number;
  pendingScannerEntryId?: string;
  /** Deadline yang sudah diingatkan / ditutup posisinya (idempoten). */
  deadlineRemindedForMs?: number;
  deadlineCloseDoneForMs?: number;
  deadlineNotifiedForMs?: number;
}

export interface DemoUserState {
  uid: string;
  balance: number;
  bots: ActiveBot[];
  botRuntime: Record<string, DemoBotRuntime>;
  openPositions: OpenPosition[];
  closedTrades: ClosedTrade[];
  globalDailyTarget: GlobalDailyTargetConfig;
  maxLossNotifiedDayKey?: string;
  /** Paket terverifikasi server untuk gerbang Mira AI Scanner Pro. */
  scannerPlan?: PlanId;
  scannerJournal?: ScannerJournalEntry[];
  migratedAt?: number;
  createdAt: number;
  updatedAt: number;
  version: number;
}

export interface PushSubscriptionRecord {
  endpoint: string;
  keys: { p256dh: string; auth: string };
  recordedAtMs?: number;
}

interface DemoStoreFile {
  schema: 1;
  users: Record<string, DemoUserState>;
  pushSubscriptions: Record<string, PushSubscriptionRecord[]>;
}

export interface DemoEngineDeps {
  dataDir: string;
  /** True when dataDir is on a persistent volume (for status reporting). */
  persistent: boolean;
  getQuotes: (symbols: string[]) => Promise<MarketQuote[]>;
  getCandles: (symbol: string, timeframe: Timeframe, limit: number) => Promise<Candle[]>;
  getNewsEvents: () => Promise<NewsEvent[]>;
  sendPush: (
    uid: string,
    payload: { title: string; body: string; tag?: string; url?: string }
  ) => Promise<void>;
  /** Notifikasi WA kejadian demo (order dibuka/tertutup) beserta konteks bot. */
  notifyWaEvent?: (
    uid: string,
    type: 'order_open' | 'order_close' | 'bot_error',
    line: string,
    dedupeKey: string
  ) => void;
  /** Notifikasi scanner bergambar ke grup WA pelanggan (satu pesan). */
  notifyScannerEvent?: (
    uid: string,
    entry: ScannerJournalEntry,
    onResult: (result: { ok: boolean; status: string; message: string }) => void
  ) => { status: ScannerJournalEntry['waStatus']; error?: string } | void;
  tickMs?: number;
  now?: () => number;
  log?: (msg: string) => void;
}

// Same cooldowns as the former client engine (App.tsx).
const CYCLE_COOLDOWN_MS = 60_000;
const GRID_LEVEL_COOLDOWN_MS = 45_000;
const CUSTOM_COOLDOWN_MS = 30_000;
const MAX_BOTS_PER_USER = 20;
const MAX_OPEN_POSITIONS = 100;
const MAX_CLOSED_TRADES = 500;
const LOCK_STALE_MS = 20_000;
const LOCK_HEARTBEAT_MS = 5_000;
const CANDLE_CACHE_MS = 30_000;
const MARK_PERSIST_MS = 30_000;

const jakartaDayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jakarta',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

/** Start of the current Asia/Jakarta day (client used device-local midnight). */
export function startOfJakartaDayMs(nowMs: number): number {
  const parts = jakartaDayFormatter.formatToParts(new Date(nowMs));
  const y = Number(parts.find((p) => p.type === 'year')?.value || '1970');
  const m = Number(parts.find((p) => p.type === 'month')?.value || '1');
  const d = Number(parts.find((p) => p.type === 'day')?.value || '1');
  // Asia/Jakarta is UTC+7 year-round (no DST).
  return Date.UTC(y, m - 1, d) - 7 * 3_600_000;
}

function clampNum(v: unknown, min: number, max: number, fallback: number): number {
  const n = Number(v);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function sanitizeBotConfig(raw: unknown): BotConfig | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const symbol = normalizeSymbolCode(String(c.symbol || 'XAUUSD'));
  const direction =
    c.direction === 'TREND' || c.direction === 'NEUTRAL' ? c.direction : 'REVERSAL';
  const strategyMode =
    c.strategyMode === 'CONSERVATIVE' ||
    c.strategyMode === 'OPTIMAL' ||
    c.strategyMode === 'AGGRESSIVE'
      ? c.strategyMode
      : 'CUSTOM';
  const ruleRaw = (c.customRule || {}) as Record<string, unknown>;
  return {
    id: String(c.id || `cfg-${symbol}-${Date.now()}`).slice(0, 80),
    name: String(c.name || `${symbol} Grid`).slice(0, 120),
    botType: c.botType === 'CUSTOM' || c.botType === 'SCALPING' ? c.botType : 'GRID',
    symbol,
    direction,
    // Timeframe bot ini sendiri. Bot lama tanpa field ini dibiarkan kosong
    // di sini supaya pemanggil bisa memakai runtime lama, lalu M15.
    ...(isTimeframe(c.timeframe) ? { timeframe: c.timeframe } : {}),
    customRule: {
      ...DEFAULT_CUSTOM_RULE,
      ...(typeof ruleRaw === 'object' ? ruleRaw : {}),
      // Validasi server: hanya seri indikator engine yang diterima;
      // nama tak dikenal ditolak ke default, bukan dihitung diam-diam.
      fastIndicator: INDICATOR_KINDS.includes(ruleRaw.fastIndicator as never)
        ? ruleRaw.fastIndicator
        : DEFAULT_CUSTOM_RULE.fastIndicator,
      slowIndicator: INDICATOR_KINDS.includes(ruleRaw.slowIndicator as never)
        ? ruleRaw.slowIndicator
        : DEFAULT_CUSTOM_RULE.slowIndicator,
      fastPeriod: clampNum(ruleRaw.fastPeriod, 1, 500, DEFAULT_CUSTOM_RULE.fastPeriod),
      slowPeriod: clampNum(ruleRaw.slowPeriod, 1, 500, DEFAULT_CUSTOM_RULE.slowPeriod),
      rsiOversold: clampNum(ruleRaw.rsiOversold, 0, 100, DEFAULT_CUSTOM_RULE.rsiOversold),
      rsiOverbought: clampNum(ruleRaw.rsiOverbought, 0, 100, DEFAULT_CUSTOM_RULE.rsiOverbought),
      maxPositions: clampNum(ruleRaw.maxPositions, 1, 5, DEFAULT_CUSTOM_RULE.maxPositions),
      // Konfirmasi entry Advanced/Pro ikut tersimpan di server; sinyal
      // demo menilai aturan utama + konfirmasi pada candle TF bot.
      confirmations: normalizeConfirmations(ruleRaw.confirmations),
    } as BotConfig['customRule'],
    ...(c.strategyId ? { strategyId: String(c.strategyId).slice(0, 80) } : {}),
    ...(c.strategyName ? { strategyName: String(c.strategyName).slice(0, 80) } : {}),
    ...(isScalpingStrategyId(c.scalpingStrategyId)
      ? { scalpingStrategyId: c.scalpingStrategyId }
      : c.botType === 'SCALPING'
        ? { scalpingStrategyId: 'EMA_PULLBACK' as const }
        : {}),
    scannerEnabled: c.scannerEnabled !== false,
    scannerMode: normalizeScannerMode(c.scannerMode),
    // Filter entry EA breakout pilihan pengguna; nilai tak dikenal
    // dibaca 'none' (perilaku lama), tersimpan per bot di server.
    entryFilter: normalizeEntryFilter(c.entryFilter),
    baseVolumeLot: clampNum(c.baseVolumeLot, 0.01, 10, 0.02),
    strategyMode,
    dynamicGridEnabled: c.dynamicGridEnabled !== false,
    gridLevels: Math.round(clampNum(c.gridLevels, 1, 10, 2)),
    orderPerLevelLot: clampNum(c.orderPerLevelLot, 0.01, 10, 0.01),
    gridStepPoints: clampNum(c.gridStepPoints, 1, 1_000_000, 250),
    takeProfitPoints: clampNum(c.takeProfitPoints, 1, 1_000_000, 350),
    stopLossPoints: clampNum(c.stopLossPoints, 0, 1_000_000, 600),
    stopLossPercent: clampNum(c.stopLossPercent, 0, 100, 8),
    smartProtectionEnabled: c.smartProtectionEnabled !== false,
    highImpactEnabled: c.highImpactEnabled !== false,
    highImpactBeforeMin: clampNum(c.highImpactBeforeMin, 0, 1440, 10),
    highImpactAfterMin: clampNum(c.highImpactAfterMin, 0, 1440, 40),
    medImpactEnabled: c.medImpactEnabled !== false,
    medImpactBeforeMin: clampNum(c.medImpactBeforeMin, 0, 1440, 5),
    medImpactAfterMin: clampNum(c.medImpactAfterMin, 0, 1440, 20),
    noTradingWindowEnabled: c.noTradingWindowEnabled !== false,
    noTradingBeforeMin: clampNum(c.noTradingBeforeMin, 0, 1440, 30),
    noTradingAfterMin: clampNum(c.noTradingAfterMin, 0, 1440, 30),
    maxDailyDrawdownPct: clampNum(c.maxDailyDrawdownPct, 0.1, 100, 5),
    maxSpreadPoints: clampNum(c.maxSpreadPoints, 1, 1_000_000, 60),
    dailyTargetEnabled: Boolean(c.dailyTargetEnabled),
    dailyTargetUnit: c.dailyTargetUnit === 'PCT' ? 'PCT' : 'USD',
    dailyTargetUsd: clampNum(c.dailyTargetUsd, 1, 1_000_000, 50),
    dailyTargetPct: clampNum(c.dailyTargetPct, 0.1, 1000, 5),
    // Batas aktif EA per bot; tanpa deadline = perilaku lama.
    activeUntilMs: normalizeActiveUntilMs(c.activeUntilMs),
    closeOnDeadline: Boolean(c.closeOnDeadline),
  };
}

function sanitizeBot(raw: unknown): ActiveBot | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  const config = sanitizeBotConfig(b.config);
  if (!config) return null;
  const id = String(b.id || '').trim().slice(0, 80);
  if (!id) return null;
  return {
    id,
    config,
    running: b.running !== false,
    startedAt: clampNum(b.startedAt, 0, Number.MAX_SAFE_INTEGER, Date.now()),
    executionMode: 'demo',
  };
}

function sanitizePosition(raw: unknown): OpenPosition | null {
  if (!raw || typeof raw !== 'object') return null;
  const p = raw as Record<string, unknown>;
  const id = String(p.id || '').trim().slice(0, 120);
  const entryPrice = Number(p.entryPrice);
  if (!id || !Number.isFinite(entryPrice) || entryPrice <= 0) return null;
  return {
    id,
    symbol: normalizeSymbolCode(String(p.symbol || 'XAUUSD')),
    side: p.side === 'SELL' ? 'SELL' : 'BUY',
    lot: clampNum(p.lot, 0.01, 100, 0.01),
    entryPrice,
    currentPrice: clampNum(p.currentPrice, 0, Number.MAX_SAFE_INTEGER, entryPrice),
    takeProfit: clampNum(p.takeProfit, 0, Number.MAX_SAFE_INTEGER, 0),
    stopLoss: clampNum(p.stopLoss, 0, Number.MAX_SAFE_INTEGER, 0),
    gridLevel: Math.round(clampNum(p.gridLevel, 1, 100, 1)),
    unrealizedPnl: clampNum(p.unrealizedPnl, -1e9, 1e9, 0),
    openedAt: clampNum(p.openedAt, 0, Number.MAX_SAFE_INTEGER, Date.now()),
    mode: 'demo',
    ...(p.botId ? { botId: String(p.botId).slice(0, 80) } : {}),
    ...(p.strategyId ? { strategyId: String(p.strategyId).slice(0, 80) } : {}),
    ...(p.waBotContext ? { waBotContext: String(p.waBotContext).slice(0, 600) } : {}),
  };
}

function sanitizeClosedTrade(raw: unknown): ClosedTrade | null {
  if (!raw || typeof raw !== 'object') return null;
  const t = raw as Record<string, unknown>;
  const id = String(t.id || '').trim().slice(0, 160);
  if (!id) return null;
  // Alasan yang tidak dikenal/tidak tercatat jadi UNKNOWN (tampil "—"
  // di jurnal), jangan ditebak sebagai TP.
  const reason =
    t.reason === 'TP_HIT' ||
    t.reason === 'STOP_LOSS' ||
    t.reason === 'GRID_CYCLE' ||
    t.reason === 'KILL_SWITCH' ||
    t.reason === 'SMART_CLOSE' ||
    t.reason === 'MANUAL_CLOSE'
      ? t.reason
      : 'UNKNOWN';
  return {
    id,
    symbol: normalizeSymbolCode(String(t.symbol || 'XAUUSD')),
    side: t.side === 'SELL' ? 'SELL' : 'BUY',
    lot: clampNum(t.lot, 0.01, 100, 0.01),
    entryPrice: clampNum(t.entryPrice, 0, Number.MAX_SAFE_INTEGER, 0),
    exitPrice: clampNum(t.exitPrice, 0, Number.MAX_SAFE_INTEGER, 0),
    pnl: clampNum(t.pnl, -1e9, 1e9, 0),
    gridLevel: Math.round(clampNum(t.gridLevel, 1, 100, 1)),
    openedAt: clampNum(t.openedAt, 0, Number.MAX_SAFE_INTEGER, 0),
    closedAt: clampNum(t.closedAt, 0, Number.MAX_SAFE_INTEGER, Date.now()),
    reason,
    ...(t.botId ? { botId: String(t.botId).slice(0, 80) } : {}),
    ...(t.strategyId ? { strategyId: String(t.strategyId).slice(0, 80) } : {}),
    ...(t.waBotContext ? { waBotContext: String(t.waBotContext).slice(0, 600) } : {}),
    mode: 'demo',
  };
}

export function sanitizeGlobalDailyTarget(raw: unknown): GlobalDailyTargetConfig {
  const g = (raw || {}) as Record<string, unknown>;
  return {
    enabled: Boolean(g.enabled),
    unit: g.unit === 'PCT' ? 'PCT' : 'USD',
    usd: clampNum(g.usd, 1, 1_000_000, 100),
    pct: clampNum(g.pct, 0.1, 1000, 2),
    maxLossEnabled: Boolean(g.maxLossEnabled),
    maxLoss: normalizeMaxLoss(g.maxLoss),
  };
}

function sanitizeTimeframe(raw: unknown): Timeframe {
  return isTimeframe(raw) ? raw : 'M15';
}

export class DemoEngine {
  private deps: DemoEngineDeps;
  private store: DemoStoreFile = { schema: 1, users: {}, pushSubscriptions: {} };
  private storePath: string;
  private lockPath: string;
  private instanceId = randomUUID();
  private leader = false;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;
  private lastPersistAt = 0;
  private lastLoadedMtimeMs = 0;
  private candleCache = new Map<string, { candles: Candle[]; fetchedAt: number }>();

  constructor(deps: DemoEngineDeps) {
    this.deps = deps;
    this.storePath = path.join(deps.dataDir, 'demo-engine-state.json');
    this.lockPath = path.join(deps.dataDir, 'demo-engine.lock.json');
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  private log(msg: string): void {
    (this.deps.log || console.log)(`[demo-engine] ${msg}`);
  }

  get persistent(): boolean {
    return this.deps.persistent;
  }

  isLeader(): boolean {
    return this.leader;
  }

  start(): void {
    fs.mkdirSync(this.deps.dataDir, { recursive: true });
    this.loadStore(true);
    this.tryAcquireLock();
    this.heartbeatTimer = setInterval(() => {
      if (this.leader) {
        this.writeLock();
      } else {
        this.tryAcquireLock();
        if (!this.leader) this.loadStore(false);
      }
    }, LOCK_HEARTBEAT_MS);
    this.heartbeatTimer.unref?.();
    const tickMs = Math.min(30_000, Math.max(250, this.deps.tickMs || 3000));
    this.tickTimer = setInterval(() => {
      void this.tickOnce().catch((err) => {
        this.log(`tick error: ${err instanceof Error ? err.message : String(err)}`);
      });
    }, tickMs);
    this.tickTimer.unref?.();
    this.log(
      `started (leader=${this.leader}, persistent=${this.deps.persistent}, dir=${this.deps.dataDir}, users=${Object.keys(this.store.users).length})`
    );
    if (!this.deps.persistent) {
      this.log(
        'WARNING: no Railway Volume detected (RAILWAY_VOLUME_MOUNT_PATH / DEMO_ENGINE_DATA_DIR unset). Demo state is on ephemeral disk and will be LOST on redeploy. Attach a Volume to this service.'
      );
    }
  }

  stop(): void {
    if (this.tickTimer) clearInterval(this.tickTimer);
    if (this.heartbeatTimer) clearInterval(this.heartbeatTimer);
    this.tickTimer = null;
    this.heartbeatTimer = null;
    if (this.leader) {
      try {
        const raw = JSON.parse(fs.readFileSync(this.lockPath, 'utf8')) as { instanceId?: string };
        if (raw.instanceId === this.instanceId) fs.unlinkSync(this.lockPath);
      } catch {
        // lock already gone
      }
      this.leader = false;
    }
  }

  // --- leader lock ---------------------------------------------------------

  private writeLock(): void {
    try {
      fs.writeFileSync(
        this.lockPath,
        JSON.stringify({ instanceId: this.instanceId, pid: process.pid, heartbeatAt: this.now() })
      );
    } catch {
      // best effort; stale check on the other side still protects us
    }
  }

  private tryAcquireLock(): void {
    try {
      fs.mkdirSync(this.deps.dataDir, { recursive: true });
      if (fs.existsSync(this.lockPath)) {
        const raw = JSON.parse(fs.readFileSync(this.lockPath, 'utf8')) as {
          instanceId?: string;
          heartbeatAt?: number;
        };
        if (raw.instanceId === this.instanceId) {
          this.leader = true;
          this.writeLock();
          return;
        }
        if (this.now() - Number(raw.heartbeatAt || 0) < LOCK_STALE_MS) {
          this.leader = false;
          return;
        }
        this.log('taking over stale demo-engine lock (previous instance gone)');
      }
      this.leader = true;
      this.writeLock();
      this.loadStore(true);
    } catch (err) {
      this.log(`lock error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // --- persistence ---------------------------------------------------------

  private loadStore(force: boolean): void {
    try {
      if (!fs.existsSync(this.storePath)) return;
      const stat = fs.statSync(this.storePath);
      if (!force && stat.mtimeMs <= this.lastLoadedMtimeMs) return;
      const parsed = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as DemoStoreFile;
      if (parsed && parsed.schema === 1 && parsed.users && typeof parsed.users === 'object') {
        this.store = {
          schema: 1,
          users: parsed.users,
          pushSubscriptions: parsed.pushSubscriptions || {},
        };
        // Bot lama yang tersimpan sebelum TF per bot: TF yang selama ini
        // benar-benar dipakai engine ada di runtime — pindahkan ke config
        // supaya tampilan kartu bot sama dengan yang dijalankan server.
        // Tanpa runtime tercatat, bawaan M15.
        for (const userState of Object.values(this.store.users)) {
          userState.scannerJournal = (Array.isArray(userState.scannerJournal)
            ? userState.scannerJournal
            : []
          )
            .map((e) => normalizeScannerJournalEntry(e))
            .filter((e): e is ScannerJournalEntry => Boolean(e))
            .slice(0, 100);
          if (!['BASIC', 'ADVANCED', 'PRO'].includes(String(userState.scannerPlan))) {
            delete userState.scannerPlan;
          }
          for (const bot of userState.bots || []) {
            if (!isTimeframe(bot.config?.timeframe)) {
              bot.config.timeframe = sanitizeTimeframe(
                userState.botRuntime?.[bot.id]?.timeframe
              );
            }
          }
        }
        this.lastLoadedMtimeMs = stat.mtimeMs;
      }
    } catch (err) {
      this.log(`state load error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private persist(): void {
    const tmp = `${this.storePath}.tmp-${this.instanceId}`;
    fs.writeFileSync(tmp, JSON.stringify(this.store));
    fs.renameSync(tmp, this.storePath);
    this.lastPersistAt = this.now();
    try {
      this.lastLoadedMtimeMs = fs.statSync(this.storePath).mtimeMs;
    } catch {
      // ignore
    }
  }

  // --- push subscription persistence (own file on the same volume) -------
  // Deliberately NOT gated on leader and NOT inside the demo store file:
  // during a redeploy overlap the new instance is not leader yet, and a
  // subscription registered then used to be memory-only and vanished on
  // the next restart. A separate file also means engine persist() can
  // never clobber subscriptions with a stale store snapshot.

  private pushSubsPath(): string {
    return path.join(this.deps.dataDir, 'push-subscriptions.json');
  }

  private readPushSubsFile(): Record<string, PushSubscriptionRecord[]> {
    try {
      const parsed = JSON.parse(fs.readFileSync(this.pushSubsPath(), 'utf8')) as {
        subscriptions?: Record<string, PushSubscriptionRecord[]>;
      };
      return parsed?.subscriptions && typeof parsed.subscriptions === 'object'
        ? parsed.subscriptions
        : {};
    } catch {
      return {};
    }
  }

  loadPushSubscriptions(): Record<string, PushSubscriptionRecord[]> {
    this.loadStore(false);
    // Merge legacy subscriptions from the demo store with the dedicated
    // file (dedicated file wins per endpoint).
    const merged: Record<string, Map<string, PushSubscriptionRecord>> = {};
    for (const source of [this.store.pushSubscriptions || {}, this.readPushSubsFile()]) {
      for (const [uid, subs] of Object.entries(source)) {
        if (!Array.isArray(subs)) continue;
        const map = merged[uid] || new Map<string, PushSubscriptionRecord>();
        for (const sub of subs) {
          if (sub?.endpoint && sub?.keys?.p256dh && sub?.keys?.auth) map.set(sub.endpoint, sub);
        }
        if (map.size > 0) merged[uid] = map;
      }
    }
    const out: Record<string, PushSubscriptionRecord[]> = {};
    for (const [uid, map] of Object.entries(merged)) out[uid] = Array.from(map.values());
    return out;
  }

  savePushSubscriptions(
    map: Map<string, Map<string, PushSubscriptionRecord>>,
    removedEndpoints?: Set<string>
  ): void {
    // Merge with what is already on disk so a non-leader instance (or one
    // that started before another registered a device) cannot erase
    // subscriptions it has not seen. Endpoints the caller removed are
    // only dropped when the caller still tracks that user with fewer
    // endpoints than disk AND the removal is explicit via
    // removePushSubscription; here we union and prune to the newest 10.
    const merged: Record<string, Map<string, PushSubscriptionRecord>> = {};
    for (const [uid, subs] of Object.entries(this.readPushSubsFile())) {
      const m = new Map<string, PushSubscriptionRecord>();
      for (const sub of subs || []) if (sub?.endpoint) m.set(sub.endpoint, sub);
      if (m.size > 0) merged[uid] = m;
    }
    for (const [uid, subs] of map.entries()) {
      const m = merged[uid] || new Map<string, PushSubscriptionRecord>();
      for (const sub of subs.values()) m.set(sub.endpoint, sub);
      for (const endpoint of Array.from(m.keys())) {
        if (removedEndpoints?.has(endpoint)) m.delete(endpoint);
      }
      if (m.size > 0) merged[uid] = m;
      else delete merged[uid];
    }
    if (removedEndpoints?.size) {
      for (const [uid, m] of Object.entries(merged)) {
        for (const endpoint of removedEndpoints) m.delete(endpoint);
        if (m.size === 0) delete merged[uid];
      }
    }
    const out: Record<string, PushSubscriptionRecord[]> = {};
    for (const [uid, m] of Object.entries(merged)) {
      out[uid] = Array.from(m.values())
        .sort((a, b) => (b.recordedAtMs || 0) - (a.recordedAtMs || 0))
        .slice(0, 10);
    }
    try {
      fs.mkdirSync(this.deps.dataDir, { recursive: true });
      const tmp = `${this.pushSubsPath()}.tmp-${this.instanceId}`;
      fs.writeFileSync(tmp, JSON.stringify({ schema: 1, subscriptions: out }));
      fs.renameSync(tmp, this.pushSubsPath());
    } catch (err) {
      this.log(`push subscription persist error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  // --- user state access ---------------------------------------------------

  getState(uid: string): DemoUserState | null {
    if (!this.leader) this.loadStore(false);
    return this.store.users[uid] || null;
  }

  private ensureState(uid: string): DemoUserState {
    let state = this.store.users[uid];
    if (!state) {
      const now = this.now();
      state = {
        uid,
        balance: 10000,
        bots: [],
        botRuntime: {},
        openPositions: [],
        closedTrades: [],
        globalDailyTarget: { enabled: false, unit: 'USD', usd: 100, pct: 2 },
        scannerJournal: [],
        createdAt: now,
        updatedAt: now,
        version: 1,
      };
      this.store.users[uid] = state;
    }
    return state;
  }

  private touch(state: DemoUserState): void {
    state.updatedAt = this.now();
    state.version += 1;
  }

  /**
   * One-time migration of the legacy client-side demo state (localStorage +
   * Firestore copies merged by the client). No-op when server state already
   * exists, so a second device can never overwrite the server truth.
   */
  migrate(uid: string, payload: Record<string, unknown>): { state: DemoUserState; migrated: boolean } {
    const existing = this.store.users[uid];
    if (existing) return { state: existing, migrated: false };
    const state = this.ensureState(uid);
    const balance = Number(payload.balance);
    if (Number.isFinite(balance) && balance >= 0) state.balance = Number(balance.toFixed(2));
    const legacyTimeframe = sanitizeTimeframe(payload.timeframe);
    const bots = Array.isArray(payload.bots) ? payload.bots : [];
    for (const raw of bots.slice(0, MAX_BOTS_PER_USER)) {
      const bot = sanitizeBot(raw);
      if (bot && !state.bots.some((b) => b.id === bot.id)) {
        // TF bot dari config-nya sendiri; bot lama memakai TF yang dulu
        // tercatat saat migrasi (TF chart waktu itu), bukan ditebak ulang.
        bot.config.timeframe = bot.config.timeframe ?? legacyTimeframe;
        state.bots.push(bot);
        state.botRuntime[bot.id] = { timeframe: bot.config.timeframe, hadOpenPos: false };
      }
    }
    const positions = Array.isArray(payload.openPositions) ? payload.openPositions : [];
    for (const raw of positions.slice(0, MAX_OPEN_POSITIONS)) {
      const pos = sanitizePosition(raw);
      if (pos && !state.openPositions.some((p) => p.id === pos.id)) {
        state.openPositions.push(pos);
      }
    }
    // Rebuild cycle anchors from migrated positions so grid levels continue
    // from the same anchor the client was using.
    for (const pos of state.openPositions) {
      if (pos.botId && state.botRuntime[pos.botId] && !state.botRuntime[pos.botId].cycleAnchor) {
        state.botRuntime[pos.botId].cycleAnchor = pos.entryPrice;
        state.botRuntime[pos.botId].hadOpenPos = true;
      }
    }
    const closed = Array.isArray(payload.closedTrades) ? payload.closedTrades : [];
    const seen = new Set<string>();
    const seenPrints = new Set<string>();
    for (const raw of closed) {
      const tr = sanitizeClosedTrade(raw);
      if (!tr) continue;
      // Local + cloud copies of the same order may carry different ids;
      // fingerprint identical entries so migration never doubles history.
      const print = [tr.symbol, tr.side, tr.lot.toFixed(4), tr.entryPrice.toFixed(6),
        tr.exitPrice.toFixed(6), tr.pnl.toFixed(2), Math.round(tr.closedAt)].join('|');
      if (!seen.has(tr.id) && !seenPrints.has(print)) {
        seen.add(tr.id);
        seenPrints.add(print);
        state.closedTrades.push(tr);
      }
    }
    state.closedTrades.sort((a, b) => b.closedAt - a.closedAt);
    state.closedTrades = state.closedTrades.slice(0, MAX_CLOSED_TRADES);
    state.globalDailyTarget = sanitizeGlobalDailyTarget(payload.globalDailyTarget);
    state.migratedAt = this.now();
    this.touch(state);
    this.persist();
    this.log(
      `migrated demo state for uid=${uid}: balance=${state.balance} bots=${state.bots.length} open=${state.openPositions.length} history=${state.closedTrades.length}`
    );
    return { state, migrated: true };
  }

  upsertBot(uid: string, rawBot: unknown, rawTimeframe: unknown): DemoUserState {
    const bot = sanitizeBot(rawBot);
    if (!bot) throw new Error('Bot tidak valid.');
    const state = this.ensureState(uid);
    const idx = state.bots.findIndex((b) => b.id === bot.id);
    if (idx >= 0) {
      state.bots[idx] = bot;
    } else {
      if (state.bots.length >= MAX_BOTS_PER_USER) {
        throw new Error(`Maksimal ${MAX_BOTS_PER_USER} bot demo.`);
      }
      state.bots.push(bot);
    }
    const runtime = state.botRuntime[bot.id] || {};
    // TF bot berasal dari config bot itu sendiri. rawTimeframe hanya
    // fallback untuk klien lama yang belum mengirim config.timeframe.
    bot.config.timeframe =
      bot.config.timeframe ?? sanitizeTimeframe(rawTimeframe ?? runtime.timeframe);
    runtime.timeframe = bot.config.timeframe;
    state.botRuntime[bot.id] = runtime;
    this.touch(state);
    this.persist();
    return state;
  }

  updateBotConfig(
    uid: string,
    botId: string,
    rawConfig: unknown,
    rawTimeframe?: unknown
  ): DemoUserState {
    const config = sanitizeBotConfig(rawConfig);
    if (!config) throw new Error('Konfigurasi bot tidak valid.');
    const state = this.ensureState(uid);
    const bot = state.bots.find((b) => b.id === botId);
    if (!bot) throw new Error('Bot demo tidak ditemukan di server.');
    const runtime = state.botRuntime[botId] || {};
    config.timeframe =
      config.timeframe ??
      (rawTimeframe !== undefined
        ? sanitizeTimeframe(rawTimeframe)
        : sanitizeTimeframe(runtime.timeframe));
    bot.config = config;
    runtime.timeframe = config.timeframe;
    state.botRuntime[botId] = runtime;
    this.touch(state);
    this.persist();
    return state;
  }

  removeBot(uid: string, botId: string): DemoUserState {
    const state = this.ensureState(uid);
    for (const entry of state.scannerJournal || []) {
      if (entry.botId === botId && entry.status === 'PENDING_APPROVAL') {
        entry.status = 'EXPIRED';
        entry.decidedAt = this.now();
      }
    }
    state.bots = state.bots.filter((b) => b.id !== botId);
    delete state.botRuntime[botId];
    // Open demo positions of a stopped bot stay open and still close on
    // TP/SL (same as the client, where stopping a bot never closed them).
    this.touch(state);
    this.persist();
    return state;
  }


  /** Simpan paket terverifikasi server (bukan dari body klien). */
  setVerifiedPlan(uid: string, planId: PlanId): DemoUserState {
    const state = this.ensureState(uid);
    if (state.scannerPlan !== planId) {
      state.scannerPlan = planId;
      this.touch(state);
      this.persist();
    }
    return state;
  }

  updateScannerWaStatus(
    uid: string,
    entryId: string,
    status: ScannerJournalEntry['waStatus'],
    error?: string
  ): void {
    const state = this.store.users[uid];
    const entry = state?.scannerJournal?.find((e) => e.id === entryId);
    if (!state || !entry) return;
    entry.waStatus = status;
    entry.waError = error ? String(error).slice(0, 300) : undefined;
    this.touch(state);
    this.persist();
  }

  private expireScannerApprovals(state: DemoUserState, now: number): boolean {
    let mutated = false;
    for (const entry of state.scannerJournal || []) {
      if (entry.status === 'PENDING_APPROVAL' && entry.expiresAt && now > entry.expiresAt) {
        entry.status = 'EXPIRED';
        entry.decidedAt = now;
        const runtime = state.botRuntime[entry.botId];
        if (runtime?.pendingScannerEntryId === entry.id) delete runtime.pendingScannerEntryId;
        mutated = true;
      }
    }
    return mutated;
  }

  /**
   * Shadow outcome sinyal scanner ditahan (analitik Pro): simulasikan
   * entry/SL/TP yang sama pada candle sesudah sinyal. Maksimal 5 entri
   * per tick supaya tick tetap ringan; entri yang datanya belum cukup
   * dibiarkan kosong dan dicoba lagi tick berikutnya, tidak dikarang.
   */
  private async resolveScannerShadowOutcomes(
    state: DemoUserState,
    now: number
  ): Promise<boolean> {
    const pending = (state.scannerJournal || [])
      .filter(
        (e) =>
          (e.status === 'HELD' || e.status === 'REJECTED' || e.status === 'EXPIRED') &&
          !(e.mode === 'INFO' && e.positionId) &&
          e.shadowOutcomePnl === undefined &&
          e.entryPrice > 0 &&
          e.signalBarTime > 0
      )
      .slice(0, 5);
    let mutated = false;
    for (const entry of pending) {
      try {
        const candles = await this.deps.getCandles(entry.symbol, entry.timeframe, 500);
        const outcome = simulateShadowOutcome(entry, candles);
        if (!outcome) continue;
        entry.shadowOutcomePnl = outcome.pnl;
        entry.shadowOutcomeR = outcome.rMultiple;
        entry.shadowOutcomeReason = outcome.reason;
        entry.shadowResolvedAt = now;
        mutated = true;
      } catch {
        // Data harga gagal diambil: biarkan belum terhitung.
      }
    }
    return mutated;
  }

  /**
   * Keputusan pengguna atas pop-up scanner demo mode Minta Persetujuan.
   * Paket Pro diverifikasi ulang pemanggil (server route) dan di sini.
   */
  async resolveScannerApproval(
    uid: string,
    entryId: string,
    approve: boolean,
    verifiedPlan: PlanId
  ): Promise<DemoUserState> {
    const state = this.ensureState(uid);
    state.scannerPlan = verifiedPlan;
    const now = this.now();
    this.expireScannerApprovals(state, now);
    const entry = (state.scannerJournal || []).find((e) => e.id === entryId);
    if (!entry) throw new Error('Keputusan scanner tidak ditemukan.');
    if (!scannerAllowedForPlan(verifiedPlan)) {
      throw new Error('Mira AI Scanner hanya untuk paket Pro.');
    }
    if (entry.status !== 'PENDING_APPROVAL') {
      this.touch(state);
      this.persist();
      return state;
    }
    const bot = state.bots.find((b) => b.id === entry.botId && b.running);
    const runtime = state.botRuntime[entry.botId] || {};
    state.botRuntime[entry.botId] = runtime;
    if (!approve) {
      entry.status = 'REJECTED';
      entry.decidedAt = now;
      if (runtime.pendingScannerEntryId === entry.id) delete runtime.pendingScannerEntryId;
      this.touch(state);
      this.persist();
      return state;
    }
    if (bot && botDeadlinePassed(bot.config, now)) {
      entry.status = 'EXPIRED';
      entry.decidedAt = now;
      entry.reasons = [...entry.reasons, 'Deadline bot sudah lewat; tidak ada entry baru.'];
      if (runtime.pendingScannerEntryId === entry.id) delete runtime.pendingScannerEntryId;
      this.touch(state);
      this.persist();
      return state;
    }
    if (!bot || bot.config.botType !== 'SCALPING') {
      entry.status = 'EXPIRED';
      entry.decidedAt = now;
      entry.reasons = [...entry.reasons, 'Bot sudah tidak berjalan saat persetujuan diberikan.'];
      if (runtime.pendingScannerEntryId === entry.id) delete runtime.pendingScannerEntryId;
      this.touch(state);
      this.persist();
      return state;
    }
    if (state.openPositions.some((pos) => pos.botId === bot.id)) {
      throw new Error('Bot ini sudah punya posisi terbuka.');
    }
    if (!getMarketSessionStatus(bot.config.symbol, now).isOpen) {
      throw new Error(`Pasar ${bot.config.symbol} sedang tutup.`);
    }
    const quotes = await this.fetchQuotesMap([bot.config.symbol]);
    const q = quotes.get(normalizeSymbolCode(bot.config.symbol));
    const meta = getSymbolMeta(bot.config.symbol, q?.mid);
    const spread = q?.spreadPoints ?? meta.typicalSpreadPoints;
    const todayStartMs = startOfJakartaDayMs(now);
    const botDailyRealized = state.closedTrades.reduce(
      (acc, tr) => (tr.botId === bot.id && tr.closedAt >= todayStartMs ? acc + tr.pnl : acc),
      0
    );
    const tradesToday =
      state.closedTrades.filter((tr) => tr.botId === bot.id && tr.closedAt >= todayStartMs).length;
    const guard = evaluateScalpingGuardrails({
      strategyId: entry.strategyId,
      nowMs: now,
      openPositionsForBot: 0,
      tradesTodayForBot: tradesToday,
      dailyPnlUsd: botDailyRealized,
      balanceUsd: state.balance,
      maxDailyDrawdownPct: bot.config.maxDailyDrawdownPct,
      lastLossAtMs: runtime.lastLossAtMs,
      consecutiveLosses: runtime.consecutiveLosses,
      spreadPoints: spread,
      maxSpreadPoints: bot.config.maxSpreadPoints,
      entryFilter: bot.config.entryFilter,
    });
    if (!guard.allowed) {
      throw new Error(guard.reasons.join(' '));
    }
    const mid = q?.mid ?? entry.entryPrice;
    const entryPrice = q ? (entry.side === 'BUY' ? q.ask : q.bid) : mid;
    const slDistance = Math.abs(entry.entryPrice - entry.stopLoss);
    const tpDistance = Math.abs(entry.takeProfit - entry.entryPrice);
    const stopLoss = entry.side === 'BUY' ? entryPrice - slDistance : entryPrice + slDistance;
    const takeProfit = entry.side === 'BUY' ? entryPrice + tpDistance : entryPrice - tpDistance;
    const positionId = `pos-${now}-${entry.side}1-${randomUUID().slice(0, 8)}`;
    const waBotContext = this.botContextLabel(state, bot.id);
    state.openPositions.push({
      id: positionId,
      botId: bot.id,
      strategyId: entry.strategyId,
      ...(waBotContext ? { waBotContext } : {}),
      symbol: bot.config.symbol,
      side: entry.side,
      lot: entry.lot,
      entryPrice,
      currentPrice: entryPrice,
      takeProfit,
      stopLoss,
      gridLevel: 1,
      unrealizedPnl: 0,
      openedAt: now,
      mode: 'demo',
    });
    entry.status = 'APPROVED';
    entry.decidedAt = now;
    entry.positionId = positionId;
    entry.entryPrice = entryPrice;
    entry.stopLoss = stopLoss;
    entry.takeProfit = takeProfit;
    if (runtime.pendingScannerEntryId === entry.id) delete runtime.pendingScannerEntryId;
    runtime.lastOrderAt = now;
    const dayKey = new Date(todayStartMs).toISOString();
    runtime.scalpingTradesToday =
      runtime.scalpingTradesDayKey === dayKey ? (runtime.scalpingTradesToday || 0) + 1 : 1;
    runtime.scalpingTradesDayKey = dayKey;
    this.deps.notifyWaEvent?.(
      uid,
      'order_open',
      withWaBotContext(
        `${bot.config.symbol} ${entry.side} ${entry.lot} lot dibuka @ ${entryPrice} (EA scalping, demo)`,
        waBotContext
      ),
      `demo-open-${positionId}`
    );
    this.touch(state);
    this.persist();
    return state;
  }

  setGlobalDailyTarget(uid: string, rawTarget: unknown): DemoUserState {
    const state = this.ensureState(uid);
    state.globalDailyTarget = sanitizeGlobalDailyTarget(rawTarget);
    this.touch(state);
    this.persist();
    return state;
  }

  resetBalance(uid: string, rawBalance: unknown): DemoUserState {
    const state = this.ensureState(uid);
    state.balance = Number(clampNum(rawBalance, 0, 10_000_000, 10000).toFixed(2));
    // Match the legacy client reset: open demo positions are cleared too
    // (no history entries), bots keep running from a fresh cycle.
    state.openPositions = [];
    for (const runtime of Object.values(state.botRuntime)) {
      delete runtime.cycleAnchor;
      runtime.hadOpenPos = false;
      delete runtime.lastCycleCloseAt;
    }
    this.touch(state);
    this.persist();
    return state;
  }

  private quoteToUsdRate(symbol: string, quotes: Map<string, MarketQuote>): number | undefined {
    const clean = normalizeSymbolCode(symbol);
    if (clean.endsWith('JPY') || clean === 'JP225') {
      const usdJpy = quotes.get('USDJPY')?.mid;
      if (usdJpy && usdJpy > 0) return 1 / usdJpy;
    }
    if (clean === 'EURGBP') {
      const gbpUsd = quotes.get('GBPUSD')?.mid;
      if (gbpUsd && gbpUsd > 0) return gbpUsd;
    }
    if (clean === 'EURAUD') {
      const audUsd = quotes.get('AUDUSD')?.mid;
      if (audUsd && audUsd > 0) return audUsd;
    }
    return undefined;
  }

  private async fetchQuotesMap(symbols: string[]): Promise<Map<string, MarketQuote>> {
    const wanted = new Set(symbols.map((s) => normalizeSymbolCode(s)));
    // Conversion crosses used by calculatePositionPnl callers in the client.
    wanted.add('USDJPY');
    wanted.add('GBPUSD');
    wanted.add('AUDUSD');
    const list = await this.deps.getQuotes(Array.from(wanted));
    const map = new Map<string, MarketQuote>();
    for (const q of list) map.set(normalizeSymbolCode(q.symbol), q);
    return map;
  }

  private botContextLabel(state: DemoUserState, botId?: string, snapshot?: string): string {
    if (snapshot) return snapshot;
    const bot = botId ? state.bots.find((b) => b.id === botId) : undefined;
    return bot
      ? formatWaBotContextLines({
          ...bot.config,
          serial: bot.serial,
          ...(bot.config.botType === 'SCALPING'
            ? { scalpingIndicatorLabel: scalpingPreset(bot.config.scalpingStrategyId).indicatorLabel }
            : {}),
        }).join('\n')
      : '';
  }

  private closePositionAt(
    state: DemoUserState,
    pos: OpenPosition,
    exitPrice: number,
    reason: ClosedTrade['reason'],
    quotes: Map<string, MarketQuote>,
    now: number
  ): ClosedTrade {
    const pnl = calculatePositionPnl(
      pos.symbol,
      pos.side,
      pos.lot,
      pos.entryPrice,
      exitPrice,
      this.quoteToUsdRate(pos.symbol, quotes)
    );
    const trade: ClosedTrade = {
      id: `${pos.id}-close-${randomUUID().slice(0, 6)}`,
      symbol: pos.symbol,
      side: pos.side,
      lot: pos.lot,
      entryPrice: pos.entryPrice,
      exitPrice,
      pnl,
      gridLevel: pos.gridLevel,
      openedAt: pos.openedAt,
      closedAt: now,
      reason,
      botId: pos.botId,
      ...(pos.strategyId ? { strategyId: pos.strategyId } : {}),
      ...(pos.waBotContext ? { waBotContext: pos.waBotContext } : {}),
      mode: 'demo',
    };
    // Idempotent close: a position already recorded as closed (retry /
    // double tick) must not credit balance or journal a second time.
    const existing = state.closedTrades.find((tr) => tr.id.startsWith(`${pos.id}-close-`));
    if (existing) return existing;
    state.balance = Number((state.balance + pnl).toFixed(2));
    state.closedTrades = [trade, ...state.closedTrades].slice(0, MAX_CLOSED_TRADES);
    for (const entry of state.scannerJournal || []) {
      if (entry.positionId === pos.id && entry.outcomePnl === undefined) {
        entry.outcomePnl = pnl;
        entry.outcomeReason = reason;
      }
    }
    if (pos.botId && pnl < 0) {
      const runtime = state.botRuntime[pos.botId] || {};
      runtime.lastLossAtMs = now;
      runtime.consecutiveLosses = (runtime.consecutiveLosses || 0) + 1;
      state.botRuntime[pos.botId] = runtime;
    } else if (pos.botId && pnl > 0) {
      const runtime = state.botRuntime[pos.botId] || {};
      runtime.consecutiveLosses = 0;
      state.botRuntime[pos.botId] = runtime;
    }
    return trade;
  }

  /** Manual close from the UI. Returns the closed trade or throws with a user-facing message. */
  async closePosition(uid: string, positionId: string): Promise<{ state: DemoUserState; trade: ClosedTrade }> {
    const state = this.ensureState(uid);
    const pos = state.openPositions.find((p) => p.id === positionId);
    if (!pos) throw new Error('Posisi demo tidak ditemukan di server (mungkin sudah tertutup).');
    const now = this.now();
    if (!getMarketSessionStatus(pos.symbol, now).isOpen) {
      throw new Error(`Pasar ${pos.symbol} sedang tutup. Posisi tidak dapat ditutup hingga pasar buka.`);
    }
    const quotes = await this.fetchQuotesMap([pos.symbol]);
    const q = quotes.get(normalizeSymbolCode(pos.symbol));
    const mark = q ? (pos.side === 'BUY' ? q.bid : q.ask) : pos.currentPrice;
    state.openPositions = state.openPositions.filter((p) => p.id !== positionId);
    const trade = this.closePositionAt(state, pos, mark, 'MANUAL_CLOSE', quotes, now);
    this.deps.notifyWaEvent?.(
      uid,
      'order_close',
      withWaBotContext(
        `${trade.symbol} ${trade.side} ${trade.lot} lot ${trade.pnl >= 0 ? '+' : '-'}$${Math.abs(trade.pnl).toFixed(2)} (tutup manual, demo)`,
        this.botContextLabel(state, trade.botId, trade.waBotContext)
      ),
      `demo-close-${trade.id}`
    );
    this.touch(state);
    this.persist();
    return { state, trade };
  }

  /** Kill switch demo part: stop all demo bots, close closable demo positions. */
  async killSwitch(uid: string): Promise<{ state: DemoUserState; closed: ClosedTrade[]; heldClosedMarket: number }> {
    const state = this.ensureState(uid);
    const now = this.now();
    for (const entry of state.scannerJournal || []) {
      if (entry.status === 'PENDING_APPROVAL') {
        entry.status = 'EXPIRED';
        entry.decidedAt = now;
      }
    }
    state.bots = [];
    state.botRuntime = {};
    const closable = state.openPositions.filter(
      (pos) => getMarketSessionStatus(pos.symbol, now).isOpen
    );
    const held = state.openPositions.filter(
      (pos) => !getMarketSessionStatus(pos.symbol, now).isOpen
    );
    const quotes = await this.fetchQuotesMap(closable.map((p) => p.symbol));
    const closed: ClosedTrade[] = [];
    for (const pos of closable) {
      const q = quotes.get(normalizeSymbolCode(pos.symbol));
      const mark = q ? (pos.side === 'BUY' ? q.bid : q.ask) : pos.currentPrice;
      const trade = this.closePositionAt(state, pos, mark, 'KILL_SWITCH', quotes, now);
      closed.push(trade);
      this.deps.notifyWaEvent?.(
        uid,
        'order_close',
        withWaBotContext(
          `${trade.symbol} ${trade.side} ${trade.lot} lot ${trade.pnl >= 0 ? '+' : '-'}$${Math.abs(trade.pnl).toFixed(2)} (kill switch, demo)`,
          this.botContextLabel(state, trade.botId, trade.waBotContext)
        ),
        `demo-close-${trade.id}`
      );
    }
    state.openPositions = held;
    this.touch(state);
    this.persist();
    return { state, closed, heldClosedMarket: held.length };
  }

  // --- engine tick ---------------------------------------------------------

  private async getCandlesCached(symbol: string, timeframe: Timeframe): Promise<Candle[]> {
    const key = `${symbol}|${timeframe}`;
    const cached = this.candleCache.get(key);
    if (cached && this.now() - cached.fetchedAt < CANDLE_CACHE_MS) return cached.candles;
    try {
      const candles = await this.deps.getCandles(symbol, timeframe, 200);
      if (candles.length > 0) {
        this.candleCache.set(key, { candles, fetchedAt: this.now() });
        return candles;
      }
    } catch {
      // fall through to stale cache
    }
    return cached?.candles || [];
  }

  async tickOnce(): Promise<void> {
    if (!this.leader || this.ticking) return;
    const activeUsers = Object.values(this.store.users).filter(
      (u) => u.openPositions.length > 0 || u.bots.some((b) => b.running)
    );
    if (activeUsers.length === 0) return;
    this.ticking = true;
    try {
      const now = this.now();
      const symbols = new Set<string>();
      for (const u of activeUsers) {
        for (const p of u.openPositions) symbols.add(p.symbol);
        for (const b of u.bots) if (b.running) symbols.add(b.config.symbol);
      }
      const [quotes, newsEvents] = await Promise.all([
        this.fetchQuotesMap(Array.from(symbols)),
        this.deps.getNewsEvents().catch(() => [] as NewsEvent[]),
      ]);

      let anyMutation = false;
      let anyMarkChange = false;
      const pushes: Array<{ uid: string; state: DemoUserState; trades: ClosedTrade[] }> = [];

      for (const state of activeUsers) {
        const result = await this.tickUser(state, quotes, newsEvents, now);
        if (result.mutated) anyMutation = true;
        if (result.markChanged) anyMarkChange = true;
        if (result.closed.length > 0) pushes.push({ uid: state.uid, state, trades: result.closed });
      }

      if (anyMutation || (anyMarkChange && now - this.lastPersistAt >= MARK_PERSIST_MS)) {
        this.persist();
      }

      for (const { uid, state, trades } of pushes) {
        const netPnl = trades.reduce((acc, t) => acc + t.pnl, 0);
        const reasonLabel = (t: ClosedTrade) =>
          t.reason === 'STOP_LOSS'
            ? 'SL'
            : t.reason === 'TP_HIT'
              ? 'TP'
              : t.reason === 'GRID_CYCLE'
                ? 'siklus GRID selesai'
                : t.reason === 'SMART_CLOSE'
                  ? 'smart protection'
                  : t.reason === 'MANUAL_CLOSE'
                    ? 'tutup manual'
                    : t.reason === 'KILL_SWITCH'
                      ? 'kill switch'
                      : 'tertutup';
        const lines = trades
          .slice(0, 3)
          .map((t) =>
            withWaBotContext(
              `${t.symbol} ${t.side} ${t.lot} lot ${t.pnl >= 0 ? '+' : '-'}$${Math.abs(t.pnl).toFixed(2)} (${reasonLabel(t)}, demo)`,
              this.botContextLabel(state, t.botId, t.waBotContext)
            )
          );
        if (trades.length > 3) lines.push(`+${trades.length - 3} order demo lain`);
        this.log(
          `demo order closed uid=${uid} count=${trades.length} net=${netPnl.toFixed(2)} — sending push`
        );
        await this.deps
          .sendPush(uid, {
            title:
              trades.length === 1
                ? 'Order demo tertutup'
                : `${trades.length} order demo tertutup (${netPnl >= 0 ? '+' : '-'}$${Math.abs(netPnl).toFixed(2)})`,
            body: lines.join('\n'),
            tag: `miratrade-demo-close-${uid}-${now}`,
            url: '/',
          })
          .catch(() => undefined);
      }
    } finally {
      this.ticking = false;
    }
  }

  private async tickUser(
    state: DemoUserState,
    quotes: Map<string, MarketQuote>,
    newsEvents: NewsEvent[],
    now: number
  ): Promise<{ mutated: boolean; markChanged: boolean; closed: ClosedTrade[] }> {
    let mutated = false;
    let markChanged = false;
    const closed: ClosedTrade[] = [];
    if (this.expireScannerApprovals(state, now)) mutated = true;
    if (await this.resolveScannerShadowOutcomes(state, now)) mutated = true;

    // 1) Mark-to-market & TP/SL for demo positions (port of the client effect).
    if (state.openPositions.length > 0) {
      const nextOpen: OpenPosition[] = [];
      for (const pos of state.openPositions) {
        if (!getMarketSessionStatus(pos.symbol, now).isOpen) {
          nextOpen.push(pos);
          continue;
        }
        const q = quotes.get(normalizeSymbolCode(pos.symbol));
        if (q?.marketOpen === false) {
          nextOpen.push(pos);
          continue;
        }
        const mark = q ? (pos.side === 'BUY' ? q.bid : q.ask) : pos.currentPrice;
        const abnormalSpike =
          pos.entryPrice > 0 &&
          mark > 0 &&
          Math.abs(mark - pos.entryPrice) / pos.entryPrice > 0.2 &&
          now - pos.openedAt < 120_000;
        if (abnormalSpike) {
          nextOpen.push(pos);
          continue;
        }
        const pnl = calculatePositionPnl(
          pos.symbol,
          pos.side,
          pos.lot,
          pos.entryPrice,
          mark,
          this.quoteToUsdRate(pos.symbol, quotes)
        );
        const hitSl =
          pos.stopLoss > 0 &&
          ((pos.side === 'BUY' && mark <= pos.stopLoss) ||
            (pos.side === 'SELL' && mark >= pos.stopLoss));
        const hitTp =
          pos.takeProfit > 0 &&
          ((pos.side === 'BUY' && mark >= pos.takeProfit) ||
            (pos.side === 'SELL' && mark <= pos.takeProfit));
        const gridMicroTimeStop =
          pos.strategyId === 'GRID_MICRO' && now - pos.openedAt >= 12 * 60 * 60_000;
        if (hitSl || hitTp || gridMicroTimeStop) {
          closed.push(
            this.closePositionAt(
              state, pos, mark,
              hitSl ? 'STOP_LOSS' : hitTp ? 'TP_HIT' : 'SMART_CLOSE',
              quotes, now
            )
          );
          mutated = true;
        } else {
          if (mark !== pos.currentPrice || pnl !== pos.unrealizedPnl) markChanged = true;
          nextOpen.push({ ...pos, currentPrice: mark, unrealizedPnl: pnl });
        }
      }
      state.openPositions = nextOpen;
    }

    // 1b) Maksimal Loss harian demo: P&L tertutup bot hari ini (WIB) +
    // floating posisi bot. Tercapai -> posisi bot ditutup, entry dilewati.
    // Posisi manual tanpa botId tidak dihitung/ditutup.
    let maxLossHit = false;
    {
      const gt = state.globalDailyTarget;
      if (gt.maxLossEnabled && normalizeMaxLoss(gt.maxLoss) > 0) {
        const startMs = startOfJakartaDayMs(now);
        const realized = state.closedTrades.reduce(
          (acc, tr) => (tr.botId && tr.closedAt >= startMs ? acc + tr.pnl : acc),
          0
        );
        const floating = state.openPositions.reduce(
          (acc, pos) => (pos.botId ? acc + Number(pos.unrealizedPnl || 0) : acc),
          0
        );
        const ev = evaluateDailyMaxLoss(gt, realized, floating);
        if (ev.hit) {
          maxLossHit = true;
          const stillOpen: OpenPosition[] = [];
          for (const pos of state.openPositions) {
            if (!pos.botId || !getMarketSessionStatus(pos.symbol, now).isOpen) {
              stillOpen.push(pos);
              continue;
            }
            const q = quotes.get(normalizeSymbolCode(pos.symbol));
            const mark = q ? (pos.side === 'BUY' ? q.bid : q.ask) : pos.currentPrice;
            closed.push(this.closePositionAt(state, pos, mark, 'MAX_LOSS', quotes, now));
            mutated = true;
          }
          state.openPositions = stillOpen;
          const dayKey = wibDayKey(now);
          if (state.maxLossNotifiedDayKey !== dayKey) {
            state.maxLossNotifiedDayKey = dayKey;
            mutated = true;
            this.deps.notifyWaEvent?.(
              state.uid,
              'bot_error',
              `Maksimal Loss harian demo tercapai (${ev.dailyPnl >= 0 ? '+' : '-'}$${Math.abs(ev.dailyPnl).toFixed(2)} dari batas -$${ev.limit.toFixed(2)}). Bot berhenti membuka posisi baru dan posisi bot ditutup. Reset besok 00.00 WIB.`,
              `demo-maxloss-${state.uid}-${dayKey}`
            );
          }
        }
      }
    }

    // 1c) Batas aktif EA (deadline) demo: pengingat 15 menit sekali,
    // lewat deadline tidak entry baru (tickBot), dan posisi bot hanya
    // ditutup bila pengguna memilih closeOnDeadline (idempoten per
    // deadline; pasar tutup = dicoba lagi tick berikut, jujur belum
    // tertutup). Tanpa pilihan itu posisi dibiarkan, TP/SL tetap jalan.
    for (const bot of state.bots) {
      if (!bot.running || !bot.config.activeUntilMs) continue;
      const runtime: DemoBotRuntime = state.botRuntime[bot.id] || {};
      state.botRuntime[bot.id] = runtime;
      const until = bot.config.activeUntilMs;
      if (deadlineReminderDue(bot.config, runtime.deadlineRemindedForMs, now)) {
        runtime.deadlineRemindedForMs = until;
        mutated = true;
        this.deps.notifyWaEvent?.(
          state.uid,
          'bot_error',
          `⏰ Bot demo ${bot.config.name} berhenti entry baru 15 menit lagi (deadline ${formatWibDateTime(until)}). Posisi terbuka ${bot.config.closeOnDeadline ? 'akan ditutup saat deadline sesuai pilihan Anda' : 'tidak ditutup paksa'}.`,
          `demo-deadline-remind-${state.uid}-${bot.id}-${until}`
        );
      }
      if (!botDeadlinePassed(bot.config, now)) continue;
      if (runtime.deadlineNotifiedForMs !== until) {
        runtime.deadlineNotifiedForMs = until;
        mutated = true;
        this.deps.notifyWaEvent?.(
          state.uid,
          'bot_error',
          `⏰ Deadline bot demo ${bot.config.name} lewat (${formatWibDateTime(until)}): tidak entry baru. ${bot.config.closeOnDeadline ? 'Posisi bot ditutup sesuai pilihan Anda.' : 'Posisi terbuka tidak ditutup paksa.'}`,
          `demo-deadline-passed-${state.uid}-${bot.id}-${until}`
        );
      }
      if (!bot.config.closeOnDeadline || runtime.deadlineCloseDoneForMs === until) continue;
      const own = state.openPositions.filter((pos) => pos.botId === bot.id);
      if (own.length === 0) {
        runtime.deadlineCloseDoneForMs = until;
        mutated = true;
        continue;
      }
      const stillOpen: OpenPosition[] = [];
      let allClosed = true;
      for (const pos of state.openPositions) {
        if (pos.botId !== bot.id) { stillOpen.push(pos); continue; }
        if (!getMarketSessionStatus(pos.symbol, now).isOpen) {
          stillOpen.push(pos);
          allClosed = false;
          continue;
        }
        const q = quotes.get(normalizeSymbolCode(pos.symbol));
        const mark = q ? (pos.side === 'BUY' ? q.bid : q.ask) : pos.currentPrice;
        closed.push(this.closePositionAt(state, pos, mark, 'SMART_CLOSE', quotes, now));
        mutated = true;
      }
      state.openPositions = stillOpen;
      if (allClosed) runtime.deadlineCloseDoneForMs = until;
    }

    // 2) Bot entries (port of the client multi-bot effect, demo branch only).
    const runningBots = state.bots.filter((b) => b.running);
    if (runningBots.length > 0 && !maxLossHit) {
      const todayStartMs = startOfJakartaDayMs(now);
      const demoDailyRealized = state.closedTrades.reduce(
        (acc, tr) => (tr.closedAt >= todayStartMs ? acc + tr.pnl : acc),
        0
      );
      const demoFloatingPnl = state.openPositions.reduce((sum, pos) => {
        const q = quotes.get(normalizeSymbolCode(pos.symbol));
        const mark = q ? (pos.side === 'BUY' ? q.bid : q.ask) : pos.currentPrice;
        return (
          sum +
          calculatePositionPnl(
            pos.symbol,
            pos.side,
            pos.lot,
            pos.entryPrice,
            mark,
            this.quoteToUsdRate(pos.symbol, quotes)
          )
        );
      }, 0);
      const demoDrawdownPct =
        demoFloatingPnl < 0 && state.balance > 0
          ? Number(((Math.abs(demoFloatingPnl) / state.balance) * 100).toFixed(2))
          : 0;

      for (const bot of runningBots) {
        const opened = await this.tickBot(state, bot, {
          quotes,
          newsEvents,
          now,
          todayStartMs,
          demoDailyRealized,
          demoDrawdownPct,
        });
        if (opened) mutated = true;
      }
    }

    if (mutated) this.touch(state);
    return { mutated, markChanged, closed };
  }

  private async tickBot(
    state: DemoUserState,
    bot: ActiveBot,
    ctx: {
      quotes: Map<string, MarketQuote>;
      newsEvents: NewsEvent[];
      now: number;
      todayStartMs: number;
      demoDailyRealized: number;
      demoDrawdownPct: number;
    }
  ): Promise<boolean> {
    const { quotes, newsEvents, now } = ctx;
    const botCfg = bot.config;
    // Deadline lewat: tidak entry baru di demo server.
    if (botDeadlinePassed(botCfg, now)) return false;
    const runtime: DemoBotRuntime = state.botRuntime[bot.id] || {};
    state.botRuntime[bot.id] = runtime;

    if (!getMarketSessionStatus(botCfg.symbol, now).isOpen) return false;
    const q = quotes.get(normalizeSymbolCode(botCfg.symbol));
    if (q?.marketOpen === false) return false;
    const botMeta = getSymbolMeta(botCfg.symbol, q?.mid);
    const symMid = q?.mid ?? botMeta.basePrice;
    const symSpread = q?.spreadPoints ?? botMeta.typicalSpreadPoints;
    const symBid =
      q?.bid ?? Number((symMid - (symSpread * botMeta.pointSize) / 2).toFixed(botMeta.decimals));
    const symAsk =
      q?.ask ?? Number((symMid + (symSpread * botMeta.pointSize) / 2).toFixed(botMeta.decimals));

    const botPositions = state.openPositions.filter(
      (p) => p.botId === bot.id || (!p.botId && p.symbol === botCfg.symbol)
    );

    // Anchor siklus terkunci & persisten: ditetapkan sekali saat bot
    // aktif/siklus baru, tidak bergerak mengikuti harga. Reset tengah
    // siklus hanya bila harga keluar melewati batas luar grid + 1
    // langkah tanpa posisi (demo tidak punya order pending broker).
    if (botPositions.length === 0 && runtime.hadOpenPos) {
      runtime.hadOpenPos = false;
      runtime.lastCycleCloseAt = now;
      runtime.cycleAnchor = symMid;
      delete runtime.cycleStep;
      runtime.cycleAnchorResetAt = now;
    } else if (botPositions.length > 0) {
      runtime.hadOpenPos = true;
      if (!runtime.cycleAnchor) runtime.cycleAnchor = botPositions[0].entryPrice;
    }
    if (botCfg.botType === 'GRID' && !runtime.cycleAnchor && symMid > 0) {
      runtime.cycleAnchor = symMid;
      runtime.cycleStep = computeProjectedGridLevels(botCfg, symMid, [], []).effectiveStepPrice;
    }
    if (
      botCfg.botType === 'GRID' &&
      runtime.cycleAnchor &&
      botPositions.length === 0 &&
      gridAnchorResetNeeded(
        runtime.cycleAnchor,
        symMid,
        runtime.cycleStep || botCfg.gridStepPoints * botMeta.pointSize,
        botCfg.gridLevels
      )
    ) {
      runtime.cycleAnchor = symMid;
      runtime.cycleAnchorResetAt = now;
    }

    // Per-account GLOBAL daily target (demo scope).
    const gt = state.globalDailyTarget;
    const globalTargetUsd =
      gt.unit === 'PCT'
        ? Number(((Math.max(1, state.balance) * Math.max(0.1, gt.pct)) / 100).toFixed(2))
        : Number(Math.max(1, gt.usd).toFixed(2));
    if (gt.enabled && globalTargetUsd > 0 && ctx.demoDailyRealized >= globalTargetUsd) {
      return false;
    }

    // Per-bot daily target via smart protection (bot's own realized PnL today).
    const botDailyRealized = state.closedTrades.reduce((acc, tr) => {
      if (tr.closedAt < ctx.todayStartMs) return acc;
      const sameBot = tr.botId === bot.id || (!tr.botId && tr.symbol === botCfg.symbol);
      return sameBot ? acc + tr.pnl : acc;
    }, 0);
    const botProtection = evaluateSmartProtection(
      botCfg,
      now,
      symSpread,
      ctx.demoDrawdownPct,
      newsEvents,
      botDailyRealized,
      state.balance
    );
    const scannerActive =
      botCfg.botType === 'SCALPING' &&
      botCfg.scannerEnabled !== false &&
      scannerAllowedForPlan(state.scannerPlan);
    if (botProtection.isLocked && !scannerActive) return false;

    // Sinyal masuk memakai candle timeframe bot ini, bukan TF chart.
    // Grid/TP/SL tetap berbasis harga tiap tick (3 detik). Bot lama yang
    // config-nya belum punya TF memakai runtime tercatat, lalu M15.
    const timeframe = botCfg.timeframe ?? runtime.timeframe ?? resolveBotTimeframe(botCfg);
    const baseCandles = await this.getCandlesCached(botCfg.symbol, timeframe);
    if (baseCandles.length < 30) return false;
    const lastC = baseCandles[baseCandles.length - 1];
    const liveCandles: Candle[] = [
      ...baseCandles.slice(0, -1),
      {
        ...lastC,
        close: symMid,
        high: Math.max(lastC.high, symMid),
        low: Math.min(lastC.low, symMid),
      },
    ];

    const openDemoPosition = (
      side: 'BUY' | 'SELL',
      lot: number,
      entry: number,
      gridLevel: number
    ): boolean => {
      const duplicate = state.openPositions.some(
        (p) =>
          p.botId === bot.id &&
          p.symbol === botCfg.symbol &&
          p.side === side &&
          p.gridLevel === gridLevel
      );
      if (duplicate || state.openPositions.length >= MAX_OPEN_POSITIONS) return false;
      // Batas order bot GRID: 2 sisi x tingkat (demo tanpa pending).
      // Sama seperti client real, supaya eksposur tidak melebihi
      // ringkasan risiko kartu bot.
      if (
        botCfg.botType === 'GRID' &&
        gridOrderLimitReached(
          botCfg,
          state.openPositions.filter((p) => p.botId === bot.id).length
        )
      ) {
        return false;
      }
      const { takeProfit, stopLoss } = computeOrderStops(botCfg, side, entry, lot);
      const positionId = `pos-${now}-${side}${gridLevel}-${randomUUID().slice(0, 8)}`;
      const waBotContext = formatWaBotContextLines({
        ...botCfg,
        serial: bot.serial,
        ...(botCfg.botType === 'SCALPING'
          ? { scalpingIndicatorLabel: scalpingPreset(botCfg.scalpingStrategyId).indicatorLabel }
          : {}),
      }).join('\n');
      state.openPositions.push({
        id: positionId,
        botId: bot.id,
        ...(botCfg.botType === 'SCALPING' && botCfg.scalpingStrategyId
          ? { strategyId: botCfg.scalpingStrategyId }
          : botCfg.strategyId
            ? { strategyId: botCfg.strategyId }
            : {}),
        ...(waBotContext ? { waBotContext } : {}),
        symbol: botCfg.symbol,
        side,
        lot,
        entryPrice: entry,
        currentPrice: entry,
        takeProfit,
        stopLoss,
        gridLevel,
        unrealizedPnl: 0,
        openedAt: now,
        mode: 'demo',
      });
      runtime.lastOrderAt = now;
      this.deps.notifyWaEvent?.(
        state.uid,
        'order_open',
        withWaBotContext(
          `${botCfg.symbol} ${side} ${lot} lot dibuka @ ${entry} (level ${gridLevel}, demo)`,
          waBotContext
        ),
        `demo-open-${positionId}`
      );
      this.log(
        `demo order opened uid=${state.uid} bot=${bot.id} ${botCfg.symbol} ${side} L${gridLevel} ${lot} lot @ ${entry} TP=${takeProfit} SL=${stopLoss}`
      );
      return true;
    };


    if (botCfg.botType === 'SCALPING') {
      const preset = scalpingPreset(botCfg.scalpingStrategyId);
      // GRID Micro level lanjutan: lot sama, SL/TP basket sama dengan
      // level awal, batas 4 level/eksposur, jeda + time-stop siklus.
      // Scanner hanya menilai entry awal siklus, bukan level lanjutan.
      if (preset.id === 'GRID_MICRO') {
        const own = state.openPositions
          .filter((pos) => pos.botId === bot.id)
          .sort((a, b) => a.openedAt - b.openedAt);
        if (own.length > 0) {
          if (botProtection.isLocked) return false;
          const first = own[0];
          const last = own[own.length - 1];
          const mark = first.side === 'BUY' ? symAsk : symBid;
          const stepDistance =
            (Math.abs(first.entryPrice - first.stopLoss) * GRID_MICRO_STEP_ATR_MULT) /
            GRID_MICRO_SL_ATR_MULT;
          const add = shouldAddGridMicroLevel({
            side: first.side,
            openLevels: own.length,
            lastEntryPrice: last.entryPrice,
            currentPrice: mark,
            stepDistance,
            lastOrderAtMs: runtime.lastOrderAt || last.openedAt,
            cycleOpenedAtMs: first.openedAt,
            nowMs: now,
          });
          const guardLevel = evaluateScalpingGuardrails({
            strategyId: preset.id,
            nowMs: now,
            openPositionsForBot: own.length,
            tradesTodayForBot: 0,
            dailyPnlUsd: botDailyRealized,
            balanceUsd: state.balance,
            maxDailyDrawdownPct: botCfg.maxDailyDrawdownPct,
            spreadPoints: symSpread,
            maxSpreadPoints: botCfg.maxSpreadPoints,
          });
          if (!add.allowed || !guardLevel.allowed) return false;
          if (state.openPositions.length >= MAX_OPEN_POSITIONS) return false;
          const positionId = `pos-${now}-${first.side}${own.length + 1}-${randomUUID().slice(0, 8)}`;
          const waBotContext = this.botContextLabel(state, bot.id);
          state.openPositions.push({
            id: positionId,
            botId: bot.id,
            strategyId: preset.id,
            ...(waBotContext ? { waBotContext } : {}),
            symbol: botCfg.symbol,
            side: first.side,
            lot: botCfg.baseVolumeLot,
            entryPrice: mark,
            currentPrice: mark,
            takeProfit: first.takeProfit,
            stopLoss: first.stopLoss,
            gridLevel: own.length + 1,
            unrealizedPnl: 0,
            openedAt: now,
            mode: 'demo',
          });
          runtime.lastOrderAt = now;
          this.deps.notifyWaEvent?.(
            state.uid,
            'order_open',
            withWaBotContext(
              `${botCfg.symbol} ${first.side} ${botCfg.baseVolumeLot} lot dibuka @ ${mark} (${preset.name} level ${own.length + 1}/4, lot sama, demo)`,
              waBotContext
            ),
            `demo-open-${positionId}`
          );
          this.log(
            `demo grid micro level ${own.length + 1} uid=${state.uid} bot=${bot.id} ${botCfg.symbol} ${first.side} @ ${mark}`
          );
          return true;
        }
      }
      const signal = latestScalpingSignal(preset.id, liveCandles, botCfg.entryFilter);
      if (!signal) return false;
      if (runtime.lastScalpingSignalBar === signal.barTime) return false;
      const ownPositions = state.openPositions.filter((pos) => pos.botId === bot.id);
      const closedToday = state.closedTrades.filter(
        (tr) => tr.botId === bot.id && tr.closedAt >= ctx.todayStartMs
      );
      const dayKey = new Date(ctx.todayStartMs).toISOString();
      const runtimeTrades =
        runtime.scalpingTradesDayKey === dayKey ? runtime.scalpingTradesToday || 0 : 0;
      const tradesToday = Math.max(runtimeTrades, closedToday.length + ownPositions.length);
      const guard = evaluateScalpingGuardrails({
        strategyId: preset.id,
        nowMs: now,
        openPositionsForBot: ownPositions.length,
        tradesTodayForBot: tradesToday,
        dailyPnlUsd: botDailyRealized,
        balanceUsd: state.balance,
        maxDailyDrawdownPct: botCfg.maxDailyDrawdownPct,
        lastLossAtMs: runtime.lastLossAtMs,
        consecutiveLosses: runtime.consecutiveLosses,
        spreadPoints: symSpread,
        maxSpreadPoints: botCfg.maxSpreadPoints,
        entryFilter: botCfg.entryFilter,
      });
      const softGuardOnly = guard.reasons.every(
        (r) => r.startsWith('Spread') || r.startsWith('Di luar sesi') || r.startsWith('Batas rugi harian')
      );
      if (!guard.allowed && (!scannerActive || !softGuardOnly)) {
        runtime.lastScalpingSignalBar = signal.barTime;
        return false;
      }
      if (runtime.pendingScannerEntryId) {
        runtime.lastScalpingSignalBar = signal.barTime;
        return false;
      }
      runtime.lastScalpingSignalBar = signal.barTime;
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
      const riskUsd = Math.abs(
        calculatePositionPnl(
          botCfg.symbol,
          signal.side,
          lot,
          entryPrice,
          stopLoss,
          this.quoteToUsdRate(botCfg.symbol, quotes)
        )
      );

      const openScalping = (): string | null => {
        if (state.openPositions.some((pos) => pos.botId === bot.id)) return null;
        if (state.openPositions.length >= MAX_OPEN_POSITIONS) return null;
        const positionId = `pos-${now}-${signal.side}1-${randomUUID().slice(0, 8)}`;
        const waBotContext = this.botContextLabel(state, bot.id);
        state.openPositions.push({
          id: positionId,
          botId: bot.id,
          strategyId: preset.id,
          ...(waBotContext ? { waBotContext } : {}),
          symbol: botCfg.symbol,
          side: signal.side,
          lot,
          entryPrice,
          currentPrice: entryPrice,
          takeProfit,
          stopLoss,
          gridLevel: 1,
          unrealizedPnl: 0,
          openedAt: now,
          mode: 'demo',
        });
        runtime.lastOrderAt = now;
        runtime.scalpingTradesDayKey = dayKey;
        runtime.scalpingTradesToday = tradesToday + 1;
        this.deps.notifyWaEvent?.(
          state.uid,
          'order_open',
          withWaBotContext(
            `${botCfg.symbol} ${signal.side} ${lot} lot dibuka @ ${entryPrice} (${preset.name}, demo)`,
            waBotContext
          ),
          `demo-open-${positionId}`
        );
        this.log(
          `demo scalping opened uid=${state.uid} bot=${bot.id} ${preset.id} ${botCfg.symbol} ${signal.side} ${lot} lot @ ${entryPrice} TP=${takeProfit} SL=${stopLoss}`
        );
        return positionId;
      };

      if (!scannerActive) {
        if (botProtection.isLocked) return false;
        return Boolean(openScalping());
      }

      // Mira AI Scanner Pro: nilai sebelum posisi dibuka.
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
      if (annotation.pattern && annotation.pattern.points.length < 2) annotation.pattern = null;
      const mode = normalizeScannerMode(botCfg.scannerMode);
      let entry: ScannerJournalEntry;
      try {
        const higherTf: Timeframe =
          timeframe === 'M1' || timeframe === 'M5'
            ? 'M15'
            : timeframe === 'M15'
              ? 'H1'
              : 'H4';
        const higherCandles = await this.getCandlesCached(botCfg.symbol, higherTf).catch(
          () => [] as Candle[]
        );
        const result = evaluateScanner({
          strategyId: preset.id,
          symbol: botCfg.symbol,
          side: signal.side,
          candles: liveCandles,
          higherCandles: higherCandles.length >= 55 ? higherCandles : undefined,
          spreadPoints: symSpread,
          maxSpreadPoints: botCfg.maxSpreadPoints,
          newsEvents,
          nowMs: now,
          otherPositions: state.openPositions
            .filter((pos) => pos.botId !== bot.id)
            .map((pos) => ({ symbol: pos.symbol, side: pos.side })),
          dailyPnlUsd: botDailyRealized,
          balanceUsd: state.balance,
          maxDailyDrawdownPct: botCfg.maxDailyDrawdownPct,
          riskUsd,
        });
        const heldByProtection = botProtection.isLocked;
        const status: ScannerJournalEntry['status'] =
          mode === 'APPROVAL' && !heldByProtection && guard.allowed
            ? 'PENDING_APPROVAL'
            : result.passed && !heldByProtection && guard.allowed
              ? 'PASSED'
              : 'HELD';
        entry = {
          id: `scan-${now}-${bot.id}-${signal.barTime}`,
          botId: bot.id,
          botName: botCfg.name,
          strategyId: preset.id,
          strategyName: preset.name,
          symbol: botCfg.symbol,
          timeframe,
          side: signal.side,
          mode,
          status,
          score: result.score,
          checks: result.checks,
          reasons: [
            signal.reason,
            ...result.reasons,
            ...guard.reasons,
            ...(heldByProtection
              ? [`Pengaman bot aktif (${botProtection.reasonCode}${botProtection.activeEventTitle ? `: ${botProtection.activeEventTitle}` : ''}), sinyal ditahan.`]
              : []),
          ],
          entryPrice,
          stopLoss,
          takeProfit,
          lot,
          riskUsd: Number(riskUsd.toFixed(2)),
          executionMode: 'demo',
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
          botName: botCfg.name,
          strategyId: preset.id,
          strategyName: preset.name,
          symbol: botCfg.symbol,
          timeframe,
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
          executionMode: 'demo',
          signalBarTime: signal.barTime,
          createdAt: now,
          candles: snapshot,
          annotation,
        };
      }
      state.scannerJournal = [entry, ...(state.scannerJournal || [])].slice(0, 100);
      if (entry.status === 'PENDING_APPROVAL') runtime.pendingScannerEntryId = entry.id;
      const waOutcome = this.deps.notifyScannerEvent?.(state.uid, entry, (result) => {
        this.updateScannerWaStatus(
          state.uid,
          entry.id,
          result.ok ? 'SENT' : 'FAILED',
          result.ok ? undefined : result.message
        );
      });
      // Hasil akhir sinkron (SENT/FAILED) tidak ditimpa status antrean.
      if (waOutcome?.status && entry.waStatus !== 'SENT' && entry.waStatus !== 'FAILED') {
        entry.waStatus = waOutcome.status;
        entry.waError = waOutcome.error;
      }
      void this.deps
        .sendPush(state.uid, {
          title: `Mira AI Scanner Pro — ${entry.status === 'PASSED' ? 'Sinyal Lolos' : entry.status === 'PENDING_APPROVAL' ? 'Menunggu Persetujuan' : 'Sinyal Ditahan'}`,
          body: `${preset.name} ${botCfg.symbol} ${timeframe} ${signal.side} skor kualitas sinyal ${entry.score}/100 (demo). Buka MiraTrade untuk chart B Lengkap dan alasannya.`,
          tag: `miratrade-scanner-${entry.id}`,
          url: '/',
        })
        .catch(() => undefined);
      if (mode === 'INFO' && entry.status !== 'ERROR' && !botProtection.isLocked && guard.allowed) {
        const positionId = openScalping();
        if (positionId) entry.positionId = positionId;
        return true;
      }
      if (entry.status === 'PASSED') {
        const positionId = openScalping();
        if (positionId) entry.positionId = positionId;
        return true;
      }
      return true;
    }

    if (botCfg.botType === 'CUSTOM') {
      const rule = botCfg.customRule || DEFAULT_CUSTOM_RULE;
      const customState = getLatestCustomIndicatorState(liveCandles, rule, botMeta.decimals);
      const maxPos = Math.max(1, Math.min(5, rule.maxPositions || 1));
      const lastOrderAt = runtime.lastOrderAt || 0;
      if (
        customState.signal &&
        customState.confirmedBarTime > 0 &&
        botPositions.length < maxPos &&
        runtime.lastCustomSignalBar !== customState.confirmedBarTime &&
        now - lastOrderAt >= CUSTOM_COOLDOWN_MS
      ) {
        runtime.lastCustomSignalBar = customState.confirmedBarTime;
        const entry = customState.signal === 'BUY' ? symAsk : symBid;
        return openDemoPosition(
          customState.signal,
          botCfg.baseVolumeLot,
          entry,
          botPositions.length + 1
        );
      }
      return false;
    }

    // GRID BOT: wait for a genuine multi-factor setup before a new cycle.
    if (botPositions.length === 0) {
      const lastCloseAt = runtime.lastCycleCloseAt || 0;
      if (now - lastCloseAt < CYCLE_COOLDOWN_MS) return false;
      const analysis = analyzeMarketForEntry(botCfg, liveCandles, symMid);
      const firstProjection = computeProjectedGridLevels(
        botCfg,
        symMid,
        liveCandles,
        [],
        runtime.cycleAnchor,
        runtime.cycleStep
      );
      const touchedLevel = firstProjection.levels
        .filter((lvl) => lvl.level === 1)
        .find(
          (lvl) =>
            (lvl.side === 'BUY' && symAsk <= lvl.price) ||
            (lvl.side === 'SELL' && symBid >= lvl.price)
        );
      const entrySignal = analysis.signal || touchedLevel?.side || null;
      if (!entrySignal) return false;
      const entry = entrySignal === 'BUY' ? symAsk : symBid;
      const opened = openDemoPosition(entrySignal, botCfg.orderPerLevelLot, entry, 1);
      if (opened) {
        if (!runtime.cycleAnchor) runtime.cycleAnchor = entry;
        runtime.hadOpenPos = true;
      }
      return opened;
    }

    // Subsequent grid levels: cooldown, volatility check, locked anchor, spacing.
    const lastOrderAt = runtime.lastOrderAt || 0;
    if (now - lastOrderAt < GRID_LEVEL_COOLDOWN_MS) return false;
    const cycleAnalysis = analyzeMarketForEntry(botCfg, liveCandles, symMid);
    if (cycleAnalysis.regime === 'HIGH_VOLATILITY') return false;

    const botProjection = computeProjectedGridLevels(
      botCfg,
      symMid,
      liveCandles,
      botPositions,
      runtime.cycleAnchor,
      runtime.cycleStep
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
      return openDemoPosition(lvl.side, lvl.lot, entry, lvl.level);
    }
    return false;
  }
}
