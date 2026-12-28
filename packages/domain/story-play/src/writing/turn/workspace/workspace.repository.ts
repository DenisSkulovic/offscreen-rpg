import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { storyStep } from '../../../db/tables/progression.table.js';
import { agentToolCall } from '../../../db/tables/agent.table.js';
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
    select r.path, r.revision, r.text_id, t.byte_length, r.created_at
    from story_workspace_revision r
    join stored_text t on t.scope_id = r.story_id and t.id = r.text_id
    where r.step_id = ${stepId} and not r.deleted
      and r.revision = (select max(m.revision) from story_workspace_revision m
                        where m.step_id = r.step_id and m.path = r.path)
    order by r.path`);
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
      .select({ published: storyStep.publishedPassage })
      .from(storyStep)
      .where(eq(storyStep.id, stepId))
      .for('update');
    return step;
  }

  async saveCall(tx: Tx, call: WriteCall): Promise<void> {
    const { storyId, attemptId, effectKey, tool, inputDigest } = call;
    await tx.insert(agentToolCall).values({
      scopeId: storyId,
      turnId: attemptId,
      effectKey,
      tool,
      inputDigest,
      state: 'applied',
    });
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
