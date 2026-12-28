import { createSkillService } from '@offscreen/agents/skills';
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createDatabase, readDatabaseConfig } from '@offscreen/db';
import { contentRoot } from '../../test/fixtures/content.js';
import { ReleaseTreeService } from '../release-tree/release-tree.service.js';
import type { ValidatedProfile } from '../release-tree/release-tree.types.js';
import { SourceFileClient } from '../release-tree/source-file.client.js';
import {
  PublicationService,
  type BuiltinOperations,
  type OpenedDatabase,
} from './publication.service.js';

const releaseTree = new ReleaseTreeService(
  new SourceFileClient(),
  createSkillService(),
);

/** A handle that connects to nothing: every database step here is a stand-in. */
const database = createDatabase(
  readDatabaseConfig(
    { DATABASE_URL: 'postgres://nobody:x@127.0.0.1:1/none' },
    'storyteller-publish',
  ),
  () => undefined,
);

function must<T>(value: T | null | undefined, what = 'value'): T {
  if (value === null || value === undefined) {
    throw new Error(`expected ${what} to be present`);
  }
  return value;
}

async function committed(): Promise<ValidatedProfile[]> {
  const validated = await releaseTree.read(contentRoot);
  assert.ok(validated.ok);
  return validated.profiles;
}

const refuse = () => Promise.reject(new Error('not expected'));

/** The service over stand-in database steps, with what it printed and closed. */
function publication(
  profiles: ValidatedProfile[],
  steps: Partial<BuiltinOperations>,
  opened?: OpenedDatabase,
) {
  const lines: string[] = [];
  const closes: string[] = [];
  const service = new PublicationService(
    { read: () => Promise.resolve({ ok: true, profiles }) },
    { publish: refuse, readRelease: refuse, setArchived: refuse, ...steps },
    () =>
      opened ?? {
        ok: true,
        database: {
          db: database.db,
          close: () => {
            closes.push('closed');
            return Promise.resolve();
          },
        },
      },
    (line) => lines.push(line),
  );
  return { service, lines, closes };
}

const context = { operator: 'ops', sourceRef: null };

test('PUB-6 the publish recovery path: an unknown outcome settles only on the exact release', async () => {
  const profile = must(
    (await committed()).find(
      (candidate) => candidate.manifest.key === 'novelist',
    ),
    'the novelist profile',
  );
  const unknown: BuiltinOperations['publish'] = () =>
    Promise.resolve({
      status: 'unknown',
      failure: { operation: 'profile', phase: 'commit', sqlstate: '08006' },
    });
  const run = async (
    readRelease: BuiltinOperations['readRelease'],
    publish: BuiltinOperations['publish'] = unknown,
  ) => {
    const { service, lines } = publication([profile], { publish, readRelease });
    const { settled } = await service.publish('dir', context);
    return { line: lines.join('\n'), ok: settled };
  };
  const found = (manifestDigest: string) => () =>
    Promise.resolve({
      profileId: 'p',
      revisionId: 'r',
      manifestDigest,
    });
  const reads: unknown[] = [];

  assert.deepEqual(
    await run((_db, ...args) => {
      reads.push(args);
      return found(profile.manifestDigest)();
    }),
    {
      line: 'novelist replayed operation=profile phase=commit sqlstate=08006 readback=match',
      ok: true,
    },
  );
  assert.deepEqual(reads, [['novelist', profile.manifest.sourceSequence]]);
  assert.deepEqual(await run(() => Promise.resolve(undefined)), {
    line: 'novelist unknown operation=profile phase=commit sqlstate=08006 readback=absent',
    ok: false,
  });
  assert.deepEqual(await run(found('0'.repeat(64))), {
    line: 'novelist unknown operation=profile phase=commit sqlstate=08006 readback=mismatch',
    ok: false,
  });
  assert.deepEqual(
    await run(() =>
      Promise.reject(new Error('Failed query: select ... params: secret')),
    ),
    {
      line: 'novelist unknown operation=profile phase=commit sqlstate=08006 readback=failed',
      ok: false,
    },
  );
  // Definitive outcomes never read back.
  const noRead = () => Promise.reject(new Error('no readback'));
  assert.deepEqual(
    await run(noRead, () =>
      Promise.resolve({
        status: 'not-published',
        failure: { operation: 'profile', phase: 'rolled-back' },
      }),
    ),
    {
      line: 'novelist not-published operation=profile phase=rolled-back',
      ok: false,
    },
  );
  assert.deepEqual(
    await run(noRead, () =>
      Promise.resolve({
        status: 'refused',
        code: 'body-mismatch',
      }),
    ),
    { line: 'novelist refused:body-mismatch', ok: false },
  );
});

test('PUB-5 PUB-11 an unexpected publication error prints no message, fails the run and does not stop later profiles', async () => {
  const profiles = (await committed()).slice(0, 2);
  const [first, second] = profiles;
  const secret = 'SENTINEL-SECRET-postgres://admin:hunter2@db';
  const { service, lines, closes } = publication(profiles, {
    publish: (_db, _context, profile) => {
      if (profile.manifest.key === must(first).manifest.key) {
        return Promise.reject(
          new Error(`Failed query: insert ... params: ${secret}`, {
            cause: Object.assign(new Error(secret), {
              code: '23505',
              severity: 'ERROR',
            }),
          }),
        );
      }
      return Promise.resolve({
        status: 'published',
        profileId: 'p',
        revisionId: 'r',
        sourceSequence: profile.manifest.sourceSequence,
        manifestDigest: 'd',
      });
    },
  });
  const { settled } = await service.publish('dir', context);
  assert.equal(settled, false);
  assert.deepEqual(lines, [
    `${must(first).manifest.key} unexpected-error sqlstate=23505`,
    `${must(second).manifest.key} published`,
  ]);
  assert.doesNotMatch(lines.join('\n'), /SENTINEL|hunter2/);
  assert.deepEqual(closes, ['closed']);
});

test('PUB-7 an uncertain archive or restore is printed as unknown and never repeated', async () => {
  for (const [action, archived] of [
    ['archive', true],
    ['restore', false],
  ] as const) {
    const calls: unknown[] = [];
    const { service, lines, closes } = publication([], {
      setArchived: (_db, ...args) => {
        calls.push(args);
        return Promise.resolve({
          status: 'unknown',
          failure: { phase: 'commit', sqlstate: '08006' },
        });
      },
    });
    assert.deepEqual(await service[action]('novelist', 'ops'), {
      settled: false,
    });
    assert.deepEqual(calls, [['novelist', archived]]);
    assert.deepEqual(lines, [
      'novelist unknown phase=commit sqlstate=08006 operator="ops"',
    ]);
    assert.deepEqual(closes, ['closed']);
  }
});

test('PUB-8 the database is closed when a step fails', async () => {
  const { service, closes } = publication([], {});
  await assert.rejects(service.archive('novelist', 'ops'), /not expected/);
  assert.deepEqual(closes, ['closed']);
});

test('PUB-10 invalid database settings are returned by name and nothing is changed', async () => {
  const invalid: OpenedDatabase = {
    ok: false,
    refusal: 'Invalid database configuration: DATABASE_URL',
  };
  const { service, lines } = publication(await committed(), {}, invalid);
  const expected = { settled: false, refusal: invalid.refusal };
  assert.deepEqual(await service.publish('dir', context), expected);
  assert.deepEqual(await service.restore('novelist', 'ops'), expected);
  assert.deepEqual(lines, []);
});

test('PUB-2 a refused tree is returned before any database setting is read', async () => {
  const service = new PublicationService(
    releaseTree,
    { publish: refuse, readRelease: refuse, setArchived: refuse },
    () => {
      throw new Error('the database must not be opened');
    },
    () => undefined,
  );
  const result = await service.publish('/nonexistent-release-tree', context);
  assert.equal(result.settled, false);
  assert.match(String(result.refusal), /ENOENT/);
});
