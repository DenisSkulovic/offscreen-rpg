import { expect, test } from 'vitest';
import { record } from '../../../test/fixtures/provider.js';
import { judgeRecord } from './charge-record.rules.js';
import type { ChargedCall } from './charge-record.types.js';

const CALL: ChargedCall = {
  effectId: 'gen-fixture-1',
  model: 'openai/gpt-4o-mini',
  host: 'openai',
};

/** The text of a complete record of `CALL`, with the fields the case changes and the cost as the supplier writes it. */
async function makeRecord(
  changes: Parameters<typeof record>[0] = {},
  cost?: string | null,
): Promise<string> {
  return await record(changes, cost).text();
}

test.each([{ cost: '0.0001230' }, { cost: '0' }, { cost: '1e-7' }])(
  'MOD-22 MOD-130 the cost $cost is answered as the supplier wrote it',
  async ({ cost }) => {
    const text = await makeRecord({}, cost);

    const answer = judgeRecord(text, CALL);

    expect(answer).toStrictEqual({ kind: 'cost', costUsd: cost });
  },
);

test.each([
  { state: 'cancelled', changes: { cancelled: true } },
  { state: 'silent on cancelling', changes: { cancelled: undefined } },
  { state: 'without a finish reason', changes: { finish_reason: null } },
  {
    state: 'without token counts',
    changes: {
      native_tokens_prompt: undefined,
      native_tokens_completion: undefined,
    },
  },
])('MOD-72 a record $state answers its cost', async ({ changes }) => {
  const text = await makeRecord(changes);

  const answer = judgeRecord(text, CALL);

  expect(answer).toStrictEqual({ kind: 'cost', costUsd: '0.000123' });
});

test('MOD-73 MOD-131 a record of another model is another identity, without its cost', async () => {
  const text = await makeRecord({ model: 'openai/other' });

  const answer = judgeRecord(text, CALL);

  expect(answer).toStrictEqual({ kind: 'other_identity', code: 'model' });
});

// Only the verified name of a host counts: `openai` is recorded as `OpenAI`.
test.each([{ host: 'Azure' }, { host: 'openai' }])(
  'MOD-73 MOD-131 a record of the host $host is another identity, without its cost',
  async ({ host }) => {
    const text = await makeRecord({ provider_name: host });

    const answer = judgeRecord(text, CALL);

    expect(answer).toStrictEqual({ kind: 'other_identity', code: 'host' });
  },
);

test('MOD-132 any host is another for a call whose host was not recorded', async () => {
  const text = await makeRecord();

  const answer = judgeRecord(text, { ...CALL, host: null });

  expect(answer).toStrictEqual({ kind: 'other_identity', code: 'host' });
});

test('MOD-22 a host without a verified name is recorded under its own', async () => {
  const text = await makeRecord({ provider_name: 'Azure' });

  const answer = judgeRecord(text, { ...CALL, host: 'Azure' });

  expect(answer).toStrictEqual({ kind: 'cost', costUsd: '0.000123' });
});

test.each([{ text: '{nope' }, { text: '' }, { text: '[]' }, { text: 'null' }])(
  'MOD-74 MOD-136 the text "$text" is no JSON object, so malformed',
  ({ text }) => {
    const answer = judgeRecord(text, CALL);

    expect(answer).toStrictEqual({ kind: 'unavailable', code: 'malformed' });
  },
);

test.each([
  { missing: 'id', changes: { id: undefined } },
  { missing: 'model', changes: { model: undefined } },
  { missing: 'host', changes: { provider_name: null } },
])(
  'MOD-74 MOD-137 a record without its $missing is incomplete',
  async ({ changes }) => {
    const text = await makeRecord(changes);

    const answer = judgeRecord(text, CALL);

    expect(answer).toStrictEqual({ kind: 'unavailable', code: 'incomplete' });
  },
);

test('MOD-74 MOD-137 a record without data is incomplete', () => {
  const answer = judgeRecord('{}', CALL);

  expect(answer).toStrictEqual({ kind: 'unavailable', code: 'incomplete' });
});

test('MOD-74 MOD-138 a record with another id is another record', async () => {
  const text = await makeRecord({ id: 'gen-other' });

  const answer = judgeRecord(text, CALL);

  expect(answer).toStrictEqual({ kind: 'unavailable', code: 'other_record' });
});

test.each([{ stated: true }, { stated: undefined }, { stated: 'false' }])(
  'MOD-74 MOD-139 a record that states bring-your-own-key as $stated has no cost to take',
  async ({ stated }) => {
    const text = await makeRecord({ is_byok: stated });

    const answer = judgeRecord(text, CALL);

    expect(answer).toStrictEqual({ kind: 'unavailable', code: 'byok' });
  },
);

test.each([{ cost: null }, { cost: 'null' }])(
  'MOD-74 MOD-140 a record whose cost is $cost states none',
  async ({ cost }) => {
    const text = await makeRecord({}, cost);

    const answer = judgeRecord(text, CALL);

    expect(answer).toStrictEqual({ kind: 'unavailable', code: 'no_cost' });
  },
);

test.each([
  { form: 'quoted', cost: '"0.1"' },
  { form: 'negative', cost: '-0.1' },
  { form: 'too long', cost: `0.${'1'.repeat(70)}` },
])(
  'MOD-74 MOD-141 a $form cost is no USD decimal, so invalid',
  async ({ cost }) => {
    const text = await makeRecord({}, cost);

    const answer = judgeRecord(text, CALL);

    expect(answer).toStrictEqual({ kind: 'unavailable', code: 'invalid_cost' });
  },
);
