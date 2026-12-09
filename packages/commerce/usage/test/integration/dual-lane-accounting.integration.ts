// Ordinary gameplay: live and scripted lanes share policy but partition accounting by transport.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { Database } from '@offscreen/db';
import { executeAdminCommand } from '../../src/admin.js';
import { projectRule, sampleNow } from '../../src/db/queries.js';
import { checkRules, openOperation, reserveAttempt } from '../../src/operations.js';
import {
  admissionFor,
  attemptInputs,
  createAuthority,
  createAuthoritySchema,
  OPERATOR_ID,
  operatorAuthority,
  ROUTE,
  setupWorld,
  sha,
} from '../fixtures/authority.js';
import {
  connectAdmin,
  FX_OPERATOR,
  FX_RUNTIME,
  provision,
  type FixtureAdmin,
  type Profile,
} from '../fixtures/postgres.js';

let admin: FixtureAdmin;

before(async () => {
  admin = await connectAdmin();
});
after(async () => {
  await admin?.close();
});

const evidenceDigest = () => sha(`dual-lane:${randomUUID()}`);

async function devEnv(t: { after(fn: () => unknown): void }): Promise<{
  p: Profile;
  op: Database['db'];
  rt: Database['db'];
}> {
  const p = await provision(admin, 'dev');
  t.after(() => p.cleanup());
  await p.migrate();
  await createAuthoritySchema(p);
  await p.grantSynthetic();
  return {
    p,
    op: p.open(FX_OPERATOR, 'fx-op', 3).db,
    rt: p.open(FX_RUNTIME, 'fx-rt', 3).db,
  };
}

const LIVE_ROUTE = {
  ...ROUTE,
  routeId: 'live-route',
  priceDigest: sha('live-price'),
};

async function createLiveLane(op: Database['db'], laneId: string): Promise<void> {
  const base = {
    operatorId: OPERATOR_ID,
    reason: 'dual-lane',
    evidenceDigest: evidenceDigest(),
  };
  const run = async (command: Record<string, unknown>) => {
    const result = await executeAdminCommand(op, operatorAuthority, {
      ...base,
      ...command,
    });
    assert.equal(result.status, 'applied', JSON.stringify(result));
  };
  await run({
    kind: 'create_lane',
    commandId: laneId,
    issuer: 'live-issuer',
    billingNamespace: 'live-namespace',
    transport: 'live',
  });
  await run({
    kind: 'configure_lane',
    commandId: randomUUID(),
    laneId,
    expectedRevision: '1',
    routeApprovals: [{ ...LIVE_ROUTE, priceDigest: LIVE_ROUTE.priceDigest }],
    disable: false,
  });
  await run({
    kind: 'resume_lane',
    commandId: randomUUID(),
    laneId,
    expectedRevision: '2',
    transport: 'live',
  });
}

function liveAuthority() {
  const scripted = createAuthority();
  return {
    checkCurrentAdmission: async (
      tx: Parameters<typeof scripted.checkCurrentAdmission>[0],
      admission: Parameters<typeof scripted.checkCurrentAdmission>[1],
      binding?: Parameters<typeof scripted.checkCurrentAdmission>[2],
    ) => {
      const answer = await scripted.checkCurrentAdmission(tx, admission, binding);
      if (!answer.ok) {
        return answer;
      }
      return {
        ok: true as const,
        current: { ...(answer.current as object), transport: 'live' as const },
      };
    },
  };
}

test('protected operator commands: one lane per transport and duplicate issuer refusal', async (t) => {
  const { p, op } = await devEnv(t);
  await setupWorld(p, op, {
    platformLifetime: '10000000',
    accountLifetime: '500000',
  });
  const liveId = randomUUID();
  await createLiveLane(op, liveId);
  const dupLive = await executeAdminCommand(op, operatorAuthority, {
    commandId: randomUUID(),
    operatorId: OPERATOR_ID,
    reason: 'dual-lane',
    evidenceDigest: evidenceDigest(),
    kind: 'create_lane',
    issuer: 'another-live',
    billingNamespace: 'another-live-ns',
    transport: 'live',
  });
  assert.equal(dupLive.status, 'denied');
  assert.equal('reason' in dupLive && dupLive.reason, 'lane_exists');
  const dupScripted = await executeAdminCommand(op, operatorAuthority, {
    commandId: randomUUID(),
    operatorId: OPERATOR_ID,
    reason: 'dual-lane',
    evidenceDigest: evidenceDigest(),
    kind: 'create_lane',
    issuer: 'other-scripted',
    billingNamespace: 'other-scripted-ns',
    transport: 'scripted',
  });
  assert.equal(dupScripted.status, 'denied');
  assert.equal('reason' in dupScripted && dupScripted.reason, 'lane_exists');
  const dupIssuer = await executeAdminCommand(op, operatorAuthority, {
    commandId: randomUUID(),
    operatorId: OPERATOR_ID,
    reason: 'dual-lane',
    evidenceDigest: evidenceDigest(),
    kind: 'create_lane',
    issuer: 'live-issuer',
    billingNamespace: 'live-namespace',
    transport: 'live',
  });
  assert.equal(dupIssuer.status, 'denied');
});

test('scripted settlement does not reduce live rule headroom on the same account', async (t) => {
  const { p, op, rt } = await devEnv(t);
  const accountLimit = '500000';
  const w = await setupWorld(p, op, {
    platformLifetime: '10000000',
    accountLifetime: accountLimit,
  });
  await createLiveLane(op, randomUUID());

  const auth = createAuthority();
  const admission = admissionFor(w, 'story-a', '400000');
  const opened = await openOperation(rt, auth, admission);
  assert.equal(opened.status, 'opened');
  const inputs = attemptInputs(admission, opened.operationId, 1, '100000');
  const reserved = await reserveAttempt(
    rt,
    auth,
    opened.operationId,
    inputs.binding,
    inputs.quote,
  );
  assert.equal(reserved.status, 'reserved');

  const probe = {
    ...admission,
    taskId: randomUUID(),
    capMicrousd: '450000',
    scopeRevisions: admission.scopeRevisions,
  };
  const liveRules = await rt.transaction(async (tx) =>
    checkRules(
      tx,
      probe,
      [{ ...probe, capMicrousd: 450000n }],
      await sampleNow(tx),
      'live',
    ),
  );
  assert.equal('windows' in liveRules, true);

  const scriptedRules = await rt.transaction(async (tx) =>
    checkRules(
      tx,
      probe,
      [{ ...probe, capMicrousd: 450000n }],
      await sampleNow(tx),
      'scripted',
    ),
  );
  assert.equal('refusal' in scriptedRules && scriptedRules.refusal, 'rule_headroom');

  const heldOnly = await rt.transaction(async (tx) => {
    const now = await sampleNow(tx);
    const rule = {
      key: 'a-life',
      limitMicrousd: accountLimit,
      window: { kind: 'lifetime' as const },
    };
    const scriptedHeld = await projectRule(
      tx,
      rule,
      { kind: 'account', key: w.accountId },
      now,
      'scripted',
    );
    const liveHeld = await projectRule(
      tx,
      rule,
      { kind: 'account', key: w.accountId },
      now,
      'live',
    );
    return { scriptedHeld, liveHeld };
  });
  assert.ok(heldOnly.scriptedHeld.held >= 100000n);
  assert.equal(heldOnly.liveHeld.held, 0n);

  const projection = await rt.transaction(async (tx) => {
    const now = await sampleNow(tx);
    const rule = {
      key: 'a-life',
      limitMicrousd: accountLimit,
      window: { kind: 'lifetime' as const },
    };
    const live = await projectRule(
      tx,
      rule,
      { kind: 'account', key: w.accountId },
      now,
      'live',
    );
    const scripted = await projectRule(
      tx,
      rule,
      { kind: 'account', key: w.accountId },
      now,
      'scripted',
    );
    return { live, scripted };
  });
  assert.equal(projection.scripted.settledInWindow, 0n);
  assert.equal(projection.live.settledInWindow, 0n);
});

test('reserve rejects authority transport mismatch against the operation lane', async (t) => {
  const { p, op, rt } = await devEnv(t);
  const w = await setupWorld(p, op, {
    platformLifetime: '10000000',
    accountLifetime: '500000',
  });
  const auth = createAuthority();
  const admission = admissionFor(w, 'story-a', '100000');
  const opened = await openOperation(rt, auth, admission);
  assert.equal(opened.status, 'opened');
  const inputs = attemptInputs(admission, opened.operationId, 1, '10000');
  const mismatch = await reserveAttempt(
    rt,
    liveAuthority(),
    opened.operationId,
    inputs.binding,
    inputs.quote,
  );
  assert.equal(mismatch.status, 'denied');
  assert.equal('reason' in mismatch && mismatch.reason, 'lane_transport_mismatch');
});