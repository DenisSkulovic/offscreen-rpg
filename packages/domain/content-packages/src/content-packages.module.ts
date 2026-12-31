import { SourceFileClient } from './source-files/source-file.client.js';
import { StarterReleaseService } from './starter-release/starter-release.service.js';
import type { SetupCheck } from './starter-release/starter-release.types.js';

export interface ContentPackageServices {
  readonly starterReleases: StarterReleaseService;
}

/** Creates the services of Content Packages, once per process. */
export function createContentPackageServices(
  checkSetup: SetupCheck,
): ContentPackageServices {
  return {
    starterReleases: new StarterReleaseService(
      new SourceFileClient(),
      checkSetup,
    ),
  };
}
