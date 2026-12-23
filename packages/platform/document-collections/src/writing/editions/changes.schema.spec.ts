import assert from 'node:assert/strict';
import { test } from 'node:test';
import { batchSchema, editDocumentSchema } from './changes.schema.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const existing = { documentId: uuid, expectedVersionId: uuid };
const create = {
  kind: 'create',
  path: 'a.md',
  title: 'T',
  mediaType: 'text/markdown',
  body: 'x',
};
const batch = (changes: unknown[], extra: object = {}) => ({
  collectionId: uuid,
  operationId: uuid,
  changes,
  ...extra,
});
const accepts = (input: unknown) => batchSchema.safeParse(input).success;

test('DC-20 a batch holds create, update, rename, remove and restore changes and no other kind', () => {
  for (const change of [
    create,
    { kind: 'update', ...existing },
    { kind: 'rename', ...existing, path: 'b' },
    { kind: 'remove', ...existing },
    { kind: 'restore', documentId: uuid },
  ]) {
    assert.equal(accepts(batch([change])), true, change.kind);
  }
  assert.equal(accepts(batch([{ kind: 'copy', ...existing }])), false);
});

test('DC-21 a change to an existing document names its expected version', () => {
  for (const kind of ['update', 'rename', 'remove']) {
    assert.equal(
      accepts(batch([{ kind, documentId: uuid, path: 'b' }])),
      false,
      kind,
    );
  }
});

test('DC-20 unknown fields and a base that is not a whole number from 0 are refused', () => {
  assert.equal(accepts(batch([{ ...create, documentId: uuid }])), false);
  assert.equal(accepts(batch([], { mode: 'managed' })), false);
  assert.equal(accepts(batch([], { baseEdition: 0 })), true);
  assert.equal(accepts(batch([], { baseEdition: -1 })), false);
  assert.equal(accepts(batch([], { baseEdition: 1.5 })), false);
});

test('DC-86 a title over 200 characters, a media type over 255, more than 32 labels or a label over 64 is refused', () => {
  const withFields = (fields: object) => batch([{ ...create, ...fields }]);
  assert.equal(
    accepts(
      withFields({
        title: 't'.repeat(200),
        mediaType: 'm'.repeat(255),
        labels: Array.from({ length: 32 }, () => 'l'.repeat(64)),
      }),
    ),
    true,
  );
  for (const [label, fields] of [
    ['title', { title: 't'.repeat(201) }],
    ['media type', { mediaType: 'm'.repeat(256) }],
    ['label count', { labels: Array.from({ length: 33 }, () => 'l') }],
    ['label length', { labels: ['l'.repeat(65)] }],
  ] as const) {
    assert.equal(accepts(withFields(fields)), false, label);
    assert.equal(
      accepts(batch([{ kind: 'update', ...existing, ...fields }])),
      false,
      `update ${label}`,
    );
  }
  assert.equal(accepts(batch([], { title: 't'.repeat(201) })), false);
});

test('DC-20 a single edit names the collection, operation, document, expected version and body', () => {
  const edit = {
    collectionId: uuid,
    operationId: uuid,
    ...existing,
    body: 'b',
  };
  assert.equal(editDocumentSchema.safeParse(edit).success, true);
  for (const key of Object.keys(edit)) {
    const rest = Object.fromEntries(
      Object.entries(edit).filter(([name]) => name !== key),
    );
    assert.equal(editDocumentSchema.safeParse(rest).success, false, key);
  }
});
