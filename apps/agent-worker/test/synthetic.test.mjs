import assert from 'node:assert/strict';
import test from 'node:test';
import { asyncLocalStorage } from '@temporalio/activity';
import {
  createSyntheticPlugin,
  createSyntheticProvider,
} from '../dist/models/synthetic.js';
import {
  COMPLETED_TEXT,
  INSTRUCTIONS,
  MODEL_ID,
} from '../dist/workloads/storyteller/profile.js';

let fetches = 0;
const realFetch = globalThis.fetch;
globalThis.fetch = () => {
  fetches += 1;
  throw new Error('fetch must not be called');
};
test.after(() => {
  globalThis.fetch = realFetch;
});

const fakeContext = () => ({
  info: {
    workflowExecution: { workflowId: 'agent-core-e1-w', runId: 'run-1' },
    activityId: 'act-1',
    attempt: 1,
    heartbeatTimeoutMs: 2000,
  },
  heartbeat() {},
  cancellationSignal: new AbortController().signal,
});
const inContext = (fn) => asyncLocalStorage.run(fakeContext(), fn);

const options = (over = {}) => ({
  prompt: [
    { role: 'system', content: INSTRUCTIONS },
    { role: 'user', content: [{ type: 'text', text: 'hello' }] },
  ],
  toolChoice: { type: 'auto' },
  headers: { 'user-agent': 'ai/7.0.183' },
  ...over,
});

test('configured plugin exposes exactly the three native activities', () => {
  const plugin = createSyntheticPlugin();
  assert.deepEqual(Object.keys(plugin.activities).sort(), [
    'invokeEmbeddingModel',
    'invokeModel',
    'invokeModelStreaming',
  ]);
});

test('normal result through the configured invokeModel activity', async () => {
  const seen = [];
  const plugin = createSyntheticPlugin((o) => seen.push(o));
  const result = await inContext(() =>
    plugin.activities.invokeModel({ modelId: MODEL_ID, options: options() }),
  );
  assert.deepEqual(result.content, [{ type: 'text', text: COMPLETED_TEXT }]);
  assert.deepEqual(result.finishReason, { unified: 'stop', raw: undefined });
  assert.equal(result.usage.inputTokens.total, 0);
  assert.equal(result.usage.outputTokens.total, 0);
  assert.deepEqual(result.warnings, []);
  assert.deepEqual(seen.map((o) => o.phase), ['started', 'completed']);
  assert.deepEqual(seen[0], {
    phase: 'started', workflowId: 'agent-core-e1-w', runId: 'run-1', activityId: 'act-1', attempt: 1,
  });
  assert.equal(fetches, 0);
});

test('string user content and tools [] are accepted', async () => {
  const plugin = createSyntheticPlugin();
  const o = options({
    tools: [],
    prompt: [
      { role: 'system', content: INSTRUCTIONS },
      { role: 'user', content: 'hello' },
    ],
  });
  const r = await inContext(() => plugin.activities.invokeModel({ modelId: MODEL_ID, options: o }));
  assert.equal(r.content[0].text, COMPLETED_TEXT);
});

test('observer failure does not change the result', async () => {
  const plugin = createSyntheticPlugin(() => {
    throw new Error('boom');
  });
  const r = await inContext(() =>
    plugin.activities.invokeModel({ modelId: MODEL_ID, options: options() }),
  );
  assert.equal(r.content[0].text, COMPLETED_TEXT);
});

test('invokeModel refusals', async () => {
  const seen = [];
  const plugin = createSyntheticPlugin((o) => seen.push(o.phase));
  const call = (args) => inContext(() => plugin.activities.invokeModel(args));
  const user = (content) => [
    { role: 'system', content: INSTRUCTIONS },
    { role: 'user', content },
  ];
  const cases = [
    { modelId: 'other', options: options() },
    { modelId: MODEL_ID, options: options({ tools: [{ type: 'function', name: 't', inputSchema: {} }] }) },
    { modelId: MODEL_ID, options: options({ toolChoice: { type: 'required' } }) },
    { modelId: MODEL_ID, options: options({ responseFormat: { type: 'json' } }) },
    { modelId: MODEL_ID, options: options({ providerOptions: { x: {} } }) },
    { modelId: MODEL_ID, options: options({ prompt: [{ role: 'user', content: 'x' }] }) },
    { modelId: MODEL_ID, options: options({ prompt: [{ role: 'system', content: 'evil' }, { role: 'user', content: 'x' }] }) },
    { modelId: MODEL_ID, options: options({ prompt: [...user('x'), { role: 'assistant', content: [] }] }) },
    { modelId: MODEL_ID, options: options({ prompt: user('') }) },
    { modelId: MODEL_ID, options: options({ prompt: user('x'.repeat(4097)) }) },
    { modelId: MODEL_ID, options: options({ prompt: user([{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }]) }) },
    { modelId: MODEL_ID, options: options({ prompt: user([{ type: 'file', mediaType: 'image/png', data: { type: 'data', data: 'AA==' } }]) }) },
  ];
  for (const args of cases) await assert.rejects(call(args));
  assert.equal(seen.includes('completed'), false);
  assert.equal(fetches, 0);
});

test('download refuses a file URL before the model is called', async () => {
  const seen = [];
  const plugin = createSyntheticPlugin((o) => seen.push(o.phase));
  const o = options({
    prompt: [
      { role: 'system', content: INSTRUCTIONS },
      {
        role: 'user',
        content: [
          { type: 'text', text: 'hi' },
          { type: 'file', mediaType: 'image/png', data: { type: 'url', url: 'https://example.invalid/x.png' } },
        ],
      },
    ],
  });
  await assert.rejects(
    inContext(() => plugin.activities.invokeModel({ modelId: MODEL_ID, options: o })),
    /download-refused/,
  );
  assert.deepEqual(seen, []);
  assert.equal(fetches, 0);
});

test('embedding and streaming refuse through the configured activities', async () => {
  const seen = [];
  const plugin = createSyntheticPlugin((o) => seen.push(o.phase));
  await assert.rejects(
    inContext(() => plugin.activities.invokeEmbeddingModel({ modelId: MODEL_ID, values: ['x'] })),
    /embedding-refused/,
  );
  await assert.rejects(
    inContext(() =>
      plugin.activities.invokeModelStreaming({ modelId: MODEL_ID, options: options(), streamingTopic: 't' }),
    ),
  );
  assert.deepEqual(seen, []);
  assert.equal(fetches, 0);
});

test('direct adapter refusals', async () => {
  const p = createSyntheticProvider();
  assert.throws(() => p.languageModel('x'), /unknown-model/);
  assert.throws(() => p.embeddingModel('x'), /embedding-refused/);
  assert.throws(() => p.imageModel('x'), /image-refused/);
  assert.equal(p.mcpClientFactories, undefined);
  const m = p.languageModel(MODEL_ID);
  assert.equal(m.specificationVersion, 'v4');
  await assert.rejects(m.doStream(), /streaming-refused/);
});
