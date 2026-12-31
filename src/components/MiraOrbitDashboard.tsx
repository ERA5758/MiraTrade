import React from 'react';
import type { ActiveBot, Candle, Language, OpenPosition } from '../types/trading';
import { ACTIVE_SCALPING_PRESETS } from '../engine/scalping';
import { eaCategoryLabel } from '../engine/eaCategories';
import { formatMoney } from '../utils/money';
import { MiraSpeaking } from './MiraSpeaking';
import { MarketScanPanel } from './MarketScanPanel';

// Dashboard orbit MiraTrade (31 Des 2026, mockup dashboard Mira orbit
// hidup): Mira cutout transparan hidup di tengah, 13 EA aktif mengorbit
// berputar lambat (berhenti saat disentuh), EA berposisi menyala emas
// dengan BUY/SELL + floating asli, EA menunggu redup. Saldo/ekuitas/
// profit hari ini asli mengikuti mata uang akun, Scan Pasar, dan chart
// XAUUSD candle asli dengan support/resistance berlabel harga.
// Tidak ada order dieksekusi dari dashboard ini, angka tidak dikarang:
// posisi yang tidak terpetakan ke EA tampil apa adanya di bawah orbit.

const SHORT: Record<string, string> = {
  EMA_PULLBACK: 'EMA Pullback',
  SUPERTREND_MOMENTUM: 'Supertrend',
  BOLLINGER_SQUEEZE: 'Bollinger',
  DONCHIAN_BREAKOUT: 'Donchian',
  LONDON_BREAKOUT: 'London BO',
  VWAP_REVERSION: 'VWAP',
  RANGE_STOCHASTIC: 'Stochastic',
  MACD_ZERO: 'MACD Zero',
  KELTNER_PULLBACK: 'Keltner',
  CCI_EXTREME: 'CCI Reversal',
  NY_OPENING_RANGE: 'NY Range',
  GRID_MICRO: 'GRID Micro',
  RANGE_REJECTION_SIDEWAYS: 'Range Rejection',
};

export interface MiraOrbitDashboardProps {
  language: Language;
  balance: number;
  equity: number;
  /** Profit terealisasi hari ini (WIB), mata uang akun. */
  profitTodayRealized: number;
  floatingPnl: number;
  positions: OpenPosition[];
  activeBots: ActiveBot[];
  candles: Candle[];
  symbol: string;
  isReal: boolean;
  onOpenEaCatalog: () => void;
}

export const MiraOrbitDashboard: React.FC<MiraOrbitDashboardProps> = ({
  language,
  balance,
  equity,
  profitTodayRealized,
  floatingPnl,
  positions,
  activeBots,
  candles,
  symbol,
  isReal,
  onOpenEaCatalog,
}) => {
  const id = language === 'id';
  const [angle, setAngle] = React.useState(0);
  const [paused, setPaused] = React.useState(false);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [speakSignal, setSpeakSignal] = React.useState(0);
  const [speaking, setSpeaking] = React.useState(false);

  // Orbit berputar lambat, berhenti saat disentuh/diarahkan.
  React.useEffect(() => {
    if (paused) return;
    const t = window.setInterval(() => setAngle((a) => (a + 0.12) % 360), 50);
    return () => window.clearInterval(t);
  }, [paused]);

  // Petakan posisi ke EA: strategyId posisi, atau bot pemiliknya.
  const botStrategy = React.useMemo(() => {
    const map = new Map<string, string>();
    for (const b of activeBots) {
      if (b.config.scalpingStrategyId) map.set(b.id, b.config.scalpingStrategyId);
    }
    return map;
  }, [activeBots]);

  const byEa = React.useMemo(() => {
    const map = new Map<string, OpenPosition[]>();
    const unmapped: OpenPosition[] = [];
    for (const p of positions) {
      const sid = p.strategyId || (p.botId ? botStrategy.get(p.botId) : undefined);
      if (sid && ACTIVE_SCALPING_PRESETS.some((x) => x.id === sid)) {
        map.set(sid, [...(map.get(sid) || []), p]);
      } else {
        unmapped.push(p);
      }
    }
    return { map, unmapped };
  }, [positions, botStrategy]);

  const activeEaIds = [...byEa.map.keys()];
  const profitToday = profitTodayRealized + floatingPnl;

  // Kepala Mira mengikuti EA berposisi pertama di orbit.
  const lookAngle = React.useMemo(() => {
    if (activeEaIds.length === 0) return 0;
    const idx = ACTIVE_SCALPING_PRESETS.findIndex((p) => p.id === activeEaIds[0]);
    const deg = (idx / ACTIVE_SCALPING_PRESETS.length) * 360 + angle;
    return Math.sin((deg * Math.PI) / 180) * 12;
  }, [activeEaIds, angle]);

  const speechText = id
    ? `Halo, saya Mira. Saldo ${formatMoney(balance)}, ekuitas ${formatMoney(equity)}. ` +
      (positions.length > 0
        ? `Ada ${positions.length} posisi terbuka dari ${activeEaIds.length} EA. Floating ${formatMoney(floatingPnl, { signed: true })}.`
        : 'Belum ada posisi terbuka. Semua EA menunggu sinyal.') +
      ' Scan pasar dulu sebelum mulai trading ya.'
    : `Hello, I am Mira. Balance ${formatMoney(balance)}, equity ${formatMoney(equity)}. ` +
      (positions.length > 0
        ? `${positions.length} open positions from ${activeEaIds.length} EAs. Floating ${formatMoney(floatingPnl, { signed: true })}.`
        : 'No open positions yet. All EAs are waiting for a signal.');

  // Support/resistance dari candle asli yang ditampilkan.
  const chart = React.useMemo(() => {
    const cs = candles.filter((c) => Number.isFinite(c.close)).slice(-60);
    if (cs.length < 6) return null;
    const hi = Math.max(...cs.map((c) => c.high));
    const lo = Math.min(...cs.map((c) => c.low));
    const pad = (hi - lo) * 0.08 || 1;
    const top = hi + pad;
    const bottom = lo - pad;
    const W = 640;
    const H = 180;
    const x = (i: number) => (i / (cs.length - 1)) * (W - 90) + 8;
    const y = (v: number) => ((top - v) / (top - bottom)) * (H - 24) + 12;
    const line = cs.map((c, i) => `${x(i)},${y(c.close)}`).join(' ');
    return { cs, hi, lo, last: cs[cs.length - 1].close, W, H, x, y, line };
  }, [candles]);

  const fmtPrice = (v: number) =>
    v.toLocaleString(id ? 'id-ID' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const R = 122; // jari-jari orbit px; kartu 68px tetap di dalam wadah 340px
  return (
    <section className="overflow-hidden rounded-2xl border border-amber-400/25 bg-[#070B14] text-slate-100 shadow-[0_0_40px_rgba(245,197,66,0.08)]">
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
        <div>
          <h2 className="font-display text-sm font-bold tracking-wide text-amber-300">
            {id ? 'Dashboard Orbit Mira' : 'Mira Orbit Dashboard'}
          </h2>
          <p className="text-[11px] text-slate-400">
            {isReal
              ? id ? 'AKUN REAL · uang asli' : 'REAL ACCOUNT · real money'
              : id ? 'AKUN DEMO' : 'DEMO ACCOUNT'}
            {' · '}
            {positions.length} {id ? 'posisi terbuka' : 'open positions'} · {activeEaIds.length}/13 EA
          </p>
        </div>
        <button
          type="button"
          onClick={() => setSpeakSignal((n) => n + 1)}
          className="rounded-full border border-cyan-300/40 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-400/20"
        >
          {speaking ? (id ? 'Mira bicara…' : 'Mira speaking…') : id ? '▶ Mira bicara' : '▶ Mira speak'}
        </button>
      </div>

      <div className="grid grid-cols-3 gap-2 px-4 pr-16 pt-3 text-center sm:pr-4">
        {[
          { label: id ? 'SALDO' : 'BALANCE', value: formatMoney(balance), cls: 'text-slate-50' },
          { label: id ? 'EKUITAS' : 'EQUITY', value: formatMoney(equity), cls: 'text-slate-50' },
          {
            label: id ? 'PROFIT HARI INI' : 'PROFIT TODAY',
            value: formatMoney(profitToday, { signed: true }),
            cls: profitToday >= 0 ? 'text-emerald-400' : 'text-rose-400',
          },
        ].map((s) => (
          <div key={s.label} className="rounded-xl border border-slate-700/60 bg-white/[0.03] px-2 py-2">
            <div className="text-[9px] font-semibold tracking-widest text-slate-400">{s.label}</div>
            <div className={`truncate text-sm font-bold tabular-nums ${s.cls}`}>{s.value}</div>
          </div>
        ))}
      </div>

      {/* Orbit EA mengelilingi Mira */}
      <div
        className="relative mx-auto my-1"
        style={{ width: 340, height: 340, maxWidth: 'calc(100vw - 48px)', aspectRatio: '1' }}
        onPointerDown={() => setPaused(true)}
        onPointerUp={() => setPaused(false)}
        onPointerLeave={() => setPaused(false)}
        onMouseEnter={() => setPaused(true)}
        onMouseLeave={() => setPaused(false)}
      >
        <div className="absolute inset-3 rounded-full border border-dashed border-cyan-300/25" />
        <div className="absolute inset-10 rounded-full border border-amber-300/15" />
        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <div className="absolute left-1/2 top-1/2 h-40 w-40 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-400/10 blur-2xl" />
          <MiraSpeaking
            speechText={speechText}
            speakSignal={speakSignal}
            lookAngleDeg={lookAngle}
            sizePx={196}
            onSpeakingChange={setSpeaking}
          />
          <div className="mt-0.5 text-center text-[10px] font-bold tracking-widest text-cyan-200">
            MIRA · {id ? 'SIAP DITANYA' : 'ASK ME'}
          </div>
        </div>
        {ACTIVE_SCALPING_PRESETS.map((preset, i) => {
          const deg = (i / ACTIVE_SCALPING_PRESETS.length) * 360 + angle - 90;
          const rad = (deg * Math.PI) / 180;
          const cx = 170 + Math.cos(rad) * R;
          const cy = 170 + Math.sin(rad) * R;
          const pos = byEa.map.get(preset.id) || [];
          const active = pos.length > 0;
          const floating = pos.reduce((s, p) => s + Number(p.unrealizedPnl || 0), 0);
          const side = pos[0]?.side;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => setSelected(selected === preset.id ? null : preset.id)}
              className={`absolute w-[68px] -translate-x-1/2 -translate-y-1/2 rounded-lg border px-1 py-1 text-center backdrop-blur-sm transition-colors ${
                active
                  ? 'border-amber-300 bg-amber-400/20 shadow-[0_0_16px_rgba(245,197,66,0.55)]'
                  : 'border-slate-600/50 bg-slate-900/70 opacity-60'
              } ${selected === preset.id ? 'ring-2 ring-cyan-300' : ''}`}
              style={{ left: cx, top: cy }}
              title={`${preset.name} · ${eaCategoryLabel(preset.id, language)}`}
            >
              <span className={`block truncate text-[9px] font-bold leading-tight ${active ? 'text-amber-100' : 'text-slate-300'}`}>
                {SHORT[preset.id] || preset.name.replace(/^Mira /, '')}
              </span>
              {active ? (
                <span className={`block text-[9px] font-semibold tabular-nums ${floating >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {side} {formatMoney(floating, { signed: true })}
                </span>
              ) : (
                <span className="block text-[8px] text-slate-500">{id ? 'Menunggu' : 'Waiting'}</span>
              )}
            </button>
          );
        })}
      </div>

      {selected && (() => {
        const preset = ACTIVE_SCALPING_PRESETS.find((p) => p.id === selected);
        if (!preset) return null;
        const pos = byEa.map.get(preset.id) || [];
        return (
          <div className="mx-4 mb-3 rounded-xl border border-cyan-300/30 bg-cyan-400/[0.06] px-3 py-2 text-[11px] leading-relaxed">
            <strong className="text-cyan-100">{preset.name}</strong>
            {' · '}{eaCategoryLabel(preset.id, language)}
            {pos.length > 0
              ? pos.map((p) => (
                  <div key={p.id} className="tabular-nums text-slate-200">
                    {p.side} {p.symbol} {p.lot} @ {fmtPrice(p.entryPrice)} · floating{' '}
                    {formatMoney(Number(p.unrealizedPnl || 0), { signed: true })}
                    {p.takeProfit > 0 ? ` · TP ${fmtPrice(p.takeProfit)}` : ''}
                    {p.stopLoss > 0 ? ` · SL ${fmtPrice(p.stopLoss)}` : ''}
                  </div>
                ))
              : <div className="text-slate-400">{id ? 'Belum ada posisi dari EA ini.' : 'No position from this EA yet.'}</div>}
          </div>
        );
      })()}

      {byEa.unmapped.length > 0 && (
        <div className="mx-4 mb-3 rounded-xl border border-slate-600/60 bg-white/[0.03] px-3 py-2 text-[11px] text-slate-300">
          <strong>{id ? 'Posisi lain (tidak terpetakan ke EA):' : 'Other positions (not mapped to an EA):'}</strong>
          {byEa.unmapped.map((p) => (
            <div key={p.id} className="tabular-nums">
              {p.side} {p.symbol} {p.lot} @ {fmtPrice(p.entryPrice)} · floating{' '}
              {formatMoney(Number(p.unrealizedPnl || 0), { signed: true })}
            </div>
          ))}
        </div>
      )}

      {/* Chart candle asli + support/resistance */}
      <div className="mx-4 mb-3 rounded-xl border border-slate-700/60 bg-white/[0.02] px-3 py-2">
        <div className="flex items-center justify-between text-[11px]">
          <strong className="text-slate-100">{symbol}</strong>
          {chart && <span className="tabular-nums text-amber-300">{fmtPrice(chart.last)}</span>}
        </div>
        {chart ? (
          <svg viewBox={`0 0 ${chart.W} ${chart.H}`} className="mt-1 w-full" role="img" aria-label={`${symbol} chart support resistance`}>
            <line x1={8} x2={chart.W - 82} y1={chart.y(chart.hi)} y2={chart.y(chart.hi)} stroke="#fb7185" strokeDasharray="5 4" strokeWidth="1.2" />
            <line x1={8} x2={chart.W - 82} y1={chart.y(chart.lo)} y2={chart.y(chart.lo)} stroke="#34d399" strokeDasharray="5 4" strokeWidth="1.2" />
            <polyline points={chart.line} fill="none" stroke="#f5c542" strokeWidth="1.8" />
            <text x={chart.W - 78} y={chart.y(chart.hi) + 3} fill="#fb7185" fontSize="11">R {fmtPrice(chart.hi)}</text>
            <text x={chart.W - 78} y={chart.y(chart.lo) + 3} fill="#34d399" fontSize="11">S {fmtPrice(chart.lo)}</text>
          </svg>
        ) : (
          <p className="py-4 text-center text-[11px] text-slate-500">
            {id ? 'Menunggu candle asli…' : 'Waiting for real candles…'}
          </p>
        )}
        <p className="text-[9px] text-slate-500">
          {id
            ? 'Support/resistance dari candle asli yang ditampilkan. Bukan saran investasi.'
            : 'Support/resistance from the real candles shown. Not investment advice.'}
        </p>
      </div>

      <div className="px-4 pb-4">
        <MarketScanPanel language={language} />
        <button
          type="button"
          onClick={onOpenEaCatalog}
          className="mt-3 w-full rounded-xl border border-amber-300/40 bg-amber-400/10 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-400/20"
        >
          {id ? 'Buka Katalog EA' : 'Open EA Catalog'}
        </button>
      </div>
    </section>
  );
};
