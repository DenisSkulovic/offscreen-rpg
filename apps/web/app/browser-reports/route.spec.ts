// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import { POST } from './route';

/** The logger is made as the route loads, before the runner clears the mocks' calls. */
const loggers = vi.hoisted(() => {
  vi.stubEnv('LOG_LEVEL', 'warn');
  return [] as unknown[];
});

vi.mock('@offscreen/observability', () => ({
  createLogger: (options: unknown) => {
    loggers.push(options);
    return { error: vi.fn() };
  },
}));

describe('browser report endpoint', () => {
  it('WEB-74 writes from the level that LOG_LEVEL names', () => {
    expect(POST).toBeTypeOf('function');
    expect(loggers).toEqual([{ serviceName: 'game-web', level: 'warn' }]);
  });
});
