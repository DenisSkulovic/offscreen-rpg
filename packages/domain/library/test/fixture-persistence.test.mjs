import assert from 'node:assert/strict';
import test from 'node:test';
import {
  assertFixturePermissionShape,
  assertStoredTextDigest,
  canonicalKnowledgeViewText,
  fixtureSha256Hex,
  readStoredKnowledgeView,
} from '../test-dist/fixtures/canonical.js';
import { mapOperationRow } from '../test-dist/fixtures/admission.js';
import {
  fixtureSchemaCreateStatements,
} from '../test-dist/fixtures/schema.js';

const id = (n) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const hex = (c) => c.repeat(64);
const view = {
  storyRoot: { libraryId: id(1), rootId: id(2), digest: hex('a'), format: 'library.root.v1' },
  attachments: { id: id(3), digest: hex('b') },
};

test('base_view round-trips a strict KnowledgeView and verifies canonical bytes + digest', () => {
  const canonical = canonicalKnowledgeViewText(view);
  assert.deepEqual(readStoredKnowledgeView(canonical, fixtureSha256Hex(canonical)), JSON.parse(canonical));
  assert.throws(() => readStoredKnowledgeView(canonical, hex('0')), { code: 'corrupt' });
  assert.throws(() => readStoredKnowledgeView(` ${canonical}`, fixtureSha256Hex(` ${canonical}`)), {
    code: 'corrupt',
  });
});

test('base_view refuses OperationReservation-shaped JSON', () => {
  const reservation = JSON.stringify({
    budgetId: id(9),
    scope: { ownerId: 'o', campaignId: id(4), operationId: id(5), missionId: id(6) },
    sceneId: id(7),
    base: { kind: 'opening' },
  });
  assert.throws(() => readStoredKnowledgeView(reservation, fixtureSha256Hex(reservation)), {
    code: 'corrupt',
  });
});

test('mapOperationRow refuses a reservation-shaped stored base_view', () => {
  const reservation = JSON.stringify({ budgetId: id(9), base: { kind: 'opening' } });
  assert.throws(
    () =>
      mapOperationRow({
        id: id(5),
        campaign_id: id(4),
        owner_id: 'o',
        scene_id: id(7),
        reserved_mission_id: id(6),
        base_view: reservation,
        base_view_digest: fixtureSha256Hex(reservation),
        grant_vector: '[]',
        grant_vector_digest: fixtureSha256Hex('[]'),
        budget_id: id(9),
        phase: 'admitting',
        result_binding_digest: null,
        intent_id: id(8),
      }),
    { code: 'corrupt' },
  );
  assert.throws(() => assertStoredTextDigest('[]', hex('0')), { code: 'corrupt' });
});

test('permission shape mirrors author/attach CHECK constraints', () => {
  assertFixturePermissionShape({ permissionKind: 'author', purpose: 'world' });
  assertFixturePermissionShape({
    permissionKind: 'attach',
    purpose: 'rules',
    releaseId: id(1),
    reservedCollectionId: id(2),
    epoch: 3,
  });
  const bad = [
    { permissionKind: 'author', purpose: 'world', releaseId: id(1) },
    { permissionKind: 'author', purpose: 'world', reservedCollectionId: id(2) },
    { permissionKind: 'attach', purpose: 'world', releaseId: id(1) },
    { permissionKind: 'attach', purpose: 'world', reservedCollectionId: id(2) },
    { permissionKind: 'author', purpose: 'attach' },
    { permissionKind: 'world', purpose: 'world' },
    { permissionKind: 'author', purpose: 'world', epoch: 0 },
  ];
  for (const input of bad) {
    assert.throws(() => assertFixturePermissionShape(input), { code: 'conflict' }, JSON.stringify(input));
  }
});

test('fixture DDL declares the exact permission/intent/operation/scene identity columns and checks', () => {
  const ddl = fixtureSchemaCreateStatements().join('\n');
  for (const needle of [
    'permission_kind text NOT NULL',
    'UNIQUE NULLS NOT DISTINCT (owner_id, permission_kind, purpose, collection_id, release_id, reserved_collection_id)',
    'CHECK (epoch >= 1)',
    'reserved_reference_release_id uuid',
    'fixture_operation_reserved_mission_id UNIQUE (reserved_mission_id)',
    'base_view_digest text NOT NULL',
    'prepared_digest text NOT NULL',
    'result_digest text NOT NULL',
  ]) {
    assert.ok(ddl.includes(needle), needle);
  }
});
