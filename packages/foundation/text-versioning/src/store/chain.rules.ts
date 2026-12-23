import { acceptDelta, deltaAllowed } from '../index.js';
import type { ChainRow, PreparedText, StoredBase } from './store.types.js';

/** A target plus up to 32 bases, the deepest chain the policy has ever allowed. */
export const MAX_CHAIN_ROWS = 33;

/** Whether the prepared delta is kept: its base is live, matches and the policy accepts it. */
export function keepsDelta(
  item: PreparedText,
  base: StoredBase | undefined,
): base is StoredBase {
  const delta = item.base;
  return (
    delta !== undefined &&
    base?.digest === delta.digest &&
    deltaAllowed(base, item.byteLength) &&
    acceptDelta(base, {
      textBytes: item.byteLength,
      deltaBytes: delta.delta.payload.length,
      fullBytes: item.full?.payload.length,
    })
  );
}

/** What the rows of an id say before any decoding; `chain` is root first. */
export function decideChainState(
  id: string,
  chain: readonly ChainRow[] | undefined,
): 'missing' | 'erased' | 'corrupt' | 'readable' {
  const target = chain?.at(-1);
  if (chain === undefined || target?.id !== id) {
    return 'missing';
  }
  if (target.erased_at !== null) {
    return 'erased';
  }
  // The walk stops at 33 rows, so a longer chain ends in a row that still names a base.
  return chain[0]?.base_id === null ? 'readable' : 'corrupt';
}
