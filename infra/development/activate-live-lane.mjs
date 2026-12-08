// `pnpm dev:play activate-live-lane`: resume_lane on the provisioned live lane (migrator only).
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import {
  assertLivePlayProvisioning,
  readLiveActivationReceipt,
  readLiveBootstrapReceipt,
  readPlayLiveAuthorization,
  validateLivePlayRoute,
  writeLiveActivationReceipt,
} from './config.mjs';
import {
  LIVE_ACTIVATE_OPERATOR_ID,
  LIVE_ACTIVATE_REASON,
  buildResumeLaneCommand,
  manifestDigest,
  manifestOperatorAuthority,
} from './live-funding.mjs';
import {
  loadUsageAdmin,
  promptExactDigest,
  stampCommand,
} from './live-operator.mjs';

const root = process.cwd();
const { Client } = createRequire(
  join(root, 'packages/commerce/usage/package.json'),
)('pg');

const fail = (message) => {
  console.error(`dev activate-live-lane: ${message}`);
  process.exitCode = 1;
};

async function main() {
  const guards = assertLivePlayProvisioning(root);
  const bootstrap = readLiveBootstrapReceipt(root);
  if (!bootstrap) {
    throw new Error('live bootstrap receipt is missing; run provision-live first');
  }
  const authorization = readPlayLiveAuthorization(root);
  const sponsorship = authorization.sponsorship;
  if (!sponsorship) {
    throw new Error('authorization file has no sponsorship block');
  }
  if (sponsorship.laneId !== bootstrap.laneId) {
    throw new Error('sponsorship lane does not match bootstrap receipt');
  }
  const { priceDigest } = await validateLivePlayRoute(root);
  if (priceDigest !== bootstrap.routeDigest) {
    throw new Error('route price digest does not match bootstrap receipt');
  }

  const client = new Client({ connectionString: process.env.DATABASE_URL });
  const usage = await loadUsageAdmin(root);
  try {
    await client.connect();
    const lane = await client.query(
      `SELECT id, revision::text, mode::text, transport::text
       FROM usage_lane WHERE id = $1`,
      [bootstrap.laneId],
    );
    if (lane.rowCount !== 1) throw new Error('provisioned lane is missing');
    const row = lane.rows[0];
    if (row.transport !== 'live') throw new Error('lane transport is not live');
    if (row.mode === 'live_enabled') {
      console.log('Live lane is already enabled at revision', row.revision);
      return;
    }
    if (row.mode !== 'disabled') {
      throw new Error(`lane mode ${row.mode} refuses activation`);
    }

    let receipt = readLiveActivationReceipt(root);
    const commandId = receipt?.resumeCommandId ?? randomUUID();
    const bare = buildResumeLaneCommand({
      commandId,
      laneId: bootstrap.laneId,
      expectedRevision: row.revision,
    });
    const stamped = stampCommand(
      bare,
      LIVE_ACTIVATE_OPERATOR_ID,
      LIVE_ACTIVATE_REASON,
    );
    const commandDigest = usage.canonicalDigest(stamped);
    const digest = manifestDigest({
      target: guards.target,
      routeDigest: priceDigest,
      commandDigests: [commandDigest],
    });

    if (!receipt) {
      console.log('Mission: enable live lane for local qualification');
      console.log('Lane:', bootstrap.laneId);
      console.log('Account:', sponsorship.accountId);
      console.log('Actor:', sponsorship.actorId);
      console.log('Route:', `${sponsorship.routeId}@${sponsorship.routeVersion}`);
      console.log('Price digest:', priceDigest);
      console.log('Expected lane revision:', row.revision);
      console.log('Activation manifest digest:');
      console.log(digest);
      const approved =
        process.env.OFFSCREEN_LIVE_ACTIVATE_APPROVE === digest ||
        (await promptExactDigest(digest));
      if (!approved) {
        throw new Error('operator did not approve the activation digest');
      }
      receipt = {
        version: 1,
        laneId: bootstrap.laneId,
        manifestDigest: digest,
        routeDigest: priceDigest,
        resumeCommandId: commandId,
        expectedRevision: row.revision,
        commandDigest,
      };
      writeLiveActivationReceipt(root, receipt);
    } else if (
      receipt.manifestDigest !== digest ||
      receipt.expectedRevision !== row.revision
    ) {
      throw new Error(
        'activation receipt does not match current lane revision or route; inspect before continuing',
      );
    }

    const authority = manifestOperatorAuthority([receipt.commandDigest]);
    const result = await usage.executeAdminCommand(
      usage.database.db,
      authority,
      stamped,
    );
    if (result.status !== 'applied' && result.status !== 'sameCommand') {
      throw new Error(`usage resume_lane: ${result.status}`);
    }
    const after = await client.query(
      `SELECT mode::text, revision::text FROM usage_lane WHERE id = $1`,
      [bootstrap.laneId],
    );
    console.log(
      `Live lane enabled (mode=${after.rows[0]?.mode}, revision=${after.rows[0]?.revision}). Restart pnpm dev.`,
    );
  } finally {
    await client.end().catch(() => undefined);
    await usage.close();
  }
}

main().catch((error) => fail(error.message));