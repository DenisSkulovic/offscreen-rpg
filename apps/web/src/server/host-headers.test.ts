// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import nextConfig from '../../next.config';

const EXPECTED = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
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
  afterEach(() => vi.unstubAllEnvs());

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
