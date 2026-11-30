// IF-E1-16 T04: offline import/composition proof (OPERATOR-QUALIFICATION-CONSTRUCTION 5.2). Provider-free, no live resource.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as fixtureDb from './fixture-db.mjs';
import * as sqlCases from './sql-cases.mjs';
import * as nativeCases from './native-cases.mjs';
import * as qualify from './qualify.mjs';

const here = (rel) => fileURLToPath(new URL(rel, import.meta.url));
const require_ = createRequire(import.meta.url);
const cjs = (rel) => require_(here(rel));
const esm = (rel) => import(new URL(rel, import.meta.url).href);

const SQL_IDS = ['migrations-roles', 'historical-import', 'composite-budgets', 'reservation-dispatch', 'settlement-claims', 'legacy-exclusion', 'sql-crash-deadline'];
const NATIVE_IDS = ['native-direct', 'native-read', 'native-unbound', 'native-replacement-replay', 'native-cancel'];
const SHA = 'a'.repeat(40);
const DIR = '/private/custody';
const OK_ENV = { OFFSCREEN_INFERENCE_QUALIFICATION: 'authorized', PATH: '/usr/bin', HOME: '/home/x' };
const GOOD_ARGS = ['--live', '--source-sha', SHA, '--custody-dir', DIR];

// Each entry: [label, module loader, [[name, kind, arity?]]]. Arity is the REAL compiled `function.length`.
const COMPILED = [
  ['managed-client.js', () => cjs('../../../../../packages/db/dist/src/connection/managed-client.js'), [['createManagedClientRuntime', 'function', 1]]],
  // real signature (options, policy, run, jitter?) -> length 4 (table lists the three required)
  ['execute.js', () => cjs('../../../../../packages/db/dist/src/transaction/execute.js'), [['executeManagedTransaction', 'function', 4]]],
  ['legacy-cutover.js', () => cjs('../../../../../packages/commerce/usage-custody/dist/src/legacy-cutover.js'), [['createLegacyFactVerifier', 'function', 1], ['digestLegacyRow', 'function', 1], ['planLegacyCutover', 'function', 2]]],
  // real verifyIssuedGrantApproval takes ONE object {grant,binding,route,target,now?} (table shorthand lists its fields)
  ['authority.js', () => cjs('../../../../../packages/commerce/usage-custody/dist/src/authority.js'), [['E1_SOURCE_DIGEST', 'string'], ['computeGrantApprovalHash', 'function', 1], ['verifyIssuedGrantApproval', 'function', 1]]],
  ['@offscreen/db', () => import('@offscreen/db'), [['createDatabase', 'function', 3], ['acquireTransactionAdvisoryLock', 'function', 2]]],
  ['@offscreen/db/migrate', () => import('@offscreen/db/migrate'), [['applyMigrations', 'function', 2]]],
  ['@offscreen/usage-custody', () => import('@offscreen/usage-custody'), [['createUsageCustody', 'function', 2], ['createUsageCustodyOperator', 'function', 3]]],
  ['@offscreen/usage-custody/schema', () => import('@offscreen/usage-custody/schema'), [
    ['inferencePaidLane', 'object'], ['inferenceOperation', 'object'], ['inferenceAttempt', 'object'], ['inferenceOperationWindow', 'object'],
    ['inferenceUsageAllocation', 'object'], ['inferenceGenerationClaim', 'object'], ['inferenceGrantBinding', 'object'],
    ['usageBudgetScopeCurrent', 'object'], ['usageBudgetScopeRevision', 'object']]],
  ['plugin.js', () => esm('../../../../../packages/ai/inference/dist/plugin.js'), [['createFixtureGuardedPlugin', 'function', 1]]],
  ['recipe-contract.js', () => esm('../../../../../packages/ai/inference/dist/recipe-contract.js'), [['E1_RECIPE_REGISTRY', 'object']]],
  ['typed-contracts.js', () => esm('../../../../../packages/ai/agent-core/dist/missions/typed-contracts.js'), [['E1_RECIPE_REGISTRY', 'object']]],
  ['docker-plan.mjs', () => esm('../../../resources/postgres/docker-plan.mjs'), [['planPostgresDockerResource', 'function', 1]]],
  ['docker.mjs', () => esm('../../../resources/postgres/docker.mjs'), [['createPostgresDockerResource', 'function', 1], ['releasePostgresDockerResource', 'function', 1]]],
  ['namespaces.mjs', () => esm('../../../../../infra/platform/temporal/namespaces.mjs'), [['createQualificationNamespace', 'function'], ['assertQualificationNamespaceAdmission', 'function']]],
  ['commands.mjs', () => esm('../../../../../infra/platform/common/commands.mjs'), [['assertPlatformTarget', 'function']]],
  ['infra qualify.mjs', () => esm('../../../../../infra/verification/smoke/temporal/qualify.mjs'), [['openCustodyJournal', 'function', 1]]],
  ['temporal-runtime test/qualification.mjs', () => esm('../../../../../packages/platform/temporal-runtime/test/qualification.mjs'), [['verifyEndpointNamespace', 'function', 2], ['createCustody', 'function']]],
  ['@offscreen/temporal-runtime', () => import('@offscreen/temporal-runtime'), [['openTemporalHost', 'function', 1]]],
  ['@temporalio/worker', () => import('@temporalio/worker'), [['bundleWorkflowCode', 'function', 1], ['Worker', 'function'], ['NativeConnection', 'function']]],
  ['@temporalio/client', () => import('@temporalio/client'), [['Client', 'function'], ['Connection', 'function']]],
  ['pg', async () => (await import('pg')).default, [['Pool', 'function'], ['Client', 'function']]],
  ['drizzle-orm', () => import('drizzle-orm'), [['sql', 'function']]],
];

for (const [label, load, names] of COMPILED) {
  test(`exact import ${label}: named exports exist with expected kind/arity`, async () => {
    const mod = await load();
    const discrepancies = [];
    for (const [name, kind, arity] of names) {
      const v = mod[name] ?? mod.default?.[name];
      if (typeof v !== kind) { discrepancies.push(`${label}:${name} expected ${kind} got ${typeof v}`); continue; }
      if (kind === 'function' && arity !== undefined && v.length !== arity) discrepancies.push(`${label}:${name} arity expected ${arity} got ${v.length}`);
    }
    assert.deepEqual(discrepancies, []);
  });
}

test('the four fixture modules export their contract surface', () => {
  for (const n of ['createFixtureDb', 'activateHistoricalFixture', 'createFaultDatabase', 'composeSqlFixture', 'createSqlHarness', 'openResourceJournal']) {
    assert.equal(typeof fixtureDb[n], 'function', n);
  }
  assert.equal(typeof sqlCases.createSqlCases, 'function');
  for (const n of ['createNativeCases', 'createNativeFixture', 'bundleTypedFixture']) assert.equal(typeof nativeCases[n], 'function', n);
  for (const n of ['parseQualificationArgs', 'createQualificationRunner', 'main']) assert.equal(typeof qualify[n], 'function', n);
});

test('exact case ids from the real factories (inert)', async () => {
  const sql = sqlCases.createSqlCases({});
  assert.deepEqual(sql.map((c) => c.id), SQL_IDS);
  assert.deepEqual(nativeCases.createNativeCases({}).map((c) => c.id), NATIVE_IDS);
  assert.ok(Object.isFrozen(sql));
  for (const c of sql) await assert.rejects(() => c.run(undefined), (e) => e.code === 'adapter-missing');
  assert.deepEqual([...qualify.SQL_CASE_IDS], SQL_IDS);
  assert.deepEqual([...qualify.NATIVE_GROUP_IDS], NATIVE_IDS);
  assert.deepEqual([...nativeCases.NATIVE_CASE_IDS], NATIVE_IDS);
});

test('factory constructors are inert with throwing adapters', async () => {
  let touched = 0;
  const boom = () => { touched += 1; throw new Error('touched'); };
  const pool = { connect: boom, end: boom };
  const fault = fixtureDb.createFaultDatabase({ pool, afterCommit: boom });
  assert.equal(typeof fault.transaction, 'function');
  assert.equal(typeof fault.close, 'function');

  const composed = fixtureDb.composeSqlFixture({ admit: boom, cases: sqlCases.createSqlCases({}), acquire: boom });
  assert.equal(typeof composed.runCase, 'function');
  assert.deepEqual(await composed.close(), { ok: true, acquired: false });
  assert.throws(() => fixtureDb.composeSqlFixture({}), (e) => e.code === 'adapter-missing');
  await assert.rejects(() => composed.runCase('no-such-case'), (e) => e.code === 'unknown-case');

  const legacy = cjs('../../../../../packages/commerce/usage-custody/dist/src/legacy-cutover.js');
  const verifier = legacy.createLegacyFactVerifier([]);
  assert.ok(verifier !== undefined && verifier !== null);

  const custodyMod = await import('@offscreen/usage-custody');
  const trusted = (role) => ({ target: {}, role, route: {}, fixtureActivation: null, verifyAdmission: boom, verifyTerminal: boom, verifyLegacyFact: boom });
  const database = { transaction: boom };
  const runtime = custodyMod.createUsageCustody(database, trusted('runtime'));
  for (const n of ['openOperation', 'resolveInvocation', 'reserveAttempt', 'authorizeDispatch', 'consumePermit', 'finishAttempt', 'inspectOperation', 'closeOperation']) {
    assert.equal(typeof runtime[n], 'function', n);
  }
  assert.throws(() => custodyMod.createUsageCustody(database, trusted('operator')));
  const operator = custodyMod.createUsageCustodyOperator(database, trusted('operator'), boom);
  assert.equal(typeof operator.inspectOperation, 'function');
  assert.throws(() => custodyMod.createUsageCustodyOperator(database, trusted('runtime'), boom));

  const plugins = await esm('../../../../../packages/ai/inference/dist/plugin.js');
  const plugin = plugins.createFixtureGuardedPlugin({
    custody: { resolveInvocation: boom, reserveAttempt: boom, authorizeDispatch: boom, consumePermit: boom, finishAttempt: boom },
    namespaceId: 'ns-id', namespaceName: 'ns-name', fakeFetch: boom,
    clock: { wallMs: boom, monotonicMs: boom },
  });
  assert.ok(plugin);
  await assert.rejects(async () => plugins.createFixtureGuardedPlugin({ custody: {}, namespaceId: 'x', namespaceName: 'y', fakeFetch: 1, clock: {} }));

  const q = await esm('../../../../../packages/platform/temporal-runtime/test/qualification.mjs');
  assert.equal(typeof q.createCustody(boom, 'consumer', {}).intent, 'function');
  assert.equal(touched, 0, 'no adapter touched on construction');
});

test('typed fixture Workflow inline instructions equal E1_RECIPE_REGISTRY byte-for-byte', async () => {
  const src = readFileSync(here('../../../../../packages/ai/inference/test/native/typed-inference.workflow.ts'), 'utf8');
  const inline = {};
  for (const m of src.matchAll(/'([a-z-]+\.v1)':\s*'((?:[^'\\]|\\.)*)'/g)) inline[m[1]] = m[2];
  const modelId = /const MODEL_ID = '([^']*)'/.exec(src)?.[1];
  const registry = (await esm('../../../../../packages/ai/inference/dist/recipe-contract.js')).E1_RECIPE_REGISTRY;
  const agent = (await esm('../../../../../packages/ai/agent-core/dist/missions/typed-contracts.js')).E1_RECIPE_REGISTRY;
  assert.deepEqual(Object.keys(inline).sort(), registry.recipes.map((r) => r.id).sort());
  for (const r of registry.recipes) {
    assert.ok(!inline[r.id].includes('\\'), 'no escapes in inline text');
    assert.ok(Buffer.from(inline[r.id], 'utf8').equals(Buffer.from(r.instructions, 'utf8')), `instructions differ for ${r.id}`);
  }
  assert.equal(modelId, registry.modelId);
  assert.equal(JSON.stringify(registry), JSON.stringify(agent), 'inference and agent-core registries identical');
});

test('qualify.mjs has exactly one process.env read, in the direct-run guard', () => {
  const src = readFileSync(here('./qualify.mjs'), 'utf8');
  assert.equal((src.match(/process\.env/g) ?? []).length, 1);
  assert.match(src, /import\.meta\.url === pathToFileURL\(process\.argv\[1\]\)\.href/);
  assert.match(src, /if \(process\.argv\[1\] && /);
});

// ---------------------------------------------------------------- isolated child process
test('isolated child import and construction cause zero spawn/fetch/connect/credential effects', () => {
  const script = `
import { createRequire } from 'node:module';
import cp from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
const require = createRequire(process.cwd() + '/');
const counts = { spawn: 0, fetch: 0, pg: 0, temporal: 0 };
const trap = (key) => () => { counts[key] += 1; throw new Error('effect'); };
for (const n of ['spawn', 'spawnSync', 'execFile', 'execFileSync', 'exec', 'execSync', 'fork']) cp[n] = trap('spawn');
syncBuiltinESMExports();
globalThis.fetch = trap('fetch');
const pg = require('pg');
pg.Pool.prototype.connect = trap('pg');
pg.Client.prototype.connect = trap('pg');
const client = await import('@temporalio/client');
const worker = await import('@temporalio/worker');
(client.Connection ?? client.default.Connection).connect = trap('temporal');
(worker.NativeConnection ?? worker.default.NativeConnection).connect = trap('temporal');
(worker.Worker ?? worker.default.Worker).create = trap('temporal');
const base = ${JSON.stringify(new URL('.', import.meta.url).href)};
const fx = await import(base + 'fixture-db.mjs');
const sql = await import(base + 'sql-cases.mjs');
const nat = await import(base + 'native-cases.mjs');
const q = await import(base + 'qualify.mjs');
const afterImport = { ...counts };
sql.createSqlCases({});
nat.createNativeCases({});
fx.createFaultDatabase({ pool: { connect: trap('pg'), end: trap('pg') }, afterCommit: trap('pg') });
const ok = () => 0;
try { q.createQualificationRunner({}); } catch {}
const afterConstruct = { ...counts };
console.log('RESULT ' + JSON.stringify({ afterImport, afterConstruct, exports: [Object.keys(fx).length, Object.keys(sql).length, Object.keys(nat).length, Object.keys(q).length] }));
`;
  const r = spawnSync(process.execPath, ['--input-type=module', '-e', script], {
    cwd: here('../../../'), env: { PATH: process.env.PATH ?? '', HOME: '/nonexistent' }, encoding: 'utf8', timeout: 60_000, maxBuffer: 1024 * 1024,
  });
  assert.equal(r.status, 0, 'child exited cleanly');
  const line = r.stdout.split('\n').find((l) => l.startsWith('RESULT '));
  assert.ok(line, 'child reported');
  const out = JSON.parse(line.slice(7));
  const zero = { spawn: 0, fetch: 0, pg: 0, temporal: 0 };
  assert.deepEqual(out.afterImport, zero);
  assert.deepEqual(out.afterConstruct, zero);
  assert.ok(out.exports.every((n) => n > 0));
});

// ---------------------------------------------------------------- parser
const code = (fn) => { try { fn(); } catch (e) { return e.code; } return null; };

test('parser accepts the exact grammar', () => {
  assert.deepEqual({ ...qualify.parseQualificationArgs(GOOD_ARGS, OK_ENV) }, { live: true, sourceSha: SHA, custodyDir: DIR });
  assert.deepEqual({ ...qualify.parseQualificationArgs(['--custody-dir', DIR, '--live', '--source-sha', SHA], OK_ENV) }, { live: true, sourceSha: SHA, custodyDir: DIR });
});

test('parser negatives', () => {
  const p = (a, e = OK_ENV) => code(() => qualify.parseQualificationArgs(a, e));
  assert.equal(p([...GOOD_ARGS, '--extra']), 'arguments-refused');
  assert.equal(p([...GOOD_ARGS, '--live']), 'arguments-refused');
  assert.equal(p(['--live', '--source-sha', SHA]), 'arguments-refused');
  assert.equal(p(['--live', '--source-sha', '--custody-dir', DIR]), 'arguments-refused');
  assert.equal(p(['--source-sha', SHA, '--custody-dir', DIR]), 'live-required');
  assert.equal(p(['--live', '--source-sha', SHA.toUpperCase(), '--custody-dir', DIR]), 'source-sha-invalid');
  assert.equal(p(['--live', '--source-sha', 'abc', '--custody-dir', DIR]), 'source-sha-invalid');
  assert.equal(p(['--live', '--source-sha', SHA, '--custody-dir', 'relative/dir']), 'custody-dir-invalid');
  assert.equal(p(['--live', '--source-sha', SHA, '--custody-dir', '/']), 'custody-dir-invalid');
  assert.equal(p(GOOD_ARGS, { PATH: '/usr/bin' }), 'authorization-required');
  assert.equal(p(GOOD_ARGS, { ...OK_ENV, OFFSCREEN_INFERENCE_QUALIFICATION: '1' }), 'authorization-required');
  for (const k of ['DATABASE_URL', 'PGHOST', 'PGPASSWORD', 'OPENROUTER_API_KEY', 'OPENAI_API_KEY', 'OTEL_EXPORTER_OTLP_ENDPOINT', 'TEMPORAL_ADDRESS', 'POC_NAMESPACE', 'DOCKER_HOST', 'SOME_API_KEY']) {
    assert.equal(p(GOOD_ARGS, { ...OK_ENV, [k]: 'x' }), 'ambient-target-refused', k);
  }
  assert.equal(p('--live', OK_ENV), 'arguments-refused');
});

// ---------------------------------------------------------------- runner with fake adapters
function fakeDeps(over = {}) {
  const calls = { acquireSql: 0, acquireNative: 0, runs: [], journalOpen: 0, createSql: 0, createNative: 0, released: 0, timers: [], events: [] };
  const clock = { t: 0, now: () => clock.t };
  const sqlList = SQL_IDS.map((id) => Object.freeze({ id, run: async () => { calls.runs.push(id); clock.t += over.sqlAdvance ?? 1; return over.runResult?.(id); } }));
  const natList = NATIVE_IDS.map((id) => Object.freeze({ id, run: async () => { calls.runs.push(id); return over.runResult?.(id); } }));
  const deps = {
    git: { head: () => SHA, clean: () => true },
    fs: { lstat: () => ({ isSymbolicLink: () => false, isDirectory: () => true, uid: 1000, mode: 0o40700 }), uid: () => 1000 },
    target: { nativeAddress: () => '127.0.0.1:7233', devTarget: async () => ({ profile: 'dev' }) },
    clock,
    timer: { set: (fn, ms) => { const h = { fn, ms, cleared: false }; calls.timers.push(h); return h; }, clear: (h) => { h.cleared = true; } },
    openJournal: async () => { calls.journalOpen += 1; let n = 0; return { append: (e) => { n += 1; calls.events.push(e.event); }, close: () => ('receipt' in over ? over.receipt : { ok: true, records: n }) }; },
    createSqlCases: () => { calls.createSql += 1; return sqlList; },
    createNativeCases: () => { calls.createNative += 1; return natList; },
    fixtures: {
      acquireSql: async () => { calls.acquireSql += 1; return { owned: { containerId: 'c' }, q() {}, release: async () => { calls.released += 1; return over.releaseResult ?? true; } }; },
      acquireNative: async () => { calls.acquireNative += 1; return { close: async () => { if (over.nativeCloseThrows) throw new Error('x'); } }; },
    },
    ...over.deps,
  };
  return { deps, calls, clock };
}
const INPUT = { live: true, sourceSha: SHA, custodyDir: DIR };
const statuses = (r) => Object.fromEntries(r.cases.map((c) => [c.id, c.status]));

test('missing or incorrect adapters are rejected before run', () => {
  assert.equal(code(() => qualify.createQualificationRunner({})), 'adapter-missing');
  assert.equal(code(() => qualify.createQualificationRunner(undefined)), 'adapter-missing');
  for (const [g, n] of [['git', 'head'], ['git', 'clean'], ['fs', 'lstat'], ['fs', 'uid'], ['target', 'nativeAddress'], ['target', 'devTarget'], ['clock', 'now'], ['timer', 'set'], ['timer', 'clear'], ['fixtures', 'acquireSql'], ['fixtures', 'acquireNative']]) {
    const { deps } = fakeDeps();
    deps[g] = { ...deps[g], [n]: 'not-a-function' };
    assert.equal(code(() => qualify.createQualificationRunner(deps)), 'adapter-missing', `${g}.${n}`);
  }
  for (const n of ['openJournal', 'createSqlCases', 'createNativeCases']) {
    const { deps } = fakeDeps(); delete deps[n];
    assert.equal(code(() => qualify.createQualificationRunner(deps)), 'adapter-missing', n);
  }
});

test('run refuses malformed input without touching adapters', async () => {
  const { deps, calls } = fakeDeps();
  const runner = qualify.createQualificationRunner(deps);
  for (const bad of [undefined, {}, { ...INPUT, live: false }, { ...INPUT, sourceSha: 'x' }, { ...INPUT, custodyDir: 'rel' }]) {
    const r = await runner.run(bad);
    assert.equal(r.verdict, 'REFUSED');
    assert.equal(r.code, 'arguments-refused');
  }
  assert.deepEqual([calls.createSql, calls.acquireSql, calls.journalOpen, calls.runs.length], [0, 0, 0, 0]);
});

const REFUSALS = [
  ['source-sha-mismatch', { git: { head: () => 'b'.repeat(40), clean: () => true } }],
  ['source-dirty', { git: { head: () => SHA, clean: () => false } }],
  ['source-unverifiable', { git: { head: () => { throw new Error('x'); }, clean: () => true } }],
  ['custody-symlink', { fs: { lstat: () => ({ isSymbolicLink: () => true, isDirectory: () => false, uid: 1000, mode: 0o120777 }), uid: () => 1000 } }],
  ['custody-not-directory', { fs: { lstat: () => ({ isSymbolicLink: () => false, isDirectory: () => false, uid: 1000, mode: 0o100600 }), uid: () => 1000 } }],
  ['custody-not-owned', { fs: { lstat: () => ({ isSymbolicLink: () => false, isDirectory: () => true, uid: 0, mode: 0o40700 }), uid: () => 1000 } }],
  ['custody-mode', { fs: { lstat: () => ({ isSymbolicLink: () => false, isDirectory: () => true, uid: 1000, mode: 0o40755 }), uid: () => 1000 } }],
  ['custody-unverifiable', { fs: { lstat: () => { throw new Error('x'); }, uid: () => 1000 } }],
  ['native-endpoint-refused', { target: { nativeAddress: () => '0.0.0.0:7233', devTarget: async () => ({}) } }],
  ['native-endpoint-refused', { target: { nativeAddress: () => 'localhost:7233', devTarget: async () => ({}) } }],
  ['native-endpoint-refused', { target: { nativeAddress: () => '10.0.0.5:7233', devTarget: async () => ({}) } }],
  ['dev-target-refused', { target: { nativeAddress: () => '127.0.0.1:7233', devTarget: async () => { throw new Error('prod'); } } }],
  ['dev-target-refused', { target: { nativeAddress: () => '127.0.0.1:7233', devTarget: async () => null } }],
];
for (const [expected, deps] of REFUSALS) {
  test(`admission refusal ${expected} runs no case and acquires nothing`, async () => {
    const f = fakeDeps({ deps });
    const r = await qualify.createQualificationRunner(f.deps).run(INPUT);
    assert.equal(r.verdict, 'REFUSED');
    assert.equal(r.code, expected);
    assert.deepEqual(r.unrun, [...SQL_IDS, ...NATIVE_IDS]);
    assert.ok(r.cases.every((c) => c.status === 'NOT RUN'));
    assert.deepEqual([f.calls.createSql, f.calls.createNative, f.calls.acquireSql, f.calls.acquireNative, f.calls.journalOpen, f.calls.runs.length], [0, 0, 0, 0, 0, 0]);
  });
}

test('all groups pass with fakes: sequential order, per-group fixture released, receipt required (fake-only)', async () => {
  const f = fakeDeps();
  const r = await qualify.createQualificationRunner(f.deps).run(INPUT);
  assert.equal(r.verdict, 'PASS');
  assert.deepEqual(f.calls.runs, [...SQL_IDS, ...NATIVE_IDS]);
  assert.deepEqual([f.calls.acquireSql, f.calls.released, f.calls.acquireNative], [7, 7, 1]);
  assert.ok(r.cases.every((c) => c.status === 'PASS'));
  assert.deepEqual(r.unrun, []);
  assert.ok(f.calls.timers.every((t) => t.cleared), 'every bounded wait cleared its timer');
  assert.equal(JSON.stringify(r).includes(DIR), false, 'result does not echo the custody path');
});

test('case-set mismatch refuses before any acquisition', async () => {
  const f = fakeDeps({ deps: { createSqlCases: () => [{ id: 'migrations-roles', run: async () => {} }] } });
  const r = await qualify.createQualificationRunner(f.deps).run(INPUT);
  assert.equal(r.verdict, 'REFUSED');
  assert.equal(r.code, 'case-set-mismatch');
  assert.equal(f.calls.acquireSql, 0);
});

test('a failing case FAILs with a static code only; message never surfaces', async () => {
  const f = fakeDeps({ runResult: (id) => { if (id === 'composite-budgets') throw Object.assign(new Error('postgres://user:secret@host'), { code: 'money-not-settled-once' }); if (id === 'native-read') throw new Error('postgres://leak'); } });
  const r = await qualify.createQualificationRunner(f.deps).run(INPUT);
  assert.equal(r.verdict, 'FAIL');
  assert.deepEqual(r.cases.find((c) => c.id === 'composite-budgets'), { id: 'composite-budgets', status: 'FAIL', code: 'money-not-settled-once' });
  assert.equal(r.cases.find((c) => c.id === 'native-read').code, 'case-failed');
  assert.equal(JSON.stringify(r).includes('secret'), false);
  assert.equal(JSON.stringify(r).includes('leak'), false);
});

test('ceiling: stops launching groups when remaining ceiling is insufficient; records unrun; no PASS', async () => {
  const f = fakeDeps({ sqlAdvance: 600_000 });
  const r = await qualify.createQualificationRunner(f.deps).run(INPUT);
  assert.deepEqual(f.calls.runs, SQL_IDS.slice(0, 3));
  assert.equal(f.calls.acquireSql, 3);
  assert.equal(f.calls.acquireNative, 0);
  assert.deepEqual(r.unrun, [...SQL_IDS.slice(3), ...NATIVE_IDS]);
  assert.equal(r.verdict, 'NOT RUN');
  assert.equal(r.code, 'ceiling-insufficient');
  assert.notEqual(r.verdict, 'PASS');
});

test('ceiling constants match the contract', () => {
  assert.deepEqual([qualify.SUITE_CEILING_MS, qualify.SQL_GROUP_MS, qualify.NATIVE_RUN_MS, qualify.CLEANUP_RESERVE_MS], [1_800_000, 120_000, 150_000, 60_000]);
  assert.ok(qualify.COMMAND_TIMEOUT_MS <= 60_000);
  assert.equal(qualify.COMMAND_MAX_BUFFER, 1024 * 1024);
});

test('group timeout (fake timer) FAILs the group and still releases', async () => {
  const f = fakeDeps({ runResult: (id) => (id === 'historical-import' ? new Promise(() => {}) : undefined) });
  const pending = qualify.createQualificationRunner(f.deps).run(INPUT);
  for (let i = 0; i < 200 && !f.calls.timers.some((t) => t.ms === 120_000 && !t.cleared); i += 1) await new Promise((res) => setImmediate(res));
  // first SQL group's timer was cleared on completion; the hung one is the live 120s timer
  f.calls.timers.find((t) => t.ms === 120_000 && !t.cleared).fn();
  const r = await pending;
  assert.deepEqual(r.cases.find((c) => c.id === 'historical-import'), { id: 'historical-import', status: 'FAIL', code: 'group-timeout' });
  assert.equal(r.verdict, 'FAIL');
  assert.equal(f.calls.released, 7);
});

test('ambiguous SQL cleanup is never PASS, stops later groups, records the owned resource', async () => {
  const f = fakeDeps({ releaseResult: false });
  const r = await qualify.createQualificationRunner(f.deps).run(INPUT);
  assert.deepEqual(r.cases[0], { id: 'migrations-roles', status: 'FAIL', code: 'cleanup-ambiguous' });
  assert.equal(r.verdict, 'FAIL');
  assert.equal(r.code, 'cleanup-ambiguous');
  assert.deepEqual(f.calls.runs, ['migrations-roles']);
  assert.deepEqual(r.owned, [{ kind: 'sql-fixture', group: 'migrations-roles', state: 'release-unresolved' }]);
  assert.equal(f.calls.acquireNative, 0);
});

test('ambiguous native cleanup downgrades native cases and is never PASS', async () => {
  const f = fakeDeps({ nativeCloseThrows: true });
  const r = await qualify.createQualificationRunner(f.deps).run(INPUT);
  assert.equal(r.verdict, 'FAIL');
  assert.ok(NATIVE_IDS.every((id) => statuses(r)[id] === 'FAIL'));
  assert.equal(r.owned[0].kind, 'native-fixture');
});

test('setup failure records owned unresolved acquire and stops', async () => {
  const f = fakeDeps({ deps: { fixtures: { acquireSql: async () => { throw new Error('docker postgres://x'); }, acquireNative: async () => ({}) } } });
  const r = await qualify.createQualificationRunner(f.deps).run(INPUT);
  assert.equal(r.verdict, 'FAIL');
  assert.equal(r.cases[0].code, 'setup-failed');
  assert.equal(r.owned[0].state, 'acquire-unresolved');
  assert.equal(JSON.stringify(r).includes('postgres://'), false);
});

test('missing or invalid receipt is never PASS even when every case passes', async () => {
  for (const receipt of [undefined, null, { ok: false, records: 3 }, { ok: true, records: 0 }, { ok: true }]) {
    const f = fakeDeps({ receipt });
    const r = await qualify.createQualificationRunner(f.deps).run(INPUT);
    assert.ok(r.cases.every((c) => c.status === 'PASS'));
    assert.equal(r.verdict, 'FAIL');
    assert.equal(r.code, 'receipt-missing');
  }
  const f = fakeDeps({ deps: { openJournal: async () => { throw new Error('x'); } } });
  const r = await qualify.createQualificationRunner(f.deps).run(INPUT);
  assert.equal(r.verdict, 'REFUSED');
  assert.equal(r.code, 'journal-unavailable');
  assert.equal(f.calls.acquireSql, 0);
});

test('main: parser negatives never reach adapters; admission refusals exit 2; success exits 0', async () => {
  const lines = [];
  const f = fakeDeps();
  const touch = new Proxy(f.deps, { get(t, k) { f.calls.proxyReads = (f.calls.proxyReads ?? 0) + 1; return t[k]; } });
  assert.equal(await qualify.main(['--live', '--bogus'], OK_ENV, { ...touch, stdout: (l) => lines.push(l) }), 2);
  assert.equal(await qualify.main(GOOD_ARGS, { PATH: '/usr/bin' }, { ...touch, stdout: (l) => lines.push(l) }), 2);
  assert.equal(await qualify.main(GOOD_ARGS, { ...OK_ENV, PGHOST: 'x' }, { ...touch, stdout: (l) => lines.push(l) }), 2);
  assert.deepEqual([f.calls.createSql, f.calls.acquireSql, f.calls.journalOpen, f.calls.runs.length], [0, 0, 0, 0]);
  assert.equal(lines.some((l) => l.includes(SHA) || l.includes(DIR)), false, 'never echoes arguments');

  const dirty = fakeDeps({ deps: { git: { head: () => SHA, clean: () => false } } });
  assert.equal(await qualify.main(GOOD_ARGS, OK_ENV, { ...dirty.deps, stdout: (l) => lines.push(l) }), 2);
  assert.equal(dirty.calls.runs.length, 0);

  const good = fakeDeps();
  assert.equal(await qualify.main(GOOD_ARGS, OK_ENV, { ...good.deps, stdout: (l) => lines.push(l) }), 0);
  assert.equal(JSON.parse(lines.at(-1)).verdict, 'PASS');

  const bad = fakeDeps({ releaseResult: false });
  assert.equal(await qualify.main(GOOD_ARGS, OK_ENV, { ...bad.deps, stdout: () => {} }), 1);
});

test('command adapter is bounded and sanitized', () => {
  let seen;
  const adapter = qualify.createCommandAdapter((cmd, args, opts) => { seen = opts; return { status: 1, stdout: 'out', stderr: 'postgres://secret' }; });
  const r = adapter('docker', ['x']);
  assert.deepEqual(r, { ok: false, stdout: 'out', stderr: 'command-failed' });
  assert.ok(seen.timeout <= 60_000);
  assert.equal(seen.maxBuffer, 1024 * 1024);
  assert.equal(seen.shell, false);
  assert.deepEqual(qualify.createCommandAdapter(() => { throw new Error('boom'); })('x'), { ok: false, stdout: '', stderr: 'command-failed' });
});
