import { randomUUID } from 'node:crypto';
import type { Database, Transaction } from '@offscreen/db';
import { parseOffer } from '@offscreen/campaign-contracts/narrative-campaign';
import type { UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { decodeExact, encodeExact } from './codec.js';
import type { Encoded, Exact } from './codec.js';
import { CampaignAuthorityFailure } from './errors.js';
import { OrderedLockPlan, lockCampaign, lockOperation } from './locks.js';
import type { OperationLock } from './locks.js';
import type { ComponentPorts, Deadline, MountDisposition } from './ports.js';
import { assertRecoveryFence, consumeRecoveryInTx, recoveryFinalDeadline } from './recovery.js';
import type { RecoveryClaim, RecoveryStore } from './recovery.js';
import { adoptPrepared, chainMatches, effectEligible } from './result.js';
import type { ChainContext, ResultFacts, Retained } from './result.js';
import { casCampaignHead, casOperationTransition } from './rows.js';
import type { CampaignRecord, CasOutcome, CampaignHeadAdvance, OperationRecord, OperationTransition, SceneRecord } from './rows.js';
import { assertBeforeDeadline, withWrite } from './transactions.js';
import type { WriteSession } from './transactions.js';
import { rightsC } from './transitions.js';
import { parseBody, parsePrepared, parseResult, parseSeal } from './tuples.js';
import type { Adoption, F, Result, Scope } from './tuples.js';

// Exact normal/recovery publish and historical receipt (D04-E1-13.T03; CUSTODY 4.1 `publish`/recovery `publish`/receipt-only
// read, 4.3/4.4 final consumption; PHYSICAL 4 Publication). Persistence for the scene row, retained rows and the permit is
// INJECTED (PublicationStore, implemented by the test fixture); core never imports fixture code. Actual SQL is
// source-reviewed only (no database in this change). There is NO caller mode flag: recovery is a closed RecoveryClaim that the
// caller obtained from burnRecoveryCapability (synchronously, BEFORE this call and before any tx acquisition).

const KIB = 1024;
const MAX_SEQUENCE = 2048;
type Tx = Transaction;

/* ------------------------------------------------------------------------------------------- seams */

export type PublicationRows = { readonly operation: OperationRecord; readonly campaign: CampaignRecord };
export type SceneInsert = Omit<SceneRecord, 'createdAt'> & { readonly createdAt: Date };

/** Injected persistence. Extends the recovery store (locks, retained Prepared, permit slots/consume) with publication rows. */
export interface PublicationStore extends RecoveryStore {
  /** Operation and campaign rows under the held locks (decoded, owner-scoped). */
  loadRows(tx: Tx, scope: Scope): Promise<PublicationRows>;
  /** The current permission epoch under the held permission lock. */
  currentEpoch(tx: Tx, scope: Scope): Promise<number>;
  /** Captured-disclosure rights of the authentic origin over this exact operation (historical receipt rule). */
  mayDisclose(tx: Tx, scope: Scope, operation: OperationRecord): Promise<boolean>;
  /** The retained scene of this operation, or null. */
  loadScene(tx: Tx, scope: Scope): Promise<SceneRecord | null>;
  /** Insert exactly one scene row (exact offer/choice/body tuples). false => constraint/affected-row refusal. */
  insertScene(tx: Tx, scene: SceneInsert): Promise<boolean>;
}

export type PublicationDeps = {
  readonly db: Pick<Database, 'transaction'>;
  readonly ports: Pick<ComponentPorts, 'authenticateOrigin' | 'assertContext' | 'adoptPrepared'>;
  readonly store: PublicationStore;
  readonly withWrite?: <T>(db: Pick<Database, 'transaction'>, name: string, deadline: Deadline, fn: (s: WriteSession) => Promise<T>) => Promise<T>;
  readonly locks?: {
    readonly campaign: (plan: OrderedLockPlan, tx: Tx, campaignId: string) => Promise<{ readonly id: string; readonly ownerId: string; readonly activeOperationId?: string | null } | null>;
    readonly operation: (plan: OrderedLockPlan, tx: Tx, operationId: string) => Promise<OperationLock>;
  };
  readonly cas?: {
    readonly operation: (tx: Tx, t: OperationTransition) => Promise<CasOutcome>;
    readonly head: (tx: Tx, t: CampaignHeadAdvance) => Promise<CasOutcome>;
  };
  readonly clock?: {
    readonly nowMs: (tx: Tx) => Promise<number>;
    readonly assertBefore: (tx: Tx, retainedExpiryMs: number, monotonicEndMs: number) => Promise<void>;
  };
  readonly now?: () => Date;
  readonly newId?: () => UUID;
};

export type PublicationSubject = {
  readonly scope: Scope;
  readonly binding: Parameters<WriteSession['mint']>[0];
  /** The exact saved Result being published (retained commitment, never a model/caller body). */
  readonly result: Exact;
  /** Optional separate deadline for the single post-unknown observation (the original may be exhausted). */
  readonly observeDeadline?: Deadline;
};

export type PublishReceipt = {
  readonly scope: Scope;
  readonly sceneId: UUID;
  readonly sequence: number;
  readonly title: string;
  readonly offer: SceneRecord['offer'];
  readonly adoption: Encoded<Adoption>;
  readonly postView: Exact;
  readonly passage: Exact;
};

export type PublishRefusal =
  | 'unauthenticated' | 'origin-role' | 'origin-mismatch' | 'scope' | 'context' | 'disclosure' | 'claim-mismatch'
  | 'phase' | 'obstructed' | 'fenced' | 'permit-outstanding' | 'rights' | 'mounts' | 'not-bound' | 'effect-not-eligible'
  | 'stale-view' | 'stale-epoch' | 'not-active' | 'capacity' | 'no-preparation' | 'not-recovery' | 'recovery-required'
  | 'adoption' | 'title' | 'stale-write';
export type PublishResult =
  | { readonly status: 'published'; readonly receipt: PublishReceipt }
  | { readonly status: 'replay'; readonly receipt: PublishReceipt }
  | { readonly status: 'conflict' }
  | { readonly status: 'refused'; readonly reason: PublishRefusal }
  | { readonly status: 'rolled-back'; readonly failure: CampaignAuthorityFailure['code'] | 'database' }
  | { readonly status: 'unknown' };

/* ------------------------------------------------------------------------------------------- helpers */

class Refusal extends Error {
  constructor(readonly reason: PublishRefusal) { super(reason); }
}
const refused = (reason: PublishRefusal): { readonly status: 'refused'; readonly reason: PublishRefusal } => ({ status: 'refused', reason });
const sameScope = (a: Scope, b: Scope): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const fOf = (r: Retained): F => [r.id, r.sha256];
const identity = (v: unknown): unknown => v;
const isCommitUnknown = (e: unknown): boolean => typeof e === 'object' && e !== null && (e as { category?: unknown }).category === 'commit-unknown';

function receiptOf(scope: Scope, s: Pick<SceneRecord, 'id' | 'sequence' | 'title' | 'offer' | 'adoption' | 'postView' | 'passage'>): PublishReceipt {
  return { scope, sceneId: s.id, sequence: s.sequence, title: s.title, offer: s.offer, adoption: s.adoption, postView: s.postView, passage: s.passage };
}

type Locked = {
  readonly facts: ResultFacts; readonly writeAllowed: boolean; readonly mounts: MountDisposition;
  readonly rows: PublicationRows; readonly epoch: number; readonly activeOperationId: string | null | undefined;
};

async function lockInOrder(deps: PublicationDeps, tx: Tx, scope: Scope): Promise<{ readonly status: 'refused'; readonly reason: PublishRefusal } | Locked> {
  const plan = new OrderedLockPlan('associated');
  const permission = await plan.acquire('permission', () => deps.store.lockPermission(tx, scope));
  const campaign = await (deps.locks?.campaign ?? lockCampaign)(plan, tx, scope[1]);
  if (campaign === null || campaign.ownerId !== scope[0]) return refused('scope');
  const op = await (deps.locks?.operation ?? lockOperation)(plan, tx, scope[2]);
  if (op.status !== 'locked' || op.operation === null || op.operation.ownerId !== scope[0] || op.operation.campaignId !== scope[1]) return refused('scope');
  const mounts = await plan.acquire('mounts', () => deps.store.lockMounts(tx, scope));
  const facts = await plan.acquire('custody', () => deps.store.lockAndLoad(tx, scope));
  if (!sameScope(facts.custody.scope, scope)) return refused('scope');
  const rows = await deps.store.loadRows(tx, scope);
  if (rows.operation.id !== scope[2] || rows.campaign.id !== scope[1] || rows.operation.ownerId !== scope[0]) return refused('scope');
  const epoch = await deps.store.currentEpoch(tx, scope);
  return { facts, writeAllowed: permission.writeAllowed, mounts, rows, epoch, activeOperationId: campaign.activeOperationId };
}

/** Exact retained published tuple vs the exact subject. null = not published; false = published but a different subject. */
async function replayOf(deps: PublicationDeps, tx: Tx, scope: Scope, locked: Locked, subject: PublicationSubject): Promise<PublishResult | null> {
  const op = locked.rows.operation;
  if (op.phase !== 'published') return null;
  if (!(await deps.store.mayDisclose(tx, scope, op))) return refused('disclosure');
  const f = locked.facts;
  if (f.result === null || op.publishedSceneId === null || op.publishedSequence === null) throw new CampaignAuthorityFailure('corrupt-retained');
  const scene = await deps.store.loadScene(tx, scope);
  if (scene === null || scene.id !== op.publishedSceneId || scene.sequence !== op.publishedSequence || scene.operationId !== op.id || !sameScope(scene.adoption.value[1], scope)) {
    throw new CampaignAuthorityFailure('corrupt-retained'); // never replay a crossed/absent scene
  }
  const exact = f.result.canonical === subject.result.canonical && f.result.sha256 === subject.result.sha256 && scene.adoption.value[2][1] === subject.result.sha256;
  return exact ? { status: 'replay', receipt: receiptOf(scope, scene) } : { status: 'conflict' };
}

/* ------------------------------------------------------------------------------------------- publish */

/**
 * publish: authenticate the origin FIRST (original execution child, or the recovery child of a burned RecoveryClaim), then in
 * ONE managed tx under the ordered locks (permission, campaign, operation, mounts, custody): authorized exact historical replay
 * before any freshness test (no write, no permit, no frontier; valid after a terminal fence). Fresh path writes, in order:
 * adopt (selected passage) -> scene row -> operation result-ready->published (one version) -> campaign head+clear active ->
 * permit consume (recovery only) -> final SQL + monotonic fence. Any throw rolls everything back. Offer/choice UUIDs are
 * allocated once inside the successful tx; an unknown commit ack triggers ONE observation under the same locks, never a
 * reallocation or a second send.
 */
export async function publish(deps: PublicationDeps, origin: unknown, subject: PublicationSubject, deadline: Deadline, recovery?: RecoveryClaim): Promise<PublishResult> {
  const scope = subject.scope;
  const action = recovery === undefined ? 'publish' : 'recoveryPublish';
  const registered = deps.ports.authenticateOrigin(origin, scope[2], action);
  if (registered === null) return refused('unauthenticated');
  if (registered.role !== (recovery === undefined ? 'original-execution-child' : 'recovery-child')) return refused('origin-role');
  if (!sameScope(registered.scope, scope)) return refused('origin-mismatch');
  if (recovery !== undefined && (recovery.purpose !== 'publication' || recovery.origin !== origin || !sameScope(recovery.scope, scope) || !same(recovery.binding, subject.binding))) {
    return refused('claim-mismatch');
  }
  const run = deps.withWrite ?? withWrite;
  const finalDeadline = recovery === undefined ? deadline : recoveryFinalDeadline(recovery, deadline);

  try {
    return await run(deps.db, 'campaign-authority.publish', finalDeadline, async (session): Promise<PublishResult> => {
      const tx = session.tx;
      const ctx = session.mint(subject.binding, 'publish', scope, null); // adoptPrepared verifies the 'publish' binding
      if (!deps.ports.assertContext(tx, ctx, 'publish', scope)) return refused('context');
      const locked = await lockInOrder(deps, tx, scope);
      if ('status' in locked) return locked;
      const replay = await replayOf(deps, tx, scope, locked, subject);
      if (replay !== null) return replay; // never reaches fresh gate, claim or write
      return await fresh(deps, session, ctx, scope, locked, subject, recovery);
    });
  } catch (error) {
    if (error instanceof Refusal) return refused(error.reason);
    if (isCommitUnknown(error)) return observe(deps, origin, subject, subject.observeDeadline ?? deadline, recovery !== undefined);
    if (error instanceof CampaignAuthorityFailure) return { status: 'rolled-back', failure: error.code };
    return { status: 'rolled-back', failure: 'database' };
  }
}

/** One fresh primary observation after an unknown commit ack: replay-only, no permit, no write, no reallocation. */
async function observe(deps: PublicationDeps, origin: unknown, subject: PublicationSubject, deadline: Deadline, recoveryMode: boolean): Promise<PublishResult> {
  const scope = subject.scope;
  const run = deps.withWrite ?? withWrite;
  try {
    return await run(deps.db, 'campaign-authority.publish-observe', deadline, async (session): Promise<PublishResult> => {
      if (deps.ports.authenticateOrigin(origin, scope[2], recoveryMode ? 'recoveryPublish' : 'publish') === null) return refused('unauthenticated');
      const ctx = session.mint(subject.binding, 'publish', scope, null);
      if (!deps.ports.assertContext(session.tx, ctx, 'publish', scope)) return refused('context');
      const locked = await lockInOrder(deps, session.tx, scope);
      if ('status' in locked) return locked;
      return (await replayOf(deps, session.tx, scope, locked, subject)) ?? { status: 'unknown' };
    });
  } catch {
    return { status: 'unknown' };
  }
}

async function fresh(
  deps: PublicationDeps, session: WriteSession, ctx: Parameters<PublicationDeps['ports']['adoptPrepared']>[1], scope: Scope,
  locked: Locked, subject: PublicationSubject, recovery: RecoveryClaim | undefined,
): Promise<PublishResult> {
  const tx = session.tx;
  const { facts, rows } = locked;
  const s = facts.custody;
  const op = rows.operation;
  const campaign = rows.campaign;
  // Retained exact saved Result, never caller bytes.
  if (facts.result === null || facts.body === null || facts.seal === null || s.stageId === null || facts.runId === null) throw new Refusal('phase');
  if (facts.result.canonical !== subject.result.canonical || facts.result.sha256 !== subject.result.sha256) return { status: 'conflict' };
  if (s.phase !== 'result-ready' || op.phase !== 'result-ready' || s.stageOpen || !s.resultSaved) return refused('phase');
  const obstructedOrFenced = s.obstruction !== null || s.fenceEventF !== null;
  if (recovery === undefined) {
    // normal: unobstructed, no durable terminal execution fence, no outstanding/reserved permit
    if (s.obstruction !== null) return refused('obstructed');
    if (s.fenceEventF !== null) return refused('fenced');
    if (s.permitOutstanding || s.slots.some((slot) => slot === 'reserved')) return refused('permit-outstanding');
  } else if (!obstructedOrFenced) {
    return refused('not-recovery'); // an unobstructed op is ordinary; a recovery permit confers nothing there
  }
  if (!locked.writeAllowed || !rightsC(s.rights)) return refused('rights');
  if (locked.mounts !== 'matching') return refused('mounts');
  if (s.bind === null || s.bind.disposition !== 'bound' || !s.runInstalled) return refused('not-bound');
  if (!effectEligible(facts)) return refused('effect-not-eligible');
  if (locked.epoch !== op.permissionEpoch) return refused('stale-epoch');
  if (campaign.activeOperationId !== op.id || locked.activeOperationId !== op.id) return refused('not-active');
  if ((campaign.headSequence ?? 0) !== op.baseSequence || campaign.headSceneId !== op.baseSceneId) return refused('stale-view');
  const sequence = op.baseSequence + 1;
  if (sequence > MAX_SEQUENCE) return refused('capacity');
  const savedPrepared = await deps.store.loadPrepared(tx, scope);
  if (savedPrepared === null) return refused('no-preparation');

  // Exact retained chain + preparation (the adoption helper re-verifies preparedMatches).
  const body = decodeExact(facts.body, parseBody, 64 * KIB);
  const seal = decodeExact(facts.seal, parseSeal, 4 * KIB);
  const result = decodeExact(facts.result, parseResult, 4 * KIB);
  const chain: ChainContext = {
    scope: s.scope, captureSha: s.setupOrCaptureSha, stageId: s.stageId, capture: facts.capture.value, plan: facts.plan.value,
    planF: facts.planF, runId: facts.runId, fence: facts.fence, settlementF: facts.settlementF,
  };
  if (!chainMatches(chain, body, fOf(facts.body), seal, fOf(facts.seal), result)) throw new CampaignAuthorityFailure('corrupt-retained');
  const prepared = decodeExact(savedPrepared, parsePrepared, 8 * KIB);
  const subjectF = fOf(facts.result);

  // 1. adopt (same tx; installs the selected passage root/member/receipt through the port).
  const adopted = await adoptPrepared(deps.ports, tx, ctx, result, prepared, { body, seal });
  const content = body.value[12];
  if (adopted.title !== content[0] || adopted.handle[1] !== prepared.value[7][0][0] || adopted.handle[2] !== prepared.value[9]) throw new Refusal('title');

  // 2. allocate offer + choice ids ONCE (inside the successful tx; a rollback is never visible).
  const newId = deps.newId ?? ((): UUID => randomUUID() as UUID);
  const offerId = newId();
  const offer = encodeExact(
    ['narrative.offer.v1', offerId, content[2], content[3].map((c) => [newId(), c[0], c[1], c[2], c[3]])],
    parseOffer, 64 * KIB,
  );
  const postView = encodeExact([adopted.v, facts.capture.value[7]], identity, 4 * KIB);
  const passage = encodeExact([adopted.handle, adopted.adoption.value[6]], identity, 4 * KIB);
  const now = (deps.now ?? (() => new Date()))();
  const scene: SceneInsert = {
    id: op.reservedSceneId, campaignId: scope[1], sequence, operationId: op.id, parentSceneId: op.baseSceneId,
    postView, passage, adoption: adopted.adoption, offerId, offer, title: adopted.title, createdAt: now,
  };

  // 3. scene row, then 4. operation result-ready -> published (exactly one version), then 5. head + clear active.
  if (!(await deps.store.insertScene(tx, scene))) throw new Refusal('stale-write');
  const opCas = await (deps.cas?.operation ?? casOperationTransition)(tx, {
    operationId: op.id, ownerId: scope[0], expectedVersion: op.version,
    expected: { phase: 'result-ready', obstruction: op.obstruction, reason: op.reason },
    to: { phase: 'published', obstruction: null, reason: null }, updatedAt: now, published: { sceneId: op.reservedSceneId, sequence },
  });
  if (opCas.status !== 'applied') throw new Refusal('stale-write');
  const headCas = await (deps.cas?.head ?? casCampaignHead)(tx, {
    campaignId: scope[1], ownerId: scope[0], expectedViewVersion: campaign.viewVersion, expectedHeadSequence: campaign.headSequence,
    expectedActiveOperationId: op.id, to: { headSceneId: op.reservedSceneId, headSequence: sequence, activeOperationId: null },
  });
  if (headCas.status !== 'applied') throw new Refusal('stale-write');

  // 6. recovery: exact live reserved permit consumed in this same final tx (pre-CAS operation version is the permit binding).
  if (recovery !== undefined) await consumeRecoveryInTx({ store: deps.store, ...(deps.clock === undefined ? {} : { clock: deps.clock }) }, tx, recovery, op.version, subjectF);

  // 7. final SQL + monotonic fence AFTER all writes, immediately before the callback returns.
  if (recovery !== undefined) await assertRecoveryFence(deps.clock === undefined ? {} : { clock: deps.clock }, tx, recovery);
  else await (deps.clock?.assertBefore ?? assertBeforeDeadline)(tx, session.deadline.wallEndEpochMs, session.deadline.monotonicEndMs);
  return { status: 'published', receipt: receiptOf(scope, scene) };
}
