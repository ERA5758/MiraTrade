# Engine Demo di Server (24 Jam)

Bot demo sekarang berjalan di server Railway, bukan di browser. Order demo
terbuka/tertutup (layer grid, TP/SL) walau aplikasi ditutup, dan Web Push
dikirim saat order demo tertutup.

## Cara kerja

- `server/demoEngine.ts` menjalankan aturan yang sama persis dengan engine
  client lama: analisa entry, proyeksi layer grid, smart protection, dan
  hitung PnL diimpor dari modul murni yang sama
  (`src/engine/gridEngine.ts`, `src/engine/indicators.ts`,
  `src/utils/marketHours.ts`). Cooldown sama: siklus 60 dtk, layer grid
  45 dtk, custom 30 dtk.
- Tick server tiap 3 detik untuk simbol bot/posisi demo yang aktif, memakai
  sumber harga yang sama dengan aplikasi (`/api/market/quotes` internal:
  Binance untuk kripto, Yahoo untuk non-kripto, fallback yang sama),
  candle yang sama, dan kalender news yang sama.
- Client tidak lagi mengeksekusi order demo sendiri (menghindari dobel).
  Aplikasi membaca state demo dari server tiap 5 detik; chart/posisi tetap
  tampil seperti sebelumnya.
- Batas hari untuk target harian/drawdown memakai tengah malam
  Asia/Jakarta (sebelumnya tengah malam perangkat pengguna).
- Timeframe candle yang dipakai bot demo adalah timeframe yang aktif di
  aplikasi saat bot dimulai/diubah.

## Syarat Railway (wajib)

1. **Attach Volume** ke service ini (Railway → service → Volumes). Tanpa
   volume, state demo tersimpan di disk ephemeral dan **hilang saat
   redeploy** (bot demo pengguna terhapus). Server mencetak peringatan
   `WARNING: no Railway Volume detected` di log bila volume belum terpasang.
   Railway otomatis menyediakan env `RAILWAY_VOLUME_MOUNT_PATH`; tidak perlu
   env baru. Alternatif: set `DEMO_ENGINE_DATA_DIR` ke path volume.
2. **Replicas = 1**. Engine memakai kunci leader (file lock + heartbeat)
   supaya hanya satu instance yang mengeksekusi order, tetapi volume Railway
   tidak dibagi antar-replica, jadi tetap wajib 1 replica.
3. Env Web Push yang sudah ada tetap dipakai: `VAPID_PUBLIC_KEY`,
   `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`. Subscription push sekarang juga
   disimpan di volume bersama state demo, jadi push tetap terkirim setelah
   server restart walau aplikasi belum dibuka lagi.

State tersimpan sebagai satu file JSON (`demo-engine-state.json`) di volume,
ditulis atomik (tmp + rename) setiap order terbuka/tertutup atau setting
berubah. Restart server tidak menghapus bot/posisi/saldo demo.

## Migrasi pengguna lama

Saat pengguna pertama kali membuka aplikasi versi ini, saldo, bot demo,
posisi terbuka, riwayat, dan target harian demo dari perangkat + Firestore
digabung lalu dikirim sekali ke server (`POST /api/demo/migrate`). Setelah
itu server adalah sumber kebenaran; migrasi kedua dari perangkat lain
diabaikan (tidak menimpa state server). Posisi demo yang sedang terbuka
lanjut dari anchor grid yang sama. Salinan demo lama di Firestore tidak
lagi diperbarui dan tidak dipakai lagi.

Catatan: bila pengguna membuka aplikasi versi lama di perangkat lain setelah
migrasi, versi lama itu masih mengeksekusi demo secara lokal dan bisa
bertabrakan dengan server. Gunakan versi terbaru di semua perangkat.

## API (auth: Firebase ID token, sama seperti endpoint lain)

- `GET /api/demo/state` — state demo pengguna (saldo, bot, posisi, riwayat)
- `POST /api/demo/migrate` — migrasi sekali dari state lokal lama
- `POST /api/demo/bots` — mulai/perbarui bot demo
- `PUT /api/demo/bots/:botId` — ubah konfigurasi bot demo
- `DELETE /api/demo/bots/:botId` — stop bot demo (posisi terbuka tetap
  ditutup server saat TP/SL, sama seperti perilaku lama)
- `PUT /api/demo/global-target` — target harian demo
- `POST /api/demo/positions/:positionId/close` — tutup posisi demo manual
- `POST /api/demo/kill-switch` — stop semua bot demo + tutup posisi demo
- `POST /api/demo/reset-balance` — reset saldo demo (posisi terbuka dihapus,
  sama seperti reset lama)

## Uji setelah deploy

1. Pastikan volume terpasang dan log server menunjukkan
   `[demo-engine] started (leader=true, persistent=true, ...)`.
2. Buka aplikasi, pastikan notifikasi browser aktif, jalankan bot demo
   (mis. BTCUSDT yang buka 24/7).
3. Tutup aplikasi total (tutup tab / force-close PWA).
4. Tunggu order tertutup (TP/SL) — push "Order demo tertutup" harus masuk
   walau aplikasi tertutup. Buka lagi aplikasi: saldo/riwayat sudah berubah
   sesuai order yang tertutup di server.
