import React, { useEffect, useRef } from 'react';
import type { ActiveBot, BotConfig, Language, PlanId, ScannerJournalEntry } from '../types/trading';
import { MarketScanPanel, type ScanResult } from './MarketScanPanel';
import { ScalpingCatalog } from './ScalpingScanner';
import { EaPerformanceDashboard } from './EaPerformanceDashboard';

// Menu Katalog EA terpisah (dock bawah), bukan lagi terkubur di formulir
// bot Robot Saya. Urutan dari atas: judul, panel Scan Pasar Mira (pair +
// tombol Scan Pasar langsung terlihat, semua paket, login wajib di
// server), lalu katalog EA aktif dengan filter kategori
// Semua/Breakout/Sideways/Reversal/Penerusan Tren. Memilih kartu EA atau
// preset langsung lanjut ke formulir buat bot EA Scalping terpilih;
// tidak ada order yang dieksekusi dari halaman ini. Dashboard performa
// EA juga hanya di sini (di bawah katalog), tidak lagi campur di halaman
// Robot Saya/open market.
export const EaCatalogView: React.FC<{
  config: BotConfig;
  language: Language;
  planId: PlanId;
  scannerEntries: ScannerJournalEntry[];
  getIdToken: () => Promise<string>;
  onOpenPlans: () => void;
  onSelectEa: (next: BotConfig) => void;
  scanSymbol?: string;
  onScanSymbolChange?: (symbol: string) => void;
  activeBots?: ActiveBot[];
  onApplyDeadline?: (botIds: string[], activeUntilMs: number) => void;
  /** Hasil scan diteruskan ke App untuk penjelasan Mira di dashboard orbit. */
  onScanComplete?: (scan: ScanResult, symbol: string) => void;
  /** Panel setup EA (formulir buat bot) tampil di halaman katalog ini. */
  setupPanel?: React.ReactNode;
}> = ({ config, language, planId, scannerEntries, getIdToken, onOpenPlans, onSelectEa, scanSymbol, onScanSymbolChange, activeBots, onApplyDeadline, onScanComplete, setupPanel }) => {
  const id = language === 'id';
  const setupRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (setupPanel) setupRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [Boolean(setupPanel)]);
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <div>
        <h2 className="font-display text-lg font-bold text-amber-500">
          {id ? 'Katalog EA' : 'EA Catalog'}
        </h2>
        <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
          {id
            ? 'Scan pasar dulu, lalu ketuk kartu EA atau preset: setup-nya tetap di halaman ini. Sesudah EA aktif, bot tampil di Robot Saya. Semua paket · uji demo dulu · bukan janji profit.'
            : 'Scan first, then tap an EA card or preset: setup stays on this page. Once active, the bot appears in My Bots. All plans · demo first · no profit guarantee.'}
        </p>
      </div>

      <MarketScanPanel
        language={language}
        symbol={scanSymbol}
        onSymbolChange={onScanSymbolChange}
        activeBots={activeBots}
        onApplyDeadline={onApplyDeadline}
        onScanComplete={onScanComplete}
      />

      {setupPanel && (
        <div ref={setupRef} className="scroll-mt-4">
          <p className="mb-1.5 text-[11px] font-semibold text-amber-600 dark:text-amber-400">
            {id ? 'Setup EA di sini — sesudah aktif, bot tampil di Robot Saya.' : 'Set up the EA here — once active, it appears in My Bots.'}
          </p>
          {setupPanel}
        </div>
      )}

      <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#111827]">
        <ScalpingCatalog
          config={config}
          onChange={onSelectEa}
          language={language}
          planId={planId}
        />
      </div>

      {/* Dashboard Performa EA dilipat di bawah katalog (mockup menu
          simple); ketuk untuk membuka, fitur tidak dihilangkan. */}
      <details className="rounded-xl border border-slate-200 bg-white dark:border-slate-800 dark:bg-[#111827]">
        <summary className="cursor-pointer px-4 py-3 text-xs font-semibold text-slate-900 dark:text-slate-100">
          {id ? 'Dashboard Performa EA — dilipat, ketuk untuk buka' : 'EA Performance Dashboard — folded, tap to open'}
        </summary>
        <div className="px-3 pb-3">
          <EaPerformanceDashboard
            language={language}
            planId={planId}
            scannerEntries={scannerEntries}
            getIdToken={getIdToken}
            onOpenPlans={onOpenPlans}
          />
        </div>
      </details>
    </div>
  );
};
