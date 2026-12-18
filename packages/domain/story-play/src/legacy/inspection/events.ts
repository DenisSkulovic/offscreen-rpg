import { and, asc, eq, gt } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import { z } from 'zod';
import type { Db, Tx } from '@offscreen/db';
import {
  storyPlayAdmission,
  storyPlayAttempt,
  storyPlayStep,
  storyPlayToolEffect,
} from '../db/tables/index.js';
import type { ReadDevEvents } from './live/stream.js';
import {
  attemptEventsPageSchema,
  inspectionEffectSchema,
  inspectionStepSchema,
  INSPECTION_EVENTS_MAX,
  INSPECTION_PAGE_BYTES,
  type AttemptEventsPage,
} from '../schemas/inspection.js';
import type { InspectionConfig } from './config.js';
import { readAttempts, recordedRows } from './attempt-queries.js';
import { inspectedRead, NOT_FOUND } from './audit.js';
import {
  decodeEventCursor,
  encodeEventCursor,
  type EventPosition,
} from './event-cursor.js';

/*
 * The metadata listing of an attempt's step and effect rows: no body, digest or served
 * observation is selected. A cursor passes a row once; a later status change of that row is
 * seen by reading again without it.
 */

function readSteps(tx: Tx, attemptId: string, after: number, limit: number) {
  const t = storyPlayStep;
  return tx
    .select({
      ordinal: t.ordinal,
      stepId: t.stepId,
      logicalAttemptId: t.logicalAttemptId,
      turnId: t.turnId,
      parentEffectKey: t.parentEffectKey,
      status: t.status,
      reason: t.reason,
      createdAt: t.createdAt,
      dispatchedAt: t.dispatchedAt,
      terminalAt: t.terminalAt,
    })
    .from(t)
    .where(and(eq(t.attemptId, attemptId), gt(t.ordinal, BigInt(after))))
    .orderBy(asc(t.ordinal))
    .limit(limit);
}

function readEffects(tx: Tx, attemptId: string, after: number, limit: number) {
  const t = storyPlayToolEffect;
  return tx
    .select({
      ordinal: t.ordinal,
      effectKey: t.effectKey,
      toolName: t.toolName,
      toolVersion: t.toolVersion,
      status: t.status,
      receiptRef: t.receiptRef,
      createdAt: t.createdAt,
      updatedAt: t.updatedAt,
    })
    .from(t)
    .where(and(eq(t.attemptId, attemptId), gt(t.ordinal, after)))
    .orderBy(asc(t.ordinal))
    .limit(limit);
}

/**
 * At most `INSPECTION_EVENTS_MAX` rows and `INSPECTION_PAGE_BYTES` of row JSON after a
 * position, steps first; always at least one row when any is left.
 */
async function readEventPage(tx: Tx, attemptId: string, from: EventPosition) {
  let rows = 0;
  let bytes = 0;
  let full = false;
  const take = <R>(found: readonly R[]): R[] => {
    const taken: R[] = [];
    for (const row of found) {
      const size = Buffer.byteLength(JSON.stringify(row), 'utf8');
      full ||=
        rows === INSPECTION_EVENTS_MAX ||
        (rows > 0 && bytes + size > INSPECTION_PAGE_BYTES);
      if (full) {
        break;
      }
      rows += 1;
      bytes += size;
      taken.push(row);
    }
    return taken;
  };

  // One row beyond the room left tells whether more remains.
  const foundSteps = (
    await readSteps(tx, attemptId, from.step, INSPECTION_EVENTS_MAX + 1)
  ).map((row) => ({ ...row, ordinal: Number(row.ordinal) }));
  const steps = take(foundSteps);
  const foundEffects = await readEffects(
    tx,
    attemptId,
    from.effect,
    INSPECTION_EVENTS_MAX - rows + 1,
  );
  const effects = take(foundEffects);

  return {
    steps,
    effects,
    more:
      steps.length < foundSteps.length || effects.length < foundEffects.length,
  };
}

/**
 * The development stream's durable replay of the story's current attempt (the latest
 * admission's latest), for a transaction that has already authorized the inspector. A
 * cursor of another attempt, or ahead of the recorded rows, cannot be served.
 */
export const readDevEvents: ReadDevEvents = async (tx, storyId, after) => {
  const [current] = await readAttempts(tx, storyId, undefined, 1);
  const attemptId = current?.attemptId ?? null;
  if (after && after.attemptId !== attemptId) {
    return null;
  }
  if (attemptId === null) {
    return { attemptId, steps: [], effects: [], more: false };
  }
  if (after) {
    const steps = await recordedRows(tx, storyPlayStep, attemptId);
    const effects = await recordedRows(tx, storyPlayToolEffect, attemptId);
    if (after.step > steps.last || after.effect > effects.last) {
      return null;
    }
  }
  const page = await readEventPage(
    tx,
    attemptId,
    after ?? { step: 0, effect: 0 },
  );
  return {
    attemptId,
    steps: page.steps.map((row) => inspectionStepSchema.parse(row)),
    effects: page.effects.map((row) => inspectionEffectSchema.parse(row)),
    more: page.more,
  };
};

const inputSchema = z.strictObject({
  storyId: z.uuid(),
  attemptId: z.uuid(),
  after: z.string().optional(),
  requestCorrelation: z.string().min(1).max(256),
});

export type ListAttemptEventsResult =
  | ({ readonly kind: 'ok' } & AttemptEventsPage)
  | { readonly kind: 'invalid-cursor' }
  | typeof NOT_FOUND;

/**
 * At most `INSPECTION_EVENTS_MAX` rows and `INSPECTION_PAGE_BYTES` of row JSON per page,
 * steps first; always at least one row when any is left. One audit row per request.
 */
export async function listAttemptEvents(
  db: Db,
  cfg: InspectionConfig,
  actor: Actor,
  input: {
    storyId: string;
    attemptId: string;
    after?: string | undefined;
    requestCorrelation: string;
  },
): Promise<ListAttemptEventsResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    return NOT_FOUND;
  }
  const { storyId, attemptId, after, requestCorrelation } = parsed.data;
  return inspectedRead(
    db,
    cfg,
    actor,
    { storyId, attemptId, action: 'attempt-events', requestCorrelation },
    async (tx): Promise<ListAttemptEventsResult> => {
      // The attempt must be this story's before any of its rows is read.
      const [owned] = await tx
        .select({ id: storyPlayAttempt.id })
        .from(storyPlayAttempt)
        .innerJoin(
          storyPlayAdmission,
          eq(storyPlayAdmission.id, storyPlayAttempt.admissionId),
        )
        .where(
          and(
            eq(storyPlayAttempt.id, attemptId),
            eq(storyPlayAdmission.storyId, storyId),
          ),
        );
      if (!owned) {
        return NOT_FOUND;
      }
      const from =
        after === undefined
          ? { step: 0, effect: 0 }
          : decodeEventCursor(storyId, attemptId, after);
      if (!from) {
        return { kind: 'invalid-cursor' };
      }

      const page = await readEventPage(tx, attemptId, from);
      return {
        kind: 'ok',
        ...attemptEventsPageSchema.parse({
          steps: page.steps,
          effects: page.effects,
          cursor: encodeEventCursor(storyId, attemptId, {
            step: page.steps.at(-1)?.ordinal ?? from.step,
            effect: page.effects.at(-1)?.ordinal ?? from.effect,
          }),
          more: page.more,
        }),
      };
    },
  );
}
