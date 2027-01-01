import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement as ScriptedFact,
  type ScriptedAnswer,
} from '@offscreen/db/testing';
import { createDocumentCollectionServices } from '@offscreen/document-collections';
import { createStorytellerServices } from '@offscreen/storyteller';
import {
  adoptable,
  alice,
  carried,
  carriedReference,
  chosen,
  current,
  currentProfile,
  defaultHead,
  id,
  member,
  noRole,
  profileRoot,
  root,
  save,
  selectable,
  steps,
  storyId,
  unused,
} from '../../test/fixtures/scripted.js';
import {
  story,
  storyConfiguration,
  storyConfigurationReference,
} from '../db/stories.table.js';
import { MemberRepository } from '../members/member.repository.js';
import { ReceiptRepository } from '../receipts/receipt.repository.js';
import { RequestReceiptService } from '../receipts/request-receipt.service.js';
import { StoryRepository } from '../story/story.repository.js';
import { ConfigurationChoiceService } from './configuration-choice.service.js';
import { ConfigurationRepository } from './configuration.repository.js';
import { ConfigurationService } from './configuration.service.js';

const stories = new StoryRepository();
const service = new ConfigurationService(
  new RequestReceiptService(
    new ReceiptRepository(),
    stories,
    new MemberRepository(),
  ),
  new ConfigurationChoiceService(
    createStorytellerServices().pins,
    createDocumentCollectionServices().adoption,
  ),
  new ConfigurationRepository(),
  stories,
);

/** The save up to the receipt it writes. */
const saving = (written: ScriptedAnswer) =>
  scriptedDatabase([
    ...current,
    carriedReference,
    {
      statement: 'insert into "story_configuration"',
      values: [storyId, 2, id(4), id(5), '"Begin."', 'Like a pirate.'],
      times: 1,
    },
    {
      statement: 'insert into "story_configuration_reference"',
      values: [storyId, 2, carried.collectionId, carried.edition, 'the-bell'],
      times: 1,
    },
    { statement: 'update "story"', values: [2, storyId], times: 1 },
    {
      statement: 'insert into "story_receipt"',
      values: ['alice', 'k', 'save-configuration', storyId, 2],
      answer: written,
    },
  ]);

test('STY-10 STY-18 a save that names no profile appends the next revision with the same pin and storyteller prompt', async () => {
  assert.deepEqual(await service.save(saving([{ key: 'k' }]).db, alice, save), {
    kind: 'saved',
    storyId,
    configurationRevision: 2,
    replayed: false,
  });
});

test('STY-18 STY-41 a save writes the revision, then the current pointer, then the receipt, in one transaction', async () => {
  const { db, statements } = saving([{ key: 'k' }]);
  await service.save(db, alice, save);
  assert.deepEqual(steps(statements), [
    'begin',
    'select story for no key update',
    'select story_member for share',
    'select story_receipt',
    'select story_configuration',
    'select story_configuration_reference',
    'insert story_configuration',
    'insert story_configuration_reference',
    'update story',
    'insert story_receipt',
    'commit',
  ]);
});

test('STY-29 STY-30 STY-73 the receipt of a save keeps the fingerprint of the whole request and no word of it, so its repeat replays and writes nothing', async () => {
  const request = { ...save, profilePin: chosen };
  const first = scriptedDatabase([
    ...current,
    ...selectable,
    carriedReference,
    { statement: 'insert into "story_configuration"' },
    { statement: 'insert into "story_configuration_reference"' },
    { statement: 'update "story"' },
    { statement: 'insert into "story_receipt"', answer: [{ key: 'k' }] },
  ]);
  await service.save(first.db, alice, request);
  const written = first.statements.at(-2)?.values ?? [];
  // `printf '%s' '<text>' | sha256sum` of this canonical text, on one line:
  // {"action":"save-configuration","actor":"alice","input":{"expectedRevision":1,
  // "profilePin":{"profileId":"00000000-0000-4000-8000-000000000007","revisionId":"00000000-0000-4000-8000-000000000008"},
  // "storyId":"00000000-0000-4000-8000-000000000001"},"v":2}
  const digest =
    'bc3b5334e5d5775829a0ea2efbfdfa3520c9bc4d9c6725616cb31ae14a2abdd9';
  assert.deepEqual(written, [
    'alice',
    'k',
    'save-configuration',
    digest,
    storyId,
    2,
  ]);
  const repeat = scriptedDatabase([
    root(2),
    current[1] ?? member('alice'),
    {
      statement: 'from "story_receipt"',
      answer: [
        {
          digest,
          storyId,
          resultConfigurationRevision: 2,
        },
      ],
    },
  ]);
  assert.deepEqual(await service.save(repeat.db, alice, request), {
    kind: 'saved',
    storyId,
    configurationRevision: 2,
    replayed: true,
  });
});

test('STY-18 STY-32 STY-44 a save that is not admitted answers why and writes nothing', async () => {
  for (const [facts, outcome] of [
    [[root()], { kind: 'not-available' }],
    [[root(1), member('alice')], { kind: 'not-available' }],
    [
      [root(1), member('alice', [false, true, true])],
      { kind: 'not-available' },
    ],
    [
      [root(3), current[1] ?? member('alice'), unused('save-configuration')],
      { kind: 'stale-revision', currentRevision: 3 },
    ],
  ] as const) {
    assert.deepEqual(
      await service.save(scriptedDatabase(facts).db, alice, save),
      outcome,
    );
  }
});

test('STY-52 Idempotency: a save whose key a concurrent save took conflicts and rolls back; a lost connection is no refusal', async () => {
  const taken = saving([]);
  assert.deepEqual(await service.save(taken.db, alice, save), {
    kind: 'operation-conflict',
  });
  assert.equal(taken.statements.at(-1)?.text, 'rollback');
  const lost = new Error('connection lost');
  await assert.rejects(
    service.save(saving(lost).db, alice, save),
    (error: Error) => error.cause === lost,
  );
});

test('STY-58 a story without its current configuration is an integrity failure', async () => {
  const { db } = scriptedDatabase([
    ...current.slice(0, 3),
    { statement: 'from "story_configuration" where', values: [storyId, 1] },
  ]);
  await assert.rejects(service.save(db, alice, save), {
    message: 'story has no current configuration',
  });
});

test('STY-19 STY-44 Configuration revisions: a changed profile that is not eligible refuses the save', async () => {
  for (const [facts, kind] of [
    [[profileRoot()], 'not-available'],
    [[profileRoot('custom'), noRole], 'copy-first'],
  ] as const) {
    // A write is none of these statements, so it would be refused.
    const { db } = scriptedDatabase([...current, ...facts]);
    assert.deepEqual(
      await service.save(db, alice, { ...save, profilePin: chosen }),
      { kind },
    );
  }
});

test('STY-10 STY-45 STY-56 Configuration revisions: a save with another profile drops the storyteller prompt and carries the Story Prompt and the references forward without asking a collection', async () => {
  const { db } = scriptedDatabase([
    ...current,
    ...selectable,
    carriedReference,
    {
      statement: 'insert into "story_configuration"',
      values: [
        storyId,
        2,
        chosen.profileId,
        chosen.revisionId,
        '"Begin."',
        null,
      ],
      times: 1,
    },
    {
      statement: 'insert into "story_configuration_reference"',
      values: [storyId, 2, carried.collectionId, carried.edition, 'the-bell'],
    },
    { statement: 'update "story"', values: [2, storyId] },
    { statement: 'insert into "story_receipt"', answer: [{ key: 'k' }] },
  ]);
  const result = await service.save(db, alice, {
    ...save,
    profilePin: chosen,
  });
  assert.equal(result.kind, 'saved');
});

test('STY-10 a save with a newer revision of the same profile keeps the storyteller prompt', async () => {
  const { db } = scriptedDatabase([
    ...current.slice(0, 3),
    currentProfile(chosen.profileId, id(5)),
    ...selectable,
    carriedReference,
    {
      statement: 'insert into "story_configuration"',
      values: [2, chosen.profileId, chosen.revisionId, 'Like a pirate.'],
    },
    { statement: 'insert into "story_configuration_reference"' },
    { statement: 'update "story"', values: [2, storyId] },
    { statement: 'insert into "story_receipt"', answer: [{ key: 'k' }] },
  ]);
  const result = await service.save(db, alice, {
    ...save,
    profilePin: chosen,
  });
  assert.equal(result.kind, 'saved');
});

test('STY-47 STY-62 a save by a malformed actor is invalid input before any query', async () => {
  const { db, statements } = scriptedDatabase();
  const refused = await service.save(db, { userId: '' }, save);
  assert.equal(refused.kind, 'invalid-input');
  assert.equal(statements.length, 0);
});

test('STY-56 a save that names a direction or references, also those of the story, is invalid input before any query', async () => {
  const { db, statements } = scriptedDatabase();
  for (const named of [
    { direction: 'Begin.' },
    { references: [] },
    { references: [carried] },
    { direction: 'Another.', references: [] },
  ]) {
    const saved = await service.save(db, alice, { ...save, ...named });
    assert.equal(saved.kind, 'invalid-input', JSON.stringify(named));
  }
  assert.equal(statements.length, 0);
});

/** Every creative field a request once could carry, and one nobody ever named. */
const otherCreativeFields = [
  { creativeSettings: { overrides: {}, inventionPreset: 'open-world' } },
  { inventionPreset: 'open-world' },
  { tone: 'wry' },
  {
    origin: {
      kind: 'template',
      pin: { key: 'bell', version: 1, digest: 'a'.repeat(64) },
    },
  },
  { template_key: 'bell' },
];

test('STY-8 a save that carries any other creative field is refused before any query', async () => {
  const { db, statements } = scriptedDatabase();
  for (const extra of otherCreativeFields) {
    const saved = await service.save(db, alice, { ...save, ...extra });
    assert.equal(saved.kind, 'invalid-input', JSON.stringify(extra));
  }
  assert.equal(statements.length, 0);
});

test('STY-13 STY-16 STY-21 a first configuration is revision 1: default is the current default revision, and each reference its current edition under an alias of its own, in request order', async () => {
  const referenced: unknown[] = [];
  const { db } = scriptedDatabase([
    defaultHead(true),
    ...selectable,
    {
      statement: "current_setting('transaction_isolation')",
      answer: [{ level: 'read committed' }],
    },
    ...adoptable(id(10), 2, 'The Bell'),
    ...adoptable(id(9), 5, 'The bell!'),
    {
      statement: 'insert into "story_configuration"',
      values: [1, chosen.profileId, chosen.revisionId],
    },
    {
      statement: 'insert into "story_configuration_reference"',
      answer: ({ values }) => {
        referenced.push(...values);
        return [];
      },
    },
  ]);
  await db.transaction((tx) =>
    service.writeFirst(tx, alice, {
      storyId,
      profile: 'default',
      references: [id(10), id(9)],
      direction: 'Begin.',
      storytellerPrompt: null,
    }),
  );
  assert.deepEqual(referenced, [
    ...[storyId, 1, id(10), 2, 'the-bell'],
    ...[storyId, 1, id(9), 5, 'the-bell-2'],
  ]);
});

// Selected intent without an implementation; each becomes a test when it is built.
test.todo('STY-55 a save keeps a note of guidance word for word');
test.todo('STY-84 an erased draft leaves no word');
test.todo('STY-71 a reference whose text had to go says so');
test.todo(
  'STY-67 a story with other members stays when the account of one is deleted',
);

/** The story at `revision`, and that revision with its Story Prompt as stored. */
const promptAt = (revision: number, direction: string): ScriptedFact[] => [
  root(revision),
  {
    statement: 'from "story_configuration" where',
    values: [storyId, revision],
    answer: storedRows([
      storedRow(storyConfiguration, {
        profile_id: id(4),
        profile_revision_id: id(5),
        direction: JSON.stringify(direction),
        storyteller_prompt: 'Like a pirate.',
      }),
    ]),
  },
];

const change = (
  facts: ScriptedFact[],
  direction: string,
  expectedRevision = 1,
) => {
  const scripted = scriptedDatabase(facts);
  const result = scripted.db.transaction((tx) =>
    service.changeDirection(tx, { storyId, expectedRevision, direction }),
  );
  return { result, statements: scripted.statements };
};

test('STY-74 STY-46 another Story Prompt is the next revision, with everything else carried forward, in the caller transaction', async () => {
  const direction = '  Another\u0001 beginning. ';
  const { result, statements } = change(
    [
      ...promptAt(1, 'Begin.'),
      {
        statement: 'from "story_configuration_reference"',
        values: [storyId, 1],
        answer: storedRows([
          storedRow(storyConfigurationReference, {
            collection_id: carried.collectionId,
            edition: carried.edition,
            alias: 'the-bell',
          }),
        ]),
      },
      {
        statement: 'insert into "story_configuration"',
        values: [
          storyId,
          2,
          id(4),
          id(5),
          JSON.stringify(direction),
          'Like a pirate.',
        ],
        times: 1,
      },
      {
        statement: 'insert into "story_configuration_reference"',
        values: [storyId, 2, carried.collectionId, carried.edition, 'the-bell'],
        times: 1,
      },
      { statement: 'update "story"', values: [2, storyId], times: 1 },
    ],
    direction,
  );
  assert.deepEqual(await result, {
    kind: 'saved',
    storyId,
    configurationRevision: 2,
  });
  // One transaction, the caller's: no right, receipt, profile or source is read.
  assert.deepEqual(steps(statements), [
    'begin',
    'select story',
    'select story_configuration',
    'select story_configuration_reference',
    'insert story_configuration',
    'insert story_configuration_reference',
    'update story',
    'commit',
  ]);
});

test('STY-75 a Story Prompt that is there already is the answer, whichever revision is named, and nothing changes', async () => {
  for (const named of [3, 1]) {
    // A write is none of these statements, so it would be refused.
    const { result } = change(promptAt(3, 'Begin.'), 'Begin.', named);
    assert.deepEqual(await result, {
      kind: 'saved',
      storyId,
      configurationRevision: 3,
    });
  }
});

test('STY-75 STY-32 another Story Prompt based on a revision that is no longer current is stale', async () => {
  const { result } = change(promptAt(3, 'Begin.'), 'Begin. ');
  assert.deepEqual(await result, {
    kind: 'stale-revision',
    currentRevision: 3,
  });
});

test('STY-76 a changed Story Prompt that a creation would refuse is refused before any query', async () => {
  for (const direction of ['a'.repeat(24_001), 'half \ud800']) {
    const { result, statements } = change([], direction);
    assert.equal((await result).kind, 'invalid-input');
    assert.deepEqual(steps(statements), ['begin', 'commit']);
  }
});

test('STY-78 a changed Story Prompt renames the story whose title came from the earlier one, and no other', async () => {
  for (const [title, renamed] of [
    ['Begin.', true],
    ['My own', false],
  ] as const) {
    const { result, statements } = change(
      [
        {
          ...root(1),
          answer: storedRows([
            storedRow(story, { title, current_configuration_revision: 1 }),
          ]),
        },
        ...promptAt(1, 'Begin.').slice(1),
        {
          statement: 'from "story_configuration_reference"',
          values: [storyId, 1],
        },
        { statement: 'insert into "story_configuration"' },
        { statement: 'update "story"', values: [2, storyId], times: 1 },
        ...(renamed
          ? [
              {
                statement: 'update "story"',
                values: ['A bell', storyId],
                times: 1,
              },
            ]
          : []),
      ],
      'A bell',
    );
    assert.equal((await result).kind, 'saved');
    assert.equal(
      statements.filter(({ text }) => text.startsWith('update "story"')).length,
      renamed ? 2 : 1,
    );
  }
});

/** The story at revision 1, marked as erased. */
const erasedRoot: ScriptedFact = {
  statement: 'from "story" where',
  values: [storyId],
  answer: storedRows([
    {
      ...storedRow(story, {
        id: storyId,
        title: ' ',
        current_configuration_revision: 1,
      }),
      erased_at: '2027-01-01 00:00:00+00',
    },
  ]),
};

test('STY-87 a new save and a changed Story Prompt of an erased story are not available and write nothing', async () => {
  const saved = scriptedDatabase([
    erasedRoot,
    current[1] ?? member('alice'),
    unused('save-configuration'),
  ]);
  assert.deepEqual(await service.save(saved.db, alice, save), {
    kind: 'not-available',
  });
  const changed = change([erasedRoot], 'Back.');
  assert.deepEqual(await changed.result, { kind: 'not-available' });
});
