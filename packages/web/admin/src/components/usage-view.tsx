import { useState } from 'react';
import type {
  AccountUsage,
  LimitUsage,
  Mode,
  ModeUsage,
  UsageScope,
} from '@offscreen/admin/schemas';
import {
  Button,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@offscreen/design-system';
import { formatUsd } from '../money';
import { readSpendingPage } from '../queries';
import { LocalTime } from './local-time';

export type ReadableAccountUsage = Extract<AccountUsage, { status: 'account' }>;

export const MODE_NAME = { scripted: 'Scripted', live: 'Live' } as const;

/** What an amount in each mode means. Scripted play costs no supplier money. */
export const MODE_MEANING = {
  scripted: 'simulated amounts, not real money',
  live: 'real provider expense',
} as const satisfies Record<Mode, string>;

const isEverything = (scope: UsageScope) =>
  scope.source === null && scope.provider === null && scope.item === null;

/** The limit an allowance change sets: the account's lifetime limit over all spending in one mode, if it exists. */
export function accountLifetimeLimit(mode: ModeUsage): LimitUsage | undefined {
  return mode.limits.find(
    (limit) =>
      limit.payer === 'account' &&
      limit.window === 'lifetime' &&
      isEverything(limit.scope),
  );
}

/** What a scope covers: all spending, a kind of usage, a supplier or a model. */
function describeScope({ source, provider, item }: UsageScope): string {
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

const describeWindow = (limit: LimitUsage): string =>
  limit.window === 'elapsed'
    ? `${String(limit.durationMinutes)} minutes since first use`
    : limit.window;

const PAYER_NAME = { account: 'Account', platform: 'Platform' } as const;

function LimitRow({ limit }: { limit: LimitUsage }) {
  return (
    <TableRow>
      <TableCell>
        {PAYER_NAME[limit.payer]} {describeWindow(limit)}
      </TableCell>
      <TableCell>{describeScope(limit.scope)}</TableCell>
      <TableCell>version {limit.version}</TableCell>
      <TableCell>
        {limit.periodEnd === null ? (
          'No period end'
        ) : (
          <LocalTime iso={limit.periodEnd} />
        )}
      </TableCell>
      <TableCell>{formatUsd(limit.limitMicrousd)}</TableCell>
      <TableCell>{formatUsd(limit.countedMicrousd)}</TableCell>
      <TableCell>{formatUsd(limit.settledMicrousd)}</TableCell>
      <TableCell>{formatUsd(limit.heldMicrousd)}</TableCell>
      <TableCell>{formatUsd(limit.remainingMicrousd)}</TableCell>
    </TableRow>
  );
}

function LimitsTable({ mode }: { mode: ModeUsage }) {
  if (mode.limits.length === 0) {
    return <p>No limits are set in this mode.</p>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Limit</TableHead>
          <TableHead>Covers</TableHead>
          <TableHead>Version</TableHead>
          <TableHead>Period ends</TableHead>
          <TableHead>Amount</TableHead>
          <TableHead>Counted</TableHead>
          <TableHead>Settled</TableHead>
          <TableHead>Held</TableHead>
          <TableHead>Remaining</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {accountLifetimeLimit(mode) === undefined && (
          // The limit the form sets reads "Not set", never zero.
          <TableRow>
            <TableCell>Account lifetime</TableCell>
            <TableCell colSpan={8}>Not set</TableCell>
          </TableRow>
        )}
        {mode.limits.map((limit) => (
          <LimitRow
            key={JSON.stringify([
              limit.payer,
              limit.scope,
              limit.window,
              limit.durationMinutes,
            ])}
            limit={limit}
          />
        ))}
      </TableBody>
    </Table>
  );
}

interface FiguresProps {
  ownerTag: string;
  targetUserId: string;
  mode: Mode;
  usage: ModeUsage;
}

/** The pages of spending read so far, and the read of the next one. */
function useSpendingPages({
  ownerTag,
  targetUserId,
  mode,
  usage,
}: FiguresProps) {
  const [pages, setPages] = useState([usage.spending]);
  const [failed, setFailed] = useState(false);
  const [reading, setReading] = useState(false);
  const readNext = async (after: UsageScope) => {
    setReading(true);
    setFailed(false);
    try {
      const page = await readSpendingPage(ownerTag, targetUserId, mode, after);
      if (page.status === 'page') {
        setPages((read) => [...read, page]);
      } else {
        setFailed(true);
      }
    } catch {
      setFailed(true);
    } finally {
      setReading(false);
    }
  };
  return {
    scopes: pages.flatMap((page) => page.scopes),
    next: pages.at(-1)?.next ?? null,
    failed,
    reading,
    readNext,
  };
}

/** The spending by scope, one page at a time; the pages read so far stay until the figures are read again. */
function Spending(figures: FiguresProps) {
  const { scopes, next, failed, reading, readNext } = useSpendingPages(figures);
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
      {failed && <p role="alert">The next page could not be read right now.</p>}
      {next !== null && (
        <Button
          type="button"
          variant="outline"
          disabled={reading}
          onClick={() => {
            readNext(next).catch(() => undefined);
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

function ModeFigures(figures: FiguresProps) {
  const { mode, usage } = figures;
  const headingId = `usage-mode-${mode}`;
  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h3 id={headingId} className="font-semibold">
        {MODE_NAME[mode]} mode ({MODE_MEANING[mode]})
      </h3>
      <LimitsTable mode={usage} />
      <Spending {...figures} />
    </section>
  );
}

export function UsageView({
  usage,
  ownerTag,
  targetUserId,
}: {
  usage: AccountUsage;
  ownerTag: string;
  targetUserId: string;
}) {
  const observed = <p className="text-sm">Observed at {usage.observedAt}</p>;
  if (usage.status === 'missingAccount') {
    return (
      <>
        <p role="status">This user has no Usage account.</p>
        {observed}
      </>
    );
  }
  return (
    // Keyed by the read, so pages read after an older read never join a newer one.
    <div key={usage.observedAt} className="space-y-4">
      {observed}
      <p className="break-all">Usage account {usage.accountId}</p>
      <p>
        {usage.enabled
          ? 'The account is enabled. This does not mean spending can start.'
          : 'The account is disabled. Setting a limit does not enable it.'}
      </p>
      {(['scripted', 'live'] as const).map((mode) => (
        <ModeFigures
          key={mode}
          mode={mode}
          usage={usage.modes[mode]}
          ownerTag={ownerTag}
          targetUserId={targetUserId}
        />
      ))}
    </div>
  );
}
