import assert from 'node:assert/strict';
import { scannerSnapshotDataUrl, renderScannerSnapshotPng } from './scannerSnapshotPng.ts';
import { buildChartAnnotation, formatScannerCaption } from '../src/engine/scalping.ts';

const candles = Array.from({ length: 80 }, (_, i) => {
  const base = 2000 + i * 0.4 + Math.sin(i / 5) * 2;
  return {
    time: 1700000000 + i * 300,
    open: base,
    high: base + 1.2,
    low: base - 1.1,
    close: base + 0.3,
    volume: 100 + i,
  };
});
const entry = {
  id: 'scan-test-1',
  botId: 'bot-1',
  botName: 'Bot Uji',
  strategyId: 'EMA_PULLBACK',
  strategyName: 'Mira EMA Pullback',
  symbol: 'XAUUSD',
  timeframe: 'M5',
  side: 'BUY',
  mode: 'FILTER',
  status: 'PASSED',
  score: 82,
  checks: [
    { key: 'HTF_TREND', label: 'Tren TF lebih besar', status: 'PASS', detail: 'searah', points: 20, maxPoints: 20 },
    { key: 'REGIME_ADX', label: 'Rezim pasar (ADX)', status: 'PASS', detail: 'ADX 28', points: 15, maxPoints: 15 },
    { key: 'ATR_VOLATILITY', label: 'Volatilitas (ATR)', status: 'PASS', detail: 'normal', points: 10, maxPoints: 10 },
    { key: 'SPREAD', label: 'Spread', status: 'PASS', detail: 'aman', points: 10, maxPoints: 10 },
    { key: 'NEWS', label: 'Berita berdampak tinggi', status: 'PASS', detail: 'tidak ada', points: 15, maxPoints: 15 },
    { key: 'SESSION', label: 'Sesi pasar', status: 'PASS', detail: 'London', points: 10, maxPoints: 10 },
    { key: 'CORRELATION', label: 'Posisi berkorelasi', status: 'PASS', detail: 'tidak ada', points: 10, maxPoints: 10 },
    { key: 'RISK_LIMIT', label: 'Batas risiko', status: 'PASS', detail: 'aman', points: 10, maxPoints: 10 },
  ],
  reasons: ['Pullback EMA'],
  entryPrice: 2032,
  stopLoss: 2028,
  takeProfit: 2037,
  lot: 0.01,
  riskUsd: 4,
  executionMode: 'demo',
  signalBarTime: candles.at(-2).time,
  createdAt: Date.now(),
  candles,
  annotation: buildChartAnnotation('EMA_PULLBACK', candles),
};

const png = renderScannerSnapshotPng(entry);
assert.deepEqual([...png.subarray(0, 8)], [137, 80, 78, 71, 13, 10, 26, 10]);
assert.equal(png.readUInt32BE(16), 1080);
assert.equal(png.readUInt32BE(20), 720);
assert.ok(png.length > 5000 && png.length < 2 * 1024 * 1024, `ukuran PNG ${png.length}`);
const dataUrl = scannerSnapshotDataUrl(entry);
assert.ok(dataUrl.startsWith('data:image/png;base64,'));
assert.ok(Buffer.from(dataUrl.split(',')[1], 'base64').length === png.length);

const caption = formatScannerCaption(entry);
for (const needle of [
  'Mira AI Scanner Pro',
  'Mira EMA Pullback',
  'XAUUSD',
  'BUY',
  'Skor kualitas sinyal: 82/100',
  'bukan peluang menang',
  'Tren TF lebih besar',
  'Rezim pasar (ADX)',
  'Volatilitas (ATR)',
  'Spread',
  'Berita berdampak tinggi',
  'Sesi pasar',
  'Posisi berkorelasi',
  'Batas risiko',
  'Entry ',
  'SL ',
  'TP ',
  'risiko $',
  'Demo',
  'WIB',
]) {
  assert.ok(caption.includes(needle), `caption kehilangan: ${needle}`);
}
assert.ok(!/saldo|nomor akun/i.test(caption));

// Gagal render harus melempar, bukan diam-diam sukses.
assert.throws(() => renderScannerSnapshotPng({ ...entry, candles: candles.slice(0, 3) }));

console.log(`renderScannerSnapshotPng.test: lolos (${png.length} byte)`);
