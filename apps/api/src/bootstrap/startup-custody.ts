export type StartupResource = 'app' | 'cache' | 'database';

interface Closable {
  close(): Promise<void>;
}

export interface StartupCustodyOptions<C extends Closable, A extends Closable> {
  database: Closable;
  createCache: () => Promise<C>;
  createApp: (cache: C, closeCache: () => Promise<void>) => Promise<A>;
  listen: (app: A) => Promise<unknown>;
  /**
   * Optional guard awaited before the actual database close in the fallback
   * path. A guard failure is a cleanup failure and the database stays open.
   */
  beforeDatabaseClose?: () => Promise<void>;
  reportCleanup: (resource: StartupResource, error: unknown) => void;
}

/**
 * Acquires cache, app and listener in order. On any failure the acquired
 * resources are closed app, cache, database; every close is attempted, cleanup
 * failures go to a non-throwing sink and the exact original failure is rethrown.
 */
export async function startApiWithCustody<
  C extends Closable,
  A extends Closable,
>(options: StartupCustodyOptions<C, A>): Promise<A> {
  let app: A | undefined;
  let closeCache: (() => Promise<void>) | undefined;
  try {
    const cache = await options.createCache();
    let cacheClose: Promise<void> | undefined;
    closeCache = () => {
      cacheClose ??= Promise.resolve().then(() => cache.close());
      return cacheClose;
    };
    app = await options.createApp(cache, closeCache);
    await options.listen(app);
    return app;
  } catch (error) {
    const attempt = async (
      resource: StartupResource,
      close: () => Promise<void>,
    ): Promise<void> => {
      try {
        await close();
      } catch (cleanupError) {
        try {
          options.reportCleanup(resource, cleanupError);
        } catch {
          // The cleanup sink must never replace the original startup failure.
        }
      }
    };
    if (app) {
      const acquired = app;
      await attempt('app', () =>
        Promise.resolve().then(() => acquired.close()),
      );
    }
    if (closeCache) {
      await attempt('cache', closeCache);
    }
    await attempt('database', async () => {
      await options.beforeDatabaseClose?.();
      await options.database.close();
    });
    throw error;
  }
}
