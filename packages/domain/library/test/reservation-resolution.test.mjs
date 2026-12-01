// LIB-E1-R06 planner correction 2: reservation precheck and settlement share
// resolveArtifactVersionWrite over the ACTUAL retained base rows; only not-yet-issued identities
// (revisionId/generation) are max placeholders. Recording stub; no SQL executed (native LIB-A6/A7).
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { LibraryError } from '../dist/server/capture.js';
import { measureRowBytes } from '../dist/internal/row-accounting.js';
import { maxArtifactVersionRow } from '../dist/internal/row-shapes.js';
import { precheckMutationReservation, resolveArtifactVersionWrite } from '../dist/server/workbench.js';
import {
  libraryActiveArtifact, libraryArtifactVersion, libraryMemberSlot, libraryMemberVersion,
} from '../dist/persistence/schema.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const STAGE = id(1), ART = id(2), VER = id(3), NEWVER = id(4), DOC = id(5), LIB = id(6), SLOT = id(7), MVER = id(8), INV = id(9), SCENE = id(18);
const PROV = [{ kind: 'reserved-scene', sceneId: SCENE }];
const sha = 'b'.repeat(64);
const bytes = (s) => Buffer.byteLength(s, 'utf8');
const refuses = async (fn, code) =>
  assert.rejects(Promise.resolve().then(fn), (e) => e instanceof LibraryError && e.code === code);
const ESCAPED = 'q"\\\u0001\u001f 😀é';
const title240 = (prefix) => prefix + 'a'.repeat(240 - bytes(prefix));
const TITLES = [title240(ESCAPED), title240('😀'), title240('\u0007\t"\\')];

function stubTx({ pointer, version, slot, member }) {
  const log = [];
  const tx = {
    log,
    insert: () => { log.push('insert'); throw new Error('insert before origin'); },
    update: () => { log.push('update'); throw new Error('update before origin'); },
    select() {
      return { from(table) {
        const rows = table === libraryActiveArtifact ? pointer
          : table === libraryArtifactVersion ? version
          : table === libraryMemberSlot ? slot : table === libraryMemberVersion ? member : [];
        log.push('select');
        return { where: () => Promise.resolve(rows ?? []) };
      } };
    },
  };
  return tx;
}

const stageRow = {
  id: STAGE, missionId: id(11), operationId: id(12), campaignId: id(13), ownerId: 'owner', storyLibraryId: LIB,
  storyOrdinal: 1, storyRootId: id(14), attachmentSetId: id(15), storyScopeId: id(10), capturedGrantTuples: [],
  fence: 3, state: 'open', pendingInvocationId: null,
};
const reserved = { artifactId: ART, documentId: DOC, versionId: NEWVER };
const artifactRef = { stageId: STAGE, artifactId: ART, versionId: VER };
const mutRow = (over = {}) => ({
  stageId: STAGE, invocationId: INV, requestDigest: sha, requestCanonical: '["m"]', scopeId: id(10),
  namespaceDigest: sha, expectedFence: 3, reservedArtifactId: ART, reservedDocumentId: DOC,
  reservedArtifactVersionId: NEWVER, baseArtifactId: null, baseArtifactVersionId: null,
  baseLibraryId: null, baseSlotId: null, baseMemberVersionId: null, status: 'pending',
  settledFence: null, settledDigest: null, outcomeCode: null, attemptCount: 0,
  permitState: [{ originalItemId: INV, originalCanonical: '["m"]', originalDigest: sha, attemptCount: 0, attempts: [], disposition: 'active' }],
  ...over,
});

function settledRow(write) {
  return {
    stageId: STAGE, artifactId: ART, versionId: NEWVER, kind: write.kind, scopeId: id(10), documentId: DOC,
    revisionId: sha, generation: 7n, targetPath: write.targetPath, targetSlotId: write.targetSlotId,
    targetBaseLibraryId: write.targetBaseLibraryId, targetBaseSlotId: write.targetBaseSlotId,
    targetBaseVersionId: write.targetBaseVersionId, baseRootLibraryId: null, baseRootOrdinal: null,
    baseRootId: null, metadata: write.metadata, creatingInvocationId: INV,
  };
}

function cases(title) {
  const baseMeta = { role: 'lore', authority: 'canon', visibility: 'storyteller-private', title: 'BASE ' + title.slice(0, 20), provenance: PROV };
  return {
    scratch: {
      tx: () => stubTx({ pointer: [{ stageId: STAGE, artifactId: ART, versionId: VER }],
        version: [{ stageId: STAGE, artifactId: ART, versionId: VER, kind: 'scratch', metadata: { title }, targetPath: null }] }),
      mutation: { kind: 'revise-scratch', artifact: artifactRef },
      row: mutRow(), expect: (w) => assert.deepEqual(w.metadata, { title }),
    },
    candidate: {
      tx: () => stubTx({ pointer: [{ stageId: STAGE, artifactId: ART, versionId: VER }],
        version: [{ stageId: STAGE, artifactId: ART, versionId: VER, kind: 'candidate', metadata: baseMeta,
          targetPath: 'lore/' + 'p'.repeat(40) + '.md', targetSlotId: SLOT, targetBaseLibraryId: LIB, targetBaseSlotId: SLOT, targetBaseVersionId: MVER }] }),
      mutation: { kind: 'revise-candidate', artifact: artifactRef, title, provenance: PROV },
      row: mutRow(), expect: (w) => { assert.equal(w.targetPath, 'lore/' + 'p'.repeat(40) + '.md'); assert.equal(w.metadata.title, title); assert.equal(w.metadata.role, 'lore'); },
    },
    member: {
      tx: () => stubTx({ slot: [{ path: 'lore/base-path.md' }],
        member: [{ libraryId: LIB, slotId: SLOT, id: MVER, title: 'RETAINED', role: 'lore', authority: 'canon', visibility: 'storyteller-private', provenance: PROV }] }),
      mutation: { kind: 'revise-member', title, provenance: PROV },
      row: mutRow({ baseLibraryId: LIB, baseSlotId: SLOT, baseMemberVersionId: MVER }),
      expect: (w) => { assert.equal(w.targetPath, 'lore/base-path.md'); assert.equal(w.metadata.role, 'lore'); assert.equal(w.metadata.title, title); },
    },
  };
}

describe('reservation precheck shares the settlement algorithm over retained base rows', () => {
  for (const [ti, title] of TITLES.entries()) {
    for (const name of ['scratch', 'candidate', 'member']) {
      it(`${name} title#${ti} (${bytes(title)} bytes): precheck succeeds, max row >= settled row, no insert/update`, async () => {
        const c = cases(title)[name];
        assert.equal(bytes(title), 240);
        const tx = c.tx();
        await precheckMutationReservation(tx, stageRow, c.row, c.mutation, reserved, 'exec');
        assert.ok(!tx.log.includes('insert') && !tx.log.includes('update'));
        const write = await resolveArtifactVersionWrite(c.tx(), STAGE, c.row, c.mutation);
        c.expect(write);
        const actual = settledRow(write);
        const max = maxArtifactVersionRow({ ...actual, revisionId: '', generation: 0n });
        assert.ok(measureRowBytes('library_artifact_version', max) >= measureRowBytes('library_artifact_version', actual));
      });
    }
  }

  it('241-byte title refused before any write for revise-candidate and revise-member', async () => {
    const title = 'a'.repeat(241);
    for (const name of ['candidate', 'member']) {
      const c = cases('x')[name];
      const tx = c.tx();
      await assert.rejects(precheckMutationReservation(tx, stageRow, c.row, { ...c.mutation, title }, reserved, 'exec'),
        (e) => e instanceof Error);
      assert.ok(!tx.log.includes('insert') && !tx.log.includes('update'));
    }
  });

  it('NUL in a title is refused; stored over-cap scratch title is corrupt/refused, never truncated', async () => {
    const c = cases('x').candidate;
    await assert.rejects(precheckMutationReservation(c.tx(), stageRow, c.row, { ...c.mutation, title: 'a\u0000b' }, reserved, 'exec'), (e) => e instanceof Error);
    const s = cases('x').scratch;
    const bad = stubTx({ pointer: [{ stageId: STAGE, artifactId: ART, versionId: VER }],
      version: [{ stageId: STAGE, artifactId: ART, versionId: VER, kind: 'scratch', metadata: { title: 'a'.repeat(241) }, targetPath: null }] });
    await assert.rejects(precheckMutationReservation(bad, stageRow, s.row, s.mutation, reserved, 'exec'), (e) => e instanceof Error);
  });

  it('precheck row carries retained base values, not fabricated title/role/path', async () => {
    const c = cases(TITLES[0]).member;
    const write = await resolveArtifactVersionWrite(c.tx(), STAGE, c.row, c.mutation);
    assert.equal(write.targetPath, 'lore/base-path.md');
    assert.notEqual(write.targetPath, 'a'.repeat(1024));
    assert.notEqual(write.metadata.title, 'x'.repeat(1024));
    assert.equal(write.targetBaseVersionId, MVER);
  });

  it('settlement still re-resolves actual rows: a changed base yields a different actual result', async () => {
    const c = cases('x').scratch;
    const changed = stubTx({ pointer: [{ stageId: STAGE, artifactId: ART, versionId: VER }],
      version: [{ stageId: STAGE, artifactId: ART, versionId: VER, kind: 'scratch', metadata: { title: 'changed' }, targetPath: null }] });
    const w = await resolveArtifactVersionWrite(changed, STAGE, c.row, c.mutation);
    assert.deepEqual(w.metadata, { title: 'changed' });
  });
});
