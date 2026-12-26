import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Lock } from 'lucide-react';
import type { Language } from '../types/trading';
import {
  MIRA_CHAT_BUTTON_SIZE,
  MIRA_CHAT_BUTTON_STORAGE_KEY,
  clampMiraChatButtonPosition,
  defaultMiraChatButtonPosition,
  isMiraChatButtonDrag,
  parseMiraChatButtonStoredPosition,
  positionFromMiraChatButtonStored,
  snapMiraChatButtonPosition,
  storedFromMiraChatButtonPosition,
  type MiraChatButtonPosition,
} from './miraChatButtonPosition';

/**
 * Tombol floating Asisten Mira AI — animasi video Mira (loop, tanpa suara)
 * yang bisa digeser (sentuh + mouse), menempel ke tepi kiri/kanan terdekat,
 * dan posisinya diingat di localStorage khusus MiraTrade.
 * Klik (tanpa geser) membuka Asisten Mira seperti tab Mira AI; gerbang
 * paket Basic/Advanced/Pro tetap di MiraAssistantView seperti sebelumnya.
 * Panel chat full-screen tidak ikut bergeser: tombol disembunyikan
 * pemanggil saat tab Mira AI aktif.
 */

interface MiraChatButtonProps {
  language: Language;
  /** true untuk paket Basic (terkunci) — tombol tetap tampil + badge gembok. */
  locked: boolean;
  onOpen: () => void;
}

function loadInitialPosition(): MiraChatButtonPosition {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  try {
    const stored = parseMiraChatButtonStoredPosition(
      window.localStorage.getItem(MIRA_CHAT_BUTTON_STORAGE_KEY)
    );
    if (stored) return positionFromMiraChatButtonStored(stored, vw, vh);
  } catch {
    // Storage tidak tersedia (mode privat dsb.) — pakai posisi default.
  }
  return defaultMiraChatButtonPosition(vw, vh);
}

function savePosition(pos: MiraChatButtonPosition) {
  try {
    const stored = storedFromMiraChatButtonPosition(pos, window.innerWidth, window.innerHeight);
    window.localStorage.setItem(MIRA_CHAT_BUTTON_STORAGE_KEY, JSON.stringify(stored));
  } catch {
    // Abaikan: posisi hanya kenyamanan, bukan data penting.
  }
}

export function MiraChatButton({ language, locked, onOpen }: MiraChatButtonProps) {
  const id = language === 'id';
  const [position, setPosition] = useState<MiraChatButtonPosition>(loadInitialPosition);
  const [dragging, setDragging] = useState(false);
  const [videoFailed, setVideoFailed] = useState(false);
  const [reducedMotion, setReducedMotion] = useState<boolean>(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const dragRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
    moved: boolean;
  } | null>(null);
  const positionRef = useRef(position);
  positionRef.current = position;

  // Hormati prefers-reduced-motion (termasuk bila berubah saat aplikasi jalan).
  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return;
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (event: MediaQueryListEvent) => setReducedMotion(event.matches);
    setReducedMotion(query.matches);
    query.addEventListener?.('change', onChange);
    return () => query.removeEventListener?.('change', onChange);
  }, []);

  // Koreksi posisi di luar layar saat resize/rotasi: clamp + snap ulang.
  useEffect(() => {
    const onResize = () => {
      setPosition((prev) =>
        snapMiraChatButtonPosition(prev, window.innerWidth, window.innerHeight)
      );
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  // Jeda video saat tab/aplikasi tidak terlihat, lanjutkan saat kembali.
  useEffect(() => {
    const onVisibility = () => {
      const video = videoRef.current;
      if (!video) return;
      if (document.hidden) {
        video.pause();
      } else if (!reducedMotion) {
        void video.play().catch(() => undefined);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [reducedMotion]);

  const finishDrag = useCallback(
    (cancelled: boolean) => {
      const drag = dragRef.current;
      dragRef.current = null;
      setDragging(false);
      if (!drag) return;
      if (!drag.moved) {
        if (!cancelled) onOpen();
        return;
      }
      const snapped = snapMiraChatButtonPosition(
        positionRef.current,
        window.innerWidth,
        window.innerHeight
      );
      setPosition(snapped);
      savePosition(snapped);
    },
    [onOpen]
  );

  const handlePointerDown = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      originX: positionRef.current.x,
      originY: positionRef.current.y,
      moved: false,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      // Pointer capture tidak wajib; drag tetap jalan selama pointer di tombol.
    }
  };

  const handlePointerMove = (event: React.PointerEvent<HTMLButtonElement>) => {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    const dx = event.clientX - drag.startX;
    const dy = event.clientY - drag.startY;
    if (!drag.moved && isMiraChatButtonDrag(dx, dy)) {
      drag.moved = true;
      setDragging(true);
    }
    if (drag.moved) {
      setPosition(
        clampMiraChatButtonPosition(
          { x: drag.originX + dx, y: drag.originY + dy },
          window.innerWidth,
          window.innerHeight
        )
      );
    }
  };

  const handlePointerUp = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    finishDrag(false);
  };

  const handlePointerCancel = (event: React.PointerEvent<HTMLButtonElement>) => {
    if (dragRef.current?.pointerId !== event.pointerId) return;
    finishDrag(true);
  };

  const label = locked
    ? id
      ? 'Buka Asisten Mira AI (terkunci di paket Basic)'
      : 'Open Mira AI Assistant (locked on Basic plan)'
    : id
      ? 'Buka Asisten Mira AI'
      : 'Open Mira AI Assistant';

  const showVideo = !reducedMotion && !videoFailed;

  return (
    <button
      type="button"
      aria-label={label}
      title={id ? 'Asisten Mira AI — bisa digeser' : 'Mira AI Assistant — drag to move'}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={handlePointerCancel}
      onClick={(event) => {
        // Klik keyboard (detail 0) membuka; klik pointer sudah ditangani
        // pointerup agar geser tidak ikut membuka.
        if (event.detail === 0) onOpen();
      }}
      onContextMenu={(event) => event.preventDefault()}
      className="fixed z-[45] touch-none select-none overflow-visible rounded-full border-2 border-amber-400/70 bg-black shadow-lg shadow-black/40 outline-none focus-visible:ring-2 focus-visible:ring-amber-300"
      style={{
        left: position.x,
        top: position.y,
        width: MIRA_CHAT_BUTTON_SIZE,
        height: MIRA_CHAT_BUTTON_SIZE,
        cursor: dragging ? 'grabbing' : 'grab',
        transition: dragging ? 'none' : 'left 180ms ease, top 180ms ease',
        WebkitTouchCallout: 'none',
      }}
    >
      <span className="block h-full w-full overflow-hidden rounded-full">
        {showVideo ? (
          <video
            ref={videoRef}
            className="pointer-events-none h-full w-full object-cover"
            poster="/mira-chat-button-poster.jpg"
            autoPlay
            muted
            loop
            playsInline
            preload="auto"
            draggable={false}
            aria-hidden="true"
            onError={() => setVideoFailed(true)}
          >
            <source src="/mira-chat-button.webm" type="video/webm" />
            <source src="/mira-chat-button.mp4" type="video/mp4" />
          </video>
        ) : (
          <img
            className="pointer-events-none h-full w-full object-cover"
            src="/mira-chat-button-poster.jpg"
            alt=""
            aria-hidden="true"
            draggable={false}
          />
        )}
      </span>
      {locked && (
        <span
          aria-hidden="true"
          className="absolute -bottom-0.5 -right-0.5 flex h-5 w-5 items-center justify-center rounded-full border border-amber-400/70 bg-black text-amber-300 shadow"
        >
          <Lock className="h-3 w-3" />
        </span>
      )}
    </button>
  );
}
