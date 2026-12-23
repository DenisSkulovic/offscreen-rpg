// The part of `pg` the pool metric specs use: this package has no declarations of `pg`.
declare module 'pg' {
  interface PoolOptions {
    readonly connectionString?: string;
    readonly max?: number;
  }
  interface Pool {
    readonly totalCount: number;
    readonly idleCount: number;
    readonly waitingCount: number;
    readonly options: PoolOptions;
    readonly ended: boolean;
    end(): Promise<void>;
  }
  const pg: { Pool: new (options: PoolOptions) => Pool };
  export = pg;
}
