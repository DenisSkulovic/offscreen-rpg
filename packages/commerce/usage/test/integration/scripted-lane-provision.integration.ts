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

/** Probe operator INSERT failures without logging credentials (finance maps these to transaction_failed). */
async function operatorInsertDiagnostic(
  url: string,
  laneId: string,
): Promise<string> {
  return withClient(url, async (client) => {
    try {
      await client.query(
        `INSERT INTO usage_lane (
           id, issuer, billing_namespace, transport, mode, revision,
           last_resume_revision, route_approvals, changed_at
         ) VALUES (
           $1::uuid, 'diag-issuer', 'diag-ns', 'scripted', 'disabled', 1,
           0, '[]'::jsonb, now()
         )`,
        [laneId],
      );
      return '{"probe":"unexpected_insert_ok"}';
    } catch (error: unknown) {
      const layer = error as {
        code?: string;
        constraint?: string;
        message?: string;
      };
      return JSON.stringify({
        sqlstate: layer.code ?? null,
        constraint: layer.constraint ?? null,
        detail: layer.message?.replace(/password\S*/gi, '***') ?? null,
      });
    }
  });
}

async function runOperatorCommand(
  op: Database['db'],
  url: string,
  command: Record<string, unknown>,
) {
  const result = await executeAdminCommand(op, operatorAuthority, {
    commandId: randomUUID(),
    operatorId: 'operator-1',
    reason: 'scripted-lane-provision',
    evidenceDigest: evidenceDigest(),
    ...command,
  });
  if (result.status !== 'applied') {
    const diag =
      result.status === 'denied' && result.reason === 'transaction_failed'
        ? await operatorInsertDiagnostic(url, randomUUID())
        : undefined;
    assert.fail(
      `${JSON.stringify(result)}${diag === undefined ? '' : `; operator_db=${diag}`}`,
    );
  }
  return result;
}

async function provisionScriptedLane(op: Database['db'], url: string) {
  const run = (command: Record<string, unknown>) =>
    runOperatorCommand(op, url, command);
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
  const platformRevision = await withClient(url, async (c) => {
    const r = await c.query(
      `SELECT revision::text FROM usage_policy_revision
       WHERE scope_kind = 'platform' AND scope_key = 'platform'
       ORDER BY revision DESC LIMIT 1`,
    );
    return r.rows[0]?.revision as string | undefined;
  });
  if (platformRevision === undefined) {
    await run({
      kind: 'publish_policy',
      laneId,
      scopeKind: 'platform',
      scopeKey: 'platform',
      expectedRevision: '0',
      rules: [
        {
          key: 'p-life',
          limitMicrousd: '1000000000',
          window: { kind: 'lifetime' },
        },
        {
          key: 'p-day',
          limitMicrousd: '1000000000',
          window: { kind: 'local_day', zone: 'Europe/Vilnius' },
        },
      ],
    });
  }
  const laneRevision = await withClient(url, async (c) => {
    const r = await c.query(`SELECT revision::text FROM usage_lane WHERE id = $1::uuid`, [
      laneId,
    ]);
    return r.rows[0]?.revision as string;
  });
  await run({
    kind: 'resume_lane',
    laneId,
    expectedRevision: laneRevision,
    transport: 'scripted',
  });
  return laneId;
}

test('scripted lane provisioning reuses a lane and does not touch live allowance', async (t) => {
  const p = await provision(admin, 'dev');
  t.after(() => p.cleanup());
  await p.migrate();
  await p.grantSynthetic();
  const op = p.open(FX_OPERATOR, 'fx-op', 3).db;
  const url = p.urlOf(FX_OPERATOR);
  const liveLaneId = randomUUID();
  const accountId = randomUUID();
  const run = (command: Record<string, unknown>) =>
    runOperatorCommand(op, url, command);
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
      {
        key: 'p-day',
        limitMicrousd: '1000000',
        window: { kind: 'local_day', zone: 'Europe/Vilnius' },
      },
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