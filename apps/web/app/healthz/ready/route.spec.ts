// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

describe('readiness probe', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('WEB-35 readiness is never cached', () => {
    vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
    expect(GET().headers.get('cache-control')).toBe('no-store');
  });

  it('WEB-35 readiness answers 200 while serving, whatever the API origin', () => {
    vi.stubEnv('API_INTERNAL_URL', '');
    expect(GET().status).toBe(200);
  });
});
