import { z } from 'zod';
import {
  documentAuthoritySchema,
  documentVisibilitySchema,
  logicalDocumentPathSchema,
} from '../shared/document-schema.js';
import { rulePackageReferenceSchema } from '../rules/schema.js';
import { worldPackageReferenceSchema } from '../world/schema.js';

export const startPackageDocumentKindSchema = z.enum([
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
  'campaign-state',
  'character',
  'inventory',
  'private-possibility',
  'world-obligation',
]);

export const preparedStartMarkdownEntrySchema = z.strictObject({
  documentId: z.uuid(),
  revision: z.literal(1),
  path: logicalDocumentPathSchema,
  title: z.string().min(1).max(240),
  body: z.string().max(512 * 1024),
  kind: startPackageDocumentKindSchema,
  authority: documentAuthoritySchema,
  visibility: documentVisibilitySchema,
  activation: z.enum([
    'initial-canon',
    'private-possibility',
    'executable-obligation',
  ]),
});

export const preparedStartStructuredEntrySchema = z.strictObject({
  documentId: z.uuid(),
  revision: z.literal(1),
  path: logicalDocumentPathSchema,
  kind: startPackageDocumentKindSchema,
  authority: documentAuthoritySchema,
  visibility: documentVisibilitySchema,
  activation: z.enum([
    'initial-canon',
    'private-possibility',
    'executable-obligation',
  ]),
  schemaId: z.string().regex(/^[a-z0-9.-]+\.v\d+$/),
  data: z.json(),
});

export const preparedStartEntrySchema = z.union([
  preparedStartMarkdownEntrySchema,
  preparedStartStructuredEntrySchema,
]);

export const preparedStartPackageSchema = z
  .strictObject({
    format: z.literal('offscreen.prepared-start-package.v1'),
    startPackageId: z.uuid(),
    title: z.string().trim().min(1).max(160),
    authorOperationId: z.uuid(),
    orientationDocumentId: z.uuid(),
    worlds: z.array(worldPackageReferenceSchema).max(8),
    rules: rulePackageReferenceSchema,
    entries: z.array(preparedStartEntrySchema).min(1).max(512),
    source: z.strictObject({
      format: z.literal('offscreen.start-package-source.v1'),
      startPackageId: z.uuid(),
      authorOperationId: z.uuid(),
      title: z.string().trim().min(1).max(160),
      worlds: z.array(worldPackageReferenceSchema).max(8),
      rules: rulePackageReferenceSchema,
      documents: z
        .array(
          z.strictObject({
            path: logicalDocumentPathSchema,
            kind: startPackageDocumentKindSchema,
            activation: z.enum([
              'initial-canon',
              'private-possibility',
              'executable-obligation',
            ]),
            authority: documentAuthoritySchema,
            visibility: documentVisibilitySchema,
            title: z.string().trim().min(1).max(240).optional(),
            schemaId: z
              .string()
              .regex(/^[a-z0-9.-]+\.v\d+$/)
              .optional(),
          }),
        )
        .min(1)
        .max(512),
    }),
  })
  .superRefine((bundle, context) => {
    if (
      new Set(bundle.entries.map((entry) => entry.documentId)).size !==
      bundle.entries.length
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Start document IDs must be unique',
      });
    }
    if (
      new Set(bundle.entries.map((entry) => entry.path)).size !==
      bundle.entries.length
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Start document paths must be unique',
      });
    }
    if (
      new Set(bundle.worlds.map((world) => world.mount)).size !==
      bundle.worlds.length
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Start world mounts must be unique',
      });
    }
    const orientation = bundle.entries.find(
      (entry) => entry.documentId === bundle.orientationDocumentId,
    );
    if (
      !orientation ||
      orientation.kind !== 'orientation' ||
      orientation.activation !== 'initial-canon'
    ) {
      context.addIssue({
        code: 'custom',
        path: ['orientationDocumentId'],
        message: 'Start package orientation must be initial canon',
      });
    }
    for (const [index, entry] of bundle.entries.entries()) {
      if (
        entry.activation === 'private-possibility' &&
        (entry.kind !== 'private-possibility' ||
          entry.authority !== 'noncanonical' ||
          entry.visibility !== 'storyteller-private')
      ) {
        context.addIssue({
          code: 'custom',
          path: ['entries', index],
          message:
            'Private possibilities must remain noncanonical and Storyteller-private',
        });
      }
      if (
        entry.activation === 'executable-obligation' &&
        (entry.kind !== 'world-obligation' ||
          entry.authority !== 'canon' ||
          !entry.path.endsWith('.json'))
      ) {
        context.addIssue({
          code: 'custom',
          path: ['entries', index],
          message:
            'Executable obligations require canonical typed obligation documents',
        });
      }
      if (
        entry.activation === 'initial-canon' &&
        (entry.kind === 'private-possibility' ||
          entry.kind === 'world-obligation')
      ) {
        context.addIssue({
          code: 'custom',
          path: ['entries', index],
          message:
            'Possibilities and obligations require their explicit activation class',
        });
      }
    }
  });

export type PreparedStartPackage = z.infer<typeof preparedStartPackageSchema>;
