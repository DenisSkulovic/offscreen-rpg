import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  commandReceiptSchema,
  launchReceiptSchema,
  publicationPageSchema,
  publicationSchema,
  publicationsQuerySchema,
} from '../../../src/legacy/schemas/index.js';

const id = '00000000-0000-4000-8000-000000000001';
const publication = {
  id,
  sequence: 2,
  passageOrdinal: 1,
  paragraphs: [{ id: 'p', text: 't' }],
  offeredIntentions: [{ ordinal: 0, label: 'Go' }],
};

test('every DTO rejects a field outside the FSX list, at every level', () => {
  const valid = [
    [publicationSchema, publication],
    [publicationPageSchema, { publications: [publication] }],
    [publicationsQuerySchema, { limit: '5' }],
    [launchReceiptSchema, { launchId: id, storyId: id, statusUrl: '/api/x' }],
    [commandReceiptSchema, { operationId: id, admissionId: id, attemptId: id }],
  ] as const;
  for (const [schema, value] of valid) {
    assert.equal(schema.safeParse(value).success, true);
    assert.equal(schema.safeParse({ ...value, extra: 1 }).success, false);
  }
  for (const nested of [
    { paragraphs: [{ id: 'p', text: 't', extra: 1 }] },
    { offeredIntentions: [{ ordinal: 0, label: 'Go', intent: 'private' }] },
  ]) {
    assert.equal(
      publicationSchema.safeParse({ ...publication, ...nested }).success,
      false,
    );
  }
});
