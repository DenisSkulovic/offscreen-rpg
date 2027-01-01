import { expect, test } from 'vitest';
import type { z } from 'zod';

import { answerSchema, evaluationCaseSchema } from './case.schema.js';

function makeCase(changes: object = {}) {
  return {
    origin: 'SP-428',
    why: 'The lamp goes out',
    set: 'regression',
    heldOut: false,
    profile: 'novelist',
    prompt: 'A lamp.',
    steps: ['setup', 'opening'],
    expect: [{ target: 'story', operator: 'is', value: 'open' }],
    ...changes,
  };
}

function makeExpecting(expectation: object) {
  return makeCase({ expect: [expectation] });
}

/** Where the schema refuses a value, or nothing when it takes it. */
function refusedAt(
  value: unknown,
  schema: z.ZodType = evaluationCaseSchema,
): string[] {
  const { error } = schema.safeParse(value);
  return (error?.issues ?? []).map(({ path }) => path.join('.'));
}

test('EVL-40 a case with the required fields alone is taken', () => {
  expect(refusedAt(makeCase())).toStrictEqual([]);
});

test('EVL-40 a case with every field is taken', () => {
  const replies = [{ calls: [{ name: 'submit', input: { publish: [] } }] }];

  const whole = makeCase({
    set: 'progress',
    heldOut: true,
    atHand: ['Overview.md'],
    history: [{ step: 'opening', replies }],
    steps: [{ choose: 0 }],
  });

  expect(refusedAt(whole)).toStrictEqual([]);
});

test.each([
  { field: 'why', value: undefined },
  { field: 'why', value: ' \n' },
  { field: 'set', value: 'later' },
  { field: 'heldOut', value: 'no' },
  { field: 'profile', value: '' },
  { field: 'prompt', value: '' },
  { field: 'atHand', value: 'Overview.md' },
  { field: 'history', value: 'opening' },
  { field: 'steps', value: [] },
])('EVL-40 $field is refused as $value', ({ field, value }) => {
  expect(refusedAt(makeCase({ [field]: value }))).toStrictEqual([field]);
});

test.each([
  { place: 'case', value: makeCase({ atHands: [] }), at: '' },
  {
    place: 'step',
    value: makeCase({ steps: ['setup', { choose: 0, option: 1 }] }),
    at: 'steps.1',
  },
  {
    place: 'history entry',
    value: makeCase({
      history: [
        {
          step: 'opening',
          replies: [{ calls: [{ name: 'submit', input: {} }] }],
          note: 'Later',
        },
      ],
    }),
    at: 'history.0',
  },
  {
    place: 'expectation',
    value: makeExpecting({
      target: 'prompt',
      operator: 'equals',
      value: 'A lamp.',
      vlaue: 'A lamp.',
    }),
    at: 'expect.0',
  },
])('EVL-40 an unknown field of a $place is refused', ({ value, at }) => {
  expect(refusedAt(value)).toStrictEqual([at]);
});

test('EVL-40 an option to choose is counted from 0', () => {
  expect(refusedAt(makeCase({ steps: [{ choose: -1 }] }))).toStrictEqual([
    'steps.0.choose',
  ]);
});

test.each([
  { wrong: 'a step without a reply', value: [[]], at: '0' },
  {
    wrong: 'a reply without a call',
    value: [[{ calls: [] }]],
    at: '0.0.calls',
  },
  {
    wrong: 'a call without an input',
    value: [[{ calls: [{ name: 'submit' }] }]],
    at: '0.0.calls.0.input',
  },
  {
    wrong: 'a reply with an unknown field',
    value: [[{ calls: [{ name: 'submit', input: {} }], text: 'Bah' }]],
    at: '0.0',
  },
])('EVL-40 $wrong is refused in the answers', ({ value, at }) => {
  expect(refusedAt(value, answerSchema)).toStrictEqual([at]);
});

test('EVL-2 a case that expects nothing is refused', () => {
  expect(refusedAt(makeCase({ expect: [] }))).toStrictEqual(['expect']);
  expect(refusedAt(makeCase({ expect: undefined }))).toStrictEqual(['expect']);
});

test('EVL-3 a case without an origin is refused', () => {
  expect(refusedAt(makeCase({ origin: undefined }))).toStrictEqual(['origin']);
  expect(refusedAt(makeCase({ origin: '' }))).toStrictEqual(['origin']);
});

test.each([
  { target: 'prompt', operator: 'equals', value: 'BAH' },
  { target: 'passage', operator: 'equals', value: 'Bah.' },
  { target: 'passage', operator: 'contains', value: ['bell'] },
  { target: 'passage', operator: 'omits', value: ['bell'] },
  { target: 'options', operator: 'atLeast', value: 0 },
  { target: 'options', operator: 'atMost', value: 5 },
  { target: 'story', operator: 'is', value: 'open' },
  { target: 'story', operator: 'is', value: 'ended' },
  { target: 'library', operator: 'unchanged' },
  { target: 'library', operator: 'noneAdded' },
  { target: 'document', path: 'Overview.md', operator: 'exists' },
  { target: 'document', path: 'Overview.md', operator: 'absent' },
  {
    target: 'document',
    path: 'Overview.md',
    operator: 'contains',
    value: ['Oss'],
  },
  {
    target: 'document',
    path: 'Overview.md',
    operator: 'omits',
    value: ['Oss'],
  },
  { target: 'documents', operator: 'someContains', value: ['Ilse'] },
  { target: 'documents', operator: 'noneContains', value: ['Ilse'] },
])('EVL-4 $target $operator is an expectation', (expectation) => {
  expect(refusedAt(makeExpecting(expectation))).toStrictEqual([]);
});

test.each([
  { target: 'title', operator: 'equals', value: 'BAH', at: 'target' },
  { target: 'prompt', operator: 'contains', value: 'BAH', at: 'operator' },
  { target: 'passage', operator: 'atLeast', value: 1, at: 'operator' },
  { target: 'passage', operator: 'equals', value: ['Bah.'], at: 'value' },
  { target: 'passage', operator: 'contains', value: 'bell', at: 'value' },
  { target: 'passage', operator: 'omits', value: [], at: 'value' },
  { target: 'options', operator: 'contains', value: 1, at: 'operator' },
  { target: 'options', operator: 'atLeast', value: 1.5, at: 'value' },
  { target: 'options', operator: 'atMost', value: -1, at: 'value' },
  { target: 'story', operator: 'equals', value: 'open', at: 'operator' },
  { target: 'story', operator: 'is', value: 'over', at: 'value' },
  { target: 'library', operator: 'exists', at: 'operator' },
  { target: 'document', operator: 'exists', at: 'path' },
  {
    target: 'document',
    path: 'Overview.md',
    operator: 'someContains',
    value: ['Oss'],
    at: 'operator',
  },
  { target: 'documents', operator: 'contains', value: ['Oss'], at: 'operator' },
])('EVL-4 $target $operator $value is refused', ({ at, ...expectation }) => {
  expect(refusedAt(makeExpecting(expectation))).toStrictEqual([
    `expect.0.${at}`,
  ]);
});

test('EVL-4 a value is refused where the pair takes none', () => {
  const expectation = { target: 'library', operator: 'unchanged', value: [] };

  expect(refusedAt(makeExpecting(expectation))).toStrictEqual(['expect.0']);
});

test.each([{ after: 1 }, { after: 'each' }])(
  'EVL-6 an expectation is taken after $after',
  ({ after }) => {
    const expectation = { target: 'library', operator: 'unchanged', after };

    expect(refusedAt(makeExpecting(expectation))).toStrictEqual([]);
  },
);

test.each([{ after: 0 }, { after: 1.5 }, { after: 'last' }])(
  'EVL-6 an expectation is refused after $after',
  ({ after }) => {
    const expectation = { target: 'library', operator: 'unchanged', after };

    expect(refusedAt(makeExpecting(expectation))).toStrictEqual([
      'expect.0.after',
    ]);
  },
);

test('EVL-6 an expectation on the prompt takes no step', () => {
  const expectation = {
    target: 'prompt',
    operator: 'equals',
    value: 'A lamp.',
    after: 1,
  };

  expect(refusedAt(makeExpecting(expectation))).toStrictEqual(['expect.0']);
});
