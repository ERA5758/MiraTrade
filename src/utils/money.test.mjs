import assert from 'node:assert/strict';
import {
  formatMoney,
  formatMoneyAmount,
  formatUsdInAccountMoney,
  setActiveAccountCurrency,
  setUsdToActiveAccountRate,
  accountMoneyToUsd,
  setMoneyDisplayLanguage,
} from './money.ts';

// USD tetap seperti semula
setActiveAccountCurrency('USD');
assert.equal(formatMoney(500000), '$500,000.00');
assert.equal(formatMoney(100), '$100.00');
assert.equal(formatMoney(-1234.5), '-$1,234.50');
assert.equal(formatMoney(185.43, { signed: true }), '+$185.43');
assert.equal(formatMoney(0), '$0.00');

// IDR gaya Indonesia tanpa desimal
setActiveAccountCurrency('IDR');
assert.equal(formatMoney(500000), 'Rp500.000');
assert.equal(formatMoney(18600, { signed: true }), '+Rp18.600');
assert.equal(formatMoney(-75000), '-Rp75.000');
assert.equal(formatMoney(0), 'Rp0');
assert.equal(formatMoneyAmount(500000), '500.000');

// Eksplisit per akun mengalahkan mata uang aktif (kartu campuran)
assert.equal(formatMoney(198.41, { currency: 'USD' }), '$198.41');
assert.equal(formatMoney(500000, { currency: 'IDR' }), 'Rp500.000');

// Konversi nilai USD-inheren dengan kurs pasar
setUsdToActiveAccountRate(16000);
assert.equal(formatUsdInAccountMoney(3.125), 'Rp50.000');
assert.equal(accountMoneyToUsd(500000), 31.25);
// Tanpa kurs: jujur tampil USD, tidak mengarang
setUsdToActiveAccountRate(0);
assert.equal(formatUsdInAccountMoney(3.13), '$3.13');
assert.equal(accountMoneyToUsd(500000), null);

// Bahasa tampilan mengubah pemisah, mata uang tetap akun aktif.
setMoneyDisplayLanguage('en');
setActiveAccountCurrency('IDR');
assert.equal(formatMoney(500000), 'Rp500,000');
setActiveAccountCurrency('USD');
assert.equal(formatMoney(10185.43), '$10,185.43');
setMoneyDisplayLanguage('id');
assert.equal(formatMoney(10185.43), '$10.185,43');
setActiveAccountCurrency('IDR');
assert.equal(formatMoney(500000), 'Rp500.000');

setActiveAccountCurrency('USD');
console.log('money.test: semua tes lolos');
