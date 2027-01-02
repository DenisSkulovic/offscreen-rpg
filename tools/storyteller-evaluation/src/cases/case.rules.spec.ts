import { expect, test } from 'vitest';

import { judgeCase } from './case.rules.js';
import type { FoundCase } from './case.rules.js';
import type { FolderEntry } from './case.types.js';

const CONTENT = makeFile('case.json');
const ANSWER = makeFile('answers/meets.json');
const OVERVIEW = makeFile('library/Overview.md');
const REPLIES = [{ calls: [{ name: 'submit', input: {} }] }];

function makeFile(path: string): FolderEntry {
  return { path, kind: 'file' };
}

/** What is wrong with the case; nothing when it is whole. */
function listRefusals(found: FoundCase): readonly string[] {
  const judged = judgeCase(found);
  return judged.kind === 'whole' ? [] : judged.refusals;
}

/** A whole case without a starting Library: a setup, and then the opening. */
function makeFound(
  content: object = {},
  found: Partial<FoundCase> = {},
): FoundCase {
  return {
    entries: [CONTENT, ANSWER],
    content: JSON.stringify({
      origin: 'SP-428',
      why: 'The lamp goes out',
      set: 'regression',
      heldOut: false,
      profile: 'novelist',
      prompt: 'A lamp.',
      steps: ['setup', 'opening'],
      expect: [{ target: 'library', operator: 'unchanged' }],
      ...content,
    }),
    answer: JSON.stringify([REPLIES, REPLIES]),
    profiles: ['novelist', 'observer'],
    recordings: [],
    ...found,
  };
}

/** A whole case with a starting Library and one measured step. */
function makeFoundWithLibrary(content: object = {}): FoundCase {
  return makeFound(
    { steps: ['opening'], ...content },
    {
      entries: [CONTENT, ANSWER, OVERVIEW],
      answer: JSON.stringify([REPLIES]),
    },
  );
}

test('EVL-1 a case with every file it may have is accepted', () => {
  const found = {
    ...makeFoundWithLibrary(),
    entries: [
      CONTENT,
      { path: 'answers', kind: 'folder' as const },
      ANSWER,
      makeFile('instructions.md'),
      OVERVIEW,
      makeFile('library/people/Maren.md'),
    ],
  };

  expect(listRefusals(found)).toStrictEqual([]);
});

test.each([
  { path: 'notes.md' },
  { path: 'answers/breaks.json' },
  { path: 'library/map.png' },
  { path: 'people/Maren.md' },
])('EVL-1 the unknown file $path is refused', ({ path }) => {
  const found = makeFound({}, { entries: [CONTENT, ANSWER, makeFile(path)] });

  expect(listRefusals(found)).toStrictEqual([`${path}: is no file of a case`]);
});

test('EVL-1 each required file that is missing is refused', () => {
  const found = makeFound(
    {},
    { entries: [], content: undefined, answer: undefined },
  );

  expect(listRefusals(found)).toStrictEqual([
    'case.json: is missing',
    'answers/meets.json: is missing',
  ]);
});

test('EVL-1 what is neither a file nor a folder is refused', () => {
  const found = makeFound(
    {},
    {
      entries: [{ path: 'case.json', kind: 'other' }, ANSWER],
      content: undefined,
    },
  );

  expect(listRefusals(found)).toStrictEqual([
    'case.json: is a link, or no regular file',
  ]);
});

test('EVL-40 a file that is no JSON is refused', () => {
  expect(listRefusals(makeFound({}, { content: '{' }))).toStrictEqual([
    'case.json: is no JSON',
  ]);
});

test('EVL-9 EVL-40 the mistakes of both files are refused together, each at its place', () => {
  const found = makeFound({ heldOut: 'no', expect: [] }, { answer: '[[]]' });

  expect(listRefusals(found)).toStrictEqual([
    expect.stringMatching(/^case\.json: heldOut: \S/u),
    expect.stringMatching(/^case\.json: expect: \S/u),
    expect.stringMatching(/^answers\/meets\.json: 0: \S/u),
  ]);
});

test('EVL-40 a document at hand that the case does not hold is refused', () => {
  const found = makeFoundWithLibrary({ atHand: ['Overview.md', 'Oss.md'] });

  expect(listRefusals(found)).toStrictEqual([
    'case.json: atHand: "Oss.md" is not in library/',
  ]);
});

test('EVL-41 answers for another number of steps are refused', () => {
  const found = makeFound({}, { answer: JSON.stringify([REPLIES]) });

  expect(listRefusals(found)).toStrictEqual([
    'answers/meets.json: has replies for 1 steps, and the case measures 2',
  ]);
});

test.each([
  { target: 'passage', operator: 'equals', value: 'Bah.' },
  { target: 'options', operator: 'atLeast', value: 1 },
  { target: 'story', operator: 'is', value: 'open' },
])('EVL-5 $target is not read after a setup', (expectation) => {
  const found = makeFound({
    expect: [
      expectation,
      { ...expectation, after: 1 },
      { ...expectation, after: 2 },
      { ...expectation, after: 'each' },
    ],
  });

  expect(listRefusals(found)).toStrictEqual([
    `case.json: expect.1: a setup has no ${expectation.target}`,
    `case.json: expect.3: a setup has no ${expectation.target}`,
  ]);
});

test('EVL-5 without a step an expectation reads the last one, here a setup', () => {
  const found = makeFound(
    {
      steps: ['setup'],
      expect: [{ target: 'story', operator: 'is', value: 'open' }],
    },
    { answer: JSON.stringify([REPLIES]) },
  );

  expect(listRefusals(found)).toStrictEqual([
    'case.json: expect.0: a setup has no story',
  ]);
});

test('EVL-5 the Library is read after a setup', () => {
  const found = makeFound({
    expect: [{ target: 'library', operator: 'unchanged', after: 'each' }],
  });

  expect(listRefusals(found)).toStrictEqual([]);
});

test('EVL-6 a step beyond the last measured one is refused', () => {
  const found = makeFound({
    expect: [
      { target: 'library', operator: 'unchanged', after: 2 },
      { target: 'library', operator: 'unchanged', after: 3 },
    ],
  });

  expect(listRefusals(found)).toStrictEqual([
    'case.json: expect.1.after: the case measures 2 steps',
  ]);
});

test('EVL-7 the history and the measured steps make one order', () => {
  const found = makeFoundWithLibrary({
    history: [
      { step: 'opening', replies: REPLIES },
      { step: { choose: 1 }, replies: REPLIES },
    ],
    steps: [{ choose: 0 }],
  });

  expect(listRefusals(found)).toStrictEqual([]);
});

test.each([
  { name: 'the opening first', steps: ['opening', { choose: 0 }] },
  { name: 'a choice before the opening', steps: ['setup', { choose: 0 }] },
])('EVL-7 without a starting Library, $name is refused', ({ steps }) => {
  expect(listRefusals(makeFound({ steps }))).toStrictEqual([
    'case.json: steps: a case without library/ begins with setup, opening, and then chooses',
  ]);
});

test.each([
  { name: 'a setup', steps: ['setup'] },
  { name: 'a choice first', steps: [{ choose: 0 }] },
])('EVL-7 with a starting Library, $name is refused', ({ steps }) => {
  expect(listRefusals(makeFoundWithLibrary({ steps }))).toStrictEqual([
    'case.json: steps: a case with library/ begins with opening, and then chooses',
  ]);
});

test('EVL-7 a case may end after its setup', () => {
  const found = makeFound(
    { steps: ['setup'] },
    { answer: JSON.stringify([REPLIES]) },
  );

  expect(listRefusals(found)).toStrictEqual([]);
});

test('EVL-7 a second opening is refused', () => {
  const found = makeFoundWithLibrary({
    history: [{ step: 'opening', replies: REPLIES }],
  });

  expect(listRefusals(found)).toStrictEqual([
    'case.json: steps: a case with library/ begins with opening, and then chooses',
  ]);
});

test('EVL-8 a Storyteller that is not built in is refused', () => {
  expect(listRefusals(makeFound({ profile: 'poet' }))).toStrictEqual([
    'case.json: profile: "poet" is no built-in Storyteller',
  ]);
});
