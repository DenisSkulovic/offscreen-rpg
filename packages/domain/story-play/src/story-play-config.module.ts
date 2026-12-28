import { createUsageServices } from '@offscreen/usage/composition';
import { createIllustrationGenerators } from './illustrations/passage-illustration/illustration-generators.module.js';
import {
  deriveModes,
  derivePolicy,
} from './steps/admission/step-admission.rules.js';
import type {
  StoryPlayConfig,
  StoryPlayEnvironment,
} from './story-play-config.types.js';

export { STEP_DEADLINE_MS } from './steps/admission/step-admission.rules.js';

/** The one place the apps' settings become Story Play's configuration. */
export function composeStoryPlayConfig(
  environment: StoryPlayEnvironment,
): StoryPlayConfig {
  const { illustrations, clock, ...given } = environment;
  return {
    ...given,
    usage: createUsageServices(),
    policy: derivePolicy(environment.routes),
    modes: deriveModes(environment.routes),
    ...(illustrations && {
      illustrations: {
        ...illustrations,
        generators: createIllustrationGenerators(environment.deployment),
      },
    }),
    clock: clock ?? (() => new Date()),
  };
}
