import assert from 'node:assert/strict';
import {
  miraAssistantQuotaForPlan,
  miraAssistantMonthKey,
  validateMiraProposal,
  parseMiraChatResponse,
  buildMiraSystemPrompt,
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
assert.match(prompt, /Rp49\.000/);
assert.match(prompt, /Rp990\.000/);
assert.match(prompt, /bukan janji/);
assert.match(prompt, /Paket: ADVANCED/);

console.log('miraAssistant.test: semua lolos');

// --- AI quant + custom bot (24 Des 2026) ---
import { validateMiraCustomBotDraft, miraCustomDraftLabel } from './miraAssistant.ts';

// Prompt tahu custom bot + jujur Ichimoku belum didukung engine + Pine.
assert.match(prompt, /bot CUSTOM/);
assert.match(prompt, /BELUM mendukung Ichimoku/);
assert.match(prompt, /Pine Script/);
assert.match(prompt, /EMA\(9\) x EMA\(26\)/);
assert.match(prompt, /jumlah order/);

// Draf pendekatan Ichimoku gold M5 diterima untuk Pro (4 konfirmasi maks).
const draft = validateMiraCustomBotDraft({
  name: 'Pendekatan Ichimoku Gold M5', symbol: 'XAUUSD', timeframe: 'M5',
  fastIndicator: 'EMA', fastPeriod: 9, slowIndicator: 'EMA', slowPeriod: 26,
  crossDirection: 'BOTH', maxPositions: 1,
  confirmations: [
    { indicator: 'PRICE', period: 1, operator: 'ABOVE', compareKind: 'INDICATOR', compareIndicator: 'EMA', comparePeriod: 52, appliesTo: 'BUY' },
    { indicator: 'PRICE', period: 1, operator: 'BELOW', compareKind: 'INDICATOR', compareIndicator: 'EMA', comparePeriod: 52, appliesTo: 'SELL' },
  ],
  takeProfitPoints: 350, stopLossPoints: 600, note: 'Pendekatan, bukan Ichimoku asli.',
}, 'PRO');
assert.equal(draft.symbol, 'XAUUSD');
assert.equal(draft.timeframe, 'M5');
assert.equal(draft.confirmations.length, 2);
assert.match(miraCustomDraftLabel(draft), /Belajar\/demo/);

// Indikator di luar engine ditolak, bukan dikarang.
assert.equal(validateMiraCustomBotDraft({ fastIndicator: 'ICHIMOKU', slowIndicator: 'EMA' }, 'PRO'), null);
assert.equal(validateMiraCustomBotDraft({ fastIndicator: 'VWAP', slowIndicator: 'EMA' }, 'PRO'), null);
assert.equal(validateMiraCustomBotDraft({ fastIndicator: 'SUPERTREND', slowIndicator: 'EMA' }, 'PRO'), null);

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
