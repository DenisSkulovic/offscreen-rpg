import type {
  GrantRole,
  LockedRoot,
} from '../../operations/operation.types.js';

/** Ordinary, active root: the same shape `lockRoot` supplies before grant and edition checks. */
export function isAdoptableRoot(
  root: LockedRoot | undefined,
): root is LockedRoot {
  return root?.mode === 'ordinary' && root.retiredAt === null;
}

/** A current named grant, any role; matches adoption admission before edition verification. */
export function hasCurrentGrant(
  role: GrantRole | undefined,
): role is GrantRole {
  return role !== undefined;
}
