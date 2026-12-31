import { SourceFileClient } from './source-files/source-file.client.js';
import { StarterReleaseService } from './starter-release/starter-release.service.js';
import type { SetupCheck } from './starter-release/starter-release.types.js';

export interface StoryStarterServices {
  readonly starterReleases: StarterReleaseService;
}

/** Creates the services of Story Starters, once per process. */
export function createStoryStarterServices(
  checkSetup: SetupCheck,
): StoryStarterServices {
  return {
    starterReleases: new StarterReleaseService(
      new SourceFileClient(),
      checkSetup,
    ),
  };
}
