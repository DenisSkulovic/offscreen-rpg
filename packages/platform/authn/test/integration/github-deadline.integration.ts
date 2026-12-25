// The installed, patched GitHub provider against a loopback stand-in for GitHub. The test swaps
// global fetch for one that sends the same request, with the provider's own signal, to the
// stand-in; real undici reads the headers and bodies. A deadline passes once the stand-in has the
// stalled request, and has answered as much as it will. No request leaves the machine.
import assert from 'node:assert/strict';
import type { ServerResponse } from 'node:http';
import { createServer } from 'node:http';
import { afterAll, beforeAll, test } from 'vitest';
import { github } from 'better-auth/social-providers';
import { holdDeadlines } from './fixture.js';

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
  /** The signal of its latest request. */
  signal?: AbortSignal | null | undefined;
  /** Lets the deadline of that request pass. */
  expire: () => void;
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
  if (call === undefined || scenario === undefined) {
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
    scenario.expire();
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
  globalThis.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input));
    const headers = new Headers(init?.headers);
    // The token exchange carries no bearer; its scenario rides in the code.
    const code = new URLSearchParams(
      init?.body instanceof URLSearchParams || typeof init?.body === 'string'
        ? init.body
        : '',
    ).get('code');
    if (code !== null) {
      headers.set('x-scenario', code);
    }
    const key = headers.get('authorization')?.replace(/^Bearer /i, '') ?? code;
    const scenario = scenarios.get(key ?? '');
    if (scenario) {
      scenario.signal = init?.signal;
    }
    const response = await realFetch(`${base}${url.pathname}`, {
      ...init,
      headers,
    });
    // Its headers have arrived; the caller reads the body when the deadline passes.
    if (scenario && PATHS[url.pathname] === scenario.call) {
      setImmediate(scenario.expire);
    }
    return response;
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

for (const call of ['token', 'user', 'emails'] as const) {
  for (const stall of ['headers', 'success-body', 'error-body'] as const) {
    test(`AN-49 the ${call} call stalled at its ${stall} settles at its deadline, once, with no result`, async () => {
      const deadlines = holdDeadlines();
      const key = `${call}-${stall}`;
      let expired = false;
      let markClosed: () => void = () => undefined;
      const closed = new Promise<void>((resolve) => (markClosed = resolve));
      const scenario: Scenario = {
        call,
        stall,
        requests: { token: 0, user: 0, emails: 0 },
        expire: () => {
          expired = true;
          deadlines.pass(scenario.signal);
        },
        closed,
        markClosed,
      };
      scenarios.set(key, scenario);
      const outcome =
        call === 'token'
          ? provider.validateAuthorizationCode({
              code: key,
              codeVerifier: 'v',
              redirectURI: 'http://127.0.0.1/cb',
            })
          : provider.getUserInfo({ accessToken: key });
      // No token set and no profile: the callback can never reach authenticated success.
      assert.equal(await outcome.catch(() => null), null);
      assert.ok(expired, 'the call ended before its deadline');
      assert.deepEqual([...new Set(deadlines.asked)], [5000]);
      assert.equal(scenario.requests[call], 1, 'retried');
      // The provider's request was actually torn down, not abandoned.
      await closed;
    });
  }
}
