import { z } from 'zod';
import { TOOL_CALL_STATES } from '../../db/tables/records.js';
import { captureSchema } from '../../story/stored.schema.js';
import type { InspectionRepository } from './inspection.repository.js';
import type {
  ContentState,
  Coverage,
  InspectionStep,
  TextRead,
} from './inspection.types.js';
import { lineDiff } from './line-diff.rules.js';

/** A story's records and each attempt's expense, which is its operation's settled total (USG-35). */
export type Records = Awaited<ReturnType<InspectionRepository['loadSteps']>> & {
  readonly expenses: ReadonlyMap<string, bigint | string | number>;
};

type Texts = ReadonlyMap<string, TextRead>;

/** A text the store does not report as present with its words, or as erased, is corrupt. */
function contentState(read: TextRead | undefined): ContentState {
  if (read?.state === 'present' && read.text !== undefined) {
    return 'present';
  }
  return read?.state === 'erased' ? 'erased' : 'corrupt';
}

/** The text ids the records name. */
export function listTextIds({ calls, revisions }: Records): string[] {
  return [
    ...calls.flatMap((c) =>
      c.resultTextId === null
        ? [c.inputTextId]
        : [c.inputTextId, c.resultTextId],
    ),
    ...revisions.flatMap((r) => (r.textId === null ? [] : [r.textId])),
  ];
}

const proposalPaths = z.object({
  publish: z.array(z.object({ path: z.string() })),
});

const shown = (text: TextRead | undefined): string =>
  text?.state === 'present' ? (text.text ?? '') : '';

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

const toCoverage = (state: string): Coverage =>
  state === 'admitted' ? 'not applicable' : 'recorded';

function toWorkspace(
  stepId: string,
  records: Records,
  texts: Texts,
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

function toConfiguration(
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
    ownStorytellerPrompt: capture.data?.ownStorytellerPrompt === true,
  };
}

function toAttempts(
  step: Records['steps'][number],
  records: Records,
  texts: Texts,
): InspectionStep['attempts'] {
  const edition = new Map(records.passages.map((p) => [p.number, p.edition]));
  return records.attempts
    .filter((attempt) => attempt.stepId === step.id)
    .map((attempt) => {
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
          calls: toCoverage(attempt.state),
          toolCalls: toCoverage(attempt.state),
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
        expense: String(records.expenses.get(attempt.id)),
      };
    });
}

/** Every step of the story, oldest first, with what its attempts did and what they spent (SP-140). */
export function toInspectionSteps(
  records: Records,
  texts: Texts,
): InspectionStep[] {
  return records.steps.map((step) => ({
    stepId: step.id,
    mode: records.mode,
    configuration: toConfiguration(step),
    passage: step.publishedPassage,
    attempts: toAttempts(step, records, texts),
    workspace: toWorkspace(step.id, records, texts),
  }));
}
