import assert from 'node:assert/strict';
import {
  buildOrbitTalkSegments,
  buildScanTalkSegments,
  estimateSegmentMs,
  findPresetByEaName,
} from './miraTalkSegments.ts';

// Ringkas (1 Jan 2027): akun 1 kalimat, EA open singkat per EA
// (benang menyala), aktif/off diringkas jumlah + nama.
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
assert.equal(orbit.length, 5);
assert.match(orbit[0].text, /^Akun real: saldo Rp500\.000, ekuitas Rp512\.500, profit hari ini \+Rp12\.500\.$/);
const openSeg = orbit.find((s) => s.eaId === 'EMA_PULLBACK');
assert.equal(openSeg.gesture, 'point-left');
assert.match(openSeg.text, /^EMA Pullback: BUY XAUUSD 0\.01, floating \+Rp12\.500\.$/);
assert.ok(orbit.some((s) => /1 posisi lain tidak terpetakan/.test(s.text)));
const summary = orbit.find((s) => /EA aktif menunggu/.test(s.text));
assert.match(summary.text, /1 EA aktif menunggu: VWAP Reversion\. 2 EA off \(Donchian Breakout lewat deadline\)\./);
assert.equal(summary.eaId, 'VWAP_REVERSION'); // benang EA aktif pertama disorot
assert.equal(orbit.at(-1).gesture, 'smile');
assert.match(orbit.at(-1).text, /bukan janji profit/);
// Total bicara jauh lebih pendek dari versi lama (16 segmen utk 13 EA).
assert.ok(orbit.reduce((n, s) => n + s.text.length, 0) < 450);

// Kasus screenshot pengguna: 0 open, 0 aktif, 13 off -> 3 segmen saja.
const empty = buildOrbitTalkSegments({
  language: 'id', balanceText: 'Rp427.164', equityText: 'Rp427.164',
  profitTodayText: '-Rp72.836', isReal: true, unmappedPositionCount: 0,
  eas: Array.from({ length: 13 }, (_, i) => ({
    id: `EA_${i}`, name: `Mira EA ${i}`, categoryLabel: 'Sideways',
    status: 'off', pointSide: 'left', positions: [],
  })),
});
assert.equal(empty.length, 3);
assert.match(empty[1].text, /Belum ada posisi terbuka\. Tidak ada EA aktif\. 13 EA off\./);
assert.ok(!empty.some((s) => /BUY|SELL/.test(s.text)));

// Scan ringkas: 2 segmen, rezim + kategori cocok + deadline.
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
    summary: 'Ringkasan panjang server yang tidak lagi dibacakan.',
    confluenceNote: 'H1 M15 M5 searah.',
    session: { label: 'Sesi London', isOpen: true, note: 'Pasar buka.' },
    volatilityWarning: null,
    timeframes: [{
      timeframe: 'H1', role: 'arah utama', regimeLabel: 'Tren Naik',
      confidenceScore: 80, confidenceLabel: 'Tinggi',
      indicators: [
        { key: 'adx', label: 'ADX(14)', value: '34,2', reading: 'tren kuat' },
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
assert.equal(scanSegs.length, 2);
const allText = scanSegs.map((s) => s.text).join('\n');
assert.match(allText, /XAUUSD Tren Naik Kuat, arah BULLISH, keyakinan Tinggi 78\/100/);
assert.match(allText, /bukan peluang profit/);
assert.match(allText, /Kategori cocok: Penerusan Tren \(EMA Pullback, MACD Zero Momentum\)/);
assert.match(allText, /Hindari Sideways\. Batas aktif rekomendasi sampai/);
assert.match(allText, /bukan sinyal, bukan janji profit/);
assert.ok(!/ADX|Ringkasan panjang|Sesi London/.test(allText)); // rincian tidak dibacakan
assert.equal(scanSegs[0].eaId, 'EMA_PULLBACK'); // benang EA cocok pertama
assert.equal(scanSegs[0].gesture, 'point-left');
assert.equal(scanSegs.at(-1).gesture, 'smile');

assert.ok(estimateSegmentMs('Halo.') >= 2600);
assert.ok(estimateSegmentMs('x'.repeat(5000)) <= 25000);

console.log('miraTalkSegments.test.mjs OK', orbit.length, empty.length, scanSegs.length);
