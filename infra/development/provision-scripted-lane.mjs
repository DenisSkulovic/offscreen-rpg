// `pnpm dev:play provision-scripted-lane`: ensures the built-in scripted gameplay lane exists.
// Uses the migrator role only; does not touch live lane financial state or allowances.
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { playConfigured, readPlayWriterRoutes } from './config.mjs';
import { ensureScriptedGameplayLane } from './synthetic-funding.mjs';

const root = process.cwd();
const usage = join(root, 'packages/commerce/usage');
const load = (path) => import(pathToFileURL(path).href);
const { createDatabase, readDatabaseConfig } = await load(
  join(root, 'packages/foundation/db/dist/src/index.js'),
);
const { executeAdminCommand } = await load(join(usage, 'dist/src/admin.js'));
const { Client } = createRequire(join(usage, 'package.json'))('pg');

const fail = (message) => {
  console.error(`dev provision-scripted-lane: ${message}`);
  process.exitCode = 1;
};

async function main() {
  if (!playConfigured(root)) {
    throw new Error('run first: pnpm dev:play prepare <worker-health-port>');
  }
  const routes = readPlayWriterRoutes(root);
  const route = routes.scripted;
  if (!route) throw new Error('built-in scripted route is missing');
  const database = createDatabase(
    readDatabaseConfig({ ...process.env, DB_POOL_MAX: '1' }),
    () => undefined,
  );
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await client.connect();
    const operator = {
      operatorId: 'operator-development',
      reason: 'local scripted gameplay lane',
      execute: (command) =>
        executeAdminCommand(
          database.db,
          { authorize: async () => ({ ok: true }) },
          command,
        ),
      query: (text, params) => client.query(text, params),
    };
    const receipt = await ensureScriptedGameplayLane(operator, route);
    console.log(
      receipt.created
        ? `Scripted lane ${receipt.laneId} created and enabled.`
        : `Scripted lane ${receipt.laneId} already matches; live state unchanged.`,
    );
  } finally {
    await client.end();
    await database.close();
  }
}

main().catch((error) => fail(error.message));