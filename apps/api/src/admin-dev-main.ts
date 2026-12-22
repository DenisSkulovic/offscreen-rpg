/*
 * The API with the local staff routes, for one developer's checkout only. Started by
 * `scripts/dev-actions.sh` when `.env.admin` exists, with `--environment <project>
 * --profile <absolute path>` and `ADMIN_DATABASE_URL`.
 */
import { startApi } from './start-api.js';

await startApi(process.env, {
  openLocalAdmin: async (host) => {
    // Loaded here so that telemetry has started before the database driver is imported.
    const { openLocalAdmin } = await import('./bootstrap/local-admin.js');
    return openLocalAdmin(process.argv.slice(2), host);
  },
  loadLocalInspection: async () => {
    const { createLocalInspection } =
      await import('./bootstrap/local-inspection.js');
    return createLocalInspection();
  },
});
