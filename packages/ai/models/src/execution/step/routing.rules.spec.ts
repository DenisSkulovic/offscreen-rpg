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
const STRICT = {
  only: ['anthropic'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
};

test('MOD-9 MOD-40 MOD-153 MOD-154 MOD-155 MOD-184 a scripted request names the one host, is strict and has no highest price', () => {
  const routing = buildOpenRouterRouting(PRICED, 'scripted');

  expect(routing).toStrictEqual(STRICT);
});

test('MOD-9 MOD-40 MOD-65 MOD-153 MOD-154 MOD-155 MOD-160 a live request carries the prices in USD per million tokens, with none per request', () => {
  const routing = buildOpenRouterRouting(PRICED, 'live');

  expect(routing).toStrictEqual({
    ...STRICT,
    max_price: { prompt: 0.0025, completion: 15, request: 0 },
  });
});
