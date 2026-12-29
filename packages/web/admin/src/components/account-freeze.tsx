'use client';

import { useQuery } from '@tanstack/react-query';
import { Fragment } from 'react';
import type { AccountFreeze as AccountFreezeState } from '@offscreen/admin/schemas';
import { useAccountGeneration } from '../hooks/use-account-generation';
import {
  accountFreezeOptions,
  accountOptions,
  accountUsageOptions,
} from '../queries';
import { isNotAvailable } from '../refusals';
import { ControlSection } from './control-section';
import { FreezeChange } from './freeze-change';
import { FreezeRead } from './freeze-read';
import { FreezeSummary } from './freeze-summary';

interface AccountFreezeProps {
  ownerTag: string;
  targetUserId: string;
  /** The operator holds the grant to freeze and unfreeze this account. */
  changeable: boolean;
}

/**
 * The freezes that bear on one account, and the change of its own. They are read without the
 * figures, so that an account can be stopped while those fail (ADW-35, ADW-63, ADW-85).
 */
export function AccountFreeze({
  ownerTag,
  targetUserId,
  changeable,
}: AccountFreezeProps) {
  const read = useQuery(accountFreezeOptions(ownerTag, targetUserId));
  // Read by the figures, under the same grant; this only looks and never asks (ADW-5).
  const figures = useQuery({
    ...accountUsageOptions(ownerTag, targetUserId),
    enabled: false,
  });
  // One account's change state: another account, or none where there was one, starts empty.
  const generation = useAccountGeneration(
    read.data?.status === 'account' ? read.data.accountId : null,
  );
  return (
    <ControlSection title="Freeze" level={2}>
      <FreezeRead
        read={read}
        subject="The account’s freeze"
        refused={isNotAvailable(figures.error)}
      >
        {(data, current, gone) => (
          <Fragment key={generation}>
            <Freezes
              ownerTag={ownerTag}
              targetUserId={targetUserId}
              changeable={changeable}
              data={data}
              current={current}
              gone={gone}
            />
          </Fragment>
        )}
      </FreezeRead>
    </ControlSection>
  );
}

interface FreezesProps extends AccountFreezeProps {
  data: AccountFreezeState;
  /** False while a read is running or has failed: no new change may start then. */
  current: boolean;
  gone: boolean;
}

function Freezes({
  ownerTag,
  targetUserId,
  changeable,
  data,
  current,
  gone,
}: FreezesProps) {
  // Read by the account summary, under its own grant; this only looks and never asks.
  const account = useQuery({
    ...accountOptions(ownerTag, targetUserId),
    enabled: false,
  });
  return (
    <>
      {!gone && (
        <FreezeSummary
          subject="The whole platform"
          state={data.platformFreeze}
        />
      )}
      {data.status === 'account' && (
        <>
          {!gone && (
            <FreezeSummary subject="This account" state={data.accountFreeze} />
          )}
          {changeable && (
            <FreezeChange
              ownerTag={ownerTag}
              userId={targetUserId}
              accountId={data.accountId}
              accountName={
                isNotAvailable(account.error) ? undefined : account.data?.name
              }
              state={data.accountFreeze}
              unfreezeEffect={
                data.platformFreeze?.frozen
                  ? 'This account is no longer frozen, but the whole platform is: no new provider call is authorized until that is unfrozen too.'
                  : 'New provider calls are allowed again, within the allowance.'
              }
              readKey={accountFreezeOptions(ownerTag, targetUserId).queryKey}
              current={current}
              gone={gone}
            />
          )}
        </>
      )}
    </>
  );
}
