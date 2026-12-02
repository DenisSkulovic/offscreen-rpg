// IF-E1-16 T04: offline import/composition proof (OPERATOR-QUALIFICATION-CONSTRUCTION 5.2). Provider-free, no live resource.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import * as fixtureDb from './fixture-db.mjs';
import * as sqlCases from './sql-cases.mjs';
import * as nativeCases from './native-cases.mjs';
import * as qualify from './qualify.mjs';
import * as dc from './deadline-control.mjs';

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
  ['managed-client.js', () => cjs('../../../../../packages/foundation/db/dist/src/connection/managed-client.js'), [['createManagedClientRuntime', 'function', 1]]],
  // real signature (options, policy, run, jitter?) -> length 4 (table lists the three required)
  ['execute.js', () => cjs('../../../../../packages/foundation/db/dist/src/transaction/execute.js'), [['executeManagedTransaction', 'function', 4]]],
  ['legacy-facts.js', () => cjs('../../../../../packages/commerce/usage-custody/dist/src/history/legacy-facts.js'), [['createLegacyFactVerifier', 'function', 1], ['digestLegacyRow', 'function', 1], ['resolveLegacyFactLocked', 'function', 3], ['verifyNoLegacyUnresolvedExposure', 'function', 1]]],
  ['legacy-cutover.js', () => cjs('../../../../../packages/commerce/usage-custody/dist/src/history/legacy-cutover.js'), [['planLegacyCutover', 'function', 2]]],
  // real verifyIssuedGrantApproval takes ONE object {grant,binding,route,target,now?} (table shorthand lists its fields)
  ['authority.js', () => cjs('../../../../../packages/commerce/usage-custody/dist/src/authority/authority.js'), [['E1_SOURCE_DIGEST', 'string'], ['computeGrantApprovalHash', 'function', 1], ['verifyIssuedGrantApproval', 'function', 1]]],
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
  ['temporal-runtime test/qualification.mjs', () => esm('../../../../../packages/foundation/temporal-runtime/verification/qualification.mjs'), [['verifyEndpointNamespace', 'function', 2], ['createCustody', 'function']]],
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
  for (const c of sql) {
    assert.deepEqual(c.segments.map((x) => x.id), [...qualify.SQL_SEGMENT_IDS[c.id]], 'frozen segment registry');
    for (const seg of c.segments) await assert.rejects(() => seg.run(undefined), (e) => e.code === 'adapter-missing');
  }
  assert.equal(sql.reduce((n, c) => n + c.segments.length, 0), 25);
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

  const legacyFacts = cjs('../../../../../packages/commerce/usage-custody/dist/src/history/legacy-facts.js');
  const verifier = legacyFacts.createLegacyFactVerifier([]);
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

  const q = await esm('../../../../../packages/foundation/temporal-runtime/verification/qualification.mjs');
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
  assert.deepEqual({ ...qualify.parseQualificationArgs(GOOD_ARGS, OK_ENV) }, { live: true, sourceSha: SHA, custodyDir: DIR, scope: 'all' });
  assert.deepEqual({ ...qualify.parseQualificationArgs(['--custody-dir', DIR, '--live', '--source-sha', SHA], OK_ENV) }, { live: true, sourceSha: SHA, custodyDir: DIR, scope: 'all' });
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

// ---------------------------------------------------------------- scope parsing
test('parser: --scope sql|native|all accepted; invalid, empty, repeated or valueless refuse before admission', () => {
  for (const s of ['sql', 'native', 'all']) assert.equal(qualify.parseQualificationArgs([...GOOD_ARGS, '--scope', s], OK_ENV).scope, s);
  assert.equal(qualify.parseQualificationArgs(GOOD_ARGS, OK_ENV).scope, 'all');
  const p = (a) => code(() => qualify.parseQualificationArgs(a, OK_ENV));
  assert.equal(p([...GOOD_ARGS, '--scope', 'bogus']), 'arguments-refused');
  assert.equal(p([...GOOD_ARGS, '--scope', '']), 'arguments-refused');
  assert.equal(p([...GOOD_ARGS, '--scope', 'sql', '--scope', 'native']), 'arguments-refused');
  assert.equal(p([...GOOD_ARGS, '--scope', 'sql', '--scope', 'sql']), 'arguments-refused');
  assert.equal(p([...GOOD_ARGS, '--scope']), 'arguments-refused');
  assert.equal(p([...GOOD_ARGS, '--scope', '--live']), 'arguments-refused');
  assert.equal(p([...GOOD_ARGS, '--scope', 'SQL']), 'arguments-refused');
});

// ---------------------------------------------------------------- fake clock/timers and private custody dirs
const tmpDirs = [];
function privateDir() { const d = mkdtempSync(join(tmpdir(), 'if-e1-17-')); chmodSync(d, 0o700); tmpDirs.push(d); return d; }
process.on('exit', () => { for (const d of tmpDirs) { try { rmSync(d, { recursive: true, force: true }); } catch { /* best effort */ } } });

/** Fake clock plus timers that fire strictly in due-time order; firing advances the clock to the due time. */
function makeTimers() {
  const clock = { t: 0, now: () => clock.t };
  const timers = [];
  const api = {
    clock, timers,
    timer: { set: (fn, ms) => { const h = { at: clock.t + ms, fn, ms, cleared: false, fired: false, seq: timers.length }; timers.push(h); return h; }, clear: (h) => { h.cleared = true; } },
    pending: () => timers.filter((h) => !h.cleared && !h.fired),
    async fireNext() {
      const p = api.pending().sort((a, b) => a.at - b.at || a.seq - b.seq)[0];
      if (!p) return false;
      p.fired = true; clock.t = Math.max(clock.t, p.at); p.fn();
      return true;
    },
  };
  return api;
}
const flush = async () => { for (let i = 0; i < 25; i += 1) await new Promise((res) => setImmediate(res)); };
/** Lets the runner settle; fires the next pending fake timer only when it is otherwise stalled. */
async function drive(promise, tm, maxSteps = 60) {
  let done = false; let value; let err;
  promise.then((v) => { done = true; value = v; }, (e) => { done = true; err = e; });
  for (let i = 0; i < maxSteps && !done; i += 1) { await flush(); if (done) break; if (!(await tm.fireNext())) await flush(); }
  assert.ok(done, 'runner settled');
  if (err) throw err;
  return value;
}

// ---------------------------------------------------------------- runner with fake adapters (functional: real journal, ordered fake timers)
function fakeDeps(over = {}) {
  const tm = over.tm ?? makeTimers();
  const dir = privateDir();
  const calls = { acquireSql: 0, acquireNative: 0, runs: [], journalOpen: 0, createSql: 0, createNative: 0, released: 0, closed: 0, order: [], destructive: [], journals: [], aborts: [], segRuns: [], priors: [], active: 0, overlap: 0 };
  let jn = 0;
  const mkCase = (id, advance) => Object.freeze({ id, run: async (fx, ctl) => { calls.runs.push(id); calls.order.push(`run:${id}`); tm.clock.t += advance; return over.runResult?.(id, ctl, calls); } });
  // SQL groups are ordered collections of named fixture segments; the first segment carries the group's calls.runs/order entry.
  const mkSqlCase = (id, advance) => Object.freeze({ id, segments: qualify.SQL_SEGMENT_IDS[id].map((segId, i) => Object.freeze({ id: segId, run: async (fx, ctl, prior) => {
    calls.segRuns.push(`${id}/${segId}`); calls.priors.push(prior); calls.overlap = Math.max(calls.overlap, calls.active);
    if (i === 0) { calls.runs.push(id); calls.order.push(`run:${id}`); }
    tm.clock.t += i === qualify.SQL_SEGMENT_IDS[id].length - 1 ? advance : (over.segAdvance ?? 0);
    return over.runResult?.(id, ctl, calls, segId);
  } })) });
  const sqlList = SQL_IDS.map((id) => mkSqlCase(id, over.sqlAdvance ?? 1));
  const natList = NATIVE_IDS.map((id) => mkCase(id, over.nativeAdvance ?? 0));
  const deps = {
    git: { head: () => SHA, clean: () => true },
    fs: { lstat: () => ({ isSymbolicLink: () => false, isDirectory: () => true, uid: 1000, mode: 0o40700 }), uid: () => 1000 },
    target: { nativeAddress: () => '127.0.0.1:7233', devTarget: async () => ({ profile: 'dev' }) },
    clock: tm.clock, timer: tm.timer,
    openJournal: async ({ sourceSha }) => {
      calls.journalOpen += 1;
      const j = fixtureDb.openResourceJournal(dir, `${sourceSha.slice(0, 12)}-${jn += 1}.ndjson`);
      calls.journals.push(j.path);
      return { path: j.path, append: (e) => {
        const r = j.append(e);
        // IF-E1-22: time that passes OUTSIDE any bounded phase (between groups), never inside a case, so no phase deadline is crossed.
        if (e.event === 'group-result' && over.sqlGap && SQL_IDS.includes(e.id)) tm.clock.t += over.sqlGap;
        if (e.event === 'group-start' && over.nativeGap && NATIVE_IDS.includes(e.id)) tm.clock.t += over.nativeGap;
        over.onAppend?.(e, tm);
        return r;
      }, close: () => { const r = j.close(); over.onClose?.(tm); return 'receipt' in over ? over.receipt : r; } };
    },
    createSqlCases: () => { calls.createSql += 1; return sqlList; },
    createNativeCases: () => { calls.createNative += 1; return natList; },
    fixtures: {
      acquireSql: async (adm, ctl) => {
        calls.acquireSql += 1; calls.order.push('acquireSql');
        if (over.acquireSql) return over.acquireSql(adm, ctl, calls);
        ctl.journal.append({ event: 'resource-intent', kind: 'postgres-docker' });
        ctl.journal.append({ event: 'resource-acquired', ownerReceiptId: `c${calls.acquireSql}` });
        calls.active += 1;
        return { q() {}, release: async () => { calls.active -= 1; calls.released += 1; calls.order.push('release'); return over.releaseResult ?? true; } };
      },
      acquireNative: async (adm, ctl) => {
        calls.acquireNative += 1; calls.order.push('acquireNative');
        ctl.journal.append({ event: 'resource-intent', kind: 'temporal-namespace' });
        ctl.journal.append({ event: 'resource-acquired', ownerReceiptId: 'ns-1' });
        const file = `native-custody-fake-${calls.acquireNative}.jsonl`;
        const body = `{"custody":${calls.acquireNative}}\n`;
        writeFileSync(join(dir, file), body, { mode: 0o600 });
        const finalHash = over.nativeCustodyHash ?? createHash('sha256').update(body).digest('hex');
        return { close: async () => { calls.closed += 1; calls.order.push('native-close'); if (over.nativeCloseThrows) throw new Error('x'); }, ...(over.noNativeCustody ? {} : { nativeCustody: () => ({ file, finalHash }) }) };
      },
    },
    ...over.deps,
  };
  return { deps, calls, clock: tm.clock, tm };
}
const INPUT = { live: true, sourceSha: SHA, custodyDir: DIR };
const statuses = (r) => Object.fromEntries(r.cases.map((c) => [c.id, c.status]));
const runWith = (f, input = INPUT) => drive(qualify.createQualificationRunner(f.deps).run(input), f.tm);
const readJournal = (path) => readFileSync(path, 'utf8').trim().split('\n').map((l) => JSON.parse(l));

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

test('run refuses malformed input (including invalid scope) without touching adapters', async () => {
  const { deps, calls } = fakeDeps();
  const runner = qualify.createQualificationRunner(deps);
  for (const bad of [undefined, {}, { ...INPUT, live: false }, { ...INPUT, sourceSha: 'x' }, { ...INPUT, custodyDir: 'rel' }, { ...INPUT, scope: 'bogus' }, { ...INPUT, scope: '' }, { ...INPUT, scope: ['sql'] }]) {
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
    const r = await runWith(f);
    assert.equal(r.verdict, 'REFUSED');
    assert.equal(r.code, expected);
    assert.deepEqual(r.unrun, [...SQL_IDS, ...NATIVE_IDS]);
    assert.ok(r.cases.every((c) => c.status === 'NOT RUN'));
    assert.deepEqual([f.calls.createSql, f.calls.createNative, f.calls.acquireSql, f.calls.acquireNative, f.calls.journalOpen, f.calls.runs.length], [0, 0, 0, 0, 0, 0]);
  });
}

test('all groups pass with fakes and a real journal: order, release per group, correspondence verified', async () => {
  const f = fakeDeps();
  const r = await runWith(f);
  assert.equal(r.verdict, 'PASS');
  assert.equal(r.scope, 'all');
  assert.deepEqual(f.calls.runs, [...SQL_IDS, ...NATIVE_IDS]);
  assert.deepEqual([f.calls.acquireSql, f.calls.released, f.calls.acquireNative, f.calls.closed], [25, 25, 1, 1]);
  assert.equal(f.calls.overlap, 1, 'one active PostgreSQL fixture at a time');
  assert.ok(r.cases.every((c) => c.status === 'PASS'));
  assert.deepEqual(r.unrun, []);
  assert.deepEqual(r.owned, []);
  assert.ok(f.tm.timers.every((t) => t.cleared), 'every bounded wait cleared its timer');
  assert.equal(JSON.stringify(r).includes(DIR), false, 'result does not echo the custody path');
  assert.deepEqual(qualify.verifyJournalCorrespondence(r, r.journal.path), { ok: true, reasons: [] });
  assert.ok(r.journal.records > 10 && /^[0-9a-f]{64}$/.test(r.journal.lastHash));
  // every resource released, one terminal group-result per launched group
  const recs = readJournal(r.journal.path);
  assert.equal(recs.filter((x) => x.event === 'resource-intent').length, recs.filter((x) => x.event === 'resource-released').length);
  assert.equal(recs.filter((x) => x.event === 'group-result').length, 12);
  assert.deepEqual(recs.map((x) => x.seq), recs.map((_, i) => i));
});

test('case-set mismatch refuses before any acquisition', async () => {
  const f = fakeDeps({ deps: { createSqlCases: () => [{ id: 'migrations-roles', run: async () => {} }] } });
  const r = await runWith(f);
  assert.equal(r.verdict, 'REFUSED');
  assert.equal(r.code, 'case-set-mismatch');
  assert.equal(f.calls.acquireSql, 0);
});

test('a failing case FAILs with a static code only; message never surfaces', async () => {
  const f = fakeDeps({ runResult: (id) => { if (id === 'composite-budgets') throw Object.assign(new Error('postgres://user:secret@host'), { code: 'money-not-settled-once' }); } });
  const r = await runWith(f);
  assert.equal(r.verdict, 'FAIL');
  assert.deepEqual(r.cases.find((c) => c.id === 'composite-budgets'), { id: 'composite-budgets', status: 'FAIL', code: 'money-not-settled-once' });
  // a failed SQL group stops further SQL groups and (scope all) every native group
  assert.equal(statuses(r)['reservation-dispatch'], 'NOT RUN');
  assert.equal(statuses(r)['native-direct'], 'NOT RUN');
  assert.equal(JSON.stringify(r).includes('secret'), false);
  // a failed native group stops further native groups (fixture never reused), independently available via --scope native
  const nf = fakeDeps({ runResult: (id) => { if (id === 'native-read') throw new Error('postgres://leak'); } });
  const rn = await runWith(nf, { ...INPUT, scope: 'native' });
  assert.equal(rn.cases.find((c) => c.id === 'native-read').code, 'case-failed');
  assert.equal(statuses(rn)['native-unbound'], 'NOT RUN');
  assert.equal(JSON.stringify(rn).includes('leak'), false);
});

test('ceiling: stops launching SQL groups when remaining ceiling is insufficient; records unrun; no PASS', async () => {
  const f = fakeDeps({ sqlGap: 590_000 });
  const r = await runWith(f);
  assert.deepEqual(f.calls.runs, SQL_IDS.slice(0, 3));
  assert.equal(f.calls.acquireSql, 1 + 2 + 4);
  assert.equal(f.calls.acquireNative, 0);
  assert.deepEqual(r.unrun, [...SQL_IDS.slice(3), ...NATIVE_IDS]);
  assert.equal(r.verdict, 'NOT RUN');
  assert.equal(r.code, 'ceiling-insufficient');
  assert.deepEqual(qualify.verifyJournalCorrespondence(r, r.journal.path).ok, true, 'unrun groups were never launched');
});

test('ceiling: all SQL groups run but native has no remaining time -> every native group NOT RUN, nothing acquired', async () => {
  const f = fakeDeps({ sqlGap: 245_000 });
  const r = await runWith(f);
  assert.equal(f.calls.runs.length, 7);
  assert.equal(f.calls.acquireNative, 0);
  assert.equal(r.verdict, 'NOT RUN');
  assert.deepEqual(r.unrun, NATIVE_IDS);
  assert.notEqual(r.verdict, 'PASS');
});

test('ceiling: native stops between groups when the next group worst case no longer fits; fixture still closed', async () => {
  const f = fakeDeps({ sqlGap: 100_000, nativeGap: 450_000 });
  const r = await runWith(f);
  assert.deepEqual(f.calls.runs, [...SQL_IDS, 'native-direct', 'native-read']);
  assert.deepEqual(r.unrun, ['native-unbound', 'native-replacement-replay', 'native-cancel']);
  assert.equal(f.calls.closed, 1);
  assert.equal(r.verdict, 'NOT RUN');
  assert.equal(r.code, 'ceiling-insufficient');
});

test('ceiling and timing constants match the contract (native-cancel bound is two Runs)', () => {
  assert.deepEqual([qualify.SUITE_CEILING_MS, qualify.SQL_RUN_MS, qualify.NATIVE_RUN_MS, qualify.CLEANUP_RESERVE_MS, qualify.SETTLE_GRACE_MS], [1_800_000, 120_000, 150_000, 60_000, 10_000]);
  assert.deepEqual([qualify.SQL_SETUP_MS, qualify.SQL_RELEASE_MS, qualify.NATIVE_SETUP_MS, qualify.NATIVE_CLOSE_MS], [60_000, 30_000, 90_000, 60_000]);
  assert.equal(qualify.nativeGroupBoundMs('native-cancel'), 300_000);
  assert.equal(qualify.nativeGroupBoundMs('native-direct'), 150_000);
  assert.ok(qualify.COMMAND_TIMEOUT_MS <= 60_000);
  assert.equal(qualify.COMMAND_MAX_BUFFER, 1024 * 1024);
  const worst = 7 * qualify.SQL_GROUP_WORST_MS + qualify.NATIVE_SETUP_MS + 3 * qualify.NATIVE_RUN_MS + 300_000;
  assert.ok(worst > qualify.SUITE_CEILING_MS, 'worst case of all groups combined exceeds the ceiling (expected, not claimed achievable)');
});

// ---------------------------------------------------------------- cooperative cancellation, no overlap
const abortable = (f, id, { obey = true } = {}) => (gid, ctl, calls) => {
  if (gid !== id) return undefined;
  return new Promise((_, reject) => {
    ctl.signal.addEventListener('abort', () => {
      calls.order.push(`abort:${id}`); calls.aborts.push({ id, at: f.tm.clock.t, graceTimerPending: f.tm.pending().some((t) => t.ms === 10_000) });
      if (obey) setImmediate(() => { calls.order.push(`settled:${id}`); reject(Object.assign(new Error('aborted'), { code: 'aborted' })); });
    }, { once: true });
  });
};

test('SQL hanging case that obeys abort: signal aborted at the deadline (ordered timers), settles inside grace, release then no next group', async () => {
  const holder = {};
  const f = fakeDeps({ runResult: (id, ctl, calls) => holder.fn(id, ctl, calls) });
  holder.fn = abortable(f, 'historical-import');
  const r = await runWith(f);
  assert.deepEqual(r.cases.find((c) => c.id === 'historical-import'), { id: 'historical-import', status: 'FAIL', code: 'group-timeout' });
  assert.deepEqual(f.calls.aborts.map((a) => a.id), ['historical-import']);
  const order = f.calls.order;
  assert.ok(order.indexOf('abort:historical-import') < order.indexOf('settled:historical-import'));
  assert.ok(order.indexOf('settled:historical-import') < order.indexOf('release', order.indexOf('run:historical-import')), 'release only after the case settled');
  assert.equal(f.calls.aborts[0].graceTimerPending, false, 'grace timer is armed after the abort, not before');
  const graceTimer = f.tm.timers.find((t) => t.ms === 10_000);
  assert.ok(graceTimer && graceTimer.cleared && !graceTimer.fired, 'settled within grace: grace timer cleared, not fired');
  assert.deepEqual(f.calls.runs.filter((id) => SQL_IDS.includes(id)), ['migrations-roles', 'historical-import'], 'no later SQL group starts after a SQL FAIL (native still runs: held item)');
  assert.equal(r.verdict, 'FAIL');
  assert.equal(f.calls.released, 2);
});

test('SQL case that ignores abort: grace expires, later groups never start (prior-group-unresolved), late settle changes nothing', async () => {
  let resolveLate;
  const f = fakeDeps({ runResult: (id, ctl, calls) => { if (id !== 'historical-import') return undefined; ctl.signal.addEventListener('abort', () => calls.order.push('abort:historical-import')); return new Promise((res) => { resolveLate = res; }); } });
  const r = await runWith(f);
  assert.equal(r.cases.find((c) => c.id === 'historical-import').code, 'group-timeout');
  assert.equal(r.verdict, 'FAIL');
  // the case may still perform effects: NO destructive disposal; the exact owner receipt stays unresolved and the run stops
  assert.equal(r.code, 'cleanup-ambiguous');
  assert.equal(f.calls.released, 1, 'only the settled first group was released; the unsettled segment fixture was not disposed');
  assert.deepEqual(r.owned.map((o) => [o.resourceId, o.ownerReceiptId, o.state]), [['sql/historical-import/historical-import', 'c2', 'unresolved']]);
  assert.equal(f.calls.acquireNative, 0);
  assert.ok(f.tm.timers.some((t) => t.ms === 10_000 && t.fired), 'grace timer fired');
  const before = f.calls.runs.length;
  resolveLate(); await flush();
  assert.equal(f.calls.runs.length, before, 'a late settle never launches another group');
  assert.deepEqual(f.calls.runs, ['migrations-roles', 'historical-import']);
});

test('native hanging group: abort observed, settles, no next native group, fixture closed afterwards, never PASS', async () => {
  const holder = {};
  const f = fakeDeps({ runResult: (id, ctl, calls) => holder.fn(id, ctl, calls) });
  holder.fn = abortable(f, 'native-read');
  const r = await runWith(f);
  const order = f.calls.order;
  assert.ok(order.indexOf('abort:native-read') < order.indexOf('settled:native-read'));
  assert.ok(order.indexOf('settled:native-read') < order.indexOf('native-close'));
  assert.equal(order.includes('run:native-unbound'), false);
  assert.equal(r.cases.find((c) => c.id === 'native-read').code, 'group-timeout');
  assert.deepEqual(r.unrun, ['native-unbound', 'native-replacement-replay', 'native-cancel']);
  assert.notEqual(r.verdict, 'PASS');
  assert.ok(f.tm.timers.find((t) => t.ms === 150_000 && t.fired), 'the 150 s native Run bound is what fired');
});

test('native-cancel bound is two Runs (300 s)', async () => {
  const f = fakeDeps();
  await runWith(f);
  assert.ok(f.tm.timers.some((t) => t.ms === 300_000), 'native-cancel armed a 2x150 s bound');
});

test('ambiguous SQL cleanup is never PASS, stops later groups, records the owned resource', async () => {
  const f = fakeDeps({ releaseResult: false });
  const r = await runWith(f);
  assert.deepEqual(r.cases[0], { id: 'migrations-roles', status: 'FAIL', code: 'cleanup-ambiguous' });
  assert.equal(r.verdict, 'FAIL');
  assert.equal(r.code, 'cleanup-ambiguous');
  assert.deepEqual(f.calls.runs, ['migrations-roles']);
  assert.deepEqual(r.owned, [{ resourceId: 'sql/migrations-roles/roles', kind: 'postgres-docker', group: 'migrations-roles', state: 'unresolved', ownerReceiptId: 'c1' }]);
  assert.equal(f.calls.acquireNative, 0);
  assert.ok(readJournal(r.journal.path).some((x) => x.event === 'resource-unresolved'));
});

test('ambiguous native cleanup downgrades native cases and is never PASS', async () => {
  const f = fakeDeps({ nativeCloseThrows: true });
  const r = await runWith(f);
  assert.equal(r.verdict, 'FAIL');
  assert.ok(NATIVE_IDS.every((id) => statuses(r)[id] === 'FAIL'));
  assert.equal(r.owned[0].kind, 'temporal-namespace');
  assert.equal(r.owned[0].state, 'unresolved');
  assert.equal(r.code, 'cleanup-ambiguous');
});

test('setup failure with an unacknowledged intent is unresolved-intent (reported, never destroyed) and stops', async () => {
  const f = fakeDeps({ acquireSql: async (adm, ctl, calls) => { ctl.journal.append({ event: 'resource-intent', kind: 'postgres-docker' }); calls.destructive.push('never'); calls.destructive.pop(); throw new Error('docker postgres://x'); } });
  const r = await runWith(f);
  assert.equal(r.verdict, 'FAIL');
  assert.equal(r.cases[0].code, 'setup-failed');
  assert.equal(r.owned[0].state, 'unresolved-intent');
  assert.equal(r.owned[0].ownerReceiptId, null);
  assert.deepEqual(f.calls.destructive, []);
  assert.equal(f.calls.released, 0, 'no release/destructive call exists for an unacknowledged intent');
  assert.equal(JSON.stringify(r).includes('postgres://'), false);
  assert.ok(readJournal(r.journal.path).some((x) => x.event === 'unresolved-intent'));
});

test('missing or invalid receipt is never PASS even when every case passes', async () => {
  for (const receipt of [undefined, null, { ok: false, records: 3, lastHash: 'a'.repeat(64) }, { ok: true, records: 0, lastHash: 'a'.repeat(64) }, { ok: true, records: 3 }]) {
    const f = fakeDeps({ receipt });
    const r = await runWith(f);
    assert.ok(r.cases.every((c) => c.status === 'PASS'));
    assert.equal(r.verdict, 'FAIL');
    assert.equal(r.code, 'receipt-missing');
  }
  const f = fakeDeps({ deps: { openJournal: async () => { throw new Error('x'); } } });
  const r = await runWith(f);
  assert.equal(r.verdict, 'REFUSED');
  assert.equal(r.code, 'journal-unavailable');
  assert.equal(f.calls.acquireSql, 0);
});

test('journal append failure is fatal: no group launches, FAIL journal-write-failed', async () => {
  const f = fakeDeps({ deps: { openJournal: async () => ({ path: '/nonexistent/j', append: () => { throw new Error('disk'); }, close: () => ({ ok: false, records: 0, lastHash: '0'.repeat(64) }) }) } });
  const r = await runWith(f);
  assert.equal(r.verdict, 'FAIL');
  assert.equal(r.code, 'journal-write-failed');
  assert.deepEqual([f.calls.acquireSql, f.calls.runs.length], [0, 0]);
});

test('a correspondence failure or throw is never PASS', async () => {
  for (const verifyCorrespondence of [() => ({ ok: false, reasons: ['x'] }), () => { throw new Error('x'); }, () => ({ ok: 'yes' })]) {
    const f = fakeDeps({ deps: { verifyCorrespondence } });
    const r = await runWith(f);
    assert.equal(r.verdict, 'FAIL');
    assert.equal(r.code, 'journal-correspondence-failed');
  }
});

// ---------------------------------------------------------------- scope behavior and PARTIAL
test('scope sql runs the seven SQL groups only and is PARTIAL; scope native runs five native groups only and is PARTIAL; all is PASS', async () => {
  const s = fakeDeps(); const rs = await runWith(s, { ...INPUT, scope: 'sql' });
  assert.deepEqual(s.calls.runs, SQL_IDS);
  assert.equal(s.calls.acquireNative, 0);
  assert.equal(rs.verdict, 'PARTIAL');
  assert.equal(rs.scope, 'sql');
  assert.deepEqual(rs.cases.map((c) => c.id), SQL_IDS);
  assert.deepEqual(rs.unrun, []);
  assert.equal(qualify.verifyJournalCorrespondence(rs, rs.journal.path).ok, true);

  const n = fakeDeps(); const rn = await runWith(n, { ...INPUT, scope: 'native' });
  assert.deepEqual(n.calls.runs, NATIVE_IDS);
  assert.equal(n.calls.acquireSql, 0);
  assert.equal(n.calls.createSql, 0);
  assert.equal(rn.verdict, 'PARTIAL');
  assert.deepEqual(rn.cases.map((c) => c.id), NATIVE_IDS);

  const a = fakeDeps(); const ra = await runWith(a, { ...INPUT, scope: 'all' });
  assert.equal(ra.verdict, 'PASS');
  const d = fakeDeps(); assert.equal((await runWith(d)).scope, 'all');
});

test('a failed scoped run is FAIL, never PARTIAL; PARTIAL is never promoted to PASS (journal scope tamper rejected)', async () => {
  const f = fakeDeps({ runResult: (id) => { if (id === 'historical-import') throw new Error('x'); } });
  const r = await runWith(f, { ...INPUT, scope: 'sql' });
  assert.equal(r.verdict, 'FAIL');
  const ok = fakeDeps(); const rp = await runWith(ok, { ...INPUT, scope: 'sql' });
  assert.equal(rp.verdict, 'PARTIAL');
  assert.notEqual(rp.verdict, 'PASS');
  const promoted = { ...rp, scope: 'all' };
  const v = qualify.verifyJournalCorrespondence(promoted, rp.journal.path);
  assert.equal(v.ok, false);
  assert.ok(v.reasons.includes('scope-mismatch'));
});

test('main exit codes: PASS 0, PARTIAL 3, FAIL 1, NOT RUN 1, REFUSED 2; parser negatives never reach adapters', async () => {
  const lines = [];
  const f = fakeDeps();
  const touch = new Proxy(f.deps, { get(t, k) { f.calls.proxyReads = (f.calls.proxyReads ?? 0) + 1; return t[k]; } });
  assert.equal(await qualify.main(['--live', '--bogus'], OK_ENV, { ...touch, stdout: (l) => lines.push(l) }), 2);
  assert.equal(await qualify.main(GOOD_ARGS, { PATH: '/usr/bin' }, { ...touch, stdout: (l) => lines.push(l) }), 2);
  assert.equal(await qualify.main(GOOD_ARGS, { ...OK_ENV, PGHOST: 'x' }, { ...touch, stdout: (l) => lines.push(l) }), 2);
  assert.equal(await qualify.main([...GOOD_ARGS, '--scope', 'bogus'], OK_ENV, { ...touch, stdout: (l) => lines.push(l) }), 2);
  assert.equal(await qualify.main([...GOOD_ARGS, '--scope', 'sql', '--scope', 'sql'], OK_ENV, { ...touch, stdout: (l) => lines.push(l) }), 2);
  assert.deepEqual([f.calls.createSql, f.calls.acquireSql, f.calls.journalOpen, f.calls.runs.length], [0, 0, 0, 0]);
  assert.equal(lines.some((l) => l.includes(SHA) || l.includes(DIR)), false, 'never echoes arguments');
  const run = (args, fd) => drive(qualify.main(args, OK_ENV, { ...fd.deps, stdout: (l) => lines.push(l) }), fd.tm);

  const dirty = fakeDeps({ deps: { git: { head: () => SHA, clean: () => false } } });
  assert.equal(await run(GOOD_ARGS, dirty), 2);
  assert.equal(dirty.calls.runs.length, 0);
  assert.equal(await run(GOOD_ARGS, fakeDeps()), 0);
  assert.equal(JSON.parse(lines.at(-1)).verdict, 'PASS');
  assert.equal(await run([...GOOD_ARGS, '--scope', 'sql'], fakeDeps()), 3);
  assert.equal(JSON.parse(lines.at(-1)).verdict, 'PARTIAL');
  assert.equal(JSON.parse(lines.at(-1)).scope, 'sql');
  assert.equal(await run([...GOOD_ARGS, '--scope', 'native'], fakeDeps()), 3);
  assert.equal(await run(GOOD_ARGS, fakeDeps({ releaseResult: false })), 1);
  assert.equal(await run(GOOD_ARGS, fakeDeps({ sqlGap: 590_000 })), 1);
  assert.equal(JSON.parse(lines.at(-1)).verdict, 'NOT RUN');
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

// ---------------------------------------------------------------- journal correspondence: every tampering is rejected
function rewriteJournal(src, mutate) {
  const recs = readFileSync(src, 'utf8').trim().split('\n').map((l) => JSON.parse(l));
  const out = mutate(recs) ?? recs;
  let prev = '0'.repeat(64); const lines = [];
  out.forEach((r, i) => { const line = JSON.stringify({ ...r, seq: i, prevHash: prev }); prev = createHash('sha256').update(line).digest('hex'); lines.push(line); });
  const dst = join(dirname(src), `tampered-${createHash('sha256').update(lines.join()).digest('hex').slice(0, 8)}.ndjson`);
  writeFileSync(dst, `${lines.join('\n')}\n`, { mode: 0o600 });
  return dst;
}
test('verifyJournalCorrespondence rejects each tampering with its own reason', async () => {
  const f = fakeDeps(); const r = await runWith(f);
  assert.equal(r.verdict, 'PASS');
  const verify = (mutate) => qualify.verifyJournalCorrespondence(r, rewriteJournal(r.journal.path, mutate));
  const drop = (pred) => (recs) => { const i = recs.findIndex(pred); recs.splice(i, 1); };
  const edit = (pred, fn) => (recs) => { fn(recs.find(pred)); };
  assert.deepEqual(verify(() => undefined), { ok: true, reasons: [] }, 'rechained untouched copy verifies');
  const cases = [
    ['missing group-result', drop((x) => x.event === 'group-result'), 'group-result-missing'],
    ['wrong sourceSha', edit((x) => x.event === 'admitted', (x) => { x.sourceSha = 'b'.repeat(40); }), 'source-sha-mismatch'],
    ['wrong admitted scope', edit((x) => x.event === 'admitted', (x) => { x.scope = 'sql'; }), 'scope-mismatch'],
    ['wrong final scope', edit((x) => x.event === 'final', (x) => { x.scope = 'native'; }), 'final-scope-mismatch'],
    ['final source mismatch', edit((x) => x.event === 'final', (x) => { x.sourceSha = 'c'.repeat(40); }), 'final-source-sha-mismatch'],
    ['unreleased resource', drop((x) => x.event === 'resource-released'), 'resource-unreleased'],
    ['unresolved resource missing from owned[]', edit((x) => x.event === 'resource-released', (x) => { x.event = 'resource-unresolved'; }), 'unresolved-not-in-owned'],
    ['final.unrun mismatch', edit((x) => x.event === 'final', (x) => { x.unrun = ['native-cancel']; }), 'final-unrun-mismatch'],
    ['final.owned mismatch', edit((x) => x.event === 'final', (x) => { x.owned = [{ resourceId: 'sql/x' }]; }), 'final-owned-mismatch'],
    ['group-result status differs from result', edit((x) => x.event === 'group-result', (x) => { x.status = 'FAIL'; }), 'group-result-mismatch'],
    ['final missing', drop((x) => x.event === 'final'), 'final-missing'],
    ['first record not admitted', drop((x) => x.event === 'admitted'), 'first-not-admitted'],
    ['group-result without group-start', drop((x) => x.event === 'group-start'), 'group-result-unlaunched'],
  ];
  for (const [label, mutate, reason] of cases) {
    const v = verify(mutate);
    assert.equal(v.ok, false, label);
    assert.ok(v.reasons.includes(reason), `${label}: ${v.reasons.join(',')}`);
  }
  // an unrun group that was nevertheless launched
  const unrunResult = { ...r, cases: r.cases.map((c) => (c.id === 'native-cancel' ? { id: c.id, status: 'NOT RUN' } : c)) };
  assert.ok(qualify.verifyJournalCorrespondence(unrunResult, r.journal.path).reasons.includes('unrun-group-launched'));
  // chain / structural damage
  const text = readFileSync(r.journal.path, 'utf8');
  const chain = (body) => { const p = join(privateDir(), 'c.ndjson'); writeFileSync(p, body); return qualify.verifyJournalCorrespondence(r, p); };
  assert.deepEqual(chain(text.replace('"scope":"all"', '"scope":"sql"')).reasons, ['journal-chain-broken']);
  assert.deepEqual(chain(text.split('\n').filter((_, i) => i !== 2).join('\n')).reasons, ['journal-chain-broken']);
  assert.deepEqual(chain(text.slice(0, -1)).reasons, ['journal-truncated']);
  assert.deepEqual(chain('').reasons, ['journal-truncated']);
  assert.deepEqual(chain('not json\n').reasons, ['journal-invalid-line']);
  assert.deepEqual(qualify.verifyJournalCorrespondence(r, '/nonexistent/none.ndjson').reasons, ['journal-unreadable']);
});

// ---------------------------------------------------------------- journal and disposal registry (real, offline)
test('real resource journal: exclusive 0600 file, chain, append failure sticky, secrets refused', () => {
  const dir = privateDir();
  const j = fixtureDb.openResourceJournal(dir, 't.ndjson');
  j.append({ event: 'a' }); j.append({ event: 'b' });
  const rc = j.close();
  assert.equal(rc.ok, true); assert.equal(rc.records, 2); assert.match(rc.lastHash, /^[0-9a-f]{64}$/);
  assert.throws(() => fixtureDb.openResourceJournal(dir, 't.ndjson'), (e) => e.code === 'journal-create-failed', 'O_EXCL');
  const k = fixtureDb.openResourceJournal(dir, 'u.ndjson');
  assert.throws(() => k.append({ event: 'x', password: 'p' }), (e) => e.code === 'journal-write-failed');
  assert.throws(() => k.append({ event: 'ok' }), (e) => e.code === 'journal-write-failed', 'failure is sticky');
  assert.equal(k.close().ok, false);
  assert.equal(statSync0600(join(dir, 't.ndjson')), true);
});
const statSync0600 = (p) => (statSync(p).mode & 0o777) === 0o600;

test('disposal registry: reverse order, every result journaled and observed, a failure is sticky', async () => {
  const seen = []; const events = [];
  const reg = fixtureDb.createDisposalRegistry({ journal: { append: (e) => events.push(e) } });
  reg.register('a', 'one', async () => { seen.push('one'); });
  reg.register('b', 'two', async () => { seen.push('two'); throw Object.assign(new Error('x'), { code: 'boom' }); });
  reg.register('c', 'three', async () => { seen.push('three'); });
  const res = await reg.disposeAll();
  assert.deepEqual(seen, ['three', 'two', 'one']);
  assert.deepEqual(res.map((x) => [x.label, x.ok]), [['three', true], ['two', false], ['one', true]]);
  assert.equal(reg.failed, true);
  assert.deepEqual(events.map((e) => e.ok), [true, false, true]);
  assert.equal(reg.pending, 0);
  assert.equal((await reg.disposeAll()).length, 3, 'idempotent: nothing is disposed twice');
  assert.deepEqual(seen, ['three', 'two', 'one']);
});

// ---------------------------------------------------------------- composition: real liveDeps + runner over functional instrumented fakes
// Functional fakes (not throwing doubles): fake command/Docker adapter, fake pg Pool/Client, fake Temporal host/worker/client registrations,
// fake fixture module for the Postgres/Temporal acquisition. They record every call and really return resources. Real: liveDeps wiring,
// runner, journal, disposal registry, harness, fake provider fetch, case-name scans. NOT driven here: real createFixtureDb against Docker
// and real createNativeFixture against Temporal (need live resources).
const srcText = (f) => readFileSync(here(f), 'utf8');
const scan = (src, re) => [...new Set([...src.matchAll(re)].map((m) => m[1]))].sort();

async function composed(over = {}) {
  const tm = over.tm ?? makeTimers();
  const dir = privateDir();
  const log = []; const docker = []; const cmdOpts = []; const custodyRows = []; const probes = { sql: [], native: [] };
  const realFx = await esm('./fixture-db.mjs');
  const realNative = await esm('./native-cases.mjs');
  const cmd = (c, a = [], o) => { cmdOpts.push([c, o]); docker.push([c, ...a]); log.push(`cmd:${c}:${a[0] ?? ''}`); return { ok: true, stdout: '', stderr: '' }; };
  class FakeClient { async query() { return { rows: [] }; } async end() { log.push('client.end'); } }
  class FakePool { constructor(cfg) { this.cfg = cfg; } async end() { log.push('pool.end'); } }
  const workerModule = Object.freeze({ fakeWorkerModule: true });
  let seq = 0;
  const fakeCreateFixtureDb = async (admission, deps) => {
    assert.equal(admission.ok, true); assert.equal(admission.live, true);
    assert.equal(deps.run, cmd, 'liveDeps hands the command adapter through'); assert.equal(deps.Client, FakeClient); assert.equal(deps.Pool, FakePool);
    assert.equal(deps.custodyDir, dir); assert.equal(deps.sourceSha, SHA); assert.equal(typeof deps.createDatabase, 'function'); assert.equal(typeof deps.applyMigrations, 'function');
    assert.ok(deps.signal instanceof AbortSignal, 'the runner abort signal reaches the fixture');
    const cid = `cid-${(seq += 1)}`;
    const journal = deps.journal;
    const registry = deps.registry ?? realFx.createDisposalRegistry({ journal });
    const state = { signal: deps.signal };
    const checkpoint = () => { if (state.signal?.aborted) throw Object.assign(new Error('aborted'), { code: 'aborted' }); };
    journal.append({ event: 'resource-intent', kind: 'postgres-docker', containerName: `name-${cid}` });
    deps.run('docker', ['create', `name-${cid}`]);
    if (over.hangAcquire) await new Promise(() => {});
    if (over.lateAck || over.lateAckSilent) { await new Promise((res) => state.signal.addEventListener('abort', res, { once: true })); }
    if (!over.lateAckSilent) journal.append({ event: 'resource-acquired', ownerReceiptId: cid });
    const track = (kind, label, obj, method) => realFx.trackDisposable(registry, kind, label, obj, method);
    const ctx = Object.freeze({
      owned: Object.freeze({ kind: 'owned-fixture-db', database: 'fixture_db', databaseOid: 7, containerId: cid }), seeded: {}, historicalBefore: {}, prefix: { tags: [], next: 'x' },
      q: async (text) => (/clock_timestamp/.test(text) ? [{ t: new Date(1_900_000_000_000) }] : /inference_paid_lane/.test(text) ? [{ mode: 'closed', stopped: false, revision: 1, a: null }] : []),
      adminClient: track('client', 'admin-observer', new FakeClient(), 'end'),
      adminDatabase: track('managed-database', 'admin', { transaction: async () => {}, close: async () => { log.push('db.close:admin'); } }, 'close'),
      database: (role) => track('managed-database', role, { close: async () => { log.push(`db.close:${role}`); } }, 'close'),
      pool: (role) => track('pool', role, new deps.Pool({ role }), 'end'),
      roleConn: () => ({}), journal, registry, ownerReceiptId: cid, checkpoint,
      attach: ({ signal = null } = {}) => { state.signal = signal; },
      release: async () => { await registry.disposeAll(); deps.run('docker', ['rm', '-f', cid]); journal.append({ event: 'resource-released', containerId: cid, via: 'owner-receipt' }); return true; },
    });
    return ctx;
  };
  const fakeCreateNativeFixture = async (adm) => {
    if (over.nativeDeps) { log.push('namespace.create'); return realNative.createNativeFixture(adm, over.nativeDeps); }
    assert.equal(adm.address, '127.0.0.1:7233'); assert.equal(typeof adm.recordCustody, 'function'); assert.equal(typeof adm.attemptId, 'string');
    assert.ok(adm.registry && typeof adm.registry.register === 'function', 'one shared disposal registry');
    adm.journal.append({ event: 'resource-intent', kind: 'temporal-namespace', plannedName: 'ns-planned' });
    log.push('namespace.create'); adm.recordCustody({ type: 'namespace-admitted' });
    adm.journal.append({ event: 'resource-acquired', ownerReceiptId: 'ns-id-1', kind: 'temporal-namespace' });
    const host = { client: { workflowService: {}, workflow: {} } };
    adm.registry.register('temporal-host', 'host-and-client', async () => { log.push('host.close'); });
    adm.registry.register('temporal-worker', 'fixture-worker', async () => { log.push('worker.stop'); });
    adm.registry.register('owned-runs', 'owned-workflow-runs', async () => { log.push('owned-runs.cleanup'); });
    let closed = false;
    return Object.freeze({
      admission: { id: 'ns-id-1', name: 'ns-planned' }, host, client: host.client, custody: {}, queue: 'if-e1-typed-fixture', owned: [], registry: adm.registry,
      startWorker: async () => ({}), stopWorker: async () => {}, workflowBundle: async () => ({}), checkpoint: () => {}, attach: () => {},
      close: async () => { if (closed) return; closed = true; await adm.registry.disposeAll(); adm.journal.append({ event: 'resource-released', kind: 'temporal-namespace', retained: true }); },
    });
  };
  const fakeInfra = { openCustodyJournal: ({ path }) => { writeFileSync(path, 'custody-rows\n', { mode: 0o600 }); log.push('custody.open'); return { append(row) { custodyRows.push(row); }, close() { log.push('custody.close'); } }; } };
  const seams = {
    cmd,
    lazy: async (rel) => {
      if (rel === './fixture-db.mjs') return { ...realFx, createFixtureDb: fakeCreateFixtureDb };
      if (rel === './native-cases.mjs') return { ...realNative, createNativeFixture: fakeCreateNativeFixture, createNativeCustodyAdapters: async (native) => ({ namespaceId: native.admission.id, namespaceName: native.admission.name, verifyAdmission: async () => ({}), verifyTerminal: async () => null }) };
      if (rel.endsWith('infra/verification/smoke/temporal/qualify.mjs')) return fakeInfra;
      return esm(rel);
    },
    pkg: async (name) => ({
      pg: { default: { Client: FakeClient, Pool: FakePool } },
      '@offscreen/db': { createDatabase: () => ({ close: async () => {} }) },
      '@offscreen/db/migrate': { applyMigrations: async () => {} },
      '@temporalio/worker': workerModule,
    })[name] ?? assert.fail(`unexpected package ${name}`),
  };
  const live = qualify.liveDeps({ live: true, sourceSha: SHA, custodyDir: dir }, OK_ENV, seams);
  const mk = (id, bucket) => Object.freeze({ id, run: async (fx, ctl) => { log.push(`run:${id}`); bucket.push({ id, fx, ctl }); return over.runResult?.(id, fx, ctl); } });
  const mkSql = (id) => Object.freeze({ id, segments: qualify.SQL_SEGMENT_IDS[id].map((seg) => Object.freeze({ id: seg, run: async (fx, ctl) => { log.push(`run:${id}`); probes.sql.push({ id, seg, fx, ctl }); return over.runResult?.(id, fx, ctl); } })) });
  const deps = {
    ...live,
    git: { head: () => SHA, clean: () => true },
    target: { nativeAddress: live.target.nativeAddress, devTarget: async () => ({ profile: 'dev' }) },
    clock: tm.clock, timer: tm.timer,
    createSqlCases: () => SQL_IDS.map((id) => mkSql(id)),
    createNativeCases: () => NATIVE_IDS.map((id) => mk(id, probes.native)),
  };
  const run = (scope = 'all') => drive(qualify.createQualificationRunner(deps).run({ live: true, sourceSha: SHA, custodyDir: dir, scope }), tm, 80);
  return { run, log, docker, cmdOpts, custodyRows, probes, dir, tm, workerModule, FakeClient, FakePool, deps, live };
}
const acknowledged = (path) => new Set(readJournal(path).filter((r) => r.event === 'resource-acquired').map((r) => r.ownerReceiptId));

test('liveDeps composition: real runner over functional fakes PASSes with exact context keys, ordered disposal and owner-receipt cleanup', async () => {
  const seen = {};
  const c = await composed({ runResult: async (id, fx) => {
    if (id !== 'native-direct') return;
    const before = fx.harness.fetchCount();
    const res = await fx.fake.fetch('http://fake.invalid', { body: JSON.stringify({ tools: [] }), method: 'POST' });
    Object.assign(seen, { status: res.status, delta: fx.harness.fetchCount() - before, fakeCount: fx.fake.count(), before });
  } });
  assert.equal(c.deps.fs.uid(), process.getuid?.());
  const r = await c.run('all');
  assert.equal(r.verdict, 'PASS', JSON.stringify({ code: r.code, cases: r.cases.filter((x) => x.status !== 'PASS'), owned: r.owned }));
  assert.equal(r.scope, 'all');
  assert.equal(c.probes.sql.length, 25); assert.equal(c.probes.native.length, 5);
  assert.ok(c.probes.sql.every((p) => p.ctl.signal instanceof AbortSignal && Number.isFinite(p.ctl.deadlineMs)));

  // --- context keys the cases read, enumerated from source text ---
  const nSrc = srcText('./native-cases.mjs'); const sSrc = srcText('./sql-cases.mjs');
  const fx = c.probes.native[0].fx;
  for (const k of ['native', 'sql', 'harness', 'fake', 'workerModule']) assert.ok(k in fx, `native ctx.${k}`);
  assert.equal(fx.workerModule, c.workerModule);
  const nativeFirst = scan(nSrc, /\bctx\.([a-zA-Z]+)/g);
  assert.deepEqual(nativeFirst.filter((k) => !(k in fx)), [], 'every ctx.<name> read by native-cases exists on the composed context');
  for (const [parent, obj] of [['native', fx.native], ['sql', fx.sql], ['fake', fx.fake], ['harness', fx.harness]]) {
    const names = scan(nSrc, new RegExp(`\\bctx\\.${parent}\\.([a-zA-Z]+)`, 'g'));
    assert.deepEqual(names.filter((k) => !(k in obj)), [], `ctx.${parent}.<name> exists`);
  }
  assert.deepEqual(scan(nSrc, /\bfake\.([a-zA-Z]+)/g).filter((k) => typeof fx.fake[k] !== 'function'), []);
  // the SQL context: names read by sql-cases exist on the composed SQL fixture
  const sctx = c.probes.sql[0].fx;
  assert.deepEqual(scan(sSrc, /\bctx\.([a-zA-Z]+)/g).filter((k) => !(k in sctx)), [], 'sql-cases ctx.<name> exist on the SQL fixture context');
  // fake fetch is functional and the harness counts through it
  assert.deepEqual([seen.status, seen.delta, seen.fakeCount], [200, 1, seen.before + 1]);
  assert.equal(fx.native.admission.id, 'ns-id-1');
  assert.equal(typeof fx.checkpoint, 'function');

  // --- disposal order, all observed ---
  const idx = (s, from = 0) => c.log.indexOf(s, from);
  const nStart = idx('namespace.create');
  const seqNative = ['owned-runs.cleanup', 'worker.stop', 'host.close'].map((s) => idx(s, nStart));
  assert.ok(seqNative.every((i) => i > nStart) && seqNative[0] < seqNative[1] && seqNative[1] < seqNative[2], `native disposal order: ${seqNative}`);
  const cClose = idx('custody.close'); const lastRm = c.log.lastIndexOf('cmd:docker:rm');
  assert.ok(seqNative[2] < cClose && cClose < lastRm, 'registry (native then SQL handles), custody journal, then SQL owner-receipt release');
  assert.ok(idx('client.end', nStart) > seqNative[2], 'SQL handles disposed after Temporal handles');
  assert.ok(idx('db.close:admin', nStart) > seqNative[2]);
  const recs = readJournal(r.journal.path);
  const disposed = recs.filter((x) => x.event === 'resource-disposed');
  assert.ok(disposed.length >= 3 + 25 * 2, 'every registered disposal journaled');
  assert.ok(disposed.every((x) => x.ok === true));
  const custody = recs.find((x) => x.event === 'native-custody');
  assert.ok(custody && /^native-custody-/.test(custody.file) && /^[0-9a-f]{64}$/.test(custody.finalHash));

  // --- owner-receipt-only cleanup: every destructive command targets a journaled acknowledged id; none otherwise ---
  const acks = acknowledged(r.journal.path);
  const rms = c.docker.filter((d) => d[1] === 'rm');
  assert.equal(rms.length, 26, '25 SQL fixture segments + the native-scope SQL ledger fixture');
  assert.ok(rms.every((d) => acks.has(d[3])), 'rm only on acknowledged owner receipts');
  assert.equal(new Set(rms.map((d) => d[3])).size, 26);
  assert.equal(c.docker.filter((d) => d[1] === 'create').length, 26);
  assert.equal(qualify.verifyJournalCorrespondence(r, r.journal.path).ok, true);
});

test('liveDeps composition: scope sql composes no Temporal; scope native composes its own SQL ledger; both PARTIAL', async () => {
  const s = await composed(); const rs = await s.run('sql');
  assert.equal(rs.verdict, 'PARTIAL'); assert.equal(s.probes.native.length, 0); assert.equal(s.log.includes('namespace.create'), false);
  const n = await composed(); const rn = await n.run('native');
  assert.equal(rn.verdict, 'PARTIAL'); assert.equal(n.probes.sql.length, 0);
  assert.equal(n.docker.filter((d) => d[1] === 'create').length, 1, 'native acquires its own SQL ledger fixture');
  assert.equal(n.docker.filter((d) => d[1] === 'rm').length, 1);
  assert.ok(n.probes.native.every((p) => p.fx.sql && p.fx.harness));
});

test('liveDeps composition: unacknowledged acquisition that never returns is unresolved-intent and NO destructive call is made', async () => {
  const c = await composed({ hangAcquire: true });
  const r = await c.run('all');
  assert.equal(r.verdict, 'FAIL'); assert.equal(r.cases[0].code, 'group-timeout');
  assert.deepEqual(r.owned.map((o) => [o.resourceId, o.state, o.ownerReceiptId]), [['sql/migrations-roles/roles/postgres', 'unresolved-intent', null]]);
  assert.equal(c.docker.filter((d) => d[1] === 'rm' || d[1] === 'kill' || d[1] === 'stop').length, 0, 'no destructive command for an unacknowledged intent');
  assert.equal(c.docker.some((d) => d[0] !== 'docker' || d[1] !== 'create'), false, 'only the create attempt ran');
  assert.equal(c.probes.sql.length, 0); assert.equal(c.probes.native.length, 0);
  assert.ok(readJournal(r.journal.path).some((x) => x.event === 'unresolved-intent' && x.resourceId === 'sql/migrations-roles/roles/postgres'));
  assert.ok(c.tm.timers.some((t) => t.ms === 60_000 && t.fired) && c.tm.timers.some((t) => t.ms === 10_000 && t.fired), 'setup bound then settle grace, in order');
  assert.equal(qualify.verifyJournalCorrespondence(r, r.journal.path).ok, true, 'explicitly unresolved and reflected in owned[]');
  const hidden = qualify.verifyJournalCorrespondence({ ...r, owned: [] }, r.journal.path);
  assert.equal(hidden.ok, false);
  assert.ok(hidden.reasons.includes('unresolved-not-in-owned'));
});

test('liveDeps composition: acknowledgment journaled inside [D,G) is the single acknowledgment; cleanup reuses that exact ID (no late-acquired alias) via its owner receipt', async () => {
  // IF-E1-22: the former expectation (a late-acquired event for an ack already recorded through the facade) is contradicted by the
  // single-acknowledgment rule; the facade-recorded resource-acquired inside grace is the one lifecycle acknowledgment.
  const c = await composed({ lateAck: true });
  const r = await c.run('sql');
  assert.equal(r.verdict, 'FAIL'); assert.equal(r.cases[0].code, 'group-timeout');
  const recs = readJournal(r.journal.path);
  const acks = recs.filter((x) => x.event === 'resource-acquired' || x.event === 'late-acquired');
  assert.deepEqual(acks.map((x) => [x.event, x.resourceId, x.ownerReceiptId]), [['resource-acquired', 'sql/migrations-roles/roles/postgres', 'cid-1']]);
  const iAck = recs.findIndex((x) => x.event === 'resource-acquired'); const iRel = recs.findIndex((x) => x.event === 'resource-released');
  assert.ok(iAck > 0 && iRel > iAck);
  assert.equal(recs.some((x) => x.event === 'late-acquired'), false);
  assert.deepEqual(c.docker.filter((d) => d[1] === 'rm'), [['docker', 'rm', '-f', 'cid-1']]);
  assert.deepEqual(r.owned, []);
  assert.equal(c.probes.sql.length, 0, 'the case never ran on a late fixture');
  const v = qualify.verifyJournalCorrespondence(r, r.journal.path);
  assert.ok(!v.reasons.includes('resource-lifecycle-invalid') && !v.reasons.includes('resource-unreleased'), v.reasons.join(','));
});

test('liveDeps composition: a genuinely first exact acknowledgment visible only in the late return is journaled late-acquired once and cleaned via its owner receipt', async () => {
  const c = await composed({ lateAckSilent: true });
  const r = await c.run('sql');
  assert.equal(r.verdict, 'FAIL'); assert.equal(r.cases[0].code, 'group-timeout');
  const recs = readJournal(r.journal.path);
  const iLate = recs.findIndex((x) => x.event === 'late-acquired'); const iRel = recs.findIndex((x) => x.event === 'resource-released');
  assert.ok(iLate > 0 && iRel > iLate);
  assert.deepEqual([recs[iLate].resourceId, recs[iLate].ownerReceiptId], ['sql/migrations-roles/roles/postgres', 'cid-1']);
  assert.equal(recs.filter((x) => x.event === 'late-acquired' || x.event === 'resource-acquired').length, 1);
  assert.deepEqual(c.docker.filter((d) => d[1] === 'rm'), [['docker', 'rm', '-f', 'cid-1']]);
  assert.deepEqual(r.owned, []);
  assert.equal(qualify.verifyJournalCorrespondence(r, r.journal.path).reasons.includes('resource-lifecycle-invalid'), false);
});

test('liveDeps composition: a hanging case is aborted (abort observed), the SQL fixture is released, and the next group waits for settlement', async () => {
  const state = { order: [] };
  const c = await composed({ runResult: (id, fx, ctl) => {
    if (id !== 'historical-import') return undefined;
    return new Promise((_, reject) => ctl.signal.addEventListener('abort', () => { state.order.push('abort'); setImmediate(() => { state.order.push('settled'); reject(new Error('x')); }); }, { once: true }));
  } });
  const r = await c.run('sql');
  assert.deepEqual(state.order, ['abort', 'settled']);
  assert.equal(c.probes.sql.map((p) => p.id).join(','), 'migrations-roles,historical-import');
  assert.equal(c.docker.filter((d) => d[1] === 'rm').length, 2, 'both started fixtures released through their receipts');
  assert.equal(r.verdict, 'FAIL');
  assert.ok(c.log.indexOf('run:historical-import') < c.log.lastIndexOf('cmd:docker:rm'));
});

// ---------------------------------------------------------------- real harness / authority / normalizer (offline)
async function stubHarness() {
  const closed = [];
  const ctx = {
    q: async (t) => (/clock_timestamp/.test(t) ? [{ t: new Date() }] : /inference_paid_lane/.test(t) ? [{ mode: 'closed', stopped: false, revision: 1, a: null }] : []),
    owned: { database: 'd', databaseOid: 1 }, checkpoint() {}, adminDatabase: {}, registry: fixtureDb.createDisposalRegistry(),
    database: (role) => ({ close: async () => { closed.push(role); } }),
  };
  const h = await fixtureDb.createSqlHarness({ fetchCounter: { post: async () => {}, count: () => 0 } })(ctx);
  return { h, ctx, closed };
}

test('every h.<name> / ctx.harness.<name> call site in the case sources exists on the real harness', async () => {
  const { h } = await stubHarness();
  const sqlNames = scan(srcText('./sql-cases.mjs'), /\bh\.([a-zA-Z]+)/g);
  const nativeNames = scan(srcText('./native-cases.mjs'), /\bctx\.harness\.([a-zA-Z]+)/g);
  assert.ok(sqlNames.length > 20 && nativeNames.length > 3);
  assert.deepEqual([...sqlNames, ...nativeNames].filter((k) => !(k in h)), []);
  for (const k of ['ports', 'closeOperation', 'attemptCounts']) assert.equal(typeof h[k], 'function', k);
});

test('harness: operation close is distinct from dispose; no duplicate close; the old h.close(...) call shape is gone', async () => {
  const { h, closed, ctx } = await stubHarness();
  assert.equal('close' in h, false, 'no ambiguous close key');
  assert.notEqual(h.closeOperation, h.dispose);
  assert.equal(/\bh\.close\(/.test(srcText('./sql-cases.mjs')) || /\bharness\.close\(/.test(srcText('./native-cases.mjs')), false);
  const fxSrc = srcText('./fixture-db.mjs');
  const apiBlock = fxSrc.slice(fxSrc.indexOf('const api = {'), fxSrc.indexOf('const descriptors = Object.getOwnPropertyDescriptors(api)'));
  assert.equal(/(^|[\s,{])close[,\s:]/.test(apiBlock.replace(/closeOperation|closers/g, '')), false, 'api has no close key');
  // OFFLINE-CHECKABLE PART ONLY: an operation close that fails (needs SQL for the real path) does not dispose the harness.
  await assert.rejects(() => h.closeOperation({ operationId: 'x' }, { reason: 'terminal' }), (e) => e?.code !== 'harness-disposed');
  const ports = await h.ports();
  assert.ok(ports.runtime && ports.operator, 'harness still usable after an operation-close attempt');
  assert.deepEqual(closed, []);
  await h.dispose();
  assert.ok(closed.length >= 1, 'dispose closes the DB handles it created');
  await assert.rejects(() => h.ports(), (e) => e.code === 'harness-disposed');
  await h.dispose();
  assert.equal(ctx.registry.pending, 1, 'registered disposal still pending in the shared registry (memoized dispose is idempotent)');
});

test('real-route authority: passes verifyTrustedRouteDigests, equals inferenceRouteHash, tamper fails', async () => {
  const route = await fixtureDb.buildE1RouteAuthority(Date.now());
  const { inferenceRoute, inferenceRouteHash } = await esm('../../../../../packages/ai/inference/dist/route.js');
  const A = cjs('../../../../../packages/commerce/usage-custody/dist/src/authority/authority.js');
  assert.equal(route.routeHash, inferenceRouteHash);
  assert.equal(route.routeId, inferenceRoute.routeId);
  assert.equal(route.model, inferenceRoute.model);
  assert.equal(route.issuer, inferenceRoute.issuer);
  assert.equal(route.sourceDigest, A.E1_SOURCE_DIGEST);
  assert.equal(A.verifyTrustedRouteDigests(route), true);
  assert.equal(A.verifyTrustedRouteDigests({ ...route, model: 'other/model' }), false);
  assert.equal(A.verifyTrustedRouteDigests({ ...route, executionPolicyDigest: 'f'.repeat(64) }), false);
  assert.equal(A.verifyTrustedRouteDigests({ ...route, sourceDigest: 'f'.repeat(64) }), false);
  assert.deepEqual(route.perAttempt, { requests: '1', input_tokens: '128000', generated_tokens: '1024', microusd: '19815', background_jobs: '0' });
  const synthetic = fixtureDb.deriveSyntheticIssuerRoute(route);
  assert.notEqual(synthetic.issuer, route.issuer);
  assert.notEqual(synthetic.routeId, route.routeId);
});

test('normalized observation: real normalizer output unmodified; digest covers {observation, attemptId, wireHash, transport}', async () => {
  const { normalizeCompletion } = await esm('../../../../../packages/ai/inference/dist/providers/openrouter/normalize.js');
  const { sha256CanonicalJson } = cjs('../../../../../packages/commerce/usage-custody/dist/src/encoding.js');
  for (const [phase, recipe] of [['terminal', 'direct.v1'], ['tool', 'read-then-result.v1'], ['terminal', 'read-then-result.v1']]) {
    const body = fixtureDb.synthesizeCompletionBody({ phase, id: 'gen-fixed', input: 78000, output: 500, charge: 12000 });
    const direct = normalizeCompletion(body, null, phase, recipe);
    const built = await fixtureDb.buildOrdinaryObservation({ phase, recipe, externalId: 'gen-fixed', input: 78000, output: 500, charge: 12000 });
    assert.deepEqual(built, direct, `${phase}/${recipe} equals the real normalizer output`);
    assert.ok(direct && typeof direct === 'object');
    const parts = { attemptId: 'attempt-1', wireHash: 'a'.repeat(64), transport: 'completion' };
    const full = sha256CanonicalJson({ observation: built, ...parts });
    assert.notEqual(full, sha256CanonicalJson(built), 'the old observation-only digest differs from the production formula');
    for (const k of Object.keys(parts)) { const { [k]: _omit, ...rest } = parts; assert.notEqual(full, sha256CanonicalJson({ observation: built, ...rest }), `digest depends on ${k}`); }
  }
  const prod = readFileSync(here('../../../../../packages/commerce/usage-custody/dist/src/settlement/settlement.js'), 'utf8');
  assert.match(prod, /\(0,\s*encoding_js_1\.sha256CanonicalJson\)\(\{\s*observation,\s*attemptId:\s*evidence\.attemptId,\s*wireHash:\s*evidence\.wireHash,\s*transport:\s*evidence\.transport,?\s*\}\)|sha256CanonicalJson\)?\(\{\s*observation,\s*attemptId:\s*evidence\.attemptId,\s*wireHash:\s*evidence\.wireHash,\s*transport:\s*evidence\.transport/);
  assert.match(srcText('./fixture-db.mjs'), /observationDigest: sha256CanonicalJson\(\{ observation: ob, attemptId: a\.attemptId, wireHash: a\.wire\.wireHash, transport: 'completion' \}\)/);
});

// ---------------------------------------------------------------- IF-E1-17 focused: stop after SQL FAIL, journal correspondence, journal failure timing
test('a failed SQL group in scope all stops native launch: native NOT RUN, nothing acquired; scope native still runs', async () => {
  const f = fakeDeps({ runResult: (id) => { if (id === SQL_IDS[1]) throw new Error('boom'); } });
  const r = await runWith(f);
  assert.equal(r.verdict, 'FAIL');
  assert.equal(f.calls.acquireNative, 0);
  assert.deepEqual(r.unrun.filter((id) => NATIVE_IDS.includes(id)), NATIVE_IDS);
  assert.equal(f.calls.runs.some((id) => NATIVE_IDS.includes(id)), false);
  const n = fakeDeps(); const rn = await runWith(n, { ...INPUT, scope: 'native' });
  assert.equal(rn.verdict, 'PARTIAL'); assert.equal(n.calls.acquireNative, 1);
});

test('PASS-path correspondence: receipt count/hash, unique group records, acknowledged identity and native custody file/hash/closure', async () => {
  const f = fakeDeps(); const r = await runWith(f);
  assert.equal(r.verdict, 'PASS');
  const receipt = { records: r.journal.records, lastHash: r.journal.lastHash };
  assert.deepEqual(qualify.verifyJournalCorrespondence(r, r.journal.path, receipt), { ok: true, reasons: [] });
  const reasons = (res, rc) => qualify.verifyJournalCorrespondence(res, r.journal.path, rc).reasons;
  assert.ok(reasons(r, { ...receipt, records: receipt.records + 1 }).includes('receipt-records-mismatch'));
  assert.ok(reasons(r, { ...receipt, lastHash: '1'.repeat(64) }).includes('receipt-hash-mismatch'));
  // acknowledged resource identity: a custody row with a different owner receipt
  const swapped = { ...r, custody: r.custody.map((c, i) => (i === 0 ? { ...c, ownerReceiptId: 'other' } : c)) };
  assert.ok(reasons(swapped, receipt).includes('acknowledged-resource-mismatch'));
  // duplicate group-start
  const dup = rewriteJournal(r.journal.path, (recs) => { const i = recs.findIndex((x) => x.event === 'group-start'); return [...recs.slice(0, i + 1), recs[i], ...recs.slice(i + 1)]; });
  assert.ok(qualify.verifyJournalCorrespondence(r, dup).reasons.includes('group-start-duplicate'));
  // native custody evidence
  const rec = readJournal(r.journal.path).find((x) => x.event === 'native-custody');
  assert.ok(rec && rec.closed === true && /^[0-9a-f]{64}$/.test(rec.finalHash));
  writeFileSync(join(dirname(r.journal.path), rec.file), 'tampered');
  assert.ok(reasons(r, receipt).includes('native-custody-hash-mismatch'));
  rmSync(join(dirname(r.journal.path), rec.file));
  assert.ok(reasons(r, receipt).includes('native-custody-hash-mismatch'));
});

test('a native PASS without custody facts (no nativeCustody) is never PASS', async () => {
  const f = fakeDeps({ noNativeCustody: true }); const r = await runWith(f);
  assert.equal(r.verdict, 'FAIL'); assert.equal(r.code, 'journal-correspondence-failed');
});

test('a journal append failing before acquisition prevents SQL acquisition; after acknowledged acquisition cleanup still runs', async () => {
  // before: the group-start append fails -> the SQL fixture is never acquired
  let n = 0;
  const before = fakeDeps({ deps: { openJournal: async () => ({ path: '/nonexistent/j', append: (e) => { n += 1; if (e.event === 'group-start') throw new Error('disk'); }, close: () => ({ ok: true, records: 1, lastHash: '0'.repeat(64) }) }) } });
  const rb = await runWith(before);
  assert.equal(rb.verdict, 'FAIL'); assert.equal(rb.code, 'journal-write-failed');
  assert.equal(before.calls.acquireSql, 0);
  // after: appends fail once the resource is acknowledged -> release is still invoked and its outcome recorded
  const after = fakeDeps({ deps: { openJournal: async () => { let acked = false; return { path: '/nonexistent/j', append: (e) => { if (acked) throw new Error('disk'); if (e.event === 'resource-acquired') acked = true; }, close: () => ({ ok: false, records: 3, lastHash: '0'.repeat(64) }) }; } } });
  const ra = await runWith(after);
  assert.equal(ra.verdict, 'FAIL'); assert.equal(ra.code, 'journal-write-failed');
  assert.equal(after.calls.acquireSql, 1); assert.equal(after.calls.released, 1);
});

// ---------------------------------------------------------------- IF-E1-17 focused: stable definition ids, lane discipline, legacy exclusion modes
test('stable definition ids: changed definition bumps its version exactly once, unchanged stays byte-identical, no suffix replacement', () => {
  const rolling = { kind: 'rolling', durationSeconds: 3600 };
  const d = (id, limit, version = 1) => ({ id, version, scope: 'platform', metric: 'microusd', limit: String(limit), window: rolling });
  const v1 = [d('plat-money', 100), d('plat-req', 1000)];
  const v2 = fixtureDb.evolveScopeDefinitions(v1, [d('plat-money', 60), d('plat-req', 1000)]);
  assert.deepEqual(v2.map((x) => [x.id, x.version, x.limit]), [['plat-money', 2, '60'], ['plat-req', 1, '1000']]);
  assert.strictEqual(v2[1], v1[1], 'unchanged definition retained byte-identical');
  const v3 = fixtureDb.evolveScopeDefinitions(v2, [d('plat-money', 60), d('plat-req', 1000)]);
  assert.deepEqual(v3.map((x) => x.version), [2, 1], 'republishing identical definitions never bumps');
  const v4 = fixtureDb.evolveScopeDefinitions(v3, [d('plat-money', 20), d('plat-req', 1000)]);
  assert.equal(v4[0].version, 3);
  assert.equal(fixtureDb.evolveScopeDefinitions(null, [d('new', 1)])[0].version, 1);
  const fx = srcText('./fixture-db.mjs'); const sc = srcText('./sql-cases.mjs');
  assert.equal(/freshPlatform|suffix/.test(fx + sc), false, 'fresh-platform suffix mechanism is gone');
});

test('lane discipline: only reserved/unsent/settled attempts may be closed to free the lane; anything else is unresolved', () => {
  assert.equal(fixtureDb.laneDisposition([]), 'release');
  assert.equal(fixtureDb.laneDisposition(['reserved', 'settled', 'unsent']), 'release');
  for (const bad of ['dispatched', 'uncertain']) assert.equal(fixtureDb.laneDisposition(['settled', bad]), 'unresolved');
});

test('legacy exclusion runs both lane modes; the retained historical receipt is never erased and the lane is restored', async () => {
  const lane = { mode: 'new-exclusive', stopped: false, revision: 7, a: { runId: 'r', sourceSha: 's', verifiedEvidenceDigest: 'd' } };
  const writes = [];
  const ctx = {
    q: async (t, p = []) => {
      if (/clock_timestamp/.test(t)) return [{ t: new Date() }];
      if (/^BEGIN|^COMMIT|^ROLLBACK|pg_advisory_xact_lock/.test(t)) { writes.push(t.replace(/\s+/g, ' ').slice(0, 40)); return []; }
      if (/FOR UPDATE/.test(t)) return [{ mode: lane.mode, stopped: lane.stopped, revision: lane.revision }];
      if (/SELECT mode, stopped, revision, activation_receipt/.test(t)) return [{ mode: lane.mode, stopped: lane.stopped, revision: lane.revision, a: lane.a }];
      if (/UPDATE inference_paid_lane/.test(t)) {
        writes.push(t.replace(/\s+/g, ' '));
        assert.equal(p[3], lane.revision, 'exact expected revision'); assert.equal(p[2], lane.revision + 1, 'strictly monotonic revision');
        [lane.mode, lane.stopped, lane.revision] = p;
        return [{ revision: lane.revision }];
      }
      return [];
    },
    owned: { database: 'd', databaseOid: 1 }, checkpoint() {}, adminDatabase: {}, registry: fixtureDb.createDisposalRegistry(), database: () => ({ close: async () => {} }),
  };
  const observed = [];
  const entries = (c, pass) => (async function* () { observed.push({ pass, mode: lane.mode, receipt: lane.a }); yield { id: 'e', refusalOk: true, probesOk: true, category: 'A' }; }());
  const h = await fixtureDb.createSqlHarness({ fetchCounter: { post: async () => {}, count: () => 0 }, legacyExclusionEntries: entries })(ctx);
  for (const pass of ['new-exclusive', 'disabled-retained-receipt']) for await (const r of h.legacyExclusionEntries(pass)) assert.equal(r.id, 'e');
  assert.deepEqual(observed.map((o) => [o.pass, o.mode]), [['new-exclusive', 'new-exclusive'], ['disabled-retained-receipt', 'disabled']]);
  assert.ok(observed.every((o) => o.receipt?.runId === 'r'), 'activation receipt present in both modes');
  assert.equal(writes.some((w) => /activation_receipt/.test(w)), false, 'no write ever touches the activation receipt in either pass');
  assert.deepEqual([lane.mode, lane.stopped, lane.revision, lane.a.runId], ['new-exclusive', false, 9, 'r'], 'lane restored forward-only (7 -> 8 -> 9), receipt intact');
  assert.throws(() => h.legacyExclusionEntries('bogus'), (e) => e.code === 'legacy-exclusion-pass-invalid');
  lane.a = null;
  await assert.rejects(async () => { for await (const r of h.legacyExclusionEntries('disabled-retained-receipt')) void r; }, (e) => e.code === 'activation-receipt-missing' || e.code === 'retained-receipt-lane-invalid');
});

// ---------------------------------------------------------------- IF-E1-17 T06 focused: sequential owned fixture segments
const SEGS = (g) => [...qualify.SQL_SEGMENT_IDS[g]];

test('multi-segment group: sequential fixtures, unique resource identities beneath sql/<group>/<segment>, one public group record, evidence handed forward as plain data', async () => {
  const f = fakeDeps({ runResult: (id, ctl, calls, seg) => ({ seen: `${id}/${seg}` }) });
  const r = await runWith(f);
  assert.equal(r.verdict, 'PASS');
  assert.equal(f.calls.overlap, 1, 'never two active PostgreSQL fixtures');
  assert.deepEqual(f.calls.segRuns.filter((x) => x.startsWith('composite-budgets/')), SEGS('composite-budgets').map((x) => `composite-budgets/${x}`));
  const lastPrior = f.calls.priors[f.calls.segRuns.indexOf('composite-budgets/rolling-retention')];
  assert.deepEqual(Object.keys(lastPrior), ['account-evolution', 'shared-platform', 'scope-and-rollback'].map((x) => x), 'only earlier segments of the SAME group');
  assert.ok(Object.isFrozen(lastPrior), 'evidence is immutable');
  const recs = readJournal(r.journal.path);
  assert.equal(recs.filter((x) => x.event === 'group-start' && x.id === 'composite-budgets').length, 1);
  assert.equal(recs.filter((x) => x.event === 'group-result' && x.id === 'composite-budgets').length, 1);
  assert.deepEqual(recs.filter((x) => x.event === 'segment-result' && x.group === 'composite-budgets').map((x) => x.id), SEGS('composite-budgets'));
  const ids = recs.filter((x) => x.event === 'resource-intent' && /^sql\//.test(x.resourceId)).map((x) => x.resourceId);
  assert.equal(new Set(ids).size, 25);
  assert.ok(ids.every((id) => /^sql\/[a-z-]+\/[a-z-]+$/.test(id)));
  assert.deepEqual(qualify.verifyJournalCorrespondence(r, r.journal.path, { records: r.journal.records, lastHash: r.journal.lastHash }), { ok: true, reasons: [] });
});

test('evidence that is not plain immutable data (functions, handles, class instances) is refused by the runner', () => {
  assert.throws(() => qualify.plainEvidence({ custody: () => 1 }), (e) => e.code === 'evidence-invalid');
  assert.throws(() => qualify.plainEvidence({ client: new (class Client {})() }), (e) => e.code === 'evidence-invalid');
  assert.throws(() => qualify.plainEvidence({ n: Number.NaN }), (e) => e.code === 'evidence-invalid');
  assert.deepEqual(qualify.plainEvidence({ a: [1, 'x', null, { b: true }] }), { a: [1, 'x', null, { b: true }] });
});

test('middle-segment failure: no later segment, group or native acquisition; failed segment is released through its owner receipt', async () => {
  const f = fakeDeps({ runResult: (id, ctl, calls, seg) => { if (id === 'composite-budgets' && seg === 'shared-platform') throw Object.assign(new Error('x'), { code: 'money-not-settled-once' }); } });
  const r = await runWith(f);
  assert.equal(r.verdict, 'FAIL');
  assert.deepEqual(r.cases.find((c) => c.id === 'composite-budgets'), { id: 'composite-budgets', status: 'FAIL', code: 'money-not-settled-once' });
  assert.deepEqual(f.calls.segRuns.filter((x) => x.startsWith('composite-budgets/')), ['composite-budgets/account-evolution', 'composite-budgets/shared-platform']);
  assert.equal(f.calls.acquireSql, 1 + 2 + 2);
  assert.equal(f.calls.released, f.calls.acquireSql, 'every acquired fixture released');
  assert.equal(f.calls.acquireNative, 0);
  assert.equal(qualify.verifyJournalCorrespondence(r, r.journal.path).ok, true);
});

test('cleanup failure of a middle segment is never PASS, records the owned resource and stops', async () => {
  let n = 0;
  const f = fakeDeps({ acquireSql: async (adm, ctl, calls) => {
    calls.acquireSql += 0; n += 1; const id = n;
    ctl.journal.append({ event: 'resource-intent', kind: 'postgres-docker' }); ctl.journal.append({ event: 'resource-acquired', ownerReceiptId: `c${id}` });
    return { release: async () => id !== 5 };
  } });
  const r = await runWith(f);
  assert.equal(r.verdict, 'FAIL'); assert.equal(r.code, 'cleanup-ambiguous');
  assert.deepEqual(r.owned.map((o) => [o.resourceId, o.ownerReceiptId, o.state]), [['sql/composite-budgets/shared-platform', 'c5', 'unresolved']]);
  assert.equal(n, 5);
  assert.equal(r.cases.find((c) => c.id === 'composite-budgets').status, 'FAIL');
});

test('insufficient remaining time between segments: the partially executed group is journaled NOT RUN, never PASS, no later acquisition', async () => {
  const f = fakeDeps({ sqlAdvance: 0, segAdvance: 0, onAppend: (e, tm) => { if (e.event === 'segment-result' && e.id === 'account-evolution') tm.clock.t += 1_700_000; } });
  const r = await runWith(f);
  assert.equal(r.verdict, 'NOT RUN'); assert.equal(r.code, 'ceiling-insufficient');
  const row = r.cases.find((c) => c.id === 'composite-budgets');
  assert.deepEqual(row, { id: 'composite-budgets', status: 'NOT RUN', code: 'ceiling-insufficient' });
  const recs = readJournal(r.journal.path);
  const gr = recs.find((x) => x.event === 'group-result' && x.id === 'composite-budgets');
  assert.deepEqual([gr.status, gr.code, gr.segments], ['NOT RUN', 'ceiling-insufficient', ['account-evolution']]);
  assert.equal(f.calls.segRuns.filter((x) => x.startsWith('composite-budgets/')).length, 1);
  assert.equal(f.calls.acquireNative, 0);
  assert.equal(qualify.verifyJournalCorrespondence(r, r.journal.path).ok, true, 'explicit partial NOT RUN group is corresponded, not rejected');
  assert.equal(qualify.verifyJournalCorrespondence({ ...r, cases: r.cases.map((c) => (c.id === 'composite-budgets' ? { ...c, status: 'PASS', code: undefined } : c)) }, r.journal.path).ok, false, 'cannot be promoted to PASS');
});

test('segment journal failures: before segment-start nothing is acquired; after acknowledgment the owner receipt still cleans up', async () => {
  const f = fakeDeps({ deps: { openJournal: async () => ({ path: '/nonexistent/j', append: (e) => { if (e.event === 'segment-start') throw new Error('disk'); }, close: () => ({ ok: true, records: 1, lastHash: '0'.repeat(64) }) }) } });
  const r = await runWith(f);
  assert.equal(r.verdict, 'FAIL'); assert.equal(r.code, 'journal-write-failed');
  assert.equal(f.calls.acquireSql, 0);
  const g = fakeDeps({ deps: { openJournal: async () => { let acked = 0; return { path: '/nonexistent/j', append: (e) => { if (acked > 0) throw new Error('disk'); if (e.event === 'resource-acquired') acked += 1; }, close: () => ({ ok: false, records: 3, lastHash: '0'.repeat(64) }) }; } } });
  const rg = await runWith(g);
  assert.equal(rg.verdict, 'FAIL'); assert.equal(rg.code, 'journal-write-failed');
  assert.equal(g.calls.acquireSql, 1); assert.equal(g.calls.released, 1, 'cleanup owned by the acknowledged receipt still ran');
  assert.equal(g.calls.runs.length, 1, 'no further group after the failure');
});

test('a registry mismatch in the case set refuses before any acquisition', async () => {
  const f = fakeDeps({ deps: { createSqlCases: () => SQL_IDS.map((id) => ({ id, segments: [{ id: 'only', run: async () => {} }] })) } });
  const r = await runWith(f);
  assert.equal(r.verdict, 'REFUSED'); assert.equal(r.code, 'case-set-mismatch'); assert.equal(f.calls.acquireSql, 0);
});

test('correspondence rejects omitted, repeated, out-of-order and substituted segments, missing acknowledgment, receipt mismatch, duplicate identity and incomplete PASS', async () => {
  const f = fakeDeps(); const r = await runWith(f);
  assert.equal(r.verdict, 'PASS');
  const rc = { records: r.journal.records, lastHash: r.journal.lastHash };
  const reasons = (mutate, res = r) => qualify.verifyJournalCorrespondence(res, rewriteJournal(r.journal.path, mutate)).reasons;
  const idx = (recs, ev, pred) => recs.findIndex((x) => x.event === ev && pred(x));
  const seg = (id) => (x) => x.group === 'composite-budgets' && x.id === id;
  // omitted: remove a whole middle segment
  assert.ok(reasons((recs) => recs.filter((x) => !((x.event === 'segment-start' || x.event === 'segment-result') && seg('shared-platform')(x)))).includes('segment-order-invalid'));
  // repeated
  assert.ok(reasons((recs) => { const i = idx(recs, 'segment-start', seg('account-evolution')); return [...recs.slice(0, i + 1), recs[i], ...recs.slice(i + 1)]; }).includes('segment-repeated'));
  // out of order: swap two segment-start records
  assert.ok(reasons((recs) => { const a = idx(recs, 'segment-start', seg('account-evolution')); const b = idx(recs, 'segment-start', seg('shared-platform')); [recs[a], recs[b]] = [recs[b], recs[a]]; return recs; }).includes('segment-order-invalid'));
  // substituted id
  assert.ok(reasons((recs) => { const a = idx(recs, 'segment-start', seg('scope-and-rollback')); recs[a] = { ...recs[a], id: 'rolling-retention' }; return recs; }).includes('segment-order-invalid'));
  // missing resource acknowledgment for a PASS segment
  assert.ok(reasons((recs) => recs.filter((x) => !(x.event === 'resource-acquired' && x.resourceId === 'sql/composite-budgets/shared-platform'))).includes('segment-resource-unacknowledged'));
  // duplicate acquisition identity
  assert.ok(reasons((recs) => { const i = recs.findIndex((x) => x.event === 'resource-intent' && x.resourceId === 'sql/migrations-roles/roles'); return [...recs.slice(0, i + 1), recs[i], ...recs.slice(i + 1)]; }).includes('duplicate-acquisition-identity'));
  // group PASS with an incomplete segment
  assert.ok(reasons((recs) => { const i = idx(recs, 'segment-result', seg('rolling-retention')); recs[i] = { ...recs[i], status: 'FAIL' }; return recs; }).includes('group-pass-incomplete-segment'));
  // owner receipt mismatch
  assert.ok(qualify.verifyJournalCorrespondence({ ...r, custody: r.custody.map((c) => (c.resourceId === 'sql/composite-budgets/shared-platform' ? { ...c, ownerReceiptId: 'other' } : c)) }, r.journal.path, rc).reasons.includes('acknowledged-resource-mismatch'));
  // overlapping fixtures: a segment starting while the previous fixture is still unreleased
  assert.ok(reasons((recs) => recs.filter((x) => !(x.event === 'resource-released' && x.resourceId === 'sql/composite-budgets/account-evolution'))).includes('segment-overlap'));
});

test('native-cancel: the known Run is closed through the native terminal path before the unknown Run starts; unknown stays last and retains exposure', () => {
  const src = srcText('./native-cases.mjs');
  const known = src.indexOf("known-close-refused"); const unknownBranch = src.indexOf("'unknown-settled'");
  assert.ok(known > 0 && unknownBranch > known, 'known closure precedes the unknown branch');
  assert.ok(/known-reserve-not-released/.test(src) && /known-close-changed-settlement/.test(src) && /known-operation-not-closed/.test(src));
  assert.ok(src.indexOf('known: await cancelCase(ctx, true)') < src.indexOf('unknown: await cancelCase(ctx, false)'), 'unknown cancellation is last');
  assert.ok(/closeOperation\(s, \{ reason: 'terminal' \}\)/.test(src.slice(known - 600, known)), 'the real harness terminal path (no synthetic registry)');
});

test('the historical snapshot census is defined (a missing constant would fail every live fixture at setup)', () => {
  const fx = srcText('./fixture-db.mjs');
  assert.ok(/const LEGACY_SNAPSHOT_TABLES = \[[^\]]*'storyteller_attempt'[^\]]*\];/.test(fx));
});

// ---------------------------------------------------------------- IF-E1-17 source-acceptance corrections (H01-H06)
function fakeOwner(calls, over = {}) {
  const client = { query: async () => ({ rows: [{ oid: 7 }] }), end: async () => {} };
  return {
    planPostgresDockerResource: () => ({ ok: true, plan: { containerName: 'planned-name', credentials: { runtimePassword: 'rp', adminPassword: 'ap' } } }),
    createPostgresDockerResource: async () => ({ ok: true, ownerReceipt: { containerId: 'cid-1' }, resource: { containerId: 'cid-1', host: 'h', port: 1, database: 'd', runtimeRole: 'r', adminRole: 'a', adminObserver: { connectClient: async () => client } } }),
    releasePostgresDockerResource: async () => { calls.release += 1; return { ok: over.releaseOk ?? true }; },
    cleanupPartialPostgresDockerResource: async () => { calls.cleanup += 1; if (over.cleanupThrows) throw new Error('docker'); return { ok: over.cleanupOk ?? true }; },
  };
}
function fixtureDeps(calls, journal, over = {}) {
  return {
    run: () => ({ ok: true }), Client: class {}, Pool: class {}, custodyDir: privateDir(), sourceSha: SHA,
    migrationsDir: join(dirname(fileURLToPath(import.meta.url)), '../../../../../packages/foundation/db/migrations'),
    createDatabase: () => ({ close: async () => {} }), applyMigrations: over.applyMigrations ?? (async () => {}), seedHistorical: async () => ({}),
    journal, resource: fakeOwner(calls, over),
  };
}
const ADM = Object.freeze({ ok: true, live: true });
const failingJournal = (failOn, log = []) => ({ append: (e) => { log.push(e.event); if (failOn.includes(e.event)) throw Object.assign(new Error('disk'), { code: 'journal-write-failed' }); }, log });

test('createFixtureDb (real error path): a journal failure AFTER acknowledged acquisition during setup still performs owner cleanup', async () => {
  for (const failOn of [['prefix-applied'], ['prefix-applied', 'setup-failed', 'resource-released', 'resource-unresolved'], ['full-applied']]) {
    const calls = { release: 0, cleanup: 0 };
    const j = failingJournal(failOn);
    await assert.rejects(() => fixtureDb.createFixtureDb(ADM, fixtureDeps(calls, j)), (e) => e.code === 'journal-write-failed');
    assert.equal(calls.cleanup, 1, `owned cleanup attempted despite journal failure (${failOn.join(',')})`);
  }
  // cleanup that itself throws or fails is reported, never skipped, and the journal failure stays fatal
  for (const over of [{ cleanupThrows: true }, { cleanupOk: false }]) {
    const calls = { release: 0, cleanup: 0 };
    await assert.rejects(() => fixtureDb.createFixtureDb(ADM, fixtureDeps(calls, failingJournal(['prefix-applied']), over)), (e) => e.code === 'journal-write-failed');
    assert.equal(calls.cleanup, 1);
  }
  // acknowledgment append failure itself: the acknowledged owner receipt releases the resource
  const calls = { release: 0, cleanup: 0 };
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, fixtureDeps(calls, failingJournal(['resource-acquired']))), (e) => e.code === 'journal-write-failed');
  assert.equal(calls.release, 1);
  // healthy journal: setup error keeps its own code and the actual disposition is journaled
  const c2 = { release: 0, cleanup: 0 }; const j2 = failingJournal([]);
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, fixtureDeps(c2, j2, { applyMigrations: async () => { throw Object.assign(new Error('m'), { code: 'migration-broke' }); } })), (e) => e.code === 'migration-broke');
  assert.equal(c2.cleanup, 1); assert.ok(j2.log.includes('setup-failed') && j2.log.includes('resource-released'));
  const c3 = { release: 0, cleanup: 0 }; const j3 = failingJournal([]);
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, fixtureDeps(c3, j3, { cleanupOk: false, applyMigrations: async () => { throw new Error('m'); } })));
  assert.ok(j3.log.includes('resource-unresolved'), 'actual (failed) cleanup disposition recorded');
});

test('native case that stays unsettled: the composed fixture is NOT destructively closed; custody retained unresolved and the run stops', async () => {
  const f = fakeDeps({ runResult: (id) => (id === 'native-direct' ? new Promise(() => {}) : undefined) });
  const r = await runWith(f);
  assert.equal(r.verdict, 'FAIL');
  assert.equal(f.calls.closed, 0, 'no destructive native fixture close while the case may still perform effects');
  assert.deepEqual(r.owned.map((o) => [o.resourceId, o.state]), [['native', 'unresolved']]);
  assert.equal(r.cases.find((c) => c.id === 'native-direct').code, 'group-timeout');
  assert.equal(r.cases.find((c) => c.id === 'native-read').status, 'NOT RUN');
  assert.equal(qualify.verifyJournalCorrespondence(r, r.journal.path).ok, true);
  // a settled failing case still closes the fixture (contrast)
  const g = fakeDeps({ runResult: (id) => { if (id === 'native-direct') throw new Error('x'); } });
  await runWith(g); assert.equal(g.calls.closed, 1);
});

test('IF-E1-19: no segment blocker remains; an old blocker value is a non-evidence primitive and a NOT RUN segment row is journal-invalid', async () => {
  assert.equal('SEGMENT_BLOCKERS' in qualify, false);
  assert.equal(qualify.FAILURE_CODES.includes('P01-blocked'), false);
  const q = srcText('./qualify.mjs'); const s = srcText('./sql-cases.mjs'); const f = srcText('./fixture-db.mjs');
  for (const t of [q, s, f]) assert.equal(/P01/.test(t), false, 'no P01 blocker text in runner, cases or fixtures');
  // a stale 'blocker' return key is no longer interpreted: the segment PASSes or FAILs on its own evidence only
  const g = fakeDeps({ runResult: (id, ctl, calls, seg) => (seg === 'roles' ? { blocker: 'P01-blocked' } : undefined) });
  const rg = await runWith(g);
  assert.notEqual(rg.cases[0].code, 'P01-blocked');
  assert.notEqual(rg.cases[0].code, 'blocker-invalid');
  assert.equal(rg.cases[0].status, 'PASS', 'the segment no longer becomes NOT RUN through a returned blocker');
  const r = await runWith(fakeDeps({ runResult: (id, ctl, calls, seg) => ({ fact: seg }) }));
  assert.equal(r.verdict, 'PASS');
  const bad = qualify.verifyJournalCorrespondence(r, rewriteJournal(r.journal.path, (rs) => { const i = rs.findIndex((x) => x.event === 'segment-result' && x.id === 'scope-and-rollback'); rs[i] = { ...rs[i], status: 'NOT RUN', code: 'P01-blocked' }; return rs; }));
  assert.ok(bad.reasons.includes('segment-notrun-code-invalid'), 'a NOT RUN segment row has no legal code');
});

test('canary: unique per harness, present in the exact invalid source response before real normalization, valid metering preserved', async () => {
  const { h } = await stubHarness();
  assert.match(h.canary, /^canary-[0-9a-f-]{36}$/);
  const { h: h2 } = await stubHarness();
  assert.notEqual(h.canary, h2.canary);
  const seen = [];
  const ob = await fixtureDb.buildOrdinaryObservation({ phase: 'terminal', recipe: 'read-then-result.v1', invalidContent: true, canary: h.canary, externalId: 'gen-x-1', onSource: (b) => seen.push(b) });
  assert.equal(seen.length, 1); assert.ok(seen[0].includes(h.canary), 'exact source response contains the canary');
  assert.equal(ob.kind, 'known-invalid', 'the real normalizer still classifies the response as known-invalid');
  assert.equal(JSON.stringify(ob).includes(h.canary), false, 'normalized observation does not carry raw content');
  assert.equal(ob.facts.chargedMicrousd, '12000', 'valid financial metering preserved');
  const valid = await fixtureDb.buildOrdinaryObservation({ phase: 'terminal', recipe: 'read-then-result.v1', canary: h.canary, externalId: 'gen-x-2' });
  assert.equal(valid.kind, 'known-valid');
  assert.deepEqual(h.sourceCanaryProof(), []);
});

test('exact production ABI is asserted, not catch-anything or nonexistent fields', () => {
  const sc = srcText('./sql-cases.mjs'); const fx = srcText('./fixture-db.mjs');
  assert.equal(/value\??\.held|\.held\b/.test(sc), false, 'no nonexistent value.held');
  for (const code of ["'already-pending'", "'invalid-state'", "'receipt-conflict'", "'invalid-binding'", "'unresolved-liability'", "'failed-known-usage'", "'provider-unknown'", "'provider-invalid'"]) assert.ok(sc.includes(code), code);
  assert.equal(/terminal-outcome/.test(sc), false, 'synthetic ineligible-second-round terminal expectation removed');
  assert.equal(/catch \{ \/\* refused: replacement cannot send \*\/ \}/.test(fx), false, 'no catch-anything replacement');
  assert.deepEqual([...qualify.SQL_SEGMENT_IDS['settlement-claims']], ['same-issuer', 'legacy-collision', 'issuer-namespaces', 'settlement-replay', 'reconciliation', 'overrun']);
  const order = (name) => sc.indexOf(`async function ${name}`);
  assert.ok(order('claimsSettlementReplay') > 0 && /await h\.releaseLane\(\);[\s\S]*missingMetering/.test(sc.slice(order('claimsSettlementReplay'), order('claimsReconciliation'))), 'missing metering is last in settlement-replay');
  const rec = sc.slice(order('claimsReconciliation'), order('claimsOverrun'));
  assert.ok(rec.indexOf("'wrong-op-close'") < rec.indexOf('const rc = await one(h)'), 'wrong-operation identity is created and closed FIRST');
  assert.ok(rec.indexOf("code: 'unresolved-liability' });\n  const rcState") > 0 && rec.indexOf('reconcile-setup-not-uncertain') < rec.indexOf("'wrong-operation'"));
  assert.equal(/h\.newScenario|one\(h\)|h\.open/.test(rec.slice(rec.indexOf("reconcile-stop-cleared") - 200)), false, 'no admission after reconciliation');
});

// ---------------------------------------------------------------- IF-E1-18 T05: owned seed, prefix comparison, frozen verifier
const T05 = (() => {
  const { randomUUID } = require_('node:crypto');
  const F = fixtureDb.HISTORICAL_FACT;
  const ids = () => ({ userId: randomUUID(), generationId: randomUUID(), accountId: randomUUID(), runId: randomUUID(), attemptId: randomUUID(), externalId: 'gen-hist-t05', dispatchAtMs: Date.UTC(2026, 10, 29, 12, 0, 0) });
  const rowsOf = (w) => ({
    attempt: { id: w.attemptId, generationId: w.generationId, ownerId: w.userId, accountId: w.accountId, runId: w.runId, storyId: null, purpose: 'writer-mission.v1', state: 'settled',
      requestedModel: F.model, requestedProvider: F.provider, policy: { routeId: F.routeId, version: 'fixture-legacy.v1' }, providerId: w.externalId,
      chargedMicrousd: 400n, promptTokens: F.promptTokens, completionTokens: F.completionTokens, totalTokens: F.totalTokens, dispatchedAt: new Date(w.dispatchAtMs) },
    generation: { id: w.generationId, ownerId: w.userId, kind: 'writer-mission.v1', state: 'succeeded', attemptId: w.attemptId, output: { fixture: 'historical' } },
    operation: { generationId: w.generationId, accountId: w.accountId, runId: w.runId, ownerId: w.userId, state: 'complete', dispatchedRounds: 1, consumedInputTokens: 2000, consumedGeneratedTokens: 166, consumedMicrousd: 400n },
  });
  const { getTableName } = require_('drizzle-orm');
  const fakeDb = (tables) => {
    const tx = { execute: async () => [], select: () => ({ from: (t) => { const r = () => tables()[getTableName(t)] ?? []; const q = { limit: async () => r(), where: () => q }; return q; } }) };
    return { transaction: async (_p, fn) => fn(tx), close: async () => {} };
  };
  // Builds a real createFixtureDb run over fakes: stateful ledger (appended by the 2nd applyMigrations), real typed-row reads through the fake managed DB.
  async function build({ witness, mutate, ledgerAppend = true, failTable = null } = {}) {
    const calls = { release: 0, cleanup: 0 };
    const base = fixtureDeps(calls, failingJournal([]));
    let applied = 0;
    const w = witness ?? ids();
    const rows = rowsOf(w); mutate?.(rows);
    const tables = { storyteller_attempt: [rows.attempt], generation: [rows.generation], storyteller_operation: [rows.operation] };
    const owner = base.resource;
    const client = { query: async (text) => {
      if (/pg_database/.test(text)) return { rows: [{ oid: 7 }] };
      if (failTable && text.includes(failTable)) throw new Error('read failed');
      if (/__drizzle_migrations/.test(text)) return { rows: applied >= 2 || !ledgerAppend ? [{ hash: 'h1', created_at: '1' }, ...(ledgerAppend ? [{ hash: 'h2', created_at: '2' }] : [])] : [{ hash: 'h1', created_at: '1' }] };
      return { rows: [] };
    }, end: async () => {} };
    const created = await owner.createPostgresDockerResource();
    created.resource.adminObserver = { connectClient: async () => client };
    owner.createPostgresDockerResource = async () => created;
    const deps = { ...base, resource: owner, runId: 'run-t05', seedHistorical: async () => w,
      applyMigrations: async () => { applied += 1; }, createDatabase: () => fakeDb(() => tables) };
    return { deps, w, tables };
  }
  return { ids, rowsOf, build, fakeDb };
})();

test('T05 migration prefix: appended ledger tail passes; changed old ledger row, changed legacy row, or no append each fail', () => {
  const t = (n) => ({ r: n });
  const snap = (o = {}) => ({ generation: [t(1)], storyteller_funding: [t(2)], storyteller_run: [t(3)], storyteller_operation: [t(4)], storyteller_attempt: [t(5)], ledger: [{ hash: 'a', created_at: '1' }], ...o });
  assert.deepEqual(fixtureDb.compareHistoricalSnapshots(snap(), snap({ ledger: [{ hash: 'a', created_at: '1' }, { hash: 'b', created_at: '2' }] })), { appended: 1 });
  const code = (b, a) => { try { fixtureDb.compareHistoricalSnapshots(b, a); return 'none'; } catch (e) { return e.code; } };
  assert.equal(code(snap(), snap({ ledger: [{ hash: 'X', created_at: '1' }, { hash: 'b', created_at: '2' }] })), 'migration-ledger-prefix-changed');
  assert.equal(code(snap(), snap()), 'migration-ledger-not-appended', 'whole-ledger equality is not an append');
  assert.equal(code(snap(), snap({ storyteller_attempt: [t(6)], ledger: [{ hash: 'a', created_at: '1' }, { hash: 'b', created_at: '2' }] })), 'historical-rows-changed');
  assert.equal(code(snap(), snap({ ledger: null })), 'snapshot-read-failed');
});

test('T05 failed snapshot read fails (never null) and a row-returning read is required', async () => {
  const good = async () => [];
  await assert.rejects(() => fixtureDb.snapshotLegacyRows(async () => { throw new Error('boom'); }), (e) => e.code === 'snapshot-read-failed');
  await assert.rejects(() => fixtureDb.snapshotLegacyRows(async (text) => (/__drizzle_migrations/.test(text) ? undefined : [])), (e) => e.code === 'snapshot-read-failed');
  assert.equal((await fixtureDb.snapshotLegacyRows(good)).ledger.length, 0);
  const b = await T05.build({ failTable: 'storyteller_run' });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, b.deps), (e) => e.code === 'snapshot-read-failed');
});

test('T05 seed witness verifier: exact rows prove; crossed owner, account, external id, dispatch instant or operation do not', () => {
  const w = T05.ids();
  const bind = { runId: 'r', databaseOid: 7, database: 'd', sourceSha: SHA };
  const v = fixtureDb.createSeedWitnessVerifier(w, bind);
  const dig = 'b'.repeat(64);
  const run = (mut) => { const rows = T05.rowsOf(w); mut?.(rows); return v({ legacyAttemptId: w.attemptId, originalRowDigest: dig, row: rows }); };
  const ok = run();
  assert.equal(ok.kind, 'payable'); assert.equal(ok.evidence.originalRowDigest, dig);
  assert.notEqual(ok.evidence.provenanceDigest, dig, 'independent provenance');
  assert.equal(ok.evidence.externalGenerationId, w.externalId); assert.equal(ok.evidence.dispatchAtMs, w.dispatchAtMs);
  for (const [name, mut] of [
    ['owner', (r) => { r.generation.ownerId = randomUuid(); }], ['account', (r) => { r.attempt.accountId = randomUuid(); }],
    ['external', (r) => { r.attempt.providerId = 'gen-other'; }], ['dispatch', (r) => { r.attempt.dispatchedAt = new Date(w.dispatchAtMs + 1); }],
    ['no-operation', (r) => { r.operation = null; }], ['open-operation', (r) => { r.operation.state = 'open'; }], ['pending-generation', (r) => { r.generation.state = 'pending'; }],
    ['charge', (r) => { r.attempt.chargedMicrousd = 401n; }]]) assert.equal(run(mut).kind, 'unproved', name);
  assert.equal(v({ legacyAttemptId: randomUuid(), originalRowDigest: dig, row: T05.rowsOf(w) }).kind, 'unproved', 'crossed attempt id');
});
function randomUuid() { return require_('node:crypto').randomUUID(); }

test('T05 owned seed: real createFixtureDb freezes the witness for the exact owned object; fake seam without witness yields none', async () => {
  const b = await T05.build();
  const ctx = await fixtureDb.createFixtureDb(ADM, b.deps);
  const verifier = fixtureDb.frozenLegacyVerifierFor(ctx.owned);
  const rows = T05.rowsOf(b.w);
  const { digestLegacyRow } = cjs('../../../../../packages/commerce/usage-custody/dist/src/history/legacy-facts.js');
  assert.equal(verifier({ legacyAttemptId: b.w.attemptId, originalRowDigest: digestLegacyRow(rows), row: rows }).kind, 'payable');
  const tampered = T05.rowsOf(b.w); tampered.attempt.promptTokens += 1;
  assert.equal(verifier({ legacyAttemptId: b.w.attemptId, originalRowDigest: digestLegacyRow(tampered), row: tampered }).kind, 'unproved', 'original row digest bound');
  assert.throws(() => fixtureDb.frozenLegacyVerifierFor({ ...ctx.owned }), (e) => e.code === 'not-owned-fixture', 'a copy of the owned object has no witness');
  assert.notEqual(ctx.historicalBefore.ledger.length, ctx.historicalPrefix.ledger.length);
  const none = await T05.build({ witness: {} });
  const c2 = await fixtureDb.createFixtureDb(ADM, { ...none.deps, seedHistorical: async () => ({}) });
  assert.throws(() => fixtureDb.frozenLegacyVerifierFor(c2.owned), (e) => e.code === 'seed-witness-missing', 'no witness accepted for effects');
});

test('T05 invalid seed witness or crossed row fails setup; unappended migration fails setup', async () => {
  const wrongRow = await T05.build({ mutate: (r) => { r.attempt.providerId = 'gen-other'; } });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, wrongRow.deps), (e) => e.code === 'seed-witness-invalid');
  const foreignOwner = await T05.build({ mutate: (r) => { r.generation.ownerId = 'someone-else'; } });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, foreignOwner.deps), (e) => e.code === 'seed-witness-invalid');
  const noAppend = await T05.build({ ledgerAppend: false });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, noAppend.deps), (e) => e.code === 'migration-ledger-not-appended');
});

test('T05 harness hands the exact frozen verifier to authority after activation; no witness means no positive verifier and planLegacy refuses', async () => {
  const b = await T05.build();
  const ctx = await fixtureDb.createFixtureDb(ADM, b.deps);
  const lane = { mode: 'new-exclusive', stopped: false, revision: 2, a: { fixture: true, runId: ctx.owned.runId, sourceSha: ctx.owned.sourceSha } };
  const live = { ...ctx, q: async (t) => (/clock_timestamp/.test(t) ? [{ t: new Date() }] : /inference_paid_lane/.test(t) ? [lane] : []), database: () => ({ close: async () => {} }) };
  const h = await fixtureDb.createSqlHarness({ fetchCounter: { post: async () => {}, count: () => 0 } })(live);
  const verifier = await h.authorityVerifier('runtime');
  const rows = T05.rowsOf(b.w);
  const { digestLegacyRow } = cjs('../../../../../packages/commerce/usage-custody/dist/src/history/legacy-facts.js');
  assert.equal(verifier({ legacyAttemptId: b.w.attemptId, originalRowDigest: digestLegacyRow(rows), row: rows }).kind, 'payable');
  // a stand-in context whose owned object was never admitted with a witness: unproved, and planLegacy refuses before any effect
  const bare = { ...live, owned: { ...ctx.owned } };
  const h2 = await fixtureDb.createSqlHarness({ fetchCounter: { post: async () => {}, count: () => 0 } })(bare);
  assert.equal((await h2.authorityVerifier('runtime'))({ legacyAttemptId: b.w.attemptId, originalRowDigest: digestLegacyRow(rows), row: rows }).kind, 'unproved');
  await assert.rejects(() => h2.planLegacy(), (e) => e.code === 'not-owned-fixture');
  const c3 = await fixtureDb.createFixtureDb(ADM, { ...(await T05.build({ witness: {} })).deps, seedHistorical: async () => ({}) });
  const h3 = await fixtureDb.createSqlHarness({ fetchCounter: { post: async () => {}, count: () => 0 } })({ ...c3, q: live.q, database: live.database });
  await assert.rejects(() => h3.planLegacy(), (e) => e.code === 'seed-witness-missing');
});

// ---- IF-E1-18 T06: 25th segment (registry, arithmetic, structure and fake-backed case shape; NOT SQL proof) ----
test('IF-E1-18 registry (IF-E1-19: blocker removed): historical-import has two ordered segments, 25 in total, no segment blocker', () => {
  assert.deepEqual([...qualify.SQL_SEGMENT_IDS['historical-import']], ['historical-import', 'history-projection']);
  assert.equal(Object.values(qualify.SQL_SEGMENT_IDS).reduce((n, v) => n + v.length, 0), 25);
  assert.equal(qualify.SEGMENT_BLOCKERS, undefined);
  const cases = sqlCases.createSqlCases({});
  assert.deepEqual(cases.find((c) => c.id === 'historical-import').segments.map((x) => x.id), ['historical-import', 'history-projection']);
});

test('IF-E1-18 threshold arithmetic: history once is exactly 40030; zero would admit at 40029, double would deny at 40030', () => {
  const E = 39630, C = 12000, H = 400;
  assert.equal(H + C + (E - C), 40030);
  assert.ok(E + 0 <= 40029, 'zero-counted history would admit at v2');
  assert.ok(E + H > 40029, 'once-counted history refuses at v2');
  assert.ok(E + H <= 40030, 'once-counted history admits at v3');
  assert.ok(E + 2 * H > 40030, 'double-counted history would deny at v3');
});

test('IF-E1-18 structure: special initialization, v1->v2->v3 sequence, distinct budget id, renamed census', () => {
  const f = srcText('./fixture-db.mjs'); const s = srcText('./sql-cases.mjs');
  assert.ok(f.includes("def(HISTORY_BUDGET_ID, 'platform', 'microusd', cap, 1, { kind: 'rolling', durationSeconds: 259_200 })"));
  assert.ok(f.includes("const HISTORY_BUDGET_ID = 'plat-history-money'") && f.includes('HISTORY_INHERITED_CAP = 100_000'));
  assert.ok(f.includes('{ 2: 40029, 3: 40030 }'));
  assert.ok(f.includes('ensurePlatform(opts.platformCap ?? PLATFORM_HEADROOM_MICROUSD, opts.historyProjection === true)'));
  assert.ok(!f.includes('knownHistoryQuotaCount') && !s.includes('knownHistoryQuotaCount'));
  assert.ok(s.includes('retainedClaimCensus') && s.includes('NOT quota proof'));
  assert.ok(s.includes("['history-projection', historyProjection]"));
  assert.ok(s.includes('resolvePlanWithPlatformSnapshot(s, 2)'));
});

function historyFake(mode = {}) {
  const st = { cap: 40030, opened: false, rows: 'a', pointer: 1, unprovedCalls: [] };
  const ctx = {
    owned: Object.freeze({}), checkpoint() {},
    async q(text, params = []) {
      const t = String(text);
      if (/FROM storyteller_attempt a WHERE a\.state='settled'/.test(t)) return [{ id: 'att', acct: 'acct', run: 'run', gen: 'gen', r: JSON.stringify({ charged_microusd: 400, prompt_tokens: 2000, completion_tokens: 166 }) }];
      if (/::text r FROM storyteller_funding/.test(t)) return [{ r: JSON.stringify({ settled_microusd: 400 }) }];
      if (/::text r FROM storyteller_run/.test(t)) return [{ r: JSON.stringify({ settled_microusd: 400, admitted_attempts: 1 }) }];
      if (/::text r FROM (storyteller_operation|generation|inference_generation_claim)/.test(t)) return [{ r: '{}' }];
      if (/to_jsonb\(x\) r FROM storyteller_(funding|run)/.test(t)) return [{ r: { rows: st.rows } }];
      if (/FROM usage_budget_scope_current x ORDER/.test(t)) return [];
      if (/md5\(/.test(t)) return [{ c: 0, h: st.rows }];
      if (/FROM usage_budget_scope_current WHERE scope='platform'/.test(t)) return [{ revision: 1 }];
      if (/count\(\*\)::int c FROM inference_operation_window/.test(t)) return [{ c: st.opened ? 3 : 0 }];
      if (/count\(\*\)::int c FROM inference_operation WHERE/.test(t)) return [{ c: st.opened ? 1 : 0 }];
      if (/FROM inference_grant_binding/.test(t) || /FROM storyteller_current_owner_grant/.test(t)) return [{ c: 1 }];
      if (/envelope_microusd/.test(t)) return [{ e: '39630' }];
      if (/budget_id=\$2/.test(t)) return [{ a: '12000', p: '0', u: '27630', rel: '0' }];
      if (/metric='microusd' ORDER BY scope/.test(t)) return [{ scope: 'platform', budget_id: 'x', a: '24000', p: '0', u: '0', rel: '0' }];
      if (/reserved_microusd::text r, settled_microusd::text s FROM storyteller_(funding|run)/.test(t)) return [{ r: '0', s: '24000' }];
      if (/SELECT state FROM inference_operation/.test(t)) return [{ state: 'closed' }];
      if (/actual_microusd::text a, pending_microusd::text p/.test(t)) return [{ a: '24000', p: '0', u: '0' }];
      throw new Error(`unexpected query ${t.slice(0, 80)}`);
    },
  };
  const entry = (budgetId, limit, definitionRevision) => ({ scope: 'platform', budgetId, metric: 'microusd', limit, definitionRevision, reservedQuantity: '39630' });
  const h = {
    async newScenario(o) { st.opts = o; return { operationId: 'op', accountId: 'acct', runId: 'run', deadlineMs: 5 }; },
    async scopeState() { return { revision: st.pointer, revisions: ['r1'], snapshot: { definitions: [{ id: 'plat-money', version: 1, limit: '100000' }, { id: 'plat-history-money', version: 1, limit: '40030' }], retired: [] }, effectiveAtMs: 1 }; },
    async submitScopeUnproved(scope, key, args) {
      st.unprovedCalls.push({ scope, key, args, capAtCall: st.cap });
      if (mode.unprovedOk) return { kind: 'ok' };
      if (mode.unprovedWrite) { st.pointer = 2; st.rows = 'changed'; }
      return { kind: 'refused', code: 'invalid-history' };
    },
    async publishHistoryProjectionCap(c) { st.cap = c; return { revision: c === 40029 ? 2 : 3, version: c === 40029 ? 2 : 3, limit: c }; },
    async open() {
      if (st.cap === 40029 && !mode.admitV2) return { kind: 'refused', code: 'insufficient-allowance' };
      if (st.cap === 40029 && mode.admitV2) { st.opened = true; return { kind: 'ok' }; }
      if (mode.refuseV3) return { kind: 'refused', code: 'insufficient-allowance' };
      st.opened = true; return { kind: 'ok' };
    },
    async storedPlanOf() { return { entries: [entry('plat-history-money', '40030', 3), entry('plat-money', '100000', 1)] }; },
    async resolvePlanWithPlatformSnapshot() { return { kind: 'allowed', plan: { entries: [entry('plat-history-money', '40029', 2), entry('plat-money', '100000', 1)] } }; },
    async reserve() { return {}; }, async dispatch() {}, async settle() {},
    async declareSyntheticTerminal() {}, async closeOperation() { return { kind: 'ok' }; },
    async retainedClaimCensus() { return 1; },
  };
  return { ctx, h, st };
}
const runHistory = (f) => sqlCases.createSqlCases({ harness: async () => f.h })
  .find((c) => c.id === 'historical-import').segments.find((x) => x.id === 'history-projection').run(f.ctx, null, {});

test('IF-E1-18 fake-backed case shape: positive path uses the exact special scenario options and returns only primitive facts', async () => {
  const f = historyFake();
  const out = await runHistory(f);
  assert.deepEqual(f.st.opts, { historyProjection: true, platformCap: 40030, accountCap: 50000, accountLimit: 200000, runLimit: 200000 });
  assert.deepEqual(out, { historyV2Limit: 40029, historyV3Limit: 40030, refusedAtV2: true, admittedAtV3: true, plannedEnvelope: 39630, settledTotal: 24000, legacyChargeMicrousd: 400 });
  assert.ok(Object.values(qualify.plainEvidence(out)).every((v) => ['number', 'boolean'].includes(typeof v)));
  assert.deepEqual(Object.keys(qualify.sanitizeFacts(out)), Object.keys(out));
});

test('IF-E1-20 fake-backed protected publication crossing: unproved operator refusal precedes the 40029 publication; missing refusal and post-refusal writes fail', async () => {
  const f = historyFake();
  await runHistory(f);
  assert.equal(f.st.unprovedCalls.length, 1);
  const call = f.st.unprovedCalls[0];
  assert.deepEqual([call.scope, call.key, call.capAtCall], ['platform', 'platform', 40030]);
  assert.deepEqual(call.args.definitions.map((d) => [d.id, d.version, d.limit]), [['plat-money', 1, '100000'], ['plat-history-money', 2, '40029']]);
  assert.deepEqual([call.args.expectedRevision, call.args.revision], [1, 2]);
  await assert.rejects(() => runHistory(historyFake({ unprovedOk: true })), (e) => e.code === 'history-unproved-not-refused');
  await assert.rejects(() => runHistory(historyFake({ unprovedWrite: true })), (e) => e.code === 'history-unproved-scope-changed');
  const g = historyFake();
  const sub = g.h.submitScopeUnproved;
  g.h.submitScopeUnproved = async (...a) => { const r = await sub(...a); g.st.rows = 'changed'; return r; };
  await assert.rejects(() => runHistory(g), (e) => e.code === 'history-unproved-financial-changed');
  const m = srcText('./fixture-db.mjs');
  assert.ok(m.includes("verifyLegacyFact: () => ({ kind: 'unproved' })") && m.includes('submitScopeUnproved'));
});

test('IF-E1-18 fake-backed negatives: v2 admission (zero-counted history), v3 refusal and a changed row on refusal fail the case', async () => {
  await assert.rejects(() => runHistory(historyFake({ admitV2: true })), (e) => e.code === 'history-v2-not-refused');
  await assert.rejects(() => runHistory(historyFake({ refuseV3: true })), (e) => e.code === 'history-v3-not-admitted');
  const f = historyFake();
  const open = f.h.open;
  f.h.open = async () => { const r = await open(); if (f.st.cap === 40029) f.st.rows = 'changed'; return r; };
  await assert.rejects(() => runHistory(f), (e) => e.code === 'history-v2-refusal-rows-changed');
});

// ---- IF-E1-19 T03: retirement discriminator (registry, structure, arithmetic and fake-backed case shape; NOT SQL proof) ----
test('IF-E1-19 structure: the case is inside scope-and-rollback, 25 segments kept, absolute cutoff helper beside the unchanged elapsed helper', () => {
  const s = srcText('./sql-cases.mjs'); const f = srcText('./fixture-db.mjs');
  assert.equal(Object.values(qualify.SQL_SEGMENT_IDS).reduce((n, v) => n + v.length, 0), 25);
  assert.deepEqual([...qualify.SQL_SEGMENT_IDS['composite-budgets']], ['account-evolution', 'shared-platform', 'scope-and-rollback', 'rolling-retention']);
  const body = s.slice(s.indexOf('async function compositeScopeAndRollback'), s.indexOf('// ---- IF-E1-19 T03'));
  assert.ok(body.indexOf('retirementIntegrity(ctx, h)') > body.indexOf("rollback-windows") && body.indexOf('retirementIntegrity(ctx, h)') < body.indexOf("window: { kind: 'fixed' }"), 'before the fixed-window retention scenario, after rollback');
  assert.ok(body.includes('...retirement') && !body.includes('blocker'));
  assert.ok(f.includes('pollDbClockAtOrAfter') && f.includes('const pollDbClockPast = async (s, ms, maxMs) => {'));
  assert.ok(f.includes("maxWaitMs > 20_000") && f.includes('perfNow() - t0 >= maxWaitMs') && f.includes('await sleep(250)'));
  assert.ok(s.includes('dispatchAtMs + RETIRE_MS') && s.includes('pollDbClockAtOrAfter(cutoffMs, 20_000)') && s.includes('(await h.dbNow()) >= cutoffMs'));
  assert.ok(f.includes('scopeRetired.get(key)'), 'prior markers are maintained by every fixture publication');
});

test('IF-E1-19 arithmetic: 15s rolling window, equality excludes, cutoff is original dispatch plus duration (not elapsed since a poll start)', () => {
  const d = 1_700_000_000_123; const cutoff = d + 15_000;
  const containsDispatch = (now) => d > now - 15_000; // window-semantics.ts rolling: cutoffMs = now - duration, strictly after
  assert.equal(containsDispatch(cutoff - 1), true); assert.equal(containsDispatch(cutoff), false); assert.equal(containsDispatch(cutoff + 1), false);
  assert.ok(Number.isSafeInteger(cutoff));
});

test('IF-E1-19 pollDbClockAtOrAfter: absolute DB cutoff, equality counts, bounded by monotonic elapsed budget, invalid input rejected', async () => {
  const mk = async (nowSeq, perf) => {
    let i = 0; const sleeps = [];
    const ctx = { q: async (t) => (/clock_timestamp/.test(t) ? [{ t: new Date(nowSeq[Math.min(i++, nowSeq.length - 1)]) }] : /inference_paid_lane/.test(t) ? [{ mode: 'closed', stopped: false, revision: 1, a: null }] : []), owned: { database: 'd', databaseOid: 1 }, checkpoint() {}, adminDatabase: {}, registry: fixtureDb.createDisposalRegistry(), database: () => ({ close: async () => {} }) };
    const h = await fixtureDb.createSqlHarness({ fetchCounter: { post: async () => {}, count: () => 0 }, sleep: async (ms) => { sleeps.push(ms); }, performanceNow: perf })(ctx);
    i = 0; // harness construction may read the clock; the sequence starts at the first poll
    return { h, sleeps };
  };
  assert.equal(await (await mk([1000], () => 0)).h.pollDbClockAtOrAfter(1000, 20_000), true, 'equality at the cutoff is reached');
  const a = await mk([990, 999, 1000], () => 0);
  assert.equal(await a.h.pollDbClockAtOrAfter(1000, 20_000), true); assert.deepEqual(a.sleeps, [250, 250]);
  let t = 0; const b = await mk([1], () => (t += 10_000));
  assert.equal(await b.h.pollDbClockAtOrAfter(1_000_000, 20_000), false, 'budget exhausted -> false, the case fails');
  const c = await mk([1], () => 0);
  for (const bad of [[1.5, 100], [-1, 100], [Number.MAX_SAFE_INTEGER + 2, 100], [5, 20_001], [5, -1], [5, 1.5]]) await assert.rejects(() => c.h.pollDbClockAtOrAfter(...bad), (e) => /^db-cutoff/.test(e.code), String(bad));
});

// In-memory operator model: the production rules the case relies on (T01 transition rules, T02 lane-wide gate, per-definition expiry). A case that
// merely survives a lenient model proves nothing, so each `mode` weakens exactly one rule and the case must then FAIL with a specific code.
function retireFake(mode = '') {
  const st = { clock: 1_700_000_000_000, scopes: new Map(), ops: new Map(), settled: new Map(), mode, n: 0, accountOf: new Map() };
  const J = (x) => JSON.stringify(sortKeys(x));
  const sortKeys = (v) => (Array.isArray(v) ? v.map(sortKeys) : v && typeof v === 'object' ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sortKeys(v[k])])) : v);
  const tick = () => { st.clock += 1; return st.clock; };
  const put = (scope, key, definitions, retired, stamp) => { const k = `${scope}|${key}`; const cur = st.scopes.get(k); const revision = (cur?.revision ?? 0) + 1; const snapshot = { schemaVersion: 1, scope, scopeKey: key, revision, definitions, retired }; const rows = [...(cur?.revisions ?? []), JSON.stringify({ revision, snapshot, effective_at: tick() })]; st.scopes.set(k, { revision, revisions: rows, snapshot, effectiveAtMs: stamp ?? st.clock }); };
  put('platform', 'platform', ['plat-money', 'plat-req'].map((id) => ({ id, version: 1, scope: 'platform', metric: id === 'plat-money' ? 'microusd' : 'requests', limit: '1000000', window: { kind: 'rolling', durationSeconds: 86400 } })), []);
  const sem = (d) => J({ scope: d.scope, metric: d.metric, window: d.window });
  const openAnywhere = (acct) => [...st.ops.values()].some((o) => o.state === 'open' && (acct === undefined || o.account === acct));
  const operator = (scope, key, { definitions, retired = [], expectedRevision, revision }) => {
    const ih = { kind: 'refused', code: 'invalid-history' }; const ul = { kind: 'refused', code: 'unresolved-liability' };
    const cur = st.scopes.get(`${scope}|${key}`) ?? null;
    if ((cur?.revision ?? null) !== expectedRevision || revision !== (expectedRevision ?? 0) + 1) return { kind: 'refused', code: 'conflict' };
    if (!cur && retired.length) return ih;
    const pd = cur?.snapshot.definitions ?? []; const pr = cur?.snapshot.retired ?? [];
    for (const p of pr) { const c = retired.find((r) => r.definition.id === p.definition.id); if (!c || definitions.some((d) => d.id === p.definition.id) || c.retiredAt !== p.retiredAt || J(c.definition) !== J(p.definition)) return ih; }
    const fresh = [];
    for (const p of pd) {
      const n = definitions.find((d) => d.id === p.id);
      if (n) {
        if (retired.some((r) => r.definition.id === p.id)) return ih;
        if (n.version === p.version) { if (J(n) !== J(p)) return ih; continue; }
        if (n.version !== p.version + 1 || n.limit === p.limit || J({ ...p, version: 0, limit: '' }) !== J({ ...n, version: 0, limit: '' })) return ih;
        continue;
      }
      const m = retired.find((r) => r.definition.id === p.id);
      if (!m || pr.some((x) => x.definition.id === p.id) || J(m.definition) !== J(p)) return ih;
      if (scope === 'platform' && mode !== 'allowPlatform') return ih;
      fresh.push(p);
    }
    for (const r of retired) if (!pr.some((x) => x.definition.id === r.definition.id) && !pd.some((d) => d.id === r.definition.id)) return ih;
    const cands = [...fresh];
    for (const d of definitions.filter((x) => !pd.some((p) => p.id === x.id))) {
      if (pr.some((p) => p.definition.id === d.id)) return ih;
      if (mode !== 'noAliasGuard' && fresh.some((x) => sem(x) === sem(d))) return ih;
      for (const p of pr) if (sem(p.definition) === sem(d)) cands.push(p.definition);
    }
    if (cands.length) {
      if (mode === 'scopeLocalGuard' ? openAnywhere(key) : openAnywhere()) return ul;
      if (mode !== 'noExpiry') for (const [, o] of st.ops) if (o.account === key && o.dispatchAt !== undefined && st.clock < o.dispatchAt + 15_000) return ul;
    }
    const stamped = fresh.map((d) => ({ definition: d, retiredAt: mode === 'keepClient' ? retired.find((r) => r.definition.id === d.id).retiredAt : new Date(tick()).toISOString() }));
    const next = [...pr, ...stamped];
    put(scope, key, definitions, next, st.clock);
    if (mode === 'writeOnRefusal') { /* unused */ }
    return { kind: 'ok', value: { revision: revision, ...(stamped.length ? { retired: stamped } : {}) } };
  };
  const q = async (text, p = []) => {
    const t = String(text);
    let m;
    if (/to_jsonb\(x\) r FROM storyteller_(funding|run)/.test(t)) return [{ r: { id: p[0], settled: st.settled.get(st.accountOf.get(p[0]) ?? p[0]) ?? 0 } }];
    if (/FROM usage_budget_scope_current x ORDER/.test(t)) return [...st.scopes].map(([k, v]) => ({ r: `${k}:${v.revision}` }));
    if (/FROM usage_budget_scope_revision x\) q/.test(t)) return [{ c: [...st.scopes.values()].reduce((a, v) => a + v.revisions.length, 0), h: [...st.scopes.values()].map((v) => v.revisions.join(',')).join('|') }];
    if (m = /FROM (inference_\w+) x\) q/.exec(t)) return [{ c: st.ops.size, h: JSON.stringify([...st.ops]) + st.settled.size + [...st.settled.values()].join() }];
    if (/FROM inference_operation WHERE account_id=\$1/.test(t)) return [{ c: [...st.ops.values()].filter((o) => o.account === p[0]).length }];
    if (/reserved_microusd::text r, settled_microusd::text s FROM storyteller_(funding|run)/.test(t)) return [{ r: '0', s: String(st.settled.get(st.accountOf.get(p[0]) ?? p[0]) ?? 0) }];
    if (/metric='microusd' ORDER BY scope, budget_id/.test(t)) { const o = st.ops.get(p[0]); return o?.settled ? [{ scope: 'account', budget_id: 'acct-money', a: '12000', p: '0', u: '0', rel: '0' }, { scope: 'platform', budget_id: 'plat-money', a: '12000', p: '0', u: '0', rel: '0' }] : []; }
    if (/state IN \('open','held','uncertain'\)/.test(t)) return [{ c: [...st.ops.values()].filter((o) => o.state === 'open').length }];
    if (/sum\(pending_quantity\)/.test(t)) return [{ p: '0', u: '0' }];
    if (/SELECT state FROM inference_operation WHERE id/.test(t)) return [{ state: st.ops.get(p[0])?.state }];
    if (/extract\(epoch from dispatch_at\)/.test(t)) { const o = st.ops.get(p[0]); return o?.dispatchAt === undefined ? [] : [{ ms: String(o.dispatchAt) }]; }
    if (/budget_id='acct-money-r'/.test(t)) return [{ c: st.ops.get(p[0])?.ids.includes('acct-money-r') ? 1 : 0 }];
    throw new Error(`unexpected query ${t.slice(0, 90)}`);
  };
  const ctx = { q, checkpoint() {} };
  const h = {
    async releaseLane() { for (const o of st.ops.values()) if (o.state === 'open') o.state = 'closed'; },
    async newScenario(o = {}) {
      const base = o.share; const account = base?.accountId ?? `acct-${++st.n}`; const s = { accountId: account, runId: `run-${account}`, operationId: `op-${++st.n}` };
      st.accountOf.set(s.runId, account);
      if (!base) put('account', account, [{ id: 'acct-money', version: 1, scope: 'account', metric: 'microusd', limit: String(o.accountCap ?? 50000), window: o.window ?? { kind: 'rolling', durationSeconds: 86400 } }], []);
      return s;
    },
    async scopeState(scope, key) { const c = st.scopes.get(`${scope}|${key}`); return c ? { revision: c.revision, revisions: [...c.revisions], snapshot: structuredClone(c.snapshot), effectiveAtMs: c.effectiveAtMs } : { revision: null, revisions: [], snapshot: null, effectiveAtMs: null }; },
    async submitScope(scope, key, o) { const c = st.scopes.get(`${scope}|${key}`); const exp = o.expectedRevision === undefined ? (c?.revision ?? null) : o.expectedRevision; return operator(scope, key, { ...o, expectedRevision: exp, revision: o.revision ?? (exp ?? 0) + 1 }); },
    async open(s) { st.ops.set(s.operationId, { account: s.accountId, state: 'open', ids: st.scopes.get(`account|${s.accountId}`).snapshot.definitions.map((d) => d.id) }); return { kind: 'ok' }; },
    async reserve(s) { return { s }; }, async dispatch(s) { st.ops.get(s.operationId).dispatchAt = tick(); },
    async settle(s) { st.ops.get(s.operationId).settled = true; st.settled.set(s.accountId, (st.settled.get(s.accountId) ?? 0) + 12000); },
    async declareSyntheticTerminal() {}, async closeOperation(s) { st.ops.get(s.operationId).state = 'closed'; return { kind: 'ok' }; },
    async dbNow() { return tick(); },
    async pollDbClockAtOrAfter(cutoff) { if (mode === 'pollFalse') return false; st.clock = Math.max(st.clock, cutoff + 3); return true; },
  };
  return { ctx, h, st };
}
const runRetire = (f) => sqlCases.retirementIntegrity(f.ctx, f.h);

test('IF-E1-19 fake-backed case shape: the full retirement sequence passes the model and returns only primitive facts without any blocker', async () => {
  const f = retireFake();
  const out = await runRetire(f);
  assert.deepEqual(out, { retiredIdProof: 'database-proven', foreignOpenRefused: true, platformRetirementRefused: true, settledCurrentRefused: true, absoluteExpiryRetired: true, oldChargeMicrousd: 12000, priorMarkerPermanent: true, equivalentGlobalRefused: true, replacementPublished: true, limitOnlyWhileActive: true });
  assert.equal('blocker' in out, false);
  assert.ok(Object.values(qualify.plainEvidence(out)).every((v) => ['string', 'number', 'boolean'].includes(typeof v)));
  assert.deepEqual(Object.keys(qualify.sanitizeFacts(out)), Object.keys(out));
  const a = [...f.st.scopes].find(([k]) => k.startsWith('account|acct-1'))[1];
  assert.equal(a.snapshot.retired.length, 1, 'exactly one permanent marker survives replacement and limit-only revision');
  assert.deepEqual(a.snapshot.definitions.map((d) => [d.id, d.version, d.limit]), [['acct-money-r', 2, '140000']]);
  assert.notEqual(a.snapshot.retired[0].retiredAt, '2000-01-01T00:00:00.000Z');
});

test('IF-E1-19 fake-backed discriminators: each weakened rule fails the case with its own precise code', async () => {
  const expect = {
    scopeLocalGuard: 'retire-foreign-open-refusal',
    allowPlatform: 'retire-platform-refusal',
    noExpiry: 'retire-in-window-refusal',
    noAliasGuard: 'retire-same-revision-equivalent',
    keepClient: 'retire-client-timestamp-kept',
    pollFalse: 'retire-cutoff-not-reached',
  };
  for (const [mode, code] of Object.entries(expect)) {
    await assert.rejects(() => runRetire(retireFake(mode)), (e) => e.code === code || (mode === 'scopeLocalGuard' && e.code === code), `${mode} -> ${code}`);
  }
});

test('IF-E1-19 fake-backed negatives: a refusal that also writes (pointer or revision row moved) fails the unchanged-state assertion', async () => {
  const f = retireFake();
  const submit = f.h.submitScope;
  f.h.submitScope = async (scope, key, o) => { const r = await submit(scope, key, o); if (r.kind === 'refused' && r.code === 'unresolved-liability') f.st.scopes.get(`${scope}|${key}`).revisions.push('extra'); return r; };
  await assert.rejects(() => runRetire(f), (e) => e.code === 'retire-foreign-open-refusal-changed-state');
});

test('IF-E1-19 fake-backed timing: a refusal observed after the real clock crossed the cutoff is a timing failure, never a PASS', async () => {
  const f = retireFake();
  const submit = f.h.submitScope; let late = false;
  f.h.submitScope = async (scope, key, o) => { const r = await submit(scope, key, o); if (r.code === 'unresolved-liability' && [...f.st.ops.values()].some((x) => x.settled)) { late = true; f.st.clock += 20_000; } return r; };
  await assert.rejects(() => runRetire(f), (e) => e.code === 'retire-timing-window-crossed-after');
  assert.ok(late);
});

// ---------------------------------------------------------------- IF-E1-21 T03: exact fixture grants and role discriminators (offline; SQL NOT RUN)
const T03 = (() => {
  const rpw = 'RT-PW-MARKER-xyzzy'; const opw = 'OP-PW-MARKER-plugh';
  const metrics = ['requests', 'input_tokens', 'generated_tokens', 'background_jobs', 'microusd'];
  const per = (p) => metrics.map((m) => `${p}_${m}`);
  // Independently enumerated from OPERATOR-QUALIFICATION-CONSTRUCTION 1.1 (not derived from fixture-db constants).
  const FULL_READ = [
    'inference_paid_lane', 'inference_operation', 'inference_attempt', 'inference_operation_window', 'inference_usage_allocation',
    'inference_generation_claim', 'inference_grant_binding', 'usage_budget_scope_current', 'usage_budget_scope_revision',
    'storyteller_funding', 'storyteller_run', 'storyteller_operation', 'storyteller_attempt', 'storyteller_usage_allocation',
    'storyteller_current_platform_policy', 'storyteller_current_owner_grant', 'generation',
  ];
  const UPDATE = {
    storyteller_funding: ['reserved_microusd', 'settled_microusd', 'stopped'],
    storyteller_run: ['reserved_microusd', 'settled_microusd', 'admitted_attempts'],
    inference_paid_lane: ['stopped', 'revision', 'updated_at'],
    inference_operation: ['state', 'revision', 'updated_at', 'admitted_attempts', 'dispatched_rounds', ...per('unallocated'), ...per('pending'), ...per('actual'), 'close_receipt', 'close_hash', 'closed_at'],
    inference_attempt: ['state', 'revision', 'updated_at', ...per('actual'), 'dispatch_at', 'settled_at', 'dispatch_receipt', 'dispatch_hash', 'receipt', 'receipt_hash', 'result', 'result_hash', 'partial_evidence', 'conflict_evidence', 'outcome', 'failure_code'],
    inference_operation_window: ['unallocated_quantity', 'pending_quantity', 'actual_quantity', 'released_quantity', 'revision'],
    inference_usage_allocation: ['actual_quantity', 'state', 'dispatch_at', 'settled_at'],
  };
  const INSERT = {
    if_e1_runtime: ['inference_operation', 'inference_attempt', 'inference_operation_window', 'inference_usage_allocation', 'inference_generation_claim'],
    if_e1_operator: ['usage_budget_scope_revision', 'usage_budget_scope_current', 'inference_grant_binding'],
  };
  const matrix = (role) => {
    const m = [];
    for (const t of FULL_READ) m.push(`SELECT|${t}|`);
    m.push('SELECT|story|id,owner_id', 'SELECT|user|id');
    for (const [t, cols] of Object.entries(UPDATE)) m.push(`UPDATE|${t}|${cols.join(',')}`);
    for (const t of INSERT[role]) m.push(`INSERT|${t}|`);
    if (role === 'if_e1_operator') m.push('UPDATE|usage_budget_scope_current|revision');
    return m.sort();
  };
  const parse = (stmts) => {
    const byRole = { if_e1_runtime: [], if_e1_operator: [] }; const rest = [];
    for (const s of stmts) {
      const m = /^GRANT (SELECT|INSERT|UPDATE)(?: \(([^)]*)\))? ON "public"\."([a-z_]+)" TO "(if_e1_[a-z]+)"$/.exec(s);
      if (m) byRole[m[4]].push(`${m[1]}|${m[3]}|${m[2] === undefined ? '' : m[2].split(', ').map((c) => c.replace(/^"|"$/g, '')).join(',')}`);
      else rest.push(s);
    }
    for (const r of Object.keys(byRole)) byRole[r].sort();
    return { byRole, rest };
  };
  const gen = () => fixtureDb.buildRoleGrantStatements({ database: 'd1', runtimePassword: rpw, operatorPassword: opw });
  return { rpw, opw, matrix, parse, gen, FULL_READ, UPDATE };
})();

test('IF-E1-21 T03: generated GRANTs equal the independently enumerated matrix per role (exact counts, identities, columns)', () => {
  const { byRole, rest } = T03.parse(T03.gen());
  for (const role of ['if_e1_runtime', 'if_e1_operator']) {
    assert.deepEqual(byRole[role], T03.matrix(role), `${role} matrix`);
  }
  assert.equal(T03.FULL_READ.length, 17);
  // 17 full reads + 2 identity column SELECTs + 7 mutable UPDATE sets + inserts (+ operator pointer)
  assert.equal(byRole.if_e1_runtime.length, 17 + 2 + 7 + 5);
  assert.equal(byRole.if_e1_operator.length, 17 + 2 + 7 + 3 + 1);
  for (const role of ['if_e1_runtime', 'if_e1_operator']) {
    const r = byRole[role];
    assert.equal(r.filter((x) => x === 'SELECT|story|' || x === 'SELECT|user|').length, 0, 'no table-level identity SELECT');
    assert.equal(r.filter((x) => /^SELECT\|(story|user)\|/.test(x)).length, 2);
    assert.equal(r.filter((x) => x.startsWith('DELETE') || x.startsWith('TRUNCATE')).length, 0);
  }
  assert.ok(byRole.if_e1_runtime.includes('UPDATE|usage_budget_scope_current|revision') === false, 'pointer UPDATE is operator-only');
  // everything that is not a table/column GRANT is exactly the role creation, PUBLIC revokes, connect and schema usage
  assert.equal(rest.length, 2 + 3 + 2 * 2);
  assert.deepEqual(rest.filter((s) => s.startsWith('CREATE ROLE')).map((s) => s.slice(0, 20)), ['CREATE ROLE "if_e1_r', 'CREATE ROLE "if_e1_o']);
  assert.deepEqual(rest.filter((s) => !s.startsWith('CREATE ROLE')), [
    'REVOKE ALL ON DATABASE "d1" FROM PUBLIC', 'REVOKE CREATE ON SCHEMA public FROM PUBLIC', 'REVOKE ALL ON ALL TABLES IN SCHEMA public FROM PUBLIC',
    'GRANT CONNECT ON DATABASE "d1" TO "if_e1_runtime"', 'GRANT USAGE ON SCHEMA public TO "if_e1_runtime"',
    'GRANT CONNECT ON DATABASE "d1" TO "if_e1_operator"', 'GRANT USAGE ON SCHEMA public TO "if_e1_operator"',
  ]);
});

test('IF-E1-21 T03: no grant option, no broad rights, no PUBLIC grant, schema-qualified relations, passwords only in role creation', () => {
  const stmts = T03.gen();
  const grants = stmts.filter((s) => s.startsWith('GRANT') && !/^GRANT (CONNECT|USAGE) /.test(s));
  assert.ok(grants.length > 0 && grants.every((s) => / ON "public"\."[a-z_]+" TO "if_e1_(runtime|operator)"$/.test(s)), 'every relation grant is public-qualified to a fixture role');
  assert.equal(stmts.some((s) => /GRANT OPTION|ADMIN OPTION|\bALL\b.*TO|TO PUBLIC|\bDELETE\b|TRUNCATE|REFERENCES|TRIGGER|MAINTAIN|ALL TABLES IN SCHEMA public TO/.test(s) && !/^REVOKE/.test(s)), false);
  assert.equal(stmts.some((s) => /ON "(story|user)" /.test(s) || /ON "[a-z_]+" TO/.test(s)), false, 'no unqualified relation');
  const leaking = stmts.filter((s) => s.includes(T03.rpw) || s.includes(T03.opw));
  assert.equal(leaking.length, 2);
  assert.ok(leaking.every((s) => s.startsWith('CREATE ROLE ')));
  assert.equal(T03.parse(stmts).rest.some((s) => /NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS NOINHERIT$/.test(s)), true);
});

// fake-backed actual migrationsRoles case shape
const T03CASE = (() => {
  const REQ = ['inference_paid_lane', 'inference_operation', 'inference_attempt', 'inference_operation_window', 'inference_usage_allocation', 'inference_generation_claim', 'inference_grant_binding', 'usage_budget_scope_current', 'usage_budget_scope_revision'];
  const NEG = [
    { id: 'rt-name', grant: 'GRANT SELECT ("name") ON "public"."user" TO "if_e1_runtime"', undo: 'REVOKE SELECT ("name") ON "public"."user" FROM "if_e1_runtime"', port: 'runtime' },
    { id: 'op-grant-option', grant: 'GRANT SELECT ("id") ON "public"."user" TO "if_e1_operator" WITH GRANT OPTION', undo: 'REVOKE GRANT OPTION FOR SELECT ("id") ON "public"."user" FROM "if_e1_operator"', port: 'operator' },
    { id: 'rt-member', grant: 'GRANT "if_e1_runtime" TO "verify_runtime"', undo: 'REVOKE "if_e1_runtime" FROM "verify_runtime"', port: 'runtime' },
  ];
  const IDENT = { story: ['id', 'owner_id', 'title'], user: ['id', 'name', 'email'] };
  const build = async (o = {}) => {
    const active = new Set(); const writes = []; const calls = [];
    const q = async (text, p = []) => {
      const t = text.replace(/\s+/g, ' ');
      const neg = NEG.find((n) => n.grant === t || n.undo === t);
      if (/^(GRANT|REVOKE) /.test(t)) {
        writes.push(t);
        if (!neg) throw new Error('unexpected-write');
        if (neg.grant === t) active.add(neg.id);
        else { if (o.undoThrows === neg.id) throw new Error('undo-failed'); if (o.undoNoop !== neg.id) active.delete(neg.id); }
        return [];
      }
      if (/information_schema\.tables/.test(t)) return REQ.map((table_name) => ({ table_name }));
      if (/information_schema\.columns/.test(t)) return ['a', 'b', 'c'].map((c) => ({ table_name: 'inference_x', column_name: c, data_type: 'bytea' }));
      if (/pg_constraint/.test(t)) return [{ conname: 'state_check', contype: 'c' }, { conname: 'fk', contype: 'f' }];
      if (/FROM inference_paid_lane WHERE id='primary'/.test(t)) return [{ mode: 'disabled', stopped: true, activation_receipt: null }];
      if (/to_jsonb|drizzle/.test(t)) return [];
      if (/FROM pg_roles/.test(t)) return [{ rolname: 'if_e1_runtime', rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false, rolbypassrls: false }, { rolname: 'if_e1_operator', rolsuper: false, rolcreaterole: false, rolcreatedb: false, rolreplication: false, rolbypassrls: false }];
      if (/pg_auth_members/.test(t)) return [{ c: 0 }];
      if (/'DELETE'\) d/.test(t)) return [{ d: false, t: false, u: false }];
      if (/'usage_budget_scope_current','revision','UPDATE'/.test(t)) return [{ x: p[0] === 'if_e1_operator' }];
      if (/has_column_privilege\(\$1,'inference_paid_lane'/.test(t) || /'inference_grant_binding','UPDATE'/.test(t)) return [{ x: false }];
      if (/storyteller_current_owner_grant/.test(t)) return [{ x: false, y: false }];
      if (/has_table_privilege\('public'/.test(t)) return [{ x: false }];
      if (/FROM pg_class c JOIN pg_namespace n ON n.oid=c.relnamespace WHERE n.nspname='public' AND c.relname = ANY/.test(t)) return [{ c: 2 }];
      if (/has_table_privilege\(\$1::name,\$2::text/.test(t)) return [{ x: o.identityTableSelect === true }];
      if (/FROM pg_attribute WHERE attrelid/.test(t)) return IDENT[p[0].split('.')[1].replace(/"/g, '')].map((a) => ({ a }));
      if (/has_column_privilege\(\$1::name/.test(t)) { const tbl = p[1].split('.')[1].replace(/"/g, ''); return [{ x: (tbl === 'story' ? ['id', 'owner_id'] : ['id']).includes(p[2]) || o.extraColumn === p[2] }]; }
      if (/aclexplode/.test(t)) { calls.push('acl'); return [{ c: o.publicAcl ? 1 : 0 }]; }
      throw new Error(`unhandled-query:${t.slice(0, 60)}`);
    };
    const ref = (code) => ({ kind: 'refused', code });
    const portFor = (role) => ({
      inspectOperation: async (id) => {
        calls.push(`inspect:${role}:${id}`);
        if (o.neverRefuse && active.size > 0) return ref('invalid-binding');
        if (NEG.some((n) => n.port === role && active.has(n.id))) return ref('not-authorized');
        return o.baselineOk ? { kind: 'ok', value: {} } : ref('invalid-binding');
      },
      ...(role === 'runtime' ? { authorizeDispatch() {} } : { publishScopeSnapshot() {}, bindGrant() {} }),
    });
    const ports = { runtime: portFor('runtime'), operator: portFor('operator') };
    const h = {
      asRole: async () => { throw Object.assign(new Error('denied'), { code: '42501' }); },
      ports: async () => ports,
      wrongRoleOrDatabase: async () => (o.wrong ?? { crossRole: ref('not-authorized'), wrongDatabaseOid: ref('not-authorized') }),
    };
    const hist = await fixtureDb.snapshotLegacyRows(q);
    const ctx = { q, owned: { migrationAdminRole: o.role ?? 'verify_runtime' }, prefix: { tags: ['0001'] }, historicalBefore: hist, checkpoint() {} };
    const run = () => sqlCases.createSqlCases({ harness: async () => h }).find((c) => c.id === 'migrations-roles').segments[0].run(ctx);
    return { run, writes, active, calls, NEG };
  };
  return { build, NEG };
})();

test('IF-E1-21 T03 case: positive shape - baseline invalid-binding on both real roles, each owned-grant negative refused then undone then re-proved, nothing else written', async () => {
  const f = await T03CASE.build();
  await f.run();
  assert.deepEqual(f.writes, T03CASE.NEG.flatMap((n) => [n.grant, n.undo]), 'only the three grants, each immediately undone, in order');
  assert.equal(f.active.size, 0, 'nothing left granted');
  const A = '00000000-0000-4000-8000-0000000000e1';
  assert.equal(fixtureDb.ABSENT_OPERATION_ID, A);
  const insp = f.calls.filter((c) => c.startsWith('inspect:'));
  assert.ok(insp.every((c) => c.endsWith(A)));
  // baseline (2) + per negative: refused call (1) + re-baseline (2)
  assert.equal(insp.length, 2 + 3 * 3);
  assert.deepEqual(insp.slice(0, 2), [`inspect:runtime:${A}`, `inspect:operator:${A}`]);
  assert.ok(f.calls.includes('acl'));
});

test('IF-E1-21 T03 case: discriminators fail on missing refusal, missing restoration, unexpected write, missing baseline and wrong-role regressions', async () => {
  const code = async (o) => { try { await (await T03CASE.build(o)).run(); return 'PASS'; } catch (e) { return e.code ?? e.message; } };
  assert.equal(await code({ neverRefuse: true }), 'runtime-extra-user-name-not-refused');
  assert.equal(await code({ undoThrows: 'op-grant-option' }), 'operator-user-id-grant-option-restore-failed');
  assert.equal(await code({ undoNoop: 'rt-name' }), 'runtime-extra-user-name-restored-runtime-not-invalid-binding');
  assert.equal(await code({ undoNoop: 'rt-member' }), 'runtime-membership-third-role-restored-runtime-not-invalid-binding');
  assert.equal(await code({ baselineOk: true }), 'baseline-runtime-not-invalid-binding');
  assert.equal(await code({ role: 'other_role' }), 'migration-role-unexpected');
  assert.equal(await code({ identityTableSelect: true }), 'identity-table-select');
  assert.equal(await code({ extraColumn: 'name' }), 'identity-column-select-user');
  assert.equal(await code({ publicAcl: true }), 'public-finance-acl');
  assert.equal(await code({ wrong: { crossRole: { kind: 'refused', code: 'invalid-binding' }, wrongDatabaseOid: { kind: 'refused', code: 'not-authorized' } } }), 'cross-role-not-refused');
  assert.equal(await code({ wrong: { crossRole: { kind: 'refused', code: 'not-authorized' }, wrongDatabaseOid: { kind: 'ok' } } }), 'wrong-oid-not-refused');
  assert.equal(await code({}), 'PASS');
});

test('IF-E1-21 T03 source: wrongRoleOrDatabase no longer connects to another database; helper name, 25 segments and 5 native groups kept', () => {
  const fx = srcText('./fixture-db.mjs');
  const body = fx.slice(fx.indexOf('const wrongRoleOrDatabase = async'), fx.indexOf('const reconcile = async'));
  assert.ok(body.length > 200 && !/database: 'postgres'|new Client|roleConn\(/.test(body));
  assert.ok(/createUsageCustody\(wrongRoleHandle/.test(body) && /closers\.push/.test(body) && /not-authorized/.test(body));
  assert.equal(Object.values(qualify.SQL_SEGMENT_IDS).reduce((n, v) => n + v.length, 0), 25);
  assert.equal(sqlCases.createSqlCases({}).length, 7);
});

// ---------------------------------------------------------------- IF-E1-22 T01: absolute deadline, phase fence, elapsed receipt (actual runner, injected clock)
const SQLIN = { ...INPUT, scope: 'sql' };
/** First SQL fixture: intent, optional ack, a release with controllable clock movement. Later fixtures are never reached (a failure stops SQL). */
function fixtureOver(f, o = {}) {
  return async (adm, ctl) => {
    const calls = f.calls;
    calls.jr = ctl.journal;
    ctl.journal.append({ event: 'resource-intent', kind: 'postgres-docker' });
    o.beforeAck?.(f, ctl);
    if (o.ackThrows) { try { ctl.journal.append({ event: 'resource-acquired', ownerReceiptId: 'c1' }); } catch (e) { calls.ackErr = e.code; throw e; } }
    else if (!o.noAck) ctl.journal.append({ event: 'resource-acquired', ownerReceiptId: 'c1' });
    o.afterAck?.(f, ctl);
    calls.active += 1;
    return { ownerReceiptId: o.returnId ?? 'c1', q() {}, release: async (rctl) => { calls.released += 1; calls.releaseCtl = rctl; o.inRelease?.(f); calls.active -= 1; return o.releaseValue ?? true; } };
  };
}
const adv = (f, n) => { f.tm.clock.t += n; };
const firedAny = (f) => f.tm.timers.some((t) => t.fired);
const row0 = (r) => r.cases[0];

test('IF-E1-22 phase: deadline timer is armed before the case is invoked, at the absolute bound', async () => {
  let seen = null;
  const f = fakeDeps({ runResult: (id, ctl) => { if (id === 'migrations-roles' && seen === null) seen = { ms: f.tm.pending().filter((t) => t.ms === 120_000).length, d: ctl.deadlineMs, g: ctl.cleanupDeadlineMs, now: ctl.now(), owns: ctl.owns() }; } });
  await runWith(f, SQLIN);
  assert.equal(seen.ms, 1, 'a 120 s timer was already pending when the case ran');
  assert.deepEqual([seen.g - seen.d, seen.owns, typeof seen.now], [10_000, true, 'number']);
});

test('IF-E1-22 phase: normal completion before D succeeds; completion exactly at D or after (no timer fired) is a late timeout, never PASS', async () => {
  const ok = fakeDeps({ sqlAdvance: 0, runResult: (id) => { if (id === 'migrations-roles') adv(ok, 119_999); } });
  assert.equal(statuses(await runWith(ok, SQLIN))['migrations-roles'], 'PASS');
  for (const [n, mode] of [[120_000, 'fulfilled'], [125_000, 'fulfilled'], [125_000, 'rejected']]) {
    const f = fakeDeps({ sqlAdvance: 0, runResult: (id) => { if (id !== 'migrations-roles') return; adv(f, n); if (mode === 'rejected') throw Object.assign(new Error('x'), { code: 'case-failed' }); return { ok: 1 }; } });
    const r = await runWith(f, SQLIN);
    assert.equal(firedAny(f), false, 'neither the deadline nor the grace timer ever fired');
    assert.deepEqual(row0(r), { id: 'migrations-roles', status: 'FAIL', code: 'group-timeout' }, `${n}/${mode}`);
    assert.equal(r.verdict, 'FAIL');
    assert.equal(f.calls.released, 1, 'D<=t<G: settled, cleanup allowed -> fresh owner release');
    assert.deepEqual(r.owned, []);
    assert.deepEqual(f.calls.runs, ['migrations-roles'], 'no next group');
  }
});

test('IF-E1-22 phase: completion at or after G with both timers starved gets no cleanup, retains the owner receipt, and cannot alter the verdict', async () => {
  for (const mode of ['fulfilled', 'rejected']) {
    const f = fakeDeps({ sqlAdvance: 0, runResult: (id) => { if (id !== 'migrations-roles') return; adv(f, 130_000); if (mode === 'rejected') throw new Error('x'); } });
    const r = await runWith(f, SQLIN);
    assert.equal(firedAny(f), false);
    assert.equal(row0(r).code, 'group-timeout');
    assert.equal(f.calls.released, 0, 'no automatic cleanup after absolute grace');
    assert.deepEqual(r.owned.map((o) => [o.resourceId, o.ownerReceiptId, o.state]), [['sql/migrations-roles/roles', 'c1', 'unresolved']]);
    assert.equal(r.verdict, 'FAIL'); assert.equal(r.code, 'cleanup-ambiguous');
    assert.equal(qualify.verifyJournalCorrespondence(r, r.journal.path).ok, true);
  }
});

test('IF-E1-22 phase: obsolete facade callbacks before finalization and after seal cannot mutate custody or the journal', async () => {
  // the default fake fixture does not keep the facade: capture through a dedicated fixture
  const g = fakeDeps({ sqlAdvance: 0, acquireSql: null, runResult: (id) => { if (id === 'migrations-roles') adv(g, 130_000); } });
  g.deps.fixtures.acquireSql = fixtureOver(g);
  const rg = await runWith(g, SQLIN);
  const jBefore = readFileSync(rg.journal.path, 'utf8');
  for (const rec of [{ event: 'resource-released' }, { event: 'resource-acquired', ownerReceiptId: 'zzz' }, { event: 'resource-unresolved' }]) {
    assert.throws(() => g.calls.jr.append(rec), (e) => e.code === 'group-timeout');
    assert.throws(() => g.calls.jr.child('x').append(rec), (e) => e.code === 'group-timeout');
  }
  assert.equal(readFileSync(rg.journal.path, 'utf8'), jBefore, 'journal bytes unchanged after fence and seal');
  assert.deepEqual(rg.custody.map((c) => [c.state, c.ownerReceiptId]), [['unresolved', 'c1']]);
  // fenced before finalization: the interval between the timeout rejection and finalization is closed too (the case already crossed G)
  assert.equal(qualify.verifyJournalCorrespondence(rg, rg.journal.path).ok, true);
});

test('IF-E1-22 phase: invalid or backward clock terminates coherently, never PASS, null elapsed, no orphan promise', async () => {
  for (const bad of [Number.NaN, -1, Number.POSITIVE_INFINITY, 'x']) {
    const f = fakeDeps({ sqlAdvance: 0, runResult: (id) => { if (id === 'migrations-roles') f.tm.clock.t = bad; } });
    const r = await runWith(f, SQLIN);
    assert.equal(r.verdict, 'FAIL'); assert.equal(r.code, 'clock-invalid');
    assert.equal(row0(r).code, 'clock-invalid');
    assert.deepEqual([r.elapsedMs, r.finishedElapsedMs], [null, null]);
    assert.equal(f.calls.released, 0, 'no cleanup authority under an invalid clock');
    assert.deepEqual(f.calls.runs, ['migrations-roles']);
    assert.ok(statuses(r)['historical-import'] === 'NOT RUN');
  }
  // backward after a valid advance
  const b = fakeDeps({ sqlAdvance: 0, runResult: (id) => { if (id === 'migrations-roles') adv(b, -10); } });
  b.tm.clock.t = 1000;
  const rb = await runWith(b, SQLIN);
  assert.equal(rb.code, 'clock-invalid');
  // invalid at run entry: REFUSED before any adapter
  const e = fakeDeps(); e.tm.clock.t = Number.NaN;
  const re = await runWith(e, SQLIN);
  assert.deepEqual([re.verdict, re.code, e.calls.createSql, e.calls.journalOpen], ['REFUSED', 'clock-invalid', 0, 0]);
});

test('IF-E1-22 phase: late release inside grace confirms owner disposition but never qualifies; at/after G it stays unresolved', async () => {
  const late = fakeDeps({ sqlAdvance: 0 });
  late.deps.fixtures.acquireSql = fixtureOver(late, { inRelease: (f) => adv(f, 35_000) });
  const r = await runWith(late, SQLIN);
  assert.deepEqual(row0(r), { id: 'migrations-roles', status: 'FAIL', code: 'group-timeout' });
  assert.deepEqual(r.owned, []);
  assert.equal(r.custody[0].state, 'released');
  assert.equal(r.verdict, 'FAIL');
  const lost = fakeDeps({ sqlAdvance: 0 });
  lost.deps.fixtures.acquireSql = fixtureOver(lost, { inRelease: (f) => adv(f, 45_000) });
  const rl = await runWith(lost, SQLIN);
  assert.equal(rl.custody[0].state, 'unresolved');
  assert.deepEqual(rl.owned.map((o) => o.ownerReceiptId), ['c1']);
  assert.equal(rl.verdict, 'FAIL');
  const falsy = fakeDeps({ sqlAdvance: 0 });
  falsy.deps.fixtures.acquireSql = fixtureOver(falsy, { inRelease: (f) => adv(f, 35_000), releaseValue: false });
  assert.equal((await runWith(falsy, SQLIN)).owned.length, 1, 'a late false release is never disposition evidence');
});

test('IF-E1-22 phase: acquisition acknowledged in [D,G) uses fresh bounded owner cleanup; at/after G only a reconciliation-only hint', async () => {
  const within = fakeDeps({ sqlAdvance: 0 });
  within.deps.fixtures.acquireSql = fixtureOver(within, { beforeAck: (f) => adv(f, 65_000) });
  const r = await runWith(within, SQLIN);
  assert.equal(row0(r).code, 'group-timeout');
  assert.equal(within.calls.released, 1);
  assert.deepEqual([r.owned, r.lateObservations], [[], []]);
  assert.equal(within.calls.releaseCtl.cleanupDeadlineMs <= 60_000 + 10_000 + 30_000 + 10_000, true);
  assert.equal(readJournal(r.journal.path).filter((x) => x.event === 'resource-acquired').length, 1, 'single acknowledgment');
  assert.equal(qualify.verifyJournalCorrespondence(r, r.journal.path).ok, true);

  // acknowledgment callback first observed at/after G: hint only, no lifecycle transition, no cleanup
  const g = fakeDeps({ sqlAdvance: 0 });
  g.deps.fixtures.acquireSql = fixtureOver(g, { beforeAck: (f) => adv(f, 71_000), ackThrows: true });
  const rg = await runWith(g, SQLIN);
  assert.equal(g.calls.released, 0);
  assert.deepEqual(rg.lateObservations, [{ resourceId: 'sql/migrations-roles/roles', ownerReceiptId: 'c1', reconciliationOnly: true }]);
  assert.deepEqual(rg.owned.map((o) => [o.state, o.ownerReceiptId]), [['unresolved-intent', null]]);
  assert.equal(readJournal(rg.journal.path).some((x) => x.event === 'resource-acquired'), false);
  assert.equal(readJournal(rg.journal.path).filter((x) => x.event === 'late-observed').length, 1);
  assert.equal(qualify.verifyJournalCorrespondence(rg, rg.journal.path).ok, true);

  // fulfilled return observed at/after G with no earlier acknowledgment: hint only, no release
  const h = fakeDeps({ sqlAdvance: 0 });
  h.deps.fixtures.acquireSql = fixtureOver(h, { noAck: true, afterAck: (f) => adv(f, 71_000), returnId: 'c9' });
  const rh = await runWith(h, SQLIN);
  assert.equal(h.calls.released, 0);
  assert.deepEqual(rh.lateObservations.map((x) => x.ownerReceiptId), ['c9']);
  assert.equal(rh.owned[0].ownerReceiptId, null);

  // a late return that matches an already-acknowledged ID adds no second acknowledgment and no hint at G
  const k = fakeDeps({ sqlAdvance: 0 });
  k.deps.fixtures.acquireSql = fixtureOver(k, { afterAck: (f) => adv(f, 71_000) });
  const rk = await runWith(k, SQLIN);
  assert.deepEqual([rk.lateObservations, rk.owned.map((o) => [o.state, o.ownerReceiptId]), k.calls.released], [[], [['unresolved', 'c1']], 0]);

  // contradictory late return (different ID than the published one) is never adopted or cleaned
  const x = fakeDeps({ sqlAdvance: 0 });
  x.deps.fixtures.acquireSql = fixtureOver(x, { beforeAck: (f) => adv(f, 65_000), returnId: 'other' });
  const rx = await runWith(x, SQLIN);
  assert.equal(x.calls.released, 0);
  assert.deepEqual(rx.owned.map((o) => o.ownerReceiptId), ['c1']);
});

test('IF-E1-22 ceiling: all group rows green but finalization/overall late => FAIL ceiling-exceeded; forged elapsed refused', async () => {
  const a = fakeDeps({ onAppend: (e, tm) => { if (e.event === 'group-result' && e.id === 'native-cancel') tm.clock.t += 1_800_000; } });
  const ra = await runWith(a);
  assert.ok(ra.cases.every((c) => c.status === 'PASS'));
  assert.deepEqual([ra.verdict, ra.code], ['FAIL', 'ceiling-exceeded']);
  assert.ok(ra.elapsedMs >= 1_800_000 && ra.finishedElapsedMs >= ra.elapsedMs);

  const b = fakeDeps({ onClose: (tm) => { tm.clock.t += 1_800_000; } });
  const rb = await runWith(b);
  assert.ok(rb.cases.every((c) => c.status === 'PASS'));
  assert.ok(rb.elapsedMs < 1_800_000 && rb.finishedElapsedMs >= 1_800_000);
  assert.deepEqual([rb.verdict, rb.code], ['FAIL', 'ceiling-exceeded']);
  assert.equal(rb.cases.length, 12, 'actual rows retained');

  const ok = fakeDeps(); const r = await runWith(ok);
  assert.equal(r.verdict, 'PASS');
  assert.ok(Number.isInteger(r.elapsedMs) && r.elapsedMs >= 0 && r.finishedElapsedMs >= r.elapsedMs);
  assert.equal(readJournal(r.journal.path).at(-1).elapsedMs, r.elapsedMs);
  assert.deepEqual(readJournal(r.journal.path).at(-1).lateObservations, []);
  const reasons = (res, mut) => qualify.verifyJournalCorrespondence(res, mut ? rewriteJournal(r.journal.path, mut) : r.journal.path).reasons;
  assert.ok(reasons({ ...r, elapsedMs: r.elapsedMs + 1 }).includes('final-elapsed-mismatch'));
  assert.ok(reasons({ ...r, elapsedMs: 1.5 }).includes('final-elapsed-mismatch'));
  assert.ok(reasons({ ...r, elapsedMs: undefined }).includes('final-elapsed-mismatch'));
  const forge = (v) => (recs) => { recs[recs.length - 1] = { ...recs[recs.length - 1], elapsedMs: v }; };
  assert.ok(reasons(r, forge(r.elapsedMs + 5)).includes('final-elapsed-mismatch'));
  assert.ok(reasons({ ...r, elapsedMs: 1_800_000 }, forge(1_800_000)).includes('final-elapsed-exceeds-ceiling'));
  assert.ok(reasons({ ...r, lateObservations: [{ resourceId: 'x', ownerReceiptId: 'y', reconciliationOnly: true }] }).includes('final-late-observations-mismatch'));
  assert.ok(reasons(r, (recs) => { recs.splice(-1, 0, { event: 'late-observed', resourceId: 'x', ownerReceiptId: 'y', reconciliationOnly: true }); }).includes('late-observed-journal-mismatch'));
});

test('IF-E1-22 control ABI: deadline-control checkDeadline/remaining/derive/clock reader', () => {
  const ac = new AbortController(); let t = 100;
  const ctl = { signal: ac.signal, deadlineMs: 200, now: () => t, cleanupDeadlineMs: 210, owns: () => true };
  assert.equal(dc.checkDeadline(ctl), 100);
  assert.equal(dc.remainingDeadlineMs(ctl), 100);
  t = 150.5; assert.equal(dc.remainingDeadlineMs(ctl), 49);
  t = 199.5; assert.equal(code(() => dc.remainingDeadlineMs(ctl)), 'group-timeout', 'floor to zero is expired, never an unbounded zero timeout');
  t = 200; assert.equal(code(() => dc.checkDeadline(ctl)), 'group-timeout');
  assert.equal(code(() => dc.remainingDeadlineMs(ctl)), 'group-timeout');
  t = 150; ac.abort(); assert.equal(code(() => dc.checkDeadline(ctl)), 'aborted');
  assert.equal(code(() => dc.checkDeadline({ ...ctl, signal: null, now: () => Number.NaN })), 'clock-invalid');
  assert.equal(code(() => dc.checkDeadline({ ...ctl, signal: null, owns: () => false })), 'group-timeout');
  assert.equal(code(() => dc.checkDeadline({ ...ctl, signal: null, deadlineMs: Number.NaN })), 'group-timeout');
  assert.equal(dc.checkDeadline(null), null);
  assert.equal(dc.remainingDeadlineMs(undefined), Infinity);
  const live = { ...ctl, signal: new AbortController().signal };
  t = 205;
  const d = dc.deriveCleanupControl(live, 30_000);
  assert.deepEqual([d.control.deadlineMs, d.control.cleanupDeadlineMs, d.control.now === live.now, d.control.owns === live.owns], [210, 210, true, true]);
  assert.notEqual(d.control.signal, live.signal);
  d.abort(); assert.equal(d.control.signal.aborted, true); assert.equal(live.signal.aborted, false);
  t = 210; assert.equal(code(() => dc.deriveCleanupControl(live, 10)), 'group-timeout');
  t = 205; assert.equal(code(() => dc.deriveCleanupControl({ ...live, owns: () => false }, 10)), 'group-timeout');
  const rd = dc.createClockReader(() => t);
  assert.equal(rd.now(), 205); t = 100;
  assert.equal(rd.sample(), null); t = 300;
  assert.equal(rd.sample(), null, 'latched: a later good sample does not repair it');
  assert.equal(code(() => rd.now()), 'clock-invalid');
});

// ---------------------------------------------------------------- IF-E1-22 T02: command adapter, strict cleanup, real createFixtureDb over the REAL shared Docker owner
test('IF-E1-22 T02 command adapter: timeout clamped <=60000, SIGKILL local child, no spawn without positive time, rich platform shape, no secret', () => {
  const seen = [];
  const mk = (r) => qualify.createCommandAdapter((c, a, o) => { seen.push(o); if (r instanceof Error) throw r; return r; });
  const okr = { status: 0, stdout: 'out', stderr: 'postgres://secret' };
  assert.equal(mk(okr)('x', [], { timeoutMs: 90_000, rich: true }).ok, true);
  assert.equal(seen.at(-1).timeout, 60_000); assert.equal(seen.at(-1).killSignal, 'SIGKILL');
  mk(okr)('x', [], { timeoutMs: 1234.9 }); assert.equal(seen.at(-1).timeout, 1234);
  mk(okr)('x'); assert.equal(seen.at(-1).timeout, 60_000); assert.equal(seen.at(-1).killSignal, 'SIGKILL');
  const n = seen.length;
  for (const bad of [0, -5, 0.5, NaN, '3', Infinity]) {
    const r = mk(okr)('x', [], { timeoutMs: bad, rich: true });
    assert.deepEqual([r.ok, r.status, r.timedOut, r.skipped], [false, null, true, true]);
  }
  assert.equal(seen.length, n, 'no child is spawned without a positive bound (zero never means unbounded)');
  const to = mk({ status: null, error: { code: 'ETIMEDOUT' }, signal: 'SIGTERM', stdout: '', stderr: '' })('x', [], { rich: true });
  assert.deepEqual([to.ok, to.status, to.timedOut, to.missing], [false, null, true, false]);
  assert.equal(mk({ status: null, error: { code: 'ENOENT' } })('x', [], { rich: true }).missing, true);
  assert.deepEqual(mk(okr)('x', ['--password=hunter2']), { ok: true, stdout: 'out', stderr: '' });
  const thrown = mk(new Error('secret-argv'))('x', ['p'], { rich: true });
  assert.ok(!JSON.stringify(thrown).includes('secret'));
});

test('IF-E1-22 T02 phase command: min(remaining, requested, 60000); native default 15000 vs explicit 30000; no command at zero; late success retained', () => {
  const clock = { t: 0 }; const calls = [];
  const ctl = (D) => ({ signal: new AbortController().signal, deadlineMs: D, now: () => clock.t, cleanupDeadlineMs: D + 10_000, owns: () => true });
  let c = ctl(100_000);
  const base = (cmd, args, o) => { calls.push(o); if (cmd === 'late') clock.t = 100_001; return { ok: true, status: 0, stdout: 'x', stderr: '', timedOut: false, missing: false }; };
  const p = dc.createPhaseCommand(base, () => c, { defaultTimeoutMs: 15_000 });
  p('a', []); assert.equal(calls.at(-1).timeoutMs, 15_000);
  p('a', [], { timeoutMs: 30_000 }); assert.equal(calls.at(-1).timeoutMs, 30_000);
  p('a', [], { timeoutMs: 500_000 }); assert.equal(calls.at(-1).timeoutMs, 60_000);
  clock.t = 99_000; p('a', [], { timeoutMs: 30_000 }); assert.equal(calls.at(-1).timeoutMs, 1000, 'smaller remaining wins');
  assert.equal(calls.at(-1).rich, true);
  clock.t = 99_500.9; p('a', []); assert.equal(calls.at(-1).timeoutMs, 499);
  c = ctl(100_000); clock.t = 90_000;
  const n = calls.length;
  const r = p('late', []); assert.equal(r.ok, true, 'a success observed late is the actual result (ownership ack not lost)');
  const z = p('a', []); assert.equal(calls.length, n + 1, 'no spawn at/after the deadline');
  assert.deepEqual([z.ok, z.status, z.timedOut], [false, null, true]);
  assert.equal(dc.createPhaseCommand(() => { throw new Error('boom'); }, () => ctl(10 ** 9))('a').ok, false);
  assert.equal(dc.createPhaseCommand(() => 5, () => ctl(10 ** 9))('a').ok, false, 'malformed result is not ok');
});

test('IF-E1-22 T02 strict cleanup command: timeout/skip/missing/malformed throw; absence only from the exact Docker missing-object diagnostic', () => {
  const ID = 'abcabcabcabc123456789abc';
  const mk = (result) => dc.createStrictCleanupCommand(() => result);
  const rich = (o) => ({ ok: false, status: 1, stdout: '', stderr: '', timedOut: false, missing: false, ...o });
  for (const bad of [rich({ timedOut: true, status: null }), rich({ skipped: true, timedOut: true }), rich({ missing: true }), rich({ error: true })]) {
    assert.throws(() => mk(bad)('docker', ['inspect', ID]), (e) => e.code === 'cleanup-ambiguous');
  }
  assert.equal(mk(rich({ stderr: `Error response from daemon: No such container: ${ID}` }))('docker', ['inspect', ID]).ok, false);
  assert.equal(mk(rich({ stderr: `Error: No such object: ${ID}` }))('docker', ['inspect', ID]).ok, false);
  for (const stderr of ['Cannot connect to the Docker daemon', `No such container: ${ID.slice(1)}x`, 'No such container: ffffffffffff']) {
    assert.throws(() => mk(rich({ stderr }))('docker', ['inspect', ID]), (e) => e.code === 'cleanup-ambiguous', stderr);
  }
  assert.equal(mk(rich({ ok: true, status: 0 }))('docker', ['inspect', ID]).ok, true, 'present stays present');
  assert.equal(mk(rich({ stderr: 'denied' }))('docker', ['rm', '-f', ID]).ok, false, 'other commands keep their ordinary not-ok result');
});

const T02_ID = 'abcabcabcabc123456789abc';
const T02_MIGRATIONS = join(dirname(fileURLToPath(import.meta.url)), '../../../../../packages/foundation/db/migrations');
/** Real createFixtureDb + the REAL shared docker.mjs owner; only the plan, the docker command and the raw pg Client are functional fakes. */
async function ownerEnv(over = {}) {
  const real = await esm('../../../resources/postgres/docker.mjs');
  const planMod = await esm('../../../resources/postgres/docker-plan.mjs');
  const clock = over.clock ?? { t: 0 };
  const D = over.D ?? 60_000; const G = D + 10_000;
  const log = []; const cmds = []; const pg = { ctors: [], queries: [], ends: 0, connects: 0 };
  const st = { removed: false, inspects: 0, status: 'created' };
  const rich = (o) => ({ ok: true, status: 0, stdout: '', stderr: '', timedOut: false, missing: false, ...o });
  const plan = {
    schemaVersion: 1, kind: 'postgres', profile: 'single', live: false, runId: 'run-abc123', dockerContext: 'default', image: 'docker.io/library/postgres:17.11-bookworm',
    imageId: '665dc7b37ac52a17e298511414c21d23ffa4e6a6ef6225b3e5d59c7afb35e994', imagePulled: false, containerName: 'offscreen-verify-pg-deadbeef',
    labels: { [planMod.VERIFY_RUN_LABEL]: 'run-abc123' }, database: 'offscreen_db_test', adminRole: 'verify_admin', runtimeRole: planMod.VERIFY_RUNTIME_ROLE,
    limits: { memoryMiB: 768, cpus: 1, maxConnections: 100, tmpfsDataMiB: 256 }, credentials: { adminPassword: 'a'.repeat(64), runtimePassword: 'b'.repeat(64) },
  };
  const info = () => ({
    Id: T02_ID, Image: `sha256:${plan.imageId}`, State: { Status: st.status }, Config: { Labels: { [planMod.VERIFY_RUN_LABEL]: over.wrongLabel ? 'foreign' : 'run-abc123' } },
    NetworkSettings: { Ports: st.status === 'running' ? { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '55432' }] } : {} },
    HostConfig: { NetworkMode: 'bridge', PublishAllPorts: false, PortBindings: { '5432/tcp': [{ HostIp: '127.0.0.1', HostPort: '' }] }, Tmpfs: { '/var/lib/postgresql/data': 'rw,size=268435456' } }, Mounts: [],
  });
  const run = (command, args) => {
    cmds.push(`${command} ${args.join(' ')}`); log.push(`cmd:${args[0]}`);
    over.onCmd?.(args, clock);
    if (args[0] === 'create') return over.create ? over.create() : rich({ stdout: `${T02_ID}\n` });
    if (args[0] === 'start') { st.status = 'running'; return rich({ stdout: T02_ID }); }
    if (args[0] === 'rm') { st.removed = true; return rich(); }
    if (args[0] === 'exec') return rich({ stdout: '/var/run/postgresql:5432 - accepting connections\n' });
    if (args[0] === 'inspect' && args.length === 2) return st.removed ? rich({ ok: false, status: 1, stderr: `Error response from daemon: No such container: ${T02_ID}` }) : rich({ stdout: JSON.stringify([info()]) });
    if (args[0] === 'inspect') {
      st.inspects += 1;
      if (over.unreadableOnce && st.inspects === 1) return rich({ ok: false, status: 1, stderr: 'x' });
      return rich({ stdout: JSON.stringify([info()]) });
    }
    return rich({ ok: false, status: 1, stderr: `unexpected ${args[0]}` });
  };
  class FakePg {
    constructor(cfg) { this.cfg = cfg; pg.ctors.push(cfg); log.push('pg:ctor'); }
    async connect() { pg.connects += 1; log.push('pg:connect'); await over.onConnect?.(clock, pg); if (over.connectRejects) throw new Error('connect-failed'); }
    async query(sql) {
      pg.queries.push(sql); log.push(`pg:q:${sql.slice(0, 14)}`);
      await over.onQuery?.(sql, clock, pg);
      let rows = [];
      if (/current_database\(\) AS database/i.test(sql)) rows = [{ database: 'offscreen_db_test', role: this.cfg.user, version: 'PostgreSQL 17.11 on x86_64' }];
      else if (/rolsuper/i.test(sql)) rows = [{ rolsuper: false }];
      else if (/pg_database/i.test(sql)) rows = [{ oid: 7 }];
      over.afterQuery?.(sql, clock, pg);
      return { rows };
    }
    async end() { pg.ends += 1; log.push('pg:end'); if (over.endRejects) throw new Error('end-failed'); }
  }
  const journal = { events: [], append(e) { journal.events.push(e); log.push(`j:${e.event}`); if (over.failOn?.includes(e.event)) throw new Error('disk'); } };
  const control = over.control === null ? {} : { signal: new AbortController().signal, deadlineMs: D, now: () => clock.t, cleanupDeadlineMs: G, owns: () => clock.t < G };
  const deps = {
    run, Client: FakePg, Pool: class {}, custodyDir: privateDir(), sourceSha: SHA, migrationsDir: T02_MIGRATIONS, createDatabase: () => ({ close: async () => {} }),
    applyMigrations: over.applyMigrations ?? (async () => { throw Object.assign(new Error('stop'), { code: 'stop-here' }); }), seedHistorical: async () => ({}), journal, sleep: async () => {},
    resource: { ...real, ...(over.owner ?? {}), planPostgresDockerResource: () => ({ ok: true, plan }) }, ...control, ...(over.deps ?? {}),
  };
  const rms = () => cmds.filter((c) => c.startsWith('docker rm'));
  const acks = () => journal.events.filter((e) => e.event === 'resource-acquired');
  return { deps, log, cmds, pg, st, journal, clock, D, G, rms, acks, real, plan, plain: { run, FakePg } };
}
const sanitized = (e) => e.code;

test('IF-E1-22 T02 real owner: positive reaches bootstrap + runtime auth under bounded raw options; exact create ID acknowledged once BEFORE any raw Client; confirmed cleanup', async () => {
  const env = await ownerEnv({ clock: { t: 10 } });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, env.deps), (e) => e.code === 'stop-here');
  for (const q of ['BEGIN', 'COMMIT']) assert.ok(env.pg.queries.includes(q));
  assert.ok(env.pg.queries.some((q) => /CREATE ROLE/.test(q)) && env.pg.queries.some((q) => /rolsuper/.test(q)), 'bootstrap and runtime-auth reached through the real owner');
  assert.equal(env.acks().length, 1); assert.equal(env.acks()[0].ownerReceiptId, T02_ID); assert.equal(env.acks()[0].partial, true);
  assert.ok(env.log.indexOf('j:resource-acquired') < env.log.indexOf('cmd:start') && env.log.indexOf('j:resource-acquired') < env.log.indexOf('pg:ctor'), 'acknowledged synchronously before the owner continues');
  for (const cfg of env.pg.ctors) { assert.ok(cfg.connectionTimeoutMillis <= 5000 && cfg.connectionTimeoutMillis >= 1); assert.ok(cfg.statement_timeout <= 60_000 && cfg.statement_timeout >= 1); assert.ok(cfg.connectionTimeoutMillis <= env.D - 10); }
  assert.equal(env.rms().length, 1); assert.ok(env.rms()[0].endsWith(T02_ID));
  assert.equal(env.pg.ends, env.pg.connects, 'every raw handle ended before rm');
  assert.ok(env.log.lastIndexOf('pg:end') < env.log.indexOf('cmd:rm'));
  assert.ok(env.journal.events.some((e) => e.event === 'resource-released' && e.containerId === T02_ID));
  assert.ok(!JSON.stringify(env.journal.events).includes('bbbbbbbb'), 'no credential reaches the journal');
});

test('IF-E1-22 T02 real owner: acknowledgment survives an owner failure with no ID; owner receipt later conflicts => original ID kept, no rm', async () => {
  const env = await ownerEnv({ clock: { t: 10 }, unreadableOnce: true });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, env.deps), (e) => e.code === 'resource-create-failed');
  assert.equal(env.acks().length, 1); assert.equal(env.acks()[0].ownerReceiptId, T02_ID);
  assert.equal(env.rms().length, 1, 'exact acknowledged ID cleaned although the owner returned none');
  const c = await ownerEnv({ clock: { t: 10 }, owner: {} });
  const realCreate = c.real.createPostgresDockerResource;
  c.deps.resource.createPostgresDockerResource = async (o) => { const r = await realCreate(o); return { ...r, ownerReceipt: { ...r.ownerReceipt, containerId: 'deadbeefdeadbeef' } }; };
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, c.deps), (e) => e.code === 'cleanup-ambiguous');
  assert.equal(c.rms().length, 0); assert.equal(c.acks().length, 1); assert.equal(c.acks()[0].ownerReceiptId, T02_ID);
  assert.ok(c.journal.events.some((e) => e.event === 'resource-unresolved' && e.containerId === T02_ID && e.via === 'receipt-conflict'));
  const cr = await ownerEnv({ clock: { t: 10 }, create: () => ({ ok: true, status: 0, stdout: 'not-an-id', stderr: '', timedOut: false, missing: false }) });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, cr.deps));
  assert.equal(cr.acks().length, 0); assert.equal(cr.rms().length, 0, 'no acknowledgment => no destructive cleanup (never by planned name)');
  const cf = await ownerEnv({ clock: { t: 10 }, create: () => ({ ok: false, status: null, stdout: '', stderr: 'x', timedOut: true, missing: false }) });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, cf.deps), (e) => e.code === 'resource-create-failed');
  assert.equal(cf.acks().length, 0); assert.equal(cf.rms().length, 0); assert.ok(cf.journal.events.some((e) => e.event === 'create-unacknowledged'));
});

test('IF-E1-22 T02 real owner: acknowledgment journal failure retains the local ID, stops ordinary effects, authorized cleanup of that exact ID', async () => {
  const env = await ownerEnv({ clock: { t: 10 }, failOn: ['resource-acquired'] });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, env.deps), (e) => e.code === 'journal-write-failed');
  assert.ok(!env.cmds.some((c) => c.startsWith('docker start')), 'no ordinary setup command after the lost acknowledgment');
  assert.equal(env.pg.ctors.length, 0);
  assert.equal(env.rms().length, 1); assert.ok(env.rms()[0].endsWith(T02_ID));
  const x = await ownerEnv({ clock: { t: 10 }, failOn: ['resource-acquired'], control: null, deps: { deadlineMs: null } });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, x.deps), (e) => e.code === 'journal-write-failed');
  assert.equal(x.rms().length, 1, 'isolated no-deadline fixture keeps its previous cleanup');
  const fenced = await ownerEnv({ clock: { t: 10 }, failOn: ['resource-acquired'], onCmd: (a, clk) => { if (a[0] === 'create') clk.t = 80_000; } });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, fenced.deps));
  assert.equal(fenced.rms().length, 0, 'at/after G no cleanup even with the local ID');
});

test('IF-E1-22 T02 real owner: deadline crossed after readiness / connect ack / BEGIN => the next raw connect, query or DDL never starts; cleanup only inside G', async () => {
  // after readiness (inside [D,G)): no raw client at all; fresh bounded owner cleanup
  const a = await ownerEnv({ clock: { t: 10 }, onCmd: (args, clk) => { if (args[0] === 'exec') clk.t = 60_500; } });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, a.deps));
  assert.equal(a.pg.ctors.length, 0); assert.equal(a.rms().length, 1); assert.ok(a.rms()[0].endsWith(T02_ID));
  // after the admin connect acknowledgment: no identity query; the swallowed end goes through the cleanup path
  const b = await ownerEnv({ clock: { t: 10 }, onConnect: (clk) => { clk.t = 60_500; } });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, b.deps));
  assert.deepEqual(b.pg.queries, [], 'no statement admitted after the deadline'); assert.equal(b.pg.ends, 1); assert.equal(b.rms().length, 1);
  assert.equal(b.pg.ctors.length, 1, 'no second raw client');
  // after BEGIN: no CREATE ROLE/ALTER/GRANT/COMMIT; literal ROLLBACK runs under cleanup authority, then end, then rm
  const c = await ownerEnv({ clock: { t: 10 }, afterQuery: (sql, clk) => { if (sql === 'BEGIN') clk.t = 60_500; } });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, c.deps));
  assert.ok(c.pg.queries.includes('BEGIN') && c.pg.queries.includes('ROLLBACK'));
  assert.ok(!c.pg.queries.some((q) => /CREATE ROLE|ALTER|GRANT|COMMIT/.test(q)), 'no forbidden DDL');
  assert.ok(c.log.indexOf('pg:q:ROLLBACK') < c.log.indexOf('pg:end') && c.log.indexOf('pg:end') < c.log.indexOf('cmd:rm'));
  assert.equal(c.rms().length, 1);
  // crossing G with every timer starved: no rollback/end/rm at all
  const g = await ownerEnv({ clock: { t: 10 }, afterQuery: (sql, clk) => { if (sql === 'BEGIN') clk.t = 70_000; } });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, g.deps));
  assert.ok(!g.pg.queries.includes('ROLLBACK') && !g.pg.queries.some((q) => /CREATE ROLE/.test(q)));
  assert.equal(g.pg.ends, 0); assert.equal(g.rms().length, 0);
  assert.ok(g.journal.events.some((e) => e.event === 'resource-unresolved' && e.containerId === T02_ID));
  const g2 = await ownerEnv({ clock: { t: 10 }, onCmd: (args, clk) => { if (args[0] === 'exec') clk.t = 70_000; } });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, g2.deps));
  assert.equal(g2.pg.ctors.length, 0); assert.equal(g2.rms().length, 0);
});

test('IF-E1-22 T02 real owner: connect failure outside finally and end failure leave disposal unresolved and withhold rm; a clean end allows it', async () => {
  const ok = await ownerEnv({ clock: { t: 10 }, connectRejects: true });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, ok.deps));
  assert.equal(ok.pg.ends, 1, 'the attempted raw handle registered before connect is ended by the registry'); assert.equal(ok.rms().length, 1);
  const bad = await ownerEnv({ clock: { t: 10 }, connectRejects: true, endRejects: true });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, bad.deps));
  assert.equal(bad.rms().length, 0, 'failed end: no destructive deletion'); assert.ok(bad.journal.events.some((e) => e.event === 'resource-unresolved' && e.containerId === T02_ID));
  const sw = await ownerEnv({ clock: { t: 10 }, endRejects: true });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, sw.deps));
  assert.equal(sw.rms().length, 0, 'an owner-swallowed end error does not permit rm'); assert.equal(sw.pg.ends, sw.pg.connects, 'each raw handle is ended exactly once (memoized, never duplicated)');
});

test('IF-E1-22 T02 createFixtureDb seam: control forwarded; deadline prevents the next migration/grant/effect; release uses the fresh control and withholds rm while disposal is unsettled', async () => {
  const calls = []; const clock = { t: 0 };
  const mk = (over = {}) => {
    const c = { release: 0, cleanup: 0 }; const j = failingJournal([]);
    return { c, j, deps: { ...fixtureDeps(c, j, over), signal: new AbortController().signal, deadlineMs: 100, now: () => clock.t, cleanupDeadlineMs: 110, owns: () => clock.t < 110 } };
  };
  // second migration never starts after the deadline
  const a = mk({ applyMigrations: async () => { calls.push('mig'); clock.t = 105; } });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, a.deps), (e) => e.code === 'group-timeout');
  assert.equal(calls.length, 1); assert.equal(a.c.cleanup, 1, 'authorized fresh cleanup inside grace');
  clock.t = 0;
  // expired beyond G: no cleanup
  const b = mk({ applyMigrations: async () => { clock.t = 500; } });
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, b.deps));
  assert.equal(b.c.cleanup, 0); assert.ok(b.j.log.includes('resource-unresolved'));
  clock.t = 0;
  // success then release: unsettled registered disposal => no owner release
  // release semantics over unsettled/expired disposal are exercised through the registry (the fake owner has no real ledger)
  const reg = fixtureDb.createDisposalRegistry({ journal: null });
  let ranFirst = false;
  reg.register('x', 'late', async () => { ranFirst = true; });
  reg.register('x', 'hang', () => new Promise(() => {}));
  const never = reg.disposeAll({ signal: null, deadlineMs: 100, now: () => 0, owns: () => true });
  await flush();
  assert.equal(ranFirst, false, 'a hung disposal blocks the next one; nothing destructive proceeds');
  assert.equal(reg.disposeAll(), never, 'overlapping disposal shares the in-flight promise');
  const r2 = fixtureDb.createDisposalRegistry({ journal: null });
  r2.register('x', 'a', async () => {}); r2.register('x', 'b', async () => {});
  clock.t = 200;
  await r2.disposeAll({ signal: null, deadlineMs: 100, now: () => clock.t, owns: () => true });
  assert.equal(r2.pending, 2, 'expired authority retains undisposed entries'); assert.equal(r2.incomplete, true); assert.equal(r2.failed, true);
  const r3 = fixtureDb.createDisposalRegistry({ journal: { append() { throw new Error('disk'); } } });
  r3.register('x', 'a', async () => {}); await r3.disposeAll();
  assert.equal(r3.failed, true); assert.equal(r3.incomplete, false, 'a journal-only failure is not an actual disposal failure');
});

test('IF-E1-22 T02 real runner + createFixtureDb + real owner: exact create ID emitted once before a hanging raw connect/query; final FAIL with the ID unresolved; zero rm/rollback/end; late callback inert', async () => {
  for (const hang of ['connect', 'query']) {
    const tm = makeTimers();
    let release; const gate = new Promise((res) => { release = res; });
    const reached = [];
    const e2 = await ownerEnv({
      clock: tm.clock,
      onConnect: hang === 'connect' ? async () => { reached.push('connect'); await gate; } : undefined,
      onQuery: hang === 'query' ? async (sql) => { if (/current_database\(\) AS database/i.test(sql)) { reached.push('query'); await gate; } } : undefined,
    });
    const fd = fakeDeps({ tm, acquireSql: async (adm, ctl) => fixtureDb.createFixtureDb(adm, { ...e2.deps, signal: ctl.signal, deadlineMs: ctl.deadlineMs, now: ctl.now, cleanupDeadlineMs: ctl.cleanupDeadlineMs, owns: ctl.owns, journal: ctl.journal.child('postgres') }) });
    const dir = privateDir();
    const r = await drive(qualify.createQualificationRunner(fd.deps).run({ live: true, sourceSha: SHA, custodyDir: dir, scope: 'sql' }), tm, 80);
    assert.equal(r.verdict, 'FAIL'); assert.equal(reached.length >= 1, true);
    const rid = 'sql/migrations-roles/roles/postgres';
    for (const list of [r.owned, r.custody]) {
      const row = list.find((x) => x.resourceId === rid);
      assert.ok(row, `${hang}: row present`); assert.equal(row.state, 'unresolved'); assert.equal(row.ownerReceiptId, T02_ID);
    }
    const recs = readJournal(r.journal.path);
    const acked = recs.filter((x) => x.event === 'resource-acquired' && x.resourceId === rid);
    assert.equal(acked.length, 1); assert.equal(acked[0].ownerReceiptId, T02_ID);
    assert.ok(recs.some((x) => x.event === 'resource-unresolved' && x.resourceId === rid));
    assert.equal(e2.rms().length, 0); assert.ok(!e2.pg.queries.includes('ROLLBACK')); assert.equal(e2.pg.ends, 0);
    assert.equal(fd.calls.acquireSql, 1, 'no new acquisition');
    const before = [e2.pg.queries.length, e2.pg.ctors.length, e2.cmds.length, readJournal(r.journal.path).length];
    release(); await flush(); await flush();
    assert.equal(e2.rms().length, 0, 'late callback cannot remove'); assert.equal(e2.pg.ends, 0, 'late callback cannot end/rollback'); assert.ok(!e2.pg.queries.includes('ROLLBACK'));
    assert.equal(readJournal(r.journal.path).length, before[3], 'late callback cannot mutate the journal');
    assert.equal(e2.pg.ctors.length, before[1], 'no new raw client');
  }
});

test('IF-E1-22 T02 real runner + createFixtureDb + real owner: setup expiring inside grace keeps ONE acknowledgment and one exact owner cleanup', async () => {
  const tm = makeTimers();
  const e = await ownerEnv({ clock: tm.clock, applyMigrations: async () => { tm.clock.t += 61_000; } });
  const fd = fakeDeps({ tm, acquireSql: async (adm, ctl) => fixtureDb.createFixtureDb(adm, { ...e.deps, signal: ctl.signal, deadlineMs: ctl.deadlineMs, now: ctl.now, cleanupDeadlineMs: ctl.cleanupDeadlineMs, owns: ctl.owns, journal: ctl.journal.child('postgres') }) });
  const r = await drive(qualify.createQualificationRunner(fd.deps).run({ live: true, sourceSha: SHA, custodyDir: privateDir(), scope: 'sql' }), tm, 80);
  assert.equal(r.verdict, 'FAIL');
  const recs = readJournal(r.journal.path);
  assert.equal(recs.filter((x) => x.event === 'resource-acquired').length, 1, 'same-ID results never duplicate the acknowledgment');
  assert.equal(e.rms().length, 1); assert.ok(e.rms()[0].endsWith(T02_ID));
  assert.ok(r.owned.every((x) => x.ownerReceiptId === T02_ID || x.ownerReceiptId === null) );
});

// ---------------------------------------------------------------- IF-E1-22 T02: createSqlHarness port gate, liveDeps.acquireSql control, fresh-control release
test('IF-E1-22 T02 guardFixturePort: refused BEFORE invocation at/after the deadline; a call started earlier keeps its permit/receipt and sync return', async () => {
  const clock = { t: 0 }; const calls = [];
  const ctx = { checkpoint: () => { if (clock.t >= 100) throw Object.assign(new Error('group-timeout'), { code: 'group-timeout' }); } };
  const port = {
    consumePermit(p) { calls.push('consume'); clock.t = 150; return { kind: 'ok', value: p }; }, // time crosses DURING the call
    async inspectOperation() { calls.push('inspect'); clock.t = 150; return { kind: 'refused', code: 'not-authorized' }; },
    marker: 7,
  };
  const g = fixtureDb.guardFixturePort(ctx, port);
  assert.equal(g.marker, 7);
  const r = g.consumePermit('permit');
  assert.deepEqual(r, { kind: 'ok', value: 'permit' }, 'sync return preserved and never thrown away after the call returned');
  assert.throws(() => g.consumePermit('p2'), (e) => e.code === 'group-timeout'); assert.deepEqual(calls, ['consume'], 'refused before invocation');
  assert.equal(typeof r.then, 'undefined');
  clock.t = 0;
  const pending = g.inspectOperation();
  assert.ok(pending instanceof Promise);
  assert.deepEqual(await pending, { kind: 'refused', code: 'not-authorized' }, 'an in-flight async call keeps its actual result (oracle unchanged)');
  await assert.rejects(() => g.inspectOperation(), (e) => e.code === 'group-timeout');
  assert.deepEqual(calls, ['consume', 'inspect']);
  assert.equal(fixtureDb.guardFixturePort(ctx, null), null);
  // source gate: every fixture-initiated port constructor is wrapped, post/lookup/synthetic/adminTx check first, teardown does not use the gate
  const src = srcText('./fixture-db.mjs');
  assert.ok(/const createUsageCustody = \(\.\.\.a\) => guardFixturePort\(ctx, rawCreateUsageCustody/.test(src) && /const createUsageCustodyOperator = \(\.\.\.a\) => guardFixturePort\(ctx, rawCreateUsageCustodyOperator/.test(src));
  assert.equal(src.match(/rawCreateUsageCustody\(/g).length, 1, 'the only raw port construction is the guarded constructor; wrongRoleOrDatabase uses the guarded name');
  assert.equal(src.match(/rawCreateUsageCustodyOperator\(/g).length, 1);
});

// ---------------------------------------------------------------- IF-E1-23 T01: frozen-port facade
test('IF-E1-23 T01 guardFixturePort: a frozen own-method port is gated by a fresh facade (no Proxy invariant TypeError), results and promise identity untouched', async () => {
  const clock = { t: 0 }; const calls = [];
  const ctx = { checkpoint: () => { if (clock.t >= 100) throw Object.assign(new Error('group-timeout'), { code: 'group-timeout' }); } };
  const receipt = { kind: 'ok', value: 'receipt' }; const permit = { kind: 'ok', value: 'permit' };
  const inFlight = Promise.resolve(receipt);
  const original = Object.freeze({
    consumePermit(p) { calls.push('consume'); clock.t = 150; return permit; }, // crosses the deadline DURING the call
    async inspectOperation() { calls.push('inspect'); clock.t = 150; return receipt; },
    finishAttempt() { calls.push('finish'); return inFlight; }, // sync function returning a promise: identity must survive
    marker: 7,
  });
  const g = fixtureDb.guardFixturePort(ctx, original); // a Proxy over this frozen object would throw a TypeError on first method access
  assert.ok(Object.isFrozen(g)); assert.notEqual(g, original);
  assert.deepEqual(Reflect.ownKeys(g), Reflect.ownKeys(original));
  assert.equal(Object.getPrototypeOf(g), Object.getPrototypeOf(original));
  assert.equal(g.marker, 7);
  assert.equal(g.consumePermit('x'), permit, 'sync result identity preserved; never thrown away after the call returned');
  assert.throws(() => g.consumePermit('y'), (e) => e.code === 'group-timeout', 'sync refusal stays synchronous');
  await assert.rejects(g.inspectOperation(), (e) => e.code === 'group-timeout');
  clock.t = 0;
  assert.equal(g.finishAttempt(), inFlight, 'exact promise identity survives');
  clock.t = 0; const pending = g.inspectOperation(); assert.ok(pending instanceof Promise);
  assert.equal(await pending, receipt);
  assert.deepEqual(calls, ['consume', 'finish', 'inspect'], 'refused calls never reached the original; no extra invocation');
  assert.ok(Object.isFrozen(original) && Object.getOwnPropertyDescriptor(original, 'consumePermit').writable === false, 'original unchanged');
  // a mutable port stays mutable; non-frozen stays non-frozen
  assert.ok(!Object.isFrozen(fixtureDb.guardFixturePort(ctx, { a() {} })));
});

test('IF-E1-23 T01 guardFixturePort over the ACTUAL compiled frozen runtime and operator factory objects', async () => {
  const { createUsageCustody } = cjs('../../../../../packages/commerce/usage-custody/dist/src/runtime-factory.js');
  const { createUsageCustodyOperator } = cjs('../../../../../packages/commerce/usage-custody/dist/src/operator.js');
  let txCount = 0;
  const database = { transaction: async () => { txCount += 1; throw new Error('inert-sentinel: no SQL'); } };
  const authorityFor = (role) => ({ role, target: {}, route: {}, fixtureActivation: null, verifyAdmission: async () => null, verifyTerminal: async () => null, verifyLegacyFact: () => ({ kind: 'unproved' }) });
  const runtime = createUsageCustody(database, authorityFor('runtime'));
  const operator = createUsageCustodyOperator(database, authorityFor('operator'), async () => { throw new Error('no lookup'); });
  assert.ok(Object.isFrozen(runtime) && Object.isFrozen(operator));
  const clock = { t: 0 };
  const ctx = { checkpoint: () => { if (clock.t >= 100) throw Object.assign(new Error('group-timeout'), { code: 'group-timeout' }); } };
  const runtimeKeys = Reflect.ownKeys(runtime); const operatorKeys = Reflect.ownKeys(operator);
  const snapshot = (o) => Reflect.ownKeys(o).map((k) => [k, Object.getOwnPropertyDescriptor(o, k).value]);
  const before = [snapshot(runtime), snapshot(operator)];
  const gr = fixtureDb.guardFixturePort(ctx, runtime); const go = fixtureDb.guardFixturePort(ctx, operator);
  assert.ok(Object.isFrozen(gr) && Object.isFrozen(go));
  assert.deepEqual(Reflect.ownKeys(gr), runtimeKeys); assert.deepEqual(Reflect.ownKeys(go), operatorKeys);
  for (const k of runtimeKeys) assert.equal(typeof gr[k], 'function', `runtime.${String(k)} accessible and callable`);
  for (const k of operatorKeys) assert.equal(typeof go[k], 'function', `operator.${String(k)} accessible and callable`);
  // live before D: the call reaches the inert transaction sentinel (the actual method ran)
  const live = await go.inspectOperation('op-1');
  assert.equal(txCount, 1, 'live inspectOperation entered the transaction sentinel');
  assert.equal(live.kind, 'refused');
  // at/after D: rejection BEFORE the transaction
  clock.t = 100;
  await assert.rejects(go.inspectOperation('op-1'), (e) => e.code === 'group-timeout');
  await assert.rejects(gr.inspectOperation('op-1'), (e) => e.code === 'group-timeout');
  assert.equal(txCount, 1, 'expired invocation never reaches the transaction');
  // runtime consumePermit: refusal is a synchronous throw, never a promise (the actual method is not async)
  assert.notEqual(runtime.consumePermit.constructor.name, 'AsyncFunction');
  let thrown = null; let returned;
  try { returned = gr.consumePermit({}); } catch (e) { thrown = e; }
  assert.equal(thrown?.code, 'group-timeout'); assert.equal(returned, undefined, 'synchronous refusal');
  // value custody: a sync accepted receipt and promise identity survive crossing D after admission
  clock.t = 0;
  const receipt = { kind: 'ok', value: 'receipt' }; const inFlight = Promise.resolve(receipt);
  const fake = Object.freeze({ consumePermit() { clock.t = 200; return receipt; }, finishAttempt() { clock.t = 200; return inFlight; } });
  const gf = fixtureDb.guardFixturePort(ctx, fake);
  assert.equal(gf.consumePermit(), receipt);
  clock.t = 0;
  assert.equal(gf.finishAttempt(), inFlight, 'the exact promise survives the crossing, unwrapped');
  assert.equal(await inFlight, receipt);
  assert.deepEqual([snapshot(runtime), snapshot(operator)], before, 'original ports unchanged');
});

test('IF-E1-22 T02 liveDeps.acquireSql forwards signal/deadline/now/cleanupDeadline/owns to createFixtureDb', async () => {
  const captured = [];
  const seams = {
    cmd: () => ({ ok: true, stdout: '', stderr: '' }),
    lazy: async (rel) => (rel === './fixture-db.mjs' ? { createFixtureDb: async (adm, d) => { captured.push(d); return Object.freeze({}); } } : esm(rel)),
    pkg: async (n) => ({ pg: { default: { Client: class {}, Pool: class {} } }, '@offscreen/db': { createDatabase() {} }, '@offscreen/db/migrate': { applyMigrations() {} } })[n],
  };
  const dir = privateDir();
  const live = qualify.liveDeps({ live: true, sourceSha: SHA, custodyDir: dir }, OK_ENV, seams);
  const ctl = { signal: new AbortController().signal, deadlineMs: 5, now: () => 1, cleanupDeadlineMs: 9, owns: () => true, journal: { child: () => ({ append() {} }) } };
  await live.fixtures.acquireSql({ ok: true, live: true, custodyDir: dir, sourceSha: SHA }, ctl);
  const d = captured[0];
  assert.equal(d.signal, ctl.signal); assert.equal(d.deadlineMs, 5); assert.equal(d.now, ctl.now); assert.equal(d.cleanupDeadlineMs, 9); assert.equal(d.owns, ctl.owns);
});

test('IF-E1-22 T02 createFixtureDb seam: no next grant after time crosses; release after an aborted case uses the fresh control; an unresolved registry withholds rm', async () => {
  const clock = { t: 0 };
  const setup = async () => {
    const b = await T05.build();
    const owner = b.deps.resource; const stats = { rel: 0, qs: [] };
    const origRel = owner.releasePostgresDockerResource;
    owner.releasePostgresDockerResource = async (x) => { stats.rel += 1; return origRel(x); };
    const created = await owner.createPostgresDockerResource();
    const obs = created.resource.adminObserver; const origConnect = obs.connectClient;
    obs.connectClient = async () => { const c = await origConnect(); const q = c.query; c.query = async (t, p) => { stats.qs.push(t); return q(t, p); }; return c; };
    return { b, stats };
  };
  const control = (D, G) => ({ signal: new AbortController().signal, deadlineMs: D, now: () => clock.t, cleanupDeadlineMs: G, owns: () => clock.t < G });
  // 1) deadline crossed by the second migration: no grant statement is ever sent
  clock.t = 0;
  const a = await setup(); let migs = 0;
  await assert.rejects(() => fixtureDb.createFixtureDb(ADM, { ...a.b.deps, ...control(100, 110), applyMigrations: async () => { migs += 1; if (migs === 2) clock.t = 105; } }), (e) => e.code === 'group-timeout');
  assert.ok(!a.stats.qs.some((t) => /CREATE ROLE|GRANT /.test(t)), 'no next grant after the deadline');
  assert.equal(a.stats.rel, 0); // partial cleanup path (not release) removed the fixture
  // 2) release after an aborted/expired case runs under the runner's fresh control
  clock.t = 0;
  const r = await setup();
  const ctx = await fixtureDb.createFixtureDb(ADM, { ...r.b.deps, ...control(100, 110) });
  const ac = new AbortController();
  ctx.attach({ signal: ac.signal, deadlineMs: 200, now: () => clock.t, cleanupDeadlineMs: 210, owns: () => false }); ac.abort(); clock.t = 300;
  assert.throws(() => ctx.checkpoint(), (e) => e.code === 'aborted');
  assert.equal(await ctx.release({ signal: new AbortController().signal, deadlineMs: 330, now: () => clock.t, cleanupDeadlineMs: 340, owns: () => true }), true);
  assert.equal(r.stats.rel, 1);
  // a release with no cleanup authority removes nothing and is not memoized
  clock.t = 0;
  const n = await setup();
  const c3 = await fixtureDb.createFixtureDb(ADM, { ...n.b.deps, ...control(100, 110) });
  clock.t = 500;
  assert.equal(await c3.release(), false); assert.equal(n.stats.rel, 0);
  // 3) an unresolved (failed) registry disposal withholds rm
  clock.t = 0;
  const u = await setup();
  const c4 = await fixtureDb.createFixtureDb(ADM, { ...u.b.deps, ...control(100, 110) });
  c4.registry.register('x', 'bad', async () => { throw new Error('dispose'); });
  assert.equal(await c4.release({ signal: new AbortController().signal, deadlineMs: 50, now: () => clock.t, cleanupDeadlineMs: 60, owns: () => true }), false);
  assert.equal(u.stats.rel, 0, 'no owner removal while a handle disposal failed');
});


// ---------------------------------------------------------------- IF-E1-22 T03: native phase/cleanup control (real createNativeFixture over functional fakes)
async function nativeRig(over = {}) {
  const qual = await esm('../../../../../packages/foundation/temporal-runtime/verification/qualification.mjs');
  const st = { nsOpts: [], assertOpts: [], targetOpts: [], starts: 0, describes: 0, terminates: 0, hostClosed: 0, hostStops: 0, status: over.status ?? 'RUNNING' };
  st.hostOpens = 0;
  const handle = {
    describe: async () => { st.describes += 1; return { status: { name: st.status } }; },
    terminate: async () => { st.terminates += 1; if (over.terminalAfterTerminate) st.status = 'TERMINATED'; },
  };
  const client = { workflowService: {}, workflow: { getHandle: over.getHandle ?? (() => handle), start: over.start ? async (...a) => { st.starts += 1; return over.start(...a); } : async () => { st.starts += 1; throw new Error('no'); } } };
  const nativeDeps = {
    namespaces: {
      createQualificationNamespace: (p, name, o) => { st.nsOpts.push(o); over.onNsCreate?.(st); return Object.freeze({ name, id: 'ns-id-9' }); },
      assertQualificationNamespaceAdmission: (a, o) => { st.assertOpts.push(o); return a; },
    },
    commands: { assertPlatformTarget: (p, o) => { st.targetOpts.push(o); return { ok: true }; } },
    qualification: { createCustody: qual.createCustody, verifyEndpointNamespace: over.verifyEndpoint ? async (...a) => over.verifyEndpoint(st, ...a) : async () => {} },
    runtime: { openTemporalHost: async () => (st.hostOpens += 1, { client, close: async () => { st.hostClosed += 1; }, stopWorker: async () => { st.hostStops += 1; return over.stopWorker ? over.stopWorker(st) : undefined; }, startWorker: async () => { over.onStartWorker?.(st); return {}; } }) },
    worker: { bundleWorkflowCode: async () => ({}) }, clientModule: over.clientModule ?? {},
  };
  const c = await composed({ nativeDeps, ...over.composed });
  return { c, st, client, handle, nativeDeps };
}
const rmCount = (c) => c.docker.filter((d) => d[1] === 'rm').length;
const jstub = () => { const j = { append() {}, child: () => j }; return j; };
function ctlOf(clock, D, G, o = {}) {
  const ac = new AbortController();
  return { ac, ctl: { signal: ac.signal, deadlineMs: D, now: () => clock.t, cleanupDeadlineMs: G, owns: () => clock.t < G, journal: jstub(), ...o } };
}
const nativeAdm = (c) => ({ ok: true, live: true, custodyDir: c.dir, sourceSha: SHA, address: '127.0.0.1:7233' });
const fresh = (clock, ms = 30_000, o = {}) => ({ signal: new AbortController().signal, deadlineMs: clock.t + ms, now: () => clock.t, cleanupDeadlineMs: clock.t + ms + 10_000, owns: () => true, ...o });

test('IF-E1-22 T03 required negative: real owned-Run callback + real registry; fulfilled cleanup {ok:false} fails disposal, composed close fails, SQL rm is zero', async () => {
  const { c, st } = await nativeRig();
  const clock = c.tm.clock; clock.t = 1000;
  const { ctl } = ctlOf(clock, 100_000, 110_000);
  const fx = await c.live.fixtures.acquireNative(nativeAdm(c), ctl);
  fx.native.owned.push({ workflowId: 'wf-1', runId: 'run-1' }); // an acknowledged owned Run; describe stays RUNNING after terminate (resolves normally)
  const direct = await fx.native.cleanup(fresh(clock));
  assert.equal(direct.ok, false, 'cleanup RESOLVES (not throws, not pending) with ok:false');
  assert.deepEqual(direct.unresolved, ['run-1']);
  const seen = []; const cc = fresh(clock, 30_000, { owns: () => { seen.push(1); return true; } });
  await assert.rejects(() => fx.close(cc), (e) => e.code === 'cleanup-ambiguous' && e.outcomes.registry === 'failed' && e.outcomes.sql === 'withheld');
  assert.ok(fx.native.registry.failed);
  const owned = fx.native.registry.results().find((r) => r.kind === 'owned-runs');
  assert.deepEqual([owned.ok, owned.code], [false, 'cleanup-ambiguous']);
  assert.ok(seen.length > 0, 'the fresh control reached the registered callback');
  assert.equal(rmCount(c), 0, 'SQL removal withheld');
  assert.ok(st.terminates >= 1 && st.hostClosed >= 1);
  await assert.rejects(() => fx.close(fresh(clock)), (e) => e.code === 'cleanup-ambiguous', 'memoized failure: a repeated close never reports success');
  assert.equal(rmCount(c), 0);
});

test('IF-E1-22 T03 positive control: ok:true cleanup (terminal after terminate) disposes, closes, and removes SQL exactly once', async () => {
  const { c, st } = await nativeRig({ terminalAfterTerminate: true });
  const clock = c.tm.clock; clock.t = 1000;
  const fx = await c.live.fixtures.acquireNative(nativeAdm(c), ctlOf(clock, 100_000, 110_000).ctl);
  fx.native.owned.push({ workflowId: 'wf-1', runId: 'run-1' });
  const out = await fx.close(fresh(clock));
  assert.deepEqual([out.native, out.registry, out.sql], ['closed', 'disposed', 'released']);
  assert.equal(rmCount(c), 1); assert.equal(st.terminates, 1);
  assert.equal(fx.native.registry.results().find((r) => r.kind === 'owned-runs').ok, true);
  assert.equal((await fx.close(fresh(clock))).sql, 'released', 'repeat returns the memoized success without a second rm');
  assert.equal(rmCount(c), 1);
});

test('IF-E1-22 T03 cleanup uses a fresh bounded control: expired control starts no describe/terminate and stays uncertain; derived when none supplied', async () => {
  const { c, st } = await nativeRig({ terminalAfterTerminate: true });
  const clock = c.tm.clock; clock.t = 1000;
  const fx = await c.live.fixtures.acquireNative(nativeAdm(c), ctlOf(clock, 100_000, 110_000).ctl);
  fx.native.owned.push({ workflowId: 'wf', runId: 'r' });
  const expired = fresh(clock, 1000); clock.t = 3000;
  assert.equal((await fx.native.cleanup(expired)).ok, false);
  assert.equal(st.describes, 0, 'no new effect after the cleanup deadline');
  // no control supplied: derived from the phase, capped inside its absolute grace
  clock.t = 1000;
  assert.equal((await fx.native.cleanup()).ok, true); assert.equal(st.terminates, 1);
  // after grace no authority: nothing is started
  st.status = 'RUNNING'; st.describes = 0; clock.t = 200_000;
  assert.equal((await fx.native.cleanup()).ok, false); assert.equal(st.describes, 0);
});

test('IF-E1-22 T03 namespace owner receives the clamped rich command: native 15000 default, explicit 30000, never above remaining; none at expiry', async () => {
  const { c, st } = await nativeRig();
  const clock = c.tm.clock; clock.t = 1000;
  const { ctl } = ctlOf(clock, 100_000, 110_000);
  const fx = await c.live.fixtures.acquireNative(nativeAdm(c), ctl);
  const run = st.nsOpts[0].run; assert.equal(typeof run, 'function');
  assert.equal(typeof st.assertOpts[0].run, 'function'); assert.equal(typeof st.targetOpts[0].run, 'function');
  const last = () => c.cmdOpts.at(-1)[1];
  run('kubectl', ['x']); assert.deepEqual([last().timeoutMs, last().rich], [15_000, true]);
  run('kubectl', ['x'], { timeoutMs: 30_000 }); assert.equal(last().timeoutMs, 30_000);
  clock.t = 99_500; run('kubectl', ['x'], { timeoutMs: 30_000 }); assert.equal(last().timeoutMs, 500, 'clamped to remaining');
  clock.t = 100_001; const n = c.cmdOpts.length; const r = run('kubectl', ['x']);
  assert.equal(c.cmdOpts.length, n, 'no spawn at/after D'); assert.deepEqual([r.ok, r.timedOut, r.skipped], [false, true, true]);
  // the whole control was forwarded to attach: a new phase control governs the shared command
  const next = { signal: new AbortController().signal, deadlineMs: 500_000, now: () => clock.t, cleanupDeadlineMs: 510_000, owns: () => true };
  fx.attach(next); run('kubectl', ['y']); assert.equal(c.cmdOpts.length, n + 1);
  assert.equal(last().timeoutMs, 15_000);
});

test('IF-E1-22 T03 devTarget: platform 15s default without a phase; a phase control clamps it', async () => {
  const seen = [];
  const lazy = async (rel) => (rel.endsWith('commands.mjs') ? { assertPlatformTarget: (p, o) => { o.run('kubectl', []); return { ok: true }; } } : esm(rel));
  const live = qualify.liveDeps({ live: true, sourceSha: SHA, custodyDir: privateDir() }, OK_ENV, { cmd: (c, a, o) => { seen.push(o); return { ok: true, status: 0, stdout: '', stderr: '', timedOut: false, missing: false }; }, lazy });
  await live.target.devTarget(); assert.deepEqual([seen.at(-1).timeoutMs, seen.at(-1).rich], [15_000, true]);
  const clock = { t: 0 };
  await live.target.devTarget({ signal: new AbortController().signal, deadlineMs: 4000, now: () => clock.t, cleanupDeadlineMs: 5000, owns: () => true });
  assert.equal(seen.at(-1).timeoutMs, 4000);
  const n = seen.length; clock.t = 4000;
  await live.target.devTarget({ signal: new AbortController().signal, deadlineMs: 4000, now: () => clock.t, cleanupDeadlineMs: 5000, owns: () => true });
  assert.equal(seen.length, n, 'expired: no command');
});

test('IF-E1-22 T03 attach forwards the whole control: next fake fetch, checkpoint and new Workflow start are refused at expiry; counts unchanged', async () => {
  const { c, st } = await nativeRig();
  const clock = c.tm.clock; clock.t = 1000;
  const fx = await c.live.fixtures.acquireNative(nativeAdm(c), ctlOf(clock, 100_000, 110_000).ctl);
  const caseCtl = ctlOf(clock, 50_000, 60_000);
  fx.attach(caseCtl.ctl);
  const body = { body: JSON.stringify({ tools: [] }), method: 'POST' };
  assert.equal((await fx.fake.fetch('http://x', body)).status, 200); assert.equal(fx.fake.count(), 1);
  clock.t = 50_000; // D reached with neither timer fired
  await assert.rejects(() => fx.fake.fetch('http://x', body), (e) => e.code === 'group-timeout'); assert.equal(fx.fake.count(), 1);
  assert.throws(() => fx.checkpoint(), (e) => e.code === 'group-timeout');
  const cases = await nativeCases.createNativeCases({});
  const direct = cases.find((x) => x.id === 'native-direct');
  const ctx = { ...fx, sql: { q: async () => [{ c: 0 }] }, native: fx.native };
  await assert.rejects(() => direct.run(ctx), (e) => e.code === 'group-timeout');
  assert.equal(st.starts, 0, 'no new Workflow start');
  clock.t = 1000; caseCtl.ac.abort();
  assert.throws(() => fx.checkpoint(), (e) => e.code === 'aborted');
});

test('IF-E1-22 T03 phase fence suppresses obsolete native custody writes; an acknowledgment inside [D,G) is recorded', async () => {
  const { c } = await nativeRig();
  const clock = c.tm.clock; clock.t = 1000;
  let owns = true;
  const { ctl } = ctlOf(clock, 100_000, 110_000, { owns: () => owns });
  const fx = await c.live.fixtures.acquireNative(nativeAdm(c), ctl);
  const rows = () => c.custodyRows.length;
  const before = rows();
  fx.native.custody.best('x-test', undefined, { a: 1 }); assert.equal(rows(), before + 1);
  clock.t = 105_000; // past D, inside grace, still owned: the acknowledgment is recorded
  fx.native.custody.best('x-test', undefined, { a: 2 }); assert.equal(rows(), before + 2);
  owns = false; // fenced / transferred
  fx.native.custody.best('x-test', undefined, { a: 3 }); assert.equal(rows(), before + 2, 'obsolete phase writes nothing');
  assert.equal(c.custodyRows.some((r) => r.a === 3), false);
});

test('IF-E1-22 T03 until: monotonic remaining, checkpoint before predicate and sleep, sleep clamped to remaining; owner-run signals/cancel are checkpointed in source', () => {
  const src = srcText('./native-cases.mjs');
  const u = src.slice(src.indexOf('async function until'), src.indexOf('// Case machinery'));
  assert.ok(!/Date\.now/.test(u) && /performance\.now/.test(u));
  assert.ok(u.indexOf('checkpoint') < u.indexOf('await fn()') && /Math\.min\(250, left\)/.test(u));
  for (const m of [/ctx\.checkpoint\?\.\(\);\s*await run\.handle\.signal\('if-e1-release'\)/g, /ctx\.checkpoint\?\.\(\);\s*await run\.handle\.signal\('if-e1-continue'\)/g]) assert.ok(m.test(src), String(m));
  assert.ok(/ctx\.checkpoint\?\.\(\);[^\n]*\n\s*const op = ctx\.native\.custody\.intent\('cleanup-intent'[^\n]*'cancel'[^\n]*\n\s*await run\.handle\.cancel\(\)/.test(src));
  assert.ok(/checkpoint\?\.\(\);[^\n]*\n\s*counter\.n \+= 1;\n\s*const text = bodyFor/.test(src), 'fake fetch checks before counting');
});

test('IF-E1-22 T03 composed seam: native case ignoring abort across D and G: FAIL group-timeout, no destructive close/rm, fake provider and custody refuse afterward', async () => {
  let fxRef = null;
  const { c } = await nativeRig({ composed: { runResult: (id, fx) => { if (id !== 'native-direct') return undefined; fxRef = fx; return new Promise(() => {}); } } });
  const r = await c.run('native');
  assert.equal(r.verdict, 'FAIL');
  assert.equal(r.cases.find((x) => x.id === 'native-direct').code, 'group-timeout');
  assert.equal(r.cases.find((x) => x.id === 'native-read').status, 'NOT RUN');
  assert.ok(r.owned.some((o) => /^native/.test(o.resourceId) && o.state === 'unresolved'), JSON.stringify(r.owned));
  const nativeRm = rmCount(c);
  assert.equal(nativeRm, 0, 'no destructive native close or SQL removal while the case may still perform effects');
  const before = fxRef.fake.count();
  await assert.rejects(() => fxRef.fake.fetch('http://x', { body: JSON.stringify({}) }), (e) => ['group-timeout', 'aborted'].includes(e.code));
  assert.equal(fxRef.fake.count(), before);
  const rows = c.custodyRows.length; fxRef.native.custody.best('late', undefined, { z: 1 });
  assert.equal(c.custodyRows.length, rows, 'obsolete custody write suppressed after the fence');
});

// ---------------------------------------------------------------- IF-E1-22 T04: native late acknowledgment and checkpointed signal/cancel (real createNativeFixture seam)
const nsRows = (c) => c.custodyRows.filter((r) => JSON.stringify(r).includes('namespace-admitted'));
const recJournal = () => { const ev = []; const mk = (via) => ({ append: (e) => { ev.push({ ...e, via }); }, child: (n) => mk(`${via}/${n}`) }); return { ev, j: mk('root') }; };

test('IF-E1-22 T04 native late acknowledgment: namespace ID acknowledged in [D,G) is recorded exactly once; at/after G the fixture writes nothing', async () => {
  // [D,G): the namespace owner returns after D with neither timer fired; ownership still holds
  const tm = makeTimers();
  const a = await nativeRig({ composed: { tm }, onNsCreate: () => { tm.clock.t = 105_000; } });
  tm.clock.t = 1000;
  const ja = recJournal();
  await assert.rejects(() => a.c.live.fixtures.acquireNative(nativeAdm(a.c), ctlOf(tm.clock, 100_000, 110_000, { journal: ja.j }).ctl), (e) => e.code === 'group-timeout');
  assert.equal(nsRows(a.c).length, 1, 'the acknowledged namespace row is recorded once');
  assert.equal(ja.ev.filter((e) => e.event === 'resource-acquired' && e.ownerReceiptId === 'ns-id-9').length, 1, 'single journal acknowledgment of the exact namespace ID');
  assert.equal(a.st.hostOpens, 0, 'no further native effect after the deadline');
  assert.equal(a.st.starts, 0);
  // at/after G: ownership is gone; custody row is suppressed and no host/start effect occurs
  const tm2 = makeTimers();
  const b = await nativeRig({ composed: { tm: tm2 }, onNsCreate: () => { tm2.clock.t = 115_000; } });
  tm2.clock.t = 1000;
  await assert.rejects(() => b.c.live.fixtures.acquireNative(nativeAdm(b.c), ctlOf(tm2.clock, 100_000, 110_000).ctl), (e) => e.code === 'group-timeout');
  assert.equal(nsRows(b.c).length, 0, 'after G the acknowledgment is not appended to custody');
  assert.equal(b.st.hostOpens, 0); assert.equal(b.st.starts, 0); assert.equal(b.st.terminates, 0);
});

test('IF-E1-22 T04 native late acknowledgment through the real runner: [D,G) one acknowledgment retained, at/after G inert; no timers fired', async () => {
  for (const [adv_, inside] of [[95_000, true], [200_000, false]]) {
    const tm = makeTimers();
    const rig = await nativeRig({ composed: { tm }, onNsCreate: () => { tm.clock.t += adv_; } });
    const r = await rig.c.run('native');
    assert.notEqual(r.verdict, 'PASS');
    assert.equal(tm.timers.some((t) => t.fired), false, 'neither timer fired');
    const nsAcks = readJournal(r.journal.path).filter((e) => e.event === 'resource-acquired' && String(e.ownerReceiptId) === 'ns-id-9');
    if (inside) assert.equal(nsAcks.length, 1, 'exactly one acknowledgment inside [D,G)');
    else assert.equal(nsAcks.length, 0, 'inert at/after G: no acknowledgment lifecycle event');
    assert.equal(rig.st.hostOpens, 0); assert.equal(rig.st.starts, 0);
    assert.equal(qualify.verifyJournalCorrespondence(r, r.journal.path).ok, true);
    assert.equal(rmCount(rig.c) <= 1, true);
    if (!inside) assert.equal(rig.c.custodyRows.filter((x) => JSON.stringify(x).includes('namespace-admitted')).length, 0);
  }
});

test('IF-E1-22 T04 signal and cancel are refused at/after the deadline through the real native-unbound and native-cancel case code (no source-order assertion)', async () => {
  for (const which of ['native-unbound', 'native-cancel']) {
    const tm = makeTimers();
    const counts = { signal: 0, cancel: 0, result: 0 };
    const mkHandle = (workflowId, runId) => ({
      workflowId, runId,
      describe: async () => ({ workflowId, runId, taskQueue: nativeCases.NATIVE_QUEUE, type: nativeCases.NATIVE_WORKFLOW_TYPE, status: { name: 'RUNNING' } }),
      signal: async () => { counts.signal += 1; }, cancel: async () => { counts.cancel += 1; }, result: async () => { counts.result += 1; return {}; },
      fetchHistory: async () => ({ events: [] }),
    });
    let seq = 0; const handles = new Map();
    const rig = await nativeRig({
      composed: { tm }, clientModule: { WorkflowIdConflictPolicy: { FAIL: 1 }, WorkflowIdReusePolicy: { REJECT_DUPLICATE: 2 } },
      start: async (type, o) => { seq += 1; const h = mkHandle(o.workflowId, `run-${seq}`); handles.set(o.workflowId, h); return { firstExecutionRunId: h.runId }; },
      getHandle: (wf, run) => handles.get(wf) ?? mkHandle(wf, run),
    });
    const clock = tm.clock; clock.t = 1000;
    const caseCtl = ctlOf(clock, 50_000, 60_000);
    const fx = await rig.c.live.fixtures.acquireNative(nativeAdm(rig.c), ctlOf(clock, 100_000, 110_000).ctl);
    fx.attach(caseCtl.ctl);
    // the deadline is crossed (no timer) at the exact point immediately before the signal / the cancel request
    const cross = () => { clock.t = 50_000; };
    const harness = {
      ports: async () => ({ runtime: { resolveInvocation() {}, reserveAttempt() {}, authorizeDispatch() {}, consumePermit() {}, finishAttempt() {} } }),
      newScenario: async () => ({ operationId: 'op', accountId: 'a', runId: 'r' }),
      open: async () => ({ kind: 'ok' }),
      operationNative: async (id) => { const h = [...handles.values()].at(-1); return { workflowId: h.workflowId, runNativeId: h.runId, namespaceId: fx.native.admission.id }; },
      attemptCounts: async () => ({ attempts: 0, settled: 0 }), closeOperation: async () => ({ kind: 'ok' }),
    };
    const sql = { q: async (t) => { if (/count\(\*\)::int c FROM inference_attempt WHERE operation_id/.test(t)) { cross(); return [{ c: 1 }]; } return /unresolved|state IN \('dispatched','uncertain'\) AND o\.state/.test(t) ? [{ c: 0 }] : [{ c: 0, s: '0', r: '0' }]; } };
    let armed = which === 'native-cancel';
    const fake = { count: () => 0, setMode() {}, releaseHold() {}, arrived: async () => { return undefined; }, fetch: async () => ({}) };
    const origStart = fx.native.startWorker;
    const native = { ...fx.native, startWorker: async () => { if (which === 'native-unbound') cross(); return {}; }, stopWorker: async () => {} };
    const ctx = { ...fx, native, sql, harness, fake };
    const c = (await nativeCases.createNativeCases({})).find((x) => x.id === which);
    await assert.rejects(() => c.run(ctx), (e) => e.code === 'group-timeout', which);
    // native-cancel legitimately sends the pre-deadline release signal; the post-deadline cancel (and for unbound the release) is refused
    assert.equal(counts.signal, which === 'native-cancel' ? 1 : 0, `${which}: no signal sent at/after D`);
    assert.equal(counts.cancel, 0, `${which}: no cancel sent at/after D`);
    void armed; void origStart;
  }
});

// ---------------------------------------------------------------- IF-E1-23 T02: native cleanup authority (real composed acquisition + real createNativeFixture/native cases)
const deferred = () => { let resolve; let reject; const promise = new Promise((a, b) => { resolve = a; reject = b; }); return { promise, resolve, reject }; };

test('IF-E1-23 T02 endpoint rejection while cleanup is authorized drains the registered worker and host through the composed owner (no direct close)', async () => {
  const rig = await nativeRig({ verifyEndpoint: async () => { throw Object.assign(new Error('endpoint-refused'), { code: 'endpoint-refused' }); } });
  const clock = rig.c.tm.clock; clock.t = 1000;
  await assert.rejects(() => rig.c.live.fixtures.acquireNative(nativeAdm(rig.c), ctlOf(clock, 100_000, 110_000).ctl), (e) => e.code === 'endpoint-refused' || e.code === 'setup-failed');
  assert.equal(rig.st.hostStops, 1, 'registered worker disposed exactly once by the composed registry');
  assert.equal(rig.st.hostClosed, 1, 'registered host/client closed exactly once (not a second direct close)');
  assert.ok(!/host\.close\(\)\.catch/.test(srcText('./native-cases.mjs')), 'no direct host.close catch remains around endpoint verification');
});

test('IF-E1-23 T02 endpoint rejection continuing after G (direct acquisition): zero stop/close/rm, withheld outcomes', async () => {
  const gate = deferred();
  const rig = await nativeRig({ verifyEndpoint: () => gate.promise });
  const clock = rig.c.tm.clock; clock.t = 1000;
  const ja = recJournal();
  const p = rig.c.live.fixtures.acquireNative(nativeAdm(rig.c), ctlOf(clock, 100_000, 110_000, { journal: ja.j }).ctl);
  const settled = p.then(() => null, (e) => e);
  await flush();
  clock.t = 115_000; // fence: the setup phase no longer owns anything
  const rows = rig.c.custodyRows.length; const events = ja.ev.length; const rms = rmCount(rig.c);
  gate.reject(Object.assign(new Error('late'), { code: 'late-refusal' }));
  const err = await settled;
  assert.ok(err, 'setup failed');
  assert.deepEqual([rig.st.hostStops, rig.st.hostClosed, rmCount(rig.c) - rms], [0, 0, 0], 'no new worker stop, host close or container rm at/after G');
  assert.deepEqual(err.outcomes, { native: 'withheld', registry: 'withheld', sql: 'withheld' });
  assert.equal(rig.c.custodyRows.length, rows); assert.equal(ja.ev.length, events, 'no journal append after the fence');
});

test('IF-E1-23 T02 endpoint rejection through the real runner after fence/finalization: sealed journal and unresolved owner custody are unchanged, nothing is shut down', async () => {
  const gate = deferred();
  const rig = await nativeRig({ verifyEndpoint: () => gate.promise });
  const r = await rig.c.run('native');
  assert.notEqual(r.verdict, 'PASS');
  assert.ok(r.owned.some((o) => o.state === 'unresolved'), JSON.stringify(r.owned));
  const sealed = readFileSync(r.journal.path); const rows = rig.c.custodyRows.length; const rms = rmCount(rig.c);
  gate.reject(Object.assign(new Error('late'), { code: 'late-refusal' }));
  await flush(); await flush();
  assert.deepEqual([rig.st.hostStops, rig.st.hostClosed, rmCount(rig.c) - rms], [0, 0, 0]);
  assert.ok(readFileSync(r.journal.path).equals(sealed), 'sealed journal bytes unchanged');
  assert.equal(rig.c.custodyRows.length, rows);
});

/** Real createNativeFixture through composed acquisition + the REAL native-cancel case code with the ACTUAL native.stopWorker (not stubbed). */
async function cancelRig({ known = true, over = {} } = {}) {
  const counts = { signal: 0, cancel: 0, result: 0 };
  const gates = { cancel: deferred() };
  const mkHandle = (workflowId, runId) => ({
    workflowId, runId,
    describe: async () => ({ workflowId, runId, taskQueue: nativeCases.NATIVE_QUEUE, type: nativeCases.NATIVE_WORKFLOW_TYPE, status: { name: 'RUNNING' } }),
    signal: async () => { counts.signal += 1; }, cancel: async () => { counts.cancel += 1; return gates.cancel.promise; }, result: async () => { counts.result += 1; return {}; },
    fetchHistory: async () => ({ events: [] }),
  });
  let seq = 0; const handles = new Map();
  const rig = await nativeRig({
    clientModule: { WorkflowIdConflictPolicy: { FAIL: 1 }, WorkflowIdReusePolicy: { REJECT_DUPLICATE: 2 } },
    start: async (type, o) => { seq += 1; const h = mkHandle(o.workflowId, `run-${seq}`); handles.set(o.workflowId, h); return { firstExecutionRunId: h.runId }; },
    getHandle: (wf, run) => handles.get(wf) ?? mkHandle(wf, run), ...over,
  });
  const clock = rig.c.tm.clock; clock.t = 1000;
  let lost = false;
  const caseCtl = ctlOf(clock, 50_000, 60_000, { owns: () => clock.t < 60_000 && !lost });
  const fx = await rig.c.live.fixtures.acquireNative(nativeAdm(rig.c), ctlOf(clock, 100_000, 110_000).ctl);
  fx.attach(caseCtl.ctl);
  const harness = {
    ports: async () => ({ runtime: { resolveInvocation() {}, reserveAttempt() {}, authorizeDispatch() {}, consumePermit() {}, finishAttempt() {} } }),
    newScenario: async () => ({ operationId: 'op', accountId: 'a', runId: 'r' }),
    open: async () => ({ kind: 'ok' }),
    operationNative: async () => { const h = [...handles.values()].at(-1); return { workflowId: h.workflowId, runNativeId: h.runId, namespaceId: fx.native.admission.id }; },
    attemptCounts: async () => ({ attempts: 0, settled: 0 }), closeOperation: async () => ({ kind: 'ok' }),
  };
  const sql = { q: async (t) => (/count\(\*\)::int c FROM inference_attempt WHERE operation_id/.test(t) ? [{ c: 1 }] : /unresolved|state IN \('dispatched','uncertain'\) AND o\.state/.test(t) ? [{ c: 0 }] : [{ c: 0, s: '0', r: '0' }]) };
  const fake = { count: () => 0, setMode() {}, releaseHold() {}, arrived: async () => undefined, fetch: async () => ({}) };
  const ctx = { ...fx, sql, harness, fake }; // `native` is the ACTUAL fixture API: its own checkpoint, cleanup derivation and host.stopWorker
  const cancelCase = (await nativeCases.createNativeCases({})).find((x) => x.id === 'native-cancel');
  return { rig, clock, ctx, cancelCase, gates, counts, lose: () => { lost = true; }, st: rig.st, fx };
}

test('IF-E1-23 T02 actual native-cancel: continuation resuming at/after G (or after ownership loss) starts NO new worker stop or host close and cannot pass', async () => {
  for (const mode of ['after-G', 'lost-ownership']) {
    const t = await cancelRig();
    const p = t.cancelCase.run(t.ctx).then(() => ({ ok: true }), (e) => ({ ok: false, e }));
    await flush();
    assert.equal(t.counts.cancel, 1, 'the cancel request was sent before the deadline');
    if (mode === 'after-G') t.clock.t = 65_000; else { t.lose(); t.clock.t = 55_000; } // lost ownership while still < G
    t.gates.cancel.resolve();
    const out = await p;
    assert.equal(out.ok, false, `${mode}: the case cannot succeed`);
    assert.equal(out.e.code, 'group-timeout', mode);
    assert.equal(t.st.hostStops, 0, `${mode}: no new worker stop`); assert.equal(t.st.hostClosed, 0, `${mode}: no host close`);
    assert.equal(rmCount(t.rig.c), 0);
  }
});

test('IF-E1-23 T02 actual native-cancel: expired ordinary phase inside grace still performs ONE bounded cleanup stop, then the case still fails (no ordinary effect after expiry)', async () => {
  const t = await cancelRig();
  const p = t.cancelCase.run(t.ctx).then(() => ({ ok: true }), (e) => ({ ok: false, e }));
  await flush();
  t.clock.t = 55_000; // [D,G): ordinary phase expired, cleanup authority intact
  t.gates.cancel.resolve();
  const out = await p;
  assert.equal(t.st.hostStops, 1, 'bounded cleanup stop reached the host exactly once');
  assert.equal(t.st.hostClosed, 0);
  assert.equal(out.ok, false); assert.equal(out.e.code, 'group-timeout', 'the checkpoint after cleanup refuses every ordinary RPC/SQL effect');
});

test('IF-E1-23 T02 native-cancel finally: a cleanup stop FAILURE is not swallowed and the redundant second stop is gone', async () => {
  const t = await cancelRig({ over: { stopWorker: () => { throw Object.assign(new Error('stop-failed'), { code: 'stop-failed' }); } } });
  const p = t.cancelCase.run(t.ctx).then(() => ({ ok: true }), (e) => ({ ok: false, e }));
  await flush();
  t.gates.cancel.resolve(); // within D
  const out = await p;
  assert.equal(out.ok, false); assert.equal(out.e.code, 'stop-failed');
  assert.equal(t.st.hostStops, 1, 'one attempt only');
  const src = srcText('./native-cases.mjs');
  assert.ok(!/stopWorker\(\)\.catch/.test(src), 'no swallowed stop remains in native-cases');
});

test('IF-E1-23 T02 stopWorker: ordinary stop is admitted before the host call (rejection, never invoked at/after D); cleanup stop never at/after G; started stop settles later; isolated fixture unchanged', async () => {
  const gate = deferred();
  const t = await cancelRig({ over: { stopWorker: (st) => (st.hostStops === 2 ? gate.promise : undefined) } });
  const api = t.fx.native;
  assert.equal(await api.stopWorker(), undefined); // live: ordinary stop reaches the host and returns its actual result
  assert.equal(t.st.hostStops, 1);
  const started = api.stopWorker({ cleanup: true }); // second host call returns the deferred promise (admitted while live)
  assert.equal(t.st.hostStops, 2);
  t.clock.t = 70_000; // at/after G: the already admitted stop is not interrupted and no new effects occur
  gate.resolve('stopped-late');
  assert.equal(await started, 'stopped-late', 'actual host result returned');
  await assert.rejects(() => api.stopWorker(), (e) => e.code === 'group-timeout');
  await assert.rejects(() => api.stopWorker({ cleanup: true }), (e) => e.code === 'group-timeout');
  assert.equal(t.st.hostStops, 2, 'refusals never reached the host');
  // an ordinary stop at/after D but inside grace is refused, the cleanup mode is not
  t.clock.t = 55_000;
  await assert.rejects(() => api.stopWorker(), (e) => e.code === 'group-timeout');
  assert.equal(t.st.hostStops, 2);
  // isolated no-control fixture (no phase): both modes call the host
  const iso = await nativeRig();
  const fx = await nativeCases.createNativeFixture({ address: '127.0.0.1:7233', attemptId: 'x1', recordCustody: () => undefined }, iso.nativeDeps);
  await fx.stopWorker(); await fx.stopWorker({ cleanup: true });
  assert.equal(iso.st.hostStops, 2);
});
