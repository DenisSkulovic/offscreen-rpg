// D06 E1 physical HTTP/2 stream counter (16 T01; CONSTRUCTION 7.1). Test-only, isolated to the qualification
// process: it subscribes to Node 24.19.0 `node:diagnostics_channel` client-stream channels before any client
// connection and never patches production code. Counts unique ACTUALLY STARTED ClientHttp2Stream objects, never a
// logical SDK call. Created-without-start is distinct; bodySent is local send evidence, not remote acceptance.
// Keeps only safe counters (path text, stream ids); never headers, payloads or secrets. Nothing runs on import.
import process from 'node:process';
import { setTimeout as nodeSetTimeout } from 'node:timers';
import { subscribe, unsubscribe } from 'node:diagnostics_channel';

export const REQUIRED_NODE = 'v24.19.0';
export const START_PATH =
  '/temporal.api.workflowservice.v1.WorkflowService/StartWorkflowExecution';
export const DESCRIBE_NAMESPACE_PATH =
  '/temporal.api.workflowservice.v1.WorkflowService/DescribeNamespace';
export const TEMPORAL_PORT = 7233;
const MAX_STREAMS = 4096;
const MAX_PATHS = 64;
const CHANNELS = Object.freeze({
  start: 'http2.client.stream.start',
  created: 'http2.client.stream.created',
  bodySent: 'http2.client.stream.bodySent',
  close: 'http2.client.stream.close',
});
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1']);

export function createTransportCounter({
  nodeVersion = process.version,
  port = TEMPORAL_PORT,
} = {}) {
  if (nodeVersion !== REQUIRED_NODE)
    throw new Error(
      'transport counter: Node pin mismatch (refuse, no fallback)',
    );
  if (typeof subscribe !== 'function' || typeof unsubscribe !== 'function')
    throw new Error('transport counter: diagnostics_channel unavailable');

  let failure = null;
  let active = false;
  const fail = (reason) => {
    failure ??= reason;
  };
  const guard =
    (fn) =>
    (...args) => {
      try {
        fn(...args);
      } catch {
        fail('observer-failure');
      }
    };

  const identity = new WeakMap(); // stream -> { path, started, closed, bodySent }
  const created = new WeakSet();
  const startedPaths = new Map(); // path -> count (scenario window)
  let startedStreams = 0;
  let startedStarts = 0; // StartWorkflowExecution only
  let closedStarts = 0;
  let createdWithoutStart = 0;
  let bodySentStarts = 0;
  let unmatchedClose = 0;
  let open = 0;
  let totalSeen = 0;

  const peerOk = (stream) => {
    const socket = stream?.session?.socket;
    return (
      socket !== undefined &&
      socket !== null &&
      socket.remotePort === port &&
      LOOPBACK.has(socket.remoteAddress)
    );
  };

  const onCreated = guard(({ stream }) => {
    if (created.has(stream)) return fail('duplicate-created');
    created.add(stream);
  });
  const onStart = guard(({ stream, headers }) => {
    if (identity.has(stream)) return fail('duplicate-start');
    if (!Number.isInteger(stream?.id) || stream.id <= 0)
      return fail('stream-id-unassigned');
    if (!peerOk(stream)) return fail('unknown-peer');
    if (++totalSeen > MAX_STREAMS) return fail('overflow');
    const path = typeof headers?.[':path'] === 'string' ? headers[':path'] : '';
    if (headers?.[':method'] !== 'POST') fail('non-post-stream');
    if (!startedPaths.has(path) && startedPaths.size >= MAX_PATHS)
      return fail('overflow');
    startedPaths.set(path, (startedPaths.get(path) ?? 0) + 1);
    identity.set(stream, { path, bodySent: false, closed: false });
    startedStreams += 1;
    open += 1;
    if (path === START_PATH) startedStarts += 1;
  });
  const onBodySent = guard(({ stream }) => {
    const rec = identity.get(stream);
    if (rec === undefined) return fail('bodysent-without-start');
    if (rec.bodySent) return fail('duplicate-bodysent');
    rec.bodySent = true;
    if (rec.path === START_PATH) bodySentStarts += 1;
  });
  const onClose = guard(({ stream }) => {
    const rec = identity.get(stream);
    if (rec === undefined) {
      if (created.has(stream)) createdWithoutStart += 1;
      else unmatchedClose += 1;
      return;
    }
    if (rec.closed) return fail('duplicate-close');
    rec.closed = true;
    open -= 1;
    if (rec.path === START_PATH) closedStarts += 1;
  });
  const handlers = [
    [CHANNELS.created, onCreated],
    [CHANNELS.start, onStart],
    [CHANNELS.bodySent, onBodySent],
    [CHANNELS.close, onClose],
  ];

  const snapshot = () =>
    Object.freeze({
      started: startedStarts,
      closed: closedStarts,
      bodySent: bodySentStarts,
      createdWithoutStart,
      otherStarted: startedStreams - startedStarts,
      open,
      unmatchedClose,
      failure,
    });

  /** Subscribe; must be called before any client connection in this process. */
  function begin() {
    if (active) throw new Error('transport counter: already active');
    for (const [name, fn] of handlers) subscribe(name, fn);
    active = true;
  }
  /** Unsubscribe after quiescence (no open stream); returns the final snapshot. */
  function end() {
    if (!active) throw new Error('transport counter: not active');
    for (const [name, fn] of handlers) unsubscribe(name, fn);
    active = false;
    const s = snapshot();
    if (s.failure !== null || s.open !== 0)
      throw new Error(
        `transport counter: not quiescent (${s.failure ?? 'open'})`,
      );
    return s;
  }
  /** Reset scenario-window counts only when every observed stream actually closed. */
  function reset() {
    if (failure !== null || open !== 0)
      throw new Error('transport counter: cannot reset while unsettled');
    startedPaths.clear();
    startedStreams = startedStarts = closedStarts = 0;
    createdWithoutStart = bodySentStarts = unmatchedClose = totalSeen = 0;
  }
  /** Real elapsed time, bounded: wait until every observed stream actually closed, then reset the window. */
  async function settledReset({ timeoutMs = 10_000, pollMs = 50 } = {}) {
    const end = Date.now() + timeoutMs;
    while (open !== 0) {
      if (failure !== null || Date.now() >= end)
        throw new Error('transport counter: observed calls did not settle');
      await new Promise((resolve) => nodeSetTimeout(resolve, pollMs));
    }
    reset();
  }
  /**
   * Known control RPC (DescribeNamespace): run `fn` (which performs it), require exactly the matching
   * started+closed stream on the loopback peer, then reset the window. Proves the observer is live.
   */
  async function calibrate(fn, requireDescribe = true) {
    if (!active) throw new Error('transport counter: not active');
    reset();
    await fn();
    if (
      failure !== null ||
      (requireDescribe
        ? (startedPaths.get(DESCRIBE_NAMESPACE_PATH) ?? 0) < 1
        : startedStreams < 1) ||
      open !== 0
    )
      throw new Error('transport counter: control RPC not observed');
    reset();
  }
  /** Expect exactly `n` physical StartWorkflowExecution streams started and closed; no observer failure. */
  function expectStarts(n, label) {
    const s = snapshot();
    if (s.failure !== null || s.started !== n || s.closed !== n || s.open !== 0)
      throw new Error(
        `transport counter: ${label}: expected ${n} start streams, observed ${s.started}/${s.closed}${s.failure === null ? '' : ` (${s.failure})`}`,
      );
    return s;
  }

  return Object.freeze({
    begin,
    end,
    reset,
    settledReset,
    calibrate,
    expectStarts,
    snapshot,
  });
}
