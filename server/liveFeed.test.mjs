import assert from 'node:assert/strict';
import {
  buildLiveFeedPayload,
  checkLiveFeedToken,
  liveFeedCorsOrigin,
  liveFeedDisplaySymbol,
  resolveLiveFeedSymbol,
  sanitizeLiveFeedDemo,
} from './liveFeed.ts';

// --- auth token -------------------------------------------------------------
assert.equal(checkLiveFeedToken('abc', ''), 'disabled');
assert.equal(checkLiveFeedToken('abc', undefined), 'disabled');
assert.equal(checkLiveFeedToken('abc', 'abc'), 'ok');
assert.equal(checkLiveFeedToken('abcd', 'abc'), 'unauthorized');
assert.equal(checkLiveFeedToken('', 'abc'), 'unauthorized');
assert.equal(checkLiveFeedToken(undefined, 'abc'), 'unauthorized');

// --- whitelist simbol -------------------------------------------------------
const catalog = ['XAUUSD', 'BTCUSDT', 'ETHUSDT', 'EURUSD'];
assert.equal(resolveLiveFeedSymbol('BTCUSD', catalog), 'BTCUSDT');
assert.equal(resolveLiveFeedSymbol('btcusdt', catalog), 'BTCUSDT');
assert.equal(resolveLiveFeedSymbol('ETHUSD', catalog), 'ETHUSDT');
assert.equal(resolveLiveFeedSymbol('XAUUSD', catalog), 'XAUUSD');
assert.equal(resolveLiveFeedSymbol(undefined, catalog), 'BTCUSDT');
assert.equal(resolveLiveFeedSymbol('DOGEUSD', catalog), null);
assert.equal(resolveLiveFeedSymbol('../../etc', catalog), null);
assert.equal(liveFeedDisplaySymbol('BTCUSDT'), 'BTCUSD');
assert.equal(liveFeedDisplaySymbol('XAUUSD'), 'XAUUSD');

// --- CORS -------------------------------------------------------------------
assert.equal(
  liveFeedCorsOrigin('https://miralive-ai.pages.dev'),
  'https://miralive-ai.pages.dev',
);
assert.equal(liveFeedCorsOrigin('http://localhost:5173'), 'http://localhost:5173');
assert.equal(liveFeedCorsOrigin('http://127.0.0.1:3000'), 'http://127.0.0.1:3000');
assert.equal(liveFeedCorsOrigin('https://jahat.example'), null);
assert.equal(liveFeedCorsOrigin(undefined), null);

// --- sanitasi state demo ----------------------------------------------------
const state = {
  uid: 'UID-RAHASIA',
  balance: 100,
  bots: [
    {
      id: 'bot-1',
      serial: 'BOT-001',
      running: true,
      executionMode: 'demo',
      brokerAccountId: 'AKUN-BROKER-RAHASIA',
      config: { id: 'bot-1', name: 'GRID Micro', symbol: 'BTCUSDT', baseVolumeLot: 0.01 },
    },
    {
      id: 'bot-2',
      running: true,
      executionMode: 'exness_bridge',
      config: { id: 'bot-2', name: 'Bot Real', symbol: 'XAUUSD' },
    },
  ],
  botRuntime: {},
  openPositions: [
    {
      id: 'pos-1',
      symbol: 'BTCUSDT',
      side: 'BUY',
      lot: 0.01,
      entryPrice: 49000,
      currentPrice: 49100,
      takeProfit: 49252,
      stopLoss: 48820,
      gridLevel: 0,
      unrealizedPnl: 1,
      openedAt: 1000,
      mode: 'demo',
      botId: 'bot-1',
      waBotContext: 'KONTEKS-WA-RAHASIA',
      brokerPositionId: 'POS-BROKER-RAHASIA',
      brokerAccountId: 'AKUN-BROKER-RAHASIA',
      accountLogin: 'LOGIN-RAHASIA',
    },
    {
      id: 'pos-2',
      symbol: 'XAUUSD',
      side: 'SELL',
      lot: 0.1,
      entryPrice: 3600,
      currentPrice: 3610,
      takeProfit: 0,
      stopLoss: 0,
      gridLevel: 0,
      unrealizedPnl: -50,
      openedAt: 900,
      mode: 'exness_bridge',
      accountLogin: 'LOGIN-RAHASIA',
    },
  ],
  closedTrades: [
    {
      id: 't-1', symbol: 'BTCUSDT', side: 'BUY', lot: 0.01, entryPrice: 48000,
      exitPrice: 48252, pnl: 2.52, gridLevel: 0, openedAt: 100, closedAt: 200,
      reason: 'TP_HIT', botId: 'bot-1', mode: 'demo', source: 'demo',
      waBotContext: 'KONTEKS-WA-RAHASIA', accountLogin: 'LOGIN-RAHASIA',
    },
    {
      id: 't-2', symbol: 'BTCUSDT', side: 'SELL', lot: 0.01, entryPrice: 48500,
      exitPrice: 48680, pnl: -1.8, gridLevel: 0, openedAt: 300, closedAt: 400,
      reason: 'STOP_LOSS', botId: 'bot-1', mode: 'demo', source: 'demo',
    },
    {
      id: 't-3', symbol: 'XAUUSD', side: 'BUY', lot: 0.1, entryPrice: 3600,
      exitPrice: 3700, pnl: 999, gridLevel: 0, openedAt: 500, closedAt: 600,
      reason: 'TP_HIT', mode: 'exness_bridge', source: 'broker',
      accountLogin: 'LOGIN-RAHASIA',
    },
  ],
  globalDailyTarget: { enabled: false, unit: 'USD', usd: 100, pct: 2 },
  createdAt: 1,
  updatedAt: 2,
  version: 1,
};

const demo = sanitizeLiveFeedDemo(state);
assert.equal(demo.balance, 100);
assert.equal(demo.floatingPnl, 1);
assert.equal(demo.equity, 101);
assert.equal(demo.positions.length, 1);
assert.deepEqual(demo.positions[0], {
  symbol: 'BTCUSD',
  side: 'BUY',
  lot: 0.01,
  entryPrice: 49000,
  currentPrice: 49100,
  takeProfit: 49252,
  stopLoss: 48820,
  unrealizedPnl: 1,
  openedAt: 1000,
  bot: 'GRID Micro',
});
assert.equal(demo.closedTrades.length, 2);
assert.equal(demo.closedTrades[0].reason, 'STOP_LOSS');
assert.deepEqual(demo.bots, [{ name: 'GRID Micro', running: true }]);
assert.deepEqual(demo.session, { wins: 1, losses: 1, pnl: 2.52 - 1.8 });

const payload = buildLiveFeedPayload({
  symbol: 'BTCUSDT',
  quote: { bid: 49099, ask: 49101, mid: 49100, change24hPct: 1.25, source: 'binance_live', timestamp: 123 },
  candles: [{ time: 100, open: 1, high: 2, low: 0.5, close: 1.5, volume: 999 }],
  state,
  serverTime: 456,
});
assert.equal(payload.ok, true);
assert.equal(payload.symbol, 'BTCUSD');
assert.equal(payload.quote.mid, 49100);
assert.deepEqual(payload.candles, [{ time: 100, open: 1, high: 2, low: 0.5, close: 1.5 }]);

// Tidak ada field/nilai sensitif yang bocor ke respons.
const serialized = JSON.stringify(payload);
for (const forbidden of [
  'UID-RAHASIA',
  'LOGIN-RAHASIA',
  'AKUN-BROKER-RAHASIA',
  'POS-BROKER-RAHASIA',
  'KONTEKS-WA-RAHASIA',
  'uid',
  'accountLogin',
  'brokerAccountId',
  'brokerPositionId',
  'waBotContext',
  'config',
  'Bot Real',
]) {
  assert.ok(!serialized.includes(forbidden), `respons tidak boleh memuat ${forbidden}`);
}

// State kosong (UID demo LIVE belum pernah membuka aplikasi).
const empty = sanitizeLiveFeedDemo(null);
assert.deepEqual(empty, {
  balance: 0,
  equity: 0,
  floatingPnl: 0,
  positions: [],
  closedTrades: [],
  bots: [],
  session: { wins: 0, losses: 0, pnl: 0 },
});

console.log('liveFeed.test.mjs: semua tes lolos');
