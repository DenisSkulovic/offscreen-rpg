import type { InspectionSteps } from '@offscreen/story-play/schemas';

export const OWNER_TAG = `v1.player.${'a'.repeat(64)}`;
export const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
export const STORY = id(1);
export const OTHER_STORY = id(9);
export const OLDER = id(4);
export const LATEST = id(2);

export type Step = InspectionSteps[number];
export type Attempt = Step['attempts'][number];

export const attempt = (
  attemptId: string,
  state: string,
  input: string,
  more: Partial<Attempt> = {},
): Attempt => ({
  attemptId,
  state,
  failure: state === 'failed' ? 'model_failure' : null,
  coverage: { calls: 'recorded', toolCalls: 'recorded' },
  calls: [
    {
      input,
      inputContent: 'present',
      output: null,
      outputContent: null,
      sentWith: null,
    },
  ],
  toolCalls: [{ name: 'write_file', state: 'not_invoked' }],
  published: [{ path: 'notes/a.md', version: 3 }],
  expense: '1500',
  ...more,
});

/** One step with a failed older attempt and a published latest one, marked so it can be told apart. */
export const step = (marker: string, more: Partial<Step> = {}): Step => ({
  stepId: id(100),
  mode: 'live',
  configuration: {
    revision: 2,
    profile: { id: id(60), revision: 3 },
    ownStorytellerPrompt: false,
  },
  passage: 1,
  attempts: [
    attempt(OLDER, 'failed', `${marker}-older`),
    attempt(LATEST, 'published', `${marker}-latest`),
  ],
  workspace: [
    {
      path: 'draft.md',
      revision: 2,
      text: `${marker}-draft`,
      content: 'present',
      diff: [
        { kind: 'removed', line: 'old line' },
        { kind: 'added', line: `${marker}-draft` },
      ],
    },
  ],
  ...more,
});

export const steps = (marker: string, more: Partial<Step> = {}) => [
  step(marker, more),
];
