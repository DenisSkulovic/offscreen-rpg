import type {
  AccountUsage,
  LimitUsage,
  ModeUsage,
} from '@offscreen/admin/schemas';
import {
  LocalTime,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@offscreen/design-system';
import { accountLifetimeLimit, MODE_MEANING, MODE_NAME } from '../modes';
import { formatUsd } from '../money';
import { describeScope } from '../scopes';
import { ControlSection } from './control-section';
import { SpendingByScope, type SpendingProps } from './spending-by-scope';

interface UsageViewProps {
  ownerTag: string;
  targetUserId: string;
  usage: AccountUsage;
}

/** The figures of one read, the scripted and the live mode apart (ADW-6, ADW-8, ADW-48). */
export function UsageView({ ownerTag, targetUserId, usage }: UsageViewProps) {
  const observed = (
    <p className="text-sm">
      Observed at <LocalTime iso={usage.observedAt} />
    </p>
  );
  if (usage.status === 'missingAccount') {
    return (
      <>
        <p>This user has no Usage account.</p>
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

function ModeFigures(figures: SpendingProps) {
  const { mode, usage } = figures;
  return (
    <ControlSection
      title={`${MODE_NAME[mode]} mode (${MODE_MEANING[mode]})`}
      level={3}
    >
      <LimitsTable name={MODE_NAME[mode]} mode={usage} />
      <SpendingByScope {...figures} />
    </ControlSection>
  );
}

const AMOUNT_COLUMN = 'text-right tabular-nums';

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
          <TableHead className={AMOUNT_COLUMN}>Amount</TableHead>
          <TableHead className={AMOUNT_COLUMN}>Counted</TableHead>
          <TableHead className={AMOUNT_COLUMN}>Settled</TableHead>
          <TableHead className={AMOUNT_COLUMN}>Held</TableHead>
          <TableHead className={AMOUNT_COLUMN}>Remaining</TableHead>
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
      <TableCell className={AMOUNT_COLUMN}>
        {formatUsd(limit.limitMicrousd)}
      </TableCell>
      <TableCell className={AMOUNT_COLUMN}>
        {formatUsd(limit.countedMicrousd)}
      </TableCell>
      <TableCell className={AMOUNT_COLUMN}>
        {formatUsd(limit.settledMicrousd)}
      </TableCell>
      <TableCell className={AMOUNT_COLUMN}>
        {formatUsd(limit.heldMicrousd)}
      </TableCell>
      <TableCell className={AMOUNT_COLUMN}>
        {formatUsd(limit.remainingMicrousd)}
      </TableCell>
    </TableRow>
  );
}
