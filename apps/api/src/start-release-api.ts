/** The one startup, imported only when the entry may start. */
const loadStart = () => import('./start-api.js');

/*
 * The release API has no inspection routes and refuses to start when either inspection
 * setting is present, even empty. The check runs before anything is imported, so a refused
 * process starts no telemetry and opens no connection.
 */
export async function startReleaseApi(
  env: Record<string, string | undefined>,
  /** Replaced only by tests. */
  load: () => Promise<
    Pick<Awaited<ReturnType<typeof loadStart>>, 'startApi'>
  > = loadStart,
): Promise<void> {
  if (
    env.DEV_INSPECTORS !== undefined ||
    env.PREVIEW_SUBSCRIBER_REDIS_URL !== undefined
  ) {
    process.stderr.write('API release inspection configuration refused\n');
    process.exitCode = 1;
    return;
  }
  const { startApi } = await load();
  await startApi(env);
}
