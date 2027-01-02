import assert from 'node:assert/strict';
import {
  EA_CATEGORIES,
  EA_CATEGORY_BY_STRATEGY,
  countEaByCategory,
  eaCategoryLabel,
  eaBotTypeLabel,
  eaCategoryOf,
  filterEaByCategory,
} from './eaCategories.ts';
import { SCALPING_PRESETS } from './scalping.ts';

// Setiap EA katalog punya tepat satu kategori yang dikenal.
for (const preset of SCALPING_PRESETS) {
  const category = eaCategoryOf(preset.id);
  assert.ok(category, `${preset.id} belum punya kategori`);
  assert.ok(EA_CATEGORIES.some((c) => c.id === category.id));
}
assert.equal(Object.keys(EA_CATEGORY_BY_STRATEGY).length, SCALPING_PRESETS.length);
// Label category di preset sama dengan label menu kategori.
for (const preset of SCALPING_PRESETS) {
  assert.equal(preset.category, eaCategoryLabel(preset.id), preset.id);
}

// Daftar per kategori sesuai cara entry EA-nya.
const byCategory = (id) =>
  filterEaByCategory(SCALPING_PRESETS, id).map((p) => p.id).sort();
assert.deepEqual(byCategory('BREAKOUT'), [
  'BOLLINGER_SQUEEZE',
  'DONCHIAN_BREAKOUT',
  'GOLD_BREAKOUT_SR',
  'GOLD_SINGLE_SCALPER',
  'LONDON_BREAKOUT',
  'NY_OPENING_RANGE',
]);
assert.deepEqual(byCategory('SIDEWAYS'), [
  'GRID_MICRO',
  'NIGHT_SCALPER',
  'RANGE_REJECTION_SIDEWAYS',
  'RANGE_STOCHASTIC',
  'VWAP_REVERSION',
]);
assert.deepEqual(byCategory('REVERSAL'), ['CCI_EXTREME']);
assert.deepEqual(byCategory('PENERUSAN'), [
  'EMA_PULLBACK',
  'ICHIMOKU_KUMO',
  'KELTNER_PULLBACK',
  'MACD_ZERO',
  'SUPERTREND_MOMENTUM',
]);

// Jumlah per kategori menjumlah ke total katalog; 'ALL' tidak menyaring.
const counts = countEaByCategory(SCALPING_PRESETS);
assert.equal(
  counts.BREAKOUT + counts.SIDEWAYS + counts.REVERSAL + counts.PENERUSAN,
  SCALPING_PRESETS.length,
);
assert.equal(filterEaByCategory(SCALPING_PRESETS, 'ALL').length, SCALPING_PRESETS.length);

// Katalog aktif tanpa EA nonaktif tetap terhitung benar (mis. Ichimoku mati).
const active = SCALPING_PRESETS.filter((p) => p.id !== 'ICHIMOKU_KUMO');
assert.equal(countEaByCategory(active).PENERUSAN, counts.PENERUSAN - 1);
assert.equal(filterEaByCategory(active, 'PENERUSAN').length, counts.PENERUSAN - 1);

// Label jujur untuk ID tidak dikenal, tidak dikarang.
assert.equal(eaCategoryOf('TIDAK_ADA'), null);
assert.equal(eaCategoryLabel('DONCHIAN_BREAKOUT'), 'Breakout');
assert.equal(eaCategoryLabel('EMA_PULLBACK'), 'Penerusan Tren');
assert.equal(eaCategoryLabel('TIDAK_ADA'), 'Tanpa kategori');

// Setiap kategori punya penjelasan kapan cocok + kelemahan, dua bahasa.
for (const category of EA_CATEGORIES) {
  assert.ok(category.suitableWhen.length > 20, category.id);
  assert.ok(category.suitableWhenEn.length > 20, category.id);
  assert.ok(category.weakness.length > 10, category.id);
  assert.ok(category.weaknessEn.length > 10, category.id);
}

// Label kartu bot: EA preset dilabeli kategorinya, bukan botType mentah
// (kasus 1 Jan 2027 Range Rejection tampil GRID, VWAP tampil SCALPING).
assert.equal(
  eaBotTypeLabel({ botType: 'GRID', scalpingStrategyId: 'RANGE_REJECTION_SIDEWAYS' }),
  'Sideways',
);
assert.equal(
  eaBotTypeLabel({ botType: 'SCALPING', scalpingStrategyId: 'VWAP_REVERSION' }),
  'Sideways',
);
assert.equal(eaBotTypeLabel({ botType: 'GRID' }), 'GRID');
assert.equal(eaBotTypeLabel({ botType: 'CUSTOM' }), 'CUSTOM');

console.log('eaCategories.test.mjs: semua lulus');
