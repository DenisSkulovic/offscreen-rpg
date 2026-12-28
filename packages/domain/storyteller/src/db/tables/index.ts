/*
 * Storyteller persistence (six relations): profiles with immutable revisions
 * (STO E1 §3 shape, revision bodies per STO E2 §2) and the skills each revision carries.
 * There is no current-head column: the head is the highest `revision` of a
 * profile, read under the root lock. Every foreign key is RESTRICT; nothing is
 * deleted. Bounds that count UTF-16 units (name, description) are enforced
 * exactly by the writing operation; the CHECKs here are the code-point and
 * byte backstops.
 */

export {
  storytellerBuiltinRelease,
  storytellerProfile,
  storytellerProfileMember,
  storytellerProfileReceipt,
  storytellerProfileRevision,
  type MemberRole,
  type ProfileKind,
} from './profiles.table.js';
export { storytellerProfileRevisionSkill } from './storyteller-profile-revision-skill.table.js';
