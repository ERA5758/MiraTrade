import assert from 'node:assert/strict';
import {
  buildOrbitTalkSegments,
  buildScanTalkSegments,
  estimateSegmentMs,
  findPresetByEaName,
} from './miraTalkSegments.ts';

// Fixture angka asli contoh: 1 EA open BUY, 1 aktif, 1 off, 1 lewat deadline.
const orbit = buildOrbitTalkSegments({
  language: 'id',
  balanceText: 'Rp500.000',
  equityText: 'Rp512.500',
  profitTodayText: '+Rp12.500',
  isReal: true,
  unmappedPositionCount: 1,
  eas: [
    {
      id: 'EMA_PULLBACK', name: 'Mira EMA Pullback', categoryLabel: 'Penerusan Tren',
      status: 'open', pointSide: 'left', deadlineRemainingLabel: '2 j 05 mnt lagi',
      positions: [{ side: 'BUY', symbol: 'XAUUSD', lot: 0.01, entryPrice: 4321.5, floatingText: '+Rp12.500' }],
    },
    {
      id: 'VWAP_REVERSION', name: 'Mira VWAP Reversion', categoryLabel: 'Sideways',
      status: 'active', pointSide: 'right', positions: [],
    },
    {
      id: 'GRID_MICRO', name: 'Mira GRID Micro Scalping', categoryLabel: 'Sideways',
      status: 'off', pointSide: 'right', positions: [],
    },
    {
      id: 'DONCHIAN_BREAKOUT', name: 'Mira Donchian Breakout', categoryLabel: 'Breakout',
      status: 'deadline-passed', pointSide: 'left', positions: [],
    },
  ],
});
assert.equal(orbit[0].gesture, 'open-hands');
assert.match(orbit[0].text, /Rp500\.000/);
assert.match(orbit[0].text, /akun real/);
// Tiap EA disebut dalam segmen sendiri dengan eaId + arah tunjuk benar.
const byEa = Object.fromEntries(orbit.filter((s) => s.eaId).map((s) => [s.eaId, s]));
assert.equal(Object.keys(byEa).length, 4);
assert.equal(byEa.EMA_PULLBACK.gesture, 'point-left');
assert.match(byEa.EMA_PULLBACK.text, /BUY XAUUSD lot 0\.01/);
assert.match(byEa.EMA_PULLBACK.text, /floating \+Rp12\.500/);
assert.equal(byEa.VWAP_REVERSION.gesture, 'point-right');
assert.match(byEa.VWAP_REVERSION.text, /Benang cyan/);
assert.match(byEa.GRID_MICRO.text, /off.*tidak ada benang/);
assert.match(byEa.DONCHIAN_BREAKOUT.text, /sudah lewat/);
assert.equal(orbit.at(-1).gesture, 'smile');
assert.match(orbit.at(-1).text, /bukan janji profit/);
// Urutan: open dulu, lalu aktif, lalu off.
const kinds = orbit.map((s) => s.kind);
assert.ok(kinds.indexOf('open') < kinds.indexOf('active'));
assert.ok(kinds.indexOf('active') < kinds.indexOf('off'));

// Tanpa posisi: jujur belum ada benang emas, tidak mengarang.
const empty = buildOrbitTalkSegments({
  language: 'id', balanceText: '$100.00', equityText: '$100.00',
  profitTodayText: '+$0.00', isReal: false, unmappedPositionCount: 0,
  eas: [{ id: 'MACD_ZERO', name: 'Mira MACD Zero Momentum', categoryLabel: 'Penerusan Tren', status: 'off', pointSide: 'left', positions: [] }],
});
assert.ok(empty.some((s) => /Belum ada posisi terbuka/.test(s.text)));
assert.ok(!empty.some((s) => /BUY|SELL/.test(s.text)));

// Penjelasan scan: rezim, indikator nilai asli, kategori cocok per EA
// (benang menyala per EA), deadline rekomendasi.
const presets = [
  { id: 'EMA_PULLBACK', name: 'Mira EMA Pullback', pointSide: 'left' },
  { id: 'MACD_ZERO', name: 'Mira MACD Zero Momentum', pointSide: 'right' },
];
assert.equal(findPresetByEaName(presets, 'Mira EMA Pullback')?.id, 'EMA_PULLBACK');
assert.equal(findPresetByEaName(presets, 'EA Tidak Dikenal'), null);

const scanSegs = buildScanTalkSegments({
  language: 'id',
  presets,
  formatWib: (ms) => `${new Date(ms).toISOString()} WIB`,
  scan: {
    symbol: 'XAUUSD', regimeLabel: 'Tren Naik Kuat', direction: 'BULLISH',
    confidenceScore: 78, confidenceLabel: 'Tinggi', price: 4321.5,
    summary: 'Ringkasan server apa adanya.', confluenceNote: 'H1 M15 M5 searah.',
    session: { label: 'Sesi London', isOpen: true, note: 'Pasar buka.' },
    volatilityWarning: null,
    timeframes: [{
      timeframe: 'H1', role: 'arah utama', regimeLabel: 'Tren Naik',
      confidenceScore: 80, confidenceLabel: 'Tinggi',
      indicators: [
        { key: 'adx', label: 'ADX(14)', value: '34,2', reading: 'tren kuat' },
        { key: 'rsi', label: 'RSI(14)', value: '61,5', reading: 'momentum naik' },
      ],
    }],
    suitableCategories: [{
      category: 'Penerusan Tren', reason: 'Tren naik kuat (ADX 34,2).',
      eaNames: ['Mira EMA Pullback', 'Mira MACD Zero Momentum'],
    }],
    avoidCategories: [{ category: 'Sideways', reason: 'Range mudah jebol.' }],
    deadlineRecommendation: {
      activeUntilMs: 1_800_000_000_000, categories: ['Penerusan Tren'],
      reason: 'Sampai akhir sesi London.',
    },
    scannedAtMs: 1_799_996_400_000, validUntilMs: 1_800_000_000_000,
  },
});
const allText = scanSegs.map((s) => s.text).join('\n');
assert.match(allText, /Tren Naik Kuat/);
assert.match(allText, /ADX\(14\) 34,2, tren kuat/);
assert.match(allText, /RSI\(14\) 61,5/);
assert.match(allText, /bukan peluang profit/);
assert.match(allText, /Rekomendasi batas aktif EA kategori Penerusan Tren/);
const scanEaSegs = scanSegs.filter((s) => s.eaId);
assert.deepEqual(scanEaSegs.map((s) => s.eaId), ['EMA_PULLBACK', 'MACD_ZERO']);
assert.equal(scanEaSegs[0].gesture, 'point-left');
assert.equal(scanEaSegs[1].gesture, 'point-right');
assert.equal(scanSegs.at(-1).gesture, 'smile');

// Estimasi durasi fallback terbatas.
assert.ok(estimateSegmentMs('Halo.') >= 2600);
assert.ok(estimateSegmentMs('x'.repeat(5000)) <= 25000);

console.log('miraTalkSegments.test.mjs OK', orbit.length, scanSegs.length);
