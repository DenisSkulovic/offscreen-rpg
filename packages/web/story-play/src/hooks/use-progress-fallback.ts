'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { storyViewOptions } from '../queries';
import { storyPollDelay } from '../poll-delay';

/**
 * Polls the story while its work is unsettled, seldom while a stream is live. TanStack Query
 * itself holds the interval in a hidden tab and pauses the read offline.
 */
export function useProgressFallback(
  ownerTag: string,
  storyId: string,
  live: boolean,
) {
  // Spreads viewers that lost the stream together.
  const [lateness] = useState(() => 1 + Math.random() * 0.1);
  const options = storyViewOptions(ownerTag, storyId);
  return useQuery({
    ...options,
    refetchInterval: (query) => storyPollDelay(query, live, lateness),
    // This observer only polls; the screen's own observer does the other reads.
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
