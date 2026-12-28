import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import { createSkillService } from '@offscreen/agents/skills';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
  type Statement,
} from '@offscreen/db/testing';
import {
  body,
  exact,
  head,
  id,
  missing,
  noRoot,
  profileId,
  receiptRow,
  revisionRow,
  roleOf,
  root,
  skillLinks,
} from '../../test/fixtures/scripted-profiles.js';
import {
  storytellerProfileRevision,
  type MemberRole,
} from '../db/tables/index.js';
import { normalizeContent } from '../profiles/content.rules.js';
import { requestDigest } from '../profiles/profile-identity.rules.js';
import { profileContentSchema } from '../profiles/profile.schema.js';
import { ProfileRepository } from '../profiles/profile.repository.js';
import { ReceiptRepository } from '../profiles/receipt.repository.js';
import { RevisionRepository } from '../profiles/revision.repository.js';
import type { MutationResult } from '../profiles/profile.types.js';
import { ProfileChangeService } from './profile-change.service.js';

const changes = new ProfileChangeService(
  new ProfileRepository(),
  new RevisionRepository(),
  new ReceiptRepository(),
  createSkillService(),
);
const scope = { actorId: 'alice', profileId, requestKey: 'k' };
const content = profileContentSchema.parse({
  name: 'Dry wit',
  description: '',
  body,
});
const save = { ...scope, expectedRevisionId: id(2), content };
const digest = requestDigest('save', {
  profileId,
  expectedRevisionId: id(2),
  content: normalizeContent(content),
});
const receipt = (action: string, stored?: string): ExpectedStatement => ({
  statement: 'from "storyteller_profile_receipt"',
  values: ['alice', profileId, action, 'k'],
  answer: stored === undefined ? [] : receiptRow(stored),
});
const stored = (rows = 1): ExpectedStatement => ({
  statement: 'insert into "storyteller_profile_receipt"',
  values: ['alice', profileId, 'k'],
  answer: rows === 0 ? [] : [{ id: id(9) }],
});

type Operation = (
  db: Parameters<typeof changes.save>[0],
) => Promise<MutationResult>;
const operations = {
  save: (db) => changes.save(db, save),
  restore: (db) =>
    changes.restore(db, {
      ...scope,
      expectedRevisionId: id(2),
      sourceRevisionId: id(1),
    }),
  'set-member': (db) =>
    changes.setMember(db, { ...scope, targetUserId: 'bob', role: 'READER' }),
  'remove-member': (db) =>
    changes.removeMember(db, { ...scope, targetUserId: 'bob' }),
  availability: (db) => changes.setArchived(db, { ...scope, isArchived: true }),
  visibility: (db) => changes.setVisibility(db, { ...scope, isPublic: false }),
} satisfies Record<string, Operation>;

test('STL-11 STL-12 STL-14 STL-15 STL-17 STL-22 STL-35 each change is allowed by the current role alone, checked before any receipt', async () => {
  const owner: MemberRole[] = ['OWNER'];
  const editors: MemberRole[] = ['OWNER', 'EDITOR'];
  const allowed: Record<
    keyof typeof operations,
    { active: MemberRole[]; archived: MemberRole[] }
  > = {
    save: { active: editors, archived: [] },
    restore: { active: editors, archived: [] },
    'set-member': { active: owner, archived: owner },
    'remove-member': { active: owner, archived: owner },
    availability: { active: owner, archived: owner },
    visibility: { active: owner, archived: [] },
  };
  for (const action of [
    'save',
    'restore',
    'set-member',
    'remove-member',
    'availability',
    'visibility',
  ] as const) {
    const run = operations[action];
    for (const kind of ['custom', 'builtin']) {
      for (const state of ['active', 'archived'] as const) {
        for (const role of ['OWNER', 'EDITOR', 'READER', undefined] as const) {
          const may =
            kind === 'custom' &&
            role !== undefined &&
            allowed[action][state].includes(role);
          // A receipt under another request shows that the caller got past authority.
          const script = scriptedDatabase([
            root({
              kind,
              is_public: true,
              is_archived: state === 'archived',
            }),
            roleOf('alice', role),
            ...(may ? [receipt(action, 'other')] : []),
          ]);
          assert.deepEqual(
            await run(script.db),
            { status: may ? 'operation-conflict' : 'not-available' },
            `${action} ${kind} ${state} ${String(role)}`,
          );
          assert.ok(script.queries()[0]?.text.endsWith('for update'));
        }
      }
    }
    const none = scriptedDatabase([noRoot]);
    assert.deepEqual(await run(none.db), { status: 'not-available' }, action);
  }
});

test('STL-36 a retried save returns its stored result without looking at the head; other input under the key conflicts', async () => {
  const retried = (held: string) =>
    changes.save(
      scriptedDatabase([
        root(),
        roleOf('alice', 'EDITOR'),
        receipt('save', held),
      ]).db,
      save,
    );
  assert.deepEqual(await retried(digest), {
    status: 'applied',
    profileId,
    revisionId: id(3),
    replayed: true,
  });
  assert.deepEqual(await retried('f'.repeat(64)), {
    status: 'operation-conflict',
  });
});

test('STL-36 every field of a change is part of its request', async () => {
  const pairs: [string, Operation, Operation][] = [
    [
      'restore',
      operations.restore,
      (db) =>
        changes.restore(db, {
          ...scope,
          expectedRevisionId: id(2),
          sourceRevisionId: id(7),
        }),
    ],
    [
      'set-member',
      operations['set-member'],
      (db) =>
        changes.setMember(db, {
          ...scope,
          targetUserId: 'bob',
          role: 'EDITOR',
        }),
    ],
    [
      'set-member',
      operations['set-member'],
      (db) =>
        changes.setMember(db, {
          ...scope,
          targetUserId: 'carol',
          role: 'READER',
        }),
    ],
    [
      'remove-member',
      operations['remove-member'],
      (db) => changes.removeMember(db, { ...scope, targetUserId: 'carol' }),
    ],
    [
      'availability',
      operations.availability,
      (db) => changes.setArchived(db, { ...scope, isArchived: false }),
    ],
    [
      'visibility',
      operations.visibility,
      (db) =>
        changes.setVisibility(db, {
          ...scope,
          isPublic: true,
          expectedRevisionId: id(2),
        }),
    ],
  ];
  for (const [action, first, second] of pairs) {
    const held = async (run: Operation) => {
      const script = scriptedDatabase(
        [
          root(),
          roleOf('alice', 'OWNER'),
          receipt(action),
          roleOf('bob'),
          roleOf('carol'),
          head(2),
          exact(1),
          exact(7),
          skillLinks,
          { statement: /^(insert|update|delete)/i, answer: [{ id: id(9) }] },
        ].map((each) => ({ ...each, optional: true })),
      );
      await run(script.db);
      const written = script.statements.find((s: Statement) =>
        s.text.startsWith('insert into "storyteller_profile_receipt"'),
      );
      return String(
        written?.values.find((v) => /^[0-9a-f]{64}$/.test(String(v))),
      );
    };
    const a = await held(first);
    assert.match(a, /^[0-9a-f]{64}$/);
    const replay = (run: Operation) =>
      run(
        scriptedDatabase([root(), roleOf('alice', 'OWNER'), receipt(action, a)])
          .db,
      );
    assert.equal((await replay(first)).status, 'applied', action);
    assert.equal((await replay(second)).status, 'operation-conflict', action);
  }
});

test('STL-40 STL-77 a save by someone who may no longer edit is not-available before any receipt is read', async () => {
  for (const role of [undefined, 'READER'] as const) {
    const { db } = scriptedDatabase([root(), roleOf('alice', role)]);
    assert.deepEqual(await changes.save(db, save), {
      status: 'not-available',
    });
  }
});

test('STL-34 a new save from a revision that is no longer the head is stale', async () => {
  const { db } = scriptedDatabase([
    root(),
    roleOf('alice', 'EDITOR'),
    receipt('save'),
    head(3),
  ]);
  assert.deepEqual(await changes.save(db, save), {
    status: 'stale-revision',
    headRevisionId: id(3),
  });
});

test('STL-11 saving the head unchanged returns the head; changed text appends the next revision, under the root lock', async () => {
  const saved = async (headBody: string) => {
    const script = scriptedDatabase([
      root(),
      roleOf('alice', 'EDITOR'),
      receipt('save'),
      head(2, { revision: 4, body: headBody }),
      skillLinks,
      ...(headBody === body
        ? []
        : [
            {
              statement: 'insert into "storyteller_profile_revision"',
              values: [profileId, 5, body, 'alice'],
            },
          ]),
      { ...stored(), values: [digest] },
    ]);
    const result = await changes.save(script.db, save);
    assert.ok(result.status === 'applied' && !result.replayed);
    const texts = script.queries().map(({ text }) => text);
    assert.match(texts[0] ?? '', /from "storyteller_profile" .*for update$/);
    assert.match(texts[1] ?? '', /storyteller_profile_member/);
    assert.match(texts[2] ?? '', /from "storyteller_profile_receipt"/);
    assert.match(
      texts.at(-1) ?? '',
      /insert into "storyteller_profile_receipt"/,
    );
    return result.revisionId;
  };
  assert.equal(await saved(body), id(2));
  assert.notEqual(await saved('Older text.'), id(2));
});

test('STL-34 STL-36 a receipt another writer holds rolls the change back as a conflict', async () => {
  const { db, statements } = scriptedDatabase([
    root(),
    roleOf('alice', 'OWNER'),
    receipt('availability'),
    { statement: 'update "storyteller_profile"', values: [true, profileId] },
    stored(0),
  ]);
  assert.deepEqual(await operations.availability(db), {
    status: 'operation-conflict',
  });
  assert.equal(statements.at(-1)?.text, 'rollback');
});

test('STL-75 a save naming a skill version that is not stored, or two of one name, is refused before it is written', async () => {
  const saved = (names: string[]) =>
    changes.save(
      scriptedDatabase([
        root(),
        roleOf('alice', 'EDITOR'),
        receipt('save'),
        head(2),
        {
          statement: 'from "skill_version"',
          values: [id(5), id(6)],
          answer: names.map((name) => ({ name })),
        },
      ]).db,
      {
        ...save,
        content: { ...content, skillVersionIds: [id(6), id(5)] },
      },
    );
  assert.deepEqual(await saved(['pacing']), { status: 'unknown-skill' });
  assert.deepEqual(await saved(['pacing', 'pacing']), {
    status: 'ambiguous-skill',
  });
});

test('STL-12 restore appends the earlier content as the next revision, even when it equals the head', async () => {
  const { db } = scriptedDatabase([
    root(),
    roleOf('alice', 'EDITOR'),
    receipt('restore'),
    head(2),
    exact(1, { name: 'Then' }),
    skillLinks,
    {
      statement: 'insert into "storyteller_profile_revision" ',
      values: [profileId, 3, 'Then', body, 'alice'],
    },
    stored(),
  ]);
  assert.equal((await operations.restore(db)).status, 'applied');
});

test('STL-12 restore keeps a presentation from before today’s bound as it is', async () => {
  const oversized = { k: 'a'.repeat(1017) };
  const script = scriptedDatabase([
    root(),
    roleOf('alice', 'EDITOR'),
    receipt('restore'),
    head(2),
    exact(1, { presentation: oversized }),
    skillLinks,
    { statement: 'insert into "storyteller_profile_revision" ' },
    stored(),
  ]);
  assert.equal((await operations.restore(script.db)).status, 'applied');
  const written = script.statements.find(({ text }) =>
    text.startsWith('insert into "storyteller_profile_revision" '),
  );
  assert.ok(written?.values.includes(JSON.stringify(oversized)));
});

test('STL-12 STL-34 STL-75 restore refuses a stale head, a revision the profile does not have and a skill set that cannot mount', async () => {
  const restored = (...script: ExpectedStatement[]) =>
    operations.restore(
      scriptedDatabase([
        root(),
        roleOf('alice', 'OWNER'),
        receipt('restore'),
        ...script,
      ]).db,
    );
  assert.deepEqual(await restored(head(3)), {
    status: 'stale-revision',
    headRevisionId: id(3),
  });
  assert.deepEqual(await restored(head(2), missing(1)), {
    status: 'revision-not-found',
  });
  assert.deepEqual(
    await restored(
      head(2),
      exact(1),
      { ...skillLinks, answer: [{ revisionId: id(1), id: id(5) }] },
      { statement: 'from "skill_version"', values: [id(5)] },
    ),
    { status: 'unknown-skill' },
  );
});

test('STL-14 an owner sets a membership, and only the named one is removed', async () => {
  const set = scriptedDatabase([
    root(),
    roleOf('alice', 'OWNER'),
    receipt('set-member'),
    roleOf('bob'),
    {
      statement: 'on conflict ("profile_id","user_id") do update set "role"',
      values: [profileId, 'bob', 'READER'],
    },
    stored(),
  ]);
  assert.deepEqual(await operations['set-member'](set.db), {
    status: 'applied',
    profileId,
    revisionId: null,
    replayed: false,
  });
  const removed = scriptedDatabase([
    root(),
    roleOf('alice', 'OWNER'),
    receipt('remove-member'),
    roleOf('bob', 'EDITOR'),
    {
      statement: 'delete from "storyteller_profile_member"',
      values: [profileId, 'bob'],
    },
    stored(),
  ]);
  assert.equal(
    (await operations['remove-member'](removed.db)).status,
    'applied',
  );
});

test('STL-14 the last owner is neither demoted nor removed; with another owner both apply', async () => {
  const change = async (
    action: 'set-member' | 'remove-member',
    others: string[],
  ) => {
    const { db } = scriptedDatabase([
      root(),
      roleOf('alice', 'OWNER'),
      receipt(action),
      {
        statement: 'select "user_id" from "storyteller_profile_member"',
        values: [profileId, 'OWNER', 'alice'],
        answer: others.map((user) => ({ user_id: user })),
      },
      ...(others.length === 0
        ? []
        : [
            {
              statement: `${action === 'set-member' ? 'insert into' : 'delete from'} "storyteller_profile_member"`,
              values: [profileId, 'alice'],
            },
            stored(),
          ]),
    ]);
    const target = { ...scope, targetUserId: 'alice' };
    const result = await (action === 'set-member'
      ? changes.setMember(db, { ...target, role: 'EDITOR' })
      : changes.removeMember(db, target));
    return result.status;
  };
  for (const action of ['set-member', 'remove-member'] as const) {
    assert.equal(await change(action, []), 'last-owner', action);
    assert.equal(await change(action, ['bob']), 'applied', action);
  }
});

test('STL-17 STL-32 archiving and restoring change only the archive flag', async () => {
  for (const isArchived of [true, false]) {
    const { db } = scriptedDatabase([
      root({ is_archived: !isArchived }),
      roleOf('alice', 'OWNER'),
      receipt('availability'),
      {
        statement: 'update "storyteller_profile" set "is_archived"',
        values: [isArchived, profileId],
      },
      stored(),
    ]);
    const result = await changes.setArchived(db, { ...scope, isArchived });
    assert.ok(result.status === 'applied' && result.revisionId === null);
  }
});

test('STL-15 enabling public read needs the current head; disabling needs no expectation', async () => {
  const visibility = (...script: ExpectedStatement[]) =>
    scriptedDatabase([
      root(),
      roleOf('alice', 'OWNER'),
      receipt('visibility'),
      ...script,
    ]);
  const update = (isPublic: boolean): ExpectedStatement => ({
    statement: 'update "storyteller_profile" set "is_public"',
    values: [isPublic, profileId],
  });
  const enable = {
    ...scope,
    isPublic: true as const,
    expectedRevisionId: id(2),
  };
  const stale = visibility(head(3));
  assert.deepEqual(await changes.setVisibility(stale.db, enable), {
    status: 'stale-revision',
    headRevisionId: id(3),
  });
  const enabled = await changes.setVisibility(
    visibility(head(2), update(true), stored()).db,
    enable,
  );
  assert.ok(enabled.status === 'applied' && enabled.revisionId === id(2));
  const disabled = await changes.setVisibility(
    visibility(update(false), stored()).db,
    { ...scope, isPublic: false },
  );
  assert.ok(disabled.status === 'applied' && disabled.revisionId === null);
});

test('STL-15 STL-89 visibility: enabling names the expected head and disabling names none, or the input is refused before any query', async () => {
  for (const change of [
    { isPublic: true },
    { isPublic: false, expectedRevisionId: id(2) },
  ]) {
    const { db, statements } = scriptedDatabase();
    await assert.rejects(
      Promise.resolve(
        Reflect.apply(changes.setVisibility.bind(changes), undefined, [
          db,
          { ...scope, ...change },
        ]),
      ),
    );
    assert.deepEqual(statements, []);
  }
});

test('STL-73 a save writes nothing to the console', async () => {
  const written = (['log', 'info', 'warn', 'error', 'debug'] as const).map(
    (name) => vi.spyOn(console, name).mockImplementation(() => undefined),
  );
  const { db } = scriptedDatabase([
    root(),
    roleOf('alice', 'EDITOR'),
    receipt('save'),
    {
      statement: 'from "storyteller_profile_revision" where',
      values: [profileId],
      answer: storedRows([
        storedRow(storytellerProfileRevision, {
          ...revisionRow(2),
          body: 'Older.',
        }),
      ]),
    },
    skillLinks,
    { statement: 'insert into "storyteller_profile_revision"' },
    stored(),
  ]);
  assert.equal((await changes.save(db, save)).status, 'applied');
  assert.deepEqual(
    written.flatMap((each) => each.mock.calls),
    [],
  );
});

// (not built)
test.todo(
  'STL-53 a restore refuses a revision whose text does not match its digest',
);
