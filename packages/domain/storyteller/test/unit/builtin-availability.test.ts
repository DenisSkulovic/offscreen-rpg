import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import { builtinRootId } from '../../src/builtins/builtin-identity.rules.js';
import { skillVersion, storytellerProfile } from '../../src/db/tables/index.js';
import {
  createProfilePinServices,
  createStorytellerPublishingServices,
} from '../../src/storyteller.module.js';

const novelistId = builtinRootId('novelist');
const rootRow = (key: string, archived: boolean) => ({
  statement: 'from "storyteller_profile" where',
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

test('archiving a built-in changes only a root that is its own and not already archived', async () => {
  const archive = (...facts: Parameters<typeof scriptedDatabase>[0] & {}) =>
    createStorytellerPublishingServices(
      scriptedDatabase(facts).db,
    ).builtinAvailability.setArchived('novelist', true);
  assert.deepEqual(
    await archive({ statement: 'from "storyteller_profile" where' }),
    { status: 'refused', code: 'not-found' },
  );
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

test('a lost COMMIT answer leaves availability unknown; a failure before COMMIT leaves it unchanged', async () => {
  const lost = Object.assign(new Error('lost'), { code: '08006' });
  assert.deepEqual(
    await createStorytellerPublishingServices(
      scriptedDatabase([
        rootRow('novelist', true),
        { statement: /^commit/i, answer: lost },
      ]).db,
    ).builtinAvailability.setArchived('novelist', true),
    { status: 'unknown', failure: { phase: 'commit', sqlstate: '08006' } },
  );
  assert.deepEqual(
    await createStorytellerPublishingServices(
      scriptedDatabase([
        { statement: 'from "storyteller_profile" where', answer: lost },
      ]).db,
    ).builtinAvailability.setArchived('novelist', true),
    {
      status: 'not-changed',
      failure: { phase: 'before-commit', sqlstate: '08006' },
    },
  );
});

test('a built-in release resolves to its pin only under the exact manifest digest', async () => {
  const resolve = (digest: string) =>
    createStorytellerPublishingServices(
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
    ).builtinReleases.resolve({ key: 'novelist', sourceSequence: 2, digest });
  assert.deepEqual(await resolve('a'.repeat(64)), {
    profileId: 'p',
    revisionId: 'r',
  });
  assert.equal(await resolve('b'.repeat(64)), undefined);
});

test('a skill source refuses a missing version and two versions of one skill name', async () => {
  const source = (names: readonly string[], ids: readonly string[]) =>
    createProfilePinServices().skillSources.open(
      scriptedDatabase([
        {
          statement: 'from "skill_version"',
          answer: storedRows(
            names.map((name) =>
              storedRow(skillVersion, {
                id: name,
                name,
                tree: { entries: {} },
              }),
            ),
          ),
        },
      ]).db,
      ids,
    );
  await assert.rejects(source([], ['a']), /skill version missing/);
  await assert.rejects(
    source(['craft', 'craft'], ['a', 'b']),
    /share one skill name/,
  );
});
