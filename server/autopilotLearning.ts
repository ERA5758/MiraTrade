// ---------------------------------------------------------------------------
// Mira Belajar — Tahap 4 Mira Autopilot Pro (mockup disetujui pengguna
// 1 Jan 2027 21.54 WIB "Gas bangun Tahap 4 itu").
//
// Mira menilai keputusannya sendiri sesudah 24 jam, apa adanya:
// - Aktivasi EA: hasil bersih dari riwayat bot demo / deals broker real.
// - Keputusan Tahan: pergerakan harga pair sesudahnya dari candle broker
//   (benar menghindari pasar datar, atau melewatkan gerakan besar).
// - Belum 24 jam = menunggu penilaian; hasil tidak terbaca = jujur
//   "tidak terbaca", tidak pernah dikarang.
// Skor + pelajaran dihitung engine deterministik dari jurnal; pelajaran
// ringkas dimasukkan ke konteks Astra berikutnya. Astra tetap tunduk
// preset terkunci + risk gate server; tahap ini tidak menaikkan lot,
// tidak mengubah preset pengguna, dan radar multi-pair default mati.
// ---------------------------------------------------------------------------

import {
  AUTOPILOT_SYMBOLS,
  autopilotScanFingerprint,
  type AutopilotDecisionRecord,
  type AutopilotMode,
  type AutopilotScanFingerprint,
  type AutopilotScanSummary,
} from './autopilot.ts';
import { EA_CATEGORY_BY_STRATEGY } from '../src/engine/eaCategories.ts';
import { scalpingPreset } from '../src/engine/scalping.ts';

export type AutopilotJournalVerdict = 'waiting' | 'correct' | 'wrong' | 'unreadable';

export interface AutopilotJournalEntry {
  /** Sama dengan id keputusan autopilot (idempoten backfill). */
  id: string;
  atMs: number;
  mode: AutopilotMode;
  action: string;
  strategyId?: string;
  symbol: string;
  regime?: string;
  regimeLabel?: string;
  source: string;
  status: string;
  executedBotId?: string;
  /** Harga pair saat keputusan (dari scan candle broker), bila terbaca. */
  priceAtDecision?: number;
  /** Mode Otomatis: semua pair centang yang dinilai keputusan ini. */
  evaluatedSymbols?: string[];
  /** Ringkasan padat penilaian semua pair (rezim/kategori/spek). */
  pairAssessmentSummary?: string;
  /** Trigger scan harga/jam titipan keputusan ini + hasilnya. */
  scanTrigger?: {
    kind: 'price' | 'time';
    symbol: string;
    level?: number;
    atMs?: number;
    reason: string;
    levelLabel?: string;
    status: 'waiting' | 'triggered' | 'expired' | 'cancelled';
    outcomeNote?: string;
  };
  /** Skor aktivasi pair + ambang preset saat keputusan. */
  activationScore?: number;
  activationThreshold?: number;
  activationScoreMissing?: string[];
  pattern?: string;
  allowGrid?: boolean;
  profitTargetPerPosition?: number;
  verdict: AutopilotJournalVerdict;
  evaluatedAtMs?: number;
  /** Hasil bersih aktivasi EA, mata uang akun apa adanya. */
  netResult?: number;
  netCurrency?: string;
  /** Pergerakan harga % selama 24 jam sesudah keputusan Tahan. */
  priceMovePct?: number;
  note: string;
}

export const JOURNAL_EVAL_AFTER_MS = 24 * 3_600_000;
/** Aktivasi tanpa hasil terbaca tetap ditunggu sampai batas ini. */
export const JOURNAL_UNREADABLE_AFTER_MS = 72 * 3_600_000;
/** Gerakan harga 24 jam di bawah ini = Tahan benar (pasar datar). */
export const HOLD_CORRECT_MAX_MOVE_PCT = 0.8;

export function journalEntryFromDecision(
  entry: AutopilotDecisionRecord,
  opts: {
    priceAtDecision?: number;
    regimeLabel?: string;
    evaluatedSymbols?: string[];
    pairAssessmentSummary?: string;
    scanTrigger?: AutopilotJournalEntry['scanTrigger'];
  } = {}
): AutopilotJournalEntry {
  return {
    id: entry.id,
    atMs: entry.atMs,
    mode: entry.mode,
    action: entry.decision.action,
    strategyId: entry.decision.strategyId,
    symbol: entry.decision.symbol,
    regime: entry.scanRegime,
    regimeLabel: opts.regimeLabel,
    source: entry.source,
    status: entry.status,
    executedBotId: entry.executedBotId,
    priceAtDecision:
      opts.priceAtDecision && Number.isFinite(opts.priceAtDecision) && opts.priceAtDecision > 0
        ? opts.priceAtDecision
        : undefined,
    evaluatedSymbols: opts.evaluatedSymbols?.length
      ? [...new Set(opts.evaluatedSymbols.map((x) => String(x).toUpperCase()))]
      : undefined,
    pairAssessmentSummary: opts.pairAssessmentSummary
      ? String(opts.pairAssessmentSummary).slice(0, 1200)
      : undefined,
    scanTrigger: opts.scanTrigger,
    activationScore: entry.activationScore,
    activationThreshold: entry.activationThreshold,
    activationScoreMissing: entry.activationScoreMissing,
    pattern: entry.pattern,
    allowGrid: entry.allowGrid,
    profitTargetPerPosition: entry.profitTargetPerPosition,
    verdict: 'waiting',
    note: 'Menunggu penilaian 24 jam.',
  };
}

/**
 * Keputusan lama yang sudah ada (mis. Range Stochastic demo, hold
 * BTCUSD 1 Jan 2027) ikut masuk jurnal sebisa datanya. Idempoten:
 * id keputusan yang sudah ada tidak didobel, penilaian lama tidak
 * ditimpa. Harga saat keputusan lama tidak diketahui = penilaian
 * Tahan jujur tidak terbaca, bukan dikarang.
 */
export function backfillJournal(
  decisions: AutopilotDecisionRecord[],
  journal: AutopilotJournalEntry[]
): AutopilotJournalEntry[] {
  const known = new Set(journal.map((j) => j.id));
  const out = [...journal];
  for (const d of decisions) {
    if (known.has(d.id)) continue;
    out.push(journalEntryFromDecision(d));
  }
  return out.sort((a, b) => a.atMs - b.atMs).slice(-200);
}

export function sanitizeJournal(raw: unknown): AutopilotJournalEntry[] {
  if (!Array.isArray(raw)) return [];
  const out: AutopilotJournalEntry[] = [];
  for (const r of raw) {
    if (!r || typeof r !== 'object') continue;
    const j = r as Record<string, unknown>;
    if (typeof j.id !== 'string' || !Number.isFinite(Number(j.atMs))) continue;
    const verdict = ['waiting', 'correct', 'wrong', 'unreadable'].includes(String(j.verdict))
      ? (j.verdict as AutopilotJournalVerdict)
      : 'waiting';
    out.push({
      id: j.id,
      atMs: Number(j.atMs),
      mode: (['copilot', 'demo', 'real'].includes(String(j.mode)) ? j.mode : 'demo') as AutopilotMode,
      action: String(j.action || 'hold'),
      strategyId: typeof j.strategyId === 'string' ? j.strategyId : undefined,
      symbol: String(j.symbol || '').toUpperCase(),
      regime: typeof j.regime === 'string' ? j.regime : undefined,
      regimeLabel: typeof j.regimeLabel === 'string' ? j.regimeLabel : undefined,
      source: String(j.source || 'engine'),
      status: String(j.status || ''),
      executedBotId: typeof j.executedBotId === 'string' ? j.executedBotId : undefined,
      priceAtDecision: Number(j.priceAtDecision) > 0 ? Number(j.priceAtDecision) : undefined,
      evaluatedSymbols: Array.isArray(j.evaluatedSymbols)
        ? [...new Set(j.evaluatedSymbols.map((x) => String(x).toUpperCase()).filter(Boolean))].slice(0, 11)
        : undefined,
      pairAssessmentSummary:
        typeof j.pairAssessmentSummary === 'string'
          ? j.pairAssessmentSummary.slice(0, 1200)
          : undefined,
      scanTrigger: (() => {
        const t = j.scanTrigger as Record<string, unknown> | undefined;
        if (!t || (t.kind !== 'price' && t.kind !== 'time')) return undefined;
        return {
          kind: t.kind,
          symbol: String(t.symbol || '').toUpperCase(),
          level: Number(t.level) > 0 ? Number(t.level) : undefined,
          atMs: Number(t.atMs) > 0 ? Number(t.atMs) : undefined,
          reason: String(t.reason || '').slice(0, 240),
          levelLabel: typeof t.levelLabel === 'string' ? t.levelLabel.slice(0, 80) : undefined,
          status: (['waiting', 'triggered', 'expired', 'cancelled'].includes(String(t.status))
            ? t.status
            : 'waiting') as 'waiting' | 'triggered' | 'expired' | 'cancelled',
          outcomeNote: typeof t.outcomeNote === 'string' ? t.outcomeNote.slice(0, 300) : undefined,
        };
      })(),
      activationScore: Number.isFinite(Number(j.activationScore)) && j.activationScore !== undefined ? Number(j.activationScore) : undefined,
      activationThreshold: Number.isFinite(Number(j.activationThreshold)) && j.activationThreshold !== undefined ? Number(j.activationThreshold) : undefined,
      activationScoreMissing: Array.isArray(j.activationScoreMissing) ? j.activationScoreMissing.map(String).slice(0, 6) : undefined,
      verdict,
      evaluatedAtMs: Number(j.evaluatedAtMs) > 0 ? Number(j.evaluatedAtMs) : undefined,
      netResult: Number.isFinite(Number(j.netResult)) && j.netResult !== undefined ? Number(j.netResult) : undefined,
      netCurrency: typeof j.netCurrency === 'string' ? j.netCurrency : undefined,
      priceMovePct: Number.isFinite(Number(j.priceMovePct)) && j.priceMovePct !== undefined ? Number(j.priceMovePct) : undefined,
      note: String(j.note || '').slice(0, 300),
    });
  }
  return out.sort((a, b) => a.atMs - b.atMs).slice(-200);
}

/** Nilai keputusan Tahan dari harga 24 jam sesudahnya. */
export function evaluateHoldMove(
  priceAtDecision: number,
  priceLater: number
): { verdict: 'correct' | 'wrong'; movePct: number; note: string } {
  const movePct = ((priceLater - priceAtDecision) / priceAtDecision) * 100;
  const abs = Math.abs(movePct);
  if (abs < HOLD_CORRECT_MAX_MOVE_PCT) {
    return {
      verdict: 'correct',
      movePct,
      note: `Harga hanya bergerak ${movePct >= 0 ? '+' : ''}${movePct.toFixed(2)}% dalam 24 jam; Tahan benar, pasar datar dihindari.`,
    };
  }
  return {
    verdict: 'wrong',
    movePct,
    note: `Harga bergerak ${movePct >= 0 ? '+' : ''}${movePct.toFixed(2)}% dalam 24 jam sesudah Tahan; peluang gerakan besar terlewat.`,
  };
}

/** Nilai aktivasi EA dari hasil bersih riwayat bot/deals broker. */
export function evaluateActivationNet(net: number, currency: string): {
  verdict: 'correct' | 'wrong';
  note: string;
} {
  const label = currency === 'IDR' ? 'Rp' : currency === 'USD' ? '$' : `${currency} `;
  const amount = `${net >= 0 ? '+' : '-'}${label}${Math.abs(net).toLocaleString('id-ID', { maximumFractionDigits: 2 })}`;
  return net >= 0
    ? { verdict: 'correct', note: `Hasil bersih EA pilihan Mira 24 jam pertama ${amount}.` }
    : { verdict: 'wrong', note: `Hasil bersih EA pilihan Mira 24 jam pertama ${amount}; pilihan ini rugi.` };
}

export interface AutopilotLearningScore {
  windowDays: 7;
  /** Keputusan yang sudah dinilai tepat/salah dalam 7 hari. */
  evaluated: number;
  correct: number;
  wrong: number;
  holdCorrect: number;
  waiting: number;
  unreadable: number;
  /** Hasil bersih aktivasi per mata uang (tidak dicampur antar mata uang). */
  netByCurrency: Record<string, number>;
  quotaUsed: number;
  quotaTotal: number;
  /** Jujur bila data belum cukup, bukan skor karangan. */
  note: string;
}

export function scoreJournal(
  journal: AutopilotJournalEntry[],
  nowMs: number,
  quotaUsed: number,
  quotaTotal: number
): AutopilotLearningScore {
  const since = nowMs - 7 * 24 * 3_600_000;
  const recent = journal.filter((j) => j.atMs >= since);
  const correct = recent.filter((j) => j.verdict === 'correct').length;
  const wrong = recent.filter((j) => j.verdict === 'wrong').length;
  const netByCurrency: Record<string, number> = {};
  for (const j of recent) {
    if (j.action === 'activate' && typeof j.netResult === 'number') {
      const cur = j.netCurrency || 'USD';
      netByCurrency[cur] = Math.round(((netByCurrency[cur] || 0) + j.netResult) * 100) / 100;
    }
  }
  const evaluated = correct + wrong;
  return {
    windowDays: 7,
    evaluated,
    correct,
    wrong,
    holdCorrect: recent.filter((j) => j.action === 'hold' && j.verdict === 'correct').length,
    waiting: recent.filter((j) => j.verdict === 'waiting').length,
    unreadable: recent.filter((j) => j.verdict === 'unreadable').length,
    netByCurrency,
    quotaUsed,
    quotaTotal,
    note:
      evaluated === 0
        ? `Baru mulai belajar: ${recent.length} keputusan tercatat, belum ada yang selesai dinilai 24 jam.`
        : `${correct} dari ${evaluated} keputusan tepat dalam 7 hari terakhir.`,
  };
}

export interface AutopilotLesson {
  key: string;
  text: string;
  wins: number;
  losses: number;
}

/**
 * Pelajaran Mira: pola per EA+pair+rezim (aktivasi) dan Tahan per
 * pair+rezim dari jurnal yang sudah dinilai. Deterministik, hanya
 * pola yang berulang (>=2 penilaian) atau hasil bersih jelas.
 */
export function lessonsFromJournal(journal: AutopilotJournalEntry[]): AutopilotLesson[] {
  const groups = new Map<string, { wins: number; losses: number; label: string }>();
  for (const j of journal) {
    if (j.verdict !== 'correct' && j.verdict !== 'wrong') continue;
    const regime = j.regimeLabel || j.regime || 'rezim tidak tercatat';
    let key: string;
    let label: string;
    if (j.action === 'activate' && j.strategyId) {
      let name = j.strategyId;
      try { name = scalpingPreset(j.strategyId as never).name; } catch { /* nama id apa adanya */ }
      const cat = EA_CATEGORY_BY_STRATEGY[j.strategyId as keyof typeof EA_CATEGORY_BY_STRATEGY];
      key = `activate|${j.strategyId}|${j.symbol}|${regime}`;
      label = `${name}${cat ? ` (${cat})` : ''} di ${j.symbol} saat ${regime}`;
    } else if (j.action === 'hold') {
      key = `hold|${j.symbol}|${regime}`;
      label = `Tahan di ${j.symbol} saat ${regime}`;
    } else {
      continue;
    }
    const g = groups.get(key) || { wins: 0, losses: 0, label };
    if (j.verdict === 'correct') g.wins += 1;
    else g.losses += 1;
    groups.set(key, g);
  }
  return [...groups.entries()]
    .filter(([, g]) => g.wins + g.losses >= 2)
    .sort((a, b) => b[1].wins + b[1].losses - (a[1].wins + a[1].losses))
    .slice(0, 3)
    .map(([key, g]) => ({
      key,
      wins: g.wins,
      losses: g.losses,
      text:
        g.losses === 0
          ? `${g.label}: ${g.wins}x tepat.`
          : g.wins === 0
            ? `${g.label}: ${g.losses}x salah; berikutnya tahan atau ganti kategori.`
            : `${g.label}: ${g.wins}x tepat, ${g.losses}x salah.`,
    }));
}

/**
 * Konteks pelajaran ringkas untuk Astra (hemat token, maks ~400 char).
 * Disaring per mode aktif: jurnal demo tidak masuk keputusan Real dan
 * sebaliknya, supaya alasan Astra tidak membawa konteks lintas mode
 * (bug 1 Jan 2027: alasan Real menyinggung "uji demo belum
 * dikonfirmasi"). Co-pilot dan Demo satu keluarga akun demo.
 */
export function lessonsAstraContext(
  journal: AutopilotJournalEntry[],
  mode?: AutopilotMode
): string {
  const scoped = mode
    ? journal.filter((j) =>
        mode === 'real' ? j.mode === 'real' : j.mode !== 'real'
      )
    : journal;
  const lessons = lessonsFromJournal(scoped);
  if (!lessons.length) return '';
  return (
    'Pelajaran dari jurnal keputusanmu sendiri (hasil nyata 24 jam, bukan janji): ' +
    lessons.map((l) => l.text).join(' ')
  ).slice(0, 420);
}

// --- Radar multi-pair -------------------------------------------------------

export interface AutopilotRadarPair {
  symbol: string;
  regime: string | null;
  regimeLabel: string | null;
  direction: string | null;
  suitableCategories: string[];
  avoidCategories?: string[];
  confidenceScore: number | null;
  marketClosed: boolean;
  best: boolean;
  error: string | null;
  /** Cek spek/risiko lot minimum pair baru; null = tidak wajib dicek. */
  specOk?: boolean | null;
  specReason?: string | null;
  effectiveLot?: number | null;
  riskAmount?: number | null;
  currency?: string | null;
  /** Skor aktivasi deterministik 0-100 pair ini. */
  activationScore?: number | null;
  activationScoreMissing?: string[];
  dataAgeMinutes?: number | null;
}

export interface AutopilotRadarState {
  atMs: number;
  pairs: AutopilotRadarPair[];
  bestSymbol: string | null;
  note: string;
}

/**
 * Pair terbaik radar: pasar buka, ada kategori cocok yang diizinkan
 * preset, skor kesepakatan indikator tertinggi; rezim volatil
 * dihukum. Tidak ada yang layak = null (Mira tahan, jujur).
 */
export function pickBestRadarPair(
  scans: Array<{ scan: AutopilotScanSummary & { marketClosed?: boolean } }>,
  allowedCategories: string[]
): string | null {
  const labelToId: Record<string, string> = {
    Breakout: 'BREAKOUT', Sideways: 'SIDEWAYS', Reversal: 'REVERSAL', 'Penerusan Tren': 'PENERUSAN',
  };
  let best: { symbol: string; score: number } | null = null;
  for (const { scan } of scans) {
    if (scan.marketClosed) continue;
    const suitable = scan.suitableCategories.filter((c) =>
      allowedCategories.includes(labelToId[c.category] || c.category)
    );
    if (!suitable.length) continue;
    let score = (scan.activationScore ?? scan.confidenceScore) + suitable.length * 10;
    if (scan.regime === 'VOLATIL') score -= 40;
    if (!best || score > best.score) best = { symbol: scan.symbol.toUpperCase(), score };
  }
  return best?.symbol || null;
}

/**
 * Sidik jari gabungan radar: keenam pair sekaligus. Sama = Astra
 * tidak dipanggil; satu pair berubah rezim/kategori = beda.
 */
export function radarFingerprint(
  pairs: AutopilotRadarPair[],
  best: AutopilotScanSummary | null
): AutopilotScanFingerprint {
  // Hanya pair tercentang pengguna yang masuk sidik jari gabungan.
  const parts = pairs.map((p) => {
    const sym = p.symbol;
    if (p.error) return `${sym}:gagal`;
    if (p.marketClosed) return `${sym}:tutup`;
    return `${sym}:${p.regime || '-'}:${p.direction || '-'}:${[...p.suitableCategories].sort().join('+') || '-'}`;
  });
  const base = best
    ? autopilotScanFingerprint(best)
    : {
        symbol: 'RADAR',
        regime: 'RADAR',
        regimeLabel: 'Radar multi-pair',
        direction: 'NETRAL',
        suitableCategories: [],
        key: '',
      };
  return { ...base, key: `RADAR|${parts.join('|')}` };
}

// --- Laporan WA mingguan ----------------------------------------------------

/** Kunci laporan mingguan: tanggal Senin WIB (YYYY-MM-DD). */
export function weeklyReportKey(nowMs: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta', year: 'numeric', month: '2-digit', day: '2-digit', weekday: 'short',
  }).formatToParts(new Date(nowMs));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const weekday = get('weekday');
  const offset: Record<string, number> = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 };
  const monday = new Date(Date.UTC(Number(get('year')), Number(get('month')) - 1, Number(get('day')) - (offset[weekday] ?? 0)));
  return monday.toISOString().slice(0, 10);
}

/** Laporan jatuh tempo Senin 08.00 WIB dan belum terkirim minggu ini. */
export function isWeeklyReportDue(nowMs: number, lastKey: string | undefined): boolean {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Jakarta', weekday: 'short', hour: '2-digit', hourCycle: 'h23',
  }).formatToParts(new Date(nowMs));
  const weekday = parts.find((p) => p.type === 'weekday')?.value;
  const hour = Number(parts.find((p) => p.type === 'hour')?.value || 0) % 24;
  if (weekday !== 'Mon' || hour < 8) return false;
  return weeklyReportKey(nowMs) !== lastKey;
}

export function formatWeeklyReport(input: {
  score: AutopilotLearningScore;
  lessons: AutopilotLesson[];
  mode: AutopilotMode;
}): string {
  const { score } = input;
  const netLines = Object.entries(score.netByCurrency).map(([cur, net]) => {
    const label = cur === 'IDR' ? 'Rp' : cur === 'USD' ? '$' : `${cur} `;
    return `Hasil bersih EA pilihan Mira: ${net >= 0 ? '+' : '-'}${label}${Math.abs(net).toLocaleString('id-ID')}`;
  });
  return [
    `Laporan mingguan Mira Belajar (${input.mode === 'real' ? 'AKUN REAL' : 'akun demo'}):`,
    score.evaluated
      ? `Skor keputusan 7 hari: ${score.correct} dari ${score.evaluated} tepat, keputusan Tahan benar ${score.holdCorrect}x.`
      : `Baru mulai belajar: belum ada keputusan yang selesai dinilai 24 jam (${score.waiting} menunggu penilaian).`,
    ...netLines,
    ...(input.lessons.length
      ? [`Pelajaran Mira: ${input.lessons.map((l) => l.text).join(' ')}`]
      : []),
    `Kuota Astra terpakai bulan ini: ${score.quotaUsed}/${score.quotaTotal} keputusan.`,
    'Hasil apa adanya dari jurnal keputusan, bukan janji profit. Trading bisa rugi.',
  ].join('\n');
}
