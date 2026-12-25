import { expect, test } from 'vitest';
import { batchSchema, editDocumentSchema } from './changes.schema.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ids = { collectionId: uuid, operationId: uuid };
const existing = { documentId: uuid, expectedVersionId: uuid };
const create = {
  kind: 'create',
  path: 'a.md',
  title: 'T',
  mediaType: 'text/markdown',
  body: 'x',
};
const update = { kind: 'update', ...existing };

test.each([
  { name: 'create', change: create, accepted: true },
  { name: 'update', change: update, accepted: true },
  {
    name: 'rename',
    change: { kind: 'rename', ...existing, path: 'b' },
    accepted: true,
  },
  { name: 'remove', change: { kind: 'remove', ...existing }, accepted: true },
  {
    name: 'restore',
    change: { kind: 'restore', documentId: uuid },
    accepted: true,
  },
  { name: 'copy', change: { kind: 'copy', ...existing }, accepted: false },
])(
  'DC-20 whether a batch may hold a change of the kind $name is $accepted',
  ({ change, accepted }) => {
    const batch = { ...ids, changes: [change] };

    expect(batchSchema.safeParse(batch).success).toBe(accepted);
  },
);

test.each([
  { change: { kind: 'update', documentId: uuid } },
  { change: { kind: 'rename', documentId: uuid, path: 'b' } },
  { change: { kind: 'remove', documentId: uuid } },
])(
  'DC-21 the change $change.kind without its expected version is refused',
  ({ change }) => {
    const batch = { ...ids, changes: [change] };

    expect(batchSchema.safeParse(batch).success).toBe(false);
  },
);

test('DC-20 a new document that names an id is refused', () => {
  const batch = { ...ids, changes: [{ ...create, documentId: uuid }] };

  expect(batchSchema.safeParse(batch).success).toBe(false);
});

test.each([
  { name: 'the base edition 0', fields: { baseEdition: 0 }, accepted: true },
  { name: 'a negative base', fields: { baseEdition: -1 }, accepted: false },
  { name: 'a broken base', fields: { baseEdition: 1.5 }, accepted: false },
  { name: 'an unknown field', fields: { mode: 'managed' }, accepted: false },
  {
    name: 'a title of 201 characters',
    fields: { title: 't'.repeat(201) },
    accepted: false,
  },
])(
  'DC-20 DC-86 whether a batch with $name is accepted is $accepted',
  ({ fields, accepted }) => {
    const batch = { ...ids, changes: [], ...fields };

    expect(batchSchema.safeParse(batch).success).toBe(accepted);
  },
);

test.each([
  {
    name: 'every field at its limit',
    fields: {
      title: 't'.repeat(200),
      mediaType: 'm'.repeat(255),
      labels: Array.from({ length: 32 }, () => 'l'.repeat(64)),
    },
    accepted: true,
  },
  {
    name: 'a title of 201 characters',
    fields: { title: 't'.repeat(201) },
    accepted: false,
  },
  {
    name: 'a media type of 256 characters',
    fields: { mediaType: 'm'.repeat(256) },
    accepted: false,
  },
  {
    name: '33 labels',
    fields: { labels: Array.from({ length: 33 }, () => 'l') },
    accepted: false,
  },
  {
    name: 'a label of 65 characters',
    fields: { labels: ['l'.repeat(65)] },
    accepted: false,
  },
])(
  'DC-86 whether a document with $name is accepted is $accepted',
  ({ fields, accepted }) => {
    const created = { ...ids, changes: [{ ...create, ...fields }] };
    const updated = { ...ids, changes: [{ ...update, ...fields }] };

    expect(batchSchema.safeParse(created).success).toBe(accepted);
    expect(batchSchema.safeParse(updated).success).toBe(accepted);
  },
);

test('DC-20 a single edit names the collection, operation, document, expected version and body', () => {
  const edit = { ...ids, ...existing, body: 'b' };

  expect(editDocumentSchema.safeParse(edit).success).toBe(true);
});

test.each([
  { missing: 'collectionId' },
  { missing: 'operationId' },
  { missing: 'documentId' },
  { missing: 'expectedVersionId' },
  { missing: 'body' },
])(
  'DC-20 DC-21 a single edit without its $missing is refused',
  ({ missing }) => {
    const edit = { ...ids, ...existing, body: 'b', [missing]: undefined };

    expect(editDocumentSchema.safeParse(edit).success).toBe(false);
  },
);
