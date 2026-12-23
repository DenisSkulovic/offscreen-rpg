import { http, HttpResponse, type HttpResponseResolver } from 'msw';
import { server } from '../server';

// The API's problem body (API-41, API-42) always carries its request id.
export const problem = (status: number, code: string) =>
  HttpResponse.json(
    {
      type: 'about:blank',
      title: 'Refused',
      status,
      code,
      requestId: '99a494e0-69d8-4186-b1a4-a0fc013b8236',
    },
    { status },
  );

export const saved = () =>
  HttpResponse.json({ status: 'applied', version: '9' });

export interface Write {
  path: string;
  commandId: string;
  body: unknown;
}

/**
 * Answers each PUT that matches with the next response; the last one repeats. Returns the writes,
 * in order, as they arrive.
 */
export function onWrite(path: string, ...answers: (() => Response)[]) {
  const writes: Write[] = [];
  const resolver: HttpResponseResolver = async ({ params, request }) => {
    writes.push({
      path: new URL(request.url).pathname,
      commandId: String(params.commandId),
      body: await request.json(),
    });
    const answer = answers[Math.min(writes.length, answers.length) - 1];
    if (!answer) {
      throw new Error('onWrite needs an answer');
    }
    return answer();
  };
  server.use(http.put(path, resolver));
  return writes;
}

export const ALLOWANCE_WRITES =
  '*/api/admin/accounts/:userId/usage/allowance/:commandId';
export const ACCOUNT_FREEZE_WRITES =
  '*/api/admin/accounts/:userId/usage/freeze/:commandId';
export const PLATFORM_FREEZE_WRITES = '*/api/admin/freeze/:commandId';
