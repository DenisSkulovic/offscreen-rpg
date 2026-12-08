// LIVE-BOOT-01 disposable proof: disabled live lane, one payer, zero allowance, replay safety.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { Database } from '@offscreen/db';
import { executeAdminCommand } from '../../src/admin.js';
import { liveSpendingAuthorityReady } from '../../src/live-admission.js';
import { canonicalDigest } from '../../src/schemas.js';
import {
  createAuthoritySchema,
  OPERATOR_ID as FIXTURE_OPERATOR_ID,
  operatorAuthority,
  ROUTE,
} from '../fixtures/authority.js';
import {
  connectAdmin,
  FX_OPERATOR,
  provision,
  withClient,
  type FixtureAdmin,
} from '../fixtures/postgres.js';

let admin: FixtureAdmin;

before(async () => {
  admin = await connectAdmin();
});
after(async () => {
  await admin?.close();
});

const evidenceDigest = (commandId: string, kind: string): string =>
  createHash('sha256').update(`${commandId}:${kind}`).digest('hex');

const OPERATOR_ID = 'operator-live-bootstrap';
const REASON = 'local live bootstrap';

async function devEnv(t: {
  after(fn: () => unknown): void;
}): Promise<{ p: Awaited<ReturnType<typeof provision>>; op: Database['db'] }> {
  const p = await provision(admin, 'dev');
  t.after(() => p.cleanup());
  await p.migrate();
  await createAuthoritySchema(p);
  await p.grantSynthetic();
  return { p, op: p.open(FX_OPERATOR, 'fx-op', 3).db };
}

function stamp(command: Record<string, unknown>) {
  const kind = String(command.kind);
  const commandId = String(command.commandId);
  return {
    operatorId: OPERATOR_ID,
    reason: REASON,
    evidenceDigest: evidenceDigest(commandId, kind),
    ...command,
  };
}

test('live bootstrap commands leave lane disabled with one enabled payer and zero allowance', async (t) => {
  const { p, op } = await devEnv(t);
  const laneId = randomUUID();
  const accountId = randomUUID();
  const priceDigest = 'a'.repeat(64);
  const userId = randomUUID();
  const commands = [
    stamp({
      kind: 'create_lane',
      commandId: laneId,
      issuer: 'live-issuer',
      billingNamespace: 'live-ns',
      transport: 'live',
    }),
    stamp({
      kind: 'configure_lane',
      commandId: randomUUID(),
      laneId,
      expectedRevision: '1',
      routeApprovals: [{ ...ROUTE, priceDigest }],
      disable: true,
    }),
    stamp({
      kind: 'publish_policy',
      commandId: randomUUID(),
      laneId,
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
    }),
    stamp({
      kind: 'create_account',
      commandId: accountId,
      accountKey: `acct-${accountId}`,
      ownerUserId: userId,
      laneId,
    }),
    stamp({
      kind: 'control_account',
      commandId: randomUUID(),
      accountId,
      laneId,
      expectedRevision: '1',
      enabled: true,
    }),
    stamp({
      kind: 'publish_policy',
      commandId: randomUUID(),
      laneId,
      scopeKind: 'account',
      scopeKey: accountId,
      expectedRevision: '0',
      rules: [
        { key: 'sponsored-lifetime', limitMicrousd: '0', window: { kind: 'lifetime' } },
      ],
    }),
  ];
  const allowed = new Set(commands.map((command) => canonicalDigest(command)));
  const authority = {
    authorize: async (_tx: unknown, request: { commandDigest: string }) =>
      allowed.has(request.commandDigest)
        ? ({ ok: true } as const)
        : ({ ok: false } as const),
  };
  for (const command of commands) {
    const result = await executeAdminCommand(op, authority, command);
    assert.equal(
      result.status,
      'applied',
      JSON.stringify(result),
    );
  }
  const replay = await executeAdminCommand(op, authority, commands[0]!);
  assert.equal(replay.status, 'sameCommand');
  await withClient(p.urlOf(FX_OPERATOR), async (client) => {
    const lane = await client.query(
      `SELECT mode::text, transport::text FROM usage_lane WHERE id = $1`,
      [laneId],
    );
    assert.equal(lane.rows[0]?.mode, 'disabled');
    assert.equal(lane.rows[0]?.transport, 'live');
    const accounts = await client.query(
      `SELECT count(*)::int AS n FROM usage_account WHERE enabled = true`,
    );
    assert.equal(accounts.rows[0]?.n, 1);
    const rule = await client.query(
      `SELECT rules FROM usage_policy_revision
       WHERE scope_kind = 'account' AND scope_key = $1 ORDER BY revision DESC LIMIT 1`,
      [accountId],
    );
    const rules = rule.rows[0]?.rules as Array<{ limitMicrousd: string }>;
    assert.equal(rules?.[0]?.limitMicrousd, '0');
    const actions = await client.query(
      `SELECT count(*)::int AS n FROM usage_admin_action`,
    );
    assert.equal(actions.rows[0]?.n, 6);
    for (const command of commands) {
      const again = await executeAdminCommand(op, authority, command);
      assert.equal(again.status, 'sameCommand');
    }
    assert.equal(
      (
        await client.query(`SELECT count(*)::int AS n FROM usage_lane`)
      ).rows[0]?.n,
      1,
    );
    assert.equal(
      (
        await client.query(`SELECT count(*)::int AS n FROM usage_account`)
      ).rows[0]?.n,
      1,
    );
    assert.equal(
      (
        await client.query(`SELECT count(*)::int AS n FROM usage_admin_action`)
      ).rows[0]?.n,
      6,
    );
    const conflictingLaneId = randomUUID();
    const conflictingLane = {
      operatorId: FIXTURE_OPERATOR_ID,
      reason: 'fixture',
      evidenceDigest: evidenceDigest(conflictingLaneId, 'create_lane'),
      kind: 'create_lane',
      commandId: conflictingLaneId,
      issuer: 'other',
      billingNamespace: 'other-ns',
      transport: 'live',
    };
    const blocked = await executeAdminCommand(
      op,
      operatorAuthority,
      conflictingLane,
    );
    assert.equal(blocked.status, 'denied');
    assert.equal('reason' in blocked && blocked.reason, 'lane_exists');
  });
});

test('manifest authority refuses commands outside the approved digest set', async (t) => {
  const { op } = await devEnv(t);
  const laneId = randomUUID();
  const command = stamp({
    kind: 'create_lane',
    commandId: laneId,
    issuer: 'live-issuer',
    billingNamespace: 'live-ns',
    transport: 'live',
  });
  const authority = {
    authorize: async () => ({ ok: false } as const),
  };
  const result = await executeAdminCommand(op, authority, command);
  assert.equal(result.status, 'denied');
});

test('live spending authority is ready after LIVE-ACTIVATE-01 fence retirement', () => {
  assert.equal(liveSpendingAuthorityReady(), true);
});