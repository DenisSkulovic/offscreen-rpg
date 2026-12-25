import { z } from 'zod';
import { DOCUMENT_LIMITS } from '../../schemas/limits.types.js';
import { buildTextSchema } from './field.rules.js';

export type BatchInput = z.infer<typeof batchSchema>;

export type ChangeInput = BatchInput['changes'][number];

const title = buildTextSchema(DOCUMENT_LIMITS.titleCharacters);

const mediaType = buildTextSchema(255);

const labels = z.array(buildTextSchema(64)).max(32);

const path = z.string();

const create = z.strictObject({
  kind: z.literal('create'),
  path,
  title,
  mediaType,
  labels: labels.optional(),
  body: z.string(),
});

const update = z.strictObject({
  kind: z.literal('update'),
  documentId: z.uuid(),
  expectedVersionId: z.uuid(),
  path: path.optional(),
  title: title.optional(),
  mediaType: mediaType.optional(),
  labels: labels.optional(),
  body: z.string().optional(),
});

const rename = z.strictObject({
  kind: z.literal('rename'),
  documentId: z.uuid(),
  expectedVersionId: z.uuid(),
  path,
});

const remove = z.strictObject({
  kind: z.literal('remove'),
  documentId: z.uuid(),
  expectedVersionId: z.uuid(),
});

const restore = z.strictObject({
  kind: z.literal('restore'),
  documentId: z.uuid(),
  path: path.optional(),
  fromVersionId: z.uuid().optional(),
});

export const batchSchema = z.strictObject({
  collectionId: z.uuid(),
  operationId: z.uuid(),
  // Optional here, required at commit for every batch except one existing-document edit;
  // enforced after receipt replay (`EditionWritingService`).
  baseEdition: z.number().int().min(0).optional(),
  title: title.optional(),
  changes: z.array(
    z.discriminatedUnion('kind', [create, update, rename, remove, restore]),
  ),
});

export const editDocumentSchema = z.strictObject({
  collectionId: z.uuid(),
  operationId: z.uuid(),
  documentId: z.uuid(),
  expectedVersionId: z.uuid(),
  body: z.string(),
});
