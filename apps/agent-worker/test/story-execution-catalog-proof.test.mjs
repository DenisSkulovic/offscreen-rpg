// D6-PGCAT: offline proof of the PostgreSQL 18 catalog comparison. No database; pinned pg 8.23.0 type parsers only.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { URL } from 'node:url';
import {
  CATALOG_QUERIES,
  CatalogProofError,
  compareCatalog,
  decodeSnapshot,
  expectedFromMigration,
} from './story-execution-fixture/catalog-proof.mjs';
import { SQL_HARNESS_FILES } from './story-execution-fixture/artifact-identity.mjs';

const root = new URL('../../../', import.meta.url);
const read = (rel) => readFileSync(new URL(rel, root), 'utf8');
const journal = JSON.parse(read('packages/foundation/db/migrations/meta/_journal.json'));
const entry = journal.entries.find((e) => e.idx === 28);
const MIGRATION = read(`packages/foundation/db/migrations/${entry.tag}.sql`);
const CANONICAL = [
  'story_execution',
  'story_execution_delivery',
  'story_execution_invocation',
];
const FIXTURE = [
  'fixture_campaign',
  'fixture_effect',
  'fixture_operation',
  'fixture_owner',
  'fixture_scene',
  'fixture_stage',
];
const CTX = { canonicalRelations: CANONICAL, fixtureRelations: FIXTURE };
const PK = {
  story_execution: 'operation_id',
  story_execution_delivery: 'delivery_id',
  story_execution_invocation: 'invocation_id',
};
const SCOPE = ['operation_id', 'mission_id', 'run_id'];

/** A realistic PostgreSQL 18 catalog, built from the migration, as the driver would return it. */
function realisticRaw(expected = expectedFromMigration(MIGRATION)) {
  const con = (rel, name, type, over = {}) => ({
    rel,
    name,
    type,
    validated: true,
    enforced: true,
    deferrable: false,
    deferred: false,
    fk_update: ' ',
    fk_delete: ' ',
    fk_match: ' ',
    ref_rel: null,
    ref_schema: null,
    index_ok: false,
    ...over,
  });
  const constraints = [];
  const constraintColumns = [];
  const referencedColumns = [];
  const cols = (rel, name, list, into = constraintColumns) =>
    list.forEach((col, i) => into.push({ rel, name, ord: i + 1, col }));
  for (const n of expected.named) {
    if (n.type === 'f') continue;
    constraints.push(
      con(n.rel, n.name, n.type, n.type === 'u' ? { index_ok: true } : {}),
    );
    if (n.type === 'u') cols(n.rel, n.name, n.cols);
  }
  for (const f of expected.fks) {
    constraints.push(
      con(f.rel, f.name, 'f', {
        fk_update: 'a',
        fk_delete: 'a',
        fk_match: 's',
        ref_rel: f.refRel,
        ref_schema: 'public',
      }),
    );
    cols(f.rel, f.name, f.cols);
    cols(f.rel, f.name, f.refCols, referencedColumns);
  }
  for (const rel of expected.tables) {
    constraints.push(con(rel, `${rel}_pkey`, 'p', { index_ok: true }));
    cols(rel, `${rel}_pkey`, [PK[rel]]);
  }
  for (const key of expected.notNull) {
    const [rel, col] = key.split('.');
    constraints.push(con(rel, `${rel}_${col}_not_null`, 'n'));
    cols(rel, `${rel}_${col}_not_null`, [col]);
  }
  const required = new Set(expected.notNull);
  const attributes = Object.entries(expected.columns).flatMap(([rel, list]) =>
    list.map((col) => ({ rel, col, notnull: required.has(`${rel}.${col}`) })),
  );
  const idx = (rel, name, over = {}) => ({
    rel,
    name,
    method: 'btree',
    valid: true,
    ready: true,
    unique: false,
    primary: false,
    nkey: 1,
    predicate: '',
    constraint_backed: false,
    ...over,
  });
  const indexes = [];
  const indexColumns = [];
  for (const c of constraints.filter((k) => k.type === 'p' || k.type === 'u')) {
    indexes.push(
      idx(c.rel, c.name, {
        unique: true,
        primary: c.type === 'p',
        constraint_backed: true,
      }),
    );
    constraintColumns
      .filter((k) => k.rel === c.rel && k.name === c.name)
      .forEach((k) => indexColumns.push({ ...k }));
  }
  indexes.push(
    idx('story_execution', 'story_execution_due', {
      nkey: 2,
      predicate: '(due_at IS NOT NULL)',
    }),
  );
  cols(
    'story_execution',
    'story_execution_due',
    ['due_at', 'operation_id'],
    indexColumns,
  );
  return {
    relations: CANONICAL.map((name) => ({ name })),
    constraints,
    constraintColumns,
    referencedColumns,
    attributes,
    indexes,
    indexColumns,
    fixtureRelations: FIXTURE.map((name) => ({ name })),
    fixtureChecks: [
      'fixture_operation_evidence_pair_ck',
      'fixture_operation_evidence_phase_ck',
      'fixture_operation_publication_pair_ck',
    ].map((name) => ({ name, validated: true, enforced: true })),
    outbox: [{ n: 1 }],
  };
}
const run = (raw, expected = expectedFromMigration(MIGRATION)) =>
  compareCatalog(expected, decodeSnapshot(raw), CTX);
const failed = (results) => results.filter((r) => !r.ok).map((r) => r.label);
const clone = (raw) => JSON.parse(JSON.stringify(raw));

test('expectations are derived from the registered migration and match the confirmed inventory', () => {
  assert.equal(entry.tag, '0028_polite_eternity');
  const e = expectedFromMigration(MIGRATION);
  assert.deepEqual(e.tables, CANONICAL);
  assert.deepEqual(e.counts, { c: 43, u: 8, f: 2, p: 3, n: 47 });
  const perTable = (rel) =>
    e.notNull.filter((k) => k.startsWith(`${rel}.`)).length;
  assert.deepEqual(CANONICAL.map(perTable), [24, 12, 11]);
  assert.equal(e.indexes.length, 1);
  assert.deepEqual(e.indexes[0], {
    name: 'story_execution_due',
    rel: 'story_execution',
    method: 'btree',
    cols: ['due_at', 'operation_id'],
    predicate: 'due_at IS NOT NULL',
  });
  assert.deepEqual(
    e.fks.map((f) => [f.name, f.cols, f.refRel, f.refCols]),
    [
      ['story_execution_delivery_scope_fk', SCOPE, 'story_execution', SCOPE],
      ['story_execution_invocation_scope_fk', SCOPE, 'story_execution', SCOPE],
    ],
  );
  assert.deepEqual(e.pk, {
    story_execution: ['operation_id'],
    story_execution_delivery: ['delivery_id'],
    story_execution_invocation: ['invocation_id'],
  });
});

test('expectations move with the migration text, and unsupported shapes fail closed', () => {
  const raw = realisticRaw();
  const dropped = MIGRATION.replace(
    /\tCONSTRAINT "story_execution_version" CHECK[^\n]*\n/,
    '',
  );
  assert.notEqual(dropped, MIGRATION);
  assert.equal(expectedFromMigration(dropped).counts.c, 42);
  assert.ok(failed(run(raw, expectedFromMigration(dropped))).length > 0);
  const bad = (text, code) =>
    assert.throws(
      () => expectedFromMigration(text),
      (e) => e instanceof CatalogProofError && e.code === code,
      code,
    );
  bad(
    `${MIGRATION}\n--> statement-breakpoint\nCREATE UNIQUE INDEX "x" ON "story_execution" ("owner_id");`,
    'migration-unsupported-statement',
  );
  bad(
    MIGRATION.replace(
      '"operation_id" uuid PRIMARY KEY NOT NULL,',
      'PRIMARY KEY ("operation_id"),',
    ),
    'migration-unsupported-line',
  );
  bad(
    MIGRATION.replace(
      /\n\);\n--> statement-breakpoint\nCREATE TABLE "story_execution_delivery"/,
      '\n  stray\n);\n--> statement-breakpoint\nCREATE TABLE "story_execution_delivery"',
    ),
    'migration-unsupported-line',
  );
  bad(
    MIGRATION.replace(
      'ON DELETE no action ON UPDATE no action;-->',
      'ON DELETE cascade ON UPDATE no action;-->',
    ),
    'migration-unsupported-statement',
  );
  bad('', 'migration-empty');
  bad(
    MIGRATION.replace(
      '"mission_id" uuid NOT NULL,',
      '"mission_id" uuid NOT NULL DEFAULT 1,',
    ),
    'migration-unsupported-column',
  );
});

test('a realistic PostgreSQL 18 catalog of 103 constraint rows passes every assertion', () => {
  const raw = realisticRaw();
  assert.equal(raw.constraints.length, 103);
  const by = (t) => raw.constraints.filter((c) => c.type === t).length;
  assert.deepEqual(['c', 'u', 'f', 'p', 'n'].map(by), [43, 8, 2, 3, 47]);
  const results = run(raw);
  assert.equal(results.length, 16);
  assert.deepEqual(failed(results), []);
});

const MUTATIONS = [
  [
    'missing named CHECK',
    (r) => {
      r.constraints.splice(
        r.constraints.findIndex((c) => c.name === 'story_execution_version'),
        1,
      );
    },
    /named CHECK\/UNIQUE\/FOREIGN KEY constraints equal/,
  ],
  [
    'unexpected named constraint',
    (r) => {
      r.constraints.push({
        ...r.constraints[0],
        name: 'story_execution_extra_ck',
        type: 'c',
      });
    },
    /named CHECK\/UNIQUE\/FOREIGN KEY constraints equal/,
  ],
  [
    'constraint on the wrong relation',
    (r) => {
      r.constraints.find((c) => c.name === 'story_execution_version').rel =
        'story_execution_delivery';
    },
    /named CHECK\/UNIQUE\/FOREIGN KEY constraints equal/,
  ],
  [
    'constraint of the wrong type',
    (r) => {
      r.constraints.find((c) => c.name === 'story_execution_version').type =
        'u';
    },
    /named CHECK\/UNIQUE\/FOREIGN KEY constraints equal/,
  ],
  [
    'unexpected constraint type (exclusion)',
    (r) => {
      r.constraints.push({
        ...r.constraints[0],
        name: 'story_execution_excl',
        type: 'x',
      });
    },
    /unexpected type/,
  ],
  [
    'UNIQUE columns reordered',
    (r) => {
      const k = r.constraintColumns.filter(
        (c) => c.name === 'story_execution_route_uq',
      );
      [k[0].ord, k[1].ord] = [k[1].ord, k[0].ord];
    },
    /UNIQUE constraints cover/,
  ],
  [
    'missing NOT NULL constraint',
    (r) => {
      r.constraints.splice(
        r.constraints.findIndex(
          (c) => c.name === 'story_execution_owner_id_not_null',
        ),
        1,
      );
      r.constraintColumns = r.constraintColumns.filter(
        (c) => c.name !== 'story_execution_owner_id_not_null',
      );
    },
    /NOT NULL constraints name exactly/,
  ],
  [
    'extra NOT NULL constraint on a nullable column',
    (r) => {
      r.constraints.push({
        ...r.constraints.find((c) => c.type === 'n'),
        name: 'story_execution_reason_not_null',
      });
      r.constraintColumns.push({
        rel: 'story_execution',
        name: 'story_execution_reason_not_null',
        ord: 1,
        col: 'reason',
      });
    },
    /NOT NULL constraints name exactly/,
  ],
  [
    'crossed NOT NULL column (right name, other relation column)',
    (r) => {
      const k = r.constraintColumns.find(
        (c) => c.name === 'story_execution_delivery_status_not_null',
      );
      k.col = 'result_sha';
    },
    /NOT NULL constraints name exactly/,
  ],
  [
    'attnotnull missing on a required column',
    (r) => {
      r.attributes.find((a) => a.col === 'owner_id').notnull = false;
    },
    /attnotnull holds/,
  ],
  [
    'attnotnull set on an optional column',
    (r) => {
      r.attributes.find((a) => a.col === 'reason').notnull = true;
    },
    /attnotnull holds/,
  ],
  [
    'wrong primary key column',
    (r) => {
      r.constraintColumns.find((c) => c.name === 'story_execution_pkey').col =
        'mission_id';
    },
    /exactly one primary key/,
  ],
  [
    'second primary key on a relation',
    (r) => {
      r.constraints.push({
        ...r.constraints.find((c) => c.type === 'p'),
        name: 'story_execution_pkey2',
      });
    },
    /exactly one primary key/,
  ],
  [
    'missing primary key',
    (r) => {
      r.constraints.splice(
        r.constraints.findIndex(
          (c) => c.name === 'story_execution_delivery_pkey',
        ),
        1,
      );
    },
    /exactly one primary key/,
  ],
  [
    'unvalidated constraint',
    (r) => {
      r.constraints.find((c) => c.name === 'story_execution_phase').validated =
        false;
    },
    /validated and enforced/,
  ],
  [
    'unenforced constraint',
    (r) => {
      r.constraints.find((c) => c.name === 'story_execution_phase').enforced =
        false;
    },
    /validated and enforced/,
  ],
  [
    'foreign key source column order',
    (r) => {
      const k = r.constraintColumns.filter(
        (c) => c.name === 'story_execution_delivery_scope_fk',
      );
      [k[0].col, k[1].col] = [k[1].col, k[0].col];
    },
    /two scope foreign keys/,
  ],
  [
    'foreign key referenced column order',
    (r) => {
      const k = r.referencedColumns.filter(
        (c) => c.name === 'story_execution_delivery_scope_fk',
      );
      [k[1].col, k[2].col] = [k[2].col, k[1].col];
    },
    /two scope foreign keys/,
  ],
  [
    'foreign key target relation',
    (r) => {
      r.constraints.find(
        (c) => c.name === 'story_execution_delivery_scope_fk',
      ).ref_rel = 'story_execution_invocation';
    },
    /two scope foreign keys/,
  ],
  [
    'foreign key target schema',
    (r) => {
      r.constraints.find(
        (c) => c.name === 'story_execution_delivery_scope_fk',
      ).ref_schema = 'other';
    },
    /two scope foreign keys/,
  ],
  [
    'foreign key ON DELETE CASCADE',
    (r) => {
      r.constraints.find(
        (c) => c.name === 'story_execution_delivery_scope_fk',
      ).fk_delete = 'c';
    },
    /two scope foreign keys/,
  ],
  [
    'foreign key ON UPDATE RESTRICT',
    (r) => {
      r.constraints.find(
        (c) => c.name === 'story_execution_invocation_scope_fk',
      ).fk_update = 'r';
    },
    /two scope foreign keys/,
  ],
  [
    'foreign key deferrable',
    (r) => {
      r.constraints.find(
        (c) => c.name === 'story_execution_delivery_scope_fk',
      ).deferrable = true;
    },
    /two scope foreign keys/,
  ],
  [
    'foreign key initially deferred',
    (r) => {
      r.constraints.find(
        (c) => c.name === 'story_execution_delivery_scope_fk',
      ).deferred = true;
    },
    /two scope foreign keys/,
  ],
  [
    'foreign key leaving the relation set',
    (r) => {
      r.constraints.find(
        (c) => c.name === 'story_execution_delivery_scope_fk',
      ).ref_rel = 'fixture_owner';
    },
    /no foreign key leaves/,
  ],
  [
    'extra explicit index',
    (r) => {
      r.indexes.push({
        ...r.indexes.at(-1),
        name: 'story_execution_extra_idx',
      });
    },
    /only explicit index/,
  ],
  [
    'unrelated index whose name ends in _uq',
    (r) => {
      r.indexes.push({
        ...r.indexes.at(-1),
        name: 'story_execution_other_uq',
        unique: true,
        predicate: '',
      });
    },
    /only explicit index/,
  ],
  [
    'due index invalid',
    (r) => {
      r.indexes.find((i) => i.name === 'story_execution_due').valid = false;
    },
    /only explicit index/,
  ],
  [
    'due index columns reordered',
    (r) => {
      const k = r.indexColumns.filter((c) => c.name === 'story_execution_due');
      [k[0].col, k[1].col] = [k[1].col, k[0].col];
    },
    /only explicit index/,
  ],
  [
    'due index predicate wrong',
    (r) => {
      r.indexes.find((i) => i.name === 'story_execution_due').predicate =
        '(due_at IS NULL)';
    },
    /only explicit index/,
  ],
  [
    'due index not partial',
    (r) => {
      r.indexes.find((i) => i.name === 'story_execution_due').predicate = '';
    },
    /only explicit index/,
  ],
  [
    'due index wrong method',
    (r) => {
      r.indexes.find((i) => i.name === 'story_execution_due').method = 'hash';
    },
    /only explicit index/,
  ],
  [
    'due index unique',
    (r) => {
      r.indexes.find((i) => i.name === 'story_execution_due').unique = true;
    },
    /only explicit index/,
  ],
  [
    'constraint-backed index invalid',
    (r) => {
      r.indexes.find((i) => i.name === 'story_execution_pkey').valid = false;
    },
    /identified by constraint/,
  ],
  [
    'constraint without a usable index',
    (r) => {
      r.constraints.find(
        (c) => c.name === 'story_execution_mission_uq',
      ).index_ok = false;
    },
    /identified by constraint/,
  ],
  [
    'relation missing',
    (r) => {
      r.relations.pop();
    },
    /three migration relations/,
  ],
  [
    'unexpected relation',
    (r) => {
      r.relations.push({ name: 'story_execution_extra' });
    },
    /three migration relations/,
  ],
  [
    'fixture relation missing',
    (r) => {
      r.fixtureRelations.pop();
    },
    /fixture relations/,
  ],
  [
    'fixture status check unenforced',
    (r) => {
      r.fixtureChecks[0].enforced = false;
    },
    /fixture status checks/,
  ],
  [
    'fixture status check unvalidated',
    (r) => {
      r.fixtureChecks[1].validated = false;
    },
    /fixture status checks/,
  ],
  [
    'fixture status check missing',
    (r) => {
      r.fixtureChecks.pop();
    },
    /fixture status checks/,
  ],
  [
    'outbox missing',
    (r) => {
      r.outbox = [{ n: 0 }];
    },
    /outbox table/,
  ],
];
for (const [name, mutate, expectLabel] of MUTATIONS)
  test(`mutation: ${name} fails its discriminating assertion`, () => {
    const raw = clone(realisticRaw());
    mutate(raw);
    const bad = failed(run(raw));
    assert.ok(
      bad.some((l) => expectLabel.test(l)),
      `${name}: ${JSON.stringify(bad)}`,
    );
  });

test('every assertion is evaluated: several defects are all reported, not just the first', () => {
  const raw = clone(realisticRaw());
  raw.constraints.find((c) => c.name === 'story_execution_phase').enforced =
    false;
  raw.indexes.find((i) => i.name === 'story_execution_due').valid = false;
  raw.outbox = [{ n: 0 }];
  assert.equal(run(raw).length, 16);
  assert.equal(failed(run(raw)).length >= 3, true);
});

const bad = (raw, re) =>
  assert.throws(
    () => decodeSnapshot(raw),
    (e) => e instanceof CatalogProofError && re.test(e.code),
  );
test('malformed catalog field representations are refused before any comparison', () => {
  const mut = (f) => {
    const r = clone(realisticRaw());
    f(r);
    return r;
  };
  bad(
    mut((r) => {
      r.constraintColumns[0].col = '{}';
      r.attributes[0].col = ['a'];
    }),
    /attributes\.col/,
  );
  bad(
    mut((r) => {
      r.constraints[0].validated = 't';
    }),
    /constraints\.validated/,
  );
  bad(
    mut((r) => {
      r.constraints[0].enforced = undefined;
    }),
    /constraints\.enforced/,
  );
  bad(
    mut((r) => {
      r.constraintColumns[0].ord = '1';
    }),
    /constraintColumns\.ord/,
  ); // int8 arrives as a string
  bad(
    mut((r) => {
      r.constraintColumns[0].ord = 1.5;
    }),
    /constraintColumns\.ord/,
  );
  bad(
    mut((r) => {
      r.indexes[0].nkey = null;
    }),
    /indexes\.nkey/,
  );
  bad(
    mut((r) => {
      r.indexes[0].predicate = null;
    }),
    /indexes\.predicate/,
  );
  bad(
    mut((r) => {
      r.constraints[0].type = 'cc';
    }),
    /constraints\.type/,
  );
  bad(
    mut((r) => {
      r.constraints[0].name = '';
    }),
    /constraints\.name/,
  );
  bad(
    mut((r) => {
      r.constraints[0].extra = 1;
    }),
    /catalog-shape:constraints/,
  );
  bad(
    mut((r) => {
      delete r.constraints[0].ref_rel;
    }),
    /catalog-shape:constraints/,
  );
  bad(
    mut((r) => {
      r.attributes = {};
    }),
    /catalog-shape:attributes/,
  );
  bad(
    mut((r) => {
      r.outbox = [{ n: '1' }];
    }),
    /outbox\.n/,
  );
  bad(
    mut((r) => {
      delete r.indexColumns;
    }),
    /catalog-shape:indexColumns/,
  );
  bad(null, /catalog-shape/);
});

test('the installed pg 8.23.0 parsers turn the declared projections into decodable scalars; an array would not', async () => {
  const pg = (await import('pg')).default;
  const require = createRequire(import.meta.url);
  assert.equal(require('pg/package.json').version, '8.23.0');
  const parse = (oid, text) => pg.types.getTypeParser(oid, 'text')(text);
  const TEXT = 25,
    NAME = 19,
    BOOL = 16,
    INT4 = 23,
    INT8 = 20,
    CHAR = 18,
    NAME_ARRAY = 1003;
  assert.strictEqual(parse(BOOL, 't'), true);
  assert.strictEqual(parse(INT4, '3'), 3);
  assert.strictEqual(parse(TEXT, 'x'), 'x');
  assert.strictEqual(parse(NAME, 'x'), 'x');
  assert.strictEqual(parse(CHAR, 'c'), 'c');
  // the representations this proof must never accept: int8 ordinality and name[] arrive as strings
  assert.strictEqual(parse(INT8, '1'), '1');
  assert.strictEqual(parse(NAME_ARRAY, '{a,b}'), '{a,b}');
  const raw = clone(realisticRaw());
  raw.constraints = raw.constraints.map((c) => ({
    ...c,
    validated: parse(BOOL, c.validated ? 't' : 'f'),
    type: parse(TEXT, c.type),
  }));
  raw.constraintColumns = raw.constraintColumns.map((c) => ({
    ...c,
    ord: parse(INT4, String(c.ord)),
  }));
  assert.deepEqual(failed(run(raw)), []);
  raw.constraintColumns = raw.constraintColumns.map((c) => ({
    ...c,
    ord: parse(INT8, String(c.ord)),
  }));
  bad(raw, /constraintColumns\.ord/);
});

test('the queries project only scalars: no array, ordinality or count without an explicit integer cast', () => {
  for (const [name, text] of Object.entries(CATALOG_QUERIES)) {
    assert.doesNotMatch(
      text,
      /array_agg|string_agg|'\{\}'|\bARRAY\b|conkey AS|confkey AS|indkey AS/i,
      name,
    );
    for (const m of text.matchAll(
      /\b(k\.ord|count\(\*\)|i\.indnkeyatts)(?!::int)(?=\s+AS\b)/g,
    ))
      assert.fail(`${name}: uncast ${m[1]}`);
    for (const m of text.matchAll(
      /\b(\w+\.(?:relname|conname|attname|nspname|amname))(?!::text)\s+AS\b/g,
    ))
      assert.fail(`${name}: uncast name ${m[1]}`);
  }
  assert.match(CATALOG_QUERIES.constraints, /c\.conenforced AS enforced/);
  assert.match(CATALOG_QUERIES.constraints, /c\.convalidated AS validated/);
  assert.match(
    CATALOG_QUERIES.constraintColumns,
    /unnest\(c\.conkey\) WITH ORDINALITY/,
  );
  assert.match(
    CATALOG_QUERIES.referencedColumns,
    /unnest\(c\.confkey\) WITH ORDINALITY/,
  );
  assert.match(CATALOG_QUERIES.referencedColumns, /a\.attrelid = c\.confrelid/);
  assert.match(CATALOG_QUERIES.indexes, /c\.conindid = i\.indexrelid/);
  assert.doesNotMatch(
    Object.values(CATALOG_QUERIES).join('\n'),
    /_pkey|_uq\b|pg_get_constraintdef/,
  );
});

test('the scenario reads the registered migration and the declared queries, and the helper is in the artifact identity', () => {
  const src = read(
    'apps/agent-worker/test/story-execution-fixture/sql-schema-outbox.mjs',
  );
  assert.match(src, /e\.idx === 28/);
  assert.match(src, /Object\.entries\(CATALOG_QUERIES\)/);
  assert.match(src, /decodeSnapshot\(await readCatalog/);
  assert.doesNotMatch(src, /readdirSync|_pkey|\/_uq\$\//);
  assert.ok(
    SQL_HARNESS_FILES.includes('story-execution-fixture/catalog-proof.mjs'),
  );
});
