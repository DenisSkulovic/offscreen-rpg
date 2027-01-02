import { z } from 'zod';
import { TOOL_CALL_STATES } from '@offscreen/agents/db';
import { sentWithSchema } from '../../schemas/reads.schema.js';
import { captureSchema } from '../../story/stored.schema.js';
import { contentState, type TextRead } from '../../story/stored-text.rules.js';
import type { Coverage, InspectionStep, Records } from './inspection.types.js';
import { lineDiff } from './line-diff.rules.js';

type Texts = ReadonlyMap<string, TextRead>;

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

/** The Library edition of what the step published: its passage, or its setup (SP-375). */
function findPublishedEdition(
  step: Records['steps'][number],
  { passages, setups }: Records,
): number | undefined {
  if (step.kind === 'setup') {
    return setups.find((setup) => setup.number === step.setupNumber)?.edition;
  }
  const passage = passages.find((p) => p.number === step.publishedPassage);
  return passage?.edition ?? undefined;
}

function toAttempts(
  step: Records['steps'][number],
  records: Records,
  texts: Texts,
): InspectionStep['attempts'] {
  const edition = findPublishedEdition(step, records);
  return records.attempts
    .filter((attempt) => attempt.stepId === step.id)
    .map((attempt) => {
      const version = attempt.state === 'published' ? edition : undefined;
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
            sentWith: sentWithSchema.nullable().parse(c.inputs),
          })),
        toolCalls: records.tools
          .filter((t) => t.turnId === attempt.id)
          .map((t) => ({ name: t.tool, state: toolState(t.state) })),
        published:
          proposal.success && version !== undefined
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
    ...(records.prepared.has(step.id) && {
      prepared: records.prepared.get(step.id),
    }),
    stepId: step.id,
    mode: records.mode,
    configuration: toConfiguration(step),
    passage: step.publishedPassage,
    attempts: toAttempts(step, records, texts),
    workspace: toWorkspace(step.id, records, texts),
  }));
}
