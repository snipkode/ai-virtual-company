export type CurrencyCode = 'IDR' | 'USD';

export const USD_TO_IDR_RATE = 16_000;

export function formatMoney(
  amountUsd: number,
  currency: CurrencyCode,
  _compact = false
): string {
  if (currency === 'USD') {
    return `$${Math.round(amountUsd).toLocaleString('en-US')}`;
  }

  const idr = Math.round(amountUsd * USD_TO_IDR_RATE);
  return `Rp ${idr.toLocaleString('id-ID')}`;
}
