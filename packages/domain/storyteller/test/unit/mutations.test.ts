import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { createStorytellerServices } from '../../src/index.js';
import {
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileReceipt,
  storytellerProfileRevision,
  type MemberRole,
} from '../../src/db/tables/index.js';
import { normalizeContent } from '../../src/profiles/content.rules.js';
import { profileContentSchema } from '../../src/profiles/profile.schema.js';
import { requestDigest } from '../../src/profiles/profile-identity.rules.js';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const profileId = id(1);
const scope = { actorId: 'alice', profileId, requestKey: 'k' };

const root: ExpectedStatement = {
  statement: 'from "storyteller_profile" where',
  values: [profileId],
  answer: storedRows([
    storedRow(storytellerProfile, {
      id: profileId,
      kind: 'custom',
      is_public: false,
      is_archived: false,
    }),
  ]),
};
const roleOf = (userId: string, role?: MemberRole): ExpectedStatement => ({
  statement: 'select "role" from "storyteller_profile_member"',
  values: [profileId, userId],
  answer: storedRows(
    role === undefined ? [] : [storedRow(storytellerProfileMember, { role })],
  ),
});
const receipt = (action: string, digest?: string): ExpectedStatement => ({
  statement: 'from "storyteller_profile_receipt"',
  values: ['alice', profileId, action, 'k'],
  answer: storedRows(
    digest === undefined
      ? []
      : [
          storedRow(storytellerProfileReceipt, {
            request_digest: digest,
            result_profile_id: profileId,
            result_revision_id: id(3),
          }),
        ],
  ),
});

const content = profileContentSchema.parse({
  name: 'Dry wit',
  description: '',
  body: 'Narrate plainly.',
});
const save = { ...scope, expectedRevisionId: id(2), content };
const digest = requestDigest('save', {
  profileId,
  expectedRevisionId: id(2),
  content: normalizeContent(content),
});

test('a retried save returns its stored result without looking at the head; other input under the key conflicts', async () => {
  const retried = (stored: string) =>
    createStorytellerServices().changes.save(
      scriptedDatabase([
        root,
        roleOf('alice', 'EDITOR'),
        receipt('save', stored),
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

test('a save by someone who may no longer edit is not-available before any receipt is read', async () => {
  for (const role of [undefined, 'READER'] as const) {
    const { db } = scriptedDatabase([root, roleOf('alice', role)]);
    assert.deepEqual(await createStorytellerServices().changes.save(db, save), {
      status: 'not-available',
    });
  }
});

test('a new save from a revision that is no longer the head is stale', async () => {
  const { db } = scriptedDatabase([
    root,
    roleOf('alice', 'EDITOR'),
    receipt('save'),
    {
      statement: 'from "storyteller_profile_revision"',
      values: [profileId],
      answer: storedRows([
        storedRow(storytellerProfileRevision, { id: id(3), revision: 2 }),
      ]),
    },
  ]);
  assert.deepEqual(await createStorytellerServices().changes.save(db, save), {
    status: 'stale-revision',
    headRevisionId: id(3),
  });
});

test('the last owner is neither demoted nor removed; with another owner both apply', async () => {
  const change = async (
    action: 'set-member' | 'remove-member',
    others: string[],
  ) => {
    const { db } = scriptedDatabase([
      root,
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
            {
              statement: 'insert into "storyteller_profile_receipt"',
              answer: [{ id: id(9) }],
            },
          ]),
    ]);
    const target = { ...scope, targetUserId: 'alice' };
    const result = await (action === 'set-member'
      ? createStorytellerServices().changes.setMember(db, {
          ...target,
          role: 'EDITOR',
        })
      : createStorytellerServices().changes.removeMember(db, target));
    return result.status;
  };
  for (const action of ['set-member', 'remove-member'] as const) {
    assert.equal(await change(action, []), 'last-owner', action);
    assert.equal(await change(action, ['bob']), 'applied', action);
  }
});

test('visibility: enabling names the expected head and disabling names none, or the input is refused before any query', async () => {
  for (const change of [
    { isPublic: true },
    { isPublic: false, expectedRevisionId: id(2) },
  ]) {
    const { db } = scriptedDatabase();
    const { changes } = createStorytellerServices();
    await assert.rejects(
      Promise.resolve(
        Reflect.apply(changes.setVisibility.bind(changes), undefined, [
          db,
          { ...scope, ...change },
        ]),
      ),
    );
  }
});

test('a save of a profile that does not exist is not-available', async () => {
  const { db } = scriptedDatabase([{ ...root, answer: [] }]);
  assert.deepEqual(await createStorytellerServices().changes.save(db, save), {
    status: 'not-available',
  });
});

test('saving the head unchanged returns the head; changed text appends the next revision', async () => {
  const saved = async (headBody: string) => {
    const script = scriptedDatabase([
      root,
      roleOf('alice', 'EDITOR'),
      receipt('save'),
      {
        statement: 'from "storyteller_profile_revision" where',
        values: [profileId],
        answer: storedRows([
          storedRow(storytellerProfileRevision, {
            id: id(2),
            name: content.name,
            description: content.description,
            presentation: {},
            revision: 4,
            body: headBody,
          }),
        ]),
      },
      { statement: 'from "storyteller_profile_revision_skill"' },
      ...(headBody === content.body
        ? []
        : [
            {
              statement: 'insert into "storyteller_profile_revision"',
              values: [profileId, 5, content.body, 'alice'],
            },
          ]),
      {
        statement: 'insert into "storyteller_profile_receipt"',
        values: [digest],
        answer: [{ id: id(9) }],
      },
    ]);
    const result = await createStorytellerServices().changes.save(
      script.db,
      save,
    );
    assert.ok(result.status === 'applied' && !result.replayed);
    return result.revisionId;
  };
  assert.equal(await saved(content.body), id(2));
  assert.notEqual(await saved('Older text.'), id(2));
});

test('a save naming a skill version that is not stored, or two of one name, is refused before it is written', async () => {
  const saved = (names: string[]) =>
    createStorytellerServices().changes.save(
      scriptedDatabase([
        root,
        roleOf('alice', 'EDITOR'),
        receipt('save'),
        {
          statement: 'from "storyteller_profile_revision" where',
          values: [profileId],
          answer: storedRows([
            storedRow(storytellerProfileRevision, { id: id(2), revision: 1 }),
          ]),
        },
        {
          statement: 'from "skill_version"',
          values: [id(5), id(6)],
          answer: names.map((name) => ({ name })),
        },
      ]).db,
      {
        ...save,
        content: { ...content, skillVersionIds: [id(5), id(6)] },
      },
    );
  assert.deepEqual(await saved(['pacing']), { status: 'unknown-skill' });
  assert.deepEqual(await saved(['pacing', 'pacing']), {
    status: 'ambiguous-skill',
  });
});
