// Specification: which changes of a proposal the story's Library would refuse, said in words the
// Storyteller can act on, all at once (SP-62). Provider- and database-free; the same rules inside
// a whole submission are proved in publication.integration.
// Specification: documents already in the Library are not published again (SP-62).
// Specification: every reason a submission is returned for correction, in the words the Storyteller
// reads (SP-61, SP-62, SP-194, SP-96), decided from the workspace and the Library as read.
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  changeProblems,
  editionProblems,
  unstorableText,
  everyProblem,
  omitMissingFiles,
} from './proposal-problem.rules.js';
import { calculateDigest } from '@offscreen/text-versioning';
import { checkProposal } from '../../schemas/proposal.rules.js';
import {
  PASSAGE_UNITS,
  SPOILER_DOCUMENT_LIMIT,
  type Proposal,
} from '../../schemas/proposal.schema.js';
import { passageProblems, spoilerProblems } from './publication.rules.js';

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

const copyFiles = new Map([
  ['longer.md', 'A much longer text.'],
  ['other.md', 'abcdefghi'],
  ['same.md', '123456789'],
]);

/** The edition's problems over the one document `copiedInto`. */
const overCopy = (
  proposal: Proposal,
  texts: Parameters<typeof editionProblems>[2],
) => editionProblems({ ...state, live: copiedInto }, proposal, texts);

const check = (file: string, path: string, remove: string[] = []) =>
  overCopy(
    {
      passage: { text: 'Fog.' },
      options: [],
      publish: [{ file, path, spoiler: false }],
      remove,
      atHand: [],
    },
    { passage: 'Fog.', files: copyFiles },
  );

it('SP-62: a missing file is named, with the Library document that has its path', () => {
  assert.deepEqual(check('n.md', 'world/new.md'), [
    'n.md: the workspace has no such file',
  ]);
  assert.deepEqual(check('n.md', 'world/a.md'), [
    'n.md: the workspace has no such file; the Library already holds world/a.md, which stays as it is. Publish it only if you changed it, from a workspace file with its new full text',
  ]);
});

it('SP-62: a copy at another path is refused, naming its document', () => {
  assert.deepEqual(check('same.md', 'other/copy.md'), [
    'publish.0.path "other/copy.md": this text is identical to the Library document world/a.md, which stays as it is; publish only new or changed documents',
  ]);
});

it('SP-62: an unchanged document at its own path is accepted', () => {
  assert.deepEqual(check('same.md', 'world/a.md'), []);
});

it('SP-62: a changed text, a moved and a rolled over document are published', () => {
  assert.deepEqual(check('longer.md', 'world/a.md'), []);
  assert.deepEqual(check('other.md', 'world/a.md'), []);
  assert.deepEqual(check('same.md', 'other/a.md', ['world/a.md']), []);
  const rollover = overCopy(
    {
      passage: { text: 'Fog.' },
      options: [],
      publish: [
        { file: 'same.md', path: 'world/old.md', spoiler: false },
        { file: 'longer.md', path: 'world/a.md', spoiler: false },
      ],
      remove: [],
      atHand: [],
    },
    { passage: 'Fog.', files: copyFiles },
  );
  assert.deepEqual(rollover, []);
});

it('SP-62: the passage is not published as a Library document', () => {
  const problems = overCopy(
    {
      passage: { file: 'passage.md' },
      options: [],
      publish: [
        { file: 'passage.md', path: 'world/passage.md', spoiler: false },
        { file: 'copy.md', path: 'world/copy.md', spoiler: false },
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

const state = {
  storyId: '00000000-0000-4000-8000-0000000000a1',
  actorId: '00000000-0000-4000-8000-0000000000a2',
  attemptId: '00000000-0000-4000-8000-0000000000a3',
  library: '00000000-0000-4000-8000-0000000000a4',
  edition: 1,
  live: new Map([
    ['world/a.md', documentOf(1, HARBOUR)],
    ['world/secret.md', documentOf(2, 'The keeper drowned.')],
  ]),
};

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
  publish: [{ file, path, spoiler: false }],
});

const refused = (parts: Partial<Proposal>) =>
  editionProblems(state, of(parts), { passage: 'Fog.', files });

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
    it(`SP-62 ${name} is refused by one problem that names it`, () => {
      const [problem, ...rest] = refused(parts);
      assert.deepEqual(rest, []);
      assert.match(problem ?? 'no problem', words);
    });
  }

  it('SP-62 a new, an unchanged, a moved and a removed document are taken', () => {
    for (const parts of [
      publishing('world/new.md'),
      publishing('world/a.md'),
      publishing('world/a.md', 'same.md'),
      { ...publishing('other/a.md', 'same.md'), remove: ['world/a.md'] },
      { remove: ['world/secret.md'], atHand: ['world/a.md'] },
    ]) {
      assert.deepEqual(refused(parts), []);
    }
  });

  it('SP-96 SP-62 the last spoiler document the Library may hold is taken and one more is refused; a revision and an ordinary document add none', () => {
    const spoiler = (path: string) =>
      of({ publish: [{ file: 'n.md', path, spoiler: true }] });
    const at = (held: number, proposal: Proposal) =>
      spoilerProblems(held, proposal, state.live).map((p) => p.split(':')[0]);
    const full = SPOILER_DOCUMENT_LIMIT;
    assert.deepEqual(at(full - 1, spoiler('new.md')), []);
    assert.deepEqual(at(full, spoiler('new.md')), ['spoiler-limit']);
    assert.deepEqual(at(full, spoiler('world/secret.md')), []);
    assert.deepEqual(at(full, of(publishing('new.md'))), []);
  });
});

describe('the files a proposal names', () => {
  it('SP-61 a leading slash or "./" names the workspace file of that path', () => {
    const proposal = of({
      passage: { file: '/passage.md' },
      publish: [{ file: './n.md', path: 'n.md', spoiler: false }],
    });
    assert.deepEqual(omitMissingFiles(proposal, ['passage.md', 'n.md']), {
      readable: proposal,
      missing: [],
    });
  });

  it('SP-62 a missing passage file is named, and what is held is still read and checked', () => {
    const held = { file: 'n.md', path: 'n.md', spoiler: false };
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

  it('SP-62 SP-194 an empty passage and one over the bound are named', () => {
    assert.deepEqual(passageProblems(''), ['passage: the passage is empty']);
    assert.deepEqual(passageProblems('x'.repeat(PASSAGE_UNITS)), []);
    assert.match(
      passageProblems('x'.repeat(PASSAGE_UNITS + 1))[0] ?? '',
      /^passage: a passage is at most 100000 characters/,
    );
  });
});

it('SP-62 every problem of form, workspace and Library is named in one refusal', () => {
  const submitted = {
    passage: { text: 'Fog.' },
    options: [{ label: 'Wait.' }],
    publish: [{ file: 'none.md', path: '/x.md', spoiler: false }],
    remove: ['gone.md'],
    atHand: [],
  };
  const checked = checkProposal(submitted);
  assert.ok(!checked.ok && checked.draft !== undefined);
  assert.deepEqual(unstorableText(checked.draft), []);
  const problems = everyProblem(
    checked.problems,
    editionProblems(state, checked.draft, { passage: 'Fog.', files }),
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
