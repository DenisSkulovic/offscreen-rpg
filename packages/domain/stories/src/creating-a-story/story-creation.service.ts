import type { z } from 'zod';
import type {
  Actor,
  DocumentCollectionServices,
} from '@offscreen/document-collections';
import type { Db, Tx } from '@offscreen/db';
import { UNTITLED_STORY_TITLE } from '../schemas/stories.types.js';
import type { ConfigurationService } from '../configuration/configuration.service.js';
import {
  deriveManagedCollectionOperationId,
  deriveStoryId,
  requestDigest,
} from '../receipts/identity.rules.js';
import type { RequestReceiptService } from '../receipts/request-receipt.service.js';
import { issuesOf } from '../story/invalid-input.mapper.js';
import { actorSchema, createStorySchema } from '../story/operation.schema.js';
import { promptTitle } from '../story/story-title.rules.js';
import { StoryCreationRefused } from '../story/story.errors.js';
import { toStoryScope } from '../story/story-scope.rules.js';
import type { StoryRepository } from '../story/story.repository.js';
import {
  OPERATION_CONFLICT,
  type CreateStoryResult,
  type InvalidInput,
} from '../story/story.types.js';

type ManagedCollections = DocumentCollectionServices['managed'];

type CreationInput = z.infer<typeof createStorySchema>;

/** One creation: the input, its fingerprint and the story it names. */
interface Creation {
  readonly input: CreationInput;
  readonly digest: string;
  readonly storyId: string;
}

/** Creating a story once, all or nothing, alone or inside a caller's transaction. */
export class StoryCreationService {
  constructor(
    private readonly receipts: Pick<
      RequestReceiptService,
      'replayCreation' | 'record'
    >,
    private readonly collections: Pick<ManagedCollections, 'createCollection'>,
    private readonly stories: Pick<StoryRepository, 'insert'>,
    private readonly configurations: Pick<
      ConfigurationService,
      'writeFirst' | 'changeDirection'
    >,
  ) {}

  /** Creation in its own transaction on `db`, with a thrown refusal returned as a value. */
  async create(
    db: Pick<Db, 'transaction'>,
    actor: Actor,
    input: unknown,
  ): Promise<CreateStoryResult> {
    try {
      return await db.transaction((tx) =>
        this.createInTransaction(tx, actor, input),
      );
    } catch (error) {
      if (error instanceof StoryCreationRefused) {
        return error.outcome;
      }
      throw error;
    }
  }

  /**
   * Order:
   *   1. receipt lookup by (actor, action, key): an identical request replays the stored
   *      result after a current-membership check and never re-admits sources; a different
   *      request is `operation-conflict`. Nothing is written yet;
   *   2. the managed collection, under an operation id derived from actor and key under its
   *      own label. Its creation namespace is the unique (creator, operationId) key: a concurrent
   *      identical request blocks on it until the winner commits, then replays;
   *   3. story root, owner member, then profile selection and source admission,
   *      configuration revision 1 and the receipt.
   * Contract: RETURNS only outcomes that occur before any provisional write (invalid
   * input, replay, operation-conflict, a removed member's replay) and the success result.
   * Every refusal after a provisional write THROWS `StoryCreationRefused` out of a savepoint that
   * covers steps 2-3, so a caller-owned transaction can never commit a partial collection,
   * story, member, configuration or receipt, even if the caller catches the error.
   */
  async createInTransaction(
    tx: Tx,
    actor: Actor,
    input: unknown,
  ): Promise<CreateStoryResult> {
    const creation = this.readRequest(actor, input);
    if ('kind' in creation) {
      return creation;
    }
    const replay = await this.replayEarlier(tx, actor, creation);
    if (replay) {
      return replay;
    }
    // A native savepoint: a refusal after a provisional write rolls back to it, so even a
    // caller that catches the thrown error cannot commit a partial Story.
    return tx.transaction((savepoint) =>
      this.writeStory(savepoint, actor, creation),
    );
  }

  private readRequest(actor: Actor, input: unknown): Creation | InvalidInput {
    const trusted = actorSchema.safeParse(actor);
    const parsed = createStorySchema.safeParse(input);
    if (!trusted.success) {
      return { kind: 'invalid-input', issues: issuesOf(trusted.error) };
    }
    if (!parsed.success) {
      return { kind: 'invalid-input', issues: issuesOf(parsed.error) };
    }
    const { operationId, profile, direction, references } = parsed.data;
    const digest = requestDigest('create-story', actor, {
      // Not a field of the request: every record holds this title, so it stays (STY-53).
      title: UNTITLED_STORY_TITLE,
      profile,
      direction,
      references,
      // Absent stays absent, so a request without one has the fingerprint it had before the field.
      storytellerPrompt: parsed.data.storytellerPrompt,
      starter: parsed.data.starter,
    });
    return {
      input: parsed.data,
      digest,
      storyId: deriveStoryId(actor, operationId),
    };
  }

  private replayEarlier(tx: Tx, actor: Actor, { input, digest }: Creation) {
    return this.receipts.replayCreation(tx, actor, input.operationId, digest);
  }

  private async writeStory(
    tx: Tx,
    actor: Actor,
    creation: Creation,
  ): Promise<CreateStoryResult> {
    const { input, digest, storyId } = creation;
    const managed = await this.createLibrary(tx, actor, creation);
    // Both outcomes below precede this function's first write.
    if (managed.kind === 'operation_conflict') {
      return OPERATION_CONFLICT;
    }
    if (managed.kind === 'invalid_input') {
      throw new Error(
        `managed collection input refused: ${managed.issues.join('; ')}`,
      );
    }
    if (managed.replayed) {
      return await this.adoptWinner(tx, actor, creation);
    }

    await this.writeOwnedStory(tx, actor, creation, managed.collectionId);
    await this.changeFromPrepared(tx, creation);
    const recorded = await this.receipts.record(tx, actor, {
      key: input.operationId,
      action: 'create-story',
      digest,
      storyId,
      configurationRevision: 1,
    });
    if (!recorded) {
      throw new StoryCreationRefused(OPERATION_CONFLICT);
    }
    return {
      kind: 'created',
      storyId,
      configurationRevision: 1,
      replayed: false,
    };
  }

  /** Lock order: story, member, profile roots, collection roots. */
  private async writeOwnedStory(
    tx: Tx,
    actor: Actor,
    { input, storyId }: Creation,
    libraryId: string,
  ): Promise<void> {
    await this.stories.insert(
      tx,
      {
        id: storyId,
        title: promptTitle(input.preparedDirection ?? input.direction),
        libraryId,
      },
      actor.userId,
    );
    await this.configurations.writeFirst(tx, actor, {
      storyId,
      profile: input.profile,
      references: input.references,
      direction: input.preparedDirection ?? input.direction,
      storytellerPrompt: input.storytellerPrompt ?? null,
    });
  }

  /** STY-81: the request's own words become revision 2 where they differ from the prepared ones. */
  private async changeFromPrepared(
    tx: Tx,
    { input, storyId }: Creation,
  ): Promise<void> {
    const { preparedDirection, direction } = input;
    if (preparedDirection === undefined || preparedDirection === direction) {
      return;
    }
    const saved = await this.configurations.changeDirection(tx, {
      storyId,
      expectedRevision: 1,
      direction,
    });
    if (saved.kind !== 'saved') {
      // Revision 1 is this transaction's own, so only a second writer of the story could refuse it.
      throw new StoryCreationRefused(OPERATION_CONFLICT);
    }
  }

  private createLibrary(tx: Tx, actor: Actor, { input, storyId }: Creation) {
    return this.collections.createCollection(
      tx,
      { scopeId: toStoryScope(storyId), actorId: actor.userId },
      {
        operationId: deriveManagedCollectionOperationId(
          actor,
          input.operationId,
        ),
        // No screen shows the Library's title; the story's own can change.
        title: UNTITLED_STORY_TITLE,
      },
    );
  }

  /** A concurrent identical request committed first; adopt its result. */
  private async adoptWinner(
    tx: Tx,
    actor: Actor,
    creation: Creation,
  ): Promise<CreateStoryResult> {
    const winner = await this.replayEarlier(tx, actor, creation);
    if (winner) {
      return winner;
    }
    throw new Error('managed collection exists without a story receipt');
  }
}
