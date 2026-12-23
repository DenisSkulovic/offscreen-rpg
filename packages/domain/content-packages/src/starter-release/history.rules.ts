import { inventoryIdentity } from './inventory-identity.rules.js';
import { starterReleaseInventorySchema } from './inventory.schema.js';

/**
 * Compares a release inventory with an earlier reviewed one. Every earlier
 * (kind, key, version) must still be recorded with the same digest; `listed`
 * may change and new entries may be added. Returns the problems found.
 * Either inventory failing validation throws.
 */
export function inventoryHistoryProblems(
  earlierInput: unknown,
  currentInput: unknown,
): string[] {
  const earlier = starterReleaseInventorySchema.parse(earlierInput);
  const current = new Map(
    starterReleaseInventorySchema
      .parse(currentInput)
      .entries.map((entry) => [inventoryIdentity(entry.kind, entry), entry]),
  );
  const problems: string[] = [];
  for (const entry of earlier.entries) {
    const identity = inventoryIdentity(entry.kind, entry);
    const now = current.get(identity);
    if (!now) {
      problems.push(`${identity} was removed`);
    } else if (now.digest !== entry.digest) {
      problems.push(
        `${identity} changed digest from ${entry.digest} to ${now.digest}`,
      );
    }
  }
  return problems;
}
