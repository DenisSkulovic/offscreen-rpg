/*
 * The API with the development inspection routes, for a local checkout only. The routes
 * still exist only when `OFFSCREEN_DEPLOYMENT=development-poc`. Not in the release image.
 */
import { startApi } from './start-api.js';

await startApi(process.env, {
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
