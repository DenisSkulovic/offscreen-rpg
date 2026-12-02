import type { Database, Transaction } from '@offscreen/db';
import type { Sha256, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { decodeExact, encodeExact } from './codec.js';
import type { Encoded, Exact } from './codec.js';
import { CampaignAuthorityFailure, fail } from './errors.js';
import { OrderedLockPlan, lockCampaign, lockOperation } from './locks.js';
import type { OperationLock } from './locks.js';
import type { ActionContext, ComponentPorts, Deadline, MountDisposition, OriginRole, PreparedOpening, RegisteredOrigin } from './ports.js';
import { effectEligible, preparePublicationLocked } from './result.js';
import type { PrepareStore, SavedPublication } from './result.js';
import { assertBeforeDeadline, sqlNowMs, withWrite } from './transactions.js';
import type { WriteSession } from './transactions.js';
import { rightsC } from './transitions.js';
import { parsePermit, parsePrepared, parseResult, parseRetirement } from './tuples.js';
import type { F, Permit, Prepared, Purpose, Retirement, Scope } from './tuples.js';
import { recoveryFinalAdmit } from './opening-driver.js';
import type { DriveResult, OpeningDriverDeps } from './opening-driver.js';

// Recovery authorization and one-use local capability (D04-E1-13.T02; CUSTODY 4.1 recovery rows and 4.4, CONSTRUCTION 4.1).
// PRIVATE: nothing here is exported from the server barrel and there is no public mode or flag. Persistence, the
// primary facts and the child/exit registry are INJECTED (the test fixture implements RecoveryStore); core never imports
// fixture code. The capability is a module-private WeakMap entry issued only after a NEW confirmed reserve COMMIT.
// Actual SQL is source-reviewed only (no database in this task).

const KIB = 1024;
const TTL_MS = 30_000;
type Tx = Transaction;

/* ------------------------------------------------------------------------------------- injected seams */

export type RecoverySlot = { readonly permit: Encoded<Permit>; readonly status: 'reserved' | 'consumed' | 'retired'; readonly retirement: Encoded<Retirement> | null };
export type RecoverySlots = { readonly s1: RecoverySlot | null; readonly s2: RecoverySlot | null };
export type RecoveryStoreResult<T> = { readonly status: 'stored' | 'replayed'; readonly record: T } | { readonly status: 'conflict' };

/** Parent-registry exit record (private registry; mirrors the fixture ExitReceipt). */
export type RecoveryExit = {
  readonly exitReceiptId: UUID;
  readonly hostId: UUID;
  readonly operationId: UUID;
  readonly role: 'recovery-child';
  readonly purpose: Purpose;
  readonly generation: 1 | 2;
  readonly subject: string; // subjectKey(subjectF)
};

/** Unassociated-opening primary facts read under the held locks (never caller assertions). */
export type OpeningRecoveryFacts = {
  readonly version: number;
  readonly phase: string;
  readonly obstruction: string | null;
  readonly campaignId: UUID | null;
  readonly setupSha: Sha256;
  /** Exact original owner epoch/setup agreement under the held permission lock. */
  readonly epochCurrent: boolean;
  /** The exact retained original preparation, or null. Never created here. */
  readonly prepared: PreparedOpening | null;
  readonly preparedF: F | null;
};

export interface RecoveryStore extends Pick<PrepareStore, 'lockPermission' | 'lockMounts' | 'lockAndLoad' | 'loadPrepared'> {
  lockOpening(tx: Tx, scope: Scope): Promise<OpeningRecoveryFacts>;
  loadSlots(tx: Tx, purpose: Purpose, scope: Scope): Promise<RecoverySlots>;
  allocatePermitId(tx: Tx): UUID;
  storePermitReserve(
    tx: Tx, purpose: Purpose, scope: Scope,
    p: { readonly permit: Exact; readonly bind: { readonly setupOrCaptureSha: Sha256; readonly stageId: UUID | null; readonly subjectF: F; readonly hostId: UUID; readonly expectedOperationVersion: number; readonly expiresEpochMs: number } },
  ): Promise<RecoveryStoreResult<Encoded<Permit>>>;
  storePermitConsume(
    tx: Tx, purpose: Purpose, scope: Scope,
    p: { readonly permitF: F; readonly hostId: UUID; readonly subjectF: F; readonly generation: 1 | 2 },
  ): Promise<RecoveryStoreResult<Encoded<Permit>>>;
  storePermitRetire(
    tx: Tx, purpose: Purpose, scope: Scope,
    p: { readonly retirement: Exact; readonly exit: RecoveryExit; readonly primary: { readonly resolved: true; readonly committed: false } },
  ): Promise<RecoveryStoreResult<Encoded<Retirement>>>;
}

/** Closed private origin registry (parent owns it). Core can only ask yes/no about exact records. */
export interface RecoveryRegistry {
  /** True iff the registry holds exactly this launch binding for this host (purpose,S,subject,permitId,generation,hostId), unique. */
  verifyLaunchBinding(b: { readonly hostId: UUID; readonly purpose: Purpose; readonly scope: Scope; readonly subject: string; readonly permitId: UUID; readonly generation: 1 | 2 }): boolean;
  /** True iff this exact exit record is the registry's own actual observed (joined/reaped) exit for that child. */
  isReapedExit(exit: RecoveryExit): boolean;
}

export type RecoveryDeps = {
  readonly db: Pick<Database, 'transaction'>;
  readonly ports: Pick<ComponentPorts, 'authenticateOrigin' | 'assertContext' | 'preparePublication'>;
  readonly store: RecoveryStore;
  readonly registry: RecoveryRegistry;
  readonly withWrite?: <T>(db: Pick<Database, 'transaction'>, name: string, deadline: Deadline, fn: (s: WriteSession) => Promise<T>) => Promise<T>;
  readonly locks?: {
    readonly campaign: (plan: OrderedLockPlan, tx: Tx, campaignId: string) => Promise<{ readonly id: string; readonly ownerId: string } | null>;
    readonly operation: (plan: OrderedLockPlan, tx: Tx, operationId: string) => Promise<OperationLock>;
  };
  readonly clock?: {
    readonly nowMs: (tx: Tx) => Promise<number>;
    readonly assertBefore: (tx: Tx, retainedExpiryMs: number, monotonicEndMs: number) => Promise<void>;
  };
};

/* --------------------------------------------------------------------------------------------- results */

export type RecoveryRefusal =
  | 'unauthenticated' | 'origin-role' | 'origin-mismatch' | 'shape' | 'scope' | 'capability' | 'busy' | 'purpose' | 'expired' | 'rights'
  | 'mounts' | 'phase' | 'not-obstructed' | 'no-subject' | 'pending-effect' | 'slot' | 'version' | 'child-unregistered' | 'exit-unverified'
  | 'primary-committed' | 'consumed' | 'observation-required' | 'no-preparation' | 'prepared-mismatch';
export type Refused = { readonly status: 'refused'; readonly reason: RecoveryRefusal };
export type RolledBack = { readonly status: 'rolled-back'; readonly failure: CampaignAuthorityFailure['code'] | 'database' };
export type CommitUnknown = { readonly status: 'commit-unknown' };
export type Conflict = { readonly status: 'conflict' };

/** Opaque, frozen, null-prototype, no ids, not serializable meaningfully. */
export type RecoveryCapability = { readonly __recoveryCapability: never };

export type ReserveRecoveryResult =
  | { readonly status: 'reserved'; readonly capability: RecoveryCapability; readonly permit: Encoded<Permit> }
  | { readonly status: 'replay' } // exact replay: evidence only, NEVER a capability
  | Conflict | Refused | RolledBack | CommitUnknown;
export type PrepareRecoveryResult =
  | { readonly status: 'prepared'; readonly prepared: Encoded<Prepared> } // permit stays reserved/unconsumed
  | Refused | RolledBack | CommitUnknown;
export type ObserveRecoveryResult =
  | { readonly status: 'present'; readonly prepared: Encoded<Prepared> }
  | { readonly status: 'absent' }
  | { readonly status: 'held' }
  | Refused;
export type RetireRecoveryResult =
  | { readonly status: 'retired'; readonly retirement: Encoded<Retirement> }
  | { readonly status: 'replay'; readonly retirement: Encoded<Retirement> }
  | Conflict | Refused | RolledBack | CommitUnknown;

const refused = (reason: RecoveryRefusal): Refused => ({ status: 'refused', reason });
const isRefused = (v: unknown): v is Refused => typeof v === 'object' && v !== null && (v as { status?: unknown }).status === 'refused';
const sameScope = (a: Scope, b: Scope): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const sameF = (a: F, b: F): boolean => a[0] === b[0] && a[1] === b[1];
const sameExact = (a: Exact, b: Exact): boolean => a.canonical === b.canonical && a.sha256 === b.sha256;
const keyOf = (f: F): string => `${f[0]}:${f[1]}`; // identical to the fixture subjectKey

function classifyThrown(error: unknown): CommitUnknown | RolledBack {
  if (typeof error === 'object' && error !== null && (error as { category?: unknown }).category === 'commit-unknown') return { status: 'commit-unknown' };
  if (error instanceof CampaignAuthorityFailure) return { status: 'rolled-back', failure: error.code };
  return { status: 'rolled-back', failure: 'database' };
}
const clockOf = (deps: RecoveryDeps) => deps.clock ?? { nowMs: sqlNowMs, assertBefore: assertBeforeDeadline };
const write = (deps: Pick<RecoveryDeps, 'withWrite'>) => deps.withWrite ?? withWrite;
const monoLive = (d: Deadline): boolean => performance.now() < d.monotonicEndMs && Date.now() < d.wallEndEpochMs;

/* -------------------------------------------------------------------------------------- the capability */

type CapState = 'idle' | 'preparing' | 'observe-required' | 'observing';
type CapEntry = {
  readonly origin: unknown;
  readonly registered: RegisteredOrigin;
  readonly scope: Scope;
  readonly binding: ActionContext['binding'];
  readonly purpose: Purpose;
  readonly permit: Encoded<Permit>;
  readonly deadline: Deadline; // registered original absolute bound (monotonic + wall)
  readonly openingPrepared: PreparedOpening | null; // opening-admit: exact original retained prep captured under the reserve locks
  state: CapState;
  attempted: Encoded<Prepared> | null;
};
// Module-private; keys are frozen opaque handles. Never exported, serialized, or derived from a DB field.
const CAPABILITIES = new WeakMap<object, CapEntry>();

function issueCapability(entry: CapEntry): RecoveryCapability {
  const handle = Object.freeze(Object.create(null)) as object;
  CAPABILITIES.set(handle, entry);
  return handle as RecoveryCapability;
}
const permitF = (p: Encoded<Permit>): F => [p.value[6], p.sha256];
const expiryOf = (e: CapEntry): number => e.permit.value[10];
const clipped = (e: CapEntry, d: Deadline): Deadline => ({
  monotonicEndMs: Math.min(e.deadline.monotonicEndMs, d.monotonicEndMs),
  wallEndEpochMs: Math.min(e.deadline.wallEndEpochMs, d.wallEndEpochMs, expiryOf(e)),
});

/** Re-authenticate the registered recovery child that owns the entry; role/host/scope must be unchanged. */
function reauth(deps: RecoveryDeps, e: CapEntry, action: 'preparePublication' | 'recoveryAdmit'): Refused | null {
  const r = deps.ports.authenticateOrigin(e.origin, e.scope[2], action);
  if (r === null) return refused('unauthenticated');
  if (r.role !== 'recovery-child') return refused('origin-role');
  if (r.hostId !== e.registered.hostId || !sameScope(r.scope, e.scope)) return refused('origin-mismatch');
  return null;
}

/* ----------------------------------------------------------------------------------------- shared locks */

type Locked =
  | { readonly purpose: 'publication'; readonly saved: SavedPublication; readonly writeAllowed: boolean; readonly mounts: MountDisposition }
  | { readonly purpose: 'opening-admit'; readonly opening: OpeningRecoveryFacts; readonly writeAllowed: boolean; readonly mounts: MountDisposition };

/** FIXTURE section 3: owner permission -> campaign (publication only) -> operation -> mounts -> custody. */
async function lockInOrder(deps: RecoveryDeps, tx: Tx, scope: Scope, purpose: Purpose): Promise<Refused | Locked> {
  const plan = new OrderedLockPlan('associated');
  const permission = await plan.acquire('permission', () => deps.store.lockPermission(tx, scope));
  if (purpose === 'publication') {
    const campaign = await (deps.locks?.campaign ?? lockCampaign)(plan, tx, scope[1]);
    if (campaign === null || campaign.ownerId !== scope[0]) return refused('scope');
  }
  const op = await (deps.locks?.operation ?? lockOperation)(plan, tx, scope[2]);
  if (op.status !== 'locked' || op.operation === null || op.operation.ownerId !== scope[0]) return refused('scope');
  if (purpose === 'publication' && op.operation.campaignId !== scope[1]) return refused('scope');
  if (purpose === 'opening-admit' && op.operation.campaignId !== null) return refused('primary-committed');
  const mounts = await plan.acquire('mounts', () => deps.store.lockMounts(tx, scope));
  if (purpose === 'publication') {
    const facts = await plan.acquire('custody', () => deps.store.lockAndLoad(tx, scope));
    if (!sameScope(facts.custody.scope, scope)) return refused('scope');
    const prepared = await deps.store.loadPrepared(tx, scope);
    return { purpose, saved: { facts, prepared }, writeAllowed: permission.writeAllowed, mounts };
  }
  const opening = await plan.acquire('custody', () => deps.store.lockOpening(tx, scope));
  return { purpose, opening, writeAllowed: permission.writeAllowed, mounts };
}

type View = { readonly version: number; readonly setupOrCaptureSha: Sha256; readonly stageId: UUID | null; readonly subjectF: F };

/** Current original C, exact obstruction or fence, saved subject, no pending effect, rights. Never ordinary U. */
function viewOf(l: Locked): Refused | View {
  if (l.purpose === 'publication') {
    const f = l.saved.facts;
    const s = f.custody;
    if (f.result === null || f.body === null || f.seal === null) return refused('no-subject');
    if (s.phase !== 'result-ready' || s.stageOpen || !s.resultSaved) return refused('phase');
    if (s.obstruction === null && s.fenceEventF === null) return refused('not-obstructed'); // ordinary path still eligible
    if (!l.writeAllowed || !rightsC(s.rights)) return refused('rights');
    if (l.mounts !== 'matching') return refused('mounts');
    if (!effectEligible(f)) return refused('pending-effect');
    if (s.stageId === null) return refused('no-subject');
    return { version: s.version, setupOrCaptureSha: s.setupOrCaptureSha, stageId: s.stageId, subjectF: [f.result.id, f.result.sha256] };
  }
  const o = l.opening;
  if (o.phase !== 'opening-preparing' || o.campaignId !== null) return refused('phase');
  if (o.obstruction === null) return refused('not-obstructed');
  if (!l.writeAllowed || !o.epochCurrent) return refused('rights');
  if (l.mounts !== 'matching') return refused('mounts');
  if (o.prepared === null || o.preparedF === null) return refused('no-subject'); // never a new opening prep
  return { version: o.version, setupOrCaptureSha: o.setupSha, stageId: null, subjectF: o.preparedF };
}

/** Live exact reserved latest permit equal to the capability's bytes AND digest (never time-only). */
function livePermit(slots: RecoverySlots, e: CapEntry): boolean {
  const latest = slots.s2 ?? slots.s1;
  return latest !== null && latest.status === 'reserved' && sameExact(latest.permit, e.permit) && latest.permit.value[7] === e.permit.value[7];
}

/** Entry vs the freshly locked view: exact subject/setup/stage/version. */
function entryMatches(e: CapEntry, v: View): boolean {
  const t = e.permit.value;
  return t[9] === v.version && t[3] === v.setupOrCaptureSha && t[4] === v.stageId && sameF(t[5], v.subjectF);
}

/* ------------------------------------------------------------------------------------------ reserve */

/**
 * Reserve a recovery permit for the registered recovery child. One managed tx, locks first, expiry from the ACTUAL SQL
 * clock after the locks = min(now+30000, registered host wall deadline), positive monotonic remainder, final fence
 * after the write. The capability is issued ONLY after a NEW confirmed COMMIT: replay, conflict, refusal, rollback and
 * unknown acknowledgement yield none, and nothing observed later can reconstruct one.
 */
export async function reserveRecovery(
  deps: RecoveryDeps,
  origin: unknown,
  subject: { readonly scope: Scope; readonly binding: ActionContext['binding'] },
  purpose: Purpose,
  deadline: Deadline,
): Promise<ReserveRecoveryResult> {
  const { scope } = subject;
  const registered = deps.ports.authenticateOrigin(origin, scope[2], 'reserveRecovery');
  if (registered === null) return refused('unauthenticated');
  if (registered.role !== ('recovery-child' satisfies OriginRole)) return refused('origin-role');
  if (!sameScope(registered.scope, scope)) return refused('origin-mismatch');
  if (!monoLive(deadline)) return refused('expired');
  const clock = clockOf(deps);
  type Inner = Refused | Conflict | { readonly status: 'new' | 'replay'; readonly permit: Encoded<Permit>; readonly entry: CapEntry };
  let outcome: Inner;
  try {
    outcome = await write(deps)(deps.db, 'campaign-authority.reserveRecovery', deadline, async (session): Promise<Inner> => {
      session.mint(subject.binding, 'reserveRecovery', scope, null);
      const locked = await lockInOrder(deps, session.tx, scope, purpose);
      if (isRefused(locked)) return locked;
      const view = viewOf(locked);
      if (isRefused(view)) return view;
      const slots = await deps.store.loadSlots(session.tx, purpose, scope);
      // No other reserved/consumed slot; generation 2 only after generation 1 retired with its retirement retained.
      let generation: 1 | 2;
      if (slots.s1 === null && slots.s2 === null) generation = 1;
      else if (slots.s1 !== null && slots.s1.status === 'retired' && slots.s1.retirement !== null && slots.s2 === null) generation = 2;
      else return refused('slot');
      const nowMs = await clock.nowMs(session.tx); // actual SQL clock_timestamp AFTER the locks
      const expires = Math.min(nowMs + TTL_MS, deadline.wallEndEpochMs);
      if (!Number.isSafeInteger(expires) || expires <= nowMs || performance.now() >= deadline.monotonicEndMs) return refused('expired');
      const permitId = deps.store.allocatePermitId(session.tx);
      if (!deps.registry.verifyLaunchBinding({ hostId: registered.hostId, purpose, scope, subject: keyOf(view.subjectF), permitId, generation })) return refused('child-unregistered');
      const permit = encodeExact(
        ['narrative.fixture-recovery.v1', purpose, scope, view.setupOrCaptureSha, view.stageId, view.subjectF, permitId, generation, registered.hostId, view.version, expires] satisfies Permit,
        parsePermit, 4 * KIB,
      );
      const stored = await deps.store.storePermitReserve(session.tx, purpose, scope, {
        permit,
        bind: { setupOrCaptureSha: view.setupOrCaptureSha, stageId: view.stageId, subjectF: view.subjectF, hostId: registered.hostId, expectedOperationVersion: view.version, expiresEpochMs: expires },
      });
      if (stored.status === 'conflict') return { status: 'conflict' };
      // Final authorization fence after the write, immediately before the managed callback returns.
      await clock.assertBefore(session.tx, expires, deadline.monotonicEndMs);
      const entry: CapEntry = {
        origin, registered, scope, binding: subject.binding, purpose, permit: stored.record, deadline,
        openingPrepared: locked.purpose === 'opening-admit' ? locked.opening.prepared : null, state: 'idle', attempted: null,
      };
      return { status: stored.status === 'stored' ? 'new' : 'replay', permit: stored.record, entry };
    });
  } catch (error) {
    return classifyThrown(error); // unknown COMMIT: the child gets no capability; primary observation never reconstructs one
  }
  if (outcome.status === 'conflict' || outcome.status === 'refused') return outcome;
  if (outcome.status === 'replay') return { status: 'replay' };
  // Confirmed new COMMIT: only now is the process-local capability issued.
  return { status: 'reserved', capability: issueCapability(outcome.entry), permit: outcome.permit };
}

/* ------------------------------------------------------------------------------- publication preparation */

/**
 * Recovery preparation: claim idle->preparing SYNCHRONOUSLY before any await (concurrent prep/final/observation is
 * refused). Own managed tx; exact live reserved permit, subject, version, purpose, host, current original C and actual
 * SQL + monotonic fence BEFORE and AFTER the existing locked helper. Leaves the permit reserved and unconsumed.
 * Unknown COMMIT => 'observe-required': no repeat, no final, until observeRecoveryPreparation resolves it.
 */
export async function prepareRecoveryPublication(deps: RecoveryDeps, capability: unknown, deadline: Deadline): Promise<PrepareRecoveryResult> {
  const entry = typeof capability === 'object' && capability !== null ? CAPABILITIES.get(capability) : undefined;
  if (entry === undefined) return refused('capability');
  if (entry.state === 'observe-required') return refused('observation-required');
  if (entry.state !== 'idle') return refused('busy');
  if (entry.purpose !== 'publication') return refused('purpose');
  entry.state = 'preparing'; // synchronous claim, before authentication, clock or transaction acquisition
  entry.attempted = null;
  try {
    const bad = reauth(deps, entry, 'preparePublication');
    if (bad !== null) return bad;
    const d = clipped(entry, deadline);
    if (!monoLive(d) || Date.now() >= expiryOf(entry)) return refused('expired'); // before any tx
    const clock = clockOf(deps);
    const t = entry.permit.value;
    try {
      return await write(deps)(deps.db, 'campaign-authority.prepareRecoveryPublication', d, async (session): Promise<PrepareRecoveryResult> => {
        const ctx = session.mint(entry.binding, 'preparePublication', entry.scope, null);
        const locked = await lockInOrder(deps, session.tx, entry.scope, 'publication');
        if (isRefused(locked) || locked.purpose !== 'publication') return isRefused(locked) ? locked : refused('purpose');
        const view = viewOf(locked);
        if (isRefused(view)) return view;
        if (!entryMatches(entry, view) || entry.registered.hostId !== t[8]) return refused('version');
        if (!livePermit(await deps.store.loadSlots(session.tx, 'publication', entry.scope), entry)) return refused('slot');
        if ((await clock.nowMs(session.tx)) >= t[10] || performance.now() >= d.monotonicEndMs) return refused('expired'); // before
        const f = locked.saved.facts;
        if (f.result === null) return refused('no-subject');
        const exact = decodeExact(f.result, parseResult, 4 * KIB);
        const prepared = await preparePublicationLocked(deps.ports, session.tx, ctx, exact, locked.saved);
        entry.attempted = prepared; // retained locally before the callback returns, for unknown-COMMIT observation
        await clock.assertBefore(session.tx, t[10], d.monotonicEndMs); // after every wait/write; aborts the whole tx
        return { status: 'prepared', prepared };
      });
    } catch (error) {
      const out = classifyThrown(error);
      if (out.status === 'commit-unknown') {
        entry.state = 'observe-required';
        return out;
      }
      entry.attempted = null; // confirmed rollback: nothing installed; no auto retry
      return out;
    }
  } finally {
    if (entry.state === 'preparing') entry.state = 'idle';
  }
}

/**
 * Observe the exact original Prepared slot under the original locks (own managed tx, no fresh authority, never
 * allocates). Present must equal the locally retained attempted bytes+digest; anything else stays held. Only the
 * original live child holding the handle can return it to idle; a parent/restart can obtain nothing from this.
 */
export async function observeRecoveryPreparation(deps: RecoveryDeps, capability: unknown, deadline: Deadline): Promise<ObserveRecoveryResult> {
  const entry = typeof capability === 'object' && capability !== null ? CAPABILITIES.get(capability) : undefined;
  if (entry === undefined) return refused('capability');
  if (entry.state !== 'observe-required') return refused('busy');
  entry.state = 'observing'; // synchronous claim
  let result: ObserveRecoveryResult = { status: 'held' };
  try {
    const bad = reauth(deps, entry, 'preparePublication');
    if (bad !== null) return (result = bad);
    const d = clipped(entry, deadline);
    if (!monoLive(d)) return (result = refused('expired'));
    const seen = await write(deps)(deps.db, 'campaign-authority.observeRecoveryPreparation', d, async (session): Promise<ObserveRecoveryResult> => {
      session.mint(entry.binding, 'receiptRead', entry.scope, null);
      const locked = await lockInOrder(deps, session.tx, entry.scope, 'publication');
      if (isRefused(locked) || locked.purpose !== 'publication') return { status: 'held' };
      const have = locked.saved.prepared;
      if (have === null) return locked.saved.facts.result === null ? { status: 'held' } : { status: 'absent' };
      const exact = decodeExact(have, parsePrepared, 8 * KIB);
      if (entry.attempted === null || !sameExact(entry.attempted, exact)) return { status: 'held' };
      return { status: 'present', prepared: exact };
    }).catch((): ObserveRecoveryResult => ({ status: 'held' }));
    result = seen;
    return seen;
  } finally {
    entry.state = result.status === 'present' || result.status === 'absent' ? 'idle' : 'observe-required';
  }
}

/* ------------------------------------------------------------------------- final (burn / consume / fence) */

/** What a successfully burned capability yields: the exact snapshot only; the handle can never be used again. */
export type RecoveryClaim = {
  readonly purpose: Purpose;
  readonly scope: Scope;
  readonly binding: ActionContext['binding'];
  readonly permit: Encoded<Permit>;
  readonly deadline: Deadline;
  readonly registered: RegisteredOrigin;
  readonly openingPrepared: PreparedOpening | null;
  readonly origin: unknown;
};

/**
 * SYNCHRONOUS one-use burn. Deletes the entry before returning, i.e. before any await, authentication, clock or tx
 * acquisition, even if the final later fails. Refused (without burning) while a prep/observation is in flight or
 * unresolved: concurrent prep/final is denied.
 */
export function burnRecoveryCapability(capability: unknown, purpose: Purpose): Refused | RecoveryClaim {
  if (typeof capability !== 'object' || capability === null) return refused('capability');
  const e = CAPABILITIES.get(capability);
  if (e === undefined) return refused('capability');
  if (e.state !== 'idle') return refused(e.state === 'observe-required' ? 'observation-required' : 'busy');
  CAPABILITIES.delete(capability);
  if (e.purpose !== purpose) return refused('purpose');
  return Object.freeze({
    purpose: e.purpose, scope: e.scope, binding: e.binding, permit: e.permit, deadline: e.deadline, registered: e.registered,
    openingPrepared: e.openingPrepared, origin: e.origin,
  });
}

/** Final managed deadline: original bound clipped by the permit expiry. */
export const recoveryFinalDeadline = (claim: RecoveryClaim, caller: Deadline): Deadline => ({
  monotonicEndMs: Math.min(claim.deadline.monotonicEndMs, caller.monotonicEndMs),
  wallEndEpochMs: Math.min(claim.deadline.wallEndEpochMs, caller.wallEndEpochMs, claim.permit.value[10]),
});

/**
 * In the caller's FINAL transaction (same tx as the admission/publication): exact live reserved latest permit
 * (bytes+digest), expected operation version, actual SQL clock and monotonic deadline, then exact atomic consume.
 * Throws a typed CampaignAuthorityFailure on any mismatch so the whole final transaction rolls back.
 */
export async function consumeRecoveryInTx(deps: Pick<RecoveryDeps, 'store' | 'clock'>, tx: Tx, claim: RecoveryClaim, operationVersion: number, subjectF: F): Promise<void> {
  const t = claim.permit.value;
  if (t[9] !== operationVersion || !sameF(t[5], subjectF)) return fail('refused-shape');
  const slots = await deps.store.loadSlots(tx, claim.purpose, claim.scope);
  const latest = slots.s2 ?? slots.s1;
  if (latest === null || latest.status !== 'reserved' || !sameExact(latest.permit, claim.permit)) return fail('refused-shape');
  const clock = deps.clock ?? { nowMs: sqlNowMs, assertBefore: assertBeforeDeadline };
  if ((await clock.nowMs(tx)) >= t[10] || performance.now() >= claim.deadline.monotonicEndMs) return fail('refused-shape');
  const done = await deps.store.storePermitConsume(tx, claim.purpose, claim.scope, { permitF: permitF(claim.permit), hostId: t[8], subjectF: t[5], generation: t[7] });
  if (done.status !== 'stored') return fail('refused-shape');
}

/** Final authorization fence: call after all writes, immediately before the managed callback returns. */
export const assertRecoveryFence = (deps: Pick<RecoveryDeps, 'clock'>, tx: Tx, claim: RecoveryClaim): Promise<void> =>
  (deps.clock ?? { assertBefore: assertBeforeDeadline }).assertBefore(tx, claim.permit.value[10], claim.deadline.monotonicEndMs);

/* ------------------------------------------------------------------------------------- opening recovery */

export type OpeningRecoveryDeps = OpeningDriverDeps & Pick<RecoveryDeps, 'store' | 'registry' | 'clock'>;

/**
 * Final opening recovery admission: burn first (synchronously), then verify ONLY the retained original preparation
 * (never a new prep) through the existing driver's final admit; the hook consumes the permit in the same tx and the
 * fence runs after all writes. A commit-unknown ack surfaces as the driver's 'unknown' with a fresh observation.
 */
export async function admitOpeningRecovery(deps: OpeningRecoveryDeps, capability: unknown, deadline: Deadline): Promise<DriveResult | Refused> {
  const claim = burnRecoveryCapability(capability, 'opening-admit'); // synchronous, before everything else
  if (isRefused(claim)) return claim;
  if (claim.openingPrepared === null) return refused('no-subject');
  const r = deps.ports.authenticateOrigin(claim.origin, claim.scope[2], 'recoveryAdmit');
  if (r === null) return refused('unauthenticated');
  if (r.role !== 'recovery-child') return refused('origin-role');
  if (r.hostId !== claim.registered.hostId || !sameScope(r.scope, claim.scope)) return refused('origin-mismatch');
  const d = recoveryFinalDeadline(claim, deadline);
  if (!monoLive(d) || Date.now() >= claim.permit.value[10]) return refused('expired'); // before any tx
  const prepared = claim.openingPrepared;
  const hook = async (tx: Tx, _ctx: unknown, operation: { readonly version: number }) => {
    await consumeRecoveryInTx(deps, tx, claim, operation.version, claim.permit.value[5]);
    return { status: 'ok', value: true } as const;
  };
  const ref = { ownerId: claim.scope[0] as Parameters<typeof recoveryFinalAdmit>[1]['ownerId'], operationId: claim.scope[2] };
  return recoveryFinalAdmit(deps, ref, prepared, d, hook, (tx) => assertRecoveryFence(deps, tx, claim));
}

/* ------------------------------------------------------------------------------------------------ retire */

/**
 * Closed parent-observer retirement. Requires the registry's OWN exact reaped exit record, then under the original
 * locks resolves the primary outcome (committed/consumed => refuse, never retire or replace) and writes the exact
 * retirement. Generation 2 can be reserved only after this commits. Reaped child is not rollback evidence by itself.
 */
export async function retireRecovery(
  deps: RecoveryDeps,
  parentObserver: unknown,
  subject: { readonly exit: RecoveryExit; readonly binding: ActionContext['binding'] },
  deadline: Deadline,
): Promise<RetireRecoveryResult> {
  const { exit } = subject;
  const registered = deps.ports.authenticateOrigin(parentObserver, exit.operationId, 'retireRecovery');
  if (registered === null) return refused('unauthenticated');
  if (registered.role !== 'parent-observer') return refused('origin-role');
  if (registered.scope[2] !== exit.operationId) return refused('origin-mismatch');
  if (exit.role !== 'recovery-child' || !deps.registry.isReapedExit(exit)) return refused('exit-unverified'); // no flag/list/absence
  const scope = registered.scope;
  if (!monoLive(deadline)) return refused('expired');
  try {
    return await write(deps)(deps.db, 'campaign-authority.retireRecovery', deadline, async (session): Promise<RetireRecoveryResult> => {
      session.mint(subject.binding, 'retireRecovery', scope, null);
      const locked = await lockInOrder(deps, session.tx, scope, exit.purpose);
      if (isRefused(locked)) return locked;
      // Primary outcome under the original locks: a committed publication/admission is never retired.
      const committed = locked.purpose === 'publication'
        ? locked.saved.facts.custody.phase === 'published' || locked.saved.facts.custody.phase === 'rejected'
        : locked.opening.campaignId !== null || locked.opening.phase !== 'opening-preparing';
      const slots = await deps.store.loadSlots(session.tx, exit.purpose, scope);
      const slot = exit.generation === 1 ? slots.s1 : slots.s2;
      if (slot === null) return refused('slot');
      if (slot.status === 'consumed') return refused('consumed');
      const t = slot.permit.value;
      if (t[8] !== exit.hostId || keyOf(t[5]) !== exit.subject || t[1] !== exit.purpose || t[7] !== exit.generation) return refused('exit-unverified');
      if (slot.status !== 'retired' && committed) return refused('primary-committed');
      const retirement = encodeExact(
        ['narrative.fixture-retirement.v1', t[1], scope, t[3], t[4], t[5], [t[6], slot.permit.sha256], t[7], t[8], exit.exitReceiptId, 'reaped'] satisfies Retirement,
        parseRetirement, 4 * KIB,
      );
      const stored = await deps.store.storePermitRetire(session.tx, exit.purpose, scope, { retirement, exit, primary: { resolved: true, committed: false } });
      if (stored.status === 'conflict') return { status: 'conflict' };
      await clockOf(deps).assertBefore(session.tx, deadline.wallEndEpochMs, deadline.monotonicEndMs);
      return stored.status === 'stored' ? { status: 'retired', retirement: stored.record } : { status: 'replay', retirement: stored.record };
    });
  } catch (error) {
    return classifyThrown(error);
  }
}
