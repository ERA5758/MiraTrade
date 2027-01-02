import assert from 'node:assert/strict';
import {
  AUTOPILOT_LEGACY_RADAR_SYMBOLS,
  autopilotEaSupportsSymbol,
  autopilotEffectiveLot,
  autopilotPresetSymbols,
  buildAutopilotAllPairsContext,
  evaluateAutopilotRiskGate,
  evaluateAutopilotSymbolSpec,
  normalizeAutopilotSymbol,
  sanitizeAutopilotPreset,
  validateAutopilotDecision,
  validateAutopilotRealPreset,
  withinPresetHours,
} from './autopilot.ts';

// Migrasi: catatan lama radar mati -> Manual pair preset persis
// (pengguna Real BTCUSD lot 0,01 maks 1 posisi tidak berubah).
const migrated = sanitizeAutopilotPreset({
  symbol: 'BTCUSD', maxLot: 0.01, maxPositions: 1, startHourWib: 0, endHourWib: 23,
  categories: ['BREAKOUT', 'SIDEWAYS', 'REVERSAL', 'PENERUSAN'], deadlineHours: 24, radarMode: false,
});
assert.equal(migrated.pairMode, 'manual');
assert.deepEqual(migrated.symbols, ['BTCUSD']);
assert.equal(migrated.symbol, 'BTCUSD');
assert.equal(migrated.maxPositions, 1);

// Migrasi radar nyala -> Otomatis centang 6 pair lama.
const migratedRadar = sanitizeAutopilotPreset({ symbol: 'BTCUSD', radarMode: true });
assert.equal(migratedRadar.pairMode, 'auto');
assert.deepEqual(migratedRadar.symbols, AUTOPILOT_LEGACY_RADAR_SYMBOLS);

// Otomatis centang crypto baru; daftar tidak valid dibuang, minimal 1.
const auto = sanitizeAutopilotPreset({
  pairMode: 'auto', symbols: ['BTCUSD', 'ETHUSD', 'SOLUSD', 'NGACO', 'ETHUSD'],
});
assert.deepEqual(auto.symbols, ['BTCUSD', 'ETHUSD'], 'SOL dinonaktifkan broker dibuang');
assert.deepEqual(autopilotPresetSymbols(auto), ['BTCUSD', 'ETHUSD']);
assert.deepEqual(sanitizeAutopilotPreset({ pairMode: 'auto', symbols: [] }).symbols, ['XAUUSD']);

// Normalisasi simbol broker suffix m/c + USDT.
assert.equal(normalizeAutopilotSymbol('ETHUSDm'), 'ETHUSD');
assert.equal(normalizeAutopilotSymbol('SOLUSDc'), null);
assert.equal(normalizeAutopilotSymbol('BTCUSDT'), 'BTCUSD');
// Posisi/deals simbol USDT broker terpetakan ke label pengguna.
assert.equal(normalizeAutopilotSymbol('BTCUSDTm'), 'BTCUSD');
assert.equal(normalizeAutopilotSymbol('ETHUSDTm'), 'ETHUSD');
assert.equal(normalizeAutopilotSymbol('BNBUSDTm'), null);
assert.equal(normalizeAutopilotSymbol('DOGEUSDTm'), null, 'DOGE dinonaktifkan broker');
assert.equal(normalizeAutopilotSymbol('BTCUSDm'), 'BTCUSD', 'posisi USD lama tetap dikenali');
assert.equal(normalizeAutopilotSymbol('XRPUSDm'), null);
assert.equal(normalizeAutopilotSymbol('BNBUSD'), null);
assert.equal(normalizeAutopilotSymbol('USOIL'), null);

// Keputusan Astra pair baru valid, suffix dinormalisasi.
const dec = validateAutopilotDecision(
  { action: 'hold', symbol: 'ETHUSDm', reason: 'uji' }, Date.now()
);
assert.equal(dec.symbol, 'ETHUSD');

// Crypto 24/7: jam preset tidak menahan; EA range sesi ditahan.
const night = Date.UTC(2027, 0, 2, 20, 0); // 03.00 WIB
const preset = { ...migrated, startHourWib: 14, endHourWib: 22 };
assert.equal(withinPresetHours(preset, night, 'ETHUSD'), true);
assert.equal(withinPresetHours(preset, night, 'SOLUSD'), false, 'SOL nonaktif bukan crypto aktif');
assert.equal(withinPresetHours(preset, night, 'XAUUSD'), false);
assert.equal(autopilotEaSupportsSymbol('LONDON_BREAKOUT', 'ETHUSD'), false);
assert.equal(autopilotEaSupportsSymbol('NY_OPENING_RANGE', 'BTCUSD'), false);
assert.equal(autopilotEaSupportsSymbol('RANGE_STOCHASTIC', 'ETHUSD'), true);

// Cek spek: tidak terbaca = tahan jujur.
const unreadable = evaluateAutopilotSymbolSpec({
  symbol: 'ETHUSD', spec: null, presetLot: 0.01, lossLimit: 25000, currency: 'IDR',
});
assert.equal(unreadable.ok, false);
assert.match(unreadable.reason, /belum terbaca/);

// Spek tidak lengkap (volume minimum kosong) = tahan.
const incomplete = evaluateAutopilotSymbolSpec({
  symbol: 'ETHUSD',
  spec: { brokerSymbol: 'ETHUSDm', digits: 2, point: 0.01, contractSize: 10, volumeMin: null, volumeStep: null, tickValue: null, tickSize: null, spreadPrice: 0.02 },
  presetLot: 0.01, lossLimit: 25000, currency: 'IDR',
});
assert.equal(incomplete.ok, false);

// ETH lolos: SL 13,5 x contract 1 x lot 0,01 = $0,135 ~ Rp2.478 < Rp25.000.
const ethOk = evaluateAutopilotSymbolSpec({
  symbol: 'ETHUSD',
  spec: { brokerSymbol: 'ETHUSDm', digits: 2, point: 0.01, contractSize: 1, volumeMin: 0.01, volumeStep: 0.01, tickValue: 0.01, tickSize: 0.01, spreadPrice: 0.5 },
  presetLot: 0.01, lossLimit: 25000, currency: 'IDR', usdIdrRate: 18355,
});
assert.equal(ethOk.ok, true);
assert.equal(ethOk.effectiveLot, 0.01);
assert.ok(ethOk.riskAmount < 25000);

// Volume minimum besar: lot efektif naik dan risiko melewati batas = ditolak.
const xrpRisky = evaluateAutopilotSymbolSpec({
  symbol: 'ETHUSD',
  spec: { brokerSymbol: 'ETHUSDm', digits: 2, point: 0.01, contractSize: 1000, volumeMin: 10, volumeStep: 1, tickValue: 1, tickSize: 0.01, spreadPrice: 0.001 },
  presetLot: 0.01, lossLimit: 25000, currency: 'IDR', usdIdrRate: 18355,
});
assert.equal(xrpRisky.ok, false);
assert.equal(xrpRisky.effectiveLot, 10);
assert.match(xrpRisky.reason, /melewati batas rugi/);

// Risk gate: Otomatis hanya dari centang; pair baru tanpa cek spek ditolak.
const realChecked = validateAutopilotRealPreset({
  pairMode: 'auto', symbols: ['BTCUSD', 'ETHUSD'], symbol: 'BTCUSD',
  maxLot: 0.01, maxPositions: 1, startHourWib: 0, endHourWib: 23,
  categories: ['BREAKOUT', 'SIDEWAYS', 'REVERSAL', 'PENERUSAN'], deadlineHours: 24,
});
assert.equal(realChecked.ok, true);
const gateBase = {
  planId: 'PRO', planExpired: false, mode: 'real', enabled: true, demoVerified: true,
  realVerified: true, realConsent: true, realPresetConfigured: true, openRealPositions: 0,
  nowMs: Date.now(), openDemoPositions: 0, runningDemoBots: 0, guardLocked: false,
  alreadyRunningSameBot: false, preset: realChecked.preset,
};
const ethDecision = { action: 'activate', strategyId: 'RANGE_STOCHASTIC', symbol: 'ETHUSD', reason: 'uji' };
assert.equal(evaluateAutopilotRiskGate({ ...gateBase, decision: ethDecision }).pass, false,
  'ETH tanpa cek spek ditahan');
assert.equal(
  evaluateAutopilotRiskGate({ ...gateBase, decision: ethDecision, symbolSpecCheck: ethOk }).pass,
  true, 'ETH lolos sesudah cek spek');
assert.equal(
  evaluateAutopilotRiskGate({
    ...gateBase,
    decision: { ...ethDecision, symbol: 'XRPUSD' },
    symbolSpecCheck: { ok: true, symbol: 'XRPUSD', reason: 'ok' },
  }).pass,
  false, 'XRP di luar centang ditolak walau spek ok');


// Lot efektif satu aturan (2 Jan 2027): volume minimum broker di atas
// lot preset 0,01 BOLEH jalan bila risiko rupiah masuk batas rugi.
assert.equal(autopilotEffectiveLot(0.01, 0.03, 0.02), 0.04, 'dibulatkan naik ke step');
assert.equal(autopilotEffectiveLot(0.01, 0.1, 0.01), 0.1);
const ethMinLot = evaluateAutopilotSymbolSpec({
  symbol: 'ETHUSD', mode: 'real',
  spec: { brokerSymbol: 'ETHUSDm', digits: 2, point: 0.01, contractSize: 1, volumeMin: 0.1, volumeStep: 0.01, tickValue: 0.01, tickSize: 0.01, spreadPrice: 0.5 },
  presetLot: 0.01, lossLimit: 100000, currency: 'IDR', usdIdrRate: 18355,
});
assert.equal(ethMinLot.ok, true, 'ETH lot efektif 0,1 lolos risiko Rp100rb');
assert.equal(ethMinLot.effectiveLot, 0.1);
assert.match(ethMinLot.reason, /LOLOS/);
assert.match(ethMinLot.reason, /jangan ditolak hanya karena lot efektif/);
// XRP dinonaktifkan broker: spek apa pun ditolak.
const xrpMinLot = evaluateAutopilotSymbolSpec({
  symbol: 'XRPUSD', mode: 'real',
  spec: { brokerSymbol: 'XRPUSDTm', digits: 4, point: 0.0001, contractSize: 10, volumeMin: 10, volumeStep: 1, tickValue: null, tickSize: null, spreadPrice: 0.001 },
  presetLot: 0.01, lossLimit: 100000, currency: 'IDR', usdIdrRate: 18355,
});
assert.equal(xrpMinLot.ok, false, 'XRP dinonaktifkan broker');
assert.match(xrpMinLot.reason, /dinonaktifkan broker Exness/);
// Risiko melewati batas = terkunci beralasan; pagar per pair Real juga.
const ethRisky = evaluateAutopilotSymbolSpec({
  symbol: 'ETHUSD', mode: 'real',
  spec: { brokerSymbol: 'ETHUSDm', digits: 2, point: 0.01, contractSize: 10, volumeMin: 0.5, volumeStep: 0.01, tickValue: null, tickSize: null, spreadPrice: 0.5 },
  presetLot: 0.01, lossLimit: 100000, currency: 'IDR', usdIdrRate: 18355,
});
assert.equal(ethRisky.ok, false);
assert.match(ethRisky.reason, /melewati batas rugi/);
const xrpOverCap = evaluateAutopilotSymbolSpec({
  symbol: 'XRPUSD', mode: 'real',
  spec: { brokerSymbol: 'XRPUSDTm', digits: 4, point: 0.0001, contractSize: 1, volumeMin: 100, volumeStep: 1, tickValue: null, tickSize: null, spreadPrice: 0.001 },
  presetLot: 0.01, lossLimit: 100000, currency: 'IDR', usdIdrRate: 18355,
});
assert.equal(xrpOverCap.ok, false);
assert.match(xrpOverCap.reason, /dinonaktifkan broker Exness/);
// Konteks Astra menyebut lot efektif + risiko + larangan tolak lot>0,01.
const ctx = buildAutopilotAllPairsContext([{
  symbol: 'ETHUSD', regimeLabel: 'Sideways', direction: 'NETRAL', confidenceScore: 50,
  suitableCategories: ['SIDEWAYS'], avoidCategories: [], specOk: true,
  effectiveLot: 0.1, riskAmount: 24780, currency: 'IDR',
}]);
assert.match(ctx, /lot efektif 0\.1/);
assert.match(ctx, /jangan tolak hanya karena lot>0,01/);

// Label fallback USD jujur; simbol USDT tidak berlabel fallback.
const usdtSpec = evaluateAutopilotSymbolSpec({
  symbol: 'BTCUSD',
  spec: { brokerSymbol: 'BTCUSDTm', digits: 2, point: 0.01, contractSize: 1, volumeMin: 0.01, volumeStep: 0.01, tickValue: null, tickSize: null, spreadPrice: 10 },
  presetLot: 0.01, lossLimit: 100000, currency: 'IDR', mode: 'real',
});
assert.equal(usdtSpec.ok, true);
assert.equal(usdtSpec.usdtFallback, false);
assert.match(usdtSpec.reason, /BTCUSDTm/);
assert.doesNotMatch(usdtSpec.reason, /Fallback USD/);
const usdFallback = evaluateAutopilotSymbolSpec({
  symbol: 'BTCUSD',
  spec: { brokerSymbol: 'BTCUSDm', digits: 2, point: 0.01, contractSize: 1, volumeMin: 0.01, volumeStep: 0.01, tickValue: null, tickSize: null, spreadPrice: 10 },
  presetLot: 0.01, lossLimit: 100000, currency: 'IDR', mode: 'real',
});
assert.equal(usdFallback.usdtFallback, true);
assert.match(usdFallback.reason, /Fallback USD: varian USDT BTCUSDT tidak ada/);

console.log('autopilotPairs.test.mjs OK');

// Migrasi 2 Jan 2027 21.28 WIB: centang 6 crypto -> BTC/ETH saja,
// preset lain tidak berubah.
const migratedDogeBnb = sanitizeAutopilotPreset({
  symbol: 'BTCUSD', pairMode: 'auto', maxLot: 0.01, maxPositions: 2,
  startHourWib: 0, endHourWib: 23, deadlineHours: 8,
  symbols: ['BTCUSD', 'ETHUSD', 'XRPUSD', 'SOLUSD', 'LTCUSD', 'DOGEUSD'],
});
assert.deepEqual(migratedDogeBnb.symbols, ['BTCUSD', 'ETHUSD']);
assert.equal(migratedDogeBnb.maxPositions, 2);
assert.equal(migratedDogeBnb.deadlineHours, 8);
assert.equal(sanitizeAutopilotPreset({ symbol: 'DOGEUSD', pairMode: 'manual' }).symbol, 'BTCUSD');
console.log('autopilotPairs migrasi BTC/ETH OK');
