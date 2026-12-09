import type { Actor } from '@offscreen/document-collections';
import { z } from 'zod';
import type { Db } from '@offscreen/db';
import { storyPlayStep, storyPlayToolEffect } from '../db/tables/index.js';
import { playerPhaseOf } from '../progress/player-phase.js';
import {
  WORKBENCH_ATTEMPTS_MAX,
  workbenchSchema,
  type InspectionCoverage,
  type Workbench,
  type WorkbenchContext,
  type WorkbenchSection,
} from '../schemas/inspection.js';
import { readAttempts, recordedRows } from './attempt-queries.js';
import { inspectedRead, NOT_FOUND } from './audit.js';
import type { InspectionConfig } from './config.js';
import { readContextMetadata } from './context-metadata.js';
import { encodeEventCursor } from './event-cursor.js';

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
  if (!parsed.success) {
    return NOT_FOUND;
  }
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
      if (attemptId !== undefined && selected === undefined) {
        return NOT_FOUND;
      }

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
      // An authored opening has no writer context; no selection has nothing to pin.
      let context: WorkbenchContext;
      if (!selected) {
        context = { state: 'unavailable', coverage: 'not recorded' };
      } else if (selected.purpose === 'prepared-opening') {
        context = { state: 'unavailable', coverage: 'not applicable' };
      } else {
        context = await readContextMetadata(tx, storyId, selected);
      }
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
            selected?.configurationRevision,
            context.state === 'available' ? 'available' : context.coverage,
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
                // Only the publishing attempt owns the publication; a failed retry has none.
                publicationId: published(selected)
                  ? selected.publicationId
                  : null,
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
          context,
        }),
      };
    },
  );
}
