import assert from 'node:assert/strict';
import test from 'node:test';
import {
  decodeCompactNarrativeJson,
  type NarrativeFrameCap,
} from '../src/narrative-wire';

const CAPS: readonly NarrativeFrameCap[] = [1024, 2048, 131072, 196608];
const MAX_CAP: NarrativeFrameCap = 196608;

const encode = (text: string) => new TextEncoder().encode(text);
const decode = (text: string, cap: NarrativeFrameCap = MAX_CAP) =>
  decodeCompactNarrativeJson(encode(text), cap);
const ok = (value: unknown) => ({ ok: true, value });
const framing = { ok: false, reason: 'framing' };
const size = { ok: false, reason: 'size' };

function nested(depth: number) {
  return '['.repeat(depth) + ']'.repeat(depth);
}

test('accepts compact object, nested containers and canonical primitives', () => {
  assert.deepEqual(
    decode('{"a":[1,{"b":null,"c":[true,false,"x"]}],"d":{"e":-1.5}}'),
    ok({ a: [1, { b: null, c: [true, false, 'x'] }], d: { e: -1.5 } }),
  );
  assert.deepEqual(decode('null'), ok(null));
  assert.deepEqual(decode('0'), ok(0));
  assert.deepEqual(decode('true'), ok(true));
  assert.deepEqual(decode('"x"'), ok('x'));
  assert.deepEqual(decode('[]'), ok([]));
  assert.deepEqual(decode('{}'), ok({}));
});

test('accepts full 24,000 code-unit strings at the 192 KiB cap without trimming', () => {
  const ascii = 'a'.repeat(24_000);
  const bmp = 'é世'.repeat(12_000);
  const astral = '😀'.repeat(12_000); // 24,000 UTF-16 code units
  const control = '\u0000\u0001\n\t\u001f'.repeat(4_800);
  for (const value of [ascii, bmp, astral, control]) {
    assert.equal(value.length, 24_000);
    const bytes = encode(JSON.stringify(value));
    assert.ok(bytes.byteLength <= MAX_CAP);
    const result = decodeCompactNarrativeJson(bytes, MAX_CAP);
    assert.deepEqual(result, ok(value));
  }
  const nul = '\u0000'.repeat(24_000);
  assert.deepEqual(decode(JSON.stringify({ text: nul })), ok({ text: nul }));
});

test('each cap accepts exactly cap bytes and refuses one more as size', () => {
  for (const cap of CAPS) {
    const exact = `"${'a'.repeat(cap - 2)}"`;
    assert.equal(encode(exact).byteLength, cap);
    assert.deepEqual(decode(exact, cap), ok('a'.repeat(cap - 2)));

    const over = `"${'a'.repeat(cap - 1)}"`;
    assert.equal(encode(over).byteLength, cap + 1);
    assert.deepEqual(decode(over, cap), size);
  }
});

test('size is measured in UTF-8 bytes, not UTF-16 length', () => {
  const text = `"${'é'.repeat(600)}"`;
  assert.ok(text.length < 1024);
  assert.equal(encode(text).byteLength, 1202);
  assert.deepEqual(decode(text, 1024), size);
  assert.deepEqual(decode(text, 2048), ok('é'.repeat(600)));
});

test('size refusal precedes any parsing of oversized malformed bytes', () => {
  const bytes = new Uint8Array(2000).fill(0xff);
  assert.deepEqual(decodeCompactNarrativeJson(bytes, 1024), size);
});

test('refuses BOM, malformed UTF-8, empty and structurally broken input', () => {
  const withBom = new Uint8Array([0xef, 0xbb, 0xbf, ...encode('{"a":1}')]);
  assert.deepEqual(decodeCompactNarrativeJson(withBom, MAX_CAP), framing);
  for (const malformed of [
    [0x22, 0xc3, 0x28, 0x22],
    [0x22, 0xff, 0x22],
    [0x22, 0xe2, 0x82, 0x22],
    [0x22, 0xed, 0xa0, 0x80, 0x22],
  ]) {
    assert.deepEqual(
      decodeCompactNarrativeJson(new Uint8Array(malformed), MAX_CAP),
      framing,
    );
  }
  assert.deepEqual(
    decodeCompactNarrativeJson(new Uint8Array(0), MAX_CAP),
    framing,
  );
  for (const broken of [
    '[1,2',
    '{"a":1',
    '[1}',
    '{"a":1]',
    ']',
    '[1]]',
    '[[1]',
    '"abc',
    '"abc\\',
    '"abc\\"',
    '{"a"',
    '[1,]',
    '{"a":}',
    'nul',
    '{"a":1}{"b":2}',
  ]) {
    assert.deepEqual(decode(broken), framing, broken);
  }
});

test('container depth: 16 nested arrays accepted, 17 refused', () => {
  const sixteen = decode(nested(16));
  assert.equal(sixteen.ok, true);
  assert.deepEqual(decode(nested(17)), framing);

  const objects16 = `${'{"a":'.repeat(15)}{}${'}'.repeat(15)}`;
  assert.equal(decode(objects16).ok, true);
  assert.deepEqual(decode(`{"a":${objects16}}`), framing);
});

test('node count: root plus 9,999 scalars accepted, 10,000 scalars refused', () => {
  const build = (count: number) => `[${new Array(count).fill('0').join(',')}]`;
  const accepted = decode(build(9_999));
  assert.equal(accepted.ok, true);
  assert.equal(accepted.ok && (accepted.value as unknown[]).length, 9_999);
  // 10,001 nodes; punctuation (1 + 1 + 9,999) is still below its limit.
  assert.deepEqual(decode(build(10_000)), framing);
});

test('node and punctuation bounds on empty objects', () => {
  const build = (count: number) => `[${new Array(count).fill('{}').join(',')}]`;
  // 10,000 nodes and 19,999 punctuation budget.
  assert.equal(decode(build(9_999)).ok, true);
  // 10,001 nodes and 20,001 punctuation budget.
  assert.deepEqual(decode(build(10_000)), framing);
});

test('object property values count as nodes', () => {
  const props = (count: number) =>
    `{${Array.from({ length: count }, (_, i) => `"k${i}":0`).join(',')}}`;
  assert.equal(decode(props(9_999)).ok, true);
  assert.deepEqual(decode(props(10_000)), framing);
});

test('structural characters inside strings are ignored by the scanner', () => {
  const value = ['}]"[{,:\\', { k: '"]', '}{': '\\"]]}}' }, ',,,,::::'];
  assert.deepEqual(decode(JSON.stringify(value)), ok(value));
  assert.deepEqual(decode('["]","[","\\"","\\\\"]'), ok([']', '[', '"', '\\']));
  // Depth and punctuation limits count only structure outside strings.
  const noisy = '['.repeat(40) + ',:'.repeat(30_000);
  assert.deepEqual(decode(JSON.stringify(noisy)), ok(noisy));
});

test('duplicate keys cannot be accepted by native parse alone', () => {
  for (const duplicate of [
    '{"a":1,"a":2}',
    '{"a":1,"a":1}',
    '{"a":1,"\\u0061":2}',
    '{"\\u0061":1,"a":1}',
    '{"x":{"b":1,"b":1}}',
    '[{"k":0},{"j":1,"j":1}]',
  ]) {
    assert.deepEqual(decode(duplicate), framing, duplicate);
  }
  // Native parse alone silently keeps the last duplicate.
  assert.deepEqual(JSON.parse('{"a":1,"a":2}'), { a: 2 });
});

test('noncompact or non-canonical spellings are framing refusals', () => {
  for (const spelled of [
    ' {"a":1}',
    '{"a":1} ',
    '{"a":1}\n',
    '\n[1]',
    '{"a": 1}',
    '[1, 2]',
    '"\\u0061"',
    '"\\/"',
    '"\\u00e9"',
    '"\\uD800"',
    '-0',
    '[-0]',
    '1e309',
    '[1e309]',
    '1.0',
    '1E2',
    '[1e2]',
    '0.10',
    '{"2":1,"1":2}',
    '{"b":{"2":0,"1":0}}',
  ]) {
    assert.deepEqual(decode(spelled), framing, spelled);
  }
  assert.deepEqual(decode('{"1":2,"2":1}'), ok({ 1: 2, 2: 1 }));
  assert.deepEqual(decode('"é"'), ok('é'));
  assert.deepEqual(decode('"\\u0000"'), ok('\u0000'));
});

test('canonical escaped lone surrogate passes framing only', () => {
  assert.deepEqual(decode('"\\ud800"'), ok('\ud800'));
  assert.deepEqual(decode('["\\udfff"]'), ok(['\udfff']));
});

test('unsupported caps are framing refusals regardless of input', () => {
  for (const cap of [0, 1, 4096, 65536, 196609, -1, Number.NaN]) {
    assert.deepEqual(
      decodeCompactNarrativeJson(encode('{}'), cap as NarrativeFrameCap),
      framing,
      String(cap),
    );
  }
  assert.deepEqual(
    decodeCompactNarrativeJson(new Uint8Array(5000), 4096 as NarrativeFrameCap),
    framing,
  );
});

test('failure results carry no input bytes or decoded text', () => {
  const secret = '{"secret":"sensitive","secret":"sensitive"}';
  const result = decode(secret);
  assert.deepEqual(result, framing);
  assert.deepEqual(Object.keys(result).sort(), ['ok', 'reason']);
});
