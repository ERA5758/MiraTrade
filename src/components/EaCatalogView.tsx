import React from 'react';
import type { ActiveBot, BotConfig, Language, PlanId, ScannerJournalEntry } from '../types/trading';
import { MarketScanPanel } from './MarketScanPanel';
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
}> = ({ config, language, planId, scannerEntries, getIdToken, onOpenPlans, onSelectEa, scanSymbol, onScanSymbolChange, activeBots, onApplyDeadline }) => {
  const id = language === 'id';
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4">
      <div>
        <h2 className="font-display text-lg font-bold text-slate-900 dark:text-slate-50">
          {id ? 'Katalog EA' : 'EA Catalog'}
        </h2>
        <p className="mt-0.5 text-[11px] leading-snug text-slate-500 dark:text-slate-400">
          {id
            ? 'Scan pasar dulu, lalu ketuk kartu EA untuk lanjut buat bot EA Scalping terpilih. Semua paket · uji demo dulu · bukan janji profit.'
            : 'Scan the market first, then tap an EA card to continue creating a bot with that EA. All plans · demo first · no profit guarantee.'}
        </p>
      </div>

      <MarketScanPanel
        language={language}
        symbol={scanSymbol}
        onSymbolChange={onScanSymbolChange}
        activeBots={activeBots}
        onApplyDeadline={onApplyDeadline}
      />

      <div className="rounded-xl border border-slate-200 bg-white p-3 dark:border-slate-800 dark:bg-[#111827]">
        <ScalpingCatalog
          config={config}
          onChange={onSelectEa}
          language={language}
          planId={planId}
        />
      </div>

      <EaPerformanceDashboard
        language={language}
        planId={planId}
        scannerEntries={scannerEntries}
        getIdToken={getIdToken}
        onOpenPlans={onOpenPlans}
      />
    </div>
  );
};
