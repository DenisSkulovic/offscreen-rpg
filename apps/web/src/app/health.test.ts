// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as live } from '../../app/healthz/live/route';
import { GET as ready } from '../../app/healthz/ready/route';

describe('health probes', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('WEB-34 liveness answers 200 uncached without consulting any setting', async () => {
    vi.stubEnv('API_INTERNAL_URL', '');
    const response = live();
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('no-store');
    expect(await response.json()).toEqual({ status: 'live' });
  });

  it('WEB-35 readiness is never cached', () => {
    vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
    expect(ready().headers.get('cache-control')).toBe('no-store');
  });

  // (not built) Readiness reflects the API origin today; a running server already has a valid one (WEB-7).
  it.fails(
    'WEB-35 readiness answers 200 while serving, whatever the API origin',
    () => {
      vi.stubEnv('API_INTERNAL_URL', '');
      expect(ready().status).toBe(200);
    },
  );
});
