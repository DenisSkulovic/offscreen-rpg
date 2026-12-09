import type { AccountUsage, AccountUsageRule } from '@offscreen/admin/schemas';
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@offscreen/design-system';
import { formatUsd } from '../money';

export type ReadableAccountUsage = Extract<AccountUsage, { status: 'account' }>;

type Policy = ReadableAccountUsage['accountPolicy'];
type Lane = ReadableAccountUsage['administrativeContext'];

/** What an amount in each lane means. Scripted play costs no supplier money. */
export const TRANSPORT_LABEL = {
  scripted: 'scripted lane (simulated amounts, not real provider expense)',
  live: 'live lane (real provider expense)',
} as const;

const NO_LANE_STATE = {
  missing:
    'This account has no supplier lane to administer, so no policy, allowance or expenditure is shown.',
  ambiguous:
    'More than one supplier lane of one transport exists, so none is administered and no policy, allowance or expenditure is shown.',
} as const;

function describeWindow(window: AccountUsageRule['window']): string {
  switch (window.kind) {
    case 'lifetime':
      return 'Lifetime';
    case 'local_day':
      return `Local day (${window.zone})`;
    case 'anchored_duration':
      return `Every ${window.durationSeconds}s from ${window.anchor}`;
    case 'rolling':
      return `Rolling ${window.durationSeconds}s`;
  }
}

function describeSelector(selector: AccountUsageRule['selector']): string {
  const parts = Object.entries(selector ?? {}).map(
    ([name, value]) => `${name}=${value}`,
  );
  return parts.length === 0 ? 'Everything' : parts.join(', ');
}

function PolicyRules({ title, policy }: { title: string; policy: Policy }) {
  if (policy.status === 'missing') {
    return <p>{title}: no policy exists.</p>;
  }
  return (
    <Table>
      <TableCaption>
        {title}, revision {policy.revision}
      </TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead>Rule</TableHead>
          <TableHead>Window</TableHead>
          <TableHead>Applies to</TableHead>
          <TableHead>Limit</TableHead>
          <TableHead>Settled</TableHead>
          <TableHead>Held</TableHead>
          <TableHead>Remaining</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {policy.rules.map((rule) => (
          <TableRow key={rule.key}>
            <TableCell>{rule.key}</TableCell>
            <TableCell>{describeWindow(rule.window)}</TableCell>
            <TableCell>{describeSelector(rule.selector)}</TableCell>
            <TableCell>{formatUsd(rule.limitMicrousd)}</TableCell>
            <TableCell>{formatUsd(rule.settledMicrousd)}</TableCell>
            <TableCell>{formatUsd(rule.heldMicrousd)}</TableCell>
            <TableCell>{formatUsd(rule.remainingMicrousd)}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function LaneStatus({ lane }: { lane: Lane }) {
  const blockers = [
    lane.mode === 'disabled' && 'The lane is disabled.',
    lane.unresolvedEffect && 'An effect is unresolved.',
    lane.unacknowledgedHold && 'A hold is not acknowledged.',
    lane.resumeRequired && 'The lane needs to be resumed.',
  ].filter((blocker) => blocker !== false);
  return (
    <div>
      <p>
        Supplier lane: mode {lane.mode}, revision {lane.revision}.
      </p>
      {blockers.length === 0 ? (
        <p>
          No lane blocker is recorded. This does not mean spending can start.
        </p>
      ) : (
        <ul className="list-disc pl-5">
          {blockers.map((blocker) => (
            <li key={blocker}>{blocker}</li>
          ))}
        </ul>
      )}
    </div>
  );
}

function AccountFacts({
  usage,
}: {
  usage: Exclude<
    AccountUsage,
    { status: 'missingAccount' | 'ambiguousAccount' }
  >;
}) {
  return (
    <>
      <p className="text-sm">Observed at {usage.observedAt}</p>
      <p className="break-all">
        Usage account {usage.accountId} (revision {usage.accountRevision})
      </p>
      <p>
        {usage.enabled
          ? 'The account is enabled.'
          : 'The account is disabled. Setting an allowance does not enable it.'}
      </p>
    </>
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
  if (usage.status === 'ambiguousAccount') {
    return (
      <>
        <p role="status">
          This user has more than one Usage account, so no figures are shown.
        </p>
        {observed}
      </>
    );
  }
  const account = <AccountFacts usage={usage} />;
  if (usage.status === 'accountWithoutLane') {
    return (
      <div className="space-y-3">
        {account}
        <p role="status">{NO_LANE_STATE[usage.administrativeContext.status]}</p>
      </div>
    );
  }
  const { allowance, lifetimeUsage } = usage;
  return (
    <div className="space-y-3">
      {account}
      <p>Administered: {TRANSPORT_LABEL[usage.transport]}.</p>
      <p>
        {allowance.status === 'missing'
          ? 'No sponsored lifetime allowance is set.'
          : `Sponsored lifetime allowance: ${formatUsd(allowance.limitMicrousd)} (policy revision ${allowance.revision})`}
      </p>
      <div>
        <h3 className="font-semibold">
          Recorded Usage expenditure in this lane
        </h3>
        <p>Settled: {formatUsd(lifetimeUsage.settledMicrousd)}</p>
        <p>Held: {formatUsd(lifetimeUsage.heldMicrousd)}</p>
        <p className="text-sm text-muted-foreground">
          Not a supplier invoice. Funding source unknown.
        </p>
      </div>
      <PolicyRules title="Account rules" policy={usage.accountPolicy} />
      <PolicyRules title="Platform rules" policy={usage.platformPolicy} />
      <LaneStatus lane={usage.administrativeContext} />
    </div>
  );
}
