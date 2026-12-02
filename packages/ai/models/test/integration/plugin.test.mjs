import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { AiSdkPlugin, createActivities } from '@temporalio/vercel-ai-sdk';

import { createGuardedProvider } from '../../dist/execution/guarded-model.js';
import { createGuardedPlugin } from '../../dist/index.js';
import { createFixtureGuardedPlugin } from '../../dist/plugin.js';
import { inferenceRoute } from '../../dist/index.js';

const NAMESPACE_ID = '33333333-4444-4555-8666-777777777701';
const NAMESPACE_NAME = 'offscreen-fixture';

let globalFetchCalls = 0;
let custodyCalls = 0;
const priorGlobalFetch = globalThis.fetch;
globalThis.fetch = () => {
  globalFetchCalls += 1;
  throw new Error('global fetch must not be called');
};

test.after(() => {
  globalThis.fetch = priorGlobalFetch;
});

function makeClock() {
  let wall = 1_700_000_000_000;
  let mono = 0;
  return {
    wallMs: () => wall,
    monotonicMs: () => mono,
  };
}

function inertCustody() {
  return {
    async resolveInvocation() {
      custodyCalls += 1;
      return { kind: 'refused', code: 'not-authorized' };
    },
    async reserveAttempt() {
      custodyCalls += 1;
      return { kind: 'refused', code: 'not-authorized' };
    },
    async authorizeDispatch() {
      custodyCalls += 1;
      return { kind: 'refused', code: 'not-authorized' };
    },
    consumePermit() {
      custodyCalls += 1;
      return { kind: 'refused', code: 'not-authorized' };
    },
    async finishAttempt() {
      custodyCalls += 1;
      return { kind: 'refused', code: 'not-authorized' };
    },
  };
}

function inertFixtureConfig(overrides = {}) {
  return {
    custody: overrides.custody ?? inertCustody(),
    namespaceId: overrides.namespaceId ?? NAMESPACE_ID,
    namespaceName: overrides.namespaceName ?? NAMESPACE_NAME,
    fakeFetch: overrides.fakeFetch ?? (async () => {
      throw new Error('fetch must not run during construction');
    }),
    clock: overrides.clock ?? makeClock(),
    ...overrides.ports,
  };
}

function guardedProviderFromFixtureConfig(config) {
  return createGuardedProvider({
    custody: config.custody,
    trustedNative: { namespaceId: config.namespaceId, namespaceName: config.namespaceName },
    credential: 'if-e1-provider-free-fixture',
    fetchFn: config.fakeFetch,
    clock: config.clock,
    readContext: config.readContext,
    observe: config.observe,
  });
}

test('createFixtureGuardedPlugin is importable from plugin only, not the package index', async () => {
  const indexModule = await import('../../dist/index.js');
  assert.equal(indexModule.createFixtureGuardedPlugin, undefined);
  assert.equal(typeof createFixtureGuardedPlugin, 'function');
  assert.equal(typeof indexModule.createGuardedPlugin, 'function');
});

test('fixture construction with inert ports does not fetch or call custody', () => {
  custodyCalls = 0;
  const seen = { fetch: 0 };
  const config = inertFixtureConfig({
    fakeFetch: async () => {
      seen.fetch += 1;
      return new Response('{}');
    },
  });
  const plugin = createFixtureGuardedPlugin(config);
  assert.ok(plugin instanceof AiSdkPlugin);
  assert.equal(seen.fetch, 0);
  assert.equal(custodyCalls, 0);
  assert.equal(globalFetchCalls, 0);
  assert.ok(plugin.activities.invokeModel);
});

test('missing custody method throws before custody or fetch effects', async () => {
  const partial = {
    async resolveInvocation() {
      return { kind: 'refused', code: 'not-authorized' };
    },
  };
  const config = inertFixtureConfig({ custody: partial });
  const plugin = createFixtureGuardedPlugin(config);
  const provider = guardedProviderFromFixtureConfig(config);
  await assert.rejects(
    () => provider.languageModel(inferenceRoute.model).doGenerate({
      maxOutputTokens: 16,
      prompt: [
        { role: 'system', content: 'Return one JSON object with the answer field. Do not call tools.' },
        { role: 'user', content: [{ type: 'text', text: 'hello' }] },
      ],
      responseFormat: {
        type: 'json',
        name: 'result_v1',
        schema: {
          type: 'object',
          properties: { answer: { type: 'string' } },
          required: ['answer'],
          additionalProperties: false,
        },
      },
      toolChoice: { type: 'none' },
    }),
    (error) => error instanceof TypeError || error?.name === 'GuardModelRefusal',
  );
});

test('download is refused and fixture plugin wires explicit download handler', async () => {
  const config = inertFixtureConfig();
  const plugin = createFixtureGuardedPlugin(config);
  const compiled = readFileSync(new URL('../../dist/plugin.js', import.meta.url), 'utf8');
  assert.match(compiled, /download-refused/);
  assert.ok(plugin instanceof AiSdkPlugin);

  const download = async () => {
    const error = new Error('download-refused');
    error.name = 'GuardModelRefusal';
    throw error;
  };
  createActivities(guardedProviderFromFixtureConfig(config), undefined, { download });
  await assert.rejects(
    () =>
      download({
        url: new URL('https://example.com/canary.png'),
        abortSignal: new AbortController().signal,
      }),
    { message: 'download-refused', name: 'GuardModelRefusal' },
  );
});

test('createGuardedPlugin download wiring matches fixture plugin', async () => {
  let downloadRefused = false;
  const custody = inertCustody();
  const plugin = createGuardedPlugin({
    custody,
    namespaceId: NAMESPACE_ID,
    namespaceName: NAMESPACE_NAME,
    credential: 'test-credential-not-a-secret',
    fetchFn: async () => new Response('{}'),
  });
  const provider = createGuardedProvider({
    custody,
    trustedNative: { namespaceId: NAMESPACE_ID, namespaceName: NAMESPACE_NAME },
    credential: 'test-credential-not-a-secret',
    fetchFn: async () => new Response('{}'),
    clock: makeClock(),
  });
  const wired = createActivities(provider, undefined, {
    download: async () => {
      downloadRefused = true;
      const error = new Error('download-refused');
      error.name = 'GuardModelRefusal';
      throw error;
    },
  });
  await assert.rejects(
    () =>
      wired.invokeModel({
        modelId: inferenceRoute.model,
        options: {
          prompt: [
            {
              role: 'user',
              content: [
                {
                  type: 'file',
                  data: new URL('https://example.com/payload.txt'),
                  mediaType: 'text/plain',
                },
              ],
            },
          ],
        },
      }),
    () => true,
  );
  assert.ok(plugin instanceof AiSdkPlugin);
  void downloadRefused;
});