import { z } from 'zod';
import {
  humanTextSchema,
  releaseVersionSchema,
  starterKeySchema,
} from '../shared/document-schema.js';

export const starterTemplatesFormat = 'offscreen.starter-templates.v1';

export const templateCatalogueSchema = z
  .strictObject({
    format: z.literal(starterTemplatesFormat),
    templates: z
      .array(
        z
          .strictObject({
            key: starterKeySchema,
            version: releaseVersionSchema,
            title: humanTextSchema(160),
            summary: humanTextSchema(512),
            file: z.string(),
            suggestedProfileKey: starterKeySchema.optional(),
          })
          .refine((entry) => entry.file === `${entry.key}.md`, {
            message: 'Template file must be <key>.md',
          }),
      )
      .min(1)
      .max(64),
  })
  .refine(
    (value) =>
      new Set(value.templates.map((entry) => entry.key)).size ===
      value.templates.length,
    { message: 'Template keys must be unique' },
  );

export type TemplateCatalogue = z.infer<typeof templateCatalogueSchema>;
