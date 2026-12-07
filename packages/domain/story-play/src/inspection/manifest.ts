import { and, count, desc, eq, max } from 'drizzle-orm';
import type { Actor } from '@offscreen/document-collections';
import { AuthorityDenied } from '@offscreen/stories';
import { z } from 'zod';
import type { Db, Tx } from '@offscreen/db';
import {
  storyPlayAdmission,
  storyPlayAttempt,
  storyPlayStep,
  storyPlayToolEffect,
  storyPublication,
} from '../db/tables.js';
import { playerPhaseOf } from '../progress/player-phase.js';
import {
  WORKBENCH_ATTEMPTS_MAX,
  workbenchSchema,
  type InspectionCoverage,
  type Workbench,
  type WorkbenchSection,
} from '../schemas/inspection.js';
import { recordAccess } from './audit.js';
import type { InspectionConfig } from './config.js';
import { requireInspector } from './designation.js';

/** The one refusal of a dev read: denied, foreign and missing are indistinguishable. */
export const NOT_FOUND = { kind: 'not-found' } as const;

export interface InspectionRead {
  readonly storyId: string;
  readonly attemptId?: string | undefined;
  readonly action: string;
  readonly requestCorrelation: string;
}

/**
 * Every dev read: authority, the read and its audit row in one transaction, which commits
 * before anything is returned. An audit failure rejects with `AuditUnavailable`, which the
 * host conceals as not found. A denial is audited in its own transaction, so the refusal
 * does not roll it back; its audit failure still answers not found.
 */
export async function inspectedRead<T extends { readonly kind: string }>(
  db: Db,
  cfg: InspectionConfig,
  actor: Actor,
  request: InspectionRead,
  read: (tx: Tx) => Promise<T>,
): Promise<T | typeof NOT_FOUND> {
  const row = {
    actorUserId: actor.userId,
    storyId: request.storyId,
    ...(request.attemptId !== undefined && { attemptId: request.attemptId }),
    action: request.action,
    requestCorrelation: request.requestCorrelation,
  };
  try {
    return await db.transaction(
      async (tx) => {
        const { purpose } = await requireInspector(
          tx,
          cfg,
          actor,
          request.storyId,
        );
        const result = await read(tx);
        await recordAccess(tx, { ...row, purpose, outcome: result.kind });
        return result;
      },
      { isolationLevel: 'repeatable read' },
    );
  } catch (error) {
    if (!(error instanceof AuthorityDenied)) throw error;
    await db
      .transaction((tx) =>
        recordAccess(tx, {
          ...row,
          purpose: 'development-inspection',
          outcome: 'denied',
        }),
      )
      .catch(() => undefined);
    return NOT_FOUND;
  }
}

export interface EventPosition {
  readonly step: number;
  readonly effect: number;
}

const ordinal = z.int().min(0);
const cursorSchema = z.tuple([z.uuid(), z.uuid(), ordinal, ordinal]);

export const encodeEventCursor = (
  storyId: string,
  attemptId: string,
  at: EventPosition,
): string =>
  Buffer.from(
    JSON.stringify([storyId, attemptId, at.step, at.effect]),
    'utf8',
  ).toString('base64url');

/** `undefined` for a malformed cursor and for one of another story or attempt. */
export function decodeEventCursor(
  storyId: string,
  attemptId: string,
  cursor: string,
): EventPosition | undefined {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  const parsed = cursorSchema.safeParse(value);
  if (!parsed.success) return undefined;
  const [story, attempt, step, effect] = parsed.data;
  return story === storyId && attempt === attemptId
    ? { step, effect }
    : undefined;
}

/** Admissions of the story with their attempts and publication, newest first. */
export function readAttempts(
  tx: Tx,
  storyId: string,
  attemptId: string | undefined,
  limit: number,
) {
  return tx
    .select({
      admissionId: storyPlayAdmission.id,
      purpose: storyPlayAdmission.purpose,
      openingPolicy: storyPlayAdmission.openingPolicy,
      openingBlock: storyPlayAdmission.openingBlock,
      attemptId: storyPlayAttempt.id,
      attemptOrdinal: storyPlayAttempt.ordinal,
      status: storyPlayAttempt.status,
      startState: storyPlayAttempt.startState,
      heldReason: storyPlayAttempt.heldReason,
      failureCode: storyPlayAttempt.failureCode,
      publicationId: storyPublication.id,
      publicationAttemptId: storyPublication.attemptId,
      publicationSequence: storyPublication.sequence,
    })
    .from(storyPlayAdmission)
    .leftJoin(
      storyPlayAttempt,
      eq(storyPlayAttempt.admissionId, storyPlayAdmission.id),
    )
    .leftJoin(
      storyPublication,
      eq(storyPublication.admissionId, storyPlayAdmission.id),
    )
    .where(
      and(
        eq(storyPlayAdmission.storyId, storyId),
        attemptId === undefined
          ? undefined
          : eq(storyPlayAttempt.id, attemptId),
      ),
    )
    .orderBy(
      desc(storyPlayAdmission.baseSequence),
      desc(storyPlayAttempt.ordinal),
    )
    .limit(limit);
}

type AttemptRow = Awaited<ReturnType<typeof readAttempts>>[number];

/** An admission's publication belongs to the attempt that made it (none when authored). */
const published = (row: AttemptRow): boolean =>
  row.publicationId !== null && row.publicationAttemptId === row.attemptId;

const entryOf = (row: AttemptRow) => ({
  admissionId: row.admissionId,
  purpose: row.purpose,
  attemptId: row.attemptId,
  attemptOrdinal: row.attemptOrdinal,
  status: row.status,
  publicationSequence: published(row) ? row.publicationSequence : null,
});

const sectionOf = (
  rows: number,
  missing: InspectionCoverage,
): WorkbenchSection =>
  rows > 0
    ? { state: 'available', count: rows }
    : { state: 'unavailable', coverage: missing };

export async function recordedRows(
  tx: Tx,
  table: typeof storyPlayStep | typeof storyPlayToolEffect,
  attemptId: string,
): Promise<{ count: number; last: number }> {
  const [row] = await tx
    .select({ count: count(), last: max(table.ordinal) })
    .from(table)
    .where(eq(table.attemptId, attemptId));
  return { count: row?.count ?? 0, last: Number(row?.last ?? 0) };
}

const inputSchema = z.strictObject({
  storyId: z.uuid(),
  attemptId: z.uuid().optional(),
  requestCorrelation: z.string().min(1).max(256),
});

export type ReadWorkbenchResult =
  { readonly kind: 'ok'; readonly workbench: Workbench } | typeof NOT_FOUND;

/**
 * The manifest of one attempt, by default the latest admission's latest. One audit row per
 * request. An attempt that is not this story's is not found.
 */
export async function readWorkbench(
  db: Db,
  cfg: InspectionConfig,
  actor: Actor,
  input: {
    storyId: string;
    attemptId?: string | undefined;
    requestCorrelation: string;
  },
): Promise<ReadWorkbenchResult> {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) return NOT_FOUND;
  const { storyId, attemptId, requestCorrelation } = parsed.data;
  return inspectedRead(
    db,
    cfg,
    actor,
    { storyId, attemptId, action: 'workbench-manifest', requestCorrelation },
    async (tx): Promise<ReadWorkbenchResult> => {
      const rows = await readAttempts(
        tx,
        storyId,
        undefined,
        WORKBENCH_ATTEMPTS_MAX + 1,
      );
      const selected =
        attemptId === undefined
          ? rows[0]
          : (await readAttempts(tx, storyId, attemptId, 1))[0];
      if (attemptId !== undefined && selected === undefined) return NOT_FOUND;

      const id = selected?.attemptId ?? null;
      const none = { count: 0, last: 0 };
      const steps = id ? await recordedRows(tx, storyPlayStep, id) : none;
      const effects = id
        ? await recordedRows(tx, storyPlayToolEffect, id)
        : none;
      // An authored publication has no writer attempt and no trace.
      const missing: InspectionCoverage =
        selected?.purpose === 'prepared-opening'
          ? 'not applicable'
          : 'not recorded';
      const phase = playerPhaseOf(
        selected && {
          ...selected,
          storyId,
          chosenOptionOrdinal: null,
          usageOperationId: null,
          publicationId: published(selected) ? selected.publicationId : null,
        },
      );
      return {
        kind: 'ok',
        workbench: workbenchSchema.parse({
          storyId,
          phase,
          revision: [
            selected?.admissionId,
            id,
            selected?.status,
            selected?.startState,
            selected?.openingBlock,
            selected?.publicationId,
            steps.last,
            effects.last,
          ].join('|'),
          cursor: id
            ? encodeEventCursor(storyId, id, {
                step: steps.last,
                effect: effects.last,
              })
            : null,
          selected: selected
            ? {
                ...entryOf(selected),
                startState: selected.startState,
                heldReason: selected.heldReason,
                failureCode: selected.failureCode,
              }
            : null,
          attempts: rows.slice(0, WORKBENCH_ATTEMPTS_MAX).map(entryOf),
          attemptsTruncated: rows.length > WORKBENCH_ATTEMPTS_MAX,
          sections: {
            steps: sectionOf(steps.count, missing),
            effects: sectionOf(effects.count, missing),
          },
        }),
      };
    },
  );
}
