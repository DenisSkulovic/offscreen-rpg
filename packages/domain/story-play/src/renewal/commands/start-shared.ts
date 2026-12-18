import { lockStoryRoot } from '@offscreen/stories';
import type { StartInput } from '../schemas/shapes.js';
import { mayPlay, openingStep, storySetting } from './story.js';
import {
  refuse,
  type Actor,
  type Refusal,
  type Result,
  type Tx,
} from './shared.js';

export interface Started {
  readonly storyId: string;
  readonly stepId: string | null;
  readonly replayed: boolean;
}

export type Prepared = Extract<StartInput['source'], { kind: 'prepared' }>;
export type Prompt = Extract<StartInput['source'], { kind: 'prompt' }>;

/** Stories' value outcomes of a creation, as this command's refusals (SP-12, SP-39). */
export function valueRefusal(kind: string, prepared: boolean): Refusal {
  switch (kind) {
    case 'invalid-settings':
      return prepared
        ? refuse('customization_not_offered')
        : refuse('invalid_input');
    case 'operation-conflict':
      return refuse('start_conflict');
    case 'not-available':
    case 'copy-first':
      return refuse('not_found');
    default:
      return refuse('invalid_input');
  }
}

/** The result of a repeated start: the stored story and step, or a conflict (SP-16, SP-99). */
export async function replayOf(
  tx: Tx,
  input: StartInput,
  actor: Actor,
  storyId: string,
): Promise<Result<Started>> {
  await lockStoryRoot(tx, storyId);
  if (!(await mayPlay(tx, actor, storyId))) {
    return refuse('not_found');
  }
  const setting = await storySetting(tx, storyId);
  if (
    setting?.mode !== input.mode ||
    setting.inspect !== (input.inspect === true)
  ) {
    return refuse('start_conflict');
  }
  const step = await openingStep(tx, storyId);
  return { storyId, stepId: step?.id ?? null, replayed: true };
}
