// What the operator's actions use of Usage's administration and of the migrator's database, described
// without importing either.

type Mode = 'scripted' | 'live';
type Window = 'lifetime' | 'day';
export interface Scope {
  readonly source: string | null;
  readonly provider: string | null;
  readonly item: string | null;
}
type Row = Readonly<Record<string, unknown>>;

/** What the actions use of a database transaction. */
export interface OperatorTransaction {
  execute(statement: string): Promise<{ readonly rows: readonly Row[] }>;
}

/** What the actions use of the migrator's database. */
export interface OperatorDatabase extends OperatorTransaction {
  readonly $client: {
    query(
      statement: string,
      values: unknown[],
    ): Promise<{ readonly rows: readonly Row[] }>;
  };
}

export interface Limit {
  readonly mode: Mode;
  readonly accountId: string | null;
  readonly window: Window;
  readonly amountMicrousd: bigint;
}
export interface Actor {
  readonly operatorId: string;
  readonly reason: string;
}
export interface LimitChange extends Limit, Actor {
  readonly changeId: string;
  readonly expectedVersion: number | null;
  readonly scope: Scope;
}
interface Refused {
  readonly kind: 'refused';
  readonly code: string;
}

/**
 * What the actions use of `@offscreen/usage/administration`. This folder may not import that entry, so
 * it is described here; `usage-database.ts` passes the real services, which the compiler compares.
 */
export interface UsageAdministration {
  readonly finance: {
    financeTransaction<T>(
      db: OperatorDatabase,
      payer: 'nobody',
      body: (tx: OperatorTransaction, fin: unknown) => Promise<T>,
    ): Promise<
      | { readonly kind: 'committed'; readonly value: T }
      | { readonly kind: 'conflict' | 'commit_unknown' }
      | Refused
    >;
  };
  readonly accounts: {
    createAccount(
      tx: OperatorTransaction,
      fin: unknown,
      userId: string,
    ): Promise<
      { readonly kind: 'account'; readonly accountId: string } | Refused
    >;
  };
  readonly limits: {
    setLimit(
      tx: OperatorTransaction,
      fin: unknown,
      change: LimitChange,
    ): Promise<
      { readonly kind: 'set' | 'retired' | 'existing' | 'conflict' } | Refused
    >;
  };
  readonly reports: {
    readPlatformLimits(
      db: OperatorTransaction,
      input: { readonly mode: Mode },
    ): Promise<{
      readonly limits: readonly {
        readonly scope: Scope;
        readonly window: string;
        readonly limitMicrousd: bigint;
      }[];
    }>;
    readAccountUsage(
      db: OperatorDatabase,
      input: { readonly userId: string; readonly mode: Mode },
    ): Promise<{ readonly kind: 'account' | 'account_missing' }>;
  };
}
