// @vitest-environment node
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
} from 'next/constants';
import { afterEach, describe, expect, it, vi } from 'vitest';
import nextConfig from '../../next.config';

afterEach(() => vi.unstubAllEnvs());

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
  ])('WEB-19 are off in %s with the variable set to "%s"', (phase, value) => {
    vi.stubEnv('API_INTERNAL_URL', 'https://127.0.0.1:3443');
    vi.stubEnv('OFFSCREEN_DEV_WORKBENCH', value);
    const config = nextConfig(phase);
    expect(config.pageExtensions).toBeUndefined();
    expect(config.turbopack).toBeUndefined();
  });
});
