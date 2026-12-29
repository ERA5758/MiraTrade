// Tes hapus rencana jurnal DayTrade: hanya lewati/BLOCK, hanya pemilik.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DayTradeJournalStore } from './daytrade.ts';
import { canDeleteDayTradeEntry } from '../src/engine/daytrade.ts';

assert.equal(canDeleteDayTradeEntry({ verdict: 'PASS', status: 'lewati' }), true);
assert.equal(canDeleteDayTradeEntry({ verdict: 'BLOCK', status: 'rencana' }), true);
assert.equal(canDeleteDayTradeEntry({ verdict: 'PASS', status: 'rencana' }), false);
assert.equal(canDeleteDayTradeEntry({ verdict: 'PASS', status: 'selesai' }), false);
assert.equal(canDeleteDayTradeEntry({ verdict: 'BLOCK', status: 'selesai' }), false);

const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'daytrade-journal-'));
const store = new DayTradeJournalStore(dir);
const base = {
  clientId: 'c', createdAtMs: 1, dayKey: '2026-12-30', side: 'SELL',
  setup: 'ema_pullback', session: 'NEW_YORK', entry: 3563.6, stopLoss: 3566.04,
  takeProfit: 3559.94, flatByMs: 2, reason: '', equityUsd: 10000, riskPct: 0.5,
  lot: 0.28, maxLossUsd: 69.72, rewardRisk: 1.5, blockReason: null,
  resultR: null, disciplineNote: '', updatedAtMs: 1,
};
const mk = (id, verdict, status) => ({ ...base, id, clientId: id, verdict, status });
store.add('user-a', mk('lewati', 'PASS', 'lewati'));
store.add('user-a', mk('block', 'BLOCK', 'rencana'));
store.add('user-a', mk('pass', 'PASS', 'rencana'));
store.add('user-a', mk('selesai', 'PASS', 'selesai'));

// Milik orang lain tidak bisa dihapus (tidak ditemukan di jurnal pemanggil).
assert.deepEqual(store.remove('user-b', 'lewati'), { ok: false, reason: 'not_found' });
// PASS tersimpan dan selesai ditolak.
assert.deepEqual(store.remove('user-a', 'pass'), { ok: false, reason: 'not_deletable' });
assert.deepEqual(store.remove('user-a', 'selesai'), { ok: false, reason: 'not_deletable' });
// Lewati dan BLOCK berhasil, permanen (store baru dari file yang sama).
assert.equal(store.remove('user-a', 'lewati').ok, true);
assert.equal(store.remove('user-a', 'block').ok, true);
const reloaded = new DayTradeJournalStore(dir);
assert.deepEqual(reloaded.list('user-a').map((e) => e.id).sort(), ['pass', 'selesai']);
fs.rmSync(dir, { recursive: true, force: true });
console.log('daytradeJournal.test.mjs OK');
