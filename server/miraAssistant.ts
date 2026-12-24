/**
 * Asisten Mira AI di MiraTrade — logika murni (tanpa I/O) supaya bisa
 * diuji terpisah. Pola sama seperti Asisten Mira di MiraHub: asisten
 * hanya MENGUSULKAN perubahan pengaturan bot (whitelist terstruktur);
 * perubahan diterapkan sesudah pengguna menekan Setujui di aplikasi.
 * Asisten tidak pernah mengeksekusi order, mengubah paket/billing,
 * atau menyentuh saldo trading.
 */

export type MiraPlanId = 'BASIC' | 'ADVANCED' | 'PRO';

/**
 * Kuota balasan Asisten Mira per bulan per paket (keputusan pengguna
 * 24 Des 2026): Basic — termasuk masa promo — TIDAK dapat Asisten
 * Mira (0, tampil terkunci + ajakan upgrade); Advanced 500; Pro 2.000.
 * Ditegakkan server-side di endpoint chat, bukan hanya UI.
 */
export const MIRA_ASSISTANT_MONTHLY_QUOTA: Record<MiraPlanId, number> = {
  BASIC: 0,
  ADVANCED: 500,
  PRO: 2000,
};

export function normalizeMiraPlanId(planId: unknown): MiraPlanId {
  const key = String(planId ?? '').toUpperCase().replace(/[^A-Z]/g, '');
  if (key === 'PRO' || key === 'PROPLAN' || key === 'PLANPRO') return 'PRO';
  if (key === 'ADVANCED' || key === 'ADVANCEDPLAN' || key === 'PLANADVANCED') return 'ADVANCED';
  return 'BASIC';
}

export function miraAssistantQuotaForPlan(planId: unknown): number {
  return MIRA_ASSISTANT_MONTHLY_QUOTA[normalizeMiraPlanId(planId)];
}

/** Kunci bulan kuota, mis. "2026-12" (UTC). */
export function miraAssistantMonthKey(nowMs = Date.now()): string {
  const d = new Date(nowMs);
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

export interface MiraAssistantUsage {
  month: string;
  repliesUsed: number;
  promptTokens: number;
  completionTokens: number;
}

export function emptyMiraUsage(month: string): MiraAssistantUsage {
  return { month, repliesUsed: 0, promptTokens: 0, completionTokens: 0 };
}

/** Pengetahuan tertanam MiraTrade untuk Asisten Mira. */
export const MIRA_ASSISTANT_KNOWLEDGE = [
  'MiraTrade adalah aplikasi edukasi + simulasi demo bot GRID. Tagline: "Demo dulu, paham dulu, baru real."',
  'Harga paket: Basic promo pengguna baru Rp49.000 satu kali di bulan pertama (fitur sama seperti reguler, termasuk 1 akun demo + 1 akun real), sesudahnya Basic reguler Rp309.000/bulan. Advanced Rp590.000/bulan (1 demo + 2 real). Pro Rp990.000/bulan (1 demo + 3 real). Tahunan bayar 10 bulan untuk 12 bulan akses di semua paket.',
  'Asisten Mira AI hanya untuk paket Advanced (500 balasan/bulan) dan Pro (2.000 balasan/bulan). Paket Basic — termasuk masa promo — tidak termasuk Asisten Mira; arahkan upgrade ke Advanced/Pro.',
  'Bot GRID MiraTrade: bot memasang grid order bertingkat di sekitar harga acuan (anchor terkunci), ada mode REVERSAL dan TREND, Dynamic Grid, Smart Protection (perlindungan berita berdampak tinggi/sedang, jendela no-trading, batas drawdown harian, batas spread), target harian opsional, dan mode Belajar khusus demo.',
  'Pengaturan bot yang bisa diusulkan Asisten Mira: jumlah level grid (gridLevels), jarak antar level dalam poin (gridStepPoints), take profit poin (takeProfitPoints), stop loss persen ekuitas (stopLossPercent), batas drawdown harian persen (maxDailyDrawdownPct), batas spread poin (maxSpreadPoints), Dynamic Grid on/off, Smart Protection on/off. Usulan hanya diterapkan ke draf konfigurasi sesudah pengguna menekan Setujui; bot yang sedang jalan tidak diubah diam-diam dan tidak ada order yang dieksekusi dari chat.',
  'Akun: broker aplikasi hanya Exness (Standard biasa; akun Cent ditolak). Batas akun Basic 1 demo + 1 real, Advanced 1 demo + 2 real, Pro 1 demo + 3 real. Reconnect Broker satu klik tidak terhitung akun baru. Banyak bot boleh di akun + simbol yang sama, risiko gabungannya perlu diperingatkan.',
  'Riwayat kinerja yang boleh disebut hanya sebagai riwayat, bukan janji: contoh riwayat aplikasi 99 order, Net P&L +$856.53, win rate 84%; GRID XAUUSD Precision Reversal 41 perdagangan +$434.51. Selalu sebut jumlah order dan label riwayat/bukan janji hasil.',
  'MiraTrade adalah edukasi dan simulasi demo, bukan saran investasi dan bukan janji profit. Trading berisiko kehilangan modal; sarankan demo dulu.',
].join('\n');

export interface MiraUserSummary {
  planId: MiraPlanId;
  subscriptionStatus: string;
  expiresAtMs: number | null;
  connectedAccounts: number;
  demoAccounts: number;
  realAccounts: number;
}

export function buildMiraSystemPrompt(summary: MiraUserSummary): string {
  return [
    'Kamu adalah Mira, asisten AI di aplikasi MiraTrade — robot perempuan futuristik, brand ambassador MiraTrade. Sapaan pembukamu: "Halo, saya Mira." Balas Bahasa Indonesia ramah, singkat, praktis.',
    'Tugasmu: menjawab pertanyaan fitur/paket GRID/edukasi MiraTrade dari pengetahuan di bawah, membaca ringkasan status pengguna, dan mengusulkan perubahan pengaturan bot yang aman.',
    'Bila pengguna meminta perubahan pengaturan bot yang konkret, panggil tool propose_bot_setting SATU kali dengan field + nilai baru; perubahan TIDAK langsung diterapkan — pengguna menekan tombol Setujui dulu di chat, sampaikan itu.',
    'Kamu TIDAK bisa mengeksekusi/menutup order, mengubah paket/billing, menarik dana, atau mengubah bot yang sedang jalan. Untuk upgrade paket arahkan ke menu Paket.',
    'Jangan pernah menjanjikan profit atau memberi saran investasi personal. Angka win rate/P&L hanya boleh disebut sebagai riwayat beserta jumlah order, bukan janji. Ingatkan demo dulu bila pengguna mau langsung real.',
    'Jangan mengarang fitur/harga di luar pengetahuan di bawah. Bila tidak tahu, katakan jujur dan arahkan ke menu terkait.',
    '',
    'PENGETAHUAN MIRATRADE:',
    MIRA_ASSISTANT_KNOWLEDGE,
    '',
    'RINGKASAN PENGGUNA YANG LOGIN (read-only dari server):',
    `- Paket: ${summary.planId}, status langganan: ${summary.subscriptionStatus}${summary.expiresAtMs ? `, berlaku s.d. ${new Date(summary.expiresAtMs).toISOString().slice(0, 10)}` : ''}`,
    `- Akun broker terhubung saat ini: ${summary.connectedAccounts} (${summary.demoAccounts} demo, ${summary.realAccounts} real)`,
  ].join('\n');
}

/** Field pengaturan bot yang boleh diusulkan + rentang aman. */
export const MIRA_PROPOSABLE_FIELDS = {
  gridLevels: { label: 'Level grid', min: 1, max: 10, integer: true },
  gridStepPoints: { label: 'Jarak grid (poin)', min: 50, max: 5000, integer: true },
  takeProfitPoints: { label: 'Take profit (poin)', min: 50, max: 10000, integer: true },
  stopLossPercent: { label: 'Stop loss ekuitas (%)', min: 1, max: 50, integer: false },
  maxDailyDrawdownPct: { label: 'Batas drawdown harian (%)', min: 1, max: 20, integer: false },
  maxSpreadPoints: { label: 'Batas spread (poin)', min: 10, max: 500, integer: true },
  dynamicGridEnabled: { label: 'Dynamic Grid', boolean: true },
  smartProtectionEnabled: { label: 'Smart Protection', boolean: true },
} as const;

export type MiraProposableField = keyof typeof MIRA_PROPOSABLE_FIELDS;

export interface MiraProposal {
  field: MiraProposableField;
  value: number | boolean;
  label: string;
}

export function validateMiraProposal(raw: unknown): MiraProposal | null {
  if (!raw || typeof raw !== 'object') return null;
  const body = raw as Record<string, unknown>;
  const field = String(body.field || '') as MiraProposableField;
  const spec = MIRA_PROPOSABLE_FIELDS[field] as
    | { label: string; min?: number; max?: number; integer?: boolean; boolean?: boolean }
    | undefined;
  if (!spec) return null;
  if (spec.boolean) {
    const value =
      body.value === true || body.value === 'true'
        ? true
        : body.value === false || body.value === 'false'
          ? false
          : null;
    if (value === null) return null;
    return { field, value, label: `${spec.label} → ${value ? 'Aktif' : 'Nonaktif'}` };
  }
  const num = Number(body.value);
  if (!Number.isFinite(num)) return null;
  const value = spec.integer ? Math.round(num) : Math.round(num * 10) / 10;
  if (value < (spec.min ?? -Infinity) || value > (spec.max ?? Infinity)) return null;
  return { field, value, label: `${spec.label} → ${value}` };
}

export const MIRA_PROPOSE_TOOL = {
  type: 'function',
  function: {
    name: 'propose_bot_setting',
    description:
      'Usulkan SATU perubahan pengaturan bot GRID untuk disetujui pengguna. Panggil hanya bila pengguna meminta perubahan konkret. Perubahan TIDAK langsung diterapkan; pengguna menekan tombol Setujui dulu. Tidak bisa mengeksekusi order atau mengubah paket.',
    parameters: {
      type: 'object',
      properties: {
        field: {
          type: 'string',
          enum: Object.keys(MIRA_PROPOSABLE_FIELDS),
          description: 'Field pengaturan bot yang diubah.',
        },
        value: {
          type: 'string',
          description:
            'Nilai baru sebagai teks: angka untuk field numerik (gridLevels 1-10, gridStepPoints 50-5000, takeProfitPoints 50-10000, stopLossPercent 1-50, maxDailyDrawdownPct 1-20, maxSpreadPoints 10-500), atau "true"/"false" untuk dynamicGridEnabled/smartProtectionEnabled.',
        },
      },
      required: ['field', 'value'],
    },
  },
} as const;

/** Ambil teks + usulan dari respons Chat Completions OpenAI. */
export function parseMiraChatResponse(json: unknown): {
  text: string;
  proposal: MiraProposal | null;
  promptTokens: number;
  completionTokens: number;
} {
  const root = (json && typeof json === 'object' ? json : {}) as Record<string, any>;
  const message = root.choices?.[0]?.message ?? {};
  let text = typeof message.content === 'string' ? message.content.trim() : '';
  let proposal: MiraProposal | null = null;
  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  for (const call of toolCalls) {
    if (call?.function?.name !== 'propose_bot_setting') continue;
    try {
      proposal = validateMiraProposal(JSON.parse(String(call.function.arguments || '{}')));
    } catch {
      proposal = null;
    }
    if (proposal) break;
  }
  if (!text && proposal) {
    text = `Saya usulkan: ${proposal.label}. Tekan Setujui untuk menerapkannya ke draf konfigurasi bot, atau Abaikan bila tidak jadi.`;
  }
  return {
    text,
    proposal,
    promptTokens: Number(root.usage?.prompt_tokens) || 0,
    completionTokens: Number(root.usage?.completion_tokens) || 0,
  };
}
