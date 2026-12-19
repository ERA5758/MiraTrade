import {
  getSymbolMeta,
  type BotConfig,
  type Candle,
  type GridLevelOrder,
  type NewsEvent,
  type OpenPosition,
  type ProtectionStatus,
  type StrategyMode,
} from '../types/trading';
import { getMarketSessionStatus } from '../utils/marketHours';
import { computeTechnicalSnapshot } from './indicators';

export function getPresetOverrides(mode: StrategyMode, symbol: BotConfig['symbol']): Partial<BotConfig> {
  const meta = getSymbolMeta(symbol);
  const baseStep = Math.max(20, Math.round((meta.basePrice * 0.00095) / meta.pointSize));

  switch (mode) {
    case 'CONSERVATIVE':
      return {
        strategyMode: 'CONSERVATIVE',
        direction: 'REVERSAL',
        baseVolumeLot: 0.01,
        orderPerLevelLot: 0.01,
        gridLevels: 2,
        dynamicGridEnabled: true,
        gridStepPoints: Math.round(baseStep * 1.45),
        takeProfitPoints: Math.round(baseStep * 1.7),
        stopLossPoints: Math.round(baseStep * 2.2),
        stopLossPercent: 4.0,
        maxDailyDrawdownPct: 3.0,
        smartProtectionEnabled: true,
      };
    case 'OPTIMAL':
      return {
        strategyMode: 'OPTIMAL',
        direction: 'REVERSAL',
        baseVolumeLot: 0.02,
        orderPerLevelLot: 0.01,
        gridLevels: 3,
        dynamicGridEnabled: true,
        gridStepPoints: baseStep,
        takeProfitPoints: Math.round(baseStep * 1.3),
        stopLossPoints: Math.round(baseStep * 2.0),
        stopLossPercent: 7.5,
        maxDailyDrawdownPct: 5.0,
        smartProtectionEnabled: true,
      };
    case 'AGGRESSIVE':
      return {
        strategyMode: 'AGGRESSIVE',
        direction: 'NEUTRAL',
        baseVolumeLot: 0.04,
        orderPerLevelLot: 0.02,
        gridLevels: 5,
        dynamicGridEnabled: true,
        gridStepPoints: Math.round(baseStep * 0.65),
        takeProfitPoints: Math.round(baseStep * 0.9),
        stopLossPoints: Math.round(baseStep * 1.6),
        stopLossPercent: 12.0,
        maxDailyDrawdownPct: 8.0,
        smartProtectionEnabled: true,
      };
    default:
      return { strategyMode: 'CUSTOM' };
  }
}

export function resolveDailyTargetUsd(config: BotConfig, accountBalance: number = 10000): number {
  if (config.dailyTargetUnit === 'PCT') {
    const pct = Math.max(0.1, Math.min(1000, Number(config.dailyTargetPct ?? 5)));
    const bal = Math.max(1, Number(accountBalance || 10000));
    return Number(((bal * pct) / 100).toFixed(2));
  }
  return Number(Math.max(1, Number(config.dailyTargetUsd ?? 50)).toFixed(2));
}

export function doesNewsAffectSymbol(symbol: string, currency: string): boolean {
  const sym = symbol.trim().toUpperCase();
  const cur = currency.trim().toUpperCase();
  if (!cur || cur === 'ALL' || cur === 'GLOBAL' || cur === 'USD') {
    return true;
  }
  if (sym.includes(cur)) return true;
  if (sym === 'GER40' && cur === 'EUR') return true;
  if (sym === 'UK100' && cur === 'GBP') return true;
  if (sym === 'JP225' && cur === 'JPY') return true;
  if ((sym === 'USOIL' || sym === 'UKOIL') && cur === 'CAD') return true;
  return false;
}

export function evaluateSmartProtection(
  config: BotConfig,
  nowMs: number,
  spreadPoints: number,
  dailyDrawdownPct: number,
  newsEvents: NewsEvent[],
  dailyRealizedPnl: number = 0,
  accountBalance: number = 10000
): ProtectionStatus {
  // Real-account hard drawdown guard always takes top priority
  if (dailyDrawdownPct >= config.maxDailyDrawdownPct) {
    return {
      isLocked: true,
      reasonCode: 'DAILY_DRAWDOWN_LIMIT',
    };
  }

  // Daily profit target lock ("No Trade" once target realized profit is reached)
  const targetUsd = resolveDailyTargetUsd(config, accountBalance);
  if (config.dailyTargetEnabled && targetUsd > 0 && dailyRealizedPnl >= targetUsd) {
    const pctVal = Math.max(0.1, Number(config.dailyTargetPct ?? 5));
    return {
      isLocked: true,
      reasonCode: 'DAILY_PROFIT_TARGET',
      activeEventTitle:
        config.dailyTargetUnit === 'PCT'
          ? `Target ${pctVal}% (+$${targetUsd.toFixed(2)})`
          : `Target +$${targetUsd.toFixed(2)}`,
    };
  }

  // Exchange market hours are mandatory (cannot be bypassed even if smartProtectionEnabled is false)
  const marketStatus = getMarketSessionStatus(config.symbol, nowMs);
  if (!marketStatus.isOpen) {
    return {
      isLocked: true,
      reasonCode: 'MARKET_CLOSED',
      activeEventTitle: marketStatus.labelId,
      unlockAt: marketStatus.nextOpenAtMs ?? undefined,
    };
  }

  if (!config.smartProtectionEnabled) {
    return { isLocked: false, reasonCode: 'ACTIVE' };
  }

  if (spreadPoints > config.maxSpreadPoints) {
    return {
      isLocked: true,
      reasonCode: 'SPREAD_SPIKE',
    };
  }

  for (const ev of newsEvents) {
    if (ev.impact !== 'NO_TRADE_WINDOW' && !doesNewsAffectSymbol(config.symbol, ev.currency)) {
      continue;
    }
    const diffMin = (ev.timestamp - nowMs) / 60_000;
    if (ev.impact === 'HIGH' && config.highImpactEnabled) {
      // Lock if within [beforeMin before event, afterMin after event]
      if (diffMin <= config.highImpactBeforeMin && diffMin >= -config.highImpactAfterMin) {
        return {
          isLocked: true,
          reasonCode: 'HIGH_IMPACT_NEWS',
          activeEventTitle: `${ev.currency} · ${ev.title}`,
          unlockAt: ev.timestamp + config.highImpactAfterMin * 60_000,
        };
      }
    }
    if (ev.impact === 'MEDIUM' && config.medImpactEnabled) {
      if (diffMin <= config.medImpactBeforeMin && diffMin >= -config.medImpactAfterMin) {
        return {
          isLocked: true,
          reasonCode: 'MEDIUM_IMPACT_NEWS',
          activeEventTitle: `${ev.currency} · ${ev.title}`,
          unlockAt: ev.timestamp + config.medImpactAfterMin * 60_000,
        };
      }
    }
    if (ev.impact === 'NO_TRADE_WINDOW' && config.noTradingWindowEnabled) {
      if (diffMin <= config.noTradingBeforeMin && diffMin >= -config.noTradingAfterMin) {
        return {
          isLocked: true,
          reasonCode: 'NO_TRADING_WINDOW',
          activeEventTitle: ev.title,
          unlockAt: ev.timestamp + config.noTradingAfterMin * 60_000,
        };
      }
    }
  }

  return { isLocked: false, reasonCode: 'ACTIVE' };
}

export interface MarketEntryAnalysis {
  regime: 'UPTREND' | 'DOWNTREND' | 'RANGING' | 'HIGH_VOLATILITY';
  trendDirection: 'BULLISH' | 'BEARISH' | 'SIDEWAYS';
  signal: 'BUY' | 'SELL' | null;
  score: number;
  minRequiredScore: number;
  rsi: number;
  ema20: number;
  ema50: number;
  atr: number;
  bbPosition: number;
  reasonId: string;
  reasonEn: string;
}

export function analyzeMarketForEntry(
  config: BotConfig,
  candles: Candle[],
  midPrice: number
): MarketEntryAnalysis {
  const meta = getSymbolMeta(config.symbol, midPrice);
  const minRequiredScore =
    config.strategyMode === 'CONSERVATIVE'
      ? 68
      : config.strategyMode === 'AGGRESSIVE'
        ? 48
        : 58;

  if (candles.length < 30) {
    return {
      regime: 'RANGING',
      trendDirection: 'SIDEWAYS',
      signal: null,
      score: 0,
      minRequiredScore,
      rsi: 50,
      ema20: midPrice,
      ema50: midPrice,
      atr: 0,
      bbPosition: 0.5,
      reasonId: 'Mengumpulkan data historis untuk analisa market...',
      reasonEn: 'Collecting historical candles for market analysis...',
    };
  }

  const tech = computeTechnicalSnapshot(candles, meta.decimals);
  const bbSpan = Math.max(meta.pointSize * 10, tech.bbUpper - tech.bbLower);
  const bbPosition = Math.max(0, Math.min(1, (midPrice - tech.bbLower) / bbSpan));
  const emaGapPct = tech.ema50 > 0 ? ((tech.ema20 - tech.ema50) / tech.ema50) * 100 : 0;

  const trendDirection: MarketEntryAnalysis['trendDirection'] =
    emaGapPct > 0.035 && midPrice >= tech.ema50
      ? 'BULLISH'
      : emaGapPct < -0.035 && midPrice <= tech.ema50
        ? 'BEARISH'
        : 'SIDEWAYS';

  const lastClosed = candles[candles.length - 2];
  const prevClosed = candles[candles.length - 3];
  const lastRange = Math.abs(lastClosed.high - lastClosed.low);
  const isVolatilitySpike = tech.atr > 0 && lastRange > tech.atr * 2.35;

  if (isVolatilitySpike) {
    return {
      regime: 'HIGH_VOLATILITY',
      trendDirection,
      signal: null,
      score: 15,
      minRequiredScore,
      rsi: tech.rsi,
      ema20: tech.ema20,
      ema50: tech.ema50,
      atr: tech.atr,
      bbPosition,
      reasonId: `Lonjakan volatilitas (${lastRange.toFixed(meta.decimals)} > 2.3x ATR), bot menunggu market tenang`,
      reasonEn: `Volatility spike detected (>2.3x ATR), waiting for market stabilization`,
    };
  }

  const regime: MarketEntryAnalysis['regime'] =
    trendDirection === 'BULLISH'
      ? 'UPTREND'
      : trendDirection === 'BEARISH'
        ? 'DOWNTREND'
        : 'RANGING';

  const bullishStabilize =
    midPrice >= lastClosed.close ||
    lastClosed.close > lastClosed.open ||
    (lastClosed.close > prevClosed.close && lastClosed.low <= prevClosed.low);
  const bearishReject =
    midPrice <= lastClosed.close ||
    lastClosed.close < lastClosed.open ||
    (lastClosed.close < prevClosed.close && lastClosed.high >= prevClosed.high);

  let buyScore = 0;
  let sellScore = 0;
  const buyReasonsId: string[] = [];
  const sellReasonsId: string[] = [];
  const buyReasonsEn: string[] = [];
  const sellReasonsEn: string[] = [];

  if (config.direction === 'REVERSAL') {
    // Mean-Reversion: only enter near oversold/overbought extremes + stabilization
    if (tech.rsi <= 34) {
      buyScore += 34;
      buyReasonsId.push(`RSI oversold (${tech.rsi.toFixed(1)})`);
      buyReasonsEn.push(`RSI oversold (${tech.rsi.toFixed(1)})`);
    } else if (tech.rsi <= 42) {
      buyScore += 20;
      buyReasonsId.push(`RSI melemah (${tech.rsi.toFixed(1)})`);
      buyReasonsEn.push(`RSI cooling (${tech.rsi.toFixed(1)})`);
    }
    if (bbPosition <= 0.16) {
      buyScore += 26;
      buyReasonsId.push('menyentuh Bollinger Lower');
      buyReasonsEn.push('touching Bollinger Lower');
    } else if (bbPosition <= 0.28) {
      buyScore += 14;
    }
    if (bullishStabilize) buyScore += 16;
    if (trendDirection !== 'BEARISH') buyScore += 10;
    else if (emaGapPct < -0.14 && tech.rsi > 26) buyScore -= 15; // don't catch falling knife

    if (tech.rsi >= 66) {
      sellScore += 34;
      sellReasonsId.push(`RSI overbought (${tech.rsi.toFixed(1)})`);
      sellReasonsEn.push(`RSI overbought (${tech.rsi.toFixed(1)})`);
    } else if (tech.rsi >= 58) {
      sellScore += 20;
      sellReasonsId.push(`RSI jenuh beli (${tech.rsi.toFixed(1)})`);
      sellReasonsEn.push(`RSI elevated (${tech.rsi.toFixed(1)})`);
    }
    if (bbPosition >= 0.84) {
      sellScore += 26;
      sellReasonsId.push('menyentuh Bollinger Upper');
      sellReasonsEn.push('touching Bollinger Upper');
    } else if (bbPosition >= 0.72) {
      sellScore += 14;
    }
    if (bearishReject) sellScore += 16;
    if (trendDirection !== 'BULLISH') sellScore += 10;
    else if (emaGapPct > 0.14 && tech.rsi < 74) sellScore -= 15;
  } else if (config.direction === 'TREND') {
    // Trend-Following: require aligned EMA20/EMA50 + healthy pullback/momentum (never chase extremes)
    if (tech.ema20 > tech.ema50 && trendDirection === 'BULLISH') {
      buyScore += 30;
      buyReasonsId.push('Uptrend EMA20>EMA50');
      buyReasonsEn.push('Uptrend EMA20>EMA50');
      if (tech.rsi >= 45 && tech.rsi <= 66) {
        buyScore += 22;
        buyReasonsId.push(`momentum RSI sehat (${tech.rsi.toFixed(1)})`);
        buyReasonsEn.push(`healthy RSI (${tech.rsi.toFixed(1)})`);
      }
      if (
        (tech.atr > 0 && Math.abs(midPrice - tech.ema20) <= tech.atr * 0.85) ||
        bbPosition <= 0.65
      ) {
        buyScore += 16;
      }
      if (bullishStabilize) buyScore += 14;
    }

    if (tech.ema20 < tech.ema50 && trendDirection === 'BEARISH') {
      sellScore += 30;
      sellReasonsId.push('Downtrend EMA20<EMA50');
      sellReasonsEn.push('Downtrend EMA20<EMA50');
      if (tech.rsi >= 34 && tech.rsi <= 55) {
        sellScore += 22;
        sellReasonsId.push(`momentum RSI turun (${tech.rsi.toFixed(1)})`);
        sellReasonsEn.push(`bearish RSI (${tech.rsi.toFixed(1)})`);
      }
      if (
        (tech.atr > 0 && Math.abs(midPrice - tech.ema20) <= tech.atr * 0.85) ||
        bbPosition >= 0.35
      ) {
        sellScore += 16;
      }
      if (bearishReject) sellScore += 14;
    }
  } else {
    // NEUTRAL Adaptive: enter only on clear BB/RSI extremes OR high-conviction aligned pullbacks
    if (tech.rsi <= 38 && bbPosition <= 0.24 && bullishStabilize) {
      buyScore = 66 + (tech.rsi <= 32 ? 12 : 0);
      buyReasonsId.push(`RSI ${tech.rsi.toFixed(1)} + BB Lower`);
      buyReasonsEn.push(`RSI ${tech.rsi.toFixed(1)} + BB Lower`);
    } else if (trendDirection === 'BULLISH' && tech.rsi >= 48 && tech.rsi <= 60 && bbPosition <= 0.58 && bullishStabilize) {
      buyScore = 60;
      buyReasonsId.push('Pullback uptrend EMA20');
      buyReasonsEn.push('EMA20 uptrend pullback');
    }

    if (tech.rsi >= 62 && bbPosition >= 0.76 && bearishReject) {
      sellScore = 66 + (tech.rsi >= 68 ? 12 : 0);
      sellReasonsId.push(`RSI ${tech.rsi.toFixed(1)} + BB Upper`);
      sellReasonsEn.push(`RSI ${tech.rsi.toFixed(1)} + BB Upper`);
    } else if (trendDirection === 'BEARISH' && tech.rsi >= 40 && tech.rsi <= 52 && bbPosition >= 0.42 && bearishReject) {
      sellScore = 60;
      sellReasonsId.push('Pullback downtrend EMA20');
      sellReasonsEn.push('EMA20 downtrend pullback');
    }
  }

  buyScore = Math.max(0, Math.min(100, buyScore));
  sellScore = Math.max(0, Math.min(100, sellScore));
  const bestScore = Math.max(buyScore, sellScore);

  let signal: 'BUY' | 'SELL' | null = null;
  if (buyScore >= minRequiredScore && buyScore > sellScore) {
    signal = 'BUY';
  } else if (sellScore >= minRequiredScore && sellScore > buyScore) {
    signal = 'SELL';
  }

  const reasonId =
    signal === 'BUY'
      ? `Sinyal BUY terkonfirmasi: ${buyReasonsId.join(' + ') || 'konfluensi teknikal'}`
      : signal === 'SELL'
        ? `Sinyal SELL terkonfirmasi: ${sellReasonsId.join(' + ') || 'konfluensi teknikal'}`
        : `Menunggu konfirmasi entry (RSI ${tech.rsi.toFixed(1)}, Skor ${bestScore}/${minRequiredScore})`;

  const reasonEn =
    signal === 'BUY'
      ? `Confirmed BUY setup: ${buyReasonsEn.join(' + ') || 'technical confluence'}`
      : signal === 'SELL'
        ? `Confirmed SELL setup: ${sellReasonsEn.join(' + ') || 'technical confluence'}`
        : `Waiting for entry setup (RSI ${tech.rsi.toFixed(1)}, Score ${bestScore}/${minRequiredScore})`;

  return {
    regime,
    trendDirection,
    signal,
    score: bestScore,
    minRequiredScore,
    rsi: tech.rsi,
    ema20: tech.ema20,
    ema50: tech.ema50,
    atr: tech.atr,
    bbPosition,
    reasonId,
    reasonEn,
  };
}

export function computeProjectedGridLevels(
  config: BotConfig,
  midPrice: number,
  candles: Candle[],
  openPositions: OpenPosition[],
  anchorOverride?: number
): {
  anchorPrice: number;
  effectiveStepPrice: number;
  upperBound: number;
  lowerBound: number;
  levels: GridLevelOrder[];
} {
  const meta = getSymbolMeta(config.symbol, midPrice);
  const tech = computeTechnicalSnapshot(candles, meta.decimals);

  // Use locked cycle anchor if active; otherwise blend smoothly with EMA20
  const anchorPrice =
    typeof anchorOverride === 'number' && anchorOverride > 0
      ? Number(anchorOverride.toFixed(meta.decimals))
      : config.dynamicGridEnabled && tech.ema20 > 0
        ? Number(((midPrice * 0.65 + tech.ema20 * 0.35)).toFixed(meta.decimals))
        : Number(midPrice.toFixed(meta.decimals));

  const baseStepPrice = config.gridStepPoints * meta.pointSize;
  const effectiveStepPrice =
    config.dynamicGridEnabled && tech.atr > 0
      ? Math.max(baseStepPrice * 0.75, Math.min(baseStepPrice * 1.6, tech.atr * 0.85))
      : baseStepPrice;

  const tpDistance = config.takeProfitPoints * meta.pointSize;
  const slDistance = (config.stopLossPoints || 0) * meta.pointSize;
  const levels: GridLevelOrder[] = [];

  for (let lvl = 1; lvl <= config.gridLevels; lvl++) {
    const lot = lvl === 1 ? config.baseVolumeLot : config.orderPerLevelLot;
    const buyPrice = Number((anchorPrice - lvl * effectiveStepPrice).toFixed(meta.decimals));
    const sellPrice = Number((anchorPrice + lvl * effectiveStepPrice).toFixed(meta.decimals));

    if (config.direction === 'REVERSAL' || config.direction === 'NEUTRAL') {
      // Reversal Grid: Buy on dips below anchor, Sell on rallies above anchor
      const buyFilled = openPositions.some((p) => p.side === 'BUY' && p.gridLevel === lvl);
      levels.push({
        level: lvl,
        side: 'BUY',
        price: buyPrice,
        lot,
        takeProfitPrice: Number((buyPrice + tpDistance).toFixed(meta.decimals)),
        stopLossPrice: slDistance > 0 ? Number((buyPrice - slDistance).toFixed(meta.decimals)) : 0,
        status: buyFilled ? 'FILLED' : 'PENDING',
      });

      const sellFilled = openPositions.some((p) => p.side === 'SELL' && p.gridLevel === lvl);
      levels.push({
        level: lvl,
        side: 'SELL',
        price: sellPrice,
        lot,
        takeProfitPrice: Number((sellPrice - tpDistance).toFixed(meta.decimals)),
        stopLossPrice: slDistance > 0 ? Number((sellPrice + slDistance).toFixed(meta.decimals)) : 0,
        status: sellFilled ? 'FILLED' : 'PENDING',
      });
    } else {
      // Trend Grid: Buy breakouts above anchor, Sell breakdowns below anchor
      const buyFilled = openPositions.some((p) => p.side === 'BUY' && p.gridLevel === lvl);
      levels.push({
        level: lvl,
        side: 'BUY',
        price: sellPrice,
        lot,
        takeProfitPrice: Number((sellPrice + tpDistance).toFixed(meta.decimals)),
        stopLossPrice: slDistance > 0 ? Number((sellPrice - slDistance).toFixed(meta.decimals)) : 0,
        status: buyFilled ? 'FILLED' : 'PENDING',
      });

      const sellFilled = openPositions.some((p) => p.side === 'SELL' && p.gridLevel === lvl);
      levels.push({
        level: lvl,
        side: 'SELL',
        price: buyPrice,
        lot,
        takeProfitPrice: Number((buyPrice - tpDistance).toFixed(meta.decimals)),
        stopLossPrice: slDistance > 0 ? Number((buyPrice + slDistance).toFixed(meta.decimals)) : 0,
        status: sellFilled ? 'FILLED' : 'PENDING',
      });
    }
  }

  const upperBound = Number((anchorPrice + config.gridLevels * effectiveStepPrice).toFixed(meta.decimals));
  const lowerBound = Number((anchorPrice - config.gridLevels * effectiveStepPrice).toFixed(meta.decimals));

  return {
    anchorPrice,
    effectiveStepPrice,
    upperBound,
    lowerBound,
    levels,
  };
}

export function calculatePositionPnl(
  symbol: BotConfig['symbol'],
  side: 'BUY' | 'SELL',
  lot: number,
  entryPrice: number,
  exitPrice: number
): number {
  const meta = getSymbolMeta(symbol);
  const diff = side === 'BUY' ? exitPrice - entryPrice : entryPrice - exitPrice;
  const rawUsd = diff * lot * meta.contractSize;
  // Normalize JPY quote-currency profit roughly to USD
  if (symbol.endsWith('JPY')) {
    return Number((rawUsd / Math.max(1, exitPrice)).toFixed(2));
  }
  return Number(rawUsd.toFixed(2));
}
