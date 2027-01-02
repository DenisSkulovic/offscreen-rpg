'use client';

import { isOwnerRefusal, keepStreamOpen } from '@offscreen/web-http';
import {
  onlineManager,
  type QueryClient,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { changeNoticeSchema } from '../wire';
import { storyViewOptions } from '../queries';
import { useProgressFallback } from './use-progress-fallback';

/** `unavailable` means progress shown may be stale. The last passage stays either way. */
export type StreamConnection =
  'connecting' | 'live' | 'unavailable' | 'offline';

const subscribeOnline = (listener: () => void) =>
  onlineManager.subscribe(listener);

function useOnline(): boolean {
  return useSyncExternalStore(
    subscribeOnline,
    () => onlineManager.isOnline(),
    () => true,
  );
}

/** Whether this frame is a change notice for the story: it names the story and nothing else. */
function isNoticeFor(data: unknown, storyId: string): boolean {
  if (typeof data !== 'string') {
    return false;
  }
  try {
    const notice = changeNoticeSchema.safeParse(JSON.parse(data));
    return notice.success && notice.data.storyId === storyId;
  } catch {
    return false;
  }
}

/**
 * Hints carry no content: the story is read again through its guarded GET. A read under way may be
 * older than the hint, so it is started over. Only the first read is let finish, then followed by
 * one more: started over at each hint, a slow one would never show the story.
 */
function readAgain(client: QueryClient, ownerTag: string, storyId: string) {
  const { queryKey } = storyViewOptions(ownerTag, storyId);
  const firstRead =
    client.isFetching({ queryKey, exact: true }) > 0 &&
    client.getQueryData(queryKey) === undefined;
  if (!firstRead) {
    client.invalidateQueries({ queryKey }).catch(() => undefined);
    return;
  }
  const joining = { cancelRefetch: false };
  client
    .invalidateQueries({ queryKey }, joining)
    .then(async () => {
      // A refused story is not asked for again (SPW-24).
      if (client.getQueryData(queryKey)?.kind === 'story') {
        await client.invalidateQueries({ queryKey }, joining);
      }
    })
    .catch(() => undefined);
}

/**
 * The read before a given-up stream is opened again; it joins a read already in flight. Resolves
 * to whether the stream may be opened: not once the story or the session is refused.
 */
function readBeforeReopening(
  client: QueryClient,
  ownerTag: string,
  storyId: string,
) {
  // The answer itself: a refused session has already cleared the cache.
  return client
    .query({ ...storyViewOptions(ownerTag, storyId), staleTime: 0 })
    .then(
      (story) => story.kind !== 'refused',
      (error: unknown) => !isOwnerRefusal(error),
    );
}

/**
 * The one change stream of a viewed story (SP-100). It carries hints only: every
 * change is read again through the guarded story GET, and polling covers its absence and a hint it lost. Call it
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
  const online = useOnline();
  const scope = JSON.stringify([ownerTag, storyId]);
  const [state, setState] = useState<{
    scope: string;
    connection: StreamConnection;
  }>({ scope, connection: 'connecting' });
  const connection = state.scope === scope ? state.connection : 'connecting';

  const story = useProgressFallback(ownerTag, storyId, connection === 'live');
  const denied = story.data?.kind === 'refused' || isOwnerRefusal(story.error);

  useEffect(() => {
    if (denied) {
      return;
    }
    // A loss alone reads nothing: every page that lost the server would read at once.
    const lose = () => {
      setState({ scope, connection: 'unavailable' });
    };
    const opened = () => {
      setState({ scope, connection: 'live' });
      // What changed before the stream was accepted sent no hint here.
      readAgain(client, ownerTag, storyId);
    };
    const receive = (message: Event) => {
      if (isNoticeFor(Reflect.get(message, 'data'), storyId)) {
        readAgain(client, ownerTag, storyId);
      }
    };

    const listening = new AbortController();
    const { signal } = listening;
    keepStreamOpen({
      path: `/api/stories/${encodeURIComponent(storyId)}/events`,
      ownerTag,
      signal,
      listen: (source) => {
        source.addEventListener('open', opened, { signal });
        source.addEventListener('message', receive, { signal });
        // A transport error says nothing about the session or the story.
        source.addEventListener('error', lose, { signal });
      },
      readAgain: () => readBeforeReopening(client, ownerTag, storyId),
    });
    return () => {
      listening.abort();
    };
  }, [client, denied, ownerTag, storyId, scope]);

  return online ? connection : 'offline';
}
