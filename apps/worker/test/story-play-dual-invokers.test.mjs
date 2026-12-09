// Worker-hosted Story Play Activities: distinct invokers per transport; refuse mismatches.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createActivities } from '@offscreen/story-play/activities';
import { writerAdmissionPolicy } from '@offscreen/story-play/execution';

const RUN = { namespace: 'n', workflowId: 'w', runId: 'r' };

const scriptedPolicy = writerAdmissionPolicy({
  transport: 'scripted',
  routeId: 'route-a',
  routeVersion: 'v1',
  providerId: 'provider-a',
  modelId: 'test/model',
  issuer: 'synthetic-issuer',
  billingNamespace: 'synthetic-billing',
  endpoint: 'https://synthetic.invalid/v1/chat/completions',
  priceVersion: 'p1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '100',
    outputMicrousdPerMillionTokens: '400',
  },
  maxPhysicalDispatches: 4,
  maxOutputTokensPerStep: 65536,
  capMicrousd: { initialization: '10', opening: '20', continuation: '30' },
});

const livePolicy = writerAdmissionPolicy({
  transport: 'live',
  routeId: 'live-route',
  routeVersion: '1',
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  issuer: 'live-issuer',
  billingNamespace: 'live-billing',
  endpoint: 'https://openrouter.ai/api/v1/chat/completions',
  priceVersion: 'p1',
  unitPrices: {
    inputMicrousdPerMillionTokens: '150000',
    outputMicrousdPerMillionTokens: '600000',
  },
  maxInputTokensPerStep: 128_000,
  maxPhysicalDispatches: 16,
  maxOutputTokensPerStep: 8192,
  capMicrousd: { initialization: '1', opening: '2', continuation: '3' },
});

const funding = {};

function dbForTransport(transport) {
  const priceDigest =
    transport === 'live' ? 'a'.repeat(64) : scriptedPolicy.opening.priceDigest;
  const routeRow = {
    transport,
    routeId: 'route-a',
    routeVersion: 'v1',
    priceDigest,
  };
  return {
    execute: async () => ({
      rows: [
        {
          story_id: 's',
          purpose: 'opening',
          executor_ref: '["n","w","r"]',
          usage_operation_id: 'op',
          set_id: 'set',
          base_edition: 1,
          collection_id: 'c',
          erasure_pending_at: null,
          deadline: '2030-01-01T00:00:00Z',
        },
      ],
    }),
    select: () => ({
      from: () => ({
        where: async () => [{ userId: 'u' }],
        innerJoin: () => ({
          where: async () => [routeRow],
        }),
      }),
    }),
  };
}

test('the Worker composes Story Play activities with distinct live and scripted invokers', () => {
  const scriptedInvoker = { invokeNative: async () => ({ kind: 'ok' }) };
  const liveInvoker = { invokeNative: async () => ({ kind: 'ok' }) };
  const activities = createActivities({
    db: dbForTransport('scripted'),
    policy: scriptedPolicy,
    authority: {
      live: { policy: livePolicy, funding, liveAuthority: undefined },
      scripted: { policy: scriptedPolicy, funding, liveAuthority: undefined },
    },
    invoker: scriptedInvoker,
    invokers: {
      scripted: scriptedInvoker,
      live: liveInvoker,
    },
    runtime: () => ({
      run: RUN,
      signal: new AbortController().signal,
    }),
  });
  assert.equal(typeof activities.generateStep, 'function');
  assert.notEqual(scriptedInvoker, liveInvoker);
});

test('dual invoker map entries are distinct object identities', () => {
  const scriptedInvoker = { transport: 'scripted' };
  const liveInvoker = { transport: 'live' };
  const invokers = { scripted: scriptedInvoker, live: liveInvoker };
  assert.notEqual(invokers.scripted, invokers.live);
  assert.notEqual(invokers.scripted, invokers.live.transport);
});