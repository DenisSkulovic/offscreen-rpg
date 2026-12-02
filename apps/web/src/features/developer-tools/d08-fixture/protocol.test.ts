import { describe, expect, it, vi } from 'vitest';
import {
  d08Path,
  decodeD08Response,
  encodeCompute,
  type D08Route,
} from './protocol';

const TAG = `v1.player.${'a'.repeat(64)}`;
const OTHER_TAG = `v1.player.${'b'.repeat(64)}`;
const JSON_CT = 'application/json; charset=utf-8';
const enc = new TextEncoder();

const ALPHA = JSON.stringify({ fixtureId: 'alpha', label: 'Alpha fixture' });
const BETA = JSON.stringify({ fixtureId: 'beta', label: 'Beta fixture' });
const SUM = JSON.stringify({ sum: 13 });

type Spy = { stream: ReadableStream<Uint8Array>; cancelled: () => boolean };

function streamOf(chunks: (string | Uint8Array)[]): Spy {
  let cancelled = false;
  let i = 0;
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        if (i >= chunks.length) return controller.close();
        const c = chunks[i++]!;
        controller.enqueue(typeof c === 'string' ? enc.encode(c) : c);
      },
      cancel() {
        cancelled = true;
      },
    },
    { highWaterMark: 0 },
  ); // pull only on demand so cancel reaches an open source
  return { stream, cancelled: () => cancelled };
}

function reply(
  status: number,
  chunks: (string | Uint8Array)[],
  headers: Record<string, string | null> = {},
): { response: Response; spy: Spy } {
  const spy = streamOf(chunks);
  const h = new Headers();
  const merged: Record<string, string | null> = {
    'x-offscreen-web-protocol': '1',
    'content-type': JSON_CT,
    ...headers,
  };
  for (const [k, v] of Object.entries(merged)) if (v !== null) h.set(k, v);
  return { response: new Response(spy.stream, { status, headers: h }), spy };
}

const ok = (route: D08Route, body: string, chunks?: (string | Uint8Array)[]) =>
  reply(200, chunks ?? [body], { 'x-offscreen-owner': TAG });
const err = (status: number, code: string) =>
  reply(status, [JSON.stringify({ code })]);
const live = () => new AbortController().signal;
const decode = (
  r: Response,
  route: D08Route = 'alpha',
  tag = TAG,
  signal = live(),
  cp?: () => void,
) => decodeD08Response(r, route, tag, signal, cp);

describe('d08Path and encodeCompute', () => {
  it('maps exactly three literal paths and rejects any other route', () => {
    expect(d08Path('alpha')).toBe('/api/application/v1/fixtures/alpha');
    expect(d08Path('beta')).toBe('/api/application/v1/fixtures/beta');
    expect(d08Path('compute')).toBe('/api/application/v1/fixtures/compute');
    expect(() => d08Path('../x' as D08Route)).toThrow(TypeError);
    expect(() => d08Path('gamma' as D08Route)).toThrow(TypeError);
  });

  it('encodes only integer operands 0..999 as the fixed body', () => {
    expect(encodeCompute(4, 9)).toBe('{"left":4,"right":9}');
    expect(encodeCompute(0, 999)).toBe('{"left":0,"right":999}');
    for (const [l, r] of [
      [-1, 0],
      [0, 1000],
      [1.5, 2],
      [Number.NaN, 1],
      [Infinity, 1],
      ['4' as unknown as number, 9],
    ]) {
      expect(() => encodeCompute(l!, r!)).toThrow(RangeError);
    }
  });
});

describe('decodeD08Response success', () => {
  it.each([
    ['alpha', ALPHA, { fixtureId: 'alpha', label: 'Alpha fixture' }],
    ['beta', BETA, { fixtureId: 'beta', label: 'Beta fixture' }],
    ['compute', SUM, { sum: 13 }],
  ] as const)(
    'accepts exact 200 DTO and equal tag for %s',
    async (route, body, dto) => {
      const { response } = ok(route, body);
      expect(await decode(response, route)).toEqual({ kind: 'ok', dto });
    },
  );

  it('accepts a body split across chunks', async () => {
    const { response } = ok('alpha', ALPHA, [
      ALPHA.slice(0, 5),
      ALPHA.slice(5, 20),
      ALPHA.slice(20),
    ]);
    expect((await decode(response)).kind).toBe('ok');
  });

  it('accepts sum bounds 0 and 1998 only', async () => {
    expect(
      (await decode(ok('compute', '', ['{"sum":0}']).response, 'compute')).kind,
    ).toBe('ok');
    expect(
      (await decode(ok('compute', '', ['{"sum":1998}']).response, 'compute'))
        .kind,
    ).toBe('ok');
    for (const body of [
      '{"sum":1999}',
      '{"sum":-1}',
      '{"sum":1.5}',
      '{"sum":"13"}',
      '{"sum":1e2}',
    ]) {
      expect(
        await decode(ok('compute', '', [body]).response, 'compute'),
      ).toEqual({ kind: 'protocol' });
    }
  });

  it.each([
    ['alpha body on beta route', 'beta', ALPHA],
    ['beta body on alpha route', 'alpha', BETA],
    ['sum body on alpha route', 'alpha', SUM],
    ['wrong label', 'alpha', '{"fixtureId":"alpha","label":"Beta fixture"}'],
    [
      'extra field',
      'alpha',
      '{"fixtureId":"alpha","label":"Alpha fixture","x":1}',
    ],
    [
      'reordered keys',
      'alpha',
      '{"label":"Alpha fixture","fixtureId":"alpha"}',
    ],
    [
      'duplicate JSON key',
      'alpha',
      '{"fixtureId":"alpha","fixtureId":"alpha","label":"Alpha fixture"}',
    ],
    ['whitespace-padded', 'alpha', ` ${ALPHA}`],
    ['trailing newline', 'alpha', `${ALPHA}\n`],
    ['array', 'alpha', '[]'],
    ['null', 'alpha', 'null'],
    ['malformed JSON', 'alpha', '{"fixtureId":'],
    ['empty body', 'alpha', ''],
  ] as const)('protocol for %s', async (_n, route, body) => {
    expect(await decode(ok(route, '', [body]).response, route)).toEqual({
      kind: 'protocol',
    });
  });

  it('protocol for a UTF-8 BOM prefix and for invalid UTF-8', async () => {
    const bom = new Uint8Array([0xef, 0xbb, 0xbf, ...enc.encode(ALPHA)]);
    expect(await decode(ok('alpha', '', [bom]).response)).toEqual({
      kind: 'protocol',
    });
    const bad = new Uint8Array([
      ...enc.encode('{"fixtureId":"alpha","label":"Alpha fixture'),
      0xff,
      0x22,
      0x7d,
    ]);
    expect(await decode(ok('alpha', '', [bad]).response)).toEqual({
      kind: 'protocol',
    });
    // multibyte sequence truncated at end of stream
    expect(
      await decode(
        ok('alpha', '', [new Uint8Array([0x7b, 0xe2, 0x82])]).response,
      ),
    ).toEqual({ kind: 'protocol' });
  });
});

describe('owner tag', () => {
  it('requires the success tag to equal the capture, never adopts a foreign one', async () => {
    const foreign = reply(200, [ALPHA], { 'x-offscreen-owner': OTHER_TAG });
    expect(await decode(foreign.response)).toEqual({ kind: 'protocol' });
    expect(foreign.spy.cancelled()).toBe(true);
  });

  it.each([
    ['missing', null],
    ['malformed', 'v1.player.xyz'],
    ['uppercase hex', `v1.player.${'A'.repeat(64)}`],
    ['wrong purpose', `v1.operator.${'a'.repeat(64)}`],
    ['duplicate joined', `${TAG}, ${TAG}`],
  ])('protocol for success tag %s', async (_n, tag) => {
    expect(
      await decode(reply(200, [ALPHA], { 'x-offscreen-owner': tag }).response),
    ).toEqual({ kind: 'protocol' });
  });

  it('protocol when the initiating capture tag is itself invalid', async () => {
    for (const bad of [
      '',
      'v1.player.short',
      `v1.operator.${'a'.repeat(64)}`,
    ]) {
      expect(await decode(ok('alpha', ALPHA).response, 'alpha', bad)).toEqual({
        kind: 'protocol',
      });
    }
  });

  it('error replies must carry no owner tag', async () => {
    for (const tag of [TAG, OTHER_TAG, 'junk']) {
      const r = reply(409, ['{"code":"web_owner_changed"}'], {
        'x-offscreen-owner': tag,
      });
      expect(await decode(r.response)).toEqual({ kind: 'protocol' });
      const d = reply(401, ['{"code":"unauthenticated"}'], {
        'x-offscreen-owner': tag,
      });
      expect(await decode(d.response)).toEqual({ kind: 'protocol' });
    }
  });
});

describe('marked error classification', () => {
  it('only the exact marked pair retires: 401 unauthenticated denied, 409 web_owner_changed changed', async () => {
    expect(await decode(err(401, 'unauthenticated').response)).toEqual({
      kind: 'denied',
    });
    expect(await decode(err(409, 'web_owner_changed').response)).toEqual({
      kind: 'changed',
    });
    expect((await decode(err(401, 'unauthenticated').response)).kind).not.toBe(
      (await decode(err(409, 'web_owner_changed').response)).kind,
    );
  });

  it('marked 503 web_unavailable is unavailable, distinct from unmarked 503', async () => {
    expect(await decode(err(503, 'web_unavailable').response)).toEqual({
      kind: 'unavailable',
    });
    const unmarked = reply(503, ['{"code":"web_unavailable"}'], {
      'x-offscreen-web-protocol': null,
    });
    expect(await decode(unmarked.response)).toEqual({ kind: 'protocol' });
  });

  it.each([
    [400, 'web_malformed'],
    [403, 'invalid_origin'],
    [403, 'web_forbidden'],
    [404, 'web_not_found'],
    [413, 'web_body_too_large'],
    [428, 'web_owner_required'],
    [429, 'web_rate_limited'],
  ])('refused %i %s', async (status, code) => {
    expect(await decode(err(status, code).response)).toEqual({
      kind: 'refused',
      status,
      code,
    });
  });

  it.each([
    [409, 'unauthenticated'],
    [401, 'web_owner_changed'],
    [401, 'web_forbidden'],
    [409, 'web_unavailable'],
    [503, 'unauthenticated'],
    [403, 'web_not_found'],
    [500, 'web_unavailable'],
  ])(
    'mismatched pair %i/%s is protocol, never authoritative',
    async (status, code) => {
      expect(
        await decode(reply(status, [JSON.stringify({ code })]).response),
      ).toEqual({ kind: 'protocol' });
    },
  );

  it.each([
    ['unknown code', '{"code":"nope"}'],
    ['prototype code', '{"code":"constructor"}'],
    ['non-string code', '{"code":401}'],
    ['extra field', '{"code":"unauthenticated","message":"x"}'],
    ['missing code', '{}'],
    ['array', '[]'],
    ['duplicate key', '{"code":"unauthenticated","code":"unauthenticated"}'],
    ['malformed', '{"code":'],
  ])('401 with %s is protocol', async (_n, body) => {
    expect(await decode(reply(401, [body]).response)).toEqual({
      kind: 'protocol',
    });
  });
});

describe('response envelope', () => {
  it.each([
    [
      'HTML 200',
      () =>
        reply(200, ['<html></html>'], {
          'content-type': 'text/html; charset=utf-8',
          'x-offscreen-owner': TAG,
        }),
    ],
    [
      'unmarked 200',
      () =>
        reply(200, [ALPHA], {
          'x-offscreen-web-protocol': null,
          'x-offscreen-owner': TAG,
        }),
    ],
    [
      'unmarked 401',
      () =>
        reply(401, ['{"code":"unauthenticated"}'], {
          'x-offscreen-web-protocol': null,
        }),
    ],
    [
      'unmarked 409',
      () =>
        reply(409, ['{"code":"web_owner_changed"}'], {
          'x-offscreen-web-protocol': null,
        }),
    ],
    [
      'marker 2',
      () =>
        reply(200, [ALPHA], {
          'x-offscreen-web-protocol': '2',
          'x-offscreen-owner': TAG,
        }),
    ],
    [
      'duplicate joined marker',
      () =>
        reply(200, [ALPHA], {
          'x-offscreen-web-protocol': '1, 1',
          'x-offscreen-owner': TAG,
        }),
    ],
    [
      'wrong content type',
      () =>
        reply(200, [ALPHA], {
          'content-type': 'application/json',
          'x-offscreen-owner': TAG,
        }),
    ],
    [
      'missing content type',
      () =>
        reply(200, [ALPHA], { 'content-type': null, 'x-offscreen-owner': TAG }),
    ],
    [
      'text/plain',
      () =>
        reply(200, [ALPHA], {
          'content-type': 'text/plain',
          'x-offscreen-owner': TAG,
        }),
    ],
    ['201', () => reply(201, [ALPHA], { 'x-offscreen-owner': TAG })],
    ['500', () => reply(500, ['{"code":"web_unavailable"}'])],
    ['502', () => reply(502, ['{"code":"web_unavailable"}'])],
    ['302', () => reply(302, [''], { location: '/sign-in' })],
    ['307', () => reply(307, [''], { location: '/x' })],
  ])('protocol for %s and cancels the body', async (_n, make) => {
    const { response, spy } = make();
    expect(await decode(response)).toEqual({ kind: 'protocol' });
    expect(spy.cancelled()).toBe(true);
  });

  it('protocol for 304 and 204 (bodyless statuses)', async () => {
    for (const status of [304, 204]) {
      const h = {
        'x-offscreen-web-protocol': '1',
        'content-type': JSON_CT,
        'x-offscreen-owner': TAG,
      };
      expect(await decode(new Response(null, { status, headers: h }))).toEqual({
        kind: 'protocol',
      });
    }
  });

  it('protocol for 200 with a null body', async () => {
    const h = {
      'x-offscreen-web-protocol': '1',
      'content-type': JSON_CT,
      'x-offscreen-owner': TAG,
    };
    expect(
      await decode(new Response(null, { status: 200, headers: h })),
    ).toEqual({ kind: 'protocol' });
  });

  it.each([['redirected'], ['opaque'], ['opaqueredirect'], ['error']])(
    'protocol for response flagged %s even with a valid-looking body',
    async (flag) => {
      const { response, spy } = ok('alpha', ALPHA);
      Object.defineProperty(
        response,
        flag === 'redirected' ? 'redirected' : 'type',
        {
          value: flag === 'redirected' ? true : flag,
        },
      );
      expect(await decode(response)).toEqual({ kind: 'protocol' });
      expect(spy.cancelled()).toBe(true);
    },
  );

  it('an invalid route cast is protocol without reading', async () => {
    const { response, spy } = ok('alpha', ALPHA);
    expect(await decode(response, 'x' as D08Route)).toEqual({
      kind: 'protocol',
    });
    expect(spy.cancelled()).toBe(true);
  });
});

describe('4096-byte bound', () => {
  const sized = (n: number) => {
    const prefix = '{"code":"web_malformed","pad":"';
    return prefix + 'a'.repeat(n - prefix.length - 2) + '"}';
  };

  it('4096 bytes reaches parsing (rejected there, not by size) and 4097 is cut and cancelled', async () => {
    const at = reply(400, [sized(4096)]);
    expect(await decode(at.response)).toEqual({ kind: 'protocol' });
    expect(at.spy.cancelled()).toBe(false);
    const over = reply(400, [sized(4097)]);
    expect(await decode(over.response)).toEqual({ kind: 'protocol' });
    expect(over.spy.cancelled()).toBe(true);
  });

  it('counts decoded bytes across chunks and cancels at the crossing chunk', async () => {
    const big = 'x'.repeat(4097);
    const pulls = vi.fn();
    let cancelled = false;
    let n = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        pulls();
        n += 1;
        if (n > 50) return c.close();
        c.enqueue(enc.encode(big.slice(0, 1024)));
      },
      cancel() {
        cancelled = true;
      },
    });
    const response = new Response(stream, {
      status: 200,
      headers: {
        'x-offscreen-web-protocol': '1',
        'content-type': JSON_CT,
        'x-offscreen-owner': TAG,
      },
    });
    expect(await decode(response)).toEqual({ kind: 'protocol' });
    expect(cancelled).toBe(true);
    // 4 chunks fit (4096), the 5th crosses; no unbounded draining (reads ahead stay small).
    expect(pulls.mock.calls.length).toBeLessThan(10);
  });

  it('multibyte content is measured in bytes not characters', async () => {
    const body = `{"code":"${'é'.repeat(2100)}"}`;
    expect(enc.encode(body).byteLength).toBeGreaterThan(4096);
    expect(body.length).toBeLessThan(4096);
    const r = reply(400, [body]);
    expect(await decode(r.response)).toEqual({ kind: 'protocol' });
    expect(r.spy.cancelled()).toBe(true);
  });

  it('a declared small content-length does not bypass the stream bound', async () => {
    const r = reply(400, ['x'.repeat(5000)], { 'content-length': '10' });
    expect(await decode(r.response)).toEqual({ kind: 'protocol' });
    expect(r.spy.cancelled()).toBe(true);
  });
});

describe('abort, checkpoint and late read', () => {
  it('rejects with the abort and cancels the stream when already aborted', async () => {
    const ctl = new AbortController();
    ctl.abort();
    const { response, spy } = ok('alpha', ALPHA);
    await expect(
      decode(response, 'alpha', TAG, ctl.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
    expect(spy.cancelled()).toBe(true);
  });

  it('aborting while the stream is stalled rejects (not a protocol outcome) and cancels', async () => {
    const ctl = new AbortController();
    let cancelled = false;
    const stream = new ReadableStream<Uint8Array>({
      pull: () => new Promise<void>(() => undefined),
      cancel() {
        cancelled = true;
      },
    });
    const response = new Response(stream, {
      status: 200,
      headers: {
        'x-offscreen-web-protocol': '1',
        'content-type': JSON_CT,
        'x-offscreen-owner': TAG,
      },
    });
    const p = decode(response, 'alpha', TAG, ctl.signal);
    const settled = p.then(
      () => 'resolved',
      (e: unknown) => (e as Error).name,
    );
    await Promise.resolve();
    ctl.abort();
    expect(await settled).toBe('AbortError');
    expect(cancelled).toBe(true);
  });

  it('abort between chunks never yields a late DTO', async () => {
    const ctl = new AbortController();
    const half = Math.floor(ALPHA.length / 2);
    let i = 0;
    const parts = [ALPHA.slice(0, half), ALPHA.slice(half)];
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (i === 1) ctl.abort();
        if (i >= parts.length) return c.close();
        c.enqueue(enc.encode(parts[i++]!));
      },
    });
    const response = new Response(stream, {
      status: 200,
      headers: {
        'x-offscreen-web-protocol': '1',
        'content-type': JSON_CT,
        'x-offscreen-owner': TAG,
      },
    });
    await expect(
      decode(response, 'alpha', TAG, ctl.signal),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });

  it('a throwing checkpoint (owner retired) propagates, cancels and returns no DTO', async () => {
    const retired = new Error('retired');
    let calls = 0;
    const { response, spy } = ok('alpha', ALPHA);
    await expect(
      decode(response, 'alpha', TAG, live(), () => {
        calls += 1;
        if (calls === 2) throw retired;
      }),
    ).rejects.toBe(retired);
    expect(spy.cancelled()).toBe(true);
  });

  it('invokes the checkpoint at headers, per chunk and before projection', async () => {
    const cp = vi.fn();
    const { response } = ok('alpha', ALPHA, [
      ALPHA.slice(0, 10),
      ALPHA.slice(10),
    ]);
    expect((await decode(response, 'alpha', TAG, live(), cp)).kind).toBe('ok');
    expect(cp.mock.calls.length).toBeGreaterThanOrEqual(5);
  });

  it('a stream fault mid-body is protocol, not a DTO', async () => {
    let i = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(c) {
        if (i++ === 0) c.enqueue(enc.encode(ALPHA.slice(0, 8)));
        else c.error(new TypeError('network'));
      },
    });
    const response = new Response(stream, {
      status: 200,
      headers: {
        'x-offscreen-web-protocol': '1',
        'content-type': JSON_CT,
        'x-offscreen-owner': TAG,
      },
    });
    expect(await decode(response)).toEqual({ kind: 'protocol' });
  });
});
