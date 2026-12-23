import assert from 'node:assert/strict';
import { test } from 'node:test';
import { TransactionRollbackError } from 'drizzle-orm';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import type { PreparedBuiltinProfile } from '../../src/builtins/builtin.types.js';
import {
  createSkillPreparationServices,
  createStorytellerPublishingServices,
} from '../../src/storyteller.module.js';
import {
  skillBlob,
  skillVersion,
  storytellerBuiltinRelease,
  storytellerProfile,
  storytellerProfileRevision,
} from '../../src/db/tables/index.js';
import { release, withFixtureSkills } from '../fixtures/builtin-content.js';
import { must } from '../fixtures/must.js';
import { memorySource, skillMd } from '../fixtures/skills/memory-source.js';
import { builtinManifestSchema } from '../../src/builtins/builtin-manifest.schema.js';
import {
  builtinReleaseDigest,
  builtinRootId,
} from '../../src/builtins/builtin-identity.rules.js';
import { transactionFailure } from '../../src/builtins/transaction-outcome.rules.js';
import { canonicalDigest, canonicalJson } from '../../src/canonical.rules.js';
import {
  PROFILE_ROOT_NAMESPACE,
  requestDigest,
  uuidV5,
} from '../../src/profiles/profile-identity.rules.js';
import { profileContentSchema } from '../../src/profiles/profile.schema.js';

const baseManifest = {
  key: 'novelist',
  sourceSequence: 1,
  name: 'Novelist',
  description: 'Plain third-person narration.',
  profileFile: 'PROFILE.md',
  profileByteLength: 24,
  profileBodySha256:
    '0000000000000000000000000000000000000000000000000000000000000001',
  skills: [
    {
      name: 'scene-beats',
      sourceVersion: '1',
      treeDigest:
        'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    },
    {
      name: 'voice-tags',
      sourceVersion: '1',
      treeDigest:
        'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    },
  ],
};

const parseManifest = (patch: object) =>
  builtinManifestSchema.parse({ ...baseManifest, ...patch });

test('the manifest schema is strict', () => {
  assert.throws(() => parseManifest({ extra: true }));
});

test('release digest is stable under skill order', () => {
  const forward = parseManifest({
    skills: [
      {
        name: 'alpha',
        sourceVersion: '1',
        treeDigest:
          'cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc',
      },
      {
        name: 'beta',
        sourceVersion: '2',
        treeDigest:
          'dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd',
      },
    ],
  });
  const reversed = parseManifest({
    skills: [forward.skills[1], forward.skills[0]],
  });
  assert.equal(builtinReleaseDigest(forward), builtinReleaseDigest(reversed));
});

test('the release digest keeps the version 1 layout, the creative-defaults place always null', () => {
  const manifest = parseManifest({ skills: [] });
  assert.equal(
    builtinReleaseDigest(manifest),
    canonicalDigest([
      'offscreen-builtin-profile-v1',
      manifest.key,
      manifest.sourceSequence,
      manifest.name,
      manifest.description,
      null,
      manifest.profileByteLength,
      manifest.profileBodySha256,
      null,
      [],
    ]),
  );
});

test('STL-43 builtinRootId differs from a custom root id with the same key text', () => {
  const key = 'novelist';
  const customId = uuidV5(
    PROFILE_ROOT_NAMESPACE,
    canonicalJson([
      'actor-1',
      'create',
      key,
      requestDigest('create', {
        content: {
          name: 'Novelist',
          description: '',
          body: 'Body',
          presentation: {},
          skillVersionIds: [],
        },
      }),
    ]),
  );
  assert.notEqual(builtinRootId(key), customId);
});

test('a release may carry no skill and no creative defaults', () => {
  const manifest = (patch: object) =>
    builtinManifestSchema.safeParse({ ...baseManifest, ...patch });
  assert.ok(manifest({ skills: [] }).success);
  assert.ok(!manifest({ creativeDefaults: null }).success);
});

test('manifest and custom content share name and description rules', () => {
  const custom = (patch: object) =>
    profileContentSchema.safeParse({
      name: 'Novelist',
      description: '',
      body: 'Narrate.',
      ...patch,
    });
  const manifest = (patch: object) =>
    builtinManifestSchema.safeParse({ ...baseManifest, ...patch });
  for (const patch of [
    { name: 'a\0b' },
    { name: '  ' },
    { name: 'n'.repeat(121) },
    { description: 'd'.repeat(513) },
  ]) {
    assert.equal(manifest(patch).success, false, JSON.stringify(patch));
    assert.equal(custom(patch).success, false, JSON.stringify(patch));
  }
});

async function preparedFrom(files: Record<string, string>, name: string) {
  const prepared =
    await createSkillPreparationServices().skillPreparation.prepare(
      memorySource(files),
      name,
    );
  assert.equal(prepared.status, 'prepared');
  return prepared.skill;
}

test('publication integrity: an invalid body, or a body or skill set that does not match the manifest, is refused before any query', async () => {
  const novelist = await withFixtureSkills(
    release(
      {
        manifest: parseManifest({ skills: [] }),
        body: 'Narrate plainly.\n',
        skills: [],
      },
      1,
    ),
    ['scene-beats', 'voice-tags'],
  );
  const [firstSkill, ...others] = novelist.skills;
  const first = must(firstSkill, 'first skill');
  const extra = await preparedFrom(
    { 'extra/SKILL.md': skillMd('extra') },
    'extra',
  );
  const altered = await preparedFrom(
    { [`${first.name}/SKILL.md`]: skillMd(first.name, 'Different.\n') },
    first.name,
  );
  const cases: [string, PreparedBuiltinProfile, string][] = [
    [
      'valid other body',
      { ...novelist, body: `${novelist.body}More.\n` },
      'body-mismatch',
    ],
    ['blank body', { ...novelist, body: '  \n' }, 'invalid-content'],
    ['NUL in the body', { ...novelist, body: 'a\0b' }, 'invalid-content'],
    ['missing skill', { ...novelist, skills: others }, 'skill-mismatch'],
    [
      'extra skill',
      { ...novelist, skills: [...novelist.skills, extra] },
      'skill-mismatch',
    ],
    [
      'duplicate skill',
      { ...novelist, skills: [first, first, ...others.slice(1)] },
      'skill-mismatch',
    ],
    [
      'other tree, same name',
      { ...novelist, skills: [altered, ...others] },
      'skill-mismatch',
    ],
    [
      'duplicate manifest skill name',
      {
        ...novelist,
        manifest: {
          ...novelist.manifest,
          skills: [
            must(novelist.manifest.skills[0]),
            ...novelist.manifest.skills,
          ],
        },
      },
      'invalid-manifest',
    ],
  ];
  for (const [label, prepared, code] of cases) {
    assert.deepEqual(
      await createStorytellerPublishingServices(
        scriptedDatabase().db,
      ).publication.publish({ operator: 'op', sourceRef: null }, prepared),
      { status: 'refused', code },
      label,
    );
  }
});

const second = release(
  {
    manifest: parseManifest({ skills: [] }),
    body: 'Narrate plainly.\n',
    skills: [],
  },
  2,
);
const novelistId = builtinRootId('novelist');
const headId = '00000000-0000-4000-8000-000000000002';
const operator = { operator: 'op', sourceRef: null };
const rootHolding = (key: string) => [
  { statement: 'insert into "storyteller_profile"', values: [novelistId] },
  {
    statement: 'from "storyteller_profile" where',
    values: [novelistId],
    answer: storedRows([
      storedRow(storytellerProfile, {
        id: novelistId,
        kind: 'builtin',
        builtin_key: key,
      }),
    ]),
  },
];
const highestRecorded = (max: number) => ({
  statement: 'coalesce(max(',
  values: [novelistId],
  answer: [{ max }],
});

test('a recorded release replays, other content under its sequence conflicts, and an older sequence is stale', async () => {
  const recorded = (digest: string) => ({
    statement: 'from "storyteller_builtin_release"',
    values: [novelistId, 2],
    answer: storedRows([
      storedRow(storytellerBuiltinRelease, {
        manifest_digest: digest,
        revision_id: headId,
      }),
    ]),
  });
  const unrecorded = {
    statement: 'from "storyteller_builtin_release"',
    values: [novelistId, 2],
  };
  const manifestDigest = builtinReleaseDigest(second.manifest);
  const publish = (...facts: Parameters<typeof scriptedDatabase>[0] & {}) =>
    createStorytellerPublishingServices(
      scriptedDatabase(facts).db,
    ).publication.publish(operator, second);
  assert.deepEqual(
    await publish(...rootHolding('novelist'), recorded(manifestDigest)),
    {
      status: 'replayed',
      profileId: novelistId,
      revisionId: headId,
      sourceSequence: 2,
      manifestDigest,
    },
  );
  assert.deepEqual(
    await publish(...rootHolding('novelist'), recorded('f'.repeat(64))),
    { status: 'refused', code: 'conflict' },
  );
  assert.deepEqual(
    await publish(...rootHolding('novelist'), highestRecorded(3), unrecorded),
    { status: 'refused', code: 'stale' },
  );
  assert.deepEqual(await publish(...rootHolding('other')), {
    status: 'refused',
    code: 'integrity',
  });
});

test('a new release of unchanged content records the head revision; a lost COMMIT answer is unknown, not refused', async () => {
  const publish = (commit?: Error) =>
    createStorytellerPublishingServices(
      scriptedDatabase([
        ...rootHolding('novelist'),
        highestRecorded(1),
        {
          statement: 'from "storyteller_builtin_release"',
          values: [novelistId, 2],
        },
        {
          statement: 'from "storyteller_profile_revision" where',
          values: [novelistId],
          answer: storedRows([
            storedRow(storytellerProfileRevision, {
              id: headId,
              revision: 1,
              name: second.manifest.name,
              description: second.manifest.description,
              body: second.body,
              presentation: {},
            }),
          ]),
        },
        { statement: 'from "storyteller_profile_revision_skill"' },
        {
          statement: 'insert into "storyteller_builtin_release"',
          values: [novelistId, 2, headId, 'op'],
        },
        ...(commit ? [{ statement: /^commit/i, answer: commit }] : []),
      ]).db,
    ).publication.publish(operator, second);
  const published = await publish();
  assert.ok(published.status === 'published');
  assert.equal(published.revisionId, headId);
  assert.deepEqual(
    await publish(Object.assign(new Error('lost'), { code: '08006' })),
    {
      status: 'unknown',
      failure: { operation: 'profile', phase: 'commit', sqlstate: '08006' },
    },
  );
});

test('a skill that cannot be stored ends the publication before the profile, naming the skill', async () => {
  const withSkill = await withFixtureSkills(second, ['scene-beats']);
  const { db } = scriptedDatabase([
    {
      statement: 'pg_advisory_xact_lock',
      answer: Object.assign(new Error('lock timeout'), { code: '55P03' }),
    },
  ]);
  assert.deepEqual(
    await createStorytellerPublishingServices(db).publication.publish(
      operator,
      withSkill,
    ),
    {
      status: 'not-published',
      failure: { operation: 'skill', skill: 'scene-beats', sqlstate: '55P03' },
    },
  );
});

test('the first release of a profile appends revision 1 with its stored skill; a failure before COMMIT publishes nothing', async () => {
  const withSkill = await withFixtureSkills(second, ['scene-beats']);
  const skill = must(withSkill.skills[0]);
  const skillVersionId = '00000000-0000-4000-8000-000000000007';
  const stored = [
    { statement: 'pg_advisory_xact_lock' },
    {
      statement: 'from "skill_version"',
      values: [skill.digest],
      answer: storedRows([
        storedRow(skillVersion, {
          id: skillVersionId,
          name: skill.name,
          version: 1,
          digest: skill.digest,
          tree: skill.tree,
        }),
      ]),
    },
    {
      statement: 'from "skill_blob"',
      answer: storedRows(
        skill.blobs.map(({ hash, content, size }) =>
          storedRow(skillBlob, {
            hash,
            content,
            size,
            created_at: '2026-12-09 10:00:00+00',
          }),
        ),
      ),
    },
    {
      statement: 'from "skill_version"',
      values: [skillVersionId],
      answer: [{ name: skill.name }],
    },
  ];
  const { db } = scriptedDatabase([
    ...stored,
    ...rootHolding('novelist'),
    highestRecorded(0),
    { statement: 'from "storyteller_builtin_release"' },
    { statement: 'from "storyteller_profile_revision" where' },
    {
      statement: 'insert into "storyteller_profile_revision" ',
      values: [novelistId, 1, second.body, 'builtin:op'],
    },
    {
      statement: 'insert into "storyteller_profile_revision_skill"',
      values: [skillVersionId],
    },
    { statement: 'insert into "storyteller_builtin_release"' },
  ]);
  const result = await createStorytellerPublishingServices(
    db,
  ).publication.publish(operator, withSkill);
  assert.equal(result.status, 'published');
  const failing = scriptedDatabase([
    ...stored,
    {
      statement: 'insert into "storyteller_profile"',
      answer: new Error('connection lost'),
    },
  ]);
  assert.deepEqual(
    await createStorytellerPublishingServices(failing.db).publication.publish(
      operator,
      withSkill,
    ),
    {
      status: 'not-published',
      failure: { operation: 'profile', phase: 'before-commit' },
    },
  );
});

test('stored skill bytes that are not the skill refuse the publication before the profile', async () => {
  const withSkill = await withFixtureSkills(second, ['scene-beats']);
  const { db } = scriptedDatabase([
    { statement: 'pg_advisory_xact_lock' },
    { statement: 'from "skill_version"' },
    { statement: 'insert into "skill_blob"' },
    { statement: 'from "skill_blob"' },
  ]);
  assert.deepEqual(
    await createStorytellerPublishingServices(db).publication.publish(
      operator,
      withSkill,
    ),
    {
      status: 'refused',
      code: 'integrity-mismatch',
    },
  );
});

test('a COMMIT the server answers with a rollback is settled: nothing was published', () => {
  assert.deepEqual(transactionFailure(new TransactionRollbackError(), true), {
    settled: true,
    failure: { phase: 'rolled-back' },
  });
});
