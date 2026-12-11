'use client';
import { isOwnerRefusal } from '@offscreen/authn-web';

import { type QueryState, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { PlayerPhase } from '@offscreen/story-play/schemas';
import { type StorySnapshot, storyViewOptions } from '../queries';

const DELAYS_MS = [2_000, 5_000, 10_000] as const;

/**
 * Phases that only admitted work produces. A command that was sent but not acknowledged leaves
 * the story in the phase it was in, so it starts no polling (LWP §5).
 */
const IN_PROGRESS = new Set<PlayerPhase>([
  'preparing',
  'writing',
  'researching',
  'awaiting_publication',
]);

/** The error count at the last successful read: failures since then drive the backoff. */
const errorsBeforeSuccess = new WeakMap<object, number>();

function pollDelay(query: {
  state: QueryState<StorySnapshot>;
}): number | false {
  const { data, error, status, errorUpdateCount } = query.state;
  if (status !== 'error') {
    errorsBeforeSuccess.set(query, errorUpdateCount);
  }
  if (data?.kind !== 'story' || !IN_PROGRESS.has(data.view.phase)) {
    return false;
  }
  if (isOwnerRefusal(error)) {
    return false;
  }
  const failures =
    errorUpdateCount - (errorsBeforeSuccess.get(query) ?? errorUpdateCount);
  return DELAYS_MS[Math.min(failures, DELAYS_MS.length - 1)]!;
}

/**
 * Polls the story while `enabled`, which is while no live stream is accepted. TanStack Query
 * itself holds the interval in a hidden tab and pauses the read offline.
 */
export function useProgressFallback(
  ownerTag: string,
  storyId: string,
  enabled: boolean,
) {
  // Spreads viewers that lost the stream together.
  const [jitter] = useState(() => 1 + Math.random() * 0.1);
  const options = storyViewOptions(ownerTag, storyId);
  return useQuery({
    ...options,
    refetchInterval: (query) => {
      const delay = pollDelay(query);
      return enabled && delay !== false ? delay * jitter : false;
    },
    // This observer only polls; the screen's own observer does the other reads.
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
