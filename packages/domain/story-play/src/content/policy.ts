import {
  CHAIN_POLICY,
  acceptDelta,
  deltaAllowed,
  type ChainPolicy,
  type DeltaBase,
} from '@offscreen/text-versioning';

/**
 * Pure decisions of the story content store (STOR-INV-1 §7.1 chain policy, class rule
 * and erasure re-encode). Every input is a stored value read under the base row lock.
 */

export type ContentClass = 'authoritative' | 'optional';

/** A base row as stored, read under its row lock. */
export interface StoredBase extends DeltaBase {
  readonly digest: string;
  /** `erased_at IS NULL`: the payload is present. */
  readonly live: boolean;
  readonly class: ContentClass;
}

/** An authoritative row may delta only on an authoritative base; an optional row on either. */
export const classRuleAllows = (
  row: ContentClass,
  base: ContentClass,
): boolean => row === 'optional' || base === 'authoritative';

/** Whether a delta against `base` is permitted before the delta is even encoded. */
export function deltaPermitted(
  base: StoredBase | undefined,
  rowClass: ContentClass,
  textBytes: number,
  policy: ChainPolicy = CHAIN_POLICY,
): base is StoredBase {
  return (
    base !== undefined &&
    base.live &&
    classRuleAllows(rowClass, base.class) &&
    deltaAllowed(base, textBytes, policy)
  );
}

/** Whether an encoded delta is kept; otherwise the writer inserts the full frame. */
export const deltaKept = (
  base: DeltaBase,
  textBytes: number,
  deltaBytes: number,
  fullBytes: number | undefined,
  policy: ChainPolicy = CHAIN_POLICY,
): boolean => acceptDelta(base, textBytes, deltaBytes, fullBytes, policy);

/** A delta is worth preparing a full frame for only when it is not clearly small. */
export const needsFullForComparison = (
  deltaBytes: number,
  textBytes: number,
): boolean => deltaBytes * 4 >= textBytes;

export interface ErasureDependent {
  readonly class: ContentClass;
  readonly depth: number;
  readonly chainBytes: number;
  readonly textBytes: number;
}

/**
 * Before encoding: may a dependent of the erased target be re-encoded against the
 * target's base `parent`? `parentLiveDependents` counts the parent's live dependents
 * after the erasure, including dependents already moved by this erasure.
 */
export function erasureMayReencode(
  parent: StoredBase | undefined,
  dependent: ErasureDependent,
  parentLiveDependents: number,
  policy: ChainPolicy = CHAIN_POLICY,
): parent is StoredBase {
  return (
    parent !== undefined &&
    parent.live &&
    classRuleAllows(dependent.class, parent.class) &&
    deltaPermitted(
      { ...parent, liveDependents: parentLiveDependents },
      dependent.class,
      dependent.textBytes,
      policy,
    )
  );
}

/**
 * After encoding: the re-encoded delta keeps the stored values of the dependent's own
 * descendants valid upper bounds only if its new chain bytes do not exceed the stored value.
 */
export const erasureKeepsBound = (
  parent: DeltaBase,
  deltaBytes: number,
  dependentStoredChainBytes: number,
  newDepth = parent.depth + 1,
  dependentStoredDepth = Number.POSITIVE_INFINITY,
): boolean =>
  parent.chainBytes + deltaBytes <= dependentStoredChainBytes &&
  newDepth <= dependentStoredDepth;
