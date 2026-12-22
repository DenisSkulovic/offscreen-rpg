// SP-12, SP-16, SP-39, SP-142: what a start is refused with, decided from Stories' answer, the
// story's setting and the deployment. The reads and writes are in start-prompt and start-shared.
import type { StoryCreationRefused } from '@offscreen/stories';
import type { StartInput } from '../schemas/shapes.js';
import {
  refuse,
  type Mode,
  type Refusal,
  type StoryPlayConfig,
} from './shared.js';

/** Stories' value outcomes of a creation, as this command's refusals (SP-12, SP-39). */
export function valueRefusal(kind: string): Refusal {
  switch (kind) {
    case 'operation-conflict':
      return refuse('start_conflict');
    case 'not-available':
    case 'copy-first':
      return refuse('not_found');
    default:
      return refuse('invalid_input');
  }
}

/** What a thrown creation refusal of Stories means to the caller (SP-12, SP-39, STY-5). */
export function creationRefusal({
  outcome,
}: Pick<StoryCreationRefused, 'outcome'>): Refusal {
  if (outcome.kind === 'copy-first') {
    return refuse('profile_unavailable');
  }
  if (outcome.kind === 'operation-conflict') {
    return refuse('start_conflict');
  }
  return outcome.subject?.kind === 'profile'
    ? refuse('profile_unavailable')
    : refuse('not_found');
}

/** SP-16: a repeated start conflicts when it asks for another mode or inspection than the story has. */
export function repeatedStartRefusal(
  input: Pick<StartInput, 'mode' | 'inspect'>,
  setting: { readonly mode: Mode; readonly inspect: boolean } | undefined,
): Refusal | undefined {
  return setting?.mode === input.mode &&
    setting.inspect === (input.inspect === true)
    ? undefined
    : refuse('start_conflict');
}

/** SP-142: a story may be opened for inspection only in development. */
export const inspectionRefusal = (
  input: Pick<StartInput, 'inspect'>,
  deployment: StoryPlayConfig['deployment'],
): Refusal | undefined =>
  input.inspect === true && deployment !== 'development'
    ? refuse('inspection_unavailable')
    : undefined;
