# Pembayaran QRIS GoPay Merchant — langkah admin

Jalur tidak resmi: GoPay Merchant tidak menyediakan API pembayaran
publik. MiraTrade membuat QRIS dinamis dari QRIS statis merchant dan
mendeteksi pembayaran dengan polling mutasi GoPay Merchant memakai sesi merchant
admin sendiri. Risiko: GoPay Merchant bisa mengubah API privatnya atau membatasi
akun; polling dibuat sopan (maks 1x per 15 detik, hanya saat ada invoice
menunggu). Gateway resmi tetap tujuan jangka panjang.

## Langkah persis yang dilakukan admin

1. **Daftar GoPay Merchant** bila belum punya: unduh aplikasi GoPay Merchant, daftar
   merchant dengan nomor HP aktif, selesaikan verifikasi sampai QRIS
   merchant aktif.
2. **Ambil QRIS statis**: di aplikasi GoPay Merchant buka menu QRIS / terima
   pembayaran, unduh gambar QRIS statis merchant. Payload teksnya
   (string EMVCo diawali `000201...`) bisa dibaca dari gambar itu dengan
   aplikasi pemindai QR yang menampilkan isi teks, atau dari portal
   GoPay Merchant. Jangan kirim payload ini lewat chat.
3. **Ambil Merchant ID**: ID merchant format `G...` tampil di profil
   merchant GoPay Merchant/portal.
4. **Pasang env di Railway** (service MiraTrade → Variables):
   - `GOPAY_QRIS_STATIC` = payload QRIS statis dari langkah 2
   - `GOPAY_MERCHANT_ID` = Merchant ID dari langkah 3
   - Opsional `GOPAY_ACCESS_TOKEN` + `GOPAY_REFRESH_TOKEN` bila sudah
     punya sesi GoPay Merchant; cara yang disarankan login OTP via WhatsApp di langkah 6.
   Lalu redeploy dari main.
5. **Pastikan volume Railway terpasang** (sudah dipakai engine demo):
   invoice dan sesi GoPay Merchant disimpan di volume yang sama, mode file 600.
   Tanpa volume, invoice/sesi hilang saat redeploy dan OTP harus diulang.
6. **Login OTP GoPay Merchant**: masuk MiraTrade sebagai admin → tab Admin →
   panel "Admin Pembayaran QRIS GoPay Merchant" → isi nomor HP GoPay Merchant →
   Kirim OTP via WhatsApp → masukkan kode OTP yang masuk → Verifikasi OTP.
   Catatan jujur: API login portal GoPay Merchant tampaknya hanya
   mendukung OTP SMS (portal resmi tidak mengirim `login_type`); bila
   WhatsApp ditolak, panel menyediakan tombol "Kirim OTP via SMS" sebagai
   pilihan eksplisit admin — tidak ada peralihan SMS diam-diam.
   OTP tidak pernah diminta lewat chat.
7. **Uji**: buat invoice paket dari tab Paket, scan QR dengan aplikasi
   lain, bayar nominal persis termasuk kode unik. Status berubah lunas
   otomatis setelah mutasi terdeteksi (polling maks 15 detik), paket
   aktif/perpanjang. Bila polling gagal, invoice bisa ditandai lunas
   manual dari panel admin dengan catatan wajib.

## Perilaku invoice

- Harga: Basic promo pengguna baru Rp1.000 bulan pertama (coret
  Rp309.000), Advanced Rp590.000/bln, Pro Rp1.590.000/bln; siklus
  12 bulan sesuai harga tahunan di aplikasi. Promo Basic hanya sekali:
  pengguna yang sudah pernah memakai promo atau pernah aktivasi
  langganan membayar Basic harga reguler Rp309.000/bln. Server yang
  menentukan kelayakan promo saat checkout.
- Nominal invoice = harga + kode unik Rp1–999. Pembayaran nominal lain
  tidak terdeteksi otomatis.
- Invoice berlaku 30 menit. Pembayaran yang terjadi dalam jendela itu
  tetap diterima bila terdeteksi sampai 10 menit sesudahnya.
- Status lunas hanya dari mutasi GoPay Merchant yang cocok nominal + waktu, atau
  tanda manual admin dengan catatan. Satu mutasi hanya melunaskan satu
  invoice; invoice lunas tidak bisa dilunaskan dua kali.
- Perpanjangan paket yang sama menumpuk dari tanggal habis berjalan.
- Tanpa konfigurasi env/sesi, checkout menolak jujur dan tidak
  menampilkan QR palsu.

## Login OTP ditolak / jalur token sesi (21 Des 2026)

Bukti live: `POST /goid/login/request` ke host portal
`portal.gofoodmerchant.co.id` ditolak HTTP 404, ke `api.gobiz.co.id`
ditolak HTTP 401. Endpoint auth yang benar adalah
`https://api.gobiz.co.id/goid/login/request` dan `/goid/token`
(Origin/Referer portal). Panggilan auth tidak boleh membawa header
`Authorization: Bearer` kosong.

Bila login OTP dari server tetap ditolak, pakai jalur token sesi:
1. Buka `portal.gofoodmerchant.co.id` di browser, login OTP di sana.
2. Tekan F12 → tab Network → cari permintaan `token`.
3. Salin `access_token` dan `refresh_token` dari responsnya.
4. Tempel di MiraTrade → tab Admin → panel QRIS → "Alternatif: tempel
   token sesi portal resmi" → Simpan token sesi.
Token tidak pernah lewat chat; tersimpan di server mode 600 dan polling
mutasi memakainya. Tanpa refresh token, tempel ulang saat kedaluwarsa.
