import type { Tx } from '@offscreen/db';
import { decideReplay } from '../changing-a-profile/mutation.rules.js';
import type { ProfileRepository } from '../profiles/profile.repository.js';
import type { MutationResult, ReceiptKey } from '../profiles/profile.types.js';
import type { ReceiptRepository } from '../profiles/receipt.repository.js';
import { accessOf, canReadHistory } from '../profiles/sharing.rules.js';

/** Answers a create or copy that already committed under the same key. */
export class CreationReplayService {
  constructor(
    private readonly receipts: Pick<ReceiptRepository, 'find'>,
    private readonly profiles: Pick<ProfileRepository, 'lock' | 'findRole'>,
  ) {}

  /**
   * The receipt is not a continuing grant: the caller must still be a named
   * member entitled to the result's history before learning anything from it.
   */
  async findReplay(
    tx: Tx,
    key: ReceiptKey,
    digest: string,
  ): Promise<MutationResult | undefined> {
    const receipt = await this.receipts.find(tx, key);
    if (!receipt) {
      return undefined;
    }
    const root = await this.profiles.lock(tx, receipt.resultProfileId, 'share');
    const role = root
      ? await this.profiles.findRole(tx, root.id, key.actorId)
      : null;
    if (!root || !canReadHistory(accessOf(root, role))) {
      return { status: 'not-available' };
    }
    return decideReplay(receipt, digest);
  }
}
