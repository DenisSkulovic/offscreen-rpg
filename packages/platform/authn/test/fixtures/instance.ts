// Instances over a scripted store, for refusals and answers that need no real store: they happen
// before the store is read, or when it cannot answer. The flows against a real store are in
// test/integration.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import {
  scriptedDatabase,
  storedRows,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { APIError } from 'better-auth/api';
import { createAuthnServices } from '../../src/authn.module.js';

export const config = {
  origin: 'http://localhost:3000',
  secret: 'refusals-test-placeholder-secret-123456',
  githubClientId: 'client-id',
  githubClientSecret: 'client-secret',
};
export const TOKEN = 'unknown-session-token';

/** An instance whose store must not be read. */
export const unread = () => createAuthnServices(scriptedDatabase().db, config);

/** An instance whose store fails the read of the cookie's session. */
export const storeDown = () =>
  createAuthnServices(
    scriptedDatabase([
      {
        statement: 'from "session" where "session"."token" = $1',
        values: [TOKEN],
        answer: new Error('the store cannot answer'),
      },
    ]).db,
    config,
  );

/** A cookie the instance accepts as correctly signed, for a session the store never answers for. */
export const signedCookie = (secret = config.secret) => {
  const signature = createHmac('sha256', secret).update(TOKEN).digest('base64');
  return `better-auth.session_token=${encodeURIComponent(`${TOKEN}.${signature}`)}`;
};

export async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof APIError);
    return error;
  }
  return assert.fail('the request was not refused');
}

/**
 * Requests through an instance's own handler, as its host passes them. The store takes the count of
 * each request and answers `script`; it refuses any other statement.
 */
export function requests(script: readonly ExpectedStatement[] = []) {
  const { db, queries } = scriptedDatabase([
    { statement: 'from "rate_limit"', optional: true },
    { statement: 'insert into "rate_limit"', optional: true },
    ...script,
  ]);
  const { auth } = createAuthnServices(db, config);
  const send = (path: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    headers.set('x-offscreen-client-ip', '127.0.0.1');
    return auth.handler(
      new Request(`${config.origin}/api/auth${path}`, {
        ...init,
        headers,
        redirect: 'manual',
      }),
    );
  };
  return {
    /** What was asked of the store beside the count. */
    asked: () => queries().filter(({ text }) => !text.includes('"rate_limit"')),
    get: (path: string, headers: Record<string, string> = {}) =>
      send(path, { headers }),
    post: (
      path: string,
      body: unknown,
      headers: Record<string, string> = { origin: config.origin },
    ) =>
      send(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      }),
  };
}

/** Each lookup of a state also removes the expired ones, without waiting for it. */
const sweep: ExpectedStatement[] = [
  {
    statement: /from "verification" where .*"expires_at" </,
    optional: true,
  },
  { statement: 'delete from "verification"', optional: true },
];

/** A store that has no OAuth state of this value. */
export const noState = (state: string): ExpectedStatement[] => [
  {
    statement: '"verification"."identifier" = $1 order by',
    values: [`auth-state:${state}`],
  },
  ...sweep,
];

/** The statements that keep one OAuth state from the start of a sign-in to its callback. */
export function keptState(): ExpectedStatement[] {
  let kept: Record<string, unknown> = {};
  return [
    {
      statement: 'insert into "verification"',
      answer: (statement) => {
        const { text, values } = statement;
        const [, columns = ''] = /\(([^)]*)\) values/.exec(text) ?? [];
        kept = Object.fromEntries(
          columns
            .split(', ')
            .map((column, at) => [column.slice(1, -1), values[at]]),
        );
        return storedRows([kept])(statement);
      },
    },
    {
      // Found, then found again to be removed: a state is used once.
      statement: /^select .* where "verification"\."identifier" = \$1 /,
      answer: (statement) => storedRows([kept])(statement),
    },
    ...sweep,
  ];
}
