import assert from 'node:assert/strict';
import { test } from 'vitest';
import { skillBlob, skillVersion } from '@offscreen/agents/db';
import { createSkillService } from '@offscreen/agents/skills';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import {
  builtin,
  withFixtureSkills,
} from '../../test/fixtures/builtin-content.js';
import { must } from '../../test/fixtures/must.js';
import {
  storytellerBuiltinRelease,
  storytellerProfile,
  storytellerProfileRevision,
} from '../db/tables/index.js';
import { ProfileRepository } from '../profiles/profile.repository.js';
import { RevisionRepository } from '../profiles/revision.repository.js';
import {
  builtinReleaseDigest,
  builtinRootId,
} from './builtin-identity.rules.js';
import { BuiltinPublishingService } from './builtin-publishing.service.js';
import { BuiltinReleaseRepository } from './builtin-release.repository.js';

const builtins = new BuiltinPublishingService(
  createSkillService(),
  new ProfileRepository(),
  new RevisionRepository(),
  new BuiltinReleaseRepository(),
);

const novelistId = builtinRootId('novelist');
const second = builtin('novelist', {
  sourceSequence: 2,
  body: 'Narrate plainly.\n',
});
const headId = '00000000-0000-4000-8000-000000000002';
const operator = { operator: 'op', sourceRef: null };
/** STL-34: a publisher and an availability change hold the root alone. */
const lockedRoot = /from "storyteller_profile" where .* for update$/s;
const rootHolding = (key: string) => [
  { statement: 'insert into "storyteller_profile"', values: [novelistId] },
  {
    statement: lockedRoot,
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

test('STL-23 STL-43 a recorded release replays, other content under its sequence conflicts, and an older sequence is stale', async () => {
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
    builtins.publish(scriptedDatabase(facts).db, operator, second);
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

test('STL-26 STL-71 a new release of unchanged content records the head revision; a lost COMMIT answer is unknown, not refused', async () => {
  const publish = (commit?: Error) =>
    builtins.publish(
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
      operator,
      second,
    );
  const published = await publish();
  assert.ok(published.status === 'published');
  assert.equal(published.revisionId, headId);
  assert.deepEqual(
    await publish(
      Object.assign(new Error('lost'), { code: '08006', severity: 'FATAL' }),
    ),
    {
      status: 'unknown',
      failure: { operation: 'profile', phase: 'commit', sqlstate: '08006' },
    },
  );
});

test('STL-24 STL-26 a skill that cannot be stored ends the publication before the profile, naming the skill', async () => {
  const withSkill = await withFixtureSkills(second, ['scene-beats']);
  const { db } = scriptedDatabase([
    {
      statement: 'pg_advisory_xact_lock',
      answer: Object.assign(new Error('lock timeout'), {
        code: '55P03',
        severity: 'ERROR',
      }),
    },
  ]);
  assert.deepEqual(await builtins.publish(db, operator, withSkill), {
    status: 'not-published',
    failure: { operation: 'skill', skill: 'scene-beats', sqlstate: '55P03' },
  });
});

test('STL-24 STL-26 STL-71 the first release of a profile appends revision 1 with its stored skill; a failure before COMMIT publishes nothing', async () => {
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
  const result = await builtins.publish(db, operator, withSkill);
  assert.equal(result.status, 'published');
  const failing = scriptedDatabase([
    ...stored,
    {
      statement: 'insert into "storyteller_profile"',
      answer: new Error('connection lost'),
    },
  ]);
  assert.deepEqual(await builtins.publish(failing.db, operator, withSkill), {
    status: 'not-published',
    failure: { operation: 'profile', phase: 'before-commit' },
  });
});

test('STL-24 stored skill bytes that are not the skill refuse the publication before the profile', async () => {
  const withSkill = await withFixtureSkills(second, ['scene-beats']);
  const { db } = scriptedDatabase([
    { statement: 'pg_advisory_xact_lock' },
    { statement: 'from "skill_version"' },
    { statement: 'insert into "skill_blob"' },
    { statement: 'from "skill_blob"' },
  ]);
  assert.deepEqual(await builtins.publish(db, operator, withSkill), {
    status: 'refused',
    code: 'integrity-mismatch',
  });
});

const rootRow = (key: string, archived: boolean) => ({
  statement: lockedRoot,
  values: [novelistId],
  answer: storedRows([
    storedRow(storytellerProfile, {
      id: novelistId,
      kind: 'builtin',
      builtin_key: key,
      is_archived: archived,
    }),
  ]),
});

test('STL-28 archiving a built-in changes only a root that is its own and not already archived', async () => {
  const archive = (...facts: Parameters<typeof scriptedDatabase>[0] & {}) =>
    builtins.setArchived(scriptedDatabase(facts).db, 'novelist', true);
  assert.deepEqual(await archive({ statement: lockedRoot }), {
    status: 'refused',
    code: 'not-found',
  });
  assert.deepEqual(await archive(rootRow('other', false)), {
    status: 'refused',
    code: 'integrity',
  });
  const ok = { status: 'ok', profileId: novelistId, archived: true };
  assert.deepEqual(await archive(rootRow('novelist', true)), {
    ...ok,
    changed: false,
  });
  assert.deepEqual(
    await archive(rootRow('novelist', false), {
      statement: 'update "storyteller_profile" set',
      values: [true, novelistId, 'builtin'],
    }),
    { ...ok, changed: true },
  );
});

test('STL-26 STL-28 a lost COMMIT answer leaves availability unknown; a failure before COMMIT leaves it unchanged', async () => {
  const lost = Object.assign(new Error('lost'), {
    code: '08006',
    severity: 'FATAL',
  });
  assert.deepEqual(
    await builtins.setArchived(
      scriptedDatabase([
        rootRow('novelist', true),
        { statement: /^commit/i, answer: lost },
      ]).db,
      'novelist',
      true,
    ),
    { status: 'unknown', failure: { phase: 'commit', sqlstate: '08006' } },
  );
  assert.deepEqual(
    await builtins.setArchived(
      scriptedDatabase([{ statement: lockedRoot, answer: lost }]).db,
      'novelist',
      true,
    ),
    {
      status: 'not-changed',
      failure: { phase: 'before-commit', sqlstate: '08006' },
    },
  );
});

test('STL-27 a built-in release resolves to its pin only under the exact manifest digest', async () => {
  const resolve = (digest: string) =>
    builtins.resolveRelease(
      scriptedDatabase([
        {
          statement: 'from "storyteller_builtin_release"',
          values: ['novelist', 2],
          answer: storedRows([
            {
              profile_id: 'p',
              revision_id: 'r',
              manifest_digest: 'a'.repeat(64),
            },
          ]),
        },
      ]).db,
      { key: 'novelist', sourceSequence: 2, digest },
    );
  assert.deepEqual(await resolve('a'.repeat(64)), {
    profileId: 'p',
    revisionId: 'r',
  });
  assert.equal(await resolve('b'.repeat(64)), undefined);
});

test('STL-25 a release that does not match its manifest is refused before any query', async () => {
  const { db, statements } = scriptedDatabase();
  assert.deepEqual(
    await builtins.publish(db, operator, {
      ...second,
      body: 'Other.\n',
    }),
    { status: 'refused', code: 'body-mismatch' },
  );
  assert.deepEqual(statements, []);
});

test('STL-75 a release whose skill set cannot mount writes no profile', async () => {
  const withSkill = await withFixtureSkills(second, ['scene-beats']);
  const stored = createSkillService();
  const skills = {
    persist: () =>
      Promise.resolve({
        status: 'published' as const,
        skillVersionId: '00000000-0000-4000-8000-000000000007',
        name: 'scene-beats',
        version: 1,
        digest: must(withSkill.skills[0]).digest,
        created: true,
      }),
    listNames: stored.listNames.bind(stored),
  };
  const service = new BuiltinPublishingService(
    skills,
    new ProfileRepository(),
    new RevisionRepository(),
    new BuiltinReleaseRepository(),
  );
  const { db } = scriptedDatabase([{ statement: 'from "skill_version"' }]);
  assert.deepEqual(await service.publish(db, operator, withSkill), {
    status: 'refused',
    code: 'unknown-skill',
  });
});

test('STL-71 STL-69 a release records its operator and source reference, and leaves the archive state alone', async () => {
  const { db, statements } = scriptedDatabase([
    ...rootHolding('novelist'),
    highestRecorded(1),
    { statement: 'from "storyteller_builtin_release"' },
    { statement: 'from "storyteller_profile_revision" where' },
    { statement: 'insert into "storyteller_profile_revision" ' },
    {
      statement: 'insert into "storyteller_builtin_release"',
      values: [
        novelistId,
        2,
        builtinReleaseDigest(second.manifest),
        'alice',
        'commit-1',
      ],
    },
  ]);
  const result = await builtins.publish(
    db,
    { operator: 'alice', sourceRef: 'commit-1' },
    second,
  );
  assert.equal(result.status, 'published');
  assert.ok(!statements.some(({ text }) => text.startsWith('update')));
});

test('STL-27 a release that is not recorded reads and resolves to nothing', async () => {
  const none = () =>
    scriptedDatabase([
      {
        statement: 'from "storyteller_builtin_release"',
        values: ['novelist', 3],
      },
    ]).db;
  assert.equal(await builtins.readRelease(none(), 'novelist', 3), undefined);
  assert.equal(
    await builtins.resolveRelease(none(), {
      key: 'novelist',
      sourceSequence: 3,
      digest: 'a'.repeat(64),
    }),
    undefined,
  );
});

test('STL-24 STL-25 a skill refusal ends the publication with its code and path', async () => {
  const withSkill = await withFixtureSkills(second, ['scene-beats']);
  const service = new BuiltinPublishingService(
    {
      persist: () =>
        Promise.resolve({
          status: 'refused' as const,
          code: 'binary-file' as const,
          path: 'assets/a.md',
        }),
      listNames: () => Promise.resolve([]),
    },
    new ProfileRepository(),
    new RevisionRepository(),
    new BuiltinReleaseRepository(),
  );
  const { db, statements } = scriptedDatabase();
  assert.deepEqual(await service.publish(db, operator, withSkill), {
    status: 'refused',
    code: 'binary-file',
    path: 'assets/a.md',
  });
  assert.deepEqual(statements, []);
});

// (not built): the change is made, and nothing says who made it.
test.fails(
  'STL-90 archiving a built-in leaves a record of its own beside the change',
  async () => {
    const { db, statements } = scriptedDatabase([
      rootRow('novelist', false),
      { statement: 'update "storyteller_profile" set' },
      { statement: /^insert into /, answer: [{ id: 'x' }] },
    ]);
    const result = await builtins.setArchived(db, 'novelist', true);
    if (result.status !== 'ok') {
      return; // Another failure than the missing record would pass here and show.
    }
    assert.ok(statements.some(({ text }) => text.startsWith('insert into ')));
  },
);

// (not built)
test.todo(
  'STL-90 the record of a release, and of an archiving or restoring, says why it was done',
);
