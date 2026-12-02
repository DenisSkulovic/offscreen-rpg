import type { Database, Transaction } from '@offscreen/db';
import type { UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { decodeExact } from './codec.js';
import type { Encoded, Exact } from './codec.js';
import { CampaignAuthorityFailure } from './errors.js';
import { OrderedLockPlan, lockCampaign, lockOperation } from './locks.js';
import type { OperationLock } from './locks.js';
import type { ActionContext, AuthorityAction, ComponentPorts, Deadline, MountDisposition, OriginRole, RegisteredOrigin } from './ports.js';
import { assertBeforeDeadline, sqlNowMs, withWrite } from './transactions.js';
import type { WriteSession } from './transactions.js';
import { rightsC } from './transitions.js';
import type { CustodyState } from './transitions.js';
import { parseDispatch, parseInvocation, parseSettlement } from './tuples.js';
import type { Dispatch, F, Invocation, Member, Scope, Settlement } from './tuples.js';

// Original-process effect capability and locked dispatch (D04-E1-11.T02; CUSTODY 4.1 reserveEffect/dispatchEffect/
// settleEffect/closeUndispatched, "Locked fixture dispatch" steps 1-4). Persistence is an INJECTED DispatchStore
// (the test fixture implements it); this module owns the capability, lock order, authorization and ordering only.
// The Dispatch write by the store IS the entire effect. Actual SQL is source-reviewed only (no database here).

const KIB = 1024;
type Tx = Transaction;

/* ------------------------------------------------------------------------------------- injected seams */

/** Everything read under the original locks (never caller assertions). */
export type EffectFacts = {
  readonly custody: CustodyState;
  readonly operationVersion: number;
  readonly invocation: Encoded<Invocation> | null;
  readonly dispatch: Encoded<Dispatch> | null;
  readonly settlement: Encoded<Settlement> | null;
  /** The selected plan member (or null) the locked inspection will use; chosen by the store from the retained plan. */
  readonly member: Member | null;
};

export type DispatchWrite = { readonly status: 'stored' | 'replayed'; readonly record: Encoded<Dispatch> } | { readonly status: 'conflict' };

export interface DispatchStore {
  /** Lock the owner permission row; report current write authority. */
  lockPermission(tx: Tx, scope: Scope): Promise<{ readonly writeAllowed: boolean }>;
  /** Lock sorted mounts; report the exact-grant disposition. */
  lockMounts(tx: Tx, scope: Scope): Promise<MountDisposition>;
  /** Lock custody/selected plan/member rows (FIXTURE section 3) and re-read primary state. */
  lockAndLoad(tx: Tx, scope: Scope): Promise<EffectFacts>;
  /** Allocate the single dispatchId under the locks (never on replay). */
  allocateDispatchId(tx: Tx): UUID;
  /** One SQL write: Dispatch + state reserved -> dispatched, affected rows exactly one. The whole effect. */
  writeDispatch(tx: Tx, p: { readonly scope: Scope; readonly dispatchId: UUID; readonly member: Member | null }): Promise<DispatchWrite>;
}

export type DispatchDeps = {
  readonly db: Pick<Database, 'transaction'>;
  readonly ports: Pick<ComponentPorts, 'authenticateOrigin' | 'recordInvocation' | 'recordSettlement' | 'recordUndispatched'>;
  readonly store: DispatchStore;
  /** Test seams; production defaults are the managed kernel. */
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

export type DispatchRefusal =
  | 'unauthenticated' | 'origin-role' | 'origin-mismatch' | 'shape' | 'scope' | 'capability' | 'expired' | 'rights' | 'mounts'
  | 'version' | 'phase' | 'obstructed' | 'fenced' | 'permit-outstanding' | 'stage-closed' | 'not-reserved' | 'invocation-mismatch'
  | 'no-invocation' | 'no-dispatch' | 'dispatch-exists' | 'settlement-exists' | 'fence-absent' | 'bad-settlement';
export type Refused = { readonly status: 'refused'; readonly reason: DispatchRefusal };
export type RolledBack = { readonly status: 'rolled-back'; readonly failure: CampaignAuthorityFailure['code'] | 'database' };
export type CommitUnknown = { readonly status: 'commit-unknown' };
export type Conflict = { readonly status: 'conflict' };

/** Opaque, frozen, null-prototype, no ids, not serializable meaningfully. Never exposes the retained invocation. */
export type DispatchCapability = { readonly __dispatchCapability: never };

export type ReserveResult =
  | { readonly status: 'reserved'; readonly capability: DispatchCapability; readonly invocation: Encoded<Invocation> }
  | { readonly status: 'replay'; readonly invocation: Encoded<Invocation> } // no capability, ever
  | Conflict | Refused | RolledBack | CommitUnknown;
export type DispatchResult = { readonly status: 'dispatched'; readonly dispatch: Encoded<Dispatch> } | Conflict | Refused | RolledBack | CommitUnknown;
export type ObserveResult =
  | { readonly status: 'dispatched'; readonly dispatch: Encoded<Dispatch>; readonly invocation: Encoded<Invocation> }
  | { readonly status: 'reserved-undispatched'; readonly invocation: Encoded<Invocation>; readonly terminalFenced: boolean }
  | { readonly status: 'settled'; readonly settlement: Encoded<Settlement> }
  | { readonly status: 'closed-undispatched'; readonly settlement: Encoded<Settlement> }
  | { readonly status: 'none' }
  | { readonly status: 'unresolved' } // primary state cannot be established: remain held/uncertain; never close or publish
  | Refused;
export type SettleResult = { readonly status: 'settled'; readonly settlement: Encoded<Settlement> } | { readonly status: 'replay'; readonly settlement: Encoded<Settlement> } | Conflict | Refused | RolledBack | CommitUnknown;
export type CloseResult = { readonly status: 'closed'; readonly settlement: Encoded<Settlement> } | { readonly status: 'replay'; readonly settlement: Encoded<Settlement> } | Conflict | Refused | RolledBack | CommitUnknown;

const refused = (reason: DispatchRefusal): Refused => ({ status: 'refused', reason });
const sameExact = (a: Exact, b: Exact): boolean => a.canonical === b.canonical && a.sha256 === b.sha256;
const sameScope = (a: Scope, b: Scope): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const sameF = (a: F, b: F): boolean => a[0] === b[0] && a[1] === b[1];

/* -------------------------------------------------------------------------------------- the capability */

type CapabilityEntry = {
  readonly invocation: Encoded<Invocation>;
  readonly registeredOrigin: RegisteredOrigin;
  readonly deadline: Deadline; // registered original absolute bound (monotonic + wall)
};
// Module-private; keys are frozen opaque handles. Never exported, never serialized, never derived from a DB field.
const CAPABILITIES = new WeakMap<object, CapabilityEntry>();

function issueCapability(entry: CapabilityEntry): DispatchCapability {
  const handle = Object.freeze(Object.create(null)) as object;
  CAPABILITIES.set(handle, entry);
  return handle as DispatchCapability;
}

/** Synchronous one-use burn: returns the entry and deletes it before any await or transaction acquisition. */
function burn(handle: unknown): CapabilityEntry | null {
  if (typeof handle !== 'object' || handle === null) return null;
  const entry = CAPABILITIES.get(handle);
  CAPABILITIES.delete(handle);
  return entry ?? null;
}

/* ------------------------------------------------------------------------------------------ plumbing */

type Common = { readonly origin: unknown; readonly binding: ActionContext['binding']; readonly scope: Scope };

function authenticate(deps: DispatchDeps, action: AuthorityAction, roles: readonly OriginRole[], c: Common): Refused | RegisteredOrigin {
  const registered = deps.ports.authenticateOrigin(c.origin, c.scope[2], action);
  if (registered === null) return refused('unauthenticated');
  if (!roles.includes(registered.role)) return refused('origin-role');
  if (!sameScope(registered.scope, c.scope)) return refused('origin-mismatch');
  return registered;
}
const isRefused = (v: unknown): v is Refused => typeof v === 'object' && v !== null && (v as { status?: unknown }).status === 'refused';

function decodeOr<T>(pair: Exact, parser: Parameters<typeof decodeExact<T>>[1]): Encoded<T> | Refused {
  try { return decodeExact(pair, parser, 4 * KIB); } catch (error) {
    if (error instanceof CampaignAuthorityFailure && error.code !== 'corrupt-retained') return refused('shape');
    throw error;
  }
}

function classifyThrown(error: unknown): CommitUnknown | RolledBack {
  if (typeof error === 'object' && error !== null && (error as { category?: unknown }).category === 'commit-unknown') return { status: 'commit-unknown' };
  if (error instanceof CampaignAuthorityFailure) return { status: 'rolled-back', failure: error.code };
  return { status: 'rolled-back', failure: 'database' };
}

const write = (deps: DispatchDeps) => deps.withWrite ?? withWrite;

/** Owner permission -> campaign -> operation -> sorted mounts -> custody/plan/member (budget never needed here). */
async function lockInOrder(deps: DispatchDeps, tx: Tx, scope: Scope): Promise<Refused | { readonly facts: EffectFacts; readonly writeAllowed: boolean; readonly mounts: MountDisposition }> {
  const plan = new OrderedLockPlan('associated');
  const permission = await plan.acquire('permission', () => deps.store.lockPermission(tx, scope));
  const campaign = await (deps.locks?.campaign ?? lockCampaign)(plan, tx, scope[1]);
  if (campaign === null || campaign.ownerId !== scope[0]) return refused('scope');
  const op = await (deps.locks?.operation ?? lockOperation)(plan, tx, scope[2]);
  if (op.status !== 'locked' || op.operation === null || op.operation.ownerId !== scope[0] || op.operation.campaignId !== scope[1]) return refused('scope');
  const mounts = await plan.acquire('mounts', () => deps.store.lockMounts(tx, scope));
  const facts = await plan.acquire('custody', () => deps.store.lockAndLoad(tx, scope));
  if (!sameScope(facts.custody.scope, scope)) return refused('scope');
  return { facts, writeAllowed: permission.writeAllowed, mounts };
}

/** Fresh C+U eligibility for new effect work: unobstructed running, no fence/permit, open stage, current rights. */
function freshCU(s: CustodyState, writeAllowed: boolean, mounts: MountDisposition): Refused | null {
  if (s.phase !== 'running') return refused('phase');
  if (s.obstruction !== null) return refused('obstructed');
  if (s.fenceEventF !== null) return refused('fenced');
  if (s.permitOutstanding) return refused('permit-outstanding');
  if (!s.stageOpen || s.resultSaved) return refused('stage-closed');
  if (!writeAllowed || !rightsC(s.rights)) return refused('rights');
  if (mounts !== 'matching') return refused('mounts');
  return null;
}

const mintCtx = (session: WriteSession, c: Common, action: AuthorityAction) => session.mint(c.binding, action, c.scope, null);
const clockOf = (deps: DispatchDeps) => deps.clock ?? { nowMs: sqlNowMs, assertBefore: assertBeforeDeadline };

/* ------------------------------------------------------------------------------------------ reserveEffect */

/**
 * Reserve the exact Invocation (state none -> reserved) for fresh eligible C+U. The capability is issued only after
 * the managed withWrite promise resolves with a NEW record (confirmed COMMIT). Replay, conflict, refusal, rollback
 * and unknown COMMIT never yield a capability; restart cannot recreate one.
 */
export async function reserveEffect(
  deps: DispatchDeps,
  input: Common & { readonly invocation: Exact; readonly deadline: Deadline },
): Promise<ReserveResult> {
  const registered = authenticate(deps, 'reserveEffect', ['original-execution-child'], input);
  if (isRefused(registered)) return registered;
  const decoded = decodeOr<Invocation>(input.invocation, parseInvocation);
  if (isRefused(decoded)) return decoded;
  const t = decoded.value;
  if (!sameScope(t[1], input.scope) || t[10] !== registered.hostId || !Number.isSafeInteger(t[12]) || t[12] <= 0) return refused('shape');
  const clock = clockOf(deps);
  type Inner = Refused | Conflict | { readonly status: 'new' | 'replay'; readonly record: Encoded<Invocation> };
  let outcome: Inner;
  try {
    outcome = await write(deps)(deps.db, 'campaign-authority.reserveEffect', input.deadline, async (session): Promise<Inner> => {
      const ctx = mintCtx(session, input, 'reserveEffect');
      const locked = await lockInOrder(deps, session.tx, input.scope);
      if (isRefused(locked)) return locked;
      const { facts } = locked;
      if (facts.invocation !== null) {
        // Exact replay is evidence, never authority: no write, no capability.
        return sameExact(facts.invocation, decoded) ? { status: 'replay', record: facts.invocation } : { status: 'conflict' };
      }
      if (facts.custody.effectState !== 'none' || facts.dispatch !== null || facts.settlement !== null) return refused('not-reserved');
      const fresh = freshCU(facts.custody, locked.writeAllowed, locked.mounts);
      if (fresh !== null) return fresh;
      if (t[11] !== facts.operationVersion) return refused('version');
      if ((await clock.nowMs(session.tx)) >= t[12]) return refused('expired');
      const rec = await deps.ports.recordInvocation(session.tx, ctx, decoded);
      if (rec.status === 'conflict') return { status: 'conflict' };
      if (rec.status !== 'recorded' && rec.status !== 'replay') return refused('shape');
      await clock.assertBefore(session.tx, t[12], input.deadline.monotonicEndMs);
      return { status: rec.status === 'recorded' ? 'new' : 'replay', record: rec.record };
    });
  } catch (error) {
    return classifyThrown(error); // unknown COMMIT: no capability; resolve through observeDispatch
  }
  if (outcome.status === 'conflict' || outcome.status === 'refused') return outcome;
  if (outcome.status === 'replay') return { status: 'replay', invocation: outcome.record };
  // Confirmed new COMMIT: only now is the process-local capability issued.
  const capability = issueCapability({ invocation: outcome.record, registeredOrigin: registered, deadline: input.deadline });
  return { status: 'reserved', capability, invocation: outcome.record };
}

/* ----------------------------------------------------------------------------------------- dispatchEffect */

/**
 * Consume the one-use capability (burned synchronously, before any transaction), then in ONE managed transaction
 * take the original locks, re-read primary state, authorize against current rights/state/deadline, write Dispatch
 * (the entire effect) and re-check the SQL and monotonic deadline after all writes. No retry, no reissue.
 */
export async function dispatchEffect(
  deps: DispatchDeps,
  capability: unknown,
  input: Common,
): Promise<DispatchResult> {
  const entry = burn(capability); // synchronous burn: before authentication, clock or transaction acquisition
  if (entry === null) return refused('capability');
  const registered = authenticate(deps, 'dispatchEffect', ['original-execution-child'], input);
  if (isRefused(registered)) return registered;
  const inv = entry.invocation.value;
  const same = registered.hostId === entry.registeredOrigin.hostId && sameScope(registered.scope, entry.registeredOrigin.scope) && registered.role === entry.registeredOrigin.role;
  if (!same || registered.hostId !== inv[10] || !sameScope(inv[1], input.scope)) return refused('origin-mismatch');
  const expiryMs = inv[12];
  const deadline: Deadline = { monotonicEndMs: entry.deadline.monotonicEndMs, wallEndEpochMs: Math.min(entry.deadline.wallEndEpochMs, expiryMs) };
  if (performance.now() >= deadline.monotonicEndMs || Date.now() >= deadline.wallEndEpochMs) return refused('expired'); // before any tx
  const clock = clockOf(deps);
  type Inner = Refused | Conflict | { readonly status: 'dispatched'; readonly record: Encoded<Dispatch> };
  let outcome: Inner;
  try {
    outcome = await write(deps)(deps.db, 'campaign-authority.dispatchEffect', deadline, async (session): Promise<Inner> => {
      mintCtx(session, input, 'dispatchEffect');
      const locked = await lockInOrder(deps, session.tx, input.scope);
      if (isRefused(locked)) return locked;
      const { facts } = locked;
      if (facts.invocation === null) return refused('no-invocation');
      if (!sameExact(facts.invocation, entry.invocation)) return refused('invocation-mismatch');
      if (facts.dispatch !== null) return refused('dispatch-exists');
      if (facts.settlement !== null) return refused('settlement-exists');
      if (facts.custody.effectState !== 'reserved') return refused('not-reserved');
      const fresh = freshCU(facts.custody, locked.writeAllowed, locked.mounts);
      if (fresh !== null) return fresh; // revoke/regrant/mount/fence/hold/expiry won before the locks: ZERO effect
      if (inv[11] !== facts.operationVersion) return refused('version');
      // Actual SQL clock after the locks (not now(), not cached) and host monotonic deadline.
      if ((await clock.nowMs(session.tx)) >= expiryMs || performance.now() >= deadline.monotonicEndMs) return refused('expired');
      const dispatchId = deps.store.allocateDispatchId(session.tx);
      const stored = await deps.store.writeDispatch(session.tx, { scope: input.scope, dispatchId, member: facts.member });
      if (stored.status === 'conflict') return { status: 'conflict' };
      // After all writes: fails (aborting the tx) if the SQL clock or monotonic deadline is past.
      await clock.assertBefore(session.tx, expiryMs, deadline.monotonicEndMs);
      return { status: 'dispatched', record: stored.record };
    });
  } catch (error) {
    // Confirmed rollback: reservation stays without Dispatch, capability already burned, no retry.
    // commit-unknown: stop; resolve only via observeDispatch under the original locks. Never resend.
    return classifyThrown(error);
  }
  if (outcome.status === 'dispatched') return { status: 'dispatched', dispatch: outcome.record };
  return outcome;
}

/* ----------------------------------------------------------------------------------------- observeDispatch */

/**
 * Read-only custody observation under the original locks. Needs no capability and can never create or revive one.
 * If the primary state cannot be established (any failure, unknown commit), returns 'unresolved': stay held/uncertain.
 */
export async function observeDispatch(deps: DispatchDeps, input: Common & { readonly deadline: Deadline }): Promise<ObserveResult> {
  const registered = authenticate(deps, 'receiptRead', ['parent-observer', 'receipt-observer', 'original-execution-child'], input);
  if (isRefused(registered)) return registered;
  try {
    return await write(deps)(deps.db, 'campaign-authority.observeDispatch', input.deadline, async (session): Promise<ObserveResult> => {
      mintCtx(session, input, 'receiptRead');
      const locked = await lockInOrder(deps, session.tx, input.scope);
      if (isRefused(locked)) return locked;
      const { facts } = locked;
      const s = facts.custody.effectState;
      if (s === 'none') return { status: 'none' };
      if (facts.invocation === null) return { status: 'unresolved' };
      if (s === 'reserved') return facts.dispatch === null && facts.settlement === null
        ? { status: 'reserved-undispatched', invocation: facts.invocation, terminalFenced: facts.custody.fenceEventF !== null }
        : { status: 'unresolved' };
      if (s === 'dispatched') return facts.dispatch === null ? { status: 'unresolved' } : { status: 'dispatched', dispatch: facts.dispatch, invocation: facts.invocation };
      if (facts.settlement === null) return { status: 'unresolved' };
      return s === 'settled' ? { status: 'settled', settlement: facts.settlement } : { status: 'closed-undispatched', settlement: facts.settlement };
    });
  } catch {
    return { status: 'unresolved' };
  }
}

/* -------------------------------------------------------------------------------------------- settleEffect */

const EVIDENCE_ROLES: readonly OriginRole[] = ['original-execution-child', 'recovery-child', 'parent-observer'];

/**
 * E-only observed Settlement of the exact retained Invocation and committed Dispatch. Allowed after hold, uncertainty,
 * revocation or terminal fence; executes nothing, discloses no bytes, changes no public version/count.
 */
export async function settleEffect(deps: DispatchDeps, input: Common & { readonly settlement: Exact; readonly deadline: Deadline }): Promise<SettleResult> {
  const registered = authenticate(deps, 'settleEffect', EVIDENCE_ROLES, input);
  if (isRefused(registered)) return registered;
  const decoded = decodeOr<Settlement>(input.settlement, parseSettlement);
  if (isRefused(decoded)) return decoded;
  const t = decoded.value;
  if (t[7] !== 'observed' || !sameScope(t[1], input.scope)) return refused('bad-settlement');
  try {
    return await write(deps)(deps.db, 'campaign-authority.settleEffect', input.deadline, async (session): Promise<SettleResult> => {
      const ctx = mintCtx(session, input, 'settleEffect');
      const locked = await lockInOrder(deps, session.tx, input.scope);
      if (isRefused(locked)) return locked;
      const { facts } = locked;
      if (facts.invocation === null) return refused('no-invocation');
      if (facts.dispatch === null) return refused('no-dispatch'); // never treated as observed
      if (facts.settlement !== null) {
        if (!sameExact(facts.settlement, decoded) || facts.settlement.value[7] !== 'observed') return { status: 'conflict' };
        return { status: 'replay', settlement: facts.settlement };
      }
      if (facts.custody.effectState !== 'dispatched') return refused('not-reserved');
      if (!sameF(t[5], [facts.invocation.value[6], facts.invocation.sha256]) || t[8] === null || !sameF(t[8], [facts.dispatch.value[8], facts.dispatch.sha256])) return refused('bad-settlement');
      const rec = await deps.ports.recordSettlement(session.tx, ctx, decoded);
      if (rec.status === 'conflict') return { status: 'conflict' };
      if (rec.status !== 'recorded' && rec.status !== 'replay') return refused('bad-settlement');
      await (clockOf(deps)).assertBefore(session.tx, input.deadline.wallEndEpochMs, input.deadline.monotonicEndMs);
      return rec.status === 'recorded' ? { status: 'settled', settlement: rec.record } : { status: 'replay', settlement: rec.record };
    });
  } catch (error) {
    return classifyThrown(error);
  }
}

/* ---------------------------------------------------------------------------------------- closeUndispatched */

/**
 * E-only closed-undispatched evidence: requires the permanent terminal fence and, under the original locks, a primary
 * with the exact retained Invocation and NO Dispatch/Settlement. A committed Dispatch (any state) forbids closure.
 */
export async function closeUndispatched(deps: DispatchDeps, input: Common & { readonly settlement: Exact; readonly deadline: Deadline }): Promise<CloseResult> {
  const registered = authenticate(deps, 'closeUndispatched', ['recovery-child', 'parent-observer'], input);
  if (isRefused(registered)) return registered;
  const decoded = decodeOr<Settlement>(input.settlement, parseSettlement);
  if (isRefused(decoded)) return decoded;
  const t = decoded.value;
  if (t[7] !== 'not-dispatched' || !sameScope(t[1], input.scope)) return refused('bad-settlement');
  try {
    return await write(deps)(deps.db, 'campaign-authority.closeUndispatched', input.deadline, async (session): Promise<CloseResult> => {
      const ctx = mintCtx(session, input, 'closeUndispatched');
      const locked = await lockInOrder(deps, session.tx, input.scope);
      if (isRefused(locked)) return locked;
      const { facts } = locked;
      if (facts.dispatch !== null || facts.custody.effectState === 'dispatched' || facts.custody.effectState === 'settled') return refused('dispatch-exists');
      if (facts.invocation === null) return refused('no-invocation');
      if (facts.settlement !== null) {
        if (!sameExact(facts.settlement, decoded) || facts.settlement.value[7] !== 'not-dispatched') return { status: 'conflict' };
        return { status: 'replay', settlement: facts.settlement };
      }
      if (facts.custody.effectState !== 'reserved') return refused('not-reserved');
      const fence = facts.custody.fenceEventF;
      if (fence === null) return refused('fence-absent'); // no ordinary rearm, no completion by omission
      if (!sameF(t[5], [facts.invocation.value[6], facts.invocation.sha256]) || t[9] === null || !sameF(t[9], fence)) return refused('bad-settlement');
      const rec = await deps.ports.recordUndispatched(session.tx, ctx, decoded);
      if (rec.status === 'conflict') return { status: 'conflict' };
      if (rec.status !== 'recorded' && rec.status !== 'replay') return refused('bad-settlement');
      await (clockOf(deps)).assertBefore(session.tx, input.deadline.wallEndEpochMs, input.deadline.monotonicEndMs);
      return rec.status === 'recorded' ? { status: 'closed', settlement: rec.record } : { status: 'replay', settlement: rec.record };
    });
  } catch (error) {
    return classifyThrown(error);
  }
}
