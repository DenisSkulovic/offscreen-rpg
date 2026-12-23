/*
 * The API with the local staff routes, for one developer's checkout only. Started by
 * `scripts/dev-actions.sh` when `.env.admin` exists, with `--environment <project>
 * --profile <absolute path>` and `ADMIN_DATABASE_URL`.
 */
import { startApi } from './start-api.js';

await startApi(process.env, {
  openLocalAdmin: async (host) => {
    // Loaded here so that telemetry has started before the database driver is imported.
    const { LocalAdminService } =
      await import('./host/local-admin/local-admin.service.js');
    return new LocalAdminService().open(process.argv.slice(2), host);
  },
  loadLocalInspection: async () => {
    const { createLocalInspection } =
      await import('./host/local-inspection.module.js');
    return createLocalInspection();
  },
  loadDescription: async () => {
    const { OpenApiDocumentClient } =
      await import('./openapi/openapi-document.client.js');
    const description = new OpenApiDocumentClient();
    return (app) => {
      description.serve(app);
    };
  },
});
