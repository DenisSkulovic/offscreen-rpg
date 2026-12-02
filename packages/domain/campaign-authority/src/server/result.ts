import type { Database, Transaction } from '@offscreen/db';
import { parseCandidate } from '@offscreen/campaign-contracts/narrative-campaign';
import type { UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { precheckHeadroom, checkColumnOctets, checkProspectiveRow } from './bounds.js';
import type { Row } from './bounds.js';
import { captureDecoded, decodeExact, encodeExact } from './codec.js';
import type { Encoded, Exact } from './codec.js';
import { CampaignAuthorityFailure, fail } from './errors.js';
import { OrderedLockPlan, lockCampaign, lockOperation } from './locks.js';
import type { OperationLock } from './locks.js';
import type { ComponentPorts, Deadline, MountDisposition, TxContext } from './ports.js';
import { casOperationTransition } from './rows.js';
import type { CasOutcome, Disposition, OperationTransition } from './rows.js';
import { withWrite } from './transactions.js';
import type { WriteSession } from './transactions.js';
import { decideMarkEdge, rightsC } from './transitions.js';
import type { ClassifiedEventLike, CustodyState, StoreOutcome } from './transitions.js';
import { parseBody, parseMark, parseResult, parseSeal } from './tuples.js';
import type { Body, Capture, Dispatch, F, Fact, Invocation, Plan, Result, Scope, Seal, Settlement } from './tuples.js';

// Validated complete result chain (D04-E1-12.T01; CUSTODY 4.1 `complete`, 4.2 Body/Seal/Result/refused_candidate;
// FIXTURE section 2 offers/fact). Persistence is an INJECTED ResultStore (the test fixture implements the SQL).
// This module owns authentication-first ordering, ordered locks, exact replay, eligibility, candidate/fact/chain
// validation, bounds, and the single-caller-tx freeze. Actual SQL is source-reviewed only (no database here).
// T02 adds `preparePublicationLocked` to this file; nothing below depends on it.

const KIB = 1024;
type Tx = Transaction;

export const FACT_TEXT = 'The latch is marked with blue glass.' as const;
export const FACT_PATH = 'world/fixture-latch.md' as const;
type LocalChoice = readonly [string, string, string, string | null];
const OFFER_INSPECT: LocalChoice = ['inspect-latch', 'Inspect the latch', 'Inspect the greenhouse latch', null];
const OFFER_ASK: LocalChoice = ['ask-caretaker', 'Ask the caretaker', 'Ask the caretaker about the greenhouse', null];
const OFFER_CONTINUE: LocalChoice = ['continue', 'Continue', 'Continue from the observed situation', null];

/* ------------------------------------------------------------------------------------------ store seam */

export type Retained = Exact & { readonly id: UUID };
export type ResultIds = {
  readonly bodyId: UUID; readonly sealId: UUID; readonly resultId: UUID; readonly deliveryId: UUID;
  readonly eventId: UUID; readonly refusedId: UUID;
};
/** Everything read under the original locks (never caller assertions). */
export type ResultFacts = {
  readonly custody: CustodyState;
  readonly plan: Encoded<Plan>;
  readonly planF: F;
  readonly capture: Encoded<Capture>;
  readonly runId: UUID | null;
  readonly fence: 0 | 1; // fx_custody.fence: 1 only after an observed Settlement
  readonly invocation: Encoded<Invocation> | null;
  readonly invocationF: F | null;
  readonly dispatch: Encoded<Dispatch> | null;
  readonly dispatchF: F | null;
  readonly settlement: Encoded<Settlement> | null;
  readonly settlementF: F | null;
  readonly body: Retained | null;
  readonly seal: Retained | null;
  readonly result: Retained | null;
  readonly refused: Retained | null;
  readonly preparedPresent: boolean;
  /** Full operation row projection for prospective whole-row bounds. */
  readonly operationRow: Row;
};

export interface ResultStore {
  lockPermission(tx: Tx, scope: Scope): Promise<{ readonly writeAllowed: boolean }>;
  lockMounts(tx: Tx, scope: Scope): Promise<MountDisposition>;
  lockAndLoad(tx: Tx, scope: Scope): Promise<ResultFacts>;
  /** Allocate every new id once under the locks (never on replay). */
  allocateIds(tx: Tx): ResultIds;
  /** Closed classifier for the same-tx `completed` event: evidence `[resultF]`, phase running. */
  classifyCompleted(facts: ResultFacts, resultF: F, eventId: UUID): ClassifiedEventLike;
  /** Closed classifier for `invalid-result` with failure `candidate-invalid` bound to the refused-candidate F. */
  classifyInvalidCandidate(facts: ResultFacts, refusedF: F, eventId: UUID): ClassifiedEventLike;
  /** One UPDATE: body+seal+result columns and stage open -> sealed, affected rows exactly one (else fail). */
  freezeChain(tx: Tx, p: { readonly scope: Scope; readonly stageId: UUID; readonly body: Retained; readonly seal: Retained; readonly result: Retained }): Promise<StoreOutcome<true>>;
  /** One UPDATE of the nullable refused_candidate slot; only if no body/seal/result/prepared; exactly one row. */
  storeRefusedCandidate(tx: Tx, p: { readonly scope: Scope; readonly refused: Retained }): Promise<StoreOutcome<true>>;
  appendEvent(tx: Tx, c: ClassifiedEventLike): Promise<StoreOutcome<unknown>>;
  casRetainWithFence(tx: Tx, t: { readonly operationId: string; readonly ownerId: string; readonly expectedVersion: number; readonly expected: Disposition; readonly lastMark: Exact; readonly updatedAt: Date }): Promise<CasOutcome>;
  bumpCampaignView(tx: Tx, campaignId: UUID): Promise<boolean>;
}

export type ResultDeps = {
  readonly db: Pick<Database, 'transaction'>;
  readonly ports: Pick<ComponentPorts, 'authenticateOrigin' | 'assertContext'>;
  readonly store: ResultStore;
  readonly withWrite?: <T>(db: Pick<Database, 'transaction'>, name: string, deadline: Deadline, fn: (s: WriteSession) => Promise<T>) => Promise<T>;
  readonly locks?: {
    readonly campaign: (plan: OrderedLockPlan, tx: Tx, campaignId: string) => Promise<{ readonly id: string; readonly ownerId: string } | null>;
    readonly operation: (plan: OrderedLockPlan, tx: Tx, operationId: string) => Promise<OperationLock>;
  };
  readonly cas?: (tx: Tx, t: OperationTransition) => Promise<CasOutcome>;
  readonly now?: () => Date;
};

/* --------------------------------------------------------------------------------------------- results */

export type CompleteRefusal =
  | 'unauthenticated' | 'origin-role' | 'origin-mismatch' | 'context' | 'scope' | 'shape' | 'capacity' | 'rights' | 'mounts'
  | 'phase' | 'obstructed' | 'fenced' | 'permit-outstanding' | 'stage-closed' | 'not-bound' | 'effect-not-eligible'
  | 'plan' | 'saved-body' | 'headroom' | 'stale' | 'illegal-edge' | 'version-exhausted' | 'bad-patch';
export type Refused = { readonly status: 'refused'; readonly reason: CompleteRefusal };
export type CompleteResult =
  | { readonly status: 'completed'; readonly result: Encoded<Result>; readonly version: number }
  | { readonly status: 'replay'; readonly result: Encoded<Result> } // acknowledges the retained subject only; no body
  | { readonly status: 'candidate-refused'; readonly refused: Exact; readonly version: number } // classified, no result
  | { readonly status: 'replay-refused'; readonly refused: Exact }
  | { readonly status: 'conflict' }
  | Refused
  | { readonly status: 'rolled-back'; readonly failure: CampaignAuthorityFailure['code'] | 'database' }
  | { readonly status: 'commit-unknown' };

export type CompleteSubject = {
  readonly scope: Scope;
  readonly binding: Parameters<WriteSession['mint']>[0];
  /** Untrusted candidate `[title,paragraphs,prompt,choices]`; never ids, facts, bodies or seals. */
  readonly candidate: unknown;
};

const refused = (reason: CompleteRefusal): Refused => ({ status: 'refused', reason });
const sameScope = (a: Scope, b: Scope): boolean => a.length === b.length && a.every((v, i) => v === b[i]);
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const sameF = (a: F | null, b: F | null): boolean => (a === null || b === null ? a === b : a[0] === b[0] && a[1] === b[1]);
const sameExact = (a: Exact, b: Exact): boolean => a.canonical === b.canonical && a.sha256 === b.sha256;
const identity = (v: unknown): unknown => (v === undefined ? null : v);
const fOfRetained = (r: Retained): F => [r.id, r.sha256];
/** Typed internal failure with no caller data: always rolls the transaction back. */
const corrupt = (): never => { throw new CampaignAuthorityFailure('corrupt-retained'); };

/* ---------------------------------------------------------------------- pure validators (exported for proof) */

/** Exact ordered local choices per base: opening offers inspect+ask; every decision scene offers only continue. */
export function expectedChoices(base: Capture[8]): readonly LocalChoice[] {
  return base[0] === 'opening' ? [OFFER_INSPECT, OFFER_ASK] : [OFFER_CONTINUE];
}

/** Plan self-consistency with the admitted capture/stage (FIXTURE section 2); false = corrupt/unsupported plan. */
export function planMatchesCapture(plan: Plan, capture: Capture, stageId: UUID, scope: Scope, captureSha: string): boolean {
  if (plan[0] !== 'narrative.fixture-plan.v1' || !sameScope(plan[1], scope) || plan[2] !== captureSha || plan[3] !== stageId) return false;
  if (!same(plan[5], capture[8])) return false;
  const base = capture[8];
  const kind = plan[4];
  if (base[0] === 'opening') return kind === 'opening' && plan[6] === null && plan[7] === null && plan[8] === null;
  const key = base[6][1];
  if (kind !== key) return false;
  if (kind === 'inspect-latch') return plan[6] !== null && plan[8] === null; // reservation may be null (no new fact)
  if (kind === 'ask-caretaker') return plan[6] === null && plan[7] === null && plan[8] === null;
  if (kind === 'continue') return plan[6] === null && plan[7] === null;
  return false;
}

/** Candidate content validation against the exact offer and continuity contract; null when valid, else a finite reason. */
export function validateCandidateContent(content: Body[12], base: Capture[8], plan: Plan): 'offer' | 'continuity' | null {
  if (!same(content[3], expectedChoices(base))) return 'offer';
  const mentions = content[1].some((p) => p.includes(FACT_TEXT));
  if (plan[8] !== null && !mentions) return 'continuity'; // scene3: the literal sentence is required
  if (plan[8] === null && plan[7] === null && mentions) return 'continuity'; // never a fact sentence without a fact/member
  return null;
}

/** The only fact a plan permits, built from the plan itself (never from the caller). */
export function expectedFact(plan: Plan, planF: F): Fact | null {
  const r = plan[7];
  if (r === null) return null;
  if (plan[6] === null || r[3] !== FACT_PATH) return corrupt();
  return [r[0], r[1], r[2], r[3], FACT_TEXT, plan[6], planF];
}

export type ChainContext = {
  readonly scope: Scope; readonly captureSha: string; readonly stageId: UUID; readonly capture: Capture; readonly plan: Plan;
  readonly planF: F; readonly runId: UUID; readonly fence: 0 | 1; readonly settlementF: F | null;
};

/** Exact Body/Seal/Result correspondence, before result-ready and again on replay. false on ANY crossing. */
export function chainMatches(c: ChainContext, body: Encoded<Body>, bodyF: F, seal: Encoded<Seal>, sealF: F, result: Encoded<Result>): boolean {
  const b = body.value;
  const s = seal.value;
  const r = result.value;
  const fact = expectedFact(c.plan, c.planF);
  const factRef: Seal[5] = fact === null ? null : [fact[0], encodeExact(fact, identity, 64 * KIB).sha256];
  return (
    sameScope(b[1], c.scope) && b[2] === c.captureSha && same(b[3], c.capture[6]) && same(b[4], c.capture[7]) && b[5] === c.stageId &&
    b[6] === c.fence && b[7] === c.capture[2] && b[8] === c.runId && sameF(b[10], c.planF) && sameF(b[11], c.settlementF) &&
    validateCandidateContent(b[12], c.capture[8], c.plan) === null && same(b[13], fact) && same(b[14], c.plan[8]) &&
    sameScope(s[1], c.scope) && s[2] === c.stageId && s[3] === c.fence && sameF(s[4], bodyF) && same(s[5], factRef) &&
    sameScope(r[1], c.scope) && r[2] === c.captureSha && r[3] === c.stageId && r[4] === c.fence && r[5] === c.capture[2] &&
    sameF(r[6], bodyF) && sameF(r[7], sealF) && r[8] === b[9] && r[9] === c.runId && sameF(r[10], c.planF) && sameF(r[11], c.settlementF)
  );
}

/**
 * Completion eligibility from retained evidence only: no invocation at all, or state settled with an observed
 * Settlement bound to the exact committed Dispatch and Invocation. reserved/dispatched/closed-undispatched never.
 */
export function effectEligible(f: ResultFacts): boolean {
  const e = f.custody.effectState;
  if (e === 'none') return f.invocation === null && f.dispatch === null && f.settlement === null && f.fence === 0;
  if (e !== 'settled' || f.fence !== 1 || f.invocation === null || f.dispatch === null || f.settlement === null) return false;
  const s = f.settlement.value;
  const d = f.dispatch.value;
  return (
    s[7] === 'observed' && f.invocationF !== null && f.dispatchF !== null && f.settlementF !== null && sameF(s[5], f.invocationF) &&
    sameF(s[8], f.dispatchF) && s[9] === null && s[10] === d[11] && sameF(d[6], f.invocationF) && s[4] === d[4] && s[3] === d[3]
  );
}

/* ------------------------------------------------------------------------------------------------ complete */

const rolesOk = (role: string): boolean => role === 'original-execution-child';
const write = (deps: ResultDeps) => deps.withWrite ?? withWrite;

function classifyThrown(error: unknown): CompleteResult {
  if (typeof error === 'object' && error !== null && (error as { category?: unknown }).category === 'commit-unknown') return { status: 'commit-unknown' };
  if (error instanceof CampaignAuthorityFailure) return { status: 'rolled-back', failure: error.code };
  return { status: 'rolled-back', failure: 'database' };
}

type Locked = { readonly facts: ResultFacts; readonly writeAllowed: boolean; readonly mounts: MountDisposition };
async function lockInOrder(deps: ResultDeps, tx: Tx, scope: Scope): Promise<Refused | Locked> {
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

/** Fresh C+U gate for a new complete or a new refused-candidate attempt (no body/seal/result/prepared). */
function freshGate(f: ResultFacts, writeAllowed: boolean, mounts: MountDisposition): Refused | null {
  const s = f.custody;
  if (s.phase !== 'running') return refused('phase');
  if (s.obstruction !== null) return refused('obstructed');
  if (s.fenceEventF !== null) return refused('fenced');
  if (s.permitOutstanding) return refused('permit-outstanding');
  if (!s.stageOpen || s.resultSaved) return refused('stage-closed');
  if (f.body !== null || f.seal !== null || f.result !== null || f.refused !== null || f.preparedPresent) return refused('saved-body');
  if (!writeAllowed || !rightsC(s.rights)) return refused('rights');
  if (mounts !== 'matching') return refused('mounts');
  if (s.bind === null || s.bind.disposition !== 'bound' || !s.runInstalled || f.runId === null || s.stageId === null) return refused('not-bound');
  if (!effectEligible(f)) return refused('effect-not-eligible');
  if (!planMatchesCapture(f.plan.value, f.capture.value, s.stageId, s.scope, s.setupOrCaptureSha)) return refused('plan');
  return null;
}

function decodeRetainedChain(f: ResultFacts): { body: Encoded<Body>; seal: Encoded<Seal>; result: Encoded<Result> } {
  if (f.body === null || f.seal === null || f.result === null || f.custody.stageId === null || f.runId === null) return corrupt();
  const body = decodeExact(f.body, parseBody, 64 * KIB);
  const seal = decodeExact(f.seal, parseSeal, 4 * KIB);
  const result = decodeExact(f.result, parseResult, 4 * KIB);
  const ctx: ChainContext = {
    scope: f.custody.scope, captureSha: f.custody.setupOrCaptureSha, stageId: f.custody.stageId, capture: f.capture.value, plan: f.plan.value,
    planF: f.planF, runId: f.runId, fence: f.fence, settlementF: f.settlementF,
  };
  if (!chainMatches(ctx, body, fOfRetained(f.body), seal, fOfRetained(f.seal), result)) return corrupt(); // never replay a crossed chain
  return { body, seal, result };
}

/**
 * complete (CUSTODY 4.1): authenticate the original action FIRST, then in ONE managed transaction under the ordered
 * locks re-read primary state. Exact replay acknowledges the retained Result (no write, even after a terminal
 * fence). Fresh complete freezes Body+Seal+Result, stage sealed, result-ready mark/event and exactly one operation
 * version increment together, or nothing. An invalid candidate takes the bounded classified refused_candidate path.
 */
export async function complete(deps: ResultDeps, origin: unknown, subject: CompleteSubject, deadline: Deadline): Promise<CompleteResult> {
  const scope = subject.scope;
  const registered = deps.ports.authenticateOrigin(origin, scope[2], 'complete');
  if (registered === null) return refused('unauthenticated');
  if (!rolesOk(registered.role)) return refused('origin-role');
  if (!sameScope(registered.scope, scope)) return refused('origin-mismatch');
  // Synchronous detached capture before the first await. Non-canonicalizable => no evidence, no result.
  let captured: unknown;
  try { captured = captureDecoded(subject.candidate, 64 * KIB); } catch (error) {
    if (error instanceof CampaignAuthorityFailure && error.code === 'over-cap') return refused('capacity');
    return refused('shape');
  }
  const candidate = parseCandidate(captured);
  type Inner = CompleteResult;
  try {
    return await write(deps)(deps.db, 'campaign-authority.complete', deadline, async (session): Promise<Inner> => {
      const ctx = session.mint(subject.binding, 'complete', scope, null);
      if (!deps.ports.assertContext(session.tx, ctx, 'complete', scope)) return refused('context');
      const locked = await lockInOrder(deps, session.tx, scope);
      if ('status' in locked) return locked;
      const { facts } = locked;
      // 1. Exact replay first: never prepares/publishes, no write, valid after a terminal fence.
      if (facts.body !== null || facts.seal !== null || facts.result !== null) {
        const chain = decodeRetainedChain(facts);
        return candidate !== null && same(chain.body.value[12], candidate) ? { status: 'replay', result: chain.result } : { status: 'conflict' };
      }
      let refusedSubject: Encoded<unknown> | null = null;
      try { refusedSubject = encodeExact(captured, identity, 64 * KIB); } catch (error) {
        if (!(error instanceof CampaignAuthorityFailure) || error.code !== 'over-cap') throw error;
      }
      if (facts.refused !== null) {
        return refusedSubject !== null && sameExact(facts.refused, refusedSubject) ? { status: 'replay-refused', refused: facts.refused } : { status: 'conflict' };
      }
      // 2. Fresh eligibility.
      const gate = freshGate(facts, locked.writeAllowed, locked.mounts);
      if (gate !== null) return gate;
      const state = facts.custody;
      const stageId = state.stageId as UUID;
      const runId = facts.runId as UUID;
      // 3. Candidate validity (fixture offer + continuity), then build the exact chain; invalid => refused path.
      let chain: { body: Encoded<Body>; seal: Encoded<Seal>; result: Encoded<Result>; ids: ResultIds } | null = null;
      if (candidate !== null && validateCandidateContent(candidate, facts.capture.value[8], facts.plan.value) === null) {
        const ids = deps.store.allocateIds(session.tx);
        try {
          const fact = expectedFact(facts.plan.value, facts.planF);
          const body = encodeExact(['narrative.fixture-body.v1', scope, state.setupOrCaptureSha, facts.capture.value[6], facts.capture.value[7], stageId, facts.fence, facts.capture.value[2], runId, ids.deliveryId, facts.planF, facts.settlementF, candidate, fact, facts.plan.value[8]], parseBody, 64 * KIB);
          const bodyF: F = [ids.bodyId, body.sha256];
          const seal = encodeExact(['narrative.fixture-seal.v1', scope, stageId, facts.fence, bodyF, fact === null ? null : [fact[0], encodeExact(fact, identity, 64 * KIB).sha256]], parseSeal, 4 * KIB);
          const sealF: F = [ids.sealId, seal.sha256];
          const result = encodeExact(['narrative.fixture-result.v1', scope, state.setupOrCaptureSha, stageId, facts.fence, facts.capture.value[2], bodyF, sealF, ids.deliveryId, runId, facts.planF, facts.settlementF], parseResult, 4 * KIB);
          chain = { body, seal, result, ids };
        } catch (error) {
          if (!(error instanceof CampaignAuthorityFailure)) throw error;
          if (error.code === 'over-cap') return refused('capacity'); // oversize: refused as capacity, nothing saved
          chain = null; // body does not satisfy the closed tuple contract => invalid candidate
        }
      }
      try { precheckHeadroom({ eventsUsed: state.eventsUsed, eventsNeeded: 1, slots: state.slots, needNewSlot: false }); } catch (error) {
        if (error instanceof CampaignAuthorityFailure && error.code === 'over-cap') return refused('headroom');
        throw error;
      }
      const from: Disposition = { phase: state.phase, obstruction: state.obstruction, reason: state.reason };
      const updatedAt = (deps.now ?? (() => new Date()))();
      const cas = deps.cas ?? casOperationTransition;
      const postCommon = async (c: ClassifiedEventLike): Promise<void> => {
        const ev = await deps.store.appendEvent(session.tx, c);
        if (ev.status === 'conflict') corrupt();
        if (state.campaignId !== null && !(await deps.store.bumpCampaignView(session.tx, state.campaignId))) corrupt();
      };
      if (chain !== null) {
        const { body, seal, result, ids } = chain;
        const bodyF: F = [ids.bodyId, body.sha256];
        const sealF: F = [ids.sealId, seal.sha256];
        if (!chainMatches({ scope, captureSha: state.setupOrCaptureSha, stageId, capture: facts.capture.value, plan: facts.plan.value, planF: facts.planF, runId, fence: facts.fence, settlementF: facts.settlementF }, body, bodyF, seal, sealF, result)) return corrupt();
        const resultF: F = [ids.resultId, result.sha256];
        try {
          checkColumnOctets(body.canonical, 64 * KIB);
          checkColumnOctets(seal.canonical, 4 * KIB);
          checkColumnOctets(result.canonical, 4 * KIB);
          checkProspectiveRow('narrative_operation', facts.operationRow, { fixed: [{ column: 'resultCanonical', maxOctets: 4 * KIB }, { column: 'lastMarkCanonical', maxOctets: 4 * KIB }], alternatives: [] });
        } catch (error) {
          if (error instanceof CampaignAuthorityFailure && error.code === 'over-cap') return refused('capacity');
          throw error;
        }
        const classified = deps.store.classifyCompleted(facts, resultF, ids.eventId);
        const mark = encodeExact(['narrative.fixture-mark.v1', scope, state.setupOrCaptureSha, stageId, classified.eventF, 'completed', null], parseMark, 4 * KIB);
        // CAS first (a stale loser writes nothing); then every write under the same tx: all or nothing.
        const out = await cas(session.tx, {
          operationId: scope[2], ownerId: scope[0], expectedVersion: state.version, expected: from, expectedCaptureSha: state.setupOrCaptureSha,
          to: { phase: 'result-ready', obstruction: null, reason: null }, updatedAt, lastMark: mark, result: { canonical: result.canonical, sha256: result.sha256 },
        });
        if (out.status === 'stale') return refused('stale');
        if (out.status === 'refused') return refused(out.reason);
        const frozen = await deps.store.freezeChain(session.tx, {
          scope, stageId,
          body: { id: ids.bodyId, canonical: body.canonical, sha256: body.sha256 },
          seal: { id: ids.sealId, canonical: seal.canonical, sha256: seal.sha256 },
          result: { id: ids.resultId, canonical: result.canonical, sha256: result.sha256 },
        });
        if (frozen.status === 'conflict') corrupt();
        await postCommon(classified);
        return { status: 'completed', result, version: out.version };
      }
      // Invalid candidate: bounded classified refused_candidate path, never a fabricated result.
      if (refusedSubject === null) return refused('capacity');
      const ids = deps.store.allocateIds(session.tx);
      const refusedRet: Retained = { id: ids.refusedId, canonical: refusedSubject.canonical, sha256: refusedSubject.sha256 };
      const classified = deps.store.classifyInvalidCandidate(facts, fOfRetained(refusedRet), ids.eventId);
      const edge = decideMarkEdge('invalid-result', state);
      if (!edge.ok) return refused(edge.reason === 'illegal-edge' || edge.reason === 'rights' ? 'rights' : 'phase');
      const mark = encodeExact(['narrative.fixture-mark.v1', scope, state.setupOrCaptureSha, stageId, classified.eventF, 'invalid-result', edge.to.reason], parseMark, 4 * KIB);
      const base = { operationId: scope[2], ownerId: scope[0], expectedVersion: state.version, expected: from, updatedAt, lastMark: mark as Exact };
      const out = edge.retain ? await deps.store.casRetainWithFence(session.tx, base) : await cas(session.tx, { ...base, to: edge.to });
      if (out.status === 'stale') return refused('stale');
      if (out.status === 'refused') return refused(out.reason);
      const kept = await deps.store.storeRefusedCandidate(session.tx, { scope, refused: refusedRet });
      if (kept.status === 'conflict') corrupt();
      await postCommon(classified);
      return { status: 'candidate-refused', refused: { canonical: refusedRet.canonical, sha256: refusedRet.sha256 }, version: out.version };
    });
  } catch (error) {
    return classifyThrown(error);
  }
}

/* ------------------------------------------------------------------------------ prepare + adopt (D04-E1-12.T02) */
// Appended exports only. `preparePublicationLocked` is module-internal to the package build: it is NOT exported from
// the server barrel and is imported directly by closed wrappers (ordinary below; recovery in 13.T02). It never opens a
// transaction, takes no mode, allocates no fact id, installs no canon/root and does not advance the phase.

import { parseAdoption, parsePrepared } from './tuples.js';
import type { Adoption, FactRef, Handle, Prepared, V } from './tuples.js';

export type ResultTuple = Result;
export type PreparedTuple = Prepared;

/** Locked primary facts the wrappers already hold (ResultFacts) plus the retained Prepared slot, read under the same locks. */
export type SavedPublication = { readonly facts: ResultFacts; readonly prepared: Retained | null };
export interface PrepareStore extends ResultStore {
  /** The retained Prepared slot (id+canonical+digest) of this operation under the held locks, or null. */
  loadPrepared(tx: Tx, scope: Scope): Promise<Retained | null>;
}

type PreparePorts = Pick<ComponentPorts, 'assertContext' | 'preparePublication'>;
type AdoptPorts = Pick<ComponentPorts, 'assertContext' | 'adoptPrepared'>;

/** Exact Prepared-vs-saved-chain correspondence. false on ANY crossing (V/G root, ids, scene, fact ref, plan). */
export function preparedMatches(p: Prepared, chain: { readonly body: Encoded<Body>; readonly seal: Encoded<Seal>; readonly result: Encoded<Result> }, resultF: F): boolean {
  const b = chain.body.value;
  const r = chain.result.value;
  const priorR = b[3][0];
  return (
    sameScope(p[1], r[1]) && sameF(p[2], resultF) && sameF(p[3], r[6]) && sameF(p[4], r[7]) && p[5] === r[3] && p[6] === r[4] &&
    p[7][0][0] === priorR[0] && p[7][0][1] === p[9] && p[9] !== priorR[1] && p[7][0][2] !== priorR[2] && sameF(p[7][1], b[3][1]) &&
    p[8] === r[5] && p[12][1] === r[5] && sameF(p[14], r[10]) && same(p[13], chain.seal.value[5])
  );
}

/**
 * Exact private source seam (CONSTRUCTION 4.1). Preconditions held by the closed wrapper: authenticated original/recovery
 * route, exact active result-ready binding, all section 3 locks. `ctx` is the live opaque TxContext minted by the single
 * withWrite callback; the spec's `ActionContext` name denotes the action binding that context carries.
 * `saved` is the data the wrapper already read under those locks (the 4-argument form has no read path; see receipt).
 */
export async function preparePublicationLocked(ports: PreparePorts, tx: Tx, ctx: TxContext, exactResult: Encoded<ResultTuple>, saved: SavedPublication): Promise<Encoded<PreparedTuple>> {
  const scope = exactResult.value[1];
  if (!ports.assertContext(tx, ctx, 'preparePublication', scope)) return fail('refused-shape');
  const f = saved.facts;
  if (f.result === null || f.result.canonical !== exactResult.canonical || f.result.sha256 !== exactResult.sha256 || !sameScope(f.custody.scope, scope)) return corrupt();
  const chain = decodeRetainedChain(f); // exact Body/Seal/Result correspondence, never a crossed chain
  if (!effectEligible(f) || f.custody.stageOpen || !f.custody.resultSaved) return corrupt(); // no pending effect, sealed stage
  const resultF = fOfRetained(f.result);
  if (saved.prepared !== null) {
    const have = decodeExact(saved.prepared, parsePrepared, 8 * KIB);
    if (!preparedMatches(have.value, chain, resultF)) return corrupt();
    return have; // immutable retained row: no port call, no write, no allocation
  }
  const out = await ports.preparePublication(tx, ctx, exactResult);
  if (out.status !== 'ok') return corrupt();
  const made = decodeExact(out.value, parsePrepared, 8 * KIB);
  if (!preparedMatches(made.value, chain, resultF)) return corrupt();
  return made;
}

export type PrepareDeps = Omit<ResultDeps, 'ports' | 'store'> & {
  readonly ports: Pick<ComponentPorts, 'authenticateOrigin' | 'assertContext' | 'preparePublication'>;
  readonly store: PrepareStore;
};
export type PrepareRefusal = CompleteRefusal | 'no-result' | 'not-result-ready' | 'recovery-slot-reserved';
export type PrepareResult =
  | { readonly status: 'prepared'; readonly prepared: Encoded<Prepared> }
  | { readonly status: 'refused'; readonly reason: PrepareRefusal }
  | { readonly status: 'rolled-back'; readonly failure: CampaignAuthorityFailure['code'] | 'database' }
  | { readonly status: 'commit-unknown' };
const refusedP = (reason: PrepareRefusal): { readonly status: 'refused'; readonly reason: PrepareRefusal } => ({ status: 'refused', reason });
export type PrepareSubject = { readonly scope: Scope; readonly binding: Parameters<WriteSession['mint']>[0] };

/**
 * Ordinary preparation wrapper (own managed withWrite): authenticate the original execution child FIRST, then C+U,
 * current original grants (matching mounts), no obstruction / terminal fence / reserved recovery slot or outstanding
 * permit, exact result-ready subject under the ordered locks; then the locked helper. A retained Prepared is read
 * back only after the same fresh gate: a retained read is NOT publication permission. Never changes phase or version.
 */
export async function preparePublication(deps: PrepareDeps, origin: unknown, subject: PrepareSubject, deadline: Deadline): Promise<PrepareResult> {
  const scope = subject.scope;
  const registered = deps.ports.authenticateOrigin(origin, scope[2], 'preparePublication');
  if (registered === null) return refused('unauthenticated');
  if (!rolesOk(registered.role)) return refused('origin-role');
  if (!sameScope(registered.scope, scope)) return refused('origin-mismatch');
  try {
    return await write(deps as unknown as ResultDeps)(deps.db, 'campaign-authority.prepare-publication', deadline, async (session): Promise<PrepareResult> => {
      const ctx = session.mint(subject.binding, 'preparePublication', scope, null);
      if (!deps.ports.assertContext(session.tx, ctx, 'preparePublication', scope)) return refused('context');
      const locked = await lockInOrder(deps as unknown as ResultDeps, session.tx, scope);
      if ('status' in locked) return locked;
      const { facts } = locked;
      const s = facts.custody;
      if (facts.result === null || facts.body === null || facts.seal === null) return refusedP('no-result');
      if (s.phase !== 'result-ready' || s.stageOpen || !s.resultSaved) return refusedP('not-result-ready');
      if (s.obstruction !== null) return refused('obstructed');
      if (s.fenceEventF !== null) return refused('fenced');
      if (s.permitOutstanding || s.slots.some((slot) => slot === 'reserved')) return refusedP('recovery-slot-reserved');
      if (!locked.writeAllowed || !rightsC(s.rights)) return refused('rights');
      if (locked.mounts !== 'matching') return refused('mounts');
      if (s.bind === null || s.bind.disposition !== 'bound' || !s.runInstalled || facts.runId === null) return refused('not-bound');
      if (!effectEligible(facts)) return refused('effect-not-eligible');
      const exact = decodeExact(facts.result, parseResult, 4 * KIB);
      const prepared = await deps.store.loadPrepared(session.tx, scope);
      const out = await preparePublicationLocked(deps.ports, session.tx, ctx, exact, { facts, prepared });
      return { status: 'prepared', prepared: out };
    });
  } catch (error) {
    return classifyThrown(error) as PrepareResult;
  }
}

export type AdoptedPassage = {
  readonly adoption: Encoded<Adoption>;
  readonly handle: Handle;
  readonly title: string;
  readonly body: Body[12];
  readonly v: V;
  readonly factRef: FactRef | null;
};

/**
 * Closed caller-transaction adoption (called by publish, Change 13). Verifies the live context and the exact
 * Prepared against the saved Result/Body/Seal, calls the port once (same tx, no nested commit) and verifies the
 * returned Adoption (V, D, Handle, plan, fact ref) before returning the exact selected passage. Installs nothing itself.
 */
export async function adoptPrepared(ports: AdoptPorts, tx: Tx, ctx: TxContext, result: Encoded<ResultTuple>, prepared: Encoded<PreparedTuple>, saved: { readonly body: Encoded<Body>; readonly seal: Encoded<Seal> }): Promise<AdoptedPassage> {
  const scope = result.value[1];
  if (!ports.assertContext(tx, ctx, 'publish', scope)) return fail('refused-shape');
  const p = prepared.value;
  const r = result.value;
  const b = saved.body.value;
  const resultF: F = [p[2][0], result.sha256];
  if (!preparedMatches(p, { body: saved.body, seal: saved.seal, result }, resultF) || p[2][1] !== result.sha256) return fail('refused-shape');
  if (b[3][1][0] !== p[7][1][0] || !sameScope(b[1], scope) || b[5] !== r[3]) return fail('refused-shape');
  const out = await ports.adoptPrepared(tx, ctx, result, prepared);
  if (out.status !== 'ok') return corrupt();
  const adoption = decodeExact(out.value, parseAdoption, 8 * KIB);
  const a = adoption.value;
  const handle = a[7];
  if (
    !sameScope(a[1], scope) || !sameF(a[2], resultF) || a[3][1] !== prepared.sha256 || a[4] !== p[8] || !same(a[5], p[7]) || !same(a[6], p[12]) ||
    handle[1] !== p[7][0][0] || handle[2] !== p[9] || handle[3] !== p[10] || handle[4] !== p[11] || !same(handle[5], p[12]) ||
    !sameF(a[8], p[14]) || !same(a[9], p[13])
  ) return corrupt();
  return { adoption, handle, title: b[12][0], body: b[12], v: p[7], factRef: p[13] };
}
