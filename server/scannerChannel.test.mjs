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
assert.equal(store.state.lastScan.outcome, 'skipped');
assert.ok(store.state.lastScan.reason.includes('belum terverifikasi demo'));
assert.equal(store.enqueueScan(makeEntry({ id: 'scan-err', status: 'ERROR' }), 1).status, 'skipped');

// Akun demo Exness admin: executionMode exness_bridge tetapi server
// sudah memverifikasi akun brokernya demo -> antre sesuai mode.
// (Akar saluran kosong 29 Des 2026: hook hanya di demo internal +
// entri exness_bridge selalu dilewati.)
store.state.settings = { ...store.state.settings, enabled: true, mode: 'auto', channelId: 'chan-1', emergencyStop: false };
const exnessDemo = store.enqueueScan(
  makeEntry({ id: 'scan-exness-demo', executionMode: 'exness_bridge' }),
  1700000005000,
  { verifiedDemoAdmin: true, source: 'exness_demo' }
);
assert.equal(exnessDemo.status, 'queued', 'scan demo Exness admin terverifikasi antre otomatis');
assert.equal(store.state.lastScan.source, 'exness_demo');
assert.equal(store.state.lastScan.outcome, 'queued');
assert.equal(
  store.enqueueScan(makeEntry({ id: 'scan-exness-demo', executionMode: 'exness_bridge' }), 1700000006000, {
    verifiedDemoAdmin: true,
    source: 'exness_demo',
  }),
  exnessDemo,
  'dedupe scan demo Exness idempoten'
);
assert.equal(store.state.lastScan.outcome, 'duplicate');
store.state.settings.mode = 'approval';
assert.equal(
  store.enqueueScan(makeEntry({ id: 'scan-exness-approval', executionMode: 'exness_bridge' }), 1700000007000, {
    verifiedDemoAdmin: true,
    source: 'exness_demo',
  }).status,
  'pending_approval',
  'mode setujui dulu masuk antrean persetujuan'
);
assert.equal(store.state.lastScan.outcome, 'pending_approval');
// Scan admin yang akunnya belum terverifikasi demo: tidak antre,
// tetapi alasan lewatan terakhir tercatat untuk panel.
store.recordSkippedScan(
  makeEntry({ id: 'scan-belum-verifikasi', executionMode: 'exness_bridge' }),
  1700000008000,
  'Sesi akun demo Exness admin tidak ditemukan di server untuk scan ini.',
  'exness_bridge'
);
assert.equal(store.findPost('scan-belum-verifikasi'), undefined);
assert.equal(store.state.lastScan.outcome, 'skipped');
assert.ok(store.state.lastScan.reason.includes('tidak ditemukan di server'));
store.state.settings.mode = 'auto';
// Persistensi + sending terputus kembali antre.
post.status = 'sending'; store.save();
const reloaded = new ScannerChannelStore(dir);
assert.equal(reloaded.findPost('scan-2').status, 'queued');
assert.equal(reloaded.state.settings.channelId, 'chan-1');
assert.equal(reloaded.state.lastScan.entryId, 'scan-belum-verifikasi', 'scan terakhir persisten');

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

// --- Adapter gateway WhatsApp admin: kontrak asli (mock) ---
// Env belum lengkap = belum terhubung jujur + nama env yang kurang.
const unconfigured = createChannelGatewayClient({ baseUrl: '', secret: '', deviceId: '' });
assert.equal(unconfigured.configured, false);
assert.deepEqual(unconfigured.missingEnv, [
  'MIRATRADE_CHANNEL_GATEWAY_URL',
  'MIRATRADE_CHANNEL_GATEWAY_SECRET',
  'MIRATRADE_CHANNEL_DEVICE_ID',
]);
const unconfList = await unconfigured.listChannels();
assert.equal(unconfList.configured, false);
assert.ok(unconfList.error.includes('MIRATRADE_CHANNEL_DEVICE_ID'));
assert.ok(!/mirawa/i.test(unconfList.error), 'nama internal gateway tidak tampil');
const sendFail = await unconfigured.sendChannelImage({ channelId: 'c1', imageDataUrl: 'data:,', caption: 'x', idempotencyKey: 'k1' });
assert.equal(sendFail.ok, false);
assert.equal(sendFail.status, 'gateway_not_configured');
assert.equal(sendFail.retryable, false);
const partial = createChannelGatewayClient({ baseUrl: 'https://gw.example', secret: 's', deviceId: '' });
assert.equal(partial.configured, false);
assert.deepEqual(partial.missingEnv, ['MIRATRADE_CHANNEL_DEVICE_ID']);

// Daftar saluran: can_post/role dipetakan, duplikat dibuang.
assert.deepEqual(
  parseChannelList({ status: 'success', channels: [
    { id: '111@newsletter', name: 'Saluran A', role: 'OWNER', can_post: true },
    { id: '222@newsletter', name: 'Saluran B', role: 'SUBSCRIBER', can_post: false },
    { id: '333@newsletter', name: '', role: null, can_post: null },
    { id: '111@newsletter', name: 'Duplikat', role: 'ADMIN', can_post: true },
    { name: 'tanpa id' },
  ] }),
  [
    { id: '111@newsletter', name: 'Saluran A', kind: 'whatsapp_channel', role: 'OWNER', canPost: true },
    { id: '222@newsletter', name: 'Saluran B', kind: 'whatsapp_channel', role: 'SUBSCRIBER', canPost: false },
    { id: '333@newsletter', name: '333@newsletter', kind: 'whatsapp_channel', role: null, canPost: null },
  ]
);

// Pemetaan respons kirim kontrak asli.
assert.deepEqual(
  parseChannelSendResult(true, 200, { status: 'success', post: { status: 'sent', duplicate: false, message_id: 'm1' } }),
  { ok: true, status: 'sent', messageId: 'm1', retryable: false }
);
assert.equal(
  parseChannelSendResult(true, 200, { status: 'success', post: { status: 'sent', duplicate: true, message_id: 'm1' } }).duplicate,
  true
);
const dupFailed = parseChannelSendResult(true, 200, { status: 'success', post: { status: 'failed', duplicate: true, error: 'sock putus' } });
assert.equal(dupFailed.ok, false);
assert.equal(dupFailed.retryable, true, 'duplikat gagal -> percobaan berikut retry:true');
assert.equal(parseChannelSendResult(true, 200, { status: 'success', post: { status: 'queued', duplicate: true } }).retryable, true);
const gw502 = parseChannelSendResult(false, 502, { status: 'error', reason: 'gagal kirim', post: { status: 'failed', error: 'gagal kirim' } });
assert.equal(gw502.retryable, true);
assert.equal(gw502.error, 'gagal kirim');
assert.equal(parseChannelSendResult(false, 503, { status: 'error', reason: 'device terputus', code: 'NOT_CONNECTED' }).retryable, true);
for (const code of [400, 401, 403, 404]) {
  assert.equal(parseChannelSendResult(false, code, { status: 'error', reason: 'ditolak' }).retryable, false, `HTTP ${code} permanen`);
}

// Mock gateway kontrak asli: catat semua panggilan.
const calls = [];
const client = createChannelGatewayClient({
  baseUrl: 'https://gateway.example/', secret: 'rahasia-uji', deviceId: 'device-admin-uji',
  fetchFn: async (url, init) => {
    calls.push({ url, init });
    if (url.includes('/internal/channels?')) {
      return { ok: true, status: 200, json: async () => ({ status: 'success', device: { name: 'Mira Hub' }, channels: [
        { id: '111@newsletter', name: 'Saluran A', role: 'ADMIN', can_post: true },
        { id: '222@newsletter', name: 'Saluran B', role: 'GUEST', can_post: false },
      ] }) };
    }
    if (url.endsWith('/internal/channels/resolve')) {
      return { ok: true, status: 200, json: async () => ({ status: 'success', channel: { id: '999@newsletter', name: 'Saluran Baru', role: 'OWNER', can_post: true } }) };
    }
    return { ok: true, status: 200, json: async () => ({ status: 'success', post: { status: 'sent', duplicate: false, message_id: 'msg-9' } }) };
  },
});
assert.equal(client.configured, true);
const listed = await client.listChannels();
assert.equal(listed.channels.length, 2);
assert.equal(listed.channels[0].canPost, true);
assert.equal(listed.channels[1].canPost, false);
assert.equal(calls[0].url, 'https://gateway.example/internal/channels?device_id=device-admin-uji');
assert.equal(calls[0].init.headers['x-channel-secret'], 'rahasia-uji');
assert.equal(calls[0].init.headers.Authorization, 'Bearer rahasia-uji');

const resolved = await client.resolveChannel('https://whatsapp.com/channel/AbC123xYz');
assert.equal(resolved.ok, true);
assert.equal(resolved.channel.id, '999@newsletter');
assert.equal(resolved.channel.canPost, true);
assert.equal(calls[1].url, 'https://gateway.example/internal/channels/resolve');
assert.deepEqual(JSON.parse(calls[1].init.body), {
  device_id: 'device-admin-uji',
  invite_url: 'https://whatsapp.com/channel/AbC123xYz',
});
const resolvedCode = await client.resolveChannel('AbC123xYz99');
assert.equal(resolvedCode.ok, true);
assert.deepEqual(JSON.parse(calls[2].init.body), { device_id: 'device-admin-uji', invite: 'AbC123xYz99' });
assert.equal((await client.resolveChannel('  ')).ok, false);

// Kirim pertama: image_base64 tanpa prefix, dedup_key, TANPA retry.
const sent = await client.sendChannelImage({ channelId: '111@newsletter', imageDataUrl: 'data:image/png;base64,iVBORw==', caption: 'halo', idempotencyKey: 'scanner-channel-scan-2' });
assert.equal(sent.ok, true);
assert.equal(sent.messageId, 'msg-9');
const postCall = calls[calls.length - 1];
assert.equal(postCall.url, 'https://gateway.example/internal/channels/post');
assert.deepEqual(JSON.parse(postCall.init.body), {
  device_id: 'device-admin-uji',
  channel_id: '111@newsletter',
  caption: 'halo',
  image_base64: 'iVBORw==',
  dedup_key: 'scanner-channel-scan-2',
});
// Retry MiraTrade sesudah gagal sementara: retry:true eksplisit.
await client.sendChannelImage({ channelId: '111@newsletter', imageDataUrl: 'data:image/png;base64,iVBORw==', caption: 'halo', idempotencyKey: 'scanner-channel-scan-2', retry: true });
assert.equal(JSON.parse(calls[calls.length - 1].init.body).retry, true);

// Gagal permanen vs sementara lewat klien penuh.
const failing = (status, body) => createChannelGatewayClient({
  baseUrl: 'https://gateway.example', secret: 's', deviceId: 'd',
  fetchFn: async () => ({ ok: false, status, json: async () => body }),
});
assert.equal((await failing(403, { status: 'error', reason: 'bukan admin' }).sendChannelImage({ channelId: '1@newsletter', imageDataUrl: 'data:image/png;base64,AA', caption: 'x', idempotencyKey: 'k' })).retryable, false);
assert.equal((await failing(502, { status: 'error', reason: 'gagal', post: { status: 'failed', error: 'gagal' } }).sendChannelImage({ channelId: '1@newsletter', imageDataUrl: 'data:image/png;base64,AA', caption: 'x', idempotencyKey: 'k' })).retryable, true);
const unreachable = createChannelGatewayClient({
  baseUrl: 'https://gateway.example', secret: 's', deviceId: 'd',
  fetchFn: async () => { throw new Error('ECONNREFUSED'); },
});
const unreachSend = await unreachable.sendChannelImage({ channelId: '1@newsletter', imageDataUrl: 'data:image/png;base64,AA', caption: 'x', idempotencyKey: 'k' });
assert.equal(unreachSend.retryable, true);
assert.ok(!/mirawa/i.test(unreachSend.error));

console.log('scannerChannel.test: lolos');
