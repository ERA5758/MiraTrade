// Mira DayTrade — engine murni (tanpa I/O) Sprint 1 + Sprint 2.
// Dipakai bersama klien (pratinjau) dan server (verdict resmi + Time Machine).
// Edukasi + demo: modul ini TIDAK mengeksekusi order apa pun.

export type DayTradeSide = 'BUY' | 'SELL';
export type DayTradeSetup = 'session_breakout' | 'ema_pullback' | 'breakout_retest';
export type DayTradeSession = 'LONDON' | 'NEW_YORK' | 'ALL_DAY';
export type DayTradeSymbol = 'XAUUSD' | 'BTCUSD' | 'EURUSD' | 'GBPUSD' | 'USDJPY' | 'AUDUSD';

export interface DayTradeSymbolSpec {
  symbol: DayTradeSymbol;
  label: string;
  decimals: number;
  point: number;
  /** Unit kontrak per 1 lot (katalog aplikasi/broker): XAU 100oz, forex 100.000, BTC 1. */
  contractSize: number;
  /** USD per gerak harga 1,0 per 1 lot pada harga entry (USDJPY dibagi harga). */
  usdPerPriceUnit: (entry: number) => number;
  spreadWarnPoints: number;
  spreadBlockPoints: number;
  /** Ambang minimum harga bergerak (satuan harga pair). */
  priceMovedFloor: number;
  /** Rentang kewarasan harga pair (bukan batas trading): di luar ini harga
   * dianggap salah skala/sumber (mis. BTCUSD terbaca 1,11 seperti forex)
   * dan rencana ditahan, tidak ditampilkan sebagai rencana valid. */
  minPlausiblePrice: number;
  maxPlausiblePrice: number;
  allDay: boolean;
  currencies: string[];
}

export const DAYTRADE_SYMBOLS: DayTradeSymbolSpec[] = [
  { symbol: 'XAUUSD', label: 'XAUUSD · Emas', decimals: 2, point: 0.01, contractSize: 100, usdPerPriceUnit: () => 100, spreadWarnPoints: 35, spreadBlockPoints: 50, priceMovedFloor: 1, minPlausiblePrice: 500, maxPlausiblePrice: 20000, allDay: false, currencies: ['USD'] },
  { symbol: 'BTCUSD', label: 'BTCUSD · Bitcoin', decimals: 2, point: 0.01, contractSize: 1, usdPerPriceUnit: () => 1, spreadWarnPoints: 4000, spreadBlockPoints: 8000, priceMovedFloor: 100, minPlausiblePrice: 1000, maxPlausiblePrice: 1000000, allDay: true, currencies: ['USD'] },
  { symbol: 'EURUSD', label: 'EURUSD', decimals: 5, point: 0.00001, contractSize: 100000, usdPerPriceUnit: () => 100000, spreadWarnPoints: 30, spreadBlockPoints: 50, priceMovedFloor: 0.001, minPlausiblePrice: 0.5, maxPlausiblePrice: 2, allDay: false, currencies: ['EUR', 'USD'] },
  { symbol: 'GBPUSD', label: 'GBPUSD', decimals: 5, point: 0.00001, contractSize: 100000, usdPerPriceUnit: () => 100000, spreadWarnPoints: 30, spreadBlockPoints: 50, priceMovedFloor: 0.001, minPlausiblePrice: 0.5, maxPlausiblePrice: 3, allDay: false, currencies: ['GBP', 'USD'] },
  { symbol: 'USDJPY', label: 'USDJPY', decimals: 3, point: 0.001, contractSize: 100000, usdPerPriceUnit: (entry) => (entry > 0 ? 100000 / entry : 0), spreadWarnPoints: 30, spreadBlockPoints: 50, priceMovedFloor: 0.1, minPlausiblePrice: 50, maxPlausiblePrice: 300, allDay: false, currencies: ['USD', 'JPY'] },
  { symbol: 'AUDUSD', label: 'AUDUSD', decimals: 5, point: 0.00001, contractSize: 100000, usdPerPriceUnit: () => 100000, spreadWarnPoints: 30, spreadBlockPoints: 50, priceMovedFloor: 0.001, minPlausiblePrice: 0.3, maxPlausiblePrice: 2, allDay: false, currencies: ['AUD', 'USD'] },
];

export function dayTradeSymbolSpec(symbol: string | null | undefined): DayTradeSymbolSpec {
  return DAYTRADE_SYMBOLS.find((s) => s.symbol === symbol) || DAYTRADE_SYMBOLS[0];
}
/** Harga masuk akal untuk pair ini? Menolak salah skala (BTCUSD 1,11). */
export function isPlausibleDayTradePrice(
  symbol: string | null | undefined,
  price: number
): boolean {
  const spec = dayTradeSymbolSpec(symbol);
  return (
    Number.isFinite(price) &&
    price >= spec.minPlausiblePrice &&
    price <= spec.maxPlausiblePrice
  );
}

export function isDayTradeSymbol(symbol: string | null | undefined): symbol is DayTradeSymbol {
  return DAYTRADE_SYMBOLS.some((s) => s.symbol === symbol);
}
/** Simbol broker -> pair DayTrade, null bila bukan pair populer.
 *  Crypto memakai simbol USDT broker (BTCUSDTm -> BTCUSD, keputusan
 *  pengguna 2 Jan 2027); varian USD lama tetap dikenali. */
export function dayTradeSymbolFromBroker(symbol: string | null | undefined): DayTradeSymbol | null {
  let clean = String(symbol || '').toUpperCase().replace(/[^A-Z]/g, '');
  clean = clean.replace(/(M|C|Z)$/, '');
  if (clean.endsWith('USDT')) clean = `${clean.slice(0, -4)}USD`;
  for (const spec of DAYTRADE_SYMBOLS) if (clean === spec.symbol) return spec.symbol;
  return null;
}

export const DAYTRADE_SETUPS: Array<{ id: DayTradeSetup; label: string }> = [
  { id: 'session_breakout', label: 'Breakout range sesi' },
  { id: 'ema_pullback', label: 'EMA Pullback' },
  { id: 'breakout_retest', label: 'Breakout-Retest' },
];


/**
 * Gerbang paket DayTrade (keputusan 30 Des 2026): Time Machine,
 * eksekusi demo, dan snapshot WA untuk Advanced & Pro. Basic tetap
 * Analisis Live + kartu rencana + risk gate + jurnal. AI Scanner
 * tetap khusus Pro (scannerAllowedForPlan, tidak diubah).
 */
export function dayTradePremiumAllowedForPlan(
  planId: string | null | undefined
): boolean {
  const plan = String(planId || '').toUpperCase();
  return plan === 'ADVANCED' || plan === 'PRO';
}

/**
 * Koneksi akun demo Exness (Trial/isDemo): admin selalu boleh;
 * pelanggan Advanced & Pro boleh dalam slot demo paketnya; Basic tidak.
 */
export function demoConnectAllowedForPlan(
  planId: string | null | undefined,
  isAdmin: boolean
): boolean {
  return Boolean(isAdmin) || dayTradePremiumAllowedForPlan(planId);
}

export interface DayTradePlanInput {
  symbol?: DayTradeSymbol;
  side: DayTradeSide;
  setup: DayTradeSetup;
  session: DayTradeSession;
  entry: number;
  stopLoss: number;
  takeProfit: number;
  /** Jam tutup posisi (flat-by), epoch ms. */
  flatByMs: number;
  reason?: string;
}

export interface DayTradeLotResult {
  maxLossUsd: number;
  slDistance: number;
  lot: number;
  actualRiskUsd: number;
  /** Risiko USD bila memakai lot minimum 0,01 pada jarak SL ini. */
  minLotRiskUsd: number;
  /** Persen ekuitas yang dibutuhkan agar lot minimum 0,01 muat. */
  requiredRiskPct: number | null;
  /** true bila lot minimum 0,01 saja sudah melebihi max loss. */
  belowMinimum: boolean;
}

/** Lot dari max loss per spesifikasi pair; dibulatkan ke bawah 0,01. */
export function calcDayTradeLot(args: {
  equityUsd: number;
  riskPct: number;
  entry: number;
  stopLoss: number;
  symbol?: DayTradeSymbol;
}): DayTradeLotResult {
  const spec = dayTradeSymbolSpec(args.symbol);
  const slDistance = Math.abs(args.entry - args.stopLoss);
  const maxLossUsd = Math.max(0, (args.equityUsd * args.riskPct) / 100);
  const perUnit = spec.usdPerPriceUnit(args.entry);
  const minLotRiskUsd = slDistance > 0 && perUnit > 0 ? 0.01 * slDistance * perUnit : 0;
  const requiredRiskPct =
    args.equityUsd > 0 && minLotRiskUsd > 0 ? (minLotRiskUsd / args.equityUsd) * 100 : null;
  if (!(slDistance > 0) || !(maxLossUsd > 0) || !(perUnit > 0)) {
    return {
      maxLossUsd: round2(maxLossUsd),
      slDistance,
      lot: 0,
      actualRiskUsd: 0,
      minLotRiskUsd: round2(minLotRiskUsd),
      requiredRiskPct,
      belowMinimum: true,
    };
  }
  const rawLot = maxLossUsd / (slDistance * perUnit);
  const lot = Math.floor(rawLot * 100 + 1e-9) / 100;
  return {
    maxLossUsd: round2(maxLossUsd),
    slDistance,
    lot,
    actualRiskUsd: round2(lot * slDistance * perUnit),
    minLotRiskUsd: round2(minLotRiskUsd),
    requiredRiskPct,
    belowMinimum: lot < 0.01,
  };
}

export function dayTradeRewardRisk(plan: DayTradePlanInput): number {
  const risk = Math.abs(plan.entry - plan.stopLoss);
  const reward = Math.abs(plan.takeProfit - plan.entry);
  if (!(risk > 0)) return 0;
  return Math.round((reward / risk) * 100) / 100;
}

export function roundPrice(v: number, symbol?: DayTradeSymbol): number {
  const d = dayTradeSymbolSpec(symbol).decimals;
  const f = 10 ** d;
  return Math.round(v * f) / f;
}

/** Harga tampil per desimal pair: forex 5, USDJPY 3, emas/BTC 2. */
export function formatDayTradePrice(v: number, symbol?: DayTradeSymbol | string | null): string {
  const d = dayTradeSymbolSpec(symbol).decimals;
  return v.toLocaleString('id-ID', { minimumFractionDigits: d, maximumFractionDigits: d });
}

/**
 * Skala vertikal chart satu timeframe: rentang candle timeframe itu,
 * anotasi hanya ikut bila dekat (level jauh tidak meratakan candle),
 * padding dari rentang/ATR nyata — bukan minimum absolut (0,5 menelan
 * seluruh rentang EURUSD dan chart jadi garis datar).
 */
export function buildDayTradeChartScale(
  candles: Array<{ high: number; low: number }>,
  annotationPrices: Array<number | null | undefined> = [],
  symbol?: DayTradeSymbol | string | null
): { min: number; max: number; atr: number } {
  const spec = dayTradeSymbolSpec(symbol);
  const valid = candles.filter((c) => Number.isFinite(c.high) && Number.isFinite(c.low) && c.high > 0);
  if (!valid.length) return { min: 0, max: 1, atr: 0 };
  const coreMin = Math.min(...valid.map((c) => c.low));
  const coreMax = Math.max(...valid.map((c) => c.high));
  const coreRange = coreMax - coreMin;
  const atr =
    valid.slice(-14).reduce((a, c) => a + Math.max(0, c.high - c.low), 0) /
    Math.max(1, Math.min(14, valid.length));
  const allowance = Math.max(coreRange * 0.5, atr * 1.5, spec.point * 20);
  let lo = coreMin;
  let hi = coreMax;
  for (const v of annotationPrices) {
    if (v === null || v === undefined || !Number.isFinite(v) || v <= 0) continue;
    if (v >= coreMin - allowance && v <= coreMax + allowance) {
      lo = Math.min(lo, v);
      hi = Math.max(hi, v);
    }
  }
  const range = hi - lo;
  const pad = Math.max(range * 0.08, atr * 0.35, spec.point * 10);
  return { min: lo - pad, max: hi + pad, atr };
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

// ---------------------------------------------------------------------------
// Risk gate PASS/BLOCK
// ---------------------------------------------------------------------------

export type RiskCheckStatus = 'PASS' | 'BLOCK' | 'WARN';
export interface RiskCheck {
  id: string;
  label: string;
  status: RiskCheckStatus;
  detail: string;
}

export interface DayTradeRiskContext {
  equityUsd: number;
  riskPct: number;
  /** Rencana PASS tersimpan/diambil hari ini (zona Asia/Jakarta).
   * Rencana dilewati/tidak diambil dan BLOCK tidak terhitung. */
  plansToday: number;
  /** Arah rencana PASS tersimpan/diambil hari ini, untuk cek duplikat. */
  planSidesToday: DayTradeSide[];
  /** Rugi terealisasi hari ini dalam USD (positif = rugi). */
  dailyLossUsd: number;
  dailyLossLimitUsd: number;
  /** Risiko terbuka terhitung dari posisi EA + GRID (USD, dari jarak SL). */
  openRiskUsd: number;
  /** Posisi terbuka tanpa SL: risikonya tidak terhitung, wajib diperingatkan. */
  openPositionsWithoutSl: number;
  /** Batas total risiko akun, persen ekuitas. */
  accountRiskLimitPct: number;
  /** Mata uang akun untuk teks detail (nominal dihitung dalam USD). */
  accountCurrency?: string;
  /** Kurs USD -> mata uang akun; tanpa kurs teks tetap USD jujur. */
  usdToAccountRate?: number;
  nowMs: number;
  sessionOpen: boolean;
  /** Spread XAUUSD dalam poin aplikasi (0,01); null bila tidak diketahui. */
  spreadPoints: number | null;
  /** Menit ke berita dampak tinggi terdekat; null bila tidak ada/tidak diketahui. */
  newsInMinutes: number | null;
}

export interface DayTradeRiskVerdict {
  verdict: 'PASS' | 'BLOCK';
  checks: RiskCheck[];
  lot: DayTradeLotResult;
  rewardRisk: number;
  /** Alasan BLOCK pertama, untuk pesan singkat. */
  blockReason: string | null;
}

export const DAYTRADE_MAX_PLANS_PER_DAY = 3;
export const DAYTRADE_MIN_REWARD_RISK = 1.2;
export const DAYTRADE_MAX_RISK_PCT = 10;
/** Di atas ini risk gate memberi WARN risiko tinggi (bukan BLOCK). */
export const DAYTRADE_HIGH_RISK_WARN_PCT = 2;
export const DAYTRADE_SPREAD_WARN_POINTS = 35;
export const DAYTRADE_SPREAD_BLOCK_POINTS = 50;
export const DAYTRADE_NEWS_BLOCK_MINUTES = 30;
export const DAYTRADE_FLAT_BY_MIN_MINUTES = 15;

export function evaluateDayTradeRisk(
  plan: DayTradePlanInput,
  ctx: DayTradeRiskContext
): DayTradeRiskVerdict {
  const checks: RiskCheck[] = [];
  const spec = dayTradeSymbolSpec(plan.symbol);
  const fmtUsd = (usd: number): string => {
    const cur = String(ctx.accountCurrency || 'USD').toUpperCase();
    const rate = Number(ctx.usdToAccountRate) || 0;
    if (cur === 'IDR' && rate > 0) {
      return `Rp${Math.round(usd * rate).toLocaleString('id-ID')}`;
    }
    if (cur !== 'USD' && rate > 0) {
      return `${cur} ${(usd * rate).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    return `$${usd.toFixed(2)}`;
  };
  const lot = calcDayTradeLot({
    equityUsd: ctx.equityUsd,
    riskPct: ctx.riskPct,
    entry: plan.entry,
    stopLoss: plan.stopLoss,
    symbol: spec.symbol,
  });
  const rr = dayTradeRewardRisk(plan);
  const push = (id: string, label: string, status: RiskCheckStatus, detail: string) =>
    checks.push({ id, label, status, detail });

  // Kewarasan harga per pair: entry/SL/TP di luar rentang pair (salah
  // skala sumber, mis. BTCUSD 1,11 dengan SL negatif) = BLOCK, rencana
  // tidak boleh lolos/disimpan/dieksekusi.
  const pricesPlausible =
    isPlausibleDayTradePrice(spec.symbol, plan.entry) &&
    isPlausibleDayTradePrice(spec.symbol, plan.stopLoss) &&
    isPlausibleDayTradePrice(spec.symbol, plan.takeProfit);
  push(
    'price_sanity',
    'Harga masuk akal untuk pair',
    pricesPlausible ? 'PASS' : 'BLOCK',
    pricesPlausible
      ? `Entry ${fmt(plan.entry, spec.decimals)} dalam rentang wajar ${spec.symbol}.`
      : `Entry/SL/TP (${fmt(plan.entry, spec.decimals)} / ${fmt(plan.stopLoss, spec.decimals)} / ${fmt(plan.takeProfit, spec.decimals)}) di luar rentang wajar ${spec.symbol} (${fmt(spec.minPlausiblePrice, spec.decimals)}–${fmt(spec.maxPlausiblePrice, spec.decimals)}). Harga acuan kemungkinan salah skala; rencana ditahan, muat ulang harga atau isi manual dari chart broker.`
  );

  // SL wajib + sisi benar
  const slOk =
    plan.stopLoss > 0 &&
    (plan.side === 'BUY' ? plan.stopLoss < plan.entry : plan.stopLoss > plan.entry);
  const tpOk =
    plan.takeProfit > 0 &&
    (plan.side === 'BUY' ? plan.takeProfit > plan.entry : plan.takeProfit < plan.entry);
  push(
    'stop_loss',
    'Stop loss wajib & di sisi yang benar',
    slOk && tpOk ? 'PASS' : 'BLOCK',
    slOk && tpOk
      ? `SL ${fmt(plan.stopLoss, spec.decimals)} · TP ${fmt(plan.takeProfit, spec.decimals)}`
      : 'Periksa lagi posisi SL/TP terhadap entry dan arah rencana.'
  );

  push(
    'reward_risk',
    `Reward:risk minimum ${String(DAYTRADE_MIN_REWARD_RISK).replace('.', ',')}`,
    rr >= DAYTRADE_MIN_REWARD_RISK ? 'PASS' : 'BLOCK',
    `Reward:risk rencana ini ${String(rr).replace('.', ',')}R.`
  );

  push(
    'risk_pct',
    `Risiko per trade maksimum ${DAYTRADE_MAX_RISK_PCT}% ekuitas`,
    !(ctx.riskPct > 0) || ctx.riskPct > DAYTRADE_MAX_RISK_PCT
      ? 'BLOCK'
      : ctx.riskPct > DAYTRADE_HIGH_RISK_WARN_PCT
        ? 'WARN'
        : 'PASS',
    ctx.riskPct > DAYTRADE_HIGH_RISK_WARN_PCT && ctx.riskPct <= DAYTRADE_MAX_RISK_PCT
      ? `PERINGATAN RISIKO TINGGI: risiko dipilih ${String(ctx.riskPct).replace('.', ',')}% · max rugi ${fmtUsd(lot.maxLossUsd)}. Satu SL menghapus ${String(ctx.riskPct).replace('.', ',')}% ekuitas; pilihan aman umumnya 0,5–2%.`
      : `Risiko dipilih ${String(ctx.riskPct).replace('.', ',')}% · max rugi ${fmtUsd(lot.maxLossUsd)}.`
  );

  push(
    'lot_minimum',
    'Lot dari max loss',
    lot.belowMinimum ? 'BLOCK' : 'PASS',
    lot.belowMinimum
      ? `Lot 0,00 karena max loss ${fmtUsd(lot.maxLossUsd)} belum cukup: lot minimum 0,01 pada jarak SL ini berisiko ${fmtUsd(lot.minLotRiskUsd)}${lot.requiredRiskPct !== null ? ` (butuh risiko ±${lot.requiredRiskPct.toFixed(1).replace('.', ',')}% ekuitas)` : ''}. ${lot.requiredRiskPct !== null && lot.requiredRiskPct > DAYTRADE_MAX_RISK_PCT ? `Bahkan batas maksimum ${DAYTRADE_MAX_RISK_PCT}% belum cukup; perkecil jarak SL atau tambah ekuitas.` : 'Perkecil jarak SL atau naikkan risiko per trade dengan sadar risikonya.'}`
      : `Lot ${lot.lot.toFixed(2).replace('.', ',')} · risiko aktual ${fmtUsd(lot.actualRiskUsd)}.`
  );

  push(
    'plans_today',
    `Maksimum ${DAYTRADE_MAX_PLANS_PER_DAY} rencana per hari`,
    ctx.plansToday < DAYTRADE_MAX_PLANS_PER_DAY ? 'PASS' : 'BLOCK',
    `Hari ini sudah ${ctx.plansToday} rencana tersimpan/diambil yang lolos. Rencana yang tidak diambil tidak terhitung. DayTrade itu 1–3 rencana berkualitas, bukan balas dendam ke pasar.`
  );

  push(
    'duplicate',
    'Tidak duplikat arah yang sama',
    ctx.planSidesToday.includes(plan.side) ? 'BLOCK' : 'PASS',
    ctx.planSidesToday.includes(plan.side)
      ? `Sudah ada rencana ${plan.side} ${spec.symbol} tersimpan yang lolos hari ini, jadi rencana searah baru ditahan. Rencana pair lain dan yang tidak diambil tidak memblokir.`
      : 'Belum ada rencana tersimpan searah hari ini. Rencana yang tidak diambil tidak memblokir.'
  );

  push(
    'daily_loss',
    'Batas rugi harian',
    ctx.dailyLossUsd < ctx.dailyLossLimitUsd ? 'PASS' : 'BLOCK',
    ctx.dailyLossUsd < ctx.dailyLossLimitUsd
      ? `Rugi hari ini ${fmtUsd(ctx.dailyLossUsd)} dari batas ${fmtUsd(ctx.dailyLossLimitUsd)}.`
      : `Batas rugi harian ${fmtUsd(ctx.dailyLossLimitUsd)} sudah tercapai. Entry baru dikunci hari ini; menutup posisi tetap boleh.`
  );

  const accountLimitUsd = (ctx.equityUsd * ctx.accountRiskLimitPct) / 100;
  const combinedUsd = ctx.openRiskUsd + lot.actualRiskUsd;
  push(
    'combined_risk',
    'Total risiko EA + GRID + DayTrade',
    combinedUsd <= accountLimitUsd ? 'PASS' : 'BLOCK',
    `Terbuka ${fmtUsd(ctx.openRiskUsd)} + rencana ini ${fmtUsd(lot.actualRiskUsd)} = ${fmtUsd(combinedUsd)} dari batas akun ${fmtUsd(accountLimitUsd)} (${String(ctx.accountRiskLimitPct).replace('.', ',')}% ekuitas).`
  );
  if (ctx.openPositionsWithoutSl > 0) {
    push(
      'positions_without_sl',
      'Posisi terbuka tanpa stop loss',
      'WARN',
      `${ctx.openPositionsWithoutSl} posisi EA/GRID tidak punya SL, jadi risikonya tidak ikut terhitung di atas. Angka gabungan bisa lebih besar dari yang tampil.`
    );
  }

  const minutesToFlatBy = Math.floor((plan.flatByMs - ctx.nowMs) / 60_000);
  const sessionOk = spec.allDay || ctx.sessionOpen;
  push(
    'session_window',
    'Jendela sesi & flat-by',
    !sessionOk || minutesToFlatBy < DAYTRADE_FLAT_BY_MIN_MINUTES ? 'BLOCK' : 'PASS',
    !sessionOk
      ? `Sesi ${plan.session === 'LONDON' ? 'London' : 'New York'} sedang tutup.`
      : minutesToFlatBy < DAYTRADE_FLAT_BY_MIN_MINUTES
        ? `Terlalu dekat jam flat-by (${minutesToFlatBy} menit lagi). Rencana baru butuh minimal ${DAYTRADE_FLAT_BY_MIN_MINUTES} menit ruang.`
        : `${spec.allDay ? 'Pasar 24 jam' : 'Sesi berjalan'}, flat-by ${minutesToFlatBy} menit lagi.`
  );

  if (ctx.spreadPoints === null) {
    push('spread', 'Spread', 'WARN', 'Spread saat ini tidak diketahui; periksa di chart sebelum lanjut.');
  } else {
    push(
      'spread',
      'Spread normal',
      ctx.spreadPoints > spec.spreadBlockPoints
        ? 'BLOCK'
        : ctx.spreadPoints > spec.spreadWarnPoints
          ? 'WARN'
          : 'PASS',
      `Spread ${ctx.spreadPoints} poin ${spec.symbol} (peringatan di atas ${spec.spreadWarnPoints}, blokir di atas ${spec.spreadBlockPoints}).`
    );
  }

  if (ctx.newsInMinutes === null) {
    push('news', 'Berita dampak tinggi', 'WARN', 'Jadwal berita tidak diketahui; periksa kalender ekonomi sebelum lanjut.');
  } else {
    const soon = Math.abs(ctx.newsInMinutes) <= DAYTRADE_NEWS_BLOCK_MINUTES;
    push(
      'news',
      'Berita dampak tinggi',
      soon ? 'BLOCK' : 'PASS',
      soon
        ? `Berita dampak tinggi ${ctx.newsInMinutes >= 0 ? `dalam ${ctx.newsInMinutes} menit` : `${Math.abs(ctx.newsInMinutes)} menit lalu`}. Tunggu lewat ${DAYTRADE_NEWS_BLOCK_MINUTES} menit.`
        : `Berita dampak tinggi terdekat ${ctx.newsInMinutes} menit lagi.`
    );
  }

  const firstBlock = checks.find((c) => c.status === 'BLOCK') || null;
  return {
    verdict: firstBlock ? 'BLOCK' : 'PASS',
    checks,
    lot,
    rewardRisk: rr,
    blockReason: firstBlock ? `${firstBlock.label}: ${firstBlock.detail}` : null,
  };
}

function fmt(v: number, decimals = 2): string {
  return v.toLocaleString('id-ID', { minimumFractionDigits: decimals, maximumFractionDigits: decimals });
}

/** Risiko terbuka terhitung dari posisi pair populer yang punya SL. */
export function openRiskFromPositions(
  positions: Array<{
    symbol: string;
    lot: number;
    entryPrice: number;
    stopLoss: number;
  }>
): { openRiskUsd: number; withoutSl: number } {
  let openRiskUsd = 0;
  let withoutSl = 0;
  for (const p of positions) {
    const symbol = dayTradeSymbolFromBroker(p.symbol);
    if (!symbol) continue;
    if (!(p.stopLoss > 0)) {
      withoutSl += 1;
      continue;
    }
    openRiskUsd +=
      Math.abs(p.entryPrice - p.stopLoss) * Math.abs(p.lot) * dayTradeSymbolSpec(symbol).usdPerPriceUnit(p.entryPrice);
  }
  return { openRiskUsd: round2(openRiskUsd), withoutSl };
}

// ---------------------------------------------------------------------------
// Jurnal
// ---------------------------------------------------------------------------

export type DayTradePlanStatus = 'rencana' | 'lewati' | 'selesai';

/** Sprint 4: keadaan eksekusi demo satu rencana. 'mengirim' adalah kunci
 * idempoten yang ditulis SEBELUM order dikirim; 'perlu_cek_manual'
 * berarti hasil order tidak diketahui dan tidak boleh dikirim ulang. */
export type DayTradeExecutionState =
  | 'mengirim'
  | 'tereksekusi'
  | 'gagal'
  | 'perlu_cek_manual';

export interface DayTradeExecution {
  state: DayTradeExecutionState;
  /** Akun tujuan eksekusi; entri lama tanpa field ini = demo. */
  accountKind?: 'demo' | 'real';
  attemptedAtMs: number;
  executedAtMs?: number;
  fillPrice?: number;
  ticket?: string;
  error?: string;
  /** Snapshot WhatsApp ke grup pelanggan sendiri. */
  waStatus?: 'QUEUED' | 'SENT' | 'SKIPPED_PREF' | 'SKIPPED_NO_GROUP' | 'FAILED';
  waError?: string;
  /** Pemantauan hasil: posisi masih terbuka / sudah tidak terbuka.
   * Hasil R tidak dikarang; hanya tercatat bila terbaca/diisi manual. */
  outcomeNote?: string;
  outcomeCheckedAtMs?: number;
}

export interface DayTradeJournalEntry {
  id: string;
  clientId: string;
  createdAtMs: number;
  dayKey: string; // Asia/Jakarta YYYY-MM-DD
  /** Pair rencana; entri lama tanpa field = XAUUSD. */
  symbol?: DayTradeSymbol;
  side: DayTradeSide;
  setup: DayTradeSetup;
  session: DayTradeSession;
  entry: number;
  stopLoss: number;
  takeProfit: number;
  flatByMs: number;
  reason: string;
  equityUsd: number;
  /** Konteks akun saat rencana dibuat (akun aktif di panel); entri lama tanpa field = demo. */
  accountKind?: 'demo' | 'real';
  /** Mata uang akun saat rencana dibuat (mis. IDR) + kurs USD->akun. */
  accountCurrency?: string;
  usdToAccountRate?: number;
  riskPct: number;
  lot: number;
  maxLossUsd: number;
  rewardRisk: number;
  verdict: 'PASS' | 'BLOCK';
  blockReason: string | null;
  status: DayTradePlanStatus;
  execution?: DayTradeExecution;
  /** Verdict Time Machine saat rencana disimpan, bila ada (untuk caption). */
  timeMachineVerdict?: string;
  resultR: number | null;
  disciplineNote: string;
  updatedAtMs: number;
}

export interface DayTradeSetupSummary {
  setup: DayTradeSetup;
  label: string;
  plans: number;
  finished: number;
  wins: number;
  winratePct: number | null;
  avgR: number | null;
}

/** Konteks akun aktif DayTrade mengikuti panel atas aplikasi:
 * saklar Demo|Real + akun broker terhubung. Mode Real dengan akun
 * Trial/virtual tetap demo (jujur, tidak mengaku real); mode Real
 * tanpa akun terhubung = netral (kind null). */
export interface DayTradeAccountContext {
  kind: 'demo' | 'real' | null;
  /** Ekuitas dalam USD untuk perhitungan lot/risk (nilai poin XAUUSD = USD). */
  equityUsd: number;
  /** Ekuitas dalam mata uang akun apa adanya (mis. Rp500.000). */
  equityAccount: number;
  /** Mata uang akun aktif (USD demo; currency broker untuk real). */
  currency: string;
  source: 'broker' | 'internal-demo' | 'none';
  /** Mode Real dipilih tetapi akun terhubung masih Trial/demo. */
  trialMismatch: boolean;
}

export function resolveDayTradeAccountContext(args: {
  mode: 'demo' | 'real';
  brokerConnected: boolean;
  brokerKind: 'demo' | 'real' | null;
  /** Ekuitas broker dalam mata uang akun (bukan selalu USD). */
  brokerEquityUsd: number;
  brokerCurrency?: string;
  /** Kurs USD -> mata uang akun (USDIDR) dari data pasar; 0 = belum diketahui. */
  usdToAccountRate?: number;
  demoEquityUsd: number;
}): DayTradeAccountContext {
  if (args.mode === 'demo') {
    const eq = Math.max(0, args.demoEquityUsd || 0);
    return { kind: 'demo', equityUsd: eq, equityAccount: eq, currency: 'USD', source: 'internal-demo', trialMismatch: false };
  }
  if (!args.brokerConnected || !args.brokerKind) {
    return { kind: null, equityUsd: 0, equityAccount: 0, currency: 'USD', source: 'none', trialMismatch: false };
  }
  const currency = String(args.brokerCurrency || 'USD').trim().toUpperCase() || 'USD';
  const equityAccount = Math.max(0, args.brokerEquityUsd || 0);
  // Akun non-USD (mis. IDR Rp500.000) tidak boleh diperlakukan sebagai
  // dolar: konversi dengan kurs pasar; tanpa kurs, equityUsd 0 sehingga
  // risk gate menahan rencana, bukan menghitung lot raksasa.
  const rate = Number(args.usdToAccountRate) || 0;
  const equityUsd =
    currency === 'USD' ? equityAccount : rate > 0 ? equityAccount / rate : 0;
  return {
    kind: args.brokerKind,
    equityUsd,
    equityAccount,
    currency,
    source: 'broker',
    trialMismatch: args.brokerKind === 'demo',
  };
}

/** Default jenis akun dialog eksekusi: konteks rencana, lalu akun aktif, lalu demo. */
export function defaultDayTradeExecuteKind(
  entry: Pick<DayTradeJournalEntry, 'accountKind'>,
  activeKind: 'demo' | 'real' | null
): 'demo' | 'real' {
  return entry.accountKind || activeKind || 'demo';
}

/** Hapus jurnal hanya rencana tidak dieksekusi: dilewati atau BLOCK.
 * Rencana PASS tersimpan/diambil dan yang selesai tidak bisa dihapus,
 * demi integritas jurnal edukasi (anti cherry-picking hasil). */
export function canDeleteDayTradeEntry(
  entry: Pick<DayTradeJournalEntry, 'verdict' | 'status' | 'execution'>
): boolean {
  if (entry.execution && entry.execution.state !== 'gagal') return false;
  return entry.status !== 'selesai' && (entry.status === 'lewati' || entry.verdict === 'BLOCK');
}

/** Tombol eksekusi demo hanya untuk rencana PASS tersimpan yang belum
 * dieksekusi; percobaan yang terbukti gagal boleh dicoba lagi. */
export function canExecuteDayTradeEntry(
  entry: Pick<DayTradeJournalEntry, 'verdict' | 'status' | 'execution'>
): boolean {
  return (
    entry.verdict === 'PASS' &&
    entry.status === 'rencana' &&
    (!entry.execution || entry.execution.state === 'gagal')
  );
}

/** Pagar akun demo Sprint 4: hanya akun yang broker klasifikasikan demo
 * (isDemo === true) atau sesi TRIAL terverifikasi server. Akun real dan
 * akun yang jenisnya tidak diketahui selalu ditolak. */
export function isDayTradeDemoAccount(args: {
  accountType?: string | null;
  isDemo?: boolean | null;
}): boolean {
  if (args.isDemo === false) return false;
  if (args.isDemo === true) return true;
  return String(args.accountType || '').toUpperCase() === 'TRIAL';
}

/** Pagar akun real: hanya akun Standard real terverifikasi broker
 * (isDemo === false + sesi REAL + bukan Cent). Demo/tak terverifikasi
 * ditolak untuk target real, dan sebaliknya. */
export function isDayTradeRealAccount(args: {
  accountType?: string | null;
  isDemo?: boolean | null;
  isCent?: boolean;
}): boolean {
  return (
    args.isDemo === false &&
    String(args.accountType || '').toUpperCase() === 'REAL' &&
    !args.isCent
  );
}

/** Harga bergerak terlalu jauh dari entry rencana: ambang sama dengan
 * validasi ulang sesudah Analisis Live, maks($1, 0,5x jarak SL). */
export function dayTradePriceMovedTooFar(
  entry: Pick<DayTradeJournalEntry, 'entry' | 'stopLoss' | 'symbol'>,
  currentPrice: number
): boolean {
  if (!(currentPrice > 0)) return true;
  const floor = dayTradeSymbolSpec(entry.symbol).priceMovedFloor;
  const threshold = Math.max(floor, Math.abs(entry.entry - entry.stopLoss) * 0.5);
  return Math.abs(currentPrice - entry.entry) > threshold;
}

/** Yang terhitung ke batas harian + larangan duplikat hanya rencana PASS
 * yang disimpan/diambil (termasuk selesai/tereksekusi kelak). Rencana
 * dilewati/tidak diambil adalah catatan evaluasi: tidak memblokir rencana
 * baru searah dan tidak memakan kuota harian. BLOCK juga tidak terhitung. */
export function countsTowardDayTradeLimits(
  entry: Pick<DayTradeJournalEntry, 'verdict' | 'status'>
): boolean {
  return entry.verdict === 'PASS' && entry.status !== 'lewati';
}

export function dayTradeLimitEntriesToday<
  T extends Pick<DayTradeJournalEntry, 'dayKey' | 'verdict' | 'status'>,
>(entries: T[], dayKey: string): T[] {
  return entries.filter((e) => e.dayKey === dayKey && countsTowardDayTradeLimits(e));
}

export function summarizeDayTradeJournal(
  entries: DayTradeJournalEntry[]
): DayTradeSetupSummary[] {
  return DAYTRADE_SETUPS.map(({ id, label }) => {
    const mine = entries.filter((e) => e.setup === id && e.verdict === 'PASS');
    const finished = mine.filter((e) => e.status === 'selesai' && e.resultR !== null);
    const wins = finished.filter((e) => (e.resultR as number) > 0).length;
    return {
      setup: id,
      label,
      plans: mine.length,
      finished: finished.length,
      wins,
      winratePct: finished.length ? Math.round((wins / finished.length) * 1000) / 10 : null,
      avgR: finished.length
        ? Math.round((finished.reduce((s, e) => s + (e.resultR as number), 0) / finished.length) * 100) / 100
        : null,
    };
  });
}

export function jakartaDayKey(ms: number): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Jakarta',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return `${get('year')}-${get('month')}-${get('day')}`;
}

// ---------------------------------------------------------------------------
// Sesi pasar (zona waktu asli, DST otomatis)
// ---------------------------------------------------------------------------

export const DAYTRADE_SESSION_WINDOWS: Record<
  DayTradeSession,
  { timeZone: string; startMinute: number; endMinute: number; label: string }
> = {
  LONDON: { timeZone: 'Europe/London', startMinute: 8 * 60, endMinute: 17 * 60, label: 'London' },
  NEW_YORK: { timeZone: 'America/New_York', startMinute: 8 * 60, endMinute: 17 * 60, label: 'New York' },
  ALL_DAY: { timeZone: 'UTC', startMinute: 0, endMinute: 24 * 60, label: '24 jam' },
};

const zonedFormatters = new Map<string, Intl.DateTimeFormat>();
export function zonedDayAndMinutes(
  timeZone: string,
  ms: number
): { dateKey: string; minutes: number } {
  let fmt = zonedFormatters.get(timeZone);
  if (!fmt) {
    fmt = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    });
    zonedFormatters.set(timeZone, fmt);
  }
  const parts = fmt.formatToParts(new Date(ms));
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '00';
  return {
    dateKey: `${get('year')}-${get('month')}-${get('day')}`,
    minutes: (Number(get('hour')) % 24) * 60 + Number(get('minute')),
  };
}

export function isDayTradeSessionOpen(session: DayTradeSession, nowMs: number): boolean {
  const w = DAYTRADE_SESSION_WINDOWS[session];
  if (session === 'ALL_DAY') return true;
  const { dateKey, minutes } = zonedDayAndMinutes(w.timeZone, nowMs);
  const [y, m, d] = dateKey.split('-').map(Number);
  const weekday = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  if (weekday === 0 || weekday === 6) return false;
  return minutes >= w.startMinute && minutes < w.endMinute;
}

/** Jam dinding zona sesi pada tanggal tertentu -> epoch ms (DST otomatis). */
function zonedWallToEpochMs(timeZone: string, dateKey: string, minutes: number): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  const targetWallUtc = Date.UTC(y, m - 1, d, 0, minutes);
  let guess = targetWallUtc;
  for (let i = 0; i < 3; i++) {
    const z = zonedDayAndMinutes(timeZone, guess);
    const [zy, zm, zd] = z.dateKey.split('-').map(Number);
    const wallAsUtc = Date.UTC(zy, zm - 1, zd, 0, z.minutes);
    const diff = targetWallUtc - wallAsUtc;
    if (diff === 0) break;
    guess += diff;
  }
  return guess;
}

export interface NextDayTradeSession {
  session: 'LONDON' | 'NEW_YORK';
  label: string;
  openMs: number;
  /** Mis. "15.00 WIB" hari ini, atau "Senin 15.00 WIB" bila hari lain. */
  jakartaLabel: string;
}

/** Sesi London/New York berikutnya yang membuka sesudah nowMs (akhir pekan dilewati). */
export function nextDayTradeSessionOpen(nowMs: number): NextDayTradeSession {
  let best: { session: 'LONDON' | 'NEW_YORK'; label: string; openMs: number } | null = null;
  for (const session of ['LONDON', 'NEW_YORK'] as const) {
    const w = DAYTRADE_SESSION_WINDOWS[session];
    const baseKey = zonedDayAndMinutes(w.timeZone, nowMs).dateKey;
    const [y, m, d] = baseKey.split('-').map(Number);
    for (let offset = 0; offset <= 7; offset++) {
      const date = new Date(Date.UTC(y, m - 1, d + offset));
      const weekday = date.getUTCDay();
      if (weekday === 0 || weekday === 6) continue;
      const dateKey = date.toISOString().slice(0, 10);
      const openMs = zonedWallToEpochMs(w.timeZone, dateKey, w.startMinute);
      if (openMs > nowMs && (!best || openMs < best.openMs)) {
        best = { session, label: w.label, openMs };
        break;
      }
    }
  }
  const chosen = best!;
  const jakarta = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit', hour12: false,
  }).format(new Date(chosen.openMs)).replace(':', '.');
  const sameDay = jakartaDayKey(chosen.openMs) === jakartaDayKey(nowMs);
  const weekday = new Intl.DateTimeFormat('id-ID', {
    timeZone: 'Asia/Jakarta', weekday: 'long',
  }).format(new Date(chosen.openMs));
  return {
    ...chosen,
    jakartaLabel: sameDay ? `${jakarta} WIB` : `${weekday} ${jakarta} WIB`,
  };
}

// ---------------------------------------------------------------------------
// Time Machine (Sprint 2, Advanced & Pro — gating di server)
// ---------------------------------------------------------------------------

export interface DayTradeCandle {
  time: number; // epoch detik, awal candle M5
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
}

export interface TimeMachineResult {
  seed: number;
  replays: number;
  steps: number;
  /** Flat-by sudah lewat di zona sesi: replay dihitung sampai akhir sesi. */
  flatByAdjusted: boolean;
  /** Menit akhir sesi di zona waktunya (mis. 1020 = 17.00). */
  sessionEndMinute: number;
  sessionLabel: string;
  tpFirstPct: number;
  slFirstPct: number;
  neitherPct: number;
  avgR: number;
  medianClose: number;
  /** Persentil harga per langkah untuk fan chart: [p5,p25,p50,p75,p95]. */
  fan: Array<[number, number, number, number, number]>;
  /** Sampel jalur replay sungguhan untuk visual benang (≤250, deterministik). */
  threads: Array<{ outcome: 'tp' | 'sl' | 'neither'; prices: number[] }>;
  history: {
    sessions: number;
    fired: number;
    tp: number;
    sl: number;
    neither: number;
    avgR: number | null;
  };
  verdict: string;
  coverage: {
    candles: number;
    sessionsUsed: number;
    fromMs: number;
    toMs: number;
  };
}

export interface FanChartPoint {
  x: number;
  y: number;
}

export interface FanChartGeometry {
  width: number;
  height: number;
  plot: { left: number; right: number; top: number; bottom: number };
  min: number;
  max: number;
  /** Jumlah kolom tergambar, termasuk jangkar entry di kiri. */
  columns: number;
  bandOuterPoints: FanChartPoint[];
  bandInnerPoints: FanChartPoint[];
  medianPoints: FanChartPoint[];
  bandOuter: string;
  bandInner: string;
  median: string;
  levels: Array<{ key: 'entry' | 'stopLoss' | 'takeProfit'; value: number; y: number }>;
}

/**
 * Geometri fan chart Time Machine (murni, teruji).
 *
 * Bug 30 Des 2026: bila sisa sesi sampai flat-by hanya 1 langkah M5
 * (flat-by sudah lewat di zona sesi), fan hanya berisi 1 kolom persentil.
 * Polygon/polyline satu titik di x=0 tidak menggambar apa pun sehingga
 * area chart tampil sebagai kotak hitam kosong. Perbaikannya di geometri:
 * kolom jangkar entry selalu ditambahkan di kiri, jadi fan 1 langkah pun
 * terbentang selebar plot sebagai pita yang terlihat. Skala selalu
 * mencakup Entry/SL/TP, semua koordinat di dalam viewBox dan tidak NaN.
 * Mengembalikan null bila data fan memang tidak tersedia/tidak valid,
 * supaya UI menampilkan keadaan kosong yang jujur, bukan kotak hitam.
 */
export function buildFanChartGeometry(
  fan: Array<readonly number[]> | null | undefined,
  plan: { entry: number; stopLoss: number; takeProfit: number }
): FanChartGeometry | null {
  if (![plan.entry, plan.stopLoss, plan.takeProfit].every(Number.isFinite)) return null;
  const clean: number[][] = [];
  for (const col of fan || []) {
    if (!col || col.length < 5) continue;
    const vals = col.slice(0, 5);
    if (!vals.every(Number.isFinite)) continue;
    clean.push([...vals].sort((a, b) => a - b));
  }
  if (clean.length === 0) return null;

  const columns: number[][] = [
    [plan.entry, plan.entry, plan.entry, plan.entry, plan.entry],
    ...clean,
  ];
  const all = columns.flat();
  let min = Math.min(...all, plan.stopLoss, plan.takeProfit, plan.entry);
  let max = Math.max(...all, plan.stopLoss, plan.takeProfit, plan.entry);
  const span = Math.max(1, max - min);
  min -= span * 0.08;
  max += span * 0.08;

  const width = 340;
  const height = 160;
  // Lajur kanan khusus label harga Entry/SL/TP supaya tidak menimpa pita.
  const plot = { left: 6, right: 262, top: 10, bottom: 132 };
  const x = (i: number) => plot.left + (i / (columns.length - 1)) * (plot.right - plot.left);
  const y = (v: number) =>
    plot.bottom - ((v - min) / (max - min)) * (plot.bottom - plot.top);
  const pt = (i: number, v: number): FanChartPoint => ({
    x: Math.round(x(i) * 100) / 100,
    y: Math.round(y(v) * 100) / 100,
  });
  const band = (lo: number, hi: number): FanChartPoint[] => [
    ...columns.map((c, i) => pt(i, c[hi])),
    ...columns.map((c, i) => pt(i, c[lo])).reverse(),
  ];
  const bandOuterPoints = band(0, 4);
  const bandInnerPoints = band(1, 3);
  const medianPoints = columns.map((c, i) => pt(i, c[2]));
  const toPoints = (pts: FanChartPoint[]) => pts.map((p) => `${p.x},${p.y}`).join(' ');

  return {
    width,
    height,
    plot,
    min,
    max,
    columns: columns.length,
    bandOuterPoints,
    bandInnerPoints,
    medianPoints,
    bandOuter: toPoints(bandOuterPoints),
    bandInner: toPoints(bandInnerPoints),
    median: toPoints(medianPoints),
    levels: (
      [
        ['takeProfit', plan.takeProfit],
        ['entry', plan.entry],
        ['stopLoss', plan.stopLoss],
      ] as const
    ).map(([key, value]) => ({ key, value, y: Math.round(y(value) * 100) / 100 })),
  };
}


/**
 * Path benang gabungan per warna (satu node SVG per hasil, ringan di HP).
 * Jalur berhenti di titik kena TP/SL; skala mengikuti geometri fan.
 */
export function buildThreadPaths(
  threads: TimeMachineResult['threads'] | null | undefined,
  geo: FanChartGeometry
): { tp: string; sl: string; neither: string } {
  const out = { tp: '', sl: '', neither: '' };
  const x = (i: number) =>
    geo.plot.left + (i / Math.max(1, geo.columns - 1)) * (geo.plot.right - geo.plot.left);
  const y = (v: number) =>
    geo.plot.bottom - ((v - geo.min) / (geo.max - geo.min)) * (geo.plot.bottom - geo.plot.top);
  for (const t of threads || []) {
    if (!t.prices?.length || !t.prices.every(Number.isFinite)) continue;
    const d = t.prices
      .map((v, i) => `${i === 0 ? 'M' : 'L'}${x(i).toFixed(1)},${y(v).toFixed(1)}`)
      .join('');
    out[t.outcome] += d;
  }
  return out;
}

/** RNG deterministik: seed sama + data sama = hasil sama persis. */
export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

interface SessionDay {
  dateKey: string;
  /** Candle per indeks langkah sesi (0 = candle pertama jam buka). */
  bars: Array<DayTradeCandle | null>;
}

function groupSessionDays(
  candles: DayTradeCandle[],
  session: DayTradeSession,
  nowMs: number
): { days: SessionDay[]; stepsPerSession: number } {
  const w = DAYTRADE_SESSION_WINDOWS[session];
  const stepsPerSession = Math.floor((w.endMinute - w.startMinute) / 5);
  const byDay = new Map<string, Array<DayTradeCandle | null>>();
  const todayKey = zonedDayAndMinutes(w.timeZone, nowMs).dateKey;
  for (const c of candles) {
    // Candle berjalan tidak dipakai: hanya candle yang sudah tutup.
    if ((c.time + 300) * 1000 > nowMs) continue;
    const { dateKey, minutes } = zonedDayAndMinutes(w.timeZone, c.time * 1000);
    if (dateKey >= todayKey) continue; // sesi hari ini belum lengkap
    if (minutes < w.startMinute || minutes >= w.endMinute) continue;
    const idx = Math.floor((minutes - w.startMinute) / 5);
    let bars = byDay.get(dateKey);
    if (!bars) {
      bars = new Array(stepsPerSession).fill(null);
      byDay.set(dateKey, bars);
    }
    bars[idx] = c;
  }
  const days: SessionDay[] = [];
  for (const [dateKey, bars] of Array.from(byDay.entries()).sort()) {
    const filled = bars.filter(Boolean).length;
    // Hari tidak lengkap dibuang (libur/gap data): minimal 80% candle sesi ada.
    if (filled >= stepsPerSession * 0.8) days.push({ dateKey, bars });
  }
  return { days, stepsPerSession };
}

/**
 * Batas replay Time Machine. Bila flat-by sudah lewat relatif terhadap
 * waktu analisis di dalam sesi berjalan (kasus video pengguna 30 Des 2026:
 * sesi New York 02.20 WIB, flat-by 22.30 WIB sudah lewat di zona sesi),
 * batasnya akhir sesi itu — replay sisa sesi penuh, bukan menyusut
 * 1 langkah. Flat-by masa depan: perilaku lama tidak berubah.
 */
export function resolveTimeMachineWindow(
  plan: DayTradePlanInput,
  nowMs: number
): { startStep: number; endStep: number; steps: number; flatByAdjusted: boolean; insideSession: boolean } {
  const w = DAYTRADE_SESSION_WINDOWS[plan.session];
  const stepsPerSession = Math.floor((w.endMinute - w.startMinute) / 5);
  const entryMinute = zonedDayAndMinutes(w.timeZone, nowMs).minutes;
  if (plan.session === 'ALL_DAY') {
    // BTCUSD 24/7: replay sampai flat-by pilihan pengguna (boleh lewat
    // tengah malam UTC, indeks pool membungkus di runTimeMachine).
    const startStep = Math.floor(entryMinute / 5);
    const steps = Math.min(stepsPerSession, Math.max(1, Math.ceil((plan.flatByMs - nowMs) / 300_000)));
    return { startStep, endStep: startStep + steps, steps, flatByAdjusted: false, insideSession: true };
  }
  const flatMinute = zonedDayAndMinutes(w.timeZone, plan.flatByMs).minutes;
  const insideSession = entryMinute >= w.startMinute && entryMinute < w.endMinute;
  const startStep = insideSession ? Math.floor((entryMinute - w.startMinute) / 5) : 0;
  let endStep = stepsPerSession;
  let flatByAdjusted = false;
  if (insideSession) {
    if (flatMinute > entryMinute && flatMinute > w.startMinute && flatMinute <= w.endMinute) {
      endStep = Math.floor((flatMinute - w.startMinute) / 5);
    } else if (flatMinute <= entryMinute || plan.flatByMs <= nowMs) {
      // Flat-by sudah lewat: pakai akhir sesi, jangan menyusut 1 langkah.
      endStep = stepsPerSession;
      flatByAdjusted = true;
    }
  }
  endStep = Math.min(stepsPerSession, Math.max(startStep + 1, endStep));
  return { startStep, endStep, steps: endStep - startStep, flatByAdjusted, insideSession };
}

export function runTimeMachine(args: {
  candles: DayTradeCandle[];
  plan: DayTradePlanInput;
  seed?: number;
  replays?: number;
  /** Spread dalam dolar harga; dipotong dari hasil. */
  spreadUsd?: number;
  nowMs: number;
}): TimeMachineResult | { error: string } {
  const { plan } = args;
  const seed = args.seed ?? 19;
  const replays = Math.min(20000, Math.max(100, args.replays ?? 10000));
  const spread = Math.max(0, args.spreadUsd ?? 0.3);
  const riskDist = Math.abs(plan.entry - plan.stopLoss);
  if (!(riskDist > 0)) return { error: 'Jarak SL tidak valid.' };

  const w = DAYTRADE_SESSION_WINDOWS[plan.session];
  const { days, stepsPerSession } = groupSessionDays(args.candles, plan.session, args.nowMs);
  if (days.length < 10) {
    return {
      error: `Data candle broker Exness sesi ${w.label} baru ${days.length} sesi lengkap (butuh minimal 10). Time Machine belum bisa jujur dengan data sesedikit itu.`,
    };
  }

  // Di luar jam sesi: replay satu sesi penuh berikutnya dari jam buka.
  // Flat-by sudah lewat di dalam sesi: batasnya akhir sesi (jujur di UI).
  const { startStep, endStep, steps, flatByAdjusted } = resolveTimeMachineWindow(plan, args.nowMs);

  // Pool rasio candle per indeks langkah: high/low/close relatif close sebelumnya
  // di hari yang sama, supaya bisa diskalakan ke harga entry rencana.
  const pool: Array<Array<{ hi: number; lo: number; cl: number }>> = Array.from(
    { length: stepsPerSession },
    () => []
  );
  for (const day of days) {
    let prevClose: number | null = null;
    for (let i = 0; i < stepsPerSession; i++) {
      const bar = day.bars[i];
      if (!bar) continue;
      if (prevClose && prevClose > 0) {
        pool[i].push({ hi: bar.high / prevClose, lo: bar.low / prevClose, cl: bar.close / prevClose });
      }
      prevClose = bar.close;
    }
  }

  // Kandidat sampling per langkah dihitung sekali, bukan per replay.
  const candidatesByStep: Array<Array<{ hi: number; lo: number; cl: number }>> = [];
  for (let s = 0; s < steps; s++) {
    const idx = startStep + s;
    const candidates: Array<{ hi: number; lo: number; cl: number }> = [];
    for (let k = idx - 2; k <= idx + 2; k++) {
      const wrapped = ((k % stepsPerSession) + stepsPerSession) % stepsPerSession;
      // Sesi London/NY tidak membungkus: di luar jendela sesi dilewati.
      if (plan.session !== 'ALL_DAY' && (k < 0 || k > stepsPerSession - 1)) continue;
      for (const item of pool[wrapped]) candidates.push(item);
    }
    candidatesByStep.push(candidates);
  }

  const rand = mulberry32(seed);
  const dir = plan.side === 'BUY' ? 1 : -1;
  const tpLevel = plan.takeProfit + dir * spread;
  let tpFirst = 0;
  let slFirst = 0;
  let neither = 0;
  let sumR = 0;
  const closes: number[] = [];
  const threads: TimeMachineResult['threads'] = [];
  const threadStride = Math.max(1, Math.floor(replays / 250));
  const fanPrices: number[][] = Array.from({ length: steps }, () => []);

  for (let r = 0; r < replays; r++) {
    let price = plan.entry;
    let outcome: 'tp' | 'sl' | null = null;
    const sampled = r % threadStride === 0 && threads.length < 250;
    const threadPrices: number[] = sampled ? [roundPrice(plan.entry, plan.symbol)] : [];
    let threadDone = false;
    for (let s = 0; s < steps; s++) {
      // Sampling jam sesi yang sama ±10 menit (2 candle).
      const candidates = candidatesByStep[s];
      if (candidates.length === 0) break;
      const pick = candidates[Math.floor(rand() * candidates.length)];
      const hi = price * pick.hi;
      const lo = price * pick.lo;
      if (!outcome) {
        // Satu candle menyentuh TP dan SL = SL duluan (konservatif).
        const hitSl = plan.side === 'BUY' ? lo <= plan.stopLoss : hi >= plan.stopLoss;
        const hitTp = plan.side === 'BUY' ? hi >= tpLevel : lo <= tpLevel;
        if (hitSl) outcome = 'sl';
        else if (hitTp) outcome = 'tp';
      }
      price = price * pick.cl;
      fanPrices[s].push(price);
      if (sampled && !threadDone) {
        // Benang berhenti di titik kena TP/SL; replay tetap lanjut untuk
        // fan/odds supaya angka tidak berubah oleh pengambilan sampel.
        const stop = outcome === 'tp' ? plan.takeProfit : outcome === 'sl' ? plan.stopLoss : price;
        threadPrices.push(roundPrice(stop, plan.symbol));
        if (outcome) threadDone = true;
      }
    }
    if (sampled) threads.push({ outcome: outcome ?? 'neither', prices: threadPrices });
    closes.push(price);
    if (outcome === 'tp') {
      tpFirst += 1;
      sumR += (Math.abs(plan.takeProfit - plan.entry) - spread) / riskDist;
    } else if (outcome === 'sl') {
      slFirst += 1;
      sumR += -1 - spread / riskDist;
    } else {
      neither += 1;
      sumR += (dir * (price - plan.entry) - spread) / riskDist;
    }
  }

  const pct = (n: number) => Math.round((n / replays) * 1000) / 10;
  const sortedCloses = [...closes].sort((a, b) => a - b);
  const fan = fanPrices.map((arr) => {
    const sorted = [...arr].sort((a, b) => a - b);
    const at = (q: number) =>
      roundPrice(sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))], plan.symbol);
    return [at(0.05), at(0.25), at(0.5), at(0.75), at(0.95)] as [number, number, number, number, number];
  });

  const history = historicalSetupOutcome(days, plan, startStep, Math.min(endStep, stepsPerSession), spread);
  const rr = dayTradeRewardRisk(plan);
  const decided = tpFirst + slFirst;
  const tpShareDecided = decided > 0 ? tpFirst / decided : 0;
  const breakeven = 1 / (1 + rr);
  const gap = tpShareDecided - breakeven;
  const verdict =
    decided === 0
      ? 'Tidak ada replay yang menyentuh TP/SL sebelum flat-by — rencana ini terlalu jauh dari gerak sesi biasanya.'
      : Math.abs(gap) < 0.05
        ? 'Mendekati lempar koin — bukan keunggulan yang jelas.'
        : gap > 0
          ? gap >= 0.15
            ? 'Condong kuat ke target dalam simulasi ini, bukan kepastian.'
            : 'Condong ke target dalam simulasi ini, bukan kepastian.'
          : gap <= -0.15
            ? 'Condong kuat ke stop loss dalam simulasi ini. Rencana ini layak dilewati.'
            : 'Condong ke stop loss dalam simulasi ini. Hati-hati.';

  const used = args.candles.filter((c) => (c.time + 300) * 1000 <= args.nowMs);
  return {
    seed,
    replays,
    steps,
    flatByAdjusted,
    sessionEndMinute: w.endMinute,
    sessionLabel: w.label,
    tpFirstPct: pct(tpFirst),
    slFirstPct: pct(slFirst),
    neitherPct: pct(neither),
    avgR: Math.round((sumR / replays) * 100) / 100,
    medianClose: roundPrice(sortedCloses[Math.floor(sortedCloses.length / 2)], plan.symbol),
    fan,
    threads,
    history,
    verdict,
    coverage: {
      candles: used.length,
      sessionsUsed: days.length,
      fromMs: used.length ? used[0].time * 1000 : 0,
      toMs: used.length ? used[used.length - 1].time * 1000 : 0,
    },
  };
}

/**
 * Historis asli: aturan setup yang sama dijalankan di tiap sesi sebelumnya,
 * dengan jarak SL/TP relatif rencana ini. Bukan simulasi.
 */
function historicalSetupOutcome(
  days: SessionDay[],
  plan: DayTradePlanInput,
  startStep: number,
  endStep: number,
  spread: number
): TimeMachineResult['history'] {
  const riskDist = Math.abs(plan.entry - plan.stopLoss);
  const rewardDist = Math.abs(plan.takeProfit - plan.entry);
  const dir = plan.side === 'BUY' ? 1 : -1;
  let fired = 0;
  let tp = 0;
  let sl = 0;
  let neither = 0;
  let sumR = 0;

  for (const day of days) {
    const bars = day.bars;
    let triggerIdx = -1;
    let triggerEntry = 0;

    if (plan.setup === 'session_breakout' || plan.setup === 'breakout_retest') {
      const rangeBars = bars.slice(0, 6).filter(Boolean) as DayTradeCandle[];
      if (rangeBars.length < 6) continue;
      const rangeHi = Math.max(...rangeBars.map((b) => b.high));
      const rangeLo = Math.min(...rangeBars.map((b) => b.low));
      let brokeIdx = -1;
      for (let i = 6; i < endStep; i++) {
        const bar = bars[i];
        if (!bar) continue;
        const broke = plan.side === 'BUY' ? bar.close > rangeHi : bar.close < rangeLo;
        if (broke) {
          brokeIdx = i;
          break;
        }
      }
      if (brokeIdx < 0) continue;
      if (plan.setup === 'session_breakout') {
        triggerIdx = brokeIdx + 1;
      } else {
        // Retest: harga kembali menyentuh tepi range lalu bertahan searah.
        for (let i = brokeIdx + 1; i < Math.min(endStep, brokeIdx + 13); i++) {
          const bar = bars[i];
          if (!bar) continue;
          const touched = plan.side === 'BUY' ? bar.low <= rangeHi : bar.high >= rangeLo;
          const held = plan.side === 'BUY' ? bar.close > rangeHi : bar.close < rangeLo;
          if (touched && held) {
            triggerIdx = i + 1;
            break;
          }
          if (!held) break;
        }
        if (triggerIdx < 0) continue;
      }
    } else {
      // EMA pullback: tren EMA20 di atas/bawah EMA50, harga menyentuh EMA20
      // lalu close kembali searah tren.
      const closes: number[] = [];
      const idxs: number[] = [];
      bars.forEach((b, i) => {
        if (b) {
          closes.push(b.close);
          idxs.push(i);
        }
      });
      const ema = (period: number) => {
        const k = 2 / (period + 1);
        const out: number[] = [];
        let prev = closes[0] || 0;
        closes.forEach((c, i) => {
          prev = i === 0 ? c : c * k + prev * (1 - k);
          out.push(prev);
        });
        return out;
      };
      const ema20 = ema(20);
      const ema50 = ema(50);
      for (let j = 50; j < closes.length; j++) {
        const i = idxs[j];
        if (i >= endStep) break;
        const bar = bars[i];
        if (!bar) continue;
        const upTrend = ema20[j] > ema50[j];
        if (plan.side === 'BUY' && upTrend && bar.low <= ema20[j] && bar.close > ema20[j]) {
          triggerIdx = i + 1;
          break;
        }
        if (plan.side === 'SELL' && !upTrend && bar.high >= ema20[j] && bar.close < ema20[j]) {
          triggerIdx = i + 1;
          break;
        }
      }
      if (triggerIdx < 0) continue;
    }

    if (triggerIdx >= endStep) continue;
    const entryBar = bars[triggerIdx];
    if (!entryBar) continue;
    triggerEntry = entryBar.open;
    fired += 1;
    const slLevel = triggerEntry - dir * riskDist;
    const tpLevel = triggerEntry + dir * (rewardDist + spread);
    let outcome: 'tp' | 'sl' | null = null;
    let lastClose = triggerEntry;
    for (let i = triggerIdx; i < endStep; i++) {
      const bar = bars[i];
      if (!bar) continue;
      lastClose = bar.close;
      const hitSl = plan.side === 'BUY' ? bar.low <= slLevel : bar.high >= slLevel;
      const hitTp = plan.side === 'BUY' ? bar.high >= tpLevel : bar.low <= tpLevel;
      if (hitSl) {
        outcome = 'sl';
        break;
      }
      if (hitTp) {
        outcome = 'tp';
        break;
      }
    }
    if (outcome === 'tp') {
      tp += 1;
      sumR += (rewardDist - spread) / riskDist;
    } else if (outcome === 'sl') {
      sl += 1;
      sumR += -1 - spread / riskDist;
    } else {
      neither += 1;
      sumR += (dir * (lastClose - triggerEntry) - spread) / riskDist;
    }
    void startStep;
  }

  return {
    sessions: days.length,
    fired,
    tp,
    sl,
    neither,
    avgR: fired ? Math.round((sumR / fired) * 100) / 100 : null,
  };
}

/** Sidik rencana untuk cache Time Machine: rencana berubah = sidik berubah. */
export function dayTradePlanFingerprint(
  plan: DayTradePlanInput,
  seed: number,
  nowMs?: number
): string {
  const base = [
    plan.symbol || 'XAUUSD',
    plan.side,
    plan.setup,
    plan.session,
    plan.entry.toFixed(dayTradeSymbolSpec(plan.symbol).decimals),
    plan.stopLoss.toFixed(dayTradeSymbolSpec(plan.symbol).decimals),
    plan.takeProfit.toFixed(dayTradeSymbolSpec(plan.symbol).decimals),
    Math.floor(plan.flatByMs / 300_000),
    seed,
    'threads1',
  ];
  if (nowMs !== undefined) {
    // Batas replay efektif ikut sidik: hasil lama 1 langkah (flat-by lewat)
    // tidak terpakai lagi sesudah aturan akhir sesi.
    const win = resolveTimeMachineWindow(plan, nowMs);
    base.push(`win${win.startStep}-${win.endStep}${win.flatByAdjusted ? '-adj' : ''}`);
  }
  return base.join('|');
}

/**
 * Time Machine otomatis hanya jalan bila saklar menyala, analisis
 * menghasilkan rencana, dan risk gate PASS. Tanpa setup / BLOCK /
 * saklar mati = tidak memicu apa pun.
 */
export function shouldAutoRunTimeMachine(args: {
  tmAuto: boolean;
  hasPlan: boolean;
  verdict: 'PASS' | 'BLOCK' | null;
}): boolean {
  return args.tmAuto && args.hasPlan && args.verdict === 'PASS';
}
