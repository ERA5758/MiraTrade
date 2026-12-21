/**
 * Satu format uang untuk seluruh aplikasi, sama di bahasa ID dan EN:
 * simbol di depan, pemisah ribuan koma, desimal titik — $10,185.43.
 * Nilai sangat kecil (< $0.01) memakai 4 desimal agar tidak tampil $0.00;
 * yang lebih kecil lagi memakai 6 desimal.
 */
function moneyDecimals(abs: number): number {
  if (abs > 0 && abs < 0.0001) return 6;
  if (abs > 0 && abs < 0.01) return 4;
  return 2;
}

/** Angka uang tanpa simbol, untuk label yang sudah menyebut mata uangnya. */
export function formatMoneyAmount(value: number): string {
  if (!Number.isFinite(value)) return '0.00';
  const decimals = moneyDecimals(Math.abs(value));
  return value.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/** Nilai uang lengkap: $10,185.43 / -$1,234.50 / +$185.43 (signed). */
export function formatMoney(value: number, options?: { signed?: boolean }): string {
  if (!Number.isFinite(value)) return '$0.00';
  const sign = value < 0 ? '-' : options?.signed ? '+' : '';
  return `${sign}$${formatMoneyAmount(Math.abs(value))}`;
}

/** Harga paket rupiah: Rp 590.000 (tanpa desimal, pemisah ribuan titik). */
export function formatRupiah(amount: number): string {
  if (!Number.isFinite(amount)) return 'Rp 0';
  return `Rp ${Math.round(amount).toLocaleString('id-ID')}`;
}

/** Nomor akun tampil hanya 4 digit terakhir: ••••6782. */
export function maskAccountLogin(login?: string | number | null): string {
  const clean = String(login ?? '').replace(/[^0-9A-Za-z]/g, '');
  if (!clean) return '';
  return clean.length <= 4 ? clean : `••••${clean.slice(-4)}`;
}

/** Email tampil termasker: a•••@domain. */
export function maskEmail(email?: string | null): string {
  const clean = String(email ?? '').trim();
  const at = clean.indexOf('@');
  if (at <= 0) return clean ? '•••' : '';
  return `${clean[0]}•••${clean.slice(at)}`;
}
