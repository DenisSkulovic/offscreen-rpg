import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { proxy } from '../../proxy';

describe('proxy API admission', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('refuses release-edge direct API traffic', () => {
    vi.stubEnv('OFFSCREEN_WEB_ARTIFACT_PROFILE', 'release-edge');
    const req = new NextRequest('http://127.0.0.1:3000/api/me');
    expect(proxy(req).status).toBe(404);
  });

  it('admits allowed families in local-compat', () => {
    vi.stubEnv('OFFSCREEN_WEB_ARTIFACT_PROFILE', 'local-compat');
    vi.stubEnv('OFFSCREEN_WEB_PROFILE', 'local-compat');
    for (const path of ['/api/me', '/api/auth/get-session', '/api/health/live']) {
      const req = new NextRequest(`http://127.0.0.1:3000${path}`);
      expect(proxy(req).status).not.toBe(404);
    }
  });

  it('rejects retired product API families', () => {
    vi.stubEnv('OFFSCREEN_WEB_ARTIFACT_PROFILE', 'local-compat');
    vi.stubEnv('OFFSCREEN_WEB_PROFILE', 'local-compat');
    for (const path of ['/api/stories', '/api/web/v1/player/me', '/api/terminal-auth/pair']) {
      const req = new NextRequest(`http://127.0.0.1:3000${path}`);
      expect(proxy(req).status).toBe(404);
    }
  });
});