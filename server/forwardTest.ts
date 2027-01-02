// ---------------------------------------------------------------------------
// Forward test demo otomatis EA scalping aktif (27 Des 2026) + shadow
// forward demo Mira Gold Breakout SR (persetujuan pengguna 2 Jan 2027).
//
// Server menjalankan EA scalping aktif + EA shadow dalam mode demo
// terus-menerus pada
// pair/timeframe/sesi bawaan katalog, memakai engine scalping yang sama
// dengan demo pengguna/backtest. Ini akun demo SISTEM untuk data riwayat
// publik dashboard performa — bukan akun/saldo pengguna, tidak ada order
// real, lot tetap kecil, tanpa martingale.
//
// Efisiensi Railway: tick 60 detik (candle M5), sinyal hanya dinilai
// pada candle tertutup baru per EA, candle di-cache per simbol, dan
// hanya 2 simbol (XAUUSD/EURUSD) yang diambil. TP/SL dicek tiap tick
// dari quote yang sama.
//
// Persistensi: satu JSON di dataDir yang sama dengan demo engine
// (Railway Volume), tulis atomik tmp+rename, leader lock heartbeat
// sendiri supaya redeploy overlap tidak mengeksekusi dobel.
// ---------------------------------------------------------------------------

import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { calculatePositionPnl, evaluateSmartProtection } from '../src/engine/gridEngine.ts';
import {
  GRID_MICRO_SL_ATR_MULT,
  GRID_MICRO_STEP_ATR_MULT,
  ACTIVE_SCALPING_PRESETS,
  FORWARD_TEST_PRESETS,
  SHADOW_FORWARD_PRESETS,
  SCALPING_PRESETS,
  evaluateScalpingGuardrails,
  latestScalpingSignal,
  shouldAddGridMicroLevel,
  type ScalpingPreset,
} from '../src/engine/scalping.ts';
import {
  aggregateEaPerformance,
  evaluateShadowForward,
  type EaPerformance,
  type ForwardTradeRecord,
  type ShadowEvaluation,
} from '../src/engine/eaAnalytics.ts';
import { getMarketSessionStatus } from '../src/utils/marketHours.ts';
import {
  getSymbolMeta,
  normalizeSymbolCode,
  type BotConfig,
  type Candle,
  type MarketQuote,
  type NewsEvent,
  type ScalpingStrategyId,
  type Timeframe,
} from '../src/types/trading.ts';
import { startOfJakartaDayMs } from './demoEngine.ts';

export const FORWARD_TEST_LOT = 0.01;
export const FORWARD_TEST_BALANCE_USD = 10_000;
export const FORWARD_TEST_MAX_DAILY_DRAWDOWN_PCT = 3;
export const FORWARD_TEST_MAX_SPREAD_POINTS = 60;
/** Posisi scalping yang tidak menyentuh TP/SL 12 jam ditutup TIME_STOP. */
export const FORWARD_TEST_MAX_HOLD_MS = 12 * 60 * 60_000;
const MAX_TRADES_KEPT = 5000;
const LOCK_STALE_MS = 90_000;
const LOCK_HEARTBEAT_MS = 20_000;
const CANDLE_CACHE_MS = 55_000;

export interface ForwardOpenPosition {
  id: string;
  strategyId: ScalpingStrategyId;
  symbol: string;
  side: 'BUY' | 'SELL';
  lot: number;
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  riskUsd: number;
  openedAt: number;
  signalBarTime: number;
}

interface ForwardEaState {
  lastSignalBar?: number;
  tradesDayKey?: string;
  tradesToday?: number;
  lastLossAtMs?: number;
  consecutiveLosses?: number;
  openPosition?: ForwardOpenPosition | null;
  /** GRID Micro: sampai 4 level; EA lain selalu 0/1 posisi. */
  openPositions?: ForwardOpenPosition[];
  lastEvaluatedAt?: number;
  lastError?: string;
  /** Shadow: kapan hitungan dari nol mulai (tick pertama sesudah deploy). */
  shadowStartedAt?: number;
  /** Shadow: tick server terakhir yang mengevaluasi EA ini. */
  lastShadowTickAt?: number;
}

interface ForwardStoreFile {
  schema: 1;
  startedAt: number;
  lastTickAt?: number;
  lastEvaluatedAt?: number;
  eas: Record<string, ForwardEaState>;
  trades: ForwardTradeRecord[];
}

export interface ForwardTestDeps {
  dataDir: string;
  persistent: boolean;
  getQuotes: (symbols: string[]) => Promise<MarketQuote[]>;
  getCandles: (symbol: string, timeframe: Timeframe, limit: number) => Promise<Candle[]>;
  getNewsEvents: () => Promise<NewsEvent[]>;
  tickMs?: number;
  now?: () => number;
  log?: (msg: string) => void;
}

export interface ForwardTestStatus {
  running: boolean;
  leader: boolean;
  persistent: boolean;
  startedAt: number;
  lastTickAt: number | null;
  lastEvaluatedAt: number | null;
  activeEaCount: number;
  shadowEaCount: number;
  forwardEaCount: number;
  shadow: {
    strategyId: ScalpingStrategyId;
    name: string;
    startedAt: number | null;
    lastTickAt: number | null;
    lastEvaluatedAt: number | null;
    closedTrades: number;
    evaluation: ShadowEvaluation;
  } | null;
  openPositionCount: number;
  closedTradeCount: number;
  tickMs: number;
  lot: number;
  balanceUsd: number;
}

function protectionConfig(preset: ScalpingPreset): BotConfig {
  return {
    id: `forward-${preset.id}`,
    name: preset.name,
    botType: 'SCALPING',
    scalpingStrategyId: preset.id,
    symbol: preset.defaultSymbol,
    timeframe: preset.defaultTimeframe,
    direction: 'NEUTRAL',
    baseVolumeLot: FORWARD_TEST_LOT,
    strategyMode: 'CUSTOM',
    dynamicGridEnabled: false,
    gridLevels: 1,
    orderPerLevelLot: FORWARD_TEST_LOT,
    gridStepPoints: 250,
    takeProfitPoints: 350,
    stopLossPoints: 600,
    stopLossPercent: 8,
    smartProtectionEnabled: true,
    highImpactEnabled: true,
    highImpactBeforeMin: 10,
    highImpactAfterMin: 40,
    medImpactEnabled: true,
    medImpactBeforeMin: 5,
    medImpactAfterMin: 20,
    noTradingWindowEnabled: true,
    noTradingBeforeMin: 30,
    noTradingAfterMin: 30,
    maxDailyDrawdownPct: FORWARD_TEST_MAX_DAILY_DRAWDOWN_PCT,
    maxSpreadPoints: FORWARD_TEST_MAX_SPREAD_POINTS,
    dailyTargetEnabled: false,
    dailyTargetUnit: 'USD',
    dailyTargetUsd: 50,
    dailyTargetPct: 5,
  } as BotConfig;
}

export class ForwardTestEngine {
  private deps: ForwardTestDeps;
  private store: ForwardStoreFile;
  private storePath: string;
  private lockPath: string;
  private instanceId = randomUUID();
  private leader = false;
  private tickTimer: ReturnType<typeof setInterval> | null = null;
  private heartbeatTimer: ReturnType<typeof setInterval> | null = null;
  private ticking = false;
  private lastLoadedMtimeMs = 0;
  private candleCache = new Map<string, { candles: Candle[]; fetchedAt: number }>();

  constructor(deps: ForwardTestDeps) {
    this.deps = deps;
    this.storePath = path.join(deps.dataDir, 'forward-test-state.json');
    this.lockPath = path.join(deps.dataDir, 'forward-test.lock.json');
    this.store = {
      schema: 1,
      startedAt: this.now(),
      eas: {},
      trades: [],
    };
  }

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  private log(msg: string): void {
    (this.deps.log || console.log)(`[forward-test] ${msg}`);
  }

  get tickMs(): number {
    return Math.min(300_000, Math.max(5_000, this.deps.tickMs || 60_000));
  }

  isLeader(): boolean {
    return this.leader;
  }

  start(): void {
    fs.mkdirSync(this.deps.dataDir, { recursive: true });
    this.loadStore(true);
    this.tryAcquireLock();
    this.heartbeatTimer = setInterval(() => {
      if (this.leader) this.writeLock();
      else {
        this.tryAcquireLock();
        if (!this.leader) this.loadStore(false);
      }
    }, LOCK_HEARTBEAT_MS);
    this.heartbeatTimer.unref?.();
    this.tickTimer = setInterval(() => {
      void this.tickOnce().catch((err) => {
        this.log(`tick error: ${err instanceof Error ? err.message : String(err)}`);
      });
    }, this.tickMs);
    this.tickTimer.unref?.();
    // Tick pertama segera supaya status kesehatan langsung terbaca.
    void this.tickOnce().catch(() => undefined);
    this.log(
      `started (leader=${this.leader}, persistent=${this.deps.persistent}, trades=${this.store.trades.length}, tickMs=${this.tickMs})`
    );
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
        // lock sudah hilang
      }
      this.leader = false;
    }
  }

  private writeLock(): void {
    try {
      fs.writeFileSync(
        this.lockPath,
        JSON.stringify({ instanceId: this.instanceId, pid: process.pid, heartbeatAt: this.now() })
      );
    } catch {
      // best effort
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
        this.log('taking over stale forward-test lock');
      }
      this.leader = true;
      this.writeLock();
      this.loadStore(true);
    } catch (err) {
      this.log(`lock error: ${err instanceof Error ? err.message : String(err)}`);
    }
  }

  private loadStore(force: boolean): void {
    try {
      if (!fs.existsSync(this.storePath)) return;
      const stat = fs.statSync(this.storePath);
      if (!force && stat.mtimeMs <= this.lastLoadedMtimeMs) return;
      const parsed = JSON.parse(fs.readFileSync(this.storePath, 'utf8')) as ForwardStoreFile;
      if (parsed && parsed.schema === 1 && Array.isArray(parsed.trades)) {
        this.store = {
          schema: 1,
          startedAt: Number(parsed.startedAt) || this.now(),
          lastTickAt: parsed.lastTickAt,
          lastEvaluatedAt: parsed.lastEvaluatedAt,
          eas: parsed.eas && typeof parsed.eas === 'object' ? parsed.eas : {},
          trades: parsed.trades.slice(-MAX_TRADES_KEPT),
        };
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
    try {
      this.lastLoadedMtimeMs = fs.statSync(this.storePath).mtimeMs;
    } catch {
      // ignore
    }
  }

  private eaState(id: ScalpingStrategyId): ForwardEaState {
    if (!this.store.eas[id]) this.store.eas[id] = { openPosition: null };
    return this.store.eas[id];
  }

  getStatus(): ForwardTestStatus {
    if (!this.leader) this.loadStore(false);
    const openPositionCount = SCALPING_PRESETS.reduce(
      (acc, p) => acc + this.openPositionsOf(p.id).length,
      0
    );
    return {
      running: this.leader,
      leader: this.leader,
      persistent: this.deps.persistent,
      startedAt: this.store.startedAt,
      lastTickAt: this.store.lastTickAt ?? null,
      lastEvaluatedAt: this.store.lastEvaluatedAt ?? null,
      activeEaCount: ACTIVE_SCALPING_PRESETS.length,
      shadowEaCount: SHADOW_FORWARD_PRESETS.length,
      forwardEaCount: FORWARD_TEST_PRESETS.length,
      shadow: this.shadowStatus(),
      openPositionCount,
      closedTradeCount: this.store.trades.length,
      tickMs: this.tickMs,
      lot: FORWARD_TEST_LOT,
      balanceUsd: FORWARD_TEST_BALANCE_USD,
    };
  }

  /** Status shadow forward demo (dari nol sejak tick pertama deploy). */
  shadowStatus(nowMs = this.now()): ForwardTestStatus['shadow'] {
    const preset = SHADOW_FORWARD_PRESETS[0];
    if (!preset) return null;
    const state = this.store.eas[preset.id];
    const row = aggregateEaPerformance(this.store.trades, nowMs).find(
      (r) => r.strategyId === preset.id
    );
    return {
      strategyId: preset.id,
      name: preset.name,
      startedAt: state?.shadowStartedAt ?? null,
      lastTickAt: state?.lastShadowTickAt ?? null,
      lastEvaluatedAt: state?.lastEvaluatedAt ?? null,
      closedTrades: row?.closedOrders ?? 0,
      evaluation: evaluateShadowForward({
        closedTrades: row?.closedOrders ?? 0,
        startedAt: state?.shadowStartedAt ?? null,
        nowMs,
        profitFactor: row?.profitFactor ?? null,
        avgR: row?.avgR ?? null,
        maxDrawdownR: row?.maxDrawdownR ?? 0,
      }),
    };
  }

  /** Dashboard performa + posisi terbuka per EA (riwayat demo sistem). */
  getDashboard(nowMs = this.now()): {
    status: ForwardTestStatus;
    performance: Array<
      EaPerformance & {
        openPosition: ForwardOpenPosition | null;
        lastEvaluatedAt: number | null;
        shadowStartedAt: number | null;
        evaluation: ShadowEvaluation | null;
      }
    >;
    recentTrades: ForwardTradeRecord[];
  } {
    if (!this.leader) this.loadStore(false);
    const shadow = this.shadowStatus(nowMs);
    const performance = aggregateEaPerformance(this.store.trades, nowMs).map((row) => ({
      ...row,
      openPosition: this.openPositionsOf(row.strategyId)[0] ?? null,
      openPositions: this.openPositionsOf(row.strategyId),
      lastEvaluatedAt: this.store.eas[row.strategyId]?.lastEvaluatedAt ?? null,
      shadowStartedAt: row.shadow ? (shadow?.startedAt ?? null) : null,
      evaluation: row.shadow ? (shadow?.evaluation ?? null) : null,
    }));
    return {
      status: this.getStatus(),
      performance,
      recentTrades: [...this.store.trades].slice(-30).reverse(),
    };
  }

  /** Posisi terbuka satu EA (migrasi state lama openPosition tunggal). */
  openPositionsOf(id: ScalpingStrategyId): ForwardOpenPosition[] {
    const state = this.store.eas[id];
    if (!state) return [];
    if (Array.isArray(state.openPositions)) return state.openPositions;
    return state.openPosition ? [state.openPosition] : [];
  }

  private setOpenPositions(id: ScalpingStrategyId, positions: ForwardOpenPosition[]): void {
    const state = this.eaState(id);
    state.openPositions = positions;
    state.openPosition = positions[0] ?? null;
  }

  /** Data ringkasan harian: EA forward test terbaik/terburuk hari itu. */
  getDailySummaryData(dayStartMs: number, dayEndMs: number): {
    closedToday: number;
    netPnlToday: number;
    best: { strategyId: ScalpingStrategyId; name: string; orders: number; netPnl: number } | null;
    worst: { strategyId: ScalpingStrategyId; name: string; orders: number; netPnl: number } | null;
  } {
    if (!this.leader) this.loadStore(false);
    const today = this.store.trades.filter(
      (t) => t.closedAt >= dayStartMs && t.closedAt < dayEndMs
    );
    const byEa = new Map<string, { orders: number; netPnl: number }>();
    for (const t of today) {
      const row = byEa.get(t.strategyId) || { orders: 0, netPnl: 0 };
      row.orders += 1;
      row.netPnl += t.pnl;
      byEa.set(t.strategyId, row);
    }
    const rows = Array.from(byEa.entries()).map(([strategyId, row]) => ({
      strategyId: strategyId as ScalpingStrategyId,
      name: SCALPING_PRESETS.find((p) => p.id === strategyId)?.name || strategyId,
      orders: row.orders,
      netPnl: Number(row.netPnl.toFixed(2)),
    }));
    rows.sort((a, b) => b.netPnl - a.netPnl);
    return {
      closedToday: today.length,
      netPnlToday: Number(today.reduce((acc, t) => acc + t.pnl, 0).toFixed(2)),
      best: rows[0] ?? null,
      worst: rows.length > 1 ? rows[rows.length - 1] : null,
    };
  }

  private async getCandlesCached(symbol: string, timeframe: Timeframe): Promise<Candle[]> {
    const key = `${symbol}|${timeframe}`;
    const cached = this.candleCache.get(key);
    if (cached && this.now() - cached.fetchedAt < CANDLE_CACHE_MS) return cached.candles;
    try {
      const candles = await this.deps.getCandles(symbol, timeframe, 320);
      if (candles.length > 0) {
        this.candleCache.set(key, { candles, fetchedAt: this.now() });
        return candles;
      }
    } catch {
      // pakai cache lama bila ada
    }
    return cached?.candles || [];
  }

  private closePosition(
    preset: ScalpingPreset,
    state: ForwardEaState,
    exitPrice: number,
    reason: ForwardTradeRecord['reason'],
    now: number,
    posArg?: ForwardOpenPosition
  ): void {
    const pos = posArg || state.openPosition;
    if (!pos) return;
    const pnl = calculatePositionPnl(pos.symbol, pos.side, pos.lot, pos.entryPrice, exitPrice);
    const trade: ForwardTradeRecord = {
      id: `${pos.id}-close`,
      strategyId: preset.id,
      symbol: pos.symbol,
      timeframe: preset.defaultTimeframe,
      side: pos.side,
      lot: pos.lot,
      entryPrice: pos.entryPrice,
      exitPrice,
      pnl,
      rMultiple: pos.riskUsd > 0 ? Number((pnl / pos.riskUsd).toFixed(3)) : 0,
      openedAt: pos.openedAt,
      closedAt: now,
      reason,
    };
    // Anti-dobel: id trade sama tidak pernah tercatat dua kali.
    if (!this.store.trades.some((t) => t.id === trade.id)) {
      this.store.trades.push(trade);
      this.store.trades = this.store.trades.slice(-MAX_TRADES_KEPT);
    }
    if (pnl < 0) {
      state.lastLossAtMs = now;
      state.consecutiveLosses = (state.consecutiveLosses || 0) + 1;
    } else {
      state.consecutiveLosses = 0;
    }
    this.setOpenPositions(
      preset.id,
      this.openPositionsOf(preset.id).filter((p) => p.id !== pos.id)
    );
    this.log(
      `closed ${preset.id} ${pos.symbol} ${pos.side} pnl=${pnl.toFixed(2)} (${reason}, demo sistem)`
    );
  }

  async tickOnce(): Promise<void> {
    if (!this.leader || this.ticking) return;
    this.ticking = true;
    try {
      const now = this.now();
      this.store.lastTickAt = now;
      const symbols = [...new Set(FORWARD_TEST_PRESETS.map((p) => p.defaultSymbol))];
      const [quotesRaw, newsEvents] = await Promise.all([
        this.deps.getQuotes(symbols).catch(() => [] as MarketQuote[]),
        this.deps.getNewsEvents().catch(() => [] as NewsEvent[]),
      ]);
      const quotes = new Map(
        quotesRaw.map((q) => [normalizeSymbolCode(q.symbol), q] as const)
      );
      const todayStartMs = startOfJakartaDayMs(now);
      const dayKey = new Date(todayStartMs).toISOString();
      let evaluated = false;

      for (const preset of FORWARD_TEST_PRESETS) {
        const state = this.eaState(preset.id);
        if (preset.shadowForward) {
          // Hitungan shadow mulai dari nol pada tick pertama sesudah
          // deploy ini; state lama tidak punya entri EA ini.
          if (!state.shadowStartedAt) {
            state.shadowStartedAt = now;
            this.log(
              `shadow ${preset.id} mulai dari nol (demo sistem, bukan katalog, Autopilot dilarang)`
            );
          }
          state.lastShadowTickAt = now;
        }
        try {
          const symbol = preset.defaultSymbol;
          const q = quotes.get(normalizeSymbolCode(symbol));
          const meta = getSymbolMeta(symbol, q?.mid);
          const mid = q?.mid ?? meta.basePrice;
          const spread = q?.spreadPoints ?? meta.typicalSpreadPoints;
          const bid = q?.bid ?? mid - (spread * meta.pointSize) / 2;
          const ask = q?.ask ?? mid + (spread * meta.pointSize) / 2;
          const marketOpen =
            getMarketSessionStatus(symbol, now).isOpen && q?.marketOpen !== false;

          // 1) TP/SL/time-stop posisi terbuka (GRID Micro: semua level
          // berbagi SL/TP basket yang sama, tertutup bersama).
          if (marketOpen) {
            for (const pos of [...this.openPositionsOf(preset.id)]) {
              const mark = pos.side === 'BUY' ? bid : ask;
              const hitSl =
                pos.side === 'BUY' ? mark <= pos.stopLoss : mark >= pos.stopLoss;
              const hitTp =
                pos.side === 'BUY' ? mark >= pos.takeProfit : mark <= pos.takeProfit;
              if (hitSl || hitTp) {
                this.closePosition(preset, state, mark, hitSl ? 'STOP_LOSS' : 'TP_HIT', now, pos);
              } else if (now - pos.openedAt >= FORWARD_TEST_MAX_HOLD_MS) {
                this.closePosition(preset, state, mark, 'TIME_STOP', now, pos);
              }
            }
          }

          // 1b) GRID Micro: tambah level lot sama bila harga melawan
          // satu step, batas 4 level/eksposur, jeda + time-stop siklus.
          const openNow = this.openPositionsOf(preset.id);
          if (preset.id === 'GRID_MICRO' && marketOpen && openNow.length > 0) {
            const first = openNow[0];
            const last = openNow[openNow.length - 1];
            const mark = first.side === 'BUY' ? ask : bid;
            const stepDistance =
              (Math.abs(first.entryPrice - first.stopLoss) * GRID_MICRO_STEP_ATR_MULT) /
              GRID_MICRO_SL_ATR_MULT;
            const add = shouldAddGridMicroLevel({
              side: first.side,
              openLevels: openNow.length,
              lastEntryPrice: last.entryPrice,
              currentPrice: mark,
              stepDistance,
              lastOrderAtMs: last.openedAt,
              cycleOpenedAtMs: first.openedAt,
              nowMs: now,
            });
            const dailyPnlGrid = this.store.trades
              .filter((t) => t.strategyId === preset.id && t.closedAt >= todayStartMs)
              .reduce((acc, t) => acc + t.pnl, 0);
            const guardGrid = evaluateScalpingGuardrails({
              strategyId: preset.id,
              nowMs: now,
              openPositionsForBot: openNow.length,
              tradesTodayForBot: 0,
              dailyPnlUsd: dailyPnlGrid,
              balanceUsd: FORWARD_TEST_BALANCE_USD,
              maxDailyDrawdownPct: FORWARD_TEST_MAX_DAILY_DRAWDOWN_PCT,
              spreadPoints: spread,
              maxSpreadPoints: FORWARD_TEST_MAX_SPREAD_POINTS,
            });
            const protectionGrid = evaluateSmartProtection(
              protectionConfig(preset), now, spread, 0, newsEvents,
              dailyPnlGrid, FORWARD_TEST_BALANCE_USD
            );
            if (add.allowed && guardGrid.allowed && !protectionGrid.isLocked) {
              const riskUsd = Math.abs(
                calculatePositionPnl(symbol, first.side, FORWARD_TEST_LOT, mark, first.stopLoss)
              );
              this.setOpenPositions(preset.id, [
                ...openNow,
                {
                  id: `fwd-${preset.id}-${first.signalBarTime}-L${openNow.length + 1}`,
                  strategyId: preset.id,
                  symbol,
                  side: first.side,
                  lot: FORWARD_TEST_LOT,
                  entryPrice: mark,
                  stopLoss: first.stopLoss,
                  takeProfit: first.takeProfit,
                  riskUsd: Number(riskUsd.toFixed(2)),
                  openedAt: now,
                  signalBarTime: first.signalBarTime,
                },
              ]);
              this.log(
                `opened ${preset.id} level ${openNow.length + 1} ${symbol} ${first.side} @ ${mark} lot sama (demo sistem)`
              );
            }
            continue;
          }

          // 2) Sinyal baru hanya pada candle tertutup baru, sesi katalog.
          if (!marketOpen || this.openPositionsOf(preset.id).length > 0) continue;
          const candles = await this.getCandlesCached(symbol, preset.defaultTimeframe);
          if (candles.length < 60) continue;
          const lastC = candles[candles.length - 1];
          const liveCandles: Candle[] = [
            ...candles.slice(0, -1),
            { ...lastC, close: mid, high: Math.max(lastC.high, mid), low: Math.min(lastC.low, mid) },
          ];
          const signal = latestScalpingSignal(preset.id, liveCandles, 'none', {
            shadowForwardDemo: Boolean(preset.shadowForward),
          });
          state.lastEvaluatedAt = now;
          evaluated = true;
          if (!signal) continue;
          if (state.lastSignalBar === signal.barTime) continue;
          state.lastSignalBar = signal.barTime;

          const tradesToday =
            state.tradesDayKey === dayKey ? state.tradesToday || 0 : 0;
          const dailyPnl = this.store.trades
            .filter((t) => t.strategyId === preset.id && t.closedAt >= todayStartMs)
            .reduce((acc, t) => acc + t.pnl, 0);
          const guard = evaluateScalpingGuardrails({
            strategyId: preset.id,
            nowMs: now,
            openPositionsForBot: this.openPositionsOf(preset.id).length,
            tradesTodayForBot: tradesToday,
            dailyPnlUsd: dailyPnl,
            balanceUsd: FORWARD_TEST_BALANCE_USD,
            maxDailyDrawdownPct: FORWARD_TEST_MAX_DAILY_DRAWDOWN_PCT,
            lastLossAtMs: state.lastLossAtMs,
            consecutiveLosses: state.consecutiveLosses,
            spreadPoints: spread,
            maxSpreadPoints: FORWARD_TEST_MAX_SPREAD_POINTS,
            shadowForwardDemo: Boolean(preset.shadowForward),
          });
          if (!guard.allowed) continue;
          // Pengaman berita/spread/drawdown yang sama dengan bot demo.
          const protection = evaluateSmartProtection(
            protectionConfig(preset),
            now,
            spread,
            0,
            newsEvents,
            dailyPnl,
            FORWARD_TEST_BALANCE_USD
          );
          if (protection.isLocked) continue;

          const entryPrice = signal.side === 'BUY' ? ask : bid;
          const stopLoss =
            signal.side === 'BUY'
              ? entryPrice - signal.stopLossDistance
              : entryPrice + signal.stopLossDistance;
          const takeProfit =
            signal.side === 'BUY'
              ? entryPrice + signal.takeProfitDistance
              : entryPrice - signal.takeProfitDistance;
          const riskUsd = Math.abs(
            calculatePositionPnl(symbol, signal.side, FORWARD_TEST_LOT, entryPrice, stopLoss)
          );
          const newPosition: ForwardOpenPosition = {
            id: `fwd-${preset.id}-${signal.barTime}`,
            strategyId: preset.id,
            symbol,
            side: signal.side,
            lot: FORWARD_TEST_LOT,
            entryPrice,
            stopLoss,
            takeProfit,
            riskUsd: Number(riskUsd.toFixed(2)),
            openedAt: now,
            signalBarTime: signal.barTime,
          };
          this.setOpenPositions(preset.id, [newPosition]);
          state.tradesDayKey = dayKey;
          state.tradesToday = tradesToday + 1;
          this.log(
            `opened ${preset.id} ${symbol} ${signal.side} @ ${entryPrice} TP=${takeProfit} SL=${stopLoss} (demo sistem)`
          );
        } catch (err) {
          state.lastError = err instanceof Error ? err.message : String(err);
          this.log(`ea ${preset.id} error: ${state.lastError}`);
        }
      }

      if (evaluated) this.store.lastEvaluatedAt = now;
      this.persist();
    } finally {
      this.ticking = false;
    }
  }
}
