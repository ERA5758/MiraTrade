import assert from 'node:assert/strict';
import {
  backfillJournal,
  evaluateActivationNet,
  evaluateHoldMove,
  formatWeeklyReport,
  isWeeklyReportDue,
  journalEntryFromDecision,
  lessonsAstraContext,
  lessonsFromJournal,
  pickBestRadarPair,
  radarFingerprint,
  sanitizeJournal,
  scoreJournal,
  weeklyReportKey,
} from './autopilotLearning.ts';
import {
  DEFAULT_AUTOPILOT_PRESET,
  DEFAULT_AUTOPILOT_REAL_PRESET,
  evaluateAutopilotRiskGate,
  sanitizeAutopilotPreset,
  validateAutopilotRealPreset,
} from './autopilot.ts';

const H = 3_600_000;
const now = Date.UTC(2027, 0, 4, 1, 0); // Senin 08.00 WIB

function decision(id, atMs, action, symbol = 'BTCUSD', strategyId) {
  return {
    id, atMs, trigger: 'auto_scan', source: 'astra', mode: 'demo',
    decision: { action, symbol, strategyId, reason: 'uji' },
    gatePass: true, gateReasons: [], status: action === 'hold' ? 'held' : 'executed',
    executedBotId: strategyId ? `autopilot-${strategyId.toLowerCase()}-${symbol.toLowerCase()}` : undefined,
    scanRegime: 'SIDEWAYS', quotaCharged: true,
  };
}

// Jurnal: entri baru menunggu penilaian, backfill idempoten.
const j1 = journalEntryFromDecision(decision('d1', now - 25 * H, 'activate', 'BTCUSD', 'RANGE_STOCHASTIC'), { priceAtDecision: 100, regimeLabel: 'Sideways' });
assert.equal(j1.verdict, 'waiting');
assert.equal(j1.priceAtDecision, 100);
const backfilled = backfillJournal(
  [decision('d1', now - 25 * H, 'activate', 'BTCUSD', 'RANGE_STOCHASTIC'), decision('d0', now - 50 * H, 'hold')],
  [j1]
);
assert.equal(backfilled.length, 2);
assert.equal(backfilled[0].id, 'd0');
assert.equal(backfillJournal([decision('d0', now, 'hold')], backfilled).length, 2);
assert.equal(sanitizeJournal([{ id: 'x', atMs: 1, verdict: 'ngawur' }, null, { atMs: 2 }]).length, 1);
assert.equal(sanitizeJournal([{ id: 'x', atMs: 1, verdict: 'ngawur' }])[0].verdict, 'waiting');

// Penilaian Tahan: datar = benar, gerakan besar = terlewat.
assert.equal(evaluateHoldMove(100, 100.3).verdict, 'correct');
assert.equal(evaluateHoldMove(100, 102).verdict, 'wrong');
assert.equal(evaluateHoldMove(100, 98).verdict, 'wrong');
// Penilaian aktivasi: hasil bersih apa adanya per mata uang.
assert.equal(evaluateActivationNet(21000, 'IDR').verdict, 'correct');
assert.match(evaluateActivationNet(-18500, 'IDR').note, /Rp18\.500/);
assert.equal(evaluateActivationNet(-5, 'USD').verdict, 'wrong');

// Skor 7 hari + jujur saat belum ada penilaian.
const journal = [
  { ...j1, verdict: 'correct', netResult: 21000, netCurrency: 'IDR' },
  { ...journalEntryFromDecision(decision('d2', now - 30 * H, 'hold')), verdict: 'correct' },
  { ...journalEntryFromDecision(decision('d3', now - 30 * H, 'activate', 'XAUUSD', 'DONCHIAN_BREAKOUT')), verdict: 'wrong', netResult: -18500, netCurrency: 'IDR' },
  { ...journalEntryFromDecision(decision('d4', now - 2 * H, 'hold')), verdict: 'waiting' },
  { ...journalEntryFromDecision(decision('d5', now - 10 * 24 * H, 'hold')), verdict: 'correct' },
];
const score = scoreJournal(journal, now, 12, 120);
assert.equal(score.evaluated, 3);
assert.equal(score.correct, 2);
assert.equal(score.holdCorrect, 1);
assert.equal(score.waiting, 1);
assert.equal(score.netByCurrency.IDR, 2500);
assert.match(scoreJournal([], now, 0, 120).note, /Baru mulai belajar/);

// Pelajaran: pola berulang saja, konteks Astra ringkas.
const lessonJournal = [0, 1, 2].map((i) => ({
  ...journalEntryFromDecision(decision(`L${i}`, now - (30 + i) * H, 'activate', 'BTCUSD', 'RANGE_STOCHASTIC'), { regimeLabel: 'Sideways' }),
  verdict: 'correct', netResult: 1000, netCurrency: 'IDR',
}));
const lessons = lessonsFromJournal(lessonJournal);
assert.equal(lessons.length, 1);
assert.match(lessons[0].text, /3x tepat/);
assert.ok(lessonsAstraContext(lessonJournal).length <= 420);
assert.equal(lessonsFromJournal(journal).length, 1); // Tahan BTCUSD benar 2x = pola

// Radar: pair terbaik = pasar buka + kategori diizinkan; volatil dihukum.
function scan(symbol, regime, confidenceScore, cats, marketClosed = false) {
  return {
    scan: {
      symbol, regime, regimeLabel: regime, direction: 'NETRAL', confidenceScore,
      summary: '', suitableCategories: cats.map((category) => ({ category, eaNames: [], reason: '' })),
      avoidCategories: [], sourceLabel: 'broker', marketClosed,
    },
  };
}
const scans = [
  scan('BTCUSD', 'SIDEWAYS', 70, ['Sideways']),
  scan('XAUUSD', 'VOLATIL', 90, ['Breakout']),
  scan('EURUSD', 'TRENDING_BULLISH', 95, ['Penerusan Tren'], true),
  scan('GBPUSD', 'SIDEWAYS', 60, ['Sideways']),
];
assert.equal(pickBestRadarPair(scans, ['SIDEWAYS', 'BREAKOUT', 'PENERUSAN']), 'BTCUSD');
assert.equal(pickBestRadarPair(scans, ['REVERSAL']), null);

// Sidik jari radar gabungan: sama persis = sama, satu pair berubah = beda.
const pairs = [
  { symbol: 'BTCUSD', regime: 'SIDEWAYS', regimeLabel: 'Sideways', direction: 'NETRAL', suitableCategories: ['Sideways'], confidenceScore: 70, marketClosed: false, best: true, error: null },
  { symbol: 'XAUUSD', regime: null, regimeLabel: null, direction: null, suitableCategories: [], confidenceScore: null, marketClosed: true, best: false, error: null },
];
const fp1 = radarFingerprint(pairs, scans[0].scan);
assert.equal(fp1.key, radarFingerprint(pairs, scans[0].scan).key);
const pairsChanged = [{ ...pairs[0], regime: 'TRENDING_BULLISH' }, pairs[1]];
assert.notEqual(fp1.key, radarFingerprint(pairsChanged, scans[0].scan).key);

// Preset radar default mati; perilaku lama tidak berubah.
assert.equal(DEFAULT_AUTOPILOT_PRESET.radarMode, false);
assert.equal(DEFAULT_AUTOPILOT_REAL_PRESET.radarMode, false);
assert.equal(sanitizeAutopilotPreset({ symbol: 'BTCUSD' }).radarMode, false);
assert.equal(sanitizeAutopilotPreset({ symbol: 'BTCUSD', radarMode: true }).radarMode, true);
const realChecked = validateAutopilotRealPreset({
  symbol: 'BTCUSD', maxLot: 0.01, maxPositions: 1, startHourWib: 0, endHourWib: 23,
  categories: ['SIDEWAYS'], deadlineHours: 24, radarMode: true,
});
assert.equal(realChecked.ok, true);
assert.equal(realChecked.preset.radarMode, true);
assert.equal(realChecked.preset.maxLot, 0.01);

// Risk gate radar: pair lain boleh, pagar posisi tetap; tanpa radar ditolak.
const gateBase = {
  planId: 'PRO', planExpired: false, mode: 'real', enabled: true, demoVerified: true,
  realVerified: true, realConsent: true, realPresetConfigured: true, openRealPositions: 0,
  nowMs: now, openDemoPositions: 0, runningDemoBots: 0, guardLocked: false, alreadyRunningSameBot: false,
  decision: { action: 'activate', strategyId: 'RANGE_STOCHASTIC', symbol: 'GBPUSD', reason: 'uji' },
};
const radarPreset = { ...realChecked.preset, categories: ['SIDEWAYS', 'BREAKOUT', 'REVERSAL', 'PENERUSAN'] };
assert.equal(evaluateAutopilotRiskGate({ ...gateBase, preset: radarPreset }).pass, true);
assert.equal(evaluateAutopilotRiskGate({ ...gateBase, preset: { ...radarPreset, pairMode: 'manual', symbols: ['BTCUSD'], radarMode: false } }).pass, false);
assert.equal(
  evaluateAutopilotRiskGate({ ...gateBase, preset: radarPreset, openRealPositions: 1 }).pass,
  false,
  'maks 1 posisi preset pengguna tetap pagar di radar'
);

// Laporan mingguan: Senin 08.00 WIB, idempoten per minggu.
assert.equal(weeklyReportKey(now), '2027-01-04');
assert.equal(isWeeklyReportDue(now, undefined), true);
assert.equal(isWeeklyReportDue(now, '2027-01-04'), false);
assert.equal(isWeeklyReportDue(now - 24 * H, undefined), false);
const report = formatWeeklyReport({ score, lessons, mode: 'real' });
assert.match(report, /AKUN REAL/);
assert.match(report, /2 dari 3 tepat/);
assert.match(report, /bukan janji profit/);

// Pelajaran Astra disaring per mode: jurnal demo tidak masuk konteks
// keputusan Real dan sebaliknya (konteks lintas mode dibuang).
assert.equal(lessonsAstraContext(lessonJournal, 'real'), '');
assert.match(lessonsAstraContext(lessonJournal, 'demo'), /Range Stochastic/);
const realLessonJournal = lessonJournal.map((j) => ({ ...j, mode: 'real' }));
assert.match(lessonsAstraContext(realLessonJournal, 'real'), /Range Stochastic/);
assert.equal(lessonsAstraContext(realLessonJournal, 'demo'), '');

console.log('autopilotLearning.test.mjs OK');

// Jurnal mode Otomatis mencatat semua pair yang dinilai.
{
  const { journalEntryFromDecision, sanitizeJournal } = await import('./autopilotLearning.ts');
  const entry = journalEntryFromDecision(
    {
      id: 'dec-allpairs', atMs: 1, mode: 'real', source: 'astra', status: 'held',
      scanRegime: 'SIDEWAYS',
      decision: { action: 'hold', symbol: 'ETHUSD', reason: 'nilai 6 pair' },
    },
    {
      evaluatedSymbols: ['BTCUSD','ETHUSD','SOLUSD','XRPUSD','LTCUSD','DOGEUSD'],
      pairAssessmentSummary: 'Penilaian SEMUA pair centangmu (6 pair)',
    }
  );
  assert.equal(entry.symbol, 'ETHUSD');
  assert.equal(entry.evaluatedSymbols.length, 6);
  const restored = sanitizeJournal([entry]);
  assert.deepEqual(restored[0].evaluatedSymbols, entry.evaluatedSymbols);
  assert.match(restored[0].pairAssessmentSummary, /6 pair/);
}
console.log('autopilotLearning all-pairs journal tests ok');
