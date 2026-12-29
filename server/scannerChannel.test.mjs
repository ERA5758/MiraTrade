import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { inflateSync } from 'node:zlib';
import {
  CHANNEL_FOOTER,
  ScannerChannelStore,
  classifyOutcome,
  formatChannelCaption,
  formatOutcomeCaption,
} from './scannerChannel.ts';
import {
  createChannelGatewayClient,
  parseChannelList,
  parseChannelSendResult,
} from './scannerChannelGateway.ts';
import { renderScannerSnapshotPng } from './scannerSnapshotPng.ts';
import { buildChartAnnotation } from '../src/engine/scalping.ts';

const candles = Array.from({ length: 80 }, (_, i) => {
  const base = 2000 + i * 0.4 + Math.sin(i / 5) * 2;
  return { time: 1700000000 + i * 300, open: base, high: base + 1.2, low: base - 1.1, close: base + 0.3, volume: 100 + i };
});
function makeEntry(overrides = {}) {
  return {
    id: 'scan-1', botId: 'bot-1', botName: 'Bot Admin', strategyId: 'EMA_PULLBACK',
    strategyName: 'Mira EMA Pullback', symbol: 'XAUUSD', timeframe: 'M5', side: 'BUY',
    mode: 'FILTER', status: 'PASSED', score: 82, checks: [], reasons: ['Pullback EMA', 'Tren naik'],
    entryPrice: 2032, stopLoss: 2028, takeProfit: 2038, lot: 0.01, riskUsd: 4,
    executionMode: 'demo', signalBarTime: 1700000000, createdAt: 1700000000000,
    candles, annotation: buildChartAnnotation('EMA_PULLBACK', candles),
    ...overrides,
  };
}

// --- Caption persis spesifikasi ---
const entry = makeEntry();
const caption = formatChannelCaption({
  direction: 'up', symbol: 'XAUUSD', timeframe: 'M5', strategyName: entry.strategyName,
  scannerStatus: 'PASSED', score: 82, scanPrice: 2032,
  support: entry.annotation.support, resistance: entry.annotation.resistance,
  reasons: entry.reasons, scanAtMs: entry.createdAt,
});
assert.ok(caption.includes('📈 Arah bacaan: NAIK'));
assert.ok(caption.includes('bukan ajakan buy/sell'));
assert.ok(caption.includes('Harga saat scan: 2032.00'));
assert.ok(caption.includes('Support:'));
assert.ok(caption.includes('Resistance:'));
assert.ok(caption.includes('WIB'));
assert.ok(caption.endsWith(CHANNEL_FOOTER));
assert.equal(
  CHANNEL_FOOTER,
  'Ini cara MiraTrade membaca pasar di akun demo.\nEdukasi, bukan saran investasi. Demo dulu, paham dulu, baru real.\nmiratrade.web.id daftar gratis'
);
assert.ok(!/winrate|pasti profit|jaminan/i.test(caption));
const downCaption = formatChannelCaption({
  direction: 'down', symbol: 'XAUUSD', timeframe: 'M5', strategyName: 'X',
  scannerStatus: 'HELD', score: 40, scanPrice: 2032, support: 2020, resistance: 2040,
  reasons: [], scanAtMs: entry.createdAt,
});
assert.ok(downCaption.includes('📉 Arah bacaan: TURUN'));
assert.ok(downCaption.includes('ditahan scanner'));

// --- Klasifikasi hasil, termasuk hasil jelek ---
assert.equal(classifyOutcome({ direction: 'up', support: 2020, resistance: 2040, currentPrice: 2041, highSince: 2042, lowSince: 2025 }).kind, 'touched_resistance');
assert.equal(classifyOutcome({ direction: 'up', support: 2020, resistance: 2040, currentPrice: 2026, highSince: 2035, lowSince: 2019 }).kind, 'held_support');
const broke = classifyOutcome({ direction: 'up', support: 2020, resistance: 2040, currentPrice: 2015, highSince: 2035, lowSince: 2014 });
assert.equal(broke.kind, 'broke_support');
assert.ok(broke.label.includes('tidak terbukti'));
assert.equal(classifyOutcome({ direction: 'down', support: 2020, resistance: 2040, currentPrice: 2019, highSince: 2035, lowSince: 2018 }).kind, 'touched_support');
assert.equal(classifyOutcome({ direction: 'down', support: 2020, resistance: 2040, currentPrice: 2045, highSince: 2046, lowSince: 2025 }).kind, 'broke_resistance');
assert.equal(classifyOutcome({ direction: 'up', support: 2020, resistance: 2040, currentPrice: 2030, highSince: 2035, lowSince: 2025 }).kind, 'still_between');

// --- Store: mode, idempoten, jeda, hasil terhubung ---
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'scanner-channel-'));
const store = new ScannerChannelStore(dir);
let post = store.enqueueScan(entry, 1700000000000);
assert.equal(post.status, 'skipped', 'default mati = tidak antre');
store.state.settings = { ...store.state.settings, enabled: true, mode: 'approval', channelId: 'chan-1' };
post = store.enqueueScan(makeEntry({ id: 'scan-2' }), 1700000001000);
assert.equal(post.status, 'pending_approval');
assert.equal(store.enqueueScan(makeEntry({ id: 'scan-2' }), 1700000002000), post, 'idempoten satu scan satu posting');
assert.equal(store.state.posts.filter((p) => p.id === 'scan-2').length, 1);
store.approve('scan-2', 1700000003000);
assert.equal(store.nextDue(1700000003000)?.id, 'scan-2');
store.state.lastSentAtMs = 1700000003000;
assert.equal(store.nextDue(1700000003000 + 5000), null, 'jeda detik dihormati');
assert.equal(store.nextDue(1700000003000 + 21000)?.id, 'scan-2');
const outcome = store.scheduleOutcome(post, 1700000003000);
assert.equal(outcome.parentPostId, 'scan-2');
assert.equal(outcome.id, 'scan-2:outcome');
assert.equal(store.scheduleOutcome(post, 1700000004000), outcome, 'posting hasil idempoten');
assert.equal(store.dueOutcomes(outcome.scheduledAtMs - 1).length, 0);
assert.equal(store.dueOutcomes(outcome.scheduledAtMs).length, 1);
store.state.settings.emergencyStop = true;
assert.equal(store.nextDue(outcome.scheduledAtMs + 999999), null, 'sakelar darurat menghentikan kirim');
assert.equal(store.dueOutcomes(outcome.scheduledAtMs + 999999).length, 0);
store.state.settings.emergencyStop = false;
// Bukan demo / scanner error tidak pernah antre.
assert.equal(store.enqueueScan(makeEntry({ id: 'scan-real', executionMode: 'exness_bridge' }), 1).status, 'skipped');
assert.equal(store.enqueueScan(makeEntry({ id: 'scan-err', status: 'ERROR' }), 1).status, 'skipped');
// Persistensi + sending terputus kembali antre.
post.status = 'sending'; store.save();
const reloaded = new ScannerChannelStore(dir);
assert.equal(reloaded.findPost('scan-2').status, 'queued');
assert.equal(reloaded.state.settings.channelId, 'chan-1');

const outcomeCaption = formatOutcomeCaption(post, {
  kind: 'broke_support', label: broke.label, checkedAtMs: 1700014400000,
  currentPrice: 2015, highSince: 2035, lowSince: 2014,
});
assert.ok(outcomeCaption.includes('Hasil bacaan scanner'));
assert.ok(outcomeCaption.includes('tidak terbukti'));
assert.ok(outcomeCaption.endsWith(CHANNEL_FOOTER));

// --- Banner snapshot hijau naik / merah turun ---
function pngPixels(png) {
  // IDAT mulai sesudah header 8 byte + chunk IHDR (4+4+13+4).
  let offset = 8; const idat = [];
  while (offset < png.length) {
    const len = png.readUInt32BE(offset);
    const type = png.toString('ascii', offset + 4, offset + 8);
    if (type === 'IDAT') idat.push(png.subarray(offset + 8, offset + 8 + len));
    offset += 12 + len;
  }
  const raw = inflateSync(Buffer.concat(idat));
  const width = png.readUInt32BE(16);
  return (x, y) => {
    const row = 1 + width * 3;
    const o = y * row + 1 + x * 3;
    return [raw[o], raw[o + 1], raw[o + 2]];
  };
}
const upPng = renderScannerSnapshotPng(entry, { bannerDirection: 'up' });
const downPng = renderScannerSnapshotPng(makeEntry({ side: 'SELL' }), { bannerDirection: 'down' });
assert.deepEqual(pngPixels(upPng)(500, 5), [34, 197, 94], 'banner naik hijau');
assert.deepEqual(pngPixels(downPng)(500, 5), [239, 68, 68], 'banner turun merah');
const plainPng = renderScannerSnapshotPng(entry);
assert.notDeepEqual(pngPixels(plainPng)(500, 5), [34, 197, 94], 'snapshot pelanggan tanpa banner');

// --- Klien gateway: belum terhubung jujur + kontrak ---
const unconfigured = createChannelGatewayClient({ baseUrl: '', secret: '' });
assert.equal(unconfigured.configured, false);
assert.equal((await unconfigured.listChannels()).configured, false);
const sendFail = await unconfigured.sendChannelImage({ channelId: 'c1', imageDataUrl: 'data:,', caption: 'x', idempotencyKey: 'k1' });
assert.equal(sendFail.ok, false);
assert.equal(sendFail.status, 'gateway_not_configured');
assert.deepEqual(parseChannelList({ channels: [{ id: 'a', name: 'Saluran A' }, { name: 'tanpa id' }] }),
  [{ id: 'a', name: 'Saluran A', kind: 'whatsapp_channel' }]);
assert.equal(parseChannelSendResult(true, 200, { ok: true, messageId: 'm1' }).messageId, 'm1');
assert.equal(parseChannelSendResult(false, 503, {}).retryable, true);
assert.equal(parseChannelSendResult(false, 400, { status: 'bad_channel' }).retryable, false);

let seen = null;
const client = createChannelGatewayClient({
  baseUrl: 'https://gateway.example/', secret: 'rahasia-uji',
  fetchFn: async (url, init) => {
    seen = { url, init };
    return { ok: true, status: 200, json: async () => ({ ok: true, messageId: 'msg-9' }) };
  },
});
const sent = await client.sendChannelImage({ channelId: 'chan 1', imageDataUrl: 'data:image/png;base64,AA', caption: 'halo', idempotencyKey: 'scanner-channel-scan-2' });
assert.equal(sent.ok, true);
assert.equal(seen.url, 'https://gateway.example/api/channels/chan%201/messages');
assert.equal(JSON.parse(seen.init.body).idempotencyKey, 'scanner-channel-scan-2');
assert.equal(seen.init.headers.Authorization, 'Bearer rahasia-uji');

console.log('scannerChannel.test: lolos');
