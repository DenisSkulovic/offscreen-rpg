import { and, asc, eq, gt } from 'drizzle-orm';
import type { Actor, Db, Tx } from '@offscreen/document-collections';
import { z } from 'zod';
import {
  storyPlayAdmission,
  storyPlayAttempt,
  storyPlayStep,
  storyPlayToolEffect,
} from '../db/tables.js';
import {
  attemptEventsPageSchema,
  INSPECTION_EVENTS_MAX,
  INSPECTION_PAGE_BYTES,
  type AttemptEventsPage,
} from '../schemas/inspection.js';
import type { InspectionConfig } from './config.js';
import {
  decodeEventCursor,
  encodeEventCursor,
  inspectedRead,
  NOT_FOUND,
} from './manifest.js';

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
  if (!parsed.success) return NOT_FOUND;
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
      if (!owned) return NOT_FOUND;
      const from =
        after === undefined
          ? { step: 0, effect: 0 }
          : decodeEventCursor(storyId, attemptId, after);
      if (!from) return { kind: 'invalid-cursor' };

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
          if (full) break;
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
        kind: 'ok',
        ...attemptEventsPageSchema.parse({
          steps,
          effects,
          cursor: encodeEventCursor(storyId, attemptId, {
            step: steps.at(-1)?.ordinal ?? from.step,
            effect: effects.at(-1)?.ordinal ?? from.effect,
          }),
          more:
            steps.length < foundSteps.length ||
            effects.length < foundEffects.length,
        }),
      };
    },
  );
}
