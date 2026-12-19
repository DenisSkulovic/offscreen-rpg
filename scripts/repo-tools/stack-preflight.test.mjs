import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CONTEXT_NAME,
  MIN_MEM_AVAILABLE_KIB,
  readInfraPinFiles,
} from './stack-pins.mjs';
import {
  runStackPreflight,
  verifyInfraPins,
  withStackPreflightGuard,
} from './stack-preflight.mjs';

const pins = readInfraPinFiles();
const healthy = () => ({
  commandsPresent: { docker: true, kind: true, kubectl: true },
  dockerDaemonOk: true,
  currentContext: CONTEXT_NAME,
  ownedClusterExists: true,
  memAvailableKib: MIN_MEM_AVAILABLE_KIB,
  apiPort: { occupied: true, ownedByCluster: true },
  ...pins,
});
const ids = (result) => result.refusals.map((r) => r.id);

test('repository pins and a healthy host pass preflight', () => {
  assert.deepEqual(verifyInfraPins(pins.kindYamlText, pins.libShText), []);
  assert.equal(runStackPreflight(healthy()).ok, true);
});

test('drifted pins are named', () => {
  const lib = verifyInfraPins(pins.kindYamlText, '');
  assert.deepEqual(
    lib.map((r) => r.id),
    ['pin-drift-lib-cluster', 'pin-drift-lib-context'],
  );
  const broken = verifyInfraPins('not: [valid', pins.libShText);
  assert.deepEqual(
    broken.map((r) => r.id),
    ['pin-drift-kind-topology'],
  );
  const nodes = pins.kindYamlText.replace(/- role: worker\n?/g, '');
  const drift = verifyInfraPins(nodes, pins.libShText).map((r) => r.id);
  assert.ok(drift.length > 0);
});

test('each missing prerequisite is refused', () => {
  const result = runStackPreflight({
    ...healthy(),
    commandsPresent: { docker: true },
    dockerDaemonOk: false,
    memAvailableKib: 1,
    apiPort: { occupied: true, ownedByCluster: false },
  });
  assert.deepEqual(ids(result), [
    'missing-kind',
    'missing-kubectl',
    'docker-daemon',
    'memory-low',
    'api-port-conflict',
  ]);
});

test('unknown memory and absent pin files are refused', () => {
  const result = runStackPreflight({
    commandsPresent: { docker: true, kind: true, kubectl: true },
    currentContext: CONTEXT_NAME,
    ownedClusterExists: true,
  });
  assert.deepEqual(ids(result), ['memory-unknown', 'pin-files-missing']);
});

test('context rules: foreign refused, required when cluster exists, creation exempt', () => {
  const foreign = runStackPreflight({ ...healthy(), currentContext: 'other' });
  assert.deepEqual(ids(foreign), ['foreign-context']);
  const required = runStackPreflight({ ...healthy(), currentContext: null });
  assert.deepEqual(ids(required), ['context-required']);
  const creating = runStackPreflight(
    { ...healthy(), currentContext: 'other', ownedClusterExists: false },
    { createAbsentRelease: true },
  );
  assert.equal(creating.ok, true);
});

test('the mutation guard runs only after a passing preflight', () => {
  let calls = 0;
  const refused = withStackPreflightGuard(() => calls++, {});
  assert.deepEqual([refused.ok, refused.mutated, calls], [false, false, 0]);
  const allowed = withStackPreflightGuard(() => calls++, healthy());
  assert.deepEqual([allowed.ok, allowed.mutated, calls], [true, true, 1]);
});
