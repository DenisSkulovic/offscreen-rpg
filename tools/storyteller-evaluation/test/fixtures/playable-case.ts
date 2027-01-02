import type { CaseReply, PlayableCase } from '../../src/cases/case.types.js';
import type { TrialEnd, TrialPlay } from '../../src/trial/trial.types.js';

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
    recordings: [],
    ...changes,
  };
}

/** A trial that ended like this and left one passage after its only measured step. */
export function makeTrialPlay(
  end: TrialEnd,
  changes: Partial<TrialPlay> = {},
): TrialPlay {
  return {
    end,
    attempts: ['attempt-1'],
    requests: ['a'.repeat(64)],
    answers: [],
    prompt: 'A bell.',
    libraryBefore: [],
    steps: [
      {
        step: 'setup',
        measured: 1,
        replies: [SUBMIT],
        state: { library: [] },
      },
    ],
    facts: {
      model: 'not recorded',
      calls: 1,
      tokens: { input: 4, output: 3 },
      costMicrousd: '1',
    },
    ...changes,
  };
}

/** A recorded answer to the request of this digest, with a body that no step would take. */
export function makeAnswer(requestSha256 = 'a'.repeat(64)) {
  return {
    format: 1,
    requestSha256,
    supplier: 'scripted',
    body: 'data: [DONE]\n\n',
  } as const;
}
