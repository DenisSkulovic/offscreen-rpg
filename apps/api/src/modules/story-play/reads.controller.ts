import {
  Controller,
  Get,
  Headers,
  Inject,
  Param,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import type { Database } from '@offscreen/db';
import {
  publicationSequenceSchema,
  publicationsQuerySchema,
  type PublicationsQuery,
} from '@offscreen/story-play/schemas';
import { traceOperation } from '../../bootstrap/operation-tracing.js';
import { DATABASE } from '../../database-token.js';
import { omit } from '../../http/omit.js';
import { RefusalError } from '../../http/refusal-codes.js';
import { uuidParam, VALIDATE } from '../../http/validation.js';
import { AuthGuard, type AuthenticatedRequest } from '../auth/auth.guard.js';
import { OwnerTagGuard } from '../auth/owner-tag.guard.js';
import {
  STORY_OPERATIONS,
  STORY_RUNTIME_DEPENDENCIES,
  type StoryOperations,
  type StoryRuntimeDependencies,
} from './story-play.providers.js';

/** Observational reads; `no-store` is set for all of `/api`. */
@Controller('stories')
@UseGuards(AuthGuard, OwnerTagGuard)
export class ReadsController {
  constructor(
    @Inject(DATABASE) private readonly database: Database,
    @Inject(STORY_OPERATIONS) private readonly operations: StoryOperations,
    @Inject(STORY_RUNTIME_DEPENDENCIES)
    private readonly runtimeDependencies: StoryRuntimeDependencies,
  ) {}

  @Get('launches/:launchId')
  async launch(
    @Req() request: AuthenticatedRequest,
    @Param('launchId', { schema: uuidParam, pipes: [VALIDATE] })
    launchId: string,
    @Headers('x-offscreen-quote') quoteToken?: string,
  ) {
    const { keys } = this.runtimeDependencies;
    if (!keys) {
      throw new RefusalError('unavailable');
    }
    const result = await traceOperation('story.read_launch_status', () =>
      this.operations.readLaunchStatus(
        this.database.db,
        { keys },
        { userId: request.user.id },
        launchId,
        quoteToken,
      ),
    );
    switch (result.status) {
      case 'found':
        return result.launch;
      case 'launch_unknown':
        throw new RefusalError('launch_unknown', result.certainAfter);
      case 'launch_not_admitted':
        throw new RefusalError('launch_not_admitted');
    }
  }

  @Get(':storyId')
  view(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
  ) {
    return traceOperation('story.read_view', () =>
      this.operations.readStoryView(
        this.database.db,
        { userId: request.user.id },
        { storyId },
      ),
    );
  }

  @Get(':storyId/operations/:operationId')
  async operation(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('operationId', { schema: uuidParam, pipes: [VALIDATE] })
    operationId: string,
    @Headers('x-offscreen-quote') quoteToken?: string,
  ) {
    const { keys } = this.runtimeDependencies;
    const result = await traceOperation('story.read_operation_status', () =>
      this.operations.readOperationStatus(
        this.database.db,
        { userId: request.user.id },
        storyId,
        operationId,
        keys && quoteToken !== undefined ? { keys, quoteToken } : undefined,
      ),
    );
    switch (result.status) {
      case 'found':
        return result.operation;
      case 'not_available':
        throw new RefusalError('not_available');
      case 'command_not_admitted':
        throw new RefusalError('command_not_admitted');
    }
  }

  @Get(':storyId/publications')
  async publications(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Query({ schema: publicationsQuerySchema, pipes: [VALIDATE] })
    query: PublicationsQuery,
  ) {
    const result = await traceOperation('story.list_publications', () =>
      this.operations.listPublications(
        this.database.db,
        { userId: request.user.id },
        { ...query, storyId },
      ),
    );
    if (result.kind !== 'ok') {
      throw new RefusalError('invalid_request');
    }
    return omit(result, 'kind');
  }

  @Get(':storyId/publications/:sequence')
  async publication(
    @Req() request: AuthenticatedRequest,
    @Param('storyId', { schema: uuidParam, pipes: [VALIDATE] }) storyId: string,
    @Param('sequence', {
      schema: publicationSequenceSchema,
      pipes: [VALIDATE],
    })
    sequence: number,
  ) {
    const result = await traceOperation('story.read_publication', () =>
      this.operations.readPublication(
        this.database.db,
        { userId: request.user.id },
        { storyId, sequence },
      ),
    );
    if (result.kind !== 'ok') {
      throw new RefusalError('not_available');
    }
    return result.publication;
  }
}
