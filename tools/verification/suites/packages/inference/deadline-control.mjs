// IF-E1-22 T01: private, inert deadline-control ABI for the qualification runner and its resource adapters.
// No imports trigger a spawn, connect, timer or clock read. The runner owns phase tokens; this module only defines the control
// shape, a latching monotonic clock reader and pure checks over a control.
//
// Control = { signal, deadlineMs, now, cleanupDeadlineMs, owns }
//   signal             AbortSignal of the originating phase (aborted at the absolute deadline D)
//   deadlineMs         absolute D on the monotonic origin of `now` (ordinary new effects must stop at/after D)
//   now                () => finite nonnegative nondecreasing number; throws static `clock-invalid` once the clock is invalid
//   cleanupDeadlineMs  absolute settlement-grace end G (never permission to start ordinary work)
//   owns               () => boolean; false after phase transfer/fence or at/after G (reads the live phase capability)
// A null/omitted control, or a control with a null deadline and no owns, is allowed only for isolated unit fixtures (never liveDeps).

export const TIMING_CODES = Object.freeze({ timeout: 'group-timeout', clock: 'clock-invalid', aborted: 'aborted' });

/** Static, message-free timing error. `settled`/`cleanupAllowed` are independent (EXECUTION 1.1). */
export function timingError(code, props = {}) {
  return Object.assign(new Error(code), { code }, props);
}

/**
 * Latching validated monotonic clock. `sample()` returns a finite nonnegative nondecreasing number or null once invalid
 * (permanently latched: no later sample repairs it). `now()` throws static `clock-invalid` instead of returning null.
 */
export function createClockReader(raw) {
  let last = null;
  let invalid = false;
  const sample = () => {
    if (invalid) return null;
    let v;
    try { v = raw(); } catch { invalid = true; return null; }
    if (typeof v !== 'number' || !Number.isFinite(v) || v < 0 || (last !== null && v < last)) { invalid = true; return null; }
    last = v;
    return v;
  };
  const now = () => { const v = sample(); if (v === null) throw timingError(TIMING_CODES.clock); return v; };
  return Object.freeze({ sample, now, isInvalid: () => invalid });
}

function readNow(control) {
  if (typeof control.now !== 'function') throw timingError(TIMING_CODES.clock);
  let v;
  try { v = control.now(); } catch { throw timingError(TIMING_CODES.clock); }
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) throw timingError(TIMING_CODES.clock);
  return v;
}

/**
 * Checkpoint before every new effect. Throws static `clock-invalid` (invalid clock), `aborted` (signal), `group-timeout`
 * (lost phase ownership, malformed deadline, or now >= deadline). Returns the sampled now (or null for an isolated no-control fixture).
 */
export function checkDeadline(control) {
  if (control === null || control === undefined) return null;
  const hasDeadline = control.deadlineMs !== null && control.deadlineMs !== undefined;
  const now = hasDeadline || typeof control.now === 'function' ? readNow(control) : null;
  if (control.signal?.aborted) throw timingError(TIMING_CODES.aborted);
  if (typeof control.owns === 'function' && control.owns() !== true) throw timingError(TIMING_CODES.timeout);
  if (hasDeadline) {
    if (typeof control.deadlineMs !== 'number' || !Number.isFinite(control.deadlineMs)) throw timingError(TIMING_CODES.timeout);
    if (now >= control.deadlineMs) throw timingError(TIMING_CODES.timeout);
  }
  return now;
}

/** floor(deadline - now), strictly positive or throws `group-timeout` (never returns 0: a zero timeout must never mean unbounded). Null deadline => Infinity. */
export function remainingDeadlineMs(control) {
  const now = checkDeadline(control);
  if (control === null || control === undefined || control.deadlineMs === null || control.deadlineMs === undefined) return Infinity;
  const left = Math.floor(control.deadlineMs - now);
  if (!(left > 0)) throw timingError(TIMING_CODES.timeout);
  return left;
}

/**
 * Fresh, independent cleanup control inside an active (possibly failed/expired) phase: own AbortController,
 * deadline = min(now + ms, G), cleanupDeadlineMs = G, same clock and ownership as the parent. Throws when the parent has no
 * authority (invalid clock, fenced/obsolete, now >= G). Returns {control, abort(reason)}.
 */
export function deriveCleanupControl(parent, ms) {
  if (parent === null || typeof parent !== 'object') throw timingError(TIMING_CODES.timeout);
  const now = readNow(parent);
  const grace = parent.cleanupDeadlineMs;
  if (typeof grace !== 'number' || !Number.isFinite(grace) || typeof parent.owns !== 'function') throw timingError(TIMING_CODES.timeout);
  if (parent.owns() !== true || now >= grace) throw timingError(TIMING_CODES.timeout);
  if (typeof ms !== 'number' || !Number.isFinite(ms) || !(ms > 0)) throw timingError(TIMING_CODES.timeout);
  const ac = new AbortController();
  const control = Object.freeze({ signal: ac.signal, deadlineMs: Math.min(now + ms, grace), now: parent.now, cleanupDeadlineMs: grace, owns: parent.owns });
  return Object.freeze({ control, abort: (reason) => { try { ac.abort(reason); } catch { /* listener errors never escape */ } } });
}
