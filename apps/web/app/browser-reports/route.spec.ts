// @vitest-environment node
import { describe, expect, it, vi } from 'vitest';
import './route';

const createLogger = vi.hoisted(() => {
  vi.stubEnv('LOG_LEVEL', 'warn');
  return vi.fn<(options: unknown) => unknown>(() => ({ error: vi.fn() }));
});

vi.mock('@offscreen/observability', () => ({ createLogger }));

describe('browser report endpoint', () => {
  it('WEB-74 writes from the level that LOG_LEVEL names', () => {
    expect(createLogger).toHaveBeenCalledWith(
      expect.objectContaining({ level: 'warn' }),
    );
  });
});
