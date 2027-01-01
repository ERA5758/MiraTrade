// Konten bantuan terpusat untuk pola UI bersih MiraTrade.
// Tulisan panjang tinggal di sini dan tampil lewat pop-up tanda tanya (?),
// layar utama hanya judul, angka, status, dan tombol aksi.
// Bahasa sederhana untuk pemula; pola ini mudah disalin ke aplikasi lain.

export interface HelpTopic {
  title: string;
  points: string[];
}

export const HELP_TOPICS: Record<string, HelpTopic> = {
  autopilotPro: {
    title: 'Mira Autopilot Pro',
    points: [
      'Khusus paket Pro. Mira (GPT Astra 6 di server, tanpa MCP) membaca Scan Pasar lalu memilih EA dari katalog aktif, hanya di dalam preset yang kamu kunci: pair, lot maksimal, posisi maksimal, jam aktif WIB, kategori EA, dan deadline.',
      'Risk gate server adalah keputusan akhir. Usulan di luar preset, di luar jam, posisi penuh, EA nonaktif, atau penjaga Maksimal Loss/Profit terkunci akan ditolak dan alasannya tampil.',
      'Co-pilot: Mira memberi rekomendasi, kamu tap Setujui baru dijalankan. Autopilot Demo: Mira jalan sendiri hanya di akun demo MiraTrade, tetap jalan walau aplikasi ditutup.',
      'Autopilot Real preset kecil: lot dikunci server 0,01, maksimal 2 posisi gabungan akun (termasuk EA manualmu), preset Real terpisah dari Demo, wajib centang persetujuan risiko AKUN REAL dan akun real Standard terhubung (bukan Trial/Cent). Uang asli bisa rugi; kuota Astra habis = Mira menahan, engine tidak mengaktifkan EA real sendiri.',
      'Kuota 120 keputusan Astra/bulan termasuk paket Pro. Kuota habis: keputusan engine berlabel dipakai, bukan diam-diam tetap Astra.',
      'Saat autopilot dimulai, layar Mira Command Deck tampil: Mira memeriksa pasar dan memilih EA di panel hologram mengikuti proses asli (Scan Pasar, Astra Berpikir, Risk Gate). Tombol Lewati selalu ada dan proses server tetap jalan. Menyalakan switch hanya meminta keputusan baru bila keputusan terakhir sudah lebih dari 30 menit, supaya kuota tidak terbakar toggle berulang.',
      'Panel Mira Autopilot ada di chat Mira: switch di header, pill mode, chip PAIR (XAUUSD, BTCUSD, EURUSD, GBPUSD, USDJPY, AUDUSD), dan kartu panel berisi status, preset, EA berjalan, keputusan terakhir, dan audit log. Ganti pair tidak memotong kuota dan keputusan berikutnya memakai pair baru. BTCUSD buka 24 jam sehingga tidak ditahan jam preset; EA range sesi London/New York ditahan untuk BTCUSD.',
      'Sebelum autopilot menyala pertama kali, preset wajib diatur dulu di kartu panel chat: batas rugi harian, batas keuntungan harian, maksimal open posisi, lot maksimal, jam aktif, pair, kategori EA, dan deadline, lalu tap Simpan & Nyalakan. Batas rugi/keuntungan tersambung ke penjaga Maksimal Loss/Profit server yang sama dengan panel Target Harian, nominal mengikuti mata uang akun aktif (IDR Rp, USD $). Sesudah tersimpan, switch langsung jalan dan preset tetap bisa diubah dari kartu panel; perubahan berlaku untuk keputusan berikutnya.',
      'Di chat kamu bisa mengetik "autopilot nyalakan", "status autopilot", "minta keputusan autopilot", atau "matikan semua" — perintah ini tidak memotong kuota chat.',
      'Tombol Matikan Semua menghentikan autopilot dan EA yang diaktifkannya. Posisi terbuka tidak ditutup paksa dan bot manual tidak disentuh.',
      'Bukan janji profit atau winrate. Uji di demo dulu dan periksa audit log tiap keputusan.',
    ],
  },
  eaCatalog: {
    title: 'Katalog EA Scalping',
    points: [
      'Semua EA terbuka untuk semua paket. Yang membedakan paket adalah jumlah bot aktif, bukan EA-nya.',
      'EA biasa maksimal 1 posisi terbuka. GRID Micro maksimal 4 level dengan lot yang sama.',
      'Stop loss (SL) dihitung dari ATR, yaitu ukuran naik-turun harga. Lot tidak pernah dinaikkan untuk mengejar kekalahan (tanpa martingale).',
      'Belum ada klaim winrate atau profit. Uji dulu di demo (Belajar) sebelum memakai uang asli.',
      'Risiko: scalping bergerak cepat. Spread lebar dan berita besar bisa membuat hasil jauh dari simulasi.',
    ],
  },
  readyPresets: {
    title: 'Preset Siap Pakai',
    points: [
      'Satu klik mengisi formulir bot demo: pair, timeframe, EA, dan risiko bawaan.',
      'Bot tidak langsung berjalan. Tinjau dulu isinya, lalu tekan buat/jalankan sendiri.',
      'Semua paket boleh memakai preset. Kuota bot aktif paket Anda tetap berlaku.',
      'Scanner hanya menyala untuk paket Pro.',
      'Tiap preset cocok untuk sesi dan kondisi pasar tertentu. Di luar sesi itu, lebih baik bot dimatikan.',
    ],
  },
  scannerPro: {
    title: 'Mira AI Scanner Pro',
    points: [
      'Khusus paket Pro. Sebelum EA membuka posisi, scanner memeriksa tren timeframe besar, kondisi pasar (ADX), volatilitas (ATR), spread, berita, sesi, posisi searah, dan batas risiko.',
      'Hasilnya pop-up chart lengkap: trendline, support/resistance, indikator EA, pola bila terdeteksi, Entry/SL/TP, skor kualitas sinyal, dan alasan pemeriksaan.',
      'Snapshot chart + alasan juga dikirim ke grup WhatsApp pilihan Anda bila notifikasi scanner aktif di Pengaturan.',
      'Mode Filter Otomatis: scanner meloloskan atau menahan sinyal sendiri.',
      'Mode Info Saja: scanner memberi skor dan peringatan, EA tetap membuka posisi.',
      'Mode Minta Persetujuan: pop-up menunggu keputusan Anda sekitar 45 detik, lewat dari itu sinyal hangus.',
      'Skor adalah skor kualitas sinyal, bukan peluang menang dan bukan janji profit.',
      'EA scalping-nya sendiri tetap bisa dipakai di paket apa pun, scanner hanya pemeriksa tambahannya.',
    ],
  },
  scannerJournal: {
    title: 'Jurnal Scanner',
    points: [
      'Setiap keputusan scanner tercatat di sini: lolos, ditahan, atau menunggu persetujuan.',
      'Ketuk satu baris untuk membuka snapshot chart lengkap dan alasan pemeriksaannya.',
      'Hasil akhir posisi ditampilkan bila sudah terhubung dengan jurnal.',
      'Status kiriman snapshot ke grup WhatsApp juga tercatat, termasuk bila gagal.',
    ],
  },
  eaDashboard: {
    title: 'Dashboard Performa EA',
    points: [
      'Angka berasal dari forward test demo sistem 24 jam: server menjalankan tiap EA di akun demo, lot tetap 0,01, pair dan sesi bawaan EA.',
      'Forward test artinya diuji berjalan ke depan pada harga yang sedang terjadi, bukan dihitung mundur dari data lama.',
      'Ini bukan akun Anda dan bukan janji profit. Selalu baca angka bersama jumlah order-nya.',
      'Winrate: persen order yang menang. Contoh 60% (6/10) artinya 6 menang dari 10 order.',
      'Profit factor (PF): total untung dibagi total rugi. Di atas 1 berarti untung lebih besar dari rugi pada riwayat itu.',
      'Net R: hasil dalam satuan risiko. +2R artinya untung dua kali risiko awal; -1R artinya rugi sebesar risiko awal.',
      'Max drawdown (Max DD): penurunan saldo terdalam dari puncak ke titik terendah selama riwayat.',
      'Data belum cukup: order masih di bawah 20, angka awal belum layak disimpulkan.',
    ],
  },
  scannerAnalytics: {
    title: 'Analitik Scanner Pro',
    points: [
      'Membandingkan sinyal yang lolos scanner dengan sinyal yang ditahan.',
      'Sinyal lolos: posisi benar-benar dibuka, hasilnya dari jurnal.',
      'Sinyal ditahan: hasilnya dihitung sebagai shadow outcome, yaitu simulasi entry/SL/TP yang sama pada harga sesudah sinyal. Bukan order sungguhan.',
      'Bila harga sesudah sinyal belum cukup, hasilnya tampil belum dapat dihitung. Tidak dikarang.',
      'Skor adalah skor kualitas sinyal, bukan peluang menang.',
      'Data belum cukup: sinyal masih di bawah 20, jangan disimpulkan dulu.',
      'Analitik ini khusus Pro. Dashboard performa EA tetap terbuka untuk semua paket.',
    ],
  },
  waNotifications: {
    title: 'Notifikasi WhatsApp',
    points: [
      'Dikirim ke grup WhatsApp buatan Anda sendiri lewat akun MiraHub Anda, bukan nomor sistem.',
      'Tiap kiriman memotong kuota WhatsApp MiraHub Anda satu kali.',
      'Default mati sampai grup dipilih dan sakelar dinyalakan.',
      'Pairing nomor WhatsApp Anda sendiri di hub.era5758.biz.id dengan email yang sama seperti akun MiraTrade ini.',
      'Grup tujuan boleh berisi diri sendiri saja. Pastikan nomor MiraHub Anda ada di grup itu.',
      'Ringkasan harian 05.30 WIB: satu pesan sesudah sesi New York berisi bot demo berjalan, order dan hasil demo 24 jam, sinyal scanner, dan EA forward test terbaik/terburuk hari itu.',
      'Bila tidak ada aktivitas demo/scanner, ringkasan tidak dikirim supaya tidak jadi pesan kosong.',
      'Koneksi MiraHub putus? Tekan Hubungkan ulang MiraHub di panel ini — menyambungkan lagi otomatis tanpa tempel API key.',
      'Nomor WhatsApp logout/belum pairing itu beda: pairing ulang nomor Anda di hub.era5758.biz.id, bukan tombol Hubungkan ulang.',
    ],
  },
  waReconnectMiraHub: {
    title: 'Hubungkan Ulang MiraHub',
    points: [
      'Menyambungkan ulang koneksi MiraHub akun Anda otomatis, tanpa menempel API key.',
      'Aman ditekan ulang: akun MiraHub yang sama dipakai lagi, tidak membuat akun dobel, kuota mengikuti paket Anda.',
      'Kalau sesudahnya status belum pairing, pairing nomor WhatsApp Anda sendiri di hub.era5758.biz.id dengan email yang sama.',
      'Kalau gagal, pesan sebabnya tampil di panel ini. Tunggu sebentar lalu tekan lagi.',
    ],
  },
  glossary: {
    title: 'Arti Istilah',
    points: [
      'ATR: ukuran naik-turun harga. Dipakai menentukan jarak stop loss.',
      'ADX: ukuran kekuatan tren. ADX tinggi berarti tren kuat, ADX rendah berarti pasar sideways.',
      'Cooldown: jeda istirahat bot sesudah rugi, supaya tidak langsung entry lagi.',
      'Martingale: menaikkan lot sesudah rugi untuk mengejar balik modal. Di MiraTrade tidak dipakai.',
      'Spread: selisih harga beli dan jual. Spread lebar membuat scalping lebih sulit untung.',
      'SL/TP: stop loss (batas rugi) dan take profit (target untung).',
      'Sideways: harga bergerak datar dalam rentang, tidak tren naik atau turun.',
    ],
  },
  modeRisk: {
    title: 'Mode Demo, Trial & Real',
    points: [
      'Demo memakai uang virtual untuk belajar. Saldo, bot, posisi, dan jurnal yang tampil hanya demo.',
      'Trial adalah akun Exness uang virtual, bukan uang asli. Hasil Trial bukan jaminan hasil real.',
      'Real memakai uang asli di akun Exness Anda. Order bisa untung atau rugi sungguhan, termasuk kehilangan sebagian atau seluruh deposit.',
      'Bila Real belum terhubung/offline, saldo tampil $0.00 atau saldo terakhir yang diketahui. Hubungkan di Akun → Akun Real & API (Lanjutan).',
      'PERINGATAN RISIKO: trading dengan leverage berisiko tinggi dan tidak menjamin profit. Hasil demo bukan jaminan hasil real.',
      'Demo dulu, paham dulu, baru real.',
    ],
  },
  onboarding: {
    title: 'Panduan Cepat Pemula',
    points: [
      '1. Masuk Akun.',
      '2. Coba Bot Demo (saldo virtual $10,000).',
      '3. Daftar Exness lewat tautan mitra dan deposit $100.',
      '4. Hubungkan Exness.',
      'Angka x/4 menunjukkan langkah yang sudah selesai.',
    ],
  },
  signIn: {
    title: 'Masuk ke MiraTrade',
    points: [
      'Masuk dengan Google, atau email + password bila sudah Anda tambahkan di Pengaturan.',
      'Belum punya password? Masuk dengan Google dulu, lalu tambah password di Pengaturan → Keamanan & Password.',
      'Lupa password? Isi email Anda lalu ketuk Lupa password untuk menerima tautan atur ulang.',
      'Terminal AI Grid & EA Scalping dengan proteksi berita otomatis dan sinkronisasi cloud real-time.',
      'Demo dulu, paham dulu, baru real.',
    ],
  },
  executorRisk: {
    title: 'Eksekutor Bot & Total Risiko',
    points: [
      'Hanya satu tab/sesi yang mengeksekusi bot Real pada satu waktu, supaya order tidak dobel. Pending limit dipasang dari tab eksekutor.',
      'Bila eksekutor ada di tab lain, tab yang terlihat mengambil alih otomatis dalam ±10 detik.',
      'Total risiko bot aktif: lot terbesar gabungan semua bot yang jalan, dan perkiraan kerugian maksimum bila semua kena batas rugi.',
      'Bila ada bot tanpa batas rugi per order, perkiraan kerugian maksimum tidak bisa dihitung.',
      'Batas order dan atribusi hasil tetap per bot.',
    ],
  },
  brokerAccount: {
    title: 'Akun Demo & Real',
    points: [
      'Demo & Belajar memakai uang virtual untuk latihan. Akun Demo termasuk kuota akun trading Anda (1 slot).',
      'Halaman mode Real hanya menampilkan saldo, posisi, dan riwayat akun real. Angka demo tidak ditampilkan di sana; kembali ke switch Demo untuk belajar dengan uang virtual.',
      'Akun Standard Real ada di bagian lanjutan di bawah, terpisah agar tidak tercampur dengan demo.',
      'Profil lama Trial Exness adalah uang virtual, bukan Standard, dan tidak lagi didukung: hubungkan akun Standard biasa Real, atau latihan lewat Mode Demo simulasi aplikasi.',
      'Profil lama Standard Cent memakai mata uang USC dan tidak didukung: bot tidak jalan di akun ini. Hubungkan akun Standard biasa Exness.',
      'Panduan mulai: 1) masuk/buat akun MiraTrade, 2) coba bot pertama di Akun Demo, 3) daftar Exness lewat tautan mitra + deposit min. $100, 4) hubungkan Exness & pilih paket.',
      'Tambah akun: login MT5 mudah dengan server Standard biasa (bukan Cent, bukan Trial), ID akun, dan password trading. ID terverifikasi terkunci untuk akun pertama.',
      'Trade Real terkunci sebelum daftar akun Exness baru melalui tautan referral resmi dan deposit pertama minimal $100.',
    ],
  },
  realAccountRisk: {
    title: 'Akun Real & Risiko Broker',
    points: [
      'Bagian lanjutan berisi deposit, verifikasi Exness, kredensial API, rincian akun real, dan log audit. Buka hanya bila sudah paham demo.',
      'PERINGATAN RISIKO: akun real memakai uang asli. Trading forex, komoditas, indeks, dan kripto dengan leverage berisiko tinggi, bisa rugi sebagian atau seluruh deposit, dan hasil demo bukan jaminan hasil real. Jangan deposit atau menghubungkan API sebelum paham cara bot bekerja di demo.',
      'Syarat buka Trade Real: daftar akun Exness baru wajib melalui tautan mitra resmi, lalu deposit pertama minimal $100 ke akun Exness baru Anda.',
      'Ikuti 2 langkah wajib itu untuk membuka Trade Real dan mendapatkan bulan pertama paket Basic seharga Rp49.000 (harga reguler Rp309.000).',
      'Sesudah terverifikasi, akun Exness dan syarat deposit minimal $100 tercatat terverifikasi dan ID akun terkunci agar selalu sama dengan akun yang login.',
      'Admin dapat menghubungkan akun MT5 Standard tanpa deposit $100 dan tanpa referral.',
      'Rincian akun real hanya dari akun broker terhubung; bila offline/belum terhubung angkanya $0, tidak diganti saldo demo.',
      'Log audit mencatat peristiwa perlindungan dan manajemen risiko; pesan tiap peristiwa tampil apa adanya di daftar log.',
    ],
  },
  mt5Connect: {
    title: 'Hubungkan Akun Exness (MT5)',
    points: [
      'Satu jalur koneksi: login MT5 akun Standard Exness via TickerAll.',
      'Akun pertama: ID terverifikasi terkunci, cukup isi server Standard biasa dan Password Trading. Akun tambahan memakai ID-nya sendiri.',
      'Akun Standard Cent dan Trial ditolak/tidak didukung: semua akun broker wajib Standard biasa Real. Latihan lewat Mode Demo simulasi aplikasi.',
      'ID akun terkunci agar sama dengan akun Exness yang login/disetujui.',
      'Password Trading hanya dipakai menyinkronkan terminal MT5 Anda di server dan tidak pernah disimpan di database. Jangan bagikan password ini ke siapa pun.',
      'Pendaftaran akun baru wajib menggunakan tautan mitra resmi Exness yang tampil di formulir.',
      'Penambahan akun trading ke-2 dan seterusnya wajib verifikasi & persetujuan manual Admin sebelum trading real aktif.',
      'Akun baru bisa butuh beberapa menit saat menghubungkan. Jangan tutup halaman ini.',
      'Kuota akun mengikuti paket; bila slot penuh, tingkatkan paket untuk menambah akun.',
    ],
  },
  backtest: {
    title: 'Backtest (Simulasi Riwayat)',
    points: [
      'Simulasi historis bar-by-bar dengan pemodelan spread, Grid Dinamis, dan filter berita, memakai konfigurasi bot yang sedang dipilih.',
      'Hasil backtest bukan janji profit/hasil berikutnya. Kondisi pasar, spread, dan berita ke depan bisa berbeda.',
      'Backtest EA scalping memakai logika sinyal + guardrail yang sama. Filter Mira AI Scanner Pro tidak dinilai ulang karena berita historis tidak tersedia di data candle.',
      'Modal awal, timeframe, dan jumlah bar (candle) menentukan rentang simulasi. Bar lebih banyak = riwayat lebih panjang.',
      'Winrate: persen order menang. Profit factor: total untung dibagi total rugi; di atas 1 berarti untung lebih besar dari rugi pada simulasi itu.',
      'Max drawdown: penurunan saldo terdalam dari puncak. Angka vs adalah pembanding tanpa perlindungan.',
      'Sharpe ratio: hasil dibanding naik-turunnya; makin tinggi makin stabil pada simulasi itu. Total trades: jumlah order simulasi. News spikes avoided: lonjakan berita yang dihindari filter.',
      'Kurva ekuitas: garis hijau dengan perlindungan, garis putus-putus tanpa perlindungan.',
      'Tabel riwayat menampilkan order simulasi tertutup; Export CSV mengunduhnya. Konfigurasi tersimpan dan riwayat backtest cloud ada di bawah.',
    ],
  },
  journalLedger: {
    title: 'Posisi, Level Grid & Jurnal',
    points: [
      'Posisi Terbuka: posisi yang sedang berjalan, lengkap TP/SL dan jaraknya dari entry ($ dan poin) agar bisa dicocokkan dengan MT5/formulir. Belum ada posisi terbuka berarti aktifkan bot atau tunggu harga menyentuh level grid.',
      'Order pending di broker menunggu harga menyentuh levelnya; tampil terpisah dari rencana level grid.',
      'Level grid tiap bot terkunci di anchor siklusnya dan diam menunggu harga menyentuh — tidak mengikuti harga berjalan. Ini rencana tingkat grid, bukan order yang sudah terkirim ke pasar; order pending broker sungguhan tampil di tab Posisi Terbuka dan harganya tidak diubah diam-diam.',
      'Jurnal Hasil demo: catatan order demo tertutup, hasil simulasi uang virtual, bukan janji hasil berikutnya.',
      'Jurnal Hasil real: dari riwayat broker (history deals MT5), satu posisi tertutup satu baris, hasil bersih termasuk swap/komisi. Hasil lalu bukan janji hasil berikutnya.',
      'Bila riwayat broker (MT5) gagal diambil, jurnal real tidak ditampilkan dan angka deteksi aplikasi tidak dipakai agar tidak berbeda dengan MT5. Coba lagi nanti.',
      'Ringkasan 7 hari dan total menghitung semua order; daftar menampilkan 30 order terakhir.',
      'Catatan ganda identik dari salinan lama digabung agar statistik tidak dobel.',
      'Label pemilik menunjukkan bot pemilik order; Tanpa bot (sumber lain) berarti manual/bot lama dan tidak masuk statistik bot aktif. Bot yang sudah dihapus dilabeli apa adanya.',
      'Belum ada order tertutup berarti belum ada hasil tercatat; begitu order selesai, hasilnya masuk jurnal ini.',
    ],
  },
  botProfile: {
    title: 'Kinerja & Perdagangan Bot',
    points: [
      'Label akun menunjukkan bot berjalan di Demo (uang virtual/Belajar) atau Exness Real/Trial; status Berjalan/Jeda mengikuti perlindungan.',
      'Total P/L menggabungkan profit/rugi terealisasi (order tertutup) dan mengambang (posisi terbuka); persennya dibandingkan margin estimasi bot. Angka rincinya tampil di bawah Total P/L.',
      'Winrate dihitung dari riwayat order ditutup: menang dibanding total, selalu baca bersama jumlah menang/kalahnya. Riwayat bukan janji hasil berikutnya.',
      'Grafik Profit bot bertambah otomatis seiring order Take Profit/tutup posisi tercatat; pilih rentang 1h/7h/30h/Semua dan gaya garis/batang.',
      'Tab Buka: posisi terbuka bot ini. Tertunda: rencana level grid menunggu harga. Ditutup: riwayat order tertutup bot ini.',
      'Margin yang digunakan adalah margin posisi terbuka bot ini.',
      'Belum ada posisi terbuka: aktifkan bot atau tunggu harga menyentuh level grid.',
      'Rincian bot untuk mengubah akun eksekusi dan parameter; simpan ke cloud atau hentikan bot dari sana. Target harian bot bisa dinyalakan/dimatikan di Pilihan.',
    ],
  },
  newsProtection: {
    title: 'Perlindungan Berita & Target Harian',
    points: [
      'Perlindungan memantau kalender ekonomi: saat rilis berdampak tinggi/menengah dekat, entry bisa dikunci otomatis sampai jendela berita lewat.',
      'Status menunjukkan perlindungan siaga, terkunci, pasar tutup (hanya crypto 24/7 yang buka), atau target akun tercapai.',
      'Target Akun Harian berlaku khusus akun yang tampil (Demo/Real) dan bot aktif di akun itu; target tiap bot tetap dihitung terpisah.',
      'Target bisa dalam $ atau % dari saldo akun; tombol mengikuti jumlah target bot menyamakan target akun dengan total target bot aktif.',
      'Bila target tercapai, bot akun itu jeda. Angka dalam kurung adalah hasil terealisasi hari ini dibanding target.',
      'Kalender ekonomi (Lanjutan) menampilkan rilis berdampak berikutnya beserta jam dan sisa waktunya; Tidak ada rilis berdampak dekat berarti tidak ada rilis berdampak tinggi/menengah dalam waktu dekat.',
      'Tombol Uji Jeda Berita menyalakan/mematikan simulasi kondisi berita untuk latihan, bukan berita sungguhan.',
    ],
  },
  aiAnalyst: {
    title: 'Analisis Pasar AI',
    points: [
      'Evaluasi rezim volatilitas, level likuiditas, dan optimasi jarak grid presisi untuk simbol/timeframe yang dipilih.',
      'Tekan Jalankan Analisis AI Sekarang untuk memindai kondisi XAUUSD atau Crypto secara real-time. Tiap analisis memakai kuota Agen AI; bila kuota habis, tingkatkan paket untuk kuota lebih besar.',
      'Matriks teknis: harga, RSI (momentum), ATR (naik-turun harga), EMA 20/50 (rata-rata tren), dan spread saat ini.',
      'Hasil berisi rezim pasar, tingkat keyakinan (confidence), kewaspadaan berita, ringkasan, dan peringatan risiko. Ini bahan pertimbangan, bukan janji hasil.',
      'Support/resistance adalah level harga penting terdekat di bawah/atas harga.',
      'Optimasi Grid AI menyarankan arah, grid dinamis aktif/tidak, jarak grid, dan take profit. Tombol Terapkan Rekomendasi ke Grid memakai saran itu ke konfigurasi; tinjau dulu sebelum menjalankan bot, apalagi di Real.',
    ],
  },
  settingsGeneral: {
    title: 'Pengaturan',
    points: [
      'Sesuaikan akun, tema, bahasa, suara notifikasi, dan paket Anda di halaman ini.',
      'Kartu akun menampilkan nama/email dan statusnya: terhubung ke Cloud Firestore, atau penyimpanan lokal perangkat bila masuk sebagai tamu.',
      'Tombol di kartu akun untuk masuk dengan Google atau keluar dari akun.',
      'Tiap kartu di bawah punya tanda tanya (?) sendiri: Keamanan & Password, Preferensi, Notifikasi WhatsApp, Suara Take Profit, Ekspor CSV, Paket, dan Install HP.',
    ],
  },
  settingsPreferences: {
    title: 'Preferensi Tampilan & Notifikasi',
    points: [
      'Mode Gelap / Terang dan Bahasa (Indonesia/English) diganti lewat tombol di barisnya.',
      'Notifikasi Browser / HP: peringatan sistem saat order tertutup waktu aplikasi diminimize atau di latar belakang.',
      'Kirim notifikasi uji membuktikan push benar-benar masuk di luar aplikasi, tanpa menunggu order tertutup.',
      'Syarat uji push: sakelar Notifikasi Browser / HP menyala, izin notifikasi MiraTrade aktif di pengaturan HP/browser, dan Anda sudah masuk dengan Google supaya perangkat ini terdaftar ke akun Anda.',
      'Hasil uji menampilkan jumlah perangkat terdaftar, terkirim, gagal, dan kedaluwarsa bila dilaporkan server.',
      'Tur Panduan adalah pengenalan aplikasi langkah demi langkah untuk pemula.',
    ],
  },
  settingsSound: {
    title: 'Suara Kustom Take Profit',
    points: [
      'Pilih jenis audio notifikasi yang diputar saat posisi Take Profit (TP) tercapai.',
      'Sakelar Aktif/Mati menyalakan atau mematikan suara order. Dropdown memilih suaranya, tombol Putar memutar contoh suara terpilih.',
      'Keterangan singkat suara terpilih tampil di bawah dropdown.',
      'Audio kustom adalah file unggahan Anda sendiri, diputar otomatis saat Take Profit tercapai.',
      'Unggah file audio MP3/WAV (juga OGG/M4A) maksimal 512 KB agar tersimpan ringan di perangkat.',
      'Audio kustom yang tersimpan bisa dihapus lewat tombol Hapus.',
    ],
  },
  settingsExport: {
    title: 'Ekspor Riwayat Trading (CSV)',
    points: [
      'Unduh seluruh riwayat posisi tertutup (Closed Trades) sebagai file CSV untuk audit dan dibuka di Excel.',
      'Angka Total Order, Net P&L, dan Win Rate mengikuti filter instrumen yang dipilih.',
      'Filter bisa Semua Instrumen atau satu simbol; tombol ekspor menampilkan jumlah order yang akan diunduh.',
      'Isi file: ID, Bot ID, Symbol, Side, Lot, Entry Price, Exit Price, Net PnL (USD), Grid Level, Opened At, Closed At, dan Reason.',
      'Bila belum ada posisi tertutup, tombol ekspor tidak aktif.',
    ],
  },
  settingsPlan: {
    title: 'Paket Langganan & Masa Berlaku',
    points: [
      'Kartu ini menampilkan nama paket, siklus 1 bulan atau 12 bulan, dan sisa masa berlakunya.',
      'Masa berlaku mulai dihitung saat tersambung ke akun live pertama kali; tanggal mulainya tampil di kartu bila sudah berjalan.',
      'Bila masa berlaku habis: bot berhenti, pending order bot dibatalkan, dan koneksi Exness di TickerAll diputus.',
      'Posisi yang sedang terbuka tidak ditutup paksa saat paket habis.',
      'Sesudah habis, perpanjang paket lalu tekan Reconnect Broker; profil akun Anda tetap tersimpan.',
      'Tombol upgrade/perpanjang membuka pilihan paket dan pembayaran QRIS.',
    ],
  },
  settingsSystem: {
    title: 'Sistem MiraTrade',
    points: [
      'MiraTrade AI SaaS v2.5 (Exness MT5 Cloud).',
      'Sistem perlindungan cerdas, anti lonjakan berita (news blackout), dan eksekusi MT5 Exness aktif.',
    ],
  },
  passwordSecurity: {
    title: 'Keamanan & Password',
    points: [
      'Jangan bagikan password ke siapa pun.',
      'Metode masuk saat ini dan alamat email akun tampil di kartu ini.',
      'Akun Google yang belum punya password bisa ditambah password agar bisa masuk juga dengan email + password ke akun yang sama. Email tidak diganti, dan masuk dengan Google tetap bisa.',
      'Akun yang belum punya password dan tidak terhubung ke Google, atau tidak punya alamat email, belum bisa ditambah password dari sini. Hubungi dukungan.',
      'Ubah password meminta konfirmasi identitas dulu: password lama, atau akun Google bila akun terhubung ke Google.',
      'Saat menyimpan dengan konfirmasi Google, Anda akan diminta konfirmasi akun Google sekali lagi.',
      'Password baru minimal 8 karakter, konfirmasi harus sama, dan harus berbeda dari password lama.',
      'Sesudah password diubah, perangkat ini tetap masuk; perangkat lain mungkin diminta masuk ulang.',
      'Password hanya diproses layanan masuk yang aman, tidak disimpan dan tidak dicatat di server MiraTrade.',
    ],
  },
  usagePlan: {
    title: 'Paket & Kuota',
    points: [
      'Di sini Anda mengelola kuota akun pedagang, bot aktif, penggunaan Agen AI, dan akses bot GRID.',
      'Siklus bisa 1 bulan atau 12 bulan; harga per bulan dan total bayar 12 bulan tampil di tiap kartu paket.',
      'Meter penggunaan saat ini menampilkan akun pedagang terpakai, bot aktif, dan penggunaan Agen AI dibanding batas paket Anda.',
      'Akun Demo termasuk dalam kuota akun trading Anda (memakai 1 slot). Rincian demo + real tiap paket tampil di kartu paket.',
      'Masa berlaku mulai dihitung saat tersambung ke akun live pertama kali.',
      'Bila masa berlaku habis: bot berhenti, pending order bot dibatalkan, dan koneksi Exness di TickerAll diputus. Posisi terbuka tidak ditutup paksa.',
      'Sesudah habis, perpanjang paket lalu tekan Reconnect Broker; profil akun tetap tersimpan.',
      'Tiap kartu paket menampilkan harga, jumlah akun, bot aktif, Agen AI, konfirmasi entry bot kustom, strategi tersimpan + riwayat win rate, akses bot GRID, dan koneksi MT5 Standard Exness.',
      'Promo Basic pengguna baru Rp49.000 satu kali bulan pertama (1 demo + 1 real). Sesudahnya lanjut Basic reguler Rp309.000/bulan, bisa diperpanjang.',
      'Pendaftaran akun baru wajib menggunakan tautan resmi Exness di bagian bawah halaman ini.',
    ],
  },
  usagePlanPayment: {
    title: 'Pembayaran QRIS',
    points: [
      'Panel tagihan menampilkan paket, siklus, ID dan Ref transaksi, nominal, status, dan batas berlaku QRIS.',
      'Scan kode QR dengan aplikasi pembayaran apa pun dan bayar persis nominal yang tampil, termasuk kode uniknya.',
      'Nominal yang berbeda tidak terdeteksi otomatis, jadi jangan dibulatkan.',
      'Pembayaran QRIS masuk langsung ke GoPay Merchant MiraTrade; paket aktif otomatis setelah mutasi terdeteksi.',
      'Tombol Cek Status Pembayaran memeriksa status secara manual. Tombol Tutup hanya menyembunyikan panel tagihan.',
      'Riwayat Tagihan Langganan menampilkan tanggal, ID, nominal, dan status tiap tagihan. Tagihan yang masih menunggu bisa dibayar atau dicek dari riwayat itu.',
      'Ada pertanyaan seputar transaksi? Gunakan tombol Chat Mira Hub di WhatsApp bila tampil, dan baca Kebijakan Privasi di tautan bawah halaman.',
    ],
  },
  miraAssistant: {
    title: 'Asisten Mira AI',
    points: [
      'Halo, saya Mira, AI quant kamu. Minta saya buatkan indikator/strategi Pine Script (mis. Ichimoku gold M5), draf bot custom, atau analisis backtest.',
      'Saya juga bisa membantu menjawab soal fitur dan paket, membaca ringkasan akunmu, dan mengusulkan pengaturan bot GRID.',
      'Asisten Mira tersedia di paket Advanced (500 balasan/bulan) dan Pro (2.000 balasan/bulan). Paket Basic, termasuk masa promo, belum termasuk. Sisa kuota bulan ini tampil di atas dan ditegakkan server.',
      'Usulan pengaturan dan draf bot hanya diterapkan sesudah kamu menekan Setujui. Usulan masuk ke draf konfigurasi bot, bukan bot yang sedang jalan, dan bukan eksekusi order.',
      'Draf bot yang disetujui tersimpan di Robot Saya (Baru dari Asisten Mira). Periksa dulu, lalu aktifkan mode Belajar/demo.',
      'Histori chat tersimpan dan bisa dihapus lewat tombol tong sampah di atas.',
      'Bila tampil belum aktif di server, artinya env OPENAI_API_KEY belum diisi pengelola di Railway.',
      'Mira membantu edukasi & pengaturan. Bukan saran investasi, bukan janji profit — demo dulu, paham dulu, baru real.',
    ],
  },
  pwaInstall: {
    title: 'Pasang MiraTrade di HP',
    points: [
      'Aplikasi HP (PWA) memberi akses cepat layar penuh langsung dari beranda HP Anda.',
      'Bila tombol Install tampil, satu ketukan lagi MiraTrade terpasang di layar utama dan terbuka layar penuh.',
      'Cara manual di Chrome/Android: buka menu browser (⋮) lalu pilih "Tambahkan ke layar utama / Install app".',
      'Di iPhone/iPad: ketuk tombol Bagikan (Share) di bilah Safari, gulir ke bawah, lalu pilih "Tambah ke Layar Utama (Add to Home Screen)".',
      'Bila MiraTrade sudah terpasang, kartu dan tombol install tidak ditampilkan lagi.',
    ],
  },
  botRiskSummary: {
    title: 'Total Risiko Bot',
    points: [
      'Angka di banner adalah lot terbesar yang bisa terbuka sekaligus, jumlah order maksimum, dan lot per order.',
      'GRID membuka dua sisi (beli dan jual) di tiap tingkat, jadi order maksimum = 2 × jumlah tingkat. CUSTOM: lot dasar × maks posisi.',
      'Perkiraan rugi maks adalah SL $ per order dikali jumlah order maksimum, bila semua order kena batas rugi. Ini perkiraan, hasil nyata bisa berbeda.',
      'Bila SL per order nonaktif ($0), kerugian tidak dibatasi SL order; hanya pengaman SL ekuitas yang membatasi.',
      'Lot dasar adalah ukuran awal. Pada GRID yang dipertaruhkan per tingkat adalah lot order per tingkat.',
      'EA Scalping: maksimal 1 posisi, SL wajib dari ATR dan TP dalam R dihitung saat sinyal muncul; nilai risiko pastinya tampil di pop-up scanner/jurnal. Tanpa martingale.',
      'Mode Demo memakai uang virtual. Mode Real memakai uang asli, jadi baca angka risiko ini sebelum mengaktifkan bot.',
    ],
  },
  botMainSettings: {
    title: 'Pengaturan Utama Bot',
    points: [
      'Pilih jenis bot (GRID, EA Scalping, atau CUSTOM), pair, dan nama bot di bagian ini.',
      'Bot memeriksa harga tiap beberapa detik untuk membuka/menutup order.',
      'Timeframe bot menentukan dua hal: jarak grid/TP/SL (dihitung dari volatilitas/ATR timeframe ini) dan candle yang dibaca untuk sinyal masuk, termasuk indikator kustom Anda.',
      'ATR adalah ukuran naik-turun harga. Angka ATR pair dan timeframe bot tampil di bawah pilihan timeframe.',
      'TF kecil (M5): grid rapat, order lebih sering. TF besar (H4): grid lebar, order lebih jarang.',
      'Timeframe chart bebas diganti dan tidak mengubah bot ini. Sinyal masuk membaca candle timeframe bot, terpisah dari timeframe chart.',
      'Ganti timeframe menghitung ulang jarak grid dari ATR timeframe baru, dibatasi minimum/maksimum per pair. Bila candle belum cukup, jarak tidak diubah.',
      'M1 (1 menit) paling berisik: sinyal mudah berubah dan order bisa sangat sering. Jarak grid tetap dibatasi minimum per pair, tapi untuk belajar biasanya M5–M15 lebih tenang.',
      'Arah GRID — Pembalikan: bot membuka order melawan gerakan harga, berharap harga berbalik. Searah: mengikuti arah tren. Dua Arah: bisa beli dan jual. Pemula biasanya mulai dari Pembalikan.',
      'Lot adalah ukuran order. Makin besar lot, makin besar untung/rugi per gerakan harga. Pemula cukup 0,01. Nilai TP $ per order tampil di kartu Pengaturan TP & SL.',
      'Preset strategi mengisi semua pengaturan sekaligus: Konservatif paling pelan dan kecil risikonya, Optimal di tengah, Agresif paling cepat dan besar risikonya. Kustom berarti Anda mengatur sendiri.',
      'Maks posisi (CUSTOM) membatasi berapa posisi boleh terbuka bersamaan.',
      'Analisa bot menunjukkan keadaan bot saat ini. Skor Konfluensi (kadang disebut Skor AI) adalah nilai 0–100 seberapa banyak indikator yang searah.',
      'Persen pada sinyal, misalnya SELL (58%), adalah skor yang sama, bukan peluang menang 58%. Bot baru membuka order bila skor mencapai syaratnya; skor dan syarat tampil di Analisa rinci.',
    ],
  },
  gridForm: {
    title: 'Pengaturan Bot GRID',
    points: [
      'Bot GRID menyiapkan order bertahap di level-level harga dari titik tengah: level beli dan level jual.',
      'Risiko utama GRID adalah tren kuat satu arah: harga terus bergerak, banyak level terbuka, dan kerugian mengambang membesar. GRID paling nyaman saat harga bolak-balik dalam rentang.',
      'Grid Dinamis: bila aktif, jarak antar tingkat menyesuaikan volatilitas pasar. Pasar bergerak liar, jarak dilebarkan; pasar tenang, jarak dipersempit.',
      'Tingkat Grid adalah berapa lapis order yang disiapkan bot. Makin banyak tingkat, makin besar modal yang terpakai dan risikonya. Karena dua sisi, order maksimum = 2 × tingkat.',
      'Order per Tingkat adalah ukuran lot tiap lapis order grid, sama untuk semua tingkat. Total lot terbesar tampil di banner Total Risiko.',
      'Jarak Grid adalah jarak harga antar tingkat order dalam poin: order berikutnya dibuka setelah harga bergerak sejauh itu. Nilai $ per order tampil di bawah isiannya.',
      'SL Ekuitas (%) adalah pengaman terakhir: bila kerugian mengambang mencapai persen itu dari saldo (nilai $ tampil di bawah isiannya), bot menutup posisi untuk membatasi kerugian.',
      'Uji dulu di demo (Belajar) sebelum memakai uang asli. Riwayat bukan janji hasil.',
    ],
  },
  customForm: {
    title: 'Aturan Bot CUSTOM',
    points: [
      'Bot CUSTOM membuka entry saat Indikator 1 (cepat/sinyal) berpotongan dengan Indikator 2 (pembanding) pada candle tertutup.',
      'Potong ke atas = BUY, potong ke bawah = SELL, mengikuti Arah Eksekusi Perpotongan: 2 Arah, Hanya BUY, atau Hanya SELL.',
      'Template Cepat Indikator mengisi pasangan indikator sekali ketuk, misalnya EMA 9 × EMA 21, MACD × Signal, Ichimoku Tenkan × Kijun, Stochastic %K × %D, Harga × Supertrend.',
      'Periode adalah jumlah candle hitungan indikator. Periode kecil lebih cepat bereaksi tapi lebih berisik; periode besar lebih lambat dan halus.',
      'RSI memakai batas level: beli jika RSI di bawah batas oversold, jual jika RSI di atas batas overbought (template bawaan 30/70).',
      'MACD otomatis berpotongan dengan garis MACD Signal (9).',
      'Pratinjau Sinyal menunjukkan nilai indikator dan bias/sinyal dari candle tertutup terakhir. Sinyal bisa tertahan konfirmasi bila syarat konfirmasi entry belum terpenuhi.',
      'SL Ekuitas (%) adalah pengaman terakhir: bila kerugian mengambang mencapai persen itu dari saldo (nilai $ tampil di bawah isiannya), bot menutup posisi untuk membatasi kerugian.',
      'Lot dasar dan maks posisi diatur di Pengaturan Utama. Uji dulu di demo; perpotongan indikator bukan janji hasil.',
    ],
  },
  botTpSl: {
    title: 'Pengaturan TP & SL',
    points: [
      'Isi TP/SL dalam mata uang akun ($) per order. Poin di bawahnya mengikuti otomatis; mengubah lot mengubah nilai uangnya, jarak harga tetap.',
      'Nilai $ ini sama untuk setiap order: jarak harga TP/SL disesuaikan lot order itu dan dihitung dari harga entry aktual di broker.',
      'Take Profit (TP) adalah target untung per order: order ditutup otomatis saat untungnya mencapai sekitar nilai $ itu.',
      'Stop Loss (SL) adalah batas rugi per order: order ditutup otomatis saat ruginya mencapai sekitar nilai $ itu, supaya rugi tidak membesar.',
      'SL $0 berarti nonaktif: order tidak ditutup otomatis saat rugi, hanya pengaman SL ekuitas yang membatasi. Untuk pemula, SL sebaiknya selalu menyala.',
      'Tombol Sesuaikan Pair menghitung jarak grid dan batas spread dari ATR timeframe bot, dibatasi minimum/maksimum per pair. Isian TP/SL $ Anda tidak ditimpa.',
    ],
  },
  botTradeFilters: {
    title: 'Filter Perdagangan',
    points: [
      'Sistem Perlindungan Cerdas adalah sakelar utama filter di kartu ini. Bila mati, filter berita dan jendela tanpa perdagangan tidak berjalan.',
      'Berita berdampak tinggi/menengah: bot menjeda membuka order baru selama menit sebelum dan sesudah berita besar, sesuai isian m / m.',
      'Jendela Tanpa Perdagangan menjeda order baru pada jendela menit sebelum/sesudah yang diatur.',
      'Batas Drawdown Harian (%) membatasi penurunan harian yang ditoleransi bot sebelum berhenti membuka order baru.',
      'Batas Spread Maksimal (poin): bila spread melewati batas ini, bot jeda membuka order baru. Spread adalah selisih harga beli dan jual.',
      'Target Harian bisa diisi dalam $ atau % dari saldo. Konversi % ke $ tampil di bawah isiannya.',
      'Bot otomatis No Trade setelah target harian tercapai, hingga hari berganti atau target diubah/dimatikan. Status tercapai tampil di kartu target.',
    ],
  },
  strategyLibrary: {
    title: 'Perpustakaan Strategi Kustom',
    points: [
      'Paket Basic memakai 1 aturan entry. Advanced bisa menyimpan 5 strategi kustom dan menambah sampai 2 konfirmasi entry; Pro 25 strategi dan sampai 4 konfirmasi.',
      'Atur bot kustom di formulir, beri nama, lalu Simpan Strategi. Strategi tersimpan per pengguna di cloud dengan salinan di perangkat ini.',
      'Tombol Muat memasukkan strategi ke formulir. Periksa lot dan pengaman dulu, lalu aktifkan botnya sendiri; bot tidak langsung berjalan.',
      'Riwayat win rate tiap strategi tercatat dari jurnal order demo strategi itu, dan strategi yang dimuat ulang melanjutkan riwayatnya.',
      'Win rate adalah riwayat demo, bukan janji hasil. Selalu lihat jumlah ordernya: 100% dari 3 order belum membuktikan apa-apa.',
      'Bila perpustakaan penuh, hapus satu strategi dulu, atau naik ke Pro untuk 25 strategi.',
      'Bila salinan cloud gagal, strategi tetap tersimpan di perangkat ini; periksa koneksi atau firestore.rules.',
      'Bila strategi punya konfirmasi lebih banyak dari paket Anda, hanya konfirmasi pertama sesuai kuota yang dipakai di formulir; bot aktif lama tidak diubah.',
      'Menghapus strategi tidak menghapus jurnal order lamanya.',
    ],
  },
  confirmationEditor: {
    title: 'Konfirmasi Entry',
    points: [
      'Entry hanya dibuka bila aturan utama terpicu DAN semua konfirmasi arah itu terpenuhi pada candle tertutup yang sama.',
      'Bila konfirmasi belum terpenuhi saat perpotongan terjadi, entry dilewati, tidak ditunda.',
      'Contoh: EMA 20×50 hanya entry beli bila RSI > 50.',
      'Paket Basic memakai 1 aturan entry saja. Advanced bisa menambah sampai 2 konfirmasi, Pro sampai 4.',
      'Tombol cepat menambah konfirmasi umum, misalnya RSI > 50 (beli), Harga > EMA 200 (beli), Harga > Kumo Ichimoku (beli), MACD > Signal.',
      'Tiap konfirmasi bisa berlaku untuk entry beli, entry jual, atau keduanya, dan dibandingkan ke nilai tetap atau indikator lain.',
      'Status Terpenuhi/Belum menunjukkan keadaan konfirmasi pada candle tertutup terakhir.',
      'Konfirmasi dari paket sebelumnya yang melebihi kuota tetap dipakai dan bot aktif tidak dimatikan; hapus sampai batas paket Anda untuk menambah yang baru.',
    ],
  },
  botChartPreview: {
    title: 'Cuplikan Chart Bot',
    points: [
      'Cuplikan ini memakai candle pair dan timeframe bot yang sedang dipilih, dari data yang sama dengan sinyal bot, bukan data karangan.',
      'GRID: garis hijau adalah level beli dan garis merah muda level jual yang akan dipasang dari titik tengah.',
      'Garis putus-putus TP/SL menunjukkan target untung dan batas rugi level terdekat; jaraknya sama untuk semua level. Jarak antar level dalam poin tampil di bawah chart.',
      'Titik tengah bisa bergeser sedikit mengikuti harga saat bot diaktifkan.',
      'Bila jarak grid/TP belum valid, garis level tidak digambar.',
      'CUSTOM: garis oranye adalah Indikator 1 dan garis biru Indikator 2 (atau Signal(9) untuk MACD). Lingkaran menandai perpotongan terakhir yang dibaca bot pada candle tertutup.',
      'Indikator osilator seperti RSI/MACD digambar di panel kecil bawah, bukan di skala harga.',
      'Garis putus-putus berwarna adalah indikator konfirmasi entry; status terpenuhi/belumnya pada candle tertutup terakhir tampil di bawah chart.',
      'EA Scalping: teks di bawah chart adalah sinyal pada candle tertutup terakhir. Bila belum ada sinyal, garis Entry/SL/TP hanya pratinjau hipotetis dari harga terakhir dan ATR, bukan sinyal aktif.',
      'Cuplikan chart adalah pratinjau pengaturan, bukan janji hasil.',
    ],
  },
  daytrade: {
    title: 'Mira DayTrade',
    points: [
      'Mode ketiga MiraTrade: 1–3 rencana berkualitas per sesi, manusia yang memutuskan. Bukan bot: eksekusi demo/real hanya sesudah approval Anda per rencana (Advanced & Pro; Basic Analisis Live + jurnal).',
      'Lot dihitung dari max loss: Anda menentukan batas rugi per trade (maks 1% ekuitas rencana), lot menyesuaikan jarak stop loss. Badge dan ekuitas DayTrade mengikuti akun aktif di panel atas (demo/Trial atau real terverifikasi); mode Real dengan akun Trial tetap tampil demo, dan ekuitas bisa diedit manual untuk simulasi dengan penanda.',
      'Pair populer: XAUUSD, BTCUSD (24 jam, flat-by pilihan Anda), EURUSD, GBPUSD, USDJPY, AUDUSD. Lot dihitung dari spesifikasi kontrak tiap pair; candle analisis/Time Machine wajib candle broker Exness via TickerAll dari akun terhubung Anda; tanpa akun terhubung analisis ditahan. Duplikat arah berlaku per pair.',
      'Risk gate memeriksa SL, reward:risk minimal 1,2, jumlah rencana hari ini, duplikat arah, batas rugi harian, total risiko EA+GRID+DayTrade, jendela sesi, spread, dan berita besar. BLOCK berarti rencana ditahan beserta alasannya.',
      'Semua rencana tersimpan di jurnal, termasuk yang ditahan, supaya disiplin bisa dinilai dari data.',
      'Label jurnal: "Tidak diambil" dan BLOCK berarti tidak dieksekusi; "Rencana tersimpan" berarti lolos risk gate tetapi belum dieksekusi; "Dieksekusi · akun demo/real" berarti order sudah terkirim ke akun Exness sesuai labelnya — real berarti uang asli. Rencana tidak diambil tetap tercatat untuk evaluasi, tidak memblokir rencana baru searah, tidak memakan kuota harian, dan bisa dihapus bila trader mau; rencana BLOCK juga bisa dihapus, rencana yang diambil/selesai/tereksekusi tidak.',
      'Eksekusi demo/real (Advanced & Pro): tombol di tab Jurnal pada rencana PASS tersimpan, pilih akun tujuan Demo (default) atau Real, dialog menyebut arah, setup, entry, SL, TP, lot, max rugi $ dan % ekuitas. Target Real berlabel merah AKUN REAL — uang asli dan wajib centang persetujuan risiko sebelum tombol aktif. Tanpa konfirmasi itu tidak ada order. Server memeriksa ulang paket, risk gate, harga segar, dan klasifikasi akun (demo/TRIAL untuk demo; Standard real terverifikasi untuk real; Cent/tak terverifikasi ditolak), satu rencana hanya dieksekusi sekali, tidak ada eksekusi otomatis.',
      'Sesudah eksekusi berhasil, snapshot chart + rencana dikirim satu pesan gambar+caption ke grup WhatsApp buatan Anda sendiri dari nomor MiraHub Anda (bila notifikasi grup aktif), memotong kuota WA Anda. Belum memilih grup = status jujur belum terkirim di jurnal.',
      'Edukasi, demo, dan real dengan risiko uang asli. Bukan saran investasi dan bukan janji profit; demo dulu, paham dulu, baru real.',
    ],
  },
  analisislive: {
    title: 'Mira Analisis Live',
    points: [
      'Mira membaca candle M5 XAUUSD (konteks M15/H1), menggambar swing, trendline, support/resistance, Fibonacci, dan pola hanya bila memenuhi aturan terukur — lalu menyusun kartu rencana otomatis yang tetap bisa Anda edit manual.',
      'Animasi bertahap adalah penyajian hasil analisis nyata, bukan AI menggambar bebas. Jam data analisis selalu tampil; harga basi ditolak.',
      'Bila tidak ada setup yang memenuhi aturan, Mira jujur bilang belum ada setup dan tidak memaksa rencana.',
      'Arah BUY/SELL + setup kartu rencana selalu mengikuti hasil analisis pair terpilih, termasuk saat rencana ditahan karena sesi tutup atau melawan bias H1 (entry/SL/TP hanya pratinjau, simpan tetap diblokir risk gate). Tanpa setup, kartu hanya condong bias H1/M15/M5 tanpa entry karangan. Mengubah arah/setup manual ditandai, analisis berikutnya menyinkronkan ulang.',
      'Skor pola adalah skor kualitas aturan, bukan peluang menang. Edukasi dan demo, bukan saran investasi.',
    ],
  },
  timemachine: {
    title: 'Mira Time Machine (Advanced & Pro)',
    points: [
      'Paket Advanced & Pro (Basic melihat teaser terkunci). Rencana Anda di-replay 10.000 kali memakai candle M5 emas sesi yang sama dari data historis yang tersimpan di server.',
      'Hasilnya peluang TP kena duluan, SL kena duluan, atau belum kena sampai jam flat-by, plus rata-rata R dan historis asli setup yang sama.',
      'Satu candle menyentuh TP dan SL sekaligus dihitung SL duluan, dan spread dipotong dari hasil — sengaja konservatif.',
      'Seed ditampilkan supaya hasil yang sama bisa diulang persis. Rencana berubah, hasil dihitung ulang.',
      'Ini simulasi dari masa lalu, bukan prediksi. Berita besar bisa membuat pasar bergerak di luar semua replay.',
    ],
  },
};

export function eaHelpTopic(input: {
  name: string;
  sessionLabel: string;
  description: string;
  howItWorks: string;
  weakness: string;
  indicatorLabel: string;
  slAtrMult: number;
  tpR: number;
  maxTradesPerDay: number;
  maxPositions: number;
  isGridMicro?: boolean;
}): HelpTopic {
  return {
    title: input.name,
    points: [
      `Sesi terbaik: ${input.sessionLabel}.`,
      input.description,
      `Cara kerja: ${input.howItWorks}`,
      `Kelemahan: ${input.weakness}`,
      `Indikator: ${input.indicatorLabel}. SL ${input.slAtrMult}×ATR, TP ${input.tpR}R, maks ${input.maxTradesPerDay} ${input.isGridMicro ? 'siklus' : 'trade'}/hari, maks ${input.maxPositions} posisi.`,
      ...(input.isGridMicro
        ? [
            'Lot tiap level selalu sama, tanpa martingale. SL keseluruhan menutup semua level sekaligus.',
            'Riwayat demo GRID Micro: data belum cukup, belum ada klaim winrate/profit.',
          ]
        : []),
      'Uji dulu di demo (Belajar). Riwayat bukan janji hasil.',
    ],
  };
}

export function presetHelpTopic(input: {
  name: string;
  eaName: string;
  symbol: string;
  timeframe: string;
  sessionWibLabel: string;
  marketCharacter: string;
  turnOffWhen: string;
  baseVolumeLot: number;
  maxDailyDrawdownPct: number;
  maxSpreadPoints: number;
}): HelpTopic {
  return {
    title: input.name,
    points: [
      `EA ${input.eaName} · ${input.symbol} ${input.timeframe} · sesi ${input.sessionWibLabel}.`,
      `Cocok saat: ${input.marketCharacter}`,
      `Sebaiknya mati saat: ${input.turnOffWhen}`,
      `Lot bawaan ${input.baseVolumeLot}, batas rugi harian ${input.maxDailyDrawdownPct}%, spread maks ${input.maxSpreadPoints} poin.`,
      'Satu klik hanya mengisi formulir demo. Bot tidak langsung berjalan.',
    ],
  };
}
