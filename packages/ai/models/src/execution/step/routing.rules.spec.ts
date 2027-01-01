import { expect, test } from 'vitest';
import { SETTINGS } from '../../../test/fixtures/settings.js';
import { buildOpenRouterRouting } from './routing.rules.js';

const PRICED = {
  ...SETTINGS,
  providerId: 'anthropic',
  unitPrices: {
    inputMicrousdPerMillionTokens: '2500',
    outputMicrousdPerMillionTokens: '15000000',
  },
};

test('MOD-9 MOD-40 MOD-65 MOD-153 MOD-154 MOD-155 MOD-160 a request names the one host, is strict and carries the prices in USD per million tokens, with none per request', () => {
  const routing = buildOpenRouterRouting(PRICED);

  expect(routing).toStrictEqual({
    only: ['anthropic'],
    allow_fallbacks: false,
    require_parameters: true,
    data_collection: 'deny',
    zdr: true,
    max_price: { prompt: 0.0025, completion: 15, request: 0 },
  });
});
