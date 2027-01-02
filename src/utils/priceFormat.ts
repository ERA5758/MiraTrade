// Format harga wajar per pair untuk teks trigger/panel (perbaikan
// screenshot 2 Jan 2027: level SOL tampil 57.78229230769231).
// Nilai level asli di server tidak diubah; ini hanya tampilan.

export function priceDecimalsForSymbol(symbol: string, value?: number): number {
  const s = String(symbol || '').toUpperCase().replace(/M$/, '');
  if (s.startsWith('XRP')) return 4;
  if (/^(BTC|ETH|SOL|LTC|BNB|XAU|XAG)/.test(s)) return 2;
  if (s.includes('JPY')) return 3;
  if (/^(EUR|GBP|AUD|NZD|USD|CHF|CAD)/.test(s) && s.length >= 6) return 5;
  const v = Math.abs(Number(value) || 0);
  if (v > 0 && v < 1) return 5;
  if (v > 0 && v < 10) return 4;
  return 2;
}

export function formatPairPrice(
  symbol: string,
  value: number | null | undefined,
  language: 'id' | 'en' = 'id',
): string {
  const v = Number(value);
  if (!Number.isFinite(v)) return '-';
  return v.toLocaleString(language === 'id' ? 'id-ID' : 'en-US', {
    minimumFractionDigits: 0,
    maximumFractionDigits: priceDecimalsForSymbol(symbol, v),
  });
}
