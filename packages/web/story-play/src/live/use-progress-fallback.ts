'use client';

import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { storyViewOptions } from '../queries';
import { storyPollDelay } from './poll-delay';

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
      const delay = storyPollDelay(query);
      return enabled && delay !== false ? delay * jitter : false;
    },
    // This observer only polls; the screen's own observer does the other reads.
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}
