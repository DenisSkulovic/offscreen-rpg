import { expect, test, vi } from 'vitest';
import { decideCharge } from './charge.rules.js';

const PRICES = {
  inputMicrousdPerMillionTokens: '150000',
  cachedInputMicrousdPerMillionTokens: '75000',
  outputMicrousdPerMillionTokens: '600000',
};
const UNCACHED_PRICES = {
  inputMicrousdPerMillionTokens: '150000',
  outputMicrousdPerMillionTokens: '600000',
};
const FREE = {
  inputMicrousdPerMillionTokens: '0',
  outputMicrousdPerMillionTokens: '0',
};
const RESERVED = 1000n;
const USAGE = { input: 1000, cachedInput: 400, output: 100 };
/** `USAGE` at `PRICES`: (600 * 150000 + 400 * 75000 + 100 * 600000) / 10^12. */
const RATED = { costUsd: '0.000180000000', basis: 'estimated' };
const WHOLE_RESERVATION = { costUsd: '0.001000000000', basis: 'estimated' };

test.each([
  { cost: '0.0002' },
  { cost: '0.001' },
  { cost: '0.0010000' },
  { cost: '1e-3' },
  { cost: '10E-4' },
  { cost: '0.000000000001' },
])(
  'MOD-42 MOD-67 the stated cost $cost, within the reservation, is reported as written',
  ({ cost }) => {
    const charge = decideCharge(PRICES, RESERVED, { cost, usage: USAGE });

    expect(charge).toStrictEqual({ costUsd: cost, basis: 'reported' });
  },
);

test.each([
  { cost: '0.0011' },
  { cost: '0.001000001' },
  { cost: '1' },
  { cost: '1e3' },
  { cost: '0.0000011e3' },
  { cost: '1000000000' },
  { cost: '1000000000.000000' },
])(
  'MOD-42 MOD-67 MOD-178 the stated cost $cost, above the reservation, is reported in full',
  ({ cost }) => {
    const charge = decideCharge(PRICES, RESERVED, { cost, usage: USAGE });

    expect(charge).toStrictEqual({ costUsd: cost, basis: 'reported' });
  },
);

test.each([
  { cost: '0' },
  { cost: '0.000' },
  { cost: '-1' },
  { cost: 'abc' },
  { cost: `0.0001${'0'.repeat(60)}` },
  { cost: '1000000000.000000000001' },
  { cost: '1000000001' },
  { cost: '9223372036854.775807' },
  { cost: '1e18' },
])(
  'MOD-42 MOD-69 the unusable stated cost $cost is replaced by the tokens at the prices',
  ({ cost }) => {
    const charge = decideCharge(PRICES, RESERVED, { cost, usage: USAGE });

    expect(charge).toStrictEqual(RATED);
  },
);

test('MOD-42 MOD-69 MOD-164 a reply without a cost costs its tokens at the prices, cached input at its own', () => {
  const charge = decideCharge(PRICES, RESERVED, { usage: USAGE });

  expect(charge).toStrictEqual(RATED);
});

test('MOD-164 cached input costs the input price when it has none of its own', () => {
  const charge = decideCharge(UNCACHED_PRICES, RESERVED, { usage: USAGE });

  expect(charge).toStrictEqual({
    costUsd: '0.000210000000',
    basis: 'estimated',
  });
});

test('MOD-165 cached input counts for no more than the input', () => {
  const usage = { input: 100, cachedInput: 400, output: 0 };

  const charge = decideCharge(PRICES, RESERVED, { usage });

  expect(charge).toStrictEqual({
    costUsd: '0.000007500000',
    basis: 'estimated',
  });
});

test('MOD-69 input whose cached part is not reported costs the input price', () => {
  const usage = { input: 100, output: 0 };

  const charge = decideCharge(PRICES, RESERVED, { usage });

  expect(charge).toStrictEqual({
    costUsd: '0.000015000000',
    basis: 'estimated',
  });
});

test('MOD-163 a stated cost of zero is reported where the prices are zero', () => {
  const charge = decideCharge(FREE, RESERVED, { cost: '0', usage: {} });

  expect(charge).toStrictEqual({ costUsd: '0', basis: 'reported' });
});

test.each([
  { priced: 'output', free: { inputMicrousdPerMillionTokens: '0' } },
  { priced: 'input', free: { outputMicrousdPerMillionTokens: '0' } },
  {
    priced: 'cached input',
    free: { ...FREE, cachedInputMicrousdPerMillionTokens: '75000' },
  },
])(
  'MOD-163 a stated cost of zero is not taken where only $priced has a price',
  ({ free }) => {
    const prices = { ...PRICES, ...free };

    const charge = decideCharge(prices, RESERVED, { cost: '0', usage: {} });

    expect(charge).toStrictEqual(WHOLE_RESERVATION);
  },
);

test.each([{ usage: { input: 5 } }, { usage: { output: 5 } }, { usage: {} }])(
  'MOD-42 MOD-70 with only the counts $usage the whole reservation is the estimate',
  ({ usage }) => {
    const charge = decideCharge(PRICES, RESERVED, { usage, status: 500 });

    expect(charge).toStrictEqual(WHOLE_RESERVATION);
  },
);

test.each([
  { status: 400 },
  { status: 401 },
  { status: 402 },
  { status: 403 },
  { status: 404 },
  { status: 413 },
  { status: 422 },
  { status: 429 },
])(
  'MOD-42 MOD-66 MOD-162 the refusing status $status costs zero, reported',
  ({ status }) => {
    const reply = { status, cost: '0.0002', usage: USAGE };

    const charge = decideCharge(PRICES, RESERVED, reply);

    expect(charge).toStrictEqual({ costUsd: '0', basis: 'reported' });
  },
);

test.each([
  { status: 400 },
  { status: 401 },
  { status: 402 },
  { status: 403 },
  { status: 404 },
  { status: 413 },
  { status: 422 },
  { status: 429 },
])(
  'MOD-66 MOD-162 the refusing status $status with an effect id costs zero, estimated',
  ({ status }) => {
    const reply = {
      status,
      cost: '0.0002',
      usage: USAGE,
      effectId: 'gen-1',
    };

    const charge = decideCharge(PRICES, RESERVED, reply);

    expect(charge).toStrictEqual({ costUsd: '0', basis: 'estimated' });
  },
);

test.each([
  { status: 200 },
  { status: 399 },
  { status: 405 },
  { status: 408 },
  { status: 409 },
  { status: 412 },
  { status: 414 },
  { status: 423 },
  { status: 428 },
  { status: 430 },
  { status: 500 },
])('MOD-69 the status $status is charged', ({ status }) => {
  const charge = decideCharge(PRICES, RESERVED, { status, usage: USAGE });

  expect(charge).toStrictEqual(RATED);
});

// One output token costs one micro-USD here, so 1000 tokens are the reservation.
test.each([
  { output: 999, costUsd: '0.000999000000' },
  { output: 1001, costUsd: '0.001001000000' },
  { output: 1_000_000, costUsd: '1.000000000000' },
])(
  'MOD-69 an estimate for $output output tokens counts in full: $costUsd',
  ({ output, costUsd }) => {
    const prices = { ...PRICES, outputMicrousdPerMillionTokens: '1000000' };

    const charge = decideCharge(prices, RESERVED, {
      usage: { input: 0, output },
    });

    expect(charge).toStrictEqual({ costUsd, basis: 'estimated' });
  },
);

// At one micro-USD for each output token, 10^15 tokens are the cost bound.
test('MOD-69 MOD-178 tokens that cost the bound are booked in full', () => {
  const prices = { ...PRICES, outputMicrousdPerMillionTokens: '1000000' };

  const charge = decideCharge(prices, RESERVED, {
    usage: { input: 0, output: 1_000_000_000_000_000 },
  });

  expect(charge).toStrictEqual({
    costUsd: '1000000000.000000000000',
    basis: 'estimated',
  });
});

test('MOD-70 MOD-178 tokens that cost more than the bound cost the whole reservation', () => {
  const prices = { ...PRICES, outputMicrousdPerMillionTokens: '1000000' };

  const charge = decideCharge(prices, RESERVED, {
    usage: { input: 0, output: 1_000_000_000_000_001 },
  });

  expect(charge).toStrictEqual(WHOLE_RESERVATION);
});

test('MOD-42 a charge is decided without a request to the provider', () => {
  const fetch = vi.spyOn(globalThis, 'fetch');

  const charge = decideCharge(PRICES, RESERVED, {
    usage: {},
    effectId: 'gen-1',
  });

  expect(charge).toStrictEqual(WHOLE_RESERVATION);
  expect(fetch).not.toHaveBeenCalled();
});

test.todo(
  'MOD-26 a reported cost is the text the supplier sent, never a number turned into text',
);
