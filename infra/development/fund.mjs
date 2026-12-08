// `pnpm dev:play fund <email>`: sponsors exactly one named, already signed-up user with synthetic
// (no money) funding. Runs with the migration role's DATABASE_URL, supplied by scripts/dev-actions.sh.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  assertScriptedPlayFunding,
  readFunding,
  writeFunding,
} from './config.mjs';
import { createLane, createSponsoredAccount } from './synthetic-funding.mjs';

const root = process.cwd();
const email = process.argv[2];
const usage = join(root, 'packages/commerce/usage');
const load = (path) => import(pathToFileURL(path).href);
const { createDatabase, readDatabaseConfig } = await load(
  join(root, 'packages/foundation/db/dist/src/index.js'),
);
const { executeAdminCommand } = await load(join(usage, 'dist/src/admin.js'));
const { Client } = createRequire(join(usage, 'package.json'))('pg');

const client = new Client({ connectionString: process.env.DATABASE_URL });
const database = createDatabase(
  readDatabaseConfig({ ...process.env, DB_POOL_MAX: '1' }),
  () => undefined,
);
try {
  if (!email) throw new Error('usage: fund.mjs <email>');
  assertScriptedPlayFunding(root);
  await client.connect();
  const users = await client.query('SELECT id FROM "user" WHERE email = $1', [
    email,
  ]);
  if (users.rowCount !== 1)
    throw new Error('no signed-up user has that email; sign up first');
  const userId = users.rows[0].id;
  const existing = await client.query(
    'SELECT 1 FROM usage_account WHERE owner_user_id = $1',
    [userId],
  );
  if (existing.rowCount !== 0)
    throw new Error('that user already has a Usage account');

  const operator = {
    operatorId: 'operator-development',
    reason: 'local synthetic funding',
    execute: (command) =>
      executeAdminCommand(
        database.db,
        { authorize: async () => ({ ok: true }) },
        command,
      ),
  };
  let funding = readFunding(root);
  if (!funding) {
    funding = { laneId: randomUUID(), accountIds: [] };
    const route = JSON.parse(
      readFileSync(new URL('./scripted-route.json', import.meta.url), 'utf8'),
    );
    await createLane(operator, route, funding.laneId);
  }
  const accountId = randomUUID();
  await createSponsoredAccount(operator, {
    accountId,
    userId,
    laneId: funding.laneId,
  });
  writeFunding(root, {
    laneId: funding.laneId,
    accountIds: [...funding.accountIds, accountId],
  });
  console.log('Funded. Restart `pnpm dev` so the API and Worker read it.');
} catch (error) {
  console.error(`dev fund: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.end();
  await database.close();
}
