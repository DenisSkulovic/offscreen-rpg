'use client';

import {
  useQuery,
  useQueryClient,
  type UseQueryResult,
} from '@tanstack/react-query';
import { Fragment } from 'react';
import type { AccountUsage } from '@offscreen/admin/schemas';
import {
  Button,
  Loading,
  LocalTime,
  Page,
  PageHeader,
  FirstRead,
  ReadFailure,
  Skeleton,
  TextLink,
} from '@offscreen/design-system';
import { AccountFreeze } from '../components/account-freeze';
import { AccountSummary } from '../components/account-summary';
import { AllowanceForm } from '../components/allowance-form';
import { ControlLink } from '../components/control-link';
import { ControlSection } from '../components/control-section';
import { UsageView } from '../components/usage-view';
import { useAccountGeneration } from '../hooks/use-account-generation';
import {
  accountFreezeOptions,
  accountMoneyKey,
  accountUsageOptions,
} from '../queries';
import { isNotAvailable } from '../refusals';

interface AccountDetailScreenProps {
  ownerTag: string;
  targetUserId: string;
  /** The operator holds an allowance grant, which also freezes; the server checks for which. */
  canSetAllowance: boolean;
  /** The operator holds the summary grant for this account; without it the summary is not asked for. */
  canReadSummary: boolean;
}

/** One account: who it is, whether it is stopped, its figures, and the changes the grants allow. */
export function AccountDetailScreen({
  ownerTag,
  targetUserId,
  canSetAllowance,
  canReadSummary,
}: AccountDetailScreenProps) {
  return (
    <Page width="wide">
      <nav aria-label="Control">
        <TextLink render={<ControlLink href="/control" />}>
          All accounts
        </TextLink>
      </nav>
      <PageHeader
        title="Account"
        description={
          <span className="break-all">Reference: {targetUserId}</span>
        }
      />
      <AccountSummary
        ownerTag={ownerTag}
        targetUserId={targetUserId}
        granted={canReadSummary}
      />
      <AccountFreeze
        ownerTag={ownerTag}
        targetUserId={targetUserId}
        changeable={canSetAllowance}
      />
      <AccountFigures
        ownerTag={ownerTag}
        targetUserId={targetUserId}
        canSetAllowance={canSetAllowance}
      />
    </Page>
  );
}

type FiguresProps = Omit<AccountDetailScreenProps, 'canReadSummary'>;

function AccountFigures(props: FiguresProps) {
  const usage = useQuery(
    accountUsageOptions(props.ownerTag, props.targetUserId),
  );
  // The freeze is read under the same grant; this only looks and never asks (ADW-5).
  const freeze = useQuery({
    ...accountFreezeOptions(props.ownerTag, props.targetUserId),
    enabled: false,
  });
  const client = useQueryClient();
  return (
    <ControlSection title="Usage" level={2}>
      <Button
        variant="outline"
        pending={usage.isFetching}
        onClick={() => {
          const queryKey = accountMoneyKey(props.ownerTag, props.targetUserId);
          client.refetchQueries({ queryKey }).catch(() => undefined);
        }}
      >
        Refresh figures
      </Button>
      <p role="status" className="text-sm text-muted-foreground">
        {usage.isFetching && usage.data ? 'Reading the figures again…' : ''}
      </p>
      {isNotAvailable(freeze.error) ? (
        <p>Usage is not available for this account.</p>
      ) : (
        <Figures {...props} usage={usage} />
      )}
    </ControlSection>
  );
}

function Figures({
  usage,
  ownerTag,
  targetUserId,
  canSetAllowance,
}: FiguresProps & { usage: UseQueryResult<AccountUsage> }) {
  const generation = useAccountGeneration(
    usage.data?.status === 'account' ? usage.data.accountId : null,
  );
  // Refused comes first: after access is withdrawn, nothing read earlier stays on screen.
  if (isNotAvailable(usage.error)) {
    return <p>Usage is not available for this account.</p>;
  }
  if (usage.data) {
    const parts = {
      ownerTag,
      targetUserId,
      usage: usage.data,
      current: !usage.isError && !usage.isFetching,
    };
    return (
      <>
        {usage.isError && (
          <NotRefreshed
            observedAt={usage.data.observedAt}
            onRetry={usage.refetch}
            retrying={usage.isFetching}
          />
        )}
        <UsageView
          ownerTag={ownerTag}
          targetUserId={targetUserId}
          usage={usage.data}
        />
        {/* One account's change state: another account, or none where there was one, starts empty. */}
        <Fragment key={generation}>
          {canSetAllowance && <AllowanceForm {...parts} />}
        </Fragment>
      </>
    );
  }
  return (
    <FirstRead
      failed={usage.isError}
      title="The figures could not be loaded."
      onRetry={usage.refetch}
      retrying={usage.isFetching}
    >
      <Loading label="Loading the figures">
        <Skeleton className="h-40 w-full" />
      </Loading>
    </FirstRead>
  );
}

interface NotRefreshedProps {
  observedAt: string;
  onRetry: () => Promise<unknown>;
  retrying: boolean;
}

/** Labels figures kept after a failed refresh with the time they were read (ADW-10). */
function NotRefreshed({ observedAt, onRetry, retrying }: NotRefreshedProps) {
  return (
    <>
      <ReadFailure
        title="The figures could not be refreshed."
        onRetry={onRetry}
        retrying={retrying}
      />
      <p>
        The figures below were read at <LocalTime iso={observedAt} /> and may be
        out of date.
      </p>
    </>
  );
}
