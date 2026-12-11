import { Button } from '@offscreen/design-system';
import type { AttemptExpensePage } from '@offscreen/story-play/schemas';
import type { ReactNode } from 'react';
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

function allowanceLimitText(allowance: Available['allowance']): string {
  if (allowance.status === 'limit') {
    return usdOfMicro(allowance.limitMicrousd);
  }
  if (allowance.status === 'corrupt') {
    return 'unavailable: corrupt record';
  }
  return 'not recorded';
}

function rowBookedLabel(row: Available['rows'][number]): string {
  if (row.actualUsd !== null) {
    return `booked $${row.actualUsd}`;
  }
  if (row.state === 'released') {
    return 'nothing booked';
  }
  return 'charge unknown (unresolved)';
}

function expenseUnavailableText(first: AttemptExpensePage): string {
  if (first.state === 'unavailable' && first.coverage === 'not-recorded') {
    return 'No expense was recorded for this attempt (not recorded, not zero).';
  }
  return 'The expense is unavailable: corrupt record (not zero).';
}

type UsageProps = Readonly<{
  hasAttempt: boolean;
  loading: boolean;
  readFailed: boolean;
  onRetry: () => void;
  pages: readonly AttemptExpensePage[];
  hasMore: boolean;
  onMore: () => void;
}>;

function usageExpenseStatus(props: UsageProps): ReactNode | undefined {
  const first = props.pages[0];
  if (!props.hasAttempt) {
    return <p>No attempt is selected: expense not applicable.</p>;
  }
  if (props.readFailed) {
    return (
      <ReadFailed onRetry={props.onRetry}>
        The expense could not be read.
      </ReadFailed>
    );
  }
  if (props.loading || !first) {
    return <p>Loading the expense.</p>;
  }
  if (
    first.state === 'unavailable' ||
    props.pages.some((page) => page.state === 'unavailable')
  ) {
    return <p>{expenseUnavailableText(first)}</p>;
  }
  return undefined;
}

function DispatchExpenseRows({
  rows,
}: Readonly<{ rows: Available['rows'] }>) {
  if (rows.length === 0) {
    return <p>No dispatch recorded.</p>;
  }
  return (
    <ul>
      {rows.map((row) => (
        <li key={row.usageOrdinal}>
          Dispatch {row.usageOrdinal} ·{' '}
          {row.step
            ? `step ${String(row.step.ordinal)} (${row.step.logicalAttemptId})`
            : 'no step recorded'}{' '}
          · {row.state} · {row.disposition}
          {row.held ? ' · held' : ''} · reserved{' '}
          {usdOfMicro(row.reservedMicrousd)} · {rowBookedLabel(row)} ·{' '}
          {row.final
            ? `${row.final.source}: ${tokenText(row.final.inputTokens)} in / ${tokenText(row.final.outputTokens)} out`
            : 'not finalized'}
        </li>
      ))}
    </ul>
  );
}

function AttemptExpenseDetails({
  first,
  pages,
  hasMore,
  onMore,
}: Readonly<{
  first: Available;
  pages: readonly AttemptExpensePage[];
  hasMore: boolean;
  onMore: () => void;
}>) {
  const rows = pages.flatMap((page) =>
    page.state === 'available' ? page.rows : [],
  );
  return (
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
        {allowanceLimitText(first.allowance)}
      </p>
      <p>Diagnostic budget: not recorded</p>
      <p>Dispatch state, not an inferred send</p>
      <DispatchExpenseRows rows={rows} />
      {hasMore && (
        <Button type="button" variant="outline" onClick={onMore}>
          Load more
        </Button>
      )}
    </>
  );
}

/** The selected attempt's recorded expense. Plain text; dispatch state is not proof of a send. */
export function UsageView(props: UsageProps) {
  const first = props.pages[0];
  const status = usageExpenseStatus(props);
  const available =
    first?.state === 'available' ? first : undefined;
  return (
    <section aria-labelledby="attempt-usage" className="space-y-2">
      <h3 id="attempt-usage" className="font-medium">
        Attempt expense
      </h3>
      {status ??
        (available ? (
          <AttemptExpenseDetails
            first={available}
            pages={props.pages}
            hasMore={props.hasMore}
            onMore={props.onMore}
          />
        ) : (
          <p>Loading the expense.</p>
        ))}
    </section>
  );
}