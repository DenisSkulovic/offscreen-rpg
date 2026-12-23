// MOD-38 specification test.
import assert from 'node:assert/strict';
import test from 'node:test';

import { createModelServices } from '../../dist/execution/index.js';

const bounds = {
  baseURL: 'https://provider.invalid/api/v1',
  endpointPath: '/chat/completions',
  maxRequestBytes: 64,
  maxResponseBytes: 16,
  effectIdHeaders: ['x-generation-id'],
};

const supplierOf = (transport) =>
  createModelServices({
    transport,
    model: 'openai/gpt-4o-mini',
    routing: {
      only: ['openai'],
      allow_fallbacks: false,
      require_parameters: true,
      data_collection: 'deny',
      zdr: true,
    },
    caps: { events: 1, textUnits: 1, metadataBytes: 1, rawBytes: 1 },
  }).charges.supplier;

test('MOD-38: a live transport reports supplier openrouter and a scripted one scripted, whatever the base URL', () => {
  const live = supplierOf({
    kind: 'live',
    apiKey: 'k',
    ...bounds,
    baseURL: 'https://other.invalid/api/v1',
  });
  const scripted = supplierOf({
    kind: 'scripted',
    script: () => new Response('ok'),
    ...bounds,
    baseURL: 'https://openrouter.ai/api/v1',
  });
  assert.equal(live, 'openrouter');
  assert.equal(scripted, 'scripted');
});
