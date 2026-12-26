import { expect, test } from 'vitest';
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
const collection = { collectionId: uuid, edition: 1, title: 'T' };
const summary = {
  documentId: uuid,
  versionId: uuid,
  path: 'a.md',
  title: 'T',
  mediaType: 'text/markdown',
  labels: [],
  utf8Bytes: 0,
};

test.each([
  { name: 'the scope mine', changes: { scope: 'mine' }, accepted: true },
  { name: 'the scope shared', changes: { scope: 'shared' }, accepted: true },
  { name: 'the scope public', changes: { scope: 'public' }, accepted: true },
  { name: 'an unknown scope', changes: { scope: 'all' }, accepted: false },
  {
    name: 'another use',
    changes: { usableAsStoryReference: 'false' },
    accepted: false,
  },
  { name: 'an unknown field', changes: { offset: '1' }, accepted: false },
])(
  'DC-48 whether a catalogue query with $name is accepted is $accepted',
  ({ changes, accepted }) => {
    const query = { ...catalogue, ...changes };

    expect(collectionsQuerySchema.safeParse(query).success).toBe(accepted);
  },
);

test.each([
  {
    name: 'a cursor of 4,096 characters',
    page: { cursor: 'c'.repeat(4096) },
    accepted: true,
  },
  {
    name: 'a cursor of 4,097 characters',
    page: { cursor: 'c'.repeat(4097) },
    accepted: false,
  },
  { name: 'an empty cursor', page: { cursor: '' }, accepted: false },
  { name: 'the limit 1', page: { limit: '1' }, accepted: true },
  { name: 'the limit 100', page: { limit: '100' }, accepted: true },
  { name: 'the limit 0', page: { limit: '0' }, accepted: false },
  { name: 'the limit 101', page: { limit: '101' }, accepted: false },
  { name: 'the limit 1.5', page: { limit: '1.5' }, accepted: false },
])(
  'DC-151 whether a query for a page with $name is accepted is $accepted',
  ({ page, accepted }) => {
    const collections = { ...catalogue, ...page };

    expect(collectionsQuerySchema.safeParse(collections).success).toBe(
      accepted,
    );
    expect(documentsQuerySchema.safeParse(page).success).toBe(accepted);
  },
);

test.each([
  { name: 'of 200 letters', q: 'a'.repeat(200), accepted: true },
  {
    name: 'of 198 letters and an emoji',
    q: `${'a'.repeat(198)}😀`,
    accepted: true,
  },
  {
    name: 'of 199 letters and an emoji',
    q: `${'a'.repeat(199)}😀`,
    accepted: false,
  },
])(
  'DC-88 whether a filter $name is accepted is $accepted',
  ({ q, accepted }) => {
    const query = { ...catalogue, q };

    expect(collectionsQuerySchema.safeParse(query).success).toBe(accepted);
  },
);

test.each([
  { parameter: '1', edition: 1 },
  { parameter: '2147483647', edition: 2_147_483_647 },
])(
  'DC-39 the edition parameter $parameter is a number',
  ({ parameter, edition }) => {
    expect(editionParamSchema.parse(parameter)).toBe(edition);
  },
);

test.each([
  { parameter: '-1' },
  { parameter: '2147483648' },
  { parameter: '1.5' },
  { parameter: 'x' },
])('DC-39 the edition parameter $parameter is refused', ({ parameter }) => {
  expect(editionParamSchema.safeParse(parameter).success).toBe(false);
});

test('DC-92 a read of a body names a version and a range', () => {
  const query = { versionId: uuid, start: '0', end: '3' };

  expect(documentRangeQuerySchema.parse(query)).toStrictEqual({
    versionId: uuid,
    start: 0,
    end: 3,
  });
});

test.each([
  { name: 'a version that is no UUID', query: { versionId: 'v' } },
  { name: 'a negative start', query: { start: '-1' } },
  { name: 'a broken end', query: { end: '1.5' } },
])('DC-92 a read of a body with $name is refused', ({ query }) => {
  expect(documentRangeQuerySchema.safeParse(query).success).toBe(false);
});

test.each([
  { count: 100, accepted: true },
  { count: 101, accepted: false },
])(
  'DC-151 whether a page of $count items is an answer is $accepted',
  ({ count, accepted }) => {
    const collections = {
      items: Array.from({ length: count }, () => collection),
    };
    const documents = {
      collectionId: uuid,
      edition: 1,
      items: Array.from({ length: count }, () => summary),
    };

    expect(collectionPageSchema.safeParse(collections).success).toBe(accepted);
    expect(collectionDocumentPageSchema.safeParse(documents).success).toBe(
      accepted,
    );
  },
);

test('DC-164 an answer that names the digest of a text is refused', () => {
  const answer = { ...summary, digest: 'd' };

  expect(documentSummarySchema.safeParse(answer).success).toBe(false);
});

test.each([
  { name: '32,768 letters', text: 'a'.repeat(32_768), accepted: true },
  {
    name: '32,766 letters and an emoji',
    text: `${'a'.repeat(32_766)}😀`,
    accepted: true,
  },
  {
    name: '32,767 letters and an emoji',
    text: `${'a'.repeat(32_767)}😀`,
    accepted: false,
  },
])(
  'DC-87 whether an answer with $name of text is accepted is $accepted',
  ({ text, accepted }) => {
    const { text: schema } = collectionDocumentSchema.shape;

    expect(schema.safeParse(text).success).toBe(accepted);
  },
);

// (not built)
test.todo(
  'DC-163 a page that lists a collection still at its first edition, 0, is accepted',
);

// (not built)
test.todo('DC-163 the first edition, 0, can be named in a read');
