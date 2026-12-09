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

export const markdownSectionSchema = z.strictObject({
  heading: z.string().min(1).max(240),
  level: z.number().int().min(1).max(6),
  line: z.number().int().positive(),
});
