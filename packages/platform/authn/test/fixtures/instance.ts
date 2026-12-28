// Instances over a scripted store, for refusals and answers that need no real store: they happen
// before the store is read, or when it cannot answer. The flows against a real store are in
// test/integration.
import { createHmac } from 'node:crypto';

import type { ExpectedStatement } from '@offscreen/db/testing';
import { scriptedDatabase, storedRows } from '@offscreen/db/testing';

import { createAuthnServices } from '../../src/authn.module.js';
import type { Auth } from '../../src/better-auth/better-auth.client.js';

export const CONFIG = {
  origin: 'http://localhost:3000',
  secret: 'refusals-test-placeholder-secret-123456',
  githubClientId: 'client-id',
  githubClientSecret: 'client-secret',
};
export const SILENT = { warn: () => undefined, error: () => undefined };
const TOKEN = 'unknown-session-token';

/** Each lookup of a state also removes the expired ones, without waiting for it. */
const SWEEP: readonly ExpectedStatement[] = [
  {
    statement: /from "verification" where .*"expires_at" </,
    optional: true,
  },
  { statement: 'delete from "verification"', optional: true },
];

/** The read of the session `makeSessionCookie` names, which fails. */
export const FAILED_SESSION_READ: ExpectedStatement = {
  statement: 'from "session" where "session"."token" = $1',
  values: [TOKEN],
  answer: new Error('the store cannot answer'),
};

/** The services over a store that takes the statements of `script` and no other. */
export function makeServices(
  script: readonly ExpectedStatement[] = [],
  logger: Parameters<typeof createAuthnServices>[2] = SILENT,
) {
  return createAuthnServices(scriptedDatabase(script).db, CONFIG, logger);
}

/** The services over a store whose session read fails with `failure`, and the warnings given. */
export function makeFailingReads(failure: Error) {
  const warnings: unknown[] = [];
  const services = makeServices([{ ...FAILED_SESSION_READ, answer: failure }], {
    warn: (...call: unknown[]) => warnings.push(call),
    error: () => undefined,
  });
  return { ...services, warnings };
}

/** A cookie the instance accepts as correctly signed, for a session the store never answers for. */
export function makeSessionCookie(secret = CONFIG.secret): string {
  const signature = createHmac('sha256', secret).update(TOKEN).digest('base64');
  return `better-auth.session_token=${encodeURIComponent(`${TOKEN}.${signature}`)}`;
}

/**
 * Requests through an instance's own handler. The store answers `script` and refuses
 * any other statement; `asked` is what was asked of it.
 */
export function makeRequests(script: readonly ExpectedStatement[] = []) {
  const { db, queries } = scriptedDatabase(script);
  const { auth } = createAuthnServices(db, CONFIG, SILENT);
  return { asked: queries, ...requestsTo(auth) };
}

/** The requests of one instance, as its host passes them. */
export function requestsTo(auth: Pick<Auth, 'handler'>) {
  const send = async (path: string, init: RequestInit) => {
    const headers = new Headers(init.headers);
    headers.set('x-offscreen-client-ip', '127.0.0.1');
    return await auth.handler(
      new Request(`${CONFIG.origin}/api/auth${path}`, {
        ...init,
        headers,
        redirect: 'manual',
      }),
    );
  };
  return {
    get: async (path: string, headers: Record<string, string> = {}) =>
      await send(path, { headers }),
    post: async (
      path: string,
      body: unknown,
      headers: Record<string, string> = { origin: CONFIG.origin },
    ) =>
      await send(path, {
        method: 'POST',
        headers: { 'content-type': 'application/json', ...headers },
        body: JSON.stringify(body),
      }),
  };
}

/** A store that has no OAuth state of this value. */
export function makeUnknownState(state: string): readonly ExpectedStatement[] {
  return [
    {
      statement: '"verification"."identifier" = $1 order by',
      values: [`auth-state:${state}`],
    },
    ...SWEEP,
  ];
}

/** An insert that answers the row it was given. */
export function echoInsert(table: string): ExpectedStatement {
  return {
    statement: `insert into "${table}"`,
    answer: (statement) => {
      const [, columns = ''] = /\(([^)]*)\) values/.exec(statement.text) ?? [];
      const row = Object.fromEntries(
        columns
          .split(', ')
          .map((column, at) => [column.slice(1, -1), statement.values[at]]),
      );
      return storedRows([row])(statement);
    },
  };
}

/** The statements that keep one OAuth state from the start of a sign-in to its callback. */
export function makeKeptState(): readonly ExpectedStatement[] {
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
    ...SWEEP,
  ];
}
