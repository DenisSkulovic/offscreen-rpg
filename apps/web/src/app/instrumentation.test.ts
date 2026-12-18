// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { register } from '../../instrumentation';

const startTelemetry = vi.fn<(options: unknown) => unknown>();
const fatal = vi.fn();
const config = { enabled: false, endpoint: undefined, deployment: undefined };
let configError: Error | undefined;

vi.mock('@offscreen/observability', () => ({
  createLogger: () => ({ fatal, error: vi.fn() }),
}));
vi.mock('@offscreen/observability/startup', () => ({
  startTelemetry: (options: unknown) => startTelemetry(options),
}));
vi.mock('@offscreen/observability/config', () => ({
  readTelemetryConfig: () => {
    if (configError) {
      throw configError;
    }
    return config;
  },
}));

describe('server startup', () => {
  beforeEach(() => {
    configError = undefined;
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
    // The process hooks are proven on the built server (test/server); keep them off this runner.
    vi.spyOn(process, 'prependListener').mockReturnValue(process);
    vi.spyOn(process, 'once').mockReturnValue(process);
  });
  afterEach(() => vi.unstubAllEnvs());

  it.each([false, true])(
    'WEB-39 enrolls the Node server as game-web with export enabled=%s as configured',
    async (enabled) => {
      config.enabled = enabled;
      await register();
      expect(startTelemetry).toHaveBeenCalledWith(
        expect.objectContaining({ serviceName: 'game-web', enabled }),
      );
    },
  );

  it('WEB-7 refuses to start with each invalid setting named and no value', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'http://evil.example:3001');
    configError = new Error(
      'Invalid telemetry configuration: OTEL_EXPORTER_OTLP_ENDPOINT, LOG_LEVEL',
    );
    const exit = vi.spyOn(process, 'exit').mockImplementation(() => {
      throw new Error('exit');
    });
    await expect(register()).rejects.toThrow('exit');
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

  it('does nothing while Next builds', async () => {
    vi.stubEnv('NEXT_PHASE', 'phase-production-build');
    vi.stubEnv('API_INTERNAL_URL', '');
    await register();
    expect(startTelemetry).not.toHaveBeenCalled();
    expect(fatal).not.toHaveBeenCalled();
  });
});
