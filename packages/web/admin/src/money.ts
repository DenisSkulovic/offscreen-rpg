/* Money is whole microdollars in decimal text. It is never turned into a Number. */

const MICRO_PER_USD = 1_000_000n;
// A BigInt is formatted exactly; the dollar sign is US dollars, so the separators are too.
const WHOLE_USD = new Intl.NumberFormat('en-US');

/** "12.5" to "12500000". Null unless it is plain, non-negative, with at most 6 decimals. */
export function usdToMicrousd(usd: string): string | null {
  const match = /^([0-9]{1,13})(?:\.([0-9]{1,6}))?$/.exec(usd.trim());
  if (!match) {
    return null;
  }
  const [, whole = '', fraction = ''] = match;
  return BigInt(whole + fraction.padEnd(6, '0')).toString();
}

/** "-1500000000" to "-$1,500.00". Separates thousands, shows at least cents and never rounds. */
export function formatUsd(microusd: string | bigint): string {
  const value = BigInt(microusd);
  const size = value < 0n ? -value : value;
  const fraction = (size % MICRO_PER_USD)
    .toString()
    .padStart(6, '0')
    .replace(/0{1,4}$/, '');
  return `${value < 0n ? '-' : ''}$${WHOLE_USD.format(size / MICRO_PER_USD)}.${fraction}`;
}
