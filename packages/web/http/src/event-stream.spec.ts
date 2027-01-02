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
  /** Something arrived on the connection. */
  hear(type: 'message' | 'alive') {
    this.dispatchEvent(new Event(type));
  }
}

const page = Object.assign(new EventTarget(), { visibilityState: 'visible' });
const browser = { onLine: true };
let browserWindow: EventTarget;
/** The callers of the case: they leave at its end, so none listens to the next one's page. */
const callers: AbortController[] = [];

function keep(
  readAgain: () => Promise<boolean> = () => Promise.resolve(true),
  path = '/api/stories/1/events',
) {
  const leaving = new AbortController();
  callers.push(leaving);
  const given: EventSource[] = [];
  const reads = vi.fn(readAgain);
  const losses = vi.fn();
  keepStreamOpen({
    path,
    ownerTag: 'owner 1',
    signal: leaving.signal,
    listen: (source) => given.push(source),
    onLost: losses,
    readAgain: reads,
  });
  return { leaving, given, reads, losses };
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
    callers.splice(0).forEach((caller) => {
      caller.abort();
    });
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
        readAgain: () => Promise.resolve(true),
      });
    }).toThrow(TypeError);
    expect(opened()).toHaveLength(0);
  });

  it('WH-29 leaves a dropped connection to the browser', async () => {
    const { reads } = keep();
    latest().accept();
    latest().drop();
    await wait(39_999);
    expect(opened()).toHaveLength(1);
    expect(reads).not.toHaveBeenCalled();
  });

  /** A read whose answer the case gives. */
  function heldRead() {
    let answer: (mayOpen: boolean) => void = () => undefined;
    const read = () =>
      new Promise<boolean>((resolve) => {
        answer = resolve;
      });
    return {
      read,
      answer: (mayOpen: boolean) => {
        answer(mayOpen);
      },
    };
  }

  it('WH-30 waits first, then reads, and opens a given-up stream again once the read has settled', async () => {
    const held = heldRead();
    const { given, reads } = keep(held.read);
    latest().refuse();
    await wait(1_999);
    expect(reads).not.toHaveBeenCalled();
    await wait(1);
    expect(reads).toHaveBeenCalledOnce();
    await wait(120_000);
    expect(opened()).toHaveLength(1);
    held.answer(true);
    await wait(0);
    expect(opened()).toHaveLength(2);
    expect(given).toEqual(opened());
  });

  it('WH-30 opens nothing when the read was refused', async () => {
    const { reads } = keep(() => Promise.resolve(false));
    latest().refuse();
    await wait(120_000);
    browserWindow.dispatchEvent(new Event('online'));
    expect(reads).toHaveBeenCalledOnce();
    expect(opened()).toHaveLength(1);
  });

  it('WH-30 a read that fails otherwise stops nothing', async () => {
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

  it('WH-36 reads and opens nothing while the page is hidden or offline, and does both as soon as neither holds', async () => {
    const { reads } = keep();
    latest().refuse();
    page.visibilityState = 'hidden';
    browser.onLine = false;
    await wait(120_000);
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(reads).not.toHaveBeenCalled();
    browser.onLine = true;
    browserWindow.dispatchEvent(new Event('online'));
    await wait(0);
    expect(reads).toHaveBeenCalledOnce();
    expect(opened()).toHaveLength(2);
    browserWindow.dispatchEvent(new Event('online'));
    page.dispatchEvent(new Event('visibilitychange'));
    await wait(0);
    expect(reads).toHaveBeenCalledOnce();
    expect(opened()).toHaveLength(2);
  });

  it('WH-36 a page hidden during the read opens its stream once visible, without reading again', async () => {
    const held = heldRead();
    const { reads } = keep(held.read);
    latest().refuse();
    await wait(2_000);
    page.visibilityState = 'hidden';
    held.answer(true);
    await wait(0);
    expect(opened()).toHaveLength(1);
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    expect(opened()).toHaveLength(2);
    expect(reads).toHaveBeenCalledOnce();
  });

  it('WH-31 closes the connection when the caller leaves', () => {
    const { leaving, reads } = keep();
    leaving.abort();
    expect(latest().readyState).toBe(2);
    latest().refuse();
    expect(reads).not.toHaveBeenCalled();
  });

  it('WH-38 opens nothing for a caller that has already left', () => {
    keepStreamOpen({
      path: '/api/stories/1/events',
      ownerTag: 'owner-1',
      signal: AbortSignal.abort(),
      listen: () => undefined,
      readAgain: () => Promise.resolve(true),
    });
    expect(opened()).toHaveLength(0);
  });

  it('WH-31 reads and opens nothing once the caller left during the wait', async () => {
    const { leaving, reads } = keep();
    latest().refuse();
    await wait(500);
    leaving.abort();
    await wait(120_000);
    browserWindow.dispatchEvent(new Event('online'));
    expect(reads).not.toHaveBeenCalled();
    expect(opened()).toHaveLength(1);
  });

  it('WH-31 opens nothing for a caller that left during the read', async () => {
    const held = heldRead();
    const { leaving } = keep(held.read);
    latest().refuse();
    await wait(2_000);
    leaving.abort();
    held.answer(true);
    await wait(120_000);
    expect(opened()).toHaveLength(1);
  });

  it('WH-39 WH-40 closes a connection silent for 40 s, tells the caller, waits, reads and connects', async () => {
    const { reads, losses } = keep();
    latest().accept();
    await wait(39_999);
    expect([latest().readyState, losses.mock.calls]).toEqual([1, []]);
    await wait(1);
    expect(latest().readyState).toBe(2);
    expect(losses).toHaveBeenCalledOnce();
    await wait(1_999);
    expect(reads).not.toHaveBeenCalled();
    await wait(1);
    expect(reads).toHaveBeenCalledOnce();
    expect(opened()).toHaveLength(2);
  });

  it('WH-39 counts a connection that never opens, and waits longer after each', async () => {
    const { losses } = keep();
    await wait(40_000 + 2_000);
    expect(opened()).toHaveLength(2);
    await wait(40_000 + 3_999);
    expect(opened()).toHaveLength(2);
    await wait(1);
    expect(opened()).toHaveLength(3);
    expect(losses).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      'an opening',
      (source: FakeEventSource) => {
        source.accept();
      },
    ],
    [
      'a message',
      (source: FakeEventSource) => {
        source.hear('message');
      },
    ],
    [
      'an alive',
      (source: FakeEventSource) => {
        source.hear('alive');
      },
    ],
    [
      'the browser reconnecting',
      (source: FakeEventSource) => {
        source.drop();
      },
    ],
  ])('WH-39 %s starts the 40 s again', async (_name, happen) => {
    keep();
    await wait(15_000);
    happen(latest());
    await wait(39_999);
    expect(latest().readyState).not.toBe(2);
    await wait(1);
    expect(latest().readyState).toBe(2);
  });

  it('WH-40 tells the caller of every loss the browser finds, and once of a given-up connection', async () => {
    const { losses } = keep();
    latest().drop();
    latest().refuse();
    expect(losses).toHaveBeenCalledTimes(2);
    page.visibilityState = 'hidden';
    await wait(120_000);
    expect(losses).toHaveBeenCalledTimes(2);
  });

  it('WH-36 WH-39 a hidden page whose connection went silent reads and connects once visible', async () => {
    const { reads, losses } = keep();
    latest().accept();
    page.visibilityState = 'hidden';
    await wait(120_000);
    expect(losses).toHaveBeenCalledOnce();
    expect(reads).not.toHaveBeenCalled();
    expect(opened()).toHaveLength(1);
    page.visibilityState = 'visible';
    page.dispatchEvent(new Event('visibilitychange'));
    await wait(0);
    expect(reads).toHaveBeenCalledOnce();
    expect(opened()).toHaveLength(2);
  });

  it('WH-31 WH-39 leaves no timer once the caller left', async () => {
    const { leaving, losses } = keep();
    latest().accept();
    leaving.abort();
    expect(vi.getTimerCount()).toBe(0);
    await wait(120_000);
    expect(losses).not.toHaveBeenCalled();
  });
});
