/* TEST-ONLY fixture evidence storage (D04-E1-10.T01; CUSTODY 4.2-4.3, FIXTURE 3). Immutable retained
   Start/Bind/Event canonical text + digest with exact scope/subject/ordinal, and the write-once terminal
   event pair on fx_custody. Closed evidence writer: the only way to obtain an appendable event is
   classifyEvent, which accepts only authentic retained/observed evidence per the CUSTODY 4.3 kind table and
   never a caller-selected reason. No phase transition, mark, version or CAS on the operation row here (T02).
   SQL is injected-`tx` drizzle/`sql`; it is source-reviewed only (no database in this proof). */
import { and, eq, sql } from 'drizzle-orm';
import type { PgDatabase, PgQueryResultHKT } from 'drizzle-orm/pg-core';
import type { Sha256, UUID } from '@offscreen/campaign-contracts/narrative-campaign';
import { checkRow, precheckHeadroom } from '../../dist/server/bounds.js';
import { decodeExact, encodeExact } from '../../dist/server/codec.js';
import type { Encoded, Exact } from '../../dist/server/codec.js';
import { fail } from '../../dist/server/errors.js';
import { EVENT_KINDS, parseBind, parseEvent, parseStart } from '../../dist/server/tuples.js';
import type { Bind, Event, EventKind, F, GEntry, Scope, Start } from '../../dist/server/tuples.js';
import { fxCustody, fxEvent } from './schema.js';

export type FixtureTx = PgDatabase<PgQueryResultHKT, Record<string, unknown>>;
const KIB = 1024;
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const sameExact = (a: Exact, b: Exact): boolean => a.canonical === b.canonical && a.sha256 === b.sha256;

/** Typed result: `stored` fresh write, `replayed` exact retained bytes (no write), `conflict` different bytes. */
export type StoreResult<T> =
  | { readonly status: 'stored' | 'replayed'; readonly record: T }
  | { readonly status: 'conflict' };

export type CustodyRow = typeof fxCustody.$inferSelect;
export type EventRow = typeof fxEvent.$inferSelect;
export type StoredEvent = { readonly row: EventRow; readonly event: Encoded<Event>; readonly eventF: F };

// ---------------------------------------------------------------------------------------------------------
// Start / Bind / late Bind
// ---------------------------------------------------------------------------------------------------------

async function lockCustody(tx: FixtureTx, scope: Scope): Promise<CustodyRow> {
  const rows = await tx.select().from(fxCustody).where(eq(fxCustody.operationId, scope[2])).for('update');
  const row = rows[0];
  if (rows.length !== 1 || row === undefined) return fail('corrupt-retained');
  if (row.ownerId !== scope[0]) return fail('refused-shape'); // scope derives from the caller transaction/row
  return row;
}

type Slot = { readonly id: string | null; readonly canonical: string | null; readonly sha: string | null };
function retained(slot: Slot): Exact | null {
  if (slot.id === null && slot.canonical === null && slot.sha === null) return null;
  if (slot.id === null || slot.canonical === null || slot.sha === null) return fail('corrupt-retained');
  return { canonical: slot.canonical, sha256: slot.sha as Sha256 };
}
const startSlot = (r: CustodyRow): Slot => ({ id: r.startId, canonical: r.startCanonical, sha: r.startSha });
const bindSlot = (r: CustodyRow): Slot => ({ id: r.bindId, canonical: r.bindCanonical, sha: r.bindSha });

/** Immutable Start for this exact stage/capture/scope. Exact replay = no write; different bytes = conflict. */
export async function storeStart(
  tx: FixtureTx,
  p: { readonly scope: Scope; readonly captureSha: Sha256; readonly stageId: UUID; readonly start: Exact },
): Promise<StoreResult<Encoded<Start>>> {
  const dec = decodeExact(p.start, parseStart, 2 * KIB);
  const t = dec.value;
  if (!same(t[1], p.scope) || t[2] !== p.captureSha || t[3] !== p.stageId) return fail('refused-shape');
  const row = await lockCustody(tx, p.scope);
  if (row.stageId !== p.stageId) return fail('refused-shape');
  const have = retained(startSlot(row));
  if (have !== null) {
    if (!sameExact(have, dec)) return { status: 'conflict' };
    return { status: 'replayed', record: decodeExact(have, parseStart, 2 * KIB) };
  }
  const done = await tx
    .update(fxCustody)
    .set({ startId: t[4], startCanonical: dec.canonical, startSha: dec.sha256 })
    .where(and(eq(fxCustody.operationId, p.scope[2]), sql`${fxCustody.startId} IS NULL`))
    .returning({ id: fxCustody.operationId });
  if (done.length !== 1) return fail('corrupt-retained'); // lost the lock invariant; never silently succeed
  return { status: 'stored', record: dec };
}

async function storeBindWith(
  tx: FixtureTx,
  p: { readonly scope: Scope; readonly stageId: UUID; readonly bind: Exact },
  disposition: 'bound' | 'late',
): Promise<StoreResult<Encoded<Bind>>> {
  const dec = decodeExact(p.bind, parseBind, 2 * KIB);
  const b = dec.value;
  if (!same(b[1], p.scope) || b[2] !== p.stageId) return fail('refused-shape');
  const row = await lockCustody(tx, p.scope);
  if (row.stageId !== p.stageId) return fail('refused-shape');
  const startPair = retained(startSlot(row));
  if (startPair === null) return fail('refused-shape'); // Bind requires the exact retained Start
  const start = decodeExact(startPair, parseStart, 2 * KIB).value;
  // exact Start F, run and execution host; never infer run from supplied IDs
  if (!same(b[3], [start[4], startPair.sha256]) || b[4] !== start[5] || b[5] !== start[6] || b[2] !== start[3]) return fail('refused-shape');
  const have = retained(bindSlot(row));
  if (have !== null) {
    if (!sameExact(have, dec) || row.bindDisposition !== disposition) return { status: 'conflict' };
    return { status: 'replayed', record: decodeExact(have, parseBind, 2 * KIB) };
  }
  // late: exact observation only; no run, no phase (run_id stays null). bound: permanent run = Start/Bind run.
  const done = await tx
    .update(fxCustody)
    .set({ bindId: b[6], bindCanonical: dec.canonical, bindSha: dec.sha256, bindDisposition: disposition, runId: disposition === 'bound' ? b[4] : null })
    .where(and(eq(fxCustody.operationId, p.scope[2]), sql`${fxCustody.bindId} IS NULL`))
    .returning({ id: fxCustody.operationId });
  if (done.length !== 1) return fail('corrupt-retained');
  return { status: 'stored', record: dec };
}

export const storeBind = (tx: FixtureTx, p: { readonly scope: Scope; readonly stageId: UUID; readonly bind: Exact }) =>
  storeBindWith(tx, p, 'bound');
/** Late observation after terminal/refusal: stores the exact Bind only. Never installs run or phase. */
export const storeLateBind = (tx: FixtureTx, p: { readonly scope: Scope; readonly stageId: UUID; readonly bind: Exact }) =>
  storeBindWith(tx, p, 'late');

// ---------------------------------------------------------------------------------------------------------
// Event classification (pure): only selected authentic evidence, no caller-selected reason
// ---------------------------------------------------------------------------------------------------------

export type Phase = 'opening-preparing' | 'admitted' | 'running' | 'result-ready' | 'published' | 'rejected';
/** Retained subject commitments of the operation, read under the original locks (never caller assertions). */
export type RetainedFacts = {
  readonly phase: Phase;
  readonly setupF: F;
  readonly captureF: F | null;
  readonly startF: F | null;
  readonly startHostId: UUID | null;
  readonly startRunId: UUID | null;
  readonly bindF: F | null;
  readonly bindDisposition: 'bound' | 'late' | null;
  readonly invocationF: F | null;
  readonly effectState: 'none' | 'reserved' | 'dispatched' | 'settled' | 'closed-undispatched';
  readonly settlementF: F | null;
  readonly resultF: F | null;
  readonly refusedF: F | null;
  readonly terminalF: F | null;
};
/** Records written by the registered closed observer (finite enum fields only). */
export type ObserverRecord = { readonly observationId: UUID; readonly action?: string; readonly outcome?: string };
export type OwnerObservation = {
  readonly capturedEpoch: number;
  readonly current: { readonly epoch: number; readonly enabled: boolean; readonly readAllowed: boolean; readonly writeAllowed: boolean } | null;
};
export type MountObservation = { readonly capturedGrant: GEntry; readonly current: { readonly grant: GEntry; readonly enabled: boolean } | null };
/** Actual failed prospective bound rederived from the retained subject by the closed observer. */
export type CapacityObservation = { readonly subjectF: F; readonly field: string; readonly actual: number; readonly limit: number };
/** Actual SQL wall-clock observation against the registered host deadline. */
export type DeadlineObservation = { readonly subjectF: F; readonly hostId: UUID; readonly deadlineEpochMs: number; readonly sqlNowMs: number };
export type Observations = {
  readonly owner?: OwnerObservation;
  readonly mount?: MountObservation;
  readonly capacity?: CapacityObservation;
  readonly deadline?: DeadlineObservation;
  readonly records: readonly ObserverRecord[];
};

export type ClassifyInput = {
  readonly scope: Scope;
  readonly setupOrCaptureSha: Sha256;
  readonly stageId: UUID | null;
  /** Generated once by the trusted observer; immutable. */
  readonly eventId: UUID;
  readonly kind: EventKind;
  readonly evidence: readonly unknown[];
  readonly retained: RetainedFacts;
  readonly observed: Observations;
};

const CLASSIFIED = new WeakSet<object>();
/** Opaque: constructible only by classifyEvent (no public setter, never a raw caller event). */
export type ClassifiedEvent = { readonly event: Encoded<Event>; readonly eventF: F; readonly kind: EventKind };

const ownerMismatch = (o: OwnerObservation): boolean =>
  o.current === null || o.current.epoch !== o.capturedEpoch || !o.current.enabled || !o.current.readAllowed || !o.current.writeAllowed;
const mountMismatch = (m: MountObservation): boolean => m.current === null || !same(m.current.grant, m.capturedGrant) || !m.current.enabled;

function ok(c: boolean): void {
  if (!c) fail('refused-shape');
}
const isF = (a: unknown, b: F | null): boolean => b !== null && same(a, b);
const inSubjects = (f: unknown, subjects: readonly (F | null)[]): boolean => subjects.some((s) => s !== null && same(f, s));

/**
 * Validate the evidence shape/enums with the server parseEvent, then require every field to equal the
 * retained rows / closed-observer observation for that kind and the kind's eligible phase. Any mismatch
 * (forged, crossed, unsupported kind, absent observation) refuses with CampaignAuthorityFailure and no event.
 */
export function classifyEvent(i: ClassifyInput): ClassifiedEvent {
  if (!(EVENT_KINDS as readonly string[]).includes(i.kind)) return fail('refused-shape');
  const event = encodeExact(['narrative.fixture-event.v1', i.scope, i.setupOrCaptureSha, i.stageId, i.eventId, i.kind, i.evidence], parseEvent, 4 * KIB);
  const ev = event.value[6] as readonly unknown[];
  const r = i.retained;
  const o = i.observed;
  const rec = (id: unknown): ObserverRecord => {
    const found = o.records.find((x) => x.observationId === id);
    if (found === undefined) return fail('refused-shape');
    return found;
  };
  const anySubject = [r.setupF, r.startF, r.resultF];
  switch (i.kind) {
    case 'bound': // exact same-tx custody transition: Bind F retained as bound
      ok(r.bindDisposition === 'bound' && isF(ev[0], r.bindF) && r.phase === 'admitted');
      break;
    case 'completed':
      ok(isF(ev[0], r.resultF) && r.phase === 'running');
      break;
    case 'authority-revoked': {
      if (ev[0] === 'owner') {
        const ow = o.owner;
        ok(ow !== undefined && ownerMismatch(ow));
        const cur = ow?.current ?? null;
        ok(same(ev, ['owner', ow?.capturedEpoch, cur?.epoch ?? null, cur?.enabled ?? null, cur?.readAllowed ?? null, cur?.writeAllowed ?? null]));
      } else {
        const mt = o.mount;
        ok(mt !== undefined && mountMismatch(mt));
        ok(same(ev, ['mount', mt?.capturedGrant, mt?.current?.grant ?? null, mt?.current?.enabled ?? null]));
      }
      break;
    }
    case 'capacity': {
      const c = o.capacity;
      ok(c !== undefined && c.actual > c.limit && same(ev, [c.subjectF, c.field, c.actual, c.limit]) && inSubjects(c.subjectF, anySubject));
      break;
    }
    case 'deadline': {
      const d = o.deadline;
      ok(d !== undefined && d.sqlNowMs >= d.deadlineEpochMs && same(ev, [d.subjectF, d.hostId, d.deadlineEpochMs, d.sqlNowMs]));
      ok(inSubjects(d?.subjectF, anySubject) && (r.startHostId === null || d?.hostId === r.startHostId));
      break;
    }
    case 'preparation-unavailable':
    case 'execution-unavailable':
    case 'publication-unavailable': {
      const phaseOk = i.kind === 'preparation-unavailable' ? r.phase === 'opening-preparing'
        : i.kind === 'execution-unavailable' ? r.phase === 'admitted' || r.phase === 'running' : r.phase === 'result-ready';
      const subject = i.kind === 'preparation-unavailable' ? r.setupF : i.kind === 'execution-unavailable' ? (r.startF ?? r.captureF) : r.resultF;
      const x = rec(ev[2]);
      ok(phaseOk && (i.kind === 'preparation-unavailable' ? i.stageId === null : i.stageId !== null) && isF(ev[0], subject) && x.action === ev[1] && x.outcome === ev[3]);
      break;
    }
    case 'effect-unsettled': {
      const x = rec(ev[1]);
      ok((r.effectState === 'reserved' || r.effectState === 'dispatched') && r.settlementF === null && isF(ev[0], r.invocationF) && x.outcome === ev[2]);
      break;
    }
    case 'custody-conflict':
    case 'observation-unavailable': {
      rec(ev[1]);
      ok(inSubjects(ev[0], [r.setupF, r.startF, r.invocationF, r.resultF]));
      if (i.kind === 'custody-conflict') ok(!same(ev[0], ev[2])); // comparedF must differ from the retained subject
      break;
    }
    case 'terminal': {
      const x = rec(ev[3]);
      // exactly one terminal fence per operation; bound to exact retained Start, even before Bind
      ok(r.terminalF === null && isF(ev[0], r.startF) && ev[1] === r.startHostId && ev[2] === r.startRunId && x.outcome === ev[4]);
      break;
    }
    case 'terminal-reconciled': {
      const clean = r.effectState === 'none' || r.effectState === 'settled' || r.effectState === 'closed-undispatched';
      ok(r.terminalF !== null && clean && r.resultF === null && isF(ev[0], r.terminalF));
      ok(same(ev[1], r.invocationF) && same(ev[2], r.settlementF ?? null));
      break;
    }
    case 'invalid-result':
    case 'unsupported-input':
    case 'authority-denied': {
      rec(ev[1]);
      const pending = r.effectState === 'reserved' || r.effectState === 'dispatched';
      const subject = ev[2] === 'candidate-invalid' ? r.refusedF : ev[2] === 'saved-binding-invalid' ? r.resultF : r.setupF;
      ok(!pending && isF(ev[0], subject));
      if (i.kind !== 'invalid-result') ok(r.phase === 'opening-preparing' || r.phase === 'admitted');
      if (i.stageId === null) ok(i.kind !== 'invalid-result' && r.phase === 'opening-preparing'); // preadmission: no custody row
      break;
    }
  }
  const eventF: F = [i.eventId, event.sha256];
  const out: ClassifiedEvent = Object.freeze({ event, eventF, kind: i.kind });
  CLASSIFIED.add(out);
  return out;
}

// ---------------------------------------------------------------------------------------------------------
// Event append (ordinal under the op lock) and write-once terminal pair
// ---------------------------------------------------------------------------------------------------------

async function readEvents(tx: FixtureTx, operationId: UUID): Promise<EventRow[]> {
  return tx.select().from(fxEvent).where(eq(fxEvent.operationId, operationId));
}
function toStored(row: EventRow): StoredEvent {
  const event = decodeExact({ canonical: row.eventCanonical, sha256: row.eventSha as Sha256 }, parseEvent, 4 * KIB);
  if (event.value[4] !== row.eventId || event.value[5] !== row.eventKind) return fail('corrupt-retained');
  return { row, event, eventF: [row.eventId as UUID, event.sha256] };
}

/**
 * Append one classified event. Caller holds the owner->campaign->op locks (this also locks the operation row, and the custody row when stageId is non-null).
 * Exact existing eventId with identical bytes replays (no slot, no write); different bytes conflict.
 */
async function lockOperation(tx: FixtureTx, scope: Scope): Promise<void> {
  const r = (await tx.execute(sql`select owner_id from narrative_operation where id = ${scope[2]} for update`)) as unknown;
  const rows = (Array.isArray(r) ? r : (r as { rows?: unknown }).rows) as { owner_id: string }[] | undefined;
  if (!Array.isArray(rows) || rows.length !== 1 || rows[0]?.owner_id !== scope[0]) return fail('corrupt-retained');
}

export async function appendEvent(tx: FixtureTx, c: ClassifiedEvent): Promise<StoreResult<StoredEvent>> {
  if (!CLASSIFIED.has(c)) return fail('unsafe-input'); // forged/crossed: not produced by classifyEvent
  const ev = c.event.value;
  const scope = ev[1];
  // FK is to the operation row: preadmission events (stageId null) need no fx_custody row.
  await lockOperation(tx, scope);
  if (ev[3] === null) {
    if (c.kind === 'terminal') return fail('refused-shape'); // terminal fence needs a stage/custody row
  } else {
    const row = await lockCustody(tx, scope);
    if (ev[3] !== row.stageId) return fail('refused-shape'); // crossed stage/operation
    if (c.kind === 'terminal' && row.terminalEventId !== null) return fail('refused-shape'); // second terminal
  }
  const existing = await readEvents(tx, scope[2]);
  const same1 = existing.find((e) => e.eventId === ev[4]);
  if (same1 !== undefined) {
    if (same1.eventCanonical !== c.event.canonical || same1.eventSha !== c.event.sha256 || same1.eventKind !== c.kind) return { status: 'conflict' };
    return { status: 'replayed', record: toStored(same1) };
  }
  precheckHeadroom({ eventsUsed: existing.length, eventsNeeded: 1, slots: [null, null], needNewSlot: false });
  const ordinal = existing.reduce((m, e) => Math.max(m, e.eventOrdinal), 0) + 1; // assigned under the op lock
  const values = { operationId: scope[2], eventId: ev[4], eventOrdinal: ordinal, eventKind: c.kind, eventCanonical: c.event.canonical, eventSha: c.event.sha256 };
  checkRow('fx_event', { eventKind: values.eventKind, eventCanonical: values.eventCanonical, eventSha: values.eventSha });
  const inserted = await tx.insert(fxEvent).values(values).returning();
  const stored = inserted[0];
  if (inserted.length !== 1 || stored === undefined) return fail('corrupt-retained');
  return { status: 'stored', record: toStored(stored) };
}

/**
 * Append a classified `terminal` event and set the single terminal event pair on fx_custody exactly once
 * (FK: same operation + exact event digest). A second/different terminal refuses; the exact same terminal
 * replays with no change. Non-terminal classification is unsupported here and refused.
 */
export async function storeTerminalEvent(tx: FixtureTx, c: ClassifiedEvent): Promise<StoreResult<StoredEvent>> {
  if (!CLASSIFIED.has(c) || c.kind !== 'terminal') return fail('refused-shape');
  const scope = c.event.value[1];
  const row = await lockCustody(tx, scope);
  if (row.terminalEventId !== null) {
    if (row.terminalEventId !== c.eventF[0] || row.terminalEventSha !== c.eventF[1]) return fail('refused-shape'); // second terminal
    const have = (await readEvents(tx, scope[2])).find((e) => e.eventId === c.eventF[0]);
    if (have === undefined) return fail('corrupt-retained');
    return { status: 'replayed', record: toStored(have) };
  }
  const appended = await appendEvent(tx, c);
  if (appended.status === 'conflict') return appended;
  const done = await tx
    .update(fxCustody)
    .set({ terminalEventId: c.eventF[0], terminalEventSha: c.eventF[1] })
    .where(and(eq(fxCustody.operationId, scope[2]), sql`${fxCustody.terminalEventId} IS NULL`))
    .returning({ id: fxCustody.operationId });
  if (done.length !== 1) return fail('corrupt-retained');
  return { status: 'stored', record: appended.record };
}
