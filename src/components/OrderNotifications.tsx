import React from 'react';
import { CheckCircle2, TrendingDown, TrendingUp, X, ShieldAlert } from 'lucide-react';
import { getSymbolMeta, type ClosedTrade, type Language } from '../types/trading';

export interface OrderNotificationItem {
  id: string;
  trade: ClosedTrade;
  createdAt: number;
}

export function playOrderCloseChime(isProfit: boolean): void {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (freq: number, startOffset: number, duration: number, type: OscillatorType) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(0.08, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (isProfit) {
      playTone(587.33, 0, 0.14, 'sine'); // D5
      playTone(880.0, 0.11, 0.24, 'sine'); // A5
    } else {
      playTone(329.63, 0, 0.16, 'triangle'); // E4
      playTone(246.94, 0.14, 0.24, 'triangle'); // B3
    }

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 800);
  } catch {
    // Ignore audio context autoplay restriction
  }
}

export async function dispatchSystemOrderNotification(
  trades: ClosedTrade[],
  language: Language
): Promise<void> {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted' || trades.length === 0) return;

  const isMultiple = trades.length > 1;
  const totalPnl = trades.reduce((acc, item) => acc + item.pnl, 0);
  const first = trades[0];
  const pnlText = `${totalPnl >= 0 ? '+' : '-'}$${Math.abs(totalPnl).toFixed(2)}`;

  const title = isMultiple
    ? language === 'id'
      ? `${trades.length} Order Ditutup (${pnlText})`
      : `${trades.length} Orders Closed (${pnlText})`
    : language === 'id'
      ? `Order Ditutup: ${first.symbol} ${first.side} (${pnlText})`
      : `Order Closed: ${first.symbol} ${first.side} (${pnlText})`;

  const meta = getSymbolMeta(first.symbol, first.exitPrice);
  const body = isMultiple
    ? trades
        .slice(0, 3)
        .map((tr) => `${tr.symbol} ${tr.side}: ${tr.pnl >= 0 ? '+' : '-'}$${Math.abs(tr.pnl).toFixed(2)}`)
        .join(' • ')
    : `${first.lot.toFixed(2)} lot • ${first.entryPrice.toFixed(meta.decimals)} → ${first.exitPrice.toFixed(meta.decimals)} (${first.reason.replace('_', ' ')})`;

  try {
    if ('serviceWorker' in navigator) {
      const reg = await navigator.serviceWorker.getRegistration();
      if (reg) {
        await reg.showNotification(title, {
          body,
          icon: '/pwa-192x192.png',
          badge: '/pwa-192x192.png',
          tag: `order-close-${first.id}`,
        });
        return;
      }
    }
    new Notification(title, {
      body,
      icon: '/pwa-192x192.png',
      tag: `order-close-${first.id}`,
    });
  } catch {
    // Ignore notification restrictions in unsupported contexts
  }
}

interface OrderNotificationsProps {
  items: OrderNotificationItem[];
  onDismiss: (id: string) => void;
  language: Language;
}

function formatCloseReason(reason: ClosedTrade['reason'], language: Language): string {
  switch (reason) {
    case 'TP_HIT':
      return language === 'id' ? 'Take Profit Tercapai' : 'Take Profit Hit';
    case 'STOP_LOSS':
      return language === 'id' ? 'Stop Loss Tersentuh' : 'Stop Loss Hit';
    case 'KILL_SWITCH':
      return 'Kill-Switch';
    case 'SMART_CLOSE':
    default:
      return language === 'id' ? 'Order Ditutup' : 'Order Closed';
  }
}

export const OrderNotifications: React.FC<OrderNotificationsProps> = ({
  items,
  onDismiss,
  language,
}) => {
  if (items.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed top-16 right-3 left-3 sm:left-auto sm:w-96 z-50 flex flex-col gap-2 pointer-events-none"
    >
      {items.map(({ id, trade }) => {
        const isWin = trade.pnl >= 0;
        const isKill = trade.reason === 'KILL_SWITCH';
        const meta = getSymbolMeta(trade.symbol, trade.exitPrice);
        const reasonLabel = formatCloseReason(trade.reason, language);

        return (
          <div
            key={id}
            className={`pointer-events-auto rounded-xl border px-3.5 py-2.5 shadow-xl backdrop-blur-md transition-all ${
              isWin
                ? 'border-emerald-500/40 bg-white/95 dark:bg-[#0F172A]/95'
                : 'border-rose-500/40 bg-white/95 dark:bg-[#0F172A]/95'
            }`}
          >
            <div className="flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5 min-w-0">
                <div
                  className={`mt-0.5 w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                    isWin
                      ? 'bg-emerald-500/15 text-emerald-500'
                      : isKill
                        ? 'bg-amber-500/15 text-amber-500'
                        : 'bg-rose-500/15 text-rose-500'
                  }`}
                >
                  {isWin ? (
                    trade.reason === 'TP_HIT' ? (
                      <CheckCircle2 className="w-4 h-4" />
                    ) : (
                      <TrendingUp className="w-4 h-4" />
                    )
                  ) : isKill ? (
                    <ShieldAlert className="w-4 h-4" />
                  ) : (
                    <TrendingDown className="w-4 h-4" />
                  )}
                </div>

                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <span
                      className={`text-[11px] font-semibold ${
                        isWin ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {reasonLabel}
                    </span>
                    <span className="text-slate-300 dark:text-slate-700">·</span>
                    <span className="font-display font-bold text-xs text-slate-900 dark:text-white">
                      {trade.symbol}
                    </span>
                    <span
                      className={`text-[10px] font-mono-num font-semibold ${
                        trade.side === 'BUY' ? 'text-emerald-500' : 'text-rose-500'
                      }`}
                    >
                      {trade.side} {trade.lot.toFixed(2)}L
                    </span>
                  </div>

                  <div className="mt-0.5 flex items-center gap-2 text-[11px] font-mono-num text-slate-500 dark:text-slate-400">
                    <span>
                      {trade.entryPrice.toFixed(meta.decimals)} → {trade.exitPrice.toFixed(meta.decimals)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                <span
                  className={`font-mono-num font-bold text-xs ${
                    isWin ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-500'
                  }`}
                >
                  {trade.pnl >= 0 ? `+$${trade.pnl.toFixed(2)}` : `-$${Math.abs(trade.pnl).toFixed(2)}`}
                </span>
                <button
                  type="button"
                  onClick={() => onDismiss(id)}
                  aria-label="Dismiss notification"
                  className="p-1 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>
        );
      })}
    </div>
  );
};
