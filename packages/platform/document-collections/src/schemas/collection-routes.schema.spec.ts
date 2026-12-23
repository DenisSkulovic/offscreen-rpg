import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  collectionDocumentPageSchema,
  collectionDocumentSchema,
  collectionPageSchema,
  collectionsQuerySchema,
  documentRangeQuerySchema,
  documentsQuerySchema,
  documentSummarySchema,
  editionParamSchema,
} from './collection-routes.schema.js';

const uuid = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const catalogue = { usableAsStoryReference: 'true', scope: 'mine' };

test('DC-95 the catalogue query names a known scope and only its own fields', () => {
  const accepts = (over: object) =>
    collectionsQuerySchema.safeParse({ ...catalogue, ...over }).success;
  for (const scope of ['mine', 'shared', 'public']) {
    assert.equal(accepts({ scope }), true, scope);
  }
  for (const bad of [
    { scope: 'all' },
    { usableAsStoryReference: 'false' },
    { offset: '1' },
  ]) {
    assert.equal(accepts(bad), false, JSON.stringify(bad));
  }
});

test('DC-87 DC-88 a catalogue filter holds 200 characters, a cursor 1 to 4,096 and a page 1 to 100', () => {
  const accepts = (over: object) =>
    collectionsQuerySchema.safeParse({ ...catalogue, ...over }).success;
  assert.equal(accepts({ q: 'a'.repeat(200) }), true);
  assert.equal(accepts({ q: 'a'.repeat(201) }), false);
  for (const schema of [collectionsQuerySchema, documentsQuerySchema]) {
    const base = schema === documentsQuerySchema ? {} : catalogue;
    const holds = (over: object) =>
      schema.safeParse({ ...base, ...over }).success;
    assert.equal(holds({ cursor: 'c'.repeat(4096), limit: '100' }), true);
    assert.equal(holds({ limit: '1' }), true);
    for (const bad of [
      { cursor: '' },
      { cursor: 'c'.repeat(4097) },
      { limit: '0' },
      { limit: '101' },
      { limit: '1.5' },
    ]) {
      assert.equal(holds(bad), false, JSON.stringify(bad).slice(0, 30));
    }
  }
});

test('DC-95 an edition parameter is a whole number from 1 to 2,147,483,647', () => {
  assert.equal(editionParamSchema.parse('1'), 1);
  assert.equal(editionParamSchema.parse('2147483647'), 2_147_483_647);
  for (const bad of ['0', '2147483648', '1.5', 'x']) {
    assert.equal(editionParamSchema.safeParse(bad).success, false, bad);
  }
});

test('DC-92 a body read names a UUID version and offsets from 0', () => {
  assert.deepEqual(
    documentRangeQuerySchema.parse({ versionId: uuid, start: '0', end: '3' }),
    { versionId: uuid, start: 0, end: 3 },
  );
  for (const bad of [{ versionId: 'v' }, { start: '-1' }, { end: '1.5' }]) {
    assert.equal(documentRangeQuerySchema.safeParse(bad).success, false);
  }
});

const summary = {
  documentId: uuid,
  versionId: uuid,
  path: 'a.md',
  title: 'T',
  mediaType: 'text/markdown',
  labels: [],
  utf8Bytes: 0,
};

test('DC-87 a response page holds at most 100 items and names no text digest', () => {
  const item = { collectionId: uuid, edition: 1, title: 'T' };
  const items = (count: number, value: object) =>
    Array.from({ length: count }, () => value);
  assert.equal(
    collectionPageSchema.safeParse({ items: items(100, item) }).success,
    true,
  );
  assert.equal(
    collectionPageSchema.safeParse({ items: items(101, item) }).success,
    false,
  );
  const page = (count: number) =>
    collectionDocumentPageSchema.safeParse({
      collectionId: uuid,
      edition: 1,
      items: items(count, summary),
    }).success;
  assert.equal(page(100), true);
  assert.equal(page(101), false);
  assert.equal(
    documentSummarySchema.safeParse({ ...summary, digest: 'd' }).success,
    false,
  );
});

test('DC-87 DC-92 one response range holds at most 32 Ki characters', () => {
  const range = {
    collectionId: uuid,
    edition: 1,
    documentId: uuid,
    versionId: uuid,
    path: 'a.md',
    start: 0,
    end: 1,
  };
  const holds = (length: number) =>
    collectionDocumentSchema.safeParse({ ...range, text: 'a'.repeat(length) })
      .success;
  assert.equal(holds(32 * 1024), true);
  assert.equal(holds(32 * 1024 + 1), false);
});

test('DC-87 DC-88 a filter and a range are bounded in UTF-16 units, so an emoji counts as two', () => {
  const filter = (q: string) =>
    collectionsQuerySchema.safeParse({ ...catalogue, q }).success;
  assert.equal(filter(`${'a'.repeat(198)}😀`), true);
  assert.equal(filter(`${'a'.repeat(199)}😀`), false);
  const range = (text: string) =>
    collectionDocumentSchema.shape.text.safeParse(text).success;
  assert.equal(range(`${'a'.repeat(32_766)}😀`), true);
  assert.equal(range(`${'a'.repeat(32_767)}😀`), false);
});
