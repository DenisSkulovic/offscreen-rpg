import { z } from 'zod';
import { starterKeySchema } from '../descriptors/descriptor.schema.js';
import { humanTextSchema } from '../descriptors/descriptor.rules.js';

const starterTemplatesFormat = 'offscreen.starter-templates.v1';

export const templateCatalogueSchema = z
  .strictObject({
    format: z.literal(starterTemplatesFormat),
    templates: z
      .array(
        z
          .strictObject({
            key: starterKeySchema,
            title: humanTextSchema(160),
            summary: humanTextSchema(512),
            file: z.string(),
            /** The key of a built-in Storyteller, which has the form of a starter's key. */
            storyteller: starterKeySchema.optional(),
            /** Each document's text is the file `templates/<key>/<path>`. */
            setup: z
              .strictObject({
                documents: z.array(z.strictObject({ path: z.string() })),
                atHand: z.array(z.string()),
              })
              .optional(),
          })
          .refine((entry) => entry.file === `${entry.key}.md`, {
            error: 'Template file must be <key>.md',
          }),
      )
      .min(1)
      .max(64),
  })
  .superRefine(({ templates }, context) => {
    const keys = templates.map((entry) => entry.key);
    for (const key of new Set(keys.filter((k, i) => keys.indexOf(k) !== i))) {
      context.addIssue({
        code: 'custom',
        message: `Template key stands twice: ${key}`,
      });
    }
  });

export type TemplateCatalogue = z.infer<typeof templateCatalogueSchema>;
