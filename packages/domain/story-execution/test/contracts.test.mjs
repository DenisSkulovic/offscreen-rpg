import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import * as contracts from '../dist/contracts/index.js';
import { encodeExact, decodeExact } from '../dist/server/index.js';

const C = '11111111-1111-4111-9111-111111111111';
const OP = '22222222-2222-4222-a222-222222222222';
const M = '33333333-3333-4333-b333-333333333333';
const S = '44444444-4444-4444-8444-444444444444';
const V = '55555555-5555-4555-9555-555555555555';
const D = '66666666-6666-4666-a666-666666666666';
const NATIVE_V7 = '01a224b6-e8dc-7bca-9c46-5e5ade6204f5';
const H = (c) => c.repeat(64);
const enc = new TextEncoder();

// Independent goldens: produced with Python 3 stdlib json.dumps(ensure_ascii=False,
// separators=(',',':')) + hashlib.sha256 over the UTF-8 bytes of fixed fixture arrays.
const GOLDEN = {
  capture: {
    text: '["story-execution.fixture-capture.v1",["own\u00e9r-\u65e5\u672c","11111111-1111-4111-9111-111111111111","22222222-2222-4222-a222-222222222222","33333333-3333-4333-b333-333333333333","44444444-4444-4444-8444-444444444444"],"opening",0,null,"55555555-5555-4555-9555-555555555555",1,"caf\u00e9 \\"q\\" \u2603 \ud83d\ude00"]',
    sha: '71e40face6d5306289379f3cf556904dfd2e5e58f96819f116515b684b7bf726',
  },
  delivery: {
    text: '["story-execution.delivery.v1",["own\u00e9r-\u65e5\u672c","11111111-1111-4111-9111-111111111111","22222222-2222-4222-a222-222222222222","33333333-3333-4333-b333-333333333333","44444444-4444-4444-8444-444444444444"],"01a224b6-e8dc-7bca-9c46-5e5ade6204f5","66666666-6666-4666-a666-666666666666","aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb","cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"]',
    sha: '2cb9263e1aa5d3e00c01bf7b4995eee6450a2368b373b401a74917c7ca338aa4',
  },
  result: {
    text: '["story-execution.result.v1",["own\u00e9r-\u65e5\u672c","11111111-1111-4111-9111-111111111111","22222222-2222-4222-a222-222222222222","33333333-3333-4333-b333-333333333333","44444444-4444-4444-8444-444444444444"],"01a224b6-e8dc-7bca-9c46-5e5ade6204f5","66666666-6666-4666-a666-666666666666","aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","fixture-body.v1","dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd","eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"]',
    sha: 'f1266dbb4e5bbc773d410097dec5a534a80aec0c0f8132c157e644ec3f365ee7',
  },
  nul: {
    text: '["a\\u0000b","\u00fc\\n"]',
    sha: '01cf3d7e64965666fe3e471b5eae7d16e333bf9a6540d4bc4b4fd751bbf93589',
  },
};

const scope = () => ['ownér-日本', C, OP, M, S];
const capture = () => [
  'story-execution.fixture-capture.v1',
  scope(),
  'opening',
  0,
  null,
  V,
  1,
  'café "q" ☃ \u{1F600}',
];
const delivery = () => [
  'story-execution.delivery.v1',
  scope(),
  NATIVE_V7,
  D,
  H('a'),
  H('b'),
  H('c'),
];
const result = () => [
  'story-execution.result.v1',
  scope(),
  NATIVE_V7,
  D,
  H('a'),
  'fixture-body.v1',
  H('d'),
  H('e'),
];
// Test-local generic parser: codec is generic over the parser, and the real parsers refuse NUL.
const nulParser = (v) =>
  Array.isArray(v) &&
  v.length === 2 &&
  typeof v[0] === 'string' &&
  typeof v[1] === 'string'
    ? [v[0], v[1]]
    : null;

const pair = (text) => {
  const bytes = enc.encode(text);
  return { bytes, sha256: createHash('sha256').update(bytes).digest('hex') };
};

test('golden: capture with non-ASCII matches Python bytes and digest', () => {
  const e = encodeExact(capture(), contracts.parseCapture);
  assert.equal(new TextDecoder().decode(e.bytes), GOLDEN.capture.text);
  assert.equal(e.sha256, GOLDEN.capture.sha);
  assert.deepEqual(
    decodeExact({ bytes: e.bytes, sha256: e.sha256 }, contracts.parseCapture),
    capture(),
  );
});

test('golden: native v7 run id survives unchanged in delivery and result', () => {
  const d = encodeExact(delivery(), contracts.parseDelivery);
  assert.equal(new TextDecoder().decode(d.bytes), GOLDEN.delivery.text);
  assert.equal(d.sha256, GOLDEN.delivery.sha);
  assert.equal(d.value[2], NATIVE_V7);
  const r = encodeExact(result(), contracts.parseResult);
  assert.equal(new TextDecoder().decode(r.bytes), GOLDEN.result.text);
  assert.equal(r.sha256, GOLDEN.result.sha);
  assert.equal(decodeExact(r, contracts.parseResult)[2], NATIVE_V7);
});

test('golden: escaped NUL and newline match Python escaping (generic parser)', () => {
  const e = encodeExact(['a\u0000b', 'ü\n'], nulParser);
  assert.equal(new TextDecoder().decode(e.bytes), GOLDEN.nul.text);
  assert.equal(e.sha256, GOLDEN.nul.sha);
  assert.deepEqual(decodeExact(e, nulParser), ['a\u0000b', 'ü\n']);
  // capture input may carry NUL (escaped exactly); only the owner id is NUL-free
  const c = capture();
  c[7] = 'a\u0000b';
  const enc = encodeExact(c, contracts.parseCapture);
  assert.equal(decodeExact(enc, contracts.parseCapture)[7], 'a\u0000b');
  const o = capture();
  o[1] = ['ow\u0000ner', ...o[1].slice(1)];
  assert.throws(() => encodeExact(o, contracts.parseCapture));
});

test('detached: mutating the caller array or bytes after encode changes nothing', () => {
  const src = capture();
  const e = encodeExact(src, contracts.parseCapture);
  src[7] = 'mutated';
  src[1][0] = 'mutated';
  assert.equal(new TextDecoder().decode(e.bytes), GOLDEN.capture.text);
  assert.equal(e.value[7], 'café "q" ☃ \u{1F600}');
  const callerBytes = Uint8Array.from(e.bytes);
  const decoded = decodeExact(
    { bytes: callerBytes, sha256: e.sha256 },
    contracts.parseCapture,
  );
  callerBytes.fill(0x41);
  assert.equal(decoded[7], 'café "q" ☃ \u{1F600}');
  decoded[1][0] = 'x';
  assert.equal(decodeExact(e, contracts.parseCapture)[1][0], 'ownér-日本');
});

test('hostile getters, symbols, extras and proxies are never invoked', () => {
  let hits = 0;
  const tick = () => {
    hits += 1;
    return 'x';
  };
  const getterArr = capture();
  Object.defineProperty(getterArr, 7, {
    get: tick,
    enumerable: true,
    configurable: true,
  });
  assert.throws(() => encodeExact(getterArr, contracts.parseCapture));
  const nestedGetter = capture();
  Object.defineProperty(nestedGetter[1], 0, {
    get: tick,
    enumerable: true,
    configurable: true,
  });
  assert.throws(() => encodeExact(nestedGetter, contracts.parseCapture));
  const sym = capture();
  sym[Symbol('s')] = 1;
  assert.throws(() => encodeExact(sym, contracts.parseCapture));
  const extra = capture();
  extra.extra = 1;
  assert.throws(() => encodeExact(extra, contracts.parseCapture));
  const sparse = capture();
  delete sparse[4];
  assert.throws(() => encodeExact(sparse, contracts.parseCapture));
  const proto = capture();
  Object.setPrototypeOf(proto, {
    get 0() {
      return tick();
    },
  });
  assert.throws(() => encodeExact(proto, contracts.parseCapture));
  const trap = () => {
    hits += 1;
    return undefined;
  };
  const handler = new Proxy({}, { get: () => trap });
  assert.throws(() =>
    encodeExact(new Proxy(capture(), handler), contracts.parseCapture),
  );
  const inner = capture();
  inner[1] = new Proxy(scope(), handler);
  assert.throws(() => encodeExact(inner, contracts.parseCapture));
  const toJson = capture();
  toJson[7] = { toJSON: tick };
  assert.throws(() => encodeExact(toJson, contracts.parseCapture));
  const e = encodeExact(capture(), contracts.parseCapture);
  assert.throws(() =>
    decodeExact(
      new Proxy({ bytes: e.bytes, sha256: e.sha256 }, handler),
      contracts.parseCapture,
    ),
  );
  assert.throws(() =>
    decodeExact(
      {
        get bytes() {
          return tick();
        },
        sha256: e.sha256,
      },
      contracts.parseCapture,
    ),
  );
  assert.equal(hits, 0);
});

test('negative: noncanonical raw encoding of the same decoded value is refused', () => {
  const canonical = GOLDEN.delivery.text;
  assert.doesNotThrow(() =>
    decodeExact(pair(canonical), contracts.parseDelivery),
  );
  const variants = [
    canonical.replace(/,/g, ', '), // whitespace
    canonical.replace('delivery.v1', 'delivery\\u002ev1'), // escaped ASCII
    `${canonical}\n`, // trailing LF
    canonical.replace('é', '\\u00e9'), // escaped non-ASCII, same value
  ];
  for (const v of variants) {
    // each variant decodes to the same value and carries its own matching digest
    assert.deepEqual(
      contracts.parseDelivery(JSON.parse(v)),
      contracts.parseDelivery(JSON.parse(canonical)),
    );
    assert.throws(
      () => decodeExact(pair(v), contracts.parseDelivery),
      /noncanonical|invalid JSON/,
    );
  }
  const bom = Uint8Array.from([0xef, 0xbb, 0xbf, ...enc.encode(canonical)]);
  assert.throws(() =>
    decodeExact(
      { bytes: bom, sha256: createHash('sha256').update(bom).digest('hex') },
      contracts.parseDelivery,
    ),
  );
});

test('negative: altered or malformed digest is refused', () => {
  const good = pair(GOLDEN.delivery.text);
  const flipped = (good.sha256[0] === '0' ? '1' : '0') + good.sha256.slice(1);
  assert.throws(
    () =>
      decodeExact(
        { bytes: good.bytes, sha256: flipped },
        contracts.parseDelivery,
      ),
    /digest/,
  );
  assert.throws(
    () =>
      decodeExact(
        { bytes: good.bytes, sha256: good.sha256.toUpperCase() },
        contracts.parseDelivery,
      ),
    /digest/,
  );
  assert.throws(() =>
    decodeExact({ bytes: good.bytes, sha256: 'abc' }, contracts.parseDelivery),
  );
});

test('negative: crossed identity classes are refused', () => {
  const nil = '00000000-0000-0000-0000-000000000000';
  assert.throws(() =>
    encodeExact(
      [...delivery().slice(0, 3), NATIVE_V7, ...delivery().slice(4)],
      contracts.parseDelivery,
    ),
  ); // native id as local delivery id
  const localRun = delivery();
  localRun[2] = D; // local v4 is syntactically a native shape: accepted, but a native v7 as local is not
  const crossed = delivery();
  crossed[3] = NATIVE_V7;
  assert.throws(() => encodeExact(crossed, contracts.parseDelivery));
  const nilRun = delivery();
  nilRun[2] = nil;
  assert.throws(() => encodeExact(nilRun, contracts.parseDelivery));
  const tagCross = delivery();
  tagCross[0] = 'story-execution.result.v1';
  assert.throws(() => encodeExact(tagCross, contracts.parseDelivery));
  // bytes of one tuple kind never decode as another
  assert.throws(() =>
    decodeExact(pair(GOLDEN.result.text), contracts.parseDelivery),
  );
});

test('negative: invalid UTF-8 and malformed JSON are refused', () => {
  const bad = Uint8Array.from([0x5b, 0x22, 0xc3, 0x28, 0x22, 0x5d]); // ["\xc3("]
  const sha = createHash('sha256').update(bad).digest('hex');
  assert.throws(
    () => decodeExact({ bytes: bad, sha256: sha }, nulParser),
    /UTF-8/,
  );
  assert.throws(() => decodeExact(pair('[1,'), nulParser), /JSON/);
  assert.throws(() =>
    decodeExact({ bytes: new Uint8Array(0), sha256: H('0') }, nulParser),
  );
});

test('negative: cap overruns are refused before admission', () => {
  const big = capture();
  big[7] = '"'.repeat(4096); // within 4096 bytes raw, escaped to 8192+ in an 8 KiB tuple
  assert.throws(() => encodeExact(big, contracts.parseCapture));
  const longString = capture();
  longString[7] = 'x'.repeat(20000);
  assert.throws(() => encodeExact(longString, contracts.parseCapture));
  assert.throws(() => encodeExact([[[[[]]]]], nulParser), /nesting/);
  assert.throws(() => encodeExact(new Array(9).fill('x'), nulParser), /length/);
  const oversized = new Uint8Array(12 * 1024 + 1).fill(0x20);
  assert.throws(
    () => decodeExact({ bytes: oversized, sha256: H('0') }, nulParser),
    /over bound/,
  );
});

test('T02 negatives: local v7, nil, uppercase, wrong arity and order', () => {
  assert.equal(contracts.isLocalId(C), true);
  assert.equal(contracts.isLocalId(NATIVE_V7), false);
  assert.equal(contracts.isNativeRunId(NATIVE_V7), true);
  assert.equal(
    contracts.isNativeRunId('00000000-0000-0000-0000-000000000000'),
    false,
  );
  assert.equal(contracts.isLocalId(OP.toUpperCase()), false);
  assert.equal(contracts.isNativeRunId(NATIVE_V7.toUpperCase()), false);
  assert.equal(contracts.isSha256(H('A')), false);
  assert.equal(contracts.parseCapture(capture().slice(0, 7)), null);
  assert.equal(contracts.parseCapture([...capture(), 1]), null);
  const swapped = capture();
  [swapped[2], swapped[3]] = [swapped[3], swapped[2]];
  assert.equal(contracts.parseCapture(swapped), null);
  const upperScope = capture();
  upperScope[1][2] = OP.toUpperCase();
  assert.equal(contracts.parseCapture(upperScope), null);
});
