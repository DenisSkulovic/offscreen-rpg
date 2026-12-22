import { usageOf } from '@offscreen/usage/composition';
import { AttemptAdmissionService } from './admitting-an-attempt/attempt-admission.service.js';
import { AttemptLaunchService } from './admitting-an-attempt/attempt-launch.service.js';
import { AttemptRepository } from './admitting-an-attempt/attempt.repository.js';
import { SpendingService } from './spending/spending.service.js';
import { StartStoryService } from './starting-a-story/start-story.service.js';
import { StoryOpeningRepository } from './starting-a-story/story-opening.repository.js';
import type { StoryPlayConfig } from './story-play-config.types.js';

export interface StoryPlayServices {
  readonly startStory: StartStoryService;
  // Given out only until `choose` and `retry` are services that receive these themselves.
  readonly spending: SpendingService;
  readonly attempts: AttemptAdmissionService;
  readonly launcher: AttemptLaunchService;
}

/** Creates Story Play's services and connects them, once per process. */
export function createStoryPlayServices(
  config: StoryPlayConfig,
): StoryPlayServices {
  const spending = new SpendingService(config.db, usageOf(config));
  const attempts = new AttemptAdmissionService(
    spending,
    new AttemptRepository(),
    {
      policy: config.policy,
      routes: config.routes,
      modes: config.modes,
      deployment: config.deployment,
    },
    config.clock,
  );
  const launcher = new AttemptLaunchService(
    (attemptId) => config.startAttempt(attemptId),
    (storyId) => config.notify(storyId),
  );
  const startStory = new StartStoryService(
    spending,
    new StoryOpeningRepository(),
    attempts,
    launcher,
  );
  return { startStory, spending, attempts, launcher };
}
