import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { modelCall } from '@offscreen/model-execution/db';
import type { createTextStore } from '@offscreen/text-versioning/store';
import {
  storyAttempt,
  storyPassage,
  storySetting,
  storyStep,
} from '../../db/tables/progression.table.js';
import {
  storyInspectionAudit,
  storyToolCall,
  storyWorkspaceRevision,
} from '../../db/tables/record.table.js';

import type { TextRead } from '../../story/stored-text.rules.js';

/** What inspection reads of a story's records and writes of who looked (SP-141). */
export class InspectionRepository {
  constructor(
    private readonly db: Db,
    private readonly texts: Pick<
      ReturnType<typeof createTextStore>,
      'readTexts'
    >,
  ) {}

  async saveAudit(audit: {
    readonly developerId: string;
    readonly storyId: string;
    readonly subject: string;
    readonly granted: boolean;
  }): Promise<void> {
    await this.db
      .insert(storyInspectionAudit)
      .values({ id: randomUUID(), ...audit });
  }

  async findInspectSetting(tx: Tx, storyId: string): Promise<boolean> {
    const [row] = await tx
      .select({ mode: storySetting.mode, inspect: storySetting.inspect })
      .from(storySetting)
      .where(eq(storySetting.storyId, storyId));
    return row?.inspect === true;
  }

  async findAttemptStory(attemptId: string): Promise<string | undefined> {
    const [row] = await this.db
      .select({ storyId: storyStep.storyId })
      .from(storyAttempt)
      .innerJoin(storyStep, eq(storyStep.id, storyAttempt.stepId))
      .where(eq(storyAttempt.id, attemptId));
    return row?.storyId;
  }

  async findPassageEdition(tx: Tx, storyId: string, passage: number) {
    const [row] = await tx
      .select({ edition: storyPassage.libraryEdition })
      .from(storyPassage)
      .where(
        and(
          eq(storyPassage.storyId, storyId),
          eq(storyPassage.number, passage),
        ),
      );
    return row;
  }

  /** Every step of the story, oldest first, with all that was recorded for it (SP-140). */
  async loadSteps(storyId: string) {
    const steps = await this.db
      .select()
      .from(storyStep)
      .where(eq(storyStep.storyId, storyId))
      .orderBy(asc(storyStep.base));
    const stepIds = steps.map((s) => s.id);
    const attempts = await this.db
      .select()
      .from(storyAttempt)
      .where(inArray(storyAttempt.stepId, stepIds))
      .orderBy(asc(storyAttempt.number));
    const attemptIds = attempts.map((a) => a.id);
    const calls = await this.listCalls(attemptIds);
    const tools = await this.db
      .select()
      .from(storyToolCall)
      .where(inArray(storyToolCall.attemptId, attemptIds))
      .orderBy(asc(storyToolCall.sequence));
    const revisions = await this.db
      .select()
      .from(storyWorkspaceRevision)
      .where(inArray(storyWorkspaceRevision.stepId, stepIds))
      .orderBy(
        asc(storyWorkspaceRevision.path),
        asc(storyWorkspaceRevision.revision),
      );
    const { passages, mode } = await this.loadPublications(storyId);
    return { steps, attempts, calls, tools, revisions, passages, mode };
  }

  async readTexts(
    storyId: string,
    ids: readonly string[],
  ): Promise<ReadonlyMap<string, TextRead>> {
    const read = await this.texts.readTexts(this.db, storyId, ids);
    return new Map(read.map((entry) => [entry.id, entry]));
  }

  /** The model calls of the attempts, through each attempt's operation. */
  private async listCalls(attemptIds: string[]) {
    return await this.db
      .select({
        attemptId: storyAttempt.id,
        inputTextId: modelCall.inputTextId,
        resultTextId: modelCall.resultTextId,
      })
      .from(modelCall)
      .innerJoin(
        storyAttempt,
        eq(storyAttempt.operationId, modelCall.operationId),
      )
      .where(inArray(storyAttempt.id, attemptIds))
      .orderBy(asc(modelCall.ordinal));
  }

  private async loadPublications(storyId: string) {
    const passages = await this.db
      .select({
        number: storyPassage.number,
        edition: storyPassage.libraryEdition,
      })
      .from(storyPassage)
      .where(eq(storyPassage.storyId, storyId));
    const [setting] = await this.db
      .select({ mode: storySetting.mode })
      .from(storySetting)
      .where(eq(storySetting.storyId, storyId));
    return { passages, mode: setting?.mode ?? 'live' };
  }
}
