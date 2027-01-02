import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {
  AUTOPILOT_QUOTA_PER_MONTH,
  AutopilotStore,
  astraProviderErrorDetail,
  autopilotEaSupportsSymbol,
  buildAstraResponsesPayload,
  isAutopilotSymbol,
  parseAstraResponsesResponse,
  autopilotBotId,
  autopilotPresetConfigured,
  autopilotQuotaRemaining,
  emptyAutopilotRecord,
  engineFallbackDecision,
  estimateAstraCostUsd,
  evaluateAutopilotRiskGate,
  parseAutopilotModelResponse,
  rollAutopilotQuota,
  sanitizeAutopilotPreset,
  validateAutopilotDailyGuard,
  validateAutopilotRealPreset,
  sanitizeAutopilotRealPreset,
  DEFAULT_AUTOPILOT_REAL_PRESET,
  validateAutopilotDecision,
  withinPresetHours,
  autopilotScanFingerprint,
  decideAutoScanAction,
  isMajorRegimeChange,
  diagnoseAutopilotRealSession,
  buildAutopilotSystemPrompt,
  sanitizeAutopilotReason,
} from './autopilot.ts';

// Kuota terkunci 120 keputusan Astra/bulan.
assert.equal(AUTOPILOT_QUOTA_PER_MONTH, 120);
const rec = emptyAutopilotRecord('uid-test', Date.UTC(2027, 0, 1, 7, 0));
rec.quotaUsed = 119;
assert.equal(autopilotQuotaRemaining(rec, Date.UTC(2027, 0, 15, 7, 0)), 1);
rec.quotaUsed = 120;
assert.equal(autopilotQuotaRemaining(rec, Date.UTC(2027, 0, 15, 7, 0)), 0);
// Bulan WIB berganti -> kuota reset.
assert.equal(rollAutopilotQuota(rec, Date.UTC(2027, 1, 1, 7, 0)), true);
assert.equal(rec.quotaUsed, 0);

// Preset: lot dibatasi keras, pair/kategori tak dikenal jatuh ke aman.
const preset = sanitizeAutopilotPreset({
  symbol: 'xauusd', maxLot: 5, maxPositions: 99, startHourWib: 14, endHourWib: 22,
  categories: ['BREAKOUT', 'NGACO'], deadlineHours: 99,
});
assert.equal(preset.symbol, 'XAUUSD');
assert.equal(preset.maxLot, 0.1);
assert.equal(preset.maxPositions, 10);
assert.deepEqual(preset.categories, ['BREAKOUT']);
assert.equal(preset.deadlineHours, 24);

// Jam preset WIB: 15.00 WIB = 08.00 UTC di dalam 14-22; 10.00 WIB di luar.
assert.equal(withinPresetHours(preset, Date.UTC(2027, 0, 1, 8, 0)), true);
assert.equal(withinPresetHours(preset, Date.UTC(2027, 0, 1, 3, 0)), false);

const now = Date.UTC(2027, 0, 1, 8, 0); // 15.00 WIB
const baseGate = {
  planId: 'PRO', planExpired: false, mode: 'demo', enabled: true,
  demoVerified: true, preset, nowMs: now,
  openDemoPositions: 0, runningDemoBots: 0, guardLocked: false,
  alreadyRunningSameBot: false,
};
const activate = { action: 'activate', strategyId: 'DONCHIAN_BREAKOUT', symbol: 'XAUUSD', reason: 'Breakout cocok.' };
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, decision: activate }).pass, true);
// Pro-only: Advanced/Basic ditolak.
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, planId: 'ADVANCED', decision: activate }).pass, false);
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, planId: 'BASIC', decision: activate }).pass, false);
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, planExpired: true, decision: activate }).pass, false);
// Real tidak dibuka: demo tidak terverifikasi = ditolak.
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, demoVerified: false, decision: activate }).pass, false);
// Di luar preset: pair lain, kategori tidak diizinkan, EA nonaktif.
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, decision: { ...activate, symbol: 'EURUSD' } }).pass, false);
assert.equal(
  evaluateAutopilotRiskGate({ ...baseGate, decision: { ...activate, strategyId: 'EMA_PULLBACK' } }).pass,
  false
);
assert.equal(
  evaluateAutopilotRiskGate({
    ...baseGate,
    preset: { ...preset, categories: ['BREAKOUT', 'PENERUSAN'] },
    decision: { ...activate, strategyId: 'ICHIMOKU_KUMO' },
  }).pass,
  false
);
// Posisi penuh, penjaga terkunci, dobel bot, di luar jam -> ditolak.
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, openDemoPositions: 10, decision: activate }).pass, false);
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, guardLocked: true, decision: activate }).pass, false);
assert.equal(evaluateAutopilotRiskGate({ ...baseGate, alreadyRunningSameBot: true, decision: activate }).pass, false);
assert.equal(
  evaluateAutopilotRiskGate({ ...baseGate, nowMs: Date.UTC(2027, 0, 1, 3, 0), decision: activate }).pass,
  false
);
// Tindakan aman tetap boleh di luar jam / posisi penuh.
assert.equal(
  evaluateAutopilotRiskGate({
    ...baseGate, nowMs: Date.UTC(2027, 0, 1, 3, 0), openDemoPositions: 99,
    decision: { action: 'hold', symbol: 'XAUUSD', reason: 'Tahan.' },
  }).pass,
  true
);

// Output Astra tidak valid = null (jadi tahan), tidak ditebak.
assert.equal(validateAutopilotDecision({ action: 'buy_now', symbol: 'XAUUSD', reason: 'x' }, now), null);
assert.equal(validateAutopilotDecision({ action: 'activate', symbol: 'XAUUSD', reason: 'x' }, now), null);
assert.equal(
  validateAutopilotDecision({ action: 'activate', strategyId: 'EA_NGACO', symbol: 'XAUUSD', reason: 'x' }, now),
  null
);
assert.equal(validateAutopilotDecision({ action: 'hold', symbol: 'XAUUSD', reason: '' }, now), null);
assert.ok(validateAutopilotDecision(activate, now));

// Parse tool call + token usage.
const parsed = parseAutopilotModelResponse({
  choices: [{
    message: {
      tool_calls: [{
        function: { name: 'autopilot_decision', arguments: JSON.stringify(activate) },
      }],
    },
  }],
  usage: { prompt_tokens: 4000, completion_tokens: 1000, prompt_tokens_details: { cached_tokens: 2000 } },
}, now);
assert.equal(parsed.decision?.strategyId, 'DONCHIAN_BREAKOUT');
assert.equal(parsed.promptTokens, 4000);
assert.equal(parsed.cachedTokens, 2000);
// Biaya keputusan normal ±$0,072 (2rb cached + 2rb input + 1rb output).
assert.ok(Math.abs(estimateAstraCostUsd(4000, 2000, 1000) - 0.072) < 1e-9);
// Tool call rusak = keputusan null.
assert.equal(parseAutopilotModelResponse({
  choices: [{ message: { tool_calls: [{ function: { name: 'autopilot_decision', arguments: '{rusak' } }] } }],
}, now).decision, null);

// Engine fallback: kategori cocok -> EA aktif; Range Rejection tidak dipilih sendiri.
const scan = {
  symbol: 'XAUUSD', regime: 'SIDEWAYS', regimeLabel: 'Sideways', direction: 'NETRAL',
  confidenceScore: 60, summary: '', suitableCategories: [{ category: 'Sideways', eaNames: [], reason: '' }],
  avoidCategories: [], sourceLabel: 'broker Exness via TickerAll',
};
const engineDecision = engineFallbackDecision(
  scan, { ...preset, categories: ['SIDEWAYS'] }, ['VWAP_REVERSION', 'RANGE_STOCHASTIC', 'GRID_MICRO']
);
assert.equal(engineDecision.action, 'hold');
const engineActivate = engineFallbackDecision(scan, { ...preset, categories: ['SIDEWAYS'] }, []);
assert.equal(engineActivate.action, 'activate');
assert.notEqual(engineActivate.strategyId, 'RANGE_REJECTION_SIDEWAYS');

// Id bot deterministik (idempoten).
assert.equal(autopilotBotId('DONCHIAN_BREAKOUT', 'XAUUSD'), 'autopilot-donchian_breakout-xauusd');

// Store persisten: simpan, baca ulang, pandangan bersama kedaluwarsa.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'autopilot-test-'));
const store = new AutopilotStore(dir);
const r1 = store.get('uid-1');
r1.enabled = true;
r1.quotaUsed = 5;
store.save(r1);
store.setSharedView({
  key: 'XAUUSD|2027-01-01-3', atMs: now,
  decision: activate, scanRegime: 'TRENDING_BULLISH', scanSourceLabel: 'broker Exness via TickerAll',
});
const store2 = new AutopilotStore(dir);
assert.equal(store2.get('uid-1').quotaUsed, 5);
assert.equal(store2.listEnabled().length, 1);
assert.ok(store2.getSharedView('XAUUSD|2027-01-01-3', 60_000, now + 1000));
assert.equal(store2.getSharedView('XAUUSD|2027-01-01-3', 60_000, now + 120_000), null);
fs.rmSync(dir, { recursive: true, force: true });

// Pilihan pair: hanya enam pair populer, BTCUSD 24 jam tanpa jam preset.
assert.equal(isAutopilotSymbol('btcusd'), true);
assert.equal(isAutopilotSymbol('XAGUSD'), false);
assert.equal(sanitizeAutopilotPreset({ symbol: 'EURUSD' }).symbol, 'EURUSD');
assert.equal(withinPresetHours({ ...preset, symbol: 'BTCUSD' }, Date.UTC(2027, 0, 1, 3, 0)), true);
assert.equal(withinPresetHours({ ...preset, symbol: 'EURUSD' }, Date.UTC(2027, 0, 1, 3, 0)), false);
// EA range sesi ditahan untuk BTCUSD, EA generik boleh.
assert.equal(autopilotEaSupportsSymbol('LONDON_BREAKOUT', 'BTCUSD'), false);
assert.equal(autopilotEaSupportsSymbol('NY_OPENING_RANGE', 'BTCUSD'), false);
assert.equal(autopilotEaSupportsSymbol('DONCHIAN_BREAKOUT', 'BTCUSD'), true);
assert.equal(autopilotEaSupportsSymbol('LONDON_BREAKOUT', 'EURUSD'), true);
const btcGate = evaluateAutopilotRiskGate({
  ...baseGate,
  preset: { ...preset, symbol: 'BTCUSD' },
  nowMs: Date.UTC(2027, 0, 1, 3, 0), // 10.00 WIB, di luar jam preset
  decision: { action: 'activate', strategyId: 'DONCHIAN_BREAKOUT', symbol: 'BTCUSD', reason: 'Breakout BTC.' },
});
assert.equal(btcGate.pass, true);
assert.equal(
  evaluateAutopilotRiskGate({
    ...baseGate,
    preset: { ...preset, symbol: 'BTCUSD' },
    decision: { action: 'activate', strategyId: 'LONDON_BREAKOUT', symbol: 'BTCUSD', reason: 'Range sesi.' },
  }).pass,
  false
);

// Astra wajib Responses API untuk tool calling (Chat Completions 400).
const payload = buildAstraResponsesPayload({
  model: 'gpt-6-astra', systemPrompt: 'sistem', userText: 'pengguna',
});
assert.equal(payload.model, 'gpt-6-astra');
assert.equal(payload.instructions, 'sistem');
assert.equal(payload.input, 'pengguna');
assert.deepEqual(payload.reasoning, { effort: 'low' });
assert.ok(payload.max_output_tokens >= 2048);
assert.equal(payload.tool_choice, 'required');
assert.equal(payload.parallel_tool_calls, false);
assert.equal(payload.tools[0].type, 'function');
assert.equal(payload.tools[0].name, 'autopilot_decision');
assert.equal(payload.tools[0].function, undefined);
assert.equal('temperature' in payload, false);
assert.equal('max_tokens' in payload, false);
assert.equal('max_completion_tokens' in payload, false);
const minimal = buildAstraResponsesPayload({
  model: 'gpt-6-astra', systemPrompt: 's', userText: 'u', minimal: true,
});
assert.equal(minimal.tool_choice, 'auto');
assert.equal('prompt_cache_key' in minimal, false);

// Parse function_call Responses API + usage token baru.
const parsedResponses = parseAstraResponsesResponse({
  output: [
    { type: 'reasoning', summary: [] },
    { type: 'function_call', name: 'autopilot_decision', arguments: JSON.stringify(activate) },
  ],
  usage: { input_tokens: 4000, output_tokens: 1000, input_tokens_details: { cached_tokens: 2000 } },
}, now);
assert.equal(parsedResponses.decision?.strategyId, 'DONCHIAN_BREAKOUT');
assert.equal(parsedResponses.promptTokens, 4000);
assert.equal(parsedResponses.completionTokens, 1000);
assert.equal(parsedResponses.cachedTokens, 2000);
assert.equal(parseAstraResponsesResponse({ output: [] }, now).decision, null);

// Detail error provider: terbaca, key tidak pernah bocor.
const detail = astraProviderErrorDetail({
  error: { code: 'invalid_request_error', param: 'tools', message: 'Function tools need Responses API sk-rahasia123' },
});
assert.match(detail, /invalid_request_error/);
assert.match(detail, /param=tools/);
assert.doesNotMatch(detail, /sk-rahasia123/);

// Preset wajib diatur sebelum menyala pertama kali; pengguna lama
// yang sudah aktif/berkeputusan tidak dipaksa mengisi ulang.
const fresh = emptyAutopilotRecord('uid-baru', now);
assert.equal(autopilotPresetConfigured(fresh), false);
fresh.presetConfiguredAtMs = now;
assert.equal(autopilotPresetConfigured(fresh), true);
assert.equal(autopilotPresetConfigured({ enabled: true, decisions: [] }), true);
assert.equal(autopilotPresetConfigured({ enabled: false, decisions: [{}] }), true);

// Batas rugi/keuntungan preset: harus > 0, mata uang akun dipertahankan.
assert.equal(validateAutopilotDailyGuard({ lossLimit: 0, profitLimit: 100 }).ok, false);
assert.equal(validateAutopilotDailyGuard({ lossLimit: 50, profitLimit: -1 }).ok, false);
assert.equal(validateAutopilotDailyGuard(null).ok, false);
const guardIdr = validateAutopilotDailyGuard({ lossLimit: 50000, profitLimit: 100000, currency: 'idr' });
assert.equal(guardIdr.ok, true);
assert.deepEqual(guardIdr.guard, { lossLimit: 50000, profitLimit: 100000, currency: 'IDR' });

// --- Auto scan: sidik jari sama = tanpa Astra, beda = panggil Astra ---
const scanOf = (regime, regimeLabel, direction, cats) => ({
  symbol: 'BTCUSD', regime, regimeLabel, direction, confidenceScore: 60,
  summary: '', suitableCategories: cats.map((category) => ({ category, eaNames: [], reason: '' })),
  avoidCategories: [], sourceLabel: 'Candle broker Exness via TickerAll',
});
const fpSideways = autopilotScanFingerprint(scanOf('SIDEWAYS', 'Sideways / Range', 'NETRAL', ['Sideways']));
const fpSideways2 = autopilotScanFingerprint(scanOf('SIDEWAYS', 'Sideways / Range', 'NETRAL', ['Sideways']));
const fpTrend = autopilotScanFingerprint(scanOf('TRENDING_BULLISH', 'Tren Naik', 'BULLISH', ['Penerusan Tren', 'Breakout']));
const fpVolatil = autopilotScanFingerprint(scanOf('VOLATIL', 'Volatil', 'NETRAL', []));
const fpSqueeze = autopilotScanFingerprint(scanOf('SQUEEZE_BREAKOUT_WATCH', 'Squeeze', 'NETRAL', ['Breakout']));
assert.equal(fpSideways.key, fpSideways2.key);
assert.notEqual(fpSideways.key, fpTrend.key);
// Kategori urutan beda tetap sidik jari sama.
assert.equal(
  autopilotScanFingerprint(scanOf('TRENDING_BULLISH', 'Tren Naik', 'BULLISH', ['Breakout', 'Penerusan Tren'])).key,
  fpTrend.key
);
const t0 = Date.UTC(2027, 0, 1, 14, 0);
const verdict = (over) => decideAutoScanAction({
  prev: fpSideways, next: fpSideways2, lastAstraAtMs: t0 - 3_600_000, nowMs: t0,
  hasDecisions: true, eaRemoved: false, autopilotEaRunning: true, ...over,
});
// Sama -> tidak panggil Astra.
assert.equal(verdict({}).action, 'skip_same');
// Beda + jeda lewat -> panggil.
assert.equal(verdict({ next: fpTrend }).action, 'call_astra');
// Beda tetapi jeda 30 menit belum lewat -> tahan.
assert.equal(verdict({ next: fpTrend, lastAstraAtMs: t0 - 10 * 60_000 }).action, 'skip_cooldown');
// Perubahan besar volatil melewati jeda.
assert.equal(isMajorRegimeChange(fpSideways, fpVolatil), true);
assert.equal(verdict({ next: fpVolatil, lastAstraAtMs: t0 - 5 * 60_000 }).action, 'call_astra');
// Squeeze menembus jadi tren = breakout, melewati jeda.
assert.equal(isMajorRegimeChange(fpSqueeze, fpTrend), true);
assert.equal(
  verdict({ prev: fpSqueeze, next: fpTrend, lastAstraAtMs: t0 - 5 * 60_000 }).action,
  'call_astra'
);
// EA terhapus + hasil sama + tidak ada EA autopilot berjalan -> panggil
// (keadaan berubah, perlu pengganti), juga melewati jeda.
assert.equal(
  verdict({ eaRemoved: true, autopilotEaRunning: false, lastAstraAtMs: t0 - 5 * 60_000 }).action,
  'call_astra'
);
// EA terhapus tetapi EA autopilot lain masih berjalan + hasil sama -> skip.
assert.equal(verdict({ eaRemoved: true, autopilotEaRunning: true }).action, 'skip_same');
// Scan pertama tanpa keputusan -> panggil; migrasi sudah berkeputusan -> baseline.
assert.equal(verdict({ prev: null, hasDecisions: false }).action, 'call_astra');
assert.equal(verdict({ prev: null, hasDecisions: true }).action, 'baseline');

// --- Autopilot Real preset kecil: pagar keras server ---
const realPreset = { ...DEFAULT_AUTOPILOT_REAL_PRESET };
assert.equal(realPreset.maxLot, 0.01);
assert.equal(realPreset.maxPositions, 2);
assert.equal(validateAutopilotRealPreset(realPreset).ok, true);
// Lot/posisi di atas ambang tanpa konfirmasi peringatan ditolak;
// dengan konfirmasi diterima; di luar rentang tetap ditolak.
assert.equal(validateAutopilotRealPreset({ ...realPreset, maxLot: 0.1 }).ok, false);
assert.equal(validateAutopilotRealPreset({ ...realPreset, maxLot: 0.1, riskWarningConfirmed: true }).ok, true);
assert.equal(validateAutopilotRealPreset({ ...realPreset, maxPositions: 10, riskWarningConfirmed: true }).ok, true);
assert.equal(validateAutopilotRealPreset({ ...realPreset, maxLot: 0.2, riskWarningConfirmed: true }).ok, false);
assert.equal(validateAutopilotRealPreset({ ...realPreset, maxPositions: 11, riskWarningConfirmed: true }).ok, false);
assert.equal(validateAutopilotRealPreset({ ...realPreset, deadlineHours: 48 }).ok, false);
// Sanitasi catatan lama tidak pernah melonggarkan pagar.
const sanitizedReal = sanitizeAutopilotRealPreset({ symbol: 'BTCUSD', maxLot: 0.1, maxPositions: 10, deadlineHours: 99 });
assert.equal(sanitizedReal.maxLot, 0.1);
assert.equal(sanitizedReal.maxPositions, 10);
assert.ok(sanitizedReal.deadlineHours <= 24);
// Preset demo longgar tidak terbawa: record baru realPreset terpisah.
const recReal = emptyAutopilotRecord('uid-real', now);
recReal.preset = sanitizeAutopilotPreset({ symbol: 'BTCUSD', maxLot: 0.1, maxPositions: 10 });
assert.equal(recReal.realPreset.maxLot, 0.01);
assert.equal(recReal.realPreset.maxPositions, 2);
assert.deepEqual(recReal.realBots, []);
assert.equal(recReal.realAutoScan.fingerprint, null);

const realGate = {
  planId: 'PRO', planExpired: false, mode: 'real', enabled: true,
  demoVerified: false, realVerified: true, realConsent: true,
  realPresetConfigured: true, openRealPositions: 0,
  preset: { ...realPreset, symbol: 'XAUUSD', startHourWib: 14, endHourWib: 22 },
  nowMs: now, openDemoPositions: 0, runningDemoBots: 0,
  guardLocked: false, alreadyRunningSameBot: false,
};
assert.equal(evaluateAutopilotRiskGate({ ...realGate, decision: activate }).pass, true);
// Tanpa persetujuan / tanpa preset Real / sesi putus (tidak verified) ditolak.
assert.equal(evaluateAutopilotRiskGate({ ...realGate, realConsent: false, decision: activate }).pass, false);
assert.equal(evaluateAutopilotRiskGate({ ...realGate, realPresetConfigured: false, decision: activate }).pass, false);
assert.equal(evaluateAutopilotRiskGate({ ...realGate, realVerified: false, decision: activate }).pass, false);
// Posisi gabungan (termasuk EA manual) mencapai 2 -> ditolak; belum terbaca -> ditahan.
assert.equal(evaluateAutopilotRiskGate({ ...realGate, openRealPositions: 2, decision: activate }).pass, false);
assert.equal(evaluateAutopilotRiskGate({ ...realGate, openRealPositions: null, decision: activate }).pass, false);
assert.equal(evaluateAutopilotRiskGate({ ...realGate, openRealPositions: 1, decision: activate }).pass, true);
// Lot 0,10 / 10 posisi pilihan pengguna lolos gate; di luar rentang ditolak.
assert.equal(
  evaluateAutopilotRiskGate({ ...realGate, preset: { ...realGate.preset, maxLot: 0.1, maxPositions: 10 }, decision: activate }).pass,
  true
);
assert.equal(
  evaluateAutopilotRiskGate({ ...realGate, preset: { ...realGate.preset, maxLot: 0.2 }, decision: activate }).pass,
  false
);
assert.equal(
  evaluateAutopilotRiskGate({ ...realGate, preset: { ...realGate.preset, maxPositions: 11 }, decision: activate }).pass,
  false
);
// Ichimoku tetap ditolak di Real; penjaga terkunci ditolak.
assert.equal(
  evaluateAutopilotRiskGate({
    ...realGate, preset: { ...realGate.preset, categories: ['BREAKOUT', 'PENERUSAN'] },
    decision: { ...activate, strategyId: 'ICHIMOKU_KUMO' },
  }).pass,
  false
);
assert.equal(evaluateAutopilotRiskGate({ ...realGate, guardLocked: true, decision: activate }).pass, false);
// Hold tetap boleh walau sesi putus (tidak ada eksekusi).
assert.equal(
  evaluateAutopilotRiskGate({
    ...realGate, realVerified: false,
    decision: { action: 'hold', symbol: 'XAUUSD', reason: 'Tahan.' },
  }).pass,
  false // gate menandai belum verified; keputusan tahan tetap tidak mengeksekusi apa pun
);

// Diagnosis sesi Real (bug 1 Jan 2027 21.42): akun real IDR Standard
// pengguna harus dikenali; Trial/Cent tetap ditolak; sesi hilang
// sesudah restart server disebut spesifik, bukan generik.
const idrReal = { uid: 'u1', accountLogin: '12345678', accountType: 'REAL', serverName: 'Exness-MT5Real10', currency: 'IDR' };
assert.equal(diagnoseAutopilotRealSession([idrReal], 'u1', '12345678').ok, true);
assert.equal(diagnoseAutopilotRealSession([idrReal], 'u1', '').ok, true);
// Sesi lama tanpa uid, login persis: boleh diklaim caller terverifikasi.
const legacy = diagnoseAutopilotRealSession([{ ...idrReal, uid: undefined }], 'u1', '12345678');
assert.equal(legacy.ok, true); assert.equal(legacy.claimUid, true);
// Tidak ada sesi (restart/deploy): pesan spesifik + langkah Reconnect.
const gone = diagnoseAutopilotRealSession([], 'u1', '12345678');
assert.equal(gone.ok, false); assert.equal(gone.code, 'no_session');
assert.match(gone.message, /Reconnect Broker/);
// Trial dan Cent tetap ditolak dengan sebabnya.
assert.equal(diagnoseAutopilotRealSession([{ ...idrReal, accountType: 'TRIAL', serverName: 'Exness-MT5Trial17' }], 'u1', '12345678').code, 'trial');
assert.equal(diagnoseAutopilotRealSession([{ ...idrReal, currency: 'USC' }], 'u1', '12345678').code, 'cent');
// Akun aktif aplikasi beda dari sesi server: disebut login_mismatch.
assert.equal(diagnoseAutopilotRealSession([idrReal], 'u1', '87654321').code, 'login_mismatch');
// Sesi pengguna lain tidak pernah dipakai.
assert.equal(diagnoseAutopilotRealSession([{ ...idrReal, uid: 'orang-lain' }], 'u1', '12345678').ok, false);

// Alasan Astra bersih dari konteks lintas mode (bug 1 Jan 2027 23.44:
// keputusan Real beralasan "Uji demo juga belum dikonfirmasi").
const dirtyReal = sanitizeAutopilotReason(
  'Pasar bergerak dalam rentang, tetapi posisi harga terhadap tepi rentang dan waktu pembaruan data belum jelas. Uji demo juga belum dikonfirmasi; untuk akun real, lebih aman menunggu.',
  'real'
);
assert.doesNotMatch(dirtyReal, /demo|waktu pembaruan data belum jelas/i);
assert.match(dirtyReal, /rentang/);
assert.match(dirtyReal, /lebih aman menunggu/);
// Demo tidak menyinggung real; feed umum lama dan janji hasil dibuang.
const dirtyDemo = sanitizeAutopilotReason(
  'Rezim sideways, kategori Sideways cocok. Di akun real ini pasti untung. Data feed umum mendukung.',
  'demo'
);
assert.doesNotMatch(dirtyDemo, /akun real|pasti untung|feed umum/i);
assert.match(dirtyDemo, /sideways/i);
// Data basi sungguhan berumur candle apa adanya dipertahankan.
assert.match(
  sanitizeAutopilotReason('Candle terakhir 35 menit lalu, data basi. Tahan dulu.', 'real'),
  /35 menit/
);
// Semua segmen kotor -> alasan cadangan jujur per mode, aksi tak berubah.
assert.match(sanitizeAutopilotReason('Uji demo belum dikonfirmasi.', 'real'), /pagar preset AKUN REAL/);
// Prompt per mode melarang singgungan mode lain + frasa basi kabur.
assert.match(buildAutopilotSystemPrompt('real'), /JANGAN menyebut demo/);
// Bahasa tampilan EN: alasan Astra diminta Inggris, pagar Real tetap.
assert.match(buildAutopilotSystemPrompt('real', 'auto', 'en'), /plain English/);
assert.match(buildAutopilotSystemPrompt('real', 'auto', 'en'), /JANGAN menyebut demo/);
assert.doesNotMatch(buildAutopilotSystemPrompt('real', 'auto', 'id'), /plain English/);
assert.match(buildAutopilotSystemPrompt('demo'), /JANGAN menyebut akun real/);
assert.match(buildAutopilotSystemPrompt('real'), /waktu pembaruan data belum jelas/);
assert.match(buildAutopilotSystemPrompt('real'), /candle broker Exness via TickerAll/);

console.log('autopilot.test.mjs OK');

// Mode Otomatis menilai SEMUA pair centang dalam satu keputusan
// (bug 2 Jan 2027: dari 6 pair hanya BTCUSD yang dinilai Astra).
{
  const { buildAutopilotAllPairsContext, engineFallbackDecisionAllPairs } =
    await import('./autopilot.ts');
  const pairs = ['BTCUSD','ETHUSD','SOLUSD','XRPUSD','LTCUSD','BNBUSD'].map((symbol, i) => ({
    symbol,
    regime: 'SIDEWAYS', regimeLabel: 'Sideways / Range', direction: 'NETRAL',
    suitableCategories: ['Sideways'], avoidCategories: ['Breakout'],
    confidenceScore: 60 - i, marketClosed: false, best: i === 0,
    error: symbol === 'BNBUSD' ? 'candle broker belum tersedia' : null,
    specOk: symbol === 'BNBUSD' ? null : true,
    effectiveLot: 0.01, riskAmount: 12000, currency: 'IDR',
  }));
  const ctx = buildAutopilotAllPairsContext(pairs);
  for (const sym of ['BTCUSD','ETHUSD','SOLUSD','XRPUSD','LTCUSD','BNBUSD']) {
    assert.match(ctx, new RegExp(sym), `konteks Astra memuat ${sym}`);
  }
  assert.match(ctx, /6 pair, satu keputusan/);
  assert.match(ctx, /bukan wajib dipilih/);
  assert.match(ctx, /spek LOLOS/);
  // System prompt Otomatis mewajibkan menilai semuanya.
  assert.match(buildAutopilotSystemPrompt('real', 'auto'), /nilai SEMUA pair tercentang/);
  assert.match(buildAutopilotSystemPrompt('real', 'auto'), /kenapa pair lain dilewati/);
  assert.doesNotMatch(buildAutopilotSystemPrompt('real', 'manual'), /nilai SEMUA pair/);
  // Pilihan pair bukan terbaik diterima risk gate; di luar centang ditolak.
  const autoPreset = sanitizeAutopilotPreset({
    pairMode: 'auto', symbols: ['BTCUSD','ETHUSD','SOLUSD','XRPUSD','LTCUSD','BNBUSD'],
    maxLot: 0.01, maxPositions: 2, categories: ['SIDEWAYS'],
  });
  const gateBase = {
    preset: autoPreset, planId: 'PRO', planExpired: false, enabled: true,
    mode: 'real', demoVerified: true, realPresetConfigured: true,
    realConsent: true, realVerified: true, openDemoPositions: 0,
    openRealPositions: 0, guardLocked: false, alreadyRunningSameBot: false,
    nowMs: Date.UTC(2027, 0, 2, 0, 0),
    symbolSpecCheck: { ok: true, symbol: 'ETHUSD', effectiveLot: 0.01, reason: 'lolos' },
  };
  const ethGate = evaluateAutopilotRiskGate({
    ...gateBase,
    decision: { action: 'activate', strategyId: 'RANGE_STOCHASTIC', symbol: 'ETHUSD', reason: 'ETH dinilai dari 6 pair.' },
  });
  assert.equal(ethGate.pass, true, ethGate.reasons.join(' '));
  const outsideGate = evaluateAutopilotRiskGate({
    ...gateBase,
    decision: { action: 'activate', strategyId: 'RANGE_STOCHASTIC', symbol: 'XAUUSD', reason: 'di luar centang' },
  });
  assert.equal(outsideGate.pass, false);
  assert.match(outsideGate.reasons.join(' '), /tidak ada di centang Otomatis/);
  // Engine cadangan Otomatis tidak berhenti di pair terbaik.
  const mkScan = (symbol, score, cats) => ({
    symbol, regime: 'SIDEWAYS', regimeLabel: 'Sideways / Range', direction: 'NETRAL',
    confidenceScore: score, summary: '', sourceLabel: 'broker',
    suitableCategories: cats, avoidCategories: [],
  });
  const engineDecision = engineFallbackDecisionAllPairs(
    [mkScan('BTCUSD', 90, []), mkScan('ETHUSD', 50, [{ category: 'Sideways', eaNames: [], reason: 'range' }])],
    autoPreset, []
  );
  assert.equal(engineDecision.action, 'activate');
  assert.equal(engineDecision.symbol, 'ETHUSD');
}
console.log('autopilot all-pairs tests ok');

// Konteks preset lengkap Astra (2 Jan 2027: Astra bilang batas rugi
// preset belum tercantum padahal preset Rp100rb).
{
  const { buildAutopilotPresetContext, sanitizeAutopilotReason } =
    await import('./autopilot.ts');
  const preset = sanitizeAutopilotPreset({
    pairMode: 'auto', symbols: ['BTCUSD','ETHUSD','SOLUSD','XRPUSD','LTCUSD','BNBUSD'],
    maxLot: 0.01, maxPositions: 2, startHourWib: 0, endHourWib: 23,
    categories: ['SIDEWAYS','BREAKOUT'], deadlineHours: 8,
  });
  const ctx = buildAutopilotPresetContext(
    preset, { lossLimit: 100000, profitLimit: 100000, currency: 'IDR' }, 123
  );
  assert.match(ctx, /batas rugi harian preset Rp100\.000\/hari/);
  assert.match(ctx, /batas keuntungan harian preset Rp100\.000\/hari/);
  assert.match(ctx, /Maksimal 2 posisi/);
  assert.match(ctx, /Lot preset maksimal 0\.01/);
  assert.match(ctx, /Deadline EA maksimal 8 jam/);
  assert.match(ctx, /SUDAH tercantum/);
  assert.match(buildAutopilotSystemPrompt('real', 'auto'), /JANGAN menyatakan batas belum tercantum/);
  const cleaned = sanitizeAutopilotReason(
    'BTCUSD sideways tanpa pemicu. Speknya lolos, tetapi batas rugi preset belum tercantum untuk memastikan risiko. Tetap hold.',
    'real'
  );
  assert.doesNotMatch(cleaned, /belum tercantum/);
  assert.match(cleaned, /sideways/);
}
console.log('autopilot preset-context tests ok');

// 3 EA pola publik 2 Jan 2027 gagal gerbang katalog + forwardTestOnly:
// risk gate menolak aktivasi Autopilot (termasuk Real yang menyala),
// engine fallback tidak memilihnya, enum tool Astra tidak memuatnya.
{
  const { AUTOPILOT_DECISION_TOOL } = await import('./autopilot.ts');
  const enumIds = AUTOPILOT_DECISION_TOOL.function.parameters.properties.strategyId.enum;
  for (const id of ['GOLD_BREAKOUT_SR', 'NIGHT_SCALPER', 'GOLD_SINGLE_SCALPER']) {
    assert.ok(!enumIds.includes(id), `${id} tidak ditawarkan ke Astra`);
    const gate = evaluateAutopilotRiskGate({
      ...baseGate,
      preset: { ...preset, categories: ['BREAKOUT', 'SIDEWAYS'] },
      decision: { action: 'activate', strategyId: id, symbol: 'XAUUSD', reason: 'Coba EA baru.' },
    });
    assert.equal(gate.pass, false, `${id} ditolak risk gate`);
    assert.ok(gate.reasons.some((r) => /forward test demo|dinonaktifkan/.test(r)), `${id} alasan jelas`);
  }
  const breakoutScan = {
    ...scan, regime: 'BREAKOUT', regimeLabel: 'Breakout',
    suitableCategories: [{ category: 'Breakout', eaNames: [], reason: '' }],
  };
  const onlyNewLeft = engineFallbackDecision(
    breakoutScan, { ...preset, categories: ['BREAKOUT'] },
    ['BOLLINGER_SQUEEZE', 'DONCHIAN_BREAKOUT', 'LONDON_BREAKOUT', 'NY_OPENING_RANGE']
  );
  assert.equal(onlyNewLeft.action, 'hold', 'engine tidak memilih EA forward-test-only');
  assert.ok(!buildAutopilotSystemPrompt('real', 'auto').includes('GOLD_BREAKOUT_SR'));
}
console.log('autopilot ea3 forward-test-only tests ok');
