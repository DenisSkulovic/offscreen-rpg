'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffectEvent, useLayoutEffect } from 'react';
import { chosenAttempt, listAttempts } from '../attempts';
import { pollInterval } from '../poll-interval';
import { changesOptions, stepsOptions } from '../queries';
import { isConcealed } from '../refusals';
import { useDevEvents } from './use-dev-events';

export type InspectionEvidence = ReturnType<typeof useInspectionEvidence>;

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
  onConcealed,
}: {
  storyId: string;
  ownerTag: string;
  attempt: string | undefined;
  /** Changes are read only for the open documents panel. */
  withChanges: boolean;
  /** A read was refused: nothing read under this access may stay (SWB-2). */
  onConcealed: () => void;
}) {
  const { live, preview } = useDevEvents({ storyId, ownerTag });
  const steps = useQuery({
    ...stepsOptions(ownerTag, storyId),
    refetchInterval: ({ state }) =>
      !live && pollInterval(state.data, state.errorUpdateCount),
  });
  // A failed re-read may mean the grant changed: show nothing until one succeeds.
  const attempts = steps.isSuccess ? listAttempts(steps.data) : [];
  const chosen = chosenAttempt(attempts, attempt);
  const changes = useInfiniteQuery(
    changesOptions(
      ownerTag,
      storyId,
      withChanges ? (chosen?.step.passage ?? null) : null,
    ),
  );
  const concealed = isConcealed(steps.error) || isConcealed(changes.error);
  const reportConcealed = useEffectEvent(onConcealed);
  useLayoutEffect(() => {
    if (concealed) {
      reportConcealed();
    }
  }, [concealed]);
  return { concealed, steps, attempts, chosen, changes, preview };
}
