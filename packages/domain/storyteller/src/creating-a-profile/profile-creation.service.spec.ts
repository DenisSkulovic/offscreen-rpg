import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createSkillService } from '@offscreen/agents/skills';
import {
  scriptedDatabase,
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
  roleOf,
  root,
  skillLinks,
} from '../../test/fixtures/scripted-profiles.js';
import { requestDigest } from '../profiles/profile-identity.rules.js';
import { ProfileRepository } from '../profiles/profile.repository.js';
import { ReceiptRepository } from '../profiles/receipt.repository.js';
import { RevisionRepository } from '../profiles/revision.repository.js';
import { ProfileCreationService } from './profile-creation.service.js';

const creation = new ProfileCreationService(
  new ProfileRepository(),
  new RevisionRepository(),
  new ReceiptRepository(),
  createSkillService(),
);
const content = {
  name: 'Dry wit',
  description: '',
  body,
  presentation: {},
  skillVersionIds: [] as string[],
};
const scope = { actorId: 'alice', requestKey: 'k' };
const create = { ...scope, content };
const clone = { ...scope, sourceProfileId: profileId, sourceRevisionId: id(2) };

const noReceipt: ExpectedStatement = {
  statement: 'from "storyteller_profile_receipt"',
  values: ['alice', 'k'],
};
const newRoot = (rows = 1): ExpectedStatement => ({
  statement: 'insert into "storyteller_profile" ',
  values: ['custom'],
  answer: rows === 0 ? [] : [{ id: 'x' }],
});
const writes: ExpectedStatement[] = [
  {
    statement: 'insert into "storyteller_profile_member"',
    values: ['alice', 'OWNER'],
  },
  {
    statement: 'insert into "storyteller_profile_revision" ',
    values: [1, 'Dry wit', body, 'alice'],
  },
];
const stored = (rows = 1): ExpectedStatement => ({
  statement: 'insert into "storyteller_profile_receipt"',
  values: ['alice', 'k'],
  answer: rows === 0 ? [] : [{ id: 'x' }],
});
const inserted = (statements: readonly Statement[], table: string) =>
  statements.find((s) => s.text.startsWith(`insert into "${table}" `))
    ?.values ?? [];

test('STL-10 create writes the root, the actor as first owner, revision 1 and the receipt in one transaction', async () => {
  const run = async (actorId: string) => {
    const script = scriptedDatabase([
      { ...noReceipt, values: [actorId, 'create', 'k'] },
      newRoot(),
      {
        statement: 'insert into "storyteller_profile_member"',
        values: [actorId, 'OWNER'],
      },
      {
        statement: 'insert into "storyteller_profile_revision" ',
        values: [1, 'Dry wit', body, actorId],
      },
      { ...stored(), values: [actorId, 'k', 'create'] },
    ]);
    const result = await creation.create(script.db, { ...create, actorId });
    assert.ok(result.status === 'applied' && !result.replayed);
    assert.equal(script.statements[0]?.text, 'begin');
    assert.equal(script.statements.at(-1)?.text, 'commit');
    const [newProfile] = inserted(script.statements, 'storyteller_profile');
    assert.equal(newProfile, result.profileId);
    const receipt = inserted(script.statements, 'storyteller_profile_receipt');
    assert.ok(receipt.includes(result.profileId));
    assert.ok(receipt.includes(result.revisionId));
    return result.profileId;
  };
  const first = await run('alice');
  // The root id comes from the request, so the same request cannot make a second one.
  assert.equal(await run('alice'), first);
  assert.notEqual(await run('bob'), first);
});

test('STL-75 a create that names a skill set that cannot mount writes nothing', async () => {
  for (const [names, status] of [
    [['pacing'], 'unknown-skill'],
    [['pacing', 'pacing'], 'ambiguous-skill'],
  ] as const) {
    const { db } = scriptedDatabase([
      noReceipt,
      {
        statement: 'from "skill_version"',
        values: [id(5), id(6)],
        answer: names.map((name) => ({ name })),
      },
    ]);
    assert.deepEqual(
      await creation.create(db, {
        ...scope,
        content: { ...content, skillVersionIds: [id(6), id(5)] },
      }),
      { status },
    );
  }
});

test('STL-89 invalid content, key or source id is refused before any query', async () => {
  const { db, statements } = scriptedDatabase();
  await assert.rejects(
    creation.create(db, { ...scope, content: { ...content, name: ' ' } }),
  );
  await assert.rejects(creation.create(db, { ...create, requestKey: '' }));
  await assert.rejects(
    creation.clone(db, { ...clone, requestKey: 'k'.repeat(129) }),
  );
  await assert.rejects(creation.clone(db, { ...clone, sourceProfileId: 'p' }));
  await assert.rejects(creation.clone(db, { ...clone, sourceRevisionId: 'r' }));
  assert.deepEqual(statements, []);
});

test('STL-36 a root that exists is answered by the winner receipt, and is a fault without one', async () => {
  const digest = requestDigest('create', { content });
  const { db } = scriptedDatabase([
    { ...noReceipt, times: 1 },
    newRoot(0),
    { ...noReceipt, answer: receiptRow(digest) },
    root(),
    roleOf('alice', 'OWNER'),
  ]);
  assert.deepEqual(await creation.create(db, create), {
    status: 'applied',
    profileId,
    revisionId: id(3),
    replayed: true,
  });
  await assert.rejects(
    creation.create(scriptedDatabase([noReceipt, newRoot(0)]).db, create),
    /without a matching receipt/,
  );
});

test('STL-36 a receipt another request holds rolls the new profile back as a conflict', async () => {
  const { db, statements } = scriptedDatabase([
    noReceipt,
    newRoot(),
    ...writes,
    stored(0),
  ]);
  assert.deepEqual(await creation.create(db, create), {
    status: 'operation-conflict',
  });
  assert.equal(statements.at(-1)?.text, 'rollback');
});

test('STL-36 STL-77 a retried create is answered only to a member of the profile it made', async () => {
  const digest = requestDigest('create', { content });
  const retried = async (
    patch: object,
    role: 'OWNER' | 'EDITOR' | 'READER' | undefined,
    held = digest,
  ) =>
    creation.create(
      scriptedDatabase([
        { ...noReceipt, answer: receiptRow(held) },
        root(patch),
        roleOf('alice', role),
      ]).db,
      create,
    );
  const gone = { status: 'not-available' };
  assert.deepEqual(await retried({ is_public: true }, undefined), gone);
  assert.deepEqual(await retried({ is_archived: true }, 'EDITOR'), gone);
  assert.equal(
    (await retried({ is_archived: true }, 'OWNER')).status,
    'applied',
  );
  assert.equal((await retried({}, 'READER')).status, 'applied');
  assert.deepEqual(await retried({}, 'OWNER', 'f'.repeat(64)), {
    status: 'operation-conflict',
  });
  assert.deepEqual(
    await creation.create(
      scriptedDatabase([{ ...noReceipt, answer: receiptRow(digest) }, noRoot])
        .db,
      create,
    ),
    gone,
  );
});

test('STL-37 STL-16 a completed copy replays without its source being read', async () => {
  const digest = requestDigest('clone', {
    sourceProfileId: id(8),
    sourceRevisionId: id(2),
  });
  const { db, queries } = scriptedDatabase([
    { ...noReceipt, answer: receiptRow(digest) },
    root(),
    roleOf('alice', 'OWNER'),
  ]);
  const result = await creation.clone(db, {
    ...clone,
    sourceProfileId: id(8),
  });
  assert.ok(result.status === 'applied' && result.replayed);
  assert.equal(queries().length, 3);
  assert.ok(queries()[1]?.text.endsWith('for share'));
});

test('STL-16 STL-40 STL-35 a new copy needs current read access to the source', async () => {
  const sources: ExpectedStatement[][] = [
    [noRoot],
    [root(), roleOf('alice')],
    [root({ is_archived: true }), roleOf('alice', 'OWNER')],
    [root(), roleOf('alice', 'READER'), missing(2)],
  ];
  for (const source of sources) {
    const { db, queries } = scriptedDatabase([noReceipt, ...source]);
    assert.deepEqual(await creation.clone(db, clone), {
      status: 'not-available',
    });
    assert.ok(!queries().some(({ text }) => text.startsWith('insert')));
  }
});

test('STL-13 a public reader may copy only the current head', async () => {
  const { db } = scriptedDatabase([
    noReceipt,
    root({ is_public: true }),
    roleOf('alice'),
    exact(2),
    head(3),
  ]);
  assert.deepEqual(await creation.clone(db, clone), {
    status: 'stale-revision',
    headRevisionId: id(3),
  });
});

test('STL-16 STL-13 a member copies an older revision, and a public reader the head, into a new private profile it owns', async () => {
  for (const [role, script] of [
    ['READER', [exact(2)]],
    [undefined, [exact(2), head(2)]],
  ] as const) {
    const { db, queries } = scriptedDatabase([
      noReceipt,
      root({ is_public: true }),
      roleOf('alice', role),
      ...script,
      skillLinks,
      newRoot(),
      ...writes,
      stored(),
    ]);
    const result = await creation.clone(db, clone);
    assert.ok(result.status === 'applied' && !result.replayed);
    assert.notEqual(result.profileId, profileId);
    assert.ok(queries()[1]?.text.endsWith('for share'));
  }
});

test('STL-16 a copy keeps a presentation from before today’s bound as it is', async () => {
  const oversized = { k: 'a'.repeat(1017) };
  const { db, statements } = scriptedDatabase([
    noReceipt,
    root(),
    roleOf('alice', 'READER'),
    exact(2, { presentation: oversized }),
    skillLinks,
    newRoot(),
    ...writes,
    stored(),
  ]);
  assert.equal((await creation.clone(db, clone)).status, 'applied');
  assert.ok(
    inserted(statements, 'storyteller_profile_revision').includes(
      JSON.stringify(oversized),
    ),
  );
});

// (not built)
test.todo(
  'STL-53 a copy refuses a revision whose text does not match its digest',
);
