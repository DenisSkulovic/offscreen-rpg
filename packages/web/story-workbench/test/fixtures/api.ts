import { delay, http, HttpResponse } from 'msw';
import { server } from '../server';
import { id, steps } from './evidence';

export const STEPS_PATH = '*/api/dev/stories/:story/steps';
export const CHANGES_PATH = '*/api/dev/stories/:story/passages/:n/changes';

export const refusal = (status: number, code: string) => () =>
  HttpResponse.json(
    {
      type: 'about:blank',
      title: 'Refused',
      status,
      code,
      // The API's error body (API-41, API-42) always carries its request id.
      requestId: '99a494e0-69d8-4186-b1a4-a0fc013b8236',
    },
    { status },
  );

/**
 * The inspection API with one passage change list. `answer` sets what the steps read answers from
 * now on; `requests` lists what was asked for.
 */
export function inspectionApi() {
  let respond: () => Response = () => HttpResponse.json(steps('one'));
  const requests: string[] = [];
  server.events.on('request:start', ({ request }) => {
    requests.push(`${request.method} ${new URL(request.url).pathname}`);
  });
  server.use(
    http.get(STEPS_PATH, () => respond()),
    http.get(CHANGES_PATH, () => HttpResponse.json({ items: [] })),
  );
  return {
    requests,
    answer: (next: () => Response) => {
      respond = next;
    },
  };
}

/** Holds the next steps reads until `release` is called, then answers the marked steps. */
export function holdSteps(marker: string) {
  let release: () => void = () => undefined;
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  server.use(
    http.get(STEPS_PATH, async () => {
      await gate;
      await delay(0);
      return HttpResponse.json(steps(marker));
    }),
  );
  return () => {
    release();
  };
}

/** Two pages of Library changes: one added document, then one removed. */
export function pagedChanges() {
  server.use(
    http.get(CHANGES_PATH, ({ request }) => {
      const cursor = new URL(request.url).searchParams.get('cursor');
      return HttpResponse.json(
        cursor
          ? {
              items: [
                {
                  documentId: id(72),
                  kind: 'removed',
                  before: 'b.md',
                  after: null,
                },
              ],
            }
          : {
              items: [
                {
                  documentId: id(71),
                  kind: 'added',
                  before: null,
                  after: 'a.md',
                },
              ],
              next: id(71),
            },
      );
    }),
  );
}
