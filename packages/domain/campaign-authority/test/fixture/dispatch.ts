/* TEST-ONLY fixture effect evidence (D04-E1-11.T01; CUSTODY 4.1 rows reserveEffect/dispatchEffect/settleEffect/
   closeUndispatched/complete, 4.2 Invocation/Dispatch/Settlement + effect_state shapes). Persistence over an
   injected drizzle tx on fx_custody ONLY (no synthetic_effect table). The Dispatch row IS the whole synthetic
   effect: its deterministic observation text is computed from the retained plan inside the caller tx, with no
   callback, I/O or post-transaction work. No capability, authorization, clock or version CAS here (T02 owns them).
   SQL is source-reviewed only (no database in this proof). */
import { and, eq, sql } from 'drizzle-orm';
import type { Sha256, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { checkColumnOctets } from '../../dist/server/bounds.js';
import { decodeExact } from '../../dist/server/codec.js';
import type { Encoded, Exact } from '../../dist/server/codec.js';
import { fail } from '../../dist/server/errors.js';
import { parseBind, parseDispatch, parseInvocation, parsePlan, parseSettlement, parseStart } from '../../dist/server/tuples.js';
import type { Dispatch, F, Invocation, Member, Plan, Scope, Settlement } from '../../dist/server/tuples.js';
import type { CustodyRow, FixtureTx, StoreResult } from './evidence.js';
import { fxCustody } from './schema.js';

const KIB = 1024;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const sameExact = (a: Exact, b: Exact): boolean => a.canonical === b.canonical && a.sha256 === b.sha256;

/** The only observation text a Dispatch may carry (tuples.ts literal). */
export const DISPATCH_TEXT = 'Selected fixture plan observed' as const;

// ---------------------------------------------------------------------------------------------------------
// Pure deterministic inspection (the whole synthetic effect)
// ---------------------------------------------------------------------------------------------------------

/**
 * Bounded deterministic inspection of the selected immutable plan/member. Pure: same inputs, same text; no
 * clock, randomness, I/O or mutation. `member` must be null or one of the plan's own selected members
 * (continuity, local source member, or mounted pointer/source member); anything else refuses.
 */
export function inspectPlan(plan: Plan, member: Member | null): typeof DISPATCH_TEXT {
  if (plan[0] !== 'narrative.fixture-plan.v1') return fail('refused-shape');
  if (member !== null) {
    const src = plan[6];
    const own: (Member | null)[] = [plan[8]];
    if (src !== null) own.push(...(src[0] === 'local' ? [src[1]] : [src[1], src[3]]));
    if (!own.some((m) => m !== null && same(m, member))) return fail('refused-shape');
  }
  return DISPATCH_TEXT;
}

// ---------------------------------------------------------------------------------------------------------
// Row access under the original lock
// ---------------------------------------------------------------------------------------------------------

async function lockCustody(tx: FixtureTx, scope: Scope): Promise<CustodyRow> {
  const rows = await tx.select().from(fxCustody).where(eq(fxCustody.operationId, scope[2])).for('update');
  const row = rows[0];
  if (rows.length !== 1 || row === undefined) return fail('corrupt-retained');
  if (row.ownerId !== scope[0]) return fail('refused-shape');
  return row;
}

type Slot = { readonly id: string | null; readonly canonical: string | null; readonly sha: string | null };
function retained(slot: Slot): Exact | null {
  if (slot.id === null && slot.canonical === null && slot.sha === null) return null;
  if (slot.id === null || slot.canonical === null || slot.sha === null) return fail('corrupt-retained');
  return { canonical: slot.canonical, sha256: slot.sha as Sha256 };
}
const slots = {
  start: (r: CustodyRow): Slot => ({ id: r.startId, canonical: r.startCanonical, sha: r.startSha }),
  bind: (r: CustodyRow): Slot => ({ id: r.bindId, canonical: r.bindCanonical, sha: r.bindSha }),
  invocation: (r: CustodyRow): Slot => ({ id: r.invocationId, canonical: r.invocationCanonical, sha: r.invocationSha }),
  dispatch: (r: CustodyRow): Slot => ({ id: r.dispatchId, canonical: r.dispatchCanonical, sha: r.dispatchSha }),
  settlement: (r: CustodyRow): Slot => ({ id: r.settlementId, canonical: r.settlementCanonical, sha: r.settlementSha }),
};
const fOf = (id: string | null, sha: string | null): F => (id === null || sha === null ? fail('corrupt-retained') : [id as UUID, sha as Sha256]);
/** Exactly one affected row, else the lock invariant was lost: never silently succeed. */
function expectOneAffected(rows: readonly unknown[]): void {
  if (rows.length !== 1) fail('corrupt-retained');
}
function capBytes(e: Exact): void {
  checkColumnOctets(e.canonical, 4 * KIB); // fx_custody invocation/dispatch/settlement canonical <=4KiB
}
const noResultChain = (r: CustodyRow): boolean =>
  r.bodyId === null && r.sealId === null && r.resultId === null && r.preparedId === null && r.rec1PermitCanonical === null;

/** Retained plan from the custody row, exact bytes + digest (never a caller-supplied plan). */
function retainedPlan(row: CustodyRow): Encoded<Plan> {
  const p = decodeExact({ canonical: row.planCanonical, sha256: row.planSha as Sha256 }, parsePlan, 8 * KIB);
  if (p.value[3] !== row.stageId) return fail('corrupt-retained');
  return p;
}

// ---------------------------------------------------------------------------------------------------------
// reserveEffect: store Invocation, none -> reserved
// ---------------------------------------------------------------------------------------------------------

/**
 * Immutable Invocation bound to the exact retained scope/stage/capture/plan/Start/run/host. Requires bound Bind,
 * stage fence 0, no terminal fence and state none. Exact replay = no write; different bytes = conflict.
 */
export async function storeInvocation(
  tx: FixtureTx,
  p: { readonly scope: Scope; readonly invocation: Exact },
): Promise<StoreResult<Encoded<Invocation>>> {
  const dec = decodeExact(p.invocation, parseInvocation, 4 * KIB);
  const t = dec.value;
  if (!same(t[1], p.scope)) return fail('refused-shape');
  const row = await lockCustody(tx, p.scope);
  const have = retained(slots.invocation(row));
  if (have !== null) {
    if (!sameExact(have, dec)) return { status: 'conflict' };
    return { status: 'replayed', record: decodeExact(have, parseInvocation, 4 * KIB) };
  }
  const startPair = retained(slots.start(row));
  const bindPair = retained(slots.bind(row));
  if (startPair === null || bindPair === null || row.bindDisposition !== 'bound' || row.runId === null) return fail('refused-shape');
  const start = decodeExact(startPair, parseStart, 2 * KIB).value;
  const bind = decodeExact(bindPair, parseBind, 2 * KIB).value;
  const plan = retainedPlan(row);
  const startF: F = [start[4], startPair.sha256];
  if (
    t[2] !== plan.value[2] || t[3] !== row.stageId || t[4] !== row.runId || t[4] !== start[5] || t[4] !== bind[4] ||
    !same(t[5], startF) || !same(t[8], [row.planId, row.planSha]) || t[10] !== start[6]
  ) return fail('refused-shape');
  if (row.effectState !== 'none' || row.fence !== 0 || row.terminalEventId !== null || row.settlementId !== null || row.dispatchId !== null) return fail('refused-shape');
  capBytes(dec);
  const done = await tx
    .update(fxCustody)
    .set({ invocationId: t[6], invocationCanonical: dec.canonical, invocationSha: dec.sha256, effectState: 'reserved' })
    .where(and(eq(fxCustody.operationId, p.scope[2]), sql`${fxCustody.effectState} = 'none'`, sql`${fxCustody.invocationId} IS NULL`, sql`${fxCustody.terminalEventId} IS NULL`))
    .returning({ id: fxCustody.operationId });
  expectOneAffected(done);
  return { status: 'stored', record: dec };
}

// ---------------------------------------------------------------------------------------------------------
// dispatchEffect: Dispatch + reserved -> dispatched in one statement
// ---------------------------------------------------------------------------------------------------------

/**
 * Computes the deterministic observation from the retained plan (`inspectPlan`) inside the caller tx, builds the
 * Dispatch tuple from the retained Invocation, and writes Dispatch + state reserved->dispatched in ONE UPDATE
 * with exactly one affected row. `dispatchId` is supplied once by the caller (allocated under the locks).
 * Terminal fence present, wrong state or an unretained Invocation refuse; no Dispatch commits after terminal.
 */
export async function writeDispatch(
  tx: FixtureTx,
  p: { readonly scope: Scope; readonly dispatchId: UUID; readonly member: Member | null },
): Promise<StoreResult<Encoded<Dispatch>>> {
  const row = await lockCustody(tx, p.scope);
  const invPair = retained(slots.invocation(row));
  if (invPair === null) return fail('refused-shape');
  const inv = decodeExact(invPair, parseInvocation, 4 * KIB).value;
  const plan = retainedPlan(row);
  const text = inspectPlan(plan.value, p.member);
  const tuple: Dispatch = [
    'narrative.fixture-dispatch.v1', p.scope, inv[2], inv[3], inv[4], inv[5], fOf(row.invocationId, row.invocationSha), inv[8], p.dispatchId, inv[10], inv[11], text,
  ];
  const dec = decodeExact(
    { canonical: JSON.stringify(tuple), sha256: await sha(JSON.stringify(tuple)) },
    parseDispatch,
    4 * KIB,
  );
  const have = retained(slots.dispatch(row));
  if (have !== null) {
    if (!sameExact(have, dec)) return { status: 'conflict' };
    return { status: 'replayed', record: decodeExact(have, parseDispatch, 4 * KIB) };
  }
  if (row.effectState !== 'reserved' || row.settlementId !== null || row.terminalEventId !== null || row.fence !== 0) return fail('refused-shape');
  capBytes(dec);
  const done = await tx
    .update(fxCustody)
    .set({ dispatchId: p.dispatchId, dispatchCanonical: dec.canonical, dispatchSha: dec.sha256, effectState: 'dispatched' })
    .where(and(
      eq(fxCustody.operationId, p.scope[2]),
      sql`${fxCustody.effectState} = 'reserved'`,
      sql`${fxCustody.dispatchId} IS NULL`,
      sql`${fxCustody.settlementId} IS NULL`,
      sql`${fxCustody.terminalEventId} IS NULL`,
    ))
    .returning({ id: fxCustody.operationId });
  expectOneAffected(done);
  return { status: 'stored', record: dec };
}

async function sha(s: string): Promise<Sha256> {
  const { createHash } = await import('node:crypto');
  return createHash('sha256').update(s, 'utf8').digest('hex') as Sha256;
}

// ---------------------------------------------------------------------------------------------------------
// settleEffect (observed) and closeUndispatched
// ---------------------------------------------------------------------------------------------------------

/**
 * Observed Settlement: requires the exact committed Dispatch (bytes+digest) and Invocation; resultText equals
 * the Dispatch text, terminalF null; state dispatched->settled, fence 1. No Dispatch (reserved/none/closed) is
 * refused, never treated as observed. Allowed after terminal fence (evidence only).
 */
export async function storeObservedSettlement(
  tx: FixtureTx,
  p: { readonly scope: Scope; readonly settlement: Exact },
): Promise<StoreResult<Encoded<Settlement>>> {
  const dec = decodeExact(p.settlement, parseSettlement, 4 * KIB);
  const t = dec.value;
  if (!same(t[1], p.scope) || t[7] !== 'observed') return fail('refused-shape');
  const row = await lockCustody(tx, p.scope);
  const have = retained(slots.settlement(row));
  const dispPair = retained(slots.dispatch(row));
  if (dispPair === null) return fail('refused-shape'); // settlement without Dispatch
  if (have !== null) {
    if (row.settlementOutcome !== 'observed' || !sameExact(have, dec)) return { status: 'conflict' };
    return { status: 'replayed', record: decodeExact(have, parseSettlement, 4 * KIB) };
  }
  if (row.effectState !== 'dispatched' || row.fence !== 0) return fail('refused-shape');
  const inv = decodeExact(retained(slots.invocation(row)) ?? fail('corrupt-retained'), parseInvocation, 4 * KIB).value;
  const disp = decodeExact(dispPair, parseDispatch, 4 * KIB).value;
  if (
    t[2] !== inv[2] || t[3] !== inv[3] || t[4] !== inv[4] || !same(t[5], fOf(row.invocationId, row.invocationSha)) ||
    !same(t[8], fOf(row.dispatchId, row.dispatchSha)) || t[9] !== null || t[10] !== disp[11]
  ) return fail('refused-shape');
  capBytes(dec);
  const done = await tx
    .update(fxCustody)
    .set({ settlementId: t[6], settlementCanonical: dec.canonical, settlementSha: dec.sha256, settlementOutcome: 'observed', effectState: 'settled', fence: 1 })
    .where(and(eq(fxCustody.operationId, p.scope[2]), sql`${fxCustody.effectState} = 'dispatched'`, sql`${fxCustody.dispatchId} IS NOT NULL`, sql`${fxCustody.settlementId} IS NULL`))
    .returning({ id: fxCustody.operationId });
  expectOneAffected(done);
  return { status: 'stored', record: dec };
}

/**
 * Closed-undispatched evidence: requires the permanent terminal event, exact retained Invocation, state reserved
 * and NO Dispatch/Settlement under the locked primary read. One not-dispatched Settlement bound to terminalF and
 * Invocation F; state closed-undispatched, fence 0. A committed Dispatch (any state) can never close here.
 */
export async function storeUndispatchedClosure(
  tx: FixtureTx,
  p: { readonly scope: Scope; readonly settlement: Exact },
): Promise<StoreResult<Encoded<Settlement>>> {
  const dec = decodeExact(p.settlement, parseSettlement, 4 * KIB);
  const t = dec.value;
  if (!same(t[1], p.scope) || t[7] !== 'not-dispatched') return fail('refused-shape');
  const row = await lockCustody(tx, p.scope);
  if (row.dispatchId !== null || row.dispatchCanonical !== null || row.dispatchSha !== null) return fail('refused-shape'); // committed Dispatch forbids closure
  if (row.effectState === 'settled' || row.effectState === 'dispatched') return fail('refused-shape');
  const have = retained(slots.settlement(row));
  if (have !== null) {
    if (row.settlementOutcome !== 'not-dispatched' || !sameExact(have, dec)) return { status: 'conflict' };
    return { status: 'replayed', record: decodeExact(have, parseSettlement, 4 * KIB) };
  }
  if (row.effectState !== 'reserved' || row.fence !== 0 || row.terminalEventId === null || !noResultChain(row)) return fail('refused-shape');
  const inv = decodeExact(retained(slots.invocation(row)) ?? fail('corrupt-retained'), parseInvocation, 4 * KIB).value;
  const terminalF = fOf(row.terminalEventId, row.terminalEventSha);
  if (
    t[2] !== inv[2] || t[3] !== inv[3] || t[4] !== inv[4] || !same(t[5], fOf(row.invocationId, row.invocationSha)) ||
    t[8] !== null || !same(t[9], terminalF) || t[10] !== null
  ) return fail('refused-shape');
  capBytes(dec);
  const done = await tx
    .update(fxCustody)
    .set({ settlementId: t[6], settlementCanonical: dec.canonical, settlementSha: dec.sha256, settlementOutcome: 'not-dispatched', effectState: 'closed-undispatched', fence: 0 })
    .where(and(
      eq(fxCustody.operationId, p.scope[2]),
      sql`${fxCustody.effectState} = 'reserved'`,
      sql`${fxCustody.dispatchId} IS NULL`,
      sql`${fxCustody.settlementId} IS NULL`,
      sql`${fxCustody.terminalEventId} IS NOT NULL`,
    ))
    .returning({ id: fxCustody.operationId });
  expectOneAffected(done);
  return { status: 'stored', record: dec };
}

// ---------------------------------------------------------------------------------------------------------
// complete eligibility (pure)
// ---------------------------------------------------------------------------------------------------------

/**
 * No invocation at all, or state settled with an observed Settlement bound to the exact retained Invocation and
 * Dispatch (bytes+digest, text, fence 1). reserved, dispatched and closed-undispatched are never eligible.
 * Malformed retained evidence throws CampaignAuthorityFailure (fail closed).
 */
export function completionEligible(row: CustodyRow): boolean {
  if (row.effectState === 'none') {
    return row.invocationId === null && row.dispatchId === null && row.settlementId === null && row.fence === 0;
  }
  if (row.effectState !== 'settled' || row.fence !== 1 || row.settlementOutcome !== 'observed') return false;
  const inv = retained(slots.invocation(row));
  const disp = retained(slots.dispatch(row));
  const set = retained(slots.settlement(row));
  if (inv === null || disp === null || set === null) return false;
  decodeExact(inv, parseInvocation, 4 * KIB);
  const d = decodeExact(disp, parseDispatch, 4 * KIB).value;
  const s = decodeExact(set, parseSettlement, 4 * KIB).value;
  return s[7] === 'observed' && same(s[5], [row.invocationId, inv.sha256]) && same(s[8], [row.dispatchId, disp.sha256]) && s[9] === null && s[10] === d[11];
}
