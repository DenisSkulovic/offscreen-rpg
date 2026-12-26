import type { Actor } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type { MemberRepository } from '../members/member.repository.js';
import { actorSchema, keySchema } from '../story/operation.schema.js';
import type { SaveConfigurationInput } from '../story/operation.schema.js';
import type { StoryRepository } from '../story/story.repository.js';
import {
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
  type CreateStoryResult,
  type SaveConfigurationResult,
} from '../story/story.types.js';
import { agrees, type CreationRequest } from './creation.rules.js';
import { sameIntent, type ReceiptIntent } from './identity.rules.js';
import type { NewReceipt, ReceiptRepository } from './receipt.repository.js';

export type CreationRead =
  | { readonly kind: 'replayed'; readonly storyId: string }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'none' };

/** The save may append after `currentRevision`. */
export interface AdmittedSave {
  readonly kind: 'admitted';
  readonly currentRevision: number;
}

const NONE: CreationRead = { kind: 'none' };

/**
 * Recognises a request already made under the actor's client key and answers with its first
 * result, after current authority; and records the receipt that makes that possible.
 */
export class RequestReceiptService {
  constructor(
    private readonly receipts: Pick<ReceiptRepository, 'find' | 'insert'>,
    private readonly stories: Pick<StoryRepository, 'lock'>,
    private readonly members: Pick<MemberRepository, 'lock' | 'findId'>,
  ) {}

  /**
   * STY-4, STY-51: whether the actor's creation under `key` exists and agrees with `request`. It
   * resolves and writes nothing. A removed member, an invalid key and an unused key are `none`.
   */
  async readCreation(
    tx: Tx,
    actor: Actor,
    key: string,
    request?: CreationRequest,
  ): Promise<CreationRead> {
    if (
      !actorSchema.safeParse(actor).success ||
      !keySchema.safeParse(key).success
    ) {
      return NONE;
    }
    const receipt = await this.receipts.find(tx, actor, 'create-story', key);
    if (!receipt?.storyId) {
      return NONE;
    }
    const member = await this.members.findId(tx, receipt.storyId, actor.userId);
    if (member === undefined) {
      return NONE;
    }
    return request === undefined || agrees(request, receipt.intent)
      ? { kind: 'replayed', storyId: receipt.storyId }
      : { kind: 'conflict' };
  }

  /** The stored result of a creation under `key`, or `undefined` when the key is unused. */
  async replayCreation(
    tx: Tx,
    actor: Actor,
    key: string,
    request: ReceiptIntent,
  ): Promise<CreateStoryResult | undefined> {
    const receipt = await this.receipts.find(tx, actor, 'create-story', key);
    if (!receipt) {
      return undefined;
    }
    if (
      receipt.storyId === null ||
      receipt.resultConfigurationRevision === null
    ) {
      throw new Error('create-story receipt without a result');
    }
    // Current authority first: a removed owner learns nothing (not even a conflict).
    if (!(await this.lockMembership(tx, receipt.storyId, actor))) {
      return NOT_AVAILABLE;
    }
    if (!sameIntent(receipt, request)) {
      return OPERATION_CONFLICT;
    }
    return {
      kind: 'created',
      storyId: receipt.storyId,
      configurationRevision: receipt.resultConfigurationRevision,
      replayed: true,
    };
  }

  /**
   * Whether a save may write. In order: story root FOR NO KEY UPDATE; current authority
   * (member row, `can_admin`); receipt lookup (an equal intent replays the stored result, a
   * different one conflicts); compare-and-set on the current revision. A missing story, a
   * non-member and a non-admin are all `not-available`. Nothing is written.
   */
  async admitSave(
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
    const earlier = await this.replaySave(tx, actor, save, request);
    if (earlier !== undefined) {
      return earlier;
    }
    const current = root.currentConfigurationRevision;
    return current === expectedRevision
      ? { kind: 'admitted', currentRevision: current }
      : { kind: 'stale-revision', currentRevision: current };
  }

  /** True when written; false when another receipt owns (actor, action, key). */
  async record(tx: Tx, actor: Actor, receipt: NewReceipt): Promise<boolean> {
    return await this.receipts.insert(tx, actor, receipt);
  }

  /** Root, then member row. */
  private async lockMembership(
    tx: Tx,
    storyId: string,
    actor: Actor,
  ): Promise<boolean> {
    const root = await this.stories.lock(tx, storyId, 'share');
    const member = root
      ? await this.members.lock(tx, storyId, actor.userId, 'share')
      : undefined;
    return member !== undefined;
  }

  private async replaySave(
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
