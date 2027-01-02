export type Language = 'id' | 'en';
export type ThemeMode = 'dark' | 'light';
export type ExecutionMode = 'demo' | 'exness_bridge';
export type DailyTargetUnit = 'USD' | 'PCT';

export interface GlobalDailyTargetConfig {
  enabled: boolean;
  unit: DailyTargetUnit;
  usd: number;
  pct: number;
  /** Maksimal Loss harian satu panel dengan target: toggle + nominal mata uang akun. */
  maxLossEnabled?: boolean;
  /** Nominal maksimal loss mata uang akun (Rp IDR / $ USD). 0 = nonaktif. */
  maxLoss?: number;
}
export type OrderSoundPreset =
  | 'chime'
  | 'cash_register'
  | 'crystal_bell'
  | 'victory_fanfare'
  | 'digital_ping'
  | 'soft_harp'
  | 'custom_file';

export type SymbolCode = string;

export type AssetClass = 'FOREX' | 'METAL' | 'CRYPTO' | 'INDEX' | 'COMMODITY' | 'STOCK';
export type Timeframe = 'M1' | 'M5' | 'M15' | 'M30' | 'H1' | 'H4';

/** Timeframe yang bisa dipilih per bot (data candle mendukung keenamnya). */
export const BOT_TIMEFRAMES: Timeframe[] = ['M1', 'M5', 'M15', 'M30', 'H1', 'H4'];

/** Bot lama yang belum punya timeframe sendiri dibaca sebagai M15. */
export const DEFAULT_BOT_TIMEFRAME: Timeframe = 'M15';

export function isTimeframe(raw: unknown): raw is Timeframe {
  return raw === 'M1' || raw === 'M5' || raw === 'M15' || raw === 'M30' || raw === 'H1' || raw === 'H4';
}

/**
 * Timeframe bot ini sendiri — menentukan candle sinyal masuk dan jarak
 * grid/TP/SL berbasis ATR. Terpisah dari timeframe chart: mengganti chart
 * tidak mengubah bot. Bot lama tanpa field ini = M15.
 */
export function resolveBotTimeframe(
  config: Pick<BotConfig, 'timeframe'> | null | undefined
): Timeframe {
  return isTimeframe(config?.timeframe) ? config.timeframe : DEFAULT_BOT_TIMEFRAME;
}

/** Nomor seri bot yang valid: BOT-001 s.d. BOT-9999. */
export function isBotSerial(raw: unknown): raw is string {
  return typeof raw === 'string' && /^BOT-\d{3,4}$/.test(raw);
}

/**
 * Nomor seri pendek dan stabil untuk satu bot. Bot baru mendapat seri
 * urut saat dibuat (disimpan bersama bot); bot lama tanpa seri mendapat
 * seri turunan deterministik dari botId-nya, jadi labelnya sama di kartu
 * bot, posisi, pending, dan jurnal di sesi mana pun.
 */
export function botSerialLabel(botId: string, serial?: string | null): string {
  if (isBotSerial(serial)) return serial;
  let hash = 0;
  const raw = String(botId || '');
  for (let i = 0; i < raw.length; i++) {
    hash = (hash * 31 + raw.charCodeAt(i)) >>> 0;
  }
  return `BOT-${String((hash % 900) + 100).padStart(3, '0')}`;
}
export type TradeDirection = 'REVERSAL' | 'TREND' | 'NEUTRAL';
export type StrategyMode = 'CUSTOM' | 'CONSERVATIVE' | 'OPTIMAL' | 'AGGRESSIVE';
export type BotType = 'GRID' | 'CUSTOM' | 'SCALPING';

/** 17 EA scalping preset (27 Des 2026; ke-14 31 Des 2026; 3 EA pola publik 2 Jan 2027). Terbuka untuk semua paket. */
export type ScalpingStrategyId =
  | 'EMA_PULLBACK'
  | 'SUPERTREND_MOMENTUM'
  | 'ICHIMOKU_KUMO'
  | 'BOLLINGER_SQUEEZE'
  | 'DONCHIAN_BREAKOUT'
  | 'LONDON_BREAKOUT'
  | 'VWAP_REVERSION'
  | 'RANGE_STOCHASTIC'
  | 'MACD_ZERO'
  | 'KELTNER_PULLBACK'
  | 'CCI_EXTREME'
  | 'NY_OPENING_RANGE'
  | 'GRID_MICRO'
  | 'RANGE_REJECTION_SIDEWAYS'
  | 'GOLD_BREAKOUT_SR'
  | 'NIGHT_SCALPER'
  | 'GOLD_SINGLE_SCALPER';

/** Mode Mira AI Scanner Pro (khusus paket Pro). */
export type ScannerMode = 'FILTER' | 'INFO' | 'APPROVAL';

/**
 * Filter entry pilihan pengguna khusus 4 EA breakout (Bollinger Squeeze,
 * Donchian, London, NY Opening Range). 'none' = perilaku lama, entry
 * langsung saat breakout. Filter lain menunda/menyaring entry; bukan
 * janji hasil — pilihan pengguna sendiri, bawaan 'none'.
 */
export type EntryFilter = 'none' | 'rejection' | 'fvg' | 'momentum';

export type ScannerDecisionStatus =
  | 'PASSED'
  | 'HELD'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'REJECTED'
  | 'EXPIRED'
  | 'ERROR';

export interface ScannerCheck {
  key: 'HTF_TREND' | 'REGIME_ADX' | 'ATR' | 'SPREAD' | 'NEWS' | 'SESSION' | 'CORRELATION' | 'RISK_LIMIT';
  label: string;
  status: 'PASS' | 'WARN' | 'FAIL';
  detail: string;
  points: number;
  maxPoints: number;
}

export interface ChartAnnotation {
  trendline: { x1: number; y1: number; x2: number; y2: number; direction: 'UP' | 'DOWN' | 'FLAT' } | null;
  support: number | null;
  resistance: number | null;
  pattern: {
    name: string;
    points: Array<{ x: number; y: number }>;
  } | null;
  indicatorSeries: Array<{ label: string; color: string; values: Array<number | null> }>;
  sessionRange: { high: number; low: number; label: string } | null;
}

/** Satu keputusan Mira AI Scanner Pro, disimpan di jurnal scanner. */
export interface ScannerJournalEntry {
  id: string;
  botId: string;
  botName: string;
  strategyId: ScalpingStrategyId;
  strategyName: string;
  symbol: SymbolCode;
  timeframe: Timeframe;
  side: 'BUY' | 'SELL';
  mode: ScannerMode;
  status: ScannerDecisionStatus;
  /** Skor kualitas sinyal 0-100, BUKAN peluang menang. */
  score: number;
  checks: ScannerCheck[];
  reasons: string[];
  entryPrice: number;
  stopLoss: number;
  takeProfit: number;
  lot: number;
  riskUsd: number;
  executionMode: ExecutionMode;
  signalBarTime: number;
  createdAt: number;
  expiresAt?: number;
  decidedAt?: number;
  /** Candle snapshot desain B (maks ~80) untuk render ulang jurnal/WA. */
  candles: Candle[];
  annotation: ChartAnnotation;
  /** Status kirim snapshot ke grup WhatsApp pelanggan. */
  waStatus?: 'QUEUED' | 'SENT' | 'FAILED' | 'SKIPPED_PREF' | 'SKIPPED_NO_GROUP';
  waError?: string;
  /** Hasil akhir posisi yang dibuka dari sinyal ini, bila sudah tertutup. */
  outcomePnl?: number;
  outcomeReason?: string;
  positionId?: string;
  /**
   * Shadow outcome sinyal ditahan: simulasi server dari data harga
   * sesudah sinyal (entry/SL/TP yang sama, mana tersentuh duluan).
   * Bukan order sungguhan; kosong bila belum dapat dihitung jujur.
   */
  shadowOutcomePnl?: number;
  shadowOutcomeR?: number;
  shadowOutcomeReason?: 'TP_HIT' | 'STOP_LOSS' | 'TIME_STOP';
  shadowResolvedAt?: number;
}
export type IndicatorKind =
  | 'PRICE'
  | 'EMA'
  | 'SMA'
  | 'MACD_LINE'
  | 'MACD_SIGNAL'
  | 'RSI'
  | 'BB_UPPER'
  | 'BB_MIDDLE'
  | 'BB_LOWER'
  | 'ICHIMOKU_TENKAN'
  | 'ICHIMOKU_KIJUN'
  | 'ICHIMOKU_SENKOU_A'
  | 'ICHIMOKU_SENKOU_B'
  | 'ICHIMOKU_CHIKOU'
  | 'VWAP'
  | 'SUPERTREND'
  | 'ATR'
  | 'STOCH_K'
  | 'STOCH_D'
  | 'ADX'
  | 'ADX_PLUS_DI'
  | 'ADX_MINUS_DI'
  | 'CCI'
  | 'WILLIAMS_R'
  | 'DONCHIAN_UPPER'
  | 'DONCHIAN_MIDDLE'
  | 'DONCHIAN_LOWER'
  | 'KELTNER_UPPER'
  | 'KELTNER_MIDDLE'
  | 'KELTNER_LOWER'
  | 'PARABOLIC_SAR';
export type CustomCrossDirection = 'BOTH' | 'BUY_ONLY' | 'SELL_ONLY';

export type ConfirmationAppliesTo = 'BOTH' | 'BUY' | 'SELL';

/**
 * Satu syarat konfirmasi entry bot CUSTOM (fitur Advanced/Pro).
 * Entry hanya dibuka bila aturan utama terpicu DAN semua konfirmasi yang
 * berlaku untuk arah itu terpenuhi pada candle tertutup yang sama.
 * Contoh: EMA 20 x EMA 50 dikonfirmasi RSI(14) > 50 untuk BUY, atau
 * Harga > EMA(200). Perbandingan bisa ke nilai tetap atau indikator lain.
 */
export interface CustomEntryConfirmation {
  id: string;
  indicator: IndicatorKind;
  period: number;
  operator: 'ABOVE' | 'BELOW';
  compareKind: 'VALUE' | 'INDICATOR';
  /** Nilai tetap pembanding (dipakai bila compareKind = 'VALUE'). */
  value: number;
  compareIndicator: IndicatorKind;
  comparePeriod: number;
  appliesTo: ConfirmationAppliesTo;
}

export interface CustomIndicatorRule {
  fastIndicator: IndicatorKind;
  fastPeriod: number;
  slowIndicator: IndicatorKind;
  slowPeriod: number;
  crossDirection: CustomCrossDirection;
  rsiOversold: number;
  rsiOverbought: number;
  maxPositions: number;
  /** Konfirmasi entry tambahan (Advanced maks 2, Pro maks 4). */
  confirmations?: CustomEntryConfirmation[];
}

export interface SymbolMeta {
  symbol: SymbolCode;
  tvSymbol: string;
  name: string;
  assetClass: AssetClass;
  decimals: number;
  pointSize: number;
  contractSize: number; // e.g., 100 oz for XAUUSD, 100000 for FX, 1 for Crypto
  typicalSpreadPoints: number;
  basePrice: number;
}

export interface BotConfig {
  id: string;
  name: string;
  botType: BotType;
  symbol: SymbolCode;
  direction: TradeDirection;
  /**
   * Timeframe bot ini (M1/M5/M15/M30/H1/H4). Opsional untuk bot lama yang
   * tersimpan sebelum fitur ini — dibaca M15 lewat resolveBotTimeframe.
   */
  timeframe?: Timeframe;
  customRule?: CustomIndicatorRule;
  /** EA scalping preset terpilih (botType SCALPING). */
  scalpingStrategyId?: ScalpingStrategyId;
  /**
   * Mira AI Scanner Pro: hanya berlaku paket Pro. Bot lama tanpa field
   * ini dibaca FILTER (bawaan) tetapi scanner tetap tidak jalan untuk
   * non-Pro. Pengguna Pro bisa memilih mode; scannerEnabled=false
   * mematikan scanner walau Pro.
   */
  scannerEnabled?: boolean;
  scannerMode?: ScannerMode;
  /**
   * Filter entry EA breakout pilihan pengguna. Bot lama tanpa field ini
   * dibaca 'none' (entry langsung breakout, perilaku lama). Diabaikan
   * untuk EA non-breakout.
   */
  entryFilter?: EntryFilter;
  /** Id strategi tersimpan asal bot ini (perpustakaan strategi), bila ada. */
  strategyId?: string;
  strategyName?: string;
  baseVolumeLot: number; // Default 0.02
  strategyMode: StrategyMode;
  dynamicGridEnabled: boolean; // Default true
  gridLevels: number; // Default 2
  orderPerLevelLot: number; // Default 0.01
  gridStepPoints: number; // e.g., 250 points ($2.50 on XAUUSD)
  takeProfitPoints: number; // e.g., 350 points
  stopLossPoints: number; // Per-order SL in points (0 = disabled / equity SL only)
  stopLossPercent: number; // Equity stop %
  smartProtectionEnabled: boolean; // Default true
  highImpactEnabled: boolean;
  highImpactBeforeMin: number; // Default 10
  highImpactAfterMin: number; // Default 40
  medImpactEnabled: boolean;
  medImpactBeforeMin: number; // Default 5
  medImpactAfterMin: number; // Default 20
  noTradingWindowEnabled: boolean;
  noTradingBeforeMin: number; // Default 30
  noTradingAfterMin: number; // Default 30
  maxDailyDrawdownPct: number; // Real-account guard e.g., 5%
  maxSpreadPoints: number; // Spread spike guard e.g., 45
  dailyTargetEnabled?: boolean; // Optional toggle: pause new entries once daily profit target is met
  dailyTargetUnit?: DailyTargetUnit; // 'USD' ($) or 'PCT' (% of balance)
  dailyTargetUsd?: number; // Target daily realized profit in USD
  dailyTargetPct?: number; // Target daily realized profit in % of account balance
  /**
   * Batas aktif EA: epoch ms sampai jam berapa WIB bot boleh entry baru.
   * null/kosong = tanpa deadline (perilaku lama). Lewat deadline bot
   * tidak entry baru di semua jalur (demo server, real, penjaga order
   * server); posisi terbuka tidak ditutup paksa kecuali pilihan di bawah.
   */
  activeUntilMs?: number | null;
  /** Pilihan pengguna: tutup posisi bot ini saat deadline lewat. */
  closeOnDeadline?: boolean;
}

export interface Candle {
  time: number; // unix seconds
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface MarketQuote {
  symbol: SymbolCode;
  bid: number;
  ask: number;
  mid: number;
  spreadPoints: number;
  change24hPct: number;
  timestamp: number;
  source: 'binance_live' | 'fx_live' | 'precision_sim' | 'broker_tickerall';
  /** Simbol persis di broker, mis. XAUUSDm, bila source broker_tickerall. */
  brokerSymbol?: string;
  marketOpen?: boolean;
  marketStatus?: 'OPEN' | 'OPEN_24_7' | 'WEEKEND' | 'DAILY_BREAK' | 'AFTER_HOURS' | 'BROKER_DISABLED';
  nextOpenAtMs?: number | null;
}

export interface NewsEvent {
  id: string;
  title: string;
  currency: string;
  impact: 'HIGH' | 'MEDIUM' | 'NO_TRADE_WINDOW';
  timestamp: number; // unix ms
  forecast?: string;
  previous?: string;
  source?: 'faireconomy_live' | 'market_schedule' | 'manual_test';
}

export interface ProtectionStatus {
  isLocked: boolean;
  reasonCode:
    | 'ACTIVE'
    | 'HIGH_IMPACT_NEWS'
    | 'MEDIUM_IMPACT_NEWS'
    | 'NO_TRADING_WINDOW'
    | 'MARKET_CLOSED'
    | 'SPREAD_SPIKE'
    | 'DAILY_DRAWDOWN_LIMIT'
    | 'DAILY_PROFIT_TARGET'
    | 'EQUITY_STOP';
  activeEventTitle?: string;
  unlockAt?: number; // unix ms
}

export interface GridLevelOrder {
  /** Bot pemilik level proyeksi (multi-bot satu akun+simbol). */
  botId?: string;
  level: number;
  side: 'BUY' | 'SELL';
  price: number;
  lot: number;
  takeProfitPrice: number;
  stopLossPrice: number;
  status: 'PENDING' | 'FILLED';
}

export interface OpenPosition {
  id: string;
  symbol: SymbolCode;
  side: 'BUY' | 'SELL';
  lot: number;
  entryPrice: number;
  currentPrice: number;
  takeProfit: number;
  stopLoss: number;
  gridLevel: number;
  unrealizedPnl: number;
  openedAt: number;
  mode: ExecutionMode;
  botId?: string;
  strategyId?: string;
  /** Snapshot konteks bot (nama/strategi/indikator) untuk notifikasi WA. */
  waBotContext?: string;
  brokerPositionId?: string;
  brokerAccountId?: string;
  accountLogin?: string;
}

export interface ClosedTrade {
  id: string;
  symbol: SymbolCode;
  side: 'BUY' | 'SELL';
  lot: number;
  entryPrice: number;
  exitPrice: number;
  pnl: number;
  gridLevel: number;
  openedAt: number;
  closedAt: number;
  reason:
    | 'TP_HIT'
    | 'GRID_CYCLE'
    | 'STOP_LOSS'
    | 'KILL_SWITCH'
    | 'MAX_LOSS'
    | 'SMART_CLOSE'
    | 'MANUAL_CLOSE'
    | 'UNKNOWN';
  botId?: string;
  strategyId?: string;
  /** Snapshot konteks bot (nama/strategi/indikator) untuk notifikasi WA. */
  waBotContext?: string;
  mode?: ExecutionMode;
  brokerAccountId?: string;
  accountLogin?: string;
  brokerPositionId?: string;
  source?: 'broker' | 'client' | 'demo';
  comment?: string;
}

export interface ActiveBot {
  id: string;
  /** Nomor seri pendek stabil, mis. BOT-001. Ditampilkan di kartu bot,
   * posisi aktif, pending, dan jurnal supaya pemilik order bisa dicocokkan. */
  serial?: string;
  config: BotConfig;
  running: boolean;
  startedAt: number;
  executionMode?: ExecutionMode;
  brokerAccountId?: string;
}

export interface EquityPoint {
  time: number;
  equity: number;
  baselineEquity: number;
  drawdownPct: number;
}

export interface BacktestResult {
  id: string;
  symbol: SymbolCode;
  timeframe: Timeframe;
  strategyMode: StrategyMode;
  initialBalance: number;
  finalBalance: number;
  netProfit: number;
  netProfitPct: number;
  winRate: number;
  profitFactor: number;
  maxDrawdownPct: number;
  baselineMaxDrawdownPct: number;
  sharpeRatio: number;
  totalTrades: number;
  gridCyclesCompleted: number;
  newsSpikesAvoided: number;
  smartProtectionEnabled: boolean;
  equityCurve: EquityPoint[];
  trades: ClosedTrade[];
  createdAt: number;
}

export interface RiskLogEntry {
  id: string;
  symbol: SymbolCode;
  eventType:
    | 'NEWS_PAUSE'
    | 'NO_TRADE_WINDOW'
    | 'DYNAMIC_GRID_SHIFT'
    | 'DRAWDOWN_GUARD'
    | 'DAILY_TARGET_REACHED'
    | 'SPREAD_GUARD'
    | 'BOT_START'
    | 'BOT_STOP';
  severity: 'INFO' | 'WARNING' | 'CRITICAL';
  message: string;
  createdAt: number;
}

export type PlanId = 'BASIC' | 'ADVANCED' | 'PRO';
export type BillingCycle = '1M' | '12M';

export interface PlanQuota {
  id: PlanId;
  name: string;
  popular?: boolean;
  /** Promo pengguna baru: bulan pertama Rp49.000 (coret Rp309.000). */
  promoFirstMonthIdr?: number;
  price1MIdr: number;
  regularPrice1MIdr: number;
  price12MIdr: number;
  maxTraderAccounts: number;
  /** Slot demo lama (Trial Exness sudah dihapus): maksimum 1 di semua paket. */
  maxDemoAccounts: number;
  /** Akun real: Basic 1, Advanced 2, Pro 3. */
  maxRealAccounts: number;
  maxActiveBots: number;
  maxAiAgentUses: number;
  /** Asisten Mira AI balasan/bln: Basic 0 (terkunci, termasuk promo), Advanced 500, Pro 2.000. */
  miraAssistantMonthlyQuota: number;
  /** Konfirmasi entry bot CUSTOM: Basic 0, Advanced 2, Pro 4. */
  maxEntryConfirmations: number;
  /** Strategi kustom tersimpan: Basic 0, Advanced 5, Pro 25. */
  maxSavedStrategies: number;
  canCreateGridBot: boolean;
  canConnectAnyBroker: boolean;
}

export type SubscriptionStatus = 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED';

export interface SubscriptionInvoice {
  transactionId: string;
  externalId: string;
  planId: PlanId;
  billingCycle: BillingCycle;
  amountIdr: number;
  status: SubscriptionStatus;
  checkoutUrl: string;
  createdAtMs: number;
  paidAtMs?: number;
  activeUntilMs?: number;
  /** QRIS GoPay Merchant: harga sebelum kode unik + nominal persis. */
  baseAmountIdr?: number;
  uniqueCode?: number;
  /** Invoice Basic memakai promo pengguna baru Rp49.000. */
  promoApplied?: boolean;
  expiresAtMs?: number;
  qrSvg?: string;
  kind?: 'subscription' | 'autopilot_topup';
  topupDecisions?: number | null;
}

/** Harga internasional USD (checkout USDT), dikunci pengguna 2 Jan 2027. */
export const USDT_PLAN_PRICING_USD: Record<PlanId, Record<BillingCycle, number>> = {
  BASIC: { '1M': 19, '12M': 190 },
  ADVANCED: { '1M': 39, '12M': 390 },
  PRO: { '1M': 69, '12M': 690 },
};

export type UsdtNetwork = 'BEP20' | 'TRC20';

/** Top Up Mira Autopilot: QRIS rupiah (ID) / USDT USD (EN), dikunci pengguna 2 Jan 2027. */
export const AUTOPILOT_TOPUP_PACKAGES = [
  { decisions: 30, priceIdr: 79_000, priceUsd: 5 },
  { decisions: 60, priceIdr: 149_000, priceUsd: 9 },
  { decisions: 120, priceIdr: 249_000, priceUsd: 15 },
] as const;

export interface UsdtInvoice {
  transactionId: string;
  externalId: string;
  planId: PlanId;
  billingCycle: BillingCycle;
  kind: 'subscription' | 'test' | 'autopilot_topup';
  topupDecisions?: number | null;
  network: UsdtNetwork;
  baseAmountUsd: number;
  uniqueCode: number;
  /** Nominal persis yang harus dibayar, mis. "39.00123". */
  amountUsdt: string;
  address: string;
  status: 'PENDING' | 'PAID' | 'EXPIRED' | 'FAILED' | 'REVIEW';
  paid: boolean;
  qrSvg?: string;
  createdAtMs: number;
  expiresAtMs: number;
  paidAtMs?: number | null;
  activeUntilMs?: number | null;
  txHash?: string | null;
  explorerUrl?: string | null;
  paidVia?: string | null;
  reviewReason?: string | null;
}

export interface FintarGatewayConfig {
  configured: boolean;
  mode: 'live' | 'unconfigured';
  webhookConfigured: boolean;
  webhookUrl: string;
}

export const PLAN_QUOTAS: Record<PlanId, PlanQuota> = {
  BASIC: {
    id: 'BASIC',
    name: 'Basic',
    promoFirstMonthIdr: 49000,
    price1MIdr: 49000,
    regularPrice1MIdr: 309000,
    price12MIdr: 257500,
    maxTraderAccounts: 2,
    maxDemoAccounts: 1,
    maxRealAccounts: 1,
    maxActiveBots: 2,
    maxAiAgentUses: 2,
    miraAssistantMonthlyQuota: 0,
    maxEntryConfirmations: 0,
    maxSavedStrategies: 0,
    canCreateGridBot: true,
    canConnectAnyBroker: true,
  },
  ADVANCED: {
    id: 'ADVANCED',
    name: 'Advanced',
    popular: true,
    price1MIdr: 590000,
    regularPrice1MIdr: 590000,
    price12MIdr: 491667,
    maxTraderAccounts: 3,
    maxDemoAccounts: 1,
    maxRealAccounts: 2,
    maxActiveBots: 5,
    maxAiAgentUses: 5,
    miraAssistantMonthlyQuota: 500,
    maxEntryConfirmations: 2,
    maxSavedStrategies: 5,
    canCreateGridBot: true,
    canConnectAnyBroker: true,
  },
  PRO: {
    id: 'PRO',
    name: 'Pro',
    price1MIdr: 990000,
    regularPrice1MIdr: 990000,
    price12MIdr: 825000,
    maxTraderAccounts: 4,
    maxDemoAccounts: 1,
    maxRealAccounts: 3,
    maxActiveBots: 25,
    maxAiAgentUses: 20,
    miraAssistantMonthlyQuota: 2000,
    maxEntryConfirmations: 4,
    maxSavedStrategies: 25,
    canCreateGridBot: true,
    canConnectAnyBroker: true,
  },
};

/** Jenis akun untuk batas paket: profil lama Trial dihitung demo, akun baru wajib Standard Real. */
export type BrokerAccountKind = 'demo' | 'real';

/** Akun Standard Cent Exness bermata uang USC; hanya Standard biasa diterima. */
export function isCentCurrency(currency?: string): boolean {
  const c = String(currency || '').trim().toUpperCase();
  return c === 'USC' || c === 'USCENT' || c === 'CENT' || c.endsWith('CENT');
}

export function isCentBrokerProfile(acc: { currency?: string }): boolean {
  return isCentCurrency(acc.currency);
}

export function brokerAccountKind(acc: {
  accountType?: string;
  serverName?: string;
}): BrokerAccountKind {
  return acc.accountType === 'TRIAL' || /trial/i.test(acc.serverName || '')
    ? 'demo'
    : 'real';
}

export function planAccountLimitText(plan: PlanQuota, language: 'id' | 'en' = 'id'): string {
  return language === 'id'
    ? `${plan.name} ${plan.maxTraderAccounts} akun (${plan.maxDemoAccounts} demo + ${plan.maxRealAccounts} real)`
    : `${plan.name} ${plan.maxTraderAccounts} accounts (${plan.maxDemoAccounts} demo + ${plan.maxRealAccounts} real)`;
}

/**
 * Batas akun per paket (keputusan 21 Des 2026): Basic 2 akun
 * (1 demo + 1 real), Advanced 3 akun (1 demo + 2 real),
 * Pro 4 akun (1 demo + 3 real). Akun yang sudah terdaftar
 * (reconnect) tidak terhitung akun baru. Akun lama yang melebihi
 * batas tidak diputus; hanya penambahan yang ditahan.
 */
export function checkAccountQuota(
  plan: PlanQuota,
  existing: Array<{ accountType?: string; serverName?: string }>,
  candidateKind: BrokerAccountKind,
  isExistingAccount: boolean,
  language: 'id' | 'en' = 'id'
): { allowed: boolean; message: string } {
  if (isExistingAccount) return { allowed: true, message: '' };
  const used = existing.filter((a) => brokerAccountKind(a) === candidateKind).length;
  const limit = candidateKind === 'demo' ? plan.maxDemoAccounts : plan.maxRealAccounts;
  if (used < limit) return { allowed: true, message: '' };
  const kindLabel = candidateKind === 'demo' ? 'demo' : 'real';
  const message =
    language === 'id'
      ? `Batas akun ${kindLabel} paket ${plan.name} tercapai (${used}/${limit}). Paket ${plan.name} mencakup ${plan.maxTraderAccounts} akun (${plan.maxDemoAccounts} demo + ${plan.maxRealAccounts} real). Akun yang sudah terhubung tetap berjalan; naik paket bila ingin menambah akun ${kindLabel}.`
      : `${plan.name} ${kindLabel} account limit reached (${used}/${limit}). ${plan.name} includes ${plan.maxTraderAccounts} accounts (${plan.maxDemoAccounts} demo + ${plan.maxRealAccounts} real). Connected accounts keep running; upgrade if you want another ${kindLabel} account.`;
  return { allowed: false, message };
}

/** Strategi bot CUSTOM tersimpan di perpustakaan pengguna (Advanced/Pro). */
export interface SavedCustomStrategy {
  id: string;
  name: string;
  config: BotConfig;
  /**
   * Id bot yang pernah menjalankan strategi ini. Riwayat dihitung dari
   * order tertutup ber-strategyId sama ATAU ber-botId di daftar ini,
   * supaya order lama bot asal ikut terhitung jujur.
   */
  botIds: string[];
  createdAtMs: number;
  updatedAtMs: number;
}

export const EXNESS_PARTNER_REGISTER_URL = 'https://one.exnessonelink.com/a/2ciz2nspcv';
export const ADMIN_EMAIL = 'de.madjor.ryo@gmail.com';

export type ReferralVerificationStatus =
  | 'UNVERIFIED'
  | 'PENDING_ADMIN'
  | 'AUTO_VERIFIED'
  | 'APPROVED'
  | 'REJECTED';

export interface ReferralVerificationRecord {
  docId?: string;
  ownerId: string;
  userDisplayName: string;
  userEmail: string;
  exnessEmail: string;
  accountLogin: string;
  serverName: string;
  status: 'PENDING_ADMIN' | 'APPROVED' | 'REJECTED';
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

export interface ServerReferralCheckResponse {
  status: ReferralVerificationStatus;
  verificationMethod: 'NONE' | 'PARTNERSHIP_API' | 'ADMIN_MANUAL';
  realTradeAllowed: boolean;
  isAdmin?: boolean;
  partnershipConfigured: boolean;
  partnershipMatched: boolean;
  ftdVerified: boolean;
  balanceVerified: boolean;
  autoVerified?: boolean;
  requiresAdminApproval?: boolean;
  verifiedBalanceUsd: number;
  clientUid: string;
  matchedAccounts?: string[];
  partnerNote: string;
  reviewedByEmail?: string;
  reviewedAtMs?: number;
  checkedAtMs: number;
}

export interface BrokerProfile {
  id: string;
  sessionKey?: string;
  brokerName?: 'Exness';
  connectionMethod?: 'tickerall' | 'exness_api';
  tickerAllAccountId?: string;
  accessPoint?: string;
  accountName?: string;
  tradeMode?: string;
  label: string;
  serverName: string;
  accountLogin: string;
  exnessEmail?: string;
  accountType: 'REAL' | 'TRIAL';
  bridgeEndpoint: string;
  connected?: boolean;
  activated?: boolean;
  partnerRegistered?: boolean;
  firstDeposit100Confirmed?: boolean;
  balance?: number;
  equity?: number;
  margin?: number;
  freeMargin?: number;
  marginLevel?: number;
  leverage?: string;
  currency?: string;
}

export type ExnessConnectCredentials =
  | {
      method: 'tickerall';
      mt5Password: string;
    }
  | {
      method: 'exness_api';
      apiKey: string;
      privateKey: string;
      gatewayUrl: string;
    };

export interface AIAnalysisResult {
  symbol: SymbolCode;
  timeframe: Timeframe;
  regime: 'RANGING' | 'TRENDING_UP' | 'TRENDING_DOWN' | 'HIGH_VOLATILITY';
  confidence: number;
  summary: string;
  riskAlert: string;
  recommendedGridStepPoints: number;
  recommendedTakeProfitPoints: number;
  recommendedDirection: TradeDirection;
  recommendedDynamicGrid: boolean;
  newsCautionLevel: 'SAFE' | 'CAUTION' | 'LOCKOUT';
  keyLevels: {
    support: number;
    resistance: number;
  };
  generatedAt: number;
}

export const SYMBOL_CATALOG: Record<string, SymbolMeta> = {
  // Metals & Commodities
  XAUUSD: {
    symbol: 'XAUUSD',
    tvSymbol: 'OANDA:XAUUSD',
    name: 'Gold Spot / US Dollar',
    assetClass: 'METAL',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 100,
    typicalSpreadPoints: 18,
    basePrice: 3675.1,
  },
  XAGUSD: {
    symbol: 'XAGUSD',
    tvSymbol: 'OANDA:XAGUSD',
    name: 'Silver Spot / US Dollar',
    assetClass: 'METAL',
    decimals: 3,
    pointSize: 0.001,
    contractSize: 5000,
    typicalSpreadPoints: 24,
    basePrice: 43.105,
  },
  USOIL: {
    symbol: 'USOIL',
    tvSymbol: 'TVC:USOIL',
    name: 'WTI Crude Oil',
    assetClass: 'COMMODITY',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 1000,
    typicalSpreadPoints: 3,
    basePrice: 81.05,
  },
  UKOIL: {
    symbol: 'UKOIL',
    tvSymbol: 'TVC:UKOIL',
    name: 'Brent Crude Oil',
    assetClass: 'COMMODITY',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 1000,
    typicalSpreadPoints: 4,
    basePrice: 88.23,
  },

  // Forex Majors & Crosses
  EURUSD: {
    symbol: 'EURUSD',
    tvSymbol: 'OANDA:EURUSD',
    name: 'Euro / US Dollar',
    assetClass: 'FOREX',
    decimals: 5,
    pointSize: 0.00001,
    contractSize: 100000,
    typicalSpreadPoints: 8,
    basePrice: 1.0671,
  },
  GBPUSD: {
    symbol: 'GBPUSD',
    tvSymbol: 'OANDA:GBPUSD',
    name: 'British Pound / US Dollar',
    assetClass: 'FOREX',
    decimals: 5,
    pointSize: 0.00001,
    contractSize: 100000,
    typicalSpreadPoints: 11,
    basePrice: 1.277,
  },
  USDJPY: {
    symbol: 'USDJPY',
    tvSymbol: 'OANDA:USDJPY',
    name: 'US Dollar / Japanese Yen',
    assetClass: 'FOREX',
    decimals: 3,
    pointSize: 0.001,
    contractSize: 100000,
    typicalSpreadPoints: 12,
    basePrice: 161.779,
  },
  AUDUSD: {
    symbol: 'AUDUSD',
    tvSymbol: 'OANDA:AUDUSD',
    name: 'Australian Dollar / US Dollar',
    assetClass: 'FOREX',
    decimals: 5,
    pointSize: 0.00001,
    contractSize: 100000,
    typicalSpreadPoints: 10,
    basePrice: 0.6462,
  },
  USDCAD: {
    symbol: 'USDCAD',
    tvSymbol: 'OANDA:USDCAD',
    name: 'US Dollar / Canadian Dollar',
    assetClass: 'FOREX',
    decimals: 5,
    pointSize: 0.00001,
    contractSize: 100000,
    typicalSpreadPoints: 12,
    basePrice: 1.4422,
  },
  USDCHF: {
    symbol: 'USDCHF',
    tvSymbol: 'OANDA:USDCHF',
    name: 'US Dollar / Swiss Franc',
    assetClass: 'FOREX',
    decimals: 5,
    pointSize: 0.00001,
    contractSize: 100000,
    typicalSpreadPoints: 12,
    basePrice: 0.8693,
  },
  NZDUSD: {
    symbol: 'NZDUSD',
    tvSymbol: 'OANDA:NZDUSD',
    name: 'New Zealand Dollar / US Dollar',
    assetClass: 'FOREX',
    decimals: 5,
    pointSize: 0.00001,
    contractSize: 100000,
    typicalSpreadPoints: 14,
    basePrice: 0.5349,
  },
  EURJPY: {
    symbol: 'EURJPY',
    tvSymbol: 'OANDA:EURJPY',
    name: 'Euro / Japanese Yen',
    assetClass: 'FOREX',
    decimals: 3,
    pointSize: 0.001,
    contractSize: 100000,
    typicalSpreadPoints: 16,
    basePrice: 172.574,
  },
  GBPJPY: {
    symbol: 'GBPJPY',
    tvSymbol: 'OANDA:GBPJPY',
    name: 'British Pound / Japanese Yen',
    assetClass: 'FOREX',
    decimals: 3,
    pointSize: 0.001,
    contractSize: 100000,
    typicalSpreadPoints: 22,
    basePrice: 206.629,
  },
  EURGBP: {
    symbol: 'EURGBP',
    tvSymbol: 'OANDA:EURGBP',
    name: 'Euro / British Pound',
    assetClass: 'FOREX',
    decimals: 5,
    pointSize: 0.00001,
    contractSize: 100000,
    typicalSpreadPoints: 11,
    basePrice: 0.8352,
  },
  AUDJPY: {
    symbol: 'AUDJPY',
    tvSymbol: 'OANDA:AUDJPY',
    name: 'Australian Dollar / Japanese Yen',
    assetClass: 'FOREX',
    decimals: 3,
    pointSize: 0.001,
    contractSize: 100000,
    typicalSpreadPoints: 16,
    basePrice: 104.521,
  },
  EURAUD: {
    symbol: 'EURAUD',
    tvSymbol: 'OANDA:EURAUD',
    name: 'Euro / Australian Dollar',
    assetClass: 'FOREX',
    decimals: 5,
    pointSize: 0.00001,
    contractSize: 100000,
    typicalSpreadPoints: 18,
    basePrice: 1.6505,
  },
  USDIDR: {
    symbol: 'USDIDR',
    tvSymbol: 'FX_IDC:USDIDR',
    name: 'US Dollar / Indonesian Rupiah',
    assetClass: 'FOREX',
    decimals: 0,
    pointSize: 1,
    contractSize: 100,
    typicalSpreadPoints: 15,
    basePrice: 18355,
  },

  // Global Indices
  US30: {
    symbol: 'US30',
    tvSymbol: 'CAPITALCOM:US30',
    name: 'Dow Jones Industrial 30',
    assetClass: 'INDEX',
    decimals: 1,
    pointSize: 0.1,
    contractSize: 1,
    typicalSpreadPoints: 25,
    basePrice: 49574.6,
  },
  NAS100: {
    symbol: 'NAS100',
    tvSymbol: 'CAPITALCOM:US100',
    name: 'Nasdaq 100 Index',
    assetClass: 'INDEX',
    decimals: 1,
    pointSize: 0.1,
    contractSize: 1,
    typicalSpreadPoints: 18,
    basePrice: 27826.8,
  },
  SPX500: {
    symbol: 'SPX500',
    tvSymbol: 'CAPITALCOM:US500',
    name: 'S&P 500 Index',
    assetClass: 'INDEX',
    decimals: 1,
    pointSize: 0.1,
    contractSize: 1,
    typicalSpreadPoints: 6,
    basePrice: 7301.3,
  },
  GER40: {
    symbol: 'GER40',
    tvSymbol: 'CAPITALCOM:DE40',
    name: 'Germany 40 DAX Index',
    assetClass: 'INDEX',
    decimals: 1,
    pointSize: 0.1,
    contractSize: 1,
    typicalSpreadPoints: 15,
    basePrice: 25464.9,
  },
  UK100: {
    symbol: 'UK100',
    tvSymbol: 'CAPITALCOM:UK100',
    name: 'UK FTSE 100 Index',
    assetClass: 'INDEX',
    decimals: 1,
    pointSize: 0.1,
    contractSize: 1,
    typicalSpreadPoints: 12,
    basePrice: 10684.8,
  },
  JP225: {
    symbol: 'JP225',
    tvSymbol: 'CAPITALCOM:JP225',
    name: 'Japan Nikkei 225',
    assetClass: 'INDEX',
    decimals: 0,
    pointSize: 1,
    contractSize: 1,
    typicalSpreadPoints: 10,
    basePrice: 60482,
  },

  // Crypto (TradingView Binance Feed)
  BTCUSDT: {
    symbol: 'BTCUSDT',
    tvSymbol: 'BINANCE:BTCUSDT',
    name: 'Bitcoin / Tether',
    assetClass: 'CRYPTO',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 1,
    typicalSpreadPoints: 1400,
    basePrice: 46981.12,
  },
  ETHUSDT: {
    symbol: 'ETHUSDT',
    tvSymbol: 'BINANCE:ETHUSDT',
    name: 'Ethereum / Tether',
    assetClass: 'CRYPTO',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 1,
    typicalSpreadPoints: 180,
    basePrice: 1557.5,
  },
  SOLUSDT: {
    symbol: 'SOLUSDT',
    tvSymbol: 'BINANCE:SOLUSDT',
    name: 'Solana / Tether',
    assetClass: 'CRYPTO',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 1,
    typicalSpreadPoints: 18,
    basePrice: 59.84,
  },
  BNBUSDT: {
    symbol: 'BNBUSDT',
    tvSymbol: 'BINANCE:BNBUSDT',
    name: 'BNB / Tether',
    assetClass: 'CRYPTO',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 1,
    typicalSpreadPoints: 40,
    basePrice: 452.75,
  },
  XRPUSDT: {
    symbol: 'XRPUSDT',
    tvSymbol: 'BINANCE:XRPUSDT',
    name: 'XRP / Tether',
    assetClass: 'CRYPTO',
    decimals: 4,
    pointSize: 0.0001,
    contractSize: 100,
    typicalSpreadPoints: 12,
    basePrice: 0.7925,
  },
  DOGEUSDT: {
    symbol: 'DOGEUSDT',
    tvSymbol: 'BINANCE:DOGEUSDT',
    name: 'Dogecoin / Tether',
    assetClass: 'CRYPTO',
    decimals: 5,
    pointSize: 0.00001,
    contractSize: 1000,
    typicalSpreadPoints: 25,
    basePrice: 0.0495,
  },
  ADAUSDT: {
    symbol: 'ADAUSDT',
    tvSymbol: 'BINANCE:ADAUSDT',
    name: 'Cardano / Tether',
    assetClass: 'CRYPTO',
    decimals: 4,
    pointSize: 0.0001,
    contractSize: 100,
    typicalSpreadPoints: 10,
    basePrice: 0.1346,
  },
  AVAXUSDT: {
    symbol: 'AVAXUSDT',
    tvSymbol: 'BINANCE:AVAXUSDT',
    name: 'Avalanche / Tether',
    assetClass: 'CRYPTO',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 1,
    typicalSpreadPoints: 8,
    basePrice: 6.14,
  },
  LINKUSDT: {
    symbol: 'LINKUSDT',
    tvSymbol: 'BINANCE:LINKUSDT',
    name: 'Chainlink / Tether',
    assetClass: 'CRYPTO',
    decimals: 3,
    pointSize: 0.001,
    contractSize: 1,
    typicalSpreadPoints: 15,
    basePrice: 7.978,
  },
  SUIUSDT: {
    symbol: 'SUIUSDT',
    tvSymbol: 'BINANCE:SUIUSDT',
    name: 'Sui / Tether',
    assetClass: 'CRYPTO',
    decimals: 4,
    pointSize: 0.0001,
    contractSize: 10,
    typicalSpreadPoints: 14,
    basePrice: 0.6084,
  },

  // US Stocks (TradingView NASDAQ)
  AAPL: {
    symbol: 'AAPL',
    tvSymbol: 'NASDAQ:AAPL',
    name: 'Apple Inc.',
    assetClass: 'STOCK',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 10,
    typicalSpreadPoints: 8,
    basePrice: 337.76,
  },
  NVDA: {
    symbol: 'NVDA',
    tvSymbol: 'NASDAQ:NVDA',
    name: 'NVIDIA Corp.',
    assetClass: 'STOCK',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 10,
    typicalSpreadPoints: 10,
    basePrice: 141.22,
  },
  TSLA: {
    symbol: 'TSLA',
    tvSymbol: 'NASDAQ:TSLA',
    name: 'Tesla Inc.',
    assetClass: 'STOCK',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 10,
    typicalSpreadPoints: 15,
    basePrice: 393.33,
  },
  MSFT: {
    symbol: 'MSFT',
    tvSymbol: 'NASDAQ:MSFT',
    name: 'Microsoft Corp.',
    assetClass: 'STOCK',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 10,
    typicalSpreadPoints: 10,
    basePrice: 452.15,
  },
  AMZN: {
    symbol: 'AMZN',
    tvSymbol: 'NASDAQ:AMZN',
    name: 'Amazon.com Inc.',
    assetClass: 'STOCK',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 10,
    typicalSpreadPoints: 10,
    basePrice: 264.38,
  },
};

const TV_CUSTOM_SYMBOLS_STORAGE_KEY = 'miratrade_tv_symbols';

export function normalizeSymbolCode(raw: string): string {
  const trimmed = raw.trim().toUpperCase();
  const afterColon = trimmed.includes(':') ? trimmed.split(':').pop() || trimmed : trimmed;
  const clean = afterColon.replace(/[^A-Z0-9]/g, '').slice(0, 16);
  return clean || 'XAUUSD';
}

/**
 * Simbol broker Exness -> simbol katalog aplikasi: sufiks akun (m/c/z)
 * dibuang dan USD kripto dipetakan ke USDT katalog, jadi BTCUSDTm dan
 * BTCUSDm sama-sama terbaca BTCUSDT (simbol bot/chart aplikasi),
 * XAUUSDm terbaca XAUUSD. Simbol tak dikenal dikembalikan apa adanya
 * sesudah sufiks dibuang.
 */
export function normalizeBrokerSymbol(raw: string): string {
  const clean = normalizeSymbolCode(raw || 'XAUUSD');
  const stripped = clean.replace(/(M|C|Z)$/, '');
  for (const candidate of [clean, stripped]) {
    if (SYMBOL_CATALOG[candidate]) return candidate;
    if (candidate.endsWith('USD') && SYMBOL_CATALOG[`${candidate}T`]) {
      return `${candidate}T`;
    }
  }
  return stripped || clean;
}

export function getCustomTvSymbolOverrides(): Record<string, string> {
  if (typeof window === 'undefined') return {};
  try {
    const raw = localStorage.getItem(TV_CUSTOM_SYMBOLS_STORAGE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, string>) : {};
  } catch {
    return {};
  }
}

export function saveCustomTvSymbolOverride(rawInput: string): { symbol: string; tvSymbol: string } {
  const upper = rawInput.trim().toUpperCase();
  const symbol = normalizeSymbolCode(upper);
  const tvSymbol = upper.includes(':') ? upper : resolveTradingViewSymbol(symbol);
  if (typeof window !== 'undefined' && upper.includes(':')) {
    const existing = getCustomTvSymbolOverrides();
    existing[symbol] = tvSymbol;
    localStorage.setItem(TV_CUSTOM_SYMBOLS_STORAGE_KEY, JSON.stringify(existing));
  }
  return { symbol, tvSymbol };
}

export function resolveTradingViewSymbol(symbolOrTv: string): string {
  const upper = symbolOrTv.trim().toUpperCase();
  if (upper.includes(':')) return upper;

  const clean = normalizeSymbolCode(upper);
  const overrides = getCustomTvSymbolOverrides();
  if (overrides[clean]) return overrides[clean];
  if (SYMBOL_CATALOG[clean]?.tvSymbol) return SYMBOL_CATALOG[clean].tvSymbol;

  if (clean.endsWith('USDT') || clean.endsWith('USDC') || clean.endsWith('BUSD')) {
    return `BINANCE:${clean}`;
  }
  if (/^[A-Z]{6}$/.test(clean)) {
    return `OANDA:${clean}`;
  }
  return clean;
}

export function getSymbolMeta(symbol: string, liveBasePrice?: number): SymbolMeta {
  const clean = normalizeSymbolCode(symbol);
  const known = SYMBOL_CATALOG[clean];
  if (known) {
    return liveBasePrice && liveBasePrice > 0 ? { ...known, basePrice: liveBasePrice } : known;
  }

  const tvSymbol = resolveTradingViewSymbol(clean);
  if (clean.endsWith('USDT') || clean.endsWith('USDC')) {
    const refPrice = liveBasePrice && liveBasePrice > 0 ? liveBasePrice : 10.0;
    const decimals = refPrice < 0.01 ? 6 : refPrice < 1 ? 4 : refPrice < 50 ? 3 : 2;
    const pointSize = Number((10 ** -decimals).toFixed(decimals));
    return {
      symbol: clean,
      tvSymbol,
      name: `${clean.replace(/USD[TC]$/, '')} / Tether (TradingView)`,
      assetClass: 'CRYPTO',
      decimals,
      pointSize,
      contractSize: refPrice < 5 ? 100 : 1,
      typicalSpreadPoints: 20,
      basePrice: refPrice,
    };
  }

  if (/^[A-Z]{6}$/.test(clean)) {
    const isJpy = clean.endsWith('JPY');
    return {
      symbol: clean,
      tvSymbol,
      name: `${clean.slice(0, 3)} / ${clean.slice(3)} (TradingView)`,
      assetClass: 'FOREX',
      decimals: isJpy ? 3 : 5,
      pointSize: isJpy ? 0.001 : 0.00001,
      contractSize: 100000,
      typicalSpreadPoints: 14,
      basePrice: liveBasePrice && liveBasePrice > 0 ? liveBasePrice : isJpy ? 150.0 : 1.1,
    };
  }

  return {
    symbol: clean,
    tvSymbol,
    name: `${clean} (TradingView)`,
    assetClass: 'STOCK',
    decimals: 2,
    pointSize: 0.01,
    contractSize: 10,
    typicalSpreadPoints: 12,
    basePrice: liveBasePrice && liveBasePrice > 0 ? liveBasePrice : 120.0,
  };
}

export const DEFAULT_CUSTOM_RULE: CustomIndicatorRule = {
  fastIndicator: 'EMA',
  fastPeriod: 9,
  slowIndicator: 'EMA',
  slowPeriod: 21,
  crossDirection: 'BOTH',
  rsiOversold: 30,
  rsiOverbought: 70,
  maxPositions: 1,
  confirmations: [],
};

export const DEFAULT_BOT_CONFIG: BotConfig = {
  id: 'default-xauusd-grid',
  name: 'XAUUSD Precision Reversal Grid',
  botType: 'GRID',
  symbol: 'XAUUSD',
  direction: 'REVERSAL',
  timeframe: DEFAULT_BOT_TIMEFRAME,
  customRule: DEFAULT_CUSTOM_RULE,
  entryFilter: 'none',
  baseVolumeLot: 0.02,
  strategyMode: 'CUSTOM',
  dynamicGridEnabled: true,
  gridLevels: 2,
  orderPerLevelLot: 0.01,
  gridStepPoints: 250, // $2.50 on XAUUSD
  takeProfitPoints: 350, // $3.50 on XAUUSD
  stopLossPoints: 600, // $6.00 on XAUUSD
  stopLossPercent: 8.0,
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
  maxDailyDrawdownPct: 5.0,
  maxSpreadPoints: 60,
  dailyTargetEnabled: false,
  dailyTargetUnit: 'USD',
  dailyTargetUsd: 50,
  dailyTargetPct: 5,
};
