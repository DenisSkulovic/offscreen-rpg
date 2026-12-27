// Specification: what a submission is judged against, and every problem of it that is found before
// the seal (SP-61, SP-62, SP-96, SP-231). Every dependency is a stub.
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
    parts.classes,
    parts.store,
    parts.workspace,
    parts.library,
    parts.managed,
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
      publish: [{ file: 'f.md', path: 'a.md', spoiler: false }],
    },
  );
  assert.match(published.join(), tooLong);
});

it('SP-330 the spoiler bound is told at the check, once the Library would take the changes', async () => {
  const secret = {
    ...proposal,
    publish: [{ file: 'f.md', path: 'a.md', spoiler: true }],
  };
  const held = ['f.md'];
  const past = await problemsOf({ spoilers: 5000, held }, secret);
  assert.match(past.join(), /^spoiler-limit:/);
  const refused = await problemsOf(
    { spoilers: 5000, held },
    { ...secret, remove: ['none.md'] },
  );
  assert.ok(refused.length > 0);
  assert.doesNotMatch(refused.join(), /spoiler-limit/);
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

// The whole refusal of several kinds of problem at once: what is named, in which order, and which
// problems keep the edition and the spoiler bound from being judged.

const LONG = `${'t'.repeat(198)}.md`;
const AT_BOUND = 5000;

const document = (text: string) => ({
  documentId: HELD,
  versionId: VERSION,
  digest: calculateDigest(text),
});

const library = new Map([
  ['kept.md', document('Kept.')],
  ['other.md', document('Other.')],
  ['quay', document('Quay.')],
]);

const workspaceTexts = new Map([
  ['same.md', 'Kept.'],
  ['note.md', 'A note.'],
  ['leak.md', 'The tide turns.'],
  ['moved.md', 'Other.'],
  ['nul.md', 'A\0note.'],
  ['long.md', 'y'.repeat(100_001)],
]);

const entry = (file: string, path: string) => ({ file, path, spoiler: true });

/** The refusal of a proposal, with the Library full of spoilers and its documents long. */
const refusalOf = (input: object) =>
  problemsOf(
    {
      held: [...workspaceTexts.keys()],
      texts: workspaceTexts,
      live: library,
      libraryText: 'z'.repeat(99_000),
      spoilers: AT_BOUND,
    },
    { ...proposal, ...input },
  );

const PASSAGE_ENTRY =
  'this is the passage; the passage is kept by itself and is not published. Remove this entry';
const COPY_OF_KEPT =
  'this text is identical to the Library document kept.md, which stays as it is; publish only new or changed documents';
const SPOILER =
  'spoiler-limit: the Library holds too many spoiler documents; publish new ones with spoiler: false, or remove some that are no longer needed';
const TITLE = 'the title, the last part of the path';

test('SP-62 SP-293 SP-295 SP-297 SP-298 changes wrong in every way are named together, and neither the edition nor the spoiler bound is judged', async () => {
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

test('SP-62 SP-294 a missing passage file and a full Library leave the edition to be judged, and only a sound one is counted', async () => {
  const problems = await refusalOf({
    passage: { file: 'gone.md' },
    publish: [entry('nul.md', 'new.md'), entry('note.md', LONG)],
  });

  expect(problems).toStrictEqual([
    'gone.md: the workspace has no such file',
    `publish.1.path: ${TITLE}: 1..200 characters without NUL`,
  ]);
});

test('SP-62 SP-330 a missing passage file and a sound edition are named with the spoiler bound', async () => {
  const problems = await refusalOf({
    passage: { file: 'gone.md' },
    publish: [entry('note.md', 'new.md')],
  });

  expect(problems).toStrictEqual([
    'gone.md: the workspace has no such file',
    SPOILER,
  ]);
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
    after: `publish.0.path: ${TITLE}: 1..200 characters without NUL`,
  },
  { edition: 'sound', path: 'new.md', after: SPOILER },
])(
  'SP-62 SP-231 SP-330 a passage over the bound and an input too large for the next step are named with an edition that is $edition',
  async ({ path, after }) => {
    const problems = await refusalOf({
      passage: { file: 'long.md' },
      publish: [entry('note.md', path)],
      atHand: ['kept.md'],
    });

    expect(problems).toStrictEqual([
      'passage: a passage is at most 100000 characters, and this one is longer',
      after,
      'atHand: the next step would be given 199776 bytes (the premise, this passage and the documents at hand) and can take 98304; keep fewer or shorter documents at hand, or shorten the passage',
    ]);
  },
);
