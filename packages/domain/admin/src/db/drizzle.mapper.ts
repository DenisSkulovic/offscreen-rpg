import { sql } from 'drizzle-orm';

/** The values as one bound PostgreSQL array. */
export const toSqlArray = (values: readonly string[]) =>
  sql`ARRAY[${sql.join(
    values.map((value) => sql`${value}`),
    sql`, `,
  )}]`;
