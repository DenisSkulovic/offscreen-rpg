import { expect, test } from 'vitest';
import {
  MAX_BATCH_BYTES,
  MAX_BATCH_CHANGES,
  prepareBatch,
} from './batch.rules.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const existing = { documentId: uuid, expectedVersionId: uuid };
/** The largest body one document may hold. */
const LARGEST = 'a'.repeat(512 * 1024);

/** Sixteen of the largest bodies: 8 MiB together, then `extra` more bytes. */
function makeFull(extra = ''): Record<string, unknown>[] {
  const full = Array.from({ length: 16 }, (_, i) =>
    makeCreate(`f${String(i)}`, LARGEST),
  );
  return extra === '' ? full : [...full, makeCreate('over', extra)];
}

function makeCreate(path: string, body = 'x'): Record<string, unknown> {
  return { kind: 'create', path, title: 'T', mediaType: 'text/markdown', body };
}

function makeCreates(count: number): Record<string, unknown>[] {
  return Array.from({ length: count }, (_, i) => makeCreate(`f${String(i)}`));
}

function makeBatch(
  changes: readonly unknown[],
  fields: object = {},
): Record<string, unknown> {
  return { collectionId: uuid, operationId: uuid, changes, ...fields };
}

test.each([
  { name: '256 changes', changes: makeCreates(256) },
  {
    name: 'bodies of 8 MiB together',
    changes: makeFull(),
  },
])('DC-85 a batch with $name is accepted', ({ changes }) => {
  expect(prepareBatch(makeBatch(changes)).kind).toBe('ok');
});

test.each([
  {
    name: 'two changes to one document',
    changes: [
      { kind: 'remove', ...existing },
      { kind: 'rename', ...existing, path: 'z' },
    ],
    issue: { change: 1, reason: 'second_change' },
  },
  {
    name: 'no change',
    changes: [],
    issue: { reason: 'no_change' },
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
  'DC-27 DC-85 DC-150 DC-171 a batch with $name is refused whole',
  ({ changes, issue }) => {
    expect(prepareBatch(makeBatch(changes))).toStrictEqual({
      kind: 'invalid_input',
      issues: [issue],
    });
  },
);

test('DC-85 a batch holds at most 256 changes and 8 MiB of bodies', () => {
  expect(MAX_BATCH_CHANGES).toBe(256);
  expect(MAX_BATCH_BYTES).toBe(8_388_608);
});

test('DC-33 a batch without changes is accepted where a caller may record an empty edition', () => {
  const prepared = prepareBatch(makeBatch([]), { allowEmpty: true });

  expect(prepared.kind).toBe('ok');
});

test('DC-17 DC-19 DC-83 DC-129 DC-171 a bad body or path is named with its change, never with its text', () => {
  const batch = makeBatch([
    makeCreate('a', 'secret-body\ud800'),
    makeCreate('a/../b', 'secret-two'),
  ]);

  const refusal = prepareBatch(batch);

  expect(refusal).toStrictEqual({
    kind: 'invalid_input',
    issues: [
      { change: 0, part: 'body', reason: 'ill_formed' },
      { change: 1, part: 'path', reason: 'dot_segment' },
    ],
  });
});

test('DC-83 DC-171 an unknown field is refused without any text of a document', () => {
  const batch = makeBatch([makeCreate('a', 'secret')], { x: 1 });

  const refusal = prepareBatch(batch);

  expect(refusal).toStrictEqual({
    kind: 'invalid_input',
    issues: [{ reason: 'malformed' }],
  });
});

test('DC-83 DC-86 DC-171 a title over its bound is named by its change and part', () => {
  const batch = makeBatch([{ ...makeCreate('a'), title: 't'.repeat(201) }]);

  const refusal = prepareBatch(batch);

  expect(refusal).toStrictEqual({
    kind: 'invalid_input',
    issues: [{ change: 0, part: 'title', reason: 'text_bounds' }],
  });
});

test('DC-30 the input of a digest names a body by its digest and is the same for a repeated batch', () => {
  const batch = makeBatch([makeCreate('a.md', '')]);

  const [first, second] = [prepareBatch(batch), prepareBatch(batch)];

  expect.assert(first.kind === 'ok' && second.kind === 'ok');
  expect(first.batch.digestInput).toMatchObject({
    changes: [
      {
        body: 'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855',
      },
    ],
  });
  expect(second.batch.digestInput).toStrictEqual(first.batch.digestInput);
});

test('DC-20 DC-24 a batch keeps its base and title, a rename changes the path alone, and a document has no labels unless named', () => {
  const batch = makeBatch(
    [{ kind: 'rename', ...existing, path: 'z' }, makeCreate('n.md')],
    { baseEdition: 2, title: 'Name' },
  );

  const prepared = prepareBatch(batch);

  expect(prepared).toMatchObject({
    kind: 'ok',
    batch: {
      baseEdition: 2,
      title: 'Name',
      changes: [
        { kind: 'update', ...existing, path: 'z' },
        { kind: 'create', path: 'n.md', labels: [] },
      ],
    },
  });
});
