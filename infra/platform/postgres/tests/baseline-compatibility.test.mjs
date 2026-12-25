import { test } from 'vitest';
import assert from 'node:assert/strict';
import {
  assessClusterSpec,
  expectedClusterSpec,
  parseQuantity,
  firstMismatch,
} from '../bootstrap/compatibility.mjs';

test('the trusted specimen is compatible, preserving explicit topology', () => {
  const spec = expectedClusterSpec('release');
  assert.deepEqual(assessClusterSpec('release', spec), {
    ok: true,
    instances: 1,
  });
  spec.instances = 2;
  assert.deepEqual(assessClusterSpec('release', spec), {
    ok: true,
    instances: 2,
  });
  assert.equal(
    assessClusterSpec('release', spec, { exactInstances: true }).ok,
    false,
  );
  for (const count of [0, -1, 1.5, '2', NaN, Infinity]) {
    spec.instances = count;
    assert.equal(assessClusterSpec('release', spec).ok, false);
  }
});

test('security drift and omitted defaults refuse with exact path', () => {
  const cases = [
    [
      (s) => {
        s.enableSuperuserAccess = true;
      },
      '/spec/enableSuperuserAccess',
    ],
    [
      (s) => {
        delete s.enableSuperuserAccess;
      },
      '/spec/enableSuperuserAccess',
    ],
    [
      (s) => {
        s.postgresql.pg_hba = ['host all all 0.0.0.0/0 trust'];
      },
      '/spec/postgresql/pg_hba',
    ],
    [
      (s) => {
        s.plugins = [{ name: 'unexpected' }];
      },
      '/spec/plugins',
    ],
    [
      (s) => {
        s.storage.storageClass = 'foreign';
      },
      '/spec/storage/storageClass',
    ],
    [
      (s) => {
        s.postgresql.parameters.max_connections = 100;
      },
      '/spec/postgresql/parameters/max_connections',
    ],
  ];
  for (const [mutate, path] of cases) {
    const spec = expectedClusterSpec('release');
    mutate(spec);
    assert.deepEqual(assessClusterSpec('release', spec), { ok: false, path });
  }
});

test('quantity normalization is exact and limited to known fields', () => {
  const spec = expectedClusterSpec('release');
  spec.resources.limits.memory = '0.75Gi';
  spec.resources.requests.cpu = '0.1';
  assert.equal(assessClusterSpec('release', spec).ok, true);
  spec.resources.limits.memory = '769Mi';
  assert.equal(assessClusterSpec('release', spec).ok, false);
  assert.equal(parseQuantity('1e1000000'), null);
  assert.equal(parseQuantity(1024), null);
});

test('object order is immaterial, array order and missing keys are not', () => {
  assert.equal(firstMismatch({ a: 1, b: 2 }, { b: 2, a: 1 }), null);
  assert.equal(firstMismatch({ a: [1, 2] }, { a: [2, 1] }), '/a/0');
  assert.equal(firstMismatch({ a: null }, {}), '/a');
});

test('fresh admission requires both exact ACL hooks; historical observation remains compatible', () => {
  const fresh = expectedClusterSpec('release');
  const old = expectedClusterSpec('release', { historical: true });
  const options = { exactInstances: true, freshAdmission: true };
  assert.equal(assessClusterSpec('release', fresh, options).ok, true);
  assert.equal(assessClusterSpec('release', old, options).ok, false);
  assert.equal(assessClusterSpec('release', old).ok, true);
  for (const hook of ['postInitSQL', 'postInitApplicationSQL']) {
    const missing = structuredClone(fresh);
    missing.bootstrap.initdb = Object.fromEntries(
      Object.entries(missing.bootstrap.initdb).filter(
        ([name]) => name !== hook,
      ),
    );
    assert.equal(assessClusterSpec('release', missing).ok, false);
    assert.equal(assessClusterSpec('release', missing, options).ok, false);
    const tampered = structuredClone(fresh);
    tampered.bootstrap.initdb[hook].push('SELECT 1;');
    assert.equal(assessClusterSpec('release', tampered).ok, false);
  }
  old.enableSuperuserAccess = true;
  assert.equal(assessClusterSpec('release', old).ok, false);
});

test('release requires the selected 100-connection baseline', () => {
  const spec = expectedClusterSpec('release');
  assert.equal(spec.postgresql.parameters.max_connections, '100');
  assert.equal(assessClusterSpec('release', spec).ok, true);

  spec.postgresql.parameters.max_connections = '20';
  assert.deepEqual(assessClusterSpec('release', spec), {
    ok: false,
    path: '/spec/postgresql/parameters/max_connections',
  });
});
