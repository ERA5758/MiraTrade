import React, { useState } from 'react';
import { formatMoney } from '../utils/money';
import {
  getSymbolMeta,
  type ClosedTrade,
  type GridLevelOrder,
  type Language,
  type OpenPosition,
  type SymbolCode,
} from '../types/trading';
import { t } from '../i18n/translations';
import { calculatePositionPnl } from '../engine/gridEngine';
import { getMarketSessionStatus } from '../utils/marketHours';
import {
  dedupeClosedTrades,
  formatCloseReasonHuman,
  formatSignedMoney,
  summarizeTradeJournal,
  type JournalPeriodSummary,
} from '../engine/tradeJournal';

interface PositionsLedgerProps {
  symbol: SymbolCode;
  openPositions: OpenPosition[];
  closedTrades: ClosedTrade[];
  projectedLevels: GridLevelOrder[];
  pendingOrders?: Array<{
    orderId: string;
    botId?: string;
    symbol: string;
    side: 'BUY' | 'SELL';
    type: string;
    lot: number;
    openPrice: number;
    takeProfit: number;
    stopLoss: number;
  }>;
  onClosePosition: (id: string) => void;
  language: Language;
  /** True bila riwayat yang ditampilkan adalah simulasi demo. */
  isDemo?: boolean;
  /** Riwayat broker gagal diambil: tampilkan apa adanya, bukan angka tebakan. */
  journalError?: string | null;
  /** Nama + nomor seri bot per botId, termasuk bot yang sudah dihapus. */
  botLabels?: Record<string, { name: string; serial: string }>;
}

export const PositionsLedger: React.FC<PositionsLedgerProps> = ({
  symbol,
  openPositions,
  closedTrades,
  projectedLevels,
  pendingOrders = [],
  onClosePosition,
  language,
  isDemo = true,
  journalError = null,
  botLabels = {},
}) => {
  // Label pemilik order: "BOT-001 · Nama Bot". Tanpa botId dikenal
  // dilabeli apa adanya, tidak diklaim milik bot aktif.
  const ownerLabel = (botId?: string | null): string => {
    if (botId && botLabels[botId]) {
      return `${botLabels[botId].serial} · ${botLabels[botId].name}`;
    }
    if (botId) {
      return language === 'id' ? 'Bot sudah dihapus' : 'Deleted bot';
    }
    return language === 'id' ? 'Tanpa bot (sumber lain)' : 'No bot (other source)';
  };
  const [tab, setTab] = useState<'open' | 'grid' | 'history'>('open');
  const decimals = getSymbolMeta(symbol).decimals;
  const uniqueClosed = dedupeClosedTrades(closedTrades);
  const duplicateCount = closedTrades.length - uniqueClosed.length;
  const journal = summarizeTradeJournal(uniqueClosed);
  const sortedClosed = [...uniqueClosed].sort((a, b) => b.closedAt - a.closedAt);
  // Jarak TP/SL terpasang dari entry, dalam $ per order dan poin, supaya
  // bisa dicocokkan langsung dengan MT5 dan pengaturan formulir.
  const stopDistanceLabel = (
    pos: OpenPosition,
    stopPrice: number
  ): string | null => {
    if (!(stopPrice > 0) || !(pos.entryPrice > 0)) return null;
    const meta = getSymbolMeta(pos.symbol);
    const points = Math.round(Math.abs(stopPrice - pos.entryPrice) / meta.pointSize);
    const money = Math.abs(
      calculatePositionPnl(pos.symbol, pos.side, pos.lot, pos.entryPrice, stopPrice)
    );
    return `${formatMoney(money)} · ${points} ${language === 'id' ? 'poin' : 'pts'}`;
  };

  const periodLine = (label: string, s: JournalPeriodSummary) => (
    <div className="rounded-lg bg-slate-50 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800 px-3 py-2">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
        {label}
      </div>
      <div className="mt-0.5 text-xs text-slate-700 dark:text-slate-200 leading-snug">
        {language === 'id'
          ? `${s.total} order · ${s.wins} menang · ${s.losses} kalah`
          : `${s.total} orders · ${s.wins} wins · ${s.losses} losses`}
      </div>
      <div
        className={`font-mono-num text-sm font-bold ${
          s.netPnl >= 0
            ? 'text-emerald-600 dark:text-emerald-400'
            : 'text-rose-600 dark:text-rose-400'
        }`}
      >
        {formatSignedMoney(s.netPnl)}
        <span className="ml-1 text-[10px] font-normal text-slate-500 dark:text-slate-400">
          {language === 'id' ? 'hasil bersih' : 'net result'}
        </span>
      </div>
    </div>
  );

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex flex-wrap items-center gap-1 p-0.5 rounded-lg bg-slate-100 max-w-full dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
          <button
            onClick={() => setTab('open')}
            className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'open'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {t(language, 'openPositions')} ({openPositions.length})
          </button>
          <button
            onClick={() => setTab('grid')}
            className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'grid'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {t(language, 'projectedGridOrders')} ({projectedLevels.length})
          </button>
          <button
            onClick={() => setTab('history')}
            className={`px-3 py-1 rounded-md text-xs font-medium transition-colors whitespace-nowrap ${
              tab === 'history'
                ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
            }`}
          >
            {language === 'id' ? 'Jurnal Hasil' : 'Results Journal'} ({uniqueClosed.length})
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
        {tab === 'open' && pendingOrders.length > 0 && (
          <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800">
            <div className="text-[11px] font-semibold text-amber-700 dark:text-amber-300">
              {language === 'id'
                ? `Order pending di broker (${pendingOrders.length}) — menunggu harga menyentuh levelnya`
                : `Pending orders at broker (${pendingOrders.length}) — waiting for price to reach their level`}
            </div>
            <ul className="mt-1.5 space-y-1 text-xs font-mono-num text-slate-700 dark:text-slate-200">
              {pendingOrders.map((o) => (
                <li key={o.orderId} className="flex flex-wrap gap-x-3">
                  <span className="font-semibold">{o.symbol}</span>
                  <span>{o.type || o.side}</span>
                  <span>{o.lot.toFixed(2)} lot</span>
                  <span>@ {o.openPrice.toFixed(decimals)}</span>
                  {o.takeProfit > 0 && <span>TP {o.takeProfit.toFixed(decimals)}</span>}
                  {o.stopLoss > 0 && <span>SL {o.stopLoss.toFixed(decimals)}</span>}
                  <span className="font-sans text-[11px] text-slate-500 dark:text-slate-400">
                    {ownerLabel(o.botId)}
                  </span>
                </li>
              ))}
            </ul>
          </div>
        )}
        {tab === 'open' && (
          openPositions.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {t(language, 'noOpenPositions')}
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="text-left font-medium px-4 py-2">{t(language, 'symbolLabel')}</th>
                  <th className="text-left font-medium px-3 py-2">{t(language, 'side')}</th>
                  <th className="text-right font-medium px-3 py-2">{t(language, 'level')}</th>
                  <th className="text-right font-medium px-3 py-2">{t(language, 'volume')}</th>
                  <th className="text-right font-medium px-3 py-2">{t(language, 'entry')}</th>
                  <th className="text-right font-medium px-3 py-2">{t(language, 'current')}</th>
                  <th className="text-right font-medium px-3 py-2">{t(language, 'tp')}</th>
                  <th className="text-right font-medium px-3 py-2">{t(language, 'sl')}</th>
                  <th className="text-right font-medium px-3 py-2">{t(language, 'pnl')}</th>
                  <th className="text-right font-medium px-4 py-2"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono-num">
                {openPositions.map((pos) => {
                  const posMarket = getMarketSessionStatus(pos.symbol);
                  return (
                  <tr key={pos.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2 font-medium text-slate-900 dark:text-slate-100">
                      <span className="inline-flex items-center gap-1.5">
                        <span>{pos.symbol}</span>
                        {!posMarket.isOpen && (
                          <span className="text-[9px] font-semibold px-1 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-400">
                            {t(language, 'marketClosedShort')}
                          </span>
                        )}
                      </span>
                      <div className="font-sans text-[10px] font-normal text-slate-500 dark:text-slate-400">
                        {ownerLabel(pos.botId)}
                      </div>
                    </td>
                    <td className={`px-3 py-2 font-semibold ${pos.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {pos.side}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-300">{language === 'id' ? 'Tingkat' : 'Level'} {pos.gridLevel}</td>
                    <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-200">{pos.lot.toFixed(2)}</td>
                    <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-200">
                      {pos.entryPrice.toFixed(getSymbolMeta(pos.symbol).decimals)}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-200">
                      {pos.currentPrice.toFixed(getSymbolMeta(pos.symbol).decimals)}
                    </td>
                    <td className="px-3 py-2 text-right text-sky-600 dark:text-sky-400">
                      <div>{pos.takeProfit > 0 ? pos.takeProfit.toFixed(getSymbolMeta(pos.symbol).decimals) : '—'}</div>
                      {stopDistanceLabel(pos, pos.takeProfit) && (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {stopDistanceLabel(pos, pos.takeProfit)}
                        </div>
                      )}
                    </td>
                    <td className="px-3 py-2 text-right text-rose-500">
                      <div>{pos.stopLoss > 0 ? pos.stopLoss.toFixed(getSymbolMeta(pos.symbol).decimals) : '—'}</div>
                      {stopDistanceLabel(pos, pos.stopLoss) && (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          {stopDistanceLabel(pos, pos.stopLoss)}
                        </div>
                      )}
                    </td>
                    <td className={`px-3 py-2 text-right font-semibold ${pos.unrealizedPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {formatMoney(pos.unrealizedPnl, { signed: true })}
                    </td>
                    <td className="px-4 py-2 text-right">
                      <button
                        onClick={() => onClosePosition(pos.id)}
                        title={!posMarket.isOpen ? t(language, 'marketClosedCloseBlocked') : undefined}
                        className={`px-2 py-1 rounded border text-[11px] font-sans font-medium transition-colors ${
                          !posMarket.isOpen
                            ? 'border-slate-200 dark:border-slate-800 text-slate-400 dark:text-slate-500 opacity-70'
                            : 'border-slate-200 dark:border-slate-700 hover:bg-rose-500/10 hover:text-rose-500'
                        }`}
                      >
                        {t(language, 'closeBtn')}
                      </button>
                    </td>
                  </tr>
                  );
                })}
              </tbody>
            </table>
          )
        )}

        {tab === 'grid' && (
          <>
          <p className="px-4 pt-3 text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
            {language === 'id'
              ? 'Level grid tiap bot terkunci di anchor siklusnya dan diam menunggu harga menyentuh — tidak mengikuti harga berjalan. Ini rencana tingkat grid; order pending broker sungguhan tampil terpisah di tab Posisi Terbuka dan harganya tidak diubah diam-diam.'
              : 'This is a projection of planned grid levels from the bot settings, not orders already sent to the market.'}
          </p>
          <table className="w-full text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <th className="text-left font-medium px-4 py-2">{t(language, 'level')}</th>
                <th className="text-left font-medium px-3 py-2">{t(language, 'side')}</th>
                <th className="text-right font-medium px-3 py-2">{t(language, 'volume')}</th>
                <th className="text-right font-medium px-3 py-2">{t(language, 'entry')}</th>
                <th className="text-right font-medium px-3 py-2">{t(language, 'tp')}</th>
                <th className="text-right font-medium px-3 py-2">{t(language, 'sl')}</th>
                <th className="text-right font-medium px-4 py-2">Status</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono-num">
              {projectedLevels.map((lvl) => (
                <tr key={`${lvl.botId || 'bot'}-${lvl.side}-${lvl.level}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2 text-slate-900 dark:text-slate-100">Level {lvl.level}
                    <div className="font-sans text-[10px] font-normal text-slate-500 dark:text-slate-400">{ownerLabel(lvl.botId)}</div>
                  </td>
                  <td className={`px-3 py-2 font-semibold ${lvl.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {lvl.side} LIMIT
                  </td>
                  <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-200">{lvl.lot.toFixed(2)} lot</td>
                  <td className="px-3 py-2 text-right text-slate-800 dark:text-slate-100">{lvl.price.toFixed(decimals)}</td>
                  <td className="px-3 py-2 text-right text-sky-600 dark:text-sky-400">{lvl.takeProfitPrice.toFixed(decimals)}</td>
                  <td className="px-3 py-2 text-right text-rose-500">
                    {lvl.stopLossPrice > 0 ? lvl.stopLossPrice.toFixed(decimals) : '—'}
                  </td>
                  <td className="px-4 py-2 text-right text-slate-500 dark:text-slate-400">{lvl.status}</td>
                </tr>
              ))}
            </tbody>
          </table>
          </>
        )}

        {tab === 'history' && journalError && (
          <p className="px-4 pt-3 text-[11px] text-amber-600 dark:text-amber-400 leading-snug">
            {language === 'id'
              ? 'Riwayat broker (MT5) gagal diambil saat ini, jadi jurnal real belum bisa ditampilkan. Angka dari deteksi aplikasi tidak dipakai agar tidak berbeda dengan MT5.'
              : 'Broker (MT5) history could not be loaded right now, so the real journal cannot be shown yet. App-detected figures are not used, to avoid differing from MT5.'}
          </p>
        )}
        {tab === 'history' && (
          uniqueClosed.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              {language === 'id'
                ? 'Belum ada order yang tertutup. Begitu ada order selesai, hasilnya tercatat di jurnal ini.'
                : 'No closed orders yet. Once an order finishes, its result is recorded in this journal.'}
            </div>
          ) : (
            <div className="px-3 py-3 space-y-3">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                  {language === 'id' ? 'Jurnal Hasil' : 'Results Journal'}
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug mt-0.5">
                  {isDemo
                    ? language === 'id'
                      ? 'Catatan order demo yang sudah tertutup. Ini hasil simulasi uang virtual, bukan janji hasil berikutnya.'
                      : 'Record of closed demo orders. These are virtual-money simulation results, not a promise of future results.'
                    : language === 'id'
                      ? 'Dari riwayat broker (history deals MT5): satu posisi tertutup satu baris, hasil bersih termasuk swap/komisi. Hasil lalu bukan janji hasil berikutnya.'
                      : 'From broker history (MT5 history deals): one closed position per row, net result including swap/commission. Past results are not a promise of future results.'}
                </p>
              </div>

              {duplicateCount > 0 && (
                <p className="text-[10px] text-amber-600 dark:text-amber-400 leading-snug">
                  {language === 'id'
                    ? `${duplicateCount} catatan ganda identik dari salinan lama digabung agar statistik tidak dobel.`
                    : `${duplicateCount} identical duplicate records from old copies were merged so statistics are not doubled.`}
                </p>
              )}
              <div className="grid grid-cols-2 gap-2">
                {periodLine(
                  language === 'id' ? '7 hari terakhir' : 'Last 7 days',
                  journal.last7Days
                )}
                {periodLine(language === 'id' ? 'Total' : 'All time', journal.allTime)}
              </div>

              <ul className="divide-y divide-slate-100 dark:divide-slate-800/70">
                {sortedClosed.slice(0, 30).map((tr) => {
                  const when = new Date(tr.closedAt).toLocaleString(
                    language === 'id' ? 'id-ID' : 'en-US',
                    {
                      day: 'numeric',
                      month: 'short',
                      hour: '2-digit',
                      minute: '2-digit',
                    }
                  );
                  const dec = getSymbolMeta(tr.symbol).decimals;
                  return (
                    <li key={tr.id} className="py-2.5 flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                          {tr.symbol}{' '}
                          <span
                            className={
                              tr.side === 'BUY'
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }
                          >
                            {language === 'id'
                              ? tr.side === 'BUY'
                                ? 'Beli'
                                : 'Jual'
                              : tr.side}
                          </span>
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                          {when} · {formatCloseReasonHuman(tr.reason, language)} ·{' '}
                          {ownerLabel(tr.botId)}
                          {!tr.botId &&
                            (language === 'id'
                              ? ' — manual/bot lama, tidak masuk statistik bot aktif'
                              : ' — manual/old bot, not in active bot statistics')}
                        </div>
                        <div className="text-[10px] font-mono-num text-slate-400 dark:text-slate-500">
                          {tr.lot.toFixed(2)} lot · {tr.entryPrice.toFixed(dec)} →{' '}
                          {tr.exitPrice.toFixed(dec)}
                        </div>
                      </div>
                      <div
                        className={`font-mono-num text-sm font-bold shrink-0 ${
                          tr.pnl >= 0
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatSignedMoney(tr.pnl)}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {sortedClosed.length > 30 && (
                <p className="text-[10px] text-slate-400 dark:text-slate-500">
                  {language === 'id'
                    ? `Menampilkan 30 order terakhir dari ${sortedClosed.length} order. Ringkasan di atas menghitung semuanya.`
                    : `Showing the latest 30 of ${sortedClosed.length} orders. The summary above counts all of them.`}
                </p>
              )}
            </div>
          )
        )}
      </div>
    </div>
  );
};
