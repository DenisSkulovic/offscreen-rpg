import type { Actor } from '@offscreen/document-collections';
import { requireCurrentParticipant } from '@offscreen/stories';
import type { Db } from '@offscreen/db';
import type { PlayerEvent } from '../schemas/progress.js';
import { hintChannel } from './hints.js';
import type { PlayerSnapshot, ReadPlayerPhase } from './player-phase.js';

export const PLAYER_STREAM_LIMITS = {
  perUserStory: 2,
  perProcess: 20,
  queuedEvents: 64,
  heartbeatMs: 15_000,
} as const;

/** Refused before any header is written; the host maps it to 429. */
export class PlayerStreamLimitError extends Error {
  constructor() {
    super('player stream limit');
    this.name = 'PlayerStreamLimitError';
  }
}

/** In-memory counters of one process. */
export function createStreamLimits() {
  const perKey = new Map<string, number>();
  let total = 0;
  return {
    acquire(userId: string, storyId: string): () => void {
      const key = JSON.stringify([userId, storyId]);
      const held = perKey.get(key) ?? 0;
      if (
        held >= PLAYER_STREAM_LIMITS.perUserStory ||
        total >= PLAYER_STREAM_LIMITS.perProcess
      ) {
        throw new PlayerStreamLimitError();
      }
      perKey.set(key, held + 1);
      total += 1;
      let released = false;
      return () => {
        if (released) {
          return;
        }
        released = true;
        total -= 1;
        const held = perKey.get(key);
        if (held === undefined) {
          throw new Error('player stream lease released without hold');
        }
        const left = held - 1;
        if (left === 0) {
          perKey.delete(key);
        } else {
          perKey.set(key, left);
        }
      };
    },
  };
}

export interface PlayerStreamDeps {
  readonly db: Db;
  /** The process subscriber; the listener fires on a hint and after a reconnect. */
  readonly subscriber: {
    subscribe(
      channel: string,
      listener: (message: string | null) => void,
    ): Promise<() => Promise<void>>;
  };
  readonly readPhase: ReadPlayerPhase;
  /** Whether the session that opened the stream is still current. `false` or a failure ends it. */
  readonly verifySession: () => Promise<boolean>;
  readonly limits: ReturnType<typeof createStreamLimits>;
}

export interface PlayerStream extends AsyncIterableIterator<PlayerEvent> {
  close(): void;
}

/**
 * Subscribe, read an authorized snapshot, then drain what arrived meanwhile. A refusal here rejects
 * (nothing has been sent); after that any refusal or read failure ends the stream silently. Hints
 * coalesce into one flag and at most one read runs at a time.
 */
export async function openPlayerStream(
  deps: PlayerStreamDeps,
  actor: Actor,
  storyId: string,
  owner: string,
): Promise<PlayerStream> {
  const release = deps.limits.acquire(actor.userId, storyId);
  const queue: PlayerEvent[] = [];
  let wake: (() => void) | undefined;
  let unsubscribe: (() => Promise<void>) | undefined;
  let timer: ReturnType<typeof setInterval> | undefined = undefined;
  let closed = false;
  let live = false;
  let reading = false;
  let hinted = false;
  let beat = false;
  let revision = '';

  const close = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    queue.length = 0;
    if (timer !== undefined) {
      clearInterval(timer);
    }
    try {
      unsubscribe?.().catch(() => undefined);
    } catch {
      // A synchronous unsubscribe failure must not block slot release.
    }
    release();
    wake?.();
  };
  const push = (event: PlayerEvent): void => {
    if (closed) {
      return;
    }
    // A consumer this far behind is ended; it reconnects to a fresh snapshot.
    if (queue.length >= PLAYER_STREAM_LIMITS.queuedEvents) {
      close();
      return;
    }
    queue.push(event);
    wake?.();
  };
  const read = (): Promise<PlayerSnapshot> =>
    deps.db.transaction(async (tx) => {
      await requireCurrentParticipant(tx, {
        storyId,
        userId: actor.userId,
        capability: 'read',
      });
      return deps.readPhase(tx, storyId);
    });
  const pump = async (): Promise<void> => {
    if (!live || reading) {
      return;
    }
    reading = true;
    try {
      while (!closed && (hinted || beat)) {
        const wasHinted = hinted;
        const wasBeat = beat;
        hinted = beat = false;
        if (wasBeat && !(await deps.verifySession())) {
          close();
          return;
        }
        const next = await read();
        if (wasBeat) {
          push({ type: 'heartbeat' });
        }
        if (wasHinted || next.revision !== revision) {
          push({ type: 'phase', phase: next.phase });
        }
        revision = next.revision;
      }
    } catch {
      close();
    } finally {
      reading = false;
    }
  };

  try {
    unsubscribe = await deps.subscriber.subscribe(hintChannel(storyId), () => {
      hinted = true;
      pump().catch(close);
    });
    const first = await read();
    revision = first.revision;
    push({ type: 'ready', protocol: 1, tier: 'player', owner, storyId });
    push({ type: 'phase', phase: first.phase });
  } catch (error) {
    close();
    throw error;
  }
  timer = setInterval(() => {
    beat = true;
    pump().catch(close);
  }, PLAYER_STREAM_LIMITS.heartbeatMs);
  live = true;
  pump().catch(close);

  const done = { done: true, value: undefined } as const;
  const stream: PlayerStream = {
    async next() {
      while (queue.length === 0 && !closed) {
        await new Promise<void>((resolve) => {
          wake = resolve;
        });
      }
      wake = undefined;
      const value = queue.shift();
      return value === undefined ? done : { done: false, value };
    },
    return() {
      close();
      return Promise.resolve(done);
    },
    close,
    [Symbol.asyncIterator]() {
      return stream;
    },
  };
  return stream;
}
