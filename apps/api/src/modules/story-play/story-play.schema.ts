import { z } from 'zod';

export const numberParam = z.coerce.number().int().min(1);
export const cursorQuery = z.strictObject({
  cursor: z.string().min(1).max(512).optional(),
  before: z.string().min(1).max(512).optional(),
});
export type CursorQuery = z.infer<typeof cursorQuery>;
