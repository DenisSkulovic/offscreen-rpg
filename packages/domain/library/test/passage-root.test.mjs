import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  buildCompletePassageRootDelta,
  precheckPassageRootCapacity,
} from '../dist/server/publication.js';
import { commitmentPreparation } from '../dist/server/identity-codec.js';

const SRC = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), '../src/server/publication.ts'),
  'utf8',
);
const u = (n) => `00000000-0000-4000-8000-${n.toString(16).padStart(12, '0')}`;
const h = (n) => n.toString(16).padStart(64, '0');
const SCENE = u(0x18);
const SCOPE = u(5);
const rev = (n) => ({ documentId: u(0x18), revisionId: h(n), generation: 1 });

function context(parentMemberCount) {
  return {
    prepId: u(0x17),
    stageId: u(0x16),
    sceneId: SCENE,
    title: 'Scene',
    storyScopeId: SCOPE,
    reservedRootId: u(0x19),
    passageSlotId: u(0x32),
    passageVersionId: u(0x1e),
    view: { storyRoot: { libraryId: u(6), rootId: u(7), digest: h(1), format: 'library.root.v1' } },
    sparseDelta: { parentMemberCount, parentOrdinal: 1 },
  };
}
function capture(n, baseVersionId) {
  return {
    reservedMemberId: u(0x100 + n),
    reservedVersionId: u(0x200 + n),
    commitmentInput: {
      targetPath: `lore/${n}.md`,
      scopeId: SCOPE,
      revision: { documentId: u(0x300 + n), revisionId: h(0x40 + n), generation: 1 },
      metadata: {
        role: 'source-passage',
        authority: 'canon',
        visibility: 'player-known',
        title: `Lore ${n}`,
        provenance: [{ kind: 'reserved-scene', sceneId: SCENE }],
      },
      baseVersionId,
    },
  };
}

describe('complete passage root delta', () => {
  it('empty selection: exactly one passage, count parent+1', () => {
    const d = buildCompletePassageRootDelta(context(5), [], rev(9));
    assert.equal(d.members.length, 1);
    assert.equal(d.members[0].memberId, u(0x32));
    assert.equal(d.members[0].path, `scenes/${SCENE}.json`);
    assert.equal(d.members[0].baseVersionId, null);
    assert.equal(d.members[0].metadata.role, 'source-passage');
    assert.equal(d.resultingMemberCount, 6);
    assert.equal(d.nextOrdinal, 2);
  });
  it('one revised member + passage: parent+1; two new + passage: parent+3', () => {
    const revised = buildCompletePassageRootDelta(context(5), [capture(1, u(0x999))], rev(9));
    assert.equal(revised.members.length, 2);
    assert.equal(revised.resultingMemberCount, 6);
    const added = buildCompletePassageRootDelta(context(5), [capture(1, null), capture(2, null)], rev(9));
    assert.equal(added.members.length, 3);
    assert.equal(added.resultingMemberCount, 8);
    const ids = added.members.map((m) => m.memberId);
    assert.deepEqual(ids, [...ids].sort());
  });
  it('passage revision changes root and preparation commitment; descriptive-only root differs', () => {
    const caps = [capture(1, null)];
    const a = buildCompletePassageRootDelta(context(5), caps, rev(9));
    const b = buildCompletePassageRootDelta(context(5), caps, rev(10));
    assert.notEqual(a.rootCommitment.digest, b.rootCommitment.digest);
    const prep = (d, r) =>
      commitmentPreparation({
        prepId: u(0x17),
        scope: { ownerId: 'o', campaignId: u(1), operationId: u(2), missionId: u(3) },
        view: {
          storyRoot: context(5).view.storyRoot,
          attachments: { id: u(8), digest: h(2) },
        },
        seal: { id: u(0x15), digest: h(6) },
        body: { id: u(0x14), digest: h(5) },
        result: { id: u(0x16), digest: h(7) },
        capturedGrantTuples: [],
        namespaceDigest: h(3),
        nextRoot: { libraryId: u(6), rootId: u(0x19), digest: d.rootCommitment.digest, format: 'library.root.v1' },
        passageRevision: { scopeId: SCOPE, revision: r },
        passageMemberVersionId: u(0x1e),
        members: d.members,
      }).digest;
    assert.notEqual(prep(a, rev(9)), prep(b, rev(10)));
    const withoutPassage = a.members.filter((m) => m.memberId !== u(0x32));
    assert.equal(withoutPassage.length, 1);
    assert.equal(a.members.length, 2);
  });
  it('capacity precheck refuses over-bound counts and path collision before origin', () => {
    assert.throws(() => precheckPassageRootCapacity(context(4096), []), { code: 'limit-exceeded' });
    assert.doesNotThrow(() => precheckPassageRootCapacity(context(4095), []));
    assert.throws(
      () => precheckPassageRootCapacity({ ...context(5), sparseDelta: { parentMemberCount: 5, parentOrdinal: 2048 } }, []),
      { code: 'limit-exceeded' },
    );
    const clash = capture(1, null);
    clash.commitmentInput.targetPath = `scenes/${SCENE}.json`;
    assert.throws(() => precheckPassageRootCapacity(context(5), [clash]), { code: 'conflict' });
  });
});

describe('passage root wiring (source structure)', () => {
  it('lock order: nonlocking lookup, stage lock, then preparation lock', () => {
    const body = SRC.slice(SRC.indexOf('async function verifyPassageAdoptionInputs('));
    const end = body.indexOf('\nasync function verifyHistoricalAdoptionRows');
    const fn = body.slice(0, end);
    const lookup = fn.indexOf('const [lookupRow]');
    const stage = fn.indexOf('.from(libraryStage)');
    const prep = fn.indexOf(".for('update');", fn.indexOf('const [prepRow]'));
    assert.ok(lookup > 0 && stage > lookup && prep > stage);
    assert.equal(fn.slice(lookup, stage).includes(".for('update')"), false);
  });
  it('every phase uses the shared builder; no per-phase member lists', () => {
    assert.equal(SRC.includes('captures.map((capture) => buildMemberDeltaFromCapture(capture))'), true);
    assert.equal((SRC.match(/buildMemberDeltaFromCapture\(capture\)/g) ?? []).length, 1);
    assert.match(SRC, /memberCount: verified\.delta\.resultingMemberCount/);
    assert.match(SRC, /precheckPassageRootCapacity\(reserved, captures\);\n[\s\S]*issueConfirmedPassagePermit/);
  });
});
