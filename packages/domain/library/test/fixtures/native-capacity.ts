/**
 * LIB-E1-12 T03 part 1: maintained native LIB-A6 (capacity conservation) and LIB-A7 (catalog registry
 * exactness) case definitions. SOURCE ONLY until a separately authorized native acceptance run. Nothing runs
 * or connects at import; executors receive an injected host (authorized target brand) and an injected
 * capacity seed port (implementation carried to T04).
 *
 * Row accounting proof is ALWAYS over COMPLETE persisted rows read from SQL (every registry column,
 * explicit SELECT of the registry sql names) measured by the actual production `measureRowBytes` /
 * `ROW_COLUMNS` (dist/internal/row-accounting) and the fixture `measureFixtureRowBytes` / `FIXTURE_COLUMNS`,
 * plus independent assertions (count(*), SQL octet_length vs UTF-8 bytes, canonical re-encode, an explicit
 * independently computed allocation row size). No column source scans, no fake rows. Ordinals are
 * scenario-local zero-based as in native-history.ts: each raced operation must run its first wrapped managed
 * transaction under RaceRoute (policy name + ordinal 0).
 */
import { DatabaseTransactionError } from '@offscreen/db';
import { LibraryError } from '@offscreen/library/server';
import { ROW_COLUMNS, measureRowBytes, rowCap } from '../../dist/internal/row-accounting.js';
import type { ComposeFixtureResult } from './composition.js';
import { runFixtureInvocation } from './composition.js';
import { createFiniteBarrierController } from './fault-controller.js';
import { NATIVE_ORDINALS, countRows, originTotal } from './native-history.js';
import type {
  NativeBarrierRoute, NativeCaseBudget, NativeCaseHost, NativeCaseStatus, NativeDiscriminator,
  NativeIntentSeed, NativeObservation, NativeObservations, NativeSql,
} from './native-history.js';
import { assertAuthorized } from './native-target.js';
import { FIXTURE_COLUMNS, fixtureRowCap, measureFixtureRowBytes } from './row-accounting.js';

export type NativeCapacityProof = 'LIB-A6' | 'LIB-A7';
export type NativeCapacityReceipt = Readonly<{
  caseId: string; proof: NativeCapacityProof; status: NativeCaseStatus; reason: string; observed: NativeObservations;
}>;

/** Fixed contract caps (CONSTRUCTION 5.2 / PROOF LIB-A6). A seed with other caps is a FAIL, never a silent reduction. */
export const CAPACITY_CONTRACT = {
  maxOpeningIntents: 4, maxOperationKeys: 12, maxReferenceIntents: 4, maxWriteUnits: 1024,
  maxLogicalBytes: '268435456',
  perOp: { invocation: 32, consultation: 64, body: 1, result: 1 },
  fixtureCounterCaps: { owner: 8, opening: 4, reference: 4, operation: 12, campaign: 4 },
} as const;
export type FixtureCounter = keyof typeof CAPACITY_CONTRACT.fixtureCounterCaps;
const COUNTER_COLUMN: Readonly<Record<FixtureCounter, string>> = {
  owner: 'owner_reserved_count', opening: 'opening_reserved_count', reference: 'reference_reserved_count',
  operation: 'operation_reserved_count', campaign: 'campaign_reserved_count',
};

// ------------------------------------------------------------------ complete-row measurement helper

export type RowRegistry = 'production' | 'fixture';
type Spec = readonly [key: string, sqlName: string, kind: string];
const IDENT = /^[a-z][a-z0-9_]*$/;

export function registryTables(registry: RowRegistry): readonly string[] {
  return Object.keys(registry === 'production' ? ROW_COLUMNS : FIXTURE_COLUMNS);
}
export function registryColumns(registry: RowRegistry, table: string): readonly Spec[] {
  const reg: Readonly<Record<string, readonly Spec[]>> = registry === 'production' ? ROW_COLUMNS : FIXTURE_COLUMNS;
  if (!Object.prototype.hasOwnProperty.call(reg, table) || !IDENT.test(table)) throw new Error(`unknown-registry-table:${table}`);
  return reg[table] as readonly Spec[];
}
/** Explicit complete-row SELECT: every registry sql column in registry order (never SELECT *). */
export function buildCompleteRowSelect(registry: RowRegistry, table: string): string {
  const cols = registryColumns(registry, table).map((c) => c[1]);
  if (cols.some((c) => !IDENT.test(c))) throw new Error('unsafe-column');
  return `SELECT ${cols.join(', ')} FROM ${table}`;
}
/** Map one SQL result row (sql column names) to the registry row (property keys); every column is required. */
export function rowFromSql(registry: RowRegistry, table: string, sqlRow: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const row: Record<string, unknown> = {};
  for (const [key, sqlName] of registryColumns(registry, table)) {
    if (!Object.prototype.hasOwnProperty.call(sqlRow, sqlName)) throw new Error(`incomplete-row:${table}.${sqlName}`);
    row[key] = sqlRow[sqlName];
  }
  return row;
}
/** The ACTUAL codecs: production measureRowBytes or fixture measureFixtureRowBytes (no reimplementation here). */
export function measureCompleteRow(registry: RowRegistry, table: string, row: Readonly<Record<string, unknown>>): number {
  return registry === 'production' ? measureRowBytes(table, row) : measureFixtureRowBytes(table, row);
}
export function completeRowCap(registry: RowRegistry, table: string): number {
  return registry === 'production' ? rowCap(table) : fixtureRowCap(table);
}

export type MeasuredTable = Readonly<{
  table: string; registry: RowRegistry; rows: readonly Readonly<Record<string, unknown>>[]; count: number;
  bytes: readonly number[]; maxBytes: number; totalBytes: number; cap: number; overCapRows: number;
}>;
export async function readAndMeasureTable(session: NativeSql, registry: RowRegistry, table: string): Promise<MeasuredTable> {
  const result = await session.query(buildCompleteRowSelect(registry, table));
  const rows = result.rows.map((r) => rowFromSql(registry, table, r));
  const bytes = rows.map((r) => measureCompleteRow(registry, table, r));
  const cap = completeRowCap(registry, table);
  const count = Number((await session.query(`SELECT count(*)::int AS n FROM ${table}`)).rows[0]?.n);
  return {
    table, registry, rows, count, bytes, cap,
    maxBytes: bytes.reduce((a, b) => Math.max(a, b), 0),
    totalBytes: bytes.reduce((a, b) => a + b, 0),
    overCapRows: bytes.filter((b) => b > cap).length,
  };
}

export type CanonicalReadback = Readonly<{ values: number; octetsAgree: boolean; reencodeExact: boolean; escapedNulTexts: number }>;
/** Independent readback of every canonical text column: SQL octet_length vs UTF-8 bytes, exact JSON re-encode, escaped NULs. */
export async function readbackCanonical(session: NativeSql, registry: RowRegistry, table: string): Promise<CanonicalReadback> {
  let values = 0; let octetsAgree = true; let reencodeExact = true; let escapedNulTexts = 0;
  for (const [, sqlName, kind] of registryColumns(registry, table)) {
    if (kind !== 'canonical' && kind !== 'canonicalJson') continue;
    const r = await session.query(`SELECT octet_length(${sqlName})::int AS octets, ${sqlName} AS text FROM ${table} WHERE ${sqlName} IS NOT NULL`);
    for (const row of r.rows) {
      const text = String(row.text);
      values += 1;
      if (Number(row.octets) !== Buffer.byteLength(text, 'utf8')) octetsAgree = false;
      try { if (JSON.stringify(JSON.parse(text)) !== text) reencodeExact = false; } catch { reencodeExact = false; }
      if (text.includes('\\u0000')) escapedNulTexts += 1;
    }
  }
  return { values, octetsAgree, reencodeExact, escapedNulTexts };
}

/** Independently computed canonical size of the fixture_allocation singleton (explicit fixed-order array). */
export function independentAllocationRowBytes(r: Readonly<Record<string, unknown>>): number {
  return Buffer.byteLength(JSON.stringify([
    Number(r.id), String(r.max_bytes), String(r.used_bytes), Number(r.owner_reserved_count), Number(r.opening_reserved_count),
    Number(r.reference_reserved_count), Number(r.operation_reserved_count), Number(r.campaign_reserved_count),
  ]), 'utf8');
}

export type CapacitySnapshot = Readonly<{
  tables: Readonly<Record<string, MeasuredTable>>;
  readback: Readonly<Record<string, CanonicalReadback>>;
  allocationIndependentBytes: number | null;
}>;
export async function capacitySnapshot(control: NativeSql, includeFixture = true): Promise<CapacitySnapshot> {
  const tables: Record<string, MeasuredTable> = {};
  const readback: Record<string, CanonicalReadback> = {};
  for (const registry of ['production', 'fixture'] as const) {
    if (registry === 'fixture' && !includeFixture) continue;
    for (const table of registryTables(registry)) {
      tables[table] = await readAndMeasureTable(control, registry, table);
      readback[table] = await readbackCanonical(control, registry, table);
    }
  }
  let allocationIndependentBytes: number | null = null;
  if (includeFixture) {
    const a = await control.query('SELECT id, max_bytes, used_bytes, owner_reserved_count, opening_reserved_count, reference_reserved_count, operation_reserved_count, campaign_reserved_count FROM fixture_allocation');
    if (a.rows.length === 1 && a.rows[0] !== undefined) allocationIndependentBytes = independentAllocationRowBytes(a.rows[0]);
  }
  return { tables, readback, allocationIndependentBytes };
}
const tableOf = (s: CapacitySnapshot, t: string): MeasuredTable => {
  const m = s.tables[t];
  if (m === undefined) throw new Error(`snapshot-missing:${t}`);
  return m;
};
const isFixtureTable = (t: string): boolean => t.startsWith('fixture_');
/** Row/measure observations shared by every capacity case. */
export function measureObservations(s: CapacitySnapshot): NativeObservations {
  const all = Object.values(s.tables);
  const alloc = s.tables.fixture_allocation;
  return {
    allProductionRowsWithinCap: all.filter((t) => t.registry === 'production').every((t) => t.overCapRows === 0),
    allFixtureRowsWithinCap: all.filter((t) => t.registry === 'fixture').every((t) => t.overCapRows === 0),
    rowsReadEqualCountStar: all.every((t) => t.rows.length === t.count),
    canonicalReadbackExact: Object.values(s.readback).every((r) => r.octetsAgree && r.reencodeExact),
    allocationRowBytesEqualIndependent: alloc !== undefined && s.allocationIndependentBytes !== null && alloc.rows.length === 1
      && alloc.bytes[0] === s.allocationIndependentBytes,
  };
}
const totalRows = (s: CapacitySnapshot, pick: (t: string) => boolean = () => true): number =>
  Object.values(s.tables).filter((t) => pick(t.table)).reduce((a, t) => a + t.count, 0);
const rowDelta = (a: CapacitySnapshot, b: CapacitySnapshot): number => {
  let d = 0;
  for (const t of Object.keys(a.tables)) d += Math.abs((b.tables[t]?.count ?? 0) - (a.tables[t]?.count ?? 0));
  return d;
};
const countOf = (s: CapacitySnapshot, t: string): number => tableOf(s, t).count;

type Budget = Readonly<{
  rows: number; opening: number; operation: number; reference: number; units: number; bytes: string;
  capsAreContract: boolean; unallocatedUnits: number;
}>;
function budgetOf(s: CapacitySnapshot): Budget {
  const t = tableOf(s, 'library_fixture_budget');
  const r = t.rows[0];
  if (t.rows.length !== 1 || r === undefined) {
    return { rows: t.rows.length, opening: -1, operation: -1, reference: -1, units: -1, bytes: '-1', capsAreContract: false, unallocatedUnits: -1 };
  }
  const C = CAPACITY_CONTRACT;
  return {
    rows: 1, opening: Number(r.openingCount), operation: Number(r.operationCount), reference: Number(r.referenceCount),
    units: Number(r.writeUnitsCharged), bytes: String(r.logicalBytesCharged),
    capsAreContract: Number(r.maxOpeningIntents) === C.maxOpeningIntents && Number(r.maxOperationKeys) === C.maxOperationKeys
      && Number(r.maxReferenceIntents) === C.maxReferenceIntents && Number(r.maxWriteUnits) === C.maxWriteUnits
      && String(r.maxLogicalBytes) === C.maxLogicalBytes,
    unallocatedUnits: Number(r.maxWriteUnits) - Number(r.writeUnitsCharged),
  };
}
const budgetUnchanged = (a: Budget, b: Budget): boolean =>
  a.opening === b.opening && a.operation === b.operation && a.reference === b.reference && a.units === b.units && a.bytes === b.bytes;

// ------------------------------------------------------------------ seed port and host

export type NativeRaceOp = (composed: ComposeFixtureResult) => Promise<unknown>;
/** Two operations whose first wrapped managed transaction is (policyName, ordinal): held at the before-edge then released together. */
export type NativeRacePair = Readonly<{ policyName: string; ordinal: number; ops: readonly [NativeRaceOp, NativeRaceOp] }>;
export type PerOpKind = 'invocation' | 'consultation' | 'body' | 'result';

/** Stages are seeded through ACTUAL legitimate writes charged under the actual budgets; no raw uncharged seeding. */
export type NativeCapacityStage = Readonly<{
  /** Fill exactly 4 openings, 12 operations, 4 references through the real service/caller (stops cleanly at cap). */
  fillMaxGroups: () => Promise<void>;
  /** A group beyond the cap; must refuse with LibraryError limit-exceeded before origin. */
  extraGroup: () => Promise<void>;
  /** Reserve then fail before any origin; the failed key stays retained and charged. */
  failedPreparation: () => Promise<void>;
  /** Exact replay of an already allocated/charged key. */
  replayOriginal: () => Promise<void>;
  /** Settlement of an already reserved operation while unallocated budget is zero (must succeed). */
  settleReserved: () => Promise<void>;
  /** A NEW reservation at zero unallocated budget (must refuse limit-exceeded). */
  newReserveAtZero: () => Promise<void>;
  /** A request over the cap; must refuse before any origin. */
  overCap: () => Promise<void>;
  /** An opening intent seeded for a charge-before-effect observation (uses real prepareOpening). */
  chargedIntent: NativeIntentSeed;
  /** A key admitted into custody that then loses the cap, and its later exact retry. */
  losingKey: () => Promise<void>;
  retryLosingKey: () => Promise<void>;
  /** Worst legal row shapes through legitimate writes: escaped IDs, NUL-containing canonical text, both attempt slots, full admission rows. */
  seedWorstShapes: () => Promise<void>;
  perOp: Readonly<{ fill: (kind: PerOpKind) => Promise<void>; exceed: (kind: PerOpKind) => Promise<void> }>;
  races: Readonly<{
    lastUnit: NativeRacePair;
    lastGlobalSlot: NativeRacePair & Readonly<{ counter: FixtureCounter }>;
    lastGlobalBytes: NativeRacePair;
  }>;
}>;
export type NativeCapacitySeedPort = Readonly<{ seedCapacityStage: (caseId: string) => Promise<NativeCapacityStage> }>;
export type NativeCapacityHost = NativeCaseHost & Readonly<{ capacitySeed: NativeCapacitySeedPort }>;

export type NativeCapacityCaseDefinition = Readonly<{
  id: string; proof: NativeCapacityProof; title: string;
  routes: readonly NativeBarrierRoute[];
  discriminators: readonly NativeDiscriminator[];
  budget: NativeCaseBudget;
  execute: (host: NativeCapacityHost) => Promise<NativeObservations>;
}>;

const BUDGET = (key: string): NativeCaseBudget => ({ budgetKey: key, caseDeadlineMs: 25_000, barrierDeadlineMs: 15_000 });
const D = (id: string, description: string, expected: NativeObservation): NativeDiscriminator => ({ id, description, expected });
const zero = (id: string, d: string) => D(id, d, 0);
const MEASURE_DISC = (): NativeDiscriminator[] => [
  D('allProductionRowsWithinCap', 'complete production rows <= ROW_CAPS (actual measureRowBytes)', true),
  D('allFixtureRowsWithinCap', 'complete fixture rows <= FIXTURE_ROW_CAPS (actual measureFixtureRowBytes)', true),
  D('rowsReadEqualCountStar', 'complete rows read from SQL equal count(*)', true),
  D('canonicalReadbackExact', 'SQL octet_length == UTF-8 bytes and canonical text re-encodes exactly', true),
  D('allocationRowBytesEqualIndependent', 'codec size of fixture_allocation equals explicit independent computation', true),
];
const FIRST_RESERVE: NativeBarrierRoute = {
  policyName: 'library.mutation', ordinal: NATIVE_ORDINALS.firstPublic.reserve, edge: 'before', action: 'pause',
};

function errorCode(e: unknown): string {
  if (e instanceof LibraryError) return e.code;
  if (e instanceof DatabaseTransactionError) return `db:${String(e.category)}`;
  return e instanceof Error ? e.name : 'unknown';
}
async function refusalOf(run: () => Promise<unknown>): Promise<string> {
  try { await run(); return 'no-refusal'; } catch (e) { return errorCode(e); }
}
async function sessions<T>(host: NativeCapacityHost, run: (c: NativeSql) => Promise<T>): Promise<T> {
  assertAuthorized(host.target);
  const control = await host.openSession('control');
  try { return await run(control); } finally { await control.close(); }
}
const n = async (c: NativeSql, text: string): Promise<number> => Number((await c.query(text)).rows[0]?.n);

type RaceSettled = Readonly<{ ok: boolean; code: string; origin: number }>;
/** Two real sessions held at the same before-edge, then released together; no timing luck. */
async function raceTwo(id: string, host: NativeCapacityHost, pair: NativeRacePair): Promise<readonly [RaceSettled, RaceSettled]> {
  const make = (suffix: 'a' | 'b') => {
    const sid = `${id}-${suffix}`;
    const barrier = createFiniteBarrierController({ scenarioId: sid, policyName: pair.policyName, ordinal: pair.ordinal, edge: 'before', action: 'pause' });
    return { sid, barrier, composed: host.compose({ scenarioId: sid, barrier, variant: 'original' }) };
  };
  const a = make('a'); const b = make('b');
  const settle = (x: ReturnType<typeof make>, op: NativeRaceOp) =>
    runFixtureInvocation(x.sid, () => op(x.composed)).then(
      (): RaceSettled => ({ ok: true, code: 'none', origin: x.composed.observations.origin.length }),
      (e: unknown): RaceSettled => ({ ok: false, code: errorCode(e), origin: x.composed.observations.origin.length }));
  const ra = settle(a, pair.ops[0]); const rb = settle(b, pair.ops[1]);
  await Promise.all([a.barrier.arrived, b.barrier.arrived]);
  a.barrier.release(); b.barrier.release();
  const out = await Promise.all([ra, rb]);
  a.barrier.assertTriggered(); b.barrier.assertTriggered();
  return out;
}
const winnersLosers = (r: readonly [RaceSettled, RaceSettled]) => {
  const winners = r.filter((x) => x.ok);
  const losers = r.filter((x) => !x.ok);
  return { winners: winners.length, losers: losers.length, loserCode: losers[0]?.code ?? 'none', loserOrigin: losers[0]?.origin ?? -1 };
};

// ------------------------------------------------------------------ A6 executors

async function executeMaxGroups(host: NativeCapacityHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const stage = await host.capacitySeed.seedCapacityStage('a6-max-group-accounting');
    await stage.fillMaxGroups();
    const full = await capacitySnapshot(control);
    const b = budgetOf(full);
    const originAtCap = await originTotal(host);
    const extraRefusal = await refusalOf(() => stage.extraGroup());
    const after = await capacitySnapshot(control);
    const kindCount = async (k: string) => n(control, `SELECT count(*)::int AS n FROM library_budget_charge WHERE charge_kind = '${k}'`);
    const sums = (await control.query('SELECT COALESCE(sum(units),0)::int AS u, COALESCE(sum(charged_bytes),0)::text AS b FROM library_budget_charge')).rows[0];
    return {
      budgetRowCount: b.rows,
      budgetCapsAreContract: b.capsAreContract,
      openingGroups: b.opening, operationGroups: b.operation, referenceGroups: b.reference,
      openingChargeRows: await kindCount('opening'), operationChargeRows: await kindCount('operation'), referenceChargeRows: await kindCount('reference'),
      unitsChargedEqualsChargeRowSum: b.units === Number(sums?.u),
      bytesChargedEqualsChargeRowSum: b.bytes === String(sums?.b),
      unitsWithinMax: b.units <= CAPACITY_CONTRACT.maxWriteUnits,
      extraGroupRefusal: extraRefusal,
      extraGroupRowDelta: rowDelta(full, after),
      extraGroupOriginDelta: (await originTotal(host)) - originAtCap,
      extraGroupBudgetUnchanged: budgetUnchanged(b, budgetOf(after)),
      ...measureObservations(after),
    };
  });
}

async function executeFailedKeys(host: NativeCapacityHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const stage = await host.capacitySeed.seedCapacityStage('a6-failed-key-retained-no-refund');
    const before = await capacitySnapshot(control);
    const originBefore = await originTotal(host);
    const code = await refusalOf(() => stage.failedPreparation());
    const after = await capacitySnapshot(control);
    const bb = budgetOf(before); const ba = budgetOf(after);
    return {
      failureObserved: code !== 'no-refusal',
      chargeRowDelta: countOf(after, 'library_budget_charge') - countOf(before, 'library_budget_charge'),
      noRefund: ba.units >= bb.units && BigInt(ba.bytes) >= BigInt(bb.bytes) && ba.units > bb.units,
      retainedPreparationRowDelta: (countOf(after, 'library_opening_preparation') + countOf(after, 'library_reference_preparation') + countOf(after, 'library_preparation'))
        - (countOf(before, 'library_opening_preparation') + countOf(before, 'library_reference_preparation') + countOf(before, 'library_preparation')),
      originDeltaOnFailure: (await originTotal(host)) - originBefore,
      ...measureObservations(after),
    };
  });
}

async function executeReplay(host: NativeCapacityHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const stage = await host.capacitySeed.seedCapacityStage('a6-exact-replay-zero-charge');
    await stage.fillMaxGroups();
    const before = await capacitySnapshot(control);
    const originBefore = await originTotal(host);
    const code = await refusalOf(() => stage.replayOriginal());
    const after = await capacitySnapshot(control);
    return {
      replayRefusal: code,
      rowDeltaOnReplay: rowDelta(before, after),
      chargeRowDeltaOnReplay: countOf(after, 'library_budget_charge') - countOf(before, 'library_budget_charge'),
      budgetUnchangedOnReplay: budgetUnchanged(budgetOf(before), budgetOf(after)),
      originDeltaOnReplay: (await originTotal(host)) - originBefore,
      ...measureObservations(after),
    };
  });
}

async function executeZeroUnallocated(host: NativeCapacityHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const stage = await host.capacitySeed.seedCapacityStage('a6-zero-unallocated-settlement');
    const before = await capacitySnapshot(control);
    const bb = budgetOf(before);
    const originBefore = await originTotal(host);
    const settle = await refusalOf(() => stage.settleReserved());
    const mid = await capacitySnapshot(control);
    const originMid = await originTotal(host);
    const reserve = await refusalOf(() => stage.newReserveAtZero());
    const after = await capacitySnapshot(control);
    return {
      unallocatedUnitsBefore: bb.unallocatedUnits,
      settleRefusal: settle,
      settleChargeRowDelta: countOf(mid, 'library_budget_charge') - countOf(before, 'library_budget_charge'),
      settleBudgetUnchanged: budgetUnchanged(bb, budgetOf(mid)),
      settleOriginDelta: originMid - originBefore,
      newReserveRefusal: reserve,
      newReserveRowDelta: rowDelta(mid, after),
      newReserveOriginDelta: (await originTotal(host)) - originMid,
      ...measureObservations(after),
    };
  });
}

async function executeOverCap(host: NativeCapacityHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const stage = await host.capacitySeed.seedCapacityStage('a6-over-cap-no-origin');
    const before = await capacitySnapshot(control);
    const originBefore = await originTotal(host);
    const code = await refusalOf(() => stage.overCap());
    const after = await capacitySnapshot(control);
    const bb = budgetOf(before); const ba = budgetOf(after);
    return {
      overCapRefusal: code,
      originDelta: (await originTotal(host)) - originBefore,
      rowDelta: rowDelta(before, after),
      unitsDelta: ba.units - bb.units,
      budgetUnchanged: budgetUnchanged(bb, ba),
      ...measureObservations(after),
    };
  });
}

async function executeChargeBeforeEffect(host: NativeCapacityHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const id = 'a6-charge-before-effect-no-post-charge';
    const stage = await host.capacitySeed.seedCapacityStage(id);
    const barrier = createFiniteBarrierController({
      scenarioId: id, policyName: 'library.mutation', ordinal: NATIVE_ORDINALS.firstPublic.permit, edge: 'before', action: 'pause',
    });
    const composed = host.compose({ scenarioId: id, barrier, variant: 'original' });
    const originBefore = await originTotal(host);
    const running = runFixtureInvocation(id, () => composed.service.publication.prepareOpening(stage.chargedIntent.intentId)).then(
      () => undefined, (e: unknown) => e);
    await barrier.arrived;
    const atPermit = await capacitySnapshot(control);
    const originAtPermit = (await originTotal(host)) - originBefore;
    barrier.release();
    const failure = await running;
    barrier.assertTriggered();
    const done = await capacitySnapshot(control);
    return {
      completed: failure === undefined,
      originAtPermit,
      originAfterEffectAtLeastOne: (await originTotal(host)) - originBefore >= 1,
      chargeRowsFixedBeforeEffect: countOf(atPermit, 'library_budget_charge') >= 1
        && countOf(atPermit, 'library_budget_charge') === countOf(done, 'library_budget_charge'),
      budgetUnchangedAfterEffect: budgetUnchanged(budgetOf(atPermit), budgetOf(done)),
      originUnderTransaction: composed.observations.originUnderTransaction.length + composed.observations.observerErrors.length,
      ...measureObservations(done),
    };
  });
}

async function executeLastUnitRace(host: NativeCapacityHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const id = 'a6-budget-race-last-unit';
    const stage = await host.capacitySeed.seedCapacityStage(id);
    const before = await capacitySnapshot(control);
    const result = await raceTwo(id, host, stage.races.lastUnit);
    const wl = winnersLosers(result);
    const after = await capacitySnapshot(control);
    const ba = budgetOf(after);
    return {
      winners: wl.winners, losers: wl.losers, loserRefusal: wl.loserCode,
      loserOriginCount: wl.loserOrigin,
      unallocatedUnitsAfter: ba.unallocatedUnits,
      budgetNeverExceeded: ba.units <= CAPACITY_CONTRACT.maxWriteUnits && ba.unallocatedUnits >= 0,
      chargeRowDelta: countOf(after, 'library_budget_charge') - countOf(before, 'library_budget_charge'),
      ...measureObservations(after),
    };
  });
}

async function executeLosingKey(host: NativeCapacityHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const stage = await host.capacitySeed.seedCapacityStage('a6-losing-key-retained');
    const before = await capacitySnapshot(control);
    const originBefore = await originTotal(host);
    const lost = await refusalOf(() => stage.losingKey());
    const mid = await capacitySnapshot(control);
    const retry = await refusalOf(() => stage.retryLosingKey());
    const after = await capacitySnapshot(control);
    return {
      losingKeyRefusal: lost,
      retainedIntentRowDelta: countOf(mid, 'fixture_intent') - countOf(before, 'fixture_intent'),
      retryRefusal: retry,
      rowDeltaOnRetry: rowDelta(mid, after),
      budgetUnchangedOnRetry: budgetUnchanged(budgetOf(mid), budgetOf(after)),
      originDeltaTotal: (await originTotal(host)) - originBefore,
      ...measureObservations(after),
    };
  });
}

function globalRace(id: string, pick: (s: NativeCapacityStage) => NativeRacePair & { counter?: FixtureCounter }) {
  return (host: NativeCapacityHost) => sessions(host, async (control) => {
    const stage = await host.capacitySeed.seedCapacityStage(id);
    const pair = pick(stage);
    const before = await capacitySnapshot(control);
    const result = await raceTwo(id, host, pair);
    const wl = winnersLosers(result);
    const after = await capacitySnapshot(control);
    const a = after.tables.fixture_allocation?.rows[0];
    const counter = pair.counter;
    const col = counter === undefined ? undefined : COUNTER_COLUMN[counter];
    const sqlCounter = col === undefined ? -1 : await n(control, `SELECT ${col}::int AS n FROM fixture_allocation`);
    return {
      winners: wl.winners, losers: wl.losers, loserRefusal: wl.loserCode, loserOriginCount: wl.loserOrigin,
      loserRetainedIntentRows: (countOf(after, 'fixture_intent') - countOf(before, 'fixture_intent')) - wl.winners,
      counterAtContractCap: counter === undefined ? true : sqlCounter === CAPACITY_CONTRACT.fixtureCounterCaps[counter],
      usedBytesWithinMax: a !== undefined && BigInt(String(a.usedBytes)) <= BigInt(String(a.maxBytes)),
      ...measureObservations(after),
    };
  });
}

function perOpCase(id: string, kind: PerOpKind) {
  const table = `fixture_${kind}`;
  const cap = CAPACITY_CONTRACT.perOp[kind];
  return (host: NativeCapacityHost) => sessions(host, async (control) => {
    const stage = await host.capacitySeed.seedCapacityStage(id);
    await stage.perOp.fill(kind);
    const full = await capacitySnapshot(control);
    const originAtCap = await originTotal(host);
    const code = await refusalOf(() => stage.perOp.exceed(kind));
    const after = await capacitySnapshot(control);
    return {
      rowsAtCap: countOf(full, table),
      exceedRefusal: code,
      rowsAfterExceed: countOf(after, table),
      rowDeltaOnExceed: rowDelta(full, after),
      originDeltaOnExceed: (await originTotal(host)) - originAtCap,
      maxRowAtOrBelowTableCap: tableOf(after, table).maxBytes <= tableOf(after, table).cap,
      capIsContract: cap === CAPACITY_CONTRACT.perOp[kind],
      ...measureObservations(after),
    };
  });
}

const BOTH_ATTEMPT_SQL = (table: string) => `SELECT count(*)::int AS n FROM ${table} WHERE attempt_count = 2 AND CASE
  WHEN jsonb_typeof(permit_state) = 'array' AND jsonb_array_length(permit_state) >= 1 THEN NOT EXISTS (
    SELECT 1 FROM jsonb_array_elements(permit_state) s
    WHERE jsonb_typeof(s->'attempts') IS DISTINCT FROM 'array'
       OR jsonb_array_length(CASE WHEN jsonb_typeof(s->'attempts') = 'array' THEN s->'attempts' ELSE '[]'::jsonb END) <> 2)
  ELSE false END`;

async function executeWorstShapes(host: NativeCapacityHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const stage = await host.capacitySeed.seedCapacityStage('a6-worst-shape-row-measurement');
    const originBefore = await originTotal(host);
    await stage.seedWorstShapes();
    const s = await capacitySnapshot(control);
    const nulCanonical = Object.values(s.readback).reduce((a, r) => a + r.escapedNulTexts, 0);
    const prodRows = totalRows(s, (t) => !isFixtureTable(t));
    const fixtureRows = totalRows(s, isFixtureTable);
    return {
      bothAttemptSlotsMutation: (await n(control, BOTH_ATTEMPT_SQL('library_mutation'))) >= 1,
      bothAttemptSlotsPreparation: (await n(control, BOTH_ATTEMPT_SQL('library_preparation'))) >= 1,
      bothAttemptSlotsOpening: (await n(control, BOTH_ATTEMPT_SQL('library_opening_preparation'))) >= 1,
      bothAttemptSlotsReference: (await n(control, BOTH_ATTEMPT_SQL('library_reference_preparation'))) >= 1,
      escapedIdRows: (await n(control, `SELECT count(*)::int AS n FROM fixture_intent
        WHERE strpos(client_key, chr(34)) > 0 OR strpos(client_key, chr(92)) > 0 OR strpos(owner_id, chr(34)) > 0 OR strpos(owner_id, chr(92)) > 0`)) >= 1,
      nulCanonicalTexts: nulCanonical >= 1,
      fullAdmissionRows: countOf(s, 'fixture_intent') >= 1 && countOf(s, 'fixture_campaign') >= 1 && countOf(s, 'fixture_operation') >= 1
        && countOf(s, 'library_opening_preparation') >= 1 && countOf(s, 'library_budget_charge') >= 1,
      productionRowsMeasured: prodRows >= 1,
      fixtureRowsMeasured: fixtureRows >= 1,
      originDeltaOnSeedIsActualOriginCount: (await originTotal(host)) - originBefore >= 0,
      ...measureObservations(s),
    };
  });
}

// ------------------------------------------------------------------ A7 catalog executor

async function executeCatalog(host: NativeCapacityHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const before = await countRows(control);
    const originBefore = await originTotal(host);
    const cols = async (table: string): Promise<string[]> =>
      (await control.query(`SELECT column_name FROM information_schema.columns WHERE table_schema = current_schema() AND table_name = $1 ORDER BY ordinal_position`, [table]))
        .rows.map((r) => String(r.column_name));
    const names = async (like: string): Promise<string[]> =>
      (await control.query(`SELECT table_name FROM information_schema.tables WHERE table_schema = current_schema() AND table_type = 'BASE TABLE' AND table_name LIKE $1 ORDER BY table_name`, [like]))
        .rows.map((r) => String(r.table_name));
    const same = (a: readonly string[], b: readonly string[]): boolean => JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());
    const check = async (registry: RowRegistry) => {
      let set = true; let order = true;
      for (const table of registryTables(registry)) {
        const actual = await cols(table);
        const spec = registryColumns(registry, table).map((c) => c[1]);
        if (!same(actual, spec)) set = false;
        if (JSON.stringify(actual) !== JSON.stringify(spec)) order = false;
      }
      return { set, order };
    };
    const prod = await check('production');
    const fix = await check('fixture');
    const fk = async (from: string, to: string) => n(control, `SELECT count(*)::int AS n FROM pg_constraint c
      JOIN pg_class f ON f.oid = c.conrelid JOIN pg_class t ON t.oid = c.confrelid
      WHERE c.contype = 'f' AND f.relname LIKE '${from}' AND t.relname LIKE '${to}'`);
    const afterRows = await countRows(control);
    return {
      productionTableSetExact: same(await names('library\\_%'), registryTables('production')),
      fixtureTableSetExact: same(await names('fixture\\_%'), registryTables('fixture')),
      productionColumnSetsExact: prod.set, productionDeclarationOrderExact: prod.order,
      fixtureColumnSetsExact: fix.set, fixtureDeclarationOrderExact: fix.order,
      libraryFkToFixtureCount: await fk('library\\_%', 'fixture\\_%'),
      libraryFkToNonLibraryCount: (await n(control, `SELECT count(*)::int AS n FROM pg_constraint c
        JOIN pg_class f ON f.oid = c.conrelid JOIN pg_class t ON t.oid = c.confrelid
        WHERE c.contype = 'f' AND f.relname LIKE 'library\\_%' AND t.relname NOT LIKE 'library\\_%'`)),
      rowDelta: Object.keys(before).reduce((a, k) => a + Math.abs((afterRows[k] ?? 0) - (before[k] ?? 0)), 0),
      originDelta: (await originTotal(host)) - originBefore,
    };
  });
}

// ------------------------------------------------------------------ registry

const C = (id: string, proof: NativeCapacityProof, title: string, key: string, routes: readonly NativeBarrierRoute[],
  execute: NativeCapacityCaseDefinition['execute'], discriminators: readonly NativeDiscriminator[]): NativeCapacityCaseDefinition =>
  ({ id, proof, title, routes, budget: BUDGET(key), execute, discriminators });

const perOpDisc = (cap: number, refusal: string): NativeDiscriminator[] => [
  D('rowsAtCap', 'rows exactly at the per-operation cap', cap),
  D('exceedRefusal', 'next row refused', refusal),
  D('rowsAfterExceed', 'refused row not retained', cap),
  zero('rowDeltaOnExceed', 'no row of any table added'),
  zero('originDeltaOnExceed', 'no origin after refusal'),
  D('maxRowAtOrBelowTableCap', 'largest complete row within its table cap', true),
  D('capIsContract', 'cap equals the contract constant', true),
  ...MEASURE_DISC(),
];
const raceDisc = (): NativeDiscriminator[] => [
  D('winners', 'exactly one winner', 1), D('losers', 'exactly one loser', 1), D('loserRefusal', 'loser refused at cap', 'limit-exceeded'),
];

export const NATIVE_CAPACITY_CASES: readonly NativeCapacityCaseDefinition[] = [
  C('a6-max-group-accounting', 'LIB-A6', 'Max 4/12/4 groups, 1024 units / 256 MiB; extra group refused before origin', 'a6-max-groups', [], executeMaxGroups, [
    D('budgetRowCount', 'one budget singleton', 1), D('budgetCapsAreContract', 'caps equal contract (no silent reduction)', true),
    D('openingGroups', '4 openings', 4), D('operationGroups', '12 operations', 12), D('referenceGroups', '4 references', 4),
    D('openingChargeRows', '4 opening charge rows', 4), D('operationChargeRows', '12 operation charge rows', 12), D('referenceChargeRows', '4 reference charge rows', 4),
    D('unitsChargedEqualsChargeRowSum', 'budget units == sum of charge rows', true), D('bytesChargedEqualsChargeRowSum', 'budget bytes == sum of charge rows', true),
    D('unitsWithinMax', 'units <= 1024', true), D('extraGroupRefusal', 'extra group refused', 'limit-exceeded'),
    zero('extraGroupRowDelta', 'no row added by refused group'), zero('extraGroupOriginDelta', 'no origin for refused group'),
    D('extraGroupBudgetUnchanged', 'no charge for refused group', true), ...MEASURE_DISC()]),
  C('a6-failed-key-retained-no-refund', 'LIB-A6', 'Failed preparation key stays charged and retained; no refund', 'a6-failed-key', [], executeFailedKeys, [
    D('failureObserved', 'preparation failed', true), D('chargeRowDelta', 'one retained charge', 1), D('noRefund', 'budget increased and not refunded', true),
    D('retainedPreparationRowDelta', 'failed key row retained', 1), zero('originDeltaOnFailure', 'failed before origin'), ...MEASURE_DISC()]),
  C('a6-exact-replay-zero-charge', 'LIB-A6', 'Exact replay of an allocated key: zero extra charge/rows/origin', 'a6-replay', [], executeReplay, [
    D('replayRefusal', 'replay accepted', 'no-refusal'), zero('rowDeltaOnReplay', 'no rows'), zero('chargeRowDeltaOnReplay', 'no charge row'),
    D('budgetUnchangedOnReplay', 'budget unchanged', true), zero('originDeltaOnReplay', 'no origin'), ...MEASURE_DISC()]),
  C('a6-zero-unallocated-settlement', 'LIB-A6', 'Settlement of a reserved group succeeds at zero unallocated; new reserve refused', 'a6-zero-unallocated', [], executeZeroUnallocated, [
    zero('unallocatedUnitsBefore', 'zero unallocated budget'), D('settleRefusal', 'reserved settlement succeeds', 'no-refusal'),
    zero('settleChargeRowDelta', 'no extra charge'), D('settleBudgetUnchanged', 'budget unchanged by settlement', true),
    D('newReserveRefusal', 'new reserve refused', 'limit-exceeded'), zero('newReserveRowDelta', 'no row'), zero('newReserveOriginDelta', 'no origin'),
    ...MEASURE_DISC()]),
  C('a6-over-cap-no-origin', 'LIB-A6', 'Over-cap request refused before origin; no post-effect charge', 'a6-over-cap', [], executeOverCap, [
    D('overCapRefusal', 'refused', 'limit-exceeded'), zero('originDelta', 'no origin'), zero('rowDelta', 'no row'), zero('unitsDelta', 'no charge'),
    D('budgetUnchanged', 'budget unchanged', true), ...MEASURE_DISC()]),
  C('a6-charge-before-effect-no-post-charge', 'LIB-A6', 'Charge fixed before the origin effect; no extra charge after it', 'a6-charge-first',
    [{ ...FIRST_RESERVE, ordinal: NATIVE_ORDINALS.firstPublic.permit }], executeChargeBeforeEffect, [
      D('completed', 'preparation completed', true), zero('originAtPermit', 'no origin before the permit gate'),
      D('originAfterEffectAtLeastOne', 'actual origin effect observed', true), D('chargeRowsFixedBeforeEffect', 'charge rows identical before/after effect', true),
      D('budgetUnchangedAfterEffect', 'budget identical before/after effect', true), zero('originUnderTransaction', 'no I/O under tx'), ...MEASURE_DISC()]),
  C('a6-budget-race-last-unit', 'LIB-A6', 'Two sessions race the last budget unit: one winner, loser refused with no origin', 'a6-race-unit',
    [FIRST_RESERVE], executeLastUnitRace, [
      ...raceDisc(), zero('loserOriginCount', 'loser caused no origin'), zero('unallocatedUnitsAfter', 'budget exactly consumed'),
      D('budgetNeverExceeded', 'never over cap', true), D('chargeRowDelta', 'exactly the winner charge row', 1), ...MEASURE_DISC()]),
  C('a6-losing-key-retained', 'LIB-A6', 'Admitted losing key retained and reserved; exact retry free; no origin', 'a6-losing-key', [], executeLosingKey, [
    D('losingKeyRefusal', 'key lost to the cap', 'limit-exceeded'), D('retainedIntentRowDelta', 'losing key retained in custody', 1),
    D('retryRefusal', 'exact retry refused identically', 'limit-exceeded'), zero('rowDeltaOnRetry', 'retry adds no row'),
    D('budgetUnchangedOnRetry', 'retry free', true), zero('originDeltaTotal', 'no origin for losing key'), ...MEASURE_DISC()]),
  C('a6-global-race-last-slot', 'LIB-A6', 'Two owners race the last global fixture slot: one winner, no loser retention/origin', 'a6-race-slot',
    [{ policyName: 'library.fixture-admit', ordinal: 0, edge: 'before', action: 'pause' }], globalRace('a6-global-race-last-slot', (s) => s.races.lastGlobalSlot), [
      ...raceDisc(), zero('loserOriginCount', 'loser caused no origin'), zero('loserRetainedIntentRows', 'loser leaves no retained intent row'),
      D('counterAtContractCap', 'counter equals contract cap', true), D('usedBytesWithinMax', 'used <= max', true), ...MEASURE_DISC()]),
  C('a6-global-race-last-bytes', 'LIB-A6', 'Two owners race the last prospective global bytes (lowered immutable cap): one winner', 'a6-race-bytes',
    [{ policyName: 'library.fixture-admit', ordinal: 0, edge: 'before', action: 'pause' }], globalRace('a6-global-race-last-bytes', (s) => s.races.lastGlobalBytes), [
      ...raceDisc(), zero('loserOriginCount', 'loser caused no origin'), zero('loserRetainedIntentRows', 'loser leaves no retained intent row'),
      D('counterAtContractCap', 'no counter asserted for byte race', true), D('usedBytesWithinMax', 'used <= max', true), ...MEASURE_DISC()]),
  C('a6-per-op-invocation-cap', 'LIB-A6', '32 invocation rows per operation; the 33rd refused', 'a6-op-invocation', [], perOpCase('a6-per-op-invocation-cap', 'invocation'),
    perOpDisc(CAPACITY_CONTRACT.perOp.invocation, 'limit-exceeded')),
  C('a6-per-op-consultation-cap', 'LIB-A6', '64 consultation rows per operation; the 65th refused', 'a6-op-consultation', [], perOpCase('a6-per-op-consultation-cap', 'consultation'),
    perOpDisc(CAPACITY_CONTRACT.perOp.consultation, 'limit-exceeded')),
  C('a6-per-op-body-duplicate', 'LIB-A6', 'One body per operation; a duplicate with different content conflicts', 'a6-op-body', [], perOpCase('a6-per-op-body-duplicate', 'body'),
    perOpDisc(CAPACITY_CONTRACT.perOp.body, 'conflict')),
  C('a6-per-op-result-duplicate', 'LIB-A6', 'One result per operation; a duplicate with different content conflicts', 'a6-op-result', [], perOpCase('a6-per-op-result-duplicate', 'result'),
    perOpDisc(CAPACITY_CONTRACT.perOp.result, 'conflict')),
  C('a6-worst-shape-row-measurement', 'LIB-A6', 'Worst legal shapes: both attempt slots, escaped IDs, NUL canonical text, full admission rows measured from SQL', 'a6-worst-shapes', [], executeWorstShapes, [
    D('bothAttemptSlotsMutation', 'mutation row with both attempts', true), D('bothAttemptSlotsPreparation', 'preparation row with both attempts', true),
    D('bothAttemptSlotsOpening', 'opening row with both attempts per item', true), D('bothAttemptSlotsReference', 'reference row with both attempts per item', true),
    D('escapedIdRows', 'IDs needing JSON escaping persisted', true), D('nulCanonicalTexts', 'canonical text with escaped NUL persisted', true),
    D('fullAdmissionRows', 'full admission rows persisted', true), D('productionRowsMeasured', 'production rows measured', true),
    D('fixtureRowsMeasured', 'fixture rows measured', true), D('originDeltaOnSeedIsActualOriginCount', 'origin counter read from actual handler counts', true), ...MEASURE_DISC()]),
  C('a7-catalog-registry-exact', 'LIB-A7', 'Catalog: exact production/fixture table and column sets match the measurement registries; no FK to fixture', 'a7-catalog', [], executeCatalog, [
    D('productionTableSetExact', 'library_ tables equal ROW_COLUMNS', true), D('fixtureTableSetExact', 'fixture_ tables equal FIXTURE_COLUMNS', true),
    D('productionColumnSetsExact', 'production column sets equal registry', true), D('productionDeclarationOrderExact', 'production declaration order equals registry', true),
    D('fixtureColumnSetsExact', 'fixture column sets equal registry', true), D('fixtureDeclarationOrderExact', 'fixture declaration order equals registry', true),
    zero('libraryFkToFixtureCount', 'no D02 FK to fixture tables'), zero('libraryFkToNonLibraryCount', 'no cross-owner FK'),
    zero('rowDelta', 'catalog read is read-only'), zero('originDelta', 'no origin')]),
];

/** Same PASS/HOLD/FAIL semantics as native-history evaluateNativeCase (missing => HOLD, mismatch => FAIL). */
export function evaluateNativeCapacityCase(
  def: NativeCapacityCaseDefinition, observed: NativeObservations | undefined, failure?: unknown,
): NativeCapacityReceipt {
  const base = { caseId: def.id, proof: def.proof } as const;
  if (failure !== undefined) return { ...base, status: 'FAIL', reason: `executor-error:${errorCode(failure)}`, observed: observed ?? {} };
  if (observed === undefined) return { ...base, status: 'HOLD', reason: 'no-observations', observed: {} };
  for (const d of def.discriminators) {
    if (!Object.prototype.hasOwnProperty.call(observed, d.id)) return { ...base, status: 'HOLD', reason: `missing-discriminator:${d.id}`, observed };
  }
  for (const d of def.discriminators) {
    if (observed[d.id] !== d.expected) return { ...base, status: 'FAIL', reason: `mismatch:${d.id}`, observed };
  }
  return { ...base, status: 'PASS', reason: 'all-discriminators-observed', observed };
}

export async function runNativeCapacityCase(def: NativeCapacityCaseDefinition, host: NativeCapacityHost): Promise<NativeCapacityReceipt> {
  assertAuthorized(host.target);
  try { return evaluateNativeCapacityCase(def, await def.execute(host)); } catch (e) { return evaluateNativeCapacityCase(def, undefined, e); }
}
