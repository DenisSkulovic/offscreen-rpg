'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { chosenAttempt, listAttempts } from '../attempts';
import { pollInterval } from '../poll-interval';
import { changesOptions, stepsOptions } from '../queries';
import { isConcealed } from '../refusals';
import { startRead } from '../start-read';
import { useDevEvents } from './use-dev-events';

/** The steps read, polled with backing-off intervals while there is no live stream (SWB-9). */
function useSteps(ownerTag: string, storyId: string, polling: boolean) {
  const steps = useQuery({
    ...stepsOptions(ownerTag, storyId),
    refetchInterval: (query) => {
      if (!polling) {
        return false;
      }
      return pollInterval(query.state.data, query.state.errorUpdateCount);
    },
  });
  // A failed re-read may mean the grant changed: show nothing until one succeeds.
  return { steps, shown: steps.isError ? undefined : steps.data };
}

/**
 * One read of the steps for both panels, mounted only while a panel is open. The read has
 * `gcTime: 0`, so nothing read stays cached once this unmounts (SWB-23). Without a stream, the
 * read repeats at bounded, backing-off intervals (SWB-9).
 */
export function useInspectionEvidence({
  storyId,
  ownerTag,
  attempt,
  withChanges,
}: {
  storyId: string;
  ownerTag: string;
  attempt: string | undefined;
  /** Changes are read only for the open documents panel. */
  withChanges: boolean;
}) {
  const { connection, preview, previewUnavailable } = useDevEvents({
    storyId,
    ownerTag,
  });
  const { steps, shown } = useSteps(ownerTag, storyId, connection !== 'live');
  const attempts = shown && listAttempts(shown);
  const chosen = attempts && chosenAttempt(attempts, attempt);
  const passage = withChanges ? (chosen?.step.passage ?? null) : null;
  const changes = useInfiniteQuery({
    ...changesOptions(ownerTag, storyId, passage ?? 0),
    enabled: passage !== null,
  });
  return {
    concealed: isConcealed(steps.error) || isConcealed(changes.error),
    changes,
    /** What both panels show: absent while the read is pending or failed. */
    read: {
      attempts,
      chosen,
      loading: steps.isPending,
      failed: steps.isError,
      onRetry: startRead(steps.refetch),
    },
    live: { connection, preview, unavailable: previewUnavailable },
  };
}
