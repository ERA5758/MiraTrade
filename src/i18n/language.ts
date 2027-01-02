import type { Language } from '../types/trading';

/**
 * Bahasa tampilan MiraTrade (ID/EN).
 * - Pilihan manual pengguna tersimpan di localStorage `aurum_lang`
 *   dan selalu menang atas deteksi.
 * - Pertama dibuka (belum ada pilihan manual): mengikuti bahasa
 *   browser/HP — `id*` -> Indonesia, selain itu Inggris.
 * - Deteksi TIDAK ditulis ke localStorage, supaya tidak dianggap
 *   pilihan manual dan profil cloud tetap bisa diterapkan.
 */
export const LANGUAGE_STORAGE_KEY = 'aurum_lang';

export function resolveInitialLanguage(
  saved: string | null | undefined,
  browserLanguage: string | null | undefined
): Language {
  if (saved === 'id' || saved === 'en') return saved;
  const browser = String(browserLanguage || '').trim().toLowerCase();
  return browser.startsWith('id') ? 'id' : 'en';
}

export function initialLanguage(): Language {
  let saved: string | null = null;
  try {
    saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
  } catch {
    saved = null;
  }
  const browser =
    typeof navigator !== 'undefined'
      ? navigator.language || (navigator.languages && navigator.languages[0]) || ''
      : '';
  return resolveInitialLanguage(saved, browser);
}

export function hasManualLanguage(): boolean {
  try {
    const saved = localStorage.getItem(LANGUAGE_STORAGE_KEY);
    return saved === 'id' || saved === 'en';
  } catch {
    return false;
  }
}

export function saveManualLanguage(language: Language): void {
  try {
    localStorage.setItem(LANGUAGE_STORAGE_KEY, language);
  } catch {
    // localStorage tidak tersedia: pilihan tetap berlaku sesi ini.
  }
}

export function localeForLanguage(language: Language): string {
  return language === 'id' ? 'id-ID' : 'en-US';
}

/**
 * Locale tampilan aktif untuk format angka/tanggal di komponen yang
 * tidak menerima prop bahasa. Nominal tetap mata uang akun aktif;
 * yang mengikuti bahasa hanya pemisah ribuan/desimal dan nama
 * bulan/hari. Ditetapkan App setiap bahasa berubah.
 */
let displayLocale = 'id-ID';

export function setDisplayLocale(language: Language): void {
  displayLocale = localeForLanguage(language);
}

export function getDisplayLocale(): string {
  return displayLocale;
}
