import assert from 'node:assert/strict';
import { test } from 'node:test';
import { digestOf } from '@offscreen/text-versioning';
import {
  canonicalIntentJson,
  prepareIntent,
} from '../../../src/legacy/commands/intent.js';

test('canonical JSON sorts members and omits undefined', () => {
  assert.equal(
    canonicalIntentJson({ b: 1, a: [true, null, { z: 2, y: undefined }] }),
    '{"a":[true,null,{"z":2}],"b":1}',
  );
  assert.equal(
    canonicalIntentJson({ a: 1, b: 2 }),
    canonicalIntentJson({ b: 2, a: 1 }),
  );
});

test('canonical JSON is pure ASCII: NUL and non-BMP characters are escaped', () => {
  const text = canonicalIntentJson({ k: 'a\0b\u{1F600}é ' });
  assert.equal(/^[ -~]*$/.test(text), true);
  assert.equal(text.includes('\0'), false);
  assert.equal(text, '{"k":"a\\u0000b\\ud83d\\ude00\\u00e9\\u2028"}');
  const parsed: unknown = JSON.parse(text);
  assert.ok(typeof parsed === 'object' && parsed !== null);
  assert.equal(Reflect.get(parsed, 'k'), 'a\0b\u{1F600}é ');
});

test('canonical JSON keeps a lone surrogate distinct from its neighbours', () => {
  assert.notEqual(
    canonicalIntentJson({ k: '\ud800' }),
    canonicalIntentJson({ k: '�' }),
  );
});

test('canonical JSON refuses a non-finite number', () => {
  for (const n of [
    Number.NaN,
    Number.POSITIVE_INFINITY,
    Number.NEGATIVE_INFINITY,
  ]) {
    assert.throws(() => canonicalIntentJson({ n }), RangeError);
  }
});

test('canonical JSON witness: mixed values, -0 and omitted undefined members', () => {
  assert.equal(
    canonicalIntentJson({
      a: [
        { b: true, c: null, n: -0, s: 'x' },
        { z: 1, omit: undefined },
      ],
      flag: false,
    }),
    '{"a":[{"b":true,"c":null,"n":0,"s":"x"},{"z":1}],"flag":false}',
  );
});

test('free text becomes a digest; the body is returned for content storage', async () => {
  const premise = 'A lamp\0 at \u{1F30A} sea';
  const prepared = await prepareIntent({
    envelope: { v: 1, kind: 'launch' },
    texts: { premise, copy: premise },
  });
  const digest = digestOf(premise);
  assert.equal(
    prepared.intent,
    `{"kind":"launch","texts":{"copy":"${digest}","premise":"${digest}"},"v":1}`,
  );
  assert.equal(prepared.intent.includes(premise), false);
  assert.equal(prepared.contents.length, 1);
  const content = prepared.contents[0];
  assert.ok(content);
  assert.equal(content.digest, digest);
  assert.equal(content.byteLength, Buffer.byteLength(premise));
  assert.equal(prepared.intentDigest.length, 64);
});

test('equal commands give equal intents; a changed text changes it', async () => {
  const make = (premise: string) =>
    prepareIntent({ envelope: { v: 1 }, texts: { premise } });
  assert.equal((await make('x')).intent, (await make('x')).intent);
  assert.notEqual((await make('x')).intent, (await make('y')).intent);
});

test('text that is not well-formed Unicode is refused', async () => {
  await assert.rejects(
    prepareIntent({ envelope: { v: 1 }, texts: { premise: '\ud800' } }),
    RangeError,
  );
});
