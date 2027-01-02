import type { GrantRole } from '../operations/operation.types.js';
import type { GrantKind } from './collection.types.js';

export const GRANT_KINDS: readonly GrantKind[] = [
  'grant-added',
  'grant-role-changed',
  'grant-unchanged',
  'grant-revoked',
];

/** The most collections that one call takes a deleted account out of. */
export const MAX_LEFT_PER_CALL = 100;

/** The most collections of its own that one call erases for a deleted account (DC-194). */
export const MAX_ERASED_PER_CALL = 100;

/**
 * How many one call may erase: as many as the consumer names, that many when it names none.
 * A number below one, or none at all such as NaN, erases nothing: an erasure cannot be undone.
 */
export function decideEraseCount(named = MAX_ERASED_PER_CALL): number {
  const whole = Math.floor(named);
  return whole >= 1 ? Math.min(whole, MAX_ERASED_PER_CALL) : 0;
}

/** What giving `role` to a member holding `current` does. */
export function decideRoleChange(
  current: GrantRole | undefined,
  role: GrantRole,
): 'grant-unchanged' | 'grant-added' | 'grant-role-changed' {
  if (current === role) {
    return 'grant-unchanged';
  }
  return current === undefined ? 'grant-added' : 'grant-role-changed';
}

/** A collection always keeps an owner. */
export function isLastOwner(owners: number): boolean {
  return owners < 2;
}
