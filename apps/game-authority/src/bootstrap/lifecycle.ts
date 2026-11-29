type Closable = { close(): Promise<void> };
export type CustodyResource = 'server' | 'database';

function safeReport(
  report: (resource: CustodyResource, error: unknown) => void,
  resource: CustodyResource,
  error: unknown,
) {
  try {
    report(resource, error);
  } catch {
    // reporting must never replace the primary failure
  }
}

export async function startAuthorityWithCustody<S extends Closable>(input: {
  database: Closable;
  start: () => Promise<S>;
  reportCleanup: (resource: CustodyResource, error: unknown) => void;
}): Promise<{ server: S; stop: () => Promise<void> }> {
  let server: S;
  try {
    server = await (async () => input.start())();
  } catch (error) {
    try {
      await input.database.close();
    } catch (closeError) {
      safeReport(input.reportCleanup, 'database', closeError);
    }
    throw error;
  }
  let stopPromise: Promise<void> | undefined;
  const stop = () => {
    stopPromise ??= (async () => {
      let failed = false;
      let first: unknown;
      try {
        await server.close();
      } catch (error) {
        failed = true;
        first = error;
        safeReport(input.reportCleanup, 'server', error);
      }
      try {
        await input.database.close();
      } catch (error) {
        if (failed) safeReport(input.reportCleanup, 'database', error);
        else {
          failed = true;
          first = error;
        }
      }
      if (failed) throw first;
    })();
    return stopPromise;
  };
  return { server, stop };
}
