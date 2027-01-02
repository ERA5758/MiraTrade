// ---------------------------------------------------------------------------
// EA scalping preset + Mira AI Scanner Pro (27 Des 2026).
// Ichimoku Kumo Scalp dinonaktifkan 31 Des 2026 (backtest negatif):
// tidak bisa dipilih baru dan tidak entry baru; posisi lama tidak ditutup paksa.
//
// Modul murni bersama: dipakai engine demo server, klien real, backtest,
// pratinjau chart, pop-up scanner, dan snapshot WhatsApp supaya logika
// sinyalnya satu, tidak bercabang per jalur.
//
// Keputusan pengguna:
// - EA aktif terbuka untuk SEMUA paket (tidak dikunci Basic/Advanced/Pro).
// - Mira AI Scanner hanya paket Pro, berjalan sebelum EA membuka posisi.
// - Desain gambar B Lengkap saja: chart anotasi lengkap digambar sistem
//   secara terukur dari data candle (trendline swing, support/resistance,
//   indikator EA, pola hanya bila terdeteksi aturan, Entry/SL/TP).
// - Skor scanner = skor kualitas sinyal, BUKAN peluang menang.
// ---------------------------------------------------------------------------

import type {
  BotConfig,
  Candle,
  ChartAnnotation,
  EntryFilter,
  NewsEvent,
  PlanId,
  ScannerCheck,
  ScannerJournalEntry,
  ScannerMode,
  ScalpingStrategyId,
  Timeframe,
} from '../types/trading.ts';
import {
  computeADXSeries,
  computeATRSeries,
  computeBollingerSeries,
  computeCCISeries,
  computeDonchianSeries,
  computeEMA,
  computeIchimokuSeries,
  computeKeltnerSeries,
  computeMACDSeries,
  computeRSISeries,
  computeStochasticSeries,
  computeSupertrendSeries,
  type IchimokuSeries,
} from './indicators.ts';
import { doesNewsAffectSymbol } from './gridEngine.ts';

export type ScalpingSession = 'ASIA' | 'LONDON' | 'NEW_YORK' | 'NY_OPEN' | 'NIGHT';

export interface ScalpingPreset {
  id: ScalpingStrategyId;
  name: string;
  category: string;
  riskLabel: string;
  /** 1 rendah, 2 sedang, 3 tinggi. */
  riskLevel: 1 | 2 | 3;
  description: string;
  howItWorks: string;
  weakness: string;
  defaultSymbol: string;
  defaultTimeframe: Timeframe;
  sessionLabel: string;
  sessions: ScalpingSession[];
  maxTradesPerDay: number;
  cooldownAfterLossMs: number;
  slAtrMult: number;
  tpR: number;
  indicatorLabel: string;
  /** 'TREND' mati saat sideways, 'REVERSION' mati saat tren kuat. */
  regime: 'TREND' | 'BREAKOUT' | 'REVERSION';
  /** Batas spread keras preset (poin); guardrail memakai yang lebih ketat dari batas bot. */
  maxSpreadPointsCap?: number;
  /** Label backtest jujur (periode, PF, DD, jumlah trade) untuk kartu katalog. */
  backtestLabel?: string;
  /**
   * EA baru yang baru lolos backtest: katalog + forward test demo saja.
   * Autopilot (termasuk Real yang sedang menyala) tidak boleh
   * mengaktifkannya sampai bukti forward test cukup.
   */
  forwardTestOnly?: boolean;
  /**
   * Shadow forward demo (persetujuan pengguna 2 Jan 2027 khusus
   * Mira Gold Breakout SR): hanya forward test demo SISTEM server yang
   * boleh mengevaluasi/entry. Tetap disabled untuk katalog pengguna,
   * bot demo/real pengguna, dan Autopilot (termasuk Real).
   */
  shadowForward?: boolean;
  /** EA dinonaktifkan: hilang dari katalog, engine menolak entry baru. */
  disabled?: boolean;
  disabledReason?: string;
}

export const SCALPING_PRESETS: ScalpingPreset[] = [
  {
    id: 'EMA_PULLBACK', name: 'Mira EMA Pullback', category: 'Penerusan Tren',
    riskLabel: 'Sedang-rendah', riskLevel: 1,
    description: 'Mengikuti tren yang sudah terbentuk, menunggu harga mundur sebentar ke EMA 20 lalu masuk lagi searah tren. Paling mudah dipahami pemula.',
    howItWorks: 'Tren naik: EMA 20 di atas EMA 50 dan harga di atas EMA 200. BUY bila harga menyentuh EMA 20 lalu candle ditutup naik kembali di atasnya. SELL kebalikannya. RSI menyaring harga yang sudah terlalu jenuh.',
    weakness: 'Sering salah sinyal saat pasar sideways karena EMA berpotongan bolak-balik.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M5', sessionLabel: 'London & New York',
    sessions: ['LONDON', 'NEW_YORK'], maxTradesPerDay: 6, cooldownAfterLossMs: 15 * 60_000,
    slAtrMult: 1, tpR: 1.2, indicatorLabel: 'EMA 20/50/200 + RSI(14)', regime: 'TREND',
  },
  {
    id: 'SUPERTREND_MOMENTUM', name: 'Mira Supertrend Momentum', category: 'Penerusan Tren',
    riskLabel: 'Sedang', riskLevel: 2,
    description: 'Entry saat Supertrend berbalik arah dan momentum cukup kuat menurut ADX. Sinyalnya tegas, tidak terlalu sering.',
    howItWorks: 'BUY bila Supertrend berbalik naik dan ADX di atas 25. SELL bila berbalik turun dan ADX di atas 25. ADX di bawah 20 berarti belum ada tren jelas, EA diam.',
    weakness: 'Entry agak terlambat karena menunggu konfirmasi; di pasar sideways garisnya berbalik berulang.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M5', sessionLabel: 'London & New York',
    sessions: ['LONDON', 'NEW_YORK'], maxTradesPerDay: 5, cooldownAfterLossMs: 15 * 60_000,
    slAtrMult: 1.2, tpR: 1.5, indicatorLabel: 'Supertrend(10,3) + ADX(14)', regime: 'TREND',
  },
  {
    id: 'ICHIMOKU_KUMO', name: 'Mira Ichimoku Kumo Scalp', category: 'Penerusan Tren',
    riskLabel: 'Sedang', riskLevel: 2,
    description: 'Hanya membeli di atas awan Kumo dan hanya menjual di bawah awan, dengan konfirmasi Tenkan/Kijun dan Chikou.',
    howItWorks: 'BUY bila Tenkan memotong Kijun ke atas, harga di atas Kumo, dan Chikou bebas. SELL kebalikannya. Harga di dalam Kumo berarti arah belum jelas, tidak entry.',
    weakness: 'Jumlah trade lebih sedikit dan tampilannya rumit bagi pemula.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M5', sessionLabel: 'London & New York',
    sessions: ['LONDON', 'NEW_YORK'], maxTradesPerDay: 4, cooldownAfterLossMs: 20 * 60_000,
    slAtrMult: 1, tpR: 1.3, indicatorLabel: 'Ichimoku Tenkan(9) × Kijun(26), Harga vs Kumo', regime: 'TREND',
    disabled: true,
    disabledReason: 'Dinonaktifkan 31 Des 2026: backtest XAUUSD M5 setahun negatif (658 trade, WR 42,9%, avgR -0,071). Bot lama tidak entry baru; posisi terbuka tidak ditutup paksa.',
  },
  {
    id: 'BOLLINGER_SQUEEZE', name: 'Mira Bollinger Squeeze Breakout', category: 'Breakout',
    riskLabel: 'Sedang-tinggi', riskLevel: 3,
    description: 'Menunggu Bollinger Band menyempit saat pasar tenang, lalu masuk mengikuti arah penembusan band.',
    howItWorks: 'Lebar band termasuk tersempit dalam 50 candle terakhir, lalu candle ditutup menembus band atas/bawah sementara ATR membesar.',
    weakness: 'Breakout palsu cukup sering, terutama saat berita. Filter spread dan berita wajib aktif.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M5', sessionLabel: 'Awal London & New York',
    sessions: ['LONDON', 'NEW_YORK'], maxTradesPerDay: 4, cooldownAfterLossMs: 20 * 60_000,
    slAtrMult: 0.9, tpR: 1.5, indicatorLabel: 'Bollinger(20,2) squeeze + ATR(14)', regime: 'BREAKOUT',
  },
  {
    id: 'DONCHIAN_BREAKOUT', name: 'Mira Donchian Breakout', category: 'Breakout',
    riskLabel: 'Sedang', riskLevel: 2,
    description: 'Mengikuti penembusan harga tertinggi/terendah 20 candle searah tren besar EMA 200. Sangat sederhana dan objektif.',
    howItWorks: 'BUY bila candle ditutup menembus high 20 candle sebelumnya dan harga di atas EMA 200. SELL kebalikannya.',
    weakness: 'Entry terasa terlambat dan bisa rugi kecil beruntun saat harga bolak-balik menembus batas.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M5', sessionLabel: 'London & New York',
    sessions: ['LONDON', 'NEW_YORK'], maxTradesPerDay: 5, cooldownAfterLossMs: 15 * 60_000,
    slAtrMult: 1, tpR: 1.5, indicatorLabel: 'Donchian(20) + EMA 200', regime: 'BREAKOUT',
  },
  {
    id: 'LONDON_BREAKOUT', name: 'Mira London Breakout', category: 'Breakout',
    riskLabel: 'Sedang', riskLevel: 2,
    description: 'Menandai range sesi Asia yang tenang, lalu mengikuti arah harga keluar saat sesi London dibuka.',
    howItWorks: 'Range Asia pukul 06.00-14.00 WIB dicatat. BUY/SELL bila candle awal London ditutup menembus batas range. Range Asia terlalu lebar berarti gerakan sudah terjadi, EA tidak entry.',
    weakness: 'Penembusan pertama kadang hanya jebakan sebelum harga berbalik.',
    defaultSymbol: 'EURUSD', defaultTimeframe: 'M5', sessionLabel: 'Awal sesi London',
    sessions: ['LONDON'], maxTradesPerDay: 2, cooldownAfterLossMs: 30 * 60_000,
    slAtrMult: 1, tpR: 1.5, indicatorLabel: 'Range sesi Asia + breakout London', regime: 'BREAKOUT',
  },
  {
    id: 'VWAP_REVERSION', name: 'Mira VWAP Reversion', category: 'Sideways',
    riskLabel: 'Sedang', riskLevel: 2,
    description: 'Harga yang menjauh terlalu jauh dari VWAP sering kembali mendekat. EA mencari momen kelelahan itu menuju VWAP.',
    howItWorks: 'SELL bila harga jauh di atas VWAP, RSI jenuh beli, lalu candle penolakan turun. BUY kebalikannya. Hanya aktif saat ADX rendah.',
    weakness: 'Berbahaya melawan tren kuat karena harga bisa terus menjauh dari VWAP.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M5', sessionLabel: 'London & New York',
    sessions: ['LONDON', 'NEW_YORK'], maxTradesPerDay: 6, cooldownAfterLossMs: 15 * 60_000,
    slAtrMult: 0.8, tpR: 1, indicatorLabel: 'VWAP sesi + RSI(14) + ADX(14)', regime: 'REVERSION',
  },
  {
    id: 'RANGE_STOCHASTIC', name: 'Mira Range Stochastic', category: 'Sideways',
    riskLabel: 'Sedang-rendah', riskLevel: 1,
    description: 'Membeli di dekat batas bawah range dan menjual di dekat batas atas saat Stochastic berbalik. Tidak mengejar harga di tengah.',
    howItWorks: 'Batas range dari Donchian 20. BUY dekat batas bawah saat Stochastic naik dari bawah 20. SELL dekat batas atas saat Stochastic turun dari atas 80. Hanya saat ADX rendah.',
    weakness: 'Satu breakout besar bisa menghapus beberapa kemenangan kecil; SL dan penghentian range jebol wajib.',
    defaultSymbol: 'EURUSD', defaultTimeframe: 'M5', sessionLabel: 'Asia & awal London',
    sessions: ['ASIA', 'LONDON'], maxTradesPerDay: 6, cooldownAfterLossMs: 15 * 60_000,
    slAtrMult: 0.7, tpR: 1, indicatorLabel: 'Donchian(20) + Stochastic(14) + ADX(14)', regime: 'REVERSION',
  },
  {
    id: 'MACD_ZERO', name: 'Mira MACD Zero Momentum', category: 'Penerusan Tren',
    riskLabel: 'Sedang', riskLevel: 2,
    description: 'Hanya mengambil perpotongan MACD yang searah posisi terhadap garis nol dan searah tren besar EMA 200.',
    howItWorks: 'BUY bila MACD di atas garis nol, garis MACD memotong signal ke atas, harga di atas EMA 200. SELL kebalikannya.',
    weakness: 'MACD indikator lambat, entry tidak di titik paling awal gerakan.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M5', sessionLabel: 'London & New York',
    sessions: ['LONDON', 'NEW_YORK'], maxTradesPerDay: 5, cooldownAfterLossMs: 15 * 60_000,
    slAtrMult: 1, tpR: 1.3, indicatorLabel: 'MACD(12,26,9) garis nol + EMA 200', regime: 'TREND',
  },
  {
    id: 'KELTNER_PULLBACK', name: 'Mira Keltner Pullback', category: 'Penerusan Tren',
    riskLabel: 'Sedang', riskLevel: 2,
    description: 'Seperti EMA Pullback tetapi salurannya memakai ATR, jadi lebarnya menyesuaikan volatilitas. Adaptif untuk emas.',
    howItWorks: 'Tren naik: garis tengah Keltner miring ke atas, harga di atas EMA 200, mundur ke garis tengah lalu candle ditutup naik lagi. SELL kebalikannya.',
    weakness: 'Mirip EMA Pullback; jangan jalankan keduanya di pair sama tanpa sadar risiko gabungan.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M5', sessionLabel: 'London & New York',
    sessions: ['LONDON', 'NEW_YORK'], maxTradesPerDay: 6, cooldownAfterLossMs: 15 * 60_000,
    slAtrMult: 1, tpR: 1.2, indicatorLabel: 'Keltner(20,2) + EMA 200', regime: 'TREND',
  },
  {
    id: 'CCI_EXTREME', name: 'Mira CCI Extreme Reversal', category: 'Reversal',
    riskLabel: 'Tinggi', riskLevel: 3,
    description: 'Mencari harga yang bergerak terlalu cepat sampai CCI ekstrem, lalu mengambil reversal pendek saat tenaga habis. Paling agresif.',
    howItWorks: 'SELL bila CCI melewati +100 lalu turun kembali ke bawah +100 dengan candle penolakan di resistance. BUY kebalikannya. Mati saat ADX sangat tinggi.',
    weakness: 'Paling mudah terkena noise, spread, dan slippage, terutama di M1.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M5', sessionLabel: 'London & New York',
    sessions: ['LONDON', 'NEW_YORK'], maxTradesPerDay: 8, cooldownAfterLossMs: 10 * 60_000,
    slAtrMult: 0.7, tpR: 1, indicatorLabel: 'CCI(20) ekstrem + Donchian(20)', regime: 'REVERSION',
  },
  {
    id: 'NY_OPENING_RANGE', name: 'Mira New York Opening Range', category: 'Breakout',
    riskLabel: 'Sedang-tinggi', riskLevel: 3,
    description: 'Mencatat high/low 30 menit pertama pembukaan pasar Amerika, lalu mengikuti penembusannya. Pas untuk yang aktif malam WIB.',
    howItWorks: 'Range pembukaan Amerika dicatat otomatis mengikuti daylight saving. BUY/SELL bila candle M5 ditutup menembus batas range. Range terlalu lebar berarti tidak entry.',
    weakness: 'Gerakan awal bisa sangat liar karena berita Amerika sering dirilis di jam itu.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M5', sessionLabel: 'Pembukaan Amerika',
    sessions: ['NY_OPEN'], maxTradesPerDay: 2, cooldownAfterLossMs: 30 * 60_000,
    slAtrMult: 1, tpR: 1.5, indicatorLabel: 'Opening range Amerika 30 menit', regime: 'BREAKOUT',
  },
  {
    id: 'GRID_MICRO', name: 'Mira GRID Micro Scalping', category: 'Sideways',
    riskLabel: 'Tinggi', riskLevel: 3,
    description: 'Varian GRID jarak rapat khusus scalping pasar sideways: masuk bertahap maksimal 4 level lot sama saat harga bergerak melawan, lalu keluar bersama di target basket. Bukan martingale — lot tidak pernah naik.',
    howItWorks: 'Hanya saat ADX rendah dan harga menjauh dari VWAP/range tengah: BUY grid bila harga di bawah VWAP, SELL grid bila di atas. Level berikutnya dibuka tiap harga bergerak melawan sekitar 0,35 ATR, maksimal 4 level lot sama. Semua level berbagi satu SL keseluruhan 2,2 ATR dari entry awal dan satu TP basket 0,55 ATR, plus time-stop 12 jam.',
    weakness: 'Kelemahan utama: tren kuat satu arah. Harga yang terus menjauh akan mengisi semua level lalu menyentuh SL keseluruhan sekaligus, jadi satu siklus rugi bisa lebih besar dari EA 1 posisi. Mati saat ADX naik, berita besar, dan di luar sesi London/New York.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M5', sessionLabel: 'London & New York',
    sessions: ['LONDON', 'NEW_YORK'], maxTradesPerDay: 4, cooldownAfterLossMs: 30 * 60_000,
    slAtrMult: 2.2, tpR: 0.25, indicatorLabel: 'Grid micro 4 level + VWAP + Donchian(20) + ADX(14)', regime: 'REVERSION',
  },
  {
    id: 'RANGE_REJECTION_SIDEWAYS', name: 'Mira Range Rejection Sideways', category: 'Sideways',
    riskLabel: 'Sedang', riskLevel: 2,
    description: 'EA ke-14: membeli penolakan di support / menjual penolakan di resistance range 48 candle saat pasar sideways (ADX<20), target tengah range. Backtest awal NEGATIF — uji demo/forward dulu, bukan janji profit.',
    howItWorks: 'Range support/resistance dari 48 candle sebelum candle sinyal, lebar 2–8×ATR(14), ADX(14)<20. BUY bila candle menyentuh zona 15% terbawah, sumbu bawah ≥50% range candle, dan close kembali di dalam range dekat tepi bawah; SELL cerminannya di tepi atas. SL 0,3 ATR di luar tepi range, TP tengah range. Close kuat di luar range = breakout, tidak entry. Maks 3 trade/hari, 1 posisi.',
    weakness: 'Backtest awal negatif (XAUUSD M5, TP tengah range): n=137, WR 24,8%, avgR −0,256, PF 0,69, maxDD 49,13R; out-of-sample avgR −0,541. SL tipis 0,3 ATR di luar tepi mudah tersapu retest noise sebelum harga ke tengah range. Uji demo/forward dulu sebelum real; ini bukan janji profit.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M5', sessionLabel: 'Asia, London & New York',
    sessions: ['ASIA', 'LONDON', 'NEW_YORK'], maxTradesPerDay: 3, cooldownAfterLossMs: 30 * 60_000,
    slAtrMult: 0.3, tpR: 1, indicatorLabel: 'Range 48 candle + rejection + ADX(14)', regime: 'REVERSION',
  },
  {
    id: 'GOLD_BREAKOUT_SR', name: 'Mira Gold Breakout SR', category: 'Breakout',
    riskLabel: 'Sedang', riskLevel: 2,
    description: 'Breakout support/resistance swing emas di H1: hanya entry sesudah candle H1 ditutup menembus level 24 candle sebelumnya dengan badan kuat, bukan mengejar sumbu. Uji demo/forward dulu, bukan janji profit.',
    howItWorks: 'Resistance/support dari high/low 24 candle H1 sebelum candle sinyal. BUY bila candle ditutup di atas resistance + 0,1 ATR, body minimal 50% range candle, ADX minimal 18, dan harga di atas EMA 200. SELL cerminannya. SL di balik level yang ditembus (0,6–1,5 ATR), TP 1,5R, maks 2 trade/hari, 1 posisi, tanpa grid/martingale.',
    weakness: 'Breakout emas sering palsu di sekitar berita besar; konfirmasi close membuat entry lebih terlambat dari pending order. Label backtest ada di kartu; hasil masa lalu bukan janji.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'H1', sessionLabel: 'London & New York',
    sessions: ['LONDON', 'NEW_YORK'], maxTradesPerDay: 2, cooldownAfterLossMs: 30 * 60_000,
    slAtrMult: 1.2, tpR: 1.5, indicatorLabel: 'Swing S/R 24 H1 + EMA 200 + ADX(14)', regime: 'BREAKOUT',
    maxSpreadPointsCap: 35, forwardTestOnly: true, shadowForward: true,
    backtestLabel: 'Backtest Dukascopy XAUUSD H1 10 Des 2025–9 Des 2026: 118 trade, WR 41,5%, PF 1,107, avgR +0,062, maxDD 15,6% (risiko 1%/trade); out-of-sample PF 0,63. Tidak lolos gerbang katalog (PF>1,15), bukan janji profit.',
    disabled: true,
    disabledReason: 'Tidak masuk katalog 2 Jan 2027: backtest setahun PF 1,107 di bawah gerbang 1,15 dan out-of-sample negatif (33 trade, PF 0,63, avgR −0,263). Sejak 2 Jan 2027 hanya shadow forward demo sistem server untuk mengumpulkan bukti data baru; pengguna dan Autopilot tidak bisa mengaktifkannya.',
  },
  {
    id: 'NIGHT_SCALPER', name: 'Mira Night Scalper', category: 'Sideways',
    riskLabel: 'Sedang', riskLevel: 2,
    description: 'Mean-reversion sesi tenang sesudah rollover Amerika (sekitar 04.00–07.00 WIB): membeli kejenuhan jual / menjual kejenuhan beli di EURUSD saat pasar mendatar. Uji demo/forward dulu, bukan janji profit.',
    howItWorks: 'Hanya sesi malam tenang, ADX di bawah 20. BUY bila candle sebelumnya ditutup di bawah Bollinger bawah lalu candle ini ditutup kembali ke dalam band dengan RSI di bawah 35 dan berbalik naik. SELL cerminannya di band atas. TP 1R menuju arah garis tengah Bollinger, SL 1–2 ATR di luar ekstrem (skala M15 supaya target tidak dimakan spread malam), maks 3 trade/hari, 1 posisi, tanpa grid/martingale. Spread dibatasi keras 15 poin karena spread malam bisa melebar.',
    weakness: 'Risiko utama spread malam Exness Standard yang melebar dan gerakan tren Asia yang tiba-tiba; target kecil mudah dimakan spread. Label backtest ada di kartu; hasil masa lalu bukan janji.',
    defaultSymbol: 'EURUSD', defaultTimeframe: 'M15', sessionLabel: 'Malam tenang sesudah rollover (±04.00–07.00 WIB)',
    sessions: ['NIGHT'], maxTradesPerDay: 3, cooldownAfterLossMs: 30 * 60_000,
    slAtrMult: 1.5, tpR: 1, indicatorLabel: 'Bollinger(20,2) + RSI(14) + ADX(14)', regime: 'REVERSION',
    maxSpreadPointsCap: 15, forwardTestOnly: true,
    backtestLabel: 'Backtest Dukascopy EURUSD 10 Des 2025–9 Des 2026: versi M15 hanya 1 trade setahun (sinyal terlalu jarang), versi M5 awal 9 trade PF 0. Data/frekuensi tidak cukup, tidak lolos gerbang katalog, bukan janji profit.',
    disabled: true,
    disabledReason: 'Tidak masuk katalog 2 Jan 2027: sinyal terlalu jarang di satu pair (EURUSD M15 hanya 1 trade setahun; M5 awal 9 trade, PF 0, avgR −1,78 karena SL sekecil biaya spread malam). Perlu desain multi-pair/data baru sebelum diuji lagi; tidak ada entry baru.',
  },
  {
    id: 'GOLD_SINGLE_SCALPER', name: 'Mira Gold Single Scalper', category: 'Breakout',
    riskLabel: 'Sedang-tinggi', riskLevel: 3,
    description: 'Scalper emas M15 satu posisi saja: mengikuti penembusan range mikro 12 candle searah EMA 20/50 dengan momentum terkonfirmasi, jeda jam rollover karena hanya sesi London/New York. Uji demo/forward dulu, bukan janji profit.',
    howItWorks: 'BUY bila candle M15 ditutup menembus high 12 candle sebelumnya, EMA 20 di atas EMA 50, ADX minimal 20, body minimal 55% range, RSI 55–75. SELL cerminannya. SL di balik level mikro (0,5–1,1 ATR), TP 1,2R, maks 4 trade/hari, 1 posisi, tanpa grid/martingale/hedging.',
    weakness: 'M15 emas berisik: penembusan mikro sering berbalik, dan spread/slippage memakan target 1,2R. Label backtest ada di kartu; hasil masa lalu bukan janji.',
    defaultSymbol: 'XAUUSD', defaultTimeframe: 'M15', sessionLabel: 'London & New York',
    sessions: ['LONDON', 'NEW_YORK'], maxTradesPerDay: 4, cooldownAfterLossMs: 20 * 60_000,
    slAtrMult: 0.9, tpR: 1.2, indicatorLabel: 'Range mikro 12 M15 + EMA 20/50 + RSI/ADX', regime: 'BREAKOUT',
    maxSpreadPointsCap: 35, forwardTestOnly: true,
    backtestLabel: 'Backtest Dukascopy XAUUSD M15 10 Des 2025–9 Des 2026: 332 trade, WR 39,2%, PF 0,79, avgR −0,136, maxDD 46,1% (risiko 1%/trade). Tidak lolos gerbang katalog, bukan janji profit.',
    disabled: true,
    disabledReason: 'Tidak masuk katalog 2 Jan 2027: backtest setahun negatif (332 trade, PF 0,79, avgR −0,136, maxDD 46,1% pada risiko 1%/trade). Prototipe disimpan; tidak ada entry baru.',
  },
];


export const SCALPING_STRATEGY_IDS = SCALPING_PRESETS.map((p) => p.id);

/** EA yang masih boleh dipilih dan entry baru (katalog pengguna). */
export const ACTIVE_SCALPING_PRESETS = SCALPING_PRESETS.filter((p) => !p.disabled);

export function isScalpingStrategyDisabled(id: unknown): boolean {
  return SCALPING_PRESETS.some((p) => p.id === id && p.disabled);
}

/** EA baru forward-test saja: Autopilot tidak boleh mengaktifkannya. */
export function isForwardTestOnlyStrategy(id: unknown): boolean {
  return SCALPING_PRESETS.some((p) => p.id === id && p.forwardTestOnly);
}

/** EA shadow forward demo sistem (bukan katalog, bukan untuk pengguna). */
export const SHADOW_FORWARD_PRESETS = SCALPING_PRESETS.filter(
  (p) => p.shadowForward
);

/** Semua EA yang dievaluasi forward test demo sistem: katalog + shadow. */
export const FORWARD_TEST_PRESETS = [
  ...ACTIVE_SCALPING_PRESETS,
  ...SHADOW_FORWARD_PRESETS,
];

export function isShadowForwardStrategy(id: unknown): boolean {
  return SCALPING_PRESETS.some((p) => p.id === id && p.shadowForward);
}

/**
 * Kriteria evaluasi shadow yang dinyatakan di muka (2 Jan 2027):
 * dinilai ulang hanya sesudah 30 trade tertutup shadow ATAU 60 hari
 * sejak shadow mulai, mana yang lebih dulu. Lolos katalog hanya bila
 * PF shadow > 1,15, avgR positif, dan drawdown kurva R < 25R
 * (setara 25% pada risiko 1%/trade seperti sizing backtest).
 * Sebelum kriteria tercapai tidak ada promosi katalog.
 */
export const SHADOW_EVALUATION_CRITERIA = {
  minClosedTrades: 30,
  maxDays: 60,
  minProfitFactor: 1.15,
  maxDrawdownR: 25,
} as const;

export function isScalpingStrategyId(raw: unknown): raw is ScalpingStrategyId {
  return typeof raw === 'string' && (SCALPING_STRATEGY_IDS as string[]).includes(raw);
}

export function scalpingPreset(id: unknown): ScalpingPreset {
  return SCALPING_PRESETS.find((p) => p.id === id) || SCALPING_PRESETS[0];
}

export function normalizeScannerMode(raw: unknown): ScannerMode {
  return raw === 'INFO' || raw === 'APPROVAL' ? raw : 'FILTER';
}

// --- Filter entry EA breakout (pilihan pengguna, bawaan tanpa filter) ------

/** 4 EA breakout yang mendukung filter entry pilihan pengguna. */
export const BREAKOUT_STRATEGY_IDS: ScalpingStrategyId[] = [
  'BOLLINGER_SQUEEZE',
  'DONCHIAN_BREAKOUT',
  'LONDON_BREAKOUT',
  'NY_OPENING_RANGE',
];

export function isBreakoutStrategyId(raw: unknown): boolean {
  return typeof raw === 'string' && (BREAKOUT_STRATEGY_IDS as string[]).includes(raw);
}

export function normalizeEntryFilter(raw: unknown): EntryFilter {
  return raw === 'rejection' || raw === 'fvg' || raw === 'momentum' ? raw : 'none';
}

export interface EntryFilterOption {
  id: EntryFilter;
  label: string;
  labelEn: string;
  description: string;
  descriptionEn: string;
}

/**
 * Pilihan filter entry untuk UI konfigurasi EA breakout. Penjelasan
 * apa adanya tanpa klaim hasil: filter menunda/menyaring entry, jumlah
 * trade bisa jauh lebih sedikit dan hasil bisa lebih baik atau lebih
 * buruk tergantung pasar.
 */
export const ENTRY_FILTER_OPTIONS: EntryFilterOption[] = [
  {
    id: 'none',
    label: 'Tanpa filter',
    labelEn: 'No filter',
    description: 'Entry langsung saat candle ditutup menembus level breakout (perilaku bawaan).',
    descriptionEn: 'Enter immediately when a candle closes through the breakout level (default).',
  },
  {
    id: 'rejection',
    label: 'Retest + Rejection',
    labelEn: 'Retest + Rejection',
    description:
      'Tunggu harga kembali menyentuh area level breakout (maks 12 candle), lalu candle penolakan searah breakout. Entry lebih sabar, sinyal yang tidak retest dilewati.',
    descriptionEn:
      'Wait for price to return to the breakout level (max 12 candles), then a rejection candle in the breakout direction. More patient entries; breakouts without a retest are skipped.',
  },
  {
    id: 'fvg',
    label: 'FVG searah',
    labelEn: 'Directional FVG',
    description:
      'Tunggu harga masuk kembali ke Fair Value Gap searah breakout (maks 12 candle). Breakout tanpa FVG atau tanpa retest dilewati.',
    descriptionEn:
      'Wait for price to re-enter a Fair Value Gap in the breakout direction (max 12 candles). Breakouts without an FVG or retest are skipped.',
  },
  {
    id: 'momentum',
    label: 'Konfirmasi momentum',
    labelEn: 'Momentum confirmation',
    description:
      'Hanya entry bila candle breakout berbadan kuat (body ≥60% range) dan RSI searah (≥55 untuk BUY, ≤45 untuk SELL). Breakout lemah dilewati.',
    descriptionEn:
      'Only enter when the breakout candle has a strong body (≥60% of its range) and RSI agrees (≥55 for BUY, ≤45 for SELL). Weak breakouts are skipped.',
  },
];

export function entryFilterLabel(raw: unknown): string {
  const filter = normalizeEntryFilter(raw);
  return ENTRY_FILTER_OPTIONS.find((o) => o.id === filter)?.label || 'Tanpa filter';
}

/** Scanner hanya paket Pro; EA aktifnya sendiri bebas semua paket. */
export function scannerAllowedForPlan(planId: PlanId | string | null | undefined): boolean {
  return String(planId || '').toUpperCase() === 'PRO';
}

// --- Sesi pasar dengan zona waktu asli (DST London/New York otomatis) ---

const zonedFormatters = new Map<string, Intl.DateTimeFormat>();
function zonedParts(timeZone: string, ms: number): { dateKey: string; minutes: number } {
  let fmt = zonedFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hour12: false,
    });
    zonedFormatters.set(timeZone, fmt);
  }
  const parts = fmt.formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  const hour = Number(get('hour')) % 24;
  return {
    dateKey: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: hour * 60 + Number(get('minute')),
  };
}

export function isScalpingSessionOpen(session: ScalpingSession, nowMs: number): boolean {
  switch (session) {
    case 'ASIA': {
      const m = zonedParts('Asia/Jakarta', nowMs).minutes;
      return m >= 6 * 60 && m < 14 * 60;
    }
    case 'LONDON': {
      const m = zonedParts('Europe/London', nowMs).minutes;
      return m >= 8 * 60 && m < 17 * 60;
    }
    case 'NEW_YORK': {
      const m = zonedParts('America/New_York', nowMs).minutes;
      return m >= 8 * 60 && m < 17 * 60;
    }
    case 'NY_OPEN': {
      const m = zonedParts('America/New_York', nowMs).minutes;
      return m >= 9 * 60 + 30 && m < 12 * 60;
    }
    case 'NIGHT': {
      // Sesi tenang sesudah rollover Amerika 17.00-20.00 New York
      // (sekitar 04.00-07.00 WIB, mengikuti DST Amerika).
      const m = zonedParts('America/New_York', nowMs).minutes;
      return m >= 17 * 60 && m < 20 * 60;
    }
  }
}

export function presetSessionOpen(preset: ScalpingPreset, nowMs: number): boolean {
  return preset.sessions.some((s) => isScalpingSessionOpen(s, nowMs));
}

// --- Seri indikator bersama -------------------------------------------------

export interface PreparedScalping {
  candles: Candle[];
  closes: number[];
  ema20: number[];
  ema50: number[];
  ema200: number[];
  rsi: number[];
  atr: number[];
  adx: number[];
  supertrend: number[];
  ichimoku: IchimokuSeries;
  bb: { upper: number[]; middle: number[]; lower: number[] };
  donchian: { upper: number[]; middle: number[]; lower: number[] };
  /** VWAP terikat hari Asia/Jakarta berjalan (reset tiap hari). */
  vwap: number[];
  stoch: { k: number[]; d: number[] };
  macd: { line: number[]; signal: number[] };
  keltner: { upper: number[]; middle: number[]; lower: number[] };
  cci: number[];
}

function sessionVwapSeries(candles: Candle[]): number[] {
  const out: number[] = [];
  let dayKey = '';
  let pv = 0;
  let vol = 0;
  for (const c of candles) {
    const key = zonedParts('Asia/Jakarta', c.time * 1000).dateKey;
    if (key !== dayKey) {
      dayKey = key;
      pv = 0;
      vol = 0;
    }
    const typical = (c.high + c.low + c.close) / 3;
    const w = c.volume > 0 ? c.volume : 1;
    pv += typical * w;
    vol += w;
    out.push(vol > 0 ? pv / vol : NaN);
  }
  return out;
}

export function prepareScalpingSeries(candles: Candle[]): PreparedScalping {
  const closes = candles.map((c) => c.close);
  return {
    candles,
    closes,
    ema20: computeEMA(closes, 20),
    ema50: computeEMA(closes, 50),
    ema200: computeEMA(closes, 200),
    rsi: computeRSISeries(closes, 14),
    atr: computeATRSeries(candles, 14),
    adx: computeADXSeries(candles, 14).adx,
    supertrend: computeSupertrendSeries(candles, 10, 3),
    ichimoku: computeIchimokuSeries(candles, 26),
    bb: computeBollingerSeries(closes, 20, 2),
    donchian: computeDonchianSeries(candles, 20),
    vwap: sessionVwapSeries(candles),
    stoch: computeStochasticSeries(candles, 14),
    macd: computeMACDSeries(closes, 12, 26, 9),
    keltner: computeKeltnerSeries(candles, 20, 2),
    cci: computeCCISeries(candles, 20),
  };
}

export interface ScalpingSignal {
  side: 'BUY' | 'SELL';
  /** Waktu candle tertutup pemicu (unix detik). */
  barTime: number;
  barIndex: number;
  referencePrice: number;
  atr: number;
  stopLossDistance: number;
  takeProfitDistance: number;
  reason: string;
  /** Level yang ditembus (hanya 4 EA breakout), untuk filter retest/FVG. */
  breakoutLevel?: number;
  /** Filter entry yang menghasilkan sinyal ini ('none' = langsung). */
  entryFilter?: EntryFilter;
}

const fin = (v: number | undefined): v is number =>
  typeof v === 'number' && Number.isFinite(v);

/** Range sesi dari candle-candle pada tanggal zona yang sama. */
function computeSessionRange(
  candles: Candle[],
  barIndex: number,
  timeZone: string,
  fromMin: number,
  toMin: number
): { high: number; low: number; count: number } | null {
  const target = zonedParts(timeZone, candles[barIndex].time * 1000);
  let high = -Infinity;
  let low = Infinity;
  let count = 0;
  for (let i = 0; i < barIndex; i++) {
    const p = zonedParts(timeZone, candles[i].time * 1000);
    if (p.dateKey !== target.dateKey) continue;
    if (p.minutes < fromMin || p.minutes >= toMin) continue;
    high = Math.max(high, candles[i].high);
    low = Math.min(low, candles[i].low);
    count += 1;
  }
  return count >= 3 && Number.isFinite(high) ? { high, low, count } : null;
}

/**
 * Nilai sinyal satu EA pada candle tertutup `barIndex`. Mengembalikan
 * null bila tidak ada sinyal sah — termasuk sesi salah, rezim pasar
 * tidak cocok, atau data pemanasan belum cukup. SL/TP dari ATR candle
 * itu, bukan poin tetap.
 */
function evaluateRawScalpingSignalAtBar(
  strategyId: ScalpingStrategyId,
  prep: PreparedScalping,
  barIndex: number
): ScalpingSignal | null {
  const preset = scalpingPreset(strategyId);
  const { candles } = prep;
  if (barIndex < 30 || barIndex >= candles.length) return null;
  const bar = candles[barIndex];
  const prev = candles[barIndex - 1];
  const atr = prep.atr[barIndex];
  if (!fin(atr) || atr <= 0) return null;
  const barMs = bar.time * 1000;
  if (!presetSessionOpen(preset, barMs)) return null;

  const adx = prep.adx[barIndex];
  const close = bar.close;
  let side: 'BUY' | 'SELL' | null = null;
  let reason = '';
  let breakoutLevel: number | undefined;
  let slDistance = preset.slAtrMult * atr;
  let tpDistance = slDistance * preset.tpR;

  switch (strategyId) {
    case 'EMA_PULLBACK': {
      if (!fin(adx) || adx < 18) return null;
      const e20 = prep.ema20[barIndex];
      const e50 = prep.ema50[barIndex];
      const e200 = prep.ema200[barIndex];
      const rsi = prep.rsi[barIndex];
      const touchedBuy = bar.low <= e20 * 1.001 && prev.close >= prep.ema20[barIndex - 1] * 0.999;
      const touchedSell = bar.high >= e20 * 0.999 && prev.close <= prep.ema20[barIndex - 1] * 1.001;
      if (e20 > e50 && close > e200 && touchedBuy && close > e20 && bar.close > bar.open && rsi < 72) {
        side = 'BUY'; reason = 'Tren naik EMA 20>50 di atas EMA 200, harga pullback ke EMA 20 lalu ditutup naik lagi.';
      } else if (e20 < e50 && close < e200 && touchedSell && close < e20 && bar.close < bar.open && rsi > 28) {
        side = 'SELL'; reason = 'Tren turun EMA 20<50 di bawah EMA 200, harga pullback ke EMA 20 lalu ditutup turun lagi.';
      }
      break;
    }
    case 'SUPERTREND_MOMENTUM': {
      if (!fin(adx) || adx <= 25) return null;
      const st = prep.supertrend[barIndex];
      const stPrev = prep.supertrend[barIndex - 1];
      if (!fin(st) || !fin(stPrev)) return null;
      const wasUp = prev.close >= stPrev;
      const isUp = close >= st;
      if (!wasUp && isUp) {
        side = 'BUY'; reason = `Supertrend berbalik naik, ADX ${adx.toFixed(0)} di atas 25.`;
        slDistance = Math.min(Math.max(close - st, 0.5 * atr), 1.2 * atr);
      } else if (wasUp && !isUp) {
        side = 'SELL'; reason = `Supertrend berbalik turun, ADX ${adx.toFixed(0)} di atas 25.`;
        slDistance = Math.min(Math.max(st - close, 0.5 * atr), 1.2 * atr);
      }
      tpDistance = slDistance * preset.tpR;
      break;
    }
    case 'ICHIMOKU_KUMO': {
      const { tenkan, kijun, senkouA, senkouB, chikou } = prep.ichimoku;
      const t = tenkan[barIndex]; const k = kijun[barIndex];
      const tPrev = tenkan[barIndex - 1]; const kPrev = kijun[barIndex - 1];
      const a = senkouA[barIndex]; const b = senkouB[barIndex];
      const ch = chikou[barIndex];
      if (![t, k, tPrev, kPrev, a, b, ch].every(fin)) return null;
      const kumoTop = Math.max(a, b);
      const kumoBottom = Math.min(a, b);
      if (tPrev <= kPrev && t > k && close > kumoTop && close > ch) {
        side = 'BUY'; reason = 'Tenkan memotong Kijun ke atas, harga di atas Kumo, Chikou bebas.';
        slDistance = Math.max(Math.min(close - k, 1.4 * atr), 0.6 * atr);
      } else if (tPrev >= kPrev && t < k && close < kumoBottom && close < ch) {
        side = 'SELL'; reason = 'Tenkan memotong Kijun ke bawah, harga di bawah Kumo, Chikou bebas.';
        slDistance = Math.max(Math.min(k - close, 1.4 * atr), 0.6 * atr);
      }
      tpDistance = slDistance * preset.tpR;
      break;
    }
    case 'BOLLINGER_SQUEEZE': {
      const widths: number[] = [];
      for (let i = Math.max(0, barIndex - 50); i < barIndex; i++) {
        const w = prep.bb.upper[i] - prep.bb.lower[i];
        if (fin(w)) widths.push(w);
      }
      if (widths.length < 30) return null;
      const prevWidth = prep.bb.upper[barIndex - 1] - prep.bb.lower[barIndex - 1];
      const sorted = [...widths].sort((x, y) => x - y);
      const squeezeLimit = sorted[Math.floor(sorted.length * 0.2)];
      const atrPrev = prep.atr[barIndex - 1];
      if (!fin(prevWidth) || prevWidth > squeezeLimit || !fin(atrPrev) || atr <= atrPrev) return null;
      if (close > prep.bb.upper[barIndex] && prev.close <= prep.bb.upper[barIndex - 1]) {
        side = 'BUY'; breakoutLevel = prep.bb.upper[barIndex];
        reason = 'Bollinger squeeze lalu candle ditutup menembus band atas, ATR membesar.';
      } else if (close < prep.bb.lower[barIndex] && prev.close >= prep.bb.lower[barIndex - 1]) {
        side = 'SELL'; breakoutLevel = prep.bb.lower[barIndex];
        reason = 'Bollinger squeeze lalu candle ditutup menembus band bawah, ATR membesar.';
      }
      break;
    }
    case 'DONCHIAN_BREAKOUT': {
      const upper = prep.donchian.upper[barIndex];
      const lower = prep.donchian.lower[barIndex];
      const e200 = prep.ema200[barIndex];
      if (!fin(upper) || !fin(lower)) return null;
      if (close > upper && prev.close <= prep.donchian.upper[barIndex - 1] && close > e200) {
        side = 'BUY'; breakoutLevel = upper;
        reason = 'Candle ditutup menembus high Donchian 20 searah EMA 200.';
      } else if (close < lower && prev.close >= prep.donchian.lower[barIndex - 1] && close < e200) {
        side = 'SELL'; breakoutLevel = lower;
        reason = 'Candle ditutup menembus low Donchian 20 searah EMA 200.';
      }
      break;
    }
    case 'LONDON_BREAKOUT': {
      const london = zonedParts('Europe/London', barMs);
      if (london.minutes >= 11 * 60) return null; // hanya awal London
      const range = computeSessionRange(candles, barIndex, 'Asia/Jakarta', 6 * 60, 14 * 60);
      if (!range) return null;
      const width = range.high - range.low;
      if (width <= 0 || width > 3.5 * atr) return null;
      if (close > range.high && prev.close <= range.high) {
        side = 'BUY'; breakoutLevel = range.high;
        reason = 'Candle awal London ditutup menembus high range Asia.';
        slDistance = Math.min(Math.max(close - (range.high + range.low) / 2, 0.5 * atr), atr);
      } else if (close < range.low && prev.close >= range.low) {
        side = 'SELL'; breakoutLevel = range.low;
        reason = 'Candle awal London ditutup menembus low range Asia.';
        slDistance = Math.min(Math.max((range.high + range.low) / 2 - close, 0.5 * atr), atr);
      }
      tpDistance = Math.max(slDistance * preset.tpR, Math.min(width, slDistance * 2));
      break;
    }
    case 'VWAP_REVERSION': {
      if (!fin(adx) || adx >= 25) return null;
      const vwap = prep.vwap[barIndex];
      const rsi = prep.rsi[barIndex];
      if (!fin(vwap)) return null;
      const dist = close - vwap;
      if (dist > 1.0 * atr && rsi >= 65 && bar.close < bar.open && bar.high >= prev.high) {
        side = 'SELL'; reason = 'Harga jauh di atas VWAP, RSI jenuh beli, candle penolakan turun.';
        tpDistance = Math.min(dist, slDistance);
      } else if (dist < -1.0 * atr && rsi <= 35 && bar.close > bar.open && bar.low <= prev.low) {
        side = 'BUY'; reason = 'Harga jauh di bawah VWAP, RSI jenuh jual, candle penolakan naik.';
        tpDistance = Math.min(-dist, slDistance);
      }
      break;
    }
    case 'RANGE_STOCHASTIC': {
      if (!fin(adx) || adx >= 22) return null;
      const upper = prep.donchian.upper[barIndex];
      const lower = prep.donchian.lower[barIndex];
      const kNow = prep.stoch.k[barIndex]; const dNow = prep.stoch.d[barIndex];
      const kPrev = prep.stoch.k[barIndex - 1]; const dPrev = prep.stoch.d[barIndex - 1];
      if (![upper, lower, kNow, dNow, kPrev, dPrev].every(fin)) return null;
      const width = upper - lower;
      if (width < 1.2 * atr) return null;
      const nearBottom = close <= lower + width * 0.25;
      const nearTop = close >= upper - width * 0.25;
      if (nearBottom && kPrev <= dPrev && kNow > dNow && kPrev < 25) {
        side = 'BUY'; reason = 'Harga dekat batas bawah range, Stochastic berbalik naik dari jenuh jual.';
        tpDistance = Math.min((upper + lower) / 2 - close, slDistance);
      } else if (nearTop && kPrev >= dPrev && kNow < dNow && kPrev > 75) {
        side = 'SELL'; reason = 'Harga dekat batas atas range, Stochastic berbalik turun dari jenuh beli.';
        tpDistance = Math.min(close - (upper + lower) / 2, slDistance);
      }
      if (tpDistance <= 0) return null;
      break;
    }
    case 'MACD_ZERO': {
      const line = prep.macd.line[barIndex];
      const signal = prep.macd.signal[barIndex];
      const linePrev = prep.macd.line[barIndex - 1];
      const signalPrev = prep.macd.signal[barIndex - 1];
      const e200 = prep.ema200[barIndex];
      const hist = line - signal;
      const histPrev = linePrev - signalPrev;
      if (line > 0 && linePrev <= signalPrev && line > signal && close > e200 && hist > histPrev) {
        side = 'BUY'; reason = 'MACD di atas garis nol memotong signal ke atas searah EMA 200, histogram membesar.';
      } else if (line < 0 && linePrev >= signalPrev && line < signal && close < e200 && hist < histPrev) {
        side = 'SELL'; reason = 'MACD di bawah garis nol memotong signal ke bawah searah EMA 200, histogram membesar.';
      }
      break;
    }
    case 'KELTNER_PULLBACK': {
      if (!fin(adx) || adx < 18) return null;
      const mid = prep.keltner.middle[barIndex];
      const midPrev = prep.keltner.middle[barIndex - 1];
      const e200 = prep.ema200[barIndex];
      const slopeUp = mid > prep.keltner.middle[barIndex - 5];
      const slopeDown = mid < prep.keltner.middle[barIndex - 5];
      if (slopeUp && close > e200 && bar.low <= mid * 1.001 && prev.close >= midPrev * 0.999 && close > mid && bar.close > bar.open) {
        side = 'BUY'; reason = 'Garis tengah Keltner miring naik, harga pullback ke garis tengah lalu ditutup naik lagi.';
        tpDistance = Math.max(prep.keltner.upper[barIndex] - close, slDistance * preset.tpR * 0.7);
      } else if (slopeDown && close < e200 && bar.high >= mid * 0.999 && prev.close <= midPrev * 1.001 && close < mid && bar.close < bar.open) {
        side = 'SELL'; reason = 'Garis tengah Keltner miring turun, harga pullback ke garis tengah lalu ditutup turun lagi.';
        tpDistance = Math.max(close - prep.keltner.lower[barIndex], slDistance * preset.tpR * 0.7);
      }
      break;
    }
    case 'CCI_EXTREME': {
      if (fin(adx) && adx >= 35) return null;
      const cci = prep.cci[barIndex];
      const cciPrev = prep.cci[barIndex - 1];
      const upper = prep.donchian.upper[barIndex];
      const lower = prep.donchian.lower[barIndex];
      if (![cci, cciPrev, upper, lower].every(fin)) return null;
      const nearResistance = bar.high >= upper - 0.35 * atr;
      const nearSupport = bar.low <= lower + 0.35 * atr;
      if (cciPrev > 100 && cci <= 100 && bar.close < bar.open && nearResistance) {
        side = 'SELL'; reason = 'CCI turun kembali dari atas +100 di dekat resistance, candle penolakan turun.';
      } else if (cciPrev < -100 && cci >= -100 && bar.close > bar.open && nearSupport) {
        side = 'BUY'; reason = 'CCI naik kembali dari bawah -100 di dekat support, candle penolakan naik.';
      }
      break;
    }
    case 'NY_OPENING_RANGE': {
      const range = computeSessionRange(candles, barIndex, 'America/New_York', 9 * 60 + 30, 10 * 60);
      if (!range) return null;
      const width = range.high - range.low;
      if (width <= 0 || width > 3.5 * atr) return null;
      if (close > range.high && prev.close <= range.high) {
        side = 'BUY'; breakoutLevel = range.high;
        reason = 'Candle ditutup menembus high opening range Amerika 30 menit.';
        slDistance = Math.min(Math.max(close - (range.high + range.low) / 2, 0.5 * atr), atr);
      } else if (close < range.low && prev.close >= range.low) {
        side = 'SELL'; breakoutLevel = range.low;
        reason = 'Candle ditutup menembus low opening range Amerika 30 menit.';
        slDistance = Math.min(Math.max((range.high + range.low) / 2 - close, 0.5 * atr), atr);
      }
      tpDistance = slDistance * preset.tpR;
      break;
    }
    case 'GRID_MICRO': {
      // Entry awal grid micro: pasar sideways (ADX rendah), harga
      // menjauh dari VWAP menuju tepi range Donchian, candle mulai
      // berbalik ke arah tengah. Level lanjutan diatur jalur eksekusi
      // memakai gridMicroPlan (lot sama, SL/TP basket sama).
      if (!fin(adx) || adx >= 25) return null;
      const vwap = prep.vwap[barIndex];
      const upper = prep.donchian.upper[barIndex];
      const lower = prep.donchian.lower[barIndex];
      const rsi = prep.rsi[barIndex];
      if (![vwap, upper, lower, rsi].every(fin)) return null;
      const width = upper - lower;
      if (width < 1.2 * atr || width > 6 * atr) return null;
      const dist = close - vwap;
      if (dist < -0.6 * atr && close <= lower + width * 0.4 && rsi <= 50 && bar.close > bar.open) {
        side = 'BUY'; reason = 'GRID Micro: ADX rendah, harga di bawah VWAP dekat tepi bawah range, candle berbalik naik. Maksimal 4 level lot sama, SL keseluruhan 2,2 ATR.';
      } else if (dist > 0.6 * atr && close >= upper - width * 0.4 && rsi >= 50 && bar.close < bar.open) {
        side = 'SELL'; reason = 'GRID Micro: ADX rendah, harga di atas VWAP dekat tepi atas range, candle berbalik turun. Maksimal 4 level lot sama, SL keseluruhan 2,2 ATR.';
      }
      slDistance = GRID_MICRO_SL_ATR_MULT * atr;
      tpDistance = GRID_MICRO_TP_ATR_MULT * atr;
      break;
    }
    case 'RANGE_REJECTION_SIDEWAYS': {
      // EA ke-14 (31 Des 2026), definisi sedekat backtest awal yang
      // hasilnya NEGATIF (lihat weakness preset): range 48 candle
      // sebelum bar sinyal, ADX<20, rejection di tepi, TP tengah.
      if (!fin(adx) || adx >= 20) return null;
      if (barIndex < 48) return null;
      let support = Infinity;
      let resistance = -Infinity;
      for (let i = barIndex - 48; i < barIndex; i++) {
        support = Math.min(support, candles[i].low);
        resistance = Math.max(resistance, candles[i].high);
      }
      const width = resistance - support;
      if (!(width >= 2 * atr && width <= 8 * atr)) return null;
      const candleRange = bar.high - bar.low;
      if (!(candleRange > 0)) return null;
      const mid = (support + resistance) / 2;
      const edge = width * 0.15;
      const lowerWick = Math.min(bar.open, close) - bar.low;
      const upperWick = bar.high - Math.max(bar.open, close);
      // Close di luar range = breakout, bukan rejection: kedua cabang
      // mensyaratkan close kembali di dalam range dekat tepi.
      if (
        bar.low <= support + edge &&
        close >= support && close <= support + edge &&
        lowerWick >= 0.5 * candleRange
      ) {
        side = 'BUY';
        slDistance = close - (support - 0.3 * atr);
        tpDistance = mid - close;
        reason = `Range sideways 48 candle ${support.toFixed(2)}–${resistance.toFixed(2)}, rejection sumbu bawah di support, close kembali di dalam range dekat tepi bawah, ADX ${adx.toFixed(0)}<20, TP tengah range.`;
      } else if (
        bar.high >= resistance - edge &&
        close <= resistance && close >= resistance - edge &&
        upperWick >= 0.5 * candleRange
      ) {
        side = 'SELL';
        slDistance = resistance + 0.3 * atr - close;
        tpDistance = close - mid;
        reason = `Range sideways 48 candle ${support.toFixed(2)}–${resistance.toFixed(2)}, rejection sumbu atas di resistance, close kembali di dalam range dekat tepi atas, ADX ${adx.toFixed(0)}<20, TP tengah range.`;
      }
      if (side && (tpDistance <= 0 || slDistance <= 0 || tpDistance / slDistance < 0.5)) {
        return null;
      }
      break;
    }
    case 'GOLD_BREAKOUT_SR': {
      // Pola breakout S/R emas H1 (2 Jan 2027): level swing 24 candle
      // sebelum bar sinyal, konfirmasi close + buffer 0,1 ATR + body
      // kuat sebagai filter fake breakout, searah EMA 200, ADX>=18.
      if (!fin(adx) || adx < 18 || barIndex < 24) return null;
      const e200 = prep.ema200[barIndex];
      if (!fin(e200)) return null;
      let resistance = -Infinity;
      let support = Infinity;
      for (let i = barIndex - 24; i < barIndex; i++) {
        resistance = Math.max(resistance, candles[i].high);
        support = Math.min(support, candles[i].low);
      }
      const range = bar.high - bar.low;
      if (!(range > 0) || Math.abs(bar.close - bar.open) < 0.5 * range) return null;
      if (close > resistance + 0.1 * atr && prev.close <= resistance && close > e200 && bar.close > bar.open) {
        side = 'BUY'; breakoutLevel = resistance;
        slDistance = Math.min(Math.max(close - resistance + 0.25 * atr, 0.6 * atr), 1.5 * atr);
        reason = `Candle H1 ditutup menembus resistance swing 24 candle ${resistance.toFixed(2)} dengan body kuat, di atas EMA 200, ADX ${adx.toFixed(0)}.`;
      } else if (close < support - 0.1 * atr && prev.close >= support && close < e200 && bar.close < bar.open) {
        side = 'SELL'; breakoutLevel = support;
        slDistance = Math.min(Math.max(support - close + 0.25 * atr, 0.6 * atr), 1.5 * atr);
        reason = `Candle H1 ditutup menembus support swing 24 candle ${support.toFixed(2)} dengan body kuat, di bawah EMA 200, ADX ${adx.toFixed(0)}.`;
      }
      tpDistance = slDistance * preset.tpR;
      break;
    }
    case 'NIGHT_SCALPER': {
      // Mean-reversion sesi malam tenang: ekstrem Bollinger yang
      // ditutup kembali ke dalam band + RSI jenuh berbalik, ADX<20.
      if (!fin(adx) || adx >= 20) return null;
      const upper = prep.bb.upper[barIndex];
      const lower = prep.bb.lower[barIndex];
      const middle = prep.bb.middle[barIndex];
      const upperPrev = prep.bb.upper[barIndex - 1];
      const lowerPrev = prep.bb.lower[barIndex - 1];
      const rsi = prep.rsi[barIndex];
      const rsiPrev = prep.rsi[barIndex - 1];
      if (![upper, lower, middle, upperPrev, lowerPrev, rsi, rsiPrev].every(fin)) return null;
      if (prev.close < lowerPrev && close >= lower && rsi < 35 && rsi > rsiPrev && bar.close > bar.open) {
        side = 'BUY';
        slDistance = Math.min(Math.max(close - Math.min(prev.low, bar.low) + 0.3 * atr, atr), 2 * atr);
        tpDistance = slDistance * preset.tpR;
        reason = `Sesi malam tenang: harga ditutup kembali ke dalam Bollinger bawah, RSI ${rsi.toFixed(0)} berbalik naik, ADX ${adx.toFixed(0)}<20, TP 1R ke arah tengah Bollinger.`;
      } else if (prev.close > upperPrev && close <= upper && rsi > 65 && rsi < rsiPrev && bar.close < bar.open) {
        side = 'SELL';
        slDistance = Math.min(Math.max(Math.max(prev.high, bar.high) - close + 0.3 * atr, atr), 2 * atr);
        tpDistance = slDistance * preset.tpR;
        reason = `Sesi malam tenang: harga ditutup kembali ke dalam Bollinger atas, RSI ${rsi.toFixed(0)} berbalik turun, ADX ${adx.toFixed(0)}<20, TP 1R ke arah tengah Bollinger.`;
      }
      void middle;
      break;
    }
    case 'GOLD_SINGLE_SCALPER': {
      // Scalper emas M15 satu posisi: penembusan range mikro 12
      // candle searah EMA 20/50, body kuat, RSI momentum tidak jenuh.
      if (!fin(adx) || adx < 20 || barIndex < 12) return null;
      const e20 = prep.ema20[barIndex];
      const e50 = prep.ema50[barIndex];
      const rsi = prep.rsi[barIndex];
      if (![e20, e50, rsi].every(fin)) return null;
      let microHigh = -Infinity;
      let microLow = Infinity;
      for (let i = barIndex - 12; i < barIndex; i++) {
        microHigh = Math.max(microHigh, candles[i].high);
        microLow = Math.min(microLow, candles[i].low);
      }
      const range = bar.high - bar.low;
      if (!(range > 0) || Math.abs(bar.close - bar.open) < 0.55 * range) return null;
      if (close > microHigh && prev.close <= microHigh && e20 > e50 && rsi >= 55 && rsi <= 75 && bar.close > bar.open) {
        side = 'BUY'; breakoutLevel = microHigh;
        slDistance = Math.min(Math.max(close - microHigh + 0.25 * atr, 0.5 * atr), 1.1 * atr);
        reason = `Candle M15 ditutup menembus high mikro 12 candle ${microHigh.toFixed(2)}, EMA 20 di atas EMA 50, RSI ${rsi.toFixed(0)}, ADX ${adx.toFixed(0)}. Satu posisi saja.`;
      } else if (close < microLow && prev.close >= microLow && e20 < e50 && rsi <= 45 && rsi >= 25 && bar.close < bar.open) {
        side = 'SELL'; breakoutLevel = microLow;
        slDistance = Math.min(Math.max(microLow - close + 0.25 * atr, 0.5 * atr), 1.1 * atr);
        reason = `Candle M15 ditutup menembus low mikro 12 candle ${microLow.toFixed(2)}, EMA 20 di bawah EMA 50, RSI ${rsi.toFixed(0)}, ADX ${adx.toFixed(0)}. Satu posisi saja.`;
      }
      tpDistance = slDistance * preset.tpR;
      break;
    }
  }

  if (!side || slDistance <= 0 || tpDistance <= 0) return null;
  return {
    side,
    barTime: bar.time,
    barIndex,
    referencePrice: close,
    atr,
    stopLossDistance: slDistance,
    takeProfitDistance: tpDistance,
    reason,
    ...(breakoutLevel !== undefined ? { breakoutLevel } : {}),
    entryFilter: 'none',
  };
}

/** Maks candle menunggu retest sesudah breakout (filter rejection/FVG). */
export const ENTRY_FILTER_MAX_WAIT_BARS = 12;

function isRejectionCandle(bar: Candle, side: 'BUY' | 'SELL'): boolean {
  const range = bar.high - bar.low;
  if (!(range > 0)) return false;
  if (side === 'BUY') {
    const wick = Math.min(bar.open, bar.close) - bar.low;
    return bar.close > bar.open && wick >= 0.4 * range && bar.close >= bar.low + 0.6 * range;
  }
  const wick = bar.high - Math.max(bar.open, bar.close);
  return bar.close < bar.open && wick >= 0.4 * range && bar.close <= bar.high - 0.6 * range;
}

/**
 * Pemicu filter tertunda pada candle `barIndex` untuk breakout di
 * `breakout` (bar breakout + level). Mengembalikan true hanya pada
 * candle pemicu PERTAMA sesudah breakout, supaya satu breakout tidak
 * menghasilkan sinyal berulang di candle-candle berikutnya.
 */
function entryFilterTriggeredAtBar(
  filter: 'rejection' | 'fvg',
  prep: PreparedScalping,
  breakout: ScalpingSignal,
  barIndex: number
): boolean {
  const { candles } = prep;
  const b = breakout.barIndex;
  const level = breakout.breakoutLevel;
  if (level === undefined || barIndex <= b || barIndex > b + ENTRY_FILTER_MAX_WAIT_BARS) {
    return false;
  }
  const side = breakout.side;
  const atrB = breakout.atr > 0 ? breakout.atr : prep.atr[b];
  if (!fin(atrB) || atrB <= 0) return false;

  if (filter === 'rejection') {
    // Retest = harga kembali menyentuh area level (dalam 0,25 ATR).
    // Batal bila candle ditutup balik melewati level lebih dari 0,5 ATR.
    let touched = false;
    for (let j = b + 1; j <= barIndex; j++) {
      const bar = candles[j];
      if (side === 'BUY' && bar.close < level - 0.5 * atrB) return false;
      if (side === 'SELL' && bar.close > level + 0.5 * atrB) return false;
      if (side === 'BUY' && bar.low <= level + 0.25 * atrB) touched = true;
      if (side === 'SELL' && bar.high >= level - 0.25 * atrB) touched = true;
      if (touched && isRejectionCandle(bar, side)) return j === barIndex;
    }
    return false;
  }

  // FVG searah yang terbentuk di candle breakout atau 3 candle
  // sesudahnya; pemicu = candle pertama yang masuk kembali ke zona
  // FVG dan ditutup tetap di sisi searah zona.
  const zones: Array<{ bottom: number; top: number; formedAt: number }> = [];
  for (let k = b; k <= Math.min(b + 3, candles.length - 1); k++) {
    if (k < 2) continue;
    if (side === 'BUY' && candles[k].low > candles[k - 2].high) {
      zones.push({ bottom: candles[k - 2].high, top: candles[k].low, formedAt: k });
    } else if (side === 'SELL' && candles[k].high < candles[k - 2].low) {
      zones.push({ bottom: candles[k].high, top: candles[k - 2].low, formedAt: k });
    }
  }
  if (zones.length === 0) return false;
  for (let j = b + 1; j <= barIndex; j++) {
    const bar = candles[j];
    const hit = zones.some(
      (z) =>
        z.formedAt < j &&
        bar.low <= z.top &&
        bar.high >= z.bottom &&
        (side === 'BUY' ? bar.close > z.bottom : bar.close < z.top)
    );
    if (hit) return j === barIndex;
  }
  return false;
}

/**
 * Nilai sinyal satu EA pada candle tertutup `barIndex`, dengan filter
 * entry pilihan pengguna untuk 4 EA breakout. 'none' (bawaan) dan EA
 * non-breakout berperilaku persis seperti sebelumnya. Filter dinilai
 * hanya dari candle tertutup: momentum menyaring candle breakout itu
 * sendiri; rejection/FVG menunggu pemicu maks 12 candle sesudah
 * breakout, SL/TP tetap jarak dari sinyal breakout asalnya.
 */
export function evaluateScalpingSignalAtBar(
  strategyId: ScalpingStrategyId,
  prep: PreparedScalping,
  barIndex: number,
  entryFilter: EntryFilter | string | null | undefined = 'none',
  opts?: { shadowForwardDemo?: boolean }
): ScalpingSignal | null {
  // EA disabled tidak pernah sinyal, kecuali shadow forward demo sistem
  // yang eksplisit meminta (hanya server/forwardTest.ts).
  if (
    isScalpingStrategyDisabled(strategyId) &&
    !(opts?.shadowForwardDemo && isShadowForwardStrategy(strategyId))
  ) {
    return null;
  }
  const filter = normalizeEntryFilter(entryFilter);
  if (filter === 'none' || !isBreakoutStrategyId(strategyId)) {
    return evaluateRawScalpingSignalAtBar(strategyId, prep, barIndex);
  }

  if (filter === 'momentum') {
    const signal = evaluateRawScalpingSignalAtBar(strategyId, prep, barIndex);
    if (!signal) return null;
    const bar = prep.candles[barIndex];
    const range = bar.high - bar.low;
    const rsi = prep.rsi[barIndex];
    if (!(range > 0) || !fin(rsi)) return null;
    const body = Math.abs(bar.close - bar.open);
    const strong =
      body >= 0.6 * range &&
      (signal.side === 'BUY'
        ? bar.close > bar.open && rsi >= 55
        : bar.close < bar.open && rsi <= 45);
    if (!strong) return null;
    return {
      ...signal,
      entryFilter: 'momentum',
      reason: `${signal.reason} Filter momentum lolos: body candle breakout ${Math.round((body / range) * 100)}% range, RSI ${rsi.toFixed(0)} searah.`,
    };
  }

  // rejection / fvg: cari breakout mentah terbaru dalam 12 candle
  // sebelumnya. Breakout yang lebih baru menggantikan yang lama.
  for (
    let b = barIndex - 1;
    b >= Math.max(30, barIndex - ENTRY_FILTER_MAX_WAIT_BARS);
    b--
  ) {
    const breakout = evaluateRawScalpingSignalAtBar(strategyId, prep, b);
    if (!breakout) continue;
    if (!entryFilterTriggeredAtBar(filter, prep, breakout, barIndex)) return null;
    const bar = prep.candles[barIndex];
    const atrNow = prep.atr[barIndex];
    return {
      ...breakout,
      barTime: bar.time,
      barIndex,
      referencePrice: bar.close,
      atr: fin(atrNow) && atrNow > 0 ? atrNow : breakout.atr,
      entryFilter: filter,
      reason:
        filter === 'rejection'
          ? `${breakout.reason} Filter Retest + Rejection: harga kembali ke level breakout lalu candle penolakan searah ${barIndex - b} candle sesudahnya.`
          : `${breakout.reason} Filter FVG searah: harga masuk kembali ke Fair Value Gap searah breakout ${barIndex - b} candle sesudahnya.`,
    };
  }
  return null;
}

/** Sinyal pada candle tertutup terakhir (candles terakhir = berjalan). */
export function latestScalpingSignal(
  strategyId: ScalpingStrategyId,
  candles: Candle[],
  entryFilter: EntryFilter | string | null | undefined = 'none',
  opts?: { shadowForwardDemo?: boolean }
): ScalpingSignal | null {
  if (candles.length < 40) return null;
  const prep = prepareScalpingSeries(candles);
  return evaluateScalpingSignalAtBar(strategyId, prep, candles.length - 2, entryFilter, opts);
}

// --- Guardrail umum semua EA ------------------------------------------------

export interface ScalpingGuardInput {
  strategyId: ScalpingStrategyId;
  nowMs: number;
  openPositionsForBot: number;
  tradesTodayForBot: number;
  /** PnL terealisasi bot ini hari ini (USD). */
  dailyPnlUsd: number;
  balanceUsd: number;
  maxDailyDrawdownPct: number;
  lastLossAtMs?: number;
  consecutiveLosses?: number;
  spreadPoints?: number;
  maxSpreadPoints?: number;
  /**
   * Filter entry bot. Untuk rejection/FVG, sesi dinilai saat breakout
   * (sinyal hanya lahir maks 12 candle sesudah breakout dalam sesi),
   * jadi pemicu yang jatuh sedikit sesudah sesi utama berakhir tetap
   * boleh entry.
   */
  entryFilter?: EntryFilter | string | null;
  /**
   * Hanya forward test demo SISTEM server yang boleh mengisi true, dan
   * hanya berlaku untuk preset shadowForward. Jalur pengguna/Autopilot
   * tidak mengisinya sehingga EA shadow tetap ditolak.
   */
  shadowForwardDemo?: boolean;
}

export function evaluateScalpingGuardrails(input: ScalpingGuardInput): {
  allowed: boolean;
  reasons: string[];
} {
  const preset = scalpingPreset(input.strategyId);
  const reasons: string[] = [];
  if (preset.disabled && !(input.shadowForwardDemo && preset.shadowForward)) {
    reasons.push(`${preset.name} sudah dinonaktifkan, tidak ada entry baru. Posisi terbuka tidak ditutup paksa.`);
  }
  const maxOpen = maxOpenPositionsForStrategy(preset.id);
  if (input.openPositionsForBot >= maxOpen) {
    reasons.push(
      preset.id === 'GRID_MICRO'
        ? `GRID Micro sudah mencapai batas ${GRID_MICRO_MAX_LEVELS} level terbuka (batas eksposur total).`
        : 'Bot ini sudah punya 1 posisi terbuka (maksimal 1 per EA).'
    );
  }
  if (input.tradesTodayForBot >= preset.maxTradesPerDay) {
    reasons.push(`Batas ${preset.maxTradesPerDay} trade per hari untuk ${preset.name} tercapai.`);
  }
  const dailyLossLimit = (Math.max(0, input.balanceUsd) * Math.max(0, input.maxDailyDrawdownPct)) / 100;
  if (dailyLossLimit > 0 && input.dailyPnlUsd <= -dailyLossLimit) {
    reasons.push('Batas rugi harian tercapai, bot berhenti entry hari ini.');
  }
  const cooldown =
    preset.id === 'CCI_EXTREME' && (input.consecutiveLosses || 0) >= 2
      ? Math.max(preset.cooldownAfterLossMs, 30 * 60_000)
      : preset.cooldownAfterLossMs;
  if (input.lastLossAtMs && input.nowMs - input.lastLossAtMs < cooldown) {
    reasons.push('Masih masa cooldown setelah loss.');
  }
  const spreadCap = preset.maxSpreadPointsCap;
  const effectiveMaxSpread = Math.min(
    fin(input.maxSpreadPoints) && input.maxSpreadPoints > 0 ? input.maxSpreadPoints : Infinity,
    fin(spreadCap) && spreadCap > 0 ? spreadCap : Infinity
  );
  if (fin(input.spreadPoints) && Number.isFinite(effectiveMaxSpread) && input.spreadPoints > effectiveMaxSpread) {
    reasons.push(`Spread ${Math.round(input.spreadPoints)} poin melewati batas ${Math.round(effectiveMaxSpread)} poin.`);
  }
  const delayedFilter =
    isBreakoutStrategyId(preset.id) &&
    (normalizeEntryFilter(input.entryFilter) === 'rejection' ||
      normalizeEntryFilter(input.entryFilter) === 'fvg');
  if (!delayedFilter && !presetSessionOpen(preset, input.nowMs)) {
    reasons.push(`Di luar sesi utama ${preset.name} (${preset.sessionLabel}).`);
  }
  return { allowed: reasons.length === 0, reasons };
}

// --- Mira AI Scanner Pro ------------------------------------------------------

export interface ScannerInput {
  strategyId: ScalpingStrategyId;
  symbol: string;
  side: 'BUY' | 'SELL';
  /** Candle timeframe bot, candle terakhir boleh berjalan. */
  candles: Candle[];
  /** Candle timeframe lebih besar (mis. M15/H1) bila tersedia. */
  higherCandles?: Candle[];
  spreadPoints?: number;
  maxSpreadPoints?: number;
  newsEvents?: NewsEvent[];
  nowMs: number;
  /** Posisi terbuka lain: simbol + arah, untuk cek korelasi. */
  otherPositions?: Array<{ symbol: string; side: 'BUY' | 'SELL' }>;
  dailyPnlUsd?: number;
  balanceUsd?: number;
  maxDailyDrawdownPct?: number;
  riskUsd?: number;
}

export interface ScannerResult {
  score: number;
  passed: boolean;
  checks: ScannerCheck[];
  reasons: string[];
}

/** Ambang lolos Filter Otomatis. Di bawah ini sinyal ditahan. */
export const SCANNER_PASS_SCORE = 55;

const CORRELATED_GROUPS: string[][] = [
  ['XAUUSD', 'XAGUSD'],
  ['EURUSD', 'GBPUSD', 'AUDUSD', 'NZDUSD'],
  ['USDJPY', 'USDCHF', 'USDCAD'],
  ['BTCUSD', 'ETHUSD', 'BTCUSDT', 'ETHUSDT'],
  ['US30', 'NAS100', 'SPX500', 'US500'],
];

function correlatedSameDirection(
  symbol: string,
  side: 'BUY' | 'SELL',
  others: Array<{ symbol: string; side: 'BUY' | 'SELL' }>
): string | null {
  const sym = symbol.toUpperCase();
  for (const other of others) {
    if (other.side !== side) continue;
    const osym = other.symbol.toUpperCase();
    if (osym === sym) return osym;
    if (CORRELATED_GROUPS.some((g) => g.includes(sym) && g.includes(osym))) return osym;
  }
  return null;
}

/**
 * Penilaian scanner berbasis aturan terukur (cepat, konsisten, hemat
 * biaya). AI bahasa hanya menjelaskan hasil ini / analisis mendalam
 * atas permintaan pengguna, bukan penentu lolos-tahan.
 */
export function evaluateScanner(input: ScannerInput): ScannerResult {
  const preset = scalpingPreset(input.strategyId);
  const checks: ScannerCheck[] = [];
  const add = (
    key: ScannerCheck['key'], label: string, maxPoints: number,
    status: ScannerCheck['status'], detail: string, points: number
  ) => checks.push({ key, label, status, detail, maxPoints, points: Math.round(points) });

  const prep = prepareScalpingSeries(input.candles);
  const idx = Math.max(0, input.candles.length - 2);
  const adx = prep.adx[idx];
  const atr = prep.atr[idx];
  const dirSign = input.side === 'BUY' ? 1 : -1;

  // 1) Tren timeframe lebih besar (20 poin)
  const higher = input.higherCandles && input.higherCandles.length >= 55
    ? input.higherCandles
    : input.candles;
  const hCloses = higher.map((c) => c.close);
  const hEma20 = computeEMA(hCloses, 20);
  const hEma50 = computeEMA(hCloses, 50);
  const hIdx = higher.length - 2;
  const hTrend = hIdx >= 0 && fin(hEma20[hIdx]) && fin(hEma50[hIdx])
    ? Math.sign(hEma20[hIdx] - hEma50[hIdx])
    : 0;
  if (hTrend === dirSign) add('HTF_TREND', 'Tren timeframe besar', 20, 'PASS', `Tren timeframe besar searah ${input.side}.`, 20);
  else if (hTrend === 0) add('HTF_TREND', 'Tren timeframe besar', 20, 'WARN', 'Tren timeframe besar belum jelas.', 10);
  else add('HTF_TREND', 'Tren timeframe besar', 20, 'FAIL', `Tren timeframe besar melawan arah ${input.side}.`, 0);

  // 2) Rezim ADX vs karakter EA (20 poin)
  if (!fin(adx)) {
    add('REGIME_ADX', 'Rezim pasar (ADX)', 20, 'WARN', 'ADX belum terbaca dari data candle.', 8);
  } else if (preset.regime === 'TREND') {
    if (adx >= 25) add('REGIME_ADX', 'Rezim pasar (ADX)', 20, 'PASS', `ADX ${adx.toFixed(0)}, tren cukup kuat untuk EA tren.`, 20);
    else if (adx >= 18) add('REGIME_ADX', 'Rezim pasar (ADX)', 20, 'WARN', `ADX ${adx.toFixed(0)}, tren sedang terbentuk.`, 12);
    else add('REGIME_ADX', 'Rezim pasar (ADX)', 20, 'FAIL', `ADX ${adx.toFixed(0)}, pasar sideways untuk EA tren.`, 2);
  } else if (preset.regime === 'REVERSION') {
    if (adx < 20) add('REGIME_ADX', 'Rezim pasar (ADX)', 20, 'PASS', `ADX ${adx.toFixed(0)}, pasar sideways cocok untuk mean reversion.`, 20);
    else if (adx < 28) add('REGIME_ADX', 'Rezim pasar (ADX)', 20, 'WARN', `ADX ${adx.toFixed(0)}, mulai ada tren.`, 10);
    else add('REGIME_ADX', 'Rezim pasar (ADX)', 20, 'FAIL', `ADX ${adx.toFixed(0)}, tren kuat melawan strategi sideways.`, 0);
  } else {
    if (adx >= 18) add('REGIME_ADX', 'Rezim pasar (ADX)', 20, 'PASS', `ADX ${adx.toFixed(0)}, ada tenaga untuk breakout.`, 18);
    else add('REGIME_ADX', 'Rezim pasar (ADX)', 20, 'WARN', `ADX ${adx.toFixed(0)}, breakout bisa kekurangan tenaga.`, 10);
  }

  // 3) Volatilitas ATR (15 poin): bandingkan ATR sekarang vs rata-rata 50.
  const atrSlice = prep.atr.slice(Math.max(0, idx - 50), idx + 1).filter(fin);
  const atrAvg = atrSlice.length ? atrSlice.reduce((a, b) => a + b, 0) / atrSlice.length : NaN;
  if (!fin(atr) || !fin(atrAvg) || atrAvg <= 0) {
    add('ATR', 'Volatilitas (ATR)', 15, 'WARN', 'ATR belum terbaca dari data candle.', 6);
  } else {
    const ratio = atr / atrAvg;
    if (ratio >= 0.7 && ratio <= 1.6) add('ATR', 'Volatilitas (ATR)', 15, 'PASS', `ATR normal (${ratio.toFixed(2)}x rata-rata).`, 15);
    else if (ratio < 0.7) add('ATR', 'Volatilitas (ATR)', 15, 'WARN', `ATR sepi (${ratio.toFixed(2)}x rata-rata), gerakan bisa lambat.`, 8);
    else add('ATR', 'Volatilitas (ATR)', 15, 'FAIL', `ATR liar (${ratio.toFixed(2)}x rata-rata), risiko slippage besar.`, 2);
  }

  // 4) Spread (15 poin)
  if (!fin(input.spreadPoints) || !fin(input.maxSpreadPoints) || input.maxSpreadPoints <= 0) {
    add('SPREAD', 'Spread', 15, 'WARN', 'Spread saat ini tidak terbaca.', 7);
  } else if (input.spreadPoints <= input.maxSpreadPoints * 0.7) {
    add('SPREAD', 'Spread', 15, 'PASS', `Spread ${Math.round(input.spreadPoints)} poin, normal.`, 15);
  } else if (input.spreadPoints <= input.maxSpreadPoints) {
    add('SPREAD', 'Spread', 15, 'WARN', `Spread ${Math.round(input.spreadPoints)} poin, mendekati batas.`, 9);
  } else {
    add('SPREAD', 'Spread', 15, 'FAIL', `Spread ${Math.round(input.spreadPoints)} poin melewati batas ${Math.round(input.maxSpreadPoints)} poin.`, 0);
  }

  // 5) Berita berdampak tinggi (15 poin)
  const news = (input.newsEvents || []).filter(
    (ev) => ev.impact === 'HIGH' && doesNewsAffectSymbol(input.symbol, ev.currency)
  );
  const nearNews = news.find((ev) => Math.abs(ev.timestamp - input.nowMs) <= 30 * 60_000);
  const soonNews = news.find(
    (ev) => ev.timestamp > input.nowMs && ev.timestamp - input.nowMs <= 2 * 3_600_000
  );
  if (nearNews) {
    add('NEWS', 'Berita berdampak tinggi', 15, 'FAIL', `Berita besar dekat: ${nearNews.title} (${nearNews.currency}).`, 0);
  } else if (soonNews) {
    const mins = Math.round((soonNews.timestamp - input.nowMs) / 60_000);
    add('NEWS', 'Berita berdampak tinggi', 15, 'WARN', `Berita besar ${mins} menit lagi: ${soonNews.title} (${soonNews.currency}).`, 8);
  } else {
    add('NEWS', 'Berita berdampak tinggi', 15, 'PASS', 'Tidak ada berita besar dalam 2 jam ke depan untuk pair ini.', 15);
  }

  // 6) Sesi (5 poin)
  if (presetSessionOpen(preset, input.nowMs)) {
    add('SESSION', 'Sesi pasar', 5, 'PASS', `Di dalam sesi utama ${preset.sessionLabel}.`, 5);
  } else {
    add('SESSION', 'Sesi pasar', 5, 'FAIL', `Di luar sesi utama ${preset.sessionLabel}.`, 0);
  }

  // 7) Korelasi posisi (5 poin)
  const corr = correlatedSameDirection(input.symbol, input.side, input.otherPositions || []);
  if (corr) {
    add('CORRELATION', 'Korelasi posisi', 5, 'WARN', `Sudah ada posisi ${input.side} ${corr} yang berkorelasi, risiko gabungan naik.`, 1);
  } else {
    add('CORRELATION', 'Korelasi posisi', 5, 'PASS', 'Tidak ada posisi searah yang berkorelasi.', 5);
  }

  // 8) Batas risiko/rugi harian (5 poin)
  const balance = input.balanceUsd || 0;
  const limit = (balance * (input.maxDailyDrawdownPct || 0)) / 100;
  const dailyPnl = input.dailyPnlUsd || 0;
  if (limit > 0 && dailyPnl <= -limit) {
    add('RISK_LIMIT', 'Batas risiko harian', 5, 'FAIL', 'Batas rugi harian sudah tercapai.', 0);
  } else if (limit > 0 && dailyPnl < -limit * 0.6) {
    add('RISK_LIMIT', 'Batas risiko harian', 5, 'WARN', 'Rugi hari ini sudah mendekati batas harian.', 2);
  } else {
    add('RISK_LIMIT', 'Batas risiko harian', 5, 'PASS', 'Risiko hari ini masih dalam batas.', 5);
  }

  const score = Math.max(0, Math.min(100, checks.reduce((a, c) => a + c.points, 0)));
  const hardFail = checks.some(
    (c) => c.status === 'FAIL' && (c.key === 'NEWS' || c.key === 'SPREAD' || c.key === 'RISK_LIMIT' || c.key === 'SESSION')
  );
  return {
    score,
    passed: !hardFail && score >= SCANNER_PASS_SCORE,
    checks,
    reasons: checks.map((c) => `${c.status === 'PASS' ? 'Lolos' : c.status === 'WARN' ? 'Waspada' : 'Gagal'} — ${c.label}: ${c.detail}`),
  };
}

// --- Anotasi chart desain B Lengkap ------------------------------------------

function swingPoints(candles: Candle[], window = 3): { highs: number[]; lows: number[] } {
  const highs: number[] = [];
  const lows: number[] = [];
  for (let i = window; i < candles.length - window; i++) {
    let isHigh = true;
    let isLow = true;
    for (let j = i - window; j <= i + window; j++) {
      if (j === i) continue;
      if (candles[j].high >= candles[i].high) isHigh = false;
      if (candles[j].low <= candles[i].low) isLow = false;
    }
    if (isHigh) highs.push(i);
    if (isLow) lows.push(i);
  }
  return { highs, lows };
}

function detectPattern(
  candles: Candle[],
  highs: number[],
  lows: number[]
): ChartAnnotation['pattern'] {
  if (candles.length < 30) return null;
  const atr = computeATRSeries(candles, 14)[candles.length - 1];
  if (!fin(atr) || atr <= 0) return null;
  const lastHighs = highs.slice(-2);
  const lastLows = lows.slice(-2);
  // Double top / double bottom: dua swing sejajar dalam 0,35 ATR.
  if (lastHighs.length === 2) {
    const [a, b] = lastHighs;
    if (Math.abs(candles[a].high - candles[b].high) <= 0.35 * atr && b - a >= 5) {
      return { name: 'Double top', points: [{ x: a, y: candles[a].high }, { x: b, y: candles[b].high }] };
    }
  }
  if (lastLows.length === 2) {
    const [a, b] = lastLows;
    if (Math.abs(candles[a].low - candles[b].low) <= 0.35 * atr && b - a >= 5) {
      return { name: 'Double bottom', points: [{ x: a, y: candles[a].low }, { x: b, y: candles[b].low }] };
    }
  }
  // Segitiga: high menurun + low menaik (atau sebaliknya) dari 2 swing.
  if (lastHighs.length === 2 && lastLows.length === 2) {
    const [h1, h2] = lastHighs;
    const [l1, l2] = lastLows;
    const highsFalling = candles[h2].high < candles[h1].high - 0.2 * atr;
    const lowsRising = candles[l2].low > candles[l1].low + 0.2 * atr;
    if (highsFalling && lowsRising) {
      return {
        name: 'Segitiga menyempit',
        points: [
          { x: h1, y: candles[h1].high }, { x: h2, y: candles[h2].high },
          { x: l1, y: candles[l1].low }, { x: l2, y: candles[l2].low },
        ],
      };
    }
    if (lowsRising && !highsFalling && Math.abs(candles[h2].high - candles[h1].high) <= 0.35 * atr) {
      return {
        name: 'Segitiga naik',
        points: [
          { x: h1, y: candles[h1].high }, { x: h2, y: candles[h2].high },
          { x: l1, y: candles[l1].low }, { x: l2, y: candles[l2].low },
        ],
      };
    }
  }
  return null;
}

/**
 * Geometri anotasi B Lengkap dari candle snapshot (indeks x = indeks
 * candle di array yang diberikan). Pola null berarti tidak ada pola
 * jelas — UI/caption wajib menuliskannya apa adanya.
 */
export function buildChartAnnotation(
  strategyId: ScalpingStrategyId,
  candles: Candle[]
): ChartAnnotation {
  const prep = prepareScalpingSeries(candles);
  const { highs, lows } = swingPoints(candles);
  const lastClose = candles[candles.length - 1]?.close ?? 0;
  const prevClose = candles[Math.max(0, candles.length - 20)]?.close ?? lastClose;
  const trendUp = lastClose >= prevClose;
  const swingIdx = trendUp ? lows.slice(-2) : highs.slice(-2);
  let trendline: ChartAnnotation['trendline'] = null;
  if (swingIdx.length === 2) {
    const [a, b] = swingIdx;
    trendline = {
      x1: a, y1: trendUp ? candles[a].low : candles[a].high,
      x2: candles.length - 1,
      y2: (trendUp ? candles[b].low : candles[b].high) +
        (((trendUp ? candles[b].low : candles[b].high) - (trendUp ? candles[a].low : candles[a].high)) /
          Math.max(1, b - a)) * (candles.length - 1 - b),
      direction: trendUp ? 'UP' : 'DOWN',
    };
  }
  const resistance = highs.length ? Math.max(...highs.slice(-4).map((i) => candles[i].high)) : null;
  const support = lows.length ? Math.min(...lows.slice(-4).map((i) => candles[i].low)) : null;

  const series: ChartAnnotation['indicatorSeries'] = [];
  const push = (label: string, color: string, values: number[]) =>
    series.push({ label, color, values: values.map((v) => (fin(v) ? v : null)) });
  switch (strategyId) {
    case 'EMA_PULLBACK':
      push('EMA 20', '#f5c542', prep.ema20); push('EMA 50', '#38bdf8', prep.ema50); push('EMA 200', '#c084fc', prep.ema200);
      break;
    case 'SUPERTREND_MOMENTUM':
      push('Supertrend', '#22c55e', prep.supertrend);
      break;
    case 'ICHIMOKU_KUMO':
      push('Tenkan', '#38bdf8', prep.ichimoku.tenkan);
      push('Kijun', '#ef4444', prep.ichimoku.kijun);
      push('Senkou A', '#22c55e', prep.ichimoku.senkouA);
      push('Senkou B', '#f472b6', prep.ichimoku.senkouB);
      break;
    case 'BOLLINGER_SQUEEZE':
      push('BB atas', '#38bdf8', prep.bb.upper); push('BB tengah', '#f5c542', prep.bb.middle); push('BB bawah', '#38bdf8', prep.bb.lower);
      break;
    case 'DONCHIAN_BREAKOUT':
    case 'RANGE_STOCHASTIC':
    case 'CCI_EXTREME':
    case 'RANGE_REJECTION_SIDEWAYS':
      push('Donchian atas', '#38bdf8', prep.donchian.upper); push('Donchian bawah', '#38bdf8', prep.donchian.lower);
      break;
    case 'VWAP_REVERSION':
      push('VWAP', '#f5c542', prep.vwap);
      break;
    case 'GOLD_BREAKOUT_SR':
      push('EMA 200', '#c084fc', prep.ema200);
      break;
    case 'NIGHT_SCALPER':
      push('BB atas', '#38bdf8', prep.bb.upper); push('BB tengah', '#f5c542', prep.bb.middle); push('BB bawah', '#38bdf8', prep.bb.lower);
      break;
    case 'GOLD_SINGLE_SCALPER':
      push('EMA 20', '#f5c542', prep.ema20); push('EMA 50', '#38bdf8', prep.ema50);
      break;
    case 'GRID_MICRO':
      push('VWAP', '#f5c542', prep.vwap);
      push('Donchian atas', '#38bdf8', prep.donchian.upper);
      push('Donchian bawah', '#38bdf8', prep.donchian.lower);
      break;
    case 'MACD_ZERO':
      push('EMA 200', '#c084fc', prep.ema200);
      break;
    case 'KELTNER_PULLBACK':
      push('Keltner atas', '#38bdf8', prep.keltner.upper); push('Keltner tengah', '#f5c542', prep.keltner.middle); push('Keltner bawah', '#38bdf8', prep.keltner.lower);
      break;
    default:
      push('EMA 50', '#38bdf8', prep.ema50);
  }

  let sessionRange: ChartAnnotation['sessionRange'] = null;
  const lastMs = (candles[candles.length - 1]?.time || 0) * 1000;
  if (strategyId === 'LONDON_BREAKOUT') {
    const r = computeSessionRange(candles, candles.length - 1, 'Asia/Jakarta', 6 * 60, 14 * 60);
    if (r) sessionRange = { high: r.high, low: r.low, label: 'Range Asia' };
  } else if (strategyId === 'NY_OPENING_RANGE') {
    const r = computeSessionRange(candles, candles.length - 1, 'America/New_York', 9 * 60 + 30, 10 * 60);
    if (r) sessionRange = { high: r.high, low: r.low, label: 'Opening range Amerika' };
  }
  void lastMs;

  return {
    trendline,
    support,
    resistance,
    pattern: detectPattern(candles, highs, lows),
    indicatorSeries: series,
    sessionRange,
  };
}

// --- Caption notifikasi scanner (pop-up, jurnal, WhatsApp grup) --------------

export function scannerStatusLabel(status: ScannerJournalEntry['status']): string {
  switch (status) {
    case 'PASSED': return 'Sinyal Lolos';
    case 'HELD': return 'Sinyal Ditahan';
    case 'PENDING_APPROVAL': return 'Menunggu Persetujuan';
    case 'APPROVED': return 'Disetujui Pengguna';
    case 'REJECTED': return 'Dilewati Pengguna';
    case 'EXPIRED': return 'Sinyal Hangus';
    case 'ERROR': return 'Scanner Gagal — Sinyal Ditahan';
  }
}

export function scannerModeLabel(mode: ScannerMode): string {
  return mode === 'FILTER' ? 'Filter Otomatis' : mode === 'INFO' ? 'Info Saja' : 'Minta Persetujuan';
}

function fmtPrice(v: number): string {
  if (!fin(v)) return '-';
  const abs = Math.abs(v);
  return abs >= 100 ? v.toFixed(2) : abs >= 10 ? v.toFixed(3) : v.toFixed(5);
}

export function formatScannerCaption(entry: ScannerJournalEntry): string {
  const when = new Date(entry.createdAt).toLocaleString('id-ID', {
    timeZone: 'Asia/Jakarta', day: '2-digit', month: 'short', year: 'numeric',
    hour: '2-digit', minute: '2-digit',
  });
  const lines = [
    `*Mira AI Scanner Pro — ${scannerStatusLabel(entry.status)}*`,
    `${entry.strategyName} · ${entry.symbol} ${entry.timeframe} · ${entry.side} · ${entry.executionMode === 'demo' ? 'Demo' : 'Real'}`,
    `Skor kualitas sinyal: ${entry.score}/100 (bukan peluang menang)`,
    `Mode scanner: ${scannerModeLabel(entry.mode)} · ${when} WIB`,
    '',
    '*Alasan pemeriksaan:*',
    ...entry.checks.map(
      (c) => `${c.status === 'PASS' ? '✅' : c.status === 'WARN' ? '⚠️' : '⛔'} ${c.label}: ${c.detail}`
    ),
    '',
    entry.annotation.pattern
      ? `Pola terdeteksi: ${entry.annotation.pattern.name}. Trendline ${entry.annotation.trendline ? entry.annotation.trendline.direction.toLowerCase() : 'tidak jelas'}, support ${fmtPrice(entry.annotation.support ?? NaN)}, resistance ${fmtPrice(entry.annotation.resistance ?? NaN)}.`
      : `Pola: tidak ada pola jelas. Trendline ${entry.annotation.trendline ? entry.annotation.trendline.direction.toLowerCase() : 'tidak jelas'}, support ${fmtPrice(entry.annotation.support ?? NaN)}, resistance ${fmtPrice(entry.annotation.resistance ?? NaN)}.`,
    `Entry ${fmtPrice(entry.entryPrice)} · SL ${fmtPrice(entry.stopLoss)} · TP ${fmtPrice(entry.takeProfit)} · lot ${entry.lot} · risiko $${entry.riskUsd.toFixed(2)}`,
    '',
    'Snapshot chart B Lengkap terlampir. Penilaian kualitas sinyal, bukan janji profit. — MiraTrade',
  ];
  return lines.join('\n').slice(0, 4096);
}

/** Bersihkan entri jurnal scanner dari data tersimpan/API. */
export function normalizeScannerJournalEntry(raw: unknown): ScannerJournalEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  const id = String(e.id || '').slice(0, 120);
  if (!id || !isScalpingStrategyId(e.strategyId)) return null;
  const candlesRaw = Array.isArray(e.candles) ? e.candles.slice(-80) : [];
  const candles: Candle[] = candlesRaw
    .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
    .map((c) => ({
      time: Number(c.time) || 0,
      open: Number(c.open) || 0,
      high: Number(c.high) || 0,
      low: Number(c.low) || 0,
      close: Number(c.close) || 0,
      volume: Number(c.volume) || 0,
    }))
    .filter((c) => c.close > 0);
  const status = ['PASSED', 'HELD', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'EXPIRED', 'ERROR'].includes(String(e.status))
    ? (e.status as ScannerJournalEntry['status'])
    : 'HELD';
  const annotation =
    e.annotation && typeof e.annotation === 'object'
      ? (e.annotation as ChartAnnotation)
      : buildChartAnnotation(e.strategyId, candles);
  return {
    id,
    botId: String(e.botId || '').slice(0, 80),
    botName: String(e.botName || '').slice(0, 120),
    strategyId: e.strategyId,
    strategyName: String(e.strategyName || scalpingPreset(e.strategyId).name).slice(0, 120),
    symbol: String(e.symbol || 'XAUUSD').slice(0, 20),
    timeframe: (['M1', 'M5', 'M15', 'M30', 'H1', 'H4'].includes(String(e.timeframe))
      ? e.timeframe
      : 'M5') as Timeframe,
    side: e.side === 'SELL' ? 'SELL' : 'BUY',
    mode: normalizeScannerMode(e.mode),
    status,
    score: Math.max(0, Math.min(100, Math.round(Number(e.score) || 0))),
    checks: Array.isArray(e.checks) ? (e.checks as ScannerCheck[]).slice(0, 12) : [],
    reasons: Array.isArray(e.reasons) ? e.reasons.map(String).slice(0, 16) : [],
    entryPrice: Number(e.entryPrice) || 0,
    stopLoss: Number(e.stopLoss) || 0,
    takeProfit: Number(e.takeProfit) || 0,
    lot: Number(e.lot) || 0.01,
    riskUsd: Number(e.riskUsd) || 0,
    executionMode: e.executionMode === 'exness_bridge' ? 'exness_bridge' : 'demo',
    signalBarTime: Number(e.signalBarTime) || 0,
    createdAt: Number(e.createdAt) || Date.now(),
    ...(Number(e.expiresAt) ? { expiresAt: Number(e.expiresAt) } : {}),
    ...(Number(e.decidedAt) ? { decidedAt: Number(e.decidedAt) } : {}),
    candles,
    annotation,
    ...(e.waStatus ? { waStatus: e.waStatus as ScannerJournalEntry['waStatus'] } : {}),
    ...(e.waError ? { waError: String(e.waError).slice(0, 300) } : {}),
    ...(fin(Number(e.outcomePnl)) && e.outcomePnl !== undefined
      ? { outcomePnl: Number(e.outcomePnl) }
      : {}),
    ...(e.outcomeReason ? { outcomeReason: String(e.outcomeReason).slice(0, 120) } : {}),
    ...(e.positionId ? { positionId: String(e.positionId).slice(0, 120) } : {}),
    ...(fin(Number(e.shadowOutcomePnl)) && e.shadowOutcomePnl !== undefined
      ? { shadowOutcomePnl: Number(e.shadowOutcomePnl) }
      : {}),
    ...(fin(Number(e.shadowOutcomeR)) && e.shadowOutcomeR !== undefined
      ? { shadowOutcomeR: Number(e.shadowOutcomeR) }
      : {}),
    ...(e.shadowOutcomeReason === 'TP_HIT' ||
    e.shadowOutcomeReason === 'STOP_LOSS' ||
    e.shadowOutcomeReason === 'TIME_STOP'
      ? { shadowOutcomeReason: e.shadowOutcomeReason }
      : {}),
    ...(Number(e.shadowResolvedAt) ? { shadowResolvedAt: Number(e.shadowResolvedAt) } : {}),
  };
}

// --- GRID Micro Scalping (EA ke-13) ------------------------------------------

/** Batas level GRID Micro: eksposur total maksimal 4x lot dasar. */
export const GRID_MICRO_MAX_LEVELS = 4;
/** Jarak antar level dalam ATR (jarak rapat khas scalping). */
export const GRID_MICRO_STEP_ATR_MULT = 0.35;
/** SL keseluruhan basket dari entry awal, dalam ATR. */
export const GRID_MICRO_SL_ATR_MULT = 2.2;
/** TP basket dari entry awal, dalam ATR. */
export const GRID_MICRO_TP_ATR_MULT = 0.55;
/** Jeda minimum antar level dan time-stop satu siklus grid micro. */
export const GRID_MICRO_LEVEL_COOLDOWN_MS = 5 * 60_000;
export const GRID_MICRO_TIME_STOP_MS = 12 * 60 * 60_000;

export function maxOpenPositionsForStrategy(id: ScalpingStrategyId): number {
  return id === 'GRID_MICRO' ? GRID_MICRO_MAX_LEVELS : 1;
}

export interface GridMicroPlan {
  maxLevels: number;
  stepDistance: number;
  stopLossDistance: number;
  takeProfitDistance: number;
  /** Lot tiap level: selalu sama dengan lot dasar (anti-martingale). */
  lotPerLevel: number;
  /** Eksposur lot total bila semua level terisi. */
  maxExposureLot: number;
}

export function gridMicroPlan(atr: number, baseLot: number): GridMicroPlan {
  const lot = Math.max(0.01, baseLot || 0.01);
  return {
    maxLevels: GRID_MICRO_MAX_LEVELS,
    stepDistance: GRID_MICRO_STEP_ATR_MULT * atr,
    stopLossDistance: GRID_MICRO_SL_ATR_MULT * atr,
    takeProfitDistance: GRID_MICRO_TP_ATR_MULT * atr,
    lotPerLevel: lot,
    maxExposureLot: Number((lot * GRID_MICRO_MAX_LEVELS).toFixed(2)),
  };
}

/**
 * Boleh membuka level GRID Micro berikutnya? Syarat: belum mencapai
 * batas level/eksposur, harga bergerak melawan minimal satu step dari
 * entry level terakhir, jeda antar level lewat, dan siklus belum
 * melewati time-stop. Lot level baru selalu sama (tidak naik).
 */
export function shouldAddGridMicroLevel(input: {
  side: 'BUY' | 'SELL';
  openLevels: number;
  lastEntryPrice: number;
  currentPrice: number;
  stepDistance: number;
  lastOrderAtMs: number;
  cycleOpenedAtMs: number;
  nowMs: number;
}): { allowed: boolean; reason: string } {
  if (input.openLevels < 1) return { allowed: false, reason: 'Belum ada level awal GRID Micro.' };
  if (input.openLevels >= GRID_MICRO_MAX_LEVELS) {
    return { allowed: false, reason: `Batas ${GRID_MICRO_MAX_LEVELS} level GRID Micro tercapai (batas eksposur total).` };
  }
  if (input.nowMs - input.cycleOpenedAtMs >= GRID_MICRO_TIME_STOP_MS) {
    return { allowed: false, reason: 'Siklus GRID Micro melewati time-stop 12 jam, tidak menambah level.' };
  }
  if (input.nowMs - input.lastOrderAtMs < GRID_MICRO_LEVEL_COOLDOWN_MS) {
    return { allowed: false, reason: 'Masih jeda antar level GRID Micro.' };
  }
  const adverse =
    input.side === 'BUY'
      ? input.lastEntryPrice - input.currentPrice
      : input.currentPrice - input.lastEntryPrice;
  if (!(input.stepDistance > 0) || adverse < input.stepDistance) {
    return { allowed: false, reason: 'Harga belum bergerak melawan satu step grid micro.' };
  }
  return { allowed: true, reason: `Level ${input.openLevels + 1} GRID Micro: harga melawan ${adverse.toFixed(5)} melewati step.` };
}

// --- Preset siap pakai per pair dan sesi -------------------------------------

export interface BotReadyPreset {
  id: string;
  name: string;
  strategyId: ScalpingStrategyId;
  symbol: string;
  timeframe: Timeframe;
  /** Jam sesi dalam WIB (perkiraan mengikuti DST London/New York). */
  sessionWibLabel: string;
  marketCharacter: string;
  /** Peringatan kapan preset sebaiknya mati. */
  turnOffWhen: string;
  baseVolumeLot: number;
  maxDailyDrawdownPct: number;
  maxSpreadPoints: number;
  /** Scanner dinyalakan untuk pengguna Pro; non-Pro tetap jalan tanpa scanner. */
  scannerForPro: boolean;
}

export const BOT_READY_PRESETS: BotReadyPreset[] = [
  {
    id: 'xauusd-london', name: 'XAUUSD London', strategyId: 'EMA_PULLBACK',
    symbol: 'XAUUSD', timeframe: 'M5', sessionWibLabel: '±14.00–23.00 WIB (sesi London)',
    marketCharacter: 'Emas bergerak tren saat London aktif; pullback ke EMA 20 searah tren besar.',
    turnOffWhen: 'Matikan saat emas sideways sempit (ADX rendah) atau menjelang berita besar USD.',
    baseVolumeLot: 0.01, maxDailyDrawdownPct: 3, maxSpreadPoints: 60, scannerForPro: true,
  },
  {
    id: 'xauusd-new-york', name: 'XAUUSD New York', strategyId: 'NY_OPENING_RANGE',
    symbol: 'XAUUSD', timeframe: 'M5', sessionWibLabel: '±19.30–22.00 WIB (pembukaan Amerika)',
    marketCharacter: 'Gerakan awal Amerika pada emas; mengikuti penembusan opening range 30 menit.',
    turnOffWhen: 'Matikan pada malam rilis data besar Amerika (CPI/NFP/FOMC) — gerakan awal bisa liar.',
    baseVolumeLot: 0.01, maxDailyDrawdownPct: 3, maxSpreadPoints: 60, scannerForPro: true,
  },
  {
    id: 'eurusd-sideways-asia', name: 'EURUSD Sideways Asia', strategyId: 'RANGE_STOCHASTIC',
    symbol: 'EURUSD', timeframe: 'M5', sessionWibLabel: '±06.00–14.00 WIB (sesi Asia)',
    marketCharacter: 'EURUSD cenderung range tenang di Asia; beli dekat batas bawah, jual dekat batas atas.',
    turnOffWhen: 'Matikan begitu range jebol atau sesi London mulai bergerak tren.',
    baseVolumeLot: 0.01, maxDailyDrawdownPct: 2, maxSpreadPoints: 30, scannerForPro: true,
  },
  {
    id: 'eurusd-london-breakout', name: 'EURUSD London Breakout', strategyId: 'LONDON_BREAKOUT',
    symbol: 'EURUSD', timeframe: 'M5', sessionWibLabel: '±14.00–17.00 WIB (awal London)',
    marketCharacter: 'Range Asia yang tenang ditembus saat London dibuka; mengikuti arah penembusan.',
    turnOffWhen: 'Matikan bila range Asia sudah terlalu lebar — gerakan utamanya sudah terjadi.',
    baseVolumeLot: 0.01, maxDailyDrawdownPct: 2, maxSpreadPoints: 30, scannerForPro: true,
  },
  {
    id: 'xauusd-grid-micro-sideways', name: 'XAUUSD GRID Micro Sideways', strategyId: 'GRID_MICRO',
    symbol: 'XAUUSD', timeframe: 'M5', sessionWibLabel: '±14.00–23.00 WIB (London & New York)',
    marketCharacter: 'Emas sideways bolak-balik di sekitar VWAP; grid micro 4 level lot sama menuju target basket.',
    turnOffWhen: 'Matikan saat emas tren kuat satu arah atau berita besar — kelemahan utama grid adalah tren.',
    baseVolumeLot: 0.01, maxDailyDrawdownPct: 3, maxSpreadPoints: 60, scannerForPro: true,
  },
  {
    id: 'xauusd-momentum-ny', name: 'XAUUSD Momentum New York', strategyId: 'SUPERTREND_MOMENTUM',
    symbol: 'XAUUSD', timeframe: 'M5', sessionWibLabel: '±19.00–24.00 WIB (sesi New York)',
    marketCharacter: 'Momentum emas malam hari; entry saat Supertrend berbalik dengan ADX kuat.',
    turnOffWhen: 'Matikan saat pasar sepi tanpa tren (ADX di bawah 20) — sinyalnya berbalik berulang.',
    baseVolumeLot: 0.01, maxDailyDrawdownPct: 3, maxSpreadPoints: 60, scannerForPro: true,
  },
];

/**
 * Terapkan preset siap pakai ke formulir bot. Hanya mengisi formulir:
 * pengguna tetap meninjau dan menekan buat/jalankan sendiri. Semua
 * paket boleh memakai preset; scanner hanya menyala untuk Pro.
 */
export function applyBotReadyPreset(
  config: BotConfig,
  presetId: string,
  planId: PlanId | string | null | undefined
): BotConfig {
  const ready = BOT_READY_PRESETS.find((p) => p.id === presetId) || BOT_READY_PRESETS[0];
  const base = applyScalpingPreset(config, ready.strategyId);
  return {
    ...base,
    name: `${ready.name} · ${scalpingPreset(ready.strategyId).name}`,
    symbol: ready.symbol,
    timeframe: ready.timeframe,
    baseVolumeLot: ready.baseVolumeLot,
    orderPerLevelLot: ready.baseVolumeLot,
    maxDailyDrawdownPct: ready.maxDailyDrawdownPct,
    maxSpreadPoints: ready.maxSpreadPoints,
    scannerEnabled: ready.scannerForPro && scannerAllowedForPlan(planId),
    scannerMode: normalizeScannerMode(config.scannerMode),
  };
}

/** Konfigurasi bot scalping dari preset (dipakai form + nama bot). */
export function applyScalpingPreset(config: BotConfig, strategyId: ScalpingStrategyId): BotConfig {
  const preset = scalpingPreset(strategyId);
  return {
    ...config,
    botType: 'SCALPING',
    scalpingStrategyId: preset.id,
    strategyName: preset.name,
    symbol: preset.defaultSymbol,
    timeframe: preset.defaultTimeframe,
    strategyMode: 'CUSTOM',
    name: `${preset.defaultSymbol} ${preset.name}`,
    scannerEnabled: config.scannerEnabled !== false,
    scannerMode: normalizeScannerMode(config.scannerMode),
    // Filter entry hanya untuk EA breakout: dipertahankan saat pindah
    // antar EA breakout, direset ke 'none' untuk EA lain.
    entryFilter: isBreakoutStrategyId(preset.id)
      ? normalizeEntryFilter(config.entryFilter)
      : 'none',
    ...(preset.id === 'GRID_MICRO'
      ? { gridLevels: GRID_MICRO_MAX_LEVELS, orderPerLevelLot: config.baseVolumeLot }
      : {}),
  };
}

export function scalpingConfigSummary(config: BotConfig): string {
  const preset = scalpingPreset(config.scalpingStrategyId);
  const filter = normalizeEntryFilter(config.entryFilter);
  const filterPart =
    filter !== 'none' && isBreakoutStrategyId(preset.id)
      ? ` · filter ${entryFilterLabel(filter)}`
      : '';
  return `${preset.name} · ${preset.indicatorLabel} · sesi ${preset.sessionLabel}${filterPart}`;
}
