import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ApiOriginUnavailableError,
  apiInternalOrigin,
  apiProxyOrigin,
  releasePodAllowsSsr,
} from './api-origin';

const LOCAL = 'http://127.0.0.1:3001';
const RELEASE = 'http://game-api.offscreen-lab.svc.cluster.local:3001';

function env(vars: Record<string, string>) {
  vi.unstubAllEnvs();
  for (const key of [
    'OFFSCREEN_WEB_ARTIFACT_PROFILE',
    'OFFSCREEN_WEB_PROFILE',
    'OFFSCREEN_WEB_API_NAMESPACE',
    'OFFSCREEN_DEV_SLOT',
    'API_INTERNAL_ORIGIN',
    'API_PROXY_ORIGIN',
    'HOSTNAME',
  ]) {
    vi.stubEnv(key, undefined as unknown as string);
    delete process.env[key];
  }
  for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
}

afterEach(() => vi.unstubAllEnvs());

describe('api origins from the validated profile', () => {
  it('local-compat binds fixed loopback and ignores legacy env origins', () => {
    env({
      OFFSCREEN_WEB_ARTIFACT_PROFILE: 'local-compat',
      OFFSCREEN_WEB_PROFILE: 'local-compat',
      API_INTERNAL_ORIGIN: 'http://evil.example:1',
      API_PROXY_ORIGIN: 'http://evil.example:2',
    });
    expect(apiInternalOrigin()).toBe(LOCAL);
    expect(apiProxyOrigin()).toBe(LOCAL);
  });

  it('dev-slot binds the derived slot namespace', () => {
    env({
      OFFSCREEN_WEB_ARTIFACT_PROFILE: 'dev-slot',
      OFFSCREEN_WEB_PROFILE: 'dev-slot',
      OFFSCREEN_DEV_SLOT: 'dev-7',
      OFFSCREEN_WEB_API_NAMESPACE: 'offscreen-dev-7',
    });
    const expected = 'http://game-api.offscreen-dev-7.svc.cluster.local:3001';
    expect(apiInternalOrigin()).toBe(expected);
    expect(apiProxyOrigin()).toBe(expected);
  });

  it('release-edge binds SSR origin but has no proxy origin', () => {
    env({
      OFFSCREEN_WEB_ARTIFACT_PROFILE: 'release-edge',
      OFFSCREEN_WEB_PROFILE: 'release-edge',
      OFFSCREEN_WEB_API_NAMESPACE: 'offscreen-lab',
    });
    expect(apiInternalOrigin()).toBe(RELEASE);
    expect(() => apiProxyOrigin()).toThrow(ApiOriginUnavailableError);
  });
});

describe('unbound hosts fail closed with no fallback', () => {
  it('throws a typed code-only error when no profile is set', () => {
    env({});
    expect(() => apiInternalOrigin()).toThrow(ApiOriginUnavailableError);
    try {
      apiInternalOrigin();
    } catch (e) {
      expect((e as ApiOriginUnavailableError).code).toBe('profile_unknown');
    }
  });

  it('release-edge without namespace does not fall back to loopback or HOSTNAME', () => {
    env({
      OFFSCREEN_WEB_ARTIFACT_PROFILE: 'release-edge',
      OFFSCREEN_WEB_PROFILE: 'release-edge',
      HOSTNAME: '0.0.0.0',
      API_PROXY_ORIGIN: RELEASE,
    });
    expect(() => apiInternalOrigin()).toThrow(ApiOriginUnavailableError);
  });

  it('runtime/artifact mismatch refuses', () => {
    env({
      OFFSCREEN_WEB_ARTIFACT_PROFILE: 'release-edge',
      OFFSCREEN_WEB_PROFILE: 'local-compat',
    });
    expect(() => apiInternalOrigin()).toThrow(
      expect.objectContaining({ code: 'profile_runtime_mismatch' }),
    );
  });

  it('error message carries no env value or target', () => {
    env({
      OFFSCREEN_WEB_ARTIFACT_PROFILE: 'release-edge',
      OFFSCREEN_WEB_PROFILE: 'release-edge',
      OFFSCREEN_WEB_API_NAMESPACE: 'bad.evil.example',
    });
    expect(() => apiInternalOrigin()).toThrow(/^API origin unavailable: namespace_invalid$/);
  });
});

describe('releasePodAllowsSsr', () => {
  it('allows only the exact validated origin', () => {
    env({ OFFSCREEN_WEB_ARTIFACT_PROFILE: 'local-compat', OFFSCREEN_WEB_PROFILE: 'local-compat' });
    expect(releasePodAllowsSsr(LOCAL)).toBe(true);
    expect(releasePodAllowsSsr('http://localhost:3001')).toBe(false);
    expect(releasePodAllowsSsr(RELEASE)).toBe(false);
  });

  it('refuses everything (never throws) when unbound', () => {
    env({});
    expect(releasePodAllowsSsr(LOCAL)).toBe(false);
  });
});
