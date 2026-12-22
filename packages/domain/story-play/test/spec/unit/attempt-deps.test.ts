// Specification: what the Worker gives one attempt is derived from its mode's writer route
// (SP-202), and the model output of the attempt is offered to the preview sink (SP-181).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { reportPreview } from '../../../src/attempt/reports.js';
import { composeAttemptDeps } from '../../../src/compose.js';
import { writerRoutesSchema } from '../../../src/schemas/writer-routes.js';
import { configOver } from './illustration-config.js';

const unitPrices = {
  inputMicrousdPerMillionTokens: '150000',
  outputMicrousdPerMillionTokens: '600000',
  cachedInputMicrousdPerMillionTokens: '75000',
};
const route = {
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  endpoint: 'https://scripted.invalid/api/v1',
  supplier: 'openrouter',
  unitPrices,
  maxOutputTokensPerStep: 1000,
  capMicrousd: { opening: '1000', continuation: '500' },
};
const routes = writerRoutesSchema.parse({
  scripted: route,
  live: { ...route, maxInputTokensPerStep: 4000 },
});

const invoker = {
  prepareWire: () => Promise.reject(new Error('no model is called here')),
  invoke: () => Promise.reject(new Error('no model is called here')),
};

function depsFor(preview?: (attemptId: string, text: string) => void) {
  const { config } = configOver(scriptedDatabase(() => []).db);
  return composeAttemptDeps({
    config,
    routes,
    invokers: { scripted: invoker, live: invoker },
    ...(preview && { preview }),
  });
}

it('SP-202: an attempt reserves under the route of its mode and rates with that route’s prices, the cached one included', () => {
  for (const mode of ['scripted', 'live'] as const) {
    const deps = depsFor()(mode);
    assert.deepEqual(deps.route, {
      source: 'llm',
      provider: 'openrouter',
      item: 'openai/gpt-4o-mini',
      host: 'openai',
    });
    assert.deepEqual(deps.prices, unitPrices);
  }
});

it('SP-202: a mode this Worker has no route for is refused', () => {
  const { config } = configOver(scriptedDatabase(() => []).db);
  const none = composeAttemptDeps({ config, routes, invokers: {} });
  assert.throws(() => none('scripted'), /no scripted route/);
});

it('SP-181: the output of an attempt is offered to the sink under that attempt, and no sink changes nothing', async () => {
  const offered: [string, string][] = [];
  const deps = depsFor((attemptId, text) => {
    offered.push([attemptId, text]);
  })('scripted');
  await reportPreview(deps, 'attempt-1', 'The door opens.');
  assert.deepEqual(offered, [['attempt-1', 'The door opens.']]);
  await reportPreview(depsFor()('scripted'), 'attempt-1', 'The door opens.');
  assert.equal(offered.length, 1);
});

it('SP-181: a failing sink changes nothing', async () => {
  let called = 0;
  const deps = depsFor(() => {
    called += 1;
    throw new Error('sink down');
  })('scripted');
  await reportPreview(deps, 'attempt-1', 'text');
  assert.equal(called, 1);
});
