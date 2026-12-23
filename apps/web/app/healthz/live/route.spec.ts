// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET } from './route';

describe('liveness probe', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('WEB-34 liveness answers 200 uncached without consulting any setting', async () => {
    vi.stubEnv('API_INTERNAL_URL', '');
    const response = GET();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ status: 'live' });
  });
});
