'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { type DevEvent, devEventSchema } from '@offscreen/story-play/schemas';
import { devKeys, startRead } from '../queries';

export type DevConnection = 'connecting' | 'live' | 'unavailable';

/** Provisional model text of one step. It is never replayed and never a result. */
export interface Preview {
  attemptId: string;
  stepId: string;
  lastSeq: number;
  text: string;
  interrupted: boolean;
}

/** A stream that sends no valid frame for this long counts as lost. */
const SILENCE_LIMIT_MS = 30_000;

/** Unnamed frames and frames named after their `type` are read alike. */
const FRAMES = [
  'message',
  'ready',
  'snapshot',
  'timeline',
  'changed',
  'preview',
  'preview-interrupted',
  'preview-unavailable',
  'heartbeat',
] as const;

const streamSupported = () => typeof EventSource !== 'undefined';

const openStream = (storyId: string, ownerTag: string) =>
  new EventSource(
    `/api/dev/stories/${encodeURIComponent(storyId)}/events?owner=${encodeURIComponent(ownerTag)}`,
  );

/** Every frame goes to `receive`; a transport error to `disconnect`. Returns the removal. */
function listen(
  source: EventSource,
  receive: (message: Event) => void,
  disconnect: () => void,
): () => void {
  for (const name of FRAMES) {
    source.addEventListener(name, receive);
  }
  source.addEventListener('error', disconnect);
  return () => {
    for (const name of FRAMES) {
      source.removeEventListener(name, receive);
    }
    source.removeEventListener('error', disconnect);
  };
}

function parseEvent(data: unknown): DevEvent | undefined {
  if (typeof data !== 'string') {
    return undefined;
  }
  try {
    return devEventSchema.safeParse(JSON.parse(data)).data;
  } catch {
    return undefined;
  }
}

const interrupt = (preview: Preview): Preview => ({
  ...preview,
  text: '',
  interrupted: true,
});

/** A gap or duplicate clears the step's text; only a new step starts it again. */
function nextPreview(
  current: Preview | undefined,
  event: Extract<DevEvent, { type: 'preview' }>,
): Preview {
  const { attemptId, stepId, firstSeq, lastSeq, text } = event;
  if (current?.attemptId !== attemptId || current.stepId !== stepId) {
    return { attemptId, stepId, lastSeq, text, interrupted: false };
  }
  if (current.interrupted || firstSeq !== current.lastSeq + 1) {
    return interrupt({ ...current, lastSeq });
  }
  return { ...current, lastSeq, text: current.text + text };
}

/**
 * The development stream (LWP §4–§5). Timeline frames are only hints: rows are read again
 * through the audited GETs. `EventSource` resends `Last-Event-ID` itself.
 */
export function useDevEvents({
  storyId,
  ownerTag,
}: {
  storyId: string;
  ownerTag: string;
}): {
  connection: DevConnection;
  preview: Preview | undefined;
  previewUnavailable: boolean;
} {
  const client = useQueryClient();
  const [connection, setConnection] = useState<DevConnection>(() =>
    streamSupported() ? 'connecting' : 'unavailable',
  );
  const [preview, setPreview] = useState<Preview>();
  const [previewUnavailable, setPreviewUnavailable] = useState(false);

  useEffect(() => {
    if (!streamSupported()) {
      return;
    }
    const source = openStream(storyId, ownerTag);
    const queryKey = devKeys.story(ownerTag, storyId);
    /** This connection has said `ready` for this user and story. */
    let accepted = false;
    let lost = false;
    let silence: ReturnType<typeof setTimeout> | undefined;

    const reread = startRead(() =>
      client.invalidateQueries({ queryKey }, { cancelRefetch: false }),
    );
    /**
     * What is on screen may be stale: drop it and read it again, once per loss. That read is
     * also what discovers a revoked designation.
     */
    const lose = () => {
      setPreview(undefined);
      if (lost) {
        return;
      }
      lost = true;
      setConnection('unavailable');
      startRead(() => client.resetQueries({ queryKey }))();
    };
    const disconnect = () => {
      accepted = false;
      lose();
    };
    const recover = () => {
      lost = false;
      setConnection('live');
      reread();
    };
    const awaitNextFrame = () => {
      clearTimeout(silence);
      silence = setTimeout(lose, SILENCE_LIMIT_MS);
    };

    const receive = (message: Event) => {
      const event = parseEvent((message as MessageEvent).data);
      if (
        event?.type === 'ready' &&
        event.owner === ownerTag &&
        event.storyId === storyId
      ) {
        accepted = true;
        awaitNextFrame();
        setPreviewUnavailable(false);
        recover();
        return;
      }
      if (!event || event.type === 'ready' || !accepted) {
        source.close();
        disconnect();
        return;
      }
      awaitNextFrame();
      // The same connection speaks again after a silence.
      if (lost) {
        recover();
      }
      if (event.type === 'preview') {
        setPreview((current) => nextPreview(current, event));
      } else if (event.type === 'preview-interrupted') {
        setPreview((current) => current && interrupt(current));
      } else if (event.type === 'preview-unavailable') {
        setPreviewUnavailable(true);
      } else {
        // A heartbeat reads too: a hint can be lost, and a row can change in place.
        if (event.type === 'snapshot') {
          setPreview(undefined);
        }
        reread();
      }
    };

    const stopListening = listen(source, receive, disconnect);
    awaitNextFrame();
    return () => {
      stopListening();
      clearTimeout(silence);
      source.close();
      setPreview(undefined);
    };
  }, [client, ownerTag, storyId]);

  return { connection, preview, previewUnavailable };
}
