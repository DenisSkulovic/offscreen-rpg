// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { register } from './instrumentation';
// Loaded here, so that no case's time includes loading it.
import './instrumentation-node';

const startTelemetry = vi.fn<(options: unknown) => unknown>();
const fatal = vi.fn();
const config = { enabled: false, endpoint: undefined, deployment: undefined };

vi.mock('@offscreen/observability', () => ({
  createLogger: () => ({ fatal, error: vi.fn() }),
}));
vi.mock('@offscreen/observability/startup', () => ({
  startTelemetry: (options: unknown) => startTelemetry(options),
}));
vi.mock('@offscreen/observability/config', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  readTelemetryConfig: () => config,
}));

describe('server registration', () => {
  beforeEach(() => {
    vi.stubEnv('NEXT_RUNTIME', 'nodejs');
    vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
    // The process hooks are proven on the built server (test/server); keep them off this runner.
    vi.spyOn(process, 'prependListener').mockReturnValue(process);
    vi.spyOn(process, 'once').mockReturnValue(process);
  });
  afterEach(() => vi.unstubAllEnvs());

  it('WEB-39 starts the Node server in the Node runtime, enrolled as game-web', async () => {
    await register();
    expect(startTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({ serviceName: 'game-web' }),
    );
  });

  it('does nothing while Next builds', async () => {
    vi.stubEnv('NEXT_PHASE', 'phase-production-build');
    vi.stubEnv('API_INTERNAL_URL', '');
    await register();
    expect(startTelemetry).not.toHaveBeenCalled();
    expect(fatal).not.toHaveBeenCalled();
  });
});
