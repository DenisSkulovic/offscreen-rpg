import { createImageGenerator } from '@offscreen/images';
import { createUsageServices } from '@offscreen/usage/composition';
import {
  deriveModes,
  derivePolicy,
} from './steps/admission/step-admission.rules.js';
import type {
  StoryPlayConfig,
  StoryPlayEnvironment,
} from './story-play-config.types.js';

export {
  ATTEMPT_EXECUTION_MS,
  STEP_DEADLINE_MS,
} from './steps/admission/step-admission.rules.js';

/** SP-211: development offers a scripted generator for the scripted mode; live illustrations are disabled. */
function illustrationGenerators(
  deployment: StoryPlayEnvironment['deployment'],
): NonNullable<StoryPlayConfig['illustrations']>['generators'] {
  return deployment === 'development'
    ? {
        scripted: createImageGenerator({
          kind: 'scripted',
          model: 'scripted/image',
          unitPriceMicrousd: 40_000,
          script: {
            submit: 'accept',
            delayMs: 500,
            result: 'success',
            image: 'valid',
            costUsd: '0.03',
          },
        }),
      }
    : {};
}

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
        generators: illustrationGenerators(environment.deployment),
      },
    }),
    clock: clock ?? (() => new Date()),
  };
}
