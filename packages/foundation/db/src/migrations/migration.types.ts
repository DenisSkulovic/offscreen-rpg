export interface MigrationTarget {
  /** Migrator login URL. Never the runtime or owner credential. */
  connectionString: string;
  expectedDatabase: string;
  expectedRole: string;
}

/** One row of `drizzle.__drizzle_migrations`; `created_at` is a bigint, so it arrives as text. */
export interface LedgerRow {
  hash: unknown;
  created_at: unknown;
}
