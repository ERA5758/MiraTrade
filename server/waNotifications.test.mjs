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
const active = {
  ...emptyWaRecord(),
  enabled: true,
  verified: true,
  numberEnc: enc,
  prefs: { ...defaultWaPrefs(), order_open: false },
};
assert.equal(shouldNotifyWa(active, 'order_close', 'k1', 60_000, now), true);
assert.equal(shouldNotifyWa(active, 'order_open', 'k2', 60_000, now), false);
assert.equal(shouldNotifyWa({ ...active, enabled: false }, 'order_close', 'k3', 0, now), false);
assert.equal(shouldNotifyWa({ ...active, verified: false }, 'order_close', 'k4', 0, now), false);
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

console.log('waNotifications.test.mjs: semua tes lolos');
