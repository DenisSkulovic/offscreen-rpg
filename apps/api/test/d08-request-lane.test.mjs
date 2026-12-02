/* global Buffer, setTimeout */
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { test } from 'node:test';
import { FixtureLane } from '../dist/src/application/http/request-lane.js';
import { attachFixtureContext } from '../dist/src/application/http/route-policy.js';

const ALPHA = 'a'.repeat(32);
const BETA = 'b'.repeat(32);
const PTAG = `v1.player.${'a'.repeat(64)}`;
const BINDING = Object.freeze({
  slotId: 'slot1',
  namespace: 'ns',
  origin: 'https://app.example.test',
  cookieName: 'sid',
  alphaAccountId: ALPHA,
  betaAccountId: BETA,
});
const BASE = '/api/application/v1/fixtures';

// ---- deterministic monotonic clock ------------------------------------

function makeClock() {
  let t = 1000;
  let seq = 0;
  const pending = new Map();
  const history = [];
  return {
    now: () => t,
    set(delayMs, fn) {
      const handle = { id: ++seq, due: t + delayMs, fn };
      pending.set(handle.id, handle);
      history.push(handle);
      return handle;
    },
    clear(handle) {
      pending.delete(handle.id);
    },
    /** Advance monotonic time and fire due timers in due order. */
    advance(ms) {
      const target = t + ms;
      for (;;) {
        const due = [...pending.values()]
          .filter((h) => h.due <= target)
          .sort((a, b) => a.due - b.due || a.id - b.id);
        if (due.length === 0) break;
        const h = due[0];
        pending.delete(h.id);
        t = Math.max(t, h.due);
        h.fn();
      }
      t = target;
    },
    /** Move time without firing any timer (timer fires late or early). */
    skew(ms) {
      t += ms;
    },
    /** Fire every pending callback now, without time having reached it. */
    fireAllNow() {
      for (const h of [...pending.values()]) {
        pending.delete(h.id);
        h.fn();
      }
    },
    /** Fire callbacks of timers already cleared (stale callbacks). */
    fireStale() {
      for (const h of history) if (!pending.has(h.id)) h.fn();
    },
    pendingCount: () => pending.size,
  };
}

const deferred = () => {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

async function until(fn, what = 'condition') {
  for (let i = 0; i < 400; i += 1) {
    if (fn()) return;
    await new Promise((r) => setTimeout(r, 5));
  }
  assert.fail(`timed out waiting for ${what}`);
}

const settleTicks = () => new Promise((r) => setTimeout(r, 40));

// ---- environment -------------------------------------------------------

async function withEnv(fn, laneExtra = {}) {
  const clock = makeClock();
  const lookups = [];
  const events = { stuck: 0, drainStart: [], drainSettled: 0 };
  const lane = new FixtureLane({
    binding: BINDING,
    clock,
    lookup:
      laneExtra.lookup ??
      ((ctx) => {
        const d = deferred();
        lookups.push({ ctx, ...d });
        return d.promise;
      }),
    onStuck: () => {
      events.stuck += 1;
    },
    onDrainStart: (occupied) => events.drainStart.push(occupied),
    onDrainSettled: () => {
      events.drainSettled += 1;
    },
  });
  const handled = [];
  const seen = [];
  const sockets = new Set();
  const server = http.createServer((req, res) => {
    const route = req.url.split('/').pop();
    const rec = { req, resClosed: false, reqClosed: false };
    seen.push(rec);
    req.on('close', () => {
      rec.reqClosed = true;
    });
    res.on('close', () => {
      rec.resClosed = true;
    });
    const len = req.headers['content-length'];
    const framing =
      req.headers['transfer-encoding'] === 'chunked'
        ? { kind: 'chunked' }
        : { kind: 'length', bytes: len === undefined ? 0 : Number(len) };
    if (route !== 'none') {
      attachFixtureContext(req, {
        route: route === 'mismatch' ? 'alpha' : route,
        expectedTag: PTAG,
        cookie: 'c',
        framing,
        peerIp: '127.0.0.1',
      });
    }
    handled.push(lane.handle(route === 'mismatch' ? 'beta' : route, req, res));
  });
  server.on('connection', (s) => {
    sockets.add(s);
    s.on('close', () => sockets.delete(s));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const port = server.address().port;
  const clients = [];
  const client = (raw) => {
    const sock = net.connect(port, '127.0.0.1');
    const chunks = [];
    let closed = false;
    sock.on('data', (c) => chunks.push(c));
    sock.on('error', () => undefined);
    sock.on('close', () => {
      closed = true;
    });
    if (raw) sock.write(raw);
    const c = {
      sock,
      write: (s) => sock.write(s),
      text: () => Buffer.concat(chunks).toString('utf8'),
      status: () => {
        const m = /^HTTP\/1\.1 (\d+)/.exec(c.text());
        return m ? Number(m[1]) : null;
      },
      closed: () => closed,
      count: () => (c.text().match(/HTTP\/1\.1 \d+/g) ?? []).length,
    };
    clients.push(c);
    return c;
  };
  const env = { clock, lane, lookups, events, handled, seen, client };
  try {
    await fn(env);
  } finally {
    for (const c of clients) c.sock.destroy();
    for (const s of sockets) s.destroy();
    await new Promise((r) => server.close(r));
  }
}

const GET = (r) => `GET ${BASE}/${r} HTTP/1.1\r\nHost: x\r\n\r\n`;
const POSTH = (len, extra = '') =>
  `POST ${BASE}/compute HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nContent-Length: ${len}\r\n${extra}\r\n`;
const BODY = '{"left":1,"right":2}';
const POST = (body = BODY) => POSTH(Buffer.byteLength(body)) + body;
const admit = (accountId = ALPHA) => ({
  kind: 'admitted',
  accountId,
  ownerTag: PTAG,
});

const idle = (env) =>
  assert.deepEqual(env.lane.snapshot(), { draining: false, state: 'idle' });

// ---- success and delayed proof ----------------------------------------

test('GET alpha completes 200 and releases only after actual work', async () => {
  await withEnv(async (env) => {
    const c = env.client(GET('alpha'));
    await until(() => env.lookups.length === 1, 'lookup');
    assert.equal(env.lane.snapshot().state, 'busy');
    assert.equal(env.lookups[0].ctx.route, 'alpha');
    env.lookups[0].resolve(admit());
    await until(() => c.status() === 200, 'response');
    assert.match(c.text(), /Alpha fixture/);
    await env.handled[0];
    idle(env);
  });
});

test('complete request closes ordinarily, delayed proof still yields 200', async () => {
  await withEnv(async (env) => {
    const c = env.client(POST());
    await until(() => env.lookups.length === 1, 'lookup');
    // Ordinary completion close of the request is not loss.
    await until(() => env.seen[0].reqClosed, 'ordinary req close');
    assert.equal(c.status(), null);
    assert.equal(env.lane.snapshot().state, 'busy');
    env.clock.advance(1500);
    env.lookups[0].resolve(admit());
    await until(() => c.status() === 200, 'response');
    assert.match(c.text(), /"sum":3/);
    await env.handled[0];
    idle(env);
  });
});

test('chunked complete compute body is accepted', async () => {
  await withEnv(async (env) => {
    const c = env.client(
      `POST ${BASE}/compute HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n${BODY.length.toString(16)}\r\n${BODY}\r\n0\r\n\r\n`,
    );
    await until(() => env.lookups.length === 1, 'lookup');
    env.lookups[0].resolve(admit());
    await until(() => c.status() === 200, 'response');
    await env.handled[0];
    idle(env);
  });
});

// ---- receive failures never start auth --------------------------------

test('truncated body then disconnect never starts lookup and releases', async () => {
  await withEnv(async (env) => {
    const c = env.client(POSTH(24) + '{"left"');
    await until(() => env.seen.length === 1, 'request');
    c.sock.destroy();
    await env.handled[0];
    assert.equal(env.lookups.length, 0);
    idle(env);
  });
});

test('oversize declared length is 413, no lookup, socket closes', async () => {
  await withEnv(async (env) => {
    const c = env.client(POSTH(2000));
    await until(() => c.status() === 413, '413');
    await env.handled[0];
    await until(() => c.closed(), 'actual socket close');
    assert.equal(env.lookups.length, 0);
    idle(env);
  });
});

test('oversize chunked body is 413 without lookup', async () => {
  await withEnv(async (env) => {
    const big = 'x'.repeat(1100);
    const c = env.client(
      `POST ${BASE}/compute HTTP/1.1\r\nHost: x\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n${big.length.toString(16)}\r\n${big}\r\n`,
    );
    await until(() => c.status() === 413, '413');
    await env.handled[0];
    assert.equal(env.lookups.length, 0);
    idle(env);
  });
});

test('grammar-invalid complete body is 400 before any lookup', async () => {
  await withEnv(async (env) => {
    const c = env.client(POST('{"left":01,"right":2}'));
    await until(() => c.status() === 400, '400');
    await env.handled[0];
    assert.equal(env.lookups.length, 0);
    idle(env);
  });
});

test('GET carrying a body is refused 400 without lookup', async () => {
  await withEnv(async (env) => {
    const c = env.client(
      `GET ${BASE}/alpha HTTP/1.1\r\nHost: x\r\nContent-Length: 2\r\n\r\n{}`,
    );
    await until(() => c.status() === 400, '400');
    await env.handled[0];
    assert.equal(env.lookups.length, 0);
  });
});

test('receive cutoff at 2s refuses 503, unsafe close awaited, no lookup', async () => {
  await withEnv(async (env) => {
    const c = env.client(POSTH(24) + '{"left"');
    await until(() => env.seen.length === 1, 'request');
    env.clock.advance(2000);
    await until(() => c.status() === 503, '503');
    await env.handled[0];
    assert.ok(c.closed() || env.seen[0].resClosed);
    assert.equal(env.lookups.length, 0);
    idle(env);
  });
});

test('body completing after cutoff with early timer unfired is refused', async () => {
  await withEnv(async (env) => {
    const c = env.client(POSTH(20) + '{"left":1');
    await until(() => env.seen.length === 1, 'request');
    await settleTicks();
    env.clock.skew(2100); // timers have not fired yet
    c.write(',"right":2}');
    await until(() => c.status() === 503, '503');
    await env.handled[0];
    assert.equal(env.lookups.length, 0);
    idle(env);
  });
});

// ---- admission and refusals -------------------------------------------

test('missing or mismatched context is refused 404 before any lookup', async () => {
  await withEnv(async (env) => {
    const a = env.client(GET('none'));
    await until(() => a.status() === 404, 'missing context');
    const b = env.client(GET('mismatch'));
    await until(() => b.status() === 404, 'wrong route');
    await Promise.all(env.handled);
    assert.equal(env.lookups.length, 0);
    idle(env);
  });
});

test('proof results map to exact refusals and one lookup each', async () => {
  const cases = [
    ['alpha', { kind: 'refused', code: 'unauthenticated' }, 401],
    ['alpha', { kind: 'refused', code: 'web_owner_changed' }, 409],
    ['alpha', { kind: 'refused', code: 'web_unavailable' }, 503],
    ['alpha', admit(BETA), 404],
    ['beta', admit(ALPHA), 404],
  ];
  for (const [route, proof, status] of cases) {
    await withEnv(async (env) => {
      const c = env.client(GET(route));
      await until(() => env.lookups.length === 1, 'lookup');
      env.lookups[0].resolve(proof);
      await until(() => c.status() === status, `status ${status}`);
      await env.handled[0];
      assert.equal(c.count(), 1);
      idle(env);
    });
  }
  await withEnv(async (env) => {
    const c = env.client(POST());
    await until(() => env.lookups.length === 1, 'lookup');
    env.lookups[0].resolve(admit(BETA));
    await until(() => c.status() === 403, '403 for beta compute');
    await env.handled[0];
    idle(env);
  });
});

test('lookup rejection and synchronous throw give sanitized 503', async () => {
  await withEnv(async (env) => {
    const c = env.client(GET('alpha'));
    await until(() => env.lookups.length === 1, 'lookup');
    env.lookups[0].reject(new Error('secret-detail'));
    await until(() => c.status() === 503, '503');
    assert.doesNotMatch(c.text(), /secret-detail/);
    await env.handled[0];
    idle(env);
  });
  await withEnv(
    async (env) => {
      const c = env.client(GET('alpha'));
      await until(() => c.status() === 503, '503');
      assert.doesNotMatch(c.text(), /boom/);
      await env.handled[0];
      idle(env);
    },
    {
      lookup: () => {
        throw new Error('boom');
      },
    },
  );
});

// ---- capacity, timeout, stuck -----------------------------------------

test('busy permit refuses 429 and releases only after the first settles', async () => {
  await withEnv(async (env) => {
    const a = env.client(GET('alpha'));
    await until(() => env.lookups.length === 1, 'lookup');
    const b = env.client(GET('beta'));
    await until(() => b.status() === 429, '429');
    await env.handled[1];
    await until(() => b.closed(), 'unsafe close of refused request');
    assert.equal(env.lookups.length, 1);
    assert.equal(env.lane.snapshot().state, 'busy');
    env.lookups[0].resolve(admit());
    await until(() => a.status() === 200, '200');
    await env.handled[0];
    idle(env);
    const d = env.client(GET('alpha'));
    await until(() => env.lookups.length === 2, 'second lookup');
    env.lookups[1].resolve(admit());
    await until(() => d.status() === 200, '200 again');
  });
});

test('4s deadline writes one 503, retains capacity, late result writes nothing', async () => {
  await withEnv(async (env) => {
    const c = env.client(GET('alpha'));
    await until(() => env.lookups.length === 1, 'lookup');
    env.clock.advance(4000);
    await until(() => c.status() === 503, '503');
    assert.equal(env.lane.snapshot().state, 'busy');
    const b = env.client(GET('beta'));
    await until(() => b.status() === 429, 'still busy not released');
    env.lookups[0].resolve(admit());
    await env.handled[0];
    idle(env);
    await settleTicks();
    assert.equal(c.count(), 1);
    assert.equal(c.status(), 503);
  });
});

test('late rejection after deadline still retains capacity until settlement', async () => {
  await withEnv(async (env) => {
    const c = env.client(GET('alpha'));
    await until(() => env.lookups.length === 1, 'lookup');
    env.clock.advance(4000);
    await until(() => c.status() === 503, '503');
    await settleTicks();
    assert.equal(env.lane.snapshot().state, 'busy');
    env.lookups[0].reject(new Error('late'));
    await env.handled[0];
    idle(env);
    assert.equal(c.count(), 1);
  });
});

test('20s stuck flags once, refuses 503 not 429, recovers after settlement', async () => {
  await withEnv(async (env) => {
    const c = env.client(GET('alpha'));
    await until(() => env.lookups.length === 1, 'lookup');
    env.clock.advance(19999);
    assert.equal(env.events.stuck, 0);
    assert.equal(env.lane.snapshot().state, 'busy');
    env.clock.advance(1);
    assert.equal(env.events.stuck, 1);
    assert.equal(env.lane.snapshot().state, 'stuck');
    env.clock.advance(5000);
    assert.equal(env.events.stuck, 1);
    const b = env.client(GET('beta'));
    await until(() => b.status() === 503, '503 while stuck');
    await env.handled[1];
    assert.equal(env.lookups.length, 1);
    assert.equal(env.lane.snapshot().state, 'stuck');
    env.lookups[0].resolve(admit());
    await env.handled[0];
    idle(env);
    assert.equal(c.count(), 1);
    const d = env.client(GET('alpha'));
    await until(() => env.lookups.length === 2, 'lookup after recovery');
    env.lookups[1].resolve(admit());
    await until(() => d.status() === 200, '200 after recovery');
    assert.equal(env.events.stuck, 1);
  });
});

test('early timer firing rearms for remaining monotonic time', async () => {
  await withEnv(async (env) => {
    const c = env.client(GET('alpha'));
    await until(() => env.lookups.length === 1, 'lookup');
    const before = env.clock.pendingCount();
    env.clock.fireAllNow();
    assert.equal(env.clock.pendingCount(), before);
    await settleTicks();
    assert.equal(c.status(), null);
    assert.equal(env.events.stuck, 0);
    assert.equal(env.lane.snapshot().state, 'busy');
    env.clock.advance(4000);
    await until(() => c.status() === 503, '503 at real due time');
    env.lookups[0].resolve(admit());
    await env.handled[0];
  });
});

test('stale callbacks of a retired permit never affect its successor', async () => {
  await withEnv(async (env) => {
    const a = env.client(GET('alpha'));
    await until(() => env.lookups.length === 1, 'lookup A');
    env.lookups[0].resolve(admit());
    await until(() => a.status() === 200, 'A 200');
    await env.handled[0];
    const b = env.client(GET('beta'));
    await until(() => env.lookups.length === 2, 'lookup B');
    env.clock.skew(30000);
    env.clock.fireStale();
    await settleTicks();
    assert.equal(b.status(), null);
    assert.equal(env.events.stuck, 0);
    assert.equal(env.lane.snapshot().state, 'busy');
  });
});

// ---- loss --------------------------------------------------------------

test('disconnect during lookup suppresses write but retains capacity until work settles', async () => {
  await withEnv(async (env) => {
    const c = env.client(GET('alpha'));
    await until(() => env.lookups.length === 1, 'lookup');
    c.sock.destroy();
    await until(() => env.seen[0].resClosed, 'server observed loss');
    await settleTicks();
    assert.equal(env.lane.snapshot().state, 'busy');
    const b = env.client(GET('beta'));
    await until(() => b.status() === 429, '429 while lost work runs');
    const drained = env.lane.drain();
    let drainDone = false;
    drained.then(() => {
      drainDone = true;
    });
    await settleTicks();
    assert.equal(drainDone, false);
    env.lookups[0].resolve(admit());
    await env.handled[0];
    await drained;
    assert.equal(env.lookups.length, 1);
  });
});

// ---- drain -------------------------------------------------------------

test('drain with no permit emits start(false) and settled exactly once', async () => {
  await withEnv(async (env) => {
    const p1 = env.lane.drain();
    const p2 = env.lane.drain();
    env.lane.latchDrain();
    env.lane.onModuleDestroy();
    assert.equal(p1, p2);
    await p1;
    assert.deepEqual(env.events.drainStart, [false]);
    assert.equal(env.events.drainSettled, 1);
    assert.deepEqual(env.lane.snapshot(), { draining: true, state: 'idle' });
    const c = env.client(GET('alpha'));
    await until(() => c.status() === 503, '503 after latch');
    await env.handled[0];
    assert.equal(env.lookups.length, 0);
  });
});

test('drain with active lookup refuses once and waits for real settlement', async () => {
  await withEnv(async (env) => {
    const c = env.client(GET('alpha'));
    await until(() => env.lookups.length === 1, 'lookup');
    const p1 = env.lane.drain();
    const p2 = env.lane.beforeApplicationShutdown();
    assert.equal(p1, p2);
    assert.deepEqual(env.events.drainStart, [true]);
    await until(() => c.status() === 503, '503 on drain');
    let done = false;
    p1.then(() => {
      done = true;
    });
    await settleTicks();
    assert.equal(done, false);
    assert.equal(env.events.drainSettled, 0);
    env.lookups[0].resolve(admit());
    await p1;
    assert.equal(env.events.drainSettled, 1);
    assert.deepEqual(env.events.drainStart, [true]);
    assert.equal(c.count(), 1);
    await env.handled[0];
  });
});

test('drain while receiving stops receive, writes 503 and never looks up', async () => {
  await withEnv(async (env) => {
    const c = env.client(POSTH(24) + '{"left"');
    await until(() => env.seen.length === 1, 'request');
    await settleTicks();
    await env.lane.drain();
    await until(() => c.status() === 503, '503');
    await env.handled[0];
    assert.equal(env.lookups.length, 0);
    assert.equal(env.events.drainSettled, 1);
  });
});

test('throwing diagnostic sinks never alter custody', async () => {
  const clock = makeClock();
  const lane = new FixtureLane({
    binding: BINDING,
    clock,
    lookup: () => new Promise(() => undefined),
    onDrainStart: () => {
      throw new Error('sink');
    },
    onDrainSettled: () => {
      throw new Error('sink');
    },
  });
  await lane.drain();
  assert.deepEqual(lane.snapshot(), { draining: true, state: 'idle' });
});
