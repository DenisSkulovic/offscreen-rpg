// D6-SQLP: offline proof of the SQL constraint-proof helpers and the declaration table. No database, no driver.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { URL } from 'node:url';
import {
  CONSTRAINT_PROOFS,
  MAX_CAUSE_WALK,
  OUTBOX_REFUSALS,
  PG_CHECK,
  PG_FOREIGN_KEY,
  PG_UNIQUE,
  PROOF_CODES,
  RollbackSentinel,
  causeChainContains,
  declarationProblems,
  expectApplicationRefusal,
  proveAccepted,
  proveRefused,
  sqlProvenance,
} from './story-execution-fixture/sql-proof.mjs';

const SECRET = 'SELECT secret_column FROM hidden_table /* password=hunter2 */';

class PgError extends Error {
  constructor({ code = PG_CHECK, table, constraint, severity = 'ERROR' }) {
    super(`new row violates ${SECRET}`);
    this.name = 'error';
    this.code = code;
    this.table = table;
    this.constraint = constraint;
    this.severity = severity;
  }
}
class QueryError extends Error {
  // the Drizzle wrapper: carries the statement text and parameters, no SQLSTATE
  constructor(cause) {
    super(`Failed query: ${SECRET}`, { cause });
    this.query = SECRET;
    this.params = ['hunter2'];
  }
}
class ManagedError extends Error {
  constructor(category, cause) {
    super(`managed ${category}`, { cause });
    this.name = 'DatabaseTransactionError';
    this.category = category;
  }
}

/** Mimics the managed transaction: roll back on throw and rethrow classified with the original as `cause`. */
function managedDatabase({
  swallow = null,
  replace = null,
  enter = true,
} = {}) {
  return {
    async transaction(_policy, fn) {
      if (!enter)
        throw new ManagedError('unavailable', new Error('ECONNREFUSED'));
      try {
        const value = await fn({});
        return value;
      } catch (error) {
        if (swallow && error instanceof RollbackSentinel) return undefined;
        if (replace && error instanceof RollbackSentinel)
          throw new ManagedError('application', new RollbackSentinel());
        throw new ManagedError('constraint', error);
      }
    },
  };
}

const wrapped = (spec) => new QueryError(new PgError(spec));
const EXPECT = {
  sqlstate: PG_CHECK,
  relation: 'story_execution',
  constraint: 'story_execution_native_ids',
};
const ok = {
  sqlstate: PG_CHECK,
  table: 'story_execution',
  constraint: 'story_execution_native_ids',
};
const failing = (error) => (_tx, target) =>
  target(async () => {
    throw error;
  });
const refuse = (db, fn, absent) =>
  proveRefused(db, 'policy', EXPECT, fn, absent);

test('exact wrapped SQL error is proved through the managed error chain', async () => {
  const verdict = await refuse(
    managedDatabase(),
    failing(wrapped(ok)),
    async () => true,
  );
  assert.deepEqual({ ...verdict }, { ok: true, code: 'proved' });
});

test('wrong constraint, relation and SQLSTATE are each refused with their own code', async () => {
  const db = managedDatabase();
  const code = async (spec) =>
    (await refuse(db, failing(wrapped({ ...ok, ...spec })))).code;
  assert.equal(
    await code({ constraint: 'story_execution_local_ids' }),
    'wrong-constraint',
  );
  assert.equal(await code({ constraint: undefined }), 'wrong-constraint');
  assert.equal(
    await code({ table: 'story_execution_delivery' }),
    'wrong-relation',
  );
  assert.equal(await code({ code: PG_UNIQUE }), 'wrong-sqlstate');
  assert.equal(await code({ code: '57014' }), 'wrong-sqlstate'); // statement timeout from the driver
});

test('an error before the intended statement never counts, even with the expected provenance', async () => {
  const verdict = await refuse(managedDatabase(), async () => {
    throw wrapped(ok); // a prerequisite refused with the very constraint expected of the target
  });
  assert.equal(verdict.code, 'before-target');
  assert.equal(verdict.ok, false);
});

test('generic application error, managed timeout and unavailable connection are not constraint proof', async () => {
  const db = managedDatabase();
  assert.equal(
    (await refuse(db, failing(new Error('boom')))).code,
    'no-sql-provenance',
  );
  assert.equal(
    (
      await refuse(
        db,
        failing(new ManagedError('timeout', new Error('deadline'))),
      )
    ).code,
    'no-sql-provenance',
  );
  assert.equal(
    (await refuse(managedDatabase({ enter: false }), failing(wrapped(ok))))
      .code,
    'callback-not-run',
  );
  assert.equal(
    (
      await proveAccepted(
        managedDatabase({ enter: false }),
        'p',
        async () => {},
      )
    ).code,
    'callback-not-run',
  );
});

test('an unexpected successful transaction return is a failure, positive and negative', async () => {
  const db = managedDatabase({ swallow: true });
  assert.deepEqual(
    { ...(await proveAccepted(db, 'p', async () => {})) },
    { ok: false, code: 'unexpected-commit' },
  );
  assert.equal(
    (await refuse(db, failing(wrapped(ok)))).code,
    'unexpected-commit',
  );
});

test('an unrelated rollback sentinel does not prove rollback', async () => {
  const db = managedDatabase({ replace: true });
  assert.equal(
    (await proveAccepted(db, 'p', async () => {})).code,
    'rollback-not-propagated',
  );
  assert.equal(
    (await refuse(db, failing(wrapped(ok)))).code,
    'rollback-not-propagated',
  );
  // identity, not name: a look-alike with the same class is a different sentinel
  assert.equal(
    causeChainContains(
      new ManagedError('x', new RollbackSentinel()),
      new RollbackSentinel(),
    ),
    false,
  );
});

test('positive proof: completed callback with our sentinel passes; callback failure is not acceptance', async () => {
  const db = managedDatabase();
  assert.equal((await proveAccepted(db, 'p', async () => {})).ok, true);
  const verdict = await proveAccepted(db, 'p', async () => {
    throw wrapped(ok);
  });
  assert.deepEqual({ ...verdict }, { ok: false, code: 'callback-failed' });
});

test('target discipline: accepted, missing and repeated target statements fail', async () => {
  const db = managedDatabase();
  assert.equal(
    (await refuse(db, (_tx, target) => target(async () => {}))).code,
    'target-accepted',
  );
  assert.equal((await refuse(db, async () => {})).code, 'no-target');
  const twice = await refuse(db, async (_tx, target) => {
    await target(async () => {}).catch(() => {});
    await target(async () => {});
  });
  assert.equal(twice.code, 'target-twice');
});

test('absence of the synthetic rows is verified after rollback', async () => {
  const db = managedDatabase();
  assert.equal(
    (await refuse(db, failing(wrapped(ok)), async () => false)).code,
    'rows-persisted',
  );
  assert.equal(
    (await refuse(db, failing(wrapped(ok)), async () => 1)).code,
    'rows-persisted',
  );
  assert.equal(
    (
      await refuse(db, failing(wrapped(ok)), async () => {
        throw new Error(SECRET);
      })
    ).code,
    'absence-unverifiable',
  );
});

test('cause walk is bounded and cycle safe', () => {
  const a = new Error('a');
  const b = new Error('b', { cause: a });
  a.cause = b;
  assert.equal(sqlProvenance(a), null); // terminates
  let deep = new PgError(ok);
  for (let i = 0; i < MAX_CAUSE_WALK; i += 1)
    deep = new ManagedError('x', deep);
  assert.equal(sqlProvenance(deep), null); // driver error beyond the bound is not found
  let near = new PgError(ok);
  for (let i = 0; i < MAX_CAUSE_WALK - 1; i += 1)
    near = new ManagedError('x', near);
  assert.deepEqual(
    { ...sqlProvenance(near) },
    {
      sqlstate: PG_CHECK,
      relation: 'story_execution',
      constraint: 'story_execution_native_ids',
    },
  );
  assert.equal(
    sqlProvenance(new Error('x', { cause: { code: '23514' } })),
    null,
  ); // no severity: not a driver error
});

test('results disclose only a fixed vocabulary code, never driver or statement text', async () => {
  const db = managedDatabase();
  const seen = [];
  for (const run of [
    () => refuse(db, failing(wrapped({ ...ok, constraint: 'other_ck' }))),
    () => refuse(db, failing(wrapped(ok))),
    () => refuse(db, failing(new Error(SECRET))),
    () =>
      proveAccepted(db, 'p', async () => {
        throw new Error(SECRET);
      }),
  ]) {
    const v = await run();
    assert.deepEqual(Object.keys(v).sort(), ['code', 'ok']);
    assert.ok(PROOF_CODES.includes(v.code));
    assert.doesNotMatch(
      JSON.stringify(v),
      /hunter2|secret_column|hidden_table|Failed query/,
    );
    seen.push(v.code);
  }
  assert.deepEqual(seen, [
    'wrong-constraint',
    'proved',
    'no-sql-provenance',
    'callback-failed',
  ]);
});

test('application refusals must be the exact plain source Error', async () => {
  const msg = OUTBOX_REFUSALS.notice;
  const throws = (e) => async () => {
    throw e;
  };
  assert.equal(
    await expectApplicationRefusal(throws(new Error(msg)), msg),
    true,
  );
  assert.equal(
    await expectApplicationRefusal(throws(new Error(`${msg}.`)), msg),
    false,
  );
  assert.equal(
    await expectApplicationRefusal(
      throws(new Error(OUTBOX_REFUSALS.delay)),
      msg,
    ),
    false,
  );
  assert.equal(
    await expectApplicationRefusal(
      throws(new ManagedError('application', new Error(msg))),
      msg,
    ),
    false,
  );
  const infra = new ManagedError('unavailable', new Error(msg));
  infra.message = msg; // an infrastructure error that reuses the refusal text is still not the refusal
  assert.equal(await expectApplicationRefusal(throws(infra), msg), false);
  const driver = new PgError({ ...ok });
  driver.message = msg;
  assert.equal(await expectApplicationRefusal(throws(driver), msg), false);
  const coded = Object.assign(new Error(msg), { code: 'ECONNRESET' });
  assert.equal(await expectApplicationRefusal(throws(coded), msg), false);
  assert.equal(await expectApplicationRefusal(async () => 'stale', msg), false);
  assert.deepEqual(OUTBOX_REFUSALS, {
    notice: 'Managed outbox notice mismatch',
    delay: 'Managed outbox delay out of range',
  });
});

// --- declaration table ------------------------------------------------------------------------------------

const root = new URL('../../../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const DECLARING = {
  story_execution:
    'packages/domain/story-execution/src/persistence/execution.ts',
  story_execution_delivery:
    'packages/domain/story-execution/src/persistence/delivery.ts',
  fixture_operation:
    'apps/agent-worker/test/story-execution-fixture/fixture-schema.sql',
  outbox: 'packages/platform/outbox/src/schema.ts',
};

test('every declared constraint and co-violation exists in the actual declaring source', () => {
  assert.deepEqual(declarationProblems(), []);
  for (const p of CONSTRAINT_PROOFS) {
    const text = read(DECLARING[p.relation]);
    for (const name of [p.constraint, ...p.coViolates])
      assert.ok(
        text.includes(`'${name}'`) || text.includes(` ${name} `),
        `${p.id}: ${name} not declared in ${DECLARING[p.relation]}`,
      );
  }
});

test('every declared SQLSTATE matches the constraint kind', () => {
  for (const p of CONSTRAINT_PROOFS) {
    const kind = p.constraint.endsWith('_fk')
      ? PG_FOREIGN_KEY
      : p.constraint.endsWith('_uq')
        ? PG_UNIQUE
        : PG_CHECK;
    assert.equal(p.sqlstate, kind, p.id);
  }
});

test('declaration table rejects malformed, duplicate, self-conflicting and mis-ordered rows', () => {
  const row = CONSTRAINT_PROOFS[0];
  assert.ok(declarationProblems([row, row]).includes(`id:${row.id}`));
  assert.ok(
    declarationProblems([{ ...row, coViolates: [row.constraint] }]).includes(
      `self:${row.id}`,
    ),
  );
  assert.ok(
    declarationProblems([{ ...row, sqlstate: '23000' }]).includes(
      `sqlstate:${row.id}`,
    ),
  );
  assert.ok(
    declarationProblems([{ ...row, constraint: 'Bad Name' }]).includes(
      `name:${row.id}`,
    ),
  );
  assert.ok(
    declarationProblems([
      {
        ...row,
        constraint: 'story_execution_zz',
        coViolates: ['story_execution_aa'],
      },
    ]).includes(`order:${row.id}`),
  );
});

test('changing an expected constraint name breaks that discriminator, and only the one that named it', async () => {
  const db = managedDatabase();
  const actual = (p) => (_tx, target) =>
    target(async () => {
      throw wrapped({
        code: p.sqlstate,
        table: p.relation,
        constraint: p.constraint,
      });
    });
  for (const p of CONSTRAINT_PROOFS) {
    const exact = {
      sqlstate: p.sqlstate,
      relation: p.relation,
      constraint: p.constraint,
    };
    assert.equal(
      (await proveRefused(db, 'p', exact, actual(p))).ok,
      true,
      p.id,
    );
    for (const mutated of [
      { ...exact, constraint: `${p.constraint}_x` },
      { ...exact, constraint: p.coViolates[0] ?? 'story_execution_other' },
      { ...exact, relation: `${p.relation}_x` },
      { ...exact, sqlstate: p.sqlstate === PG_CHECK ? PG_UNIQUE : PG_CHECK },
    ]) {
      const verdict = await proveRefused(db, 'p', mutated, actual(p));
      assert.equal(verdict.ok, false, `${p.id} survived mutation`);
    }
  }
});

test('the scenario module wires exactly the declared ids and keeps no generic rejection helper', () => {
  const src = read(
    'apps/agent-worker/test/story-execution-fixture/sql-schema-outbox.mjs',
  );
  assert.doesNotMatch(src, /attempt\(/);
  assert.doesNotMatch(src, /'rejected'/);
  assert.doesNotMatch(src, /catch \{\s*threw/);
  const keys = new Set(
    [...src.matchAll(/^\s+'([a-z0-9-]+)': \(\) =>/gm)].map((m) => m[1]),
  );
  const block = src.slice(
    src.indexOf(
      'const builders = {',
      src.indexOf('async function fixtureStatusScenario'),
    ),
    src.indexOf(
      "const proofs = CONSTRAINT_PROOFS.filter((p) => p.id.startsWith('fixture-'))",
    ),
  );
  const fixtureKeys = new Set(
    [...block.matchAll(/^\s+'(fixture-[a-z-]+)': operation\(/gm)].map(
      (m) => m[1],
    ),
  );
  const declaredFixture = CONSTRAINT_PROOFS.filter((p) =>
    p.id.startsWith('fixture-'),
  ).map((p) => p.id);
  assert.deepEqual([...fixtureKeys].sort(), declaredFixture.sort());
  for (const p of CONSTRAINT_PROOFS)
    if (!p.id.startsWith('fixture-') && !p.id.startsWith('outbox-'))
      assert.ok(keys.has(p.id), `${p.id} has no builder`);
  assert.deepEqual(
    [...keys].sort(),
    CONSTRAINT_PROOFS.filter((p) => !/^(fixture|outbox)-/.test(p.id))
      .map((p) => p.id)
      .sort(),
  );
  assert.ok(src.includes("'outbox-delivered-with-lease'"));
  // labels stay bounded and plain
  for (const p of CONSTRAINT_PROOFS)
    assert.match(
      `refused[${p.id}]: ${p.constraint} not proved (rollback-not-propagated)`,
      /^[\w[\]: ()-]{1,120}$/,
    );
});

test('bound-zero keeps its sticky positive and candidate; only the reservation fields are crossed', () => {
  const src = read(
    'apps/agent-worker/test/story-execution-fixture/sql-schema-outbox.mjs',
  );
  const start = src.indexOf("'bound-zero': () =>");
  const end = src.indexOf("'bound-no-positive-candidate'");
  assert.ok(start > 0 && end > start);
  const body = src.slice(start, end);
  const overrides = [...body.matchAll(/^\s+([a-z_]+):/gm)]
    .map((m) => m[1])
    .sort();
  assert.deepEqual(overrides, [
    'next_start_at',
    'reservation_id',
    'reserved_at',
    'start_count',
  ]);
  assert.match(body, /start_count: 0,/);
  assert.doesNotMatch(
    body,
    /positive_seen:|candidate_run_id:|run_id:|bound_at:/,
  );
  // the separate discriminator that removes positive evidence is preserved
  assert.match(
    src,
    /'bound-no-positive-candidate': \(\) =>\s+direct\(boundRow\(\{ positive_seen: false, candidate_run_id: null \}\)\)/,
  );
  const zero = CONSTRAINT_PROOFS.find((p) => p.id === 'bound-zero');
  assert.equal(zero.constraint, 'story_execution_bound_requires');
  assert.deepEqual(
    [...zero.coViolates],
    ['story_execution_zero_positive_parked'],
  );
  assert.ok(zero.constraint < zero.coViolates[0]);
  assert.ok(
    CONSTRAINT_PROOFS.some(
      (p) =>
        p.id === 'bound-no-positive-candidate' && p.coViolates.length === 0,
    ),
  );
});

test('reservePublication keys the spacing by the post-increment count (H05 off-by-one pin)', () => {
  const src = read('packages/domain/story-execution/src/server/reconcile.ts');
  assert.match(src, /const count = row\.pubCount \+ 1;/);
  assert.match(src, /PUB_SPACING_MS\[count\]/);
  assert.match(src, /pubCount: count,/);
  assert.doesNotMatch(src, /PUB_SPACING_MS\[row\.pubCount\]/);
  // Contract table: new count 1 -> +10 s, 2 -> +20 s, 3 -> none (persistence CHECK story_execution_pub_next).
  assert.match(src, /1: 10_000,\s*2: 20_000,/);
});
