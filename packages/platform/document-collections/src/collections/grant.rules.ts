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
