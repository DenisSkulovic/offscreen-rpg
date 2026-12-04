// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import nextConfig from '../../next.config';
import { resolveApiInternalUrl } from './api-internal-url';

describe('resolveApiInternalUrl', () => {
  it('admits the service origin anywhere and loopback only in development', () => {
    expect(resolveApiInternalUrl('http://game-api:3001', 'production')).toBe('http://game-api:3001');
    expect(resolveApiInternalUrl('http://127.0.0.1:3001', 'development')).toBe('http://127.0.0.1:3001');
    expect(resolveApiInternalUrl('http://127.0.0.1:3001', 'production')).toBeNull();
  });

  it.each([undefined, '', 'http://localhost:3001', 'http://game-api:3002', 'https://game-api:3001', 'http://evil.example'])(
    'refuses %s',
    (value) => {
      expect(resolveApiInternalUrl(value, 'development')).toBeNull();
    },
  );
});

describe('next config rewrites', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('has one /api/:path* afterFiles rewrite to the fixed origin in development only', async () => {
    vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
    const config = nextConfig('phase-development-server');
    expect(await config.rewrites?.()).toEqual({
      afterFiles: [{ source: '/api/:path*', destination: 'http://127.0.0.1:3001/api/:path*' }],
    });
  });

  it.each(['missing', 'foreign'])('refuses to start the dev server with a %s binding', (kind) => {
    vi.stubEnv('API_INTERNAL_URL', kind === 'missing' ? '' : 'http://evil.example:3001');
    expect(() => nextConfig('phase-development-server')).toThrow();
  });

  it.each(['phase-production-build', 'phase-production-server'])('has no rewrites in %s even when the URL is set', (phase) => {
    vi.stubEnv('API_INTERNAL_URL', 'http://127.0.0.1:3001');
    expect(nextConfig(phase).rewrites).toBeUndefined();
  });
});
