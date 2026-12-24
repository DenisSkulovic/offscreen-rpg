// The API host as `start-api.ts` composes it, for tests that start or drain one.
import { createLogger } from '@offscreen/observability';
import { ApiHostService } from '../../src/host/api-host.service.js';
import { HostTlsClient } from '../../src/config/host-tls.client.js';
import { ProcessEndClient } from '../../src/host/process-end.client.js';
import { ProcessRedisClient } from '../../src/host/redis.client.js';
import { StoryRuntimeService } from '../../src/host/story-runtime/story-runtime.service.js';

export function apiHost(): ApiHostService {
  const logger = createLogger({ serviceName: 'game-api', level: 'silent' });
  return new ApiHostService(
    logger,
    new StoryRuntimeService(logger),
    new ProcessEndClient(),
    new ProcessRedisClient(),
    new HostTlsClient(),
    () => Promise.resolve(),
  );
}
