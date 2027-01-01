/**
 * Feed read-only akun DEMO MiraTrade untuk MiraLive AI (LIVE TikTok edukasi).
 *
 * Kontrak:
 *   GET /api/live-feed?symbol=BTCUSD
 *   header X-MiraLive-Token dibandingkan konstan-waktu (hash) dengan
 *   env MIRALIVE_FEED_TOKEN. Env token/UID kosong = 503 nonaktif aman;
 *   token salah/hilang = 401.
 *   Akun sumber hanya dari env MIRALIVE_DEMO_UID (satu UID demo khusus
 *   LIVE) — tidak ada parameter UID dari klien, tidak ada mutasi.
 *
 * Respons tersanitasi: harga + candle M5 dari builder server yang sama
 * dengan aplikasi, plus saldo/equity/posisi demo/riwayat/bot dari demo
 * engine. Field identitas dan broker (uid, accountLogin,
 * brokerAccountId, brokerPositionId, waBotContext, config bot mentah)
 * TIDAK PERNAH ikut keluar; posisi/bot mode non-demo disaring habis.
 * Token hanya dipegang backend/proxy MiraLive, jangan di JS publik.
 *
 * Sumber data (env MIRALIVE_SOURCE):
 *   demo_engine (default) — demo engine MiraTrade, akun MIRALIVE_DEMO_UID.
 *   exness_demo — akun DEMO MT5 Exness asli superadmin via TickerAll
 *   (kredensial env MIRALIVE_EXNESS_LOGIN/PASSWORD/SERVER, hanya server
 *   demo; chart/posisi/saldo persis MT5).
 *   exness_real — akun REAL IDR superadmin yang sudah terhubung di
 *   MiraTrade (sesi admin tersimpan server, bukan input publik; keputusan
 *   pengguna 31 Des 2026). Hanya akun itu, bukan akun real pengguna lain.
 *   Akun real tidak terhubung = 503 jujur, tidak kembali diam-diam ke demo.
 */

import { createHash, timingSafeEqual } from 'node:crypto';
import type { DemoUserState } from './demoEngine.ts';

export type LiveFeedAuthResult = 'disabled' | 'unauthorized' | 'ok';

/**
 * Periksa token header terhadap env secara konstan-waktu. Kedua nilai
 * di-hash SHA-256 dulu supaya panjang token tidak bocor lewat perbedaan
 * panjang buffer pada timingSafeEqual (pola checkSuperappsSecret).
 */
export function checkLiveFeedToken(
  given: string | null | undefined,
  expected: string | null | undefined,
): LiveFeedAuthResult {
  const token = typeof expected === 'string' ? expected : '';
  if (!token) return 'disabled';
  const givenHash = createHash('sha256').update(String(given ?? ''), 'utf8').digest();
  const expectedHash = createHash('sha256').update(token, 'utf8').digest();
  return timingSafeEqual(givenHash, expectedHash) ? 'ok' : 'unauthorized';
}

/**
 * Whitelist simbol = katalog server (SYMBOL_BASE). Alias gaya MT5 untuk
 * kripto katalog diterima: BTCUSD -> BTCUSDT, ETHUSD -> ETHUSDT, dst.
 * Mengembalikan simbol internal katalog, atau null bila tidak didukung.
 */
export function resolveLiveFeedSymbol(
  raw: string | null | undefined,
  catalog: readonly string[],
): string | null {
  const sym = String(raw || 'BTCUSD')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '');
  if (!sym) return null;
  if (catalog.includes(sym)) return sym;
  if (sym.endsWith('USD') && catalog.includes(`${sym}T`)) return `${sym}T`;
  return null;
}

/** Nama tampil simbol: BTCUSDT (katalog) -> BTCUSD (gaya MT5/LIVE). */
export function liveFeedDisplaySymbol(symbol: string): string {
  return symbol.endsWith('USDT') ? symbol.slice(0, -1) : symbol;
}

const LIVE_FEED_ORIGINS = new Set(['https://miralive-ai.pages.dev']);

/** Origin CORS yang diizinkan: MiraLive produksi + localhost untuk dev. */
export function liveFeedCorsOrigin(origin: string | null | undefined): string | null {
  if (!origin) return null;
  if (LIVE_FEED_ORIGINS.has(origin)) return origin;
  if (/^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?$/.test(origin)) return origin;
  return null;
}

function num(value: unknown): number {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) ? n : 0;
}

function numOrNull(value: unknown): number | null {
  const n = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(n) && n !== 0 ? n : null;
}

export interface LiveFeedQuoteLike {
  bid: number;
  ask: number;
  mid: number;
  change24hPct: number;
  source: string;
  timestamp: number;
}

export interface LiveFeedCandleLike {
  time: number;
  open: number;
  high: number;
  low: number;
  close: number;
}

/**
 * Sanitisi state demo engine menjadi bagian `demo` respons live-feed.
 * Hanya field aman yang disalin satu per satu (bukan spread), jadi field
 * sensitif baru di state tidak akan ikut bocor. State null (UID demo
 * khusus LIVE belum pernah membuka aplikasi) = demo kosong saldo 0.
 */
export function sanitizeLiveFeedDemo(state: DemoUserState | null) {
  const bots = (state?.bots || []).filter(
    (bot) => !bot.executionMode || bot.executionMode === 'demo',
  );
  const botNameById = new Map<string, string>();
  for (const bot of bots) {
    const name = bot.config?.strategyName || bot.config?.name || 'EA MiraTrade';
    botNameById.set(bot.id, String(name));
    if (bot.config?.id) botNameById.set(bot.config.id, String(name));
  }
  const botName = (botId: string | undefined) =>
    (botId && botNameById.get(botId)) || 'EA MiraTrade';

  const positions = (state?.openPositions || [])
    .filter((pos) => pos.mode === 'demo')
    .map((pos) => ({
      symbol: liveFeedDisplaySymbol(String(pos.symbol)),
      side: pos.side === 'SELL' ? 'SELL' : 'BUY',
      lot: num(pos.lot),
      entryPrice: num(pos.entryPrice),
      currentPrice: num(pos.currentPrice),
      takeProfit: numOrNull(pos.takeProfit),
      stopLoss: numOrNull(pos.stopLoss),
      unrealizedPnl: num(pos.unrealizedPnl),
      openedAt: num(pos.openedAt),
      bot: botName(pos.botId),
    }));

  const closedDemo = (state?.closedTrades || []).filter(
    (trade) => (!trade.mode || trade.mode === 'demo') && trade.source !== 'broker',
  );
  const closedTrades = [...closedDemo]
    .sort((a, b) => num(b.closedAt) - num(a.closedAt))
    .slice(0, 10)
    .map((trade) => ({
      symbol: liveFeedDisplaySymbol(String(trade.symbol)),
      side: trade.side === 'SELL' ? 'SELL' : 'BUY',
      lot: num(trade.lot),
      entryPrice: num(trade.entryPrice),
      exitPrice: num(trade.exitPrice),
      pnl: num(trade.pnl),
      openedAt: num(trade.openedAt),
      closedAt: num(trade.closedAt),
      reason: String(trade.reason || 'UNKNOWN'),
      bot: botName(trade.botId),
    }));

  const floatingPnl = positions.reduce((sum, pos) => sum + pos.unrealizedPnl, 0);
  const balance = num(state?.balance);
  const session = {
    wins: closedDemo.filter((trade) => num(trade.pnl) > 0).length,
    losses: closedDemo.filter((trade) => num(trade.pnl) < 0).length,
    pnl: closedDemo.reduce((sum, trade) => sum + num(trade.pnl), 0),
  };

  return {
    balance,
    equity: balance + floatingPnl,
    floatingPnl,
    positions,
    closedTrades,
    bots: bots.map((bot) => ({
      name: botName(bot.id),
      running: Boolean(bot.running),
    })),
    session,
  };
}

/** Rakit payload respons live-feed lengkap dari quote/candle/state demo. */
export function buildLiveFeedPayload(args: {
  symbol: string;
  quote: LiveFeedQuoteLike | null;
  candles: LiveFeedCandleLike[];
  state: DemoUserState | null;
  serverTime: number;
  /** Bagian akun siap pakai (sumber exness_demo/exness_real). */
  demo?: ReturnType<typeof sanitizeExnessAccount>;
  /** Label sumber feed: demo_engine | exness_demo | exness_real. */
  feedSource?: LiveFeedSource;
}) {
  return {
    ok: true,
    serverTime: args.serverTime,
    symbol: liveFeedDisplaySymbol(args.symbol),
    quote: args.quote
      ? {
          bid: num(args.quote.bid),
          ask: num(args.quote.ask),
          mid: num(args.quote.mid),
          change24hPct: num(args.quote.change24hPct),
          source: String(args.quote.source || ''),
          timestamp: num(args.quote.timestamp),
        }
      : null,
    candles: (args.candles || []).map((candle) => ({
      time: num(candle.time),
      open: num(candle.open),
      high: num(candle.high),
      low: num(candle.low),
      close: num(candle.close),
    })),
    // Metadata chart agar show bisa menampilkan sumber + umur data
    // apa adanya (stale terlihat, tidak diam-diam dianggap live).
    // Candle time = epoch detik awal candle M5 (konvensi builder server
    // dan adapter TickerAll); candle terakhir adalah candle berjalan.
    chart: (() => {
      const rows = args.candles || [];
      const last = rows.length ? rows[rows.length - 1] : null;
      const lastTimeSec = last ? num(last.time) : 0;
      const serverSec = Math.floor(num(args.serverTime) / 1000);
      return {
        timeframe: 'M5',
        source:
          args.feedSource === 'exness_real'
            ? 'tickerall_exness_real_mt5'
            : args.feedSource === 'exness_demo'
              ? 'tickerall_exness_demo_mt5'
              : 'demo_engine',
        count: rows.length,
        lastCandleTime: lastTimeSec || null,
        // Umur sejak awal candle terakhir; candle M5 sehat < 300 dtk
        // + jeda feed. Negatif (jam broker di depan) dijepit ke 0.
        lastCandleAgeSec: lastTimeSec
          ? Math.max(0, serverSec - lastTimeSec)
          : null,
      };
    })(),
    // Identitas jenis akun jujur di level atas + objek account; field
    // `demo` dipertahankan sebagai alias kompatibilitas show lama.
    isDemo: args.feedSource !== 'exness_real',
    accountType: args.feedSource === 'exness_real' ? 'real' : 'demo',
    currency:
      args.demo?.currency || (args.feedSource === 'exness_real' ? 'IDR' : 'USD'),
    account: args.demo || sanitizeLiveFeedDemo(args.state),
    demo: args.demo || sanitizeLiveFeedDemo(args.state),
    source: args.feedSource || 'demo_engine',
  };
}

// ---------------------------------------------------------------------------
// Sumber exness_demo: akun DEMO MT5 Exness superadmin via TickerAll.
// ---------------------------------------------------------------------------

export type LiveFeedSource = 'demo_engine' | 'exness_demo' | 'exness_real';

export interface LiveFeedSourceConfig {
  source: LiveFeedSource | null;
  /** true bila env sumber terpilih lengkap dan aman dipakai. */
  configured: boolean;
  /** Alasan tidak terkonfigurasi (tanpa nilai kredensial). */
  reason: string;
}

/**
 * Nama server MT5 demo wajib mengandung "Demo" atau "Trial"
 * (case-insensitive) — server demo Exness lazim bernama pola
 * Exness-MT5TrialXX. Nama mengandung "Real" selalu ditolak.
 * Ini pagar pertama anti akun real; pagar kedua (utama) verifikasi
 * isDemo === true dari broker di server.ts sebelum sesi LIVE diterima.
 */
export function isDemoServerName(serverName: string | null | undefined): boolean {
  const name = String(serverName || '');
  if (/real/i.test(name)) return false;
  return /(demo|trial)/i.test(name);
}

/**
 * Tentukan sumber feed dari env. Default demo_engine (perilaku lama).
 * Mode exness_demo hanya terkonfigurasi bila login/password/server
 * lengkap DAN nama server demo; selain itu configured=false dan rute
 * menjawab 503 — tidak pernah jatuh diam-diam ke sumber lain.
 */
export function resolveLiveFeedSource(env: {
  MIRALIVE_SOURCE?: string;
  MIRALIVE_DEMO_UID?: string;
  MIRALIVE_EXNESS_LOGIN?: string;
  MIRALIVE_EXNESS_PASSWORD?: string;
  MIRALIVE_EXNESS_SERVER?: string;
}): LiveFeedSourceConfig {
  const raw = String(env.MIRALIVE_SOURCE || '').trim().toLowerCase();
  if (!raw || raw === 'demo_engine') {
    return String(env.MIRALIVE_DEMO_UID || '').trim()
      ? { source: 'demo_engine', configured: true, reason: '' }
      : { source: 'demo_engine', configured: false, reason: 'MIRALIVE_DEMO_UID kosong' };
  }
  if (raw === 'exness_real') {
    // Sumber akun dari sesi admin tersimpan server; tidak ada kredensial
    // env dan tidak ada parameter akun dari klien.
    return { source: 'exness_real', configured: true, reason: '' };
  }
  if (raw !== 'exness_demo') {
    return { source: null, configured: false, reason: 'MIRALIVE_SOURCE tidak dikenal' };
  }
  const login = String(env.MIRALIVE_EXNESS_LOGIN || '').trim();
  const password = String(env.MIRALIVE_EXNESS_PASSWORD || '');
  const server = String(env.MIRALIVE_EXNESS_SERVER || '').trim();
  if (!login || !password || !server) {
    return {
      source: 'exness_demo',
      configured: false,
      reason: 'env akun demo Exness belum lengkap',
    };
  }
  if (!isDemoServerName(server)) {
    return {
      source: 'exness_demo',
      configured: false,
      reason: 'nama server bukan server demo',
    };
  }
  return { source: 'exness_demo', configured: true, reason: '' };
}

/**
 * Simbol broker -> nama tampil LIVE: sufiks akun Exness (m/c/z) dan
 * USDT dinormalisasi ke USD, jadi BTCUSDTm/BTCUSDm/BTCUSDT semua tampil
 * BTCUSD (sama dengan label chart), XAUUSDm tampil XAUUSD.
 */
export function brokerDisplaySymbol(symbol: string): string {
  return String(symbol || '')
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .replace(/(M|C|Z)$/, '')
    .replace(/USDT$/, 'USD');
}

export interface ExnessDemoAccountLike {
  balance: number;
  equity: number;
  margin?: number;
  freeMargin?: number;
  currency?: string;
  online: boolean;
}

export interface ExnessDemoPositionLike {
  symbol: string;
  type: string;
  volume: number;
  openPrice: number;
  currentPrice: number;
  takeProfit: number;
  stopLoss: number;
  unrealizedProfit: number;
  time: string;
  comment?: string;
}

export interface ExnessDemoDealLike {
  type: string;
  entryType: string;
  symbol: string;
  volume: number;
  price: number;
  profit: number;
  commission: number;
  swap: number;
  time: string;
  comment?: string;
}

/**
 * Nama EA strip 13 EA aktif show MiraLive (katalog aktif 31 Des 2026:
 * Ichimoku Kumo Scalp dinonaktifkan, Mira Range Rejection Sideways
 * masuk). Urutan mengikuti preset aktif aplikasi.
 *
 * Serial bot (BOT-014, BOT-015, ...) adalah nomor INSTANCE bot dari
 * counter lokal pengguna, BUKAN nomor preset: BOT-015 bisa EA apa pun
 * (kasus 1 Jan 2027 BOT-015 = Range Rejection, BOT-014 = VWAP).
 * Pemetaan serial -> EA hanya dari konteks bot yang didaftarkan klien
 * ke server (waBotContexts), tidak pernah ditebak dari nomor serial.
 */
export const LIVE_FEED_EA_NAMES = [
  'EMA Pullback',
  'Supertrend',
  'Bollinger',
  'Donchian',
  'London Breakout',
  'VWAP Reversion',
  'Stochastic',
  'MACD Zero',
  'Keltner Pullback',
  'CCI Extreme',
  'NY Range',
  'GRID Micro',
  'Range Rejection',
] as const;

/** Serial bot dari komentar broker "MiraTrade-BOT-015", atau null. */
export function serialFromBrokerComment(
  comment: string | null | undefined,
): string | null {
  const match = String(comment || '').match(
    /(?:^|[^A-Z0-9])(BOT-\d{3,4})(?![0-9])/i,
  );
  return match ? match[1].toUpperCase() : null;
}

/**
 * Nama EA strip dari label konteks bot terdaftar (mis.
 * "Bot: BOT-015 BTCUSDT Mira Range Rejection Sideways\nStrategi: Mira
 * Range Rejection Sideways\nIndikator: GRID ..."). Hanya nama EA aktif
 * yang dikenal persis yang dipetakan; label "GRID" generik TIDAK
 * dipetakan ke GRID Micro, dan EA nonaktif (Ichimoku) tidak dipetakan.
 */
export function eaNameFromBotContextLabel(
  label: string | null | undefined,
): string | null {
  const text = String(label || '').toLowerCase();
  if (!text) return null;
  const patterns: Array<[RegExp, string]> = [
    [/range\s+rejection/, 'Range Rejection'],
    [/ema\s+pullback/, 'EMA Pullback'],
    [/supertrend/, 'Supertrend'],
    [/bollinger/, 'Bollinger'],
    [/donchian/, 'Donchian'],
    [/london\s+breakout/, 'London Breakout'],
    [/vwap/, 'VWAP Reversion'],
    [/stochastic/, 'Stochastic'],
    [/macd/, 'MACD Zero'],
    [/keltner/, 'Keltner Pullback'],
    [/cci\s+extreme|cci\s+reversal/, 'CCI Extreme'],
    [/new\s+york\s+opening\s+range|ny\s+range|ny\s+opening/, 'NY Range'],
    [/grid\s+micro/, 'GRID Micro'],
  ];
  for (const [re, name] of patterns) {
    if (re.test(text)) return name;
  }
  return null;
}

/**
 * Baris posisi otoritatif dari respons endpoint /positions TickerAll:
 * bentuk { positions: [...] } atau array langsung. Array kosong valid
 * (benar-benar tidak ada posisi) dan harus dipakai apa adanya; respons
 * gagal/bentuk tidak dikenal = null supaya pemanggil fallback ke
 * detail.positions. Detail akun terbukti kadang tidak membawa daftar
 * posisi/orders, jadi endpoint khusus ini yang otoritatif.
 */
export function authoritativePositionRows(
  res: { ok: boolean; data: unknown } | null | undefined,
): unknown[] | null {
  if (!res || !res.ok) return null;
  if (Array.isArray(res.data)) return res.data;
  if (res.data && typeof res.data === 'object') {
    const rows = (res.data as Record<string, unknown>).positions;
    if (Array.isArray(rows)) return rows;
  }
  return null;
}

function epochMs(value: string): number {
  const t = Date.parse(String(value || ''));
  return Number.isFinite(t) ? t : 0;
}

/**
 * Sanitisi data akun demo MT5 (sudah dinormalkan adapter TickerAll)
 * menjadi bagian `demo` kontrak live-feed yang sama dengan demo engine.
 * ID posisi/deal, login, dan komentar order broker tidak ikut keluar;
 * serial bot di komentar dipetakan server menjadi nama EA strip show
 * lewat konteks bot terdaftar (botNameForSerial), tanpa konteks posisi
 * dilabeli generik jujur — nama EA tidak ditebak dari nomor serial.
 * Posisi semua symbol tampil apa adanya, tidak disaring symbol chart.
 */
export function sanitizeExnessAccount(args: {
  account: ExnessDemoAccountLike;
  positions: ExnessDemoPositionLike[];
  deals: ExnessDemoDealLike[];
  isDemo?: boolean;
  currency?: string;
  serverTime?: number;
  /** Nama EA strip untuk serial bot dari konteks terdaftar server. */
  botNameForSerial?: (serial: string) => string | null;
}) {
  const isDemo = args.isDemo !== false;
  const botLabel = isDemo ? 'EA MiraTrade (MT5 demo)' : 'EA MiraTrade';
  const botNameForComment = (comment: string | undefined): string => {
    const serial = serialFromBrokerComment(comment);
    const resolved = serial ? args.botNameForSerial?.(serial) : null;
    return resolved && (LIVE_FEED_EA_NAMES as readonly string[]).includes(resolved)
      ? resolved
      : botLabel;
  };
  const positions = (args.positions || []).map((pos) => ({
    symbol: brokerDisplaySymbol(pos.symbol),
    side: String(pos.type || '').toUpperCase().includes('SELL') ? 'SELL' : 'BUY',
    lot: num(pos.volume),
    entryPrice: num(pos.openPrice),
    currentPrice: num(pos.currentPrice),
    takeProfit: numOrNull(pos.takeProfit),
    stopLoss: numOrNull(pos.stopLoss),
    unrealizedPnl: num(pos.unrealizedProfit),
    openedAt: epochMs(pos.time),
    bot: botNameForComment(pos.comment),
  }));
  const floatingPnl = positions.reduce((sum, pos) => sum + pos.unrealizedPnl, 0);
  const outDeals = (args.deals || []).filter(
    (deal) => String(deal.entryType || '').toUpperCase() === 'DEAL_ENTRY_OUT',
  );
  const dealPnl = (deal: ExnessDemoDealLike) =>
    num(deal.profit) + num(deal.commission) + num(deal.swap);
  const closedTrades = [...outDeals]
    .sort((a, b) => epochMs(b.time) - epochMs(a.time))
    .slice(0, 10)
    .map((deal) => ({
      symbol: brokerDisplaySymbol(deal.symbol),
      side: String(deal.type || '').toUpperCase().includes('SELL') ? 'BUY' : 'SELL',
      lot: num(deal.volume),
      entryPrice: 0,
      exitPrice: num(deal.price),
      pnl: dealPnl(deal),
      openedAt: 0,
      closedAt: epochMs(deal.time),
      reason: isDemo ? 'MT5_DEMO_CLOSE' : 'MT5_CLOSE',
      bot: botNameForComment(deal.comment),
    }));
  // Profit hari ini WIB dari deal OUT hari kalender WIB yang sama.
  const nowMs = num(args.serverTime) || Date.now();
  const wib = new Date(nowMs + 7 * 3600_000);
  const dayStartMs =
    Date.UTC(wib.getUTCFullYear(), wib.getUTCMonth(), wib.getUTCDate()) -
    7 * 3600_000;
  const profitToday = outDeals
    .filter((deal) => epochMs(deal.time) >= dayStartMs)
    .reduce((sum, deal) => sum + dealPnl(deal), 0);
  return {
    isDemo,
    accountType: isDemo ? 'demo' : 'real',
    currency: String(args.currency || args.account?.currency || (isDemo ? 'USD' : 'IDR')).toUpperCase(),
    balance: num(args.account?.balance),
    equity: num(args.account?.equity),
    margin: num(args.account?.margin),
    freeMargin:
      args.account?.freeMargin != null
        ? num(args.account.freeMargin)
        : Math.max(0, num(args.account?.equity) - num(args.account?.margin)),
    profitToday,
    floatingPnl,
    positions,
    closedTrades,
    bots: [] as Array<{ name: string; running: boolean }>,
    session: {
      wins: outDeals.filter((deal) => dealPnl(deal) > 0).length,
      losses: outDeals.filter((deal) => dealPnl(deal) < 0).length,
      pnl: outDeals.reduce((sum, deal) => sum + dealPnl(deal), 0),
    },
  };
}

/** Alias kompatibilitas nama lama (sumber demo). */
export function sanitizeExnessDemo(args: {
  account: ExnessDemoAccountLike;
  positions: ExnessDemoPositionLike[];
  deals: ExnessDemoDealLike[];
}) {
  return sanitizeExnessAccount({ ...args, isDemo: true });
}
