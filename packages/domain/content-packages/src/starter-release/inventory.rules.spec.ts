import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  inventoryEntry,
  inventoryOf,
} from '../../test/fixtures/starter-documents.js';
import {
  requireInventoryEntry,
  requireListedItems,
  selectListed,
} from './inventory.rules.js';

const item = { key: 'tide', version: 1, digest: 'a'.repeat(64) };

test('CPK-3 CPK-5 a recorded item with its digest answers whether it is listed', () => {
  for (const listed of [true, false]) {
    assert.equal(
      requireInventoryEntry(
        inventoryOf(inventoryEntry({ listed })),
        'template',
        item,
      ),
      listed,
    );
  }
});

test('CPK-20 an item with no entry of its kind, key and version is unrecorded', () => {
  for (const fields of [{ kind: 'experience' }, { key: 'b' }, { version: 2 }]) {
    assert.throws(
      () =>
        requireInventoryEntry(
          inventoryOf(inventoryEntry(fields)),
          'template',
          item,
        ),
      {
        code: 'release-unrecorded',
        message: 'release-unrecorded: template tide@1 has no inventory entry',
      },
    );
  }
});

test('CPK-21 an item whose digest differs from its entry is a mismatch', () => {
  assert.throws(
    () =>
      requireInventoryEntry(inventoryOf(inventoryEntry()), 'template', {
        ...item,
        digest: 'b'.repeat(64),
      }),
    {
      code: 'release-mismatch',
      message: `release-mismatch: template tide@1 computed ${'b'.repeat(64)} but the inventory declares ${'a'.repeat(64)}`,
    },
  );
});

test('CPK-5 CPK-22 a listed entry with no matched item is incomplete; a delisted one needs none', () => {
  assert.throws(
    () => {
      requireListedItems(inventoryOf(inventoryEntry()), new Set());
    },
    {
      code: 'release-incomplete',
      message:
        'release-incomplete: template tide@1 is listed but no such item is in the release',
    },
  );
  assert.doesNotThrow(() => {
    requireListedItems(
      inventoryOf(
        inventoryEntry({ listed: false }),
        inventoryEntry({ kind: 'experience', listed: false }),
      ),
      new Set(),
    );
  });
});

test('CPK-3 CPK-5 only the listed items are selected, in the order they were read', () => {
  const read = ['c', 'a', 'b'].map((key) => ({ ...item, key }));
  const inventory = inventoryOf(
    inventoryEntry({ key: 'a' }),
    inventoryEntry({ key: 'b', listed: false }),
    inventoryEntry({ key: 'c' }),
  );
  assert.deepEqual(
    selectListed(inventory, read).map((each) => each.key),
    ['c', 'a'],
  );
});

test('CPK-2 CPK-20 CPK-21 one unrecorded or unmatched item refuses the whole selection', () => {
  const inventory = inventoryOf(inventoryEntry());
  assert.throws(
    () => selectListed(inventory, [item, { ...item, key: 'new' }]),
    { code: 'release-unrecorded' },
  );
  assert.throws(() => selectListed(inventory, []), {
    code: 'release-incomplete',
  });
});
