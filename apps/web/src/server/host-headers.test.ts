// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest';
import nextConfig from '../../next.config';

const EXPECTED = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'DENY',
  'Content-Security-Policy':
    "frame-ancestors 'none'; base-uri 'self'; object-src 'none'",
};

async function headerRules(phase: string, profile: string) {
  vi.stubEnv('OFFSCREEN_WEB_PROFILE', profile);
  return (await nextConfig(phase).headers?.()) ?? [];
}

describe('host security headers', () => {
  afterEach(() => vi.unstubAllEnvs());

  it.each([
    ['phase-development-server', 'local-compat'],
    ['phase-production-build', 'release-edge'],
  ])('sets exactly the four headers (%s)', async (phase, profile) => {
    const rules = await headerRules(phase, profile);
    expect(rules).toHaveLength(1);
    expect(
      Object.fromEntries(rules[0]!.headers.map((h) => [h.key, h.value])),
    ).toEqual(EXPECTED);
  });

  it('excludes segment-bounded API paths', async () => {
    const rules = await headerRules('phase-development-server', 'local-compat');
    const matcher = new RegExp(`^${rules[0]!.source}$`);
    expect(matcher.test('/')).toBe(true);
    expect(matcher.test('/sign-in')).toBe(true);
    expect(matcher.test('/apiary')).toBe(true);
    expect(matcher.test('/api')).toBe(false);
    expect(matcher.test('/api/me')).toBe(false);
  });
});
