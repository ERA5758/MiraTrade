import assert from 'node:assert/strict';
import {
  authoritativePositionRows,
  brokerDisplaySymbol,
  buildLiveFeedPayload,
  checkLiveFeedToken,
  eaNameFromBotContextLabel,
  serialFromBrokerComment,
  LIVE_FEED_EA_NAMES,
  isDemoServerName,
  liveFeedCorsOrigin,
  liveFeedDisplaySymbol,
  resolveLiveFeedSource,
  resolveLiveFeedSymbol,
  sanitizeExnessDemo,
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
// Metadata chart: sumber + umur candle terakhir apa adanya.
assert.equal(payload.chart.timeframe, 'M5');
assert.equal(payload.chart.source, 'demo_engine');
assert.equal(payload.chart.count, 1);
assert.equal(payload.chart.lastCandleTime, 100);
// serverTime 456 ms = 0 dtk, candle di 100 dtk (di depan) -> umur dijepit 0.
assert.equal(payload.chart.lastCandleAgeSec, 0);
const payloadExness = buildLiveFeedPayload({
  symbol: 'XAUUSD',
  quote: null,
  candles: [
    { time: 1000, open: 1, high: 2, low: 0.5, close: 1.5 },
    { time: 1300, open: 1.5, high: 2, low: 1, close: 1.8 },
  ],
  state: null,
  feedSource: 'exness_demo',
  serverTime: 1_450_000,
});
assert.equal(payloadExness.chart.source, 'tickerall_exness_demo_mt5');
assert.equal(payloadExness.chart.count, 2);
assert.equal(payloadExness.chart.lastCandleTime, 1300);
assert.equal(payloadExness.chart.lastCandleAgeSec, 150);
const payloadKosong = buildLiveFeedPayload({
  symbol: 'XAUUSD', quote: null, candles: [], state: null,
  feedSource: 'exness_demo', serverTime: 1_450_000,
});
assert.equal(payloadKosong.chart.count, 0);
assert.equal(payloadKosong.chart.lastCandleTime, null);
assert.equal(payloadKosong.chart.lastCandleAgeSec, null);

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

// --- sumber feed: default demo_engine tidak berubah -------------------------
assert.deepEqual(resolveLiveFeedSource({}), {
  source: 'demo_engine',
  configured: false,
  reason: 'MIRALIVE_DEMO_UID kosong',
});
assert.equal(
  resolveLiveFeedSource({ MIRALIVE_DEMO_UID: 'uid-live' }).configured,
  true,
);
assert.equal(
  resolveLiveFeedSource({ MIRALIVE_SOURCE: 'demo_engine', MIRALIVE_DEMO_UID: 'x' })
    .source,
  'demo_engine',
);
assert.equal(resolveLiveFeedSource({ MIRALIVE_SOURCE: 'aneh' }).configured, false);

// --- sumber exness_demo: hanya server demo, env lengkap ---------------------
assert.equal(isDemoServerName('Exness-MT5Demo'), true);
assert.equal(isDemoServerName('exness-mt5demo17'), true);
assert.equal(isDemoServerName('Exness-MT5Real17'), false);
assert.equal(isDemoServerName('Exness-MT5Trial17'), true);
assert.equal(isDemoServerName('exness-mt5trial9'), true);
assert.equal(isDemoServerName('Exness-MT5RealTrial'), false);
assert.equal(isDemoServerName('ServerAcak123'), false);
assert.equal(isDemoServerName(''), false);
const exnessEnv = {
  MIRALIVE_SOURCE: 'exness_demo',
  MIRALIVE_EXNESS_LOGIN: '12345678',
  MIRALIVE_EXNESS_PASSWORD: 'rahasia-uji',
  MIRALIVE_EXNESS_SERVER: 'Exness-MT5Demo',
};
assert.deepEqual(resolveLiveFeedSource(exnessEnv), {
  source: 'exness_demo',
  configured: true,
  reason: '',
});
// Server Trial (pola demo Exness) DITERIMA.
assert.deepEqual(
  resolveLiveFeedSource({ ...exnessEnv, MIRALIVE_EXNESS_SERVER: 'Exness-MT5Trial17' }),
  { source: 'exness_demo', configured: true, reason: '' },
);
// Server non-demo (real/acak) DITOLAK walau env lengkap.
for (const server of ['Exness-MT5Real17', 'Exness-MT5', 'ServerAcak123']) {
  const cfg = resolveLiveFeedSource({ ...exnessEnv, MIRALIVE_EXNESS_SERVER: server });
  assert.equal(cfg.configured, false, `server ${server} harus ditolak`);
}
// Env tidak lengkap = belum terkonfigurasi, alasan tanpa nilai kredensial.
for (const key of ['MIRALIVE_EXNESS_LOGIN', 'MIRALIVE_EXNESS_PASSWORD', 'MIRALIVE_EXNESS_SERVER']) {
  const cfg = resolveLiveFeedSource({ ...exnessEnv, [key]: '' });
  assert.equal(cfg.configured, false);
  assert.ok(!cfg.reason.includes('rahasia-uji'));
}

// --- sanitasi akun demo MT5 ---------------------------------------------------
assert.equal(brokerDisplaySymbol('BTCUSDm'), 'BTCUSD');
assert.equal(brokerDisplaySymbol('BTCUSDTm'), 'BTCUSD');
assert.equal(brokerDisplaySymbol('BTCUSDT'), 'BTCUSD');
assert.equal(brokerDisplaySymbol('ETHUSDTm'), 'ETHUSD');
assert.equal(brokerDisplaySymbol('XAUUSDm'), 'XAUUSD');
const exnessDemo = sanitizeExnessDemo({
  account: { balance: 100, equity: 101.5, online: true },
  positions: [
    {
      id: 'POS-MT5-RAHASIA',
      symbol: 'BTCUSDm',
      type: 'POSITION_TYPE_BUY',
      volume: 0.01,
      openPrice: 49800,
      currentPrice: 49950,
      takeProfit: 50100,
      stopLoss: 49600,
      unrealizedProfit: 1.5,
      profit: 1.5,
      time: '2026-12-27T16:00:00.000Z',
      comment: 'KOMENTAR-RAHASIA',
    },
  ],
  deals: [
    {
      id: 'DEAL-RAHASIA',
      type: 'DEAL_TYPE_SELL',
      entryType: 'DEAL_ENTRY_OUT',
      symbol: 'BTCUSDm',
      volume: 0.01,
      price: 49900,
      profit: 2,
      commission: -0.1,
      swap: 0,
      time: '2026-12-27T15:00:00.000Z',
      positionId: 'POS-MT5-RAHASIA',
      comment: 'KOMENTAR-RAHASIA',
    },
    {
      type: 'DEAL_TYPE_BUY',
      entryType: 'DEAL_ENTRY_IN',
      symbol: 'BTCUSDm',
      volume: 0.01,
      price: 49700,
      profit: 0,
      commission: 0,
      swap: 0,
      time: '2026-12-27T14:00:00.000Z',
    },
  ],
});
assert.equal(exnessDemo.balance, 100);
assert.equal(exnessDemo.equity, 101.5);
assert.equal(exnessDemo.floatingPnl, 1.5);
assert.equal(exnessDemo.positions[0].symbol, 'BTCUSD');
assert.equal(exnessDemo.positions[0].side, 'BUY');
assert.deepEqual(exnessDemo.bots, []);
assert.equal(exnessDemo.closedTrades.length, 1);
assert.equal(exnessDemo.closedTrades[0].side, 'BUY');
assert.equal(exnessDemo.session.wins, 1);
const exnessSerialized = JSON.stringify(exnessDemo);
for (const forbidden of ['POS-MT5-RAHASIA', 'DEAL-RAHASIA', 'KOMENTAR-RAHASIA', '12345678']) {
  assert.ok(!exnessSerialized.includes(forbidden), `demo MT5 tidak boleh memuat ${forbidden}`);
}

console.log('liveFeed.test.mjs: semua tes lolos');

// --- sumber exness_real: akun real IDR superadmin (31 Des 2026) -------------
assert.deepEqual(resolveLiveFeedSource({ MIRALIVE_SOURCE: 'exness_real' }), {
  source: 'exness_real', configured: true, reason: '',
});
import { sanitizeExnessAccount } from './liveFeed.ts';
const realAccount = sanitizeExnessAccount({
  account: { balance: 500000, equity: 500000, margin: 0, freeMargin: 500000, currency: 'IDR', online: true },
  positions: [],
  deals: [],
  isDemo: false,
  currency: 'IDR',
  serverTime: Date.UTC(2026, 11, 30, 17, 30),
});
assert.equal(realAccount.isDemo, false);
assert.equal(realAccount.accountType, 'real');
assert.equal(realAccount.currency, 'IDR');
assert.equal(realAccount.balance, 500000);
assert.equal(realAccount.freeMargin, 500000);
assert.equal(realAccount.profitToday, 0);
const payloadReal = buildLiveFeedPayload({
  symbol: 'XAUUSD', quote: null, candles: [], state: null,
  demo: realAccount, feedSource: 'exness_real', serverTime: 1_700_000_000_000,
});
assert.equal(payloadReal.isDemo, false);
assert.equal(payloadReal.accountType, 'real');
assert.equal(payloadReal.currency, 'IDR');
assert.equal(payloadReal.source, 'exness_real');
assert.equal(payloadReal.chart.source, 'tickerall_exness_real_mt5');
assert.equal(payloadReal.account.balance, 500000);

// --- posisi otoritatif /positions + nama EA dari serial komentar ------------
// Bentuk { positions: [...] } dan array langsung sama-sama valid; array
// kosong valid otoritatif (bukan fallback); gagal/bentuk aneh = null.
assert.deepEqual(
  authoritativePositionRows({ ok: true, data: { positions: [{ ticket: 1 }] } }),
  [{ ticket: 1 }],
);
assert.deepEqual(authoritativePositionRows({ ok: true, data: [{ ticket: 2 }] }), [
  { ticket: 2 },
]);
assert.deepEqual(authoritativePositionRows({ ok: true, data: { positions: [] } }), []);
assert.deepEqual(authoritativePositionRows({ ok: true, data: [] }), []);
assert.equal(authoritativePositionRows({ ok: false, data: { positions: [{}] } }), null);
assert.equal(authoritativePositionRows({ ok: true, data: { positions: 'x' } }), null);
assert.equal(authoritativePositionRows({ ok: true, data: null }), null);
assert.equal(authoritativePositionRows(null), null);

// Strip 13 EA aktif: Ichimoku nonaktif keluar, Range Rejection masuk.
assert.deepEqual([...LIVE_FEED_EA_NAMES], [
  'EMA Pullback', 'Supertrend', 'Bollinger', 'Donchian',
  'London Breakout', 'VWAP Reversion', 'Stochastic', 'MACD Zero',
  'Keltner Pullback', 'CCI Extreme', 'NY Range', 'GRID Micro',
  'Range Rejection',
]);
// Serial adalah nomor instance bot, bukan nomor preset: serial saja
// tidak memetakan EA apa pun (BOT-015 bukan EMA Pullback).
assert.equal(serialFromBrokerComment('MiraTrade-BOT-015'), 'BOT-015');
assert.equal(serialFromBrokerComment('miratrade-bot-014 [tp]'), 'BOT-014');
assert.equal(serialFromBrokerComment('MiraTrade-BOT-0155'), 'BOT-0155');
assert.equal(serialFromBrokerComment('manual'), null);
assert.equal(serialFromBrokerComment(''), null);
assert.equal(serialFromBrokerComment(undefined), null);
// Pemetaan dari label konteks bot terdaftar (kasus 1 Jan 2027:
// BOT-015 Range Rejection label GRID, BOT-014 VWAP).
assert.equal(
  eaNameFromBotContextLabel(
    'Bot: BOT-015 BTCUSDT Mira Range Rejection Sideways\n' +
      'Strategi: Mira Range Rejection Sideways\n' +
      'Indikator: GRID Reversal, 4 tingkat\nPasar: BTCUSDT M5',
  ),
  'Range Rejection',
);
assert.equal(
  eaNameFromBotContextLabel('Bot: BOT-014 BTCUSDT Mira VWAP Reversion\nStrategi: Mira VWAP Reversion'),
  'VWAP Reversion',
);
// Label GRID generik bukan GRID Micro; Ichimoku nonaktif tidak dipetakan.
assert.equal(eaNameFromBotContextLabel('Indikator: GRID Reversal, 2 tingkat'), null);
assert.equal(eaNameFromBotContextLabel('Strategi: Mira Ichimoku Kumo Scalp'), null);
assert.equal(eaNameFromBotContextLabel(''), null);
assert.equal(eaNameFromBotContextLabel(undefined), null);

// Posisi semua symbol tampil apa adanya (chart XAUUSD, posisi EURUSD
// tetap keluar), bot = nama EA dari konteks serial terdaftar, tanpa
// konteks label generik jujur,
// komentar mentah/serial/ID tidak bocor.
const realWithPositions = sanitizeExnessAccount({
  account: { balance: 500000, equity: 501250, margin: 15000, freeMargin: 486250, currency: 'IDR', online: true },
  positions: [
    {
      id: 'POS-REAL-RAHASIA', symbol: 'XAUUSDm', type: 'POSITION_TYPE_BUY',
      volume: 0.01, openPrice: 4400, currentPrice: 4410, takeProfit: 4450,
      stopLoss: 4380, unrealizedProfit: 1000, time: '2027-01-01T03:00:00.000Z',
      comment: 'MiraTrade-BOT-015',
    },
    {
      id: 'POS-REAL-RAHASIA-2', symbol: 'EURUSDm', type: 'POSITION_TYPE_SELL',
      volume: 0.01, openPrice: 1.17, currentPrice: 1.169, takeProfit: 0,
      stopLoss: 0, unrealizedProfit: 250, time: '2027-01-01T03:05:00.000Z',
      comment: 'MiraTrade-BOT-014',
    },
    {
      id: 'POS-REAL-RAHASIA-3', symbol: 'GBPUSDm', type: 'POSITION_TYPE_BUY',
      volume: 0.02, openPrice: 1.35, currentPrice: 1.351, takeProfit: 0,
      stopLoss: 0, unrealizedProfit: 0, time: '2027-01-01T03:10:00.000Z',
      comment: 'order manual KOMENTAR-RAHASIA',
    },
  ],
  deals: [
    {
      id: 'DEAL-REAL-RAHASIA', type: 'DEAL_TYPE_SELL',
      entryType: 'DEAL_ENTRY_OUT', symbol: 'XAUUSDm', volume: 0.01,
      price: 4420, profit: 5000, commission: 0, swap: 0,
      time: '2027-01-01T02:00:00.000Z', comment: 'MiraTrade-BOT-015',
    },
  ],
  botNameForSerial: (serial) =>
    eaNameFromBotContextLabel(
      {
        'BOT-015': 'Strategi: Mira Range Rejection Sideways',
        'BOT-014': 'Strategi: Mira VWAP Reversion',
      }[serial] || '',
    ),
  isDemo: false,
  currency: 'IDR',
  serverTime: Date.UTC(2027, 0, 1, 5, 0),
});
assert.equal(realWithPositions.positions.length, 3);
assert.deepEqual(
  realWithPositions.positions.map((pos) => [pos.symbol, pos.bot]),
  [
    ['XAUUSD', 'Range Rejection'],
    ['EURUSD', 'VWAP Reversion'],
    ['GBPUSD', 'EA MiraTrade'],
  ],
);
assert.equal(realWithPositions.floatingPnl, 1250);
assert.equal(realWithPositions.closedTrades[0].bot, 'Range Rejection');
const realSerialized = JSON.stringify(realWithPositions);
for (const forbidden of [
  'POS-REAL-RAHASIA', 'DEAL-REAL-RAHASIA', 'KOMENTAR-RAHASIA',
  'MiraTrade-BOT', 'BOT-015', 'BOT-014', 'comment',
]) {
  assert.ok(!realSerialized.includes(forbidden), `feed real tidak boleh memuat ${forbidden}`);
}
console.log('liveFeed.test.mjs OK');
