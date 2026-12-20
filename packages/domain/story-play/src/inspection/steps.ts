import { asc, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Executor } from '@offscreen/db';
import { modelCall } from '@offscreen/model-execution/db';
import { readOperation } from '@offscreen/usage/composition';
import {
  contentState,
  readTexts,
  type ContentState,
  type StoredText,
} from '../text.js';
import {
  storyAttempt,
  storyPassage,
  storySetting,
  storyStep,
} from '../db/tables/progression.js';
import {
  storyToolCall,
  storyWorkspaceRevision,
  TOOL_CALL_STATES,
} from '../db/tables/records.js';
import type { Microusd } from '../schemas/shapes.js';
import { captureSchema } from '../reads/stored.js';
import { type DiffLine, lineDiff } from './diff.js';

export type { ContentState };

/** Whether a section of an attempt was recorded; an attempt that has not run has nothing yet. */
export type Coverage = 'recorded' | 'not applicable';

export interface InspectionStep {
  readonly stepId: string;
  /** `scripted` amounts are synthetic (SP-146). */
  readonly mode: string;
  /** The configuration the step captured when it was created (SP-146). */
  readonly configuration: {
    readonly revision: number;
    readonly profile: { readonly id: string; readonly revision: number } | null;
    readonly settings: Readonly<Record<string, unknown>>;
  };
  /** The passage the step published, once it has. */
  readonly passage: number | null;
  readonly attempts: readonly {
    readonly attemptId: string;
    readonly state: string;
    /** Why a failed attempt failed (SP-144); null otherwise. */
    readonly failure: string | null;
    readonly coverage: {
      readonly calls: Coverage;
      readonly toolCalls: Coverage;
    };
    readonly calls: readonly {
      readonly input: string;
      readonly inputContent: ContentState;
      readonly output: string | null;
      readonly outputContent: ContentState | null;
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
    readonly content: ContentState;
    /** Against the previous revision of the path; null when the text is too long to compare (SP-140). */
    readonly diff: readonly DiffLine[] | null;
  }[];
}

const proposalPaths = z.object({
  publish: z.array(z.object({ path: z.string() })),
});

const shown = (text: StoredText | undefined): string =>
  text?.state === 'present' ? text.text : '';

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

/** SP-140: each attempt's expense is its operation's settled total, read through Usage (USG-35). */
async function withExpense(
  db: Executor,
  attempts: readonly (typeof storyAttempt.$inferSelect)[],
) {
  return Promise.all(
    attempts.map(async (attempt) => {
      const operation = await readOperation(db, {
        operationId: attempt.operationId,
      });
      if (operation === undefined) {
        throw new Error(`attempt ${attempt.id} has no Usage operation`);
      }
      return { attempt, expense: operation.settledMicrousd };
    }),
  );
}

/** The steps' attempts with their expense, and the model calls of those attempts (through the attempt's operation). */
async function loadAttemptRecords(db: Executor, stepIds: string[]) {
  const attemptRows = await db
    .select()
    .from(storyAttempt)
    .where(inArray(storyAttempt.stepId, stepIds))
    .orderBy(asc(storyAttempt.number));
  const attempts = await withExpense(db, attemptRows);
  const attemptIds = attemptRows.map((a) => a.id);
  const calls = await db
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
  return { attempts, calls };
}

async function loadRecords(db: Executor, storyId: string) {
  const steps = await db
    .select()
    .from(storyStep)
    .where(eq(storyStep.storyId, storyId))
    .orderBy(asc(storyStep.base));
  const stepIds = steps.map((s) => s.id);
  const { attempts, calls } = await loadAttemptRecords(db, stepIds);
  const attemptIds = attempts.map((a) => a.attempt.id);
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
  const [setting] = await db
    .select({ mode: storySetting.mode })
    .from(storySetting)
    .where(eq(storySetting.storyId, storyId));
  return {
    steps,
    attempts,
    calls,
    tools,
    revisions,
    passages,
    mode: setting?.mode ?? 'live',
  };
}

type Records = Awaited<ReturnType<typeof loadRecords>>;

const coverageOf = (state: string): Coverage =>
  state === 'admitted' ? 'not applicable' : 'recorded';

function workspaceOf(
  stepId: string,
  records: Records,
  texts: Map<string, StoredText>,
): InspectionStep['workspace'] {
  const previous = new Map<string, string>();
  return records.revisions
    .filter((r) => r.stepId === stepId)
    .map((r) => {
      const text = r.textId === null ? undefined : texts.get(r.textId);
      const body = r.textId === null ? '' : shown(text);
      const before = previous.get(r.path) ?? '';
      previous.set(r.path, body);
      return {
        path: r.path,
        revision: r.revision,
        text: body,
        content: r.textId === null ? 'present' : contentState(text),
        diff: lineDiff(before, body),
      };
    });
}

function configurationOf(
  step: Records['steps'][number],
): InspectionStep['configuration'] {
  const capture = captureSchema.safeParse(step.capture);
  return {
    revision: step.configurationRevision,
    profile: capture.success
      ? {
          id: capture.data.profile.profileId,
          revision: capture.data.profile.revision,
        }
      : null,
    settings: capture.success ? capture.data.effectiveSettings : {},
  };
}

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
        failure: attempt.failureReason,
        coverage: {
          calls: coverageOf(attempt.state),
          toolCalls: coverageOf(attempt.state),
        },
        calls: records.calls
          .filter((c) => c.attemptId === attempt.id)
          .map((c) => ({
            input: shown(texts.get(c.inputTextId)),
            inputContent: contentState(texts.get(c.inputTextId)),
            output:
              c.resultTextId === null ? null : shown(texts.get(c.resultTextId)),
            outputContent:
              c.resultTextId === null
                ? null
                : contentState(texts.get(c.resultTextId)),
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
    mode: records.mode,
    configuration: configurationOf(step),
    passage: step.publishedPassage,
    attempts: attemptsOf(step, records, texts),
    workspace: workspaceOf(step.id, records, texts),
  }));
}
