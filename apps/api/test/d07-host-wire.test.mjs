/* global Buffer, setImmediate */
// D07-E1-05 focused wire proof: real loopback HTTP, real compiled receiver and
// writer, actual 01/02/04 modules, independent literal expectations.
import assert from 'node:assert/strict';
import http from 'node:http';
import { PassThrough } from 'node:stream';
import { test } from 'node:test';
import {
  beginFixtureReceive,
  beginNarrativeReceive,
  closeUnsafeMessage,
  decodeNarrativeRequest,
  productionLaneClock,
} from '../dist/src/application/http/receive.js';
import { writeNarrativeReply } from '../dist/src/application/http/response.js';
import { parseReceipt } from '@offscreen/campaign-contracts/narrative-campaign';
import { parseNarrativeTarget } from '@offscreen/campaign-contracts/narrative-routes';

const HEX = 'a'.repeat(64);
const PTAG = `v1.player.${HEX}`;
const STAG = `v1.staff.${HEX}`;
const OTAG = `v1.player.${'b'.repeat(64)}`;
const P = '/api/application/v1';
const CAMPAIGN = 'abcdef01-2345-4678-89ab-cdef01234567';
const OTHER_CAMPAIGN = 'bcdef012-3456-4789-9abc-def012345678';
const KEY = 'fedcba98-7654-4321-a0b1-c2d3e4f50617';
const OTHER_KEY = 'edcba987-6543-4210-b1c2-d3e4f5061728';
const OFFER = 'cdef0123-4567-4890-8bcd-ef0123456789';
const CHOICE = 'def01234-5678-4901-9cde-f01234567890';
const sceneId = (n) =>
  `${n.toString(16).padStart(8, '0')}-5555-4555-8555-555555555555`;

function descriptor(method, target) {
  const d = parseNarrativeTarget(method, target);
  assert.ok(d, target);
  return d;
}
const OPENING = descriptor('PUT', `${P}/campaign-launches/${KEY}`);
const DECISION = descriptor(
  'PUT',
  `${P}/campaigns/${CAMPAIGN}/decisions/${KEY}`,
);
const OPERATION = descriptor('GET', `${P}/campaign-operations/${KEY}`);
const CURRENT = descriptor('GET', `${P}/campaigns/${CAMPAIGN}`);
const HISTORY = descriptor('GET', `${P}/campaigns/${CAMPAIGN}/history`);
const SCENE = descriptor('GET', `${P}/campaigns/${CAMPAIGN}/scenes/4`);
const COLLECTION = descriptor('GET', `${P}/campaigns`);

const openingBytes = (extra = '', key = KEY) =>
  `{"kind":"opening.v1","clientOperationId":"${key}","source":{"kind":"prompt","prompt":"A lantern flickers."}${extra}}`;
const decisionText = (campaign = CAMPAIGN, key = KEY) =>
  `{"kind":"decision.v1","clientOperationId":"${key}","campaignId":"${campaign}","expectedSequence":3,"sceneId":"${sceneId(3)}","offerId":"${OFFER}","choiceId":"${CHOICE}"}`;

// ---------- loopback harness ----------

async function serve(handler) {
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    Promise.resolve(handler(req, res)).catch((error) => {
      res.destroy(error);
    });
  });
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    port: server.address().port,
    async close() {
      for (const socket of sockets) socket.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

/** Sends `parts` with an event-loop turn between each; resolves with the full response. */
function send(
  port,
  { method = 'GET', path = '/', headers = {}, parts = [], end = true },
) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      { host: '127.0.0.1', port, method, path, headers, agent: false },
      (res) => {
        const chunks = [];
        res.on('data', (c) => chunks.push(c));
        res.on('end', () =>
          resolve({
            status: res.statusCode,
            headers: res.headers,
            rawHeaders: res.rawHeaders,
            body: Buffer.concat(chunks),
          }),
        );
        res.on('error', reject);
      },
    );
    req.on('error', reject);
    (async () => {
      for (const part of parts) {
        req.write(part);
        await new Promise((r) => setImmediate(r));
      }
      if (end) req.end();
    })().catch(reject);
  });
}

const framingOf = (req) =>
  req.headers['transfer-encoding'] === 'chunked'
    ? { kind: 'chunked' }
    : { kind: 'length', bytes: Number(req.headers['content-length'] ?? 0) };

/**
 * Handler that runs the real narrative receiver and replies with a safe plain
 * summary. Failed receives close the unsafe message through the real helper.
 */
function receiveHandler(target, observe) {
  return async (req, res) => {
    const receive = beginNarrativeReceive(
      req,
      framingOf(req),
      target.requestCap,
    );
    const outcome = await receive.result;
    let summary;
    if (outcome.kind === 'complete') {
      const input = decodeNarrativeRequest(target, outcome.bytes);
      observe?.({ outcome, input });
      summary = {
        receive: 'complete',
        length: outcome.bytes.length,
        input: input.kind,
        code: input.code ?? null,
      };
    } else {
      observe?.({ outcome });
      summary = { receive: outcome.kind, code: outcome.code ?? null };
    }
    receive.dispose();
    const failed = outcome.kind !== 'complete';
    const body = Buffer.from(JSON.stringify(summary));
    res.writeHead(200, {
      'Content-Length': body.length,
      ...(failed ? { Connection: 'close' } : {}),
    });
    res.end(body);
    if (failed) await closeUnsafeMessage(req, res, productionLaneClock);
  };
}
const summaryOf = (response) => JSON.parse(response.body.toString('utf8'));

// ---------- receiver ----------

test('native zero-length GET, fragmented PUT and chunked PUT receive exact bytes', async () => {
  const seen = [];
  const get = await serve(receiveHandler(CURRENT, (v) => seen.push(v)));
  try {
    const r = await send(get.port, {
      method: 'GET',
      path: '/x',
      headers: { 'Content-Length': '0' },
    });
    assert.deepEqual(summaryOf(r), {
      receive: 'complete',
      length: 0,
      input: 'read',
      code: null,
    });
  } finally {
    await get.close();
  }

  const raw = openingBytes();
  const put = await serve(receiveHandler(OPENING, (v) => seen.push(v)));
  try {
    const bytes = Buffer.from(raw, 'utf8');
    const fragmented = await send(put.port, {
      method: 'PUT',
      path: '/x',
      headers: {
        'Content-Type': 'application/json',
        'Content-Length': String(bytes.length),
      },
      parts: [bytes.subarray(0, 7), bytes.subarray(7, 40), bytes.subarray(40)],
    });
    assert.deepEqual(summaryOf(fragmented), {
      receive: 'complete',
      length: bytes.length,
      input: 'command',
      code: null,
    });
    const chunked = await send(put.port, {
      method: 'PUT',
      path: '/x',
      headers: { 'Content-Type': 'application/json' },
      parts: [
        bytes.subarray(0, 11),
        bytes.subarray(11, 12),
        bytes.subarray(12),
      ],
    });
    assert.deepEqual(summaryOf(chunked), {
      receive: 'complete',
      length: bytes.length,
      input: 'command',
      code: null,
    });
  } finally {
    await put.close();
  }
  const commands = seen.filter((v) => v.input?.kind === 'command');
  assert.equal(commands.length, 2);
  for (const { outcome, input } of commands) {
    assert.equal(outcome.bytes.toString('utf8'), raw); // exact original bytes
    assert.deepEqual(input.command, {
      kind: 'opening.v1',
      clientOperationId: KEY,
      source: { kind: 'prompt', prompt: 'A lantern flickers.' },
    });
  }
});

test('wrong body key or campaign is refused before any invocation', async () => {
  const cases = [
    [OPENING, openingBytes('', OTHER_KEY)],
    [DECISION, decisionText(CAMPAIGN, OTHER_KEY)],
    [DECISION, decisionText(OTHER_CAMPAIGN, KEY)],
    [OPENING, decisionText()],
    [DECISION, openingBytes()],
    [OPENING, openingBytes(',"owner":"x"')],
    [OPENING, `${openingBytes()}\n`],
    [OPENING, ` ${openingBytes()}`],
  ];
  for (const [target, text] of cases) {
    const bytes = Buffer.from(text, 'utf8');
    const server = await serve(receiveHandler(target));
    try {
      const r = await send(server.port, {
        method: 'PUT',
        path: '/x',
        headers: { 'Content-Length': String(bytes.length) },
        parts: [bytes],
      });
      assert.deepEqual(
        summaryOf(r),
        {
          receive: 'complete',
          length: bytes.length,
          input: 'refused',
          code: 'web_malformed',
        },
        text,
      );
    } finally {
      await server.close();
    }
  }
  // A GET descriptor never decodes a nonempty payload.
  assert.deepEqual(decodeNarrativeRequest(CURRENT, Buffer.from('{}')), {
    kind: 'refused',
    code: 'web_malformed',
  });
  assert.deepEqual(decodeNarrativeRequest(CURRENT, Buffer.alloc(0)), {
    kind: 'read',
  });
  assert.deepEqual(
    decodeNarrativeRequest(
      { ...OPENING, method: 'POST' },
      Buffer.from(openingBytes()),
    ),
    { kind: 'refused', code: 'web_malformed' },
  );
  assert.deepEqual(
    decodeNarrativeRequest(
      { ...OPENING, requestCap: 1024 },
      Buffer.from(openingBytes()),
    ),
    { kind: 'refused', code: 'web_malformed' },
  );
});

test('a 24,000 code-unit escaped multibyte prompt survives UTF-8-boundary fragmentation', async () => {
  // Independently built raw compact JSON: escaped quote, backslash and newline, then raw multibyte text.
  const body = 'é世😀'.repeat(5999) + 'x';
  const escaped = `\\"\\\\\\n${body}`;
  const raw = Buffer.from(
    `{"kind":"opening.v1","clientOperationId":"${KEY}","source":{"kind":"prompt","prompt":"${escaped}"}}`,
    'utf8',
  );
  const parts = [];
  let midCodePoint = 0;
  for (let at = 0; at < raw.length; at += 7001) {
    parts.push(raw.subarray(at, at + 7001));
    if (at < raw.length && (raw[at] & 0xc0) === 0x80) midCodePoint += 1;
  }
  assert.ok(
    midCodePoint > 0,
    'at least one chunk boundary splits a code point',
  );
  assert.ok(raw.length < 196608);
  let seen;
  const server = await serve(receiveHandler(OPENING, (v) => (seen = v)));
  try {
    const r = await send(server.port, {
      method: 'PUT',
      path: '/x',
      headers: { 'Content-Length': String(raw.length) },
      parts,
    });
    assert.equal(summaryOf(r).input, 'command');
  } finally {
    await server.close();
  }
  assert.ok(Buffer.compare(seen.outcome.bytes, raw) === 0);
  const prompt = seen.input.command.source.prompt;
  assert.equal(prompt, `"\\\n${body}`);
  assert.equal(prompt.length, 3 + 5999 * 4 + 1);
});

test('exact caps receive complete; cap+1 is refused before any overrun is copied', async () => {
  for (const cap of [2048, 196608]) {
    const target = { ...OPENING, requestCap: cap };
    const exact = Buffer.alloc(cap, 0x78);
    let seen;
    const ok = await serve(receiveHandler(target, (v) => (seen = v)));
    try {
      const fixed = await send(ok.port, {
        method: 'PUT',
        path: '/x',
        headers: { 'Content-Length': String(cap) },
        parts: [exact.subarray(0, cap >> 1), exact.subarray(cap >> 1)],
      });
      assert.equal(summaryOf(fixed).receive, 'complete');
      assert.ok(Buffer.compare(seen.outcome.bytes, exact) === 0);
      assert.equal(seen.outcome.bytes.length, cap);
      const chunked = await send(ok.port, {
        method: 'PUT',
        path: '/x',
        parts: [exact.subarray(0, 5), exact.subarray(5)],
      });
      assert.equal(summaryOf(chunked).receive, 'complete');
      assert.equal(seen.outcome.bytes.length, cap);
    } finally {
      await ok.close();
    }

    const over = Buffer.alloc(cap + 1, 0x78);
    for (const framed of [true, false]) {
      const bad = await serve(receiveHandler(target));
      try {
        const r = await send(bad.port, {
          method: 'PUT',
          path: '/x',
          headers: framed ? { 'Content-Length': String(cap + 1) } : {},
          parts: [over.subarray(0, cap >> 1), over.subarray(cap >> 1)],
        }).catch((error) => ({ error }));
        // The safe refusal is written first; a reset after it is the unsafe-message cleanup.
        if (r.error === undefined) {
          assert.deepEqual(summaryOf(r), {
            receive: 'refused',
            code: 'web_body_too_large',
          });
        } else {
          assert.match(String(r.error.code), /ECONNRESET|EPIPE/);
        }
      } finally {
        await bad.close();
      }
    }
  }
});

function synthetic() {
  const req = new PassThrough();
  req.complete = false;
  req.aborted = false;
  return req;
}

test('invalid runtime caps, lengths and string chunks are malformed without decoding', async () => {
  for (const cap of [4096, 1024, -1, 1.5, Number.NaN, 0.5, '2048']) {
    const req = synthetic();
    const receive = beginNarrativeReceive(
      req,
      { kind: 'length', bytes: 1 },
      cap,
    );
    assert.deepEqual(
      await receive.result,
      { kind: 'refused', code: 'web_malformed' },
      String(cap),
    );
    assert.equal(req.isPaused(), true);
    receive.stop({ kind: 'lost' });
    receive.dispose();
  }
  const early = [
    [{ kind: 'length', bytes: -1 }, 2048, 'web_malformed'],
    [{ kind: 'length', bytes: 1.5 }, 2048, 'web_malformed'],
    [
      { kind: 'length', bytes: Number.MAX_SAFE_INTEGER + 2 },
      2048,
      'web_malformed',
    ],
    [{ kind: 'length', bytes: Number.NaN }, 2048, 'web_malformed'],
    [{ kind: 'chunked' }, 0, 'web_malformed'],
    [{ kind: 'length', bytes: 5 }, 0, 'web_malformed'],
    [{ kind: 'length', bytes: 2049 }, 2048, 'web_body_too_large'],
    [{ kind: 'length', bytes: 196609 }, 196608, 'web_body_too_large'],
    [{ kind: 'length', bytes: 1e15 }, 196608, 'web_body_too_large'],
  ];
  for (const [framing, cap, code] of early) {
    const req = synthetic();
    const receive = beginNarrativeReceive(req, framing, cap);
    assert.deepEqual(
      await receive.result,
      { kind: 'refused', code },
      JSON.stringify([framing, cap]),
    );
    assert.equal(req.isPaused(), true);
    assert.equal(req.listenerCount('data'), 0);
  }

  // A prior setEncoding would transcode the original bytes: refused, never re-encoded.
  const stringy = synthetic();
  stringy.setEncoding('utf8');
  const receive = beginNarrativeReceive(
    stringy,
    { kind: 'length', bytes: 3 },
    2048,
  );
  stringy.write('abc');
  assert.deepEqual(await receive.result, {
    kind: 'refused',
    code: 'web_malformed',
  });
  assert.equal(stringy.isPaused(), true);
  receive.dispose();

  // The unchanged fixture entry still converts strings (fixture behavior unchanged).
  const fixture = synthetic();
  fixture.setEncoding('utf8');
  const fixtureReceive = beginFixtureReceive(fixture, {
    kind: 'length',
    bytes: 3,
  });
  fixture.write('abc');
  fixture.end();
  fixture.complete = true;
  const done = await fixtureReceive.result;
  assert.equal(done.kind, 'complete');
  assert.equal(done.bytes.toString('utf8'), 'abc');
  fixtureReceive.dispose();
});

test('declared length mismatch (controlled stream) is malformed, never complete', async () => {
  const short = synthetic();
  const a = beginNarrativeReceive(short, { kind: 'length', bytes: 5 }, 2048);
  short.write(Buffer.from('abc'));
  short.complete = true;
  short.end();
  assert.deepEqual(await a.result, { kind: 'refused', code: 'web_malformed' });
  a.dispose();

  const long = synthetic();
  const b = beginNarrativeReceive(long, { kind: 'length', bytes: 2 }, 2048);
  long.write(Buffer.from('abc'));
  assert.deepEqual(await b.result, { kind: 'refused', code: 'web_malformed' });
  assert.equal(long.listenerCount('data'), 0);
  b.dispose();

  const exact = synthetic();
  const c = beginNarrativeReceive(exact, { kind: 'length', bytes: 3 }, 2048);
  exact.write(Buffer.from('abc'));
  exact.complete = true;
  exact.end();
  const done = await c.result;
  assert.equal(done.kind, 'complete');
  assert.equal(done.bytes.toString('utf8'), 'abc');
  c.dispose();
});

test('truncated request, explicit stop and normal close settle once with no late success', async () => {
  // Truncated: declares 100 bytes, sends 10, then the client socket is destroyed.
  let outcome;
  const truncated = await serve(async (req) => {
    const receive = beginNarrativeReceive(req, framingOf(req), 2048);
    outcome = await receive.result;
    receive.dispose();
  });
  try {
    const request = http.request({
      host: '127.0.0.1',
      port: truncated.port,
      method: 'PUT',
      path: '/x',
      headers: { 'Content-Length': '100' },
      agent: false,
    });
    request.on('error', () => undefined);
    request.write(Buffer.alloc(10, 0x78));
    await new Promise((r) => setTimeout(r, 30));
    request.destroy();
    for (let i = 0; i < 200 && outcome === undefined; i += 1)
      await new Promise((r) => setTimeout(r, 5));
    assert.deepEqual(outcome, { kind: 'lost' });
  } finally {
    await truncated.close();
  }

  // Stop while partial: the stop result wins, later data cannot become success.
  const req = synthetic();
  const receive = beginNarrativeReceive(
    req,
    { kind: 'length', bytes: 6 },
    2048,
  );
  req.write(Buffer.from('abc'));
  await new Promise((r) => setImmediate(r));
  receive.stop({ kind: 'refused', code: 'web_unavailable' });
  req.write(Buffer.from('def'));
  req.complete = true;
  req.end();
  assert.deepEqual(await receive.result, {
    kind: 'refused',
    code: 'web_unavailable',
  });
  assert.equal(req.listenerCount('data'), 0);
  assert.equal(req.isPaused(), true);
  receive.stop({ kind: 'lost' }); // second stop is inert
  assert.deepEqual(await receive.result, {
    kind: 'refused',
    code: 'web_unavailable',
  });
  receive.dispose();
  for (const event of ['data', 'end', 'aborted', 'close'])
    assert.equal(req.listenerCount(event), 0, event);
  assert.doesNotThrow(() =>
    req.emit('error', new Error('late stream error after cleanup')),
  );
});

// ---------- writer ----------

function receiptOf(state, extra = {}) {
  return {
    clientOperationId: extra.key ?? KEY,
    kind: extra.kind ?? 'opening',
    campaignId: extra.campaign ?? CAMPAIGN,
    version: 2,
    state,
    reason: extra.reason ?? null,
    result:
      state === 'published'
        ? {
            sceneId: sceneId(extra.sequence ?? 1),
            sequence: extra.sequence ?? 1,
          }
        : null,
  };
}
const openingCommand = {
  kind: 'opening.v1',
  clientOperationId: KEY,
  source: { kind: 'prompt', prompt: 'A lantern flickers.' },
};
const decisionCommand = {
  kind: 'decision.v1',
  clientOperationId: KEY,
  campaignId: CAMPAIGN,
  expectedSequence: 3,
  sceneId: sceneId(3),
  offerId: OFFER,
  choiceId: CHOICE,
};
const meta = (n) => ({
  sceneId: sceneId(n),
  sequence: n,
  parentSceneId: n === 1 ? null : sceneId(n - 1),
  title: `Scene ${n}`,
});
const fullScene = (n, paragraphs = ['The tide turns.']) => ({
  ...meta(n),
  paragraphs,
  offer: {
    offerId: OFFER,
    prompt: 'What now?',
    choices: [{ choiceId: CHOICE, label: 'Wait', description: null }],
  },
});

/** One request through a real server whose handler writes with the compiled writer. */
async function writeOnce(write, headers = {}) {
  let result;
  const server = await serve((req, res) => {
    result = write(res);
    if (result === 'invalid') {
      assert.equal(res.headersSent, false);
      res.statusCode = 503;
      res.end('');
    }
  });
  try {
    const response = await send(server.port, {
      method: 'GET',
      path: '/x',
      headers,
    });
    return { result, response };
  } finally {
    await server.close();
  }
}
const writer =
  (target, reply, tag = PTAG) =>
  (res) =>
    writeNarrativeReply(res, target, tag, reply);
const success = (value, command = null, ownerTag = PTAG) => ({
  kind: 'success',
  value,
  command,
  ownerTag,
});

test('native success replies: exact literal bytes, status, owner tag, marker and no-store', async () => {
  const cases = [
    [
      OPENING,
      success(receiptOf('preparing'), openingCommand),
      202,
      `{"clientOperationId":"${KEY}","kind":"opening","campaignId":"${CAMPAIGN}","version":2,"state":"preparing","reason":null,"result":null}`,
    ],
    [
      OPENING,
      success(receiptOf('published', { sequence: 1 }), openingCommand),
      200,
      `{"clientOperationId":"${KEY}","kind":"opening","campaignId":"${CAMPAIGN}","version":2,"state":"published","reason":null,"result":{"sceneId":"${sceneId(1)}","sequence":1}}`,
    ],
    [
      DECISION,
      success(receiptOf('running', { kind: 'decision' }), decisionCommand),
      202,
      `{"clientOperationId":"${KEY}","kind":"decision","campaignId":"${CAMPAIGN}","version":2,"state":"running","reason":null,"result":null}`,
    ],
    [
      OPERATION,
      success(receiptOf('held', { reason: 'capacity' })),
      200,
      `{"clientOperationId":"${KEY}","kind":"opening","campaignId":"${CAMPAIGN}","version":2,"state":"held","reason":"capacity","result":null}`,
    ],
  ];
  for (const [target, reply, status, literal] of cases) {
    const { result, response } = await writeOnce(writer(target, reply));
    assert.equal(result, 'committed', literal);
    assert.equal(response.status, status);
    assert.equal(response.body.toString('utf8'), literal);
    assert.equal(
      response.headers['content-length'],
      String(Buffer.byteLength(literal)),
    );
    assert.equal(
      response.headers['content-type'],
      'application/json; charset=utf-8',
    );
    assert.equal(response.headers['cache-control'], 'no-store');
    assert.equal(response.headers['x-offscreen-web-protocol'], '1');
    assert.equal(response.headers['x-offscreen-owner'], PTAG);
  }
});

test('GET reads including a legal body above 4 KiB succeed within the route cap', async () => {
  const big = Array.from(
    { length: 12 },
    (_, i) => `Paragraph ${i} é世😀 ${'x'.repeat(560)}`,
  );
  const current = {
    campaignId: CAMPAIGN,
    viewVersion: 3,
    activeOperation: null,
    state: 'playable',
    scene: fullScene(2, big),
    canChoose: true,
  };
  const reads = [
    [CURRENT, current],
    [
      HISTORY,
      {
        campaignId: CAMPAIGN,
        items: [meta(3), meta(2), meta(1)],
        nextBefore: null,
      },
    ],
    [SCENE, { campaignId: CAMPAIGN, scene: fullScene(4), canChoose: false }],
    [
      COLLECTION,
      {
        items: [
          {
            createdAt: '2026-03-04T05:06:07.800Z',
            openingReceipt: receiptOf('preparing'),
            campaign: null,
          },
        ],
        next: null,
      },
    ],
  ];
  for (const [target, value] of reads) {
    const { result, response } = await writeOnce(
      writer(target, success(value)),
    );
    assert.equal(result, 'committed', target.route.id);
    assert.equal(response.status, 200);
    assert.deepEqual(JSON.parse(response.body.toString('utf8')), value);
    assert.equal(
      response.headers['content-length'],
      String(response.body.length),
    );
    assert.equal(response.headers['x-offscreen-owner'], PTAG);
  }
  const { response } = await writeOnce(writer(CURRENT, success(current)));
  assert.ok(response.body.length > 4096, `body ${response.body.length}`);
  assert.ok(response.body.length <= CURRENT.responseCap);
  assert.ok(
    response.body.length >
      Buffer.from(JSON.stringify(current)).toString('utf8').length - 1,
  ); // multibyte bytes counted
});

test('host owner-changed 409 and domain 409 differ; family-specific 503 and refusals are exact', async () => {
  const expectations = [
    [
      CURRENT,
      { kind: 'host', code: 'web_owner_changed' },
      409,
      '{"code":"web_owner_changed"}',
    ],
    [
      OPENING,
      { kind: 'domain', code: 'key-conflict' },
      409,
      '{"code":"key-conflict"}',
    ],
    [
      DECISION,
      { kind: 'domain', code: 'stale-choice' },
      409,
      '{"code":"stale-choice"}',
    ],
    [
      OPENING,
      { kind: 'domain', code: 'admission-unknown' },
      503,
      '{"code":"admission-unknown"}',
    ],
    [
      CURRENT,
      { kind: 'domain', code: 'observation-unavailable' },
      503,
      '{"code":"observation-unavailable"}',
    ],
    [
      OPERATION,
      { kind: 'domain', code: 'not-found' },
      404,
      '{"code":"not-found"}',
    ],
    [
      OPENING,
      { kind: 'domain', code: 'invalid-command' },
      400,
      '{"code":"invalid-command"}',
    ],
    [
      OPENING,
      { kind: 'host', code: 'web_unavailable' },
      503,
      '{"code":"web_unavailable"}',
    ],
    [
      OPENING,
      { kind: 'host', code: 'web_malformed' },
      400,
      '{"code":"web_malformed"}',
    ],
    [
      OPENING,
      { kind: 'host', code: 'web_body_too_large' },
      413,
      '{"code":"web_body_too_large"}',
    ],
    [
      OPENING,
      { kind: 'host', code: 'unauthenticated' },
      401,
      '{"code":"unauthenticated"}',
    ],
    [
      OPENING,
      { kind: 'host', code: 'invalid_origin' },
      403,
      '{"code":"invalid_origin"}',
    ],
    [
      OPENING,
      { kind: 'host', code: 'web_forbidden' },
      403,
      '{"code":"web_forbidden"}',
    ],
    [
      CURRENT,
      { kind: 'host', code: 'web_not_found' },
      404,
      '{"code":"web_not_found"}',
    ],
    [
      CURRENT,
      { kind: 'host', code: 'web_owner_required' },
      428,
      '{"code":"web_owner_required"}',
    ],
    [
      CURRENT,
      { kind: 'host', code: 'web_rate_limited' },
      429,
      '{"code":"web_rate_limited"}',
    ],
  ];
  for (const [target, reply, status, literal] of expectations) {
    const { result, response } = await writeOnce(writer(target, reply));
    assert.equal(result, 'committed', literal);
    assert.equal(response.status, status, literal);
    assert.equal(response.body.toString('utf8'), literal);
    assert.ok(response.body.length <= 1024);
    assert.equal(response.headers['x-offscreen-owner'], undefined); // never an owner on errors
    assert.equal(response.headers['x-offscreen-web-protocol'], '1');
  }
  const invalid = [
    [CURRENT, { kind: 'domain', code: 'key-conflict' }],
    [CURRENT, { kind: 'domain', code: 'admission-unknown' }],
    [OPENING, { kind: 'domain', code: 'observation-unavailable' }],
    [OPENING, { kind: 'domain', code: 'web_owner_changed' }],
    [OPENING, { kind: 'domain', code: 'nonsense' }],
    [OPENING, { kind: 'host', code: 'web_bogus' }],
    [OPENING, { kind: 'host', code: 'key-conflict' }],
    [OPENING, { kind: 'other', code: 'not-found' }],
    [OPENING, null],
  ];
  for (const [target, reply] of invalid) {
    let committed;
    const { result, response } = await writeOnce((res) => {
      try {
        committed = writeNarrativeReply(res, target, PTAG, reply);
      } catch (error) {
        committed = `threw ${error}`;
      }
      return committed;
    });
    assert.equal(committed, 'invalid', JSON.stringify(reply));
    assert.equal(result, 'invalid');
    assert.equal(response.status, 503); // the harness's own single safe refusal
  }
});

test('forbidden preseeded headers are stripped; no implicit 304 or compression', async () => {
  const literal = `{"clientOperationId":"${KEY}","kind":"opening","campaignId":"${CAMPAIGN}","version":2,"state":"held","reason":"capacity","result":null}`;
  const { result, response } = await writeOnce(
    (res) => {
      res.setHeader('Set-Cookie', 'sid=1');
      res.setHeader('Location', '/elsewhere');
      res.setHeader('ETag', '"abc"');
      res.setHeader('Last-Modified', 'Wed, 21 Oct 2015 07:28:00 GMT');
      res.setHeader('X-Offscreen-Owner', OTAG);
      res.setHeader('Content-Encoding', 'gzip');
      res.setHeader('Transfer-Encoding', 'chunked');
      return writeNarrativeReply(
        res,
        OPERATION,
        PTAG,
        success(receiptOf('held', { reason: 'capacity' })),
      );
    },
    {
      'If-None-Match': '"abc"',
      'If-Modified-Since': 'Wed, 21 Oct 2015 07:28:00 GMT',
    },
  );
  assert.equal(result, 'committed');
  assert.equal(response.status, 200);
  assert.equal(response.body.toString('utf8'), literal);
  for (const name of [
    'set-cookie',
    'location',
    'etag',
    'last-modified',
    'content-encoding',
    'transfer-encoding',
  ]) {
    assert.equal(response.headers[name], undefined, name);
  }
  assert.equal(response.headers['x-offscreen-owner'], PTAG); // exact initiating tag, not the preseeded one
  assert.equal(
    response.headers['content-length'],
    String(Buffer.byteLength(literal)),
  );
  assert.equal(response.headers['cache-control'], 'no-store');
});

test('invalid owner tags, crossed DTOs, absent commands and wrong routes write nothing', async () => {
  const crossed = receiptOf('running', { key: OTHER_KEY });
  assert.ok(parseReceipt(crossed)); // D04 accepts the shape; correlation is what refuses it
  const privateField = { ...receiptOf('running'), owner: KEY };
  const oversizedDescriptor = { ...OPERATION, responseCap: 10 };
  const cases = [
    [
      'staff tag',
      OPENING,
      PTAG,
      success(receiptOf('running'), openingCommand, STAG),
    ],
    [
      'mismatched tag',
      OPENING,
      PTAG,
      success(receiptOf('running'), openingCommand, OTAG),
    ],
    [
      'malformed tag',
      OPENING,
      'v1.player.xyz',
      success(receiptOf('running'), openingCommand, 'v1.player.xyz'),
    ],
    [
      'expected tag absent',
      OPENING,
      null,
      success(receiptOf('running'), openingCommand),
    ],
    [
      'non-string tag',
      OPENING,
      PTAG,
      success(receiptOf('running'), openingCommand, 7),
    ],
    ['crossed valid DTO', OPENING, PTAG, success(crossed, openingCommand)],
    ['absent PUT command', OPENING, PTAG, success(receiptOf('running'), null)],
    [
      'crossed command',
      OPENING,
      PTAG,
      success(receiptOf('running'), {
        ...openingCommand,
        clientOperationId: OTHER_KEY,
      }),
    ],
    [
      'decision wrong sequence',
      DECISION,
      PTAG,
      success(
        receiptOf('published', { kind: 'decision', sequence: 5 }),
        decisionCommand,
      ),
    ],
    ['private field', OPERATION, PTAG, success(privateField)],
    [
      'receipt on a current route',
      CURRENT,
      PTAG,
      success(receiptOf('running')),
    ],
    [
      'wrong status family: command on GET',
      OPERATION,
      PTAG,
      success(receiptOf('running'), openingCommand),
    ],
    [
      'over route cap',
      oversizedDescriptor,
      PTAG,
      success(receiptOf('running')),
    ],
  ];
  for (const [name, target, tag, reply] of cases) {
    const { result, response } = await writeOnce(writer(target, reply, tag));
    assert.equal(result, 'invalid', name);
    assert.equal(response.status, 503, name);
    assert.equal(response.body.length, 0, name);
    assert.equal(response.headers['x-offscreen-owner'], undefined, name);
  }
});

test('committed, ended, destroyed and failing responses are lost; never a second status', async () => {
  const reply = success(receiptOf('running'), openingCommand);

  // Already ended by the caller.
  const ended = await writeOnce((res) => {
    res.statusCode = 200;
    res.end('x');
    return writeNarrativeReply(res, OPENING, PTAG, reply);
  });
  assert.equal(ended.result, 'lost');
  assert.equal(ended.response.body.toString('utf8'), 'x');

  // Headers sent but not ended: the incomplete writer is destroyed.
  const server = await serve((req, res) => {
    res.writeHead(200, { 'Content-Length': '50' });
    res.write('partial');
    outcome = writeNarrativeReply(res, OPENING, PTAG, reply);
    destroyed = res.destroyed;
  });
  let outcome;
  let destroyed;
  try {
    const r = await send(server.port, { method: 'GET', path: '/x' }).catch(
      (error) => ({ error }),
    );
    assert.equal(outcome, 'lost');
    assert.equal(destroyed, true);
    assert.ok(r.error !== undefined || r.body.length < 50);
  } finally {
    await server.close();
  }

  // Already destroyed.
  const gone = await serve((req, res) => {
    res.destroy();
    outcome = writeNarrativeReply(res, OPENING, PTAG, reply);
  });
  try {
    await send(gone.port, { method: 'GET', path: '/x' }).catch(() => undefined);
    assert.equal(outcome, 'lost');
  } finally {
    await gone.close();
  }

  // Synchronous end failure: lost, writer destroyed.
  const failing = await serve((req, res) => {
    res.end = () => {
      throw new Error('boom');
    };
    outcome = writeNarrativeReply(res, OPENING, PTAG, reply);
    destroyed = res.destroyed;
  });
  try {
    await send(failing.port, { method: 'GET', path: '/x' }).catch(
      () => undefined,
    );
    assert.equal(outcome, 'lost');
    assert.equal(destroyed, true);
  } finally {
    await failing.close();
  }
});

test('committed means end was invoked, not that the native writer finished', async () => {
  let finished = false;
  let outcome;
  let finishedAtReturn;
  const server = await serve((req, res) => {
    res.on('finish', () => {
      finished = true;
    });
    outcome = writeNarrativeReply(
      res,
      OPENING,
      PTAG,
      success(receiptOf('running'), openingCommand),
    );
    finishedAtReturn = finished;
  });
  try {
    const r = await send(server.port, { method: 'GET', path: '/x' });
    assert.equal(r.status, 202);
  } finally {
    await server.close();
  }
  assert.equal(outcome, 'committed');
  assert.equal(finishedAtReturn, false);
  assert.equal(finished, true);
});
