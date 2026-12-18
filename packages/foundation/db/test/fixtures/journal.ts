import { readFileSync } from 'node:fs';
import { z } from 'zod';

const journalSchema = z.looseObject({ entries: z.array(z.unknown()) });

/** The drizzle migration journal at `path`, keeping every field it holds. */
export function readJournal(path: string) {
  return journalSchema.parse(JSON.parse(readFileSync(path, 'utf8')));
}
