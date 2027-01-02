# 3 EA pola publik versi Mira — backtest 2 Jan 2027

Persetujuan pengguna: "Gas bangun 3 EA itu versi Mira + backtest".
Pola strategi terinspirasi EA publik yang teruji (breakout S/R emas,
night scalper sesi tenang, gold scalper satu posisi); kode, nama, dan
parameter sendiri. Gerbang katalog yang dijanjikan: profit factor
> 1,15, avgR positif, max drawdown < 25% pada sizing backtest, dan
minimal 100 trade. **Tidak ada yang lolos**, jadi katalog tetap 13 EA
aktif, website tetap menyebut 13 EA, dan ketiganya disimpan sebagai
prototipe nonaktif (seperti Ichimoku) untuk diuji ulang di data baru.
Autopilot tidak boleh mengaktifkannya (`forwardTestOnly`), termasuk
Autopilot Real yang sedang menyala; preset pengguna tidak diubah.

## Metode

- Engine sinyal persis `src/engine/scalping.ts` (bukan replika).
- Data Dukascopy (bukan candle broker Exness): XAUUSD M5 70.820 bar dan
  EURUSD M5 74.673 bar, 10 Des 2025–9 Des 2026; resample M15/H1 UTC.
- Entry open bar sesudah sinyal, 1 posisi, maks trade/hari dan cooldown
  preset, batas rugi harian 3% pada risiko 1%/trade, time-stop 12 jam
  (sama forward test), candle kena TP+SL dihitung SL dulu, gap
  melewati SL/TP keluar di open.
- Biaya per trade: XAUUSD 0,35 (sama pemeriksaan Ichimoku), EURUSD
  0,00015 (1,5 pip, sama cap spread malam). Split out-of-sample 70/30.
- Satu set parameter prinsipil per EA; varian yang dicoba dilaporkan
  semua di bawah, tidak ada curve-fitting sampai lolos.
- Catatan deviasi pola: engine existing entry market dari candle
  tertutup terkonfirmasi, bukan pending order; filter fake breakout
  memakai konfirmasi close + buffer + body kuat.

## Hasil

| EA | Data | n | WR | PF | avgR | netR | maxDD (risiko 1%) | OOS n/PF/avgR | Gerbang |
|---|---|---:|---:|---:|---:|---:|---:|---|---|
| Mira Gold Breakout SR (XAUUSD H1) | Dukascopy 1 thn | 118 | 41,5% | 1,107 | +0,062 | +7,33 | 15,6% | 33 / 0,63 / −0,263 | Gagal PF + OOS negatif |
| Mira Night Scalper (EURUSD M15) | Dukascopy 1 thn | 1 | 100% | – | +0,549 | +0,55 | 0% | 0 / – / – | Gagal data/frekuensi |
| Mira Gold Single Scalper (XAUUSD M15) | Dukascopy 1 thn | 332 | 39,2% | 0,79 | −0,136 | −44,97 | 46,1% | 94 / 0,938 / −0,035 | Gagal PF/avgR/DD |

Varian diagnostik (bukan gerbang): Gold Breakout tanpa time-stop
PF 1,131; biaya 2x PF 1,068. Gold Single biaya 2x PF 0,716.
Night Scalper versi awal M5 (SL 0,5–1 ATR, TP tengah Bollinger):
9 trade, PF 0, avgR −1,78 — SL sekecil biaya spread malam, cacat
struktur; diperbaiki ke M15 SL 1–2 ATR TP 1R, tetapi sinyalnya hanya
1 trade setahun di satu pair (filter ADX<20 menyaring 79 kandidat M5
menjadi 9). Proksi diagnostik XAUUSD sesi malam juga negatif.
Night Scalper butuh desain multi-pair sebelum layak diuji lagi.

## Kesimpulan

Ketiganya belum terbukti. Tidak masuk katalog, tidak ikut forward
test, tidak diaktifkan di akun real mana pun. Bukti live: belum ada.
Uji ulang hanya dengan data sesudah 9 Des 2026 dan hipotesis yang
dinyatakan sebelum hasil dilihat.
