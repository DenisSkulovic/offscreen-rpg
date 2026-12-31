import { delay, http, HttpResponse } from 'msw';
import { server } from '../server';

/** How the API answers one restoration. `unreachable` fails the connection. */
export type Restoration = 'restored' | 'expired' | 'failed' | 'unreachable';

function respond(answer: Restoration): Response {
  if (answer === 'unreachable') {
    return HttpResponse.error();
  }
  if (answer === 'restored') {
    return new HttpResponse(null, { status: 204 });
  }
  const status = answer === 'expired' ? 409 : 503;
  const code = answer === 'expired' ? 'restore_expired' : 'unavailable';
  return HttpResponse.json(
    { type: 'about:blank', title: 'x', status, code },
    { status },
  );
}

/**
 * Answers restorations and records their owner tags. A request beyond the queued answers stays
 * open until `answer` settles the oldest open one.
 */
export function restoration(...queued: Restoration[]) {
  const owners: (string | null)[] = [];
  const open: ((answer: Restoration) => void)[] = [];
  server.use(
    http.post('*/api/account/restoration', async ({ request }) => {
      owners.push(request.headers.get('x-offscreen-owner'));
      const next =
        queued.shift() ??
        (await new Promise<Restoration>((resolve) => open.push(resolve)));
      return respond(next);
    }),
  );
  return {
    owners,
    async answer(answer: Restoration) {
      const settle = open.shift();
      if (!settle) {
        throw new Error('no open request to answer');
      }
      settle(answer);
      await delay(30);
    },
  };
}
