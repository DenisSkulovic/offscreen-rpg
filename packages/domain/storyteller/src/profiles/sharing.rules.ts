import type { ProfileRoot } from './profile.types.js';
import type { MemberRole, ProfileKind } from '../db/tables/index.js';

/** What the verified actor currently holds on one locked profile root (STO E1 §4). */
export interface ProfileAccess {
  readonly kind: ProfileKind;
  readonly isPublic: boolean;
  readonly isArchived: boolean;
  /** Current named membership of the actor; null when none. */
  readonly role: MemberRole | null;
}

/** The actor's access to a locked root, from the root row and the actor's role. */
export const accessOf = (
  root: ProfileRoot,
  role: MemberRole | null,
): ProfileAccess => ({
  kind: root.kind,
  isPublic: root.isPublic,
  isArchived: root.isArchived,
  role,
});

/** Platform built-ins are readable and selectable by everyone. */
const isOpenToAll = (a: ProfileAccess): boolean =>
  a.kind === 'builtin' || a.isPublic;

/** Read the current head. An archived root is visible only to its owners. */
export const canReadCurrent = (a: ProfileAccess): boolean =>
  a.isArchived ? a.role === 'OWNER' : a.role !== null || isOpenToAll(a);

/** Full history is named collaborators only; public readers see the head. */
export const canReadHistory = (a: ProfileAccess): boolean =>
  a.role !== null && canReadCurrent(a);

/** Edit and restore: owner or editor of an active custom profile. Built-ins never. */
export const canEdit = (a: ProfileAccess): boolean =>
  a.kind === 'custom' &&
  !a.isArchived &&
  (a.role === 'OWNER' || a.role === 'EDITOR');

/** Roles, members and archive: owners of a custom profile (archived included, to restore). */
export const canManage = (a: ProfileAccess): boolean =>
  a.kind === 'custom' && a.role === 'OWNER';

/** Public visibility: owners of an active custom profile. Built-ins never. */
export const canChangeVisibility = (a: ProfileAccess): boolean =>
  a.kind === 'custom' && !a.isArchived && a.role === 'OWNER';

/** Copy an exact authorized revision: any reader of an active root. */
export const canCopy = (a: ProfileAccess): boolean =>
  !a.isArchived && (a.role !== null || isOpenToAll(a));

export type SelectionDecision = 'selectable' | 'copy-first' | 'not-available';

/**
 * New selection into a story: an OWNER of an active custom profile, or an active
 * built-in. An editor, reader or public reader copies first. Anything the actor
 * cannot read at all is indistinguishable from a missing profile.
 */
export function decideSelection(a: ProfileAccess): SelectionDecision {
  if (a.isArchived) {
    return 'not-available';
  }
  if (a.kind === 'builtin') {
    return 'selectable';
  }
  if (a.role === 'OWNER') {
    return 'selectable';
  }
  return canCopy(a) ? 'copy-first' : 'not-available';
}
