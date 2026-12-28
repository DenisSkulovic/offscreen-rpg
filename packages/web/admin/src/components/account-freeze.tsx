import { useQuery } from '@tanstack/react-query';
import type { AccountUsage } from '@offscreen/admin/schemas';
import { accountOptions, accountUsageOptions } from '../queries';
import { isNotAvailable } from '../refusals';
import { ControlSection } from './control-section';
import { FreezeChange } from './freeze-change';
import { FreezeSummary } from './freeze-summary';

interface AccountFreezeProps {
  ownerTag: string;
  targetUserId: string;
  usage: AccountUsage;
  /** The operator holds the grant to freeze and unfreeze this account. */
  changeable: boolean;
  /** False while a read is running or has failed: no new change may start then. */
  current: boolean;
}

/** The freezes that bear on one account, and the change of its own (ADW-35, ADW-63). */
export function AccountFreeze({
  ownerTag,
  targetUserId,
  usage,
  changeable,
  current,
}: AccountFreezeProps) {
  // Read by the account summary, under its own grant; this only looks and never asks.
  const account = useQuery({
    ...accountOptions(ownerTag, targetUserId),
    enabled: false,
  });
  const accountName = isNotAvailable(account.error)
    ? undefined
    : account.data?.name;
  return (
    <ControlSection title="Freeze" level={3}>
      <FreezeSummary
        subject="The whole platform"
        state={usage.platformFreeze}
      />
      {usage.status === 'account' && (
        <>
          <FreezeSummary subject="This account" state={usage.accountFreeze} />
          {changeable && (
            <FreezeChange
              ownerTag={ownerTag}
              userId={targetUserId}
              accountId={usage.accountId}
              accountName={accountName}
              state={usage.accountFreeze}
              unfreezeEffect={
                usage.platformFreeze?.frozen
                  ? 'This account is no longer frozen, but the whole platform is: no new provider call is authorized until that is unfrozen too.'
                  : 'New provider calls are allowed again, within the allowance.'
              }
              readKey={accountUsageOptions(ownerTag, targetUserId).queryKey}
              current={current}
            />
          )}
        </>
      )}
    </ControlSection>
  );
}
