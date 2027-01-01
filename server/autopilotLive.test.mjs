import assert from 'node:assert/strict';
import { buildAutopilotLiveView, emptyAutopilotRecord } from './autopilot.ts';

const now = Date.UTC(2027, 0, 1, 14, 0, 0);
const rec = emptyAutopilotRecord('uid-rahasia', now);
rec.enabled = true;
rec.mode = 'demo';
rec.preset.symbol = 'BTCUSD';
rec.quotaMonth = '2027-01';
rec.quotaUsed = 5;
rec.autoScan = {
  fingerprint: { symbol: 'BTCUSD', regime: 'SIDEWAYS', regimeLabel: 'Sideways / Range', direction: 'netral', suitableCategories: ['sideways'], key: 'k' },
  lastScanAtMs: now - 60000,
  nextScanAtMs: now + 3540000,
  lastTrigger: 'schedule',
  astraCalled: false,
  note: 'Scan 21.00 WIB · Hasil sama (Sideways / Range, kategori cocok sideways), Astra tidak dipanggil. Scan berikutnya 22.00 WIB.',
  sourceLabel: 'Candle broker Exness via TickerAll',
  knownBotIds: ['autopilot-range_stochastic-btcusd'],
};
rec.decisions.push({
  id: 'd1', atMs: now - 3600000, trigger: 'auto_scan', source: 'astra', mode: 'demo',
  decision: { action: 'activate', strategyId: 'RANGE_STOCHASTIC', symbol: 'BTCUSD', reason: 'Pasar sideways.' },
  gatePass: true, gateReasons: [], status: 'executed', quotaCharged: true, scanRegime: 'SIDEWAYS',
});
const view = buildAutopilotLiveView(rec, [{ name: 'Autopilot · Mira Range Stochastic', symbol: 'BTCUSD', strategyId: 'RANGE_STOCHASTIC', activeUntilMs: now + 86400000 }], now);
assert.equal(view.enabled, true);
assert.equal(view.accountLabel, 'AKUN DEMO');
assert.equal(view.symbol, 'BTCUSD');
assert.equal(view.quotaRemaining, 115);
assert.equal(view.autoScan.fingerprintVerdict, 'sama');
assert.equal(view.autoScan.astraCalled, false);
assert.equal(view.runningBots[0].strategyId, 'RANGE_STOCHASTIC');
assert.equal(view.lastDecision.action, 'activate');
assert.equal(view.lastDecision.gatePass, true);
const json = JSON.stringify(view);
assert.ok(!json.includes('uid-rahasia'), 'uid tidak boleh bocor');
assert.ok(!/realAccountLogin|promptTokens|estimatedCost/.test(json), 'data sensitif tidak boleh bocor');

// Mode Real: label jujur + scan Real terpisah
rec.mode = 'real';
rec.realPreset.symbol = 'XAUUSD';
rec.realAutoScan = { ...rec.autoScan, astraCalled: true, note: 'Hasil berubah; Astra dipanggil.' };
const realView = buildAutopilotLiveView(rec, [], now);
assert.equal(realView.accountLabel, 'AKUN REAL');
assert.equal(realView.symbol, 'XAUUSD');
assert.equal(realView.autoScan.fingerprintVerdict, 'beda');

// Belum pernah scan/keputusan: null jujur, bukan karangan
const fresh = buildAutopilotLiveView(emptyAutopilotRecord('x', now), [], now);
assert.equal(fresh.enabled, false);
assert.equal(fresh.autoScan.lastScanAtMs, null);
assert.equal(fresh.lastDecision, null);
console.log('autopilotLive.test.mjs OK');
