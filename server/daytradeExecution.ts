// Mira DayTrade Sprint 4 — inti eksekusi semi-otomatis AKUN DEMO.
// Satu rencana satu approval manusia; modul ini hanya berjalan sesudah
// dialog konfirmasi di UI. Pagar berlapis, semuanya server-side:
// paket Pro, rencana PASS tersimpan milik pengguna, risk gate dihitung
// ulang, harga belum bergerak jauh, akun tujuan wajib demo Exness
// (real selalu ditolak), kunci idempoten sebelum order dikirim.
// Dependensi disuntik supaya bisa dites dengan mock — tes tidak pernah
// mengirim order sungguhan ke akun siapa pun.

import {
  DAYTRADE_SETUPS,
  canExecuteDayTradeEntry,
  dayTradePriceMovedTooFar,
  isDayTradeDemoAccount,
  type DayTradeExecution,
  type DayTradeJournalEntry,
} from '../src/engine/daytrade.ts';

export interface DayTradeDemoSessionInfo {
  accountType?: string | null;
  isDemo?: boolean | null;
}

export type DayTradeOrderOutcome =
  | { kind: 'filled'; fillPrice?: number; ticket?: string }
  | { kind: 'rejected'; error: string }
  | { kind: 'unknown'; error: string };

export interface DayTradeExecutionDeps {
  /** Paket Pro terverifikasi server (sejajar Time Machine). */
  isPro: boolean;
  /** Sesi akun demo Exness pengguna; null bila belum terhubung. */
  demoSession: DayTradeDemoSessionInfo | null;
  /** Harga broker saat ini; null bila tidak terbaca/segar. */
  currentPrice: number | null;
  /** Verdict risk gate yang dihitung ulang server saat eksekusi. */
  riskVerdict: 'PASS' | 'BLOCK';
  riskBlockReason?: string | null;
  /** Kunci idempoten persisten sebelum order (store.claimExecution). */
  claim: () => { ok: boolean; entry?: DayTradeJournalEntry };
  /** Catat hasil eksekusi ke jurnal. */
  record: (patch: Partial<DayTradeExecution>) => DayTradeJournalEntry | null;
  /** Kirim order market ke akun demo lewat jalur broker yang ada. */
  placeOrder: (entry: DayTradeJournalEntry) => Promise<DayTradeOrderOutcome>;
  /** Snapshot WhatsApp sesudah eksekusi berhasil (idempoten). */
  sendSnapshot: (
    entry: DayTradeJournalEntry
  ) => { status: NonNullable<DayTradeExecution['waStatus']>; error?: string };
  nowMs: number;
}

export interface DayTradeExecutionResult {
  ok: boolean;
  httpStatus: number;
  error?: string;
  entry?: DayTradeJournalEntry;
  alreadyExecuted?: boolean;
}

export async function executeDayTradeDemoPlan(
  entry: DayTradeJournalEntry,
  deps: DayTradeExecutionDeps
): Promise<DayTradeExecutionResult> {
  if (!deps.isPro) {
    return {
      ok: false,
      httpStatus: 403,
      error: 'Eksekusi demo Mira DayTrade hanya untuk paket Pro.',
      entry,
    };
  }
  if (!canExecuteDayTradeEntry(entry)) {
    const already =
      entry.execution?.state === 'tereksekusi' ||
      entry.execution?.state === 'mengirim' ||
      entry.execution?.state === 'perlu_cek_manual';
    return {
      ok: false,
      httpStatus: 409,
      alreadyExecuted: already,
      error:
        entry.execution?.state === 'tereksekusi'
          ? 'Rencana ini sudah dieksekusi di akun demo. Satu rencana hanya dieksekusi sekali.'
          : entry.execution?.state === 'perlu_cek_manual'
            ? 'Hasil eksekusi rencana ini belum diketahui. Periksa posisi akun demo Anda dulu; jangan kirim ulang supaya tidak dobel.'
            : entry.execution?.state === 'mengirim'
              ? 'Eksekusi rencana ini sedang berjalan. Tunggu hasilnya, jangan klik lagi.'
              : 'Hanya rencana PASS yang tersimpan dan belum dieksekusi yang bisa dieksekusi.',
      entry,
    };
  }
  if (!deps.demoSession) {
    return {
      ok: false,
      httpStatus: 409,
      error:
        'Akun demo Exness belum terhubung di server. Hubungkan akun demo Exness Anda dulu (menu akun broker), lalu coba lagi. Order tidak dikirim ke mana pun.',
      entry,
    };
  }
  if (!isDayTradeDemoAccount(deps.demoSession)) {
    return {
      ok: false,
      httpStatus: 403,
      error:
        'Akun broker yang terhubung bukan akun demo terverifikasi, jadi eksekusi DayTrade ditolak. Sprint 4 hanya akun demo; akun real tidak pernah dipakai.',
      entry,
    };
  }
  if (deps.riskVerdict !== 'PASS') {
    return {
      ok: false,
      httpStatus: 409,
      error: `Risk gate menahan eksekusi sekarang: ${deps.riskBlockReason || 'kondisi berubah sejak rencana disimpan.'}`,
      entry,
    };
  }
  if (deps.currentPrice === null || !(deps.currentPrice > 0)) {
    return {
      ok: false,
      httpStatus: 503,
      error:
        'Harga broker akun demo belum terbaca/segar, jadi eksekusi ditahan. Coba lagi sebentar.',
      entry,
    };
  }
  if (dayTradePriceMovedTooFar(entry, deps.currentPrice)) {
    return {
      ok: false,
      httpStatus: 409,
      error: `Harga sudah bergerak ke ${fmt(deps.currentPrice)} dari entry rencana ${fmt(entry.entry)}. Eksekusi ditahan; analisis ulang supaya rencananya segar.`,
      entry,
    };
  }

  // Kunci idempoten persisten SEBELUM order dikirim.
  const claimed = deps.claim();
  if (!claimed.ok) {
    return {
      ok: false,
      httpStatus: 409,
      alreadyExecuted: true,
      error: 'Rencana ini sudah diklaim eksekusi lain. Satu rencana hanya dieksekusi sekali.',
      entry: claimed.entry || entry,
    };
  }

  let outcome: DayTradeOrderOutcome;
  try {
    outcome = await deps.placeOrder(entry);
  } catch (err) {
    outcome = {
      kind: 'unknown',
      error: err instanceof Error ? err.message : 'Jawaban broker tidak sampai.',
    };
  }

  if (outcome.kind === 'rejected') {
    // Terbukti tidak terkirim: tercatat jujur, boleh dicoba lagi.
    const updated = deps.record({ state: 'gagal', error: outcome.error });
    return { ok: false, httpStatus: 502, error: outcome.error, entry: updated || entry };
  }
  if (outcome.kind === 'unknown') {
    const updated = deps.record({ state: 'perlu_cek_manual', error: outcome.error });
    return {
      ok: false,
      httpStatus: 409,
      error: `Hasil order belum diketahui: ${outcome.error} Periksa posisi akun demo Anda; jangan kirim ulang supaya tidak dobel.`,
      entry: updated || entry,
    };
  }

  let updated =
    deps.record({
      state: 'tereksekusi',
      executedAtMs: deps.nowMs,
      fillPrice: outcome.fillPrice,
      ticket: outcome.ticket,
      error: undefined,
    }) || entry;

  // Snapshot WhatsApp: kegagalannya tidak membatalkan eksekusi, tetapi
  // statusnya tercatat jujur di jurnal (tidak diam-diam terkirim).
  try {
    const wa = deps.sendSnapshot(updated);
    updated = deps.record({ waStatus: wa.status, waError: wa.error }) || updated;
  } catch (err) {
    updated =
      deps.record({
        waStatus: 'FAILED',
        waError: err instanceof Error ? err.message : 'Snapshot WhatsApp gagal.',
      }) || updated;
  }
  return { ok: true, httpStatus: 200, entry: updated };
}

function fmt(v: number): string {
  return v.toLocaleString('id-ID', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

export function dayTradeSetupLabel(entry: Pick<DayTradeJournalEntry, 'setup'>): string {
  return DAYTRADE_SETUPS.find((s) => s.id === entry.setup)?.label || entry.setup;
}

/** Caption snapshot WhatsApp sesudah eksekusi demo berhasil. */
export function formatDayTradeWaCaption(entry: DayTradeJournalEntry): string {
  const exec = entry.execution;
  const lines = [
    `*Mira DayTrade — Eksekusi AKUN DEMO*`,
    `XAUUSD ${entry.side} · ${dayTradeSetupLabel(entry)} · sesi ${entry.session === 'LONDON' ? 'London' : 'New York'}`,
    `Entry rencana ${fmt(entry.entry)}${exec?.fillPrice ? ` · terisi ${fmt(exec.fillPrice)}` : ''} · SL ${fmt(entry.stopLoss)} · TP ${fmt(entry.takeProfit)}`,
    `Lot ${entry.lot.toFixed(2).replace('.', ',')} · max rugi $${fmt(entry.maxLossUsd)} · reward:risk ${String(entry.rewardRisk).replace('.', ',')}R`,
  ];
  if (entry.timeMachineVerdict) {
    lines.push(`Time Machine: ${entry.timeMachineVerdict}`);
  }
  if (entry.reason) lines.push(`Alasan: ${entry.reason.slice(0, 200)}`);
  lines.push(
    '',
    'Akun demo untuk edukasi dan latihan disiplin. Bukan saran investasi dan bukan janji profit.'
  );
  return lines.join('\n');
}
