import assert from 'node:assert/strict';
import { test } from 'vitest';
import { scriptedDatabase, storedRows } from '@offscreen/db/testing';
import {
  body,
  exact,
  head,
  id,
  missing,
  noRoot,
  profileId,
  revisionRow,
  roleOf,
  root,
  skillLinks,
} from '../../test/fixtures/scripted-profiles.js';
import type { MemberRole } from '../db/tables/index.js';
import { ProfileRepository } from '../profiles/profile.repository.js';
import { RevisionRepository } from '../profiles/revision.repository.js';
import { CatalogueRepository } from './catalogue.repository.js';
import { ProfileReadingService } from './profile-reading.service.js';

const reading = new ProfileReadingService(
  new ProfileRepository(),
  new RevisionRepository(),
  new CatalogueRepository(),
);
const b64 = (text: string) => Buffer.from(text).toString('base64url');
const at = '2026-12-09 10:00:00+00';
const view = (n: number) => ({
  id: id(n),
  revision: n,
  name: 'Dry wit',
  description: '',
  body,
  presentation: {},
  skillVersionIds: [],
  createdAt: at,
});

/** Who reads what: [root patch, role, may read the head, may read history]. */
const ACCESS: [object, MemberRole | undefined, boolean, boolean][] = [
  [{}, 'OWNER', true, true],
  [{}, 'EDITOR', true, true],
  [{}, 'READER', true, true],
  [{}, undefined, false, false],
  [{ is_public: true }, undefined, true, false],
  [{ kind: 'builtin' }, undefined, true, false],
  [{ is_archived: true }, 'OWNER', true, true],
  [{ is_archived: true }, 'EDITOR', false, false],
  [{ is_archived: true, is_public: true }, undefined, false, false],
];

test('STL-13 STL-40 a profile is read by its members, and by anyone when public or built-in', async () => {
  for (const [patch, role, readable] of ACCESS) {
    const { db, queries } = scriptedDatabase([
      root(patch),
      roleOf('bob', role),
      ...(readable ? [head(3), skillLinks] : []),
    ]);
    const result = await reading.getProfile(db, 'bob', profileId);
    assert.equal(
      result.status,
      readable ? 'ok' : 'not-available',
      `${JSON.stringify(patch)} ${String(role)}`,
    );
    assert.ok(queries()[0]?.text.endsWith('for share'));
  }
});

test('STL-13 a profile read gives its root state, the caller role and the head', async () => {
  const { db } = scriptedDatabase([
    root({ is_public: true }),
    roleOf('bob', 'EDITOR'),
    head(3),
    skillLinks,
  ]);
  assert.deepEqual(await reading.getProfile(db, 'bob', profileId), {
    status: 'ok',
    value: {
      id: profileId,
      kind: 'custom',
      isPublic: true,
      isArchived: false,
      role: 'EDITOR',
      head: view(3),
    },
  });
});

test('STL-40 a missing profile, and one without a revision, are not available', async () => {
  const notAvailable = { status: 'not-available' };
  for (const script of [
    [noRoot],
    [
      root(),
      roleOf('bob', 'OWNER'),
      { statement: 'from "storyteller_profile_revision"' },
    ],
  ]) {
    const { db } = scriptedDatabase(script);
    assert.deepEqual(
      await reading.getProfile(db, 'bob', profileId),
      notAvailable,
    );
  }
  const { db } = scriptedDatabase([noRoot]);
  assert.deepEqual(
    await reading.listHistory(db, 'alice', profileId),
    notAvailable,
  );
  assert.deepEqual(
    await reading.getRevision(
      scriptedDatabase([noRoot]).db,
      'alice',
      profileId,
      id(2),
    ),
    notAvailable,
  );
});

test('STL-13 a public reader reads the current head by its revision id and no older one, and no history', async () => {
  const older = scriptedDatabase([
    root({ is_public: true }),
    roleOf('bob'),
    exact(2),
    head(3),
  ]);
  assert.deepEqual(
    await reading.getRevision(older.db, 'bob', profileId, id(2)),
    { status: 'stale-revision' },
  );
  const current = scriptedDatabase([
    root({ is_public: true }),
    roleOf('bob'),
    exact(3),
    head(3),
    skillLinks,
  ]);
  assert.deepEqual(
    await reading.getRevision(current.db, 'bob', profileId, id(3)),
    { status: 'ok', value: view(3) },
  );
  const history = scriptedDatabase([root({ is_public: true }), roleOf('bob')]);
  assert.deepEqual(await reading.listHistory(history.db, 'bob', profileId), {
    status: 'not-available',
  });
});

test('STL-13 a collaborator reads an older revision exactly, and a missing one is not replaced by the head', async () => {
  const older = scriptedDatabase([
    root(),
    roleOf('bob', 'READER'),
    exact(2),
    skillLinks,
  ]);
  assert.deepEqual(
    await reading.getRevision(older.db, 'bob', profileId, id(2)),
    { status: 'ok', value: view(2) },
  );
  const gone = scriptedDatabase([root(), roleOf('bob', 'READER'), missing(2)]);
  assert.deepEqual(
    await reading.getRevision(gone.db, 'bob', profileId, id(2)),
    { status: 'not-available' },
  );
});

test('STL-13 history: a collaborator pages down from the newest revision; a public reader gets none', async () => {
  const readable = (role: MemberRole | undefined) => [
    root({ is_public: true }),
    roleOf('alice', role),
  ];
  const { db } = scriptedDatabase([
    ...readable('READER'),
    {
      statement: 'from "storyteller_profile_revision" where',
      values: [profileId, 51],
      answer: storedRows([revisionRow(1)]),
    },
    {
      statement: '"storyteller_profile_revision"."revision" < $2',
      values: [profileId, 3, 2],
      answer: storedRows([revisionRow(2), revisionRow(1)]),
    },
    {
      ...skillLinks,
      answer: [
        { revisionId: id(2), id: 'skill-b' },
        { revisionId: id(2), id: 'skill-a' },
      ],
      times: 1,
    },
    { ...skillLinks, values: [id(1)] },
  ]);
  const page = await reading.listHistory(db, 'alice', profileId, {
    limit: 1,
    cursor: b64('3'),
  });
  assert.ok(page.status === 'ok');
  assert.deepEqual(
    page.items.map((item) => [item.revision, item.skillVersionIds]),
    [[2, ['skill-a', 'skill-b']]],
  );
  assert.equal(page.nextCursor, b64('2'));
  const whole = await reading.listHistory(db, 'alice', profileId);
  assert.ok(whole.status === 'ok' && whole.nextCursor === undefined);
  assert.deepEqual(
    whole.items.map((item) => [item.revision, item.skillVersionIds]),
    [[1, []]],
  );
  assert.deepEqual(
    await reading.listHistory(
      scriptedDatabase(readable(undefined)).db,
      'alice',
      profileId,
    ),
    { status: 'not-available' },
  );
});

test('STL-64 STL-89 a bad cursor or page size is refused before any query', async () => {
  const { db, statements } = scriptedDatabase();
  const invalid = { status: 'invalid-cursor' };
  for (const list of ['list', 'listSelectable'] as const) {
    assert.deepEqual(
      await reading[list](db, 'alice', { cursor: '!!' }),
      invalid,
    );
    for (const limit of [0, 51, 2.5, -1]) {
      await assert.rejects(
        reading[list](db, 'alice', { limit }),
        String(limit),
      );
    }
  }
  for (const cursor of ['', b64('0')]) {
    assert.deepEqual(
      await reading.listHistory(db, 'alice', profileId, { cursor }),
      invalid,
    );
  }
  for (const limit of [0, 51, 2.5]) {
    await assert.rejects(
      reading.listHistory(db, 'alice', profileId, { limit }),
    );
  }
  await assert.rejects(reading.getProfile(db, 'alice', 'p'));
  assert.deepEqual(
    statements.filter(({ text }) => !/^(begin|rollback)/i.test(text)),
    [],
  );
});

const entry = {
  id: profileId,
  createdAt: at,
  kind: 'custom',
  role: 'OWNER',
  isPublic: false,
  isArchived: true,
  headRevisionId: id(2),
  headRevision: 3,
  name: 'Dry wit',
  description: '',
};

test('STL-18 STL-64 a list page maps its entries, continues after the last one and stops', async () => {
  const { createdAt: _, ...item } = entry;
  const { db } = scriptedDatabase([
    {
      statement: 'from "storyteller_profile"',
      values: ['alice', true, 'custom', 'OWNER', 2],
      times: 1,
      answer: [entry, entry],
    },
    {
      statement: 'from "storyteller_profile"',
      values: ['alice', true, 'custom', 'OWNER', at, profileId],
      answer: [entry],
    },
  ]);
  const cursor = b64(JSON.stringify([at, profileId]));
  assert.deepEqual(
    await reading.list(db, 'alice', { status: 'archived', limit: 1 }),
    { items: [item], nextCursor: cursor },
  );
  assert.deepEqual(
    await reading.list(db, 'alice', { status: 'archived', cursor }),
    { items: [item] },
  );
});

test('STL-18 STL-17 the list is the active one unless the archived one is asked for', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "storyteller_profile"',
      values: ['alice', false, 'builtin', true],
    },
  ]);
  assert.deepEqual(await reading.list(db, 'alice'), { items: [] });
});

test('STL-9 a selectable entry carries the instructions of its head revision', async () => {
  const row = {
    id: profileId,
    createdAt: at,
    headRevisionId: id(2),
    headRevision: 2,
    kind: 'builtin',
    builtinKey: 'novelist',
    name: 'Novelist',
    description: 'd',
    instructions: 'Narrate plainly.',
    presentation: {},
  };
  const { db } = scriptedDatabase([
    {
      statement: 'from "storyteller_profile"',
      values: ['alice', 'builtin', 'OWNER', false],
      times: 2,
      answer: [row, row],
    },
  ]);
  const page = await reading.listSelectable(db, 'alice', { limit: 1 });
  assert.ok('items' in page && page.nextCursor !== undefined);
  assert.equal(page.items[0]?.instructions, 'Narrate plainly.');
  const next = await reading.listSelectable(db, 'alice', {
    cursor: page.nextCursor,
  });
  assert.ok('items' in next && next.nextCursor === undefined);
  assert.equal(next.items[0]?.instructions, 'Narrate plainly.');
});

// (not built): the damaged text is returned as if it were sound.
test.fails(
  'STL-53 a member is not shown a revision whose text does not match its digest',
  async () => {
    const { db } = scriptedDatabase([
      root(),
      roleOf('bob', 'READER'),
      exact(2, { body: 'Narrate p1ainly.' }),
      skillLinks,
    ]);
    await assert.rejects(reading.getRevision(db, 'bob', profileId, id(2)));
  },
);

// (not built)
test.todo(
  'STL-53 no list, page of a history or skill file shows a text that does not match its digest',
);

// (not built)
test.todo(
  'STL-76 a reader of a revision reads the names, descriptions and files of its skills',
);
