// The API host as `start-api.ts` composes it, for tests that start or drain one.
import { createLogger } from '@offscreen/observability';
import { ApiHostService } from '../../dist/src/host/api-host.service.js';
import { HostTlsClient } from '../../dist/src/config/host-tls.client.js';
import { ProcessEndClient } from '../../dist/src/host/process-end.client.js';
import { ProcessRedisClient } from '../../dist/src/host/redis.client.js';
import { StoryRuntimeService } from '../../dist/src/host/story-runtime/story-runtime.service.js';

export function apiHost({ level = 'silent', flushTelemetry } = {}) {
  const logger = createLogger({ serviceName: 'game-api', level });
  return new ApiHostService(
    logger,
    new StoryRuntimeService(logger),
    new ProcessEndClient(),
    new ProcessRedisClient(),
    new HostTlsClient(),
    flushTelemetry,
  );
}
