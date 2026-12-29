import type { StoryView } from '@offscreen/story-play/schemas';
import { describe, expect, it } from 'vitest';
import { passage, STORY, view } from '../test/fixtures/story';
import type { CommandRecord } from './command-record';
import { resolvedBy } from './command-resolution';

const chose: CommandRecord = {
  storyId: STORY,
  command: { kind: 'choose', passage: 2, option: 0, maximum: '1' },
};
const retried: CommandRecord = {
  storyId: STORY,
  command: { kind: 'retry', attemptId: 'a', maximum: '1' },
};
const anotherSetup: CommandRecord = {
  storyId: STORY,
  command: { kind: 'setup', stepId: 'step-1', revision: 1, maximum: '1' },
};
const beganFrom: CommandRecord = {
  storyId: STORY,
  command: { kind: 'begin', setup: 1, revision: 1, maximum: '1' },
};
const unbegun = (current: number, stepId?: string) =>
  view(null, {
    setup: {
      current,
      decisionOpen: false,
      commands: stepId
        ? { requestSetup: { stepId, revision: 1, maximum: '1' } }
        : {},
    },
  });
const writing = { state: 'writing', activity: 'drafting' } as const;
const failed = (attemptId: string) =>
  ({
    state: 'failed',
    reason: 'deadline',
    retry: { attemptId, maximum: '1' },
  }) as const;

const cases: [string, CommandRecord, StoryView, boolean][] = [
  ['no passage', chose, view(null, { continuation: writing }), false],
  [
    'an older passage',
    chose,
    view(passage(1, 'x'), { continuation: writing }),
    false,
  ],
  ['a later passage', chose, view(passage(3, 'x')), true],
  [
    'a continuation of that passage',
    chose,
    view(passage(2, 'x'), { continuation: writing }),
    true,
  ],
  [
    'another choice of that passage',
    chose,
    view({ ...passage(2, 'x'), chosen: 1 }),
    true,
  ],
  ['that passage untouched', chose, view(passage(2, 'x')), false],
  ['no step at all', retried, view(passage(1, 'x')), true],
  [
    'the step writing again',
    retried,
    view(null, { continuation: writing }),
    true,
  ],
  [
    'the same attempt failed',
    retried,
    view(null, { continuation: failed('a') }),
    false,
  ],
  [
    'a later attempt failed',
    retried,
    view(null, { continuation: failed('b') }),
    true,
  ],
  [
    'the named setup step still latest',
    anotherSetup,
    unbegun(1, 'step-1'),
    false,
  ],
  ['a later setup step', anotherSetup, unbegun(1, 'step-2'), true],
  ['no command to tell the step by', anotherSetup, unbegun(1), false],
  ['that the story began', anotherSetup, view(null), true],
  ['the named setup still current', beganFrom, unbegun(1, 'step-1'), false],
  ['a later setup', beganFrom, unbegun(2), true],
  ['that the story began', beganFrom, view(null), true],
];

describe('command resolution', () => {
  it.each(cases)(
    'SPW-58 SPW-95 a view showing %s resolves the command as such',
    (_name, record, shown, resolved) => {
      expect(resolvedBy({ kind: 'story', view: shown }, record)).toBe(resolved);
    },
  );

  it('SPW-58 nothing but a read of the browser proves a command resolved', () => {
    const shown = view(passage(3, 'x'));
    expect(
      resolvedBy({ kind: 'story', view: shown, rendered: true }, chose),
    ).toBe(false);
    expect(resolvedBy({ kind: 'refused' }, chose)).toBe(false);
    expect(resolvedBy(undefined, chose)).toBe(false);
  });
});
