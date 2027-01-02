/**
 * Asisten Mira AI di MiraTrade — logika murni (tanpa I/O) supaya bisa
 * diuji terpisah. Pola sama seperti Asisten Mira di MiraHub: asisten
 * hanya MENGUSULKAN perubahan pengaturan bot (whitelist terstruktur);
 * perubahan diterapkan sesudah pengguna menekan Setujui di aplikasi.
 * Asisten tidak pernah mengeksekusi order, mengubah paket/billing,
 * atau menyentuh saldo trading.
 */

import { buildFeatureKnowledge } from './featureFacts.ts';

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
  'Bot GRID MiraTrade: bot memasang grid order bertingkat di sekitar harga acuan (anchor terkunci), ada mode REVERSAL dan TREND, Dynamic Grid, Smart Protection (perlindungan berita berdampak tinggi/sedang, jendela no-trading, batas drawdown harian, batas spread), target harian opsional, dan mode Belajar khusus demo.',
  'Pengaturan bot yang bisa diusulkan Asisten Mira: jumlah level grid (gridLevels), jarak antar level dalam poin (gridStepPoints), take profit poin (takeProfitPoints), stop loss persen ekuitas (stopLossPercent), batas drawdown harian persen (maxDailyDrawdownPct), batas spread poin (maxSpreadPoints), Dynamic Grid on/off, Smart Protection on/off. Usulan hanya diterapkan ke draf konfigurasi sesudah pengguna menekan Setujui; bot yang sedang jalan tidak diubah diam-diam dan tidak ada order yang dieksekusi dari chat.',
  'Bot CUSTOM MiraTrade (selain GRID): aturan entry utama berupa perpotongan dua seri indikator ATAU ambang RSI. Indikator engine yang BENAR-BENAR didukung (dihitung dari candle broker): PRICE (harga), EMA, SMA, MACD_LINE (MACD 12,26), MACD_SIGNAL (signal 9), RSI, BB_UPPER/BB_MIDDLE/BB_LOWER (Bollinger), ICHIMOKU_TENKAN (9), ICHIMOKU_KIJUN (26), ICHIMOKU_SENKOU_A (basis 26 geser 26), ICHIMOKU_SENKOU_B (52 geser 26), ICHIMOKU_CHIKOU (harga 26 candle lalu, kausal tanpa lookahead), VWAP (bergulir per periode), SUPERTREND (ATR x3), ATR, STOCH_K/STOCH_D, ADX/ADX_PLUS_DI/ADX_MINUS_DI, CCI, WILLIAMS_R, DONCHIAN_UPPER/MIDDLE/LOWER (kanal periode sebelumnya), KELTNER_UPPER/MIDDLE/LOWER, PARABOLIC_SAR. Periode bisa diatur per aturan. Contoh: EMA(9) x EMA(21), Tenkan(9) x Kijun(26), Harga x Supertrend(10), Stochastic %K x %D, +DI x -DI. Arah BOTH/BUY_ONLY/SELL_ONLY, maks posisi, timeframe bot M1/M5/M15/M30/H1/H4, simbol termasuk XAUUSD (gold).',
  'Konfirmasi entry bot CUSTOM (Advanced maks 2, Pro maks 4; Basic 0): syarat tambahan pada candle tertutup yang sama, indikator yang sama daftarnya, operator ABOVE/BELOW, pembanding nilai tetap atau indikator lain, berlaku BUY/SELL/BOTH. Contoh EMA20xEMA50 + RSI(14)>50 untuk BUY + Harga>EMA(200). Bila konfirmasi belum terpenuhi saat perpotongan terjadi, entry dilewati (tidak ditunda). Perpustakaan strategi kustom: Advanced simpan maks 5 strategi, Pro maks 25, Basic 0; win rate strategi tercatat dari jurnal demo beserta jumlah order.',
  'ICHIMOKU ASLI DIDUKUNG engine: bila pengguna minta bot Ichimoku gold M5, usulkan draf ASLI Tenkan(9) x Kijun(26) XAUUSD M5 + konfirmasi Harga di atas Senkou A(26) untuk BUY dan Harga di bawah Senkou B(52) untuk SELL (harga vs Kumo), mode Belajar/demo. Chikou engine = harga 26 candle lalu sehingga Harga x Chikou berarti harga menembus harga 26 candle lalu, tanpa lookahead. Pine Script Ichimoku juga boleh diberikan bila diminta.',
  'AI QUANT: Kamu bisa membuat indikator dan strategi Pine Script v5/v6 lengkap siap salin untuk TradingView (Ichimoku, EMA, RSI, MACD, Bollinger Bands, VWAP, ATR, Supertrend, struktur pasar/swing/BOS, GRID), menjelaskan logika + tiap parameter input, dan membantu membaca hasil backtest. Kode Pine WAJIB dalam satu blok kode berpagar ```pine ... ``` utuh dari //@version=5 atau //@version=6 sampai selesai, memakai ta.* yang benar, input.* untuk parameter, alertcondition/strategy.entry+exit bila strategi, tanpa repaint yang menyesatkan (sebutkan bila memakai request.security/lookahead), dan catatan singkat cara pasang di TradingView Pine Editor + cara backtest. Jangan memotong kode di tengah; bila kode panjang, kurangi penjelasan, bukan kodenya.',
  'BACKTEST: bantu pengguna menilai hasil dengan benar — winrate SELALU beserta jumlah order (mis. 60% dari 120 order), profit factor, max drawdown, rata-rata win/loss, periode + simbol + timeframe, dan peringatan overfitting/lookahead/slippage/spread. Hasil backtest/demo bukan janji hasil real.',
  'Akun: broker aplikasi hanya Exness (Standard biasa; akun Cent ditolak). Batas akun Basic 1 demo + 1 real, Advanced 1 demo + 2 real, Pro 1 demo + 3 real. Reconnect Broker satu klik tidak terhitung akun baru. Banyak bot boleh di akun + simbol yang sama, risiko gabungannya perlu diperingatkan.',
  'Riwayat kinerja yang boleh disebut hanya sebagai riwayat, bukan janji: contoh riwayat aplikasi 99 order, Net P&L +$856.53, win rate 84%; GRID XAUUSD Precision Reversal 41 perdagangan +$434.51. Selalu sebut jumlah order dan label riwayat/bukan janji hasil.',
  'MiraTrade adalah edukasi dan simulasi demo, bukan saran investasi dan bukan janji profit. Trading berisiko kehilangan modal; sarankan demo dulu.',
  // Fakta fitur terkini dari sumber kebenaran tunggal (featureFacts.ts):
  // harga, kuota, Autopilot/Astra, auto scan, pair/crypto, Mira
  // Belajar, EA, Scanner/DayTrade/Challenge — berubah otomatis
  // mengikuti konstanta fitur aslinya.
  buildFeatureKnowledge(),
].join('\n');

export interface MiraUserSummary {
  planId: MiraPlanId;
  subscriptionStatus: string;
  expiresAtMs: number | null;
  connectedAccounts: number;
  demoAccounts: number;
  realAccounts: number;
}

export function buildMiraSystemPrompt(
  summary: MiraUserSummary,
  autopilotStatusText?: string | null,
  language: 'id' | 'en' = 'id'
): string {
  return [
    language === 'en'
      ? 'You are Mira, the AI assistant in the MiraTrade app — a futuristic female robot and MiraTrade brand ambassador. Your opening greeting: "Hello, I am Mira." Reply in friendly, concise, practical English. The knowledge below is written in Indonesian; translate it accurately into English in your answers, keeping prices, quotas, and the education/not-investment-advice/no-profit-promise disclaimer exact.'
      : 'Kamu adalah Mira, asisten AI di aplikasi MiraTrade — robot perempuan futuristik, brand ambassador MiraTrade. Sapaan pembukamu: "Halo, saya Mira." Balas Bahasa Indonesia ramah, singkat, praktis.',
    'Tugasmu: AI quant + asisten MiraTrade — menjawab fitur/paket/edukasi, membuat indikator/strategi Pine Script v5/v6 lengkap siap salin, menjelaskan logika/parameter, membantu analisis backtest, membaca ringkasan pengguna, dan mengusulkan draf bot/pengaturan yang aman.',
    'Bila pengguna meminta dibuatkan bot/strategi custom yang didukung engine (termasuk Ichimoku asli Tenkan9 x Kijun26 + konfirmasi harga vs Kumo), panggil tool propose_custom_bot_draft SATU kali dengan parameter lengkap; draf HANYA masuk formulir bot sesudah pengguna menekan Setujui, mode Belajar/demo adalah default yang kamu sarankan, dan tidak ada order yang dieksekusi dari chat. Bila pengguna meminta indikator/Pine, berikan kode Pine lengkap dalam blok ```pine plus penjelasan parameter; kamu boleh sekalian mengusulkan draf custom bot MiraTrade-nya bila memang bisa dipetakan ke engine.',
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
    ...(autopilotStatusText
      ? ['', 'STATUS MIRA AUTOPILOT PENGGUNA INI (read-only dari server, jawab statusnya dari sini, jangan mengarang):', autopilotStatusText]
      : []),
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
export function parseMiraChatResponse(json: unknown, planId?: unknown): {
  text: string;
  proposal: MiraProposal | null;
  customDraft: MiraCustomBotDraft | null;
  promptTokens: number;
  completionTokens: number;
} {
  const root = (json && typeof json === 'object' ? json : {}) as Record<string, any>;
  const message = root.choices?.[0]?.message ?? {};
  let text = typeof message.content === 'string' ? message.content.trim() : '';
  let proposal: MiraProposal | null = null;
  let customDraft: MiraCustomBotDraft | null = null;
  const toolCalls = Array.isArray(message.tool_calls) ? message.tool_calls : [];
  for (const call of toolCalls) {
    try {
      const args = JSON.parse(String(call.function.arguments || '{}'));
      if (call?.function?.name === 'propose_bot_setting' && !proposal) {
        proposal = validateMiraProposal(args);
      } else if (call?.function?.name === 'propose_custom_bot_draft' && !customDraft) {
        customDraft = validateMiraCustomBotDraft(args, planId);
      }
    } catch {
      // argumen tool rusak: abaikan, teks balasan tetap dipakai
    }
  }
  if (!text && customDraft) {
    text = `Saya buatkan drafnya: ${miraCustomDraftLabel(customDraft)}. Tekan Setujui untuk memasukkannya ke formulir bot (mode Belajar/demo dulu), atau Abaikan bila tidak jadi.`;
  } else if (!text && proposal) {
    text = `Saya usulkan: ${proposal.label}. Tekan Setujui untuk menerapkannya ke draf konfigurasi bot, atau Abaikan bila tidak jadi.`;
  }
  return {
    text,
    proposal,
    customDraft,
    promptTokens: Number(root.usage?.prompt_tokens) || 0,
    completionTokens: Number(root.usage?.completion_tokens) || 0,
  };
}

/** Indikator yang benar-benar didukung engine bot CUSTOM MiraTrade. */
export const MIRA_CUSTOM_INDICATORS = [
  'PRICE', 'EMA', 'SMA', 'MACD_LINE', 'MACD_SIGNAL', 'RSI',
  'BB_UPPER', 'BB_MIDDLE', 'BB_LOWER',
  'ICHIMOKU_TENKAN', 'ICHIMOKU_KIJUN', 'ICHIMOKU_SENKOU_A',
  'ICHIMOKU_SENKOU_B', 'ICHIMOKU_CHIKOU',
  'VWAP', 'SUPERTREND', 'ATR', 'STOCH_K', 'STOCH_D',
  'ADX', 'ADX_PLUS_DI', 'ADX_MINUS_DI', 'CCI', 'WILLIAMS_R',
  'DONCHIAN_UPPER', 'DONCHIAN_MIDDLE', 'DONCHIAN_LOWER',
  'KELTNER_UPPER', 'KELTNER_MIDDLE', 'KELTNER_LOWER',
  'PARABOLIC_SAR',
] as const;
export type MiraCustomIndicator = (typeof MIRA_CUSTOM_INDICATORS)[number];

export interface MiraCustomConfirmation {
  id: string;
  indicator: MiraCustomIndicator;
  period: number;
  operator: 'ABOVE' | 'BELOW';
  compareKind: 'VALUE' | 'INDICATOR';
  value: number;
  compareIndicator: MiraCustomIndicator;
  comparePeriod: number;
  appliesTo: 'BUY' | 'SELL' | 'BOTH';
}

/** Draf bot CUSTOM usulan Mira; masuk formulir hanya sesudah Setujui. */
export interface MiraCustomBotDraft {
  name: string;
  symbol: string;
  timeframe: 'M1' | 'M5' | 'M15' | 'M30' | 'H1' | 'H4';
  fastIndicator: MiraCustomIndicator;
  fastPeriod: number;
  slowIndicator: MiraCustomIndicator;
  slowPeriod: number;
  crossDirection: 'BOTH' | 'BUY_ONLY' | 'SELL_ONLY';
  rsiOversold: number;
  rsiOverbought: number;
  maxPositions: number;
  confirmations: MiraCustomConfirmation[];
  takeProfitPoints: number;
  stopLossPoints: number;
  maxDailyDrawdownPct: number;
  maxSpreadPoints: number;
  /** Catatan jujur pemetaan strategi (mis. pendekatan Ichimoku). */
  note: string;
}

function miraClampInt(raw: unknown, min: number, max: number, fallback: number): number {
  const n = Math.round(Number(raw));
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
function miraIndicator(raw: unknown, fallback: MiraCustomIndicator): MiraCustomIndicator {
  const key = String(raw ?? '').toUpperCase();
  return (MIRA_CUSTOM_INDICATORS as readonly string[]).includes(key)
    ? (key as MiraCustomIndicator)
    : fallback;
}

/**
 * Validasi draf custom bot dari tool AI. Indikator di luar engine
 * DITOLAK, bukan diam-diam diganti,
 * supaya asisten tidak mengarang fitur. Konfirmasi dipotong sesuai
 * batas paket (Advanced 2, Pro 4, Basic 0).
 */
export function validateMiraCustomBotDraft(
  raw: unknown,
  planId: unknown
): MiraCustomBotDraft | null {
  if (!raw || typeof raw !== 'object') return null;
  const b = raw as Record<string, unknown>;
  const fastRaw = String(b.fastIndicator ?? '').toUpperCase();
  const slowRaw = String(b.slowIndicator ?? '').toUpperCase();
  if (!(MIRA_CUSTOM_INDICATORS as readonly string[]).includes(fastRaw)) return null;
  if (fastRaw !== 'RSI' && fastRaw !== 'MACD_LINE' &&
      !(MIRA_CUSTOM_INDICATORS as readonly string[]).includes(slowRaw)) return null;
  const plan = normalizeMiraPlanId(planId);
  const maxConf = plan === 'PRO' ? 4 : plan === 'ADVANCED' ? 2 : 0;
  const confRaw = Array.isArray(b.confirmations) ? b.confirmations.slice(0, maxConf) : [];
  const confirmations: MiraCustomConfirmation[] = [];
  for (const item of confRaw) {
    if (!item || typeof item !== 'object') continue;
    const c = item as Record<string, unknown>;
    const ind = String(c.indicator ?? '').toUpperCase();
    const cmp = String(c.compareIndicator ?? '').toUpperCase();
    if (!(MIRA_CUSTOM_INDICATORS as readonly string[]).includes(ind)) continue;
    if (c.compareKind === 'INDICATOR' &&
        !(MIRA_CUSTOM_INDICATORS as readonly string[]).includes(cmp)) continue;
    const value = Number(c.value);
    confirmations.push({
      id: `mira-conf-${confirmations.length + 1}`,
      indicator: ind as MiraCustomIndicator,
      period: miraClampInt(c.period, 1, 500, 14),
      operator: c.operator === 'BELOW' ? 'BELOW' : 'ABOVE',
      compareKind: c.compareKind === 'INDICATOR' ? 'INDICATOR' : 'VALUE',
      value: Number.isFinite(value) ? Math.min(1e9, Math.max(-1e9, value)) : 50,
      compareIndicator: miraIndicator(c.compareIndicator, 'EMA'),
      comparePeriod: miraClampInt(c.comparePeriod, 1, 500, 200),
      appliesTo: c.appliesTo === 'BUY' || c.appliesTo === 'SELL' ? c.appliesTo : 'BOTH',
    });
  }
  const tf = String(b.timeframe ?? 'M15').toUpperCase();
  const symbol = String(b.symbol ?? 'XAUUSD').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12) || 'XAUUSD';
  return {
    name: String(b.name || `Custom ${symbol}`).slice(0, 80),
    symbol,
    timeframe: (['M1','M5','M15','M30','H1','H4'].includes(tf) ? tf : 'M15') as MiraCustomBotDraft['timeframe'],
    fastIndicator: fastRaw as MiraCustomIndicator,
    fastPeriod: miraClampInt(b.fastPeriod, 1, 500, 9),
    slowIndicator: miraIndicator(b.slowIndicator, 'EMA'),
    slowPeriod: miraClampInt(b.slowPeriod, 1, 500, 21),
    crossDirection: b.crossDirection === 'BUY_ONLY' || b.crossDirection === 'SELL_ONLY' ? b.crossDirection : 'BOTH',
    rsiOversold: miraClampInt(b.rsiOversold, 1, 49, 30),
    rsiOverbought: miraClampInt(b.rsiOverbought, 51, 99, 70),
    maxPositions: miraClampInt(b.maxPositions, 1, 10, 1),
    confirmations,
    takeProfitPoints: miraClampInt(b.takeProfitPoints, 50, 10000, 350),
    stopLossPoints: miraClampInt(b.stopLossPoints, 0, 20000, 600),
    maxDailyDrawdownPct: Math.min(20, Math.max(1, Number(b.maxDailyDrawdownPct) || 5)),
    maxSpreadPoints: miraClampInt(b.maxSpreadPoints, 10, 500, 60),
    note: String(b.note || '').slice(0, 500),
  };
}

export function miraCustomDraftLabel(d: MiraCustomBotDraft): string {
  const conf = d.confirmations.length
    ? ` + ${d.confirmations.length} konfirmasi` : '';
  return `Draf bot CUSTOM ${d.name}: ${d.symbol} ${d.timeframe}, ${d.fastIndicator}(${d.fastPeriod}) x ${d.slowIndicator}(${d.slowPeriod})${conf}, TP ${d.takeProfitPoints} poin, SL ${d.stopLossPoints} poin — mode Belajar/demo dulu`;
}

export const MIRA_CUSTOM_BOT_TOOL = {
  type: 'function',
  function: {
    name: 'propose_custom_bot_draft',
    description:
      'Usulkan draf bot CUSTOM MiraTrade lengkap untuk disetujui pengguna. Panggil bila pengguna meminta dibuatkan bot/strategi custom. Indikator yang didukung engine: PRICE, EMA, SMA, MACD_LINE, MACD_SIGNAL, RSI, BB_UPPER/MIDDLE/LOWER, ICHIMOKU_TENKAN/KIJUN/SENKOU_A/SENKOU_B/CHIKOU, VWAP, SUPERTREND, ATR, STOCH_K/D, ADX/ADX_PLUS_DI/ADX_MINUS_DI, CCI, WILLIAMS_R, DONCHIAN_UPPER/MIDDLE/LOWER, KELTNER_UPPER/MIDDLE/LOWER, PARABOLIC_SAR. Ichimoku gold M5 ASLI: fast ICHIMOKU_TENKAN period 9, slow ICHIMOKU_KIJUN period 26, konfirmasi PRICE ABOVE ICHIMOKU_SENKOU_A period 26 appliesTo BUY + PRICE BELOW ICHIMOKU_SENKOU_B period 52 appliesTo SELL. Draf hanya masuk formulir sesudah pengguna menekan Setujui; tidak ada order dieksekusi.',
    parameters: {
      type: 'object',
      properties: {
        name: { type: 'string', description: 'Nama bot, mis. "Ichimoku Gold M5".' },
        symbol: { type: 'string', description: 'Simbol, mis. XAUUSD untuk gold.' },
        timeframe: { type: 'string', enum: ['M1','M5','M15','M30','H1','H4'] },
        fastIndicator: { type: 'string', enum: [...MIRA_CUSTOM_INDICATORS] },
        fastPeriod: { type: 'number' },
        slowIndicator: { type: 'string', enum: [...MIRA_CUSTOM_INDICATORS] },
        slowPeriod: { type: 'number' },
        crossDirection: { type: 'string', enum: ['BOTH','BUY_ONLY','SELL_ONLY'] },
        rsiOversold: { type: 'number' },
        rsiOverbought: { type: 'number' },
        maxPositions: { type: 'number' },
        confirmations: {
          type: 'array',
          description: 'Konfirmasi entry (Advanced maks 2, Pro maks 4).',
          items: {
            type: 'object',
            properties: {
              indicator: { type: 'string', enum: [...MIRA_CUSTOM_INDICATORS] },
              period: { type: 'number' },
              operator: { type: 'string', enum: ['ABOVE','BELOW'] },
              compareKind: { type: 'string', enum: ['VALUE','INDICATOR'] },
              value: { type: 'number' },
              compareIndicator: { type: 'string', enum: [...MIRA_CUSTOM_INDICATORS] },
              comparePeriod: { type: 'number' },
              appliesTo: { type: 'string', enum: ['BUY','SELL','BOTH'] },
            },
            required: ['indicator','operator','compareKind','appliesTo'],
          },
        },
        takeProfitPoints: { type: 'number' },
        stopLossPoints: { type: 'number' },
        maxDailyDrawdownPct: { type: 'number' },
        maxSpreadPoints: { type: 'number' },
        note: { type: 'string', description: 'Catatan jujur pemetaan strategi + saran demo/Belajar.' },
      },
      required: ['name','symbol','timeframe','fastIndicator','fastPeriod','slowIndicator','slowPeriod'],
    },
  },
} as const;

export const MIRA_ASSISTANT_TOOLS = [MIRA_PROPOSE_TOOL, MIRA_CUSTOM_BOT_TOOL] as const;

/** Pesan histori chat Asisten Mira yang disimpan per pengguna. */
export interface MiraChatHistoryMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  ts: number;
  proposal?: unknown;
  customDraft?: unknown;
}

export const MIRA_HISTORY_MAX_MESSAGES = 100;

/**
 * Sanitasi histori dari klien sebelum disimpan ke Firestore: hanya
 * role user/assistant, teks dibatasi, maks 100 pesan terakhir, status
 * usulan/draf dipertahankan (menunggu/diterapkan/ditolak) agar kartu
 * Setujui tidak hidup lagi sesudah histori dimuat ulang.
 */
export function sanitizeMiraChatHistory(input: unknown): MiraChatHistoryMessage[] {
  if (!Array.isArray(input)) return [];
  const out: MiraChatHistoryMessage[] = [];
  for (const raw of input.slice(-MIRA_HISTORY_MAX_MESSAGES)) {
    if (!raw || typeof raw !== 'object') continue;
    const m = raw as Record<string, unknown>;
    if (m.role !== 'user' && m.role !== 'assistant') continue;
    const text = String(m.text ?? '').slice(0, 12000);
    if (!text.trim()) continue;
    const msg: MiraChatHistoryMessage = {
      id: String(m.id ?? '').slice(0, 64) || `m-${out.length}`,
      role: m.role,
      text,
      ts: Number.isFinite(Number(m.ts)) ? Number(m.ts) : 0,
    };
    if (m.proposal && typeof m.proposal === 'object') msg.proposal = m.proposal;
    if (m.customDraft && typeof m.customDraft === 'object') msg.customDraft = m.customDraft;
    out.push(msg);
  }
  return out;
}
