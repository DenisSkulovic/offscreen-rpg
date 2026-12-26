'use client';

import { useInfiniteQuery } from '@tanstack/react-query';
import type { Mode, ModeUsage } from '@offscreen/admin/schemas';
import { NextPage } from '@offscreen/design-system';
import { useRef } from 'react';
import { formatUsd } from '../money';
import { spendingPageOptions } from '../queries';
import { isNotAvailable } from '../refusals';
import { describeScope } from '../scopes';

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
  const headingRef = useRef<HTMLHeadingElement>(null);
  const { provisionalMicrousd } = figures.usage;
  // After access is refused, nothing read earlier stays on screen (ADW-41).
  if (isNotAvailable(pages.error)) {
    return <p>Spending is not available for this account.</p>;
  }
  const scopes = pages.data.pages.flatMap((page) => page.scopes);
  return (
    <div>
      <h4 ref={headingRef} tabIndex={-1} className="font-semibold">
        Spending by scope
      </h4>
      {scopes.length === 0 ? (
        <p>No spending is recorded.</p>
      ) : (
        <ul className="list-disc ps-5">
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
      <NextPage
        read={pages}
        label="Next page"
        failure="The next page could not be loaded."
        listRef={headingRef}
      />
      <p className="text-sm text-muted-foreground">
        Recorded Usage expenditure. Not a supplier invoice.
      </p>
    </div>
  );
}
