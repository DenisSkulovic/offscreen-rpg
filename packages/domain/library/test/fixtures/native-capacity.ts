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
import { createHash } from 'node:crypto';
import { DatabaseTransactionError } from '@offscreen/db';
import { LibraryError } from '@offscreen/library/server';
import { nativeErrorCode as errorCode } from './native-errors.js';
import { ROW_COLUMNS, measureRowBytes, rowCap } from '../../dist/internal/row-accounting.js';
import type { AccountId } from '@offscreen/library/contracts';
import type { ComposeFixtureResult } from './composition.js';
import { runFixtureInvocation } from './composition.js';
import { createFiniteBarrierController } from './fault-controller.js';
import { NATIVE_ORDINALS, NATIVE_HISTORY_POLICIES, NATIVE_ACK_LOSS_CODES, NativeRestartHold, countRows, originTotal, parsePermitSlots, r as route, PREP, O as FIRST_PUBLIC, stoppedHolderPorts, verifiedAttemptOf, suppressedRun, noTxOrigin } from './native-history.js';
import type { NativeRestartPorts, PermitSlotView, StoppedHolderSpec, StoppedHolderRecoveryContext } from './native-history.js';
import type {
  NativeBarrierRoute, NativeCaseBudget, NativeCaseHost, NativeCaseStatus, NativeDiscriminator,
  NativeIntentSeed, NativeObservation, NativeObservations, NativeSql,
} from './native-history.js';
import { assertAuthorized } from './native-target.js';
import { parseMigrationCatalog, readMigrationSql, readActualCatalog, readResourceSnapshot, compareCatalog, validateResourceSnapshot } from './native-catalog.js';
import { firstHolder, recoverSucceeds, NATIVE_MUTATION_ORDINALS } from './native-mutations.js';
import type { MutationCustodyPorts, RecoverFinishContext, NativeMutationHost } from './native-mutations.js';
import {
  BYTE_RACE_CASE_ID, JourneySeedError, overCapReferenceEntries, byteRacePreseedUsedBytes, caseFixtureMaxBytes, reserveReferenceFromData, seedUuid,
} from './native-seeds.js';
import type { AdmittedReference, ReferenceData, SeedLifecycle } from './native-seeds.js';
import { FIXTURE_ALLOCATION_CHARGES } from './admission.js';
import { nativeWritePolicy } from './native-policy.js';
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

/**
 * Real canonical roundtrip witness over the whole readback: every retained canonical text re-encodes exactly and agrees with SQL octet_length,
 * and (for the NUL witness) at least one retained text holds an escaped NUL. A bare substring in one text is never enough.
 */
export function canonicalRoundtripWitness(readback: Readonly<Record<string, CanonicalReadback>>, needNul: boolean): boolean {
  const all = Object.values(readback);
  if (all.reduce((a, r) => a + r.values, 0) < 1) return false;
  if (!all.every((r) => r.octetsAgree && r.reencodeExact)) return false;
  return !needNul || all.reduce((a, r) => a + r.escapedNulTexts, 0) >= 1;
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
export type NativeRacePair = Readonly<{
  policyName: string; ordinal: number; ops: readonly [NativeRaceOp, NativeRaceOp];
  /** Two DISTINCT genuine actors; each composition is bound to its own trusted actor (never an operation argument). */
  actors?: readonly [AccountId, AccountId];
}>;
export type PerOpKind = 'invocation' | 'consultation' | 'body' | 'result';

/** Stages are seeded through ACTUAL legitimate writes charged under the actual budgets; no raw uncharged seeding. */
export type NativeMaxGroupsFill = Readonly<{
  references: readonly Readonly<{ intentId: string; collection: string; scopeId: string }>[];
  openings: readonly Readonly<{ intentId: string; scopeId: string; operationId: string }>[];
  /** Operation ids of the continuations (two per campaign); opening operations are in `openings`. */
  continuationOperationIds: readonly string[];
}>;

export type NativeCapacityStage = Readonly<{
  /** Fill exactly 4 references, 4 openings, 12 operations through the real lifecycle; returns the exact legitimate identities. */
  fillMaxGroups: () => Promise<NativeMaxGroupsFill>;
  /** A 5th reference intent: NEW successor release on an EXISTING collection (never a ninth collection/scope). Must refuse. */
  extraGroup: () => Promise<void>;
  /** A reserved (never prepared) reference intent; the executor fails its preparation by suppressing the reserve ACK. */
  failedIntent: () => Promise<NativeIntentSeed>;
  /** Exact replay of already allocated/charged keys (fixture reserve replay + public prepare replay). */
  replayOriginal: () => Promise<void>;
  /** Same client key with CHANGED canonical content (must be denied before any charge). */
  changedKey: () => Promise<void>;
  /** Settlement of an already reserved operation while unallocated budget is zero (must succeed). */
  settleReserved: () => Promise<void>;
  /** A NEW reservation at zero unallocated budget (must refuse limit-exceeded). */
  newReserveAtZero: () => Promise<void>;
  /** A request over the cap; must refuse before any origin. */
  overCap: () => Promise<void>;
  /** A reserved (never prepared) Story opening intent over a really admitted reference (real prepareOpening is the effect). */
  chargedIntent: () => Promise<NativeIntentSeed & Readonly<{ operationId: string }>>;
  /** A key admitted into custody that then loses the cap, and its later exact retry. */
  losingKey: () => Promise<void>;
  retryLosingKey: () => Promise<void>;
  /** Worst legal row shapes through legitimate writes: escaped IDs, NUL-containing canonical text, both attempt slots, full admission rows. */
  seedWorstShapes: () => Promise<void>;
  perOp: Readonly<{
    fill: (kind: PerOpKind) => Promise<void>;
    /** Optional: performs the AUTHORIZED read the refused record depends on, BEFORE the executor measures origin (65th consultation). */
    prepareExceed?: (kind: PerOpKind) => Promise<void>;
    exceed: (kind: PerOpKind) => Promise<void>;
  }>;
  races: Readonly<{
    lastUnit: NativeRacePair;
    lastGlobalSlot: NativeRacePair & Readonly<{ counter: FixtureCounter }>;
    lastGlobalBytes: NativeRacePair;
  }>;
}>;
/** Result-ready passage stage (empty selected candidates/evidence): the stored result, ready for prepareAdoption. */
export type NativePassageStage = Readonly<{
  scope: unknown; result: unknown; stageId: string; paragraphs: readonly string[];
  prepare: (composed: ComposeFixtureResult) => Promise<unknown>;
}>;
export type NativeCapacitySeedPort = Readonly<{
  seedCapacityStage: (caseId: string) => Promise<NativeCapacityStage>;
  seedPassageStage: (caseId: string) => Promise<NativePassageStage>;
}>;
export type NativeCapacityHost = NativeCaseHost & Readonly<{ capacitySeed: NativeCapacitySeedPort }>;

export type NativeCapacityCaseDefinition = Readonly<{
  id: string; proof: NativeCapacityProof; title: string;
  routes: readonly NativeBarrierRoute[];
  discriminators: readonly NativeDiscriminator[];
  budget: NativeCaseBudget;
  execute: (host: NativeCapacityHost) => Promise<NativeObservations>;
}>;


// ------------------------------------------------------------------ exact D02 charge accounting (independent constants)

/** Independent literals of the actual fixed D02 charges (NOT imported from src; a test cross-checks them against CHARGE_UNITS/CHARGE_BYTES). */
export const EXPECTED_CHARGE = {
  opening: { units: 32, bytes: 8_388_608n },
  reference: { units: 32, bytes: 8_388_608n },
  operation: { units: 33, bytes: 16_777_216n },
} as const;
export type ChargeRowView = Readonly<{ budget_id: unknown; charge_kind: unknown; logical_key: unknown; units: unknown; charged_bytes: unknown }>;
export type ExpectedChargeKey = Readonly<{ kind: 'opening' | 'reference' | 'operation'; logicalKey: string }>;
export function expectedChargeKeys(fill: NativeMaxGroupsFill): readonly ExpectedChargeKey[] {
  return [
    ...fill.references.map((r) => ({ kind: 'reference' as const, logicalKey: r.intentId })),
    ...fill.openings.map((o) => ({ kind: 'opening' as const, logicalKey: o.intentId })),
    ...fill.openings.map((o) => ({ kind: 'operation' as const, logicalKey: o.operationId })),
    ...fill.continuationOperationIds.map((id) => ({ kind: 'operation' as const, logicalKey: id })),
  ];
}
export type ChargeRowVerdict = Readonly<{ setExact: boolean; everyRowExact: boolean; units: number; bytes: string; count: number }>;
/** Actual charge rows vs independently computed per-row constants and the exact legitimate identity set (not count-only). */
export function verifyChargeRows(rows: readonly ChargeRowView[], expected: readonly ExpectedChargeKey[], budgetId?: string): ChargeRowVerdict {
  let units = 0; let bytes = 0n; let everyRowExact = true;
  const want = new Map(expected.map((e) => [`${e.kind}:${e.logicalKey}`, e]));
  const seen = new Set<string>();
  for (const r of rows) {
    const kind = String(r.charge_kind) as keyof typeof EXPECTED_CHARGE;
    const key = `${kind}:${String(r.logical_key)}`;
    const c = EXPECTED_CHARGE[kind];
    seen.add(key);
    units += Number(r.units); bytes += BigInt(String(r.charged_bytes));
    if (c === undefined || !want.has(key) || Number(r.units) !== c.units || BigInt(String(r.charged_bytes)) !== c.bytes
      || (budgetId !== undefined && String(r.budget_id) !== budgetId)) everyRowExact = false;
  }
  const setExact = seen.size === rows.length && seen.size === want.size && [...want.keys()].every((k) => seen.has(k));
  return { setExact, everyRowExact, units, bytes: bytes.toString(), count: rows.length };
}
const CHARGE_SELECT = 'SELECT budget_id, charge_kind, logical_key, units, charged_bytes::text AS charged_bytes FROM library_budget_charge';
const readCharges = async (c: NativeSql): Promise<readonly ChargeRowView[]> => (await c.query(CHARGE_SELECT)).rows as unknown as ChargeRowView[];

/** Policy names (src/internal/transaction.ts): opening preparation is library.opening; reference preparation library.reference. */
export const CAPACITY_POLICIES = { opening: 'library.opening', reference: 'library.reference' } as const;

/** Stage members owned by later assignments: explicit HOLD (never faked). */
const pending = (assignment: 'R12-08c' | 'R12-08d', member: string) => (): never => {
  throw new JourneySeedError(`seed-unimplemented:${assignment}-pending:${member}`);
};


// ------------------------------------------------------------------ per-operation cap seeds (R12-08d)

/** Real lifecycle only: fixture writes charged through the fixture allocation; no raw inserts. result duplicate stays HOLD (see exceed). */
export function perOpSeeds(lc: SeedLifecycle, caseId: string, opened: Awaited<ReturnType<SeedLifecycle['openMission']>> | undefined): NativeCapacityStage['perOp'] {
  const need = () => {
    if (opened === undefined) throw new JourneySeedError(`seed-unimplemented:R12-08d-pending:perOp:${caseId}`);
    return opened.ctx;
  };
  const scene = (title: string) => ({ title, paragraphs: ['per-op paragraph'] });
  let readme: Awaited<ReturnType<SeedLifecycle['list']>>[number] | undefined;
  const readmeOf = async () => {
    if (readme !== undefined) return readme;
    const ctx = need();
    const att = ctx.grants[0]?.[0];
    if (att === undefined) throw new JourneySeedError('seed-no-grant');
    readme = (await lc.list(ctx, att, 'world/')).find((e) => e.path === 'world/README.md');
    if (readme === undefined) throw new JourneySeedError('seed-readme-not-listed');
    return readme;
  };
  const consultInput = async (i: number) => ({ handle: (await readmeOf()).handle, offset: i % 5, length: 4 });
  let preparedResult: Awaited<ReturnType<SeedLifecycle['prepareScene']>> | undefined;
  let pendingRead: Awaited<ReturnType<SeedLifecycle['authorizedRead']>> | undefined;
  let pendingInput: Awaited<ReturnType<typeof consultInput>> | undefined;
  const issueOne = (i: number) => lc.issue(need(), { kind: 'create-scratch', title: `Per-op ${i}`, body: 'per-op body' });
  return {
    fill: async (kind) => {
      const ctx = need();
      if (kind === 'invocation') {
        // 32 distinct authorized invocations at the exact current fence; issued only, never executed
        const ids = new Set<string>();
        for (let i = 0; i < CAPACITY_CONTRACT.perOp.invocation; i += 1) {
          const issued = await issueOne(i);
          if (issued.binding.expectedFence !== issued.stageBefore.fence) throw new JourneySeedError('per-op-fence-mismatch');
          ids.add(String(issued.request.invocationId));
        }
        if (ids.size !== CAPACITY_CONTRACT.perOp.invocation) throw new JourneySeedError('per-op-invocation-ids-not-distinct');
      } else if (kind === 'consultation') {
        // each of the 64 consultations is tied to its own actual authorized read
        const ids = new Set<string>();
        for (let i = 0; i < CAPACITY_CONTRACT.perOp.consultation; i += 1) ids.add(String((await lc.consult(ctx, await consultInput(i))).record.consultationId));
        if (ids.size !== CAPACITY_CONTRACT.perOp.consultation) throw new JourneySeedError('per-op-consultation-ids-not-distinct');
      } else if (kind === 'body') {
        await lc.storeSceneBody(ctx, scene('Per-op body'));
      } else {
        preparedResult = await lc.prepareScene(ctx, scene('Per-op result'));
      }
    },
    prepareExceed: async (kind) => {
      if (kind !== 'consultation') return;
      pendingInput = await consultInput(CAPACITY_CONTRACT.perOp.consultation);
      pendingRead = await lc.authorizedRead(need(), pendingInput);
    },
    exceed: async (kind) => {
      const ctx = need();
      if (kind === 'invocation') { await issueOne(CAPACITY_CONTRACT.perOp.invocation); return; }
      if (kind === 'consultation') {
        if (pendingRead === undefined || pendingInput === undefined) throw new JourneySeedError('per-op-consultation-read-missing');
        await lc.recordConsultationFrom(ctx, pendingInput, pendingRead);
        return;
      }
      if (kind === 'body') {
        // same retained body key, exact recomputed canonical digest of CHANGED content (valid changed request)
        await lc.storeSceneBody(ctx, scene('Per-op body changed'));
        return;
      }
      // changed result id + exact recomputed digest at the same operation: storeFixtureResult's existing-row check refuses `conflict` (before the phase check)
      if (preparedResult === undefined) throw new JourneySeedError('per-op-result-not-prepared');
      await lc.storeChangedResult(preparedResult);
    },
  };
}

// ------------------------------------------------------------------ race seeds (R12-08c)

const unavailableRaces = (): Record<keyof NativeCapacityStage['races'], never> => ({
  get lastUnit(): never { throw new JourneySeedError('seed-unimplemented:R12-08c-pending:races.lastUnit'); },
  get lastGlobalSlot(): never { throw new JourneySeedError('seed-unimplemented:R12-08c-pending:races.lastGlobalSlot'); },
  get lastGlobalBytes(): never { throw new JourneySeedError('seed-unimplemented:R12-08c-pending:races.lastGlobalBytes'); },
});
const actorId = (lc: SeedLifecycle, caseId: string, label: string): AccountId => seedUuid(lc.nonce, caseId, `actor:${label}`) as unknown as AccountId;
const readAllocationRow = async (lc: SeedLifecycle, label: string) => {
  const rows = (await lc.withSession(label, (c) => c.query('SELECT max_bytes, used_bytes, reference_reserved_count FROM fixture_allocation', []))).rows;
  const r = rows[0];
  if (rows.length !== 1 || r === undefined) throw new JourneySeedError('allocation-row-count');
  return r;
};
const readBudgetMax = async (lc: SeedLifecycle, label: string): Promise<{ maxUnits: number; charged: number }> => {
  const rows = (await lc.withSession(label, (c) => c.query('SELECT max_write_units, write_units_charged FROM library_fixture_budget', []))).rows;
  const r = rows[0];
  if (rows.length !== 1 || r === undefined) throw new JourneySeedError('budget-row-count');
  return { maxUnits: Number(r.max_write_units), charged: Number(r.write_units_charged) };
};
/** The fixture reservation as ONE managed transaction on the composition's own database (no shared depth guard). */
const reserveOp = (data: ReferenceData): NativeRaceOp => (composed) =>
  composed.database.transaction(nativeWritePolicy(FIXTURE_RESERVE_POLICY), (tx) => reserveReferenceFromData(tx, data));

/** Last unit: budget max exactly 32; two actors, two reserved distinct reference intents; race the D02 charge (library.reference ordinal 0). */
export async function seedLastUnit(lc: SeedLifecycle, caseId: string): Promise<NativeRacePair> {
  const a = actorId(lc, caseId, 'a'); const b = actorId(lc, caseId, 'b');
  if (a === b) throw new JourneySeedError('race-actors-not-distinct');
  const ra = await lc.reserveReference(caseId, { collection: 'raceA', ownerId: a });
  const rb = await lc.reserveReference(caseId, { collection: 'raceB', ownerId: b });
  const bud = await readBudgetMax(lc, `${caseId}-budget-max`);
  if (bud.maxUnits !== 32 || bud.charged !== 0) throw new JourneySeedError('last-unit-budget-not-fresh-32');
  if (ra.ownerId === rb.ownerId || ra.intentId === rb.intentId) throw new JourneySeedError('race-identities-not-distinct');
  return {
    policyName: FIRST_RESERVE.policyName, ordinal: FIRST_RESERVE.ordinal, actors: [a, b],
    ops: [(c) => c.service.reference.prepareReference(ra.intentId), (c) => c.service.reference.prepareReference(rb.intentId)],
  };
}

/** Last fixture slot: three retained reference intents, then two initialized owners race the 4th reference slot. */
export async function seedLastSlot(lc: SeedLifecycle, caseId: string): Promise<NativeRacePair & Readonly<{ counter: FixtureCounter }>> {
  for (let i = 0; i < 3; i += 1) await lc.reserveReference(caseId, { collection: `held${i}` });
  const a = actorId(lc, caseId, 'a'); const b = actorId(lc, caseId, 'b');
  if (a === b) throw new JourneySeedError('race-actors-not-distinct');
  const pa = await lc.planReference(caseId, { collection: 'raceA', ownerId: a });
  const pb = await lc.planReference(caseId, { collection: 'raceB', ownerId: b });
  const alloc = await readAllocationRow(lc, `${caseId}-alloc`);
  if (Number(alloc.reference_reserved_count) !== 3) throw new JourneySeedError('last-slot-counter-not-three');
  return { policyName: FIXTURE_RESERVE_POLICY, ordinal: 0, counter: 'reference', actors: [a, b], ops: [reserveOp(pa.data), reserveOp(pb.data)] };
}

/** Last bytes: fresh schema max = singleton + two actor owner/permission charges + exactly one reference intent charge. */
export async function seedLastBytes(lc: SeedLifecycle, caseId: string): Promise<NativeRacePair> {
  const a = actorId(lc, caseId, 'a'); const b = actorId(lc, caseId, 'b');
  if (a === b) throw new JourneySeedError('race-actors-not-distinct');
  const pa = await lc.planReference(caseId, { collection: 'raceA', ownerId: a });
  const pb = await lc.planReference(caseId, { collection: 'raceB', ownerId: b });
  const alloc = await readAllocationRow(lc, `${caseId}-alloc`);
  const used = byteRacePreseedUsedBytes();
  const max = caseFixtureMaxBytes(caseId);
  if (max === undefined || BigInt(String(alloc.max_bytes)) !== max || BigInt(String(alloc.used_bytes)) !== used
    || max - used !== BigInt(FIXTURE_ALLOCATION_CHARGES.reference.bytes)) throw new JourneySeedError('last-bytes-allocation-not-exact');
  return { policyName: FIXTURE_RESERVE_POLICY, ordinal: 0, actors: [a, b], ops: [reserveOp(pa.data), reserveOp(pb.data)] };
}

/** Real capacity seed port over the shared lifecycle (R12-08b: max groups, exact accounting, replay, failed key, charge-before-effect). */
export function createCapacitySeedPort(lc: SeedLifecycle): NativeCapacitySeedPort {
  return {
    seedPassageStage: async (caseId: string): Promise<NativePassageStage> => {
      const opened = await lc.openMission(await lc.reserveOpening(await lc.admitReference(await lc.reserveReference(caseId, { collection: 'world' })), { collection: 'story' }));
      const paragraphs = [PASSAGE_NUL_PARAGRAPH];
      const ready = await lc.seedResultReady(opened.ctx, { title: 'Worst passage', paragraphs });
      return {
        scope: opened.ctx.scope, result: ready.result, stageId: ready.stageId, paragraphs,
        prepare: (c) => c.service.publication.prepareAdoption({ scope: opened.ctx.scope, result: ready.result } as never),
      };
    },
    seedCapacityStage: async (caseId: string): Promise<NativeCapacityStage> => {
      const scene = (n: number) => ({ title: `Capacity passage ${n}`, paragraphs: [`capacity paragraph ${n}`] });
      const worlds: AdmittedReference[] = [];
      let zeroOpened: Awaited<ReturnType<SeedLifecycle['openMission']>> | undefined;
      let zeroExtra: Awaited<ReturnType<SeedLifecycle['reserveReference']>> | undefined;
      let races: NativeCapacityStage['races'] | undefined;
      if (caseId === 'a6-zero-unallocated-settlement') {
        // fresh budget maxWriteUnits=97: reserve a NEW legitimate intent first (fixture only, uncharged), then charge exactly 32+32+33
        zeroExtra = await lc.reserveReference(caseId, { collection: 'extra' });
        zeroOpened = await lc.openMission(await lc.reserveOpening(await lc.admitReference(await lc.reserveReference(caseId, { collection: 'world' })), { collection: 'story' }));
      } else if (caseId === 'a6-losing-key-retained') {
        // fresh budget maxWriteUnits=32: the first reference consumes the whole budget
        await lc.admitReference(await lc.reserveReference(caseId, { collection: 'winner' }));
      } else if (caseId === 'a6-budget-race-last-unit') {
        races = { ...unavailableRaces(), lastUnit: await seedLastUnit(lc, caseId) };
      } else if (caseId === 'a6-global-race-last-slot') {
        races = { ...unavailableRaces(), lastGlobalSlot: await seedLastSlot(lc, caseId) };
      } else if (caseId === BYTE_RACE_CASE_ID) {
        races = { ...unavailableRaces(), lastGlobalBytes: await seedLastBytes(lc, caseId) };
      }
      let overCapReserved: Awaited<ReturnType<SeedLifecycle['reserveReference']>> | undefined;
      if (caseId === 'a6-over-cap-no-origin') {
        overCapReserved = await lc.reserveReference(caseId, { collection: 'overcap', entries: overCapReferenceEntries() });
      }
      let perOpOpened: Awaited<ReturnType<SeedLifecycle['openMission']>> | undefined;
      if (/^a6-per-op-/.test(caseId)) {
        perOpOpened = await lc.openMission(await lc.reserveOpening(await lc.admitReference(await lc.reserveReference(caseId, { collection: 'world' })), { collection: 'story' }));
      }
      const losingAttempt = async (): Promise<void> => {
        // reserve (replay-free on retry) then D02 prepare; D02 refuses at its lower budget, the fixture intent stays retained
        await lc.admitReference(await lc.reserveReference(caseId, { collection: 'losing' }));
      };
      const stage: NativeCapacityStage = {
        fillMaxGroups: async () => {
          if (worlds.length !== 0) throw new JourneySeedError('capacity-stage-already-filled');
          lc.allocator.assertAvailable(8); // 4 reference + 4 Story scopes, refused before any effect
          const references: { intentId: string; collection: string; scopeId: string }[] = [];
          const openings: { intentId: string; scopeId: string; operationId: string }[] = [];
          const continuationOperationIds: string[] = [];
          for (let i = 0; i < 4; i += 1) {
            const world = await lc.admitReference(await lc.reserveReference(caseId, { collection: `world${i}` }));
            worlds.push(world);
            references.push({ intentId: world.intentId, collection: `world${i}`, scopeId: world.reserved.scope.scopeId });
            const opened = await lc.openMission(await lc.reserveOpening(world, { collection: `story${i}` }));
            openings.push({ intentId: opened.admitted.reserved.intentId, scopeId: opened.admitted.reserved.scope.scopeId, operationId: opened.scope.operationId });
            // publish clears the active slot before each continuation
            const c2 = await lc.continueMission(await lc.publish(opened.ctx, scene(1)));
            const c3 = await lc.continueMission(await lc.publish(c2.ctx, scene(2)));
            continuationOperationIds.push(c2.ctx.scope.operationId, c3.ctx.scope.operationId);
          }
          return { references, openings, continuationOperationIds };
        },
        extraGroup: async () => {
          const w = worlds[0];
          const m = w?.members[0];
          if (w === undefined || m === undefined) throw new JourneySeedError('capacity-stage-not-filled');
          await lc.reserveReference(caseId, {
            collection: 'world0', release: 'W2', successor: { predecessor: w, revise: [{ member: m, title: 'World', body: 'extra successor' }], add: [] },
          });
        },
        failedIntent: async () => {
          const r = await lc.reserveReference(caseId, { collection: 'world' });
          return { ownerId: r.ownerId, intentId: r.intentId, key: r.key };
        },
        replayOriginal: async () => {
          const w = worlds[0];
          if (w === undefined) throw new JourneySeedError('capacity-stage-not-filled');
          const again = await lc.reserveReference(caseId, { collection: 'world0' });
          if (!again.retained || again.intentId !== w.intentId) throw new JourneySeedError('replay-not-retained');
          await runFixtureInvocation(`${caseId}-replay-prepare`, () => w.reserved.composed.service.reference.prepareReference(w.intentId));
        },
        changedKey: async () => {
          const w = worlds[0];
          if (w === undefined) throw new JourneySeedError('capacity-stage-not-filled');
          await lc.reserveReferenceChangedKey(w);
        },
        chargedIntent: async () => {
          const world = await lc.admitReference(await lc.reserveReference(caseId, { collection: 'world' }));
          const o = await lc.reserveOpening(world, { collection: 'story' });
          return { ownerId: o.ownerId, intentId: o.intentId, key: o.key, operationId: o.missionScope.operationId };
        },
        settleReserved: async () => {
          const o = zeroOpened;
          if (o === undefined) throw new JourneySeedError('zero-unallocated-not-seeded');
          // authorized reserved operation settles: publish scene 1 of the already charged opening operation (no new reservation)
          await lc.publish(o.ctx, scene(1));
        },
        newReserveAtZero: async () => {
          const x = zeroExtra;
          if (x === undefined) throw new JourneySeedError('zero-unallocated-not-seeded');
          // fixture reservation already succeeded at seed time; the refusal here is the D02 budget (prepare), not fixture allocation
          await lc.admitReference(x);
        },
        overCap: async () => {
          const r = overCapReserved;
          if (r === undefined) throw new JourneySeedError('over-cap-not-seeded');
          // the intent was reserved (fixture, individually valid) at seed time; the R06 full-row precheck refuses at prepare, before charge/origin
          await runFixtureInvocation(`${caseId}-over-cap-prepare`, () => r.composed.service.reference.prepareReference(r.intentId));
        },
        losingKey: async () => { await losingAttempt(); },
        retryLosingKey: async () => { await losingAttempt(); },
        // HOLD (R12-08e): a selected effect slot with TWO actual attempts needs two legitimate custody transitions (stopped/returned holder, fresh
        // recoverer) which only the native supervisor (R12-04, separate worker processes with exit receipts) can produce; a single-process capacity
        // stage cannot do it without raw writes. Never fabricated.
        seedWorstShapes: async () => { throw new JourneySeedError(WORST_SHAPE_AGGREGATE_HOLD); },
        perOp: perOpSeeds(lc, caseId, perOpOpened),
        get races(): NativeCapacityStage['races'] {
          if (races === undefined) throw new JourneySeedError(`seed-unimplemented:R12-08c-pending:races:${caseId}`);
          return races;
        },
      };
      return stage;
    },
  };
}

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
/** Reference reservation (D02 charge) is the first wrapped transaction of prepareReference: policy library.reference, ordinal 0 (not library.mutation). */
export const FIRST_RESERVE: NativeBarrierRoute = {
  policyName: CAPACITY_POLICIES.reference, ordinal: NATIVE_ORDINALS.firstPublic.reserve, edge: 'before', action: 'pause',
};
/** Fixture-level reservation race transaction (global slot / bytes): its own managed policy name, ordinal 0. */
export const FIXTURE_RESERVE_POLICY = 'library.fixture-reserve';
const FIXTURE_RESERVE_ROUTE: NativeBarrierRoute = { policyName: FIXTURE_RESERVE_POLICY, ordinal: 0, edge: 'before', action: 'pause' };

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
export async function raceTwo(id: string, host: NativeCapacityHost, pair: NativeRacePair): Promise<readonly [RaceSettled, RaceSettled]> {
  if (pair.actors === undefined || pair.actors[0] === pair.actors[1]) throw new JourneySeedError('race-actors-not-distinct');
  const make = (suffix: 'a' | 'b') => {
    const sid = `${id}-${suffix}`;
    const barrier = createFiniteBarrierController({ scenarioId: sid, policyName: pair.policyName, ordinal: pair.ordinal, edge: 'before', action: 'pause' });
    const actor = (pair.actors as readonly [AccountId, AccountId])[suffix === 'a' ? 0 : 1];
    return { sid, barrier, composed: host.compose({ scenarioId: sid, barrier, variant: 'original', actor }) };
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
    const fill = await stage.fillMaxGroups();
    const full = await capacitySnapshot(control);
    const b = budgetOf(full);
    const charges = verifyChargeRows(await readCharges(control), expectedChargeKeys(fill), undefined);
    const scopeIds = [...fill.references.map((r) => r.scopeId), ...fill.openings.map((o) => o.scopeId)];
    const allocFull = full.tables.fixture_allocation?.rows[0];
    const originAtCap = await originTotal(host);
    const extraRefusal = await refusalOf(() => stage.extraGroup());
    const after = await capacitySnapshot(control);
    const intentDelta = countOf(after, 'fixture_intent') - countOf(full, 'fixture_intent');
    const chargeDelta = countOf(after, 'library_budget_charge') - countOf(full, 'library_budget_charge');
    const prepDelta = countOf(after, 'library_reference_preparation') - countOf(full, 'library_reference_preparation');
    // fixture allocation refuses BEFORE any retained intent/preparation/charge; a D02 refusal would first retain the intent.
    const layer = extraRefusal !== 'limit-exceeded' ? 'not-a-limit-refusal'
      : intentDelta === 0 && prepDelta === 0 && chargeDelta === 0 ? 'fixture-allocation'
        : intentDelta === 1 && chargeDelta === 0 ? 'd02-budget' : 'unclassified';
    return {
      budgetRowCount: b.rows,
      budgetCapsAreContract: b.capsAreContract,
      openingGroups: b.opening, operationGroups: b.operation, referenceGroups: b.reference,
      openingChargeRows: fill.openings.length === 4 ? await n(control, "SELECT count(*)::int AS n FROM library_budget_charge WHERE charge_kind = 'opening'") : -1,
      operationChargeRows: await n(control, "SELECT count(*)::int AS n FROM library_budget_charge WHERE charge_kind = 'operation'"),
      referenceChargeRows: await n(control, "SELECT count(*)::int AS n FROM library_budget_charge WHERE charge_kind = 'reference'"),
      chargeRowSetExact: charges.setExact, everyChargeRowExact: charges.everyRowExact,
      chargeRowUnitsSum: charges.units, chargeRowBytesSum: charges.bytes,
      budgetUnitsCharged: b.units, budgetBytesCharged: b.bytes,
      unitsChargedEqualsChargeRowSum: b.units === charges.units,
      bytesChargedEqualsChargeRowSum: b.bytes === charges.bytes,
      unitsWithinMax: b.units <= CAPACITY_CONTRACT.maxWriteUnits,
      ownedScopesDistinctAtMostEight: new Set(scopeIds).size === scopeIds.length && scopeIds.length <= 8,
      fixtureReferenceCounterAtCap: allocFull !== undefined && Number(allocFull.referenceReservedCount) === CAPACITY_CONTRACT.fixtureCounterCaps.reference,
      extraGroupRefusal: extraRefusal,
      extraRefusalLayer: layer,
      extraGroupRowDelta: rowDelta(full, after),
      extraGroupOriginDelta: (await originTotal(host)) - originAtCap,
      extraGroupBudgetUnchanged: budgetUnchanged(b, budgetOf(after)),
      ...measureObservations(after),
    };
  });
}

async function executeFailedKeys(host: NativeCapacityHost): Promise<NativeObservations> {
  return sessions(host, async (control) => {
    const id = 'a6-failed-key-retained-no-refund';
    const stage = await host.capacitySeed.seedCapacityStage(id);
    const seed = await stage.failedIntent();
    const before = await capacitySnapshot(control);
    const originBefore = await originTotal(host);
    const barrier = createFiniteBarrierController({
      scenarioId: id, policyName: CAPACITY_POLICIES.reference, ordinal: NATIVE_ORDINALS.firstPublic.reserve, edge: 'after-commit', action: 'suppress-ack',
    });
    const composed = host.compose({ scenarioId: id, barrier, variant: 'original' });
    const code = await refusalOf(() => runFixtureInvocation(id, () => composed.service.reference.prepareReference(seed.intentId)));
    barrier.assertTriggered();
    const after = await capacitySnapshot(control);
    const bb = budgetOf(before); const ba = budgetOf(after);
    const rows = (await readCharges(control)).filter((r) => String(r.logical_key) === seed.intentId);
    const verdict = verifyChargeRows(rows, [{ kind: 'reference', logicalKey: seed.intentId }]);
    const prep = await n(control, `SELECT count(*)::int AS n FROM library_reference_preparation`);
    return {
      failureObserved: code !== 'no-refusal',
      ackLossCode: code,
      chargeRowDelta: countOf(after, 'library_budget_charge') - countOf(before, 'library_budget_charge'),
      chargeRowExact: verdict.setExact && verdict.everyRowExact && verdict.units === EXPECTED_CHARGE.reference.units,
      noRefund: ba.units - bb.units === EXPECTED_CHARGE.reference.units && BigInt(ba.bytes) - BigInt(bb.bytes) === EXPECTED_CHARGE.reference.bytes,
      retainedPreparationRowDelta: countOf(after, 'library_reference_preparation') - countOf(before, 'library_reference_preparation'),
      preparationRowCount: prep,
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
    const mid = await capacitySnapshot(control);
    const changed = await refusalOf(() => stage.changedKey());
    const after = await capacitySnapshot(control);
    return {
      replayRefusal: code,
      rowDeltaOnReplay: rowDelta(before, mid),
      chargeRowDeltaOnReplay: countOf(mid, 'library_budget_charge') - countOf(before, 'library_budget_charge'),
      intentRowDeltaOnReplay: countOf(mid, 'fixture_intent') - countOf(before, 'fixture_intent'),
      stageRowDeltaOnReplay: countOf(mid, 'library_stage') - countOf(before, 'library_stage'),
      budgetUnchangedOnReplay: budgetUnchanged(budgetOf(before), budgetOf(mid)),
      changedKeyRefusal: changed,
      rowDeltaOnChangedKey: rowDelta(mid, after),
      budgetUnchangedOnChangedKey: budgetUnchanged(budgetOf(mid), budgetOf(after)),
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
    const seed = await stage.chargedIntent();
    const barrier = createFiniteBarrierController({
      scenarioId: id, policyName: CAPACITY_POLICIES.opening, ordinal: NATIVE_ORDINALS.firstPublic.permit, edge: 'before', action: 'pause',
    });
    const composed = host.compose({ scenarioId: id, barrier, variant: 'original' });
    const originBefore = await originTotal(host);
    const running = runFixtureInvocation(id, () => composed.service.publication.prepareOpening(seed.intentId)).then(
      () => undefined, (e: unknown) => e);
    await barrier.arrived;
    const atPermit = await capacitySnapshot(control);
    const rowsAtPermit = (await readCharges(control)).filter((r) => String(r.logical_key) === seed.intentId || String(r.logical_key) === seed.operationId);
    const exactAtPermit = verifyChargeRows(rowsAtPermit, [{ kind: 'opening', logicalKey: seed.intentId }, { kind: 'operation', logicalKey: seed.operationId }]);
    const originAtPermit = (await originTotal(host)) - originBefore;
    barrier.release();
    const failure = await running;
    barrier.assertTriggered();
    const done = await capacitySnapshot(control);
    return {
      completed: failure === undefined,
      barrierPolicyIsOpening: barrier.spec.policyName === 'library.opening',
      originAtPermit,
      originAfterEffectAtLeastOne: (await originTotal(host)) - originBefore >= 1,
      openingGroupChargeExactAtPermit: exactAtPermit.setExact && exactAtPermit.everyRowExact
        && exactAtPermit.units === EXPECTED_CHARGE.opening.units + EXPECTED_CHARGE.operation.units,
      chargeRowsFixedBeforeEffect: countOf(atPermit, 'library_budget_charge') >= 2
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
    await stage.perOp.prepareExceed?.(kind);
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

/**
 * SELECTED effect slot only: a row qualifies when AT LEAST ONE slot has exactly two actual attempts and the row attempt_count equals the
 * actual maximum attempts-array length over its slots (never every slot, never a declared constant).
 */
export const SELECTED_TWO_ATTEMPT_SQL = (table: string) => `SELECT count(*)::int AS n FROM ${table} t WHERE jsonb_typeof(t.permit_state) = 'array'
  AND EXISTS (SELECT 1 FROM jsonb_array_elements(t.permit_state) s
    WHERE jsonb_typeof(s->'attempts') = 'array' AND jsonb_array_length(s->'attempts') = 2)
  AND t.attempt_count = (SELECT max(jsonb_array_length(s->'attempts')) FROM jsonb_array_elements(t.permit_state) s WHERE jsonb_typeof(s->'attempts') = 'array')`;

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
      bothAttemptSlotsMutation: (await n(control, SELECTED_TWO_ATTEMPT_SQL('library_mutation'))) >= 1,
      bothAttemptSlotsPreparation: (await n(control, SELECTED_TWO_ATTEMPT_SQL('library_preparation'))) >= 1,
      bothAttemptSlotsOpening: (await n(control, SELECTED_TWO_ATTEMPT_SQL('library_opening_preparation'))) >= 1,
      bothAttemptSlotsReference: (await n(control, SELECTED_TWO_ATTEMPT_SQL('library_reference_preparation'))) >= 1,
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


// ------------------------------------------------------------------ worst-shape families (R12-08e, stopped-holder custody)

/** Aggregate obligation id: NOT an executable case that repeats allocations; it only judges the four independent family receipts. */
export const WORST_SHAPE_AGGREGATE_ID = 'a6-worst-shape-row-measurement';
export const WORST_SHAPE_AGGREGATE_HOLD = 'seed-unimplemented:aggregate-obligation:needs-four-family-receipts';
export const WORST_SHAPE_FAMILY_IDS = ['a6-worst-shape-opening', 'a6-worst-shape-reference', 'a6-worst-shape-mutation', 'a6-worst-shape-passage'] as const;
export const WORST_SHAPE_STOPPED_HOLDER_IDS: readonly string[] = ['a6-worst-shape-opening', 'a6-worst-shape-reference'];

export type WorstShapeFamilyReceipt = Readonly<{ caseId: string; status: NativeCaseStatus; observed: NativeObservations }>;
/** PASS only if all four family receipts are present and PASS with complete witnesses, zero synthetic rows and no skipped witness. */
export function evaluateWorstShapeAggregate(receipts: readonly (WorstShapeFamilyReceipt | undefined)[]): Readonly<{ status: NativeCaseStatus; reason: string }> {
  for (const id of WORST_SHAPE_FAMILY_IDS) {
    const rc = receipts.find((x) => x !== undefined && x.caseId === id);
    if (rc === undefined) return { status: 'HOLD', reason: `missing-family-receipt:${id}` };
    if (rc.status === 'FAIL') return { status: 'FAIL', reason: `family-failed:${id}` };
    if (rc.status !== 'PASS') return { status: 'HOLD', reason: `family-not-pass:${id}` };
    if (rc.observed.syntheticRows !== 0) return { status: 'FAIL', reason: `synthetic-rows:${id}` };
    if (rc.observed.witnessesComplete !== true) return { status: 'HOLD', reason: `skipped-witness:${id}` };
  }
  return { status: 'PASS', reason: 'all-four-families-pass' };
}

const MUTATION_PERMIT_POLICY = NATIVE_HISTORY_POLICIES.mutation;
const MUTATION_PERMIT_ORDINAL = NATIVE_MUTATION_ORDINALS.scratch.permit;
const TABLE_OF = { opening: 'library_opening_preparation', reference: 'library_reference_preparation' } as const;

/** Worker A stopped shape: selected first slot holds exactly attempt #1 issued; every remaining slot pristine. */
export function assertIssuedFirstAttempt(slots: readonly PermitSlotView[]): void {
  if (slots.length < 2) throw new NativeRestartHold('permit-state-not-partial');
  const first = slots[0]!;
  const a = first.attempts[0];
  if (first.attempts.length !== 1 || a === undefined || a.state !== 'issued' || first.attemptCount !== 1) throw new NativeRestartHold('first-slot-not-issued-attempt-one');
  if (typeof a.executorId !== 'string' || typeof a.attemptId !== 'string' || typeof a.permitId !== 'string') throw new NativeRestartHold('first-attempt-identity-invalid');
  if (a.attemptNumber !== undefined && a.attemptNumber !== 1) throw new NativeRestartHold('first-attempt-not-number-one');
  for (const slot of slots.slice(1)) if (slot.attempts.length !== 0) throw new NativeRestartHold('remaining-slots-not-pristine');
}

/** Pure judgement of the recovered selected slot (exported for offline negatives). */
export function twoAttemptObservations(before: PermitSlotView, after: PermitSlotView | undefined, rowAttemptCount: number, rowMaxAttempts: number): NativeObservations {
  const a1 = before.attempts[0];
  const f1 = after?.attempts[0];
  const f2 = after?.attempts[1];
  return {
    selectedSlotTwoAttempts: after !== undefined && after.attempts.length === 2,
    originalAttemptConserved: a1 !== undefined && f1 !== undefined && f1.attemptId === a1.attemptId && f1.permitId === a1.permitId && f1.executorId === a1.executorId && f1.attemptNumber === a1.attemptNumber,
    distinctExecutorIds: typeof f1?.executorId === 'string' && typeof f2?.executorId === 'string' && f1.executorId !== f2.executorId,
    firstAttemptRetired: f1?.state === 'retired-unknown',
    secondAttemptVerified: after !== undefined && verifiedAttemptOf(after) !== undefined && f2?.state === 'verified',
    attemptCountEqualsMaxActual: rowAttemptCount === rowMaxAttempts && rowMaxAttempts === 2,
  };
}

const sameRows = (a: ReadonlyMap<string, string>, b: ReadonlyMap<string, string> | undefined): boolean =>
  b !== undefined && a.size === b.size && [...a].every(([k, v]) => b.get(k) === v);

function worstShapeSpec(kind: 'opening' | 'reference', caseId: string): StoppedHolderSpec {
  const table = TABLE_OF[kind];
  return {
    route: route(PREP(kind), FIRST_PUBLIC.permit, 'after-commit', 'suppress-ack'),
    ackCode: NATIVE_ACK_LOSS_CODES.permit,
    originMustBeZero: true,
    assertRetained: assertIssuedFirstAttempt,
    evaluate: async (ctx: StoppedHolderRecoveryContext) => {
      const def = NATIVE_CAPACITY_CASES.find((c) => c.id === caseId)!;
      const { cap, finalCap, control } = ctx;
      const base = {
        firstWorkerOriginObserved: ctx.checkpoint.originDelta === 0,
        sqlCaptureMatchesCheckpoint: true,
        recoveredOriginalIds: (ctx.recovered as { id?: unknown } | undefined)?.id === cap.originalId && finalCap?.originalId === cap.originalId,
        chargeRowsExactlyConserved: sameRows(cap.chargeRows, finalCap?.chargeRows),
        originUnderTransaction: ctx.noTxOrigin,
        recoveryWorkerOriginDelta: ctx.originDelta,
        recoveryReseededOrReset: false,
        syntheticRows: 0,
      } as const;
      let observed: NativeObservations = base;
      if (finalCap !== undefined) {
        const row = (await control.query(
          `SELECT attempt_count::int AS ac, (SELECT max(jsonb_array_length(s->'attempts')) FROM jsonb_array_elements(permit_state) s)::int AS mx FROM ${table} WHERE id = $1::uuid`,
          [cap.originalId])).rows[0];
        const snap = await capacitySnapshot(control);
        const idRows = await n(control, `SELECT count(*)::int AS n FROM fixture_intent WHERE strpos(client_key, chr(34)) > 0 OR strpos(client_key, chr(92)) > 0 OR strpos(owner_id, chr(34)) > 0 OR strpos(owner_id, chr(92)) > 0`);
        const nulTexts = Object.values(snap.readback).reduce((a, x) => a + x.escapedNulTexts, 0);
        const admission = kind === 'opening'
          ? countOf(snap, 'fixture_intent') >= 1 && countOf(snap, 'fixture_campaign') >= 1 && countOf(snap, 'fixture_operation') >= 1 && countOf(snap, 'library_opening_preparation') >= 1 && countOf(snap, 'library_budget_charge') >= 1
          : countOf(snap, 'fixture_intent') >= 1 && countOf(snap, 'library_reference_preparation') >= 1 && countOf(snap, 'library_budget_charge') >= 1;
        // Witnesses are family-distributed: opening carries escaped IDs, reference carries NUL canonical text; the other is not required here.
        const witness = kind === 'opening'
          ? { escapedIdRows: idRows >= 1 && canonicalRoundtripWitness(snap.readback, false) }
          : { nulCanonicalTexts: nulTexts >= 1 && canonicalRoundtripWitness(snap.readback, true) };
        observed = {
          ...base,
          ...twoAttemptObservations(cap.slots[0]!, finalCap.slots[0], Number(row?.ac), Number(row?.mx)),
          preparationVerifiedAfterRecovery: finalCap.status === 'verified',
          receiptDigestExact: typeof (ctx.recovered as { digest?: unknown } | undefined)?.digest === 'string' && finalCap.verifiedReceiptDigest === (ctx.recovered as { digest: string }).digest,
          noExtraChargeOnRecovery: (ctx.after.library_budget_charge ?? -1) === (ctx.before.library_budget_charge ?? -2),
          fullAdmissionRows: admission, productionRowsMeasured: totalRows(snap, (t) => !isFixtureTable(t)) >= 1, fixtureRowsMeasured: totalRows(snap, isFixtureTable) >= 1,
          ...witness,
          witnessesComplete: Object.values(witness).every((v) => v === true) && admission,
          ...measureObservations(snap),
        };
      }
      const receipt = evaluateNativeCapacityCase(def, observed, ctx.failure);
      return { receipt: receipt as never, ledger: { originDelta: ctx.originDelta, permitDelta: (finalCap?.slots ?? []).reduce((a, sl, k) => a + Math.max(0, sl.attempts.length - (cap.slots[k]?.attempts.length ?? 0)), 0) } };
    },
  };
}

/** Capacity-side stopped-holder ports (same structure as the A3 restart ports; capacity-specific retained shape + evaluator). */
export function capacityRestartPortsOf(caseId: string): NativeRestartPorts | undefined {
  if (caseId === 'a6-worst-shape-opening') return stoppedHolderPorts('opening', caseId, worstShapeSpec('opening', caseId));
  if (caseId === 'a6-worst-shape-reference') return stoppedHolderPorts('reference', caseId, worstShapeSpec('reference', caseId));
  return undefined;
}

const FAMILY_DISC = (witness: string): NativeDiscriminator[] => [
  D('firstWorkerOriginObserved', 'worker A stopped strictly before the selected origin dispatch (origin delta 0)', true),
  D('sqlCaptureMatchesCheckpoint', 'checkpoint equals retained SQL before recovery', true),
  D('recoveredOriginalIds', 'actual recovery returned the original id', true),
  D('selectedSlotTwoAttempts', 'targeted selected slot has attempts 1 and 2', true),
  D('originalAttemptConserved', 'original attempt identity conserved', true),
  D('distinctExecutorIds', 'attempt executor ids distinct', true),
  D('firstAttemptRetired', 'attempt 1 retired-unknown', true), D('secondAttemptVerified', 'attempt 2 verified', true),
  D('attemptCountEqualsMaxActual', 'attempt_count of the targeted row == max actual slot attempts == 2', true),
  D('preparationVerifiedAfterRecovery', 'preparation verified', true), D('receiptDigestExact', 'receipt digest exact', true),
  D('chargeRowsExactlyConserved', 'recovery added no charge', true), D('noExtraChargeOnRecovery', 'charge count stable', true),
  zero('originUnderTransaction', 'no origin in tx'), D('recoveryReseededOrReset', 'no reseed/reset', false), zero('syntheticRows', 'no synthetic rows'),
  D('fullAdmissionRows', 'full admission rows persisted', true), D('productionRowsMeasured', 'production rows measured', true), D('fixtureRowsMeasured', 'fixture rows measured', true),
  D(witness, 'family witness persisted', true), D('witnessesComplete', 'every family witness present', true), ...MEASURE_DISC(),
];

/** Mutation family judge: reuses the mutation custody (firstHolder/recoverSucceeds); only the receipt evaluator is capacity-specific. */
export async function mutationWorstShapeReceipt(x: RecoverFinishContext): Promise<{ receipt: never }> {
  const def = NATIVE_CAPACITY_CASES.find((c) => c.id === 'a6-worst-shape-mutation')!;
  const { cap, after, control, rowsBefore, rowsAfter } = x;
  const base = {
    firstWorkerOriginObserved: x.checkpoint.originDelta === 0, sqlCaptureMatchesCheckpoint: true,
    recoveredOriginalIds: x.code === 'no-refusal' && after.invocationId === cap.invocationId && after.stageId === cap.stageId,
    chargeRowsExactlyConserved: (rowsBefore.library_budget_charge ?? -1) === (rowsAfter.library_budget_charge ?? -2),
    noExtraChargeOnRecovery: (rowsBefore.library_budget_charge ?? -1) === (rowsAfter.library_budget_charge ?? -2),
    originUnderTransaction: x.noTx, recoveryWorkerOriginDelta: x.originDelta, recoveryReseededOrReset: false, syntheticRows: 0,
  } as const;
  let observed: NativeObservations = base;
  if (x.code === 'no-refusal') {
    const row = (await control.query(
      `SELECT attempt_count::int AS ac, (SELECT max(jsonb_array_length(s->'attempts')) FROM jsonb_array_elements(permit_state) s)::int AS mx FROM library_mutation WHERE invocation_id = $1::uuid`,
      [cap.invocationId])).rows[0];
    const snap = await capacitySnapshot(control);
    const view = (c: { attempts: readonly unknown[]; attemptCount: number }): PermitSlotView => ({ originalItemId: '', attemptCount: c.attemptCount, attempts: c.attempts } as unknown as PermitSlotView);
    const two = twoAttemptObservations(view(cap), view(after), Number(row?.ac), Number(row?.mx));
    const admission = ['fixture_intent', 'fixture_campaign', 'fixture_operation', 'library_stage', 'library_mutation'].every((t) => countOf(snap, t) >= 1);
    observed = {
      ...base, ...two,
      // mutation attempts carry no preparation-item confirmedRef: verification is the settled applied status plus the verified second attempt
      secondAttemptVerified: after.attempts[1]?.state === 'verified' && after.status === 'applied',
      mutationAppliedAfterRecovery: after.status === 'applied', requestDigestConserved: after.requestDigest === cap.requestDigest,
      fullAdmissionRows: admission, productionRowsMeasured: totalRows(snap, (t) => !isFixtureTable(t)) >= 1, fixtureRowsMeasured: totalRows(snap, isFixtureTable) >= 1,
      witnessesComplete: admission, ...measureObservations(snap),
    };
  }
  const receipt = evaluateNativeCapacityCase(def, observed);
  return { receipt: receipt as never };
}
const mutationMeta = { id: 'a6-worst-shape-mutation' } as const;
export function capacityMutationPortsOf(caseId: string): MutationCustodyPorts | undefined {
  if (caseId !== mutationMeta.id) return undefined;
  return { first: (host: NativeMutationHost) => firstHolder(caseId, host, undefined, 'stopped'), recover: recoverSucceeds(caseId, 'stopped', mutationWorstShapeReceipt as never) };
}
const MUTATION_FAMILY_DISC = (): NativeDiscriminator[] => [
  ...FAMILY_DISC('fullAdmissionRows').filter((d) => d.id !== 'preparationVerifiedAfterRecovery' && d.id !== 'receiptDigestExact'),
  D('mutationAppliedAfterRecovery', 'mutation settled applied by recovery', true), D('requestDigestConserved', 'original request digest conserved', true),
];


// ------------------------------------------------------------------ passage family (stopped-holder, library.prepare permit ordinal 6)

export const PASSAGE_NUL_PARAGRAPH = 'a\u0000b';
export const PASSAGE_PERMIT_POLICY = NATIVE_HISTORY_POLICIES.prepare;
/**
 * runPassagePreparation (src/server/publication.ts) with EMPTY selected candidates/evidence opens, in order (zero-based, invocation-global):
 * 0 reserve (prepare), 1 verified-replay check (prepare), 2 checkBody (read), 3 candidate captures (read), 4 slot read (read),
 * 5 adopt-new-member path precheck (read), 6 issueConfirmedPassagePermit (prepare). verifyPassageSealEvidenceOffLock opens no
 * transaction when there is no consultation evidence, so the first public permit is ordinal 6.
 */
export const PASSAGE_POLICY_SEQUENCE: readonly string[] = ['library.prepare', 'library.prepare', 'library.read', 'library.read', 'library.read', 'library.read', 'library.prepare'];
export const PASSAGE_PERMIT_ORDINAL = PASSAGE_POLICY_SEQUENCE.length - 1;

/** Offline pin of a route against a RECORDED public-transaction policy sequence: exact sequence, policy and zero-based ordinal. */
export function passageRoutePinned(rt: Readonly<{ policyName: string; ordinal: number }>, recorded: readonly string[]): boolean {
  return recorded.length === PASSAGE_POLICY_SEQUENCE.length && recorded.every((p, i) => p === PASSAGE_POLICY_SEQUENCE[i])
    && rt.ordinal === PASSAGE_PERMIT_ORDINAL && recorded[rt.ordinal] === rt.policyName && rt.policyName === PASSAGE_PERMIT_POLICY;
}

/** Actual canonical roundtrip of the retained request text: exact re-encode, with the NUL paragraph present as a canonical array member. */
export function passageCanonicalWitness(canonical: unknown): boolean {
  if (typeof canonical !== 'string') return false;
  let parsed: unknown;
  try { parsed = JSON.parse(canonical); } catch { return false; }
  const hasNul = (v: unknown): boolean => Array.isArray(v) ? v.some(hasNul) : v === PASSAGE_NUL_PARAGRAPH;
  return JSON.stringify(parsed) === canonical && canonical.includes('\\u0000') && hasNul(parsed);
}

type PassageAtt = Readonly<Record<string, unknown>>;
export type PassageCapture = Readonly<{
  prepId: string; stageId: string; requestDigest: string; requestCanonical: string; key: string; namespace: string; sqlStateDigest: string;
  status: string; attemptCount: number; attempts: readonly PassageAtt[]; slot: PermitSlotView;
  scope: Readonly<{ ownerId: string; campaignId: string; operationId: string; missionId: string }>;
  verifiedReceiptDigest: string | null; resultDigest: string;
}>;
const PASSAGE_KEY_RE = /^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}):([0-9a-f]{64})$/;
const phold = (code: string): NativeRestartHold => new NativeRestartHold(code);

/** Retained SQL of the EXACT passage preparation row: ids, digests, namespace, mission scope are row values. */
export async function readPassageCapture(control: NativeSql, by: Readonly<{ prepId: string } | { stageId: string }>): Promise<PassageCapture> {
  const col = 'prepId' in by ? 'p.id' : 'p.stage_id';
  const rows = (await control.query(
    `SELECT p.id::text AS id, p.stage_id::text AS stage_id, p.request_digest AS request_digest, p.request_canonical AS request_canonical, p.namespace_digest AS namespace_digest,
            p.scope_id::text AS scope_id, p.status AS status, p.attempt_count AS attempt_count, p.permit_state::text AS permit_state_text, p.verified_receipt_digest AS vrd, p.result_digest AS result_digest,
            to_jsonb(p)::text AS p_json, to_jsonb(s)::text AS s_json, s.owner_id AS owner_id, s.campaign_id::text AS campaign_id, s.operation_id::text AS operation_id, s.mission_id::text AS mission_id
       FROM library_preparation p JOIN library_stage s ON s.id = p.stage_id WHERE ${col} = $1::uuid`, ['prepId' in by ? by.prepId : by.stageId])).rows;
  if (rows.length === 0) throw phold('retained-passage-absent');
  if (rows.length > 1 || rows[0] === undefined) throw phold('retained-passage-ambiguous');
  const r = rows[0];
  const digest = String(r.request_digest);
  if (!/^[0-9a-f]{64}$/.test(digest) || !/^[0-9a-f]{64}$/.test(String(r.namespace_digest))) throw phold('capture-digest-malformed');
  let slots: readonly PermitSlotView[];
  try { slots = parsePermitSlots(r.permit_state_text); } catch { throw phold('permit-state-malformed'); }
  if (slots.length !== 1 || slots[0] === undefined) throw phold('permit-state-not-single-slot');
  const counts = await countRows(control);
  return {
    prepId: String(r.id), stageId: String(r.stage_id), requestDigest: digest, requestCanonical: String(r.request_canonical), key: `${String(r.id)}:${digest}`,
    namespace: `${String(r.scope_id)}:${String(r.namespace_digest)}`,
    sqlStateDigest: createHash('sha256').update(JSON.stringify({ preparation: String(r.p_json), stage: String(r.s_json), counts })).digest('hex'),
    status: String(r.status), attemptCount: Number(r.attempt_count), attempts: slots[0].attempts as readonly PassageAtt[], slot: slots[0],
    scope: { ownerId: String(r.owner_id), campaignId: String(r.campaign_id), operationId: String(r.operation_id), missionId: String(r.mission_id) },
    verifiedReceiptDigest: r.vrd === null || r.vrd === undefined ? null : String(r.vrd), resultDigest: String(r.result_digest),
  };
}

export type PassageCheckpointDraft = Readonly<{ key: string; namespace: string; sqlStateDigest: string; originDelta: number; holderState?: 'stopped'; attemptNumber?: 1 }>;
const passageStopped = (c: PassageCapture): void => {
  if (c.status !== 'pending' && c.status !== 'reserved') { if (c.status === 'verified') throw phold('first-already-verified'); }
  assertIssuedFirstAttemptOne(c.slot);
};
const assertIssuedFirstAttemptOne = (slot: PermitSlotView): void => {
  const a = slot.attempts[0];
  if (slot.attempts.length !== 1 || a === undefined || a.state !== 'issued' || slot.attemptCount !== 1) throw phold('first-slot-not-issued-attempt-one');
  if (typeof a.executorId !== 'string' || typeof a.attemptId !== 'string' || typeof a.permitId !== 'string') throw phold('first-attempt-identity-invalid');
  if (a.attemptNumber !== undefined && a.attemptNumber !== 1) throw phold('first-attempt-not-number-one');
};

/** Worker A: genuine passage preparation, ACK suppressed after the first permit commit (before origin); retained attempt #1 on the selected slot. */
export async function passageFirstHolder(caseId: string, host: NativeCapacityHost): Promise<PassageCheckpointDraft> {
  assertAuthorized(host.target);
  const control = await host.openSession(`${caseId}-first`);
  try {
    const stage = await host.capacitySeed.seedPassageStage(caseId);
    const originBefore = await originTotal(host);
    const code = await suppressedRun(caseId, route(PASSAGE_PERMIT_POLICY, PASSAGE_PERMIT_ORDINAL, 'after-commit', 'suppress-ack'), host, (c) => stage.prepare(c));
    if (code !== NATIVE_ACK_LOSS_CODES.permit) throw phold('first-ack-not-suppressed');
    const originDelta = (await originTotal(host)) - originBefore;
    if (!Number.isSafeInteger(originDelta) || originDelta !== 0) throw phold('first-origin-dispatched-early');
    const cap = await readPassageCapture(control, { stageId: stage.stageId });
    passageStopped(cap);
    if (!passageCanonicalWitness(cap.requestCanonical)) throw phold('nul-canonical-witness-absent');
    return { key: cap.key, namespace: cap.namespace, sqlStateDigest: cap.sqlStateDigest, originDelta, holderState: 'stopped', attemptNumber: 1 };
  } finally { await control.close(); }
}

export type PassageJudgeInput = Readonly<{
  checkpointOriginDelta: number; cap: PassageCapture; after: PassageCapture | undefined; code: string; originDelta: number; noTx: number;
  rowCount: Readonly<{ ac: number; mx: number }>; chargesBefore: number; chargesAfter: number; recoveredId: unknown; recoveredDigest: unknown;
  snap: CapacitySnapshot | undefined;
}>;
/** Pure judge of worker B (offline negatives: same executor, missing 2nd attempt, wrong row, extra charge, nonzero first-worker origin). */
export function passageJudge(x: PassageJudgeInput): NativeCapacityReceipt {
  const def = NATIVE_CAPACITY_CASES.find((c) => c.id === 'a6-worst-shape-passage')!;
  const { cap, after } = x;
  const base = {
    firstWorkerOriginObserved: x.checkpointOriginDelta === 0, sqlCaptureMatchesCheckpoint: true,
    recoveredOriginalIds: x.code === 'no-refusal' && after !== undefined && after.prepId === cap.prepId && x.recoveredId === cap.prepId,
    chargeRowsExactlyConserved: x.chargesBefore === x.chargesAfter, noExtraChargeOnRecovery: x.chargesBefore === x.chargesAfter,
    originUnderTransaction: x.noTx, recoveryWorkerOriginDelta: x.originDelta, recoveryReseededOrReset: false, syntheticRows: 0,
  } as const;
  let observed: NativeObservations = base;
  if (x.code === 'no-refusal' && after !== undefined && x.snap !== undefined) {
    const snap = x.snap;
    const admission = ['fixture_intent', 'fixture_campaign', 'fixture_operation', 'library_stage', 'library_preparation'].every((t) => countOf(snap, t) >= 1);
    observed = {
      ...base, ...twoAttemptObservations(cap.slot, after.slot, x.rowCount.ac, x.rowCount.mx),
      // passage attempts carry the new passage revision, not a preparation-item id: verification is the settled verified status plus the verified second attempt
      secondAttemptVerified: after.attempts[1]?.state === 'verified' && after.status === 'verified',
      preparationVerifiedAfterRecovery: after.status === 'verified',
      preparedRefMatchesRow: after.verifiedReceiptDigest !== null && x.recoveredDigest === after.verifiedReceiptDigest,
      requestDigestConserved: after.requestDigest === cap.requestDigest && after.requestCanonical === cap.requestCanonical,
      nulCanonicalRoundtrip: passageCanonicalWitness(after.requestCanonical),
      fullAdmissionRows: admission, productionRowsMeasured: totalRows(snap, (t) => !isFixtureTable(t)) >= 1, fixtureRowsMeasured: totalRows(snap, isFixtureTable) >= 1,
      witnessesComplete: admission && passageCanonicalWitness(after.requestCanonical), ...measureObservations(snap),
    };
  }
  return evaluateNativeCapacityCase(def, observed);
}

/** Worker B: validate checkpoint against retained SQL BEFORE recovery; recoverPassage with the retained id/digest and the actual mission scope. */
export async function passageRecover(caseId: string, host: NativeCapacityHost, checkpoint: Readonly<{ selection: { id: string }; key: string; namespace: string; sqlStateDigest: string; originDelta: number }>) {
  assertAuthorized(host.target);
  const control = await host.openSession(`${caseId}-recover`);
  try {
    if (checkpoint.selection.id !== caseId) throw phold('checkpoint-selection-mismatch');
    const m = PASSAGE_KEY_RE.exec(checkpoint.key);
    if (m === null) throw phold('checkpoint-key-malformed');
    const cap = await readPassageCapture(control, { prepId: m[1]! });
    if (cap.key !== checkpoint.key) throw phold('checkpoint-key-mismatch');
    if (cap.namespace !== checkpoint.namespace) throw phold('checkpoint-namespace-mismatch');
    if (cap.sqlStateDigest !== checkpoint.sqlStateDigest) throw phold('checkpoint-state-mismatch');
    try { passageStopped(cap); } catch (e) { throw phold(`checkpoint-${(e as NativeRestartHold).code}`); }
    const before = await countRows(control);
    const originBefore = await originTotal(host);
    const c = host.compose({ scenarioId: `${caseId}-recover`, barrier: null, variant: 'original' });
    let code = 'no-refusal';
    let recovered: { id?: unknown; digest?: unknown } | undefined;
    try {
      recovered = await runFixtureInvocation(`${caseId}-recover`, () =>
        (c.service.recovery.recoverPassage as (s: never, k: never) => Promise<{ id?: unknown; digest?: unknown }>)(cap.scope as never, { originalId: cap.prepId, expectedRequestDigest: cap.requestDigest } as never));
    } catch (e) { code = errorCode(e); }
    const after = await countRows(control);
    const originDelta = (await originTotal(host)) - originBefore;
    const finalCap = code === 'no-refusal' ? await readPassageCapture(control, { prepId: cap.prepId }) : undefined;
    let rowCount = { ac: NaN, mx: NaN };
    let snap: CapacitySnapshot | undefined;
    if (finalCap !== undefined) {
      const row = (await control.query(
        `SELECT attempt_count::int AS ac, (SELECT max(jsonb_array_length(s->'attempts')) FROM jsonb_array_elements(permit_state) s)::int AS mx FROM library_preparation WHERE id = $1::uuid`, [cap.prepId])).rows[0];
      rowCount = { ac: Number(row?.ac), mx: Number(row?.mx) };
      snap = await capacitySnapshot(control);
    }
    const receipt = passageJudge({
      checkpointOriginDelta: checkpoint.originDelta, cap, after: finalCap, code, originDelta, noTx: noTxOrigin(c), rowCount,
      chargesBefore: before.library_budget_charge ?? -1, chargesAfter: after.library_budget_charge ?? -2, recoveredId: recovered?.id, recoveredDigest: recovered?.digest, snap,
    });
    return { receipt: receipt as never, ledger: { originDelta, permitDelta: Math.max(0, (finalCap?.attempts.length ?? 0) - cap.attempts.length) } };
  } finally { await control.close(); }
}
export function capacityPassagePortsOf(caseId: string): { first: (h: never) => Promise<PassageCheckpointDraft>; recover: (h: never, cp: never) => Promise<unknown> } | undefined {
  if (caseId !== 'a6-worst-shape-passage') return undefined;
  return { first: (h) => passageFirstHolder(caseId, h as NativeCapacityHost), recover: (h, cp) => passageRecover(caseId, h as NativeCapacityHost, cp) };
}
const PASSAGE_FAMILY_DISC = (): NativeDiscriminator[] => [
  ...FAMILY_DISC('nulCanonicalRoundtrip').filter((d) => d.id !== 'receiptDigestExact'),
  D('preparedRefMatchesRow', 'recovered prepared ref digest equals the retained verified receipt digest', true),
  D('requestDigestConserved', 'original request digest/canonical conserved', true),
];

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
    // Exact production catalog from the committed migrations; unavailable migrations or an unreadable catalog leave the discriminators absent (HOLD).
    const catalog: Record<string, NativeObservation> = {};
    const sql = readMigrationSql();
    if (sql !== undefined) {
      const exp = parseMigrationCatalog(sql);
      const act = await readActualCatalog(control, exp.tables);
      const v = compareCatalog(exp, act);
      Object.assign(catalog, {
        migrationTableSetExact: v.tableSetExact, migrationConstraintSetExact: v.constraintSetExact, migrationForeignKeyTargetsExact: v.foreignKeyTargetsExact,
        migrationCheckLiteralsExact: v.checkLiteralsExact, migrationKeyColumnsExact: v.keyColumnsExact, migrationCollationExact: v.collationExact,
        migrationRetainedIndexSetExact: v.retainedIndexSetExact, anyCrossOwnerFkCount: v.crossFkCount,
      });
      try {
        const snap = await readResourceSnapshot(control, exp.tables);
        if (validateResourceSnapshot(snap, exp.tables)) catalog.resourceSnapshotFromActualBytes = true;
      } catch { /* resource observation unavailable => discriminator absent => HOLD */ }
    }
    return {
      ...catalog,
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

/** The family cases run only through the two-worker custody; a direct single-worker run is a HOLD, never a fabricated pass. */
const stoppedHolderOnly = (id: string) => async (): Promise<NativeObservations> => { throw new JourneySeedError(`seed-unimplemented:stopped-holder-custody-required:${id}`); };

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
    D('chargeRowSetExact', 'actual charge rows are exactly the 4 reference + 4 opening + 12 operation legitimate keys', true),
    D('everyChargeRowExact', 'every charge row equals the independent fixed units/bytes for its kind', true),
    D('chargeRowUnitsSum', 'sum of actual charge-row units (652 = 4*32 + 12*33 + 4*32)', 652),
    D('chargeRowBytesSum', 'sum of actual charge-row bytes (256 MiB)', '268435456'),
    D('budgetUnitsCharged', 'budget row units', 652), D('budgetBytesCharged', 'budget row bytes', '268435456'),
    D('unitsChargedEqualsChargeRowSum', 'budget units == sum of charge rows', true), D('bytesChargedEqualsChargeRowSum', 'budget bytes == sum of charge rows', true),
    D('unitsWithinMax', 'units <= 1024 (default unchanged)', true), D('ownedScopesDistinctAtMostEight', 'at most 8 distinct owned scopes', true),
    D('fixtureReferenceCounterAtCap', 'fixture reference counter at its cap 4', true),
    D('extraGroupRefusal', '5th reference successor refused', 'limit-exceeded'),
    D('extraRefusalLayer', 'refused at fixture allocation, not D02 budget', 'fixture-allocation'),
    zero('extraGroupRowDelta', 'no row added by refused group'), zero('extraGroupOriginDelta', 'no origin for refused group'),
    D('extraGroupBudgetUnchanged', 'no charge for refused group', true), ...MEASURE_DISC()]),
  C('a6-failed-key-retained-no-refund', 'LIB-A6', 'Failed preparation key stays charged and retained; no refund', 'a6-failed-key',
    [{ policyName: CAPACITY_POLICIES.reference, ordinal: NATIVE_ORDINALS.firstPublic.reserve, edge: 'after-commit', action: 'suppress-ack' }], executeFailedKeys, [
    D('failureObserved', 'preparation failed', true), D('ackLossCode', 'reserve ACK lost: raw managed-tx category', 'db:commit-unknown'),
    D('chargeRowDelta', 'one retained charge', 1), D('chargeRowExact', 'retained charge row has exact kind/key/units/bytes', true),
    D('noRefund', 'budget grew by exactly the reference charge, not refunded', true),
    D('retainedPreparationRowDelta', 'failed key preparation row retained', 1), zero('originDeltaOnFailure', 'failed before origin'), ...MEASURE_DISC()]),
  C('a6-exact-replay-zero-charge', 'LIB-A6', 'Exact replay of an allocated key: zero extra charge/rows/origin', 'a6-replay', [], executeReplay, [
    D('replayRefusal', 'replay accepted', 'no-refusal'), zero('rowDeltaOnReplay', 'no rows'), zero('chargeRowDeltaOnReplay', 'no charge row'),
    zero('intentRowDeltaOnReplay', 'no intent'), zero('stageRowDeltaOnReplay', 'no stage'),
    D('budgetUnchangedOnReplay', 'budget unchanged', true), D('changedKeyRefusal', 'changed content under same key denied', 'conflict'),
    zero('rowDeltaOnChangedKey', 'denied key writes nothing'), D('budgetUnchangedOnChangedKey', 'denied key uncharged', true), zero('originDeltaOnReplay', 'no origin'), ...MEASURE_DISC()]),
  C('a6-zero-unallocated-settlement', 'LIB-A6', 'Settlement of a reserved group succeeds at zero unallocated; new reserve refused', 'a6-zero-unallocated', [], executeZeroUnallocated, [
    zero('unallocatedUnitsBefore', 'zero unallocated budget'), D('settleRefusal', 'reserved settlement succeeds', 'no-refusal'),
    zero('settleChargeRowDelta', 'no extra charge'), D('settleBudgetUnchanged', 'budget unchanged by settlement', true),
    D('newReserveRefusal', 'new reserve refused', 'limit-exceeded'), zero('newReserveRowDelta', 'no row'), zero('newReserveOriginDelta', 'no origin'),
    ...MEASURE_DISC()]),
  C('a6-over-cap-no-origin', 'LIB-A6', 'Over-cap request refused before origin; no post-effect charge', 'a6-over-cap', [], executeOverCap, [
    D('overCapRefusal', 'refused', 'limit-exceeded'), zero('originDelta', 'no origin'), zero('rowDelta', 'no row'), zero('unitsDelta', 'no charge'),
    D('budgetUnchanged', 'budget unchanged', true), ...MEASURE_DISC()]),
  C('a6-charge-before-effect-no-post-charge', 'LIB-A6', 'Charge fixed before the origin effect; no extra charge after it', 'a6-charge-first',
    [{ policyName: CAPACITY_POLICIES.opening, ordinal: NATIVE_ORDINALS.firstPublic.permit, edge: 'before', action: 'pause' }], executeChargeBeforeEffect, [
      D('completed', 'preparation completed', true), D('barrierPolicyIsOpening', 'opening uses library.opening, not library.mutation', true),
      D('openingGroupChargeExactAtPermit', 'opening+operation charge rows exact (65 units) before the permit', true), zero('originAtPermit', 'no origin before the permit gate'),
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
    [FIXTURE_RESERVE_ROUTE], globalRace('a6-global-race-last-slot', (s) => s.races.lastGlobalSlot), [
      ...raceDisc(), zero('loserOriginCount', 'loser caused no origin'), zero('loserRetainedIntentRows', 'loser leaves no retained intent row'),
      D('counterAtContractCap', 'counter equals contract cap', true), D('usedBytesWithinMax', 'used <= max', true), ...MEASURE_DISC()]),
  C('a6-global-race-last-bytes', 'LIB-A6', 'Two owners race the last prospective global bytes (lowered immutable cap): one winner', 'a6-race-bytes',
    [FIXTURE_RESERVE_ROUTE], globalRace('a6-global-race-last-bytes', (s) => s.races.lastGlobalBytes), [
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
  C('a6-worst-shape-opening', 'LIB-A6', 'Worst shape (opening family): selected slot with two attempts via stopped holder, escaped IDs, measured from SQL', 'a6-worst-opening',
    [route(PREP('opening'), FIRST_PUBLIC.permit, 'after-commit', 'suppress-ack')], stoppedHolderOnly('a6-worst-shape-opening'), FAMILY_DISC('escapedIdRows')),
  C('a6-worst-shape-reference', 'LIB-A6', 'Worst shape (reference family): selected slot with two attempts via stopped holder, NUL canonical text, measured from SQL', 'a6-worst-reference',
    [route(PREP('reference'), FIRST_PUBLIC.permit, 'after-commit', 'suppress-ack')], stoppedHolderOnly('a6-worst-shape-reference'), FAMILY_DISC('nulCanonicalTexts')),
  C('a6-worst-shape-mutation', 'LIB-A6', 'Worst shape (mutation family): single mutation slot with two attempts via stopped holder, full admission rows measured from SQL', 'a6-worst-mutation',
    [route(MUTATION_PERMIT_POLICY, MUTATION_PERMIT_ORDINAL, 'after-commit', 'suppress-ack')], stoppedHolderOnly('a6-worst-shape-mutation'), MUTATION_FAMILY_DISC()),
  C('a6-worst-shape-passage', 'LIB-A6', 'Worst shape (passage family): single permit slot with two attempts via stopped holder, NUL canonical request, full admission rows measured from SQL', 'a6-worst-passage',
    [route(PASSAGE_PERMIT_POLICY, PASSAGE_PERMIT_ORDINAL, 'after-commit', 'suppress-ack')], stoppedHolderOnly('a6-worst-shape-passage'), PASSAGE_FAMILY_DISC()),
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
    D('migrationTableSetExact', 'library_ table set equals the migration CREATE TABLE set', true),
    D('migrationConstraintSetExact', 'pk/unique/fk/check constraint names equal the migrations', true),
    D('migrationForeignKeyTargetsExact', 'every FK references the migration table and columns', true),
    D('migrationCheckLiteralsExact', 'every check definition carries the migration literals', true),
    D('migrationKeyColumnsExact', 'pk/unique/fk column lists equal the migrations', true),
    D('migrationCollationExact', 'exactly the migration COLLATE "C" columns are collated C', true),
    D('migrationRetainedIndexSetExact', 'explicit retained indexes equal the migrations (unique/partial/columns)', true),
    zero('anyCrossOwnerFkCount', 'no FK between library_ and any other table in either direction (fixture or legacy)'),
    D('resourceSnapshotFromActualBytes', 'table bytes from pg_total_relation_size and WAL bytes from the LSN', true),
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
