import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import test from 'node:test';

// Panel Mira Autopilot dipindahkan dari Robot Saya ke chat Mira
// (permintaan pengguna 1 Jan 2027), preset diatur sebelum menyala.
const chat = readFileSync(new URL('./MiraAssistantView.tsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../App.tsx', import.meta.url), 'utf8');

test('panel autopilot tinggal di chat, bukan Robot Saya', () => {
  assert.equal(existsSync(new URL('./AutopilotPanel.tsx', import.meta.url)), false);
  assert.equal(app.includes('AutopilotPanel'), false);
  assert.ok(app.includes('Mira Autopilot'));
  assert.ok(app.includes("setActiveTab('mira')"));
  for (const term of [
    'Kartu panel Mira Autopilot',
    'EA autopilot berjalan di demo',
    'Keputusan terakhir',
    'Audit log autopilot',
    'Minta Keputusan',
    'Matikan Semua',
  ]) {
    assert.ok(chat.includes(term), `chat memuat ${term}`);
  }
});

test('preset lengkap diatur sebelum autopilot menyala', () => {
  for (const term of [
    'Batas rugi harian',
    'Batas keuntungan harian',
    'Maksimal posisi terbuka bersamaan (bukan per hari)',
    'Lot maksimal',
    'Jam aktif WIB',
    'Simpan & Nyalakan',
    'apNeedsPresetFirst',
    'openPresetFormFirst',
    'dailyGuard',
  ]) {
    assert.ok(chat.includes(term), `formulir preset memuat ${term}`);
  }
  // Switch header tidak langsung menyalakan bila preset belum diatur.
  assert.ok(chat.includes('else if (apNeedsPresetFirst)'));
});
