import type { LaunchQuoteResponse } from '@offscreen/story-play/schemas';

/**
 * A decimal micro-USD amount as dollars, exactly: the digits are moved, never divided, so
 * no amount is rounded. At least cents are shown; further digits only when they are not zero.
 */
export function formatMicrousd(microusd: string): string {
  const digits = microusd.padStart(7, '0');
  const whole = digits.slice(0, -6);
  const fraction = digits.slice(-6).replace(/0+$/, '').padEnd(2, '0');
  return `$${whole}.${fraction}`;
}

/** The most a start may draw, shown with the control that starts it. */
export function quoteText(quote: LaunchQuoteResponse): string {
  const total = formatMicrousd(quote.total);
  return quote.effectiveSelection.executionMode === 'scripted'
    ? `Up to ${total}, simulated: a scripted story is not charged to your allowance.`
    : `Up to ${total} of your sponsored allowance.`;
}
