import assert from 'node:assert/strict';
import {
  evaluateDailyMaxLoss,
  normalizeMaxLoss,
  wibDayKey,
  wibDayStartMs,
} from './dailyLoss.ts';

// Awal hari WIB: 31 Des 2026 00.30 WIB = 30 Des 17.30 UTC
const earlyWib = Date.UTC(2026, 11, 30, 17, 30);
assert.equal(wibDayKey(earlyWib), '2026-12-31');
assert.equal(wibDayStartMs(earlyWib), Date.UTC(2026, 11, 30, 17, 0));
// 30 Des 23.59 WIB masih hari sebelumnya
const lateWib = Date.UTC(2026, 11, 30, 16, 59);
assert.equal(wibDayKey(lateWib), '2026-12-30');
assert.equal(wibDayStartMs(lateWib), Date.UTC(2026, 11, 29, 17, 0));
// Reset hari: kunci berubah melewati tengah malam WIB
assert.notEqual(wibDayKey(lateWib), wibDayKey(earlyWib));

// IDR: batas Rp50.000, tertutup -30.000 + floating bot -20.000 = capai batas
let r = evaluateDailyMaxLoss({ maxLossEnabled: true, maxLoss: 50000 }, -30000, -20000);
assert.equal(r.hit, true);
assert.equal(r.dailyPnl, -50000);
assert.equal(r.limit, 50000);

// Belum capai: -49.999 belum berhenti
r = evaluateDailyMaxLoss({ maxLossEnabled: true, maxLoss: 50000 }, -30000, -19999);
assert.equal(r.hit, false);

// Floating positif menolong: tertutup -60.000 + floating +15.000 = -45.000 belum capai
r = evaluateDailyMaxLoss({ maxLossEnabled: true, maxLoss: 50000 }, -60000, 15000);
assert.equal(r.hit, false);
assert.equal(r.dailyPnl, -45000);

// USD: batas $50
r = evaluateDailyMaxLoss({ maxLossEnabled: true, maxLoss: 50 }, -20, -35);
assert.equal(r.hit, true);

// Nonaktif: toggle mati atau nominal 0 tidak pernah berhenti
assert.equal(evaluateDailyMaxLoss({ maxLossEnabled: false, maxLoss: 50000 }, -999999, 0).hit, false);
assert.equal(evaluateDailyMaxLoss({ maxLossEnabled: true, maxLoss: 0 }, -999999, 0).hit, false);
assert.equal(evaluateDailyMaxLoss({}, -999999, 0).hit, false);

// Normalisasi nominal
assert.equal(normalizeMaxLoss('50000'), 50000);
assert.equal(normalizeMaxLoss(-5), 0);
assert.equal(normalizeMaxLoss('abc'), 0);
assert.equal(normalizeMaxLoss(undefined), 0);

console.log('dailyLoss: semua tes lolos');
