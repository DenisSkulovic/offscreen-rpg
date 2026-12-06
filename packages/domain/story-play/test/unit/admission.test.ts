import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Tx } from '@offscreen/document-collections';
import { admitInTransaction } from '../../src/admission/admit.js';
import {
  admissionShape,
  type AdmitCommand,
} from '../../src/admission/command.js';
import { checkDecision, checkOpeningStart } from '../../src/admission/head.js';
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

test('a malformed opening-start or decision is invalid-input before any statement', async () => {
  for (const kind of ['opening-start', 'decision'] as const) {
    // Deliberately malformed: only the kind is present.
    const r = await admitInTransaction(noTx, {
      kind,
    } as unknown as AdmitCommand);
    assert.equal(r.kind, 'invalid-input');
  }
  const negative = await admitInTransaction(noTx, {
    kind: 'decision',
    actor: { userId: 'u1' },
    commandKey: 'k',
    storyId: '00000000-0000-4000-8000-000000000001',
    expectedPublicationId: '00000000-0000-4000-8000-000000000002',
    optionOrdinal: -1,
    terms: {},
  } as never);
  assert.equal(negative.kind, 'invalid-input');
});

test('opening-start: foundation head, hold or block, free slot', () => {
  const foundation = {
    id: 'f',
    sequence: 1,
    kind: 'foundation',
    offeredIntentions: null,
  };
  const ok = {
    head: foundation,
    slotTaken: false,
    policy: 'hold',
    block: null,
  };
  assert.equal(checkOpeningStart(ok), undefined);
  assert.equal(
    checkOpeningStart({
      ...ok,
      policy: 'continue',
      block: 'funding_unavailable',
    }),
    undefined,
  );
  assert.deepEqual(checkOpeningStart({ ...ok, policy: 'continue' }), {
    kind: 'refused',
    reason: 'opening-not-held',
  });
  assert.deepEqual(checkOpeningStart({ ...ok, slotTaken: true }), {
    kind: 'refused',
    reason: 'slot-taken',
  });
  assert.deepEqual(checkOpeningStart({ ...ok, head: undefined }), {
    kind: 'refused',
    reason: 'wrong-head',
  });
  assert.deepEqual(
    checkOpeningStart({
      ...ok,
      head: { id: 'p', sequence: 2, kind: 'passage', offeredIntentions: [] },
    }),
    { kind: 'refused', reason: 'wrong-head' },
  );
});

test('decision: playable head, offered option, free slot', () => {
  const head = {
    id: 'p2',
    sequence: 3,
    kind: 'passage',
    offeredIntentions: [
      { label: 'a', intent: 'a' },
      { label: 'b', intent: 'b' },
    ],
  };
  const ok = {
    head,
    expectedPublicationId: 'p2',
    optionOrdinal: 1,
    slotTaken: false,
  };
  assert.equal(checkDecision(ok), undefined);
  assert.deepEqual(checkDecision({ ...ok, expectedPublicationId: 'p1' }), {
    kind: 'refused',
    reason: 'stale-head',
  });
  assert.deepEqual(checkDecision({ ...ok, head: undefined }), {
    kind: 'refused',
    reason: 'stale-head',
  });
  assert.deepEqual(checkDecision({ ...ok, optionOrdinal: 2 }), {
    kind: 'refused',
    reason: 'option-not-offered',
  });
  assert.deepEqual(
    checkDecision({ ...ok, head: { ...head, offeredIntentions: null } }),
    { kind: 'refused', reason: 'option-not-offered' },
  );
  assert.deepEqual(checkDecision({ ...ok, slotTaken: true }), {
    kind: 'refused',
    reason: 'slot-taken',
  });
  assert.deepEqual(
    checkDecision({
      ...ok,
      head: { ...head, kind: 'foundation', offeredIntentions: null },
    }),
    { kind: 'refused', reason: 'wrong-head' },
  );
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
