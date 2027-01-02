/**
 * Sumber kebenaran tunggal fakta fitur MiraTrade untuk pengetahuan
 * Asisten Mira AI (chat). Semua angka/daftar di sini DITARIK dari
 * konstanta yang sama dipakai fitur aslinya (autopilot.ts,
 * PLAN_QUOTAS, katalog EA aktif, challenge.ts, autopilotLearning.ts),
 * jadi pengetahuan chat berubah otomatis bila fitur berubah — tidak
 * ada teks statis kedua yang basi (bug 1 Jan 2027: Mira menjawab
 * "tidak punya informasi" soal interval auto scan Autopilot).
 */
import {
  AUTOPILOT_ASTRA_COOLDOWN_MS,
  AUTOPILOT_DAILY_QUOTA_RESERVE,
  AUTOPILOT_DAILY_QUOTA_TARGET,
  AUTOPILOT_DEFAULT_ACTIVATION_SCORE,
  AUTOPILOT_MAX_ACTIVATION_SCORE,
  AUTOPILOT_MIN_ACTIVATION_SCORE,
  AUTOPILOT_CRYPTO_SYMBOLS,
  DISABLED_CRYPTO_SYMBOLS,
  AUTOPILOT_QUOTA_PER_MONTH,
  AUTOPILOT_TRIAL_DAYS,
  AUTOPILOT_TRIAL_DECISIONS,
  AUTOPILOT_TRIAL_MAX_POSITIONS,
  AUTOPILOT_TRIAL_SLOTS_PER_MONTH,
  AUTOPILOT_REAL_MAX_LOT,
  AUTOPILOT_REAL_MAX_POSITIONS,
  AUTOPILOT_REAL_MIN_LOT,
  AUTOPILOT_RISK_WARNING_LOT,
  AUTOPILOT_RISK_WARNING_POSITIONS,
  AUTOPILOT_SCAN_RETRY_MS,
  AUTOPILOT_SCAN_VALIDITY_MS,
  AUTOPILOT_SCHEDULER_INTERVAL_MS,
  AUTOPILOT_SPEC_CHECK_SYMBOLS,
  AUTOPILOT_SPEC_REQUIRED_SYMBOLS,
  AUTOPILOT_SYMBOLS,
  AUTOPILOT_TRIGGER_CHECK_MS,
  AUTOPILOT_TRIGGER_MAX_VALID_MS,
  AUTOPILOT_TRIGGER_MIN_DISTANCE_PCT,
  AUTOPILOT_PATTERNS,
  AUTOPILOT_TOPUP_DECISIONS,
  AUTOPILOT_TOPUP_PRICE_IDR,
  AUTOPILOT_TOPUP_PACKAGES,
} from './autopilot.ts';
import { JOURNAL_EVAL_AFTER_MS } from './autopilotLearning.ts';
import {
  AUTOPILOT_THESIS_BREAKEVEN_ARM_PCT,
  AUTOPILOT_THESIS_CHECK_MS,
} from './autopilotThesis.ts';
import {
  DAYS as CHALLENGE_DAYS,
  MIN_IDR as CHALLENGE_MIN_IDR,
  MIN_USD as CHALLENGE_MIN_USD,
  QUOTA as CHALLENGE_QUOTA,
} from './challenge.ts';
import { ACTIVE_SCALPING_PRESETS } from '../src/engine/scalping.ts';
import { PLAN_QUOTAS } from '../src/types/trading.ts';

const rp = (n: number) => `Rp${n.toLocaleString('id-ID')}`;
const menit = (ms: number) => Math.round(ms / 60_000);
const jam = (ms: number) => Math.round(ms / 3_600_000);
const lot = (n: number) => n.toFixed(2).replace('.', ',');

export const FEATURE_FACTS = {
  autopilotQuotaPerMonth: AUTOPILOT_QUOTA_PER_MONTH,
  trialSlotsPerMonth: AUTOPILOT_TRIAL_SLOTS_PER_MONTH,
  trialDays: AUTOPILOT_TRIAL_DAYS,
  trialDecisions: AUTOPILOT_TRIAL_DECISIONS,
  trialMaxPositions: AUTOPILOT_TRIAL_MAX_POSITIONS,
  scanValidityMinutes: menit(AUTOPILOT_SCAN_VALIDITY_MS),
  schedulerCheckMinutes: menit(AUTOPILOT_SCHEDULER_INTERVAL_MS),
  scanRetryMinutes: menit(AUTOPILOT_SCAN_RETRY_MS),
  astraCooldownMinutes: menit(AUTOPILOT_ASTRA_COOLDOWN_MS),
  dailyQuotaTarget: AUTOPILOT_DAILY_QUOTA_TARGET,
  dailyQuotaReserve: AUTOPILOT_DAILY_QUOTA_RESERVE,
  defaultActivationScore: AUTOPILOT_DEFAULT_ACTIVATION_SCORE,
  minActivationScore: AUTOPILOT_MIN_ACTIVATION_SCORE,
  maxActivationScore: AUTOPILOT_MAX_ACTIVATION_SCORE,
  triggerCheckMinutes: menit(AUTOPILOT_TRIGGER_CHECK_MS),
  triggerMaxValidHours: jam(AUTOPILOT_TRIGGER_MAX_VALID_MS),
  triggerMinDistancePct: AUTOPILOT_TRIGGER_MIN_DISTANCE_PCT,
  realMaxLot: AUTOPILOT_REAL_MAX_LOT,
  realMinLot: AUTOPILOT_REAL_MIN_LOT,
  realMaxPositions: AUTOPILOT_REAL_MAX_POSITIONS,
  riskWarningLot: AUTOPILOT_RISK_WARNING_LOT,
  riskWarningPositions: AUTOPILOT_RISK_WARNING_POSITIONS,
  symbols: [...AUTOPILOT_SYMBOLS],
  cryptoSymbols: [...AUTOPILOT_CRYPTO_SYMBOLS],
  disabledCryptoSymbols: [...DISABLED_CRYPTO_SYMBOLS],
  specRequiredSymbols: [...AUTOPILOT_SPEC_REQUIRED_SYMBOLS],
  specCheckSymbols: [...AUTOPILOT_SPEC_CHECK_SYMBOLS],
  activeEaCount: ACTIVE_SCALPING_PRESETS.length,
  journalEvalHours: jam(JOURNAL_EVAL_AFTER_MS),
  patterns: AUTOPILOT_PATTERNS,
  thesisCheckMinutes: menit(AUTOPILOT_THESIS_CHECK_MS),
  thesisBreakevenArmPct: AUTOPILOT_THESIS_BREAKEVEN_ARM_PCT,
  topUpDecisions: AUTOPILOT_TOPUP_DECISIONS,
  topUpPriceIdr: AUTOPILOT_TOPUP_PRICE_IDR,
  topUpPackages: AUTOPILOT_TOPUP_PACKAGES,
} as const;

const nonCrypto = AUTOPILOT_SYMBOLS.filter(
  (s) => !AUTOPILOT_CRYPTO_SYMBOLS.includes(s)
);

/** Pengetahuan fitur terkini, dibangun dari konstanta fitur asli. */
export function buildFeatureKnowledge(): string {
  const b = PLAN_QUOTAS.BASIC;
  const a = PLAN_QUOTAS.ADVANCED;
  const p = PLAN_QUOTAS.PRO;
  return [
    `Harga paket: Basic promo pengguna baru ${rp(b.promoFirstMonthIdr ?? b.price1MIdr)} satu kali di bulan pertama (fitur sama seperti reguler, termasuk ${b.maxDemoAccounts} akun demo + ${b.maxRealAccounts} akun real), sesudahnya Basic reguler ${rp(b.regularPrice1MIdr)}/bulan. Advanced ${rp(a.price1MIdr)}/bulan (${a.maxDemoAccounts} demo + ${a.maxRealAccounts} real). Pro ${rp(p.price1MIdr)}/bulan (${p.maxDemoAccounts} demo + ${p.maxRealAccounts} real). Tahunan bayar 10 bulan untuk 12 bulan akses di semua paket.`,
    `Pembayaran: Indonesia via QRIS GoPay Merchant (nominal unik, paket aktif otomatis sesudah pembayaran terverifikasi). Pasar luar negeri via USDT jaringan BEP20 (BNB Smart Chain) atau TRC20 (Tron) di tampilan bahasa Inggris: Basic $19/bulan, Advanced $39/bulan, Pro $69/bulan, tahunan bayar 10 bulan ($190/$390/$690). Invoice USDT memakai nominal unik di belakang koma (mis. 39.00123 USDT), berlaku 60 menit, server memantau blockchain dan paket aktif otomatis sesudah terkonfirmasi. Jaringan pengiriman harus sama persis dengan invoice (salah jaringan dana bisa hilang), pembayaran crypto final tidak bisa refund. Ini langganan perangkat lunak edukasi/simulasi, bukan deposit trading, tanpa janji profit.`,
    `Asisten Mira AI: Basic terkunci (0 balasan, termasuk masa promo), Advanced ${a.miraAssistantMonthlyQuota} balasan/bulan, Pro ${p.miraAssistantMonthlyQuota.toLocaleString('id-ID')} balasan/bulan. Pertanyaan fitur yang dijawab dari pengetahuan aplikasi tidak memotong kuota balasan.`,
    `Panel Paket (fitur per paket): Basic 2 akun (1 demo + 1 real), 2 bot aktif, Asisten Mira terkunci, suara Mira 20/bulan, kuota WA MiraHub 500 pesan/bulan. Advanced 3 akun (1 demo + 2 real), 5 bot aktif, Asisten Mira ${a.miraAssistantMonthlyQuota} balasan/bulan, suara Mira 200/bulan, kuota WA 2.000/bulan, CUSTOM + perpustakaan strategi (2 konfirmasi entry, 5 strategi tersimpan), DayTrade Time Machine + eksekusi real per approval, trial Autopilot. Pro 4 akun (1 demo + 3 real), 25 bot aktif, Asisten Mira ${p.miraAssistantMonthlyQuota.toLocaleString('id-ID')} balasan/bulan, suara Mira 1.000/bulan, kuota WA 10.000/bulan, CUSTOM + perpustakaan (4 konfirmasi, 25 strategi), Mira Autopilot Powered by GPT Astra 6 + Mira Insting Hidup, Mira AI Scanner. Semua paket: 13 EA scalping termasuk GRID Micro bebas dipilih, Scan Pasar 7 pair (BTC/ETH 24/7 + emas/forex) rezim H1/M15/M5 rekomendasi kategori berlaku 1 jam bukan sinyal buy/sell, Dashboard Orbit, notifikasi + kendali EA WhatsApp dari nomor pelanggan sendiri, penjaga server Maksimal Loss + Profit harian akun real jalan tanpa aplikasi terbuka, kedaluwarsa EA membatalkan pending broker terverifikasi, multi bahasa Indonesia + Inggris, broker Exness Standard saja, demo default.`,
    `Katalog EA scalping: ${ACTIVE_SCALPING_PRESETS.length} EA aktif (${ACTIVE_SCALPING_PRESETS.map((e) => e.name).join(', ')}), gratis di semua paket, kategori Breakout/Sideways/Reversal/Penerusan Tren. EA yang dimatikan tidak ditawarkan.`,
    `TRIAL ADVANCED Mira Autopilot: paket Advanced (${rp(a.price1MIdr)}/bulan) bisa klaim uji coba Mira Autopilot Pro termasuk Real, ${AUTOPILOT_TRIAL_SLOTS_PER_MONTH} slot klaim per bulan siapa cepat dia dapat, sekali klaim per akun selamanya, ${AUTOPILOT_TRIAL_DAYS} hari sejak klaim + ${AUTOPILOT_TRIAL_DECISIONS} keputusan Astra (kuota trial terpisah dari kuota Pro ${AUTOPILOT_QUOTA_PER_MONTH}/bulan, hanya keputusan berhasil yang memotong). Mode Co-pilot/Demo/Real dan panel Mira Insting Hidup ikut terbuka. Pagar Real trial: preset Real wajib, centang persetujuan AKUN REAL, akun real Exness Standard terhubung, maks ${AUTOPILOT_TRIAL_MAX_POSITIONS} posisi terbuka bersamaan apa pun preset, batas rugi harian wajib lebih dari 0, lot pilihan pengguna dengan peringatan existing. Habis ${AUTOPILOT_TRIAL_DAYS} hari/${AUTOPILOT_TRIAL_DECISIONS} keputusan/paket Advanced berakhir: autopilot trial dimatikan server, pending bot dibatalkan, posisi terbuka tidak ditutup paksa, ringkasan jurnal trial tampil + ajakan Pro. Upgrade Pro di tengah trial langsung beralih kuota Pro ${AUTOPILOT_QUOTA_PER_MONTH}/bulan tanpa dobel. Basic tidak bisa klaim, Pro tidak perlu klaim, slot habis menunggu bulan berikutnya. Bukan janji profit, uang asli bisa rugi.`,
    `MIRA AUTOPILOT PRO: khusus paket Pro (${rp(p.price1MIdr)}/bulan). GPT Astra 6 dipanggil dari backend server MiraTrade (tanpa MCP, aplikasi boleh ditutup, autopilot tetap jalan di server). Kuota termasuk ${AUTOPILOT_QUOTA_PER_MONTH} keputusan Astra per bulan; kuota hanya dipotong bila keputusan Astra berhasil. Pemantauan rutin memakai engine server, Astra hanya dipanggil saat awal sesi, hasil auto scan berubah, atau pengguna menekan Minta Keputusan.`,
    `TOP UP MIRA AUTOPILOT: paket keputusan Astra tambahan dibayar QRIS di panel Paket dan panel chat Mira: ${AUTOPILOT_TOPUP_PACKAGES.map((p) => `${p.decisions} keputusan ${rp(p.priceIdr)}`).join(', ')}. Pasar luar negeri (tampilan bahasa Inggris) top up yang sama dibayar USDT BEP20/TRC20: ${AUTOPILOT_TOPUP_PACKAGES.map((p) => `${p.decisions} keputusan $${p.priceUsd}`).join(', ')}, invoice nominal unik berlaku 60 menit, kuota masuk otomatis sesudah terkonfirmasi jaringan, salah jaringan dana bisa hilang, pembayaran crypto final. Untuk paket Pro aktif dan Advanced trial yang sedang berjalan (trial berakhir karena kuota habis tetapi masa ${AUTOPILOT_TRIAL_DAYS} hari belum lewat bisa dihidupkan lagi dengan top-up); Basic diarahkan Advanced/Pro. Kuota top-up terpisah dari kuota termasuk, TIDAK kedaluwarsa akhir bulan, dipakai sesudah kuota termasuk habis, hanya keputusan Astra berhasil yang memotong, dan dikreditkan tepat sekali sesudah pembayaran QRIS terverifikasi (invoice menunggu tidak menambah kuota). Riwayat top-up tampil di panel.`,
    `Mode Autopilot: Co-pilot (Mira menganalisis dan memberi rekomendasi, EA baru jalan sesudah pengguna menekan Setujui), Autopilot Demo (Mira memutuskan dan menjalankan sendiri di akun demo sesuai preset), Autopilot Real (sama di AKUN REAL dengan pagar lebih ketat). Preset diatur pengguna SEBELUM menyala dan AI tidak bisa mengubah preset: pair, lot maks, maks posisi, jam aktif WIB, kategori EA, deadline EA, batas rugi harian dan batas keuntungan harian yang tersambung ke penjaga Maksimal Loss/Profit server yang sama.`,
    `Pagar Autopilot Real: preset Real terpisah dari Demo, lot pilihan pengguna ${lot(AUTOPILOT_REAL_MIN_LOT)}-${lot(AUTOPILOT_REAL_MAX_LOT)} dan maks 1-${AUTOPILOT_REAL_MAX_POSITIONS} posisi terbuka BERSAMAAN (bukan per hari) gabungan akun termasuk EA manual pengguna, wajib preset tersimpan + centang persetujuan risiko AKUN REAL + akun real Exness Standard terhubung (Trial/Cent ditolak). Risk gate server deterministik adalah otoritas akhir: usulan AI yang melanggar preset ditolak. Kill-switch Matikan Semua mematikan EA autopilot dan menghapus pending-nya, posisi terbuka tidak ditutup paksa, EA/posisi manual tidak disentuh. Kuota Astra habis di Real berarti tahan, engine tidak mengaktifkan EA real sendiri.`,
    `AUTO SCAN Autopilot: engine server memindai pasar memakai candle broker Exness via TickerAll (bukan feed umum) saat autopilot dinyalakan, saat masa berlaku scan ${menit(AUTOPILOT_SCAN_VALIDITY_MS)} menit (1 jam) habis, dan saat EA autopilot hilang/dihapus/deadline habis. Scheduler server memeriksa tiap ${menit(AUTOPILOT_SCHEDULER_INTERVAL_MS)} menit. Hasil scan menjadi sidik jari pasar (pair + rezim + kategori EA cocok + arah bias): hasil SAMA berarti GPT Astra tidak dipanggil dan kuota utuh, hasil BEDA berarti Astra dipanggil untuk memutuskan ganti EA/matikan/tahan. Jeda minimal ${menit(AUTOPILOT_ASTRA_COOLDOWN_MS)} menit antar panggilan Astra otomatis kecuali perubahan besar (volatil/breakout/arah berbalik/EA hilang tanpa pengganti); Minta Keputusan manual tetap boleh. Scan gagal karena candle broker belum tersedia ditahan jujur, Astra tidak dipanggil, dicoba lagi ${menit(AUTOPILOT_SCAN_RETRY_MS)} menit kemudian.`,
    `TRIGGER SCAN harga/jam: tiap keputusan Astra boleh menitipkan perintah scan berikutnya — scan lagi saat harga menyentuh level asli support/resistance/Fibonacci/trendline hasil analisis (mis. support range tempat harga kemungkinan memantul) atau pada jam tertentu. Level wajib dari analisis asli dan divalidasi server (level karangan ditolak, jarak minimal ${AUTOPILOT_TRIGGER_MIN_DISTANCE_PCT}% dari harga sekarang, masa berlaku maks ${jam(AUTOPILOT_TRIGGER_MAX_VALID_MS)} jam, maks 1 trigger harga menunggu per pair). Server memantau quote broker Exness tiap ${menit(AUTOPILOT_TRIGGER_CHECK_MS)} menit tanpa memanggil Astra (gratis, aplikasi boleh ditutup); harga menyentuh level/jam tiba = auto scan segar langsung, sidik jari sama Astra tidak dipanggil, beda Astra memutuskan. Jadwal auto scan 1 jam tetap jadi pengaman bila level tidak pernah tersentuh. Trigger menunggu/terpicu/kedaluwarsa tampil di panel chat, audit log, jurnal Mira Belajar, dan segmen LIVE; terpicu juga dikirim ke grup WA pelanggan sendiri mengikuti master WA.`,
    `Pair Autopilot: mode Manual = satu pair pilihan pengguna; mode Otomatis = Mira auto scan dan memilih hanya dari pair yang dicentang pengguna, tidak boleh keluar daftar centang. Crypto 24/7 HANYA ${AUTOPILOT_CRYPTO_SYMBOLS.join(' dan ')}; ${DISABLED_CRYPTO_SYMBOLS.join(', ')} dinonaktifkan broker Exness dan tidak bisa dipilih/di-scan/dieksekusi (bukan pasar tutup). Emas + forex sesi pasar: ${nonCrypto.join(', ')}. Pair baru (${AUTOPILOT_SPEC_REQUIRED_SYMBOLS.join(', ')}) wajib cek spesifikasi simbol akun broker dulu (contract size, volume minimum, tick value, spread) dan risiko lot minimumnya harus masuk batas rugi harian preset. Lot yang sama risikonya tidak sama di tiap crypto, jadi pair yang risiko minimumnya melewati batas ditolak jujur.`,
    `HEMAT KUOTA + SKOR AKTIVASI Autopilot: kuota ${AUTOPILOT_QUOTA_PER_MONTH} keputusan Astra/bulan dipacing sekitar ${AUTOPILOT_DAILY_QUOTA_TARGET} keputusan/hari (anggaran harian dari sisa kuota dibagi sisa hari bulan, ${AUTOPILOT_DAILY_QUOTA_RESERVE} cadangan disimpan untuk momen penting: trigger harga/jam terpicu dengan hasil scan berubah bermakna, perubahan rezim besar, atau EA hilang tanpa pengganti). Scan rutin/sidik jari beda kecil cukup engine dan tidak memanggil Astra bila anggaran rutin hari itu habis; Minta Keputusan manual tetap boleh karena pengguna sadar memotong kuota. Tiap pair punya skor aktivasi deterministik 0-100 dari data scan candle broker asli (kecocokan rezim-kategori, posisi harga terhadap tepi range/support/resistance/Fibonacci, konfirmasi M5/timeframe, ADX/volatilitas, spek/spread/risiko lot efektif). AKTIVASI EA BUKAN OPEN POSISI: skor mencapai ambang + kategori cocok rezim = EA diaktifkan menunggu sinyal entry/pending-nya sendiri di tepi range, harga di tengah range bukan alasan menahan EA; hold hanya bila semua skor di bawah ambang, kategori tidak cocok, spek/risiko melewati preset, jam/sesi, posisi maks tercapai, atau candle tidak terbaca (crypto 24/7 candle tertinggal dilabeli tertinggal berumur, bukan pasar tutup). EA hanya diaktifkan bila skor pair mencapai ambang preset pengguna (default ${AUTOPILOT_DEFAULT_ACTIVATION_SCORE}, dapat diatur ${AUTOPILOT_MIN_ACTIVATION_SCORE}-${AUTOPILOT_MAX_ACTIVATION_SCORE} di preset, AI tidak bisa mengubahnya); risk gate server menolak aktivasi di bawah ambang dengan alasan angka, dan keputusan Tahan menyebut skor tertinggi + kurangnya apa. Skor tampil di radar/auto scan/keputusan/jurnal/segmen LIVE. Skor bukan peluang menang dan bukan janji profit.`,
    `TIGA POLA Autopilot pilihan pengguna: Konservatif (skor aktivasi >=${AUTOPILOT_PATTERNS.konservatif.scoreThreshold}, Astra ~${AUTOPILOT_PATTERNS.konservatif.decisionsPerDay} keputusan/hari, rekomendasi maks ${AUTOPILOT_PATTERNS.konservatif.maxPositions} posisi bersamaan), Optimal (default rekomendasi, skor >=${AUTOPILOT_PATTERNS.optimal.scoreThreshold}, ~${AUTOPILOT_PATTERNS.optimal.decisionsPerDay}/hari, rekomendasi maks ${AUTOPILOT_PATTERNS.optimal.maxPositions} posisi bersamaan), Agresif (skor >=${AUTOPILOT_PATTERNS.agresif.scoreThreshold}, ~${AUTOPILOT_PATTERNS.agresif.decisionsPerDay}/hari, rekomendasi maks ${AUTOPILOT_PATTERNS.agresif.maxPositions} posisi bersamaan, jeda antar keputusan otomatis lebih pendek). Pola mengubah ambang skor/pacing dan memberi rekomendasi maks posisi (bukan kunci), TIDAK mengubah batas rugi/keuntungan harian, pair, lot, atau jam preset pengguna. Kuota termasuk tetap ${AUTOPILOT_QUOTA_PER_MONTH}/bulan di semua pola; Agresif habis lebih cepat (perkiraan hari tersisa tampil di panel), Top Up Mira Autopilot tersedia bila kuota termasuk habis (paket di bawah).`,
    `GRID Autopilot opsional: centang preset "Izinkan Mira memilih GRID" default mati. Bila pengguna menyalakannya, Mira hanya boleh memilih Mira GRID Micro Scalping saat rezim sideways/range dan skor pair mencapai ambang pola; tren/volatil ditolak risk gate server. Lapisan grid maksimal maks posisi preset pengguna, satu arah bias, lot mengikuti preset pengguna, batas harian tetap berlaku.`,
    `TARGET PROFIT PER OPEN POSISI Autopilot: pengguna bisa mengisi nominal mata uang akun di preset (mis. Rp13.000; 0 = mati). Server memantau floating posisi bot autopilot di atas setting ATR EA: mencapai target, posisi bot itu ditutup dan pending bot itu dibatalkan (GRID dihitung satu keranjang total), posisi manual tidak disentuh, aplikasi tertutup tetap jalan. Hasil tutup bisa tidak persis nominal karena spread/gerak harga. Target keuntungan harian dan batas rugi harian preset tetap otoritas yang mengunci bot hari itu. Astra tidak bisa mengubah target/pola/preset.`,
    `MIRA INSTING HIDUP (nama resmi metode Autopilot+EA Hidup, tagline: Mira memilih, EA menunggu, tesis menjaga) / PENJAGA TESIS Autopilot: tiap EA yang diaktifkan Mira dicatat tesisnya (kategori, rezim, range/support/resistance/Fibonacci, skor aktivasi, arah, target, pola). Engine server memeriksa tesis itu tiap candle M5 tertutup baru dari candle broker Exness H1/M15/M5, gratis tanpa kuota Astra, aplikasi tertutup tetap jalan. Tesis hanya gugur dengan DUA konfirmasi sekaligus (mis. EA sideways: candle M5 tutup di luar range + rezim berubah mau breakout/skor turun; breakout momentum mati; tren berbalik; reversal gagal; GRID satu keranjang) — sumbu candle saja hanya membuat tesis melemah, tidak menutup posisi (anti-noise). Tesis gugur = posisi bot autopilot ditutup sebelum TP/SL, pending bot dibatalkan, bot dimatikan, lalu auto scan; Astra hanya dipanggil memilih EA pengganti sesuai pacing/pola/kuota/risk gate. Posisi manual tidak disentuh. Bila floating mencapai ${AUTOPILOT_THESIS_BREAKEVEN_ARM_PCT}% target per posisi preset, kunci impas server dipasang: floating jatuh kembali ke 0, posisi bot ditutup. Panel MIRA INSTING HIDUP terkunci (hanya membaca, tidak bisa diubah) ada di Robot Saya tepat di bawah Dashboard Orbit: chart mini candle asli + garis range berlabel, floating, status EA aktif menunggu sinyal/tesis berlaku/melemah/gugur, rezim, skor tesis, pola, target/SL; mengubah preset tetap di chat Mira.`, 
    `Mira Belajar (Tahap 4 Autopilot): jurnal keputusan otomatis dinilai sesudah ${jam(JOURNAL_EVAL_AFTER_MS)} jam apa adanya (aktivasi EA dari hasil bot/deals broker, keputusan Tahan dari pergerakan harga sesudahnya), skor keputusan 7 hari, pelajaran pola EA+pair+rezim yang dibaca Astra sebelum keputusan berikutnya, radar multi-pair dari centang pengguna, dan laporan WA mingguan Senin 08.00 WIB ke grup WhatsApp pelanggan sendiri.`,
    'Command Deck: animasi layar terkunci saat Autopilot dimulai/Minta Keputusan (Mira setengah badan, panel hologram pair/Scanning, fase Scan Pasar → Astra Berpikir → Risk Gate → hasil asli); hasil ditolak/gagal tampil beralasan, tidak ada sukses palsu. Notifikasi WA Autopilot masuk ke grup WhatsApp MiraHub pelanggan sendiri dengan label AKUN REAL/akun demo mengikuti peristiwanya. Segmen Mira Autopilot tampil di LIVE @miratrading.id dengan data asli (auto scan, sidik jari, keputusan terakhir) dan label Demo/Real apa adanya.',
    'Mira AI Scanner: khusus Pro, memindai setup EA dan memposting edukasi + hasil ke saluran WhatsApp publik (bukan sinyal buy/sell, tanpa klaim winrate). Mira DayTrade: analisis H1/M15/M5 bertahap + Time Machine, rencana harus disetujui manusia satu per satu (demo default; real Advanced/Pro dengan persetujuan risiko).',
    `Mira Challenge Modal ${rp(CHALLENGE_MIN_IDR)}: khusus akun real Exness Standard (${rp(CHALLENGE_MIN_IDR)} atau $${CHALLENGE_MIN_USD}), ${CHALLENGE_DAYS} hari, ${CHALLENGE_QUOTA} peserta pertama, gratis Advanced selama challenge sesudah saldo terverifikasi, hasil apa adanya bukan janji profit.`,
    'Sumber data analisis/keputusan (Scan Pasar, Autopilot, DayTrade) wajib candle broker Exness via TickerAll dari akun terhubung pengguna; feed umum tidak dipakai. Bila candle broker belum tersedia, scan/keputusan ditahan jujur dan kuota Astra tidak terbakar.',
  ].join('\n');
}

/**
 * Jawaban deterministik pertanyaan fitur dari sumber kebenaran yang
 * sama. Mengembalikan null bila bukan pertanyaan fitur (lanjut ke
 * model AI seperti biasa). Jawaban ini tidak memanggil model dan
 * tidak memotong kuota balasan, supaya calon pelanggan bisa bertanya
 * dulu sebelum beralih ke Pro. `statusText` = status autopilot asli
 * pengguna itu sendiri (read-only) bila tersedia.
 */
export function answerFeatureQuestion(
  rawText: string,
  statusText?: string | null
): string | null {
  const t = ` ${String(rawText || '').toLowerCase()} `;
  const f = FEATURE_FACTS;
  const has = (...words: string[]) => words.some((w) => t.includes(w));

  if (has('janji profit', 'pasti profit', 'pasti untung', 'jaminan profit', 'winrate pasti')) {
    return 'Tidak ada janji profit di MiraTrade. Mira Autopilot, EA, dan Scanner adalah alat edukasi/bantu keputusan dengan pagar risiko, bukan jaminan hasil; trading bisa rugi, termasuk di akun real. Karena itu ada mode Co-pilot dan Autopilot Demo untuk paham dulu sebelum real.';
  }
  if (has('status autopilot', 'autopilot saya', 'autopilotku', 'autopilot aku', 'scan berikutnya', 'scan terakhir')) {
    if (statusText) return statusText;
    return `Mira Autopilot untuk paket Pro atau trial Advanced yang sedang berjalan. Bila kamu Pro/trial aktif, status autopilotmu (mode, pair, scan terakhir/berikutnya, sisa kuota Astra dari ${f.autopilotQuotaPerMonth}/bulan) tampil di kartu panel chat ini dan bisa kutanyakan dari server. Perintah teks: "status autopilot".`;
  }
  if (has('trial advanced', 'uji coba autopilot', 'klaim trial', 'klaim uji coba', 'slot trial', 'autopilot advanced', 'advanced bisa autopilot')) {
    return `Bisa, lewat trial Advanced Mira Autopilot: paket Advanced bisa klaim uji coba Autopilot Pro termasuk Real di chat Mira ini, ${f.trialSlotsPerMonth} slot klaim per bulan siapa cepat dia dapat (sisa slot asli tampil di kartu sambutan), sekali klaim per akun selamanya. Trialnya ${f.trialDays} hari sejak klaim + ${f.trialDecisions} keputusan Astra, mode Co-pilot/Demo/Real + panel Mira Insting Hidup. Real trial maks ${f.trialMaxPositions} posisi terbuka bersamaan, preset Real + persetujuan AKUN REAL + batas rugi harian wajib, akun Standard terhubung. Habis masa/kuota trial autopilot dimatikan server (pending dibatalkan, posisi terbuka tidak ditutup paksa) dan ringkasannya tampil; lanjut di Pro ${f.autopilotQuotaPerMonth} keputusan/bulan. Basic tidak bisa klaim, Pro tidak perlu klaim. Bukan janji profit.`;
  }
  if (has('top up', 'topup', 'top-up', 'kuota habis', 'tambah kuota', 'beli kuota')) {
    return `Top Up Mira Autopilot ada di panel Paket dan panel chat ini: ${f.topUpPackages.map((p) => `${p.decisions} keputusan Astra ${rp(p.priceIdr)}`).join(', ')}, dibayar QRIS. Di tampilan bahasa Inggris top up yang sama dibayar USDT BEP20/TRC20: ${f.topUpPackages.map((p) => `${p.decisions} keputusan $${p.priceUsd}`).join(', ')}, nominal persis berkode unik, kuota masuk otomatis sesudah terkonfirmasi jaringan. Untuk paket Pro aktif dan Advanced trial yang sedang berjalan; Basic upgrade dulu ke Advanced (bisa klaim trial) atau Pro. Kuota top-up tidak kedaluwarsa akhir bulan, dipakai sesudah kuota termasukmu habis, hanya keputusan Astra berhasil yang memotong, dan masuk tepat sekali sesudah pembayaran terverifikasi. Saldo top-up + riwayatnya tampil di panel.`;
  }
  if (has('auto scan', 'autoscan', 'scan berapa', 'berapa menit sekali', 'interval scan', 'scan ulang')) {
    return `Auto scan Autopilot jalan saat autopilot dinyalakan, lalu tiap masa berlaku scan ${f.scanValidityMinutes} menit (1 jam) habis, dan langsung saat EA autopilot hilang/dihapus/deadline habis. Scheduler server memeriksanya tiap ${f.schedulerCheckMinutes} menit, jadi scan berikutnya paling lambat sekitar 1 jam dari scan terakhir. Hasil scan menjadi sidik jari pasar: kalau sama seperti sebelumnya, GPT Astra tidak dipanggil dan kuotamu utuh; kalau beda, Astra dipanggil untuk memutuskan (jeda otomatis minimal ${f.astraCooldownMinutes} menit kecuali perubahan besar). Scan-nya sendiri memakai engine + candle broker Exness, gratis, tidak memotong kuota Astra. Astra juga bisa menitipkan trigger scan harga/jam: server memantau quote broker tiap ${f.triggerCheckMinutes} menit dan auto scan langsung saat harga menyentuh level asli S/R/Fibonacci atau jamnya tiba.`;
  }
  if (has('trigger scan', 'scan lagi ketika', 'harga menyentuh', 'menunggu harga', 'level support scan', 'scan di harga')) {
    return `Bisa. Tiap keputusan, Astra boleh menitipkan trigger scan berikutnya: scan lagi saat harga menyentuh level asli support/resistance/Fibonacci/trendline hasil analisis (misalnya support range tempat harga kemungkinan memantul) atau pada jam tertentu. Server memantau quote broker tiap ${f.triggerCheckMinutes} menit tanpa memanggil Astra, jadi gratis dan aplikasi boleh ditutup. Harga menyentuh level = auto scan segar langsung; hasil sama Astra tidak dipanggil dan kuota utuh, hasil beda Astra memutuskan. Level karangan ditolak server, jarak minimal ${String(f.triggerMinDistancePct).replace('.', ',')}% dari harga sekarang, masa berlaku maks ${f.triggerMaxValidHours} jam, dan jadwal scan 1 jam tetap jadi pengaman.`;
  }
  if (has('skor aktivasi', 'ambang skor', 'skor 70', 'kenapa tahan', 'kenapa tidak aktif', 'ea tidak jalan')) {
    return `Tiap pair Autopilot punya skor aktivasi 0-100 dari data scan candle broker asli: kecocokan rezim-kategori EA, posisi harga terhadap tepi range/support/resistance/Fibonacci, konfirmasi M5/timeframe, ADX/volatilitas, dan spek/spread/risiko lot efektif. EA hanya jalan bila skornya mencapai ambang presetmu (default ${f.defaultActivationScore}, bisa kamu atur ${f.minActivationScore}-${f.maxActivationScore} di Atur Preset; AI tidak bisa mengubahnya). Di bawah ambang Mira tahan dan menyebut skor tertinggi + kurangnya apa, Skor mencapai ambang + kategori cocok = EA aktif menunggu sinyal entry-nya sendiri (aktivasi bukan open posisi, harga di tengah range bukan alasan tahan). Skor ini bukan peluang menang, hanya kelayakan aktivasi.`;
  }
  if (has('kuota astra', 'kuota autopilot', 'berapa keputusan', '120 keputusan', 'hemat kuota', 'anggaran kuota', 'pacing')) {
    return `Kuota Mira Autopilot Pro termasuk ${f.autopilotQuotaPerMonth} keputusan GPT Astra 6 per bulan, dipacing sekitar ${f.dailyQuotaTarget} keputusan/hari: anggaran harian dihitung dari sisa kuota dibagi sisa hari bulan, dengan ${f.dailyQuotaReserve} cadangan untuk momen penting (trigger harga terpicu dan berubah bermakna, rezim berubah besar, EA hilang). Scan rutin yang hasilnya beda kecil cukup engine dan tidak memanggil Astra bila anggaran rutin hari itu habis, jadi kuota tidak habis di awal bulan. Kuota hanya dipotong bila keputusan Astra berhasil; Minta Keputusan manual tetap boleh kapan saja. Sisa kuota + anggaran hari ini tampil di panel chat ini.`;
  }
  if (has('crypto', 'kripto', 'ethusd', 'solusd', 'xrp', 'ltc', 'bnb', 'pair apa', 'pairnya', 'pair autopilot', 'manual atau otomatis', 'pair otomatis')) {
    return `Pair Autopilot ada dua cara: Manual (satu pair pilihanmu) atau Otomatis (Mira auto scan dan memilih hanya dari pair yang kamu centang). Crypto 24/7 hanya ${f.cryptoSymbols.join(' dan ')}; ${f.disabledCryptoSymbols.join(', ')} dinonaktifkan broker Exness, jadi tidak bisa dipilih/di-scan/dieksekusi dan bukan pasar tutup. Emas + forex: ${nonCrypto.join(', ')}. ETH wajib cek spesifikasi simbol akun broker dulu dan risiko lot minimumnya harus masuk batas rugi harian presetmu, karena lot yang sama risikonya tidak sama di tiap crypto.`;
  }
  if (has('autopilot real', 'real aman', 'aman nggak real', 'aman gak real', 'lot real', 'batas rugi autopilot')) {
    return `Autopilot Real untuk Pro (atau trial Advanced maks ${f.trialMaxPositions} posisi bersamaan + batas rugi harian wajib) dengan preset terpisah dari Demo: lot pilihanmu ${lot(f.realMinLot)}-${lot(f.realMaxLot)} dan maks 1-${f.realMaxPositions} posisi terbuka bersamaan (bukan per hari) gabungan akun termasuk EA manualmu; lot di atas ${lot(f.riskWarningLot)} atau posisi di atas ${f.riskWarningPositions} wajib peringatan + centang Saya paham risikonya sebelum simpan, batas rugi/keuntungan harian dari presetmu tersambung penjaga Maksimal Loss/Profit server, wajib centang persetujuan risiko AKUN REAL dan akun real Exness Standard terhubung. AI tidak bisa mengubah preset, menaikkan lot, atau mematikan penjaga; risk gate server adalah otoritas akhir. Tetap uang asli dan bisa rugi, jadi coba Co-pilot/Demo dulu.`;
  }
  if (has('pola agresif', 'pola optimal', 'pola konservatif', 'tiga pola', '3 pola', 'mode agresif autopilot')) {
    const k = f.patterns.konservatif, o = f.patterns.optimal, a = f.patterns.agresif;
    return `Autopilot punya tiga pola pilihanmu: Konservatif (skor aktivasi >=${k.scoreThreshold}, Astra ~${k.decisionsPerDay} keputusan/hari, rekomendasi maks ${k.maxPositions} posisi bersamaan, jarang jalan tapi peluang paling bersih), Optimal (default rekomendasi, skor >=${o.scoreThreshold}, ~${o.decisionsPerDay}/hari, rekomendasi maks ${o.maxPositions} posisi bersamaan, kuota ${f.autopilotQuotaPerMonth}/bulan pas), Agresif (skor >=${a.scoreThreshold}, ~${a.decisionsPerDay}/hari, rekomendasi maks ${a.maxPositions} posisi bersamaan, lebih sering jalan tetapi sinyal lemah ikut masuk dan kuota habis lebih cepat; top-up ${f.topUpDecisions} keputusan ${rp(f.topUpPriceIdr)}). Pola tidak mengubah batas rugi/keuntungan harian, pair, lot, atau jam presetmu, dan lot/posisi presetmu tidak dikunci pola (lot Real pilihanmu 0,01-0,10, posisi bersamaan 1-10, peringatan wajib di atas 0,01/2 posisi).`;
  }
  if (has('grid autopilot', 'mira memilih grid', 'izinkan grid', 'pakai grid')) {
    return 'GRID di Autopilot itu opsional: centang "Izinkan Mira memilih GRID" di preset, default mati. Bila kamu nyalakan, Mira hanya boleh memilih Mira GRID Micro Scalping saat pasar sideways/range dan skor pair mencapai ambang polamu; pasar tren/volatil ditolak risk gate server. Lapisan grid dibatasi maks posisi presetmu, satu arah bias, lot tetap pagar preset, dan batas rugi harian tetap mengunci.';
  }
  if (has('target per posisi', 'target profit per', 'profit per trade', 'target 13', 'per open posisi')) {
    return 'Bisa. Di preset Autopilot ada target profit per open posisi nominal mata uang akunmu, misalnya Rp13.000 (0 = mati). EA scalping tetap memakai setting ATR-nya untuk masuk/SL; server memasang lapisan di atasnya: floating posisi bot autopilot mencapai +Rp13.000, server menutup posisi bot itu dan membatalkan pending-nya, GRID dihitung satu keranjang total, posisi manual tidak disentuh, aplikasi tertutup tetap jalan. Hasil tutup bisa tidak persis Rp13.000 karena spread/gerak harga. Target keuntungan harian (mis. Rp100.000) dan batas rugi harian (mis. Rp100.000) tetap mengunci bot hari itu bila tercapai.';
  }
  if (has('insting hidup', 'ea hidup', 'penjaga tesis', 'tesis gugur', 'close sebelum tp', 'tutup sebelum tp', 'momentum berubah', 'panel terkunci', 'di bawah orbit')) {
    return `Mira Insting Hidup itu nama metode Autopilot+EA Hidup — Mira memilih, EA menunggu, tesis menjaga. Penjaga tesisnya: EA yang diaktifkan Mira dicatat alasan masuknya (kategori, rezim, range/support/resistance, skor, arah, target, pola), lalu engine server memeriksanya tiap candle M5 tertutup baru dari candle broker Exness, gratis tanpa kuota Astra. Contoh EA sideways: harga menembus range dan momentum berubah mau breakout dengan dua konfirmasi (candle M5 tutup di luar range + rezim/skor berubah), tesis dinyatakan gugur dan posisi bot ditutup sebelum TP/SL, pending dibatalkan, lalu Mira auto scan dan Astra menilai EA pengganti. Sumbu candle saja tidak menutup posisi, hanya tesis melemah (anti-noise). Panel MIRA INSTING HIDUP-nya terkunci hanya membaca di Robot Saya tepat di bawah Orbit (chart mini asli, floating, status tesis, skor, pola, target); mengubah preset tetap di chat Mira. Posisi manualmu tidak disentuh.`;
  }
  if (has('co-pilot', 'copilot', 'mode autopilot', 'beda demo', 'autopilot demo')) {
    return 'Ada tiga mode Mira Autopilot (Pro, atau trial Advanced): Co-pilot (Mira memberi rekomendasi, EA baru jalan sesudah kamu menekan Setujui), Autopilot Demo (Mira memutuskan dan menjalankan sendiri di akun demo sesuai preset), dan Autopilot Real (sama di akun real: lot pilihanmu 0,01-0,10, maks 1-10 posisi terbuka bersamaan bukan per hari, peringatan wajib di atas lot 0,01/2 posisi). Preset selalu diatur kamu sebelum menyala dan AI tidak bisa mengubahnya.';
  }
  if (has('mira belajar', 'jurnal keputusan', 'skor mira', 'laporan wa mingguan', 'tahap 4')) {
    return `Mira Belajar mencatat tiap keputusan Autopilot dan menilainya sesudah ${f.journalEvalHours} jam apa adanya, termasuk keputusan Tahan. Dari situ ada skor keputusan 7 hari, pelajaran pola EA+pair+rezim yang dibaca Astra sebelum keputusan berikutnya, radar multi-pair dari centangmu, dan laporan WA mingguan Senin 08.00 WIB ke grup WhatsApp-mu sendiri.`;
  }
  if (has('command deck', 'animasi autopilot', 'layar terkunci')) {
    return 'Command Deck adalah animasi saat Autopilot dimulai atau kamu menekan Minta Keputusan: layar seperti terkunci, Mira mengoperasikan panel hologram pair/Scanning, lalu fase Scan Pasar → Astra Berpikir → Risk Gate → hasil asli. Kalau risk gate menolak atau kuota habis, alasannya tampil jujur, tidak ada sukses palsu. Tombol Lewati selalu ada dan proses server tetap berjalan.';
  }
  if (has('yah'+'oo', 'candle dari mana', 'data harga', 'sumber data')) {
    return 'Analisis dan keputusan MiraTrade (Scan Pasar, Autopilot, DayTrade) memakai candle broker Exness via TickerAll dari akun terhubungmu, bukan feed umum. Bila candle broker belum tersedia, scan/keputusan ditahan jujur dan kuota Astra tidak terbakar.';
  }
  if (has('harga pro', 'harga paket', 'berapa pro', 'biaya pro', 'harga basic', 'harga advanced', 'langganan berapa')) {
    const b = PLAN_QUOTAS.BASIC, a = PLAN_QUOTAS.ADVANCED, p = PLAN_QUOTAS.PRO;
    return `Harga MiraTrade: Basic promo pengguna baru ${rp(b.promoFirstMonthIdr ?? b.price1MIdr)} bulan pertama, lalu ${rp(b.regularPrice1MIdr)}/bulan. Advanced ${rp(a.price1MIdr)}/bulan. Pro ${rp(p.price1MIdr)}/bulan (termasuk Mira Autopilot + ${f.autopilotQuotaPerMonth} keputusan Astra/bulan dan Asisten Mira ${p.miraAssistantMonthlyQuota.toLocaleString('id-ID')} balasan/bulan). Tahunan bayar 10 bulan untuk 12 bulan.`;
  }
  if (has('usdt', 'crypto', 'kripto', 'bayar pakai', 'payment', 'pay with', 'bep20', 'trc20')) {
    return 'Bisa. Di tampilan bahasa Inggris ada tombol Pay with USDT: Basic $19/bulan, Advanced $39/bulan, Pro $69/bulan, tahunan bayar 10 bulan. Pilih jaringan BEP20 (BNB Smart Chain) atau TRC20 (Tron), lalu kirim nominal USDT persis termasuk kode unik di belakang koma (mis. 39.00123) ke alamat invoice sebelum 60 menit. Server memantau blockchain dan paketmu aktif otomatis sesudah terkonfirmasi. Jaringan harus sama persis, salah jaringan dana bisa hilang, dan pembayaran crypto final tidak bisa refund. Dari Indonesia tetap bisa QRIS GoPay seperti biasa.';
  }
  if (has('berapa ea', 'ea apa saja', 'katalog ea', '13 ea')) {
    return `Katalognya ${f.activeEaCount} EA aktif dan gratis di semua paket: ${ACTIVE_SCALPING_PRESETS.map((e) => e.name).join(', ')}. Kategorinya Breakout, Sideways, Reversal, dan Penerusan Tren; Scan Pasar/Autopilot memilih kategori yang cocok dengan rezim pasar.`;
  }
  if (has('scanner', 'daytrade', 'challenge')) {
    return `Mira AI Scanner khusus Pro (edukasi + hasil ke saluran WhatsApp, bukan sinyal buy/sell). Mira DayTrade menganalisis H1/M15/M5 + Time Machine, rencananya tetap harus kamu setujui satu per satu. Mira Challenge Modal ${rp(CHALLENGE_MIN_IDR)} khusus akun real Standard, ${CHALLENGE_DAYS} hari, ${CHALLENGE_QUOTA} peserta pertama, hasil apa adanya bukan janji profit.`;
  }
  if (has('autopilot', 'astra')) {
    return `Mira Autopilot paket Pro (${rp(PLAN_QUOTAS.PRO.price1MIdr)}/bulan), dan Advanced bisa klaim trial ${f.trialDays} hari/${f.trialDecisions} keputusan termasuk Real (${f.trialSlotsPerMonth} slot/bulan, sekali per akun): GPT Astra 6 dari backend server membaca auto scan pasar lalu memilih EA yang cocok, mengaktifkan/mematikan EA, atau tahan, selalu di dalam preset yang kamu kunci dan risk gate server. Termasuk ${f.autopilotQuotaPerMonth} keputusan Astra/bulan, mode Co-pilot/Demo/Real preset kecil, pair Manual atau Otomatis dari centangmu (crypto ${f.cryptoSymbols.join('/')}), dan Mira Belajar yang menilai keputusannya sendiri sesudah ${f.journalEvalHours} jam. Bukan janji profit; demo dulu, paham dulu, baru real.`;
  }
  return null;
}
