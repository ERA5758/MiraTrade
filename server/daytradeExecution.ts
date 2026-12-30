// Mira DayTrade — inti eksekusi semi-otomatis demo/real (Advanced & Pro).
// Satu rencana satu approval manusia; modul ini hanya berjalan sesudah
// dialog konfirmasi di UI. Pagar berlapis, semuanya server-side:
// paket Advanced/Pro, rencana PASS tersimpan milik pengguna, risk gate dihitung
// ulang, harga belum bergerak jauh, akun tujuan sesuai pilihan demo/real
// dan terklasifikasi jelas broker (real wajib persetujuan risiko eksplisit),
// kunci idempoten sebelum order dikirim.
// Dependensi disuntik supaya bisa dites dengan mock — tes tidak pernah
// mengirim order sungguhan ke akun siapa pun.

import {
  DAYTRADE_SETUPS,
  dayTradeSymbolSpec,
  canExecuteDayTradeEntry,
  dayTradePriceMovedTooFar,
  isDayTradeDemoAccount,
  isDayTradeRealAccount,
  type DayTradeExecution,
  type DayTradeJournalEntry,
} from '../src/engine/daytrade.ts';

export interface DayTradeDemoSessionInfo {
  accountType?: string | null;
  isDemo?: boolean | null;
  isCent?: boolean;
}

export type DayTradeOrderOutcome =
  | { kind: 'filled'; fillPrice?: number; ticket?: string }
  | { kind: 'rejected'; error: string }
  | { kind: 'unknown'; error: string };

export interface DayTradeExecutionDeps {
  /** Paket Advanced/Pro terverifikasi server (sejajar Time Machine). */
  canExecute: boolean;
  /** Pilihan akun tujuan; default demo di UI. */
  target: 'demo' | 'real';
  /** Persetujuan risiko uang asli (wajib true untuk target real). */
  riskConsent?: boolean;
  /** Sesi akun Exness pengguna sesuai target; null bila belum terhubung. */
  accountSession: DayTradeDemoSessionInfo | null;
  /** Harga broker saat ini; null bila tidak terbaca/segar. */
  currentPrice: number | null;
  /** Spesifikasi pair terverifikasi dari broker (digits/kontrak cocok). */
  specVerified?: boolean;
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
  if (!deps.canExecute) {
    return {
      ok: false,
      httpStatus: 403,
      error: 'Eksekusi demo Mira DayTrade untuk paket Advanced & Pro. Upgrade ke Advanced untuk membuka.',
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
  if (deps.target === 'real' && deps.riskConsent !== true) {
    return {
      ok: false,
      httpStatus: 403,
      error:
        'Eksekusi akun real wajib persetujuan risiko eksplisit: centang "Saya paham ini uang asli dan bisa rugi sampai max loss" dulu. Order tidak dikirim.',
      entry,
    };
  }
  if (!deps.accountSession) {
    return {
      ok: false,
      httpStatus: 409,
      error:
        deps.target === 'real'
          ? 'Akun real Exness belum terhubung di server. Hubungkan akun Standard real Anda dulu (menu akun broker), lalu coba lagi. Order tidak dikirim ke mana pun.'
          : 'Akun demo Exness belum terhubung di server. Hubungkan akun demo Exness Anda dulu (menu akun broker), lalu coba lagi. Order tidak dikirim ke mana pun.',
      entry,
    };
  }
  const accountMatchesTarget =
    deps.target === 'real'
      ? isDayTradeRealAccount(deps.accountSession)
      : isDayTradeDemoAccount(deps.accountSession);
  if (!accountMatchesTarget) {
    return {
      ok: false,
      httpStatus: 403,
      error:
        deps.target === 'real'
          ? 'Akun broker yang terhubung bukan akun Standard real terverifikasi (demo/Cent/tidak terverifikasi ditolak untuk target real), jadi eksekusi ditolak.'
          : 'Akun broker yang terhubung bukan akun demo terverifikasi, jadi eksekusi demo ditolak. Pilih target Real bila memang mau memakai uang asli.',
      entry,
    };
  }
  if (deps.specVerified === false) {
    return {
      ok: false,
      httpStatus: 409,
      error: `Spesifikasi ${entry.symbol || 'XAUUSD'} di akun broker belum terverifikasi (digits/kontrak tidak cocok atau tidak terbaca), jadi eksekusi diblokir. Lot tidak ditebak.`,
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
        'Harga broker akun tujuan belum terbaca/segar, jadi eksekusi ditahan. Coba lagi sebentar.',
      entry,
    };
  }
  if (dayTradePriceMovedTooFar(entry, deps.currentPrice)) {
    return {
      ok: false,
      httpStatus: 409,
      error: `Harga sudah bergerak ke ${fmt(deps.currentPrice, dayTradeSymbolSpec(entry.symbol).decimals)} dari entry rencana ${fmt(entry.entry, dayTradeSymbolSpec(entry.symbol).decimals)}. Eksekusi ditahan; analisis ulang supaya rencananya segar.`,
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
      error: `Hasil order belum diketahui: ${outcome.error} Periksa posisi akun ${deps.target} Anda; jangan kirim ulang supaya tidak dobel.`,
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

function fmt(v: number, decimals = 2): string {
  return v.toLocaleString('id-ID', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

export function dayTradeSetupLabel(entry: Pick<DayTradeJournalEntry, 'setup'>): string {
  return DAYTRADE_SETUPS.find((s) => s.id === entry.setup)?.label || entry.setup;
}


/** Max loss dalam mata uang akun rencana (Rp untuk akun IDR ber-kurs). */
function formatMaxLoss(entry: DayTradeJournalEntry): string {
  const cur = String(entry.accountCurrency || 'USD').toUpperCase();
  const rate = Number(entry.usdToAccountRate) || 0;
  if (cur === 'IDR' && rate > 0) {
    return `Rp${Math.round(entry.maxLossUsd * rate).toLocaleString('id-ID')}`;
  }
  if (cur !== 'USD' && rate > 0) return `${cur} ${fmt(entry.maxLossUsd * rate)}`;
  return `$${fmt(entry.maxLossUsd)}`;
}

/** Caption snapshot WhatsApp sesudah eksekusi berhasil (label jujur demo/real). */
export function formatDayTradeWaCaption(entry: DayTradeJournalEntry): string {
  const exec = entry.execution;
  const lines = [
    exec?.accountKind === 'real'
      ? `*Mira DayTrade — Eksekusi AKUN REAL (uang asli)*`
      : `*Mira DayTrade — Eksekusi AKUN DEMO*`,
    `${entry.symbol || 'XAUUSD'} ${entry.side} · ${dayTradeSetupLabel(entry)} · sesi ${entry.session === 'ALL_DAY' ? '24 jam' : entry.session === 'LONDON' ? 'London' : 'New York'}`,
    `Entry rencana ${fmt(entry.entry, dayTradeSymbolSpec(entry.symbol).decimals)}${exec?.fillPrice ? ` · terisi ${fmt(exec.fillPrice, dayTradeSymbolSpec(entry.symbol).decimals)}` : ''} · SL ${fmt(entry.stopLoss, dayTradeSymbolSpec(entry.symbol).decimals)} · TP ${fmt(entry.takeProfit, dayTradeSymbolSpec(entry.symbol).decimals)}`,
    `Lot ${entry.lot.toFixed(2).replace('.', ',')} · max rugi ${formatMaxLoss(entry)} · reward:risk ${String(entry.rewardRisk).replace('.', ',')}R`,
  ];
  if (entry.timeMachineVerdict) {
    lines.push(`Time Machine: ${entry.timeMachineVerdict}`);
  }
  if (entry.reason) lines.push(`Alasan: ${entry.reason.slice(0, 200)}`);
  lines.push(
    '',
    exec?.accountKind === 'real'
      ? 'AKUN REAL: uang asli bisa rugi sampai max loss di atas. Bukan saran investasi dan bukan janji profit.'
      : 'Akun demo untuk edukasi dan latihan disiplin. Bukan saran investasi dan bukan janji profit.'
  );
  return lines.join('\n');
}
