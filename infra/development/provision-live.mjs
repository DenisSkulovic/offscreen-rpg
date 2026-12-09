// `pnpm dev:play provision-live <email>`: gives an existing signed-up user a real Usage payer
// with zero live allowance, creating the disabled live lane first when there is none. An
// existing payer is reused and existing policies are kept. Migrator role only.
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { createRequire } from 'node:module';
import { stdin as input, stdout as output } from 'node:process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  assertLivePlayProvisioning,
  readLiveBootstrapReceipt,
  validateLivePlayRoute,
  writeLiveBootstrapReceipt,
} from './config.mjs';
import {
  manifestDigest,
  manifestOperatorAuthority,
  planLiveProvisioning,
  readLiveSetupState,
  runManifest,
  stampLiveCommands,
} from './live-funding.mjs';
import { ensureScriptedPolicies } from './synthetic-funding.mjs';

const root = process.cwd();
const email = process.argv[2];
const usage = join(root, 'packages/commerce/usage');
const load = (path) => import(pathToFileURL(path).href);
const { createDatabase, readDatabaseConfig } = await load(
  join(root, 'packages/foundation/db/dist/src/index.js'),
);
const { executeAdminCommand } = await load(join(usage, 'dist/src/admin.js'));
const { canonicalDigest } = await load(join(usage, 'dist/src/schemas.js'));
const { Client } = createRequire(join(usage, 'package.json'))('pg');

const fail = (message) => {
  console.error(`dev provision-live: ${message}`);
  process.exitCode = 1;
};

async function main() {
  if (!email) throw new Error('usage: provision-live.mjs <email>');
  const guards = assertLivePlayProvisioning(root);
  const { route, priceDigest } = await validateLivePlayRoute(root);
  const database = createDatabase(
    readDatabaseConfig({ ...process.env, DB_POOL_MAX: '1' }),
    () => undefined,
  );
  const client = new Client({ connectionString: process.env.DATABASE_URL });
  try {
    await client.connect();
    const users = await client.query('SELECT id FROM "user" WHERE email = $1', [
      email,
    ]);
    if (users.rowCount !== 1) {
      throw new Error('no signed-up user has that email; sign up first');
    }
    const userId = users.rows[0].id;
    const state = await readLiveSetupState(client, userId);
    const receipt = readLiveBootstrapReceipt(root);
    const plan = planLiveProvisioning({
      state,
      receipt,
      email,
      userId,
      route,
      priceDigest,
      newId: randomUUID,
    });
    const stamped = stampLiveCommands(plan.commands);
    const commandDigests = stamped.map((command) => canonicalDigest(command));
    const digest = manifestDigest({
      target: guards.target,
      routeDigest: priceDigest,
      commandDigests,
    });

    if (receipt?.email === email) {
      if (receipt.manifestDigest !== digest) {
        throw new Error(
          'bootstrap receipt does not match the current route and database; inspect before continuing',
        );
      }
    } else if (stamped.length > 0) {
      console.log('Live provisioning configuration digest:');
      console.log(digest);
      console.log('Route price digest:');
      console.log(priceDigest);
      const approved =
        process.env.OFFSCREEN_LIVE_BOOT_APPROVE === digest ||
        (await promptApproval(digest));
      if (!approved) {
        throw new Error('operator did not approve the configuration digest');
      }
      // Only the first bootstrap keeps a receipt, so it can be replayed exactly.
      if (plan.initializesLane) {
        writeLiveBootstrapReceipt(root, {
          version: 1,
          email,
          manifestDigest: digest,
          routeDigest: priceDigest,
          target: guards.target,
          commandDigests,
          reusesAccount: plan.reusesAccount,
          ...plan.ids,
        });
      }
    }

    const authority = manifestOperatorAuthority(commandDigests);
    await runManifest(
      (command) => executeAdminCommand(database.db, authority, command),
      stamped,
    );

    // The new payer also needs its simulated policy when a scripted lane is set up.
    const scripted = await client.query(
      `SELECT id::text FROM usage_lane WHERE transport = 'scripted'`,
    );
    if (scripted.rowCount === 1) {
      await ensureScriptedPolicies(
        {
          operatorId: 'operator-development',
          reason: 'local scripted gameplay lane',
          execute: (command) =>
            executeAdminCommand(
              database.db,
              { authorize: async () => ({ ok: true }) },
              command,
            ),
          query: (text, params) => client.query(text, params),
        },
        scripted.rows[0].id,
      );
    }

    console.log(
      "Live provisioning complete. A new lane stays disabled until activate-live-lane; the payer's live allowance is zero.",
    );
  } finally {
    await client.end().catch(() => undefined);
    await database.close();
  }
}

async function promptApproval(expected) {
  if (!process.stdin.isTTY) {
    return false;
  }
  const rl = createInterface({ input, output });
  try {
    const answer = await rl.question(
      `Type the configuration digest to approve provisioning (${expected}): `,
    );
    return answer.trim() === expected;
  } finally {
    rl.close();
  }
}

main().catch((error) => fail(error.message));
