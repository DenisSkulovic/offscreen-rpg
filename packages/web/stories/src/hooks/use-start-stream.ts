'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect } from 'react';
import { keepStreamOpen } from '@offscreen/web-http';
import { startStateOptions } from '../queries';
import { isPassingFailure } from '../start-poll';
import { isBeingWritten } from '../story-state';

/**
 * Listens to the changes of a start's story while `storyId` is given, and reads the start again
 * at each opening and message (STW-92). A message carries no content.
 */
export function useStartStream(
  ownerTag: string,
  clientKey: string,
  storyId: string | undefined,
) {
  const client = useQueryClient();
  useEffect(() => {
    if (storyId === undefined) {
      return;
    }
    const listening = new AbortController();
    const { signal } = listening;
    const options = startStateOptions(ownerTag, clientKey);
    const { queryKey } = options;
    const readAgain = () => {
      // A failure shows through the read.
      client.invalidateQueries({ queryKey }).catch(() => undefined);
    };
    keepStreamOpen({
      path: `/api/stories/${encodeURIComponent(storyId)}/events`,
      ownerTag,
      signal,
      listen: (source) => {
        source.addEventListener('open', readAgain, { signal });
        source.addEventListener('message', readAgain, { signal });
      },
      // Before a given-up stream is opened again; it joins a read already under way. A read
      // that ends the watching (STW-82, STW-92) opens nothing.
      readAgain: () =>
        client
          .query(options)
          .then(
            (start) =>
              start.state !== 'not_found' && isBeingWritten(start.state),
            isPassingFailure,
          ),
    });
    return () => {
      listening.abort();
    };
  }, [client, ownerTag, clientKey, storyId]);
}
