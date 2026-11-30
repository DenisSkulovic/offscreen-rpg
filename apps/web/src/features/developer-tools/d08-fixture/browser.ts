import {
  WebOwnerInactive,
  type OwnerCapture,
} from '../../../shared/api/web-owner';
import {
  WEB_V1_OWNER_HEADER,
  endD08Owner,
} from '../../../shared/api/web-transport';
import {
  d08Path,
  decodeD08Response,
  encodeCompute,
  type D08Outcome,
  type D08ReadRoute,
} from './protocol';

/**
 * Capture-bound browser transport for the D08 fixture (WEB-CONSTRUCTION W3).
 * Fixed literal same-origin paths, owner header from the capture only, no retry or fallback.
 * Owner end goes through the existing coordinator via `endD08Owner`.
 */
export type D08Command =
  | { readonly route: D08ReadRoute }
  | {
      readonly route: 'compute';
      readonly left: number;
      readonly right: number;
    };

export const D08_BROWSER_TIMEOUT_MS = 5000;

function abortError(): DOMException {
  return new DOMException('Aborted', 'AbortError');
}

export async function runD08Browser(
  capture: OwnerCapture,
  command: D08Command,
  signal?: AbortSignal,
): Promise<D08Outcome> {
  // Everything up to the first await is synchronous validation.
  const fence = capture.fence;
  const route = command.route;
  const path = d08Path(route);
  const body =
    command.route === 'compute'
      ? encodeCompute(command.left, command.right)
      : undefined;
  if (capture.ref.purpose !== 'player') throw new WebOwnerInactive();
  fence.assertCurrent(capture);
  if (signal?.aborted) throw abortError();

  const headers = new Headers({ [WEB_V1_OWNER_HEADER]: capture.ref.tag });
  if (body !== undefined) headers.set('Content-Type', 'application/json');

  const controller = new AbortController();
  const startedAt = performance.now();
  let timedOut = false;
  let callerAborted = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, D08_BROWSER_TIMEOUT_MS);
  const onCaller = () => {
    callerAborted = true;
    controller.abort();
  };
  signal?.addEventListener('abort', onCaller, { once: true });
  const offSuspend = fence.onSuspend(() => controller.abort());
  const expired = () => performance.now() - startedAt >= D08_BROWSER_TIMEOUT_MS;

  const unavailable = (): D08Outcome => {
    fence.assertCurrent(capture);
    fence.suspend();
    return { kind: 'unavailable' };
  };

  try {
    let response: Response;
    try {
      response = await fetch(path, {
        method: body === undefined ? 'GET' : 'POST',
        headers,
        ...(body !== undefined ? { body } : {}),
        credentials: 'same-origin',
        cache: 'no-store',
        redirect: 'error',
        signal: controller.signal,
      });
    } catch {
      if (callerAborted) throw abortError();
      fence.assertCurrent(capture);
      return unavailable();
    }
    const check = () => fence.assertCurrent(capture);
    check();

    let outcome: D08Outcome;
    try {
      outcome = await decodeD08Response(
        response,
        route,
        capture.ref.tag,
        controller.signal,
        check,
      );
    } catch (error) {
      if (callerAborted) throw abortError();
      if (timedOut || expired()) return unavailable();
      throw error;
    }
    if (callerAborted) throw abortError();
    if (timedOut || expired()) return unavailable();
    check();

    switch (outcome.kind) {
      case 'denied':
        endD08Owner(capture, 'denied');
        return outcome;
      case 'changed':
        endD08Owner(capture, 'changed');
        return outcome;
      case 'unavailable':
      case 'protocol':
        fence.suspend();
        return outcome;
      default:
        return outcome;
    }
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', onCaller);
    offSuspend();
  }
}
