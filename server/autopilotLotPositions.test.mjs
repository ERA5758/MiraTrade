// Lot + maks posisi pilihan pengguna dengan peringatan (2 Jan 2027).
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {
  autopilotEffectiveMaxPositions, autopilotGridMaxLayers,
  evaluateAutopilotRiskGate, evaluateAutopilotSymbolSpec,
  sanitizeAutopilotRealPreset, validateAutopilotRealPreset,
} from './autopilot.ts';
import { answerFeatureQuestion, buildFeatureKnowledge } from './featureFacts.ts';

const base = { symbol:'BTCUSD', maxLot:0.01, maxPositions:2, deadlineHours:8, categories:['SIDEWAYS'] };
// Tanpa konfirmasi ditolak simpan.
let v = validateAutopilotRealPreset({ ...base, maxLot:0.05, maxPositions:5 });
assert.equal(v.ok, false); assert.match(v.error, /Saya paham risikonya/);
// Dengan konfirmasi diterima apa adanya.
v = validateAutopilotRealPreset({ ...base, maxLot:0.05, maxPositions:5, riskWarningConfirmed:true });
assert.equal(v.ok, true, v.error);
assert.equal(v.preset.maxLot, 0.05); assert.equal(v.preset.maxPositions, 5);
assert.ok(v.preset.riskWarningConfirmedAtMs > 0);
assert.equal(autopilotEffectiveMaxPositions(v.preset), 5);
assert.equal(autopilotGridMaxLayers(v.preset), 5);
// Migrasi preset lama tidak berubah.
const mig = sanitizeAutopilotRealPreset({ ...base, maxPositions:1 });
assert.equal(mig.maxLot, 0.01); assert.equal(mig.maxPositions, 1);
// Gate: 4 posisi gabungan terbuka, batas preset 5 -> lolos; 5 -> ditolak.
const gateBase = { planId:'PRO', planExpired:false, mode:'real', enabled:true,
  demoVerified:false, realVerified:true, realConsent:true, realPresetConfigured:true,
  nowMs:Date.UTC(2027,0,2,3,0), openDemoPositions:0, runningDemoBots:0,
  guardLocked:false, alreadyRunningSameBot:false, activationScore:90, preset:v.preset,
  decision:{ action:'activate', strategyId:'RANGE_STOCHASTIC', symbol:'BTCUSD', reason:'x' } };
assert.equal(evaluateAutopilotRiskGate({ ...gateBase, openRealPositions:4 }).pass, true);
const full = evaluateAutopilotRiskGate({ ...gateBase, openRealPositions:5 });
assert.equal(full.pass, false); assert.match(full.reasons.join(' '), /bersamaan/);
// Risiko lot efektif melewati batas rugi harian tetap ditolak walau lot pilihan pengguna.
const spec = { brokerSymbol:'BTCUSDTm', contractSize:1, volumeMin:0.01, volumeStep:0.01, tickValue:0.01, tickSize:0.01, spreadPrice:1 };
const over = evaluateAutopilotSymbolSpec({ symbol:'BTCUSD', spec, presetLot:0.05, lossLimit:100000, currency:'IDR', mode:'real' });
assert.equal(over.effectiveLot, 0.05);
assert.equal(over.ok, false); assert.match(over.reason, /melewati batas rugi harian/);
const fits = evaluateAutopilotSymbolSpec({ symbol:'BTCUSD', spec, presetLot:0.05, lossLimit:1000000, currency:'IDR', mode:'real' });
assert.equal(fits.ok, true, fits.reason);
// Label + pengetahuan.
const ui = fs.readFileSync(new URL('../src/components/MiraAssistantView.tsx', import.meta.url), 'utf8');
assert.match(ui, /Maksimal posisi terbuka bersamaan \(bukan per hari\)/);
assert.match(ui, /Saya paham risikonya/);
assert.ok(!ui.includes('lot terkunci 0,01'));
assert.match(buildFeatureKnowledge(), /BERSAMAAN \(bukan per hari\)/);
assert.match(answerFeatureQuestion('lot real bisa dinaikkan?'), /0,01-0,10/);
console.log('autopilotLotPositions ok');
