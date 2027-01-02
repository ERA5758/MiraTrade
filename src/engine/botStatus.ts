import type {
  BotType,
  Language,
  ProtectionStatus,
  SymbolCode,
} from '../types/trading';
import type { MarketSessionReason } from '../utils/marketHours';
import { formatMoney } from '../utils/money';

/**
 * Kalimat status bot bahasa manusia untuk pemula.
 *
 * Diturunkan hanya dari state yang benar-benar tersedia di client:
 * bot jalan/tidak, posisi terbuka, sesi pasar, pengaman (protection),
 * target harian, dan hasil analisa entry. Bila state tertentu tidak
 * tersedia, kalimatnya dibuat aman dan tetap benar — tidak mengarang
 * arah atau keadaan yang tidak diketahui.
 */
export interface BotHumanStatusInput {
  language: Language;
  /** 'active' = bot sedang jalan; 'draft' = panel pengaturan bot baru. */
  context: 'active' | 'draft';
  symbol: SymbolCode;
  botType: BotType;
  openPositions: Array<{ side: 'BUY' | 'SELL'; unrealizedPnl: number }>;
  /** Order bot ini yang sudah tertutup; >0 berarti bukan "order pertama". */
  closedCount?: number;
  marketOpen: boolean;
  marketReason?: MarketSessionReason;
  /**
   * Alasan pengaman yang sedang mengunci bot ini. Hanya isi bila
   * protection memang berlaku untuk bot/simbol ini.
   */
  protectionReasonCode?: ProtectionStatus['reasonCode'] | null;
  spreadPoints?: number;
  maxSpreadPoints?: number;
  dailyTargetHit?: boolean;
  /** Anchor grid digeser mendekati harga berjalan karena terlalu jauh. */
  anchorAdjusted?: boolean;
  /** Harga broker MT5 belum segar: bot Real menahan order baru. */
  brokerPriceStale?: boolean;
  /** Batas order terbuka bot tercapai: order baru ditahan. */
  openOrderLimit?: { current: number; max: number } | null;
  analysis?: {
    signal: 'BUY' | 'SELL' | null;
    regime: 'UPTREND' | 'DOWNTREND' | 'RANGING' | 'HIGH_VOLATILITY';
  } | null;
}

function money(value: number): string {
  return formatMoney(value, { signed: true });
}

function positionsSentence(input: BotHumanStatusInput): string {
  const { language, openPositions } = input;
  const count = openPositions.length;
  if (count === 0) {
    return language === 'id' ? 'Belum ada order terbuka.' : 'No open orders yet.';
  }
  const buys = openPositions.filter((p) => p.side === 'BUY').length;
  const sells = count - buys;
  const floating = openPositions.reduce((sum, p) => sum + p.unrealizedPnl, 0);
  const floatingText =
    language === 'id'
      ? `Sementara hasilnya ${money(floating)} (belum final).`
      : `Floating result so far ${money(floating)} (not final yet).`;

  if (buys > 0 && sells === 0) {
    return language === 'id'
      ? `${count} order beli terbuka, bot menunggu harga naik ke target. ${floatingText}`
      : `${count} buy order${count > 1 ? 's' : ''} open, the bot is waiting for price to rise to the target. ${floatingText}`;
  }
  if (sells > 0 && buys === 0) {
    return language === 'id'
      ? `${count} order jual terbuka, bot menunggu harga turun ke target. ${floatingText}`
      : `${count} sell order${count > 1 ? 's' : ''} open, the bot is waiting for price to fall to the target. ${floatingText}`;
  }
  return language === 'id'
    ? `${count} order terbuka (${buys} beli, ${sells} jual), bot memantau target dan batas rugi tiap order. ${floatingText}`
    : `${count} orders open (${buys} buy, ${sells} sell), the bot is watching each order's target and loss limit. ${floatingText}`;
}

function protectionSentence(
  code: ProtectionStatus['reasonCode'],
  language: Language,
  spreadPoints?: number,
  maxSpreadPoints?: number
): string | null {
  switch (code) {
    case 'HIGH_IMPACT_NEWS':
    case 'MEDIUM_IMPACT_NEWS':
      return language === 'id'
        ? 'Bot jeda membuka order baru karena ada berita penting yang bisa membuat harga melonjak.'
        : 'The bot is pausing new orders because important news could make price jump.';
    case 'NO_TRADING_WINDOW':
      return language === 'id'
        ? 'Bot jeda membuka order baru pada jam yang dianggap berisiko.'
        : 'The bot is pausing new orders during a risky time window.';
    case 'SPREAD_SPIKE':
      return language === 'id'
        ? `Bot jeda membuka order baru karena spread ${Math.round(spreadPoints ?? 0)} poin melewati batas ${maxSpreadPoints ?? 0} poin.`
        : `The bot is pausing new orders because the spread of ${Math.round(spreadPoints ?? 0)} points exceeds the ${maxSpreadPoints ?? 0}-point limit.`;
    case 'DAILY_DRAWDOWN_LIMIT':
      return language === 'id'
        ? 'Bot berhenti membuka order baru hari ini karena batas rugi harian tercapai.'
        : 'The bot stopped opening new orders today because the daily loss limit was reached.';
    case 'DAILY_PROFIT_TARGET':
      return language === 'id'
        ? 'Target hasil hari ini tercapai, bot berhenti membuka order baru.'
        : "Today's profit target is reached, so the bot stopped opening new orders.";
    case 'EQUITY_STOP':
      return language === 'id'
        ? 'Pengaman ekuitas aktif, bot berhenti membuka order baru.'
        : 'The equity guard is active, so the bot stopped opening new orders.';
    default:
      return null;
  }
}

export function buildBotHumanStatus(input: BotHumanStatusInput): string {
  const { language, context, symbol, marketOpen, marketReason } = input;
  const hasPositions = input.openPositions.length > 0;

  // 1) Pasar tutup: keadaan paling menentukan, order lama tetap terbuka.
  if (!marketOpen) {
    const closed =
      marketReason === 'BROKER_DISABLED'
        ? language === 'id'
          ? `Pair ${symbol} dinonaktifkan broker Exness, hanya BTC/ETH yang bisa. Bot dijeda dan tidak membuka order baru; hapus bot ini atau buat bot BTC/ETH.`
          : `${symbol} is disabled by the Exness broker; only BTC/ETH are available. The bot is paused and will not open new orders; delete this bot or create a BTC/ETH bot.`
        : marketReason === 'WEEKEND'
        ? language === 'id'
          ? `Pasar ${symbol} tutup akhir pekan, bot lanjut otomatis saat pasar buka.`
          : `The ${symbol} market is closed for the weekend; the bot resumes automatically when it opens.`
        : marketReason === 'DAILY_BREAK'
          ? language === 'id'
            ? `Pasar ${symbol} sedang istirahat harian, bot lanjut otomatis saat pasar buka lagi.`
            : `The ${symbol} market is on its daily break; the bot resumes automatically when it reopens.`
          : language === 'id'
            ? `Pasar ${symbol} sedang tutup, bot lanjut otomatis saat pasar buka.`
            : `The ${symbol} market is closed; the bot resumes automatically when it opens.`;
    return `${closed} ${positionsSentence(input)}`;
  }

  // 1b) Harga broker belum segar: order baru ditahan, bukan dari harga basi.
  if (input.brokerPriceStale) {
    const stale =
      language === 'id'
        ? 'Harga broker MT5 belum segar, jadi bot menahan order baru sampai harga broker tampil lagi.'
        : 'The MT5 broker price is not fresh yet, so the bot is holding new orders until it returns.';
    return `${stale} ${positionsSentence(input)}`;
  }

  // 2) Pengaman / target harian mengunci order baru.
  const guard = input.protectionReasonCode
    ? protectionSentence(input.protectionReasonCode, language, input.spreadPoints, input.maxSpreadPoints)
    : null;
  if (guard) {
    return `${guard} ${positionsSentence(input)}`;
  }
  if (input.dailyTargetHit) {
    const target =
      language === 'id'
        ? 'Target hasil hari ini tercapai, bot berhenti membuka order baru.'
        : "Today's profit target is reached, so the bot stopped opening new orders.";
    return `${target} ${positionsSentence(input)}`;
  }

  // 2b) Batas order terbuka bot tercapai (2 sisi x tingkat grid):
  // order baru ditahan sampai ada yang tertutup, supaya eksposur
  // tidak melebihi ringkasan risiko kartu bot.
  if (
    input.openOrderLimit &&
    input.openOrderLimit.max > 0 &&
    input.openOrderLimit.current >= input.openOrderLimit.max
  ) {
    const limit =
      language === 'id'
        ? `Batas order bot tercapai (${input.openOrderLimit.current} dari maksimum ${input.openOrderLimit.max} order), jadi bot menahan order baru sampai ada order yang tertutup.`
        : `The bot order limit is reached (${input.openOrderLimit.current} of max ${input.openOrderLimit.max} orders), so the bot holds new orders until one closes.`;
    return `${limit} ${positionsSentence(input)}`;
  }

  // 3) Ada order terbuka: itu yang sedang dikerjakan bot.
  if (hasPositions) {
    return positionsSentence(input);
  }

  // 4) Belum ada order: jelaskan apa yang ditunggu.
  const anchorNote = input.anchorAdjusted
    ? language === 'id'
      ? ' Titik awal grid terkunci dan levelnya diam; bot menunggu harga menyentuh level terdekat atau sinyal entry terkonfirmasi.'
      : ' The grid anchor is locked and its levels stay put; the bot waits for price to touch the nearest level or for a confirmed entry signal.'
    : '';
  const analysis = input.analysis;
  if (analysis?.regime === 'HIGH_VOLATILITY' && !analysis.signal) {
    return language === 'id'
      ? 'Harga sedang bergerak terlalu liar, jadi bot menunggu pasar lebih tenang. Belum ada order terbuka.' + anchorNote
      : 'Price is moving too wildly, so the bot is waiting for a calmer market. No open orders yet.' + anchorNote;
  }
  if (analysis?.signal === 'BUY') {
    return context === 'draft'
      ? language === 'id'
        ? 'Kondisi beli sedang terpenuhi. Kalau bot dinyalakan, ia bersiap membuka order pertama.' + anchorNote
        : 'Buy conditions are met. If you start the bot, it will prepare to open the first order.' + anchorNote
      : language === 'id'
        ? (input.closedCount ?? 0) > 0 ? 'Sinyal beli muncul. Bot bersiap membuka order berikutnya. Belum ada order terbuka.' : 'Sinyal beli muncul. Bot bersiap membuka order pertama. Belum ada order terbuka.' + anchorNote
        : 'A buy signal appeared. The bot is preparing to open the first order. No open orders yet.' + anchorNote;
  }
  if (analysis?.signal === 'SELL') {
    return context === 'draft'
      ? language === 'id'
        ? 'Kondisi jual sedang terpenuhi. Kalau bot dinyalakan, ia bersiap membuka order pertama.' + anchorNote
        : 'Sell conditions are met. If you start the bot, it will prepare to open the first order.' + anchorNote
      : language === 'id'
        ? (input.closedCount ?? 0) > 0 ? 'Sinyal jual muncul. Bot bersiap membuka order berikutnya. Belum ada order terbuka.' : 'Sinyal jual muncul. Bot bersiap membuka order pertama. Belum ada order terbuka.' + anchorNote
        : 'A sell signal appeared. The bot is preparing to open the first order. No open orders yet.' + anchorNote;
  }
  if (input.botType === 'SCALPING') {
    return language === 'id'
      ? 'EA scalping aktif memantau candle tertutup, sesi pasar, spread, dan guardrail risiko. Belum ada order terbuka.'
      : 'The scalping EA is watching closed candles, market session, spread, and risk guardrails. No open orders yet.';
  }
  if (input.botType === 'CUSTOM') {
    return context === 'draft'
      ? language === 'id'
        ? 'Bot akan memantau sinyal indikator Anda dan menunggu momen masuk sebelum membuka order.' + anchorNote
        : 'The bot will watch your indicator signal and wait for an entry moment before opening an order.' + anchorNote
      : language === 'id'
        ? 'Bot aktif memantau sinyal indikator Anda dan menunggu momen masuk. Belum ada order terbuka.' + anchorNote
        : 'The bot is watching your indicator signal and waiting for an entry moment. No open orders yet.' + anchorNote;
  }
  return context === 'draft'
    ? language === 'id'
      ? 'Bot akan memantau harga dan menunggu momen yang lebih aman sebelum membuka order pertama.' + anchorNote
      : 'The bot will watch the price and wait for a safer moment before opening the first order.' + anchorNote
    : language === 'id'
      ? (input.closedCount ?? 0) > 0 ? `Bot aktif memantau harga dan menunggu momen berikutnya. Sudah ${input.closedCount} order tertutup; belum ada order terbuka.` : 'Bot aktif memantau harga dan menunggu momen yang tepat untuk order pertama. Belum ada order terbuka.' + anchorNote
      : 'The bot is watching the price and waiting for the right moment for the first order. No open orders yet.' + anchorNote;
}
