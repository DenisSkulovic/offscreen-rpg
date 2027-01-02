// @vitest-environment node
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from 'next/constants';
import { afterEach, describe, expect, it, vi } from 'vitest';
import nextConfig from './next.config';

const DEV = 'https://127.0.0.1:3101';

afterEach(() => vi.unstubAllEnvs());

describe('build-time values in next.config', () => {
  it('WEB-5 sets no build-time env value in any phase', () => {
    vi.stubEnv('API_INTERNAL_URL', DEV);
    for (const phase of [
      PHASE_DEVELOPMENT_SERVER,
      PHASE_PRODUCTION_BUILD,
      PHASE_PRODUCTION_SERVER,
    ]) {
      expect(nextConfig(phase).env).toBeUndefined();
    }
  });
});

describe('request bodies in next.config', () => {
  it.each([
    ['phase-production-build', 4096],
    ['phase-production-server', 4096],
    ['phase-development-server', undefined],
  ])('WEB-90 in %s holds at most %s bytes of a body', (phase, limit) => {
    vi.stubEnv('API_INTERNAL_URL', DEV);
    const config = nextConfig(phase);
    expect(config.experimental?.proxyClientMaxBodySize).toBe(limit);
  });
});

describe('browser source maps in next.config', () => {
  it.each([
    ['1', true],
    ['', false],
    ['true', false],
  ])('WEB-63 with E2E_COVERAGE set to "%s" are built: %s', (value, built) => {
    vi.stubEnv('E2E_COVERAGE', value);
    const config = nextConfig(PHASE_PRODUCTION_BUILD);
    expect(config.productionBrowserSourceMaps).toBe(built);
  });
});

describe('developer panels in next.config', () => {
  it('WEB-19 are on only for next dev with OFFSCREEN_DEV_WORKBENCH=1', () => {
    vi.stubEnv('API_INTERNAL_URL', 'https://127.0.0.1:3443');
    vi.stubEnv('OFFSCREEN_DEV_WORKBENCH', '1');
    const config = nextConfig(PHASE_DEVELOPMENT_SERVER);
    expect(config.pageExtensions?.[0]).toBe('dev.tsx');
    expect(config.turbopack?.resolveAlias).toEqual({
      '@story-host': './src/story-host/dev.tsx',
    });
  });

  it.each([
    [PHASE_DEVELOPMENT_SERVER, ''],
    [PHASE_DEVELOPMENT_SERVER, 'true'],
    [PHASE_PRODUCTION_BUILD, '1'],
    [PHASE_PRODUCTION_SERVER, '1'],
  ])(
    'WEB-19 WEB-20 are off in %s with the variable set to "%s"',
    (phase, value) => {
      vi.stubEnv('API_INTERNAL_URL', 'https://127.0.0.1:3443');
      vi.stubEnv('OFFSCREEN_DEV_WORKBENCH', value);
      const config = nextConfig(phase);
      expect(config.pageExtensions).toBeUndefined();
      expect(config.turbopack).toBeUndefined();
    },
  );
});

const EXPECTED = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Content-Security-Policy':
    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=()',
};

function firstRule<T>(rules: T[]): T {
  const rule = rules[0];
  if (rule === undefined) {
    throw new Error('no header rule');
  }
  return rule;
}

async function headerRules(phase: string) {
  vi.stubEnv('API_INTERNAL_URL', 'https://127.0.0.1:3101');
  return (await nextConfig(phase).headers?.()) ?? [];
}

describe('host security headers', () => {
  it.each(['phase-development-server', 'phase-production-build'])(
    'WEB-24 WEB-26 sets exactly these headers (%s)',
    async (phase) => {
      const rules = await headerRules(phase);
      expect(rules).toHaveLength(1);
      expect(
        Object.fromEntries(
          firstRule(rules).headers.map((h) => [h.key, h.value]),
        ),
      ).toEqual(EXPECTED);
    },
  );

  it('WEB-24 excludes segment-bounded API paths', async () => {
    const rules = await headerRules('phase-development-server');
    const matcher = new RegExp(`^${firstRule(rules).source}$`);
    expect(matcher.test('/')).toBe(true);
    expect(matcher.test('/sign-in')).toBe(true);
    expect(matcher.test('/apiary')).toBe(true);
    expect(matcher.test('/api')).toBe(false);
    expect(matcher.test('/api/me')).toBe(false);
  });

  it('WEB-27 never sends X-Powered-By', () => {
    vi.stubEnv('API_INTERNAL_URL', 'https://127.0.0.1:3101');
    expect(nextConfig('phase-production-server').poweredByHeader).toBe(false);
  });

  it('WEB-26 disables camera, microphone, geolocation and payment', async () => {
    const rules = await headerRules('phase-production-build');
    const policy = firstRule(rules).headers.find(
      (h) => h.key === 'Permissions-Policy',
    )?.value;
    for (const feature of ['camera', 'microphone', 'geolocation', 'payment']) {
      expect(policy).toContain(`${feature}=()`);
    }
  });
});

describe('next config rewrites', () => {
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
    'WEB-7 refuses to start the dev server with a %s binding',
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
      '@offscreen/billing-web',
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
