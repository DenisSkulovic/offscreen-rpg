import { expect, test } from 'vitest';

import { makeTrialPlay } from '../../test/fixtures/playable-case.js';
import type { CaseReply, Expectation } from '../cases/case.types.js';
import type { StoryState, TrialPlay } from '../trial/trial.types.js';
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

/** A trial that was played and left these states of its measured steps. */
function playOf(
  states: readonly StoryState[],
  replies: readonly CaseReply[] = [],
): TrialPlay {
  const steps = states.map((state, at) => ({
    step: 'opening' as const,
    measured: at + 1,
    replies,
    state,
  }));
  return makeTrialPlay(
    { kind: 'played' },
    { prompt: 'BAH', libraryBefore: [OVERVIEW], steps },
  );
}

/** Whether the expectation holds for a trial that left these states. */
function judge(
  expectation: Expectation,
  ...states: readonly StoryState[]
): boolean {
  return (
    judgeExpectations([expectation], playOf(states))?.[0]?.verdict === 'kept'
  );
}

/** Why the expectation is missed by a trial that left these states. */
function reasonOf(
  expectation: Expectation,
  ...states: readonly StoryState[]
): string | undefined {
  const verdict = judgeExpectations([expectation], playOf(states))?.[0];
  return verdict?.verdict === 'missed' ? verdict.reason : undefined;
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

type PairOf<Each> = Each extends {
  readonly target: infer Target extends string;
  readonly operator: infer Operator extends string;
}
  ? `${Target} ${Operator}`
  : never;

interface Failing {
  readonly expectation: Expectation;
  readonly reason: string;
}

const LEFT = makeState('The bell rang.', {
  library: [OVERVIEW, { path: 'Ilse.md', text: 'Ilse came.' }],
});

/** One failing example of each target and operator: a new one without it is no valid code. */
const FAILING: Record<PairOf<Expectation>, Failing> = {
  'prompt equals': {
    expectation: { target: 'prompt', operator: 'equals', value: 'Bah' },
    reason: 'the Story Prompt is another text',
  },
  'passage equals': {
    expectation: { target: 'passage', operator: 'equals', value: 'Bah.' },
    reason: 'step 1: the text is another one',
  },
  'passage contains': {
    expectation: passage('contains', ['bell', 'river', 'boat']),
    reason: 'step 1: not found: "river", "boat"',
  },
  'passage omits': {
    expectation: passage('omits', ['river', 'bell']),
    reason: 'step 1: found: "bell"',
  },
  'options atLeast': {
    expectation: { target: 'options', operator: 'atLeast', value: 3 },
    reason: 'step 1: number of options: 2',
  },
  'options atMost': {
    expectation: { target: 'options', operator: 'atMost', value: 1 },
    reason: 'step 1: number of options: 2',
  },
  'story is': {
    expectation: { target: 'story', operator: 'is', value: 'ended' },
    reason: 'step 1: the story is open',
  },
  'library unchanged': {
    expectation: { target: 'library', operator: 'unchanged' },
    reason: 'step 1: added: Ilse.md',
  },
  'library noneAdded': {
    expectation: { target: 'library', operator: 'noneAdded' },
    reason: 'step 1: added: Ilse.md',
  },
  'document exists': {
    expectation: { target: 'document', path: 'Lost.md', operator: 'exists' },
    reason: 'step 1: Lost.md: no document is there',
  },
  'document absent': {
    expectation: { target: 'document', path: 'Ilse.md', operator: 'absent' },
    reason: 'step 1: Ilse.md: a document is there',
  },
  'document contains': {
    expectation: {
      target: 'document',
      path: 'Ilse.md',
      operator: 'contains',
      value: ['miller'],
    },
    reason: 'step 1: Ilse.md: not found: "miller"',
  },
  'document omits': {
    expectation: {
      target: 'document',
      path: 'Ilse.md',
      operator: 'omits',
      value: ['came'],
    },
    reason: 'step 1: Ilse.md: found: "came"',
  },
  'documents someContains': {
    expectation: {
      target: 'documents',
      operator: 'someContains',
      value: ['Ilse', 'Maren'],
    },
    reason: 'step 1: no single document contains every listed text',
  },
  'documents noneContains': {
    expectation: {
      target: 'documents',
      operator: 'noneContains',
      value: ['Ilse', 'rows'],
    },
    reason: 'step 1: Overview.md: found: "rows"; Ilse.md: found: "Ilse"',
  },
};

test.each(Object.entries(FAILING))(
  'EVL-69 a missed "%s" says what the trial left against it',
  (_, { expectation, reason }) => {
    expect(reasonOf(expectation, LEFT)).toBe(reason);
  },
);

test('EVL-69 the reason of an unchanged Library names what was added, removed and changed', () => {
  const state = makeState('On.', {
    library: [{ path: 'Ilse.md', text: 'Ilse.' }],
  });
  const changed = makeState('On.', {
    library: [{ ...OVERVIEW, text: 'Other.' }],
  });
  const unchanged = { target: 'library', operator: 'unchanged' } as const;

  expect([
    reasonOf(unchanged, state),
    reasonOf(unchanged, changed),
  ]).toStrictEqual([
    'step 1: added: Ilse.md; removed: Overview.md',
    'step 1: changed: Overview.md',
  ]);
});

test('EVL-69 with each, the reason names the first step at which the expectation does not hold', () => {
  const states = ['A bell.', 'A boat.', 'A bird.'].map((text) =>
    makeState(text),
  );

  const reason = reasonOf(passage('contains', ['bell'], 'each'), ...states);

  expect(reason).toBe('step 2: not found: "bell"');
});

test('EVL-70 a failed trial misses every expectation for the step that failed', () => {
  const play = makeTrialPlay({ kind: 'failed', step: 2, reason: 'work_limit' });
  const expectations = [
    FAILING['prompt equals'].expectation,
    FAILING['story is'].expectation,
  ];

  const verdicts = judgeExpectations(expectations, play);

  const missed = {
    verdict: 'missed',
    reason: 'the turn of step 2 failed: work_limit',
  };
  expect(verdicts).toStrictEqual([missed, missed]);
});

test('EVL-72 what a reply says that it did is not read', () => {
  const claim: CaseReply = {
    calls: [
      {
        name: 'submit',
        input: {
          passage: { text: 'The bell rang, and I recorded the miller.' },
          publish: [{ file: 'Miller.md', path: 'Miller.md' }],
          ends: true,
        },
      },
    ],
  };
  const expectations: Expectation[] = [
    passage('contains', ['miller']),
    { target: 'story', operator: 'is', value: 'ended' },
    { target: 'document', path: 'Miller.md', operator: 'exists' },
    { target: 'documents', operator: 'someContains', value: ['miller'] },
  ];

  const verdicts = judgeExpectations(expectations, playOf([LEFT], [claim]));

  expect(verdicts?.map(({ verdict }) => verdict)).toStrictEqual([
    'missed',
    'missed',
    'missed',
    'missed',
  ]);
});
