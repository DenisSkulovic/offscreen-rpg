import { asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Executor } from '@offscreen/db';
import { usageOperation } from '@offscreen/usage/db';
import { readTexts, type StoredText } from '../content/read.js';
import {
  storyAttempt,
  storyPassage,
  storyStep,
} from '../db/tables/progression.js';
import {
  storyModelCall,
  storyToolCall,
  storyWorkspaceRevision,
  TOOL_CALL_STATES,
} from '../db/tables/records.js';
import type { Microusd } from '../schemas/shapes.js';

export interface InspectionStep {
  readonly stepId: string;
  readonly attempts: readonly {
    readonly attemptId: string;
    readonly state: string;
    readonly calls: readonly {
      readonly input: string;
      readonly output: string | null;
    }[];
    readonly toolCalls: readonly {
      readonly name: string;
      readonly state: 'applied' | 'not_invoked' | 'unknown';
    }[];
    /** What the attempt's proposal published, once it has. */
    readonly published: readonly {
      readonly path: string;
      readonly version: number;
    }[];
    readonly expense: Microusd;
  }[];
  readonly workspace: readonly {
    readonly path: string;
    readonly revision: number;
    readonly text: string;
  }[];
}

const proposalPaths = z.object({
  publish: z.array(z.object({ path: z.string() })),
});

function shown(text: StoredText | undefined): string {
  if (text?.state === 'present') {
    return text.text;
  }
  return text?.state === 'erased' ? '[erased]' : '[unreadable]';
}

const toolState = (
  state: string,
): InspectionStep['attempts'][number]['toolCalls'][number]['state'] => {
  for (const known of TOOL_CALL_STATES) {
    if (known === state) {
      return known;
    }
  }
  throw new Error(`unknown tool call state ${state}`);
};

async function loadRecords(db: Executor, storyId: string) {
  const steps = await db
    .select()
    .from(storyStep)
    .where(eq(storyStep.storyId, storyId))
    .orderBy(asc(storyStep.base));
  const stepIds = steps.map((s) => s.id);
  const attempts = await db
    .select({
      attempt: storyAttempt,
      expense: usageOperation.settledMicrousd,
    })
    .from(storyAttempt)
    .innerJoin(usageOperation, eq(usageOperation.id, storyAttempt.operationId))
    .where(inArray(storyAttempt.stepId, stepIds))
    .orderBy(asc(storyAttempt.number));
  const attemptIds = attempts.map((a) => a.attempt.id);
  const calls = await db
    .select()
    .from(storyModelCall)
    .where(inArray(storyModelCall.attemptId, attemptIds))
    .orderBy(asc(storyModelCall.ordinal));
  const tools = await db
    .select()
    .from(storyToolCall)
    .where(inArray(storyToolCall.attemptId, attemptIds))
    .orderBy(asc(storyToolCall.createdAt), asc(storyToolCall.effectKey));
  const revisions = await db
    .select()
    .from(storyWorkspaceRevision)
    .where(inArray(storyWorkspaceRevision.stepId, stepIds))
    .orderBy(
      asc(storyWorkspaceRevision.path),
      asc(storyWorkspaceRevision.revision),
    );
  const passages = await db
    .select({
      number: storyPassage.number,
      edition: storyPassage.libraryEdition,
    })
    .from(storyPassage)
    .where(eq(storyPassage.storyId, storyId));
  return { steps, attempts, calls, tools, revisions, passages };
}

type Records = Awaited<ReturnType<typeof loadRecords>>;

function attemptsOf(
  step: Records['steps'][number],
  records: Records,
  texts: Map<string, StoredText>,
): InspectionStep['attempts'] {
  const edition = new Map(records.passages.map((p) => [p.number, p.edition]));
  return records.attempts
    .filter((a) => a.attempt.stepId === step.id)
    .map(({ attempt, expense }) => {
      const version =
        attempt.state === 'published' && step.publishedPassage !== null
          ? edition.get(step.publishedPassage)
          : undefined;
      const proposal = proposalPaths.safeParse(attempt.proposal);
      return {
        attemptId: attempt.id,
        state: attempt.state,
        calls: records.calls
          .filter((c) => c.attemptId === attempt.id)
          .map((c) => ({
            input: shown(texts.get(c.inputTextId)),
            output:
              c.resultTextId === null ? null : shown(texts.get(c.resultTextId)),
          })),
        toolCalls: records.tools
          .filter((t) => t.attemptId === attempt.id)
          .map((t) => ({ name: t.tool, state: toolState(t.state) })),
        published:
          proposal.success && version !== undefined && version !== null
            ? proposal.data.publish.map((p) => ({ path: p.path, version }))
            : [],
        expense: String(expense),
      };
    });
}

/** Every step of the story, oldest first, with what its attempts did and what they spent (SP-140). */
export async function readSteps(
  db: Executor,
  storyId: string,
): Promise<InspectionStep[]> {
  const records = await loadRecords(db, storyId);
  const textIds = [
    ...records.calls.flatMap((c) =>
      c.resultTextId === null
        ? [c.inputTextId]
        : [c.inputTextId, c.resultTextId],
    ),
    ...records.revisions.flatMap((r) => (r.textId === null ? [] : [r.textId])),
  ];
  const texts = await readTexts(db, storyId, textIds);
  return records.steps.map((step) => ({
    stepId: step.id,
    attempts: attemptsOf(step, records, texts),
    workspace: records.revisions
      .filter((r) => r.stepId === step.id)
      .map((r) => ({
        path: r.path,
        revision: r.revision,
        text: r.textId === null ? '' : shown(texts.get(r.textId)),
      })),
  }));
}
