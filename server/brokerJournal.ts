/**
 * Jurnal hasil akun broker dari history deals MetaApi (riwayat MT5).
 *
 * Satu posisi tertutup = satu baris, dikelompokkan berdasarkan
 * positionId broker — bukan deteksi client saat posisi hilang dari
 * snapshot (cara lama yang menggandakan baris dan memakai P&L basi).
 * P&L bersih = profit + swap + komisi semua deal posisi itu, sama
 * dengan riwayat deal MT5. Posisi yang masih terbuka tidak masuk.
 */

export interface BrokerDeal {
  id?: string;
  type?: string;
  entryType?: string;
  symbol?: string;
  volume?: number;
  price?: number;
  profit?: number;
  commission?: number;
  swap?: number;
  time?: string;
  positionId?: string;
  orderId?: string;
  reason?: string;
  comment?: string;
}

export interface BrokerClosedTrade {
  id: string;
  brokerPositionId: string;
  symbol: string;
  rawSymbol: string;
  side: 'BUY' | 'SELL';
  lot: number;
  entryPrice: number;
  exitPrice: number;
  pnl: number;
  openedAt: number;
  closedAt: number;
  reason: 'TP_HIT' | 'STOP_LOSS' | 'MANUAL_CLOSE' | 'UNKNOWN';
  source: 'broker';
  comment?: string;
}

function dealTime(deal: BrokerDeal): number {
  const t = deal.time ? Date.parse(deal.time) : NaN;
  return Number.isFinite(t) ? t : 0;
}

function mapReason(reason: string | undefined): BrokerClosedTrade['reason'] {
  const r = String(reason || '').toUpperCase();
  if (r.includes('TP')) return 'TP_HIT';
  if (r.includes('SL') || r.includes('STOP_OUT')) return 'STOP_LOSS';
  if (r.includes('CLIENT') || r.includes('EXPERT') || r.includes('MOBILE') || r.includes('WEB'))
    return 'MANUAL_CLOSE';
  return 'UNKNOWN';
}

export function buildBrokerJournal(
  deals: BrokerDeal[],
  openPositionIds: Set<string>,
  canonicalizeSymbol: (raw: string) => string
): BrokerClosedTrade[] {
  // Dedupe deal yang sama dari dua sumber/pagination berdasarkan id deal.
  const seenDealIds = new Set<string>();
  const byPosition = new Map<string, BrokerDeal[]>();
  for (const deal of deals) {
    if (!deal || !deal.positionId) continue;
    const type = String(deal.type || '').toUpperCase();
    if (type !== 'DEAL_TYPE_BUY' && type !== 'DEAL_TYPE_SELL') continue;
    if (deal.id) {
      if (seenDealIds.has(deal.id)) continue;
      seenDealIds.add(deal.id);
    }
    const list = byPosition.get(deal.positionId) || [];
    list.push(deal);
    byPosition.set(deal.positionId, list);
  }

  const out: BrokerClosedTrade[] = [];
  for (const [positionId, list] of byPosition) {
    if (openPositionIds.has(positionId)) continue;
    const sorted = [...list].sort((a, b) => dealTime(a) - dealTime(b));
    const inDeals = sorted.filter((d) =>
      String(d.entryType || '').toUpperCase().includes('DEAL_ENTRY_IN')
    );
    const outDeals = sorted.filter((d) => {
      const e = String(d.entryType || '').toUpperCase();
      return e.includes('DEAL_ENTRY_OUT') || e.includes('DEAL_ENTRY_INOUT');
    });
    if (outDeals.length === 0) continue;

    const inVolume = inDeals.reduce((s, d) => s + Number(d.volume || 0), 0);
    const outVolume = outDeals.reduce((s, d) => s + Number(d.volume || 0), 0);
    // Belum tertutup penuh (sebagian masih jalan) -> belum masuk jurnal.
    if (inVolume > 0 && outVolume < inVolume - 1e-9) continue;

    const weighted = (ds: BrokerDeal[]) => {
      const vol = ds.reduce((s, d) => s + Number(d.volume || 0), 0);
      if (vol <= 0) return Number(ds[ds.length - 1]?.price || 0);
      return ds.reduce((s, d) => s + Number(d.price || 0) * Number(d.volume || 0), 0) / vol;
    };
    const firstIn = inDeals[0];
    const side: 'BUY' | 'SELL' = firstIn
      ? String(firstIn.type).toUpperCase().includes('SELL')
        ? 'SELL'
        : 'BUY'
      : String(outDeals[0].type).toUpperCase().includes('SELL')
        ? 'BUY'
        : 'SELL';
    const rawSymbol = String((firstIn || outDeals[0]).symbol || 'XAUUSD');
    const pnl = sorted.reduce(
      (s, d) => s + Number(d.profit || 0) + Number(d.swap || 0) + Number(d.commission || 0),
      0
    );
    out.push({
      id: `broker-pos-${positionId}`,
      brokerPositionId: positionId,
      symbol: canonicalizeSymbol(rawSymbol) || rawSymbol,
      rawSymbol,
      side,
      lot: Number((outVolume || inVolume).toFixed(4)),
      entryPrice: firstIn ? weighted(inDeals) : weighted(outDeals),
      exitPrice: weighted(outDeals),
      pnl: Number(pnl.toFixed(2)),
      openedAt: firstIn ? dealTime(firstIn) : dealTime(outDeals[0]),
      closedAt: Math.max(...outDeals.map(dealTime)),
      reason: mapReason(outDeals[outDeals.length - 1].reason),
      comment: sorted.map((d) => d.comment || '').find((c) => /BOT-\d{3,4}/i.test(c)) || '',
      source: 'broker',
    });
  }
  return out.sort((a, b) => b.closedAt - a.closedAt);
}
