import type {
  AccountUsage,
  LimitUsage,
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
import { accountLifetimeLimit, MODE_MEANING, MODE_NAME } from '../modes';
import { formatUsd } from '../money';
import { LocalTime } from './local-time';
import {
  describeScope,
  SpendingByScope,
  type SpendingProps,
} from './spending-by-scope';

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

function LimitsTable({ name, mode }: { name: string; mode: ModeUsage }) {
  if (mode.limits.length === 0) {
    return <p>No limits are set in this mode.</p>;
  }
  return (
    <Table aria-label={`${name} limits`}>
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

function ModeFigures(figures: SpendingProps) {
  const { mode, usage } = figures;
  const headingId = `usage-mode-${mode}`;
  return (
    <section aria-labelledby={headingId} className="space-y-2">
      <h3 id={headingId} className="font-semibold">
        {MODE_NAME[mode]} mode ({MODE_MEANING[mode]})
      </h3>
      <LimitsTable name={MODE_NAME[mode]} mode={usage} />
      <SpendingByScope {...figures} />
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
  const observed = (
    <p className="text-sm">
      Observed at <LocalTime iso={usage.observedAt} />
    </p>
  );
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
      {(['scripted', 'live'] as const).map((mode) => (
        <ModeFigures
          key={mode}
          mode={mode}
          usage={usage.modes[mode]}
          observedAt={usage.observedAt}
          ownerTag={ownerTag}
          targetUserId={targetUserId}
        />
      ))}
    </div>
  );
}
