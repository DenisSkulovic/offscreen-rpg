import type { OwnerCapture } from './web-owner';
import { WEB_V1_OWNER_HEADER, endD08Owner } from './web-transport';
import {
  consumeNarrativeResponse,
  validateNarrativeRequest,
  type NarrativeCleanup,
  type NarrativeExchangeOutcome,
  type PreparedNarrativeRequest,
  type ValidatedNarrativeRequest,
} from './narrative-exchange';

/**
 * Capture-bound same-origin browser flight for the narrative routes
 * (D07-E1-07 T02). One actual fetch per invocation, one absolute 5 s budget,
 * no retry, fallback or generic transport. `result` is the logical outcome and
 * may settle early; `settled` resolves only after the actual fetch and body
 * cleanup have finished. The caller (H01) keeps its exact flight token and
 * retry exclusion until `settled`; this module owns neither storage nor tokens.
 */

export const NARRATIVE_BROWSER_TIMEOUT_MS = 5000;

export type NarrativeBrowserOutcome =
  NarrativeExchangeOutcome | { readonly kind: 'not-started' };

export type NarrativeBrowserFlight = Readonly<{
  /** True once the actual fetch was invoked, even if it threw synchronously. */
  started: boolean;
  result: Promise<NarrativeBrowserOutcome>;
  settled: Promise<NarrativeCleanup>;
}>;

const PLAYER_TAG = /^v1\.player\.[0-9a-f]{64}$(?![\s\S])/;
const NOT_STARTED: NarrativeBrowserOutcome = Object.freeze({
  kind: 'not-started',
});
const CANCELLED: NarrativeBrowserOutcome = Object.freeze({ kind: 'cancelled' });
const UNAVAILABLE: NarrativeExchangeOutcome = Object.freeze({
  kind: 'unavailable',
});

function notStartedFlight(): NarrativeBrowserFlight {
  return Object.freeze({
    started: false,
    result: Promise.resolve(NOT_STARTED),
    settled: Promise.resolve<NarrativeCleanup>('settled'),
  });
}

function staleAbort(): DOMException {
  return new DOMException('Aborted', 'AbortError');
}

export function beginNarrativeBrowser(
  capture: OwnerCapture,
  prepared: PreparedNarrativeRequest,
  signal?: AbortSignal,
): NarrativeBrowserFlight {
  const startedAt = performance.now();
  let request: ValidatedNarrativeRequest | null;
  let tag: string;
  try {
    tag = capture.ref.tag;
    if (capture.ref.purpose !== 'player' || !PLAYER_TAG.test(tag))
      return notStartedFlight();
    if (!capture.fence.isCurrent(capture)) return notStartedFlight();
    if (signal?.aborted === true) return notStartedFlight();
    request = validateNarrativeRequest(prepared);
    if (request === null) return notStartedFlight();
    if (performance.now() - startedAt >= NARRATIVE_BROWSER_TIMEOUT_MS)
      return notStartedFlight();
  } catch {
    return notStartedFlight();
  }
  const validated: ValidatedNarrativeRequest = request;
  const fence = capture.fence;

  const headers = new Headers({ [WEB_V1_OWNER_HEADER]: tag });
  if (validated.body !== null) headers.set('Content-Type', 'application/json');

  // ---- logical result: resolved exactly once, never rejects ---------------
  let resolveResult!: (value: NarrativeBrowserOutcome) => void;
  const result = new Promise<NarrativeBrowserOutcome>((resolve) => {
    resolveResult = resolve;
  });
  let logicalDone = false;
  let started = false;
  let callerAborted = false;
  let timedOut = false;
  const controller = new AbortController();

  const publish = (outcome: NarrativeBrowserOutcome): boolean => {
    if (logicalDone) return false;
    logicalDone = true;
    resolveResult(outcome);
    return true;
  };
  const current = (): boolean => fence.isCurrent(capture);
  const expired = (): boolean =>
    performance.now() - startedAt >= NARRATIVE_BROWSER_TIMEOUT_MS;

  /** Owner effects always follow the latched result, never replace it. */
  const suspendIfCurrent = (): void => {
    try {
      if (current()) fence.suspend();
    } catch {
      // Coordinator or subscriber failure carries no obligation here.
    }
  };
  const endIfCurrent = (reason: 'denied' | 'changed'): void => {
    try {
      if (current()) endD08Owner(capture, reason);
    } catch {
      // Same: no raw error escapes.
    }
  };

  const cancelFlight = (): void => {
    publish(CANCELLED);
    controller.abort();
  };
  const expire = (): void => {
    if (timedOut) return;
    timedOut = true;
    if (publish(UNAVAILABLE)) suspendIfCurrent();
    controller.abort();
  };

  // ---- hooks and absolute-budget timer ------------------------------------
  let timer: ReturnType<typeof setTimeout> | undefined;
  const arm = (): void => {
    const remaining =
      NARRATIVE_BROWSER_TIMEOUT_MS - (performance.now() - startedAt);
    timer = setTimeout(
      () => {
        timer = undefined;
        if (expired()) expire();
        else arm();
      },
      Math.max(0, remaining),
    );
  };
  const onCaller = (): void => {
    callerAborted = true;
    cancelFlight();
  };
  let offSuspend: (() => void) | undefined;
  let removed = false;
  const removeHooks = (): void => {
    if (removed) return;
    removed = true;
    if (timer !== undefined) clearTimeout(timer);
    timer = undefined;
    signal?.removeEventListener('abort', onCaller);
    try {
      offSuspend?.();
    } catch {
      // Already removed.
    }
  };
  try {
    signal?.addEventListener('abort', onCaller, { once: true });
    offSuspend = fence.onSuspend(cancelFlight);
    arm();
  } catch {
    removeHooks();
    return notStartedFlight();
  }
  // onSuspend runs the hook at once when the fence is not active.
  if (logicalDone) {
    removeHooks();
    return notStartedFlight();
  }

  /** Late or stale work must stop at once; throws a static abort. */
  const checkpoint = (): void => {
    if (callerAborted || signal?.aborted === true) throw staleAbort();
    if (!current()) throw staleAbort();
    if (expired()) {
      expire();
      throw staleAbort();
    }
  };

  const apply = (outcome: NarrativeExchangeOutcome): void => {
    if (!publish(outcome)) return;
    switch (outcome.kind) {
      case 'denied':
        endIfCurrent('denied');
        break;
      case 'changed':
        endIfCurrent('changed');
        break;
      case 'unavailable':
      case 'protocol':
        suspendIfCurrent();
        break;
      default:
        break;
    }
  };

  // ---- worker: its promise is the actual settlement -----------------------
  const run = async (): Promise<NarrativeCleanup> => {
    let cleanup: NarrativeCleanup = 'settled';
    try {
      if (callerAborted || !current() || expired()) {
        publish(NOT_STARTED);
        return cleanup;
      }
      let response: Response | undefined;
      let rejected = false;
      try {
        started = true;
        response = await fetch(validated.descriptor.target, {
          method: validated.descriptor.method,
          headers,
          ...(validated.body !== null ? { body: validated.body } : {}),
          credentials: 'same-origin',
          cache: 'no-store',
          redirect: 'error',
          signal: controller.signal,
        });
      } catch {
        rejected = true;
      }
      if (rejected || response === undefined) {
        if (!logicalDone) {
          if (callerAborted) publish(CANCELLED);
          else if (!current()) publish(CANCELLED);
          else apply(UNAVAILABLE);
        }
        return cleanup;
      }
      // A response after the logical result is cancelled without being read.
      if (logicalDone) controller.abort();
      const consumed = await consumeNarrativeResponse(
        response,
        validated,
        tag,
        controller.signal,
        checkpoint,
      );
      cleanup = consumed.cleanup;
      if (logicalDone) return cleanup;
      if (callerAborted || signal?.aborted === true) publish(CANCELLED);
      else if (expired() || timedOut) expire();
      else if (!current()) publish(CANCELLED);
      else if (consumed.cleanup === 'cleanup-failed')
        apply({ kind: 'protocol' });
      else apply(consumed.outcome);
      return cleanup;
    } catch {
      if (!logicalDone) publish(started ? UNAVAILABLE : NOT_STARTED);
      return cleanup;
    } finally {
      // Hooks live until the actual settlement; a leftover result never rejects.
      removeHooks();
      if (!logicalDone) publish(started ? UNAVAILABLE : NOT_STARTED);
    }
  };

  const settled = run();
  return Object.freeze({ started, result, settled });
}
