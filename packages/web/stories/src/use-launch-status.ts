'use client';

import { queryOptions, useQuery } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import type { LaunchViewDto } from '@offscreen/story-play/schemas';
import { ApiError } from '@offscreen/web-http';
import { getLaunch } from './queries';
import { clearLaunchRecord, useLaunchRecord } from './use-launch';

/** Phases in which admitted work moves without the player. */
const MOVING = new Set<LaunchViewDto['phase']>([
  'queued',
  'initializing',
  'foundation_ready',
  'opening',
]);

/** 2 s, then 5 s, then 10 s, by the number of answers received. */
function interval(answers: number): number {
  if (answers < 5) {
    return 2_000;
  }
  if (answers < 10) {
    return 5_000;
  }
  return 10_000;
}

export function useLaunchStatus({
  launchId,
  ownerTag,
}: Readonly<{ launchId: string; ownerTag: string }>) {
  const stored = useLaunchRecord(ownerTag);
  const mine = stored?.launchId === launchId ? stored : null;
  // Kept for review after the stored pointer is cleared.
  const [kept, setKept] = useState(mine);
  if (mine && !kept) {
    setKept(mine);
  }

  const query = useQuery(
    // eslint-disable-next-line @tanstack/query/exhaustive-deps -- the token only authorizes the read; keyed on it, clearing the record would drop the view
    queryOptions({
      queryKey: ['stories', ownerTag, 'launch', launchId],
      queryFn: ({ signal }) =>
        getLaunch(ownerTag, launchId, mine?.quoteToken, signal),
      retry: false,
      staleTime: 0,
      refetchOnWindowFocus: false,
      refetchOnReconnect: false,
      // Polls acknowledged work only; Query pauses it in a hidden tab.
      refetchInterval: ({ state }) =>
        !state.error && state.data && MOVING.has(state.data.phase)
          ? interval(state.dataUpdateCount)
          : false,
    }),
  );

  // Any failure, including an address the transport refuses, leaves the outcome unknown.
  const error = query.error ?? undefined;
  const notAdmitted =
    error instanceof ApiError && error.code === 'launch_not_admitted';
  const received = query.data !== undefined;
  useEffect(() => {
    if (received || notAdmitted) {
      clearLaunchRecord(ownerTag, launchId);
    }
  }, [received, notAdmitted, ownerTag, launchId]);

  return {
    view: query.data,
    error,
    notAdmitted,
    certainAfter: certainAfterOf(error),
    premise:
      kept?.selection.kind === 'custom' ? kept.selection.premise : undefined,
    checking: query.isFetching,
    // A check while a read is in flight joins it.
    check: () => {
      query.refetch({ cancelRefetch: false }).catch(() => undefined);
    },
  };
}

/** When absence of an unknown launch can be proven; Story Play's problem schema allows it only on `launch_unknown`. */
function certainAfterOf(error: Error | undefined): string | undefined {
  const value =
    error instanceof ApiError ? error.problem?.certainAfter : undefined;
  return typeof value === 'string' ? value : undefined;
}
