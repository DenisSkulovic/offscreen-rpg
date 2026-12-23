// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiRequest } from './api-request';
import { SessionBackendError } from './session';

const requestHeaders = vi.hoisted(() => ({ current: new Headers() }));
vi.mock('next/headers', () => ({
  headers: () => Promise.resolve(requestHeaders.current),
}));

describe("what a package's server loader needs for this request", () => {
  beforeEach(() => {
    vi.stubEnv('API_INTERNAL_URL', 'http://game-api:3001');
    requestHeaders.current = new Headers();
  });
  afterEach(() => vi.unstubAllEnvs());

  it("WEB-1 WEB-6 hands on the API origin and the request's cookie, and no other header", async () => {
    requestHeaders.current = new Headers({
      cookie: 'session=1',
      authorization: 'Bearer x',
    });
    expect(await apiRequest()).toEqual({
      apiOrigin: 'http://game-api:3001',
      cookie: 'session=1',
    });
  });

  it('WEB-1 hands on an empty cookie for a request without one', async () => {
    expect((await apiRequest()).cookie).toBe('');
  });

  it('WEB-6 WEB-12 refuses an invalid API origin as an unresolved session backend', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'http://evil.example');
    await expect(apiRequest()).rejects.toBeInstanceOf(SessionBackendError);
  });
});
