// Specification: which changes of a proposal the story's Library would refuse, said in words the
// Storyteller can act on, all at once (SP-62). Provider- and database-free; the same rules inside
// a whole submission are proved in publication.integration.
// Specification: documents already in the Library are not published again (SP-62).
// Specification: every reason a submission is returned for correction, in the words the Storyteller
// reads (SP-61, SP-62, SP-193, SP-96), decided from the workspace and the Library as read.
import assert from 'node:assert/strict';
import { describe, it } from 'vitest';
import {
  editionProblems,
  unstorableText,
  everyProblem,
  omitMissingFiles,
} from './proposal-problem.rules.js';
import { toLibraryChanges } from './proposal-change.mapper.js';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createLibraryServices, type LiveDocument } from '@offscreen/library';
import { libraryOver } from '../../../test/fixtures/library-documents.js';
import { calculateDigest } from '@offscreen/text-versioning';
import { checkProposal } from '../../schemas/proposal.rules.js';
import { PASSAGE_UNITS, type Proposal } from '../../schemas/proposal.schema.js';
import { passageProblems } from './publication.rules.js';

it('SP-402 names each text that cannot be stored, however deep', () => {
  assert.deepEqual(
    unstorableText({
      title: 'fine',
      passage: { text: 'a\0b' },
      options: [{ label: 'fine' }, { label: '\ud800' }],
      publish: [{ file: 'a.md', path: 'a.md' }],
      remove: [],
    }),
    [
      'passage.text: holds a NUL character',
      'options.1.label: holds half of a character pair',
    ],
  );
});

const ID = '00000000-0000-4000-8000-000000000001';

/** The problems of a proposal, over what the Library's own check finds in its changes. */
async function problemsOver(
  live: ReadonlyMap<string, LiveDocument>,
  proposal: Proposal,
  texts: Parameters<typeof editionProblems>[2],
) {
  const { changes } = createLibraryServices({
    reading: libraryOver(ID, live),
    managed: {
      readCurrentEdition: () =>
        Promise.resolve({
          kind: 'ok',
          edition: 1,
          title: 'Library',
          createdAt: '2026-01-01T00:00:00.000Z',
        }),
      commitEdition: () => Promise.reject(new Error('a check commits nothing')),
    },
  });
  const check = await scriptedDatabase().db.transaction((tx) =>
    changes.check(
      tx,
      { libraryId: ID, manager: { scopeId: 'scope', actorId: ID } },
      {
        operationId: ID,
        changes: toLibraryChanges(proposal, texts.files),
        expected: proposal.atHand,
      },
    ),
  );
  return editionProblems(check, proposal, texts);
}

it('SP-294 names the file whose text the Library itself refuses, and why', async () => {
  const refused = (text: string) =>
    problemsOver(
      new Map(),
      {
        passage: { text: 'The tide went out.' },
        options: [],
        publish: [{ file: 'a.md', path: 'a.md' }],
        remove: [],
        atHand: [],
      },
      { passage: 'The tide went out.', files: new Map([['a.md', text]]) },
    );
  assert.deepEqual(await refused('The keeper.'), []);
  const [problem, ...rest] = await refused('The keep\u0000er.');
  assert.deepEqual(rest, []);
  assert.match(problem ?? '', /^publish\.0\.file: .*NUL/);
});

// Texts are compared by their digests: the check is given no way to read a document.
const copiedInto = new Map([
  [
    'world/a.md',
    {
      documentId: '00000000-0000-4000-8000-0000000000d1',
      versionId: '00000000-0000-4000-8000-0000000000d2',
      digest: calculateDigest('123456789'),
    },
  ],
]);

/** The edition's problems over the one document `copiedInto`. */
const overCopy = (
  proposal: Proposal,
  texts: Parameters<typeof editionProblems>[2],
) => problemsOver(copiedInto, proposal, texts);

const check = (file: string, path: string) =>
  overCopy(
    {
      passage: { text: 'Fog.' },
      options: [],
      publish: [{ file, path }],
      remove: [],
      atHand: [],
    },
    { passage: 'Fog.', files: new Map() },
  );

it('SP-293 SP-297: a missing file is named, with the Library document that has its path', async () => {
  assert.deepEqual(await check('n.md', 'world/new.md'), [
    'n.md: the workspace has no such file',
  ]);
  assert.deepEqual(await check('n.md', 'world/a.md'), [
    'n.md: the workspace has no such file; the Library already holds world/a.md, which stays as it is. Publish it only if you changed it, from a workspace file with its new full text',
  ]);
});

it('SP-298: the passage is not published as a Library document', async () => {
  const problems = await overCopy(
    {
      passage: { file: 'passage.md' },
      options: [],
      publish: [
        { file: 'passage.md', path: 'world/passage.md' },
        { file: 'copy.md', path: 'world/copy.md' },
      ],
      remove: [],
      atHand: [],
    },
    {
      passage: 'The tide turns.',
      files: new Map([
        ['passage.md', 'The tide turns.'],
        ['copy.md', 'The tide turns.'],
      ]),
    },
  );
  const refused = (entry: number, file: string) =>
    `publish.${String(entry)}.file "${file}": this is the passage; the passage is kept by itself and is not published. Remove this entry`;
  assert.deepEqual(problems, [refused(0, 'passage.md'), refused(1, 'copy.md')]);
});

const documentOf = (n: number, text: string) => ({
  documentId: `00000000-0000-4000-8000-00000000000${String(n)}`,
  versionId: `00000000-0000-4000-8000-00000000001${String(n)}`,
  digest: calculateDigest(text),
});

const HARBOUR = 'The harbour.';

const held = new Map([
  ['world/a.md', documentOf(1, HARBOUR)],
  ['world/secret.md', documentOf(2, 'The keeper drowned.')],
]);

const files = new Map([
  ['n.md', 'A note.'],
  ['same.md', HARBOUR],
  ['nul.md', 'A\0note.'],
]);

const sound: Proposal = {
  passage: { text: 'Fog.' },
  options: [{ label: 'Wait' }, { label: 'Go' }],
  publish: [],
  remove: [],
  atHand: [],
};

const of = (parts: Partial<Proposal>): Proposal => ({ ...sound, ...parts });

const publishing = (path: string, file = 'n.md'): Partial<Proposal> => ({
  publish: [{ file, path }],
});

const refused = (parts: Partial<Proposal>) =>
  problemsOver(held, of(parts), { passage: 'Fog.', files });

describe('what the Library would refuse', () => {
  const cases: readonly [string, Partial<Proposal>, RegExp][] = [
    [
      'a leading slash',
      publishing('/x.md'),
      /^publish\.0\.path "\/x\.md": must not start or end with/,
    ],
    [
      'a removed path that is no path',
      { remove: ['/x.md'] },
      /^remove\.0 .*: must not start or end with/,
    ],
    [
      'a kept path that is no path',
      { atHand: ['a\\b'] },
      /^atHand\.0 .*: must not contain a control character/,
    ],
    [
      'a title over 200 characters',
      publishing(`${'t'.repeat(198)}.md`),
      /^publish\.0\.path: the title, the last part of the path/,
    ],
    [
      'a path published and removed',
      { ...publishing('world/a.md'), remove: ['world/a.md'] },
      /^remove\.0: world\/a\.md is also published$/,
    ],
    [
      'a removed document kept at hand',
      { remove: ['world/a.md'], atHand: ['world/a.md'] },
      /^atHand\.0: there will be no document at world\/a\.md/,
    ],
    [
      'a path inside a document',
      publishing('world/a.md/child.md'),
      /world\/a\.md is a document, so it cannot also be the folder/,
    ],
    [
      'a text with a NUL',
      publishing('world/n.md', 'nul.md'),
      /^publish\.0\.file: holds a NUL character; write the file again without it$/,
    ],
    [
      'a copy of a document it keeps',
      publishing('other/copy.md', 'same.md'),
      /identical to the Library document world\/a\.md/,
    ],
  ];
  for (const [name, parts, words] of cases) {
    it(`SP-62 ${name} is refused by one problem that names it`, async () => {
      const [problem, ...rest] = await refused(parts);
      assert.deepEqual(rest, []);
      assert.match(problem ?? 'no problem', words);
    });
  }

  it('SP-62 a new, an unchanged, a moved and a removed document are taken', async () => {
    for (const parts of [
      publishing('world/new.md'),
      publishing('world/a.md'),
      publishing('world/a.md', 'same.md'),
      { ...publishing('other/a.md', 'same.md'), remove: ['world/a.md'] },
      { remove: ['world/secret.md'], atHand: ['world/a.md'] },
    ]) {
      assert.deepEqual(await refused(parts), []);
    }
  });
});

describe('the files a proposal names', () => {
  it('SP-61 a leading slash or "./" names the workspace file of that path', () => {
    const proposal = of({
      passage: { file: '/passage.md' },
      publish: [{ file: './n.md', path: 'n.md' }],
    });
    assert.deepEqual(omitMissingFiles(proposal, ['passage.md', 'n.md']), {
      readable: proposal,
      missing: [],
    });
  });

  it('SP-62 a missing passage file is named, and what is held is still read and checked', () => {
    const held = { file: 'n.md', path: 'n.md' };
    const checked = omitMissingFiles(
      of({
        passage: { file: 'gone.md' },
        publish: [{ ...held, file: 'none.md' }, held],
      }),
      ['n.md'],
    );
    assert.deepEqual(checked.missing, [
      'gone.md: the workspace has no such file',
    ]);
    assert.deepEqual(checked.readable.publish, [held]);
    assert.ok('text' in checked.readable.passage);
    assert.deepEqual(passageProblems(checked.readable.passage.text), []);
  });

  it('SP-292 SP-193 an empty passage and one over the bound are named', () => {
    assert.deepEqual(passageProblems(''), ['passage: the passage is empty']);
    assert.deepEqual(passageProblems('x'.repeat(PASSAGE_UNITS)), []);
    assert.match(
      passageProblems('x'.repeat(PASSAGE_UNITS + 1))[0] ?? '',
      /^passage: a passage is at most 100000 characters/,
    );
  });
});

it('SP-62 every problem of form, workspace and Library is named in one refusal', async () => {
  const submitted = {
    passage: { text: 'Fog.' },
    options: [{ label: 'Wait.' }],
    publish: [{ file: 'none.md', path: '/x.md' }],
    remove: ['gone.md'],
    atHand: [],
  };
  const checked = checkProposal(submitted);
  assert.ok(!checked.ok && checked.draft !== undefined);
  assert.deepEqual(unstorableText(checked.draft), []);
  const problems = everyProblem(
    checked.problems,
    await problemsOver(held, checked.draft, { passage: 'Fog.', files }),
  );
  assert.equal(problems.length, 4, problems.join('\n'));
  assert.match(problems[0] ?? '', /^options: /);
  assert.deepEqual(problems.slice(1), [
    'publish.0.path "/x.md": must not start or end with "/" or contain an empty part',
    'remove.0: there is no document at gone.md',
    'none.md: the workspace has no such file',
  ]);
});

it('SP-62 a part refused for its form is not named twice', () => {
  assert.deepEqual(
    everyProblem(['passage: too long'], ['passage: is empty', 'n.md: missing']),
    ['passage: too long', 'n.md: missing'],
  );
});

it('SP-343 a move that names a missing file is told to leave the file out', async () => {
  const problems = await overCopy(
    {
      passage: { text: 'Fog.' },
      options: [],
      publish: [{ file: 'n.md', from: 'world/a.md', path: 'world/b.md' }],
      remove: [],
      atHand: [],
    },
    { passage: 'Fog.', files: new Map() },
  );

  assert.deepEqual(problems, [
    'n.md: the workspace has no such file; leave out file to move the document with its text',
  ]);
});
