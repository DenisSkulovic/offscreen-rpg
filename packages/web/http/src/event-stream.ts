import { requireApiPath } from './input';

/** The longest first wait before a stream is opened again; it doubles with each refusal in a row. */
const FIRST_WAIT_MS = 2_000;
const LONGEST_WAIT_MS = 60_000;
/** Longer than two of the server's quiet ticks, at each of which it says `alive` (WH-39). */
const SILENCE_LIMIT_MS = 40_000;
/** `EventSource.CLOSED`: the browser gave the connection up. While it reconnects, the state is 0. */
const CLOSED = 2;

/** Half of the wait is random, so pages that lost the same server do not return together. */
function nextWait(refusals: number): number {
  const longest = Math.min(FIRST_WAIT_MS * 2 ** refusals, LONGEST_WAIT_MS);
  return (longest * (1 + Math.random())) / 2;
}

const withOwner = (path: string, ownerTag: string) =>
  `${path}${path.includes('?') ? '&' : '?'}owner=${encodeURIComponent(ownerTag)}`;

const pageIsActive = () =>
  document.visibilityState === 'visible' && navigator.onLine;

/**
 * Runs the step it was last given as soon as the page is visible and online, and nothing once
 * `signal` has aborted.
 */
function whenPageActive(signal: AbortSignal): (step: () => void) => void {
  let due: (() => void) | undefined;
  const run = () => {
    const step = due;
    if (step && !signal.aborted && pageIsActive()) {
      due = undefined;
      step();
    }
  };
  document.addEventListener('visibilitychange', run, { signal });
  window.addEventListener('online', run, { signal });
  return (step) => {
    due = step;
    run();
  };
}

/** Calls `onSilent` once nothing was heard for the silence limit since the last `restart`. */
function silenceLimit(onSilent: () => void) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const stop = () => {
    clearTimeout(timer);
  };
  const restart = () => {
    stop();
    timer = setTimeout(onSilent, SILENCE_LIMIT_MS);
  };
  return { restart, stop };
}

/**
 * The way back of a connection that was given up: a wait, which grows until one is accepted again,
 * then the read, then `open` unless the read was refused. A read that failed otherwise stops
 * nothing.
 */
function wayBack(
  signal: AbortSignal,
  readAgain: () => Promise<boolean>,
  open: () => void,
) {
  let refusals = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const onceActive = whenPageActive(signal);
  const reopen = () => {
    onceActive(open);
  };
  const read = () => {
    readAgain().then((mayOpen) => {
      if (mayOpen) {
        reopen();
      }
    }, reopen);
  };
  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer);
    },
    { once: true },
  );
  return {
    accepted: () => {
      refusals = 0;
    },
    start: () => {
      timer = setTimeout(() => {
        onceActive(read);
      }, nextWait(refusals));
      refusals += 1;
    },
  };
}

interface KeptStream {
  /** It may have parameters of its own; the owner tag is added to them. */
  path: string;
  ownerTag: string;
  signal: AbortSignal;
  /** Adds the caller's listeners to a connection, once for each connection. */
  listen: (source: EventSource) => void;
  /**
   * Told of every loss (WH-40): each error of the browser, and a silence. One outage may call it
   * more than once.
   */
  onLost?: () => void;
  /** Resolves to `false` when the read was refused; a read that failed otherwise may reject. */
  readAgain: () => Promise<boolean>;
}

/**
 * Keeps one event stream of the API open until `signal` aborts. The browser reconnects a dropped
 * connection itself, but gives up for good when the server answers with anything but a stream,
 * and does not say what it answered. So after a wait `readAgain` reads the same resource, and
 * says whether the stream may be opened again. A connection on which nothing happens for too
 * long has died without a sign: it is closed and counts as given up.
 */
export function keepStreamOpen({
  path,
  ownerTag,
  signal,
  listen,
  onLost,
  readAgain,
}: Readonly<KeptStream>): void {
  const url = withOwner(requireApiPath(path), ownerTag);
  if (signal.aborted) {
    return;
  }
  const silence = silenceLimit(silent);
  const back = wayBack(signal, readAgain, () => {
    source = connect();
  });
  let source = connect();

  function connect(): EventSource {
    const next = new EventSource(url);
    listen(next);
    next.addEventListener('open', back.accepted, { signal });
    for (const type of ['open', 'message', 'alive']) {
      next.addEventListener(type, silence.restart, { signal });
    }
    next.addEventListener('error', failed, { signal });
    silence.restart();
    return next;
  }

  /** While the browser reconnects by itself, its attempts count as signs. */
  function failed(): void {
    // The caller's own handling comes first, so the read later joins the one it starts.
    onLost?.();
    if (source.readyState === CLOSED) {
      giveUp();
    } else {
      silence.restart();
    }
  }

  /** Closing raises no `error`, so the caller is told from here. */
  function silent(): void {
    onLost?.();
    source.close();
    giveUp();
  }

  function giveUp(): void {
    silence.stop();
    back.start();
  }

  signal.addEventListener(
    'abort',
    () => {
      silence.stop();
      source.close();
    },
    { once: true },
  );
}
