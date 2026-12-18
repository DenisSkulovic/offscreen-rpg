import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { AuthorityDenied } from '@offscreen/stories';
import {
  composeStoryPlayAuthorities,
  requirePolicyForMode,
} from '../../../src/legacy/execution/story-authority.js';
import {
  readStoryExecutionMode,
  routeIdentityMatchesPolicy,
} from '../../../src/legacy/commands/story-execution-mode.js';
import { inspectionLaunchDeps } from '../../../src/legacy/inspection/launch.js';
import { createReadFence } from '../../../src/legacy/writing/attempts/read-fence.js';
import {
  writerAdmissionPolicy,
  type WriterAdmissionPolicy,
} from '../../../src/legacy/writing/route-policy.js';
import { selectAnswer } from '../../fixtures/scripted-world.js';

const ID = '11111111-1111-4111-8111-111111111111';
const routeFor = (transport: 'scripted') => ({
  transport,
  routeId: 'route-a',
  routeVersion: 'v1',
  providerId: 'provider-a',
  modelId: 'model-a',
  issuer: 'synthetic-issuer',
  billingNamespace: 'synthetic-billing',
  endpoint: 'https://synthetic.invalid/v1',
  priceVersion: 'p1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '100',
    outputMicrousdPerMillionTokens: '400',
  },
  maxPhysicalDispatches: 4,
  maxOutputTokensPerStep: 65536,
  capMicrousd: { initialization: '10', opening: '20', continuation: '30' },
});
const policyFor = (transport: 'scripted'): WriterAdmissionPolicy =>
  writerAdmissionPolicy(routeFor(transport));

test('Execution modes: a mode that is not configured is refused, never substituted', () => {
  const authority = composeStoryPlayAuthorities({
    scripted: policyFor('scripted'),
  });
  assert.equal(requirePolicyForMode(authority, 'scripted'), authority.scripted);
  assert.throws(
    () => requirePolicyForMode(authority, 'live'),
    /not configured for live/,
  );
});

test('Execution modes: a route configured for the other transport is refused at composition', () => {
  assert.throws(
    () => composeStoryPlayAuthorities({ live: policyFor('scripted') }),
    /does not match live/,
  );
});

test('Execution modes: a story reads the mode fixed on its first admission, and an unknown story has none', async () => {
  const modeOf = async (rows: readonly object[]) => {
    const { db } = scriptedDatabase(
      ({ text }) => selectAnswer(text, () => rows) ?? [],
    );
    return db.transaction((tx) => readStoryExecutionMode(tx, ID));
  };
  assert.equal(await modeOf([{ executionMode: 'live' }]), 'live');
  assert.equal(await modeOf([]), undefined);
});

test('Execution modes: a Usage row is accepted only for the configured route identity', () => {
  const policy = { routeId: 'r', routeVersion: '1', priceDigest: 'p' };
  assert.equal(routeIdentityMatchesPolicy(policy, policy), true);
  for (const field of ['routeId', 'routeVersion', 'priceDigest'] as const) {
    assert.equal(
      routeIdentityMatchesPolicy({ ...policy, [field]: 'other' }, policy),
      false,
    );
  }
});

test('Development inspection: outside the development deployment launch has no inspection or hold dependencies', () => {
  assert.deepEqual(inspectionLaunchDeps(undefined), {});
  assert.deepEqual(
    inspectionLaunchDeps({ OFFSCREEN_DEPLOYMENT: 'production' }),
    {},
  );
});

test('Development inspection: only a configured inspector may hold an opening at launch', async () => {
  const deps = inspectionLaunchDeps({
    OFFSCREEN_DEPLOYMENT: 'development-poc',
    DEV_INSPECTORS: ['dev-1'],
  });
  const { db } = scriptedDatabase(() => []);
  await db.transaction(async (tx) => {
    assert.equal(await deps.holdPermitted?.(tx, { userId: 'dev-1' }), true);
    assert.equal(await deps.holdPermitted?.(tx, { userId: 'someone' }), false);
  });
  assert.equal(typeof deps.designate, 'function');
});

const IDENTITY = {
  storyId: ID,
  userId: 'user-1',
  attemptId: ID,
  executorRef: 'exec-1',
};

async function fenceWith(attempt: object | undefined, canPlay = true) {
  const { db } = scriptedDatabase(
    ({ text }) =>
      selectAnswer(text, (table) => {
        if (table === 'story_member') {
          return [{ id: ID, canRead: true, canPlay, canAdmin: false }];
        }
        return attempt === undefined ? [] : [attempt];
      }) ?? [],
  );
  return db.transaction((tx) => createReadFence(IDENTITY)(tx));
}

const running = {
  id: ID,
  admissionId: ID,
  ordinal: 2,
  status: 'running',
  executorRef: 'exec-1',
  erasurePendingAt: null,
};

test('Writing execution: the read fence grants only a running attempt of the exact executor with no erasure pending', async () => {
  assert.deepEqual(await fenceWith(running), {
    memberId: ID,
    admissionId: ID,
    attemptId: ID,
    ordinal: 2,
  });
  for (const attempt of [
    undefined,
    { ...running, status: 'closed' },
    { ...running, executorRef: 'exec-2' },
    { ...running, erasurePendingAt: new Date() },
  ]) {
    await assert.rejects(() => fenceWith(attempt), AuthorityDenied);
  }
  await assert.rejects(() => fenceWith(running, false), AuthorityDenied);
});

test('Writing execution: a read fence needs a non-empty executor reference', () => {
  assert.throws(
    () => createReadFence({ ...IDENTITY, executorRef: '' }),
    RangeError,
  );
});
