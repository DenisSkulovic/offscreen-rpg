// LIB-E1-R06: library_member_version metadata is reconstructed from the REAL columns
// (title/role/authority/visibility/provenance). Recording stub; no SQL executed. The stub has no
// execute(), so the pre-fix raw `SELECT metadata` path fails with a TypeError.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import {
  MEMBER_VERSION_METADATA_COLUMNS,
  loadMemberBaseTargetFacts,
  loadMemberVersionMetadata,
  resolveArtifactVersionWrite,
  resolvePendingTargetFacts,
} from '../dist/server/workbench.js';
import { libraryMemberSlot, libraryMemberVersion } from '../dist/persistence/schema.js';

const { getTableConfig } = createRequire(import.meta.url)('drizzle-orm/pg-core');
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const LIB = id(1), SLOT = id(2), VER = id(3), SCENE = id(18);
const TITLE = 'Café "\\ ☃ 😀 line';
const PROV = [{ kind: 'reserved-scene', sceneId: SCENE }];
const refuses = async (fn, code) =>
  assert.rejects(Promise.resolve().then(fn), (e) => e instanceof LibraryError && e.code === code);

const versionRow = (over = {}) => ({
  libraryId: LIB, slotId: SLOT, id: VER, title: TITLE, role: 'lore', authority: 'canon',
  visibility: 'storyteller-private', provenance: PROV, ...over,
});

function stubTx(versionRows, slotRows = [{ path: 'lore/a.md' }]) {
  const selected = [];
  return {
    selected,
    select(fields) {
      return {
        from(table) {
          if (table === libraryMemberVersion) selected.push(fields);
          const rows = table === libraryMemberVersion ? versionRows : slotRows;
          return { where: () => Promise.resolve(rows) };
        },
      };
    },
  };
}

describe('member version metadata from real columns', () => {
  it('selected columns exist on the Drizzle declaration (no nonexistent column)', () => {
    const declared = new Set(getTableConfig(libraryMemberVersion).columns.map((c) => c.name));
    assert.ok(!declared.has('metadata'));
    for (const [key, col] of Object.entries(MEMBER_VERSION_METADATA_COLUMNS)) {
      assert.ok(declared.has(col.name), `${key} -> ${col.name}`);
      assert.equal(libraryMemberVersion[key], col);
    }
    for (const required of ['title', 'role', 'authority', 'visibility', 'provenance']) {
      assert.ok(Object.hasOwn(MEMBER_VERSION_METADATA_COLUMNS, required));
    }
  });

  it('reconstructs parsed metadata incl. escaped/unicode title and provenance', async () => {
    const tx = stubTx([versionRow()]);
    const meta = await loadMemberVersionMetadata(tx, LIB, VER, SLOT);
    assert.deepEqual(meta, {
      role: 'lore', authority: 'canon', visibility: 'storyteller-private', title: TITLE, provenance: PROV,
    });
    assert.equal(tx.selected[0], MEMBER_VERSION_METADATA_COLUMNS);
  });

  it('feeds base facts, pending facts and the revise-member write', async () => {
    const view = { storyRoot: { libraryId: LIB } };
    assert.deepEqual(
      await loadMemberBaseTargetFacts(stubTx([versionRow()]), id(9), view, { memberVersionId: VER }),
      { role: 'lore', authority: 'canon' },
    );
    const mutationRow = { baseLibraryId: LIB, baseSlotId: SLOT, baseMemberVersionId: VER };
    assert.deepEqual(
      await resolvePendingTargetFacts(stubTx([versionRow()]), id(9), mutationRow, { kind: 'revise-member' }),
      { role: 'lore', authority: 'canon' },
    );
    const write = await resolveArtifactVersionWrite(stubTx([versionRow()]), id(9), mutationRow, {
      kind: 'revise-member', title: 'New é', provenance: PROV,
    });
    assert.equal(write.targetBaseVersionId, VER);
    assert.equal(write.targetBaseSlotId, SLOT);
    assert.equal(write.targetPath, 'lore/a.md');
    assert.deepEqual(write.metadata, {
      role: 'lore', authority: 'canon', visibility: 'storyteller-private', title: 'New é', provenance: PROV,
    });
  });

  it('refuses a row missing a real column as corrupt', async () => {
    for (const col of ['title', 'role', 'authority', 'visibility', 'provenance']) {
      const row = versionRow();
      delete row[col];
      await refuses(() => loadMemberVersionMetadata(stubTx([row]), LIB, VER), 'corrupt');
    }
    await refuses(() => loadMemberVersionMetadata(stubTx([versionRow({ title: null })]), LIB, VER), 'corrupt');
  });

  it('refuses binding mismatch, absent and ambiguous rows', async () => {
    await refuses(() => loadMemberVersionMetadata(stubTx([versionRow({ libraryId: id(77) })]), LIB, VER), 'corrupt');
    await refuses(() => loadMemberVersionMetadata(stubTx([versionRow({ id: id(78) })]), LIB, VER), 'corrupt');
    await refuses(() => loadMemberVersionMetadata(stubTx([versionRow({ slotId: id(79) })]), LIB, VER, SLOT), 'corrupt');
    await refuses(() => loadMemberVersionMetadata(stubTx([]), LIB, VER), 'not-found');
    await refuses(() => loadMemberVersionMetadata(stubTx([versionRow(), versionRow()]), LIB, VER), 'not-found');
  });

  it('refuses an unparseable stored triple as corrupt', async () => {
    await refuses(() => loadMemberVersionMetadata(stubTx([versionRow({ role: 'lore', authority: 'source' })]), LIB, VER), 'corrupt');
  });
});
