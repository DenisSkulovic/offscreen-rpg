// LIVE-ACTIVATE-01 provider-free qualification (disposable PostgreSQL; serial).
// Run with USAGE_TEST_LIVE_FENCE_OPEN=1 (see PROOF.md).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import type { Database } from '@offscreen/db';
import { executeAdminCommand } from '../../src/admin.js';
import { liveSpendingAuthorityReady } from '../../src/live-admission.js';
import { openOperation, type CurrentAdmission } from '../../src/operations.js';
import {
  canonicalDigest,
  livePermissionAssociationOf,
  type ScopeRevision,
} from '../../src/schemas.js';
import {
  admissionFor,
  createAuthority,
  createAuthoritySchema,
  PRICE,
  ROUTE,
  type Authority,
} from '../fixtures/authority.js';
import {
  connectAdmin,
  FX_OPERATOR,
  provision,
  withClient,
} from '../fixtures/postgres.js';

const FENCE_OPEN = process.env.USAGE_TEST_LIVE_FENCE_OPEN === '1';
const evidenceDigest = (commandId: string, kind: string): string =>
  createHash('sha256').update(`${commandId}:${kind}`).digest('hex');

const DISPOSABLE =
  process.env.USAGE_TEST_DISPOSABLE === '1' &&
  process.env.DB_TEST_ADMIN_URL !== undefined;

async function devEnv(
  admin: Awaited<ReturnType<typeof connectAdmin>>,
  t: { after(fn: () => unknown): void },
): Promise<{ p: Awaited<ReturnType<typeof provision>>; op: Database['db'] }> {
  const p = await provision(admin, 'dev');
  t.after(() => p.cleanup());
  await p.migrate();
  await createAuthoritySchema(p);
  await p.grantSynthetic();
  return { p, op: p.open(FX_OPERATOR, 'fx-op', 3).db };
}

function stamp(
  command: Record<string, unknown>,
  operatorId: string,
  reason: string,
) {
  const kind = String(command.kind);
  const commandId = String(command.commandId);
  return {
    operatorId,
    reason,
    evidenceDigest: evidenceDigest(commandId, kind),
    ...command,
  };
}

function createLiveAuthority(): Authority {
  const auth = createAuthority();
  const original = auth.checkCurrentAdmission.bind(auth);
  auth.checkCurrentAdmission = async (tx, admission, binding) => {
    const result = await original(tx, admission, binding);
    if (!result.ok) return result;
    const base = result.current as CurrentAdmission;
    const association = livePermissionAssociationOf(admission);
    const current: CurrentAdmission = {
      ...base,
      transport: 'live',
      ...(association === undefined
        ? {}
        : { livePermissionAssociation: association }),
    };
    return { ok: true, current };
  };
  return auth;
}

async function scopeVector(
  profile: Awaited<ReturnType<typeof provision>>,
  accountId: string,
): Promise<ScopeRevision[]> {
  return withClient(profile.urlOf(FX_OPERATOR), async (client) => {
    const rows: ScopeRevision[] = [];
    for (const [scopeKind, scopeKey] of [
      ['platform', 'platform'],
      ['account', accountId],
    ] as const) {
      const result = await client.query(
        `SELECT revision::text, digest FROM usage_policy_revision
         WHERE scope_kind = $1 AND scope_key = $2
         ORDER BY revision DESC LIMIT 1`,
        [scopeKind, scopeKey],
      );
      const row = result.rows[0];
      if (row) {
        rows.push({
          scopeKind,
          scopeKey,
          revision: row.revision,
          digest: row.digest,
        });
      }
    }
    return rows;
  });
}

test('production fence stays closed without qualification env', () => {
  const prior = process.env.USAGE_TEST_LIVE_FENCE_OPEN;
  delete process.env.USAGE_TEST_LIVE_FENCE_OPEN;
  assert.equal(liveSpendingAuthorityReady(), false);
  if (prior !== undefined) process.env.USAGE_TEST_LIVE_FENCE_OPEN = prior;
});

test(
  'enabled live lane with zero allowance refuses admission without usage_operation rows',
  {
    skip: !DISPOSABLE
      ? 'USAGE_TEST_DISPOSABLE=1 and DB_TEST_ADMIN_URL required'
      : FENCE_OPEN
        ? false
        : 'USAGE_TEST_LIVE_FENCE_OPEN=1 required',
  },
  async (t) => {
    const admin = await connectAdmin();
    t.after(() => admin.close());
    assert.equal(liveSpendingAuthorityReady(), true);
    const { p, op } = await devEnv(admin, t);
    const laneId = randomUUID();
    const accountId = randomUUID();
    const userId = `user-${randomUUID()}`;
    const actorId = userId;
    const operatorId = 'operator-live-activate';
    const commands = [
      stamp(
        {
          kind: 'create_lane',
          commandId: laneId,
          issuer: 'live-issuer',
          billingNamespace: 'live-ns',
          transport: 'live',
        },
        operatorId,
        'qualification',
      ),
      stamp(
        {
          kind: 'configure_lane',
          commandId: randomUUID(),
          laneId,
          expectedRevision: '1',
          routeApprovals: [{ ...ROUTE, priceDigest: PRICE }],
          disable: true,
        },
        operatorId,
        'qualification',
      ),
      stamp(
        {
          kind: 'publish_policy',
          commandId: randomUUID(),
          laneId,
          scopeKind: 'platform',
          scopeKey: 'platform',
          expectedRevision: '0',
          rules: [
            {
              key: 'p-life',
              limitMicrousd: '1000000',
              window: { kind: 'lifetime' },
            },
          ],
        },
        operatorId,
        'qualification',
      ),
      stamp(
        {
          kind: 'create_account',
          commandId: accountId,
          accountKey: `acct-${accountId}`,
          ownerUserId: userId,
          laneId,
        },
        operatorId,
        'qualification',
      ),
      stamp(
        {
          kind: 'control_account',
          commandId: randomUUID(),
          accountId,
          laneId,
          expectedRevision: '1',
          enabled: true,
        },
        operatorId,
        'qualification',
      ),
      stamp(
        {
          kind: 'publish_policy',
          commandId: randomUUID(),
          laneId,
          scopeKind: 'account',
          scopeKey: accountId,
          expectedRevision: '0',
          rules: [
            {
              key: 'sponsored-lifetime',
              limitMicrousd: '0',
              window: { kind: 'lifetime' },
            },
          ],
        },
        operatorId,
        'qualification',
      ),
      stamp(
        {
          kind: 'resume_lane',
          commandId: randomUUID(),
          laneId,
          expectedRevision: '2',
          transport: 'live',
        },
        operatorId,
        'qualification',
      ),
    ];
    const allowed = new Set(commands.map((c) => canonicalDigest(c)));
    const operatorAuthority = {
      authorize: async (_tx: unknown, request: { commandDigest: string }) =>
        allowed.has(request.commandDigest)
          ? ({ ok: true } as const)
          : ({ ok: false } as const),
    };
    for (const command of commands) {
      const result = await executeAdminCommand(op, operatorAuthority, command);
      assert.equal(result.status, 'applied', JSON.stringify(result));
    }
    const { seedAuthority } = await import('../fixtures/authority.js');
    await seedAuthority(p, {
      actorId,
      accountId,
      beneficiaryUserId: userId,
      storyId: null,
      validForMinutes: 120,
    });
    const scopeRevisions = await scopeVector(p, accountId);
    const permissionId = '00000000-0000-4000-8000-000000000099';
    const permissionDigest = 'c'.repeat(64);
    const admission = {
      ...admissionFor(
        {
          laneId,
          accountId,
          actorId,
          beneficiaryUserId: userId,
          storyId: null,
          scopeRevisions,
        },
        'task-zero',
        '1000',
        {
          purpose: 'initialization',
          beneficiaryUserId: userId,
          priceDigest: PRICE,
        },
      ),
      livePermissionId: permissionId,
      livePermissionDigest: permissionDigest,
      liveMissionKey: 'launch-1',
    };
    const opened = await openOperation(op, createLiveAuthority(), admission);
    assert.deepEqual(opened, { status: 'denied', reason: 'rule_headroom' });
    const ops = await withClient(p.urlOf(FX_OPERATOR), async (client) => {
      const result = await client.query(
        `SELECT count(*)::int AS n FROM usage_operation`,
      );
      return result.rows[0]?.n ?? -1;
    });
    assert.equal(ops, 0);
  },
);