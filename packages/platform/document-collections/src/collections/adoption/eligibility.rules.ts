import type { LockedRoot } from '../../operations/operation.types.js';

/** Ordinary, active root: the same shape `lockRoot` supplies before grant and edition checks. */
export function isAdoptableRoot(
  root: LockedRoot | undefined,
): root is LockedRoot {
  return root?.mode === 'ordinary' && root.retiredAt === null;
}
