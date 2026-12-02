/* TEST-ONLY fixture recovery slot persistence (D04-E1-13.T01; CUSTODY 4.4, CONSTRUCTION 4/4.1).
   Two fixed nullable slots (generation 1/2) per purpose: `opening-admit` on fx_opening, `publication` on
   fx_custody. Each slot holds the exact canonical permit + SHA, status reserved|consumed|retired and, only when
   retired, the exact canonical retirement + SHA. Persistence only over an injected FixtureTx: no clock (the caller
   supplies the SQL-clock-derived expiry, bound exactly), no capability, no authorization, no cleanup. There is no
   third slot, no overwrite of a retirement record and no time-only replacement; unknown, alive-child, lost-parent
   or crossed evidence is `held` and is never retired automatically. SQL is source-reviewed only (no database). */
import { sql } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import type { Sha256, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { checkColumnOctets } from '../../dist/server/bounds.js';
import { decodeExact } from '../../dist/server/codec.js';
import type { Encoded, Exact } from '../../dist/server/codec.js';
import { fail } from '../../dist/server/errors.js';
import { parsePermit, parseRetirement } from '../../dist/server/tuples.js';
import type { F, Permit, Purpose, Retirement, Scope } from '../../dist/server/tuples.js';
import type { FixtureTx, StoreResult } from './evidence.js';
import type { ExitReceipt } from './origin.js';
import { fxCustody, fxOpening } from './schema.js';

const KIB = 1024;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const sameExact = (a: Exact, b: Exact): boolean => a.canonical === b.canonical && a.sha256 === b.sha256;

export type SlotStatus = 'reserved' | 'consumed' | 'retired';
export type Slot = {
  readonly permit: Encoded<Permit>;
  readonly status: SlotStatus;
  readonly retirement: Encoded<Retirement> | null;
};
export type Slots = { readonly s1: Slot | null; readonly s2: Slot | null };
export type SlotState =
  | 'none' | 'reserved1' | 'consumed1' | 'retired1' | 'reserved2' | 'consumed2' | 'retired2' | 'held';

/** Parent-side observations that the pure classifier cannot see; any adverse value holds the slots. */
export type Observation = {
  readonly child?: 'reaped' | 'alive' | 'unknown';
  readonly parentEvidence?: 'retained' | 'lost';
  readonly crossed?: boolean;
};

/** Registry subject key bound into the child's launch binding: the exact subject F as `id:sha`. */
export const subjectKey = (f: F): string => `${f[0]}:${f[1]}`;

// ---------------------------------------------------------------------------------------------------------
// Pure classifier
// ---------------------------------------------------------------------------------------------------------

/**
 * Pure. Structural violations (generation 2 without a retired generation 1 carrying its retirement record,
 * retirement on a non-retired slot, wrong generation in a slot) and adverse observations (alive/unknown child,
 * lost parent evidence, crossed binding) are `held`: never cleaned or replaced automatically.
 */
export function slotState(slots: Slots, obs: Observation = {}): SlotState {
  if (obs.crossed === true || obs.parentEvidence === 'lost' || obs.child === 'alive' || obs.child === 'unknown') return 'held';
  const { s1, s2 } = slots;
  const ok = (s: Slot, gen: 1 | 2): boolean =>
    s.permit.value[7] === gen && ((s.status === 'retired') === (s.retirement !== null)) &&
    (s.retirement === null || (s.retirement.value[7] === gen && s.retirement.value[6][0] === s.permit.value[6] && s.retirement.value[6][1] === s.permit.sha256));
  if (s1 === null) return s2 === null ? 'none' : 'held';
  if (!ok(s1, 1)) return 'held';
  if (s2 === null) return s1.status === 'reserved' ? 'reserved1' : s1.status === 'consumed' ? 'consumed1' : 'retired1';
  if (s1.status !== 'retired' || !ok(s2, 2)) return 'held';
  return s2.status === 'reserved' ? 'reserved2' : s2.status === 'consumed' ? 'consumed2' : 'retired2';
}

/** Binding fields that must match between a permit, its slot, its retirement and the caller's expectation. */
export type PermitBinding = {
  readonly setupOrCaptureSha: Sha256;
  readonly stageId: UUID | null;
  readonly subjectF: F;
  readonly hostId: UUID;
  readonly expectedOperationVersion: number;
  /** Epoch ms computed by the caller from the SQL clock after locks; never cached or recomputed here. */
  readonly expiresEpochMs: number;
};

/** Pure reserve admissibility: returns the generation slot to write, 'replay', 'conflict', or refuses (throws). */
export function reserveDecision(slots: Slots, permit: Permit): 'write1' | 'write2' | 'replay' | 'conflict' {
  const st = slotState(slots);
  if (st === 'held') return fail('refused-shape');
  const gen = permit[7];
  const existing = gen === 1 ? slots.s1 : slots.s2;
  if (existing !== null) return same(existing.permit.value, permit) ? 'replay' : 'conflict';
  if (gen === 1) return st === 'none' ? 'write1' : fail('refused-shape');
  // generation 2 only after generation 1 is retired (retirement record retained); a third slot does not exist.
  if (st !== 'retired1') return fail('refused-shape');
  if (slots.s1 !== null && slots.s1.permit.value[6] === permit[6]) return fail('refused-shape'); // permit ids unique
  return 'write2';
}

// ---------------------------------------------------------------------------------------------------------
// Row access (single locked row per purpose)
// ---------------------------------------------------------------------------------------------------------

type Raw = Record<string, unknown>;
const tableOf = (purpose: Purpose) => (purpose === 'opening-admit' ? fxOpening : fxCustody);
const col = (n: string): SQL => sql`${sql.identifier(n)}`;
const gcol = (g: 1 | 2, f: 'permit_canonical' | 'permit_sha' | 'status' | 'retire_canonical' | 'retire_sha'): SQL => col(`rec${g}_${f}`);
const rowsOf = (r: unknown): Raw[] => (Array.isArray(r) ? (r as Raw[]) : ((r as { rows?: Raw[] }).rows ?? []));
function expectOneAffected(r: unknown): void {
  if (rowsOf(r).length !== 1) fail('corrupt-retained');
}
const str = (v: unknown): string | null => (typeof v === 'string' ? v : v === null || v === undefined ? null : fail('corrupt-retained'));

async function lockRow(tx: FixtureTx, purpose: Purpose, scope: Scope): Promise<Raw> {
  const t = tableOf(purpose);
  const r = rowsOf(
    await tx.execute(sql`SELECT * FROM ${t} WHERE ${col('operation_id')} = ${scope[2]} AND ${col('owner_id')} = ${scope[0]} FOR UPDATE`),
  );
  if (r.length !== 1 || r[0] === undefined) return fail('corrupt-retained');
  return r[0];
}

function decodeSlot(row: Raw, g: 1 | 2): Slot | null {
  const pc = str(row[`rec${g}_permit_canonical`]);
  const ps = str(row[`rec${g}_permit_sha`]);
  const st = str(row[`rec${g}_status`]);
  const rc = str(row[`rec${g}_retire_canonical`]);
  const rs = str(row[`rec${g}_retire_sha`]);
  if (pc === null && ps === null && st === null && rc === null && rs === null) return null;
  if (pc === null || ps === null || st === null) return fail('corrupt-retained');
  if (st !== 'reserved' && st !== 'consumed' && st !== 'retired') return fail('corrupt-retained');
  checkColumnOctets(pc, 4 * KIB);
  const permit = decodeExact({ canonical: pc, sha256: ps as Sha256 }, parsePermit, 4 * KIB);
  if ((rc === null) !== (rs === null) || (st === 'retired') !== (rc !== null)) return fail('corrupt-retained');
  let retirement: Encoded<Retirement> | null = null;
  if (rc !== null && rs !== null) {
    checkColumnOctets(rc, 4 * KIB);
    retirement = decodeExact({ canonical: rc, sha256: rs as Sha256 }, parseRetirement, 4 * KIB);
  }
  return { permit, status: st, retirement };
}

/** Decode both slots of the already-locked row, verifying every retained byte; corruption fails closed. */
export function decodeSlots(row: Raw): Slots {
  return { s1: decodeSlot(row, 1), s2: decodeSlot(row, 2) };
}

/** Read helper. `forUpdate` rows are locked by the writers below; this plain read does not lock. */
export async function loadSlots(tx: FixtureTx, purpose: Purpose, scope: Scope): Promise<Slots> {
  const t = tableOf(purpose);
  const r = rowsOf(await tx.execute(sql`SELECT * FROM ${t} WHERE ${col('operation_id')} = ${scope[2]} AND ${col('owner_id')} = ${scope[0]}`));
  if (r.length !== 1 || r[0] === undefined) return fail('corrupt-retained');
  return decodeSlots(r[0]);
}

/** Subject/setup/stage the locked primary row actually holds (crossed bindings refuse). */
function checkRowBinding(purpose: Purpose, row: Raw, permit: Permit): void {
  if (purpose === 'opening-admit') {
    if (row['setup_sha'] !== permit[3] || permit[4] !== null) return fail('refused-shape');
    if (row['prep_id'] !== permit[5][0] || row['prep_sha'] !== permit[5][1]) return fail('refused-shape');
  } else {
    if (permit[4] === null || row['stage_id'] !== permit[4]) return fail('refused-shape');
    if (row['result_id'] !== permit[5][0] || row['result_sha'] !== permit[5][1]) return fail('refused-shape');
  }
}

function checkPermitShape(purpose: Purpose, scope: Scope, p: Permit): void {
  if (p[1] !== purpose || !same(p[2], scope)) return fail('refused-shape');
}

// ---------------------------------------------------------------------------------------------------------
// reserve
// ---------------------------------------------------------------------------------------------------------

export type ReserveParams = { readonly permit: Exact; readonly bind: PermitBinding };

/**
 * Reserve generation 1 (both slots null) or generation 2 (generation 1 retired, its retirement retained). The
 * permit must equal the caller's exact binding (subject F, setup/capture SHA, stage, host, expected operation
 * version and the SQL-clock-derived expiry). Identical bytes replay; different bytes (including an expiry-only
 * change) conflict and are never replaced. A third slot cannot be expressed and is refused.
 */
export async function storePermitReserve(
  tx: FixtureTx,
  purpose: Purpose,
  scope: Scope,
  p: ReserveParams,
): Promise<StoreResult<Encoded<Permit>>> {
  const dec = decodeExact(p.permit, parsePermit, 4 * KIB);
  const t = dec.value;
  checkPermitShape(purpose, scope, t);
  const b = p.bind;
  if (
    t[3] !== b.setupOrCaptureSha || t[4] !== b.stageId || !same(t[5], b.subjectF) || t[8] !== b.hostId ||
    t[9] !== b.expectedOperationVersion || t[10] !== b.expiresEpochMs
  ) return fail('refused-shape');
  checkColumnOctets(dec.canonical, 4 * KIB);
  const row = await lockRow(tx, purpose, scope);
  checkRowBinding(purpose, row, t);
  const slots = decodeSlots(row);
  const d = reserveDecision(slots, t);
  if (d === 'conflict') return { status: 'conflict' };
  if (d === 'replay') return { status: 'replayed', record: dec };
  const g = d === 'write1' ? 1 : 2;
  const table = tableOf(purpose);
  const guard =
    g === 1
      ? sql`${gcol(1, 'permit_canonical')} IS NULL AND ${gcol(2, 'permit_canonical')} IS NULL`
      : sql`${gcol(1, 'status')} = 'retired' AND ${gcol(1, 'retire_canonical')} IS NOT NULL AND ${gcol(2, 'permit_canonical')} IS NULL`;
  const done = await tx.execute(sql`UPDATE ${table} SET ${gcol(g, 'permit_canonical')} = ${dec.canonical}, ${gcol(g, 'permit_sha')} = ${dec.sha256}, ${gcol(g, 'status')} = 'reserved'
    WHERE ${col('operation_id')} = ${scope[2]} AND ${col('owner_id')} = ${scope[0]} AND ${guard} RETURNING ${col('operation_id')}`);
  expectOneAffected(done);
  return { status: 'stored', record: dec };
}

// ---------------------------------------------------------------------------------------------------------
// consume
// ---------------------------------------------------------------------------------------------------------

export type ConsumeParams = {
  readonly permitF: F;
  readonly hostId: UUID;
  readonly subjectF: F;
  readonly generation: 1 | 2;
};

function latestSlot(slots: Slots, generation: 1 | 2): Slot {
  const s = generation === 1 ? slots.s1 : slots.s2;
  if (s === null) return fail('refused-shape');
  if (generation === 1 && slots.s2 !== null) return fail('refused-shape'); // only the latest generation may execute
  return s;
}

function crossed(s: Slot, purpose: Purpose, scope: Scope, permitF: F, hostId: UUID, subjectF: F, generation: 1 | 2): boolean {
  const t = s.permit.value;
  return !(
    t[1] === purpose && same(t[2], scope) && t[6] === permitF[0] && s.permit.sha256 === permitF[1] && t[8] === hostId &&
    same(t[5], subjectF) && t[7] === generation
  );
}

/**
 * Exactly-once reserved -> consumed on the latest generation. The caller does this in the same transaction as the
 * final admission/publication (never alone). Crossed permitF/host/subject/purpose/generation, a non-reserved slot
 * or a superseded generation refuse. Consumed carries no retirement record.
 */
export async function storePermitConsume(
  tx: FixtureTx,
  purpose: Purpose,
  scope: Scope,
  p: ConsumeParams,
): Promise<StoreResult<Encoded<Permit>>> {
  const row = await lockRow(tx, purpose, scope);
  const slots = decodeSlots(row);
  if (slotState(slots) === 'held') return fail('refused-shape');
  const s = latestSlot(slots, p.generation);
  if (crossed(s, purpose, scope, p.permitF, p.hostId, p.subjectF, p.generation)) return fail('refused-shape');
  if (s.status !== 'reserved') return fail('refused-shape');
  const g = p.generation;
  const done = await tx.execute(sql`UPDATE ${tableOf(purpose)} SET ${gcol(g, 'status')} = 'consumed'
    WHERE ${col('operation_id')} = ${scope[2]} AND ${col('owner_id')} = ${scope[0]} AND ${gcol(g, 'status')} = 'reserved'
    AND ${gcol(g, 'permit_sha')} = ${s.permit.sha256} AND ${gcol(g, 'retire_canonical')} IS NULL RETURNING ${col('operation_id')}`);
  expectOneAffected(done);
  return { status: 'stored', record: s.permit };
}

// ---------------------------------------------------------------------------------------------------------
// retire
// ---------------------------------------------------------------------------------------------------------

/** Primary outcome resolved by the caller under the original locks: nothing committed for this purpose. */
export type PrimaryResolution = { readonly resolved: true; readonly committed: false };

export type RetireParams = {
  readonly retirement: Exact;
  readonly exit: ExitReceipt; // exact parent-observed reaped record from the private registry
  readonly primary: PrimaryResolution;
};

/**
 * reserved -> retired with the exact retirement record. Requires the parent's exit receipt to match the slot's
 * host/operation/purpose/generation/subject and the retirement's exitReceiptId, and the primary state resolved as
 * uncommitted. A consumed slot (committed admission/publication) is never retired. The retirement record is
 * immutable: an identical replay is read-only; any other bytes conflict; reserving generation 2 never writes it.
 */
export async function storePermitRetire(
  tx: FixtureTx,
  purpose: Purpose,
  scope: Scope,
  p: RetireParams,
): Promise<StoreResult<Encoded<Retirement>>> {
  const dec = decodeExact(p.retirement, parseRetirement, 4 * KIB);
  const r = dec.value;
  if (r[1] !== purpose || !same(r[2], scope)) return fail('refused-shape');
  checkColumnOctets(dec.canonical, 4 * KIB);
  const g = r[7];
  const row = await lockRow(tx, purpose, scope);
  const slots = decodeSlots(row);
  if (slotState(slots) === 'held') return fail('refused-shape');
  const s = g === 1 ? slots.s1 : slots.s2;
  if (s === null) return fail('refused-shape');
  const t = s.permit.value;
  const x = p.exit;
  // retirement must be the exact image of the slot's permit and of the parent's reaped exit receipt
  if (
    r[3] !== t[3] || r[4] !== t[4] || !same(r[5], t[5]) || r[6][0] !== t[6] || r[6][1] !== s.permit.sha256 || r[8] !== t[8] ||
    r[9] !== x.exitReceiptId
  ) return fail('refused-shape');
  if (
    x.hostId !== t[8] || x.operationId !== scope[2] || x.role !== 'recovery-child' || x.purpose !== purpose ||
    x.generation !== g || x.subject !== subjectKey(t[5])
  ) return fail('refused-shape');
  if (s.status === 'retired') {
    if (s.retirement === null || !sameExact(s.retirement, dec)) return { status: 'conflict' };
    return { status: 'replayed', record: s.retirement };
  }
  if (p.primary.resolved !== true || p.primary.committed !== false) return fail('refused-shape');
  if (s.status !== 'reserved') return fail('refused-shape'); // consumed means committed: do not retire/replace
  if (g === 1 && slots.s2 !== null) return fail('refused-shape');
  const done = await tx.execute(sql`UPDATE ${tableOf(purpose)} SET ${gcol(g, 'status')} = 'retired', ${gcol(g, 'retire_canonical')} = ${dec.canonical}, ${gcol(g, 'retire_sha')} = ${dec.sha256}
    WHERE ${col('operation_id')} = ${scope[2]} AND ${col('owner_id')} = ${scope[0]} AND ${gcol(g, 'status')} = 'reserved'
    AND ${gcol(g, 'permit_sha')} = ${s.permit.sha256} AND ${gcol(g, 'retire_canonical')} IS NULL RETURNING ${col('operation_id')}`);
  expectOneAffected(done);
  return { status: 'stored', record: dec };
}
