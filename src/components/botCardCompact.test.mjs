import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

const src = readFileSync(new URL('./GridConfigPanel.tsx', import.meta.url), 'utf8');

test('kartu bot default ringkas, rincian hanya bila dibuka', () => {
  // Keadaan buka/tutup per bot diingat selama sesi, tidak reset saat refresh data.
  assert.ok(src.includes('miratrade-open-bot-details'));
  assert.ok(src.includes('const detailsOpen = openBotDetailIds.has(bot.id)'));
  assert.ok(src.includes('aria-expanded={detailsOpen}'));
  // Grafik kinerja, status manusia, dan baris rincian di dalam gerbang detailsOpen.
  const gate = src.indexOf('{detailsOpen && (');
  const chart = src.indexOf('Grafik Kinerja Bot');
  const human = src.indexOf('Bot sedang apa?');
  assert.ok(gate > 0 && chart > gate && human > gate);
  // Info ringkas sekilas: P&L, akun, posisi aktif, Win/Loss, alert terputus.
  for (const term of ['botAccountLabel', 'openPositions', 'closedWinCount', 'Akun terputus']) {
    assert.ok(src.includes(term), `kartu ringkas memuat ${term}`);
  }
  // Aksi berhenti tetap terjangkau tanpa membuka rincian.
  assert.ok(src.includes('onStopBot(bot.id)'));
});
