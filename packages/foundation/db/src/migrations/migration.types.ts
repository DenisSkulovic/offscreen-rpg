export interface MigrationTarget {
  /** Migrator login URL. Never the runtime or owner credential. */
  readonly connectionString: string;
  readonly expectedDatabase: string;
  readonly expectedRole: string;
}

/** One row of `drizzle.__drizzle_migrations`; `created_at` is a bigint, so it arrives as text. */
export interface LedgerRow {
  readonly hash: unknown;
  readonly created_at: unknown;
}
