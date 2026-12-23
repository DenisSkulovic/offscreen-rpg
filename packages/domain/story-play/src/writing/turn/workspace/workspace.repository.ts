import { and, desc, eq, sql } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import type {
  createTextStore,
  PreparedText,
} from '@offscreen/text-versioning/store';
import { storyStep } from '../../../db/tables/progression.js';
import {
  storyToolCall,
  storyWorkspaceRevision,
} from '../../../db/tables/records.js';
import { StoryErased } from '../../../story/story-play.errors.js';
import type { CurrentFile, WriteCall } from './workspace.types.js';

type Texts = Pick<
  ReturnType<typeof createTextStore>,
  'prepareText' | 'putTexts' | 'readTexts' | 'isScopeErased'
>;

/** The live files of a step and their texts, and the revisions a call writes. */
export class WorkspaceRepository {
  constructor(
    private readonly db: Db,
    private readonly texts: Texts,
  ) {}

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

  /** The text, or undefined when it is not there to read. */
  async readText(storyId: string, textId: string): Promise<string | undefined> {
    const [stored] = await this.texts.readTexts(this.db, storyId, [textId]);
    return stored?.state === 'present' ? stored.text : undefined;
  }

  /** Encodes a text, as a delta against its base when it has one. */
  async prepareText(
    content: string,
    base?: { readonly id: string; readonly text: string },
  ): Promise<PreparedText> {
    return await this.texts.prepareText(content, base);
  }

  async isStoryErased(tx: Tx, storyId: string): Promise<boolean> {
    return await this.texts.isScopeErased(tx, storyId);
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
    await tx.insert(storyToolCall).values({
      storyId,
      attemptId,
      effectKey,
      tool,
      inputDigest,
      state: 'applied',
    });
  }

  /** The next revision of a path: a text, or a deletion. The caller holds the story's lock. */
  async saveRevision(
    tx: Tx,
    call: WriteCall,
    path: string,
    text: PreparedText | undefined,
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
    const textId =
      text === undefined ? null : await this.saveText(tx, storyId, text);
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

  /** Stores one text in the story's scope; an erased write is never a live result. */
  private async saveText(
    tx: Tx,
    storyId: string,
    prepared: PreparedText,
  ): Promise<string> {
    const { erased, ids } = await this.texts.putTexts(tx, storyId, [prepared]);
    if (erased) {
      throw new StoryErased(storyId);
    }
    const [id] = ids;
    if (id === undefined) {
      throw new Error('the text store returned no id');
    }
    return id;
  }
}
