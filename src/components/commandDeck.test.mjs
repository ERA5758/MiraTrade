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

test('scan semua pair: Otomatis mengikuti centang asli, label crypto USDT', async () => {
  const { buildCommandDeckScanPairs, commandDeckPairLabel } = await import('./commandDeck.ts');
  const pairs = buildCommandDeckScanPairs({
    pairMode: 'auto',
    symbols: ['BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSD', 'LTCUSD', 'BNBUSD'],
    symbol: 'BTCUSD',
  });
  assert.deepEqual(
    pairs.map((p) => p.label),
    ['BTCUSDT', 'ETHUSDT', 'SOLUSDT', 'XRPUSDT', 'LTCUSDT', 'BNBUSDT']
  );
  // Sebelum hasil scan server: rezim tidak dikarang.
  assert.ok(pairs.every((p) => !p.regimeLabel && !p.skippedReason));
  assert.equal(commandDeckPairLabel('XAUUSD'), 'XAUUSD');
  assert.equal(commandDeckPairLabel('EURUSD'), 'EURUSD');
  assert.equal(commandDeckPairLabel('BTCUSDTm'), 'BTCUSDT');
  // Manual tetap satu pair, duplikat centang dibuang urutan dipertahankan.
  assert.deepEqual(
    buildCommandDeckScanPairs({ pairMode: 'manual', symbols: ['BTCUSD', 'ETHUSD'], symbol: 'ETHUSD' }).map((p) => p.symbol),
    ['ETHUSD']
  );
  assert.deepEqual(
    buildCommandDeckScanPairs({ pairMode: 'auto', symbols: ['SOLUSD', 'BTCUSD', 'SOLUSD'] }).map((p) => p.symbol),
    ['SOLUSD', 'BTCUSD']
  );
});

test('rezim asli dan alasan dilewati dari radar server masuk panel', async () => {
  const { buildCommandDeckScanPairs } = await import('./commandDeck.ts');
  const pairs = buildCommandDeckScanPairs({
    pairMode: 'auto',
    symbols: ['BTCUSD', 'BNBUSD', 'XAUUSD'],
    radarPairs: [
      { symbol: 'BTCUSD', regimeLabel: 'Sideways / Range', best: true },
      { symbol: 'BNBUSD', error: 'candle broker kurang (12/220)' },
      { symbol: 'XAUUSD', marketClosed: true },
    ],
  });
  assert.equal(pairs[0].regimeLabel, 'Sideways / Range');
  assert.equal(pairs[0].best, true);
  assert.match(pairs[1].skippedReason, /candle broker kurang/);
  assert.match(pairs[2].skippedReason, /pasar tutup/);
});

test('urutan animasi scan dan label fase per pair', async () => {
  const {
    buildCommandDeckScanPairs,
    commandDeckActiveScanIndex,
    commandDeckScanDurationMs,
    commandDeckScanPhaseLabel,
    COMMAND_DECK_SCAN_STEP_MS,
  } = await import('./commandDeck.ts');
  const pairs = buildCommandDeckScanPairs({
    pairMode: 'auto',
    symbols: ['BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSD', 'LTCUSD', 'BNBUSD'],
  });
  assert.equal(commandDeckActiveScanIndex(0, 6), 0);
  assert.equal(commandDeckActiveScanIndex(COMMAND_DECK_SCAN_STEP_MS, 6), 1);
  assert.equal(commandDeckActiveScanIndex(COMMAND_DECK_SCAN_STEP_MS * 6, 6), -1);
  assert.equal(commandDeckScanDurationMs(6), COMMAND_DECK_SCAN_STEP_MS * 6);
  assert.ok(commandDeckScanDurationMs(11) < COMMAND_DECK_TIMEOUT_MS);
  assert.equal(commandDeckScanDurationMs(1), 1100);
  assert.equal(commandDeckScanPhaseLabel('scan', pairs, 2), 'AUTO SCAN · SOLUSDT');
  assert.equal(commandDeckScanPhaseLabel('astra', pairs, -1), 'ASTRA BERPIKIR · 6 PAIR DINILAI');
  assert.equal(commandDeckScanPhaseLabel('scan', pairs.slice(0, 1), 0), null);
});

// Animasi mini Analisis Live 3 TF, 10 detik PER pair (mockup v3).
{
  const { commandDeckTfIndex, commandDeckTfStepMs, commandDeckScanWaiting, commandDeckMiniDurationMs, commandDeckMiniPairIndex } = await import('./commandDeck.ts');
  assert.equal(commandDeckMiniDurationMs(6), 60000, '6 pair x 10 detik');
  assert.equal(commandDeckMiniPairIndex(0, 6), 0);
  assert.equal(commandDeckMiniPairIndex(10000, 6), 1, 'pair kedua mulai detik 10');
  assert.equal(commandDeckMiniPairIndex(60000, 6), -1);
  assert.equal(commandDeckTfIndex(0, 0, 6), 0, 'pair pertama H1 menyala');
  assert.equal(commandDeckTfIndex(commandDeckTfStepMs(6), 0, 6), 1, 'lalu M15');
  assert.equal(commandDeckTfIndex(commandDeckTfStepMs(6) * 2, 0, 6), 2, 'lalu M5');
  assert.equal(commandDeckTfIndex(0, 1, 6), -1, 'pair kedua belum mulai');
  assert.equal(commandDeckScanWaiting(61000, false, 6), true, 'lewat presentasi = menunggu jujur');
  assert.equal(commandDeckScanWaiting(30000, false, 6), false);
  assert.equal(commandDeckScanWaiting(11000, true), false);
  console.log('commandDeck TF H1/M15/M5 OK');
}
