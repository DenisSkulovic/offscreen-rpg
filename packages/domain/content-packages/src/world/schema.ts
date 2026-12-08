import { z } from 'zod';
import {
  contentHashSchema,
  documentAuthoritySchema,
  documentVisibilitySchema,
  logicalDocumentPathSchema,
  markdownSectionSchema,
} from '../shared/document-schema.js';

export const worldPackageDocumentKindSchema = z.enum([
  'orientation',
  'premise',
  'lore',
  'identity',
  'relationship',
  'narrative-thread',
  'creative-guidance',
  'activity-definition',
  'campaign-settings',
  'time-definition',
  'world-reference',
]);

export const worldPackageReferenceSchema = z.strictObject({
  worldId: z.uuid(),
  rootHash: contentHashSchema,
  revision: z.number().int().positive(),
  mount: z.string().regex(/^[a-z][a-z0-9-]{0,79}$/),
});

export const preparedWorldEntrySchema = z.strictObject({
  documentId: z.uuid(),
  revision: z.literal(1),
  path: logicalDocumentPathSchema,
  title: z.string().min(1).max(240),
  body: z.string().max(512 * 1024),
  kind: worldPackageDocumentKindSchema,
  authority: documentAuthoritySchema,
  visibility: documentVisibilitySchema,
  sourceBytes: z
    .number()
    .int()
    .nonnegative()
    .max(512 * 1024),
  sections: z.array(markdownSectionSchema).max(256),
});

export const preparedWorldPackageSchema = z
  .strictObject({
    format: z.literal('offscreen.prepared-world-package.v1'),
    worldId: z.uuid(),
    title: z.string().trim().min(1).max(160),
    authorOperationId: z.uuid(),
    orientationDocumentId: z.uuid(),
    entries: z.array(preparedWorldEntrySchema).min(1).max(4096),
  })
  .superRefine((bundle, context) => {
    if (
      new Set(bundle.entries.map((entry) => entry.documentId)).size !==
      bundle.entries.length
    ) {
      context.addIssue({
        code: 'custom',
        message: 'World document IDs must be unique',
      });
    }
    if (
      new Set(bundle.entries.map((entry) => entry.path)).size !==
      bundle.entries.length
    ) {
      context.addIssue({
        code: 'custom',
        message: 'World document paths must be unique',
      });
    }
    const orientation = bundle.entries.find(
      (entry) => entry.documentId === bundle.orientationDocumentId,
    );
    if (!orientation || orientation.kind !== 'orientation') {
      context.addIssue({
        code: 'custom',
        path: ['orientationDocumentId'],
        message:
          'World package orientation must reference an orientation document',
      });
    }
  });

export type PreparedWorldPackage = z.infer<typeof preparedWorldPackageSchema>;
