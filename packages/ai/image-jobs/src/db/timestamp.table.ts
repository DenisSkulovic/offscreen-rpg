import { timestamp } from 'drizzle-orm/pg-core';

/** A time with its zone, as an ISO string. */
export const ts = (name: string) =>
  timestamp(name, { withTimezone: true, mode: 'string' });
