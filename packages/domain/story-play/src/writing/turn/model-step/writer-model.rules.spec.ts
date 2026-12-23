// Specification: one paid model step: the route of the attempt's mode (SP-202), the preview (SP-181),
// the calls of an unused answer (SP-69) and the permission it is sent under (SP-207). Attempts,
// Spending and the host are stubs.
// Specification: what the composition of the apps' settings decides: provider prices are capped on
// live routes only (SP-206), and the host's change stream and end reports are used (SP-148, SP-224).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import type { WriterRoute } from '../../../schemas/writer-routes.schema.js';
import {
  requireWriterModel,
  toWriterModels,
  providerRouting,
} from './writer-model.rules.js';
import {
  unitPrices,
  routes,
  invoker,
} from '../../../../test/fixtures/writer-models.js';

it('SP-202: an attempt reserves under the route of its mode and rates with that route’s prices, the cached one included', () => {
  const models = toWriterModels(routes, { scripted: invoker, live: invoker });
  for (const mode of ['scripted', 'live'] as const) {
    const model = requireWriterModel(models, mode);
    assert.deepEqual(model.route, {
      source: 'llm',
      provider: 'openrouter',
      item: 'openai/gpt-4o-mini',
      host: 'openai',
    });
    assert.deepEqual(model.prices, unitPrices);
    assert.equal(model.invoker, invoker);
  }
});

const liveRoute: WriterRoute = {
  supplier: 'openrouter',
  providerId: 'openai',
  modelId: 'openai/gpt-4o-mini',
  endpoint: 'https://example.invalid',
  unitPrices: {
    inputMicrousdPerMillionTokens: '1000000',
    outputMicrousdPerMillionTokens: '2000000',
  },
  maxOutputTokensPerStep: 1000,
  capMicrousd: { opening: '1000000', continuation: '1000000' },
};

it('SP-206: a live route carries max_price and a scripted route has none', () => {
  assert.ok('max_price' in providerRouting(liveRoute, 'live'));
  assert.ok(!('max_price' in providerRouting(liveRoute, 'scripted')));
});
