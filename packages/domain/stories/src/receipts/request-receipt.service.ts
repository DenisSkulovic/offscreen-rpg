import type { Actor } from '@offscreen/document-collections';
import type { Tx } from '@offscreen/db';
import type { MemberRepository } from '../members/member.repository.js';
import type { ReceiptRepository } from '../receipts/receipt.repository.js';
import { actorSchema, keySchema } from '../story/operation.schema.js';
import type { StoryRepository } from '../story/story.repository.js';
import {
  NOT_AVAILABLE,
  OPERATION_CONFLICT,
  type CreateStoryResult,
} from '../story/story.types.js';
import { agrees, type CreationRequest } from './creation.rules.js';

export type CreationRead =
  | { readonly kind: 'replayed'; readonly storyId: string }
  | { readonly kind: 'conflict' }
  | { readonly kind: 'none' };

const NONE: CreationRead = { kind: 'none' };

/** Answers for a creation that was already made under the actor's client key. It writes nothing. */
export class CreationReplayService {
  constructor(
    private readonly receipts: Pick<ReceiptRepository, 'find'>,
    private readonly stories: Pick<StoryRepository, 'lock'>,
    private readonly members: Pick<MemberRepository, 'lock' | 'findId'>,
  ) {}

  /**
   * STY-4: whether the actor's creation under `key` exists and agrees with `request`. It
   * resolves nothing. A removed member, an invalid key and an unused key are `none`.
   */
  async read(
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
  async replay(
    tx: Tx,
    actor: Actor,
    key: string,
    request: CreationRequest,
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
    if (!agrees(request, receipt.intent)) {
      return OPERATION_CONFLICT;
    }
    return {
      kind: 'created',
      storyId: receipt.storyId,
      configurationRevision: receipt.resultConfigurationRevision,
      replayed: true,
    };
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
}
