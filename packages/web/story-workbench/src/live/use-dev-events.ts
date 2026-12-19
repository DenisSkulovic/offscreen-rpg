'use client';

import { type QueryClient, useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  type InspectionFrame,
  inspectionFrameSchema,
} from '@offscreen/story-play/renewal/schemas';
import { devKeys, startRead } from '../queries';

export type DevConnection = 'connecting' | 'live' | 'unavailable';

/** Provisional model text of one attempt. It is never replayed and never a result. */
export interface Preview {
  attemptId: string;
  lastPiece: number;
  text: string;
  interrupted: boolean;
}

/** A stream that sends no valid frame for this long counts as lost (SWB-8). */
export const SILENCE_LIMIT_MS = 30_000;

const FRAMES = [
  'message',
  'ready',
  'changed',
  'heartbeat',
  'preview',
  'preview-unavailable',
] as const;

const streamSupported = () => typeof EventSource !== 'undefined';

const openStream = (storyId: string, ownerTag: string) =>
  new EventSource(
    `/api/dev/stories/${encodeURIComponent(storyId)}/events?owner=${encodeURIComponent(ownerTag)}`,
  );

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

function parseFrame(data: unknown): InspectionFrame | undefined {
  if (typeof data !== 'string') {
    return undefined;
  }
  try {
    return inspectionFrameSchema.safeParse(JSON.parse(data)).data;
  } catch {
    return undefined;
  }
}

/** A gap in the numbered pieces clears the attempt's text (SWB-10); a new attempt starts again. */
function nextPreview(
  current: Preview | undefined,
  frame: Extract<InspectionFrame, { type: 'preview' }>,
): Preview {
  const { attemptId, from, to, text } = frame;
  if (current?.attemptId !== attemptId) {
    return { attemptId, lastPiece: to, text, interrupted: false };
  }
  if (current.interrupted || from !== current.lastPiece + 1) {
    return { attemptId, lastPiece: to, text: '', interrupted: true };
  }
  return { ...current, lastPiece: to, text: current.text + text };
}

interface Setters {
  setConnection: (c: DevConnection) => void;
  setPreview: (update: (p: Preview | undefined) => Preview | undefined) => void;
  setPreviewUnavailable: (unavailable: boolean) => void;
}

/** One connection's state: what it accepted and whether it counts as lost. */
interface Link {
  accepted: boolean;
  lost: boolean;
}

function isReadyFor(
  frame: InspectionFrame | undefined,
  who: { storyId: string; ownerTag: string },
): boolean {
  return (
    frame?.type === 'ready' &&
    frame.owner === who.ownerTag &&
    frame.storyId === who.storyId
  );
}

/** What one connection does on loss, recovery and silence. */
function controlsOf(
  client: QueryClient,
  who: { storyId: string; ownerTag: string },
  set: Setters,
) {
  const queryKey = devKeys.story(who.ownerTag, who.storyId);
  const link: Link = { accepted: false, lost: false };
  let silence: ReturnType<typeof setTimeout> | undefined;
  const reread = startRead(() =>
    client.invalidateQueries({ queryKey }, { cancelRefetch: false }),
  );
  /** What is on screen may be stale: drop it and read it again, once per loss. */
  const lose = () => {
    set.setPreview(() => undefined);
    if (link.lost) {
      return;
    }
    link.lost = true;
    set.setConnection('unavailable');
    startRead(() => client.resetQueries({ queryKey }))();
  };
  const recover = () => {
    link.lost = false;
    set.setConnection('live');
    reread();
  };
  const awaitNextFrame = () => {
    clearTimeout(silence);
    silence = setTimeout(lose, SILENCE_LIMIT_MS);
  };
  return {
    link,
    reread,
    lose,
    recover,
    awaitNextFrame,
    stop: () => {
      clearTimeout(silence);
    },
  };
}

/**
 * Opens the stream. Frames are hints, and rows are read again through the audited reads. Nothing
 * is accepted before `ready` names this owner and this story (SWB-7). Returns the removal.
 */
function startStream(
  client: QueryClient,
  who: { storyId: string; ownerTag: string },
  set: Setters,
): () => void {
  const source = openStream(who.storyId, who.ownerTag);
  const c = controlsOf(client, who, set);
  const disconnect = () => {
    c.link.accepted = false;
    c.lose();
  };

  const receive = (message: Event) => {
    const frame = parseFrame(Reflect.get(message, 'data'));
    if (isReadyFor(frame, who)) {
      c.link.accepted = true;
      c.awaitNextFrame();
      set.setPreviewUnavailable(false);
      c.recover();
      return;
    }
    if (!frame || frame.type === 'ready' || !c.link.accepted) {
      source.close();
      disconnect();
      return;
    }
    c.awaitNextFrame();
    if (c.link.lost) {
      c.recover();
    }
    if (frame.type === 'preview') {
      set.setPreview((current) => nextPreview(current, frame));
    } else if (frame.type === 'preview-unavailable') {
      set.setPreviewUnavailable(true);
    } else {
      // A heartbeat reads too: a hint can be lost, and a row can change in place (SWB-9).
      c.reread();
    }
  };

  const stopListening = listen(source, receive, disconnect);
  c.awaitNextFrame();
  return () => {
    stopListening();
    c.stop();
    source.close();
    set.setPreview(() => undefined);
  };
}

/** The development stream of one story, for the open panels. */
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
    return startStream(
      client,
      { storyId, ownerTag },
      { setConnection, setPreview, setPreviewUnavailable },
    );
  }, [client, ownerTag, storyId]);

  return { connection, preview, previewUnavailable };
}
