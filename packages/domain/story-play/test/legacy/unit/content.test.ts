import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CHAIN_POLICY,
  CodecBusyError,
  CorruptContentError,
  decodeChain,
  digestOf,
} from '@offscreen/text-versioning';
import {
  ContentErasedError,
  contentFailureClass,
} from '../../../src/legacy/content/errors.js';
import { prepareContent } from '../../../src/legacy/content/write.js';
import {
  classRuleAllows,
  deltaKept,
  deltaPermitted,
  erasureKeepsBound,
  erasureMayReencode,
  type StoredBase,
} from '../../../src/legacy/content/policy.js';

const base = (over: Partial<StoredBase> = {}): StoredBase => ({
  digest: 'a'.repeat(64),
  live: true,
  class: 'authoritative',
  depth: 0,
  chainBytes: 0,
  liveDependents: 0,
  ...over,
});

test('prepareContent digests the exact text and verifies by decoding', async () => {
  const text = 'line one\nline two\n'.repeat(200);
  const p = await prepareContent({ text });
  assert.equal(p.digest, digestOf(text));
  assert.equal(p.byteLength, Buffer.byteLength(text));
  assert.equal(p.base, undefined);
  assert.ok(p.full);
  assert.equal(await decodeChain([p.full], p.digest), text);
});

test('prepareContent prepares a delta against the captured base that decodes to the digest', async () => {
  const before = 'paragraph\n'.repeat(500);
  const after = `${before}one more line\n`;
  const p = await prepareContent({
    text: after,
    base: { digest: digestOf(before), text: before },
  });
  assert.ok(p.base);
  assert.equal(p.base.digest, digestOf(before));
  assert.equal(p.base.delta.encoding, 'zstd-delta');
  assert.ok(p.base.delta.payload.length < p.byteLength);
});

test('prepareContent over the same digest as its base is a plain full frame', async () => {
  const p = await prepareContent({
    text: 'same',
    base: { digest: digestOf('same'), text: 'same' },
  });
  assert.equal(p.base, undefined);
  assert.ok(p.full);
});

test('prepareContent refuses a lone surrogate', async () => {
  await assert.rejects(prepareContent({ text: '\ud800' }), RangeError);
});

test('chain policy under stored values: live base under every cap permits a delta', () => {
  assert.equal(deltaPermitted(base(), 'authoritative', 1000), true);
});

test('chain policy refuses an erased base, the K=16 dependent cap, depth and reconstruction caps', () => {
  assert.equal(deltaPermitted(base({ live: false }), 'optional', 1000), false);
  assert.equal(
    deltaPermitted(
      base({ liveDependents: CHAIN_POLICY.maxDependents - 1 }),
      'optional',
      1000,
    ),
    true,
  );
  assert.equal(
    deltaPermitted(
      base({ liveDependents: CHAIN_POLICY.maxDependents }),
      'optional',
      1000,
    ),
    false,
  );
  assert.equal(
    deltaPermitted(base({ depth: CHAIN_POLICY.maxDepth }), 'optional', 1000),
    false,
  );
  assert.equal(
    deltaPermitted(
      base({ depth: CHAIN_POLICY.maxDepth - 1 }),
      'optional',
      1000,
    ),
    true,
  );
  assert.equal(
    deltaPermitted(base({ depth: 15 }), 'optional', 8 * 1024 * 1024),
    false,
  );
  assert.equal(
    deltaPermitted(base({ depth: 14 }), 'optional', 8 * 1024 * 1024),
    true,
  );
  assert.equal(deltaPermitted(undefined, 'optional', 1000), false);
});

test('class rule: authoritative deltas only on authoritative bases, optional on either', () => {
  assert.equal(classRuleAllows('authoritative', 'optional'), false);
  assert.equal(classRuleAllows('authoritative', 'authoritative'), true);
  assert.equal(classRuleAllows('optional', 'optional'), true);
  assert.equal(classRuleAllows('optional', 'authoritative'), true);
  assert.equal(
    deltaPermitted(base({ class: 'optional' }), 'authoritative', 1000),
    false,
  );
});

test('a delta is kept under the chain-bytes cap and when small or smaller than the full frame', () => {
  assert.equal(deltaKept(base(), 1000, 100, undefined), true);
  assert.equal(
    deltaKept(base({ chainBytes: 1950 }), 1000, 100, undefined),
    false,
  );
  assert.equal(deltaKept(base(), 1000, 600, 700), true);
  assert.equal(deltaKept(base(), 1000, 600, 500), false);
});

test('erasure re-encode choice: full frame when the parent is erased, absent, capped or class-forbidden', () => {
  const dep = {
    class: 'authoritative' as const,
    depth: 3,
    chainBytes: 500,
    textBytes: 1000,
  };
  assert.equal(erasureMayReencode(base(), dep, 0), true);
  assert.equal(erasureMayReencode(undefined, dep, 0), false);
  assert.equal(erasureMayReencode(base({ live: false }), dep, 0), false);
  assert.equal(
    erasureMayReencode(base(), dep, CHAIN_POLICY.maxDependents),
    false,
  );
  assert.equal(erasureMayReencode(base({ class: 'optional' }), dep, 0), false);
  assert.equal(
    erasureMayReencode(
      base({ class: 'optional' }),
      { ...dep, class: 'optional' },
      0,
    ),
    true,
  );
});

test('erasure re-encode keeps the stored chain-bytes and depth bounds of descendants', () => {
  assert.equal(
    erasureKeepsBound(base({ chainBytes: 100 }), 50, 150, 1, 3),
    true,
  );
  assert.equal(
    erasureKeepsBound(base({ chainBytes: 100 }), 51, 150, 1, 3),
    false,
  );
  assert.equal(erasureKeepsBound(base(), 10, 500, 4, 3), false);
});

test('content failures map to recoverable classes', () => {
  assert.equal(
    contentFailureClass(new ContentErasedError('d')),
    'content-erased',
  );
  assert.equal(contentFailureClass(new CorruptContentError('x')), 'corrupt');
  assert.equal(contentFailureClass(new CodecBusyError()), 'busy');
  assert.equal(contentFailureClass(new Error('x')), undefined);
});
