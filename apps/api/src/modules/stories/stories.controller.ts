import { Controller, Get, Inject, Query, Req, UseGuards } from '@nestjs/common';
import type { Database } from '@offscreen/db';
import {
  listStoriesQuerySchema,
  type ListStoriesQuery,
} from '@offscreen/stories/schemas';
import { traceOperation } from '../../bootstrap/operation-tracing.js';
import { DATABASE } from '../../database-token.js';
import { omit } from '../../http/omit.js';
import { RefusalError } from '../../http/refusal-codes.js';
import { VALIDATE } from '../../http/validation.js';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';
import {
  STORY_OPERATIONS,
  type StoryOperations,
} from '../story-play/story-play.providers.js';

@Controller('stories')
@UseGuards(AuthGuard, OwnerTagGuard)
export class StoriesController {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(STORY_OPERATIONS) private readonly operations: StoryOperations,
  ) {}

  @Get('home')
  home(@Req() request: AuthenticatedRequest) {
    return traceOperation('story.read_home', () =>
      this.operations.readHome(this.database.db, {
        userId: request.user.id,
      }),
    );
  }

  @Get()
  async list(
    @Req() request: AuthenticatedRequest,
    @Query({ schema: listStoriesQuerySchema, pipes: [VALIDATE] })
    query: ListStoriesQuery,
  ) {
    const result = await traceOperation('story.list', () =>
      this.operations.listStories(
        this.database.db,
        { userId: request.user.id },
        query,
      ),
    );
    if (result.kind !== 'ok') {
      throw new RefusalError('invalid_request');
    }
    return omit(result, 'kind');
  }
}
