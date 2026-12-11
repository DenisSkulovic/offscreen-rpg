'use client';

import { useQuery } from '@tanstack/react-query';
import { Button } from '@offscreen/design-system';
import { quoteOptions, type QuoteTuple } from '../queries';
import type { Command } from '../use-command';

/** An exact decimal rendering of micro-USD: a maximum is never rounded down. */
function formatMicrousd(microusd: string): string {
  const digits = microusd.padStart(7, '0');
  const fraction = digits.slice(-6).replace(/0+$/, '').padEnd(2, '0');
  return `US$${digits.slice(0, -6)}.${fraction}`;
}

export interface PaidButtonProps {
  label: string;
  request: QuoteTuple;
  command: Command;
  storyId: string;
  ownerTag: string;
}

/** One consent control: it shows the maximum, and the click is the consent. */
export function PaidButton({
  label,
  request,
  command,
  storyId,
  ownerTag,
}: PaidButtonProps) {
  const quote = useQuery({
    ...quoteOptions(ownerTag, storyId, request),
    enabled: !command.blocked,
  });
  const total = quote.data?.total;
  return (
    <div className="flex flex-col items-start gap-1">
      <Button
        variant="outline"
        className="h-auto min-h-8 py-1 text-left whitespace-normal"
        disabled={command.blocked || total === undefined}
        onClick={() => {
          if (total !== undefined) {
            command.send({ request, shownTotal: total });
          }
        }}
      >
        {label}
      </Button>
      <span className="text-muted-foreground text-xs">
        {total !== undefined &&
          `Draws at most ${formatMicrousd(total)} from your sponsored allowance.`}
        {total === undefined && quote.isFetching && 'Checking the maximum…'}
        {total === undefined && quote.isError && 'The maximum is unavailable.'}
      </span>
      {total === undefined && quote.isError && (
        <Button
          variant="link"
          size="sm"
          onClick={() => {
            quote.refetch().catch(() => undefined);
          }}
        >
          Check the maximum again
        </Button>
      )}
    </div>
  );
}
