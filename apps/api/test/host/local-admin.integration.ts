// Local Admin startup on a real checkout directory, its profile file and the repository's grant file.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import {
  chmodSync,
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, test } from 'vitest';
import { expectedAllowanceRights } from '@offscreen/admin';
import type { createDatabase } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import { CheckoutFilesClient } from '../../src/host/local-admin/checkout-files.client.js';
import { LocalAdminService } from '../../src/host/local-admin/local-admin.service.js';
import { database } from '../fixtures/api-app.js';
import { capturedLog } from '../fixtures/observation-log.js';

const GRANT_FILE = 'infra/development/admin-allowance-grants.sql';
const checkout = realpathSync(mkdtempSync(join(tmpdir(), 'admin-checkout-')));
afterAll(() => {
  rmSync(checkout, { recursive: true, force: true });
});
mkdirSync(join(checkout, 'infra/development'), { recursive: true });
copyFileSync(
  fileURLToPath(new URL(`../../../../${GRANT_FILE}`, import.meta.url)),
  join(checkout, GRANT_FILE),
);

const project = `offscreen-${createHash('sha256').update(checkout).digest('hex').slice(0, 16)}`;
const profilePath = join(checkout, '.env.admin');
const adminUrl = `postgresql://game_admin_allowance:${'a'.repeat(43)}@127.0.0.1:5432/game`;
const writeProfile = (mode = 0o600) => {
  writeFileSync(
    profilePath,
    [
      `ADMIN_PROJECT=${project}`,
      'ADMIN_USER_ID=user-1',
      'ADMIN_DESIGNATION_ID=11111111-1111-4111-8111-111111111111',
      'ADMIN_EXPIRES_AT=2999-01-01T00:00:00.000Z',
      `ADMIN_DATABASE_URL=${adminUrl}`,
      '',
    ].join('\n'),
  );
  chmodSync(profilePath, mode);
};
writeProfile();

const ARGV = ['--environment', project, '--profile', profilePath];
const ENV = {
  NODE_ENV: 'development',
  DATABASE_URL: 'postgresql://game_runtime:x@127.0.0.1:5432/game',
  ADMIN_DATABASE_URL: adminUrl,
};

/** What PostgreSQL reports for a login that holds exactly the grant file. */
const RIGHTS = expectedAllowanceRights(
  readFileSync(join(checkout, GRANT_FILE), 'utf8'),
);

// How the two login checks of the admin package begin.
const ALLOWANCE_CHECK = 'user_schemas AS (';
const RUNTIME_CHECK = 'audit AS (';

type OpenDatabase = typeof createDatabase;

/** Opens with a stand-in pool that answers the login check. */
async function open() {
  const configs: Parameters<OpenDatabase>[0][] = [];
  const { lines, logger } = capturedLog();
  const openDatabase: OpenDatabase = (config) => {
    configs.push(config);
    return database({
      db: scriptedDatabase([
        {
          statement: ALLOWANCE_CHECK,
          answer: RIGHTS.map((line) => ({ line })),
        },
      ]).db,
    });
  };
  const opening = new LocalAdminService(
    new CheckoutFilesClient(checkout),
    openDatabase,
  ).open(ARGV, {
    env: ENV,
    runtimeDb: scriptedDatabase([
      { statement: RUNTIME_CHECK, optional: true, answer: [] },
    ]).db,
    cookiePrefix: project,
    logger,
  });
  const admin = await opening.catch((error: unknown) => {
    assert.ok(error instanceof Error);
    return error;
  });
  return { admin, configs, lines };
}

test('API-67 a profile only its owner can read opens local Admin; one others can read is refused before a pool exists', async () => {
  const opened = await open();
  if (opened.admin instanceof Error) {
    throw opened.admin;
  }
  assert.equal(opened.configs.length, 1);
  await opened.admin.close();
  writeProfile(0o644);
  const readable = await open();
  assert.ok(readable.admin instanceof Error);
  assert.match(readable.admin.message, /mode 0600/);
  assert.deepEqual(readable.configs, []);
  assert.ok(!JSON.stringify(readable.lines).includes('postgresql:'));
});
