import pg from 'pg';

/** The SQLSTATE of a failed statement, on the error or on the driver error it wraps. */
export function sqlState(error) {
  for (const candidate of [error?.cause, error]) {
    if (typeof candidate?.code === 'string') {
      return candidate.code;
    }
  }
  return undefined;
}

/** Runs one statement as the role of `url`, over its own connection. */
export async function asRole(url, text, params = []) {
  const client = new pg.Client({ connectionString: url });
  await client.connect();
  try {
    return await client.query(text, params);
  } finally {
    await client.end();
  }
}
