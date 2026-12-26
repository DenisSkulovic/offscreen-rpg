import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  inventoryEntry,
  inventoryOf,
} from '../../test/fixtures/starter-documents.js';
import { starterReleaseInventorySchema } from './inventory.schema.js';

const accepts = (value: unknown) =>
  starterReleaseInventorySchema.safeParse(value).success;

test('CPK-10 an inventory records templates and the retired experience kind, listed or not', () => {
  assert.equal(
    accepts(
      inventoryOf(
        inventoryEntry(),
        inventoryEntry({ kind: 'experience', listed: false }),
        inventoryEntry({ version: 2 }),
      ),
    ),
    true,
  );
  assert.equal(accepts(inventoryOf()), true);
});

test('CPK-24 a repeated (kind, key, version) is refused', () => {
  assert.throws(
    () =>
      starterReleaseInventorySchema.parse(
        inventoryOf(
          inventoryEntry(),
          inventoryEntry({ digest: 'b'.repeat(64), listed: false }),
        ),
      ),
    /once in the inventory/,
  );
});

test('CPK-23 CPK-27 another format, kind or field and a bad identity are refused', () => {
  assert.equal(
    accepts({ ...inventoryOf(), format: 'offscreen.starter-releases.v2' }),
    false,
  );
  assert.equal(accepts({ ...inventoryOf(), extra: 1 }), false);
  for (const fields of [
    { kind: 'world' },
    { key: 'Tide' },
    { version: 0 },
    { digest: 'a'.repeat(63) },
    { listed: 'yes' },
    { listed: undefined },
    { extra: 1 },
  ]) {
    assert.equal(
      accepts(inventoryOf(inventoryEntry(fields))),
      false,
      JSON.stringify(fields),
    );
  }
});
