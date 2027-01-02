import React from 'react';
import { auth } from '../firebase';
import type { ActiveBot, Language, OpenPosition } from '../types/trading';
import { ACTIVE_SCALPING_PRESETS } from '../engine/scalping';
import { eaCategoryLabel } from '../engine/eaCategories';
import { formatMoney } from '../utils/money';
import { MiraSpeaking, type MiraVoiceQuotaInfo, type MiraVoiceSource } from './MiraSpeaking';
import {
  botDeadlinePassed,
  botDeadlineRemainingMs,
  formatDeadlineRemaining,
  formatWibDateTime,
} from '../engine/botDeadline';
import {
  buildOrbitTalkSegments,
  buildScanTalkSegments,
  estimateSegmentMs,
  type MiraTalkSegment,
  type OrbitEaStatus,
} from './miraTalkSegments';
import type { ScanResult } from './MarketScanPanel';
import { orbitActiveEaIds, orbitServerActiveEaIds, type OrbitServerThesis } from './orbitStatus';

// Dashboard orbit MiraTrade (31 Des 2026): Mira setengah badan hidup di
// tengah, 13 EA mengorbit. Template gerak Mira bicara: tunjuk
// kiri/kanan, buka tangan, angguk, senyum (transform CSS cutout, jujur
// bukan rigging). Benang SVG Mira -> EA: aktif cyan, off redup tanpa
// benang, open posisi emas berdenyut dengan BUY/SELL + floating asli.
// Tombol "Mira bicara" menunjukkan EA open/aktif/off satu per satu;
// sesudah Scan Pasar selesai tombol Play penjelasan Mira di atas
// dashboard menjelaskan rezim, indikator nilai asli, kategori cocok,
// dan deadline rekomendasi — tiap menyebut EA, benangnya menyala ke EA
// itu dan kartunya menyala. Suara utama TTS avocado_v2:MAI_01 (lipsync
// amplitudo audio asli), fallback speechSynthesis perangkat suara
// perempuan berlabel jujur. Kuota penjelasan suara per paket
// ditegakkan server (Basic 20 / Advanced 200 / Pro 1.000 per bulan);
// sisa tampil di sini, cache tidak memotong, kuota habis Mira tetap
// bergerak + teks tampil dengan suara cadangan perangkat + upgrade.
// Tidak ada order dieksekusi dari dashboard ini, angka tidak dikarang.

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
  profitTodayRealized: number;
  floatingPnl: number;
  positions: OpenPosition[];
  activeBots: ActiveBot[];
  isReal: boolean;
  planId?: string;
  onOpenEaCatalog: () => void;
  scanExplain?: { scan: ScanResult; symbol: string } | null;
  onOpenPlans?: () => void;
}

export const MiraOrbitDashboard: React.FC<MiraOrbitDashboardProps> = ({
  language,
  balance,
  equity,
  profitTodayRealized,
  floatingPnl,
  positions,
  activeBots,
  isReal,
  planId = '',
  onOpenEaCatalog,
  scanExplain = null,
  onOpenPlans,
}) => {
  const id = language === 'id';
  const [angle, setAngle] = React.useState(0);
  const [paused, setPaused] = React.useState(false);
  const [selected, setSelected] = React.useState<string | null>(null);
  const [speakSignal, setSpeakSignal] = React.useState(0);
  const [stopSignal, setStopSignal] = React.useState(0);
  const [speaking, setSpeaking] = React.useState(false);
  const [voiceSource, setVoiceSource] = React.useState<MiraVoiceSource | null>(null);
  const [quota, setQuota] = React.useState<MiraVoiceQuotaInfo | null>(null);
  const [quotaPlan, setQuotaPlan] = React.useState('');
  const [serverTheses, setServerTheses] = React.useState<OrbitServerThesis[]>([]);
  const [serverRunningIds, setServerRunningIds] = React.useState<string[]>([]);
  const [serverMode, setServerMode] = React.useState<string | null>(null);
  const [talkSegments, setTalkSegments] = React.useState<MiraTalkSegment[]>([]);
  const [talkIndex, setTalkIndex] = React.useState(0);
  const [talkKind, setTalkKind] = React.useState<'orbit' | 'scan' | null>(null);
  const [explanationId, setExplanationId] = React.useState('');
  const talkRef = React.useRef({ segments: talkSegments, index: talkIndex });
  talkRef.current = { segments: talkSegments, index: talkIndex };
  const speakingStartedRef = React.useRef(false);
  const advanceTimerRef = React.useRef<number>(0);
  const talking = talkKind !== null && talkSegments.length > 0;
  const currentSegment = talking ? talkSegments[talkIndex] : undefined;
  const highlightedEaId = currentSegment?.eaId;

  React.useEffect(() => {
    if (paused || talking) return;
    const t = window.setInterval(() => setAngle((a) => (a + 0.12) % 360), 50);
    return () => window.clearInterval(t);
  }, [paused, talking]);

  const [nowMs, setNowMs] = React.useState(Date.now());
  React.useEffect(() => {
    const t = window.setInterval(() => setNowMs(Date.now()), 30_000);
    return () => window.clearInterval(t);
  }, []);

  const getIdToken = React.useCallback(
    () => (auth.currentUser ? auth.currentUser.getIdToken().catch(() => '') : Promise.resolve('')),
    [],
  );

  React.useEffect(() => {
    let alive = true;
    void (async () => {
      try {
        const token = await getIdToken();
        if (!token) return;
        const res = await fetch('/api/mira/voice-quota', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => null);
        if (alive && res.ok && data?.ok) {
          setQuota({ remaining: data.remaining, quota: data.quota, exhausted: data.exhausted });
          setQuotaPlan(String(data.planId || ''));
        }
      } catch {
        // Kuota tidak terbaca: label tidak ditampilkan, bukan dikarang.
      }
    })();
    return () => {
      alive = false;
    };
  }, [getIdToken]);


  // EA Autopilot aktif dibaca dari status server yang sama dengan
  // panel Mira Insting Hidup di bawah Orbit (tesis berlaku/melemah +
  // runningBots), bukan hanya bot lokal/posisi. Gagal baca = data
  // server terakhir dipertahankan, tidak dikarang off.
  React.useEffect(() => {
    if (planId !== 'PRO' && planId !== 'ADVANCED') return;
    let alive = true;
    const load = async () => {
      try {
        const token = await getIdToken();
        if (!token || !alive) return;
        const res = await fetch('/api/autopilot/status', {
          headers: { Authorization: `Bearer ${token}` },
        });
        const data = await res.json().catch(() => null);
        if (!alive || !res.ok || !data?.ok) return;
        setServerTheses(Array.isArray(data.eaHidup?.theses) ? data.eaHidup.theses : []);
        setServerRunningIds(
          Array.isArray(data.runningBots)
            ? data.runningBots.map((b: { strategyId?: string | null }) => b.strategyId).filter(Boolean)
            : [],
        );
        setServerMode(typeof data.mode === 'string' ? data.mode : null);
      } catch {
        // Status server belum terbaca: pertahankan data terakhir.
      }
    };
    void load();
    const t = window.setInterval(() => void load(), 20_000);
    return () => {
      alive = false;
      window.clearInterval(t);
    };
  }, [planId, getIdToken]);

  const onQuotaChange = React.useCallback((info: MiraVoiceQuotaInfo) => setQuota(info), []);
  const onVoiceSourceChange = React.useCallback((source: MiraVoiceSource) => setVoiceSource(source), []);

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

  const botByEa = React.useMemo(() => {
    const map = new Map<string, ActiveBot>();
    for (const b of activeBots) {
      if (b.running && b.config.scalpingStrategyId && !map.has(b.config.scalpingStrategyId)) {
        map.set(b.config.scalpingStrategyId, b);
      }
    }
    return map;
  }, [activeBots]);

  const serverActiveIds = React.useMemo(
    () =>
      orbitServerActiveEaIds({
        presetIds: ACTIVE_SCALPING_PRESETS.map((x) => x.id),
        isReal,
        theses: serverTheses,
        runningStrategyIds: serverRunningIds,
        serverMode,
      }),
    [isReal, serverTheses, serverRunningIds, serverMode],
  );
  const activeEaIdSet = React.useMemo(
    () =>
      orbitActiveEaIds({
        presetIds: ACTIVE_SCALPING_PRESETS.map((x) => x.id),
        localActiveIds: [...botByEa.entries()]
          .filter(([, b]) => !botDeadlinePassed(b.config, nowMs))
          .map(([id]) => id),
        serverActiveIds,
        openEaIds: byEa.map.keys(),
      }),
    [botByEa, serverActiveIds, byEa, nowMs],
  );

  const profitToday = profitTodayRealized + floatingPnl;
  const R = 122;
  const eaPoint = React.useCallback(
    (index: number) => {
      const deg = (index / ACTIVE_SCALPING_PRESETS.length) * 360 + angle - 90;
      const rad = (deg * Math.PI) / 180;
      return { cx: 170 + Math.cos(rad) * R, cy: 170 + Math.sin(rad) * R };
    },
    [angle],
  );

  const eaStatus = React.useCallback(
    (presetId: string): OrbitEaStatus => {
      const pos = byEa.map.get(presetId) || [];
      const bot = botByEa.get(presetId);
      if (pos.length > 0) return 'open';
      if (activeEaIdSet.has(presetId)) return 'active';
      if (bot && botDeadlinePassed(bot.config, nowMs)) return 'deadline-passed';
      return 'off';
    },
    [byEa, botByEa, nowMs, activeEaIdSet],
  );

  const lookAngle = React.useMemo(() => {
    const targetId = highlightedEaId || [...byEa.map.keys()][0];
    if (!targetId) return 0;
    const idx = ACTIVE_SCALPING_PRESETS.findIndex((p) => p.id === targetId);
    if (idx < 0) return 0;
    return Math.max(-12, Math.min(12, ((eaPoint(idx).cx - 170) / R) * 12));
  }, [highlightedEaId, byEa, eaPoint]);

  const stopTalk = React.useCallback(() => {
    window.clearTimeout(advanceTimerRef.current);
    setTalkSegments([]);
    setTalkIndex(0);
    setTalkKind(null);
    setStopSignal((n) => n + 1);
  }, []);

  const advanceTalk = React.useCallback(() => {
    const { segments, index } = talkRef.current;
    if (segments.length === 0) return;
    if (index + 1 < segments.length) {
      setTalkIndex(index + 1);
    } else {
      window.clearTimeout(advanceTimerRef.current);
      setTalkKind(null);
      setTalkSegments([]);
      setTalkIndex(0);
    }
  }, []);

  const onSpeakingChange = React.useCallback(
    (v: boolean) => {
      setSpeaking(v);
      if (v) {
        speakingStartedRef.current = true;
      } else if (speakingStartedRef.current && talkRef.current.segments.length > 0) {
        speakingStartedRef.current = false;
        window.clearTimeout(advanceTimerRef.current);
        advanceTimerRef.current = window.setTimeout(advanceTalk, 450);
      }
    },
    [advanceTalk],
  );

  React.useEffect(() => {
    if (!talking || !currentSegment) return;
    speakingStartedRef.current = false;
    setSpeakSignal((n) => n + 1);
    window.clearTimeout(advanceTimerRef.current);
    advanceTimerRef.current = window.setTimeout(
      advanceTalk,
      estimateSegmentMs(currentSegment.text) + 5000,
    );
    return () => window.clearTimeout(advanceTimerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [talkKind, talkIndex, explanationId]);

  const startTalk = (segments: MiraTalkSegment[], kind: 'orbit' | 'scan') => {
    if (segments.length === 0) return;
    setVoiceSource(null);
    setExplanationId(
      typeof crypto !== 'undefined' && 'randomUUID' in crypto
        ? crypto.randomUUID()
        : `exp-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`,
    );
    setTalkSegments(segments);
    setTalkIndex(0);
    setTalkKind(kind);
  };

  const startOrbitTalk = () => {
    if (talking && talkKind === 'orbit') return stopTalk();
    startTalk(
      buildOrbitTalkSegments({
        language,
        balanceText: formatMoney(balance),
        equityText: formatMoney(equity),
        profitTodayText: formatMoney(profitToday, { signed: true }),
        isReal,
        unmappedPositionCount: byEa.unmapped.length,
        eas: ACTIVE_SCALPING_PRESETS.map((preset, i) => {
          const bot = botByEa.get(preset.id);
          const remaining = bot ? botDeadlineRemainingMs(bot.config, nowMs) : null;
          return {
            id: preset.id,
            name: preset.name,
            categoryLabel: eaCategoryLabel(preset.id, language),
            status: eaStatus(preset.id),
            pointSide: eaPoint(i).cx < 170 ? ('left' as const) : ('right' as const),
            deadlineRemainingLabel:
              remaining !== null && remaining > 0 ? formatDeadlineRemaining(remaining, language) : null,
            positions: (byEa.map.get(preset.id) || []).map((p) => ({
              side: p.side,
              symbol: p.symbol,
              lot: p.lot,
              entryPrice: p.entryPrice,
              floatingText: formatMoney(Number(p.unrealizedPnl || 0), { signed: true }),
            })),
          };
        }),
      }),
      'orbit',
    );
  };

  const scanExpired = scanExplain !== null && nowMs > scanExplain.scan.validUntilMs;
  const startScanTalk = () => {
    if (!scanExplain || scanExpired) return;
    if (talking && talkKind === 'scan') return stopTalk();
    startTalk(
      buildScanTalkSegments({
        language,
        scan: { ...scanExplain.scan, symbol: scanExplain.symbol },
        presets: ACTIVE_SCALPING_PRESETS.map((preset, i) => ({
          id: preset.id,
          name: preset.name,
          pointSide: eaPoint(i).cx < 170 ? ('left' as const) : ('right' as const),
        })),
        formatWib: formatWibDateTime,
      }),
      'scan',
    );
  };

  const fmtPrice = (v: number) =>
    v.toLocaleString(id ? 'id-ID' : 'en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  const voiceLabel =
    voiceSource === 'mai01'
      ? id
        ? 'Suara Mira avocado_v2:MAI_01 · lipsync amplitudo audio asli'
        : 'Mira voice avocado_v2:MAI_01 · real-audio amplitude lipsync'
      : voiceSource === 'quota-exhausted-device'
        ? id
          ? 'Kuota penjelasan suara bulan ini habis — suara cadangan perangkat perempuan, Mira tetap bergerak dan teks tampil'
          : 'Monthly voice quota exhausted — female device fallback, Mira still moves and text is shown'
        : voiceSource === 'device-no-female-voice'
          ? id
            ? 'Suara perempuan perangkat tidak tersedia — Mira bergerak dan teks tampil tanpa suara laki-laki'
            : 'No female device voice — Mira moves and text is shown, no male voice'
          : voiceSource === 'device-fallback'
            ? id
              ? 'Suara cadangan perangkat perempuan (TTS Mira MAI_01 belum terhubung/gagal) · lipsync ritme bicara'
              : 'Female device fallback (Mira MAI_01 TTS not connected/failed) · speech-rhythm lipsync'
            : null;

  return (
    <section className="overflow-hidden rounded-2xl border border-amber-400/25 bg-[#070B14] text-slate-100 shadow-[0_0_40px_rgba(245,197,66,0.08)]">
      <style>{`
        @keyframes miraThreadPulse{0%,100%{opacity:.45}50%{opacity:1}}
        @keyframes miraCardPulse{0%,100%{box-shadow:0 0 8px rgba(245,197,66,.35)}50%{box-shadow:0 0 20px rgba(245,197,66,.75)}}
      `}</style>
      <div className="flex flex-wrap items-center justify-between gap-2 px-4 pt-3">
        <div>
          <h2 className="font-display text-sm font-bold tracking-wide text-amber-300">
            {id ? 'Dashboard Orbit Mira' : 'Mira Orbit Dashboard'}
          </h2>
          <p className="text-[11px] text-slate-400">
            {isReal ? (id ? 'AKUN REAL · uang asli' : 'REAL ACCOUNT · real money') : id ? 'AKUN DEMO' : 'DEMO ACCOUNT'}
            {' · '}
            {positions.length} {id ? 'posisi terbuka' : 'open positions'} · {activeEaIdSet.size}/13 {id ? 'EA aktif' : 'active EAs'}
            {quota && (
              <>
                {' · '}
                <span className={quota.exhausted ? 'font-semibold text-rose-300' : 'text-cyan-200'}>
                  {id ? 'Kuota suara Mira' : 'Mira voice quota'}
                  {quotaPlan ? ` ${quotaPlan}` : ''}: {quota.remaining}/{quota.quota}{' '}
                  {id ? 'penjelasan bulan ini' : 'explanations this month'}
                </span>
              </>
            )}
          </p>
        </div>
        <button
          type="button"
          onClick={startOrbitTalk}
          className="rounded-full border border-cyan-300/40 bg-cyan-400/10 px-3 py-1.5 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-400/20"
        >
          {talking && talkKind === 'orbit' ? (id ? '■ Berhenti' : '■ Stop') : id ? '▶ Mira bicara' : '▶ Mira speak'}
        </button>
      </div>

      {scanExplain && (
        <div className="px-4 pt-3">
          <button
            type="button"
            onClick={startScanTalk}
            disabled={scanExpired}
            className="w-full rounded-xl border border-cyan-300/50 bg-cyan-400/15 px-3 py-2.5 text-xs font-bold text-cyan-100 hover:bg-cyan-400/25 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {scanExpired
              ? id
                ? `Penjelasan Mira ${scanExplain.symbol} kedaluwarsa — Scan Pasar ulang dulu`
                : `Mira ${scanExplain.symbol} explanation expired — rescan first`
              : talking && talkKind === 'scan'
                ? id ? '■ Berhenti menjelaskan' : '■ Stop explaining'
                : id
                  ? `▶ Play penjelasan Mira — hasil Scan Pasar ${scanExplain.symbol} (${scanExplain.scan.regimeLabel})`
                  : `▶ Play Mira explanation — ${scanExplain.symbol} Market Scan (${scanExplain.scan.regimeLabel})`}
          </button>
        </div>
      )}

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
        <svg className="pointer-events-none absolute inset-0 h-full w-full" viewBox="0 0 340 340" aria-hidden="true">
          {ACTIVE_SCALPING_PRESETS.map((preset, i) => {
            const status = eaStatus(preset.id);
            if (status === 'off' || status === 'deadline-passed') return null;
            const { cx, cy } = eaPoint(i);
            const highlighted = highlightedEaId === preset.id;
            const open = status === 'open';
            return (
              <g key={preset.id}>
                <line
                  x1={170}
                  y1={168}
                  x2={cx}
                  y2={cy}
                  stroke={open ? '#f5c542' : '#22d3ee'}
                  strokeWidth={highlighted ? 3.5 : open ? 2.2 : 1.4}
                  strokeLinecap="round"
                  opacity={highlighted ? 1 : open ? 0.85 : 0.45}
                  style={open || highlighted ? { animation: 'miraThreadPulse 1.2s ease-in-out infinite' } : undefined}
                />
                <circle cx={cx} cy={cy} r={highlighted ? 5 : 3} fill={open ? '#f5c542' : '#22d3ee'} opacity={highlighted ? 1 : 0.7} />
              </g>
            );
          })}
        </svg>

        <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2">
          <div className="absolute left-1/2 top-1/2 h-24 w-24 -translate-x-1/2 -translate-y-1/2 rounded-full bg-cyan-400/10" />
          <div className="mx-auto flex items-center justify-center">
            <MiraSpeaking
              speechText={currentSegment?.text}
              speakSignal={speakSignal}
              stopSignal={stopSignal}
              lookAngleDeg={lookAngle}
              gesture={currentSegment?.gesture || 'idle'}
              language={language}
              explanationId={explanationId || undefined}
              getIdToken={getIdToken}
              onSpeakingChange={onSpeakingChange}
              onVoiceSourceChange={onVoiceSourceChange}
              onQuotaChange={onQuotaChange}
              sizePx={92}
              variant="circle"
            />
          </div>
          <div className="mt-0.5 text-center text-[10px] font-bold tracking-widest text-cyan-200">
            MIRA · {speaking ? (id ? 'BICARA' : 'SPEAKING') : id ? 'SIAP DITANYA' : 'ASK ME'}
          </div>
        </div>

        {ACTIVE_SCALPING_PRESETS.map((preset, i) => {
          const { cx, cy } = eaPoint(i);
          const pos = byEa.map.get(preset.id) || [];
          const eaBot = botByEa.get(preset.id);
          const status = eaStatus(preset.id);
          const deadlineRemaining = eaBot ? botDeadlineRemainingMs(eaBot.config, nowMs) : null;
          const floating = pos.reduce((s, p) => s + Number(p.unrealizedPnl || 0), 0);
          const side = pos[0]?.side;
          const highlighted = highlightedEaId === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              onClick={() => setSelected(selected === preset.id ? null : preset.id)}
              className={`absolute w-[68px] rounded-lg border px-1 py-1 text-center backdrop-blur-sm transition-all duration-300 ${
                status === 'deadline-passed'
                  ? 'border-rose-500/60 bg-rose-950/70 opacity-60'
                  : status === 'open'
                    ? 'border-amber-300 bg-amber-400/20'
                    : status === 'active'
                      ? 'border-cyan-300/60 bg-cyan-950/60 opacity-95'
                      : 'border-slate-600/50 bg-slate-900/70 opacity-45 grayscale'
              } ${highlighted ? 'z-20 ring-2 ring-white' : 'z-10'} ${selected === preset.id ? 'ring-2 ring-cyan-300' : ''}`}
              style={{
                left: cx,
                top: cy,
                transform: `translate(-50%,-50%) scale(${highlighted ? 1.18 : 1})`,
                animation: status === 'open' ? 'miraCardPulse 1.6s ease-in-out infinite' : undefined,
              }}
              title={`${preset.name} · ${eaCategoryLabel(preset.id, language)}`}
            >
              <span className={`block truncate text-[9px] font-bold leading-tight ${status === 'open' ? 'text-amber-100' : status === 'active' ? 'text-cyan-100' : 'text-slate-300'}`}>
                {SHORT[preset.id] || preset.name.replace(/^Mira /, '')}
              </span>
              {status === 'deadline-passed' ? (
                <span className="block text-[8px] font-semibold text-rose-300">
                  {id ? '⏰ Lewat deadline' : '⏰ Past deadline'}
                </span>
              ) : status === 'open' ? (
                <span className={`block text-[9px] font-semibold tabular-nums ${floating >= 0 ? 'text-emerald-300' : 'text-rose-300'}`}>
                  {side} {formatMoney(floating, { signed: true })}
                </span>
              ) : status === 'active' ? (
                <span className="block text-[8px] font-semibold text-cyan-200">
                  {deadlineRemaining !== null && deadlineRemaining > 0
                    ? `⏰ ${formatDeadlineRemaining(deadlineRemaining, language)}`
                    : id ? 'Aktif · menunggu' : 'Active · waiting'}
                </span>
              ) : (
                <span className="block text-[8px] text-slate-500">Off</span>
              )}
            </button>
          );
        })}
      </div>

      <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 px-4 text-[10px] text-slate-400">
        <span><span className="mr-1 inline-block h-0.5 w-4 align-middle bg-cyan-400" />{id ? 'EA aktif' : 'Active EA'}</span>
        <span><span className="mr-1 inline-block h-0.5 w-4 align-middle bg-amber-400" />{id ? 'Posisi terbuka' : 'Open position'}</span>
        <span className="opacity-60">{id ? 'Redup tanpa benang = off' : 'Dim, no thread = off'}</span>
      </div>

      {currentSegment && (
        <div className="mx-4 mt-3 rounded-xl border border-cyan-300/30 bg-cyan-400/[0.06] px-3 py-2">
          <div className="flex items-center justify-between gap-2 text-[10px] font-semibold text-cyan-200">
            <span>
              {talkKind === 'scan' ? (id ? 'Penjelasan Mira' : 'Mira explanation') : id ? 'Mira bicara' : 'Mira speaking'} · {talkIndex + 1}/{talkSegments.length}
            </span>
            <button type="button" onClick={stopTalk} className="rounded-full border border-slate-500/60 px-2 py-0.5 text-slate-200 hover:bg-white/10">
              {id ? '■ Berhenti' : '■ Stop'}
            </button>
          </div>
          <p className="mt-1 text-[12px] leading-relaxed text-slate-100">{currentSegment.text}</p>
          {voiceLabel && <p className="mt-1 text-[10px] text-slate-400">{voiceLabel}</p>}
          {voiceSource === 'quota-exhausted-device' && onOpenPlans && (
            <button
              type="button"
              onClick={onOpenPlans}
              className="mt-2 w-full rounded-lg bg-amber-500 px-3 py-2 text-[11px] font-bold text-black hover:bg-amber-400"
            >
              {id ? 'Upgrade paket untuk kuota suara Mira lebih besar' : 'Upgrade your plan for a larger Mira voice quota'}
            </button>
          )}
        </div>
      )}
      {!currentSegment && voiceLabel && (
        <p className="px-4 pt-2 text-center text-[10px] text-slate-500">{voiceLabel}</p>
      )}

      {selected && (() => {
        const preset = ACTIVE_SCALPING_PRESETS.find((p) => p.id === selected);
        if (!preset) return null;
        const pos = byEa.map.get(preset.id) || [];
        return (
          <div className="mx-4 mb-3 mt-3 rounded-xl border border-cyan-300/30 bg-cyan-400/[0.06] px-3 py-2 text-[11px] leading-relaxed">
            <strong className="text-cyan-100">{preset.name}</strong>
            {' · '}{eaCategoryLabel(preset.id, language)}
            {(() => {
              const eaBot = botByEa.get(preset.id);
              if (!eaBot?.config.activeUntilMs) return null;
              const passed = botDeadlinePassed(eaBot.config, nowMs);
              return (
                <div className={passed ? 'font-semibold text-rose-300' : 'text-amber-200'}>
                  ⏰ {id ? 'Aktif sampai' : 'Active until'} {formatWibDateTime(eaBot.config.activeUntilMs)}
                  {passed
                    ? id ? ' — sudah lewat, tidak entry baru. Posisi terbuka tidak ditutup paksa kecuali pilihan tutup saat deadline aktif.' : ' — passed, no new entries.'
                    : ` (${formatDeadlineRemaining(botDeadlineRemainingMs(eaBot.config, nowMs) || 0, language)})`}
                </div>
              );
            })()}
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
        <div className="mx-4 mb-3 mt-3 rounded-xl border border-slate-600/60 bg-white/[0.03] px-3 py-2 text-[11px] text-slate-300">
          <strong>{id ? 'Posisi lain (tidak terpetakan ke EA):' : 'Other positions (not mapped to an EA):'}</strong>
          {byEa.unmapped.map((p) => (
            <div key={p.id} className="tabular-nums">
              {p.side} {p.symbol} {p.lot} @ {fmtPrice(p.entryPrice)} · floating{' '}
              {formatMoney(Number(p.unrealizedPnl || 0), { signed: true })}
            </div>
          ))}
        </div>
      )}

      <div className="px-4 pb-4">
        <p className="mt-2 text-center text-[10px] leading-relaxed text-slate-500">
          {id
            ? 'Gerak Mira adalah template transform CSS pada cutout (bukan rigging). Kuota suara: Basic 20 · Advanced 200 · Pro 1.000 penjelasan/bulan; penjelasan dari cache tidak memotong kuota.'
            : 'Mira movement is a CSS transform template on the cutout (not rigging). Voice quota: Basic 20 · Advanced 200 · Pro 1,000 explanations/month; cached explanations do not consume quota.'}
        </p>
        <button
          type="button"
          onClick={onOpenEaCatalog}
          className="mt-2 w-full rounded-xl border border-amber-300/40 bg-amber-400/10 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-400/20"
        >
          {id ? 'Buka Katalog EA' : 'Open EA Catalog'}
        </button>
      </div>
    </section>
  );
};
