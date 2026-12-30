// Tes Sprint 4 eksekusi demo DayTrade dengan mock jalur order.
// TIDAK ada order sungguhan: placeOrder selalu fungsi mock lokal.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DayTradeJournalStore } from './daytrade.ts';
import {
  executeDayTradeDemoPlan,
  formatDayTradeWaCaption,
} from './daytradeExecution.ts';
import { dayTradeSnapshotDataUrl } from './scannerSnapshotPng.ts';
import { WaMergeQueue, defaultWaPrefs, sanitizeWaPrefs } from './waNotifications.ts';
import {
  canDeleteDayTradeEntry,
  canExecuteDayTradeEntry,
  isDayTradeDemoAccount,
} from '../src/engine/daytrade.ts';

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daytrade-exec-'));
const store = new DayTradeJournalStore(dir);
const base = {
  clientId: 'c1', createdAtMs: 1, dayKey: '2026-12-30', side: 'BUY',
  setup: 'ema_pullback', session: 'NEW_YORK', entry: 3551.9, stopLoss: 3546.9,
  takeProfit: 3559.4, flatByMs: 9999999999999, reason: 'pullback zona fib',
  equityUsd: 10000, riskPct: 0.5, lot: 0.1, maxLossUsd: 50, rewardRisk: 1.5,
  verdict: 'PASS', blockReason: null, status: 'rencana',
  timeMachineVerdict: 'Mendekati lempar koin — bukan keunggulan yang jelas.',
  resultR: null, disciplineNote: '', updatedAtMs: 1,
};
let seq = 0;
const mkEntry = (patch = {}) => {
  seq += 1;
  const e = { ...base, id: `plan-${seq}`, clientId: `c${seq}`, ...patch };
  store.add('user-a', e);
  return store.get('user-a', e.id);
};
const deps = (entry, over = {}) => ({
  canExecute: true,
  target: 'demo',
  accountSession: { accountType: 'TRIAL', isDemo: true },
  currentPrice: entry.entry + 0.4,
  riskVerdict: 'PASS',
  claim: () => {
    const c = store.claimExecution('user-a', entry.id, 1000, over.target || 'demo');
    return c.ok ? { ok: true, entry: c.entry } : { ok: false, entry: c.entry };
  },
  record: (patch) => store.updateExecution('user-a', entry.id, patch),
  placeOrder: async () => ({ kind: 'filled', fillPrice: entry.entry + 0.5, ticket: 'T-1' }),
  sendSnapshot: () => ({ status: 'QUEUED' }),
  nowMs: 2000,
  ...over,
});

// Pagar akun demo: real dan tidak diketahui ditolak, demo diterima.
assert.equal(isDayTradeDemoAccount({ accountType: 'REAL', isDemo: false }), false);
assert.equal(isDayTradeDemoAccount({ accountType: 'REAL', isDemo: null }), false);
assert.equal(isDayTradeDemoAccount({ accountType: 'TRIAL', isDemo: false }), false);
assert.equal(isDayTradeDemoAccount({ accountType: 'TRIAL', isDemo: null }), true);
assert.equal(isDayTradeDemoAccount({ accountType: 'REAL', isDemo: true }), true);

// Basic (canExecute false) 403, order tidak dikirim.
{
  const e = mkEntry();
  let orders = 0;
  const r = await executeDayTradeDemoPlan(e, deps(e, {
    canExecute: false,
    placeOrder: async () => { orders += 1; return { kind: 'filled' }; },
  }));
  assert.equal(r.httpStatus, 403);
  assert.equal(orders, 0);
  assert.equal(store.get('user-a', e.id).execution, undefined);
}

// Akun real ditolak selalu.
{
  const e = mkEntry();
  let orders = 0;
  const r = await executeDayTradeDemoPlan(e, deps(e, {
    accountSession: { accountType: 'REAL', isDemo: false },
    placeOrder: async () => { orders += 1; return { kind: 'filled' }; },
  }));
  assert.equal(r.httpStatus, 403);
  assert.equal(orders, 0);
}

// Tanpa akun demo terhubung: jujur, tidak pura-pura terkirim.
{
  const e = mkEntry();
  const r = await executeDayTradeDemoPlan(e, deps(e, { accountSession: null }));
  assert.equal(r.httpStatus, 409);
  assert.match(r.error, /belum terhubung/);
}

// Risk gate BLOCK saat eksekusi ditolak.
{
  const e = mkEntry();
  let orders = 0;
  const r = await executeDayTradeDemoPlan(e, deps(e, {
    riskVerdict: 'BLOCK',
    riskBlockReason: 'Duplikat arah yang sama.',
    placeOrder: async () => { orders += 1; return { kind: 'filled' }; },
  }));
  assert.equal(r.httpStatus, 409);
  assert.match(r.error, /Risk gate/);
  assert.equal(orders, 0);
}

// Harga bergerak terlalu jauh ditolak minta analisis ulang.
{
  const e = mkEntry();
  const r = await executeDayTradeDemoPlan(e, deps(e, { currentPrice: e.entry + 9 }));
  assert.equal(r.httpStatus, 409);
  assert.match(r.error, /analisis ulang/);
}

// Sukses: tereksekusi, fill+ticket tercatat, snapshot antre, tidak bisa
// dieksekusi/dihapus lagi (idempoten klik ganda = satu order).
{
  const e = mkEntry();
  let orders = 0;
  let snapshots = 0;
  const d = deps(e, {
    placeOrder: async () => { orders += 1; return { kind: 'filled', fillPrice: 3552.4, ticket: 'T-9' }; },
    sendSnapshot: () => { snapshots += 1; return { status: 'QUEUED' }; },
  });
  const r1 = await executeDayTradeDemoPlan(e, d);
  assert.equal(r1.ok, true);
  assert.equal(r1.entry.execution.state, 'tereksekusi');
  assert.equal(r1.entry.execution.fillPrice, 3552.4);
  assert.equal(r1.entry.execution.ticket, 'T-9');
  assert.equal(r1.entry.execution.waStatus, 'QUEUED');
  const again = store.get('user-a', e.id);
  assert.equal(canExecuteDayTradeEntry(again), false);
  assert.equal(canDeleteDayTradeEntry(again), false);
  const r2 = await executeDayTradeDemoPlan(again, d);
  assert.equal(r2.ok, false);
  assert.equal(r2.alreadyExecuted, true);
  assert.equal(orders, 1);
  assert.equal(snapshots, 1);
  // Caption snapshot: demo + edukasi + verdict Time Machine.
  const caption = formatDayTradeWaCaption(again);
  assert.match(caption, /AKUN DEMO/);
  assert.match(caption, /lempar koin/);
  assert.match(caption, /Bukan saran investasi/);
}

// Klik ganda bersamaan: klaim kedua gagal, hanya satu order.
{
  const e = mkEntry();
  let orders = 0;
  const slow = deps(e, {
    placeOrder: async () => {
      orders += 1;
      await new Promise((r) => setTimeout(r, 30));
      return { kind: 'filled', ticket: 'T-10' };
    },
  });
  const [r1, r2] = await Promise.all([
    executeDayTradeDemoPlan(e, slow),
    executeDayTradeDemoPlan(store.get('user-a', e.id), slow),
  ]);
  assert.equal([r1, r2].filter((r) => r.ok).length, 1);
  assert.equal(orders, 1);
}

// Kegagalan order terbukti: tercatat 'gagal' + alasan, boleh coba lagi.
{
  const e = mkEntry();
  const r = await executeDayTradeDemoPlan(e, deps(e, {
    placeOrder: async () => ({ kind: 'rejected', error: 'Order demo ditolak broker: no money' }),
  }));
  assert.equal(r.ok, false);
  const after = store.get('user-a', e.id);
  assert.equal(after.execution.state, 'gagal');
  assert.match(after.execution.error, /no money/);
  assert.equal(canExecuteDayTradeEntry(after), true);
  const retry = await executeDayTradeDemoPlan(after, deps(after));
  assert.equal(retry.ok, true);
}

// Hasil tidak diketahui: perlu cek manual, tidak bisa kirim ulang.
{
  const e = mkEntry();
  const r = await executeDayTradeDemoPlan(e, deps(e, {
    placeOrder: async () => ({ kind: 'unknown', error: 'jawaban broker tidak sampai' }),
  }));
  assert.equal(r.ok, false);
  const after = store.get('user-a', e.id);
  assert.equal(after.execution.state, 'perlu_cek_manual');
  assert.equal(canExecuteDayTradeEntry(after), false);
  assert.equal(canDeleteDayTradeEntry(after), false);
}

// Snapshot belum grup: status jujur tercatat, eksekusi tetap sah.
{
  const e = mkEntry();
  const r = await executeDayTradeDemoPlan(e, deps(e, {
    sendSnapshot: () => ({ status: 'SKIPPED_NO_GROUP', error: 'Grup belum dipilih.' }),
  }));
  assert.equal(r.ok, true);
  assert.equal(r.entry.execution.waStatus, 'SKIPPED_NO_GROUP');
}

// Snapshot PNG DayTrade terbentuk dari candle fixture.
{
  const candles = Array.from({ length: 40 }, (_, i) => {
    const c = 3548 + i * 0.1;
    return { open: c, high: c + 0.4, low: c - 0.4, close: c + 0.1 };
  });
  const url = dayTradeSnapshotDataUrl({
    side: 'BUY', setupLabel: 'EMA Pullback', sessionLabel: 'New York',
    entry: 3551.9, stopLoss: 3546.9, takeProfit: 3559.4,
    lot: 0.1, maxLossUsd: 50, fillPrice: 3552.4, candles,
  });
  assert.ok(url.startsWith('data:image/png;base64,'));
  assert.ok(url.length > 5000);
}

// Antrean gambar WA idempoten per rencana + pref daytrade.
{
  const q = new WaMergeQueue();
  const msg = {
    uid: 'u1', type: 'daytrade', lines: [], firstAtMs: 1, attempts: 0,
    idempotencyKey: 'k1', imageDataUrl: 'data:image/png;base64,x',
    caption: 'c', imageKey: 'daytrade-plan-1',
  };
  q.enqueueImage(msg);
  q.enqueueImage({ ...msg });
  assert.equal(q.size, 1);
  assert.equal(defaultWaPrefs().daytrade, true);
  assert.equal(sanitizeWaPrefs({ daytrade: false }).daytrade, false);
}


// Target real: tanpa persetujuan risiko ditolak, order tidak dikirim.
{
  const e = mkEntry();
  let orders = 0;
  const r = await executeDayTradeDemoPlan(e, deps(e, {
    target: 'real',
    accountSession: { accountType: 'REAL', isDemo: false },
    placeOrder: async () => { orders += 1; return { kind: 'filled' }; },
  }));
  assert.equal(r.httpStatus, 403);
  assert.match(r.error, /uang asli/);
  assert.equal(orders, 0);
}
// Target real dengan akun demo/Cent ditolak walau sudah centang risiko.
for (const sess of [
  { accountType: 'TRIAL', isDemo: true },
  { accountType: 'REAL', isDemo: false, isCent: true },
  { accountType: 'REAL', isDemo: null },
]) {
  const e = mkEntry();
  const r = await executeDayTradeDemoPlan(e, deps(e, {
    target: 'real', riskConsent: true, accountSession: sess,
  }));
  assert.equal(r.httpStatus, 403);
}
// Target real sah (mock): tereksekusi berlabel real, caption AKUN REAL.
{
  const e = mkEntry();
  const r = await executeDayTradeDemoPlan(e, deps(e, {
    target: 'real', riskConsent: true,
    accountSession: { accountType: 'REAL', isDemo: false },
  }));
  assert.equal(r.ok, true);
  assert.equal(r.entry.execution.accountKind, 'real');
  const caption = formatDayTradeWaCaption(store.get('user-a', e.id));
  assert.match(caption, /AKUN REAL/);
  assert.match(caption, /uang asli bisa rugi/);
  assert.doesNotMatch(caption, /AKUN DEMO/);
}
// Snapshot PNG real terbentuk (banner AKUN REAL).
{
  const candles = Array.from({ length: 40 }, (_, i) => {
    const c = 3548 + i * 0.1;
    return { open: c, high: c + 0.4, low: c - 0.4, close: c + 0.1 };
  });
  const url = dayTradeSnapshotDataUrl({
    side: 'BUY', setupLabel: 'EMA Pullback', sessionLabel: 'New York',
    entry: 3551.9, stopLoss: 3546.9, takeProfit: 3559.4,
    lot: 0.1, maxLossUsd: 50, fillPrice: 3552.4, accountKind: 'real', candles,
  });
  assert.ok(url.startsWith('data:image/png;base64,'));
}

// Spesifikasi pair tak terverifikasi memblokir eksekusi; caption menyebut pair.
{
  const e = mkEntry({ symbol: 'EURUSD', entry: 1.085, stopLoss: 1.08, takeProfit: 1.0925 });
  const r = await executeDayTradeDemoPlan(e, deps(e, { specVerified: false, currentPrice: 1.0852 }));
  assert.equal(r.ok, false);
  assert.match(r.error, /EURUSD/);
  assert.match(r.error, /belum terverifikasi/);
  const caption = formatDayTradeWaCaption({ ...e, execution: { state: 'tereksekusi', accountKind: 'demo', fillPrice: 1.0852 } });
  assert.match(caption, /EURUSD BUY/);
  assert.match(caption, /1,08500/);
}

fs.rmSync(dir, { recursive: true, force: true });
console.log('daytradeExecution.test.mjs OK');
