import type { Tx } from '@offscreen/db';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type { ProfileTransactionService } from '../profiles/profile-transaction.service.js';
import type {
  MutationResult,
  ProfileRoot,
  Refusal,
} from '../profiles/profile.types.js';
import type { ReceiptRepository } from '../profiles/receipt.repository.js';
import { Rollback } from '../profiles/rollback.errors.js';
import { accessOf, type ProfileAccess } from '../profiles/sharing.rules.js';
import { decideReplay } from './mutation.rules.js';

export interface ProfileMutation {
  actorId: string;
  profileId: string;
  action: string;
  requestKey: string;
  digest: string;
  allow: (access: ProfileAccess) => boolean;
}

/** The operation's own check and writes, under the root lock. */
export type ApplyMutation = (
  tx: Tx,
  root: ProfileRoot,
) => Promise<{ status: 'ok'; revisionId: string | null } | Refusal>;

/**
 * The shared shape of every mutation of an existing profile, in this order:
 * root lock, current authority, receipt, the operation, its receipt.
 */
export class ProfileMutationService {
  constructor(
    private readonly transactions: ProfileTransactionService,
    private readonly profiles: Pick<ProfileRepository, 'lock' | 'findRole'>,
    private readonly receipts: ReceiptRepository,
  ) {}

  async mutate(
    mutation: ProfileMutation,
    apply: ApplyMutation,
  ): Promise<MutationResult> {
    return this.transactions.commit(async (tx): Promise<MutationResult> => {
      const root = await this.lockAuthorized(tx, mutation);
      if (!root) {
        return { status: 'not-available' };
      }
      // A lost acknowledgement retried by a still-authorized caller succeeds.
      const receipt = await this.receipts.find(tx, this.toReceiptKey(mutation));
      if (receipt) {
        return decideReplay(receipt, mutation.digest);
      }
      const outcome = await apply(tx, root);
      if (outcome.status !== 'ok') {
        return outcome;
      }
      return this.recordReceipt(tx, mutation, outcome.revisionId);
    });
  }

  /**
   * Serializes on the root FOR UPDATE, then authorizes the actor's current role,
   * so no receipt content is disclosed to a caller who lost access.
   */
  private async lockAuthorized(tx: Tx, mutation: ProfileMutation) {
    const root = await this.profiles.lock(tx, mutation.profileId, 'update');
    if (!root) {
      return undefined;
    }
    const role = await this.profiles.findRole(
      tx,
      mutation.profileId,
      mutation.actorId,
    );
    return mutation.allow(accessOf(root, role)) ? root : undefined;
  }

  private toReceiptKey({
    actorId,
    profileId,
    action,
    requestKey,
  }: ProfileMutation) {
    return { actorId, profileId, action, requestKey };
  }

  /** The receipt commits with the writes; the root lock makes a loser impossible. */
  private async recordReceipt(
    tx: Tx,
    mutation: ProfileMutation,
    revisionId: string | null,
  ): Promise<MutationResult> {
    const { profileId, digest } = mutation;
    const stored = await this.receipts.insert(
      tx,
      this.toReceiptKey(mutation),
      digest,
      { profileId, revisionId },
    );
    if (!stored) {
      throw new Rollback({ status: 'operation-conflict' });
    }
    return { status: 'applied', profileId, revisionId, replayed: false };
  }
}
