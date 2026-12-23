import { z } from 'zod';

/** The stored tree of a skill version, checked as it is read. */
export const skillTreeSchema = z.object({
  entries: z.record(
    z.string(),
    z.object({
      blobHash: z.string(),
      size: z.number(),
      mimeType: z.string().exactOptional(),
      encoding: z.enum(['utf-8', 'base64']).exactOptional(),
    }),
  ),
});
