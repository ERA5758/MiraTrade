// Konten bantuan terpusat untuk pola UI bersih MiraTrade.
// Tulisan panjang tinggal di sini dan tampil lewat pop-up tanda tanya (?),
// layar utama hanya judul, angka, status, dan tombol aksi.
// Bahasa sederhana untuk pemula; pola ini mudah disalin ke aplikasi lain.

export interface HelpTopic {
  title: string;
  points: string[];
}

export const HELP_TOPICS: Record<string, HelpTopic> = {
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
