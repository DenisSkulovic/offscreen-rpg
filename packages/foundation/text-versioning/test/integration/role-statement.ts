import { Client } from 'pg';
import type { QueryResult, QueryResultRow } from 'pg';

/** The SQLSTATE of a failed statement, on the error or on the driver error it wraps. */
export function sqlState(error: unknown): string | undefined {
  const cause = error instanceof Error ? error.cause : undefined;
  for (const candidate of [cause, error]) {
    if (
      candidate instanceof Error &&
      'code' in candidate &&
      typeof candidate.code === 'string'
    ) {
      return candidate.code;
    }
  }
  return undefined;
}

/** Runs one statement as the role of `url`, over its own connection. */
export async function asRole<Row extends QueryResultRow>(
  url: string,
  text: string,
  params: readonly unknown[] = [],
): Promise<QueryResult<Row>> {
  const client = new Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query<Row>(text, [...params]);
  } finally {
    await client.end();
  }
}
