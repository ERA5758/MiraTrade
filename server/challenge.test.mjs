import { test } from 'node:test';
import assert from 'node:assert/strict';

import {
  QUOTA,
  DAYS,
  MIN_IDR,
  MIN_USD,
  DISCOUNT_PRICE_IDR,
  challengeLimits,
  minBalanceFor,
  dayNumber,
  remainingDays,
  challengeEndAtMs,
  normalizeBalanceOperations,
  findWithdrawalAfter,
  evaluateChallenge,
  quotaRemaining,
  orderAllowed,
  validateChallengeStart,
  createChallengeRecord,
  DEPOSIT_WINDOW_DAYS,
  validateChallengeRegistration,
  createPendingChallengeRecord,
  evaluatePendingDeposit,
  depositRemainingMs,
  freeRightUsed,
} from './challenge.ts';

// Mulai Kamis 31 Des 2026 09.48 WIB (= 02.48 UTC).
const START = Date.UTC(2026, 11, 31, 2, 48, 0);
const DAY = 86_400_000;

function makeRecord(overrides = {}) {
  return {
    ...createChallengeRecord({
      uid: 'user-1',
      accountLogin: '12345678',
      currency: 'IDR',
      initialBalance: 500_000,
      isReal: true,
      startAtMs: START,
    }),
    ...overrides,
  };
}

test('konstanta terkunci', () => {
  assert.equal(QUOTA, 50);
  assert.equal(DAYS, 30);
  assert.equal(MIN_IDR, 500_000);
  assert.equal(MIN_USD, 32);
  assert.equal(DISCOUNT_PRICE_IDR, 118_000);
});

test('minBalanceFor: IDR/USD saja, selain itu null', () => {
  assert.equal(minBalanceFor('IDR'), 500_000);
  assert.equal(minBalanceFor('usd'), 32);
  assert.equal(minBalanceFor(' EUR '), null);
  assert.equal(minBalanceFor(''), null);
  assert.equal(minBalanceFor(undefined), null);
});

test('challengeLimits modal Rp500.000: rugi 50rb, profit 100rb, stop 250rb', () => {
  assert.deepEqual(challengeLimits('IDR', 500_000), {
    dailyLossLimit: 50_000,
    dailyProfitLimit: 100_000,
    equityStopLevel: 250_000,
  });
  assert.deepEqual(challengeLimits('IDR', 1_000_000), {
    dailyLossLimit: 100_000,
    dailyProfitLimit: 200_000,
    equityStopLevel: 500_000,
  });
});

test('challengeLimits USD $32 tampil jujur tanpa konversi', () => {
  assert.deepEqual(challengeLimits('USD', 32), {
    dailyLossLimit: 3.2,
    dailyProfitLimit: 6.4,
    equityStopLevel: 16,
  });
});

test('dayNumber berbasis hari WIB', () => {
  assert.equal(dayNumber(START, START), 1);
  // 31 Des 23.59 WIB masih hari ke-1.
  assert.equal(dayNumber(START, Date.UTC(2026, 11, 31, 16, 59)), 1);
  // 1 Jan 00.00 WIB = 31 Des 17.00 UTC -> hari ke-2.
  assert.equal(dayNumber(START, Date.UTC(2026, 11, 31, 17, 0)), 2);
  // Hari ke-30 = 29 Jan 2027 WIB, hari ke-31 = 30 Jan 2027 WIB.
  assert.equal(dayNumber(START, START + 29 * DAY), 30);
  assert.equal(dayNumber(START, START + 30 * DAY), 31);
  // Hari WIB sebelum mulai.
  assert.equal(dayNumber(START, START - DAY), 0);
});

test('remainingDays dan challengeEndAtMs', () => {
  assert.equal(remainingDays(START, START), 30);
  assert.equal(remainingDays(START, START + 29 * DAY), 1);
  assert.equal(remainingDays(START, START + 30 * DAY), 0);
  assert.equal(remainingDays(START, START - DAY), 30);
  // Akhir = 30 Jan 2027 00.00 WIB = 29 Jan 17.00 UTC, awal hari ke-31.
  assert.equal(challengeEndAtMs(START), Date.UTC(2027, 0, 29, 17, 0));
  assert.equal(dayNumber(START, challengeEndAtMs(START)), 31);
});

test('normalizeBalanceOperations: array dan pembungkus', () => {
  const rows = [
    { ticket: 101, type: 'Deposit', amount: 500_000, time: '2026-12-31T02:00:00Z' },
    { ticket: '102', type: 'withdrawal', amount: -100_000, time: 1_767_225_600 },
    { ticket: '103', type: 'commission', amount: -1_500, time: 1_767_225_600_000 },
    { ticket: 'rusak', type: 'deposit', amount: 'bukan-angka', time: START },
    { ticket: 'tanpa-waktu', type: 'deposit', amount: 1_000 },
    null,
  ];
  const ops = normalizeBalanceOperations(rows);
  assert.equal(ops.length, 3);
  assert.deepEqual(ops[0], {
    ticket: '101', type: 'deposit', amount: 500_000, timeMs: Date.UTC(2026, 11, 31, 2),
  });
  // Epoch detik dikonversi ke milidetik, epoch ms apa adanya.
  assert.equal(ops[1].timeMs, 1_767_225_600_000);
  assert.equal(ops[2].timeMs, 1_767_225_600_000);

  for (const key of ['operations', 'balanceOperations', 'data']) {
    assert.equal(normalizeBalanceOperations({ [key]: rows }).length, 3);
  }
  assert.deepEqual(normalizeBalanceOperations(null), []);
  assert.deepEqual(normalizeBalanceOperations({}), []);
});

test('findWithdrawalAfter: hanya withdrawal di dalam masa challenge', () => {
  const end = challengeEndAtMs(START);
  const ops = [
    { ticket: '1', type: 'charge', amount: -5_000, timeMs: START + DAY },
    { ticket: '2', type: 'commission', amount: -1_500, timeMs: START + DAY },
    { ticket: '3', type: 'deposit', amount: -50_000, timeMs: START + DAY },
    { ticket: '4', type: 'withdrawal', amount: -200_000, timeMs: START - DAY },
    { ticket: '5', type: 'withdrawal', amount: -200_000, timeMs: end },
  ];
  assert.equal(findWithdrawalAfter(ops, START, end), null);

  const withWd = [
    ...ops,
    { ticket: '6', type: 'withdrawal', amount: -100_000, timeMs: START + 5 * DAY },
    { ticket: '7', type: 'withdrawal', amount: -50_000, timeMs: START + 2 * DAY },
  ];
  // WD paling awal yang dikembalikan.
  assert.equal(findWithdrawalAfter(withWd, START, end).ticket, '7');
  // Tepat saat mulai termasuk masa challenge.
  assert.equal(
    findWithdrawalAfter([{ ticket: '8', type: 'withdrawal', amount: -1, timeMs: START }], START, end).ticket,
    '8',
  );
});

test('evaluate: WD menggugurkan, gratis dicabut, prioritas di atas ekuitas dan selesai', () => {
  const record = makeRecord();
  const wdAt = START + 3 * DAY;
  const result = evaluateChallenge(record, {
    nowMs: record.endAtMs + DAY, // sudah lewat masa challenge
    equity: 100_000, // di bawah level stop juga
    dailyPnl: -60_000,
    ops: [{ ticket: '9', type: 'withdrawal', amount: -150_000, timeMs: wdAt }],
  });
  assert.equal(result.status, 'DISQUALIFIED_WD');
  assert.equal(result.changed, true);
  assert.equal(result.reasonCode, 'WD_DETECTED');
  assert.equal(result.record.wdDetectedAtMs, wdAt);
  assert.equal(result.record.wdAmount, -150_000);
  assert.equal(result.record.discountEntitled, false);
  assert.equal(result.record.freeAdvancedUntilMs, record.endAtMs + DAY > record.freeAdvancedUntilMs
    ? record.freeAdvancedUntilMs
    : record.endAtMs + DAY);
  assert.equal(result.record.report.outcome, 'DISQUALIFIED_WD');
  // Record asal tidak diubah.
  assert.equal(record.status, 'ACTIVE');
});

test('evaluate: WD saat masih berjalan mencabut gratis sejak gugur', () => {
  const record = makeRecord();
  const nowMs = START + 3 * DAY;
  const result = evaluateChallenge(record, {
    nowMs,
    equity: 480_000,
    ops: [{ ticket: '9', type: 'withdrawal', amount: -10_000, timeMs: nowMs }],
  });
  assert.equal(result.status, 'DISQUALIFIED_WD');
  assert.equal(result.record.freeAdvancedUntilMs, nowMs);
});

test('evaluate: charge/commission broker tidak menggugurkan', () => {
  const record = makeRecord();
  const result = evaluateChallenge(record, {
    nowMs: START + 3 * DAY,
    equity: 490_000,
    ops: [
      { ticket: '1', type: 'charge', amount: -5_000, timeMs: START + DAY },
      { ticket: '2', type: 'commission', amount: -1_500, timeMs: START + DAY },
    ],
  });
  assert.equal(result.status, 'ACTIVE');
  assert.equal(result.changed, false);
});

test('evaluate: ekuitas tepat Rp250.000 berhenti, di atasnya lanjut', () => {
  const record = makeRecord();
  const stopped = evaluateChallenge(record, { nowMs: START + DAY, equity: 250_000, ops: [] });
  assert.equal(stopped.status, 'STOPPED_EQUITY');
  assert.equal(stopped.reasonCode, 'EQUITY_STOP');
  assert.equal(stopped.record.discountEntitled, false);
  assert.equal(stopped.record.report.totalPnl, -250_000);

  const alive = evaluateChallenge(record, { nowMs: START + DAY, equity: 250_001, ops: [] });
  assert.equal(alive.status, 'ACTIVE');
  assert.equal(alive.record.lastEquity, 250_001);
});

test('evaluate: selesai 30 hari tanpa WD berhak diskon Rp118.000', () => {
  const record = makeRecord();
  const before = evaluateChallenge(record, { nowMs: record.endAtMs - 1, equity: 620_000, ops: [] });
  assert.equal(before.status, 'ACTIVE');

  const done = evaluateChallenge(record, {
    nowMs: record.endAtMs,
    equity: 620_000,
    dailyPnl: 20_000,
    ops: [{ ticket: '1', type: 'deposit', amount: 500_000, timeMs: START - DAY }],
  });
  assert.equal(done.status, 'COMPLETED');
  assert.equal(done.reasonCode, 'COMPLETED_NO_WD');
  assert.equal(done.record.discountEntitled, true);
  assert.equal(done.record.discountPriceIdr, 118_000);
  assert.equal(done.record.report.daysElapsed, 30);
  assert.equal(done.record.report.totalPnl, 120_000);
});

test('evaluate: status akhir tidak diubah lagi, P&L harian hanya dicatat', () => {
  const record = makeRecord({ status: 'COMPLETED', discountEntitled: true });
  const result = evaluateChallenge(record, {
    nowMs: START + DAY,
    equity: 100_000,
    dailyPnl: -80_000,
    ops: [{ ticket: '9', type: 'withdrawal', amount: -1, timeMs: START + DAY }],
  });
  assert.equal(result.status, 'COMPLETED');
  assert.equal(result.changed, false);
  assert.equal(result.reasonCode, 'ALREADY_FINAL');

  // Rugi harian melewati batas tidak mengubah status di modul ini
  // (penegakannya di dailyGuard), hanya dicatat.
  const active = evaluateChallenge(makeRecord(), {
    nowMs: START + DAY, equity: 430_000, dailyPnl: -70_000, ops: [],
  });
  assert.equal(active.status, 'ACTIVE');
  assert.equal(active.record.lastDailyPnl, -70_000);
});

test('quotaRemaining: 50 pertama, satu orang satu kali', () => {
  assert.equal(quotaRemaining([]), 50);
  const records = Array.from({ length: 49 }, (_, i) => ({ uid: `u${i}` }));
  assert.equal(quotaRemaining(records), 1);
  records.push({ uid: 'u49' });
  assert.equal(quotaRemaining(records), 0);
  records.push({ uid: 'u50' });
  assert.equal(quotaRemaining(records), 0);
  // uid sama tidak menghabiskan kuota dua kali.
  assert.equal(quotaRemaining([{ uid: 'a' }, { uid: 'a' }, { uid: 'b' }]), 48);
});

test('orderAllowed: lot maks 0,01 dan maks 3 posisi', () => {
  const record = makeRecord();
  assert.deepEqual(orderAllowed(record, 0.01, 0), { ok: true });
  assert.deepEqual(orderAllowed(record, 0.01, 2), { ok: true });
  assert.equal(orderAllowed(record, 0.02, 0).ok, false);
  assert.equal(orderAllowed(record, 0.01, 3).ok, false);
  assert.equal(orderAllowed(record, 0, 0).ok, false);
  assert.equal(orderAllowed({ status: 'COMPLETED' }, 0.01, 0).ok, false);
  assert.equal(orderAllowed({ status: 'DISQUALIFIED_WD' }, 0.01, 0).ok, false);
});

test('validateChallengeStart dan createChallengeRecord', () => {
  assert.equal(validateChallengeStart({ currency: 'IDR', balance: 500_000, isReal: true }).ok, true);
  assert.equal(validateChallengeStart({ currency: 'IDR', balance: 499_999, isReal: true }).ok, false);
  assert.equal(validateChallengeStart({ currency: 'USD', balance: 32, isReal: true }).ok, true);
  assert.equal(validateChallengeStart({ currency: 'USD', balance: 31.99, isReal: true }).ok, false);
  assert.equal(validateChallengeStart({ currency: 'IDR', balance: 500_000, isReal: false }).ok, false);
  assert.equal(validateChallengeStart({ currency: 'EUR', balance: 10_000, isReal: true }).ok, false);

  const record = makeRecord();
  assert.equal(record.status, 'ACTIVE');
  assert.equal(record.endAtMs, challengeEndAtMs(START));
  assert.equal(record.freeAdvancedUntilMs, record.endAtMs);
  assert.equal(record.dailyLossLimit, 50_000);
  assert.equal(record.dailyProfitLimit, 100_000);
  assert.equal(record.equityStopLevel, 250_000);
  assert.equal(record.discountEntitled, false);
  assert.equal(record.discountPriceIdr, 118_000);

  assert.throws(() => createChallengeRecord({
    uid: 'x', accountLogin: '1', currency: 'IDR',
    initialBalance: 100_000, isReal: true, startAtMs: START,
  }));
  assert.throws(() => createChallengeRecord({
    uid: 'x', accountLogin: '1', currency: 'IDR',
    initialBalance: 500_000, isReal: false, startAtMs: START,
  }));
});

// --- Daftar dulu, deposit kemudian (pengguna 31 Des 2026) ---

test('daftar belum deposit: tercatat menunggu, kuota terikat, gratis belum aktif', () => {
  assert.equal(DEPOSIT_WINDOW_DAYS, 3);

  // Saldo di bawah minimum tidak menolak pendaftaran.
  assert.equal(validateChallengeRegistration({ currency: 'IDR', isReal: true }).ok, true);
  // Demo dan mata uang lain tetap ditolak.
  assert.equal(validateChallengeRegistration({ currency: 'IDR', isReal: false }).ok, false);
  assert.equal(validateChallengeRegistration({ currency: 'EUR', isReal: true }).ok, false);

  const pending = createPendingChallengeRecord({
    uid: 'user-pending', accountLogin: '12345678', currency: 'IDR',
    balance: 0, isReal: true, registeredAtMs: START,
  });
  assert.equal(pending.status, 'PENDING_DEPOSIT');
  assert.equal(pending.registeredAtMs, START);
  assert.equal(pending.depositDeadlineMs, START + 3 * DAY);
  assert.equal(pending.freeAdvancedUntilMs, 0);
  assert.equal(pending.discountEntitled, false);
  assert.equal(depositRemainingMs(pending, START), 3 * DAY);
  assert.equal(depositRemainingMs(pending, START + DAY), 2 * DAY);
  // Kuota terikat sejak pendaftaran.
  assert.equal(quotaRemaining([pending]), 49);
  assert.equal(freeRightUsed(pending), true);
  // Aturan order challenge belum aktif selama menunggu deposit.
  assert.equal(orderAllowed(pending, 0.01, 0).ok, false);

  // Saldo masih kurang: tetap menunggu, saldo terakhir dicatat.
  const still = evaluatePendingDeposit(pending, { nowMs: START + DAY, balance: 200_000 });
  assert.equal(still.status, 'PENDING_DEPOSIT');
  assert.equal(still.changed, false);
  assert.equal(still.reasonCode, 'STILL_PENDING');
  assert.equal(still.record.lastBalance, 200_000);
  // Saldo belum terbaca sebelum batas: tetap menunggu.
  assert.equal(
    evaluatePendingDeposit(pending, { nowMs: START + DAY, balance: null }).status,
    'PENDING_DEPOSIT',
  );
  assert.throws(() => createPendingChallengeRecord({
    uid: 'x', accountLogin: '1', currency: 'IDR',
    balance: 0, isReal: false, registeredAtMs: START,
  }));
});

test('aktivasi sesudah deposit: 30 hari dan gratis mulai saat aktivasi', () => {
  const pending = createPendingChallengeRecord({
    uid: 'user-pending', accountLogin: '12345678', currency: 'IDR',
    balance: 100_000, isReal: true, registeredAtMs: START,
  });
  const activatedAt = START + 2 * DAY;
  const result = evaluatePendingDeposit(pending, { nowMs: activatedAt, balance: 500_000 });
  assert.equal(result.status, 'ACTIVE');
  assert.equal(result.changed, true);
  assert.equal(result.reasonCode, 'ACTIVATED');
  assert.equal(result.record.initialBalance, 500_000);
  assert.equal(result.record.activatedAtMs, activatedAt);
  assert.equal(result.record.startAtMs, activatedAt);
  assert.equal(result.record.endAtMs, challengeEndAtMs(activatedAt));
  assert.equal(result.record.freeAdvancedUntilMs, result.record.endAtMs);
  assert.equal(result.record.dailyLossLimit, 50_000);
  assert.equal(result.record.dailyProfitLimit, 100_000);
  assert.equal(result.record.equityStopLevel, 250_000);
  assert.equal(dayNumber(result.record.startAtMs, activatedAt), 1);
  // Record asal tidak diubah.
  assert.equal(pending.status, 'PENDING_DEPOSIT');

  // Deposit lebih dari minimum: modal awal saldo terverifikasi apa adanya.
  const bigger = evaluatePendingDeposit(pending, { nowMs: START + DAY, balance: 750_000 });
  assert.equal(bigger.record.initialBalance, 750_000);
  assert.equal(bigger.record.dailyLossLimit, 75_000);

  // USD $32 juga mengaktifkan; $31,99 belum.
  const usd = createPendingChallengeRecord({
    uid: 'user-usd', accountLogin: '9', currency: 'USD',
    balance: 0, isReal: true, registeredAtMs: START,
  });
  assert.equal(evaluatePendingDeposit(usd, { nowMs: START, balance: 31.99 }).status, 'PENDING_DEPOSIT');
  assert.equal(evaluatePendingDeposit(usd, { nowMs: START, balance: 32 }).status, 'ACTIVE');

  // Tepat di batas 3 hari masih boleh aktivasi (inklusif).
  assert.equal(
    evaluatePendingDeposit(pending, { nowMs: START + 3 * DAY, balance: 500_000 }).status,
    'ACTIVE',
  );
  // Sudah aktif: evaluasi pending tidak mengubah apa-apa.
  assert.equal(
    evaluatePendingDeposit(result.record, { nowMs: activatedAt, balance: 0 }).reasonCode,
    'NOT_PENDING',
  );
});

test('kedaluwarsa 3 hari: kuota lepas, hak gratis tidak terbakar, boleh daftar lagi', () => {
  const pending = createPendingChallengeRecord({
    uid: 'user-pending', accountLogin: '12345678', currency: 'IDR',
    balance: 0, isReal: true, registeredAtMs: START,
  });
  // Lewat batas walau saldo akhirnya cukup: tidak terverifikasi tepat waktu.
  const expired = evaluatePendingDeposit(pending, {
    nowMs: START + 3 * DAY + 1, balance: 500_000,
  });
  assert.equal(expired.status, 'EXPIRED');
  assert.equal(expired.changed, true);
  assert.equal(expired.reasonCode, 'REGISTRATION_EXPIRED');
  assert.equal(expired.record.freeAdvancedUntilMs, 0);
  assert.equal(depositRemainingMs(expired.record, START + 4 * DAY), 0);
  // Kuota lepas dan hak gratis utuh.
  assert.equal(quotaRemaining([expired.record]), 50);
  assert.equal(freeRightUsed(expired.record), false);
  assert.equal(freeRightUsed(null), false);
  // Peserta lain tetap menghitung; yang kedaluwarsa tidak.
  assert.equal(quotaRemaining([expired.record, { uid: 'lain', status: 'ACTIVE' }]), 49);
  assert.equal(quotaRemaining([expired.record, { uid: 'lain', status: 'PENDING_DEPOSIT' }]), 49);

  // Saldo belum terbaca sesudah batas: tetap kedaluwarsa.
  assert.equal(
    evaluatePendingDeposit(pending, { nowMs: START + 4 * DAY, balance: null }).status,
    'EXPIRED',
  );
  // Daftar lagi sesudah kedaluwarsa: pendaftaran baru menunggu deposit.
  const again = createPendingChallengeRecord({
    uid: 'user-pending', accountLogin: '12345678', currency: 'IDR',
    balance: 0, isReal: true, registeredAtMs: START + 4 * DAY,
  });
  assert.equal(again.status, 'PENDING_DEPOSIT');
  assert.equal(again.depositDeadlineMs, START + 7 * DAY);
  assert.equal(quotaRemaining([again]), 49);
});
