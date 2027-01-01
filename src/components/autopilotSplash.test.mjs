import assert from 'node:assert/strict';
import test from 'node:test';
import {
  AUTOPILOT_SPLASH_MS,
  AUTOPILOT_SPLASH_REDUCED_MS,
  autopilotSplashDurationMs,
  autopilotSplashStatusText,
  shouldShowAutopilotSplash,
} from './autopilotSplash.ts';

const state = (overrides = {}) => ({
  enabled: true,
  mode: 'demo',
  preset: { symbol: 'BTCUSD' },
  quota: 120,
  quotaRemaining: 119,
  ...overrides,
});

test('splash hanya Pro dan sekali per sesi', () => {
  assert.equal(shouldShowAutopilotSplash('PRO', false), true);
  assert.equal(shouldShowAutopilotSplash('PRO', true), false);
  assert.equal(shouldShowAutopilotSplash('ADVANCED', false), false);
  assert.equal(shouldShowAutopilotSplash('BASIC', false), false);
});

test('durasi splash 2,2 detik, reduced-motion lebih singkat', () => {
  assert.equal(autopilotSplashDurationMs(false), AUTOPILOT_SPLASH_MS);
  assert.equal(AUTOPILOT_SPLASH_MS, 2200);
  assert.equal(autopilotSplashDurationMs(true), AUTOPILOT_SPLASH_REDUCED_MS);
  assert.ok(AUTOPILOT_SPLASH_REDUCED_MS < AUTOPILOT_SPLASH_MS);
});

test('status asli: Autopilot Demo aktif + pair + kuota', () => {
  assert.equal(
    autopilotSplashStatusText(state(), false, 'id'),
    'Autopilot Demo aktif · BTCUSD · Astra 119/120'
  );
});

test('status asli: Co-pilot aktif', () => {
  assert.equal(
    autopilotSplashStatusText(state({ mode: 'copilot', preset: { symbol: 'EURUSD' } }), false, 'id'),
    'Co-pilot aktif · EURUSD · Astra 119/120'
  );
});

test('autopilot mati ditampilkan jujur, bukan aktif palsu', () => {
  assert.equal(
    autopilotSplashStatusText(state({ enabled: false }), false, 'id'),
    'Autopilot mati · BTCUSD · Astra 119/120'
  );
});

test('status belum termuat / gagal dibaca tidak mengarang', () => {
  assert.equal(autopilotSplashStatusText(null, false, 'id'), 'Memuat status…');
  assert.equal(autopilotSplashStatusText(null, true, 'id'), 'Status belum terbaca');
  assert.equal(autopilotSplashStatusText(null, false, 'en'), 'Loading status…');
});
