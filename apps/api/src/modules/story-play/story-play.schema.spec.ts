import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  choiceBody,
  clientKeyParam,
  illustrationBody,
  keepBody,
  offerQuery,
  paidSetupBody,
  promptBody,
  numberParam,
  pageQuery,
  retryBody,
} from './story-play.schema.js';

test('API-14 a passage number is a whole number of one or more', () => {
  assert.equal(numberParam.parse('12'), 12);
  for (const value of ['0', '-1', '1.5', 'x', '']) {
    assert.equal(numberParam.safeParse(value).success, false, value);
  }
});

test('API-14 API-90 a page query takes a bounded cursor and nothing else', () => {
  assert.deepEqual(pageQuery.parse({ cursor: 'a' }), { cursor: 'a' });
  assert.deepEqual(pageQuery.parse({}), {});
  for (const query of [
    { cursor: '' },
    { cursor: 'x'.repeat(513) },
    { before: '4' },
    { actor: 'x' },
  ]) {
    assert.equal(pageQuery.safeParse(query).success, false);
  }
});

test('API-14 the start key and the mode of an offer are those a start accepts', () => {
  assert.equal(clientKeyParam.safeParse('k1').success, true);
  assert.equal(clientKeyParam.safeParse('k'.repeat(10_000)).success, false);
  assert.equal(offerQuery.safeParse({ mode: 'live' }).success, true);
  for (const query of [{}, { mode: 'other' }, { mode: 'live', other: '1' }]) {
    assert.equal(offerQuery.safeParse(query).success, false);
  }
});

test('API-14 API-31 a command body holds what its path does not, and nothing else', () => {
  assert.equal(choiceBody.safeParse({ option: 0, maximum: '5' }).success, true);
  for (const body of [retryBody, illustrationBody]) {
    assert.equal(body.safeParse({ maximum: '5' }).success, true);
  }
  for (const body of [choiceBody, retryBody, illustrationBody]) {
    for (const malformed of [
      undefined,
      {},
      { option: 0, maximum: 5 },
      { option: 0, maximum: '5', storyId: 'forged' },
    ]) {
      assert.equal(body.safeParse(malformed).success, false);
    }
  }
});

test('API-14 a passage number that the database cannot hold is not well formed', () => {
  assert.equal(numberParam.parse('2147483647'), 2_147_483_647);
  for (const value of ['2147483648', '99999999999999999999']) {
    assert.equal(numberParam.safeParse(value).success, false, value);
  }
});

test('API-14 API-115 a changed Story Prompt is as long as a start takes, and no longer', () => {
  const body = (prompt: string) => ({ revision: 1, prompt });
  assert.equal(promptBody.safeParse(body('x'.repeat(24_000))).success, true);
  assert.equal(promptBody.safeParse(body('x'.repeat(24_001))).success, false);
  assert.equal(
    promptBody.safeParse({ ...body('x'), storyId: 'forged' }).success,
    false,
  );
});

test('API-14 API-114 a command before the story begins holds what its path does not', () => {
  const paid = { revision: 1, maximum: '5' };
  assert.equal(paidSetupBody.safeParse(paid).success, true);
  // Without the revision of the Story Prompt nothing is paid for (SP-364, SP-368).
  assert.equal(paidSetupBody.safeParse({ maximum: '5' }).success, false);
  assert.equal(keepBody.safeParse({ revision: 1 }).success, true);
  for (const body of [paidSetupBody, keepBody, promptBody]) {
    for (const malformed of [undefined, {}, { revision: 0, maximum: 5 }]) {
      assert.equal(body.safeParse(malformed).success, false);
    }
  }
});
