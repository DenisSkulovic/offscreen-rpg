// Specification: what publishing a sealed attempt reads, writes and refuses (SP-80, SP-81, SP-85,
// SP-96, SP-164, SP-193, SP-204). Every dependency is a stub; the ending of the attempt itself is
// AttemptService's and the SQL is proved in publication.integration.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { PublishOutcome } from '../../attempts/attempt.types.js';
import { StoryErased } from '../../story/story-play.errors.js';
import { PublicationService } from './publication.service.js';
import { SubmissionCheckService } from './submission-check.service.js';
import {
  ATTEMPT,
  STORY,
} from '../../../test/fixtures/illustration-fixtures.js';
import {
  LIBRARY,
  proposal,
  sealedRow,
  stubbed,
  type Case,
} from '../../../test/fixtures/publication-stubs.js';

const TALLY = { toolCalls: 2, refusedCalls: 1 };

/**
 * Publishes once: the attempt's end is a stub that delivers, as AttemptService would, or answers
 * `ended` without delivering, as it does for a row it finds ended.
 */
async function publish(given: Case = {}, ended?: PublishOutcome) {
  const tallies: unknown[] = [];
  const parts = stubbed(given);
  const { saved, classed, committed, captured, row, db } = parts;
  let delivered: unknown;
  const service = new PublicationService(
    {
      publishSealed: async (_id, _execution, deliver, tally) => {
        tallies.push(tally);
        if (ended !== undefined) {
          return ended;
        }
        delivered = await db.transaction((tx) =>
          deliver(tx, given.locked ?? row, () =>
            given.undeliverable === undefined
              ? Promise.resolve()
              : Promise.reject(given.undeliverable),
          ),
        );
        const outcome: PublishOutcome = { state: 'published', passage: 1 };
        return outcome;
      },
    },
    parts.records,
    parts.store,
    new SubmissionCheckService(
      parts.records,
      parts.store,
      parts.workspace,
      parts.library,
      parts.managed,
      parts.access,
    ),
    parts.managed,
    parts.access,
  );
  const outcome = await service
    .publish(ATTEMPT, 'run-1', TALLY)
    .catch((error: unknown) => error);
  return {
    outcome,
    saved,
    classed,
    committed,
    captured,
    tallies,
    delivered: () => delivered,
    service,
  };
}

const failure = (outcome: unknown) => {
  assert.ok(outcome instanceof Error);
  return outcome.message;
};

it('SP-80 SP-81 SP-83 a sealed proposal becomes the next passage of its story, with the Library edition', async () => {
  const { saved, delivered } = await publish();
  assert.equal(delivered(), 1);
  assert.deepEqual(saved, [
    {
      storyId: STORY,
      number: 1,
      title: 'Night',
      textId: 'passage-text',
      options: proposal.options,
      profileRevision: 4,
      libraryEdition: 3,
      atHand: [],
      stepId: 'step',
    },
  ]);
});

it('SP-234 publishing does not read the captured configuration', async () => {
  const { captured, saved } = await publish();
  assert.equal(saved.length, 1);
  assert.equal(captured.count, 0);
});

it('SP-204 nothing is written for a story that was erased, before or under the lock', async () => {
  const under = await publish({ erased: true });
  assert.ok(under.outcome instanceof Error);
  assert.equal(under.outcome.name, 'PublicationCancelled');
  const before = await publish({
    row: sealedRow({ proposal: { ...proposal, passage: { file: 'p.md' } } }),
    files: new StoryErased(STORY),
    erased: true,
  });
  assert.ok(before.outcome instanceof Error);
  assert.equal(before.outcome.name, 'PublicationCancelled');
  assert.deepEqual([...under.saved, ...before.saved], []);
});

it('SP-193 a passage given inline is not read from the store', async () => {
  const { delivered } = await publish({ files: new Error('read the store') });
  assert.notEqual(delivered(), undefined);
});

it('SP-193 a passage file over the length limit is refused before the attempt is ended', async () => {
  const { outcome, delivered } = await publish({
    row: sealedRow({ proposal: { ...proposal, passage: { file: 'p.md' } } }),
  });
  assert.match(failure(outcome), /passage length limit/);
  assert.equal(delivered(), undefined);
});

it('SP-82 a proposal that does not parse, or was not sealed when its texts were read, is an error', async () => {
  for (const given of [
    { row: sealedRow({ proposal: {} }) },
    { row: sealedRow({ state: 'running' }), locked: sealedRow() },
  ]) {
    const { outcome, saved } = await publish(given);
    assert.match(failure(outcome), /the sealed proposal does not parse/);
    assert.deepEqual(saved, []);
  }
});

it('SP-54 a published passage of the story is read for the tool', async () => {
  const { service } = await publish();
  assert.deepEqual(await service.readPublished(STORY, 1), {
    number: 1,
    title: 'Night',
    text: 'Fog.',
  });
  assert.equal(await service.readPublished(STORY, 2), undefined);
  const gone = await publish({ publishedGone: true });
  assert.equal(await gone.service.readPublished(STORY, 1), undefined);
});

const fromFile = () =>
  sealedRow({ proposal: { ...proposal, passage: { file: 'p.md' } } });

it('SP-204 a sealed file of an erased story cancels the publication', async () => {
  const { outcome, delivered } = await publish({
    row: fromFile(),
    fileState: 'erased',
    erased: true,
  });
  assert.ok(outcome instanceof Error);
  assert.equal(outcome.name, 'PublicationCancelled');
  assert.equal(delivered(), undefined);
});

it('SP-164 a sealed file with no revision or an unreadable text is an error', async () => {
  for (const given of [
    { noRevision: true },
    { fileState: 'missing' },
    { fileState: 'corrupt' },
  ] as const) {
    const { outcome } = await publish({ row: fromFile(), ...given });
    assert.match(
      failure(outcome),
      /sealed proposal file p\.md is not readable/,
    );
  }
});

const publishing = (...paths: string[]) =>
  sealedRow({
    proposal: {
      ...proposal,
      publish: paths.map((path) => ({
        file: path,
        path,
        // SP-63: one the Storyteller does not mark is spoiler-sensitive.
        ...(path !== 'unmarked.md' && { spoiler: path !== 'open.md' }),
      })),
    },
  });

const HELD = '00000000-0000-4000-8000-0000000000b1';
const VERSION = '00000000-0000-4000-8000-0000000000b2';

const changedDocument = (documentId: string, path: string) => ({
  documentId,
  path,
  kind: 'create' as const,
  versionId: `version of ${documentId}`,
  contentChanged: true,
});

it('SP-63 SP-96 SP-81 the documents a publication created are classed, one it revised is not', async () => {
  const { classed, saved, outcome } = await publish({
    row: publishing('open.md', 'secret.md', 'unmarked.md', 'held.md'),
    held: ['open.md', 'secret.md', 'unmarked.md', 'held.md'],
    fileState: 'present',
    live: new Map([
      ['held.md', { documentId: HELD, versionId: VERSION, digest: 'digest' }],
    ]),
    commit: {
      kind: 'committed',
      edition: 4,
      changed: [
        changedDocument('open', 'open.md'),
        changedDocument('secret', 'secret.md'),
        changedDocument('unmarked', 'unmarked.md'),
        changedDocument(HELD, 'held.md'),
      ],
      removed: [],
      replayed: false,
    },
  });
  assert.deepEqual(outcome, { state: 'published', passage: 1 });
  assert.deepEqual(classed, [
    { libraryId: LIBRARY, documentId: 'open', class: 'ordinary' },
    { libraryId: LIBRARY, documentId: 'secret', class: 'spoiler_sensitive' },
    {
      libraryId: LIBRARY,
      documentId: 'unmarked',
      class: 'spoiler_sensitive',
    },
  ]);
  assert.equal(Reflect.get(Object(saved[0]), 'libraryEdition'), 4);
});

it('SP-330 a publication past the spoiler bound, found under the lock, commits nothing', async () => {
  const { outcome, committed, saved } = await publish({
    row: publishing('secret.md'),
    held: ['secret.md'],
    spoilers: 5000,
  });
  assert.match(failure(outcome), /spoiler-limit/);
  assert.deepEqual([...committed, ...saved], []);
});

it('SP-81 a Library edition that was not committed saves no passage', async () => {
  const { outcome, saved, classed } = await publish({
    commit: { kind: 'conflict', reason: 'base_edition' },
  });
  assert.match(failure(outcome), /Library edition not committed: conflict/);
  assert.deepEqual([...saved, ...classed], []);
});

it('SP-81 a sealed change the Library refuses commits no edition and saves no passage', async () => {
  const { outcome, committed, saved, classed } = await publish({
    row: publishing('../outside.md'),
    held: ['../outside.md'],
  });
  assert.match(failure(outcome), /proposal edition refused/);
  assert.deepEqual([...committed, ...saved, ...classed], []);
});

it('SP-80 SP-81 an attempt that may not be delivered writes nothing', async () => {
  const refusal = new Error('the attempt was cancelled');
  const { outcome, committed, saved } = await publish({
    undeliverable: refusal,
  });
  assert.equal(outcome, refusal);
  assert.deepEqual([...committed, ...saved], []);
});

it('SP-80 SP-231 a passage is numbered one past its base and keeps its documents at hand', async () => {
  const row = sealedRow({ proposal: { ...proposal, atHand: ['a.md'] } });
  const { saved, committed, tallies } = await publish({
    row: { ...row, step: { ...row.step, base: 4 } },
  });
  assert.equal(Reflect.get(Object(saved[0]), 'number'), 5);
  assert.deepEqual(Reflect.get(Object(saved[0]), 'atHand'), ['a.md']);
  // The edition is built on the one the Library stands at, and the run's calls are counted.
  assert.match(JSON.stringify(committed), /"baseEdition":3\b/);
  assert.deepEqual(tallies, [TALLY]);
});

it('SP-257 SP-204 when erasure ends the attempt before its texts are read, the answer is the locked row’s', async () => {
  const ended = { state: 'refused', foundEnded: true } as const;
  const { outcome, tallies } = await publish(
    { row: fromFile(), files: new StoryErased(STORY), erased: true },
    ended,
  );
  assert.deepEqual(outcome, ended);
  assert.deepEqual(tallies, [TALLY]);
});
