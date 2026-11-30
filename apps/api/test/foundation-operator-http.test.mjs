// API-E1-16 T04 (helper half): fixed operator helper frame, response validation and transport.
// Imports compiled output (runs after build at API-E1-17). The only network is a disposable
// loopback node:http fixture on an ephemeral port, reached through an injected httpRequest that
// redirects the helper's fixed 127.0.0.1:3004 target. No cluster, no Temporal, no provider.
import assert from 'node:assert/strict';
import http from 'node:http';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import {
  FRAME_LIMIT,
  ITEM_RESPONSE_CAP,
  TARGET_HOST,
  TARGET_PORT,
  parseFrame,
  runOperatorHelper,
  validateResponse,
} from '../dist/src/foundation/operator/http-client.js';
import { COMPLETED_TEXT } from '../dist/src/foundation/developer-missions/wire.js';

const M1 = 'a1111111-1111-4111-8111-111111111111';
const M2 = '33333333-3333-4333-a333-333333333333';
const RUN = 'b2222222-2222-4222-8222-222222222222';
const RUN2 = '44444444-4444-4444-4444-444444444444';
const MARKER = 'SECRET-MARKER-7f3a9c';
const HELPER_FILE = fileURLToPath(new URL('../dist/src/foundation/operator/http-client.js', import.meta.url));

const wf = (m) => `agent-core-e1-${m}`;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const submit = (opId, missionId, input = 'hello') => ({ opId, verb: 'submit', missionId, input });
const reconcile = (opId, missionId, input = 'hello') => ({ opId, verb: 'reconcile', missionId, input });
const get = (opId, missionId, runId = RUN) => ({ opId, verb: 'get', missionId, runId });
const frameOf = (items, extra = {}) => Buffer.from(`${JSON.stringify({ v: 1, items, ...extra })}\n`, 'utf8');
const rawFrame = (items) => Buffer.from(JSON.stringify({ v: 1, items }), 'utf8'); // no newline: parseFrame input

async function* chunks(...parts) {
  for (const part of parts) yield part;
}
const neverStdin = { [Symbol.asyncIterator]: () => ({ next: () => new Promise(() => {}) }) };

function collector() {
  const lines = [];
  return { lines, write: (line) => lines.push(line) };
}
function parsedLines(out) {
  return out.lines.map((line) => {
    assert.ok(line.endsWith('\n'));
    assert.equal(line.indexOf('\n'), line.length - 1, 'exactly one line per write');
    assert.ok(line.length <= 1024, 'bounded line');
    return JSON.parse(line);
  });
}

// ---- fixture ---------------------------------------------------------------

async function startFixture(handler) {
  const requests = [];
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    const parts = [];
    req.on('data', (c) => parts.push(c));
    req.on('end', () => {
      const rec = { method: req.method, url: req.url, headers: req.headers, body: Buffer.concat(parts).toString('utf8'), res };
      requests.push(rec);
      handler(rec, req, res);
    });
  });
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const calls = [];
  const httpRequest = (opts, cb) => {
    calls.push(opts);
    return http.request({ ...opts, host: '127.0.0.1', port }, cb);
  };
  return {
    port,
    requests,
    calls,
    httpRequest,
    close: async () => {
      for (const s of sockets) s.destroy();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}

const reply = (res, status, body, headers = {}) => {
  const text = typeof body === 'string' ? body : JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json', 'content-length': Buffer.byteLength(text), ...headers });
  res.end(text);
};
const accepted = (m, run = RUN) => ({ missionId: m, workflowId: wf(m), runId: run, state: 'accepted' });
const running = (m, run = RUN) => ({ missionId: m, workflowId: wf(m), runId: run, state: 'running' });

async function withFixture(handler, fn) {
  const fx = await startFixture(handler);
  try {
    await fn(fx);
  } finally {
    await fx.close();
  }
}

async function run(frame, fx, extra = {}) {
  const out = collector();
  const code = await runOperatorHelper({
    stdin: chunks(frame),
    stdout: out,
    httpRequest: fx?.httpRequest,
    itemDeadlineMs: 2000,
    stdinDeadlineMs: 1000,
    ...extra,
  });
  return { code, out };
}

// ---- parseFrame ------------------------------------------------------------

test('parseFrame accepts one submit, reconcile or get and preserves untrimmed input', () => {
  assert.deepEqual(parseFrame(rawFrame([submit('a', M1, ' hi ')])), [submit('a', M1, ' hi ')]);
  assert.deepEqual(parseFrame(rawFrame([reconcile('op.1_x-2', M1)])), [reconcile('op.1_x-2', M1)]);
  assert.deepEqual(parseFrame(rawFrame([get('g', M1, RUN2)])), [get('g', M1, RUN2)]);
  assert.equal(parseFrame(rawFrame([submit('a', M1, 'x'.repeat(4096))])).length, 1);
  assert.equal(parseFrame(rawFrame([submit('a'.repeat(64), M1)])).length, 1);
});

test('parseFrame accepts exactly two submits with distinct missions and opIds', () => {
  const items = parseFrame(rawFrame([submit('a', M1), submit('b', M2)]));
  assert.deepEqual(items, [submit('a', M1), submit('b', M2)]);
});

test('parseFrame rejects every non-submit or non-distinct two-item frame', () => {
  const bad = [
    [submit('a', M1), reconcile('b', M2)],
    [reconcile('a', M1), submit('b', M2)],
    [reconcile('a', M1), reconcile('b', M2)],
    [get('a', M1), get('b', M2)],
    [submit('a', M1), get('b', M2)],
    [submit('a', M1), submit('b', M1)],
    [submit('a', M1), submit('a', M2)],
  ];
  for (const items of bad) assert.equal(parseFrame(rawFrame(items)), null, JSON.stringify(items));
});

test('parseFrame rejects item counts other than one or two and non-array items', () => {
  assert.equal(parseFrame(rawFrame([])), null);
  assert.equal(parseFrame(rawFrame([submit('a', M1), submit('b', M2), submit('c', M2)])), null);
  assert.equal(parseFrame(Buffer.from(JSON.stringify({ v: 1, items: submit('a', M1) }))), null);
  assert.equal(parseFrame(Buffer.from(JSON.stringify([submit('a', M1)]))), null);
});

test('parseFrame rejects bad envelope, JSON and UTF-8', () => {
  const item = submit('a', M1);
  assert.equal(parseFrame(Buffer.from(JSON.stringify({ v: 2, items: [item] }))), null);
  assert.equal(parseFrame(Buffer.from(JSON.stringify({ v: '1', items: [item] }))), null);
  assert.equal(parseFrame(Buffer.from(JSON.stringify({ items: [item] }))), null);
  assert.equal(parseFrame(Buffer.from(JSON.stringify({ v: 1, items: [item], extra: 1 }))), null);
  assert.equal(parseFrame(Buffer.from('{"v":1,"items":[')), null);
  assert.equal(parseFrame(Buffer.from('')), null);
  assert.equal(parseFrame(Buffer.from('null')), null);
  assert.equal(parseFrame(Buffer.from([0x7b, 0xff, 0xfe, 0x7d])), null);
  // otherwise valid frame with an invalid UTF-8 byte inside the input string
  const good = Buffer.from(JSON.stringify({ v: 1, items: [submit('a', M1, 'QQ')] }));
  const at = good.indexOf('QQ');
  const broken = Buffer.from(good);
  broken[at] = 0xc3;
  broken[at + 1] = 0x28;
  assert.equal(parseFrame(broken), null);
});

test('parseFrame rejects unknown keys and verb-dependent key violations', () => {
  const bad = [
    { ...submit('a', M1), extra: 1 },
    { ...submit('a', M1), runId: RUN },
    { ...reconcile('a', M1), runId: RUN },
    { ...get('a', M1), input: 'x' },
    { opId: 'a', verb: 'submit', missionId: M1 },
    { opId: 'a', verb: 'get', missionId: M1 },
    { verb: 'submit', missionId: M1, input: 'x' },
    { opId: 'a', verb: 'cancel', missionId: M1, input: 'x' },
    { opId: 'a', verb: 'SUBMIT', missionId: M1, input: 'x' },
    'submit',
    null,
    [],
  ];
  for (const item of bad) assert.equal(parseFrame(rawFrame([item])), null, JSON.stringify(item));
});

test('parseFrame rejects non-canonical identifiers and inputs', () => {
  const bad = [
    submit('', M1),
    submit('a'.repeat(65), M1),
    submit('has space', M1),
    submit('../x', M1),
    submit('a\nb', M1),
    submit(7, M1),
    submit('a', M1.toUpperCase()),
    submit('a', '11111111-1111-1111-8111-111111111111'), // not v4
    submit('a', '11111111-1111-4111-c111-111111111111'), // bad variant
    submit('a', M1.replaceAll('-', '')),
    submit('a', `${M1} `),
    submit('a', undefined),
    get('a', M1, RUN.toUpperCase()),
    get('a', M1, RUN.replaceAll('-', '')),
    { opId: 'a', verb: 'get', missionId: M1 }, // intentionally no runId
    submit('a', M1, ''),
    submit('a', M1, '   \n\t'),
    submit('a', M1, 'x'.repeat(4097)),
    submit('a', M1, '\ud800'),
    submit('a', M1, 5),
    submit('a', M1, null),
  ];
  for (const item of bad) assert.equal(parseFrame(rawFrame([item])), null, JSON.stringify(item));
});

// ---- validateResponse ------------------------------------------------------

test('validateResponse accepts the exact success schemas and returns rebuilt bodies', () => {
  const sub = submit('a', M1);
  assert.deepEqual(validateResponse(sub, 202, accepted(M1)), { status: 202, body: accepted(M1) });

  const rec = reconcile('a', M1);
  assert.deepEqual(validateResponse(rec, 200, running(M1)), { status: 200, body: running(M1) });
  const completed = {
    ...running(M1),
    state: 'completed',
    outcome: { status: 'completed', text: COMPLETED_TEXT, steps: 1, toolCalls: 0 },
  };
  assert.deepEqual(validateResponse(rec, 200, completed), { status: 200, body: completed });
  const denied = { ...running(M1), state: 'denied', outcome: { status: 'denied', code: 'policy-denied', steps: 0, toolCalls: 0 } };
  assert.deepEqual(validateResponse(rec, 200, denied), { status: 200, body: denied });
  for (const [state, code] of [
    ['failed', 'workflow-failed'],
    ['cancelled', 'workflow-cancelled'],
    ['terminated', 'workflow-terminated'],
    ['timed-out', 'workflow-timed-out'],
  ]) {
    const body = { ...running(M1), state, code };
    assert.deepEqual(validateResponse(rec, 200, body), { status: 200, body });
  }
  assert.deepEqual(validateResponse(get('g', M1, RUN2), 200, running(M1, RUN2)), { status: 200, body: running(M1, RUN2) });
});

test('validateResponse accepts only per-verb error codes with their exact status', () => {
  const sub = submit('a', M1);
  const rec = reconcile('a', M1);
  const g = get('g', M1);
  for (const [item, status, code] of [
    [sub, 400, 'invalid-request'],
    [sub, 413, 'body-too-large'],
    [sub, 415, 'unsupported-media'],
    [sub, 429, 'admission-busy'],
    [sub, 503, 'not-ready'],
    [sub, 409, 'already-started'],
    [sub, 503, 'start-uncertain'],
    [rec, 409, 'execution-mismatch'],
    [rec, 404, 'execution-unknown'],
    [rec, 503, 'observation-unavailable'],
    [g, 409, 'execution-mismatch'],
    [g, 404, 'execution-unknown'],
  ]) {
    assert.deepEqual(validateResponse(item, status, { code }), { status, body: { code } }, `${item.verb} ${code}`);
  }
  // 409 execution-mismatch is the reconcile reply for changed input
  assert.deepEqual(validateResponse(rec, 409, { code: 'execution-mismatch' }), {
    status: 409,
    body: { code: 'execution-mismatch' },
  });
});

test('validateResponse refuses wrong status, wrong code, extra keys and non-objects', () => {
  const sub = submit('a', M1);
  const rec = reconcile('a', M1);
  const nulls = [
    [sub, 200, accepted(M1)], // submit never 200
    [sub, 202, running(M1)], // wrong state for submit
    [sub, 202, { ...accepted(M1), extra: 1 }],
    [sub, 202, { ...accepted(M1), state: 'completed' }],
    [sub, 409, { code: 'execution-mismatch' }], // not a submit code
    [sub, 404, { code: 'execution-unknown' }],
    [sub, 503, { code: 'already-started' }], // status disagrees with code
    [sub, 500, { code: 'not-ready' }],
    [sub, 409, { code: 'already-started', detail: 'x' }],
    [sub, 409, { code: 'nope' }],
    [sub, 409, { code: 5 }],
    [sub, 409, {}],
    [sub, 202, null],
    [sub, 202, []],
    [sub, 202, 'accepted'],
    [rec, 202, accepted(M1)], // reconcile never 202
    [rec, 200, accepted(M1)],
    [rec, 409, { code: 'already-started' }],
    [rec, 503, { code: 'not-ready' }],
    [rec, 200, { ...running(M1), text: COMPLETED_TEXT }],
    [rec, 200, { ...running(M1), state: 'completed' }], // completed without outcome
    [rec, 200, { ...running(M1), state: 'failed', code: 'workflow-cancelled' }],
    [rec, 200, { ...running(M1), state: 'failed' }],
    [rec, 200, { ...running(M1), state: 'denied', outcome: { status: 'denied', code: 'BAD CODE', steps: 0, toolCalls: 0 } }],
    [rec, 200, { ...running(M1), state: 'weird' }],
  ];
  for (const [item, status, body] of nulls) {
    assert.equal(validateResponse(item, status, body), null, `${item.verb} ${status} ${JSON.stringify(body)}`);
  }
});

test('validateResponse refuses wrong mission, workflow and run identifiers', () => {
  const rec = reconcile('a', M1);
  assert.equal(validateResponse(rec, 200, running(M2)), null);
  assert.equal(validateResponse(rec, 200, { ...running(M1), workflowId: wf(M2) }), null);
  assert.equal(validateResponse(rec, 200, { ...running(M1), workflowId: 'agent-core-e1-x' }), null);
  assert.equal(validateResponse(rec, 200, { ...running(M1), runId: 'not-a-run' }), null);
  assert.equal(validateResponse(rec, 200, { ...running(M1), runId: RUN.toUpperCase() }), null);
  assert.equal(validateResponse(submit('a', M1), 202, accepted(M2)), null);
  // get must echo the requested runId
  assert.equal(validateResponse(get('g', M1, RUN), 200, running(M1, RUN2)), null);
  assert.deepEqual(validateResponse(get('g', M1, RUN), 200, running(M1, RUN)), { status: 200, body: running(M1, RUN) });
});

// ---- runOperatorHelper: transport against a loopback fixture ---------------

test('helper requests fixed 127.0.0.1:3004 with exact method, path, body and no proxy, auth or redirect options', async () => {
  assert.equal(TARGET_HOST, '127.0.0.1');
  assert.equal(TARGET_PORT, 3004);
  await withFixture(
    (rec, _req, res) => {
      if (rec.url.endsWith('/submit')) reply(res, 202, accepted(M1));
      else if (rec.url.endsWith('/reconcile')) reply(res, 200, running(M1));
      else reply(res, 200, running(M1, RUN2));
    },
    async (fx) => {
      for (const [item, method, path, body] of [
        [submit('s', M1, 'héllo ✓'), 'POST', `/api/developer/v1/missions/${M1}/submit`, { input: 'héllo ✓' }],
        [reconcile('r', M1, ' keep '), 'POST', `/api/developer/v1/missions/${M1}/reconcile`, { input: ' keep ' }],
        [get('g', M1, RUN2), 'GET', `/api/developer/v1/missions/${M1}/runs/${RUN2}`, null],
      ]) {
        fx.requests.length = 0;
        fx.calls.length = 0;
        const { code, out } = await run(frameOf([item]), fx);
        assert.equal(code, 0);
        assert.equal(out.lines.length, 1);
        assert.equal(parsedLines(out)[0].opId, item.opId);
        assert.equal(fx.calls.length, 1);
        const opts = fx.calls[0];
        assert.equal(opts.host, '127.0.0.1');
        assert.equal(opts.port, 3004);
        assert.equal(opts.method, method);
        assert.equal(opts.path, path);
        assert.equal(opts.agent, false);
        assert.equal(opts.timeout, 2000);
        for (const k of ['auth', 'proxy', 'socketPath', 'family', 'lookup', 'maxRedirects', 'followRedirects', 'protocol', 'createConnection']) {
          assert.equal(Object.hasOwn(opts, k), false, k);
        }
        if (body) {
          const bytes = Buffer.byteLength(JSON.stringify(body));
          assert.deepEqual(Object.keys(opts.headers).sort(), ['content-length', 'content-type']);
          assert.equal(opts.headers['content-type'], 'application/json');
          assert.equal(opts.headers['content-length'], bytes);
        } else {
          assert.deepEqual(Object.keys(opts.headers), []);
        }
        assert.equal(fx.requests.length, 1);
        const seen = fx.requests[0];
        assert.equal(seen.method, method);
        assert.equal(seen.url, path);
        assert.equal(seen.body, body ? JSON.stringify(body) : '');
        for (const h of ['authorization', 'cookie', 'proxy-authorization', 'x-forwarded-for', 'forwarded']) {
          assert.equal(Object.hasOwn(seen.headers, h), false, h);
        }
      }
    },
  );
});

test('helper prints one validated line per item, preserving order, with exit 0', async () => {
  await withFixture(
    (rec, _req, res) => {
      if (rec.url.includes(M1)) reply(res, 202, accepted(M1));
      else reply(res, 503, { code: 'not-ready' });
    },
    async (fx) => {
      const { code, out } = await run(frameOf([submit('first', M1), submit('second', M2)]), fx);
      assert.equal(code, 0);
      assert.deepEqual(parsedLines(out), [
        { opId: 'first', reply: { status: 202, body: accepted(M1) } },
        { opId: 'second', reply: { status: 503, body: { code: 'not-ready' } } },
      ]);
    },
  );
});

test('two-item proof frame starts both requests concurrently before either responds', async () => {
  const waiting = [];
  await withFixture(
    (rec, _req, res) => {
      waiting.push({ rec, res });
      if (waiting.length === 2) {
        for (const { rec: r, res: s } of waiting) reply(s, 202, accepted(r.url.includes(M1) ? M1 : M2));
      }
    },
    async (fx) => {
      const { code, out } = await run(frameOf([submit('a', M1), submit('b', M2)]), fx, { itemDeadlineMs: 3000 });
      assert.equal(code, 0);
      assert.equal(fx.requests.length, 2);
      assert.deepEqual(
        parsedLines(out).map((l) => [l.opId, l.reply.status]),
        [
          ['a', 202],
          ['b', 202],
        ],
      );
    },
  );
});

test('static uncertainty replaces raw errors, input and response text', async () => {
  const cases = [
    ['transport-failed', (_rec, req, res) => (req.socket.destroy(), res)],
    ['response-invalid', (_rec, _req, res) => reply(res, 200, `not json ${MARKER}`)],
    ['response-invalid', (_rec, _req, res) => reply(res, 202, { ...accepted(M1), leak: MARKER })],
    ['response-invalid', (_rec, _req, res) => reply(res, 200, accepted(M1))], // wrong status for submit
    ['response-invalid', (_rec, _req, res) => reply(res, 202, accepted(M2))], // wrong mission echo
    ['response-invalid', (_rec, _req, res) => reply(res, 500, { code: 'not-ready', detail: MARKER })],
    ['response-invalid', (_rec, _req, res) => reply(res, 302, '', { location: `/elsewhere/${MARKER}` })], // no redirect following
  ];
  for (const [expected, handler] of cases) {
    await withFixture(handler, async (fx) => {
      const { code, out } = await run(frameOf([submit('op-1', M1, MARKER)]), fx);
      assert.equal(code, 0);
      assert.equal(out.lines.length, 1);
      assert.deepEqual(parsedLines(out), [{ opId: 'op-1', reply: { uncertain: expected } }]);
      assert.equal(out.lines.join('').includes(MARKER), false);
      await sleep(60);
      assert.equal(fx.requests.length, 1, 'no redirect following and no retry');
    });
  }
});

test('a throwing injected request is static transport-failed without leaking the error', async () => {
  const out = collector();
  const code = await runOperatorHelper({
    stdin: chunks(frameOf([submit('op-1', M1, MARKER)])),
    stdout: out,
    httpRequest: () => {
      throw new Error(MARKER);
    },
    itemDeadlineMs: 1000,
  });
  assert.equal(code, 0);
  assert.deepEqual(parsedLines(out), [{ opId: 'op-1', reply: { uncertain: 'transport-failed' } }]);
  assert.equal(out.lines.join('').includes(MARKER), false);
});

test('connection refused is static transport-failed', async () => {
  const out = collector();
  const code = await runOperatorHelper({
    stdin: chunks(frameOf([submit('op-1', M1)])),
    stdout: out,
    httpRequest: (opts, cb) => http.request({ ...opts, host: '127.0.0.1', port: 1 }, cb),
    itemDeadlineMs: 2000,
  });
  assert.equal(code, 0);
  assert.deepEqual(parsedLines(out), [{ opId: 'op-1', reply: { uncertain: 'transport-failed' } }]);
});

test('per-item response cap yields response-too-large without printing the body', async () => {
  assert.equal(ITEM_RESPONSE_CAP, 4096);
  for (const size of [ITEM_RESPONSE_CAP + 1, 6000]) {
    await withFixture(
      (_rec, _req, res) => reply(res, 200, MARKER.repeat(Math.ceil(size / MARKER.length)).slice(0, size)),
      async (fx) => {
        const { code, out } = await run(frameOf([reconcile('big', M1)]), fx);
        assert.equal(code, 0);
        assert.deepEqual(parsedLines(out), [{ opId: 'big', reply: { uncertain: 'response-too-large' } }]);
        assert.equal(out.lines.join('').includes(MARKER), false);
      },
    );
  }
});

test('oversize response on one item does not poison the other item of a two-item frame', async () => {
  await withFixture(
    (rec, _req, res) => {
      if (rec.url.includes(M1)) reply(res, 202, 'x'.repeat(ITEM_RESPONSE_CAP + 10));
      else reply(res, 202, accepted(M2));
    },
    async (fx) => {
      const { code, out } = await run(frameOf([submit('a', M1), submit('b', M2)]), fx);
      assert.equal(code, 0);
      assert.deepEqual(parsedLines(out), [
        { opId: 'a', reply: { uncertain: 'response-too-large' } },
        { opId: 'b', reply: { status: 202, body: accepted(M2) } },
      ]);
    },
  );
});

test('item deadline reports static deadline and closes the socket, with no retry', async () => {
  let closed;
  const closedPromise = new Promise((r) => (closed = r));
  await withFixture(
    (_rec, _req, res) => {
      res.on('close', () => closed(true));
      // never respond
    },
    async (fx) => {
      const started = Date.now();
      const { code, out } = await run(frameOf([submit('slow', M1)]), fx, { itemDeadlineMs: 150 });
      assert.equal(code, 0);
      assert.ok(Date.now() - started < 1500);
      assert.deepEqual(parsedLines(out), [{ opId: 'slow', reply: { uncertain: 'deadline' } }]);
      const sawClose = await Promise.race([closedPromise, sleep(1500).then(() => false)]);
      assert.equal(sawClose, true, 'server observed the client socket closing');
      await sleep(100);
      assert.equal(fx.requests.length, 1, 'no retry');
    },
  );
});

test('a non-2xx reply is reported once and never retried', async () => {
  await withFixture(
    (_rec, _req, res) => reply(res, 503, { code: 'start-uncertain' }),
    async (fx) => {
      const { out } = await run(frameOf([submit('a', M1)]), fx);
      assert.deepEqual(parsedLines(out), [{ opId: 'a', reply: { status: 503, body: { code: 'start-uncertain' } } }]);
      await sleep(100);
      assert.equal(fx.requests.length, 1);
    },
  );
});

// ---- runOperatorHelper: frame rejection and stdin --------------------------

test('rejected frames print nothing, exit 2 and issue no request', async () => {
  const item = submit('a', M1);
  const good = frameOf([item]);
  const goodText = good.toString('utf8');
  const oversize = Buffer.from(`${JSON.stringify({ v: 1, items: [submit('a', M1, 'x'.repeat(4096))] })}${' '.repeat(FRAME_LIMIT)}\n`);
  assert.ok(oversize.length > FRAME_LIMIT);
  const cases = {
    'missing newline': [Buffer.from(goodText.slice(0, -1))],
    'empty stdin': [],
    'lone newline': [Buffer.from('\n')],
    'trailing frame': [Buffer.from(goodText + goodText)],
    'trailing bytes after newline': [Buffer.from(`${goodText}x`)],
    'newline not final': [Buffer.from(goodText.replace('"v":1,', '"v":1,\n'))],
    'oversize frame': [oversize],
    'oversize in chunks': [oversize.subarray(0, 40000), oversize.subarray(40000)],
    'invalid utf8': [Buffer.from([0x7b, 0xff, 0x7d, 0x0a])],
    'invalid json': [Buffer.from('{nope}\n')],
    'invalid frame': [frameOf([submit('a', M1), reconcile('b', M2)])],
    'unknown key': [frameOf([item], { extra: true })],
  };
  for (const [name, parts] of Object.entries(cases)) {
    await withFixture(
      (_rec, _req, res) => reply(res, 202, accepted(M1)),
      async (fx) => {
        const out = collector();
        const code = await runOperatorHelper({
          stdin: chunks(...parts),
          stdout: out,
          httpRequest: fx.httpRequest,
          itemDeadlineMs: 1000,
          stdinDeadlineMs: 1000,
        });
        assert.equal(code, 2, name);
        assert.deepEqual(out.lines, [], name);
        assert.equal(fx.calls.length, 0, name);
        assert.equal(fx.requests.length, 0, name);
      },
    );
  }
});

test('frame split across chunks and string chunks is reassembled', async () => {
  await withFixture(
    (_rec, _req, res) => reply(res, 202, accepted(M1)),
    async (fx) => {
      const bytes = frameOf([submit('a', M1, 'é✓')]);
      const cut = bytes.indexOf(0xc3) + 1; // split inside a multi-byte character
      const out = collector();
      let code = await runOperatorHelper({
        stdin: chunks(bytes.subarray(0, cut), bytes.subarray(cut)),
        stdout: out,
        httpRequest: fx.httpRequest,
        itemDeadlineMs: 1000,
      });
      assert.equal(code, 0);
      assert.equal(JSON.parse(fx.requests[0].body).input, 'é✓');
      const out2 = collector();
      code = await runOperatorHelper({
        stdin: chunks(bytes.toString('utf8')),
        stdout: out2,
        httpRequest: fx.httpRequest,
        itemDeadlineMs: 1000,
      });
      assert.equal(code, 0);
      assert.equal(out2.lines.length, 1);
    },
  );
});

test('stalled stdin that never ends exits 2 at the stdin deadline with no output', async () => {
  const out = collector();
  const started = Date.now();
  const code = await runOperatorHelper({ stdin: neverStdin, stdout: out, itemDeadlineMs: 1000, stdinDeadlineMs: 80 });
  assert.equal(code, 2);
  assert.deepEqual(out.lines, []);
  assert.ok(Date.now() - started < 2000);
});

test('stdin deadline with a partial frame exits 2 with no output and no request', async () => {
  await withFixture(
    (_rec, _req, res) => reply(res, 202, accepted(M1)),
    async (fx) => {
      const out = collector();
      async function* stalls() {
        yield Buffer.from('{"v":1,');
        await new Promise(() => {});
      }
      const code = await runOperatorHelper({
        stdin: stalls(),
        stdout: out,
        httpRequest: fx.httpRequest,
        itemDeadlineMs: 1000,
        stdinDeadlineMs: 80,
      });
      assert.equal(code, 2);
      assert.deepEqual(out.lines, []);
      assert.equal(fx.requests.length, 0);
    },
  );
});

// ---- mismatch fixture ------------------------------------------------------

test('reconcile with changed input gets an actual 409 execution-mismatch and makes zero submit calls', async () => {
  const started = new Map(); // missionId -> input accepted at submit
  let submitCount = 0;
  await withFixture(
    (rec, _req, res) => {
      const m = /\/missions\/([^/]+)\/(submit|reconcile)$/.exec(rec.url);
      assert.ok(m, `unexpected path ${rec.url}`);
      const input = JSON.parse(rec.body).input;
      if (m[2] === 'submit') {
        submitCount += 1;
        started.set(m[1], input);
        return reply(res, 202, accepted(m[1]));
      }
      if (started.get(m[1]) !== input) return reply(res, 409, { code: 'execution-mismatch' });
      return reply(res, 200, running(m[1]));
    },
    async (fx) => {
      let { code, out } = await run(frameOf([submit('orig', M1, 'original input')]), fx);
      assert.equal(code, 0);
      assert.equal(parsedLines(out)[0].reply.status, 202);
      assert.equal(submitCount, 1);

      fx.requests.length = 0;
      ({ code, out } = await run(frameOf([reconcile('chg', M1, 'changed input')]), fx));
      assert.equal(code, 0);
      assert.deepEqual(parsedLines(out), [
        { opId: 'chg', reply: { status: 409, body: { code: 'execution-mismatch' } } },
      ]);
      assert.equal(fx.requests.length, 1);
      assert.equal(fx.requests[0].url, `/api/developer/v1/missions/${M1}/reconcile`);
      assert.equal(JSON.parse(fx.requests[0].body).input, 'changed input');
      assert.equal(submitCount, 1, 'zero additional submit calls');
      assert.equal(started.get(M1), 'original input', 'original prefix unchanged');

      fx.requests.length = 0;
      ({ out } = await run(frameOf([reconcile('same', M1, 'original input')]), fx));
      assert.deepEqual(parsedLines(out), [{ opId: 'same', reply: { status: 200, body: running(M1) } }]);
      assert.equal(submitCount, 1);
    },
  );
});

// ---- entry guard -----------------------------------------------------------

test('importing the helper has no side effect, and running it directly rejects a bad frame with exit 2', () => {
  const imported = spawnSync(
    process.execPath,
    ['--input-type=module', '-e', `await import(${JSON.stringify(new URL(`file://${HELPER_FILE}`).href)}); console.log(String(process.exitCode));`],
    { input: 'garbage-not-read\n', encoding: 'utf8', timeout: 15000 },
  );
  assert.equal(imported.status, 0);
  assert.equal(imported.stdout.trim(), 'undefined', 'import did not run the entry or set an exit code');
  assert.equal(imported.stderr, '');

  const direct = spawnSync(process.execPath, [HELPER_FILE], { input: 'not a frame\n', encoding: 'utf8', timeout: 15000 });
  assert.equal(direct.status, 2);
  assert.equal(direct.stdout, '');
  assert.equal(direct.stderr, '');
});
