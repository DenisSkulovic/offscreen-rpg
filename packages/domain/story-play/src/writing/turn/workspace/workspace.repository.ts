import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { storyStep } from '../../../db/tables/progression.table.js';
import { storySetup } from '../../../db/tables/setup.table.js';
import { storyWorkspaceRevision } from '../../../db/tables/record.table.js';
import type { CurrentFile, WriteCall } from './workspace.types.js';

/** The live files of a step, and the revisions a call writes, by text id. */
export class WorkspaceRepository {
  constructor(private readonly db: Db) {}

  /** The live files of the step: each path's highest revision, unless it is a deletion. */
  async listLive(
    stepId: string,
    executor: Db | Tx = this.db,
  ): Promise<CurrentFile[]> {
    const { rows } = await executor.execute<{
      path: string;
      revision: number;
      text_id: string;
      byte_length: number;
      created_at: Date;
    }>(sql`
      SELECT
        revision.path,
        revision.revision,
        revision.text_id,
        stored.byte_length,
        revision.created_at
      FROM
        story_workspace_revision AS revision
        INNER JOIN stored_text AS stored ON stored.scope_id = revision.story_id
        AND stored.id = revision.text_id
      WHERE
        revision.step_id = ${stepId}
        AND NOT revision.deleted
        AND revision.revision = (
          SELECT
            max(latest.revision)
          FROM
            story_workspace_revision AS latest
          WHERE
            latest.step_id = revision.step_id
            AND latest.path = revision.path
        )
      -- Byte order, so that two databases list a workspace alike.
      ORDER BY
        revision.path COLLATE "C"
    `);
    return rows.map((r) => ({
      path: r.path,
      revision: r.revision,
      textId: r.text_id,
      byteLength: r.byte_length,
      createdAt: new Date(r.created_at),
    }));
  }

  /** The step's row, locked until the transaction ends. */
  async lockStep(tx: Tx, stepId: string) {
    const [step] = await tx
      .select({
        published: storyStep.publishedPassage,
        setup: storySetup.number,
      })
      .from(storyStep)
      .leftJoin(
        storySetup,
        and(
          eq(storySetup.storyId, storyStep.storyId),
          eq(storySetup.number, storyStep.setupNumber),
        ),
      )
      .where(eq(storyStep.id, stepId))
      .for('update', { of: storyStep });
    return step;
  }

  /** The next revision of a path: a stored text, or a deletion (null). The caller holds the story's lock. */
  async saveRevision(
    tx: Tx,
    call: WriteCall,
    path: string,
    textId: string | null,
  ): Promise<void> {
    const { storyId, stepId, attemptId, effectKey } = call;
    const [last] = await tx
      .select({ revision: storyWorkspaceRevision.revision })
      .from(storyWorkspaceRevision)
      .where(
        and(
          eq(storyWorkspaceRevision.stepId, stepId),
          eq(storyWorkspaceRevision.path, path),
        ),
      )
      .orderBy(desc(storyWorkspaceRevision.revision))
      .limit(1);
    await tx.insert(storyWorkspaceRevision).values({
      storyId,
      stepId,
      path,
      revision: (last?.revision ?? 0) + 1,
      textId,
      deleted: textId === null,
      attemptId,
      toolCallKey: effectKey,
    });
  }
}
