// What a start is refused with (SP-12, SP-16, SP-39).
import type { StoryCreationRefused } from '@offscreen/stories';
import type { StartInput } from '../schemas/shapes.schema.js';
import type { Mode, Refusal } from '../story/story-play.types.js';

/** Stories declined the creation before it wrote anything (SP-12, SP-39). */
export function declinedCreationRefusal(kind: string): Refusal {
  switch (kind) {
    case 'operation-conflict':
      return { refused: 'start_conflict' };
    case 'not-available':
    case 'copy-first':
      return { refused: 'not_found' };
    default:
      return { refused: 'invalid_request' };
  }
}

/** Stories gave the creation up halfway, because of what the start named (SP-12, SP-39, STY-5). */
export function abandonedCreationRefusal({
  outcome,
}: Pick<StoryCreationRefused, 'outcome'>): Refusal {
  if (outcome.kind === 'copy-first') {
    return { refused: 'profile_unavailable' };
  }
  if (outcome.kind === 'operation-conflict') {
    return { refused: 'start_conflict' };
  }
  return outcome.subject?.kind === 'profile'
    ? { refused: 'profile_unavailable' }
    : { refused: 'not_found' };
}

/** A repeated start conflicts when it asks for another mode or inspection than the story has (SP-16). */
export function repeatedStartRefusal(
  input: Pick<StartInput, 'mode' | 'inspect'>,
  setting: { readonly mode: Mode; readonly inspect: boolean } | undefined,
): Refusal | undefined {
  return setting?.mode === input.mode &&
    setting.inspect === (input.inspect === true)
    ? undefined
    : { refused: 'start_conflict' };
}
