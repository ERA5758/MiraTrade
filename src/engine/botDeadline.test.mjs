import assert from 'node:assert/strict';
import {
  botDeadlinePassed,
  botDeadlineRemainingMs,
  deadlineReminderDue,
  nextWibTimeMs,
  normalizeActiveUntilMs,
  wibHhMm,
} from './botDeadline.ts';
import { recommendScanDeadline } from './marketScan.ts';

// 31 Des 2026 21.02 WIB = 14.02 UTC
const NOW = Date.UTC(2026, 11, 31, 14, 2);

// Tanpa deadline = perilaku lama, tidak pernah terkunci
assert.equal(botDeadlinePassed({}, NOW), false);
assert.equal(botDeadlinePassed({ activeUntilMs: null }, NOW), false);
assert.equal(botDeadlinePassed({ activeUntilMs: 0 }, NOW), false);
assert.equal(botDeadlineRemainingMs({}, NOW), null);

// Sebelum / sesudah deadline
const until = NOW + 60 * 60_000;
assert.equal(botDeadlinePassed({ activeUntilMs: until }, NOW), false);
assert.equal(botDeadlinePassed({ activeUntilMs: until }, until - 1), false);
assert.equal(botDeadlinePassed({ activeUntilMs: until }, until), true);
assert.equal(botDeadlinePassed({ activeUntilMs: until }, until + 60_000), true);
assert.equal(botDeadlineRemainingMs({ activeUntilMs: until }, NOW), 60 * 60_000);

// Deadline lama yang sudah lewat tetap mengunci (tidak bebas sendiri)
assert.equal(botDeadlinePassed({ activeUntilMs: NOW - 24 * 3_600_000 }, NOW), true);
// Nilai sampah jauh ke depan ditolak
assert.equal(normalizeActiveUntilMs(NOW + 30 * 24 * 3_600_000, NOW), null);
assert.equal(normalizeActiveUntilMs('bukan angka', NOW), null);

// Jam WIB: 22.02 hari ini; jam yang sudah lewat -> besok
assert.equal(wibHhMm(nextWibTimeMs('22:02', NOW)), '22:02');
assert.equal(nextWibTimeMs('22:02', NOW) - NOW, 60 * 60_000);
assert.equal(nextWibTimeMs('20:00', NOW) - NOW, 22 * 3_600_000 + 58 * 60_000);

// Tengah malam WIB: 23.30 WIB pilih 01.00 = besok 01.00 (1,5 jam lagi)
const LATE = Date.UTC(2026, 11, 31, 16, 30); // 23.30 WIB
assert.equal(nextWibTimeMs('01:00', LATE) - LATE, 90 * 60_000);
assert.equal(wibHhMm(nextWibTimeMs('00:30', LATE)), '00:30');
assert.equal(nextWibTimeMs('25:99', NOW), null);

// Pengingat 15 menit: sekali per deadline, tidak sebelum jendela/sesudah lewat
assert.equal(deadlineReminderDue({ activeUntilMs: until }, null, until - 16 * 60_000), false);
assert.equal(deadlineReminderDue({ activeUntilMs: until }, null, until - 15 * 60_000), true);
assert.equal(deadlineReminderDue({ activeUntilMs: until }, null, until - 1), true);
assert.equal(deadlineReminderDue({ activeUntilMs: until }, until, until - 5 * 60_000), false);
assert.equal(deadlineReminderDue({ activeUntilMs: until }, null, until + 1), false);
assert.equal(deadlineReminderDue({}, null, NOW), false);

// Rekomendasi scan: sideways Asia (09.00 WIB = 02.00 UTC) sampai London buka
const ASIA = Date.UTC(2026, 11, 31, 2, 0);
const side = recommendScanDeadline('SIDEWAYS', ['Sideways', 'Reversal'], ASIA);
assert.ok(side.activeUntilMs > ASIA + 60 * 60_000, 'sideways Asia lebih lama dari 1 jam');
assert.equal(wibHhMm(side.activeUntilMs), '15:00'); // London 08.00 musim dingin = 15.00 WIB
assert.deepEqual(side.categories, ['Sideways', 'Reversal']);

// Volatil/transisi: hanya masa berlaku scan 1 jam
assert.equal(recommendScanDeadline('VOLATIL', [], NOW).activeUntilMs, NOW + 60 * 60_000);
assert.equal(recommendScanDeadline('TRANSISI', [], NOW).activeUntilMs, NOW + 60 * 60_000);

// Trending London (16.00 WIB = 09.00 UTC) sampai New York buka 21.30 WIB
const LONDON = Date.UTC(2026, 11, 31, 9, 0);
const trend = recommendScanDeadline('TRENDING_BULLISH', ['Penerusan Tren', 'Breakout'], LONDON);
assert.equal(wibHhMm(trend.activeUntilMs), '21:30');

// Squeeze sebelum NY: sampai NY buka
assert.equal(wibHhMm(recommendScanDeadline('SQUEEZE_BREAKOUT_WATCH', ['Breakout'], LONDON).activeUntilMs), '21:30');

console.log('botDeadline.test.mjs OK');
