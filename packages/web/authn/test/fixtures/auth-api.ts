import { delay, http, HttpResponse } from 'msw';
import { server } from '../server';

/** How the auth API answers one request. `expired`: there is no session. `unreachable` fails the connection. */
export type Answer = 'accepted' | 'refused' | 'expired' | 'unreachable';

export interface SentRequest {
  url: string;
  body: unknown;
}

function respond(answer: Answer): Response {
  if (answer === 'unreachable') {
    return HttpResponse.error();
  }
  if (answer === 'refused') {
    return HttpResponse.json({ message: 'x' }, { status: 403 });
  }
  if (answer === 'expired') {
    return HttpResponse.json({ message: 'x' }, { status: 401 });
  }
  // `redirect: false` keeps the document: the browser leaving is GitHub's part.
  return HttpResponse.json({ success: true, redirect: false });
}

/**
 * Answers one auth operation and records what was asked. The queued answers are used in
 * order; a request beyond them stays open until `answer` settles the oldest open one.
 */
export function authOperation(
  operation: 'sign-in/social' | 'sign-out',
  ...queued: Answer[]
) {
  const sent: SentRequest[] = [];
  const open: ((answer: Answer) => void)[] = [];
  server.use(
    http.post(`*/api/auth/${operation}`, async ({ request }) => {
      const text = await request.text();
      sent.push({
        url: request.url,
        body: text === '' ? undefined : (JSON.parse(text) as unknown),
      });
      const next =
        queued.shift() ??
        (await new Promise<Answer>((resolve) => open.push(resolve)));
      return respond(next);
    }),
  );
  return {
    sent,
    async answer(answer: Answer) {
      const settle = open.shift();
      if (!settle) {
        throw new Error('no open request to answer');
      }
      settle(answer);
      // Long enough for the response to reach the caller.
      await delay(30);
    },
  };
}
