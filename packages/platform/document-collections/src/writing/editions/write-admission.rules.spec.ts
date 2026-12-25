import { expect, test } from 'vitest';
import type { LockedRoot } from '../../operations/operation.types.js';
import type { PreparedBatch, PreparedChange } from './changes.types.js';
import {
  decideReplay,
  isManagedRootOf,
  refuseFreshWrite,
} from './write-admission.rules.js';

const receipt = {
  digest: 'd1',
  resultKind: 'edition-created',
  resultEdition: 3,
} as const;
const ordinary = { kind: 'ordinary' } as const;
const update: PreparedChange = {
  kind: 'update',
  documentId: 'd',
  expectedVersionId: 'v',
};
const remove: PreparedChange = { ...update, kind: 'remove', documentId: 'e' };
const create: PreparedChange = {
  kind: 'create',
  path: 'a',
  title: 'T',
  mediaType: 'm',
  labels: [],
  body: { sha256: 's', utf8Bytes: 1, text: 'x' },
};

function makeRoot(changes: Partial<LockedRoot> = {}): LockedRoot {
  return {
    id: 'c',
    mode: 'ordinary',
    retiredAt: null,
    managerScopeId: null,
    ...changes,
  };
}

function makeBatch(changes: Partial<PreparedBatch> = {}): PreparedBatch {
  return {
    collectionId: 'c',
    operationId: 'o',
    changes: [update],
    digestInput: {},
    ...changes,
  };
}

test('DC-30 the receipt of an edition answers a repeated write with that edition', () => {
  expect(decideReplay(receipt, 'd1')).toStrictEqual({ edition: 3 });
});

test('DC-28 DC-30 the receipt of a write without effect answers that again', () => {
  const stored = { ...receipt, resultKind: 'no-op' } as const;

  expect(decideReplay(stored, 'd1')).toStrictEqual({
    result: { kind: 'no_op', replayed: true },
  });
});

test.each([
  { name: 'another input', stored: receipt, digest: 'other' },
  {
    name: 'an edition that it does not name',
    stored: { ...receipt, resultEdition: null },
    digest: 'd1',
  },
  {
    name: 'a write of another kind',
    stored: { ...receipt, resultKind: 'grant-added' },
    digest: 'd1',
  },
] as const)(
  'DC-30 DC-105 a receipt of $name is an operation conflict',
  ({ stored, digest }) => {
    expect(decideReplay(stored, digest)).toStrictEqual({
      result: { kind: 'operation_conflict' },
    });
  },
);

test.each([
  {
    name: 'of the scope',
    root: makeRoot({ mode: 'managed', managerScopeId: 's1' }),
    managed: true,
  },
  {
    name: 'of another scope',
    root: makeRoot({ mode: 'managed', managerScopeId: 's2' }),
    managed: false,
  },
  {
    name: 'that is ordinary',
    root: makeRoot({ managerScopeId: 's1' }),
    managed: false,
  },
])(
  'DC-34 whether a manager writes to a collection $name is $managed',
  ({ root, managed }) => {
    expect(isManagedRootOf(root, 's1')).toBe(managed);
  },
);

test.each([
  { role: 'owner', retiredAt: null, answer: undefined },
  { role: 'editor', retiredAt: null, answer: undefined },
  { role: 'reader', retiredAt: null, answer: { kind: 'forbidden' } },
  { role: 'reader', retiredAt: 'then', answer: { kind: 'forbidden' } },
  { role: 'editor', retiredAt: 'then', answer: { kind: 'retired' } },
  { role: 'owner', retiredAt: 'then', answer: { kind: 'retired' } },
] as const)(
  'DC-5 DC-6 DC-9 a write by the role $role to a collection retired at $retiredAt is answered $answer.kind',
  ({ role, retiredAt, answer }) => {
    const member = { root: makeRoot({ retiredAt }), role, access: ordinary };

    expect(refuseFreshWrite(member, makeBatch())).toStrictEqual(answer);
  },
);

test('DC-35 a managed write asks for neither a role nor an active collection', () => {
  const member = {
    root: makeRoot({ retiredAt: 'then' }),
    role: undefined,
    access: { kind: 'managed', scopeId: 's' },
  } as const;

  expect(refuseFreshWrite(member, makeBatch())).toBe(undefined);
});

test.each([
  { name: 'one update', changes: { changes: [update] } },
  { name: 'one removal', changes: { changes: [remove] } },
])('DC-22 a batch of $name needs no base edition', ({ changes }) => {
  const member = { root: makeRoot(), role: 'owner', access: ordinary } as const;

  expect(refuseFreshWrite(member, makeBatch(changes))).toBe(undefined);
});

test.each([
  { name: 'a new document', changes: { changes: [create] } },
  {
    name: 'a restore',
    changes: { changes: [{ kind: 'restore', documentId: 'd' }] },
  },
  { name: 'two changes', changes: { changes: [update, remove] } },
  { name: 'another title', changes: { title: 'New' } },
  { name: 'no change', changes: { changes: [] } },
] as const)(
  'DC-22 DC-23 DC-130 a batch with $name must name its base edition',
  ({ changes }) => {
    const member = {
      root: makeRoot(),
      role: 'owner',
      access: ordinary,
    } as const;
    const batch = makeBatch(changes);

    expect(refuseFreshWrite(member, batch)).toStrictEqual({
      kind: 'invalid_input',
      issues: [
        'baseEdition: required unless the batch edits one existing document',
      ],
    });
    expect(refuseFreshWrite(member, { ...batch, baseEdition: 0 })).toBe(
      undefined,
    );
  },
);
