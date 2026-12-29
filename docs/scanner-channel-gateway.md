# Gateway WhatsApp admin — panel admin AI Scanner

Keputusan pengguna 29 Des 2026: panel admin AI Scanner MiraTrade
memposting hasil scan akun **demo admin** ke saluran WhatsApp
(Format B edukasi + posting hasil). Klien MiraTrade
(`server/scannerChannelGateway.ts`) adalah **adapter kontrak asli**
gateway WhatsApp admin yang sudah live; gateway tidak diubah dari
sisi MiraTrade. Nama internal gateway tidak ditampilkan di panel —
panel menyebutnya "gateway WhatsApp admin".

## Env di server MiraTrade (Railway)

```
MIRATRADE_CHANNEL_GATEWAY_URL="https://<gateway WhatsApp admin>"
MIRATRADE_CHANNEL_GATEWAY_SECRET=<CHANNEL_SECRET gateway>
MIRATRADE_CHANNEL_DEVICE_ID=<secret device admin dari panel gateway>
```

- `MIRATRADE_CHANNEL_GATEWAY_SECRET` harus sama dengan
  `CHANNEL_SECRET` di gateway (bila kosong gateway memakai fallback
  `AI_CS_SECRET`, lalu `ADMIN_SECRET`).
- `MIRATRADE_CHANNEL_DEVICE_ID` adalah secret device admin di
  gateway; device lain ditolak 403.
- Env belum lengkap = panel admin menampilkan keadaan **belum
  terhubung** beserta langkah pemasangannya, dan tidak mengirim apa
  pun ke mana pun. Secret hanya di env server, tidak pernah ke
  browser/chat.

## Kontrak asli gateway

Auth tiap panggilan: header `x-channel-secret` (Bearer juga
diterima) berisi secret di atas, plus `device_id` device admin.

### 1. Daftar saluran

```
GET {base}/internal/channels?device_id=<secret device admin>
→ 200 { "status": "success", "device": {...},
        "channels": [ { "id": "<id>@newsletter", "name": "...",
                        "role": "OWNER|ADMIN|SUBSCRIBER|GUEST|null",
                        "can_post": true|false|null, ... } ] }
```

Baileys tidak menyediakan daftar saluran, jadi daftar gateway
dibangun dari discovery pasif + resolve invite: **awalnya bisa
kosong**. Panel menyediakan kolom tempel tautan invite + tombol
**Hubungkan saluran** untuk mendaftarkan saluran pertama kali.
Hanya saluran `can_post === true` yang bisa dipilih; yang lain
tampil berlabel "tidak bisa posting".

### 2. Hubungkan saluran dari tautan invite

```
POST {base}/internal/channels/resolve
{ "device_id": "...", "invite_url": "https://whatsapp.com/channel/<kode>" }
(juga menerima "invite" kode polos atau "channel_id" "<id>@newsletter")
→ 200 { "status": "success", "device": {...}, "channel": {...} }
```

Hasil resolve langsung bisa dipilih di panel (terpilih otomatis di
draf bila `can_post` terkonfirmasi; admin tetap menekan Simpan).

### 3. Kirim satu posting gambar + caption

```
POST {base}/internal/channels/post
{ "device_id": "...", "channel_id": "<id>@newsletter",
  "caption": "...", "image_base64": "<png base64, maks ~4MB>",
  "dedup_key": "scanner-channel-<id posting>", "retry": true? }
→ 200 { "status": "success",
        "post": { "status": "sent", "duplicate": false,
                  "message_id": "..." } }
→ 502/503 { "status": "error", "reason": "...",
            "post": { "status": "failed", "error": "..." } }
```

Aturan yang dijaga adapter:

- **Satu panggilan = satu pesan** gambar dengan caption-nya.
  Snapshot dikirim sebagai `image_base64` (prefix data-URL dibuang).
- **Idempoten**: `dedup_key` = `idempotencyKey` MiraTrade
  (`scanner-channel-<id scan>`, posting hasil
  `scanner-channel-<id scan>:outcome`). Kunci sama mengembalikan
  catatan lama gateway (`duplicate: true`) tanpa kirim ulang.
- **`retry: true` hanya pada retry MiraTrade sesudah gagal
  sementara** (percobaan ke-2 dst, maks 3 percobaan). Kunci yang
  sudah gagal di gateway memang hanya dikirim ulang bila tanda ini
  eksplisit; percobaan pertama tidak pernah membawanya.
- Pemetaan gagal jujur: 401/403/400/404 permanen (tidak dicoba
  ulang), 429/502/503 dan jaringan tidak terjangkau sementara
  (dicoba ulang terbatas). Duplikat kunci berstatus `failed`
  diperlakukan sementara supaya percobaan berikutnya membawa
  `retry: true`; duplikat `queued` dicek lagi nanti dengan kunci
  yang sama.
- Peran bukan OWNER/ADMIN ditolak gateway 403 sebelum kirim; panel
  juga menolak memilih saluran yang `can_post`-nya bukan `true`.
- Antre gateway berjeda 5 detik antar posting; jeda MiraTrade
  sendiri tetap diatur di panel.
- **Kuota WhatsApp pelanggan tidak dipotong** jalur ini. Ini
  saluran publik milik admin, bukan grup pelanggan MiraHub.
- Caption sudah final dari MiraTrade (arah bacaan NAIK/TURUN, bukan
  ajakan buy/sell, footer edukasi persis). Gateway tidak mengubah
  isi caption/gambar.

## Perilaku MiraTrade

- Default sakelar **mati**, mode **setujui dulu**: tidak ada posting
  sebelum admin menyalakan, memilih saluran, dan menyetujui.
- Scan akun demo admin masuk antrean persetujuan (jumlah tidak
  dibatasi, jeda antar kiriman diatur detik). Scan bukan demo dan
  scan ERROR dicatat dilewati beserta sebabnya.
- Posting awal terkirim → posting hasil dijadwalkan beberapa jam
  kemudian (dapat diatur), dihitung dari candle sejak scan:
  menyentuh resistance/support, bertahan, atau menembus — hasil
  jelek tetap diposting dengan footer yang sama.
- Sakelar darurat menghentikan semua pengiriman; antrean tetap utuh.
- Riwayat terkirim/gagal + sebab tampil di panel admin.
- Langkah admin sesudah env terpasang: buka panel Admin
  "AI Scanner → Saluran WhatsApp", tempel tautan invite saluran,
  tekan Hubungkan saluran, simpan pengaturan (sakelar nyala, mode
  setujui dulu), lalu setujui posting pertama di antrean
  persetujuan.
