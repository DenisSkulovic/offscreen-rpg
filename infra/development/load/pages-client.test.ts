import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

import { StoryPage } from './pages-client.ts';

const get = vi.hoisted(() => vi.fn());
vi.mock('node:http', () => ({ get }));

type Answer = 'stream' | 'no connection' | 'no stream';

/** What the page did, with the second of it. */
let done: string[] = [];
let answers: Answer[] = [];
let stream: EventEmitter;

const note = (what: string) =>
  done.push(`${what} at ${String(performance.now() / 1000)}`);

/** An API that gives each connection the next of `answers`. */
function answerConnection(
  _url: unknown,
  _options: unknown,
  respond: (response: EventEmitter) => void,
) {
  const request = Object.assign(new EventEmitter(), {
    setTimeout: () => undefined,
    destroy: () => undefined,
  });
  const answer = answers.shift() ?? 'no connection';
  note('connect');
  queueMicrotask(() => {
    if (answer === 'no connection') {
      request.emit('error', new Error('refused'));
      return;
    }
    stream = Object.assign(new EventEmitter(), {
      statusCode: answer === 'stream' ? 200 : 500,
      setEncoding: () => undefined,
    });
    respond(stream);
  });
  return request;
}

beforeEach(() => {
  done = [];
  vi.useFakeTimers({
    toFake: ['setTimeout', 'clearTimeout', 'performance'],
    now: 0,
  });
  vi.spyOn(Math, 'random').mockReturnValue(0.5);
  get.mockImplementation(answerConnection);
  vi.stubGlobal(
    'fetch',
    vi.fn(() => {
      note('read');
      return Promise.resolve(Response.json({ title: 'v1' }));
    }),
  );
});

afterEach(() => {
  vi.useRealTimers();
});

const NOTHING = { lost: () => undefined, returned: () => undefined };

async function openPage(given: readonly Answer[]): Promise<StoryPage> {
  answers = ['stream', ...given];
  const page = new StoryPage({ url: 'http://x', cookie: 'c', storyId: 's' });
  await page.listen(NOTHING);
  done = [];
  return page;
}

test.each([
  ['the wait that the stream named', 'retry: 4000\n\n', 4],
  ['3 s where it named none', ':\n\n', 3],
])(
  'DEV-98 a page that lost its stream connects again after %s, also after a refused connection',
  async (_case, sent, wait) => {
    const page = await openPage(['no connection', 'stream']);
    stream.emit('data', sent);
    stream.emit('close');
    await vi.advanceTimersByTimeAsync(30_000);
    page.close();
    expect(done).toStrictEqual([
      `connect at ${String(wait)}`,
      `connect at ${String(2 * wait)}`,
      `read at ${String(2 * wait)}`,
    ]);
  },
);

test('DEV-95 a page reads at a notice and not at a sign of life, as the web page does', async () => {
  const page = await openPage([]);
  stream.emit('data', 'event: alive\nid: 1\n');
  stream.emit('data', 'data: \n\n');
  await vi.advanceTimersByTimeAsync(1_000);
  expect(done).toStrictEqual([]);
  stream.emit('data', 'id: 2\ndata: {"storyId":"s"}\n\n');
  await vi.advanceTimersByTimeAsync(1_000);
  page.close();
  expect(done).toStrictEqual(['read at 1']);
});

test('DEV-99 a page that was answered no stream stays without one, and tells the status', async () => {
  const page = await openPage(['no stream', 'stream']);
  stream.emit('close');
  await vi.advanceTimersByTimeAsync(30_000);
  expect(done).toStrictEqual(['connect at 3']);
  expect(page.connected).toBe(false);
  expect(page.refusedWith).toBe(500);
  page.close();
});

test('DEV-96 a stream that is refused at the start ends the run with its status', async () => {
  answers = ['no stream'];
  const page = new StoryPage({ url: 'http://x', cookie: 'c', storyId: 's' });
  await expect(page.listen()).rejects.toThrow('refused with 500');
});

test('DEV-99 a page tells when it lost its stream and when it had one again', async () => {
  const told: string[] = [];
  answers = ['stream', 'stream'];
  const page = new StoryPage({ url: 'http://x', cookie: 'c', storyId: 's' });
  await page.listen({
    lost: () => told.push('lost'),
    returned: (atMs) => told.push(`back at ${String(atMs)}`),
  });
  expect(page.connected).toBe(true);
  stream.emit('close');
  expect(page.connected).toBe(false);
  await vi.advanceTimersByTimeAsync(3_000);
  expect(page.connected).toBe(true);
  expect(told).toStrictEqual(['lost', 'back at 3000']);
  page.close();
});
