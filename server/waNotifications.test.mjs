import assert from 'node:assert/strict';
import {
  normalizeWaNumber,
  maskWaNumber,
  encryptWaNumber,
  decryptWaNumber,
  hashWaCode,
  waCodeMatches,
  defaultWaPrefs,
  sanitizeWaPrefs,
  emptyWaRecord,
  publicWaSettings,
  canSendWaCode,
  waHourlyRemaining,
  shouldNotifyWa,
  WaMergeQueue,
  dailySummaryDedupeKey,
  dailySummaryHasActivity,
  formatDailySummaryMessage,
  shouldSendDailySummary,
  formatWaMessage,
  pendingWaCodeState,
  serializeWaRecord,
  parseWaRecord,
  WaNotificationStore,
  formatWaBotContextLines,
  formatWaIndicatorLabel,
  withWaBotContext,
  WA_MAX_PER_HOUR,
  WA_CODE_TTL_MS,
  encryptWaSecret,
  decryptWaSecret,
  miraHubPlanForSubscription,
  miraHubExternalTenantId,
  shouldReprovisionMiraHub,
  isValidWaGroupId,
  sanitizeWaGroups,
  waIdempotencyKey,
  mapMiraHubSendStatus,
  mapMiraHubReconnectOutcome,
  miraHubReconnectCooldownRemainingMs,
  MIRAHUB_RECONNECT_COOLDOWN_MS,
  MIRAHUB_WA_QUOTA_CAPS,
} from './waNotifications.ts';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

// Normalisasi + penyamaran nomor.
assert.equal(normalizeWaNumber('0812-3456-7890'), '6281234567890');
assert.equal(normalizeWaNumber('+62 812 3456 7890'), '6281234567890');
assert.equal(normalizeWaNumber('81234567890'), '6281234567890');
assert.equal(normalizeWaNumber('12345'), null);
assert.equal(normalizeWaNumber(''), null);
assert.equal(maskWaNumber('6281234567890'), '6281••••••890');
assert.ok(!maskWaNumber('6281234567890').includes('345678'));

// Enkripsi nomor tujuan: bolak-balik benar, secret salah gagal, teks asli tidak tampil.
const enc = encryptWaNumber('6281234567890', 'secret-uji');
assert.equal(decryptWaNumber(enc, 'secret-uji'), '6281234567890');
assert.equal(decryptWaNumber(enc, 'secret-lain'), null);
assert.ok(!enc.includes('6281234567890'));

// Kode verifikasi: hash cocok hanya untuk kode+nomor+pengguna yang benar.
const hash = hashWaCode('uid1', '6281234567890', '123456');
assert.ok(waCodeMatches('uid1', '6281234567890', '123456', hash));
assert.ok(!waCodeMatches('uid1', '6281234567890', '654321', hash));
assert.ok(!waCodeMatches('uid2', '6281234567890', '123456', hash));

// Default mati + semua jenis menyala sebagai pilihan awal.
const rec = emptyWaRecord();
assert.equal(rec.enabled, false);
assert.equal(rec.verified, false);
assert.deepEqual(defaultWaPrefs(), {
  order_open: true,
  order_close: true,
  bot_error: true,
  margin_warning: true,
  subscription_expiring: true,
  scanner: true,
  daily_summary: false,
  daytrade: true,
  autopilot: true,
});
assert.equal(sanitizeWaPrefs({ order_open: false, asing: true }).order_open, false);
assert.equal(sanitizeWaPrefs(null).order_close, true);
assert.equal(publicWaSettings(null, true).enabled, false);

// Rate limit kode verifikasi 3/jam.
const now = Date.now();
rec.codeSentAtMs = [now - 1000, now - 2000, now - 3000];
assert.equal(canSendWaCode(rec, now), false);
rec.codeSentAtMs = [now - 61 * 60_000];
assert.equal(canSendWaCode(rec, now), true);

// Gerbang kirim: harus aktif+terverifikasi+jenis dipilih, anti-spam per jam, dedupe.
const credEnc = encryptWaSecret(JSON.stringify({ apiKey: 'kunci-uji', webhookSecret: 'rahasia-uji' }), 'secret-uji');
const active = {
  ...emptyWaRecord(),
  enabled: true,
  verified: true,
  numberEnc: enc,
  groupId: '120363012345678901@g.us',
  groupName: 'Grup Notifikasi Saya',
  mirahub: { credentialsEnc: credEnc, plan: 'basic', quotaWhatsapp: 500, ownerEmail: 'uji@example.com', paired: true },
  prefs: { ...defaultWaPrefs(), order_open: false },
};
assert.equal(shouldNotifyWa(active, 'order_close', 'k1', 60_000, now), true);
assert.equal(shouldNotifyWa(active, 'order_open', 'k2', 60_000, now), false);
assert.equal(shouldNotifyWa({ ...active, enabled: false }, 'order_close', 'k3', 0, now), false);
// Verifikasi nomor lama bukan gerbang lagi: grup terpilih yang menentukan.
assert.equal(shouldNotifyWa({ ...active, verified: false, numberEnc: '' }, 'order_close', 'k4', 0, now), true);
// Belum pilih grup / belum ada kredensial MiraHub: tidak kirim ke mana pun,
// walau nomor pribadi lama terverifikasi (tidak jatuh ke nomor pribadi).
assert.equal(shouldNotifyWa({ ...active, groupId: undefined }, 'order_close', 'k4b', 0, now), false);
assert.equal(shouldNotifyWa({ ...active, mirahub: undefined }, 'order_close', 'k4c', 0, now), false);
assert.equal(shouldNotifyWa(null, 'order_close', 'k5', 0, now), false);
const deduped = { ...active, lastEventKeys: { sama: now - 1000 } };
assert.equal(shouldNotifyWa(deduped, 'margin_warning', 'sama', 60_000, now), false);
assert.equal(shouldNotifyWa(deduped, 'margin_warning', 'sama', 500, now), true);
const flooded = { ...active, sentAtMs: Array.from({ length: WA_MAX_PER_HOUR }, () => now - 1000) };
assert.equal(waHourlyRemaining(flooded, now), 0);
assert.equal(shouldNotifyWa(flooded, 'order_close', 'k6', 0, now), false);

// Antrean gabung: beruntun jadi satu pesan, lewat jendela baru siap kirim.
const queue = new WaMergeQueue();
queue.enqueue('uid1', 'order_close', 'XAUUSD BUY +$1.00', now);
queue.enqueue('uid1', 'order_close', 'XAUUSD SELL -$0.50', now + 5000);
queue.enqueue('uid1', 'order_open', 'XAUUSD BUY dibuka', now + 5000);
assert.equal(queue.size, 2);
assert.equal(queue.drainReady(now + 10_000).length, 0);
const ready = queue.drainReady(now + 30_000);
assert.equal(ready.length, 2);
const closed = ready.find((m) => m.type === 'order_close');
assert.deepEqual(closed.lines, ['XAUUSD BUY +$1.00', 'XAUUSD SELL -$0.50']);
assert.ok(formatWaMessage('order_close', closed.lines).includes('Order tertutup'));

// Regresi OTP tidak kedetek: hash kode pending harus selamat dari
// restart proses (store baru membaca file yang sama) dan dari
// serialisasi Firestore recordJson.
const pending = {
  ...emptyWaRecord(now),
  pendingCodeHash: hashWaCode('uid1', '6281234567890', '123456'),
  pendingNumberEnc: enc,
  pendingNumberMasked: maskWaNumber('6281234567890'),
  pendingExpiresAtMs: now + WA_CODE_TTL_MS,
  pendingAttempts: 0,
  codeSentAtMs: [now],
};
assert.equal(pendingWaCodeState(pending, now), 'pending');
assert.equal(pendingWaCodeState(emptyWaRecord(now), now), 'none');
assert.equal(pendingWaCodeState(pending, now + WA_CODE_TTL_MS + 1), 'expired');
assert.equal(pendingWaCodeState({ ...pending, pendingAttempts: 5 }, now), 'locked');
assert.equal(publicWaSettings(pending, true, now).codePending, true);
assert.equal(publicWaSettings(emptyWaRecord(now), true, now).codePending, false);

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'wa-notif-'));
const store1 = new WaNotificationStore(tmpDir);
assert.equal(store1.set('uid1', pending), true);
// Simulasi restart: instance baru, memori kosong, file yang sama.
const store2 = new WaNotificationStore(tmpDir);
const afterRestart = store2.get('uid1');
assert.ok(afterRestart);
assert.equal(pendingWaCodeState(afterRestart, now), 'pending');
const numberAfter = decryptWaNumber(afterRestart.pendingNumberEnc, 'secret-uji');
assert.ok(waCodeMatches('uid1', numberAfter, '123456', afterRestart.pendingCodeHash));
fs.rmSync(tmpDir, { recursive: true, force: true });

// Serialisasi Firestore: pending ikut, nomor/kode asli tidak tampil.
const json = serializeWaRecord(pending);
assert.ok(!json.includes('6281234567890'));
assert.ok(!json.includes('"123456"'));
const parsed = parseWaRecord(json);
assert.equal(pendingWaCodeState(parsed, now), 'pending');
assert.equal(parseWaRecord('bukan json'), null);
assert.equal(parseWaRecord(null), null);


// Konteks bot: CUSTOM Ichimoku + konfirmasi Kumo dari konfigurasi kejadian.
const ichimoku = formatWaBotContextLines({
  name: 'Gold Ichimoku M5',
  serial: 'BOT-007',
  strategyName: 'Ichimoku Gold Perpustakaan',
  botType: 'CUSTOM',
  symbol: 'XAUUSD',
  timeframe: 'M5',
  customRule: {
    fastIndicator: 'ICHIMOKU_TENKAN', fastPeriod: 9,
    slowIndicator: 'ICHIMOKU_KIJUN', slowPeriod: 26,
    confirmations: [{
      indicator: 'PRICE', period: 1, operator: 'ABOVE',
      compareKind: 'INDICATOR', compareIndicator: 'ICHIMOKU_SENKOU_A', comparePeriod: 26,
      appliesTo: 'BUY',
    }],
  },
});
assert.deepEqual(ichimoku, [
  'Bot: BOT-007 Gold Ichimoku M5',
  'Strategi: Ichimoku Gold Perpustakaan',
  'Indikator: Ichimoku Tenkan(9) × Ichimoku Kijun(26); konfirmasi Harga > Ichimoku Senkou A (Kumo)(26) untuk BUY',
  'Pasar: XAUUSD M5',
]);
assert.ok(withWaBotContext('XAUUSD BUY 0.01 lot dibuka', ichimoku.join('\n')).includes('Indikator: Ichimoku Tenkan(9)'));

// GRID: parameter ringkas dari config, bukan indikator karangan.
assert.deepEqual(formatWaBotContextLines({
  name: 'XAUUSD Precision Reversal Grid', botType: 'GRID', direction: 'REVERSAL',
  gridLevels: 2, gridStepPoints: 250, orderPerLevelLot: 0.01, dynamicGridEnabled: true,
  symbol: 'XAUUSD', timeframe: 'M15',
}), [
  'Bot: XAUUSD Precision Reversal Grid',
  'Indikator: GRID Reversal, 2 tingkat, langkah 250 poin, lot/tingkat 0.01, grid dinamis',
  'Pasar: XAUUSD M15',
]);

// Preset tanpa indikator dikenal: nama strategi saja, tidak dikarang.
assert.deepEqual(formatWaBotContextLines({
  name: 'Bot Preset', strategyName: 'Preset EMA Perpustakaan', botType: 'CUSTOM',
  customRule: { fastIndicator: 'TIDAK_ADA', slowIndicator: 'EMA' },
}), ['Bot: Bot Preset', 'Strategi: Preset EMA Perpustakaan']);
assert.equal(formatWaIndicatorLabel('TIDAK_ADA', 9), null);
assert.equal(formatWaIndicatorLabel('RSI', 14), 'RSI(14)');
// Teks bebas tidak bisa menyuntikkan baris/format WA palsu.
assert.ok(!formatWaBotContextLines({ name: 'Bot\n*MiraTrade palsu*', botType: 'GRID' })[0].includes('\n'));
assert.ok(!formatWaBotContextLines({ name: 'Bot\n*MiraTrade palsu*', botType: 'GRID' })[0].includes('*'));


// --- MiraHub pelanggan: pemetaan paket -> cap kuota WA ---
assert.deepEqual(MIRAHUB_WA_QUOTA_CAPS, { trial: 500, basic: 500, advanced: 2000, pro: 10000 });
assert.deepEqual(miraHubPlanForSubscription({ status: 'ACTIVE', planId: 'BASIC' }),
  { plan: 'basic', quotaWhatsapp: 500, active: true, reason: 'active' });
assert.equal(miraHubPlanForSubscription({ status: 'ACTIVE', planId: 'ADVANCED' }).quotaWhatsapp, 2000);
assert.equal(miraHubPlanForSubscription({ status: 'ACTIVE', planId: 'PRO' }).quotaWhatsapp, 10000);
assert.deepEqual(miraHubPlanForSubscription({ status: 'PENDING_LIVE', planId: 'BASIC' }),
  { plan: 'trial', quotaWhatsapp: 500, active: true, reason: 'trial' });
// Kedaluwarsa/tidak terbaca: kuota 0, bukan kuota gratis diam-diam.
assert.equal(miraHubPlanForSubscription({ status: 'EXPIRED', planId: 'PRO' }).quotaWhatsapp, 0);
assert.equal(miraHubPlanForSubscription({ status: 'EXPIRED', planId: 'PRO' }).active, false);
assert.equal(miraHubPlanForSubscription({ status: 'UNKNOWN', planId: 'BASIC' }).quotaWhatsapp, 0);

// externalTenantId stabil + charset aman.
assert.equal(miraHubExternalTenantId('abcDEF123'), 'user-abcDEF123');
assert.equal(miraHubExternalTenantId('a/b@c d'), 'user-a-b-c-d');
assert.ok(/^[A-Za-z0-9._-]+$/.test(miraHubExternalTenantId('x/y@z')));

// Keputusan provisioning ulang: hanya belum ada / plan-kuota-email berubah / 401.
const desiredBasic = { ...miraHubPlanForSubscription({ status: 'ACTIVE', planId: 'BASIC' }), ownerEmail: 'uji@example.com' };
assert.equal(shouldReprovisionMiraHub(undefined, desiredBasic), true);
assert.equal(shouldReprovisionMiraHub(active.mirahub, desiredBasic), false);
assert.equal(shouldReprovisionMiraHub(active.mirahub, { ...desiredBasic, ownerEmail: 'UJI@example.com' }), false);
assert.equal(shouldReprovisionMiraHub(active.mirahub,
  { ...miraHubPlanForSubscription({ status: 'ACTIVE', planId: 'PRO' }), ownerEmail: 'uji@example.com' }), true);
assert.equal(shouldReprovisionMiraHub(active.mirahub,
  { ...miraHubPlanForSubscription({ status: 'EXPIRED', planId: 'BASIC' }), ownerEmail: 'uji@example.com' }), true);
assert.equal(shouldReprovisionMiraHub(active.mirahub, { ...desiredBasic, ownerEmail: 'lain@example.com' }), true);
assert.equal(shouldReprovisionMiraHub(active.mirahub, desiredBasic, true), true);

// Enkripsi kredensial MiraHub: bolak-balik, secret salah gagal, asli tidak tampil,
// dan tidak bocor ke pengaturan publik.
assert.equal(JSON.parse(decryptWaSecret(credEnc, 'secret-uji')).apiKey, 'kunci-uji');
assert.equal(decryptWaSecret(credEnc, 'secret-lain'), null);
assert.ok(!credEnc.includes('kunci-uji'));
const pub = publicWaSettings(active, false, now, { autoConnectAvailable: false });
assert.ok(!JSON.stringify(pub).includes('kunci-uji'));
assert.ok(!JSON.stringify(pub).includes('rahasia-uji'));
assert.equal(pub.mirahub.status, 'paired');
assert.equal(pub.hasGroup, true);
assert.equal(pub.groupName, 'Grup Notifikasi Saya');
assert.equal(pub.enabled, true);
// Belum ada kredensial + env belum terpasang: jujur belum tersedia.
assert.equal(publicWaSettings(emptyWaRecord(now), false, now, { autoConnectAvailable: false }).mirahub.status, 'unavailable');
assert.equal(publicWaSettings(emptyWaRecord(now), false, now, { autoConnectAvailable: false }).configured, false);
assert.equal(publicWaSettings(emptyWaRecord(now), true, now, { autoConnectAvailable: true }).mirahub.status, 'not_connected');
// Kredensial ditolak MiraHub: status terputus, bukan "belum pairing".
const disconnected = {
  ...active,
  mirahub: { ...active.mirahub, paired: false, unauthorized: true, lastError: 'Koneksi MiraHub ditolak.' },
};
const disconnectedPub = publicWaSettings(disconnected, true, now, { autoConnectAvailable: true });
assert.equal(disconnectedPub.mirahub.status, 'disconnected');
assert.equal(disconnectedPub.mirahub.connected, false);

// Tombol Hubungkan ulang: hasil dari keadaan nyata + cooldown anti spam.
assert.equal(miraHubReconnectCooldownRemainingMs(undefined, now), 0);
assert.equal(miraHubReconnectCooldownRemainingMs(now, now), MIRAHUB_RECONNECT_COOLDOWN_MS);
assert.equal(miraHubReconnectCooldownRemainingMs(now - MIRAHUB_RECONNECT_COOLDOWN_MS, now), 0);
const reconnectPaired = mapMiraHubReconnectOutcome({
  provisioned: true, paired: true, senderNumberMasked: '6281••••••890',
});
assert.equal(reconnectPaired.ok, true);
assert.equal(reconnectPaired.code, 'RECONNECTED_PAIRED');
assert.match(reconnectPaired.message, /terhubung ulang/);
const reconnectNotPaired = mapMiraHubReconnectOutcome({ provisioned: true, paired: false });
assert.equal(reconnectNotPaired.ok, true);
assert.equal(reconnectNotPaired.code, 'RECONNECTED_NOT_PAIRED');
assert.match(reconnectNotPaired.message, /belum pairing/);
assert.match(reconnectNotPaired.message, /hub\.era5758\.biz\.id/);
const reconnectStillDisconnected = mapMiraHubReconnectOutcome({
  provisioned: true, disconnected: true, paired: false, lastError: 'Koneksi MiraHub ditolak.',
});
assert.equal(reconnectStillDisconnected.ok, false);
assert.equal(reconnectStillDisconnected.code, 'RECONNECT_FAILED');
const reconnectFailed = mapMiraHubReconnectOutcome({
  provisioned: false, paired: false, lastError: 'Koneksi otomatis MiraHub belum tersedia.',
});
assert.equal(reconnectFailed.ok, false);
assert.equal(reconnectFailed.code, 'RECONNECT_FAILED');
assert.match(reconnectFailed.message, /belum tersedia/);

// Grup: validasi id + sanitasi daftar dari MiraHub.
assert.ok(isValidWaGroupId('120363012345678901@g.us'));
assert.ok(isValidWaGroupId('6281234567890-1234567890@g.us'));
assert.ok(!isValidWaGroupId('6281234567890'));
assert.ok(!isValidWaGroupId('grup@g.us'));
assert.ok(!isValidWaGroupId(''));
assert.deepEqual(sanitizeWaGroups([
  { groupId: '120363012345678901@g.us', name: 'Grup Saya', participants: 3 },
  { groupId: '120363012345678901@g.us', name: 'Duplikat', participants: 3 },
  { groupId: 'bukan-grup', name: 'Salah', participants: 1 },
  null,
]), [{ groupId: '120363012345678901@g.us', name: 'Grup Saya', participants: 3 }]);

// IdempotencyKey stabil per kejadian, beda kejadian beda kunci.
assert.equal(waIdempotencyKey('uid1', 'order_close', 'close-1'), waIdempotencyKey('uid1', 'order_close', 'close-1'));
assert.notEqual(waIdempotencyKey('uid1', 'order_close', 'close-1'), waIdempotencyKey('uid1', 'order_close', 'close-2'));
const q2 = new WaMergeQueue();
const m1 = q2.enqueue('uid1', 'order_open', 'baris', now, waIdempotencyKey('uid1', 'order_open', 'open-1'));
assert.equal(m1.idempotencyKey, waIdempotencyKey('uid1', 'order_open', 'open-1'));

// Pemetaan status kirim: penolakan pasti tidak retry, tanpa fallback.
assert.deepEqual(
  (({ ok, status, retryable }) => ({ ok, status, retryable }))(mapMiraHubSendStatus('sent', 200)),
  { ok: true, status: 'sent', retryable: false });
for (const st of ['not_paired', 'quota_exceeded', 'group_not_member', 'invalid_number']) {
  const outcome = mapMiraHubSendStatus(st, 200);
  assert.equal(outcome.ok, false, st);
  assert.equal(outcome.status, st);
  assert.equal(outcome.retryable, false, st);
  assert.ok(outcome.message.length > 10, st);
}
assert.ok(mapMiraHubSendStatus('not_paired', 200).message.includes('hub.era5758.biz.id'));
assert.ok(mapMiraHubSendStatus('quota_exceeded', 200).message.toLowerCase().includes('kuota'));
assert.equal(mapMiraHubSendStatus('', 401).status, 'unauthorized');
assert.equal(mapMiraHubSendStatus('', 503).status, 'unavailable');
assert.equal(mapMiraHubSendStatus('error', 500).retryable, true);

// Migrasi pengaturan lama: nomor+verifikasi+prefs dipertahankan di data,
// tujuan kirim grup; recordJson bolak-balik membawa grup+kredensial terenkripsi.
const legacy = {
  ...emptyWaRecord(now),
  enabled: true, verified: true, numberEnc: enc, numberMasked: maskWaNumber('6281234567890'),
  prefs: { ...defaultWaPrefs(), margin_warning: false },
};
const legacyPub = publicWaSettings(legacy, true, now, { autoConnectAvailable: true });
assert.equal(legacyPub.numberMasked, '6281••••••890');
assert.equal(legacyPub.prefs.margin_warning, false);
assert.equal(legacyPub.needsGroup, true);
assert.equal(legacyPub.enabled, false); // belum pilih grup: tidak kirim
const migrated = parseWaRecord(serializeWaRecord(active));
assert.equal(migrated.groupId, '120363012345678901@g.us');
assert.equal(migrated.groupName, 'Grup Notifikasi Saya');
assert.equal(migrated.mirahub.credentialsEnc, credEnc);
assert.equal(migrated.numberMasked, active.numberMasked);
assert.ok(!serializeWaRecord(active).includes('kunci-uji'));

console.log('waNotifications.test.mjs: semua tes lolos');


// Scanner: satu pesan gambar+caption, tidak merge teks, idempotency antrean.
const scannerQueue = new WaMergeQueue();
const caption = 'Mira AI Scanner Pro\nKeputusan: LOLOS\nSkor kualitas sinyal: 80/100';
const makeImg = (at) => ({
  uid: 'uid1',
  type: 'scanner',
  lines: [caption],
  caption,
  imageDataUrl: 'data:image/png;base64,iVBORw0KGgo=',
  scannerEntryId: 'scan-entry-1',
  idempotencyKey: waIdempotencyKey('uid1', 'scanner', 'scanner-scan-entry-1'),
  firstAt: at,
  lastAt: at,
  attempts: 0,
});
const img1 = scannerQueue.enqueueImage(makeImg(now));
const img2 = scannerQueue.enqueueImage(makeImg(now + 1000));
assert.equal(img1, img2);
assert.equal(scannerQueue.size, 1);
const scannerReady = scannerQueue.drainReady(now);
assert.equal(scannerReady.length, 1);
assert.equal(scannerReady[0].type, 'scanner');
assert.equal(scannerReady[0].caption, caption);
assert.ok(scannerReady[0].imageDataUrl.startsWith('data:image/png;base64,'));
assert.equal(scannerReady[0].scannerEntryId, 'scan-entry-1');
// Kunci idempotency scanner stabil per kejadian, beda per entry.
assert.equal(
  waIdempotencyKey('uid1', 'scanner', 'scanner-scan-entry-1'),
  waIdempotencyKey('uid1', 'scanner', 'scanner-scan-entry-1')
);
assert.notEqual(
  waIdempotencyKey('uid1', 'scanner', 'scanner-scan-entry-1'),
  waIdempotencyKey('uid1', 'scanner', 'scanner-scan-entry-2')
);
// Pref scanner bisa dimatikan pengguna.
assert.equal(sanitizeWaPrefs({ scanner: false }).scanner, false);
assert.equal(shouldNotifyWa(active, 'scanner', 'scan-k1', 0, now), true);
assert.equal(
  shouldNotifyWa({ ...active, prefs: { ...active.prefs, scanner: false } }, 'scanner', 'scan-k2', 0, now),
  false
);
console.log('waNotifications scanner: lolos');

// Ringkasan harian: default mati, jendela 05.30 WIB, idempotency harian.
assert.equal(defaultWaPrefs().daily_summary, false);
assert.equal(sanitizeWaPrefs({ daily_summary: true }).daily_summary, true);
const summaryAt = Date.UTC(2026, 11, 27, 22, 35); // 05.35 WIB 28 Des
const summaryRecord = {
  ...active,
  prefs: { ...active.prefs, daily_summary: true },
  lastEventKeys: {},
  sentAtMs: [],
};
assert.equal(shouldSendDailySummary(summaryRecord, summaryAt).allowed, true);
assert.equal(
  shouldSendDailySummary({ ...summaryRecord, prefs: { ...summaryRecord.prefs, daily_summary: false } }, summaryAt).allowed,
  false,
  'preferensi mati tidak kirim'
);
assert.equal(shouldSendDailySummary(summaryRecord, summaryAt - 60 * 60_000).allowed, false, 'sebelum 05.30 WIB');
assert.equal(
  shouldSendDailySummary(
    { ...summaryRecord, lastEventKeys: { [dailySummaryDedupeKey(summaryAt)]: summaryAt } },
    summaryAt + 5 * 60_000
  ).allowed,
  false,
  'idempotency: sudah kirim hari ini tidak dobel'
);
assert.equal(shouldSendDailySummary({ ...summaryRecord, enabled: false }, summaryAt).allowed, false);
const summaryInput = {
  dateLabel: 'Senin, 28 Desember 2026',
  runningBots: ['XAUUSD London'],
  openedDemo: 3, closedDemo: 2, demoPnlUsd: 4.5, openDemoPositions: 1,
  scannerSignals: 5,
  forwardBest: { name: 'Mira EMA Pullback', orders: 4, netPnl: 6.2 },
  forwardWorst: { name: 'Mira GRID Micro Scalping', orders: 3, netPnl: -2.1 },
  forwardClosed: 7,
  bestSnapshotLabel: 'Mira EMA Pullback XAUUSD BUY skor kualitas sinyal 80/100',
};
assert.equal(dailySummaryHasActivity(summaryInput), true);
assert.equal(
  dailySummaryHasActivity({ ...summaryInput, openedDemo: 0, closedDemo: 0, scannerSignals: 0, openDemoPositions: 0 }),
  false,
  'tanpa aktivitas tidak kirim pesan kosong'
);
const summaryMsg = formatDailySummaryMessage(summaryInput);
assert.match(summaryMsg, /Ringkasan Harian/);
assert.match(summaryMsg, /Order demo dibuka: 3/);
assert.match(summaryMsg, /riwayat demo, bukan janji profit/);
assert.match(summaryMsg, /Terbaik: Mira EMA Pullback \+\$6\.20 dari 4 order/);
assert.match(summaryMsg, /Terburuk: Mira GRID Micro Scalping -\$2\.10 dari 3 order/);
assert.ok(!/saldo|nomor akun/i.test(summaryMsg.replace('Tanpa nomor akun/saldo', '')));
console.log('waNotifications daily summary: lolos');

// Label mode WA autopilot mengikuti peristiwa itu sendiri: event Real
// berjudul AKUN REAL (bukan demo), event demo berjudul akun demo.
const waReal = formatWaMessage('autopilot', [
  'Mira Autopilot AKUN REAL dimatikan (kill-switch). 0 EA autopilot Real dihentikan, pending dibatalkan (tidak ada). Posisi terbuka tidak ditutup paksa.',
]);
assert.match(waReal, /^\*MiraTrade — Mira Autopilot \(AKUN REAL\)\*/);
assert.ok(!waReal.includes('(akun demo)'), 'event Real tidak boleh berlabel demo');
const waDemo = formatWaMessage('autopilot', [
  'Mira Autopilot dimatikan (kill-switch). 0 EA autopilot dihentikan di akun demo. Posisi terbuka tidak ditutup paksa.',
]);
assert.match(waDemo, /^\*MiraTrade — Mira Autopilot \(akun demo\)\*/);
const waNetral = formatWaMessage('autopilot', ['Laporan mingguan Mira Belajar.']);
assert.match(waNetral, /^\*MiraTrade — Mira Autopilot\*/);
console.log('waNotifications label autopilot: lolos');
