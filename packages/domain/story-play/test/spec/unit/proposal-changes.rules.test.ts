// Specification: which changes of a proposal the story's Library would refuse, said in words the
// Storyteller can act on, all at once (SP-62). Provider- and database-free; the same rules inside
// a whole submission are proved in publication.integration.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { toLibraryChanges } from '../../../src/writing/publication/library-change.mapper.js';
import {
  changeProblems,
  editionProblems,
  unstorableText,
} from '../../../src/writing/publication/proposal-problem.rules.js';

const library = new Map(
  ['characters/keeper.md', 'places'].map((path) => [path, undefined]),
);

/** The problems of a proposal that publishes, removes and keeps at hand these paths. */
const problems = (
  publish: readonly string[],
  remove: string[] = [],
  atHand: string[] = [],
) =>
  changeProblems(
    {
      publish: publish.map((path) => ({
        file: 'draft.md',
        path,
        spoiler: true,
      })),
      remove,
      atHand,
    },
    library,
  );

describe('the changes of a proposal', () => {
  it('SP-62 accepts a new document, a revision, a removal and documents that will be there', () => {
    assert.deepEqual(
      problems(
        ['characters/keeper.md', 'history/flood.md'],
        ['places'],
        ['history/flood.md', 'characters/keeper.md'],
      ),
      [],
    );
  });

  for (const [path, words] of [
    ['/keeper.md', /must not start or end with "\/"/],
    ['a//b.md', /contain an empty part/],
    ['a/../b.md', /must not contain a "\." or "\.\." part/],
    ['a:b.md', /control character, a backslash or a colon/],
    ['e\u0301.md', /composed \(NFC\) characters/],
    ['x'.repeat(400), /too long: at most 320 characters/],
    [Array(17).fill('p').join('/'), /too many parts: at most 16/],
  ] as const) {
    it(`SP-62 names the field, the path and the rule for ${JSON.stringify(path.slice(0, 20))}`, () => {
      const [first, ...rest] = problems([path]);
      assert.deepEqual(rest, []);
      assert.ok(first !== undefined, 'no problem named');
      assert.ok(first.startsWith(`publish.0.path "${path}": `), first);
      assert.match(first, words);
    });
  }

  it('SP-62 names every problem at once, in remove and atHand too', () => {
    assert.deepEqual(
      problems(
        ['new.md', 'new.md', 'characters/keeper.md'],
        ['places', 'places', 'characters/keeper.md', 'gone.md'],
        ['places', 'nowhere.md'],
      ),
      [
        'publish.1.path: new.md is published twice',
        'remove.1: places is removed twice',
        'remove.2: characters/keeper.md is also published',
        'remove.3: there is no document at gone.md',
        'atHand.0: there will be no document at places after this publication',
        'atHand.1: there will be no document at nowhere.md after this publication',
      ],
    );
  });

  it('SP-62 refuses a document that would also be a folder, unless the document goes', () => {
    assert.deepEqual(problems(['places/quay.md']), [
      'publish: places is a document, so it cannot also be the folder of places/quay.md',
    ]);
    assert.deepEqual(problems(['places/quay.md'], ['places']), []);
  });
});

it('SP-62 names each text that holds a NUL character, however deep', () => {
  assert.deepEqual(
    unstorableText({
      title: 'fine',
      passage: { text: 'a\0b' },
      options: [{ label: 'fine' }, { label: '\0' }],
      publish: [{ file: 'a.md', path: 'a.md', spoiler: true }],
      remove: [],
    }),
    [
      'passage.text: holds a NUL character',
      'options.1.label: holds a NUL character',
    ],
  );
});

it('SP-62 names the file whose text the Library itself refuses, and why', () => {
  const id = '00000000-0000-4000-8000-000000000001';
  const refused = (text: string) =>
    editionProblems(
      {
        storyId: id,
        actorId: id,
        attemptId: id,
        library: id,
        edition: 1,
        live: new Map(),
      },
      {
        passage: { text: 'The tide went out.' },
        options: [],
        publish: [{ file: 'a.md', path: 'a.md', spoiler: true }],
        remove: [],
        atHand: [],
      },
      { passage: 'The tide went out.', files: new Map([['a.md', text]]) },
    );
  assert.deepEqual(refused('The keeper.'), []);
  const [problem, ...rest] = refused('The keep\u0000er.');
  assert.deepEqual(rest, []);
  assert.match(problem ?? '', /^publish\.0\.file: .*NUL/);
});

it('SP-81 a published file revises the document at its path or creates one, and a removal names the version it removes', () => {
  const held = (documentId: string) => ({
    documentId,
    versionId: `${documentId}-v1`,
    digest: 'digest',
  });
  const changes = toLibraryChanges(
    {
      passage: { text: 'The tide went out.' },
      options: [{ label: 'Wait' }, { label: 'Go' }],
      publish: [
        { file: 'quay.md', path: 'places/quay.md', spoiler: true },
        { file: 'keeper.md', path: 'characters/keeper.md', spoiler: true },
      ],
      remove: ['history/flood.md', 'gone.md'],
      atHand: [],
    },
    new Map([
      ['characters/keeper.md', held('keeper')],
      ['history/flood.md', held('flood')],
    ]),
    new Map([
      ['quay.md', 'Stone.'],
      ['keeper.md', 'Old.'],
    ]),
  );
  assert.deepEqual(changes, [
    {
      kind: 'create',
      path: 'places/quay.md',
      title: 'quay.md',
      mediaType: 'text/plain; charset=utf-8',
      body: 'Stone.',
    },
    {
      kind: 'update',
      documentId: 'keeper',
      expectedVersionId: 'keeper-v1',
      path: 'characters/keeper.md',
      body: 'Old.',
    },
    { kind: 'remove', documentId: 'flood', expectedVersionId: 'flood-v1' },
  ]);
});
