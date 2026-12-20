// USG-49 measurement: loads a synthetic Usage history into a disposable PostgreSQL, proves it is
// reconciled, times the real Usage functions against it and records the plans of their statements.
//
//   USAGE_TEST_ADMIN_URL=postgres://postgres:<pw>@127.0.0.1:<port>/postgres \
//     node measure.mjs --operations 1000000 --receipt receipts/usg49-1m.json
//
// Needs `pnpm --filter @offscreen/usage build` and the test build (`tsc -p tsconfig.test.json`
// in packages/commerce/usage) first. The fixture creates a fresh database with the real migration
// history and drops it at the end.
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import os from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

const here = dirname(fileURLToPath(import.meta.url));
const usageDir = resolve(
  here,
  '../../../../../../../../packages/commerce/usage',
);
const require = createRequire(join(usageDir, 'package.json'));
const { createTestDatabase } = require(
  join(usageDir, 'build/test/fixtures/database.js'),
);
const { assertReconciled } = require(
  join(usageDir, 'build/test/fixtures/reconcile.js'),
);
const composition = require('@offscreen/usage/composition');
const { financeTransaction } = composition;
const pg = createRequire(require.resolve('@offscreen/db'))('pg');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback;
};
const OPERATIONS = Number(arg('operations', '1000000'));
const TARGET_OPS = 1700;
const ACCOUNTS = Math.max(100, Math.floor(OPERATIONS / 100));
const SAMPLES = Number(arg('samples', '300'));
const WORST_SAMPLES = Number(arg('worst-samples', '200'));
const RATE = Number(arg('rate', '20'));
const SECONDS = Number(arg('seconds', '60'));
const receiptPath = resolve(arg('receipt', join(here, 'receipts/usg49.json')));

const receipt = {
  objective: 'USG-49',
  operations: OPERATIONS,
  accounts: ACCOUNTS,
  targetOperations: TARGET_OPS,
};
const now = () => Number(process.hrtime.bigint()) / 1e6;
const log = (...m) => console.log(new Date().toISOString(), ...m);

function stats(samples) {
  const s = [...samples].sort((a, b) => a - b);
  const q = (p) => s[Math.min(s.length - 1, Math.ceil(p * s.length) - 1)];
  const r = (x) => Math.round(x * 1000) / 1000;
  return {
    n: s.length,
    p50: r(q(0.5)),
    p95: r(q(0.95)),
    p99: r(q(0.99)),
    max: r(s[s.length - 1]),
  };
}

const BULK_ROUTE = { source: 'llm', provider: 'openrouter', item: 'model-a' };
const WORST_ROUTES = Array.from({ length: 8 }, (_, i) => ({
  source: `w-src-${i + 1}`,
  provider: `w-prov-${i + 1}`,
  item: `w-item-${i + 1}`,
}));

/** One operation as a list of timed steps; each step is one financeTransaction. */
function makeOperation(db, accountId, routes) {
  const state = { attempts: [] };
  const run = async (name, body) => {
    const t = now();
    const result = await financeTransaction(db, body);
    const ms = now() - t;
    if (result.status !== 'committed')
      throw new Error(`${name}: ${JSON.stringify(result)}`);
    return { name, ms, value: result.value };
  };
  const steps = [];
  steps.push(async () => {
    const r = await run('open', (tx, fin) =>
      composition.openOperation(tx, fin, {
        taskKey: `m-${randomUUID()}`,
        mode: 'scripted',
        accountId,
        allocations: routes.map((x) => ({ ...x, maxMicrousd: 5000n })),
        maxAttempts: 20,
        deadline: new Date(Date.now() + 3600_000).toISOString(),
        actorId: 'measure',
        purpose: 'story-play',
        storyId: null,
      }),
    );
    if (r.value.status !== 'opened')
      throw new Error(`open: ${JSON.stringify(r.value)}`);
    state.operationId = r.value.operationId;
    return r;
  });
  steps.push(async () => {
    const r = await run('bind', (tx, fin) =>
      composition.bindExecution(tx, fin, {
        operationId: state.operationId,
        execution: 'exec',
      }),
    );
    if (r.value.status !== 'bound')
      throw new Error(`bind: ${JSON.stringify(r.value)}`);
    return r;
  });
  routes.forEach((route, i) => {
    steps.push(async () => {
      const r = await run('reserve', (tx, fin) =>
        composition.reserveAttempt(tx, fin, {
          operationId: state.operationId,
          execution: 'exec',
          attemptKey: `k${i}`,
          ...route,
          amountMicrousd: 4000n,
        }),
      );
      if (r.value.status !== 'reserved')
        throw new Error(`reserve: ${JSON.stringify(r.value)}`);
      state.attempts[i] = r.value.attemptId;
      return r;
    });
    steps.push(async () => {
      const r = await run('authorize', (tx, fin) =>
        composition.authorizeAttempt(tx, fin, {
          attemptId: state.attempts[i],
          execution: 'exec',
        }),
      );
      if (r.value.status !== 'authorized')
        throw new Error(`authorize: ${JSON.stringify(r.value)}`);
      return r;
    });
    steps.push(async () => {
      const r = await run('settle', (tx, fin) =>
        composition.settleAttempt(tx, fin, {
          attemptId: state.attempts[i],
          outcome: {
            kind: 'charged',
            costUsd: '0.003',
            effectId: `e-${randomUUID()}`,
          },
        }),
      );
      if (r.value.status !== 'settled')
        throw new Error(`settle: ${JSON.stringify(r.value)}`);
      return r;
    });
  });
  steps.push(async () => {
    const r = await run('close', (tx, fin) =>
      composition.closeOperation(tx, fin, {
        operationId: state.operationId,
        execution: 'exec',
        outcome: 'delivered',
      }),
    );
    if (r.value.status !== 'closed')
      throw new Error(`close: ${JSON.stringify(r.value)}`);
    return r;
  });
  return steps;
}

async function timedRuns(label, db, nextAccount, routes, warm, n) {
  const byPhase = {};
  const totals = [];
  for (let i = 0; i < warm + n; i += 1) {
    let total = 0;
    for (const step of makeOperation(db, nextAccount(), routes)) {
      const { name, ms } = await step();
      total += ms;
      if (i >= warm) (byPhase[name] ??= []).push(ms);
    }
    if (i >= warm) totals.push(total);
  }
  const out = {
    warmUpOperations: warm,
    operations: n,
    allocationsPerOperation: routes.length,
    phases: {},
  };
  for (const [name, samples] of Object.entries(byPhase))
    out.phases[name] = stats(samples);
  out.operationTotal = stats(totals);
  log(
    label,
    JSON.stringify(out.phases),
    'total',
    JSON.stringify(out.operationTotal),
  );
  return out;
}

async function throughput(label, db, nextAccount, routes) {
  const interval = 1000 / RATE;
  const latencies = [];
  const byPhase = {};
  let queue = [];
  let lagMax = 0;
  let lateStarts = 0;
  const start = now();
  let i = 0;
  while (now() - start < SECONDS * 1000) {
    const due = start + i * interval;
    const wait = due - now();
    if (wait > 0) await sleep(wait);
    else {
      lagMax = Math.max(lagMax, -wait);
      if (-wait > interval) lateStarts += 1;
    }
    if (queue.length === 0) queue = makeOperation(db, nextAccount(), routes);
    const { name, ms } = await queue.shift()();
    latencies.push(ms);
    (byPhase[name] ??= []).push(ms);
    i += 1;
  }
  const elapsed = (now() - start) / 1000;
  const out = {
    targetChangesPerSecond: RATE,
    seconds: Math.round(elapsed * 10) / 10,
    changes: i,
    achievedChangesPerSecond: Math.round((i / elapsed) * 100) / 100,
    changesStartedMoreThanOneIntervalLate: lateStarts,
    maxStartLagMs: Math.round(lagMax * 1000) / 1000,
    allChanges: stats(latencies),
    phases: {},
  };
  for (const [name, samples] of Object.entries(byPhase))
    out.phases[name] = stats(samples);
  log(
    label,
    JSON.stringify(out.allChanges),
    'achieved',
    out.achievedChangesPerSecond,
    '/s',
  );
  return out;
}

/** Splits load.sql into statements; it contains no semicolon inside a statement or comment. */
function loadStatements() {
  return readFileSync(join(here, 'load.sql'), 'utf8')
    .replaceAll('{{ACCOUNTS}}', String(ACCOUNTS))
    .replaceAll('{{TARGET}}', String(TARGET_OPS))
    .replaceAll('{{BULK}}', String(OPERATIONS - TARGET_OPS))
    .split(/;\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s.replace(/--.*$/gm, '').trim() !== '');
}

const TABLES = [
  'usage_account',
  'usage_limit',
  'usage_limit_change',
  'usage_limit_window',
  'usage_operation_window',
  'usage_operation',
  'usage_allocation',
  'usage_attempt',
  'usage_settlement',
  'usage_meter',
  'usage_meter_day',
  'usage_flag',
];
const LARGE = new Set([
  'usage_operation',
  'usage_allocation',
  'usage_attempt',
  'usage_settlement',
  'usage_meter',
  'usage_meter_day',
  'usage_limit_window',
  'usage_operation_window',
]);

async function sizes(admin) {
  const out = {};
  for (const t of TABLES) {
    const { rows } = await admin.query(
      `select (select count(*) from ${t}) as rows, pg_total_relation_size('${t}') as bytes`,
    );
    out[t] = { rows: Number(rows[0].rows), bytes: Number(rows[0].bytes) };
  }
  return out;
}

/** Runs one worst-case operation and a typical one in a transaction that is rolled back, recording every statement. */
async function captureStatements(db, accountId, routes) {
  const captured = [];
  let phase = 'setup';
  const original = pg.Client.prototype.query;
  pg.Client.prototype.query = function patched(config, ...rest) {
    const text = typeof config === 'string' ? config : config?.text;
    if (
      typeof text === 'string' &&
      /^\s*(select|insert|update|with)\b/i.test(text)
    ) {
      const values =
        typeof config === 'string' ? rest[0] : (config.values ?? rest[0]);
      captured.push({
        phase,
        text,
        values: Array.isArray(values) ? values : [],
      });
    }
    return original.call(this, config, ...rest);
  };
  const state = {};
  try {
    await financeTransaction(db, async (tx, fin) => {
      phase = 'open';
      const o = await composition.openOperation(tx, fin, {
        taskKey: `cap-${randomUUID()}`,
        mode: 'scripted',
        accountId,
        allocations: routes.map((x) => ({ ...x, maxMicrousd: 5000n })),
        maxAttempts: 20,
        deadline: new Date(Date.now() + 3600_000).toISOString(),
        actorId: 'measure',
        purpose: 'story-play',
        storyId: null,
      });
      state.operationId = o.operationId;
      phase = 'bind';
      await composition.bindExecution(tx, fin, {
        operationId: o.operationId,
        execution: 'exec',
      });
      phase = 'reserve';
      const r = await composition.reserveAttempt(tx, fin, {
        operationId: o.operationId,
        execution: 'exec',
        attemptKey: 'k0',
        ...routes[0],
        amountMicrousd: 4000n,
      });
      phase = 'authorize';
      await composition.authorizeAttempt(tx, fin, {
        attemptId: r.attemptId,
        execution: 'exec',
      });
      phase = 'settle';
      await composition.settleAttempt(tx, fin, {
        attemptId: r.attemptId,
        outcome: {
          kind: 'charged',
          costUsd: '0.003',
          effectId: `e-${randomUUID()}`,
        },
      });
      phase = 'close';
      await composition.closeOperation(tx, fin, {
        operationId: o.operationId,
        execution: 'exec',
        outcome: 'delivered',
      });
      throw new Error('rollback-capture');
    });
  } catch (error) {
    if (error.message !== 'rollback-capture') throw error;
  } finally {
    pg.Client.prototype.query = original;
  }
  return captured;
}

async function explainAll(admin, captured) {
  const seen = new Set();
  const out = [];
  await admin.query('begin');
  await admin.query("set local lock_timeout = '5s'");
  for (const c of captured) {
    const key = `${c.phase}\u0000${c.text}`;
    if (
      c.text.includes('advisory') ||
      c.text.includes('set_config') ||
      c.text.includes('clock_timestamp') ||
      seen.has(key)
    )
      continue;
    seen.add(key);
    const { rows } = await admin.query({
      text: `explain (analyze, buffers) ${c.text}`,
      values: c.values,
    });
    const plan = rows.map((r) => r['QUERY PLAN']);
    const text = plan.join('\n');
    const seqScans = [...text.matchAll(/Seq Scan on (\w+)/g)].map((m) => m[1]);
    const execution = Number(/Execution Time: ([\d.]+) ms/.exec(text)?.[1]);
    const top =
      /Buffers: shared (.*)/.exec(plan[1] ?? plan[0] ?? '')?.[1] ?? null;
    out.push({
      phase: c.phase,
      statement: c.text.replace(/\s+/g, ' ').trim(),
      executionMs: execution,
      topBuffers: top,
      seqScanTables: [...new Set(seqScans)],
      seqScanOnLargeTable: seqScans.some((t) => LARGE.has(t)),
      plan,
    });
  }
  await admin.query('rollback');
  return out;
}

/** The newest-window read of the target's 16 elapsed limits as the number of their windows grows (rolled back). */
async function newestWindowGrowth(admin) {
  const { rows: limits } = await admin.query(
    `select id from usage_limit where account_id = pg_temp.uid('target') and "window" = 'elapsed' and retired_at is null`,
  );
  const ids = limits.map((l) => l.id);
  const statement = `select distinct on (limit_id) limit_id::text, starts_at, ends_at, settled_microusd::text as settled,
      ends_at > now() as current from usage_limit_window where limit_id = any($1::uuid[]) order by limit_id, starts_at desc`;
  const out = [];
  for (const extra of [0, 1000, 5000, 9600]) {
    await admin.query('begin');
    if (extra > 0) {
      await admin.query(
        `insert into usage_limit_window (limit_id, starts_at, ends_at, settled_microusd)
         select l, now() - interval '500 days' - g * interval '61 minutes', now() - interval '500 days' - g * interval '61 minutes' + interval '60 minutes', 0
         from unnest($1::uuid[]) l cross join generate_series(1, $2::int) g`,
        [ids, extra],
      );
      await admin.query('analyze usage_limit_window');
    }
    const { rows: n } = await admin.query(
      'select count(*)::int as n from usage_limit_window where limit_id = any($1::uuid[])',
      [ids],
    );
    const samples = [];
    for (let i = 0; i < 30; i += 1) {
      const t = now();
      await admin.query(statement, [ids]);
      samples.push(now() - t);
    }
    const plan = (
      await admin.query(`explain (analyze, buffers) ${statement}`, [ids])
    ).rows.map((r) => r['QUERY PLAN']);
    await admin.query('rollback');
    out.push({
      extraWindowsPerLimit: extra,
      windowsReadOfTheSixteenLimits: n[0].n,
      clientMs: stats(samples),
      planRootRowsRead:
        /rows=(\d+)/.exec(plan.find((l) => l.includes('Scan')) ?? '')?.[1] ??
        null,
      plan,
    });
  }
  return out;
}

/**
 * The reconciliation helper joins meters on `is not distinct from`, which PostgreSQL cannot hash, so at
 * 200,000 meters its full join is quadratic. This wrapper rewrites only those comparisons into the equal
 * hashable form (null as a sentinel); every check and every other statement of the helper runs unchanged.
 */
function hashable(admin) {
  const ZERO = "'00000000-0000-0000-0000-000000000000'::uuid";
  return {
    query: (text, ...rest) =>
      admin.query(
        typeof text !== 'string'
          ? text
          : text.replace(
              /(\w+)\.(account_id|source|provider|item) is not distinct from (\w+)\.\2/g,
              (_m, a, col, b) =>
                col === 'account_id'
                  ? `coalesce(${a}.${col}, ${ZERO}) = coalesce(${b}.${col}, ${ZERO})`
                  : `coalesce(${a}.${col}, '') = coalesce(${b}.${col}, '')`,
            ),
        ...rest,
      ),
  };
}

function environment(admin) {
  const cpu = readFileSync('/proc/cpuinfo', 'utf8').match(
    /model name\s*:\s*(.*)/,
  )?.[1];
  const sh = (cmd, args) => {
    try {
      return execFileSync(cmd, args, { encoding: 'utf8' }).trim();
    } catch {
      return null;
    }
  };
  return admin
    .query(
      'select version() as v, current_setting($1) as sb, current_setting($2) as wm, current_setting($3) as fsync',
      ['shared_buffers', 'work_mem', 'fsync'],
    )
    .then(({ rows }) => ({
      date: new Date().toISOString(),
      node: process.version,
      cpu,
      cpus: os.cpus().length,
      memoryGiB: Math.round((os.totalmem() / 2 ** 30) * 10) / 10,
      kernel: os.release(),
      postgres: rows[0].v,
      sharedBuffers: rows[0].sb,
      workMem: rows[0].wm,
      fsync: rows[0].fsync,
      server:
        'docker container usg-test-pg, data directory on tmpfs, WSL2 host, client and server on one machine over TCP loopback',
      commit: sh('git', ['-C', usageDir, 'rev-parse', 'HEAD']),
      dirty: sh('git', ['-C', usageDir, 'status', '--short', '--', '.']) !== '',
      pgDriver: require('pg/package.json').version,
    }));
}

const t0 = now();
const database = await createTestDatabase();
const { admin, db } = database;
try {
  receipt.environment = await environment(admin);
  log('database ready');

  const load = {};
  for (const statement of loadStatements()) {
    const t = now();
    await admin.query(statement);
    load[
      statement.replace(/--.*$/gm, '').trim().split(/\s+/).slice(0, 4).join(' ')
    ] = Math.round(now() - t);
  }
  receipt.load = { statementMs: load, tables: await sizes(admin) };
  const { rows: spread } = await admin.query(
    `select min(opened_at)::text as first, max(opened_at)::text as last, count(distinct account_id) as accounts,
            count(*) filter (where outcome = 'failed') as failed from usage_operation`,
  );
  receipt.load.history = spread[0];
  const { rows: lim } = await admin.query(
    `select coalesce(account_id::text, 'platform') = 'platform' as platform, count(*) from usage_limit
     where account_id is null or account_id = pg_temp.uid('target') group by 1 order by 1`,
  );
  receipt.load.worstCaseActiveLimits = lim;
  log('loaded', JSON.stringify(receipt.load.tables.usage_operation));

  const rt = now();
  await assertReconciled(hashable(admin));
  receipt.reconciliationOfLoad = {
    result: 'PASS',
    helper:
      '(join comparisons rewritten to hashable form) packages/commerce/usage/test/fixtures/reconcile.ts assertReconciled (USG-38)',
    ms: Math.round(now() - rt),
  };
  log('load reconciled');
  await admin.query('checkpoint');

  const typical = (
    await admin.query(
      `select id from usage_account where user_id <> 'user-target' order by user_id limit 500`,
    )
  ).rows.map((r) => r.id);
  let c = 0;
  const nextTypical = () => typical[c++ % typical.length];
  const target = (await admin.query(`select pg_temp.uid('target') as id`))
    .rows[0].id;

  // The cold plan check first: the statements of one typical and one worst-case operation.
  receipt.plans = {
    typical: await explainAll(
      admin,
      await captureStatements(db, nextTypical(), [BULK_ROUTE]),
    ),
    worstCase: await explainAll(
      admin,
      await captureStatements(db, target, WORST_ROUTES),
    ),
  };
  log('plans recorded');
  receipt.newestWindowGrowth = await newestWindowGrowth(admin);
  log('window growth probe done');

  receipt.latency = {
    typical: await timedRuns(
      'typical',
      db,
      nextTypical,
      [BULK_ROUTE],
      50,
      SAMPLES,
    ),
    worstCase: await timedRuns(
      'worst',
      db,
      () => target,
      WORST_ROUTES,
      30,
      WORST_SAMPLES,
    ),
  };
  receipt.throughput = {
    typical: await throughput('throughput typical', db, nextTypical, [
      BULK_ROUTE,
    ]),
    worstCase: await throughput(
      'throughput worst',
      db,
      () => target,
      WORST_ROUTES,
    ),
  };

  const rt2 = now();
  await assertReconciled(hashable(admin));
  receipt.reconciliationAfterRuns = {
    result: 'PASS',
    ms: Math.round(now() - rt2),
  };
  receipt.tablesAfterRuns = await sizes(admin);

  const p95s = [];
  for (const group of [
    receipt.latency.typical,
    receipt.latency.worstCase,
    receipt.throughput.typical,
    receipt.throughput.worstCase,
  ]) {
    for (const p of Object.values(group.phases)) p95s.push(p.p95);
  }
  receipt.summary = {
    maxPhaseP95Ms: Math.max(...p95s),
    targetP95Ms: 100,
    throughputAchieved: [
      receipt.throughput.typical,
      receipt.throughput.worstCase,
    ].map((t) => t.achievedChangesPerSecond),
    seqScanOnLargeTable: [...receipt.plans.typical, ...receipt.plans.worstCase]
      .filter((p) => p.seqScanOnLargeTable)
      .map((p) => p.statement),
  };
  receipt.summary.met =
    receipt.summary.maxPhaseP95Ms <= 100 &&
    receipt.summary.throughputAchieved.every((x) => x >= RATE * 0.98) &&
    receipt.summary.seqScanOnLargeTable.length === 0;
  receipt.totalSeconds = Math.round((now() - t0) / 1000);
} finally {
  writeFileSync(
    receiptPath,
    `${JSON.stringify(receipt, (_k, v) => (typeof v === 'bigint' ? v.toString() : v), 2)}\n`,
  );
  await database.close();
  log('database dropped; receipt', receiptPath);
}
