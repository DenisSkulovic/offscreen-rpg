import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { z } from 'zod';

/** One statement of the application, with the values it was first sent with. */
export interface Recorded {
  readonly text: string;
  readonly values: readonly (string | null)[];
}

const lineSchema = z.object({
  user: z.string().optional(),
  message: z.string().optional(),
  detail: z.string().optional(),
});
const PARAMETER = /\$\d+ = (NULL|'(?:[^']|'')*')/g;

/** Reads a `jsonlog` of `log_statement=all`: each shape of statement the application's login sent. */
export async function readRecorded(path: string): Promise<readonly Recorded[]> {
  const shapes = new Map<string, Recorded>();
  const lines = createInterface({ input: createReadStream(path) });
  for await (const line of lines) {
    const entry = lineSchema.parse(JSON.parse(line));
    const text = /^(?:statement|execute [^:]*): (.*)$/s.exec(
      entry.message ?? '',
    )?.[1];
    // A plain insert needs no proof of its plan (integration testing, "The plan of a query").
    if (entry.user !== 'game_runtime' || text === undefined || !isRead(text)) {
      continue;
    }
    const values = [...(entry.detail ?? '').matchAll(PARAMETER)].map(
      ([, value = '']) =>
        value === 'NULL' ? null : value.slice(1, -1).replaceAll("''", "'"),
    );
    const shape = text
      .trim()
      .replaceAll(/\s+/g, ' ')
      .replaceAll(/\$\d+/g, '$')
      .replaceAll(/\$(?:, \$)+/g, '$');
    const known = shapes.get(shape);
    // The largest page a test asked for says the most.
    if (known === undefined || largest(values) > largest(known.values)) {
      shapes.set(shape, { text, values });
    }
  }
  return [...shapes.values()];
}

function isRead(text: string): boolean {
  return (
    (/^\s*(?:select|with|update|delete)\b/i.test(text) ||
      /^\s*insert\b.*\bselect\b/is.test(text)) &&
    !/\b(?:pg_\w+|information_schema)\b/i.test(text)
  );
}

function largest(values: readonly (string | null)[]): number {
  return Math.max(
    0,
    ...values.map(Number).filter((n) => Number.isInteger(n) && n <= 1000),
  );
}
