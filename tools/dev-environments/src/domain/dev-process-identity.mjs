import { readFileSync } from 'node:fs';

/**
 * Linux /proc/<pid>/stat field 22: start time in clock ticks since boot.
 * The command field is wrapped in parentheses and may contain spaces, so the
 * clock fields are taken only after the final ')'.
 *
 * @param {string} statText
 * @returns {string | null}
 */
export function processStartTicksFromStat(statText) {
  const close = statText.lastIndexOf(')');
  if (close < 0) return null;
  const fields = statText.slice(close + 2).trim().split(/\s+/);
  const start = fields[19];
  if (!start || !/^[0-9]+$/.test(start)) return null;
  return start;
}

/**
 * @param {number} pid
 * @param {{ readStat?: (pid: number) => string }} [deps]
 * @returns {string | null}
 */
export function readProcessStartTicks(pid, deps = {}) {
  if (!Number.isInteger(pid) || pid <= 0) return null;
  const readStat = deps.readStat ?? ((target) => readFileSync(`/proc/${target}/stat`, 'utf8'));
  try {
    return processStartTicksFromStat(readStat(pid));
  } catch {
    return null;
  }
}

/**
 * A remembered PID is owned only when it is still the same process start.
 * A missing recorded start time is not enough to signal the current PID.
 *
 * @param {{ pid?: number | null, processStartTicks?: string | null }} session
 * @param {{ readStartTicks?: (pid: number) => string | null, pidAlive?: (pid: number) => boolean }} deps
 * @returns {{ owned: boolean, reason: string }}
 */
export function assessOwnedProcess(session, deps) {
  const pid = Number(session?.pid);
  if (!Number.isInteger(pid) || pid <= 0) {
    return { owned: false, reason: 'missing_pid' };
  }
  const recorded = session.processStartTicks;
  if (typeof recorded !== 'string' || !/^[0-9]+$/.test(recorded)) {
    return { owned: false, reason: 'missing_start_time' };
  }
  if (!deps.pidAlive(pid)) {
    return { owned: false, reason: 'not_running' };
  }
  const current = deps.readStartTicks(pid);
  if (current !== recorded) {
    return { owned: false, reason: 'start_time_mismatch' };
  }
  return { owned: true, reason: 'pid_and_start_time' };
}

const CANONICAL_TICKS = /^(0|[1-9][0-9]*)$/;

/**
 * Production existence probe: kill(pid, 0). True on success, false only for
 * ESRCH, null for any other error (for example EPERM). EPERM means the PID
 * exists but is not ours to signal, so it is never reported as gone.
 *
 * @param {number} pid
 * @param {{ kill?: (pid: number, signal: number) => void }} [deps]
 * @returns {boolean | null}
 */
export function probeProcessExists(pid, deps = {}) {
  if (!Number.isInteger(pid) || pid <= 0) {
    throw new RangeError(`Invalid process id: ${String(pid)}`);
  }
  const kill = deps.kill ?? ((target, sig) => process.kill(target, sig));
  try {
    kill(pid, 0);
    return true;
  } catch (error) {
    return error && /** @type {{ code?: unknown }} */ (error).code === 'ESRCH'
      ? false
      : null;
  }
}

/**
 * Read-only observation of one remembered process incarnation. It never
 * signals. States: absent (no record), owned (same PID and start ticks), gone
 * (positively not running), reused (positively different start ticks) and
 * unknown (malformed pair, denied/unreadable probe or ticks).
 *
 * @param {{ pid?: unknown, processStartTicks?: unknown } | null | undefined} record
 * @param {{
 *   pidAlive?: (pid: number) => boolean | null,
 *   readStartTicks?: (pid: number) => string | null,
 * }} [deps]
 * @returns {{ state: 'absent' | 'owned' | 'gone' | 'reused' | 'unknown', reason: string, pid: number | null, processStartTicks: string | null }}
 */
export function observeProcessIncarnation(record, deps = {}) {
  const rawPid = record?.pid;
  const rawTicks = record?.processStartTicks;
  const none = (rawValue) => rawValue === null || rawValue === undefined;
  const result = (state, reason, pid = null, ticks = null) => ({
    state,
    reason,
    pid,
    processStartTicks: ticks,
  });
  if (none(rawPid) && none(rawTicks)) return result('absent', 'no_record');
  if (
    !Number.isInteger(rawPid) ||
    /** @type {number} */ (rawPid) <= 0 ||
    typeof rawTicks !== 'string' ||
    !CANONICAL_TICKS.test(rawTicks)
  ) {
    return result(
      'unknown',
      none(rawTicks) ? 'missing_start_time' : 'malformed_identity',
    );
  }
  const pid = /** @type {number} */ (rawPid);
  const alive = deps.pidAlive ?? ((target) => probeProcessExists(target));
  const probe = () => {
    try {
      const value = alive(pid);
      return value === true || value === false ? value : null;
    } catch {
      return null;
    }
  };
  const first = probe();
  if (first === false) return result('gone', 'not_running', pid, rawTicks);
  if (first === null) return result('unknown', 'probe_unavailable', pid, rawTicks);
  const read = deps.readStartTicks ?? ((target) => readProcessStartTicks(target));
  let current = null;
  try {
    current = read(pid);
  } catch {
    current = null;
  }
  if (typeof current === 'string' && CANONICAL_TICKS.test(current)) {
    return current === rawTicks
      ? result('owned', 'pid_and_start_time', pid, rawTicks)
      : result('reused', 'start_time_mismatch', pid, rawTicks);
  }
  // Ticks unavailable: only a confirmed second absence is "gone".
  return probe() === false
    ? result('gone', 'not_running', pid, rawTicks)
    : result('unknown', 'start_time_unreadable', pid, rawTicks);
}
