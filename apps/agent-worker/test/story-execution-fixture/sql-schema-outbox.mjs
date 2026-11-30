// D06 E1 SQL schema/outbox proof scenarios (15 T01; QUALIFICATION D6-A2). Maintained scenario module:
// constructs actual SQL checks only; it connects to nothing on import. `run(ctx)` is invoked by the 14 runner
// on an admitted SQL composition over a dedicated disposable database. Every mutation is in a transaction that
// is rolled back (sentinel) except the outbox rows, which use a unique per-run topic and are never deleted.
// Constraint discrimination is by positive control: the same statement shape with exactly one field changed
// is accepted (then rolled back) while the crossed field is refused by the real constraint.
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

class Rollback extends Error {}

const rowsOf = (res) => (Array.isArray(res) ? res : (res.rows ?? res));

/** Run `fn(tx)` in a managed transaction and always roll back. 'accepted' only if fn completed. */
async function attempt(ctx, fn, policy = storyExecutionPolicies.init) {
  let completed = false;
  try {
    await ctx.database.transaction(policy, async (tx) => {
      await fn(tx);
      completed = true;
      throw new Rollback('rollback');
    });
  } catch (error) {
    if (!completed) return 'rejected';
    if (error instanceof Rollback || error?.cause instanceof Rollback)
      return 'accepted';
    return 'rejected';
  }
  return 'accepted';
}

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

async function constraintScenario(ctx) {
  // Accepted controls (rolled back) prove each refusal below is the single crossed field.
  ctx.check(
    'row: valid dispatching row accepted',
    (await attempt(ctx, (tx) =>
      tx.execute(insertSql('story_execution', dispatchingRow())),
    )) === 'accepted',
  );
  const bound = boundRow();
  ctx.check(
    'row: valid bound row (start count 1, reservation, positive, candidate=run) accepted',
    (await attempt(ctx, (tx) =>
      tx.execute(insertSql('story_execution', bound)),
    )) === 'accepted',
  );
  const refusals = [
    [
      'bound-zero: run bound with start_count 0 and no reservation',
      boundRow({
        start_count: 0,
        reservation_id: null,
        reserved_at: null,
        next_start_at: null,
      }),
    ],
    [
      'bound without positive/candidate fact',
      boundRow({ positive_seen: false, candidate_run_id: null }),
    ],
    ['bound with absent bound_at (bind quad)', boundRow({ bound_at: null })],
    [
      'bound with candidate differing from run',
      boundRow({ candidate_run_id: localId() }),
    ],
    ['native nil namespace id', dispatchingRow({ namespace_id: NIL })],
    ['native nil run id', boundRow({ run_id: NIL, candidate_run_id: NIL })],
    ['local UUIDv7 operation id', dispatchingRow({ operation_id: V7 })],
    ['local nil mission id', dispatchingRow({ mission_id: NIL })],
    ['local UUIDv7 reservation id', boundRow({ reservation_id: V7 })],
    ['unknown phase', dispatchingRow({ phase: 'unknown' })],
    [
      'parked with null reason',
      dispatchingRow({ phase: 'parked', reason: null }),
    ],
    ['dispatching with a bound run', boundRow({ phase: 'dispatching' })],
    ['uppercase digest', dispatchingRow({ capture_sha: 'A'.repeat(64) })],
    [
      'capture over byte bound',
      dispatchingRow({ capture: Buffer.alloc(8193, 1) }),
    ],
    [
      'start horizon not created+90s',
      dispatchingRow({ start_until: iso(91_000) }),
    ],
    [
      'sticky positive at zero count not parked/unreserved-native',
      dispatchingRow({ positive_seen: true }),
    ],
    [
      'half prepare pair (bytes without sha)',
      dispatchingRow({ prepare_bytes: Buffer.from([1]), prepare_sha: null }),
    ],
  ];
  for (const [label, row] of refusals) {
    ctx.check(
      `row refused: ${label}`,
      (await attempt(ctx, (tx) =>
        tx.execute(insertSql('story_execution', row)),
      )) === 'rejected',
    );
  }
  // Native-matching positive at zero snapshot: parked / unreserved-native is accepted (H02 positive).
  ctx.check(
    'row: zero-count sticky positive parked with unreserved-native accepted',
    (await attempt(ctx, (tx) =>
      tx.execute(
        insertSql(
          'story_execution',
          dispatchingRow({
            positive_seen: true,
            phase: 'parked',
            reason: 'unreserved-native',
          }),
        ),
      ),
    )) === 'accepted',
  );

  // Real bytea roundtrip including every byte value; compare bytes read back to bytes written.
  const all = Buffer.from(Array.from({ length: 256 }, (_, i) => i));
  const rt = dispatchingRow({ capture: all, start_bytes: randomBytes(32) });
  let roundtrip = false;
  await attempt(ctx, async (tx) => {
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
  ctx.check('bytea roundtrip exact (0x00..0xff)', roundtrip);

  // Crossed-scope: delivery with a (operation, mission, run) triple that has no bound execution.
  ctx.check(
    'scope fk: delivery for matching bound execution accepted',
    (await attempt(ctx, async (tx) => {
      await tx.execute(insertSql('story_execution', bound));
      await tx.execute(
        insertSql('story_execution_delivery', deliveryRow(bound)),
      );
    })) === 'accepted',
  );
  ctx.check(
    'scope fk: delivery crossing run id refused',
    (await attempt(ctx, async (tx) => {
      await tx.execute(insertSql('story_execution', bound));
      await tx.execute(
        insertSql(
          'story_execution_delivery',
          deliveryRow(bound, { run_id: localId() }),
        ),
      );
    })) === 'rejected',
  );
  ctx.check(
    'scope fk: delivery crossing mission id refused',
    (await attempt(ctx, async (tx) => {
      await tx.execute(insertSql('story_execution', bound));
      await tx.execute(
        insertSql(
          'story_execution_delivery',
          deliveryRow(bound, { mission_id: localId() }),
        ),
      );
    })) === 'rejected',
  );
  ctx.check(
    'delivery: nil run id, unknown status and paired-null violation refused',
    (await attempt(ctx, (tx) =>
      tx.execute(
        insertSql(
          'story_execution_delivery',
          deliveryRow(bound, { run_id: NIL }),
        ),
      ),
    )) === 'rejected' &&
      (await attempt(ctx, async (tx) => {
        await tx.execute(insertSql('story_execution', bound));
        await tx.execute(
          insertSql(
            'story_execution_delivery',
            deliveryRow(bound, { status: 'bogus' }),
          ),
        );
      })) === 'rejected' &&
      (await attempt(ctx, async (tx) => {
        await tx.execute(insertSql('story_execution', bound));
        await tx.execute(
          insertSql(
            'story_execution_delivery',
            deliveryRow(bound, { body_bytes: Buffer.from([1]) }),
          ),
        );
      })) === 'rejected',
  );
  // Duplicate unique key: same mission twice in one transaction.
  const dup = dispatchingRow();
  ctx.check(
    'unique: duplicate mission refused while distinct mission accepted',
    (await attempt(ctx, async (tx) => {
      await tx.execute(insertSql('story_execution', dup));
      await tx.execute(insertSql('story_execution', dispatchingRow()));
    })) === 'accepted' &&
      (await attempt(ctx, async (tx) => {
        await tx.execute(insertSql('story_execution', dup));
        await tx.execute(
          insertSql(
            'story_execution',
            dispatchingRow({ mission_id: dup.mission_id }),
          ),
        );
      })) === 'rejected',
  );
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
  const withOp = (row) => async (tx) => {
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
    await tx.execute(insertSql('fixture_operation', row));
  };
  const evidence = {
    status_evidence_bytes: Buffer.from([1]),
    status_evidence_sha: HEX64,
  };
  ctx.check(
    'fixture status: admitted with null evidence pair accepted',
    (await attempt(ctx, withOp(operation()))) === 'accepted',
  );
  ctx.check(
    'fixture status: running with owner evidence pair accepted',
    (await attempt(
      ctx,
      withOp(operation({ phase: 'running', ...evidence })),
    )) === 'accepted',
  );
  ctx.check(
    'fixture status: half pair (bytes without sha) refused',
    (await attempt(
      ctx,
      withOp(
        operation({
          phase: 'running',
          status_evidence_bytes: Buffer.from([1]),
        }),
      ),
    )) === 'rejected',
  );
  ctx.check(
    'fixture status: admitted carrying evidence refused',
    (await attempt(
      ctx,
      withOp(operation({ phase: 'admitted', ...evidence })),
    )) === 'rejected',
  );
  ctx.check(
    'fixture status: held without evidence refused',
    (await attempt(ctx, withOp(operation({ phase: 'held' })))) === 'rejected',
  );
  ctx.check(
    'fixture status: published needs result sha and publication bytes together',
    (await attempt(
      ctx,
      withOp(
        operation({
          phase: 'published',
          ...evidence,
          result_sha: HEX64,
          publication_bytes: Buffer.from([1]),
        }),
      ),
    )) === 'accepted' &&
      (await attempt(
        ctx,
        withOp(
          operation({ phase: 'published', ...evidence, result_sha: HEX64 }),
        ),
      )) === 'rejected',
  );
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
  const rolled = await attempt(ctx, (tx) =>
    enqueue(tx, { id: rolledId, topic, operationId: localId() }),
  );
  ctx.check(
    'outbox: enqueue inside rolled-back transaction accepted then erased',
    rolled === 'accepted' && (await state(rolledId)) === undefined,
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
  let threw = false;
  try {
    await relayOther.acknowledge(first);
  } catch {
    threw = true;
  }
  ctx.check('outbox: wrong-topic relay refuses the notice', threw);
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
  let badDelay = false;
  try {
    await relayB.defer(second, 30001);
  } catch {
    badDelay = true;
  }
  ctx.check('outbox: out-of-range defer refused', badDelay);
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
  ctx.check(
    'outbox: delivered_shape check refuses delivered row holding a lease',
    (await attempt(ctx, (tx) =>
      tx.execute(
        sql`INSERT INTO outbox (id, topic, operation_id, lease_id, delivered_at) VALUES (${randomUUID()}, ${topic}, ${localId()}, ${randomUUID()}, now())`,
      ),
    )) === 'rejected',
  );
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
