import assert from 'node:assert/strict';
import {
  AUTOPILOT_CRYPTO_SYMBOLS,
  AUTOPILOT_SYMBOLS,
  evaluateAutopilotRiskGate,
  normalizeAutopilotSymbol,
  sanitizeAutopilotPreset,
  sanitizeAutopilotReason,
  sanitizeScanTriggers,
  validateAutopilotDecision,
} from './autopilot.ts';
import {
  MARKET_SCAN_SYMBOLS,
  isDisabledCryptoSymbol,
  normalizeMarketScanSymbols,
} from '../src/engine/marketScanPairs.ts';
import { getMarketSessionStatus } from '../src/utils/marketHours.ts';
import { buildBotHumanStatus } from '../src/engine/botStatus.ts';
import { answerFeatureQuestion, buildFeatureKnowledge } from './featureFacts.ts';

// Koreksi pengguna 2 Jan 2027 21.28 WIB: crypto Exness hanya BTC/ETH.
assert.deepEqual(AUTOPILOT_CRYPTO_SYMBOLS, ['BTCUSD', 'ETHUSD']);
assert.equal(AUTOPILOT_SYMBOLS.length, 7);
assert.equal(MARKET_SCAN_SYMBOLS.length, 7);
for (const s of ['SOLUSD', 'XRPUSDTm', 'LTCUSD', 'BNBUSD', 'DOGEUSDT', 'ADAUSDT']) {
  assert.equal(isDisabledCryptoSymbol(s), true, s);
  assert.equal(normalizeAutopilotSymbol(s), null, s);
}
assert.deepEqual(normalizeMarketScanSymbols(['SOLUSD', 'BTCUSDT', 'ETHUSD', 'XAUUSD']),
  ['BTCUSD', 'ETHUSD', 'XAUUSD']);
assert.deepEqual(normalizeMarketScanSymbols(['XRPUSD']), []);

// Migrasi preset 6 crypto -> BTC/ETH, field lain utuh.
const preset = sanitizeAutopilotPreset({
  symbol: 'BTCUSD', pairMode: 'auto',
  symbols: ['BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSD', 'LTCUSD', 'BNBUSD'],
  maxLot: 0.01, maxPositions: 2, startHourWib: 0, endHourWib: 23,
  categories: ['SIDEWAYS'], deadlineHours: 8, pattern: 'optimal',
  patternChosen: true, allowGrid: true, profitTargetPerPosition: 12000,
  activationScoreThreshold: 70,
});
assert.deepEqual(preset.symbols, ['BTCUSD', 'ETHUSD']);
assert.equal(preset.maxLot, 0.01);
assert.equal(preset.maxPositions, 2);
assert.equal(preset.allowGrid, true);
assert.equal(preset.profitTargetPerPosition, 12000);
assert.equal(preset.pattern, 'optimal');
// Manual nonaktif jatuh ke BTCUSD.
assert.equal(sanitizeAutopilotPreset({ symbol: 'XRPUSD', pairMode: 'manual', symbols: ['XRPUSD'] }).symbol, 'BTCUSD');

// Trigger menunggu pair nonaktif dibatalkan beralasan broker.
const triggers = sanitizeScanTriggers([
  { id: 't1', kind: 'price', symbol: 'SOLUSD', level: 57.78, direction: 'from_above', reason: 'x', mode: 'real', status: 'waiting', createdAtMs: 1000, expiresAtMs: 2000 },
  { id: 't2', kind: 'price', symbol: 'ETHUSD', level: 1543, direction: 'from_below', reason: 'x', mode: 'real', status: 'waiting', createdAtMs: 1000, expiresAtMs: 2000 },
]);
assert.equal(triggers[0].status, 'cancelled');
assert.match(triggers[0].outcomeNote, /dinonaktifkan broker Exness/);
assert.equal(triggers[1].status, 'waiting');

// Keputusan Astra pair nonaktif tidak valid; risk gate menolak beralasan.
assert.equal(validateAutopilotDecision({ action: 'activate', strategyId: 'RANGE_STOCHASTIC', symbol: 'SOLUSD', reason: 'x' }), null);
const gate = evaluateAutopilotRiskGate({
  decision: { action: 'activate', strategyId: 'RANGE_STOCHASTIC', symbol: 'XRPUSD', reason: 'x' },
  preset, planId: 'PRO', planExpired: false, enabled: true, mode: 'real',
  realPresetConfigured: true, realConsent: true, realVerified: true,
  demoVerified: true, openPositions: 0, dailyLossLimit: 100000,
});
assert.equal(gate.pass, false);
assert.ok(gate.reasons.some((r) => /dinonaktifkan broker Exness/.test(r)), gate.reasons.join('|'));

// Alasan tidak menyebut pasar tutup untuk pair nonaktif.
assert.match(sanitizeAutopilotReason('SOLUSD pasar tutup akhir pekan. BTCUSD sideways.', 'real'),
  /dinonaktifkan broker Exness/);

// Bot manual existing XRP: label broker, bukan tutup akhir pekan.
const sat = Date.UTC(2027, 0, 2, 14, 0); // Sabtu malam WIB
const st = getMarketSessionStatus('XRPUSD', sat);
assert.equal(st.isOpen, false);
assert.equal(st.reason, 'BROKER_DISABLED');
assert.match(st.labelId, /Dinonaktifkan broker Exness/);
assert.equal(getMarketSessionStatus('BTCUSD', sat).isOpen, true);
assert.equal(getMarketSessionStatus('ETHUSDT', sat).isOpen, true);
const botText = buildBotHumanStatus({
  language: 'id', context: 'active', symbol: 'XRPUSD', botType: 'SCALPING',
  openPositions: [], marketOpen: false, marketReason: 'BROKER_DISABLED',
});
assert.match(botText, /dinonaktifkan broker Exness, hanya BTC\/ETH/);
assert.doesNotMatch(botText, /tutup akhir pekan/);

// Pengetahuan chat jujur.
assert.match(buildFeatureKnowledge(), /Crypto 24\/7 HANYA BTCUSD dan ETHUSD/);
assert.match(answerFeatureQuestion('crypto apa aja?') || '', /dinonaktifkan broker Exness/);

console.log('cryptoBtcEth ok');
