import assert from 'node:assert/strict';
import test from 'node:test';
import {
  COMMAND_DECK_TIMEOUT_MS,
  commandDeckAlreadyActiveOutcome,
  commandDeckErrorOutcome,
  commandDeckOutcome,
  commandDeckTimeoutOutcome,
  eaDisplayName,
  shouldStartDecision,
} from './commandDeck.ts';

const decision = (overrides = {}) => ({
  status: 'executed',
  gatePass: true,
  gateReasons: [],
  source: 'astra',
  decision: {
    action: 'activate',
    strategyId: 'DONCHIAN_BREAKOUT',
    symbol: 'XAUUSD',
    reason: 'Rezim tren, breakout cocok.',
  },
  ...overrides,
});

test('Autopilot Demo lolos risk gate = AUTOPILOT AKTIF + nama EA asli', () => {
  const out = commandDeckOutcome(decision(), 'demo');
  assert.equal(out.kind, 'demo_active');
  assert.equal(out.tone, 'done');
  assert.equal(out.title, 'AUTOPILOT AKTIF');
  assert.equal(out.eaName, 'Mira Donchian Breakout');
  assert.match(out.detail, /jalan di akun demo XAUUSD/);
});

test('Co-pilot pending tidak diklaim jalan', () => {
  const out = commandDeckOutcome(decision({ status: 'pending_approval' }), 'copilot');
  assert.equal(out.kind, 'copilot_pending');
  assert.match(out.detail, /belum jalan/);
  assert.match(out.detail, /Setujui/);
});

test('risk gate menolak tampil merah dengan alasan asli, bukan sukses palsu', () => {
  const out = commandDeckOutcome(
    decision({ status: 'rejected', gatePass: false, gateReasons: ['Di luar jam aktif preset.'] }),
    'demo'
  );
  assert.equal(out.kind, 'rejected');
  assert.equal(out.tone, 'error');
  assert.match(out.detail, /Di luar jam aktif preset/);
  assert.match(out.detail, /Tidak ada EA yang diubah/);
});

test('tahan dan engine berlabel jujur, kuota tidak diklaim Astra', () => {
  const out = commandDeckOutcome(
    decision({
      status: 'held',
      source: 'engine',
      decision: { action: 'hold', symbol: 'BTCUSD', reason: 'Rezim belum jelas.' },
    }),
    'demo'
  );
  assert.equal(out.kind, 'held');
  assert.equal(out.eaName, undefined);
  assert.match(out.detail, /bukan Astra/);
});

test('keputusan kosong/status asing jadi error, bukan aktif', () => {
  assert.equal(commandDeckOutcome(null, 'demo').tone, 'error');
  assert.equal(commandDeckOutcome(decision({ status: 'aneh' }), 'demo').tone, 'error');
});

test('Ichimoku tidak punya nama tampilan EA terpilih', () => {
  assert.equal(eaDisplayName('ICHIMOKU_KUMO'), 'ICHIMOKU_KUMO');
  assert.equal(eaDisplayName(undefined), undefined);
  assert.equal(eaDisplayName('RANGE_REJECTION_SIDEWAYS'), 'Mira Range Rejection Sideways');
});

test('switch nyala hanya minta keputusan baru bila keputusan terakhir lama', () => {
  const now = 1_800_000_000_000;
  assert.equal(shouldStartDecision(null, now), true);
  assert.equal(shouldStartDecision(now - 5 * 60_000, now), false);
  assert.equal(shouldStartDecision(now - 31 * 60_000, now), true);
});

test('sudah aktif, error, dan timeout 30 detik pesannya jujur', () => {
  const active = commandDeckAlreadyActiveOutcome('demo', decision());
  assert.equal(active.title, 'AUTOPILOT AKTIF');
  assert.match(active.detail, /kuota Astra tidak dipotong/);
  assert.equal(commandDeckErrorOutcome('Server error (500)').tone, 'error');
  assert.equal(COMMAND_DECK_TIMEOUT_MS, 30_000);
  assert.match(commandDeckTimeoutOutcome().detail, /tetap|muncul di chat/);
});

test('label Command Deck mengikuti mode asli (Real bukan demo)', async () => {
  const { commandDeckModeDetail } = await import('./commandDeck.ts');
  assert.match(commandDeckModeDetail('real'), /Autopilot AKUN REAL · uang asli/);
  assert.doesNotMatch(commandDeckModeDetail('real'), /demo/i);
  assert.match(commandDeckModeDetail('demo'), /Autopilot Demo · akun demo saja/);
  assert.match(commandDeckModeDetail('copilot'), /menunggu persetujuanmu/);
});
