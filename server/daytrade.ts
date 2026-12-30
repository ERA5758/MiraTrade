// Mira DayTrade — penyimpanan server Sprint 1 (jurnal) + Sprint 2 (candle).
// Pola sama dengan WaNotificationStore: file JSON di data dir (Railway Volume
// bila terpasang), tulis atomik tmp+rename. Tanpa eksekusi order apa pun.

import fs from 'node:fs';
import path from 'node:path';
import { canDeleteDayTradeEntry, canExecuteDayTradeEntry, dayTradeSymbolSpec, isDayTradeSymbol } from '../src/engine/daytrade.ts';
import type {
  DayTradeCandle,
  DayTradeExecution,
  DayTradeJournalEntry,
  DayTradePlanInput,
  DayTradeSession,
  DayTradeSetup,
  DayTradeSide,
  DayTradeSymbol,
} from '../src/engine/daytrade.ts';

function readJsonFile<T>(filePath: string, fallback: T): T {
  try {
    if (fs.existsSync(filePath)) {
      return JSON.parse(fs.readFileSync(filePath, 'utf8')) as T;
    }
  } catch {
    // File rusak tidak boleh menjatuhkan server; mulai dari kosong dan
    // keadaan itu terlihat dari jurnal yang kosong, bukan disembunyikan.
  }
  return fallback;
}

function writeJsonAtomic(filePath: string, value: unknown): boolean {
  try {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tmp = `${filePath}.tmp-${process.pid}`;
    fs.writeFileSync(tmp, JSON.stringify(value), { mode: 0o600 });
    fs.renameSync(tmp, filePath);
    return true;
  } catch (err) {
    console.warn('[daytrade] gagal menyimpan:', (err as Error)?.message);
    return false;
  }
}

export class DayTradeJournalStore {
  private records = new Map<string, DayTradeJournalEntry[]>();
  private filePath: string;

  constructor(dataDir: string) {
    this.filePath = path.join(dataDir, 'daytrade-journal.json');
    const parsed = readJsonFile<Record<string, DayTradeJournalEntry[]>>(this.filePath, {});
    for (const [uid, entries] of Object.entries(parsed || {})) {
      if (Array.isArray(entries)) this.records.set(uid, entries.slice(-500));
    }
  }

  list(uid: string): DayTradeJournalEntry[] {
    return [...(this.records.get(uid) || [])].sort((a, b) => b.createdAtMs - a.createdAtMs);
  }

  /** Idempotent per clientId: kirim ulang rencana yang sama tidak menggandakan jurnal. */
  add(uid: string, entry: DayTradeJournalEntry): { entry: DayTradeJournalEntry; created: boolean } {
    const mine = this.records.get(uid) || [];
    const existing = mine.find((e) => e.clientId === entry.clientId);
    if (existing) return { entry: existing, created: false };
    mine.push(entry);
    this.records.set(uid, mine.slice(-500));
    writeJsonAtomic(this.filePath, Object.fromEntries(this.records));
    return { entry, created: true };
  }

  /** Hapus permanen rencana milik uid sendiri, hanya lewati/BLOCK. */
  remove(
    uid: string,
    id: string
  ): { ok: true; entry: DayTradeJournalEntry } | { ok: false; reason: 'not_found' | 'not_deletable' } {
    const mine = this.records.get(uid) || [];
    const idx = mine.findIndex((e) => e.id === id);
    if (idx < 0) return { ok: false, reason: 'not_found' };
    const entry = mine[idx];
    if (!canDeleteDayTradeEntry(entry)) return { ok: false, reason: 'not_deletable' };
    mine.splice(idx, 1);
    this.records.set(uid, mine);
    writeJsonAtomic(this.filePath, Object.fromEntries(this.records));
    return { ok: true, entry };
  }

  get(uid: string, id: string): DayTradeJournalEntry | null {
    return (this.records.get(uid) || []).find((e) => e.id === id) || null;
  }

  /**
   * Kunci idempoten eksekusi demo: sinkron + persisten SEBELUM order
   * dikirim, jadi klik ganda/retry tidak pernah membuat order kedua.
   * Hanya rencana PASS tersimpan belum dieksekusi (atau gagal terbukti).
   */
  claimExecution(
    uid: string,
    id: string,
    nowMs: number,
    accountKind: 'demo' | 'real' = 'demo'
  ):
    | { ok: true; entry: DayTradeJournalEntry }
    | { ok: false; reason: 'not_found' | 'not_executable'; entry?: DayTradeJournalEntry } {
    const entry = this.get(uid, id);
    if (!entry) return { ok: false, reason: 'not_found' };
    if (!canExecuteDayTradeEntry(entry)) return { ok: false, reason: 'not_executable', entry };
    entry.execution = { state: 'mengirim', attemptedAtMs: nowMs, accountKind };
    entry.updatedAtMs = nowMs;
    writeJsonAtomic(this.filePath, Object.fromEntries(this.records));
    return { ok: true, entry };
  }

  /** Perbarui keadaan eksekusi (hasil order / WA / pemantauan). */
  updateExecution(
    uid: string,
    id: string,
    patch: Partial<DayTradeExecution>
  ): DayTradeJournalEntry | null {
    const entry = this.get(uid, id);
    if (!entry || !entry.execution) return null;
    entry.execution = { ...entry.execution, ...patch };
    entry.updatedAtMs = Date.now();
    writeJsonAtomic(this.filePath, Object.fromEntries(this.records));
    return entry;
  }

  update(
    uid: string,
    id: string,
    patch: Partial<Pick<DayTradeJournalEntry, 'status' | 'resultR' | 'disciplineNote'>>
  ): DayTradeJournalEntry | null {
    const mine = this.records.get(uid) || [];
    const entry = mine.find((e) => e.id === id);
    if (!entry) return null;
    if (
      patch.status === 'lewati' &&
      entry.execution &&
      entry.execution.state !== 'gagal'
    ) {
      return entry;
    }
    if (patch.status) entry.status = patch.status;
    if (patch.resultR !== undefined) entry.resultR = patch.resultR;
    if (patch.disciplineNote !== undefined) entry.disciplineNote = patch.disciplineNote;
    entry.updatedAtMs = Date.now();
    writeJsonAtomic(this.filePath, Object.fromEntries(this.records));
    return entry;
  }
}

/**
 * Penyimpanan candle M5 XAUUSD untuk Time Machine. Backfill dari sumber
 * candle yang sudah dipakai aplikasi (Yahoo GC=F), digabung per timestamp
 * supaya cakupan tumbuh dan tidak hilang saat sumber sedang gagal.
 */
export class DayTradeCandleStore {
  private candles: DayTradeCandle[] = [];
  private filePath: string;
  source = 'yahoo_gc_f';
  symbol: DayTradeSymbol = 'XAUUSD';
  updatedAtMs = 0;

  constructor(dataDir: string, symbol: DayTradeSymbol = 'XAUUSD') {
    this.symbol = symbol;
    this.source = `yahoo_${dayTradeSymbolSpec(symbol).yahooSymbol.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
    this.filePath = path.join(dataDir, `daytrade-candles-${symbol.toLowerCase()}-m5.json`);
    const parsed = readJsonFile<{ candles?: DayTradeCandle[]; updatedAtMs?: number }>(
      this.filePath,
      {}
    );
    if (Array.isArray(parsed.candles)) {
      this.candles = parsed.candles.filter(
        (c) => c && c.time > 0 && [c.open, c.high, c.low, c.close].every((v) => v > 0)
      );
    }
    this.updatedAtMs = Number(parsed.updatedAtMs || 0);
  }

  all(): DayTradeCandle[] {
    return this.candles;
  }

  coverage(): { candles: number; fromMs: number; toMs: number; updatedAtMs: number; source: string } {
    return {
      candles: this.candles.length,
      fromMs: this.candles.length ? this.candles[0].time * 1000 : 0,
      toMs: this.candles.length ? this.candles[this.candles.length - 1].time * 1000 : 0,
      updatedAtMs: this.updatedAtMs,
      source: this.source,
    };
  }

  merge(incoming: DayTradeCandle[]): number {
    if (!incoming.length) return this.candles.length;
    const byTime = new Map<number, DayTradeCandle>();
    for (const c of this.candles) byTime.set(c.time, c);
    for (const c of incoming) {
      if (c.time > 0 && [c.open, c.high, c.low, c.close].every((v) => Number.isFinite(v) && v > 0)) {
        byTime.set(c.time, c);
      }
    }
    // Simpan maksimal ~75 hari M5 supaya file tidak tumbuh tanpa batas.
    const cutoff = Math.floor(Date.now() / 1000) - 75 * 86400;
    this.candles = Array.from(byTime.values())
      .filter((c) => c.time >= cutoff)
      .sort((a, b) => a.time - b.time);
    this.updatedAtMs = Date.now();
    writeJsonAtomic(this.filePath, { candles: this.candles, updatedAtMs: this.updatedAtMs });
    return this.candles.length;
  }
}

// ---------------------------------------------------------------------------
// Validasi input rencana dari klien (server tidak percaya angka mentah)
// ---------------------------------------------------------------------------

const SETUPS: DayTradeSetup[] = ['session_breakout', 'ema_pullback', 'breakout_retest'];

export function normalizeDayTradePlan(raw: unknown): DayTradePlanInput | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Record<string, unknown>;
  const side = String(r.side || '').toUpperCase() as DayTradeSide;
  const setup = String(r.setup || '') as DayTradeSetup;
  const symbolRaw = String(r.symbol || 'XAUUSD').toUpperCase();
  if (!isDayTradeSymbol(symbolRaw)) return null;
  const symbol = symbolRaw;
  const session = String(r.session || '').toUpperCase() as DayTradeSession;
  const entry = Number(r.entry);
  const stopLoss = Number(r.stopLoss);
  const takeProfit = Number(r.takeProfit);
  const flatByMs = Number(r.flatByMs);
  if (side !== 'BUY' && side !== 'SELL') return null;
  if (!SETUPS.includes(setup)) return null;
  if (dayTradeSymbolSpec(symbol).allDay) {
    if (session !== 'ALL_DAY' && session !== 'LONDON' && session !== 'NEW_YORK') return null;
  } else if (session !== 'LONDON' && session !== 'NEW_YORK') return null;
  if (![entry, stopLoss, takeProfit].every((v) => Number.isFinite(v) && v > 0)) return null;
  if (!Number.isFinite(flatByMs) || flatByMs <= 0) return null;
  return {
    symbol,
    side,
    setup,
    session,
    entry,
    stopLoss,
    takeProfit,
    flatByMs,
    reason: String(r.reason || '').slice(0, 280),
  };
}

export function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}
