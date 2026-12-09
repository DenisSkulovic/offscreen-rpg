import type { Actor } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import type { Db, Tx } from '@offscreen/db';
import { AuditUnavailable, recordAccess } from '../audit.js';
import type { InspectionConfig } from '../config.js';
import { requireInspector } from '../designation.js';
import { devCursorPattern, type DevEvent } from '../../schemas/dev-stream.js';
import { hintChannel } from '../../progress/hints.js';
import type { PlayerStreamDeps } from '../../progress/player-stream.js';
import {
  devChannel,
  PREVIEW_BATCH_BYTES,
  previewMessageSchema,
} from './preview.js';

export const DEV_STREAM_LIMITS = {
  previewIntervalMs: 200,
  queuedBatches: 64,
  queuedBytes: 256 * 1024,
  heartbeatMs: 15_000,
} as const;

export interface DevCursor {
  readonly attemptId: string;
  /** The last step and effect ordinals passed; 0 for none. */
  readonly step: number;
  readonly effect: number;
}

type DevRow = { readonly ordinal: number } & Record<string, unknown>;

export interface DevReplayPage {
  /** The story's current attempt, whose rows these are; `null` before the first one. */
  readonly attemptId: string | null;
  /**
   * Each in its own ascending ordinal; metadata only, never a body. Together at most 100 rows and
   * 256 KiB.
   */
  readonly steps: readonly DevRow[];
  readonly effects: readonly DevRow[];
  readonly more: boolean;
}

/**
 * The durable replay source, called in a transaction that has already authorized the inspector.
 * `after === null` reads the current attempt from its start. `null` means the cursor cannot be
 * served for this story (foreign, expired or ahead).
 */
export type ReadDevEvents = (
  tx: Tx,
  storyId: string,
  after: DevCursor | null,
) => Promise<DevReplayPage | null>;

export interface DevStreamDeps {
  readonly db: Db;
  readonly inspection: InspectionConfig;
  /** Carries the content-free hints. */
  readonly subscriber: PlayerStreamDeps['subscriber'];
  /** The dedicated preview user. Absent: no preview channel is subscribed. */
  readonly previewSubscriber?: PlayerStreamDeps['subscriber'] | undefined;
  readonly verifySession: PlayerStreamDeps['verifySession'];
  readonly readEvents: ReadDevEvents;
  readonly limits: PlayerStreamDeps['limits'];
}

export interface DevStream extends AsyncIterableIterator<DevEvent> {
  close(): void;
}

type Preview = Extract<DevEvent, { type: 'preview' }>;

function parseCursor(value: string | undefined): DevCursor | null {
  const match = value === undefined ? null : devCursorPattern.exec(value);
  return match
    ? {
        attemptId: match[1]!,
        step: Number(match[2]),
        effect: Number(match[3]),
      }
    : null;
}

/**
 * Subscribe, read an authorized snapshot and replay, then drain what arrived meanwhile. A refusal
 * here rejects (nothing has been sent); after that any refusal or read failure ends the stream
 * silently. Durable rows are read only when the consumer asks, and the session is verified before
 * each replay batch. A preview batch is authorized and
 * audited at the moment it is handed out, never when it is queued.
 */
export async function openDevStream(
  deps: DevStreamDeps,
  actor: Actor,
  storyId: string,
  lastEventId: string | undefined,
  request: { readonly owner: string; readonly requestCorrelation: string },
): Promise<DevStream> {
  const release = deps.limits.acquire(actor.userId, storyId);
  const unsubscribes: (() => Promise<void>)[] = [];
  const backlog: DevEvent[] = [];
  let previews: { event: Preview; bytes: number }[] = [];
  let previewBytes = 0;
  let lastPreviewAt = -Infinity;
  let wake: (() => void) | undefined;
  let timer: ReturnType<typeof setInterval> | undefined = undefined;
  let closed = false;
  let dirty = false;
  let hinted = false;
  let beat = false;
  let interrupted = false;
  let checking = false;
  let cursor = parseCursor(lastEventId);
  let shown: string | null | undefined = cursor?.attemptId;
  let reset = lastEventId !== undefined && lastEventId !== '' && !cursor;

  const close = (): void => {
    if (closed) {
      return;
    }
    closed = true;
    backlog.length = 0;
    previews = [];
    if (timer !== undefined) {
      clearInterval(timer);
    }
    for (const unsubscribe of unsubscribes) {
      unsubscribe().catch(() => undefined);
    }
    release();
    wake?.();
  };

  const authorize = (tx: Tx) =>
    requireInspector(tx, deps.inspection, actor, storyId);

  const replay = async (tx: Tx): Promise<void> => {
    let page = await deps.readEvents(tx, storyId, cursor);
    if (cursor && (!page || page.attemptId !== cursor.attemptId)) {
      cursor = null;
      reset = true;
      page = await deps.readEvents(tx, storyId, null);
    }
    if (!page) {
      throw new Error('replay unavailable');
    }
    if (reset || page.attemptId !== shown) {
      backlog.push({ type: 'snapshot', attemptId: page.attemptId });
      shown = page.attemptId;
      reset = false;
    }
    const { attemptId } = page;
    if (attemptId !== null) {
      let step = cursor?.step ?? 0;
      let effect = cursor?.effect ?? 0;
      const add = (kind: 'step' | 'effect', data: DevRow): void => {
        if (kind === 'step') {
          step = data.ordinal;
        } else {
          effect = data.ordinal;
        }
        cursor = { attemptId, step, effect };
        backlog.push({
          type: 'timeline',
          id: `${attemptId}:${step}.${effect}`,
          kind,
          data,
        });
      };
      for (const row of page.steps) {
        add('step', row);
      }
      for (const row of page.effects) {
        add('effect', row);
      }
    }
    if (page.more) {
      dirty = true;
    }
  };

  const onHint = (message: string | null): void => {
    if (message === null) {
      interrupted = true;
    }
    dirty = hinted = true;
    wake?.();
  };

  const onPreview = (message: string | null): void => {
    if (closed) {
      return;
    }
    if (message === null) {
      return onHint(null);
    }
    let value: unknown;
    try {
      value = JSON.parse(message);
    } catch {
      return;
    }
    const parsed = previewMessageSchema.safeParse(value);
    if (!parsed.success) {
      return;
    }
    const { attemptId, stepId, seq, text } = parsed.data;
    const bytes = Buffer.byteLength(text);
    if (bytes > PREVIEW_BATCH_BYTES) {
      return;
    }
    const last = previews.at(-1);
    previewBytes += bytes;
    if (
      last &&
      last.event.attemptId === attemptId &&
      last.event.stepId === stepId &&
      last.event.lastSeq + 1 === seq &&
      last.bytes + bytes <= PREVIEW_BATCH_BYTES
    ) {
      last.event.text += text;
      last.event.lastSeq = seq;
      last.bytes += bytes;
    } else {
      previews.push({
        event: {
          type: 'preview',
          attemptId,
          stepId,
          firstSeq: seq,
          lastSeq: seq,
          text,
        },
        bytes,
      });
    }
    // A consumer this far behind is ended; it reconnects to the durable rows.
    if (
      previews.length > DEV_STREAM_LIMITS.queuedBatches ||
      previewBytes > DEV_STREAM_LIMITS.queuedBytes
    ) {
      return close();
    }
    wake?.();
  };

  /** The idle re-authorization, independent of whether the consumer is reading. */
  const heartbeat = async (): Promise<void> => {
    if (checking) {
      return;
    }
    checking = true;
    try {
      if (!(await deps.verifySession())) {
        return close();
      }
      await deps.db.transaction(authorize);
      beat = dirty = true;
      wake?.();
    } catch {
      close();
    } finally {
      checking = false;
    }
  };

  /** Audit commits before disclosure. `undefined` withholds the batch. */
  const disclose = async (): Promise<Preview | undefined> => {
    const { event, bytes } = previews.shift()!;
    previewBytes -= bytes;
    lastPreviewAt = Date.now();
    try {
      if (!(await deps.verifySession())) {
        close();
        return undefined;
      }
      await deps.db.transaction(async (tx) => {
        const { purpose } = await authorize(tx);
        await recordAccess(tx, {
          actorUserId: actor.userId,
          storyId,
          attemptId: event.attemptId,
          object: `${event.stepId}:${event.firstSeq}-${event.lastSeq}`,
          action: 'preview-batch',
          purpose,
          outcome: 'disclosed',
          requestCorrelation: request.requestCorrelation,
        });
      });
      return event;
    } catch (error) {
      if (error instanceof AuditUnavailable) {
        interrupted = true;
      } else {
        close();
      }
      return undefined;
    }
  };

  const pause = (ms: number | undefined): Promise<void> =>
    new Promise((resolve) => {
      const delay = ms === undefined ? undefined : setTimeout(done, ms);
      function done() {
        clearTimeout(delay);
        wake = undefined;
        resolve();
      }
      wake = done;
    });

  const pull = async (): Promise<DevEvent | undefined> => {
    while (!closed) {
      const queued = backlog.shift();
      if (queued) {
        return queued;
      }
      if (beat) {
        beat = false;
        return { type: 'heartbeat' };
      }
      if (interrupted) {
        interrupted = false;
        return { type: 'preview-interrupted' };
      }
      if (dirty) {
        const wasHinted = hinted;
        dirty = hinted = false;
        try {
          if (!(await deps.verifySession())) {
            close();
            continue;
          }
          await deps.db.transaction(async (tx) => {
            await authorize(tx);
            await replay(tx);
          });
        } catch {
          close();
        }
        if (wasHinted) {
          backlog.push({ type: 'changed' });
        }
        continue;
      }
      if (previews.length === 0) {
        await pause(undefined);
        continue;
      }
      const wait =
        lastPreviewAt + DEV_STREAM_LIMITS.previewIntervalMs - Date.now();
      if (wait > 0) {
        await pause(Math.min(wait, DEV_STREAM_LIMITS.previewIntervalMs));
        continue;
      }
      const event = await disclose();
      // `close` may have run while the audit was being written.
      if (event && !closed) {
        return event;
      }
    }
    return undefined;
  };

  try {
    unsubscribes.push(
      await deps.subscriber.subscribe(hintChannel(storyId), onHint),
    );
    // A missing or refused preview channel leaves the durable timeline working.
    const preview = await deps.previewSubscriber
      ?.subscribe(devChannel(storyId), onPreview)
      .catch(() => undefined);
    if (preview) {
      unsubscribes.push(preview);
    }
    backlog.push({
      type: 'ready',
      protocol: 1,
      tier: 'dev',
      owner: request.owner,
      storyId,
    });
    if (!preview) {
      backlog.push({ type: 'preview-unavailable' });
    }
    if (!(await deps.verifySession())) {
      throw new AuthorityDenied();
    }
    await deps.db.transaction(async (tx) => {
      const { purpose } = await authorize(tx);
      await replay(tx);
      await recordAccess(tx, {
        actorUserId: actor.userId,
        storyId,
        action: 'dev-stream-open',
        purpose,
        outcome: 'disclosed',
        requestCorrelation: request.requestCorrelation,
      });
    });
  } catch (error) {
    close();
    // Recorded in its own transaction, which the refusal does not roll back.
    if (error instanceof AuthorityDenied) {
      await deps.db
        .transaction((tx) =>
          recordAccess(tx, {
            actorUserId: actor.userId,
            storyId,
            action: 'dev-stream-open',
            purpose: 'development-inspection',
            outcome: 'denied',
            requestCorrelation: request.requestCorrelation,
          }),
        )
        .catch(() => undefined);
    }
    throw error;
  }
  if (!closed) {
    timer = setInterval(() => void heartbeat(), DEV_STREAM_LIMITS.heartbeatMs);
  }

  const done = { done: true, value: undefined } as const;
  const stream: DevStream = {
    async next() {
      const value = await pull();
      return value === undefined ? done : { done: false, value };
    },
    async return() {
      close();
      return done;
    },
    close,
    [Symbol.asyncIterator]() {
      return stream;
    },
  };
  return stream;
}
