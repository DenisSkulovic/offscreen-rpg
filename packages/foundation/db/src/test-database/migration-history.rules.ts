import { createHash } from 'node:crypto';
import { z } from 'zod';

/** The text of each file of a history, by its name in the folder. */
export type MigrationHistory = Readonly<Record<string, string>>;

const journalSchema = z.looseObject({
  entries: z.array(z.looseObject({ tag: z.string() })),
});

/** The journal through the migration tagged `upTo`, or whole, and the tags it then holds. */
export function cutJournal(
  journal: string,
  upTo?: string,
): { readonly text: string; readonly tags: readonly string[] } {
  const { entries, ...rest } = journalSchema.parse(JSON.parse(journal));
  const last = entries.findIndex(({ tag }) => tag === upTo);
  if (upTo !== undefined && last < 0) {
    throw new Error(`The history has no migration ${upTo}`);
  }
  const kept = upTo === undefined ? entries : entries.slice(0, last + 1);
  return {
    text: JSON.stringify({ ...rest, entries: kept }),
    tags: kept.map(({ tag }) => tag),
  };
}

/** One name for each content, so that an edited history never meets an old template. */
export function nameTemplate(history: MigrationHistory): string {
  const digest = createHash('sha256').update(JSON.stringify(history));
  return `test_template_${digest.digest('hex').slice(0, 16)}`;
}
