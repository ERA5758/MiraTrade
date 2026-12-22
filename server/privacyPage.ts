// Halaman kebijakan privasi publik MiraTrade (tanpa login), untuk
// verifikasi Google/gateway dan transparansi pengguna. Disajikan
// server di /privacy dan /kebijakan-privasi.
export const PRIVACY_PAGE_HTML = `<!DOCTYPE html>
<html lang="id">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Kebijakan Privasi — MiraTrade</title>
<meta name="description" content="Kebijakan privasi aplikasi edukasi dan simulasi trading MiraTrade." />
<style>
  body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; margin: 0; background: #0b0b10; color: #e8e6df; line-height: 1.65; }
  main { max-width: 760px; margin: 0 auto; padding: 40px 20px 64px; }
  h1 { color: #f5c451; font-size: 1.9rem; margin-bottom: 4px; }
  h2 { color: #f5c451; font-size: 1.15rem; margin-top: 32px; }
  .updated { color: #9a97a3; font-size: .9rem; }
  a { color: #f5c451; }
  ul { padding-left: 20px; }
  .card { background: #15151d; border: 1px solid #262633; border-radius: 14px; padding: 18px 20px; margin-top: 20px; }
</style>
</head>
<body>
<main>
  <h1>Kebijakan Privasi MiraTrade</h1>
  <p class="updated">Terakhir diperbarui: 23 Desember 2026 · <a href="#english">English version below</a></p>

  <p>MiraTrade adalah aplikasi edukasi dan simulasi trading. Kebijakan ini menjelaskan data apa yang kami kumpulkan, untuk apa digunakan, dan hak Anda atas data tersebut.</p>

  <h2>Data yang kami kumpulkan</h2>
  <ul>
    <li><strong>Akun:</strong> nama dan alamat email dari akun Google yang Anda gunakan untuk masuk.</li>
    <li><strong>Langganan &amp; pembayaran:</strong> paket yang dipilih, riwayat invoice, nominal, dan status pembayaran QRIS. Kami tidak menyimpan nomor kartu, PIN, atau kata sandi pembayaran Anda.</li>
    <li><strong>Aktivitas aplikasi:</strong> konfigurasi bot simulasi/demo, jurnal, dan riwayat aktivitas di dalam aplikasi.</li>
    <li><strong>Koneksi broker (bila Anda hubungkan sendiri):</strong> kredensial koneksi disimpan terenkripsi di server dan hanya dipakai untuk menjalankan perintah yang Anda buat. Jangan pernah membagikan kata sandi atau kunci API Anda kepada siapa pun, termasuk yang mengaku admin.</li>
    <li><strong>Teknis:</strong> data perangkat dasar dan token notifikasi push (bila Anda mengaktifkan notifikasi) untuk mengirim pemberitahuan layanan.</li>
  </ul>

  <h2>Untuk apa data digunakan</h2>
  <ul>
    <li>Menyediakan layanan edukasi, simulasi, dan fitur aplikasi.</li>
    <li>Mengelola langganan, invoice, dan verifikasi pembayaran.</li>
    <li>Mengirim notifikasi layanan yang Anda aktifkan.</li>
    <li>Menjaga keamanan akun dan mencegah penyalahgunaan.</li>
  </ul>
  <p>Kami <strong>tidak menjual</strong> data pribadi Anda kepada pihak ketiga.</p>

  <h2>Pihak ketiga</h2>
  <p>Layanan ini menggunakan penyedia infrastruktur dan pembayaran, antara lain Google Firebase (autentikasi &amp; basis data), Railway (hosting server), dan penyedia pembayaran QRIS untuk memproses transaksi. Bila Anda menghubungkan akun broker, data yang diperlukan diteruskan ke broker/penyedia koneksi pilihan Anda sesuai perintah Anda.</p>

  <h2>Penyimpanan &amp; keamanan</h2>
  <p>Data disimpan selama akun Anda aktif atau selama diperlukan untuk kewajiban hukum dan pembukuan. Kredensial sensitif disimpan terenkripsi di server dan tidak pernah ditampilkan kembali di aplikasi.</p>

  <h2>Hak Anda</h2>
  <p>Anda dapat meminta akses, koreksi, atau penghapusan data pribadi dan akun Anda dengan menghubungi kami. Penghapusan akun menghapus data profil dan konfigurasi Anda, kecuali catatan transaksi yang wajib disimpan menurut hukum.</p>

  <h2>Anak di bawah umur</h2>
  <p>Layanan ini ditujukan untuk pengguna berusia 18 tahun ke atas.</p>

  <h2>Perubahan kebijakan</h2>
  <p>Perubahan material akan diumumkan di halaman ini dengan tanggal pembaruan baru.</p>

  <div class="card">
    <strong>Kontak:</strong> TikTok <a href="https://www.tiktok.com/@miratrading.id">@miratrading.id</a> ·
    WhatsApp Mira Hub <a href="https://wa.me/6289691088800">0896-9108-8800</a> (pertanyaan seputar transaksi &amp; akun)
  </div>

  <h1 id="english" style="margin-top:56px">Privacy Policy — MiraTrade</h1>
  <p class="updated">Last updated: 23 December 2026</p>
  <p>MiraTrade is a trading education and simulation app. We collect your Google account name and email, subscription and QRIS invoice records (never card numbers or payment PINs/passwords), in-app simulation activity, broker connection credentials you choose to connect (stored encrypted on our server and used only to execute your own instructions), and basic device/push-notification data if you enable notifications.</p>
  <p>Data is used to provide the service, manage subscriptions and payment verification, send notifications you enabled, and keep accounts secure. We do not sell personal data. We rely on Google Firebase (authentication/database), Railway (hosting), and QRIS payment providers; broker data is forwarded only to the broker/connection provider you connect, per your instructions.</p>
  <p>Data is retained while your account is active or as legally required. You may request access, correction, or deletion of your personal data and account via TikTok <a href="https://www.tiktok.com/@miratrading.id">@miratrading.id</a> or WhatsApp <a href="https://wa.me/6289691088800">+62 896-9108-8800</a>. The service is for users aged 18 and over. Material changes will be announced on this page.</p>
</main>
</body>
</html>`;
