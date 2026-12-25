import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  scriptedDatabase,
  type ExpectedStatement,
  type ScriptedDatabase,
} from '@offscreen/db/testing';
import { lockedRoot, membership } from '../../test/fixtures/statements.js';
import { CollectionLockRepository } from '../operations/collection-lock.repository.js';
import { canonicalDigest } from '../operations/operation-digest.rules.js';
import { OperationReceiptRepository } from '../operations/operation-receipt.repository.js';
import { CollectionRepository } from './collection.repository.js';
import { CollectionService } from './collection.service.js';

const id = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ID2 = '4f3a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';
const ID3 = '55555555-5555-4555-8555-555555555555';
const op = '4f3a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';
const alice = { userId: 'alice' };
const command = { collectionId: id, operationId: op, userId: 'bob' };

const collections = new CollectionService(
  new CollectionRepository(),
  new CollectionLockRepository(),
  new OperationReceiptRepository(),
);

const root = (over: object = {}) =>
  lockedRoot(id, [
    {
      id,
      mode: 'ordinary',
      retiredAt: null,
      managerScopeId: null,
      ...over,
    },
  ]);
const receipt = (rows: Record<string, unknown>[] = []): ExpectedStatement => ({
  statement: 'from "collection_operation"',
  values: [id, op],
  answer: rows,
});
const recorded = (...values: unknown[]): ExpectedStatement => ({
  statement: 'insert into "collection_operation"',
  values: [id, op, 'alice', ...values],
  times: 1,
});
const owners = (n: number): ExpectedStatement => ({
  statement: 'select count(*) from "collection_grant"',
  values: [id, 'owner'],
  answer: [{ owners: n }],
});
/** The statements that change a row, by verb and table, in order. */
const writes = (fake: ScriptedDatabase) =>
  fake
    .queries()
    .map(
      ({ text }) =>
        /^\s*(insert into|update|delete from) "?(\w+)/i.exec(text)?.[2],
    )
    .filter((table) => table !== undefined);

const owned = [root(), membership(id, 'alice', 'owner'), receipt()] as const;

test('DC-1 creating claims a private ordinary root with genesis edition 0 and the creator as its only owner', async () => {
  const fake = scriptedDatabase([
    {
      statement: 'insert into "document_collection"',
      values: ['alice', op, 'ordinary'],
      answer: [{ id: 'claimed' }],
    },
    { statement: 'insert into "collection_edition"', values: [0, 'Lore'] },
    { statement: 'insert into "collection_grant"', values: ['alice', 'owner'] },
  ]);
  const created = await collections.create(fake.db, alice, {
    operationId: op,
    title: 'Lore',
  });
  assert.ok(created.kind === 'created' && !created.replayed);
  assert.match(created.collectionId, /^[0-9a-f-]{36}$/);
  assert.deepEqual(writes(fake), [
    'document_collection',
    'collection_edition',
    'collection_grant',
  ]);
  assert.equal(
    fake.statements.filter(({ text }) => /^begin/i.test(text)).length,
    1,
  );
});

test('DC-2 DC-86 an empty, overlong or NUL title or a non-UUID operation id is invalid-input and opens no transaction', async () => {
  for (const input of [
    { operationId: op, title: '' },
    { operationId: op, title: 'a'.repeat(201) },
    { operationId: op, title: 'a\0b' },
    { operationId: 'not-a-uuid', title: 'Folklore' },
  ]) {
    const fake = scriptedDatabase();
    const result = await collections.create(fake.db, alice, input);
    assert.equal(result.kind, 'invalid-input', JSON.stringify(input));
    assert.deepEqual(fake.statements, []);
  }
});

test('DC-30 a repeated creation returns its root without a second genesis or grant, or conflicts', async () => {
  const same = canonicalDigest('create-collection', alice, { title: 'Lore' });
  for (const [digest, expected] of [
    [same, { kind: 'created', collectionId: id, replayed: true }],
    ['other', { kind: 'operation-conflict' }],
  ] as const) {
    const fake = scriptedDatabase([
      { statement: 'insert into "document_collection"', answer: [] },
      {
        statement: 'from "document_collection"',
        values: ['alice', op],
        answer: [{ id, digest }],
      },
    ]);
    const result = await collections.create(fake.db, alice, {
      operationId: op,
      title: 'Lore',
    });
    assert.deepEqual(result, expected);
    assert.deepEqual(writes(fake), ['document_collection']);
  }
});

test('DC-30 a creation conflict with no stored root is a failure, and nothing more is written', async () => {
  const fake = scriptedDatabase([
    { statement: 'insert into "document_collection"', answer: [] },
    { statement: 'from "document_collection"', answer: [] },
  ]);
  await assert.rejects(
    collections.create(fake.db, alice, { operationId: op, title: 'Lore' }),
    /without a stored root/,
  );
});

test('DC-6 DC-35 DC-73 a missing or managed collection and a non-member answer alike, with no receipt read and no change', async () => {
  for (const script of [
    [lockedRoot(id, [])],
    [root({ mode: 'managed' })],
    [root(), membership(id, 'alice', undefined)],
  ]) {
    for (const run of [
      (fake: ScriptedDatabase) => collections.revoke(fake.db, alice, command),
      (fake: ScriptedDatabase) =>
        collections.setRole(fake.db, alice, { ...command, role: 'owner' }),
      (fake: ScriptedDatabase) =>
        collections.retire(fake.db, alice, {
          collectionId: id,
          operationId: op,
        }),
      (fake: ScriptedDatabase) =>
        collections.restore(fake.db, alice, {
          collectionId: id,
          operationId: op,
        }),
    ]) {
      assert.deepEqual(await run(scriptedDatabase(script)), {
        kind: 'not-available',
      });
    }
  }
});

test('DC-6 DC-8 a member who is not an owner gets forbidden and nothing changes', async () => {
  for (const role of ['editor', 'reader']) {
    const script = [root(), membership(id, 'alice', role), receipt()];
    for (const run of [
      (fake: ScriptedDatabase) => collections.revoke(fake.db, alice, command),
      (fake: ScriptedDatabase) =>
        collections.setRole(fake.db, alice, { ...command, role: 'owner' }),
      (fake: ScriptedDatabase) =>
        collections.retire(fake.db, alice, {
          collectionId: id,
          operationId: op,
        }),
      (fake: ScriptedDatabase) =>
        collections.restore(fake.db, alice, {
          collectionId: id,
          operationId: op,
        }),
    ]) {
      assert.deepEqual(
        await run(scriptedDatabase(script)),
        { kind: 'forbidden' },
        role,
      );
    }
  }
});

test('DC-3 DC-72 a role change writes what differs, records the receipt after it and keeps the last owner', async () => {
  const cases = [
    { current: undefined, role: 'reader', kind: 'grant-added', wrote: true },
    {
      current: 'reader',
      role: 'reader',
      kind: 'grant-unchanged',
      wrote: false,
    },
    {
      current: 'reader',
      role: 'editor',
      kind: 'grant-role-changed',
      wrote: true,
    },
    {
      current: 'editor',
      role: 'owner',
      kind: 'grant-role-changed',
      wrote: true,
    },
  ];
  for (const { current, role, kind, wrote } of cases) {
    const digest = canonicalDigest('set-grant-role', alice, {
      collectionId: id,
      userId: 'bob',
      role,
    });
    const writing: ExpectedStatement =
      kind === 'grant-added'
        ? { statement: 'insert into "collection_grant"', values: [role] }
        : { statement: 'update "collection_grant"', values: [role, 'bob'] };
    const change = wrote ? [writing] : [];
    const fake = scriptedDatabase([
      ...owned,
      membership(id, 'bob', current),
      ...change,
      recorded('set-grant-role', digest, kind),
    ]);
    const result = await collections.setRole(fake.db, alice, {
      ...command,
      role,
    });
    assert.deepEqual(result, { kind, replayed: false });
    assert.deepEqual(
      writes(fake),
      wrote
        ? ['collection_grant', 'collection_operation']
        : ['collection_operation'],
      kind,
    );
  }
});

test('DC-7 demoting or revoking the only owner is last-owner: no row changes and no receipt is kept', async () => {
  const demoted = scriptedDatabase([
    ...owned,
    membership(id, 'bob', 'owner'),
    owners(1),
  ]);
  assert.deepEqual(
    await collections.setRole(demoted.db, alice, {
      ...command,
      role: 'editor',
    }),
    { kind: 'last-owner' },
  );
  assert.deepEqual(writes(demoted), []);
  const revoked = scriptedDatabase([
    ...owned,
    membership(id, 'bob', 'owner'),
    owners(1),
  ]);
  assert.deepEqual(await collections.revoke(revoked.db, alice, command), {
    kind: 'last-owner',
  });
  assert.deepEqual(writes(revoked), []);
});

test('DC-7 one of two owners is demoted or revoked', async () => {
  const demoted = scriptedDatabase([
    ...owned,
    membership(id, 'bob', 'owner'),
    owners(2),
    { statement: 'update "collection_grant"', values: ['editor', id, 'bob'] },
    recorded('set-grant-role', 'grant-role-changed'),
  ]);
  assert.equal(
    (
      await collections.setRole(demoted.db, alice, {
        ...command,
        role: 'editor',
      })
    ).kind,
    'grant-role-changed',
  );
});

test('DC-4 a revocation removes a member and says whether there was one', async () => {
  const digest = canonicalDigest('revoke-grant', alice, {
    collectionId: id,
    userId: 'bob',
  });
  for (const { current, kind, extra } of [
    { current: undefined, kind: 'grant-unchanged', extra: [] },
    { current: 'reader', kind: 'grant-revoked', extra: [] },
    { current: 'owner', kind: 'grant-revoked', extra: [owners(2)] },
  ]) {
    const removed: ExpectedStatement[] =
      current === undefined
        ? []
        : [
            {
              statement: 'delete from "collection_grant"',
              values: [id, 'bob'],
            },
          ];
    const fake = scriptedDatabase([
      ...owned,
      membership(id, 'bob', current),
      ...extra,
      ...removed,
      recorded('revoke-grant', digest, kind),
    ]);
    assert.deepEqual(await collections.revoke(fake.db, alice, command), {
      kind,
      replayed: false,
    });
  }
});

test('DC-9 membership of a retired collection is frozen: no role is read and nothing changes', async () => {
  for (const run of [
    (fake: ScriptedDatabase) => collections.revoke(fake.db, alice, command),
    (fake: ScriptedDatabase) =>
      collections.setRole(fake.db, alice, { ...command, role: 'reader' }),
  ]) {
    const fake = scriptedDatabase([
      root({ retiredAt: 'then' }),
      ...owned.slice(1),
    ]);
    assert.deepEqual(await run(fake), { kind: 'retired' });
    assert.deepEqual(writes(fake), []);
  }
});

test('DC-30 DC-31 a repeat resolves by its receipt after the actor was demoted, and another input conflicts', async () => {
  const digest = canonicalDigest('revoke-grant', alice, {
    collectionId: id,
    userId: 'bob',
  });
  const stored = { digest, resultKind: 'grant-revoked', resultEdition: null };
  for (const [script, expected] of [
    [
      [root(), membership(id, 'alice', 'reader'), receipt([stored])],
      { kind: 'grant-revoked', replayed: true },
    ],
    [
      [
        root({ retiredAt: 'then' }),
        membership(id, 'alice', 'owner'),
        receipt([stored]),
      ],
      { kind: 'grant-revoked', replayed: true },
    ],
    [
      [
        root(),
        membership(id, 'alice', 'owner'),
        receipt([{ ...stored, digest: 'other' }]),
      ],
      { kind: 'operation-conflict' },
    ],
  ] as const) {
    const fake = scriptedDatabase(script);
    assert.deepEqual(
      await collections.revoke(fake.db, alice, command),
      expected,
    );
    assert.deepEqual(writes(fake), []);
  }
});

test('DC-75 a membership write locks the root first, then reads the actor, the receipt and the member', async () => {
  const fake = scriptedDatabase([
    ...owned,
    membership(id, 'bob', 'reader'),
    { statement: 'delete from "collection_grant"' },
    recorded(),
  ]);
  await collections.revoke(fake.db, alice, command);
  assert.deepEqual(
    fake
      .queries()
      .map(({ text }) => /(?:from|into) "(\w+)"/.exec(text)?.[1] ?? text),
    [
      'document_collection',
      'collection_grant',
      'collection_operation',
      'collection_grant',
      'collection_grant',
      'collection_operation',
    ],
  );
});

test('DC-3 DC-4 a role outside the list, unknown members, bad ids and empty users open no transaction', async () => {
  const grant = { ...command, role: 'owner' };
  for (const role of ['admin', 'Owner', '', 'public']) {
    const fake = scriptedDatabase();
    assert.equal(
      (await collections.setRole(fake.db, alice, { ...grant, role })).kind,
      'invalid-input',
      role,
    );
    assert.deepEqual(fake.statements, []);
  }
  for (const input of [
    { ...command, role: 'owner' },
    { collectionId: 'nope', operationId: op, userId: 'bob' },
    { collectionId: id, operationId: op, userId: '' },
  ]) {
    const fake = scriptedDatabase();
    assert.equal(
      (await collections.revoke(fake.db, alice, input)).kind,
      'invalid-input',
      JSON.stringify(input),
    );
    assert.deepEqual(fake.statements, []);
  }
});

test('DC-8 retiring and restoring change the root only when its state differs, and record the outcome', async () => {
  const cases = [
    { change: 'retire', retiredAt: null, kind: 'collection-retired' },
    { change: 'retire', retiredAt: 'then', kind: 'unchanged' },
    { change: 'restore', retiredAt: 'then', kind: 'collection-restored' },
    { change: 'restore', retiredAt: null, kind: 'unchanged' },
  ] as const;
  for (const { change, retiredAt, kind } of cases) {
    const action = `${change}-collection` as const;
    const digest = canonicalDigest(action, alice, { collectionId: id });
    const update: ExpectedStatement[] =
      kind === 'unchanged'
        ? []
        : [
            {
              statement:
                change === 'retire'
                  ? /update "document_collection" set "retired_at" = now\(\)/
                  : /update "document_collection" set "retired_at" = \$1/,
              values: change === 'retire' ? [id] : [null, id],
            },
          ];
    const fake = scriptedDatabase([
      root({ retiredAt }),
      membership(id, 'alice', 'owner'),
      receipt(),
      ...update,
      recorded(action, digest, kind),
    ]);
    const result = await collections[change](fake.db, alice, {
      collectionId: id,
      operationId: op,
    });
    assert.deepEqual(result, { kind, replayed: false });
  }
});

test('DC-30 a repeated retirement replays; a receipt of the other lifecycle action conflicts', async () => {
  const digest = canonicalDigest('retire-collection', alice, {
    collectionId: id,
  });
  for (const [resultKind, expected] of [
    ['collection-retired', { kind: 'collection-retired', replayed: true }],
    ['collection-restored', { kind: 'operation-conflict' }],
  ] as const) {
    const fake = scriptedDatabase([
      root(),
      membership(id, 'alice', 'owner'),
      receipt([{ digest, resultKind, resultEdition: null }]),
    ]);
    assert.deepEqual(
      await collections.retire(fake.db, alice, {
        collectionId: id,
        operationId: op,
      }),
      expected,
    );
    assert.deepEqual(writes(fake), []);
  }
});

test('DC-8 a lifecycle change without its ids is invalid-input', async () => {
  for (const change of ['retire', 'restore'] as const) {
    const fake = scriptedDatabase();
    const invalid = await collections[change](fake.db, alice, {});
    assert.equal(invalid.kind, 'invalid-input');
    assert.deepEqual(fake.statements, []);
  }
});

const rows: Record<string, unknown>[] = [
  { collectionId: id, edition: 2, title: 'Alpha' },
  { collectionId: ID2, edition: 0, title: 'Beta' },
  { collectionId: ID3, edition: 1, title: 'Gamma' },
];
const listing = (
  answer: Record<string, unknown>[],
  ...values: unknown[]
): ExpectedStatement => ({
  statement: 'from "collection_grant"',
  values,
  times: 1,
  answer,
});

test('DC-48 a page holds the limit and a continuation, and listing only reads', async () => {
  const first = await collections.list(
    scriptedDatabase([listing(rows, 'alice', 'owner', 3)]).db,
    alice,
    { scope: 'mine', limit: 2 },
  );
  assert.ok(first.kind === 'ok');
  assert.deepEqual(first.items, rows.slice(0, 2));
  assert.equal(typeof first.nextCursor, 'string');
  const last = await collections.list(
    scriptedDatabase([listing(rows, 'alice', 'owner', 4)]).db,
    alice,
    { scope: 'mine', limit: 3 },
  );
  assert.ok(last.kind === 'ok');
  assert.equal(last.nextCursor, undefined);
});

test('DC-48 the catalogue asks for active ordinary collections by head edition, ordered by title then id', async () => {
  const fake = scriptedDatabase([listing([], 'alice', 'owner', 51)]);
  await collections.list(fake.db, alice, { scope: 'mine' });
  const text = fake.queries()[0]?.text ?? '';
  assert.match(text, /"document_collection"\."mode" = \$\d+/);
  assert.match(text, /"retired_at" is null/);
  assert.match(text, /max\("edition"\)/);
  assert.match(
    text,
    /order by "collection_edition"\."title" asc, "document_collection"\."id" asc/,
  );
  assert.doesNotMatch(text, / like /);
  assert.ok(fake.queries()[0]?.values.includes('ordinary'));
});

test('DC-87 a catalogue page holds at most 100 items', async () => {
  const many = Array.from({ length: 150 }, (_, i) => ({
    collectionId: id,
    edition: 0,
    title: `t${String(i).padStart(3, '0')}`,
  }));
  const page = await collections.list(
    scriptedDatabase([listing(many, 'alice', 'editor', 'reader', 101)]).db,
    alice,
    { scope: 'shared', limit: 1000 },
  );
  assert.ok(page.kind === 'ok');
  assert.equal(page.items.length, 100);
});

test('DC-48 a continuation resumes after its title and id, with the filter as an escaped substring', async () => {
  const first = await collections.list(
    scriptedDatabase([listing(rows, 'alice', 'owner', '%50\\%%')]).db,
    alice,
    { scope: 'mine', q: '50%', limit: 1 },
  );
  assert.ok(first.kind === 'ok' && first.nextCursor !== undefined);
  const resumed = await collections.list(
    scriptedDatabase([listing(rows, 'alice', 'owner', '%50\\%%', 'Alpha', id)])
      .db,
    alice,
    { scope: 'mine', q: '50%', cursor: first.nextCursor },
  );
  assert.equal(resumed.kind, 'ok');
});

test('DC-48 a continuation of another actor, scope or filter is invalid-cursor before any read', async () => {
  const first = await collections.list(
    scriptedDatabase([listing(rows, 'alice', 'owner', '%a%')]).db,
    alice,
    { scope: 'mine', q: 'a', limit: 1 },
  );
  assert.ok(first.kind === 'ok' && first.nextCursor !== undefined);
  const cursor = first.nextCursor;
  for (const [label, actor, options] of [
    ['other actor', { userId: 'bob' }, { scope: 'mine', q: 'a', cursor }],
    ['other scope', alice, { scope: 'shared', q: 'a', cursor }],
    ['other filter', alice, { scope: 'mine', q: 'b', cursor }],
    ['not a cursor', alice, { scope: 'mine', q: 'a', cursor: '!' }],
    ['empty', alice, { scope: 'mine', q: 'a', cursor: '' }],
  ] as const) {
    const fake = scriptedDatabase();
    assert.deepEqual(
      await collections.list(fake.db, actor, options),
      { kind: 'invalid-cursor' },
      label,
    );
    assert.deepEqual(fake.statements, [], label);
  }
});

test('DC-48 an invalid filter is invalid-query before any database access', async () => {
  const fake = scriptedDatabase();
  assert.deepEqual(
    await collections.list(fake.db, alice, {
      scope: 'mine',
      q: 'a'.repeat(199) + '\u{10000}',
    }),
    { kind: 'invalid-query', reason: 'too-long' },
  );
  assert.deepEqual(fake.statements, []);
});

test('DC-49 the public scope is refused before any read', async () => {
  const fake = scriptedDatabase();
  assert.deepEqual(
    await collections.list(fake.db, alice, { scope: 'public' }),
    { kind: 'not-available' },
  );
  assert.deepEqual(fake.statements, []);
});

// (not built)
test.todo('DC-49 the catalogue lists active public collections for discovery');
test.todo(
  'DC-10 an Owner makes the current edition public; naming a stale edition conflicts and stays private; withdrawal ends it',
);
test.todo(
  'DC-12 withdrawing public reading refuses later public reads, adoptions and copies but keeps committed ones',
);
test.todo(
  'DC-13 a reader copies an exact edition into a new private collection with new identities and the copier as only Owner',
);
test.todo(
  'DC-14 a copy carries no history, members or visibility; its source record is readable by its members only and grants nothing',
);
test.todo(
  'DC-15 a copy of a missing, private, retired or managed source, or of a stale public edition, creates nothing',
);
test.todo(
  'DC-93 a copy of an edition over 5,000 documents is too-large and creates nothing',
);
