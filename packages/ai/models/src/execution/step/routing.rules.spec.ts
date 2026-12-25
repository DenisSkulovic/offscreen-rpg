import { expect, test } from 'vitest';
import {
  buildOpenRouterRouting,
  requireStrictRouting,
} from './routing.rules.js';

const STRICT = {
  only: ['anthropic'],
  allow_fallbacks: false,
  require_parameters: true,
  data_collection: 'deny',
  zdr: true,
};
const NOT_STRICT = new TypeError(
  'step invoker routing must set allow_fallbacks: false, require_parameters: true, data_collection: deny, zdr: true and a non-empty only list',
);

/** The check of a strict routing with the case's changes. */
function checkRouting(changes: object): () => void {
  return () => {
    requireStrictRouting({ ...STRICT, ...changes });
  };
}

test('MOD-40 MOD-159 the routing is for one provider, strict, and has no price unless given', () => {
  const routing = buildOpenRouterRouting('anthropic');

  expect(routing).toStrictEqual(STRICT);
});

test('MOD-65 MOD-160 maximum prices are sent in USD per million tokens, with none per request', () => {
  const routing = buildOpenRouterRouting('anthropic', {
    inputMicrousdPerMillionTokens: '2500',
    outputMicrousdPerMillionTokens: '15000000',
  });

  expect(routing).toStrictEqual({
    ...STRICT,
    max_price: { prompt: 0.0025, completion: 15, request: 0 },
  });
});

test('MOD-9 MOD-153 MOD-154 MOD-155 MOD-156 a strict routing is accepted', () => {
  const check = checkRouting({});

  expect(check).not.toThrow();
});

test.each([{ allowed: true }, { allowed: undefined }])(
  'MOD-9 a routing whose fallbacks are allowed: $allowed is refused',
  ({ allowed }) => {
    const check = checkRouting({ allow_fallbacks: allowed });

    expect(check).toThrow(NOT_STRICT);
  },
);

test.each([{ required: false }, { required: undefined }])(
  'MOD-153 a routing whose parameters are required: $required is refused',
  ({ required }) => {
    const check = checkRouting({ require_parameters: required });

    expect(check).toThrow(NOT_STRICT);
  },
);

test.each([{ collection: 'allow' }, { collection: undefined }])(
  'MOD-154 a routing whose data collection is $collection is refused',
  ({ collection }) => {
    const check = checkRouting({ data_collection: collection });

    expect(check).toThrow(NOT_STRICT);
  },
);

test.each([{ zdr: false }, { zdr: 'true' }, { zdr: undefined }])(
  'MOD-155 a routing whose zero data retention is $zdr is refused',
  ({ zdr }) => {
    const check = checkRouting({ zdr });

    expect(check).toThrow(NOT_STRICT);
  },
);

test.each([
  { only: [] },
  { only: [''] },
  { only: ['openai', ''] },
  { only: [1] },
  { only: 'openai' },
  { only: undefined },
])('MOD-156 a routing whose allowlist is $only is refused', ({ only }) => {
  const check = checkRouting({ only });

  expect(check).toThrow(NOT_STRICT);
});
