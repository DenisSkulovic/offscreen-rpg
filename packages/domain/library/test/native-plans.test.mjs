/**
 * Offline guards for the native LIB-A7 SQL-only plan-stress registry (LIB-E1-12 T03 part 2). Nothing here
 * connects to PostgreSQL, Docker, Kubernetes or a network. The scripted in-memory session below only proves
 * executor CONTROL FLOW (batching, STOP/HOLD/FAIL, not-run); it is never a native observation or plan evidence.
 */
import assert from 'node:assert/strict';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import * as P from '../test-dist/fixtures/native-plans.js';
import * as T from '../test-dist/fixtures/native-target.js';
import * as schema from '../dist/persistence/index.js';

const GIB = 1024 ** 3;
const NONCE = '0123456789abcdef';
const SCOPE_A = '11111111-1111-4111-8111-111111111111';
const U = (n) => `${String(n).repeat(8)}-${String(n).repeat(4)}-4${String(n).repeat(3)}-8${String(n).repeat(3)}-${String(n).repeat(12)}`;

function authorizedTarget(over = {}) {
  const dir = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'lib-plans-')));
  const credsPath = path.join(dir, 'creds.json');
  writeFileSync(credsPath, JSON.stringify({ postgresPassword: 'pw', storage: [{ scopeId: SCOPE_A, accessKeyId: 'ak', secretAccessKey: 'sk' }] }), { mode: 0o600 });
  chmodSync(credsPath, 0o600);
  const body = {
    format: T.NATIVE_MANIFEST_FORMAT, sourceSha: 'a'.repeat(40), nonce: NONCE, authorizationId: 'auth-1', repoRoot: dir,
    postgres: {
      containerId: 'c'.repeat(64), imageId: `sha256:${'d'.repeat(64)}`, host: '127.0.0.1', port: 55432,
      dbName: `offscreen_lib_${NONCE}`, role: `offscreen_lib_${NONCE}`, systemIdentifier: '7000000000000000001', databaseOid: '16384',
      dataDir: '/var/lib/postgresql/data/pgdata', mountSource: '/mnt/pg', mountDestination: '/var/lib/postgresql/data',
    },
    storage: {
      context: 'kind-test', clusterUid: U(3), namespace: `offscreen-lib-${NONCE}`, namespaceUid: U(4), deploymentName: 'seaweed', deploymentUid: U(5),
      containerName: 'seaweed', imageId: `registry.local/seaweed@sha256:${'e'.repeat(64)}`, serviceName: 'seaweed', serviceUid: U(6), podUid: U(7),
      replicaSetUid: U(8), servicePort: 8333, localPort: 19000,
      retainedVolumes: [{ pvcName: 'data', pvcUid: U(9), pvName: 'pv-data', pvUid: U(1) }], deploymentId: U(2),
      scopes: [{ scopeId: SCOPE_A, bucket: `lib-${NONCE}-00`, region: 'us-east-1', endpoint: 'http://127.0.0.1:19000', namespaceDigest: 'c'.repeat(64) }],
    },
    credentialsFile: credsPath,
    resource: { postgresMemoryBytes: 2 * GIB, postgresDiskBytes: 8 * GIB, storageMemoryBytes: 768 * 1024 ** 2, storageDiskBytes: 2 * GIB },
    permissions: { preflight: true, migrate: true, run: true, restart: true },
    ...over,
  };
  const manifest = { ...body, manifestDigest: T.computeManifestDigest(body) };
  const manifestPath = path.join(dir, 'manifest.json');
  writeFileSync(manifestPath, JSON.stringify(manifest));
  return T.authorizeTarget(T.readManifestFile(manifestPath), 'run');
}

const okObserved = (def) => Object.fromEntries(def.discriminators.map((d) => [d.id, d.expected]));
const outcomeOf = (def, observed = okObserved(def), hold) => ({ observed, evidence: { tierId: def.id, plans: {} }, ...(hold === undefined ? {} : { hold }) });
const byId = (id) => P.NATIVE_PLAN_CASES.find((c) => c.id === id);

describe('native-plans registry (offline, no connection)', () => {
  it('limits are pinned contract constants (TASKS T03 / CONSTRUCTION 5.2), equal to native-target deadlines/caps', () => {
    assert.deepEqual(P.STRESS_LIMITS, {
      slotTiers: [256, 2000, 4096, 16384], versionsPerSlot: 64, maxHistoryRowsPerDataset: 1_048_576,
      legal: { maxSlots: 2048, releases: 64, changedSlotsPerRelease: 32 }, rootsPerDataset: 64, batchRows: 512, growthCheckEveryRows: 4096, pageLimit: 64,
      resources: { postgresMemoryBytesMax: 2 * GIB, freeDiskBytesMin: 8 * GIB, growthBytesMax: 6 * GIB },
      deadlines: { setup: { policyMs: 15_000, statementMs: 10_000, lockMs: 1000 }, regular: { policyMs: 5000, statementMs: 2000, lockMs: 1000 }, stressPhaseMs: 900_000 },
    });
    assert.deepEqual(P.STRESS_LIMITS.deadlines.setup, T.NATIVE_DEADLINES.stressSetup);
    assert.deepEqual(P.STRESS_LIMITS.deadlines.regular, T.NATIVE_DEADLINES.sqlPolicy);
    assert.equal(P.STRESS_LIMITS.deadlines.stressPhaseMs, T.NATIVE_DEADLINES.stressPhaseMs);
    assert.equal(P.STRESS_LIMITS.resources.postgresMemoryBytesMax, T.RESOURCE_CAPS.postgresMemoryBytesMax);
    assert.equal(P.STRESS_LIMITS.resources.freeDiskBytesMin, T.RESOURCE_CAPS.postgresDiskBytesMin);
    assert.equal(16384 * 64, P.STRESS_LIMITS.maxHistoryRowsPerDataset);
    assert.equal(64 * 32, P.STRESS_LIMITS.legal.maxSlots);
  });
  it('tiers: legal 2048 first, defensive 256/2000/4096/16384 ascending prefix chain, every dataset <= 1,048,576 rows', () => {
    assert.deepEqual(P.NATIVE_PLAN_CASES.map((c) => c.tier.slots), [2048, 256, 2000, 4096, 16384]);
    assert.deepEqual(P.NATIVE_PLAN_CASES.map((c) => c.tier.fromSlots), [0, 0, 256, 2000, 4096]);
    assert.deepEqual(P.NATIVE_PLAN_CASES.map((c) => c.tier.shape),
      ['legal-reference', ...Array(4).fill('defensive-metadata-only')]);
    assert.equal(byId('a7-plan-legal-2048').tier.versionRows, 2048);
    assert.equal(byId('a7-plan-defensive-16384').tier.versionRows, 1_048_576);
    for (const c of P.NATIVE_PLAN_CASES) assert.ok(c.tier.versionRows <= 1_048_576);
    assert.throws(() => P.datasetVersionRows('defensive-metadata-only', 16385), /over-tier-family/);
    assert.throws(() => P.datasetVersionRows('legal-reference', 2049), /over-tier-family/);
    assert.equal(P.datasetVersionRows('defensive-metadata-only', 16384), 1_048_576);
  });
  it('unique ids/budget keys; >=3 discriminators incl row counts, plan observations and size/WAL; deadlines pinned', () => {
    const ids = P.NATIVE_PLAN_CASES.map((c) => c.id);
    assert.equal(new Set(ids).size, ids.length);
    assert.equal(new Set(P.NATIVE_PLAN_CASES.map((c) => c.budget.budgetKey)).size, ids.length);
    for (const c of P.NATIVE_PLAN_CASES) {
      assert.equal(c.proof, 'LIB-A7');
      assert.ok(c.discriminators.length >= 3, c.id);
      const dIds = c.discriminators.map((d) => d.id);
      assert.equal(new Set(dIds).size, dIds.length, `${c.id} duplicate discriminator`);
      assert.ok(dIds.includes('slotRows') && dIds.includes('versionRows'), c.id);
      assert.ok(dIds.some((d) => /PlanObserved$/.test(d)) && dIds.some((d) => /UsesExpectedIndex$/.test(d)), c.id);
      assert.ok(dIds.includes('sizesObserved') && dIds.includes('walObserved') && dIds.includes('growthWithinBudget'), c.id);
      assert.equal(c.budget.caseDeadlineMs, 15 * 60 * 1000);
      assert.equal(c.budget.barrierDeadlineMs, 0);
      assert.equal(c.discriminators.find((d) => d.id === 'versionRows').expected, c.tier.versionRows);
      assert.equal(c.discriminators.find((d) => d.id === 'slotRows').expected, c.tier.slots);
    }
    const t = byId('a7-plan-defensive-256');
    assert.equal(t.discriminators.find((d) => d.id === 'discoveryFirstPageDeepRows').expected, 65);
    assert.equal(t.discriminators.find((d) => d.id === 'discoveryLastPageRows').expected, 64);
    assert.equal(t.discriminators.find((d) => d.id === 'discoverySparseHitsRows').expected, 1);
    assert.equal(t.discriminators.find((d) => d.id === 'asOfDeepOrdinal').expected, 31);
    assert.equal(byId('a7-plan-defensive-16384').discriminators.find((d) => d.id === 'discoverySparseHitsRows').expected, 16);
    assert.ok(!t.discriminators.some((d) => d.id === 'exactPathHitUsesExpectedIndex'), 'slot path index assertion only for slot tables >= 2000');
    assert.ok(byId('a7-plan-defensive-2000').discriminators.some((d) => d.id === 'exactPathHitUsesExpectedIndex'));
    assert.equal(byId('a7-plan-legal-2048').discriminators.find((d) => d.id === 'asOfBeforeBornRows').expected, 0);
    assert.equal(byId('a7-plan-legal-2048').discriminators.find((d) => d.id === 'discoveryFirstPageMidRows').expected, 65);
  });
  it('every hot discovery and as-of access path asserts index use and no version Seq Scan', () => {
    for (const c of P.NATIVE_PLAN_CASES) {
      const ids = c.discriminators.map((d) => d.id);
      assert.ok(ids.includes('discoveryFirstPageDeepNoSeqScanOnVersion'));
      assert.ok(ids.includes('exactVersionIdUsesExpectedIndex'));
      assert.ok(ids.some((i) => /^asOf.*UsesExpectedIndex$/.test(i)));
    }
  });
});

describe('batch planner', () => {
  it('yields exactly ceil(n/512) contiguous batches summing to n, never over 512, no overflow past a tier', () => {
    for (const n of [0, 1, 511, 512, 513, 1024, 1744, 2048, 16384, 111_616, 262_144, 1_048_576]) {
      const b = P.planBatches(n);
      assert.equal(b.length, Math.ceil(n / 512), String(n));
      assert.equal(b.reduce((a, x) => a + (x.hi - x.lo), 0), n);
      for (let i = 0; i < b.length; i += 1) {
        assert.equal(b[i].index, i);
        assert.ok(b[i].hi - b[i].lo >= 1 && b[i].hi - b[i].lo <= 512);
        if (i > 0) assert.equal(b[i].lo, b[i - 1].hi);
      }
      if (n > 0) { assert.equal(b[0].lo, 0); assert.equal(b[b.length - 1].hi, n); }
    }
    assert.throws(() => P.planBatches(10, 0, 513), /over-512/);
    assert.throws(() => P.planBatches(-1), /invalid-range/);
    assert.throws(() => P.planBatches(1.5), /invalid-range/);
  });
  it('tier insert plans cover exactly the increment (slot + version rows) and never exceed the tier or the 1,048,576 cap', () => {
    let versionRows = 0; let slots = 0;
    for (const c of P.NATIVE_PLAN_CASES.filter((x) => x.tier.shape === 'defensive-metadata-only')) {
      const p = P.planTierInsert(c.tier);
      const slotN = p.slotBatches.reduce((a, b) => a + (b.hi - b.lo), 0);
      const verN = p.versionBatches.reduce((a, b) => a + (b.hi - b.lo), 0);
      assert.equal(p.slotBatches[0].lo, c.tier.fromSlots);
      assert.equal(p.slotBatches.at(-1).hi, c.tier.slots);
      assert.equal(p.versionBatches[0].lo, c.tier.fromSlots * 64);
      assert.equal(p.versionBatches.at(-1).hi, c.tier.slots * 64);
      assert.equal(p.rows, slotN + verN);
      slots += slotN; versionRows += verN;
      assert.equal(c.discriminators.find((d) => d.id === 'insertBatchCount').expected, p.slotBatches.length + p.versionBatches.length);
    }
    assert.equal(slots, 16384);
    assert.equal(versionRows, 1_048_576);
    const legal = P.planTierInsert(byId('a7-plan-legal-2048').tier);
    assert.equal(legal.slotBatches.length, 4); assert.equal(legal.versionBatches.length, 4);
    assert.throws(() => P.planTierInsert({ ...byId('a7-plan-defensive-16384').tier, slots: 16385 }), /over-tier-family/);
    assert.throws(() => P.planTierInsert({ ...byId('a7-plan-defensive-256').tier, fromSlots: 256 }), /increment-invalid/);
  });
});

describe('STOP rule (pure)', () => {
  const base = { nowMs: 1000, phaseStartMs: 0, rowsDone: 4096, rowsRemaining: 4096, growthBytes: 1 * GIB };
  it('continues only when deadline, growth and projections are all observed within budget', () => {
    assert.deepEqual(P.evaluateStop(base), { stop: false });
  });
  it('stops (HOLD) for unknown growth, exceeded or projected-exceeded growth and phase deadline, never widening', () => {
    assert.equal(P.evaluateStop({ ...base, growthBytes: null }).reason, 'growth-unobservable');
    assert.equal(P.evaluateStop({ ...base, growthBytes: 6 * GIB }).reason, 'growth-cap');
    assert.equal(P.evaluateStop({ ...base, growthBytes: 4 * GIB, rowsRemaining: 4096 * 2 }).reason, 'projected-growth-cap');
    assert.equal(P.evaluateStop({ ...base, nowMs: 900_000 }).reason, 'stress-phase-deadline');
    assert.equal(P.evaluateStop({ ...base, nowMs: 400_000, rowsRemaining: 4096 * 3 }).reason, 'projected-stress-phase-deadline');
    assert.equal(P.evaluateStop({ ...base, nowMs: -1 }).reason, 'clock-unobservable');
  });
});

describe('plan evidence summary (synthetic EXPLAIN JSON shape, not an observation)', () => {
  const plan = [{
    Plan: {
      'Node Type': 'Aggregate', 'Actual Rows': 1, 'Shared Hit Blocks': 12, 'Shared Read Blocks': 3,
      Plans: [
        { 'Node Type': 'Nested Loop', Plans: [
          { 'Node Type': 'Seq Scan', 'Relation Name': 'library_member_slot', 'Actual Rows': 10, 'Rows Removed by Filter': 5, 'Actual Loops': 1 },
          { 'Node Type': 'Index Scan', 'Relation Name': 'library_member_version', 'Index Name': 'library_member_version_pkey', 'Actual Rows': 1, 'Actual Loops': 10 },
        ] },
      ],
    },
    'Planning Time': 0.2, 'Execution Time': 4.5,
  }];
  it('extracts index names, seq-scan relations, scanned rows, buffers and times; rejects unparseable', () => {
    const s = P.summarizePlan(plan);
    assert.deepEqual(s.indexNames, ['library_member_version_pkey']);
    assert.deepEqual(s.seqScanRelations, ['library_member_slot']);
    assert.equal(s.scannedRows, 15 + 10);
    assert.equal(s.sharedHitBlocks, 12); assert.equal(s.sharedReadBlocks, 3); assert.equal(s.executionMs, 4.5);
    assert.deepEqual(P.summarizePlan(JSON.stringify(plan)), s);
    assert.throws(() => P.summarizePlan({}), /plan-unparseable/);
    assert.throws(() => P.summarizePlan('[]'), /plan-unparseable/);
  });
});

describe('case evaluation: HOLD / FAIL / PASS', () => {
  const def = byId('a7-plan-defensive-2000');
  it('PASS only when every discriminator is observed and equal', () => {
    assert.equal(P.evaluateNativePlanCase(def, outcomeOf(def)).status, 'PASS');
  });
  it('missing observation => HOLD; undefined outcome => HOLD; never PASS', () => {
    const all = okObserved(def);
    for (const id of ['slotRows', 'versionRows', 'sizesObserved', 'walObserved', 'discoveryFirstPageDeepUsesExpectedIndex', 'discoveryFirstPageDeepPlanObserved']) {
      const { [id]: dropped, ...rest } = all; void dropped;
      const r = P.evaluateNativePlanCase(def, outcomeOf(def, rest));
      assert.equal(r.status, 'HOLD', id);
      assert.equal(r.reason, `missing-discriminator:${id}`);
    }
    assert.equal(P.evaluateNativePlanCase(def, undefined).status, 'HOLD');
  });
  it('row-count, plan and size mismatches are FAIL', () => {
    const all = okObserved(def);
    assert.deepEqual([
      P.evaluateNativePlanCase(def, outcomeOf(def, { ...all, versionRows: all.versionRows - 1 })).reason,
      P.evaluateNativePlanCase(def, outcomeOf(def, { ...all, slotRows: all.slotRows + 1 })).reason,
      P.evaluateNativePlanCase(def, outcomeOf(def, { ...all, discoveryFirstPageDeepNoSeqScanOnVersion: false })).reason,
      P.evaluateNativePlanCase(def, outcomeOf(def, { ...all, exactPathHitUsesExpectedIndex: false })).reason,
      P.evaluateNativePlanCase(def, outcomeOf(def, { ...all, sizesObserved: false })).reason,
      P.evaluateNativePlanCase(def, outcomeOf(def, { ...all, growthWithinBudget: false })).reason,
    ], ['mismatch:versionRows', 'mismatch:slotRows', 'mismatch:discoveryFirstPageDeepNoSeqScanOnVersion', 'mismatch:exactPathHitUsesExpectedIndex', 'mismatch:sizesObserved', 'mismatch:growthWithinBudget']);
    assert.equal(P.evaluateNativePlanCase(def, outcomeOf(def, { ...all, slotRows: 1 })).status, 'FAIL');
    assert.equal(P.evaluateNativePlanCase(def, undefined, new Error('x')).status, 'FAIL');
  });
  it('an explicit STOP hold is HOLD even with otherwise complete observations (not PASS)', () => {
    const r = P.evaluateNativePlanCase(def, outcomeOf(def, okObserved(def), 'projected-growth-cap'));
    assert.equal(r.status, 'HOLD');
    assert.equal(r.reason, 'hold:projected-growth-cap');
  });
  it('a skipped / not-run / held tier keeps the whole run HOLD, never PASS; any FAIL => FAIL', () => {
    const pass = P.NATIVE_PLAN_CASES.map((d) => P.evaluateNativePlanCase(d, outcomeOf(d)));
    assert.equal(P.summarizeNativePlanRun(P.NATIVE_PLAN_CASES, pass).status, 'PASS');
    for (let i = 0; i < pass.length; i += 1) {
      assert.equal(P.summarizeNativePlanRun(P.NATIVE_PLAN_CASES, pass.filter((_, j) => j !== i)).status, 'HOLD', `skipped ${i}`);
      const held = pass.map((r, j) => (j === i ? { ...r, status: 'HOLD', reason: 'hold:x' } : r));
      assert.equal(P.summarizeNativePlanRun(P.NATIVE_PLAN_CASES, held).status, 'HOLD', `held ${i}`);
      const failed = pass.map((r, j) => (j === i ? { ...r, status: 'FAIL', reason: 'mismatch:x' } : r));
      assert.equal(P.summarizeNativePlanRun(P.NATIVE_PLAN_CASES, failed).status, 'FAIL');
    }
    assert.equal(P.summarizeNativePlanRun(P.NATIVE_PLAN_CASES, []).status, 'HOLD');
  });
});

describe('SQL references only real schema tables/columns (src/persistence/schema.ts)', () => {
  const tables = new Map(Object.values(schema)
    .filter((t) => { try { return getTableConfig(t).name.startsWith('library_'); } catch { return false; } })
    .map((t) => { const c = getTableConfig(t); return [c.name, new Set(c.columns.map((x) => x.name))]; }));
  const statements = () => {
    const S = P.STRESS_SQL;
    return [
      S.insertScope, S.insertCollection, S.insertRoots, S.insertSlots('legal-reference'), S.insertSlots('defensive-metadata-only'),
      S.insertVersions('legal-reference'), S.insertVersions('defensive-metadata-only'), ...S.analyze, S.emptiness, S.counts, S.sizes,
      S.versionShapeViolations('legal-reference'), S.versionShapeViolations('defensive-metadata-only'), S.slotIdByPath, S.versionIdByPath,
      S.exactPath, S.pathRange, S.exactVersionId, S.asOf, S.discovery({ range: false, after: false }), S.discovery({ range: true, after: true }),
    ];
  };
  it('every referenced library_ table exists; INSERT column lists and alias-qualified columns are schema columns', () => {
    for (const sql of statements()) {
      for (const m of sql.matchAll(/\b(library_[a-z_]+)\b/g)) {
        if (/^library_(member_slot|member_version|root|scope|collection)$/.test(m[1]) || tables.has(m[1])) assert.ok(tables.has(m[1]), `${m[1]} not in schema`);
      }
      const ins = /INSERT INTO (library_[a-z_]+) \(([^)]*)\)/.exec(sql);
      if (ins !== null) for (const c of ins[2].split(',').map((x) => x.trim())) assert.ok(tables.get(ins[1]).has(c), `${ins[1]}.${c}`);
      const alias = { s: 'library_member_slot', v: 'library_member_version' };
      for (const m of sql.matchAll(/(?<![a-z_])([sv])\.([a-z_]+)/g)) assert.ok(tables.get(alias[m[1]]).has(m[2]), `${alias[m[1]]}.${m[2]}`);
      for (const m of sql.matchAll(/\blv\.([a-z_]+)/g)) assert.ok(tables.get('library_member_version').has(m[1]) || m[1] === 'id', `lv.${m[1]}`);
    }
    for (const t of ['library_scope', 'library_collection', 'library_root', 'library_member_slot', 'library_member_version']) assert.ok(tables.has(t), t);
  });
  it('indexes named in the plan assertions exist as declared constraints/PKs', () => {
    const names = (t) => { const c = getTableConfig(tables.size ? Object.values(schema).find((x) => { try { return getTableConfig(x).name === t; } catch { return false; } }) : null);
      return new Set([...c.uniqueConstraints.map((u) => u.name), ...c.primaryKeys.map((p) => p.getName())]); };
    const version = names('library_member_version'); const slot = names('library_member_slot');
    for (const n of ['library_member_version_pkey', 'library_member_version_id', 'library_member_version_library_id_slot_id_id']) assert.ok(version.has(n), n);
    assert.ok(slot.has('library_member_slot_library_id_path'));
    for (const c of P.NATIVE_PLAN_CASES) for (const q of P.queryExpectations(c.tier)) for (const n of q.indexAnyOf ?? []) assert.ok(version.has(n) || slot.has(n), n);
  });
  it('no dynamic value is interpolated: statements carry only `$n` placeholders and fixed literals', () => {
    for (const sql of statements()) assert.ok(!/\$\{/.test(sql));
    assert.ok(/overlay\(overlay\(md5\(\$1::text/.test(P.STRESS_SQL.insertSlots('legal-reference')));
  });
});

// ---- scripted in-memory session (control flow only) ----

const JOURNEY_ID = { systemIdentifier: '7000000000000000999', databaseOid: '16999', dbName: 'offscreen_journey_aaaa', containerId: 'a'.repeat(64), mountSource: '/mnt/journey', nonce: 'fedcba9876543210' };
function scripted(opts = {}) {
  const st = { story: { roots: 0, slots: 0, versions: 0, batches: 0, max: 0 },
    t: 0, queries: 0, opened: 0, closed: 0, slots: 0, versions: 0, roots: 0, maxBatch: 0, batches: 0, dml: [],
    perRowBytes: opts.perRowBytes ?? 100, jumpAtRows: opts.jumpAtRows, jumped: false,
  };
  const libs = new Map();
  const planFor = (spec, shape) => {
    const nodes = [];
    if (spec.indexAnyOf !== undefined) nodes.push({ 'Node Type': 'Index Scan', 'Relation Name': 'x', 'Index Name': opts.wrongIndex ? 'some_other_index' : spec.indexAnyOf[0], 'Actual Rows': 1, 'Actual Loops': 1 });
    if (opts.versionSeqScan && spec.noSeqScanOn !== undefined) nodes.push({ 'Node Type': 'Seq Scan', 'Relation Name': 'library_member_version', 'Actual Rows': 1, 'Actual Loops': 1 });
    void shape;
    return [{ Plan: { 'Node Type': 'Limit', 'Actual Rows': spec.expectedRows, Plans: nodes }, 'Planning Time': 0.1, 'Execution Time': opts.slowMs ?? 5 }];
  };
  const rows = () => st.slots + st.versions + st.roots;
  const session = {
    close: async () => { st.closed += 1; },
    query: async (text, values = []) => {
      st.queries += 1; st.t += opts.tick ?? 1;
      const sql = text.trim();
      if (st.jumpAtRows !== undefined && !st.jumped && rows() >= st.jumpAtRows && sql.includes('pg_total_relation_size')) { st.t += 16 * 60 * 1000; st.jumped = true; }
      if (opts.timeoutOn !== undefined && opts.timeoutOn(sql, st)) { throw Object.assign(new Error('canceling statement due to statement timeout'), { code: '57014' }); }
      if (/^(SET|BEGIN|COMMIT|ROLLBACK|ANALYZE)/.test(sql)) return { rows: [] };
      if (sql.startsWith('SELECT current_database() AS db')) return { rows: [{ db: opts.db ?? `offscreen_lib_${NONCE}`, sysid: opts.sysid ?? '7000000000000000001', dboid: opts.dboid ?? '16384' }] };
      if (sql.includes('AS scopes')) return { rows: [{ scopes: 0, collections: 0, roots: 0, slots: 0, versions: 0 }] };
      if (sql.startsWith('SELECT pg_database_size(current_database())::text AS db_bytes, pg_current_wal_lsn()')) return { rows: [{ db_bytes: '1000000', lsn: '0/1000' }] };
      if (sql.includes('pg_total_relation_size')) {
        if (opts.noSizes) return { rows: [{ slot_total: null }] };
        const grow = rows() * st.perRowBytes;
        return { rows: [{ slot_total: String(1 + st.slots * 100), slot_index: String(1 + st.slots * 50), version_total: String(1 + st.versions * 100), version_index: String(1 + st.versions * 60), db_bytes: String(1_000_000 + Math.floor(grow / 2)), wal_bytes: String(Math.ceil(grow / 2)) }] };
      }
      if (sql.startsWith('INSERT INTO library_scope') || sql.startsWith('INSERT INTO library_collection')) return { rows: [] };
      if (sql.startsWith('INSERT INTO library_member_slot') && sql.includes("'story/'")) { const n0 = Number(values[3]) - Number(values[2]) + 1; st.story.slots += n0; st.story.batches += 1; st.story.max = Math.max(st.story.max, n0); return { rows: [] }; }
      if (sql.startsWith('INSERT INTO library_member_version') && sql.includes("'story-witness-'")) { const n0 = Number(values[3]) - Number(values[2]) + 1; st.story.versions += n0; st.story.batches += 1; st.story.max = Math.max(st.story.max, n0); return { rows: [] }; }
      if (sql.includes('AS storyKind')) return { rows: [{ roots: st.story.roots, slots: st.story.slots, versions: st.story.versions, marked: st.story.versions, passages: 2050, descriptive: 2046, genesis: 2, bornMismatch: 0, notOneVersion: 0, storyKind: 1 }] };
      if (sql.startsWith('INSERT INTO library_root') && values[1] === 2049) { st.story.roots = 2049; return { rows: [] }; }
      if (sql.startsWith('INSERT INTO library_root')) { libs.set(values[0], { slots: 0, versions: 0 }); st.roots += values[1]; return { rows: [] }; }
      const n = Number(values[3]) - Number(values[2]) + 1;
      if (sql.startsWith('INSERT INTO library_member_slot')) {
        st.slots += n; st.batches += 1; st.maxBatch = Math.max(st.maxBatch, n); libs.get(values[0]).slots += n; st.dml.push(['slot', values[2], values[3]]); return { rows: [] };
      }
      if (sql.startsWith('WITH r AS') && sql.includes('INSERT INTO library_member_version')) {
        st.versions += n; st.batches += 1; st.maxBatch = Math.max(st.maxBatch, n); libs.get(values[0]).versions += n; st.dml.push(['version', values[2], values[3]]); return { rows: [] };
      }
      if (sql.includes('AS marked')) { const l = libs.get(values[0]); return { rows: [{ roots: 64, slots: l.slots + (opts.slotsOff ?? 0), versions: l.versions, marked: l.versions }] }; }
      if (sql.includes('count(*)::int AS n') && (sql.includes('HAVING') || sql.includes('born_ordinal'))) return { rows: [{ n: 0 }] };
      if (sql.startsWith('SELECT id FROM library_member_slot') && values.length === 2 && String(values[1]).startsWith('stress/0')) return { rows: [{ id: `slot:${values[1]}` }] };
      if (sql.includes('JOIN library_member_slot s') && sql.includes('v.ordinal = $3')) return { rows: [{ id: 'version-0' }] };
      const explain = sql.startsWith('EXPLAIN');
      const body = explain ? sql.replace(/^EXPLAIN \(ANALYZE, BUFFERS, FORMAT JSON\) /, '') : sql;
      const membership = body.includes('WITH chosen AS MATERIALIZED');
      const lib = membership ? values[1] : values[0]; const l = libs.get(lib);
      const ctx = { library: lib, slotPath: P.slotPath, versionId: 'version-0', slotId: { first: `slot:${P.slotPath(0)}`, last: `slot:${P.slotPath(l.slots - 1)}` } };
      const tier = P.NATIVE_PLAN_CASES.map((c) => c.tier).find((x) => x.shape === (l.versions === l.slots ? 'legal-reference' : 'defensive-metadata-only') && x.slots === l.slots);
      const spec = P.queryExpectations(tier).find((q) => q.sql.trim() === body.trim() && JSON.stringify(q.params(ctx)) === JSON.stringify(values));
      assert.ok(spec, `unmatched query ${body.slice(0, 60)}`);
      if (explain) return { rows: [{ 'QUERY PLAN': planFor(spec, tier.shape) }] };
      if (spec.count === 'membership') {
        const m = spec.membership; const out = [];
        for (let g = m.lo; g < m.hi; g += 1) {
          const o = P.selectedOrdinalOf(m.shape, g, m.ordinal);
          out.push({ path: P.slotPath(g), slot_id: `s${g}`, scope_id: 'sc', document_id: `d${g}`, version_id: `v${g}`, revision_id: 'f', generation: String(1 + o + (opts.generationOff ?? 0)),
            title: `stress-title-${g}${g % 1024 === 0 ? '-needle' : ''}`, ...P.metadataOf(m.shape, g, o) });
        }
        return { rows: out };
      }
      return { rows: Array.from({ length: spec.expectedRows }, () => ({ ordinal: spec.expectedOrdinal, id: 'x' })) };
    },
  };
  const host = (over = {}) => ({
    target: opts.target ?? authorizedTarget(), journeyManifestDigest: 'b'.repeat(64),
    openSession: async () => { st.opened += 1; return session; },
    freeDiskBytes: async () => (opts.free === undefined ? 20 * GIB : opts.free),
    now: () => st.t, journey: opts.journey ?? JOURNEY_ID, ...over,
  });
  return { st, host };
}

describe('executor control flow with a scripted in-memory session (NOT native evidence)', () => {
  it('import and registry access connect to nothing; unauthorized host is rejected before any session', async () => {
    const throwing = new Proxy({}, { get() { throw new Error('connection attempted'); } });
    await assert.rejects(P.runNativePlanStress({ target: {}, ...throwing }), (e) => e.code === 'not-authorized');
    const s = scripted();
    await assert.rejects(P.runNativePlanStress({ ...s.host(), target: {} }), (e) => e.code === 'not-authorized');
    assert.equal(s.st.opened, 0);
    assert.equal(s.st.queries, 0);
  });
  it('a stress manifest shared with the journey is FAIL before any session opens', async () => {
    const s = scripted();
    const target = authorizedTarget();
    const r = await P.runNativePlanStress(s.host({ journeyManifestDigest: target.manifest.manifestDigest, target }));
    assert.equal(r.status, 'FAIL');
    assert.equal(r.receipts[0].reason, 'executor-error:stress-manifest-shared-with-journey');
    assert.equal(s.st.opened, 0);
  });
  it('unobservable or insufficient free disk => every tier HOLD (first with reason, rest not-run), no session opened', async () => {
    for (const [free, reason] of [[null, 'hold:free-disk-unobservable'], [8 * GIB - 1, 'hold:free-disk-below-minimum']]) {
      const s = scripted({ free });
      const r = await P.runNativePlanStress(s.host());
      assert.equal(r.status, 'HOLD');
      assert.equal(r.receipts[0].reason, reason);
      assert.ok(r.receipts.slice(1).every((x) => x.status === 'HOLD' && x.reason.startsWith('not-run:')));
      assert.equal(s.st.opened, 0);
    }
  });
  it('database identity mismatch is HOLD and sessions are closed', async () => {
    const s = scripted({ db: 'offscreen_dev' });
    const r = await P.runNativePlanStress(s.host());
    assert.equal(r.status, 'HOLD');
    assert.equal(r.receipts[0].reason, 'hold:database-identity-mismatch');
    assert.equal(s.st.closed, s.st.opened);
  });
  it('full scripted run: exact batching, 512-row bound, exact row totals and every tier PASS (control flow only)', async () => {
    const s = scripted();
    const r = await P.runNativePlanStress(s.host());
    assert.deepEqual(r.receipts.map((x) => [x.caseId, x.status, x.reason]), P.NATIVE_PLAN_CASES.map((c) => [c.id, 'PASS', 'all-discriminators-observed']));
    assert.equal(r.status, 'PASS');
    assert.equal(s.st.slots, 2048 + 16384);
    assert.equal(s.st.versions, 2048 + 1_048_576);
    assert.ok(s.st.maxBatch <= 512);
    const expectedBatches = P.NATIVE_PLAN_CASES.reduce((a, c) => { const p = P.planTierInsert(c.tier); return a + p.slotBatches.length + p.versionBatches.length; }, 0);
    assert.equal(s.st.batches, expectedBatches);
    assert.deepEqual(s.st.story, { roots: 2049, slots: 4096, versions: 4096, batches: 16, max: 512 });
    assert.equal(r.receipts.at(-1).observed.cumulativeRowsInserted, P.CUMULATIVE_ROWS_INSERTED);
    assert.equal(s.st.closed, s.st.opened);
    const defensive = s.st.dml.filter(([k]) => k === 'version').map(([, lo, hi]) => hi - lo + 1);
    assert.ok(defensive.every((n) => n >= 1 && n <= 512));
    assert.ok(r.receipts.every((x) => x.evidence.sizes.walBytes >= 0 && Object.keys(x.evidence.plans).length >= 7));
  });
  it('index/plan mismatch is FAIL at that tier and every later tier is HOLD not-run (never PASS)', async () => {
    for (const o of [{ versionSeqScan: true }, { wrongIndex: true }]) {
      const s = scripted(o);
      const r = await P.runNativePlanStress(s.host());
      assert.equal(r.receipts[0].status, 'FAIL');
      assert.match(r.receipts[0].reason, /^mismatch:/);
      assert.ok(r.receipts.slice(1).every((x) => x.status === 'HOLD' && x.reason === `not-run:after-${P.NATIVE_PLAN_CASES[0].id}-FAIL`));
      assert.equal(r.status, 'FAIL');
      assert.ok(s.st.versions <= 2048, 'no later tier inserted rows');
    }
  });
  it('row-count mismatch read back from SQL is FAIL; absent size observation is HOLD', async () => {
    const a = await P.runNativePlanStress(scripted({ slotsOff: 1 }).host());
    assert.equal(a.receipts[0].reason, 'mismatch:slotRows');
    assert.equal(a.receipts[0].status, 'FAIL');
    const b = await P.runNativePlanStress(scripted({ noSizes: true }).host());
    assert.equal(b.receipts[0].status, 'HOLD');
    assert.match(b.receipts[0].reason, /^hold:unobservable:/);
    assert.equal(b.status, 'HOLD');
  });
  it('growth budget: observed/projected growth over 6 GiB stops the tier (HOLD) without running the next tier', async () => {
    const s = scripted({ perRowBytes: 5_000_000 });
    const r = await P.runNativePlanStress(s.host());
    assert.equal(r.receipts[0].status, 'HOLD');
    assert.match(r.receipts[0].reason, /^hold:(projected-)?growth-cap$/);
    assert.ok(r.receipts.slice(1).every((x) => x.status === 'HOLD' && x.reason.startsWith('not-run:after-')));
    assert.equal(r.status, 'HOLD');
    assert.ok(s.st.versions <= 2048 && s.st.slots <= 2048);
  });
  it('stress-phase deadline (15 min): HOLD, later tiers not run', async () => {
    const s = scripted({ jumpAtRows: 3000 });
    const r = await P.runNativePlanStress(s.host());
    assert.equal(r.status, 'HOLD');
    const held = r.receipts.find((x) => x.status === 'HOLD');
    assert.match(held.reason, /^hold:(stress-phase-deadline|projected-stress-phase-deadline)$/);
    assert.ok(r.receipts.every((x) => x.status !== 'PASS' || r.receipts.indexOf(x) < r.receipts.indexOf(held)));
    assert.ok(s.st.slots < 2048 + 16384);
  });
  it('statement timeout, lock timeout and over-deadline queries are HOLD (limit kept, not widened)', async () => {
    const a = await P.runNativePlanStress(scripted({ timeoutOn: (sql) => sql.startsWith('INSERT INTO library_member_version') || sql.startsWith('WITH r AS') }).host());
    assert.equal(a.receipts[0].reason, 'hold:statement-timeout:setup-batch');
    const b = await P.runNativePlanStress(scripted({ slowMs: 2500 }).host());
    assert.equal(b.receipts[0].status, 'HOLD');
    assert.match(b.receipts[0].reason, /^hold:regular-statement-deadline:/);
    assert.equal(b.status, 'HOLD');
    const c = await P.runNativePlanStress(scripted({ tick: 16_000 }).host());
    assert.equal(c.receipts[0].reason, 'hold:setup-batch-deadline');
  });
});


// ---- R12-09: exact production discovery SQL, SQL-vs-JS split, totals, Story witness, identity separation ----

const norm = (t) => t.replace(/\s+/g, ' ').trim();
const navSource = () => readFileSync(new URL('../src/server/navigation.ts', import.meta.url), 'utf8');
function productionMembershipSql(o) {
  const src = navSource();
  const start = src.indexOf('async function queryMembership(');
  const body = src.slice(start, src.indexOf('const rows = result.rows', start));
  const tpl = /execute\(sql`([\s\S]*?)`\);/.exec(body)[1];
  let n = 0;
  const bound = tpl.replace(/\$\{(ordinal|libraryId)\}/g, () => `$${++n}`.replace('$1', '$1'));
  // production binding order: ordinal, libraryId, ordinal -> $1, $2, $3; range then after follow
  const rangeSql = o.range ? `AND s.path >= $${n + 1} AND s.path < $${n + 2}` : '';
  const afterN = n + (o.range ? 3 : 1);
  return bound.replace('${rangeSql}', rangeSql).replace('${afterSql}', o.after ? `AND s.path > $${afterN}` : '');
}
describe('R12-09 discovery SQL is the exact production queryMembership', () => {
  it('text-normalized equal for all four range/after variants, with production bound-arg order', () => {
    for (const range of [false, true]) for (const after of [false, true]) {
      assert.equal(norm(P.STRESS_SQL.discovery({ range, after })), norm(productionMembershipSql({ range, after })), `range=${range} after=${after}`);
    }
  });
  it('NEGATIVE: invented LIMIT, outer filter, aggregation or changed order is not equal; only the production lateral LIMIT 1 exists', () => {
    const base = P.STRESS_SQL.discovery({ range: false, after: false });
    const prod = norm(productionMembershipSql({ range: false, after: false }));
    for (const mutated of [`${base} LIMIT 65`, base.replace('FROM chosen', 'FROM chosen WHERE version_id IS NOT NULL'), base.replace('SELECT\n      path,', 'SELECT count(*), path,'), base.replace('ORDER BY path COLLATE "C"', 'ORDER BY path')]) {
      assert.notEqual(norm(mutated), prod);
    }
    assert.equal((base.match(/\bLIMIT\b/g) ?? []).length, 1);
    assert.ok(/ORDER BY v\.ordinal DESC\s+LIMIT 1\s+\) v ON true/.test(base));
    assert.ok(!/count\(|jsonb_agg|EXISTS|strpos|page_rows/.test(base));
    assert.ok(!P.queryExpectations(byId('a7-plan-legal-2048').tier).some((q) => /LIMIT 65/.test(q.sql) && q.count === 'membership'));
  });
  it('specs bind production args (ordinal, library, ordinal, [lower, upper], [afterPath]) and use the actual prefix range', () => {
    const c = { library: 'LIB', slotPath: P.slotPath, slotId: {}, versionId: 'v' };
    const specs = P.queryExpectations(byId('a7-plan-legal-2048').tier);
    assert.deepEqual(specs.find((q) => q.id === 'discoveryFirstPageDeep').params(c), [63, 'LIB', 63]);
    assert.deepEqual(specs.find((q) => q.id === 'discoveryPrefixRange').params(c), [63, 'LIB', 63, 'stress/', 'stress0']);
    assert.deepEqual(specs.find((q) => q.id === 'discoveryLastPage').params(c), [63, 'LIB', 63, P.slotPath(2048 - 65)]);
  });
});

describe('R12-09 SQL selection is observed separately from JS visibility/pagination', () => {
  it('defensive deep: every slot is SQL-selected, odd latest versions are invalid with no fallback, class split is separate', () => {
    const t = byId('a7-plan-defensive-256').tier;
    const deep = P.queryExpectations(t).find((q) => q.id === 'discoveryFirstPageDeep');
    assert.equal(deep.membership.selected, 256);
    assert.equal(deep.membership.invalidSelected, 128);
    assert.equal(deep.membership.visible, 128);
    assert.equal(deep.membership.knownCanonVisible, 128);
    assert.equal(deep.membership.privateVisible, 0);
    assert.equal(deep.expectedRows, 65);
    const mid = P.queryExpectations(t).find((q) => q.id === 'discoveryFirstPageMid');
    assert.deepEqual([mid.membership.selected, mid.membership.invalidSelected, mid.membership.knownCanonVisible, mid.membership.privateVisible], [256, 0, 128, 128]);
  });
  it('legal: selected count follows born_ordinal<=ordinal while visible page+1 is capped at 65; ordinal is born ordinal', () => {
    const t = byId('a7-plan-legal-2048').tier;
    const mid = P.queryExpectations(t).find((q) => q.id === 'discoveryFirstPageMid');
    assert.deepEqual([mid.membership.selected, mid.membership.visible, mid.expectedRows], [1024, 1024, 65]);
    assert.equal(P.selectedOrdinalOf('legal-reference', 1000, 63), 31);
  });
  it('observeMembership uses the actual predicate: invalid latest with an earlier valid version is NOT visible, null version is broken', () => {
    const row = (over) => ({ path: 'stress/000001.md', version_id: 'v', generation: '64', title: 't', role: 'lore', authority: 'canon', visibility: 'storyteller-private', ...over });
    assert.equal(P.observeMembership([row({})], null).visible, 1);
    assert.equal(P.observeMembership([row({ role: 'stress-synthetic-role' })], null).visible, 0);
    assert.equal(P.observeMembership([row({ role: 'stress-synthetic-role' })], null).selected, 1);
    assert.equal(P.observeMembership([row({ version_id: null })], null).broken, true);
    assert.equal(P.observeMembership([row({ visibility: 'player-known', role: 'lore' })], null).visible, 0);
  });
  it('NEGATIVE scripted: wrong selected generation (ordinal) is FAIL; per-class observations are discriminators', async () => {
    const r = await P.runNativePlanStress(scripted({ generationOff: 1 }).host(), [byId('a7-plan-legal-2048')]);
    assert.equal(r.receipts[0].status, 'FAIL');
    assert.match(r.receipts[0].reason, /SelectedRowsExact/);
    const ids = byId('a7-plan-defensive-256').discriminators.map((d) => d.id);
    for (const x of ['discoveryFirstPageDeepSelectedRows', 'discoveryFirstPageDeepInvalidSelectedRows', 'discoveryFirstPageDeepKnownCanonVisible', 'discoveryFirstPageDeepPrivateVisible']) assert.ok(ids.includes(x), x);
  });
  it('version insert SQL uses allowed triples and a defensive-only invalid latest class', () => {
    assert.ok(!/stress-synthetic-role/.test(P.STRESS_SQL.insertVersions('legal-reference')) || /WHEN false/.test(P.STRESS_SQL.insertVersions('legal-reference')));
    assert.ok(/o = 63 AND g % 2 = 1/.test(P.STRESS_SQL.insertVersions('defensive-metadata-only')));
  });
});

describe('R12-09 dataset totals and Story witness', () => {
  it('reference totals: 18,432 slots, 1,050,624 versions, 128 roots, 2 scopes, 2 collections, rowsInserted 1,069,056; prefix tiers not repeated', () => {
    assert.deepEqual(P.computeReferenceTotals(), P.REFERENCE_TOTALS);
    assert.deepEqual(P.REFERENCE_TOTALS, { datasets: 2, slots: 18432, versions: 1050624, roots: 128, scopes: 2, collections: 2, rowsInserted: 1069056 });
    const planned = P.NATIVE_PLAN_CASES.reduce((a, c) => a + P.planTierInsert(c.tier).rows, 0);
    assert.equal(planned, 1069056);
  });
  it('NEGATIVE: counting prefix tiers repeatedly or a wrong tier set does not equal the totals', () => {
    const repeated = P.NATIVE_PLAN_CASES.reduce((a, c) => a + c.tier.slots + c.tier.versionRows, 0);
    assert.notEqual(repeated, 1069056);
    assert.notDeepEqual(P.computeReferenceTotals(P.PLAN_TIERS.slice(0, 4)), P.REFERENCE_TOTALS);
  });
  it('Story witness: 4096 slots, 2048 successors (2049 incl genesis), 2+2048+2046 slots, one version each, no cross product; cumulative rows', () => {
    const w = P.STORY_WITNESS;
    assert.equal(w.genesisEntries + w.passages + w.descriptiveSlots, 4096);
    assert.equal(w.rootsInclGenesis, w.successorRoots + 1);
    assert.equal(w.versions, w.slots);
    assert.ok(w.versions < 4096 * 2049);
    const born = P.storyWitnessBornOrdinals();
    assert.equal(born.length, 4096);
    assert.equal(born.filter((o) => o === 0).length, 2);
    assert.equal(born.filter((o) => o >= 1).length, 4094);
    assert.equal(Math.max(...born), 2048);
    assert.equal(born.filter((o) => o === 2047 || o === 2048).length, 2);
    assert.equal(P.CUMULATIVE_ROWS_INSERTED, 1069056 + 8192);
  });
  it('production caps are pinned to publication.ts; a narrower cap is a precise contradiction, never fabricated history', () => {
    const src = readFileSync(new URL('../src/server/publication.ts', import.meta.url), 'utf8');
    assert.equal(Number(/const MAX_STORY_SUCCESSOR_ROOTS = (\d+);/.exec(src)[1]), P.STORY_PRODUCTION_CAPS.successorRoots);
    assert.equal(Number(/const MAX_STORY_MEMBER_SLOTS = (\d+);/.exec(src)[1]), P.STORY_PRODUCTION_CAPS.memberSlots);
    assert.throws(() => P.storyWitnessBornOrdinals({ successorRoots: 1024, memberSlots: 4096 }), /story-witness-cap-contradiction:successor-roots:1024<2048/);
    assert.throws(() => P.storyWitnessBornOrdinals({ successorRoots: 2048, memberSlots: 2048 }), /story-witness-cap-contradiction:member-slots:2048<4096/);
  });
});

describe('R12-09 stress database identity is separate from the journey database', () => {
  const sId = { systemIdentifier: '1', databaseOid: '2', dbName: 'a', containerId: 'c1', mountSource: '/m1', nonce: 'n1' };
  it('pure: separate passes; each aliased field is named', () => {
    assert.equal(P.identityAliasing(sId, { ...sId, systemIdentifier: '9', databaseOid: '9', dbName: 'b', containerId: 'c2', mountSource: '/m2', nonce: 'n2' }), null);
    const other = { systemIdentifier: '9', databaseOid: '9', dbName: 'b', containerId: 'c2', mountSource: '/m2', nonce: 'n2' };
    assert.equal(P.identityAliasing(sId, { ...other, systemIdentifier: '1', databaseOid: '2' }), 'system-identifier+database-oid');
    for (const k of ['dbName', 'containerId', 'mountSource', 'nonce']) assert.equal(P.identityAliasing(sId, { ...other, [k]: sId[k] }), k);
  });
  it('run: aliased cluster (same system id + OID) with a different manifest digest is FAIL before any plan; no journey identity is HOLD', async () => {
    const aliased = { ...JOURNEY_ID, systemIdentifier: '7000000000000000001', databaseOid: '16384' };
    const s = scripted({ journey: aliased });
    const r = await P.runNativePlanStress(s.host());
    assert.equal(r.receipts[0].status, 'FAIL');
    assert.match(r.receipts[0].reason, /stress-target-aliases-journey:system-identifier\+database-oid/);
    assert.equal(s.st.slots, 0);
    assert.equal(s.st.closed, s.st.opened);
    const s2 = scripted();
    const r2 = await P.runNativePlanStress(s2.host({ journey: undefined }));
    assert.equal(r2.receipts[0].status, 'HOLD');
    assert.match(r2.receipts[0].reason, /journey-identity-unobservable/);
    const aliasedMount = await P.runNativePlanStress(scripted().host({ journey: { ...JOURNEY_ID, mountSource: '/mnt/pg' } }));
    assert.match(aliasedMount.receipts[0].reason, /aliases-journey:mountSource/);
  });
  it('run: actual SQL system identifier / database OID differing from the manifest is HOLD (identity mismatch)', async () => {
    const r = await P.runNativePlanStress(scripted({ sysid: '123' }).host());
    assert.match(r.receipts[0].reason, /database-identity-mismatch/);
  });
});

describe('R12-09 Story witness executor discriminators', () => {
  it('SQL born-ordinal mirror, class split and tier registration match the pure plan', () => {
    const born = P.storyWitnessBornOrdinals();
    assert.ok(P.STRESS_SQL.insertStorySlots.includes('CASE WHEN g < 2 THEN 0 WHEN g < 4094 THEN 1 + (g - 2) / 2 ELSE g - 4094 + 2047 END'));
    const cls = born.map((_, g) => P.storyWitnessClassOf(g));
    assert.equal(cls.filter((c) => c === 'descriptive').length, 2046);
    assert.equal(cls.filter((c) => c === 'passage').length, 2050);
    const last = P.NATIVE_PLAN_CASES.at(-1);
    for (const c of P.NATIVE_PLAN_CASES.slice(0, -1)) assert.ok(!c.discriminators.some((d) => d.id.startsWith('story')));
    const get = (id) => last.discriminators.find((d) => d.id === id)?.expected;
    assert.equal(get('storySlotRows'), 4096); assert.equal(get('storyRootRows'), 2049); assert.equal(get('storyInsertRowsEqualPlan'), 8192);
    assert.equal(get('cumulativeRowsInserted'), 1_077_248); assert.equal(get('storyNotOneVersionSlots'), 0);
  });
  it('NEGATIVE: narrower production cap is a contradiction, never fabricated history', () => {
    assert.throws(() => P.storyWitnessBornOrdinals({ successorRoots: 2047, memberSlots: 4096 }), /story-witness-cap-contradiction/);
    assert.throws(() => P.storyWitnessBornOrdinals({ successorRoots: 2048, memberSlots: 4095 }), /story-witness-cap-contradiction/);
  });
  it('NEGATIVE: missing or wrong Story observation is HOLD or FAIL (never PASS)', () => {
    const last = P.NATIVE_PLAN_CASES.at(-1);
    const all = Object.fromEntries(last.discriminators.map((d) => [d.id, d.expected]));
    const { storySlotRows, ...m } = all; void storySlotRows;
    assert.equal(P.evaluateNativePlanCase(last, { observed: m, evidence: { tierId: last.id, plans: {} } }).status, 'HOLD');
    assert.equal(P.evaluateNativePlanCase(last, { observed: { ...all, cumulativeRowsInserted: 1_069_056 }, evidence: { tierId: last.id, plans: {} } }).status, 'FAIL');
  });
});
