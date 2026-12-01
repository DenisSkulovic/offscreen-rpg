// LIB-E1-R06 T01. Pure row codec/cap registry proof (no I/O).
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import * as capacity from '../dist/internal/capacity.js';
import * as schema from '../dist/persistence/schema.js';
import {
  CANONICAL_TEXT_CAPS,
  ROW_CAPS,
  ROW_COLUMNS,
  assertProspectiveRowFits,
  assertRowFits,
  measureRowBytes,
} from '../dist/internal/row-accounting.js';

const { getTableConfig } = createRequire(import.meta.url)('drizzle-orm/pg-core');
const refuses = (fn, code) => assert.throws(fn, (e) => e instanceof LibraryError && e.code === code);
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const KIB = 1024;

const scope = (over = {}) => ({
  id: id(1),
  kind: 'k',
  reservationIntentId: null,
  namespaceDescriptor: 'd',
  namespaceDigest: 'x',
  deploymentId: id(2),
  bucket: 'b',
  ...over,
});
const charge = (over = {}) => ({
  id: id(1),
  budgetId: id(2),
  chargeKind: 'k',
  logicalKey: id(3),
  bindingCanonical: '[]',
  bindingDigest: 'd',
  units: 1,
  chargedBytes: 5n,
  ...over,
});
const mutation = (canonical) => ({
  stageId: id(1), invocationId: id(2), requestDigest: 'd', requestCanonical: canonical, scopeId: id(3),
  namespaceDigest: 'n', expectedFence: 0, reservedArtifactId: null, reservedDocumentId: null,
  reservedArtifactVersionId: null, baseArtifactId: null, baseArtifactVersionId: null, baseLibraryId: null,
  baseSlotId: null, baseMemberVersionId: null, status: 'pending', settledFence: null, settledDigest: null,
  outcomeCode: null, attemptCount: 0, permitState: null,
});

const SCHEMA_TABLES = Object.values(schema).filter((v) => {
  try { return Boolean(getTableConfig(v).name); } catch { return false; }
});

describe('LIB-E1-R06 T01 row accounting (pure)', () => {
  it('column registry matches the Drizzle declarations exactly (order, names, kinds)', () => {
    assert.equal(SCHEMA_TABLES.length, 20);
    assert.deepEqual(Object.keys(ROW_COLUMNS).sort(), SCHEMA_TABLES.map((t) => getTableConfig(t).name).sort());
    assert.deepEqual(Object.keys(ROW_CAPS).sort(), Object.keys(ROW_COLUMNS).sort());
    const kinds = { PgUUID: 'uuid', PgText: 'text', PgCustomColumn: 'text', PgInteger: 'int', PgBigInt64: 'bigint', PgJsonb: 'jsonb' };
    for (const t of SCHEMA_TABLES) {
      const cfg = getTableConfig(t);
      const reg = ROW_COLUMNS[cfg.name];
      assert.equal(reg.length, cfg.columns.length, cfg.name);
      cfg.columns.forEach((col, i) => {
        assert.equal(reg[i][1], col.name, `${cfg.name}[${i}]`);
        assert.equal(t[reg[i][0]], col, `${cfg.name}.${reg[i][0]} property`);
        const expected = reg[i][2] === 'canonical' ? 'PgText' : undefined;
        if (expected) assert.equal(col.columnType, expected);
        else assert.equal(reg[i][2], kinds[col.columnType], `${cfg.name}.${col.name}`);
      });
    }
  });

  it('measures the fixed-order JSON array with nulls', () => {
    const r = scope();
    const expected = JSON.stringify([id(1), 'k', null, 'd', 'x', id(2), 'b']);
    assert.equal(measureRowBytes('library_scope', r), Buffer.byteLength(expected));
  });

  it('missing declared column is corruption; undeclared table is corruption', () => {
    const { bucket, ...rest } = scope();
    refuses(() => measureRowBytes('library_scope', rest), 'corrupt');
    refuses(() => measureRowBytes('library_scope', scope({ bucket: undefined })), 'corrupt');
    refuses(() => measureRowBytes('nope', {}), 'corrupt');
  });

  it('exact cap fits and cap+1 refuses', () => {
    const base = measureRowBytes('library_scope', scope({ bucket: '' }));
    const cap = ROW_CAPS.library_scope;
    assert.equal(cap, 4 * KIB);
    const exact = scope({ bucket: 'a'.repeat(cap - base) });
    assert.equal(measureRowBytes('library_scope', exact), cap);
    assert.equal(assertRowFits('library_scope', exact), cap);
    refuses(() => assertRowFits('library_scope', scope({ bucket: 'a'.repeat(cap - base + 1) })), 'limit-exceeded');
  });

  it('individually legal fields combined exceed the cap', () => {
    const half = 'a'.repeat(2500);
    assertRowFits('library_scope', scope({ bucket: half }));
    assertRowFits('library_scope', scope({ namespaceDescriptor: half }));
    refuses(() => assertRowFits('library_scope', scope({ bucket: half, namespaceDescriptor: half })), 'limit-exceeded');
  });

  it('duplicated payload is counted twice', () => {
    const text = 'a'.repeat(1000);
    const one = measureRowBytes('library_scope', scope({ bucket: text }));
    const two = measureRowBytes('library_scope', scope({ bucket: text, namespaceDescriptor: text }));
    assert.equal(two - one, 1000 - 1);
  });

  it('NUL and literal backslash-u differ; astral is UTF-8 bytes', () => {
    const nul = measureRowBytes('library_scope', scope({ bucket: '\u0000' }));
    const lit = measureRowBytes('library_scope', scope({ bucket: '\\u0000' }));
    const empty = measureRowBytes('library_scope', scope({ bucket: '' }));
    assert.equal(nul - empty, 6);
    assert.equal(lit - empty, 7); // backslash doubled by JSON + 'u0000'
    assert.notEqual(nul, lit);
    const astral = measureRowBytes('library_scope', scope({ bucket: '\u{1F600}' }));
    assert.equal(astral - empty, 4);
    assert.equal(measureRowBytes('library_scope', scope({ bucket: 'é' })) - empty, 2);
  });

  it('bigint encodes as canonical decimal string', () => {
    const e = measureRowBytes('library_budget_charge', charge({ chargedBytes: 0n }));
    // "0" -> 3 bytes; 2^63-1 -> 19 digits + 2 quotes
    assert.equal(measureRowBytes('library_budget_charge', charge({ chargedBytes: 9223372036854775807n })) - e, 18);
    assert.equal(measureRowBytes('library_budget_charge', charge({ chargedBytes: '5' })), measureRowBytes('library_budget_charge', charge({ chargedBytes: 5n })));
    refuses(() => measureRowBytes('library_budget_charge', charge({ chargedBytes: '05' })), 'corrupt');
    refuses(() => measureRowBytes('library_budget_charge', charge({ chargedBytes: 1.5 })), 'corrupt');
  });

  it('jsonb keeps validated logical data; unsupported values refused', () => {
    const m = (permitState) => ({ ...mutation('[]'), permitState });
    const a = measureRowBytes('library_mutation', m({ a: [1, 'x', null, true] }));
    assert.equal(a - measureRowBytes('library_mutation', m(null)), JSON.stringify({ a: [1, 'x', null, true] }).length - 4);
    const cyc = {}; cyc.self = cyc;
    for (const bad of [undefined, NaN, Infinity, () => 1, Symbol('s'), new Map(), new Set(), 1n, new Date(0), [, 1]]) {
      refuses(() => measureRowBytes('library_mutation', m(bad)), 'corrupt');
    }
    refuses(() => measureRowBytes('library_mutation', m(cyc)), 'limit-exceeded');
    let deep = []; for (let i = 0; i < 200; i++) deep = [deep];
    refuses(() => measureRowBytes('library_mutation', m(deep)), 'limit-exceeded');
    refuses(() => measureRowBytes('library_scope', scope({ bucket: 5 })), 'corrupt');
  });

  it('canonical text is measured as its parsed logical value and re-encoding is exact', () => {
    const tuple = ['v', 'a\u0000b', [1]];
    const text = JSON.stringify(tuple);
    const m = measureRowBytes('library_mutation', mutation(text));
    const withNull = measureRowBytes('library_mutation', mutation('[]'));
    assert.equal(m - withNull, Buffer.byteLength(JSON.stringify(tuple)) - 2);
    refuses(() => measureRowBytes('library_mutation', mutation('[1, 2]')), 'corrupt'); // not exact re-encoding
    refuses(() => measureRowBytes('library_mutation', mutation('{"a":1}')), 'corrupt'); // not a tuple
    refuses(() => measureRowBytes('library_mutation', mutation('not json')), 'corrupt');
    // physical canonical text cap enforced separately (text > 128 KiB)
    refuses(() => measureRowBytes('library_mutation', mutation(JSON.stringify(['a'.repeat(129 * KIB)]))), 'limit-exceeded');
    // binding text is a canonical column too
    refuses(() => measureRowBytes('library_budget_charge', charge({ bindingCanonical: '[ ]' })), 'corrupt');
  });

  it('prospective check merges the whole row with the patch', () => {
    const cur = scope({ bucket: 'a'.repeat(3000) });
    const small = { namespaceDescriptor: 'a'.repeat(2000) };
    assertRowFits('library_scope', { ...scope(), ...small });
    refuses(() => assertProspectiveRowFits('library_scope', cur, small), 'limit-exceeded');
    assertProspectiveRowFits('library_scope', cur, { namespaceDescriptor: 'a' });
    refuses(() => assertProspectiveRowFits('library_scope', cur, { nope: 1 }), 'corrupt');
    refuses(() => assertProspectiveRowFits('library_scope', cur, { bucket: undefined }), 'corrupt');
  });
});

describe('physical canonical text caps (LIB-E1-R06 correction 4)', () => {
  it('CANONICAL_TEXT_CAPS is pinned to capacity.ts constants', () => {
    assert.deepEqual({ ...CANONICAL_TEXT_CAPS }, {
      'library_mutation.request_canonical': capacity.MUTATION_CANONICAL_UTF8_CAP,
      'library_preparation.request_canonical': capacity.PASSAGE_PREPARATION_CANONICAL_UTF8_CAP,
      'library_opening_preparation.request_canonical': capacity.OPENING_REFERENCE_ORIGINAL_AGGREGATE_UTF8_CAP,
      'library_reference_preparation.request_canonical': capacity.OPENING_REFERENCE_ORIGINAL_AGGREGATE_UTF8_CAP,
      'library_budget_charge.binding_canonical': capacity.BUDGET_BINDING_CANONICAL_UTF8_CAP,
    });
    assert.equal(CANONICAL_TEXT_CAPS['library_mutation.request_canonical'], 128 * KIB);
    assert.equal(CANONICAL_TEXT_CAPS['library_preparation.request_canonical'], 512 * KIB);
    assert.equal(CANONICAL_TEXT_CAPS['library_opening_preparation.request_canonical'], 1536 * KIB);
    assert.equal(CANONICAL_TEXT_CAPS['library_budget_charge.binding_canonical'], 3 * KIB);
  });

  const textOfBytes = (n) => JSON.stringify(['a'.repeat(n - 4)]); // ["..."] = n bytes
  const cases = [
    ['library_mutation', 'requestCanonical', 'request_canonical'],
    ['library_preparation', 'requestCanonical', 'request_canonical'],
    ['library_opening_preparation', 'requestCanonical', 'request_canonical'],
    ['library_reference_preparation', 'requestCanonical', 'request_canonical'],
    ['library_budget_charge', 'bindingCanonical', 'binding_canonical'],
  ];
  for (const [table, key, sql] of cases) {
    it(`${table}.${sql}: cap passes physical check, cap+1 refused independent of row cap`, () => {
      const cap = CANONICAL_TEXT_CAPS[`${table}.${sql}`];
      assert.ok(cap < ROW_CAPS[table], 'physical cap tighter than row cap');
      const base = Object.fromEntries(ROW_COLUMNS[table].map(([k, , kind]) => [k, kind === 'uuid' ? id(1) : kind === 'text' ? 't' : kind === 'int' ? 1 : kind === 'bigint' ? 1n : kind === 'canonical' ? '[]' : {}]));
      const ok = { ...base, [key]: textOfBytes(cap) };
      assert.equal(Buffer.byteLength(ok[key]), cap);
      // at the cap: no physical refusal (row-level refusal is allowed only for the 4 KiB-row budget table)
      try {
        measureRowBytes(table, ok);
      } catch (e) {
        assert.fail(`physical refusal at cap: ${e}`);
      }
      const over = { ...base, [key]: textOfBytes(cap + 1) };
      assert.equal(Buffer.byteLength(over[key]), cap + 1);
      // refused by measure (physical check), not by the row cap
      refuses(() => measureRowBytes(table, over), 'limit-exceeded');
      // a row cap alone would admit it for every table except budget_charge (row cap 4 KiB, text cap+1 = 3 KiB+1 fits)
      assert.ok(cap + 1 + 4 * KIB < ROW_CAPS[table] + 1 || table === 'library_budget_charge');
    });
  }

  it('physical check precedes parse: oversize non-JSON is limit-exceeded, not corrupt', () => {
    for (const [table, key, sql] of cases) {
      const cap = CANONICAL_TEXT_CAPS[`${table}.${sql}`];
      const base = Object.fromEntries(ROW_COLUMNS[table].map(([k, , kind]) => [k, kind === 'uuid' ? id(1) : kind === 'text' ? 't' : kind === 'int' ? 1 : kind === 'bigint' ? 1n : kind === 'canonical' ? '[]' : {}]));
      refuses(() => measureRowBytes(table, { ...base, [key]: 'x'.repeat(cap + 1) }), 'limit-exceeded');
      refuses(() => measureRowBytes(table, { ...base, [key]: 'x'.repeat(10) }), 'corrupt');
    }
  });

  it('text above the old wider mutation cap but within row cap is no longer admitted', () => {
    const between = textOfBytes(130 * KIB); // > 128 KiB physical, < 160 KiB row cap
    const row = mutation(between);
    refuses(() => assertRowFits('library_mutation', row), 'limit-exceeded');
  });
});

