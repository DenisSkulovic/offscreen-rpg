/**
 * Bounded native dispatch relay (CONSTRUCTION 3.2, RECOVERY 2 "Relay iteration").
 *
 * One in-flight iteration per process. claim -> initialize/snapshot -> handoff check ->
 * discover -> record -> (verify -> record) | (negative -> reserve -> consume submit -> record
 * -> optional verify) -> handoff -> conditional ACK, otherwise bounded defer. At most one
 * reservation and one submit per iteration. No ACK before a committed bound/parked handoff.
 * No database lock is held across any native RPC (every Dispatch call is its own transaction).
 * A start handle is never binding; only a committed, exactly verified running observation is.
 * A transport throw latches the process (poison) after the actual dependencies settle.
 */
import type {
  Dispatch,
  DispatchSnapshot,
  Observation,
  Observed,
} from '@offscreen/story-execution/server';
import type { ManagedNotice } from '@offscreen/outbox/managed-relay';
import { RPC_CAP_MS, type NativeTransport } from './transport.js';

export type RelayOutcome =
  'idle' | 'acknowledged' | 'deferred' | 'stale' | 'disabled';

const DEFAULT_DEFER_MS = 5_000;
const MIN_DEFER_MS = 1_000;
const MAX_DEFER_MS = 30_000; // managed outbox maximum

/** Process-wide latches: one iteration at a time; a poisoned transport never runs again. */
let inFlight = false;
const poisoned = new WeakSet<object>();

type Stamped = { snapshot: DispatchSnapshot; mono: number };

export async function runRelayOnce(
  dispatch: Dispatch,
  transport: NativeTransport,
): Promise<RelayOutcome> {
  if (poisoned.has(transport)) return 'disabled';
  // Overlap is not a second iteration: this call does no work and claims nothing.
  if (inFlight) return 'idle';
  inFlight = true;
  try {
    return await iterate(dispatch, transport);
  } catch (error) {
    if (poisoned.has(transport)) {
      // Never release the borrower until every actual transport promise has settled.
      await transport.drain().catch(() => undefined);
    }
    throw error;
  } finally {
    inFlight = false;
  }
}

async function iterate(
  dispatch: Dispatch,
  transport: NativeTransport,
): Promise<RelayOutcome> {
  const claimed = await dispatch.claim();
  if (claimed === null) return 'idle';
  const notice: ManagedNotice = claimed;
  const leaseUntilMs = notice.expiresAt.getTime();

  /** Conservative local monotonic origin taken before the call that issues the snapshot. */
  const stamp = async (
    issue: () => Promise<DispatchSnapshot>,
  ): Promise<Stamped> => {
    const mono = performance.now();
    return { snapshot: await issue(), mono };
  };
  /** RPC budget: min(RPC cap, lease remaining, bind horizon remaining), floored. */
  const budgetOf = (s: Stamped): number => {
    const elapsed = performance.now() - s.mono;
    return Math.floor(
      Math.min(
        RPC_CAP_MS,
        leaseUntilMs - s.snapshot.dbNowMs - elapsed,
        s.snapshot.bindUntilMs - s.snapshot.dbNowMs - elapsed,
      ),
    );
  };
  const delayOf = (s: Stamped): number => {
    const elapsed = performance.now() - s.mono;
    const next = s.snapshot.nextStartAtMs;
    const raw =
      next !== null ? next - s.snapshot.dbNowMs - elapsed : DEFAULT_DEFER_MS;
    return Math.min(MAX_DEFER_MS, Math.max(MIN_DEFER_MS, Math.ceil(raw)));
  };
  /** Transport call: a throw is a contract/programming failure and latches the process. */
  const native = async <T>(call: () => Promise<T>): Promise<T> => {
    try {
      return await call();
    } catch (error) {
      poisoned.add(transport);
      throw error;
    }
  };
  const defer = async (s: Stamped): Promise<RelayOutcome> =>
    (await dispatch.defer(notice, delayOf(s))) === 'deferred'
      ? 'deferred'
      : 'stale';
  const acknowledge = async (
    snapshot: DispatchSnapshot,
    s: Stamped,
  ): Promise<RelayOutcome> => {
    const ack = await dispatch.acknowledge(snapshot, notice);
    if (ack === 'acknowledged') return 'acknowledged';
    if (ack === 'stale') return 'stale';
    return defer(s); // not-handed-off: no ACK, bounded defer
  };

  const initial = await stamp(() => dispatch.initialize(notice));

  // Already bound or parked: never start; ACK only the committed handoff on the current lease.
  if ((await dispatch.handoff(initial.snapshot)) !== null) {
    return acknowledge(initial.snapshot, initial);
  }

  // Past the bind horizon the durable row decides (park) before any native work.
  if (budgetOf(initial) <= 0) {
    const parked = await dispatch.parkExpired(initial.snapshot);
    return settle(parked, initial, { verified: false, started: false });
  }

  type Flags = { verified: boolean; started: boolean };

  async function settle(
    observed: Observed,
    at: Stamped,
    flags: Flags,
  ): Promise<RelayOutcome> {
    switch (observed.kind) {
      case 'stale':
        return 'stale'; // lease expiry owns retry; no loop
      case 'handoff':
        return acknowledge(observed.snapshot, at);
      case 'wait':
        return defer(at);
      case 'verify': {
        // Only after a committed sticky positive; once per iteration.
        const next: Stamped = { snapshot: observed.snapshot, mono: at.mono };
        if (flags.verified) return defer(next);
        const budget = budgetOf(next);
        if (budget <= 0) return defer(next);
        const verification = await native(() =>
          transport.verify(observed.snapshot, budget),
        );
        return settle(await record(verification), next, {
          ...flags,
          verified: true,
        });
      }
      case 'negative': {
        // At most one reservation and one submit per iteration.
        if (flags.started) return defer(at);
        const reservation = await dispatch.reserveStart(
          observed.negative,
          notice,
        );
        if (reservation.kind === 'stale') return 'stale';
        if (reservation.kind === 'wait') {
          return defer({ snapshot: reservation.snapshot, mono: at.mono });
        }
        const permit = reservation.permit;
        const sent = await permit.consume((s, budgetMs) =>
          native(() => transport.submit(s, budgetMs)),
        );
        const after: Stamped = { snapshot: permit.snapshot, mono: at.mono };
        // Unsent or unknown start never counts as success; the reservation/backoff is retained.
        if (sent.kind === 'not-sent') return defer(after);
        return settle(await record(sent.observation), after, {
          ...flags,
          started: true,
        });
      }
    }
  }

  async function record(observation: Observation): Promise<Observed> {
    return dispatch.recordObservation(observation);
  }

  // A known candidate is verified directly; otherwise discover by stable Workflow ID only.
  const snap = initial.snapshot;
  if (snap.positiveSeen && snap.candidateRunId !== null) {
    return settle({ kind: 'verify', snapshot: snap }, initial, {
      verified: false,
      started: false,
    });
  }
  const budget = budgetOf(initial);
  if (budget <= 0) return defer(initial);
  const discovered = await native(() => transport.discover(snap, budget));
  return settle(await record(discovered), initial, {
    verified: false,
    started: false,
  });
}
