// @vitest-environment node
import { InvalidTelemetryConfigError } from '@offscreen/observability/config';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerNodeServer } from './instrumentation-node';

const startTelemetry = vi.fn<(options: unknown) => unknown>();
const fatal = vi.fn();
const createLogger = vi.fn<(options: unknown) => unknown>(() => ({
  fatal,
  error: vi.fn(),
}));
const config = {
  level: 'info',
  enabled: false,
  endpoint: undefined,
  deployment: undefined,
};
let configError: Error | undefined;

const limitRequestBodies = vi.fn();

vi.mock('./src/server/request-body-limit', () => ({
  limitRequestBodies: () => {
    limitRequestBodies();
  },
}));
vi.mock('@offscreen/observability', () => ({
  createLogger: (options: unknown) => createLogger(options),
}));
vi.mock('@offscreen/observability/startup', () => ({
  startTelemetry: (options: unknown) => startTelemetry(options),
}));
vi.mock('@offscreen/observability/config', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readTelemetryConfig: () => {
    if (configError) {
      throw configError;
    }
    return config;
  },
}));

describe('Node server startup', () => {
  beforeEach(() => {
    configError = undefined;
    vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
    // The process hooks are proven on the built server (test/server); keep them off this runner.
    vi.spyOn(process, 'prependListener').mockReturnValue(process);
    vi.spyOn(process, 'once').mockReturnValue(process);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('WEB-90 refuses long bodies before it starts anything else', async () => {
    vi.stubEnv('NODE_ENV', 'production');

    await registerNodeServer();

    expect(limitRequestBodies.mock.invocationCallOrder[0]).toBeLessThan(
      startTelemetry.mock.invocationCallOrder[0] ?? 0,
    );
  });

  it.each([false, true])(
    'WEB-39 enrolls the Node server as game-web with export enabled=%s as configured',
    async (enabled) => {
      config.enabled = enabled;
      await registerNodeServer();
      expect(startTelemetry).toHaveBeenCalledWith(
        expect.objectContaining({ serviceName: 'game-web', enabled }),
      );
    },
  );

  it('WEB-7 refuses to start with each invalid setting named and no value', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'http://evil.example:3001');
    configError = new InvalidTelemetryConfigError([
      'OTEL_EXPORTER_OTLP_ENDPOINT',
      'LOG_LEVEL',
    ]);
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('exit');
    });
    await expect(registerNodeServer()).rejects.toThrow('exit');
    expect(exit).toHaveBeenCalledWith(1);
    expect(fatal).toHaveBeenCalledWith(
      {
        invalid: [
          'API_INTERNAL_URL',
          'OTEL_EXPORTER_OTLP_ENDPOINT',
          'LOG_LEVEL',
        ],
      },
      'web startup refused',
    );
    expect(JSON.stringify(fatal.mock.calls)).not.toContain('evil.example');
    expect(startTelemetry).not.toHaveBeenCalled();
  });

  it('WEB-74 the loggers write from the level that LOG_LEVEL names', async () => {
    config.level = 'warn';
    await registerNodeServer();
    expect(createLogger).toHaveBeenCalledWith(
      expect.objectContaining({ level: 'warn' }),
    );
  });
});
