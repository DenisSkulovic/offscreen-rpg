'use client';

import type { InspectionFrame } from '@offscreen/story-play/schemas';
import { keepStreamOpen } from '@offscreen/web-http';
import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  isReadyFor,
  type LivePreview,
  nextPreview,
  parseFrame,
  type Preview,
} from '../frames';
import { evidenceKey } from '../queries';

/** A stream that sends no valid frame for this long counts as lost (SWB-8). */
const SILENCE_LIMIT_MS = 30_000;

export interface DevEvents {
  /** Whether the stream is confirmed and not lost; without it the evidence is polled. */
  live: boolean;
  preview: LivePreview;
}

/**
 * The development stream of one story, for the open panels. Frames are hints, and rows are read
 * again through the audited reads. Nothing is accepted before `ready` names this owner and this
 * story (SWB-7).
 */
export function useDevEvents({
  storyId,
  ownerTag,
}: {
  storyId: string;
  ownerTag: string;
}): DevEvents {
  const client = useQueryClient();
  const [isLive, setIsLive] = useState(false);
  const [preview, setPreview] = useState<Preview>();
  const [carriesPreview, setCarriesPreview] = useState(true);

  useEffect(() => {
    if (typeof EventSource === 'undefined') {
      return;
    }
    const evidence = { queryKey: evidenceKey(ownerTag, storyId) };
    const readAgain = () =>
      client.invalidateQueries(evidence, { cancelRefetch: false });
    const listening = new AbortController();
    followStream({
      storyId,
      ownerTag,
      listening,
      readAgain,
      onLive: () => {
        setIsLive(true);
        readAgain().catch(() => undefined);
      },
      // What is on screen may be stale: drop it and read it again.
      onLost: () => {
        setIsLive(false);
        setPreview(undefined);
        client.resetQueries(evidence).catch(() => undefined);
      },
      onFrame: (frame) => {
        if (frame.type === 'preview') {
          setPreview((current) => nextPreview(current, frame));
        } else if (frame.type === 'ready') {
          setCarriesPreview(true);
        } else if (frame.type === 'preview-unavailable') {
          setCarriesPreview(false);
        } else {
          // A heartbeat reads too: a hint can be lost, and a row can change in place (SWB-9).
          readAgain().catch(() => undefined);
        }
      },
    });
    return () => {
      listening.abort();
    };
  }, [client, ownerTag, storyId]);

  return {
    live: isLive,
    preview: isLive && carriesPreview ? preview : 'unavailable',
  };
}

interface FollowedStream {
  storyId: string;
  ownerTag: string;
  /** Aborted by the caller, or here when the stream does not confirm the owner and the story. */
  listening: AbortController;
  readAgain: () => Promise<unknown>;
  onLive: () => void;
  /** Once per loss, however often the browser retries. */
  onLost: () => void;
  onFrame: (frame: InspectionFrame) => void;
}

/** One stream and whether it can be relied on: confirmed, lost or silent, and back (SWB-7, SWB-8). */
function followStream({
  storyId,
  ownerTag,
  listening,
  readAgain,
  onLive,
  onLost,
  onFrame,
}: FollowedStream) {
  const { signal } = listening;
  let accepted = false;
  let lost = false;

  const lose = () => {
    if (!lost) {
      lost = true;
      onLost();
    }
  };
  const disconnect = () => {
    accepted = false;
    lose();
  };
  const awaitNextFrame = silenceWait(lose, signal);
  const receive = ({ data }: MessageEvent<unknown>) => {
    const frame = parseFrame(data);
    const confirms = isReadyFor(frame, { storyId, ownerTag });
    if (!frame || (!confirms && (frame.type === 'ready' || !accepted))) {
      listening.abort();
      disconnect();
      return;
    }
    accepted = true;
    awaitNextFrame();
    if (confirms || lost) {
      lost = false;
      onLive();
    }
    onFrame(frame);
  };

  keepStreamOpen({
    path: `/api/dev/stories/${encodeURIComponent(storyId)}/events`,
    ownerTag,
    signal,
    listen: (source) => {
      source.addEventListener('message', receive, { signal });
      source.addEventListener('error', disconnect, { signal });
    },
    // A read that is refused closes the panels, and they close this stream (SWB-2, SWB-27).
    readAgain,
  });
}

/** Starts the wait for a frame, and returns what starts it again. */
function silenceWait(onSilent: () => void, signal: AbortSignal) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const restart = () => {
    clearTimeout(timer);
    timer = setTimeout(onSilent, SILENCE_LIMIT_MS);
  };
  const stop = () => {
    clearTimeout(timer);
  };
  signal.addEventListener('abort', stop, { once: true });
  restart();
  return restart;
}
