/* TEST-ONLY closed fixture origins and parent registry (D04-E1-07.T04; CONSTRUCTION 3 and 5, CUSTODY 4.1/4.4).
   Process-local, pure in-process state. Actors and Origins are frozen null-prototype object identities held only
   in module-private WeakMaps; nothing is serialized, keyed by id/PID/string or reconstructable. This file is the
   fixture's closed issuer: it mints the unexported nominal brands by cast here and nowhere else.
   The PARENT owns each ChildHandle and is the sole writer of child exit/reap proof. The real ChildProcess/IPC
   path is a NATIVE-GATE-ONLY obligation and is NOT RUN here: ChildHandle is an injected interface, and offline
   tests use pure state/tuple witnesses that never certify actual reaping. Never imported by core. */
import { randomUUID } from 'node:crypto';
import type { UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import type { Actor, AuthorityAction, Origin, OriginRole, OwnerId, RegisteredOrigin } from '../../dist/server/ports.js';
import type { Scope } from '../../dist/server/tuples.js';

export type { Actor, AuthorityAction, Origin, OriginRole, OwnerId, RegisteredOrigin, Scope };

/** CUSTODY 4.1 role/action eligibility (closed). An action by any other role is refused (null). */
const ROLE_ACTIONS: Readonly<Record<OriginRole, readonly AuthorityAction[]>> = {
  driver: ['admit', 'reserveStart', 'reserveEffect', 'complete', 'mark', 'preparePublication', 'publish', 'receiptRead'],
  'original-execution-child': ['bind', 'reserveEffect', 'dispatchEffect', 'complete', 'mark'],
  'recovery-child': ['preparePublication', 'recoveryPublish', 'recoveryAdmit', 'consumeRecovery'],
  'parent-observer': ['recordLateBind', 'settleEffect', 'closeUndispatched', 'mark', 'reserveRecovery', 'retireRecovery', 'receiptRead'],
  'receipt-observer': ['receiptRead'],
};
/** Roles whose registration binds a parent-owned child handle. */
const CHILD_ROLES: readonly OriginRole[] = ['original-execution-child', 'recovery-child'];
/** CUSTODY 4.4 purposes. */
export type RecoveryPurpose = 'opening-admit' | 'publication';

export type ChildExit = { readonly code: number | null; readonly signal: string | null };
/** Injected stand-in for the parent's actual ChildProcess handle (real one is native-gate-only). */
export interface ChildHandle {
  readonly pid: number;
  /** Parent-observed lifecycle; 'exited' only after the parent saw the exit event. */
  state(): 'running' | 'exited';
}

export type Held = { readonly state: 'held'; readonly reason: string };
export type Registered = { readonly state: 'registered'; readonly origin: Origin };

export type ChildParams = {
  readonly hostId: UUID;
  readonly role: 'original-execution-child' | 'recovery-child';
  readonly scope: Scope; // operationId is scope[2]
  readonly subject: string;
  readonly generation: number;
  readonly purpose: RecoveryPurpose | 'original-execution';
  readonly handle: ChildHandle;
  /** Required for recovery-child: the original child's origin; its actual exit/reap must already be recorded. */
  readonly original?: Origin;
};

/** Parent-issued exit receipt bound to the registry entry (not PID/time/absence). Frozen, never serialized as bearer. */
export type ExitReceipt = {
  readonly exitReceiptId: UUID; readonly hostId: UUID; readonly operationId: UUID; readonly role: OriginRole;
  readonly subject: string; readonly generation: number; readonly purpose: string; readonly exit: ChildExit;
};

type Registration = {
  readonly hostId: UUID; readonly scope: Scope; readonly role: OriginRole; readonly subject: string;
  readonly generation: number; readonly purpose: string; readonly handle: ChildHandle | null;
  exit: ChildExit | null; receipt: ExitReceipt | null;
};

const NO_SCOPE: Scope = ['', '' as UUID, '' as UUID, '' as UUID];
const newIdentity = <T>(): T => Object.freeze(Object.create(null)) as T; // JSON round trip yields a foreign {}

export function createOriginRegistry(ownerIds: readonly string[]) {
  const owners = new Set(ownerIds); // closed manifest owners
  const actors = new WeakMap<object, OwnerId>();
  const origins = new WeakMap<object, Registration>();
  const handles = new WeakMap<ChildHandle, Registration>();
  const witnessed = new WeakSet<object>(); // test-witness only exits; never reap-certifying

  const put = (reg: Registration): Origin => {
    const o = newIdentity<Origin>();
    origins.set(o, reg);
    return o;
  };
  const plain = (hostId: UUID, role: OriginRole, scope: Scope = NO_SCOPE): Registration =>
    ({ hostId, scope, role, subject: '', generation: 0, purpose: '', handle: null, exit: null, receipt: null });

  const lookup = (origin: unknown): Registration | null =>
    typeof origin === 'object' && origin !== null ? (origins.get(origin) ?? null) : null;

  /** Receipt only when the parent actually recorded exit for the registered handle. */
  const issueReceipt = (reg: Registration): ExitReceipt | null => {
    if (reg.receipt) return reg.receipt;
    if (!reg.handle || !reg.exit || reg.handle.state() !== 'exited') return null;
    reg.receipt = Object.freeze({
      exitReceiptId: randomUUID() as UUID, hostId: reg.hostId, operationId: reg.scope[2], role: reg.role,
      subject: reg.subject, generation: reg.generation, purpose: reg.purpose, exit: reg.exit,
    });
    return reg.receipt;
  };

  const registry = {
    issueActor(ownerId: string): Actor | null {
      if (!owners.has(ownerId)) return null;
      const a = newIdentity<Actor>();
      actors.set(a, ownerId as OwnerId);
      return a;
    },
    authenticateActor(actor: unknown): OwnerId | null {
      return typeof actor === 'object' && actor !== null ? (actors.get(actor) ?? null) : null;
    },
    registerDriver: (hostId: UUID): Origin => put(plain(hostId, 'driver')),
    registerParentObserver: (hostId: UUID, scope: Scope): Origin => put(plain(hostId, 'parent-observer', scope)),
    registerReceiptObserver: (hostId: UUID, scope: Scope): Origin => put(plain(hostId, 'receipt-observer', scope)),

    /** Failure to establish custody (dead/duplicate/foreign handle, recovery without reaped original) leaves 'held'. */
    registerChild(p: ChildParams): Registered | Held {
      if (!CHILD_ROLES.includes(p.role)) return { state: 'held', reason: 'not-a-child-role' };
      if (!Number.isInteger(p.handle.pid) || p.handle.pid <= 0) return { state: 'held', reason: 'bad-handle' };
      if (p.handle.state() !== 'running') return { state: 'held', reason: 'handle-not-live' };
      if (handles.has(p.handle)) return { state: 'held', reason: 'handle-already-registered' };
      if (p.role === 'recovery-child') {
        const orig = lookup(p.original);
        if (!orig || orig.role !== 'original-execution-child' || orig.hostId !== p.hostId || orig.scope[2] !== p.scope[2])
          return { state: 'held', reason: 'original-custody-unestablished' };
        if (!issueReceipt(orig)) return { state: 'held', reason: 'original-child-not-reaped' };
      }
      const reg: Registration = { ...plain(p.hostId, p.role, p.scope), subject: p.subject, generation: p.generation, purpose: p.purpose, handle: p.handle };
      handles.set(p.handle, reg);
      return { state: 'registered', origin: put(reg) };
    },

    /** Parent-only: record the actual exit event of a registered handle (handle must already report 'exited'). */
    recordChildExit(handle: ChildHandle, exit: ChildExit): boolean {
      const reg = handles.get(handle);
      if (!reg || reg.exit || handle.state() !== 'exited') return false;
      reg.exit = Object.freeze({ ...exit });
      return true;
    },
    reapedReceipt(origin: unknown): ExitReceipt | null {
      const reg = lookup(origin);
      return reg ? issueReceipt(reg) : null;
    },

    authenticateOrigin(origin: unknown, operationId: UUID, action: AuthorityAction): RegisteredOrigin | null {
      const reg = lookup(origin);
      if (!reg || !ROLE_ACTIONS[reg.role].includes(action)) return null;
      if (reg.role !== 'driver' && reg.scope[2] !== operationId) return null;
      if (reg.role === 'recovery-child' && reg.handle?.state() !== 'running') return null;
      return Object.freeze({ hostId: reg.hostId, scope: reg.scope, role: reg.role });
    },
  };

  /** TEST WITNESS (offline, pure state only). Explicitly NEVER certifies actual reaping: no ChildProcess exists. */
  const testWitness = {
    /** Pure tuple/state witness of a recorded exit; carries certifiesReaping:false and cannot issue a receipt. */
    exitWitness(origin: unknown): { readonly certifiesReaping: false; readonly exit: ChildExit } | null {
      const reg = lookup(origin);
      if (!reg || !reg.exit) return null;
      witnessed.add(reg);
      return Object.freeze({ certifiesReaping: false as const, exit: reg.exit });
    },
    /** Private pure-state view of a registration (no identity, no bearer). */
    registrationTuple(origin: unknown): readonly [OriginRole, UUID, string, number, string] | null {
      const r = lookup(origin);
      return r ? [r.role, r.hostId, r.subject, r.generation, r.purpose] : null;
    },
  };

  return Object.freeze({ ...registry, testWitness });
}
export type OriginRegistry = ReturnType<typeof createOriginRegistry>;
