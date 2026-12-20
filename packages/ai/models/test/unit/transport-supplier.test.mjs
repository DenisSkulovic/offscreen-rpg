// MOD-38 specification test.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createTransport } from '../../dist/execution/index.js';

const bounds = {
  baseURL: 'https://provider.invalid/api/v1',
  endpointPath: '/chat/completions',
  maxRequestBytes: 64,
  maxResponseBytes: 16,
  effectIdHeaders: ['x-generation-id'],
};

test('MOD-38: a live transport reports supplier openrouter and a scripted one scripted, whatever the base URL', async () => {
  const live = await createTransport({
    kind: 'live',
    apiKey: 'k',
    ...bounds,
    baseURL: 'https://other.invalid/api/v1',
  });
  const scripted = await createTransport({
    kind: 'scripted',
    script: () => new Response('ok'),
    ...bounds,
    baseURL: 'https://openrouter.ai/api/v1',
  });
  assert.equal(live.supplier, 'openrouter');
  assert.equal(scripted.supplier, 'scripted');
});
