// LIB-E1-R06 T04. Pure runtime proof of the PRIVATE fixture row accounting (test-dist/fixtures/row-accounting)
// and its agreement with the production logical rules. No SQL. Real-DB readback is native (LIB-A6/A7).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  FIXTURE_COLUMNS,
  FIXTURE_ROW_CAPS,
  assertFixtureProspectiveRowFits,
  assertFixtureRowFits,
  measureFixtureRowBytes,
} from '../test-dist/fixtures/row-accounting.js';
import * as schema from '../test-dist/fixtures/schema.js';
import { FIXTURE_ALLOCATION_CHARGES, chargeAllocation } from '../test-dist/fixtures/admission.js';
import { measureRowBytes } from '../dist/internal/row-accounting.js';
import { assertMutationUpdate, maxMutationRow, precheckMaxShape } from '../dist/internal/row-shapes.js';
import { buildCompletePassageRootDelta, precheckPassageRootCapacity } from '../dist/server/publication.js';
import { getTableConfig } from 'drizzle-orm/pg-core';

const KIB = 1024;
const here = dirname(fileURLToPath(import.meta.url));
const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const sha = 'a'.repeat(64);
const limit = (fn) => assert.throws(fn, (e) => e.code === 'limit-exceeded');

const owner = (idText) => ({ id: idText, enabled: true, epoch: 0 });
const invocation = (scopeCanonical) => ({
  operationId: id(1), invocationId: id(2), missionId: id(3), logicalPosition: 0, stageId: id(4),
  expectedFence: 1, mutationDigest: sha, scopeCanonical,
});
const operation = (baseView, grantVector) => ({
  id: id(1), campaignId: id(2), ownerId: 'o', sceneId: id(3), reservedMissionId: id(4), baseView,
  baseViewDigest: sha, grantVector, grantVectorDigest: sha, budgetId: id(5), phase: 'admitting',
  resultBindingDigest: null, intentId: id(6),
});
/** Exact-fit payload: grow `text` until the complete row is exactly `target` bytes. */
function fitTo(table, build, target, filler = 'x') {
  const base = measureFixtureRowBytes(table, build(''));
  return build(filler.repeat(target - base));
}

describe('fixture registry agrees with the Drizzle declarations', () => {
  const tables = {
    fixture_allocation: schema.fixtureAllocation,
    fixture_owner: schema.fixtureOwner,
    fixture_publisher_permission: schema.fixturePublisherPermission,
    fixture_intent: schema.fixtureIntent,
    fixture_campaign: schema.fixtureCampaign,
    fixture_operation: schema.fixtureOperation,
    fixture_invocation: schema.fixtureInvocation,
    fixture_consultation: schema.fixtureConsultation,
    fixture_body: schema.fixtureBody,
    fixture_result: schema.fixtureResult,
    fixture_scene: schema.fixtureScene,
  };
  it('every fixture table has a registry, same SQL columns in declared order, and a cap', () => {
    assert.deepEqual(Object.keys(tables).sort(), Object.keys(FIXTURE_COLUMNS).sort());
    for (const [name, table] of Object.entries(tables)) {
      const config = getTableConfig(table);
      assert.equal(config.name, name);
      assert.deepEqual(config.columns.map((c) => c.name), FIXTURE_COLUMNS[name].map((c) => c[1]), name);
      assert.ok(FIXTURE_ROW_CAPS[name] > 0);
    }
  });
  it('R05 columns are present', () => {
    const perm = FIXTURE_COLUMNS.fixture_publisher_permission.map((c) => c[1]);
    for (const c of ['permission_kind', 'purpose', 'release_id', 'reserved_collection_id']) assert.ok(perm.includes(c), c);
    assert.ok(FIXTURE_COLUMNS.fixture_intent.some((c) => c[1] === 'reserved_reference_release_id'));
    for (const c of ['reserved_mission_id', 'base_view_digest', 'grant_vector_digest'])
      assert.ok(FIXTURE_COLUMNS.fixture_operation.some((x) => x[1] === c), c);
    for (const c of ['result_digest', 'prepared_digest']) assert.ok(FIXTURE_COLUMNS.fixture_scene.some((x) => x[1] === c), c);
  });
  it('declared caps equal the T04 contract', () => {
    assert.deepEqual(FIXTURE_ROW_CAPS, {
      fixture_allocation: 4 * KIB, fixture_owner: 16 * KIB, fixture_publisher_permission: 16 * KIB,
      fixture_scene: 16 * KIB, fixture_intent: 2048 * KIB, fixture_campaign: 64 * KIB, fixture_operation: 64 * KIB,
      fixture_invocation: 4 * KIB, fixture_consultation: 16 * KIB, fixture_body: 512 * KIB, fixture_result: 32 * KIB,
    });
  });
  it('a missing declared column is corruption, not an omission', () => {
    const { enabled: _e, ...partial } = owner('o');
    assert.throws(() => measureFixtureRowBytes('fixture_owner', partial), (e) => e.code === 'corrupt');
  });
});

describe('fixture caps (runtime)', () => {
  it('exact cap fits and cap+1 refuses for every capped table shape', () => {
    const cases = [
      ['fixture_owner', (t) => owner(t)],
      ['fixture_invocation', invocation],
      ['fixture_body', (t) => ({ operationId: id(1), bodyDigest: sha, canonicalOriginal: t })],
      ['fixture_result', (t) => ({ operationId: id(1), resultDigest: sha, canonicalOriginal: t })],
      ['fixture_campaign', (t) => ({ id: id(1), ownerId: 'o', genesisView: t, currentView: '', publishedSceneId: null, activeOperationId: null })],
    ];
    for (const [table, build] of cases) {
      const cap = FIXTURE_ROW_CAPS[table];
      const exact = fitTo(table, build, cap);
      assert.equal(assertFixtureRowFits(table, exact), cap, table);
      limit(() => assertFixtureRowFits(table, fitTo(table, build, cap + 1)));
    }
  });
  it('individually legal fields whose combined row exceeds the cap refuse', () => {
    const half = 40 * KIB; // each < 64 KiB, together > 64 KiB
    assert.doesNotThrow(() => assertFixtureRowFits('fixture_operation', operation('v'.repeat(half), '')));
    assert.doesNotThrow(() => assertFixtureRowFits('fixture_operation', operation('', 'g'.repeat(half))));
    limit(() => assertFixtureRowFits('fixture_operation', operation('v'.repeat(half), 'g'.repeat(half))));
  });
  it('a prospective update is judged on the whole row (current + changes)', () => {
    const current = operation('v'.repeat(40 * KIB), '');
    assert.doesNotThrow(() => assertFixtureProspectiveRowFits('fixture_operation', current, { phase: 'running' }));
    limit(() => assertFixtureProspectiveRowFits('fixture_operation', current, { grantVector: 'g'.repeat(40 * KIB) }));
    assert.throws(() => assertFixtureProspectiveRowFits('fixture_operation', current, { nope: 1 }), (e) => e.code === 'corrupt');
  });
  it('duplicated payload is counted twice', () => {
    const one = measureFixtureRowBytes('fixture_operation', operation('p'.repeat(1000), ''));
    const two = measureFixtureRowBytes('fixture_operation', operation('p'.repeat(1000), 'p'.repeat(1000)));
    assert.equal(two - one, 1000);
    const dup = 33 * KIB;
    limit(() => assertFixtureRowFits('fixture_operation', operation('p'.repeat(dup), 'p'.repeat(dup))));
  });
  it('NUL differs from a literal backslash-u sequence; astral is exact UTF-8', () => {
    const nul = measureFixtureRowBytes('fixture_body', { operationId: id(1), bodyDigest: sha, canonicalOriginal: '\u0000' });
    const lit = measureFixtureRowBytes('fixture_body', { operationId: id(1), bodyDigest: sha, canonicalOriginal: '\\u0000' });
    const empty = measureFixtureRowBytes('fixture_body', { operationId: id(1), bodyDigest: sha, canonicalOriginal: '' });
    assert.equal(nul - empty, 6); // JSON escapes NUL as the six characters \u0000
    assert.equal(lit - empty, 7); // literal backslash is escaped: \\u0000
    assert.notEqual(nul, lit);
    const astral = measureFixtureRowBytes('fixture_body', { operationId: id(1), bodyDigest: sha, canonicalOriginal: '\u{1F600}' });
    assert.equal(astral - empty, 4);
  });
  it('bigint is its exact decimal encoding (no precision loss, no number coercion)', () => {
    const gate = (usedBytes) => ({ id: 1, maxBytes: 67108864n, usedBytes, ownerReservedCount: 0, openingReservedCount: 0,
      referenceReservedCount: 0, operationReservedCount: 0, campaignReservedCount: 0 });
    const huge = 2n ** 63n - 1n;
    const a = measureFixtureRowBytes('fixture_allocation', gate(huge));
    const b = measureFixtureRowBytes('fixture_allocation', { ...gate(0n), usedBytes: huge.toString() });
    assert.equal(a, b);
    assert.equal(a - measureFixtureRowBytes('fixture_allocation', gate(0n)), 18); // 19 digits vs 1
    assert.throws(() => measureFixtureRowBytes('fixture_allocation', { ...gate(0n), usedBytes: 1.5 }), (e) => e.code === 'corrupt');
  });
  it('logical rules agree with production for an equivalent row', () => {
    const fixtureBytes = measureFixtureRowBytes('fixture_owner', owner('é\u{1F600}\u0000'));
    assert.equal(fixtureBytes, Buffer.byteLength(JSON.stringify(['é\u{1F600}\u0000', true, 0]), 'utf8'));
    const prod = measureRowBytes('library_active_artifact', { stageId: id(1), artifactId: id(2), versionId: id(3), targetPath: 'é', targetSlotId: id(4) });
    assert.equal(prod, Buffer.byteLength(JSON.stringify([id(1), id(2), id(3), 'é', id(4)]), 'utf8'));
  });
  it('allocation singleton is bounded at 4 KiB', () => {
    const gate = { id: 1, maxBytes: 67108864n, usedBytes: 4096n, ownerReservedCount: 0, openingReservedCount: 0,
      referenceReservedCount: 0, operationReservedCount: 0, campaignReservedCount: 0 };
    assert.ok(assertFixtureRowFits('fixture_allocation', gate) < 4 * KIB);
    limit(() => assertFixtureRowFits('fixture_allocation', { ...gate, usedBytes: '1'.repeat(4 * KIB) }));
  });
});

describe('production shapes consumed by T04 (retained maximum, passage root, settlement)', () => {
  const canonical = JSON.stringify(['m', 'x'.repeat(1000)]);
  const mutation = {
    stageId: id(1), invocationId: id(2), requestDigest: sha, requestCanonical: canonical, scopeId: id(3),
    namespaceDigest: sha, expectedFence: 1, reservedArtifactId: id(4), reservedDocumentId: id(5),
    reservedArtifactVersionId: id(6), baseArtifactId: null, baseArtifactVersionId: null, baseLibraryId: null,
    baseSlotId: null, baseMemberVersionId: null, status: 'pending', settledFence: null, settledDigest: null,
    outcomeCode: null, attemptCount: 0,
    permitState: [{ originalItemId: id(2), originalCanonical: canonical, originalDigest: sha, attemptCount: 0, attempts: [], disposition: 'active' }],
  };
  it('two-attempt maximum retained shape is larger than the reserved row and fits', () => {
    const max = maxMutationRow(mutation);
    assert.equal(max.permitState[0].attempts.length, 2);
    assert.ok(precheckMaxShape('library_mutation', max) > measureRowBytes('library_mutation', mutation));
  });
  it('original reserved settlement succeeds with zero unallocated capacity (no capacity input exists)', () => {
    assert.equal(assertMutationUpdate.length, 2); // (row, changes): no free-capacity counter parameter
    const bytes = assertMutationUpdate(mutation, { status: 'applied', settledFence: 2, settledDigest: sha });
    assert.ok(bytes <= 160 * KIB);
  });
  it('passage-inclusive complete root size decides the root cap', () => {
    const SCENE = id(0x18);
    const ctx = {
      prepId: id(0x17), stageId: id(0x16), sceneId: SCENE, title: 'Scene', storyScopeId: id(5), reservedRootId: id(0x19),
      passageSlotId: id(0x32), passageVersionId: id(0x1e),
      view: { storyRoot: { libraryId: id(6), rootId: id(7), digest: sha, format: 'library.root.v1' } },
      sparseDelta: { parentMemberCount: 5, parentOrdinal: 1 },
    };
    const cap = (n) => ({
      reservedMemberId: id(0x1000 + n), reservedVersionId: id(0x2000 + n),
      commitmentInput: {
        targetPath: `lore/${n}.md`, scopeId: id(5),
        revision: { documentId: id(0x3000 + n), revisionId: sha, generation: 1 },
        metadata: { role: 'source-passage', authority: 'canon', visibility: 'player-known', title: `Lore ${n}`,
          provenance: [{ kind: 'reserved-scene', sceneId: SCENE }] },
        baseVersionId: null,
      },
    });
    const caps = (k) => Array.from({ length: k }, (_, n) => cap(n));
    const fits = (k) => { try { precheckPassageRootCapacity(ctx, caps(k)); return true; } catch (e) { if (e.code === 'limit-exceeded') return false; throw e; } };
    let lo = 0, hi = 4000;
    while (lo < hi) { const mid = (lo + hi + 1) >> 1; if (fits(mid)) lo = mid; else hi = mid - 1; }
    assert.ok(lo > 100 && lo < 4000, `k=${lo}`);
    const rev = { documentId: SCENE, revisionId: sha, generation: 1 };
    const complete = (k) => buildCompletePassageRootDelta(ctx, caps(k), rev);
    const bytes = (k) => Buffer.byteLength(complete(k).rootCommitment.canonical, 'utf8');
    assert.ok(complete(lo).members.some((m) => m.memberId === ctx.passageSlotId), 'complete delta includes the passage');
    assert.equal(complete(lo).members.length, lo + 1);
    // The accept/refuse boundary is exactly the PASSAGE-INCLUSIVE canonical size against 500 KiB.
    assert.ok(bytes(lo) <= 500 * KIB, `fit ${bytes(lo)}`);
    // The next capture is refused by the complete-row root cap (canonical + digest/columns), within one
    // capture of the 500 KiB canonical bound; a capture-only measurement would admit many more members.
    assert.ok(bytes(lo + 1) > 500 * KIB - 1024, `refuse ${bytes(lo + 1)}`);
    assert.ok(bytes(lo + 1) - bytes(lo) < 1024);
  });
});

describe('allocation retention (pure chargeAllocation)', () => {
  const gate = { ownerReservedCount: 0, openingReservedCount: 0, referenceReservedCount: 0, operationReservedCount: 0,
    campaignReservedCount: 0, usedBytes: 4096n, maxBytes: 67108864n };
  it('failed/retained keys keep occupying capacity: no refund path and the 5th opening still refuses', () => {
    let g = gate;
    for (let i = 0; i < 4; i += 1) g = chargeAllocation(g, FIXTURE_ALLOCATION_CHARGES.opening);
    const retained = g;
    // a "failed" later attempt changes nothing and frees nothing
    limit(() => chargeAllocation(g, FIXTURE_ALLOCATION_CHARGES.opening));
    assert.deepEqual(g, retained);
    assert.equal(g.usedBytes, 4096n + 4n * BigInt((2 * 1024 + 64 + 1776) * KIB));
    assert.equal(chargeAllocation.length, 2); // (gate, charge): no release/refund operation exists
  });
  it('global 64 MiB cap and 1776 KiB fixed group arithmetic are preserved', () => {
    assert.equal(FIXTURE_ALLOCATION_CHARGES.continuation.bytes, (2 * 1024 + 1776) * KIB);
    assert.equal(schema.FIXTURE_MAX_BYTES, 67108864n);
    limit(() => chargeAllocation({ ...gate, usedBytes: 67108864n - 1n }, FIXTURE_ALLOCATION_CHARGES.owner));
  });
});

describe('fixture accounting wiring (SOURCE STRUCTURE, additional to the runtime tests above)', () => {
  it('every fixture INSERT is preceded by a complete-row check', () => {
    for (const file of ['admission', 'lifecycle', 'mission', 'publication']) {
      const src = readFileSync(join(here, `fixtures/${file}.ts`), 'utf8');
      const inserts = (src.match(/INSERT INTO fixture_/g) ?? []).length;
      const checks = (src.match(/assertFixtureRowFits\(/g) ?? []).length;
      assert.ok(checks >= inserts, `${file}: ${checks} checks for ${inserts} inserts`);
    }
  });
});
