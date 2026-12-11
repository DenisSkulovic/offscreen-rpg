// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { register } from '../../instrumentation';

const startTelemetry = vi.fn();
const config = { enabled: false, endpoint: undefined, deployment: undefined };

vi.mock('@offscreen/observability/startup', () => ({
  startTelemetry: (options: unknown) => startTelemetry(options),
}));
vi.mock('@offscreen/observability/config', () => ({
  readTelemetryConfig: () => config,
}));

describe('telemetry enrollment', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([false, true])(
    'WEB-39 enrolls the Node server as game-web with export enabled=%s as configured',
    async (enabled) => {
      vi.stubEnv('NEXT_RUNTIME', 'nodejs');
      config.enabled = enabled;
      await register();
      expect(startTelemetry).toHaveBeenCalledWith(
        expect.objectContaining({ serviceName: 'game-web', enabled }),
      );
    },
  );
});
