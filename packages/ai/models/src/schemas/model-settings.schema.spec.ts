import { expect, test } from 'vitest';
import { SETTINGS } from '../../test/fixtures/settings.js';
import { modelSettingsSchema } from './model-settings.schema.js';

const PRICES = SETTINGS.unitPrices;
const FULL = {
  ...SETTINGS,
  unitPrices: { ...PRICES, cachedInputMicrousdPerMillionTokens: '1500000' },
  maxInputTokensPerStep: 4000,
  reasoning: 'off',
};

function accepts(changes: object): boolean {
  return modelSettingsSchema.safeParse({ ...SETTINGS, ...changes }).success;
}

function acceptsPrices(changes: object): boolean {
  return accepts({ unitPrices: { ...PRICES, ...changes } });
}

const PRICE_NAMES = [
  'inputMicrousdPerMillionTokens',
  'outputMicrousdPerMillionTokens',
  'cachedInputMicrousdPerMillionTokens',
];

const LIMIT_NAMES = ['maxOutputTokensPerStep', 'maxInputTokensPerStep'];

test('MOD-179 MOD-183 complete settings are read as they are, with and without what may be left out', () => {
  expect(modelSettingsSchema.parse(FULL)).toStrictEqual(FULL);
  expect(modelSettingsSchema.parse(SETTINGS)).toStrictEqual(SETTINGS);
});

test.each([
  'supplier',
  'providerId',
  'modelId',
  'endpoint',
  'unitPrices',
  'maxOutputTokensPerStep',
])('MOD-179 settings that lack or leave empty %s are refused', (name) => {
  expect(accepts({ [name]: undefined })).toBe(false);
  expect(accepts({ [name]: '' })).toBe(false);
});

test.each(['inputMicrousdPerMillionTokens', 'outputMicrousdPerMillionTokens'])(
  'MOD-179 settings that lack or leave empty %s are refused',
  (name) => {
    expect(acceptsPrices({ [name]: undefined })).toBe(false);
    expect(acceptsPrices({ [name]: '' })).toBe(false);
  },
);

test.each(PRICE_NAMES)(
  'MOD-157 MOD-180 %s of zero and of 19 digits is accepted',
  (name) => {
    expect(acceptsPrices({ [name]: '0' })).toBe(true);
    expect(acceptsPrices({ [name]: '9'.repeat(19) })).toBe(true);
  },
);

test.each(
  PRICE_NAMES.flatMap((name) =>
    ['1'.repeat(20), '1.5', '-1', '01', '1e3', 3].map((price) => ({
      name,
      price,
    })),
  ),
)(
  'MOD-157 MOD-180 $name of $price, no whole number of at most 19 digits as text, is refused',
  ({ name, price }) => {
    expect(acceptsPrices({ [name]: price })).toBe(false);
  },
);

test.each(LIMIT_NAMES)('MOD-180 %s of one is accepted', (name) => {
  expect(accepts({ [name]: 1 })).toBe(true);
});

test.each(
  LIMIT_NAMES.flatMap((name) =>
    [0, -1, 1.5, '1', null].map((limit) => ({ name, limit })),
  ),
)(
  'MOD-180 $name of $limit, no whole number above zero, is refused',
  ({ name, limit }) => {
    expect(accepts({ [name]: limit })).toBe(false);
  },
);

test.each(['none', 'medium', 'on', '', false, null, { effort: 'none' }])(
  'MOD-217 reasoning of %j, which is not off, is refused',
  (reasoning) => {
    expect(accepts({ reasoning })).toBe(false);
  },
);

test('MOD-180 a supplier has at most 256 characters', () => {
  expect(accepts({ supplier: 's'.repeat(256) })).toBe(true);
  expect(accepts({ supplier: 's'.repeat(257) })).toBe(false);
});

test.each([
  'http://localhost:1/chat/completions',
  'https://provider.invalid/api/v1/chat/completions',
])('MOD-142 MOD-143 the endpoint %s is accepted', (endpoint) => {
  expect(accepts({ endpoint })).toBe(true);
});

test.each([
  'file:///x/chat/completions',
  'ws://x/chat/completions',
  'not a url/chat/completions',
  '/chat/completions',
])(
  'MOD-142 the endpoint %s, which is no HTTP or HTTPS URL, is refused',
  (endpoint) => {
    expect(accepts({ endpoint })).toBe(false);
  },
);

test.each([
  'https://provider.invalid/v1/completions',
  'https://provider.invalid/v1/chat/completions/x',
  'https://provider.invalid/v1/chat/completions/',
  // The words stand in the host, the query or the fragment, not at the end of the path.
  'http://chat/completions',
  'https://provider.invalid/v1?q=/chat/completions',
  'https://provider.invalid/v1#/chat/completions',
])('MOD-143 the endpoint %s is refused', (endpoint) => {
  expect(accepts({ endpoint })).toBe(false);
});

test.each([
  'https://user@provider.invalid/v1/chat/completions',
  'https://user:password@provider.invalid/v1/chat/completions',
  'https://:password@provider.invalid/v1/chat/completions',
  'https://provider.invalid/v1/chat/completions?key=1',
  'https://provider.invalid/v1/chat/completions?next=/chat/completions',
  'https://provider.invalid/v1/chat/completions#/chat/completions',
])('MOD-187 the endpoint %s is refused', (endpoint) => {
  expect(accepts({ endpoint })).toBe(false);
});
