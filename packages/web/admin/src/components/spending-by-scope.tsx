import { useInfiniteQuery } from '@tanstack/react-query';
import type { Mode, ModeUsage, UsageScope } from '@offscreen/admin/schemas';
import { Button } from '@offscreen/design-system';
import { formatUsd } from '../money';
import { spendingPageOptions } from '../queries';
import { isNotAvailable } from '../refusals';

/** What a scope covers: all spending, a kind of usage, a supplier or a model. */
export function describeScope({ source, provider, item }: UsageScope): string {
  if (item !== null) {
    return `model ${item} (${source ?? ''} via ${provider ?? ''})`;
  }
  if (provider !== null) {
    return source === null
      ? `supplier ${provider}`
      : `supplier ${provider} for ${source}`;
  }
  return source === null ? 'all spending' : `kind of usage ${source}`;
}

export interface SpendingProps {
  ownerTag: string;
  targetUserId: string;
  mode: Mode;
  usage: ModeUsage;
  observedAt: string;
}

/** The spending by scope, one page at a time; the pages read so far stay until the figures are read again. */
export function SpendingByScope(figures: SpendingProps) {
  const pages = useInfiniteQuery(spendingPageOptions(figures));
  const { provisionalMicrousd } = figures.usage;
  // After access is refused, nothing read earlier stays on screen (ADW-5).
  if (isNotAvailable(pages.error)) {
    return <p role="status">Spending is not available for this account.</p>;
  }
  const scopes = pages.data.pages.flatMap((page) => page.scopes);
  return (
    <div>
      <h4 className="font-semibold">Spending by scope</h4>
      {scopes.length === 0 ? (
        <p>No spending is recorded.</p>
      ) : (
        <ul className="list-disc pl-5">
          {scopes.map(({ scope, settledMicrousd, heldMicrousd }) => (
            <li key={JSON.stringify(scope)}>
              {describeScope(scope)}: settled {formatUsd(settledMicrousd)}, held{' '}
              {formatUsd(heldMicrousd)}
            </li>
          ))}
        </ul>
      )}
      {provisionalMicrousd !== '0' && (
        <p>
          {`${formatUsd(provisionalMicrousd)} of the spending is an estimate and may still change.`}
        </p>
      )}
      {pages.isError && !pages.isFetching && (
        <p role="alert">The next page could not be read right now.</p>
      )}
      {pages.hasNextPage && (
        <Button
          type="button"
          variant="outline"
          disabled={pages.isFetching}
          onClick={() => {
            pages.fetchNextPage().catch(() => undefined);
          }}
        >
          Next page
        </Button>
      )}
      <p className="text-sm text-muted-foreground">
        Recorded Usage expenditure. Not a supplier invoice.
      </p>
    </div>
  );
}
