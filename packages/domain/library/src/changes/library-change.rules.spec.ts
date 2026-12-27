// Specification: what a check finds wrong in changes, as codes with the facts a sentence needs
// (LIB-32 to LIB-36). Provider- and database-free.
import { calculateDigest } from '@offscreen/text-versioning';
import { expect, test } from 'vitest';
import { judgeChanges } from './library-change.rules.js';

const ID = '00000000-0000-4000-8000-000000000001';

const manager = { scopeId: `story:${ID}`, actorId: ID };

const at = { collectionId: ID, operationId: ID, baseEdition: 1 };

const makeDocument = (text = 'Kept.') => ({
  documentId: '00000000-0000-4000-8000-0000000000d1',
  versionId: '00000000-0000-4000-8000-0000000000d2',
  digest: calculateDigest(text),
});

const live = new Map([
  ['characters/keeper.md', makeDocument('The keeper.')],
  ['places', makeDocument('The places.')],
]);

const makeEntry = (path: string, text = `The text of ${path}.`) => ({
  path,
  text,
});

const makeChanges = (
  publish: readonly string[],
  remove: readonly string[] = [],
  expected: readonly string[] = [],
) => ({
  publish: publish.map((path) => makeEntry(path)),
  remove,
  expected,
});

/** The problems of changes and of the paths their caller expects afterwards. */
const findProblems = (
  {
    publish,
    remove,
    expected,
  }: Parameters<typeof judgeChanges>[2]['changes'] & {
    readonly expected: readonly string[];
  },
  documents: typeof live,
) =>
  judgeChanges(
    manager,
    at,
    { changes: { publish, remove }, expected },
    documents,
  ).problems;

test('LIB-33 accepts a new document, a revision, a removal and documents that will be there', () => {
  const changes = makeChanges(
    ['characters/keeper.md', 'history/flood.md'],
    ['places'],
    ['history/flood.md', 'characters/keeper.md'],
  );

  const problems = findProblems(changes, live);

  expect(problems).toStrictEqual([]);
});

test.each([
  { path: '/keeper.md', violation: 'empty_segment' },
  { path: 'a//b.md', violation: 'empty_segment' },
  { path: 'a/../b.md', violation: 'dot_segment' },
  { path: 'a:b.md', violation: 'forbidden_character' },
  { path: 'e\u0301.md', violation: 'not_nfc' },
  { path: 'x'.repeat(400), violation: 'too_long' },
  { path: Array(17).fill('p').join('/'), violation: 'too_many_segments' },
])(
  'LIB-34 a path the Library refuses is named by its field and as $violation',
  ({ path, violation }) => {
    const problems = findProblems(makeChanges([path]), live);

    expect(problems).toStrictEqual([
      { code: 'invalid_path', field: 'publish', index: 0, path, violation },
    ]);
  },
);

test('LIB-34 an invalid path is named among the removed and the expected ones too', () => {
  const changes = makeChanges([], ['/x.md'], ['a\\b']);

  const problems = findProblems(changes, live);

  expect(problems).toStrictEqual([
    {
      code: 'invalid_path',
      field: 'remove',
      index: 0,
      path: '/x.md',
      violation: 'empty_segment',
    },
    {
      code: 'invalid_path',
      field: 'expected',
      index: 0,
      path: 'a\\b',
      violation: 'forbidden_character',
    },
  ]);
});

test('LIB-32 LIB-33 names every contradiction and absent document at once', () => {
  const changes = makeChanges(
    ['new.md', 'new.md', 'characters/keeper.md'],
    ['places', 'places', 'characters/keeper.md', 'gone.md'],
    ['places', 'nowhere.md'],
  );

  const problems = findProblems(changes, live);

  expect(problems).toStrictEqual([
    { code: 'published_twice', index: 1, path: 'new.md' },
    { code: 'removed_twice', index: 1, path: 'places' },
    { code: 'also_published', index: 2, path: 'characters/keeper.md' },
    { code: 'nothing_to_remove', index: 3, path: 'gone.md' },
    { code: 'expected_absent', index: 0, path: 'places' },
    { code: 'expected_absent', index: 1, path: 'nowhere.md' },
  ]);
});

test('LIB-34 refuses a document that would also be a folder', () => {
  const changes = makeChanges(['places/quay.md']);

  const problems = findProblems(changes, live);

  expect(problems).toStrictEqual([
    { code: 'folder_collision', path: 'places/quay.md', other: 'places' },
  ]);
});

test('LIB-34 takes a document inside one that goes', () => {
  const changes = makeChanges(['places/quay.md'], ['places']);

  const problems = findProblems(changes, live);

  expect(problems).toStrictEqual([]);
});

test('LIB-35 a copy at another path is named with the document that holds its text', () => {
  const changes = {
    publish: [makeEntry('other/copy.md', 'The keeper.')],
    remove: [],
    expected: [],
  };

  const problems = findProblems(changes, live);

  expect(problems).toStrictEqual([
    {
      code: 'copy',
      index: 0,
      path: 'other/copy.md',
      holder: 'characters/keeper.md',
    },
  ]);
});

test.each([
  {
    change: 'unchanged at its own path',
    publish: [makeEntry('characters/keeper.md', 'The keeper.')],
    remove: [],
  },
  {
    change: 'revised',
    publish: [makeEntry('characters/keeper.md', 'A much longer keeper.')],
    remove: [],
  },
  {
    change: 'moved',
    publish: [makeEntry('other/keeper.md', 'The keeper.')],
    remove: ['characters/keeper.md'],
  },
  {
    change: 'rolled over',
    publish: [
      makeEntry('characters/old.md', 'The keeper.'),
      makeEntry('characters/keeper.md', 'A much longer keeper.'),
    ],
    remove: [],
  },
])('LIB-35 a document $change is no copy', ({ publish, remove }) => {
  const problems = findProblems({ publish, remove, expected: [] }, live);

  expect(problems).toStrictEqual([]);
});

test('LIB-35 an entry without a text is no copy, and its path keeps its document', () => {
  const changes = {
    publish: [
      { path: 'characters/keeper.md', text: undefined },
      makeEntry('other/copy.md', 'The keeper.'),
    ],
    remove: [],
    expected: ['characters/keeper.md'],
  };

  const problems = findProblems(changes, live);

  expect(problems).toStrictEqual([
    {
      code: 'copy',
      index: 1,
      path: 'other/copy.md',
      holder: 'characters/keeper.md',
    },
  ]);
});

const makeEditionProblems = (path: string, text: string) =>
  judgeChanges(
    manager,
    at,
    {
      changes: { publish: [makeEntry(path, text)], remove: [] },
      expected: [],
    },
    new Map(),
  ).editionProblems;

test('LIB-36 a sound edition has no problem', () => {
  const problems = makeEditionProblems('a.md', 'The keeper.');

  expect(problems).toStrictEqual([]);
});

test('LIB-36 a text the edition refuses is named by its entry and reason', () => {
  const problems = makeEditionProblems('a.md', 'The keep\u0000er.');

  expect(problems).toStrictEqual([
    {
      code: 'refused_change',
      index: 0,
      part: 'body',
      reason: 'nul',
      detail: '',
    },
  ]);
});

test('LIB-36 a title the edition refuses is named by its entry, with what is wrong', () => {
  const problems = makeEditionProblems(`${'t'.repeat(198)}.md`, 'A note.');

  expect(problems).toStrictEqual([
    {
      code: 'refused_change',
      index: 0,
      part: 'title',
      detail: ': 1..200 characters without NUL',
    },
  ]);
});

test.each([
  {
    changes: 'named wrongly',
    publish: [makeEntry('a.md', 'A\u0000.')],
    remove: ['gone.md'],
    problems: ['nothing_to_remove'],
    editionProblems: [],
  },
  {
    changes: 'short of a text',
    publish: [{ path: 'a.md', text: undefined }, makeEntry('b.md', 'B\u0000.')],
    remove: [],
    problems: [],
    editionProblems: [],
  },
  {
    changes: 'sound and complete',
    publish: [makeEntry('a.md', 'A\u0000.')],
    remove: [],
    problems: [],
    editionProblems: ['refused_change'],
  },
])(
  'LIB-36 the edition of changes that are $changes is judged only when sound and complete',
  ({ publish, remove, problems, editionProblems }) => {
    const judged = judgeChanges(
      manager,
      at,
      { changes: { publish, remove }, expected: [] },
      new Map(),
    );

    expect(judged.problems.map((p) => p.code)).toStrictEqual(problems);
    expect(judged.editionProblems.map((p) => p.code)).toStrictEqual(
      editionProblems,
    );
  },
);
