import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assessStackHealth, EXPECTED_IMPORT_ROOTS } from './stack-health.mjs';
import { CONTEXT_NAME } from './stack-pins.mjs';

const NAMES = [
  ['lab-edge', 'game-web'],
  ['lab-edge', 'game-api'],
  ['lab-authority', 'game-authority'],
  ['lab-workers', 'game-control'],
  ['lab-workers', 'game-executor'],
  ['lab-workers', 'game-relay'],
];
const observation = (overrides = {}) => ({
  context: CONTEXT_NAME,
  apiServerAddress: '127.0.0.1',
  nodesReady: true,
  memAvailableKib: 100,
  migration: 'complete',
  deployments: NAMES.map(([namespace, name]) => ({
    namespace,
    name,
    ready: true,
  })),
  pinnedObjectPresent: true,
  importRoots: { ...EXPECTED_IMPORT_ROOTS },
  repeatStart: false,
  ...overrides,
});

test('a healthy stack is ready at every level', () => {
  const result = assessStackHealth(observation({ durations: { coldMs: 5 } }));
  assert.equal(result.ready, true);
  assert.deepEqual(
    [result.cluster.ready, result.service.ready, result.playable.ready],
    [true, true, true],
  );
  assert.deepEqual(result.durations, { coldMs: 5, warmMs: null });
  assert.equal(result.memoryKib, 100);
  assert.deepEqual([result.dataReset, result.externalPort], [false, false]);
});

test('a non-loopback bind is refused before anything else', () => {
  const result = assessStackHealth(
    observation({ apiServerAddress: '0.0.0.0' }),
  );
  assert.equal(result.externalPort, true);
  assert.equal(result.ready, false);
  assert.match(result.cluster.diagnostics[0], /not loopback/);
});

test('cluster level: wrong context, then unready nodes', () => {
  const wrong = assessStackHealth(observation({ context: null }));
  assert.match(wrong.cluster.diagnostics[0], /must be .*got null/);
  assert.equal(wrong.service.ready, false);
  const down = assessStackHealth(observation({ nodesReady: false }));
  assert.deepEqual(down.cluster.diagnostics, ['Cluster nodes are not ready.']);
});

test('service level: migration states and unready deployments', () => {
  for (const [migration, text] of [
    ['failed', /failed/],
    ['unreadable', /unreadable/],
    ['running', /not complete \(status: running\)/],
  ]) {
    const result = assessStackHealth(observation({ migration }));
    assert.match(result.service.diagnostics[0], text);
    assert.equal(result.service.ready, false);
  }
  const result = assessStackHealth(
    observation({
      deployments: [{ namespace: 'lab-edge', name: 'game-web', ready: true }],
    }),
  );
  assert.equal(result.service.diagnostics.length, 5);
  assert.match(result.service.diagnostics[0], /game-api in namespace lab-edge/);
});

test('playable level: object and each import root', () => {
  const missing = assessStackHealth(
    observation({ pinnedObjectPresent: false }),
  );
  assert.deepEqual(missing.playable.diagnostics, [
    'Pinned fixture object is missing.',
  ]);
  const none = assessStackHealth(observation({ importRoots: null }));
  assert.deepEqual(none.playable.diagnostics, ['Import roots are missing.']);
  for (const key of ['world', 'rule', 'start']) {
    const result = assessStackHealth(
      observation({ importRoots: { ...EXPECTED_IMPORT_ROOTS, [key]: 'x' } }),
    );
    assert.deepEqual(result.playable.diagnostics, [
      `Import root ${key} does not match pinned fixture.`,
    ]);
    assert.equal(result.ready, false);
  }
});
