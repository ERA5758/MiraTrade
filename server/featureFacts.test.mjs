import assert from 'node:assert/strict';
import { answerFeatureQuestion, buildFeatureKnowledge, FEATURE_FACTS } from './featureFacts.ts';
import { AUTOPILOT_QUOTA_PER_MONTH, AUTOPILOT_SYMBOLS } from './autopilot.ts';
import { buildMiraSystemPrompt } from './miraAssistant.ts';

// Sumber kebenaran tunggal: fakta mengikuti konstanta fitur asli.
assert.equal(FEATURE_FACTS.autopilotQuotaPerMonth, AUTOPILOT_QUOTA_PER_MONTH);
assert.deepEqual([...FEATURE_FACTS.symbols], [...AUTOPILOT_SYMBOLS]);
assert.equal(FEATURE_FACTS.scanValidityMinutes, 60);
assert.equal(FEATURE_FACTS.schedulerCheckMinutes, 5);
assert.equal(FEATURE_FACTS.activeEaCount, 13);

const kb = buildFeatureKnowledge();
for (const needle of [
  'Rp49.000', 'Rp309.000', 'Rp590.000', 'Rp990.000',
  '120 keputusan Astra', 'GPT Astra 6', 'tanpa MCP',
  'Co-pilot', 'Autopilot Demo', 'Autopilot Real', 'lot pilihan pengguna 0,01-0,10',
  'posisi terbuka BERSAMAAN (bukan per hari)', 'persetujuan risiko AKUN REAL',
  '60 menit (1 jam)', 'tiap 5 menit', 'sidik jari',
  'ETHUSD', 'SOLUSD', 'XRPUSD', 'LTCUSD', 'BNBUSD',
  'cek spesifikasi simbol', 'Mira Belajar', '24 jam',
  'Command Deck', 'Kill-switch', 'candle broker Exness via TickerAll',
  'feed umum tidak dipakai', '13 EA aktif', 'Scanner', 'DayTrade', 'Challenge',
]) assert.ok(kb.includes(needle), `pengetahuan memuat: ${needle}`);
assert.ok(!/pasti profit|jaminan profit|winrate pasti/i.test(kb));

// Pertanyaan pengguna 1 Jan 2027 yang dulu dijawab "tidak tahu".
const scan = answerFeatureQuestion('Auto scan di auto pilot itu berapa menit sekali?');
assert.ok(scan.includes('60 menit (1 jam)'));
assert.ok(scan.includes('sidik jari'));
assert.ok(scan.includes('tidak dipanggil'));

assert.ok(answerFeatureQuestion('Kuota Astra berapa?').includes('120 keputusan'));
assert.ok(answerFeatureQuestion('Pair crypto apa saja?').includes('ETHUSD'));
assert.ok(answerFeatureQuestion('Autopilot Real aman nggak?').includes('0,01'));
assert.ok(answerFeatureQuestion('Harga paket Pro berapa?').includes('Rp990.000'));
assert.ok(answerFeatureQuestion('Ada janji profit?').includes('Tidak ada janji profit'));
assert.equal(answerFeatureQuestion('Buatkan bot EMA crossover'), null);
assert.equal(answerFeatureQuestion('halo mira'), null);

// Status pengguna sendiri read-only diteruskan apa adanya.
const status = 'Autopilot kamu AKTIF, mode Autopilot AKUN REAL, pair Otomatis dari centang BTCUSD/ETHUSD. Kuota Astra tersisa 112/120.';
assert.equal(answerFeatureQuestion('status autopilot saya?', status), status);

// Prompt sistem memuat pengetahuan baru + status pengguna.
const prompt = buildMiraSystemPrompt(
  { planId: 'PRO', subscriptionStatus: 'ACTIVE', expiresAtMs: null, connectedAccounts: 1, demoAccounts: 0, realAccounts: 1 },
  status
);
assert.ok(prompt.includes('AUTO SCAN Autopilot'));
assert.ok(prompt.includes(status));
console.log('featureFacts.test.mjs OK');
