import assert from 'node:assert/strict';
import test from 'node:test';
import { inventoryHistoryProblems } from '../dist/starter-release/history.rules.js';

const entry = (fields) => ({
  kind: 'experience',
  key: 'bell',
  version: 1,
  digest: 'a'.repeat(64),
  listed: true,
  ...fields,
});
const inventory = (...entries) => ({
  format: 'offscreen.starter-releases.v1',
  entries,
});
const earlier = inventory(entry({}), entry({ kind: 'template', key: 'tide' }));

test('CPK-10 CPK-11 delisting and appending a new version keep the history', () => {
  assert.deepEqual(
    inventoryHistoryProblems(
      earlier,
      inventory(
        entry({ listed: false }),
        entry({ version: 2, digest: 'b'.repeat(64) }),
        entry({ kind: 'template', key: 'tide' }),
      ),
    ),
    [],
  );
});

test('a changed recorded digest or a removed identity breaks the history', () => {
  assert.deepEqual(
    inventoryHistoryProblems(
      earlier,
      inventory(entry({ digest: 'b'.repeat(64) })),
    ),
    [
      `experience bell@1 changed digest from ${'a'.repeat(64)} to ${'b'.repeat(64)}`,
      'template tide@1 was removed',
    ],
  );
});

test('an invalid inventory on either side is refused', () => {
  assert.throws(() => inventoryHistoryProblems({}, earlier));
  assert.throws(() =>
    inventoryHistoryProblems(earlier, inventory(entry({ version: 0 }))),
  );
});
