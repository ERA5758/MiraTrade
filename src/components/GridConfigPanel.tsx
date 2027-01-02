import React from 'react';
import { getDisplayLocale } from '../i18n/language';
import {
  accountCurrencySymbol,
  accountMoneyToUsd,
  formatMoney,
  formatMoneyAmount,
  formatUsdInAccountMoney,
  getActiveAccountCurrency,
  isIdrCurrency,
  maskAccountLogin,
  usdToAccountMoney,
} from '../utils/money';
import {
  Play,
  Square,
  Save,
  ShieldAlert,
  OctagonX,
  Plus,
  SlidersHorizontal,
  X,
  Activity,
  Target,
  TrendingUp,
  ChevronRight,
  ChevronDown,
  Wallet,
  Lock,
  Sparkles,
} from 'lucide-react';
import {
  BOT_TIMEFRAMES,
  DEFAULT_CUSTOM_RULE,
  getSymbolMeta,
  resolveBotTimeframe,
  botSerialLabel,
  PLAN_QUOTAS,
  SYMBOL_CATALOG,
  type ActiveBot,
  type BotConfig,
  type BotType,
  type BrokerProfile,
  type Candle,
  type ClosedTrade,
  type CustomCrossDirection,
  type CustomIndicatorRule,
  type DailyTargetUnit,
  type ExecutionMode,
  type IndicatorKind,
  type Language,
  type OpenPosition,
  type PlanId,
  type ProtectionStatus,
  type StrategyMode,
  type SymbolCode,
  type Timeframe,
  type TradeDirection,
} from '../types/trading';
import {
  accountMoneyToPoints,
  analyzeMarketForEntry,
  buildDefaultBotName,
  formatPointsUnitDetail,
  getDefaultPointsForSymbol,
  getPresetOverrides,
  computeProjectedGridLevels,
  maxGridOpenOrders,
  getTimeframeGridPoints,
  isStaleOrAutoBotName,
  pointsToAccountMoney,
  resolveDailyTargetUsd,
  resolveDisplayBotName,
} from '../engine/gridEngine';
import {
  INDICATOR_OPTIONS,
  computeATR,
  defaultIndicatorPeriod,
  formatCustomRuleSummary,
  formatIndicatorLabel,
  getLatestCustomIndicatorState,
} from '../engine/indicators';
import { t } from '../i18n/translations';
import { fetchMarketCandlesResilient } from '../engine/marketDataFallback';
import { buildBeginnerDemoPlan } from '../engine/beginnerMode';
import { buildBotHumanStatus } from '../engine/botStatus';
import { BotChartPreview } from './BotChartPreview';
import { EntryFilterSettings, ScannerSettings } from './ScalpingScanner';
import {
  applyScalpingPreset,
  entryFilterLabel,
  isBreakoutStrategyId,
  normalizeEntryFilter,
  scalpingConfigSummary,
  scalpingPreset,
} from '../engine/scalping';
import { ConfirmationEditor } from './ConfirmationEditor';
import { eaBotTypeLabel } from '../engine/eaCategories';
import { StrategyLibrary } from './StrategyLibrary';
import { HelpTip } from './HelpTip';
import { HELP_TOPICS } from './helpContent';
import { formatTimeUntilOpen, getMarketSessionStatus } from '../utils/marketHours';
import { isDisabledCryptoSymbol } from '../engine/marketScanPairs';
import {
  botDeadlinePassed,
  botDeadlineRemainingMs,
  formatDeadlineRemaining,
  formatWibDateTime,
  nextWibTimeMs,
  wibHhMm,
} from '../engine/botDeadline';

interface GridConfigPanelProps {
  draftConfig: BotConfig;
  onChangeDraft: (next: BotConfig) => void;
  draftExecutionMode: ExecutionMode;
  draftBrokerAccountId?: string;
  onChangeDraftExecutionMode: (mode: ExecutionMode, brokerAccountId?: string) => void;
  selectedExecutionMode: ExecutionMode;
  onChangeExecutionMode: (mode: ExecutionMode, brokerAccountId?: string) => void;
  onChangeBotExecutionMode: (
    botId: string,
    mode: ExecutionMode,
    brokerAccountId?: string
  ) => void;
  brokerProfile: BrokerProfile;
  brokerAccounts: BrokerProfile[];
  realTradeUnlocked: boolean;
  demoBalance: number;
  onOpenAccountSetup: (startAddingNew?: boolean) => void;
  activeBots: ActiveBot[];
  totalActiveBotsUsed?: number;
  showCreator: boolean;
  onOpenCreator: () => void;
  onCloseCreator: () => void;
  expandedBotId: string | null;
  onExpandBot: (botId: string | null) => void;
  onOpenBotProfile: (botId: string, tab?: 'overview' | 'details') => void;
  onLaunchDraftBot: () => void;
  onLaunchBeginnerDemo: (config: BotConfig) => void;
  onUpdateActiveBotConfig: (botId: string, next: BotConfig) => void;
  onStopBot: (botId: string) => void;
  onSaveToCloud: (cfg: BotConfig) => void;
  onKillSwitch: () => void;
  savingCloud: boolean;
  protection: ProtectionStatus;
  planId: PlanId;
  onOpenPlans: () => void;
  /** Buka menu Katalog EA terpisah (dock bawah). */
  onOpenEaCatalog?: () => void;
  language: Language;
  openPositions: OpenPosition[];
  closedTrades: ClosedTrade[];
  candles: Candle[];
  /** Timeframe chart (bukan TF bot); analisa kartu hanya memakai candle
   * chart bila TF-nya sama dengan TF bot itu. */
  chartTimeframe?: Timeframe;
  dailyRealizedPnl: number;
  accountBalance: number;
  /** Harga broker MT5 belum segar (mode Real): order baru ditahan. */
  brokerPriceStale?: boolean;
  /**
   * Urutan halaman Robot Saya (31 Des 2026): 'bots' = bot aktif ringkas
   * (nomor 4), 'add' = Tambah Bot (nomor 6), 'setup' = formulir setup EA di halaman Katalog EA (pengguna 31 Des 2026: setup jangan pindah halaman).
   */
  section?: 'bots' | 'add' | 'setup';
}

interface ConfigFieldsProps {
  config: BotConfig;
  onChange: (next: BotConfig) => void;
  language: Language;
  candles: Candle[];
  dailyRealizedPnl: number;
  accountBalance?: number;
  /** 'draft' = bot baru; 'active' = mengedit bot yang sedang jalan. */
  statusContext?: 'active' | 'draft';
  statusOpenPositions?: Array<{ side: 'BUY' | 'SELL'; unrealizedPnl: number }>;
  planId?: PlanId;
  onOpenPlans?: () => void;
  onOpenEaCatalog?: () => void;
  brokerPriceStale?: boolean;
  /** Candle harga broker (mode Real) untuk pratinjau/analisa panel. */
  brokerCandles?: Candle[];
  /** Mode akun bot ini: kata "Belajar" hanya untuk demo. */
  executionMode?: ExecutionMode;
}

const FAST_INDICATORS = INDICATOR_OPTIONS;
const SLOW_INDICATORS = INDICATOR_OPTIONS.filter((opt) => opt.kind !== 'RSI');

/** Format nilai uang akun aktif untuk teks: $10,185.43 / Rp500.000. */
export function formatAccountMoney(value: number): string {
  return formatMoney(value);
}

/** Nilai polos untuk kolom isian angka (tanpa pemisah ribuan). */
function formatMoneyInput(value: number): string {
  if (!Number.isFinite(value)) return '0.00';
  const abs = Math.abs(value);
  return abs > 0 && abs < 0.01 ? value.toFixed(4) : value.toFixed(2);
}

interface MoneyPointsFieldProps {
  /** Nilai USD yang setara dengan poin internal saat ini. */
  moneyValue: number;
  inputClassName: string;
  /** Dipanggil dengan nilai uang yang diketik pengguna (sudah terparse). */
  onMoneyChange: (money: number) => void;
}

/**
 * Kolom isian TP/SL dalam mata uang akun. Teks lokal dipertahankan selama
 * mengetik (supaya "1." atau koma desimal tidak hilang), lalu diselaraskan
 * kembali ke nilai hasil konversi poin saat blur / nilai eksternal berubah.
 */
const MoneyPointsField: React.FC<MoneyPointsFieldProps> = ({
  moneyValue,
  inputClassName,
  onMoneyChange,
}) => {
  // Tampil/input dalam mata uang akun aktif (Rp untuk akun IDR);
  // konversi memakai kurs USDIDR pasar, tanpa kurs tampil USD jujur.
  const converted = usdToAccountMoney(moneyValue);
  const displayValue = converted ?? moneyValue;
  const symbol = converted === null ? '$' : accountCurrencySymbol();
  const [text, setText] = React.useState<string>(() => formatMoneyInput(displayValue));
  const [focused, setFocused] = React.useState(false);

  React.useEffect(() => {
    if (!focused) setText(formatMoneyInput(displayValue));
  }, [displayValue, focused]);

  return (
    <div className="relative">
      <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-xs text-slate-400 pointer-events-none">
        {symbol}
      </span>
      <input
        type="number"
        inputMode="decimal"
        min="0"
        step="0.01"
        value={text}
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setText(formatMoneyInput(displayValue));
        }}
        onChange={(e) => {
          setText(e.target.value);
          const parsed = Number(String(e.target.value).replace(',', '.'));
          if (Number.isFinite(parsed) && parsed >= 0) {
            const usd = converted === null ? parsed : accountMoneyToUsd(parsed);
            if (usd !== null) onMoneyChange(usd);
          }
        }}
        className={`${inputClassName} ${symbol.length > 1 ? 'pl-9' : 'pl-6'}`}
      />
    </div>
  );
};

export const ConfigFields: React.FC<ConfigFieldsProps> = ({
  config,
  onChange,
  language,
  candles,
  dailyRealizedPnl,
  accountBalance = 10000,
  statusContext = 'draft',
  statusOpenPositions = [],
  planId = 'BASIC',
  onOpenPlans,
  onOpenEaCatalog,
  brokerPriceStale,
  brokerCandles,
  executionMode = 'demo',
}) => {
  const botNameOpts = { executionMode };
  const customRule: CustomIndicatorRule = config.customRule || DEFAULT_CUSTOM_RULE;
  const botTimeframe = resolveBotTimeframe(config);

  // Candle timeframe bot ini sendiri (bukan TF chart): dipakai analisa
  // sinyal, pratinjau indikator kustom, dan ATR untuk jarak grid/TP/SL.
  const botCandleKey = `${config.symbol}|${botTimeframe}`;
  const [botCandleState, setBotCandleState] = React.useState<{
    key: string;
    candles: Candle[];
    status: 'loading' | 'ready' | 'error';
  }>({ key: '', candles: [], status: 'loading' });
  const [candleRetry, setCandleRetry] = React.useState(0);
  const [tfNote, setTfNote] = React.useState<string | null>(null);
  const configRef = React.useRef(config);
  configRef.current = config;

  React.useEffect(() => {
    let cancelled = false;
    const load = () => {
      void fetchMarketCandlesResilient(config.symbol, botTimeframe, 200)
        .then((data) => {
          if (cancelled) return;
          if (data.candles.length > 0) {
            setBotCandleState({ key: botCandleKey, candles: data.candles, status: 'ready' });
          } else {
            setBotCandleState((prev) =>
              prev.key === botCandleKey && prev.candles.length > 0
                ? prev
                : { key: botCandleKey, candles: [], status: 'error' }
            );
          }
        })
        .catch(() => {
          if (cancelled) return;
          // Kegagalan refresh berkala tidak membuang candle yang sudah ada;
          // hanya kegagalan muat pertama yang tampil sebagai error.
          setBotCandleState((prev) =>
            prev.key === botCandleKey && prev.candles.length > 0
              ? prev
              : { key: botCandleKey, candles: [], status: 'error' }
          );
        });
    };
    setBotCandleState((prev) =>
      prev.key === botCandleKey
        ? prev
        : { key: botCandleKey, candles: [], status: 'loading' }
    );
    load();
    // Cuplikan chart mengikuti harga: refresh candle TF bot tiap 30 detik
    // selama formulir terbuka (pola polling yang sama dengan panel lain).
    const timer = setInterval(load, 30_000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [botCandleKey, candleRetry]);

  const fetchedBotCandles = botCandleState.key === botCandleKey ? botCandleState.candles : [];
  // Mode Real: pratinjau/analisa memakai candle harga broker, bukan feed umum.
  const botCandles =
    brokerCandles && brokerCandles.length >= 30 ? brokerCandles : fetchedBotCandles;
  const botAtr = botCandles.length >= 15 ? computeATR(botCandles, 14) : 0;
  const botAtrPoints =
    botAtr > 0
      ? getTimeframeGridPoints(config.symbol, botAtr, config.strategyMode, botCandles[botCandles.length - 1]?.close)
      : null;

  /**
   * Hitung ulang jarak grid/TP/SL dari ATR timeframe bot (aksi eksplisit:
   * ganti TF, ganti pair, preset, atau tombol Sesuaikan Pair). Nilai
   * manual tidak ditimpa diam-diam: bila pengguna mengubah jarak/pair/TF
   * selama candle diambil, hasil hitung ulang dibatalkan. SL nonaktif
   * ($0) tetap nonaktif.
   */
  const recalcPointsFromTimeframeAtr = async (
    baseCfg: BotConfig,
    snapshotPoints: { gridStepPoints: number; takeProfitPoints: number; stopLossPoints: number }
  ) => {
    const tf = resolveBotTimeframe(baseCfg);
    try {
      const data = await fetchMarketCandlesResilient(baseCfg.symbol, tf, 200);
      const atr = data.candles.length >= 15 ? computeATR(data.candles, 14) : 0;
      const fitted = getTimeframeGridPoints(
        baseCfg.symbol,
        atr,
        baseCfg.strategyMode,
        data.candles[data.candles.length - 1]?.close
      );
      const current = configRef.current;
      const untouched =
        current.symbol === baseCfg.symbol &&
        resolveBotTimeframe(current) === tf &&
        current.gridStepPoints === snapshotPoints.gridStepPoints &&
        current.takeProfitPoints === snapshotPoints.takeProfitPoints &&
        current.stopLossPoints === snapshotPoints.stopLossPoints;
      if (!fitted) {
        if (untouched) {
          setTfNote(
            language === 'id'
              ? `Candle ${tf} belum cukup; jarak tidak diubah.`
              : `Not enough ${tf} candles; distances unchanged.`
          );
        }
        return;
      }
      if (!untouched) return;
      setTfNote(null);
      // TP/SL adalah isian mata uang pengguna di formulir: hitung
      // ulang ATR hanya mengubah jarak grid, tidak menimpa TP/SL
      // manual (dulu TP $1 bisa berubah jadi jarak ATR ratusan poin).
      onChange({
        ...current,
        gridStepPoints: fitted.gridStepPoints,
        maxSpreadPoints: fitted.maxSpreadPoints,
      });
    } catch {
      // Ambil candle gagal: nilai yang ada dipertahankan apa adanya.
    }
  };

  const handleTimeframeChange = (tf: Timeframe) => {
    if (tf === botTimeframe) return;
    setTfNote(null);
    const nextCfg: BotConfig = { ...config, timeframe: tf };
    onChange(nextCfg);
    void recalcPointsFromTimeframeAtr(nextCfg, {
      gridStepPoints: config.gridStepPoints,
      takeProfitPoints: config.takeProfitPoints,
      stopLossPoints: config.stopLossPoints,
    });
  };

  const updateField = <K extends keyof BotConfig>(key: K, value: BotConfig[K]) => {
    const nextCfg: BotConfig = {
      ...config,
      [key]: value,
      strategyMode: key === 'strategyMode' ? (value as StrategyMode) : 'CUSTOM',
    };
    // GRID: satu lot untuk semua order termasuk order pertama.
    // Field lot dasar dan lot per tingkat selalu sama supaya tidak
    // ada lot preset lama yang membuka order di luar formulir.
    if (nextCfg.botType === 'GRID' && (key === 'baseVolumeLot' || key === 'orderPerLevelLot')) {
      nextCfg.baseVolumeLot = value as number;
      nextCfg.orderPerLevelLot = value as number;
    }
    if (
      (key === 'direction' || key === 'strategyMode' || key === 'symbol') &&
      isStaleOrAutoBotName(config.name, config, botNameOpts)
    ) {
      nextCfg.name = buildDefaultBotName(nextCfg, botNameOpts);
    }
    onChange(nextCfg);
  };

  const updateBotType = (nextType: BotType) => {
    if (nextType === 'SCALPING') {
      onChange(applyScalpingPreset(config, config.scalpingStrategyId || 'EMA_PULLBACK'));
    } else if (nextType === 'CUSTOM') {
      const rule = config.customRule || DEFAULT_CUSTOM_RULE;
      const nextCfg: BotConfig = {
        ...config,
        botType: 'CUSTOM',
        strategyMode: 'CUSTOM',
        customRule: rule,
      };
      nextCfg.name = buildDefaultBotName(nextCfg, botNameOpts);
      onChange(nextCfg);
    } else {
      const nextCfg: BotConfig = {
        ...config,
        botType: 'GRID',
      };
      nextCfg.name = buildDefaultBotName(nextCfg, botNameOpts);
      onChange(nextCfg);
    }
  };

  const updateCustomRule = (patch: Partial<CustomIndicatorRule>) => {
    const nextRule: CustomIndicatorRule = { ...customRule, ...patch };
    if (patch.fastIndicator && patch.fastPeriod === undefined) {
      nextRule.fastPeriod = defaultIndicatorPeriod(patch.fastIndicator);
    }
    if (patch.slowIndicator && patch.slowPeriod === undefined) {
      nextRule.slowPeriod = defaultIndicatorPeriod(patch.slowIndicator);
    }
    if (patch.fastIndicator === 'ICHIMOKU_TENKAN') {
      nextRule.slowIndicator = 'ICHIMOKU_KIJUN';
      nextRule.slowPeriod = 26;
    } else if (patch.fastIndicator === 'STOCH_K') {
      nextRule.slowIndicator = 'STOCH_D';
      nextRule.slowPeriod = nextRule.fastPeriod;
    } else if (patch.fastIndicator === 'ADX_PLUS_DI') {
      nextRule.slowIndicator = 'ADX_MINUS_DI';
      nextRule.slowPeriod = nextRule.fastPeriod;
    }
    if (nextRule.fastIndicator === 'MACD_LINE') {
      nextRule.slowIndicator = 'MACD_SIGNAL';
      nextRule.slowPeriod = 9;
    } else if (nextRule.fastIndicator === 'RSI') {
      nextRule.slowIndicator = 'RSI';
    } else if (nextRule.slowIndicator === 'MACD_SIGNAL' || nextRule.slowIndicator === 'RSI') {
      nextRule.slowIndicator = 'EMA';
      nextRule.slowPeriod = 21;
    }
    onChange({
      ...config,
      botType: 'CUSTOM',
      strategyMode: 'CUSTOM',
      customRule: nextRule,
      name: `${config.symbol} ${formatCustomRuleSummary(nextRule)}`,
    });
  };

  const applyStrategyPreset = (mode: StrategyMode) => {
    if (mode === 'CUSTOM') {
      const nextCfg: BotConfig = { ...config, strategyMode: 'CUSTOM' };
      if (isStaleOrAutoBotName(config.name, config, botNameOpts)) {
        nextCfg.name = buildDefaultBotName(nextCfg, botNameOpts);
      }
      onChange(nextCfg);
      return;
    }
    const latestPrice = botCandles[botCandles.length - 1]?.close;
    const overrides = getPresetOverrides(mode, config.symbol, latestPrice, botAtr || undefined);
    const nextCfg: BotConfig = { ...config, ...overrides, strategyMode: mode };
    if (isStaleOrAutoBotName(config.name, config, botNameOpts)) {
      nextCfg.name = buildDefaultBotName(nextCfg, botNameOpts);
    }
    onChange(nextCfg);
  };

  const handleSymbolChange = (sym: SymbolCode) => {
    const defaults = getDefaultPointsForSymbol(sym);
    const shouldUpdateName = isStaleOrAutoBotName(config.name, config, botNameOpts);
    const nextCfg: BotConfig = {
      ...config,
      symbol: sym,
      gridStepPoints: defaults.gridStepPoints,
      takeProfitPoints: defaults.takeProfitPoints,
      stopLossPoints: defaults.stopLossPoints,
      maxSpreadPoints: defaults.maxSpreadPoints,
    };
    if (shouldUpdateName) {
      nextCfg.name = buildDefaultBotName(nextCfg, botNameOpts);
    }
    onChange(nextCfg);
    void recalcPointsFromTimeframeAtr(nextCfg, {
      gridStepPoints: nextCfg.gridStepPoints,
      takeProfitPoints: nextCfg.takeProfitPoints,
      stopLossPoints: nextCfg.stopLossPoints,
    });
  };

  const handleAutoFitPoints = () => {
    // Sesuaikan Pair + timeframe bot: jarak dari ATR TF bot; bila candle
    // TF bot belum termuat, ambil dulu lalu hitung (nilai manual yang
    // diubah selama menunggu tidak ditimpa).
    if (botAtrPoints) {
      setTfNote(null);
      onChange({
        ...config,
        gridStepPoints: botAtrPoints.gridStepPoints,
        maxSpreadPoints: botAtrPoints.maxSpreadPoints,
      });
      return;
    }
    void recalcPointsFromTimeframeAtr(config, {
      gridStepPoints: config.gridStepPoints,
      takeProfitPoints: config.takeProfitPoints,
      stopLossPoints: config.stopLossPoints,
    });
  };

  const latestClose = botCandles[botCandles.length - 1]?.close;
  const activeMeta = getSymbolMeta(config.symbol, latestClose);
  const tpOffsetDetail = formatPointsUnitDetail(config.symbol, config.takeProfitPoints, latestClose);
  const slOffsetDetail = formatPointsUnitDetail(config.symbol, config.stopLossPoints || 0, latestClose);
  const gridStepOffsetDetail = formatPointsUnitDetail(
    config.symbol,
    config.gridStepPoints,
    latestClose
  );
  // Nilai uang TP/SL per order: lot per tingkat untuk GRID, lot dasar untuk CUSTOM.
  // Mengubah lot mengubah nilai uang tampilannya; jarak harga (poin) tetap.
  // Harga referensi simbol dipakai untuk konversi mata uang quote (USDJPY dll),
  // bukan candle panel yang bisa milik pair lain saat mengedit bot aktif.
  const moneyLot =
    config.botType === 'GRID' ? config.orderPerLevelLot : config.baseVolumeLot;
  const tpMoney = pointsToAccountMoney(config.symbol, config.takeProfitPoints, moneyLot);
  const slMoney = pointsToAccountMoney(config.symbol, config.stopLossPoints || 0, moneyLot);
  const gridStepMoney = pointsToAccountMoney(config.symbol, config.gridStepPoints, moneyLot);
  // Grid membuka DUA sisi (beli dan jual) di tiap tingkat, jadi order
  // maksimum = 2 x tingkat, bukan 1 x tingkat. Lot tingkat 1 = lot dasar,
  // tingkat berikutnya = lot per tingkat. Ringkasan risiko harus sama
  // dengan eksposur SL nyata semua order itu (bukti 21 Des: aplikasi
  // menyatakan ~$6 padahal eksposur SL nyata ~$32,60).
  const gridLevelLots =
    config.botType === 'GRID'
      ? Array.from({ length: config.gridLevels }, () => config.orderPerLevelLot)
      : [];
  const maxTotalLot =
    config.botType === 'GRID'
      ? 2 * gridLevelLots.reduce((sum, lot) => sum + lot, 0)
      : config.botType === 'SCALPING'
        ? config.baseVolumeLot
        : config.baseVolumeLot * (customRule.maxPositions ?? 1);
  const maxOrders =
    config.botType === 'GRID'
      ? 2 * config.gridLevels
      : config.botType === 'SCALPING'
        ? 1
        : customRule.maxPositions ?? 1;
  const estimatedMaxLoss =
    config.botType === 'SCALPING' ? null : config.stopLossPoints > 0 ? slMoney * maxOrders : null;
  const liveSignal =
    config.botType === 'CUSTOM'
      ? getLatestCustomIndicatorState(botCandles, customRule, activeMeta.decimals)
      : null;
  const gridAnalysis =
    config.botType === 'GRID'
      ? analyzeMarketForEntry(config, botCandles, latestClose ?? activeMeta.basePrice)
      : null;

  const inputBase =
    'w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] text-slate-900 dark:text-slate-100 text-xs font-mono-num focus:outline-none focus:ring-2 focus:ring-emerald-500/40';

  return (
    <div className="p-4 space-y-5 overflow-y-auto max-h-[calc(100vh-240px)]">
      <div className="flex items-start justify-between gap-2 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-2.5 text-xs leading-relaxed text-amber-800 dark:text-amber-200">
        <div>
          <strong>{language === 'id' ? 'Total risiko: ' : 'Total risk: '}</strong>
          {config.botType === 'SCALPING'
            ? language === 'id'
              ? `maks 1 posisi ${config.baseVolumeLot} lot · SL ${scalpingPreset(config.scalpingStrategyId).slAtrMult}×ATR · TP ${scalpingPreset(config.scalpingStrategyId).tpR}R`
              : `max 1 position ${config.baseVolumeLot} lot · SL ${scalpingPreset(config.scalpingStrategyId).slAtrMult}×ATR · TP ${scalpingPreset(config.scalpingStrategyId).tpR}R`
            : language === 'id'
              ? `maks ${Number(maxTotalLot.toFixed(2))} lot (${maxOrders} order × ${moneyLot} lot)${
                  estimatedMaxLoss !== null
                    ? ` · perkiraan rugi maks ≈ ${formatUsdInAccountMoney(estimatedMaxLoss)}`
                    : ' · SL order nonaktif, rugi tak terbatas'
                }`
              : `max ${Number(maxTotalLot.toFixed(2))} lots (${maxOrders} orders × ${moneyLot} lot)${
                  estimatedMaxLoss !== null
                    ? ` · est. max loss ≈ ${formatUsdInAccountMoney(estimatedMaxLoss)}`
                    : ' · order SL off, loss uncapped'
                }`}
        </div>
        <HelpTip topic={HELP_TOPICS.botRiskSummary} />
      </div>
      {/* SECTION 1: PENGATURAN UTAMA */}
      <section className="space-y-3">
        <div className="flex items-center gap-1">
          <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
            {language === 'id' ? 'Pengaturan Utama' : 'Main Settings'}
          </h3>
          <HelpTip topic={HELP_TOPICS.botMainSettings} />
        </div>
        <div className="grid grid-cols-2 gap-2.5">
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              {t(language, 'typeLabel')}
            </label>
            <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
              {(['GRID', 'SCALPING', 'CUSTOM'] as BotType[]).map((bt) => (
                <button
                  key={bt}
                  type="button"
                  onClick={() => updateBotType(bt)}
                  className={`py-1 px-2 rounded-md text-[11px] font-mono-num font-semibold transition-colors ${
                    config.botType === bt
                      ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {bt === 'GRID' ? t(language, 'botTypeGrid') : bt === 'SCALPING' ? 'EA Scalping' : t(language, 'botTypeCustom')}
                </button>
              ))}
            </div>
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              {t(language, 'symbolLabel')}
            </label>
            <select
              value={config.symbol}
              onChange={(e) => handleSymbolChange(e.target.value as SymbolCode)}
              className={inputBase}
            >
              {Object.values(SYMBOL_CATALOG).map((m) => {
                const disabledCrypto = isDisabledCryptoSymbol(m.symbol);
                return (
                  <option key={m.symbol} value={m.symbol} disabled={disabledCrypto}>
                    {m.symbol} ({m.assetClass}){disabledCrypto
                      ? language === 'id' ? ' · dinonaktifkan broker Exness' : ' · disabled by Exness broker'
                      : ''}
                  </option>
                );
              })}
            </select>
            {isDisabledCryptoSymbol(config.symbol) && (
              <p className="mt-1.5 rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-[11px] font-medium text-rose-700 dark:text-rose-300 leading-snug">
                {language === 'id'
                  ? `Pair ${config.symbol} dinonaktifkan broker Exness, hanya BTC/ETH yang bisa. Pilih BTCUSDT/ETHUSDT atau pair lain untuk membuat bot baru.`
                  : `${config.symbol} is disabled by the Exness broker; only BTC/ETH are available. Pick BTCUSDT/ETHUSDT or another pair to create a new bot.`}
              </p>
            )}
          </div>
        </div>

        <div>
          <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
            {t(language, 'botNameLabel')}
          </label>
          <input
            type="text"
            value={
              (config.symbol !== 'XAUUSD' && /^XAUUSD\b/i.test(config.name || '')) ||
              (executionMode === 'exness_bridge' && /\bBelajar\b/i.test(config.name || ''))
                ? resolveDisplayBotName(config, botNameOpts)
                : config.name
            }
            maxLength={60}
            onChange={(e) => onChange({ ...config, name: e.target.value })}
            onBlur={() => {
              if (!config.name.trim()) {
                onChange({ ...config, name: buildDefaultBotName(config, botNameOpts) });
              } else if (
                executionMode === 'exness_bridge' &&
                /\bBelajar\b/i.test(config.name)
              ) {
                // Kata "Belajar" hanya untuk demo; nama bot Real/Trial
                // disimpan tanpa kata itu.
                onChange({ ...config, name: resolveDisplayBotName(config, botNameOpts) });
              }
            }}
            className={inputBase}
          />
        </div>

        <div>
          <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
            {language === 'id' ? 'Timeframe Bot' : 'Bot Timeframe'} ({botTimeframe})
          </label>
          <div className="grid grid-cols-6 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
            {BOT_TIMEFRAMES.map((tf) => (
              <button
                key={tf}
                type="button"
                onClick={() => handleTimeframeChange(tf)}
                aria-pressed={botTimeframe === tf}
                className={`py-1.5 px-1 rounded-md text-xs font-mono-num font-semibold transition-colors ${
                  botTimeframe === tf
                    ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {tf}
              </button>
            ))}
          </div>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1 leading-snug">
            {botAtrPoints
              ? language === 'id'
                ? `ATR ${botTimeframe} ${config.symbol}: ${botAtrPoints.atrPoints.toLocaleString('id-ID')} poin`
                : `${botTimeframe} ATR ${config.symbol}: ${botAtrPoints.atrPoints.toLocaleString('en-US')} points`
              : language === 'id'
                ? `Sinyal membaca candle ${botTimeframe}.`
                : `Signal reads ${botTimeframe} candles.`}
          </p>
          {tfNote && (
            <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1 leading-snug">{tfNote}</p>
          )}
          {botTimeframe === 'M1' && (
            <p className="text-[10px] text-amber-600 dark:text-amber-400 mt-1 leading-snug">
              {language === 'id'
                ? 'M1 sangat berisik; M5–M15 lebih tenang.'
                : 'M1 is very noisy; M5–M15 is calmer.'}
            </p>
          )}
        </div>

        <BotChartPreview
          config={config}
          candles={botCandles}
          language={language}
          loadState={
            botCandleState.key === botCandleKey ? botCandleState.status : 'loading'
          }
          onRetry={() => setCandleRetry((v) => v + 1)}
        />

        {config.botType === 'GRID' ? (
          <>
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                {t(language, 'directionLabel')}
              </label>
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                {(
                  [
                    ['REVERSAL', t(language, 'dirReversal')],
                    ['TREND', t(language, 'dirTrend')],
                    ['NEUTRAL', t(language, 'dirNeutral')],
                  ] as Array<[TradeDirection, string]>
                ).map(([dir, label]) => (
                  <button
                    key={dir}
                    type="button"
                    onClick={() => updateField('direction', dir)}
                    className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap truncate ${
                      config.direction === dir
                        ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'tradeVolumeLabel')} (lot)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="10"
                  value={config.baseVolumeLot}
                  onChange={(e) =>
                    updateField('baseVolumeLot', Math.max(0.01, Number(e.target.value) || 0.01))
                  }
                  className={inputBase}
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'strategyLabel')}
                </label>
                <select
                  value={config.strategyMode}
                  onChange={(e) => applyStrategyPreset(e.target.value as StrategyMode)}
                  className={inputBase}
                >
                  <option value="CUSTOM">{t(language, 'stratCustom')}</option>
                  <option value="CONSERVATIVE">{t(language, 'stratConservative')}</option>
                  <option value="OPTIMAL">{t(language, 'stratOptimal')}</option>
                  <option value="AGGRESSIVE">{t(language, 'stratAggressive')}</option>
                </select>
              </div>
            </div>

            {gridAnalysis && (
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-2.5 space-y-1.5">
                <div className="flex items-center justify-between gap-2 text-[11px]">
                  <span className="font-semibold text-slate-700 dark:text-slate-200 flex items-center gap-1">
                    <Activity className="w-3.5 h-3.5 text-emerald-500" />
                    <span>
                      {t(language, 'botAnalysisTitle')} · {botTimeframe}
                    </span>
                  </span>
                  <span
                    className={`font-mono-num font-semibold ${
                      gridAnalysis.signal === 'BUY'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : gridAnalysis.signal === 'SELL'
                          ? 'text-rose-500'
                          : 'text-amber-600 dark:text-amber-400'
                    }`}
                  >
                    {!getMarketSessionStatus(config.symbol).isOpen
                      ? language === 'id'
                        ? 'Pasar tutup — menunggu buka'
                        : 'Market closed — waiting to open'
                      : gridAnalysis.signal
                        ? `${t(language, 'botAnalysisReady')} (${gridAnalysis.signal})`
                        : t(language, 'botAnalysisScanning')}
                  </span>
                </div>
                <p className="text-xs font-medium text-slate-800 dark:text-slate-100 leading-snug">
                  {buildBotHumanStatus({
                    language,
                    context: statusContext,
                    symbol: config.symbol,
                    botType: config.botType,
                    openPositions: statusOpenPositions,
                    marketOpen: getMarketSessionStatus(config.symbol).isOpen,
                    marketReason: getMarketSessionStatus(config.symbol).reason,
                    analysis: gridAnalysis,
                    brokerPriceStale,
                    anchorAdjusted:
                      config.botType === 'GRID' && statusOpenPositions.length === 0 && botCandles.length >= 30
                        ? computeProjectedGridLevels(
                            config,
                            botCandles[botCandles.length - 1].close,
                            botCandles,
                            []
                          ).anchorAdjusted
                        : false,
                  })}
                </p>
                <details>
                  <summary className="text-[11px] font-semibold text-slate-600 dark:text-slate-300 cursor-pointer">{language === 'id' ? 'Analisa rinci (Lanjutan)' : 'Detailed analysis (Advanced)'}</summary>
                <div className="flex items-center justify-between text-[10px] font-mono-num text-slate-500 dark:text-slate-400 mt-1.5">
                  <span>
                    RSI {gridAnalysis.rsi.toFixed(1)} · {gridAnalysis.regime}
                  </span>
                  <span className="inline-flex items-center">
                    {t(language, 'botAnalysisScoreLabel')}: {gridAnalysis.score}/
                    {gridAnalysis.minRequiredScore}
                  </span>
                </div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                  {language === 'id' ? gridAnalysis.reasonId : gridAnalysis.reasonEn}
                </p>
                </details>
              </div>
            )}
          </>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'tradeVolumeLabel')} (lot)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="10"
                  value={config.baseVolumeLot}
                  onChange={(e) =>
                    updateField('baseVolumeLot', Math.max(0.01, Number(e.target.value) || 0.01))
                  }
                  className={inputBase}
                />
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'maxOpenPosLabel')}
                </label>
                {config.botType === 'SCALPING' ? (
                  <div className="px-2.5 py-1.5 rounded-lg border border-amber-500/40 bg-amber-500/10 text-xs font-semibold text-amber-700 dark:text-amber-300">
                    1 posisi (tetap)
                  </div>
                ) : (
                  <input
                    type="number"
                    min="1"
                    max="5"
                    step="1"
                    value={customRule.maxPositions}
                    onChange={(e) =>
                      updateCustomRule({
                        maxPositions: Math.max(1, Math.min(5, Math.round(Number(e.target.value) || 1))),
                      })
                    }
                    className={inputBase}
                  />
                )}
              </div>
            </div>
          </div>
        )}
      </section>

      <hr className="border-slate-200 dark:border-slate-800" />

      {/* SECTION 2: PENGATURAN GRID ATAU CUSTOM INDIKATOR + TP/SL */}
      <section className="space-y-3">
        {config.botType === 'GRID' ? (
          <>
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-1">
                <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
                  {t(language, 'gridSettings')}
                </h3>
                <HelpTip topic={HELP_TOPICS.gridForm} />
              </div>
              <button
                type="button"
                onClick={() => updateField('dynamicGridEnabled', !config.dynamicGridEnabled)}
                className="flex items-center gap-2 text-xs font-medium"
              >
                <span className="text-slate-600 dark:text-slate-400">
                  {t(language, 'dynamicGridLabel')}
                </span>
                <span
                  className={`px-2 py-0.5 rounded text-[11px] font-medium ${
                    config.dynamicGridEnabled
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  {config.dynamicGridEnabled ? t(language, 'enabledLabel') : t(language, 'disabledLabel')}
                </span>
              </button>
            </div>
            <p className="text-[10px] font-medium text-amber-600 dark:text-amber-400 leading-snug">
              {language === 'id'
                ? 'Risiko: tren kuat bisa membuka banyak level.'
                : 'Risk: a strong trend can open many levels.'}
            </p>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'gridLevelsLabel')} ({t(language, 'levelsUnit')})
                </label>
                <input
                  type="number"
                  min="1"
                  max="15"
                  step="1"
                  value={config.gridLevels}
                  onChange={(e) =>
                    updateField('gridLevels', Math.max(1, Math.min(15, Math.round(Number(e.target.value) || 1))))
                  }
                  className={inputBase}
                />
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'orderPerLevelLabel')} (lot)
                </label>
                <input
                  type="number"
                  step="0.01"
                  min="0.01"
                  max="10"
                  value={config.orderPerLevelLot}
                  onChange={(e) =>
                    updateField('orderPerLevelLot', Math.max(0.01, Number(e.target.value) || 0.01))
                  }
                  className={inputBase}
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'gridStepLabel')} ({t(language, 'points')})
                </label>
                <input
                  type="number"
                  min="5"
                  max="500000"
                  value={config.gridStepPoints}
                  onChange={(e) =>
                    updateField('gridStepPoints', Math.max(5, Number(e.target.value) || 50))
                  }
                  className={inputBase}
                />
                <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                  ≈ ${formatAccountMoney(gridStepMoney)} {t(language, 'perOrderLabel')} ·{' '}
                  {gridStepOffsetDetail}
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'slEquityLabel')}
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="50"
                  value={config.stopLossPercent}
                  onChange={(e) =>
                    updateField('stopLossPercent', Math.max(1, Number(e.target.value) || 5))
                  }
                  className={inputBase}
                />
                <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                  ≈ ${formatAccountMoney((accountBalance * config.stopLossPercent) / 100)}
                </div>
              </div>
            </div>
          </>
        ) : config.botType === 'SCALPING' ? (
          <div className="space-y-3">
            {/* Katalog EA + Scan Pasar Mira kini menu sendiri di dock
                bawah; formulir hanya menampilkan EA terpilih + tautan
                kecil supaya tidak perlu gulir katalog di sini. */}
            <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2">
              <div className="min-w-0 text-[11px] text-slate-600 dark:text-slate-300">
                {language === 'id' ? 'EA terpilih: ' : 'Selected EA: '}
                <span className="font-semibold text-slate-900 dark:text-slate-100">
                  {scalpingPreset(config.scalpingStrategyId).name}
                </span>
                {scalpingPreset(config.scalpingStrategyId).disabled
                  ? language === 'id'
                    ? ' · ⛔ nonaktif, pilih EA aktif lain di katalog.'
                    : ' · ⛔ disabled, pick another active EA in the catalog.'
                  : ''}
              </div>
              {onOpenEaCatalog && (
                <button
                  type="button"
                  onClick={onOpenEaCatalog}
                  className="shrink-0 text-[11px] font-semibold text-amber-700 dark:text-amber-300 hover:underline"
                >
                  {language === 'id'
                    ? 'Lihat Katalog EA & Scan Pasar Mira ›'
                    : 'View EA Catalog & Mira Market Scan ›'}
                </button>
              )}
            </div>
            <EntryFilterSettings config={config} onChange={onChange} language={language} />
            <ScannerSettings
              config={config}
              onChange={onChange}
              planId={planId || 'BASIC'}
              onOpenPlans={onOpenPlans}
              language={language}
            />
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                {t(language, 'slEquityLabel')}
              </label>
              <input
                type="number"
                step="0.5"
                min="1"
                max="50"
                value={config.stopLossPercent}
                onChange={(e) =>
                  updateField('stopLossPercent', Math.max(1, Number(e.target.value) || 5))
                }
                className={inputBase}
              />
              <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                ≈ ${formatAccountMoney((accountBalance * config.stopLossPercent) / 100)}
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                {language === 'id'
                  ? 'SL/TP EA dari ATR saat sinyal muncul.'
                  : 'EA SL/TP from ATR when a signal appears.'}
              </p>
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-1">
              <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
                {t(language, 'customRuleBuilderTitle')}
              </h3>
              <HelpTip topic={HELP_TOPICS.customForm} />
            </div>

            {/* 1-Click Quick Indicator Crossover Templates */}
            <div className="space-y-1.5">
              <div className="text-[11px] text-slate-500 dark:text-slate-400">
                {t(language, 'customPresetsLabel')}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  {
                    label: 'EMA 9 × EMA 21',
                    patch: {
                      fastIndicator: 'EMA' as IndicatorKind,
                      fastPeriod: 9,
                      slowIndicator: 'EMA' as IndicatorKind,
                      slowPeriod: 21,
                    },
                  },
                  {
                    label: 'SMA 20 × SMA 50',
                    patch: {
                      fastIndicator: 'SMA' as IndicatorKind,
                      fastPeriod: 20,
                      slowIndicator: 'SMA' as IndicatorKind,
                      slowPeriod: 50,
                    },
                  },
                  {
                    label: 'Harga × EMA 50',
                    patch: {
                      fastIndicator: 'PRICE' as IndicatorKind,
                      fastPeriod: 1,
                      slowIndicator: 'EMA' as IndicatorKind,
                      slowPeriod: 50,
                    },
                  },
                  {
                    label: 'MACD × Signal',
                    patch: {
                      fastIndicator: 'MACD_LINE' as IndicatorKind,
                      fastPeriod: 12,
                      slowIndicator: 'MACD_SIGNAL' as IndicatorKind,
                      slowPeriod: 9,
                    },
                  },
                  {
                    label: 'Ichimoku Tenkan × Kijun',
                    patch: {
                      fastIndicator: 'ICHIMOKU_TENKAN' as IndicatorKind,
                      fastPeriod: 9,
                      slowIndicator: 'ICHIMOKU_KIJUN' as IndicatorKind,
                      slowPeriod: 26,
                    },
                  },
                  {
                    label: 'Harga × Supertrend',
                    patch: {
                      fastIndicator: 'PRICE' as IndicatorKind,
                      fastPeriod: 1,
                      slowIndicator: 'SUPERTREND' as IndicatorKind,
                      slowPeriod: 10,
                    },
                  },
                  {
                    label: 'Stochastic %K × %D',
                    patch: {
                      fastIndicator: 'STOCH_K' as IndicatorKind,
                      fastPeriod: 14,
                      slowIndicator: 'STOCH_D' as IndicatorKind,
                      slowPeriod: 14,
                    },
                  },
                  {
                    label: 'RSI (30/70)',
                    patch: {
                      fastIndicator: 'RSI' as IndicatorKind,
                      fastPeriod: 14,
                      slowIndicator: 'RSI' as IndicatorKind,
                      slowPeriod: 14,
                      rsiOversold: 30,
                      rsiOverbought: 70,
                    },
                  },
                ].map((tpl) => (
                  <button
                    key={tpl.label}
                    type="button"
                    onClick={() => updateCustomRule(tpl.patch)}
                    className="px-2 py-1 rounded-md border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0B0F17] hover:border-emerald-500/50 text-[11px] font-mono-num text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    {tpl.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Indicator 1 */}
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/70 dark:bg-[#0B0F17]/70 space-y-2.5">
              <div className="grid grid-cols-3 gap-2">
                <div className={customRule.fastIndicator === 'PRICE' || customRule.fastIndicator === 'MACD_LINE' || customRule.fastIndicator === 'PARABOLIC_SAR' ? 'col-span-3' : 'col-span-2'}>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    {t(language, 'fastIndicatorLabel')}
                  </label>
                  <select
                    value={customRule.fastIndicator}
                    onChange={(e) =>
                      updateCustomRule({ fastIndicator: e.target.value as IndicatorKind })
                    }
                    className={inputBase}
                  >
                    {FAST_INDICATORS.map((opt) => (
                      <option key={opt.kind} value={opt.kind}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </div>
                {customRule.fastIndicator !== 'PRICE' && customRule.fastIndicator !== 'MACD_LINE' && customRule.fastIndicator !== 'PARABOLIC_SAR' && (
                  <div>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      {t(language, 'periodLabel')}
                    </label>
                    <input
                      type="number"
                      min="2"
                      max="200"
                      value={customRule.fastPeriod}
                      onChange={(e) =>
                        updateCustomRule({
                          fastPeriod: Math.max(2, Math.min(200, Math.round(Number(e.target.value) || 9))),
                        })
                      }
                      className={inputBase}
                    />
                  </div>
                )}
              </div>

              {/* Indicator 2 or RSI Levels */}
              {customRule.fastIndicator === 'RSI' ? (
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] text-emerald-600 dark:text-emerald-400 mb-1">
                      {t(language, 'rsiOversoldLabel')}
                    </label>
                    <input
                      type="number"
                      min="5"
                      max="49"
                      value={customRule.rsiOversold}
                      onChange={(e) =>
                        updateCustomRule({
                          rsiOversold: Math.max(5, Math.min(49, Math.round(Number(e.target.value) || 30))),
                        })
                      }
                      className={inputBase}
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-rose-600 dark:text-rose-400 mb-1">
                      {t(language, 'rsiOverboughtLabel')}
                    </label>
                    <input
                      type="number"
                      min="51"
                      max="95"
                      value={customRule.rsiOverbought}
                      onChange={(e) =>
                        updateCustomRule({
                          rsiOverbought: Math.max(51, Math.min(95, Math.round(Number(e.target.value) || 70))),
                        })
                      }
                      className={inputBase}
                    />
                  </div>
                </div>
              ) : customRule.fastIndicator === 'MACD_LINE' ? (
                <div className="text-[11px] text-slate-500 dark:text-slate-400">
                  {t(language, 'macdAutoPairedHint')}
                </div>
              ) : (
                <div className="grid grid-cols-3 gap-2">
                  <div className={customRule.slowIndicator === 'PRICE' || customRule.slowIndicator === 'PARABOLIC_SAR' || customRule.slowIndicator === 'MACD_SIGNAL' ? 'col-span-3' : 'col-span-2'}>
                    <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                      {t(language, 'slowIndicatorLabel')}
                    </label>
                    <select
                      value={customRule.slowIndicator}
                      onChange={(e) =>
                        updateCustomRule({ slowIndicator: e.target.value as IndicatorKind })
                      }
                      className={inputBase}
                    >
                      {SLOW_INDICATORS.map((opt) => (
                        <option key={opt.kind} value={opt.kind}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  {customRule.slowIndicator !== 'PRICE' && customRule.slowIndicator !== 'PARABOLIC_SAR' && customRule.slowIndicator !== 'MACD_SIGNAL' && (
                    <div>
                      <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                        {t(language, 'periodLabel')}
                      </label>
                      <input
                        type="number"
                        min="2"
                        max="300"
                        value={customRule.slowPeriod}
                        onChange={(e) =>
                          updateCustomRule({
                            slowPeriod: Math.max(2, Math.min(300, Math.round(Number(e.target.value) || 21))),
                          })
                        }
                        className={inputBase}
                      />
                    </div>
                  )}
                </div>
              )}
            </div>

            {/* Crossover Direction */}
            <div>
              <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                {t(language, 'crossDirectionLabel')}
              </label>
              <div className="grid grid-cols-3 gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
                {(
                  [
                    ['BOTH', t(language, 'crossBoth')],
                    ['BUY_ONLY', t(language, 'crossBuyOnly')],
                    ['SELL_ONLY', t(language, 'crossSellOnly')],
                  ] as Array<[CustomCrossDirection, string]>
                ).map(([cDir, label]) => (
                  <button
                    key={cDir}
                    type="button"
                    onClick={() => updateCustomRule({ crossDirection: cDir })}
                    className={`py-1.5 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap truncate ${
                      customRule.crossDirection === cDir
                        ? 'bg-white dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shadow-xs'
                        : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-1">
                {t(language, 'crossHintBoth')}
              </p>
            </div>

            {/* Konfirmasi entry Advanced/Pro */}
            <ConfirmationEditor
              confirmations={customRule.confirmations}
              onChange={(confirmations) => updateCustomRule({ confirmations })}
              planId={planId}
              language={language}
              liveStates={liveSignal?.confirmations}
              onOpenPlans={onOpenPlans}
            />

            {/* Live Signal Preview & Equity SL */}
            <div className="grid grid-cols-2 gap-2.5 items-end">
              <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] p-2 space-y-0.5">
                <div className="text-[10px] text-slate-500 dark:text-slate-400">
                  {t(language, 'liveSignalPreviewLabel')} · {botTimeframe}
                </div>
                {liveSignal && (
                  <div className="font-mono-num text-[11px] text-slate-800 dark:text-slate-200">
                    {formatIndicatorLabel(customRule.fastIndicator, customRule.fastPeriod)}: {liveSignal.fastValue}
                    {customRule.fastIndicator !== 'RSI' && (
                      <> · {liveSignal.slowValue}</>
                    )}
                    <div
                      className={`font-semibold ${
                        liveSignal.bias === 'BULLISH'
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : liveSignal.bias === 'BEARISH'
                            ? 'text-rose-500'
                            : 'text-slate-500'
                      }`}
                    >
                      {liveSignal.signal
                        ? `SIGNAL: ${liveSignal.signal}`
                        : liveSignal.mainSignal
                          ? language === 'id'
                            ? `Sinyal ${liveSignal.mainSignal} tertahan konfirmasi`
                            : `${liveSignal.mainSignal} signal held by confirmation`
                          : liveSignal.bias}
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                  {t(language, 'slEquityLabel')}
                </label>
                <input
                  type="number"
                  step="0.5"
                  min="1"
                  max="50"
                  value={config.stopLossPercent}
                  onChange={(e) =>
                    updateField('stopLossPercent', Math.max(1, Number(e.target.value) || 5))
                  }
                  className={inputBase}
                />
                <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                  ≈ ${formatAccountMoney((accountBalance * config.stopLossPercent) / 100)}
                </div>
              </div>
            </div>
          </div>
        )}

        {config.botType !== 'SCALPING' && (
        <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/70 dark:bg-[#0B0F17]/70 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
              {t(language, 'tpSlSettings')}
              <HelpTip topic={HELP_TOPICS.botTpSl} />
            </div>
            <button
              type="button"
              onClick={handleAutoFitPoints}
              className="px-2 py-0.5 rounded border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-[10px] font-medium text-emerald-700 dark:text-emerald-400 transition-colors whitespace-nowrap shrink-0"
            >
              {t(language, 'autoFitPointsBtn')}
            </button>
          </div>
          <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
            {language === 'id'
              ? `TP/SL $ per order · lot ${moneyLot}`
              : `TP/SL $ per order · lot ${moneyLot}`}
            {botAtrPoints
              ? ` · ATR ${botTimeframe}: ${botAtrPoints.atrPoints.toLocaleString(language === 'id' ? 'id-ID' : 'en-US')} ${language === 'id' ? 'poin' : 'points'}`
              : ''}
          </p>
          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] text-emerald-600 dark:text-emerald-400 font-medium mb-1">
                {t(language, 'tpPointsLabel')} ({accountCurrencySymbol()})
              </label>
              <MoneyPointsField
                moneyValue={tpMoney}
                inputClassName={inputBase}
                onMoneyChange={(money) =>
                  updateField(
                    'takeProfitPoints',
                    Math.min(500000, accountMoneyToPoints(config.symbol, money, moneyLot, 5))
                  )
                }
              />
              <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                = {config.takeProfitPoints.toLocaleString(getDisplayLocale())} {t(language, 'points')} · +
                {tpOffsetDetail}
              </div>
            </div>
            <div>
              <label className="block text-[11px] text-rose-600 dark:text-rose-400 font-medium mb-1">
                {t(language, 'slPointsLabel')} ({accountCurrencySymbol()})
              </label>
              <MoneyPointsField
                moneyValue={slMoney}
                inputClassName={inputBase}
                onMoneyChange={(money) =>
                  updateField(
                    'stopLossPoints',
                    money <= 0
                      ? 0
                      : Math.min(
                          500000,
                          accountMoneyToPoints(config.symbol, money, moneyLot, 5)
                        )
                  )
                }
              />
              <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400 mt-1">
                {config.stopLossPoints > 0
                  ? `= ${config.stopLossPoints.toLocaleString(getDisplayLocale())} ${t(language, 'points')} · -${slOffsetDetail}`
                  : t(language, 'slDisabledHint')}
              </div>
            </div>
          </div>
        </div>
        )}
      </section>

      <hr className="border-slate-200 dark:border-slate-800" />

      {/* SECTION 3: FILTER PERDAGANGAN & SISTEM PERLINDUNGAN CERDAS */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5">
            <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
            <h3 className="font-display font-semibold text-xs text-slate-900 dark:text-slate-100">
              {t(language, 'tradeFilters')}
            </h3>
            <HelpTip topic={HELP_TOPICS.botTradeFilters} />
          </div>
          <button
            type="button"
            onClick={() => updateField('smartProtectionEnabled', !config.smartProtectionEnabled)}
            className={`px-2 py-0.5 rounded text-[11px] font-medium transition-colors ${
              config.smartProtectionEnabled
                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
            }`}
          >
            {config.smartProtectionEnabled ? t(language, 'enabledLabel') : t(language, 'disabledLabel')}
          </button>
        </div>

        <div className="space-y-2 rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/70 dark:bg-[#0B0F17]/70">
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={config.highImpactEnabled}
                disabled={!config.smartProtectionEnabled}
                onChange={(e) => updateField('highImpactEnabled', e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <span>{t(language, 'highImpactNews')}</span>
            </label>
            <div className="flex items-center gap-1 font-mono-num text-[11px]">
              <input
                type="number"
                min="0"
                max="180"
                disabled={!config.smartProtectionEnabled || !config.highImpactEnabled}
                value={config.highImpactBeforeMin}
                onChange={(e) => updateField('highImpactBeforeMin', Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-slate-400">m /</span>
              <input
                type="number"
                min="0"
                max="180"
                disabled={!config.smartProtectionEnabled || !config.highImpactEnabled}
                value={config.highImpactAfterMin}
                onChange={(e) => updateField('highImpactAfterMin', Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-slate-400">m</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={config.medImpactEnabled}
                disabled={!config.smartProtectionEnabled}
                onChange={(e) => updateField('medImpactEnabled', e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <span>{t(language, 'medImpactNews')}</span>
            </label>
            <div className="flex items-center gap-1 font-mono-num text-[11px]">
              <input
                type="number"
                min="0"
                max="180"
                disabled={!config.smartProtectionEnabled || !config.medImpactEnabled}
                value={config.medImpactBeforeMin}
                onChange={(e) => updateField('medImpactBeforeMin', Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-slate-400">m /</span>
              <input
                type="number"
                min="0"
                max="180"
                disabled={!config.smartProtectionEnabled || !config.medImpactEnabled}
                value={config.medImpactAfterMin}
                onChange={(e) => updateField('medImpactAfterMin', Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-slate-400">m</span>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={config.noTradingWindowEnabled}
                disabled={!config.smartProtectionEnabled}
                onChange={(e) => updateField('noTradingWindowEnabled', e.target.checked)}
                className="accent-emerald-500 rounded"
              />
              <span>{t(language, 'noTradingWindow')}</span>
            </label>
            <div className="flex items-center gap-1 font-mono-num text-[11px]">
              <input
                type="number"
                min="0"
                max="180"
                disabled={!config.smartProtectionEnabled || !config.noTradingWindowEnabled}
                value={config.noTradingBeforeMin}
                onChange={(e) => updateField('noTradingBeforeMin', Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-slate-400">m /</span>
              <input
                type="number"
                min="0"
                max="180"
                disabled={!config.smartProtectionEnabled || !config.noTradingWindowEnabled}
                value={config.noTradingAfterMin}
                onChange={(e) => updateField('noTradingAfterMin', Math.max(0, Number(e.target.value) || 0))}
                className="w-11 px-1.5 py-0.5 text-center rounded border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900"
              />
              <span className="text-slate-400">m</span>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              {t(language, 'maxDailyDdLabel')} (%)
            </label>
            <input
              type="number"
              step="0.5"
              min="0.5"
              max="50"
              value={config.maxDailyDrawdownPct}
              onChange={(e) =>
                updateField('maxDailyDrawdownPct', Math.max(0.5, Number(e.target.value) || 5))
              }
              className={inputBase}
            />
          </div>
          <div>
            <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
              {t(language, 'maxSpreadLabel')} ({t(language, 'points')})
            </label>
            <input
              type="number"
              min="5"
              max="5000"
              value={config.maxSpreadPoints}
              onChange={(e) =>
                updateField('maxSpreadPoints', Math.max(5, Number(e.target.value) || 45))
              }
              className={inputBase}
            />
          </div>
        </div>

        {/* Daily Profit Target (ON/OFF + $ or % -> No Trade when target reached) */}
        {(() => {
          const targetUnit: DailyTargetUnit = config.dailyTargetUnit === 'PCT' ? 'PCT' : 'USD';
          const effectiveTargetUsd = resolveDailyTargetUsd(config, accountBalance);
          const targetHit =
            Boolean(config.dailyTargetEnabled) &&
            effectiveTargetUsd > 0 &&
            dailyRealizedPnl >= effectiveTargetUsd;

          return (
            <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-2.5 bg-slate-50/70 dark:bg-[#0B0F17]/70 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 min-w-0">
                  <Target className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">
                    {t(language, 'dailyTargetTitle')}
                  </span>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <div className="inline-flex rounded-md border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 p-0.5">
                    {(['USD', 'PCT'] as DailyTargetUnit[]).map((unit) => (
                      <button
                        key={unit}
                        type="button"
                        onClick={() => updateField('dailyTargetUnit', unit)}
                        className={`px-2 py-0.5 rounded text-[10px] font-mono-num font-semibold transition-colors cursor-pointer ${
                          targetUnit === unit
                            ? 'bg-emerald-500 text-white'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                        }`}
                      >
                        {unit === 'USD' ? accountCurrencySymbol() : '%'}
                      </button>
                    ))}
                  </div>
                  <button
                    type="button"
                    onClick={() => updateField('dailyTargetEnabled', !Boolean(config.dailyTargetEnabled))}
                    className={`px-2.5 py-0.5 rounded text-[11px] font-mono-num font-semibold transition-colors cursor-pointer ${
                      config.dailyTargetEnabled
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-transparent'
                    }`}
                  >
                    {config.dailyTargetEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-2.5 items-end">
                <div>
                  <label className="block text-[11px] text-slate-500 dark:text-slate-400 mb-1">
                    {targetUnit === 'PCT'
                      ? t(language, 'dailyTargetPctLabel')
                      : `${t(language, 'dailyTargetTitle')} (${accountCurrencySymbol()})`}
                  </label>
                  {targetUnit === 'PCT' ? (
                    <input
                      type="number"
                      min="0.1"
                      max="1000"
                      step="0.5"
                      disabled={!config.dailyTargetEnabled}
                      value={config.dailyTargetPct ?? 5}
                      onChange={(e) =>
                        updateField(
                          'dailyTargetPct',
                          Math.max(0.1, Math.min(1000, Number(e.target.value) || 5))
                        )
                      }
                      className={`${inputBase} ${!config.dailyTargetEnabled ? 'opacity-55' : ''}`}
                    />
                  ) : (
                    <input
                      type="number"
                      min="1"
                      max="10000000"
                      step="5"
                      disabled={!config.dailyTargetEnabled}
                      value={config.dailyTargetUsd ?? (isIdrCurrency() ? 50000 : 50)}
                      onChange={(e) =>
                        updateField('dailyTargetUsd', Math.max(1, Number(e.target.value) || (isIdrCurrency() ? 50000 : 50)))
                      }
                      className={`${inputBase} ${!config.dailyTargetEnabled ? 'opacity-55' : ''}`}
                    />
                  )}
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/70 px-2.5 py-1.5">
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">
                    {t(language, 'dailyTargetTodayLabel')}
                  </div>
                  <div
                    className={`text-xs font-mono-num font-semibold ${
                      dailyRealizedPnl >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-500'
                    }`}
                  >
                    {dailyRealizedPnl >= 0
                      ? `${formatMoney(dailyRealizedPnl, { signed: true })}`
                      : `${formatMoney(dailyRealizedPnl, { signed: true })}`}
                    {config.dailyTargetEnabled && (
                      <span className="text-slate-400 font-normal">
                        {' '}
                        / {formatMoney(effectiveTargetUsd)}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {targetUnit === 'PCT' && (
                <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                  {Number(config.dailyTargetPct ?? 5)}% {language === 'id' ? 'dari saldo' : 'of balance'} (
                  {formatMoney(accountBalance)}) = <strong className="text-slate-700 dark:text-slate-200">{formatMoney(effectiveTargetUsd)}</strong>
                </div>
              )}

              {targetHit && (
                <p className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 leading-snug">
                  {t(language, 'dailyTargetReachedStatus')}
                </p>
              )}
            </div>
          );
        })()}

        <BotDeadlineFields config={config} onChange={onChange} language={language} />
      </section>
    </div>
  );
};


/** Kontrol batas aktif EA per bot: jam deadline WIB + pilihan tutup posisi. */
const BotDeadlineFields: React.FC<{
  config: BotConfig;
  onChange: (next: BotConfig) => void;
  language: Language;
}> = ({ config, onChange, language }) => {
  const id = language === 'id';
  const [nowMs, setNowMs] = React.useState(Date.now());
  React.useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);
  const until = config.activeUntilMs || null;
  const passed = botDeadlinePassed(config, nowMs);
  const remaining = botDeadlineRemainingMs(config, nowMs);
  return (
    <div className="rounded-lg border border-amber-500/40 bg-amber-500/5 p-2.5 space-y-2">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-slate-800 dark:text-slate-100">
          ⏰ {id ? 'Batas aktif EA (deadline)' : 'EA active-until (deadline)'}
        </span>
        <button
          type="button"
          onClick={() =>
            onChange({
              ...config,
              activeUntilMs: until ? null : nextWibTimeMs('22:00', Date.now()),
              closeOnDeadline: until ? false : config.closeOnDeadline,
            })
          }
          className={`px-2.5 py-0.5 rounded text-[11px] font-mono-num font-semibold transition-colors cursor-pointer ${
            until
              ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/50'
              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400 border border-transparent'
          }`}
        >
          {until ? 'ON' : 'OFF'}
        </button>
      </div>
      {until ? (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <label className="text-[11px] text-slate-500 dark:text-slate-400">
              {id ? 'Aktif sampai jam (WIB)' : 'Active until (WIB)'}
            </label>
            <input
              type="time"
              value={wibHhMm(until)}
              onChange={(e) => {
                const next = nextWibTimeMs(e.target.value, Date.now());
                if (next) onChange({ ...config, activeUntilMs: next });
              }}
              className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-2 py-1 text-xs font-mono-num text-slate-900 dark:text-slate-100"
            />
            <span className={`text-[11px] font-semibold ${passed ? 'text-rose-500' : 'text-amber-600 dark:text-amber-400'}`}>
              {formatWibDateTime(until)}
              {passed
                ? id ? ' — sudah lewat, tidak entry baru' : ' — passed, no new entries'
                : remaining !== null ? ` (${formatDeadlineRemaining(remaining, language)})` : ''}
            </span>
          </div>
          <label className="flex items-start gap-2 text-[11px] leading-relaxed text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(config.closeOnDeadline)}
              onChange={(e) => onChange({ ...config, closeOnDeadline: e.target.checked })}
              className="mt-0.5"
            />
            <span>
              <strong>{id ? 'Tutup posisi bot ini saat deadline lewat.' : 'Close this bot\'s positions when the deadline passes.'}</strong>{' '}
              {id
                ? 'Tanpa centang ini posisi terbuka dibiarkan (TP/SL tetap jalan) dan hanya entry baru yang berhenti. Dengan centang ini posisi ditutup pada harga pasar saat deadline lewat — bisa rugi, dan penutupan bisa gagal bila pasar/broker tidak terbaca (statusnya ditampilkan jujur, dicoba lagi otomatis).'
                : 'Unchecked, open positions are left alone (TP/SL still run) and only new entries stop. Checked, positions close at market when the deadline passes — possibly at a loss, and closing can fail if market/broker is unreadable (status shown honestly, retried automatically).'}
            </span>
          </label>
          <p className="text-[11px] font-semibold leading-relaxed text-red-600 dark:text-red-300">
            {id
              ? '⚠ Lewat deadline EA tidak entry baru dan order pending bot ini dibatalkan. Deadline adalah batas waktu, bukan janji profit. Pengingat tampil 15 menit sebelum deadline.'
              : '⚠ Past the deadline the EA makes no new entries and its pending orders are cancelled. A deadline is a time limit, not a profit promise. A reminder shows 15 minutes before.'}
          </p>
        </>
      ) : (
        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          {id
            ? 'Mati = bot aktif tanpa batas jam (perilaku lama). Nyalakan untuk membatasi EA sampai jam tertentu WIB, misalnya mengikuti rekomendasi Scan Pasar.'
            : 'Off = bot runs with no time limit (previous behaviour). Turn on to limit the EA until a WIB time, e.g. following the Market Scan recommendation.'}
        </p>
      )}
    </div>
  );
};

interface ExecutionAccountPickerProps {
  value: ExecutionMode;
  /** Bila diisi, picker hanya menampilkan sisi mode ini (tidak campur angka demo/real). */
  modeOnly?: ExecutionMode;
  hideBalances?: boolean;
  selectedBrokerAccountId?: string;
  onChange: (mode: ExecutionMode, brokerAccountId?: string) => void;
  brokerProfile: BrokerProfile;
  brokerAccounts?: BrokerProfile[];
  realTradeUnlocked: boolean;
  demoBalance: number;
  onOpenAccountSetup: (startAddingNew?: boolean) => void;
  language: Language;
  label: string;
  canAddMoreAccounts?: boolean;
}

export const ExecutionAccountPicker: React.FC<ExecutionAccountPickerProps> = ({
  value,
  modeOnly,
  hideBalances = false,
  selectedBrokerAccountId,
  onChange,
  brokerProfile,
  brokerAccounts,
  realTradeUnlocked,
  demoBalance,
  onOpenAccountSetup,
  language,
  label,
  canAddMoreAccounts = false,
}) => {
  const accountsList =
    brokerAccounts && brokerAccounts.length > 0
      ? brokerAccounts
      : brokerProfile.connected || brokerProfile.accountLogin
        ? [brokerProfile]
        : [];
  const activeTargetId = selectedBrokerAccountId || brokerProfile.id;
  const activeExnessAcc =
    accountsList.find((a) => a.id === activeTargetId) ||
    accountsList.find((a) => a.connected) ||
    accountsList[0] ||
    brokerProfile;
  const exnessBalance = Number(activeExnessAcc?.balance ?? 0);

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-[11px] gap-2">
        <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1.5 font-medium">
          <Wallet className="w-3.5 h-3.5 text-emerald-500" />
          <span>{label}</span>
        </span>
        {(accountsList.length === 0 || canAddMoreAccounts) && (
          <button
            type="button"
            onClick={() => onOpenAccountSetup(accountsList.length > 0)}
            className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400 hover:underline cursor-pointer whitespace-nowrap"
          >
            {accountsList.length === 0
              ? language === 'id'
                ? 'Hubungkan Exness'
                : 'Connect Exness'
              : `+ ${t(language, 'addAnotherExnessAccountBtn')}`}
          </button>
        )}
      </div>
      <div className={`grid ${modeOnly ? 'grid-cols-1' : 'grid-cols-2'} gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800`}>
        {modeOnly !== 'exness_bridge' && (
        <button
          type="button"
          onClick={() => onChange('demo')}
          className={`px-2.5 py-2 rounded-md text-left transition-colors cursor-pointer ${
            value === 'demo'
              ? 'bg-emerald-600 text-white shadow-sm'
              : 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/70'
          }`}
        >
          <div className="text-[11px] font-semibold leading-tight">
            {t(language, 'accountDemoOption')}
          </div>
          <div
            className={`text-[10px] font-mono-num mt-0.5 ${
              value === 'demo'
                ? 'text-emerald-50/90'
                : 'text-slate-500 dark:text-slate-400'
            }`}
          >
            {hideBalances ? (language === 'id' ? 'Uang virtual' : 'Virtual money') : formatMoney(demoBalance)}
          </div>
        </button>
        )}

        {modeOnly === 'demo' ? null : accountsList.length === 0 ? (
          <button
            type="button"
            onClick={() => onOpenAccountSetup(false)}
            className="px-2.5 py-2 rounded-md text-left transition-colors cursor-pointer text-slate-500 dark:text-slate-400 border border-dashed border-slate-300 dark:border-slate-700/80 hover:border-emerald-500/50"
          >
            <div className="text-[11px] font-semibold leading-tight flex items-center justify-between gap-1">
              <span className="truncate">{t(language, 'accountExnessOption')}</span>
              <Lock className="w-3 h-3 shrink-0" />
            </div>
            <div className="text-[10px] font-mono-num mt-0.5 truncate">
              {language === 'id' ? 'Belum terhubung' : 'Not connected'}
            </div>
          </button>
        ) : (
          accountsList.map((acc) => {
            const isSelected =
              value === 'exness_bridge' &&
              (selectedBrokerAccountId
                ? acc.id === selectedBrokerAccountId
                : acc.id === activeTargetId);
            const accCanUse =
              Boolean(acc.connected) &&
              (acc.accountType !== 'TRIAL' && (Boolean(acc.partnerRegistered) || realTradeUnlocked));
            const accBal = Number(acc.balance ?? 0);
            const accTag = acc.accountType === 'TRIAL' ? 'Trial' : 'Real';

            return (
              <button
                key={acc.id}
                type="button"
                onClick={() => {
                  if (!accCanUse) {
                    onOpenAccountSetup(false);
                    return;
                  }
                  onChange('exness_bridge', acc.id);
                }}
                className={`px-2.5 py-2 rounded-md text-left transition-colors cursor-pointer ${
                  isSelected
                    ? 'bg-rose-600 text-white shadow-sm'
                    : accCanUse
                      ? 'text-slate-700 dark:text-slate-300 hover:bg-slate-200/70 dark:hover:bg-slate-800/70'
                      : 'text-slate-500 dark:text-slate-500 border border-dashed border-slate-300 dark:border-slate-700/80'
                }`}
              >
                <div className="text-[11px] font-semibold leading-tight flex items-center justify-between gap-1">
                  <span className="truncate">Exness {accTag}</span>
                  {!accCanUse && <Lock className="w-3 h-3 shrink-0" />}
                </div>
                <div
                  className={`text-[10px] font-mono-num mt-0.5 truncate ${
                    isSelected
                      ? 'text-rose-50/90'
                      : 'text-slate-500 dark:text-slate-400'
                  }`}
                >
                  {hideBalances
                    ? acc.connected
                      ? `#${maskAccountLogin(acc.accountLogin)} · ${language === 'id' ? 'Uang asli' : 'Real money'}`
                      : `#${maskAccountLogin(acc.accountLogin)} · Offline`
                    : acc.connected
                      ? `#${maskAccountLogin(acc.accountLogin)} · ${formatMoney(accBal)}`
                      : `#${maskAccountLogin(acc.accountLogin)} · Offline`}
                </div>
              </button>
            );
          })
        )}
      </div>
      {value === 'exness_bridge' && activeExnessAcc?.connected && exnessBalance < 1 && (
        <p className="text-[10px] text-amber-600 dark:text-amber-400 leading-snug">
          {language === 'id'
            ? `Saldo Exness #${activeExnessAcc.accountLogin}: ${formatMoney(exnessBalance)}. Deposit agar order Real jalan.`
            : `Exness #${activeExnessAcc.accountLogin} balance: ${formatMoney(exnessBalance)}. Deposit so Real orders run.`}
        </p>
      )}
    </div>
  );
};

export const GridConfigPanel: React.FC<GridConfigPanelProps> = ({
  draftConfig,
  onChangeDraft,
  draftExecutionMode,
  draftBrokerAccountId,
  onChangeDraftExecutionMode,
  selectedExecutionMode,
  onChangeExecutionMode,
  onChangeBotExecutionMode,
  brokerProfile,
  brokerAccounts,
  realTradeUnlocked,
  demoBalance,
  onOpenAccountSetup,
  activeBots,
  totalActiveBotsUsed,
  showCreator,
  onOpenCreator,
  onCloseCreator,
  expandedBotId,
  onExpandBot,
  onOpenBotProfile,
  onLaunchDraftBot,
  onLaunchBeginnerDemo,
  onUpdateActiveBotConfig,
  onStopBot,
  onSaveToCloud,
  onKillSwitch,
  savingCloud,
  protection,
  planId,
  onOpenPlans,
  onOpenEaCatalog,
  language,
  openPositions,
  closedTrades,
  candles,
  chartTimeframe,
  dailyRealizedPnl,
  accountBalance,
  brokerPriceStale,
  section = 'bots',
}) => {
  const quota = PLAN_QUOTAS[planId];
  const canAddMoreAccounts = brokerAccounts.length < quota.maxTraderAccounts;
  const [showBeginnerSummary, setShowBeginnerSummary] = React.useState(false);
  // Kartu bot ringkas: rincian lengkap hanya tampil bila dibuka pengguna.
  // Keadaan buka/tutup per bot diingat selama sesi (sessionStorage) dan
  // tidak reset saat data bot/posisi refresh.
  const [openBotDetailIds, setOpenBotDetailIds] = React.useState<ReadonlySet<string>>(() => {
    try {
      const raw = sessionStorage.getItem('miratrade-open-bot-details');
      const arr = raw ? JSON.parse(raw) : [];
      return new Set(Array.isArray(arr) ? arr.filter((x) => typeof x === 'string') : []);
    } catch {
      return new Set();
    }
  });
  const toggleBotDetails = (botId: string) => {
    setOpenBotDetailIds((prev) => {
      const next = new Set(prev);
      if (next.has(botId)) next.delete(botId);
      else next.add(botId);
      try {
        sessionStorage.setItem('miratrade-open-bot-details', JSON.stringify([...next]));
      } catch {
        // sessionStorage tidak tersedia: keadaan tetap di memori sesi ini.
      }
      return next;
    });
  };
  const beginnerCardRef = React.useRef<HTMLDivElement | null>(null);
  // Batal ringkasan: jaga posisi kartu di layar agar halaman tidak melompat
  // jauh saat ringkasan yang tinggi menyusut kembali jadi satu tombol.
  const handleCancelBeginnerSummary = () => {
    const card = beginnerCardRef.current;
    const topBefore = card?.getBoundingClientRect().top;
    setShowBeginnerSummary(false);
    if (card && topBefore !== undefined) {
      requestAnimationFrame(() => {
        const delta = card.getBoundingClientRect().top - topBefore;
        if (delta !== 0) window.scrollBy({ top: delta, behavior: 'auto' });
      });
    }
  };
  const beginnerPlan = React.useMemo(
    () => buildBeginnerDemoPlan(demoBalance),
    [demoBalance, showBeginnerSummary]
  );
  const runningBots = activeBots.filter((b) => b.running);
  const hasRunningDemoBot = runningBots.some((b) => b.executionMode !== 'exness_bridge');
  const activeBotsUsed = runningBots.length;
  const quotaBotsUsed = totalActiveBotsUsed ?? activeBotsUsed;
  const botLimitReached = quotaBotsUsed >= quota.maxActiveBots;

  const getDirectionLabel = (dir: TradeDirection) =>
    dir === 'REVERSAL'
      ? t(language, 'dirReversal')
      : dir === 'TREND'
        ? t(language, 'dirTrend')
        : t(language, 'dirNeutral');

  // If user is currently creating a new bot, display the Create Bot form
  if (showCreator && (section === 'add' || section === 'setup')) {
    const draftTargetAcc =
      brokerAccounts.find((a) => a.id === draftBrokerAccountId) || brokerProfile;
    const creatorBalance =
      draftExecutionMode === 'exness_bridge'
        ? draftTargetAcc.connected
          ? Number(draftTargetAcc.balance ?? 0)
          : 0
        : demoBalance;
    return (
      <aside className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              {t(language, 'createBotTitle')}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">
              {draftConfig.botType} · {draftConfig.symbol}
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              onClick={() => onSaveToCloud(draftConfig)}
              disabled={savingCloud}
              title={t(language, 'saveConfigCloud')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5" />
              <span>{savingCloud ? '...' : t(language, 'saveConfigCloud')}</span>
            </button>
            <button
              type="button"
              onClick={onCloseCreator}
              title={t(language, 'cancelCreateBtn')}
              aria-label={t(language, 'cancelCreateBtn')}
              className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        <div className="px-4 pt-3.5">
          <ExecutionAccountPicker
            modeOnly={selectedExecutionMode}
            value={draftExecutionMode}
            selectedBrokerAccountId={draftBrokerAccountId}
            onChange={onChangeDraftExecutionMode}
            brokerProfile={brokerProfile}
            brokerAccounts={brokerAccounts}
            realTradeUnlocked={realTradeUnlocked}
            demoBalance={demoBalance}
            onOpenAccountSetup={onOpenAccountSetup}
            language={language}
            label={t(language, 'botExecutionAccountLabel')}
            canAddMoreAccounts={canAddMoreAccounts}
          />
        </div>

        <div className="px-4 pt-3">
          <StrategyLibrary
            planId={planId}
            language={language}
            closedTrades={closedTrades}
            draftConfig={draftConfig}
            onLoadStrategy={onChangeDraft}
            onOpenPlans={onOpenPlans}
          />
        </div>
        <ConfigFields
          config={draftConfig}
          onChange={onChangeDraft}
          language={language}
          candles={candles}
          dailyRealizedPnl={dailyRealizedPnl}
          accountBalance={creatorBalance}
          planId={planId}
          onOpenPlans={onOpenPlans}
          onOpenEaCatalog={onOpenEaCatalog}
          brokerPriceStale={brokerPriceStale}
          brokerCandles={brokerPriceStale !== undefined ? candles : undefined}
          executionMode={draftExecutionMode}
        />

        <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D131F] space-y-2.5">
          <div className="flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
            <span>
              {quota.name} · {t(language, 'activeBotsLabel')}
            </span>
            <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
              {quotaBotsUsed} / {quota.maxActiveBots}
            </span>
          </div>

          {botLimitReached && (
            <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-700 dark:text-amber-300 space-y-2">
              <p className="leading-snug">{t(language, 'limitReachedBots')}</p>
              <button
                type="button"
                onClick={onOpenPlans}
                className="w-full py-1.5 px-2.5 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium transition-colors"
              >
                {t(language, 'upgradeNowBtn')}
              </button>
            </div>
          )}

          <button
            onClick={onLaunchDraftBot}
            disabled={isDisabledCryptoSymbol(draftConfig.symbol)}
            className={`w-full py-2.5 px-4 rounded-lg font-medium text-xs flex items-center justify-center gap-2 transition-colors ${
              botLimitReached
                ? 'bg-slate-300 dark:bg-slate-800 text-slate-700 dark:text-slate-300 hover:bg-slate-400/70 dark:hover:bg-slate-700'
                : 'bg-emerald-600 hover:bg-emerald-500 text-white'
            }`}
          >
            <Play className="w-3.5 h-3.5 fill-current" />
            <span>{t(language, 'startBot')}</span>
          </button>
        </div>
      </aside>
    );
  }

  return (
    <aside className="flex flex-col gap-3">
      {/* Top Action Card: Add Bot Button (+ Quota indicator) */}
      <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
              {section === 'add'
                ? language === 'id' ? 'Tambah Bot' : 'Add Bot'
                : activeBotsUsed === 0 ? t(language, 'noActiveBotTitle') : t(language, 'activeBotsLabel')}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
              {quota.name} ·{' '}
              <span className="font-mono-num font-semibold text-slate-700 dark:text-slate-200">
                {quotaBotsUsed} / {quota.maxActiveBots}
              </span>
            </p>
          </div>

          {section === 'add' && (
          <button
            type="button"
            onClick={onOpenCreator}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{t(language, 'addBotBtn')}</span>
          </button>
          )}
        </div>

        {/* Mode Pemula 1 ketuk: hanya mode Demo */}
        {section === 'add' && selectedExecutionMode === 'demo' && (
        <div
          ref={beginnerCardRef}
          className={`rounded-lg border p-3 space-y-2 ${
            hasRunningDemoBot
              ? 'border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17]'
              : 'border-emerald-500/40 bg-emerald-500/10'
          }`}
        >
          <div className="flex items-start gap-2">
            <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0 mt-0.5" />
            <div className="min-w-0">
              <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                {language === 'id' ? 'Baru pertama kali? Mulai Demo Aman' : 'First time? Start Safe Demo'}
              </div>
              <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug mt-0.5">
                {language === 'id'
                  ? 'Setting paling pelan · uang virtual'
                  : 'Slowest settings · virtual money'}
              </p>
            </div>
          </div>
          {!showBeginnerSummary ? (
            <button
              type="button"
              onClick={() => setShowBeginnerSummary(true)}
              className={`w-full py-2 px-3 rounded-lg text-xs font-medium transition-colors cursor-pointer ${
                hasRunningDemoBot
                  ? 'border border-emerald-500/50 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-500/10'
                  : 'bg-emerald-600 hover:bg-emerald-500 text-white'
              }`}
            >
              {language === 'id' ? 'Mulai Demo Aman' : 'Start Safe Demo'}
            </button>
          ) : (
            <div className="space-y-2">
              <div className="rounded-lg bg-white/80 dark:bg-slate-900/70 border border-slate-200 dark:border-slate-800 p-2.5 text-[11px] leading-relaxed text-slate-700 dark:text-slate-200 space-y-1">
                <div>
                  <strong>{beginnerPlan.symbol}</strong>
                  {' · '}
                  {language === 'id' ? beginnerPlan.reasonId : beginnerPlan.reasonEn}
                </div>
                <div>
                  {language === 'id'
                    ? `Lot ${beginnerPlan.config.orderPerLevelLot}/tingkat · ${beginnerPlan.config.gridLevels} tingkat · jarak ${beginnerPlan.config.gridStepPoints.toLocaleString('id-ID')} poin`
                    : `Lot ${beginnerPlan.config.orderPerLevelLot}/level · ${beginnerPlan.config.gridLevels} levels · step ${beginnerPlan.config.gridStepPoints.toLocaleString('en-US')} points`}
                </div>
                <div>
                  {language === 'id'
                    ? `TP ≈ ${formatUsdInAccountMoney(beginnerPlan.tpMoneyPerOrder)}/order · SL ≈ ${formatUsdInAccountMoney(beginnerPlan.slMoneyPerOrder)}/order`
                    : `TP ≈ ${formatUsdInAccountMoney(beginnerPlan.tpMoneyPerOrder)}/order · SL ≈ ${formatUsdInAccountMoney(beginnerPlan.slMoneyPerOrder)}/order`}
                </div>
                <div>
                  {language === 'id'
                    ? `Rugi maks ≈ ${formatUsdInAccountMoney(beginnerPlan.estimatedMaxLoss)} virtual · SL ekuitas ${beginnerPlan.config.stopLossPercent}% (≈ ${formatUsdInAccountMoney(beginnerPlan.equityStopMoney)})`
                    : `Max loss ≈ ${formatUsdInAccountMoney(beginnerPlan.estimatedMaxLoss)} virtual · equity SL ${beginnerPlan.config.stopLossPercent}% (≈ ${formatUsdInAccountMoney(beginnerPlan.equityStopMoney)})`}
                </div>
                <div className="text-slate-500 dark:text-slate-400">
                  {language === 'id'
                    ? 'Simulasi virtual, bukan janji hasil. Bot jalan di server; bisa dimatikan kapan saja.'
                    : 'Virtual simulation, not a promise. Bot runs on server; stop anytime.'}
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={handleCancelBeginnerSummary}
                  className="py-2 px-3 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  {language === 'id' ? 'Batal' : 'Cancel'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setShowBeginnerSummary(false);
                    onLaunchBeginnerDemo(beginnerPlan.config);
                  }}
                  className="py-2 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-medium transition-colors cursor-pointer inline-flex items-center justify-center gap-1.5"
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  {language === 'id' ? 'Aktifkan Bot Demo' : 'Activate Demo Bot'}
                </button>
              </div>
              <p className="text-[10px] text-slate-500 dark:text-slate-400 leading-snug">
                {language === 'id'
                  ? 'Pengaturan lengkap: tombol Tambah Bot.'
                  : 'Full settings: Add Bot button.'}
              </p>
            </div>
          )}
        </div>
        )}

        {section === 'add' && selectedExecutionMode === 'exness_bridge' && (
          <p className="rounded-lg border border-rose-500/40 bg-rose-500/10 p-3 text-[11px] leading-relaxed font-medium text-rose-700 dark:text-rose-300">
            {brokerProfile.connected && brokerProfile.accountType === 'TRIAL'
              ? language === 'id'
                ? 'Trial lama — UANG VIRTUAL, tidak didukung. Pakai Standard Real atau Demo.'
                : 'Legacy Trial — VIRTUAL MONEY, unsupported. Use Standard Real or Demo.'
              : language === 'id'
                ? 'Mode Real — UANG ASLI. Hanya bot Real tampil di sini. Demo Aman hanya di mode Demo.'
                : 'Real mode — REAL MONEY. Real bots only here. Safe Demo is Demo-mode only.'}
          </p>
        )}

        {section === 'bots' && (
        <ExecutionAccountPicker
          modeOnly={selectedExecutionMode}
          value={selectedExecutionMode}
          selectedBrokerAccountId={brokerProfile.id}
          onChange={onChangeExecutionMode}
          brokerProfile={brokerProfile}
          brokerAccounts={brokerAccounts}
          realTradeUnlocked={realTradeUnlocked}
          demoBalance={demoBalance}
          onOpenAccountSetup={onOpenAccountSetup}
          language={language}
          label={t(language, 'viewingAccountLabel')}
          canAddMoreAccounts={canAddMoreAccounts}
        />
        )}

        {section === 'add' && (
        <StrategyLibrary
          planId={planId}
          language={language}
          closedTrades={closedTrades}
          draftConfig={draftConfig}
          onLoadStrategy={(cfg) => {
            onChangeDraft(cfg);
            onOpenCreator();
          }}
          onOpenPlans={onOpenPlans}
        />
        )}

        {section === 'bots' && activeBotsUsed === 0 && (
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            {language === 'id'
              ? 'Buat Bot GRID atau CUSTOM untuk mulai.'
              : 'Create a GRID or CUSTOM bot to start.'}
            {openPositions.length > 0 &&
              (language === 'id'
                ? ` ${openPositions.length} posisi lama masih terbuka; TP/SL tetap jalan, bisa tutup manual. Level grid di tab posisi hanya proyeksi rencana.`
                : ` ${openPositions.length} old position(s) still open; TP/SL still apply, manual close available. Grid levels in positions tab are a plan projection.`)}
          </p>
        )}

        {botLimitReached && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 p-2.5 text-[11px] text-amber-700 dark:text-amber-300 flex items-center justify-between gap-2">
            <span className="leading-snug">{t(language, 'limitReachedBots')}</span>
            <button
              type="button"
              onClick={onOpenPlans}
              className="px-2.5 py-1 rounded bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-medium whitespace-nowrap shrink-0"
            >
              {t(language, 'upgradeNowBtn')}
            </button>
          </div>
        )}
      </div>

      {/* Active Bot Cards */}
      {section === 'bots' && runningBots.map((bot, idx) => {
        const isExpanded = expandedBotId === bot.id;
        const botMode: ExecutionMode = bot.executionMode === 'exness_bridge' ? 'exness_bridge' : 'demo';
        const botTargetAccount =
          brokerAccounts.find((a) => a.id === bot.brokerAccountId) || brokerProfile;
        const botAccountBalance =
          botMode === 'exness_bridge'
            ? botTargetAccount.connected
              ? Number(botTargetAccount.balance ?? 0)
              : 0
            : demoBalance;
        const botAccountLabel =
          botMode === 'exness_bridge'
            ? botTargetAccount.accountLogin
              ? `Exness ${botTargetAccount.accountType === 'TRIAL' ? 'Trial' : 'Real'} #${maskAccountLogin(botTargetAccount.accountLogin)}${botTargetAccount.connected ? '' : ' (Offline)'}`
              : 'Exness (Disconnected)'
            : t(language, 'accountDemoOption');

        // Atribusi ketat: hanya posisi bot ini. Posisi akun tanpa botId
        // (manual / bot lain / sebelum atribusi tercatat) BUKAN milik bot
        // ini — fallback simbol membuat bot baru mewarisi posisi dan
        // riwayat akun (bukti 21 Des: bot baru langsung 19 perdagangan).
        const botOpenPositions = openPositions.filter(
          (p) => p.mode === botMode && p.botId === bot.id
        );
        const botOpenCount = botOpenPositions.length;
        const openWinCount = botOpenPositions.filter((p) => p.unrealizedPnl > 0).length;
        const openLossCount = botOpenPositions.filter((p) => p.unrealizedPnl < 0).length;
        const floatingBotPnl = botOpenPositions.reduce((s, p) => s + p.unrealizedPnl, 0);

        const botClosedTrades = closedTrades.filter(
          (c) =>
            (c.mode || 'demo') === botMode &&
            c.botId === bot.id &&
            c.closedAt >= (bot.startedAt || 0)
        );
        const closedWinCount = botClosedTrades.filter((c) => c.pnl > 0).length;
        const closedLossCount = botClosedTrades.filter((c) => c.pnl < 0).length;
        const realizedBotPnl = botClosedTrades.reduce((s, c) => s + c.pnl, 0);
        const startOfDayMs = new Date().setHours(0, 0, 0, 0);
        const botDailyRealizedPnl = Number(
          botClosedTrades
            .reduce((s, c) => (c.closedAt >= startOfDayMs ? s + c.pnl : s), 0)
            .toFixed(2)
        );
        const totalBotProfit = Number((realizedBotPnl + floatingBotPnl).toFixed(2));

        // Status bahasa manusia dari state nyata bot ini. Analisa candle
        // dan protection global hanya dipakai bila simbolnya sama dengan
        // simbol yang sedang ditampilkan, supaya kalimatnya tidak salah.
        const botMarketStatus = getMarketSessionStatus(bot.config.symbol);
        const botTargetUsd = resolveDailyTargetUsd(bot.config, botAccountBalance);
        const botHumanStatus = buildBotHumanStatus({
          language,
          context: 'active',
          symbol: bot.config.symbol,
          botType: bot.config.botType,
          openPositions: botOpenPositions,
          closedCount: botClosedTrades.length,
          marketOpen: botMarketStatus.isOpen,
          marketReason: botMarketStatus.reason,
          protectionReasonCode:
            protection.isLocked && bot.config.symbol === draftConfig.symbol
              ? protection.reasonCode
              : null,
          spreadPoints: (() => {
            const m = /spread (\d+) poin/.exec(protection.activeEventTitle || '');
            return m ? Number(m[1]) : undefined;
          })(),
          maxSpreadPoints: bot.config.maxSpreadPoints,
          brokerPriceStale: botMode === 'exness_bridge' ? brokerPriceStale : undefined,
          openOrderLimit:
            bot.config.botType === 'GRID'
              ? { current: botOpenCount, max: maxGridOpenOrders(bot.config) }
              : null,
          dailyTargetHit:
            Boolean(bot.config.dailyTargetEnabled) &&
            botTargetUsd > 0 &&
            botDailyRealizedPnl >= botTargetUsd,
          analysis:
            bot.config.botType === 'GRID' &&
            bot.config.symbol === draftConfig.symbol &&
            resolveBotTimeframe(bot.config) === chartTimeframe &&
            candles.length >= 30
              ? analyzeMarketForEntry(
                  bot.config,
                  candles,
                  candles[candles.length - 1]?.close ??
                    getSymbolMeta(bot.config.symbol).basePrice
                )
              : null,
          anchorAdjusted:
            bot.config.botType === 'GRID' && botOpenPositions.length === 0 && candles.length >= 30
              ? computeProjectedGridLevels(
                  bot.config,
                  candles[candles.length - 1].close,
                  candles,
                  []
                ).anchorAdjusted
              : false,
        });

        if (isExpanded) {
          return (
            <div
              key={bot.id}
              className="flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden"
            >
              <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100">
                    {t(language, 'botDetailsBtn')} #{idx + 1}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {botSerialLabel(bot.id, bot.serial)} · {eaBotTypeLabel(bot.config, language)} · {bot.config.symbol} · {resolveBotTimeframe(bot.config)} ·{' '}
                    {(() => {
                      const expMarket = getMarketSessionStatus(bot.config.symbol);
                      const expNonMarketLock =
                        protection.isLocked && protection.reasonCode !== 'MARKET_CLOSED';
                      return (
                        <span
                          className={`font-medium ${
                            !expMarket.isOpen
                              ? 'text-slate-500 dark:text-slate-400'
                              : expNonMarketLock
                                ? 'text-amber-600 dark:text-amber-400'
                                : 'text-emerald-600 dark:text-emerald-400'
                          }`}
                        >
                          {!expMarket.isOpen
                            ? t(language, 'botStandbyMarketClosed')
                            : expNonMarketLock
                              ? t(language, 'botPaused')
                              : expMarket.reason === 'OPEN_24_7'
                                ? `${t(language, 'botRunning')} · 24/7`
                                : t(language, 'botRunning')}
                        </span>
                      );
                    })()}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    onClick={() => onSaveToCloud(bot.config)}
                    disabled={savingCloud}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-700 dark:text-slate-200 transition-colors whitespace-nowrap"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>{savingCloud ? '...' : t(language, 'saveConfigCloud')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => onExpandBot(null)}
                    title={t(language, 'hideDetailsBtn')}
                    aria-label={t(language, 'hideDetailsBtn')}
                    className="p-1.5 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 dark:text-slate-400 transition-colors"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              <div className="px-4 pt-3.5">
                <ExecutionAccountPicker
                  hideBalances
                  value={botMode}
                  selectedBrokerAccountId={bot.brokerAccountId || brokerProfile.id}
                  onChange={(nextMode, nextAccId) =>
                    onChangeBotExecutionMode(bot.id, nextMode, nextAccId)
                  }
                  brokerProfile={brokerProfile}
                  brokerAccounts={brokerAccounts}
                  realTradeUnlocked={realTradeUnlocked}
                  demoBalance={demoBalance}
                  onOpenAccountSetup={onOpenAccountSetup}
                  language={language}
                  label={t(language, 'botExecutionAccountLabel')}
                  canAddMoreAccounts={canAddMoreAccounts}
                />
              </div>

              <ConfigFields
                config={bot.config}
                onChange={(next) => onUpdateActiveBotConfig(bot.id, next)}
                language={language}
                candles={candles}
                dailyRealizedPnl={botDailyRealizedPnl}
                accountBalance={botAccountBalance}
                statusContext="active"
                statusOpenPositions={botOpenPositions}
                planId={planId}
                onOpenPlans={onOpenPlans}
                onOpenEaCatalog={onOpenEaCatalog}
                brokerPriceStale={botMode === 'exness_bridge' ? brokerPriceStale : undefined}
                brokerCandles={
                  botMode === 'exness_bridge' && bot.config.symbol === draftConfig.symbol
                    ? candles
                    : undefined
                }
                executionMode={botMode}
              />

              <div className="p-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D131F]">
                <button
                  onClick={() => onStopBot(bot.id)}
                  className="w-full py-2.5 px-4 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium text-xs flex items-center justify-center gap-2 transition-colors"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  <span>{t(language, 'stopBot')}</span>
                </button>
              </div>
            </div>
          );
        }

        const detailsOpen = openBotDetailIds.has(bot.id);
        // Build mini cumulative profit curve points for sparkline preview
        const sortedClosed = [...botClosedTrades].sort((a, b) => a.closedAt - b.closedAt);
        const sparkVals: number[] = [0];
        let accPnl = 0;
        for (const tr of sortedClosed) {
          accPnl = Number((accPnl + tr.pnl).toFixed(2));
          sparkVals.push(accPnl);
        }
        if (botOpenCount > 0 || sparkVals.length === 1) {
          sparkVals.push(totalBotProfit);
        }
        const sMin = Math.min(0, ...sparkVals);
        const sMax = Math.max(0, ...sparkVals);
        const sRange = sMax - sMin || 1;
        const sparkPath = sparkVals
          .map((v, i) => {
            const x = sparkVals.length <= 1 ? 100 : (i / (sparkVals.length - 1)) * 200;
            const y = 38 - ((v - sMin) / sRange) * 32;
            return `${i === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
          })
          .join(' ');
        const sparkColor = totalBotProfit >= 0 ? '#9381FF' : '#FB7185';

        const botMarketNow = getMarketSessionStatus(bot.config.symbol);
        const nonMarketLockNow =
          protection.isLocked && protection.reasonCode !== 'MARKET_CLOSED';
        const botTargetHitNow =
          Boolean(bot.config.dailyTargetEnabled) &&
          botTargetUsd > 0 &&
          botDailyRealizedPnl >= botTargetUsd;
        const botDeadlinePassedNow = botDeadlinePassed(bot.config);
        const botStatusLabel = botDeadlinePassedNow
          ? language === 'id' ? '⏰ Lewat deadline — tidak entry baru' : '⏰ Past deadline — no new entries'
          : !botMarketNow.isOpen
          ? t(language, 'botStandbyMarketClosed')
          : botTargetHitNow
            ? t(language, 'botTargetReachedLabel')
            : nonMarketLockNow
              ? t(language, 'botPaused')
              : botMarketNow.reason === 'OPEN_24_7'
                ? `${t(language, 'botRunning')} · 24/7`
                : t(language, 'botRunning');
        const botStatusClass = botDeadlinePassedNow
          ? 'text-rose-500 font-semibold'
          : !botMarketNow.isOpen
          ? 'text-slate-500 dark:text-slate-400'
          : nonMarketLockNow && !botTargetHitNow
            ? 'text-amber-600 dark:text-amber-400'
            : 'text-emerald-600 dark:text-emerald-400';
        const botDisconnected = botMode === 'exness_bridge' && !botTargetAccount.connected;
        const botAlertLabel = botDisconnected
          ? language === 'id'
            ? 'Akun terputus'
            : 'Account disconnected'
          : botMode === 'exness_bridge' && brokerPriceStale
            ? language === 'id'
              ? 'Harga broker basi'
              : 'Broker price stale'
            : null;

        return (
          <div
            key={bot.id}
            className={`flex flex-col rounded-xl border bg-white dark:bg-[#111827] overflow-hidden ${
              botAlertLabel
                ? 'border-rose-500/50'
                : botOpenCount > 0
                  ? 'border-emerald-500/40'
                  : 'border-slate-200 dark:border-slate-800'
            }`}
          >
            {/* Kartu ringkas: info terpenting sekilas, rincian di bawah bila dibuka */}
            <div className="px-3.5 pt-3 pb-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-slate-100 truncate">
                    {resolveDisplayBotName(bot.config, { executionMode: botMode }) || `${t(language, 'activeBotSummary')} #${idx + 1}`}
                  </h2>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                    {botSerialLabel(bot.id, bot.serial)} · {eaBotTypeLabel(bot.config, language)} · {bot.config.symbol} · {resolveBotTimeframe(bot.config)} ·{' '}
                    <span className={`font-medium ${botStatusClass}`}>{botStatusLabel}</span>
                  </p>
                </div>
                <div className="text-right shrink-0">
                  <div
                    className={`font-mono-num font-bold text-sm leading-tight ${
                      totalBotProfit >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-500'
                    }`}
                  >
                    {formatMoney(totalBotProfit, { signed: true })}
                  </div>
                  <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                    {botClosedTrades.length + botOpenCount}{' '}
                    {language === 'id' ? 'perdagangan' : 'trades'} · #{idx + 1}
                  </div>
                </div>
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] font-mono-num">
                <span
                  className={`px-2 py-0.5 rounded-full border ${
                    botMode === 'exness_bridge'
                      ? 'border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {botAccountLabel}
                </span>
                <span
                  className={`px-2 py-0.5 rounded-full border ${
                    botOpenCount > 0
                      ? 'border-emerald-500/50 bg-emerald-500/10 font-semibold text-emerald-700 dark:text-emerald-300'
                      : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {t(language, 'openPositions')}: {botOpenCount}
                  {botOpenCount > 0 &&
                    ` (${formatMoney(floatingBotPnl, { signed: true })})`}
                </span>
                <span className="px-2 py-0.5 rounded-full border border-slate-300 dark:border-slate-700">
                  <span className="text-emerald-600 dark:text-emerald-400 font-semibold">{closedWinCount} Win</span>
                  <span className="text-slate-400 mx-1">·</span>
                  <span className="text-rose-500 font-semibold">{closedLossCount} Loss</span>
                </span>
                {botAlertLabel && (
                  <span className="px-2 py-0.5 rounded-full border border-rose-500/50 bg-rose-500/10 font-semibold text-rose-600 dark:text-rose-400">
                    {botAlertLabel}
                  </span>
                )}
                <span className={`px-2 py-0.5 rounded-full border font-semibold ${
                  !bot.config.activeUntilMs
                    ? 'border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400'
                    : botDeadlinePassedNow
                      ? 'border-rose-500/50 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                      : 'border-amber-500/50 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                }`}>
                  {bot.config.activeUntilMs
                    ? `⏰ ${formatWibDateTime(bot.config.activeUntilMs)} · ${botDeadlinePassedNow ? (language === 'id' ? 'sudah lewat' : 'passed') : formatDeadlineRemaining(botDeadlineRemainingMs(bot.config) || 0, language)}`
                    : language === 'id' ? '⏰ tanpa batas jam' : '⏰ no time limit'}
                </span>
              </div>
            </div>

            {detailsOpen && (
              <>
            {/* Interactive Kinerja Bot Sparkline Card -> Opens Bot Profile Overview */}
            <button
              type="button"
              onClick={() => onOpenBotProfile(bot.id, 'overview')}
              className="mx-4 mt-3.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0B0F17] hover:border-[#9381FF]/60 p-3 text-left transition-colors cursor-pointer group"
            >
              <div className="flex items-center justify-between gap-2 mb-1.5">
                <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200">
                  <TrendingUp className="w-3.5 h-3.5 text-[#9381FF]" />
                  <span>{language === 'id' ? 'Grafik Kinerja Bot' : 'Bot Performance Chart'}</span>
                </div>
                <div className="flex items-center gap-1 text-[11px] font-medium text-[#9381FF]">
                  <span>{language === 'id' ? 'Ikhtisar' : 'Overview'}</span>
                  <ChevronRight className="w-3.5 h-3.5 transition-transform group-hover:translate-x-0.5" />
                </div>
              </div>
              <div className="flex items-end justify-between gap-3">
                <div>
                  <div
                    className={`font-mono-num font-bold text-base ${
                      totalBotProfit >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-500'
                    }`}
                  >
                    {totalBotProfit >= 0
                      ? `${formatMoney(totalBotProfit, { signed: true })}`
                      : `${formatMoney(totalBotProfit, { signed: true })}`}
                  </div>
                  <div className="text-[10px] font-mono-num text-slate-500 dark:text-slate-400">
                    {botClosedTrades.length + botOpenCount}{' '}
                    {language === 'id' ? 'perdagangan' : 'trades'}
                  </div>
                </div>
                <svg viewBox="0 0 200 44" className="w-36 h-11 shrink-0 overflow-visible">
                  <line
                    x1="0"
                    y1="22"
                    x2="200"
                    y2="22"
                    stroke="rgba(148,163,184,0.2)"
                    strokeDasharray="2 3"
                    strokeWidth="1"
                  />
                  <path
                    d={sparkPath}
                    fill="none"
                    stroke={sparkColor}
                    strokeWidth="2"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
            </button>

            <div className="mx-4 mt-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 pl-3 pr-16 py-2.5">
              <div className="text-[10px] font-semibold uppercase tracking-wide text-emerald-700 dark:text-emerald-400">
                {language === 'id' ? 'Bot sedang apa?' : 'What is the bot doing?'}
              </div>
              <p className="text-xs font-medium text-slate-800 dark:text-slate-100 leading-snug mt-0.5">
                {botHumanStatus}
              </p>
              <p className="text-[11px] font-semibold text-amber-700 dark:text-amber-300 leading-snug mt-1.5">
                {(() => {
                  const perOrderLot = bot.config.botType === 'GRID' ? bot.config.orderPerLevelLot : bot.config.baseVolumeLot;
                  // Grid dua sisi: order maksimum 2 x tingkat.
                  const orders = bot.config.botType === 'GRID' ? 2 * bot.config.gridLevels : bot.config.botType === 'SCALPING' ? 1 : bot.config.customRule?.maxPositions ?? 1;
                  const levelLots = bot.config.botType === 'GRID'
                    ? Array.from({ length: bot.config.gridLevels }, () => bot.config.orderPerLevelLot)
                    : [perOrderLot];
                  const maxLot = bot.config.botType === 'GRID'
                    ? 2 * levelLots.reduce((sum, lot) => sum + lot, 0)
                    : perOrderLot * orders;
                  const slPerOrder = pointsToAccountMoney(bot.config.symbol, bot.config.stopLossPoints || 0, perOrderLot);
                  if (bot.config.botType === 'SCALPING') {
                    const preset = scalpingPreset(bot.config.scalpingStrategyId);
                    return language === 'id'
                      ? `Total risiko: maksimal 1 posisi ${perOrderLot} lot. SL ${preset.slAtrMult}×ATR, TP ${preset.tpR}R, sesi ${preset.sessionLabel}.`
                      : `Total risk: maximum 1 position of ${perOrderLot} lot. SL ${preset.slAtrMult}×ATR, TP ${preset.tpR}R, session ${preset.sessionLabel}.`;
                  }
                  return language === 'id'
                    ? `Total risiko: lot terbesar ${Number(maxLot.toFixed(2))} lot (${orders} order x ${perOrderLot} lot)${bot.config.stopLossPoints > 0 ? `, perkiraan kerugian maksimum sekitar ${formatUsdInAccountMoney(slPerOrder * orders)}` : ', batas rugi per order nonaktif'}.`
                    : `Total risk: max ${Number(maxLot.toFixed(2))} lots (${orders} orders x ${perOrderLot} lot)${bot.config.stopLossPoints > 0 ? `, estimated max loss about ${formatUsdInAccountMoney(slPerOrder * orders)}` : ', per-order loss limit off'}.`;
                })()}
              </p>
            </div>

            <div className="p-4 divide-y divide-slate-100 dark:divide-slate-800 text-xs">
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">
                  {t(language, 'tradingOnLabel')}
                </span>
                <span
                  className={`font-medium font-mono-num text-right truncate ${
                    botMode === 'exness_bridge'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-slate-900 dark:text-slate-100'
                  }`}
                >
                  {botAccountLabel}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">
                  {bot.config.botType === 'CUSTOM'
                    ? t(language, 'customRuleSummaryLabel')
                    : bot.config.botType === 'SCALPING'
                      ? 'EA Scalping'
                      : t(language, 'directionLabel')}
                </span>
                <span className="font-medium font-mono-num text-slate-900 dark:text-slate-100 text-right truncate">
                  {bot.config.botType === 'CUSTOM'
                    ? formatCustomRuleSummary(bot.config.customRule || DEFAULT_CUSTOM_RULE)
                    : bot.config.botType === 'SCALPING'
                      ? scalpingConfigSummary(bot.config)
                      : getDirectionLabel(bot.config.direction)}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">
                  {language === 'id' ? 'Timeframe Bot' : 'Bot Timeframe'}
                </span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  {resolveBotTimeframe(bot.config)}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'tradeVolumeLabel')}</span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  {bot.config.botType === 'CUSTOM'
                    ? `${bot.config.baseVolumeLot.toFixed(2)} lot (max ${bot.config.customRule?.maxPositions ?? 1})`
                    : bot.config.botType === 'SCALPING'
                      ? `${bot.config.baseVolumeLot.toFixed(2)} lot (max 1)`
                      : `${bot.config.orderPerLevelLot.toFixed(2)} lot (${bot.config.gridLevels} ${t(language, 'levelsUnit')})`}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">TP / SL</span>
                {bot.config.botType === 'SCALPING' ? (
                  <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100 text-right">
                    TP {scalpingPreset(bot.config.scalpingStrategyId).tpR}R / SL {scalpingPreset(bot.config.scalpingStrategyId).slAtrMult}×ATR
                    <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                      {planId === 'PRO' && bot.config.scannerEnabled !== false
                        ? `AI Scanner Pro aktif (${bot.config.scannerMode || 'FILTER'})`
                        : 'AI Scanner khusus Pro'}
                      {scalpingPreset(bot.config.scalpingStrategyId).disabled ? (
                        <span className="block font-semibold text-rose-500">
                          {language === 'id'
                            ? '⛔ EA dinonaktifkan — tidak entry baru, posisi terbuka tidak ditutup paksa'
                            : '⛔ EA disabled — no new entries, open positions are not force-closed'}
                        </span>
                      ) : null}
                      {normalizeEntryFilter(bot.config.entryFilter) !== 'none' &&
                      isBreakoutStrategyId(bot.config.scalpingStrategyId) ? (
                        <span className="block">
                          {language === 'id' ? 'Filter entry: ' : 'Entry filter: '}
                          {entryFilterLabel(bot.config.entryFilter)}
                        </span>
                      ) : null}
                    </span>
                  </span>
                ) : (
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100 text-right">
                  {formatUsdInAccountMoney(
                    pointsToAccountMoney(
                      bot.config.symbol,
                      bot.config.takeProfitPoints,
                      bot.config.botType === 'GRID'
                        ? bot.config.orderPerLevelLot
                        : bot.config.baseVolumeLot
                    ),
                    { signed: true }
                  )}{' '}
                  /{' '}
                  {bot.config.stopLossPoints > 0
                    ? formatUsdInAccountMoney(
                        -pointsToAccountMoney(
                          bot.config.symbol,
                          bot.config.stopLossPoints,
                          bot.config.botType === 'GRID'
                            ? bot.config.orderPerLevelLot
                            : bot.config.baseVolumeLot
                        ),
                        { signed: true }
                      )
                    : 'OFF'}
                  <span className="block text-[10px] font-normal text-slate-500 dark:text-slate-400">
                    +{bot.config.takeProfitPoints.toLocaleString(getDisplayLocale())} /{' '}
                    {bot.config.stopLossPoints > 0
                      ? `-${bot.config.stopLossPoints.toLocaleString(getDisplayLocale())}`
                      : 'OFF'}{' '}
                    {t(language, 'points')} · +
                    {formatPointsUnitDetail(bot.config.symbol, bot.config.takeProfitPoints)}
                    {bot.config.stopLossPoints > 0 ? ` / -${formatPointsUnitDetail(bot.config.symbol, bot.config.stopLossPoints)}` : ''}
                  </span>
                </span>
                )}
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'openPositions')}</span>
                <span className="font-mono-num font-semibold text-slate-900 dark:text-slate-100">
                  {botOpenCount}
                  {botOpenCount > 0 && (
                    <span className="ml-1.5 text-[11px] font-normal">
                      (<span className="text-emerald-600 dark:text-emerald-400">{openWinCount} sementara plus</span>
                      {' / '}
                      <span className="text-rose-500">{openLossCount} sementara minus</span>)
                    </span>
                  )}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'winLossLabel')}</span>
                <span className="font-mono-num font-semibold text-xs">
                  <span className="text-emerald-600 dark:text-emerald-400">{closedWinCount} Win</span>
                  <span className="text-slate-400 mx-1.5">·</span>
                  <span className="text-rose-500">{closedLossCount} Loss</span>
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">{t(language, 'totalProfitLabel')}</span>
                <span
                  className={`font-mono-num font-semibold ${
                    totalBotProfit >= 0
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-500'
                  }`}
                >
                  {totalBotProfit >= 0 ? `${formatMoney(totalBotProfit, { signed: true })}` : `${formatMoney(totalBotProfit, { signed: true })}`}
                </span>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Target className="w-3 h-3 text-emerald-500" />
                  <span>{t(language, 'botTargetTitle')}</span>
                </span>
                <div className="flex items-center gap-2">
                  {(() => {
                    const botEffectiveUsd = resolveDailyTargetUsd(bot.config, botAccountBalance);
                    const targetLabel =
                      bot.config.dailyTargetUnit === 'PCT'
                        ? `${Number(bot.config.dailyTargetPct ?? 5)}% (${formatMoney(botEffectiveUsd)})`
                        : formatMoney(botEffectiveUsd);
                    return (
                      <span className="font-mono-num text-[11px] text-slate-700 dark:text-slate-200">
                        {bot.config.dailyTargetEnabled
                          ? `${botDailyRealizedPnl >= 0 ? `${formatMoney(botDailyRealizedPnl, { signed: true })}` : `${formatMoney(botDailyRealizedPnl, { signed: true })}`} / ${targetLabel}`
                          : targetLabel}
                      </span>
                    );
                  })()}
                  <button
                    type="button"
                    onClick={() =>
                      onUpdateActiveBotConfig(bot.id, {
                        ...bot.config,
                        dailyTargetEnabled: !Boolean(bot.config.dailyTargetEnabled),
                      })
                    }
                    className={`px-2 py-0.5 rounded text-[10px] font-mono-num font-semibold transition-colors cursor-pointer ${
                      bot.config.dailyTargetEnabled
                        ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                        : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {bot.config.dailyTargetEnabled ? 'ON' : 'OFF'}
                  </button>
                </div>
              </div>
              <div className="py-2 flex items-center justify-between gap-2">
                <span className="text-slate-500 dark:text-slate-400">⏰ {language === 'id' ? 'Batas aktif EA' : 'EA active-until'}</span>
                {bot.config.activeUntilMs ? (
                  <span className={`font-mono-num font-semibold text-right ${botDeadlinePassed(bot.config) ? 'text-rose-500' : 'text-amber-600 dark:text-amber-400'}`}>
                    {formatWibDateTime(bot.config.activeUntilMs)}
                    <span className="block text-[10px] font-normal">
                      {botDeadlinePassed(bot.config)
                        ? language === 'id' ? 'sudah lewat — tidak entry baru' : 'passed — no new entries'
                        : formatDeadlineRemaining(botDeadlineRemainingMs(bot.config) || 0, language)}
                      {bot.config.closeOnDeadline
                        ? language === 'id' ? ' · tutup posisi saat deadline' : ' · close positions at deadline'
                        : language === 'id' ? ' · posisi dibiarkan' : ' · positions left open'}
                    </span>
                  </span>
                ) : (
                  <span className="font-mono-num text-slate-500 dark:text-slate-400">
                    {language === 'id' ? 'tanpa batas jam' : 'no time limit'}
                  </span>
                )}
              </div>
              {bot.config.botType === 'GRID' &&
                bot.config.symbol === draftConfig.symbol &&
                resolveBotTimeframe(bot.config) === chartTimeframe &&
                candles.length >= 30 &&
                (() => {
                  const botMarket = getMarketSessionStatus(bot.config.symbol);
                  if (!botMarket.isOpen) {
                    const reopen = formatTimeUntilOpen(
                      botMarket.nextOpenAtMs,
                      Date.now(),
                      language
                    );
                    return (
                      <div className="pt-2.5 space-y-1">
                        <div className="flex items-center justify-between text-[11px]">
                          <span className="text-slate-500 dark:text-slate-400">
                            {t(language, 'botAnalysisTitle')}
                          </span>
                          <span className="font-mono-num font-semibold text-slate-500 dark:text-slate-400">
                            {t(language, 'marketClosedShort')}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                          {language === 'id' ? botMarket.labelId : botMarket.labelEn}
                          {reopen ? ` · ${reopen}` : ''}
                        </p>
                      </div>
                    );
                  }
                  const a = analyzeMarketForEntry(
                    bot.config,
                    candles,
                    candles[candles.length - 1]?.close ?? getSymbolMeta(bot.config.symbol).basePrice
                  );
                  return (
                    <div className="pt-2.5 space-y-1">
                      <div className="flex items-center justify-between text-[11px]">
                        <span className="text-slate-500 dark:text-slate-400">
                          {t(language, 'botAnalysisTitle')}
                        </span>
                        <span
                          className={`font-mono-num font-semibold ${
                            a.signal === 'BUY'
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : a.signal === 'SELL'
                                ? 'text-rose-500'
                                : 'text-amber-600 dark:text-amber-400'
                          }`}
                        >
                          {a.signal ? `${a.signal} · skor sinyal ${a.score}/100` : `RSI ${a.rsi.toFixed(1)} · skor sinyal ${a.score} dari syarat ${a.minRequiredScore}`}
                        </span>
                      </div>
                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                        {language === 'id' ? a.reasonId : a.reasonEn}
                      </p>
                    </div>
                  );
                })()}
            </div>

              </>
            )}

            <div className={`px-3.5 py-2.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#0D131F] grid ${detailsOpen ? 'grid-cols-3' : 'grid-cols-2'} gap-2`}>
              <button
                type="button"
                onClick={() => toggleBotDetails(bot.id)}
                aria-expanded={detailsOpen}
                className="py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <ChevronDown
                  className={`w-3.5 h-3.5 transition-transform ${detailsOpen ? 'rotate-180' : ''}`}
                />
                <span>
                  {detailsOpen
                    ? t(language, 'hideDetailsBtn')
                    : language === 'id'
                      ? 'Rincian'
                      : 'Details'}
                </span>
              </button>
              {detailsOpen && (
                <button
                  type="button"
                  onClick={() => onOpenBotProfile(bot.id, 'details')}
                  className="py-2 px-3 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                  <span>{t(language, 'botDetailsBtn')}</span>
                </button>
              )}

              <button
                onClick={() => onStopBot(bot.id)}
                className="py-2 px-3 rounded-lg bg-amber-600 hover:bg-amber-500 text-white font-medium text-xs flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
              >
                <Square className="w-3.5 h-3.5 fill-current" />
                <span>{t(language, 'stopBot')}</span>
              </button>
            </div>
          </div>
        );
      })}

      {/* Global Emergency Kill-Switch if any open positions exist */}
      {section === 'bots' && openPositions.length > 0 && (
        <button
          onClick={onKillSwitch}
          className="w-full py-2.5 px-3 rounded-xl border border-rose-500/40 bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-medium flex items-center justify-center gap-1.5 transition-colors"
        >
          <OctagonX className="w-3.5 h-3.5" />
          <span>{t(language, 'killSwitch')}</span>
        </button>
      )}
    </aside>
  );
};
