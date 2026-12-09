import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  buildLiveBootstrapCommands,
  buildResumeLaneCommand,
  evidenceDigest,
  manifestDigest,
  manifestOperatorAuthority,
  planLiveProvisioning,
} from './live-funding.mjs';

const route = {
  transport: 'live',
  routeId: 'live-test',
  routeVersion: '1',
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  issuer: 'issuer',
  billingNamespace: 'ns',
  endpoint: 'https://openrouter.ai/api/v1/chat/completions',
  priceVersion: 'test',
  unitPrices: {
    inputMicrousdPerMillionTokens: '150000',
    outputMicrousdPerMillionTokens: '600000',
  },
  maxInputTokensPerStep: 128_000,
  maxOutputTokensPerStep: 8192,
  maxPhysicalDispatches: 16,
  capMicrousd: {
    initialization: '300000',
    opening: '250000',
    continuation: '200000',
  },
};

test('live bootstrap manifest stays stable for fixed command ids', () => {
  const laneId = '11111111-1111-4111-8111-111111111111';
  const accountId = '22222222-2222-4222-8222-222222222222';
  const ids = {
    laneId,
    accountId,
    configureLaneCommandId: '33333333-3333-4333-8333-333333333333',
    platformPolicyCommandId: '44444444-4444-4444-8444-444444444444',
    controlAccountCommandId: '55555555-5555-4555-8555-555555555555',
    accountPolicyCommandId: '66666666-6666-4666-8666-666666666666',
  };
  const commands = buildLiveBootstrapCommands({
    ...ids,
    route,
    priceDigest: 'a'.repeat(64),
    userId: 'user-1',
  });
  assert.equal(commands.length, 6);
  assert.equal(commands[0].transport, 'live');
  assert.equal(commands[1].disable, true);
  assert.equal(
    commands[5].rules[0].limitMicrousd,
    '0',
    'account sponsored lifetime starts at zero',
  );
  const digests = commands.map((command) =>
    createHash('sha256')
      .update(evidenceDigest(command.commandId, command.kind))
      .digest('hex'),
  );
  const first = manifestDigest({
    target: { project: 'p', database: 'game', role: 'game_migrate' },
    routeDigest: 'a'.repeat(64),
    commandDigests: digests,
  });
  const second = manifestDigest({
    target: { project: 'p', database: 'game', role: 'game_migrate' },
    routeDigest: 'a'.repeat(64),
    commandDigests: digests,
  });
  assert.equal(first, second);
});

test('resume_lane command includes live transport and expected revision', () => {
  const command = buildResumeLaneCommand({
    commandId: '77777777-7777-4777-8777-777777777777',
    laneId: '11111111-1111-4111-8111-111111111111',
    expectedRevision: '2',
  });
  assert.equal(command.kind, 'resume_lane');
  assert.equal(command.transport, 'live');
  assert.equal(command.expectedRevision, '2');
});

test('manifest authority allows only approved digests', async () => {
  const allowed = [
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
  ];
  const auth = manifestOperatorAuthority(allowed);
  assert.equal(
    (
      await auth.authorize(null, {
        operatorId: 'operator-live-bootstrap',
        kind: 'create_lane',
        laneId: randomUUID(),
        commandId: randomUUID(),
        commandDigest: allowed[0],
        evidenceDigest: 'b'.repeat(64),
      })
    ).ok,
    true,
  );
  assert.equal(
    (
      await auth.authorize(null, {
        operatorId: 'operator-live-bootstrap',
        kind: 'create_lane',
        laneId: randomUUID(),
        commandId: randomUUID(),
        commandDigest: 'c'.repeat(64),
        evidenceDigest: 'b'.repeat(64),
      })
    ).ok,
    false,
  );
});

const ROUTE_LANE = {
  id: '11111111-1111-4111-8111-111111111111',
  issuer: route.issuer,
  billing_namespace: route.billingNamespace,
  route_approvals: [
    {
      routeId: route.routeId,
      routeVersion: route.routeVersion,
      providerId: route.providerId,
      modelId: route.modelId,
      priceDigest: 'a'.repeat(64),
    },
  ],
};
const plan = ({ lane, payer, policies = [], receipt }) =>
  planLiveProvisioning({
    state: {
      lane,
      payer,
      hasPolicy: (kind, key) => policies.includes(`${kind}:${key}`),
    },
    receipt,
    email: 'a@example.com',
    userId: 'user-1',
    route,
    priceDigest: 'a'.repeat(64),
    newId: randomUUID,
  });
const kinds = (p) => p.commands.map((command) => command.kind);

test('first bootstrap creates the lane, and only creates a payer when the user has none', () => {
  assert.deepEqual(kinds(plan({})), [
    'create_lane',
    'configure_lane',
    'publish_policy',
    'create_account',
    'control_account',
    'publish_policy',
  ]);
  const reused = plan({ payer: { id: 'acct-1', enabled: true } });
  assert.deepEqual(kinds(reused), [
    'create_lane',
    'configure_lane',
    'publish_policy',
    'publish_policy',
  ]);
  assert.equal(reused.commands[3].scopeKey, 'acct-1');
  assert.equal(reused.initializesLane, true);
});

test('an existing live lane gets only what this user is missing', () => {
  const lane = ROUTE_LANE;
  assert.deepEqual(kinds(plan({ lane, policies: ['platform:platform'] })), [
    'create_account',
    'control_account',
    'publish_policy',
  ]);
  const payer = { id: 'acct-1', enabled: true };
  assert.deepEqual(kinds(plan({ lane, payer, policies: [] })), [
    'publish_policy',
    'publish_policy',
  ]);
  assert.deepEqual(
    plan({
      lane,
      payer,
      policies: ['platform:platform', 'account:acct-1'],
    }).commands,
    [],
    'a complete user changes nothing',
  );
});

test('a receipt replays its historical bootstrap exactly and only for its own user', () => {
  const first = plan({});
  const receipt = { email: 'a@example.com', ...first.ids };
  const again = plan({
    receipt,
    lane: { ...ROUTE_LANE, id: first.ids.laneId },
  });
  assert.deepEqual(again.commands, first.commands);
  assert.throws(
    () => plan({ receipt: { ...receipt, email: 'b@example.com' } }),
    /different user/,
  );
  assert.throws(
    () => plan({ receipt, lane: ROUTE_LANE }),
    /not the one in the bootstrap receipt/,
  );
});

test('a disabled payer or a lane that does not match the route is refused', () => {
  assert.throws(
    () => plan({ payer: { id: 'acct-1', enabled: false } }),
    /disabled/,
  );
  assert.throws(
    () => plan({ lane: { ...ROUTE_LANE, issuer: 'other' } }),
    /does not match the configured route/,
  );
});

test('a receipt resumes its half-built lane and disabled payer, but no other payer or lane', () => {
  const first = plan({});
  const receipt = { email: 'a@example.com', ...first.ids };
  const halfBuilt = {
    ...ROUTE_LANE,
    id: first.ids.laneId,
    route_approvals: [],
  };
  const own = { id: first.ids.accountId, enabled: false };
  assert.deepEqual(
    plan({ receipt, lane: halfBuilt, payer: own }).commands,
    first.commands,
  );
  assert.throws(
    () => plan({ receipt, lane: halfBuilt, payer: { ...own, id: 'other' } }),
    /not the one in the bootstrap receipt/,
  );
  assert.throws(() => plan({ payer: { id: 'x', enabled: false } }), /disabled/);
});
