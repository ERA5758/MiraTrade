import assert from 'node:assert/strict';
import test from 'node:test';
import { parseAutopilotChatCommand } from './autopilotChat.ts';

test('perintah nyala/mati/status/keputusan dikenali tanpa model', () => {
  assert.deepEqual(parseAutopilotChatCommand('autopilot nyalakan'), { kind: 'on' });
  assert.deepEqual(parseAutopilotChatCommand('Mira, autopilot demo nyalakan ya'), { kind: 'on', mode: 'demo' });
  assert.deepEqual(parseAutopilotChatCommand('co-pilot nyalakan'), { kind: 'on', mode: 'copilot' });
  assert.deepEqual(parseAutopilotChatCommand('autopilot matikan'), { kind: 'off' });
  assert.deepEqual(parseAutopilotChatCommand('status autopilot'), { kind: 'status' });
  assert.deepEqual(parseAutopilotChatCommand('cek autopilot gimana?'), { kind: 'status' });
  assert.deepEqual(parseAutopilotChatCommand('minta keputusan autopilot'), { kind: 'decide' });
  assert.deepEqual(parseAutopilotChatCommand('matikan semua'), { kind: 'kill' });
  assert.deepEqual(parseAutopilotChatCommand('autopilot matikan semua'), { kind: 'kill' });
});

test('pesan biasa bukan perintah autopilot', () => {
  assert.equal(parseAutopilotChatCommand('pasar XAUUSD cocok EA apa?'), null);
  assert.equal(parseAutopilotChatCommand('apa itu autopilot?'), null);
  assert.equal(parseAutopilotChatCommand('matikan semua notifikasi promosi yang masuk ke email saya ya'), null);
  assert.equal(parseAutopilotChatCommand(''), null);
});
