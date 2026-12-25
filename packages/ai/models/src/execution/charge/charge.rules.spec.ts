// Specification tests of the cost stated at once for a possibly sent step (MOD-42).
import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { UnitPrices } from '../step/quote.rules.js';
import { chargeOf, type SupplierReply } from './charge.rules.js';

const prices = {
  inputMicrousdPerMillionTokens: '150000',
  cachedInputMicrousdPerMillionTokens: '75000',
  outputMicrousdPerMillionTokens: '600000',
};
const free = {
  inputMicrousdPerMillionTokens: '0',
  outputMicrousdPerMillionTokens: '0',
};
const usage = { input: 1000, cachedInput: 400, output: 100 };
// (600 * 150000 + 400 * 75000 + 100 * 600000) / 10^12
const rated = { costUsd: '0.000180000000', basis: 'estimated' };
const whole = { costUsd: '0.001000000000', basis: 'estimated' };
const charge = (reply: SupplierReply, at: UnitPrices = prices) =>
  chargeOf(at, 1_000n, reply);

test('MOD-42 MOD-67: a stated cost within the reservation is the reported cost, as written', () => {
  for (const cost of [
    '0.0002',
    '0.001',
    '0.0010000',
    '1e-3',
    '10E-4',
    '0.000000000001',
  ]) {
    assert.deepEqual(charge({ cost, usage }), {
      costUsd: cost,
      basis: 'reported',
    });
  }
});

test('MOD-42 MOD-68: a stated cost above the reservation costs the whole reservation', () => {
  for (const cost of ['0.0011', '0.001000001', '1', '1e3', '0.0000011e3']) {
    assert.deepEqual(charge({ cost, usage }), whole, cost);
  }
});

test('MOD-42 MOD-69: a zero, unreadable or absent cost is rated from the tokens', () => {
  for (const cost of [
    '0',
    '0.000',
    '-1',
    'abc',
    `0.0001${'0'.repeat(60)}`,
    undefined,
  ]) {
    const reply = cost === undefined ? { usage } : { cost, usage };
    assert.deepEqual(charge(reply), rated, cost);
  }
});

test('MOD-42 MOD-69: cached input is priced as input when no cached price is given, and never exceeds the input', () => {
  const { inputMicrousdPerMillionTokens, outputMicrousdPerMillionTokens } =
    prices;
  assert.deepEqual(
    charge(
      { usage },
      {
        inputMicrousdPerMillionTokens,
        outputMicrousdPerMillionTokens,
        cachedInputMicrousdPerMillionTokens: inputMicrousdPerMillionTokens,
      },
    ),
    chargeOf(
      { inputMicrousdPerMillionTokens, outputMicrousdPerMillionTokens },
      1_000n,
      { usage },
    ),
  );
  assert.deepEqual(
    chargeOf(
      { inputMicrousdPerMillionTokens, outputMicrousdPerMillionTokens },
      1_000n,
      { usage },
    ),
    { costUsd: '0.000210000000', basis: 'estimated' },
  );
  // 100 cached * 75000, never 400.
  assert.deepEqual(
    charge({ usage: { input: 100, cachedInput: 400, output: 0 } }),
    { costUsd: '0.000007500000', basis: 'estimated' },
  );
  assert.deepEqual(charge({ usage: { input: 100, output: 0 } }), {
    costUsd: '0.000015000000',
    basis: 'estimated',
  });
});

test('MOD-42 MOD-67: a zero cost is taken when the prices are zero, and only then', () => {
  assert.deepEqual(charge({ cost: '0', usage: {} }, free), {
    costUsd: '0',
    basis: 'reported',
  });
  for (const at of [
    { ...prices, inputMicrousdPerMillionTokens: '0' },
    { ...prices, outputMicrousdPerMillionTokens: '0' },
  ]) {
    assert.deepEqual(charge({ cost: '0', usage: {} }, at), whole);
  }
});

test('MOD-42 MOD-70: without both token counts the whole reservation is the estimate', () => {
  for (const counts of [{ input: 5 }, { output: 5 }, {}]) {
    assert.deepEqual(charge({ usage: counts, status: 500 }), whole);
  }
});

test('MOD-42 MOD-66: each refusing status costs zero, estimated when an effect id was seen', () => {
  for (const status of [400, 401, 402, 403, 404, 413, 422, 429]) {
    const reply = { status, cost: '0.0002', usage };
    assert.deepEqual(charge(reply), { costUsd: '0', basis: 'reported' });
    assert.deepEqual(charge({ ...reply, effectId: 'gen-1' }), {
      costUsd: '0',
      basis: 'estimated',
    });
  }
});

test('MOD-42: any other status is charged', () => {
  for (const status of [
    200, 399, 405, 408, 409, 412, 414, 423, 428, 430, 500,
  ]) {
    assert.deepEqual(charge({ status, usage }), rated, String(status));
  }
});

test('MOD-42 MOD-69: an estimate is never above the reservation', () => {
  assert.deepEqual(charge({ usage: { input: 0, output: 1_000_000 } }), whole);
  // Exactly the reservation is rated; one token more is not above it.
  const at = { ...prices, outputMicrousdPerMillionTokens: '1000000' };
  for (const output of [1000, 1001]) {
    assert.deepEqual(charge({ usage: { input: 0, output } }, at), whole);
  }
  assert.deepEqual(charge({ usage: { input: 0, output: 999 } }, at), {
    costUsd: '0.000999000000',
    basis: 'estimated',
  });
});

test.todo(
  'MOD-26 a reported cost is the text the supplier sent, never a number turned into text',
);
