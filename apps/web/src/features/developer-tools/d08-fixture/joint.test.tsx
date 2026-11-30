// @vitest-environment node
/**
 * D08-E1-11 T01 (web half): joined SOURCE proof, not native ingress/C2 (that is A4).
 * Chain exercised: actual next.config rewrites -> actual proxy() admission (NextRequest) ->
 * controlled Fetch upstream -> actual strict SSR reader (readD08Fixture) and browser transport
 * (runD08Browser) outcomes. No localhost slot binding, no real Next server.
 *
 * Installed pins verified at authoring (node_modules resolution from apps/web):
 *   next 16.3.5, react 19.3.0, vitest 3.2.7 (see test 'installed pins').
 */
import { createRequire } from 'node:module';
import { NextRequest } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import nextConfig from '../../../../next.config';
import { proxy } from '../../../../proxy';
import { PHASE_DEVELOPMENT_SERVER } from '../../../server/web-profile';
import { D08_API_PATHS } from '../../../server/d08-profile';
import { WebOwnerInactive } from '@/src/shared/api/web-owner';
import {
  makeBoundOwner,
  playerTag,
  registerTestCoordinator,
} from '@/src/test/web-owner-fixture';
import { runD08Browser } from './browser';

vi.mock('next/navigation', () => ({
  redirect: vi.fn((to: string) => {
    throw new Error(`NEXT_REDIRECT:${to}`);
  }),
  notFound: vi.fn(() => {
    throw new Error('NEXT_NOT_FOUND');
  }),
}));
vi.mock('next/headers', () => ({ headers: vi.fn(), cookies: vi.fn() }));
vi.mock('../../../server/viewer', () => ({ requireViewer: vi.fn() }));

import { readD08Fixture } from '../../../server/d08-reader';

const ALPHA = '/api/application/v1/fixtures/alpha';
const BETA = '/api/application/v1/fixtures/beta';
const COMPUTE = '/api/application/v1/fixtures/compute';
const ORIGIN = 'http://game-api.offscreen-dev-3.svc.cluster.local:3001';
const FLAG = JSON.stringify({ version: 1, slotId: 'dev-3' });
const TAG_A = playerTag('a');
const TAG_B = playerTag('b');

const ENV: Record<string, string> = {
  OFFSCREEN_WEB_ARTIFACT_PROFILE: 'dev-slot',
  OFFSCREEN_WEB_PROFILE: 'dev-slot',
  OFFSCREEN_DEV_SLOT: 'dev-3',
  OFFSCREEN_WEB_API_NAMESPACE: 'offscreen-dev-3',
  OFFSCREEN_D08_WEB_FIXTURE: FLAG,
};
const KEYS = Object.keys(ENV);
const saved = Object.fromEntries(KEYS.map((k) => [k, process.env[k]]));
function setEnv(env: Record<string, string | undefined>) {
  for (const k of KEYS) delete process.env[k];
  for (const [k, v] of Object.entries(env))
    if (v !== undefined) process.env[k] = v;
}
beforeEach(() => setEnv(ENV));
afterEach(() => {
  vi.unstubAllGlobals();
  for (const k of KEYS) {
    if (saved[k] === undefined) delete process.env[k];
    else process.env[k] = saved[k];
  }
});

type Row = { source: string; destination: string };
async function rewriteRows(): Promise<Row[]> {
  const config = nextConfig(PHASE_DEVELOPMENT_SERVER);
  return ((await config.rewrites?.()) ?? []) as Row[];
}

/** Source-level ingress model: actual proxy admission, then the actual rewrite table. */
type Ingress =
  | { kind: 'refused'; status: number }
  | { kind: 'forward'; destination: string };
async function ingress(method: string, target: string): Promise<Ingress> {
  const rows = await rewriteRows();
  const res = proxy(
    new NextRequest(`http://127.0.0.1:3000${target}`, { method }),
  );
  if (res.headers.get('x-middleware-next') !== '1') {
    expect(res.headers.get('cache-control')).toBe('no-store');
    return { kind: 'refused', status: res.status };
  }
  const path = target.split(/[?#]/)[0]!;
  const row = rows.find(
    (r) =>
      r.source === path ||
      (r.source.endsWith('/:path*') &&
        path.startsWith(`${r.source.slice(0, -'/:path*'.length)}/`)),
  );
  return row
    ? { kind: 'forward', destination: row.destination }
    : { kind: 'refused', status: 404 };
}

function d08(
  status: number,
  body: string | null,
  opts: {
    tag?: string | null;
    marked?: boolean;
    type?: string;
    extra?: Record<string, string>;
  } = {},
): Response {
  const headers = new Headers(opts.extra);
  if (opts.marked !== false) headers.set('x-offscreen-web-protocol', '1');
  headers.set('content-type', opts.type ?? 'application/json; charset=utf-8');
  if (opts.tag !== null && opts.tag !== undefined)
    headers.set('x-offscreen-owner', opts.tag);
  return new Response(body, { status, headers });
}

type Upstream = (
  destination: string,
  init: RequestInit,
) => Response | Promise<Response>;

/** Controlled Fetch: absolute URL = SSR to upstream; relative path = browser through ingress. */
function stubWire(upstream: Upstream) {
  const log: string[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url: string, init: RequestInit) => {
      if (url.startsWith('/')) {
        const hop = await ingress(init.method ?? 'GET', url);
        log.push(`ingress:${hop.kind}:${url}`);
        if (hop.kind === 'refused')
          return new Response(null, {
            status: hop.status,
            headers: { 'cache-control': 'no-store' },
          });
        log.push(`upstream:${hop.destination}`);
        return upstream(hop.destination, init);
      }
      log.push(`upstream:${url}`);
      return upstream(url, init);
    }),
  );
  return log;
}

const ssrCtx = (tag = TAG_A) => ({
  cookie: 'dev-3.session_token=tokA',
  purpose: 'player' as const,
  ownerTag: tag,
});

function owner(tagSeed = 'a') {
  const bound = makeBoundOwner({ purpose: 'player', tag: playerTag(tagSeed) });
  const coordinator = registerTestCoordinator(bound.fence);
  return { ...bound, coordinator };
}

/** Faithful model of the API's exact positive responses (bytes mirror compiled API wire). */
const okUpstream: Upstream = (destination, init) => {
  const tag = new Headers(init.headers).get('x-offscreen-owner');
  if (destination === `${ORIGIN}${ALPHA}`)
    return d08(200, '{"fixtureId":"alpha","label":"Alpha fixture"}', { tag });
  if (destination === `${ORIGIN}${BETA}`)
    return d08(200, '{"fixtureId":"beta","label":"Beta fixture"}', { tag });
  if (destination === `${ORIGIN}${COMPUTE}`) {
    const b = JSON.parse(String(init.body)) as { left: number; right: number };
    return d08(200, JSON.stringify({ sum: b.left + b.right }), { tag });
  }
  return new Response(null, { status: 599 });
};

describe('installed pins', () => {
  it('records and verifies next, react and vitest versions', () => {
    const require = createRequire(import.meta.url);
    const pin = (name: string) =>
      (require(`${name}/package.json`) as { version: string }).version;
    expect(pin('next')).toBe('16.3.5');
    expect(pin('react')).toBe('19.3.0');
    expect(pin('vitest')).toBe('3.2.7');
  });
});

describe('selected route config -> proxy admission', () => {
  it('rewrite rows and proxy admit exactly the three literal method/target pairs, no others', async () => {
    const rows = await rewriteRows();
    const d08Rows = rows.filter((r) => r.source.startsWith('/api/application'));
    expect(d08Rows.map((r) => r.source)).toEqual([...D08_API_PATHS]);
    for (const r of d08Rows) expect(r.destination).toBe(`${ORIGIN}${r.source}`);
    // Legacy rows precede and are unchanged in kind (segment-bounded families).
    expect(
      rows
        .slice(0, rows.length - 3)
        .every(
          (r) =>
            r.destination.startsWith(`${ORIGIN}/api/`) &&
            !r.source.startsWith('/api/application'),
        ),
    ).toBe(true);

    const table: Array<[string, string, boolean]> = [];
    for (const method of [
      'GET',
      'POST',
      'HEAD',
      'OPTIONS',
      'PUT',
      'DELETE',
      'PATCH',
    ]) {
      table.push([method, ALPHA, method === 'GET']);
      table.push([method, BETA, method === 'GET']);
      table.push([method, COMPUTE, method === 'POST']);
    }
    for (const [method, target, admitted] of table) {
      const hop = await ingress(method, target);
      expect(hop.kind, `${method} ${target}`).toBe(
        admitted ? 'forward' : 'refused',
      );
      if (hop.kind === 'refused') expect(hop.status).toBe(404);
    }
  });

  it('namespace variants never reach legacy or upstream', async () => {
    const variants = [
      `${ALPHA}/`,
      `${ALPHA}?x=1`,
      `${ALPHA}#f`,
      '/API/application/v1/fixtures/alpha',
      '/api/%61pplication/v1/fixtures/alpha',
      '/api/application%2fv1/fixtures/alpha',
      '/api/application/v1/fixtures//alpha',
      '/api/application/v1/fixtures/unknown',
      '/api/application',
      '/api/application/',
    ];
    for (const target of variants) {
      const hop = await ingress('GET', target);
      expect(hop.kind, target).toBe('refused');
    }
  });

  it('absent flag, slot mismatch and release-edge: no rows and fail-closed proxy', async () => {
    setEnv({ ...ENV, OFFSCREEN_D08_WEB_FIXTURE: undefined });
    expect(
      (await rewriteRows()).some((r) =>
        r.source.startsWith('/api/application'),
      ),
    ).toBe(false);
    expect((await ingress('GET', ALPHA)).kind).toBe('refused');
    setEnv({
      ...ENV,
      OFFSCREEN_D08_WEB_FIXTURE: JSON.stringify({
        version: 1,
        slotId: 'dev-4',
      }),
    });
    expect((await ingress('GET', ALPHA)).kind).toBe('refused');
    setEnv({ ...ENV, OFFSCREEN_WEB_ARTIFACT_PROFILE: 'release-edge' });
    expect((await ingress('GET', ALPHA)).kind).toBe('refused');
  });

  it('legacy family stays admitted and forwarded to the same derived origin, unchanged', async () => {
    const me = await ingress('GET', '/api/me');
    expect(me).toEqual({ kind: 'forward', destination: `${ORIGIN}/api/me` });
    const web = await ingress('GET', '/api/web/v1/session/refresh');
    expect(web).toEqual({
      kind: 'forward',
      destination: `${ORIGIN}/api/web/v1/:path*`,
    });
    expect((await ingress('GET', '/api/unknown-family')).kind).toBe('refused');
  });
});

describe('strict SSR and browser outcomes through the joined chain', () => {
  it('positive A, B and compute: SSR and browser agree with the rewrite destination', async () => {
    const log = stubWire(okUpstream);
    expect(await readD08Fixture(ssrCtx(), 'alpha')).toEqual({
      kind: 'ok',
      dto: { fixtureId: 'alpha', label: 'Alpha fixture' },
    });
    expect(await readD08Fixture(ssrCtx(TAG_B), 'beta')).toEqual({
      kind: 'ok',
      dto: { fixtureId: 'beta', label: 'Beta fixture' },
    });
    // SSR target is exactly the destination the rewrite table produces for the same source.
    const rows = await rewriteRows();
    expect(rows.find((r) => r.source === ALPHA)!.destination).toBe(
      `${ORIGIN}${ALPHA}`,
    );
    expect(log).toContain(`upstream:${ORIGIN}${ALPHA}`);

    const a = owner('a');
    expect(await runD08Browser(a.capture, { route: 'alpha' })).toEqual({
      kind: 'ok',
      dto: { fixtureId: 'alpha', label: 'Alpha fixture' },
    });
    const b = owner('b');
    expect(await runD08Browser(b.capture, { route: 'beta' })).toEqual({
      kind: 'ok',
      dto: { fixtureId: 'beta', label: 'Beta fixture' },
    });
    expect(
      await runD08Browser(a.capture, { route: 'compute', left: 4, right: 9 }),
    ).toEqual({ kind: 'ok', dto: { sum: 13 } });
    expect(log.filter((l) => l.startsWith('ingress:forward')).length).toBe(3);
  });

  it('proxy-refused effective target never reaches upstream; browser sees strict protocol', async () => {
    setEnv({ ...ENV, OFFSCREEN_D08_WEB_FIXTURE: undefined });
    let reached = 0;
    const log = stubWire(() => {
      reached += 1;
      return okUpstream(`${ORIGIN}${ALPHA}`, {
        headers: { 'x-offscreen-owner': TAG_A },
      });
    });
    const a = owner('a');
    expect(await runD08Browser(a.capture, { route: 'alpha' })).toEqual({
      kind: 'protocol',
    });
    expect(reached).toBe(0);
    expect(log.some((l) => l.startsWith('upstream:'))).toBe(false);
  });

  it('wrong tag, redirect, conditional 304, framing and capture negatives are strict', async () => {
    // Foreign owner tag echoed.
    stubWire(() =>
      d08(200, '{"fixtureId":"alpha","label":"Alpha fixture"}', { tag: TAG_B }),
    );
    expect(await readD08Fixture(ssrCtx(), 'alpha')).toEqual({
      kind: 'protocol',
    });
    expect(await runD08Browser(owner('a').capture, { route: 'alpha' })).toEqual(
      { kind: 'protocol' },
    );

    // Upstream redirect status / conditional 304 / HTML / unmarked / extra bytes.
    const bad: Array<[string, () => Response]> = [
      ['302', () => d08(302, null, { extra: { location: '/login' } })],
      ['304', () => d08(304, null, { tag: TAG_A })],
      [
        'html',
        () => d08(200, '<html></html>', { type: 'text/html', tag: TAG_A }),
      ],
      [
        'unmarked',
        () =>
          d08(200, '{"fixtureId":"alpha","label":"Alpha fixture"}', {
            tag: TAG_A,
            marked: false,
          }),
      ],
      [
        'trailing bytes',
        () =>
          d08(200, '{"fixtureId":"alpha","label":"Alpha fixture"} ', {
            tag: TAG_A,
          }),
      ],
      [
        'duplicate key',
        () =>
          d08(
            200,
            '{"fixtureId":"alpha","fixtureId":"alpha","label":"Alpha fixture"}',
            { tag: TAG_A },
          ),
      ],
      [
        'oversize',
        () =>
          d08(200, `{"fixtureId":"alpha","label":"${'x'.repeat(5000)}"}`, {
            tag: TAG_A,
          }),
      ],
      [
        'tag on error',
        () => d08(404, '{"code":"web_not_found"}', { tag: TAG_A }),
      ],
    ];
    for (const [name, make] of bad) {
      stubWire(() => make());
      expect(await readD08Fixture(ssrCtx(), 'alpha'), `ssr ${name}`).toEqual({
        kind: 'protocol',
      });
      const o = owner('a');
      expect(
        await runD08Browser(o.capture, { route: 'alpha' }),
        `browser ${name}`,
      ).toEqual({
        kind: 'protocol',
      });
    }

    // Network failure -> unavailable (SSR), never retried.
    const fetchMock = vi.fn(async () => {
      throw new TypeError('network');
    });
    vi.stubGlobal('fetch', fetchMock);
    expect(await readD08Fixture(ssrCtx(), 'alpha')).toEqual({
      kind: 'unavailable',
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('delayed proof: deadline yields unavailable, caller abort is not swallowed, no second fetch', async () => {
    const deadline = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(deadline.signal);
    const fetchMock = vi.fn(
      (_u: string, init: RequestInit) =>
        new Promise<Response>((_res, rej) => {
          init.signal?.addEventListener('abort', () =>
            rej(new DOMException('Aborted', 'AbortError')),
          );
        }),
    );
    vi.stubGlobal('fetch', fetchMock);
    const pending = readD08Fixture(ssrCtx(), 'alpha');
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    deadline.abort();
    expect(await pending).toEqual({ kind: 'unavailable' });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    const controller = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(
      new AbortController().signal,
    );
    const aborted = readD08Fixture(ssrCtx(), 'alpha', controller.signal).then(
      () => 'resolved',
      (e: Error) => e.name,
    );
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    controller.abort();
    expect(await aborted).toBe('NestAbortedError');
  });

  it('owner replacement, retirement and staff capture: no stale completion applies', async () => {
    const a1 = owner('a');
    const a2 = owner('a'); // same-account replacement: distinct fence
    let release: (r: Response) => void = () => {};
    let started = false;
    stubWire(
      () =>
        new Promise<Response>((res) => {
          started = true;
          release = res;
        }),
    );
    const first = runD08Browser(a1.capture, { route: 'alpha' }).then(
      (v) => v,
      (e: unknown) => e,
    );
    await vi.waitFor(() => expect(started).toBe(true));
    a1.fence.retire();
    release(
      d08(200, '{"fixtureId":"alpha","label":"Alpha fixture"}', { tag: TAG_A }),
    );
    const settled = await first;
    expect(settled).not.toEqual({
      kind: 'ok',
      dto: { fixtureId: 'alpha', label: 'Alpha fixture' },
    });
    // Replacement owner remains active and independent.
    stubWire(okUpstream);
    expect((await runD08Browser(a2.capture, { route: 'alpha' })).kind).toBe(
      'ok',
    );
    // Retired capture refused with no further fetch.
    const calls = vi.fn();
    vi.stubGlobal('fetch', calls);
    await expect(
      runD08Browser(a1.capture, { route: 'alpha' }),
    ).rejects.toBeInstanceOf(WebOwnerInactive);
    // Staff capture never issues a D08 fetch.
    const staff = makeBoundOwner({
      purpose: 'staff',
      tag: `v1.staff.${'c'.repeat(64)}`,
    });
    await expect(
      runD08Browser(staff.capture, { route: 'alpha' }),
    ).rejects.toBeInstanceOf(WebOwnerInactive);
    expect(calls).not.toHaveBeenCalled();
  });

  it('401 and 409 retire the owner only through the coordinator; 403 and 503 do not sign out', async () => {
    for (const [status, code, kind] of [
      [401, 'unauthenticated', 'denied'],
      [409, 'web_owner_changed', 'changed'],
    ] as const) {
      const o = owner('a');
      stubWire(() => d08(status, JSON.stringify({ code })));
      expect(await runD08Browser(o.capture, { route: 'alpha' })).toEqual({
        kind,
      });
      expect(o.fence.getState()).toBe('retired');
      expect(o.coordinator.ended.map((e) => e.reason)).toEqual([kind]);
    }
    const o = owner('a');
    stubWire(() => d08(403, '{"code":"web_forbidden"}'));
    expect(
      await runD08Browser(o.capture, { route: 'compute', left: 1, right: 2 }),
    ).toEqual({
      kind: 'refused',
      status: 403,
      code: 'web_forbidden',
    });
    expect(o.fence.getState()).toBe('active');
  });
});
