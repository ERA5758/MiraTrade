import assert from 'node:assert/strict';
import {
  buildAutopilotAllPairsContext,
  buildAutopilotSystemPrompt,
  correctAutopilotHoldWhenCandidateQualifies,
  sanitizeAutopilotPreset,
  sanitizeAutopilotReason,
  DEFAULT_AUTOPILOT_PRESET,
} from './autopilot.ts';

// Aktivasi EA != open posisi (pengguna 2 Jan 2027): BTC skor 89
// ambang 70 sideways cocok tetapi harga tengah range tetap EA aktif
// menunggu sinyal; hold Astra dikoreksi server.
const preset = sanitizeAutopilotPreset({
  ...DEFAULT_AUTOPILOT_PRESET,
  pattern: 'optimal',
  patternChosen: true,
  categories: ['SIDEWAYS', 'BREAKOUT', 'REVERSAL', 'PENERUSAN'],
});
const scan = (over = {}) => ({
  symbol: 'BTCUSD', regime: 'SIDEWAYS', regimeLabel: 'Sideways / Range',
  direction: 'NETRAL', confidenceScore: 70, summary: 'x',
  suitableCategories: [{ category: 'Sideways', eaNames: [], reason: 'r' }],
  avoidCategories: [], sourceLabel: 'broker',
  price: 46953.27, activationScore: 89,
  activationScoreParts: { regimeFit: 30, position: 9, m5Confirm: 20, adxVol: 15, specRisk: 10 },
  activationScoreMissing: ['posisi harga belum di tepi range/level asli (9/25)'],
  ...over,
});
const hold = {
  action: 'hold', symbol: 'BTCUSD',
  reason: 'Harga masih di antara support dan swing high, belum di tepi range sehingga entry ditunda.',
};
const corrected = correctAutopilotHoldWhenCandidateQualifies(hold, [scan()], preset, []);
assert.equal(corrected.corrected, true);
assert.equal(corrected.decision.action, 'activate');
assert.equal(corrected.decision.symbol, 'BTCUSD');
assert.ok(corrected.decision.strategyId, 'EA sideways dipilih');
assert.match(corrected.decision.reason, /menunggu sinyal entry/);
assert.match(corrected.decision.reason, /89\/100 melewati ambang 70/);

// Skor 67 di bawah ambang 70: hold tetap hold.
const low = correctAutopilotHoldWhenCandidateQualifies(
  hold, [scan({ symbol: 'ETHUSD', activationScore: 67 })], preset, []
);
assert.equal(low.corrected, false);
assert.equal(low.decision.action, 'hold');

// Risiko spek nol (melewati batas preset): tidak dikoreksi.
const risky = correctAutopilotHoldWhenCandidateQualifies(
  hold,
  [scan({ activationScoreParts: { regimeFit: 30, position: 25, m5Confirm: 20, adxVol: 15, specRisk: 0 } })],
  preset, []
);
assert.equal(risky.corrected, false);

// Kategori tidak cocok: tidak dikoreksi.
const noCat = correctAutopilotHoldWhenCandidateQualifies(
  hold, [scan({ suitableCategories: [] })], preset, []
);
assert.equal(noCat.corrected, false);

// BTC candle basi label tertinggal; SOL/BNB dinonaktifkan broker.
const ctx = buildAutopilotAllPairsContext([
  { symbol: 'BTCUSD', marketClosed: true, dataAgeMinutes: 47 },
  { symbol: 'SOLUSD', marketClosed: true, dataAgeMinutes: 47 },
  { symbol: 'BNBUSD', marketClosed: true, dataAgeMinutes: 52 },
  { symbol: 'XAUUSD', marketClosed: true },
]);
assert.match(ctx, /BTCUSD: candle broker tertinggal\/belum terbaca \(candle terakhir 47 menit lalu\), crypto 24\/7 bukan pasar tutup/);
assert.match(ctx, /SOLUSD: dinonaktifkan broker Exness/);
assert.match(ctx, /BNBUSD: dinonaktifkan broker Exness/);
assert.match(ctx, /XAUUSD: pasar tutup/);
assert.doesNotMatch(sanitizeAutopilotReason('SOLUSD dan BNBUSD pasar tutup.', 'real'), /pasar tutup/);

// Prompt memuat aturan aktivasi != open posisi.
assert.match(buildAutopilotSystemPrompt('real', 'auto'), /AKTIVASI EA BUKAN OPEN POSISI/);
assert.match(buildAutopilotSystemPrompt('real', 'auto'), /BUKAN alasan hold/);

console.log('autopilotActivationSignal ok');
