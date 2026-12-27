// Specification: what a Library refuses in plain changes, as codes with the facts a sentence needs,
// and its lifetime spoiler bound (SP-293 to SP-296, SP-330). Provider- and database-free.
import { calculateDigest } from '@offscreen/text-versioning';
import { expect, test } from 'vitest';
import {
  findChangeProblems,
  findEditionProblems,
  pastSpoilerLimit,
} from './library-change.rules.js';
import { SPOILER_DOCUMENT_LIMIT } from './library.types.js';

const ID = '00000000-0000-4000-8000-000000000001';

const makeDocument = (text = 'Kept.') => ({
  documentId: '00000000-0000-4000-8000-0000000000d1',
  versionId: '00000000-0000-4000-8000-0000000000d2',
  digest: calculateDigest(text),
});

const live = new Map([
  ['characters/keeper.md', makeDocument('The keeper.')],
  ['places', makeDocument('The places.')],
]);

const makeEntry = (
  path: string,
  text = `The text of ${path}.`,
  spoiler = true,
) => ({ path, text, spoiler });

const makeChanges = (
  publish: readonly string[],
  remove: readonly string[] = [],
  expected: readonly string[] = [],
) => ({
  publish: publish.map((path) => makeEntry(path)),
  remove,
  expected,
});

test('SP-293 accepts a new document, a revision, a removal and documents that will be there', () => {
  const changes = makeChanges(
    ['characters/keeper.md', 'history/flood.md'],
    ['places'],
    ['history/flood.md', 'characters/keeper.md'],
  );

  const problems = findChangeProblems(changes, live);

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
  'SP-294 a path the Library refuses is named by its field and as $violation',
  ({ path, violation }) => {
    const problems = findChangeProblems(makeChanges([path]), live);

    expect(problems).toStrictEqual([
      { code: 'invalid_path', field: 'publish', index: 0, path, violation },
    ]);
  },
);

test('SP-293 SP-294 an invalid path is named among the removed and the expected ones too', () => {
  const changes = makeChanges([], ['/x.md'], ['a\\b']);

  const problems = findChangeProblems(changes, live);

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

test('SP-293 names every contradiction and absent document at once', () => {
  const changes = makeChanges(
    ['new.md', 'new.md', 'characters/keeper.md'],
    ['places', 'places', 'characters/keeper.md', 'gone.md'],
    ['places', 'nowhere.md'],
  );

  const problems = findChangeProblems(changes, live);

  expect(problems).toStrictEqual([
    { code: 'published_twice', index: 1, path: 'new.md' },
    { code: 'removed_twice', index: 1, path: 'places' },
    { code: 'also_published', index: 2, path: 'characters/keeper.md' },
    { code: 'nothing_to_remove', index: 3, path: 'gone.md' },
    { code: 'expected_absent', index: 0, path: 'places' },
    { code: 'expected_absent', index: 1, path: 'nowhere.md' },
  ]);
});

test('SP-294 refuses a document that would also be a folder', () => {
  const changes = makeChanges(['places/quay.md']);

  const problems = findChangeProblems(changes, live);

  expect(problems).toStrictEqual([
    { code: 'folder_collision', path: 'places/quay.md', other: 'places' },
  ]);
});

test('SP-294 takes a document inside one that goes', () => {
  const changes = makeChanges(['places/quay.md'], ['places']);

  const problems = findChangeProblems(changes, live);

  expect(problems).toStrictEqual([]);
});

test('SP-295 a copy at another path is named with the document that holds its text', () => {
  const changes = {
    publish: [makeEntry('other/copy.md', 'The keeper.')],
    remove: [],
    expected: [],
  };

  const problems = findChangeProblems(changes, live);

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
])('SP-295 SP-296 a document $change is no copy', ({ publish, remove }) => {
  const problems = findChangeProblems({ publish, remove, expected: [] }, live);

  expect(problems).toStrictEqual([]);
});

test('SP-293 SP-295 an entry without a text is no copy, and its path keeps its document', () => {
  const changes = {
    publish: [
      { path: 'characters/keeper.md', text: undefined, spoiler: true },
      makeEntry('other/copy.md', 'The keeper.'),
    ],
    remove: [],
    expected: ['characters/keeper.md'],
  };

  const problems = findChangeProblems(changes, live);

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
  findEditionProblems(
    { scopeId: `story:${ID}`, actorId: ID },
    { collectionId: ID, operationId: ID, baseEdition: 1 },
    { publish: [makeEntry(path, text)], remove: [] },
    new Map(),
  );

test('SP-294 a sound edition has no problem', () => {
  const problems = makeEditionProblems('a.md', 'The keeper.');

  expect(problems).toStrictEqual([]);
});

test('SP-294 a text the edition refuses is named by its entry and reason', () => {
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

test('SP-294 a title the edition refuses is named by its entry, with what is wrong', () => {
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
  { held: SPOILER_DOCUMENT_LIMIT - 1, past: false },
  { held: SPOILER_DOCUMENT_LIMIT, past: true },
])(
  'SP-330 a Library that held $held spoilers is past its bound with one more: $past',
  ({ held, past }) => {
    const publish = [makeEntry('a.md')];

    const answer = pastSpoilerLimit(held, publish, new Map());

    expect(answer).toBe(past);
  },
);

test('SP-330 only new spoiler-sensitive documents count against the bound', () => {
  const publish = [
    makeEntry('new-ordinary.md', 'A note.', false),
    makeEntry('characters/keeper.md'),
  ];

  const answer = pastSpoilerLimit(SPOILER_DOCUMENT_LIMIT, publish, live);

  expect(answer).toBe(false);
});

test.each([
  { held: SPOILER_DOCUMENT_LIMIT - 2, past: false },
  { held: SPOILER_DOCUMENT_LIMIT - 1, past: true },
])(
  'SP-330 two new spoilers over $held held are past the bound: $past',
  ({ held, past }) => {
    const publish = [makeEntry('a.md'), makeEntry('b.md')];

    const answer = pastSpoilerLimit(held, publish, new Map());

    expect(answer).toBe(past);
  },
);
