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
    demo: sanitizeLiveFeedDemo(args.state),
  };
}
