// SP-21 to SP-23: what a choice is, decided from the choice on record and the current passage. The
// reads and writes are in choose.
import type { storyChoice, storyPassage } from '../db/tables/progression.js';
import type { ChooseInput } from '../schemas/shapes.js';
import { refuse } from '../refusal.mapper.js';
import type { Refusal } from '../story-play.types.js';

/** The choice already made on the passage the command names. */
type Made = Pick<typeof storyChoice.$inferSelect, 'option' | 'stepId'>;
type Current = Pick<typeof storyPassage.$inferSelect, 'number' | 'options'>;

/** SP-22: the step an earlier identical choice opened, whatever has become of it and of the story. */
export const repeatedChoice = (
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
    return refuse('out_of_date');
  }
  const offered = Array.isArray(current.options) ? current.options.length : 0;
  if (option >= offered) {
    return refuse('not_offered');
  }
  return made === undefined ? undefined : refuse('already_chosen');
}
