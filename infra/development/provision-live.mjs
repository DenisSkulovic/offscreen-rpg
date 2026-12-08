// `pnpm dev:play provision-live <email>`: provisions one disabled live lane and a real
// Usage payer with zero allowance for an existing signed-up user. Migrator role only.
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { createRequire } from 'node:module';
import { stdin as input, stdout as output } from 'node:process';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  assertLivePlayProvisioning,
  PLAY_AUTHORIZATION_FILE,
  readLiveBootstrapReceipt,
  validateLivePlayRoute,
  writeLiveBootstrapReceipt,
  writePlayLiveAuthorization,
} from './config.mjs';
import {
  LIVE_OPERATOR_ID,
  LIVE_OPERATOR_REASON,
  buildLiveBootstrapCommands,
  evidenceDigest,
  manifestDigest,
  manifestOperatorAuthority,
  runManifest,
} from './live-funding.mjs';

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

function stampCommand(command) {
  return {
    operatorId: LIVE_OPERATOR_ID,
    reason: LIVE_OPERATOR_REASON,
    evidenceDigest: evidenceDigest(command.commandId, command.kind),
    ...command,
  };
}

function idsFromReceipt(receipt) {
  return {
    laneId: receipt.laneId,
    accountId: receipt.accountId,
    configureLaneCommandId: receipt.configureLaneCommandId,
    platformPolicyCommandId: receipt.platformPolicyCommandId,
    controlAccountCommandId: receipt.controlAccountCommandId,
    accountPolicyCommandId: receipt.accountPolicyCommandId,
  };
}

function newIds() {
  return {
    laneId: randomUUID(),
    accountId: randomUUID(),
    configureLaneCommandId: randomUUID(),
    platformPolicyCommandId: randomUUID(),
    controlAccountCommandId: randomUUID(),
    accountPolicyCommandId: randomUUID(),
  };
}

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
    await assertCustodyReady(client, userId);

    let receipt = readLiveBootstrapReceipt(root);
    if (receipt && receipt.email !== email) {
      throw new Error('bootstrap receipt is for a different user');
    }
    const ids = receipt ? idsFromReceipt(receipt) : newIds();
    const bare = buildLiveBootstrapCommands({
      ...ids,
      route,
      priceDigest,
      userId,
    });
    const stamped = bare.map(stampCommand);
    const commandDigests = stamped.map((command) => canonicalDigest(command));
    const digest = manifestDigest({
      target: guards.target,
      routeDigest: priceDigest,
      commandDigests,
    });

    if (!receipt) {
      console.log('Live bootstrap configuration digest:');
      console.log(digest);
      console.log('Route price digest:');
      console.log(priceDigest);
      const approved =
        process.env.OFFSCREEN_LIVE_BOOT_APPROVE === digest ||
        (await promptApproval(digest));
      if (!approved) {
        throw new Error('operator did not approve the configuration digest');
      }
      receipt = {
        version: 1,
        email,
        manifestDigest: digest,
        routeDigest: priceDigest,
        target: guards.target,
        commandDigests,
        ...ids,
      };
      writeLiveBootstrapReceipt(root, receipt);
    } else if (receipt.manifestDigest !== digest) {
      throw new Error(
        'bootstrap receipt does not match the current route and database; inspect before continuing',
      );
    }

    const authority = manifestOperatorAuthority(receipt.commandDigests);
    await runManifest(
      (command) => executeAdminCommand(database.db, authority, command),
      stamped,
    );

    writePlayLiveAuthorization(root, {
      sponsorship: {
        actorId: userId,
        accountId: ids.accountId,
        laneId: ids.laneId,
        routeId: route.routeId,
        routeVersion: route.routeVersion,
        priceDigest,
        expiresAt: '2099-01-01T00:00:00.000Z',
      },
    });
    console.log(
      'Live bootstrap complete. Lane stays disabled; spending permission is separate.',
    );
    console.log(
      `Authorization written to ${PLAY_AUTHORIZATION_FILE}. Restart pnpm dev.`,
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

async function assertCustodyReady(client, userId) {
  const lanes = await client.query(
    'SELECT id, transport::text, mode::text FROM usage_lane',
  );
  if (lanes.rowCount > 1) throw new Error('multiple Usage lanes refuse bootstrap');
  const accounts = await client.query(
    'SELECT id, owner_user_id FROM usage_account WHERE owner_user_id = $1',
    [userId],
  );
  if (accounts.rowCount > 1) {
    throw new Error('multiple Usage accounts for that user refuse bootstrap');
  }
  if (accounts.rowCount === 1 && lanes.rowCount === 0) {
    throw new Error('incompatible Usage account without a lane');
  }
  const unresolved = await client.query(
    `SELECT 1 FROM usage_attempt WHERE state IN ('dispatch_committed', 'uncertain') LIMIT 1`,
  );
  if (unresolved.rowCount > 0) {
    throw new Error('unresolved Usage custody refuses bootstrap');
  }
  const foreignAccount = await client.query(
    'SELECT 1 FROM usage_account WHERE owner_user_id <> $1 LIMIT 1',
    [userId],
  );
  if (foreignAccount.rowCount > 0 && accounts.rowCount === 0) {
    throw new Error('another Usage payer is already present');
  }
}

main().catch((error) => fail(error.message));