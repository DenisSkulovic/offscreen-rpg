// Ordinary gameplay: one shared account, a separate platform and account policy per lane, and
// accounting partitioned by transport.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import type { Database } from '@offscreen/db';
import { executeAdminCommand } from '../../src/admin.js';
import { projectRule, sampleNow } from '../../src/db/queries.js';
import {
  checkRules,
  openOperation,
  readSnapshot,
  reserveAttempt,
} from '../../src/operations.js';
import {
  admissionFor,
  attemptInputs,
  createAuthority,
  createAuthoritySchema,
  LIFETIME,
  LOCAL_DAY,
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

/** A live lane with its own platform policy, which activation requires. */
async function createLiveLane(
  op: Database['db'],
  laneId: string,
): Promise<void> {
  const run = (command: Record<string, unknown>) => runLive(op, command);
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
    kind: 'publish_policy',
    commandId: randomUUID(),
    laneId,
    scopeKind: 'platform',
    scopeKey: 'platform',
    expectedRevision: '0',
    rules: [LIFETIME('p-life', '10000000'), LOCAL_DAY('p-day', '10000000')],
  });
  await run({
    kind: 'resume_lane',
    commandId: randomUUID(),
    laneId,
    expectedRevision: '2',
    transport: 'live',
  });
}

async function runLive(op: Database['db'], command: Record<string, unknown>) {
  const result = await executeAdminCommand(op, operatorAuthority, {
    operatorId: OPERATOR_ID,
    reason: 'dual-lane',
    evidenceDigest: evidenceDigest(),
    commandId: randomUUID(),
    ...command,
  });
  assert.equal(result.status, 'applied', JSON.stringify(result));
}

function liveAuthority() {
  const scripted = createAuthority();
  return {
    checkCurrentAdmission: async (
      tx: Parameters<typeof scripted.checkCurrentAdmission>[0],
      admission: Parameters<typeof scripted.checkCurrentAdmission>[1],
      binding?: Parameters<typeof scripted.checkCurrentAdmission>[2],
    ) => {
      const answer = await scripted.checkCurrentAdmission(
        tx,
        admission,
        binding,
      );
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

test('each lane keeps its own policy and budget for the one shared account', async (t) => {
  const { p, op, rt } = await devEnv(t);
  const w = await setupWorld(p, op, {
    platformLifetime: '10000000',
    accountLifetime: '500000',
  });
  // The live lane has no policy at all yet: it must never borrow the scripted one.
  const liveId = randomUUID();
  await createLiveLane(op, liveId);
  const snapshot = (lane: string) =>
    rt.transaction((tx) =>
      readSnapshot(tx, { accountId: w.accountId, laneId: lane, storyId: null }),
    );
  const unfunded = await snapshot(liveId);
  assert.equal('refusal' in unfunded && unfunded.refusal, 'snapshot_missing');

  const publish = (
    laneId: string,
    kind: 'account',
    limit: string,
    expected: string,
  ) =>
    runLive(op, {
      kind: 'publish_policy',
      laneId,
      scopeKind: kind,
      scopeKey: w.accountId,
      expectedRevision: expected,
      rules: [LIFETIME('a-life', limit)],
    });
  // A zero real allowance: live refuses, scripted plays.
  await publish(liveId, 'account', '0', '0');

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

  const fits = (laneId: string, transport: 'scripted' | 'live', cap: bigint) =>
    rt.transaction(async (tx) => {
      const live = await readSnapshot(tx, {
        accountId: w.accountId,
        laneId,
        storyId: null,
      });
      assert.ok(!('refusal' in live), JSON.stringify(live));
      const facts = {
        accountId: w.accountId,
        laneId,
        storyId: null,
        scopeRevisions: live.revisions,
      };
      const checked = await checkRules(
        tx,
        facts,
        [{ ...admission, capMicrousd: cap }],
        await sampleNow(tx),
        transport,
      );
      return 'refusal' in checked ? checked.refusal : 'fits';
    });
  const status = async () => ({
    liveZero: await fits(liveId, 'live', 1n),
    scriptedHeld: await fits(w.laneId, 'scripted', 450000n),
    scriptedLeft: await fits(w.laneId, 'scripted', 100000n),
  });
  assert.deepEqual(await status(), {
    liveZero: 'rule_headroom',
    scriptedHeld: 'rule_headroom',
    scriptedLeft: 'fits',
  });

  // Raising the live allowance admits live and changes nothing for scripted.
  await publish(liveId, 'account', '300000', '1');
  assert.equal(await fits(liveId, 'live', 250000n), 'fits');
  assert.equal(await fits(liveId, 'live', 350000n), 'rule_headroom');
  assert.deepEqual(
    [
      await fits(w.laneId, 'scripted', 450000n),
      await fits(w.laneId, 'scripted', 100000n),
    ],
    ['rule_headroom', 'fits'],
  );
  // Live held money and the scripted hold are separate: scripted still holds 400000.
  const held = await rt.transaction(async (tx) => {
    const now = await sampleNow(tx);
    const rule = LIFETIME('a-life', '500000');
    const scope = { kind: 'account' as const, key: w.accountId };
    return {
      scripted: (await projectRule(tx, rule, scope, now, 'scripted')).held,
      live: (await projectRule(tx, rule, scope, now, 'live')).held,
    };
  });
  assert.ok(held.scripted >= 100000n);
  assert.equal(held.live, 0n);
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
  assert.equal(
    'reason' in mismatch && mismatch.reason,
    'lane_transport_mismatch',
  );
});
