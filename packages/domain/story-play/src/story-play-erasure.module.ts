// The erasure of a story for a process that has only the database (SP-492).
import { createUsageServices } from '@offscreen/usage/composition';
import type { StoryErasureService } from './erasure/story-erasure.service.js';
import { createAttempts } from './story-play-attempts.module.js';
import type { StoryPlayConfig } from './story-play-config.types.js';
import { createErasure, createSharedServices } from './story-play.module.js';
import { StoryHostClient } from './story/story-host.client.js';
import type { StoryHost } from './story/story-host.types.js';

/** A host that hears nothing and starts nothing. */
const silentHost: StoryHost = {
  notify: () => undefined,
  startAttempt: () => Promise.reject(new Error('an erasure starts no attempt')),
};

/** The erasure of SP-130 with none of what writing needs: nothing is sent, started or traced. */
export function createStoryErasure(
  environment: Pick<StoryPlayConfig, 'db' | 'logger' | 'closures'>,
  usage = createUsageServices(),
): Pick<StoryErasureService, 'erase'> {
  const config = {
    ...environment,
    usage,
    clock: () => new Date(),
    cacheBuiltinStorytellers: false,
  };
  const shared = createSharedServices(config);
  const host = new StoryHostClient(silentHost, []);
  const { attempts } = createAttempts(config, shared, host);
  return createErasure(shared, { attempts, host });
}
