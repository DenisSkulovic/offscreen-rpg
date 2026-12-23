import { z } from 'zod';
import { titleSchema } from '../../collections/collection.schema.js';

export const managerSchema = z.strictObject({
  scopeId: z.string().min(1).max(256),
  actorId: z.string().min(1).max(256),
});
export const createManagedSchema = z.strictObject({
  operationId: z.uuid(),
  title: titleSchema,
});
export const exactBaseSchema = z
  .object({ baseEdition: z.number().int().min(0) })
  .loose();
