'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useEffectEvent, useLayoutEffect, useState } from 'react';
import { chosenAttempt, isSettled, listAttempts } from '../attempts';
import { pollInterval } from '../poll-interval';
import { changesOptions, stepsOptions } from '../queries';
import { isConcealed } from '../refusals';
import { useDevEvents } from './use-dev-events';

export type InspectionEvidence = ReturnType<typeof useInspectionEvidence>;

/** The read of the steps, as often as the stream and the failures since the last success ask (SWB-9). */
function useSteps({
  storyId,
  ownerTag,
  live,
}: {
  storyId: string;
  ownerTag: string;
  live: boolean;
}) {
  // The query counts failed reads for good, so what had failed by the last success is left out.
  const [forgotten, setForgotten] = useState(0);
  const steps = useQuery({
    ...stepsOptions(ownerTag, storyId),
    refetchInterval: ({ state }) =>
      !live && pollInterval(state.data, state.errorUpdateCount - forgotten),
  });
  // The count is lower than what is forgotten once the stream's loss has reset the query.
  const failed = steps.errorUpdateCount;
  if (failed !== forgotten && (steps.isSuccess || failed < forgotten)) {
    setForgotten(failed);
  }
  return steps;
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
  const [running, setRunning] = useState<string>();
  const { live, preview } = useDevEvents({
    storyId,
    ownerTag,
    attempt: running,
  });
  const steps = useSteps({ storyId, ownerTag, live });
  // A failed re-read may mean the grant changed: show nothing until one succeeds.
  const attempts = steps.isSuccess ? listAttempts(steps.data) : [];
  const chosen = chosenAttempt(attempts, attempt);
  // While the steps are not read, the stream keeps the attempt it has: opening it anew on each loss
  // would pass by the waits between two openings (SWB-28).
  const next =
    chosen && !isSettled(chosen.attempt) ? chosen.attempt.attemptId : undefined;
  if (steps.isSuccess && next !== running) {
    setRunning(next);
  }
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
