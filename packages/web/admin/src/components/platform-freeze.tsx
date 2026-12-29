'use client';

import { useQuery } from '@tanstack/react-query';
import { platformFreezeOptions } from '../queries';
import { ControlSection } from './control-section';
import { FreezeChange } from './freeze-change';
import { FreezeRead } from './freeze-read';
import { FreezeSummary } from './freeze-summary';

/** The platform's freeze, for an operator who may change it (ADW-63). */
export function PlatformFreeze({ ownerTag }: { ownerTag: string }) {
  const options = platformFreezeOptions(ownerTag);
  const read = useQuery(options);
  return (
    <ControlSection title="Freeze" level={2}>
      <FreezeRead read={read} subject="The platform’s freeze">
        {({ freeze }, current, gone) => (
          <>
            {!gone && (
              <FreezeSummary subject="The whole platform" state={freeze} />
            )}
            <FreezeChange
              ownerTag={ownerTag}
              userId={null}
              accountId={null}
              state={freeze}
              unfreezeEffect="New provider calls are allowed again, within each allowance, except for accounts that are frozen themselves."
              readKey={options.queryKey}
              current={current}
              gone={gone}
            />
          </>
        )}
      </FreezeRead>
    </ControlSection>
  );
}
