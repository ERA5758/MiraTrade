import assert from 'node:assert/strict';
import {
  autopilotQuotaPacing,
  autopilotQuotaUsedToday,
  autopilotScanFingerprint,
  computeActivationScore,
  decideAutoScanAction,
  engineFallbackDecisionAllPairs,
  evaluateAutopilotRiskGate,
  sanitizeAutopilotPreset,
  validateAutopilotRealPreset,
  DEFAULT_AUTOPILOT_PRESET,
} from './autopilot.ts';
import { answerFeatureQuestion, buildFeatureKnowledge, FEATURE_FACTS } from './featureFacts.ts';

// Paket hemat kuota + skor aktivasi (persetujuan pengguna 2 Jan 2027):
// pacing ~4/hari cadangan momen penting, skor 0-100 ambang preset 70.

const jan2Wib = Date.UTC(2027, 0, 2, 3, 0); // 10.00 WIB
// Sisa 101 untuk 30 hari (2-31 Jan): anggaran ceil(101/30)=4, cadangan 1.
const pacing = autopilotQuotaPacing({ quotaRemaining: 101, usedToday: 0, nowMs: jan2Wib });
assert.equal(pacing.daysLeftInMonth, 30);
assert.equal(pacing.dailyBudget, 4);
assert.equal(pacing.reserve, 1);
assert.equal(pacing.routineLeftToday, 3);
assert.equal(pacing.loose, false);
// Awal bulan kuota penuh: longgar, anggaran dibatasi maks 6.
const loose = autopilotQuotaPacing({ quotaRemaining: 120, usedToday: 0, nowMs: Date.UTC(2027, 0, 1, 3, 0) });
assert.equal(loose.dailyBudget, 4);
assert.equal(loose.loose, false); // 120 tidak > 4*31
const veryLoose = autopilotQuotaPacing({ quotaRemaining: 60, usedToday: 5, nowMs: Date.UTC(2027, 0, 25, 3, 0) });
assert.equal(veryLoose.loose, true); // 60 > 4*7
assert.equal(veryLoose.dailyBudget, 6);
// Akhir bulan sisa sedikit: anggaran mengecil, tidak habis duluan.
const tight = autopilotQuotaPacing({ quotaRemaining: 10, usedToday: 0, nowMs: Date.UTC(2027, 0, 22, 3, 0) });
assert.equal(tight.dailyBudget, 1);
assert.equal(tight.routineLeftToday, 0);
// Kuota habis: anggaran 0.
assert.equal(autopilotQuotaPacing({ quotaRemaining: 0, usedToday: 4, nowMs: jan2Wib }).dailyBudget, 0);
// Terpakai hari ini hanya keputusan berkuota hari WIB yang sama.
assert.equal(autopilotQuotaUsedToday([
  { atMs: jan2Wib, quotaCharged: true },
  { atMs: jan2Wib - 3_600_000, quotaCharged: true },
  { atMs: jan2Wib - 24 * 3_600_000, quotaCharged: true },
  { atMs: jan2Wib, quotaCharged: false },
], jan2Wib), 2);

const scan = (over = {}) => ({
  symbol: 'BTCUSD', regime: 'SIDEWAYS', regimeLabel: 'Sideways / Range',
  direction: 'NETRAL', confidenceScore: 60, summary: 'x',
  suitableCategories: [{ category: 'Sideways', eaNames: [], reason: 'r' }],
  avoidCategories: [], sourceLabel: 'broker', ...over,
});
const prev = autopilotScanFingerprint(scan());
const nextSmall = autopilotScanFingerprint(scan({
  suitableCategories: [{ category: 'Sideways', eaNames: [], reason: 'r' }, { category: 'Reversal', eaNames: [], reason: 'r' }],
}));
const exhausted = autopilotQuotaPacing({ quotaRemaining: 101, usedToday: 3, nowMs: jan2Wib });
assert.equal(exhausted.routineLeftToday, 0);
// Rutin beda kecil + anggaran rutin habis: skip_pacing, Astra tidak dipanggil.
const skip = decideAutoScanAction({
  prev, next: nextSmall, lastAstraAtMs: jan2Wib - 3_600_000, nowMs: jan2Wib,
  hasDecisions: true, eaRemoved: false, autopilotEaRunning: false,
  pacing: exhausted, triggerKind: 'expiry',
});
assert.equal(skip.action, 'skip_pacing');
assert.match(skip.reason, /anggaran Astra rutin hari ini habis \(3\/4/);
assert.match(skip.reason, /cadangan 1/);
// Trigger harga terpicu + berubah bermakna: memakai cadangan, Astra dipanggil.
const nextMeaningful = autopilotScanFingerprint(scan({ regime: 'TRANSISI', regimeLabel: 'Transisi' }));
const trig = decideAutoScanAction({
  prev, next: nextMeaningful, lastAstraAtMs: jan2Wib - 3_600_000, nowMs: jan2Wib,
  hasDecisions: true, eaRemoved: false, autopilotEaRunning: false,
  pacing: exhausted, triggerKind: 'price_trigger',
});
assert.equal(trig.action, 'call_astra');
assert.equal(trig.important, true);
// Trigger terpicu tetapi hasil sama: tetap skip_same (kuota utuh).
assert.equal(decideAutoScanAction({
  prev, next: prev, lastAstraAtMs: jan2Wib - 3_600_000, nowMs: jan2Wib,
  hasDecisions: true, eaRemoved: false, autopilotEaRunning: false,
  pacing: exhausted, triggerKind: 'price_trigger',
}).action, 'skip_same');
// Perubahan besar volatil melewati pacing.
const vol = decideAutoScanAction({
  prev, next: autopilotScanFingerprint(scan({ regime: 'VOLATIL', regimeLabel: 'Volatil' })),
  lastAstraAtMs: jan2Wib - 3_600_000, nowMs: jan2Wib,
  hasDecisions: true, eaRemoved: false, autopilotEaRunning: false,
  pacing: exhausted, triggerKind: 'expiry',
});
assert.equal(vol.action, 'call_astra');
// EA hilang tanpa pengganti melewati pacing.
assert.equal(decideAutoScanAction({
  prev, next: prev, lastAstraAtMs: jan2Wib - 3_600_000, nowMs: jan2Wib,
  hasDecisions: true, eaRemoved: true, autopilotEaRunning: false,
  pacing: exhausted, triggerKind: 'ea_removed',
}).action, 'call_astra');
// Anggaran masih ada: rutin boleh.
assert.equal(decideAutoScanAction({
  prev, next: nextSmall, lastAstraAtMs: jan2Wib - 3_600_000, nowMs: jan2Wib,
  hasDecisions: true, eaRemoved: false, autopilotEaRunning: false,
  pacing, triggerKind: 'expiry',
}).action, 'call_astra');
// Tanpa pacing (jalur lama/manual tidak lewat sini): perilaku lama.
assert.equal(decideAutoScanAction({
  prev, next: nextSmall, lastAstraAtMs: jan2Wib - 3_600_000, nowMs: jan2Wib,
  hasDecisions: true, eaRemoved: false, autopilotEaRunning: false,
}).action, 'call_astra');

// --- Skor aktivasi ---
const strong = computeActivationScore({
  regime: 'SIDEWAYS', direction: 'NETRAL', confidenceScore: 80,
  suitableCategories: ['Sideways', 'Reversal'], allowedCategories: ['SIDEWAYS', 'REVERSAL'],
  price: 49000, levels: [{ price: 48950, kind: 'support', label: 'Support', timeframe: 'H1' }],
  rangePositionPct: 10, timeframeDirections: ['NETRAL', 'NETRAL', 'NETRAL'],
  timeframeRegimes: ['SIDEWAYS', 'SIDEWAYS', 'SIDEWAYS'],
  adx: 14, atrRatio: 0.9, specOk: true, riskAmount: 20000, lossLimit: 100000, spreadPrice: 5,
});
assert.ok(strong.score >= 85, `skor kuat ${strong.score}`);
assert.equal(strong.missing.length, 0);
const weak = computeActivationScore({
  regime: 'SIDEWAYS', direction: 'NETRAL', confidenceScore: 40,
  suitableCategories: ['Sideways'], allowedCategories: ['SIDEWAYS'],
  price: 49000, levels: [{ price: 47000, kind: 'support', label: 'Support', timeframe: 'H1' }],
  rangePositionPct: 50, timeframeDirections: ['NETRAL', 'BULLISH', 'BEARISH'],
  timeframeRegimes: ['TRANSISI', 'SIDEWAYS', 'TRANSISI'],
  adx: 28, atrRatio: 1.5, specOk: true, riskAmount: 90000, lossLimit: 100000, spreadPrice: 80,
});
assert.ok(weak.score < 70, `skor lemah ${weak.score}`);
assert.ok(weak.missing.some((m) => /posisi harga/.test(m)));
assert.ok(weak.missing.some((m) => /ADX/.test(m)));
// Volatil: rezim tidak cocok, skor rendah.
assert.ok(computeActivationScore({
  regime: 'VOLATIL', suitableCategories: [], price: 49000, adx: 40, atrRatio: 2.2, specOk: true,
}).score < 40);
// Spek belum lolos menekan komponen spek/risiko ke 0.
assert.equal(computeActivationScore({
  regime: 'SIDEWAYS', suitableCategories: ['Sideways'], specOk: false,
}).parts.specRisk, 0);

// Ambang preset: default 70, sanitasi 50-90, Real menolak di luar.
assert.equal(sanitizeAutopilotPreset({}).activationScoreThreshold, 70);
assert.equal(sanitizeAutopilotPreset({ activationScoreThreshold: 85 }).activationScoreThreshold, 85);
assert.equal(sanitizeAutopilotPreset({ activationScoreThreshold: 200 }).activationScoreThreshold, 90);
assert.equal(validateAutopilotRealPreset({
  maxLot: 0.01, maxPositions: 2, deadlineHours: 8, activationScoreThreshold: 40,
}).ok, false);
assert.equal(validateAutopilotRealPreset({
  maxLot: 0.01, maxPositions: 2, deadlineHours: 8, activationScoreThreshold: 75,
}).preset.activationScoreThreshold, 75);

// Risk gate menolak aktivasi di bawah ambang dengan alasan angka.
const preset = { ...DEFAULT_AUTOPILOT_PRESET, symbol: 'BTCUSD', symbols: ['BTCUSD'], startHourWib: 0, endHourWib: 23 };
const gateBase = {
  planId: 'PRO', planExpired: false, mode: 'demo', enabled: true,
  demoVerified: true, preset, nowMs: jan2Wib,
  openDemoPositions: 0, runningDemoBots: 0, guardLocked: false,
  alreadyRunningSameBot: false,
  decision: { action: 'activate', strategyId: 'RANGE_STOCHASTIC', symbol: 'BTCUSD', reason: 'x' },
};
const rejected = evaluateAutopilotRiskGate({
  ...gateBase, activationScore: 62, activationScoreMissing: ['posisi harga belum di tepi range/level asli (8/25)'],
});
assert.equal(rejected.pass, false);
assert.match(rejected.reasons.join(' '), /Skor aktivasi BTCUSD 62\/100 di bawah ambang presetmu 70/);
assert.match(rejected.reasons.join(' '), /posisi harga/);
assert.equal(evaluateAutopilotRiskGate({ ...gateBase, activationScore: 78 }).pass, true);
// Tahan tidak diblokir skor.
assert.equal(evaluateAutopilotRiskGate({
  ...gateBase, activationScore: 40,
  decision: { action: 'hold', symbol: 'BTCUSD', reason: 'tahan' },
}).pass, true);

// Engine cadangan: semua di bawah ambang = tahan menyebut skor tertinggi.
const engineHold = engineFallbackDecisionAllPairs([
  { ...scan(), activationScore: 62, activationScoreMissing: ['posisi harga belum di tepi range/level asli (8/25)'] },
  { ...scan({ symbol: 'ETHUSD' }), activationScore: 55, activationScoreMissing: [] },
], { ...preset, pairMode: 'auto', symbols: ['BTCUSD', 'ETHUSD'] }, []);
assert.equal(engineHold.action, 'hold');
assert.match(engineHold.reason, /skor aktivasi tertinggi BTCUSD 62\/100 \(ambang preset 70\)/);

// Pengetahuan chat dari konstanta yang sama.
assert.equal(FEATURE_FACTS.dailyQuotaTarget, 4);
assert.equal(FEATURE_FACTS.defaultActivationScore, 70);
assert.match(buildFeatureKnowledge(), /dipacing sekitar 4 keputusan\/hari/);
assert.match(buildFeatureKnowledge(), /skor aktivasi deterministik 0-100/);
assert.match(answerFeatureQuestion('skor aktivasi itu apa, kenapa tahan terus?'), /ambang presetmu \(default 70/);
assert.match(answerFeatureQuestion('kuota astra hematnya gimana?'), /dipacing sekitar 4 keputusan\/hari/);

console.log('autopilotQuotaScore ok');
