// Specification: Story Play caps provider prices on live routes only (SP-206).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { providerRouting } from '../../../src/compose.js';
import type { WriterRoute } from '../../../src/schemas/writer-routes.js';

const route: WriterRoute = {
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
  assert.ok('max_price' in providerRouting(route, 'live'));
  assert.ok(!('max_price' in providerRouting(route, 'scripted')));
});
