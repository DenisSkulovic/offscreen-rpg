'use client';

import type { InspectionFrame } from '@offscreen/story-play/schemas';
import { isOwnerRefusal, keepStreamOpen } from '@offscreen/web-http';
import {
  type QueryClient,
  type QueryFilters,
  useQueryClient,
} from '@tanstack/react-query';
import { useEffect, useState } from 'react';
import {
  isReadyFor,
  type LivePreview,
  nextPreview,
  parseFrame,
} from '../frames';
import { evidenceKey } from '../queries';
import { isConcealed } from '../refusals';

/** A stream that sends no valid frame for this long counts as lost (SWB-8). */
const SILENCE_LIMIT_MS = 30_000;

export interface DevEvents {
  /** Whether the stream is confirmed and not lost; without it the evidence is polled. */
  live: boolean;
  preview: LivePreview;
}

/** A confirmed stream: the attempt it was opened with, and what it brought of its preview. */
interface OpenStream {
  attempt: string | undefined;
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
  attempt,
}: {
  storyId: string;
  ownerTag: string;
  /** The running attempt whose preview the stream carries; another one opens it anew (SWB-10). */
  attempt: string | undefined;
}): DevEvents {
  const client = useQueryClient();
  const [opened, setOpened] = useState<OpenStream>();

  useEffect(() => {
    // eslint-disable-next-line no-restricted-globals -- asks only whether the browser has it; web-http opens it
    if (typeof EventSource === 'undefined') {
      return;
    }
    const evidence = { queryKey: evidenceKey(ownerTag, storyId) };
    const readAgain = () =>
      client.invalidateQueries(evidence, { cancelRefetch: false });
    const listening = new AbortController();
    let empty = emptyPreview(attempt);
    followStream({
      path: eventsPath(storyId, attempt),
      storyId,
      ownerTag,
      listening,
      readBeforeReopening: () => readBeforeReopening(client, evidence),
      onLive: () => {
        setOpened({ attempt, preview: empty });
        readAgain().catch(() => undefined);
      },
      // What is on screen may be stale: drop it and read it again.
      onLost: () => {
        setOpened(undefined);
        client.resetQueries(evidence).catch(() => undefined);
      },
      onFrame: (frame) => {
        if (frame.type === 'preview') {
          setOpened((current) => withPiece(current, frame));
        } else if (frame.type === 'ready') {
          empty = emptyPreview(attempt);
          setOpened({ attempt, preview: empty });
        } else if (frame.type === 'preview-unavailable') {
          empty = 'unavailable';
          setOpened({ attempt, preview: empty });
        } else {
          // A heartbeat reads too: a hint can be lost, and a row can change in place (SWB-9).
          readAgain().catch(() => undefined);
        }
      },
    });
    return () => {
      listening.abort();
      setOpened(undefined);
    };
  }, [attempt, client, ownerTag, storyId]);

  const current = opened?.attempt === attempt ? opened : undefined;
  return {
    live: current !== undefined,
    preview: current ? current.preview : 'unavailable',
  };
}

/**
 * The read before a given-up stream is opened again. Resolves to whether it may be opened: not
 * once the read is refused as SWB-2 or SWB-27 say, which closes the panels.
 */
const readBeforeReopening = (client: QueryClient, evidence: QueryFilters) =>
  client
    .invalidateQueries(evidence, { cancelRefetch: false, throwOnError: true })
    .then(
      () => true,
      (error: unknown) => !isConcealed(error) && !isOwnerRefusal(error),
    );

const eventsPath = (storyId: string, attempt: string | undefined) =>
  `/api/dev/stories/${encodeURIComponent(storyId)}/events${attempt === undefined ? '' : `?${new URLSearchParams({ attempt })}`}`;

/** Before the first piece. A stream opened without an attempt carries no preview. */
const emptyPreview = (attempt: string | undefined): LivePreview =>
  attempt === undefined ? 'unavailable' : undefined;

/** A piece of another attempt, or on a stream that carries no preview, changes nothing. */
function withPiece(
  current: OpenStream | undefined,
  piece: Extract<InspectionFrame, { type: 'preview' }>,
): OpenStream | undefined {
  if (
    !current ||
    current.preview === 'unavailable' ||
    piece.attemptId !== current.attempt
  ) {
    return current;
  }
  return { ...current, preview: nextPreview(current.preview, piece) };
}

interface FollowedStream {
  path: string;
  storyId: string;
  ownerTag: string;
  /** Aborted by the caller, or here when the stream does not confirm the owner and the story. */
  listening: AbortController;
  readBeforeReopening: () => Promise<boolean>;
  onLive: () => void;
  /** Once per loss, however often the browser retries. */
  onLost: () => void;
  onFrame: (frame: InspectionFrame) => void;
}

/** One stream and whether it can be relied on: confirmed, lost or silent, and back (SWB-7, SWB-8). */
function followStream({
  path,
  storyId,
  ownerTag,
  listening,
  readBeforeReopening,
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
    path,
    ownerTag,
    signal,
    listen: (source) => {
      source.addEventListener('message', receive, { signal });
      source.addEventListener('error', disconnect, { signal });
    },
    readAgain: readBeforeReopening,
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
