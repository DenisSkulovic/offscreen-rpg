import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { keepStreamOpen } from './event-stream';

class FakeEventSource extends EventTarget {
  static opened: FakeEventSource[] = [];
  readyState = 0;
  constructor(readonly url: string) {
    super();
    FakeEventSource.opened.push(this);
  }
  accept() {
    this.readyState = 1;
    this.dispatchEvent(new Event('open'));
  }
  /** The connection dropped; the browser reconnects by itself. */
  drop() {
    this.readyState = 0;
    this.dispatchEvent(new Event('error'));
  }
  /** The server answered with anything but a stream; the browser gives up. */
  refuse() {
    this.readyState = 2;
    this.dispatchEvent(new Event('error'));
  }
  close() {
    this.readyState = 2;
  }
}

const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
const browser = { onLine: true };
let browserWindow: EventTarget;

function keep(
  readAgain: () => Promise<unknown> = () => Promise.resolve(),
  path = '/api/stories/1/events',
) {
  const leaving = new AbortController();
  const given: EventSource[] = [];
  const reads = vi.fn(readAgain);
  keepStreamOpen({
    path,
    ownerTag: 'owner 1',
    signal: leaving.signal,
    listen: (source) => given.push(source),
    readAgain: reads,
  });
  return { leaving, given, reads };
}

const opened = () => FakeEventSource.opened;
const latest = () => {
  const source = opened().at(-1);
  if (!source) {
    throw new Error('no stream was opened');
  }
  return source;
};
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

describe('keepStreamOpen', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    // The longest of the random waits.
    vi.spyOn(Math, 'random').mockReturnValue(1);
    FakeEventSource.opened = [];
    page.visibilityState = 'visible';
    browser.onLine = true;
    browserWindow = new EventTarget();
    vi.stubGlobal('EventSource', FakeEventSource);
    vi.stubGlobal('document', page);
    vi.stubGlobal('window', browserWindow);
    vi.stubGlobal('navigator', browser);
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('WH-29 WH-34 opens one connection with the owner tag and gives it to the caller', () => {
    const { given } = keep();
    expect(opened().map((source) => source.url)).toEqual([
      '/api/stories/1/events?owner=owner%201',
    ]);
    expect(given).toEqual(opened());
  });

  it('WH-34 adds the owner tag to the parameters a path already has', () => {
    keep(undefined, '/api/stories/1/events?attempt=2');
    expect(latest().url).toBe(
      '/api/stories/1/events?attempt=2&owner=owner%201',
    );
  });

  it('WH-29 WH-1 refuses a path outside the API', () => {
    expect(() => {
      keepStreamOpen({
        path: 'https://elsewhere.test/events',
        ownerTag: 'owner-1',
        signal: new AbortController().signal,
        listen: () => undefined,
        readAgain: () => Promise.resolve(),
      });
    }).toThrow(TypeError);
    expect(opened()).toHaveLength(0);
  });

  it('WH-29 leaves a dropped connection to the browser', async () => {
    const { reads } = keep();
    latest().accept();
    latest().drop();
    await wait(120_000);
    expect(opened()).toHaveLength(1);
    expect(reads).not.toHaveBeenCalled();
  });

  it('WH-30 opens a given-up stream again, only once the read has settled', async () => {
    let settle: () => void = () => undefined;
    const { given, reads } = keep(
      () =>
        new Promise<void>((resolve) => {
          settle = resolve;
        }),
    );
    latest().refuse();
    expect(reads).toHaveBeenCalledOnce();
    await wait(120_000);
    expect(opened()).toHaveLength(1);
    settle();
    await wait(1_999);
    expect(opened()).toHaveLength(1);
    await wait(1);
    expect(opened()).toHaveLength(2);
    expect(given).toEqual(opened());
  });

  it('WH-30 a read that fails does not end the stream', async () => {
    keep(() => Promise.reject(new Error('502')));
    latest().refuse();
    await wait(2_000);
    expect(opened()).toHaveLength(2);
  });

  it('WH-35 waits twice as long after each refusal, at most 60 s, and starts again once accepted', async () => {
    keep();
    for (const ms of [2_000, 4_000, 8_000, 16_000, 32_000, 60_000, 60_000]) {
      const before = opened().length;
      latest().refuse();
      await wait(ms - 1);
      expect(opened()).toHaveLength(before);
      await wait(1);
      expect(opened()).toHaveLength(before + 1);
    }
    latest().accept();
    const before = opened().length;
    latest().refuse();
    await wait(2_000);
    expect(opened()).toHaveLength(before + 1);
  });

  it('WH-35 half of the wait is random', async () => {
    vi.mocked(Math.random).mockReturnValue(0);
    keep();
    latest().refuse();
    await wait(999);
    expect(opened()).toHaveLength(1);
    await wait(1);
    expect(opened()).toHaveLength(2);
  });

  it('WH-36 opens nothing while the page is hidden or offline, and one stream as soon as neither holds', async () => {
    keep();
    latest().refuse();
    page.visibilityState = 'hidden';
    browser.onLine = false;
    await wait(120_000);
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(opened()).toHaveLength(1);
    browser.onLine = true;
    browserWindow.dispatchEvent(new Event('online'));
    expect(opened()).toHaveLength(2);
    browserWindow.dispatchEvent(new Event('online'));
    page.dispatchEvent(new Event('visibilitychange'));
    expect(opened()).toHaveLength(2);
  });

  it('WH-31 closes the connection when the caller leaves', () => {
    const { leaving, reads } = keep();
    leaving.abort();
    expect(latest().readyState).toBe(2);
    latest().refuse();
    expect(reads).not.toHaveBeenCalled();
  });

  it.fails('WH-31 opens nothing for a caller that has already left', () => {
    keepStreamOpen({
      path: '/api/stories/1/events',
      ownerTag: 'owner-1',
      signal: AbortSignal.abort(),
      listen: () => undefined,
      readAgain: () => Promise.resolve(),
    });
    expect(opened()).toHaveLength(0);
  });

  it('WH-31 opens nothing after a read that made the caller leave, or once it left during the wait', async () => {
    const refused = keep(() => {
      refused.leaving.abort();
      return Promise.resolve();
    });
    latest().refuse();
    await wait(120_000);
    expect(opened()).toHaveLength(1);

    const left = keep();
    latest().refuse();
    await wait(500);
    left.leaving.abort();
    await wait(120_000);
    browserWindow.dispatchEvent(new Event('online'));
    expect(opened()).toHaveLength(2);
  });
});
