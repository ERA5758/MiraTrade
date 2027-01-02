import React, { useCallback, useEffect, useState } from 'react';
import { getDisplayLocale } from '../i18n/language';
import { AlertCircle, CheckCircle2, Link2, OctagonX, RefreshCw } from 'lucide-react';
import { auth } from '../firebase';
import { ADMIN_EMAIL, type Language } from '../types/trading';
import { HelpTip } from './HelpTip';

interface ChannelSettings {
  enabled: boolean;
  mode: 'approval' | 'auto';
  channelId: string;
  channelName: string;
  emergencyStop: boolean;
  gapSeconds: number;
  outcomeDelayHours: number;
}

interface ChannelPost {
  id: string;
  kind: 'initial' | 'outcome';
  parentPostId?: string;
  status: string;
  direction: 'up' | 'down';
  symbol: string;
  timeframe: string;
  scanPrice: number;
  support: number | null;
  resistance: number | null;
  scanAtMs: number;
  scheduledAtMs: number;
  sentAtMs?: number;
  attempts: number;
  error?: string;
  caption: string;
  outcome?: { label: string; currentPrice: number; checkedAtMs: number };
}

interface ChannelInfo {
  id: string;
  name: string;
  role: string | null;
  canPost: boolean | null;
}

interface ChannelLastScan {
  atMs: number;
  symbol: string;
  timeframe: string;
  strategyName: string;
  scannerStatus: string;
  source: 'demo_internal' | 'exness_demo' | 'exness_bridge';
  outcome: 'queued' | 'pending_approval' | 'skipped' | 'duplicate';
  reason?: string;
}

interface ChannelState {
  settings: ChannelSettings;
  adminDemoIdentified: boolean;
  gatewayConfigured: boolean;
  gatewayMissingEnv?: string[];
  gatewayError: string;
  channels: ChannelInfo[];
  lastScan?: ChannelLastScan | null;
  posts: ChannelPost[];
  resolvedChannel?: ChannelInfo;
}

/** Label pilihan saluran: hanya canPost terkonfirmasi yang bisa dipilih. */
function channelOptionLabel(c: ChannelInfo): string {
  if (c.canPost === true) return c.role ? `${c.name} (peran ${c.role})` : c.name;
  return c.role
    ? `${c.name} — tidak bisa posting (peran ${c.role})`
    : `${c.name} — tidak bisa posting (peran belum diketahui)`;
}

const STATUS_LABEL: Record<string, string> = {
  pending_approval: 'Menunggu persetujuan',
  queued: 'Antre kirim',
  scheduled: 'Menunggu jadwal hasil',
  sending: 'Sedang dikirim',
  sent: 'Terkirim',
  failed: 'Gagal',
  rejected: 'Ditolak admin',
  skipped: 'Dilewati',
};

/**
 * Panel admin AI Scanner -> saluran WhatsApp. Hanya admin: sakelar
 * nyala/mati, mode setujui dulu vs otomatis, saluran tujuan dari API
 * gateway, antrean persetujuan, riwayat terkirim/gagal + sebab, dan
 * sakelar darurat. Sumber scan hanya akun demo admin; kuota pelanggan
 * tidak dipotong.
 */
export const AdminScannerChannelView: React.FC<{
  language: Language;
  onNotify?: (msg: string) => void;
}> = ({ language, onNotify }) => {
  const isId = language === 'id';
  const [data, setData] = useState<ChannelState | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState('');
  const [draft, setDraft] = useState<ChannelSettings | null>(null);
  const [invite, setInvite] = useState('');

  const isAdmin = Boolean(
    auth.currentUser?.emailVerified &&
      auth.currentUser.email?.trim().toLowerCase() === ADMIN_EMAIL
  );

  const call = useCallback(async (path: string, body?: unknown) => {
    const idToken = auth.currentUser ? await auth.currentUser.getIdToken() : '';
    const res = await fetch(path, {
      method: body === undefined ? 'GET' : 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`,
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const json = (await res.json().catch(() => null)) as Record<string, unknown> | null;
    return { ok: res.ok, json };
  }, []);

  const apply = useCallback((json: Record<string, unknown> | null) => {
    if (!json) return;
    const state = json as unknown as ChannelState;
    setData(state);
    setDraft(state.settings);
    setError('');
  }, []);

  const reload = useCallback(async () => {
    const { ok, json } = await call('/api/admin/scanner-channel');
    if (ok) apply(json);
    else setError(String(json?.error || 'Gagal membaca panel saluran scanner.'));
  }, [call, apply]);

  useEffect(() => {
    if (isAdmin) void reload();
  }, [isAdmin, reload]);

  if (!isAdmin) return null;

  const act = async (key: string, path: string, body: unknown, okMsg: string) => {
    setBusy(key);
    const { ok, json } = await call(path, body);
    setBusy('');
    if (ok) {
      apply(json);
      onNotify?.(okMsg);
    } else {
      onNotify?.(String(json?.error || 'Aksi gagal.'));
    }
  };

  // Daftar saluran gateway dibangun dari discovery pasif, jadi awalnya
  // bisa kosong: tempel tautan invite sekali, saluran terdaftar +
  // perannya diketahui, dan hasilnya langsung terpilih di draf.
  const resolveInvite = async () => {
    const value = invite.trim();
    if (!value) return;
    setBusy('resolve');
    const { ok, json } = await call('/api/admin/scanner-channel/channels/resolve', {
      invite: value,
    });
    setBusy('');
    if (!ok || !json) {
      onNotify?.(String(json?.error || 'Saluran tidak bisa dihubungkan dari tautan itu.'));
      return;
    }
    apply(json);
    const resolved = (json as unknown as ChannelState).resolvedChannel;
    setInvite('');
    if (resolved && resolved.canPost === true) {
      setDraft((prev) =>
        prev ? { ...prev, channelId: resolved.id, channelName: resolved.name } : prev
      );
      onNotify?.(
        `Saluran "${resolved.name}" terhubung dan terpilih. Simpan pengaturan untuk memakainya.`
      );
    } else if (resolved) {
      onNotify?.(
        `Saluran "${resolved.name}" terhubung tetapi tidak bisa posting${resolved.role ? ` (peran ${resolved.role})` : ' (peran belum diketahui)'}; jadikan nomor admin saluran itu admin/pemilik dulu.`
      );
    }
  };

  const pending = (data?.posts || []).filter((p) => p.status === 'pending_approval');
  const history = (data?.posts || []).filter((p) => p.status !== 'pending_approval');
  const fmtTime = (ms?: number) =>
    ms
      ? new Date(ms).toLocaleString(getDisplayLocale(), {
          timeZone: 'Asia/Jakarta',
          day: '2-digit',
          month: 'short',
          hour: '2-digit',
          minute: '2-digit',
        }) + ' WIB'
      : '-';

  const renderPost = (post: ChannelPost, withActions: boolean) => (
    <div
      key={post.id}
      className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs"
    >
      <div className="flex flex-wrap items-center gap-2">
        <span className={post.direction === 'up' ? 'text-emerald-500 font-bold' : 'text-rose-500 font-bold'}>
          {post.direction === 'up' ? '📈 NAIK' : '📉 TURUN'}
        </span>
        <span className="font-semibold">
          {post.symbol} {post.timeframe}
        </span>
        <span>{post.kind === 'outcome' ? 'Posting hasil' : 'Posting awal'}</span>
        <span className="ml-auto font-semibold">{STATUS_LABEL[post.status] || post.status}</span>
      </div>
      <p className="text-slate-500 dark:text-slate-400">
        Scan {fmtTime(post.scanAtMs)} · harga {post.scanPrice} · support {post.support ?? '-'} ·
        resistance {post.resistance ?? '-'}
        {post.sentAtMs ? ` · terkirim ${fmtTime(post.sentAtMs)}` : ''}
        {post.status === 'scheduled' ? ` · hasil dijadwalkan ${fmtTime(post.scheduledAtMs)}` : ''}
      </p>
      {post.outcome && <p>{post.outcome.label}</p>}
      {post.error && (
        <p className="text-rose-600 dark:text-rose-300 flex items-start gap-1.5">
          <AlertCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" /> {post.error}
        </p>
      )}
      {post.caption && (
        <details>
          <summary className="cursor-pointer text-slate-500">Lihat caption</summary>
          <pre className="whitespace-pre-wrap mt-2 text-[11px] leading-relaxed">{post.caption}</pre>
        </details>
      )}
      {withActions && (
        <div className="flex gap-2">
          <button
            type="button"
            disabled={busy === post.id}
            onClick={() =>
              void act(
                post.id,
                `/api/admin/scanner-channel/posts/${encodeURIComponent(post.id)}/approve`,
                {},
                'Posting disetujui dan masuk antrean kirim.'
              )
            }
            className="min-h-[40px] px-3 py-2 rounded-lg bg-emerald-600 text-white font-semibold cursor-pointer disabled:opacity-50"
          >
            Setujui &amp; antrekan
          </button>
          <button
            type="button"
            disabled={busy === post.id}
            onClick={() =>
              void act(
                post.id,
                `/api/admin/scanner-channel/posts/${encodeURIComponent(post.id)}/reject`,
                {},
                'Posting ditolak, tidak dikirim.'
              )
            }
            className="min-h-[40px] px-3 py-2 rounded-lg border border-rose-300 text-rose-600 font-semibold cursor-pointer disabled:opacity-50"
          >
            Tolak
          </button>
        </div>
      )}
    </div>
  );

  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#111827] p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display font-bold text-base text-slate-900 dark:text-white inline-flex items-center gap-1">
          {isId ? 'Admin AI Scanner → Saluran WhatsApp' : 'AI Scanner → WhatsApp Channel Admin'}
          <HelpTip
            topic={{
              title: 'AI Scanner ke saluran WhatsApp',
              points: [
                'Hasil scan dari akun demo admin diposting ke saluran WhatsApp sebagai edukasi: arah bacaan NAIK/TURUN (bukan ajakan buy/sell), harga scan, support, dan resistance.',
                'Beberapa jam kemudian posting hasil menyusul: menyentuh resistance, bertahan di support, atau menembusnya. Hasil jelek tetap diposting.',
                'Jumlah scanner tidak dibatasi; antrean hanya diberi jeda detik antar kiriman.',
                'Kuota WhatsApp pelanggan tidak dipotong jalur ini.',
                'Mode setujui dulu berarti tidak ada yang terkirim sebelum disetujui di panel ini. Sakelar darurat menghentikan semua pengiriman tanpa menghapus antrean.',
                'Daftar saluran awalnya bisa kosong: tempel tautan invite saluran (https://whatsapp.com/channel/...) lalu tekan Hubungkan saluran. Hanya saluran yang peran admin/pemiliknya terkonfirmasi yang bisa dipilih; yang lain tampil berlabel tidak bisa posting.',
              ],
            }}
          />
        </h2>
        <button
          type="button"
          onClick={() => void reload()}
          className="min-h-[40px] px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs inline-flex items-center gap-2 cursor-pointer"
        >
          <RefreshCw className="w-3.5 h-3.5" /> {isId ? 'Muat ulang' : 'Reload'}
        </button>
      </div>

      {error && (
        <p className="text-xs text-rose-600 dark:text-rose-300 flex items-center gap-2">
          <AlertCircle className="w-4 h-4" /> {error}
        </p>
      )}

      {data && draft && (
        <>
          <div className="text-xs space-y-1.5 text-slate-600 dark:text-slate-300">
            <p className="flex items-center gap-2">
              {data.gatewayConfigured ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
              ) : (
                <AlertCircle className="w-4 h-4 text-amber-500" />
              )}
              {data.gatewayConfigured
                ? 'Gateway WhatsApp admin terhubung.'
                : 'Gateway WhatsApp admin belum terhubung — posting tidak akan terkirim sampai env di bawah dipasang di server.'}
            </p>
            {!data.gatewayConfigured && (
              <ol className="list-decimal ml-5 space-y-1 text-amber-700 dark:text-amber-200">
                <li>
                  Pasang env di server MiraTrade (Railway):{' '}
                  <code>MIRATRADE_CHANNEL_GATEWAY_URL</code> (alamat gateway WhatsApp admin),{' '}
                  <code>MIRATRADE_CHANNEL_GATEWAY_SECRET</code> (secret saluran gateway), dan{' '}
                  <code>MIRATRADE_CHANNEL_DEVICE_ID</code> (secret device admin dari panel
                  gateway).
                  {(data.gatewayMissingEnv || []).length > 0 &&
                    ` Yang belum terpasang: ${(data.gatewayMissingEnv || []).join(', ')}.`}
                </li>
                <li>Deploy ulang server MiraTrade supaya env terbaca.</li>
                <li>
                  Muat ulang panel ini, tempel tautan invite saluran, pilih salurannya,
                  nyalakan sakelar dengan mode setujui dulu, lalu setujui posting pertama.
                </li>
              </ol>
            )}
            {data.gatewayConfigured && data.gatewayError && (
              <p className="text-amber-600 dark:text-amber-300">{data.gatewayError}</p>
            )}
            <p>
              {data.adminDemoIdentified
                ? 'Akun demo admin teridentifikasi sebagai sumber scan.'
                : 'Akun demo admin belum teridentifikasi; membuka panel ini sekali sudah mengidentifikasinya.'}
            </p>
            <p>
              {data.lastScan
                ? `Scan terakhir terdeteksi: ${data.lastScan.symbol} ${data.lastScan.timeframe} · ${data.lastScan.strategyName} · ${fmtTime(data.lastScan.atMs)} · sumber ${
                    data.lastScan.source === 'exness_demo'
                      ? 'akun demo Exness admin'
                      : data.lastScan.source === 'demo_internal'
                        ? 'demo internal admin'
                        : 'jalur broker admin'
                  } · hasil ${
                    data.lastScan.outcome === 'queued'
                      ? 'antre kirim ke saluran'
                      : data.lastScan.outcome === 'pending_approval'
                        ? 'menunggu persetujuan di panel'
                        : data.lastScan.outcome === 'duplicate'
                          ? 'sudah tercatat (tidak dobel)'
                          : 'dilewati'
                  }${data.lastScan.reason ? ` — ${data.lastScan.reason}` : ''}`
                : 'Belum ada scan admin yang terdeteksi server sejak panel ini dipasang. Scan dibuat saat EA scalping akun demo admin mendapat sinyal (sebelum entry), bukan berkala.'}
            </p>
            {draft.emergencyStop && (
              <p className="text-rose-600 dark:text-rose-300 font-semibold">
                Sakelar darurat AKTIF: semua pengiriman berhenti, antrean tetap utuh.
              </p>
            )}
          </div>

          <div className="grid gap-3 sm:grid-cols-2 text-xs">
            <label className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 dark:border-slate-800 p-3">
              <span className="font-semibold">Posting saluran nyala</span>
              <input
                type="checkbox"
                checked={draft.enabled}
                onChange={(e) => setDraft({ ...draft, enabled: e.target.checked })}
                className="h-5 w-5 accent-emerald-600"
              />
            </label>
            <label className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <span className="font-semibold block">Mode posting</span>
              <select
                value={draft.mode}
                onChange={(e) => setDraft({ ...draft, mode: e.target.value as ChannelSettings['mode'] })}
                className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2"
              >
                <option value="approval">Setujui dulu di panel</option>
                <option value="auto">Otomatis</option>
              </select>
            </label>
            <label className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
              <span className="font-semibold block">Saluran tujuan</span>
              <select
                value={draft.channelId}
                onChange={(e) => {
                  const found = data.channels.find((c) => c.id === e.target.value);
                  setDraft({ ...draft, channelId: e.target.value, channelName: found?.name || '' });
                }}
                className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2"
              >
                <option value="">
                  {data.channels.length
                    ? '— pilih saluran —'
                    : 'Belum ada saluran — hubungkan lewat tautan invite di bawah'}
                </option>
                {data.channels.map((c) => (
                  <option key={c.id} value={c.id} disabled={c.canPost !== true}>
                    {channelOptionLabel(c)}
                  </option>
                ))}
                {draft.channelId && !data.channels.some((c) => c.id === draft.channelId) && (
                  <option value={draft.channelId}>{draft.channelName || draft.channelId} (tersimpan)</option>
                )}
              </select>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                <span className="font-semibold block">Jeda antar kiriman (detik)</span>
                <input
                  type="number"
                  min={0}
                  max={3600}
                  value={draft.gapSeconds}
                  onChange={(e) => setDraft({ ...draft, gapSeconds: Number(e.target.value) })}
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2"
                />
              </label>
              <label className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-1">
                <span className="font-semibold block">Posting hasil setelah (jam)</span>
                <input
                  type="number"
                  min={0.25}
                  max={72}
                  step={0.25}
                  value={draft.outcomeDelayHours}
                  onChange={(e) => setDraft({ ...draft, outcomeDelayHours: Number(e.target.value) })}
                  className="w-full min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2"
                />
              </label>
            </div>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-800 p-3 space-y-2 text-xs">
            <span className="font-semibold block">Hubungkan saluran dari tautan invite</span>
            <p className="text-slate-500 dark:text-slate-400">
              Daftar saluran awalnya bisa kosong. Tempel tautan invite saluran WhatsApp
              (https://whatsapp.com/channel/...) sekali; saluran terdaftar dan langsung bisa
              dipilih bila nomor admin adalah admin/pemiliknya.
            </p>
            <div className="flex flex-wrap gap-2">
              <input
                type="url"
                value={invite}
                onChange={(e) => setInvite(e.target.value)}
                placeholder="https://whatsapp.com/channel/..."
                disabled={!data.gatewayConfigured || busy === 'resolve'}
                className="flex-1 min-w-[220px] min-h-[40px] rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2 disabled:opacity-50"
              />
              <button
                type="button"
                disabled={!data.gatewayConfigured || !invite.trim() || busy === 'resolve'}
                onClick={() => void resolveInvite()}
                className="min-h-[40px] px-4 py-2 rounded-lg bg-emerald-600 text-white font-semibold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Link2 className="w-4 h-4" />
                {busy === 'resolve' ? 'Menghubungkan…' : 'Hubungkan saluran'}
              </button>
            </div>
            {!data.gatewayConfigured && (
              <p className="text-amber-600 dark:text-amber-300">
                Kolom ini aktif sesudah env gateway WhatsApp admin terpasang (langkah di atas).
              </p>
            )}
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={busy === 'settings'}
              onClick={() =>
                void act('settings', '/api/admin/scanner-channel/settings', draft, 'Pengaturan saluran tersimpan.')
              }
              className="min-h-[40px] px-4 py-2 rounded-lg bg-amber-500 text-black text-xs font-bold cursor-pointer disabled:opacity-50"
            >
              Simpan pengaturan
            </button>
            <button
              type="button"
              disabled={busy === 'emergency'}
              onClick={() =>
                void act(
                  'emergency',
                  '/api/admin/scanner-channel/emergency-stop',
                  { on: !draft.emergencyStop },
                  draft.emergencyStop
                    ? 'Sakelar darurat dimatikan, pengiriman bisa jalan lagi.'
                    : 'Sakelar darurat AKTIF: semua pengiriman berhenti.'
                )
              }
              className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-bold inline-flex items-center gap-2 cursor-pointer disabled:opacity-50 ${
                draft.emergencyStop
                  ? 'border border-emerald-400 text-emerald-600'
                  : 'bg-rose-600 text-white'
              }`}
            >
              <OctagonX className="w-4 h-4" />
              {draft.emergencyStop ? 'Matikan sakelar darurat' : 'Sakelar darurat: hentikan semua'}
            </button>
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-bold">Antrean persetujuan ({pending.length})</h3>
            {pending.length === 0 ? (
              <p className="text-xs text-slate-500">Tidak ada posting menunggu persetujuan.</p>
            ) : (
              pending.map((p) => renderPost(p, true))
            )}
          </div>

          <div className="space-y-2">
            <h3 className="text-sm font-bold">Riwayat &amp; antrean ({history.length})</h3>
            {history.length === 0 ? (
              <p className="text-xs text-slate-500">
                Belum ada scan akun demo admin yang tercatat untuk saluran.
              </p>
            ) : (
              history.slice(0, 30).map((p) => renderPost(p, false))
            )}
          </div>
        </>
      )}
    </div>
  );
};
