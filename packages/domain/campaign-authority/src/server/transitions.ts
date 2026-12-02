import type { Transaction } from '@offscreen/db';
import type { Sha256, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { precheckHeadroom } from './bounds.js';
import type { SlotStatus } from './bounds.js';
import { decodeExact, encodeExact } from './codec.js';
import type { Encoded, Exact } from './codec.js';
import { CampaignAuthorityFailure } from './errors.js';
import type { ActionContext, AuthorityAction, ComponentPorts, OriginRole, TxContext } from './ports.js';
import { casOperationTransition, isLegalTransition } from './rows.js';
import type { CasOutcome, Disposition, OperationTransition, Phase } from './rows.js';
import { parseBind, parseMark, parseStart } from './tuples.js';
import type { Bind, EventKind, Event, F, Mark, Scope, Start } from './tuples.js';

// Guarded phase transitions (D04-E1-10.T02; CUSTODY 4.1 ordering, 4.3 mark classification).
// Order for every action: (1) authenticate the original origin and context, (2) compare immutable prior
// receipt/evidence (exact replay = no write, differing bytes = conflict), (3) only then the fresh predicate
// (exhaustive C/U/E matrix as DATA), (4) CAS through rows.casOperationTransition with exact expected
// version/phase/obstruction, same-tx event + mark + version (+ campaign view version). Evidence storage is an
// injected EvidenceStore (implemented by the test fixture composition); this module owns no SQL beyond the
// operation CAS it delegates to rows.ts. Actual SQL is source-reviewed only.

const KIB = 1024;
type Tx = Transaction;

/* ------------------------------------------------------------------------------------- injected seams */

export type EffectState = 'none' | 'reserved' | 'dispatched' | 'settled' | 'closed-undispatched';

/** C inputs, read by the store under the original locks (never caller assertions). */
export type RightsFacts = {
  readonly activeAssociated: boolean; // associated active operation (or exact original unassociated opening)
  readonly exactBinding: boolean; // exact base/view/grants/capture
  readonly writeEpochCurrent: boolean; // current positive effective write authority with the original epoch
  readonly deadlinePositive: boolean; // positive monotonic and wall deadline
};

/** Retained custody facts read under the original locks. */
export type CustodyState = {
  readonly scope: Scope;
  readonly campaignId: UUID | null;
  readonly stageId: UUID | null;
  readonly setupOrCaptureSha: Sha256;
  readonly phase: Phase;
  readonly obstruction: Disposition['obstruction'];
  readonly reason: string | null;
  readonly version: number;
  readonly lastMark: Encoded<Mark> | null;
  readonly start: Encoded<Start> | null;
  readonly bind: { readonly encoded: Encoded<Bind>; readonly disposition: 'bound' | 'late' } | null;
  readonly runInstalled: boolean;
  readonly effectState: EffectState;
  readonly resultSaved: boolean;
  readonly stageOpen: boolean;
  readonly fenceEventF: F | null; // immutable terminal event pair on fx_custody
  readonly permitOutstanding: boolean;
  readonly eventsUsed: number;
  readonly slots: readonly [SlotStatus | null, SlotStatus | null];
  readonly rights: RightsFacts;
};

/** Opaque classified event produced by the fixture's closed classifier (test fixture classifyEvent). */
export type ClassifiedEventLike = { readonly event: Encoded<Event>; readonly eventF: F; readonly kind: EventKind };

export type StoreOutcome<T> = { readonly status: 'stored' | 'replayed'; readonly record: T } | { readonly status: 'conflict' };

export interface EvidenceStore {
  /** Lock and read exact retained custody (operation row + fx_custody) in FIXTURE section 3 order. */
  load(tx: Tx, scope: Scope): Promise<CustodyState>;
  storeStart(tx: Tx, p: { readonly scope: Scope; readonly captureSha: Sha256; readonly stageId: UUID; readonly start: Exact }): Promise<StoreOutcome<Encoded<Start>>>;
  storeBind(tx: Tx, p: { readonly scope: Scope; readonly stageId: UUID; readonly bind: Exact }): Promise<StoreOutcome<Encoded<Bind>>>;
  storeLateBind(tx: Tx, p: { readonly scope: Scope; readonly stageId: UUID; readonly bind: Exact }): Promise<StoreOutcome<Encoded<Bind>>>;
  /** Classify the `bound` event for this exact Bind (hypothetical retained bind), before any write. */
  classifyBound(state: CustodyState, bind: Encoded<Bind>, eventId: UUID): ClassifiedEventLike;
  /** True if an event with this identity is already retained; `sameBytes` compares canonical + digest. */
  findEvent(tx: Tx, scope: Scope, eventId: UUID): Promise<{ readonly sameBytes: (e: Encoded<Event>) => boolean } | null>;
  appendEvent(tx: Tx, c: ClassifiedEventLike): Promise<StoreOutcome<unknown>>;
  storeTerminalEvent(tx: Tx, c: ClassifiedEventLike): Promise<StoreOutcome<unknown>>;
  /** Version-only CAS for the first terminal fence that retains the existing disposition (rows CAS refuses equal edges). */
  casRetainWithFence(tx: Tx, t: { readonly operationId: string; readonly ownerId: string; readonly expectedVersion: number; readonly expected: Disposition; readonly lastMark: Exact; readonly updatedAt: Date }): Promise<CasOutcome>;
  /** Increment the associated campaign view version once, same tx; false if the exact expected version moved. */
  bumpCampaignView(tx: Tx, campaignId: UUID): Promise<boolean>;
}

export type TransitionDeps = {
  readonly ports: Pick<ComponentPorts, 'authenticateOrigin' | 'assertContext'>;
  readonly evidence: EvidenceStore;
  readonly cas?: (tx: Tx, t: OperationTransition) => Promise<CasOutcome>;
  readonly now?: () => Date;
};

/* ----------------------------------------------------------------------------------------- results */

export type RefusalReason =
  | 'unauthenticated' | 'origin-role' | 'context' | 'shape' | 'no-start' | 'bind-mismatch' | 'not-fresh' | 'phase'
  | 'obstructed' | 'fenced' | 'permit-outstanding' | 'rights' | 'stage-closed' | 'stale' | 'stale-nonlatest' | 'terminal'
  | 'headroom' | 'not-general-mark' | 'illegal-edge' | 'no-pending-effect' | 'pending-effect' | 'unresolved-effect'
  | 'saved-result' | 'fence-absent' | 'fence-present' | 'wrong-phase' | 'version-exhausted' | 'bad-patch';

export type Refused = { readonly status: 'refused'; readonly reason: RefusalReason; readonly lateOnly?: true };
export type Conflict = { readonly status: 'conflict' };
export type Replay<T> = { readonly status: 'replay'; readonly record: T };
export type StartResult = { readonly status: 'started'; readonly start: Encoded<Start> } | Replay<Encoded<Start>> | Conflict | Refused;
export type BindResult = { readonly status: 'bound'; readonly version: number } | Replay<Encoded<Bind>> | Conflict | Refused;
export type LateBindResult = { readonly status: 'late-recorded' } | Replay<Encoded<Bind>> | Conflict | Refused;
export type MarkResult = { readonly status: 'marked'; readonly version: number; readonly mark: Encoded<Mark> } | Replay<Encoded<Mark>> | Conflict | Refused;

const refused = (reason: RefusalReason, lateOnly?: true): Refused => (lateOnly ? { status: 'refused', reason, lateOnly } : { status: 'refused', reason });
const sameExact = (a: Exact, b: Exact): boolean => a.canonical === b.canonical && a.sha256 === b.sha256;
const sameF = (a: F, b: F): boolean => a[0] === b[0] && a[1] === b[1];
const dispositionOf = (s: CustodyState): Disposition => ({ phase: s.phase, obstruction: s.obstruction, reason: s.reason });
const isTerminalPhase = (p: Phase): boolean => p === 'published' || p === 'rejected';
const isPending = (e: EffectState): boolean => e === 'reserved' || e === 'dispatched';

/* ------------------------------------------------------------- eligibility matrix (C/U/E as DATA) */

export const PHASES = ['opening-preparing', 'admitted', 'running', 'result-ready', 'published', 'rejected'] as const;
export const OBSTRUCTION_STATES = [null, 'held', 'uncertain'] as const;
export const MATRIX_ACTIONS = ['reserveStart', 'bind', 'recordLateBind'] as const;
export type MatrixAction = (typeof MATRIX_ACTIONS)[number];
export type Verdict = 'fresh' | 'late-only' | 'refused';
export type MatrixRow = {
  readonly action: MatrixAction;
  readonly phase: Phase;
  readonly obstruction: Disposition['obstruction'];
  readonly fence: boolean;
  readonly permit: boolean;
  readonly verdict: Verdict;
  readonly reason: RefusalReason | null;
};

/** Declarative rule per action: required class and the only phase in which it may be fresh. */
export const ACTION_RULES: Readonly<Record<MatrixAction, { readonly cls: 'C+U' | 'E'; readonly phase: Phase }>> = Object.freeze({
  reserveStart: Object.freeze({ cls: 'C+U' as const, phase: 'admitted' as Phase }),
  bind: Object.freeze({ cls: 'C+U' as const, phase: 'admitted' as Phase }),
  recordLateBind: Object.freeze({ cls: 'E' as const, phase: 'admitted' as Phase }),
});

function evaluateRow(action: MatrixAction, phase: Phase, obstruction: Disposition['obstruction'], fence: boolean, permit: boolean): Pick<MatrixRow, 'verdict' | 'reason'> {
  const rule = ACTION_RULES[action];
  if (isTerminalPhase(phase)) return { verdict: 'refused', reason: 'terminal' };
  if (phase !== rule.phase) return { verdict: 'refused', reason: 'wrong-phase' };
  if (rule.cls === 'E') return { verdict: 'fresh', reason: null }; // evidence-only: obstruction/fence/permit irrelevant
  const reason: RefusalReason | null = obstruction !== null ? 'obstructed' : fence ? 'fenced' : permit ? 'permit-outstanding' : null;
  if (reason === null) return { verdict: 'fresh', reason: null };
  return { verdict: action === 'bind' ? 'late-only' : 'refused', reason };
}

function buildMatrix(): readonly MatrixRow[] {
  const rows: MatrixRow[] = [];
  for (const action of MATRIX_ACTIONS) for (const phase of PHASES) for (const obstruction of OBSTRUCTION_STATES)
    for (const fence of [false, true]) for (const permit of [false, true]) {
      rows.push(Object.freeze({ action, phase, obstruction, fence, permit, ...evaluateRow(action, phase, obstruction, fence, permit) }));
    }
  return Object.freeze(rows);
}
/** Exhaustive: 3 actions x 6 phases x 3 obstruction states x fence x permit = 216 rows. */
export const ELIGIBILITY_MATRIX: readonly MatrixRow[] = buildMatrix();

const MATRIX_INDEX: ReadonlyMap<string, MatrixRow> = new Map(ELIGIBILITY_MATRIX.map((r) => [`${r.action}|${r.phase}|${r.obstruction ?? '-'}|${r.fence}|${r.permit}`, r]));

export function eligibility(action: MatrixAction, s: Pick<CustodyState, 'phase' | 'obstruction' | 'fenceEventF' | 'permitOutstanding'>): MatrixRow {
  const row = MATRIX_INDEX.get(`${action}|${s.phase}|${s.obstruction ?? '-'}|${s.fenceEventF !== null}|${s.permitOutstanding}`);
  if (row === undefined) throw new CampaignAuthorityFailure('corrupt-retained');
  return row;
}

/** C: associated active operation, exact binding, current positive write authority with original epoch, positive deadline. */
export const rightsC = (r: RightsFacts): boolean => r.activeAssociated && r.exactBinding && r.writeEpochCurrent && r.deadlinePositive;

/* ---------------------------------------------------------------------------- pure decision functions */

export type StartDecision = { readonly kind: 'replay' | 'conflict' | 'fresh' } | { readonly kind: 'refused'; readonly reason: RefusalReason };
export function decideStart(s: CustodyState, requested: Exact): StartDecision {
  if (s.start !== null) return { kind: sameExact(s.start, requested) ? 'replay' : 'conflict' }; // before fresh eligibility
  const row = eligibility('reserveStart', s);
  if (row.verdict !== 'fresh') return { kind: 'refused', reason: row.reason ?? 'not-fresh' };
  if (!rightsC(s.rights)) return { kind: 'refused', reason: 'rights' };
  if (!s.stageOpen) return { kind: 'refused', reason: 'stage-closed' };
  if (s.bind !== null || s.runInstalled || s.effectState !== 'none') return { kind: 'refused', reason: 'not-fresh' };
  return { kind: 'fresh' };
}

export type BindDecision = { readonly kind: 'replay' | 'conflict' | 'fresh' } | { readonly kind: 'refused'; readonly reason: RefusalReason; readonly lateOnly: boolean };
export function decideBind(s: CustodyState, requested: Exact, expectedVersion: number): BindDecision {
  if (s.bind !== null) return { kind: sameExact(s.bind.encoded, requested) ? 'replay' : 'conflict' };
  if (s.start === null) return { kind: 'refused', reason: 'no-start', lateOnly: false };
  const row = eligibility('bind', s);
  const lateOnly = !isTerminalPhase(s.phase);
  if (row.verdict !== 'fresh') return { kind: 'refused', reason: row.reason ?? 'not-fresh', lateOnly: row.verdict === 'late-only' };
  if (!rightsC(s.rights)) return { kind: 'refused', reason: 'rights', lateOnly };
  if (!s.stageOpen) return { kind: 'refused', reason: 'stage-closed', lateOnly };
  if (s.runInstalled || s.effectState !== 'none') return { kind: 'refused', reason: 'not-fresh', lateOnly };
  if (expectedVersion !== s.version) return { kind: 'refused', reason: 'stale', lateOnly };
  return { kind: 'fresh' };
}

export type LateBindDecision = { readonly kind: 'replay' | 'conflict' | 'fresh' } | { readonly kind: 'refused'; readonly reason: RefusalReason };
export function decideLateBind(s: CustodyState, requested: Exact): LateBindDecision {
  if (s.bind !== null) return { kind: sameExact(s.bind.encoded, requested) ? 'replay' : 'conflict' };
  if (s.start === null) return { kind: 'refused', reason: 'no-start' };
  const row = eligibility('recordLateBind', s);
  if (row.verdict !== 'fresh') return { kind: 'refused', reason: row.reason ?? 'not-fresh' };
  if (s.runInstalled) return { kind: 'refused', reason: 'not-fresh' };
  return { kind: 'fresh' };
}

/* ---------------------------------------------------------------- classified event table (mark edges) */

export type MarkRule = {
  readonly kind: EventKind;
  readonly general: boolean; // false: bound/completed are same-tx custody transitions, not mark entrypoints
  readonly rights: 'E' | 'W-unless-pending'; // W: safe hold needs current original write epoch and grants
  readonly phases: readonly Phase[] | null; // null: any nonterminal phase
};
const NONTERMINAL: readonly Phase[] = ['opening-preparing', 'admitted', 'running', 'result-ready'];
const POST_ADMISSION: readonly Phase[] = ['admitted', 'running', 'result-ready'];
const rule = (kind: EventKind, rights: MarkRule['rights'], phases: readonly Phase[] | null, general = true): MarkRule => Object.freeze({ kind, general, rights, phases });
export const MARK_EVENT_TABLE: readonly MarkRule[] = Object.freeze([
  rule('bound', 'E', ['admitted'], false),
  rule('completed', 'E', ['running'], false),
  rule('authority-revoked', 'E', null),
  rule('capacity', 'W-unless-pending', null),
  rule('deadline', 'W-unless-pending', null),
  rule('preparation-unavailable', 'W-unless-pending', ['opening-preparing']),
  rule('execution-unavailable', 'W-unless-pending', ['admitted', 'running']),
  rule('publication-unavailable', 'W-unless-pending', ['result-ready']),
  rule('effect-unsettled', 'E', POST_ADMISSION),
  rule('custody-conflict', 'E', null),
  rule('observation-unavailable', 'E', null),
  rule('terminal', 'E', POST_ADMISSION),
  rule('terminal-reconciled', 'E', POST_ADMISSION),
  rule('invalid-result', 'E', POST_ADMISSION),
  rule('unsupported-input', 'E', ['opening-preparing']),
  rule('authority-denied', 'E', ['opening-preparing']),
]);

export type MarkEdge =
  | { readonly ok: true; readonly to: Disposition; readonly firstFence: boolean; readonly retain: boolean }
  | { readonly ok: false; readonly reason: RefusalReason };
const no = (reason: RefusalReason): MarkEdge => ({ ok: false, reason });

/**
 * Pure: map (event kind, retained custody) to the one enumerated edge, or a refusal. Never a general phase
 * setter: the target is derived from the kind and retained facts and then checked with rows.isLegalTransition
 * (same-phase held->uncertain legal, uncertain->held, reason churn, clearing and resurrection illegal).
 */
export function decideMarkEdge(kind: EventKind, s: CustodyState): MarkEdge {
  const r = MARK_EVENT_TABLE.find((x) => x.kind === kind);
  if (r === undefined) return no('shape');
  if (!r.general) return no('not-general-mark');
  if (isTerminalPhase(s.phase)) return no('terminal');
  if (r.phases !== null && !r.phases.includes(s.phase)) return no('wrong-phase');
  const from = dispositionOf(s);
  const pending = isPending(s.effectState);
  if (r.rights === 'W-unless-pending' && !pending && !(s.rights.writeEpochCurrent && s.rights.exactBinding)) return no('rights');
  const stay = (obstruction: Disposition['obstruction'], reason: string | null, phase: Phase = s.phase): Disposition => ({ phase, obstruction, reason });
  const unsettled = stay('uncertain', 'effect-unsettled'); // pending invocation forbids a safe hold
  let to: Disposition;
  let firstFence = false;
  let retain = false;
  switch (kind) {
    case 'authority-revoked': case 'capacity': case 'deadline':
    case 'preparation-unavailable': case 'execution-unavailable': case 'publication-unavailable':
      to = pending ? unsettled : stay('held', kind);
      break;
    case 'effect-unsettled':
      if (!pending) return no('no-pending-effect');
      to = unsettled;
      break;
    case 'custody-conflict': case 'observation-unavailable':
      to = stay('uncertain', kind);
      break;
    case 'terminal':
      if (s.fenceEventF !== null) return no('fence-present');
      firstFence = true;
      if (pending) { to = s.obstruction === 'uncertain' ? from : unsettled; retain = s.obstruction === 'uncertain'; }
      else if (!s.resultSaved) to = stay(null, 'execution-rejected', 'rejected');
      else if (s.obstruction === null) to = stay('held', 'execution-unavailable');
      else { to = from; retain = true; }
      break;
    case 'terminal-reconciled':
      if (s.fenceEventF === null) return no('fence-absent');
      if (s.resultSaved) return no('saved-result');
      if (isPending(s.effectState)) return no('unresolved-effect');
      to = stay(null, 'execution-rejected', 'rejected');
      break;
    case 'invalid-result': case 'unsupported-input': case 'authority-denied':
      if (pending) return no('pending-effect');
      to = stay(null, kind, 'rejected');
      break;
    default:
      return no('shape');
  }
  if (retain) {
    // First terminal fence that keeps the existing obstruction: a version-only mark (same phase AND reason is not a new disposition otherwise).
    return { ok: true, to, firstFence, retain };
  }
  if (!isLegalTransition(from, to)) return no('illegal-edge');
  return { ok: true, to, firstFence, retain };
}

/* --------------------------------------------------------------------------------------- authentication */

const ROLES: Readonly<Record<'reserveStart' | 'bind' | 'recordLateBind' | 'mark', readonly OriginRole[]>> = Object.freeze({
  reserveStart: ['driver'],
  bind: ['original-execution-child'],
  recordLateBind: ['original-execution-child', 'parent-observer'],
  mark: ['parent-observer'],
});

type Common = { readonly origin: unknown; readonly ctx: TxContext; readonly scope: Scope };

/** Step 1: authenticate the original origin per role/action and exact scope, then the server-minted context. Before any replay or CAS. */
function authenticate(deps: TransitionDeps, tx: Tx, action: keyof typeof ROLES, c: Common): Refused | null {
  const registered = deps.ports.authenticateOrigin(c.origin, c.scope[2], action as AuthorityAction);
  if (registered === null) return refused('unauthenticated');
  if (!ROLES[action].includes(registered.role)) return refused('origin-role');
  if (registered.scope.length !== c.scope.length || registered.scope.some((v, i) => v !== c.scope[i])) return refused('origin-role');
  if (!deps.ports.assertContext(tx, c.ctx, action as AuthorityAction, c.scope)) return refused('context');
  return null;
}

function decodeOr<T>(pair: Exact, parser: Parameters<typeof decodeExact<T>>[1], max: number): Encoded<T> | Refused {
  try { return decodeExact(pair, parser, max); } catch (error) {
    if (error instanceof CampaignAuthorityFailure && error.code !== 'corrupt-retained') return refused('shape');
    throw error;
  }
}
const isRefused = (v: unknown): v is Refused => typeof v === 'object' && v !== null && (v as { status?: unknown }).status === 'refused';

function headroomOk(s: CustodyState): boolean {
  try { precheckHeadroom({ eventsUsed: s.eventsUsed, eventsNeeded: 1, slots: s.slots, needNewSlot: false }); return true; } catch (error) {
    if (error instanceof CampaignAuthorityFailure && error.code === 'over-cap') return false;
    throw error;
  }
}

/* ------------------------------------------------------------------------------------------ reserveStart */

export async function reserveStart(
  deps: TransitionDeps, tx: Tx,
  input: Common & { readonly captureSha: Sha256; readonly stageId: UUID; readonly start: Exact },
): Promise<StartResult> {
  const auth = authenticate(deps, tx, 'reserveStart', input);
  if (auth !== null) return auth;
  const decoded = decodeOr<Start>(input.start, parseStart, 2 * KIB);
  if (isRefused(decoded)) return decoded;
  const v = decoded.value;
  if (v[1].some((x, i) => x !== input.scope[i]) || v[2] !== input.captureSha || v[3] !== input.stageId) return refused('shape');
  const state = await deps.evidence.load(tx, input.scope);
  const d = decideStart(state, input.start);
  if (d.kind === 'replay' && state.start !== null) return { status: 'replay', record: state.start }; // no state change, no capability
  if (d.kind === 'conflict') return { status: 'conflict' };
  if (d.kind === 'refused') return refused(d.reason);
  // IDs are caller-supplied and retained here; none generated on replay. Version/disposition unchanged by Start.
  const stored = await deps.evidence.storeStart(tx, { scope: input.scope, captureSha: input.captureSha, stageId: input.stageId, start: input.start });
  if (stored.status === 'conflict') return { status: 'conflict' };
  return stored.status === 'replayed' ? { status: 'replay', record: stored.record } : { status: 'started', start: stored.record };
}

/* ----------------------------------------------------------------------------------------------- bind */

function bindMatchesStart(b: Encoded<Bind>, s: CustodyState): boolean {
  if (s.start === null) return false;
  const st = s.start.value;
  const startF: F = [st[4], s.start.sha256];
  const v = b.value;
  return v[1].every((x, i) => x === s.scope[i]) && v[2] === st[3] && sameF(v[3], startF) && v[4] === st[5] && v[5] === st[6];
}

export async function bind(
  deps: TransitionDeps, tx: Tx,
  input: Common & { readonly stageId: UUID; readonly bind: Exact; readonly expectedVersion: number; readonly eventId: UUID },
): Promise<BindResult> {
  const auth = authenticate(deps, tx, 'bind', input);
  if (auth !== null) return auth;
  const decoded = decodeOr<Bind>(input.bind, parseBind, 2 * KIB);
  if (isRefused(decoded)) return decoded;
  const state = await deps.evidence.load(tx, input.scope);
  const d = decideBind(state, input.bind, input.expectedVersion);
  if (d.kind === 'replay' && state.bind !== null) return { status: 'replay', record: state.bind.encoded };
  if (d.kind === 'conflict') return { status: 'conflict' };
  if (d.kind === 'refused') return refused(d.reason, d.lateOnly ? true : undefined);
  if (!bindMatchesStart(decoded, state)) return refused('bind-mismatch', true);
  if (!headroomOk(state)) return refused('headroom', true);
  const event = deps.evidence.classifyBound(state, decoded, input.eventId);
  const mark = encodeExact(['narrative.fixture-mark.v1', input.scope, state.setupOrCaptureSha, input.stageId, event.eventF, 'bound', null], parseMark, 4 * KIB);
  const cas = deps.cas ?? casOperationTransition;
  const to: Disposition = { phase: 'running', obstruction: null, reason: null };
  // CAS first: a loser (hold/terminal/revocation won) gets typed stale with no evidence written.
  const out = await cas(tx, {
    operationId: input.scope[2], ownerId: input.scope[0], expectedVersion: state.version, expected: dispositionOf(state), to,
    updatedAt: (deps.now ?? (() => new Date()))(), lastMark: mark,
  });
  if (out.status === 'stale') return refused('stale', true);
  if (out.status === 'refused') return refused(out.reason === 'illegal-edge' ? 'illegal-edge' : out.reason === 'bad-patch' ? 'bad-patch' : 'version-exhausted', true);
  // Same transaction: any failure below throws (typed) so the caller's transaction rolls the CAS back.
  const sb = await deps.evidence.storeBind(tx, { scope: input.scope, stageId: input.stageId, bind: input.bind });
  if (sb.status === 'conflict') throw new CampaignAuthorityFailure('corrupt-retained');
  const ev = await deps.evidence.appendEvent(tx, event);
  if (ev.status === 'conflict') throw new CampaignAuthorityFailure('corrupt-retained');
  if (state.campaignId !== null && !(await deps.evidence.bumpCampaignView(tx, state.campaignId))) throw new CampaignAuthorityFailure('corrupt-retained');
  return { status: 'bound', version: out.version };
}

/* ------------------------------------------------------------------------------------------ late bind */

/** Evidence only: stores the exact observation as `late`; run stays null; phase/obstruction/version unchanged. */
export async function recordLateBind(
  deps: TransitionDeps, tx: Tx,
  input: Common & { readonly stageId: UUID; readonly bind: Exact },
): Promise<LateBindResult> {
  const auth = authenticate(deps, tx, 'recordLateBind', input);
  if (auth !== null) return auth;
  const decoded = decodeOr<Bind>(input.bind, parseBind, 2 * KIB);
  if (isRefused(decoded)) return decoded;
  const state = await deps.evidence.load(tx, input.scope);
  const d = decideLateBind(state, input.bind);
  if (d.kind === 'replay' && state.bind !== null) return { status: 'replay', record: state.bind.encoded };
  if (d.kind === 'conflict') return { status: 'conflict' };
  if (d.kind === 'refused') return refused(d.reason);
  if (!bindMatchesStart(decoded, state)) return refused('bind-mismatch');
  const stored = await deps.evidence.storeLateBind(tx, { scope: input.scope, stageId: input.stageId, bind: input.bind });
  if (stored.status === 'conflict') return { status: 'conflict' };
  return stored.status === 'replayed' ? { status: 'replay', record: stored.record } : { status: 'late-recorded' };
}

/* ------------------------------------------------------------------------------------------------ mark */

export async function mark(
  deps: TransitionDeps, tx: Tx,
  input: Common & { readonly classified: ClassifiedEventLike; readonly expectedVersion: number },
): Promise<MarkResult> {
  const auth = authenticate(deps, tx, 'mark', input);
  if (auth !== null) return auth;
  const c = input.classified;
  const state = await deps.evidence.load(tx, input.scope);
  const sha = c.event.value[2];
  const stageId = c.event.value[3];
  // (2) latest-mark / prior-fence replay BEFORE CAS and fresh eligibility; exact replay even with a stale expectedVersion.
  const latest = state.lastMark;
  if (latest !== null && sameF(latest.value[4], c.eventF)) return { status: 'replay', record: latest };
  if (c.kind === 'terminal' && state.fenceEventF !== null && sameF(state.fenceEventF, c.eventF) && latest !== null && isTerminalPhase(state.phase)) {
    return { status: 'replay', record: latest }; // terminal event after published/rejected: acknowledge, no change
  }
  const prior = await deps.evidence.findEvent(tx, input.scope, c.event.value[4]);
  if (prior !== null) return prior.sameBytes(c.event) ? refused('stale-nonlatest') : { status: 'conflict' }; // once accepted but not latest
  // (3) fresh: edge from the classified table, then CAS.
  const edge = decideMarkEdge(c.kind, state);
  if (!edge.ok) return refused(edge.reason);
  if (input.expectedVersion !== state.version) return refused('stale');
  if (!headroomOk(state)) return refused('headroom');
  const m = encodeExact(['narrative.fixture-mark.v1', input.scope, sha, stageId, c.eventF, c.kind, edge.to.reason], parseMark, 4 * KIB);
  const updatedAt = (deps.now ?? (() => new Date()))();
  const base = { operationId: input.scope[2], ownerId: input.scope[0], expectedVersion: state.version, expected: dispositionOf(state), updatedAt, lastMark: m as Exact };
  const out = edge.retain
    ? await deps.evidence.casRetainWithFence(tx, base)
    : await (deps.cas ?? casOperationTransition)(tx, { ...base, to: edge.to });
  if (out.status === 'stale') return refused('stale');
  if (out.status === 'refused') return refused(out.reason === 'illegal-edge' ? 'illegal-edge' : out.reason === 'bad-patch' ? 'bad-patch' : 'version-exhausted');
  const ev = c.kind === 'terminal' ? await deps.evidence.storeTerminalEvent(tx, c) : await deps.evidence.appendEvent(tx, c);
  if (ev.status === 'conflict') throw new CampaignAuthorityFailure('corrupt-retained'); // under the op lock: rolls the tx back
  if (state.campaignId !== null && !(await deps.evidence.bumpCampaignView(tx, state.campaignId))) throw new CampaignAuthorityFailure('corrupt-retained');
  return { status: 'marked', version: out.version, mark: m };
}

export type { ActionContext };
