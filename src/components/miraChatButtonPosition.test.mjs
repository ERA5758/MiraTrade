import assert from 'node:assert/strict';
import test from 'node:test';
import {
  MIRA_CHAT_BUTTON_BOTTOM_RESERVE,
  MIRA_CHAT_BUTTON_MARGIN,
  MIRA_CHAT_BUTTON_SIZE,
  clampMiraChatButtonPosition,
  defaultMiraChatButtonPosition,
  isMiraChatButtonDrag,
  parseMiraChatButtonStoredPosition,
  positionFromMiraChatButtonStored,
  snapMiraChatButtonPosition,
  storedFromMiraChatButtonPosition,
} from './miraChatButtonPosition.ts';

const W = 390;
const H = 844;

test('default: kanan bawah (tanpa dock)', () => {
  const pos = defaultMiraChatButtonPosition(W, H);
  assert.equal(pos.x, W - MIRA_CHAT_BUTTON_SIZE - MIRA_CHAT_BUTTON_MARGIN - 4);
  assert.ok(pos.y + MIRA_CHAT_BUTTON_SIZE <= H - MIRA_CHAT_BUTTON_MARGIN, 'di dalam viewport');
});

test('clamp: tidak keluar viewport', () => {
  assert.deepEqual(clampMiraChatButtonPosition({ x: -500, y: -500 }, W, H), {
    x: MIRA_CHAT_BUTTON_MARGIN,
    y: MIRA_CHAT_BUTTON_MARGIN,
  });
  const max = clampMiraChatButtonPosition({ x: 9999, y: 9999 }, W, H);
  assert.equal(max.x, W - MIRA_CHAT_BUTTON_SIZE - MIRA_CHAT_BUTTON_MARGIN);
  assert.equal(max.y, H - MIRA_CHAT_BUTTON_SIZE - MIRA_CHAT_BUTTON_BOTTOM_RESERVE);
  assert.ok(max.y + MIRA_CHAT_BUTTON_SIZE <= H - MIRA_CHAT_BUTTON_MARGIN);
});

test('snap: tepi terdekat berdasarkan titik tengah', () => {
  assert.equal(snapMiraChatButtonPosition({ x: 40, y: 300 }, W, H).side, 'left');
  assert.equal(snapMiraChatButtonPosition({ x: 40, y: 300 }, W, H).x, MIRA_CHAT_BUTTON_MARGIN);
  const right = snapMiraChatButtonPosition({ x: 300, y: 300 }, W, H);
  assert.equal(right.side, 'right');
  assert.equal(right.x, W - MIRA_CHAT_BUTTON_SIZE - MIRA_CHAT_BUTTON_MARGIN);
  assert.equal(right.y, 300);
});

test('klik vs geser: ambang 6px', () => {
  assert.equal(isMiraChatButtonDrag(0, 0), false);
  assert.equal(isMiraChatButtonDrag(3, 4), false);
  assert.equal(isMiraChatButtonDrag(6, 0), false);
  assert.equal(isMiraChatButtonDrag(7, 0), true);
  assert.equal(isMiraChatButtonDrag(5, 5), true);
});

test('posisi tersimpan: round-trip sisi + rasio y, aman saat rotasi', () => {
  const stored = storedFromMiraChatButtonPosition({ x: 20, y: 422 }, W, H);
  assert.equal(stored.side, 'left');
  assert.equal(stored.yRatio, 0.5);
  // Rotasi ke landscape: tetap kiri dan di dalam viewport, di atas dock.
  const rotated = positionFromMiraChatButtonStored(stored, H, W);
  assert.equal(rotated.x, MIRA_CHAT_BUTTON_MARGIN);
  assert.ok(rotated.y >= MIRA_CHAT_BUTTON_MARGIN);
  assert.ok(rotated.y + MIRA_CHAT_BUTTON_SIZE <= W - 64);
});

test('parse posisi tersimpan rusak -> null', () => {
  assert.equal(parseMiraChatButtonStoredPosition(null), null);
  assert.equal(parseMiraChatButtonStoredPosition(''), null);
  assert.equal(parseMiraChatButtonStoredPosition('bukan-json'), null);
  assert.equal(parseMiraChatButtonStoredPosition('{"side":"atas","yRatio":0.5}'), null);
  assert.equal(parseMiraChatButtonStoredPosition('{"side":"left","yRatio":"x"}'), null);
  assert.deepEqual(parseMiraChatButtonStoredPosition('{"side":"right","yRatio":2}'), {
    side: 'right',
    yRatio: 1,
  });
});
