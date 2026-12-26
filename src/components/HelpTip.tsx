// Pola UI bersih MiraTrade: tanda tanya (?) kecil yang membuka bottom sheet
// berisi penjelasan panjang, supaya layar utama tetap ringkas.
// Satu komponen bersama agar mudah disalin ke aplikasi lain.

import React from 'react';
import { HelpCircle, X } from 'lucide-react';
import type { HelpTopic } from './helpContent';

export const HelpTip: React.FC<{
  topic: HelpTopic;
  label?: string;
  className?: string;
}> = ({ topic, label, className = '' }) => {
  const [open, setOpen] = React.useState(false);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const ariaLabel = label || `Penjelasan: ${topic.title}`;

  React.useEffect(() => {
    if (!open) return;
    closeRef.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open]);

  return (
    <>
      <button
        type="button"
        aria-label={ariaLabel}
        title={ariaLabel}
        aria-haspopup="dialog"
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
        }}
        className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-slate-400 transition-colors hover:bg-amber-500/15 hover:text-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-500/60 ${className}`}
      >
        <HelpCircle className="h-4 w-4" aria-hidden="true" />
      </button>
      {open && (
        <div
          className="fixed inset-0 z-[95] flex items-end justify-center bg-black/70 sm:items-center sm:p-4"
          role="dialog"
          aria-modal="true"
          aria-label={topic.title}
          onClick={() => setOpen(false)}
        >
          <div
            className="max-h-[82dvh] w-full max-w-lg overflow-y-auto rounded-t-2xl border border-amber-500/30 bg-[#0B0F17] p-4 pb-[max(1rem,env(safe-area-inset-bottom))] text-slate-100 shadow-2xl sm:rounded-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <h3 className="text-sm font-bold text-amber-300">{topic.title}</h3>
              <button
                ref={closeRef}
                type="button"
                aria-label="Tutup penjelasan"
                onClick={() => setOpen(false)}
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-slate-700 text-slate-300 focus:outline-none focus:ring-2 focus:ring-amber-500/60"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>
            <ul className="mt-2 space-y-1.5">
              {topic.points.map((point, i) => (
                <li key={i} className="flex gap-2 text-[12px] leading-relaxed text-slate-300">
                  <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-amber-400" aria-hidden="true" />
                  <span>{point}</span>
                </li>
              ))}
            </ul>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="mt-4 w-full rounded-lg bg-amber-500 py-2.5 text-sm font-bold text-black transition-colors hover:bg-amber-400 focus:outline-none focus:ring-2 focus:ring-amber-300"
            >
              Paham
            </button>
          </div>
        </div>
      )}
    </>
  );
};
