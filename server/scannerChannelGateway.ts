// Adapter gateway WhatsApp admin untuk panel admin AI Scanner.
//
// Kontrak ASLI gateway saluran yang sudah live (komponen terpisah di
// luar MiraTrade; nama internalnya tidak ditampilkan ke panel — di
// panel disebut "gateway WhatsApp admin"). Dokumentasi:
// docs/scanner-channel-gateway.md
//
//   Auth: header x-channel-secret (Bearer juga diterima gateway)
//         berisi MIRATRADE_CHANNEL_GATEWAY_SECRET, dan tiap panggilan
//         membawa device_id = MIRATRADE_CHANNEL_DEVICE_ID (secret
//         device admin di gateway; device lain ditolak 403).
//
//   GET  {base}/internal/channels?device_id=...
//        -> 200 { status:'success', device, channels:[
//             { id:'<id>@newsletter', name, role, can_post, ... } ] }
//        Daftar dibangun gateway dari discovery pasif + resolve
//        invite (Baileys tidak punya daftar saluran), jadi awalnya
//        bisa kosong sampai tautan invite di-resolve sekali.
//
//   POST {base}/internal/channels/resolve
//        { device_id, invite|invite_url|channel_id }
//        -> 200 { status:'success', device, channel:{...} }
//
//   POST {base}/internal/channels/post
//        { device_id, channel_id, caption, image_base64 (maks ~4MB),
//          dedup_key (wajib), retry? }
//        -> 200 { status:'success',
//                 post:{ status:'sent', duplicate, message_id } }
//        -> 502/503 { status:'error', reason,
//                     post:{ status:'failed', error } }
//        Idempoten per dedup_key persisten di gateway; kunci yang
//        sudah gagal hanya dikirim ulang bila retry:true eksplisit.
//        Peran bukan OWNER/ADMIN ditolak 403 sebelum kirim.
//
// Aturan adapter:
// - Satu panggilan = SATU pesan gambar + caption (tidak terpisah).
// - dedup_key = idempotencyKey MiraTrade (satu scan = satu posting;
//   posting hasil memakai kunci ...:outcome) supaya restart/retry
//   tidak menghasilkan posting dobel.
// - retry:true HANYA pada percobaan ulang MiraTrade sesudah gagal
//   sementara (percobaan pertama tidak pernah membawa retry).
// - Hanya saluran can_post === true yang boleh dipilih di panel;
//   can_post false/null tampil berlabel tidak bisa posting.
// - Kuota WhatsApp pelanggan TIDAK dipotong jalur ini: ini saluran
//   publik milik admin, bukan grup pelanggan MiraHub.
// - Env belum lengkap = keadaan jujur "belum terhubung" + nama env
//   yang kurang (tanpa nilai secret), bukan kiriman ke tujuan lain.

export interface ChannelInfo {
  id: string;
  name: string;
  kind: string;
  /** OWNER|ADMIN|SUBSCRIBER|GUEST|null (belum diketahui gateway). */
  role: string | null;
  /** true hanya bila gateway memastikan device admin bisa posting. */
  canPost: boolean | null;
}

export interface ChannelListResult {
  configured: boolean;
  channels: ChannelInfo[];
  /** Nama env yang belum dipasang (tanpa nilai). Kosong = lengkap. */
  missingEnv: string[];
  error?: string;
}

export interface ChannelResolveResult {
  ok: boolean;
  configured: boolean;
  channel?: ChannelInfo;
  missingEnv: string[];
  error?: string;
  retryable: boolean;
}

export interface ChannelSendResult {
  ok: boolean;
  status: string;
  messageId?: string;
  duplicate?: boolean;
  error?: string;
  retryable: boolean;
}

export interface ChannelGatewayClient {
  readonly configured: boolean;
  readonly missingEnv: string[];
  listChannels(): Promise<ChannelListResult>;
  resolveChannel(invite: string): Promise<ChannelResolveResult>;
  sendChannelImage(input: {
    channelId: string;
    imageDataUrl: string;
    caption: string;
    idempotencyKey: string;
    /** true hanya pada retry MiraTrade sesudah gagal sementara. */
    retry?: boolean;
  }): Promise<ChannelSendResult>;
}

type FetchFn = (url: string, init?: Record<string, unknown>) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

export const CHANNEL_GATEWAY_ENV = [
  'MIRATRADE_CHANNEL_GATEWAY_URL',
  'MIRATRADE_CHANNEL_GATEWAY_SECRET',
  'MIRATRADE_CHANNEL_DEVICE_ID',
] as const;

/** Pesan jujur keadaan belum terhubung (nama env saja, tanpa nilai). */
export function channelGatewaySetupError(missingEnv: string[]): string {
  return (
    'Gateway WhatsApp admin belum terhubung: env ' +
    missingEnv.join(', ') +
    ' belum dipasang di server MiraTrade. Posting menunggu, tidak dikirim ke mana pun.'
  );
}

export function parseChannelInfo(raw: unknown): ChannelInfo | null {
  if (!raw || typeof raw !== 'object') return null;
  const c = raw as Record<string, unknown>;
  const id = String(c.id || '').trim().slice(0, 200);
  if (!id) return null;
  const roleRaw = c.role === null || c.role === undefined ? '' : String(c.role).trim().toUpperCase();
  return {
    id,
    name: String(c.name || '').trim().slice(0, 200) || id,
    kind: 'whatsapp_channel',
    role: roleRaw ? roleRaw.slice(0, 40) : null,
    canPost:
      typeof c.can_post === 'boolean'
        ? c.can_post
        : typeof c.canPost === 'boolean'
          ? c.canPost
          : null,
  };
}

export function parseChannelList(raw: unknown): ChannelInfo[] {
  const list =
    raw && typeof raw === 'object' && Array.isArray((raw as { channels?: unknown }).channels)
      ? ((raw as { channels: unknown[] }).channels as unknown[])
      : Array.isArray(raw)
        ? raw
        : [];
  const out: ChannelInfo[] = [];
  const seen = new Set<string>();
  for (const item of list) {
    const info = parseChannelInfo(item);
    if (!info || seen.has(info.id)) continue;
    seen.add(info.id);
    out.push(info);
  }
  return out;
}

function bodyRecord(raw: unknown): Record<string, unknown> {
  return raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
}

function gatewayReason(body: Record<string, unknown>): string {
  const post = bodyRecord(body.post);
  return String(body.reason || post.error || body.error || '').trim().slice(0, 300);
}

/** 401/403/400/404 permanen; 429/502/503 (dan 5xx lain) sementara. */
export function isRetryableGatewayStatus(httpStatus: number): boolean {
  return httpStatus === 429 || httpStatus >= 500;
}

export function parseChannelSendResult(
  httpOk: boolean,
  httpStatus: number,
  raw: unknown
): ChannelSendResult {
  const body = bodyRecord(raw);
  const post = bodyRecord(body.post);
  const postStatus = String(post.status || '').trim().toLowerCase();
  if (httpOk && body.status !== 'error' && postStatus === 'sent') {
    return {
      ok: true,
      status: 'sent',
      ...(post.message_id ? { messageId: String(post.message_id).slice(0, 200) } : {}),
      ...(post.duplicate === true ? { duplicate: true } : {}),
      retryable: false,
    };
  }
  if (httpOk && postStatus === 'queued') {
    // Kiriman yang sama masih di antrean gateway (jeda antar posting).
    // Coba lagi nanti dengan dedup_key sama: gateway mengembalikan
    // hasil akhirnya, tidak mengirim dobel.
    return {
      ok: false,
      status: 'gateway_queued',
      error: 'Posting masih di antrean gateway WhatsApp admin; status akhir dicek lagi otomatis.',
      retryable: true,
    };
  }
  if (httpOk && postStatus === 'failed') {
    // Duplikat kunci yang sebelumnya gagal dan panggilan ini tanpa
    // retry:true. Percobaan MiraTrade berikutnya membawa retry:true
    // eksplisit, jadi kegagalan ini masih boleh dicoba ulang terbatas.
    return {
      ok: false,
      status: 'failed',
      error:
        gatewayReason(body) ||
        'Posting sebelumnya tercatat gagal di gateway WhatsApp admin.',
      retryable: true,
    };
  }
  return {
    ok: false,
    status: String(body.code || postStatus || `http_${httpStatus}`).slice(0, 80),
    error:
      gatewayReason(body) ||
      `Gateway WhatsApp admin menjawab HTTP ${httpStatus} saat mengirim posting.`,
    retryable: isRetryableGatewayStatus(httpStatus),
  };
}

export function createChannelGatewayClient(options?: {
  baseUrl?: string;
  secret?: string;
  deviceId?: string;
  fetchFn?: FetchFn;
  timeoutMs?: number;
}): ChannelGatewayClient {
  const baseUrl = String(options?.baseUrl ?? process.env.MIRATRADE_CHANNEL_GATEWAY_URL ?? '')
    .trim()
    .replace(/\/+$/, '');
  const secret = String(
    options?.secret ?? process.env.MIRATRADE_CHANNEL_GATEWAY_SECRET ?? ''
  ).trim();
  const deviceId = String(
    options?.deviceId ?? process.env.MIRATRADE_CHANNEL_DEVICE_ID ?? ''
  ).trim();
  const missingEnv: string[] = [];
  if (!baseUrl) missingEnv.push('MIRATRADE_CHANNEL_GATEWAY_URL');
  if (!secret) missingEnv.push('MIRATRADE_CHANNEL_GATEWAY_SECRET');
  if (!deviceId) missingEnv.push('MIRATRADE_CHANNEL_DEVICE_ID');
  const configured = missingEnv.length === 0;
  const fetchFn: FetchFn =
    options?.fetchFn ?? ((url, init) => fetch(url, init as RequestInit) as never);
  // Antre gateway berjeda 5 detik antar posting; beri ruang cukup.
  const timeoutMs = options?.timeoutMs ?? 60_000;

  async function call(pathname: string, init?: Record<string, unknown>) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(`${baseUrl}${pathname}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
          'x-channel-secret': secret,
          Authorization: `Bearer ${secret}`,
          ...((init?.headers as Record<string, string>) || {}),
        },
      });
      const json = await res.json().catch(() => null);
      return { ok: res.ok, status: res.status, json };
    } finally {
      clearTimeout(timer);
    }
  }

  function httpErrorText(action: string, httpStatus: number, raw: unknown): string {
    const reason = gatewayReason(bodyRecord(raw));
    if (reason) return reason;
    if (httpStatus === 401)
      return `Gateway WhatsApp admin menolak secret/device (HTTP 401) saat ${action}. Periksa MIRATRADE_CHANNEL_GATEWAY_SECRET dan MIRATRADE_CHANNEL_DEVICE_ID.`;
    if (httpStatus === 403)
      return `Gateway WhatsApp admin menolak (HTTP 403) saat ${action}: device bukan device admin saluran, atau peran di saluran bukan admin/pemilik.`;
    return `Gateway WhatsApp admin menjawab HTTP ${httpStatus} saat ${action}.`;
  }

  return {
    configured,
    missingEnv,
    async listChannels(): Promise<ChannelListResult> {
      if (!configured) {
        return {
          configured: false,
          channels: [],
          missingEnv,
          error: channelGatewaySetupError(missingEnv),
        };
      }
      try {
        const res = await call(
          `/internal/channels?device_id=${encodeURIComponent(deviceId)}`,
          { method: 'GET' }
        );
        if (!res.ok) {
          return {
            configured: true,
            channels: [],
            missingEnv,
            error: httpErrorText('membaca daftar saluran', res.status, res.json),
          };
        }
        return { configured: true, channels: parseChannelList(res.json), missingEnv };
      } catch (err) {
        return {
          configured: true,
          channels: [],
          missingEnv,
          error: `Gateway WhatsApp admin tidak terjangkau: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    },
    async resolveChannel(invite: string): Promise<ChannelResolveResult> {
      if (!configured) {
        return {
          ok: false,
          configured: false,
          missingEnv,
          error: channelGatewaySetupError(missingEnv),
          retryable: false,
        };
      }
      const input = String(invite || '').trim().slice(0, 500);
      if (!input) {
        return {
          ok: false,
          configured: true,
          missingEnv,
          error: 'Tempel tautan invite saluran WhatsApp dulu (https://whatsapp.com/channel/...).',
          retryable: false,
        };
      }
      try {
        const res = await call('/internal/channels/resolve', {
          method: 'POST',
          body: JSON.stringify({
            device_id: deviceId,
            ...(/^https?:\/\//i.test(input) ? { invite_url: input } : { invite: input }),
          }),
        });
        const channel = res.ok ? parseChannelInfo(bodyRecord(res.json).channel) : null;
        if (!res.ok || !channel) {
          return {
            ok: false,
            configured: true,
            missingEnv,
            error: res.ok
              ? 'Gateway WhatsApp admin tidak mengembalikan data saluran dari tautan itu.'
              : httpErrorText('menghubungkan saluran', res.status, res.json),
            retryable: isRetryableGatewayStatus(res.status),
          };
        }
        return { ok: true, configured: true, channel, missingEnv, retryable: false };
      } catch (err) {
        return {
          ok: false,
          configured: true,
          missingEnv,
          error: `Gateway WhatsApp admin tidak terjangkau: ${err instanceof Error ? err.message : String(err)}`,
          retryable: true,
        };
      }
    },
    async sendChannelImage(input): Promise<ChannelSendResult> {
      if (!configured) {
        return {
          ok: false,
          status: 'gateway_not_configured',
          error: channelGatewaySetupError(missingEnv),
          retryable: false,
        };
      }
      if (!input.channelId.trim()) {
        return {
          ok: false,
          status: 'no_channel_selected',
          error: 'Saluran tujuan belum dipilih di panel admin.',
          retryable: false,
        };
      }
      const imageBase64 = String(input.imageDataUrl || '').replace(
        /^data:[^;]+;base64,/,
        ''
      );
      if (!imageBase64) {
        return {
          ok: false,
          status: 'snapshot_empty',
          error: 'Snapshot saluran kosong, posting tidak dikirim.',
          retryable: false,
        };
      }
      if (imageBase64.length > 6_000_000) {
        return {
          ok: false,
          status: 'snapshot_too_large',
          error: 'Snapshot saluran melebihi batas gateway WhatsApp admin (maks sekitar 4 MB).',
          retryable: false,
        };
      }
      try {
        const res = await call('/internal/channels/post', {
          method: 'POST',
          body: JSON.stringify({
            device_id: deviceId,
            channel_id: input.channelId.trim(),
            caption: input.caption,
            image_base64: imageBase64,
            dedup_key: input.idempotencyKey,
            // Hanya retry MiraTrade sesudah gagal sementara yang
            // membawa retry:true; percobaan pertama tidak pernah.
            ...(input.retry === true ? { retry: true } : {}),
          }),
        });
        return parseChannelSendResult(res.ok, res.status, res.json);
      } catch (err) {
        return {
          ok: false,
          status: 'gateway_unreachable',
          error: `Gateway WhatsApp admin tidak terjangkau: ${err instanceof Error ? err.message : String(err)}`,
          retryable: true,
        };
      }
    },
  };
}
