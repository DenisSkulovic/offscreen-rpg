import assert from 'node:assert/strict';
import { test } from 'node:test';

import { captureField, readRecordShell, recordFramingBytes, snapshotPlain } from '../src/narrative-v1/capture.js';
import {
  compareAscii,
  encodeTuple,
  equalTuple,
  scalarCount,
  shaText,
  utf8Bytes,
} from '../src/narrative-v1/commitments.js';
import {
  NarrativeFault,
  parseArtifactAliases,
  parseCandidate,
  parseCommitment,
  parseDescriptor,
  parseDirection,
  parseLateSources,
  parseObservationBase,
  parseOrientation,
  parsePolicy,
  parsePrepareBase,
  parseProjection,
  parsePurpose,
  parseReleaseLookupPin,
  parseStage,
} from '../src/narrative-v1/contracts.js';
import type { Plain, RefusalCode } from '../src/narrative-v1/contracts.js';

// ---------------------------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------------------------

/** Exact controlled fault, never a generic throw. */
function refuses(run: () => unknown, code: RefusalCode): void {
  assert.throws(run, (error: unknown) => {
    assert.ok(error instanceof NarrativeFault, 'expected a NarrativeFault');
    assert.equal(error.code, code);
    return true;
  });
}

/** A Proxy whose every trap counts; none may ever run. */
function countingProxy<T extends object>(target: T): { proxy: T; calls: () => number } {
  let count = 0;
  const handler: Record<string, unknown> = {};
  for (const trap of [
    'get',
    'set',
    'has',
    'ownKeys',
    'getPrototypeOf',
    'setPrototypeOf',
    'getOwnPropertyDescriptor',
    'defineProperty',
    'deleteProperty',
    'isExtensible',
    'preventExtensions',
  ]) {
    handler[trap] = (...args: unknown[]): unknown => {
      count += 1;
      return (Reflect as unknown as Record<string, (...a: unknown[]) => unknown>)[trap]?.(...args);
    };
  }
  return { proxy: new Proxy(target, handler as ProxyHandler<T>), calls: () => count };
}

function nest(levels: number): Plain {
  let value: Plain = 0;
  for (let level = 0; level < levels; level += 1) value = [value];
  return value;
}

const uid = (n: number): string => `${String(n).padStart(8, '0')}-0000-4000-8000-000000000000`;
const UUID_A = uid(1);
const UUID_B = uid(2);
const UUID_C = uid(3);
const SHA = 'a'.repeat(64);
const SCOPE: Plain = ['owner-1', UUID_A, UUID_B, UUID_C];
const ROOT: Plain = [UUID_A, UUID_B, SHA, 'library.root.v1'];
const VIEW: Plain = [ROOT, [UUID_C, SHA]];
const DOC: Plain = [UUID_A, UUID_B, SHA, 1];
const grant = (attachment: string, epoch = 1): Plain => [attachment, UUID_B, epoch, UUID_C, epoch];
const matrix = (): Plain => Array.from({ length: 5 }, () => 'reference-only');

function prepareBase(overrides: { [key: string]: Plain } = {}): Plain {
  return {
    scope: SCOPE,
    reservedSceneId: UUID_A,
    view: VIEW,
    grants: [grant(uid(1))],
    stageId: UUID_B,
    inputDigest: SHA,
    profileRef: DOC,
    policyRef: DOC,
    releasePin: ['offscreen.storyteller', 1, SHA],
    ...overrides,
  };
}

function direction(overrides: { [index: number]: Plain } = {}): Plain {
  const fields: Plain[] = ['tone', 'activity', 'rhythm', 'responsive', 'surprise', '', '', '', []];
  for (const [index, value] of Object.entries(overrides)) fields[Number(index)] = value;
  return fields;
}

const continuation = (overrides: { [index: number]: Plain } = {}): Plain => {
  const fields: Plain[] = ['continuation', 1, UUID_A, UUID_B, UUID_C, DOC, 'Title', ['p1'], 'label', 'intent', null];
  for (const [index, value] of Object.entries(overrides)) fields[Number(index)] = value;
  return fields;
};

const projection = (overrides: { [index: number]: Plain } = {}): Plain => {
  const record: Plain = [UUID_A, SCOPE, [VIEW, UUID_A, UUID_B], 'markdown.v1', 0, 5, SHA, []];
  const fields: Plain[] = [false, record, 'lore', 'canon', null, 'current', 'hello'];
  for (const [index, value] of Object.entries(overrides)) fields[Number(index)] = value;
  return fields;
};

const descriptor = (overrides: { [index: number]: Plain } = {}): Plain => {
  const fields: Plain[] = ['library.read', 1, SHA, 'library_read', SHA, 'Read a page'];
  for (const [index, value] of Object.entries(overrides)) fields[Number(index)] = value;
  return fields;
};

const descriptorRef: Plain = ['library.read', 1, SHA, 'library_read', SHA];

function candidate(scene: { [key: string]: Plain } = {}, top: { [key: string]: Plain } = {}): Plain {
  return {
    scene: {
      title: 'A title',
      paragraphs: ['One.'],
      prompt: 'What now?',
      choices: [{ localKey: 'go', label: 'Go', intent: 'Leave' }],
      ...scene,
    },
    evidence: [],
    selectedCandidates: [],
    ...top,
  };
}

const choice = (localKey: string, label: string, intent: string): Plain => ({ localKey, label, intent });

// ---------------------------------------------------------------------------------------------
// Commitment codec: exact independent vectors (computed outside the implementation)
// ---------------------------------------------------------------------------------------------

test('encodeTuple matches independent compact JSON and SHA-256 vectors', () => {
  const vectors: [readonly unknown[], string, string][] = [
    [
      ['storyteller.test.v1', 1, true, null, ['a', 'é']],
      '["storyteller.test.v1",1,true,null,["a","é"]]',
      '66548b33a2eae020b14c152139f4d892b1ab6b1ad1e482fb2051447dcb1fde95',
    ],
    [
      ['\u{1F600}'],
      '["\u{1F600}"]',
      'aff2a0387611973d359e99d65ccf8953b41a00e9415a4e83ee6aab1e3c72a4ab',
    ],
    [
      ['a\nb"c\u0001'],
      '["a\\nb\\"c\\u0001"]',
      'a4f4287628fd03674bad1b34f8fe605520b6c22b50774d20ea4e6ebc21cd75b1',
    ],
    [[[], [[]]], '[[],[[]]]', '1a9bf8ec93c2e63234ca0b7a92f0efee861c3676eef8ac8cd3b3097621178318'],
  ];
  for (const [tuple, canonical, digest] of vectors) {
    const commitment = encodeTuple(tuple, 1024);
    assert.equal(commitment.canonical, canonical);
    assert.equal(commitment.digest, digest);
  }
  assert.equal(utf8Bytes('["storyteller.test.v1",1,true,null,["a","é"]]'), 46);
});

test('distinct domain tags give distinct canonical bytes and digests', () => {
  const prepare = encodeTuple(['storyteller.prepare.v1', 1], 1024);
  const body = encodeTuple(['storyteller.body.v1', 1], 1024);
  assert.equal(prepare.digest, 'cba12dcb1cc8792b729d5810ea168fa83b0d6a82fc4242d4b91cba8c444a5b41');
  assert.equal(body.digest, '7f6d51ba334579a47834c4ed183d9373d5f0e2590268afa05a2a19705b77e193');
  assert.notEqual(prepare.canonical, body.canonical);
});

test('composed and decomposed Unicode are different values; astral counts once', () => {
  const composed = encodeTuple(['x', 'é'], 1024);
  const decomposed = encodeTuple(['x', 'é'], 1024);
  assert.equal(composed.digest, '183ea1fe981866520281e8908372f688fe4bb2c71325c9903a5359b150c517ca');
  assert.equal(decomposed.digest, 'f46807d21ab4dfcf083ac93644f94a3b6630611f600157bb80cad6cbab14e81d');
  assert.equal(equalTuple(['x', 'é'], ['x', 'é']), false);
  assert.equal(equalTuple(['x', 'é'], ['x', 'é']), true);
  assert.equal(scalarCount('é'), 1);
  assert.equal(scalarCount('é'), 2);
  assert.equal(scalarCount('\u{1F600}'), 1);
  assert.equal(utf8Bytes('\u{1F600}'), 4);
});

test('shaText hashes raw UTF-8 text and refuses malformed Unicode', () => {
  assert.equal(shaText('abc'), 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(shaText(''), 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  refuses(() => shaText('\ud800'), 'invalid-content');
  refuses(() => utf8Bytes('a\udc00'), 'invalid-content');
  refuses(() => scalarCount('\ud800x'), 'invalid-content');
});

test('encodeTuple refuses malformed values and enforces the byte cap at the boundary', () => {
  refuses(() => encodeTuple(['\ud800'], 1024), 'invalid-content');
  refuses(() => encodeTuple([-0], 1024), 'invalid-content');
  refuses(() => encodeTuple([1.5], 1024), 'invalid-content');
  refuses(() => encodeTuple([2 ** 53], 1024), 'invalid-content');
  refuses(() => encodeTuple([undefined], 1024), 'invalid-content');
  refuses(() => encodeTuple([{ a: 1 }], 1024), 'invalid-content');
  // eslint-disable-next-line no-sparse-arrays
  refuses(() => encodeTuple([1, , 2], 1024), 'invalid-content');
  // '["abc"]' is 7 bytes: exact fit passes, one over refuses.
  assert.equal(encodeTuple(['abc'], 7).canonical, '["abc"]');
  refuses(() => encodeTuple(['abc'], 6), 'limit-exceeded');
});

test('compareAscii is code-unit order and refuses non-ASCII', () => {
  assert.equal(compareAscii('a', 'b'), -1);
  assert.equal(compareAscii('b', 'a'), 1);
  assert.equal(compareAscii('a', 'a'), 0);
  assert.equal(compareAscii('B', 'a'), -1);
  refuses(() => compareAscii('é', 'a'), 'invalid-content');
});

// ---------------------------------------------------------------------------------------------
// readRecordShell
// ---------------------------------------------------------------------------------------------

test('readRecordShell copies own data values into a null-prototype shell', () => {
  const shell = readRecordShell({ a: 1, b: 'x' }, ['a'], ['b', 'c'], 'invalid-capture');
  assert.equal(Object.getPrototypeOf(shell), null);
  assert.deepEqual(Object.keys(shell), ['a', 'b']);
  const bare = Object.assign(Object.create(null) as object, { a: 2 });
  assert.equal(readRecordShell(bare, ['a'], [], 'invalid-capture')['a'], 2);
});

test('readRecordShell refuses non-records, prototypes, symbols and key mismatches with the supplied code', () => {
  const code: RefusalCode = 'delivery-mismatch';
  class Custom {
    a = 1;
  }
  const symbolKeyed = { a: 1, [Symbol('s')]: 2 };
  const nonEnumerable = Object.defineProperty({}, 'a', { value: 1, enumerable: false });
  for (const bad of [null, undefined, 'str', 5, [], [1], new Custom(), symbolKeyed, nonEnumerable]) {
    refuses(() => readRecordShell(bad, ['a'], [], code), code);
  }
  refuses(() => readRecordShell({ a: 1, extra: 2 }, ['a'], [], code), code);
  refuses(() => readRecordShell({}, ['a'], [], code), code);
  const many: { [key: string]: number } = {};
  for (let index = 0; index < 33; index += 1) many[`k${index}`] = index;
  refuses(() => readRecordShell(many, ['k0'], Object.keys(many), code), code);
});

test('readRecordShell refuses an own accessor without invoking it', () => {
  let calls = 0;
  const record = {};
  Object.defineProperty(record, 'a', {
    enumerable: true,
    get() {
      calls += 1;
      return 1;
    },
  });
  refuses(() => readRecordShell(record, ['a'], [], 'invalid-capture'), 'invalid-capture');
  assert.equal(calls, 0);
});

test('readRecordShell rejects proxies and revoked proxies before any trap runs', () => {
  const live = countingProxy({ a: 1 });
  refuses(() => readRecordShell(live.proxy, ['a'], [], 'invalid-capture'), 'invalid-capture');
  assert.equal(live.calls(), 0);
  const revocable = Proxy.revocable({ a: 1 }, {});
  revocable.revoke();
  refuses(() => readRecordShell(revocable.proxy, ['a'], [], 'invalid-capture'), 'invalid-capture');
});

test('a nested hostile value stays deferred in the shell and captureField refuses it with the supplied code', () => {
  let calls = 0;
  const hostile = {};
  Object.defineProperty(hostile, 'secret', {
    enumerable: true,
    get() {
      calls += 1;
      return 1;
    },
  });
  const shell = readRecordShell({ payload: hostile }, ['payload'], [], 'invalid-capture');
  assert.equal(calls, 0);
  const budget = { remaining: 1000 };
  refuses(
    () => captureField(shell, 'payload', budget, 'malformed-proposal', 'limit-exceeded'),
    'malformed-proposal',
  );
  assert.equal(calls, 0);
  assert.equal(budget.remaining, 1000);
});

test('recordFramingBytes counts braces, commas, quoted keys and colons only', () => {
  assert.equal(recordFramingBytes(readRecordShell({}, [], [], 'invalid-capture')), 2);
  const two = readRecordShell({ a: 'x', bb: 'y' }, ['a', 'bb'], [], 'invalid-capture');
  assert.equal(recordFramingBytes(two), 12); // {"a":,"bb":}
  const optionalAbsent = readRecordShell({ a: 'x' }, ['a'], ['bb'], 'invalid-capture');
  assert.equal(recordFramingBytes(optionalAbsent), 6); // {"a":}
});

// ---------------------------------------------------------------------------------------------
// snapshotPlain
// ---------------------------------------------------------------------------------------------

test('snapshotPlain returns a detached copy and the exact compact JSON byte count', () => {
  const input = { a: [1, 'café', '\u{1F600}', null, true, false], b: { c: 'x', d: [] } };
  const snapshot = snapshotPlain(input, 1024, 'invalid-capture', 'limit-exceeded');
  assert.equal(JSON.stringify(snapshot.value), JSON.stringify(input));
  assert.equal(snapshot.bytes, Buffer.byteLength(JSON.stringify(input), 'utf8'));
  input.a.push(99);
  input.b.c = 'changed';
  assert.equal(JSON.stringify(snapshot.value).includes('99'), false);
  assert.equal(JSON.stringify(snapshot.value).includes('changed'), false);
  assert.notEqual(snapshot.value, input);
});

test('snapshotPlain never invokes getters, proxy traps, toJSON or coercion', () => {
  let calls = 0;
  const bump = (): number => {
    calls += 1;
    return 1;
  };

  const getterRecord = {};
  Object.defineProperty(getterRecord, 'a', { enumerable: true, get: bump });
  const getterArray = [1];
  Object.defineProperty(getterArray, 0, { enumerable: true, get: bump });
  const withToJson = { a: 1, toJSON: bump }; // a function value is not Plain
  class WithProtoToJson {
    a = 1;
    toJSON(): number {
      return bump();
    }
  }
  const coerced = { a: { valueOf: bump, toString: bump } }; // function values refused, never called
  const live = countingProxy({ a: 1 });
  const liveArray = countingProxy([1]);

  for (const hostile of [getterRecord, getterArray, withToJson, new WithProtoToJson(), coerced]) {
    refuses(() => snapshotPlain(hostile, 1024, 'invalid-capture', 'limit-exceeded'), 'invalid-capture');
  }
  refuses(() => snapshotPlain(live.proxy, 1024, 'invalid-capture', 'limit-exceeded'), 'invalid-capture');
  refuses(() => snapshotPlain(liveArray.proxy, 1024, 'invalid-capture', 'limit-exceeded'), 'invalid-capture');
  assert.equal(calls, 0);
  assert.equal(live.calls(), 0);
  assert.equal(liveArray.calls(), 0);

  const revoked = Proxy.revocable({}, {});
  revoked.revoke();
  refuses(() => snapshotPlain(revoked.proxy, 1024, 'invalid-capture', 'limit-exceeded'), 'invalid-capture');
});

test('snapshotPlain refuses structural violations with the supplied shape code', () => {
  const shape: RefusalCode = 'evidence-mismatch';
  const run = (value: unknown): void => {
    snapshotPlain(value, 4096, shape, 'limit-exceeded');
  };
  const cyclic: { self?: unknown } = {};
  cyclic.self = cyclic;
  const cyclicArray: unknown[] = [];
  cyclicArray.push(cyclicArray);
  const customProtoArray = Object.setPrototypeOf([1], {}) as unknown[];
  const extraProperty = Object.assign([1], { extra: 2 });
  const symbolValue = { a: Symbol('s') };
  const symbolKey = { [Symbol('k')]: 1 };
  // eslint-disable-next-line no-sparse-arrays
  const sparse = [1, , 3];
  const nonEnumerable = Object.defineProperty({}, 'a', { value: 1, enumerable: false });
  for (const bad of [
    undefined,
    BigInt(1),
    () => 1,
    symbolValue,
    symbolKey,
    sparse,
    customProtoArray,
    extraProperty,
    cyclic,
    cyclicArray,
    nonEnumerable,
    new Date(0),
    new Map(),
    Object.create({ inherited: 1 }),
    -0,
    Number.NaN,
    Number.POSITIVE_INFINITY,
    1.5,
    2 ** 53,
    '\ud800',
    'x\udc00y',
    { '\ud800': 1 },
  ]) {
    refuses(() => run(bad), shape);
  }
});

test('snapshotPlain accepts null-prototype records and refuses a repeated cycle through a record', () => {
  const bare = Object.assign(Object.create(null) as object, { a: 1 });
  assert.equal(snapshotPlain(bare, 100, 'invalid-capture', 'limit-exceeded').bytes, 7);
  // Shared (acyclic) references are legal and copied separately.
  const shared = [1];
  assert.equal(snapshotPlain([shared, shared], 100, 'invalid-capture', 'limit-exceeded').bytes, 9);
});

test('snapshotPlain depth ceiling is 24 from the root depth and uses the limit code', () => {
  const run = (levels: number, rootDepth?: number): void => {
    snapshotPlain(nest(levels), 100_000, 'invalid-capture', 'limit-exceeded', rootDepth);
  };
  run(24);
  refuses(() => run(25), 'limit-exceeded');
  run(23, 1);
  refuses(() => run(24, 1), 'limit-exceeded');
});

test('snapshotPlain count ceilings: array 64, record 32, one over uses the limit code', () => {
  const array = (length: number): number[] => Array.from({ length }, () => 1);
  snapshotPlain(array(64), 10_000, 'invalid-capture', 'limit-exceeded');
  refuses(() => snapshotPlain(array(65), 10_000, 'invalid-capture', 'limit-exceeded'), 'limit-exceeded');
  const record = (keys: number): { [key: string]: number } => {
    const out: { [key: string]: number } = {};
    for (let index = 0; index < keys; index += 1) out[`k${index}`] = 1;
    return out;
  };
  snapshotPlain(record(32), 10_000, 'invalid-capture', 'limit-exceeded');
  refuses(() => snapshotPlain(record(33), 10_000, 'invalid-capture', 'limit-exceeded'), 'limit-exceeded');
});

test('snapshotPlain byte budget is exact and an over-budget string refuses before a later malformed suffix', () => {
  assert.equal(snapshotPlain(['abc'], 7, 'invalid-capture', 'limit-exceeded').bytes, 7);
  refuses(() => snapshotPlain(['abc'], 6, 'invalid-capture', 'limit-exceeded'), 'limit-exceeded');
  refuses(() => snapshotPlain(null, 3, 'invalid-capture', 'limit-exceeded'), 'limit-exceeded');
  assert.equal(snapshotPlain(null, 4, 'invalid-capture', 'limit-exceeded').bytes, 4);

  const malformedSuffix = `${'a'.repeat(10)}\ud800`;
  refuses(() => snapshotPlain(malformedSuffix, 5, 'invalid-capture', 'limit-exceeded'), 'limit-exceeded');
  refuses(() => snapshotPlain(malformedSuffix, 100, 'invalid-capture', 'limit-exceeded'), 'invalid-capture');
});

// ---------------------------------------------------------------------------------------------
// captureField: shared budget, local cap, original depth
// ---------------------------------------------------------------------------------------------

test('captureField charges the shared budget after framing, once per field', () => {
  const shell = readRecordShell({ a: 'xx', b: 'yy' }, ['a', 'b'], [], 'invalid-capture');
  const framing = recordFramingBytes(shell);
  assert.equal(framing, 11);
  const budget = { remaining: 100 - framing };
  assert.equal(captureField(shell, 'a', budget, 'invalid-capture', 'limit-exceeded'), 'xx');
  assert.equal(budget.remaining, 85);
  assert.equal(captureField(shell, 'b', budget, 'invalid-capture', 'limit-exceeded'), 'yy');
  assert.equal(budget.remaining, 81);
});

test('captureField reports the aggregate limit code and leaves a failed budget uncharged', () => {
  const shell = readRecordShell({ a: 'abcdef' }, ['a'], [], 'invalid-capture');
  const budget = { remaining: 5 };
  refuses(() => captureField(shell, 'a', budget, 'invalid-capture', 'evidence-mismatch'), 'evidence-mismatch');
  assert.equal(budget.remaining, 5);
});

test('captureField local cap: stricter and tied caps win with their own code; looser caps do not', () => {
  const shell = readRecordShell({ a: 'abcdefg' }, ['a'], [], 'invalid-capture'); // 9 bytes
  const capture = (remaining: number, localBytes: number): unknown =>
    captureField({ ...shell }, 'a', { remaining }, 'invalid-capture', 'limit-exceeded', {
      bytes: localBytes,
      code: 'delivery-mismatch',
    });
  refuses(() => capture(100, 5), 'delivery-mismatch'); // stricter local cap
  refuses(() => capture(8, 8), 'delivery-mismatch'); // tie: local code wins
  refuses(() => capture(5, 100), 'limit-exceeded'); // looser local cap: aggregate code
  assert.equal(capture(9, 9), 'abcdefg'); // exact fit
});

test('captureField snapshots at depth 1 so the original depth is kept', () => {
  const at = (levels: number): Plain =>
    captureField(
      readRecordShell({ a: nest(levels) }, ['a'], [], 'invalid-capture'),
      'a',
      { remaining: 100_000 },
      'invalid-capture',
      'limit-exceeded',
    );
  at(23);
  refuses(() => at(24), 'limit-exceeded');
});

test('captureField refuses a missing key with the shape code', () => {
  const shell = readRecordShell({}, [], ['a'], 'invalid-capture');
  refuses(() => captureField(shell, 'a', { remaining: 10 }, 'malformed-proposal', 'limit-exceeded'), 'malformed-proposal');
});

// ---------------------------------------------------------------------------------------------
// Parsers: shape, identity and count lower/upper/one-over
// ---------------------------------------------------------------------------------------------

test('parseReleaseLookupPin accepts lookup syntax and refuses malformed pins as invalid-capture', () => {
  assert.deepEqual(parseReleaseLookupPin(['any.family', 1, SHA]), ['any.family', 1, SHA]);
  assert.equal(parseReleaseLookupPin(['x'.repeat(96), 1, SHA])[0].length, 96);
  for (const bad of [
    ['f', 1],
    ['f', 1, SHA, 'extra'],
    ['f', 0, SHA],
    ['f', -0, SHA],
    ['f', 2 ** 53, SHA],
    [' ', 1, SHA],
    ['x'.repeat(97), 1, SHA],
    ['f', 1, 'A'.repeat(64)],
    ['f', 1, 'a'.repeat(63)],
    'f',
    null,
  ] as Plain[]) {
    refuses(() => parseReleaseLookupPin(bad), 'invalid-capture');
  }
});

test('parsePrepareBase: exact keys, identities, grant count and order', () => {
  const parsed = parsePrepareBase(prepareBase());
  assert.equal(parsed.grants.length, 1);
  assert.equal(parsePrepareBase(prepareBase({ grants: [] })).grants.length, 0);
  const four = [1, 2, 3, 4].map((n) => grant(uid(n)));
  assert.equal(parsePrepareBase(prepareBase({ grants: four })).grants.length, 4);
  refuses(() => parsePrepareBase(prepareBase({ grants: [...four, grant(uid(5))] })), 'limit-exceeded');

  refuses(() => parsePrepareBase(prepareBase({ grants: [grant(uid(2)), grant(uid(1))] })), 'invalid-capture');
  refuses(() => parsePrepareBase(prepareBase({ grants: [grant(uid(1)), grant(uid(1))] })), 'invalid-capture');
  refuses(() => parsePrepareBase(prepareBase({ extra: 1 })), 'invalid-capture');
  const missing = prepareBase() as { [key: string]: Plain };
  delete missing['stageId'];
  refuses(() => parsePrepareBase(missing), 'invalid-capture');
  refuses(() => parsePrepareBase([] as Plain), 'invalid-capture');
  refuses(() => parsePrepareBase(prepareBase({ reservedSceneId: '11111111-1111-1111-8111-111111111111' })), 'invalid-capture');
  refuses(() => parsePrepareBase(prepareBase({ releasePin: ['f', 0, SHA] })), 'invalid-capture');
});

test('parsePrepareBase: grant epochs 1..2^31-1 and owner ID <=256 UTF-8 bytes are shape ranges', () => {
  const withGrant = (epoch: number): Plain => prepareBase({ grants: [grant(uid(1), epoch)] });
  parsePrepareBase(withGrant(1));
  parsePrepareBase(withGrant(2 ** 31 - 1));
  refuses(() => parsePrepareBase(withGrant(0)), 'invalid-capture');
  refuses(() => parsePrepareBase(withGrant(2 ** 31)), 'invalid-capture');
  refuses(() => parsePrepareBase(withGrant(-0)), 'invalid-capture');
  const owner = (text: string): Plain => prepareBase({ scope: [text, UUID_A, UUID_B, UUID_C] });
  parsePrepareBase(owner('o'.repeat(256)));
  refuses(() => parsePrepareBase(owner('o'.repeat(257))), 'invalid-capture');
  refuses(() => parsePrepareBase(owner('  ')), 'invalid-capture');
  refuses(() => parsePrepareBase(owner('\ud800')), 'invalid-capture');
});

test('parseDirection: arity, nonblank fields, byte caps, avoid count', () => {
  assert.equal(parseDirection(direction()).length, 9);
  parseDirection(direction({ 0: 'x'.repeat(1024) }));
  refuses(() => parseDirection(direction({ 0: 'x'.repeat(1025) })), 'limit-exceeded');
  refuses(() => parseDirection(direction({ 0: '  ' })), 'invalid-capture');
  refuses(() => parseDirection(direction({ 3: 'eager' })), 'invalid-capture');
  refuses(() => parseDirection((direction() as Plain[]).slice(0, 8)), 'invalid-capture');
  parseDirection(direction({ 5: '', 6: '', 7: '' }));
  const avoid = (count: number): Plain => Array.from({ length: count }, () => 'no');
  parseDirection(direction({ 8: avoid(8) }));
  refuses(() => parseDirection(direction({ 8: avoid(9) })), 'limit-exceeded');
  parseDirection(direction({ 8: ['x'.repeat(240)] }));
  refuses(() => parseDirection(direction({ 8: ['x'.repeat(241)] })), 'limit-exceeded');
  refuses(() => parseDirection(direction({ 8: [''] })), 'invalid-capture');
});

test('parsePurpose separates missing material from malformed shape and applies upper bounds first', () => {
  assert.equal(parsePurpose(['opening-prompt', 'Begin']).missingMaterial, false);
  assert.equal(parsePurpose(['opening-prompt', '  ']).missingMaterial, true);
  assert.equal(parsePurpose(['opening-prepared', DOC, '']).missingMaterial, true);
  parsePurpose(['opening-prompt', 'x'.repeat(16 * 1024)]);
  refuses(() => parsePurpose(['opening-prompt', 'x'.repeat(16 * 1024 + 1)]), 'limit-exceeded');
  refuses(() => parsePurpose(['opening-prompt', 5]), 'invalid-capture');
  refuses(() => parsePurpose(['opening-prompt']), 'invalid-capture');
  refuses(() => parsePurpose(['mystery', 'x']), 'invalid-capture');
  refuses(() => parsePurpose(null), 'invalid-capture');

  assert.equal(parsePurpose(continuation()).missingMaterial, false);
  assert.equal(parsePurpose(continuation({ 7: [] })).missingMaterial, true);
  assert.equal(parsePurpose(continuation({ 7: ['ok', ' '] })).missingMaterial, true);
  assert.equal(parsePurpose(continuation({ 9: '' })).missingMaterial, true);
  refuses(() => parsePurpose((continuation() as Plain[]).slice(0, 10)), 'invalid-capture');
  refuses(() => parsePurpose(continuation({ 1: 0 })), 'invalid-capture');
  refuses(() => parsePurpose(continuation({ 10: undefined as unknown as Plain })), 'invalid-capture');
  // A blank title with an over-limit paragraph list reports the limit, not missing material.
  refuses(() => parsePurpose(continuation({ 6: ' ', 7: Array.from({ length: 65 }, () => 'p') })), 'limit-exceeded');
});

test('parsePurpose continuation caps follow the prior-authority limits, not the candidate limits', () => {
  parsePurpose(continuation({ 6: 'x'.repeat(200) }));
  refuses(() => parsePurpose(continuation({ 6: 'x'.repeat(201) })), 'limit-exceeded');
  parsePurpose(continuation({ 7: Array.from({ length: 64 }, () => 'p') }));
  refuses(() => parsePurpose(continuation({ 7: Array.from({ length: 65 }, () => 'p') })), 'limit-exceeded');
  parsePurpose(continuation({ 7: ['x'.repeat(4096)] }));
  refuses(() => parsePurpose(continuation({ 7: ['x'.repeat(4097)] })), 'limit-exceeded');
  parsePurpose(continuation({ 8: 'x'.repeat(500) }));
  refuses(() => parsePurpose(continuation({ 8: 'x'.repeat(501) })), 'limit-exceeded');
  parsePurpose(continuation({ 9: 'x'.repeat(2000), 10: 'y'.repeat(2000) }));
  refuses(() => parsePurpose(continuation({ 9: 'x'.repeat(2001) })), 'limit-exceeded');
  refuses(() => parsePurpose(continuation({ 10: 'y'.repeat(2001) })), 'limit-exceeded');
});

test('parseOrientation: explicit empty is valid, wrong type is shape, 4 KiB cap', () => {
  assert.equal(parseOrientation(''), '');
  parseOrientation('x'.repeat(4096));
  refuses(() => parseOrientation('x'.repeat(4097)), 'limit-exceeded');
  refuses(() => parseOrientation(5), 'invalid-capture');
  refuses(() => parseOrientation(null), 'invalid-capture');
});

test('parseProjection: role matrix, projection id relation, phase codes and byte ceilings', () => {
  parseProjection(projection(), 'initial');
  parseProjection(projection({ 2: 'world-reference', 3: 'source', 4: 'world' }), 'initial');
  parseProjection(projection({ 2: 'source-passage' , 1: [UUID_A, SCOPE, [VIEW, UUID_A, UUID_B], 'passage-text.v1', 0, 5, SHA, []] }), 'initial');
  // Unsupported role combination or wrong projection id: shape, with the phase's own code.
  for (const bad of [
    projection({ 3: 'noncanonical' }),
    projection({ 2: 'world-reference', 3: 'source', 4: null }),
    projection({ 2: 'source-passage' }),
    projection({ 2: 'bogus' }),
    projection({ 5: 'later' }),
  ]) {
    refuses(() => parseProjection(bad, 'initial'), 'invalid-capture');
    refuses(() => parseProjection(bad, 'late'), 'evidence-mismatch');
  }
  refuses(() => parseProjection((projection() as Plain[]).slice(0, 6), 'initial'), 'invalid-capture');
  const record = (overrides: { [index: number]: Plain }): Plain => {
    const fields: Plain[] = [UUID_A, SCOPE, [VIEW, UUID_A, UUID_B], 'markdown.v1', 0, 5, SHA, []];
    for (const [index, value] of Object.entries(overrides)) fields[Number(index)] = value;
    return fields;
  };
  parseProjection(projection({ 1: record({ 5: 4096 }) }), 'initial');
  refuses(() => parseProjection(projection({ 1: record({ 5: 4097 }) }), 'initial'), 'invalid-capture');
  refuses(() => parseProjection(projection({ 1: record({ 5: 0 }) }), 'initial'), 'invalid-capture');
  refuses(() => parseProjection(projection({ 1: record({ 4: -1 }) }), 'initial'), 'invalid-capture');
  refuses(() => parseProjection(projection({ 1: record({ 4: Number.MAX_SAFE_INTEGER, 5: 2 }) }), 'initial'), 'invalid-capture');

  parseProjection(projection({ 6: 'x'.repeat(2048) }), 'initial');
  refuses(() => parseProjection(projection({ 6: 'x'.repeat(2049) }), 'initial'), 'limit-exceeded');
  parseProjection(projection({ 6: 'x'.repeat(2049) }), 'late');
  parseProjection(projection({ 6: 'x'.repeat(4096) }), 'late');
  refuses(() => parseProjection(projection({ 6: 'x'.repeat(16 * 1024 + 1) }), 'late'), 'limit-exceeded');
});

test('parseDescriptor: syntax is capability-mismatch, guidance 1..1024 bytes', () => {
  assert.equal(parseDescriptor(descriptor())[0], 'library.read');
  parseDescriptor(descriptor({ 0: 'unknown.thing' })); // unknown well-formed ID is not a failure
  parseDescriptor(descriptor({ 5: 'x'.repeat(1024) }));
  refuses(() => parseDescriptor(descriptor({ 5: 'x'.repeat(1025) })), 'limit-exceeded');
  refuses(() => parseDescriptor(descriptor({ 5: '' })), 'capability-mismatch');
  refuses(() => parseDescriptor(descriptor({ 5: 7 })), 'capability-mismatch');
  refuses(() => parseDescriptor(descriptor({ 0: 'Library.Read' })), 'capability-mismatch');
  refuses(() => parseDescriptor(descriptor({ 3: 'Bad-Name' })), 'capability-mismatch');
  refuses(() => parseDescriptor(descriptor({ 1: 0 })), 'capability-mismatch');
  refuses(() => parseDescriptor((descriptor() as Plain[]).slice(0, 5)), 'capability-mismatch');
});

test('parseCommitment: exact keys, SHA syntax and 256 KiB canonical cap are all delivery-mismatch', () => {
  assert.deepEqual(parseCommitment({ canonical: '[]', digest: SHA }), { canonical: '[]', digest: SHA });
  parseCommitment({ canonical: 'x'.repeat(256 * 1024), digest: SHA });
  refuses(() => parseCommitment({ canonical: 'x'.repeat(256 * 1024 + 1), digest: SHA }), 'delivery-mismatch');
  refuses(() => parseCommitment({ canonical: '[]', digest: 'zz' }), 'delivery-mismatch');
  refuses(() => parseCommitment({ canonical: '[]' }), 'delivery-mismatch');
  refuses(() => parseCommitment({ canonical: '[]', digest: SHA, extra: 1 }), 'delivery-mismatch');
  refuses(() => parseCommitment('[]'), 'delivery-mismatch');
});

test('parseCandidate: strict shape, caps and duplicate guards', () => {
  assert.equal(parseCandidate(candidate()).scene.choices.length, 1);
  refuses(() => parseCandidate(candidate({}, { extra: 1 })), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({ extra: 1 })), 'malformed-proposal');
  const noEvidence = candidate() as { [key: string]: Plain };
  delete noEvidence['evidence'];
  refuses(() => parseCandidate(noEvidence), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({ choices: [{ localKey: 'go', label: 'Go', intent: 'Leave', description: null }] })), 'malformed-proposal');
  const described = parseCandidate(candidate({ choices: [{ localKey: 'go', label: 'Go', intent: 'Leave', description: '' }] }));
  assert.equal(described.scene.choices[0]?.description, '');
  refuses(() => parseCandidate(candidate({ title: ' ' })), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({ paragraphs: [] })), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({ paragraphs: ['ok', ' '] })), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({ choices: [] })), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({ choices: [choice('Bad Key', 'a', 'b')] })), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({ choices: [choice('k'.repeat(33), 'a', 'b')] })), 'malformed-proposal');

  // Upper bounds: at the limit passes, one over is limit-exceeded.
  parseCandidate(candidate({ title: 'x'.repeat(160) }));
  refuses(() => parseCandidate(candidate({ title: 'x'.repeat(161) })), 'limit-exceeded');
  parseCandidate(candidate({ paragraphs: Array.from({ length: 12 }, () => 'p') }));
  refuses(() => parseCandidate(candidate({ paragraphs: Array.from({ length: 13 }, () => 'p') })), 'limit-exceeded');
  parseCandidate(candidate({ paragraphs: ['x'.repeat(2048)] }));
  refuses(() => parseCandidate(candidate({ paragraphs: ['x'.repeat(2049)] })), 'limit-exceeded');
  refuses(() => parseCandidate(candidate({ paragraphs: Array.from({ length: 7 }, () => 'x'.repeat(2048)) })), 'limit-exceeded');
  parseCandidate(candidate({ prompt: 'x'.repeat(500) }));
  refuses(() => parseCandidate(candidate({ prompt: 'x'.repeat(501) })), 'limit-exceeded');
  const six = Array.from({ length: 6 }, (_, n) => choice(`k${n}`, `label ${n}`, `intent ${n}`));
  parseCandidate(candidate({ choices: six }));
  refuses(() => parseCandidate(candidate({ choices: [...six, choice('k6', 'label 6', 'intent 6')] })), 'limit-exceeded');
  parseCandidate(candidate({ choices: [choice('go', 'x'.repeat(120), 'i'.repeat(500))] }));
  refuses(() => parseCandidate(candidate({ choices: [choice('go', 'x'.repeat(121), 'i')] })), 'limit-exceeded');
  refuses(() => parseCandidate(candidate({ choices: [choice('go', 'l', 'i'.repeat(501))] })), 'limit-exceeded');
});

test('parseCandidate: duplicate keys, normalized labels/intents and aliases are malformed', () => {
  refuses(() => parseCandidate(candidate({ choices: [choice('go', 'A', 'x'), choice('go', 'B', 'y')] })), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({ choices: [choice('a', 'Go  Now', 'x'), choice('b', ' go now ', 'y')] })), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({ choices: [choice('a', 'one', 'Same  Intent'), choice('b', 'two', 'same intent')] })), 'malformed-proposal');

  const relation = 'supports';
  parseCandidate(candidate({}, { evidence: Array.from({ length: 8 }, (_, n) => ({ alias: `s${n + 1}`, relation })) }));
  refuses(() => parseCandidate(candidate({}, { evidence: Array.from({ length: 9 }, (_, n) => ({ alias: `s${n + 1}`, relation })) })), 'limit-exceeded');
  refuses(() => parseCandidate(candidate({}, { evidence: [{ alias: 's33', relation }] })), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({}, { evidence: [{ alias: 's0', relation }] })), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({}, { evidence: [{ alias: 's1', relation: 'proves' }] })), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({}, { evidence: [{ alias: 's1', relation }, { alias: 's1', relation: 'inspiration' }] })), 'malformed-proposal');
  parseCandidate(candidate({}, { selectedCandidates: ['a1', 'a2', 'a3', 'a4'] }));
  refuses(() => parseCandidate(candidate({}, { selectedCandidates: ['a1', 'a2', 'a3', 'a4', 'a5'] })), 'limit-exceeded');
  refuses(() => parseCandidate(candidate({}, { selectedCandidates: ['a1', 'a1'] })), 'malformed-proposal');
  refuses(() => parseCandidate(candidate({}, { selectedCandidates: ['s1'] })), 'malformed-proposal');
});

test('parsePolicy: custom or mounted worlds, exact tuple shape, no mixing, sorted unique identical ceilings', () => {
  const custom: Plain = [['custom-world', DOC, matrix()]];
  const mount = (n: number, ceiling: Plain = matrix()): Plain => ['mounted-world', uid(n), UUID_B, ROOT, ceiling];
  const policy = (worlds: Plain, start: Plain = null): Plain => ['storyteller.invention.v1', DOC, worlds, start, matrix(), matrix()];

  parsePolicy(policy(custom));
  parsePolicy(policy([mount(1)]));
  parsePolicy(policy([mount(1), mount(2), mount(3), mount(4)]));
  parsePolicy(policy(custom, [DOC, matrix()]));
  refuses(() => parsePolicy(policy([mount(1), mount(2), mount(3), mount(4), mount(5)])), 'invalid-capture');
  refuses(() => parsePolicy(policy([])), 'invalid-capture');
  refuses(() => parsePolicy(policy([['custom-world', DOC, matrix()], ['custom-world', DOC, matrix()]])), 'invalid-capture');
  refuses(() => parsePolicy(policy([['custom-world', DOC, matrix()], mount(1)])), 'invalid-capture');
  refuses(() => parsePolicy(policy([mount(2), mount(1)])), 'invalid-capture');
  refuses(() => parsePolicy(policy([mount(1), mount(1)])), 'invalid-capture');
  const broad: Plain = ['broad-invention', 'reference-only', 'reference-only', 'reference-only', 'reference-only'];
  refuses(() => parsePolicy(policy([mount(1), mount(2, broad)])), 'invalid-capture');
  refuses(() => parsePolicy(['storyteller.invention.v1', DOC, custom, null, matrix()]), 'invalid-capture');
  refuses(() => parsePolicy(['storyteller.invention.v2', DOC, custom, null, matrix(), matrix()]), 'invalid-capture');
  refuses(() => parsePolicy(policy(custom, [DOC])), 'invalid-capture');
  refuses(() => parsePolicy(['storyteller.invention.v1', DOC, custom, null, ['reference-only'], matrix()]), 'invalid-capture');
  refuses(() => parsePolicy(['storyteller.invention.v1', DOC, custom, null, [...(matrix() as Plain[]).slice(0, 4), 'any'], matrix()]), 'invalid-capture');
});

test('parseObservationBase, parseLateSources, parseStage and parseArtifactAliases map to their phase codes', () => {
  const base: Plain = { scope: SCOPE, view: VIEW, grants: [grant(uid(1))], stageId: UUID_A };
  assert.equal(parseObservationBase(base).grants.length, 1);
  refuses(() => parseObservationBase({ scope: SCOPE, view: VIEW, grants: [], stageId: UUID_A, extra: 1 }), 'delivery-mismatch');
  refuses(() => parseObservationBase({ scope: SCOPE, view: VIEW, grants: [1, 2, 3, 4, 5], stageId: UUID_A }), 'limit-exceeded');
  refuses(() => parseObservationBase({ scope: SCOPE, view: VIEW, grants: [], stageId: 'nope' }), 'delivery-mismatch');

  const row = (alias: string, overrides: { [index: number]: Plain } = {}): Plain => [alias, projection(overrides), descriptorRef];
  assert.equal(parseLateSources([row('s1')]).length, 1);
  parseLateSources(Array.from({ length: 32 }, (_, n) => row(`s${n + 1}`)));
  refuses(() => parseLateSources(Array.from({ length: 33 }, () => row('s1'))), 'limit-exceeded');
  refuses(() => parseLateSources([row('x1')]), 'evidence-mismatch');
  refuses(() => parseLateSources([['s1', projection(), ['library.read', 1, SHA, 'library_read']]]), 'evidence-mismatch');
  refuses(() => parseLateSources([row('s1', { 3: 'noncanonical' })]), 'evidence-mismatch');
  refuses(() => parseLateSources([row('s1', { 6: 'x'.repeat(16 * 1024 + 1) })]), 'limit-exceeded');
  refuses(() => parseLateSources('s1'), 'evidence-mismatch');

  const stage = (overrides: { [key: string]: Plain } = {}): Plain => ({
    stageId: UUID_A,
    fence: 0,
    state: 'open',
    pending: false,
    activeArtifacts: [],
    ...overrides,
  });
  assert.equal(parseStage(stage()).state, 'open');
  assert.equal(parseStage(stage({ state: 'sealed', pending: true })).pending, true); // semantics are selection's
  refuses(() => parseStage(stage({ state: 'closed' })), 'selection-mismatch');
  refuses(() => parseStage(stage({ fence: -1 })), 'selection-mismatch');
  refuses(() => parseStage(stage({ extra: 1 })), 'selection-mismatch');
  const active: Plain = [[UUID_A, UUID_B, UUID_C], 'scratch', 'none', null, null, DOC, null, null, []];
  parseStage(stage({ activeArtifacts: Array.from({ length: 16 }, () => active) }));
  refuses(() => parseStage(stage({ activeArtifacts: Array.from({ length: 17 }, () => active) })), 'limit-exceeded');
  refuses(() => parseStage(stage({ activeArtifacts: [[[UUID_A, UUID_B, UUID_C], 'draft', 'none', null, null, DOC, null, null, []]] })), 'selection-mismatch');

  const alias = (name: string): Plain => [name, [UUID_A, UUID_B, UUID_C], descriptorRef];
  assert.equal(parseArtifactAliases([alias('a1')]).length, 1);
  parseArtifactAliases(Array.from({ length: 32 }, (_, n) => alias(`a${n + 1}`)));
  refuses(() => parseArtifactAliases(Array.from({ length: 33 }, () => alias('a1'))), 'limit-exceeded');
  refuses(() => parseArtifactAliases([alias('a33')]), 'selection-mismatch');
  refuses(() => parseArtifactAliases([['a1', [UUID_A, UUID_B], descriptorRef]]), 'selection-mismatch');
});
