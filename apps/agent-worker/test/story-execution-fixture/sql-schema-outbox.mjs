// D06 E1 SQL schema/outbox proof scenarios (15 T01; QUALIFICATION D6-A2). Maintained scenario module:
// constructs actual SQL checks only; it connects to nothing on import. `run(ctx)` is invoked by the 14 runner
// on an admitted SQL composition over a dedicated disposable database. Every mutation is in a transaction that
// is rolled back (sentinel) except the outbox rows, which use a unique per-run topic and are never deleted.
// Constraint discrimination (D6-SQLP): each negative row names its constraint and is accepted only when the actual
// driver error of the one target statement carries that SQLSTATE, relation and constraint name (sql-proof.mjs);
// each family also has a matching valid control, and the synthetic rows are verified absent afterwards.
import { Buffer } from 'node:buffer';
import { randomBytes, randomUUID } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { URL } from 'node:url';
import { sql } from 'drizzle-orm';
import { createManagedOutbox } from '@offscreen/outbox/managed-relay';
import { enqueue } from '@offscreen/outbox/enqueue';
import {
  diagnosticPolicy,
  storyExecutionPolicies,
} from '@offscreen/story-execution/server';
import { CANONICAL_D06_RELATIONS, FIXTURE_RELATIONS } from './schema.mjs';
import {
  CONSTRAINT_PROOFS,
  OUTBOX_REFUSALS,
  declarationProblems,
  expectApplicationRefusal,
  proveAccepted,
  proveRefused,
} from './sql-proof.mjs';

export const SCENARIO_ID = 'sql-schema-outbox';
export const scenarioMetadata = Object.freeze({
  id: SCENARIO_ID,
  suite: 'sql',
  assertions: Object.freeze(['D6-A2']),
});

const MIGRATIONS_URL = new URL(
  '../../../../packages/db/migrations/',
  import.meta.url,
);
const NIL = '00000000-0000-0000-0000-000000000000';
const V7 = '018f3b5e-7c1a-7b2c-8d3e-4f5a6b7c8d9e';
const HEX64 = 'a'.repeat(64);
const BASE_MS = Date.parse('2026-01-01T00:00:00.000Z');
const iso = (offsetMs) => new Date(BASE_MS + offsetMs).toISOString();

const rowsOf = (res) => (Array.isArray(res) ? res : (res.rows ?? res));

/** Positive proof: the callback completed and our own rollback sentinel came back through the managed chain. */
const accepted = async (ctx, fn, policy = storyExecutionPolicies.init) =>
  (await proveAccepted(ctx.database, policy, fn)).ok;

function insertSql(table, row) {
  const keys = Object.keys(row);
  return sql`INSERT INTO ${sql.identifier(table)} (${sql.join(
    keys.map((k) => sql.identifier(k)),
    sql`, `,
  )}) VALUES (${sql.join(
    keys.map((k) => sql`${row[k]}`),
    sql`, `,
  )})`;
}

function localId() {
  return randomUUID(); // canonical lowercase UUIDv4
}

function dispatchingRow(over = {}) {
  return {
    operation_id: localId(),
    mission_id: localId(),
    owner_id: 'owner-a2',
    campaign_id: localId(),
    scene_id: localId(),
    capture: Buffer.from([1, 2, 3]),
    capture_sha: HEX64,
    namespace_id: localId(),
    namespace_name: 'offscreen-agent-poc-a2',
    workflow_id: `wf-${randomUUID()}`,
    workflow_type: 'storyExecutionFixtureV1',
    queue: 'q',
    bundle_sha: HEX64,
    start_bytes: Buffer.from([4, 5, 6]),
    start_sha: HEX64,
    created_at: iso(0),
    start_until: iso(90_000),
    bind_until: iso(120_000),
    phase: 'dispatching',
    ...over,
  };
}

function boundRow(over = {}) {
  const run = localId();
  return dispatchingRow({
    start_count: 1,
    reservation_id: localId(),
    reserved_at: iso(1_000),
    next_start_at: iso(2_000),
    positive_seen: true,
    candidate_run_id: run,
    run_id: run,
    bound_at: iso(3_000),
    execute_until: iso(603_000),
    observe_until: iso(603_000),
    phase: 'executing',
    ...over,
  });
}

function deliveryRow(exec, over = {}) {
  return {
    delivery_id: localId(),
    operation_id: exec.operation_id,
    mission_id: exec.mission_id,
    run_id: exec.run_id,
    prepare_sha: HEX64,
    status: 'failed',
    terminal_bytes: Buffer.from([1]),
    terminal_sha: HEX64,
    observation_bytes: Buffer.from([2]),
    observation_sha: HEX64,
    delivery_bytes: Buffer.from([3]),
    delivery_sha: HEX64,
    ...over,
  };
}

async function readCatalog(ctx) {
  return ctx.database.transaction(diagnosticPolicy, async (tx) => {
    const relations = rowsOf(
      await tx.execute(sql`
        SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'story\_execution%'
        ORDER BY c.relname`),
    );
    const constraints = rowsOf(
      await tx.execute(sql`
        SELECT c.conname AS name, c.contype AS type, r.relname AS rel, c.convalidated AS validated,
               pg_get_constraintdef(c.oid) AS def
        FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace
        WHERE n.nspname = 'public' AND r.relname LIKE 'story\_execution%'
        ORDER BY c.conname`),
    );
    const indexes = rowsOf(
      await tx.execute(sql`
        SELECT indexname AS name, indexdef AS def FROM pg_indexes
        WHERE schemaname = 'public' AND tablename LIKE 'story\_execution%' ORDER BY indexname`),
    );
    const fixtureChecks = rowsOf(
      await tx.execute(sql`
        SELECT c.conname AS name, pg_get_constraintdef(c.oid) AS def
        FROM pg_constraint c JOIN pg_class r ON r.oid = c.conrelid JOIN pg_namespace n ON n.oid = r.relnamespace
        WHERE n.nspname = 'public' AND r.relname = 'fixture_operation' AND c.contype = 'c'
        ORDER BY c.conname`),
    );
    const fixtureRelations = rowsOf(
      await tx.execute(sql`
        SELECT c.relname AS name FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname LIKE 'fixture\_%' ORDER BY c.relname`),
    );
    const history = rowsOf(
      await tx.execute(sql`
        SELECT count(*)::int AS n FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relkind = 'r' AND c.relname = 'outbox'`),
    );
    return {
      relations,
      constraints,
      indexes,
      fixtureChecks,
      fixtureRelations,
      history,
    };
  });
}

/** Expected names are read from the generated migration actually registered, not hand-listed. */
function expectedFromMigration() {
  const files = readdirSync(MIGRATIONS_URL).filter((f) =>
    /^0025_.*\.sql$/.test(f),
  );
  if (files.length !== 1)
    throw new Error('scenario check failed: one 0025 migration');
  const text = readFileSync(new URL(files[0], MIGRATIONS_URL), 'utf8');
  const tables = [...text.matchAll(/CREATE TABLE "([^"]+)"/g)]
    .map((m) => m[1])
    .sort();
  const names = [...text.matchAll(/CONSTRAINT "([^"]+)"/g)]
    .map((m) => m[1])
    .sort();
  const indexes = [...text.matchAll(/CREATE (?:UNIQUE )?INDEX "([^"]+)"/g)]
    .map((m) => m[1])
    .sort();
  const fks = names.filter((n) => n.endsWith('_fk'));
  return { tables, names, indexes, fks };
}

async function catalogScenario(ctx) {
  const exp = expectedFromMigration();
  const cat = await readCatalog(ctx);
  const rels = cat.relations.map((r) => r.name).sort();
  ctx.check(
    'catalog: exactly the three canonical D06 relations',
    rels.length === 3,
  );
  ctx.check(
    'catalog: relation names equal migration and registry declaration',
    JSON.stringify(rels) === JSON.stringify(exp.tables) &&
      JSON.stringify(rels) ===
        JSON.stringify([...CANONICAL_D06_RELATIONS].sort()),
  );
  const named = cat.constraints
    .filter((c) => c.type !== 'p')
    .map((c) => c.name)
    .sort();
  ctx.check(
    'catalog: named constraints exactly equal the migration (none missing, none extra)',
    JSON.stringify(named) === JSON.stringify(exp.names),
  );
  ctx.check(
    'catalog: one primary key per relation',
    cat.constraints.filter((c) => c.type === 'p').length === 3,
  );
  ctx.check(
    'catalog: all constraints validated',
    cat.constraints.every((c) => c.validated === true),
  );
  const fks = cat.constraints.filter((c) => c.type === 'f');
  ctx.check(
    'catalog: exactly the two scope foreign keys, no-action to story_execution scope',
    JSON.stringify(fks.map((c) => c.name).sort()) === JSON.stringify(exp.fks) &&
      fks.length === 2 &&
      fks.every(
        (c) =>
          c.def.includes(
            'REFERENCES story_execution(operation_id, mission_id, run_id)',
          ) && !/ON DELETE (CASCADE|SET)/.test(c.def),
      ),
  );
  const idx = cat.indexes.filter(
    (i) => !i.name.endsWith('_pkey') && !/_uq$/.test(i.name),
  );
  ctx.check(
    'catalog: partial due index declared, no unnamed extra index',
    idx.length === exp.indexes.length &&
      idx.every((i) => exp.indexes.includes(i.name)) &&
      idx.some(
        (i) =>
          i.name === 'story_execution_due' &&
          /WHERE \(?due_at IS NOT NULL\)?/.test(i.def),
      ),
  );
  const fixtureNames = cat.fixtureRelations.map((r) => r.name).sort();
  ctx.check(
    'catalog: fixture relations are the declared set, distinct from D06 relations',
    JSON.stringify(fixtureNames) ===
      JSON.stringify([...FIXTURE_RELATIONS].sort()) &&
      fixtureNames.every((n) => !CANONICAL_D06_RELATIONS.includes(n)),
  );
  const fx = Object.fromEntries(cat.fixtureChecks.map((c) => [c.name, c.def]));
  ctx.check(
    'catalog: fixture status pair checks present (evidence pair, phase, publication pair)',
    typeof fx.fixture_operation_evidence_pair_ck === 'string' &&
      typeof fx.fixture_operation_evidence_phase_ck === 'string' &&
      typeof fx.fixture_operation_publication_pair_ck === 'string',
  );
  ctx.check('catalog: managed outbox table present', cat.history[0].n === 1);
  // No fake D04: no foreign key from any D06 or fixture relation to an unrelated table.
  ctx.check(
    'catalog: no foreign key leaves the D06 relation set',
    fks.every((c) => c.def.includes('REFERENCES story_execution(')),
  );
}

/** Count rows by exact key through the admitted database (identifiers come from the fixed case table only). */
async function countRows(ctx, table, column, value) {
  const [row] = rowsOf(
    await ctx.database.transaction(diagnosticPolicy, (tx) =>
      tx.execute(
        sql`SELECT count(*)::int AS n FROM ${sql.identifier(table)} WHERE ${sql.identifier(column)} = ${value}`,
      ),
    ),
  );
  return row.n;
}

/** Every synthetic key a refused case wrote or tried to write must be absent after the managed rollback. */
const absentCheck = (ctx, keys) => async () => {
  for (const [table, column, value] of keys)
    if ((await countRows(ctx, table, column, value)) !== 0) return false;
  return true;
};

/**
 * Run one declared negative: `build()` returns { keys, run(tx, target) }. The declaration (SQLSTATE, relation,
 * constraint) comes from CONSTRAINT_PROOFS; a builder without a declaration, or the reverse, is a hard error.
 */
async function refused(
  ctx,
  proof,
  built,
  policy = storyExecutionPolicies.init,
) {
  const verdict = await proveRefused(
    ctx.database,
    policy,
    {
      sqlstate: proof.sqlstate,
      relation: proof.relation,
      constraint: proof.constraint,
    },
    built.run,
    absentCheck(ctx, built.keys),
  );
  ctx.check(
    verdict.ok
      ? `refused[${proof.id}]: ${proof.constraint}`
      : `refused[${proof.id}]: ${proof.constraint} not proved (${verdict.code})`,
    verdict.ok,
  );
}

const executionKeys = (row) => [
  ['story_execution', 'operation_id', row.operation_id],
];
const insertExecution = (row) => (tx) =>
  tx.execute(insertSql('story_execution', row));

/** Negative row builders, keyed by the id in CONSTRAINT_PROOFS. Each row crosses exactly one declared field. */
function negativeBuilders(bound) {
  const direct = (row) => ({
    keys: executionKeys(row),
    run: (tx, target) => target(() => insertExecution(row)(tx)),
  });
  const withParent = (over) => {
    const row = deliveryRow(bound, over);
    return {
      keys: [
        ...executionKeys(bound),
        ['story_execution_delivery', 'delivery_id', row.delivery_id],
      ],
      run: async (tx, target) => {
        await insertExecution(bound)(tx); // prerequisite, not the proof target
        await target(() =>
          tx.execute(insertSql('story_execution_delivery', row)),
        );
      },
    };
  };
  const dupe = dispatchingRow();
  const second = dispatchingRow({ mission_id: dupe.mission_id });
  return {
    'bound-zero': () =>
      direct(
        boundRow({
          start_count: 0,
          reservation_id: null,
          reserved_at: null,
          next_start_at: null,
          // positive_seen and candidate_run_id stay as boundRow sets them: the sticky positive is the field
          // whose co-violation (zero_positive_parked) is declared, and dropping it would mask the predicate.
        }),
      ),
    'bound-no-positive-candidate': () =>
      direct(boundRow({ positive_seen: false, candidate_run_id: null })),
    'bound-candidate-mismatch': () =>
      direct(boundRow({ candidate_run_id: localId() })),
    'bind-quad-lone-bound-at': () =>
      direct(dispatchingRow({ bound_at: iso(3_000) })),
    'bound-missing-bound-at': () => direct(boundRow({ bound_at: null })),
    'native-nil-namespace': () => direct(dispatchingRow({ namespace_id: NIL })),
    'native-nil-run': () =>
      direct(boundRow({ run_id: NIL, candidate_run_id: NIL })),
    'local-v7-operation': () => direct(dispatchingRow({ operation_id: V7 })),
    'local-nil-mission': () => direct(dispatchingRow({ mission_id: NIL })),
    'local-v7-reservation': () => direct(boundRow({ reservation_id: V7 })),
    'unknown-phase': () => direct(dispatchingRow({ phase: 'unknown' })),
    'parked-no-reason': () =>
      direct(dispatchingRow({ phase: 'parked', reason: null })),
    'bound-dispatching': () => direct(boundRow({ phase: 'dispatching' })),
    'uppercase-digest': () =>
      direct(dispatchingRow({ capture_sha: 'A'.repeat(64) })),
    'oversized-capture': () =>
      direct(dispatchingRow({ capture: Buffer.alloc(8193, 1) })),
    'wrong-start-horizon': () =>
      direct(dispatchingRow({ start_until: iso(91_000) })),
    'zero-count-sticky-positive': () =>
      direct(dispatchingRow({ positive_seen: true })),
    'half-prepare-pair': () =>
      direct(
        dispatchingRow({ prepare_bytes: Buffer.from([1]), prepare_sha: null }),
      ),
    'duplicate-mission': () => ({
      keys: [...executionKeys(dupe), ...executionKeys(second)],
      run: async (tx, target) => {
        await insertExecution(dupe)(tx); // prerequisite
        await target(() => insertExecution(second)(tx));
      },
    }),
    'delivery-cross-run': () => withParent({ run_id: localId() }),
    'delivery-cross-mission': () => withParent({ mission_id: localId() }),
    'delivery-nil-run': () => withParent({ run_id: NIL }),
    'delivery-unknown-status': () => withParent({ status: 'bogus' }),
    // completed status keeps the pair check isolated from the completed-only rule
    'delivery-half-body-pair': () =>
      withParent({ status: 'completed', body_bytes: Buffer.from([1]) }),
  };
}

async function constraintScenario(ctx) {
  const problems = declarationProblems();
  ctx.check('proof table: declarations well formed', problems.length === 0);
  const proofs = CONSTRAINT_PROOFS.filter(
    (p) => !/^(fixture|outbox)-/.test(p.id),
  );
  const bound = boundRow();
  const builders = negativeBuilders(bound);
  ctx.check(
    'proof table: every row/delivery negative has exactly one builder',
    JSON.stringify(Object.keys(builders).sort()) ===
      JSON.stringify(proofs.map((p) => p.id).sort()),
  );
  const parkedControl = dispatchingRow({
    phase: 'parked',
    reason: 'start-exhausted',
  });
  const dupeControl = dispatchingRow();
  // Matching valid controls (accepted, then rolled back): same statement shapes with every field valid.
  const controls = {
    dispatching: (tx) => insertExecution(dispatchingRow())(tx),
    bound: (tx) => insertExecution(bound)(tx),
    parked: (tx) => insertExecution(parkedControl)(tx),
    'parked-unreserved': (tx) =>
      insertExecution(
        dispatchingRow({
          positive_seen: true,
          phase: 'parked',
          reason: 'unreserved-native',
        }),
      )(tx),
    'distinct-mission': async (tx) => {
      await insertExecution(dupeControl)(tx);
      await insertExecution(dispatchingRow())(tx);
    },
    delivery: async (tx) => {
      await insertExecution(bound)(tx);
      await tx.execute(
        insertSql('story_execution_delivery', deliveryRow(bound)),
      );
    },
  };
  const used = new Set(proofs.map((p) => p.control));
  for (const name of used)
    ctx.check(
      `control[${name}]: valid shape accepted then rolled back`,
      typeof controls[name] === 'function' &&
        (await accepted(ctx, controls[name])),
    );
  for (const proof of proofs) await refused(ctx, proof, builders[proof.id]());

  // Real bytea roundtrip including every byte value; compare bytes read back to bytes written.
  const all = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
  const rt = dispatchingRow({ capture: all, start_bytes: randomBytes(32) });
  let roundtrip = false;
  const done = await accepted(ctx, async (tx) => {
    await tx.execute(insertSql('story_execution', rt));
    const [r] = rowsOf(
      await tx.execute(
        sql`SELECT capture, start_bytes, encode(capture, 'hex') AS hex FROM story_execution WHERE operation_id = ${rt.operation_id}`,
      ),
    );
    roundtrip =
      Buffer.isBuffer(r.capture) &&
      r.capture.equals(all) &&
      r.start_bytes.equals(rt.start_bytes) &&
      r.hex === all.toString('hex');
  });
  ctx.check('bytea roundtrip exact (0x00..0xff)', done && roundtrip);
}

async function fixtureStatusScenario(ctx) {
  const owner = `owner-${randomUUID()}`;
  const campaign = localId();
  const operation = (over = {}) => ({
    operation_id: localId(),
    campaign_id: campaign,
    mission_id: localId(),
    scene_id: localId(),
    capture_bytes: Buffer.from([1]),
    capture_sha: HEX64,
    base_sequence: 0,
    phase: 'admitted',
    version: 1,
    ...over,
  });
  const prerequisites = async (tx) => {
    await tx.execute(
      insertSql('fixture_owner', {
        owner_id: owner,
        enabled: true,
        grant_epoch: 1,
      }),
    );
    await tx.execute(
      insertSql('fixture_campaign', {
        campaign_id: campaign,
        owner_id: owner,
        head_sequence: 0,
        view_id: localId(),
      }),
    );
  };
  const withOp = (row) => async (tx) => {
    await prerequisites(tx);
    await tx.execute(insertSql('fixture_operation', row));
  };
  const evidence = {
    status_evidence_bytes: Buffer.from([1]),
    status_evidence_sha: HEX64,
  };
  const published = {
    phase: 'published',
    ...evidence,
    result_sha: HEX64,
    publication_bytes: Buffer.from([1]),
  };
  const controls = {
    'fixture-admitted': operation(),
    'fixture-running': operation({ phase: 'running', ...evidence }),
    'fixture-published': operation(published),
  };
  const builders = {
    'fixture-half-evidence-pair': operation({
      phase: 'running',
      status_evidence_bytes: Buffer.from([1]),
    }),
    'fixture-admitted-with-evidence': operation({
      phase: 'admitted',
      ...evidence,
    }),
    'fixture-held-without-evidence': operation({ phase: 'held' }),
    'fixture-published-no-publication': operation({
      phase: 'published',
      ...evidence,
      result_sha: HEX64,
    }),
  };
  const proofs = CONSTRAINT_PROOFS.filter((p) => p.id.startsWith('fixture-'));
  ctx.check(
    'proof table: every fixture negative has exactly one row',
    JSON.stringify(Object.keys(builders).sort()) ===
      JSON.stringify(proofs.map((p) => p.id).sort()),
  );
  for (const name of new Set(proofs.map((p) => p.control)))
    ctx.check(
      `control[${name}]: valid shape accepted then rolled back`,
      await accepted(ctx, withOp(controls[name])),
    );
  for (const proof of proofs) {
    const row = builders[proof.id];
    await refused(ctx, proof, {
      keys: [
        ['fixture_owner', 'owner_id', owner],
        ['fixture_operation', 'operation_id', row.operation_id],
      ],
      run: async (tx, target) => {
        await prerequisites(tx); // prerequisites, not the proof target
        await target(() => tx.execute(insertSql('fixture_operation', row)));
      },
    });
  }
}

async function outboxScenario(ctx) {
  const topic = `d6.e1.15.sql.${randomUUID()}`;
  const other = `${topic}.other`;
  const policies = {
    claim: storyExecutionPolicies.claim,
    ack: storyExecutionPolicies.ack,
  };
  const relayA = createManagedOutbox(ctx.database, topic, policies);
  const relayB = createManagedOutbox(ctx.database, topic, policies);
  const relayOther = createManagedOutbox(ctx.database, other, policies);
  const commit = (notice) =>
    ctx.database.transaction(storyExecutionPolicies.init, (tx) =>
      enqueue(tx, notice),
    );
  const state = async (id) =>
    rowsOf(
      await ctx.database.transaction(diagnosticPolicy, (tx) =>
        tx.execute(
          sql`SELECT lease_id, delivered_at, topic FROM outbox WHERE id = ${id}`,
        ),
      ),
    )[0];

  // Transactional admission rollback: the notice written inside a failed transaction does not exist.
  const rolledId = randomUUID();
  const rolled = await accepted(ctx, (tx) =>
    enqueue(tx, { id: rolledId, topic, operationId: localId() }),
  );
  ctx.check(
    'outbox: enqueue inside rolled-back transaction accepted then erased',
    rolled && (await state(rolledId)) === undefined,
  );

  // Raw legacy compatibility: an unmanaged-topic row with no lease is untouched by managed claims.
  const legacyId = randomUUID();
  await commit({
    id: legacyId,
    topic: `legacy.${randomUUID()}`,
    operationId: localId(),
  });
  ctx.check(
    'outbox: empty managed topic claims nothing',
    (await relayA.claim()) === null,
  );
  const legacy = await state(legacyId);
  ctx.check(
    'outbox: raw legacy row preserved (no lease, undelivered)',
    legacy.lease_id === null && legacy.delivered_at === null,
  );

  // Two claimants race for one committed notice: exactly one wins.
  const nid = randomUUID();
  const op = localId();
  await commit({ id: nid, topic, operationId: op });
  const [c1, c2] = await Promise.all([relayA.claim(), relayB.claim()]);
  const winners = [c1, c2].filter((c) => c !== null);
  ctx.check(
    'outbox: exactly one of two competing claimants wins',
    winners.length === 1,
  );
  const first = winners[0];
  ctx.check(
    'outbox: claimed notice carries exact identity and future expiry',
    first.id === nid &&
      first.topic === topic &&
      first.operationId === op &&
      first.expiresAt.getTime() > Date.now() - 1000,
  );
  ctx.check(
    'outbox: current lease is current',
    (await relayA.current(first)) === true,
  );

  // Wrong topic: a notice forged to another topic/identity is refused or stale, row unchanged.
  ctx.check(
    'outbox: wrong-topic relay refuses the notice (exact source refusal)',
    await expectApplicationRefusal(
      () => relayOther.acknowledge(first),
      OUTBOX_REFUSALS.notice,
    ),
  );
  ctx.check(
    'outbox: forged other-topic notice is stale, not acknowledged',
    (await relayOther.acknowledge({ ...first, topic: other })) === 'stale' &&
      (await relayA.acknowledge({ ...first, operationId: localId() })) ===
        'stale' &&
      (await relayA.acknowledge({ ...first, leaseId: randomUUID() })) ===
        'stale' &&
      (await state(nid)).delivered_at === null,
  );

  // Expire the lease with the database clock, reclaim with a new lease, old token is stale.
  await ctx.database.transaction(storyExecutionPolicies.init, (tx) =>
    tx.execute(
      sql`UPDATE outbox SET available_at = clock_timestamp() - interval '1 second' WHERE id = ${nid}`,
    ),
  );
  ctx.check(
    'outbox: expired lease no longer current',
    (await relayA.current(first)) === false,
  );
  const second = await relayB.claim();
  ctx.check(
    'outbox: expired notice reclaimed with a new lease',
    second !== null && second.id === nid && second.leaseId !== first.leaseId,
  );
  ctx.check(
    'outbox: stale ACK and stale defer count zero after reclaim; row stays leased and undelivered',
    (await relayA.acknowledge(first)) === 'stale' &&
      (await relayA.defer(first, 0)) === 'stale' &&
      (await state(nid)).delivered_at === null &&
      (await state(nid)).lease_id === second.leaseId,
  );
  ctx.check(
    'outbox: out-of-range defer refused (exact source refusal)',
    await expectApplicationRefusal(
      () => relayB.defer(second, 30001),
      OUTBOX_REFUSALS.delay,
    ),
  );
  ctx.check(
    'outbox: current claimant ACK acknowledged',
    (await relayB.acknowledge(second)) === 'acknowledged',
  );
  const done = await state(nid);
  ctx.check(
    'outbox: delivered with lease cleared',
    done.delivered_at !== null && done.lease_id === null,
  );
  ctx.check(
    'outbox: delivered notice ACK/defer/current all stale or false; no reclaim',
    (await relayB.acknowledge(second)) === 'stale' &&
      (await relayB.defer(second, 0)) === 'stale' &&
      (await relayB.current(second)) === false &&
      (await relayA.claim()) === null,
  );
  // Valid control (delivered, lease cleared) then the single crossed field (delivered while holding a lease).
  const shapeInsert = (id, lease) => (tx) =>
    tx.execute(
      sql`INSERT INTO outbox (id, topic, operation_id, lease_id, delivered_at) VALUES (${id}, ${topic}, ${localId()}, ${lease}, now())`,
    );
  const shapeProof = CONSTRAINT_PROOFS.find(
    (p) => p.id === 'outbox-delivered-with-lease',
  );
  ctx.check(
    `control[${shapeProof.control}]: valid shape accepted then rolled back`,
    await accepted(ctx, shapeInsert(randomUUID(), null)),
  );
  const shapeId = randomUUID();
  await refused(ctx, shapeProof, {
    keys: [['outbox', 'id', shapeId]],
    run: (tx, target) => target(() => shapeInsert(shapeId, randomUUID())(tx)),
  });
  const legacyAfter = await state(legacyId);
  ctx.check(
    'outbox: legacy row still untouched after managed activity',
    legacyAfter.lease_id === null && legacyAfter.delivered_at === null,
  );
}

export async function run(ctx) {
  if (ctx?.suite !== 'sql' || typeof ctx.check !== 'function')
    throw new Error('scenario check failed: sql suite context');
  if (ctx.signal?.aborted) throw new Error('scenario check failed: aborted');
  await catalogScenario(ctx);
  await constraintScenario(ctx);
  await fixtureStatusScenario(ctx);
  await outboxScenario(ctx);
}

export default run;
