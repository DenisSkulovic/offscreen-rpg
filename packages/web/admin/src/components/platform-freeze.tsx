'use client';

import { useQuery } from '@tanstack/react-query';
import { platformFreezeOptions } from '../queries';
import { isNotAvailable } from '../refusals';
import { ControlSection } from './control-section';
import { FreezeChange } from './freeze-change';
import { FreezeSummary } from './freeze-summary';
import { Loading, ReadFailure } from './read-states';

/** The platform's freeze, for an operator who may change it (ADW-35). */
export function PlatformFreeze({ ownerTag }: { ownerTag: string }) {
  return (
    <ControlSection title="Freeze" level={2}>
      <PlatformFreezeState ownerTag={ownerTag} />
    </ControlSection>
  );
}

function PlatformFreezeState({ ownerTag }: { ownerTag: string }) {
  const options = platformFreezeOptions(ownerTag);
  const read = useQuery(options);
  // Refused comes first: after access is withdrawn, nothing read earlier stays on screen.
  if (isNotAvailable(read.error)) {
    return <p>The platform’s freeze is not available.</p>;
  }
  if (read.data) {
    return (
      <>
        {read.isError && (
          <ReadFailure what="The platform’s freeze" onRetry={read.refetch} />
        )}
        <FreezeSummary subject="The whole platform" state={read.data.freeze} />
        <FreezeChange
          ownerTag={ownerTag}
          userId={null}
          accountId={null}
          state={read.data.freeze}
          unfreezeEffect="New provider calls are allowed again, within each allowance, except for accounts that are frozen themselves."
          readKey={options.queryKey}
          current={!read.isError && !read.isFetching}
        />
      </>
    );
  }
  if (read.isError) {
    return <ReadFailure what="The platform’s freeze" onRetry={read.refetch} />;
  }
  return <Loading what="the platform’s freeze" className="h-10 w-full" />;
}
