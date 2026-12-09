/*
 * The release API. It has no inspection routes and refuses to start when either inspection
 * setting is present, even empty. The check runs before anything is imported, so a refused
 * process starts no telemetry and opens no connection.
 */
if (
  process.env.DEV_INSPECTORS !== undefined ||
  process.env.PREVIEW_SUBSCRIBER_REDIS_URL !== undefined
) {
  process.stderr.write('API release inspection configuration refused\n');
  process.exitCode = 1;
} else {
  const { startApi } = await import('./start-api.js');
  await startApi();
}
