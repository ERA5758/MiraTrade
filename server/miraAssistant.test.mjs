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
