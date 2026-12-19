'use client';

import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import type { InspectionSteps } from '@offscreen/story-play/renewal/schemas';
import { useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { useDevEvents } from '../live/use-dev-events';
import {
  changesOptions,
  isConcealed,
  startRead,
  stepsOptions,
} from '../queries';
import { FilesPanel } from './files-panel';
import { isSettled, StepsPanel, attemptsOf } from './steps-panel';

const POLL_RUNNING_MS = 2_000;
const POLL_OTHER_MS = 15_000;
const POLL_MAX_MS = 30_000;

function passageOf(
  steps: InspectionSteps | undefined,
  attempt: string | undefined,
): number | null {
  if (steps === undefined) {
    return null;
  }
  const all = attemptsOf(steps);
  const chosen = all.find((a) => a.attempt.attemptId === attempt) ?? all.at(-1);
  return chosen?.step.passage ?? null;
}

/** The steps read, polled with backing-off intervals while there is no live stream (SWB-9). */
function useSteps(ownerTag: string, storyId: string, polling: boolean) {
  const steps = useQuery({
    ...stepsOptions(ownerTag, storyId),
    refetchInterval: (query) => {
      if (!polling) {
        return false;
      }
      const { data, errorUpdateCount } = query.state;
      const latest = data && attemptsOf(data).at(-1);
      const base =
        latest && !isSettled(latest.attempt) ? POLL_RUNNING_MS : POLL_OTHER_MS;
      return Math.min(base * 2 ** errorUpdateCount, POLL_MAX_MS);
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
export function InspectionSession({
  storyId,
  ownerTag,
  documentsElement,
  agentElement,
  attempt,
  onPickAttempt,
  onConcealed,
}: Readonly<{
  storyId: string;
  ownerTag: string;
  documentsElement: HTMLElement | null;
  agentElement: HTMLElement | null;
  attempt: string | undefined;
  onPickAttempt: (attemptId: string | undefined) => void;
  onConcealed: () => void;
}>) {
  const { connection, preview, previewUnavailable } = useDevEvents({
    storyId,
    ownerTag,
  });
  const polling = connection !== 'live';
  const { steps, shown } = useSteps(ownerTag, storyId, polling);
  // Changes are read only for the open documents panel and the selected attempt's passage.
  const passage = documentsElement ? passageOf(shown, attempt) : null;
  const changes = useInfiniteQuery({
    ...changesOptions(ownerTag, storyId, passage ?? 0),
    enabled: passage !== null,
  });
  const concealed = isConcealed(steps.error) || isConcealed(changes.error);
  useLayoutEffect(() => {
    if (concealed) {
      onConcealed();
    }
  }, [concealed, onConcealed]);
  if (concealed) {
    return null;
  }
  const common = {
    steps: shown,
    loading: steps.isPending,
    failed: steps.isError,
    onRetry: startRead(steps.refetch),
    picked: attempt,
  };
  return (
    <>
      {documentsElement &&
        createPortal(
          <>
            <h2 className="font-semibold">Documents</h2>
            <FilesPanel {...common} changes={changes} />
          </>,
          documentsElement,
        )}
      {agentElement &&
        createPortal(
          <>
            <h2 className="font-semibold">Agent execution</h2>
            <StepsPanel
              {...common}
              onPick={onPickAttempt}
              live={{ connection, preview, unavailable: previewUnavailable }}
            />
          </>,
          agentElement,
        )}
    </>
  );
}
