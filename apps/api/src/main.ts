/* The release API: no inspection and no staff routes, whatever the environment says. */
import { startReleaseApi } from './start-release-api.js';

await startReleaseApi(process.env);
