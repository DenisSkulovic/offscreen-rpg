import type { AccountUsage } from '@offscreen/admin/schemas';
import { accountUsageOptions } from '../queries';
import { FreezeChange, FreezeSummary } from './freeze-control';

/** The freezes that bear on one account, and the change of its own (ADW-35). */
export function AccountFreeze({
  ownerTag,
  targetUserId,
  usage,
  canChange,
  figuresAreCurrent,
}: {
  ownerTag: string;
  targetUserId: string;
  usage: AccountUsage;
  canChange: boolean;
  figuresAreCurrent: boolean;
}) {
  return (
    <section aria-labelledby="freeze-heading" className="space-y-3">
      <h3 id="freeze-heading" className="font-semibold">
        Freeze
      </h3>
      <FreezeSummary
        subject="The whole platform"
        state={usage.platformFreeze}
      />
      {usage.status === 'account' && (
        <>
          <FreezeSummary subject="This account" state={usage.accountFreeze} />
          {canChange && (
            <FreezeChange
              ownerTag={ownerTag}
              userId={targetUserId}
              accountId={usage.accountId}
              state={usage.accountFreeze}
              unfreezeEffect={
                usage.platformFreeze?.frozen
                  ? 'This account is no longer frozen, but the whole platform is: no new provider call is authorized until that is unfrozen too.'
                  : 'New provider calls are allowed again, within the allowance.'
              }
              readKey={accountUsageOptions(ownerTag, targetUserId).queryKey}
              stateIsCurrent={figuresAreCurrent}
            />
          )}
        </>
      )}
    </section>
  );
}
