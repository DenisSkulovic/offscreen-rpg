'use client';

import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import { type DevEvent, devEventSchema } from '@offscreen/story-play/schemas';
import { devKeys } from '../queries';

export type DevConnection = 'connecting' | 'live' | 'unavailable';

/** Provisional model text of one step. It is never replayed and never a result. */
export type Preview = {
  attemptId: string;
  stepId: string;
  lastSeq: number;
  text: string;
  interrupted: boolean;
};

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
export function nextPreview(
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
  const [connection, setConnection] = useState<DevConnection>('connecting');
  const [preview, setPreview] = useState<Preview>();
  const [previewUnavailable, setPreviewUnavailable] = useState(false);

  useEffect(() => {
    if (typeof EventSource === 'undefined') {
      setConnection('unavailable');
      return;
    }
    const source = new EventSource(
      `/api/dev/stories/${encodeURIComponent(storyId)}/events?owner=${encodeURIComponent(ownerTag)}`,
    );
    let accepted = false;
    let lost = false;

    const reread = () =>
      void client.invalidateQueries(
        { queryKey: devKeys.story(ownerTag, storyId) },
        { cancelRefetch: false },
      );
    /** One re-read per loss: it is what discovers a revoked designation. */
    const lose = () => {
      accepted = false;
      setPreview(undefined);
      if (lost) {
        return;
      }
      lost = true;
      setConnection('unavailable');
      reread();
    };
    const receive = (message: Event) => {
      const event = parseEvent((message as MessageEvent).data);
      if (event?.type === 'ready') {
        if (event.owner === ownerTag && event.storyId === storyId) {
          accepted = true;
          lost = false;
          setConnection('live');
          setPreviewUnavailable(false);
          reread();
          return;
        }
      } else if (event && accepted) {
        if (event.type === 'preview') {
          setPreview((current) => nextPreview(current, event));
        } else if (event.type === 'preview-interrupted') {
          setPreview((current) => current && interrupt(current));
        } else if (event.type === 'preview-unavailable') {
          setPreviewUnavailable(true);
        } else if (event.type !== 'heartbeat') {
          if (event.type === 'snapshot') {
            setPreview(undefined);
          }
          reread();
        }
        return;
      }
      source.close();
      lose();
    };

    for (const name of FRAMES) {
      source.addEventListener(name, receive);
    }
    source.addEventListener('error', lose);
    return () => {
      source.close();
      setPreview(undefined);
    };
  }, [client, ownerTag, storyId]);

  return { connection, preview, previewUnavailable };
}
