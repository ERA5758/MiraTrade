import React from 'react';
import { formatMoney } from '../utils/money';
import { CheckCircle2, TrendingDown, TrendingUp, X, ShieldAlert } from 'lucide-react';
import {
  getSymbolMeta,
  type ClosedTrade,
  type Language,
  type OrderSoundPreset,
} from '../types/trading';

export interface OrderNotificationItem {
  id: string;
  trade: ClosedTrade;
  createdAt: number;
}

export interface SoundPresetOption {
  id: Exclude<OrderSoundPreset, 'custom_file'>;
  labelId: string;
  labelEn: string;
  descId: string;
  descEn: string;
}

export const SOUND_PRESET_OPTIONS: SoundPresetOption[] = [
  {
    id: 'chime',
    labelId: 'Chime Klasik',
    labelEn: 'Classic Chime',
    descId: 'Dua nada naik jernih (D5 → A5)',
    descEn: 'Clean ascending two-note chime',
  },
  {
    id: 'cash_register',
    labelId: 'Koin Profit (Cha-Ching)',
    labelEn: 'Profit Coin (Cha-Ching)',
    descId: 'Denting koin metalik cerah saat TP',
    descEn: 'Bright metallic cash-register ring',
  },
  {
    id: 'crystal_bell',
    labelId: 'Lonceng Kristal',
    labelEn: 'Crystal Bell',
    descId: 'Harmoni lonceng bening berresonansi',
    descEn: 'Crisp resonant crystal bell chord',
  },
  {
    id: 'victory_fanfare',
    labelId: 'Fanfare Kemenangan',
    labelEn: 'Victory Arpeggio',
    descId: 'Arpeggio 4 nada naik penuh semangat',
    descEn: 'Upbeat 4-note ascending arpeggio',
  },
  {
    id: 'digital_ping',
    labelId: 'Sonar Terminal',
    labelEn: 'Terminal Sonar',
    descId: 'Ping ganda modern ringkas & tegas',
    descEn: 'Crisp dual modern terminal ping',
  },
  {
    id: 'soft_harp',
    labelId: 'Harpa Lembut',
    labelEn: 'Soft Harp',
    descId: 'Petikan nada hangat yang nyaman',
    descEn: 'Warm gentle harp-like chord swell',
  },
];

export function playOrderCloseChime(
  isProfit: boolean,
  preset: OrderSoundPreset = 'chime',
  customAudioDataUrl?: string | null
): void {
  if (isProfit && preset === 'custom_file' && customAudioDataUrl) {
    try {
      const audio = new Audio(customAudioDataUrl);
      audio.volume = 0.85;
      void audio.play().catch(() => {
        playOrderCloseChime(true, 'chime');
      });
      return;
    } catch {
      // Fallback to built-in Web Audio preset below
    }
  }

  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const now = ctx.currentTime;

    const playTone = (
      freq: number,
      startOffset: number,
      duration: number,
      type: OscillatorType,
      peakGain = 0.08
    ) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, now + startOffset);
      gain.gain.setValueAtTime(0.001, now + startOffset);
      gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.001, now + startOffset + duration);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + startOffset);
      osc.stop(now + startOffset + duration + 0.02);
    };

    if (!isProfit) {
      playTone(329.63, 0, 0.16, 'triangle'); // E4
      playTone(246.94, 0.14, 0.24, 'triangle'); // B3
    } else {
      switch (preset) {
        case 'cash_register':
          playTone(1318.51, 0, 0.11, 'triangle', 0.09); // E6
          playTone(1975.53, 0.08, 0.16, 'sine', 0.09); // B6
          playTone(2637.02, 0.15, 0.34, 'sine', 0.075); // E7 shimmer
          break;
        case 'crystal_bell':
          playTone(1046.5, 0, 0.28, 'sine', 0.075); // C6
          playTone(1567.98, 0.06, 0.3, 'sine', 0.065); // G6
          playTone(2093.0, 0.12, 0.38, 'triangle', 0.045); // C7
          break;
        case 'victory_fanfare':
          playTone(523.25, 0, 0.11, 'triangle', 0.08); // C5
          playTone(659.25, 0.09, 0.11, 'triangle', 0.08); // E5
          playTone(783.99, 0.18, 0.12, 'triangle', 0.085); // G5
          playTone(1046.5, 0.27, 0.34, 'sine', 0.09); // C6
          break;
        case 'digital_ping':
          playTone(880.0, 0, 0.1, 'sine', 0.085); // A5
          playTone(1108.73, 0.11, 0.2, 'sine', 0.085); // C#6
          break;
        case 'soft_harp':
          playTone(349.23, 0, 0.26, 'sine', 0.06); // F4
          playTone(440.0, 0.07, 0.26, 'sine', 0.06); // A4
          playTone(523.25, 0.14, 0.28, 'sine', 0.065); // C5
          playTone(698.46, 0.21, 0.36, 'sine', 0.07); // F5
          break;
        case 'chime':
        default:
          playTone(587.33, 0, 0.14, 'sine'); // D5
          playTone(880.0, 0.11, 0.24, 'sine'); // A5
          break;
      }
    }

    setTimeout(() => {
      void ctx.close().catch(() => {});
    }, 1000);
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
  const pnlText = formatMoney(totalPnl, { signed: true });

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
        .map((tr) => `${tr.symbol} ${tr.side}: ${formatMoney(tr.pnl, { signed: true })}`)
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
      return language === 'id' ? 'Ditutup Tombol Darurat' : 'Closed by Emergency Button';
    case 'MANUAL_CLOSE':
      return language === 'id' ? 'Ditutup Manual' : 'Closed Manually';
    case 'GRID_CYCLE':
      return language === 'id' ? 'Siklus Grid Selesai' : 'Grid Cycle Completed';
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
                  {trade.pnl >= 0 ? `${formatMoney(trade.pnl, { signed: true })}` : `${formatMoney(trade.pnl, { signed: true })}`}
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
