// Specification: what a submission is judged against, and every problem of it that is found before
// the seal (SP-61, SP-62, SP-231). Every dependency is a stub.
import assert from 'node:assert/strict';
import { calculateDigest } from '@offscreen/text-versioning';
import { expect, it, test } from 'vitest';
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

const HELD = '00000000-0000-4000-8000-0000000000b1';
const VERSION = '00000000-0000-4000-8000-0000000000b2';

const submission = {
  attemptId: ATTEMPT,
  storyId: STORY,
  stepId: 'step',
  actorId: USER,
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
    'options: Too small: expected array to have >=2 items',
    'publish.3.path: new.md is published twice',
    'remove.0: there is no document at gone.md',
    'remove.1: new.md is also published',
    'remove.2: gone.md is removed twice',
    'atHand.0: there will be no document at nowhere.md after this publication',
    'publish: quay is a document, so it cannot also be the folder of quay/inner.md',
    `publish.0.path "copy.md": ${COPY_OF_KEPT}`,
    'none.md: the workspace has no such file; the Library already holds kept.md, which stays as it is. Publish it only if you changed it, from a workspace file with its new full text',
    `publish.4.file "leak.md": ${PASSAGE_ENTRY}`,
    'atHand: the next step would be given 198824 bytes (the premise, this passage and the documents at hand) and can take 98304; keep fewer or shorter documents at hand, or shorten the passage',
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
    'atHand: the next step would be given 198822 bytes (the premise, this passage and the documents at hand) and can take 98304; keep fewer or shorter documents at hand, or shorten the passage',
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
      'atHand: the next step would be given 199776 bytes (the premise, this passage and the documents at hand) and can take 98304; keep fewer or shorter documents at hand, or shorten the passage',
    ]);
  },
);
