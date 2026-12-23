import type { Actor } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type { MemberRepository } from '../members/member.repository.js';
import { sameIntent, type ReceiptIntent } from '../receipts/identity.rules.js';
import type { ReceiptRepository } from '../receipts/receipt.repository.js';
import type { SaveConfigurationInput } from '../story/operation.schema.js';
import type { StoryRepository } from '../story/story.repository.js';
import {
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
  type SaveConfigurationResult,
} from '../story/story.types.js';

/** The save may append after `currentRevision`. */
export interface AdmittedSave {
  readonly kind: 'admitted';
  readonly currentRevision: number;
}

/** Decides whether a save may write: authority, replay, then the compare-and-set. */
export class SaveAdmissionService {
  constructor(
    private readonly stories: Pick<StoryRepository, 'lock'>,
    private readonly members: Pick<MemberRepository, 'lock'>,
    private readonly receipts: Pick<ReceiptRepository, 'find'>,
  ) {}

  /**
   * In order: story root FOR NO KEY UPDATE; current authority (member row, `can_admin`);
   * receipt lookup (an equal intent replays the stored result, a different one conflicts);
   * compare-and-set on the current revision. A missing story, a non-member and a non-admin
   * are all `not-available`. Nothing is written.
   */
  async admit(
    tx: Tx,
    actor: Actor,
    save: SaveConfigurationInput,
    request: ReceiptIntent,
  ): Promise<AdmittedSave | SaveConfigurationResult> {
    const { storyId, expectedRevision } = save;
    const root = await this.stories.lock(tx, storyId, 'no key update');
    if (!root) {
      return NOT_AVAILABLE;
    }
    const member = await this.members.lock(tx, storyId, actor.userId, 'share');
    if (!member?.canAdmin) {
      return NOT_AVAILABLE;
    }
    const earlier = await this.replayEarlier(tx, actor, save, request);
    if (earlier !== undefined) {
      return earlier;
    }
    const current = root.currentConfigurationRevision;
    return current === expectedRevision
      ? { kind: 'admitted', currentRevision: current }
      : { kind: 'stale-revision', currentRevision: current };
  }

  private async replayEarlier(
    tx: Tx,
    actor: Actor,
    { storyId, key }: SaveConfigurationInput,
    request: ReceiptIntent,
  ): Promise<SaveConfigurationResult | undefined> {
    const receipt = await this.receipts.find(
      tx,
      actor,
      'save-configuration',
      key,
    );
    if (!receipt) {
      return undefined;
    }
    if (
      !sameIntent(receipt, request) ||
      receipt.storyId !== storyId ||
      receipt.resultConfigurationRevision === null
    ) {
      return OPERATION_CONFLICT;
    }
    return {
      kind: 'saved',
      storyId,
      configurationRevision: receipt.resultConfigurationRevision,
      replayed: true,
    };
  }
}
