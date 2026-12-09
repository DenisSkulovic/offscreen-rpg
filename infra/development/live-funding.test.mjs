import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  assertCustodyReady,
  buildLiveBootstrapCommands,
  buildResumeLaneCommand,
  evidenceDigest,
  manifestDigest,
  manifestOperatorAuthority,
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

/** A client that answers the four custody reads from a described database. */
const custodyClient = ({ lanes = [], accounts = 0, unresolved = 0 }) => ({
  query: async (text) => {
    if (text.includes('GROUP BY transport')) {
      return {
        rows: lanes.map(([transport, count]) => ({ transport, count })),
      };
    }
    if (text.includes('owner_user_id')) {
      return { rowCount: accounts, rows: Array(accounts).fill({ id: 'a' }) };
    }
    return { rowCount: unresolved, rows: [] };
  },
});

test('live bootstrap accepts scripted beside live and refuses real custody conflicts', async () => {
  const ok = (db) => assertCustodyReady(custodyClient(db), 'user-1');
  await ok({});
  await ok({ lanes: [['scripted', 1]] });
  await ok({ lanes: [['scripted', 1]], accounts: 0 });
  await ok({
    lanes: [
      ['live', 1],
      ['scripted', 1],
    ],
    accounts: 1,
  });
  await assert.rejects(ok({ lanes: [['live', 2]] }), /multiple live/);
  await assert.rejects(ok({ lanes: [['scripted', 2]] }), /multiple scripted/);
  await assert.rejects(
    ok({ lanes: [['live', 1]], accounts: 2 }),
    /multiple Usage accounts/,
  );
  await assert.rejects(
    ok({ lanes: [['scripted', 1]], accounts: 1 }),
    /without a live lane/,
  );
  await assert.rejects(
    ok({ lanes: [['live', 1]], unresolved: 1 }),
    /unresolved live Usage custody/,
  );
});
