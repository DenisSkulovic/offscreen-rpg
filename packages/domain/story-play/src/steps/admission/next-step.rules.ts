// What a choice and a retry are, decided from what is on record (SP-21 to SP-23, SP-40, SP-41).
import type {
  storyAttempt,
  storyChoice,
  storyPassage,
  storyStep,
} from '../../db/tables/progression.table.js';
import type { ChooseInput } from '../../schemas/shapes.schema.js';
import { stepKindSchema } from '../../story/stored.schema.js';
import type { Refusal, StepKind } from '../../story/story-play.types.js';

/** The choice already made on the passage the command names. */
type Made = Pick<typeof storyChoice.$inferSelect, 'option' | 'stepId'>;
type Current = Pick<typeof storyPassage.$inferSelect, 'number' | 'options'>;

interface Named {
  readonly attempt: Pick<typeof storyAttempt.$inferSelect, 'state' | 'number'>;
  readonly step: Pick<typeof storyStep.$inferSelect, 'kind'>;
  /** The attempt that follows the named one in its step, once one was admitted. */
  readonly next: { readonly id: string } | undefined;
}

type RetryDecision =
  /** SP-41: this retry was made before; its attempt is the answer, whatever became of it. */
  | { readonly kind: 'repeated'; readonly attemptId: string }
  | { readonly kind: 'refused'; readonly refusal: Refusal }
  | {
      readonly kind: 'admit';
      readonly number: number;
      readonly step: StepKind;
    };

/** SP-22: the step an earlier identical choice opened, whatever has become of it and of the story. */
export const findRepeatedStep = (
  { option }: Pick<ChooseInput, 'option'>,
  made: Made | undefined,
): string | undefined => (made?.option === option ? made.stepId : undefined);

/** SP-23: why a new choice is refused: out of date, then not offered, then already chosen. */
export function choiceRefusal(
  { passage, option }: Pick<ChooseInput, 'passage' | 'option'>,
  current: Current | undefined,
  made: Made | undefined,
): Refusal | undefined {
  if (current?.number !== passage) {
    return { refused: 'out_of_date' };
  }
  const offered = Array.isArray(current.options) ? current.options.length : 0;
  if (option >= offered) {
    return { refused: 'not_offered' };
  }
  return made === undefined ? undefined : { refused: 'already_chosen' };
}

export function decideRetry({ attempt, step, next }: Named): RetryDecision {
  if (next !== undefined) {
    return { kind: 'repeated', attemptId: next.id };
  }
  if (attempt.state !== 'failed' && attempt.state !== 'fenced') {
    return { kind: 'refused', refusal: { refused: 'not_retryable' } };
  }
  return {
    kind: 'admit',
    number: attempt.number + 1,
    step: stepKindSchema.parse(step.kind),
  };
}

/** What a retry of a setup step is judged against. */
interface SetupRetry {
  readonly number: number | null;
  /** The highest setup number of the story. */
  readonly latest: number;
  readonly begun: boolean;
  /** The Story Prompt of the step's revision, and the current one. */
  readonly written: string;
  readonly current: string;
}

/** SP-370: why a new retry of a setup step is refused: it could replace what came later. */
export const setupRetryRefusal = ({
  number,
  latest,
  begun,
  written,
  current,
}: SetupRetry): Refusal | undefined =>
  number !== latest || begun || written !== current
    ? { refused: 'out_of_date' }
    : undefined;
