/**
 * Next calls `register` once per server process, before it serves a request. The Node-only
 * startup lives in its own module so that the Edge compilation never sees it (Next.js guide:
 * importing runtime-specific code).
 */
export async function register() {
  if (
    process.env.NEXT_RUNTIME === 'nodejs' &&
    process.env.NEXT_PHASE !== 'phase-production-build'
  ) {
    const { registerNodeServer } = await import('./instrumentation-node');
    await registerNodeServer();
  }
}

/** Next reports each error it handles while serving a request (WEB-42, WEB-43). */
export async function onRequestError(error: unknown) {
  if (process.env.NEXT_RUNTIME === 'nodejs') {
    const { recordRequestError } =
      await import('./src/server/request-telemetry');
    recordRequestError(error);
  }
}
