import React from 'react';
import { auth } from '../firebase';
import type { Language, OpenPosition } from '../types/trading';
import { formatMoney } from '../utils/money';

// Panel EA HIDUP terkunci di bawah Dashboard Orbit (mockup disetujui
// pengguna 2 Jan 2027): HANYA membaca data asli penjaga tesis server.
// Tidak ada switch, tombol ubah preset, atau tombol close di panel ini;
// mengubah pola/target/preset tetap lewat panel Autopilot di chat Mira.
// Animasi hanya transisi status asli (berlaku -> melemah -> gugur).

interface ThesisView {
  botId: string;
  mode: string;
  accountLabel: string;
  strategyId: string;
  eaName: string;
  category: string;
  symbol: string;
  direction: string;
  regimeLabel: string;
  entryRegimeLabel: string;
  score: number;
  entryScore: number;
  threshold: number;
  patternLabel: string;
  profitTargetPerPosition: number;
  support: number | null;
  resistance: number | null;
  price: number | null;
  closes: number[];
  floating: number | null;
  currency: string | null;
  openPositions: number;
  status: 'berlaku' | 'melemah' | 'gugur' | 'selesai';
  statusNote: string;
  breakevenArmed: boolean;
  backfilled: boolean;
  lastCheckedAtMs: number | null;
}

const CRYPTO = ['BTCUSD', 'ETHUSD', 'SOLUSD', 'XRPUSD', 'LTCUSD', 'BNBUSD'];
const pairLabel = (symbol: string) =>
  CRYPTO.includes(symbol) ? symbol.replace(/USD$/, 'USDT') : symbol;

const fmtPrice = (n: number | null) =>
  n === null || !Number.isFinite(n)
    ? '-'
    : n.toLocaleString('id-ID', { maximumFractionDigits: n < 10 ? 4 : 2 });

export const EaHidupPanel: React.FC<{
  language: Language;
  planId: string;
  positions: OpenPosition[];
}> = ({ language, planId, positions }) => {
  const id = language === 'id';
  const [theses, setTheses] = React.useState<ThesisView[] | null>(null);
  const [loadError, setLoadError] = React.useState('');
  const [hasAccess, setHasAccess] = React.useState(planId === 'PRO');

  React.useEffect(() => {
    if (planId !== 'PRO' && planId !== 'ADVANCED') return;
    let alive = true;
    const load = async () => {
      try {
        const token = auth.currentUser
          ? await auth.currentUser.getIdToken().catch(() => '')
          : '';
        if (!token || !alive) return;
        const res = await fetch('/api/autopilot/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => null);
        if (!alive) return;
        if (res.ok && data?.ok && data.eaHidup) {
          setHasAccess(data.accessKind === 'pro' || data.accessKind === 'trial' || Boolean(data.trial?.active));
          setTheses(Array.isArray(data.eaHidup.theses) ? data.eaHidup.theses : []);
          setLoadError('');
        } else if (res.status !== 403) {
          setLoadError(
            id
              ? 'Status penjaga tesis belum terbaca dari server; panel tidak mengarang data.'
              : 'Thesis guard status could not be read from the server; no data is invented.'
          );
        }
      } catch {
        if (alive) {
          setLoadError(
            id
              ? 'Status penjaga tesis belum terbaca; coba lagi sesaat.'
              : 'Thesis guard status could not be read; retry shortly.'
          );
        }
      }
    };
    void load();
    const t = window.setInterval(() => void load(), 20_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [planId, id]);

  const active = (theses || []).filter(
    (t) => t.status === 'berlaku' || t.status === 'melemah'
  );
  const shown = active.length ? active : (theses || []).slice(0, 1);

  return (
    <section
      aria-label={id ? 'Panel Mira Insting Hidup terkunci' : 'Locked Mira Insting Hidup panel'}
      className="rounded-2xl border border-amber-500/50 bg-[#0B0F17] p-3.5 text-slate-100 shadow-[0_0_24px_rgba(212,175,55,0.08)]"
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-display text-sm font-bold tracking-wide text-amber-300">
            MIRA INSTING HIDUP
          </div>
          <div className="text-[11px] uppercase tracking-wider text-slate-400">
            {id ? 'Penjaga Tesis · Data Asli' : 'Thesis Guard · Live Data'}
          </div>
        </div>
        <span className="flex-none rounded-full border border-slate-600 px-2.5 py-1 text-[11px] font-semibold text-slate-200">
          🔒 {id ? 'TERKUNCI' : 'LOCKED'}
        </span>
      </div>

      {!hasAccess ? (
        <p className="mt-3 text-xs leading-relaxed text-slate-300">
          {id
            ? planId === 'ADVANCED'
              ? 'Mira Insting Hidup — Mira memilih, EA menunggu, tesis menjaga. Paket Advanced bisa klaim uji coba Mira Autopilot termasuk Real di chat Mira (slot terbatas, 7 hari, 30 keputusan). Panel ini terkunci dan hanya membaca.'
              : 'Mira Insting Hidup — Mira memilih, EA menunggu, tesis menjaga — adalah metode Mira Autopilot paket Pro (Advanced bisa klaim trial terbatas). Panel ini terkunci dan hanya membaca; tidak ada yang bisa diubah dari sini.'
            : 'Mira Insting Hidup is the Mira Autopilot method for the Pro plan. This panel is locked and read-only.'}
        </p>
      ) : loadError && theses === null ? (
        <p className="mt-3 text-xs leading-relaxed text-rose-300">{loadError}</p>
      ) : theses === null ? (
        <p className="mt-3 text-xs text-slate-400">
          {id ? 'Memuat status penjaga tesis…' : 'Loading thesis guard status…'}
        </p>
      ) : shown.length === 0 ? (
        <div className="mt-3 rounded-xl border border-slate-700/70 bg-black/30 p-3">
          <div className="text-sm font-semibold text-slate-100">
            {id ? 'Menunggu peluang' : 'Waiting for an opportunity'}
          </div>
          <p className="mt-1 text-xs leading-relaxed text-slate-400">
            {id
              ? 'Belum ada EA Autopilot berjalan. Saat Mira mengaktifkan EA, tesisnya (rezim, range, skor, target) tampil di sini dan dijaga tiap candle M5 tertutup. Mengubah preset tetap di chat Mira.'
              : 'No Autopilot EA is running yet. When Mira activates an EA, its thesis appears here and is guarded on every closed M5 candle. Change presets in Mira chat.'}
          </p>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          {shown.map((t) => {
            const localFloating = positions
              .filter((p) => p.botId === t.botId)
              .reduce((sum, p) => sum + Number(p.unrealizedPnl || 0), 0);
            const hasLocal = positions.some((p) => p.botId === t.botId);
            const floating = hasLocal ? localFloating : t.floating;
            const closes = (t.closes || []).filter((c) => Number.isFinite(c) && c > 0);
            const all = [
              ...closes,
              ...(t.support ? [t.support] : []),
              ...(t.resistance ? [t.resistance] : []),
            ];
            const min = all.length ? Math.min(...all) : 0;
            const max = all.length ? Math.max(...all) : 1;
            const span = max - min || 1;
            const y = (v: number) => 8 + (1 - (v - min) / span) * 84;
            const points = closes
              .map((c, i) => `${(i / Math.max(1, closes.length - 1)) * 340 + 10},${y(c)}`)
              .join(' ');
            const statusCls =
              t.status === 'berlaku'
                ? 'text-amber-300'
                : t.status === 'melemah'
                  ? 'text-orange-300'
                  : t.status === 'gugur'
                    ? 'text-rose-300'
                    : 'text-slate-300';
            const statusText =
              t.status === 'berlaku' && t.openPositions === 0
                ? id ? 'EA aktif menunggu sinyal' : 'EA active, waiting for its signal'
                : t.status === 'berlaku'
                ? id ? 'Tesis masih berlaku' : 'Thesis still valid'
                : t.status === 'melemah'
                  ? id ? 'Tesis melemah' : 'Thesis weakening'
                  : t.status === 'gugur'
                    ? id ? 'Tesis gugur, posisi ditutup' : 'Thesis invalidated, position closed'
                    : id ? 'Tesis selesai' : 'Thesis finished';
            return (
              <article
                key={t.botId}
                className="rounded-xl border border-slate-700/70 bg-black/30 p-3 transition-colors duration-700"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-semibold">
                      {pairLabel(t.symbol)} · {t.eaName.replace(/^Mira /, '')}
                    </div>
                    <div className="text-[11px] text-slate-400">
                      <span className={t.mode === 'real' ? 'font-bold text-rose-300' : ''}>
                        {t.accountLabel}
                      </span>{' '}
                      · {t.openPositions} {id ? 'posisi' : 'positions'}
                      {t.breakevenArmed
                        ? id ? ' · kunci impas terpasang' : ' · breakeven lock armed'
                        : ''}
                    </div>
                  </div>
                  <div
                    className={`flex-none text-sm font-bold ${
                      floating !== null && floating < 0 ? 'text-rose-300' : 'text-amber-300'
                    }`}
                  >
                    {floating === null
                      ? '-'
                      : formatMoney(floating, {
                          signed: true,
                          currency: t.currency || undefined,
                        })}
                  </div>
                </div>

                {closes.length > 1 ? (
                  <svg viewBox="0 0 360 104" className="mt-2 w-full" role="img"
                    aria-label={`${pairLabel(t.symbol)} chart`}>
                    {t.support && t.resistance ? (
                      <rect
                        x="10" y={y(t.resistance)} width="340"
                        height={Math.max(2, y(t.support) - y(t.resistance))}
                        fill="rgba(212,175,55,0.08)" stroke="#d4af37" strokeDasharray="5 5"
                      />
                    ) : null}
                    {t.resistance ? (
                      <text x="12" y={Math.max(10, y(t.resistance) - 3)} fill="#cbd5e1" fontSize="10">
                        Resistance {fmtPrice(t.resistance)}
                      </text>
                    ) : null}
                    {t.support ? (
                      <text x="12" y={Math.min(102, y(t.support) + 12)} fill="#cbd5e1" fontSize="10">
                        Support {fmtPrice(t.support)}
                      </text>
                    ) : null}
                    <polyline fill="none" stroke="#22d3ee" strokeWidth="2.5" points={points} />
                    <circle
                      cx={10 + 340} cy={y(closes[closes.length - 1])} r="4" fill="#d4af37"
                    />
                  </svg>
                ) : (
                  <p className="mt-2 text-[11px] text-slate-400">
                    {id
                      ? 'Chart mini menunggu candle broker berikutnya.'
                      : 'Mini chart is waiting for the next broker candle.'}
                  </p>
                )}

                <div className={`mt-1 text-sm font-semibold ${statusCls}`}>{statusText}</div>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-300">{t.statusNote}</p>

                <div className="mt-3 grid grid-cols-3 gap-2 text-center text-[11px] text-slate-400">
                  <div className="rounded-lg border border-slate-700/70 p-2">
                    {id ? 'Rezim' : 'Regime'}
                    <div className="mt-0.5 text-xs font-bold text-slate-100">{t.regimeLabel}</div>
                  </div>
                  <div className="rounded-lg border border-slate-700/70 p-2">
                    {id ? 'Skor tesis' : 'Thesis score'}
                    <div className="mt-0.5 text-xs font-bold text-slate-100">
                      {Math.round(t.score)}/100
                    </div>
                  </div>
                  <div className="rounded-lg border border-slate-700/70 p-2">
                    {id ? 'Pola' : 'Pattern'}
                    <div className="mt-0.5 text-xs font-bold text-slate-100">{t.patternLabel}</div>
                  </div>
                </div>
                <div className="mt-2 text-[11px] leading-relaxed text-slate-400">
                  {id ? 'Target per posisi' : 'Target per position'}{' '}
                  {t.profitTargetPerPosition > 0
                    ? formatMoney(t.profitTargetPerPosition, { currency: t.currency || undefined })
                    : id ? 'mati' : 'off'}{' '}
                  · SL ATR · {id ? 'skor masuk' : 'entry score'} {Math.round(t.entryScore)}/100
                  {t.lastCheckedAtMs
                    ? ` · ${id ? 'dicek' : 'checked'} ${new Date(t.lastCheckedAtMs).toLocaleTimeString(id ? 'id-ID' : 'en-US', { hour: '2-digit', minute: '2-digit' })}`
                    : ''}
                </div>
              </article>
            );
          })}
        </div>
      )}

      <p className="mt-3 text-[11px] leading-relaxed text-slate-500">
        {id
          ? 'Panel hanya membaca. Ubah pola, target, atau preset tetap di chat Mira.'
          : 'Read-only panel. Change pattern, target, or preset in Mira chat.'}
      </p>
    </section>
  );
};
