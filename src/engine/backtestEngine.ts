import {
  DEFAULT_CUSTOM_RULE,
  getSymbolMeta,
  type BacktestResult,
  type BotConfig,
  type Candle,
  type ClosedTrade,
  type EquityPoint,
  type Timeframe,
} from '../types/trading';
import { calculatePositionPnl } from './gridEngine';
import {
  GRID_MICRO_SL_ATR_MULT,
  GRID_MICRO_STEP_ATR_MULT,
  evaluateScalpingGuardrails,
  evaluateScalpingSignalAtBar,
  prepareScalpingSeries,
  scalpingPreset,
  shouldAddGridMicroLevel,
} from './scalping';
import {
  computeEMA,
  computeRSISeries,
  evaluateCustomEntryAtBar,
  prepareCustomSeries,
} from './indicators';

interface SimPos {
  id: string;
  side: 'BUY' | 'SELL';
  lot: number;
  entryPrice: number;
  takeProfit: number;
  stopLoss: number;
  gridLevel: number;
  openedAt: number;
}

function runSinglePass(
  candles: Candle[],
  config: BotConfig,
  initialBalance: number,
  useSmartProtection: boolean
) {
  const meta = getSymbolMeta(config.symbol);
  const spreadPrice = meta.typicalSpreadPoints * meta.pointSize;
  const baseStep = config.gridStepPoints * meta.pointSize;
  const tpDist = config.takeProfitPoints * meta.pointSize;
  const slDist = (config.stopLossPoints || 0) * meta.pointSize;

  let balance = initialBalance;
  let peakEquity = initialBalance;
  let maxDrawdownPct = 0;
  let openPositions: SimPos[] = [];
  const trades: ClosedTrade[] = [];
  const equityHistory: { time: number; equity: number; dd: number }[] = [];
  let gridCyclesCompleted = 0;
  let newsSpikesAvoided = 0;

  let anchorPrice = candles[0]?.close || meta.basePrice;
  const atrWindow: number[] = [];
  const closes = candles.map((c) => c.close);
  const ema20Series = computeEMA(closes, 20);
  const ema50Series = computeEMA(closes, 50);
  const rsi14Series = computeRSISeries(closes, 14);
  let lastTradeBar = -10;
  const customRule = config.customRule || DEFAULT_CUSTOM_RULE;
  const customSeries =
    config.botType === 'CUSTOM'
      ? prepareCustomSeries(candles, customRule)
      : null;
  const scalpingPrep =
    config.botType === 'SCALPING' ? prepareScalpingSeries(candles) : null;
  let scalpingTradesToday = 0;
  let scalpingDayKey = '';
  let scalpingDailyPnl = 0;
  let scalpingLastLossAtMs: number | undefined;
  let scalpingConsecutiveLosses = 0;

  for (let i = 1; i < candles.length; i++) {
    const bar = candles[i];
    const prev = candles[i - 1];
    const jakartaDayKey = new Date(bar.time * 1000 + 7 * 3_600_000).toISOString().slice(0, 10);
    if (jakartaDayKey !== scalpingDayKey) {
      scalpingDayKey = jakartaDayKey;
      scalpingTradesToday = 0;
      scalpingDailyPnl = 0;
    }
    const tr = Math.max(
      bar.high - bar.low,
      Math.abs(bar.high - prev.close),
      Math.abs(bar.low - prev.close)
    );
    atrWindow.push(tr);
    if (atrWindow.length > 14) atrWindow.shift();
    const atr = atrWindow.reduce((a, b) => a + b, 0) / atrWindow.length;

    // Detect simulated high-impact news bar (volume spike > 2.1x average or range > 2.4x ATR)
    const isNewsShockBar = bar.volume > 1500 || (atr > 0 && bar.high - bar.low > atr * 2.35);
    const isBlackoutWindow = useSmartProtection && isNewsShockBar;
    if (isBlackoutWindow) {
      newsSpikesAvoided += 1;
    }

    // Dynamic Grid shifts anchor gently toward EMA20 when flat & scales step by ATR
    if (openPositions.length === 0 && config.dynamicGridEnabled && i % 4 === 0) {
      const ema20Now = ema20Series[i] ?? bar.close;
      anchorPrice = ema20Now * 0.4 + bar.close * 0.6;
    }
    const step =
      config.dynamicGridEnabled && atr > 0
        ? Math.max(baseStep * 0.75, Math.min(baseStep * 1.55, atr * 0.85))
        : baseStep;

    // 1. Check Stop-Loss & Take-Profit hits on open grid positions (conservative SL-first on conflict)
    const remaining: SimPos[] = [];
    for (const pos of openPositions) {
      const hitSl =
        pos.stopLoss > 0 &&
        ((pos.side === 'BUY' && bar.low <= pos.stopLoss) ||
          (pos.side === 'SELL' && bar.high >= pos.stopLoss));
      const hitTp =
        (pos.side === 'BUY' && bar.high >= pos.takeProfit) ||
        (pos.side === 'SELL' && bar.low <= pos.takeProfit);

      if (hitSl) {
        const pnl = calculatePositionPnl(config.symbol, pos.side, pos.lot, pos.entryPrice, pos.stopLoss);
        balance += pnl;
        scalpingDailyPnl += pnl;
        if (pnl < 0) {
          scalpingLastLossAtMs = bar.time * 1000;
          scalpingConsecutiveLosses += 1;
        }
        lastTradeBar = i;
        trades.push({
          id: pos.id,
          symbol: config.symbol,
          side: pos.side,
          lot: pos.lot,
          entryPrice: Number(pos.entryPrice.toFixed(meta.decimals)),
          exitPrice: Number(pos.stopLoss.toFixed(meta.decimals)),
          pnl,
          gridLevel: pos.gridLevel,
          openedAt: pos.openedAt,
          closedAt: bar.time * 1000,
          reason: 'STOP_LOSS',
        });
      } else if (hitTp) {
        const pnl = calculatePositionPnl(config.symbol, pos.side, pos.lot, pos.entryPrice, pos.takeProfit);
        balance += pnl;
        scalpingDailyPnl += pnl;
        if (pnl > 0) scalpingConsecutiveLosses = 0;
        gridCyclesCompleted += 1;
        lastTradeBar = i;
        trades.push({
          id: pos.id,
          symbol: config.symbol,
          side: pos.side,
          lot: pos.lot,
          entryPrice: Number(pos.entryPrice.toFixed(meta.decimals)),
          exitPrice: Number(pos.takeProfit.toFixed(meta.decimals)),
          pnl,
          gridLevel: pos.gridLevel,
          openedAt: pos.openedAt,
          closedAt: bar.time * 1000,
          reason: 'TP_HIT',
        });
      } else {
        remaining.push(pos);
      }
    }
    openPositions = remaining;

    // 2. Check Equity Stop Loss / Daily Drawdown Guard
    const floatingPnl = openPositions.reduce(
      (sum, p) => sum + calculatePositionPnl(config.symbol, p.side, p.lot, p.entryPrice, bar.close),
      0
    );
    const equity = balance + floatingPnl;
    if (equity > peakEquity) peakEquity = equity;
    const ddPct = peakEquity > 0 ? ((peakEquity - equity) / peakEquity) * 100 : 0;
    if (ddPct > maxDrawdownPct) maxDrawdownPct = ddPct;

    if (ddPct >= config.stopLossPercent && openPositions.length > 0) {
      for (const pos of openPositions) {
        const pnl = calculatePositionPnl(config.symbol, pos.side, pos.lot, pos.entryPrice, bar.close);
        balance += pnl;
        trades.push({
          id: pos.id,
          symbol: config.symbol,
          side: pos.side,
          lot: pos.lot,
          entryPrice: Number(pos.entryPrice.toFixed(meta.decimals)),
          exitPrice: Number(bar.close.toFixed(meta.decimals)),
          pnl,
          gridLevel: pos.gridLevel,
          openedAt: pos.openedAt,
          closedAt: bar.time * 1000,
          reason: 'STOP_LOSS',
        });
      }
      openPositions = [];
      anchorPrice = bar.close;
      lastTradeBar = i;
    }

    // 3. Trigger New Entries (unless locked by Smart Protection News Blackout or cooldown)
    if (!isBlackoutWindow && i >= 20) {
      if (config.botType === 'SCALPING' && scalpingPrep) {
        // GRID Micro backtest: level lanjutan lot sama, SL/TP basket
        // sama, maksimal 4 level (anti-martingale).
        if (
          scalpingPreset(config.scalpingStrategyId).id === 'GRID_MICRO' &&
          openPositions.length > 0
        ) {
          const first = openPositions[0];
          const last = openPositions[openPositions.length - 1];
          const stepDistance =
            (Math.abs(first.entryPrice - first.stopLoss) * GRID_MICRO_STEP_ATR_MULT) /
            GRID_MICRO_SL_ATR_MULT;
          const add = shouldAddGridMicroLevel({
            side: first.side,
            openLevels: openPositions.length,
            lastEntryPrice: last.entryPrice,
            currentPrice: bar.close,
            stepDistance,
            lastOrderAtMs: last.openedAt,
            cycleOpenedAtMs: first.openedAt,
            nowMs: bar.time * 1000,
          });
          if (add.allowed) {
            const fillPrice =
              first.side === 'BUY' ? bar.close + spreadPrice * 0.5 : bar.close - spreadPrice * 0.5;
            openPositions.push({
              id: `bt-${i}-GM-L${openPositions.length + 1}-${useSmartProtection ? 'P' : 'U'}`,
              side: first.side,
              lot: config.baseVolumeLot,
              entryPrice: fillPrice,
              takeProfit: first.takeProfit,
              stopLoss: first.stopLoss,
              gridLevel: openPositions.length + 1,
              openedAt: bar.time * 1000,
            });
          }
        } else {
        // Sinyal dinilai pada candle tertutup sebelumnya, entry di
        // candle berjalan ini (close + setengah spread) supaya tidak
        // memakai informasi masa depan. Scanner Filter tidak dinilai
        // ulang di backtest karena berita historis tidak tersedia di
        // data candle; hasil ini murni logika EA + guardrail.
        const signal = evaluateScalpingSignalAtBar(
          scalpingPreset(config.scalpingStrategyId).id,
          scalpingPrep,
          i - 1,
          config.entryFilter
        );
        const guard = evaluateScalpingGuardrails({
          strategyId: scalpingPreset(config.scalpingStrategyId).id,
          nowMs: bar.time * 1000,
          openPositionsForBot: openPositions.length,
          tradesTodayForBot: scalpingTradesToday,
          dailyPnlUsd: scalpingDailyPnl,
          balanceUsd: balance,
          maxDailyDrawdownPct: config.maxDailyDrawdownPct,
          lastLossAtMs: scalpingLastLossAtMs,
          consecutiveLosses: scalpingConsecutiveLosses,
          spreadPoints: meta.typicalSpreadPoints,
          maxSpreadPoints: config.maxSpreadPoints,
          entryFilter: config.entryFilter,
        });
        if (signal && guard.allowed && openPositions.length === 0) {
          const fillPrice =
            signal.side === 'BUY' ? bar.close + spreadPrice * 0.5 : bar.close - spreadPrice * 0.5;
          lastTradeBar = i;
          scalpingTradesToday += 1;
          openPositions.push({
            id: `bt-${i}-SCALP-${signal.side}-${useSmartProtection ? 'P' : 'U'}`,
            side: signal.side,
            lot: config.baseVolumeLot,
            entryPrice: fillPrice,
            takeProfit:
              signal.side === 'BUY'
                ? fillPrice + signal.takeProfitDistance
                : fillPrice - signal.takeProfitDistance,
            stopLoss:
              signal.side === 'BUY'
                ? fillPrice - signal.stopLossDistance
                : fillPrice + signal.stopLossDistance,
            gridLevel: 1,
            openedAt: bar.time * 1000,
          });
        }
        }
      } else if (config.botType === 'CUSTOM' && customSeries) {
        const signal = evaluateCustomEntryAtBar(candles, customSeries, i, customRule);
        const maxPos = Math.max(1, Math.min(5, customRule.maxPositions || 1));
        if (signal && openPositions.length < maxPos && i - lastTradeBar >= 1) {
          const fillPrice =
            signal === 'BUY' ? bar.close + spreadPrice * 0.5 : bar.close - spreadPrice * 0.5;
          lastTradeBar = i;
          openPositions.push({
            id: `bt-${i}-C-${signal}-${useSmartProtection ? 'P' : 'U'}`,
            side: signal,
            lot: config.baseVolumeLot,
            entryPrice: fillPrice,
            takeProfit: signal === 'BUY' ? fillPrice + tpDist : fillPrice - tpDist,
            stopLoss:
              slDist > 0 ? (signal === 'BUY' ? fillPrice - slDist : fillPrice + slDist) : 0,
            gridLevel: openPositions.length + 1,
            openedAt: bar.time * 1000,
          });
        }
      } else {
        const rsiNow = rsi14Series[i] ?? 50;
        const ema20Now = ema20Series[i] ?? bar.close;
        const ema50Now = ema50Series[i] ?? bar.close;
        const cooldownElapsed = openPositions.length > 0 || i - lastTradeBar >= 2;

        if (cooldownElapsed) {
          for (let lvl = 1; lvl <= config.gridLevels; lvl++) {
            const lot = lvl === 1 ? config.baseVolumeLot : config.orderPerLevelLot;
            const buyLevelPrice = anchorPrice - lvl * step;
            const sellLevelPrice = anchorPrice + lvl * step;

            if (config.direction === 'REVERSAL' || config.direction === 'NEUTRAL') {
              const allowBuy = openPositions.length > 0 || rsiNow <= 44;
              const hasBuy = openPositions.some((p) => p.side === 'BUY' && p.gridLevel === lvl);
              if (allowBuy && !hasBuy && bar.low <= buyLevelPrice) {
                const fillPrice = buyLevelPrice + spreadPrice * 0.5;
                if (openPositions.length === 0) anchorPrice = fillPrice;
                lastTradeBar = i;
                openPositions.push({
                  id: `bt-${i}-B${lvl}-${useSmartProtection ? 'P' : 'U'}`,
                  side: 'BUY',
                  lot,
                  entryPrice: fillPrice,
                  takeProfit: fillPrice + tpDist,
                  stopLoss: slDist > 0 ? fillPrice - slDist : 0,
                  gridLevel: lvl,
                  openedAt: bar.time * 1000,
                });
                break;
              }

              const allowSell = openPositions.length > 0 || rsiNow >= 56;
              const hasSell = openPositions.some((p) => p.side === 'SELL' && p.gridLevel === lvl);
              if (allowSell && !hasSell && bar.high >= sellLevelPrice) {
                const fillPrice = sellLevelPrice - spreadPrice * 0.5;
                if (openPositions.length === 0) anchorPrice = fillPrice;
                lastTradeBar = i;
                openPositions.push({
                  id: `bt-${i}-S${lvl}-${useSmartProtection ? 'P' : 'U'}`,
                  side: 'SELL',
                  lot,
                  entryPrice: fillPrice,
                  takeProfit: fillPrice - tpDist,
                  stopLoss: slDist > 0 ? fillPrice + slDist : 0,
                  gridLevel: lvl,
                  openedAt: bar.time * 1000,
                });
                break;
              }
            } else {
              // Trend Grid: confirm EMA20 vs EMA50 alignment + healthy RSI before entering
              const allowBuy = openPositions.length > 0 || (ema20Now > ema50Now && rsiNow >= 45 && rsiNow <= 68);
              const hasBuy = openPositions.some((p) => p.side === 'BUY' && p.gridLevel === lvl);
              if (allowBuy && !hasBuy && bar.high >= sellLevelPrice) {
                const fillPrice = sellLevelPrice + spreadPrice * 0.5;
                if (openPositions.length === 0) anchorPrice = fillPrice;
                lastTradeBar = i;
                openPositions.push({
                  id: `bt-${i}-TB${lvl}`,
                  side: 'BUY',
                  lot,
                  entryPrice: fillPrice,
                  takeProfit: fillPrice + tpDist,
                  stopLoss: slDist > 0 ? fillPrice - slDist : 0,
                  gridLevel: lvl,
                  openedAt: bar.time * 1000,
                });
                break;
              }
              const allowSell = openPositions.length > 0 || (ema20Now < ema50Now && rsiNow >= 32 && rsiNow <= 55);
              const hasSell = openPositions.some((p) => p.side === 'SELL' && p.gridLevel === lvl);
              if (allowSell && !hasSell && bar.low <= buyLevelPrice) {
                const fillPrice = buyLevelPrice - spreadPrice * 0.5;
                if (openPositions.length === 0) anchorPrice = fillPrice;
                lastTradeBar = i;
                openPositions.push({
                  id: `bt-${i}-TS${lvl}`,
                  side: 'SELL',
                  lot,
                  entryPrice: fillPrice,
                  takeProfit: fillPrice - tpDist,
                  stopLoss: slDist > 0 ? fillPrice + slDist : 0,
                  gridLevel: lvl,
                  openedAt: bar.time * 1000,
                });
                break;
              }
            }
          }
        }
      }
    }

    const updatedFloating = openPositions.reduce(
      (sum, p) => sum + calculatePositionPnl(config.symbol, p.side, p.lot, p.entryPrice, bar.close),
      0
    );
    equityHistory.push({
      time: bar.time,
      equity: Number((balance + updatedFloating).toFixed(2)),
      dd: Number(ddPct.toFixed(2)),
    });
  }

  // Close remaining open positions at final bar for net mark-to-market accounting
  const lastBar = candles[candles.length - 1];
  for (const pos of openPositions) {
    const pnl = calculatePositionPnl(config.symbol, pos.side, pos.lot, pos.entryPrice, lastBar.close);
    balance += pnl;
    trades.push({
      id: pos.id,
      symbol: config.symbol,
      side: pos.side,
      lot: pos.lot,
      entryPrice: Number(pos.entryPrice.toFixed(meta.decimals)),
      exitPrice: Number(lastBar.close.toFixed(meta.decimals)),
      pnl,
      gridLevel: pos.gridLevel,
      openedAt: pos.openedAt,
      closedAt: lastBar.time * 1000,
      reason: 'SMART_CLOSE',
    });
  }

  return {
    finalBalance: Number(balance.toFixed(2)),
    maxDrawdownPct: Number(maxDrawdownPct.toFixed(2)),
    trades,
    equityHistory,
    gridCyclesCompleted,
    newsSpikesAvoided,
  };
}

export function runDeepBacktest(
  candles: Candle[],
  config: BotConfig,
  timeframe: Timeframe,
  initialBalance = 10000
): BacktestResult {
  const primary = runSinglePass(candles, config, initialBalance, config.smartProtectionEnabled);
  const baseline = runSinglePass(candles, config, initialBalance, false);

  const equityCurve: EquityPoint[] = primary.equityHistory.map((pt, idx) => ({
    time: pt.time,
    equity: pt.equity,
    baselineEquity: baseline.equityHistory[idx]?.equity ?? initialBalance,
    drawdownPct: pt.dd,
  }));

  const wins = primary.trades.filter((tr) => tr.pnl > 0);
  const losses = primary.trades.filter((tr) => tr.pnl < 0);
  const grossProfit = wins.reduce((sum, tr) => sum + tr.pnl, 0);
  const grossLoss = Math.abs(losses.reduce((sum, tr) => sum + tr.pnl, 0));

  const netProfit = Number((primary.finalBalance - initialBalance).toFixed(2));
  const netProfitPct = Number(((netProfit / initialBalance) * 100).toFixed(2));
  const winRate =
    primary.trades.length > 0 ? Number(((wins.length / primary.trades.length) * 100).toFixed(1)) : 0;
  const profitFactor =
    grossLoss > 0 ? Number((grossProfit / grossLoss).toFixed(2)) : grossProfit > 0 ? 9.99 : 0;

  // Compute annualized Sharpe approximation from equity curve returns
  const returns: number[] = [];
  for (let i = 1; i < equityCurve.length; i++) {
    const prevEq = equityCurve[i - 1].equity;
    if (prevEq > 0) returns.push((equityCurve[i].equity - prevEq) / prevEq);
  }
  const avgRet = returns.length > 0 ? returns.reduce((a, b) => a + b, 0) / returns.length : 0;
  const stdRet =
    returns.length > 1
      ? Math.sqrt(returns.reduce((a, b) => a + (b - avgRet) ** 2, 0) / (returns.length - 1))
      : 0;
  const sharpeRatio = stdRet > 0 ? Number(((avgRet / stdRet) * Math.sqrt(252)).toFixed(2)) : 0;

  return {
    id: `bt-${Date.now()}`,
    symbol: config.symbol,
    timeframe,
    strategyMode: config.strategyMode,
    initialBalance,
    finalBalance: primary.finalBalance,
    netProfit,
    netProfitPct,
    winRate,
    profitFactor,
    maxDrawdownPct: primary.maxDrawdownPct,
    baselineMaxDrawdownPct: baseline.maxDrawdownPct,
    sharpeRatio,
    totalTrades: primary.trades.length,
    gridCyclesCompleted: primary.gridCyclesCompleted,
    newsSpikesAvoided: primary.newsSpikesAvoided,
    smartProtectionEnabled: config.smartProtectionEnabled,
    equityCurve,
    trades: primary.trades.slice().reverse(),
    createdAt: Date.now(),
  };
}
