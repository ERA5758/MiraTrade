// Klien gateway saluran WhatsApp untuk panel admin AI Scanner.
//
// Kontrak yang dibutuhkan dari gateway saluran (komponen terpisah,
// dibangun/disediakan di luar MiraTrade). Dokumentasi lengkap:
// docs/scanner-channel-gateway.md
//
//   GET  {base}/api/channels
//        Header: Authorization: Bearer <MIRATRADE_CHANNEL_GATEWAY_SECRET>
//        -> 200 { channels: [{ id, name, kind?: 'whatsapp_channel' }] }
//
//   POST {base}/api/channels/{channelId}/messages
//        Header: Authorization: Bearer <secret>
//        Body: { imageDataUrl, caption, idempotencyKey }
//        -> 200 { ok: true, messageId }
//        -> non-200 / { ok: false, status, error, retryable }
//
// Aturan kontrak:
// - Satu panggilan = SATU pesan gambar + caption (tidak terpisah).
// - idempotencyKey sama = kiriman yang sama; gateway wajib mengembalikan
//   hasil kiriman pertama tanpa mengirim ulang (posting tidak dobel).
// - Kuota WhatsApp pelanggan TIDAK dipotong jalur ini: ini saluran
//   publik milik admin, bukan grup pelanggan MiraHub.
// - Belum terkonfigurasi (env kosong) = keadaan jujur "belum terhubung",
//   bukan error tersembunyi dan bukan kiriman ke tujuan lain.

export interface ChannelInfo {
  id: string;
  name: string;
  kind: string;
}

export interface ChannelListResult {
  configured: boolean;
  channels: ChannelInfo[];
  error?: string;
}

export interface ChannelSendResult {
  ok: boolean;
  status: string;
  messageId?: string;
  error?: string;
  retryable: boolean;
}

export interface ChannelGatewayClient {
  readonly configured: boolean;
  listChannels(): Promise<ChannelListResult>;
  sendChannelImage(input: {
    channelId: string;
    imageDataUrl: string;
    caption: string;
    idempotencyKey: string;
  }): Promise<ChannelSendResult>;
}

type FetchFn = (url: string, init?: Record<string, unknown>) => Promise<{
  ok: boolean;
  status: number;
  json: () => Promise<unknown>;
}>;

export function parseChannelList(raw: unknown): ChannelInfo[] {
  const list =
    raw && typeof raw === 'object' && Array.isArray((raw as { channels?: unknown }).channels)
      ? ((raw as { channels: unknown[] }).channels as unknown[])
      : Array.isArray(raw)
        ? raw
        : [];
  const out: ChannelInfo[] = [];
  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const id = String(c.id || '').trim().slice(0, 200);
    if (!id) continue;
    out.push({
      id,
      name: String(c.name || id).trim().slice(0, 200) || id,
      kind: String(c.kind || 'whatsapp_channel').trim().slice(0, 60),
    });
  }
  return out;
}

export function parseChannelSendResult(httpOk: boolean, httpStatus: number, raw: unknown): ChannelSendResult {
  const body = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const ok = httpOk && body.ok !== false;
  if (ok) {
    return {
      ok: true,
      status: String(body.status || 'sent').slice(0, 80),
      ...(body.messageId ? { messageId: String(body.messageId).slice(0, 200) } : {}),
      retryable: false,
    };
  }
  const retryable =
    typeof body.retryable === 'boolean' ? body.retryable : httpStatus >= 500 || httpStatus === 429;
  return {
    ok: false,
    status: String(body.status || `http_${httpStatus}`).slice(0, 80),
    error: String(body.error || `Gateway saluran menjawab HTTP ${httpStatus}.`).slice(0, 300),
    retryable,
  };
}

export function createChannelGatewayClient(options?: {
  baseUrl?: string;
  secret?: string;
  fetchFn?: FetchFn;
  timeoutMs?: number;
}): ChannelGatewayClient {
  const baseUrl = String(
    options?.baseUrl ?? process.env.MIRATRADE_CHANNEL_GATEWAY_URL ?? ''
  )
    .trim()
    .replace(/\/+$/, '');
  const secret = String(
    options?.secret ?? process.env.MIRATRADE_CHANNEL_GATEWAY_SECRET ?? ''
  ).trim();
  const configured = Boolean(baseUrl && secret);
  const fetchFn: FetchFn =
    options?.fetchFn ?? ((url, init) => fetch(url, init as RequestInit) as never);
  const timeoutMs = options?.timeoutMs ?? 20_000;

  async function call(pathname: string, init?: Record<string, unknown>) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const res = await fetchFn(`${baseUrl}${pathname}`, {
        ...init,
        signal: controller.signal,
        headers: {
          'Content-Type': 'application/json',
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

  return {
    configured,
    async listChannels(): Promise<ChannelListResult> {
      if (!configured) {
        return {
          configured: false,
          channels: [],
          error:
            'Gateway saluran belum terhubung: MIRATRADE_CHANNEL_GATEWAY_URL / MIRATRADE_CHANNEL_GATEWAY_SECRET belum dipasang di server.',
        };
      }
      try {
        const res = await call('/api/channels', { method: 'GET' });
        if (!res.ok) {
          return {
            configured: true,
            channels: [],
            error: `Gateway saluran menjawab HTTP ${res.status} saat membaca daftar saluran.`,
          };
        }
        return { configured: true, channels: parseChannelList(res.json) };
      } catch (err) {
        return {
          configured: true,
          channels: [],
          error: `Gateway saluran tidak terjangkau: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
    },
    async sendChannelImage(input): Promise<ChannelSendResult> {
      if (!configured) {
        return {
          ok: false,
          status: 'gateway_not_configured',
          error:
            'Gateway saluran belum terhubung: MIRATRADE_CHANNEL_GATEWAY_URL / MIRATRADE_CHANNEL_GATEWAY_SECRET belum dipasang di server.',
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
      try {
        const res = await call(`/api/channels/${encodeURIComponent(input.channelId)}/messages`, {
          method: 'POST',
          body: JSON.stringify({
            imageDataUrl: input.imageDataUrl,
            caption: input.caption,
            idempotencyKey: input.idempotencyKey,
          }),
        });
        return parseChannelSendResult(res.ok, res.status, res.json);
      } catch (err) {
        return {
          ok: false,
          status: 'gateway_unreachable',
          error: `Gateway saluran tidak terjangkau: ${err instanceof Error ? err.message : String(err)}`,
          retryable: true,
        };
      }
    },
  };
}
