import type { CaseReply, PlayableCase } from '../../src/cases/case.types.js';

export const SUBMIT: CaseReply = { calls: [{ name: 'submit', input: {} }] };

/** A whole case of a setup, an opening and a choice, each of one reply. */
export function makePlayableCase({
  content = {},
  ...changes
}: Partial<Omit<PlayableCase, 'content'>> & {
  readonly content?: Partial<PlayableCase['content']>;
} = {}): PlayableCase {
  return {
    name: 'bell',
    content: {
      origin: 'SP-428',
      why: 'The bell rings',
      set: 'regression',
      heldOut: false,
      profile: 'novelist',
      prompt: 'A bell.',
      atHand: [],
      history: [],
      steps: ['setup', 'opening', { choose: 1 }],
      expect: [{ target: 'library', operator: 'unchanged' }],
      ...content,
    },
    answer: [[SUBMIT], [SUBMIT], [SUBMIT]],
    documents: [],
    ...changes,
  };
}
