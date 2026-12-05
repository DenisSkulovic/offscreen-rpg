import type { Database } from '@offscreen/db';

/** The native Drizzle client and one of its transactions; no wrapper. */
export type Db = Database['db'];
export type Tx = Parameters<Parameters<Db['transaction']>[0]>[0];
export type Executor = Db | Tx;
