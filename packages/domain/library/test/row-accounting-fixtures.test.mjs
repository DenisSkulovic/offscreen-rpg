// LIB-E1-R06 T04. Pure runtime proof of the PRIVATE fixture row accounting (test-dist/fixtures/row-accounting)
// and its agreement with the production logical rules. No SQL. Real-DB readback is native (LIB-A6/A7).
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, it } from 'node:test';
import {
  FIXTURE_CANONICAL_TEXT_CAPS,
  FIXTURE_COLUMNS,
  FIXTURE_ROW_CAPS,
  decodeFixtureCanonicalText,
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

const arr = (t) => JSON.stringify([t]);
const bodyText = (t) => JSON.stringify(['library.fixture.body.v1', t]);
const resultText = (t) => JSON.stringify(['library.fixture.result.v1', t]);
const owner = (idText) => ({ id: idText, enabled: true, epoch: 0 });
const invocation = (t) => ({
  operationId: id(1), invocationId: id(2), missionId: id(3), logicalPosition: 0, stageId: id(4),
  expectedFence: 1, mutationDigest: sha, scopeCanonical: arr(t),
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
      ['fixture_body', (t) => ({ operationId: id(1), bodyDigest: sha, canonicalOriginal: bodyText(t) })],
      ['fixture_result', (t) => ({ operationId: id(1), resultDigest: sha, canonicalOriginal: resultText(t) })],
      ['fixture_campaign', (t) => ({ id: id(1), ownerId: 'o', genesisView: arr(t), currentView: arr(''), publishedSceneId: null, activeOperationId: null })],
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
    assert.doesNotThrow(() => assertFixtureRowFits('fixture_operation', operation(arr('v'.repeat(half)), arr(''))));
    assert.doesNotThrow(() => assertFixtureRowFits('fixture_operation', operation(arr(''), arr('g'.repeat(half)))));
    limit(() => assertFixtureRowFits('fixture_operation', operation(arr('v'.repeat(half)), arr('g'.repeat(half)))));
  });
  it('a prospective update is judged on the whole row (current + changes)', () => {
    const current = operation(arr('v'.repeat(40 * KIB)), arr(''));
    assert.doesNotThrow(() => assertFixtureProspectiveRowFits('fixture_operation', current, { phase: 'running' }));
    limit(() => assertFixtureProspectiveRowFits('fixture_operation', current, { grantVector: arr('g'.repeat(40 * KIB)) }));
    assert.throws(() => assertFixtureProspectiveRowFits('fixture_operation', current, { nope: 1 }), (e) => e.code === 'corrupt');
    // a non-canonical prospective change is corruption, not a size problem
    assert.throws(() => assertFixtureProspectiveRowFits('fixture_operation', current, { grantVector: '[ 1 ]' }), (e) => e.code === 'corrupt');
  });
  it('duplicated payload is counted twice (decoded value measured per column)', () => {
    const p = arr('p'.repeat(1000));
    const one = measureFixtureRowBytes('fixture_operation', operation(p, arr('')));
    const two = measureFixtureRowBytes('fixture_operation', operation(p, p));
    assert.equal(two - one, 1000);
    const dup = 33 * KIB;
    limit(() => assertFixtureRowFits('fixture_operation', operation(arr('p'.repeat(dup)), arr('p'.repeat(dup)))));
  });
  it('exact hand-computed logical bytes: canonical payload is measured as the decoded array, not an escaped string', () => {
    const text = resultText(''); // ["library.fixture.result.v1",""]
    const row = { operationId: id(1), resultDigest: sha, canonicalOriginal: text };
    // [ "uuid"(38) , "sha"(66) , <decoded array> ]  = 1+38+1+66+1+len+1
    assert.equal(text, '["library.fixture.result.v1",""]');
    assert.equal(measureFixtureRowBytes('fixture_result', row), 108 + text.length);
    assert.equal(text.length, 32);
    assert.equal(measureFixtureRowBytes('fixture_result', row), 140);
    // a plain-string measurement would add 2 outer quotes + 4 escaped inner quotes = 6 more bytes. Distinguishes decoded from text.
    assert.equal(Buffer.byteLength(JSON.stringify(['u'.repeat(36), sha, text]), 'utf8') - 140, 6);
  });
  it('canonical round trip: non-canonical, non-array, unsupported text is corruption', () => {
    const body = (t) => ({ operationId: id(1), bodyDigest: sha, canonicalOriginal: t });
    const corrupt = (t) => assert.throws(() => measureFixtureRowBytes('fixture_body', body(t)), (e) => e.code === 'corrupt', t);
    corrupt('[ 1 ]'); // whitespace
    corrupt('["\\u0061"]'); // needless escape of "a"
    corrupt('["\\u00e9"]'); // escaped non-ASCII that canonical encoding writes raw
    corrupt('[1.0]'); // number re-encodes as 1
    corrupt('[1e999]'); // Infinity unsupported
    corrupt('{}'); // object where an array is required
    corrupt('"x"'); // scalar
    corrupt('not json');
    corrupt('');
    assert.throws(() => measureFixtureRowBytes('fixture_body', body(5)), (e) => e.code === 'corrupt');
    // canonicalJson columns accept a canonical object but still refuse integer-like key reordering and scalars
    const camp = (g) => ({ id: id(1), ownerId: 'o', genesisView: g, currentView: '{}', publishedSceneId: null, activeOperationId: null });
    assert.doesNotThrow(() => measureFixtureRowBytes('fixture_campaign', camp('{"b":1,"a":2}')));
    assert.throws(() => measureFixtureRowBytes('fixture_campaign', camp('{"b":1,"1":2}')), (e) => e.code === 'corrupt');
    assert.throws(() => measureFixtureRowBytes('fixture_campaign', camp('7')), (e) => e.code === 'corrupt');
  });
  it('opaque identity text is NOT reinterpreted as JSON', () => {
    const inv = { ...invocation('[]'), mutationDigest: '[ not json ]' };
    assert.doesNotThrow(() => measureFixtureRowBytes('fixture_invocation', inv));
    assert.doesNotThrow(() => measureFixtureRowBytes('fixture_owner', owner('{ not json')));
  });
  it('NUL differs from a literal backslash-u sequence; astral is exact UTF-8', () => {
    const m = (t) => measureFixtureRowBytes('fixture_body', { operationId: id(1), bodyDigest: sha, canonicalOriginal: bodyText(t) });
    const empty = m('');
    assert.equal(m('\u0000') - empty, 6); // canonical encoding escapes NUL as the six characters \u0000
    assert.equal(m('\\u0000') - empty, 7); // literal backslash is escaped: \\u0000
    assert.notEqual(m('\u0000'), m('\\u0000'));
    assert.equal(m('\u{1F600}') - empty, 4); // raw astral char: 4 UTF-8 bytes
    assert.equal(m('é') - empty, 2);
    // the stored NUL text is the six ASCII characters; a raw NUL character in text is invalid JSON
    assert.throws(() => measureFixtureRowBytes('fixture_body', { operationId: id(1), bodyDigest: sha, canonicalOriginal: '["\u0000"]' }), (e) => e.code === 'corrupt');
  });
  it('physical canonical-text cap is enforced separately from the logical row cap', () => {
    for (const [table, col, kind] of [
      ['fixture_body', 'canonical_original', 'canonical'], ['fixture_result', 'canonical_original', 'canonical'],
      ['fixture_intent', 'original_request', 'canonical'], ['fixture_operation', 'grant_vector', 'canonical'],
      ['fixture_scene', 'post_view', 'canonicalJson'], ['fixture_invocation', 'scope_canonical', 'canonicalJson'],
    ]) {
      const cap = FIXTURE_CANONICAL_TEXT_CAPS[`${table}.${col}`];
      assert.ok(cap > 0 && cap <= FIXTURE_ROW_CAPS[table], `${table}.${col}`);
      const exact = arr('x'.repeat(cap - 4));
      assert.equal(Buffer.byteLength(exact), cap);
      assert.doesNotThrow(() => decodeFixtureCanonicalText(table, col, kind, exact), `${table}.${col} cap`);
      limit(() => decodeFixtureCanonicalText(table, col, kind, arr('x'.repeat(cap - 3))));
    }
    // physical text at its cap passes the physical check yet the COMPLETE row (text + other columns) refuses on logical size
    const cap = FIXTURE_CANONICAL_TEXT_CAPS['fixture_result.canonical_original'];
    const row = { operationId: id(1), resultDigest: sha, canonicalOriginal: arr('x'.repeat(cap - 4)) };
    assert.doesNotThrow(() => decodeFixtureCanonicalText('fixture_result', 'canonical_original', 'canonical', row.canonicalOriginal));
    limit(() => assertFixtureRowFits('fixture_result', row));
    // logical measurement counts decoded bytes only: exact-cap row fits, one more byte refuses
    const fit = fitTo('fixture_result', (t) => ({ operationId: id(1), resultDigest: sha, canonicalOriginal: resultText(t) }), cap);
    assert.equal(assertFixtureRowFits('fixture_result', fit), cap);
  });
  it('a missing nullable intent column is corruption (strict, never defaulted to null)', () => {
    const full = { id: id(1), ownerId: 'o', clientKey: 'k', kind: 'opening', state: 'reserved', originalRequest: '["r"]',
      requestDigest: sha, reservedOperationId: id(2), reservedCampaignId: id(3), reservedReferenceReleaseId: null,
      sourceCapture: '{}', issuerCapture: '[]', authorClientKey: null, expectedPredecessorDigest: null, originalOperationGroupBytes: 1n };
    assert.doesNotThrow(() => measureFixtureRowBytes('fixture_intent', full));
    for (const k of ['authorClientKey', 'expectedPredecessorDigest']) {
      const { [k]: _omit, ...partial } = full;
      assert.throws(() => measureFixtureRowBytes('fixture_intent', partial), (e) => e.code === 'corrupt', k);
    }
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
  const files = ['admission', 'lifecycle', 'mission', 'publication'];
  it('every fixture INSERT and UPDATE is preceded by a complete-row check', () => {
    for (const file of files) {
      const src = readFileSync(join(here, `fixtures/${file}.ts`), 'utf8');
      const inserts = (src.match(/INSERT INTO fixture_/g) ?? []).length;
      const updates = (src.match(/UPDATE fixture_/g) ?? []).length;
      const insertChecks = (src.match(/assertFixtureRowFits\(/g) ?? []).length;
      const updateChecks = (src.match(/assertFixture(?:UpdateFits|ProspectiveRowFits)\(/g) ?? []).length;
      assert.ok(insertChecks >= inserts, `${file}: ${insertChecks} row checks for ${inserts} inserts`);
      assert.ok(updateChecks >= updates, `${file}: ${updateChecks} update checks for ${updates} updates`);
      // positional: the nearest preceding check sits before each statement with no other statement between
      const stmt = /(INSERT INTO|UPDATE) fixture_/g;
      let m;
      while ((m = stmt.exec(src)) !== null) {
        const before = src.slice(0, m.index);
        const wanted = m[1] === 'INSERT INTO' ? /assertFixtureRowFits\(/g : /assertFixture(?:UpdateFits|ProspectiveRowFits)\(/g;
        const lastCheck = [...before.matchAll(wanted)].pop();
        assert.ok(lastCheck !== undefined, `${file}@${m.index}: no check before statement`);
        const between = before.slice(lastCheck.index);
        assert.ok(!/(INSERT INTO|UPDATE) fixture_/.test(between), `${file}@${m.index}: another statement between check and ${m[0]}`);
      }
    }
  });
  it('the schema DDL initial singleton insert is the only unchecked fixture INSERT (constant, 4 KiB cap)', () => {
    const src = readFileSync(join(here, 'fixtures/schema.ts'), 'utf8');
    assert.equal((src.match(/INSERT INTO fixture_/g) ?? []).length, 1);
  });
});
