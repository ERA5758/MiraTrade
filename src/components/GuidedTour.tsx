import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ChevronLeft, ChevronRight, X } from 'lucide-react';
import type { Language } from '../types/trading';

export type TourTab = 'exness' | 'terminal' | 'settings';

interface TourStep {
  /** data-tour selector target; null = kartu tengah tanpa sorotan */
  target: string | null;
  /** tab yang harus aktif agar target terlihat */
  tab: TourTab | null;
  titleId: string;
  bodyId: string;
  titleEn: string;
  bodyEn: string;
}

const STEPS: TourStep[] = [
  {
    target: null,
    tab: null,
    titleId: 'Selamat datang di MiraTrade 👋',
    bodyId:
      'Tur singkat ini mengenalkan aplikasi dalam 8 langkah. MiraTrade adalah tempat belajar dan simulasi demo dengan uang virtual — bukan uang asli. Prinsipnya: demo dulu, paham dulu, baru real.',
    titleEn: 'Welcome to MiraTrade 👋',
    bodyEn:
      'This short tour introduces the app in 8 steps. MiraTrade is for learning and demo simulation with virtual money — not real funds. Our principle: demo first, understand first, then real.',
  },
  {
    target: 'mode-switch',
    tab: 'terminal',
    titleId: 'Switch Demo | Real dan saldo demo',
    bodyId:
      'Switch Demo | Real ini selalu terlihat. Tur ini berjalan di mode Demo: saldo, ekuitas, dan P&L di bar atas adalah uang virtual untuk latihan. Pindah ke Real selalu meminta konfirmasi peringatan uang asli.',
    titleEn: 'Demo | Real switch and demo balance',
    bodyEn:
      'This Demo | Real switch is always visible. This tour runs in Demo mode: the balance, equity, and P&L above are virtual money for practice. Switching to Real always asks for a real-money risk confirmation.',
  },
  {
    target: 'nav-terminal',
    tab: 'terminal',
    titleId: 'Tab Robot Saya',
    bodyId:
      'Semua aktivitas bot demo ada di tab Robot Saya ini: chart, posisi, dan pengaturan bot. Tab Akun untuk paket dan akun, tab Pengaturan untuk notifikasi dan preferensi.',
    titleEn: 'My Bots tab',
    bodyEn:
      'All demo bot activity lives in this My Bots tab: chart, positions, and bot settings. The Account tab covers plans and accounts, Settings covers notifications and preferences.',
  },
  {
    target: 'bot-panel',
    tab: 'terminal',
    titleId: 'Mengatur dan menyalakan bot demo',
    bodyId:
      'Di panel ini: ketuk "Tambah Bot", pilih Instrumen (mis. XAUUSD atau BTCUSDT), pilih Strategi/preset (Konservatif, Optimal, atau Agresif), pilih Timeframe Bot (M1 sampai H4 — menentukan jarak grid dan sinyal masuk bot itu), atur lot kecil dulu, lalu ketuk "Aktifkan Bot Grid". Untuk mematikan, buka kartu bot yang aktif lalu pilih berhenti/matikan. Bot demo berjalan di server, jadi tetap jalan walau aplikasi ditutup.',
    titleEn: 'Setting up and starting a demo bot',
    bodyEn:
      'In this panel: tap "Add Bot", pick an Instrument (e.g. XAUUSD or BTCUSDT), choose a Strategy preset (Conservative, Optimal, or Aggressive), pick the Bot Timeframe (M1 to H4 — it sets that bot grid spacing and entry signal), start with a small lot, then tap "Activate Grid Bot". To stop it, open the active bot card and choose stop. The demo bot runs on the server, so it keeps going even when the app is closed.',
  },
  {
    target: 'chart',
    tab: 'terminal',
    titleId: 'Chart dan simbol',
    bodyId:
      'Chart ini menampilkan pergerakan harga simbol yang dipilih beserta level grid bot Anda. Ketuk nama simbol di atas chart untuk mengganti instrumen, dan pilih timeframe chart (M1, M5, M15, M30, H1, H4) sesuai gaya belajar Anda. Timeframe chart hanya untuk tampilan; bot punya timeframe sendiri di panel bot dan tidak berubah saat chart diganti.',
    titleEn: 'Chart and symbol',
    bodyEn:
      'This chart shows the selected symbol price movement plus your bot grid levels. Tap the symbol name above the chart to switch instruments, and pick a chart timeframe (M1, M5, M15, M30, H1, H4) that suits your learning style. The chart timeframe is display-only; each bot has its own timeframe in the bot panel and does not change when the chart does.',
  },
  {
    target: 'positions-ledger',
    tab: 'terminal',
    titleId: 'Pantau posisi dan riwayat',
    bodyId:
      'Di sini Anda memantau posisi yang sedang terbuka dan riwayat order yang sudah tertutup beserta hasilnya. Biasakan membaca riwayat ini untuk memahami cara bot bekerja — hasil demo bukan jaminan hasil di akun real.',
    titleEn: 'Monitor positions and history',
    bodyEn:
      'Here you monitor open positions and the history of closed orders with their results. Make a habit of reading this history to understand how the bot works — demo results do not guarantee real account results.',
  },
  {
    target: 'notif-settings',
    tab: 'settings',
    titleId: 'Nyalakan notifikasi order',
    bodyId:
      'Supaya tahu saat order tertutup walau aplikasi tertutup: nyalakan toggle Notifikasi Browser / HP, izinkan notifikasi saat diminta, lalu ketuk "Kirim notifikasi uji" untuk membuktikan push masuk ke HP Anda.',
    titleEn: 'Turn on order notifications',
    bodyEn:
      'To know when an order closes even while the app is closed: turn on the Device Push Notifications toggle, allow notifications when asked, then tap "Send test notification" to prove push reaches your phone.',
  },
  {
    target: 'nav-exness',
    tab: 'exness',
    titleId: 'Tab Akun, paket, dan selesai!',
    bodyId:
      'Tab Akun berisi status paket dan Panduan Cepat Pemula. Tur ini bisa diulang kapan saja dari Pengaturan → "Lihat tur panduan lagi". Selamat belajar — demo dulu, paham dulu, baru real. Tidak ada janji profit; pahami risikonya.',
    titleEn: 'Account tab, plans, and done!',
    bodyEn:
      'The Account tab holds your plan status and the Beginner Quick Start Guide. You can replay this tour anytime from Settings → "Replay guided tour". Happy learning — demo first, understand first, then real. No profit is promised; understand the risks.',
  },
];

interface GuidedTourProps {
  open: boolean;
  language: Language;
  onNavigate: (tab: TourTab) => void;
  onClose: (result: 'completed' | 'skipped') => void;
}

export const GuidedTour: React.FC<GuidedTourProps> = ({ open, language, onNavigate, onClose }) => {
  const isId = language === 'id';
  const [stepIndex, setStepIndex] = useState(0);
  const [rect, setRect] = useState<DOMRect | null>(null);
  const [cardAtTop, setCardAtTop] = useState(false);
  const directionRef = useRef<1 | -1>(1);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const step = STEPS[stepIndex];

  const findTarget = useCallback((): HTMLElement | null => {
    if (!step?.target) return null;
    const el = document.querySelector<HTMLElement>(`[data-tour="${step.target}"]`);
    if (!el) return null;
    // Target bisa di dalam kelompok lipat Pengaturan (menu simple):
    // buka lipatannya supaya sorotan tur tetap mengenai elemen asli.
    let ancestor: HTMLElement | null = el.parentElement;
    while (ancestor) {
      if (ancestor.tagName === 'DETAILS') (ancestor as HTMLDetailsElement).open = true;
      ancestor = ancestor.parentElement;
    }
    const r = el.getBoundingClientRect();
    if (r.width === 0 || r.height === 0) return null;
    if (window.getComputedStyle(el).display === 'none') return null;
    return el;
  }, [step]);

  const measure = useCallback(() => {
    const el = findTarget();
    if (!el) {
      setRect(null);
      return null;
    }
    const r = el.getBoundingClientRect();
    setRect((prev) =>
      prev &&
      Math.abs(prev.top - r.top) < 1 &&
      Math.abs(prev.left - r.left) < 1 &&
      Math.abs(prev.width - r.width) < 1 &&
      Math.abs(prev.height - r.height) < 1
        ? prev
        : r
    );
    return r;
  }, [findTarget]);

  // Reset ke langkah pertama setiap tur dibuka
  useEffect(() => {
    if (open) {
      directionRef.current = 1;
      setStepIndex(0);
      setRect(null);
    }
  }, [open]);

  // Pindah tab, gulir target ke area yang tidak tertutup kartu tur,
  // lalu ikuti posisinya tiap frame sampai layout stabil. Rect langkah
  // sebelumnya selalu dibersihkan dulu agar sorotan tidak meleset ke
  // elemen langkah lalu. Bila target tidak ditemukan setelah menunggu
  // render tab, kartu tampil tanpa sorotan (tidak menyesatkan).
  useEffect(() => {
    if (!open || !step) return;
    setRect(null);
    if (step.tab) onNavigate(step.tab);
    if (!step.target) {
      setCardAtTop(false);
      return;
    }
    let cancelled = false;
    let raf = 0;
    let scrolled = false;
    const startedAt = performance.now();

    const tick = () => {
      if (cancelled) return;
      const el = findTarget();
      if (el) {
        if (!scrolled) {
          scrolled = true;
          const r = el.getBoundingClientRect();
          const isFixed = window.getComputedStyle(el).position === 'fixed';
          const inBottomDock = r.top > window.innerHeight * 0.75;
          // Target di dock bawah / separuh bawah layar: kartu di atas.
          // Target lain: kartu di bawah, target digulir ke separuh atas.
          const atTop = isFixed || inBottomDock;
          setCardAtTop(atTop);
          if (!isFixed) {
            const cardH = cardRef.current?.getBoundingClientRect().height ?? 220;
            const desiredCenter = atTop
              ? Math.min(window.innerHeight - 96, cardH + 140)
              : Math.max(90, (window.innerHeight - cardH - 96) / 2);
            const delta = r.top + Math.min(r.height, 240) / 2 - desiredCenter;
            if (Math.abs(delta) > 4) {
              window.scrollTo({ top: window.scrollY + delta, behavior: 'smooth' });
            }
          }
        }
        measure();
      } else if (performance.now() - startedAt > 2500) {
        setRect(null);
        return;
      }
      raf = window.requestAnimationFrame(tick);
    };
    // Tunggu tab tujuan ter-render sebelum mencari target.
    const timer = window.setTimeout(() => {
      raf = window.requestAnimationFrame(tick);
    }, 80);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.cancelAnimationFrame(raf);
    };
    // onNavigate stabil dari parent (useCallback / setState)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, stepIndex]);

  if (!open || !step) return null;

  const isFirst = stepIndex === 0;
  const isLast = stepIndex === STEPS.length - 1;

  const goNext = () => {
    directionRef.current = 1;
    if (isLast) onClose('completed');
    else setStepIndex(stepIndex + 1);
  };
  const goBack = () => {
    directionRef.current = -1;
    if (!isFirst) setStepIndex(stepIndex - 1);
  };

  const pad = 6;
  // Sorotan dipotong ke area layar yang terlihat (target bisa lebih
  // tinggi dari layar, mis. panel bot / ledger posisi).
  const highlightStyle: React.CSSProperties | undefined = rect
    ? (() => {
        const top = Math.max(rect.top - pad, 4);
        const left = Math.max(rect.left - pad, 4);
        const right = Math.min(rect.right + pad, window.innerWidth - 4);
        const bottom = Math.min(rect.bottom + pad, window.innerHeight - 4);
        return {
          top,
          left,
          width: Math.max(right - left, 0),
          height: Math.max(bottom - top, 0),
        };
      })()
    : undefined;

  return (
    <div className="fixed inset-0 z-[60]" role="dialog" aria-modal="true" aria-label={isId ? 'Tur panduan' : 'Guided tour'}>
      {/* Lapisan gelap dengan lubang sorotan (box-shadow raksasa) */}
      {rect ? (
        <div
          className="fixed rounded-xl border-2 border-emerald-400 pointer-events-none"
          style={{ ...highlightStyle, boxShadow: '0 0 0 9999px rgba(2, 6, 17, 0.62)' }}
        />
      ) : (
        <div className="fixed inset-0 bg-[#020611]/60" />
      )}

      {/* Kartu penjelasan: di bawah (di atas dock) atau di atas bila
          targetnya di dock bawah, supaya tidak menutupi yang disorot */}
      <div
        ref={cardRef}
        className={`fixed inset-x-3 sm:inset-x-0 sm:max-w-md sm:mx-auto ${cardAtTop ? 'top-4' : 'bottom-20'}`}
      >
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#111827] shadow-2xl p-4 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                {isId ? `Langkah ${stepIndex + 1} dari ${STEPS.length}` : `Step ${stepIndex + 1} of ${STEPS.length}`}
              </div>
              <h2 className="font-display font-semibold text-sm text-slate-900 dark:text-white mt-0.5">
                {isId ? step.titleId : step.titleEn}
              </h2>
            </div>
            <button
              type="button"
              onClick={() => onClose('skipped')}
              aria-label={isId ? 'Lewati tur' : 'Skip tour'}
              className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            {isId ? step.bodyId : step.bodyEn}
          </p>

          {/* Indikator langkah */}
          <div className="flex items-center gap-1.5" aria-hidden="true">
            {STEPS.map((_, i) => (
              <span
                key={i}
                className={`h-1.5 rounded-full transition-all ${
                  i === stepIndex ? 'w-5 bg-emerald-500' : i < stepIndex ? 'w-1.5 bg-emerald-500/50' : 'w-1.5 bg-slate-300 dark:bg-slate-700'
                }`}
              />
            ))}
          </div>

          <div className="flex items-center justify-between gap-2 pt-0.5">
            <button
              type="button"
              onClick={() => onClose('skipped')}
              className="px-3 py-2 rounded-lg text-xs font-medium text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 cursor-pointer"
            >
              {isId ? 'Lewati' : 'Skip'}
            </button>
            <div className="flex items-center gap-2">
              {!isFirst && (
                <button
                  type="button"
                  onClick={goBack}
                  className="inline-flex items-center gap-1 px-3 py-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
                >
                  <ChevronLeft className="w-3.5 h-3.5" />
                  {isId ? 'Kembali' : 'Back'}
                </button>
              )}
              <button
                type="button"
                onClick={goNext}
                className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-semibold cursor-pointer"
              >
                {isLast ? (isId ? 'Selesai' : 'Finish') : isId ? 'Lanjut' : 'Next'}
                {!isLast && <ChevronRight className="w-3.5 h-3.5" />}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
