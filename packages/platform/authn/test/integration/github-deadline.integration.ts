// The installed, patched GitHub provider against a loopback stand-in for GitHub. The test swaps
// global fetch for one that sends the same request, with the provider's own signal, to the
// stand-in; real undici reads the headers and bodies. No request leaves the machine.
import assert from 'node:assert/strict';
import { createServer, type ServerResponse } from 'node:http';
import { afterAll, beforeAll, test } from 'vitest';
import { github } from 'better-auth/social-providers';
import { hurryDeadlines } from './fixture.js';

type Call = 'token' | 'user' | 'emails';
type Stall = 'headers' | 'success-body' | 'error-body';

const PATHS: Record<string, Call> = {
  '/login/oauth/access_token': 'token',
  '/user': 'user',
  '/user/emails': 'emails',
};
const OK: Record<Call, string> = {
  token: JSON.stringify({ access_token: 'synthetic', token_type: 'bearer' }),
  user: JSON.stringify({ id: 7, login: 'synthetic', email: 'a@example.test' }),
  emails: JSON.stringify([{ email: 'a@example.test', primary: true }]),
};

/** Per scenario (keyed by the bearer/code value): which call stalls, how, and what it saw. */
interface Scenario {
  call: Call;
  stall: Stall;
  requests: Record<Call, number>;
  closed: Promise<void>;
  markClosed: () => void;
}
const scenarios = new Map<string, Scenario>();
const open = new Set<ServerResponse>();

const server = createServer((request, response) => {
  const call = PATHS[new URL(request.url ?? '/', 'http://x').pathname];
  const key =
    request.headers.authorization?.replace(/^Bearer /i, '') ??
    request.headers['x-scenario'];
  const scenario = typeof key === 'string' ? scenarios.get(key) : undefined;
  if (!call || !scenario) {
    response.writeHead(404).end();
    return;
  }
  scenario.requests[call] += 1;
  if (call !== scenario.call) {
    response.writeHead(200, { 'content-type': 'application/json' });
    response.end(
      call === 'token'
        ? JSON.stringify({ access_token: key, token_type: 'bearer' })
        : OK[call],
    );
    return;
  }
  open.add(response);
  response.on('close', () => {
    open.delete(response);
    scenario.markClosed();
  });
  if (scenario.stall === 'headers') {
    response.flushHeaders = () => {
      void 0;
    };
    return;
  }
  response.writeHead(scenario.stall === 'success-body' ? 200 : 500, {
    'content-type': 'application/json',
  });
  response.write(OK[call].slice(0, 5));
});

let base = '';
const realFetch = globalThis.fetch;

beforeAll(async () => {
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const address = server.address();
  assert.ok(address !== null && typeof address === 'object', 'not listening');
  base = `http://127.0.0.1:${String(address.port)}`;
  globalThis.fetch = (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = new Headers(init?.headers);
    // The token exchange carries no bearer; its scenario rides in the code.
    const code = new URLSearchParams(
      init?.body instanceof URLSearchParams || typeof init?.body === 'string'
        ? init.body
        : '',
    ).get('code');
    if (code) {
      headers.set('x-scenario', code);
    }
    return realFetch(`${base}${url.pathname}`, { ...init, headers });
  };
});

afterAll(async () => {
  globalThis.fetch = realFetch;
  for (const response of open) {
    response.destroy();
  }
  await new Promise<void>((resolve) =>
    server.close(() => {
      resolve();
    }),
  );
});

const provider = github({ clientId: 'synthetic', clientSecret: 'synthetic' });

async function run(call: Call, stall: Stall) {
  const key = `${call}-${stall}`;
  let markClosed = () => {
    void 0;
  };
  const closed = new Promise<void>((resolve) => (markClosed = resolve));
  const scenario: Scenario = {
    call,
    stall,
    requests: { token: 0, user: 0, emails: 0 },
    closed,
    markClosed,
  };
  scenarios.set(key, scenario);
  const started = performance.now();
  const outcome =
    call === 'token'
      ? provider.validateAuthorizationCode({
          code: key,
          codeVerifier: 'v',
          redirectURI: 'http://127.0.0.1/cb',
        })
      : provider.getUserInfo({ accessToken: key });
  // Finite watchdog: a broken deadline fails the test instead of hanging it.
  const watchdog = new Promise<'hung'>((resolve) =>
    setTimeout(() => {
      resolve('hung');
    }, 9_000).unref(),
  );
  const result = await Promise.race([
    outcome.then(
      (value) => ({ value }),
      (error: unknown) => ({ error }),
    ),
    watchdog,
  ]);
  const elapsed = performance.now() - started;
  return { scenario, result, elapsed };
}

const cases: [Call, Stall][] = (['token', 'user', 'emails'] as const).flatMap(
  (call) =>
    (['headers', 'success-body', 'error-body'] as const).map(
      (stall) => [call, stall] as [Call, Stall],
    ),
);

test('AN-49 each GitHub call settles at its deadline, once, with no result', async () => {
  const deadlines = hurryDeadlines();
  const runs = await Promise.all(
    cases.map(([call, stall]) => run(call, stall)),
  );
  assert.deepEqual([...new Set(deadlines)], [5_000]);
  for (const { scenario, result, elapsed } of runs) {
    const label = `${scenario.call} stalled at ${scenario.stall}`;
    assert.notEqual(result, 'hung', `${label}: never settled`);
    assert.ok(
      elapsed >= 98 && elapsed < 2_500,
      `${label}: ${String(elapsed)} ms`,
    );
    // No token set and no profile: the callback can never reach authenticated success.
    if (typeof result === 'object' && 'value' in result) {
      assert.equal(result.value, null, label);
    }
    assert.equal(scenario.requests[scenario.call], 1, `${label}: retried`);
    // The provider's request was actually torn down, not abandoned.
    await Promise.race([
      scenario.closed,
      new Promise((_, reject) =>
        setTimeout(() => {
          reject(new Error(`${label}: still open`));
        }, 2_000).unref(),
      ),
    ]);
  }
});
