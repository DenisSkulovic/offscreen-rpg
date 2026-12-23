/** How many items of each kind one sweep takes (BIL-35). */
export function readSweepLimit(limit: number): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > 500) {
    throw new RangeError('limit must be a whole number from 1 to 500');
  }
  return limit;
}
