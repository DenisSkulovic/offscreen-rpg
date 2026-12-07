import { z } from 'zod';

export const starterTemplatesFormat = 'offscreen.starter-templates.v1';
export const maximumTemplateTextUnits = 24_000;

const keySchema = z.string().regex(/^[a-z0-9-]{1,64}$/);

export const templateCatalogueSchema = z
  .strictObject({
    format: z.literal(starterTemplatesFormat),
    templates: z
      .array(
        z
          .strictObject({
            key: keySchema,
            version: z.number().int().positive(),
            title: z.string().min(1).max(160),
            summary: z.string().min(1).max(512),
            file: z.string(),
            suggestedProfileKey: keySchema.optional(),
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
