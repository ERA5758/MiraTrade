import type { ClosedTrade, Language } from '../types/trading';
import { formatMoney } from '../utils/money';

/**
 * Jurnal hasil: ringkasan order tertutup + label alasan tutup
 * bahasa manusia. Alasan yang tidak tercatat tampil "—",
 * tidak pernah ditebak dari untung/ruginya.
 */

export interface JournalPeriodSummary {
  total: number;
  wins: number;
  losses: number;
  breakeven: number;
  netPnl: number;
}

export interface TradeJournalSummary {
  last7Days: JournalPeriodSummary;
  allTime: JournalPeriodSummary;
}

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * Sidik jari satu order tertutup. Salinan lokal + cloud + migrasi server
 * dari order yang sama bisa membawa id berbeda, jadi deduplikasi tidak
 * cukup memakai id. Entri yang identik persis (simbol, arah, lot, harga
 * masuk/keluar, laba) adalah salinan ganda, bukan dua order. Waktu
 * tutup TIDAK ikut sidik jari: salinan deteksi client mencatat waktu
 * deteksinya sendiri sehingga berbeda dari waktu tutup broker dan
 * duplikat persis lolos (bukti 21 Des SELL 0.01 -$0.54 dua kali).
 * Data asli tidak dihapus dari penyimpanan; hanya tampilan/statistik dan
 * penggabungan baru yang memakai hasil dedupe ini.
 */
export function closedTradeFingerprint(tr: ClosedTrade): string {
  return [
    tr.symbol,
    tr.side,
    Number(tr.lot).toFixed(4),
    Number(tr.entryPrice).toFixed(6),
    Number(tr.exitPrice).toFixed(6),
    Number(tr.pnl).toFixed(2),
    tr.mode || 'demo',
  ].join('|');
}

export function dedupeClosedTrades(trades: ClosedTrade[]): ClosedTrade[] {
  const seenIds = new Set<string>();
  const seenPrints = new Set<string>();
  const seenBrokerPositions = new Set<string>();
  const out: ClosedTrade[] = [];
  for (const tr of trades) {
    // Jurnal broker: identitasnya positionId MT5, satu posisi satu baris.
    // Kunci memakai login akun (bukan id internal) supaya entri akun yang
    // sama yang terdaftar dobel tidak menggandakan jurnal. Sidik jari
    // persis juga diperiksa untuk baris broker: baris deteksi client lama
    // yang identik persis dengan baris broker adalah salinan, bukan order
    // kedua (bukti 21 Des: SELL 0.01 -$0.54 tampil dua kali).
    const print = closedTradeFingerprint(tr);
    if (tr.brokerPositionId) {
      const key = `${tr.accountLogin || tr.brokerAccountId || ''}:${tr.brokerPositionId}`;
      if (seenBrokerPositions.has(key) || seenPrints.has(print)) continue;
      seenBrokerPositions.add(key);
      seenPrints.add(print);
      seenIds.add(tr.id);
      out.push(tr);
      continue;
    }
    if (seenIds.has(tr.id) || seenPrints.has(print)) continue;
    seenIds.add(tr.id);
    seenPrints.add(print);
    out.push(tr);
  }
  return out;
}

function summarizePeriod(trades: ClosedTrade[]): JournalPeriodSummary {
  let wins = 0;
  let losses = 0;
  let breakeven = 0;
  let netPnl = 0;
  for (const tr of trades) {
    if (tr.pnl > 0) wins += 1;
    else if (tr.pnl < 0) losses += 1;
    else breakeven += 1;
    netPnl += tr.pnl;
  }
  return {
    total: trades.length,
    wins,
    losses,
    breakeven,
    netPnl: Number(netPnl.toFixed(2)),
  };
}

export function summarizeTradeJournal(
  trades: ClosedTrade[],
  now: number = Date.now()
): TradeJournalSummary {
  const since = now - 7 * DAY_MS;
  const unique = dedupeClosedTrades(trades);
  return {
    last7Days: summarizePeriod(unique.filter((tr) => tr.closedAt >= since)),
    allTime: summarizePeriod(unique),
  };
}

export function formatCloseReasonHuman(
  reason: ClosedTrade['reason'] | string | undefined,
  language: Language
): string {
  switch (reason) {
    case 'TP_HIT':
      return language === 'id' ? 'Kena target untung (TP)' : 'Hit profit target (TP)';
    case 'STOP_LOSS':
      return language === 'id' ? 'Kena batas rugi (SL)' : 'Hit loss limit (SL)';
    case 'MANUAL_CLOSE':
      return language === 'id' ? 'Ditutup manual' : 'Closed manually';
    case 'KILL_SWITCH':
      return language === 'id' ? 'Ditutup tombol darurat' : 'Closed by emergency button';
    case 'GRID_CYCLE':
      return language === 'id' ? 'Siklus grid selesai' : 'Grid cycle completed';
    case 'SMART_CLOSE':
      // Data lama: jalur tutup persisnya tidak tercatat, jadi netral saja.
      return language === 'id' ? 'Order ditutup' : 'Order closed';
    default:
      return '—';
  }
}

export function formatSignedMoney(value: number): string {
  return formatMoney(value, { signed: true });
}

export interface StrategyHistorySummary extends JournalPeriodSummary {
  /** Persen order menang dari total; 0 bila belum ada order. */
  winRate: number;
}

/**
 * Riwayat satu strategi tersimpan, dihitung dari jurnal order tertutup
 * DEMO yang benar-benar berasal dari strategi itu: strategyId sama, atau
 * botId termasuk bot yang pernah menjalankan strategi ini. Salinan ganda
 * jurnal dideduplikasi dulu. Ini riwayat demo, bukan janji hasil.
 */
export function summarizeStrategyHistory(
  trades: ClosedTrade[],
  strategyId: string,
  botIds: string[] = []
): StrategyHistorySummary {
  const botIdSet = new Set(botIds);
  const mine = dedupeClosedTrades(trades).filter(
    (tr) =>
      (tr.mode || 'demo') === 'demo' &&
      (tr.strategyId === strategyId || (tr.botId !== undefined && botIdSet.has(tr.botId)))
  );
  const period = summarizePeriod(mine);
  return {
    ...period,
    winRate: period.total > 0 ? Number(((period.wins / period.total) * 100).toFixed(1)) : 0,
  };
}
