import type { StarterReleaseKind } from './inventory.schema.js';

/** One string per (kind, key, version): the inventory's identity of an item. */
export function inventoryIdentity(
  kind: StarterReleaseKind,
  item: { readonly key: string; readonly version: number },
): string {
  return `${kind} ${item.key}@${String(item.version)}`;
}
