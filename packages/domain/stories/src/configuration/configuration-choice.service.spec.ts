import assert from 'node:assert/strict';
import { test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { alice, id } from '../../test/fixtures/scripted.js';
import { StoryCreationRefused } from '../story/story.errors.js';
import { ConfigurationChoiceService } from './configuration-choice.service.js';

type Pins = ConstructorParameters<typeof ConfigurationChoiceService>[0];
type Sources = ConstructorParameters<typeof ConfigurationChoiceService>[1];

const pin = { profileId: id(1), revisionId: id(2) };

/** Storyteller and Document Collections as this case answers them, and what they were asked. */
function choices(
  answers: {
    selection?: 'selectable' | 'copy-first' | 'not-available';
    hasDefault?: boolean;
    refused?: readonly string[];
  } = {},
) {
  const asked: unknown[][] = [];
  const pins: Pins = {
    findDefault: () => {
      asked.push(['findDefault']);
      return Promise.resolve(
        answers.hasDefault === false
          ? { status: 'unavailable' }
          : {
              status: 'available',
              pin,
              kind: 'builtin',
              builtinKey: 'novelist',
              name: 'Novelist',
              description: '',
              presentation: {},
            },
      );
    },
    requireSelectable: (_, selector, named) => {
      asked.push(['requireSelectable', selector, named]);
      const status = answers.selection ?? 'selectable';
      return Promise.resolve(
        status === 'selectable' ? { status, pin: named } : { status },
      );
    },
  };
  const adopted = (collectionId: string, edition: number) =>
    Promise.resolve(
      answers.refused?.includes(collectionId)
        ? { kind: 'not_available' as const }
        : {
            kind: 'ok' as const,
            pin: { collectionId, edition },
            title: 'Lore',
          },
    );
  const sources: Sources = {
    adoptCurrentEdition: (_, actor, adopterId, collectionId) => {
      asked.push(['current', actor.userId, adopterId, collectionId]);
      return adopted(collectionId, 5);
    },
    requireAdoptableEdition: (_, actor, adopterId, wanted) => {
      asked.push(['exact', actor.userId, adopterId, wanted]);
      const { collectionId, edition } = wanted;
      return adopted(collectionId, edition);
    },
  };
  return { asked, service: new ConfigurationChoiceService(pins, sources) };
}

const STORY = id(20);

/** Runs `work` in a transaction that runs no statement of this package. */
const inTransaction = <T>(
  work: (
    tx: Parameters<ConfigurationChoiceService['choosePin']>[0],
  ) => Promise<T>,
) => scriptedDatabase().db.transaction(work);

test('STY-15 STY-16 STY-80 creation resolves default to the current default pin and each source to its current edition, for the actor', async () => {
  const { asked, service } = choices();
  const result = await inTransaction((tx) =>
    service.resolveCreation(tx, alice, {
      storyId: STORY,
      profile: 'default',
      references: [id(10), id(9)],
    }),
  );
  assert.deepEqual(result, {
    pin,
    references: [
      { collectionId: id(10), edition: 5, alias: 'lore' },
      { collectionId: id(9), edition: 5, alias: 'lore-2' },
    ],
  });
  assert.deepEqual(asked, [
    ['findDefault'],
    ['requireSelectable', 'alice', pin],
    ['current', 'alice', STORY, id(9)],
    ['current', 'alice', STORY, id(10)],
  ]);
});

test('STY-15 a named pin is used as named, without asking for the default', async () => {
  const { asked, service } = choices();
  const named = { profileId: id(3), revisionId: id(4) };
  const result = await inTransaction((tx) =>
    service.resolveCreation(tx, alice, {
      storyId: STORY,
      profile: named,
      references: [],
    }),
  );
  assert.deepEqual(result, { pin: named, references: [] });
  assert.deepEqual(asked, [['requireSelectable', 'alice', named]]);
});

test('STY-5 STY-15 a refused profile of a creation throws its refusal before any source is adopted', async () => {
  const profile = { kind: 'not-available', subject: { kind: 'profile' } };
  for (const [answers, outcome] of [
    [{ hasDefault: false }, profile],
    [{ selection: 'not-available' }, profile],
    [{ selection: 'copy-first' }, { kind: 'copy-first' }],
  ] as const) {
    const { asked, service } = choices(answers);
    await assert.rejects(
      inTransaction((tx) =>
        service.resolveCreation(tx, alice, {
          storyId: STORY,
          profile: 'default',
          references: [id(9)],
        }),
      ),
      (error) => {
        assert.ok(error instanceof StoryCreationRefused);
        assert.deepEqual(error.outcome, outcome);
        return true;
      },
    );
    assert.equal(
      asked.some(([what]) => what === 'current'),
      false,
    );
  }
});

test('STY-5 STY-16 a refused source of a creation is named by its request position, and no later one is adopted', async () => {
  const { asked, service } = choices({ refused: [id(9)] });
  await assert.rejects(
    inTransaction((tx) =>
      service.resolveCreation(tx, alice, {
        storyId: STORY,
        profile: pin,
        references: [id(10), id(9)],
      }),
    ),
    (error) => {
      assert.ok(error instanceof StoryCreationRefused);
      assert.deepEqual(error.outcome, {
        kind: 'not-available',
        subject: { kind: 'reference', position: 1 },
      });
      return true;
    },
  );
  assert.deepEqual(asked.slice(1), [['current', 'alice', STORY, id(9)]]);
});

test('STY-19 a save that names no pin, or the current one, keeps it without a recheck', async () => {
  const { asked, service } = choices({ selection: 'not-available' });
  for (const named of [undefined, { ...pin }]) {
    assert.deepEqual(
      await inTransaction((tx) => service.choosePin(tx, alice, named, pin)),
      pin,
    );
  }
  assert.deepEqual(asked, []);
});

test('STY-15 STY-19 a save that changes the profile or its revision needs current eligibility', async () => {
  for (const named of [
    { ...pin, profileId: id(3) },
    { ...pin, revisionId: id(3) },
  ]) {
    for (const [selection, outcome] of [
      ['selectable', named],
      ['copy-first', { kind: 'copy-first' }],
      ['not-available', { kind: 'not-available' }],
    ] as const) {
      const { asked, service } = choices({ selection });
      assert.deepEqual(
        await inTransaction((tx) => service.choosePin(tx, alice, named, pin)),
        outcome,
      );
      assert.deepEqual(asked, [['requireSelectable', 'alice', named]]);
    }
  }
});

test('STY-45 STY-80 a carried reference is not rechecked, and a changed one is admitted at the edition named', async () => {
  const { asked, service } = choices();
  const result = await inTransaction((tx) =>
    service.resolveReferences(
      tx,
      alice,
      {
        storyId: STORY,
        references: [
          { collectionId: id(9), edition: 3 },
          { collectionId: id(10), edition: 2 },
        ],
      },
      new Map([
        [id(9), { edition: 3, alias: 'the-bell' }],
        [id(10), { edition: 1, alias: 'old' }],
      ]),
    ),
  );
  assert.deepEqual(result, [
    { collectionId: id(9), edition: 3, alias: 'the-bell' },
    { collectionId: id(10), edition: 2, alias: 'lore' },
  ]);
  assert.deepEqual(asked, [
    ['exact', 'alice', STORY, { collectionId: id(10), edition: 2 }],
  ]);
});

test('STY-5 STY-45 a reference that is not carried needs the right to its source, and the first one refused is named by its position', async () => {
  const { service } = choices({ refused: [id(10)] });
  assert.deepEqual(
    await inTransaction((tx) =>
      service.resolveReferences(
        tx,
        alice,
        {
          storyId: STORY,
          references: [
            { collectionId: id(9), edition: 3 },
            { collectionId: id(10), edition: 2 },
          ],
        },
        new Map(),
      ),
    ),
    { unavailableAt: 1 },
  );
});
