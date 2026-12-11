'use client';
import { isOwnerRefusal } from '@offscreen/authn-web';

import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  type PlayerEvent,
  playerEventSchema,
} from '@offscreen/story-play/schemas';
import { storyKeys } from '../queries';
import { useProgressFallback } from './use-progress-fallback';

/** `unavailable` means progress shown may be stale. The last passage stays either way. */
export type StreamConnection = 'connecting' | 'live' | 'unavailable';

/** Unnamed frames and frames named after their `type` are read alike. */
const FRAMES = ['message', 'ready', 'phase', 'heartbeat'] as const;

function parseEvent(data: unknown): PlayerEvent | undefined {
  if (typeof data !== 'string') {
    return undefined;
  }
  try {
    return playerEventSchema.safeParse(JSON.parse(data)).data;
  } catch {
    return undefined;
  }
}

/** Hints carry no content: the story is read again through its guarded GET. */
function readAgain(client: QueryClient, ownerTag: string, storyId: string) {
  client
    .invalidateQueries({ queryKey: storyKeys.story(ownerTag, storyId) })
    .catch(() => undefined);
}

/**
 * The one player stream of a viewed story (FSX §5.2, LWP §4–§5). It carries hints only: every
 * change is read again through the guarded story GET, and polling covers its absence. Call it
 * after the screen's own story query, which holds the server-rendered read.
 */
export function useStoryEvents({
  storyId,
  ownerTag,
}: {
  storyId: string;
  ownerTag: string;
}): StreamConnection {
  const client = useQueryClient();
  const scope = JSON.stringify([ownerTag, storyId]);
  const [state, setState] = useState<{
    scope: string;
    connection: StreamConnection;
  }>({ scope, connection: 'connecting' });
  const connection = state.scope === scope ? state.connection : 'connecting';

  const story = useProgressFallback(ownerTag, storyId, connection !== 'live');
  const denied = story.data?.kind === 'refused' || isOwnerRefusal(story.error);

  useEffect(() => {
    if (denied) {
      return;
    }
    const source = new EventSource(
      `/api/stories/${encodeURIComponent(storyId)}/events?owner=${encodeURIComponent(ownerTag)}`,
    );
    let accepted = false;
    let lost = false;

    /** One revalidation per loss, however often the browser retries. */
    const lose = () => {
      accepted = false;
      if (lost) {
        return;
      }
      lost = true;
      setState({ scope, connection: 'unavailable' });
      readAgain(client, ownerTag, storyId);
    };
    const receive = (message: Event) => {
      const event = parseEvent((message as MessageEvent).data);
      const ours =
        event?.type === 'ready' &&
        event.owner === ownerTag &&
        event.storyId === storyId;
      if (ours) {
        accepted = true;
        lost = false;
        setState({ scope, connection: 'live' });
      } else if (!accepted || !event || event.type === 'ready') {
        source.close();
        lose();
      } else if (event.type === 'phase') {
        readAgain(client, ownerTag, storyId);
      }
    };

    const listening = new AbortController();
    const options = { signal: listening.signal };
    for (const name of FRAMES) {
      source.addEventListener(name, receive, options);
    }
    // A transport error says nothing about the session or the story.
    source.addEventListener('error', lose, options);
    return () => {
      listening.abort();
      source.close();
    };
  }, [client, denied, ownerTag, storyId, scope]);

  return connection;
}
