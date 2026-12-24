'use client';

import { useQuery } from '@tanstack/react-query';
import {
  Loading,
  FirstRead,
  ReadFailure,
  Skeleton,
} from '@offscreen/design-system';
import { platformFreezeOptions } from '../queries';
import { isNotAvailable } from '../refusals';
import { ControlSection } from './control-section';
import { FreezeChange } from './freeze-change';
import { FreezeSummary } from './freeze-summary';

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
          <ReadFailure
            title="The platform’s freeze could not be refreshed."
            onRetry={read.refetch}
            retrying={read.isFetching}
          />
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
  return (
    <FirstRead
      failed={read.isError}
      title="The platform’s freeze could not be loaded."
      onRetry={read.refetch}
      retrying={read.isFetching}
    >
      <Loading label="Loading the platform’s freeze">
        <Skeleton className="h-10 w-full" />
      </Loading>
    </FirstRead>
  );
}
