// Scripted gameplay lane provisioning coexists with live lane and account allowance.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { Database } from '@offscreen/db';
import { executeAdminCommand } from '../../src/admin.js';
import { operatorAuthority, sha } from '../fixtures/authority.js';
import {
  connectAdmin,
  FX_OPERATOR,
  provision,
  withClient,
  type FixtureAdmin,
} from '../fixtures/postgres.js';

const scriptedRoute = {
  issuer: 'e2e-issuer',
  billingNamespace: 'e2e',
  routeId: 'e2e-route',
  routeVersion: '1',
  providerId: 'e2e-provider',
  modelId: 'e2e/scripted',
};

let admin: FixtureAdmin;

before(async () => {
  admin = await connectAdmin();
});
after(async () => {
  await admin?.close();
});

const evidenceDigest = () => sha(`scripted-lane:${randomUUID()}`);

async function provisionScriptedLane(op: Database['db'], url: string) {
  const run = async (command: Record<string, unknown>) => {
    const result = await executeAdminCommand(op, operatorAuthority, {
      commandId: randomUUID(),
      operatorId: 'operator-1',
      reason: 'scripted-lane-provision',
      evidenceDigest: evidenceDigest(),
      ...command,
    });
    assert.equal(result.status, 'applied', JSON.stringify(result));
  };
  const approval = {
    routeId: scriptedRoute.routeId,
    routeVersion: scriptedRoute.routeVersion,
    providerId: scriptedRoute.providerId,
    modelId: scriptedRoute.modelId,
  };
  const existing = await withClient(url, async (c) => {
    const r = await c.query(
      `SELECT id::text FROM usage_lane WHERE transport = 'scripted'`,
    );
    return r.rows[0]?.id as string | undefined;
  });
  if (existing) {
    return existing;
  }
  const laneId = randomUUID();
  await run({
    kind: 'create_lane',
    commandId: laneId,
    issuer: scriptedRoute.issuer,
    billingNamespace: scriptedRoute.billingNamespace,
    transport: 'scripted',
  });
  await run({
    kind: 'configure_lane',
    laneId,
    expectedRevision: '1',
    routeApprovals: [approval],
    disable: false,
  });
  await run({
    kind: 'publish_policy',
    laneId,
    scopeKind: 'platform',
    scopeKey: 'platform',
    expectedRevision: '0',
    rules: [
      { key: 'p-life', limitMicrousd: '1000000000', window: { kind: 'lifetime' } },
    ],
  });
  await run({
    kind: 'resume_lane',
    laneId,
    expectedRevision: '2',
    transport: 'scripted',
  });
  return laneId;
}

test('scripted lane provisioning reuses a lane and does not touch live allowance', async (t) => {
  const p = await provision(admin, 'dev');
  t.after(() => p.cleanup());
  await p.migrate();
  const op = p.open(FX_OPERATOR, 'fx-op', 3).db;
  const url = p.urlOf(FX_OPERATOR);
  const liveLaneId = randomUUID();
  const accountId = randomUUID();
  const run = async (command: Record<string, unknown>) => {
    const result = await executeAdminCommand(op, operatorAuthority, {
      commandId: randomUUID(),
      operatorId: 'operator-1',
      reason: 'scripted-lane-provision',
      evidenceDigest: evidenceDigest(),
      ...command,
    });
    assert.equal(result.status, 'applied', JSON.stringify(result));
  };
  await run({
    kind: 'create_lane',
    commandId: liveLaneId,
    issuer: 'live-issuer',
    billingNamespace: 'live-billing',
    transport: 'live',
  });
  await run({
    kind: 'configure_lane',
    laneId: liveLaneId,
    expectedRevision: '1',
    routeApprovals: [
      {
        routeId: 'live-route',
        routeVersion: '1',
        providerId: 'provider',
        modelId: 'model',
        priceDigest: 'a'.repeat(64),
      },
    ],
    disable: false,
  });
  await run({
    kind: 'publish_policy',
    laneId: liveLaneId,
    scopeKind: 'platform',
    scopeKey: 'platform',
    expectedRevision: '0',
    rules: [
      { key: 'p-life', limitMicrousd: '1000000', window: { kind: 'lifetime' } },
    ],
  });
  await run({
    kind: 'create_account',
    commandId: accountId,
    accountKey: `acct-${accountId}`,
    ownerUserId: randomUUID(),
    laneId: liveLaneId,
  });
  await run({
    kind: 'publish_policy',
    laneId: liveLaneId,
    scopeKind: 'account',
    scopeKey: accountId,
    expectedRevision: '0',
    rules: [
      {
        key: 'sponsored-lifetime',
        limitMicrousd: '500000',
        window: { kind: 'lifetime' },
      },
    ],
  });
  const allowanceBefore = await withClient(url, async (c) => {
    const r = await c.query(
      `SELECT rules FROM usage_policy_revision
       WHERE scope_kind = 'account' AND scope_key = $1::text
       ORDER BY revision DESC LIMIT 1`,
      [accountId],
    );
    return r.rows;
  });
  const first = await provisionScriptedLane(op, url);
  const second = await provisionScriptedLane(op, url);
  assert.equal(second, first);
  const allowanceAfter = await withClient(url, async (c) => {
    const r = await c.query(
      `SELECT rules FROM usage_policy_revision
       WHERE scope_kind = 'account' AND scope_key = $1::text
       ORDER BY revision DESC LIMIT 1`,
      [accountId],
    );
    return r.rows;
  });
  assert.deepEqual(allowanceAfter, allowanceBefore);
});