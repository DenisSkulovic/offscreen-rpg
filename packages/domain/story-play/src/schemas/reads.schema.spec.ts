// Specification: the response shapes a browser parses the Library reads and the development
// inspection with (SP-96, SP-140, SP-147 to SP-149).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  inspectionFrameSchema,
  libraryDocumentSchema,
  libraryPageSchema,
  publishedChangesSchema,
} from './reads.schema.js';

it('SP-96 a Library answer carries no field beyond its shape, such as a spoiler class', () => {
  const item = { documentId: 'd', path: 'a', versionId: 'v', atHand: true };
  assert.ok(libraryPageSchema.safeParse({ items: [item] }).success);
  assert.ok(
    !libraryPageSchema.safeParse({ items: [{ ...item, spoiler: true }] })
      .success,
  );
  const document = { documentId: 'd', path: 'a', versionId: 'v', text: 't' };
  for (const content of ['present', 'erased', 'corrupt']) {
    assert.ok(
      libraryDocumentSchema.safeParse({ ...document, content }).success,
    );
  }
  assert.ok(
    !libraryDocumentSchema.safeParse({ ...document, content: 'missing' })
      .success,
  );
});

it('SP-148 SP-149 a stream frame is one of the five kinds, a ready one naming its owner and story', () => {
  for (const frame of [
    { type: 'ready', owner: 'o', storyId: 's' },
    { type: 'changed' },
    { type: 'heartbeat' },
    { type: 'preview', attemptId: 'a', step: 1, from: 1, to: 2, text: 'x' },
    { type: 'preview-unavailable' },
  ]) {
    assert.ok(inspectionFrameSchema.safeParse(frame).success);
  }
  for (const frame of [
    { type: 'ready', storyId: 's' },
    { type: 'preview', attemptId: 'a', from: 1, to: 2, text: 'x' },
    { type: 'changed', storyId: 's' },
    { type: 'done' },
  ]) {
    assert.ok(!inspectionFrameSchema.safeParse(frame).success);
  }
});

it('SP-147 a published change is an addition, a removal or a replacement', () => {
  const change = (kind: string) =>
    publishedChangesSchema.safeParse({
      items: [{ documentId: 'd', kind, before: null, after: 'a' }],
    }).success;
  assert.deepEqual(['added', 'removed', 'replaced', 'renamed'].map(change), [
    true,
    true,
    true,
    false,
  ]);
});
