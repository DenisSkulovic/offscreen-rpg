import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import { createStorytellerServices } from '../../src/index.js';
import {
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileRevision,
} from '../../src/db/tables/index.js';
import {
  decodeCatalogueCursor,
  decodeHistoryCursor,
} from '../../src/reading-a-profile/cursor.rules.js';

const b64 = (text: string) => Buffer.from(text).toString('base64url');
const id = '00000000-0000-4000-8000-000000000001';
const at = '2026-12-09 10:00:00+00';

test('catalogue cursors and page sizes are refused before any query unless they are in the exact form', async () => {
  const position = ['2026-12-09 10:00:00.5+05:30', id];
  const valid = b64(JSON.stringify(position));
  assert.deepEqual(decodeCatalogueCursor(valid), position);
  const { db } = scriptedDatabase();
  const { reading } = createStorytellerServices();
  for (const list of ['list', 'listSelectable'] as const) {
    for (const cursor of [
      '',
      '!!',
      'YR',
      'A'.repeat(513),
      `${valid}=`,
      Buffer.from([0xff]).toString('base64url'),
      b64('x'),
      b64('{}'),
      b64(JSON.stringify([at])),
      b64(JSON.stringify([at, id, 'x'])),
      b64(`[ "${at}", "${id}" ]`),
      b64(JSON.stringify(['2026-13-01 10:00:00+00', id])),
      b64(JSON.stringify(['2026-02-30 10:00:00+00', id])),
      b64(JSON.stringify(['2026-12-09 24:00:00+00', id])),
      b64(JSON.stringify(['2026-12-09T10:00:00.000Z', id])),
      b64(JSON.stringify(['2026-12-09 10:00:00.1234567+00', id])),
      b64(JSON.stringify([at, 'not-a-uuid'])),
      b64(JSON.stringify([1, id])),
      b64(`\uFEFF${JSON.stringify([at, id])}`),
    ]) {
      assert.deepEqual(
        await reading[list](db, 'alice', { cursor }),
        { status: 'invalid-cursor' },
        cursor.slice(0, 40),
      );
    }
    for (const limit of [0, 51, 2.5, -1]) {
      await assert.rejects(
        reading[list](db, 'alice', { limit }),
        String(limit),
      );
    }
  }
});

test('history cursors are the canonical decimal of a revision, and others and page sizes are refused before any query', async () => {
  assert.equal(decodeHistoryCursor(b64('2')), 2);
  assert.equal(decodeHistoryCursor(b64('2147483647')), 2_147_483_647);
  const { db } = scriptedDatabase();
  for (const cursor of [
    '',
    '!!',
    'MR',
    'MQ==',
    'A'.repeat(15),
    b64('0'),
    b64('01'),
    b64(' 1'),
    b64('\uFEFF1'),
    b64('abc'),
    b64('1e3'),
    b64('-4'),
    b64('2147483648'),
    b64('99999999999'),
  ]) {
    assert.deepEqual(
      await createStorytellerServices().reading.listHistory(db, 'alice', id, {
        cursor,
      }),
      { status: 'invalid-cursor' },
      cursor,
    );
  }
  for (const limit of [0, 51, 2.5]) {
    await assert.rejects(
      createStorytellerServices().reading.listHistory(db, 'alice', id, {
        limit,
      }),
    );
  }
});

test('the archived list asks only for custom profiles the caller owns, and continues after its last entry', async () => {
  const row = {
    id,
    createdAt: at,
    kind: 'custom',
    role: 'OWNER',
    isPublic: false,
    isArchived: true,
    headRevisionId: '00000000-0000-4000-8000-000000000002',
    headRevision: 3,
    name: 'Dry wit',
    description: '',
  };
  const { createdAt: _, ...item } = row;
  const { db } = scriptedDatabase([
    {
      statement: 'from "storyteller_profile"',
      values: ['alice', true, 'custom', 'OWNER', 2],
      times: 1,
      answer: [row, row],
    },
    {
      statement: 'from "storyteller_profile"',
      values: ['alice', true, 'custom', 'OWNER', at, id],
      answer: [row],
    },
  ]);
  const cursor = b64(JSON.stringify([at, id]));
  assert.deepEqual(
    await createStorytellerServices().reading.list(db, 'alice', {
      status: 'archived',
      limit: 1,
    }),
    { items: [item], nextCursor: cursor },
  );
  assert.deepEqual(
    await createStorytellerServices().reading.list(db, 'alice', {
      status: 'archived',
      cursor,
    }),
    { items: [item] },
  );
});

test('history: a collaborator pages down from the newest revision; a public reader gets none', async () => {
  const revision = (n: number) =>
    storedRow(storytellerProfileRevision, {
      id: `00000000-0000-4000-8000-00000000001${String(n)}`,
      revision: n,
      presentation: {},
    });
  const readable = (role: 'READER' | undefined) => [
    {
      statement: 'from "storyteller_profile" where',
      values: [id],
      answer: storedRows([
        storedRow(storytellerProfile, {
          id,
          kind: 'custom',
          is_public: true,
          is_archived: false,
        }),
      ]),
    },
    {
      statement: 'from "storyteller_profile_member"',
      values: [id, 'alice'],
      answer: storedRows(
        role === undefined
          ? []
          : [storedRow(storytellerProfileMember, { role })],
      ),
    },
  ];
  const { db } = scriptedDatabase([
    ...readable('READER'),
    {
      statement: 'from "storyteller_profile_revision" where',
      values: [id, 51],
      answer: storedRows([revision(1)]),
    },
    {
      statement: 'from "storyteller_profile_revision" where',
      values: [id, 3],
      answer: storedRows([revision(2), revision(1)]),
    },
    {
      statement: 'from "storyteller_profile_revision_skill"',
      answer: [
        { revisionId: revision(2).id, id: 'skill-b' },
        { revisionId: revision(2).id, id: 'skill-a' },
      ],
      times: 1,
    },
    {
      statement: 'from "storyteller_profile_revision_skill"',
      values: [revision(1).id],
    },
  ]);
  const page = await createStorytellerServices().reading.listHistory(
    db,
    'alice',
    id,
    {
      limit: 1,
      cursor: b64('3'),
    },
  );
  assert.ok(page.status === 'ok');
  assert.deepEqual(
    page.items.map((item) => [item.revision, item.skillVersionIds]),
    [[2, ['skill-a', 'skill-b']]],
  );
  assert.equal(page.nextCursor, b64('2'));
  const whole = await createStorytellerServices().reading.listHistory(
    db,
    'alice',
    id,
  );
  assert.ok(whole.status === 'ok' && whole.nextCursor === undefined);
  assert.deepEqual(
    whole.items.map((item) => [item.revision, item.skillVersionIds]),
    [[1, []]],
  );
  assert.deepEqual(
    await createStorytellerServices().reading.listHistory(
      scriptedDatabase(readable(undefined)).db,
      'alice',
      id,
    ),
    { status: 'not-available' },
  );
});

test('the active list offers built-in and public profiles beside those shared with the caller, and no archived one', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "storyteller_profile"',
      values: ['alice', false, 'builtin', true],
    },
  ]);
  assert.deepEqual(
    await createStorytellerServices().reading.list(db, 'alice'),
    { items: [] },
  );
});

test('the history of a profile that does not exist is not-available', async () => {
  const { db } = scriptedDatabase([
    { statement: 'from "storyteller_profile" where', values: [id] },
  ]);
  assert.deepEqual(
    await createStorytellerServices().reading.listHistory(db, 'alice', id),
    {
      status: 'not-available',
    },
  );
});
