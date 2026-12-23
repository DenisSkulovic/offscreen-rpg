import type { Actor } from '@offscreen/document-collections';
import type { Db } from '@offscreen/db';
import { StoryCreationRefused } from '../story/story.errors.js';
import type { CreateStoryResult } from '../story/story.types.js';
import type { StoryCreationService } from './story-creation.service.js';

/** Atomic Story creation in its own transaction, with a thrown refusal returned as a value. */
export class CreateStoryService {
  constructor(
    private readonly db: Db,
    private readonly creation: Pick<
      StoryCreationService,
      'createInTransaction'
    >,
  ) {}

  async create(actor: Actor, input: unknown): Promise<CreateStoryResult> {
    try {
      return await this.db.transaction((tx) =>
        this.creation.createInTransaction(tx, actor, input),
      );
    } catch (error) {
      if (error instanceof StoryCreationRefused) {
        return error.outcome;
      }
      throw error;
    }
  }
}
