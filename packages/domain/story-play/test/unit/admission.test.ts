import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@offscreen/document-collections';
import { admitInTransaction } from '../../src/admission/admit.js';
import { admissionShape } from '../../src/admission/command.js';
import { createFence } from '../../src/attempts/fence.js';

// No database: every case below returns or throws before the first statement.
const noTx = undefined as unknown as Tx;

const issues = (r: ReturnType<typeof admissionShape>) => (r.ok ? [] : r.issues);

test('initialization is base 0 with an opening policy', () => {
  const r = admissionShape({
    purpose: 'initialization',
    baseSequence: 0,
    openingPolicy: 'hold',
  });
  assert.deepEqual(r.ok && r.shape, {
    purpose: 'initialization',
    baseSequence: 0,
    baseKind: null,
    openingPolicy: 'hold',
    openingBlock: null,
    chosenOptionOrdinal: null,
  });
  assert.equal(
    admissionShape({ purpose: 'initialization', baseSequence: 0 }).ok,
    false,
  );
  assert.equal(
    admissionShape({
      purpose: 'initialization',
      baseSequence: 0,
      openingPolicy: 'hold',
      openingBlock: 'consent_expired',
    }).ok,
    true,
  );
});

test('prepared-opening is base 0 and carries no policy, block or choice', () => {
  assert.equal(
    admissionShape({ purpose: 'prepared-opening', baseSequence: 0 }).ok,
    true,
  );
  for (const extra of [
    { openingPolicy: 'continue' },
    { openingBlock: 'funding_unavailable' },
    { chosenOptionOrdinal: 0 },
    { baseKind: 'foundation' },
  ])
    assert.equal(
      admissionShape({
        purpose: 'prepared-opening',
        baseSequence: 0,
        ...extra,
      }).ok,
      false,
    );
});

test('opening and continuation need a base and the matching base kind', () => {
  assert.equal(
    admissionShape({
      purpose: 'opening',
      baseSequence: 1,
      baseKind: 'foundation',
    }).ok,
    true,
  );
  assert.deepEqual(
    issues(admissionShape({ purpose: 'opening', baseSequence: 0 })),
    [
      'baseSequence: 0 exactly for initialization and prepared-opening',
      'baseKind: must be foundation for opening',
    ],
  );
  assert.equal(
    admissionShape({
      purpose: 'continuation',
      baseSequence: 2,
      baseKind: 'passage',
      chosenOptionOrdinal: 0,
    }).ok,
    true,
  );
  assert.equal(
    admissionShape({
      purpose: 'continuation',
      baseSequence: 2,
      baseKind: 'passage',
    }).ok,
    false,
  );
  assert.equal(
    admissionShape({
      purpose: 'continuation',
      baseSequence: 2,
      baseKind: 'passage',
      chosenOptionOrdinal: -1,
    }).ok,
    false,
  );
});

test('an unknown purpose and a non-zero base for base-0 purposes are refused', () => {
  assert.equal(
    admissionShape({ purpose: 'epilogue', baseSequence: 0 }).ok,
    false,
  );
  assert.equal(
    admissionShape({
      purpose: 'initialization',
      baseSequence: 1,
      openingPolicy: 'continue',
    }).ok,
    false,
  );
  assert.equal(
    admissionShape({ purpose: 'prepared-opening', baseSequence: 1.5 }).ok,
    false,
  );
});

test('opening-start and decision are a typed refusal, not a stub', async () => {
  for (const kind of ['opening-start', 'decision'] as const)
    assert.deepEqual(await admitInTransaction(noTx, { kind }), {
      kind: 'unsupported-command',
      command: kind,
    });
});

test('a malformed launch is refused before any statement', async () => {
  const base = {
    kind: 'launch' as const,
    actor: { userId: 'u1' },
    commandKey: 'k1',
    story: { direction: 'd' },
    terms: {},
  };
  const r = await admitInTransaction(noTx, {
    ...base,
    purpose: 'prepared-opening',
    openingPolicy: 'hold',
  });
  assert.equal(r.kind, 'invalid-input');
  const missingPolicy = await admitInTransaction(noTx, {
    ...base,
    purpose: 'initialization',
  });
  assert.equal(missingPolicy.kind, 'invalid-input');
  const reserved = await admitInTransaction(noTx, {
    ...base,
    purpose: 'initialization',
    openingPolicy: 'continue',
    texts: { direction: 'x' },
  });
  assert.equal(reserved.kind, 'invalid-input');
  const lone = await admitInTransaction(noTx, {
    ...base,
    purpose: 'initialization',
    openingPolicy: 'continue',
    texts: { premise: '\ud800' },
  });
  assert.equal(lone.kind, 'invalid-input');
  const noKey = await admitInTransaction(noTx, {
    ...base,
    commandKey: '',
    purpose: 'initialization',
    openingPolicy: 'continue',
  });
  assert.equal(noKey.kind, 'invalid-input');
});

test('a malformed retry is refused before any statement', async () => {
  const r = await admitInTransaction(noTx, {
    kind: 'retry',
    actor: { userId: 'u1' },
    commandKey: 'k',
    storyId: 'not-a-uuid',
    admissionId: 'not-a-uuid',
    terms: {},
  });
  assert.equal(r.kind, 'invalid-input');
});

test('a fence needs an executor reference', () => {
  assert.throws(
    () =>
      createFence({
        storyId: 's',
        userId: 'u',
        attemptId: 'a',
        executorRef: '',
      }),
    RangeError,
  );
  assert.equal(
    typeof createFence({
      storyId: 's',
      userId: 'u',
      attemptId: 'a',
      executorRef: 'x',
    }),
    'function',
  );
});
