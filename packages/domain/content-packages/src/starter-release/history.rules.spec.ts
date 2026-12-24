import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  inventoryEntry,
  inventoryOf,
} from '../../test/fixtures/starter-documents.js';
import { inventoryHistoryProblems } from './history.rules.js';

const entry = (fields: object = {}) =>
  inventoryEntry({ kind: 'experience', key: 'bell', ...fields });
const earlier = inventoryOf(
  entry(),
  inventoryEntry({ kind: 'template', key: 'tide' }),
);

test('CPK-10 CPK-11 delisting and appending a new version keep the history', () => {
  assert.deepEqual(
    inventoryHistoryProblems(
      earlier,
      inventoryOf(
        entry({ listed: false }),
        entry({ version: 2, digest: 'b'.repeat(64) }),
        inventoryEntry(),
      ),
    ),
    [],
  );
});

test('CPK-10 CPK-11 a changed recorded digest or a removed identity breaks the history', () => {
  assert.deepEqual(
    inventoryHistoryProblems(
      earlier,
      inventoryOf(entry({ digest: 'b'.repeat(64) })),
    ),
    [
      `experience bell@1 changed digest from ${'a'.repeat(64)} to ${'b'.repeat(64)}`,
      'template tide@1 was removed',
    ],
  );
});

test('CPK-11 an invalid inventory on either side is refused', () => {
  assert.throws(() => inventoryHistoryProblems({}, earlier));
  assert.throws(() =>
    inventoryHistoryProblems(earlier, inventoryOf(entry({ version: 0 }))),
  );
});
