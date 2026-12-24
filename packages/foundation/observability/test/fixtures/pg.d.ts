// The part of `pg` the tests use: this package has no declarations of `pg`.
declare module 'pg' {
  interface PoolOptions {
    readonly connectionString?: string;
    readonly max?: number;
  }
  interface Queries {
    query(
      text: string,
      values?: readonly unknown[],
    ): Promise<{ readonly rows: readonly Record<string, unknown>[] }>;
  }
  interface PoolClient extends Queries {
    release(): void;
  }
  interface Pool extends Queries {
    readonly totalCount: number;
    readonly idleCount: number;
    readonly waitingCount: number;
    readonly options: PoolOptions;
    readonly ended: boolean;
    connect(): Promise<PoolClient>;
    end(): Promise<void>;
  }
  const pg: { Pool: new (options: PoolOptions) => Pool };
  export = pg;
}
