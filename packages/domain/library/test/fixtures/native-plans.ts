/**
 * LIB-E1-12 T03 part 2: maintained native LIB-A7 SQL-only plan-stress case definitions (CONSTRUCTION 5.2
 * "Stress A7", PROOF LIB-A7, SCHEMA 6 "Native feasibility"). SOURCE ONLY until a separately authorized native
 * acceptance run. Nothing runs or connects at import; executors receive an injected host whose `target` is an
 * authorizeTarget() brand of a SEPARATE owned stress manifest (never the retained-body journey manifest).
 *
 * Scope: finite SQL metadata only. There is no API, no read, no D01/origin path and no body reference; all rows
 * are plainly synthetic (`stress-synthetic*` markers, `provenance = {"synthetic":"stress-fixture"}`, one constant
 * dummy digest) and exist only inside the owned stress database. This is never body, capacity or integration proof.
 *
 * Tiers run strictly in registry order. The defensive shape (16,384 slots x 64 versions <= 1,048,576 rows, not
 * reachable by the current writer) is built as ONE growing prefix dataset (256 -> 2000 -> 4096 -> 16384 slots), so
 * each smaller tier is the exact prefix at its measurement time and the dataset never exceeds 1,048,576 history
 * rows. The legal reference shape (<= 2048 born slots = 64 releases x 32 changed slots) is a separate library.
 * STOP rule: when the feasibility of any limit is unknown, or a budget/deadline is (or is projected to be)
 * exceeded, the tier is HOLD and no later tier runs (reported HOLD `not-run`). A held or not-run tier is never PASS.
 * Limits are contract constants; a changed limit is a FAIL of the offline guard, never a silent reduction.
 */
import { createHash } from 'node:crypto';
import type {
  NativeCaseBudget, NativeCaseStatus, NativeDiscriminator, NativeObservation, NativeObservations, NativeSql,
} from './native-history.js';
import type { AuthorizedTarget } from './native-target.js';
import { assertAuthorized } from './native-target.js';
import { isAllowedMetadataTriple } from '../../dist/contracts/identity.js';
import { prefixDescendantRange } from '../../dist/internal/selection.js';

const GIB = 1024 * 1024 * 1024;

/** Contract values (TASKS T03, CONSTRUCTION 5.2). Pinned by the offline guard against literals. */
export const STRESS_LIMITS = {
  slotTiers: [256, 2000, 4096, 16384],
  versionsPerSlot: 64,
  maxHistoryRowsPerDataset: 1_048_576,
  legal: { maxSlots: 2048, releases: 64, changedSlotsPerRelease: 32 },
  rootsPerDataset: 64,
  batchRows: 512,
  growthCheckEveryRows: 4096,
  /** Page size 64 (limit + 1 = 65 rows read). */
  pageLimit: 64,
  resources: {
    /** PostgreSQL container memory ceiling (manifest postgresMemoryBytes must be <=). */
    postgresMemoryBytesMax: 2 * GIB,
    /** Allocated PostgreSQL disk floor (manifest postgresDiskBytes and observed free space must be >=). */
    freeDiskBytesMin: 8 * GIB,
    /** Maximum observed fixture data + WAL growth. */
    growthBytesMax: 6 * GIB,
  },
  deadlines: {
    setup: { policyMs: 15_000, statementMs: 10_000, lockMs: 1000 },
    regular: { policyMs: 5000, statementMs: 2000, lockMs: 1000 },
    stressPhaseMs: 15 * 60 * 1000,
  },
} as const;

export type PlanShape = 'legal-reference' | 'defensive-metadata-only';
export type PlanTier = Readonly<{
  id: string; shape: PlanShape; slots: number; versionRows: number;
  /** Slots already present from the preceding tier of the same shape (0 for the first). */
  fromSlots: number;
  /** Slot-table index-use assertions only where the slot table is large enough for the planner not to choose a seq scan on a few pages. */
  assertSlotPathIndexes: boolean;
}>;

const DEFENSIVE_PREV: Readonly<Record<number, number>> = { 256: 0, 2000: 256, 4096: 2000, 16384: 4096 };
const defensiveTier = (slots: number): PlanTier => ({
  id: `a7-plan-defensive-${slots}`, shape: 'defensive-metadata-only', slots,
  versionRows: slots * STRESS_LIMITS.versionsPerSlot, fromSlots: DEFENSIVE_PREV[slots] ?? 0, assertSlotPathIndexes: slots >= 2000,
});
export const PLAN_TIERS: readonly PlanTier[] = [
  { id: 'a7-plan-legal-2048', shape: 'legal-reference', slots: STRESS_LIMITS.legal.releases * STRESS_LIMITS.legal.changedSlotsPerRelease,
    versionRows: STRESS_LIMITS.legal.releases * STRESS_LIMITS.legal.changedSlotsPerRelease, fromSlots: 0, assertSlotPathIndexes: true },
  ...STRESS_LIMITS.slotTiers.map(defensiveTier),
];

/** Final reference-tier totals (no repeated prefix tiers): legal 2,048/2,048/64 + defensive 16,384 slots x 64 = 1,048,576 versions/64 roots. */
export function computeReferenceTotals(tiers: readonly PlanTier[] = PLAN_TIERS) {
  const finalByShape = new Map<PlanShape, PlanTier>();
  for (const t of tiers) { const cur = finalByShape.get(t.shape); if (cur === undefined || t.slots > cur.slots) finalByShape.set(t.shape, t); }
  let slots = 0; let versions = 0;
  for (const t of finalByShape.values()) { slots += t.slots; versions += t.versionRows; }
  const datasets = finalByShape.size;
  return { datasets, slots, versions, roots: datasets * STRESS_LIMITS.rootsPerDataset, scopes: datasets, collections: datasets, rowsInserted: slots + versions };
}
export const REFERENCE_TOTALS = { datasets: 2, slots: 18_432, versions: 1_050_624, roots: 128, scopes: 2, collections: 2, rowsInserted: 1_069_056 } as const;

/** Production Story caps (publication.ts MAX_STORY_SUCCESSOR_ROOTS / MAX_STORY_MEMBER_SLOTS); the offline test pins them against the source text. */
export const STORY_PRODUCTION_CAPS = { successorRoots: 2048, memberSlots: 4096 } as const;
/**
 * Bounded legal Story metadata-only witness: root ordinal 0 = genesis (2 genesis entries), successor k = 1..2048 each adds one
 * passage slot, successors 1..2046 also add one descriptive slot; ONE version per slot, no slots x roots cross product.
 * Synthetic nonplayable metadata only; counted in the same cumulative growth/time envelope as the reference datasets.
 */
export const STORY_WITNESS = {
  genesisEntries: 2, successorRoots: 2048, rootsInclGenesis: 2049, passages: 2048, descriptiveSlots: 2046,
  slots: 4096, versions: 4096, versionsPerSlot: 1, rowsInserted: 8192,
} as const;
export const CUMULATIVE_ROWS_INSERTED = REFERENCE_TOTALS.rowsInserted + STORY_WITNESS.rowsInserted;
/** Born ordinal of each Story witness slot, in slot order; throws a precise contradiction if the production caps are narrower. */
export function storyWitnessBornOrdinals(caps: Readonly<{ successorRoots: number; memberSlots: number }> = STORY_PRODUCTION_CAPS): readonly number[] {
  const w = STORY_WITNESS;
  if (caps.successorRoots < w.successorRoots) throw new Error(`story-witness-cap-contradiction:successor-roots:${caps.successorRoots}<${w.successorRoots}`);
  if (caps.memberSlots < w.slots) throw new Error(`story-witness-cap-contradiction:member-slots:${caps.memberSlots}<${w.slots}`);
  const out: number[] = [];
  for (let i = 0; i < w.genesisEntries; i += 1) out.push(0);
  for (let k = 1; k <= w.successorRoots; k += 1) { out.push(k); if (k <= w.descriptiveSlots) out.push(k); }
  if (out.length !== w.slots) throw new Error('story-witness-slot-count');
  return out;
}

/** Identity of one PostgreSQL target as declared by its manifest. */
export type StressIdentity = Readonly<{ systemIdentifier: string; databaseOid: string; dbName: string; containerId: string; mountSource: string; nonce: string }>;
/** Name of the first aliased identity field between the stress and journey targets, or null when fully separate. */
export function identityAliasing(stress: StressIdentity, journey: StressIdentity): string | null {
  if (stress.systemIdentifier === journey.systemIdentifier && stress.databaseOid === journey.databaseOid) return 'system-identifier+database-oid';
  for (const k of ['dbName', 'containerId', 'mountSource', 'nonce'] as const) if (stress[k] === journey[k]) return k;
  return null;
}

// ------------------------------------------------------------------ pure planning helpers

export type Batch = Readonly<{ index: number; lo: number; hi: number }>;
/** Half-open ranges [lo, hi) of at most 512 rows covering exactly `total` rows starting at `start`; no overflow. */
export function planBatches(total: number, start = 0, size: number = STRESS_LIMITS.batchRows): readonly Batch[] {
  if (!Number.isSafeInteger(total) || total < 0 || !Number.isSafeInteger(start) || start < 0) throw new Error('plan-batches-invalid-range');
  if (!Number.isSafeInteger(size) || size < 1 || size > STRESS_LIMITS.batchRows) throw new Error('plan-batches-size-over-512');
  const out: Batch[] = [];
  for (let lo = start, i = 0; lo < start + total; lo += size, i += 1) out.push({ index: i, lo, hi: Math.min(lo + size, start + total) });
  return out;
}

/** Version-row count of a dataset; refuses any slot count beyond the tier family or rows beyond the cap. */
export function datasetVersionRows(shape: PlanShape, slots: number): number {
  if (!Number.isSafeInteger(slots) || slots < 0) throw new Error('dataset-slots-invalid');
  const maxSlots = shape === 'legal-reference' ? STRESS_LIMITS.legal.maxSlots : STRESS_LIMITS.slotTiers[STRESS_LIMITS.slotTiers.length - 1] as number;
  if (slots > maxSlots) throw new Error('dataset-slots-over-tier-family');
  const rows = shape === 'legal-reference' ? slots : slots * STRESS_LIMITS.versionsPerSlot;
  if (rows > STRESS_LIMITS.maxHistoryRowsPerDataset) throw new Error('dataset-history-rows-over-cap');
  return rows;
}

export type TierInsertPlan = Readonly<{ slotBatches: readonly Batch[]; versionBatches: readonly Batch[]; rows: number }>;
/** The insert plan of one tier increment (slots first, then version rows; exactly the increment, no overlap). */
export function planTierInsert(tier: PlanTier): TierInsertPlan {
  const slotsDelta = tier.slots - tier.fromSlots;
  if (slotsDelta <= 0) throw new Error('tier-increment-invalid');
  const versionStart = tier.shape === 'legal-reference' ? tier.fromSlots : tier.fromSlots * STRESS_LIMITS.versionsPerSlot;
  const versionTotal = datasetVersionRows(tier.shape, tier.slots) - datasetVersionRows(tier.shape, tier.fromSlots);
  const slotBatches = planBatches(slotsDelta, tier.fromSlots);
  const versionBatches = planBatches(versionTotal, versionStart);
  return { slotBatches, versionBatches, rows: slotsDelta + versionTotal };
}

export type StopInput = Readonly<{
  nowMs: number; phaseStartMs: number;
  /** Rows inserted by this run so far and rows still to insert for the current tier. */
  rowsDone: number; rowsRemaining: number;
  /** Observed data+WAL growth in bytes, or null when unobservable. */
  growthBytes: number | null;
}>;
export type StopDecision = Readonly<{ stop: false }> | Readonly<{ stop: true; reason: string }>;
/** Pure STOP rule: unknown feasibility or exceeded/projected-exceeded budget => stop (HOLD). Never widens a limit. */
export function evaluateStop(i: StopInput): StopDecision {
  const phase = STRESS_LIMITS.deadlines.stressPhaseMs;
  const elapsed = i.nowMs - i.phaseStartMs;
  if (!Number.isFinite(elapsed) || elapsed < 0) return { stop: true, reason: 'clock-unobservable' };
  if (elapsed >= phase) return { stop: true, reason: 'stress-phase-deadline' };
  if (i.rowsDone > 0 && elapsed + (elapsed / i.rowsDone) * i.rowsRemaining > phase) return { stop: true, reason: 'projected-stress-phase-deadline' };
  if (i.growthBytes === null || !Number.isFinite(i.growthBytes) || i.growthBytes < 0) return { stop: true, reason: 'growth-unobservable' };
  const cap = STRESS_LIMITS.resources.growthBytesMax;
  if (i.growthBytes >= cap) return { stop: true, reason: 'growth-cap' };
  if (i.rowsDone > 0 && (i.growthBytes / i.rowsDone) * (i.rowsDone + i.rowsRemaining) > cap) return { stop: true, reason: 'projected-growth-cap' };
  return { stop: false };
}

// ------------------------------------------------------------------ plan evidence (captured as data)

export type PlanSummary = Readonly<{
  nodeTypes: readonly string[]; indexNames: readonly string[]; seqScanRelations: readonly string[];
  scannedRows: number; actualRows: number; sharedHitBlocks: number; sharedReadBlocks: number; executionMs: number; planningMs: number;
}>;
const SCAN_NODES = new Set(['Seq Scan', 'Index Scan', 'Index Only Scan', 'Bitmap Heap Scan', 'Bitmap Index Scan', 'Tid Scan', 'Sample Scan']);
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : 0);
/** Summarize `EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON)` output (array or JSON text). Throws `plan-unparseable`. */
export function summarizePlan(json: unknown): PlanSummary {
  const parsed: unknown = typeof json === 'string' ? JSON.parse(json) : json;
  const top = Array.isArray(parsed) ? parsed[0] : parsed;
  if (typeof top !== 'object' || top === null || typeof (top as { Plan?: unknown }).Plan !== 'object') throw new Error('plan-unparseable');
  const root = (top as { Plan: Record<string, unknown> }).Plan;
  const nodeTypes = new Set<string>(); const indexNames = new Set<string>(); const seq = new Set<string>();
  let scanned = 0;
  const walk = (node: Record<string, unknown>): void => {
    const type = String(node['Node Type']);
    nodeTypes.add(type);
    if (typeof node['Index Name'] === 'string') indexNames.add(node['Index Name']);
    if (type === 'Seq Scan' && typeof node['Relation Name'] === 'string') seq.add(node['Relation Name']);
    if (SCAN_NODES.has(type) && type !== 'Bitmap Index Scan') {
      const loops = Math.max(1, num(node['Actual Loops']));
      scanned += (num(node['Actual Rows']) + num(node['Rows Removed by Filter']) + num(node['Rows Removed by Index Recheck'])) * loops;
    }
    const children = node.Plans;
    if (Array.isArray(children)) for (const c of children) if (typeof c === 'object' && c !== null) walk(c as Record<string, unknown>);
  };
  walk(root);
  return {
    nodeTypes: [...nodeTypes].sort(), indexNames: [...indexNames].sort(), seqScanRelations: [...seq].sort(), scannedRows: scanned,
    actualRows: num(root['Actual Rows']), sharedHitBlocks: num(root['Shared Hit Blocks']), sharedReadBlocks: num(root['Shared Read Blocks']),
    executionMs: num((top as Record<string, unknown>)['Execution Time']), planningMs: num((top as Record<string, unknown>)['Planning Time']),
  };
}

// ------------------------------------------------------------------ SQL (every table/column is in src/persistence/schema.ts)

/** One constant, plainly synthetic digest used for every stress revision id (never a valid committed body). */
/** SQL mirror of storyWitnessBornOrdinals (g = slot position 0..4095): 2 genesis, then (passage, descriptive) pairs for successors 1..2046, then passages 2047, 2048. */
const STORY_PAIR_END = STORY_WITNESS.genesisEntries + 2 * STORY_WITNESS.descriptiveSlots;
const STORY_BORN_SQL = `(CASE WHEN g < ${STORY_WITNESS.genesisEntries} THEN 0 WHEN g < ${STORY_PAIR_END} THEN 1 + (g - ${STORY_WITNESS.genesisEntries}) / 2 ELSE g - ${STORY_PAIR_END} + ${STORY_WITNESS.descriptiveSlots + 1} END)`;
/** Genesis entries and passages are player-known source passages; the per-successor descriptive slot is storyteller-private lore. */
export function storyWitnessClassOf(g: number): 'passage' | 'descriptive' {
  return g >= STORY_WITNESS.genesisEntries && g < STORY_PAIR_END && (g - STORY_WITNESS.genesisEntries) % 2 === 1 ? 'descriptive' : 'passage';
}
const STORY_DESC_SQL = `(g >= ${STORY_WITNESS.genesisEntries} AND g < ${STORY_PAIR_END} AND (g - ${STORY_WITNESS.genesisEntries}) % 2 = 1)`;
const STORY_CLASS_SQL = { role: `(CASE WHEN ${STORY_DESC_SQL} THEN 'lore' ELSE 'source-passage' END)`, visibility: `(CASE WHEN ${STORY_DESC_SQL} THEN 'storyteller-private' ELSE 'player-known' END)` };
export const STRESS_DUMMY_REVISION_DIGEST = 'f'.repeat(64);
const MARKER = '{"synthetic":"stress-fixture"}';
/** Deterministic v4-shaped UUID expression from library id + tag + integer (explicit deterministic IDs). */
const U = (tag: string, n: string): string =>
  `overlay(overlay(md5($1::text || '${tag}' || (${n})::text) placing '4' from 13) placing '8' from 17)::uuid`;

export const STRESS_SQL = {
  insertScope: `INSERT INTO library_scope (id, kind, reservation_intent_id, namespace_descriptor, namespace_digest, deployment_id, bucket)
VALUES ($1::uuid, 'reference', $2::uuid, $3, $4, $5::uuid, $6)`,
  insertCollection: `INSERT INTO library_collection (id, scope_id, kind, campaign_id, owner_id, reference_purpose)
VALUES ($1::uuid, $2::uuid, 'reference', NULL, $3, 'world')`,
  /** $1 library, $2 root count. Chain ordinal 0..n-1 with exact predecessor triple. */
  insertRoots: `INSERT INTO library_root (library_id, ordinal, id, digest, format, parent_ordinal, parent_id, member_count, delta_metadata)
SELECT $1::uuid, o, ${U(':root:', 'o')}, md5($1::text || ':root-digest-a:' || o::text) || md5($1::text || ':root-digest-b:' || o::text),
       'stress-synthetic', CASE WHEN o = 0 THEN NULL::int ELSE o - 1 END, CASE WHEN o = 0 THEN NULL::uuid ELSE ${U(':root:', 'o - 1')} END,
       0, '${MARKER}'::jsonb
FROM generate_series(0, $2::int - 1) AS o`,
  /** $1 library, $2 scope, $3 first slot index, $4 last slot index (inclusive). */
  insertSlots(shape: PlanShape): string {
    return `INSERT INTO library_member_slot (library_id, id, scope_id, document_id, path, born_ordinal)
SELECT $1::uuid, ${U(':slot:', 'g')}, $2::uuid, ${U(':doc:', 'g')}, 'stress/' || lpad(g::text, 6, '0') || '.md',
       ${shape === 'legal-reference' ? `g / ${STRESS_LIMITS.legal.changedSlotsPerRelease}` : '0'}
FROM generate_series($3::int, $4::int) AS g`;
  },
  /** $1 library, $2 scope, $3 first row index, $4 last row index (inclusive), $5 dummy digest. */
  insertVersions(shape: PlanShape): string {
    const g = shape === 'legal-reference' ? 'k' : `k / ${STRESS_LIMITS.versionsPerSlot}`;
    const o = shape === 'legal-reference' ? `k / ${STRESS_LIMITS.legal.changedSlotsPerRelease}` : `k % ${STRESS_LIMITS.versionsPerSlot}`;
    /** Defensive only: the LATEST selected version (ordinal 63) of every odd slot is deliberately invalid; earlier versions stay valid (no-fallback witness, not reachable through legitimate authoring). */
    const bad = shape === 'legal-reference' ? 'false' : `(o = ${STRESS_LIMITS.versionsPerSlot - 1} AND g % 2 = 1)`;
    return `WITH r AS (SELECT k, ${g} AS g, ${o} AS o FROM generate_series($3::int, $4::int) AS k)
INSERT INTO library_member_version (library_id, slot_id, ordinal, id, scope_id, document_id, revision_id, generation, title, role, authority, visibility, provenance)
SELECT $1::uuid, ${U(':slot:', 'g')}, o, ${U(':version:', 'k')}, $2::uuid, ${U(':doc:', 'g')}, $5::text, (1 + o)::bigint,
       'stress-title-' || g::text || CASE WHEN g % 1024 = 0 THEN '-needle' ELSE '' END,
       CASE WHEN ${bad} THEN 'stress-synthetic-role' WHEN g % 2 = 0 THEN 'source-passage' ELSE 'lore' END,
       CASE WHEN ${bad} THEN 'stress-synthetic-authority' ELSE 'canon' END,
       CASE WHEN ${bad} THEN 'stress-synthetic-visibility' WHEN g % 2 = 0 THEN 'player-known' ELSE 'storyteller-private' END, '${MARKER}'::jsonb
FROM r`;
  },
  /** Story witness (story-kind scope/collection; campaign_id is a plain unique column with no FK, so a synthetic nonplayable id is admissible). */
  insertStoryScope: `INSERT INTO library_scope (id, kind, reservation_intent_id, namespace_descriptor, namespace_digest, deployment_id, bucket)
VALUES ($1::uuid, 'story', $2::uuid, $3, $4, $5::uuid, $6)`,
  insertStoryCollection: `INSERT INTO library_collection (id, scope_id, kind, campaign_id, owner_id, reference_purpose)
VALUES ($1::uuid, $2::uuid, 'story', $3::uuid, NULL, NULL)`,
  /** $1 library, $2 scope, $3 first slot position, $4 last (inclusive). One slot per position, born ordinal per storyWitnessBornOrdinals (SQL mirror). */
  insertStorySlots: `INSERT INTO library_member_slot (library_id, id, scope_id, document_id, path, born_ordinal)
SELECT $1::uuid, ${U(':slot:', 'g')}, $2::uuid, ${U(':doc:', 'g')}, 'story/' || lpad(g::text, 6, '0') || '.md', ${STORY_BORN_SQL}
FROM generate_series($3::int, $4::int) AS g`,
  /** $1 library, $2 scope, $3 first slot position, $4 last, $5 dummy digest. Exactly one version per slot at its born ordinal. */
  insertStoryVersions: `INSERT INTO library_member_version (library_id, slot_id, ordinal, id, scope_id, document_id, revision_id, generation, title, role, authority, visibility, provenance)
SELECT $1::uuid, ${U(':slot:', 'g')}, ${STORY_BORN_SQL}, ${U(':version:', 'g')}, $2::uuid, ${U(':doc:', 'g')}, $5::text, 1::bigint,
       'story-witness-' || g::text, ${STORY_CLASS_SQL.role}, 'canon', ${STORY_CLASS_SQL.visibility}, '${MARKER}'::jsonb
FROM generate_series($3::int, $4::int) AS g`,
  storyCounts: `SELECT (SELECT count(*) FROM library_root WHERE library_id = $1)::int AS roots,
  (SELECT count(*) FROM library_member_slot WHERE library_id = $1)::int AS slots,
  (SELECT count(*) FROM library_member_version WHERE library_id = $1)::int AS versions,
  (SELECT count(*) FROM library_member_version WHERE library_id = $1 AND provenance @> '${MARKER}'::jsonb AND revision_id = $2)::int AS marked,
  (SELECT count(*) FROM library_member_version WHERE library_id = $1 AND role = 'source-passage' AND visibility = 'player-known' AND authority = 'canon')::int AS passages,
  (SELECT count(*) FROM library_member_version WHERE library_id = $1 AND role = 'lore' AND visibility = 'storyteller-private' AND authority = 'canon')::int AS descriptive,
  (SELECT count(*) FROM library_member_slot WHERE library_id = $1 AND born_ordinal = 0)::int AS genesis,
  (SELECT count(*) FROM library_member_version v JOIN library_member_slot s ON s.library_id = v.library_id AND s.id = v.slot_id WHERE v.library_id = $1 AND v.ordinal <> s.born_ordinal)::int AS bornMismatch,
  (SELECT count(*) FROM (SELECT 1 FROM library_member_version WHERE library_id = $1 GROUP BY slot_id HAVING count(*) <> 1) x)::int AS notOneVersion,
  (SELECT count(*) FROM library_collection c JOIN library_scope sc ON sc.id = c.scope_id WHERE c.id = $1 AND c.kind = 'story' AND sc.kind = 'story' AND c.campaign_id IS NOT NULL)::int AS storyKind`,
  analyze: ['ANALYZE library_root', 'ANALYZE library_member_slot', 'ANALYZE library_member_version'],
  identity: `SELECT current_database() AS db, (SELECT system_identifier::text FROM pg_control_system()) AS sysid,
  (SELECT oid::text FROM pg_database WHERE datname = current_database()) AS dboid`,
  emptiness: `SELECT (SELECT count(*) FROM library_scope)::int AS scopes, (SELECT count(*) FROM library_collection)::int AS collections,
  (SELECT count(*) FROM library_root)::int AS roots, (SELECT count(*) FROM library_member_slot)::int AS slots,
  (SELECT count(*) FROM library_member_version)::int AS versions`,
  baseline: 'SELECT pg_database_size(current_database())::text AS db_bytes, pg_current_wal_lsn()::text AS lsn',
  sizes: `SELECT pg_total_relation_size('library_member_slot')::text AS slot_total, pg_indexes_size('library_member_slot')::text AS slot_index,
  pg_total_relation_size('library_member_version')::text AS version_total, pg_indexes_size('library_member_version')::text AS version_index,
  pg_database_size(current_database())::text AS db_bytes, pg_wal_lsn_diff(pg_current_wal_lsn(), $1::pg_lsn)::text AS wal_bytes`,
  counts: `SELECT (SELECT count(*) FROM library_root WHERE library_id = $1)::int AS roots,
  (SELECT count(*) FROM library_member_slot WHERE library_id = $1)::int AS slots,
  (SELECT count(*) FROM library_member_version WHERE library_id = $1)::int AS versions,
  (SELECT count(*) FROM library_member_version WHERE library_id = $1 AND provenance @> '${MARKER}'::jsonb AND revision_id = $2)::int AS marked`,
  versionShapeViolations(shape: PlanShape): string {
    return shape === 'legal-reference'
      ? `SELECT count(*)::int AS n FROM library_member_version v JOIN library_member_slot s ON s.library_id = v.library_id AND s.id = v.slot_id
         WHERE v.library_id = $1 AND v.ordinal <> s.born_ordinal`
      : `SELECT count(*)::int AS n FROM (SELECT 1 FROM library_member_version WHERE library_id = $1 GROUP BY slot_id
         HAVING count(*) <> ${STRESS_LIMITS.versionsPerSlot} OR min(ordinal) <> 0 OR max(ordinal) <> ${STRESS_LIMITS.versionsPerSlot - 1}) bad`;
  },
  slotIdByPath: 'SELECT id FROM library_member_slot WHERE library_id = $1 AND path = $2',
  versionIdByPath: `SELECT v.id FROM library_member_version v JOIN library_member_slot s ON s.library_id = v.library_id AND s.id = v.slot_id
WHERE s.library_id = $1 AND s.path = $2 AND v.ordinal = $3`,
  exactPath: 'SELECT id FROM library_member_slot WHERE library_id = $1 AND path = $2',
  /** Half-open byte range [p/, p0) of descendants of prefix p (SCHEMA 3). */
  pathRange: `SELECT id, path FROM library_member_slot WHERE library_id = $1 AND path >= $2 AND path < $3 ORDER BY path COLLATE "C" LIMIT ${STRESS_LIMITS.pageLimit + 1}`,
  exactVersionId: `SELECT v.slot_id FROM library_member_version v JOIN library_member_slot s ON s.library_id = v.library_id AND s.id = v.slot_id
WHERE v.library_id = $1 AND v.id = $2`,
  asOf: 'SELECT ordinal FROM library_member_version WHERE library_id = $1 AND slot_id = $2 AND ordinal <= $3 ORDER BY ordinal DESC LIMIT 1',
  /**
   * EXACT production `src/server/navigation.ts::queryMembership` SQL (same selected columns, MATERIALIZED chosen CTE, lateral
   * latest-version-at-or-below-ordinal LIMIT 1, `born_ordinal <= ordinal`, optional C range and afterPath, C order). Bound
   * args in production order: $1 ordinal, $2 library, $3 ordinal, then [$4 lower, $5 upper] when `range`, then afterPath.
   * There is NO outer LIMIT, filter or aggregation: metadata-triple visibility, literal search and pagination happen in JS.
   */
  discovery(o: { range: boolean; after: boolean }): string {
    const rangeSql = o.range ? 'AND s.path >= $4 AND s.path < $5' : '';
    const afterSql = o.after ? `AND s.path > $${o.range ? 6 : 4}` : '';
    return `
    WITH chosen AS MATERIALIZED (
      SELECT
        s.path,
        s.id AS slot_id,
        s.scope_id,
        s.document_id,
        v.id AS version_id,
        v.revision_id,
        v.generation,
        v.title,
        v.role,
        v.authority,
        v.visibility
      FROM library_member_slot s
      LEFT JOIN LATERAL (
        SELECT
          id,
          revision_id,
          generation,
          scope_id,
          document_id,
          title,
          role,
          authority,
          visibility
        FROM library_member_version v
        WHERE v.library_id = s.library_id
          AND v.slot_id = s.id
          AND v.ordinal <= $1
        ORDER BY v.ordinal DESC
        LIMIT 1
      ) v ON true
      WHERE s.library_id = $2
        AND s.born_ordinal <= $3
        ${rangeSql}
        ${afterSql}
    )
    SELECT
      path,
      slot_id,
      scope_id,
      document_id,
      version_id,
      revision_id,
      generation,
      title,
      role,
      authority,
      visibility
    FROM chosen
    ORDER BY path COLLATE "C"
  `;
  },
} as const;

// ------------------------------------------------------------------ host and query specs

export type NativePlanHost = Readonly<{
  /** authorizeTarget() brand of the SEPARATE owned stress manifest. */
  target: AuthorizedTarget;
  /** manifestDigest of the retained-body journey manifest; the stress manifest must differ (no shared DB). */
  journeyManifestDigest: string;
  /** Declared identity of the retained-body journey target (system identifier + DB OID + names/mount/nonce). Absent => HOLD. */
  journey?: StressIdentity;
  /** Separate SQL session (own connection) on the stress database only. */
  openSession: (label: string) => Promise<NativeSql>;
  /** Actual free bytes on the PostgreSQL data directory (e.g. `df -PB1` through the owned container), null if unobservable. */
  freeDiskBytes: () => Promise<number | null>;
  /** Monotonic clock in ms (performance.now style). */
  now: () => number;
}>;

type ParamCtx = Readonly<{ library: string; slotPath: (i: number) => string; slotId: Readonly<Record<string, string>>; versionId: string }>;
export type QuerySpec = Readonly<{
  id: string;
  sql: string;
  params: (c: ParamCtx) => readonly unknown[];
  count: 'rows' | 'membership';
  /** For `membership` specs: the JS-visible page+1 count; for `rows` specs the returned row count. */
  expectedRows: number;
  /** `membership` only: the actual queryMembership selection and the expected SQL-selected / JS-visible split. */
  membership?: MembershipExpectation;
  /** Optional exact selected ordinal read from the first returned row. */
  expectedOrdinal?: number;
  /** Index names of which at least one must appear in the plan. */
  indexAnyOf?: readonly string[];
  /** Relations on which a Seq Scan is a FAIL of the access path. */
  noSeqScanOn?: readonly string[];
}>;
const VERSION_PKEY = 'library_member_version_pkey';
const SLOT_PATH = 'library_member_slot_library_id_path';
const pad6 = (n: number): string => String(n).padStart(6, '0');
export const slotPath = (i: number): string => `stress/${pad6(i)}.md`;

// ---- actual navigation split: SQL selection (queryMembership, no filter) vs JS visibility/search/pagination

const STRESS_RANGE = prefixDescendantRange('stress');
export type Meta = Readonly<{ role: string; authority: string; visibility: string }>;
/** JS mirror of the version metadata written by insertVersions (SQL CASE); `o` is the version ordinal. */
export function metadataOf(shape: PlanShape, g: number, o: number): Meta {
  if (shape === 'defensive-metadata-only' && o === STRESS_LIMITS.versionsPerSlot - 1 && g % 2 === 1) {
    return { role: 'stress-synthetic-role', authority: 'stress-synthetic-authority', visibility: 'stress-synthetic-visibility' };
  }
  return g % 2 === 0 ? { role: 'source-passage', authority: 'canon', visibility: 'player-known' } : { role: 'lore', authority: 'canon', visibility: 'storyteller-private' };
}
/** Version ordinal the SQL selection must pick for slot g at as-of `ordinal`. */
export const selectedOrdinalOf = (shape: PlanShape, g: number, ordinal: number): number =>
  shape === 'legal-reference' ? Math.floor(g / STRESS_LIMITS.legal.changedSlotsPerRelease) : ordinal;
export type MembershipSpec = Readonly<{ ordinal: number; range: boolean; afterIdx: number | null; query: string | null }>;
export type MembershipExpectation = Readonly<MembershipSpec & {
  shape: PlanShape; lo: number; hi: number;
  selected: number; visible: number; page: number; knownCanonVisible: number; privateVisible: number; invalidSelected: number;
}>;
export type MembershipRowLike = Readonly<{ path: string; version_id: unknown; generation: unknown; title: string; role: string; authority: string; visibility: string }>;
export type MembershipObservation = Readonly<{
  broken: boolean; selected: number; visible: number; page: number; knownCanonVisible: number; privateVisible: number; invalidSelected: number;
}>;
/** Literal matching exactly as navigation.ts::matchesMetadataQuery. */
const matchesQuery = (title: string, path: string, q: string | null): boolean => q === null || title.includes(q) || path.includes(q);
/** Apply the ACTUAL exported metadata-triple predicate, literal search and page+1 cut to rows already selected by SQL. */
export function observeMembership(rows: readonly MembershipRowLike[], query: string | null, limit: number = STRESS_LIMITS.pageLimit): MembershipObservation {
  const broken = rows.some((r) => r.version_id === undefined || r.version_id === null);
  let visible = 0; let known = 0; let priv = 0; let invalid = 0;
  for (const r of rows) {
    if (r.version_id === undefined || r.version_id === null) continue;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (!isAllowedMetadataTriple(r.role as any, r.authority as any, r.visibility as any)) { invalid += 1; continue; }
    if (!matchesQuery(r.title, r.path, query)) continue;
    visible += 1;
    if (r.visibility === 'player-known' && r.role === 'source-passage' && r.authority === 'canon') known += 1;
    else if (r.visibility === 'storyteller-private') priv += 1;
  }
  return { broken, selected: rows.length, visible, page: Math.min(limit + 1, visible), knownCanonVisible: known, privateVisible: priv, invalidSelected: invalid };
}
/** Expected membership split, derived from the dataset definition (not from an observation). */
export function expectMembership(shape: PlanShape, S: number, m: MembershipSpec): MembershipExpectation {
  const born = (g: number): number => (shape === 'legal-reference' ? Math.floor(g / STRESS_LIMITS.legal.changedSlotsPerRelease) : 0);
  const lo = m.afterIdx === null ? 0 : m.afterIdx + 1;
  let hi = lo;
  while (hi < S && born(hi) <= m.ordinal) hi += 1; // legal born ordinals are non-decreasing in slot index
  const rows: MembershipRowLike[] = [];
  for (let g = lo; g < hi; g += 1) {
    const meta = metadataOf(shape, g, selectedOrdinalOf(shape, g, m.ordinal));
    rows.push({ path: slotPath(g), version_id: 'x', generation: 0, title: `stress-title-${g}${g % 1024 === 0 ? '-needle' : ''}`, ...meta });
  }
  const o = observeMembership(rows, m.query);
  return { ...m, shape, lo, hi, selected: o.selected, visible: o.visible, page: o.page, knownCanonVisible: o.knownCanonVisible, privateVisible: o.privateVisible, invalidSelected: o.invalidSelected };
}
const membershipSpec = (id: string, shape: PlanShape, S: number, m: MembershipSpec, extra: object): QuerySpec => {
  const e = expectMembership(shape, S, m);
  return {
    id, sql: STRESS_SQL.discovery({ range: m.range, after: m.afterIdx !== null }), count: 'membership', expectedRows: e.page, membership: e,
    params: (c) => [m.ordinal, c.library, m.ordinal, ...(m.range ? [STRESS_RANGE.lower, STRESS_RANGE.upper] : []), ...(m.afterIdx === null ? [] : [c.slotPath(m.afterIdx)])],
    ...extra,
  };
};

/** Static query expectations of a tier (also the source of the registry discriminators). */
export function queryExpectations(tier: PlanTier): readonly QuerySpec[] {
  const S = tier.slots; const legal = tier.shape === 'legal-reference';
  const lim = STRESS_LIMITS.pageLimit + 1;
  const discoveryIndex = { indexAnyOf: [VERSION_PKEY], noSeqScanOn: ['library_member_version'] } as const;
  const deep = STRESS_LIMITS.versionsPerSlot - 1;
  const specs: QuerySpec[] = [
    membershipSpec('discoveryFirstPageDeep', tier.shape, S, { ordinal: deep, range: false, afterIdx: null, query: null }, discoveryIndex),
    membershipSpec('discoveryFirstPageMid', tier.shape, S, { ordinal: 31, range: false, afterIdx: null, query: null }, discoveryIndex),
    membershipSpec('discoveryPrefixRange', tier.shape, S, { ordinal: deep, range: true, afterIdx: null, query: null }, discoveryIndex),
    membershipSpec('discoveryLastPage', tier.shape, S, { ordinal: legal ? deep : 31, range: false, afterIdx: S - lim, query: null }, discoveryIndex),
    membershipSpec('discoverySparseHits', tier.shape, S, { ordinal: deep, range: false, afterIdx: null, query: 'needle' }, discoveryIndex),
    membershipSpec('discoveryZeroHits', tier.shape, S, { ordinal: deep, range: false, afterIdx: null, query: 'no-such-stress-needle' }, discoveryIndex),
    { id: 'exactVersionId', sql: STRESS_SQL.exactVersionId, params: (c) => [c.library, c.versionId], count: 'rows', expectedRows: 1,
      indexAnyOf: ['library_member_version_id', 'library_member_version_library_id_slot_id_id'] },
  ];
  if (legal) {
    specs.push(
      { id: 'asOfBeforeBorn', sql: STRESS_SQL.asOf, params: (c) => [c.library, c.slotId.last, deep - 1], count: 'rows', expectedRows: 0, indexAnyOf: [VERSION_PKEY] },
      { id: 'asOfAtBorn', sql: STRESS_SQL.asOf, params: (c) => [c.library, c.slotId.last, deep], count: 'rows', expectedRows: 1, expectedOrdinal: deep, indexAnyOf: [VERSION_PKEY] },
    );
  } else {
    specs.push(
      { id: 'asOfDeep', sql: STRESS_SQL.asOf, params: (c) => [c.library, c.slotId.first, 31], count: 'rows', expectedRows: 1, expectedOrdinal: 31, indexAnyOf: [VERSION_PKEY] },
      { id: 'asOfLatest', sql: STRESS_SQL.asOf, params: (c) => [c.library, c.slotId.first, deep], count: 'rows', expectedRows: 1, expectedOrdinal: deep, indexAnyOf: [VERSION_PKEY] },
    );
  }
  if (tier.assertSlotPathIndexes) {
    specs.push(
      { id: 'exactPathHit', sql: STRESS_SQL.exactPath, params: (c) => [c.library, c.slotPath(Math.floor(S / 2))], count: 'rows', expectedRows: 1, indexAnyOf: [SLOT_PATH] },
      { id: 'exactPathMiss', sql: STRESS_SQL.exactPath, params: (c) => [c.library, 'stress/absent.md'], count: 'rows', expectedRows: 0, indexAnyOf: [SLOT_PATH] },
      { id: 'pathPrefixRange', sql: STRESS_SQL.pathRange, params: (c) => [c.library, 'stress/', 'stress0'], count: 'rows', expectedRows: Math.min(lim, S), indexAnyOf: [SLOT_PATH] },
    );
  }
  return specs;
}

// ------------------------------------------------------------------ case registry

export type NativePlanProof = 'LIB-A7';
export type NativePlanEvidence = {
  tierId: string;
  plans: Record<string, PlanSummary & { elapsedMs: number }>;
  sizes?: Readonly<{ slotTotal: number; slotIndex: number; versionTotal: number; versionIndex: number; dbBytes: number; walBytes: number; growthBytes: number }>;
  insert?: Readonly<{ batches: number; maxBatchRows: number; maxBatchMs: number; rows: number; elapsedMs: number }>;
};
export type NativePlanOutcome = Readonly<{ observed: NativeObservations; evidence: NativePlanEvidence; hold?: string }>;
export type NativePlanReceipt = Readonly<{
  caseId: string; proof: NativePlanProof; status: NativeCaseStatus; reason: string; observed: NativeObservations; evidence?: NativePlanEvidence;
}>;
export type NativePlanCaseDefinition = Readonly<{
  id: string; proof: NativePlanProof; title: string; tier: PlanTier;
  discriminators: readonly NativeDiscriminator[];
  /** caseDeadlineMs = the 15 min stress phase (shared); there are no barriers (barrierDeadlineMs 0). */
  budget: NativeCaseBudget;
  execute: (host: NativePlanHost, run: StressRun) => Promise<NativePlanOutcome>;
}>;

const D = (id: string, description: string, expected: NativeObservation): NativeDiscriminator => ({ id, description, expected });

function discriminatorsFor(tier: PlanTier): NativeDiscriminator[] {
  const plan = planTierInsert(tier);
  const out: NativeDiscriminator[] = [
    D('slotRows', 'slot rows of the dataset read back from SQL', tier.slots),
    D('versionRows', 'history version rows of the dataset read back from SQL', tier.versionRows),
    D('rootRows', 'root rows (64 releases worth)', STRESS_LIMITS.rootsPerDataset),
    D('historyRowsWithinCap', 'version rows <= 1,048,576', true),
    D('versionShapeViolations', 'every slot has exactly the declared version ordinals (deep history / born-only)', 0),
    D('syntheticMarkerRows', 'every version row carries the synthetic marker and the dummy digest (no body refs)', tier.versionRows),
    D('insertBatchCount', 'slot+version insert batches of this increment = ceil(n/512) each', plan.slotBatches.length + plan.versionBatches.length),
    D('insertRowsEqualPlan', 'rows inserted by this tier equal the planned increment', plan.rows),
    D('maxInsertBatchRowsWithin512', 'no batch carried more than 512 rows', true),
    D('setupBatchesWithinDeadline', 'every insert transaction <= 15 s (statement <= 10 s, lock <= 1 s)', true),
    D('queriesWithinRegularDeadline', 'every measured query <= 2 s statement (5 s policy, 1 s lock)', true),
    D('stressPhaseWithinDeadline', 'elapsed stress phase < 15 min', true),
    D('memoryLimitWithinBudget', 'manifest PostgreSQL memory <= 2 GiB', true),
    D('freeDiskAtLeastMinimum', 'observed free disk >= 8 GiB and manifest disk >= 8 GiB', true),
    D('growthWithinBudget', 'observed data + WAL growth < 6 GiB', true),
    D('sizesObserved', 'relation, index and database sizes observed and positive', true),
    D('walObserved', 'WAL bytes via pg_wal_lsn_diff observed', true),
    D('stressDatabaseSeparateFromJourney', 'stress manifest digest differs from the retained journey manifest', true),
    D('discoveryBroken', 'selected-version discovery reports no missing selected version', false),
  ];
  if (tier.id === PLAN_TIERS[PLAN_TIERS.length - 1]?.id) {
    const w = STORY_WITNESS;
    out.push(
      D('storyRootRows', 'Story witness roots incl genesis (2049 = 2048 successors + genesis)', w.rootsInclGenesis),
      D('storySlotRows', 'Story witness slot rows', w.slots), D('storyVersionRows', 'Story witness version rows (one per slot)', w.versions),
      D('storyMarkerRows', 'every Story witness version carries the synthetic marker and dummy digest', w.versions),
      D('storyPassageRows', 'player-known canon source-passage versions (genesis entries + passages)', w.genesisEntries + w.passages),
      D('storyDescriptiveRows', 'storyteller-private descriptive versions', w.descriptiveSlots),
      D('storyGenesisSlots', 'slots born at genesis ordinal 0', w.genesisEntries),
      D('storyBornMismatch', 'every version ordinal equals its slot born ordinal', 0), D('storyNotOneVersionSlots', 'no slot has other than one version (no slots x roots cross product)', 0),
      D('storyKindBound', 'story-kind scope and collection with a campaign id', 1),
      D('storyInsertRowsEqualPlan', 'Story witness slot+version rows inserted equal 8192', w.rowsInserted),
      D('storyBatchCount', 'Story witness batches = 2 x ceil(4096/512)', 2 * Math.ceil(w.slots / STRESS_LIMITS.batchRows)),
      D('storyMaxBatchRowsWithin512', 'no Story witness batch above 512 rows', true),
      D('cumulativeRowsInserted', 'one cumulative rowsInserted count over reference datasets plus Story witness', CUMULATIVE_ROWS_INSERTED),
      D('cumulativeGrowthWithinBudget', 'data+WAL growth after the Story witness < 6 GiB (same envelope)', true),
    );
  }
  for (const q of queryExpectations(tier)) {
    out.push(D(`${q.id}Rows`, q.membership === undefined ? `${q.id}: returned rows` : `${q.id}: JS-visible page+1 after the actual metadata-triple predicate and literal search`, q.expectedRows));
    if (q.membership !== undefined) {
      const m = q.membership;
      out.push(D(`${q.id}SelectedRows`, `${q.id}: rows selected by the actual queryMembership SQL (before any JS filtering; no physical LIMIT)`, m.selected));
      out.push(D(`${q.id}SelectedRowsExact`, `${q.id}: exact selected path order, selected generation (= 1 + selected ordinal) and non-null version`, true));
      out.push(D(`${q.id}InvalidSelectedRows`, `${q.id}: selected rows whose latest selected metadata is not an allowed triple (no fallback to an earlier valid version)`, m.invalidSelected));
      out.push(D(`${q.id}KnownCanonVisible`, `${q.id}: visible player-known canon source-passage class`, m.knownCanonVisible));
      out.push(D(`${q.id}PrivateVisible`, `${q.id}: visible storyteller-private descriptive class`, m.privateVisible));
    }
    out.push(D(`${q.id}PlanObserved`, `${q.id}: EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) captured`, true));
    if (q.indexAnyOf !== undefined) out.push(D(`${q.id}UsesExpectedIndex`, `${q.id}: plan uses ${q.indexAnyOf.join(' or ')}`, true));
    if (q.noSeqScanOn !== undefined) out.push(D(`${q.id}NoSeqScanOnVersion`, `${q.id}: no Seq Scan on ${q.noSeqScanOn.join(',')}`, true));
    if (q.expectedOrdinal !== undefined) out.push(D(`${q.id}Ordinal`, `${q.id}: selected ordinal`, q.expectedOrdinal));
  }
  return out;
}

// ------------------------------------------------------------------ executor

/** Stop of the affected scope: the tier is HOLD (never PASS), no limit is widened and no later tier runs. */
export class PlanHold extends Error {
  readonly reason: string;
  constructor(reason: string) { super(reason); this.name = 'PlanHold'; this.reason = reason; }
}
/** Refusal of an unsafe target (e.g. shared manifest): a FAIL, not a HOLD. */
export class PlanRefusal extends Error {
  readonly code: string;
  constructor(code: string) { super(code); this.name = 'PlanRefusal'; this.code = code; }
}

type DatasetState = { slots: number; created: boolean; library: string; scope: string };
export type StressRun = {
  readonly host: NativePlanHost;
  readonly setup: NativeSql;
  readonly regular: NativeSql;
  phaseStartMs: number | null;
  baselineDbBytes: number;
  baselineLsn: string;
  rowsInserted: number;
  /** Data + WAL growth at the last checkpoint (0 until the first 4096-row check). */
  lastGrowthBytes: number;
  freeDiskBytes: number;
  datasets: Map<PlanShape, DatasetState>;
};

const detUuid = (label: string): string => {
  const h = createHash('sha256').update(label).digest('hex').slice(0, 32).split('');
  h[12] = '4'; h[16] = '8';
  const s = h.join('');
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
};
const bigNum = (v: unknown, what: string): number => {
  const n = Number(v);
  if (v === null || v === undefined || !Number.isFinite(n) || n < 0) throw new PlanHold(`unobservable:${what}`);
  return n;
};
const intRow = (v: unknown): number => Number(v);
const pgCode = (e: unknown): string | undefined => (typeof e === 'object' && e !== null && typeof (e as { code?: unknown }).code === 'string' ? (e as { code: string }).code : undefined);
/** Statement/lock timeouts are deadline stops (HOLD), not silent retries or widened limits. */
async function guarded<T>(phase: string, op: () => Promise<T>): Promise<T> {
  try { return await op(); } catch (e) {
    const code = pgCode(e);
    if (code === '57014') throw new PlanHold(`statement-timeout:${phase}`);
    if (code === '55P03') throw new PlanHold(`lock-timeout:${phase}`);
    throw e;
  }
}
const sessionSettings = (d: { statementMs: number; lockMs: number }): readonly string[] =>
  [`SET statement_timeout = ${d.statementMs}`, `SET lock_timeout = ${d.lockMs}`];

/** Preflight of the separate owned stress database. Nothing is created; any doubt is HOLD, a shared manifest is FAIL. */
export async function createStressRun(host: NativePlanHost): Promise<StressRun> {
  assertAuthorized(host.target);
  const m = host.target.manifest;
  if (m.manifestDigest === host.journeyManifestDigest) throw new PlanRefusal('stress-manifest-shared-with-journey');
  if (m.resource.postgresMemoryBytes > STRESS_LIMITS.resources.postgresMemoryBytesMax) throw new PlanHold('postgres-memory-over-budget');
  if (m.resource.postgresDiskBytes < STRESS_LIMITS.resources.freeDiskBytesMin) throw new PlanHold('postgres-disk-below-minimum');
  const free = await host.freeDiskBytes();
  if (free === null || !Number.isFinite(free)) throw new PlanHold('free-disk-unobservable');
  if (free < STRESS_LIMITS.resources.freeDiskBytesMin) throw new PlanHold('free-disk-below-minimum');
  const setup = await host.openSession('stress-setup');
  let regular: NativeSql | undefined;
  try {
    regular = await host.openSession('stress-regular');
    for (const s of sessionSettings(STRESS_LIMITS.deadlines.setup)) await setup.query(s);
    for (const s of sessionSettings(STRESS_LIMITS.deadlines.regular)) await regular.query(s);
    const id = await guarded('preflight', () => setup.query(STRESS_SQL.identity));
    if (String(id.rows[0]?.db) !== m.postgres.dbName) throw new PlanHold('database-identity-mismatch');
    const stressId: StressIdentity = { systemIdentifier: String(id.rows[0]?.sysid), databaseOid: String(id.rows[0]?.dboid), dbName: String(id.rows[0]?.db),
      containerId: m.postgres.containerId, mountSource: m.postgres.mountSource, nonce: m.nonce };
    if (stressId.systemIdentifier !== m.postgres.systemIdentifier || stressId.databaseOid !== m.postgres.databaseOid) throw new PlanHold('database-identity-mismatch');
    if (host.journey === undefined) throw new PlanHold('journey-identity-unobservable');
    const alias = identityAliasing(stressId, host.journey);
    if (alias !== null) throw new PlanRefusal(`stress-target-aliases-journey:${alias}`);
    const empty = (await guarded('preflight', () => setup.query(STRESS_SQL.emptiness))).rows[0];
    if (empty === undefined || Object.values(empty).some((v) => intRow(v) !== 0)) throw new PlanHold('stress-database-not-empty');
    const base = (await guarded('preflight', () => setup.query(STRESS_SQL.baseline))).rows[0];
    return {
      host, setup, regular, phaseStartMs: null, baselineDbBytes: bigNum(base?.db_bytes, 'baseline-db-bytes'),
      baselineLsn: typeof base?.lsn === 'string' ? base.lsn : (() => { throw new PlanHold('unobservable:baseline-lsn'); })(),
      rowsInserted: 0, lastGrowthBytes: 0, freeDiskBytes: free, datasets: new Map(),
    };
  } catch (e) {
    await setup.close(); if (regular !== undefined) await regular.close();
    throw e;
  }
}
export async function closeStressRun(run: StressRun): Promise<void> {
  await run.setup.close(); await run.regular.close();
}

type SizeRead = NonNullable<NativePlanEvidence['sizes']>;
async function readSizes(run: StressRun): Promise<SizeRead> {
  const r = (await guarded('sizes', () => run.setup.query(STRESS_SQL.sizes, [run.baselineLsn]))).rows[0];
  const wal = bigNum(r?.wal_bytes, 'wal-bytes'); const db = bigNum(r?.db_bytes, 'db-bytes');
  return {
    slotTotal: bigNum(r?.slot_total, 'slot-total'), slotIndex: bigNum(r?.slot_index, 'slot-index'),
    versionTotal: bigNum(r?.version_total, 'version-total'), versionIndex: bigNum(r?.version_index, 'version-index'),
    dbBytes: db, walBytes: wal, growthBytes: Math.max(0, db - run.baselineDbBytes) + wal,
  };
}

function checkStop(run: StressRun, rowsRemaining: number, growthBytes: number | null): void {
  if (run.phaseStartMs === null) throw new PlanHold('stress-phase-not-started');
  const d = evaluateStop({ nowMs: run.host.now(), phaseStartMs: run.phaseStartMs, rowsDone: run.rowsInserted, rowsRemaining, growthBytes });
  if (d.stop) throw new PlanHold(d.reason);
}

async function batchTx(run: StressRun, sql: string, params: readonly unknown[]): Promise<number> {
  const t0 = run.host.now();
  try {
    await run.setup.query('BEGIN');
    await run.setup.query('SET LOCAL lock_timeout = 1000');
    await guarded('setup-batch', () => run.setup.query(sql, params));
    await run.setup.query('COMMIT');
  } catch (e) {
    try { await run.setup.query('ROLLBACK'); } catch { /* connection state is the HOLD evidence */ }
    throw e;
  }
  const ms = run.host.now() - t0;
  if (ms > STRESS_LIMITS.deadlines.setup.policyMs) throw new PlanHold('setup-batch-deadline');
  return ms;
}

async function createDataset(run: StressRun, tier: PlanTier): Promise<DatasetState> {
  const label = `lib-e1-12-stress:${tier.shape}`;
  const state: DatasetState = { slots: 0, created: false, library: detUuid(`${label}:library`), scope: detUuid(`${label}:scope`) };
  await batchTx(run, STRESS_SQL.insertScope, [
    state.scope, detUuid(`${label}:reservation`), 'stress-synthetic-no-origin',
    createHash('sha256').update(`${label}:namespace`).digest('hex'), detUuid(`${label}:deployment`), `stress-synthetic-${tier.shape}`,
  ]);
  await batchTx(run, STRESS_SQL.insertCollection, [state.library, state.scope, 'stress-synthetic-owner']);
  await batchTx(run, STRESS_SQL.insertRoots, [state.library, STRESS_LIMITS.rootsPerDataset]);
  state.created = true;
  run.datasets.set(tier.shape, state);
  return state;
}

async function executeTier(def: NativePlanCaseDefinition, host: NativePlanHost, run: StressRun, evidence: NativePlanEvidence, observed: Record<string, NativeObservation>): Promise<void> {
  const tier = def.tier;
  const ds = run.datasets.get(tier.shape) ?? undefined;
  if ((ds?.slots ?? 0) !== tier.fromSlots) throw new PlanHold('dataset-prefix-mismatch');
  if (run.phaseStartMs === null) run.phaseStartMs = host.now();
  const state = ds ?? await createDataset(run, tier);
  const plan = planTierInsert(tier);
  let remaining = plan.rows; let sinceCheck = 0; let maxRows = 0; let maxMs = 0; let batches = 0; let inserted = 0;
  const t0 = host.now();
  const insert = async (kind: 'slot' | 'version', list: readonly Batch[]): Promise<void> => {
    for (const b of list) {
      checkStop(run, remaining, run.lastGrowthBytes);
      const sql = kind === 'slot' ? STRESS_SQL.insertSlots(tier.shape) : STRESS_SQL.insertVersions(tier.shape);
      const params = kind === 'slot' ? [state.library, state.scope, b.lo, b.hi - 1] : [state.library, state.scope, b.lo, b.hi - 1, STRESS_DUMMY_REVISION_DIGEST];
      const ms = await batchTx(run, sql, params);
      const rows = b.hi - b.lo;
      batches += 1; maxRows = Math.max(maxRows, rows); maxMs = Math.max(maxMs, ms);
      run.rowsInserted += rows; remaining -= rows; inserted += rows; sinceCheck += rows;
      if (sinceCheck >= STRESS_LIMITS.growthCheckEveryRows) {
        sinceCheck = 0; run.lastGrowthBytes = (await readSizes(run)).growthBytes; checkStop(run, remaining, run.lastGrowthBytes);
      }
    }
  };
  evidence.insert = { batches: 0, maxBatchRows: 0, maxBatchMs: 0, rows: 0, elapsedMs: 0 };
  try {
    await insert('slot', plan.slotBatches);
    state.slots = tier.slots;
    await insert('version', plan.versionBatches);
  } finally {
    evidence.insert = { batches, maxBatchRows: maxRows, maxBatchMs: maxMs, rows: inserted, elapsedMs: host.now() - t0 };
  }
  Object.assign(observed, {
    insertBatchCount: batches, insertRowsEqualPlan: inserted, maxInsertBatchRowsWithin512: maxRows <= STRESS_LIMITS.batchRows,
    setupBatchesWithinDeadline: maxMs <= STRESS_LIMITS.deadlines.setup.policyMs,
  });
  for (const a of STRESS_SQL.analyze) await guarded('analyze', () => run.setup.query(a));

  const sizes = await readSizes(run);
  evidence.sizes = sizes; run.lastGrowthBytes = sizes.growthBytes;
  checkStop(run, 0, sizes.growthBytes);
  const positive = [sizes.slotTotal, sizes.slotIndex, sizes.versionTotal, sizes.versionIndex, sizes.dbBytes].every((v) => v > 0);
  Object.assign(observed, {
    sizesObserved: positive, walObserved: Number.isFinite(sizes.walBytes), growthWithinBudget: sizes.growthBytes < STRESS_LIMITS.resources.growthBytesMax,
    memoryLimitWithinBudget: host.target.manifest.resource.postgresMemoryBytes <= STRESS_LIMITS.resources.postgresMemoryBytesMax,
    freeDiskAtLeastMinimum: run.freeDiskBytes >= STRESS_LIMITS.resources.freeDiskBytesMin
      && host.target.manifest.resource.postgresDiskBytes >= STRESS_LIMITS.resources.freeDiskBytesMin,
    stressDatabaseSeparateFromJourney: host.target.manifest.manifestDigest !== host.journeyManifestDigest,
  });

  const counts = (await guarded('counts', () => run.setup.query(STRESS_SQL.counts, [state.library, STRESS_DUMMY_REVISION_DIGEST]))).rows[0];
  const violations = (await guarded('shape', () => run.setup.query(STRESS_SQL.versionShapeViolations(tier.shape), [state.library]))).rows[0];
  Object.assign(observed, {
    slotRows: intRow(counts?.slots), versionRows: intRow(counts?.versions), rootRows: intRow(counts?.roots),
    historyRowsWithinCap: intRow(counts?.versions) <= STRESS_LIMITS.maxHistoryRowsPerDataset,
    syntheticMarkerRows: intRow(counts?.marked), versionShapeViolations: intRow(violations?.n),
  });

  // Query phase on the regular-deadline session. Lookups below are setup reads (not measured).
  const slotIdOf = async (i: number): Promise<string> => {
    const r = (await guarded('lookup', () => run.regular.query(STRESS_SQL.slotIdByPath, [state.library, slotPath(i)]))).rows[0];
    if (typeof r?.id !== 'string') throw new PlanHold('unobservable:slot-id');
    return r.id;
  };
  const vr = (await guarded('lookup', () => run.regular.query(STRESS_SQL.versionIdByPath, [state.library, slotPath(0), 0]))).rows[0];
  if (typeof vr?.id !== 'string') throw new PlanHold('unobservable:version-id');
  const ctx: ParamCtx = {
    library: state.library, slotPath, versionId: vr.id,
    slotId: { first: await slotIdOf(0), last: await slotIdOf(tier.slots - 1) },
  };
  for (const q of queryExpectations(tier)) {
    const params = q.params(ctx);
    const t = host.now();
    const res = await guarded(`query:${q.id}`, () => run.regular.query(q.sql, params));
    const elapsed = host.now() - t;
    let rows = res.rows.length;
    if (q.membership !== undefined) {
      const m = q.membership;
      const sel = res.rows as unknown as readonly MembershipRowLike[];
      const o = observeMembership(sel, m.query);
      rows = o.page;
      observed.discoveryBroken = observed.discoveryBroken === true || o.broken;
      observed[`${q.id}SelectedRows`] = o.selected;
      observed[`${q.id}InvalidSelectedRows`] = o.invalidSelected;
      observed[`${q.id}KnownCanonVisible`] = o.knownCanonVisible;
      observed[`${q.id}PrivateVisible`] = o.privateVisible;
      observed[`${q.id}SelectedRowsExact`] = o.selected === m.hi - m.lo && sel.every((r, i) =>
        r.path === slotPath(m.lo + i) && r.version_id !== null && Number(r.generation) === 1 + selectedOrdinalOf(m.shape, m.lo + i, m.ordinal));
    }
    observed[`${q.id}Rows`] = rows;
    if (q.expectedOrdinal !== undefined) observed[`${q.id}Ordinal`] = Number(res.rows[0]?.ordinal);
    const ex = await guarded(`explain:${q.id}`, () => run.regular.query(`EXPLAIN (ANALYZE, BUFFERS, FORMAT JSON) ${q.sql}`, params));
    let summary: PlanSummary;
    try { summary = summarizePlan(ex.rows[0]?.['QUERY PLAN']); } catch { throw new PlanHold(`plan-unobservable:${q.id}`); }
    evidence.plans[q.id] = { ...summary, elapsedMs: elapsed };
    observed[`${q.id}PlanObserved`] = true;
    if (q.indexAnyOf !== undefined) observed[`${q.id}UsesExpectedIndex`] = q.indexAnyOf.some((n) => summary.indexNames.includes(n));
    if (q.noSeqScanOn !== undefined) observed[`${q.id}NoSeqScanOnVersion`] = q.noSeqScanOn.every((r) => !summary.seqScanRelations.includes(r));
    if (elapsed > STRESS_LIMITS.deadlines.regular.statementMs || summary.executionMs > STRESS_LIMITS.deadlines.regular.statementMs) {
      throw new PlanHold(`regular-statement-deadline:${q.id}`);
    }
  }
  observed.queriesWithinRegularDeadline = true;
  checkStop(run, 0, sizes.growthBytes);
  if (tier.id === PLAN_TIERS[PLAN_TIERS.length - 1]?.id) await executeStoryWitness(host, run, observed);
  observed.stressPhaseWithinDeadline = true;
}

/** Metadata-only legal Story witness inside the SAME cumulative rows/time/growth envelope (runs after the final reference tier). Contradiction with production caps => HOLD. */
async function executeStoryWitness(host: NativePlanHost, run: StressRun, observed: Record<string, NativeObservation>): Promise<void> {
  const w = STORY_WITNESS;
  try { storyWitnessBornOrdinals(); } catch (e) { throw new PlanHold(String((e as Error).message)); }
  const label = 'lib-e1-12-stress:story-witness';
  const library = detUuid(`${label}:library`); const scope = detUuid(`${label}:scope`);
  await batchTx(run, STRESS_SQL.insertStoryScope, [scope, detUuid(`${label}:reservation`), 'stress-synthetic-no-origin',
    createHash('sha256').update(`${label}:namespace`).digest('hex'), detUuid(`${label}:deployment`), 'stress-synthetic-story']);
  await batchTx(run, STRESS_SQL.insertStoryCollection, [library, scope, detUuid(`${label}:campaign`)]);
  await batchTx(run, STRESS_SQL.insertRoots, [library, w.rootsInclGenesis]);
  let remaining = w.rowsInserted; let sinceCheck = 0; let maxRows = 0; let batches = 0; let inserted = 0;
  for (const kind of ['slot', 'version'] as const) {
    for (const b of planBatches(w.slots)) {
      checkStop(run, remaining, run.lastGrowthBytes);
      await batchTx(run, kind === 'slot' ? STRESS_SQL.insertStorySlots : STRESS_SQL.insertStoryVersions,
        kind === 'slot' ? [library, scope, b.lo, b.hi - 1] : [library, scope, b.lo, b.hi - 1, STRESS_DUMMY_REVISION_DIGEST]);
      const rows = b.hi - b.lo;
      batches += 1; maxRows = Math.max(maxRows, rows); run.rowsInserted += rows; remaining -= rows; inserted += rows; sinceCheck += rows;
      if (sinceCheck >= STRESS_LIMITS.growthCheckEveryRows) { sinceCheck = 0; run.lastGrowthBytes = (await readSizes(run)).growthBytes; checkStop(run, remaining, run.lastGrowthBytes); }
    }
  }
  for (const a of STRESS_SQL.analyze) await guarded('analyze', () => run.setup.query(a));
  const sizes = await readSizes(run);
  run.lastGrowthBytes = sizes.growthBytes; checkStop(run, 0, sizes.growthBytes);
  const c = (await guarded('story-counts', () => run.setup.query(STRESS_SQL.storyCounts, [library, STRESS_DUMMY_REVISION_DIGEST]))).rows[0];
  Object.assign(observed, {
    storyRootRows: intRow(c?.roots), storySlotRows: intRow(c?.slots), storyVersionRows: intRow(c?.versions), storyMarkerRows: intRow(c?.marked),
    storyPassageRows: intRow(c?.passages), storyDescriptiveRows: intRow(c?.descriptive), storyGenesisSlots: intRow(c?.genesis),
    storyBornMismatch: intRow(c?.bornMismatch), storyNotOneVersionSlots: intRow(c?.notOneVersion), storyKindBound: intRow(c?.storyKind),
    storyInsertRowsEqualPlan: inserted, storyBatchCount: batches, storyMaxBatchRowsWithin512: maxRows <= STRESS_LIMITS.batchRows,
    cumulativeRowsInserted: run.rowsInserted, cumulativeGrowthWithinBudget: sizes.growthBytes < STRESS_LIMITS.resources.growthBytesMax,
  });
  void host;
}

function planExecutor(def: () => NativePlanCaseDefinition) {
  return async (host: NativePlanHost, run: StressRun): Promise<NativePlanOutcome> => {
    const d = def();
    const observed: Record<string, NativeObservation> = {};
    const evidence: NativePlanEvidence = { tierId: d.tier.id, plans: {} };
    try {
      assertAuthorized(host.target);
      await executeTier(d, host, run, evidence, observed);
      return { observed, evidence };
    } catch (e) {
      if (e instanceof PlanHold) return { observed, evidence, hold: e.reason };
      throw e;
    }
  };
}

const budgetFor = (key: string): NativeCaseBudget => ({ budgetKey: key, caseDeadlineMs: STRESS_LIMITS.deadlines.stressPhaseMs, barrierDeadlineMs: 0 });
const buildCase = (tier: PlanTier): NativePlanCaseDefinition => {
  const def: NativePlanCaseDefinition = {
    id: tier.id, proof: 'LIB-A7',
    title: `${tier.shape === 'legal-reference' ? 'Legal reference shape' : 'Defensive metadata-only shape'}: ${tier.slots} slots / ${tier.versionRows} version rows, SQL-only plan, size, WAL and deadlines`,
    tier, discriminators: discriminatorsFor(tier), budget: budgetFor(`a7-plan-${tier.shape === 'legal-reference' ? 'legal' : 'defensive'}-${tier.slots}`),
    execute: planExecutor(() => def),
  };
  return def;
};

/** Registry in execution order: cheapest legal shape first, then the defensive prefix tiers ascending. */
export const NATIVE_PLAN_CASES: readonly NativePlanCaseDefinition[] = PLAN_TIERS.map(buildCase);

// ------------------------------------------------------------------ evaluation and run

const errorCode = (e: unknown): string => (e instanceof PlanRefusal ? e.code : pgCode(e) !== undefined ? `db:${pgCode(e)}` : e instanceof Error ? e.name : 'unknown');

/** HOLD (stop, not-run, missing observation) is never PASS; mismatch or executor error is FAIL. */
export function evaluateNativePlanCase(def: NativePlanCaseDefinition, outcome: NativePlanOutcome | undefined, failure?: unknown): NativePlanReceipt {
  const base = { caseId: def.id, proof: def.proof } as const;
  if (failure !== undefined) return { ...base, status: 'FAIL', reason: `executor-error:${errorCode(failure)}`, observed: outcome?.observed ?? {} };
  if (outcome === undefined) return { ...base, status: 'HOLD', reason: 'no-observations', observed: {} };
  const { observed, evidence } = outcome;
  if (outcome.hold !== undefined) return { ...base, status: 'HOLD', reason: `hold:${outcome.hold}`, observed, evidence };
  for (const d of def.discriminators) {
    if (!Object.prototype.hasOwnProperty.call(observed, d.id)) return { ...base, status: 'HOLD', reason: `missing-discriminator:${d.id}`, observed, evidence };
  }
  for (const d of def.discriminators) {
    if (observed[d.id] !== d.expected) return { ...base, status: 'FAIL', reason: `mismatch:${d.id}`, observed, evidence };
  }
  return { ...base, status: 'PASS', reason: 'all-discriminators-observed', observed, evidence };
}

export type NativePlanRunReceipt = Readonly<{ status: NativeCaseStatus; reason: string; receipts: readonly NativePlanReceipt[] }>;
/** Whole-run status: PASS only if every registered tier ran and PASSED in order; any FAIL => FAIL; otherwise HOLD. */
export function summarizeNativePlanRun(defs: readonly NativePlanCaseDefinition[], receipts: readonly NativePlanReceipt[]): NativePlanRunReceipt {
  const byId = new Map(receipts.map((r) => [r.caseId, r]));
  const missing = defs.filter((d) => !byId.has(d.id));
  if (receipts.some((r) => r.status === 'FAIL')) return { status: 'FAIL', reason: 'tier-failed', receipts };
  if (missing.length > 0) return { status: 'HOLD', reason: `not-run:${missing.map((d) => d.id).join(',')}`, receipts };
  if (receipts.some((r) => r.status !== 'PASS')) return { status: 'HOLD', reason: 'tier-held', receipts };
  return { status: 'PASS', reason: 'all-tiers-passed', receipts };
}

const heldReceipt = (def: NativePlanCaseDefinition, reason: string): NativePlanReceipt => ({ caseId: def.id, proof: def.proof, status: 'HOLD', reason, observed: {} });

/** Runs tiers in order on the injected host; stops at the first non-PASS and reports every later tier HOLD `not-run`. */
export async function runNativePlanStress(host: NativePlanHost, defs: readonly NativePlanCaseDefinition[] = NATIVE_PLAN_CASES): Promise<NativePlanRunReceipt> {
  assertAuthorized(host.target);
  const receipts: NativePlanReceipt[] = [];
  let run: StressRun;
  try { run = await createStressRun(host); } catch (e) {
    const first = defs[0];
    if (first === undefined) return summarizeNativePlanRun(defs, []);
    receipts.push(e instanceof PlanHold ? heldReceipt(first, `hold:${e.reason}`) : evaluateNativePlanCase(first, undefined, e));
    for (const d of defs.slice(1)) receipts.push(heldReceipt(d, `not-run:preflight-${first.id}`));
    return summarizeNativePlanRun(defs, receipts);
  }
  try {
    let stoppedBy: string | undefined;
    for (const def of defs) {
      if (stoppedBy !== undefined) { receipts.push(heldReceipt(def, `not-run:after-${stoppedBy}`)); continue; }
      let receipt: NativePlanReceipt;
      try { receipt = evaluateNativePlanCase(def, await def.execute(host, run)); } catch (e) { receipt = evaluateNativePlanCase(def, undefined, e); }
      receipts.push(receipt);
      if (receipt.status !== 'PASS') stoppedBy = `${def.id}-${receipt.status}`;
    }
  } finally { await closeStressRun(run); }
  return summarizeNativePlanRun(defs, receipts);
}
