/**
 * Logika posisi tombol floating Asisten Mira AI (murni, tanpa DOM) —
 * clamp viewport, snap tepi kiri/kanan, ambang klik-vs-geser, dan
 * serialisasi posisi tersimpan. Diuji di miraChatButtonPosition.test.mjs.
 */

export const MIRA_CHAT_BUTTON_SIZE = 60;
export const MIRA_CHAT_BUTTON_MARGIN = 12;
/** Ruang bawah yang dicadangkan untuk dock navigasi (h-16 = 64px) + margin. */
export const MIRA_CHAT_BUTTON_BOTTOM_RESERVE = 64 + MIRA_CHAT_BUTTON_MARGIN + 4;
export const MIRA_CHAT_BUTTON_DRAG_THRESHOLD = 6;
export const MIRA_CHAT_BUTTON_STORAGE_KEY = 'miratrade-mira-chat-button-pos-v1';

export interface MiraChatButtonPosition {
  x: number;
  y: number;
}

export type MiraChatButtonSide = 'left' | 'right';

export interface MiraChatButtonStoredPosition {
  side: MiraChatButtonSide;
  /** Posisi vertikal sebagai rasio 0..1 dari tinggi viewport. */
  yRatio: number;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), Math.max(min, max));
}

/** Jaga tombol tetap di dalam viewport dan di atas dock navigasi bawah. */
export function clampMiraChatButtonPosition(
  pos: MiraChatButtonPosition,
  viewportWidth: number,
  viewportHeight: number,
  size: number = MIRA_CHAT_BUTTON_SIZE
): MiraChatButtonPosition {
  return {
    x: clamp(pos.x, MIRA_CHAT_BUTTON_MARGIN, viewportWidth - size - MIRA_CHAT_BUTTON_MARGIN),
    y: clamp(
      pos.y,
      MIRA_CHAT_BUTTON_MARGIN,
      viewportHeight - size - MIRA_CHAT_BUTTON_BOTTOM_RESERVE
    ),
  };
}

/** Tempelkan ke tepi kiri/kanan terdekat (berdasarkan titik tengah tombol). */
export function snapMiraChatButtonPosition(
  pos: MiraChatButtonPosition,
  viewportWidth: number,
  viewportHeight: number,
  size: number = MIRA_CHAT_BUTTON_SIZE
): MiraChatButtonPosition & { side: MiraChatButtonSide } {
  const side: MiraChatButtonSide =
    pos.x + size / 2 <= viewportWidth / 2 ? 'left' : 'right';
  const snapped = clampMiraChatButtonPosition(
    {
      x:
        side === 'left'
          ? MIRA_CHAT_BUTTON_MARGIN
          : viewportWidth - size - MIRA_CHAT_BUTTON_MARGIN,
      y: pos.y,
    },
    viewportWidth,
    viewportHeight,
    size
  );
  return { ...snapped, side };
}

/** Posisi awal: kanan, di atas dock navigasi. */
export function defaultMiraChatButtonPosition(
  viewportWidth: number,
  viewportHeight: number,
  size: number = MIRA_CHAT_BUTTON_SIZE
): MiraChatButtonPosition {
  return clampMiraChatButtonPosition(
    {
      x: viewportWidth - size - MIRA_CHAT_BUTTON_MARGIN - 4,
      y: viewportHeight - size - MIRA_CHAT_BUTTON_BOTTOM_RESERVE - 8,
    },
    viewportWidth,
    viewportHeight,
    size
  );
}

/** true bila gerakan pointer sudah melewati ambang geser (bukan klik). */
export function isMiraChatButtonDrag(dx: number, dy: number): boolean {
  return Math.hypot(dx, dy) > MIRA_CHAT_BUTTON_DRAG_THRESHOLD;
}

export function storedFromMiraChatButtonPosition(
  pos: MiraChatButtonPosition,
  viewportWidth: number,
  viewportHeight: number,
  size: number = MIRA_CHAT_BUTTON_SIZE
): MiraChatButtonStoredPosition {
  const { side } = snapMiraChatButtonPosition(pos, viewportWidth, viewportHeight, size);
  return {
    side,
    yRatio: viewportHeight > 0 ? clamp(pos.y / viewportHeight, 0, 1) : 0,
  };
}

/** Baca posisi tersimpan; null bila kosong/rusak (pemanggil pakai default). */
export function parseMiraChatButtonStoredPosition(
  raw: string | null | undefined
): MiraChatButtonStoredPosition | null {
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Partial<MiraChatButtonStoredPosition>;
    if (
      (parsed.side === 'left' || parsed.side === 'right') &&
      typeof parsed.yRatio === 'number' &&
      Number.isFinite(parsed.yRatio)
    ) {
      return { side: parsed.side, yRatio: clamp(parsed.yRatio, 0, 1) };
    }
    return null;
  } catch {
    return null;
  }
}

export function positionFromMiraChatButtonStored(
  stored: MiraChatButtonStoredPosition,
  viewportWidth: number,
  viewportHeight: number,
  size: number = MIRA_CHAT_BUTTON_SIZE
): MiraChatButtonPosition {
  return snapMiraChatButtonPosition(
    {
      x:
        stored.side === 'left'
          ? MIRA_CHAT_BUTTON_MARGIN
          : viewportWidth - size - MIRA_CHAT_BUTTON_MARGIN,
      y: stored.yRatio * viewportHeight,
    },
    viewportWidth,
    viewportHeight,
    size
  );
}
