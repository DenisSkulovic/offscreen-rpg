// Specification: what a submission is judged against, and every problem of it that is found before
// the seal (SP-61, SP-62, SP-231). Every dependency is a stub.
import assert from 'node:assert/strict';
import { calculateDigest } from '@offscreen/text-versioning';
import { describe, expect, it, test } from 'vitest';
import {
  ATTEMPT,
  STORY,
  USER,
} from '../../../test/fixtures/illustration-fixtures.js';
import {
  proposal,
  stubbed,
  type Case,
} from '../../../test/fixtures/publication-stubs.js';
import { StoryErased } from '../../story/story-play.errors.js';
import { SubmissionCheckService } from './submission-check.service.js';
import { SubmitTool } from './submit.tool.js';
import { readSealedProposal } from '../../schemas/proposal.rules.js';

const HELD = '00000000-0000-4000-8000-0000000000b1';
const VERSION = '00000000-0000-4000-8000-0000000000b2';

const submission = {
  attemptId: ATTEMPT,
  storyId: STORY,
  stepId: 'step',
  actorId: USER,
  kind: 'opening' as const,
  toldOfPictures: true,
};
const policy = { steps: 1, toolCalls: 1, tokens: 1 };
/** The check over stubs of what it reads. */
const checkOver = (given: Case) => checkOfParts(stubbed(given));

const checkOfParts = (parts: ReturnType<typeof stubbed>) =>
  new SubmissionCheckService(
    parts.store,
    parts.workspace,
    parts.library,
    parts.changes,
    parts.access,
    parts.offers,
  );

const problemsOf = async (
  given: Case,
  input: object,
): Promise<readonly string[]> => {
  const checked = await checkOver({ held: [], ...given }).check(
    submission,
    policy,
    input,
  );
  return checked.ok ? [] : checked.problems;
};

it('SP-234 a check reads the captured configuration once, and only for a proposal it can judge', async () => {
  for (const [input, reads] of [
    [proposal, 1],
    [{ ...proposal, options: 'none' }, 0],
  ] as const) {
    const parts = stubbed({ held: [] });
    await checkOfParts(parts).check(submission, policy, input);
    assert.equal(parts.captured.count, reads);
  }
});

it('SP-62 the check of a story that is not there is an error', async () => {
  await assert.rejects(
    problemsOf({ noStory: true }, proposal),
    /story not found/,
  );
});

it('SP-231 a document at hand counts with the text the Library will hold after this publication', async () => {
  const atHand = { ...proposal, atHand: ['a.md'] };
  const live = new Map([
    ['a.md', { documentId: HELD, versionId: VERSION, digest: 'digest' }],
  ]);
  const tooLong = /^atHand: the next step would be given \d+ bytes/;
  assert.deepEqual(
    await problemsOf({ live, libraryText: 'short' }, atHand),
    [],
  );
  // The Library's own text, when this proposal does not publish the path.
  const held = await problemsOf(
    { live, libraryText: 'x'.repeat(99_000) },
    atHand,
  );
  assert.match(held.join(), tooLong);
  // The published file's text (over the bound in this store), whatever the Library holds now.
  const published = await problemsOf(
    { live, libraryText: 'short', held: ['f.md'] },
    {
      ...atHand,
      publish: [{ file: 'f.md', path: 'a.md' }],
    },
  );
  assert.match(published.join(), tooLong);
});

const movable = new Map([
  ['a.md', { documentId: HELD, versionId: VERSION, digest: 'digest' }],
]);

it('SP-342 a move without a file needs no workspace file', async () => {
  const moved = {
    ...proposal,
    publish: [{ from: 'a.md', path: 'b.md' }],
    atHand: ['b.md'],
  };

  const problems = await problemsOf({ live: movable }, moved);

  assert.deepEqual(problems, []);
});

it('SP-231 a document at hand that moves without a file counts with the text it had at its earlier path', async () => {
  const moved = {
    ...proposal,
    publish: [{ from: 'a.md', path: 'b.md' }],
    atHand: ['b.md'],
  };

  const problems = await problemsOf(
    { live: movable, libraryTexts: new Map([['a.md', 'x'.repeat(99_000)]]) },
    moved,
  );

  assert.match(
    problems.join(),
    /^atHand: the next step would be given \d+ bytes/,
  );
});

it('SP-61 SP-62 a submission is checked against the workspace’s paths and the Library', async () => {
  const service = checkOver({ held: [] });
  const sound = await service.check(submission, policy, {
    ...proposal,
    title: 'Night',
  });
  assert.deepEqual(sound.ok, true);
  const missing = await service.check(submission, policy, {
    ...proposal,
    passage: { file: 'p.md' },
  });
  assert.ok(!missing.ok);
  assert.match(
    missing.problems.join('; '),
    /p\.md: the workspace has no such file/,
  );
});

it('SP-61 SP-193 a file named with a leading slash or "./" is read at its workspace path', async () => {
  const check = checkOver({});
  for (const file of ['p.md', '/p.md', './p.md']) {
    const texts = await check.readProposalTexts(
      { id: 'step', storyId: STORY },
      { ...proposal, passage: { file } },
    );
    assert.ok(texts.passage.length > 0);
  }
});

it('SP-204 a file that is gone because the story was erased meanwhile reads as erased', async () => {
  // The erasure gave the files other paths after the sealed proposal was read.
  const check = checkOver({ held: ['another-path'], erased: true });
  await assert.rejects(
    check.readProposalTexts(
      { id: 'step', storyId: STORY },
      { ...proposal, passage: { file: 'keeper.md' } },
    ),
    StoryErased,
  );
});

it('SP-174 SP-204 a sealed file that cannot be read fails without its path', async () => {
  await assert.rejects(
    checkOver({ held: [] }).readProposalTexts(
      { id: 'step', storyId: STORY },
      { ...proposal, passage: { file: 'keeper.md' } },
    ),
    (error: Error) => !error.message.includes('keeper'),
  );
});

// The whole refusal of several kinds of problem at once: what is named, in which order, and which
// problems keep the edition from being judged.

const LONG = `${'t'.repeat(198)}.md`;

const document = (documentId: string, text: string) => ({
  documentId,
  versionId: VERSION,
  digest: calculateDigest(text),
});

const library = new Map([
  ['kept.md', document(HELD, 'Kept.')],
  ['other.md', document('00000000-0000-4000-8000-0000000000b3', 'Other.')],
  ['quay', document('00000000-0000-4000-8000-0000000000b4', 'Quay.')],
]);

const workspaceTexts = new Map([
  ['same.md', 'Kept.'],
  ['note.md', 'A note.'],
  ['leak.md', 'The tide turns.'],
  ['moved.md', 'Other.'],
  ['nul.md', 'A\0note.'],
  ['long.md', 'y'.repeat(100_001)],
]);

const entry = (file: string, path: string) => ({ file, path });

/** The refusal of a proposal, over a Library whose documents are long. */
const refusalOf = (input: object) =>
  problemsOf(
    {
      held: [...workspaceTexts.keys()],
      texts: workspaceTexts,
      live: library,
      libraryText: 'z'.repeat(99_000),
    },
    { ...proposal, ...input },
  );

const PASSAGE_ENTRY =
  'this is the passage; the passage is kept by itself and is not published. Remove this entry';
const COPY_OF_KEPT =
  'this text is identical to the Library document kept.md, which stays as it is; publish only new or changed documents, or move it by giving from "kept.md"';
const TITLE = 'the title, the last part of the path';

test('SP-62 SP-293 SP-295 SP-297 SP-298 changes wrong in every way are named together, and the edition is not judged', async () => {
  const problems = await refusalOf({
    options: [{ label: 'Wait' }],
    publish: [
      entry('same.md', 'copy.md'),
      entry('none.md', 'kept.md'),
      entry('note.md', 'new.md'),
      entry('note.md', 'new.md'),
      entry('leak.md', 'other.md'),
      entry('moved.md', 'second.md'),
      entry('note.md', 'quay/inner.md'),
      entry('nul.md', LONG),
    ],
    remove: ['gone.md', 'new.md', 'gone.md'],
    atHand: ['nowhere.md', 'quay'],
  });

  expect(problems).toStrictEqual([
    'options: give 2 to 5 options, or say ends: true if the tale is over',
    'publish.3.path: new.md is published twice',
    'remove.0: there is no document at gone.md',
    'remove.1: new.md is also published',
    'remove.2: gone.md is removed twice',
    'atHand.0: there will be no document at nowhere.md after this publication',
    'publish: quay is a document, so it cannot also be the folder of quay/inner.md',
    `publish.0.path "copy.md": ${COPY_OF_KEPT}`,
    'none.md: the workspace has no such file; the Library already holds kept.md, which stays as it is. Publish it only if you changed it, from a workspace file with its new full text',
    `publish.4.file "leak.md": ${PASSAGE_ENTRY}`,
    'atHand: the next step would be given 199591 bytes (the premise, this passage and the documents at hand) and can take 98304; keep fewer or shorter documents at hand, or shorten the passage',
  ]);
});

test('SP-62 SP-294 a path that is no path is named, and no folder collision with it', async () => {
  const problems = await refusalOf({
    publish: [
      entry('note.md', 'quay/inner.md'),
      entry('none.md', '/x.md'),
      entry('same.md', 'a:b.md'),
    ],
    remove: ['a//b.md'],
    atHand: ['a\\b', 'absent.md'],
  });

  expect(problems).toStrictEqual([
    'publish.1.path "/x.md": must not start or end with "/" or contain an empty part',
    'publish.2.path "a:b.md": must not contain a control character, a backslash or a colon',
    'remove.0 "a//b.md": must not start or end with "/" or contain an empty part',
    'atHand.0 "a\\b": must not contain a control character, a backslash or a colon',
    'atHand.1: there will be no document at absent.md after this publication',
    'none.md: the workspace has no such file',
    `publish.2.path "a:b.md": ${COPY_OF_KEPT}`,
    'atHand: the next step would be given 199589 bytes (the premise, this passage and the documents at hand) and can take 98304; keep fewer or shorter documents at hand, or shorten the passage',
  ]);
});

test('SP-62 SP-294 a missing passage file leaves the edition to be judged', async () => {
  const problems = await refusalOf({
    passage: { file: 'gone.md' },
    publish: [entry('nul.md', 'new.md'), entry('note.md', LONG)],
  });

  expect(problems).toStrictEqual([
    'gone.md: the workspace has no such file',
    `publish.1.path: ${TITLE}: 1..200 characters without NUL`,
  ]);
});

test('SP-62 a missing passage file beside a sound edition is named alone', async () => {
  const problems = await refusalOf({
    passage: { file: 'gone.md' },
    publish: [entry('note.md', 'new.md')],
  });

  expect(problems).toStrictEqual(['gone.md: the workspace has no such file']);
});

test('SP-62 SP-294 a text the edition refuses is named for each file that holds it', async () => {
  const problems = await refusalOf({
    publish: [entry('nul.md', 'new.md'), entry('nul.md', 'more.md')],
  });

  expect(problems).toStrictEqual([
    'publish.0.file: holds a NUL character; write the file again without it',
    'publish.1.file: holds a NUL character; write the file again without it',
  ]);
});

test.each([
  {
    edition: 'refused',
    path: LONG,
    after: [`publish.0.path: ${TITLE}: 1..200 characters without NUL`],
  },
  { edition: 'sound', path: 'new.md', after: [] },
])(
  'SP-62 SP-231 a passage over the bound and an input too large for the next step are named with an edition that is $edition',
  async ({ path, after }) => {
    const problems = await refusalOf({
      passage: { file: 'long.md' },
      publish: [entry('note.md', path)],
      atHand: ['kept.md'],
    });

    expect(problems).toStrictEqual([
      'passage: a passage is at most 100000 characters, and this one is longer',
      ...after,
      'atHand: the next step would be given 200543 bytes (the premise, this passage and the documents at hand) and can take 98304; keep fewer or shorter documents at hand, or shorten the passage',
    ]);
  },
);

/** The problems of what a setup step submits. */
const setupProblems = async (
  given: Case,
  input: object,
): Promise<readonly string[]> => {
  const checked = await checkOver(given).check(
    { ...submission, kind: 'setup' },
    policy,
    input,
  );
  return checked.ok ? [] : checked.problems;
};

/** That many documents, each from a workspace file of its own with a text of its own. */
function documents(count: number) {
  const files = Array.from({ length: count }, (_, i) => `f${String(i)}.md`);
  return {
    held: files,
    texts: new Map(files.map((file) => [file, `Text of ${file}.`])),
    publish: files.map((file) => ({ file, path: `world/${file}` })),
  };
}

const earlier = new Map([
  [
    'old.md',
    { documentId: HELD, versionId: VERSION, digest: calculateDigest('Old.') },
  ],
]);

describe('the submission of a setup', () => {
  const one = documents(1);
  const setup = { publish: one.publish, atHand: ['world/f0.md'] };

  it('SP-359 takes documents and documents at hand', async () => {
    const checked = await checkOver(one).check(
      { ...submission, kind: 'setup' },
      policy,
      setup,
    );
    assert.deepEqual(checked, { ok: true, proposal: setup });
  });

  it.each([
    ['passage', { text: 'The tide turns.' }],
    ['options', [{ label: 'Wait' }, { label: 'Go' }]],
    ['remove', ['old.md']],
  ])('SP-359 refuses %s', async (part, value) => {
    const problems = await setupProblems(one, { ...setup, [part]: value });
    assert.match(problems.join(), new RegExp(part));
  });

  it('SP-380 takes 1 to 64 documents and refuses another number for correction', async () => {
    const of = async (count: number) => {
      const many = documents(count);
      const input = { publish: many.publish, atHand: [] };
      return await setupProblems(many, input);
    };
    assert.deepEqual(await of(1), []);
    assert.deepEqual(await of(64), []);
    for (const count of [0, 65]) {
      const problems = await of(count);
      assert.equal(problems.length, 1);
      assert.match(problems[0] ?? '', /^publish: .*1.*64/);
    }
  });

  it('SP-362 is judged against a Library that holds the submitted documents and nothing else', async () => {
    const library = { ...one, live: earlier };
    // The earlier text under another path is no copy, and its path may become a folder.
    const moved = {
      ...library,
      texts: new Map([['f0.md', 'Old.']]),
    };
    const under = { file: 'f0.md', path: 'old.md/child.md' };
    assert.deepEqual(
      await setupProblems(moved, { publish: [under], atHand: [] }),
      [],
    );
    const kept = await setupProblems(library, {
      ...setup,
      atHand: ['old.md'],
    });
    assert.deepEqual(kept, [
      'atHand.0: there will be no document at old.md after this publication',
    ]);
  });

  it('SP-360 names a missing workspace file without telling of an earlier document', async () => {
    const problems = await setupProblems(
      { held: [], live: earlier },
      { publish: [{ file: 'none.md', path: 'old.md' }], atHand: [] },
    );
    assert.deepEqual(problems, ['none.md: the workspace has no such file']);
  });

  it('SP-362 SP-231 refuses documents at hand that would not fit into the first passage', async () => {
    // A file without a text of its own is over the bound in this store.
    const problems = await setupProblems(
      { held: ['big.md'] },
      {
        publish: [{ file: 'big.md', path: 'a.md' }],
        atHand: ['a.md'],
      },
    );
    assert.equal(problems.length, 1);
    assert.match(
      problems[0] ?? '',
      /^atHand: the first passage would be given \d+ bytes .* can take 98304/,
    );
  });
});

describe('tidying before every other check', () => {
  it('SP-400 SP-401 what is given back to be sealed is the tidied proposal', async () => {
    const checked = await checkOver({ held: [] }).check(submission, policy, {
      ...proposal,
      title: '\0',
      passage: { text: 'a\0b\ud800c' },
      options: [{ label: 'Wa\0it' }, { label: 'Go' }],
    });
    assert.ok(checked.ok, checked.ok ? '' : checked.problems.join('; '));
    assert.deepEqual(checked.proposal, {
      passage: { text: 'ab\ufffdc' },
      options: [{ label: 'Wait' }, { label: 'Go' }],
      publish: [],
      remove: [],
      atHand: [],
    });
  });

  it.each([
    ['passage', { passage: { text: '\0' } }, /^passage/],
    ['label', { options: [{ label: '\0' }, { label: 'Go' }] }, /^options\.0/],
    [
      'long label',
      { options: [{ label: 'x'.repeat(121) }, { label: 'Go' }] },
      /^options\.0\.label/,
    ],
    ['option', { options: [{ label: 'Go' }] }, /^options/],
  ])(
    'SP-62 SP-292 a %s that cannot be used is still refused',
    async (_, input, named) => {
      const problems = await problemsOf({}, { ...proposal, ...input });
      assert.match(problems.join('; '), named);
    },
  );
});

/** A submission as a turn calls it: through the tool's binding, the check and the seal. */
async function submitted(input: object) {
  const sealed: unknown[] = [];
  const check = checkOver({ held: [] });
  const [binding] = await new SubmitTool(check, {
    seal: (_, proposal) => {
      sealed.push(proposal);
      return Promise.resolve(true);
    },
  }).bind({
    attempt: {
      ...submission,
      base: 0,
      mode: 'scripted',
      operationId: 'operation',
      executionRef: 'run',
      startedAt: new Date(0),
      capMicrousd: 1,
    },
    signal: new AbortController().signal,
    own: { collectionId: 'library', edition: 0 },
    references: [],
    skillVersionIds: [],
    filesRead: new Map(),
    nextPolicy: policy,
    mode: 'scripted',
  });
  assert.ok(binding);
  const { outcome } = await binding.invoke(
    { ...proposal, ...input },
    { effectKey: 'turn:e0', signal: new AbortController().signal },
  );
  const [first] = sealed;
  return {
    outcome,
    sealed: first === undefined ? undefined : readSealedProposal(first),
  };
}

const scene = {
  base: '#18232c',
  second: '#49535C',
  light: '#c79b62',
  direction: 'left',
  spread: 'focused',
  haze: 'dense',
  texture: 'rough',
};

const styled = (style: unknown) => ({
  options: [{ label: 'Draw', style }, { label: 'Go' }],
});

it.each([
  ['a number for the scene', { scene: 7 }],
  ['null for the scene', { scene: null }],
  ['a word for the scene', { scene: 'cave' }],
  ['a list for the scene', { scene: [scene] }],
  ['null for every value', { scene: { base: null, direction: null } }],
  ['a number for a style', styled(7)],
  ['null for a style', styled(null)],
  ['lists for values', styled({ tone: [], glow: {}, symbol: 3 })],
])('SP-394 %s refuses no submission', async (_, input) => {
  const made = await submitted(input);
  assert.deepEqual(made.outcome, { kind: 'ok', output: { sealed: true } });
});

it('SP-394 SP-62 missing options still refuse a submission, and only they are named', async () => {
  const { outcome, sealed } = await submitted({ scene: 7, options: [] });
  assert.ok(outcome.kind === 'recoverable');
  assert.match(outcome.detail ?? '', /^options: [^;]*$/);
  assert.equal(sealed, undefined);
});

it('SP-395 an unknown or missing word becomes the first of its list, and an unknown field is left out', async () => {
  const { sealed } = await submitted({
    scene: {
      ...scene,
      direction: 'north',
      haze: 7,
      texture: undefined,
      weather: 'rain',
    },
    options: [
      { label: 'Draw', tone: 'red', style: { tone: 'Red', glow: 'true' } },
      { label: 'Ask', style: { symbol: 'talk', size: 3 } },
      { label: 'Run', style: 'red' },
      { label: 'Go' },
    ],
  });
  assert.deepEqual(sealed?.scene, {
    ...scene,
    direction: 'above',
    haze: 'none',
    texture: 'smooth',
  });
  assert.deepEqual(sealed.options, [
    { label: 'Draw', style: { tone: 'plain', glow: false, symbol: 'none' } },
    { label: 'Ask', style: { tone: 'plain', glow: false, symbol: 'talk' } },
    { label: 'Run' },
    { label: 'Go' },
  ]);
});

const [one, two, three] = ['#111111', '#222222', '#333333'];

it.each([
  [{ base: one }, [one, one, one]],
  [{ base: one, second: 'red', light: three }, [one, one, three]],
  [{ base: 'x', second: two, light: three }, [two, two, three]],
  [{ second: two }, [two, two, two]],
  [{ light: three }, [three, three, three]],
])(
  'SP-396 a missing or unusable color is taken from another: %j',
  async (colors, [base, second, light]) => {
    const { sealed } = await submitted({ scene: colors });
    assert.ok(typeof sealed?.scene === 'object');
    assert.deepEqual(
      [sealed.scene.base, sealed.scene.second, sealed.scene.light],
      [base, second, light],
    );
  },
);

it.each([
  { direction: 'left' },
  { base: '#12345', second: 'teal', light: '#1234567' },
  {},
  'cave',
  7,
  null,
])(
  'SP-396 a scene without a usable color counts as left out: %j',
  async (given) => {
    const { sealed } = await submitted({ scene: given });
    assert.ok(sealed !== undefined && sealed.scene === undefined);
  },
);

it.each(['neutral' as const, scene])(
  'SP-385 SP-396 a sound scene and neutral are sealed as given: %j',
  async (given) => {
    assert.deepEqual((await submitted({ scene: given })).sealed?.scene, given);
  },
);

const { options: offered, ...ending } = { ...proposal, ends: true };

it.each([
  ['no options', ending],
  ['an empty list of options', { ...ending, options: [] }],
])(
  'SP-428 a passage that ends its story is taken with %s',
  async (_, submitting) => {
    assert.deepEqual(await problemsOf({}, submitting), []);
  },
);

it.each([
  ['two options', offered],
  ['one option', offered.slice(0, 1)],
])(
  'SP-429 an end with %s is refused, and both ways out are named',
  async (_, options) => {
    const problems = await problemsOf({}, { ...ending, options });
    expect(problems.join()).toMatch(/leave out.*options/);
    expect(problems.join()).toMatch(/leave out.*ends/);
  },
);

const { options: _none, ...neither } = proposal;

it.each([
  ['no options', neither],
  ['an empty list of options', { ...neither, options: [] }],
  ['no options and another value of ends', { ...neither, ends: false }],
  ['no options and an end written as text', { ...neither, ends: 'true' }],
])(
  'SP-430 SP-431 the refusal of %s names both ways out',
  async (_, submitting) => {
    const problems = await problemsOf({}, submitting);
    expect(problems.join()).toMatch(/\b2\b.*\b5\b/);
    expect(problems.join()).toMatch(/ends/);
  },
);

it.each([false, null, 'true', 1, {}])(
  'SP-431 any other value of ends counts as not given: %j',
  async (ends) => {
    assert.deepEqual(await problemsOf({}, { ...proposal, ends }), []);
  },
);

it('SP-433 a passage that ends its story may leave more than a next step could be given', async () => {
  const live = new Map([
    ['a.md', { documentId: HELD, versionId: VERSION, digest: 'digest' }],
  ]);
  const problems = await problemsOf(
    { live, libraryText: 'x'.repeat(99_000) },
    { ...ending, atHand: ['a.md'] },
  );
  assert.deepEqual(problems, []);
});

it('SP-62 SP-429 an end with options is told of its size in the same answer', async () => {
  const live = new Map([
    ['a.md', { documentId: HELD, versionId: VERSION, digest: 'digest' }],
  ]);
  const problems = await problemsOf(
    { live, libraryText: 'x'.repeat(99_000) },
    { ...ending, options: offered, atHand: ['a.md'] },
  );
  expect(problems.join()).toMatch(/leave out.*ends/);
  assert.ok(problems.length > 1);
});

it.each([
  ['a passage that goes on', { ...proposal, ends: false }, false],
  ['a passage that ends its story', ending, true],
])(
  'SP-440 the sealed proposal of %s names an end only where it ends the story',
  async (_, submitting, isEnding) => {
    const checked = await checkOver({ held: [] }).check(
      submission,
      policy,
      submitting,
    );
    assert.ok(checked.ok);
    assert.equal(Object.hasOwn(checked.proposal, 'ends'), isEnding);
    assert.deepEqual(readSealedProposal(checked.proposal), checked.proposal);
  },
);

describe('the pictures that a passage offers', () => {
  const gate = { place: 1, shape: 'portrait', prompt: 'A stone gate.' };
  const offer = {
    number: 1,
    place: 1,
    shape: 'portrait',
    title: 'Picture',
    description: 'Picture',
    prompt: 'A stone gate.',
  };
  const sealedOf = async (input: object, given: Case = {}) => {
    const checked = await checkOver({ held: [], ...given }).check(
      submission,
      policy,
      input,
    );
    assert.ok(checked.ok, JSON.stringify(checked));
    return checked.proposal;
  };

  it('SP-417 whatever stands in pictures, the passage is sealed, and one without a usable offer says nothing of pictures', async () => {
    for (const pictures of [
      undefined,
      null,
      7,
      'a gate',
      {},
      [null, 7, { title: 'No prompt' }, { prompt: ' ' }],
    ]) {
      const sealed = await sealedOf({ ...proposal, pictures });
      assert.ok(!('pictures' in sealed), JSON.stringify(pictures));
    }
    assert.deepEqual(
      await problemsOf({}, { ...proposal, options: [], pictures: 'x' }),
      await problemsOf({}, { ...proposal, options: [] }),
    );
  });

  it('SP-442 the usable offers are sealed with the proposal, each place counted in the paragraphs of the text', async () => {
    const pictures = [{ ...gate, place: 99, mood: 'calm' }, gate];
    const text = 'One.\nStill one.\n\nTwo.';
    const sealed = await sealedOf({
      ...proposal,
      passage: { text },
      pictures,
    });
    assert.ok('passage' in sealed);
    assert.deepEqual(sealed.pictures, [
      { ...offer, place: 2 },
      { ...offer, number: 2 },
    ]);
    assert.deepEqual(readSealedProposal(sealed), sealed);
  });

  it('SP-442 the offers of a passage given as a file count its paragraphs, and an ending passage offers too', async () => {
    const sealed = await sealedOf(
      {
        ...proposal,
        passage: { file: 'p.md' },
        options: [],
        ends: true,
        pictures: [{ prompt: 'A stone gate.', shape: 'portrait' }],
      },
      { held: ['p.md'], texts: new Map([['p.md', 'A.\n\nB.\n\nC.']]) },
    );
    assert.ok('passage' in sealed);
    assert.deepEqual(sealed.pictures, [{ ...offer, place: 3 }]);
  });

  it('SP-442 nothing of pictures is sealed where the Storyteller was not told of the field', async () => {
    const checked = await checkOver({ held: [] }).check(
      { ...submission, toldOfPictures: false },
      policy,
      { ...proposal, pictures: [gate] },
    );
    assert.ok(checked.ok);
    assert.ok(!('pictures' in checked.proposal));
  });
});
