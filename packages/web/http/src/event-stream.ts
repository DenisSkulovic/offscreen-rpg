import { requireApiPath } from './input';

/** The longest first wait before a stream is opened again; it doubles with each refusal in a row. */
const FIRST_WAIT_MS = 2_000;
const LONGEST_WAIT_MS = 60_000;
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

/**
 * Keeps one event stream of the API open until `signal` aborts. The browser reconnects a dropped
 * connection itself, but gives up for good when the server answers with anything but a stream,
 * and does not say what it answered. So after a wait `readAgain` reads the same resource, and
 * says whether the stream may be opened again.
 */
export function keepStreamOpen({
  path,
  ownerTag,
  signal,
  listen,
  readAgain,
}: Readonly<{
  /** It may have parameters of its own; the owner tag is added to them. */
  path: string;
  ownerTag: string;
  signal: AbortSignal;
  /** Adds the caller's listeners to a connection, once for each connection. */
  listen: (source: EventSource) => void;
  /** Resolves to `false` when the read was refused; a read that failed otherwise may reject. */
  readAgain: () => Promise<boolean>;
}>): void {
  const url = withOwner(requireApiPath(path), ownerTag);
  let refusals = 0;
  const onceActive = whenPageActive(signal);
  let timer: ReturnType<typeof setTimeout> | undefined;
  let source = connect();

  function connect(): EventSource {
    const next = new EventSource(url);
    // The caller's own handling of a loss comes first, so the read below joins the one it starts.
    listen(next);
    next.addEventListener('open', accepted, { signal });
    next.addEventListener('error', failed, { signal });
    return next;
  }

  function accepted(): void {
    refusals = 0;
  }

  function failed(): void {
    if (source.readyState !== CLOSED) {
      return;
    }
    timer = setTimeout(() => {
      onceActive(read);
    }, nextWait(refusals));
    refusals += 1;
  }

  function read(): void {
    const open = () => {
      onceActive(() => {
        source = connect();
      });
    };
    readAgain().then((mayOpen) => {
      if (mayOpen) {
        open();
      }
    }, open);
  }

  signal.addEventListener(
    'abort',
    () => {
      clearTimeout(timer);
      source.close();
    },
    { once: true },
  );
}
