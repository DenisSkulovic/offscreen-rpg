import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';

import { getNarrativeRelease, instructionRows, resolveRelease } from '../src/narrative-v1/content.js';
import { NarrativeFault } from '../src/narrative-v1/contracts.js';
import type { NarrativeRelease, Purpose, RefusalCode } from '../src/narrative-v1/contracts.js';

// Independent expected values, copied literally from CONSTRUCTION §2 (not derived from the implementation).
const MANIFEST_SHA = '28f67886c7284d82b1ca0a8bb839a5b94fb5ee8724982aecda566cc4bb69cf22';
const EXPECTED_ASSETS = [
  ['constitution.v1', 'de255a88613c5602a0dfb5a75f85782362fa6221ddcf3ede2f42640b8e2a9ed2'],
  ['opening.v1', 'a4f758854c6e1368b40d92b0beeeb58cf792a9df73b40ebd46bbba4cd8cf4c77'],
  ['continuation.v1', 'a4275e586a9410128b884e24b82eb42ca3a2ab2f7969e5cd4d3fb7aac5231318'],
  ['continuity.v1', '00dcd3dad896015a2ec30c28e83b9f913a1e257c764f004b9b1d911f92ec452e'],
  ['offers.v1', 'bd8a6a62eaa7494faa8955fa96fc96469a64b03ff96f3740d0ebf945f47243e7'],
  ['sparse-knowledge.v1', '60b69910ee2d53d87136d305b0634863435e35f956d6caa7ab950ea2b6656b89'],
] as const;
const FAMILY = 'offscreen.storyteller';
const UUID = '11111111-1111-4111-8111-111111111111';
const SHA_A = 'a'.repeat(64);

function rawSha(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

function goodPin(): [string, number, string] {
  return [FAMILY, 1, MANIFEST_SHA];
}

function refusal(code: RefusalCode): { status: 'refused'; code: RefusalCode } {
  return { status: 'refused', code };
}

function resolved(ref: unknown): NarrativeRelease {
  const result = getNarrativeRelease(ref);
  assert.deepEqual(Object.keys(result).sort(), ['status', 'value']);
  assert.equal(result.status, 'resolved');
  if (result.status !== 'resolved') throw new Error('unreachable');
  return result.value;
}

function assertGoodStillResolves(): void {
  const release = resolved(goodPin());
  assert.deepEqual(release.pin, [FAMILY, 1, MANIFEST_SHA]);
}

const OPENING_PROMPT: Purpose = ['opening-prompt', 'a premise'];
const OPENING_PREPARED: Purpose = ['opening-prepared', [UUID, UUID, SHA_A, 1], 'a premise'];
const CONTINUATION: Purpose = ['continuation', 1, UUID, UUID, UUID, [UUID, UUID, SHA_A, 1], 'passage', 'label', 'intent'] as unknown as Purpose;

test('known release resolves exactly: six IDs, revisions, order and independent raw SHA-256 vectors', () => {
  const release = resolved(goodPin());
  assert.deepEqual(Object.keys(release).sort(), ['assets', 'pin']);
  assert.deepEqual(release.pin, [FAMILY, 1, MANIFEST_SHA]);
  assert.equal(release.assets.length, 6);
  release.assets.forEach((asset, index) => {
    const expected = EXPECTED_ASSETS[index];
    assert.ok(expected !== undefined);
    assert.equal(asset.length, 4);
    assert.equal(asset[0], expected[0]);
    assert.equal(asset[1], 1);
    assert.equal(asset[2], expected[1]);
    assert.equal(rawSha(asset[3]), expected[1], `raw SHA of ${expected[0]}`);
    assert.ok(!asset[3].includes('\r'), 'no CR');
    assert.ok(!asset[3].includes('\n'), 'single paragraph, no LF');
    assert.notEqual(asset[3].charCodeAt(0), 0xfeff, 'no BOM');
    assert.equal(asset[3], asset[3].trim(), 'no appended newline or padding');
  });
  assert.ok(release.assets[0]?.[3].startsWith('You are the writer of a continuing fictional life.'));
  assert.ok(release.assets[1]?.[3].startsWith('Establish a concrete initial situation'));
  assert.ok(release.assets[2]?.[3].startsWith('Continue from that publication boundary.'));
});

test('manifest digest is the SHA of the compact manifest tuple built from the independent vectors', () => {
  const manifest = JSON.stringify([
    'storyteller.release.v1',
    FAMILY,
    1,
    EXPECTED_ASSETS.map(([id, sha]) => [id, 1, sha]),
  ]);
  assert.equal(rawSha(manifest), MANIFEST_SHA);
});

test('internal resolveRelease agrees with the public wrapper and refuses unknown pins with a fault', () => {
  assert.deepEqual(resolveRelease(goodPin()), resolved(goodPin()));
  assert.throws(
    () => resolveRelease([FAMILY, 2, MANIFEST_SHA]),
    (error: unknown) => error instanceof NarrativeFault && error.code === 'unknown-release',
  );
});

test('instructionRows orders constitution, purpose asset, then the three skills', () => {
  const release = resolved(goodPin());
  const text = (id: string): string => {
    const asset = release.assets.find((candidate) => candidate[0] === id);
    assert.ok(asset !== undefined);
    return asset[3];
  };
  const expectFor = (purposeId: string): unknown[] =>
    ['constitution.v1', purposeId, 'continuity.v1', 'offers.v1', 'sparse-knowledge.v1'].map((id) => [id, text(id)]);

  assert.deepEqual(instructionRows(release, OPENING_PROMPT), expectFor('opening.v1'));
  assert.deepEqual(instructionRows(release, OPENING_PREPARED), expectFor('opening.v1'));
  assert.deepEqual(instructionRows(release, CONTINUATION), expectFor('continuation.v1'));
});

test('each call returns a detached release; mutating a copy does not affect later calls', () => {
  const first = resolved(goodPin());
  const second = resolved(goodPin());
  assert.notEqual(first, second);
  assert.notEqual(first.assets, second.assets);
  assert.notEqual(first.pin, second.pin);
  assert.notEqual(first.assets[0], second.assets[0]);

  const mutable = first as unknown as { pin: unknown[]; assets: unknown[][] };
  mutable.pin[2] = 'f'.repeat(64);
  mutable.pin.length = 0;
  (mutable.assets[0] as unknown[])[3] = 'tampered';
  (mutable.assets[1] as unknown[])[0] = 'tampered.v1';
  mutable.assets.length = 0;

  const third = resolved(goodPin());
  assert.deepEqual(third, second);
  assert.equal(rawSha(third.assets[0]?.[3] ?? ''), EXPECTED_ASSETS[0][1]);

  const rows = instructionRows(third, OPENING_PROMPT) as unknown as unknown[][];
  rows[0]![1] = 'tampered';
  rows.length = 0;
  assert.deepEqual(resolved(goodPin()), second);
});

test('well-formed nonmatching family, revision or digest is unknown-release, distinct from malformed input', () => {
  const unknown: unknown[] = [
    ['other.family', 1, MANIFEST_SHA],
    [FAMILY, 2, MANIFEST_SHA],
    [FAMILY, 1, SHA_A],
    [FAMILY, 1, MANIFEST_SHA.replace(/.$/, MANIFEST_SHA.endsWith('2') ? '3' : '2')],
    ['x'.repeat(96), 1, MANIFEST_SHA],
    [FAMILY, Number.MAX_SAFE_INTEGER, MANIFEST_SHA],
  ];
  for (const pin of unknown) {
    assert.deepEqual(getNarrativeRelease(pin), refusal('unknown-release'));
  }
  // Same malformed-versus-unknown discrimination: a syntactically bad digest is not "unknown".
  assert.deepEqual(getNarrativeRelease([FAMILY, 1, SHA_A.toUpperCase()]), refusal('invalid-capture'));
  assertGoodStillResolves();
});

test('malformed or oversize pins are invalid-capture with an exact sanitized refusal shape', () => {
  const malformed: unknown[] = [
    undefined,
    null,
    'not a pin',
    42,
    {},
    { family: FAMILY, release: 1, manifestSha: MANIFEST_SHA },
    [],
    [FAMILY, 1],
    [FAMILY, 1, MANIFEST_SHA, 'extra'],
    ['x'.repeat(97), 1, MANIFEST_SHA], // overlong family
    ['', 1, MANIFEST_SHA], // blank family
    [FAMILY, 1, 'abc'], // short digest
    [FAMILY, 1, SHA_A.toUpperCase()], // wrong digest syntax
    [FAMILY, 1, `${SHA_A.slice(0, 63)}g`],
    [FAMILY, '1', MANIFEST_SHA], // wrong scalar type
    [FAMILY, 1.5, MANIFEST_SHA],
    [FAMILY, 0, MANIFEST_SHA],
    [FAMILY, -1, MANIFEST_SHA],
    [FAMILY, -0, MANIFEST_SHA],
    [FAMILY, Number.NaN, MANIFEST_SHA],
    [FAMILY, 1, null],
    [7, 1, MANIFEST_SHA],
    [`${FAMILY}\ud800`, 1, MANIFEST_SHA], // lone surrogate
    [FAMILY, 1, MANIFEST_SHA, ...Array(5).fill(0)],
    [FAMILY, 1, MANIFEST_SHA, ['nested']],
  ];
  for (const pin of malformed) {
    assert.deepEqual(getNarrativeRelease(pin), refusal('invalid-capture'));
  }
  const result = getNarrativeRelease(['x'.repeat(97), 1, MANIFEST_SHA]);
  assert.deepEqual(Object.keys(result), ['status', 'code']);
  assert.equal(JSON.stringify(result), '{"status":"refused","code":"invalid-capture"}');
  assertGoodStillResolves();
});

test('oversized raw pin (>512 B) is invalid-capture, not unknown-release', () => {
  assert.deepEqual(getNarrativeRelease(['x'.repeat(600), 1, MANIFEST_SHA]), refusal('invalid-capture'));
  assert.deepEqual(getNarrativeRelease([FAMILY, 1, 'a'.repeat(600)]), refusal('invalid-capture'));
  assert.deepEqual(getNarrativeRelease([FAMILY, 1, MANIFEST_SHA, 'y'.repeat(1024)]), refusal('invalid-capture'));
  assert.deepEqual(getNarrativeRelease('z'.repeat(100_000)), refusal('invalid-capture'));
  assertGoodStillResolves();
});

test('hostile pins are refused invalid-capture with zero invocation counters', () => {
  const counters = { getter: 0, toJSON: 0, valueOf: 0, toString: 0, trap: 0, iterator: 0 };

  // Accessor index.
  const accessorIndex: unknown[] = [FAMILY, 1, MANIFEST_SHA];
  Object.defineProperty(accessorIndex, 1, {
    enumerable: true,
    configurable: true,
    get() {
      counters.getter += 1;
      return 1;
    },
  });
  assert.deepEqual(getNarrativeRelease(accessorIndex), refusal('invalid-capture'));

  // Accessor on a record container (not a tuple either way).
  const accessorRecord = {};
  Object.defineProperty(accessorRecord, 'family', {
    enumerable: true,
    get() {
      counters.getter += 1;
      return FAMILY;
    },
  });
  assert.deepEqual(getNarrativeRelease(accessorRecord), refusal('invalid-capture'));

  // Revoked Proxy and a live Proxy with counting traps.
  const revocable = Proxy.revocable(goodPin(), {});
  revocable.revoke();
  assert.deepEqual(getNarrativeRelease(revocable.proxy), refusal('invalid-capture'));

  const trapped = new Proxy(goodPin(), {
    get() {
      counters.trap += 1;
      return undefined;
    },
    getOwnPropertyDescriptor() {
      counters.trap += 1;
      return undefined;
    },
    ownKeys() {
      counters.trap += 1;
      return [];
    },
    getPrototypeOf() {
      counters.trap += 1;
      return Array.prototype;
    },
    has() {
      counters.trap += 1;
      return false;
    },
  });
  assert.deepEqual(getNarrativeRelease(trapped), refusal('invalid-capture'));

  // Custom array prototype, including one with a counting iterator.
  const customProto = goodPin();
  Object.setPrototypeOf(customProto, {
    [Symbol.iterator]() {
      counters.iterator += 1;
      return [][Symbol.iterator]();
    },
  });
  assert.deepEqual(getNarrativeRelease(customProto), refusal('invalid-capture'));
  const nullProto = goodPin();
  Object.setPrototypeOf(nullProto, null);
  assert.deepEqual(getNarrativeRelease(nullProto), refusal('invalid-capture'));

  // Extra own array field, including an own toJSON.
  const extraField = goodPin() as unknown as Record<string, unknown>;
  extraField['extra'] = 'x';
  assert.deepEqual(getNarrativeRelease(extraField), refusal('invalid-capture'));
  const ownToJSON = goodPin() as unknown as Record<string, unknown>;
  ownToJSON['toJSON'] = () => {
    counters.toJSON += 1;
    return goodPin();
  };
  assert.deepEqual(getNarrativeRelease(ownToJSON), refusal('invalid-capture'));

  // toJSON / valueOf / toString on an element or on a non-array root.
  const coercing = {
    toJSON() {
      counters.toJSON += 1;
      return goodPin();
    },
    valueOf() {
      counters.valueOf += 1;
      return 1;
    },
    toString() {
      counters.toString += 1;
      return FAMILY;
    },
  };
  assert.deepEqual(getNarrativeRelease(coercing), refusal('invalid-capture'));
  assert.deepEqual(getNarrativeRelease([coercing, 1, MANIFEST_SHA]), refusal('invalid-capture'));
  assert.deepEqual(getNarrativeRelease([FAMILY, coercing, MANIFEST_SHA]), refusal('invalid-capture'));
  assert.deepEqual(getNarrativeRelease([FAMILY, 1, coercing]), refusal('invalid-capture'));

  // Sparse array, symbol key, cycle, function, bigint, undefined element.
  assert.deepEqual(getNarrativeRelease([FAMILY, , MANIFEST_SHA]), refusal('invalid-capture')); // eslint-disable-line no-sparse-arrays
  const symbolKeyed = goodPin() as unknown as Record<symbol, unknown>;
  symbolKeyed[Symbol('s')] = 1;
  assert.deepEqual(getNarrativeRelease(symbolKeyed), refusal('invalid-capture'));
  const cyclic: unknown[] = [FAMILY, 1, MANIFEST_SHA];
  cyclic.push(cyclic);
  assert.deepEqual(getNarrativeRelease(cyclic), refusal('invalid-capture'));
  assert.deepEqual(getNarrativeRelease(() => goodPin()), refusal('invalid-capture'));
  assert.deepEqual(getNarrativeRelease([FAMILY, 1n, MANIFEST_SHA]), refusal('invalid-capture'));
  assert.deepEqual(getNarrativeRelease([FAMILY, 1, undefined]), refusal('invalid-capture'));

  assert.deepEqual(counters, { getter: 0, toJSON: 0, valueOf: 0, toString: 0, trap: 0, iterator: 0 });
  assertGoodStillResolves();
});

test('public wrapper never throws and never returns raw errors, stacks or extra fields', () => {
  const inputs: unknown[] = [undefined, null, [FAMILY, 1], ['other', 1, SHA_A], goodPin()];
  for (const input of inputs) {
    const result = getNarrativeRelease(input);
    if (result.status === 'refused') {
      assert.deepEqual(Object.keys(result), ['status', 'code']);
      assert.equal(typeof result.code, 'string');
    } else {
      assert.deepEqual(Object.keys(result), ['status', 'value']);
    }
  }
});
