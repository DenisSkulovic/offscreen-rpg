import type { ConfigurationCapture } from '@offscreen/stories';

export type StepCapture = Omit<
  ConfigurationCapture,
  'direction' | 'storytellerPrompt'
> & { readonly ownStorytellerPrompt: boolean };

/**
 * A step keeps its captured configuration without the Story Prompt and the storyteller prompt,
 * which Stories owns; it says only whether the story has its own (SP-222, SP-146).
 */
export function toStepCapture(capture: ConfigurationCapture): StepCapture {
  const { direction: _direction, storytellerPrompt, ...rest } = capture;
  return { ...rest, ownStorytellerPrompt: storytellerPrompt !== null };
}
