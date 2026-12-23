import type {
  storytellerProfile,
  storytellerProfileReceipt,
  storytellerProfileRevision,
} from '../db/tables/index.js';

export type ProfileRoot = typeof storytellerProfile.$inferSelect;
export type RevisionRow = typeof storytellerProfileRevision.$inferSelect;
export type ReceiptRow = typeof storytellerProfileReceipt.$inferSelect;

export interface ReceiptKey {
  actorId: string;
  /** Locked scope of a mutation of an existing profile; null for create and clone. */
  profileId: string | null;
  action: string;
  requestKey: string;
}

/** Business outcomes are values; only unexpected failures throw. */
export type Refusal =
  | { status: 'not-available' }
  | { status: 'operation-conflict' }
  | { status: 'stale-revision'; headRevisionId: string }
  | { status: 'last-owner' }
  | { status: 'unknown-skill' }
  /** Two selected skill versions share one skill name; the set cannot mount. */
  | { status: 'ambiguous-skill' }
  | { status: 'revision-not-found' };

interface Applied {
  status: 'applied';
  profileId: string;
  /** The revision the operation produced or returned; null for member and archive operations. */
  revisionId: string | null;
  /** True when the stored receipt result was returned and nothing was written. */
  replayed: boolean;
}

export type MutationResult = Applied | Refusal;
