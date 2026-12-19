import React, { useState } from 'react';
import {
  getSymbolMeta,
  type ClosedTrade,
  type GridLevelOrder,
  type Language,
  type OpenPosition,
  type SymbolCode,
} from '../types/trading';
import { t } from '../i18n/translations';
import { getMarketSessionStatus } from '../utils/marketHours';

interface PositionsLedgerProps {
  symbol: SymbolCode;
  openPositions: OpenPosition[];
  closedTrades: ClosedTrade[];
  projectedLevels: GridLevelOrder[];
  onClosePosition: (id: string) => void;
  language: Language;
}

export const PositionsLedger: React.FC<PositionsLedgerProps> = ({
  symbol,
  openPositions,
  closedTrades,
  projectedLevels,
  onClosePosition,
  language,
}) => {
  const [tab, setTab] = useState<'open' | 'grid' | 'history'>('open');
  const decimals = getSymbolMeta(symbol).decimals;

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] overflow-hidden">
      <div className="flex items-center justify-between px-4 py-2.5 border-b border-slate-200 dark:border-slate-800">
        <div className="flex items-center gap-1 p-0.5 rounded-lg bg-slate-100 dark:bg-[#0B0F17] border border-slate-200 dark:border-slate-800">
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
            {t(language, 'closedHistory')} ({closedTrades.length})
          </button>
        </div>
      </div>

      <div className="overflow-x-auto">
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
                    </td>
                    <td className={`px-3 py-2 font-semibold ${pos.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {pos.side}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-600 dark:text-slate-300">L{pos.gridLevel}</td>
                    <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-200">{pos.lot.toFixed(2)}</td>
                    <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-200">
                      {pos.entryPrice.toFixed(getSymbolMeta(pos.symbol).decimals)}
                    </td>
                    <td className="px-3 py-2 text-right text-slate-700 dark:text-slate-200">
                      {pos.currentPrice.toFixed(getSymbolMeta(pos.symbol).decimals)}
                    </td>
                    <td className="px-3 py-2 text-right text-sky-600 dark:text-sky-400">
                      {pos.takeProfit.toFixed(getSymbolMeta(pos.symbol).decimals)}
                    </td>
                    <td className="px-3 py-2 text-right text-rose-500">
                      {pos.stopLoss > 0 ? pos.stopLoss.toFixed(getSymbolMeta(pos.symbol).decimals) : '—'}
                    </td>
                    <td className={`px-3 py-2 text-right font-semibold ${pos.unrealizedPnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {pos.unrealizedPnl >= 0 ? `+${pos.unrealizedPnl.toFixed(2)}` : pos.unrealizedPnl.toFixed(2)}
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
                <tr key={`${lvl.side}-${lvl.level}`} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                  <td className="px-4 py-2 text-slate-900 dark:text-slate-100">Level {lvl.level}</td>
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
        )}

        {tab === 'history' && (
          closedTrades.length === 0 ? (
            <div className="px-4 py-8 text-center text-xs text-slate-500 dark:text-slate-400">
              {t(language, 'noTradeHistory')}
            </div>
          ) : (
            <table className="w-full text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="text-left font-medium px-4 py-2">{t(language, 'symbolLabel')}</th>
                  <th className="text-left font-medium px-3 py-2">{t(language, 'side')}</th>
                  <th className="text-right font-medium px-3 py-2">{t(language, 'volume')}</th>
                  <th className="text-right font-medium px-3 py-2">{t(language, 'entry')}</th>
                  <th className="text-right font-medium px-3 py-2">Exit</th>
                  <th className="text-right font-medium px-3 py-2">{t(language, 'pnl')}</th>
                  <th className="text-right font-medium px-4 py-2">Reason</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800/70 font-mono-num">
                {closedTrades.slice(0, 30).map((tr) => (
                  <tr key={tr.id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                    <td className="px-4 py-2 text-slate-900 dark:text-slate-100">{tr.symbol}</td>
                    <td className={`px-3 py-2 font-semibold ${tr.side === 'BUY' ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {tr.side}
                    </td>
                    <td className="px-3 py-2 text-right">{tr.lot.toFixed(2)}</td>
                    <td className="px-3 py-2 text-right">{tr.entryPrice.toFixed(getSymbolMeta(tr.symbol).decimals)}</td>
                    <td className="px-3 py-2 text-right">{tr.exitPrice.toFixed(getSymbolMeta(tr.symbol).decimals)}</td>
                    <td className={`px-3 py-2 text-right font-semibold ${tr.pnl >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                      {tr.pnl >= 0 ? `+${tr.pnl.toFixed(2)}` : tr.pnl.toFixed(2)}
                    </td>
                    <td className="px-4 py-2 text-right text-slate-500 dark:text-slate-400">{tr.reason}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )
        )}
      </div>
    </div>
  );
};
