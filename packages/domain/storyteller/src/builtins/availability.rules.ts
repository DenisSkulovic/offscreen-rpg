import type { ProfileRoot } from '../profiles/profile.types.js';

/** What archiving or restoring a built-in does to the root found under its id. */
export function decideAvailabilityChange(
  root: ProfileRoot | undefined,
  expected: { profileId: string; key: string; archived: boolean },
): 'not-found' | 'integrity' | 'unchanged' | 'change' {
  if (!root) {
    return 'not-found';
  }
  if (
    root.kind !== 'builtin' ||
    root.builtinKey !== expected.key ||
    root.id !== expected.profileId
  ) {
    return 'integrity';
  }
  return root.isArchived === expected.archived ? 'unchanged' : 'change';
}
