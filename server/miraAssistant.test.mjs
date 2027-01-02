import assert from 'node:assert/strict';
import {
  miraAssistantQuotaForPlan,
  miraAssistantMonthKey,
  validateMiraProposal,
  parseMiraChatResponse,
  buildMiraSystemPrompt,
  sanitizeMiraChatHistory,
} from './miraAssistant.ts';

// Kuota paket: Basic (termasuk promo) terkunci, Advanced 500, Pro 2.000.
assert.equal(miraAssistantQuotaForPlan('BASIC'), 0);
assert.equal(miraAssistantQuotaForPlan('ADVANCED'), 500);
assert.equal(miraAssistantQuotaForPlan('PRO'), 2000);
assert.equal(miraAssistantQuotaForPlan('LAINNYA'), 0);
// Regresi 24 Des 2026: varian nama plan dari profil tidak boleh jatuh ke Basic.
assert.equal(miraAssistantQuotaForPlan('Pro Plan'), 2000);
assert.equal(miraAssistantQuotaForPlan('PRO_PLAN'), 2000);
assert.equal(miraAssistantQuotaForPlan('pro'), 2000);
assert.equal(miraAssistantQuotaForPlan('Advanced Plan'), 500);
assert.equal(miraAssistantQuotaForPlan('advanced-plan'), 500);
assert.equal(miraAssistantQuotaForPlan('BasicPlan'), 0);
assert.equal(miraAssistantQuotaForPlan('BASIC_PLAN'), 0);
assert.equal(miraAssistantQuotaForPlan(null), 0);
assert.equal(miraAssistantQuotaForPlan(undefined), 0);
assert.equal(miraAssistantMonthKey(Date.UTC(2026, 11, 24)), '2026-12');

// Usulan whitelist + rentang aman.
assert.deepEqual(validateMiraProposal({ field: 'gridLevels', value: '3' })?.value, 3);
assert.equal(validateMiraProposal({ field: 'gridLevels', value: 99 }), null);
assert.equal(validateMiraProposal({ field: 'baseVolumeLot', value: 1 }), null);
assert.equal(validateMiraProposal({ field: 'smartProtectionEnabled', value: 'true' })?.value, true);
assert.equal(validateMiraProposal({ field: 'smartProtectionEnabled', value: 'ya' }), null);

// Parse respons OpenAI + tool usulan + token.
const parsed = parseMiraChatResponse({
  choices: [
    {
      message: {
        content: 'Usulan saya di bawah ya.',
        tool_calls: [
          {
            function: {
              name: 'propose_bot_setting',
              arguments: JSON.stringify({ field: 'gridStepPoints', value: '300' }),
            },
          },
        ],
      },
    },
  ],
  usage: { prompt_tokens: 100, completion_tokens: 20 },
});
assert.equal(parsed.proposal?.field, 'gridStepPoints');
assert.equal(parsed.proposal?.value, 300);
assert.equal(parsed.promptTokens, 100);

// Prompt: persona + harga final + larangan janji profit + ringkasan pengguna.
const prompt = buildMiraSystemPrompt({
  planId: 'ADVANCED',
  subscriptionStatus: 'ACTIVE',
  expiresAtMs: null,
  connectedAccounts: 2,
  demoAccounts: 1,
  realAccounts: 1,
});
assert.match(prompt, /Halo, saya Mira/);
const promptEn = buildMiraSystemPrompt({
  planId: 'ADVANCED', subscriptionStatus: 'ACTIVE', expiresAtMs: null,
  connectedAccounts: 2, demoAccounts: 1, realAccounts: 1,
}, null, 'en');
assert.match(promptEn, /Hello, I am Mira/);
assert.match(promptEn, /Reply in friendly, concise, practical English/);
assert.match(prompt, /Rp49\.000/);
assert.match(prompt, /Rp990\.000/);
assert.match(prompt, /bukan janji/);
assert.match(prompt, /Paket: ADVANCED/);

console.log('miraAssistant.test: semua lolos');

// --- AI quant + custom bot (24 Des 2026) ---
import { validateMiraCustomBotDraft, miraCustomDraftLabel } from './miraAssistant.ts';

// Prompt tahu custom bot + Ichimoku asli didukung engine + Pine.
assert.match(prompt, /bot CUSTOM/);
assert.match(prompt, /ICHIMOKU ASLI DIDUKUNG/);
assert.match(prompt, /Pine Script/);
assert.match(prompt, /Tenkan\(9\) x Kijun\(26\)/);
assert.match(prompt, /jumlah order/);

// Draf Ichimoku gold M5 ASLI diterima untuk Pro (4 konfirmasi maks).
const draft = validateMiraCustomBotDraft({
  name: 'Ichimoku Gold M5', symbol: 'XAUUSD', timeframe: 'M5',
  fastIndicator: 'ICHIMOKU_TENKAN', fastPeriod: 9, slowIndicator: 'ICHIMOKU_KIJUN', slowPeriod: 26,
  crossDirection: 'BOTH', maxPositions: 1,
  confirmations: [
    { indicator: 'PRICE', period: 1, operator: 'ABOVE', compareKind: 'INDICATOR', compareIndicator: 'ICHIMOKU_SENKOU_A', comparePeriod: 26, appliesTo: 'BUY' },
    { indicator: 'PRICE', period: 1, operator: 'BELOW', compareKind: 'INDICATOR', compareIndicator: 'ICHIMOKU_SENKOU_B', comparePeriod: 52, appliesTo: 'SELL' },
  ],
  takeProfitPoints: 350, stopLossPoints: 600, note: 'Ichimoku asli, demo dulu.',
}, 'PRO');
assert.equal(draft.fastIndicator, 'ICHIMOKU_TENKAN');
assert.equal(draft.confirmations[0].compareIndicator, 'ICHIMOKU_SENKOU_A');
assert.equal(draft.symbol, 'XAUUSD');
assert.equal(draft.timeframe, 'M5');
assert.equal(draft.confirmations.length, 2);
assert.match(miraCustomDraftLabel(draft), /Belajar\/demo/);

// Indikator di luar engine ditolak, bukan dikarang; seri baru diterima.
assert.equal(validateMiraCustomBotDraft({ fastIndicator: 'ICHIMOKU', slowIndicator: 'EMA' }, 'PRO'), null);
assert.equal(validateMiraCustomBotDraft({ fastIndicator: 'FIBONACCI', slowIndicator: 'EMA' }, 'PRO'), null);
assert.ok(validateMiraCustomBotDraft({ fastIndicator: 'VWAP', fastPeriod: 20, slowIndicator: 'EMA', slowPeriod: 21 }, 'PRO'));
assert.ok(validateMiraCustomBotDraft({ fastIndicator: 'PRICE', slowIndicator: 'SUPERTREND', slowPeriod: 10 }, 'PRO'));
assert.ok(validateMiraCustomBotDraft({ fastIndicator: 'STOCH_K', fastPeriod: 14, slowIndicator: 'STOCH_D', slowPeriod: 14 }, 'PRO'));
assert.ok(validateMiraCustomBotDraft({ fastIndicator: 'ADX_PLUS_DI', fastPeriod: 14, slowIndicator: 'ADX_MINUS_DI', slowPeriod: 14 }, 'PRO'));

// Batas konfirmasi per paket: Advanced 2, Basic 0.
const manyConf = { fastIndicator: 'EMA', slowIndicator: 'EMA', confirmations: Array(4).fill({ indicator: 'RSI', operator: 'ABOVE', compareKind: 'VALUE', value: 50, appliesTo: 'BUY' }) };
assert.equal(validateMiraCustomBotDraft(manyConf, 'ADVANCED').confirmations.length, 2);
assert.equal(validateMiraCustomBotDraft(manyConf, 'BASIC').confirmations.length, 0);

// Parse tool draf custom bot.
const parsedDraft = parseMiraChatResponse({
  choices: [{ message: { content: '', tool_calls: [{ function: {
    name: 'propose_custom_bot_draft',
    arguments: JSON.stringify({ name: 'EMA Gold M5', symbol: 'XAUUSD', timeframe: 'M5', fastIndicator: 'EMA', fastPeriod: 9, slowIndicator: 'EMA', slowPeriod: 26 }),
  } }] } }],
  usage: { prompt_tokens: 10, completion_tokens: 5 },
}, 'PRO');
assert.equal(parsedDraft.customDraft.fastPeriod, 9);
assert.match(parsedDraft.text, /Setujui/);
console.log('miraAssistant quant/custom: semua lolos');

// Histori chat persisten: sanitasi mempertahankan status draf agar
// kartu Setujui yang sudah diterapkan tidak hidup lagi sesudah reload.
const hist = sanitizeMiraChatHistory([
  { id: 'a', role: 'user', text: 'buatkan bot ichimoku gold 5 menit', ts: 1 },
  { id: 'b', role: 'assistant', text: 'siap', ts: 2, customDraft: { name: 'Ichimoku', status: 'diterapkan' } },
  { id: 'c', role: 'system', text: 'abaikan', ts: 3 },
  { id: 'd', role: 'assistant', text: '   ', ts: 4 },
]);
assert.equal(hist.length, 2);
assert.equal(hist[1].customDraft.status, 'diterapkan');
assert.equal(sanitizeMiraChatHistory('bukan array').length, 0);
assert.equal(
  sanitizeMiraChatHistory(Array.from({ length: 150 }, (_, i) => ({ role: 'user', text: `m${i}` }))).length,
  100
);
console.log('miraAssistant histori: semua lolos');
