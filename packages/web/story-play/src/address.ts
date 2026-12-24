import { z } from 'zod';

const passageNumberSchema = z.coerce.number().int().min(1);

/** The passage a page's address names, or null when that part of it is no passage number. */
export function readPassageNumber(part: string): number | null {
  return passageNumberSchema.safeParse(part).data ?? null;
}

/** The place of a passage in the journal, so that leaving its page returns there. */
export const journalEntryId = (number: number) => `entry-${String(number)}`;
