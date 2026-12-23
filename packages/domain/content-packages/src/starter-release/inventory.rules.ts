import { inventoryIdentity } from './inventory-identity.rules.js';
import type {
  StarterReleaseInventory,
  StarterReleaseKind,
} from './inventory.schema.js';
import { StarterReleaseError } from './starter-release.errors.js';
import type { StarterPin } from './starter-release.types.js';

/**
 * Requires the current item to have an inventory entry with the same
 * (kind, key, version) and digest, and returns whether it is listed.
 */
export function requireInventoryEntry(
  inventory: StarterReleaseInventory,
  kind: StarterReleaseKind,
  item: StarterPin,
): boolean {
  const identity = inventoryIdentity(kind, item);
  const entry = inventory.entries.find(
    (candidate) => inventoryIdentity(candidate.kind, candidate) === identity,
  );
  if (!entry) {
    throw new StarterReleaseError(
      'release-unrecorded',
      `${identity} has no inventory entry`,
    );
  }
  if (entry.digest !== item.digest) {
    throw new StarterReleaseError(
      'release-mismatch',
      `${identity} computed ${item.digest} but the inventory declares ${entry.digest}`,
    );
  }
  return entry.listed;
}

/**
 * Requires every listed entry to be an item that was read and matched its
 * entry. Delisted entries may have no files.
 */
export function requireListedItems(
  inventory: StarterReleaseInventory,
  matched: ReadonlySet<string>,
): void {
  for (const entry of inventory.entries) {
    const identity = inventoryIdentity(entry.kind, entry);
    if (entry.listed && !matched.has(identity)) {
      throw new StarterReleaseError(
        'release-incomplete',
        `${identity} is listed but no such item is in the release`,
      );
    }
  }
}

/**
 * The read templates the inventory lists. Every one must be recorded with its digest, and
 * every listed entry must be one of them.
 */
export function selectListed<T extends StarterPin>(
  inventory: StarterReleaseInventory,
  templates: readonly T[],
): T[] {
  const matched = new Set<string>();
  const listed = templates.filter((template) => {
    matched.add(inventoryIdentity('template', template));
    return requireInventoryEntry(inventory, 'template', template);
  });
  requireListedItems(inventory, matched);
  return listed;
}
