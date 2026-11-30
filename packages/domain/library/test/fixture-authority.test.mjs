import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import {
  assertActorOwns,
  assertTrustedActor,
  sortedPermissionLockOrder,
  validateAttachPermissionRow,
  validateAuthorPermissionRow,
} from '../test-dist/fixtures/authority-checks.js';
import { createFixtureAuthority } from '../test-dist/fixtures/authority.js';
import { composeFixture } from '../test-dist/fixtures/composition.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const issuer = {
  permissionId: id(10),
  epoch: 2,
  ownerId: 'owner-a',
  libraryId: id(20),
  purpose: 'world',
  releaseId: id(30),
};
const attachRow = {
  id: id(10),
  ownerId: 'owner-a',
  permissionKind: 'attach',
  purpose: 'world',
  collectionId: id(20),
  releaseId: id(30),
  reservedCollectionId: id(40),
  enabled: true,
  epoch: 2,
};
const expected = { ownerId: 'owner-a', reservedCollectionId: id(40) };
const refuses = { code: 'not-eligible' };

test('validateAttachPermissionRow accepts the exact positive row and returns the stored values', () => {
  assert.deepEqual(validateAttachPermissionRow(issuer, attachRow, expected), {
    permissionId: id(10),
    epoch: 2,
    ownerId: 'owner-a',
    libraryId: id(20),
    purpose: 'world',
  });
});

test('validateAttachPermissionRow refuses missing/disabled/wrong purpose/release/reserved collection/epoch/kind/owner', () => {
  const cases = [
    null,
    { ...attachRow, enabled: false },
    { ...attachRow, purpose: 'rules' },
    { ...attachRow, releaseId: id(31) },
    { ...attachRow, reservedCollectionId: id(41) },
    { ...attachRow, epoch: 3 },
    { ...attachRow, permissionKind: 'author', releaseId: null, reservedCollectionId: null },
    { ...attachRow, ownerId: 'owner-b' },
    { ...attachRow, collectionId: id(21) },
    { ...attachRow, id: id(11) },
  ];
  for (const row of cases) {
    assert.throws(() => validateAttachPermissionRow(issuer, row, expected), refuses);
  }
  assert.throws(
    () => validateAttachPermissionRow(issuer, attachRow, { ...expected, ownerId: 'owner-b' }),
    refuses,
  );
});

test('validateAuthorPermissionRow refuses an attach row, disabled, wrong purpose, changed epoch, missing', () => {
  const captured = { permissionId: id(10), epoch: 2, ownerId: 'owner-a', libraryId: id(20), purpose: 'world' };
  const authorRow = { ...attachRow, permissionKind: 'author', releaseId: null, reservedCollectionId: null };
  assert.equal(validateAuthorPermissionRow(captured, authorRow, { ownerId: 'owner-a' }).epoch, 2);
  for (const row of [null, attachRow, { ...authorRow, enabled: false }, { ...authorRow, purpose: 'rules' }, { ...authorRow, epoch: 3 }]) {
    assert.throws(() => validateAuthorPermissionRow(captured, row, { ownerId: 'owner-a' }), refuses);
  }
});

test('sortedPermissionLockOrder sorts and de-duplicates permission UUIDs and refuses conflicting duplicates', () => {
  const b = { ...issuer, permissionId: id(2) };
  const a = { ...issuer, permissionId: id(1) };
  assert.deepEqual(sortedPermissionLockOrder([b, a, b]), [id(1), id(2)]);
  assert.throws(() => sortedPermissionLockOrder([b, { ...b, epoch: 9 }]), refuses);
});

test('actor injection: composeFixture/createFixtureAuthority require a trusted actor; scope owner cannot override', () => {
  assert.throws(() => createFixtureAuthority(undefined), { code: 'invalid-input' });
  assert.throws(() => createFixtureAuthority(''), { code: 'invalid-input' });
  assert.throws(() => assertTrustedActor(null), { code: 'invalid-input' });
  assert.throws(() => assertActorOwns('actor-a', 'owner-b'), refuses);
  assert.doesNotThrow(() => assertActorOwns('actor-a', 'actor-a'));
  assert.throws(() => composeFixture({ database: {}, namespaces: [], executor: {} }), { code: 'invalid-input' });
});

test('actor mismatch is refused before any SQL (recording tx must stay unused)', async () => {
  const calls = [];
  const tx = { execute: async (q) => (calls.push(q), { rows: [] }) };
  const authority = createFixtureAuthority('actor-a');
  const scope = { ownerId: 'owner-b', campaignId: id(1), operationId: id(2), missionId: id(3) };
  await assert.rejects(() => authority.checkConsultations(tx, scope, []), refuses);
  await assert.rejects(() => authority.lockCustody(tx, scope), refuses);
  await assert.rejects(() => authority.checkBody(tx, scope, { id: id(4), digest: 'a'.repeat(64) }), refuses);
  assert.equal(calls.length, 0);
});

// SOURCE-STRUCTURE tests (static text inspection, not runtime SQL proof).
const authoritySource = readFileSync(new URL('../test/fixtures/authority.ts', import.meta.url), 'utf8');
function methodBody(name) {
  const start = authoritySource.indexOf(`    async ${name}(`);
  assert.ok(start >= 0, name);
  const next = authoritySource.indexOf('\n    async ', start + 10);
  return authoritySource.slice(start, next < 0 ? undefined : next);
}

test('source-structure: read-only authority methods use no row locks', () => {
  for (const name of ['checkRead', 'checkConsultations', 'checkBody', 'checkResult', 'checkHistoricalAdoption']) {
    const body = methodBody(name);
    assert.ok(!/\.for\(|FOR UPDATE|FOR SHARE|ForUpdate|ForShare|lockFixture|lockOperationForScope/.test(body), name);
  }
  const helper = authoritySource.slice(
    authoritySource.indexOf('async function readOperationForScope'),
    authoritySource.indexOf('async function loadInvocationBinding'),
  );
  assert.ok(!/FOR UPDATE|FOR SHARE|ForUpdate|ForShare|lockFixture/.test(helper));
});

test('source-structure: lockReleaseControl never queries collection_id = releaseId and is author-only', () => {
  const body = methodBody('lockReleaseControl');
  assert.ok(!/collection_id = \$\{releaseId\}/.test(body));
  assert.ok(/reserved_reference_release_id/.test(body));
  assert.ok(/validateAuthorPermissionRow/.test(body) && !/validateAttachPermissionRow/.test(body));
});

test('source-structure: lockOpening validates attach rows in sorted order; write path orders owner, campaign, operation', () => {
  assert.ok(/sortedPermissionLockOrder/.test(methodBody('lockOpening')));
  assert.ok(/validateAttachPermissionRow/.test(methodBody('lockOpening')));
  const w = authoritySource.slice(
    authoritySource.indexOf('async function lockOperationForScope'),
    authoritySource.indexOf('/** READ-ONLY'),
  );
  assert.ok(w.indexOf('await lockFixtureOwnerForShare') < w.indexOf('await loadFixtureCampaignForShare'));
  assert.ok(w.indexOf('await loadFixtureCampaignForShare') < w.indexOf('await loadFixtureOperationForUpdate'));
});

test('source-structure: production assertOpeningAttachmentIssuersCurrent no longer calls lockReleaseControl', () => {
  const src = readFileSync(new URL('../src/server/publication.ts', import.meta.url), 'utf8');
  const a = src.indexOf('async function assertOpeningAttachmentIssuersCurrent');
  const b = src.indexOf('async function openingKnowledgeViewAlreadyAdmitted');
  assert.ok(!/lockReleaseControl\(/.test(src.slice(a, b)));
});
