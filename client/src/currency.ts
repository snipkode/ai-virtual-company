import {
  formatMoneyValue,
  USD_TO_IDR_RATE,
  type CurrencyCode,
} from '../../shared/types';

export { USD_TO_IDR_RATE, type CurrencyCode };

export function formatMoney(
  amountUsd: number,
  currency: CurrencyCode,
  _compact = false
): string {
  return formatMoneyValue(amountUsd, currency);
}
