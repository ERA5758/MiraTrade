import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { orbitActiveEaIds, orbitServerActiveEaIds } from './orbitStatus.ts';
import { friendlyAutopilotError } from './autopilotError.ts';
import { formatPairPrice } from '../utils/priceFormat.ts';

// Regresi screenshot 2 Jan 2027 20.38 WIB: panel Mira Insting Hidup
// benar ETHUSDT Range Stochastic AKUN REAL 0 posisi EA aktif menunggu
// sinyal, tetapi Orbit menulis 0/13 EA. Tesis server berlaku harus
// menghitung 1 EA aktif walau posisi terbuka 0.
const presetIds = ['RANGE_STOCHASTIC', 'VWAP_REVERSION', 'GRID_MICRO'];
const server = orbitServerActiveEaIds({
  presetIds,
  isReal: true,
  serverMode: 'real',
  theses: [{ strategyId: 'RANGE_STOCHASTIC', status: 'berlaku', mode: 'real' }],
  runningStrategyIds: ['RANGE_STOCHASTIC'],
});
assert.deepEqual([...server], ['RANGE_STOCHASTIC']);
const active = orbitActiveEaIds({
  presetIds,
  localActiveIds: [],
  serverActiveIds: server,
  openEaIds: [],
});
assert.equal(active.size, 1);
assert.ok(active.has('RANGE_STOCHASTIC'));

// Tesis selesai/gugur dan mode lain tidak menyorot Orbit.
assert.equal(orbitServerActiveEaIds({
  presetIds, isReal: true, serverMode: 'real',
  theses: [{ strategyId: 'RANGE_STOCHASTIC', status: 'selesai', mode: 'real' }],
  runningStrategyIds: [],
}).size, 0);
assert.equal(orbitServerActiveEaIds({
  presetIds, isReal: false, serverMode: 'real',
  theses: [{ strategyId: 'RANGE_STOCHASTIC', status: 'berlaku', mode: 'real' }],
  runningStrategyIds: ['RANGE_STOCHASTIC'],
}).size, 0);
// Bot lokal + EA berposisi tetap terhitung, tanpa dobel.
assert.equal(orbitActiveEaIds({
  presetIds,
  localActiveIds: ['VWAP_REVERSION'],
  serverActiveIds: server,
  openEaIds: ['RANGE_STOCHASTIC', 'GRID_MICRO'],
}).size, 3);

// Header Orbit memakai hitungan EA aktif, bukan EA berposisi.
const orbitSrc = readFileSync(new URL('./MiraOrbitDashboard.tsx', import.meta.url), 'utf8');
assert.match(orbitSrc, /activeEaIdSet\.size\}\/13/);
assert.doesNotMatch(orbitSrc, /byEa\.map\.size\}\/13/);
assert.match(orbitSrc, /\/api\/autopilot\/status/);

// Harga trigger wajar per pair (SOL desimal panjang di screenshot).
assert.equal(formatPairPrice('SOLUSD', 57.78229230769231, 'id'), '57,78');
assert.equal(formatPairPrice('ETHUSD', 1543.123456, 'id'), '1.543,12');
assert.equal(formatPairPrice('BTCUSD', 49074.91, 'id'), '49.074,91');
assert.equal(formatPairPrice('XRPUSD', 0.623456, 'id'), '0,6235');
assert.equal(formatPairPrice('EURUSD', 1.0854321, 'id'), '1,08543');
assert.equal(formatPairPrice('USDJPY', 155.1234, 'id'), '155,123');

// Banner Failed to fetch tidak tampil mentah; pesan server jelas tetap.
assert.match(friendlyAutopilotError(new Error('Failed to fetch'), 'id'), /Koneksi ke server terputus/);
assert.doesNotMatch(friendlyAutopilotError(new Error('Failed to fetch'), 'id'), /Failed to fetch/);
assert.equal(friendlyAutopilotError(new Error('Preset belum tersimpan.'), 'id'), 'Preset belum tersimpan.');
const chatSrc = readFileSync(new URL('./MiraAssistantView.tsx', import.meta.url), 'utf8');
assert.match(chatSrc, /setApLocked\(false\);\s+setApError\(null\);/);

console.log('orbitStatus.test.mjs OK');
