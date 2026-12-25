import type { ConfigurationCapture } from '@offscreen/stories';

export type StepCapture = Omit<
  ConfigurationCapture,
  'direction' | 'storytellerPrompt' | 'profile'
> & {
  readonly profile: Omit<ConfigurationCapture['profile'], 'body'>;
  readonly ownStorytellerPrompt: boolean;
};

/**
 * A step keeps its captured configuration without the Story Prompt, the storyteller prompt and the
 * profile's instructions, which are read from Stories; it says only whether the story has its own (SP-222, SP-146).
 */
export function toStepCapture(capture: ConfigurationCapture): StepCapture {
  const {
    direction: _direction,
    storytellerPrompt,
    profile: { body: _body, ...profile },
    ...rest
  } = capture;
  return {
    ...rest,
    profile,
    ownStorytellerPrompt: storytellerPrompt !== null,
  };
}
