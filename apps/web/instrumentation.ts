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
