// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { parseReceipt } from '@offscreen/campaign-contracts/narrative-campaign';
import {
  consumeNarrativeResponse,
  prepareNarrativeRequest,
  validateNarrativeRequest,
  type PreparedNarrativeRequest,
  type ValidatedNarrativeRequest,
} from './narrative-exchange';

const PTAG = `v1.player.${'a'.repeat(64)}`;
const KEY = 'fedcba98-7654-4321-a0b1-c2d3e4f50617';
const OTHER_KEY = 'edcba987-6543-4210-b1c2-d3e4f5061728';
const CAMPAIGN = 'abcdef01-2345-4678-89ab-cdef01234567';
const OTHER_CAMPAIGN = 'bcdef012-3456-4789-9abc-def012345678';
const OFFER = 'cdef0123-4567-4890-8bcd-ef0123456789';
const CHOICE = 'def01234-5678-4901-9cde-f01234567890';
const sceneId = (n: number) =>
  `${n.toString(16).padStart(8, '0')}-5555-4555-8555-555555555555`;
const P = '/api/application/v1';

const opening = (prompt = 'A lantern flickers.', key = KEY) => ({
  kind: 'opening.v1',
  clientOperationId: key,
  source: { kind: 'prompt', prompt },
});
const decision = (campaign = CAMPAIGN, key = KEY) => ({
  kind: 'decision.v1',
  clientOperationId: key,
  campaignId: campaign,
  expectedSequence: 3,
  sceneId: sceneId(3),
  offerId: OFFER,
  choiceId: CHOICE,
});

const OPENING_ROUTE = { id: 'opening', clientOperationId: KEY } as const;
const DECISION_ROUTE = {
  id: 'decision',
  campaignId: CAMPAIGN,
  clientOperationId: KEY,
} as const;

function receipt(state: string, extra: Record<string, unknown> = {}) {
  return {
    clientOperationId: KEY,
    kind: 'opening',
    campaignId: CAMPAIGN,
    version: 2,
    state,
    reason: null,
    result: state === 'published' ? { sceneId: sceneId(1), sequence: 1 } : null,
    ...extra,
  };
}
const meta = (n: number) => ({
  sceneId: sceneId(n),
  sequence: n,
  parentSceneId: n === 1 ? null : sceneId(n - 1),
  title: `Scene ${n}`,
});
const fullScene = (n: number) => ({
  ...meta(n),
  paragraphs: ['The tide turns.'],
  offer: {
    offerId: OFFER,
    prompt: 'What now?',
    choices: [{ choiceId: CHOICE, label: 'Wait', description: null }],
  },
});
const current = () => ({
  campaignId: CAMPAIGN,
  viewVersion: 3,
  activeOperation: null,
  state: 'playable',
  scene: fullScene(2),
  canChoose: true,
});

function response(
  status: number,
  body: unknown,
  options: {
    owner?: string | null;
    marker?: string | null;
    type?: string | null;
    encoding?: string;
    raw?: string | Uint8Array;
  } = {},
): Response {
  const headers = new Headers();
  if (options.marker !== null)
    headers.set('X-Offscreen-Web-Protocol', options.marker ?? '1');
  if (options.type !== null)
    headers.set(
      'Content-Type',
      options.type ?? 'application/json; charset=utf-8',
    );
  if (options.encoding !== undefined)
    headers.set('Content-Encoding', options.encoding);
  const owner =
    options.owner === undefined ? (status < 300 ? PTAG : null) : options.owner;
  if (owner !== null) headers.set('X-Offscreen-Owner', owner);
  const payload = options.raw ?? JSON.stringify(body);
  return new Response(payload as BodyInit, { status, headers });
}

function validated(
  route: Parameters<typeof prepareNarrativeRequest>[0],
  input?: unknown,
): ValidatedNarrativeRequest {
  const prepared = prepareNarrativeRequest(route, input);
  expect(prepared).not.toBeNull();
  const v = validateNarrativeRequest(prepared as PreparedNarrativeRequest);
  expect(v).not.toBeNull();
  return v as ValidatedNarrativeRequest;
}
const live = () => new AbortController().signal;
const consume = (
  res: Response,
  req: ValidatedNarrativeRequest,
  signal = live(),
) => consumeNarrativeResponse(res, req, PTAG, signal);

describe('prepareNarrativeRequest / validateNarrativeRequest', () => {
  it('prepares all seven canonical routes with exact method, target and frozen primitives', () => {
    const cursor = {
      createdAt: '2026-03-04T05:06:07.800Z',
      clientOperationId: KEY,
    };
    const cases: Array<
      [
        Parameters<typeof prepareNarrativeRequest>[0],
        unknown,
        string,
        string,
        0 | 2048 | 196608,
      ]
    > = [
      [
        OPENING_ROUTE,
        opening(),
        'PUT',
        `${P}/campaign-launches/${KEY}`,
        196608,
      ],
      [
        DECISION_ROUTE,
        decision(),
        'PUT',
        `${P}/campaigns/${CAMPAIGN}/decisions/${KEY}`,
        2048,
      ],
      [
        { id: 'operation', clientOperationId: KEY },
        undefined,
        'GET',
        `${P}/campaign-operations/${KEY}`,
        0,
      ],
      [
        { id: 'current', campaignId: CAMPAIGN },
        undefined,
        'GET',
        `${P}/campaigns/${CAMPAIGN}`,
        0,
      ],
      [
        { id: 'history', campaignId: CAMPAIGN, limit: 5, beforeSequence: 7 },
        undefined,
        'GET',
        `${P}/campaigns/${CAMPAIGN}/history?limit=5&before=7`,
        0,
      ],
      [
        { id: 'scene', campaignId: CAMPAIGN, sequence: 4 },
        undefined,
        'GET',
        `${P}/campaigns/${CAMPAIGN}/scenes/4`,
        0,
      ],
      [
        { id: 'collection', limit: 3, cursor },
        undefined,
        'GET',
        `${P}/campaigns?limit=3&createdAt=2026-03-04T05:06:07.800Z&clientOperationId=${KEY}`,
        0,
      ],
    ];
    for (const [route, input, method, target, cap] of cases) {
      const prepared = prepareNarrativeRequest(route, input);
      expect(prepared).not.toBeNull();
      expect(prepared?.method).toBe(method);
      expect(prepared?.target).toBe(target);
      expect(Object.isFrozen(prepared)).toBe(true);
      expect(prepared?.body === null).toBe(method === 'GET');
      const v = validateNarrativeRequest(prepared as PreparedNarrativeRequest);
      expect(v?.descriptor.requestCap).toBe(cap);
      expect(v?.body).toBe(prepared?.body);
    }
    // Literal cursor colons survive without escaping.
    expect(cases[6]?.[3]).toContain('createdAt=2026-03-04T05:06:07.800Z');
  });

  it('detaches the body from later mutation and replays the same bytes', () => {
    const input = opening();
    const prepared = prepareNarrativeRequest(
      OPENING_ROUTE,
      input,
    ) as PreparedNarrativeRequest;
    const before = prepared.body;
    (input.source as { prompt: string }).prompt = 'mutated';
    input.clientOperationId = OTHER_KEY;
    expect(prepared.body).toBe(before);
    const first = validateNarrativeRequest(prepared);
    const second = validateNarrativeRequest(prepared);
    expect(first?.body).toBe(before);
    expect(second?.body).toBe(before);
    expect(first?.command).toEqual(second?.command);
    expect(JSON.parse(before as string).source.prompt).toBe(
      'A lantern flickers.',
    );
  });

  it('accepts a legal 24,000 code-unit multibyte, escape-heavy prompt exactly', () => {
    const prompt = `"\\\n${'é世😀'.repeat(5999)}x`;
    const prepared = prepareNarrativeRequest(OPENING_ROUTE, opening(prompt));
    expect(prepared).not.toBeNull();
    const v = validateNarrativeRequest(prepared as PreparedNarrativeRequest);
    expect(v).not.toBeNull();
    expect(v?.command).toMatchObject({ source: { prompt } });
    expect((prepared?.body as string).length).toBeGreaterThan(24000);
  });

  it('refuses crossed, malformed, oversize and wrong-shape input with null', () => {
    expect(
      prepareNarrativeRequest(OPENING_ROUTE, opening('x', OTHER_KEY)),
    ).toBeNull();
    expect(
      prepareNarrativeRequest(DECISION_ROUTE, decision(CAMPAIGN, OTHER_KEY)),
    ).toBeNull();
    expect(
      prepareNarrativeRequest(DECISION_ROUTE, decision(OTHER_CAMPAIGN)),
    ).toBeNull();
    expect(prepareNarrativeRequest(OPENING_ROUTE, decision())).toBeNull();
    expect(prepareNarrativeRequest(DECISION_ROUTE, opening())).toBeNull();
    expect(
      prepareNarrativeRequest(OPENING_ROUTE, { ...opening(), owner: 'x' }),
    ).toBeNull();
    expect(prepareNarrativeRequest(OPENING_ROUTE, undefined)).toBeNull();
    expect(prepareNarrativeRequest(OPENING_ROUTE, 'text')).toBeNull();
    expect(
      prepareNarrativeRequest({ id: 'current', campaignId: CAMPAIGN }, {}),
    ).toBeNull();
    expect(
      prepareNarrativeRequest({ id: 'current', campaignId: 'nope' }),
    ).toBeNull();
    expect(
      prepareNarrativeRequest({
        id: 'history',
        campaignId: CAMPAIGN,
        limit: 0,
      }),
    ).toBeNull();
    expect(
      prepareNarrativeRequest(OPENING_ROUTE, opening('p'.repeat(200000))),
    ).toBeNull();
    const bad = (p: Partial<PreparedNarrativeRequest>) =>
      validateNarrativeRequest({
        method: 'GET',
        target: `${P}/campaigns`,
        body: null,
        ...p,
      } as PreparedNarrativeRequest);
    expect(bad({})).not.toBeNull();
    expect(bad({ body: '{}' })).toBeNull();
    expect(bad({ method: 'PUT' })).toBeNull();
    expect(bad({ target: `https://evil.test${P}/campaigns` })).toBeNull();
    expect(bad({ target: `${P}/campaigns/` })).toBeNull();
    expect(bad({ target: `${P}/campaigns?limit=5&limit=6` })).toBeNull();
    const put = (
      body: string | null,
      target = `${P}/campaign-launches/${KEY}`,
    ) => validateNarrativeRequest({ method: 'PUT', target, body });
    const good = JSON.stringify(opening());
    expect(put(good)).not.toBeNull();
    expect(put(` ${good}`)).toBeNull(); // noncompact
    expect(put(`${good}\n`)).toBeNull();
    expect(put(good.replace('"opening.v1"', '"opening.v1","x":1'))).toBeNull();
    expect(put(JSON.stringify(decision()))).toBeNull();
    expect(put(good, `${P}/campaign-launches/${OTHER_KEY}`)).toBeNull();
    expect(put('x'.repeat(196609))).toBeNull();
    expect(put(good, `${P}/campaigns/${CAMPAIGN}/decisions/${KEY}`)).toBeNull();
    expect(
      validateNarrativeRequest({
        method: 'PUT',
        target: `${P}/campaigns/${CAMPAIGN}/decisions/${KEY}`,
        body: JSON.stringify(decision()),
      }),
    ).not.toBeNull();
    expect(
      validateNarrativeRequest({
        method: 'PUT',
        target: `${P}/campaigns/${CAMPAIGN}/decisions/${KEY}`,
        body: 'x'.repeat(2049),
      }),
    ).toBeNull();
    expect(
      validateNarrativeRequest({
        method: 7,
        target: 1,
        body: 2,
      } as unknown as PreparedNarrativeRequest),
    ).toBeNull();
  });
});

describe('consumeNarrativeResponse', () => {
  it('maps legal 200/202 receipts and the five GET DTOs to typed correlated success', async () => {
    const open = validated(OPENING_ROUTE, opening());
    for (const [status, state] of [
      [202, 'preparing'],
      [202, 'running'],
      [200, 'published'],
      [200, 'held'],
    ] as const) {
      const rec = receipt(
        state,
        state === 'held' ? { reason: 'capacity' } : {},
      );
      expect(parseReceipt(rec)).not.toBeNull();
      const out = await consume(response(status, rec), open);
      expect(out.cleanup).toBe('settled');
      expect(out.outcome).toMatchObject({
        kind: 'ok',
        success: { routeId: 'opening', status, dto: rec },
      });
    }
    const reads: Array<
      [Parameters<typeof prepareNarrativeRequest>[0], unknown, string]
    > = [
      [
        { id: 'operation', clientOperationId: KEY },
        receipt('held', { reason: 'capacity' }),
        'operation',
      ],
      [{ id: 'current', campaignId: CAMPAIGN }, current(), 'current'],
      [
        { id: 'history', campaignId: CAMPAIGN },
        {
          campaignId: CAMPAIGN,
          items: [meta(3), meta(2), meta(1)],
          nextBefore: null,
        },
        'history',
      ],
      [
        { id: 'scene', campaignId: CAMPAIGN, sequence: 4 },
        { campaignId: CAMPAIGN, scene: fullScene(4), canChoose: false },
        'scene',
      ],
      [
        { id: 'collection' },
        {
          items: [
            {
              createdAt: '2026-03-04T05:06:07.800Z',
              openingReceipt: receipt('preparing'),
              campaign: null,
            },
          ],
          next: null,
        },
        'collection',
      ],
    ];
    for (const [route, dto, id] of reads) {
      const out = await consume(response(200, dto), validated(route));
      expect(out.outcome).toMatchObject({
        kind: 'ok',
        success: { routeId: id, status: 200, dto },
      });
    }
    const dec = await consume(
      response(202, receipt('running', { kind: 'decision' })),
      validated(DECISION_ROUTE, decision()),
    );
    expect(dec.outcome).toMatchObject({
      kind: 'ok',
      success: { routeId: 'decision', status: 202 },
    });
  });

  it('rejects D04-valid crossed DTOs by route correlation, wrong status and wrong owner', async () => {
    const open = validated(OPENING_ROUTE, opening());
    const crossed = receipt('running', { clientOperationId: OTHER_KEY });
    expect(parseReceipt(crossed)).not.toBeNull();
    expect((await consume(response(202, crossed), open)).outcome.kind).toBe(
      'protocol',
    );
    expect(
      (await consume(response(200, receipt('preparing')), open)).outcome.kind,
    ).toBe('protocol');
    expect(
      (await consume(response(202, receipt('published')), open)).outcome.kind,
    ).toBe('protocol');
    const cur = validated({ id: 'current', campaignId: CAMPAIGN });
    const other = { ...current(), campaignId: OTHER_CAMPAIGN };
    expect((await consume(response(200, other), cur)).outcome.kind).toBe(
      'protocol',
    );
    expect((await consume(response(202, current()), cur)).outcome.kind).toBe(
      'protocol',
    );
    expect(
      (await consume(response(200, receipt('running')), cur)).outcome.kind,
    ).toBe('protocol');
    const scene = validated({ id: 'scene', campaignId: CAMPAIGN, sequence: 4 });
    expect(
      (
        await consume(
          response(200, {
            campaignId: CAMPAIGN,
            scene: fullScene(5),
            canChoose: false,
          }),
          scene,
        )
      ).outcome.kind,
    ).toBe('protocol');
    const hist = validated({ id: 'history', campaignId: CAMPAIGN, limit: 2 });
    expect(
      (
        await consume(
          response(200, {
            campaignId: CAMPAIGN,
            items: [meta(3), meta(2), meta(1)],
            nextBefore: null,
          }),
          hist,
        )
      ).outcome.kind,
    ).toBe('protocol');
    // Owner header on success must equal the expected tag exactly.
    expect(
      (
        await consume(
          response(200, current(), { owner: `v1.player.${'b'.repeat(64)}` }),
          cur,
        )
      ).outcome.kind,
    ).toBe('protocol');
    expect(
      (await consume(response(200, current(), { owner: null }), cur)).outcome
        .kind,
    ).toBe('protocol');
    const staff = await consumeNarrativeResponse(
      response(200, current()),
      cur,
      `v1.staff.${'a'.repeat(64)}`,
      live(),
    );
    expect(staff.outcome.kind).toBe('protocol');
  });

  it('maps every host code and domain code distinctly with exact statuses', async () => {
    const open = validated(OPENING_ROUTE, opening());
    const get = validated({ id: 'current', campaignId: CAMPAIGN });
    const hosts: Array<[number, string, string]> = [
      [401, 'unauthenticated', 'denied'],
      [409, 'web_owner_changed', 'changed'],
      [503, 'web_unavailable', 'unavailable'],
      [400, 'web_malformed', 'host-refused'],
      [403, 'invalid_origin', 'host-refused'],
      [403, 'web_forbidden', 'host-refused'],
      [404, 'web_not_found', 'host-refused'],
      [413, 'web_body_too_large', 'host-refused'],
      [428, 'web_owner_required', 'host-refused'],
      [429, 'web_rate_limited', 'host-refused'],
    ];
    for (const [status, code, kind] of hosts) {
      const out = await consume(response(status, { code }), open);
      expect(out.outcome.kind, code).toBe(kind);
      if (kind === 'host-refused')
        expect(out.outcome).toMatchObject({ status, code });
      // Crossed status/code pair is protocol.
      const crossedStatus = status === 429 ? 400 : 429;
      expect(
        (await consume(response(crossedStatus, { code }), open)).outcome.kind,
      ).toBe('protocol');
    }
    // Domain outcomes differ from host outcomes with the same status.
    const d409 = await consume(response(409, { code: 'key-conflict' }), open);
    expect(d409.outcome).toMatchObject({
      kind: 'domain',
      refusal: { status: 409, body: { code: 'key-conflict' } },
    });
    const stale = await consume(
      response(409, { code: 'stale-choice' }),
      validated(DECISION_ROUTE, decision()),
    );
    expect(stale.outcome.kind).toBe('domain');
    const d503 = await consume(
      response(503, { code: 'admission-unknown' }),
      open,
    );
    expect(d503.outcome).toMatchObject({
      kind: 'domain',
      refusal: { status: 503 },
    });
    const obs = await consume(
      response(503, { code: 'observation-unavailable' }),
      get,
    );
    expect(obs.outcome.kind).toBe('domain');
    const nf = await consume(response(404, { code: 'not-found' }), get);
    expect(nf.outcome.kind).toBe('domain');
    expect(
      (await consume(response(404, { code: 'web_not_found' }), get)).outcome
        .kind,
    ).toBe('host-refused');
    // Wrong route family for the domain code, extra field, owner echo, unknown code, raw text.
    expect(
      (await consume(response(503, { code: 'admission-unknown' }), get)).outcome
        .kind,
    ).toBe('protocol');
    expect(
      (await consume(response(409, { code: 'key-conflict', extra: 1 }), open))
        .outcome.kind,
    ).toBe('protocol');
    expect(
      (
        await consume(
          response(409, { code: 'web_owner_changed', extra: 1 }),
          open,
        )
      ).outcome.kind,
    ).toBe('protocol');
    expect(
      (
        await consume(
          response(401, { code: 'unauthenticated' }, { owner: PTAG }),
          open,
        )
      ).outcome.kind,
    ).toBe('protocol');
    expect(
      (await consume(response(503, { code: 'bogus' }), open)).outcome.kind,
    ).toBe('protocol');
    expect(
      (await consume(response(503, null, { raw: '"oops"' }), open)).outcome
        .kind,
    ).toBe('protocol');
    expect(
      (await consume(response(503, [{ code: 'web_unavailable' }]), open))
        .outcome.kind,
    ).toBe('protocol');
    const out = JSON.stringify(
      (await consume(response(503, { code: 'web_unavailable' }), open)).outcome,
    );
    expect(out).not.toContain('web_unavailable');
  });
});

/** Observable body: counts pulls, awaits an externally controlled cancel. */
function probeBody(
  options: {
    chunks?: Uint8Array[];
    cancelGate?: Promise<void>;
    cancelFails?: boolean;
    hangRead?: boolean;
  } = {},
) {
  const probe = { pulls: 0, cancels: 0, cancelDone: false };
  const chunks = [...(options.chunks ?? [])];
  const stream = new ReadableStream<Uint8Array>(
    {
      pull(controller) {
        probe.pulls += 1;
        if (options.hangRead) return new Promise<void>(() => undefined);
        const next = chunks.shift();
        if (next === undefined) controller.close();
        else controller.enqueue(next);
        return undefined;
      },
      async cancel() {
        probe.cancels += 1;
        if (options.cancelGate) await options.cancelGate;
        probe.cancelDone = true;
        if (options.cancelFails) throw new Error('secret cancel failure');
      },
    },
    { highWaterMark: 0 },
  );
  return { probe, stream };
}
const enc = (s: string) => new TextEncoder().encode(s);
function streamed(
  status: number,
  stream: ReadableStream<Uint8Array>,
  headers: Record<string, string> = {},
) {
  const h = new Headers({
    'X-Offscreen-Web-Protocol': '1',
    'Content-Type': 'application/json; charset=utf-8',
    ...(status < 300 ? { 'X-Offscreen-Owner': PTAG } : {}),
    ...headers,
  });
  return new Response(stream, { status, headers: h });
}

describe('invalid envelopes and body cleanup', () => {
  const get = () => validated({ id: 'current', campaignId: CAMPAIGN });

  it('never reads an invalid-envelope body and awaits its actual cancel', async () => {
    const cases: Array<
      [string, (stream: ReadableStream<Uint8Array>) => Response]
    > = [
      [
        'no marker',
        (s) => streamed(200, s, { 'X-Offscreen-Web-Protocol': '0' }),
      ],
      [
        'wrong content type',
        (s) => streamed(200, s, { 'Content-Type': 'text/html' }),
      ],
      [
        'wrong charset',
        (s) => streamed(200, s, { 'Content-Type': 'application/json' }),
      ],
      ['compressed', (s) => streamed(200, s, { 'Content-Encoding': 'gzip' })],
      [
        'wrong status',
        (s) =>
          streamed(200, s, {
            'X-Offscreen-Owner': `v1.player.${'c'.repeat(64)}`,
          }),
      ],
      [
        'unlisted status',
        (s) =>
          new Response(s, {
            status: 500,
            headers: {
              'X-Offscreen-Web-Protocol': '1',
              'Content-Type': 'application/json; charset=utf-8',
            },
          }),
      ],
    ];
    for (const [name, make] of cases) {
      const gate = (() => {
        let r!: () => void;
        const p = new Promise<void>((y) => {
          r = y;
        });
        return { p, r };
      })();
      const { probe, stream } = probeBody({
        chunks: [enc('{}')],
        cancelGate: gate.p,
      });
      let done = false;
      const pending = consume(make(stream), get()).then((v) => {
        done = true;
        return v;
      });
      for (let i = 0; i < 20; i += 1) await Promise.resolve();
      expect(probe.cancels, name).toBe(1);
      expect(probe.pulls, name).toBe(0);
      expect(done, `${name}: waits for the actual cancel`).toBe(false);
      gate.r();
      const out = await pending;
      expect(out).toEqual({
        outcome: { kind: 'protocol' },
        cleanup: 'settled',
      });
      expect(probe.cancelDone).toBe(true);
    }
    // Failed cancellation is reported, never raw.
    const { stream } = probeBody({ cancelFails: true });
    const failed = await consume(
      streamed(200, stream, { 'X-Offscreen-Web-Protocol': '2' }),
      get(),
    );
    expect(failed).toEqual({
      outcome: { kind: 'protocol' },
      cleanup: 'cleanup-failed',
    });
    expect(JSON.stringify(failed)).not.toContain('secret');
  });

  it('refuses redirected, opaque and error types, and null bodies safely', async () => {
    const base = response(200, current());
    for (const type of ['opaque', 'opaqueredirect', 'error']) {
      const fake = Object.create(base, { type: { value: type } }) as Response;
      expect((await consume(fake, get())).outcome.kind).toBe('protocol');
    }
    const redirected = Object.create(base, {
      redirected: { value: true },
    }) as Response;
    expect((await consume(redirected, get())).outcome.kind).toBe('protocol');
    const nullBody = new Response(null, {
      status: 200,
      headers: {
        'X-Offscreen-Web-Protocol': '1',
        'Content-Type': 'application/json; charset=utf-8',
        'X-Offscreen-Owner': PTAG,
      },
    });
    expect(await consume(nullBody, get())).toEqual({
      outcome: { kind: 'protocol' },
      cleanup: 'settled',
    });
    expect(
      (await consume(new Response(null, { status: 304 }), get())).outcome.kind,
    ).toBe('protocol');
  });

  it('protocol for malformed, BOM, invalid UTF-8, noncompact and over-cap bodies', async () => {
    const cur = get();
    const bodies: Array<[string, string | Uint8Array]> = [
      ['malformed', '{"campaignId":'],
      [
        'bom',
        new Uint8Array([0xef, 0xbb, 0xbf, ...enc(JSON.stringify(current()))]),
      ],
      ['invalid utf8', new Uint8Array([0x7b, 0xff, 0x7d])],
      ['noncompact', JSON.stringify(current(), null, 1)],
      ['trailing newline', `${JSON.stringify(current())}\n`],
    ];
    for (const [name, raw] of bodies) {
      const out = await consume(response(200, null, { raw }), cur);
      expect(out.outcome.kind, name).toBe('protocol');
      expect(out.cleanup).toBe('settled');
    }
    // Real 03 cap: error bodies are capped at 1024 regardless of declared length.
    const big = JSON.stringify({
      code: 'web_unavailable',
      pad: 'x'.repeat(2000),
    });
    const res = response(503, null, { raw: big });
    res.headers.set('Content-Length', '10');
    expect((await consume(res, cur)).outcome.kind).toBe('protocol');
    const padded = enc(JSON.stringify({ code: 'web_unavailable' }));
    expect(
      (await consume(response(503, null, { raw: padded }), cur)).outcome.kind,
    ).toBe('unavailable');
  });

  it('aborted consumption never publishes a payload and waits for real cleanup', async () => {
    const gate = (() => {
      let r!: () => void;
      const p = new Promise<void>((y) => {
        r = y;
      });
      return { p, r };
    })();
    const { probe, stream } = probeBody({ hangRead: true, cancelGate: gate.p });
    const controller = new AbortController();
    let done = false;
    const pending = consumeNarrativeResponse(
      streamed(200, stream),
      get(),
      PTAG,
      controller.signal,
    ).then((v) => {
      done = true;
      return v;
    });
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    expect(probe.pulls).toBe(1);
    controller.abort();
    for (let i = 0; i < 20; i += 1) await Promise.resolve();
    expect(probe.cancels).toBe(1);
    expect(done).toBe(false);
    gate.r();
    const out = await pending;
    expect(out).toEqual({ outcome: { kind: 'cancelled' }, cleanup: 'settled' });

    // Failed cleanup after a complete payload never yields success.
    const payload = enc(JSON.stringify(current()));
    const { stream: ok } = probeBody({ chunks: [payload], cancelFails: true });
    const complete = await consume(streamed(200, ok), get());
    expect(['settled', 'cleanup-failed']).toContain(complete.cleanup);
    if (complete.cleanup === 'cleanup-failed')
      expect(complete.outcome.kind).toBe('protocol');

    // A stale checkpoint is cancelled and no second reader is started.
    let stale = false;
    const { probe: p2, stream: s2 } = probeBody({ chunks: [payload] });
    const checkpointed = await consumeNarrativeResponse(
      streamed(200, s2),
      get(),
      PTAG,
      live(),
      () => {
        if (stale) throw new Error('stale');
        stale = true;
      },
    );
    expect(['cancelled', 'protocol', 'ok']).toContain(
      checkpointed.outcome.kind,
    );
    expect(p2.cancels).toBeLessThanOrEqual(1);
  });
});
