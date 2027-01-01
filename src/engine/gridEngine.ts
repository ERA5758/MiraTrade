import {
  getSymbolMeta,
  type BotConfig,
  type Candle,
  type ExecutionMode,
  type GridLevelOrder,
  type NewsEvent,
  type OpenPosition,
  type ProtectionStatus,
  type StrategyMode,
} from '../types/trading.ts';
import { getMarketSessionStatus } from '../utils/marketHours.ts';
import { formatMoney } from '../utils/money.ts';
import { computeTechnicalSnapshot, formatCustomRuleSummary } from './indicators.ts';

const AUTO_GRID_NAME_RE =
  /^[A-Z0-9]+ (?:Precision|Conservative|Optimal|Aggressive) (?:Reversal|Trend|Neutral) Grid$/i;
const SHORT_GRID_NAME_RE = /^[A-Z0-9]+ Grid$/i;
const FRIENDLY_BOT_NAME_RE = /^Bot [A-Z0-9]+ (?:Pelan|Seimbang|Cepat|Belajar|Kustom) (?:Ikut Tren|Dua Arah|Pembalikan)$/i;
// Nama bawaan versi lama tanpa awalan "Bot <simbol>", mis. "Belajar Ikut Tren".
const LEGACY_LEARNING_BOT_NAME_RE = /^Belajar (?:Ikut Tren|Dua Arah|Pembalikan)$/i;

/**
 * Kata "Belajar" hanya untuk akun demo (keputusan pengguna 21 Des 2026).
 * Bot di akun kedua/Real — termasuk Trial yang terhubung ke broker —
 * tidak memakai kata itu di nama bawaan maupun tampilan namanya.
 */
export interface BotNameOptions {
  executionMode?: ExecutionMode;
}

function isDemoBotName(opts?: BotNameOptions): boolean {
  // Tanpa keterangan mode dibaca demo, sesuai perilaku lama pemanggil
  // yang memang khusus demo (Mode Pemula).
  return opts?.executionMode !== 'exness_bridge';
}

/** Hilangkan kata "Belajar" yang berdiri sendiri dari nama bot. */
export function stripBelajarFromBotName(name: string): string {
  return String(name || '')
    .replace(/\bBelajar\b\s*/gi, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
}

export function buildDefaultBotName(
  cfg: Pick<BotConfig, 'symbol' | 'botType' | 'direction' | 'strategyMode' | 'customRule' | 'strategyName'>,
  opts?: BotNameOptions
): string {
  const sym = String(cfg.symbol || 'XAUUSD')
    .trim()
    .toUpperCase()
    .replace(/^.*:/, '')
    .replace(/[^A-Z0-9]/g, '') || 'XAUUSD';

  if (cfg.botType === 'CUSTOM') {
    const ruleSummary = cfg.customRule ? formatCustomRuleSummary(cfg.customRule) : 'Custom Rule';
    return `${sym} ${ruleSummary}`.slice(0, 80);
  }
  if (cfg.botType === 'SCALPING') {
    return `${sym} ${cfg.strategyName || 'EA Scalping'}`.slice(0, 80);
  }

  const modeWord =
    cfg.strategyMode === 'CONSERVATIVE'
      ? 'Pelan'
      : cfg.strategyMode === 'OPTIMAL'
        ? 'Seimbang'
        : cfg.strategyMode === 'AGGRESSIVE'
          ? 'Cepat'
          : isDemoBotName(opts)
            ? 'Belajar'
            : 'Kustom';
  const dirWord =
    cfg.direction === 'TREND'
      ? 'Ikut Tren'
      : cfg.direction === 'NEUTRAL'
        ? 'Dua Arah'
        : 'Pembalikan';

  return `Bot ${sym} ${modeWord} ${dirWord}`;
}

export function isStaleOrAutoBotName(
  rawName: string | undefined,
  cfg: Pick<BotConfig, 'symbol' | 'botType' | 'direction' | 'strategyMode' | 'customRule' | 'strategyName'>,
  opts?: BotNameOptions
): boolean {
  const name = (rawName || '').trim();
  if (!name) return true;
  const sym = String(cfg.symbol || 'XAUUSD')
    .trim()
    .toUpperCase()
    .replace(/^.*:/, '')
    .replace(/[^A-Z0-9]/g, '') || 'XAUUSD';

  // Legacy bug: bots created on non-XAUUSD pairs inherited "XAUUSD Precision Reversal Grid"
  if (sym !== 'XAUUSD' && /^XAUUSD\b/i.test(name)) return true;
  if (AUTO_GRID_NAME_RE.test(name) || SHORT_GRID_NAME_RE.test(name) || FRIENDLY_BOT_NAME_RE.test(name)) return true;
  if (LEGACY_LEARNING_BOT_NAME_RE.test(name)) return true;
  // Nama otomatis demo yang terbawa ke akun Real/Trial harus dibuat
  // ulang tanpa kata "Belajar".
  if (!isDemoBotName(opts) && /\bBelajar\b/i.test(name) && name === buildDefaultBotName(cfg, { executionMode: 'demo' })) return true;
  if (name === buildDefaultBotName(cfg, opts)) return true;
  return false;
}

export function resolveDisplayBotName(cfg: BotConfig, opts?: BotNameOptions): string {
  const trimmed = (cfg.name || '').trim();
  const sym = String(cfg.symbol || 'XAUUSD')
    .trim()
    .toUpperCase()
    .replace(/^.*:/, '')
    .replace(/[^A-Z0-9]/g, '') || 'XAUUSD';
  if (!trimmed || (sym !== 'XAUUSD' && /^XAUUSD\b/i.test(trimmed))) {
    return buildDefaultBotName(cfg, opts);
  }
  if (!isDemoBotName(opts)) {
    // Bot Real/Trial yang terlanjur bernama "Belajar ..." ditampilkan
    // tanpa kata itu; seri dan atribusi bot tidak berubah.
    const stripped = stripBelajarFromBotName(trimmed);
    return stripped || buildDefaultBotName(cfg, opts);
  }
  return trimmed;
}

export interface InstrumentPointDefaults {
  gridStepPoints: number;
  takeProfitPoints: number;
  stopLossPoints: number;
  maxSpreadPoints: number;
}

/**
 * Calibrated Exness-grade intraday defaults (points = price delta / pointSize) per instrument.
 */
const SYMBOL_POINT_DEFAULTS: Record<string, InstrumentPointDefaults> = {
  // Metals & Commodities
  XAUUSD: { gridStepPoints: 250, takeProfitPoints: 350, stopLossPoints: 600, maxSpreadPoints: 60 },
  XAGUSD: { gridStepPoints: 100, takeProfitPoints: 150, stopLossPoints: 250, maxSpreadPoints: 80 },
  USOIL: { gridStepPoints: 30, takeProfitPoints: 45, stopLossPoints: 75, maxSpreadPoints: 25 },
  UKOIL: { gridStepPoints: 30, takeProfitPoints: 45, stopLossPoints: 75, maxSpreadPoints: 25 },
  // Forex Majors & Crosses (10 points = 1 pip)
  EURUSD: { gridStepPoints: 150, takeProfitPoints: 200, stopLossPoints: 350, maxSpreadPoints: 30 },
  GBPUSD: { gridStepPoints: 180, takeProfitPoints: 250, stopLossPoints: 420, maxSpreadPoints: 35 },
  USDJPY: { gridStepPoints: 180, takeProfitPoints: 250, stopLossPoints: 420, maxSpreadPoints: 35 },
  AUDUSD: { gridStepPoints: 120, takeProfitPoints: 180, stopLossPoints: 300, maxSpreadPoints: 30 },
  USDCAD: { gridStepPoints: 150, takeProfitPoints: 200, stopLossPoints: 350, maxSpreadPoints: 35 },
  USDCHF: { gridStepPoints: 130, takeProfitPoints: 180, stopLossPoints: 320, maxSpreadPoints: 35 },
  NZDUSD: { gridStepPoints: 120, takeProfitPoints: 170, stopLossPoints: 300, maxSpreadPoints: 40 },
  EURJPY: { gridStepPoints: 200, takeProfitPoints: 280, stopLossPoints: 480, maxSpreadPoints: 45 },
  GBPJPY: { gridStepPoints: 250, takeProfitPoints: 350, stopLossPoints: 600, maxSpreadPoints: 60 },
  EURGBP: { gridStepPoints: 100, takeProfitPoints: 150, stopLossPoints: 260, maxSpreadPoints: 30 },
  AUDJPY: { gridStepPoints: 180, takeProfitPoints: 250, stopLossPoints: 420, maxSpreadPoints: 45 },
  EURAUD: { gridStepPoints: 200, takeProfitPoints: 280, stopLossPoints: 480, maxSpreadPoints: 50 },
  USDIDR: { gridStepPoints: 50, takeProfitPoints: 75, stopLossPoints: 120, maxSpreadPoints: 45 },
  // Global Indices
  US30: { gridStepPoints: 500, takeProfitPoints: 700, stopLossPoints: 1200, maxSpreadPoints: 80 },
  NAS100: { gridStepPoints: 300, takeProfitPoints: 450, stopLossPoints: 750, maxSpreadPoints: 60 },
  SPX500: { gridStepPoints: 100, takeProfitPoints: 140, stopLossPoints: 240, maxSpreadPoints: 25 },
  GER40: { gridStepPoints: 300, takeProfitPoints: 420, stopLossPoints: 700, maxSpreadPoints: 50 },
  UK100: { gridStepPoints: 150, takeProfitPoints: 220, stopLossPoints: 380, maxSpreadPoints: 40 },
  JP225: { gridStepPoints: 120, takeProfitPoints: 180, stopLossPoints: 300, maxSpreadPoints: 35 },
  // Crypto (24/7 higher volatility & wider spreads, calibrated to current live prices)
  BTCUSDT: { gridStepPoints: 7500, takeProfitPoints: 11000, stopLossPoints: 19000, maxSpreadPoints: 2500 },
  ETHUSDT: { gridStepPoints: 550, takeProfitPoints: 800, stopLossPoints: 1350, maxSpreadPoints: 350 },
  SOLUSDT: { gridStepPoints: 30, takeProfitPoints: 45, stopLossPoints: 75, maxSpreadPoints: 30 },
  // Nama broker USD (Autopilot): skala sama dengan pasangan USDT-nya,
  // jangan jatuh ke poin XAUUSD.
  BTCUSD: { gridStepPoints: 7500, takeProfitPoints: 11000, stopLossPoints: 19000, maxSpreadPoints: 2500 },
  ETHUSD: { gridStepPoints: 550, takeProfitPoints: 800, stopLossPoints: 1350, maxSpreadPoints: 350 },
  SOLUSD: { gridStepPoints: 30, takeProfitPoints: 45, stopLossPoints: 75, maxSpreadPoints: 30 },
  XRPUSD: { gridStepPoints: 50, takeProfitPoints: 75, stopLossPoints: 130, maxSpreadPoints: 30 },
  LTCUSD: { gridStepPoints: 30, takeProfitPoints: 45, stopLossPoints: 75, maxSpreadPoints: 30 },
  BNBUSD: { gridStepPoints: 160, takeProfitPoints: 240, stopLossPoints: 400, maxSpreadPoints: 100 },
  BNBUSDT: { gridStepPoints: 160, takeProfitPoints: 240, stopLossPoints: 400, maxSpreadPoints: 100 },
  XRPUSDT: { gridStepPoints: 50, takeProfitPoints: 75, stopLossPoints: 130, maxSpreadPoints: 30 },
  DOGEUSDT: { gridStepPoints: 30, takeProfitPoints: 45, stopLossPoints: 75, maxSpreadPoints: 30 },
  ADAUSDT: { gridStepPoints: 15, takeProfitPoints: 25, stopLossPoints: 40, maxSpreadPoints: 20 },
  AVAXUSDT: { gridStepPoints: 10, takeProfitPoints: 15, stopLossPoints: 25, maxSpreadPoints: 20 },
  LINKUSDT: { gridStepPoints: 50, takeProfitPoints: 75, stopLossPoints: 130, maxSpreadPoints: 35 },
  SUIUSDT: { gridStepPoints: 40, takeProfitPoints: 60, stopLossPoints: 100, maxSpreadPoints: 30 },
  // US Stocks
  AAPL: { gridStepPoints: 100, takeProfitPoints: 150, stopLossPoints: 250, maxSpreadPoints: 30 },
  NVDA: { gridStepPoints: 80, takeProfitPoints: 120, stopLossPoints: 200, maxSpreadPoints: 35 },
  TSLA: { gridStepPoints: 250, takeProfitPoints: 360, stopLossPoints: 620, maxSpreadPoints: 45 },
  MSFT: { gridStepPoints: 150, takeProfitPoints: 220, stopLossPoints: 360, maxSpreadPoints: 35 },
  AMZN: { gridStepPoints: 100, takeProfitPoints: 150, stopLossPoints: 250, maxSpreadPoints: 35 },
};

function roundCleanPoints(raw: number): number {
  if (raw >= 5000) return Math.round(raw / 500) * 500;
  if (raw >= 1000) return Math.round(raw / 50) * 50;
  if (raw >= 200) return Math.round(raw / 10) * 10;
  if (raw >= 50) return Math.round(raw / 5) * 5;
  return Math.max(10, Math.round(raw));
}

export function getDefaultPointsForSymbol(
  symbol: BotConfig['symbol'],
  livePrice?: number
): InstrumentPointDefaults {
  const clean = String(symbol || 'XAUUSD')
    .trim()
    .toUpperCase()
    .replace(/^.*:/, '')
    .replace(/[^A-Z0-9]/g, '');
  const meta = getSymbolMeta(clean, livePrice);

  const explicit = SYMBOL_POINT_DEFAULTS[clean];
  if (explicit) {
    // Dynamically rescale crypto pairs if live market price drifted far from reference (e.g. BTC 98k -> 46k)
    if (meta.assetClass === 'CRYPTO' && livePrice && livePrice > 0 && meta.basePrice > 0) {
      const ratio = livePrice / getSymbolMeta(clean).basePrice;
      if (ratio < 0.65 || ratio > 1.5) {
        const minStep = Math.max(20, meta.typicalSpreadPoints * 4);
        const gridStepPoints = roundCleanPoints(Math.max(minStep, explicit.gridStepPoints * ratio));
        const takeProfitPoints = roundCleanPoints(Math.max(meta.typicalSpreadPoints * 6, explicit.takeProfitPoints * ratio));
        const stopLossPoints = roundCleanPoints(Math.max(meta.typicalSpreadPoints * 10, explicit.stopLossPoints * ratio));
        return {
          gridStepPoints,
          takeProfitPoints,
          stopLossPoints,
          maxSpreadPoints: explicit.maxSpreadPoints,
        };
      }
    }
    return { ...explicit };
  }

  // Fallback for custom TradingView symbols: percentage of live price by asset class + spread safety floor
  const pctMap: Record<typeof meta.assetClass, number> = {
    METAL: 0.0008,
    COMMODITY: 0.0035,
    FOREX: 0.0014,
    INDEX: 0.0011,
    CRYPTO: 0.0032,
    STOCK: 0.0032,
  };
  const stepPct = pctMap[meta.assetClass] ?? 0.002;
  const rawStep = (meta.basePrice * stepPct) / meta.pointSize;
  const minStep = Math.max(20, meta.typicalSpreadPoints * 4);
  const gridStepPoints = roundCleanPoints(Math.max(minStep, rawStep));
  const takeProfitPoints = roundCleanPoints(Math.max(meta.typicalSpreadPoints * 6, gridStepPoints * 1.45));
  const stopLossPoints = roundCleanPoints(Math.max(meta.typicalSpreadPoints * 10, gridStepPoints * 2.4));
  const maxSpreadPoints = Math.max(25, Math.round(meta.typicalSpreadPoints * 2.5));

  return {
    gridStepPoints,
    takeProfitPoints,
    stopLossPoints,
    maxSpreadPoints,
  };
}

export function formatPointsUnitDetail(
  symbol: BotConfig['symbol'],
  points: number,
  livePrice?: number
): string {
  const meta = getSymbolMeta(symbol, livePrice);
  const priceDelta = points * meta.pointSize;
  const pct = meta.basePrice > 0 ? (priceDelta / meta.basePrice) * 100 : 0;
  const deltaStr = priceDelta.toFixed(meta.decimals);

  if (meta.assetClass === 'FOREX' && symbol !== 'USDIDR') {
    const pips = points / 10;
    return `${deltaStr} (${Number.isInteger(pips) ? pips : pips.toFixed(1)} pip)`;
  }
  return `${deltaStr} (${pct.toFixed(2)}%)`;
}

/**
 * Nilai uang (mata uang akun, USD) dari jarak harga sebesar `points` poin
 * untuk satu order sebesar `lot`, memakai rumus P&L yang sama persis dengan
 * calculatePositionPnl (pointSize × contractSize × lot, plus konversi mata
 * uang quote untuk pasangan USD-base / JPY). Tidak dibulatkan ke 2 desimal
 * supaya nilai kecil (mis. SOLUSDT lot 0,01) tetap akurat untuk konversi balik.
 */
export function pointsToAccountMoney(
  symbol: BotConfig['symbol'],
  points: number,
  lot: number,
  livePrice?: number
): number {
  const meta = getSymbolMeta(symbol, livePrice);
  const price = meta.basePrice > 0 ? meta.basePrice : 1;
  return rawPositionPnlUsd(symbol, 'BUY', lot, price, price + points * meta.pointSize);
}

/**
 * Kebalikan pointsToAccountMoney: pengguna mengisi TP/SL dalam mata uang
 * akun, sistem menyimpan poin internal. Hasil dibulatkan ke poin terdekat
 * dan tidak pernah di bawah `minPoints` (0 untuk SL nonaktif).
 */
export function accountMoneyToPoints(
  symbol: BotConfig['symbol'],
  money: number,
  lot: number,
  minPoints = 5,
  livePrice?: number
): number {
  if (!Number.isFinite(money) || money <= 0) return minPoints;
  const perPoint = pointsToAccountMoney(symbol, 1, lot, livePrice);
  if (!(perPoint > 0)) return minPoints;
  return Math.max(minPoints, Math.round(money / perPoint));
}


/**
 * TP/SL diatur pengguna dalam mata uang per order di formulir. Formulir
 * mengonversi $ -> poin memakai lot referensi (GRID: lot per tingkat,
 * CUSTOM: lot dasar), jadi poin tersimpan hanya persis untuk lot referensi
 * itu. Order dengan lot lain (mis. order pertama GRID memakai lot dasar)
 * harus diskalakan jaraknya supaya nilai $ per order tetap sama persis:
 *   jarakHarga = TP$ / (lotOrder x nilaiPoin)
 *              = poinTersimpan x pointSize x lotReferensi / lotOrder
 * Tanpa skala ini TP order lot dasar berbeda $ dari yang ditampilkan
 * formulir, dan jarak TP antarorder terlihat tidak tetap.
 */
export function tpSlReferenceLot(
  config: Pick<BotConfig, 'botType' | 'baseVolumeLot' | 'orderPerLevelLot'>
): number {
  const lot = config.botType === 'GRID' ? config.orderPerLevelLot : config.baseVolumeLot;
  return lot > 0 ? lot : 0.01;
}

export function orderStopDistances(
  config: Pick<
    BotConfig,
    'symbol' | 'botType' | 'baseVolumeLot' | 'orderPerLevelLot' | 'takeProfitPoints' | 'stopLossPoints'
  >,
  orderLot: number
): { tpDistancePrice: number; slDistancePrice: number; tpPoints: number; slPoints: number } {
  const meta = getSymbolMeta(config.symbol);
  const lot = orderLot > 0 ? orderLot : tpSlReferenceLot(config);
  const scale = tpSlReferenceLot(config) / lot;
  const tpPoints = config.takeProfitPoints * scale;
  const slPoints = (config.stopLossPoints || 0) * scale;
  return {
    tpDistancePrice: tpPoints * meta.pointSize,
    slDistancePrice: slPoints * meta.pointSize,
    tpPoints,
    slPoints,
  };
}

/** Harga TP/SL persis dari harga entry order ini, sesuai $ per order. */
export function computeOrderStops(
  config: Pick<
    BotConfig,
    'symbol' | 'botType' | 'baseVolumeLot' | 'orderPerLevelLot' | 'takeProfitPoints' | 'stopLossPoints'
  >,
  side: 'BUY' | 'SELL',
  entryPrice: number,
  orderLot: number
): { takeProfit: number; stopLoss: number; tpDistancePrice: number; slDistancePrice: number } {
  const meta = getSymbolMeta(config.symbol, entryPrice);
  const { tpDistancePrice, slDistancePrice } = orderStopDistances(config, orderLot);
  const round = (v: number) => Number(v.toFixed(meta.decimals));
  return {
    takeProfit: round(side === 'BUY' ? entryPrice + tpDistancePrice : entryPrice - tpDistancePrice),
    stopLoss:
      slDistancePrice > 0
        ? round(side === 'BUY' ? entryPrice - slDistancePrice : entryPrice + slDistancePrice)
        : 0,
    tpDistancePrice,
    slDistancePrice,
  };
}

/**
 * Pengali preset yang sudah ada sejak lama, relatif terhadap jarak dasar
 * pair (SYMBOL_POINT_DEFAULTS). Tidak diubah oleh fitur timeframe:
 * Konservatif grid x1,35 / TP x1,25 / SL x1,15; Optimal x1; Agresif
 * grid x0,7 / TP x0,75 / SL x0,85. CUSTOM memakai pengali Optimal (x1)
 * hanya sebagai acuan hitung ulang saat timeframe/pair diganti.
 */
export const PRESET_POINT_MULTIPLIERS: Record<
  StrategyMode,
  { grid: number; takeProfit: number; stopLoss: number }
> = {
  CONSERVATIVE: { grid: 1.35, takeProfit: 1.25, stopLoss: 1.15 },
  OPTIMAL: { grid: 1, takeProfit: 1, stopLoss: 1 },
  AGGRESSIVE: { grid: 0.7, takeProfit: 0.75, stopLoss: 0.85 },
  CUSTOM: { grid: 1, takeProfit: 1, stopLoss: 1 },
};

export interface TimeframeGridPoints extends InstrumentPointDefaults {
  /** ATR(14) timeframe bot dalam poin. */
  atrPoints: number;
  /** Batas bawah/atas yang dipakai (poin), per jarak. */
  bounds: {
    gridStep: { min: number; max: number };
    takeProfit: { min: number; max: number };
    stopLoss: { min: number; max: number };
  };
  /** True bila hasil ATR mentah kena batas min/max. */
  clamped: { gridStep: boolean; takeProfit: boolean; stopLoss: boolean };
}

/**
 * Jarak grid/TP/SL dari volatilitas timeframe bot (ATR 14 candle TF itu).
 *
 * Rumus (poin; ATRpoin = ATR harga / pointSize):
 *   grid = 0,85 x ATRpoin x pengaliPreset.grid
 *   TP   = 0,85 x ATRpoin x (TPdasar/gridDasar) x pengaliPreset.takeProfit
 *   SL   = 0,85 x ATRpoin x (SLdasar/gridDasar) x pengaliPreset.stopLoss
 * 0,85 adalah faktor yang sama dengan grid dinamis yang sudah berjalan
 * (effectiveStep = clamp(ATR x 0,85, ...)), dan rasio TP/SL terhadap grid
 * diambil dari jarak dasar pair itu sendiri, jadi karakter tiap pair
 * (mis. XAUUSD TP 1,4x grid, SL 2,4x grid) tidak berubah.
 *
 * Batas per pair (dari jarak dasar pair, bukan angka global):
 *   min = 0,5 x jarak dasar, max = 3 x jarak dasar, untuk grid/TP/SL.
 * TF kecil (M5) tidak bisa membuat grid lebih rapat dari separuh jarak
 * dasar pair sehingga order tidak menumpuk risiko; TF besar (H4) tidak
 * bisa membuat jarak lebih lebar dari 3x dasar. Hasil dibulatkan bersih
 * (roundCleanPoints) lalu dijepit lagi ke [min, max].
 *
 * Mengembalikan null bila ATR tidak tersedia (<= 0 / bukan angka) supaya
 * pemanggil mempertahankan nilai yang ada, bukan menimpanya dengan tebakan.
 */
export function getTimeframeGridPoints(
  symbol: BotConfig['symbol'],
  atrPrice: number,
  mode: StrategyMode,
  livePrice?: number
): TimeframeGridPoints | null {
  if (!Number.isFinite(atrPrice) || atrPrice <= 0) return null;
  const meta = getSymbolMeta(symbol, livePrice);
  const base = getDefaultPointsForSymbol(symbol, livePrice);
  const mult = PRESET_POINT_MULTIPLIERS[mode] || PRESET_POINT_MULTIPLIERS.CUSTOM;
  const atrPoints = atrPrice / meta.pointSize;
  const tpRatio = base.gridStepPoints > 0 ? base.takeProfitPoints / base.gridStepPoints : 1.4;
  const slRatio = base.gridStepPoints > 0 ? base.stopLossPoints / base.gridStepPoints : 2.4;

  const bound = (basePoints: number) => ({
    min: Math.max(5, Math.round(basePoints * 0.5)),
    max: Math.round(basePoints * 3),
  });
  const bounds = {
    gridStep: bound(base.gridStepPoints),
    takeProfit: bound(base.takeProfitPoints),
    stopLoss: bound(base.stopLossPoints),
  };
  const fit = (raw: number, b: { min: number; max: number }) => ({
    points: Math.min(b.max, Math.max(b.min, roundCleanPoints(raw))),
    clamped: raw < b.min || raw > b.max,
  });

  const grid = fit(0.85 * atrPoints * mult.grid, bounds.gridStep);
  const tp = fit(0.85 * atrPoints * tpRatio * mult.takeProfit, bounds.takeProfit);
  const sl = fit(0.85 * atrPoints * slRatio * mult.stopLoss, bounds.stopLoss);

  return {
    gridStepPoints: grid.points,
    takeProfitPoints: tp.points,
    stopLossPoints: sl.points,
    maxSpreadPoints: base.maxSpreadPoints,
    atrPoints: Math.round(atrPoints),
    bounds,
    clamped: { gridStep: grid.clamped, takeProfit: tp.clamped, stopLoss: sl.clamped },
  };
}

export function getPresetOverrides(
  mode: StrategyMode,
  symbol: BotConfig['symbol'],
  livePrice?: number,
  atrPrice?: number
): Partial<BotConfig> {
  const base = getDefaultPointsForSymbol(symbol, livePrice);
  // Bila ATR timeframe bot tersedia, jarak preset dihitung dari volatilitas
  // TF itu; tanpa ATR perilakunya persis seperti sebelumnya (jarak dasar
  // pair x pengali preset).
  const tfPoints =
    atrPrice && atrPrice > 0 ? getTimeframeGridPoints(symbol, atrPrice, mode, livePrice) : null;
  const points = tfPoints ?? {
    gridStepPoints: roundCleanPoints(base.gridStepPoints * PRESET_POINT_MULTIPLIERS[mode].grid),
    takeProfitPoints: roundCleanPoints(
      base.takeProfitPoints * PRESET_POINT_MULTIPLIERS[mode].takeProfit
    ),
    stopLossPoints: roundCleanPoints(base.stopLossPoints * PRESET_POINT_MULTIPLIERS[mode].stopLoss),
    maxSpreadPoints: base.maxSpreadPoints,
  };

  switch (mode) {
    case 'CONSERVATIVE':
      return {
        strategyMode: 'CONSERVATIVE',
        direction: 'REVERSAL',
        baseVolumeLot: 0.01,
        orderPerLevelLot: 0.01,
        gridLevels: 2,
        dynamicGridEnabled: true,
        gridStepPoints: points.gridStepPoints,
        takeProfitPoints: points.takeProfitPoints,
        stopLossPoints: points.stopLossPoints,
        maxSpreadPoints: points.maxSpreadPoints,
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
        gridStepPoints: points.gridStepPoints,
        takeProfitPoints: points.takeProfitPoints,
        stopLossPoints: points.stopLossPoints,
        maxSpreadPoints: points.maxSpreadPoints,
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
        gridStepPoints: points.gridStepPoints,
        takeProfitPoints: points.takeProfitPoints,
        stopLossPoints: points.stopLossPoints,
        maxSpreadPoints: points.maxSpreadPoints,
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
          ? `Target ${pctVal}% (${formatMoney(targetUsd, { signed: true })})`
          : `Target ${formatMoney(targetUsd, { signed: true })}`,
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
      activeEventTitle: `spread ${Math.round(spreadPoints)} poin > batas ${config.maxSpreadPoints} poin`,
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
      sellReasonsId.push(`RSI menguat (${tech.rsi.toFixed(1)})`);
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

/**
 * Anchor siklus hanya boleh di-reset bila harga sudah keluar melewati
 * batas luar grid sejauh satu langkah lagi DAN tidak ada posisi/order
 * pending. Di dalam rentang itu anchor TIDAK bergerak mengikuti harga,
 * supaya level limit diam dan benar-benar bisa tersentuh.
 */
/** Recentering anchor HANYA bila harga keluar melewati batas luar grid
 * satu langkah lagi DAN bot tidak punya posisi maupun pending. Selama
 * harga masih di dalam rentang itu anchor/level pending diam terkunci
 * menunggu disentuh — tidak trailing mengikuti harga (bukti 21 Des
 * 14.42: BUY L1 ikut bergerak 3650.61 -> 3649.28 -> 3649.48, jarak
 * terdekat dipertahankan ~1.13, order tidak pernah masuk). */
export function shouldRecenterGridAnchor(args: {
  anchorPrice: number;
  midPrice: number;
  effectiveStepPrice: number;
  gridLevels: number;
  openCount: number;
  pendingCount: number;
}): boolean {
  if (args.openCount > 0 || args.pendingCount > 0) return false;
  return gridAnchorResetNeeded(
    args.anchorPrice,
    args.midPrice,
    args.effectiveStepPrice,
    args.gridLevels
  );
}

export function gridAnchorResetNeeded(
  anchorPrice: number,
  midPrice: number,
  effectiveStepPrice: number,
  gridLevels: number
): boolean {
  if (!(anchorPrice > 0) || !(midPrice > 0) || !(effectiveStepPrice > 0)) return false;
  return Math.abs(midPrice - anchorPrice) > (Math.max(1, gridLevels) + 1) * effectiveStepPrice;
}

/** Anchor harus harga absolut yang masuk akal terhadap harga berjalan.
 * Nilai offset relatif (mis. TP $1 tersimpan sebagai anchor 1.00 pada
 * XAUUSD 3665) adalah data rusak, bukan harga. */
export function isPlausiblePriceAnchor(anchor: number, midPrice: number): boolean {
  return (
    Number.isFinite(anchor) && anchor > 0 &&
    Number.isFinite(midPrice) && midPrice > 0 &&
    Math.abs(anchor - midPrice) / midPrice <= 0.2
  );
}

/** Batas order terbuka+pending satu bot GRID: dua sisi x tingkat.
 * Konfigurasi 2 tingkat = maksimum 4 order, sesuai ringkasan risiko
 * kartu bot. Batas ini ditegakkan di eksekusi, bukan hanya tampilan:
 * bukti uji 21 Des bot 2 tingkat membuka 9 order SELL sekaligus
 * (eksposur SL ~$27 vs janji ~$12) karena jalur level lanjutan tidak
 * pernah menghitung jumlah order bot yang sudah terbuka. */
export function maxGridOpenOrders(config: BotConfig): number {
  return 2 * Math.max(1, Math.round(config.gridLevels || 1));
}

export function gridOrderLimitReached(
  config: BotConfig,
  openCount: number,
  pendingCount = 0
): boolean {
  return openCount + pendingCount >= maxGridOpenOrders(config);
}

export function computeProjectedGridLevels(
  config: BotConfig,
  midPrice: number,
  candles: Candle[],
  openPositions: OpenPosition[],
  anchorOverride?: number,
  stepOverride?: number
): {
  anchorPrice: number;
  /** True bila anchor awal terlalu jauh dari harga berjalan dan digeser mendekat. */
  anchorAdjusted: boolean;
  effectiveStepPrice: number;
  upperBound: number;
  lowerBound: number;
  levels: GridLevelOrder[];
} {
  const meta = getSymbolMeta(config.symbol, midPrice);
  const tech = computeTechnicalSnapshot(candles, meta.decimals);

  const baseStepPrice = config.gridStepPoints * meta.pointSize;
  // Langkah grid siklus yang sudah terkunci dipakai apa adanya; langkah
  // dinamis ATR hanya dihitung saat siklus baru dimulai, bukan tiap tick.
  const effectiveStepPrice =
    typeof stepOverride === 'number' && stepOverride > 0
      ? stepOverride
      : config.dynamicGridEnabled && tech.atr > 0
        ? Math.max(baseStepPrice * 0.75, Math.min(baseStepPrice * 1.6, tech.atr * 0.85))
        : baseStepPrice;

  // Anchor tersimpan siklus dipakai apa adanya dan TIDAK digeser mengikuti
  // harga berjalan — level limit harus diam supaya bisa tersentuh. Tanpa
  // anchor tersimpan (pratinjau formulir bot baru), anchor pratinjau dari
  // harga berjalan dibatasi satu langkah agar tidak basi.
  // Anchor tersimpan yang tidak masuk akal terhadap harga berjalan
  // (offset relatif tampil sebagai harga: anchor 1.00, grid -1.50-3.50,
  // jarak $3665) dibuang dan dihitung ulang sekali dari harga berjalan.
  const hasLockedAnchor =
    typeof anchorOverride === 'number' && isPlausiblePriceAnchor(anchorOverride, midPrice);
  const rawAnchor = hasLockedAnchor
    ? (anchorOverride as number)
    : config.dynamicGridEnabled && tech.ema20 > 0
      ? midPrice * 0.65 + tech.ema20 * 0.35
      : midPrice;
  const maxAnchorDistance = Math.max(effectiveStepPrice, meta.pointSize);
  const clampedAnchor = hasLockedAnchor
    ? rawAnchor
    : Math.min(midPrice + maxAnchorDistance, Math.max(midPrice - maxAnchorDistance, rawAnchor));
  const anchorAdjusted = Math.abs(clampedAnchor - rawAnchor) > meta.pointSize / 2;
  const anchorPrice = Number(clampedAnchor.toFixed(meta.decimals));

  const levels: GridLevelOrder[] = [];

  for (let lvl = 1; lvl <= config.gridLevels; lvl++) {
    // Semua tingkat memakai lot per tingkat dari formulir, termasuk
    // tingkat 1/order pertama. Lot dasar lama (preset 0.02) dulu
    // membuka order awal L0 di luar konfigurasi bot uji lot 0.01.
    const lot = config.orderPerLevelLot;
    // Jarak TP/SL per tingkat diskalakan lot tingkat itu supaya nilai $
    // per order sama dengan formulir (lot referensi = lot per tingkat).
    const { tpDistancePrice: tpDistance, slDistancePrice: slDistance } =
      orderStopDistances(config, lot);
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
    anchorAdjusted,
    effectiveStepPrice,
    upperBound,
    lowerBound,
    levels,
  };
}


/** Jenis order pending sungguhan untuk satu level grid terhadap quote
 * broker saat ini. Level REVERSAL (BUY di bawah harga, SELL di atas)
 * adalah limit; level TREND (BUY di atas, SELL di bawah) adalah stop.
 * Level yang sudah terlewati harga adalah 'market' (pending limit di
 * harga itu akan ditolak broker / langsung terpicu). */
export type GridPendingKind = 'limit' | 'stop' | 'market';
export function pendingKindForGridLevel(args: {
  side: 'BUY' | 'SELL';
  levelPrice: number;
  bid: number;
  ask: number;
  direction?: string;
}): GridPendingKind {
  const { side, levelPrice, bid, ask } = args;
  if (!(levelPrice > 0) || !(bid > 0) || !(ask > 0)) return 'market';
  // Level yang sudah terlewati harga = market, apa pun arah gridnya:
  // memasang stop/limit di sisi yang salah hanya memicu seketika atau
  // ditolak broker.
  if (args.direction === 'TREND') {
    if (side === 'BUY') return levelPrice > ask ? 'stop' : 'market';
    return levelPrice < bid ? 'stop' : 'market';
  }
  if (side === 'BUY') return levelPrice < ask ? 'limit' : 'market';
  return levelPrice > bid ? 'limit' : 'market';
}

/** Rencana pemasangan pending broker sungguhan untuk level grid bot:
 * hanya level yang belum punya pending broker (sisi+harga sama) dan
 * belum terisi posisi, dibatasi sisa kuota order bot. Proyeksi level
 * TIDAK menggantikan pending broker: tanpa rencana ini tidak ada
 * limit order diam di MT5 yang bisa tersentuh harga. */
export function planGridPendingPlacements(args: {
  levels: Array<{ level: number; side: 'BUY' | 'SELL'; price: number; lot: number; status?: string }>;
  existingPending: Array<{ side: 'BUY' | 'SELL'; openPrice: number }>;
  openPositions: Array<{ side: 'BUY' | 'SELL'; gridLevel?: number }>;
  maxOrders: number;
  bid: number;
  ask: number;
  priceTolerance: number;
  direction?: string;
}): Array<{ level: number; side: 'BUY' | 'SELL'; price: number; lot: number; kind: GridPendingKind }> {
  const used = args.existingPending.length + args.openPositions.length;
  let slots = Math.max(0, args.maxOrders - used);
  const plan: Array<{ level: number; side: 'BUY' | 'SELL'; price: number; lot: number; kind: GridPendingKind }> = [];
  for (const lvl of args.levels) {
    if (slots <= 0) break;
    if (lvl.status === 'FILLED') continue;
    const alreadyPending = args.existingPending.some(
      (o) => o.side === lvl.side && Math.abs(o.openPrice - lvl.price) <= args.priceTolerance
    );
    if (alreadyPending) continue;
    const alreadyFilled = args.openPositions.some(
      (pos) => pos.side === lvl.side && pos.gridLevel === lvl.level
    );
    if (alreadyFilled) continue;
    plan.push({
      level: lvl.level,
      side: lvl.side,
      price: lvl.price,
      lot: lvl.lot,
      kind: pendingKindForGridLevel({ side: lvl.side, levelPrice: lvl.price, bid: args.bid, ask: args.ask, direction: args.direction }),
    });
    slots -= 1;
  }
  return plan;
}

/** Tab yang terlihat pengguna adalah eksekutor: bila lease dipegang
 * sesi lain terus-menerus padahal tab ini yang sedang dilihat,
 * ambil alih secara eksplisit. Tab tersembunyi tidak pernah merebut,
 * supaya dua tab tidak bergantian menolak order. */
export function shouldTakeoverExecutorLease(args: {
  documentVisible: boolean;
  heldByOtherMs: number;
}): boolean {
  return args.documentVisible && args.heldByOtherMs >= 10_000;
}

/** Jeda antre rate limit: hormati Retry-After server, naik bertahap,
 * dibatasi 60 detik. Pesan ke pengguna menyebut angka ini. */
export function rateLimitRetryDelayMs(retryAfterSeconds: number, attempt: number): number {
  const base = Number.isFinite(retryAfterSeconds) && retryAfterSeconds > 0 ? retryAfterSeconds * 1000 : 5_000;
  return Math.min(60_000, Math.round(base * Math.pow(1.5, Math.max(0, attempt))));
}

function rawPositionPnlUsd(
  symbol: BotConfig['symbol'],
  side: 'BUY' | 'SELL',
  lot: number,
  entryPrice: number,
  exitPrice: number,
  quoteToUsdRate?: number
): number {
  const meta = getSymbolMeta(symbol);
  const clean = String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/^.*:/, '')
    .replace(/[^A-Z0-9]/g, '');
  const diff = side === 'BUY' ? exitPrice - entryPrice : entryPrice - exitPrice;
  const rawQuotePnl = diff * lot * meta.contractSize;

  // Explicit conversion factor wins if caller provides live FX cross rate
  if (quoteToUsdRate && Number.isFinite(quoteToUsdRate) && quoteToUsdRate > 0) {
    return rawQuotePnl * quoteToUsdRate;
  }

  // Exact USD conversion for USD-base forex pairs (USDJPY, USDCHF, USDCAD, USDIDR)
  if (
    clean.startsWith('USD') &&
    (clean.endsWith('JPY') ||
      clean.endsWith('CHF') ||
      clean.endsWith('CAD') ||
      clean.endsWith('IDR'))
  ) {
    return rawQuotePnl / Math.max(0.0001, exitPrice);
  }

  // Approximate fallback conversion for JPY cross pairs & Nikkei 225 when no USDJPY rate is passed
  if (clean.endsWith('JPY') || clean === 'JP225') {
    return rawQuotePnl / Math.max(1, exitPrice);
  }

  // Quote currency is USD / USDT (metals, oil, US indices, major FX XXXUSD, crypto *USDT, US stocks)
  return rawQuotePnl;
}

export function calculatePositionPnl(
  symbol: BotConfig['symbol'],
  side: 'BUY' | 'SELL',
  lot: number,
  entryPrice: number,
  exitPrice: number,
  quoteToUsdRate?: number
): number {
  return Number(
    rawPositionPnlUsd(symbol, side, lot, entryPrice, exitPrice, quoteToUsdRate).toFixed(2)
  );
}
