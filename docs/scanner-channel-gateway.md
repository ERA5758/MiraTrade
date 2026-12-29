# Kontrak gateway saluran WhatsApp — panel admin AI Scanner

Keputusan pengguna 29 Des 2026: panel admin AI Scanner MiraTrade memposting
hasil scan akun **demo admin** ke saluran WhatsApp (Format B edukasi +
posting hasil). MiraTrade sudah menyiapkan panel, antrean, caption, banner
snapshot, dan penjadwal posting hasil. Yang masih dibutuhkan adalah
**gateway saluran** yang memenuhi kontrak di bawah ini; sesudah env dipasang,
panel langsung bisa memilih saluran dan mengirim tanpa perubahan kode.

## Env di server MiraTrade (Railway)

```
MIRATRADE_CHANNEL_GATEWAY_URL="https://<gateway>"
MIRATRADE_CHANNEL_GATEWAY_SECRET="<secret server-ke-server>"
```

Env kosong = panel menampilkan keadaan **belum terhubung** secara jujur dan
tidak mengirim apa pun ke mana pun. Secret hanya di env server, tidak pernah
ke browser/chat.

## Endpoint yang wajib disediakan gateway

Semua panggilan membawa header `Authorization: Bearer <secret>`.

### 1. Daftar saluran

```
GET {base}/api/channels
→ 200 { "channels": [ { "id": "120363...", "name": "MiraTrade Edukasi", "kind": "whatsapp_channel" } ] }
```

`id` adalah pengenal saluran yang stabil (dipakai apa adanya pada URL
pengiriman). `name` ditampilkan di pilihan saluran panel admin.

### 2. Kirim satu pesan gambar + caption

```
POST {base}/api/channels/{channelId}/messages
{ "imageDataUrl": "data:image/png;base64,...",
  "caption": "...",
  "idempotencyKey": "scanner-channel-<id posting>" }
→ 200 { "ok": true, "messageId": "..." }
→ gagal: { "ok": false, "status": "<kode>", "error": "<sebab terbaca admin>", "retryable": true|false }
```

Aturan:

- **Satu panggilan = satu pesan** gambar dengan caption-nya. Jangan pisah
  gambar dan teks menjadi dua pesan.
- **Idempoten**: `idempotencyKey` yang sama adalah kiriman yang sama.
  Gateway wajib mengembalikan hasil kiriman pertama (termasuk `messageId`)
  tanpa mengirim ulang, supaya restart/retry MiraTrade tidak menghasilkan
  posting dobel. Satu scan = satu posting awal; posting hasil memakai
  kunci `scanner-channel-<id scan>:outcome`.
- `retryable: true` hanya untuk kegagalan sementara (jaringan, 429, 5xx).
  MiraTrade mencoba ulang maks 3 kali dengan kunci yang sama, lalu
  mencatat gagal + sebab di panel.
- **Kuota WhatsApp pelanggan tidak dipotong** jalur ini. Ini saluran publik
  milik admin, bukan grup pelanggan MiraHub; jangan arahkan ke device/
  kuota pelanggan.
- Caption sudah final dari MiraTrade (arah bacaan NAIK/TURUN, bukan ajakan
  buy/sell, footer edukasi). Gateway tidak mengubah isi caption/gambar.

## Perilaku MiraTrade yang sudah berjalan tanpa gateway

- Default sakelar **mati**, mode **setujui dulu**: tidak ada posting
  sebelum admin menyalakan dan menyetujui.
- Scan akun demo admin masuk antrean persetujuan (jumlah tidak dibatasi,
  jeda antar kiriman diatur detik). Scan bukan demo dan scan ERROR
  dicatat dilewati beserta sebabnya.
- Posting awal terkirim → posting hasil dijadwalkan beberapa jam kemudian
  (dapat diatur), dihitung dari candle sejak scan: menyentuh
  resistance/support, bertahan, atau menembus — hasil jelek tetap
  diposting dengan footer yang sama.
- Sakelar darurat menghentikan semua pengiriman; antrean tetap utuh.
- Riwayat terkirim/gagal + sebab tampil di panel admin.
