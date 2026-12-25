// Specification: what a submission is judged against, and every problem of it that is found before
// the seal (SP-61, SP-62, SP-96, SP-231). Every dependency is a stub.
import assert from 'node:assert/strict';
import { it } from 'vitest';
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
    parts.records,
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

it('SP-235 a check reads the captured configuration once, and only for a proposal it can judge', async () => {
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

it('SP-62 SP-96 the spoiler bound is told at the check, once the Library would take the changes', async () => {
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

it('SP-61 SP-194 a file named with a leading slash or "./" is read at its workspace path', async () => {
  const check = checkOver({});
  for (const file of ['p.md', '/p.md', './p.md']) {
    const texts = await check.readProposalTexts(
      { id: 'step', storyId: STORY },
      { ...proposal, passage: { file } },
    );
    assert.ok(texts.passage.length > 0);
  }
});
