/**
 * Satu format uang untuk seluruh aplikasi, mengikuti mata uang akun aktif:
 * - USD: $10,185.43 (simbol di depan, ribuan koma, desimal titik).
 *   Nilai sangat kecil (< $0.01) memakai 4 desimal agar tidak tampil $0.00;
 *   yang lebih kecil lagi memakai 6 desimal.
 * - IDR: Rp500.000 (gaya Indonesia, ribuan titik, tanpa desimal).
 * - Mata uang lain: kode di depan, mis. EUR 1,234.56.
 *
 * Mata uang akun aktif ditetapkan App lewat setActiveAccountCurrency()
 * (mode Demo = USD; mode Real = currency dari data broker/TickerAll).
 * Untuk nominal milik akun tertentu (mis. kartu daftar akun campuran
 * demo USD + real IDR) teruskan options.currency secara eksplisit.
 */
let activeAccountCurrency = 'USD';

/**
 * Bahasa tampilan untuk pemisah ribuan/desimal nominal. Mata uang
 * tetap mengikuti akun aktif (IDR tetap Rp, USD tetap $); yang
 * berubah hanya format angkanya: ID Rp500.000 / $10.185,43,
 * EN Rp500,000 / $10,185.43. Ditetapkan App saat bahasa berubah.
 */
// null = belum ditetapkan App: pakai gaya mata uangnya (perilaku lama).
let moneyDisplayLocale: string | null = null;

function moneyLocale(currency: string): string {
  return moneyDisplayLocale ?? (currency === 'IDR' ? 'id-ID' : 'en-US');
}

export function setMoneyDisplayLanguage(language: 'id' | 'en'): void {
  moneyDisplayLocale = language === 'en' ? 'en-US' : 'id-ID';
}

export function normalizeAccountCurrency(currency?: string | null): string {
  const c = String(currency || '').trim().toUpperCase();
  return c || 'USD';
}

export function setActiveAccountCurrency(currency?: string | null): void {
  activeAccountCurrency = normalizeAccountCurrency(currency);
}

export function getActiveAccountCurrency(): string {
  return activeAccountCurrency;
}

export function isIdrCurrency(currency?: string | null): boolean {
  return normalizeAccountCurrency(currency ?? activeAccountCurrency) === 'IDR';
}

/** Simbol/prefix mata uang akun: $ / Rp / kode mata uang. */
export function accountCurrencySymbol(currency?: string | null): string {
  const c = normalizeAccountCurrency(currency ?? activeAccountCurrency);
  if (c === 'USD') return '$';
  if (c === 'IDR') return 'Rp';
  return `${c} `;
}

function moneyDecimals(abs: number): number {
  if (abs > 0 && abs < 0.0001) return 6;
  if (abs > 0 && abs < 0.01) return 4;
  return 2;
}

/** Angka uang tanpa simbol, untuk label yang sudah menyebut mata uangnya. */
export function formatMoneyAmount(value: number, currency?: string | null): string {
  const c = normalizeAccountCurrency(currency ?? activeAccountCurrency);
  if (!Number.isFinite(value)) return c === 'IDR' ? '0' : '0.00';
  if (c === 'IDR') return Math.round(value).toLocaleString(moneyLocale(c));
  const decimals = moneyDecimals(Math.abs(value));
  return value.toLocaleString(moneyLocale(c), {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

/**
 * Nilai uang lengkap mengikuti mata uang akun:
 * USD $10,185.43 / -$1,234.50 / +$185.43 (signed);
 * IDR Rp500.000 / -Rp75.000 / +Rp18.600 (signed).
 */
export function formatMoney(
  value: number,
  options?: { signed?: boolean; currency?: string | null }
): string {
  const c = normalizeAccountCurrency(options?.currency ?? activeAccountCurrency);
  if (!Number.isFinite(value)) return c === 'IDR' ? 'Rp0' : `${accountCurrencySymbol(c)}0.00`;
  const sign = value < 0 ? '-' : options?.signed ? '+' : '';
  return `${sign}${accountCurrencySymbol(c)}${formatMoneyAmount(Math.abs(value), c)}`;
}

/** Alias eksplisit untuk nominal milik akun bermata uang tertentu. */
export function formatAccountMoney(
  value: number,
  currency?: string | null,
  options?: { signed?: boolean }
): string {
  return formatMoney(value, { ...options, currency });
}

/** Harga paket rupiah: Rp 590.000 (tanpa desimal, pemisah ribuan titik). */
export function formatRupiah(amount: number): string {
  if (!Number.isFinite(amount)) return 'Rp 0';
  return `Rp ${Math.round(amount).toLocaleString(moneyLocale('IDR'))}`;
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

/**
 * Kurs USD -> mata uang akun aktif (mis. USDIDR ~16.000), diisi App dari
 * data pasar server. Dipakai hanya untuk mengonversi nilai yang secara
 * inheren USD (nilai poin XAUUSD, max loss DayTrade) ke mata uang akun.
 * 0 = kurs belum diketahui; konversi mengembalikan null agar pemanggil
 * menampilkan jujur, bukan mengarang kurs tetap.
 */
let usdToActiveAccountRate = 0;

export function setUsdToActiveAccountRate(rate: number): void {
  usdToActiveAccountRate = Number.isFinite(rate) && rate > 0 ? rate : 0;
}

export function getUsdToActiveAccountRate(): number {
  return usdToActiveAccountRate;
}

/** Nilai USD -> mata uang akun aktif; null bila kurs belum diketahui. */
export function usdToAccountMoney(usd: number): number | null {
  if (activeAccountCurrency === 'USD') return usd;
  if (!(usdToActiveAccountRate > 0)) return null;
  return usd * usdToActiveAccountRate;
}

/** Nilai mata uang akun aktif -> USD; null bila kurs belum diketahui. */
export function accountMoneyToUsd(amount: number): number | null {
  if (activeAccountCurrency === 'USD') return amount;
  if (!(usdToActiveAccountRate > 0)) return null;
  return amount / usdToActiveAccountRate;
}

/**
 * Format nilai yang inheren USD dalam mata uang akun aktif.
 * Bila kurs belum diketahui, tampil USD apa adanya (jujur, berlabel $).
 */
export function formatUsdInAccountMoney(
  usd: number,
  options?: { signed?: boolean }
): string {
  const converted = usdToAccountMoney(usd);
  if (converted === null) return formatMoney(usd, { ...options, currency: 'USD' });
  return formatMoney(converted, options);
}
