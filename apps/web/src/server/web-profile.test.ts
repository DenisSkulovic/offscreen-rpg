import { afterEach, describe, expect, it, vi } from 'vitest';
import { GET as live } from '../../app/healthz/live/route';
import { GET as ready } from '../../app/healthz/ready/route';
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
  PHASE_PRODUCTION_SERVER,
  parseBuildProfile,
  resolveRuntimeBinding,
} from './web-profile';

const svc = (ns: string) => `http://game-api.${ns}.svc.cluster.local:3001`;

describe('parseBuildProfile', () => {
  it('accepts local-compat in every phase', () => {
    for (const phase of [PHASE_DEVELOPMENT_SERVER, PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER]) {
      expect(parseBuildProfile(phase, { OFFSCREEN_WEB_PROFILE: 'local-compat' })).toEqual({
        ok: true,
        profile: 'local-compat',
      });
    }
  });

  it('accepts dev-slot only in next dev', () => {
    const env = { OFFSCREEN_WEB_PROFILE: 'dev-slot' };
    expect(parseBuildProfile(PHASE_DEVELOPMENT_SERVER, env)).toEqual({ ok: true, profile: 'dev-slot' });
    for (const phase of [PHASE_PRODUCTION_BUILD, PHASE_PRODUCTION_SERVER]) {
      expect(parseBuildProfile(phase, env)).toEqual({ ok: false, code: 'profile_phase_mismatch' });
    }
  });

  it('accepts release-edge only in production build/server, with no namespace needed at build', () => {
    const env = { OFFSCREEN_WEB_PROFILE: 'release-edge' };
    expect(parseBuildProfile(PHASE_PRODUCTION_BUILD, env)).toEqual({ ok: true, profile: 'release-edge' });
    expect(parseBuildProfile(PHASE_PRODUCTION_SERVER, env)).toEqual({ ok: true, profile: 'release-edge' });
    expect(parseBuildProfile(PHASE_DEVELOPMENT_SERVER, env)).toEqual({
      ok: false,
      code: 'profile_phase_mismatch',
    });
  });

  it('refuses missing, empty and unknown profiles', () => {
    expect(parseBuildProfile(PHASE_PRODUCTION_BUILD, {})).toEqual({ ok: false, code: 'profile_missing' });
    expect(parseBuildProfile(PHASE_PRODUCTION_BUILD, { OFFSCREEN_WEB_PROFILE: '' })).toEqual({
      ok: false,
      code: 'profile_missing',
    });
    expect(parseBuildProfile(PHASE_PRODUCTION_BUILD, { OFFSCREEN_WEB_PROFILE: 'Local-Compat' })).toEqual({
      ok: false,
      code: 'profile_unknown',
    });
    expect(parseBuildProfile('phase-export', { OFFSCREEN_WEB_PROFILE: 'local-compat' })).toEqual({
      ok: false,
      code: 'profile_phase_mismatch',
    });
  });
});

describe('resolveRuntimeBinding', () => {
  it('local-compat binds fixed loopback and ignores legacy origin overrides', () => {
    const r = resolveRuntimeBinding('local-compat', {
      OFFSCREEN_WEB_PROFILE: 'local-compat',
      API_PROXY_ORIGIN: 'http://evil.example:9',
      API_INTERNAL_ORIGIN: 'http://evil.example:9',
      OFFSCREEN_WEB_API_NAMESPACE: 'x',
      HOSTNAME: '0.0.0.0',
    });
    expect(r).toEqual({
      ok: true,
      profile: 'local-compat',
      origin: 'http://127.0.0.1:3001',
      browserRewrite: true,
    });
  });

  it('dev-slot derives the namespace from a canonical slot', () => {
    const r = resolveRuntimeBinding('dev-slot', {
      OFFSCREEN_WEB_PROFILE: 'dev-slot',
      OFFSCREEN_DEV_SLOT: 'dev-12',
      OFFSCREEN_WEB_API_NAMESPACE: 'offscreen-dev-12',
    });
    expect(r).toEqual({
      ok: true,
      profile: 'dev-slot',
      origin: svc('offscreen-dev-12'),
      browserRewrite: true,
    });
  });

  it.each(['', 'dev-0', 'dev-01', 'dev-', 'dev--1', 'dev-1a', 'slot-1', '1', ' dev-1', 'dev-1\n'])(
    'dev-slot rejects slot %j',
    (slot) => {
      expect(
        resolveRuntimeBinding('dev-slot', {
          OFFSCREEN_WEB_PROFILE: 'dev-slot',
          OFFSCREEN_DEV_SLOT: slot,
          OFFSCREEN_WEB_API_NAMESPACE: 'offscreen-dev-1',
        }),
      ).toEqual({ ok: false, code: 'slot_invalid' });
    },
  );

  it('dev-slot rejects missing slot, missing namespace and foreign namespace', () => {
    const base = { OFFSCREEN_WEB_PROFILE: 'dev-slot' };
    expect(resolveRuntimeBinding('dev-slot', base)).toEqual({ ok: false, code: 'slot_invalid' });
    expect(resolveRuntimeBinding('dev-slot', { ...base, OFFSCREEN_DEV_SLOT: 'dev-3' })).toEqual({
      ok: false,
      code: 'namespace_missing',
    });
    for (const ns of ['offscreen-dev-4', 'offscreen-dev-30', 'lab-edge', 'offscreen-dev-3.evil']) {
      expect(
        resolveRuntimeBinding('dev-slot', {
          ...base,
          OFFSCREEN_DEV_SLOT: 'dev-3',
          OFFSCREEN_WEB_API_NAMESPACE: ns,
        }),
      ).toEqual({ ok: false, code: 'namespace_foreign' });
    }
  });

  it('release-edge derives the service origin from a DNS-label namespace, no rewrites', () => {
    expect(
      resolveRuntimeBinding('release-edge', {
        OFFSCREEN_WEB_PROFILE: 'release-edge',
        OFFSCREEN_WEB_API_NAMESPACE: 'offscreen-lab',
      }),
    ).toEqual({
      ok: true,
      profile: 'release-edge',
      origin: svc('offscreen-lab'),
      browserRewrite: false,
    });
  });

  it('release-edge refuses missing namespace with no local or slot fallback', () => {
    expect(
      resolveRuntimeBinding('release-edge', {
        OFFSCREEN_WEB_PROFILE: 'release-edge',
        OFFSCREEN_DEV_SLOT: 'dev-1',
        API_PROXY_ORIGIN: 'http://127.0.0.1:3001',
      }),
    ).toEqual({ ok: false, code: 'namespace_missing' });
  });

  it.each([
    'Upper',
    'a.b',
    'a/b',
    'a:3001',
    '-a',
    'a-',
    'a'.repeat(64),
    'ns@evil.example',
    'http://evil.example',
    'a b',
  ])('release-edge rejects malformed namespace %j', (ns) => {
    expect(
      resolveRuntimeBinding('release-edge', {
        OFFSCREEN_WEB_PROFILE: 'release-edge',
        OFFSCREEN_WEB_API_NAMESPACE: ns,
      }),
    ).toEqual({ ok: false, code: 'namespace_invalid' });
  });

  it('release-edge accepts a 63-character label and refuses dev namespaces', () => {
    const ok = resolveRuntimeBinding('release-edge', {
      OFFSCREEN_WEB_PROFILE: 'release-edge',
      OFFSCREEN_WEB_API_NAMESPACE: 'a'.repeat(63),
    });
    expect(ok.ok).toBe(true);
    for (const ns of ['offscreen-dev', 'offscreen-dev-1', 'offscreen-dev-x']) {
      expect(
        resolveRuntimeBinding('release-edge', {
          OFFSCREEN_WEB_PROFILE: 'release-edge',
          OFFSCREEN_WEB_API_NAMESPACE: ns,
        }),
      ).toEqual({ ok: false, code: 'namespace_foreign' });
    }
  });

  it('refuses artifact/runtime mismatch, missing runtime and unknown artifact', () => {
    expect(resolveRuntimeBinding('release-edge', { OFFSCREEN_WEB_PROFILE: 'local-compat' })).toEqual({
      ok: false,
      code: 'profile_runtime_mismatch',
    });
    expect(resolveRuntimeBinding('local-compat', {})).toEqual({ ok: false, code: 'profile_missing' });
    expect(resolveRuntimeBinding('local-compat', { OFFSCREEN_WEB_PROFILE: 'bogus' })).toEqual({
      ok: false,
      code: 'profile_unknown',
    });
    expect(resolveRuntimeBinding(undefined, { OFFSCREEN_WEB_PROFILE: 'local-compat' })).toEqual({
      ok: false,
      code: 'profile_unknown',
    });
    expect(resolveRuntimeBinding('bogus', { OFFSCREEN_WEB_PROFILE: 'bogus' })).toEqual({
      ok: false,
      code: 'profile_unknown',
    });
  });

  it('never echoes env values or targets in a refusal', () => {
    const r = resolveRuntimeBinding('release-edge', {
      OFFSCREEN_WEB_PROFILE: 'release-edge',
      OFFSCREEN_WEB_API_NAMESPACE: 'secret.evil.example:9',
    });
    expect(JSON.stringify(r)).not.toContain('evil');
  });
});

describe('native health handlers', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  function setEnv(vars: Record<string, string>) {
    for (const k of [
      'OFFSCREEN_WEB_ARTIFACT_PROFILE',
      'OFFSCREEN_WEB_PROFILE',
      'OFFSCREEN_WEB_API_NAMESPACE',
      'OFFSCREEN_DEV_SLOT',
    ]) {
      delete process.env[k];
    }
    for (const [k, v] of Object.entries(vars)) vi.stubEnv(k, v);
  }

  it('liveness is 200 no-store regardless of profile or upstream, with no fetch', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('upstream down')));
    vi.stubGlobal('fetch', fetchSpy);
    setEnv({});
    const res = live();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ status: 'live' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('readiness is 200 for a valid binding without probing the API', async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error('upstream down')));
    vi.stubGlobal('fetch', fetchSpy);
    setEnv({ OFFSCREEN_WEB_ARTIFACT_PROFILE: 'local-compat', OFFSCREEN_WEB_PROFILE: 'local-compat' });
    const res = ready();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ status: 'ready' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    {},
    { OFFSCREEN_WEB_ARTIFACT_PROFILE: 'release-edge', OFFSCREEN_WEB_PROFILE: 'release-edge' },
    { OFFSCREEN_WEB_ARTIFACT_PROFILE: 'release-edge', OFFSCREEN_WEB_PROFILE: 'local-compat' },
    {
      OFFSCREEN_WEB_ARTIFACT_PROFILE: 'release-edge',
      OFFSCREEN_WEB_PROFILE: 'release-edge',
      OFFSCREEN_WEB_API_NAMESPACE: 'secret.evil.example',
    },
  ])('readiness is 503 with safe body for invalid binding %j', async (vars) => {
    setEnv(vars);
    const res = ready();
    expect(res.status).toBe(503);
    expect(res.headers.get('cache-control')).toBe('no-store');
    const text = JSON.stringify(await res.json());
    expect(text).toBe('{"status":"unready"}');
  });
});
