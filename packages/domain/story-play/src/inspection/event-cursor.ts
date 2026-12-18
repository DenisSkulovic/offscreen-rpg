import { z } from 'zod';

export interface EventPosition {
  readonly step: number;
  readonly effect: number;
}

const ordinal = z.int().min(0);
const cursorSchema = z.tuple([z.uuid(), z.uuid(), ordinal, ordinal]);

export const encodeEventCursor = (
  storyId: string,
  attemptId: string,
  at: EventPosition,
): string =>
  Buffer.from(
    JSON.stringify([storyId, attemptId, at.step, at.effect]),
    'utf8',
  ).toString('base64url');

/** `undefined` for a malformed cursor and for one of another story or attempt. */
export function decodeEventCursor(
  storyId: string,
  attemptId: string,
  cursor: string,
): EventPosition | undefined {
  let value: unknown;
  try {
    value = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
  } catch {
    return undefined;
  }
  const parsed = cursorSchema.safeParse(value);
  if (!parsed.success) {
    return undefined;
  }
  const [story, attempt, step, effect] = parsed.data;
  return story === storyId && attempt === attemptId
    ? { step, effect }
    : undefined;
}
