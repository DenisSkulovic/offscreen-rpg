import { z } from 'zod';
import { GRANT_ROLES } from '../db/tables.js';

/** Pure input validation for collection and grant commands. */
export const titleSchema = z
  .string()
  .refine((title) => titleWithinBounds(title) && !title.includes('\0'), {
    error: 'title must be 1..200 characters without NUL',
  });
export const userIdSchema = z.string().min(1).max(256);
export const grantRoleSchema = z.enum(GRANT_ROLES);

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

export type CreateCollectionInput = z.infer<typeof createCollectionSchema>;
export type SetGrantRoleInput = z.infer<typeof setGrantRoleSchema>;
export type RevokeGrantInput = z.infer<typeof revokeGrantSchema>;

/** Titles are bounded in characters, matching the table CHECK (`char_length`). */
export function titleWithinBounds(title: string): boolean {
  const length = Array.from(title).length;
  return length >= 1 && length <= 200;
}

export interface InvalidInput {
  readonly kind: 'invalid-input';
  readonly issues: readonly string[];
}

export function invalidInput(error: z.ZodError): InvalidInput {
  return {
    kind: 'invalid-input',
    issues: error.issues.map(
      (issue) => `${issue.path.join('.') || '(input)'}: ${issue.message}`,
    ),
  };
}
