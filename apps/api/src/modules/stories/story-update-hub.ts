import { Client } from 'pg';
import {
  storyUpdateHintSchema,
  type StoryUpdateHint,
} from '@offscreen/story-interface/stories';
import { STORY_VIEW_NOTIFY_CHANNEL } from '@offscreen/story-engine/stories/view-notification';
import type { DatabaseConfig } from '@offscreen/db';
import type { MessageEvent } from '@nestjs/common';
import { EMPTY, Observable, Subject, from, interval, merge, of } from 'rxjs';
import { switchMap, takeUntil } from 'rxjs/operators';
import {
  classifyRuntimeError,
  writeRuntimeLog,
} from '@offscreen/runtime-logging';

const HEARTBEAT_MS = 15_000;
const MAX_STREAMS_PER_STORY = 8;
const MAX_STREAMS_PER_OWNER = 16;
const DEFAULT_RECONNECT_INITIAL_MS = 250;
const DEFAULT_RECONNECT_MAX_MS = 10_000;

type StreamKey = `${string}:${string}`;

type ActiveStream = {
  ownerId: string;
  storyId: string;
  subject: Subject<MessageEvent>;
};

type ListenNotification = {
  channel: string;
  payload?: string | undefined;
};

/** Minimal pg client surface for LISTEN + injectable test fakes. */
export type StoryUpdateListenClient = {
  connect(): Promise<unknown>;
  query(sql: string): Promise<unknown>;
  on(
    event: 'notification',
    listener: (message: ListenNotification) => void,
  ): void;
  on(event: 'error' | 'end', listener: (error?: Error) => void): void;
  removeAllListeners?(): void;
  end(): Promise<void>;
};

export type StoryUpdateHubOptions = {
  createClient?: (config: DatabaseConfig) => StoryUpdateListenClient;
  reconnectInitialMs?: number;
  reconnectMaxMs?: number;
  scheduleReconnect?: (
    fn: () => void,
    ms: number,
  ) => {
    cancel: () => void;
  };
};

/**
 * In-process SSE broker fed by a dedicated PostgreSQL LISTEN connection.
 * Authorization is enforced at subscribe time; hints never include narrative.
 * LISTEN failures reconnect with backoff and signal active SSE clients to refresh.
 */
export function createStoryUpdateHub(
  config: DatabaseConfig,
  options: StoryUpdateHubOptions = {},
) {
  const streams = new Map<StreamKey, Set<ActiveStream>>();
  const createClient =
    options.createClient ??
    ((databaseConfig: DatabaseConfig): StoryUpdateListenClient => {
      const pg = new Client({
        connectionString: databaseConfig.connectionString,
        connectionTimeoutMillis: databaseConfig.connectionTimeoutMillis,
      });
      return {
        connect: () => pg.connect(),
        query: (sql) => pg.query(sql),
        on: (event, listener) => {
          if (event === 'notification') {
            pg.on('notification', (message) => {
              (listener as (message: ListenNotification) => void)({
                channel: message.channel,
                payload: message.payload,
              });
            });
            return;
          }
          pg.on(event, listener as () => void);
        },
        removeAllListeners: () => {
          pg.removeAllListeners();
        },
        end: () => pg.end(),
      };
    });
  const reconnectInitialMs =
    options.reconnectInitialMs ?? DEFAULT_RECONNECT_INITIAL_MS;
  const reconnectMaxMs = options.reconnectMaxMs ?? DEFAULT_RECONNECT_MAX_MS;
  const scheduleReconnect =
    options.scheduleReconnect ??
    ((fn: () => void, ms: number) => {
      const handle = setTimeout(fn, ms);
      return {
        cancel: () => {
          clearTimeout(handle);
        },
      };
    });

  let started = false;
  let closed = false;
  let listenerHealthy = false;
  let reconnectAttempt = 0;
  let reconnectHandle: { cancel: () => void } | null = null;
  let connecting: Promise<void> | null = null;
  let client: StoryUpdateListenClient | null = null;
  let generation = 0;
  let closePromise: Promise<void> | null = null;
  /** First failed physical disposal; never cleared, never retried. */
  let disposalFailure: {
    client: StoryUpdateListenClient;
    error: unknown;
  } | null = null;
  const hubShutdown = new Subject<void>();
  const pendingAuthorizations = new Set<Promise<void>>();

  function streamKey(ownerId: string, storyId: string): StreamKey {
    return `${ownerId}:${storyId}`;
  }

  function countForOwner(ownerId: string) {
    let total = 0;
    for (const group of streams.values()) {
      for (const stream of group) {
        if (stream.ownerId === ownerId) {
          total += 1;
        }
      }
    }
    return total;
  }

  function publish(hint: StoryUpdateHint) {
    for (const group of streams.values()) {
      for (const stream of group) {
        if (stream.storyId !== hint.storyId) {
          continue;
        }
        stream.subject.next({
          type: 'story-update',
          id: hint.eventId,
          data: hint,
        });
      }
    }
  }

  function signalListenerRecovered() {
    for (const group of streams.values()) {
      for (const stream of group) {
        stream.subject.next({
          type: 'listener-recovered',
          data: { ok: true },
        });
      }
    }
  }

  function reportDisposalFailure(error: unknown) {
    try {
      writeRuntimeLog({
        level: 'error',
        event: 'api.database.listener_cleanup_failed',
        message:
          'Story update LISTEN client disposal failed; session custody is uncertain.',
        service: 'api',
        errorKind: classifyRuntimeError(error),
      });
    } catch {
      /* diagnostics must not escape */
    }
  }

  /**
   * Sole disposal owner: awaits end() once per owned client and records the
   * first failure. A rejection never implies physical absence and is never
   * retried; it terminally disables LISTEN acquisition for this hub.
   */
  async function endOwnedClient(owned: StoryUpdateListenClient) {
    try {
      await owned.end();
    } catch (error) {
      if (!disposalFailure) {
        disposalFailure = { client: owned, error };
      }
      listenerHealthy = false;
      reconnectHandle?.cancel();
      reconnectHandle = null;
      reportDisposalFailure(error);
      throw error;
    }
  }

  /** Only a current published listener may mark unhealthy or schedule. */
  function markUnhealthy(
    fromGeneration: number,
    expected?: StoryUpdateListenClient,
  ) {
    if (
      closed ||
      disposalFailure ||
      fromGeneration !== generation ||
      (expected !== undefined && client !== expected)
    ) {
      return;
    }
    listenerHealthy = false;
    queueReconnect();
  }

  function queueReconnect() {
    if (closed || disposalFailure || reconnectHandle || connecting) {
      return;
    }
    const delay = Math.min(
      reconnectMaxMs,
      reconnectInitialMs * 2 ** Math.min(reconnectAttempt, 6),
    );
    reconnectAttempt += 1;
    reconnectHandle = scheduleReconnect(() => {
      reconnectHandle = null;
      if (closed || disposalFailure) {
        return;
      }
      void ensureListening().catch(() => {
        try {
          queueReconnect();
        } catch {
          /* scheduler failure must not escape */
        }
      });
    }, delay);
  }

  async function acquire(isRecovery: boolean): Promise<void> {
    if (closed) {
      return;
    }
    if (disposalFailure) {
      throw disposalFailure.error;
    }
    const prior = client;
    client = null;
    listenerHealthy = false;
    if (prior) {
      await endOwnedClient(prior);
      if (closed) {
        return;
      }
    }
    const nextGeneration = generation + 1;
    generation = nextGeneration;
    const next = createClient(config);
    try {
      const guarded = (action: () => void) => () => {
        try {
          action();
        } catch {
          /* event handlers must never throw */
        }
      };
      // Error protection precedes connect and stays attached through disposal.
      next.on(
        'error',
        guarded(() => markUnhealthy(nextGeneration, next)),
      );
      next.on(
        'end',
        guarded(() => markUnhealthy(nextGeneration, next)),
      );
      await next.connect();
      if (!closed) {
        await next.query(`LISTEN ${STORY_VIEW_NOTIFY_CHANNEL}`);
      }
    } catch (error) {
      try {
        await endOwnedClient(next);
      } catch {
        /* recorded as sticky disposal failure */
      }
      listenerHealthy = false;
      throw error;
    }
    if (closed) {
      await endOwnedClient(next);
      return;
    }
    next.on('notification', (message: ListenNotification) => {
      try {
        if (
          closed ||
          disposalFailure ||
          client !== next ||
          generation !== nextGeneration
        ) {
          return;
        }
        if (message.channel !== STORY_VIEW_NOTIFY_CHANNEL || !message.payload) {
          return;
        }
        let raw: unknown;
        try {
          raw = JSON.parse(message.payload);
        } catch {
          return;
        }
        const parsed = storyUpdateHintSchema.safeParse(raw);
        if (!parsed.success) {
          return;
        }
        publish(parsed.data);
      } catch {
        /* event handlers must never throw */
      }
    });
    client = next;
    listenerHealthy = true;
    reconnectAttempt = 0;
    if (isRecovery || started) {
      signalListenerRecovered();
    }
  }

  async function ensureListening(isRecovery = false): Promise<void> {
    if (closed) {
      return;
    }
    if (disposalFailure) {
      throw disposalFailure.error;
    }
    if (connecting) {
      await connecting;
      return;
    }
    if (listenerHealthy && client) {
      return;
    }
    const attempt: Promise<void> = Promise.resolve()
      .then(() => acquire(isRecovery))
      .finally(() => {
        if (connecting === attempt) {
          connecting = null;
        }
      });
    connecting = attempt;
    await attempt;
  }

  async function start() {
    if (started) {
      return;
    }
    await ensureListening(false);
    started = true;
  }

  function subscribe(args: {
    ownerId: string;
    storyId: string;
    /** Periodic ownership/session check; false completes the stream. */
    stillAuthorized?: () => Promise<boolean>;
  }): Observable<MessageEvent> {
    if (closed) {
      throw new Error('Story update hub is closed');
    }
    const key = streamKey(args.ownerId, args.storyId);
    const group = streams.get(key) ?? new Set<ActiveStream>();
    if (group.size >= MAX_STREAMS_PER_STORY) {
      throw new Error('story_stream_limit');
    }
    if (countForOwner(args.ownerId) >= MAX_STREAMS_PER_OWNER) {
      throw new Error('owner_stream_limit');
    }
    const subject = new Subject<MessageEvent>();
    const active: ActiveStream = {
      ownerId: args.ownerId,
      storyId: args.storyId,
      subject,
    };
    group.add(active);
    streams.set(key, group);

    const stop = new Subject<void>();
    const heartbeats = interval(HEARTBEAT_MS).pipe(
      switchMap(() =>
        from(
          (async (): Promise<MessageEvent | null> => {
            if (closed) {
              return null;
            }
            if (args.stillAuthorized) {
              let check: Promise<boolean>;
              try {
                check = Promise.resolve(args.stillAuthorized());
              } catch (error) {
                check = Promise.reject(error);
              }
              const tracked: Promise<void> = check.then(
                () => {
                  pendingAuthorizations.delete(tracked);
                },
                () => {
                  pendingAuthorizations.delete(tracked);
                },
              );
              pendingAuthorizations.add(tracked);
              const authorized = await check;
              if (closed) {
                return null;
              }
              if (!authorized) {
                // Denial ends the whole merged observable, not only the
                // subject: the heartbeat interval would otherwise keep it open.
                subject.complete();
                stop.next();
                return null;
              }
            }
            return {
              type: 'heartbeat',
              data: { ok: true, listenerHealthy },
            };
          })(),
        ).pipe(switchMap((event) => (event ? of(event) : EMPTY))),
      ),
      takeUntil(stop),
    );

    return new Observable<MessageEvent>((subscriber) => {
      if (closed) {
        subscriber.complete();
      }
      const subscription = merge(subject.asObservable(), heartbeats)
        .pipe(takeUntil(stop), takeUntil(hubShutdown))
        .subscribe(subscriber);
      return () => {
        stop.next();
        stop.complete();
        subscription.unsubscribe();
        group.delete(active);
        if (group.size === 0) {
          streams.delete(key);
        }
        subject.complete();
      };
    });
  }

  async function settleClose(): Promise<void> {
    reconnectHandle?.cancel();
    reconnectHandle = null;
    listenerHealthy = false;
    hubShutdown.next();
    hubShutdown.complete();
    for (const group of streams.values()) {
      for (const stream of group) {
        stream.subject.complete();
      }
    }
    streams.clear();
    const pending = connecting;
    if (pending) {
      try {
        await pending;
      } catch {
        /* acquisition error belongs to the starter; disposal is sticky */
      }
    }
    const published = client;
    client = null;
    if (published) {
      try {
        await published.query(`UNLISTEN ${STORY_VIEW_NOTIFY_CHANNEL}`);
      } catch {
        /* closing */
      }
      try {
        await endOwnedClient(published);
      } catch {
        /* recorded as sticky disposal failure */
      }
    }
    await Promise.allSettled([...pendingAuthorizations]);
    if (disposalFailure) {
      throw (disposalFailure as { error: unknown }).error;
    }
  }

  function close(): Promise<void> {
    if (closePromise) {
      return closePromise;
    }
    closed = true;
    closePromise = Promise.resolve().then(settleClose);
    return closePromise;
  }

  /** Test/diagnostics only: active authorized stream count. */
  function activeStreamCount() {
    let total = 0;
    for (const group of streams.values()) {
      total += group.size;
    }
    return total;
  }

  function isListenerHealthy() {
    return listenerHealthy;
  }

  /** Test seam: force the current LISTEN client into the unhealthy path. */
  function simulateListenFailureForTests() {
    markUnhealthy(generation);
  }

  return {
    start,
    subscribe,
    close,
    publish,
    activeStreamCount,
    isListenerHealthy,
    simulateListenFailureForTests,
  };
}

export type StoryUpdateHub = ReturnType<typeof createStoryUpdateHub>;
