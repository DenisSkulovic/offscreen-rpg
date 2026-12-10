import type {
  AccountUsage,
  LimitUsage,
  Mode,
  ModeUsage,
} from '@offscreen/admin/schemas';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@offscreen/design-system';
import { formatUsd } from '../money';

export type ReadableAccountUsage = Extract<AccountUsage, { status: 'account' }>;

export const MODE_NAME = { scripted: 'Scripted', live: 'Live' } as const;

/** What an amount in each mode means. Scripted play costs no supplier money. */
export const MODE_MEANING = {
  scripted: 'simulated amounts, not real money',
  live: 'real provider expense',
} as const satisfies Record<Mode, string>;

/** The limit an allowance change sets: the account's lifetime limit in one mode, if it exists. */
export function accountLifetimeLimit(mode: ModeUsage): LimitUsage | undefined {
  return mode.limits.find(
    (limit) => limit.scope === 'account' && limit.window === 'lifetime',
  );
}

/* Every limit a mode can have, so a missing one reads "Not set", never zero. */
const LIMIT_SLOTS = [
  ['account', 'lifetime', 'Account lifetime'],
  ['account', 'day', 'Account day'],
  ['platform', 'lifetime', 'Platform lifetime'],
  ['platform', 'day', 'Platform day'],
] as const;

function LimitsTable({ limits }: { limits: LimitUsage[] }) {
  if (limits.length === 0) {
    return <p>No limits are set in this mode.</p>;
  }
  return (
    <Table>
      <TableHeader>
        <TableRow>
          <TableHead>Limit</TableHead>
          <TableHead>Version</TableHead>
          <TableHead>Amount</TableHead>
          <TableHead>Counted</TableHead>
          <TableHead>Settled</TableHead>
          <TableHead>Held</TableHead>
          <TableHead>Remaining</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {LIMIT_SLOTS.map(([scope, window, name]) => {
          const limit = limits.find(
            (candidate) =>
              candidate.scope === scope && candidate.window === window,
          );
          return (
            <TableRow key={name}>
              <TableCell>{name}</TableCell>
              {limit ? (
                <>
                  <TableCell>version {limit.version}</TableCell>
                  <TableCell>{formatUsd(limit.limitMicrousd)}</TableCell>
                  <TableCell>{formatUsd(limit.countedMicrousd)}</TableCell>
                  <TableCell>{formatUsd(limit.settledMicrousd)}</TableCell>
                  <TableCell>{formatUsd(limit.heldMicrousd)}</TableCell>
                  <TableCell>{formatUsd(limit.remainingMicrousd)}</TableCell>
                </>
              ) : (
                <TableCell colSpan={6}>Not set</TableCell>
              )}
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

function SettledBySource({
  sources,
}: {
  sources: ModeUsage['settledBySource'];
}) {
  const entries = Object.entries(sources);
  return (
    <div>
      <h4 className="font-semibold">Settled cost by source</h4>
      {entries.length === 0 ? (
        <p>No settled cost is recorded.</p>
      ) : (
        <ul className="list-disc pl-5">
          {entries.map(([source, microusd]) => (
            <li key={source}>
              {source}: {formatUsd(microusd)}
            </li>
          ))}
        </ul>
      )}
      <p className="text-sm text-muted-foreground">
        Recorded Usage expenditure. Not a supplier invoice.
      </p>
    </div>
  );
}

function ModeFigures({ mode, usage }: { mode: Mode; usage: ModeUsage }) {
  const headingId = `usage-mode-${mode}`;
  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h3 id={headingId} className="font-semibold">
        {MODE_NAME[mode]} mode ({MODE_MEANING[mode]})
      </h3>
      <LimitsTable limits={usage.limits} />
      <SettledBySource sources={usage.settledBySource} />
    </section>
  );
}

export function UsageView({ usage }: { usage: AccountUsage }) {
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
    <div className="space-y-4">
      {observed}
      <p className="break-all">Usage account {usage.accountId}</p>
      <p>
        {usage.enabled
          ? 'The account is enabled. This does not mean spending can start.'
          : 'The account is disabled. Setting a limit does not enable it.'}
      </p>
      <ModeFigures mode="scripted" usage={usage.modes.scripted} />
      <ModeFigures mode="live" usage={usage.modes.live} />
    </div>
  );
}
