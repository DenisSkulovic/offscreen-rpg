// What the instance answers when a sign-in callback fails, proved on the installed library: its
// failure codes are what the hook reads, so an upgrade that renames one turns these cases red.
import type { ExpectedStatement } from '@offscreen/db/testing';
import { scriptedDatabase } from '@offscreen/db/testing';
import { expect, test, vi } from 'vitest';
import { z } from 'zod';

import { captureOutput } from '../../test/fixtures/captured-output.js';
import type { Failure } from '../../test/fixtures/github.js';
import {
  answerAsGitHub,
  authorizationCode,
  SENTINEL,
} from '../../test/fixtures/github.js';
import {
  CONFIG,
  echoInsert,
  makeKeptState,
  makeRequests,
  makeUnknownState,
  requestsTo,
} from '../../test/fixtures/instance.js';
import { BetterAuthClient } from './better-auth.client.js';
import { FailedCallbackClient } from './failed-callback.client.js';

const EVIL = 'https://evil.example';
const START = { provider: 'github', callbackURL: '/library' };
const LOST = new Error(SENTINEL);
/** No case here signs out or gets a session, so the session service has nothing to do. */
const NO_SESSIONS = {
  revokeCurrentSession: async () => {
    await Promise.resolve();
  },
  removeExpired: async () => {
    await Promise.resolve();
  },
};
/** The error URL the sign-in page gives its start, and where a failed callback comes back to. */
const ERROR_URL = '/sign-in?error=signin&returnTo=%2Flibrary';
const BACK = `${CONFIG.origin}${ERROR_URL}`;

/**
 * Starts a sign-in over a store that keeps its state, after what `store` expects. `complete`
 * is GitHub's return: with a code, or with the `query` given; `errors` holds what the host was told.
 */
async function startCallback({
  fail,
  store = [],
  stateRead = true,
}: {
  fail?: Failure;
  store?: readonly ExpectedStatement[];
  /** False where `store` itself answers the read of the state. */
  stateRead?: boolean;
} = {}) {
  vi.stubGlobal(
    'fetch',
    async (input: string | URL, init?: RequestInit) =>
      await answerAsGitHub(new URL(input), init),
  );
  const errors: unknown[][] = [];
  const kept = makeKeptState().filter((_, at) => stateRead || at !== 1);
  const { db } = scriptedDatabase([...store, ...kept]);
  const failed = new FailedCallbackClient(CONFIG.origin, {
    error: (...call: unknown[]) => void errors.push(call),
  });
  const client = new BetterAuthClient(db, CONFIG, NO_SESSIONS, failed);
  const { get, post } = requestsTo(client.createInstance());
  const start = await post('/sign-in/social', {
    ...START,
    errorCallbackURL: ERROR_URL,
  });
  const { url } = z.object({ url: z.string() }).parse(await start.json());
  const state = new URL(url).searchParams.get('state') ?? '';
  const code = authorizationCode({
    id: 1,
    email: 'a@example.test',
    ...(fail !== undefined && { fail }),
  });
  const cookie = start.headers
    .getSetCookie()
    .map((line) => line.split(';')[0])
    .join('; ');
  const complete = async (query: Record<string, string> = { code }) =>
    await get(
      `/callback/github?${new URLSearchParams({ state, ...query }).toString()}`,
      { cookie },
    );
  return { complete, errors };
}

test.each([
  {
    way: 'given up at GitHub',
    fail: undefined,
    query: { error: 'access_denied', error_description: SENTINEL },
  },
  { way: 'with a code GitHub refuses', fail: 'token-error' as const },
  { way: 'with a profile GitHub does not give', fail: 'user-500' as const },
])(
  'AN-104 AN-80 a sign-in $way comes back with `signin` alone and no text of GitHub',
  async ({ fail, query }) => {
    const { complete, errors } = await startCallback(
      fail === undefined ? {} : { fail },
    );

    const response = await complete(query);

    expect(response.status).toBe(302);
    expect(response.headers.get('location')).toBe(BACK);
    expect(errors).toStrictEqual([]);
  },
);

test.each([
  { state: 'no', query: 'code=x' },
  { state: 'an unknown', query: 'code=x&state=unknown' },
])(
  'AN-93 AN-104 a callback with $state state leads to the sign-in page',
  async ({ query }) => {
    const { get } = makeRequests(
      makeUnknownState('unknown').map((expected) => ({
        ...expected,
        optional: true,
      })),
    );

    const response = await get(`/callback/github?${query}`);

    expect(response.headers.get('location')).toBe(
      `${CONFIG.origin}/sign-in?error=signin`,
    );
  },
);

test.each([
  {
    lookup: 'the state',
    stateRead: false,
    store: [{ statement: '"verification"."identifier" = $1', answer: LOST }],
  },
  {
    lookup: 'the user',
    stateRead: true,
    store: [{ statement: 'from "account"', answer: LOST }],
  },
])(
  'AN-16 AN-44 a store that fails while $lookup is looked up rejects, without output',
  async ({ store, stateRead }) => {
    const { complete } = await startCallback({ store, stateRead });

    const { result, output } = await captureOutput(
      async () => await Promise.allSettled([complete()]),
    );

    expect(result).toMatchObject([{ status: 'rejected' }]);
    expect(output).toBe('');
  },
);

test('AN-105 AN-44 a new user that cannot be stored tells the host once, with nothing of the person or the failure', async () => {
  const { complete, errors } = await startCallback({
    store: [
      { statement: 'from "account"' },
      { statement: /^select .* from "user"/ },
      { statement: 'insert into "user"', answer: LOST },
    ],
  });

  const { result, output } = await captureOutput(async () => await complete());

  expect(result.headers.get('location')).toBe(BACK);
  expect(errors).toStrictEqual([
    [{}, 'sign-in failed: the new user was not stored'],
  ]);
  expect(output).toBe('');
});

test.each([
  { error: 'internal_server_error' },
  { error: 'unable_to_create_user' },
])(
  'AN-104 AN-105 a stranger who sends `$error` to the callback gets our sign-in page and tells the host nothing',
  async ({ error }) => {
    const { complete, errors } = await startCallback();
    const forged = {
      error,
      error_description: SENTINEL,
      callbackURL: EVIL,
      errorCallbackURL: EVIL,
    };

    const answers = [
      await complete(forged),
      await complete({ ...forged, state: '' }),
    ];

    expect(answers.map(({ status }) => status)).toStrictEqual([302, 302]);
    expect(answers.map(({ headers }) => headers.get('location'))).toStrictEqual(
      [BACK, `${CONFIG.origin}/sign-in?error=signin`],
    );
    expect(errors).toStrictEqual([]);
  },
);

test('AN-67 a callback that signs the person in goes to its callback URL, unchanged', async () => {
  const { complete, errors } = await startCallback({
    store: [
      { statement: 'from "account"' },
      { statement: /^select .* from "user"/ },
      echoInsert('user'),
      echoInsert('account'),
      echoInsert('session'),
    ],
  });

  const response = await complete();

  expect(response.headers.get('location')).toBe('/library');
  expect(errors).toStrictEqual([]);
});

test('AN-107 a state that no start makes is not looked up', async () => {
  const { asked, get } = makeRequests();

  const response = await get('/callback/github?code=x&state=%00');

  expect(response.headers.get('location')).toBe(
    `${CONFIG.origin}/sign-in?error=signin`,
  );
  expect(asked()).toStrictEqual([]);
});
