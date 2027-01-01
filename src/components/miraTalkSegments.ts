// Urutan bicara Mira dashboard orbit (31 Des 2026): template gerak +
// benang ke EA. Modul murni (tanpa React/DOM) supaya bisa dites:
// dashboard menyiapkan data asli (status EA, posisi, hasil Scan Pasar),
// modul ini menyusun segmen bicara satu per satu. Tiap segmen yang
// menyebut EA membawa eaId supaya benang SVG + kartu EA itu menyala
// persis saat namanya disebut. Angka selalu dari data yang diteruskan
// pemanggil — modul ini tidak mengarang angka dan tidak mengeksekusi
// order apa pun.

export type MiraGesture =
  | 'idle'
  | 'point-left'
  | 'point-right'
  | 'open-hands'
  | 'nod'
  | 'smile';

export interface MiraTalkSegment {
  text: string;
  gesture: MiraGesture;
  /** EA yang sedang ditunjuk/disebut pada segmen ini, bila ada. */
  eaId?: string;
  kind: 'intro' | 'open' | 'active' | 'off' | 'scan' | 'closing';
}

export type OrbitEaStatus = 'open' | 'active' | 'off' | 'deadline-passed';

export interface OrbitEaTalkInput {
  id: string;
  /** Nama lengkap preset, mis. "Mira EMA Pullback". */
  name: string;
  categoryLabel: string;
  status: OrbitEaStatus;
  /** Posisi terbuka EA ini (asli); kosong bila tidak ada. */
  positions: {
    side: string;
    symbol: string;
    lot: number;
    entryPrice: number;
    floatingText: string;
  }[];
  /** Label sisa deadline bot EA ini, mis. "2 j 05 mnt lagi"; null bila tanpa deadline. */
  deadlineRemainingLabel?: string | null;
  /** Arah tunjuk mengikuti posisi kartu di orbit saat urutan dimulai. */
  pointSide: 'left' | 'right';
}

export interface OrbitTalkInput {
  language: 'id' | 'en';
  balanceText: string;
  equityText: string;
  profitTodayText: string;
  isReal: boolean;
  eas: OrbitEaTalkInput[];
  unmappedPositionCount: number;
}

/** Perkiraan durasi segmen bila TTS perangkat tidak memberi event selesai. */
export function estimateSegmentMs(text: string): number {
  const chars = text.trim().length;
  // TTS id-ID rate ~1,02 membaca kira-kira 13 karakter/detik; beri
  // jeda napas antar segmen. Dibatasi supaya segmen panjang (indikator)
  // tidak menggantung terlalu lama bila suara gagal jalan.
  return Math.min(25_000, Math.max(2_600, (chars / 13) * 1000 + 900));
}

const point = (ea: OrbitEaTalkInput): MiraGesture =>
  ea.pointSide === 'left' ? 'point-left' : 'point-right';

/**
 * Urutan "Mira bicara" dashboard orbit — RINGKAS (1 Jan 2027,
 * permintaan pengguna: "terlalu panjang, intinya saja").
 * Akun satu kalimat; EA berposisi disebut singkat satu per satu
 * (penting + benang emas menyala per EA); EA aktif dan off diringkas
 * jumlah + nama dalam satu segmen (benang cyan tetap tergambar,
 * EA aktif pertama disorot); penutup satu kalimat pendek.
 */
export function buildOrbitTalkSegments(input: OrbitTalkInput): MiraTalkSegment[] {
  const id = input.language === 'id';
  const open = input.eas.filter((e) => e.status === 'open');
  const active = input.eas.filter((e) => e.status === 'active');
  const off = input.eas.filter((e) => e.status === 'off');
  const passed = input.eas.filter((e) => e.status === 'deadline-passed');
  const shortName = (name: string) => name.replace(/^Mira\s+/, '');

  const segments: MiraTalkSegment[] = [
    {
      kind: 'intro',
      gesture: 'open-hands',
      text: id
        ? `${input.isReal ? 'Akun real' : 'Akun demo'}: saldo ${input.balanceText}, ekuitas ${input.equityText}, profit hari ini ${input.profitTodayText}.`
        : `${input.isReal ? 'Real account' : 'Demo account'}: balance ${input.balanceText}, equity ${input.equityText}, profit today ${input.profitTodayText}.`,
    },
  ];

  for (const ea of open) {
    const detail = ea.positions
      .map((pos) => `${pos.side} ${pos.symbol} ${pos.lot}, floating ${pos.floatingText}`)
      .join('; ');
    segments.push({
      kind: 'open',
      gesture: point(ea),
      eaId: ea.id,
      text: `${shortName(ea.name)}: ${detail}.`,
    });
  }
  if (input.unmappedPositionCount > 0) {
    segments.push({
      kind: 'open',
      gesture: 'nod',
      text: id
        ? `${input.unmappedPositionCount} posisi lain tidak terpetakan ke EA, rinciannya di bawah orbit.`
        : `${input.unmappedPositionCount} other position(s) not mapped to an EA; details below the orbit.`,
    });
  }

  const activeNames = active.map((e) => shortName(e.name)).join(', ');
  const offCount = off.length + passed.length;
  const passedNames = passed.map((e) => shortName(e.name)).join(', ');
  segments.push({
    kind: active.length > 0 ? 'active' : 'off',
    gesture: active.length > 0 ? point(active[0]) : 'nod',
    eaId: active[0]?.id,
    text: id
      ? `${open.length === 0 ? 'Belum ada posisi terbuka. ' : ''}${active.length > 0 ? `${active.length} EA aktif menunggu: ${activeNames}. ` : 'Tidak ada EA aktif. '}${offCount} EA off${passed.length > 0 ? ` (${passedNames} lewat deadline)` : ''}.`
      : `${open.length === 0 ? 'No open positions. ' : ''}${active.length > 0 ? `${active.length} EA(s) active and waiting: ${activeNames}. ` : 'No active EA. '}${offCount} EA(s) off${passed.length > 0 ? ` (${passedNames} past deadline)` : ''}.`,
  });

  segments.push({
    kind: 'closing',
    gesture: 'smile',
    text: id
      ? 'Scan pasar dulu sebelum trading ya, bukan janji profit.'
      : 'Scan the market before trading; not a profit promise.',
  });
  return segments;
}

// ---------------------------------------------------------------------------
// Penjelasan hasil Scan Pasar oleh Mira di dashboard orbit.
// ---------------------------------------------------------------------------

export interface ScanExplainInput {
  symbol: string;
  regimeLabel: string;
  direction: string;
  confidenceScore: number;
  confidenceLabel: string;
  summary: string;
  confluenceNote: string;
  session: { label: string; isOpen: boolean; note: string };
  volatilityWarning: string | null;
  timeframes: {
    timeframe: string;
    role: string;
    regimeLabel: string;
    confidenceScore: number;
    confidenceLabel: string;
    indicators: { key: string; label: string; value: string; reading: string }[];
  }[];
  suitableCategories: { category: string; eaNames: string[]; reason: string }[];
  avoidCategories: { category: string; reason: string }[];
  price: number;
  deadlineRecommendation?: { activeUntilMs: number; reason: string; categories: string[] };
  scannedAtMs: number;
  validUntilMs: number;
  dataNote?: string;
  marketClosed?: boolean;
  dataStale?: boolean;
}

export interface ScanTalkInput {
  language: 'id' | 'en';
  scan: ScanExplainInput;
  /** Preset orbit untuk memetakan nama EA hasil scan ke kartu orbit. */
  presets: { id: string; name: string; pointSide: 'left' | 'right' }[];
  /** Label jam WIB dari epoch ms, mis. "31 Des 23.45 WIB". */
  formatWib: (ms: number) => string;
}

const normalizeEaName = (name: string) =>
  name.trim().toLowerCase().replace(/^mira\s+/, '').replace(/\s+/g, ' ');

/** Petakan nama EA dari hasil scan server ke preset orbit; null bila tak dikenal. */
export function findPresetByEaName<T extends { id: string; name: string }>(
  presets: readonly T[],
  eaName: string,
): T | null {
  const target = normalizeEaName(eaName);
  return presets.find((p) => normalizeEaName(p.name) === target) || null;
}

/**
 * Penjelasan Scan Pasar — RINGKAS (1 Jan 2027): dua kalimat saja.
 * Kalimat 1: rezim + kategori cocok (nama EA disebut, benang EA
 * cocok pertama menyala) + peringatan penting bila ada.
 * Kalimat 2: kategori dihindari + batas aktif rekomendasi + berlaku.
 * Rincian indikator/sesi tetap tampil di panel Scan Pasar, tidak
 * dibacakan. Skor keyakinan = kesepakatan indikator, bukan peluang
 * profit; hasil scan bukan sinyal dan bukan janji profit.
 */
export function buildScanTalkSegments(input: ScanTalkInput): MiraTalkSegment[] {
  const id = input.language === 'id';
  const { scan } = input;
  const shortName = (name: string) => name.replace(/^Mira\s+/, '');

  const suitable = scan.suitableCategories
    .map((cat) =>
      cat.eaNames.length > 0
        ? `${cat.category} (${cat.eaNames.map(shortName).join(', ')})`
        : cat.category,
    )
    .join('; ');
  const firstSuitableEa = scan.suitableCategories
    .flatMap((cat) => cat.eaNames)
    .map((name) => findPresetByEaName(input.presets, name))
    .find((preset) => preset !== null) || null;
  const warning = scan.volatilityWarning
    ? id
      ? ` Hati-hati: ${scan.volatilityWarning}`
      : ` Caution: ${scan.volatilityWarning}`
    : scan.marketClosed || scan.dataStale
      ? id
        ? ' Catatan: data pasar tertutup/tertinggal, cek panel scan.'
        : ' Note: market data closed/stale; check the scan panel.'
      : '';

  const avoid = scan.avoidCategories.map((cat) => cat.category).join(', ');
  const rec = scan.deadlineRecommendation;

  return [
    {
      kind: 'scan',
      gesture: firstSuitableEa
        ? firstSuitableEa.pointSide === 'left'
          ? 'point-left'
          : 'point-right'
        : 'open-hands',
      eaId: firstSuitableEa?.id,
      text: id
        ? `${scan.symbol} ${scan.regimeLabel}, arah ${scan.direction}, keyakinan ${scan.confidenceLabel} ${scan.confidenceScore}/100 (kesepakatan indikator, bukan peluang profit). ${suitable ? `Kategori cocok: ${suitable}.` : 'Tidak ada kategori EA yang cocok, lebih aman menunggu.'}${warning}`
        : `${scan.symbol} ${scan.regimeLabel}, direction ${scan.direction}, confidence ${scan.confidenceLabel} ${scan.confidenceScore}/100 (indicator agreement, not a profit chance). ${suitable ? `Suitable: ${suitable}.` : 'No suitable EA category; waiting is safer.'}${warning}`,
    },
    {
      kind: 'closing',
      gesture: 'smile',
      text: id
        ? `${avoid ? `Hindari ${avoid}. ` : ''}${rec ? `Batas aktif rekomendasi sampai ${input.formatWib(rec.activeUntilMs)}. ` : ''}Berlaku sampai ${input.formatWib(scan.validUntilMs)}, uji demo dulu; bukan sinyal, bukan janji profit.`
        : `${avoid ? `Avoid ${avoid}. ` : ''}${rec ? `Recommended active-until ${input.formatWib(rec.activeUntilMs)}. ` : ''}Valid until ${input.formatWib(scan.validUntilMs)}; test on demo first, not a signal or profit promise.`,
    },
  ];
}
