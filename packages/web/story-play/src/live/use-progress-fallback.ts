'use client';
import { isOwnerRefusal } from '@offscreen/web-http';

import { type QueryState, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import type { StoryView } from '@offscreen/story-play/schemas';
import {
  type PassageRead,
  type StorySnapshot,
  storyViewOptions,
} from '../queries';

const DELAYS_MS = [2_000, 5_000, 10_000] as const;
/** Successful reads of a held story that has not changed. */
const HELD_DELAYS_MS = [2_000, 5_000, 10_000, 30_000] as const;

/** A held step, or a pending illustration (SPW-48): waiting on work that settles on its own. */
const isHeld = (view: StoryView) =>
  view.continuation?.state === 'held' ||
  view.passage?.illustration?.state === 'pending';

/** A step in progress or held, or an illustration pending: work that has not settled. Failed is settled; it waits for a click. */
const inProgress = (view: StoryView) =>
  view.continuation?.state === 'writing' || isHeld(view);

/** The error count at the last successful read: failures since then drive the backoff. */
const errorsBeforeSuccess = new WeakMap<object, number>();
/** The view a hold was first read with, and the read count at that point. */
const heldSince = new WeakMap<object, { view: string; reads: number }>();

/** Unchanged held reads back off; any change of the view starts again. */
function heldDelay(query: object, view: string, reads: number): number {
  const since = heldSince.get(query);
  if (since?.view !== view) {
    heldSince.set(query, { view, reads });
    return HELD_DELAYS_MS[0];
  }
  const step = Math.min(reads - since.reads, HELD_DELAYS_MS.length - 1);
  return HELD_DELAYS_MS[step] ?? HELD_DELAYS_MS[0];
}

/** The delay before the next read of unsettled work, or false once it has settled or the owner is refused. */
function pollDelay<T>(
  query: { state: QueryState<T> },
  unsettled: (data: T | undefined) => 'writing' | 'held' | false,
): number | false {
  const { data, error, status, errorUpdateCount } = query.state;
  if (status !== 'error') {
    errorsBeforeSuccess.set(query, errorUpdateCount);
  }
  const work = unsettled(data);
  if (!work || isOwnerRefusal(error)) {
    return false;
  }
  const failures =
    errorUpdateCount - (errorsBeforeSuccess.get(query) ?? errorUpdateCount);
  if (failures === 0 && work === 'held') {
    return heldDelay(query, JSON.stringify(data), query.state.dataUpdateCount);
  }
  return DELAYS_MS[Math.min(failures, DELAYS_MS.length - 1)] ?? DELAYS_MS[0];
}

const storyWork = (data: StorySnapshot | undefined) => {
  if (data?.kind !== 'story' || !inProgress(data.view)) {
    return false;
  }
  return isHeld(data.view) ? 'held' : 'writing';
};

/** A past passage's pending illustration is read again on the held backoff (SPW-48). */
export const passagePollDelay = (query: { state: QueryState<PassageRead> }) =>
  pollDelay(query, (data) =>
    data?.kind === 'passage' && data.passage.illustration?.state === 'pending'
      ? 'held'
      : false,
  );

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
      const delay = pollDelay(query, storyWork);
      return enabled && delay !== false ? delay * jitter : false;
    },
    // This observer only polls; the screen's own observer does the other reads.
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
