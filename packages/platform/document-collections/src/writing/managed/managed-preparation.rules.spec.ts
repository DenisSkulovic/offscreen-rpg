import { expect, test } from 'vitest';
import { prepareManagedEdition } from './managed-preparation.rules.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const manager = { scopeId: 'scope-1', actorId: 'service' };
/** The largest body one document may hold. */
const LARGEST = 'a'.repeat(512 * 1024);

/** Sixteen of the largest bodies: 8 MiB together, then `extra` more bytes. */
function makeFull(extra = ''): Record<string, unknown>[] {
  const full = Array.from({ length: 16 }, (_, i) =>
    makeCreate(`f${String(i)}`, LARGEST),
  );
  return extra === '' ? full : [...full, makeCreate('over', extra)];
}

function makeInput(changes: object = {}): Record<string, unknown> {
  return {
    collectionId: uuid,
    operationId: uuid,
    baseEdition: 0,
    changes: [],
    ...changes,
  };
}

function makeCreate(path: string, body = 'b'): Record<string, unknown> {
  return { kind: 'create', path, title: 'T', mediaType: 'text/markdown', body };
}

function makeCreates(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, i) => makeCreate(`f${String(i)}`));
}

function digestOf(changes: {
  readonly scopeId?: string;
  readonly actorId?: string;
  readonly input?: object;
}): string {
  const { input, ...by } = changes;
  const prepared = prepareManagedEdition(
    { ...manager, ...by },
    makeInput(input),
  );
  expect.assert(prepared.kind === 'ok');
  return prepared.prepared.digest;
}

test.each([
  { baseEdition: undefined },
  { baseEdition: -1 },
  { baseEdition: 1.5 },
])(
  'DC-33 a candidate with the base edition $baseEdition is refused, and no latest one is taken instead',
  ({ baseEdition }) => {
    const input = makeInput({ baseEdition });

    expect(prepareManagedEdition(manager, input)).toStrictEqual({
      kind: 'invalid_input',
      issues: [{ part: 'baseEdition', reason: 'base_edition_required' }],
    });
  },
);

test('DC-33 a candidate without changes on an exact base is accepted as a checkpoint', () => {
  const input = makeInput({ baseEdition: 3 });

  const result = prepareManagedEdition(manager, input);

  expect(result).toMatchObject({
    kind: 'ok',
    prepared: {
      ...manager,
      baseEdition: 3,
      batch: { baseEdition: 3, changes: [] },
    },
  });
});

test.each([
  {
    name: 'an invalid path',
    changes: [makeCreate('../x')],
    issue: { change: 0, part: 'path', reason: 'dot_segment' },
  },
  {
    name: 'an ill-formed body',
    changes: [makeCreate('a', 'b\ud800')],
    issue: { change: 0, part: 'body', reason: 'ill_formed' },
  },
  {
    name: '257 changes',
    changes: makeCreates(257),
    issue: { reason: 'too_many_changes' },
  },
  {
    name: 'bodies over 8 MiB together',
    changes: makeFull('a'),
    issue: { reason: 'too_many_bytes' },
  },
])(
  'DC-17 DC-19 DC-33 DC-85 a candidate with $name is refused',
  ({ changes, issue }) => {
    const input = makeInput({ changes });

    expect(prepareManagedEdition(manager, input)).toStrictEqual({
      kind: 'invalid_input',
      issues: [issue],
    });
  },
);

test('DC-85 a candidate of 256 changes is accepted', () => {
  const input = makeInput({ changes: makeCreates(256) });

  expect(prepareManagedEdition(manager, input).kind).toBe('ok');
});

test('DC-33 DC-171 an issue of the manager begins with manager', () => {
  const by = { ...manager, scopeId: '' };

  const refusal = prepareManagedEdition(by, makeInput());

  expect(refusal).toStrictEqual({
    kind: 'invalid_input',
    issues: [{ part: 'manager.scopeId', reason: 'malformed' }],
  });
});

test('DC-30 a repeated candidate has the same digest', () => {
  expect(digestOf({})).toMatch(/^[0-9a-f]{64}$/);
  expect(digestOf({})).toBe(digestOf({}));
});

test.each([
  { name: 'scope', changes: { scopeId: 'scope-2' } },
  { name: 'actor', changes: { actorId: 'other' } },
  { name: 'base edition', changes: { input: { baseEdition: 1 } } },
  { name: 'change', changes: { input: { changes: [makeCreate('x')] } } },
])('DC-30 DC-105 another $name gives another digest', ({ changes }) => {
  expect(digestOf(changes)).not.toBe(digestOf({}));
});
