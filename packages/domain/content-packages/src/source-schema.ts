import { z } from 'zod';

export const contentHashSchema = z
  .string()
  .regex(/^[0-9a-f]{64}$/, 'Expected a 64-character lowercase SHA-256 hex');

export const logicalDocumentPathSchema = z
  .string()
  .min(1)
  .max(320)
  .refine((value) => !value.startsWith('/') && !value.startsWith('\\'), {
    message: 'Document paths must be relative',
  })
  .refine(
    (value) =>
      !value.includes('\\') &&
      value
        .split('/')
        .every((part) => part !== '' && part !== '.' && part !== '..'),
    { message: 'Document paths must be normalized and cannot traverse' },
  )
  .refine((value) => value.endsWith('.md') || value.endsWith('.json'), {
    message: 'Document paths must identify Markdown or JSON content',
  })
  .refine((value) => !['manifest.json', 'checksums.json'].includes(value), {
    message: 'Document path is reserved for export metadata',
  });

export const documentAuthoritySchema = z.enum([
  'canon',
  'source',
  'derived',
  'attributed',
  'projection',
  'noncanonical',
]);

export const documentVisibilitySchema = z.enum([
  'player-known',
  'storyteller-private',
  'developer-private',
]);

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

export const ruleTopicSchema = z.string().regex(/^[a-z][a-z0-9-]{0,79}$/);

export const worldPackageReferenceSchema = z.strictObject({
  worldId: z.uuid(),
  rootHash: contentHashSchema,
  revision: z.number().int().positive(),
  mount: z.string().regex(/^[a-z][a-z0-9-]{0,79}$/),
});

export const rulePackageReferenceSchema = z.strictObject({
  ruleSetId: z.uuid(),
  rootHash: contentHashSchema,
  revision: z.number().int().positive(),
  engine: z.strictObject({
    adapterId: z.string().regex(/^[a-z][a-z0-9.-]{0,119}$/),
    adapterVersion: z.number().int().positive(),
  }),
});

const markdownSectionSchema = z.strictObject({
  heading: z.string().min(1).max(240),
  level: z.number().int().min(1).max(6),
  line: z.number().int().positive(),
});

const ruleSectionSchema = markdownSectionSchema.extend({
  topics: z.array(ruleTopicSchema).min(1).max(16),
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
  sourceBytes: z.number().int().nonnegative().max(512 * 1024),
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

export const preparedRuleEntrySchema = z.strictObject({
  documentId: z.uuid(),
  revision: z.literal(1),
  path: logicalDocumentPathSchema,
  title: z.string().min(1).max(240),
  body: z.string().max(512 * 1024),
  kind: z.enum(['orientation', 'rule-reference']),
  authority: z.literal('source'),
  visibility: z.literal('player-known'),
  sourceBytes: z.number().int().nonnegative().max(512 * 1024),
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

export type PreparedWorldPackage = z.infer<typeof preparedWorldPackageSchema>;
export type PreparedRulePackage = z.infer<typeof preparedRulePackageSchema>;
export type PreparedStartPackage = z.infer<typeof preparedStartPackageSchema>;