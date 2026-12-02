/**
 * D08 E1 bounded native receiver (D08-E1-03 T01).
 *
 * Realizes API-CONSTRUCTION.md section A4 (receive half). Receives only the
 * framed message bytes of an already admitted request, never a later parsed
 * body. Pure of Nest, auth and storage. It owns no timers except the bounded
 * unsafe-message cleanup; receive deadlines are driven by the lane through
 * `stop`. Nothing here is detached: every returned promise reflects actual
 * stream/socket events.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { Socket } from 'node:net';
import { decodeCompactNarrativeJson } from '@offscreen/campaign-contracts/narrative-wire';
import { parseNarrativeCommand } from '@offscreen/campaign-contracts/narrative-dto';
import type { CommandV1 } from '@offscreen/campaign-contracts/narrative-campaign';
import type { NarrativeRouteDescriptor } from '@offscreen/campaign-contracts/narrative-routes';
import type { Framing } from './route-policy.js';

export type ReceiveResult =
  | { readonly kind: 'complete'; readonly bytes: Buffer }
  | {
      readonly kind: 'refused';
      readonly code: 'web_malformed' | 'web_body_too_large' | 'web_unavailable';
    }
  | { readonly kind: 'lost' };

export type FailedReceive = Exclude<ReceiveResult, { kind: 'complete' }>;

export type LaneClock = {
  now: () => number;
  set: (delayMs: number, fn: () => void) => unknown;
  clear: (handle: unknown) => void;
};

/** Production monotonic adapter. Deterministic tests inject their own. */
export const productionLaneClock: LaneClock = {
  now: () => performance.now(),
  set: (delayMs, fn) => setTimeout(fn, delayMs),
  clear: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
};

const MAX_MESSAGE_BYTES = 1024;
const UNSAFE_CLEANUP_MS = 1000;

const MALFORMED: FailedReceive = Object.freeze({
  kind: 'refused',
  code: 'web_malformed',
});
const TOO_LARGE: FailedReceive = Object.freeze({
  kind: 'refused',
  code: 'web_body_too_large',
});
const UNAVAILABLE: FailedReceive = Object.freeze({
  kind: 'refused',
  code: 'web_unavailable',
});
const LOST: FailedReceive = Object.freeze({ kind: 'lost' });

export type FixtureReceive = {
  readonly result: Promise<ReceiveResult>;
  readonly stop: (result: FailedReceive) => void;
  readonly dispose: () => void;
};

export function beginFixtureReceive(
  req: IncomingMessage,
  framing: Framing,
): FixtureReceive {
  return beginBoundedReceive(req, framing, MAX_MESSAGE_BYTES, false);
}

/**
 * Narrative receiver (D07-E1-05). Called only after the lane has acquired its
 * permit with the captured classifier descriptor; `cap` is that descriptor's
 * trusted request cap, never a caller-selected value. The bytes returned are
 * the exact original framed bytes: no string chunk is ever re-encoded.
 */
export function beginNarrativeReceive(
  req: IncomingMessage,
  framing: Framing,
  cap: NarrativeRouteDescriptor['requestCap'],
): FixtureReceive {
  if (cap !== 0 && cap !== 2048 && cap !== 196608)
    return refusedReceive(req, MALFORMED);
  return beginBoundedReceive(req, framing, cap, true);
}

/** An already-settled refused receiver; the unread stream is paused, never consumed. */
function refusedReceive(
  req: IncomingMessage,
  failure: FailedReceive,
): FixtureReceive {
  req.pause();
  return {
    result: Promise.resolve(failure),
    stop: () => undefined,
    dispose: () => undefined,
  };
}

function beginBoundedReceive(
  req: IncomingMessage,
  framing: Framing,
  cap: number,
  rawOnly: boolean,
): FixtureReceive {
  // Early determinations that need no stream events and no allocation.
  if (framing.kind === 'length') {
    if (!Number.isSafeInteger(framing.bytes) || framing.bytes < 0)
      return refusedReceive(req, MALFORMED);
    if (framing.bytes > cap)
      return refusedReceive(req, cap === 0 ? MALFORMED : TOO_LARGE);
  } else if (cap === 0) {
    return refusedReceive(req, MALFORMED);
  }
  // One bounded allocation, never proportional to an untrusted declared length.
  let buffer: Buffer;
  try {
    buffer = cap === 0 ? Buffer.alloc(0) : Buffer.alloc(cap);
  } catch {
    return refusedReceive(req, UNAVAILABLE);
  }

  let settled = false;
  let resolveResult!: (result: ReceiveResult) => void;
  const result = new Promise<ReceiveResult>((resolve) => {
    resolveResult = resolve;
  });
  let count = 0;
  let installed = false;

  const settle = (value: ReceiveResult): void => {
    if (settled) return;
    settled = true;
    if (value.kind !== 'complete') {
      buffer = Buffer.alloc(0);
      // Never resume unbounded unread data after a failure.
      if (installed) req.removeListener('data', onData);
      req.pause();
    }
    resolveResult(value);
  };

  // Overflow is judged on the framed byte count before any copy.
  const onData = (chunk: Buffer | string): void => {
    if (settled) return;
    let piece: Buffer;
    if (Buffer.isBuffer(chunk)) {
      piece = chunk;
    } else if (rawOnly) {
      // A prior setEncoding would have transcoded the original bytes.
      settle(MALFORMED);
      return;
    } else {
      piece = Buffer.from(chunk);
    }
    if (piece.length > cap - count) {
      settle(TOO_LARGE);
      return;
    }
    if (framing.kind === 'length' && piece.length > framing.bytes - count) {
      settle(MALFORMED);
      return;
    }
    piece.copy(buffer, count);
    count += piece.length;
  };
  const onEnd = (): void => {
    if (settled) return;
    if (!req.complete) {
      settle(LOST);
      return;
    }
    if (framing.kind === 'length' && count !== framing.bytes) {
      settle(MALFORMED);
      return;
    }
    settle({
      kind: 'complete',
      bytes: count === 0 ? Buffer.alloc(0) : buffer.subarray(0, count),
    });
  };
  const onAborted = (): void => settle(LOST);
  const onError = (): void => settle(LOST);
  const onClose = (): void => {
    // Close after a valid complete end is ordinary; only incomplete is loss.
    if (!settled && !req.complete) settle(LOST);
  };

  const expectedZero = framing.kind === 'length' && framing.bytes === 0;

  // Listener registration is synchronous and completes before any flow starts.
  req.on('error', onError);
  req.on('aborted', onAborted);
  req.on('close', onClose);
  req.on('end', onEnd);
  installed = true;

  if (req.aborted || (req.destroyed && !req.complete)) {
    settle(LOST);
  } else if (req.readableEnded) {
    // Stream was already consumed before this receiver existed.
    if (expectedZero && req.complete) {
      settle({ kind: 'complete', bytes: Buffer.alloc(0) });
    } else if (req.complete) {
      settle(MALFORMED);
    } else {
      settle(LOST);
    }
  } else {
    req.on('data', onData);
    // The data listener starts flow; resume explicitly only if it did not.
    if (!req.isPaused() || req.readableFlowing === null) req.resume();
  }

  const stop = (value: FailedReceive): void => settle(value);
  const dispose = (): void => {
    req.removeListener('data', onData);
    req.removeListener('end', onEnd);
    req.removeListener('aborted', onAborted);
    req.removeListener('close', onClose);
    // A late stream error after cleanup must not become uncaught: keep a
    // swallowing listener in place of the receiver's own.
    req.removeListener('error', onError);
    req.on('error', swallow);
  };
  return { result, stop, dispose };
}

export type NarrativeRequestInput =
  | { readonly kind: 'read' }
  | { readonly kind: 'command'; readonly command: CommandV1 }
  | {
      readonly kind: 'refused';
      readonly code: 'web_malformed' | 'web_body_too_large';
    };

/**
 * Decodes the complete received bytes against the trusted captured descriptor
 * with the actual 01 framing guard and 04 command binding. No separate parser,
 * no authority; a GET never reaches the decoder with a nonempty payload.
 */
export function decodeNarrativeRequest(
  descriptor: NarrativeRouteDescriptor,
  bytes: Uint8Array,
): NarrativeRequestInput {
  if (descriptor.method === 'GET') {
    return descriptor.requestCap === 0 && bytes.byteLength === 0
      ? { kind: 'read' }
      : { kind: 'refused', code: 'web_malformed' };
  }
  const cap = descriptor.requestCap;
  if (descriptor.method !== 'PUT' || (cap !== 2048 && cap !== 196608))
    return { kind: 'refused', code: 'web_malformed' };
  const framed = decodeCompactNarrativeJson(bytes, cap);
  if (!framed.ok)
    return {
      kind: 'refused',
      code: framed.reason === 'size' ? 'web_body_too_large' : 'web_malformed',
    };
  const command = parseNarrativeCommand(descriptor.route, framed.value);
  return command === null
    ? { kind: 'refused', code: 'web_malformed' }
    : { kind: 'command', command };
}

function swallow(): void {
  // Intentionally empty: request-scoped, late errors carry no obligation.
}

function socketClosed(socket: Socket | null | undefined): boolean {
  return socket === null || socket === undefined || socket.closed === true;
}

/**
 * Closes an unsafe (unread or lost) message and resolves only on actual socket
 * teardown. The caller has already written (or deliberately skipped) the safe
 * refusal with Connection close; this function writes nothing. If the socket
 * does not close within 1000 ms it is destroyed, and resolution still waits for
 * the actual close event. Never called for a complete reusable request.
 */
export function closeUnsafeMessage(
  req: IncomingMessage,
  res: ServerResponse,
  clock: LaneClock,
): Promise<void> {
  const socket: Socket | null | undefined = req.socket ?? res.socket;
  if (socketClosed(socket)) return Promise.resolve();
  const live = socket as Socket;
  return new Promise<void>((resolve) => {
    // Assigned after the cleanup closure below captures it; cannot be const.
    // eslint-disable-next-line prefer-const
    let handle: unknown;
    let timerSet = false;
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      if (timerSet) clock.clear(handle);
      live.removeListener('close', finish);
      resolve();
    };
    // Close and error listeners precede any destroy so no event is missed.
    live.on('close', finish);
    live.on('error', swallow);
    req.on('error', swallow);
    res.on('error', swallow);
    // Unread data is never consumed.
    req.pause();
    const forceDestroy = (): void => {
      timerSet = false;
      try {
        if (!res.destroyed) res.destroy();
      } catch {
        // already torn down
      }
      try {
        if (!req.destroyed) req.destroy();
      } catch {
        // already torn down
      }
      try {
        if (!live.destroyed) live.destroy();
      } catch {
        // already torn down
      }
      // Resolution still waits for the actual close event.
      if (socketClosed(live)) finish();
    };
    if (socketClosed(live)) {
      finish();
      return;
    }
    if (live.destroyed) {
      // Teardown is already in flight; await its actual close.
      return;
    }
    handle = clock.set(UNSAFE_CLEANUP_MS, forceDestroy);
    timerSet = true;
  });
}
