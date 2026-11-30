// @vitest-environment node
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import nextConfig from '../../next.config';
import { proxy } from '../../proxy';
import { D08_API_PATHS, matchesD08Api, readD08WebBinding } from './d08-profile';
import {
  PHASE_DEVELOPMENT_SERVER,
  PHASE_PRODUCTION_BUILD,
} from './web-profile';

const ALPHA = '/api/application/v1/fixtures/alpha';
const BETA = '/api/application/v1/fixtures/beta';
const COMPUTE = '/api/application/v1/fixtures/compute';
const ORIGIN = 'http://game-api.offscreen-dev-3.svc.cluster.local:3001';
const FLAG = JSON.stringify({ version: 1, slotId: 'dev-3' });

const devEnv = {
  OFFSCREEN_WEB_PROFILE: 'dev-slot',
  OFFSCREEN_DEV_SLOT: 'dev-3',
  OFFSCREEN_WEB_API_NAMESPACE: 'offscreen-dev-3',
  OFFSCREEN_D08_WEB_FIXTURE: FLAG,
};

function setEnv(
  env: Record<string, string | undefined>,
  artifact?: string,
): void {
  for (const key of [
    'OFFSCREEN_WEB_PROFILE',
    'OFFSCREEN_DEV_SLOT',
    'OFFSCREEN_WEB_API_NAMESPACE',
    'OFFSCREEN_D08_WEB_FIXTURE',
    'OFFSCREEN_WEB_ARTIFACT_PROFILE',
  ]) {
    vi.stubEnv(key, undefined as unknown as string);
    delete process.env[key];
  }
  for (const [k, v] of Object.entries(env))
    if (v !== undefined) vi.stubEnv(k, v);
  if (artifact !== undefined)
    vi.stubEnv('OFFSCREEN_WEB_ARTIFACT_PROFILE', artifact);
}

afterEach(() => vi.unstubAllEnvs());

describe('readD08WebBinding', () => {
  it('selects only an exact canonical flag on a matching dev-slot binding', () => {
    expect(readD08WebBinding('dev-slot', devEnv)).toEqual({
      slotId: 'dev-3',
      origin: ORIGIN,
    });
  });

  it('is null for absent or empty flag', () => {
    expect(
      readD08WebBinding('dev-slot', {
        ...devEnv,
        OFFSCREEN_D08_WEB_FIXTURE: undefined,
      }),
    ).toBeNull();
    expect(
      readD08WebBinding('dev-slot', {
        ...devEnv,
        OFFSCREEN_D08_WEB_FIXTURE: '',
      }),
    ).toBeNull();
  });

  it.each([
    ['reordered fields', '{"slotId":"dev-3","version":1}'],
    ['extra field', '{"version":1,"slotId":"dev-3","x":1}'],
    ['duplicate field', '{"version":1,"slotId":"dev-3","slotId":"dev-3"}'],
    ['whitespace', '{"version": 1,"slotId":"dev-3"}'],
    ['version 2', '{"version":2,"slotId":"dev-3"}'],
    ['string version', '{"version":"1","slotId":"dev-3"}'],
    ['slot zero', '{"version":1,"slotId":"dev-0"}'],
    ['leading-zero slot', '{"version":1,"slotId":"dev-03"}'],
    ['unicode escape', '{"version":1,"slotId":"dev-\\u0033"}'],
    ['array', '[]'],
    ['malformed', '{'],
    ['non-object', '"dev-3"'],
    ['oversize', `{"version":1,"slotId":"dev-3","pad":"${'a'.repeat(4100)}"}`],
  ])('is null for %s', (_name, flag) => {
    expect(
      readD08WebBinding('dev-slot', {
        ...devEnv,
        OFFSCREEN_D08_WEB_FIXTURE: flag,
      }),
    ).toBeNull();
  });

  it('is null for slot mismatch, foreign namespace and invalid runtime binding', () => {
    expect(
      readD08WebBinding('dev-slot', { ...devEnv, OFFSCREEN_DEV_SLOT: 'dev-4' }),
    ).toBeNull();
    expect(
      readD08WebBinding('dev-slot', {
        ...devEnv,
        OFFSCREEN_WEB_API_NAMESPACE: 'offscreen-dev-4',
      }),
    ).toBeNull();
    expect(
      readD08WebBinding('dev-slot', {
        ...devEnv,
        OFFSCREEN_WEB_API_NAMESPACE: undefined,
      }),
    ).toBeNull();
    expect(
      readD08WebBinding('dev-slot', {
        ...devEnv,
        OFFSCREEN_WEB_PROFILE: 'local-compat',
      }),
    ).toBeNull();
  });

  it('is null for local, release, default/undefined and unknown artifact profiles even with a valid flag', () => {
    const local = {
      OFFSCREEN_WEB_PROFILE: 'local-compat',
      OFFSCREEN_DEV_SLOT: 'dev-3',
      OFFSCREEN_D08_WEB_FIXTURE: FLAG,
    };
    expect(readD08WebBinding('local-compat', local)).toBeNull();
    const release = {
      OFFSCREEN_WEB_PROFILE: 'release-edge',
      OFFSCREEN_DEV_SLOT: 'dev-3',
      OFFSCREEN_WEB_API_NAMESPACE: 'lab-edge',
      OFFSCREEN_D08_WEB_FIXTURE: FLAG,
    };
    expect(readD08WebBinding('release-edge', release)).toBeNull();
    expect(readD08WebBinding(undefined, devEnv)).toBeNull();
    expect(readD08WebBinding('other', devEnv)).toBeNull();
  });
});

describe('matchesD08Api', () => {
  it('admits exactly GET alpha, GET beta, POST compute', () => {
    expect(D08_API_PATHS).toEqual([ALPHA, BETA, COMPUTE]);
    expect(matchesD08Api('GET', ALPHA)).toBe(true);
    expect(matchesD08Api('GET', BETA)).toBe(true);
    expect(matchesD08Api('POST', COMPUTE)).toBe(true);
  });

  it('refuses wrong methods for each route', () => {
    for (const m of [
      'POST',
      'PUT',
      'DELETE',
      'PATCH',
      'HEAD',
      'OPTIONS',
      'get',
    ]) {
      expect(matchesD08Api(m, ALPHA)).toBe(false);
      expect(matchesD08Api(m, BETA)).toBe(false);
    }
    for (const m of ['GET', 'PUT', 'DELETE', 'HEAD', 'post'])
      expect(matchesD08Api(m, COMPUTE)).toBe(false);
  });

  it.each([
    `${ALPHA}?`,
    `${ALPHA}?x=1`,
    `${ALPHA}#`,
    `${ALPHA}/`,
    `${ALPHA}/extra`,
    '/api/application/v1/fixtures',
    '/api/application/v1/fixtures/gamma',
    '/api/application/v1/fixtures/ALPHA',
    '/api/application/v1/fixtures/%61lpha',
    '/api/application/v1/fixtures/alpha%2f',
    '/api/application/v1//fixtures/alpha',
    '/api/application',
    '/api/application/v1/fixtures/__proto__',
    '/api/application/v1/fixtures/constructor',
    '',
  ])('refuses target %j', (target) => {
    expect(matchesD08Api('GET', target)).toBe(false);
    expect(matchesD08Api('POST', target)).toBe(false);
  });
});

describe('next.config rewrites', () => {
  beforeEach(() => setEnv(devEnv));

  const rewrites = async (phase: string) => {
    const config = nextConfig(phase);
    return config.rewrites
      ? ((await config.rewrites()) as { source: string; destination: string }[])
      : null;
  };

  it('adds exactly three literal rows after the legacy rows on a selected dev-slot binding', async () => {
    const rows = await rewrites(PHASE_DEVELOPMENT_SERVER);
    expect(rows).not.toBeNull();
    const d08 = rows!.filter((r) => r.source.startsWith('/api/application'));
    expect(d08).toEqual([
      { source: ALPHA, destination: `${ORIGIN}${ALPHA}` },
      { source: BETA, destination: `${ORIGIN}${BETA}` },
      { source: COMPUTE, destination: `${ORIGIN}${COMPUTE}` },
    ]);
    expect(rows!.slice(-3)).toEqual(d08);
    // No whole-family wildcard or pattern for the application namespace.
    expect(
      rows!.some((r) => r.source.includes(':') || r.source.includes('*')),
    ).toBe(rows!.some((r) => /^\/api\/[a-z0-9/-]+\/:path\*$/.test(r.source)));
    for (const r of d08) expect(r.source).not.toMatch(/[:*()?]/);
    expect(
      rows!.some(
        (r) =>
          r.source === '/api/application' ||
          r.source.startsWith('/api/application/:'),
      ),
    ).toBe(false);
  });

  it('keeps the legacy rewrite list identical with and without the D08 flag', async () => {
    const withFlag = (await rewrites(PHASE_DEVELOPMENT_SERVER))!.filter(
      (r) => !r.source.startsWith('/api/application'),
    );
    setEnv({ ...devEnv, OFFSCREEN_D08_WEB_FIXTURE: undefined });
    const without = (await rewrites(PHASE_DEVELOPMENT_SERVER))!;
    expect(without).toEqual(withFlag);
    expect(without.some((r) => r.source.startsWith('/api/application'))).toBe(
      false,
    );
  });

  it.each([
    ['absent flag', { ...devEnv, OFFSCREEN_D08_WEB_FIXTURE: undefined }],
    [
      'malformed flag',
      {
        ...devEnv,
        OFFSCREEN_D08_WEB_FIXTURE: '{"slotId":"dev-3","version":1}',
      },
    ],
    [
      'slot mismatch',
      {
        ...devEnv,
        OFFSCREEN_D08_WEB_FIXTURE: '{"version":1,"slotId":"dev-4"}',
      },
    ],
  ])('adds no D08 rows for %s', async (_n, env) => {
    setEnv(env);
    const rows = await rewrites(PHASE_DEVELOPMENT_SERVER);
    expect(rows!.some((r) => r.source.startsWith('/api/application'))).toBe(
      false,
    );
  });

  it('adds no D08 rows on local-compat even with a flag', async () => {
    setEnv({
      OFFSCREEN_WEB_PROFILE: 'local-compat',
      OFFSCREEN_DEV_SLOT: 'dev-3',
      OFFSCREEN_D08_WEB_FIXTURE: FLAG,
    });
    const rows = await rewrites(PHASE_DEVELOPMENT_SERVER);
    expect(rows!.length).toBeGreaterThan(0);
    expect(rows!.some((r) => r.source.startsWith('/api/application'))).toBe(
      false,
    );
  });

  it('release-edge build has no rewrites at all', async () => {
    setEnv({
      OFFSCREEN_WEB_PROFILE: 'release-edge',
      OFFSCREEN_D08_WEB_FIXTURE: FLAG,
    });
    expect(await rewrites(PHASE_PRODUCTION_BUILD)).toBeNull();
  });
});

describe('proxy D08 admission', () => {
  const call = (path: string, method = 'GET') =>
    proxy(
      new NextRequest(`http://127.0.0.1:3000${path}`, {
        method,
        ...(method === 'POST' ? { body: '{}' } : {}),
      }),
    );
  const passes = (res: Response) =>
    res.status === 200 && res.headers.get('x-middleware-next') === '1';
  const refusedNoStore = (res: Response, status: number) => {
    expect(res.status).toBe(status);
    expect(res.headers.get('x-middleware-next')).toBeNull();
    expect(res.headers.get('cache-control')).toBe('no-store');
  };

  it('on a selected dev-slot binding passes exactly GET alpha, GET beta, POST compute', () => {
    setEnv(devEnv, 'dev-slot');
    expect(passes(call(ALPHA))).toBe(true);
    expect(passes(call(BETA))).toBe(true);
    expect(passes(call(COMPUTE, 'POST'))).toBe(true);
  });

  it('refuses unsupported methods with no-store 404', () => {
    setEnv(devEnv, 'dev-slot');
    refusedNoStore(call(ALPHA, 'POST'), 404);
    refusedNoStore(call(BETA, 'POST'), 404);
    refusedNoStore(call(COMPUTE, 'GET'), 404);
    refusedNoStore(call(ALPHA, 'DELETE'), 404);
    refusedNoStore(call(COMPUTE, 'PUT'), 404);
  });

  // An empty visible `?` is dropped by NextRequest.url itself (observed); that variant is covered at the
  // matcher level above and real Next normalization is assigned to joint/native proof, not inferred here.
  it.each([
    `${ALPHA}?x=1`,
    `${ALPHA}/`,
    `${ALPHA}/extra`,
    '/api/application/v1/fixtures/gamma',
    '/api/application',
    '/api/application/',
    '/api/Application/v1/fixtures/alpha',
    '/api/application/v1/fixtures/%61lpha',
    '/api/%61pplication/v1/fixtures/alpha',
    '/api/application/v1/fixtures/alpha%2f',
    '/api/application/v1/fixtures/alpha%252f',
    '/api/application/v1//fixtures/alpha',
    '/api/application/v1/fixtures/ALPHA',
  ])(
    'refuses visible alternate target %s with no-store 404, never legacy fallback',
    (path) => {
      setEnv(devEnv, 'dev-slot');
      refusedNoStore(call(path), 404);
    },
  );

  it.each([
    [
      'absent flag',
      { ...devEnv, OFFSCREEN_D08_WEB_FIXTURE: undefined },
      'dev-slot',
    ],
    [
      'invalid flag',
      {
        ...devEnv,
        OFFSCREEN_D08_WEB_FIXTURE: '{"version":1,"slotId":"dev-9"}',
      },
      'dev-slot',
    ],
    [
      'foreign namespace',
      { ...devEnv, OFFSCREEN_WEB_API_NAMESPACE: 'offscreen-dev-9' },
      'dev-slot',
    ],
    ['compiled/runtime mismatch', devEnv, 'local-compat'],
    ['unset artifact profile', devEnv, undefined],
    [
      'local-compat',
      {
        OFFSCREEN_WEB_PROFILE: 'local-compat',
        OFFSCREEN_DEV_SLOT: 'dev-3',
        OFFSCREEN_D08_WEB_FIXTURE: FLAG,
      },
      'local-compat',
    ],
    [
      'release-edge',
      {
        OFFSCREEN_WEB_PROFILE: 'release-edge',
        OFFSCREEN_WEB_API_NAMESPACE: 'lab-edge',
        OFFSCREEN_D08_WEB_FIXTURE: FLAG,
      },
      'release-edge',
    ],
  ])('refuses all three routes for %s', (_n, env, artifact) => {
    setEnv(env, artifact);
    refusedNoStore(call(ALPHA), 404);
    refusedNoStore(call(BETA), 404);
    refusedNoStore(call(COMPUTE, 'POST'), 404);
  });

  it('does not alter legacy admission: existing family still passes on dev-slot, other namespaces refused', () => {
    setEnv(devEnv, 'dev-slot');
    expect(passes(call('/api/me'))).toBe(true);
    expect(passes(call('/api/stories/abc'))).toBe(true);
    refusedNoStore(call('/api/applications'), 404);
    refusedNoStore(call('/api/unknown'), 404);
  });
});
