import assert from 'node:assert/strict';
import { translateUiText } from './runtimeTranslate.ts';

// Label akun + nominal: bahasa berubah, angka/mata uang tidak.
assert.equal(
  translateUiText('AKUN REAL · uang asli Rp500.000'),
  'REAL ACCOUNT · real money Rp500.000'
);
assert.equal(translateUiText('AKUN DEMO · uang virtual $10,185.43'), 'DEMO ACCOUNT · virtual money $10,185.43');
// Disclaimer akurat, tanpa janji profit.
assert.equal(
  translateUiText('Bukan saran investasi dan bukan janji profit.'),
  'Not investment advice and not a profit promise.'
);
assert.equal(
  translateUiText('Demo dulu, paham dulu, baru real.'),
  'Demo first, understand first, then go real.'
);
// Preset/angka/simbol pair tidak diubah.
assert.equal(
  translateUiText('Pengaturan bot: batas rugi harian Rp100.000, maks 2 posisi, lot terkunci 0,01 di XAUUSD'),
  'Bot settings: daily loss limit Rp100.000, max 2 position, locked lot 0,01 in XAUUSD'
);
// URL & email utuh.
assert.equal(
  translateUiText('Buka https://miratrade.biz.id atau kirim ke admin@miratrade.biz.id untuk bantuan'),
  'Open https://miratrade.biz.id or send to admin@miratrade.biz.id for help'
);
// Teks yang sudah Inggris praktis tidak berubah.
assert.equal(translateUiText('Real account · balance $100.00'), 'Real account · balance $100.00');
// Kapitalisasi dipertahankan.
assert.equal(translateUiText('SCAN PASAR'), 'MARKET SCAN');
assert.equal(translateUiText('Scan Pasar Mira'), 'Market scan Mira');
// Tanpa huruf: apa adanya.
assert.equal(translateUiText('101/120 · 84%'), '101/120 · 84%');

console.log('runtimeTranslate.test.mjs OK');
