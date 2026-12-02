// LIB-E1-R01 T03: revision identity is the D01 SHA-256 digest, never a UUID.
// The recording store replays supplied rows; it does NOT enforce SQL CHECK constraints.
// Real SQL enforcement is native PostgreSQL proof (LIB-E1-12), NOT RUN here.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import { getTableConfig } from 'drizzle-orm/pg-core';
import { DocumentVersioning } from '@offscreen/document-versioning';
import { parseRevisionRef, parseScopedRevision, parseSha256 } from '../dist/contracts/index.js';
import * as persistence from '../dist/persistence/index.js';
import { createMemoryOrigin } from '../../../foundation/document-versioning/test/fixtures/memory-origin.mjs';

const DOC = '123e4567-e89b-42d3-a456-426614174000';
const GOOD = createHash('sha256').update('lib-e1-r01-good').digest('hex');
const BAD = [
  ['UUID-shaped', '00000000-0000-4000-8000-00000000000e'],
  ['UUID without dashes (32 hex)', '0'.repeat(31) + 'e'],
  ['63 characters', GOOD.slice(1)],
  ['65 characters', `${GOOD}a`],
  ['uppercase hex', GOOD.toUpperCase()],
];

describe('revision identity refusal', () => {
  it('fixture digest is nontrivial', () => {
    assert.match(GOOD, /^[0-9a-f]{64}$/);
    assert.ok(!/0{8}/.test(GOOD));
  });
  for (const [label, bad] of BAD) {
    it(`parseRevisionRef refuses ${label}`, () => {
      assert.throws(() => parseRevisionRef({ documentId: DOC, revisionId: bad, generation: 1 }));
    });
    it(`parseScopedRevision refuses ${label}`, () => {
      assert.throws(() =>
        parseScopedRevision({
          storageScopeId: DOC,
          revision: { documentId: DOC, revisionId: bad, generation: 1 },
        }),
      );
    });
    it(`parseSha256 refuses ${label}`, () => {
      assert.throws(() => parseSha256(bad));
    });
  }
  it('parseRevisionRef returns the exact full digest unchanged', () => {
    const ref = parseRevisionRef({ documentId: DOC, revisionId: GOOD, generation: 1 });
    assert.strictEqual(ref.revisionId, GOOD);
  });
});

describe('real D01 create/revise/read through corrected Library conversion', () => {
  it('D01 revision identity is 64 lowercase hex and survives conversion unchanged', async () => {
    const origin = createMemoryOrigin();
    const svc = new DocumentVersioning(origin.store);
    const created = await svc.create({ documentId: DOC, content: { kind: 'markdown', body: 'Alpha lore.' } });
    const revised = await svc.revise({
      documentId: DOC,
      expectedParent: created,
      content: { kind: 'markdown', body: 'Alpha lore, revised.' },
    });
    assert.notEqual(created.revisionId, revised.revisionId);
    for (const ref of [created, revised]) {
      assert.match(ref.revisionId, /^[0-9a-f]{64}$/);
      const converted = parseRevisionRef(ref);
      assert.strictEqual(converted.revisionId, ref.revisionId);
      const scoped = parseScopedRevision({ storageScopeId: DOC, revision: ref });
      assert.strictEqual(scoped.revision.revisionId, ref.revisionId);
      const read = await svc.read(converted);
      assert.strictEqual(read.record.generation, ref.generation);
    }
    // The old UUID reshaping of a real D01 digest would have been refused or truncated.
    assert.throws(() =>
      parseRevisionRef({ ...created, revisionId: created.revisionId.slice(0, 32) }),
    );
  });
});

describe('schema and migration 0026', () => {
  const tables = [
    ['library_member_version', persistence.libraryMemberVersion, 'library_member_version_revision_id_sha256'],
    ['library_artifact_version', persistence.libraryArtifactVersion, 'library_artifact_version_revision_id_sha256'],
  ];
  const dir = dirname(fileURLToPath(import.meta.url));
  const sql = readFileSync(join(dir, '../../../foundation/db/migrations/0026_library_revision_id_sha256.sql'), 'utf8');
  for (const [name, table, check] of tables) {
    it(`${name}.revision_id is text with CHECK ${check}`, () => {
      const cfg = getTableConfig(table);
      const col = cfg.columns.find((c) => c.name === 'revision_id');
      assert.equal(col.getSQLType(), 'text');
      assert.ok(cfg.checks.some((c) => c.name === check));
      assert.match(sql, new RegExp(`ALTER TABLE "${name}" ALTER COLUMN "revision_id" SET DATA TYPE text`));
      assert.match(sql, new RegExp(`ADD CONSTRAINT "${check}" CHECK`));
    });
  }
});
