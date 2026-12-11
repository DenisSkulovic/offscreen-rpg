import { Button } from '@offscreen/design-system';
import type { AttemptExpensePage } from '@offscreen/story-play/schemas';
import { ReadFailed } from './read-state';

/** Exact USD text of a micro-USD integer string, with no float arithmetic. */
function usdOfMicro(micro: string): string {
  const value = BigInt(micro);
  const whole = value / 1_000_000n;
  const fraction = (value % 1_000_000n)
    .toString()
    .padStart(6, '0')
    .replace(/0+$/, '')
    .padEnd(2, '0');
  return `$${whole.toString()}.${fraction}`;
}

type Available = Extract<AttemptExpensePage, { state: 'available' }>;

function tokenTotal(total: Available['inputTokens']): string {
  const measured = String(total.measured);
  if (total.known === 0) {
    return 'unknown (nothing measured)';
  }
  if (total.unknown === 0 && total.notFinal === 0) {
    return measured;
  }
  return `${measured} measured in ${String(total.known)} dispatches (partial, not a total)`;
}

/** A token total is shown only when every dispatch was measured; otherwise a partial subtotal. */
function Tokens({
  label,
  total,
}: Readonly<{ label: string; total: Available['inputTokens'] }>) {
  return (
    <li>
      {label}: {tokenTotal(total)}
      {' · '}
      {total.known} known · {total.unknown} unknown · {total.notFinal} not final
    </li>
  );
}

const tokenText = (value: number | null) =>
  value === null ? 'unknown' : String(value);

/** The selected attempt's recorded expense. Plain text; dispatch state is not proof of a send. */
export function UsageView({
  hasAttempt,
  loading,
  readFailed,
  onRetry,
  pages,
  hasMore,
  onMore,
}: Readonly<{
  hasAttempt: boolean;
  loading: boolean;
  readFailed: boolean;
  onRetry: () => void;
  pages: readonly AttemptExpensePage[];
  hasMore: boolean;
  onMore: () => void;
}>) {
  const first = pages[0];
  const rows = pages.flatMap((page) =>
    page.state === 'available' ? page.rows : [],
  );
  return (
    <section aria-labelledby="attempt-usage" className="space-y-2">
      <h3 id="attempt-usage" className="font-medium">
        Attempt expense
      </h3>
      {!hasAttempt ? (
        <p>No attempt is selected: expense not applicable.</p>
      ) : readFailed ? (
        <ReadFailed onRetry={onRetry}>
          The expense could not be read.
        </ReadFailed>
      ) : loading || !first ? (
        <p>Loading the expense.</p>
      ) : first.state === 'unavailable' ||
        pages.some((page) => page.state === 'unavailable') ? (
        <p>
          {first.state === 'unavailable' && first.coverage === 'not-recorded'
            ? 'No expense was recorded for this attempt (not recorded, not zero).'
            : 'The expense is unavailable: corrupt record (not zero).'}
        </p>
      ) : (
        <>
          <p>
            {first.transport === 'scripted'
              ? 'Scripted run: amounts are synthetic, not provider expense.'
              : 'Live run: provider expense as booked.'}
          </p>
          <p>
            Booked subtotal: {`$${first.bookedUsd}`} (exact USD) ·{' '}
            {first.closedToNew
              ? 'closed to new dispatches (charges may be unresolved)'
              : 'open (not final)'}{' '}
            · {first.disposition}
            {first.held ? ' · held' : ''} · observed {first.observedAt}
          </p>
          <ul>
            <li>Task cap: {usdOfMicro(first.capMicrousd)}</li>
            <li>Pending reservation: {usdOfMicro(first.pendingMicrousd)}</li>
            <li>Unreserved: {usdOfMicro(first.unreservedMicrousd)}</li>
            <li>
              Total reserved exposure (pending + unreserved):{' '}
              {usdOfMicro(first.holdMicrousd)}
            </li>
            <li>Booked debit: {usdOfMicro(first.settledMicrousd)}</li>
          </ul>
          <p>Summary is the first page's snapshot; later pages may be newer.</p>
          <p>Final metering (final observations only)</p>
          <ul>
            <Tokens label="Input tokens" total={first.inputTokens} />
            <Tokens label="Output tokens" total={first.outputTokens} />
          </ul>
          <p>
            Account allowance at admission (limit, not remaining):{' '}
            {first.allowance.status === 'limit'
              ? usdOfMicro(first.allowance.limitMicrousd)
              : first.allowance.status === 'corrupt'
                ? 'unavailable: corrupt record'
                : 'not recorded'}
          </p>
          <p>Diagnostic budget: not recorded</p>
          <p>Dispatch state, not an inferred send</p>
          {rows.length === 0 ? (
            <p>No dispatch recorded.</p>
          ) : (
            <ul>
              {rows.map((row) => (
                <li key={row.usageOrdinal}>
                  Dispatch {row.usageOrdinal} ·{' '}
                  {row.step
                    ? `step ${String(row.step.ordinal)} (${row.step.logicalAttemptId})`
                    : 'no step recorded'}{' '}
                  · {row.state} · {row.disposition}
                  {row.held ? ' · held' : ''} · reserved{' '}
                  {usdOfMicro(row.reservedMicrousd)} ·{' '}
                  {row.actualUsd !== null
                    ? `booked $${row.actualUsd}`
                    : row.state === 'released'
                      ? 'nothing booked'
                      : 'charge unknown (unresolved)'}{' '}
                  ·{' '}
                  {row.final
                    ? `${row.final.source}: ${tokenText(row.final.inputTokens)} in / ${tokenText(row.final.outputTokens)} out`
                    : 'not finalized'}
                </li>
              ))}
            </ul>
          )}
          {hasMore && (
            <Button type="button" variant="outline" onClick={onMore}>
              Load more
            </Button>
          )}
        </>
      )}
    </section>
  );
}
