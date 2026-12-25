import { acceptDelta, deltaAllowed } from '../encoding/chain-policy.rules.js';
import type { ChainRow, PreparedText, StoredBase } from './store.types.js';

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

/** What the rows of an id say before any decoding: its state, or the chain to decode, root first. */
export function decideChain(
  id: string,
  chain: readonly ChainRow[] | undefined,
): 'missing' | 'erased' | 'corrupt' | readonly ChainRow[] {
  const target = chain?.at(-1);
  if (chain === undefined || target?.id !== id) {
    return 'missing';
  }
  if (target.erased_at !== null) {
    return 'erased';
  }
  // The walk stops at 33 rows, so a longer chain ends in a row that still names a base.
  return chain[0]?.base_id === null ? chain : 'corrupt';
}
