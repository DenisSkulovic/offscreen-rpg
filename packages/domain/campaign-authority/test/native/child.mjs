// D04-E1-16.T03 controlled-child entry and parent-side spawn helper (test-harness only; NOT RUN natively).
// Nothing runs on import. One action at a time over the single inherited IPC channel; no eval, no dynamic handler.
import {
  FaultError, createSequenceGuard, installFaultController, installPoolInterception,
  validateChildFrame, validateParentFrame,
} from './faults.mjs';

const fail = (code, detail) => { throw new FaultError(code, detail); };

/**
 * Child side. `actions` is the closed map of selected driver/player/fixture actions supplied by the caller;
 * `ctx.registerPool(pool)` must be called for the single managed pool (max 1) before it connects.
 * `channel` = {send(frame), on(handler), off(handler)}; defaults to the inherited process channel when present.
 */
export async function runControlledAction({ registration, expectedTarget, actions, channel, interception = installPoolInterception, Pool, actionBoundMs = 120_000, timers = { set: setTimeout, clear: clearTimeout } }) {
  if (!channel || typeof channel.send !== 'function' || typeof channel.on !== 'function') fail('no-channel', 'inherited IPC channel required');
  if (actions === null || typeof actions !== 'object') fail('bad-actions');
  const guard = createSequenceGuard();
  const controller = installFaultController({ send: (f) => channel.send(f), registration, expectedTarget });
  let handle = null;
  let current = null;
  let timer = null;
  let cancel = null;
  const done = new Promise((resolve, reject) => {
    const onMessage = (frame) => {
      try {
        validateParentFrame(frame);
        guard.accept(frame);
        if (frame.type === 'arm') {
          if (current !== null) fail('overlapping-action', frame.actionId);
          if (!Object.hasOwn(actions, frame.spec.action) || typeof actions[frame.spec.action] !== 'function') fail('unknown-action', frame.spec.action);
          current = frame.actionId;
          controller.arm(frame.spec);
          handle = interception({ controller, ...(Pool ? { Pool } : {}) });
          const ctx = { controller, registerPool: (p) => handle.registerPool(p) };
          timer = timers.set(() => reject(new FaultError('action-bound', frame.actionId)), actionBoundMs);
          Promise.resolve()
            .then(() => actions[frame.spec.action](ctx))
            .then((summary) => { handle.restore(); handle = null; resolve({ actionId: frame.actionId, finished: controller.finish(frame.actionId), summary }); }, reject);
        } else {
          if (current !== frame.actionId) fail('crossed-frame', frame.actionId);
          controller.release(frame.barrierId);
        }
      } catch (e) { reject(e); }
    };
    channel.on(onMessage);
    cancel = () => channel.off?.(onMessage);
  });
  try { return await done; } finally {
    if (timer !== null) timers.clear(timer);
    cancel?.();
    controller.close();
    if (handle !== null) { try { handle.restore(); } catch { /* clients still open: leave unresolved, never force */ } }
  }
}

/** The real inherited channel; only valid inside a forked child. */
export function inheritedChannel(proc = process) {
  if (typeof proc.send !== 'function') fail('no-channel', 'not forked with an IPC channel');
  return { send: (f) => proc.send(f), on: (h) => proc.on('message', h), off: (h) => proc.off('message', h) };
}

/**
 * Parent side. Stores the ACTUAL ChildProcess handle, validates every child frame with the closed validators and a
 * monotonic per-action sequence, bounds the child, and resolves exit records only after the real 'exit' event.
 */
export function spawnControlledChild({ fork, modulePath, args = [], options = {}, boundMs = 180_000, onFrame, timers = { set: setTimeout, clear: clearTimeout } }) {
  if (typeof fork !== 'function') fail('bad-spawn', 'fork');
  const child = fork(modulePath, args, { ...options, stdio: options.stdio ?? ['ignore', 'inherit', 'inherit', 'ipc'] });
  const guard = createSequenceGuard();
  const outSeq = new Map();
  const frames = [];
  let violation = null;
  child.on('message', (frame) => {
    try { validateChildFrame(frame); guard.accept(frame); frames.push(frame); onFrame?.(frame); } catch (e) { violation = violation ?? e; try { child.kill('SIGKILL'); } catch { /* already gone */ } }
  });
  const exit = new Promise((resolve) => {
    let timer = timers.set(() => { violation = violation ?? new FaultError('child-bound', 'bound exceeded'); try { child.kill('SIGKILL'); } catch { /* gone */ } }, boundMs);
    child.once('exit', (code, signal) => { timer !== null && timers.clear(timer); timer = null; resolve({ code, signal, reaped: true, violation, frames: frames.slice() }); });
  });
  return {
    child,
    frames,
    /** Parent frames: arm/release with per-action monotonic sequence (seq is assigned here). */
    send(frame) {
      const seq = (outSeq.get(frame.actionId) ?? 0) + 1;
      outSeq.set(frame.actionId, seq);
      const full = validateParentFrame({ ...frame, seq });
      child.send(full);
      return full;
    },
    waitExit: () => exit,
    kill: (sig = 'SIGKILL') => child.kill(sig),
  };
}
