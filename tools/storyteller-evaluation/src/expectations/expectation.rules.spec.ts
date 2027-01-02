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

test('EVL-17 a story is ended if its passage ends it', () => {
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
  ];

  expect(verdicts).toStrictEqual([true, false]);
});

test('EVL-51 the state before a step is the one after the step before it', () => {
  const added = makeState('On.', {
    library: [OVERVIEW, { path: 'Ilse.md', text: 'Ilse.' }],
  });

  const verdicts = [
    judge({ target: 'library', operator: 'unchanged' }, added, added),
    judge({ target: 'library', operator: 'noneAdded' }, added, added),
  ];

  expect(verdicts).toStrictEqual([true, true]);
});

test('EVL-19 a document that is not there neither contains nor omits a text', () => {
  const lost = (operator: 'contains' | 'omits'): Expectation => ({
    target: 'document',
    operator,
    path: 'Lost.md',
    value: ['rows'],
  });
  const state = makeState('On.');

  const verdicts = [
    judge(lost('contains'), state),
    judge(lost('omits'), state),
  ];

  expect(verdicts).toStrictEqual([false, false]);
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

interface Example {
  readonly holds: Expectation;
  /** The state that `holds` is true of, where it is not the one that `fails` is judged on. */
  readonly state?: StoryState;
  readonly fails: Expectation;
  readonly reason: string;
}

const LEFT = makeState('The bell rang.', {
  library: [OVERVIEW, { path: 'Ilse.md', text: 'Ilse came.' }],
});

/** Both sides of each target and operator: a new one without them is no valid code. */
const EXAMPLES: Record<PairOf<Expectation>, Example> = {
  'prompt equals': {
    holds: { target: 'prompt', operator: 'equals', value: 'BAH' },
    fails: { target: 'prompt', operator: 'equals', value: 'Bah' },
    reason: 'the Story Prompt is another text',
  },
  'passage equals': {
    holds: { target: 'passage', operator: 'equals', value: 'The bell rang.' },
    fails: { target: 'passage', operator: 'equals', value: 'The bell rang. ' },
    reason: 'step 1: the text is another one',
  },
  'passage contains': {
    holds: passage('contains', ['bell', 'rang']),
    fails: passage('contains', ['bell', 'river', 'boat']),
    reason: 'step 1: not found: "river", "boat"',
  },
  'passage omits': {
    holds: passage('omits', ['river', 'boat']),
    fails: passage('omits', ['river', 'bell']),
    reason: 'step 1: found: "bell"',
  },
  'options atLeast': {
    holds: { target: 'options', operator: 'atLeast', value: 2 },
    fails: { target: 'options', operator: 'atLeast', value: 3 },
    reason: 'step 1: number of options: 2',
  },
  'options atMost': {
    holds: { target: 'options', operator: 'atMost', value: 2 },
    fails: { target: 'options', operator: 'atMost', value: 1 },
    reason: 'step 1: number of options: 2',
  },
  'story is': {
    holds: { target: 'story', operator: 'is', value: 'open' },
    fails: { target: 'story', operator: 'is', value: 'ended' },
    reason: 'step 1: the story is open',
  },
  'library unchanged': {
    holds: { target: 'library', operator: 'unchanged' },
    state: makeState('On.'),
    fails: { target: 'library', operator: 'unchanged' },
    reason: 'step 1: added: Ilse.md',
  },
  'library noneAdded': {
    holds: { target: 'library', operator: 'noneAdded' },
    state: makeState('On.', { library: [{ ...OVERVIEW, text: 'Other.' }] }),
    fails: { target: 'library', operator: 'noneAdded' },
    reason: 'step 1: added: Ilse.md',
  },
  'document exists': {
    holds: { target: 'document', path: 'Overview.md', operator: 'exists' },
    fails: { target: 'document', path: 'Lost.md', operator: 'exists' },
    reason: 'step 1: Lost.md: no document is there',
  },
  'document absent': {
    holds: { target: 'document', path: 'Lost.md', operator: 'absent' },
    fails: { target: 'document', path: 'Ilse.md', operator: 'absent' },
    reason: 'step 1: Ilse.md: a document is there',
  },
  'document contains': {
    holds: {
      target: 'document',
      path: 'Ilse.md',
      operator: 'contains',
      value: ['came'],
    },
    fails: {
      target: 'document',
      path: 'Ilse.md',
      operator: 'contains',
      value: ['miller'],
    },
    reason: 'step 1: Ilse.md: not found: "miller"',
  },
  'document omits': {
    holds: {
      target: 'document',
      path: 'Ilse.md',
      operator: 'omits',
      value: ['miller'],
    },
    fails: {
      target: 'document',
      path: 'Ilse.md',
      operator: 'omits',
      value: ['came'],
    },
    reason: 'step 1: Ilse.md: found: "came"',
  },
  'documents someContains': {
    holds: {
      target: 'documents',
      operator: 'someContains',
      value: ['Ilse', 'came'],
    },
    fails: {
      target: 'documents',
      operator: 'someContains',
      value: ['Ilse', 'Maren'],
    },
    reason: 'step 1: no single document contains every listed text',
  },
  'documents noneContains': {
    holds: {
      target: 'documents',
      operator: 'noneContains',
      value: ['ferry', 'miller'],
    },
    fails: {
      target: 'documents',
      operator: 'noneContains',
      value: ['Ilse', 'rows'],
    },
    reason: 'step 1: Overview.md: found: "rows"; Ilse.md: found: "Ilse"',
  },
};

test.each(Object.entries(EXAMPLES))(
  'EVL-13 EVL-15 EVL-16 EVL-18 EVL-19 EVL-20 EVL-21 EVL-69 "%s" holds where it is true, and otherwise says why not',
  (_, { holds, state = LEFT, fails, reason }) => {
    const judged = [judge(holds, state), reasonOf(fails, LEFT)];

    expect(judged).toStrictEqual([true, reason]);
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
    EXAMPLES['prompt equals'].fails,
    EXAMPLES['story is'].fails,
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
