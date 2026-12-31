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
 * Urutan "Mira bicara" dashboard orbit: pembuka buka tangan, lalu
 * menunjukkan EA berposisi terbuka (emas), EA aktif menunggu (cyan),
 * EA off/lewat deadline (redup, tanpa benang), dan penutup senyum.
 * Setiap EA disebut dalam segmennya sendiri supaya benangnya menyala
 * tepat saat namanya diucapkan.
 */
export function buildOrbitTalkSegments(input: OrbitTalkInput): MiraTalkSegment[] {
  const id = input.language === 'id';
  const open = input.eas.filter((e) => e.status === 'open');
  const active = input.eas.filter((e) => e.status === 'active');
  const off = input.eas.filter((e) => e.status === 'off' || e.status === 'deadline-passed');
  const totalPositions = open.reduce((s, e) => s + e.positions.length, 0);

  const segments: MiraTalkSegment[] = [
    {
      kind: 'intro',
      gesture: 'open-hands',
      text: id
        ? `Halo, saya Mira. Ini dashboard orbit ${input.isReal ? 'akun real, uang asli' : 'akun demo'}. Saldo ${input.balanceText}, ekuitas ${input.equityText}, profit hari ini ${input.profitTodayText}. Saya tunjukkan satu per satu ya: ${open.length} EA berposisi terbuka, ${active.length} EA aktif menunggu, dan ${off.length} EA off.`
        : `Hello, I am Mira. This is the ${input.isReal ? 'real account, real money' : 'demo account'} orbit dashboard. Balance ${input.balanceText}, equity ${input.equityText}, profit today ${input.profitTodayText}. Let me show you one by one: ${open.length} EAs with open positions, ${active.length} active and waiting, and ${off.length} off.`,
    },
  ];

  if (open.length === 0) {
    segments.push({
      kind: 'open',
      gesture: 'nod',
      text: id
        ? 'Belum ada posisi terbuka dari EA mana pun, jadi belum ada benang emas yang menyala.'
        : 'No EA has an open position yet, so no gold thread is lit.',
    });
  }
  for (const ea of open) {
    const detail = ea.positions
      .map(
        (p) =>
          `${p.side} ${p.symbol} lot ${p.lot} di harga ${p.entryPrice}, floating ${p.floatingText}`,
      )
      .join('; ');
    segments.push({
      kind: 'open',
      gesture: point(ea),
      eaId: ea.id,
      text: id
        ? `Benang emas ini ${ea.name}, kategori ${ea.categoryLabel}. Ada ${ea.positions.length} posisi terbuka: ${detail}.${ea.status === 'open' && ea.deadlineRemainingLabel ? ` Sisa aktifnya ${ea.deadlineRemainingLabel}.` : ''}`
        : `This gold thread is ${ea.name}, ${ea.categoryLabel} category. It has ${ea.positions.length} open position${ea.positions.length > 1 ? 's' : ''}: ${detail}.`,
    });
  }
  if (input.unmappedPositionCount > 0) {
    segments.push({
      kind: 'open',
      gesture: 'nod',
      text: id
        ? `Ada juga ${input.unmappedPositionCount} posisi terbuka yang tidak terpetakan ke EA orbit; rinciannya tampil apa adanya di bawah orbit.`
        : `There are also ${input.unmappedPositionCount} open positions not mapped to an orbit EA; their details are shown below the orbit.`,
    });
  }

  for (const ea of active) {
    segments.push({
      kind: 'active',
      gesture: point(ea),
      eaId: ea.id,
      text: id
        ? `Benang cyan ini ${ea.name}, kategori ${ea.categoryLabel}. EA-nya aktif dan sedang menunggu sinyal, belum ada posisi terbuka.${ea.deadlineRemainingLabel ? ` Batas aktifnya ${ea.deadlineRemainingLabel}.` : ''}`
        : `This cyan thread is ${ea.name}, ${ea.categoryLabel} category. The EA is active and waiting for a signal, with no open position yet.`,
    });
  }

  for (const ea of off) {
    segments.push({
      kind: 'off',
      gesture: point(ea),
      eaId: ea.id,
      text:
        ea.status === 'deadline-passed'
          ? id
            ? `Kartu redup ini ${ea.name}, kategori ${ea.categoryLabel}. Batas aktifnya sudah lewat, jadi tidak entry baru dan tidak ada benang. Posisi terbuka tidak ditutup paksa kecuali pilihan tutup saat deadline aktif.`
            : `This dim card is ${ea.name}, ${ea.categoryLabel} category. Its active-until deadline has passed, so it takes no new entries and has no thread.`
          : id
            ? `Kartu redup ini ${ea.name}, kategori ${ea.categoryLabel}. EA ini off, belum dijalankan, jadi tidak ada benang ke Mira.`
            : `This dim card is ${ea.name}, ${ea.categoryLabel} category. This EA is off, not running yet, so there is no thread to Mira.`,
    });
  }

  segments.push({
    kind: 'closing',
    gesture: 'smile',
    text: id
      ? `Selesai. Total ${totalPositions} posisi terbuka dari ${open.length} EA. Scan pasar dulu sebelum mulai trading ya, dan ingat ini edukasi, bukan janji profit.`
      : `Done. ${totalPositions} open positions from ${open.length} EAs in total. Scan the market before trading, and remember this is education, not a profit promise.`,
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
 * Urutan penjelasan Scan Pasar: rezim, ringkasan server apa adanya,
 * sesi/volatilitas, indikator tiap timeframe dengan nilai aslinya,
 * kategori cocok (tiap EA disebut sendiri supaya benangnya menyala),
 * kategori dihindari, rekomendasi deadline, lalu penutup.
 */
export function buildScanTalkSegments(input: ScanTalkInput): MiraTalkSegment[] {
  const id = input.language === 'id';
  const { scan } = input;
  const segments: MiraTalkSegment[] = [
    {
      kind: 'scan',
      gesture: 'open-hands',
      text: id
        ? `Hasil Scan Pasar ${scan.symbol}: rezimnya ${scan.regimeLabel}, arah ${scan.direction}, harga ${scan.price}. Keyakinan ${scan.confidenceLabel}, skor ${scan.confidenceScore} dari 100. Skor ini kesepakatan indikator, bukan peluang profit. Discan ${input.formatWib(scan.scannedAtMs)}, berlaku sampai ${input.formatWib(scan.validUntilMs)}.`
        : `Market Scan result for ${scan.symbol}: regime ${scan.regimeLabel}, direction ${scan.direction}, price ${scan.price}. Confidence ${scan.confidenceLabel}, score ${scan.confidenceScore} of 100. That score is indicator agreement, not a profit chance. Scanned ${input.formatWib(scan.scannedAtMs)}, valid until ${input.formatWib(scan.validUntilMs)}.`,
    },
  ];

  if (scan.dataNote) {
    segments.push({
      kind: 'scan',
      gesture: 'nod',
      text: id
        ? `Catatan data: ${scan.dataNote}`
        : `Data note: ${scan.dataNote}`,
    });
  }
  if (scan.summary) {
    segments.push({ kind: 'scan', gesture: 'nod', text: scan.summary });
  }
  if (scan.confluenceNote) {
    segments.push({ kind: 'scan', gesture: 'open-hands', text: scan.confluenceNote });
  }
  segments.push({
    kind: 'scan',
    gesture: 'nod',
    text: id
      ? `Sesi sekarang: ${scan.session.label}. ${scan.session.note}`
      : `Current session: ${scan.session.label}. ${scan.session.note}`,
  });
  if (scan.volatilityWarning) {
    segments.push({
      kind: 'scan',
      gesture: 'nod',
      text: id ? `Peringatan volatilitas: ${scan.volatilityWarning}` : `Volatility warning: ${scan.volatilityWarning}`,
    });
  }

  for (const tf of scan.timeframes) {
    const indicators = tf.indicators
      .map((ind) => `${ind.label} ${ind.value}, ${ind.reading}`)
      .join('; ');
    segments.push({
      kind: 'scan',
      gesture: 'nod',
      text: id
        ? `Timeframe ${tf.timeframe}, ${tf.role}: ${tf.regimeLabel}, keyakinan ${tf.confidenceLabel} skor ${tf.confidenceScore} dari 100. Indikatornya: ${indicators}.`
        : `Timeframe ${tf.timeframe}, ${tf.role}: ${tf.regimeLabel}, confidence ${tf.confidenceLabel} score ${tf.confidenceScore} of 100. Indicators: ${indicators}.`,
    });
  }

  if (scan.suitableCategories.length === 0) {
    segments.push({
      kind: 'scan',
      gesture: 'nod',
      text: id
        ? 'Scan kali ini tidak merekomendasikan kategori EA yang cocok. Lebih aman menunggu daripada memaksa entry.'
        : 'This scan recommends no suitable EA category. Waiting is safer than forcing an entry.',
    });
  }
  for (const cat of scan.suitableCategories) {
    if (cat.eaNames.length === 0) {
      segments.push({
        kind: 'scan',
        gesture: 'open-hands',
        text: id
          ? `Kategori yang cocok: ${cat.category}. Alasannya: ${cat.reason}`
          : `Suitable category: ${cat.category}. Reason: ${cat.reason}`,
      });
      continue;
    }
    cat.eaNames.forEach((eaName, i) => {
      const preset = findPresetByEaName(input.presets, eaName);
      segments.push({
        kind: 'scan',
        gesture: preset ? (preset.pointSide === 'left' ? 'point-left' : 'point-right') : 'open-hands',
        eaId: preset?.id,
        text:
          i === 0
            ? id
              ? `Kategori yang cocok: ${cat.category}. Alasannya: ${cat.reason} EA-nya antara lain ${eaName}, benangnya saya nyalakan.`
              : `Suitable category: ${cat.category}. Reason: ${cat.reason} One of its EAs is ${eaName}; I am lighting its thread.`
            : id
              ? `Masih kategori ${cat.category}: ${eaName}.`
              : `Also in the ${cat.category} category: ${eaName}.`,
      });
    });
  }

  for (const cat of scan.avoidCategories) {
    segments.push({
      kind: 'scan',
      gesture: 'nod',
      text: id
        ? `Sebaiknya dihindari sekarang: kategori ${cat.category}. Alasannya: ${cat.reason}`
        : `Better avoided now: the ${cat.category} category. Reason: ${cat.reason}`,
    });
  }

  if (scan.deadlineRecommendation) {
    const rec = scan.deadlineRecommendation;
    segments.push({
      kind: 'scan',
      gesture: 'nod',
      text: id
        ? `Rekomendasi batas aktif EA kategori ${rec.categories.join(', ')}: sampai ${input.formatWib(rec.activeUntilMs)}. ${rec.reason} Lewat jam itu EA berhenti entry baru; posisi terbuka tidak ditutup paksa kecuali Anda memilih tutup posisi saat deadline di kartu bot. Ini batas waktu, bukan janji profit.`
        : `Recommended active-until for the ${rec.categories.join(', ')} categories: ${input.formatWib(rec.activeUntilMs)}. ${rec.reason} After that time the EA stops new entries; open positions are not force-closed unless you chose close-at-deadline on the bot card. This is a time limit, not a profit promise.`,
    });
  }

  segments.push({
    kind: 'closing',
    gesture: 'smile',
    text: id
      ? `Itu penjelasan scan ${scan.symbol} dari saya. Hasil ini berlaku sampai ${input.formatWib(scan.validUntilMs)}; lewat itu scan ulang dulu. Uji demo dulu ya, ini edukasi, bukan sinyal dan bukan janji profit.`
      : `That is my explanation of the ${scan.symbol} scan. It is valid until ${input.formatWib(scan.validUntilMs)}; rescan after that. Test on demo first; this is education, not a signal and not a profit promise.`,
  });
  return segments;
}
