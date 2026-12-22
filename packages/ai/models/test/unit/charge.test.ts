// Specification tests of the cost stated at once for a possibly sent step (MOD-42) and of the input bound (MOD-39).
import assert from 'node:assert/strict';
import test from 'node:test';
import { z } from 'zod';
import * as execution from '../../dist/execution/index.js';
import { quoteMicrousd } from '../../dist/execution/index.js';

const prices = {
  inputMicrousdPerMillionTokens: '150000',
  cachedInputMicrousdPerMillionTokens: '75000',
  outputMicrousdPerMillionTokens: '600000',
};
type ChargeOf = (
  prices: object,
  reservedMicrousd: bigint,
  supplier: object,
) => unknown;
const charge = (supplier: object, at: object = prices): unknown => {
  const chargeOf: unknown = Reflect.get(execution, 'chargeOf');
  assert.equal(typeof chargeOf, 'function');
  return z.custom<ChargeOf>().parse(chargeOf)(at, 1_000n, supplier);
};
const usage = { input: 1000, cachedInput: 400, output: 100 };
// (600 * 150000 + 400 * 75000 + 100 * 600000) / 10^12
const rated = '0.000180000000';

test('MOD-39: a wire shorter than the input ceiling bounds the input', () => {
  const quote = quoteMicrousd(prices, {
    maxInputTokens: 1_000_000,
    maxOutputTokens: 0,
  });
  assert.equal(quote({ bytes: new Uint8Array(100) }), 15n);
});

test('MOD-42: a stated cost within the reservation is the reported cost', () => {
  assert.deepEqual(charge({ cost: '0.0002', usage }), {
    costUsd: '0.0002',
    basis: 'reported',
    ratedUsd: rated,
  });
});

test('MOD-42: a zero, unreadable or absent cost is rated from the tokens', () => {
  for (const cost of ['0', '-1', 'abc', undefined]) {
    assert.deepEqual(charge({ cost, usage }), {
      costUsd: rated,
      basis: 'estimated',
      ratedUsd: rated,
    });
  }
});

test('MOD-42: a stated cost above the reservation costs the whole reservation', () => {
  assert.deepEqual(charge({ cost: '0.0011', usage }), {
    costUsd: '0.001000000000',
    basis: 'estimated',
    ratedUsd: rated,
  });
});

test('MOD-42: a zero cost is taken when the prices are zero', () => {
  const free = {
    inputMicrousdPerMillionTokens: '0',
    outputMicrousdPerMillionTokens: '0',
  };
  assert.deepEqual(charge({ cost: '0', usage: {} }, free), {
    costUsd: '0',
    basis: 'reported',
  });
});

test('MOD-42: without token counts the whole reservation is the estimate', () => {
  assert.deepEqual(charge({ usage: { input: 5 }, status: 500 }), {
    costUsd: '0.001000000000',
    basis: 'estimated',
  });
});

test('MOD-42: a refusing status costs zero, estimated when an effect id was seen', () => {
  assert.deepEqual(charge({ status: 429, usage: {} }), {
    costUsd: '0',
    basis: 'reported',
  });
  assert.deepEqual(charge({ status: 400, effectId: 'gen-1', usage: {} }), {
    costUsd: '0',
    basis: 'estimated',
  });
});

test('MOD-42: an estimate is never above the reservation', () => {
  assert.deepEqual(charge({ usage: { input: 0, output: 1_000_000 } }), {
    costUsd: '0.001000000000',
    basis: 'estimated',
    ratedUsd: '0.600000000000',
  });
});
