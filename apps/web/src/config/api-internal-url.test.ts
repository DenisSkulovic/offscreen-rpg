// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import nextConfig from '../../next.config';
import { resolveApiInternalUrl } from './api-internal-url';

const DEV = 'https://127.0.0.1:3101';

describe('resolveApiInternalUrl', () => {
  it('WEB-6 admits the service origin anywhere and the HTTPS loopback origin only in development', () => {
    expect(resolveApiInternalUrl('http://game-api:3001', 'production')).toBe(
      'http://game-api:3001',
    );
    expect(resolveApiInternalUrl('http://game-api:3001', 'development')).toBe(
      'http://game-api:3001',
    );
    expect(resolveApiInternalUrl(DEV, 'development')).toBe(DEV);
    expect(resolveApiInternalUrl('https://127.0.0.1:1024', 'development')).toBe(
      'https://127.0.0.1:1024',
    );
    expect(
      resolveApiInternalUrl('https://127.0.0.1:65535', 'development'),
    ).toBe('https://127.0.0.1:65535');
  });

  it.each(['production', 'test', undefined])(
    'WEB-6 refuses the loopback origin in %s',
    (env) => {
      expect(resolveApiInternalUrl(DEV, env)).toBeNull();
    },
  );

  it.each([
    undefined,
    '',
    'http://127.0.0.1:3001', // plaintext
    'http://127.0.0.1:3101',
    'https://localhost:3101',
    'https://[::1]:3101',
    'https://127.0.0.2:3101',
    'https://127.0.0.1',
    'https://127.0.0.1:1023',
    'https://127.0.0.1:65536',
    'https://127.0.0.1:99999',
    'https://127.0.0.1:03101',
    'https://127.0.0.1:310a',
    'https://127.0.0.1:3101/',
    'https://127.0.0.1:3101/api',
    'https://127.0.0.1:3101?x=1',
    'https://127.0.0.1:3101#x',
    'https://user@127.0.0.1:3101',
    ' https://127.0.0.1:3101',
    'https://127.0.0.1:3101\n',
    'https://evil.example:3101',
    'http://localhost:3001',
    'http://game-api:3002',
    'https://game-api:3001',
    'http://evil.example',
  ])('WEB-6 refuses %s', (value) => {
    expect(resolveApiInternalUrl(value, 'development')).toBeNull();
  });
});

describe('next config rewrites', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each(['https://127.0.0.1:3101', 'https://127.0.0.1:3201'])(
    'WEB-22 has one /api/:path* afterFiles rewrite to the explicit origin %s in development only',
    async (origin) => {
      vi.stubEnv('API_INTERNAL_URL', origin);
      const config = nextConfig('phase-development-server');
      expect(await config.rewrites?.()).toEqual({
        afterFiles: [
          { source: '/api/:path*', destination: `${origin}/api/:path*` },
        ],
      });
    },
  );

  it.each([
    ['missing', ''],
    ['foreign', 'https://evil.example:3101'],
    ['plaintext', 'http://127.0.0.1:3101'],
    ['old fixed', 'http://127.0.0.1:3001'],
    ['service DNS', 'http://game-api:3001'],
    ['bad port', 'https://127.0.0.1:0443'],
    ['trailing slash', 'https://127.0.0.1:3101/'],
  ])(
    'WEB-8 refuses to start the dev server with a %s binding',
    (_kind, value) => {
      vi.stubEnv('API_INTERNAL_URL', value);
      expect(() => nextConfig('phase-development-server')).toThrow();
    },
  );

  it.each(['phase-production-build', 'phase-production-server'])(
    'WEB-22 has no rewrites in %s even when the URL is set',
    (phase) => {
      vi.stubEnv('API_INTERNAL_URL', DEV);
      expect(nextConfig(phase).rewrites).toBeUndefined();
    },
  );

  it('keeps the transpile and standalone settings', () => {
    vi.stubEnv('API_INTERNAL_URL', DEV);
    const config = nextConfig('phase-development-server');
    expect(config.transpilePackages).toEqual([
      '@offscreen/admin-web',
      '@offscreen/authn-web',
      '@offscreen/design-system',
      '@offscreen/document-viewer',
      '@offscreen/library-web',
      '@offscreen/stories-web',
      '@offscreen/story-play-web',
      '@offscreen/story-workbench-web',
      '@offscreen/web-http',
    ]);
    expect(config.output).toBe('standalone');
  });
});
