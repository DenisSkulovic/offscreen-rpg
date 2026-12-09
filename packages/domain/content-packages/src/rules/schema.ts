import { z } from 'zod';
import {
  contentHashSchema,
  logicalDocumentPathSchema,
  markdownSectionSchema,
} from '../shared/document-schema.js';

export const ruleTopicSchema = z.string().regex(/^[a-z][a-z0-9-]{0,79}$/);

export const rulePackageReferenceSchema = z.strictObject({
  ruleSetId: z.uuid(),
  rootHash: contentHashSchema,
  revision: z.number().int().positive(),
  engine: z.strictObject({
    adapterId: z.string().regex(/^[a-z][a-z0-9.-]{0,119}$/),
    adapterVersion: z.number().int().positive(),
  }),
});

const ruleSectionSchema = markdownSectionSchema.extend({
  topics: z.array(ruleTopicSchema).min(1).max(16),
});

export const preparedRuleEntrySchema = z.strictObject({
  documentId: z.uuid(),
  revision: z.literal(1),
  path: logicalDocumentPathSchema,
  title: z.string().min(1).max(240),
  body: z.string().max(512 * 1024),
  kind: z.enum(['orientation', 'rule-reference']),
  authority: z.literal('source'),
  visibility: z.literal('player-known'),
  sourceBytes: z
    .number()
    .int()
    .nonnegative()
    .max(512 * 1024),
  topics: z.array(ruleTopicSchema).min(1).max(32),
  sections: z.array(ruleSectionSchema).max(256),
});

export const preparedRulePackageSchema = z
  .strictObject({
    format: z.literal('offscreen.prepared-rule-package.v1'),
    ruleSetId: z.uuid(),
    title: z.string().trim().min(1).max(160),
    authorOperationId: z.uuid(),
    orientationDocumentId: z.uuid(),
    engine: z.strictObject({
      adapterId: z.string().regex(/^[a-z][a-z0-9.-]{0,119}$/),
      adapterVersion: z.number().int().positive(),
    }),
    license: z.strictObject({
      name: z.string().trim().min(1).max(200),
      source: z.url(),
      attribution: z.string().trim().min(1).max(500),
    }),
    entries: z.array(preparedRuleEntrySchema).min(1).max(4096),
  })
  .superRefine((bundle, context) => {
    if (
      new Set(bundle.entries.map((entry) => entry.documentId)).size !==
      bundle.entries.length
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Rule document IDs must be unique',
      });
    }
    if (
      new Set(bundle.entries.map((entry) => entry.path)).size !==
      bundle.entries.length
    ) {
      context.addIssue({
        code: 'custom',
        message: 'Rule document paths must be unique',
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
          'Rule package orientation must reference an orientation document',
      });
    } else if (orientation.sourceBytes > 16 * 1024) {
      context.addIssue({
        code: 'custom',
        path: ['orientationDocumentId'],
        message:
          'Rule package orientation must remain a compact navigation aid',
      });
    }
  });

export type PreparedRulePackage = z.infer<typeof preparedRulePackageSchema>;
