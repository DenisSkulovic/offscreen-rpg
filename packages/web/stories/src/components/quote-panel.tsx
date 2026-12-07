import type { LaunchQuoteResponse } from '@offscreen/story-play/schemas';

export const usd = (microusd: string | undefined) =>
  `$${(Number(microusd ?? 0) / 1_000_000).toFixed(4)}`;

export function QuotePanel({
  quote,
}: Readonly<{ quote: LaunchQuoteResponse }>) {
  return (
    <section aria-label="Cost" className="space-y-1">
      <p className="font-medium">
        Up to {usd(quote.total)} of your sponsored allowance
      </p>
      <p className="text-sm">
        Preparation up to {usd(quote.phaseCaps.initialization)}, opening up to{' '}
        {usd(quote.phaseCaps.opening)}. Opening funding is checked after
        preparation.
      </p>
      <p className="text-sm">
        Valid until {new Date(quote.expiresAt).toLocaleTimeString()}
      </p>
    </section>
  );
}
