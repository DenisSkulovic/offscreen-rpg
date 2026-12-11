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

/** A read and audited page, held aside until its transaction commits. */
interface PreparedPage {
  readonly frames: readonly DevEvent[];
  readonly cursor: DevCursor | null;
  readonly attemptId: string | null;
  readonly more: boolean;
}

function parseCursor(value: string | undefined): DevCursor | null {
  const match = value === undefined ? null : devCursorPattern.exec(value);
  const attemptId = match?.[1];
  const step = match?.[2];
  const effect = match?.[3];
  if (attemptId === undefined || step === undefined || effect === undefined) {
    return null;
  }
  return { attemptId, step: Number(step), effect: Number(effect) };
}

/**
 * Subscribe, read an authorized snapshot and replay, then drain what arrived meanwhile. A refusal
 * here rejects (nothing has been sent); after that any refusal or read failure ends the stream
 * silently. Durable rows are read only when the consumer asks. Each replay page is authorized and
 * audited in one transaction and queued only after it commits; the session and designation are
 * checked again before each queued snapshot or timeline frame is handed out. A preview batch is
 * authorized and audited at the moment it is handed out, never when it is queued.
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
      try {
        unsubscribe().catch(() => undefined);
      } catch {
        // One failed unsubscribe must not block the rest.
      }
    }
    release();
    wake?.();
  };

  const authorize = (tx: Tx) =>
    requireInspector(tx, deps.inspection, actor, storyId);

  /** Reads the next page and writes its audit row. Changes nothing the consumer can see. */
  const preparePage = async (
    tx: Tx,
    purpose: string,
  ): Promise<PreparedPage> => {
    let from = cursor;
    let restart = reset;
    let page = await deps.readEvents(tx, storyId, from);
    if (from && page?.attemptId !== from.attemptId) {
      from = null;
      restart = true;
      page = await deps.readEvents(tx, storyId, null);
    }
    if (!page) {
      throw new Error('replay unavailable');
    }
    const { attemptId } = page;
    const frames: DevEvent[] = [];
    if (restart || attemptId !== shown) {
      frames.push({ type: 'snapshot', attemptId });
    }
    let next = from;
    let step = from?.step ?? 0;
    let effect = from?.effect ?? 0;
    const range = `${String(step)}.${String(effect)}`;
    if (attemptId !== null) {
      const add = (kind: 'step' | 'effect', data: DevRow): void => {
        if (kind === 'step') {
          step = data.ordinal;
        } else {
          effect = data.ordinal;
        }
        next = { attemptId, step, effect };
        frames.push({
          type: 'timeline',
          id: `${attemptId}:${String(step)}.${String(effect)}`,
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
    await recordAccess(tx, {
      actorUserId: actor.userId,
      storyId,
      ...(attemptId !== null && { attemptId }),
      object: `${range}-${String(step)}.${String(effect)}`,
      action: 'dev-stream-page',
      purpose,
      outcome: 'disclosed',
      requestCorrelation: request.requestCorrelation,
    });
    return { frames, cursor: next, attemptId, more: page.more };
  };

  /** Only after the page's transaction has committed. */
  const queuePage = (page: PreparedPage): void => {
    if (closed) {
      return;
    }
    backlog.push(...page.frames);
    cursor = page.cursor;
    shown = page.attemptId;
    reset = false;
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
      onHint(null);
      return;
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
      last?.event.attemptId === attemptId &&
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
      close();
      return;
    }
    wake?.();
  };

  /** A fresh session and designation check. A refusal or failure closes the stream. */
  const stillAllowed = async (): Promise<boolean> => {
    try {
      if (await deps.verifySession()) {
        await deps.db.transaction(authorize);
      } else {
        close();
      }
    } catch {
      close();
    }
    // `close` may have run while the check was awaited.
    return !closed;
  };

  /** The idle re-authorization, independent of whether the consumer is reading. */
  const heartbeat = async (): Promise<void> => {
    if (closed || checking) {
      return;
    }
    checking = true;
    try {
      if (await stillAllowed()) {
        beat = dirty = true;
        wake?.();
      }
    } finally {
      checking = false;
    }
  };

  /** Audit commits before disclosure. `undefined` withholds the batch. */
  const disclose = async (): Promise<Preview | undefined> => {
    const batch = previews.shift();
    if (batch === undefined) {return undefined;}
    const { event, bytes } = batch;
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
          object: `${event.stepId}:${String(event.firstSeq)}-${String(event.lastSeq)}`,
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
        const isPrivate =
          queued.type === 'snapshot' || queued.type === 'timeline';
        if (isPrivate && !(await stillAllowed())) {
          continue;
        }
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
          const page = await deps.db.transaction(async (tx) => {
            const { purpose } = await authorize(tx);
            return preparePage(tx, purpose);
          });
          queuePage(page);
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
      if (event !== undefined && !(((): boolean => closed)())) {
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
    const firstPage = await deps.db.transaction(async (tx) => {
      const { purpose } = await authorize(tx);
      const page = await preparePage(tx, purpose);
      await recordAccess(tx, {
        actorUserId: actor.userId,
        storyId,
        action: 'dev-stream-open',
        purpose,
        outcome: 'disclosed',
        requestCorrelation: request.requestCorrelation,
      });
      return page;
    });
    queuePage(firstPage);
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
  timer = setInterval(() => {
    heartbeat().catch(close);
  }, DEV_STREAM_LIMITS.heartbeatMs);

  const done = { done: true, value: undefined } as const;
  const stream: DevStream = {
    async next() {
      const value = await pull();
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
