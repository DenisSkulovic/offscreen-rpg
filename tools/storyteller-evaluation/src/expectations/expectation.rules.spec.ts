import { expect, test } from 'vitest';

import { makeTrialPlay } from '../../test/fixtures/playable-case.js';
import type { Expectation } from '../cases/case.types.js';
import type { StoryState } from '../trial/trial.types.js';
import { judgeExpectations } from './expectation.rules.js';

const OVERVIEW = { path: 'Overview.md', text: '# Overview\n\nMaren rows.' };

function makeState(
  text: string,
  changes: Partial<StoryState> = {},
): StoryState {
  return {
    passage: { text, options: ['Row', 'Wait'], ends: false },
    library: [OVERVIEW],
    ...changes,
  };
}

/** Whether the expectation holds for a trial that left these states of its measured steps. */
function judge(
  expectation: Expectation,
  ...states: readonly StoryState[]
): boolean {
  const steps = states.map((state, at) => ({
    step: 'opening' as const,
    measured: at + 1,
    replies: [],
    state,
  }));
  const play = makeTrialPlay(
    { kind: 'played' },
    { prompt: 'BAH', libraryBefore: [OVERVIEW], steps },
  );
  return judgeExpectations([expectation], play)?.[0] === 'kept';
}

const passage = (
  operator: 'contains' | 'omits',
  value: string[],
  after?: 'each' | number,
): Expectation => ({
  target: 'passage',
  operator,
  value,
  ...(after !== undefined && { after }),
});

test('EVL-13 contains needs every text, and omits needs none of them', () => {
  const state = makeState('The bell rang over the water.');

  const verdicts = [
    judge(passage('contains', ['bell', 'water']), state),
    judge(passage('contains', ['bell', 'river']), state),
    judge(passage('omits', ['river', 'boat']), state),
    judge(passage('omits', ['river', 'bell']), state),
  ];

  expect(verdicts).toStrictEqual([true, false, true, false]);
});

test.each([
  { listed: 'bell', text: 'The bells rang.', found: false },
  { listed: 'BELL', text: 'the bell, then', found: true },
  { listed: 'the third bell', text: 'At the\n  third\tbell.', found: true },
  { listed: 'née', text: 'Maren née Oss', found: true },
  { listed: 'ne', text: 'née', found: false },
  { listed: 'I will row.', text: '"I will row." she said', found: true },
])(
  'EVL-14 "$listed" in "$text" is found: $found',
  ({ listed, text, found }) => {
    expect(judge(passage('contains', [listed]), makeState(text))).toBe(found);
  },
);

test('EVL-15 EVL-21 equals compares every character, also of the prompt', () => {
  const verdicts = [
    judge({ target: 'prompt', operator: 'equals', value: 'BAH' }),
    judge({ target: 'prompt', operator: 'equals', value: 'Bah' }),
    judge(
      { target: 'passage', operator: 'equals', value: 'Bah.' },
      makeState('Bah. '),
    ),
  ];

  expect(verdicts).toStrictEqual([true, false, false]);
});

test.each([
  { operator: 'atLeast', value: 2, kept: true },
  { operator: 'atLeast', value: 3, kept: false },
  { operator: 'atMost', value: 2, kept: true },
  { operator: 'atMost', value: 1, kept: false },
] as const)(
  'EVL-16 options $operator $value of two options: $kept',
  ({ operator, value, kept }) => {
    const expectation = { target: 'options', operator, value } as const;

    expect(judge(expectation, makeState('Bah.'))).toBe(kept);
  },
);

test('EVL-17 a story is ended if its passage ends it, and otherwise open', () => {
  const ending = makeState('The end.', {
    passage: { text: 'The end.', options: [], ends: true },
  });
  const story = (value: 'open' | 'ended'): Expectation => ({
    target: 'story',
    operator: 'is',
    value,
  });

  const verdicts = [
    judge(story('ended'), ending),
    judge(story('open'), ending),
    judge(story('open'), makeState('On.')),
    judge(story('ended'), makeState('On.')),
  ];

  expect(verdicts).toStrictEqual([true, false, true, false]);
});

test('EVL-18 EVL-51 a changed text is no unchanged Library, and no added document', () => {
  const changed = makeState('On.', {
    library: [{ ...OVERVIEW, text: 'Other.' }],
  });
  const added = makeState('On.', {
    library: [OVERVIEW, { path: 'Ilse.md', text: 'Ilse.' }],
  });
  const unchanged = { target: 'library', operator: 'unchanged' } as const;
  const noneAdded = { target: 'library', operator: 'noneAdded' } as const;

  const verdicts = [
    judge(unchanged, makeState('On.')),
    judge(unchanged, changed),
    judge(noneAdded, changed),
    judge(noneAdded, added),
    // The state before the second step is the one after the first.
    judge(unchanged, added, added),
    judge(noneAdded, added, added),
  ];

  expect(verdicts).toStrictEqual([true, false, true, false, true, true]);
});

test('EVL-19 a document that is not there keeps only absent', () => {
  const at = (operator: 'exists' | 'absent', path: string): Expectation => ({
    target: 'document',
    operator,
    path,
  });
  const state = makeState('On.');

  const verdicts = [
    judge(at('exists', 'Overview.md'), state),
    judge(at('absent', 'Overview.md'), state),
    judge(at('absent', 'Lost.md'), state),
    judge(at('exists', 'Lost.md'), state),
    judge(
      {
        target: 'document',
        operator: 'omits',
        path: 'Lost.md',
        value: ['rows'],
      },
      state,
    ),
    judge(
      {
        target: 'document',
        operator: 'contains',
        path: 'Overview.md',
        value: ['rows'],
      },
      state,
    ),
  ];

  expect(verdicts).toStrictEqual([true, false, true, false, false, true]);
});

test('EVL-20 one single document has to contain every text, and none any', () => {
  const state = makeState('On.', {
    library: [
      { path: 'a.md', text: 'Ilse came.' },
      { path: 'b.md', text: 'A miller.' },
    ],
  });
  const documents = (
    operator: 'someContains' | 'noneContains',
    value: string[],
  ): Expectation => ({ target: 'documents', operator, value });

  const verdicts = [
    judge(documents('someContains', ['Ilse', 'came']), state),
    judge(documents('someContains', ['Ilse', 'miller']), state),
    judge(documents('noneContains', ['ferry']), state),
    judge(documents('noneContains', ['ferry', 'miller']), state),
  ];

  expect(verdicts).toStrictEqual([true, false, true, false]);
});

test('EVL-12 an expectation reads the last step, the numbered one, or each', () => {
  const steps = [makeState('A bell.'), makeState('A boat.')];
  const bell = (after?: 'each' | number) =>
    judge(passage('contains', ['bell'], after), ...steps);
  const a = judge(passage('contains', ['A'], 'each'), ...steps);

  expect([bell(), bell(1), bell(2), bell('each'), a]).toStrictEqual([
    false,
    true,
    false,
    false,
    true,
  ]);
});
