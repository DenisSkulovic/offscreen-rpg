import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Db, Tx } from '@offscreen/db';
import { modelCall } from '@offscreen/model-execution/db';
import {
  storyAttempt,
  storyPassage,
  storyStep,
} from '../../db/tables/progression.table.js';
import { storySetup } from '../../db/tables/setup.table.js';
import { agentToolCall } from '@offscreen/agents/db';
import {
  storyInspectionAudit,
  storyWorkspaceRevision,
} from '../../db/tables/record.table.js';

/** What inspection reads of a story's records and writes of who looked (SP-141). */
export class InspectionRepository {
  constructor(private readonly db: Db) {}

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
      // The setups stand before the opening at base 0, in the order of their numbers.
      .orderBy(asc(storyStep.base), asc(storyStep.setupNumber));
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
      .from(agentToolCall)
      .where(inArray(agentToolCall.turnId, attemptIds))
      .orderBy(asc(agentToolCall.sequence));
    const revisions = await this.db
      .select()
      .from(storyWorkspaceRevision)
      .where(inArray(storyWorkspaceRevision.stepId, stepIds))
      .orderBy(
        asc(storyWorkspaceRevision.path),
        asc(storyWorkspaceRevision.revision),
      );
    const passages = await this.listPublications(storyId);
    const setups = await this.listSetups(storyId);
    return { steps, attempts, calls, tools, revisions, passages, setups };
  }

  /** The model calls of the attempts, through each attempt's operation. */
  private async listCalls(attemptIds: string[]) {
    return await this.db
      .select({
        attemptId: storyAttempt.id,
        inputTextId: modelCall.inputTextId,
        resultTextId: modelCall.resultTextId,
        inputs: modelCall.inputs,
      })
      .from(modelCall)
      .innerJoin(
        storyAttempt,
        eq(storyAttempt.operationId, modelCall.operationId),
      )
      .where(inArray(storyAttempt.id, attemptIds))
      .orderBy(asc(modelCall.ordinal));
  }

  private async listSetups(storyId: string) {
    return await this.db
      .select({
        number: storySetup.number,
        edition: storySetup.libraryEdition,
      })
      .from(storySetup)
      .where(eq(storySetup.storyId, storyId));
  }

  private async listPublications(storyId: string) {
    return await this.db
      .select({
        number: storyPassage.number,
        edition: storyPassage.libraryEdition,
      })
      .from(storyPassage)
      .where(eq(storyPassage.storyId, storyId));
  }
}
