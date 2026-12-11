'use client';
import { isOwnerRefusal } from '@offscreen/authn-web';

import { type QueryState, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { PlayerPhase } from '@offscreen/story-play/schemas';
import { type StorySnapshot, storyViewOptions } from '../queries';

const DELAYS_MS = [2_000, 5_000, 10_000] as const;
/** Successful reads of a held story that has not changed. */
const HELD_DELAYS_MS = [2_000, 5_000, 10_000, 30_000] as const;

/**
 * Phases of admitted work that has not settled, including a hold. A command that was sent but
 * not acknowledged leaves the story in the phase it was in, so it starts no polling (LWP §5).
 */
const IN_PROGRESS = new Set<PlayerPhase>([
  'preparing',
  'writing',
  'researching',
  'awaiting_publication',
  'held',
]);

/** The error count at the last successful read: failures since then drive the backoff. */
const errorsBeforeSuccess = new WeakMap<object, number>();
/** The view version a hold was first read with, and the read count at that point. */
const heldSince = new WeakMap<object, { version: string; reads: number }>();

/** Unchanged held reads back off; any change of the view starts again. */
function heldDelay(query: object, version: string, reads: number): number {
  const since = heldSince.get(query);
  if (since?.version !== version) {
    heldSince.set(query, { version, reads });
    return HELD_DELAYS_MS[0];
  }
  const step = Math.min(reads - since.reads, HELD_DELAYS_MS.length - 1);
  return HELD_DELAYS_MS[step] ?? HELD_DELAYS_MS[0];
}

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
  if (failures === 0 && data.view.phase === 'held') {
    return heldDelay(query, data.view.version, query.state.dataUpdateCount);
  }
  return DELAYS_MS[Math.min(failures, DELAYS_MS.length - 1)] ?? DELAYS_MS[0];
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
