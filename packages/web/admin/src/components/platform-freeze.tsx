'use client';

import { useQuery } from '@tanstack/react-query';
import { platformFreezeOptions } from '../queries';
import { isNotAvailable } from '../refusals';
import { FreezeChange, FreezeSummary } from './freeze-control';
import { Loading, ReadFailure } from './read-states';

/** The platform's freeze, for an operator who may change it. */
export function PlatformFreeze({ ownerTag }: { ownerTag: string }) {
  return (
    <section aria-labelledby="platform-freeze-heading" className="space-y-3">
      <h2 id="platform-freeze-heading" className="text-lg font-semibold">
        Freeze
      </h2>
      <PlatformFreezeState ownerTag={ownerTag} />
    </section>
  );
}

function PlatformFreezeState({ ownerTag }: { ownerTag: string }) {
  const options = platformFreezeOptions(ownerTag);
  const read = useQuery(options);
  if (isNotAvailable(read.error)) {
    return <p role="status">The platform’s freeze is not available.</p>;
  }
  if (!read.data) {
    return read.isError ? (
      <ReadFailure what="The platform’s freeze" onRetry={read.refetch} />
    ) : (
      <Loading what="the platform’s freeze" className="h-10 w-full" />
    );
  }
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
        stateIsCurrent={!read.isError && !read.isFetching}
      />
    </>
  );
}
