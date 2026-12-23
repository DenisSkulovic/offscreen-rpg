// Specification: what publishing a sealed attempt reads, writes and refuses (SP-80, SP-81, SP-85,
// SP-96, SP-164, SP-194, SP-204). Every dependency is a stub; the ending of the attempt itself is
// AttemptService's and the SQL is proved in publication.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createTextStore } from '@offscreen/text-versioning/store';
import type { StepRow, PublishOutcome } from '../../attempts/attempt.types.js';
import type { LiveDocument } from '../../library/library.types.js';
import { PASSAGE_UNITS } from '../../schemas/proposal.schema.js';
import { StoryErased } from '../../story/story-play.errors.js';
import type { PublicationRepository } from './publication.repository.js';
import { PublicationService } from './publication.service.js';
import {
  ATTEMPT,
  NOW,
  OPERATION,
  STORY,
  USER,
} from '../../../test/fixtures/illustration-fixtures.js';

const texts = createTextStore();
const LIBRARY = '00000000-0000-4000-8000-0000000000a4';

const proposal = {
  title: 'Night',
  passage: { text: 'The tide turns.' },
  options: [{ label: 'Wait' }, { label: 'Go' }],
  publish: [],
  remove: [],
  atHand: [],
};

const sealedRow = (over: Partial<StepRow['attempt']> = {}): StepRow => ({
  attempt: {
    id: ATTEMPT,
    storyId: STORY,
    stepId: 'step',
    number: 1,
    state: 'sealed',
    actorId: USER,
    operationId: OPERATION,
    executionRef: 'run-1',
    capMicrousd: 500,
    startDeadline: NOW.toISOString(),
    startedAt: NOW.toISOString(),
    cancelRequestedAt: null,
    failureReason: null,
    proposal,
    recoveryExaminedAt: NOW.toISOString(),
    createdAt: NOW.toISOString(),
    updatedAt: NOW.toISOString(),
    ...over,
  },
  step: {
    id: 'step',
    storyId: STORY,
    base: 0,
    kind: 'opening',
    configurationRevision: 1,
    capture: {
      libraryId: LIBRARY,
      profile: {
        profileId: 'profile',
        revision: 4,
        instructions: 'Narrate.',
        skillVersionIds: [],
      },
      direction: 'A lighthouse.',
      references: [],
    },
    publishedPassage: null,
    createdAt: NOW.toISOString(),
  },
});

type Managed = ConstructorParameters<typeof PublicationService>[4];

interface Case {
  readonly row?: StepRow;
  readonly locked?: StepRow;
  readonly erased?: boolean;
  readonly spoilers?: number;
  readonly files?: Error;
  readonly fileState?: 'erased' | 'missing' | 'corrupt' | 'present';
  readonly noRevision?: boolean;
  readonly publishedGone?: boolean;
  readonly live?: Map<string, LiveDocument>;
  readonly commit?: Awaited<ReturnType<Managed['commitEdition']>>;
  readonly undeliverable?: Error;
  readonly libraryText?: string;
}

const TALLY = { toolCalls: 2, refusedCalls: 1 };

/** Publishes once: the attempt's end is a stub that delivers, as AttemptService would. */
async function publish(given: Case = {}) {
  const saved: unknown[] = [];
  const classed: unknown[] = [];
  const committed: unknown[] = [];
  const tallies: unknown[] = [];
  const row = given.row ?? sealedRow();
  const { db } = scriptedDatabase();
  const records: Pick<PublicationRepository, keyof PublicationRepository> = {
    findSealed: () => Promise.resolve(row),
    findFileTextId: (_stepId: string, path: string) =>
      Promise.resolve(given.noRevision ? undefined : `file ${path}`),
    savePassage: (_tx, passage) => {
      saved.push(passage);
      return Promise.resolve();
    },
    findPassage: (_tx: unknown, _storyId: string, number: number) =>
      Promise.resolve(
        number === 1
          ? { number: 1, title: 'Night', textId: 'published' }
          : undefined,
      ),
    countSpoilers: () => Promise.resolve(given.spoilers ?? 0),
    saveDocumentClasses: (_tx, classes) =>
      Promise.resolve(void classed.push(...classes)),
  };
  const store: ConstructorParameters<typeof PublicationService>[2] = {
    prepareText: (content: string) => texts.prepareText(content),
    isScopeErased: () => Promise.resolve(given.erased ?? false),
    putTexts: () => Promise.resolve({ erased: false, ids: ['passage-text'] }),
    readTexts: (_tx: unknown, _storyId: string, ids: readonly string[]) => {
      if (ids[0] === 'published') {
        return Promise.resolve(
          ids.map((id) =>
            given.publishedGone
              ? { id, state: 'erased' }
              : { id, state: 'present', text: 'Fog.' },
          ),
        );
      }
      if (given.files !== undefined) {
        return Promise.reject(given.files);
      }
      const state = given.fileState ?? 'present';
      return Promise.resolve(
        ids.map((id) => ({
          id,
          state,
          ...(state === 'present' && {
            text: 'x'.repeat(PASSAGE_UNITS + 1),
          }),
        })),
      );
    },
  };
  let delivered: unknown;
  const service = new PublicationService(
    {
      publishSealed: async (_id, _execution, deliver, tally) => {
        tallies.push(tally);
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
    records,
    store,
    {
      listLive: () => Promise.resolve(given.live ?? new Map()),
      readText: () => Promise.resolve(given.libraryText ?? ''),
    },
    {
      getEdition: () =>
        Promise.resolve({
          kind: 'ok',
          edition: 3,
          title: 'Library',
          createdAt: NOW.toISOString(),
        }),
      commitEdition: (_tx, manager, prepared) => {
        committed.push([manager, prepared]);
        return Promise.resolve(
          given.commit ?? { kind: 'no-op', edition: 3, replayed: false },
        );
      },
    },
    {
      inTransaction: (work) => db.transaction(work),
      readConfiguration: () =>
        Promise.resolve({
          storyId: STORY,
          configurationRevision: 1,
          storytellerPrompt: 'Narrate.',
          profile: {
            profileId: 'profile',
            revision: 4,
            revisionId: 'revision',
            skillVersionIds: [],
          },
          libraryId: LIBRARY,
          direction: 'A lighthouse.',
          references: [],
        }),
    },
  );
  const outcome = await service
    .publish(ATTEMPT, 'run-1', TALLY)
    .catch((error: unknown) => error);
  return {
    outcome,
    saved,
    classed,
    committed,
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

it('SP-204 nothing is written for a story that was erased, before or under the lock', async () => {
  const under = await publish({ erased: true });
  assert.ok(under.outcome instanceof Error);
  assert.equal(under.outcome.name, 'PublicationCancelled');
  const before = await publish({
    row: sealedRow({ proposal: { ...proposal, passage: { file: 'p.md' } } }),
    files: new StoryErased(STORY),
  });
  assert.deepEqual(before.outcome, { state: 'cancelled' });
  assert.deepEqual([...under.saved, ...before.saved], []);
});

it('SP-194 a passage given inline is not read from the store', async () => {
  const { delivered } = await publish({ files: new Error('read the store') });
  assert.notEqual(delivered(), undefined);
});

it('SP-194 a passage file over the length limit is refused before the attempt is ended', async () => {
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
  });
  assert.deepEqual(outcome, { state: 'cancelled' });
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

it('SP-61 SP-62 a submission is checked against the workspace’s paths and the Library', async () => {
  const { service } = await publish();
  const attempt = {
    attemptId: ATTEMPT,
    storyId: STORY,
    stepId: 'step',
    actorId: USER,
  };
  const policy = { steps: 1, toolCalls: 1, tokens: 1 };
  const paths = () => Promise.resolve([]);
  const sound = await service.check(attempt, policy, paths, {
    ...proposal,
    title: 'Night',
  });
  assert.deepEqual(sound.ok, true);
  const missing = await service.check(attempt, policy, paths, {
    ...proposal,
    passage: { file: 'p.md' },
  });
  assert.ok(!missing.ok);
  assert.match(
    missing.problems.join('; '),
    /p\.md: the workspace has no such file/,
  );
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

it('SP-96 a publication past the spoiler bound, found under the lock, commits nothing', async () => {
  const { outcome, committed, saved } = await publish({
    row: publishing('secret.md'),
    spoilers: 5000,
  });
  assert.match(failure(outcome), /spoiler-limit/);
  assert.deepEqual([...committed, ...saved], []);
});

it('SP-81 a Library edition that was not committed saves no passage', async () => {
  const { outcome, saved, classed } = await publish({
    commit: { kind: 'conflict', reason: 'base-edition' },
  });
  assert.match(failure(outcome), /Library edition not committed: conflict/);
  assert.deepEqual([...saved, ...classed], []);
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

const submission = {
  attemptId: ATTEMPT,
  storyId: STORY,
  stepId: 'step',
  actorId: USER,
};
const policy = { steps: 1, toolCalls: 1, tokens: 1 };
const noPaths = (): Promise<string[]> => Promise.resolve([]);

const problemsOf = async (
  given: Case,
  input: object,
  paths = noPaths,
): Promise<readonly string[]> => {
  const { service } = await publish(given);
  const checked = await service.check(submission, policy, paths, input);
  return checked.ok ? [] : checked.problems;
};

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
    { live, libraryText: 'short' },
    {
      ...atHand,
      publish: [{ file: 'f.md', path: 'a.md', spoiler: false }],
    },
    () => Promise.resolve(['f.md']),
  );
  assert.match(published.join(), tooLong);
});

it('SP-62 SP-96 the spoiler bound is told at the check, once the Library would take the changes', async () => {
  const secret = {
    ...proposal,
    publish: [{ file: 'f.md', path: 'a.md', spoiler: true }],
  };
  const paths = () => Promise.resolve(['f.md']);
  const past = await problemsOf({ spoilers: 5000 }, secret, paths);
  assert.match(past.join(), /^spoiler-limit:/);
  const refused = await problemsOf(
    { spoilers: 5000 },
    { ...secret, remove: ['none.md'] },
    paths,
  );
  assert.ok(refused.length > 0);
  assert.doesNotMatch(refused.join(), /spoiler-limit/);
});
