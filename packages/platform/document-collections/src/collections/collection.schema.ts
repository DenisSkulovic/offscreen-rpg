import { z } from 'zod';
import { GRANT_ROLES } from '../db/index.js';
import { isTitleWithinBounds } from './title.rules.js';

/** Input shapes of the collection and grant commands. */
export const titleSchema = z
  .string()
  .refine((title) => isTitleWithinBounds(title) && !title.includes('\0'), {
    error: 'title must be 1..200 characters without NUL',
  });
const userIdSchema = z.string().min(1).max(256);
const grantRoleSchema = z.enum(GRANT_ROLES);

export const createCollectionSchema = z.strictObject({
  operationId: z.uuid(),
  title: titleSchema,
});
export const setGrantRoleSchema = z.strictObject({
  collectionId: z.uuid(),
  operationId: z.uuid(),
  userId: userIdSchema,
  role: grantRoleSchema,
});
export const revokeGrantSchema = z.strictObject({
  collectionId: z.uuid(),
  operationId: z.uuid(),
  userId: userIdSchema,
});

export const lifecycleSchema = z.strictObject({
  collectionId: z.uuid(),
  operationId: z.uuid(),
});
