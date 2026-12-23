import { AuthorityDenied } from './participant.errors.js';

export interface CurrentParticipant {
  readonly memberId: string;
  readonly canAdmin: boolean;
  readonly canRead: boolean;
  readonly canPlay: boolean;
}

/** An absent member and a missing capability are indistinguishable: both throw `AuthorityDenied`. */
export function requireCapability(
  member:
    | {
        id: string;
        canAdmin: boolean;
        canRead: boolean;
        canPlay: boolean;
      }
    | undefined,
  capability: 'read' | 'play',
): CurrentParticipant {
  if (!member || !(capability === 'read' ? member.canRead : member.canPlay)) {
    throw new AuthorityDenied();
  }
  return {
    memberId: member.id,
    canAdmin: member.canAdmin,
    canRead: member.canRead,
    canPlay: member.canPlay,
  };
}
