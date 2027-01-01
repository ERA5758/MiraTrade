import React from 'react';
import { auth } from '../firebase';
import type { Language } from '../types/trading';
import { HelpTip } from './HelpTip';
import { HELP_TOPICS } from './helpContent';
import { useMiraCommandDeck } from './MiraCommandDeck';
import {
  commandDeckAlreadyActiveOutcome,
  commandDeckOutcome,
  shouldStartDecision,
  type CommandDeckMode,
  type CommandDeckOutcome,
} from './commandDeck';

// Mira Autopilot Pro — Co-pilot + Autopilot Demo (1 Jan 2027).
// Panel di Robot Saya: preset terkunci pengguna, Mira (GPT Astra 6 di
// server, tanpa MCP) memilih EA, risk gate server keputusan akhir.
// Mode Real tampil terkunci "belum dibuka". Kuota 120 keputusan
// Astra/bulan. Eksekusi hanya akun demo MiraTrade, bukan janji profit.

const PAIRS = ['XAUUSD', 'BTCUSD', 'EURUSD', 'GBPUSD', 'USDJPY', 'AUDUSD'];
const CATEGORIES: Array<[string, string]> = [
  ['BREAKOUT', 'Breakout'],
  ['SIDEWAYS', 'Sideways'],
  ['REVERSAL', 'Reversal'],
  ['PENERUSAN', 'Penerusan Tren'],
];

interface AutopilotPreset {
  symbol: string;
  maxLot: number;
  maxPositions: number;
  startHourWib: number;
  endHourWib: number;
  categories: string[];
  deadlineHours: number;
}

interface AutopilotDecision {
  id: string;
  atMs: number;
  source: string;
  mode: string;
  decision: { action: string; strategyId?: string; symbol: string; reason: string };
  gatePass: boolean;
  gateReasons: string[];
  status: string;
  scanRegime?: string;
}

interface AutopilotState {
  enabled: boolean;
  mode: 'copilot' | 'demo';
  preset: AutopilotPreset;
  quota: number;
  quotaUsed: number;
  quotaRemaining: number;
  configured: boolean;
  runningAutopilotBots: Array<{ id: string; name: string; symbol: string }>;
  lastDecision: AutopilotDecision | null;
  decisions: AutopilotDecision[];
  audit: Array<{ atMs: number; kind: string; detail: string }>;
  disclaimer: string;
}

const wibDateTime = (ms: number) =>
  new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short',
    hour: '2-digit', minute: '2-digit',
  }).format(new Date(ms)) + ' WIB';

const ACTION_LABEL: Record<string, string> = {
  activate: 'Aktifkan EA',
  deactivate: 'Matikan EA',
  hold: 'Tahan',
  delete_pending: 'Hapus pending',
};
const SOURCE_LABEL: Record<string, string> = {
  astra: 'GPT Astra 6',
  astra_shared: 'Pandangan Astra bersama',
  engine: 'Engine (bukan Astra)',
};
const STATUS_LABEL: Record<string, string> = {
  pending_approval: 'Menunggu Setujui kamu',
  executed: 'Dijalankan di demo',
  approved_executed: 'Disetujui + dijalankan di demo',
  rejected: 'Ditolak risk gate',
  dismissed_by_user: 'Ditolak kamu',
  held: 'Tahan, tidak ada perubahan',
  expired: 'Kedaluwarsa',
};

export const AutopilotPanel: React.FC<{
  language: Language;
  planId: string;
  onOpenPlans: () => void;
}> = ({ language, planId, onOpenPlans }) => {
  const id = language === 'id';
  const [state, setState] = React.useState<AutopilotState | null>(null);
  const [locked, setLocked] = React.useState(planId !== 'PRO');
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [presetDraft, setPresetDraft] = React.useState<AutopilotPreset | null>(null);
  // Overlay Mira Command Deck saat autopilot dimulai (1 Jan 2027).
  const deck = useMiraCommandDeck(id ? 'id' : 'en');

  const call = React.useCallback(async (path: string, body?: unknown) => {
    const token = auth.currentUser ? await auth.currentUser.getIdToken().catch(() => '') : '';
    const res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const data = await res.json().catch(() => null);
    if (res.status === 403 && data?.code === 'AUTOPILOT_PRO_ONLY') {
      setLocked(true);
      return null;
    }
    if (!res.ok || !data?.ok) throw new Error(data?.error || `Server error (${res.status})`);
    setLocked(false);
    setState(data as AutopilotState);
    setPresetDraft((data as AutopilotState).preset);
    return data as AutopilotState;
  }, []);

  React.useEffect(() => {
    let cancelled = false;
    call('/api/autopilot/status').catch((err) => {
      if (!cancelled) setError(err instanceof Error ? err.message : 'Autopilot belum bisa dibaca.');
    });
    return () => { cancelled = true; };
  }, [call]);

  const act = async (fn: () => Promise<unknown>) => {
    setLoading(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal. Coba lagi.');
    } finally {
      setLoading(false);
    }
  };

  // Jalankan proses asli di balik overlay Command Deck. Keputusan baru
  // (1 kuota Astra) hanya diminta bila keputusan terakhir sudah lama,
  // supaya toggle berulang tidak membakar kuota.
  const startWithDeck = (
    symbol: string,
    mode: CommandDeckMode,
    settingsBody: Record<string, unknown>,
    forceDecision: boolean
  ) => {
    if (!state) return;
    const lastAtMs = state.lastDecision?.atMs;
    setLoading(true);
    setError(null);
    void deck
      .start({
        symbol,
        mode,
        run: async (): Promise<CommandDeckOutcome> => {
          try {
            let next = await call('/api/autopilot/settings', settingsBody);
            if (!next) throw new Error(id ? 'Autopilot khusus Pro.' : 'Autopilot is Pro-only.');
            if (forceDecision || shouldStartDecision(lastAtMs)) {
              next = await call('/api/autopilot/decide', {});
              if (!next) throw new Error(id ? 'Autopilot khusus Pro.' : 'Autopilot is Pro-only.');
              return commandDeckOutcome(next.lastDecision, next.mode, id ? 'id' : 'en');
            }
            return commandDeckAlreadyActiveOutcome(next.mode, next.lastDecision, id ? 'id' : 'en');
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Gagal. Coba lagi.');
            throw err;
          }
        },
      })
      .finally(() => setLoading(false));
  };

  const decideWithDeck = () => {
    if (!state) return;
    setLoading(true);
    setError(null);
    void deck
      .start({
        symbol: state.preset.symbol,
        mode: state.mode,
        run: async (): Promise<CommandDeckOutcome> => {
          try {
            const next = await call('/api/autopilot/decide', {});
            if (!next) throw new Error(id ? 'Autopilot khusus Pro.' : 'Autopilot is Pro-only.');
            return commandDeckOutcome(next.lastDecision, next.mode, id ? 'id' : 'en');
          } catch (err) {
            setError(err instanceof Error ? err.message : 'Gagal. Coba lagi.');
            throw err;
          }
        },
      })
      .finally(() => setLoading(false));
  };

  if (locked) {
    return (
      <div className="rounded-xl border border-amber-500/40 bg-[#0B0F17] p-3 space-y-2">
        <div className="flex items-center justify-between gap-2">
          <div className="font-display font-semibold text-xs text-amber-300">
            🤖 Mira Autopilot
          </div>
          <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-black">PRO</span>
        </div>
        <p className="text-[11px] leading-relaxed text-slate-300">
          {id
            ? 'Khusus paket Pro: Mira memilih EA sesuai rezim pasar dalam preset yang kamu kunci, 120 keputusan Astra/bulan. Tahap ini Co-pilot + Autopilot Demo saja, Mode Real belum dibuka.'
            : 'Pro only: Mira picks EAs within your locked preset, 120 Astra decisions/month. Co-pilot + Demo Autopilot only; Real mode is not open yet.'}
        </p>
        <button
          type="button"
          onClick={onOpenPlans}
          className="rounded-lg bg-amber-500 px-3 py-1.5 text-[11px] font-bold text-black cursor-pointer"
        >
          {id ? 'Lihat Paket Pro' : 'See Pro Plan'}
        </button>
      </div>
    );
  }

  const preset = presetDraft || state?.preset;
  const last = state?.lastDecision;

  return (
    <div className="rounded-xl border border-amber-500/40 bg-[#0B0F17] p-3 space-y-3">
      <div className="flex items-start justify-between gap-2">
        <div>
          <div className="font-display font-semibold text-xs text-amber-300">
            🤖 Mira Autopilot
            <HelpTip topic={HELP_TOPICS.autopilotPro} />
          </div>
          <div className="text-[10px] text-slate-400">
            {id
              ? 'Powered by GPT Astra 6 · jalan di server walau aplikasi ditutup · akun demo saja'
              : 'Powered by GPT Astra 6 · runs on the server · demo account only'}
          </div>
        </div>
        <span className="rounded-full bg-amber-500 px-2 py-0.5 text-[10px] font-bold text-black">PRO</span>
      </div>

      {error && (
        <div className="rounded-lg border border-rose-500/40 bg-rose-500/10 px-2.5 py-2 text-[11px] text-rose-200">
          {error}
        </div>
      )}
      {!state && !error && (
        <div className="text-[11px] text-slate-400">{id ? 'Memuat status autopilot…' : 'Loading autopilot…'}</div>
      )}

      {state && preset && (
        <>
          <div className="flex items-center justify-between gap-2 rounded-lg border border-slate-700 bg-slate-900/60 px-2.5 py-2">
            <div className="text-[11px] text-slate-200">
              <span className={state.enabled ? 'text-emerald-400' : 'text-rose-400'}>● </span>
              {state.enabled
                ? state.mode === 'copilot'
                  ? id ? 'Co-pilot aktif — Mira memberi rekomendasi, kamu yang Setujui' : 'Co-pilot on'
                  : id ? 'Autopilot Demo aktif — Mira jalan sendiri di akun demo' : 'Demo Autopilot on'
                : id ? 'Autopilot mati' : 'Autopilot off'}
              <div className="text-[10px] text-slate-400">
                {id ? 'Kuota Astra bulan ini' : 'Astra quota'}: {state.quotaRemaining}/{state.quota}{' '}
                {id ? 'keputusan tersisa' : 'decisions left'}
                {!state.configured && (id ? ' · Astra belum terkonfigurasi di server, engine berlabel dipakai' : ' · Astra not configured, labelled engine used')}
              </div>
            </div>
            <button
              type="button"
              disabled={loading}
              onClick={() =>
                state.enabled
                  ? act(() => call('/api/autopilot/settings', { enabled: false }))
                  : startWithDeck(state.preset.symbol, state.mode, { enabled: true }, false)
              }
              className={`relative h-7 w-12 shrink-0 rounded-full cursor-pointer ${state.enabled ? 'bg-amber-500' : 'bg-slate-600'}`}
              aria-label="Autopilot on/off"
            >
              <span className={`absolute top-0.5 h-6 w-6 rounded-full bg-white transition-all ${state.enabled ? 'left-[22px]' : 'left-0.5'}`} />
            </button>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {([
              ['copilot', 'Co-pilot'],
              ['demo', 'Autopilot Demo'],
            ] as const).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                disabled={loading}
                onClick={() =>
                  mode === 'demo' && state.enabled && state.mode !== 'demo'
                    ? startWithDeck(state.preset.symbol, 'demo', { mode: 'demo' }, false)
                    : act(() => call('/api/autopilot/settings', { mode }))
                }
                className={`rounded-lg px-2 py-1.5 text-[11px] font-semibold cursor-pointer ${
                  state.mode === mode ? 'bg-amber-500 text-black' : 'bg-slate-800 text-slate-300'
                }`}
              >
                {label}
              </button>
            ))}
            <button
              type="button"
              disabled
              title={id ? 'Belum dibuka' : 'Not open yet'}
              className="rounded-lg bg-slate-900 px-2 py-1.5 text-[11px] font-semibold text-slate-500 cursor-not-allowed"
            >
              🔒 Real {id ? 'belum dibuka' : 'locked'}
            </button>
          </div>

          {/* Pilihan pair: tersimpan langsung di preset server yang
              sama dengan chat Mira, tidak membakar kuota. */}
          <div className="flex items-center gap-1.5 overflow-x-auto [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            <span className="flex-none text-[10px] font-bold tracking-widest text-slate-400">
              PAIR
            </span>
            {PAIRS.map((pair) => (
              <button
                key={pair}
                type="button"
                disabled={loading}
                onClick={() => {
                  if (state.preset.symbol === pair) return;
                  act(() => call('/api/autopilot/settings', { symbol: pair }));
                }}
                className={`flex-none rounded-full px-2.5 py-1 text-[11px] font-semibold cursor-pointer disabled:opacity-50 ${
                  state.preset.symbol === pair
                    ? 'bg-amber-500 font-bold text-black'
                    : 'border border-slate-700 text-slate-300'
                }`}
              >
                {pair}
              </button>
            ))}
            <span className="flex-none text-[10px] text-slate-500">
              {id ? 'BTCUSD buka 24 jam · ganti pair tanpa potong kuota' : 'BTCUSD trades 24h · no quota used'}
            </span>
          </div>

          <details className="rounded-lg border border-slate-700 bg-slate-900/60 px-2.5 py-2">
            <summary className="cursor-pointer text-[11px] font-semibold text-slate-200">
              {id ? 'Preset kamu (terkunci, AI tidak bisa mengubah)' : 'Your locked preset'} · {preset.symbol} · lot maks {preset.maxLot} · maks {preset.maxPositions} posisi · {String(preset.startHourWib).padStart(2, '0')}.00–{String(preset.endHourWib).padStart(2, '0')}.00 WIB
            </summary>
            <div className="mt-2 space-y-2 text-[11px] text-slate-300">
              <label className="flex items-center justify-between gap-2">
                {id ? 'Lot maksimal' : 'Max lot'}
                <select
                  value={preset.maxLot}
                  onChange={(e) => setPresetDraft({ ...preset, maxLot: Number(e.target.value) })}
                  className="rounded bg-slate-800 px-2 py-1"
                >
                  {[0.01, 0.02, 0.03, 0.05, 0.1].map((v) => (
                    <option key={v} value={v}>{v.toFixed(2)}</option>
                  ))}
                </select>
              </label>
              <label className="flex items-center justify-between gap-2">
                {id ? 'Posisi maksimal' : 'Max positions'}
                <select
                  value={preset.maxPositions}
                  onChange={(e) => setPresetDraft({ ...preset, maxPositions: Number(e.target.value) })}
                  className="rounded bg-slate-800 px-2 py-1"
                >
                  {[1, 2, 3, 5, 10].map((v) => (
                    <option key={v} value={v}>{v}</option>
                  ))}
                </select>
              </label>
              <div className="flex items-center justify-between gap-2">
                <span>{id ? 'Jam aktif WIB' : 'Active hours WIB'}</span>
                <span className="flex items-center gap-1">
                  <select
                    value={preset.startHourWib}
                    onChange={(e) => setPresetDraft({ ...preset, startHourWib: Number(e.target.value) })}
                    className="rounded bg-slate-800 px-1 py-1"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{String(h).padStart(2, '0')}.00</option>
                    ))}
                  </select>
                  –
                  <select
                    value={preset.endHourWib}
                    onChange={(e) => setPresetDraft({ ...preset, endHourWib: Number(e.target.value) })}
                    className="rounded bg-slate-800 px-1 py-1"
                  >
                    {Array.from({ length: 24 }, (_, h) => (
                      <option key={h} value={h}>{String(h).padStart(2, '0')}.00</option>
                    ))}
                  </select>
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {CATEGORIES.map(([catId, label]) => {
                  const on = preset.categories.includes(catId);
                  return (
                    <button
                      key={catId}
                      type="button"
                      onClick={() =>
                        setPresetDraft({
                          ...preset,
                          categories: on
                            ? preset.categories.filter((c) => c !== catId)
                            : [...preset.categories, catId],
                        })
                      }
                      className={`rounded-full px-2 py-1 cursor-pointer ${on ? 'border border-amber-400 text-amber-200' : 'bg-slate-800 text-slate-500'}`}
                    >
                      {label}
                    </button>
                  );
                })}
              </div>
              <label className="flex items-center justify-between gap-2">
                {id ? 'Deadline EA maksimal (jam)' : 'Max EA deadline (hours)'}
                <select
                  value={preset.deadlineHours}
                  onChange={(e) => setPresetDraft({ ...preset, deadlineHours: Number(e.target.value) })}
                  className="rounded bg-slate-800 px-2 py-1"
                >
                  {[2, 4, 8, 12, 24].map((v) => (
                    <option key={v} value={v}>{v}</option>
                  ))}
                </select>
              </label>
              <button
                type="button"
                disabled={loading}
                onClick={() => act(() => call('/api/autopilot/settings', { preset }))}
                className="w-full rounded-lg bg-amber-500 px-3 py-1.5 font-bold text-black cursor-pointer"
              >
                {id ? 'Simpan Preset' : 'Save Preset'}
              </button>
            </div>
          </details>

          {state.runningAutopilotBots.length > 0 && (
            <div className="text-[11px] text-slate-300">
              {id ? 'EA autopilot berjalan di demo: ' : 'Autopilot EAs running on demo: '}
              {state.runningAutopilotBots.map((b) => `${b.name} (${b.symbol})`).join(', ')}
            </div>
          )}

          {last && (
            <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-2.5 py-2 text-[11px] leading-relaxed text-slate-200">
              <div className="font-semibold text-amber-200">
                {id ? 'Keputusan terakhir' : 'Last decision'} · {wibDateTime(last.atMs)} · {SOURCE_LABEL[last.source] || last.source}
              </div>
              <div>
                {ACTION_LABEL[last.decision.action] || last.decision.action}
                {last.decision.strategyId ? ` · ${last.decision.strategyId}` : ''} · {last.decision.symbol}
              </div>
              <div className="text-slate-300">{last.decision.reason}</div>
              <div className={last.gatePass ? 'text-emerald-300' : 'text-rose-300'}>
                Risk gate: {last.gatePass ? 'LOLOS' : `DITOLAK — ${last.gateReasons.join(' ')}`}
              </div>
              <div className="text-slate-400">{STATUS_LABEL[last.status] || last.status}</div>
              {last.status === 'pending_approval' && (
                <button
                  type="button"
                  disabled={loading}
                  onClick={() => act(() => call('/api/autopilot/approve', { decisionId: last.id }))}
                  className="mt-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 font-bold text-black cursor-pointer"
                >
                  {id ? 'Setujui — jalankan di demo' : 'Approve — run on demo'}
                </button>
              )}
            </div>
          )}

          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              disabled={loading || !state.enabled}
              onClick={decideWithDeck}
              className="rounded-lg bg-amber-500 px-3 py-2 text-[11px] font-bold text-black cursor-pointer disabled:opacity-40"
            >
              {loading ? '…' : id ? 'Minta Keputusan' : 'Request Decision'}
            </button>
            <button
              type="button"
              disabled={loading}
              onClick={() => act(() => call('/api/autopilot/kill-switch', {}))}
              className="rounded-lg border border-rose-500/50 bg-rose-500/10 px-3 py-2 text-[11px] font-bold text-rose-200 cursor-pointer"
            >
              {id ? 'Matikan Semua' : 'Kill Switch'}
            </button>
          </div>

          {state.audit.length > 0 && (
            <details className="rounded-lg border border-slate-700 bg-slate-900/60 px-2.5 py-2">
              <summary className="cursor-pointer text-[11px] font-semibold text-slate-200">
                {id ? 'Audit log autopilot' : 'Autopilot audit log'}
              </summary>
              <div className="mt-1.5 space-y-1 text-[10px] leading-relaxed text-slate-400">
                {state.audit.slice(0, 10).map((a, i) => (
                  <div key={i}>{wibDateTime(a.atMs)} · {a.detail}</div>
                ))}
              </div>
            </details>
          )}

          <div className="text-[10px] leading-relaxed text-slate-500">{state.disclaimer}</div>
        </>
      )}
      {deck.overlay}
    </div>
  );
};
