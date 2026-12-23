export interface ChainPolicy {
  /** Longest delta chain, counted in deltas above the root frame. */
  readonly maxDepth: number;
  /** Cap on bytes held while reconstructing: (depth + 2) * text bytes. */
  readonly maxReconstructionBytes: number;
  /** Cap on the chain's delta bytes as a multiple of the text size; the root is not counted. */
  readonly maxChainFactor: number;
  /** Direct live dependents one base may carry. */
  readonly maxDependents: number;
}

export const CHAIN_POLICY: ChainPolicy = {
  maxDepth: 32,
  maxReconstructionBytes: 134_217_728,
  maxChainFactor: 2,
  maxDependents: 16,
};

export interface DeltaBase {
  readonly depth: number;
  readonly chainBytes: number;
  readonly liveDependents: number;
}

/** The sizes of an encoded delta; `fullBytes` is the full frame's size, when it was encoded. */
export interface DeltaSizes {
  readonly textBytes: number;
  readonly deltaBytes: number;
  readonly fullBytes?: number | undefined;
}

/** Whether a new row may be written as a delta against this (live) base. */
export function deltaAllowed(
  base: DeltaBase,
  textBytes: number,
  policy: ChainPolicy = CHAIN_POLICY,
): boolean {
  return (
    base.liveDependents < policy.maxDependents &&
    base.depth + 1 <= policy.maxDepth &&
    (base.depth + 2) * textBytes <= policy.maxReconstructionBytes
  );
}

/**
 * Whether an encoded delta is worth keeping. The caller encodes the full frame only when the delta
 * is not already under a quarter of the text.
 */
export function acceptDelta(
  base: DeltaBase,
  { textBytes, deltaBytes, fullBytes }: DeltaSizes,
  policy: ChainPolicy = CHAIN_POLICY,
): boolean {
  if (base.chainBytes + deltaBytes > policy.maxChainFactor * textBytes) {
    return false;
  }
  if (deltaBytes * 4 < textBytes) {
    return true;
  }
  return fullBytes !== undefined && deltaBytes < fullBytes;
}
