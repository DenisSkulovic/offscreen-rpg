import { createHash } from 'node:crypto';
import { z } from 'zod';

/** The member row position: its `created_at` text as PostgreSQL returned it, and the story. */
export interface Position {
  readonly createdAt: string;
  readonly storyId: string;
}

const positionSchema = z.tuple([
  z.string(),
  z
    .string()
    .regex(
      /^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01]) ([01]\d|2[0-3]):[0-5]\d:[0-5]\d(\.\d{1,6})?[+-]\d{2}(:\d{2})?$/,
    )
    // A day the month does not have would reach PostgreSQL as an error.
    .refine((value) => {
      const date = value.slice(0, 10);
      const parsed = new Date(`${date}T00:00:00Z`);
      return (
        !Number.isNaN(parsed.getTime()) && parsed.toISOString().startsWith(date)
      );
    }),
  z.uuid(),
]);

const bindCursor = (userId: string): string =>
  createHash('sha256').update(userId).digest('hex').slice(0, 16);

export function encodeStoryCursor(userId: string, position: Position): string {
  return Buffer.from(
    JSON.stringify([bindCursor(userId), position.createdAt, position.storyId]),
    'utf8',
  ).toString('base64url');
}

/** `undefined` for any malformed cursor and for a cursor issued to another actor. */
export function decodeStoryCursor(
  userId: string,
  cursor: string,
): Position | undefined {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  const parsed = positionSchema.safeParse(value);
  if (!parsed.success || parsed.data[0] !== bindCursor(userId)) {
    return undefined;
  }
  return { createdAt: parsed.data[1], storyId: parsed.data[2] };
}
